from contextlib import asynccontextmanager

from fastapi import FastAPI
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from shortit.core.composition import build_resources
from shortit.core.config import Settings
from shortit.core.database import initialize_database
from shortit.routers.links import create_links_router
from shortit.routers.users import create_users_router


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved_settings = settings if settings is not None else Settings()
    resources = build_resources(resolved_settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        initialize_database(resources.engine)
        try:
            yield
        finally:
            resources.engine.dispose()

    app = FastAPI(
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.settings = resources.settings
    app.state.engine = resources.engine
    app.state.session_factory = resources.session_factory
    app.state.limiter = resources.limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.include_router(create_links_router(resources.limiter))
    app.include_router(create_users_router(resources.limiter))
    return app
