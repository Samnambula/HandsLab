"""Read-only checks for a running production build. Uses only the standard library."""

import json
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


def check_deployment(base_url: str) -> None:
    base_url = base_url.rstrip("/")

    def fetch(path: str):
        try:
            with urlopen(base_url + path, timeout=10) as response:
                return response.status, response.headers, response.read()
        except HTTPError as error:
            return error.code, error.headers, error.read()

    deadline = time.monotonic() + 90
    while True:
        try:
            status, _, body = fetch("/health")
            if status == 200 and json.loads(body) == {"status": "ok"}:
                break
        except (URLError, TimeoutError, ValueError):
            pass
        if time.monotonic() >= deadline:
            raise AssertionError("The application and database did not become healthy in 90 seconds")
        time.sleep(2)

    status, headers, body = fetch("/")
    assert status == 200 and "text/html" in headers.get("Content-Type", ""), "Frontend is unavailable"
    html = body.decode("utf-8")
    assert 'id="root"' in html, "The response is not the HandsLab frontend"
    assets = re.findall(r'(?:src|href)="(/assets/[^"?]+\.(?:js|css))"', html)
    assert any(path.endswith(".js") for path in assets), "Built JavaScript is missing"
    for path in assets:
        status, headers, body = fetch(path)
        assert status == 200 and body, f"Built asset is unavailable: {path}"
        assert "text/html" not in headers.get("Content-Type", ""), f"Asset resolved to HTML: {path}"

    status, _, body = fetch("/api/experiments")
    experiments = json.loads(body)
    assert status == 200 and len(experiments) == 12, "The seeded experiment catalog is unavailable"
    assert {"robot-code", "bridge-lab"}.issubset({item["id"] for item in experiments}), "STEM labs are missing"
    status, _, body = fetch("/api/auth/me")
    assert status == 200 and json.loads(body) == {"user": None}, "Session endpoint is unavailable"
    assert fetch("/api/progress")[0] == 401, "Private progress must require authentication"
    status, headers, _ = fetch("/api/not-a-real-endpoint")
    assert status == 404 and "text/html" not in headers.get("Content-Type", ""), "Unknown API routes must not return the frontend"
    print("PASS: database health, frontend, built assets, 12 experiments, STEM labs, session API and private endpoint protection")


if __name__ == "__main__":
    check_deployment(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000")
