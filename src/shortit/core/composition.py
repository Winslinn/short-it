from dataclasses import dataclass

from slowapi import Limiter
from slowapi.util import get_remote_address
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from shortit.core.config import Settings


@dataclass(frozen=True, slots=True)
class AppResources:
    settings: Settings
    engine: Engine
    session_factory: sessionmaker[Session]
    limiter: Limiter


def create_db_engine(database_url: str) -> Engine:
    engine_options: dict[str, object] = {}
    if database_url.startswith("sqlite:"):
        engine_options["connect_args"] = {"check_same_thread": False}
    if database_url in {"sqlite://", "sqlite:///:memory:"}:
        engine_options["poolclass"] = StaticPool
    return create_engine(database_url, **engine_options)


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, class_=Session)


def create_limiter(settings: Settings) -> Limiter:
    storage_uri = (
        "memory://"
        if settings.rate_limit_storage == "memory"
        else settings.redis_url
    )
    return Limiter(key_func=get_remote_address, storage_uri=storage_uri)


def build_resources(settings: Settings) -> AppResources:
    engine = create_db_engine(settings.database_url)
    session_factory = create_session_factory(engine)
    limiter = create_limiter(settings)
    return AppResources(
        settings=settings,
        engine=engine,
        session_factory=session_factory,
        limiter=limiter,
    )
