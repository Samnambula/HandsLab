import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.db import get_db
from app.main import app
from app.seed import seed


@pytest.fixture
def client():
    # Use a transaction so tests never erase existing data.
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.fail("Set TEST_DATABASE_URL to a migrated PostgreSQL test database")
    engine = create_engine(url)
    with engine.connect() as connection:
        transaction = connection.begin()
        session = Session(bind=connection, join_transaction_mode="create_savepoint")
        seed(session)
        app.dependency_overrides[get_db] = lambda: session
        try:
            with TestClient(app) as client:
                yield client
        finally:
            app.dependency_overrides.clear()
            session.close()
            transaction.rollback()
    engine.dispose()


def auth(client):
    response = client.post("/api/guests")
    assert response.status_code == 201
    return {"Authorization": "Bearer " + response.json()["token"]}


def test_catalog_and_age(client):
    assert client.get("/health").json() == {"status": "ok"}
    all_items = client.get("/api/experiments").json()
    assert len(all_items) == 12
    assert all("correct" not in q for e in all_items for q in e["quiz"])
    assert all(e["age"][0] <= 8 <= e["age"][1] for e in client.get("/api/experiments?age=8").json())
    assert client.get("/api/experiments", params={"search": "ВУЛКАН"}).json()[0]["id"] == "volcano"
    assert client.get("/api/experiments/absent").status_code == 404
    assert client.get("/api/experiments?age=3").status_code == 422


def test_matching(client):
    payload = {"materials": ["soda", "vinegar", "bottle", "tray", "spoon", "soda"], "age": 12}
    result = client.post("/api/match", json=payload).json()
    assert result[0]["x"]["id"] == "volcano"
    assert result[0]["score"] == 1 and result[0]["ready"]
    assert all(x["score"] <= 1 for x in result)
    result = client.post("/api/match", json={"materials": ["soda"], "age": 12}).json()
    assert result[0]["missing_materials"] == ["bottle", "spoon", "tray", "vinegar"]
    assert client.post("/api/match", json={"materials": ["soda"], "age": 12, "only_available": True}).json() == []
    assert client.post("/api/match", json={"materials": [], "age": 12}).json() == []
    assert client.post("/api/match", json={"materials": ["unknown"], "age": 12}).status_code == 422


def test_submission_isolation_and_repeat(client):
    first, second = auth(client), auth(client)
    endpoint = "/api/experiments/volcano/submit"
    body = {"answers": [1, 0], "prediction": "Появится пена", "observation": "Вижу пузырьки"}
    assert client.post(endpoint, json=body).status_code == 401
    assert client.get("/api/progress", headers={"Authorization": "Bearer wrong"}).status_code == 401
    result = client.post(endpoint, json=body, headers=first)
    assert result.status_code == 201
    assert result.json()["score"] == 2
    assert result.json()["correct_answers"] == [1, 0]
    assert client.post(endpoint, json={"answers": [0, 1]}, headers=first).json()["score"] == 0
    progress = client.get("/api/progress", headers=first).json()
    assert progress["count"] == 1 and len(progress["attempts"]) == 2
    assert progress["attempts"][0]["observation"] == "Вижу пузырьки"
    assert progress["badges"] == ["Первый опыт"]
    assert client.get("/api/progress", headers=second).json()["count"] == 0


@pytest.mark.parametrize("body", [{"answers": [1]}, {"answers": [1, 99]}, {"answers": [-1, 0]},
    {"answers": [True, 0]}, {"answers": [1, 0], "score": 999}])
def test_bad_answers_do_not_save(client, body):
    headers = auth(client)
    assert client.post("/api/experiments/volcano/submit", json=body, headers=headers).status_code == 422
    assert client.get("/api/progress", headers=headers).json()["count"] == 0


