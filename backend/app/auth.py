"""Password authentication and opaque, revocable browser sessions."""
import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import Account, AccountSession, Guest, now
from .schemas import AuthResponse, LoginInput, RegisterInput

COOKIE_NAME = "handslab_session"
PASSWORD_ITERATIONS = 600_000
Db = Annotated[Session, Depends(get_db)]
bearer = HTTPBearer(auto_error=False)
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
router = APIRouter(prefix="/api/auth", tags=["Account"])


def digest_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), PASSWORD_ITERATIONS)
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${salt}${digest.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, rounds, salt, expected = encoded.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds))
        return hmac.compare_digest(actual.hex(), expected)
    except (ValueError, TypeError):
        return False


# Unknown usernames perform the same password work as existing accounts.
_DUMMY_PASSWORD_HASH = hash_password(secrets.token_urlsafe(32))


def protect_origin(request: Request):
    origin = request.headers.get("origin")
    allowed = {item.strip().rstrip("/") for item in settings.cors_origins.split(",") if item.strip()}
    if (origin is not None and origin not in allowed) or (
        origin is None and request.headers.get("sec-fetch-site") == "cross-site"
    ):
        raise HTTPException(403, "Запрос с этого сайта запрещён")


def current_account(db: Session, request: Request) -> Account | None:
    token = request.cookies.get(COOKIE_NAME)
    if not token or len(token) > 128:
        return None
    return db.scalar(select(Account).join(AccountSession, AccountSession.account_id == Account.id).where(
        AccountSession.token_hash == digest_token(token), AccountSession.expires_at > now()))


def public_account(account: Account):
    return {"id": account.id, "username": account.username, "display_name": account.display_name, "role": account.role}


def find_guest(db: Session, token: str) -> Guest | None:
    if len(token) > 128:
        return None
    # A registered profile is never accessible with a bearer guest token.
    return db.scalar(select(Guest).outerjoin(Account, Account.guest_id == Guest.id).where(
        Guest.token_hash == digest_token(token), Account.id.is_(None)))


def revoke_browser_session(db: Session, request: Request):
    token = request.cookies.get(COOKIE_NAME)
    if token and len(token) <= 128:
        db.execute(delete(AccountSession).where(AccountSession.token_hash == digest_token(token)))


def create_session(db: Session, account: Account, request: Request) -> str:
    revoke_browser_session(db, request)
    token = secrets.token_urlsafe(32)
    db.add(AccountSession(account_id=account.id, token_hash=digest_token(token),
                          expires_at=now() + timedelta(days=settings.session_duration_days)))
    return token


def set_session_cookie(response: Response, token: str):
    response.set_cookie(COOKIE_NAME, token, max_age=settings.session_duration_days * 86400,
                        httponly=True, secure=settings.session_cookie_secure, samesite="lax", path="/")


@router.post("/register", status_code=201, response_model=AuthResponse, dependencies=[Depends(protect_origin)])
def register(body: RegisterInput, db: Db, credentials: Credentials, request: Request, response: Response):
    if current_account(db, request):
        raise HTTPException(409, "Сначала выйдите из текущего аккаунта")
    if db.scalar(select(Account.id).where(Account.username == body.username)):
        raise HTTPException(409, "Этот логин уже занят")
    if request.headers.get("authorization") is not None and credentials is None:
        raise HTTPException(401, "Гостевая сессия истекла. Обновите страницу")
    profile = find_guest(db, credentials.credentials) if credentials else None
    if credentials and profile is None:
        raise HTTPException(401, "Гостевая сессия истекла. Обновите страницу")
    if profile is None:
        profile = Guest(token_hash=digest_token(secrets.token_urlsafe(32)))
        db.add(profile)
        db.flush()
    else:
        # Transfer attempts in place, and invalidate the former bearer token.
        profile.token_hash = digest_token(secrets.token_urlsafe(32))
    account = Account(guest_id=profile.id, username=body.username, display_name=body.display_name,
                      role=body.role, password_hash=hash_password(body.password))
    db.add(account)
    try:
        db.flush()
        token = create_session(db, account, request)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Логин или гостевой профиль уже используется") from None
    set_session_cookie(response, token)
    return {"user": public_account(account)}


@router.post("/login", response_model=AuthResponse, dependencies=[Depends(protect_origin)])
def login(body: LoginInput, db: Db, request: Request, response: Response):
    account = db.scalar(select(Account).where(Account.username == body.username))
    valid_password = verify_password(body.password, account.password_hash if account else _DUMMY_PASSWORD_HASH)
    if not account or not valid_password:
        raise HTTPException(401, "Неверный логин или пароль")
    token = create_session(db, account, request)
    db.commit()
    set_session_cookie(response, token)
    return {"user": public_account(account)}


@router.get("/me", response_model=AuthResponse)
def me(db: Db, request: Request, response: Response):
    account = current_account(db, request)
    if account is None and request.cookies.get(COOKIE_NAME):
        response.delete_cookie(COOKIE_NAME, path="/", httponly=True, secure=settings.session_cookie_secure, samesite="lax")
    return {"user": public_account(account) if account else None}


@router.post("/logout", status_code=204, dependencies=[Depends(protect_origin)])
def logout(db: Db, request: Request, response: Response):
    revoke_browser_session(db, request)
    db.commit()
    response.delete_cookie(COOKIE_NAME, path="/", httponly=True, secure=settings.session_cookie_secure, samesite="lax")
