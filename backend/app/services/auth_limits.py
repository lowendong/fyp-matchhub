from threading import Lock
from time import time

from fastapi import HTTPException, Request
from sqlalchemy import case, delete, select
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.user import AuthRateLimit
from app.services.security import auth_digest


# Per-account attempts, per-client attempts, and the window in seconds.
AUTH_LIMITS = {
    "login": (10, 120, 15 * 60),
    "register": (10, 60, 60 * 60),
    "collaborator-code": (5, 60, 15 * 60),
    "reset-request": (3, 60, 10 * 60),
    "reset-confirm": (5, 100, 10 * 60),
}
_cleanup_lock = Lock()
_next_cleanup = 0


def charge_auth_limit(db: Session, request: Request, action: str, email: str) -> None:
    account_max, client_max, window = AUTH_LIMITS[action]
    now = int(time())
    if get_settings().small_host_mode:
        cleanup_auth_limits_when_due(db, now)
    ends = now + window
    client = request.client.host if request.client else "unknown"
    counters = (
        (auth_digest("rate-client", action, client), client_max),
        (auth_digest("rate-account", action, email.strip().lower()), account_max),
    )
    dialect = db.get_bind().dialect.name
    expired = AuthRateLimit.expires_at <= now
    attempts = case((expired, 1), else_=AuthRateLimit.attempts + 1)
    expires_at = case((expired, ends), else_=AuthRateLimit.expires_at)
    for key, maximum in counters:
        values = {"key": key, "attempts": 1, "expires_at": ends}
        if dialect == "mysql":
            statement = mysql_insert(AuthRateLimit).values(values).on_duplicate_key_update(
                [("attempts", attempts), ("expires_at", expires_at)],
            )
        else:
            statement = sqlite_insert(AuthRateLimit).values(values).on_conflict_do_update(
                index_elements=[AuthRateLimit.key],
                set_={"attempts": attempts, "expires_at": expires_at},
            )
        db.execute(statement)
        count, expiry = db.execute(
            select(AuthRateLimit.attempts, AuthRateLimit.expires_at).where(AuthRateLimit.key == key)
        ).one()
        if count > maximum:
            db.commit()
            raise HTTPException(
                429, "Too many attempts. Please try again later.",
                headers={"Retry-After": str(max(1, expiry - now))},
            )
    db.commit()


def delete_expired_auth_limits(db: Session) -> None:
    db.execute(delete(AuthRateLimit).where(AuthRateLimit.expires_at <= int(time())))


def cleanup_auth_limits_when_due(db: Session, now: int) -> None:
    # Use real request traffic for housekeeping when the timer is disabled.
    global _next_cleanup
    with _cleanup_lock:
        if now < _next_cleanup:
            return
        delete_expired_auth_limits(db)
        db.commit()
        _next_cleanup = now + 900
