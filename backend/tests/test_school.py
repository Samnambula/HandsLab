from contextlib import ExitStack
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from test_api import client, auth
from test_auth import registration


@pytest.fixture
def accounts(client):
    with ExitStack() as stack:
        users = {}
        for role, username in [("teacher", "teacher_one"), ("teacher", "teacher_two"),
                               ("student", "student_one"), ("student", "student_two")]:
            browser = stack.enter_context(TestClient(app))
            response = browser.post("/api/auth/register", json=registration(
                username=username, display_name=username, role=role))
            assert response.status_code == 201
            users[username] = browser
        yield users


def make_class(teacher, **changes):
    response = teacher.post("/api/school/classes", json={"name": "  6 А  ", "age": 12, **changes})
    assert response.status_code == 201, response.text
    return response.json()


def make_assignment(teacher, classroom, **changes):
    response = teacher.post("/api/school/assignments", json={
        "classroom_id": classroom["id"], "experiment_id": "volcano", "title": "Исследуем реакцию",
        "instructions": "Запишите наблюдение", "due_at": "2020-01-01T12:00:00+05:00", **changes})
    assert response.status_code == 201, response.text
    return response.json()


def join(student, classroom):
    response = student.post("/api/school/join", json={"code": classroom["join_code"]})
    assert response.status_code == 200, response.text
    return response.json()


def test_complete_classroom_assignment_feedback_workflow(accounts):
    teacher, student, second = (accounts[name] for name in ["teacher_one", "student_one", "student_two"])
    assert teacher.get("/api/school/teacher").json() == {"classes": [], "assignments": [], "results": [], "plans": []}
    classroom = make_class(teacher)
    assert classroom["name"] == "6 А" and classroom["students"] == []
    assert len(classroom["join_code"]) == 8
    joined = join(student, classroom)
    assert joined == {"id": classroom["id"], "name": "6 А", "age": 12, "teacher_name": "teacher_one"}
    join(second, classroom)
    private = student.post("/api/experiments/volcano/submit", json={"answers": [1, 0], "observation": "Личная запись"})
    assert private.status_code == 201
    assignment = make_assignment(teacher, classroom)
    assert datetime.fromisoformat(assignment["due_at"]) == datetime(2020, 1, 1, 7, tzinfo=timezone.utc)
    dashboard = teacher.get("/api/school/teacher").json()
    assert len(dashboard["classes"][0]["students"]) == 2
    assert len(dashboard["results"]) == 2
    assert all(row["attempt_id"] is None and row["observation"] == "" for row in dashboard["results"])
    first_student = student.get("/api/school/student").json()
    assert first_student["classes"] == [joined]
    assert first_student["assignments"][0]["attempt_id"] is None
    assert "join_code" not in str(first_student)
    submission = student.post("/api/experiments/volcano/submit", json={"answers": [1, 0],
        "assignment_id": assignment["id"], "prediction": "Появится газ", "observation": "Пузырьки"})
    assert submission.status_code == 201  # Late work remains accepted until teacher closes it.
    attempt_id = submission.json()["attempt_id"]
    assert teacher.post("/api/school/feedback", json={"attempt_id": attempt_id, "feedback": "  Объяснение верное  "}).json() == {"ok": True}
    dashboard = teacher.get("/api/school/teacher").json()
    submitted = next(row for row in dashboard["results"] if row["username"] == "student_one")
    assert submitted["score"] == submitted["total"] == 2
    assert submitted["prediction"] == "Появится газ" and submitted["observation"] == "Пузырьки"
    assert submitted["feedback"] == "Объяснение верное" and submitted["reviewed_at"] is not None
    assert "Личная запись" not in str(dashboard)
    assert student.get("/api/school/student").json()["assignments"][0]["feedback"] == "Объяснение верное"
    assert second.get("/api/school/student").json()["assignments"][0]["attempt_id"] is None
    newer = student.post("/api/experiments/volcano/submit", json={"answers": [0, 1], "assignment_id": assignment["id"]}).json()
    latest = next(row for row in teacher.get("/api/school/teacher").json()["results"] if row["username"] == "student_one")
    assert latest["attempt_id"] == newer["attempt_id"] and latest["score"] == 0
    assert latest["feedback"] == "" and latest["reviewed_at"] is None
    assert student.get("/api/school/student").json()["assignments"][0]["attempt_id"] == newer["attempt_id"]
    assert len(student.get("/api/progress").json()["attempts"]) == 3


