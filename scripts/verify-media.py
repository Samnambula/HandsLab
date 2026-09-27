"""Test private result uploads through Vite. Creates synthetic accounts and media.

Optional: --video PATH adds a real playable MP4 to the browser test fixtures.
"""
import argparse
from pathlib import Path
import struct
from uuid import uuid4
import zlib
import httpx

BASE = "http://127.0.0.1:5173"
FIXTURES = Path(__file__).resolve().parents[1] / ".local" / "media-smoke"
PASSWORD = "ResultMediaDemo_2026"


def png_fixture():
    width, height = 320, 240
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            pixel = (37, 72, 62) if 70 < x < 250 and 60 < y < 185 else (231, 225, 213)
            rows.extend(pixel)
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def json_call(client, method, path, body=None, expected=200):
    response = client.request(method, "/api" + path, json=body)
    assert response.status_code == expected, (path, response.status_code, response.text)
    return response.json() if response.content else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--video", type=Path)
    args = parser.parse_args()
    FIXTURES.mkdir(parents=True, exist_ok=True)
    photo = png_fixture()
    (FIXTURES / "test-result.png").write_bytes(photo)
    suffix = uuid4().hex[:8]
    with httpx.Client(base_url=BASE, headers={"Origin": BASE}, timeout=30) as student, \
         httpx.Client(base_url=BASE, headers={"Origin": BASE}, timeout=30) as teacher, \
         httpx.Client(base_url=BASE, timeout=30) as outsider:
        for client, role in [(student, "student"), (teacher, "teacher")]:
            json_call(client, "POST", "/auth/register", {"username": f"media_{role}_{suffix}", "display_name": "Тест вложений: " + role,
                      "password": PASSWORD, "role": role}, 201)
        classroom = json_call(teacher, "POST", "/school/classes", {"name": "Тест вложений", "age": 12}, 201)
        json_call(student, "POST", "/school/join", {"code": classroom["join_code"]})
        assignment = json_call(teacher, "POST", "/school/assignments", {"classroom_id": classroom["id"], "experiment_id": "volcano", "title": "Фото и видео результата", "instructions": "Прикрепи результат опыта.", "due_at": None}, 201)
        attempt = json_call(student, "POST", "/experiments/volcano/submit", {"answers": [1, 0], "prediction": "Появится пена", "observation": "Пена поднялась над горлышком", "submission_id": str(uuid4()), "assignment_id": assignment["id"]}, 201)
        path = f'/api/attempts/{attempt["attempt_id"]}/media'
        upload_id = str(uuid4())
        params = {"filename": "test-result.png", "upload_id": upload_id}
        uploaded = student.post(path, params=params, content=photo, headers={"Content-Type": "image/png"})
        assert uploaded.status_code == 201, uploaded.text
        image = uploaded.json()
        repeated = student.post(path, params=params, content=photo, headers={"Content-Type": "image/png"})
        assert repeated.status_code == 201 and repeated.json()["id"] == image["id"]
        assert teacher.get(image["url"]).content == photo
        assert outsider.get(image["url"]).status_code == 401
        media = student.get(image["url"])
        assert "no-store" in media.headers["cache-control"] and media.headers["x-content-type-options"] == "nosniff"
        ranged = teacher.get(image["url"], headers={"Range": "bytes=0-7"})
        assert ranged.status_code == 206 and ranged.content == photo[:8]
        assert teacher.head(image["url"]).headers["content-length"] == str(len(photo))
        bad = student.post(path, params={"filename": "fake.png", "upload_id": str(uuid4())}, content=b"<html>not an image</html>", headers={"Content-Type": "image/png"})
        assert bad.status_code == 422
        if args.video:
            video = args.video.read_bytes()
            result = student.post(path, params={"filename": args.video.name, "upload_id": str(uuid4())}, content=video, headers={"Content-Type": "video/mp4"})
            assert result.status_code == 201, result.text
            attachment = result.json()
            assert attachment["kind"] == "video"
            fetched = teacher.get(attachment["url"], headers={"Range": "bytes=0-63"})
            assert fetched.status_code == 206 and fetched.content == video[:64]
        summary = json_call(teacher, "GET", "/school/teacher")
        assert summary["results"][0]["media"][0]["id"] == image["id"]
        progress = json_call(student, "GET", "/progress")
        assert progress["attempts"][0]["media"][0]["id"] == image["id"]
        json_call(teacher, "POST", f'/school/assignments/{assignment["id"]}/state', {"closed": True})
        denied = student.post(path, params={"filename": "other.png", "upload_id": str(uuid4())}, content=photo, headers={"Content-Type": "image/png"})
        assert denied.status_code == 409
        json_call(student, "POST", f'/media/{image["id"]}/delete', {}, 409)
        assert student.post(path, params=params, content=photo, headers={"Content-Type": "image/png"}).json()["id"] == image["id"]
        json_call(teacher, "POST", f'/school/assignments/{assignment["id"]}/state', {"closed": False})
        print("Media workflow passed: upload/retry, content validation, private teacher access, progress metadata, HEAD/Range, closed assignment.")
        print("Synthetic student:", f"media_student_{suffix}")
        print("Synthetic teacher:", f"media_teacher_{suffix}")


if __name__ == "__main__":
    main()
