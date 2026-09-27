from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from app import media
from app.media_storage import LocalStorage, StorageUnavailable, SupabaseStorage


NAME = "a" * 32 + ".media"
ITEM = SimpleNamespace(storage_name=NAME, filename="результат.mp4", mime_type="video/mp4")
PAYLOAD = b"0123456789abcdefghijklmnopqrstuvwxyz"


def storage(handler):
    return SupabaseStorage("https://project.example", "test-service-secret", "handslab-media",
                           transport=httpx.MockTransport(handler))


def test_supabase_upload_and_delete_use_private_server_credentials_and_raw_body(tmp_path):
    requests = []

    def handler(request):
        requests.append(request)
        assert request.headers["authorization"] == "Bearer test-service-secret"
        assert request.headers["apikey"] == "test-service-secret"
        assert "/public/" not in request.url.path
        return httpx.Response(200, json={"Key": NAME})

    adapter = storage(handler)
    source = tmp_path / "upload.part"
    source.write_bytes(PAYLOAD)
    adapter.put(NAME, source, "video/mp4", len(PAYLOAD))
    assert requests[0].method == "POST"
    assert requests[0].url.path == f"/storage/v1/object/handslab-media/{NAME}"
    assert requests[0].content == PAYLOAD
    assert requests[0].headers["content-type"] == "video/mp4"
    assert requests[0].headers["content-length"] == str(len(PAYLOAD))
    assert requests[0].headers["x-upsert"] == "false"
    adapter.delete(NAME)
    assert requests[1].method == "DELETE"
    assert requests[1].url.path == "/storage/v1/object/handslab-media"
    assert requests[1].content == ('{"prefixes":["' + NAME + '"]}').encode()


class TrackedStream(httpx.SyncByteStream):
    def __init__(self, content):
        self.content = content
        self.closed = False
        self.read = False

    def __iter__(self):
        self.read = True
        yield self.content

    def close(self):
        self.closed = True


def proxy_client(adapter):
    app = FastAPI()

    @app.api_route("/file", methods=["GET", "HEAD"])
    def file(request: Request):
        try:
            return adapter.response(ITEM, request, media.PRIVATE_HEADERS)
        except StorageUnavailable:
            raise HTTPException(503, "Storage unavailable") from None

    return TestClient(app)


def test_remote_get_head_video_range_and_unsatisfiable_range_preserve_privacy():
    streams = []
    requests = []

    def handler(request):
        requests.append(request)
        assert request.url.path == f"/storage/v1/object/authenticated/handslab-media/{NAME}"
        requested_range = request.headers.get("range")
        status, body = 200, PAYLOAD
        headers = {"Content-Length": str(len(PAYLOAD)), "Content-Type": "text/html",
                   "Cache-Control": "public, max-age=999999", "Set-Cookie": "upstream=bad",
                   "Authorization": "Bearer test-service-secret", "Accept-Ranges": "bytes"}
        if requested_range == "bytes=4-9":
            status, body = 206, PAYLOAD[4:10]
            headers.update({"Content-Length": "6", "Content-Range": f"bytes 4-9/{len(PAYLOAD)}"})
        elif requested_range:
            status, body = 416, b"provider error should stay private"
            headers.update({"Content-Length": str(len(body)), "Content-Range": f"bytes */{len(PAYLOAD)}"})
        stream = TrackedStream(body)
        streams.append(stream)
        return httpx.Response(status, headers=headers, stream=stream)

    with proxy_client(storage(handler)) as client:
        result = client.get("/file")
        assert result.status_code == 200 and result.content == PAYLOAD
        assert streams[-1].closed
        assert result.headers["content-type"] == "video/mp4"
        assert result.headers["cache-control"] == "private, no-store"
        assert result.headers["cross-origin-resource-policy"] == "same-origin"
        assert "filename*=utf-8''" in result.headers["content-disposition"]
        assert "authorization" not in result.headers and "set-cookie" not in result.headers
        head = client.head("/file")
        assert head.status_code == 200 and head.content == b""
        assert head.headers["content-length"] == str(len(PAYLOAD))
        assert requests[-1].method == "HEAD"
        assert streams[-1].closed and not streams[-1].read
        partial = client.get("/file", headers={"Range": "bytes=4-9"})
        assert partial.status_code == 206 and partial.content == PAYLOAD[4:10]
        assert partial.headers["content-range"] == f"bytes 4-9/{len(PAYLOAD)}"
        failed = client.get("/file", headers={"Range": "bytes=9999-"})
        assert failed.status_code == 416 and failed.content == b""
        assert failed.headers["content-range"] == f"bytes */{len(PAYLOAD)}"
        assert streams[-1].closed and not streams[-1].read


