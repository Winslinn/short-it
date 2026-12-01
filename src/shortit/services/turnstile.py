import json
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import Request as UrlRequest, urlopen

from fastapi import HTTPException

from shortit.core.config import Settings


def verify_turnstile_token(token: str, remote_ip: str | None, settings: Settings) -> bool:
    test_mode = settings.turnstile_test_mode
    secret = (
        settings.turnstile_test_secret if test_mode else settings.turnstile_secret
    ).strip()
    expected_hostnames = settings.turnstile_hostname_set
    if not secret or (not expected_hostnames and not test_mode):
        raise HTTPException(
            status_code=503,
            detail="Link shortening is temporarily unavailable.",
        )
    if not token.strip() or len(token) > 2048:
        return False

    payload = {"secret": secret, "response": token}
    if remote_ip:
        payload["remoteip"] = remote_ip
    siteverify_request = UrlRequest(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        data=urlencode(payload).encode(),
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urlopen(siteverify_request, timeout=10) as response:
            result = json.loads(response.read())
    except (OSError, TimeoutError, URLError, ValueError):
        return False

    if not isinstance(result, dict):
        return False

    # Cloudflare's test secret returns example.com and no action field.
    # Test mode is enabled only in the development Compose service.
    if test_mode:
        return result.get("success") is True

    hostname = str(result.get("hostname", "")).lower().rstrip(".")
    return (
        result.get("success") is True
        and result.get("action") == "shorten"
        and hostname in expected_hostnames
    )
