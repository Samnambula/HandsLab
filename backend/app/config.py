from pathlib import Path
import re
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://handslab:handslab_local@localhost:5433/handslab"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    session_cookie_secure: bool = False
    session_duration_days: int = 30
    upload_dir: Path = Path(__file__).resolve().parents[2] / ".local" / "uploads"
    frontend_dist_dir: Path | None = None
    storage_backend: Literal["local", "supabase"] = "local"
    supabase_url: str = ""
    supabase_service_role_key: str = Field(default="", repr=False)
    supabase_storage_bucket: str = "handslab-media"
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[1] / ".env",
        extra="ignore", hide_input_in_errors=True,
    )

    @field_validator("database_url", mode="before")
    @classmethod
    def select_postgres_driver(cls, value):
        if isinstance(value, str):
            for prefix in ("postgres://", "postgresql://"):
                if value.startswith(prefix):
                    return "postgresql+psycopg://" + value[len(prefix):]
        return value

    @field_validator("supabase_url")
    @classmethod
    def clean_storage_url(cls, value):
        return value.strip().rstrip("/")

    @model_validator(mode="after")
    def validate_remote_storage(self):
        if self.storage_backend == "supabase":
            url = urlsplit(self.supabase_url)
            if (url.scheme != "https" or not url.hostname or url.username or url.password
                    or url.path or url.query or url.fragment):
                raise ValueError("SUPABASE_URL must be the HTTPS project origin")
            if not self.supabase_service_role_key.strip():
                raise ValueError("SUPABASE_SERVICE_ROLE_KEY is required for Supabase storage")
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", self.supabase_storage_bucket):
                raise ValueError("SUPABASE_STORAGE_BUCKET must be a valid bucket name")
        return self


settings = Settings()
