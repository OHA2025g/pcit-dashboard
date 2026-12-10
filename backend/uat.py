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
    {
        "id": "priya",
        "name": "Priya",
        "email": "priya@pcit.uat",
        "mobile": "9000000004",
        "password_env": "UAT_PRIYA_PASSWORD",
        "default_password": "Priya@UAT2026",
    },
    {
        "id": "rohan",
        "name": "Rohan",
        "email": "rohan@pcit.uat",
        "mobile": "9000000005",
        "password_env": "UAT_ROHAN_PASSWORD",
        "default_password": "Rohan@UAT2026",
    },
    {
        "id": "sneha",
        "name": "Sneha",
        "email": "sneha@pcit.uat",
        "mobile": "9000000006",
        "password_env": "UAT_SNEHA_PASSWORD",
        "default_password": "Sneha@UAT2026",
    },
]

UAT_TESTER_IDS = {t["id"] for t in UAT_TESTERS}
UAT_STATUSES = {"untested", "pass", "fail", "blocked"}
UAT_MAX_SCREENSHOTS_PER_CASE = 12
UAT_MAX_SCREENSHOT_CHARS = 2_500_000  # ~1.8MB data URL ceiling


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
    """Ensure all UAT_TESTERS exist as separate state_viewer logins."""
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


def _shot_public(row: dict) -> dict:
    return {
        "id": row.get("shot_id"),
        "name": row.get("name") or "screenshot.jpg",
        "dataUrl": row.get("data_url") or "",
        "width": row.get("width"),
        "height": row.get("height"),
        "bytes": row.get("bytes"),
        "addedAt": row.get("added_at"),
    }


async def list_case_screenshots(db, env: str, tester_id: str, case_id: str) -> list[dict]:
    cursor = db.uat_evidence.find(
        {"env": env, "tester_id": tester_id, "case_id": case_id},
        {"_id": 0},
    ).sort("added_at", 1)
    return [_shot_public(row) async for row in cursor]


async def count_case_screenshots(db, env: str, tester_id: str, case_id: str) -> int:
    return await db.uat_evidence.count_documents(
        {"env": env, "tester_id": tester_id, "case_id": case_id},
    )


async def list_screenshot_counts(db, env: str, tester_id: str) -> dict[str, int]:
    pipeline = [
        {"$match": {"env": env, "tester_id": tester_id}},
        {"$group": {"_id": "$case_id", "n": {"$sum": 1}}},
    ]
    out: dict[str, int] = {}
    async for row in db.uat_evidence.aggregate(pipeline):
        if row.get("_id"):
            out[row["_id"]] = int(row.get("n") or 0)
    return out


async def add_case_screenshot(
    db,
    *,
    env: str,
    tester_id: str,
    case_id: str,
    data_url: str,
    name: str,
    width: Optional[int],
    height: Optional[int],
    bytes_est: Optional[int],
    added_at: str,
    user_id: Optional[str],
) -> dict:
    data_url = (data_url or "").strip()
    if not data_url.startswith("data:image/"):
        raise ValueError("Screenshot must be an image data URL")
    if len(data_url) > UAT_MAX_SCREENSHOT_CHARS:
        raise ValueError("Screenshot is too large; compress and try again")
    n = await count_case_screenshots(db, env, tester_id, case_id)
    if n >= UAT_MAX_SCREENSHOTS_PER_CASE:
        raise ValueError(f"Limit of {UAT_MAX_SCREENSHOTS_PER_CASE} screenshots per case reached")
    shot_id = f"s{uuid.uuid4().hex[:16]}"
    safe_name = (name or "screenshot.jpg").strip()[:180] or "screenshot.jpg"
    doc = {
        "env": env,
        "tester_id": tester_id,
        "case_id": case_id,
        "shot_id": shot_id,
        "name": safe_name,
        "data_url": data_url,
        "width": width,
        "height": height,
        "bytes": bytes_est,
        "added_at": added_at,
        "uploaded_by": user_id,
    }
    await db.uat_evidence.insert_one(doc)
    return _shot_public(doc)


async def delete_case_screenshot(db, env: str, tester_id: str, case_id: str, shot_id: str) -> bool:
    res = await db.uat_evidence.delete_one(
        {"env": env, "tester_id": tester_id, "case_id": case_id, "shot_id": shot_id},
    )
    return res.deleted_count > 0


async def clear_case_screenshots(db, env: str, tester_id: str, case_id: str) -> int:
    res = await db.uat_evidence.delete_many(
        {"env": env, "tester_id": tester_id, "case_id": case_id},
    )
    return res.deleted_count


async def clear_tester_screenshots(db, env: str, tester_id: str) -> int:
    res = await db.uat_evidence.delete_many({"env": env, "tester_id": tester_id})
    return res.deleted_count


async def clear_all_screenshots(db, env: str) -> int:
    res = await db.uat_evidence.delete_many({"env": env})
    return res.deleted_count
