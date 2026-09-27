"""Serve only a compiled web bundle, after the application's API routes."""
from pathlib import Path, PurePosixPath

from fastapi import FastAPI
from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles


class FrontendFiles(StaticFiles):
    async def get_response(self, path, scope):
        parts = PurePosixPath(path.replace("\\", "/")).parts
        # Never turn a missing API endpoint into a successful HTML response.
        # Dotfiles, source maps and backend sources do not belong in a public bundle.
        if ("\\" in scope.get("path", "") or any(part.startswith(".") for part in parts)
                or (parts and parts[0] == "api")
                or PurePosixPath(path).suffix.lower() in {".map", ".py", ".pyc", ".ts", ".tsx", ".env"}):
            raise HTTPException(status_code=404)
        response = await super().get_response(path, scope)
        if response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Cache-Control"] = "no-cache"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response


def mount_frontend(app: FastAPI, directory: Path | None):
    if directory is None:
        return
    directory = directory.resolve()
    if not (directory / "index.html").is_file():
        raise RuntimeError("FRONTEND_DIST_DIR must contain the built index.html")
    app.mount("/", FrontendFiles(directory=directory, html=True, follow_symlink=False), name="frontend")
