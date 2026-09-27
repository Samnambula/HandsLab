"""Production configuration and public-file boundary, without a live database."""
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from pydantic import ValidationError

from app.config import Settings
from app.frontend import mount_frontend


def settings(**values):
    # Never read the developer's local .env or hosting credentials in unit tests.
    config = dict(_env_file=None, database_url="postgresql+psycopg://test:test@localhost/test",
                  storage_backend="local", supabase_url="", supabase_service_role_key="",
                  supabase_storage_bucket="handslab-media", frontend_dist_dir=None)
    config.update(values)
    return Settings(**config)


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_postgres_url_keeps_credentials_and_options(scheme):
    suffix = "user:p%40ss@db.example:6543/my_db?sslmode=require&connect_timeout=8"
    result = Settings(_env_file=None, database_url=f"{scheme}://{suffix}", storage_backend="local")
    assert result.database_url == f"postgresql+psycopg://{suffix}"


def test_local_storage_does_not_need_cloud_credentials():
    assert settings().storage_backend == "local"


@pytest.mark.parametrize("values", [
    {"supabase_url": ""},
    {"supabase_url": "http://example.supabase.co"},
    {"supabase_url": "https://example.supabase.co/storage"},
    {"supabase_url": "https://user:password@example.supabase.co"},
    {"supabase_service_role_key": ""},
    {"supabase_storage_bucket": "../private"},
])
def test_remote_storage_rejects_incomplete_configuration(values):
    config = {"_env_file": None, "storage_backend": "supabase",
              "supabase_url": "https://example.supabase.co", "supabase_service_role_key": "test-secret-key",
              "supabase_storage_bucket": "handslab-media"}
    config.update(values)
    with pytest.raises(ValidationError) as error:
        Settings(**config)
    assert "test-secret-key" not in str(error.value)


def test_remote_storage_accepts_project_url_and_hides_key_in_repr():
    result = Settings(_env_file=None, storage_backend="supabase", supabase_url="https://example.supabase.co/",
                      supabase_service_role_key="test-secret-key", supabase_storage_bucket="handslab-media")
    assert result.supabase_url == "https://example.supabase.co"
    assert "test-secret-key" not in repr(result)


@pytest.fixture
def frontend(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html><body>HandsLab</body></html>", encoding="utf-8")
    (dist / "assets").mkdir()
    (dist / "assets" / "app.js").write_text("window.HandsLab = true", encoding="utf-8")
    (dist / "assets" / "app.js.map").write_text("private source map", encoding="utf-8")
    (dist / ".env").write_text("private secret", encoding="utf-8")
    (tmp_path / "outside.txt").write_text("outside secret", encoding="utf-8")
    (dist / "server.py").write_text("private source", encoding="utf-8")
    (dist / "api").mkdir()
    (dist / "api" / "missing").write_text("not an API", encoding="utf-8")
    app = FastAPI()

    @app.get("/api/example")
    def example():
        return {"api": True}

    @app.get("/health")
    def health():
        return {"status": "ok"}

    mount_frontend(app, dist)
    with TestClient(app) as client:
        yield client


def test_frontend_and_api_share_origin(frontend):
    page = frontend.get("/")
    assert page.status_code == 200
    assert "HandsLab" in page.text
    assert page.headers["cache-control"] == "no-cache"
    assert page.headers["x-content-type-options"] == "nosniff"
    assert frontend.get("/index.html").status_code == 200
    assert frontend.get("/assets/app.js").text == "window.HandsLab = true"
    assert frontend.head("/assets/app.js").status_code == 200
    assert frontend.get("/api/example").json() == {"api": True}
    assert frontend.get("/health").json() == {"status": "ok"}


@pytest.mark.parametrize("path", [
    "/api", "/api/missing", "/api/missing/deep", "/missing", "/assets/missing.js",
    "/.env", "/server.py", "/assets/app.js.map", "/%2e%2e/outside.txt",
    "/assets/%2e%2e/%2e%2e/outside.txt", "/assets/%5c..%5coutside.txt",
])
def test_frontend_does_not_expose_source_or_convert_404_to_html(frontend, path):
    response = frontend.get(path)
    assert response.status_code == 404
    assert "secret" not in response.text and "HandsLab" not in response.text


def test_frontend_path_is_optional_but_must_be_a_build(tmp_path):
    app = FastAPI()
    mount_frontend(app, None)
    with TestClient(app) as client:
        assert client.get("/").status_code == 404
    with pytest.raises(RuntimeError, match="built index.html"):
        mount_frontend(app, tmp_path)


def test_start_script_is_linux_text():
    script = Path(__file__).parents[2] / "scripts" / "start-production.sh"
    assert b"\r\n" not in script.read_bytes()
