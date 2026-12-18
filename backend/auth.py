"""Self-hosted email/password auth: register, login, JWT Bearer sessions."""

from __future__ import annotations

import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import bcrypt
import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

TOKEN_TTL_DAYS = 7
TOKEN_ALG = "HS256"
MIN_PASSWORD_LEN = 8

auth_router = APIRouter(prefix="/api/auth")

_db: Any = None
_env: str = "live"
_default_role: str = "pending"
_now_iso = None
_audit = None
_signup_directory = None


def bind_auth(*, db, env: str, default_role: str, now_iso, audit, signup_directory=None) -> None:
    """Wire Mongo + helpers from server startup (avoids circular imports)."""
    global _db, _env, _default_role, _now_iso, _audit, _signup_directory
    _db = db
    _env = env
    _default_role = default_role
    _now_iso = now_iso
    _audit = audit
    _signup_directory = signup_directory


def _jwt_secret() -> str:
    secret = os.environ.get("AUTH_JWT_SECRET", "").strip()
    if not secret or "replace_me" in secret.lower() or "changeme" in secret.lower() or len(secret) < 16:
        raise HTTPException(
            status_code=503,
            detail="AUTH_JWT_SECRET is not configured. Set a long random secret in backend/.env",
        )
    return secret


def admin_emails() -> set[str]:
    return {e.strip().lower() for e in os.environ.get("ADMIN_EMAIL", "").split(",") if e.strip()}


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def create_access_token(*, user_id: str) -> tuple[str, str]:
    sid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "sid": sid,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=TOKEN_TTL_DAYS)).timestamp()),
    }
    return jwt.encode(payload, _jwt_secret(), algorithm=TOKEN_ALG), sid


def verify_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, _jwt_secret(), algorithms=[TOKEN_ALG], leeway=5)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired session")


def require_user(request: Request) -> dict:
    """FastAPI dependency: signed-in user from Authorization: Bearer JWT."""
    auth = request.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    if not token or token == "local-dev":
        raise HTTPException(status_code=401, detail="Not signed in")
    claims = verify_access_token(token)
    user_id = claims.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return {"user_id": user_id, "session_id": claims.get("sid"), "claims": claims}


def _normalize_email(email: str) -> str:
    return email.strip().lower()


def _validate_password(password: str) -> None:
    if len(password) < MIN_PASSWORD_LEN:
        raise HTTPException(status_code=400, detail=f"Password must be at least {MIN_PASSWORD_LEN} characters")


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$", re.I)


def _validate_email(email: str) -> str:
    email = _normalize_email(email)
    if not email or not _EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Valid email is required")
    return email


def _validate_login_identity(raw: str) -> str:
    """Accept either an email or a nodal username (e.g. mh.akola.sp)."""
    identity = (raw or "").strip().lower()
    if not identity:
        raise HTTPException(status_code=400, detail="Email or username is required")
    if _EMAIL_RE.match(identity) or _USERNAME_RE.match(identity):
        return identity
    raise HTTPException(status_code=400, detail="Enter a valid email or username")


_MOBILE_RE = re.compile(r"^[6-9]\d{9}$")


