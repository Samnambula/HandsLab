from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.labs import run_engineering, run_programming
from app.schemas import EngineeringConfig, ProgrammingConfig
from test_api import client, auth
from test_school import accounts, join, make_assignment, make_class

ROBOT = {"kind": "programming", "challenge": "delivery", "code": "left repeat 5 { forward } right repeat 5 { forward }"}
BRIDGE = {"kind": "engineering", "span_cm": 40, "width_cm": 10, "layers": 3, "load_g": 500, "orientation": "flat"}


def robot(code=None, challenge="delivery"):
    return run_programming(ProgrammingConfig(**{**ROBOT, "challenge": challenge, **({"code": code} if code is not None else {})}))


def bridge(**changes):
    return run_engineering(EngineeringConfig(**{**BRIDGE, **changes}))


def test_robot_successful_routes_and_trace():
    report = robot()
    assert report["success"] is True and report["reason"] == "goal"
    assert report["steps"] == 12 and len(report["trace"]) == 13
    assert report["trace"][0] == {"x": 0, "y": 5, "direction": "east", "command": "start", "line": 0}
    assert (report["trace"][-1]["x"], report["trace"][-1]["y"]) == (5, 0)
    stairs = robot("repeat 5 { forward left forward right }", "stairs")
    assert stairs["success"] is True and stairs["steps"] == 20
    assert len(stairs["grid"]["obstacles"]) == 25
    assert all(0 <= frame["x"] < 6 and 0 <= frame["y"] < 6 for frame in stairs["trace"])


def test_robot_collision_boundary_conditions_comments_and_final_position():
    collision = robot("forward\nforward\nleft")
    assert collision["reason"] == "collision" and collision["steps"] == 2
    assert collision["trace"][-1] == {"x": 1, "y": 5, "direction": "east", "command": "forward", "line": 2}
    assert robot("right forward")["reason"] == "collision"
    report = robot("# A comment\nFORWARD\nif_clear { forward }\nLEFT\nif_clear { forward }")
    assert report["steps"] == 3 and report["trace"][-1]["line"] == 5
    assert (report["trace"][-1]["x"], report["trace"][-1]["y"]) == (1, 4)
    assert robot(ROBOT["code"] + " right forward")["reason"] == "incomplete"
    assert robot("repeat 4 { left }")["trace"][-1]["direction"] == "east"


@pytest.mark.parametrize("code,line", [
    ("forward\njump", 2), ("forward;", 1), ("repeat { forward }", 1), ("repeat 0 { forward }", 1),
    ("repeat 21 { forward }", 1), ("repeat -1 { forward }", 1), ("repeat 2 forward", 1),
    ("if_clear forward", 1), ("repeat 2 {\nforward", 1), ("forward\n}", 2),
    ("repeat 2 { if_clear { repeat 2 { if_clear { forward } } } }", 1),
    ("__import__('os')", 1), ("repeat " + "9" * 100 + " { forward }", 1),
])
def test_robot_invalid_programs_report_line(code, line):
    with pytest.raises(HTTPException) as error:
        robot(code)
    assert error.value.status_code == 422 and error.value.detail.startswith(f"Строка {line}:")


def test_robot_limits_stop_execution_without_expanding_program():
    report = robot("repeat 20 { repeat 20 { repeat 20 { right } } }")
    assert report["reason"] == "limit" and report["steps"] == 200 and len(report["trace"]) == 201
    no_moves = robot("repeat 20 { repeat 20 { " + "if_clear { } " * 100 + "} }")
    assert no_moves["reason"] == "limit" and no_moves["steps"] == 0
    with pytest.raises(HTTPException):
        robot("right " * 301)


def test_engineering_reference_values_and_goal():
    result = bridge()
    assert result["deflection_mm"] == pytest.approx(1.8167)
    assert result["deflection_limit_mm"] == pytest.approx(2.6667)
    assert result["stress_mpa"] == pytest.approx(.8175)
    assert result["strength_limit_mpa"] == 12
    assert result["material_cm3"] == 240
    assert result["max_load_g"] == pytest.approx(733.9)
    assert result["success"] is True and result["goal_met"] is True


def test_engineering_parameter_effects_and_distinct_challenge_goal():
    base = bridge()
    assert bridge(load_g=1000)["deflection_mm"] == pytest.approx(base["deflection_mm"] * 2, abs=.0001)
    assert bridge(span_cm=80)["deflection_mm"] == pytest.approx(base["deflection_mm"] * 8, abs=.0005)
    assert bridge(width_cm=20)["deflection_mm"] == pytest.approx(base["deflection_mm"] / 2, abs=.0001)
    assert bridge(layers=6)["deflection_mm"] == pytest.approx(base["deflection_mm"] / 8, abs=.0001)
    assert bridge(orientation="edge")["deflection_mm"] < base["deflection_mm"]
    assert bridge(orientation="edge")["material_cm3"] == base["material_cm3"]
    failed = bridge(span_cm=80, width_cm=4, layers=1, load_g=2000)
    assert failed["success"] is False and failed["goal_met"] is False
    for changes in [{"span_cm": 20}, {"load_g": 50}, {"layers": 4}]:
        result = bridge(**changes)
        assert result["success"] is True and result["goal_met"] is False


