from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.orm import Session

from shortit.core.config import Settings
from shortit.core.database import Address, RefreshToken, User, initialize_database
from shortit.main import create_app
from shortit.schemas import UserRead
from shortit.services import users as users_service


@pytest.fixture
def app_and_client(tmp_path):
    db_path = tmp_path / "test.db"
    settings = Settings(
        database_url=f"sqlite:///{db_path}",
        jwt_secret_key="j" * 32,
        password_secret="p" * 32,
        refresh_cookie_secure=False,
        rate_limit_storage="memory",
        google_client_id="test-google-client-id",
        app_hostname=None,
        safe_browsing_api_key="",
        test_mode=False,
    )
    app = create_app(settings)
    with TestClient(app) as client:
        yield app, client


def _register_user(client: TestClient, email: str, password: str = "secret123") -> dict:
    resp = client.post("/users/register", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.json()


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_initialize_database_idempotently_adds_created_at_to_legacy_address(tmp_path):
    db_path = tmp_path / "legacy.db"
    engine = create_engine(f"sqlite:///{db_path}")
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TABLE address (id VARCHAR PRIMARY KEY, url VARCHAR NOT NULL)"
        )

    initialize_database(engine)
    initialize_database(engine)

    columns = {col["name"] for col in inspect(engine).get_columns("address")}
    assert {"id", "url", "user_id", "clicks", "created_at"} <= columns
    engine.dispose()


def test_get_links_returns_only_current_user_newest_first(app_and_client, mocker):
    app, client = app_and_client
    user1 = _register_user(client, "alice@example.com")
    user2 = _register_user(client, "bob@example.com")

    now = datetime.now(UTC)
    with app.state.session_factory() as session:
        session.add_all(
            [
                Address(
                    id="old1",
                    url="https://example.com/old",
                    user_id=user1["user"]["id"],
                    clicks=3,
                    created_at=(now - timedelta(hours=2)).isoformat(),
                ),
                Address(
                    id="new1",
                    url="https://example.com/new",
                    user_id=user1["user"]["id"],
                    clicks=7,
                    created_at=(now - timedelta(minutes=5)).isoformat(),
                ),
                Address(
                    id="legacy1",
                    url="https://example.com/legacy",
                    user_id=user1["user"]["id"],
                    clicks=1,
                    created_at=None,
                ),
                Address(
                    id="other1",
                    url="https://example.com/other",
                    user_id=user2["user"]["id"],
                    clicks=99,
                    created_at=now.isoformat(),
                ),
            ]
        )
        session.commit()

    mocker.patch("shortit.routers.links.check_url_safety")
    mocker.patch("shortit.routers.links.verify_turnstile_token", return_value=True)
    create_resp = client.post(
        "/links/",
        json={"url": "https://example.com/fresh", "turnstile_token": "ok"},
        headers=_auth_headers(user1["access_token"]),
    )
    assert create_resp.status_code == 200
    created_data = create_resp.json()
    assert created_data["created_at"] is not None

    resp = client.get("/links/", headers=_auth_headers(user1["access_token"]))
    assert resp.status_code == 200
    links = resp.json()["links"]
    assert [link["id"] for link in links] == [created_data["id"], "new1", "old1", "legacy1"]
    assert links[1]["clicks"] == 7
    assert links[1]["created_at"] is not None
    assert links[3]["created_at"] is None


def test_delete_link_ownership_and_not_found(app_and_client):
    app, client = app_and_client
    user1 = _register_user(client, "owner@example.com")
    user2 = _register_user(client, "stranger@example.com")

    with app.state.session_factory() as session:
        session.add_all(
            [
                Address(
                    id="mine",
                    url="https://example.com/mine",
                    user_id=user1["user"]["id"],
                    created_at=datetime.now(UTC).isoformat(),
                ),
                Address(
                    id="theirs",
                    url="https://example.com/theirs",
                    user_id=user2["user"]["id"],
                    created_at=datetime.now(UTC).isoformat(),
                ),
            ]
        )
        session.commit()

    # Stranger cannot delete owner's link
    resp_other = client.delete("/links/mine", headers=_auth_headers(user2["access_token"]))
    assert resp_other.status_code == 404

    # Nonexistent code returns 404
    resp_missing = client.delete("/links/doesnotexist", headers=_auth_headers(user1["access_token"]))
    assert resp_missing.status_code == 404

    # Owner can delete own link
    resp_own = client.delete("/links/mine", headers=_auth_headers(user1["access_token"]))
    assert resp_own.status_code == 200
    assert resp_own.json() == {"deleted": True, "id": "mine"}

    # Subsequent delete returns 404
    resp_again = client.delete("/links/mine", headers=_auth_headers(user1["access_token"]))
    assert resp_again.status_code == 404


