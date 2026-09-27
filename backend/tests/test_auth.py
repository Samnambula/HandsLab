from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.auth import COOKIE_NAME, digest_token, hash_password, verify_password
from app.config import settings
from app.db import get_db
from app.main import app
from app.models import Account, AccountSession, now
from test_api import auth, client


def registration(**changes):
    return {"username": "young_scientist", "display_name": "Юный исследователь",
            "password": "A-safe-password-2026", "role": "student", **changes}


def database():
    return app.dependency_overrides[get_db]()


@pytest.mark.parametrize("role", ["student", "teacher"])
def test_register_roles_and_restore_session(client, role):
    assert client.get("/api/auth/me").json() == {"user": None}
    response = client.post("/api/auth/register", json=registration(role=role))
    assert response.status_code == 201
    user = response.json()["user"]
    assert set(user) == {"id", "username", "display_name", "role"}
    assert user["role"] == role
    assert user["display_name"] == "Юный исследователь"
    assert response.headers["cache-control"] == "no-store"
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=lax" in cookie and "Max-Age=2592000" in cookie
    assert client.get("/api/auth/me").json() == {"user": user}
    with TestClient(app) as restored:
        restored.cookies.set(COOKIE_NAME, client.cookies.get(COOKIE_NAME))
        assert restored.get("/api/auth/me").json()["user"] == user
        assert restored.get("/api/progress").json()["count"] == 0
    account = database().get(Account, user["id"])
    session = database().scalar(select(AccountSession).where(AccountSession.account_id == user["id"]))
    assert account.password_hash != registration()["password"]
    assert verify_password(registration()["password"], account.password_hash)
    assert session.token_hash == digest_token(client.cookies.get(COOKIE_NAME))
    assert session.token_hash != client.cookies.get(COOKIE_NAME)
    assert "password" not in response.text and "token" not in response.text


def test_username_normalization_and_duplicate(client):
    response = client.post("/api/auth/register", json=registration(username="  LAB_User  ", display_name="  Анна   Иванова  "))
    assert response.status_code == 201
    assert response.json()["user"]["username"] == "lab_user"
    assert response.json()["user"]["display_name"] == "Анна Иванова"
    client.post("/api/auth/logout")
    assert client.post("/api/auth/register", json=registration(username="Lab_User")).status_code == 409
    response = client.post("/api/auth/login", json={"username": " LAB_USER ", "password": registration()["password"]})
    assert response.status_code == 200
    assert response.json()["user"]["username"] == "lab_user"


def test_logout_revokes_session_and_login_resumes_profile(client):
    user = client.post("/api/auth/register", json=registration(role="teacher")).json()["user"]
    old_cookie = client.cookies.get(COOKIE_NAME)
    assert client.post("/api/experiments/volcano/submit", json={"answers": [1, 0]}).status_code == 201
    response = client.post("/api/auth/logout")
    assert response.status_code == 204 and response.content == b""
    assert client.get("/api/auth/me").json()["user"] is None
    assert client.get("/api/progress").status_code == 401
    with TestClient(app) as replay:
        replay.cookies.set(COOKIE_NAME, old_cookie)
        assert replay.get("/api/auth/me").json()["user"] is None
        assert replay.get("/api/progress").status_code == 401
    response = client.post("/api/auth/login", json={"username": user["username"], "password": registration()["password"]})
    assert response.json()["user"] == user
    assert client.cookies.get(COOKIE_NAME) != old_cookie
    assert client.get("/api/progress").json()["completed"] == ["volcano"]


def test_bad_login_is_generic_and_cannot_change_role(client):
    client.post("/api/auth/register", json=registration())
    client.post("/api/auth/logout")
    wrong_password = client.post("/api/auth/login", json={"username": "young_scientist", "password": "wrong-password"})
    unknown_user = client.post("/api/auth/login", json={"username": "unknown_user", "password": "wrong-password"})
    assert wrong_password.status_code == unknown_user.status_code == 401
    assert wrong_password.json() == unknown_user.json()
    assert client.get("/api/auth/me").json()["user"] is None
    assert client.post("/api/auth/login", json={"username": "young_scientist", "password": registration()["password"], "role": "teacher"}).status_code == 422


def test_registration_transfers_guest_attempts_and_revokes_bearer(client):
    headers = auth(client)
    assert client.post("/api/experiments/volcano/submit", headers=headers, json={"answers": [1, 0], "observation": "Пузырьки"}).status_code == 201
    old_progress = client.get("/api/progress", headers=headers).json()
    assert client.post("/api/auth/register", json=registration(), headers=headers).status_code == 201
    assert client.get("/api/progress").json() == old_progress
    client.post("/api/auth/logout")
    assert client.get("/api/progress", headers=headers).status_code == 401
    assert client.post("/api/experiments/volcano/submit", headers=headers, json={"answers": [1, 0]}).status_code == 401
    assert client.post("/api/auth/register", json=registration(username="stolen_profile"), headers=headers).status_code == 401
    assert client.post("/api/auth/login", json={"username": "young_scientist", "password": registration()["password"]}).status_code == 200
    assert client.get("/api/progress").json() == old_progress


@pytest.mark.parametrize("authorization", ["Bearer invalid", "Bearer", "Basic invalid"])
def test_bad_guest_token_does_not_silently_create_account(client, authorization):
    assert client.post("/api/auth/register", json=registration(), headers={"Authorization": authorization}).status_code == 401
    assert database().scalar(select(Account).where(Account.username == "young_scientist")) is None


