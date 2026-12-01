from __future__ import annotations

import secrets
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from shortit.core.config import Settings
from shortit.core.database import Address
from shortit.core.dependencies import get_current_user, get_session, get_settings
from shortit.schemas import Link, LinkCreate
from shortit.services.safe_browsing import check_url_safety
from shortit.services.turnstile import verify_turnstile_token

router = APIRouter(tags=["links"])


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
    user_id: int,
    session: Session,
    settings: Settings,
) -> Link:
    validate_url(str(data.url), settings.app_hostname)
    check_url_safety(str(data.url), settings)

    if not verify_turnstile_token(
        data.turnstile_token or "",
        request.client.host if request.client else None,
        settings,
    ):
        raise HTTPException(status_code=403, detail="Complete the security check and try again.")

    code = secrets.token_urlsafe(8)
    link = Address(id=code, url=str(data.url), user_id=user_id)
    session.add(link)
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
            .order_by(Address.id)
        )
    )
    return [Link.model_validate(link) for link in links]


@router.post("/links/")
def create_link(
    request: Request,
    data: LinkCreate,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    return create(data, request, user_id=user.id, session=session, settings=settings)


@router.get("/s/{code}")
def redirect_url(
    code: str,
    session: Session = Depends(get_session),
) -> RedirectResponse:
    destination = resolve(code, session)
    if destination is None:
        raise HTTPException(status_code=404, detail="Short URL not found")
    return RedirectResponse(url=destination, status_code=302)