def test_user_read_exposes_has_password_and_has_google(app_and_client, mocker):
    app, client = app_and_client
    pw_user = _register_user(client, "pwonly@example.com")
    me_pw = client.get("/users/me", headers=_auth_headers(pw_user["access_token"]))
    assert me_pw.status_code == 200
    assert me_pw.json()["has_password"] is True
    assert me_pw.json()["has_google"] is False

    mocker.patch.object(
        users_service.id_token,
        "verify_oauth2_token",
        return_value={
            "email": "googleonly@example.com",
            "sub": "sub-google-only",
            "email_verified": True,
        },
    )
    g_resp = client.post("/users/google", json={"credential": "fake-google-cred"})
    assert g_resp.status_code == 200
    g_data = g_resp.json()
    assert g_data["user"]["has_password"] is False
    assert g_data["user"]["has_google"] is True

    # Also verify UserRead.model_validate directly for a linked user
    linked = User(
        id=99,
        email="both@example.com",
        google_sub="sub-both",
        password_hash="hashed",
        is_active=True,
        created_at=datetime.now(UTC).isoformat(),
    )
    read = UserRead.model_validate(linked)
    assert read.has_password is True
    assert read.has_google is True


def test_change_password_and_set_initial_password_for_google_user(app_and_client, mocker):
    app, client = app_and_client
    user = _register_user(client, "changepw@example.com", password="oldpassword1")
    headers = _auth_headers(user["access_token"])

    # Reject missing current password
    missing_resp = client.post(
        "/users/password",
        json={"new_password": "newpassword1"},
        headers=headers,
    )
    assert missing_resp.status_code == 400

    # Reject wrong current password
    wrong_resp = client.post(
        "/users/password",
        json={"current_password": "wrongpassword", "new_password": "newpassword1"},
        headers=headers,
    )
    assert wrong_resp.status_code == 400

    # Change with valid current password
    ok_resp = client.post(
        "/users/password",
        json={"current_password": "oldpassword1", "new_password": "newpassword1"},
        headers=headers,
    )
    assert ok_resp.status_code == 200
    assert ok_resp.json() == {"updated": True}

    # Old password fails, new password succeeds
    assert (
        client.post(
            "/users/login",
            json={"email": "changepw@example.com", "password": "oldpassword1"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/users/login",
            json={"email": "changepw@example.com", "password": "newpassword1"},
        ).status_code
        == 200
    )

    # Google-only user can set initial password without current_password
    mocker.patch.object(
        users_service.id_token,
        "verify_oauth2_token",
        return_value={
            "email": "gsetpw@example.com",
            "sub": "sub-set-pw",
            "email_verified": True,
        },
    )
    g_data = client.post("/users/google", json={"credential": "fake-cred"}).json()
    set_resp = client.post(
        "/users/password",
        json={"new_password": "initialpassword1"},
        headers=_auth_headers(g_data["access_token"]),
    )
    assert set_resp.status_code == 200
    assert set_resp.json() == {"updated": True}

    me_after = client.get("/users/me", headers=_auth_headers(g_data["access_token"]))
    assert me_after.json()["has_password"] is True
    assert me_after.json()["has_google"] is True
    assert (
        client.post(
            "/users/login",
            json={"email": "gsetpw@example.com", "password": "initialpassword1"},
        ).status_code
        == 200
    )


def test_logout_all_revokes_all_families_and_clears_cookie(app_and_client):
    app, client = app_and_client
    reg = _register_user(client, "sessions@example.com", password="password123")
    # Second login creates a second refresh token family
    login2 = client.post(
        "/users/login",
        json={"email": "sessions@example.com", "password": "password123"},
    )
    assert login2.status_code == 200

    user_id = reg["user"]["id"]
    with app.state.session_factory() as session:
        tokens_before = list(
            session.scalars(select(RefreshToken).where(RefreshToken.user_id == user_id))
        )
        assert len(tokens_before) == 2
        assert len({t.family_id for t in tokens_before}) == 2
        assert all(t.revoked_at is None for t in tokens_before)

    resp = client.post(
        "/users/logout-all",
        headers=_auth_headers(login2.json()["access_token"]),
    )
    assert resp.status_code == 200
    assert resp.json() == {"logged_out": True}
    set_cookie = resp.headers.get("set-cookie", "")
    assert "shortit_refresh=" in set_cookie
    assert "Max-Age=0" in set_cookie or "expires=" in set_cookie.lower()

    with app.state.session_factory() as session:
        tokens_after = list(
            session.scalars(select(RefreshToken).where(RefreshToken.user_id == user_id))
        )
        assert len(tokens_after) == 2
        assert all(t.revoked_at is not None for t in tokens_after)


def test_initialize_database_idempotently_adds_display_name_to_legacy_users(tmp_path):
    db_path = tmp_path / "legacy_users.db"
    engine = create_engine(f"sqlite:///{db_path}")
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TABLE users ("
            "id INTEGER PRIMARY KEY, "
            "email VARCHAR NOT NULL UNIQUE, "
            "google_sub VARCHAR UNIQUE, "
            "password_hash VARCHAR, "
            "is_active BOOLEAN NOT NULL, "
            "created_at VARCHAR NOT NULL)"
        )

    initialize_database(engine)
    initialize_database(engine)

    columns = {col["name"] for col in inspect(engine).get_columns("users")}
    assert "display_name" in columns
    engine.dispose()


def test_google_login_captures_display_name_without_overwriting(app_and_client, mocker):
    _, client = app_and_client
    mocker.patch.object(
        users_service.id_token,
        "verify_oauth2_token",
        return_value={
            "email": "gname@example.com",
            "sub": "sub-gname-1",
            "email_verified": True,
            "name": "  Ada Lovelace  ",
        },
    )
    resp1 = client.post("/users/google", json={"credential": "cred-1"})
    assert resp1.status_code == 200
    assert resp1.json()["user"]["display_name"] == "Ada Lovelace"

    # Existing user with display_name already set should not be overwritten
    mocker.patch.object(
        users_service.id_token,
        "verify_oauth2_token",
        return_value={
            "email": "gname@example.com",
            "sub": "sub-gname-1",
            "email_verified": True,
            "name": "Different Name",
        },
    )
    resp2 = client.post("/users/google", json={"credential": "cred-2"})
    assert resp2.status_code == 200
    assert resp2.json()["user"]["display_name"] == "Ada Lovelace"

    # Existing password user with display_name=None gets populated on Google link
    pw_user = _register_user(client, "linkname@example.com")
    assert pw_user["user"]["display_name"] is None
    mocker.patch.object(
        users_service.id_token,
        "verify_oauth2_token",
        return_value={
            "email": "linkname@example.com",
            "sub": "sub-linkname",
            "email_verified": True,
            "name": "Grace Hopper",
        },
    )
    resp3 = client.post("/users/google", json={"credential": "cred-3"})
    assert resp3.status_code == 200
    assert resp3.json()["user"]["display_name"] == "Grace Hopper"


def test_patch_me_updates_and_clears_display_name(app_and_client):
    _, client = app_and_client
    user = _register_user(client, "profile@example.com")
    headers = _auth_headers(user["access_token"])

    resp1 = client.patch(
        "/users/me",
        json={"display_name": "  Linus Torvalds  "},
        headers=headers,
    )
    assert resp1.status_code == 200
    assert resp1.json()["display_name"] == "Linus Torvalds"

    resp2 = client.patch(
        "/users/me",
        json={"display_name": "   "},
        headers=headers,
    )
    assert resp2.status_code == 200
    assert resp2.json()["display_name"] is None


def test_monthly_link_quota_enforced_per_user(app_and_client, mocker):
    _, client = app_and_client
    user1 = _register_user(client, "quota1@example.com")
    user2 = _register_user(client, "quota2@example.com")
    h1 = _auth_headers(user1["access_token"])
    h2 = _auth_headers(user2["access_token"])

    mocker.patch("shortit.routers.links.check_url_safety")
    mocker.patch("shortit.routers.links.verify_turnstile_token", return_value=True)

    initial = client.get("/links/", headers=h1)
    assert initial.status_code == 200
    assert initial.json()["quota"] == {
        "limit": 10,
        "used": 0,
        "remaining": 10,
        "resets_at": None,
    }

    for i in range(10):
        res = client.post(
            "/links/",
            json={"url": f"https://example.com/{i}", "turnstile_token": "ok"},
            headers=h1,
        )
        assert res.status_code == 200

    after_ten = client.get("/links/", headers=h1)
    assert after_ten.status_code == 200
    quota = after_ten.json()["quota"]
    assert quota["limit"] == 10
    assert quota["used"] == 10
    assert quota["remaining"] == 0
    assert quota["resets_at"] is not None

    eleventh = client.post(
        "/links/",
        json={"url": "https://example.com/11", "turnstile_token": "ok"},
        headers=h1,
    )
    assert eleventh.status_code == 429
    assert "Monthly free limit reached (10 links per month)." in eleventh.text

    # Second user is unaffected
    u2_initial = client.get("/links/", headers=h2)
    assert u2_initial.status_code == 200
    assert u2_initial.json()["quota"]["remaining"] == 10

    u2_create = client.post(
        "/links/",
        json={"url": "https://example.com/u2", "turnstile_token": "ok"},
        headers=h2,
    )
    assert u2_create.status_code == 200


def test_failed_link_creation_does_not_consume_monthly_quota(tmp_path, mocker):
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'quota_failures.db'}",
        jwt_secret_key="j" * 32,
        password_secret="p" * 32,
        refresh_cookie_secure=False,
        rate_limit_storage="memory",
        app_hostname="short.test",
        safe_browsing_api_key="",
        test_mode=False,
    )
    app = create_app(settings)
    with TestClient(app) as client:
        user = _register_user(client, "failures@example.com")
        headers = _auth_headers(user["access_token"])

        # 1. Self-domain 400 does not consume quota
        self_resp = client.post(
            "/links/",
            json={"url": "https://short.test/abc", "turnstile_token": "ok"},
            headers=headers,
        )
        assert self_resp.status_code == 400

        # 2. Safe Browsing 503 (unconfigured API key) does not consume quota
        sb_503 = client.post(
            "/links/",
            json={"url": "https://example.com/sb503", "turnstile_token": "ok"},
            headers=headers,
        )
        assert sb_503.status_code == 503

        # 3. Safe Browsing 400 (unsafe URL) does not consume quota
        mocker.patch(
            "shortit.routers.links.check_url_safety",
            side_effect=HTTPException(status_code=400, detail="Unsafe URL"),
        )
        sb_400 = client.post(
            "/links/",
            json={"url": "https://example.com/unsafe", "turnstile_token": "ok"},
            headers=headers,
        )
        assert sb_400.status_code == 400

        # 4. Successful creations decrement 10 -> 9 -> ... -> 0 without Turnstile
        mocker.patch("shortit.routers.links.check_url_safety")
        safe_mock = mocker.patch("shortit.routers.links.check_url_safety")
        turnstile_mock = mocker.patch(
            "shortit.routers.links.verify_turnstile_token",
            return_value=False,
        )

        quota_after_failures = client.get("/links/", headers=headers).json()["quota"]
        assert quota_after_failures["used"] == 0
        assert quota_after_failures["remaining"] == 10

        for i in range(10):
            ok = client.post(
                "/links/",
                json={"url": f"https://example.com/ok/{i}"},
                headers=headers,
            )
            assert ok.status_code == 200
            q = client.get("/links/", headers=headers).json()["quota"]
            assert q["used"] == i + 1
            assert q["remaining"] == 10 - (i + 1)

        turnstile_mock.assert_not_called()

        # 5. 11th request returns 429 without calling Safe Browsing or Turnstile
        safe_mock.reset_mock()
        turnstile_mock.reset_mock()
        over_limit = client.post(
            "/links/",
            json={"url": "https://example.com/over"},
            headers=headers,
        )
        assert over_limit.status_code == 429
        assert "Monthly free limit reached (10 links per month)." in over_limit.text
        safe_mock.assert_not_called()
        turnstile_mock.assert_not_called()


