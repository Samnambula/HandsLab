import struct
import zlib
import json
from uuid import uuid4

import httpx
import pytest

from app import media
from app.media_validation import valid_media
from app.media_storage import SupabaseStorage
from test_api import client, auth
from test_school import accounts, join, make_assignment, make_class


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)


def tiny_png(rgb=b"\x25\x48\x3e"):
    return b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + \
        png_chunk(b"IDAT", zlib.compress(b"\x00" + rgb)) + png_chunk(b"IEND", b"")


def box(kind, payload):
    return struct.pack(">I", len(payload) + 8) + kind + payload


def video_container(quicktime=False):
    # A structural container fixture. Playback codec decoding is not part of validation.
    brand = b"qt  " if quicktime else b"mp42"
    return box(b"ftyp", brand + b"\x00\x00\x00\x00" + brand) + \
        box(b"moov", box(b"trak", box(b"mdia", box(b"hdlr", b"\x00" * 8 + b"vide" + b"\x00" * 12)))) + \
        box(b"mdat", b"\x00\x00\x00\x01\x09\x10")


@pytest.fixture(autouse=True)
def upload_storage(tmp_path, monkeypatch):
    monkeypatch.setattr(media.settings, "upload_dir", tmp_path / "uploads")
    return tmp_path / "uploads"


def save_attempt(student, assignment=None):
    body = {"answers": [1, 0]}
    if assignment:
        body["assignment_id"] = assignment["id"]
    response = student.post("/api/experiments/volcano/submit", json=body)
    assert response.status_code == 201, response.text
    return response.json()["attempt_id"]


def upload(student, attempt_id, *, data=None, mime="image/png", filename="результат.png", upload_id=None, headers=None):
    return student.post(f"/api/attempts/{attempt_id}/media", params={"filename": filename, "upload_id": upload_id or str(uuid4())},
                        headers={"Content-Type": mime, **(headers or {})}, content=tiny_png() if data is None else data)


def test_student_can_attach_retrieve_list_and_delete_private_photo(accounts, upload_storage):
    student = accounts["student_one"]
    attempt_id = save_attempt(student)
    response = upload(student, attempt_id, filename="../папка\\результат.png")
    assert response.status_code == 201, response.text
    item = response.json()
    assert item["attempt_id"] == attempt_id and item["kind"] == "image" and item["filename"] == "результат.png"
    assert item["mime_type"] == "image/png" and item["size_bytes"] == len(tiny_png())
    assert set(item) == {"id", "attempt_id", "filename", "mime_type", "size_bytes", "kind", "created_at", "url"}
    assert student.get(f"/api/attempts/{attempt_id}/media").json() == [item]
    progress = student.get("/api/progress").json()["attempts"][0]
    assert progress["media"] == [item] and progress["assignment_closed"] is False
    downloaded = student.get(item["url"])
    assert downloaded.content == tiny_png()
    assert downloaded.headers["content-type"] == "image/png"
    assert downloaded.headers["x-content-type-options"] == "nosniff"
    assert "no-store" in downloaded.headers["cache-control"]
    assert "inline;" in downloaded.headers["content-disposition"]
    assert downloaded.headers["cross-origin-resource-policy"] == "same-origin"
    assert len(list(upload_storage.glob("*.media"))) == 1 and not list(upload_storage.glob("*.part"))
    deleted = student.post(item["url"] + "/delete", json={})
    assert deleted.status_code == 204 and deleted.content == b""
    assert student.get(item["url"]).status_code == 404
    assert student.get(f"/api/attempts/{attempt_id}/media").json() == []
    assert list(upload_storage.iterdir()) == []


