"""Classroom work is shared only with the owning teacher and enrolled student."""
import secrets
from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .auth import current_account, protect_origin
from .db import get_db
from .models import Account, Assignment, Attempt, Classroom, Enrollment, Experiment, LessonPlan, now
from .schemas import Input
from .media import media_by_attempt

router = APIRouter(prefix="/api/school", tags=["School"])
Db = Annotated[Session, Depends(get_db)]


class TextInput(Input):
    @field_validator("*", mode="before")
    @classmethod
    def trim_text(cls, value):
        return value.strip() if isinstance(value, str) else value


class ClassroomInput(TextInput):
    name: str = Field(min_length=1, max_length=120)
    age: int = Field(strict=True, ge=8, le=15)


class JoinInput(TextInput):
    code: str = Field(min_length=8, max_length=8, pattern=r"^[A-Z2-9]{8}$")

    @field_validator("code", mode="before")
    @classmethod
    def normalize_code(cls, value):
        return value.strip().upper() if isinstance(value, str) else value


class AssignmentInput(TextInput):
    classroom_id: UUID
    experiment_id: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=120)
    instructions: str = Field(default="", max_length=2000)
    due_at: datetime | None = None

    @field_validator("due_at")
    @classmethod
    def deadline_timezone(cls, value):
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("Укажите часовой пояс срока сдачи")
            return value.astimezone(timezone.utc)
        return value


class AssignmentStateInput(Input):
    closed: bool = Field(strict=True)


class FeedbackInput(TextInput):
    attempt_id: UUID
    feedback: str = Field(max_length=2000)