def test_test_mode_default_and_bypass(tmp_path, mocker, monkeypatch):
    import io
    import json
    from urllib.parse import parse_qs

    from shortit.services.safe_browsing import check_url_safety

    monkeypatch.delenv("TEST_MODE", raising=False)
    default_settings = Settings()
    assert default_settings.test_mode is False

    test_settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'test_mode.db'}",
        jwt_secret_key="j" * 32,
        password_secret="p" * 32,
        refresh_cookie_secure=False,
        rate_limit_storage="memory",
        safe_browsing_api_key="",
        turnstile_secret="",
        turnstile_test_secret="1x0000000000000000000000000000000AA",
        test_mode=True,
    )
    sb_urlopen_mock = mocker.patch("shortit.services.safe_browsing.urlopen")
    check_url_safety("https://example.com/safe", test_settings)
    sb_urlopen_mock.assert_not_called()

    ts_urlopen_mock = mocker.patch(
        "shortit.services.turnstile.urlopen",
        return_value=io.BytesIO(json.dumps({"success": True}).encode("utf-8")),
    )
    app = create_app(test_settings)
    with TestClient(app) as client:
        # Guest uses Turnstile test secret while skipping Safe Browsing
        guest_resp = client.post(
            "/links/",
            json={"url": "https://example.com/guest-bypass", "turnstile_token": "tok"},
        )
        assert guest_resp.status_code == 200
        assert guest_resp.json()["user_id"] is None
        sb_urlopen_mock.assert_not_called()
        ts_urlopen_mock.assert_called_once()
        sent_req = ts_urlopen_mock.call_args.args[0]
        sent_form = parse_qs(sent_req.data.decode("utf-8"))
        assert sent_form["secret"] == ["1x0000000000000000000000000000000AA"]
        assert sent_form["response"] == ["tok"]

        # Authenticated user skips both Safe Browsing and Turnstile
        ts_urlopen_mock.reset_mock()
        user = _register_user(client, "testmode@example.com")
        headers = _auth_headers(user["access_token"])
        resp = client.post(
            "/links/",
            json={"url": "https://example.com/bypass"},
            headers=headers,
        )
        assert resp.status_code == 200
        sb_urlopen_mock.assert_not_called()
        ts_urlopen_mock.assert_not_called()

        quota = client.get("/links/", headers=headers).json()["quota"]
        assert quota["used"] == 1
        assert quota["remaining"] == 9


