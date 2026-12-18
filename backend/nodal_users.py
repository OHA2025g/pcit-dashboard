"""Nodal officer accounts (unit-locked form fillers) from the unit-wise Excel roster."""

from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any, Optional

from openpyxl import load_workbook

UNIT_EDITOR_ROLE = "unit_editor"
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$", re.I)

# Columns in "Nodal officers - Unit Wise.xlsx" (1-indexed headers on row 1).
_COL = {
    "range": 1,
    "unit": 2,
    "nodal_name": 4,
    "nodal_mobile": 5,
    "nodal_email": 6,
    "username": 10,
    "password": 11,
}


def default_nodal_xlsx_path(root: Path) -> Path:
    """Repo-relative path used on local + container deploys."""
    candidates = [
        root / "New Data" / "Nodal officers - Unit Wise.xlsx",
        root.parent / "New Data" / "Nodal officers - Unit Wise.xlsx",
        Path("/app") / "New Data" / "Nodal officers - Unit Wise.xlsx",
    ]
    for path in candidates:
        if path.is_file():
            return path
    return candidates[0]


def default_nodal_json_path(backend_root: Path) -> Path:
    return backend_root / "data" / "nodal_officers.json"


def load_nodal_accounts(*, backend_root: Path, xlsx_path: Optional[Path] = None) -> tuple[list[dict], str]:
    """Prefer Excel when present; fall back to committed JSON fixture for Docker."""
    xlsx = xlsx_path or default_nodal_xlsx_path(backend_root.parent)
    if xlsx.is_file():
        return parse_nodal_workbook(xlsx), str(xlsx)
    json_path = default_nodal_json_path(backend_root)
    if json_path.is_file():
        data = json.loads(json_path.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            return [], str(json_path)
        return [row for row in data if isinstance(row, dict)], str(json_path)
    return [], str(xlsx)


def _cell(row: tuple, idx: int) -> str:
    if idx >= len(row) or row[idx] is None:
        return ""
    return str(row[idx]).strip()


def _is_pending(value: str) -> bool:
    return not value or value.lower() in {"pending", "na", "n/a", "-", "—"}


def _normalize_username(raw: str) -> str:
    return (raw or "").strip().lower()


def _synthetic_email(username: str) -> str:
    return f"{username}@nodal.pcit.local"


def _pick_email(nodal_email: str, username: str) -> str:
    email = (nodal_email or "").strip().lower()
    if not _is_pending(email) and _EMAIL_RE.match(email):
        return email
    return _synthetic_email(username)


def _pick_mobile(raw: str) -> Optional[str]:
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if len(digits) == 10 and digits[0] in "6789":
        return digits
    return None


def parse_nodal_workbook(path: Path) -> list[dict]:
    """Return one account dict per unit row with username + temporary password."""
    wb = load_workbook(path, data_only=True, read_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        return []
    out: list[dict] = []
    seen_usernames: set[str] = set()
    for row in rows[1:]:
        if not row:
            continue
        username = _normalize_username(_cell(row, _COL["username"]))
        password = _cell(row, _COL["password"])
        org_range = _cell(row, _COL["range"])
        org_unit = _cell(row, _COL["unit"])
        if not username or not password or not org_range or not org_unit:
            continue
        if not _USERNAME_RE.match(username):
            continue
        if username in seen_usernames:
            continue
        seen_usernames.add(username)
        name = _cell(row, _COL["nodal_name"])
        if _is_pending(name):
            name = org_unit
        email = _pick_email(_cell(row, _COL["nodal_email"]), username)
        mobile = _pick_mobile(_cell(row, _COL["nodal_mobile"]))
        out.append({
            "username": username,
            "password": password,
            "email": email,
            "name": name,
            "org_range": org_range,
            "org_unit": org_unit,
            "mobile": mobile,
        })
    return out


async def bootstrap_nodal_users(
    *,
    db,
    env: str,
    now_iso,
    hash_password,
    verify_password,
    backend_root: Path,
    path: Optional[Path] = None,
    reset_passwords: bool = False,
) -> dict[str, Any]:
    """Upsert unit_editor accounts from the nodal Excel/JSON. Returns create/update counts."""
    accounts, source = load_nodal_accounts(backend_root=backend_root, xlsx_path=path)
    if not accounts:
        return {
            "ok": False,
            "error": f"No nodal accounts found (looked for Excel/JSON under {backend_root})",
            "created": 0,
            "updated": 0,
            "skipped": 0,
            "path": source,
        }

    created = updated = skipped = 0
    touched: list[str] = []

    for spec in accounts:
        username = spec["username"]
        password = spec["password"]
        if len(password) < 8:
            skipped += 1
            continue

        existing = await db.users.find_one({
            "$or": [
                {"username": username},
                {"email": spec["email"]},
                {"email": _synthetic_email(username)},
            ]
        })

        updates = {
            "username": username,
            "name": spec["name"],
            "email": spec["email"],
            "role": UNIT_EDITOR_ROLE,
            "range": None,
            "org_range": spec["org_range"],
            "org_unit": spec["org_unit"],
            "env": env,
        }
        if spec.get("mobile"):
            updates["mobile"] = spec["mobile"]

        if existing:
            if reset_passwords or not existing.get("password_hash"):
                updates["password_hash"] = hash_password(password)
            elif not verify_password(password, existing.get("password_hash") or ""):
                # Keep officer-chosen passwords; Excel only seeds missing/new accounts unless reset.
                pass
            if updates.get("mobile"):
                clash = await db.users.find_one({
                    "mobile": updates["mobile"],
                    "user_id": {"$ne": existing["user_id"]},
                })
                if clash:
                    updates.pop("mobile", None)
            await db.users.update_one({"user_id": existing["user_id"]}, {"$set": updates})
            updated += 1
            touched.append(existing["user_id"])
            continue

        mobile = spec.get("mobile")
        if mobile and await db.users.find_one({"mobile": mobile}):
            mobile = None
        user_id = str(uuid.uuid4())
        doc = {
            "user_id": user_id,
            "email": spec["email"],
            "username": username,
            "name": spec["name"],
            "password_hash": hash_password(password),
            "role": UNIT_EDITOR_ROLE,
            "range": None,
            "org_range": spec["org_range"],
            "org_unit": spec["org_unit"],
            "created_at": now_iso(),
            "env": env,
        }
        if mobile:
            doc["mobile"] = mobile
        await db.users.insert_one(doc)
        created += 1
        touched.append(user_id)

    return {
        "ok": True,
        "path": source,
        "accounts": len(accounts),
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "user_ids": touched,
    }
