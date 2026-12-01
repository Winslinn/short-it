import asyncio

import pytest
from fastapi import HTTPException, Response
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from shortit.core.config import Settings
from shortit.core.database import Base, RefreshToken, User
from shortit.services import users as users_service


@pytest.fixture
def db_session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        yield session
    engine.dispose()


@pytest.fixture
def google_auth_settings():
    return Settings(
        google_client_id="test-google-client-id",
        jwt_secret_key="x" * 32,
    )


def _mock_google_claims(mocker, *, email: str, sub: str, email_verified: bool = True):
    mocker.patch.object(
        users_service.id_token,
        "verify_oauth2_token",
        return_value={
            "email": email,
            "sub": sub,
            "email_verified": email_verified,
        },
    )


def test_google_login_rejects_inactive_user_matched_by_google_sub(
    db_session, google_auth_settings, mocker
):
    user = User(
        email="inactive@example.com",
        google_sub="google-sub-1",
        password_hash=None,
        is_active=False,
        created_at="2026-01-01T00:00:00+00:00",
    )
    db_session.add(user)
    db_session.commit()

    _mock_google_claims(mocker, email="inactive@example.com", sub="google-sub-1")
    response = Response()

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(
            users_service.login_with_google(
                "fake-token", db_session, response, google_auth_settings
            )
        )

    assert exc_info.value.status_code == 403
    assert db_session.scalars(select(RefreshToken)).all() == []
    assert "set-cookie" not in response.headers


def test_google_login_rejects_inactive_user_matched_by_email_without_linking(
    db_session, google_auth_settings, mocker
):
    user = User(
        email="inactive-email@example.com",
        google_sub=None,
        password_hash="hashed",
        is_active=False,
        created_at="2026-01-01T00:00:00+00:00",
    )
    db_session.add(user)
    db_session.commit()

    _mock_google_claims(mocker, email="inactive-email@example.com", sub="google-sub-2")
    response = Response()

    with pytest.raises(HTTPException) as exc_info:
        asyncio.run(
            users_service.login_with_google(
                "fake-token", db_session, response, google_auth_settings
            )
        )

    assert exc_info.value.status_code == 403
    db_session.refresh(user)
    assert user.google_sub is None
    assert db_session.scalars(select(RefreshToken)).all() == []
    assert "set-cookie" not in response.headers


def test_google_login_allows_active_user_and_links_by_email(
    db_session, google_auth_settings, mocker
):
    user = User(
        email="active@example.com",
        google_sub=None,
        password_hash="hashed",
        is_active=True,
        created_at="2026-01-01T00:00:00+00:00",
    )
    db_session.add(user)
    db_session.commit()

    _mock_google_claims(mocker, email="active@example.com", sub="google-sub-3")
    response = Response()

    auth = asyncio.run(
        users_service.login_with_google(
            "fake-token", db_session, response, google_auth_settings
        )
    )

    assert auth.user.email == "active@example.com"
    assert auth.access_token
    db_session.refresh(user)
    assert user.google_sub == "google-sub-3"
    assert len(db_session.scalars(select(RefreshToken)).all()) == 1
    assert "shortit_refresh=" in response.headers.get("set-cookie", "")


def test_google_login_creates_new_active_user(db_session, google_auth_settings, mocker):
    _mock_google_claims(mocker, email="newuser@example.com", sub="google-sub-4")
    response = Response()

    auth = asyncio.run(
        users_service.login_with_google(
            "fake-token", db_session, response, google_auth_settings
        )
    )

    assert auth.user.email == "newuser@example.com"
    assert auth.user.is_active is True
    assert auth.access_token
    assert len(db_session.scalars(select(RefreshToken)).all()) == 1