def test_authenticated_skips_turnstile_guest_enforces_turnstile_and_limit_and_invalid_bearer_401(
    app_and_client, mocker
):
    _, client = app_and_client
    mocker.patch("shortit.routers.links.check_url_safety")
    turnstile_mock = mocker.patch(
        "shortit.routers.links.verify_turnstile_token",
        return_value=False,
    )

    # Invalid bearer token ALWAYS returns 401 (never falls back to guest)
    invalid_resp = client.post(
        "/links/",
        json={"url": "https://example.com/bad-auth", "turnstile_token": "ok"},
        headers={"Authorization": "Bearer invalid-token"},
    )
    assert invalid_resp.status_code == 401

    # Guest fails Turnstile -> 403 and does NOT consume the 1/month guest limit
    guest_fail = client.post(
        "/links/",
        json={"url": "https://example.com/guest-fail", "turnstile_token": "bad"},
    )
    assert guest_fail.status_code == 403
    turnstile_mock.assert_called_once()

    # Guest succeeds on 1st link with valid Turnstile
    turnstile_mock.return_value = True
    guest_ok = client.post(
        "/links/",
        json={"url": "https://example.com/guest-ok", "turnstile_token": "good"},
    )
    assert guest_ok.status_code == 200
    assert guest_ok.json()["user_id"] is None

    # Guest 2nd link from same IP returns 429
    guest_limit = client.post(
        "/links/",
        json={"url": "https://example.com/guest-2", "turnstile_token": "good"},
    )
    assert guest_limit.status_code == 429
    assert "Free guest limit reached" in guest_limit.json()["detail"]

    # Authenticated user succeeds with NO turnstile_token and never calls verify_turnstile_token
    turnstile_mock.reset_mock()
    user = _register_user(client, "noturnstile@example.com")
    auth_ok = client.post(
        "/links/",
        json={"url": "https://example.com/auth-ok"},
        headers=_auth_headers(user["access_token"]),
    )
    assert auth_ok.status_code == 200
    assert auth_ok.json()["user_id"] == user["user"]["id"]
    turnstile_mock.assert_not_called()