def test_labs_public_endpoint_and_validation(client):
    for body in [ROBOT, BRIDGE]:
        response = client.post("/api/labs/run", json=body)
        assert response.status_code == 200 and response.json()["success"] is True
        assert response.json()["config"] == body
    for changes in [{"span_cm": 19}, {"span_cm": 81}, {"width_cm": 3}, {"width_cm": 21},
                    {"layers": 0}, {"layers": 9}, {"layers": 1.5}, {"layers": True},
                    {"load_g": 49}, {"load_g": 2001}, {"load_g": "500"}, {"width_cm": False},
                    {"orientation": "sideways"}, {"success": True}]:
        assert client.post("/api/labs/run", json={**BRIDGE, **changes}).status_code == 422
    for changes in [{"challenge": "unknown"}, {"code": ""}, {"code": "a" * 4001}, {"code": "jump"}, {"trace": []}]:
        assert client.post("/api/labs/run", json={**ROBOT, **changes}).status_code == 422
    assert client.post("/api/labs/run", json={"kind": "arbitrary"}).status_code == 422
    assert client.post("/api/labs/run", json={**BRIDGE, "span_cm": 40.5, "width_cm": 8.5, "load_g": 500.5}).status_code == 200


def test_lab_submission_requires_matching_config_and_server_saves_report(client):
    headers = auth(client)
    path = "/api/experiments/robot-code/submit"
    base = {"answers": [1, 0, 2], "submission_id": str(uuid4())}
    assert client.post(path, json=base, headers=headers).status_code == 422
    assert client.post(path, json={**base, "lab": BRIDGE}, headers=headers).status_code == 422
    assert client.post("/api/experiments/volcano/submit", json={"answers": [1, 0], "lab": ROBOT}, headers=headers).status_code == 422
    assert client.post(path, json={**base, "lab": {**ROBOT, "code": "jump"}}, headers=headers).status_code == 422
    body = {**base, "lab": {**ROBOT, "code": "forward forward"}}
    result = client.post(path, json=body, headers=headers)
    assert result.status_code == 201 and result.json()["score"] == 3
    assert client.post(path, json=body, headers=headers).json() == result.json()
    assert client.post(path, json={**body, "lab": ROBOT}, headers=headers).status_code == 409
    attempt = client.get("/api/progress", headers=headers).json()["attempts"][0]
    assert attempt["lab_result"]["config"] == body["lab"]
    assert attempt["lab_result"]["reason"] == "collision" and attempt["lab_result"]["success"] is False
    assert attempt["score"] == 3  # Learning from a failed run does not invalidate the quiz.
    report = client.post("/api/labs/run", json=body["lab"]).json()
    assert attempt["lab_result"] == report
    bridge_saved = client.post("/api/experiments/bridge-lab/submit", headers=headers,
                               json={"answers": [0, 1, 2], "lab": BRIDGE})
    assert bridge_saved.status_code == 201
    assert client.get("/api/progress", headers=headers).json()["attempts"][-1]["lab_result"]["goal_met"] is True


def test_assigned_lab_report_visible_to_teacher_and_student_with_feedback(accounts):
    teacher, student, other = (accounts[key] for key in ["teacher_one", "student_one", "teacher_two"])
    classroom = make_class(teacher)
    join(student, classroom)
    assignment = make_assignment(teacher, classroom, experiment_id="bridge-lab")
    body = {"answers": [0, 1, 2], "assignment_id": assignment["id"], "lab": BRIDGE, "submission_id": str(uuid4())}
    saved = student.post("/api/experiments/bridge-lab/submit", json=body)
    assert saved.status_code == 201
    attempt = saved.json()["attempt_id"]
    row = teacher.get("/api/school/teacher").json()["results"][0]
    assert row["lab_result"] == student.get("/api/school/student").json()["assignments"][0]["lab_result"]
    assert row["lab_result"]["config"] == BRIDGE and row["lab_result"]["goal_met"] is True
    assert other.get("/api/school/teacher").json()["results"] == []
    assert teacher.post("/api/school/feedback", json={"attempt_id": attempt, "feedback": "Сравни с положением на ребре"}).status_code == 200
    assert student.get("/api/school/student").json()["assignments"][0]["feedback"] == "Сравни с положением на ребре"
    assert teacher.post(f'/api/school/assignments/{assignment["id"]}/state', json={"closed": True}).status_code == 200
    assert student.post("/api/experiments/bridge-lab/submit", json=body).json()["attempt_id"] == attempt
    assert student.post("/api/experiments/bridge-lab/submit", json={**body, "submission_id": str(uuid4())}).status_code == 409
