import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, SecretStr, field_validator

class Link(BaseModel):
    id: str
    url: HttpUrl
    user_id: int | None = None
    clicks: int = 0
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)

class LinkQuota(BaseModel):
    limit: int
    used: int
    remaining: int
    resets_at: datetime | None = None


class Links(BaseModel):
    links: list[Link]
    quota: LinkQuota | None = None

class LinkCreate(BaseModel):
    url: HttpUrl
    turnstile_token: str | None = None

class UserCreate(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: SecretStr = Field(min_length=8, max_length=72)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, email: str) -> str:
        normalized = email.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalized):
            raise ValueError("Enter a valid email address.")
        return normalized

    @field_validator("password")
    @classmethod
    def validate_password_bytes(cls, password: SecretStr) -> SecretStr:
        if len(password.get_secret_value().encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 bytes.")
        return password

class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: SecretStr = Field(min_length=1, max_length=72)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, email: str) -> str:
        normalized = email.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", normalized):
            raise ValueError("Enter a valid email address.")
        return normalized

    @field_validator("password")
    @classmethod
    def validate_password_bytes(cls, password: SecretStr) -> SecretStr:
        if len(password.get_secret_value().encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 bytes.")
        return password


class GoogleLoginRequest(BaseModel):
    credential: str = Field(min_length=1, max_length=8192)

class UserRead(BaseModel):
    id: int
    email: str
    display_name: str | None = None
    is_active: bool
    created_at: datetime
    has_password: bool = False
    has_google: bool = False

    model_config = ConfigDict(from_attributes=True)


class ProfileUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, max_length=80)

    @field_validator("display_name")
    @classmethod
    def normalize_display_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        return stripped or None


class PasswordChangeRequest(BaseModel):
    current_password: SecretStr | None = Field(default=None, max_length=72)
    new_password: SecretStr = Field(min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def validate_new_password_bytes(cls, password: SecretStr) -> SecretStr:
        if len(password.get_secret_value().encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 bytes.")
        return password

    @field_validator("current_password")
    @classmethod
    def validate_current_password_bytes(
        cls, password: SecretStr | None
    ) -> SecretStr | None:
        if (
            password is not None
            and len(password.get_secret_value().encode("utf-8")) > 72
        ):
            raise ValueError("Password must be at most 72 bytes.")
        return password


class AuthResponse(BaseModel):
    access_token: str
    token_type: str
    expires_in: int
    user: UserRead
