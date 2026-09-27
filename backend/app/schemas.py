from uuid import UUID
import re
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class MatchInput(Input):
    materials: list[Annotated[str, Field(min_length=1, max_length=64)]] = Field(max_length=100)
    age: int = Field(ge=8, le=15)
    only_available: bool = False


class ProgrammingConfig(Input):
    kind: Literal["programming"]
    challenge: Literal["delivery", "stairs"]
    code: str = Field(min_length=1, max_length=4000)


class EngineeringConfig(Input):
    kind: Literal["engineering"]
    span_cm: float = Field(strict=True, ge=20, le=80, allow_inf_nan=False)
    width_cm: float = Field(strict=True, ge=4, le=20, allow_inf_nan=False)
    layers: int = Field(strict=True, ge=1, le=8)
    load_g: float = Field(strict=True, ge=50, le=2000, allow_inf_nan=False)
    orientation: Literal["flat", "edge"]


LabConfig = Annotated[ProgrammingConfig | EngineeringConfig, Field(discriminator="kind")]


class Submission(Input):
    submission_id: UUID | None = None
    assignment_id: UUID | None = None
    answers: list[Annotated[int, Field(strict=True, ge=0)]] = Field(min_length=1, max_length=20)
    prediction: str = Field(default="", max_length=2000)
    observation: str = Field(default="", max_length=2000)
    lab: LabConfig | None = None


class LoginInput(Input):
    username: str = Field(min_length=3, max_length=32)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username", mode="before")
    @classmethod
    def normalize_username(cls, value):
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("username")
    @classmethod
    def valid_username(cls, value):
        if not re.fullmatch(r"[a-z0-9_]{3,32}", value):
            raise ValueError("Логин должен содержать от 3 до 32 латинских букв, цифр или символов подчёркивания")
        return value

    @field_validator("password")
    @classmethod
    def valid_password(cls, value):
        if not value.strip():
            raise ValueError("Пароль не может состоять только из пробелов")
        return value


class RegisterInput(LoginInput):
    display_name: str = Field(min_length=2, max_length=80)
    role: Literal["student", "teacher"]

    @field_validator("display_name", mode="before")
    @classmethod
    def normalize_display_name(cls, value):
        if isinstance(value, str):
            return " ".join(value.split())
        return value


class PublicAccount(BaseModel):
    id: str
    username: str
    display_name: str
    role: Literal["student", "teacher"]


class AuthResponse(BaseModel):
    user: PublicAccount | None
