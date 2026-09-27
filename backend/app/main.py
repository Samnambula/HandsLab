import hashlib
import secrets
from typing import Annotated
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError, OperationalError
from fastapi.responses import JSONResponse
from .config import settings
from .db import get_db
from .models import Assignment, Attempt, Experiment, ExperimentMaterial, Guest, Material, Question
from .schemas import MatchInput, Submission
from .auth import current_account, find_guest, protect_origin, router as auth_router
from .school import router as school_router, validate_assignment_submission
from .media import media_by_attempt, router as media_router
from .labs import router as labs_router, run_lab
from .frontend import mount_frontend

app = FastAPI(title="HandsLab API", version="1.0.0")
app.add_middleware(CORSMiddleware,
    allow_origins=[x.strip() for x in settings.cors_origins.split(",") if x.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST"], allow_headers=["Authorization", "Content-Type"])
app.include_router(auth_router)
app.include_router(school_router)
app.include_router(media_router)
app.include_router(labs_router)
Db = Annotated[Session, Depends(get_db)]
bearer = HTTPBearer(auto_error=False)


@app.middleware("http")
async def private_auth_responses(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(("/api/auth/", "/api/school/", "/api/media/", "/api/attempts/")) or request.url.path == "/api/progress":
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    # Validation errors must not echo passwords or other submitted secrets.
    return JSONResponse(status_code=422, content={"detail": [
        {"loc": item["loc"], "msg": item["msg"], "type": item["type"]} for item in exc.errors()
    ]})


@app.exception_handler(OperationalError)
async def database_unavailable(request, exc):
    return JSONResponse(status_code=503, content={"detail": "База данных временно недоступна"})


def guest(db: Db, request: Request, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]):
    account = current_account(db, request)
    if account:
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            protect_origin(request)
        return db.get(Guest, account.guest_id)
    if credentials:
        user = find_guest(db, credentials.credentials)
        if user:
            return user
    raise HTTPException(401, "Нужен гостевой токен", headers={"WWW-Authenticate": "Bearer"})


User = Annotated[Guest, Depends(guest)]


def find_experiment(db, experiment_id):
    item = db.get(Experiment, experiment_id)
    if item is None:
        raise HTTPException(404, "Опыт не найден")
    return item


def questions(db, experiment_id):
    return list(db.scalars(select(Question).where(Question.experiment_id == experiment_id).order_by(Question.position)))


def public_experiment(db, item):
    materials = list(db.scalars(select(ExperimentMaterial.material_id).where(
        ExperimentMaterial.experiment_id == item.id).order_by(ExperimentMaterial.position)))
    return {**item.content, "id": item.id, "materials": materials,
            "quiz": [{"q": q.q, "options": q.options} for q in questions(db, item.id)]}


@app.get("/health", tags=["System"])
def health(db: Db):
    db.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.post("/api/guests", status_code=201, tags=["Progress"])
def create_guest(db: Db):
    token = secrets.token_urlsafe(32)
    user = Guest(token_hash=hashlib.sha256(token.encode()).hexdigest())
    db.add(user)
    db.commit()
    return {"token": token, "token_type": "bearer"}


@app.get("/api/materials", tags=["Catalog"])
def materials(db: Db):
    return [{"id": m.id, "label": m.label} for m in db.scalars(select(Material).order_by(Material.id))]


@app.get("/api/experiments", tags=["Catalog"])
def experiments(db: Db, age: int | None = Query(None, ge=8, le=15), search: str = Query("", max_length=100)):
    result = []
    for item in db.scalars(select(Experiment).order_by(Experiment.id)):
        data = item.content
        if age is not None and not data["age"][0] <= age <= data["age"][1]:
            continue
        if search.strip().casefold() not in " ".join(data[k] for k in ["title", "subject", "phenomenon"]).casefold():
            continue
        result.append(public_experiment(db, item))
    return result


@app.get("/api/experiments/{experiment_id}", tags=["Catalog"])
def experiment(experiment_id: str, db: Db):
    return public_experiment(db, find_experiment(db, experiment_id))


@app.post("/api/match", tags=["Catalog"])
def match(body: MatchInput, db: Db):
    available = set(body.materials)
    known = set(db.scalars(select(Material.id)))
    if available - known:
        raise HTTPException(422, {"unknown_materials": sorted(available - known)})
    result = []
    for item in experiments(db, body.age, ""):
        required = set(item["materials"])
        if not required:
            continue
        missing = sorted(required - available)
        score = len(required & available) / len(required)
        if score > 0 and (not body.only_available or not missing):
            result.append({"x": item, "score": score, "missing_materials": missing, "ready": not missing})
    return sorted(result, key=lambda x: (-x["score"], x["x"]["id"]))


@app.post("/api/experiments/{experiment_id}/submit", status_code=201, tags=["Progress"])
def submit(experiment_id: str, body: Submission, db: Db, user: User):
    item = find_experiment(db, experiment_id)
    expected_lab = item.content.get("lab")
    if expected_lab and (body.lab is None or body.lab.kind != expected_lab):
        raise HTTPException(422, "Перед завершением запустите лабораторию этого опыта и сохраните её параметры")
    if not expected_lab and body.lab is not None:
        raise HTTPException(422, "У этого опыта нет цифровой лаборатории")
    lab_config = body.lab.model_dump() if body.lab else None
    quiz = questions(db, experiment_id)
    if len(body.answers) != len(quiz) or any(a >= len(q.options) for a, q in zip(body.answers, quiz)):
        raise HTTPException(422, "Нужен один допустимый ответ на каждый вопрос")
    correct = [q.correct for q in quiz]
    score = sum(a == c for a, c in zip(body.answers, correct))
    submission_id = str(body.submission_id) if body.submission_id else None
    assignment_id = str(body.assignment_id) if body.assignment_id else None
    def existing_result():
        old = db.scalar(select(Attempt).where(Attempt.guest_id == user.id, Attempt.submission_id == submission_id))
        if old is None:
            return None
        old_config = old.lab_result.get("config") if old.lab_result else None
        if (old.experiment_id, old.answers, old.prediction, old.observation, old.assignment_id, old_config) != (experiment_id, body.answers, body.prediction, body.observation, assignment_id, lab_config):
            raise HTTPException(409, "Этот идентификатор уже использован для другой попытки")
        return {"attempt_id": old.id, "score": old.score, "total": old.total, "correct_answers": correct}
    if submission_id:
        previous = existing_result()
        if previous:
            return previous
    if assignment_id:
        validate_assignment_submission(db, user.id, assignment_id, experiment_id)
    lab_result = run_lab(body.lab) if body.lab else None
    attempt = Attempt(guest_id=user.id, submission_id=submission_id, assignment_id=assignment_id, experiment_id=experiment_id, answers=body.answers,
                      prediction=body.prediction, observation=body.observation, score=score, total=len(quiz), lab_result=lab_result)
    db.add(attempt)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if submission_id:
            previous = existing_result()
            if previous:
                return previous
        raise
    return {"attempt_id": attempt.id, "score": score, "total": len(quiz), "correct_answers": correct}


@app.get("/api/progress", tags=["Progress"])
def progress(db: Db, user: User):
    attempts = list(db.scalars(select(Attempt).where(Attempt.guest_id == user.id).order_by(Attempt.created_at)))
    attachments = media_by_attempt(db, [attempt.id for attempt in attempts])
    assignment_states = dict(db.execute(select(Assignment.id, Assignment.closed).where(
        Assignment.id.in_({attempt.assignment_id for attempt in attempts if attempt.assignment_id}))).all())
    completed = sorted({a.experiment_id for a in attempts})
    count = len(completed)
    return {"completed": completed, "count": count,
            "level": "Исследователь" if count < 3 else "Экспериментатор" if count < 7 else "STEM-мастер",
            "badges": [name for threshold, name in [(1, "Первый опыт"), (3, "Три открытия"), (7, "STEM-мастер")] if count >= threshold],
            "attempts": [{"id": a.id, "experiment_id": a.experiment_id, "score": a.score,
                          "total": a.total, "prediction": a.prediction, "observation": a.observation,
                          "created_at": a.created_at, "lab_result": a.lab_result, "media": attachments[a.id], "assignment_id": a.assignment_id,
                          "assignment_closed": assignment_states.get(a.assignment_id, False)} for a in attempts]}


# Keep this last so API handlers and the database health check take precedence.
mount_frontend(app, settings.frontend_dist_dir)
