"""UAT tester roster, account bootstrap, and Mongo helpers for per-tester results."""

from __future__ import annotations

import os
import uuid
from typing import Any, Optional

UAT_TESTERS = [
    {
        "id": "nikita",
        "name": "Nikita",
        "email": "nikita@pcit.uat",
        "mobile": "9000000001",
        "password_env": "UAT_NIKITA_PASSWORD",
        "default_password": "Nikita@UAT2026",
    },
    {
        "id": "vishal",
        "name": "Vishal",
        "email": "vishal@pcit.uat",
        "mobile": "9000000002",
        "password_env": "UAT_VISHAL_PASSWORD",
        "default_password": "Vishal@UAT2026",
    },
    {
        "id": "abhijan",
        "name": "Abhijan",
        "email": "abhijan@pcit.uat",
        "mobile": "9000000003",
        "password_env": "UAT_ABHIJAN_PASSWORD",
        "default_password": "Abhijan@UAT2026",
    },
]

UAT_TESTER_IDS = {t["id"] for t in UAT_TESTERS}
UAT_STATUSES = {"untested", "pass", "fail", "blocked"}


def password_for(spec: dict) -> str:
    shared = os.environ.get("UAT_TESTER_PASSWORD", "").strip()
    per = os.environ.get(spec["password_env"], "").strip()
    return per or shared or spec["default_password"]


def tester_id_of(member: Optional[dict]) -> Optional[str]:
    tid = (member or {}).get("uat_tester_id")
    return tid if tid in UAT_TESTER_IDS else None


def roster_public() -> list[dict]:
    return [{"id": t["id"], "name": t["name"], "email": t["email"]} for t in UAT_TESTERS]


async def bootstrap_uat_testers(*, db, env: str, now_iso, hash_password, verify_password) -> list[str]:
    """Ensure Nikita / Vishal / Abhijan exist as separate state_viewer logins."""
    touched: list[str] = []
    for spec in UAT_TESTERS:
        email = spec["email"]
        password = password_for(spec)
        if len(password) < 8:
            continue
        existing = await db.users.find_one({"email": email})
        updates = {
            "name": spec["name"],
            "role": "state_viewer",
            "range": None,
            "uat_tester_id": spec["id"],
            "env": env,
            "mobile": spec["mobile"],
        }
        if existing:
            stored = existing.get("password_hash") or ""
            if not stored or not verify_password(password, stored):
                updates["password_hash"] = hash_password(password)
            # Keep existing mobile if our reserved one is taken by someone else.
            other = await db.users.find_one({
                "mobile": spec["mobile"],
                "user_id": {"$ne": existing["user_id"]},
            })
            if other:
                updates.pop("mobile", None)
            await db.users.update_one({"user_id": existing["user_id"]}, {"$set": updates})
            touched.append(existing["user_id"])
            continue

        mobile = spec["mobile"]
        if await db.users.find_one({"mobile": mobile}):
            mobile = f"98{uuid.uuid4().int % 10**8:08d}"
        user_id = str(uuid.uuid4())
        await db.users.insert_one({
            "user_id": user_id,
            "email": email,
            "name": spec["name"],
            "password_hash": hash_password(password),
            "role": "state_viewer",
            "range": None,
            "uat_tester_id": spec["id"],
            "mobile": mobile,
            "created_at": now_iso(),
            "env": env,
        })
        touched.append(user_id)
    return touched


async def load_tester_cases(db, env: str, tester_id: str) -> dict:
    out: dict[str, Any] = {}
    cursor = db.uat_results.find(
        {"env": env, "tester_id": tester_id},
        {"_id": 0, "case_id": 1, "status": 1, "notes": 1, "updated_at": 1},
    )
    async for row in cursor:
        out[row["case_id"]] = {
            "status": row.get("status") or "untested",
            "notes": row.get("notes") or "",
            "updatedAt": row.get("updated_at"),
        }
    return out


async def load_all_nested(db, env: str) -> dict:
    """Shape: { caseId: { testerId: entry } } — matches frontend uatResults storage."""
    nested: dict = {}
    cursor = db.uat_results.find(
        {"env": env},
        {"_id": 0, "case_id": 1, "tester_id": 1, "status": 1, "notes": 1, "updated_at": 1},
    )
    async for row in cursor:
        case_id = row.get("case_id")
        tid = row.get("tester_id")
        if not case_id or tid not in UAT_TESTER_IDS:
            continue
        nested.setdefault(case_id, {})[tid] = {
            "status": row.get("status") or "untested",
            "notes": row.get("notes") or "",
            "updatedAt": row.get("updated_at"),
        }
    return nested
