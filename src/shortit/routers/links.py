from __future__ import annotations

import secrets
from datetime import UTC, datetime
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from limits import RateLimitItem, parse
from slowapi import Limiter
from slowapi.util import get_remote_address
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from shortit.core.config import Settings
from shortit.core.database import Address
from shortit.core.dependencies import (
    get_current_user,
    get_optional_current_user,
    get_session,
    get_settings,
)
from shortit.schemas import Link, LinkCreate, LinkQuota, Links
from shortit.services.safe_browsing import check_url_safety
from shortit.services.turnstile import verify_turnstile_token

MONTHLY_LINK_LIMIT = 10
MONTHLY_LINK_LIMIT_STR = f"{MONTHLY_LINK_LIMIT}/month"
MONTHLY_LINK_SCOPE = "links:create"

GUEST_LINK_LIMIT = 1
GUEST_LINK_LIMIT_STR = f"{GUEST_LINK_LIMIT}/month"
GUEST_LINK_SCOPE = "links:create:guest"


def _quota_args(user_id: int, limiter: Limiter) -> list[str]:
    args = [f"user:{user_id}", MONTHLY_LINK_SCOPE]
    if limiter._key_prefix:
        args.insert(0, limiter._key_prefix)
    return args


def _quota_limit_item() -> RateLimitItem:
    return parse(MONTHLY_LINK_LIMIT_STR)


def _guest_quota_args(request: Request, limiter: Limiter) -> list[str]:
    args = [f"ip:{get_remote_address(request)}", GUEST_LINK_SCOPE]
    if limiter._key_prefix:
        args.insert(0, limiter._key_prefix)
    return args


def _guest_quota_limit_item() -> RateLimitItem:
    return parse(GUEST_LINK_LIMIT_STR)


def get_monthly_link_quota(user_id: int, limiter: Limiter) -> LinkQuota:
    stats = limiter.limiter.get_window_stats(
        _quota_limit_item(),
        *_quota_args(user_id, limiter),
    )
    remaining = max(0, min(MONTHLY_LINK_LIMIT, int(stats.remaining)))
    used = MONTHLY_LINK_LIMIT - remaining
    resets_at = (
        datetime.fromtimestamp(stats.reset_time, tz=UTC)
        if stats.reset_time and used > 0
        else None
    )
    return LinkQuota(
        limit=MONTHLY_LINK_LIMIT,
        used=used,
        remaining=remaining,
        resets_at=resets_at,
    )


def validate_url(url: str, app_hostname: str | None) -> None:
    url_parse = urlsplit(url)

    if url_parse.scheme not in ("http", "https"):
        raise HTTPException(status_code=422, detail="Only http or https schemas")
    if app_hostname and (
        url_parse.hostname == app_hostname
        or (url_parse.hostname and url_parse.hostname.endswith("." + app_hostname))
    ):
        raise HTTPException(status_code=400, detail="Cannot shorten URLs pointing to this domain")


def create(
    data: LinkCreate,
    request: Request,
    user_id: int | None,
    session: Session,
    settings: Settings,
    limiter: Limiter | None = None,
) -> Link:
    if user_id is not None:
        limit_item = _quota_limit_item()
        quota_args = _quota_args(user_id, limiter) if limiter is not None else []
        limit_error_detail = "Monthly free limit reached (10 links per month)."
    else:
        limit_item = _guest_quota_limit_item()
        quota_args = _guest_quota_args(request, limiter) if limiter is not None else []
        limit_error_detail = (
            "Free guest limit reached. Sign up for a free account to shorten more links."
        )

    if limiter is not None and limiter.enabled and not limiter.limiter.test(limit_item, *quota_args):
        raise HTTPException(status_code=429, detail=limit_error_detail)

    validate_url(str(data.url), settings.app_hostname)
    check_url_safety(str(data.url), settings)

    if user_id is None and not verify_turnstile_token(
        data.turnstile_token or "",
        request.client.host if request.client else None,
        settings,
    ):
        raise HTTPException(status_code=403, detail="Complete the security check and try again.")

    code = secrets.token_urlsafe(8)
    link = Address(
        id=code,
        url=str(data.url),
        user_id=user_id,
        created_at=datetime.now(UTC).isoformat(),
    )
    session.add(link)
    session.flush()
    if limiter is not None and limiter.enabled and not limiter.limiter.hit(limit_item, *quota_args):
        session.rollback()
        raise HTTPException(status_code=429, detail=limit_error_detail)
    session.commit()
    session.refresh(link)
    return Link.model_validate(link)


def resolve(code: str, session: Session) -> str | None:
    url = session.execute(
        update(Address)
        .where(Address.id == code)
        .values(clicks=Address.clicks + 1)
        .returning(Address.url)
    ).scalar_one_or_none()
    if url is None:
        return None
    session.commit()
    return url


def list_for_user(user_id: int, session: Session) -> list[Link]:
    links = list(
        session.scalars(
            select(Address)
            .where(Address.user_id == user_id)
            .order_by(Address.created_at.desc().nullslast(), Address.id.desc())
        )
    )
    return [Link.model_validate(link) for link in links]


def delete_for_user(code: str, user_id: int, session: Session) -> bool:
    link = session.scalar(
        select(Address).where(Address.id == code, Address.user_id == user_id)
    )
    if link is None:
        return False
    session.delete(link)
    session.commit()
    return True


def create_links_router(limiter: Limiter) -> APIRouter:
    router = APIRouter(tags=["links"])

    @router.get("/links/", response_model=Links)
    def list_links(
        user=Depends(get_current_user),
        session: Session = Depends(get_session),
    ) -> Links:
        return Links(
            links=list_for_user(user.id, session),
            quota=get_monthly_link_quota(user.id, limiter),
        )

    @router.delete("/links/{code}")
    def delete_link(
        code: str,
        user=Depends(get_current_user),
        session: Session = Depends(get_session),
    ) -> dict[str, bool | str]:
        if not delete_for_user(code, user.id, session):
            raise HTTPException(status_code=404, detail="Short URL not found")
        return {"deleted": True, "id": code}

    @router.post("/links/")
    def create_link(
        request: Request,
        data: LinkCreate,
        user=Depends(get_optional_current_user),
        session: Session = Depends(get_session),
        settings: Settings = Depends(get_settings),
    ):
        return create(
            data,
            request,
            user_id=user.id if user is not None else None,
            session=session,
            settings=settings,
            limiter=limiter,
        )

    @router.get("/s/{code}")
    def redirect_url(
        code: str,
        session: Session = Depends(get_session),
    ) -> RedirectResponse:
        destination = resolve(code, session)
        if destination is None:
            raise HTTPException(status_code=404, detail="Short URL not found")
        return RedirectResponse(url=destination, status_code=302)

    return router