def test_media_private_to_owner_and_assignment_teacher(client, accounts):
    teacher, other, student, outsider = (accounts[key] for key in ["teacher_one", "teacher_two", "student_one", "student_two"])
    classroom = make_class(teacher)
    assignment = make_assignment(teacher, classroom)
    join(student, classroom)
    join(outsider, classroom)
    shared_id = save_attempt(student, assignment)
    private_id = save_attempt(student)
    shared = upload(student, shared_id).json()
    private = upload(student, private_id).json()
    for item in [shared, private]:
        for stranger in [other, outsider]:
            assert stranger.get(item["url"]).status_code == 404
            assert stranger.head(item["url"]).status_code == 404
            assert stranger.get(f'/api/attempts/{item["attempt_id"]}/media').status_code == 404
        assert client.get(item["url"], headers=auth(client)).status_code == 401
        assert client.post(item["url"] + "/delete", json={}).status_code == 401
    assert teacher.get(shared["url"]).content == tiny_png()
    assert teacher.get(private["url"]).status_code == 404
    assert teacher.get(f"/api/attempts/{shared_id}/media").json() == [shared]
    results = teacher.get("/api/school/teacher").json()["results"]
    assert next(row for row in results if row["attempt_id"] == shared_id)["media"] == [shared]
    assert student.get("/api/school/student").json()["assignments"][0]["media"] == [shared]
    assert outsider.get("/api/school/student").json()["assignments"][0]["media"] == []
    assert teacher.post(shared["url"] + "/delete", json={}).status_code == 403
    assert outsider.post(shared["url"] + "/delete", json={}).status_code == 404
    assert upload(outsider, shared_id).status_code == 404
    assert upload(teacher, shared_id).status_code == 403
    assert upload(teacher, save_attempt(teacher)).status_code == 403
    assert upload(client, shared_id, headers=auth(client)).status_code == 401


def test_upload_retries_are_idempotent_and_reject_changed_payload(accounts, upload_storage):
    student = accounts["student_one"]
    attempt = save_attempt(student)
    upload_id = str(uuid4())
    first = upload(student, attempt, upload_id=upload_id)
    assert first.status_code == 201
    assert upload(student, attempt, upload_id=upload_id).json() == first.json()
    assert len(list(upload_storage.iterdir())) == 1
    for changes in [{"filename": "other.png"}, {"data": tiny_png(b"\x01\x02\x03")}]:
        assert upload(student, attempt, upload_id=upload_id, **changes).status_code == 409
    assert len(student.get(f"/api/attempts/{attempt}/media").json()) == 1
    assert len(list(upload_storage.iterdir())) == 1


def test_closed_assignment_keeps_reading_and_exact_retry_but_blocks_changes(accounts):
    teacher, student = accounts["teacher_one"], accounts["student_one"]
    classroom = make_class(teacher)
    join(student, classroom)
    assignment = make_assignment(teacher, classroom)
    attempt = save_attempt(student, assignment)
    upload_id = str(uuid4())
    item = upload(student, attempt, upload_id=upload_id).json()
    path = f'/api/school/assignments/{assignment["id"]}/state'
    assert teacher.post(path, json={"closed": True}).status_code == 200
    assert upload(student, attempt).status_code == 409
    repeated = upload(student, attempt, upload_id=upload_id)
    assert repeated.status_code == 201 and repeated.json() == item
    assert student.post(item["url"] + "/delete", json={}).status_code == 409
    assert student.get(item["url"]).status_code == 200
    assert teacher.get(item["url"]).status_code == 200
    assert student.get("/api/progress").json()["attempts"][0]["assignment_closed"] is True
    assert teacher.post(path, json={"closed": False}).status_code == 200
    assert student.post(item["url"] + "/delete", json={}).status_code == 204