@pytest.mark.parametrize("status,body,expected", [
    (404, {}, 404), (400, {"statusCode": "404"}, 404),
    (400, {"code": "NoSuchKey"}, 404), (403, {"message": "test-service-secret"}, 503),
    (500, {"message": "test-service-secret"}, 503), (302, {}, 503),
])
def test_remote_errors_and_redirects_are_not_exposed(status, body, expected):
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(status, json=body, headers={"Location": "https://untrusted.example"})

    with proxy_client(storage(handler)) as client:
        result = client.get("/file")
        assert result.status_code == expected
        assert "test-service-secret" not in result.text
        assert "location" not in result.headers
        assert len(requests) == 1


def test_remote_timeouts_become_retryable_storage_error(tmp_path):
    def handler(request):
        raise httpx.ReadTimeout("internal service details", request=request)

    adapter = storage(handler)
    source = tmp_path / "upload"
    source.write_bytes(PAYLOAD)
    with pytest.raises(StorageUnavailable, match="unavailable"):
        adapter.put(NAME, source, "video/mp4", len(PAYLOAD))
    with proxy_client(adapter) as client:
        result = client.get("/file")
        assert result.status_code == 503
        assert "internal service" not in result.text


@pytest.mark.parametrize("details,valid", [({"public": False}, True), ({"public": True}, False), ({}, False)])
def test_startup_verification_requires_an_existing_private_bucket(details, valid):
    def handler(request):
        assert request.method == "GET" and request.url.path == "/storage/v1/bucket/handslab-media"
        return httpx.Response(200, json=details)

    adapter = storage(handler)
    if valid:
        adapter.verify()
    else:
        with pytest.raises(StorageUnavailable, match="private"):
            adapter.verify()


@pytest.mark.parametrize("name", ["../secret", "a.media", "A" * 32 + ".media", "/" + NAME])
def test_storage_names_cannot_escape_local_root_or_remote_object_path(tmp_path, name):
    adapter = storage(lambda request: pytest.fail("Invalid name must not send a request"))
    with pytest.raises(HTTPException) as error:
        adapter.delete(name)
    assert error.value.status_code == 404
    with pytest.raises(HTTPException):
        LocalStorage(tmp_path).path(name)


@pytest.mark.parametrize("fails_during", ["upload", "commit"])
def test_save_failure_rolls_back_metadata_and_cleans_remote_object(monkeypatch, tmp_path, fails_during):
    attempt = SimpleNamespace(id=str(uuid4()), assignment_id=None)
    db = Mock()
    db.scalar.side_effect = [attempt, None, 0]
    adapter = Mock()
    monkeypatch.setattr(media, "get_storage", lambda: adapter)
    if fails_during == "upload":
        adapter.put.side_effect = StorageUnavailable("Timeout after upload")
    else:
        db.commit.side_effect = RuntimeError("Database commit failed")
    with pytest.raises((StorageUnavailable, RuntimeError)):
        media.save_upload(db, SimpleNamespace(role="student", guest_id="guest"), attempt.id,
                          uuid4(), "result.mp4", "video/mp4", len(PAYLOAD), "digest", tmp_path / "upload")
    db.rollback.assert_called_once()
    adapter.delete.assert_called_once_with(adapter.put.call_args.args[0])