def test_role_and_owner_isolation(client, accounts):
    teacher, other, student = (accounts[name] for name in ["teacher_one", "teacher_two", "student_one"])
    for path in ["/api/school/teacher", "/api/school/student"]:
        response = client.get(path, headers=auth(client))
        assert response.status_code == 401 and response.headers["cache-control"] == "no-store"
    assert student.get("/api/school/teacher").status_code == 403
    assert teacher.get("/api/school/student").status_code == 403
    classroom = make_class(teacher)
    assignment = make_assignment(teacher, classroom)
    assert other.get("/api/school/teacher").json() == {"classes": [], "assignments": [], "results": [], "plans": []}
    assert student.get("/api/school/student").json() == {"classes": [], "assignments": []}
    assert student.post("/api/school/classes", json={"name": "Класс", "age": 12}).status_code == 403
    assert teacher.post("/api/school/join", json={"code": classroom["join_code"]}).status_code == 403
    assert other.post(f'/api/school/classes/{classroom["id"]}/rotate-code', json={}).status_code == 404
    assert other.post("/api/school/assignments", json={"classroom_id": classroom["id"], "experiment_id": "volcano", "title": "Чужое"}).status_code == 404
    assert other.post(f'/api/school/assignments/{assignment["id"]}/state', json={"closed": True}).status_code == 404
    join(student, classroom)
    own = student.post("/api/experiments/volcano/submit", json={"answers": [1, 0], "assignment_id": assignment["id"]}).json()
    private = student.post("/api/experiments/volcano/submit", json={"answers": [1, 0]}).json()
    feedback = {"attempt_id": own["attempt_id"], "feedback": "Комментарий"}
    assert other.post("/api/school/feedback", json=feedback).status_code == 404
    assert student.post("/api/school/feedback", json=feedback).status_code == 403
    assert teacher.post("/api/school/feedback", json={**feedback, "attempt_id": private["attempt_id"]}).status_code == 404
    assert teacher.post("/api/school/feedback", json=feedback).status_code == 200
    assert teacher.post("/api/school/feedback", json={**feedback, "feedback": ""}).status_code == 200
    result = teacher.get("/api/school/teacher").json()["results"][0]
    assert result["feedback"] == "" and result["reviewed_at"] is None


def test_submission_membership_experiment_state_and_idempotency(client, accounts):
    teacher, student, outsider = (accounts[name] for name in ["teacher_one", "student_one", "student_two"])
    classroom = make_class(teacher)
    assignment = make_assignment(teacher, classroom)
    path = "/api/experiments/volcano/submit"
    body = {"answers": [1, 0], "assignment_id": assignment["id"], "submission_id": str(uuid4())}
    assert client.post(path, json=body, headers=auth(client)).status_code == 401
    assert teacher.post(path, json=body).status_code == 403
    assert outsider.post(path, json=body).status_code == 404
    join(student, classroom)
    assert student.post("/api/experiments/rainbow/submit", json=body).status_code == 422
    saved = student.post(path, json=body)
    assert saved.status_code == 201
    state_path = f'/api/school/assignments/{assignment["id"]}/state'
    assert teacher.post(state_path, json={"closed": True}).json()["closed"] is True
    repeated = student.post(path, json=body)
    assert repeated.status_code == 201 and repeated.json()["attempt_id"] == saved.json()["attempt_id"]
    assert student.post(path, json={**body, "submission_id": str(uuid4())}).status_code == 409
    assert student.post(path, json={**body, "assignment_id": None}).status_code == 409
    another = make_assignment(teacher, classroom)
    assert student.post(path, json={**body, "assignment_id": another["id"]}).status_code == 409
    assert teacher.post(state_path, json={"closed": False}).json()["closed"] is False
    assert student.post(path, json={**body, "submission_id": str(uuid4())}).status_code == 201
    assert len(student.get("/api/progress").json()["attempts"]) == 2


def test_join_is_idempotent_and_rotating_code_keeps_existing_memberships(accounts):
    teacher, first, second = (accounts[name] for name in ["teacher_one", "student_one", "student_two"])
    classroom = make_class(teacher)
    assert first.post("/api/school/join", json={"code": " " + classroom["join_code"].lower() + " "}).status_code == 200
    join(first, classroom)
    assert len(teacher.get("/api/school/teacher").json()["classes"][0]["students"]) == 1
    rotated = teacher.post(f'/api/school/classes/{classroom["id"]}/rotate-code', json={}).json()
    assert rotated["join_code"] != classroom["join_code"]
    assert second.post("/api/school/join", json={"code": classroom["join_code"]}).status_code == 404
    assert first.get("/api/school/student").json()["classes"][0]["id"] == classroom["id"]
    join(second, rotated)
    assert len(teacher.get("/api/school/teacher").json()["classes"][0]["students"]) == 2


