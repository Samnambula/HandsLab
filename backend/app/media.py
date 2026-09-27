"""Private experiment evidence, never exposed through a public static directory."""
import hashlib
import logging
import unicodedata
from pathlib import Path
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from .auth import current_account, protect_origin
from .config import settings
from .db import get_db
from .media_validation import MIME_LIMITS, valid_media
from .media_storage import get_storage
from .models import Account, Assignment, Attempt, AttemptMedia, Classroom

router = APIRouter(prefix="/api", tags=["Experiment media"])
Db = Annotated[Session, Depends(get_db)]
MAX_ATTACHMENTS = 5
PRIVATE_HEADERS = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
                   "Content-Security-Policy": "default-src 'none'", "Cross-Origin-Resource-Policy": "same-origin"}


def require_account(db: Db, request: Request):
    account = current_account(db, request)
    if account is None:
        raise HTTPException(401, "Чтобы прикрепить или посмотреть результат, войдите в аккаунт")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        protect_origin(request)
    return account


Member = Annotated[Account, Depends(require_account)]


def readable_attempt(db, account, attempt_id):
    attempt = db.get(Attempt, str(attempt_id))
    if attempt is None:
        raise HTTPException(404, "Работа не найдена")
    if attempt.guest_id == account.guest_id:
        return attempt
    if account.role == "teacher" and attempt.assignment_id:
        teacher_id = db.scalar(select(Classroom.teacher_id).join(Assignment).where(Assignment.id == attempt.assignment_id))
        if teacher_id == account.id:
            return attempt
    raise HTTPException(404, "Работа не найдена")


def writable_attempt(db, account, attempt_id, *, lock=False):
    if account.role != "student":
        raise HTTPException(403, "Прикреплять результаты может только ученик")
    query = select(Attempt).where(Attempt.id == str(attempt_id), Attempt.guest_id == account.guest_id)
    if lock:
        query = query.with_for_update()
    attempt = db.scalar(query)
    if attempt is None:
        raise HTTPException(404, "Работа не найдена")
    return attempt


def check_open_assignment(db, attempt):
    if attempt.assignment_id:
        assignment = db.scalar(select(Assignment).where(Assignment.id == attempt.assignment_id).with_for_update())
        if assignment is None or assignment.closed:
            raise HTTPException(409, "Приём работ по этому заданию закрыт. Файлы доступны только для просмотра")


def public_media(item):
    return {"id": item.id, "attempt_id": item.attempt_id, "filename": item.filename,
            "mime_type": item.mime_type, "size_bytes": item.size_bytes,
            "kind": "image" if item.mime_type.startswith("image/") else "video",
            "created_at": item.created_at, "url": f"/api/media/{item.id}"}


def media_by_attempt(db, attempt_ids):
    ids = list(attempt_ids)
    result = {attempt_id: [] for attempt_id in ids}
    if ids:
        for item in db.scalars(select(AttemptMedia).where(AttemptMedia.attempt_id.in_(ids)).order_by(AttemptMedia.created_at, AttemptMedia.id)):
            result[item.attempt_id].append(public_media(item))
    return result


def safe_filename(value):
    value = unicodedata.normalize("NFC", value.replace("\\", "/").rsplit("/", 1)[-1])
    value = "".join("_" if unicodedata.category(char).startswith("C") or char in '<>:"|?*' else char for char in value)
    return value.strip(" .")[:180] or "результат"


def storage_root():
    return Path(settings.upload_dir).resolve()


@router.get("/attempts/{attempt_id}/media")
def list_media(attempt_id: UUID, db: Db, account: Member):
    attempt = readable_attempt(db, account, attempt_id)
    return media_by_attempt(db, [attempt.id])[attempt.id]


def save_upload(db, account, attempt_id, upload_id, filename, mime_type, size, digest, temporary):
    attempt = writable_attempt(db, account, attempt_id, lock=True)
    previous = db.scalar(select(AttemptMedia).where(AttemptMedia.attempt_id == attempt.id, AttemptMedia.upload_id == str(upload_id)))
    if previous:
        if (previous.filename, previous.mime_type, previous.size_bytes, previous.sha256) != (filename, mime_type, size, digest):
            raise HTTPException(409, "Этот идентификатор загрузки уже использован для другого файла")
        return public_media(previous)
    check_open_assignment(db, attempt)
    count = db.scalar(select(func.count()).select_from(AttemptMedia).where(AttemptMedia.attempt_id == attempt.id))
    if count >= MAX_ATTACHMENTS:
        raise HTTPException(409, "К одному результату можно прикрепить не больше 5 файлов")
    item = AttemptMedia(attempt_id=attempt.id, upload_id=str(upload_id), filename=filename,
                        storage_name=f"{uuid4().hex}.media", mime_type=mime_type, size_bytes=size, sha256=digest)
    storage = get_storage()
    try:
        storage.put(item.storage_name, temporary, mime_type, size)
        db.add(item)
        db.commit()
    except BaseException:
        db.rollback()
        try:
            # A timed-out remote upload may still have reached storage.
            storage.delete(item.storage_name)
        except OSError:
            logging.getLogger(__name__).exception("Could not clean up an uncommitted attachment")
        raise
    return public_media(item)