def test_failed_registration_preserves_guest_token_and_progress(client):
    client.post("/api/auth/register", json=registration())
    client.post("/api/auth/logout")
    headers = auth(client)
    client.post("/api/experiments/volcano/submit", headers=headers, json={"answers": [1, 0]})
    assert client.post("/api/auth/register", json=registration(), headers=headers).status_code == 409
    assert client.get("/api/progress", headers=headers).json()["count"] == 1


def test_account_isolation_and_cookie_precedence(client):
    first = client.post("/api/auth/register", json=registration()).json()["user"]
    unrelated_guest = auth(client)
    assert client.post("/api/experiments/volcano/submit", json={"answers": [1, 0]}, headers=unrelated_guest).status_code == 201
    with TestClient(app) as second:
        assert second.get("/api/progress", headers=unrelated_guest).json()["count"] == 0
        response = second.post("/api/auth/register", json=registration(username="other_student"))
        assert response.status_code == 201 and response.json()["user"]["id"] != first["id"]
        assert second.get("/api/progress").json()["count"] == 0
        assert second.post("/api/experiments/rainbow/submit", json={"answers": [0, 0]}).status_code == 201
        assert second.get("/api/progress").json()["completed"] == ["rainbow"]
    assert client.get("/api/progress").json()["completed"] == ["volcano"]


def test_register_while_authenticated_does_not_replace_account(client):
    user = client.post("/api/auth/register", json=registration()).json()["user"]
    assert client.post("/api/auth/register", json=registration(username="second_account")).status_code == 409
    assert client.get("/api/auth/me").json()["user"] == user


def test_expired_session_is_rejected_and_cookie_cleared(client):
    user = client.post("/api/auth/register", json=registration()).json()["user"]
    session = database().scalar(select(AccountSession).where(AccountSession.account_id == user["id"]))
    session.expires_at = now() - timedelta(seconds=1)
    database().commit()
    assert client.get("/api/progress").status_code == 401
    response = client.get("/api/auth/me")
    assert response.json()["user"] is None
    assert "Max-Age=0" in response.headers["set-cookie"]


def test_login_rotates_current_browser_session(client):
    client.post("/api/auth/register", json=registration())
    old_cookie = client.cookies.get(COOKIE_NAME)
    assert client.post("/api/auth/login", json={"username": "young_scientist", "password": registration()["password"]}).status_code == 200
    assert client.cookies.get(COOKIE_NAME) != old_cookie
    with TestClient(app) as replay:
        replay.cookies.set(COOKIE_NAME, old_cookie)
        assert replay.get("/api/auth/me").json()["user"] is None


@pytest.mark.parametrize("changes", [
    {"username": "ab"}, {"username": "a" * 33}, {"username": "имя"}, {"username": "bad user"},
    {"display_name": " "}, {"display_name": "a" * 81}, {"password": "tinyPw"},
    {"password": " " * 8}, {"password": "p" * 129}, {"role": "admin"}, {"role": None},
    {"guest_id": "someone-else"}, {"password_hash": "fake"},
])
def test_invalid_registration(client, changes):
    body = registration(**changes)
    response = client.post("/api/auth/register", json=body)
    assert response.status_code == 422
    assert body["password"] not in response.text
    assert all("input" not in error for error in response.json()["detail"])
    assert database().scalar(select(Account)) is None


@pytest.mark.parametrize("origin", ["https://untrusted.example", "http://127.0.0.1:8888", "null"])
def test_cross_origin_auth_mutations_are_blocked(client, origin):
    headers = {"Origin": origin}
    assert client.post("/api/auth/register", json=registration(), headers=headers).status_code == 403
    assert client.post("/api/auth/login", json={"username": "young_scientist", "password": registration()["password"]}, headers=headers).status_code == 403
    assert client.post("/api/auth/logout", headers=headers).status_code == 403


def test_authenticated_submissions_are_csrf_protected(client):
    good_origin = {"Origin": "http://localhost:5173"}
    response = client.post("/api/auth/register", json=registration(), headers=good_origin)
    assert response.status_code == 201
    assert response.headers["access-control-allow-credentials"] == "true"
    assert response.headers["access-control-allow-origin"] == good_origin["Origin"]
    assert client.post("/api/experiments/volcano/submit", json={"answers": [1, 0]}, headers={"Origin": "http://localhost:8888"}).status_code == 403
    assert client.post("/api/experiments/volcano/submit", json={"answers": [1, 0]}, headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert client.get("/api/progress").json()["count"] == 0
    assert client.post("/api/experiments/volcano/submit", json={"answers": [1, 0]}, headers=good_origin).status_code == 201


def test_passwords_use_unique_salts():
    first = hash_password("matching-password")
    second = hash_password("matching-password")
    assert first != second
    assert verify_password("matching-password", first)
    assert not verify_password("different-password", first)
    assert not verify_password("matching-password", "malformed")


def test_secure_cookie_configuration(client, monkeypatch):
    monkeypatch.setattr(settings, "session_cookie_secure", True)
    response = client.post("/api/auth/register", json=registration())
    assert response.status_code == 201
    assert "; Secure" in response.headers["set-cookie"]