def test_lesson_plans_persist_order_and_require_owner(accounts):
    teacher, other, student = (accounts[name] for name in ["teacher_one", "teacher_two", "student_one"])
    body = {"title": "  Химия и цвет  ", "objective": "Исследовать реакции", "notes": "Подготовить стол",
            "duration_minutes": 45, "experiment_ids": ["volcano", "rainbow"]}
    assert student.post("/api/school/plans", json=body).status_code == 403
    response = teacher.post("/api/school/plans", json=body)
    assert response.status_code == 201
    plan = response.json()
    assert plan["title"] == "Химия и цвет" and plan["experiment_ids"] == body["experiment_ids"]
    assert teacher.get("/api/school/teacher").json()["plans"] == [plan]
    assert other.get("/api/school/teacher").json()["plans"] == []
    path = f'/api/school/plans/{plan["id"]}/delete'
    assert other.post(path, json={}).status_code == 404
    assert student.post(path, json={}).status_code == 403
    deleted = teacher.post(path, json={})
    assert deleted.status_code == 204 and deleted.content == b""
    assert teacher.get("/api/school/teacher").json()["plans"] == []


def test_school_mutations_enforce_origin(accounts):
    teacher, student = accounts["teacher_one"], accounts["student_one"]
    classroom = make_class(teacher)
    assignment = make_assignment(teacher, classroom)
    bad_origin = {"Origin": "https://untrusted.example"}
    requests = [
        ("/api/school/classes", {"name": "Класс", "age": 12}),
        (f'/api/school/classes/{classroom["id"]}/rotate-code', {}),
        ("/api/school/assignments", {"classroom_id": classroom["id"], "experiment_id": "volcano", "title": "Опыт"}),
        (f'/api/school/assignments/{assignment["id"]}/state', {"closed": True}),
        ("/api/school/feedback", {"attempt_id": str(uuid4()), "feedback": "Текст"}),
        ("/api/school/plans", {"title": "План", "duration_minutes": 45, "experiment_ids": ["volcano"]}),
        (f'/api/school/plans/{uuid4()}/delete', {}),
    ]
    for path, body in requests:
        response = teacher.post(path, json=body, headers=bad_origin)
        assert response.status_code == 403 and response.headers["cache-control"] == "no-store"
    assert student.post("/api/school/join", json={"code": classroom["join_code"]}, headers=bad_origin).status_code == 403
    assert student.post("/api/school/join", json={"code": classroom["join_code"]}, headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert student.post("/api/school/join", json={"code": classroom["join_code"]}, headers={"Origin": "http://localhost:5173"}).status_code == 200


def test_school_validation(accounts):
    teacher, student = accounts["teacher_one"], accounts["student_one"]
    classroom = make_class(teacher)
    for body in [{"name": " ", "age": 12}, {"name": "a" * 121, "age": 12},
                 {"name": "Класс", "age": 7}, {"name": "Класс", "age": 16},
                 {"name": "Класс", "age": "12"}, {"name": "Класс", "age": True},
                 {"name": "Класс", "age": 12, "teacher_id": str(uuid4())}]:
        assert teacher.post("/api/school/classes", json=body).status_code == 422
    for code in ["abc", "a" * 9, "!!!!!!!!"]:
        assert student.post("/api/school/join", json={"code": code}).status_code == 422
    base = {"classroom_id": classroom["id"], "experiment_id": "volcano", "title": "Опыт"}
    for changes in [{"title": " "}, {"title": "a" * 121}, {"instructions": "a" * 2001},
                    {"due_at": "2027-01-01T12:00:00"}, {"due_at": "not-a-date"}, {"closed": True}]:
        assert teacher.post("/api/school/assignments", json={**base, **changes}).status_code == 422
    assert teacher.post("/api/school/assignments", json={**base, "experiment_id": "absent"}).status_code == 404
    assignment = make_assignment(teacher, classroom)
    assert teacher.post(f'/api/school/assignments/{assignment["id"]}/state', json={"closed": "false"}).status_code == 422
    assert teacher.post("/api/school/feedback", json={"attempt_id": str(uuid4()), "feedback": "a" * 2001}).status_code == 422
    base_plan = {"title": "Урок", "duration_minutes": 45, "experiment_ids": ["volcano"]}
    for changes in [{"title": " "}, {"duration_minutes": 4}, {"duration_minutes": 241},
                    {"duration_minutes": "45"}, {"duration_minutes": True}, {"experiment_ids": []},
                    {"experiment_ids": ["volcano", "volcano"]}, {"objective": "a" * 1001}, {"notes": "a" * 2001}]:
        assert teacher.post("/api/school/plans", json={**base_plan, **changes}).status_code == 422
    assert teacher.post("/api/school/plans", json={**base_plan, "experiment_ids": ["unknown"]}).status_code == 404
    assert teacher.get("/api/school/teacher").headers["cache-control"] == "no-store"
    assert student.get("/api/school/student").headers["cache-control"] == "no-store"
