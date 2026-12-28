from fastapi import APIRouter, Depends, Request, Response
from slowapi import Limiter
from sqlalchemy.orm import Session

from shortit.core.config import Settings
from shortit.core.dependencies import get_current_user, get_session, get_settings
from shortit.schemas import (
    AuthResponse,
    GoogleLoginRequest,
    LoginRequest,
    PasswordChangeRequest,
    ProfileUpdateRequest,
    UserCreate,
    UserRead,
)
from shortit.services import users as users_service


def create_users_router(limiter: Limiter) -> APIRouter:
    router = APIRouter(prefix="/users", tags=["users"])

    @router.post("/register")
    @limiter.limit("5/minute")
    async def register(
        request: Request,
        data: UserCreate,
        response: Response,
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ) -> AuthResponse:
        return await users_service.register(data, session, response, settings)

    @router.post("/login")
    @limiter.limit("10/minute")
    async def login(
        request: Request,
        data: LoginRequest,
        response: Response,
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ) -> AuthResponse:
        return await users_service.login(data, session, response, settings)

    @router.post("/refresh", response_model=AuthResponse)
    @limiter.limit("30/minute")
    def refresh(
        request: Request,
        response: Response,
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ) -> AuthResponse:
        return users_service.refresh(
            request.cookies.get("shortit_refresh"),
            session,
            response,
            settings,
        )

    @router.post("/logout")
    def logout(
        request: Request,
        response: Response,
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ) -> dict[str, bool]:
        return users_service.logout(
            request.cookies.get("shortit_refresh"),
            session,
            response,
            settings,
        )

    @router.post("/google", response_model=AuthResponse)
    @limiter.limit("10/minute")
    async def google_login(
        request: Request,
        data: GoogleLoginRequest,
        response: Response,
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ) -> AuthResponse:
        return await users_service.login_with_google(
            data.credential,
            session,
            response,
            settings,
        )

    @router.get("/google/config")
    def google_config(settings: Settings = Depends(get_settings)):
        return {"client_id": settings.google_client_id.strip()}

    @router.get("/me", response_model=UserRead)
    async def me(user=Depends(get_current_user)):
        return user

    @router.patch("/me", response_model=UserRead)
    def update_me(
        data: ProfileUpdateRequest,
        user=Depends(get_current_user),
        session: Session = Depends(get_session),
    ):
        return users_service.update_profile(user, data, session)

    @router.post("/password")
    @limiter.limit("5/minute")
    async def change_password_route(
        request: Request,
        data: PasswordChangeRequest,
        user=Depends(get_current_user),
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ) -> dict[str, bool]:
        return await users_service.change_password(user, data, session, settings)

    @router.post("/logout-all")
    def logout_all_route(
        response: Response,
        user=Depends(get_current_user),
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ) -> dict[str, bool]:
        return users_service.logout_all(user, session, response, settings)

    return router