def preflight_upload(db, account, attempt_id, upload_id):
    attempt = writable_attempt(db, account, attempt_id)
    previous = db.scalar(select(AttemptMedia.id).where(AttemptMedia.attempt_id == attempt.id,
                                                      AttemptMedia.upload_id == str(upload_id)))
    if previous is not None:
        return  # Read the body to verify an exact retry, including after the class closes.
    if attempt.assignment_id:
        closed = db.scalar(select(Assignment.closed).where(Assignment.id == attempt.assignment_id))
        if closed is not False:
            raise HTTPException(409, "Приём работ по этому заданию закрыт. Файлы доступны только для просмотра")
    count = db.scalar(select(func.count()).select_from(AttemptMedia).where(AttemptMedia.attempt_id == attempt.id))
    if count >= MAX_ATTACHMENTS:
        raise HTTPException(409, "К одному результату можно прикрепить не больше 5 файлов")


@router.post("/attempts/{attempt_id}/media", status_code=201)
async def upload_media(attempt_id: UUID, db: Db, account: Member, request: Request,
                       filename: str = Query(min_length=1, max_length=500), upload_id: UUID = Query()):
    # Authenticate and check ownership before reading an untrusted request body.
    await run_in_threadpool(preflight_upload, db, account, attempt_id, upload_id)
    mime_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    limit = MIME_LIMITS.get(mime_type)
    if limit is None:
        raise HTTPException(415, "Поддерживаются фото JPEG, PNG, WebP и видео MP4, WebM, MOV")
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            length = int(content_length)
        except ValueError:
            raise HTTPException(400, "Некорректный размер файла")
        if length <= 0:
            raise HTTPException(422, "Нельзя загрузить пустой файл")
        if length > limit:
            raise HTTPException(413, "Фото должно быть не больше 10 МБ, видео не больше 50 МБ")
    root = storage_root()
    temporary = root / f"{uuid4().hex}.part"
    size, digest = 0, hashlib.sha256()
    try:
        root.mkdir(parents=True, exist_ok=True)
        with temporary.open("xb") as target:
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, "Фото должно быть не больше 10 МБ, видео не больше 50 МБ")
                digest.update(chunk)
                target.write(chunk)
        if not size or not await run_in_threadpool(valid_media, temporary, mime_type):
            raise HTTPException(422, "Файл повреждён, не соответствует формату или фото превышает 40 мегапикселей. Выберите другое фото или видео")
        return await run_in_threadpool(save_upload, db, account, attempt_id, upload_id, safe_filename(filename),
                                       mime_type, size, digest.hexdigest(), temporary)
    except ClientDisconnect:
        raise HTTPException(400, "Загрузка прервана. Попробуйте ещё раз")
    except OSError:
        raise HTTPException(503, "Не удалось сохранить файл. Попробуйте ещё раз")
    finally:
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            logging.getLogger(__name__).exception("Could not remove interrupted upload")


@router.api_route("/media/{media_id}", methods=["GET", "HEAD"])
def read_media(media_id: UUID, db: Db, account: Member, request: Request):
    item = db.get(AttemptMedia, str(media_id))
    if item is None:
        raise HTTPException(404, "Файл не найден")
    readable_attempt(db, account, item.attempt_id)
    try:
        return get_storage().response(item, request, PRIVATE_HEADERS)
    except OSError:
        raise HTTPException(503, "Хранилище файлов временно недоступно. Попробуйте ещё раз") from None


@router.post("/media/{media_id}/delete", status_code=204)
def delete_media(media_id: UUID, db: Db, account: Member):
    item = db.get(AttemptMedia, str(media_id))
    if item is None:
        raise HTTPException(404, "Файл не найден")
    attempt = writable_attempt(db, account, item.attempt_id, lock=True)
    check_open_assignment(db, attempt)
    storage = get_storage()
    db.delete(item)
    db.commit()
    try:
        storage.delete(item.storage_name)
    except OSError:
        # No accessible metadata remains, even if a busy OS file handle delays cleanup.
        logging.getLogger(__name__).exception("Could not remove private attachment %s", media_id)
    return Response(status_code=204)