def test_seed_repeat_and_cors(client):
    assert len(client.get("/api/experiments").json()) == 12
    response = client.options("/api/match", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"})
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    response = client.options("/api/match", headers={"Origin": "https://untrusted.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in response.headers


def test_retry_submission_is_idempotent(client):
    from uuid import uuid4
    headers = auth(client)
    body = {"answers": [1, 0], "submission_id": str(uuid4())}
    path = "/api/experiments/volcano/submit"
    first = client.post(path, json=body, headers=headers)
    again = client.post(path, json=body, headers=headers)
    assert first.status_code == again.status_code == 201
    assert first.json()["attempt_id"] == again.json()["attempt_id"]
    assert len(client.get("/api/progress", headers=headers).json()["attempts"]) == 1
    body["answers"] = [0, 0]
    assert client.post(path, json=body, headers=headers).status_code == 409


def test_all_experiments_and_progress_levels(client):
    from pathlib import Path
    import json
    source = json.loads((Path(__file__).parents[1] / 'app/data/catalog.json').read_text(encoding='utf-8'))
    headers = auth(client)
    known = {m['id'] for m in client.get('/api/materials').json()}
    for index, item in enumerate(source['experiments'], 1):
        public = client.get('/api/experiments/' + item['id'])
        assert public.status_code == 200
        assert public.json()['materials'] == item['materials']
        assert set(item['materials']) <= known
        for age in range(8, 16):
            rows = client.post('/api/match', json={'materials': item['materials'], 'age': age, 'only_available': True}).json()
            matching = [r for r in rows if r['x']['id'] == item['id']]
            assert bool(matching) == (bool(item['materials']) and item['age'][0] <= age <= item['age'][1])
            assert all(r['ready'] and r['score'] == 1 and not r['missing_materials'] for r in matching)
        body = {'answers': [q['correct'] for q in item['quiz']], 'prediction': 'Прогноз', 'observation': 'Наблюдение'}
        if item.get('lab'):
            from test_labs import ROBOT, BRIDGE
            body['lab'] = ROBOT if item['lab'] == 'programming' else BRIDGE
        saved = client.post('/api/experiments/' + item['id'] + '/submit', headers=headers, json=body)
        assert saved.status_code == 201
        assert saved.json()['score'] == saved.json()['total'] == len(item['quiz'])
        progress = client.get('/api/progress', headers=headers).json()
        assert progress['count'] == index
        assert progress['level'] == ('Исследователь' if index < 3 else 'Экспериментатор' if index < 7 else 'STEM-мастер')
    assert len(progress['badges']) == 3
    assert all(a['prediction'] == 'Прогноз' and a['observation'] == 'Наблюдение' for a in progress['attempts'])


@pytest.mark.parametrize('body', [
    {'materials': ['water'], 'age': 7}, {'materials': ['water'], 'age': 16},
    {'materials': ['water'], 'age': 12, 'extra': True},
    {'materials': ['water'] * 101, 'age': 12},
])
def test_invalid_matching(client, body):
    assert client.post('/api/match', json=body).status_code == 422


def test_search_whitespace_and_limits(client):
    assert client.get('/api/experiments', params={'search': '  ВУЛКАН  '}).json()[0]['id'] == 'volcano'
    assert client.get('/api/experiments', params={'search': 'x' * 101}).status_code == 422
    headers = auth(client)
    path = '/api/experiments/volcano/submit'
    for body in [{'answers': [1, 0], 'prediction': 'x' * 2001}, {'answers': [1, 0], 'observation': 'x' * 2001}, {'answers': [1, 0], 'submission_id': 'invalid'}, {'answers': ['1', 0]}]:
        assert client.post(path, json=body, headers=headers).status_code == 422
    assert client.get('/api/progress', headers=headers).json()['attempts'] == []


def test_database_outage_returns_503():
    from sqlalchemy.exc import OperationalError
    def unavailable():
        raise OperationalError('SELECT 1', {}, Exception('private connection details'))
    app.dependency_overrides[get_db] = unavailable
    try:
        with TestClient(app) as client:
            for path in ['/health', '/api/materials', '/api/experiments']:
                response = client.get(path)
                assert response.status_code == 503
                assert 'private' not in response.text
    finally:
        app.dependency_overrides.clear()
