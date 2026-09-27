"""Smoke test the running frontend proxy, API and persistent project database.

Creates an isolated guest profile with one attempt per catalog experiment in the local development DB.
Run with backend/.venv/Scripts/python.exe scripts/verify-live.py after start.bat.
"""
import json
from pathlib import Path
from uuid import uuid4

import httpx
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL

root = Path(__file__).resolve().parents[1]
config = json.loads((root / '.local/database.json').read_text())
catalog = json.loads((root / 'backend/app/data/catalog.json').read_text(encoding='utf-8'))
engine = create_engine(URL.create('postgresql+psycopg', username='handslab', password=config['password'], host='127.0.0.1', port=config['port'], database='handslab'))
with httpx.Client(base_url='http://127.0.0.1:5173', timeout=15) as client:
    direct = httpx.get('http://127.0.0.1:8000/api/experiments', timeout=15)
    direct.raise_for_status()
    proxied = client.get('/api/experiments')
    proxied.raise_for_status()
    assert direct.json() == proxied.json()
    assert len(proxied.json()) == len(catalog['experiments'])
    for path in ['/backend/.env', '/.local/database.json', '/@fs/' + (root / '.local/database.json').as_posix()]:
        assert client.get(path).status_code == 403, 'Development files must not be served by Vite'
    guest = client.post('/api/guests')
    assert guest.status_code == 201
    client.headers['Authorization'] = 'Bearer ' + guest.json()['token']
    ids = []
    for item in catalog['experiments']:
        match = client.post('/api/match', json={'materials': item['materials'], 'age': item['age'][0], 'only_available': True})
        match.raise_for_status()
        assert any(row['x']['id'] == item['id'] and row['ready'] for row in match.json()) == bool(item['materials'])
        body = {'answers': [q['correct'] for q in item['quiz']], 'prediction': 'live-smoke-prediction', 'observation': 'live-smoke-observation', 'submission_id': str(uuid4())}
        if item.get('lab') == 'programming':
            body['lab'] = {'kind': 'programming', 'challenge': 'delivery', 'code': 'left repeat 5 { forward } right repeat 5 { forward }'}
        elif item.get('lab') == 'engineering':
            body['lab'] = {'kind': 'engineering', 'span_cm': 40, 'width_cm': 10, 'layers': 3, 'load_g': 500, 'orientation': 'flat'}
        path = '/api/experiments/' + item['id'] + '/submit'
        result = client.post(path, json=body)
        assert result.status_code == 201
        saved = result.json()
        assert saved['score'] == saved['total'] == len(item['quiz'])
        assert client.post(path, json=body).json()['attempt_id'] == saved['attempt_id']
        ids.append(saved['attempt_id'])
    progress = client.get('/api/progress').json()
    assert progress['count'] == len(progress['attempts']) == len(catalog['experiments'])
    assert progress['level'] == 'STEM-мастер' and len(progress['badges']) == 3
    with engine.connect() as connection:
        for id in ids:
            row = connection.execute(text('SELECT prediction, observation, score, total FROM attempts WHERE id=:id'), {'id': id}).one()
            assert row.prediction == 'live-smoke-prediction' and row.observation == 'live-smoke-observation'
            assert row.score == row.total
        browser_attempts = connection.scalar(text("SELECT count(*) FROM attempts WHERE observation=:observation"), {'observation': 'Проверка связи: наблюдение сохранено из браузера.'})
    print(json.dumps({'proxy': 'ok', 'all_experiments': len(ids), 'idempotent_retries': len(ids), 'postgres_saved_attempts': len(ids), 'browser_saved_attempts': browser_attempts, 'private_files': '403'}, ensure_ascii=False))
engine.dispose()