@pytest.mark.parametrize("restriction", ["closed", "full"])
def test_unavailable_upload_rejected_without_consuming_body(accounts, restriction):
    teacher, student = accounts["teacher_one"], accounts["student_one"]
    classroom = make_class(teacher)
    join(student, classroom)
    assignment = make_assignment(teacher, classroom)
    attempt = save_attempt(student, assignment)
    if restriction == "closed":
        assert teacher.post(f'/api/school/assignments/{assignment["id"]}/state', json={"closed": True}).status_code == 200
    else:
        for _ in range(5):
            assert upload(student, attempt).status_code == 201
    consumed = []
    def body():
        consumed.append(True)
        yield tiny_png()
    response = student.post(f"/api/attempts/{attempt}/media", params={"filename": "x.png", "upload_id": str(uuid4())},
                            headers={"Content-Type": "image/png"}, content=body())
    assert response.status_code == 409
    assert consumed == []


def test_five_file_limit_and_delete_frees_slot(accounts, upload_storage):
    student = accounts["student_one"]
    attempt = save_attempt(student)
    items = [upload(student, attempt) for _ in range(5)]
    assert all(item.status_code == 201 for item in items)
    assert upload(student, attempt).status_code == 409
    assert len(list(upload_storage.iterdir())) == 5
    assert student.post(items[0].json()["url"] + "/delete", json={}).status_code == 204
    assert upload(student, attempt).status_code == 201


def test_invalid_mime_signatures_empty_corrupt_or_oversize_cleaned(accounts, upload_storage, monkeypatch):
    student = accounts["student_one"]
    attempt = save_attempt(student)
    assert upload(student, attempt, mime="text/html", data=b"<script>alert(1)</script>").status_code == 415
    assert upload(student, attempt, mime="image/svg+xml", data=b"<svg/>").status_code == 415
    assert upload(student, attempt, data=b"").status_code == 422
    assert upload(student, attempt, data=b"not an image").status_code == 422
    assert upload(student, attempt, data=tiny_png()[:-5]).status_code == 422
    assert upload(student, attempt, data=tiny_png() + b"<script/>").status_code == 422
    assert upload(student, attempt, mime="video/mp4", data=tiny_png()).status_code == 422
    monkeypatch.setitem(media.MIME_LIMITS, "image/png", 20)
    assert upload(student, attempt).status_code == 413
    streamed = student.post(f"/api/attempts/{attempt}/media", params={"filename": "x.png", "upload_id": str(uuid4())},
                            headers={"Content-Type": "image/png"}, content=iter([tiny_png()[:15], tiny_png()[15:]]))
    assert streamed.status_code == 413
    assert not upload_storage.exists() or not list(upload_storage.iterdir())
    assert student.get(f"/api/attempts/{attempt}/media").json() == []


def test_media_mutations_protect_origin_and_missing_inputs(accounts):
    student = accounts["student_one"]
    attempt = save_attempt(student)
    for headers in [{"Origin": "https://attacker.example"}, {"Sec-Fetch-Site": "cross-site"}]:
        assert upload(student, attempt, headers=headers).status_code == 403
    item = upload(student, attempt, headers={"Origin": "http://127.0.0.1:5173"}).json()
    assert student.post(item["url"] + "/delete", json={}, headers={"Origin": "https://attacker.example"}).status_code == 403
    assert student.post(f"/api/attempts/{attempt}/media", content=tiny_png()).status_code == 422
    assert upload(student, str(uuid4())).status_code == 404
    assert upload(student, attempt, upload_id="invalid").status_code == 422
    assert student.get("/api/media/not-a-uuid").status_code == 422


@pytest.mark.parametrize("mime,quicktime", [("video/mp4", False), ("video/quicktime", True)])
def test_video_upload_head_range_and_download(accounts, mime, quicktime):
    student = accounts["student_one"]
    attempt = save_attempt(student)
    content = video_container(quicktime)
    response = upload(student, attempt, mime=mime, filename="опыт.mov" if quicktime else "опыт.mp4", data=content)
    assert response.status_code == 201, response.text
    item = response.json()
    assert item["kind"] == "video"
    head = student.head(item["url"])
    assert head.status_code == 200 and head.content == b""
    assert int(head.headers["content-length"]) == len(content)
    assert head.headers["accept-ranges"] == "bytes"
    partial = student.get(item["url"], headers={"Range": "bytes=4-19"})
    assert partial.status_code == 206 and partial.content == content[4:20]
    assert partial.headers["content-range"] == f"bytes 4-19/{len(content)}"
    assert "no-store" in partial.headers["cache-control"]
    assert student.get(item["url"], headers={"Range": "bytes=9999-10000"}).status_code == 416