def _validate_mobile(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Mobile number is required")
    if not re.fullmatch(r"[+\d][\d\s-]*", text):
        raise HTTPException(status_code=400, detail="Mobile number can contain only digits, spaces, and +91")
    digits = re.sub(r"\D", "", text)
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if len(digits) != 10:
        raise HTTPException(status_code=400, detail="Enter a 10-digit mobile number")
    if not _MOBILE_RE.match(digits):
        raise HTTPException(status_code=400, detail="Mobile number must start with 6, 7, 8, or 9")
    if len(set(digits)) == 1:
        raise HTTPException(status_code=400, detail="Enter a real mobile number")
    return digits


class RegisterIn(BaseModel):
    email: str
    password: str
    name: str = ""
    range: str
    unit: str
    mobile: str


class LoginIn(BaseModel):
    email: str
    password: str


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: str
    email: str
    name: str
    role: str


def _role_for_email(email: str) -> str:
    return "admin" if email in admin_emails() else _default_role


async def _token_response(user: dict) -> dict:
    token, _sid = create_access_token(user_id=user["user_id"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user_id": user["user_id"],
        "email": user.get("email", ""),
        "name": user.get("name", ""),
        "role": user.get("role", _default_role),
    }


@auth_router.get("/config")
def auth_config():
    return {"enabled": True, "local_mode": False, "provider": "local"}


def _is_approved(role: str) -> bool:
    return role not in (None, "", _default_role, "pending")


@auth_router.post("/register")
async def register(body: RegisterIn):
    email = _validate_email(body.email)
    _validate_password(body.password)
    name = (body.name or "").strip() or email.split("@")[0]
    mobile = _validate_mobile(body.mobile)
    org_range = (body.range or "").strip()
    org_unit = (body.unit or "").strip()
    if not org_range or not org_unit:
        raise HTTPException(status_code=400, detail="Range and unit are required")
    if _signup_directory is None:
        raise HTTPException(status_code=503, detail="Unit list is unavailable")
    directory = await _signup_directory()
    allowed = {(item.get("unit"), item.get("range")) for item in (directory.get("units") or [])}
    if (org_unit, org_range) not in allowed:
        raise HTTPException(status_code=400, detail="Select a unit that belongs to the chosen range")
    if await _db.users.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    if await _db.users.find_one({"mobile": mobile}):
        raise HTTPException(status_code=409, detail="An account with this mobile number already exists")
    user_id = str(uuid.uuid4())
    role = _role_for_email(email)
    doc = {
        "user_id": user_id,
        "email": email,
        "name": name,
        "password_hash": hash_password(body.password),
        "role": role,
        "range": None,
        "org_range": org_range,
        "org_unit": org_unit,
        "mobile": mobile,
        "created_at": _now_iso(),
        "env": _env,
    }
    await _db.users.insert_one(doc)
    if _audit:
        await _audit(
            "register",
            {"user_id": user_id, "email": email, "role": role},
            {"role": role, "range": org_range, "unit": org_unit, "mobile": mobile},
        )
    # Pending accounts must wait for admin approval before they can sign in.
    if not _is_approved(role):
        return {
            "status": "pending_approval",
            "message": "Registration received. An administrator must approve your account before you can sign in.",
            "user_id": user_id,
            "email": email,
            "name": name,
            "role": role,
        }
    return await _token_response(doc)


@auth_router.post("/login")
async def login(body: LoginIn):
    identity = _validate_login_identity(body.email)
    user = await _db.users.find_one(
        {"$or": [{"email": identity}, {"username": identity}]},
        {"_id": 0},
    )
    if not user or not user.get("password_hash") or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email, username, or password")
    if not _is_approved(user.get("role")):
        raise HTTPException(
            status_code=403,
            detail="Your account is awaiting administrator approval. You can sign in after an admin assigns your role.",
        )
    return await _token_response(user)


@auth_router.post("/logout")
async def logout(request: Request):
    # Stateless JWT: client drops the token. Audit when we can identify the session.
    try:
        user = require_user(request)
        member = await _db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
        if _audit and member:
            await _audit("logout", member, {}, session_id=user.get("session_id"))
    except HTTPException:
        pass
    return {"ok": True}


async def bootstrap_admin() -> Optional[str]:
    """Ensure ADMIN_EMAIL exists with a password so Docker/local can sign in.

    Re-applies ADMIN_PASSWORD when the stored hash is missing or no longer matches,
    so rotating the env var restores admin login after restart.
    """
    password = os.environ.get("ADMIN_PASSWORD", "").strip()
    emails = list(admin_emails())
    if not password or not emails:
        return None
    if "replace_me" in password.lower() or "changeme" in password.lower():
        return None
    email = emails[0]
    existing = await _db.users.find_one({"email": email})
    if existing:
        updates = {"role": "admin", "env": _env}
        stored = existing.get("password_hash") or ""
        if not stored or not verify_password(password, stored):
            updates["password_hash"] = hash_password(password)
        await _db.users.update_one({"user_id": existing["user_id"]}, {"$set": updates})
        return existing["user_id"]
    user_id = str(uuid.uuid4())
    await _db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": "Administrator",
        "password_hash": hash_password(password),
        "role": "admin",
        "range": None,
        "created_at": _now_iso(),
        "env": _env,
    })
    return user_id
