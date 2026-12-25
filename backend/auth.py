"""Single-user authentication using PBKDF2-SHA256 password verification and HMAC-SHA256 cookies."""

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Optional
from fastapi import Cookie, HTTPException, Response, status
from backend.config import get_settings

SESSION_COOKIE_NAME = "caderno_session"
PBKDF2_ITERATIONS = 600_000


def hash_password(password: str) -> str:
    """Create a salted PBKDF2-SHA256 password hash string."""
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-SHA256 hash in constant time."""
    parts = stored_hash.split("$")
    if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
        return False
    try:
        iterations = int(parts[1])
        salt = bytes.fromhex(parts[2])
        expected = bytes.fromhex(parts[3])
    except ValueError:
        return False

    derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(derived, expected)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def create_session_token(username: str) -> str:
    """Sign a stateless session token with HMAC-SHA256."""
    settings = get_settings()
    if not settings.session_secret:
        raise RuntimeError("SESSION_SECRET environment variable is not configured.")

    now = int(time.time())
    payload = {
        "sub": username,
        "iat": now,
        "exp": now + settings.session_ttl_days * 86400,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signature = hmac.new(
        settings.session_secret.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url_encode(signature)}"


def verify_session_token(token: str) -> Optional[str]:
    """Validate signature and expiration of a session token, returning the username if valid."""
    settings = get_settings()
    if not settings.session_secret or "." not in token:
        return None

    try:
        payload_b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(
            settings.session_secret.encode("utf-8"),
            payload_b64.encode("ascii"),
            hashlib.sha256,
        ).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None

        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None

        sub = str(payload.get("sub", ""))
        if not sub or not hmac.compare_digest(sub, settings.admin_username):
            return None
        return sub
    except Exception:
        return None


def set_session_cookie(response: Response, username: str) -> None:
    """Attach the signed HttpOnly session cookie to the HTTP response."""
    settings = get_settings()
    token = create_session_token(username)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=settings.session_ttl_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    """Clear the authentication cookie on logout."""
    settings = get_settings()
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def require_auth(
    caderno_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> str:
    """FastAPI dependency enforcing single-user authentication on protected routes."""
    if not caderno_session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    username = verify_session_token(caderno_session)
    if not username:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session.",
        )
    return username