class LessonPlanInput(TextInput):
    title: str = Field(min_length=1, max_length=120)
    objective: str = Field(default="", max_length=1000)
    notes: str = Field(default="", max_length=2000)
    duration_minutes: int = Field(strict=True, ge=5, le=240)
    experiment_ids: list[Annotated[str, Field(min_length=1, max_length=64)]] = Field(min_length=1, max_length=20)

    @field_validator("experiment_ids")
    @classmethod
    def unique_experiments(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Опыт не должен повторяться в плане урока")
        return value


def require_account(db: Db, request: Request):
    account = current_account(db, request)
    if account is None:
        raise HTTPException(401, "Войдите в аккаунт")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        protect_origin(request)
    return account


def require_teacher(account: Annotated[Account, Depends(require_account)]):
    if account.role != "teacher":
        raise HTTPException(403, "Раздел доступен учителю")
    return account


def require_student(account: Annotated[Account, Depends(require_account)]):
    if account.role != "student":
        raise HTTPException(403, "Раздел доступен ученику")
    return account


Teacher = Annotated[Account, Depends(require_teacher)]
Student = Annotated[Account, Depends(require_student)]


def owned_classroom(db, teacher_id, classroom_id):
    classroom = db.scalar(select(Classroom).where(Classroom.id == str(classroom_id), Classroom.teacher_id == teacher_id))
    if classroom is None:
        raise HTTPException(404, "Класс не найден")
    return classroom


def owned_assignment(db, teacher_id, assignment_id, *, lock=False):
    query = select(Assignment).join(Classroom).where(Assignment.id == str(assignment_id), Classroom.teacher_id == teacher_id)
    if lock:
        query = query.with_for_update(of=Assignment)
    assignment = db.scalar(query)
    if assignment is None:
        raise HTTPException(404, "Задание не найдено")
    return assignment


def public_student(student):
    return {"id": student.id, "display_name": student.display_name, "username": student.username}


def public_classroom(db, classroom):
    students = db.scalars(select(Account).join(Enrollment, Enrollment.student_id == Account.id).where(
        Enrollment.classroom_id == classroom.id).order_by(Account.display_name, Account.id))
    return {"id": classroom.id, "name": classroom.name, "age": classroom.age, "join_code": classroom.join_code,
            "students": [public_student(student) for student in students], "created_at": classroom.created_at}


def student_classroom(db, classroom):
    teacher = db.get(Account, classroom.teacher_id)
    return {"id": classroom.id, "name": classroom.name, "age": classroom.age, "teacher_name": teacher.display_name}


def public_assignment(assignment, classroom):
    return {"id": assignment.id, "classroom_id": classroom.id, "classroom_name": classroom.name,
            "experiment_id": assignment.experiment_id, "title": assignment.title,
            "instructions": assignment.instructions, "due_at": assignment.due_at,
            "closed": assignment.closed, "created_at": assignment.created_at}


def public_plan(plan):
    return {"id": plan.id, "title": plan.title, "objective": plan.objective, "notes": plan.notes,
            "duration_minutes": plan.duration_minutes, "experiment_ids": plan.experiment_ids,
            "created_at": plan.created_at}


def result_fields(attempt, attachments=None):
    return {"attempt_id": attempt.id if attempt else None, "score": attempt.score if attempt else None,
            "total": attempt.total if attempt else None, "submitted_at": attempt.created_at if attempt else None,
            "feedback": attempt.feedback if attempt else "",
            "lab_result": attempt.lab_result if attempt else None,
            "media": (attachments or {}).get(attempt.id, []) if attempt else []}


def new_join_code():
    return "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))


def commit_class_code(db, classroom):
    # Handle the unlikely unique-code collision without exposing a database error.
    for _ in range(5):
        classroom.join_code = new_join_code()
        db.add(classroom)
        try:
            db.commit()
            return
        except IntegrityError:
            db.rollback()
    raise HTTPException(503, "Не удалось создать код класса. Повторите запрос")


@router.get("/teacher")
def teacher_dashboard(db: Db, teacher: Teacher):
    classrooms = list(db.scalars(select(Classroom).where(Classroom.teacher_id == teacher.id).order_by(Classroom.created_at, Classroom.id)))
    classroom_by_id = {classroom.id: classroom for classroom in classrooms}
    assignments = list(db.scalars(select(Assignment).join(Classroom).where(Classroom.teacher_id == teacher.id).order_by(Assignment.created_at.desc(), Assignment.id)))
    roster = list(db.execute(select(Enrollment.classroom_id, Account).join(Account, Account.id == Enrollment.student_id).join(
        Classroom, Classroom.id == Enrollment.classroom_id).where(Classroom.teacher_id == teacher.id).order_by(Account.display_name, Account.id)))
    latest = {}
    for attempt, student_id in db.execute(select(Attempt, Account.id).join(Account, Account.guest_id == Attempt.guest_id).join(
        Assignment, Assignment.id == Attempt.assignment_id).join(Classroom, Classroom.id == Assignment.classroom_id).where(
        Classroom.teacher_id == teacher.id).order_by(Attempt.created_at.desc(), Attempt.id.desc())):
        latest.setdefault((attempt.assignment_id, student_id), attempt)
    attachments = media_by_attempt(db, [attempt.id for attempt in latest.values()])
    results = []
    for assignment in assignments:
        for classroom_id, student in roster:
            if classroom_id != assignment.classroom_id:
                continue
            attempt = latest.get((assignment.id, student.id))
            results.append({"assignment_id": assignment.id, "student_id": student.id,
                            "display_name": student.display_name, "username": student.username,
                            **result_fields(attempt, attachments), "prediction": attempt.prediction if attempt else "",
                            "observation": attempt.observation if attempt else "",
                            "reviewed_at": attempt.reviewed_at if attempt else None})
    plans = db.scalars(select(LessonPlan).where(LessonPlan.teacher_id == teacher.id).order_by(LessonPlan.created_at.desc(), LessonPlan.id))
    return {"classes": [public_classroom(db, classroom) for classroom in classrooms],
            "assignments": [public_assignment(assignment, classroom_by_id[assignment.classroom_id]) for assignment in assignments],
            "results": results, "plans": [public_plan(plan) for plan in plans]}


@router.post("/classes", status_code=201)
def create_classroom(body: ClassroomInput, db: Db, teacher: Teacher):
    classroom = Classroom(teacher_id=teacher.id, name=body.name, age=body.age)
    commit_class_code(db, classroom)
    return public_classroom(db, classroom)


@router.post("/classes/{classroom_id}/rotate-code")
def rotate_code(classroom_id: UUID, db: Db, teacher: Teacher):
    classroom = owned_classroom(db, teacher.id, classroom_id)
    old_code = classroom.join_code
    # A rotation must invalidate the previous invitation even if randomness repeats.
    for _ in range(5):
        commit_class_code(db, classroom)
        if classroom.join_code != old_code:
            return public_classroom(db, classroom)
    raise HTTPException(503, "Не удалось обновить код класса. Повторите запрос")


@router.post("/assignments", status_code=201)
def create_assignment(body: AssignmentInput, db: Db, teacher: Teacher):
    classroom = owned_classroom(db, teacher.id, body.classroom_id)
    if db.get(Experiment, body.experiment_id) is None:
        raise HTTPException(404, "Опыт не найден")
    assignment = Assignment(classroom_id=classroom.id, experiment_id=body.experiment_id, title=body.title,
                            instructions=body.instructions, due_at=body.due_at)
    db.add(assignment)
    db.commit()
    return public_assignment(assignment, classroom)


@router.post("/assignments/{assignment_id}/state")
def assignment_state(assignment_id: UUID, body: AssignmentStateInput, db: Db, teacher: Teacher):
    assignment = owned_assignment(db, teacher.id, assignment_id, lock=True)
    assignment.closed = body.closed
    db.commit()
    return public_assignment(assignment, db.get(Classroom, assignment.classroom_id))


@router.post("/feedback")
def save_feedback(body: FeedbackInput, db: Db, teacher: Teacher):
    attempt = db.scalar(select(Attempt).join(Assignment, Assignment.id == Attempt.assignment_id).join(
        Classroom, Classroom.id == Assignment.classroom_id).where(Attempt.id == str(body.attempt_id), Classroom.teacher_id == teacher.id))
    if attempt is None:
        raise HTTPException(404, "Работа не найдена")
    attempt.feedback = body.feedback
    attempt.reviewed_at = now() if body.feedback else None
    db.commit()
    return {"ok": True}


@router.post("/plans", status_code=201)
def create_plan(body: LessonPlanInput, db: Db, teacher: Teacher):
    known = set(db.scalars(select(Experiment.id).where(Experiment.id.in_(body.experiment_ids))))
    if set(body.experiment_ids) - known:
        raise HTTPException(404, "Один из опытов не найден")
    plan = LessonPlan(teacher_id=teacher.id, **body.model_dump())
    db.add(plan)
    db.commit()
    return public_plan(plan)


@router.post("/plans/{plan_id}/delete", status_code=204)
def delete_plan(plan_id: UUID, db: Db, teacher: Teacher):
    plan = db.scalar(select(LessonPlan).where(LessonPlan.id == str(plan_id), LessonPlan.teacher_id == teacher.id))
    if plan is None:
        raise HTTPException(404, "План урока не найден")
    db.delete(plan)
    db.commit()
    return Response(status_code=204)


@router.get("/student")
def student_dashboard(db: Db, student: Student):
    classrooms = list(db.scalars(select(Classroom).join(Enrollment).where(Enrollment.student_id == student.id).order_by(Classroom.created_at, Classroom.id)))
    classroom_by_id = {classroom.id: classroom for classroom in classrooms}
    assignments = db.scalars(select(Assignment).join(Enrollment, Enrollment.classroom_id == Assignment.classroom_id).where(
        Enrollment.student_id == student.id).order_by(Assignment.created_at.desc(), Assignment.id))
    latest = {}
    for attempt in db.scalars(select(Attempt).join(Assignment, Assignment.id == Attempt.assignment_id).join(
        Enrollment, Enrollment.classroom_id == Assignment.classroom_id).where(
        Enrollment.student_id == student.id, Attempt.guest_id == student.guest_id).order_by(Attempt.created_at.desc(), Attempt.id.desc())):
        latest.setdefault(attempt.assignment_id, attempt)
    attachments = media_by_attempt(db, [attempt.id for attempt in latest.values()])
    return {"classes": [student_classroom(db, classroom) for classroom in classrooms],
            "assignments": [{**public_assignment(assignment, classroom_by_id[assignment.classroom_id]),
                             **result_fields(latest.get(assignment.id), attachments)} for assignment in assignments]}


@router.post("/join")
def join_classroom(body: JoinInput, db: Db, student: Student):
    classroom = db.scalar(select(Classroom).where(Classroom.join_code == body.code))
    if classroom is None:
        raise HTTPException(404, "Класс с таким кодом не найден")
    key = {"classroom_id": classroom.id, "student_id": student.id}
    if db.get(Enrollment, key) is None:
        db.add(Enrollment(**key))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if db.get(Enrollment, key) is None:
                raise
    return student_classroom(db, classroom)


def validate_assignment_submission(db, guest_id, assignment_id, experiment_id):
    student = db.scalar(select(Account).where(Account.guest_id == guest_id))
    if student is None:
        raise HTTPException(401, "Для выполнения задания войдите в аккаунт ученика")
    if student.role != "student":
        raise HTTPException(403, "Задание может выполнить только ученик")
    # Lock the assignment through saving so closing and submitting have a definite order.
    assignment = db.scalar(select(Assignment).join(Enrollment, Enrollment.classroom_id == Assignment.classroom_id).where(
        Assignment.id == assignment_id, Enrollment.student_id == student.id).with_for_update(of=Assignment))
    if assignment is None:
        raise HTTPException(404, "Задание не найдено в ваших классах")
    if assignment.experiment_id != experiment_id:
        raise HTTPException(422, "В задании указан другой опыт")
    if assignment.closed:
        raise HTTPException(409, "Приём работ по этому заданию закрыт")
