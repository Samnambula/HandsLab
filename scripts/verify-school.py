"""Real HTTP school workflow through the frontend proxy; creates synthetic demo records."""
from datetime import datetime, timezone
from uuid import uuid4
import httpx

BASE = "http://127.0.0.1:5173"
suffix = uuid4().hex[:8]
password = "ClassroomDemo_2026"


def call(client, method, path, body=None, expected=200):
    response = client.request(method, "/api" + path, json=body)
    assert response.status_code == expected, (path, response.status_code, response.text)
    return response.json() if response.content else None


def register(client, role):
    username = f"school_{role}_{suffix}"
    user = call(client, "POST", "/auth/register", {
        "username": username, "display_name": "Демо-учитель" if role == "teacher" else "Демо-ученик",
        "password": password, "role": role,
    }, 201)["user"]
    return user


with httpx.Client(base_url=BASE, headers={"Origin": BASE}, timeout=20) as teacher, \
     httpx.Client(base_url=BASE, headers={"Origin": BASE}, timeout=20) as student, \
     httpx.Client(base_url=BASE, headers={"Origin": BASE}, timeout=20) as outsider:
    teacher_user = register(teacher, "teacher")
    student_user = register(student, "student")
    call(outsider, "GET", "/school/teacher", expected=401)
    call(student, "GET", "/school/teacher", expected=403)
    call(teacher, "GET", "/school/student", expected=403)
    classroom = call(teacher, "POST", "/school/classes", {"name": "Демо: исследователи 6А", "age": 12}, 201)
    code = classroom["join_code"]
    classroom = call(teacher, "POST", f'/school/classes/{classroom["id"]}/rotate-code', {})
    assert classroom["join_code"] != code
    call(student, "POST", "/school/join", {"code": code}, expected=404)
    call(student, "POST", "/school/join", {"code": classroom["join_code"].lower()})
    call(student, "POST", "/school/join", {"code": classroom["join_code"]})
    assignment = call(teacher, "POST", "/school/assignments", {
        "classroom_id": classroom["id"], "experiment_id": "volcano", "title": "Исследуем реакцию соды",
        "instructions": "Запиши прогноз, проведи опыт со взрослым и опиши наблюдения.",
        "due_at": datetime(2030, 9, 30, 12, tzinfo=timezone.utc).isoformat(),
    }, 201)
    plan = call(teacher, "POST", "/school/plans", {
        "title": "Наблюдаем и объясняем", "objective": "Сравнить гипотезу с результатом опыта.",
        "notes": "Обсуждение в парах, затем общий разбор.", "duration_minutes": 45,
        "experiment_ids": ["volcano", "lava"],
    }, 201)
    payload = {"answers": [1, 0], "prediction": "Ожидаю пену", "observation": "Выделились пузырьки газа",
               "submission_id": str(uuid4()), "assignment_id": assignment["id"]}
    result = call(student, "POST", "/experiments/volcano/submit", payload, 201)
    assert result["score"] == result["total"] == 2
    call(teacher, "POST", "/school/feedback", {"attempt_id": result["attempt_id"], "feedback": "Точное наблюдение. Объясни, откуда взялся газ."})
    call(student, "POST", "/experiments/volcano/submit", {
        "answers": [0, 0], "observation": "Личная тренировка, не для журнала класса", "submission_id": str(uuid4()),
    }, 201)
    dashboard = call(teacher, "GET", "/school/teacher")
    assert len(dashboard["classes"][0]["students"]) == 1
    assert len(dashboard["results"]) == 1
    row = dashboard["results"][0]
    assert row["attempt_id"] == result["attempt_id"] and row["observation"] == payload["observation"]
    assert row["student_id"] == student_user["id"]
    learner = call(student, "GET", "/school/student")
    assert learner["assignments"][0]["feedback"].startswith("Точное наблюдение")
    call(teacher, "POST", f'/school/assignments/{assignment["id"]}/state', {"closed": True})
    assert call(student, "POST", "/experiments/volcano/submit", payload, 201)["attempt_id"] == result["attempt_id"]
    call(student, "POST", "/experiments/volcano/submit", {**payload, "submission_id": str(uuid4())}, expected=409)
    call(teacher, "POST", f'/school/assignments/{assignment["id"]}/state', {"closed": False})
    temporary = call(teacher, "POST", "/school/plans", {
        "title": "Проверка удаления", "objective": "", "notes": "", "duration_minutes": 15, "experiment_ids": ["volcano"],
    }, 201)
    call(teacher, "POST", f'/school/plans/{temporary["id"]}/delete', {}, 204)
    assert [item["id"] for item in call(teacher, "GET", "/school/teacher")["plans"]] == [plan["id"]]
    call(teacher, "POST", "/auth/logout", {}, 204)
    call(teacher, "POST", "/auth/login", {"username": teacher_user["username"], "password": password})
    assert len(call(teacher, "GET", "/school/teacher")["assignments"]) == 1
    print("School workflow passed through frontend proxy: roles, class, rotated code, join, assignment, quiz, feedback, privacy, close/reopen, plans, persistence.")
    print("Synthetic teacher:", teacher_user["username"])
    print("Synthetic student:", student_user["username"])
