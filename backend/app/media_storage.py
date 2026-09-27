"""Private attachment storage. Remote credentials never leave the backend."""
from pathlib import Path
import re
from urllib.parse import quote

import httpx
from fastapi import HTTPException
from starlette.background import BackgroundTask
from starlette.responses import FileResponse, Response, StreamingResponse

from .config import settings


class StorageUnavailable(OSError):
    """The storage operation could not be completed; contains no provider secrets."""


def checked_name(name):
    if not re.fullmatch(r"[a-f0-9]{32}\.media", name):
        raise HTTPException(404, "Файл не найден")
    return name


class LocalStorage:
    def __init__(self, root):
        self.root = Path(root).resolve()

    def path(self, name):
        return self.root / checked_name(name)

    def put(self, name, temporary, mime_type, size):
        self.root.mkdir(parents=True, exist_ok=True)
        temporary.replace(self.path(name))

    def delete(self, name):
        self.path(name).unlink(missing_ok=True)

    def response(self, item, request, headers):
        path = self.path(item.storage_name)
        if not path.is_file():
            raise HTTPException(404, "Файл не найден")
        return FileResponse(path, media_type=item.mime_type, filename=item.filename,
                            content_disposition_type="inline", headers=headers)


class SupabaseStorage:
    def __init__(self, url, service_key, bucket, *, transport=None):
        self.url = url.rstrip("/") + "/storage/v1"
        self.service_key = service_key
        self.bucket = quote(bucket, safe="")
        self.transport = transport

    def client(self):
        # Never follow a redirect with the privileged service credential.
        return httpx.Client(headers={"Authorization": f"Bearer {self.service_key}",
                                     "apikey": self.service_key, "Accept-Encoding": "identity"},
                            timeout=httpx.Timeout(60, connect=10), follow_redirects=False,
                            transport=self.transport)

    def object_url(self, name, *, authenticated=False):
        prefix = "object/authenticated" if authenticated else "object"
        return f"{self.url}/{prefix}/{self.bucket}/{checked_name(name)}"

    def verify(self):
        """Deployment check: an accidentally public bucket must never be used."""
        try:
            with self.client() as client:
                response = client.get(f"{self.url}/bucket/{self.bucket}")
                if response.status_code != 200:
                    raise StorageUnavailable("Private attachment bucket is not available")
                details = response.json()
                if not isinstance(details, dict) or details.get("public") is not False:
                    raise StorageUnavailable("Attachment bucket must be private")
        except (httpx.HTTPError, ValueError):
            raise StorageUnavailable("Private attachment bucket could not be verified") from None

    @staticmethod
    def missing(response):
        if response.status_code == 404:
            return True
        if response.status_code == 400:
            try:
                body = response.json()
                return isinstance(body, dict) and (str(body.get("statusCode")) == "404" or
                    body.get("code") in {"NoSuchKey", "NoSuchBucket", "not_found"})
            except ValueError:
                pass
        return False

    def put(self, name, temporary, mime_type, size):
        try:
            with self.client() as client, temporary.open("rb") as source:
                response = client.post(self.object_url(name), content=source,
                                       headers={"Content-Type": mime_type, "Content-Length": str(size),
                                                "Cache-Control": "private, no-store", "x-upsert": "false"})
                if response.status_code not in {200, 201}:
                    raise StorageUnavailable("Attachment storage rejected upload")
        except httpx.HTTPError:
            raise StorageUnavailable("Attachment storage is unavailable") from None

    def delete(self, name):
        try:
            with self.client() as client:
                response = client.request("DELETE", f"{self.url}/object/{self.bucket}",
                                          json={"prefixes": [checked_name(name)]})
                if response.status_code not in {200, 204} and not self.missing(response):
                    raise StorageUnavailable("Attachment storage rejected deletion")
        except httpx.HTTPError:
            raise StorageUnavailable("Attachment storage is unavailable") from None

    def response(self, item, request, headers):
        client = self.client()
        upstream = None

        def close():
            if upstream is not None:
                upstream.close()
            client.close()

        try:
            forwarded = {}
            if request.method == "GET" and request.headers.get("range"):
                forwarded["Range"] = request.headers["range"]
            upstream = client.send(client.build_request(request.method,
                self.object_url(item.storage_name, authenticated=True), headers=forwarded), stream=True)
            if upstream.status_code not in {200, 206, 416}:
                upstream.read()
                if self.missing(upstream):
                    raise HTTPException(404, "Файл не найден")
                raise StorageUnavailable("Attachment storage rejected download")
            # Only copy file metadata. In particular, never forward cookies, provider
            # cache policies, redirects, error messages, or authentication headers.
            outgoing = dict(headers)
            for key in ("content-length", "content-range", "etag", "last-modified", "accept-ranges"):
                if key in upstream.headers:
                    outgoing[key] = upstream.headers[key]
            outgoing.setdefault("accept-ranges", "bytes")
            outgoing["content-disposition"] = f"inline; filename*=utf-8''{quote(item.filename, safe='')}"
            status = upstream.status_code
            if request.method == "HEAD" or status == 416:
                if status == 416:
                    outgoing.pop("content-length", None)
                close()
                return Response(status_code=status, headers=outgoing, media_type=item.mime_type)

            def chunks():
                try:
                    yield from upstream.iter_raw(chunk_size=64 * 1024)
                finally:
                    close()

            return StreamingResponse(chunks(), status_code=status, headers=outgoing,
                                     media_type=item.mime_type, background=BackgroundTask(close))
        except httpx.HTTPError:
            close()
            raise StorageUnavailable("Attachment storage is unavailable") from None
        except BaseException:
            close()
            raise


def get_storage():
    if settings.storage_backend == "supabase":
        return SupabaseStorage(settings.supabase_url, settings.supabase_service_role_key,
                               settings.supabase_storage_bucket)
    return LocalStorage(settings.upload_dir)


def verify_storage_configuration():
    storage = get_storage()
    if isinstance(storage, SupabaseStorage):
        storage.verify()


if __name__ == "__main__":
    try:
        verify_storage_configuration()
    except StorageUnavailable as error:
        raise SystemExit(str(error)) from None
