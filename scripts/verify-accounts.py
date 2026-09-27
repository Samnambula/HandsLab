"""Check real registration/login through Vite. Creates two synthetic test accounts."""
import secrets
from uuid import uuid4

import httpx

base = "http://127.0.0.1:5173"
password = secrets.token_urlsafe(20)
suffix = uuid4().hex[:10]
with httpx.Client(base_url=base, headers={"Origin": base}, timeout=20) as student:
    guest = student.post("/api/guests").json()["token"]
    saved = student.post("/api/experiments/volcano/submit", headers={"Authorization": "Bearer " + guest}, json={
        "answers": [1, 0], "prediction": "Проверка переноса прогресса", "observation": "Тестовый результат", "submission_id": str(uuid4())})
    assert saved.status_code == 201
    registration = student.post("/api/auth/register", headers={"Authorization": "Bearer " + guest}, json={
        "username": "student_" + suffix, "display_name": "Тестовый ученик", "role": "student", "password": password})
    assert registration.status_code == 201, registration.status_code
    assert "httponly" in registration.headers["set-cookie"].lower()
    assert registration.headers["cache-control"] == "no-store"
    assert student.get("/api/auth/me").json()["user"]["role"] == "student"
    assert student.get("/api/progress").json()["count"] == 1
    with httpx.Client(base_url=base, timeout=20) as legacy:
        assert legacy.get("/api/progress", headers={"Authorization": "Bearer " + guest}).status_code == 401
    assert student.post("/api/auth/logout", json={}, headers={"Origin": "https://untrusted.example"}).status_code == 403
    assert student.post("/api/auth/logout", json={}).status_code == 204
    assert student.get("/api/auth/me").json()["user"] is None
    assert student.post("/api/auth/login", json={"username": "student_" + suffix, "password": "wrong_password"}).status_code == 401
    assert student.post("/api/auth/login", json={"username": "STUDENT_" + suffix, "password": password}).status_code == 200
    assert student.get("/api/progress").json()["count"] == 1
    assert student.post("/api/auth/logout", json={}).status_code == 204
with httpx.Client(base_url=base, headers={"Origin": base}, timeout=20) as teacher:
    registration = teacher.post("/api/auth/register", json={
        "username": "teacher_" + suffix, "display_name": "Тестовый учитель", "role": "teacher", "password": password})
    assert registration.status_code == 201
    assert teacher.get("/api/auth/me").json()["user"]["role"] == "teacher"
    assert teacher.get("/api/progress").json()["count"] == 0
    assert teacher.post("/api/auth/logout", json={}).status_code == 204
print("PASS: student + teacher registration, cookies, guest transfer, isolation, login, logout, CSRF, live frontend proxy")
