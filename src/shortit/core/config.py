from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    app_hostname: str | None = None
    database_url: str = "sqlite:///shortit.db"
    redis_url: str = "redis://localhost:6379/0"
    rate_limit_storage: Literal["redis", "memory"] = "redis"
    jwt_secret_key: str = ""
    password_secret: str = ""
    refresh_cookie_secure: bool = True
    google_client_id: str = ""
    safe_browsing_api_key: str = ""
    turnstile_secret: str = ""
    turnstile_test_mode: bool = False
    turnstile_test_secret: str = ""
    turnstile_hostnames: str = ""

    @field_validator("refresh_cookie_secure", "turnstile_test_mode", mode="before")
    @classmethod
    def _parse_bool_flag(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower() in {"1", "true", "yes"}
        return value

    @field_validator("app_hostname", mode="before")
    @classmethod
    def _normalize_app_hostname(cls, value: object) -> object:
        if isinstance(value, str):
            stripped = value.strip()
            return stripped or None
        return value

    @property
    def turnstile_hostname_set(self) -> frozenset[str]:
        return frozenset(
            hostname.strip().lower().rstrip(".")
            for hostname in self.turnstile_hostnames.split(",")
            if hostname.strip()
        )