def test_container_validation_rejects_header_only_and_audio(tmp_path):
    path = tmp_path / "sample"
    for mime, data in [
        ("image/jpeg", b"\xff\xd8\xff\xd9"), ("image/webp", b"RIFF\x04\x00\x00\x00WEBP"),
        ("video/mp4", box(b"ftyp", b"mp42\x00\x00\x00\x00")),
        ("video/mp4", video_container().replace(b"vide", b"soun")),
        ("video/quicktime", video_container()), ("video/webm", b"\x1a\x45\xdf\xa3webm"),
    ]:
        path.write_bytes(data)
        assert valid_media(path, mime) is False


def test_container_validation_bounds_number_of_elements(tmp_path):
    path = tmp_path / "sample"
    path.write_bytes(box(b"ftyp", b"mp42\x00\x00\x00\x00") + box(b"free", b"") * 10001)
    assert valid_media(path, "video/mp4") is False
    # Empty EBML Void elements need just two bytes; many must not allocate millions of tuples.
    path.write_bytes(b"\xec\x80" * 10001)
    assert valid_media(path, "video/webm") is False


def test_supabase_attachments_keep_ownership_retry_validation_and_cleanup(accounts, upload_storage, monkeypatch):
    objects, calls = {}, []

    def remote(request):
        calls.append(request)
        name = request.url.path.rsplit("/", 1)[-1]
        if request.method == "POST":
            objects[name] = request.content
            return httpx.Response(200, json={"Key": name})
        if request.method == "DELETE":
            for key in json.loads(request.content)["prefixes"]:
                objects.pop(key, None)
            return httpx.Response(200, json=[])
        if name not in objects:
            return httpx.Response(404, json={"code": "NoSuchKey"})
        content = objects[name]
        headers = {"Content-Length": str(len(content)), "Accept-Ranges": "bytes"}
        return httpx.Response(200, headers=headers, stream=httpx.ByteStream(content))

    adapter = SupabaseStorage("https://project.example", "test-key", "handslab-media",
                              transport=httpx.MockTransport(remote))
    monkeypatch.setattr(media, "get_storage", lambda: adapter)
    teacher, student, outsider = (accounts[key] for key in ["teacher_one", "student_one", "student_two"])
    classroom = make_class(teacher)
    join(student, classroom)
    assignment = make_assignment(teacher, classroom)
    attempt = save_attempt(student, assignment)
    upload_id = str(uuid4())
    assert upload(student, attempt, data=b"not an image").status_code == 422
    assert calls == []
    result = upload(student, attempt, upload_id=upload_id)
    assert result.status_code == 201, result.text
    item = result.json()
    assert len(objects) == 1 and not list(upload_storage.iterdir())
    assert upload(student, attempt, upload_id=upload_id).json() == item
    assert len([call for call in calls if call.method == "POST"]) == 1
    before = len(calls)
    assert outsider.get(item["url"]).status_code == 404
    assert outsider.head(item["url"]).status_code == 404
    assert outsider.post(item["url"] + "/delete", json={}).status_code == 404
    assert len(calls) == before
    assert student.get(item["url"]).content == tiny_png()
    assert teacher.get(item["url"]).content == tiny_png()
    assert student.head(item["url"]).headers["content-length"] == str(len(tiny_png()))
    assert student.post(item["url"] + "/delete", json={}).status_code == 204
    assert objects == {} and student.get(item["url"]).status_code == 404
