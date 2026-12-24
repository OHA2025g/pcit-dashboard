import asyncio
import copy
import hashlib
import hmac
import json
import re
import os
import logging
import uuid
from contextlib import suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

import requests
from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response, UploadFile, File
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel, ReturnDocument
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import FileResponse

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

try:
    from backend.auth import (
        auth_router, bind_auth, bootstrap_admin, require_user, hash_password, verify_password,
        _validate_email, _validate_mobile, _validate_password, _USERNAME_RE,
    )
    from backend.uat import (
        UAT_STATUSES,
        add_case_screenshot,
        bootstrap_uat_testers,
        clear_all_screenshots,
        clear_case_screenshots,
        clear_tester_screenshots,
        delete_case_screenshot,
        list_case_screenshots,
        list_screenshot_counts,
        load_all_nested,
        load_tester_cases,
        roster_public,
        tester_id_of,
    )
    from backend.nodal_users import (
        CONTACT_FIELDS,
        bootstrap_nodal_users,
        contact_payload_from_account,
        upsert_unit_contact,
    )
    from backend.scoring import (
        DOMAINS, DEFAULT_POLICY, CATEGORIES, categories_for, score_units, score_training_combined, totals, explain, enrich, combine,
        combined_weights, _norm_unit, conviction_executive, conviction_detailed,
        timeliness_executive, timeliness_detailed, emergency112_executive, emergency112_detailed,
        hsp_executive, hsp_detailed, cybercrime_executive, cybercrime_detailed,
        training_executive, training_detailed, antf_detailed,
    )
    from backend.workbook import parse_workbook, WorkbookError, _normalize_range, _normalize_cyber_unit, _normalize_conviction_unit, _normalize_timeliness_unit, _normalize_training_unit, TRAINING_UNIT_RANGES
    from backend.emailer import send_email
    from backend.reports import build_section, render_pdf, render_email, render_explain_email
    from backend.period_grain import (
        GRAINS, GRAIN_LABELS, normalize_grain, aggregate_112_facts, aggregate_training_facts, aggregate_antf_facts, aggregate_hsp_facts,
        grain_meta_payload, grain_meta_payload_hsp, parse_month_period, resolve_hsp_facts,
        resolve_cybercrime_facts, cybercrime_default_grain, cybercrime_grain_meta,
        default_cybercrime_window,
        hsp_source_kind, hsp_default_grain, hsp_grain_options, list_grain_periods,
        default_grain_window, infer_period_grain,
        PORTAL_DEFAULT_BASE_LABEL, PORTAL_DEFAULT_LATEST_LABEL,
        PORTAL_TIMELINESS_DEFAULT_LATEST_LABEL,
    )
except ModuleNotFoundError:
    from auth import (
        auth_router, bind_auth, bootstrap_admin, require_user, hash_password, verify_password,
        _validate_email, _validate_mobile, _validate_password, _USERNAME_RE,
    )
    from uat import (
        UAT_STATUSES,
        add_case_screenshot,
        bootstrap_uat_testers,
        clear_all_screenshots,
        clear_case_screenshots,
        clear_tester_screenshots,
        delete_case_screenshot,
        list_case_screenshots,
        list_screenshot_counts,
        load_all_nested,
        load_tester_cases,
        roster_public,
        tester_id_of,
    )
    from nodal_users import (
        CONTACT_FIELDS,
        bootstrap_nodal_users,
        contact_payload_from_account,
        upsert_unit_contact,
    )
    from emailer import send_email
    from reports import build_section, render_pdf, render_email, render_explain_email
    from scoring import (
        DOMAINS, DEFAULT_POLICY, CATEGORIES, categories_for, score_units, score_training_combined, totals, explain, enrich, combine,
        combined_weights, _norm_unit, conviction_executive, conviction_detailed,
        timeliness_executive, timeliness_detailed, emergency112_executive, emergency112_detailed,
        hsp_executive, hsp_detailed, cybercrime_executive, cybercrime_detailed,
        training_executive, training_detailed, antf_detailed,
    )
    from workbook import parse_workbook, WorkbookError, _normalize_range, _normalize_cyber_unit, _normalize_conviction_unit, _normalize_timeliness_unit, _normalize_training_unit, TRAINING_UNIT_RANGES
    from period_grain import (
        GRAINS, GRAIN_LABELS, normalize_grain, aggregate_112_facts, aggregate_training_facts, aggregate_antf_facts, aggregate_hsp_facts,
        grain_meta_payload, grain_meta_payload_hsp, parse_month_period, resolve_hsp_facts,
        resolve_cybercrime_facts, cybercrime_default_grain, cybercrime_grain_meta,
        default_cybercrime_window,
        hsp_source_kind, hsp_default_grain, hsp_grain_options, list_grain_periods,
        default_grain_window, infer_period_grain,
        PORTAL_DEFAULT_BASE_LABEL, PORTAL_DEFAULT_LATEST_LABEL,
        PORTAL_TIMELINESS_DEFAULT_LATEST_LABEL,
    )

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]
sandbox_db = client[os.environ.get("SANDBOX_DB_NAME") or "police_dashboard_sandbox"]
logger = logging.getLogger(__name__)

try:
    from etl import get_pipeline
except ImportError:  # pragma: no cover
    from backend.etl import get_pipeline

INDEXES: dict[str, list[IndexModel]] = {
    "users": [
        IndexModel([("user_id", ASCENDING)], name="user_id", unique=True),
        IndexModel([("email", ASCENDING)], name="email", unique=True),
    ],
    "datasets": [IndexModel([("id", ASCENDING)], name="id", unique=True),
                 IndexModel([("domain", ASCENDING), ("active", ASCENDING)], name="domain_active")],
    "facts": [IndexModel([("dataset_id", ASCENDING)], name="dataset_id")],
    "audit": [IndexModel([("ts", DESCENDING)], name="ts_desc"),
              IndexModel([("session_id", ASCENDING)], name="session_id")],
    "policy_versions": [IndexModel([("version", DESCENDING)], name="version_desc")],
    "api_sources": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "cron_runs": [IndexModel([("run_id", ASCENDING)], name="run_id", unique=True)],
    "reports": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("created_at", DESCENDING)], name="created_desc")],
    "policy_proposals": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "unit_nodal_contacts": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel(
            [("env", ASCENDING), ("org_range", ASCENDING), ("org_unit", ASCENDING)],
            name="env_range_unit",
            unique=True,
        ),
    ],
    "nodal_change_requests": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("env", ASCENDING), ("status", ASCENDING), ("proposed_at", DESCENDING)], name="env_status_proposed"),
        IndexModel(
            [("env", ASCENDING), ("org_range", ASCENDING), ("org_unit", ASCENDING), ("status", ASCENDING)],
            name="env_unit_status",
        ),
    ],
    "form_submissions": [
        IndexModel(
            [("env", ASCENDING), ("form_id", ASCENDING), ("unit", ASCENDING), ("month", ASCENDING)],
            name="env_form_unit_month",
            unique=True,
        ),
        IndexModel([("env", ASCENDING), ("month", ASCENDING)], name="env_month"),
    ],
    "uat_results": [
        IndexModel(
            [("env", ASCENDING), ("tester_id", ASCENDING), ("case_id", ASCENDING)],
            name="env_tester_case",
            unique=True,
        ),
        IndexModel([("env", ASCENDING), ("tester_id", ASCENDING)], name="env_tester"),
    ],
    "uat_evidence": [
        IndexModel(
            [("env", ASCENDING), ("tester_id", ASCENDING), ("case_id", ASCENDING), ("shot_id", ASCENDING)],
            name="env_tester_case_shot",
            unique=True,
        ),
        IndexModel(
            [("env", ASCENDING), ("tester_id", ASCENDING), ("case_id", ASCENDING)],
            name="env_tester_case_evidence",
        ),
        IndexModel([("env", ASCENDING), ("tester_id", ASCENDING)], name="env_tester_evidence"),
    ],
}

SANDBOX_INDEXES: dict[str, list[IndexModel]] = {
    "ingest_runs": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("source_id", ASCENDING), ("created_at", DESCENDING)], name="source_created"),
        IndexModel([("domain", ASCENDING), ("status", ASCENDING)], name="domain_status"),
        IndexModel([("created_at", DESCENDING)], name="created_desc"),
    ],
    "raw_records": [
        IndexModel([("run_id", ASCENDING)], name="run_id"),
    ],
    "transformed_facts": [
        IndexModel([("run_id", ASCENDING)], name="run_id"),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
    for collection, models in SANDBOX_INDEXES.items():
        for model in models:
            try:
                await sandbox_db[collection].create_indexes([model])
            except Exception as exc:
                logger.error(
                    "ensure_indexes(sandbox.%s.%s): %s",
                    collection,
                    model.document["name"],
                    exc,
                )

app = FastAPI()
api_router = APIRouter(prefix="/api")


def now_iso():
    return datetime.now(timezone.utc).isoformat()


# ---------------- Roles ----------------
ROLES = ["admin", "approver", "state_viewer", "range_viewer", "unit_editor", "pending"]
DEFAULT_ROLE = "pending"
RETIRED_ROLES = {}
RANK = {r: len(ROLES) - i for i, r in enumerate(ROLES)}
ENV = os.environ.get("APP_ENV", "live").strip() or "live"
IN_ENV = {"env": {"$in": [ENV, None]}}


def effective_role(role) -> str:
    role = RETIRED_ROLES.get(role, role)
    return role if role in ROLES else DEFAULT_ROLE


async def audit(action: str, member: Optional[dict], detail: dict = None, session_id: str = None):
    await db.audit.insert_one({
        "id": str(uuid.uuid4()), "ts": now_iso(), "action": action,
        "user_id": member.get("user_id") if member else None,
        "email": member.get("email") if member else None,
        "session_id": session_id, "detail": detail or {},
    })


async def current_member(user: dict = Depends(require_user)) -> dict:
    uid = user["user_id"]
    member = await db.users.find_one({"user_id": uid}, {"_id": 0, "password_hash": 0})
    if member is None:
        raise HTTPException(status_code=401, detail="Account not found")
    if not member.get("role"):
        await db.users.update_one({"user_id": uid}, {"$set": {"role": DEFAULT_ROLE}})
        member = {**member, "role": DEFAULT_ROLE}
    if member.get("env") != ENV:
        await db.users.update_one({"user_id": uid}, {"$set": {"env": ENV}})
    member = {**member, "env": ENV, "role": effective_role(member["role"])}
    sid = user.get("session_id")
    if sid and not await db.audit.find_one({"action": "login", "session_id": sid}, {"_id": 1}):
        await audit("login", member, {"role": member["role"]}, session_id=sid)
    return member


def require_role(*roles: str):
    async def check(member: dict = Depends(current_member)) -> dict:
        if member["role"] not in roles:
            raise HTTPException(status_code=403, detail="Not allowed")
        return member
    return check


# Dashboards / statewide analytics — unit form fillers stay out.
viewer = require_role("admin", "approver", "state_viewer", "range_viewer")
# Forms + unit lists used by form pages.
form_access = require_role("admin", "approver", "state_viewer", "range_viewer", "unit_editor")
statewide = require_role("admin", "approver", "state_viewer")
admin_only = require_role("admin")
approver_only = require_role("approver")


def scope_range(member: dict) -> Optional[str]:
    if member["role"] == "range_viewer":
        if not member.get("range"):
            raise HTTPException(status_code=403, detail="No range assigned to your account yet")
        return _normalize_range(member["range"])
    if member["role"] == "unit_editor":
        rng = (member.get("org_range") or "").strip()
        if not rng:
            raise HTTPException(status_code=403, detail="No range assigned to your account yet")
        return _normalize_range(rng)
    return None


def assigned_unit(member: dict) -> Optional[str]:
    if member["role"] != "unit_editor":
        return None
    unit = (member.get("org_unit") or "").strip()
    if not unit:
        raise HTTPException(status_code=403, detail="No unit assigned to your account yet")
    return unit


# ---------------- Data access ----------------
_cache: dict = {}


# Legacy default conviction improvement bands (< thresholds) → current ≤ thresholds.
_LEGACY_CONVICTION_BANDS = [
    {"op": "<", "value": 0, "marks": 0},
    {"op": "<", "value": 1, "marks": 2},
    {"op": "<", "value": 3, "marks": 4},
    {"op": "<", "value": 5, "marks": 6},
    {"op": "<", "value": 8, "marks": 8},
]


def _migrate_conviction_improvement_bands(policy: dict) -> bool:
    """Replace legacy conviction < bands with current ≤ defaults. Returns True if changed."""
    conv = policy.get("conviction")
    if not isinstance(conv, dict):
        return False
    bands = conv.get("bands")
    if bands != _LEGACY_CONVICTION_BANDS:
        return False
    conv["bands"] = copy.deepcopy(DEFAULT_POLICY["conviction"]["bands"])
    return True


_LEGACY_HSP_CATEGORY_LABELS = {"Excellent", "Very Good", "Good", "Poor"}


def _migrate_hsp_rank_categories(policy: dict) -> bool:
    """Align HSP Category Distribution labels/bands with Conviction (Top/Good/Moderate/…)."""
    hsp = policy.get("hsp")
    if not isinstance(hsp, dict):
        return False
    bands = hsp.get("rank_bands") or []
    labels = {str(b.get("label") or "") for b in bands if isinstance(b, dict)}
    default = str(hsp.get("rank_default") or "")
    if not (labels & _LEGACY_HSP_CATEGORY_LABELS) and default != "Poor":
        return False
    hsp["rank_bands"] = copy.deepcopy(DEFAULT_POLICY["hsp"]["rank_bands"])
    hsp["rank_default"] = DEFAULT_POLICY["hsp"]["rank_default"]
    return True


def _migrate_emergency112_excel_weights(policy: dict) -> bool:
    """Move legacy Scale-band 80/20 time/pct weights to Excel Explanation 70/30."""
    e112 = policy.get("emergency112")
    if not isinstance(e112, dict):
        return False
    tw = float(e112.get("time_weight", 0.7))
    pw = float(e112.get("pct_weight", 0.3))
    if abs(tw - 0.8) > 1e-9 or abs(pw - 0.2) > 1e-9:
        return False
    e112["time_weight"] = 0.7
    e112["pct_weight"] = 0.3
    return True


def _merge_policy(stored: dict | None) -> dict:
    policy = copy.deepcopy(DEFAULT_POLICY)
    if not stored:
        return policy
    for key, val in stored.items():
        if key in ("conviction", "timeliness", "emergency112", "hsp", "cybercrime", "training", "antf") and isinstance(val, dict):
            policy[key] = {**policy.get(key, {}), **val}
        elif key == "combined_weights" and isinstance(val, dict):
            policy["combined_weights"] = {**policy.get("combined_weights", {}), **val}
        else:
            policy[key] = val
    _migrate_conviction_improvement_bands(policy)
    _migrate_hsp_rank_categories(policy)
    _migrate_emergency112_excel_weights(policy)
    # Always normalize to DISHA six (Cyber, not ANTF); migrates older antf-weighted policies.
    policy["combined_weights"] = combined_weights(policy)
    return policy


async def get_policy() -> dict:
    p = await db.policy.find_one({"key": "current"}, {"_id": 0})
    return _merge_policy(p["policy"] if p else None)


async def ensure_conviction_improvement_bands_migrated():
    """Persist ≤ conviction improvement bands when stored policy still has legacy < defaults."""
    doc = await db.policy.find_one({"key": "current"}, {"_id": 0})
    if not doc or not isinstance(doc.get("policy"), dict):
        return
    stored = copy.deepcopy(doc["policy"])
    changed = _migrate_conviction_improvement_bands(stored)
    changed = _migrate_hsp_rank_categories(stored) or changed
    if not changed:
        return
    await db.policy.update_one({"key": "current"}, {"$set": {"policy": stored}})
    logger.info("Migrated stored policy defaults (conviction bands / HSP categories)")


async def active_dataset(domain: str) -> dict:
    ds = await db.datasets.find_one({"domain": domain, "active": True}, {"_id": 0})
    if not ds:
        raise HTTPException(status_code=404, detail=f"No active {domain} dataset")
    return ds


async def _conviction_range_by_unit() -> dict:
    """Normalized conviction unit name → police range (from active conviction dataset)."""
    try:
        cds = await active_dataset("conviction")
    except HTTPException:
        return {}
    if cds["id"] not in _cache:
        facts = await db.facts.find({"dataset_id": cds["id"]}, {"_id": 0}).to_list(20000)
        by_type: dict = {}
        for f in facts:
            unit = _normalize_conviction_unit(f.get("unit", ""))
            f = {**f, "unit": unit, "range": _normalize_range(f.get("range", ""))}
            t = by_type.setdefault(f["type"], {"facts": {}, "units": []})
            if (f["unit"], f["range"]) not in t["units"]:
                t["units"].append((f["unit"], f["range"]))
            t["facts"][(f["unit"], f["period"])] = f
        _cache[cds["id"]] = by_type
    entry = next(iter(_cache[cds["id"]].values()), None)
    if not entry:
        return {}
    return {_norm_unit(u): r for u, r in entry["units"] if r}


async def _attach_ranges_from_conviction(by_type: dict, unit_map: dict) -> None:
    """Domains whose workbooks omit Range — map units to conviction ranges via unit_map (conv → domain)."""
    conv = await _conviction_range_by_unit()
    if not conv:
        return
    domain_to_range = dict(conv)  # same-name units (Akola, Raigad, …)
    for conv_unit, domain_unit in unit_map.items():
        rng = conv.get(_norm_unit(conv_unit))
        if rng:
            domain_to_range[_norm_unit(domain_unit)] = rng
    for entry in by_type.values():
        rebuilt = []
        seen = set()
        for unit, rng in entry["units"]:
            if not rng:
                rng = domain_to_range.get(_norm_unit(unit), "")
            key = (unit, rng)
            if key not in seen:
                seen.add(key)
                rebuilt.append((unit, rng))
        entry["units"] = rebuilt
        for fact in entry["facts"].values():
            if not fact.get("range"):
                fact["range"] = domain_to_range.get(_norm_unit(fact["unit"]), "")


async def load_facts(ds: dict) -> dict:
    if ds["id"] not in _cache:
        facts = await db.facts.find({"dataset_id": ds["id"]}, {"_id": 0}).to_list(20000)
        by_type: dict = {}
        domain = ds.get("domain")
        for f in facts:
            unit = f.get("unit", "")
            if domain == "hsp":
                unit = _normalize_hsp_unit(unit)
            elif domain == "cybercrime":
                unit = _normalize_cyber_unit(unit)
            elif domain == "conviction":
                unit = _normalize_conviction_unit(unit)
            elif domain == "timeliness":
                unit = _normalize_timeliness_unit(unit)
            elif domain == "training":
                unit = _normalize_training_unit(unit)
            rng = TRAINING_UNIT_RANGES.get(unit) if domain == "training" else None
            if domain == "training" and not rng:
                continue
            f = {**f, "unit": unit, "range": rng or _normalize_range(f.get("range", ""))}
            t = by_type.setdefault(f["type"], {"facts": {}, "units": []})
            if (f["unit"], f["range"]) not in t["units"]:
                t["units"].append((f["unit"], f["range"]))
            t["facts"][(f["unit"], f["period"])] = f
        _cache[ds["id"]] = by_type
    by_type = _cache[ds["id"]]
    # 112 / HSP (and similar) workbooks omit Range — attach from conviction on load
    domain = ds.get("domain")
    if domain == "hsp":
        await _attach_ranges_from_conviction(by_type, UNIT_MAP_HSP)
    elif domain == "emergency112":
        await _attach_ranges_from_conviction(by_type, UNIT_MAP_112)
    elif domain == "cybercrime":
        await _attach_ranges_from_conviction(by_type, UNIT_MAP_CYBERCRIME)
        # Screenshot range list keeps the unmatched nodal unit under Unassigned.
        for entry in by_type.values():
            entry["units"] = [(unit, rng or "Unassigned") for unit, rng in entry["units"]]
            for fact in entry["facts"].values():
                if not fact.get("range"):
                    fact["range"] = "Unassigned"
    elif domain == "antf":
        await _attach_ranges_from_conviction(by_type, UNIT_MAP_ANTF)
    elif domain == "training":
        # Screenshot list is the Training range/unit source, including units with no rows yet.
        for entry in by_type.values():
            seen = {unit for unit, _rng in entry["units"]}
            for unit, rng in TRAINING_UNIT_RANGES.items():
                if unit not in seen:
                    entry["units"].append((unit, rng))
                    seen.add(unit)
            entry["units"] = [(unit, TRAINING_UNIT_RANGES.get(unit, rng)) for unit, rng in entry["units"] if unit in TRAINING_UNIT_RANGES]
    return by_type


async def store_dataset(parsed: dict, filename: str, source: str, member: Optional[dict]) -> dict:
    ds = {
        "id": str(uuid.uuid4()), "domain": parsed["domain"], "filename": filename, "source": source,
        "periods": parsed["periods"], "types": parsed["types"], "unit_count": parsed["unit_count"],
        "record_count": len(parsed["facts"]), "issues": parsed.get("issues", []),
        "uploaded_by": member.get("email") if member else "system", "uploaded_at": now_iso(), "active": False,
    }
    await db.facts.insert_many([{**f, "dataset_id": ds["id"]} for f in parsed["facts"]])
    await db.datasets.insert_one({**ds})
    await db.datasets.update_many({"domain": ds["domain"], "id": {"$ne": ds["id"]}}, {"$set": {"active": False}})
    await db.datasets.update_one({"id": ds["id"]}, {"$set": {"active": True}})
    ds["active"] = True
    return ds


async def compute(domain, type_, base, latest, member, grain: str = "monthly"):
    if domain not in DOMAINS:
        raise HTTPException(status_code=400, detail="Unknown domain")
    ds = await active_dataset(domain)
    data = await load_facts(ds)
    combined_training = domain == "training" and type_ == "Combined"
    if not combined_training and type_ not in data:
        raise HTTPException(status_code=400, detail="Unknown case type")
    if combined_training and ("Training" not in data or "Firing" not in data):
        raise HTTPException(status_code=400, detail="Combined requires both Training and Firing data")

    periods = list(ds["periods"])
    grain_norm = "monthly"
    monthly_facts = None
    policy = await get_policy()
    if combined_training:
        train_entry = data["Training"]
        fire_entry = data["Firing"]
        fire_periods = sorted({p for (_, p) in (fire_entry.get("facts") or {})}) or ["YTD 2026"]
        fire_period = fire_periods[-1]
        if any(parse_month_period(p) for p in (ds.get("periods") or [])):
            grain_norm = normalize_grain(grain)
            monthly_facts = train_entry["facts"]
            train_facts, periods = aggregate_training_facts(train_entry["facts"], grain_norm)
        else:
            train_facts = train_entry["facts"]
            periods = list(ds.get("periods") or [])
            grain_norm = "monthly"
            monthly_facts = train_facts
        if base not in periods or latest not in periods:
            raise HTTPException(status_code=400, detail="Unknown period")
        rows, cohort = score_training_combined(
            train_facts, train_entry.get("units") or [],
            fire_entry.get("facts") or {}, fire_entry.get("units") or [],
            base, latest, fire_period, policy,
        )
        # Synthetic type entry so enrich/extras callers can resolve units.
        data = {**data, "Combined": {"facts": train_facts, "units": train_entry.get("units") or []}}
        cohort["extras"] = enrich(
            domain, rows, data, ["Training", "Firing", "Combined"], "Combined", periods, base, latest, policy,
            monthly_facts=monthly_facts,
        )
        cohort["period_grain"] = grain_norm
        cohort["periods"] = periods
        cohort["firing_period"] = fire_period
        rng = scope_range(member)
        if rng:
            rows = [r for r in rows if r["range"] == rng]
        return ds, policy, rows, cohort, rng

    if domain == "emergency112":
        grain_norm = normalize_grain(grain)
        entry = data[type_]
        monthly_facts = entry["facts"]
        agg_facts, periods = aggregate_112_facts(entry["facts"], grain_norm)
        data = {**data, type_: {"facts": agg_facts, "units": entry["units"]}}
    elif domain == "conviction" and conviction_is_monthly(periods):
        # Monthly conviction workbook — aggregate every court type so Session/JMFC extras stay aligned.
        entry = data[type_]
        monthly_facts = entry["facts"]
        data, periods, grain_norm = aggregate_conviction_data(data, grain)
    elif domain == "timeliness" and conviction_is_monthly(periods):
        # Monthly 60-90 workbook — roll den/num/beyond across all deadline types for the grain.
        entry = data[type_]
        monthly_facts = entry["facts"]
        data, periods, grain_norm = aggregate_conviction_data(data, grain)
    elif domain == "hsp":
        entry = data[type_]
        monthly_facts = entry["facts"]
        agg_facts, periods, grain_norm, _src = resolve_hsp_facts(entry["facts"], periods, grain)
        data = {**data, type_: {"facts": agg_facts, "units": entry["units"]}}
    elif domain == "cybercrime":
        entry = data[type_]
        monthly_facts = entry["facts"]
        grain_req = grain or cybercrime_default_grain()
        agg_facts, periods, grain_norm = resolve_cybercrime_facts(entry["facts"], periods, grain_req)
        data = {**data, type_: {"facts": agg_facts, "units": entry["units"]}}
    elif domain == "training":
        entry = data[type_]
        sample_types = {(f or {}).get("type") for f in entry["facts"].values()}
        if type_ == "Firing" or sample_types == {"Firing"}:
            periods = sorted({p for (_, p) in entry["facts"].keys()}) or ["YTD 2026"]
            grain_norm = "ytd"
            monthly_facts = entry["facts"]
            if base not in periods:
                base = periods[0]
            if latest not in periods:
                latest = periods[-1]
        elif any(parse_month_period(p) for p in (ds.get("periods") or [])):
            grain_norm = normalize_grain(grain)
            monthly_facts = entry["facts"]
            agg_facts, periods = aggregate_training_facts(entry["facts"], grain_norm)
            data = {**data, type_: {"facts": agg_facts, "units": entry["units"]}}
    elif domain == "antf" and any(parse_month_period(p) for p in (ds.get("periods") or [])):
        entry = data[type_]
        grain_norm = normalize_grain(grain)
        monthly_facts = entry["facts"]
        agg_facts, periods = aggregate_antf_facts(entry["facts"], grain_norm)
        data = {**data, type_: {"facts": agg_facts, "units": entry["units"]}}

    requested_base, requested_latest = base, latest
    # 60-90: skip trailing months with registrations but no within-time filings (export lag).
    if domain == "timeliness":
        base, latest = clamp_timeliness_window(data, type_, periods, base, latest)

    if base not in periods or latest not in periods:
        raise HTTPException(status_code=400, detail="Unknown period")

    rows, cohort = score_units(domain, data[type_]["facts"], data[type_]["units"], base, latest, policy)
    cohort["extras"] = enrich(
        domain, rows, data, ds["types"], type_, periods, base, latest, policy,
        monthly_facts=monthly_facts,
    )
    cohort["period_grain"] = grain_norm
    cohort["periods"] = periods
    if domain == "timeliness":
        cohort["requested_base"] = requested_base
        cohort["requested_latest"] = requested_latest
        cohort["effective_base"] = base
        cohort["effective_latest"] = latest
        if (requested_base, requested_latest) != (base, latest):
            cohort["window_clamped"] = True
    rng = scope_range(member)
    if rng:
        rows = [r for r in rows if r["range"] == rng]
    return ds, policy, rows, cohort, rng


def default_periods(ds):
    """Portal default Base→Latest (~6 months when periods are monthly)."""
    periods = ds["periods"]
    return default_grain_window(periods)


def _default_window_or(periods, fallback_base=None, fallback_latest=None, grain=None):
    """Prefer a ~6-month default window from `periods`, else provided fallbacks."""
    db, dl = default_grain_window(periods or [], grain)
    return (db or fallback_base), (dl or fallback_latest)


def conviction_is_monthly(periods) -> bool:
    return any(parse_month_period(p) for p in (periods or []))


def aggregate_conviction_data(data: dict, grain: str):
    """Roll every court-type fact map up to the requested grain (monthly → quarterly/…)."""
    grain_norm = normalize_grain(grain)
    periods_out: list = []
    out = {}
    for type_name, entry in (data or {}).items():
        facts = (entry or {}).get("facts") or {}
        units = (entry or {}).get("units") or []
        agg_facts, periods = aggregate_112_facts(facts, grain_norm)
        out[type_name] = {"facts": agg_facts, "units": units}
        if periods:
            periods_out = periods
    return out, periods_out, grain_norm


def conviction_grain_meta(periods):
    """Period-grain block for conviction when the active dataset is monthly."""
    grains = grain_meta_payload(periods)
    return {
        "period_grains": grains,
        "period_grain_options": [{"id": g, "label": GRAIN_LABELS[g]} for g in GRAINS],
        "default_period_grain": "monthly",
    }


def _period_statewide_counts(data: dict, type_: str, period: str):
    entry = (data or {}).get(type_) or {}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    den = num = beyond = 0.0
    for unit, _rng in units:
        row = facts.get((unit, period)) or {}
        den += float(row.get("den") or 0)
        num += float(row.get("num") or 0)
        beyond += float(row.get("beyond") or 0)
    return den, num, beyond


def is_incomplete_rate_period(data: dict, type_: str, period: str) -> bool:
    """True when cases exist but within-time numerator is still unpopulated (export lag)."""
    den, num, _beyond = _period_statewide_counts(data, type_, period)
    return den > 0 and num == 0


def trim_trailing_incomplete_periods(data: dict, type_: str, periods: list) -> list:
    out = list(periods or [])
    while out and is_incomplete_rate_period(data, type_, out[-1]):
        out.pop()
    return out


def default_timeliness_window(data: dict, type_: str, periods: list):
    """Default base/latest for 60-90, skipping trailing months with no within-time filings.

    Prefer Jan 2026 → Jul 2026 when both are complete. Trailing months (e.g. Aug) can show
    registered cases while within-time is still zero — those must not be default Latest.
    """
    g = infer_period_grain(periods or [])
    usable = trim_trailing_incomplete_periods(data, type_, periods)
    window = usable if usable else list(periods or [])
    if not window:
        return None, None
    if g == "monthly":
        pref_latest = PORTAL_TIMELINESS_DEFAULT_LATEST_LABEL
        has_base = PORTAL_DEFAULT_BASE_LABEL in window
        has_latest = pref_latest in window
        if has_base and has_latest:
            bi = window.index(PORTAL_DEFAULT_BASE_LABEL)
            li = window.index(pref_latest)
            if bi <= li:
                return PORTAL_DEFAULT_BASE_LABEL, pref_latest
        if has_latest:
            li = window.index(pref_latest)
            bi = max(0, li - 6)
            return window[bi], pref_latest
        if has_base:
            latest = window[-1]
            if window.index(latest) >= window.index(PORTAL_DEFAULT_BASE_LABEL):
                return PORTAL_DEFAULT_BASE_LABEL, latest
    return default_grain_window(window, g)


def clamp_timeliness_window(data: dict, type_: str, periods: list, base: str, latest: str):
    """Snap base/latest onto the last complete within-time month when latest is empty."""
    usable = trim_trailing_incomplete_periods(data, type_, periods)
    if not usable:
        return base, latest
    b, l = base, latest
    if l not in usable:
        db, dl = default_grain_window(usable)
        l = dl or usable[-1]
        if b == l or b not in usable:
            b = db or usable[0]
        elif b in periods and l in periods and periods.index(b) >= periods.index(l):
            b = db or usable[0]
    return b, l


def apply_timeliness_grain_defaults(grain_block: dict, data: dict, type_: str) -> dict:
    """Rewrite grain default_base/latest so Overview/filters land on populated months."""
    if not grain_block:
        return grain_block
    grains = dict(grain_block.get("period_grains") or {})
    out_grains = {}
    for gid, block in grains.items():
        block = dict(block or {})
        plist = list(block.get("periods") or [])
        db, dl = default_timeliness_window(data, type_, plist)
        if db:
            block["default_base"] = db
        if dl:
            block["default_latest"] = dl
        out_grains[gid] = block
    updated = {**grain_block, "period_grains": out_grains}
    monthly = out_grains.get("monthly") or {}
    if monthly.get("default_base"):
        updated["default_base"] = monthly["default_base"]
    if monthly.get("default_latest"):
        updated["default_latest"] = monthly["default_latest"]
    return updated


def apply_timeliness_usable_periods(data: dict, type_: str, periods: list, grain_block: dict | None = None):
    """Drop trailing incomplete months (e.g. Aug with den>0, within-time=0) from picker lists.

    Keeps Score Sheet / Executive / Detailed dropdowns aligned with /meta so users cannot
    select a month that clamp_timeliness_window would silently rewrite.
    """
    usable = trim_trailing_incomplete_periods(data, type_, periods)
    if not usable:
        return list(periods or []), grain_block
    block_out = grain_block
    if grain_block:
        block_out = dict(grain_block)
        grains = dict(block_out.get("period_grains") or {})
        for gid, block in list(grains.items()):
            block = dict(block or {})
            trimmed = trim_trailing_incomplete_periods(data, type_, list(block.get("periods") or []))
            if trimmed:
                block["periods"] = trimmed
                if block.get("default_latest") not in trimmed:
                    block["default_latest"] = trimmed[-1]
                if block.get("default_base") not in trimmed:
                    db, _ = default_timeliness_window(data, type_, trimmed)
                    block["default_base"] = db or trimmed[0]
            grains[gid] = block
        block_out["period_grains"] = grains
        monthly = grains.get("monthly") or {}
        if monthly.get("default_base"):
            block_out["default_base"] = monthly["default_base"]
        if monthly.get("default_latest"):
            block_out["default_latest"] = monthly["default_latest"]
    return usable, block_out


# ---------------- Endpoints ----------------
@api_router.get("/")
async def root():
    return {"message": "Police Performance Dashboard API"}


async def conviction_signup_directory() -> dict:
    """Public range/unit pairs from the active conviction dataset."""
    ds = await active_dataset("conviction")
    data = await load_facts(ds)
    pairs = (data.get(ds["types"][0]) or {}).get("units") or []
    seen = set()
    units = []
    for unit, rng in pairs:
        if not unit or not rng or (unit, rng) in seen:
            continue
        seen.add((unit, rng))
        units.append({"unit": unit, "range": rng})
    units.sort(key=lambda item: (item["range"], item["unit"]))
    return {"ranges": sorted({item["range"] for item in units}), "units": units}


@api_router.get("/signup/options")
async def signup_options():
    try:
        return await conviction_signup_directory()
    except HTTPException:
        return {"ranges": [], "units": []}


FORM_IDS = (
    "conviction",
    "chargesheet",
    "cybercrime",
    "antinarcotics",
    "training",
    "deradicalization",
)
FEEDBACK_FORM_ID = "meeting_training_feedback"
SUBMISSION_FORM_IDS = FORM_IDS + (FEEDBACK_FORM_ID,)
EXPECTED_FORM_COUNT = len(FORM_IDS)
_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _current_form_month() -> str:
    now = datetime.now(timezone.utc)
    return f"{now.year:04d}-{now.month:02d}"


def _validate_form_month(month: str) -> str:
    m = (month or "").strip()
    if not _MONTH_RE.match(m):
        raise HTTPException(status_code=400, detail="month must be YYYY-MM")
    return m


def _form_unit_kind(unit: str) -> str:
    key = _norm_unit(unit or "")
    if key.endswith(" CITY") or key.endswith(" (C)") or " (C)" in key:
        return "City"
    if key.endswith(" RURAL") or key.endswith(" (R)") or " (R)" in key:
        return "Rural"
    if key.endswith(" RLY") or "RAILWAY" in key:
        return "Railway"
    return "District"


class FormSubmissionIn(BaseModel):
    form_id: str
    unit: str
    range: str
    month: str
    payload: Optional[dict] = None


def _clean_form_payload(payload: Optional[dict]) -> Optional[dict]:
    if payload is None:
        return None
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="payload must be an object")
    try:
        raw = json.dumps(payload, default=str)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="payload is not serializable")
    if len(raw) > 200_000:
        raise HTTPException(status_code=400, detail="payload is too large")
    return payload


def _assert_form_scope(member: dict, unit: str, rng: Optional[str] = None) -> None:
    locked_unit = assigned_unit(member)
    if locked_unit and unit != locked_unit:
        raise HTTPException(status_code=403, detail="You can only access your assigned unit")
    scoped = scope_range(member)
    if scoped and rng and _normalize_range(rng) != scoped:
        raise HTTPException(status_code=403, detail="Unit is outside your assigned range")


def _record_from_submission(doc: dict) -> dict:
    payload = doc.get("payload") if isinstance(doc.get("payload"), dict) else {}
    rec = {**payload}
    rec["unit"] = doc.get("unit") or rec.get("unit")
    rec["month"] = doc.get("month") or rec.get("month")
    rec["range"] = doc.get("range") or rec.get("range")
    rec["has_payload"] = bool(payload)
    if doc.get("submitted_at"):
        rec["server_submitted_at"] = doc.get("submitted_at")
    return rec


@api_router.get("/forms/submissions")
async def list_form_submissions(
    form_id: str = Query(...),
    unit: Optional[str] = Query(None),
    month: Optional[str] = Query(None),
    member: dict = Depends(form_access),
):
    """Return submitted records. Pass unit for one unit; omit unit to list every scoped submission."""
    form_id = (form_id or "").strip()
    if form_id not in SUBMISSION_FORM_IDS:
        raise HTTPException(status_code=400, detail="Unknown form_id")
    unit = (unit or "").strip() or None
    month = _validate_form_month(month) if (month or "").strip() else None
    if unit:
        _assert_form_scope(member, unit)
    locked_unit = assigned_unit(member)
    query = {"env": ENV, "form_id": form_id}
    if unit:
        query["unit"] = unit
    elif locked_unit:
        query["unit"] = locked_unit
    if month:
        query["month"] = month
    docs = await db.form_submissions.find(query, {"_id": 0}).to_list(5000)
    scoped = scope_range(member)
    records = {}
    for doc in docs:
        rng = doc.get("range") or ""
        if scoped and rng and _normalize_range(rng) != scoped:
            continue
        doc_unit = (doc.get("unit") or "").strip()
        doc_month = doc.get("month")
        if not doc_unit or not doc_month:
            continue
        records[f"{doc_unit}|{doc_month}"] = _record_from_submission(doc)
    return {"form_id": form_id, "unit": unit, "month": month, "records": records}


@api_router.post("/forms/submissions")
async def upsert_form_submission(body: FormSubmissionIn, member: dict = Depends(form_access)):
    form_id = (body.form_id or "").strip()
    if form_id not in SUBMISSION_FORM_IDS:
        raise HTTPException(status_code=400, detail="Unknown form_id")
    unit = (body.unit or "").strip()
    rng = (body.range or "").strip()
    month = _validate_form_month(body.month)
    if not unit or not rng:
        raise HTTPException(status_code=400, detail="unit and range are required")
    _assert_form_scope(member, unit, rng)
    payload = _clean_form_payload(body.payload)
    doc = {
        "env": ENV,
        "form_id": form_id,
        "unit": unit,
        "range": rng,
        "month": month,
        "submitted_by": member.get("user_id"),
        "submitted_at": now_iso(),
    }
    if payload is not None:
        doc["payload"] = payload
    await db.form_submissions.update_one(
        {"env": ENV, "form_id": form_id, "unit": unit, "month": month},
        {"$set": doc, "$setOnInsert": {"id": str(uuid.uuid4())}},
        upsert=True,
    )
    await audit("form_submit", member, {"form_id": form_id, "unit": unit, "range": rng, "month": month})
    return {"ok": True, "form_id": form_id, "unit": unit, "month": month}


@api_router.delete("/forms/submissions")
async def delete_form_submission(
    form_id: str = Query(...),
    unit: str = Query(...),
    month: str = Query(...),
    member: dict = Depends(admin_only),
):
    form_id = (form_id or "").strip()
    if form_id not in SUBMISSION_FORM_IDS:
        raise HTTPException(status_code=400, detail="Unknown form_id")
    unit = (unit or "").strip()
    month = _validate_form_month(month)
    if not unit:
        raise HTTPException(status_code=400, detail="unit is required")
    result = await db.form_submissions.delete_one(
        {"env": ENV, "form_id": form_id, "unit": unit, "month": month},
    )
    await audit("form_delete", member, {"form_id": form_id, "unit": unit, "month": month, "deleted": result.deleted_count})
    return {"ok": True, "deleted": result.deleted_count}


@api_router.get("/forms/compliance")
async def form_compliance(
    month: Optional[str] = Query(None),
    member: dict = Depends(form_access),
):
    month = _validate_form_month(month or _current_form_month())
    try:
        directory = await conviction_signup_directory()
    except HTTPException:
        directory = {"units": []}
    scoped = scope_range(member)
    units = directory.get("units") or []
    if scoped:
        units = [u for u in units if _normalize_range(u.get("range") or "") == scoped]

    submitted_docs = await db.form_submissions.find(
        {"env": ENV, "month": month, "form_id": {"$in": list(FORM_IDS)}},
        {"_id": 0, "form_id": 1, "unit": 1},
    ).to_list(10000)
    by_unit: dict[str, set] = {}
    for doc in submitted_docs:
        u = doc.get("unit")
        fid = doc.get("form_id")
        if not u or fid not in FORM_IDS:
            continue
        by_unit.setdefault(u, set()).add(fid)

    rows = []
    for item in units:
        unit = item.get("unit")
        rng = item.get("range") or ""
        if not unit:
            continue
        submitted = len(by_unit.get(unit) or ())
        missing = EXPECTED_FORM_COUNT - submitted
        if missing <= 0:
            continue
        badge = "No return" if submitted == 0 else f"{missing} of {EXPECTED_FORM_COUNT} missing"
        rows.append({
            "unit": unit,
            "range": rng,
            "unit_kind": _form_unit_kind(unit),
            "submitted": submitted,
            "expected": EXPECTED_FORM_COUNT,
            "missing": missing,
            "badge": badge,
        })
    rows.sort(key=lambda r: (-r["missing"], r["unit"]))
    return {
        "month": month,
        "expected": EXPECTED_FORM_COUNT,
        "form_ids": list(FORM_IDS),
        "defaulters": rows,
        "unit_count": len(units),
        "defaulter_count": len(rows),
    }


@api_router.get("/me")
async def me(member: dict = Depends(current_member)):
    out = {k: member.get(k) for k in (
        "user_id", "email", "name", "role", "range", "username", "org_range", "org_unit", "mobile",
    )}
    if out.get("range"):
        out["range"] = _normalize_range(out["range"])
    if out.get("org_range"):
        out["org_range"] = _normalize_range(out["org_range"])
    tid = tester_id_of(member)
    if tid:
        out["uat_tester_id"] = tid
    return out


class UatCaseResultIn(BaseModel):
    status: str
    notes: str = ""


class UatScreenshotIn(BaseModel):
    dataUrl: str
    name: str = "screenshot.jpg"
    width: Optional[int] = None
    height: Optional[int] = None
    bytes: Optional[int] = None


def _require_uat_tester(member: dict) -> str:
    tid = tester_id_of(member)
    if not tid:
        raise HTTPException(
            status_code=403,
            detail="Only a UAT tester account can save UAT results on their own login.",
        )
    return tid


def _valid_uat_case_id(case_id: str) -> str:
    case_id = (case_id or "").strip()
    if not case_id or len(case_id) > 64:
        raise HTTPException(status_code=400, detail="Invalid case id")
    return case_id


@api_router.get("/uat/testers")
async def uat_testers(member: dict = Depends(viewer)):
    mine = tester_id_of(member)
    return {
        "testers": roster_public(),
        "active_tester_id": mine,
        "is_admin": member.get("role") == "admin",
        "can_mark": bool(mine),
        "can_view_all": bool(mine) or member.get("role") == "admin",
    }


@api_router.get("/uat/results")
async def uat_my_results(member: dict = Depends(viewer)):
    tid = _require_uat_tester(member)
    return {
        "tester_id": tid,
        "cases": await load_tester_cases(db, ENV, tid),
        "screenshot_counts": await list_screenshot_counts(db, ENV, tid),
    }


@api_router.get("/uat/results/all")
async def uat_all_results(member: dict = Depends(viewer)):
    if not (tester_id_of(member) or member.get("role") == "admin"):
        raise HTTPException(status_code=403, detail="UAT testers or admin only")
    return {"testers": roster_public(), "results": await load_all_nested(db, ENV)}


@api_router.put("/uat/results/{case_id}")
async def uat_put_result(case_id: str, body: UatCaseResultIn, member: dict = Depends(viewer)):
    tid = _require_uat_tester(member)
    case_id = _valid_uat_case_id(case_id)
    status = (body.status or "").strip().lower()
    if status not in UAT_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid status")
    notes = (body.notes or "")[:4000]
    ts = now_iso()
    await db.uat_results.update_one(
        {"env": ENV, "tester_id": tid, "case_id": case_id},
        {
            "$set": {
                "env": ENV,
                "tester_id": tid,
                "case_id": case_id,
                "status": status,
                "notes": notes,
                "updated_at": ts,
                "updated_by": member.get("user_id"),
                "updated_email": member.get("email"),
            }
        },
        upsert=True,
    )
    return {"case_id": case_id, "tester_id": tid, "status": status, "notes": notes, "updatedAt": ts}


@api_router.delete("/uat/results")
async def uat_clear_results(
    member: dict = Depends(viewer),
    scope: str = Query("mine"),
):
    scope = (scope or "mine").strip().lower()
    if scope not in ("mine", "all"):
        raise HTTPException(status_code=400, detail="scope must be mine or all")
    tid = tester_id_of(member)
    if scope == "all":
        if member.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Admin only")
        res = await db.uat_results.delete_many({"env": ENV})
        shots = await clear_all_screenshots(db, ENV)
        return {"deleted": res.deleted_count, "screenshots_deleted": shots, "scope": "all"}
    if not tid:
        raise HTTPException(status_code=403, detail="UAT tester login required")
    res = await db.uat_results.delete_many({"env": ENV, "tester_id": tid})
    shots = await clear_tester_screenshots(db, ENV, tid)
    return {
        "deleted": res.deleted_count,
        "screenshots_deleted": shots,
        "scope": "mine",
        "tester_id": tid,
    }


@api_router.get("/uat/evidence/counts")
async def uat_evidence_counts(member: dict = Depends(viewer)):
    tid = _require_uat_tester(member)
    return {"tester_id": tid, "counts": await list_screenshot_counts(db, ENV, tid)}


@api_router.get("/uat/evidence/{case_id}")
async def uat_list_evidence(case_id: str, member: dict = Depends(viewer)):
    tid = _require_uat_tester(member)
    case_id = _valid_uat_case_id(case_id)
    shots = await list_case_screenshots(db, ENV, tid, case_id)
    return {"tester_id": tid, "case_id": case_id, "screenshots": shots}


@api_router.post("/uat/evidence/{case_id}")
async def uat_add_evidence(case_id: str, body: UatScreenshotIn, member: dict = Depends(viewer)):
    tid = _require_uat_tester(member)
    case_id = _valid_uat_case_id(case_id)
    try:
        shot = await add_case_screenshot(
            db,
            env=ENV,
            tester_id=tid,
            case_id=case_id,
            data_url=body.dataUrl,
            name=body.name,
            width=body.width,
            height=body.height,
            bytes_est=body.bytes,
            added_at=now_iso(),
            user_id=member.get("user_id"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"tester_id": tid, "case_id": case_id, "screenshot": shot}


@api_router.delete("/uat/evidence/{case_id}/{shot_id}")
async def uat_delete_evidence_shot(case_id: str, shot_id: str, member: dict = Depends(viewer)):
    tid = _require_uat_tester(member)
    case_id = _valid_uat_case_id(case_id)
    shot_id = (shot_id or "").strip()
    if not shot_id or len(shot_id) > 64:
        raise HTTPException(status_code=400, detail="Invalid screenshot id")
    ok = await delete_case_screenshot(db, ENV, tid, case_id, shot_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Screenshot not found")
    return {"deleted": True, "case_id": case_id, "shot_id": shot_id}


@api_router.delete("/uat/evidence/{case_id}")
async def uat_clear_case_evidence(case_id: str, member: dict = Depends(viewer)):
    tid = _require_uat_tester(member)
    case_id = _valid_uat_case_id(case_id)
    n = await clear_case_screenshots(db, ENV, tid, case_id)
    return {"deleted": n, "case_id": case_id, "tester_id": tid}


@api_router.get("/meta")
async def meta(domain: str, member: dict = Depends(form_access)):
    ds = await active_dataset(domain)
    data = await load_facts(ds)
    rng = scope_range(member)
    first = data[ds["types"][0]]["units"]
    units = [u for u, r in first if not rng or r == rng]
    unit_set = set(units)
    unit_ranges = {u: r for u, r in first if (not rng or r == rng) and u in unit_set}
    ranges = sorted({r for _, r in first if not rng or r == rng})
    b, l = default_periods(ds)
    cats = categories_for(domain)
    if domain in ("emergency112", "training", "antf", "hsp", "cybercrime"):
        ranges = [r for r in ranges if r]
    types_out = list(ds["types"] or [])
    if domain == "training" and ("Firing" in types_out or (data.get("Firing") or {}).get("facts")):
        types_out = ["Training", "Firing", "Combined"]
    payload = {
        "domain": domain, "labels": DOMAINS[domain], "types": types_out, "periods": ds["periods"],
        "units": units, "ranges": ranges, "unit_ranges": unit_ranges, "categories": cats,
        "default_base": b, "default_latest": l, "scope_range": rng,
        "dataset": {k: ds[k] for k in ("id", "filename", "source", "uploaded_at", "uploaded_by", "record_count", "unit_count")},
    }
    if domain in ("emergency112", "conviction", "timeliness") and any(parse_month_period(p) for p in (ds.get("periods") or [])):
        grains = grain_meta_payload(ds["periods"])
        payload["period_grains"] = grains
        payload["period_grain_options"] = [{"id": g, "label": GRAIN_LABELS[g]} for g in GRAINS]
        payload["default_period_grain"] = "monthly"
        monthly = grains.get("monthly") or {}
        if monthly.get("periods"):
            payload["periods"] = monthly["periods"]
            payload["default_base"] = monthly.get("default_base") or b
            payload["default_latest"] = monthly.get("default_latest") or l
        if domain == "timeliness":
            type_meta = ds["types"][-1]
            patched = apply_timeliness_grain_defaults(
                {"period_grains": grains, "default_period_grain": "monthly"},
                data,
                type_meta,
            )
            payload["period_grains"] = patched["period_grains"]
            monthly = (patched.get("period_grains") or {}).get("monthly") or monthly
            if monthly.get("default_base"):
                payload["default_base"] = monthly["default_base"]
            if monthly.get("default_latest"):
                payload["default_latest"] = monthly["default_latest"]
            # Hide trailing incomplete months (den>0, within-time num=0) from the period picker.
            usable, grain_patched = apply_timeliness_usable_periods(
                data,
                type_meta,
                payload.get("periods") or [],
                {"period_grains": payload.get("period_grains") or {}},
            )
            if usable:
                payload["periods"] = usable
            if grain_patched:
                payload["period_grains"] = grain_patched.get("period_grains") or payload.get("period_grains")
                if grain_patched.get("default_base"):
                    payload["default_base"] = grain_patched["default_base"]
                if grain_patched.get("default_latest"):
                    payload["default_latest"] = grain_patched["default_latest"]
    elif domain == "hsp":
        source = hsp_source_kind(ds.get("periods") or [])
        grains = grain_meta_payload_hsp(ds["periods"])
        default_grain = hsp_default_grain(source)
        payload["period_grains"] = grains
        payload["period_grain_options"] = hsp_grain_options(source)
        payload["default_period_grain"] = default_grain
        grain_block = grains.get(default_grain) or {}
        if grain_block.get("periods"):
            payload["periods"] = grain_block["periods"]
            payload["default_base"] = grain_block.get("default_base") or b
            payload["default_latest"] = grain_block.get("default_latest") or l
    elif domain == "cybercrime" and any(parse_month_period(p) for p in (ds.get("periods") or [])):
        # Default period type = Monthly across Cyber Crime tabs.
        cc_meta = cybercrime_grain_meta(ds["periods"])
        payload.update(cc_meta)
        if cc_meta.get("periods"):
            payload["periods"] = cc_meta["periods"]
            payload["default_base"] = cc_meta.get("default_base") or b
            payload["default_latest"] = cc_meta.get("default_latest") or l
    elif domain == "training" and any(parse_month_period(p) for p in (ds.get("periods") or [])):
        keep = ("monthly", "quarterly", "ytd")
        grains_all = grain_meta_payload(ds["periods"])
        grains = {g: grains_all[g] for g in keep if g in grains_all}
        payload["period_grains"] = grains
        payload["period_grain_options"] = [{"id": g, "label": GRAIN_LABELS[g]} for g in keep]
        payload["default_period_grain"] = "monthly"
        monthly = grains.get("monthly") or {}
        if monthly.get("periods"):
            payload["periods"] = monthly["periods"]
            payload["default_base"] = monthly.get("default_base") or b
            payload["default_latest"] = monthly.get("default_latest") or l
        fire_facts = ((data.get("Firing") or {}).get("facts")) or {}
        fire_periods = []
        for _unit, period in fire_facts:
            if period not in fire_periods:
                fire_periods.append(period)
        payload["firing_periods"] = fire_periods or ["YTD 2026"]
        payload["firing_period"] = payload["firing_periods"][0]
        if "Firing" in (ds.get("types") or []) or fire_facts:
            payload["types"] = ["Training", "Firing", "Combined"]
    elif domain == "antf" and any(parse_month_period(p) for p in (ds.get("periods") or [])):
        keep = ("monthly", "quarterly", "ytd")
        grains_all = grain_meta_payload(ds["periods"])
        grains = {g: grains_all[g] for g in keep if g in grains_all}
        payload["period_grains"] = grains
        payload["period_grain_options"] = [{"id": g, "label": GRAIN_LABELS[g]} for g in keep]
        payload["default_period_grain"] = "monthly"
        monthly = grains.get("monthly") or {}
        if monthly.get("periods"):
            payload["periods"] = monthly["periods"]
            payload["default_base"] = monthly.get("default_base") or b
            payload["default_latest"] = monthly.get("default_latest") or l
    return payload


def _filter_set(raw: str) -> set | None:
    """Parse 'All' or comma-separated values into a set. None means no filter (All)."""
    if not raw or raw == "All":
        return None
    parts = [p.strip() for p in str(raw).split(",") if p.strip() and p.strip() != "All"]
    return set(parts) or None


@api_router.get("/dashboard")
async def dashboard(domain: str, type: str, base: str, latest: str, unit: str = "All", range: str = "All",
                    category: str = "All", grain: str = "monthly", member: dict = Depends(viewer)):
    ds, policy, rows, cohort, rng = await compute(domain, type, base, latest, member, grain=grain)
    unit_filter = _filter_set(unit)
    range_raw = _filter_set(range)
    range_filter = {_normalize_range(v) for v in range_raw} if range_raw is not None else None
    for r in rows:
        r["included"] = (
            (unit_filter is None or r["unit"] in unit_filter)
            and (range_filter is None or r["range"] in range_filter)
            and (category == "All" or r["category"] == category)
        )
    included = [r for r in rows if r["included"]]
    weight = policy.get(domain, {}).get("perf_weight", cohort.get("weight", 1.0))
    return {"state": {**totals(domain, rows), **{k: v for k, v in cohort["extras"].items() if k.startswith("state_")}},
            "selection": totals(domain, included), "rows": rows, "prev_window": cohort["extras"]["prev_window"],
            "cohort": cohort, "scope_range": rng, "weight": weight,
            "period_grain": cohort.get("period_grain", "monthly"),
            "periods": cohort.get("periods"),
            "policy_version": policy.get("version"), "dataset_id": ds["id"], "as_of": ds["uploaded_at"]}


@api_router.get("/explain")
async def explain_unit(domain: str, type: str, base: str, latest: str, unit: str, grain: str = "monthly",
                       member: dict = Depends(viewer)):
    ds, policy, rows, cohort, _ = await compute(domain, type, base, latest, member, grain=grain)
    row = next((r for r in rows if r["unit"] == unit), None)
    if not row:
        raise HTTPException(status_code=404, detail="Unit not found")
    if not row["eligible"]:
        return {"row": row, "steps": [], "message": "Unit is not score-eligible: a period has zero cases."}
    return {"row": row, "cohort": cohort, "steps": explain(domain, row, cohort, policy, type, base, latest)}


class ExplainEmailIn(BaseModel):
    domain: str
    type: str
    base: str
    latest: str
    unit: str
    to: str
    grain: str = "monthly"


@api_router.post("/explain/email")
async def email_explain(body: ExplainEmailIn, member: dict = Depends(viewer)):
    to = body.to.strip().lower()
    if not EMAIL_RE.match(to):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    ds, policy, rows, cohort, _ = await compute(
        body.domain, body.type, body.base, body.latest, member, grain=body.grain,
    )
    row = next((r for r in rows if r["unit"] == body.unit), None)
    if not row:
        raise HTTPException(status_code=404, detail="Unit not found")
    if not row.get("eligible"):
        raise HTTPException(status_code=422, detail="Unit is not score-eligible: a period has zero cases.")
    steps = explain(body.domain, row, cohort, policy, body.type, body.base, body.latest)
    subject, html = render_explain_email(
        domain=body.domain, type_=body.type, base=body.base, latest=body.latest,
        unit=body.unit, row=row, steps=steps, sender=member.get("email") or "",
    )
    await send_email(to=to, subject=subject, html=html)
    await audit("explain_emailed", member, {
        "domain": body.domain, "unit": body.unit, "to": to,
        "type": body.type, "base": body.base, "latest": body.latest, "steps": len(steps),
    })
    return {"ok": True, "to": to}


COURT_TYPE_ALIASES = {
    "Both courts": "Both JMFC and Session",
    "both courts": "Both JMFC and Session",
    "Both": "Both JMFC and Session",
}


def resolve_conviction_type(raw: Optional[str], types: list) -> str:
    if not raw:
        return types[-1]
    mapped = COURT_TYPE_ALIASES.get(raw, raw)
    if mapped in types:
        return mapped
    # tolerate Excel short labels
    low = mapped.lower()
    for t in types:
        if t.lower() == low or t.lower().startswith(low):
            return t
    raise HTTPException(status_code=400, detail="Unknown court type")


def resolve_timeliness_type(raw: Optional[str], types: list) -> str:
    if not raw:
        return types[-1]
    if raw in types:
        return raw
    low = raw.lower()
    for t in types:
        if t.lower() == low or t.lower().startswith(low):
            return t
    raise HTTPException(status_code=400, detail="Unknown case deadline")


TRAINING_TYPE_OPTIONS = ("Training", "Firing", "Combined")


def resolve_training_type(raw: Optional[str], types: list) -> str:
    """Overview / dashboard Training Type: Training, Firing, or Combined."""
    available = list(types or [])
    # Combined is synthetic when both source types exist.
    if "Training" in available and "Firing" in available and "Combined" not in available:
        available = available + ["Combined"]
    if not raw:
        if "Training" in available:
            return "Training"
        return available[-1] if available else "Training"
    if raw in TRAINING_TYPE_OPTIONS and (raw in available or raw == "Combined"):
        if raw == "Combined" and ("Training" not in (types or []) or "Firing" not in (types or [])):
            raise HTTPException(status_code=400, detail="Combined requires both Training and Firing data")
        return raw
    low = str(raw).lower()
    for t in TRAINING_TYPE_OPTIONS:
        if t.lower() == low or t.lower().startswith(low):
            return resolve_training_type(t, types)
    raise HTTPException(status_code=400, detail="Unknown training type")


def training_type_options(types: list) -> list:
    opts = []
    for t in TRAINING_TYPE_OPTIONS:
        if t == "Combined":
            if "Training" in (types or []) and "Firing" in (types or []):
                opts.append({"value": t, "label": t})
        elif t in (types or []):
            opts.append({"value": t, "label": t})
    return opts or [{"value": "Training", "label": "Training"}]


@api_router.get("/conviction/executive")
async def conviction_executive_view(
    type: str = Query(None),
    base: str = Query(None),
    latest: str = Query(None),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Executive Dashboard KPIs/charts for Overview → Conviction (filterable)."""
    ds = await active_dataset("conviction")
    default_base, default_latest = default_periods(ds)
    type_ = resolve_conviction_type(type, ds["types"])
    data = await load_facts(ds)
    periods_view = list(ds["periods"])
    grain_norm = "monthly"
    data_view = data
    grain_block = {}
    if conviction_is_monthly(ds.get("periods") or []):
        data_view, periods_view, grain_norm = aggregate_conviction_data(data, grain)
        grain_block = conviction_grain_meta(ds["periods"])
    b, l = _default_window_or(periods_view, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods_view or l not in periods_view:
        raise HTTPException(status_code=400, detail="Unknown period")
    _, _, rows, _, rng = await compute("conviction", type_, b, l, member, grain=grain_norm)
    out = {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods_view,
        "court_options": [{"value": t, "label": t} for t in ds["types"]],
        "executive": conviction_executive(data_view, rows, periods_view, b, l, type_),
    }
    if grain_block:
        out["period_grain"] = grain_norm
        out.update(grain_block)
    return out


@api_router.get("/conviction/detailed")
async def conviction_detailed_view(
    unit: str = Query(None),
    type: str = Query(None),
    base: str = Query(None),
    latest: str = Query(None),
    range: str = Query("All"),
    category: str = Query("All"),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Detailed Dashboard KPIs/charts for Conviction → Overview (monthly grain aware)."""
    ds = await active_dataset("conviction")
    default_base, default_latest = default_periods(ds)
    type_ = resolve_conviction_type(type, ds["types"])
    data = await load_facts(ds)
    periods_view = list(ds["periods"])
    grain_norm = "monthly"
    data_view = data
    grain_block = {}
    if conviction_is_monthly(ds.get("periods") or []):
        data_view, periods_view, grain_norm = aggregate_conviction_data(data, grain)
        grain_block = conviction_grain_meta(ds["periods"])
    b, l = _default_window_or(periods_view, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods_view or l not in periods_view:
        b, l = _default_window_or(periods_view, default_base, default_latest, grain_norm)
    if b not in periods_view or l not in periods_view:
        raise HTTPException(status_code=400, detail="Unknown period")
    policy = await get_policy()
    entry = data_view.get(type_) or {"units": []}
    unit_names = sorted({u for u, _ in entry.get("units") or []})
    if not unit_names:
        raise HTTPException(status_code=404, detail="No units in conviction dataset")
    # unit / range may be All, a single name, or comma-separated multi-select
    unit_param = unit if unit not in (None, "") else "All"
    range_param = range if range not in (None, "") else "All"
    cat_param = category if category not in (None, "") else "All"
    detailed = conviction_detailed(
        data_view, periods_view, policy, unit_param, type_, b, l, range_param, cat_param,
    )
    rng = scope_range(member)
    out = {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods_view,
        "court_options": [{"value": t, "label": t} for t in ds["types"]],
        "detailed": detailed,
    }
    if grain_block:
        out["period_grain"] = grain_norm
        out.update(grain_block)
    return out


@api_router.get("/timeliness/executive")
async def timeliness_executive_view(
    type: str = Query(None),
    base: str = Query(None),
    latest: str = Query(None),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Executive Dashboard KPIs/charts for Overview → 60-90 Charge Sheet."""
    ds = await active_dataset("timeliness")
    default_base, default_latest = default_periods(ds)
    type_ = resolve_timeliness_type(type, ds["types"])
    data = await load_facts(ds)
    periods_view = list(ds["periods"])
    grain_norm = "monthly"
    data_view = data
    grain_block = {}
    if conviction_is_monthly(ds.get("periods") or []):
        data_view, periods_view, grain_norm = aggregate_conviction_data(data, grain)
        grain_block = apply_timeliness_grain_defaults(conviction_grain_meta(ds["periods"]), data_view, type_)
    db, dl = default_timeliness_window(data_view, type_, periods_view)
    b, l = db or None, dl or None
    if not b or not l:
        b, l = _default_window_or(periods_view, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    # Always snap off incomplete trailing months (even when client sends both ends).
    b, l = clamp_timeliness_window(data_view, type_, periods_view, b, l)
    if b not in periods_view or l not in periods_view:
        raise HTTPException(status_code=400, detail="Unknown period")
    _, _, rows, _, rng = await compute("timeliness", type_, b, l, member, grain=grain_norm)
    picker_periods, grain_block = apply_timeliness_usable_periods(
        data_view, type_, periods_view, grain_block or None,
    )
    out = {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": picker_periods,
        "deadline_options": [{"value": t, "label": t} for t in ds["types"]],
        "executive": timeliness_executive(data_view, rows, periods_view, b, l, type_),
    }
    if grain_block:
        out["period_grain"] = grain_norm
        out.update(grain_block)
    return out


@api_router.get("/timeliness/detailed")
async def timeliness_detailed_view(
    unit: str = Query(None),
    type: str = Query(None),
    base: str = Query(None),
    latest: str = Query(None),
    range: str = Query("All"),
    category: str = Query("All"),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Detailed Dashboard KPIs/charts for 60-90 → Overview tab (monthly grain aware)."""
    ds = await active_dataset("timeliness")
    default_base, default_latest = default_periods(ds)
    type_ = resolve_timeliness_type(type, ds["types"])
    data = await load_facts(ds)
    periods_view = list(ds["periods"])
    grain_norm = "monthly"
    data_view = data
    grain_block = {}
    if conviction_is_monthly(ds.get("periods") or []):
        data_view, periods_view, grain_norm = aggregate_conviction_data(data, grain)
        grain_block = apply_timeliness_grain_defaults(conviction_grain_meta(ds["periods"]), data_view, type_)
    db, dl = default_timeliness_window(data_view, type_, periods_view)
    b, l = db or None, dl or None
    if not b or not l:
        b, l = _default_window_or(periods_view, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    b, l = clamp_timeliness_window(data_view, type_, periods_view, b, l)
    if b not in periods_view or l not in periods_view:
        b, l = default_timeliness_window(data_view, type_, periods_view)
        b = b or default_base
        l = l or default_latest
    if b not in periods_view or l not in periods_view:
        raise HTTPException(status_code=400, detail="Unknown period")
    policy = await get_policy()
    entry = data_view.get(type_) or {"units": []}
    unit_names = sorted({u for u, _ in entry.get("units") or []})
    if not unit_names:
        raise HTTPException(status_code=404, detail="No units in timeliness dataset")
    unit_param = unit if unit not in (None, "") else "All"
    range_param = range if range not in (None, "") else "All"
    cat_param = category if category not in (None, "") else "All"
    detailed = timeliness_detailed(
        data_view, periods_view, policy, unit_param, type_, b, l, range_param, cat_param,
    )
    rng = scope_range(member)
    picker_periods, grain_block = apply_timeliness_usable_periods(
        data_view, type_, periods_view, grain_block or None,
    )
    out = {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": picker_periods,
        "deadline_options": [{"value": t, "label": t} for t in ds["types"]],
        "detailed": detailed,
    }
    if grain_block:
        out["period_grain"] = grain_norm
        out.update(grain_block)
    return out


@api_router.get("/emergency112/executive")
async def emergency112_executive_view(
    base: str = Query(None),
    latest: str = Query(None),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Executive Dashboard KPIs/charts for Overview → 112."""
    ds = await active_dataset("emergency112")
    default_base, default_latest = default_periods(ds)
    type_ = ds["types"][-1]
    grain_norm = normalize_grain(grain)
    data = await load_facts(ds)
    entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
    facts112, periods112 = aggregate_112_facts(entry["facts"], grain_norm)
    b, l = _default_window_or(periods112, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods112 or l not in periods112:
        raise HTTPException(status_code=400, detail="Unknown period")
    _, _, rows, _, rng = await compute("emergency112", type_, b, l, member, grain=grain_norm)
    data_view = {type_: {"facts": facts112, "units": entry["units"]}}
    return {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods112,
        "period_grain": grain_norm,
        "period_grains": grain_meta_payload(ds["periods"]),
        "period_grain_options": [{"id": g, "label": GRAIN_LABELS[g]} for g in GRAINS],
        "executive": emergency112_executive(data_view, rows, periods112, b, l, type_),
    }


@api_router.get("/emergency112/detailed")
async def emergency112_detailed_view(
    unit: str = Query(None),
    base: str = Query(None),
    latest: str = Query(None),
    range: str = Query("All"),
    category: str = Query("All"),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Detailed Dashboard KPIs/charts for 112 → Overview tab."""
    ds = await active_dataset("emergency112")
    default_base, default_latest = default_periods(ds)
    type_ = ds["types"][-1]
    grain_norm = normalize_grain(grain)
    data = await load_facts(ds)
    policy = await get_policy()
    entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
    facts112, periods112 = aggregate_112_facts(entry["facts"], grain_norm)
    b, l = _default_window_or(periods112, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods112 or l not in periods112:
        raise HTTPException(status_code=400, detail="Unknown period")
    data_view = {type_: {"facts": facts112, "units": entry["units"]}}
    unit_names = sorted({u for u, _ in entry.get("units") or []})
    if not unit_names:
        raise HTTPException(status_code=404, detail="No units in 112 dataset")
    unit_param = unit if unit not in (None, "") else "All"
    range_param = range if range not in (None, "") else "All"
    cat_param = category if category not in (None, "") else "All"
    detailed = emergency112_detailed(
        data_view, periods112, policy, unit_param, type_, b, l, range_param, cat_param,
    )
    rng = scope_range(member)
    return {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods112,
        "period_grain": grain_norm,
        "period_grains": grain_meta_payload(ds["periods"]),
        "period_grain_options": [{"id": g, "label": GRAIN_LABELS[g]} for g in GRAINS],
        "detailed": detailed,
    }


@api_router.get("/hsp/executive")
async def hsp_executive_view(
    base: str = Query(None),
    latest: str = Query(None),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Executive Dashboard KPIs/charts for Overview → HSP."""
    ds = await active_dataset("hsp")
    default_base, default_latest = default_periods(ds)
    type_ = ds["types"][-1]
    data = await load_facts(ds)
    entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
    source = hsp_source_kind(ds.get("periods") or [])
    facts_hsp, periods_hsp, grain_norm, _src = resolve_hsp_facts(entry["facts"], ds.get("periods") or [], grain)
    data_view = {type_: {"facts": facts_hsp, "units": entry["units"]}}
    b, l = _default_window_or(periods_hsp, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods_hsp or l not in periods_hsp:
        # Client still holding an old grain window — fall back to defaults for this grain
        b, l = _default_window_or(periods_hsp, default_base, default_latest, grain_norm)
    if b not in periods_hsp or l not in periods_hsp:
        raise HTTPException(status_code=400, detail="Unknown period")
    _, _, rows, _, rng = await compute("hsp", type_, b, l, member, grain=grain_norm)
    out = {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods_hsp,
        "period_grain": grain_norm,
        "period_grains": grain_meta_payload_hsp(ds["periods"]),
        "period_grain_options": hsp_grain_options(source),
        "default_period_grain": hsp_default_grain(source),
        "executive": hsp_executive(data_view, rows, periods_hsp, b, l, type_),
    }
    return out


@api_router.get("/hsp/detailed")
async def hsp_detailed_view(
    unit: str = Query(None),
    base: str = Query(None),
    latest: str = Query(None),
    range: str = Query("All"),
    category: str = Query("All"),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Detailed Dashboard KPIs/charts for HSP → Overview tab."""
    ds = await active_dataset("hsp")
    default_base, default_latest = default_periods(ds)
    type_ = ds["types"][-1]
    data = await load_facts(ds)
    policy = await get_policy()
    entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
    source = hsp_source_kind(ds.get("periods") or [])
    facts_hsp, periods_hsp, grain_norm, _src = resolve_hsp_facts(entry["facts"], ds.get("periods") or [], grain)
    data_view = {type_: {"facts": facts_hsp, "units": entry["units"]}}
    b, l = _default_window_or(periods_hsp, default_base, default_latest, grain_norm)
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods_hsp or l not in periods_hsp:
        b, l = _default_window_or(periods_hsp, default_base, default_latest, grain_norm)
    if b not in periods_hsp or l not in periods_hsp:
        raise HTTPException(status_code=400, detail="Unknown period")
    unit_names = sorted({u for u, _ in entry.get("units") or []})
    if not unit_names:
        raise HTTPException(status_code=404, detail="No units in HSP dataset")
    unit_param = unit if unit not in (None, "") else "All"
    range_param = range if range not in (None, "") else "All"
    cat_param = category if category not in (None, "") else "All"
    detailed = hsp_detailed(
        data_view, periods_hsp, policy, unit_param, type_, b, l, range_param, cat_param,
    )
    rng = scope_range(member)
    out = {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods_hsp,
        "period_grain": grain_norm,
        "period_grains": grain_meta_payload_hsp(ds["periods"]),
        "period_grain_options": hsp_grain_options(source),
        "default_period_grain": hsp_default_grain(source),
        "detailed": detailed,
    }
    return out


@api_router.get("/cybercrime/executive")
async def cybercrime_executive_view(
    base: str = Query(None),
    latest: str = Query(None),
    grain: str = Query(None),
    member: dict = Depends(viewer),
):
    """Executive KPIs for Cyber Crime financial fraud."""
    ds = await active_dataset("cybercrime")
    default_base, default_latest = default_periods(ds)
    type_ = ds["types"][-1]
    data = await load_facts(ds)
    entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
    grain_req = grain or cybercrime_default_grain()
    facts_cc, periods_cc, grain_norm = resolve_cybercrime_facts(entry["facts"], ds.get("periods") or [], grain_req)
    data_view = {type_: {"facts": facts_cc, "units": entry["units"]}}
    db, dl = default_cybercrime_window(periods_cc, grain_norm)
    b, l = db or default_base, dl or default_latest
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods_cc or l not in periods_cc:
        b, l = default_cybercrime_window(periods_cc, grain_norm)
        b, l = b or default_base, l or default_latest
    if b not in periods_cc or l not in periods_cc:
        raise HTTPException(status_code=400, detail="Unknown period")
    _, _, rows, _, rng = await compute("cybercrime", type_, b, l, member, grain=grain_norm)
    cc_meta = cybercrime_grain_meta(ds["periods"])
    return {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods_cc,
        "period_grain": grain_norm,
        "period_grains": cc_meta["period_grains"],
        "period_grain_options": cc_meta["period_grain_options"],
        "default_period_grain": cc_meta["default_period_grain"],
        "executive": cybercrime_executive(data_view, rows, periods_cc, b, l, type_),
    }


@api_router.get("/cybercrime/detailed")
async def cybercrime_detailed_view(
    unit: str = Query(None),
    base: str = Query(None),
    latest: str = Query(None),
    range: str = Query("All"),
    category: str = Query("All"),
    grain: str = Query(None),
    member: dict = Depends(viewer),
):
    """Detailed Dashboard KPIs/charts for Cyber Crime → Overview tab."""
    ds = await active_dataset("cybercrime")
    default_base, default_latest = default_periods(ds)
    type_ = ds["types"][-1]
    data = await load_facts(ds)
    policy = await get_policy()
    entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
    grain_req = grain or cybercrime_default_grain()
    facts_cc, periods_cc, grain_norm = resolve_cybercrime_facts(entry["facts"], ds.get("periods") or [], grain_req)
    data_view = {type_: {"facts": facts_cc, "units": entry["units"]}}
    db, dl = default_cybercrime_window(periods_cc, grain_norm)
    b, l = db or default_base, dl or default_latest
    if base:
        b = base
    if latest:
        l = latest
    if b not in periods_cc or l not in periods_cc:
        b, l = default_cybercrime_window(periods_cc, grain_norm)
        b, l = b or default_base, l or default_latest
    if b not in periods_cc or l not in periods_cc:
        raise HTTPException(status_code=400, detail="Unknown period")
    unit_names = sorted({u for u, _ in entry.get("units") or []})
    if not unit_names:
        raise HTTPException(status_code=404, detail="No units in cybercrime dataset")
    unit_param = unit if unit not in (None, "") else "All"
    range_param = range if range not in (None, "") else "All"
    cat_param = category if category not in (None, "") else "All"
    detailed = cybercrime_detailed(
        data_view, periods_cc, policy, unit_param, type_, b, l, range_param, cat_param,
    )
    rng = scope_range(member)
    cc_meta = cybercrime_grain_meta(ds["periods"])
    return {
        "as_of": ds["uploaded_at"],
        "scope_range": rng,
        "types": ds["types"],
        "periods": periods_cc,
        "period_grain": grain_norm,
        "period_grains": cc_meta["period_grains"],
        "period_grain_options": cc_meta["period_grain_options"],
        "default_period_grain": cc_meta["default_period_grain"],
        "detailed": detailed,
    }


def _overview_pick_periods(periods, base, latest, grain=None):
    """Resolve base/latest against a period list; allow base == latest for selected-period mode."""
    periods = list(periods or [])
    if not periods:
        return None, None
    if base and latest and base == latest and base in periods:
        return base, latest
    db, dl = default_grain_window(periods, grain)
    b = base if base in periods else (db or periods[0])
    l = latest if latest in periods else (dl or periods[-1])
    bi, li = periods.index(b), periods.index(l)
    if li < bi:
        if bi + 1 < len(periods):
            l = periods[bi + 1]
        elif bi > 0:
            b = periods[bi - 1]
            l = periods[bi]
        else:
            l = b
    return b, l


async def _overview_domain_periods(domain, ds, type_, grain):
    """Period labels available for a domain under the requested grain."""
    if domain in ("emergency112", "conviction", "timeliness"):
        return list_grain_periods(ds.get("periods") or [], grain)
    if domain == "hsp":
        data = await load_facts(ds)
        entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
        _facts, periods, _g, _src = resolve_hsp_facts(entry["facts"], ds.get("periods") or [], grain)
        return periods
    if domain == "cybercrime":
        data = await load_facts(ds)
        entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
        _facts, periods, _g = resolve_cybercrime_facts(entry["facts"], ds.get("periods") or [], grain)
        return periods
    if domain == "training":
        data = await load_facts(ds)
        if type_ == "Firing":
            entry = data.get("Firing") or {"facts": {}, "units": []}
            return sorted({p for (_, p) in (entry.get("facts") or {})}) or ["YTD 2026"]
        # Training + Combined use refresher month grains.
        entry = data.get("Training") or data.get(type_) or {"facts": {}, "units": []}
        _facts, periods = aggregate_training_facts(entry.get("facts") or {}, grain)
        return periods or list(ds.get("periods") or [])
    if domain == "antf":
        data = await load_facts(ds)
        entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
        if any(parse_month_period(p) for p in (ds.get("periods") or [])):
            _facts, periods = aggregate_antf_facts(entry.get("facts") or {}, grain)
            return periods or list(ds.get("periods") or [])
        return list(ds.get("periods") or [])
    return list(ds.get("periods") or [])


@api_router.get("/antf/detailed")
async def antf_detailed_view(
    unit: str = Query("All"),
    base: str = Query(None),
    latest: str = Query(None),
    range: str = Query("All"),
    category: str = Query("All"),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Overview KPIs and meeting trend for ANTF."""
    ds = await active_dataset("antf")
    data = await load_facts(ds)
    policy = await get_policy()
    type_ = ds["types"][-1] if ds.get("types") else "All"
    entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
    if any(parse_month_period(p) for p in (ds.get("periods") or [])):
        grain_norm = normalize_grain(grain)
        facts, periods = aggregate_antf_facts(entry.get("facts") or {}, grain_norm)
    else:
        grain_norm = "monthly"
        facts = entry.get("facts") or {}
        periods = list(ds.get("periods") or [])
    b, l = _default_window_or(periods, None, None, grain_norm)
    if base and base in periods:
        b = base
    if latest and latest in periods:
        l = latest
    if not periods or b not in periods or l not in periods:
        raise HTTPException(status_code=400, detail="Unknown period")
    data_view = {type_: {"facts": facts, "units": entry.get("units") or []}}
    detailed = antf_detailed(
        data_view, periods, policy, unit or "All", type_, b, l, range or "All", category or "All",
    )
    return {
        "as_of": ds["uploaded_at"],
        "scope_range": scope_range(member),
        "types": ds["types"],
        "periods": periods,
        "period_grain": grain_norm,
        "detailed": detailed,
    }


@api_router.get("/training/detailed")
async def training_detailed_view(
    type: str = Query("Training"),
    unit: str = Query("All"),
    base: str = Query(None),
    latest: str = Query(None),
    range: str = Query("All"),
    category: str = Query("All"),
    grain: str = Query("monthly"),
    member: dict = Depends(viewer),
):
    """Overview KPIs and trend for Training | Firing | Combined."""
    ds = await active_dataset("training")
    data = await load_facts(ds)
    policy = await get_policy()
    allowed = list(ds.get("types") or [])
    if "Firing" in allowed or (data.get("Firing") or {}).get("facts"):
        allowed = ["Training", "Firing", "Combined"]
    type_ = type if type in allowed else (allowed[0] if allowed else "Training")
    fire_facts_raw = ((data.get("Firing") or {}).get("facts")) or {}
    fire_periods = sorted({p for (_, p) in fire_facts_raw}) or ["YTD 2026"]
    fire_period = fire_periods[-1]
    firing = type_ == "Firing"
    combined = type_ == "Combined"
    if firing:
        entry = data.get("Firing") or {"facts": {}, "units": []}
        periods = fire_periods
        grain_norm = "ytd"
        facts = entry.get("facts") or {}
        b = l = periods[-1]
        data_view = {type_: {"facts": facts, "units": entry.get("units") or []}}
        detailed = training_detailed(
            data_view, periods, policy, unit or "All", type_, b, l, range or "All", category or "All",
        )
    elif combined:
        train_entry = data.get("Training") or {"facts": {}, "units": []}
        fire_entry = data.get("Firing") or {"facts": {}, "units": []}
        grain_norm = normalize_grain(grain) if any(parse_month_period(p) for p in (ds.get("periods") or [])) else "monthly"
        if any(parse_month_period(p) for p in (ds.get("periods") or [])):
            train_facts, periods = aggregate_training_facts(train_entry.get("facts") or {}, grain_norm)
        else:
            train_facts = train_entry.get("facts") or {}
            periods = list(ds.get("periods") or [])
            grain_norm = "monthly"
        b, l = _default_window_or(periods, None, None, grain_norm)
        if base and base in periods:
            b = base
        if latest and latest in periods:
            l = latest
        if b not in periods or l not in periods:
            b, l = _default_window_or(periods, None, None, grain_norm)
        if not periods or b not in periods or l not in periods:
            raise HTTPException(status_code=400, detail="Unknown period")
        rows, _cohort = score_training_combined(
            train_facts, train_entry.get("units") or [],
            fire_entry.get("facts") or {}, fire_entry.get("units") or [],
            b, l, fire_period, policy,
        )
        # training_detailed looks up data[type_]; keep key "Training" so Combined
        # still builds the monthly training rate trend (Maharashtra Training Rate).
        data_view = {"Training": {"facts": train_facts, "units": train_entry.get("units") or []}}
        detailed = training_detailed(
            data_view, periods, policy, unit or "All", "Training", b, l, range or "All", category or "All",
        )
        # Overlay combined ranks/scores onto the detailed selection rows when present.
        by_unit = {r["unit"]: r for r in rows}
        for row in (detailed.get("rows") or []):
            src = by_unit.get(row.get("unit"))
            if not src:
                continue
            row["overall_score"] = src.get("overall_score")
            row["rank"] = src.get("rank")
            row["category"] = src.get("category")
            row["training_score"] = src.get("training_score")
            row["firing_score"] = src.get("firing_score")
            row["training_rate"] = src.get("training_rate")
            row["firing_rate"] = src.get("firing_rate")
            row["score_model"] = "combined"
        scored = [r for r in rows if r.get("overall_score") is not None]
        sel_units = set(detailed.get("units_selected") or [])
        sel_ranges = set(detailed.get("ranges_selected") or [])
        focus_scored = scored
        if sel_units or sel_ranges:
            focus_scored = [
                r for r in scored
                if (not sel_units or r.get("unit") in sel_units)
                and (not sel_ranges or r.get("range") in sel_ranges)
            ]

        def _combined_kpi_fields(src):
            tr = [r["training_rate"] for r in src if r.get("training_rate") is not None]
            fr = [r["firing_rate"] for r in src if r.get("firing_rate") is not None]
            ts = [r["training_score"] for r in src if r.get("training_score") is not None]
            fs = [r["firing_score"] for r in src if r.get("firing_score") is not None]
            best = min(src, key=lambda r: r.get("rank") or 10**9) if src else None
            avg_overall = (sum(r["overall_score"] for r in src) / len(src)) if src else None
            return {
                "training_rate": sum(tr) / len(tr) if tr else None,
                "firing_rate": sum(fr) / len(fr) if fr else None,
                "training_score": sum(ts) / len(ts) if ts else None,
                "firing_score": sum(fs) / len(fs) if fs else None,
                "top_unit": best.get("unit") if best else None,
                "top_rank": best.get("rank") if best else None,
                "top_overall_score": best.get("overall_score") if best else None,
                "avg_overall": avg_overall,
                "scored_unit_count": len(src),
            }

        if scored and detailed.get("kpis") is not None:
            kpis = detailed["kpis"]
            state_fields = _combined_kpi_fields(scored)
            focus_fields = _combined_kpi_fields(focus_scored)
            mh = state_fields["avg_overall"]
            kpis["maharashtra_overall_score"] = mh
            kpis["training_rate"] = focus_fields["training_rate"]
            kpis["firing_rate"] = focus_fields["firing_rate"]
            kpis["training_score"] = focus_fields["training_score"]
            kpis["firing_score"] = focus_fields["firing_score"]
            kpis["top_unit"] = focus_fields["top_unit"]
            kpis["top_rank"] = focus_fields["top_rank"]
            kpis["top_overall_score"] = focus_fields["top_overall_score"]
            kpis["selection_overall_score"] = focus_fields["avg_overall"]
            kpis["units_above_state"] = sum(
                1 for r in focus_scored if mh is not None and (r.get("overall_score") or 0) > mh
            )
            kpis["units_above_state_names"] = sorted(
                r["unit"] for r in focus_scored
                if mh is not None and (r.get("overall_score") or 0) > mh
            )
            kpis["scored_unit_count"] = focus_fields["scored_unit_count"]
            if len(sel_units) == 1 and not sel_ranges:
                one = next((r for r in focus_scored if r.get("unit") in sel_units), None)
                kpis["rank"] = one.get("rank") if one else None
                kpis["selection_overall_score"] = one.get("overall_score") if one else focus_fields["avg_overall"]

            state_kpis = dict(detailed.get("state_kpis") or {})
            state_kpis.update({
                "maharashtra_overall_score": mh,
                "selection_overall_score": mh,
                "training_rate": state_fields["training_rate"],
                "firing_rate": state_fields["firing_rate"],
                "training_score": state_fields["training_score"],
                "firing_score": state_fields["firing_score"],
                "top_unit": state_fields["top_unit"],
                "top_rank": state_fields["top_rank"],
                "top_overall_score": state_fields["top_overall_score"],
                "units_above_state": sum(
                    1 for r in scored if mh is not None and (r.get("overall_score") or 0) > mh
                ),
                "units_above_state_names": sorted(
                    r["unit"] for r in scored
                    if mh is not None and (r.get("overall_score") or 0) > mh
                ),
                "scored_unit_count": state_fields["scored_unit_count"],
                "rank": None,
            })
            detailed["state_kpis"] = state_kpis
        detailed["firing"] = False
        detailed["combined"] = True
        detailed["firing_period"] = fire_period
        detailed["training_weight"] = _cohort.get("training_weight", 0.5)
        detailed["firing_weight"] = _cohort.get("firing_weight", 0.5)
    else:
        entry = data.get("Training") or data.get(type_) or {"facts": {}, "units": []}
        grain_norm = normalize_grain(grain) if any(parse_month_period(p) for p in (ds.get("periods") or [])) else "monthly"
        if any(parse_month_period(p) for p in (ds.get("periods") or [])):
            facts, periods = aggregate_training_facts(entry.get("facts") or {}, grain_norm)
        else:
            facts = entry.get("facts") or {}
            periods = list(ds.get("periods") or [])
            grain_norm = "monthly"
        b, l = _default_window_or(periods, None, None, grain_norm)
        if base and base in periods:
            b = base
        if latest and latest in periods:
            l = latest
        if b not in periods or l not in periods:
            b, l = _default_window_or(periods, None, None, grain_norm)
        if not periods or b not in periods or l not in periods:
            raise HTTPException(status_code=400, detail="Unknown period")
        data_view = {type_: {"facts": facts, "units": entry.get("units") or []}}
        detailed = training_detailed(
            data_view, periods, policy, unit or "All", type_, b, l, range or "All", category or "All",
        )
    if not periods or b not in periods or l not in periods:
        raise HTTPException(status_code=400, detail="Unknown period")
    return {
        "as_of": ds["uploaded_at"],
        "scope_range": scope_range(member),
        "types": allowed,
        "periods": periods,
        "period_grain": grain_norm,
        "firing_period": fire_period,
        "detailed": detailed,
    }


@api_router.get("/overview")
async def overview(
    member: dict = Depends(viewer),
    base: Optional[str] = Query(None),
    latest: Optional[str] = Query(None),
    grain: Optional[str] = Query(None),
    conviction_type: Optional[str] = Query(None),
    timeliness_type: Optional[str] = Query(None),
    training_type: Optional[str] = Query(None),
):
    out = {}
    filter_meta = None
    # Prefer monthly so Overview Conviction / 112 / HSP KPIs follow month-level workbooks by default.
    req_grain = normalize_grain(grain) if grain else "monthly"

    for domain in DOMAINS:
        try:
            ds = await active_dataset(domain)
        except HTTPException:
            continue
        type_ = ds["types"][-1]
        if domain == "conviction":
            type_ = resolve_conviction_type(conviction_type, ds["types"])
        elif domain == "timeliness":
            type_ = resolve_timeliness_type(timeliness_type, ds["types"])
        elif domain == "training":
            type_ = resolve_training_type(training_type, ds.get("types") or [])
        grain_for_domain = None
        if domain == "cybercrime":
            # Cyber Crime defaults to Monthly unless the client sends an explicit grain.
            grain_for_domain = normalize_grain(grain) if grain else cybercrime_default_grain()
        elif domain in ("emergency112", "hsp"):
            grain_for_domain = req_grain
        elif domain in ("conviction", "timeliness") and conviction_is_monthly(ds.get("periods") or []):
            grain_for_domain = req_grain
        elif domain == "training" and conviction_is_monthly(ds.get("periods") or []):
            grain_for_domain = req_grain if req_grain in ("monthly", "quarterly", "ytd") else "monthly"
        elif domain == "antf" and conviction_is_monthly(ds.get("periods") or []):
            grain_for_domain = req_grain if req_grain in ("monthly", "quarterly", "ytd") else "monthly"

        try:
            if grain_for_domain:
                periods_view = await _overview_domain_periods(domain, ds, type_, grain_for_domain)
                if domain == "cybercrime":
                    b0, l0 = default_cybercrime_window(periods_view, grain_for_domain)
                else:
                    b0, l0 = default_grain_window(periods_view, grain_for_domain)
                # 60-90 workbook can include a trailing month with registered cases but no
                # within-time filings yet — Overview KPIs must use the last populated month.
                if domain == "timeliness":
                    data_pre = await load_facts(ds)
                    data_view_pre, periods_view, _grain_pre = aggregate_conviction_data(
                        data_pre, grain_for_domain,
                    )
                    b0, l0 = default_timeliness_window(data_view_pre, type_, periods_view)
                    b, l = _overview_pick_periods(periods_view, base or b0, latest or l0, grain_for_domain)
                    b, l = clamp_timeliness_window(data_view_pre, type_, periods_view, b, l)
                else:
                    b, l = _overview_pick_periods(periods_view, base or b0, latest or l0, grain_for_domain)
                _, _, rows, cohort, rng = await compute(
                    domain, type_, b, l, member, grain=grain_for_domain,
                )
                periods_view = cohort.get("periods") or periods_view
            else:
                b0, l0 = default_periods(ds)
                b, l = _overview_pick_periods(ds["periods"], base or b0, latest or l0)
                _, _, rows, cohort, rng = await compute(domain, type_, b, l, member)
                periods_view = ds["periods"]
        except HTTPException:
            continue

        ranges = {}
        for r in rows:
            ranges.setdefault(r["range"], []).append(r)
        range_stats = [{"range": k, **{x: v for x, v in totals(domain, v).items()
                                       if x in ("latest_rate", "base_rate", "improvement", "avg_overall_score", "unit_count")}}
                       for k, v in ranges.items()]
        scored = sorted([r for r in rows if r.get("rank")], key=lambda r: r["rank"])
        n_scored = len(scored)
        # Keep Top and Bottom disjoint: same take on both ends. 1–5 → Top only.
        if n_scored <= 5:
            top_rows, bottom_rows = scored, []
        else:
            take = min(5, n_scored // 2)
            top_rows = scored[:take]
            bottom_rows = scored[-take:][::-1]
        cats = categories_for(domain)
        dist = {c: sum(1 for r in rows if r.get("category") == c) for c in cats}
        units_by_category = {
            c: sorted(r["unit"] for r in rows if r.get("category") == c and r.get("unit"))
            for c in cats
        }
        range_stats = [x for x in range_stats if x["range"] or domain not in ("emergency112", "training", "antf", "hsp", "cybercrime")]
        payload = {"type": type_, "base": b, "latest": l, "totals": totals(domain, rows),
                   "top": top_rows, "bottom": bottom_rows, "distribution": dist,
                   "units_by_category": units_by_category,
                   "ranges": sorted(range_stats, key=lambda x: -(x["avg_overall_score"] or 0)),
                   "as_of": ds["uploaded_at"], "scope_range": rng}
        if domain == "conviction":
            data = await load_facts(ds)
            data_view = data
            if grain_for_domain:
                data_view, periods_view, grain_norm = aggregate_conviction_data(data, grain_for_domain)
                payload["period_grain"] = cohort.get("period_grain") or grain_norm
                payload.update(conviction_grain_meta(ds["periods"]))
                payload["default_period_grain"] = "monthly"
                if filter_meta is None:
                    preferred = "monthly"
                    g_block = (payload.get("period_grains") or {}).get(preferred) or {}
                    if not g_block:
                        g_block = (payload.get("period_grains") or {}).get(grain_for_domain) or {}
                        preferred = grain_for_domain
                    periods_f = g_block.get("periods") or periods_view
                    db, dl = default_grain_window(periods_f, preferred)
                    filter_meta = {
                        "period_grain_options": payload["period_grain_options"],
                        "period_grains": payload["period_grains"],
                        "default_period_grain": preferred,
                        "periods": periods_f,
                        "default_base": g_block.get("default_base") or db,
                        "default_latest": g_block.get("default_latest") or dl,
                    }
            payload["executive"] = conviction_executive(data_view, rows, periods_view, b, l, type_)
            payload["types"] = ds["types"]
            payload["periods"] = periods_view
            payload["court_options"] = [{"value": t, "label": t} for t in ds["types"]]
        elif domain == "timeliness":
            data = await load_facts(ds)
            data_view = data
            if grain_for_domain:
                data_view, periods_view, grain_norm = aggregate_conviction_data(data, grain_for_domain)
                payload["period_grain"] = cohort.get("period_grain") or grain_norm
                grain_block = apply_timeliness_grain_defaults(
                    conviction_grain_meta(ds["periods"]), data_view, type_,
                )
                payload.update(grain_block)
                payload["default_period_grain"] = "monthly"
                if filter_meta is None:
                    preferred = "monthly"
                    g_block = (payload.get("period_grains") or {}).get(preferred) or {}
                    if not g_block:
                        g_block = (payload.get("period_grains") or {}).get(grain_for_domain) or {}
                        preferred = grain_for_domain
                    periods_f = g_block.get("periods") or periods_view
                    db, dl = default_timeliness_window(data_view, type_, periods_f)
                    filter_meta = {
                        "period_grain_options": payload["period_grain_options"],
                        "period_grains": payload["period_grains"],
                        "default_period_grain": preferred,
                        "periods": periods_f,
                        "default_base": g_block.get("default_base") or db,
                        "default_latest": g_block.get("default_latest") or dl,
                    }
            payload["executive"] = timeliness_executive(data_view, rows, periods_view, b, l, type_)
            payload["types"] = ds["types"]
            payload["periods"] = periods_view
            payload["deadline_options"] = [{"value": t, "label": t} for t in ds["types"]]
        elif domain == "emergency112":
            data = await load_facts(ds)
            entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
            # Match HSP: build executive series from grain-aggregated facts so period
            # labels align with periods_view (raw workbook labels can differ).
            grain_norm = cohort.get("period_grain") or grain_for_domain or "monthly"
            facts112, periods112 = aggregate_112_facts(entry["facts"], grain_norm)
            data_view = {type_: {"facts": facts112, "units": entry["units"]}}
            payload["executive"] = emergency112_executive(
                data_view, rows, periods112 or periods_view, b, l, type_,
            )
            payload["types"] = ds["types"]
            payload["periods"] = periods112 or periods_view
            payload["period_grain"] = grain_norm
            payload["period_grains"] = grain_meta_payload(ds["periods"])
            payload["period_grain_options"] = [{"id": g, "label": GRAIN_LABELS[g]} for g in GRAINS]
            payload["default_period_grain"] = grain_for_domain
            if filter_meta is None:
                g_block = (payload["period_grains"] or {}).get(grain_for_domain) or {}
                periods_f = g_block.get("periods") or periods_view
                db, dl = default_grain_window(periods_f, grain_for_domain)
                filter_meta = {
                    "period_grain_options": payload["period_grain_options"],
                    "period_grains": payload["period_grains"],
                    "default_period_grain": grain_for_domain,
                    "periods": periods_f,
                    "default_base": db,
                    "default_latest": dl,
                }
        elif domain == "hsp":
            data = await load_facts(ds)
            entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
            source = hsp_source_kind(ds.get("periods") or [])
            grain_norm = cohort.get("period_grain") or grain_for_domain
            facts_hsp, periods_hsp, grain_norm, _src = resolve_hsp_facts(
                entry["facts"], ds.get("periods") or [], grain_norm,
            )
            data_view = {type_: {"facts": facts_hsp, "units": entry["units"]}}
            payload["executive"] = hsp_executive(data_view, rows, periods_hsp, b, l, type_)
            payload["types"] = ds["types"]
            payload["periods"] = periods_hsp
            payload["period_grain"] = grain_norm
            payload["period_grains"] = grain_meta_payload_hsp(ds["periods"])
            payload["period_grain_options"] = hsp_grain_options(source)
            payload["default_period_grain"] = grain_norm
            if filter_meta is None:
                g_block = (payload["period_grains"] or {}).get(grain_norm) or {}
                periods_f = g_block.get("periods") or periods_hsp
                db, dl = default_grain_window(periods_f, grain_norm)
                filter_meta = {
                    "period_grain_options": payload["period_grain_options"],
                    "period_grains": payload["period_grains"],
                    "default_period_grain": grain_norm,
                    "periods": periods_f,
                    "default_base": db,
                    "default_latest": dl,
                }
        elif domain == "cybercrime":
            data = await load_facts(ds)
            entry = data.get(type_) or data.get("All") or {"facts": {}, "units": []}
            grain_norm = cohort.get("period_grain") or grain_for_domain or cybercrime_default_grain()
            facts_cc, periods_cc, grain_norm = resolve_cybercrime_facts(
                entry["facts"], ds.get("periods") or [], grain_norm,
            )
            data_view = {type_: {"facts": facts_cc, "units": entry["units"]}}
            payload["executive"] = cybercrime_executive(data_view, rows, periods_cc, b, l, type_)
            payload["types"] = ds["types"]
            payload["periods"] = periods_cc
            payload["period_grain"] = grain_norm
            cc_meta = cybercrime_grain_meta(ds["periods"])
            payload["period_grains"] = cc_meta["period_grains"]
            payload["period_grain_options"] = cc_meta["period_grain_options"]
            payload["default_period_grain"] = cc_meta["default_period_grain"]
            if filter_meta is None:
                g_block = (payload["period_grains"] or {}).get(cc_meta["default_period_grain"]) or {}
                periods_f = g_block.get("periods") or periods_cc
                db, dl = default_cybercrime_window(periods_f, cc_meta["default_period_grain"])
                filter_meta = {
                    "period_grain_options": payload["period_grain_options"],
                    "period_grains": payload["period_grains"],
                    "default_period_grain": cc_meta["default_period_grain"],
                    "periods": periods_f,
                    "default_base": g_block.get("default_base") or db,
                    "default_latest": g_block.get("default_latest") or dl,
                }
        elif domain == "training":
            data = await load_facts(ds)
            grain_norm = cohort.get("period_grain") or grain_for_domain or "monthly"
            periods_use = cohort.get("periods") or periods_view
            if type_ == "Combined":
                train_entry = data.get("Training") or {"facts": {}, "units": []}
                facts_tr, periods_tr = aggregate_training_facts(
                    train_entry.get("facts") or {}, grain_norm,
                )
                data_view = {
                    "Training": {"facts": facts_tr, "units": train_entry.get("units") or []},
                    "Firing": data.get("Firing") or {"facts": {}, "units": []},
                    "Combined": {"facts": facts_tr, "units": train_entry.get("units") or []},
                }
                periods_use = periods_tr or periods_use
            elif type_ == "Firing":
                entry = data.get("Firing") or {"facts": {}, "units": []}
                data_view = {"Firing": entry}
                periods_use = cohort.get("periods") or sorted(
                    {p for (_, p) in (entry.get("facts") or {})}
                ) or periods_use
            else:
                entry = data.get(type_) or data.get("Training") or {"facts": {}, "units": []}
                facts_tr, periods_tr = aggregate_training_facts(
                    entry.get("facts") or {}, grain_norm,
                )
                data_view = {type_: {"facts": facts_tr, "units": entry.get("units") or []}}
                periods_use = periods_tr or periods_use
            payload["executive"] = training_executive(
                data_view, rows, periods_use, b, l, type_,
                totals_override=payload.get("totals"),
            )
            payload["types"] = ["Training", "Firing", "Combined"] if (
                "Training" in (ds.get("types") or []) and "Firing" in (ds.get("types") or [])
            ) else list(ds.get("types") or ["Training"])
            payload["training_type_options"] = training_type_options(ds.get("types") or [])
            payload["periods"] = periods_use
            payload["period_grain"] = grain_norm
            payload["period_grains"] = grain_meta_payload(ds.get("periods") or [])
            payload["period_grain_options"] = [{"id": g, "label": GRAIN_LABELS[g]} for g in GRAINS]
            payload["default_period_grain"] = grain_norm
            if filter_meta is None:
                g_block = (payload["period_grains"] or {}).get(grain_norm) or {}
                periods_f = g_block.get("periods") or periods_use
                db, dl = default_grain_window(periods_f, grain_norm)
                filter_meta = {
                    "period_grain_options": payload["period_grain_options"],
                    "period_grains": payload["period_grains"],
                    "default_period_grain": grain_norm,
                    "periods": periods_f,
                    "default_base": g_block.get("default_base") or db,
                    "default_latest": g_block.get("default_latest") or dl,
                }
        out[domain] = payload

    if filter_meta is None:
        for key in ("conviction", "timeliness"):
            if key not in out:
                continue
            periods_f = out[key].get("periods") or []
            if not periods_f:
                continue
            g_fb = "monthly" if conviction_is_monthly(periods_f) else infer_period_grain(periods_f)
            db, dl = out[key].get("base"), out[key].get("latest")
            if not db or not dl:
                db, dl = default_grain_window(periods_f, g_fb)
            filter_meta = {
                "period_grain_options": [{"id": g_fb, "label": GRAIN_LABELS.get(g_fb, g_fb)}],
                "period_grains": {
                    g_fb: {
                        "label": GRAIN_LABELS.get(g_fb, g_fb),
                        "periods": periods_f,
                        "default_base": db,
                        "default_latest": dl,
                    },
                },
                "default_period_grain": g_fb,
                "periods": periods_f,
                "default_base": db,
                "default_latest": dl,
            }
            break

    if filter_meta:
        periods_f = filter_meta.get("periods") or []
        g_id = req_grain
        if filter_meta.get("period_grains", {}).get(g_id):
            block = filter_meta["period_grains"][g_id]
            periods_f = block.get("periods") or periods_f
            filter_meta["default_period_grain"] = g_id
            filter_meta["periods"] = periods_f
            filter_meta["default_base"] = block.get("default_base")
            filter_meta["default_latest"] = block.get("default_latest")
        b_f, l_f = _overview_pick_periods(
            periods_f,
            base or filter_meta.get("default_base"),
            latest or filter_meta.get("default_latest"),
        )
        filter_meta["default_base"], filter_meta["default_latest"] = b_f, l_f
        out["filter"] = filter_meta
    return out


@api_router.get("/combined")
async def combined(member: dict = Depends(viewer)):
    """Combined index aligned with Overview DISHA (Cyber in, ANTF out; omit-null average)."""
    policy = await get_policy()
    parts = {}
    for domain in ("conviction", "timeliness", "emergency112", "hsp", "training", "cybercrime"):
        try:
            ds = await active_dataset(domain)
        except HTTPException:
            continue
        data = await load_facts(ds)
        type_ = ds["types"][-1]
        if domain == "training":
            type_ = resolve_training_type(None, ds.get("types") or [])
        periods = list(ds.get("periods") or [])
        grain = None
        if domain == "cybercrime":
            grain = cybercrime_default_grain()
            periods_view = await _overview_domain_periods(domain, ds, type_, grain)
            b, l = default_cybercrime_window(periods_view, grain)
            periods = periods_view
        elif domain == "timeliness":
            grain = "monthly" if conviction_is_monthly(periods) else None
            if grain:
                data_view, periods_view, _ = aggregate_conviction_data(data, grain)
                b, l = default_timeliness_window(data_view, type_, periods_view)
                b, l = clamp_timeliness_window(data_view, type_, periods_view, b or periods_view[0], l or periods_view[-1])
                periods = periods_view
            else:
                b, l = default_timeliness_window(data, type_, periods)
                b, l = clamp_timeliness_window(data, type_, periods, b or periods[0], l or periods[-1])
        elif domain in ("conviction", "emergency112", "hsp", "training") and (
            domain in ("emergency112", "hsp") or conviction_is_monthly(periods)
        ):
            grain = "monthly"
            periods_view = await _overview_domain_periods(domain, ds, type_, grain)
            b, l = default_grain_window(periods_view, grain)
            periods = periods_view
        else:
            b, l = default_periods(ds)
        if not b or not l or b not in periods or l not in periods:
            # Fall back to dataset window when domain-specific defaults miss.
            b, l = default_periods(ds)
            grain = "monthly"
            periods = list(ds.get("periods") or [])
        if not b or not l:
            continue
        try:
            _ds, _pol, rows, _cohort, _rng = await compute(
                domain, type_, b, l, member, grain=grain or "monthly",
            )
        except HTTPException:
            # Score without grain aggregation when compute rejects the window.
            entry = data.get(type_) or {}
            if not entry.get("facts"):
                continue
            rows, _ = score_units(domain, entry["facts"], entry["units"], b, l, policy)
        parts[domain] = {"rows": rows, "type": type_, "base": b, "latest": l, "grain": grain}
    if "conviction" not in parts:
        return {"error": "combined_requires_conviction", "rows": [], "weight": combined_weights(policy),
                "policy_version": policy.get("version"), "windows": {}}
    empty = []
    rows, w = combine(
        parts["conviction"]["rows"],
        (parts.get("timeliness") or {}).get("rows") or empty,
        (parts.get("emergency112") or {}).get("rows") or empty,
        (parts.get("training") or {}).get("rows") or empty,
        (parts.get("cybercrime") or {}).get("rows") or empty,
        (parts.get("hsp") or {}).get("rows") or empty,
        UNIT_MAP, UNIT_MAP_112, UNIT_MAP_TRAINING, UNIT_MAP_CYBERCRIME, UNIT_MAP_HSP, policy,
    )
    rng = scope_range(member)
    if rng:
        rows = [r for r in rows if r["range"] == rng]
    return {"rows": rows, "weight": w, "policy_version": policy.get("version"),
            "windows": {d: {k: v for k, v in p.items() if k != "rows"} for d, p in parts.items()}}


@api_router.get("/admin/project-zip")
async def project_zip(member: dict = Depends(admin_only)):
    path = ROOT_DIR / "exports" / "police-performance-dashboard.zip"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Project export has not been built yet")
    await audit("export", member, {"format": "zip", "view": "project-source"})
    return FileResponse(path, media_type="application/zip", filename=path.name)


# ---------- Datasets (admin) ----------
@api_router.get("/datasets")
async def list_datasets(member: dict = Depends(admin_only)):
    return await db.datasets.find({"archived": {"$ne": True}}, {"_id": 0}).sort("uploaded_at", -1).to_list(200)


@api_router.post("/datasets/{dataset_id}/archive")
async def archive_dataset(dataset_id: str, member: dict = Depends(admin_only)):
    ds = await db.datasets.find_one({"id": dataset_id}, {"_id": 0})
    if not ds:
        raise HTTPException(status_code=404, detail="Not found")
    if ds.get("active"):
        raise HTTPException(status_code=409, detail="Activate another version before archiving this one")
    await db.datasets.update_one({"id": dataset_id}, {"$set": {"archived": True}})
    await audit("dataset_archived", member, {"dataset_id": dataset_id, "filename": ds["filename"]})
    return {"ok": True}


@api_router.post("/datasets/upload")
async def upload_dataset(file: UploadFile = File(...), member: dict = Depends(admin_only)):
    if not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=400, detail="Upload an .xlsx or .xlsm workbook")
    content = await file.read()
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Workbook larger than 20 MB")
    try:
        parsed = await run_in_threadpool(parse_workbook, content)
    except WorkbookError as e:
        await audit("upload_failed", member, {"filename": file.filename, "error": str(e)})
        raise HTTPException(status_code=422, detail=str(e))
    ds = await store_dataset(parsed, file.filename, "upload", member)
    await audit("upload", member, {"filename": file.filename, "domain": ds["domain"], "dataset_id": ds["id"],
                                   "records": ds["record_count"]})
    return ds


@api_router.post("/datasets/{dataset_id}/activate")
async def activate_dataset(dataset_id: str, member: dict = Depends(admin_only)):
    ds = await db.datasets.find_one({"id": dataset_id}, {"_id": 0})
    if not ds:
        raise HTTPException(status_code=404, detail="Not found")
    await db.datasets.update_many({"domain": ds["domain"]}, {"$set": {"active": False}})
    await db.datasets.update_one({"id": dataset_id}, {"$set": {"active": True, "archived": False}})
    await audit("dataset_activated", member, {"dataset_id": dataset_id, "domain": ds["domain"], "filename": ds["filename"]})
    return {"ok": True}


# ---------- Policy (admin) ----------
class Band(BaseModel):
    op: str = Field(pattern="^(<|<=)$")
    value: float
    marks: float


class DomainPolicy(BaseModel):
    perf_weight: float = Field(ge=0, le=1)
    bands: List[Band]
    default_marks: float


class RankBand(BaseModel):
    max_rank: int = Field(ge=1)
    label: str


class CombinedWeights(BaseModel):
    conviction: float = Field(ge=0, le=1)
    timeliness: float = Field(ge=0, le=1)
    emergency112: float = Field(ge=0, le=1)
    hsp: float = Field(ge=0, le=1)
    training: float = Field(ge=0, le=1)
    cybercrime: float = Field(ge=0, le=1)


class RankingBand(BaseModel):
    min_pct: float
    marks: float


class TrainingPolicy(BaseModel):
    ranking_bands: List[RankingBand]
    default_marks: float = 0
    rank_bands: List[RankBand]
    rank_default: str = "Low Performer"


class AntfPolicy(BaseModel):
    meeting_mark: float = 3
    upload_mark: float = 2
    rank_bands: List[RankBand]
    rank_default: str = "Low Performer"


class HspPolicy(BaseModel):
    perf_weight: float = Field(default=0.7, ge=0, le=1)
    accident_perf_weight: float = Field(default=0.3, ge=0, le=1)
    killed_perf_weight: float = Field(default=0.7, ge=0, le=1)
    accident_imp_weight: float = Field(default=0.2, ge=0, le=1)
    killed_imp_weight: float = Field(default=0.7, ge=0, le=1)
    rank_bands: List[RankBand]
    rank_default: str = "Low Performer"


class CybercrimePolicy(BaseModel):
    perf_weight: float = Field(default=0.7, ge=0, le=1)
    detection_weight: float = Field(default=0.4, ge=0, le=1)
    freeze_weight: float = Field(default=0.4, ge=0, le=1)
    recovery_weight: float = Field(default=0.2, ge=0, le=1)
    min_cases: float = Field(default=10, ge=0)
    rank_bands: List[RankBand]
    rank_default: str = "Low Performer"


class PolicyIn(BaseModel):
    conviction: DomainPolicy
    timeliness: DomainPolicy
    emergency112: DomainPolicy
    hsp: HspPolicy
    cybercrime: Optional[CybercrimePolicy] = None
    training: TrainingPolicy
    antf: AntfPolicy
    rank_bands: List[RankBand]
    rank_default: str
    combined_weight: float = Field(default=0.5, ge=0, le=1)
    combined_weights: Optional[CombinedWeights] = None
    note: str = ""


async def _propose(data: dict, note: str, member: dict, kind: str):
    await db.policy_proposals.update_many({"status": "pending"}, {"$set": {"status": "superseded", "decided_at": now_iso()}})
    prop = {"id": str(uuid.uuid4()), "policy": data, "note": note, "kind": kind, "status": "pending",
            "proposed_by": member.get("email"), "proposed_by_id": member["user_id"], "proposed_at": now_iso(),
            "base_version": (await get_policy()).get("version", 1)}
    await db.policy_proposals.insert_one({**prop})
    await audit("policy_proposed", member, {"proposal_id": prop["id"], "note": note, "kind": kind})
    return prop


@api_router.get("/policy")
async def read_policy(member: dict = Depends(viewer)):
    history = await db.policy_versions.find({}, {"_id": 0}).sort("version", -1).to_list(50)
    proposals = await db.policy_proposals.find({}, {"_id": 0}).sort("proposed_at", -1).to_list(30)
    pending = next((p for p in proposals if p["status"] == "pending"), None)
    return {"policy": await get_policy(), "history": history, "pending": pending, "proposals": proposals}


@api_router.put("/policy")
async def update_policy(body: PolicyIn, member: dict = Depends(admin_only)):
    data = body.model_dump()
    note = data.pop("note")
    for d in ("conviction", "timeliness", "emergency112"):
        if not data[d]["bands"]:
            raise HTTPException(status_code=422, detail=f"{d}: at least one improvement band is required")
        vals = [b["value"] for b in data[d]["bands"]]
        if vals != sorted(vals):
            raise HTTPException(status_code=422, detail=f"{d}: improvement bands must be in ascending order")
    if not data["training"]["ranking_bands"]:
        raise HTTPException(status_code=422, detail="training: at least one ranking band is required")
    if not data["antf"]["rank_bands"]:
        raise HTTPException(status_code=422, detail="antf: at least one rank band is required")
    if not data["hsp"]["rank_bands"]:
        raise HTTPException(status_code=422, detail="hsp: at least one rank band is required")
    # Preserve Scale extras (time/pct weights, score categories) not edited in DomainPolicy form
    cur = await get_policy()
    if not data.get("cybercrime"):
        data["cybercrime"] = cur.get("cybercrime") or DEFAULT_POLICY["cybercrime"]
    elif not data["cybercrime"].get("rank_bands"):
        raise HTTPException(status_code=422, detail="cybercrime: at least one rank band is required")
    for extra in ("time_weight", "pct_weight", "rank_bands", "rank_default", "score_bands", "score_default"):
        if extra in cur.get("emergency112", {}) and extra not in data["emergency112"]:
            data["emergency112"][extra] = cur["emergency112"][extra]
    # Ensure 112 Rank category uses overall-rank clubbing (Conviction/HSP-style).
    if not data["emergency112"].get("rank_bands"):
        data["emergency112"]["rank_bands"] = copy.deepcopy(
            DEFAULT_POLICY["emergency112"]["rank_bands"]
        )
        data["emergency112"]["rank_default"] = DEFAULT_POLICY["emergency112"]["rank_default"]
    if data.get("combined_weights"):
        cw = data["combined_weights"]
        total = sum(cw.values())
        if abs(total - 1.0) > 0.02:
            raise HTTPException(status_code=422, detail="Combined weights must sum to 1")
    else:
        data["combined_weights"] = combined_weights({**cur, "combined_weight": data.get("combined_weight", 0.5)})
    ranks = [b["max_rank"] for b in data["rank_bands"]]
    if not ranks or ranks != sorted(set(ranks)):
        raise HTTPException(status_code=422, detail="Rank bands must be strictly ascending")
    return await _propose(data, note, member, "edit")


@api_router.post("/policy/reset")
async def reset_policy(member: dict = Depends(admin_only)):
    data = {k: v for k, v in copy.deepcopy(DEFAULT_POLICY).items() if k != "version"}
    return await _propose(data, "Reset to workbook defaults", member, "reset")


class DecisionIn(BaseModel):
    reason: str = ""


async def _pending_proposal(pid: str) -> dict:
    prop = await db.policy_proposals.find_one({"id": pid}, {"_id": 0})
    if not prop:
        raise HTTPException(status_code=404, detail="Not found")
    if prop["status"] != "pending":
        raise HTTPException(status_code=409, detail=f"Proposal is already {prop['status']}")
    return prop


@api_router.post("/policy/proposals/{pid}/approve")
async def approve_proposal(pid: str, body: DecisionIn, member: dict = Depends(approver_only)):
    prop = await _pending_proposal(pid)
    if prop["proposed_by_id"] == member["user_id"]:
        raise HTTPException(status_code=403, detail="You cannot approve your own change")
    data = {**prop["policy"], "version": (await get_policy()).get("version", 1) + 1}
    await db.policy.update_one({"key": "current"}, {"$set": {"policy": data}}, upsert=True)
    await db.policy_versions.insert_one({"version": data["version"], "policy": data, "note": prop["note"],
                                         "updated_by": prop["proposed_by"], "approved_by": member.get("email"),
                                         "updated_at": now_iso(), "proposal_id": pid})
    await db.policy_proposals.update_one({"id": pid}, {"$set": {"status": "approved", "decided_by": member.get("email"),
                                                               "decided_at": now_iso(), "reason": body.reason, "version": data["version"]}})
    await audit("policy_approved", member, {"proposal_id": pid, "version": data["version"], "proposed_by": prop["proposed_by"]})
    return data


@api_router.post("/policy/proposals/{pid}/reject")
async def reject_proposal(pid: str, body: DecisionIn, member: dict = Depends(approver_only)):
    await _pending_proposal(pid)
    if not body.reason.strip():
        raise HTTPException(status_code=422, detail="Give a reason for rejecting")
    await db.policy_proposals.update_one({"id": pid}, {"$set": {"status": "rejected", "decided_by": member.get("email"),
                                                               "decided_at": now_iso(), "reason": body.reason}})
    await audit("policy_rejected", member, {"proposal_id": pid, "reason": body.reason})
    return {"ok": True}


@api_router.post("/policy/proposals/{pid}/withdraw")
async def withdraw_proposal(pid: str, member: dict = Depends(admin_only)):
    await _pending_proposal(pid)
    await db.policy_proposals.update_one({"id": pid}, {"$set": {"status": "withdrawn", "decided_by": member.get("email"), "decided_at": now_iso()}})
    await audit("policy_withdrawn", member, {"proposal_id": pid})
    return {"ok": True}


# ---------- Users (admin) ----------
@api_router.get("/users")
async def list_users(member: dict = Depends(admin_only)):
    people = await db.users.find(IN_ENV, {"_id": 0, "password_hash": 0}).to_list(1000)
    ranges = set()
    for d in DOMAINS:
        with suppress(HTTPException):
            ds = await active_dataset(d)
            data = await load_facts(ds)
            ranges |= {r for _, r in data[ds["types"][0]]["units"]}
    directory = {"units": []}
    with suppress(HTTPException):
        directory = await conviction_signup_directory()
    unit_pairs = directory.get("units") or []
    for item in unit_pairs:
        if item.get("range"):
            ranges.add(item["range"])
    return {
        "roles": [r for r in ROLES if RANK[r] <= RANK[member["role"]]],
        "ranges": sorted(ranges),
        "units": unit_pairs,
        "users": [{**p, "role": effective_role(p.get("role"))} for p in people],
    }


class RoleIn(BaseModel):
    role: str
    range: Optional[str] = None


class UserUpdateIn(BaseModel):
    """Admin can update any profile field. Omit password to leave it unchanged."""
    name: Optional[str] = None
    email: Optional[str] = None
    username: Optional[str] = None
    mobile: Optional[str] = None
    role: Optional[str] = None
    range: Optional[str] = None
    org_range: Optional[str] = None
    org_unit: Optional[str] = None
    password: Optional[str] = None


@api_router.patch("/users/{user_id}/role")
async def set_role(user_id: str, body: RoleIn, member: dict = Depends(admin_only)):
    if body.role not in ROLES or RANK[body.role] > RANK[member["role"]]:
        raise HTTPException(status_code=403, detail="Not allowed")
    if body.role == "range_viewer" and not body.range:
        raise HTTPException(status_code=422, detail="Range viewers need a range")
    target = await db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
    if target is None:
        raise HTTPException(status_code=404, detail="Not found")
    if body.role == "unit_editor" and not (target.get("org_unit") and target.get("org_range")):
        raise HTTPException(
            status_code=422,
            detail="Unit editors need org_unit and org_range (seed from nodal Excel or set on the account)",
        )
    if (effective_role(target.get("role")) == "admin" and body.role != "admin"
            and await db.users.count_documents({"role": "admin", **IN_ENV}) <= 1):
        raise HTTPException(status_code=409, detail="Keep at least one admin")
    rng = body.range if body.role == "range_viewer" else None
    await db.users.update_one({"user_id": user_id}, {"$set": {"role": body.role, "range": rng}})
    await audit("role_changed", member, {"target": target.get("email"), "role": body.role, "range": rng})
    return {"user_id": user_id, "role": body.role, "range": rng}


@api_router.patch("/users/{user_id}")
async def update_user(user_id: str, body: UserUpdateIn, member: dict = Depends(admin_only)):
    """Full admin edit of a user profile (identity, org scope, role, optional password)."""
    target = await db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
    if target is None:
        raise HTTPException(status_code=404, detail="Not found")

    updates: dict = {}
    if body.name is not None:
        updates["name"] = (body.name or "").strip() or target.get("email") or "User"

    if body.email is not None:
        email = _validate_email(body.email)
        clash = await db.users.find_one({"email": email, "user_id": {"$ne": user_id}})
        if clash:
            raise HTTPException(status_code=409, detail="Another account already uses this email")
        updates["email"] = email

    if body.username is not None:
        username = (body.username or "").strip().lower()
        if username:
            if not _USERNAME_RE.match(username):
                raise HTTPException(status_code=400, detail="Username must be 3–64 letters, digits, dots, _ or -")
            clash = await db.users.find_one({"username": username, "user_id": {"$ne": user_id}})
            if clash:
                raise HTTPException(status_code=409, detail="Another account already uses this username")
            updates["username"] = username
        else:
            updates["username"] = None

    if body.mobile is not None:
        mobile_raw = (body.mobile or "").strip()
        if mobile_raw:
            mobile = _validate_mobile(mobile_raw)
            clash = await db.users.find_one({"mobile": mobile, "user_id": {"$ne": user_id}})
            if clash:
                raise HTTPException(status_code=409, detail="Another account already uses this mobile number")
            updates["mobile"] = mobile
        else:
            updates["mobile"] = None

    new_role = body.role if body.role is not None else effective_role(target.get("role"))
    if body.role is not None:
        if body.role not in ROLES or RANK[body.role] > RANK[member["role"]]:
            raise HTTPException(status_code=403, detail="Not allowed")
        if (effective_role(target.get("role")) == "admin" and body.role != "admin"
                and await db.users.count_documents({"role": "admin", **IN_ENV}) <= 1):
            raise HTTPException(status_code=409, detail="Keep at least one admin")
        updates["role"] = body.role

    org_range = body.org_range if body.org_range is not None else target.get("org_range")
    org_unit = body.org_unit if body.org_unit is not None else target.get("org_unit")
    if body.org_range is not None:
        updates["org_range"] = (body.org_range or "").strip() or None
        org_range = updates["org_range"]
    if body.org_unit is not None:
        updates["org_unit"] = (body.org_unit or "").strip() or None
        org_unit = updates["org_unit"]

    if org_range and org_unit:
        with suppress(HTTPException):
            directory = await conviction_signup_directory()
            allowed = {(item.get("unit"), item.get("range")) for item in (directory.get("units") or [])}
            if allowed and (org_unit, org_range) not in allowed:
                raise HTTPException(status_code=400, detail="Unit must belong to the selected range")

    if new_role == "unit_editor" and not (org_unit and org_range):
        raise HTTPException(status_code=422, detail="Unit form fillers need both unit and range")

    if new_role == "range_viewer":
        rng = (body.range if body.range is not None else target.get("range") or org_range or "").strip()
        if not rng:
            raise HTTPException(status_code=422, detail="Range viewers need a range")
        updates["range"] = _normalize_range(rng)
    elif body.role is not None or body.range is not None:
        # Non–range-viewer roles do not keep a dashboard range scope.
        updates["range"] = None

    if body.password is not None and str(body.password).strip():
        _validate_password(body.password)
        updates["password_hash"] = hash_password(body.password)

    if not updates:
        return {k: target.get(k) for k in ("user_id", "email", "name", "username", "mobile", "role", "range", "org_range", "org_unit")}

    await db.users.update_one({"user_id": user_id}, {"$set": updates})
    await audit(
        "user_updated",
        member,
        {
            "target": target.get("email"),
            "fields": [k for k in updates if k != "password_hash"] + (["password"] if "password_hash" in updates else []),
        },
    )
    refreshed = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password_hash": 0})
    refreshed["role"] = effective_role(refreshed.get("role"))
    return refreshed


@api_router.post("/users/seed-nodal")
async def seed_nodal_users(
    reset_passwords: bool = Query(False),
    member: dict = Depends(admin_only),
):
    """Create/update unit_editor accounts from New Data/Nodal officers - Unit Wise.xlsx."""
    result = await bootstrap_nodal_users(
        db=db,
        env=ENV,
        now_iso=now_iso,
        hash_password=hash_password,
        verify_password=verify_password,
        backend_root=ROOT_DIR,
        reset_passwords=reset_passwords,
    )
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "Nodal Excel not found")
    await audit(
        "seed_nodal_users",
        member,
        {
            "created": result.get("created"),
            "updated": result.get("updated"),
            "accounts": result.get("accounts"),
            "reset_passwords": reset_passwords,
        },
    )
    return {k: v for k, v in result.items() if k != "user_ids"}


# ---------- Nodal / Asst. Nodal contacts (transfer change requests) ----------
unit_editor_only = require_role("unit_editor")


def _blank_to_none(value: Optional[str]) -> Optional[str]:
    text = (value or "").strip()
    return text or None


def _normalize_contact_fields(raw: dict) -> dict:
    """Validate and normalize nodal + asst contact fields for storage / proposals."""
    out: dict[str, Optional[str]] = {}
    for key in CONTACT_FIELDS:
        value = _blank_to_none(raw.get(key) if isinstance(raw, dict) else None)
        if key.endswith("_email") and value:
            try:
                value = _validate_email(value)
            except HTTPException:
                raise HTTPException(status_code=400, detail=f"Invalid {key.replace('_', ' ')}")
        if key.endswith("_mobile") and value:
            try:
                value = _validate_mobile(value)
            except HTTPException:
                raise HTTPException(status_code=400, detail=f"Invalid {key.replace('_', ' ')}")
        out[key] = value
    if not out.get("nodal_name"):
        raise HTTPException(status_code=422, detail="Nodal officer name is required")
    return out


def _public_contact(doc: Optional[dict]) -> Optional[dict]:
    if not doc:
        return None
    return {
        "id": doc.get("id"),
        "org_range": doc.get("org_range"),
        "org_unit": doc.get("org_unit"),
        **{k: doc.get(k) for k in CONTACT_FIELDS},
        "updated_at": doc.get("updated_at"),
        "source": doc.get("source"),
    }


def _public_change_request(doc: dict) -> dict:
    return {
        "id": doc.get("id"),
        "org_range": doc.get("org_range"),
        "org_unit": doc.get("org_unit"),
        "status": doc.get("status"),
        "note": doc.get("note") or "",
        "current": doc.get("current") or {},
        "proposed": doc.get("proposed") or {},
        "proposed_by": doc.get("proposed_by"),
        "proposed_by_id": doc.get("proposed_by_id"),
        "proposed_at": doc.get("proposed_at"),
        "decided_by": doc.get("decided_by"),
        "decided_at": doc.get("decided_at"),
        "reason": doc.get("reason") or "",
    }


async def _ensure_unit_contact(org_range: str, org_unit: str, member: Optional[dict] = None) -> dict:
    """Return live contact card for a unit, creating a stub from the unit editor if missing."""
    doc = await db.unit_nodal_contacts.find_one(
        {"env": ENV, "org_range": org_range, "org_unit": org_unit},
        {"_id": 0},
    )
    if doc:
        return doc
    seed = {
        "nodal_name": (member or {}).get("name"),
        "nodal_mobile": (member or {}).get("mobile"),
        "nodal_email": (member or {}).get("email"),
        "asst_name": None,
        "asst_mobile": None,
        "asst_email": None,
    }
    contact_id = await upsert_unit_contact(
        db=db,
        env=ENV,
        org_range=org_range,
        org_unit=org_unit,
        contacts=contact_payload_from_account(seed),
        now_iso=now_iso,
        source="auto",
    )
    return await db.unit_nodal_contacts.find_one({"id": contact_id}, {"_id": 0})


async def _apply_approved_contacts(org_range: str, org_unit: str, proposed: dict) -> dict:
    """Write approved contacts to the roster and sync the unit_editor login profile."""
    contact_id = await upsert_unit_contact(
        db=db,
        env=ENV,
        org_range=org_range,
        org_unit=org_unit,
        contacts=proposed,
        now_iso=now_iso,
        source="approved_change",
    )
    editor = await db.users.find_one(
        {"role": "unit_editor", "org_range": org_range, "org_unit": org_unit, **IN_ENV},
        {"_id": 0},
    )
    if editor:
        user_updates: dict = {}
        if proposed.get("nodal_name"):
            user_updates["name"] = proposed["nodal_name"]
        if proposed.get("nodal_email"):
            email = proposed["nodal_email"]
            clash = await db.users.find_one({"email": email, "user_id": {"$ne": editor["user_id"]}})
            if not clash:
                user_updates["email"] = email
        if "nodal_mobile" in proposed:
            mobile = proposed.get("nodal_mobile")
            if mobile:
                clash = await db.users.find_one({"mobile": mobile, "user_id": {"$ne": editor["user_id"]}})
                if not clash:
                    user_updates["mobile"] = mobile
            else:
                user_updates["mobile"] = None
        if user_updates:
            await db.users.update_one({"user_id": editor["user_id"]}, {"$set": user_updates})
    return await db.unit_nodal_contacts.find_one({"id": contact_id}, {"_id": 0})


class NodalContactChangeIn(BaseModel):
    nodal_name: str
    nodal_mobile: Optional[str] = None
    nodal_email: Optional[str] = None
    asst_name: Optional[str] = None
    asst_mobile: Optional[str] = None
    asst_email: Optional[str] = None
    note: str = ""


class NodalDecisionIn(BaseModel):
    reason: str = ""


@api_router.get("/nodal-contacts/mine")
async def my_nodal_contacts(member: dict = Depends(unit_editor_only)):
    """Unit editors see live Nodal / Asst. Nodal details for their locked unit."""
    org_range = (member.get("org_range") or "").strip()
    org_unit = (member.get("org_unit") or "").strip()
    if not org_range or not org_unit:
        raise HTTPException(status_code=422, detail="Your account is missing unit / range scope")
    contact = await _ensure_unit_contact(org_range, org_unit, member)
    pending = await db.nodal_change_requests.find_one(
        {"env": ENV, "org_range": org_range, "org_unit": org_unit, "status": "pending"},
        {"_id": 0},
    )
    history = await db.nodal_change_requests.find(
        {"env": ENV, "org_range": org_range, "org_unit": org_unit},
        {"_id": 0},
    ).sort("proposed_at", -1).to_list(10)
    return {
        "contact": _public_contact(contact),
        "pending": _public_change_request(pending) if pending else None,
        "history": [_public_change_request(h) for h in history],
    }


@api_router.post("/nodal-contacts/change-requests")
async def propose_nodal_contact_change(body: NodalContactChangeIn, member: dict = Depends(unit_editor_only)):
    """Nodal officers request updates after transfer; changes apply only after admin approval."""
    org_range = (member.get("org_range") or "").strip()
    org_unit = (member.get("org_unit") or "").strip()
    if not org_range or not org_unit:
        raise HTTPException(status_code=422, detail="Your account is missing unit / range scope")
    proposed = _normalize_contact_fields(body.model_dump())
    contact = await _ensure_unit_contact(org_range, org_unit, member)
    current = {k: contact.get(k) for k in CONTACT_FIELDS}
    if current == proposed:
        raise HTTPException(status_code=422, detail="No changes from the live details")
    existing = await db.nodal_change_requests.find_one(
        {"env": ENV, "org_range": org_range, "org_unit": org_unit, "status": "pending"},
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail="A change request is already awaiting approval for this unit",
        )
    req = {
        "id": str(uuid.uuid4()),
        "env": ENV,
        "org_range": org_range,
        "org_unit": org_unit,
        "status": "pending",
        "note": (body.note or "").strip(),
        "current": current,
        "proposed": proposed,
        "proposed_by": member.get("email") or member.get("username"),
        "proposed_by_id": member.get("user_id"),
        "proposed_at": now_iso(),
        "decided_by": None,
        "decided_at": None,
        "reason": "",
    }
    await db.nodal_change_requests.insert_one({**req})
    await audit(
        "nodal_change_proposed",
        member,
        {"request_id": req["id"], "org_unit": org_unit, "org_range": org_range},
    )
    return _public_change_request(req)


@api_router.get("/nodal-contacts")
async def list_nodal_contacts(member: dict = Depends(admin_only)):
    """Admin directory of live unit nodal / asst. nodal contacts."""
    rows = await db.unit_nodal_contacts.find({"env": ENV}, {"_id": 0}).sort(
        [("org_range", 1), ("org_unit", 1)]
    ).to_list(500)
    return {"contacts": [_public_contact(r) for r in rows]}


@api_router.get("/nodal-contacts/change-requests")
async def list_nodal_change_requests(
    status: str = Query("pending"),
    member: dict = Depends(admin_only),
):
    """Admin queue of nodal contact change requests."""
    query: dict = {"env": ENV}
    if status and status.lower() != "all":
        query["status"] = status.lower()
    rows = await db.nodal_change_requests.find(query, {"_id": 0}).sort("proposed_at", -1).to_list(100)
    return {"requests": [_public_change_request(r) for r in rows]}


@api_router.post("/nodal-contacts/change-requests/{request_id}/approve")
async def approve_nodal_change_request(
    request_id: str,
    member: dict = Depends(admin_only),
    body: Optional[NodalDecisionIn] = None,
):
    prop = await db.nodal_change_requests.find_one({"id": request_id, "env": ENV}, {"_id": 0})
    if prop is None:
        raise HTTPException(status_code=404, detail="Request not found")
    if prop.get("status") != "pending":
        raise HTTPException(status_code=409, detail=f"Request is already {prop.get('status')}")
    contact = await _apply_approved_contacts(prop["org_range"], prop["org_unit"], prop.get("proposed") or {})
    await db.nodal_change_requests.update_one(
        {"id": request_id},
        {
            "$set": {
                "status": "approved",
                "decided_by": member.get("email"),
                "decided_at": now_iso(),
                "reason": ((body.reason if body else "") or "").strip(),
            }
        },
    )
    await audit(
        "nodal_change_approved",
        member,
        {
            "request_id": request_id,
            "org_unit": prop.get("org_unit"),
            "org_range": prop.get("org_range"),
            "proposed_by": prop.get("proposed_by"),
        },
    )
    refreshed = await db.nodal_change_requests.find_one({"id": request_id}, {"_id": 0})
    return {"request": _public_change_request(refreshed), "contact": _public_contact(contact)}


@api_router.post("/nodal-contacts/change-requests/{request_id}/reject")
async def reject_nodal_change_request(
    request_id: str,
    body: NodalDecisionIn,
    member: dict = Depends(admin_only),
):
    if not (body.reason or "").strip():
        raise HTTPException(status_code=422, detail="Give a reason for rejecting")
    prop = await db.nodal_change_requests.find_one({"id": request_id, "env": ENV}, {"_id": 0})
    if prop is None:
        raise HTTPException(status_code=404, detail="Request not found")
    if prop.get("status") != "pending":
        raise HTTPException(status_code=409, detail=f"Request is already {prop.get('status')}")
    await db.nodal_change_requests.update_one(
        {"id": request_id},
        {
            "$set": {
                "status": "rejected",
                "decided_by": member.get("email"),
                "decided_at": now_iso(),
                "reason": body.reason.strip(),
            }
        },
    )
    await audit(
        "nodal_change_rejected",
        member,
        {"request_id": request_id, "org_unit": prop.get("org_unit"), "reason": body.reason.strip()},
    )
    refreshed = await db.nodal_change_requests.find_one({"id": request_id}, {"_id": 0})
    return {"request": _public_change_request(refreshed)}


@api_router.post("/nodal-contacts/change-requests/{request_id}/withdraw")
async def withdraw_nodal_change_request(request_id: str, member: dict = Depends(unit_editor_only)):
    prop = await db.nodal_change_requests.find_one({"id": request_id, "env": ENV}, {"_id": 0})
    if prop is None:
        raise HTTPException(status_code=404, detail="Request not found")
    if prop.get("proposed_by_id") != member.get("user_id"):
        raise HTTPException(status_code=403, detail="You can only withdraw your own request")
    if prop.get("status") != "pending":
        raise HTTPException(status_code=409, detail=f"Request is already {prop.get('status')}")
    await db.nodal_change_requests.update_one(
        {"id": request_id},
        {
            "$set": {
                "status": "withdrawn",
                "decided_by": member.get("email") or member.get("username"),
                "decided_at": now_iso(),
            }
        },
    )
    await audit("nodal_change_withdrawn", member, {"request_id": request_id})
    refreshed = await db.nodal_change_requests.find_one({"id": request_id}, {"_id": 0})
    return {"request": _public_change_request(refreshed)}


# ---------- Audit ----------
class ExportIn(BaseModel):
    format: str = Field(pattern="^(csv|xlsx|pdf)$")
    view: str
    context: dict = {}
    rows: int = 0


@api_router.post("/audit/export")
async def log_export(body: ExportIn, member: dict = Depends(viewer)):
    await audit("export", member, body.model_dump())
    return {"ok": True}


@api_router.get("/audit")
async def list_audit(action: str = "All", limit: int = Query(200, ge=1, le=1000), member: dict = Depends(admin_only)):
    q = {} if action == "All" else {"action": action}
    return await db.audit.find(q, {"_id": 0}).sort("ts", -1).limit(limit).to_list(limit)


# ---------- API data sources (admin) ----------
SOURCE_SECRET_KEYS = ("auth_value", "oauth_client_secret")


class SourceIn(BaseModel):
    name: str = Field(min_length=1)
    url: str = Field(pattern="^https?://")
    domain: str = Field(pattern="^(conviction|timeliness|emergency112|training|antf|hsp|cybercrime)$")
    # none = no auth · static = auth_header/auth_value · client_credentials = OAuth2 token before each sync
    auth_mode: str = Field(default="none", pattern="^(none|static|client_credentials)$")
    auth_header: str = ""
    auth_value: str = ""
    oauth_token_url: str = ""
    oauth_client_id: str = ""
    oauth_client_secret: str = ""
    oauth_scope: str = ""
    schedule: str = Field(default="manual", pattern="^(manual|daily)$")
    enabled: bool = True


def _source_auth_mode(s: dict) -> str:
    mode = (s.get("auth_mode") or "").strip().lower()
    if mode in ("none", "static", "client_credentials"):
        return mode
    # Legacy rows (pre auth_mode): infer from stored fields.
    if (s.get("oauth_token_url") or "").strip() and (s.get("oauth_client_id") or "").strip() and (s.get("oauth_client_secret") or "").strip():
        return "client_credentials"
    if (s.get("auth_header") or "").strip() and (s.get("auth_value") or "").strip():
        return "static"
    return "none"


def _public_source(s):
    out = {k: v for k, v in s.items() if k not in SOURCE_SECRET_KEYS}
    out["auth_mode"] = _source_auth_mode(s)
    out["has_secret"] = bool(s.get("auth_value"))
    out["has_oauth_secret"] = bool(s.get("oauth_client_secret"))
    return out


def _validate_source_auth(body: SourceIn) -> None:
    mode = body.auth_mode
    if mode == "static":
        if not (body.auth_header or "").strip() or not (body.auth_value or "").strip():
            raise HTTPException(status_code=400, detail="Static auth requires auth_header and auth_value")
    elif mode == "client_credentials":
        token_url = (body.oauth_token_url or "").strip()
        if not token_url.startswith(("http://", "https://")):
            raise HTTPException(status_code=400, detail="OAuth token URL must be http(s)")
        if not (body.oauth_client_id or "").strip() or not (body.oauth_client_secret or "").strip():
            raise HTTPException(status_code=400, detail="Client Credentials requires client id and client secret")


@api_router.get("/sources")
async def list_sources(member: dict = Depends(admin_only)):
    return [_public_source(s) for s in await db.api_sources.find({}, {"_id": 0}).to_list(100)]


@api_router.post("/sources")
async def create_source(body: SourceIn, member: dict = Depends(admin_only)):
    _validate_source_auth(body)
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "created_at": now_iso(), "last_status": "never synced"}
    await db.api_sources.insert_one({**doc})
    await audit("source_created", member, {"name": body.name, "domain": body.domain, "auth_mode": body.auth_mode})
    return _public_source(doc)


@api_router.delete("/sources/{source_id}")
async def delete_source(source_id: str, member: dict = Depends(admin_only)):
    if (await db.api_sources.delete_one({"id": source_id})).deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    await audit("source_deleted", member, {"id": source_id})
    return {"ok": True}


def _obtain_client_credentials_token(s: dict) -> str:
    """OAuth 2.0 Client Credentials → Authorization header value (fresh token each call)."""
    token_url = (s.get("oauth_token_url") or "").strip()
    client_id = (s.get("oauth_client_id") or "").strip()
    client_secret = (s.get("oauth_client_secret") or "").strip()
    if not token_url or not client_id or not client_secret:
        raise ValueError("OAuth Client Credentials requires token URL, client id, and client secret")
    data = {
        "grant_type": "client_credentials",
        "client_id": client_id,
        "client_secret": client_secret,
    }
    scope = (s.get("oauth_scope") or "").strip()
    if scope:
        data["scope"] = scope
    r = requests.post(
        token_url,
        data=data,
        headers={"Accept": "application/json", "Content-Type": "application/x-www-form-urlencoded"},
        timeout=20,
    )
    r.raise_for_status()
    try:
        body = r.json()
    except ValueError as exc:
        raise ValueError("OAuth token response is not JSON") from exc
    token = body.get("access_token")
    if not token:
        raise ValueError("OAuth token response missing access_token")
    token_type = str(body.get("token_type") or "Bearer").strip() or "Bearer"
    if token_type.lower() == "bearer":
        token_type = "Bearer"
    return f"{token_type} {token}"


def _fetch_source(s):
    """GET source JSON. For client_credentials, obtains a fresh access token before each call."""
    headers = {"Accept": "application/json"}
    mode = _source_auth_mode(s)
    if mode == "client_credentials":
        headers["Authorization"] = _obtain_client_credentials_token(s)
    elif mode == "static":
        header = (s.get("auth_header") or "").strip()
        value = s.get("auth_value") or ""
        if not header or not value:
            raise ValueError("Static auth requires auth_header and auth_value")
        headers[header] = value
    r = requests.get(s["url"], headers=headers, timeout=20)
    r.raise_for_status()
    return r.json()


def _parse_api_payload(payload, domain):
    recs = payload.get("records") if isinstance(payload, dict) else None
    if not isinstance(recs, list) or not recs:
        raise WorkbookError("Response must be JSON with a non-empty 'records' array")
    facts = []
    for i, x in enumerate(recs):
        try:
            unit = str(x["unit"])
            if domain == "conviction":
                unit = _normalize_conviction_unit(unit)
            elif domain == "cybercrime":
                unit = _normalize_cyber_unit(unit)
            elif domain == "timeliness":
                unit = _normalize_timeliness_unit(unit)
            elif domain == "hsp":
                unit = _normalize_hsp_unit(unit)
            elif domain == "training":
                unit = _normalize_training_unit(unit)
            rng = TRAINING_UNIT_RANGES.get(unit) if domain == "training" else None
            if domain == "training" and not rng:
                continue
            facts.append({"unit": unit, "range": rng or _normalize_range(x.get("range", "")), "type": str(x["type"]),
                          "period": str(x["period"]), "den": float(x["denominator"]), "num": float(x["numerator"]),
                          "beyond": float(x.get("beyond", 0) or 0)})
        except (KeyError, TypeError, ValueError) as e:
            raise WorkbookError(f"Record {i}: missing/invalid field {e}")
    periods = payload.get("periods") or list(dict.fromkeys(f["period"] for f in facts))
    return {"domain": domain, "periods": periods, "types": list(dict.fromkeys(f["type"] for f in facts)),
            "facts": facts, "unit_count": len({f["unit"] for f in facts}), "issues": []}


class ScheduleIn(BaseModel):
    schedule: str = Field(pattern="^(manual|daily)$")


@api_router.patch("/sources/{source_id}")
async def update_source_schedule(source_id: str, body: ScheduleIn, member: dict = Depends(admin_only)):
    if (await db.api_sources.update_one({"id": source_id}, {"$set": {"schedule": body.schedule}})).matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    await audit("source_schedule_changed", member, {"id": source_id, "schedule": body.schedule})
    return {"ok": True}


async def _sandbox_store_raw(run_id: str, payload: dict) -> None:
    recs = payload.get("records") if isinstance(payload, dict) else None
    await sandbox_db.raw_records.insert_one({
        "id": str(uuid.uuid4()),
        "run_id": run_id,
        "periods": payload.get("periods") if isinstance(payload, dict) else None,
        "records": recs if isinstance(recs, list) else [],
        "created_at": now_iso(),
    })


async def _sandbox_store_transformed(run_id: str, facts: list) -> None:
    if not facts:
        return
    await sandbox_db.transformed_facts.insert_many([{**f, "run_id": run_id} for f in facts])


async def _run_source_etl(s: dict, action: str, member: Optional[dict], pipeline) -> dict:
    """Sandbox ingest → transform → validate; sync auto-promotes to live only when valid."""
    try:
        payload = await run_in_threadpool(_fetch_source, s)
    except (requests.RequestException, ValueError) as e:
        status = f"failed: {str(e)[:200]}"
        await db.api_sources.update_one({"id": s["id"]}, {"$set": {"last_status": status, "last_run": now_iso()}})
        await audit(f"source_{action}_failed", member, {"name": s["name"], "error": status})
        raise HTTPException(status_code=502, detail=status)

    run_id = str(uuid.uuid4())
    created = now_iso()
    raw_hash = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    run_doc = {
        "id": run_id,
        "source_id": s["id"],
        "domain": s["domain"],
        "action": action,
        "status": "ingested",
        "created_at": created,
        "updated_at": created,
        "raw_hash": raw_hash,
        "error": None,
        "report": None,
        "live_dataset_id": None,
    }

    if action == "sync":
        await sandbox_db.ingest_runs.insert_one(run_doc)
        try:
            await _sandbox_store_raw(run_id, payload if isinstance(payload, dict) else {})
        except Exception as exc:
            await sandbox_db.ingest_runs.update_one(
                {"id": run_id},
                {"$set": {"status": "failed", "error": f"raw store: {exc}"[:300], "updated_at": now_iso()}},
            )
            raise

    try:
        transformed = pipeline.transform(payload)
    except WorkbookError as e:
        status = f"failed: {str(e)[:200]}"
        if action == "sync":
            await sandbox_db.ingest_runs.update_one(
                {"id": run_id},
                {"$set": {"status": "failed", "error": status, "updated_at": now_iso()}},
            )
        await db.api_sources.update_one({"id": s["id"]}, {"$set": {"last_status": status, "last_run": now_iso()}})
        await audit(f"source_{action}_etl_failed", member, {"name": s["name"], "error": status, "run_id": run_id})
        raise HTTPException(status_code=502, detail=status)

    facts = transformed["facts"]
    report = pipeline.validate(facts, transformed.get("meta"))
    result = {
        "records": report.record_count,
        "units": report.unit_count,
        "periods": transformed.get("periods") or [],
        "etl": report.summary(),
        "run_id": run_id if action == "sync" else None,
        "sandbox": True,
    }

    if action == "test":
        if not report.ok:
            status = f"test failed · {report.short_status()}"
            await db.api_sources.update_one({"id": s["id"]}, {"$set": {"last_status": status, "last_run": now_iso()}})
            await audit("source_test_etl_failed", member, {"name": s["name"], **result})
            raise HTTPException(status_code=502, detail=status)
        update = {
            "last_run": now_iso(),
            "last_status": f"test ok · ETL · {report.record_count} records · {report.unit_count} units",
        }
        await db.api_sources.update_one({"id": s["id"]}, {"$set": update})
        await audit("source_test", member, {"name": s["name"], **result})
        return result

    # sync: persist transformed facts, then promote or hold
    await sandbox_db.ingest_runs.update_one(
        {"id": run_id},
        {"$set": {"status": "transformed", "updated_at": now_iso()}},
    )
    await _sandbox_store_transformed(run_id, facts)
    await sandbox_db.ingest_runs.update_one(
        {"id": run_id},
        {"$set": {"status": "validated" if report.ok else "failed", "report": report.summary(),
                  "error": None if report.ok else report.short_status(), "updated_at": now_iso()}},
    )

    if not report.ok:
        status = f"sync failed · ETL · {report.short_status()}"
        await db.api_sources.update_one({"id": s["id"]}, {"$set": {"last_status": status, "last_run": now_iso()}})
        await audit("source_sync_etl_failed", member, {"name": s["name"], **result})
        raise HTTPException(status_code=502, detail=status)

    digest = hashlib.sha256(json.dumps(facts, sort_keys=True, default=str).encode()).hexdigest()
    update = {"last_run": now_iso()}
    if digest == s.get("last_hash"):
        result["unchanged"] = True
        await sandbox_db.ingest_runs.update_one(
            {"id": run_id},
            {"$set": {"status": "promoted", "error": "unchanged", "updated_at": now_iso()}},
        )
        update["last_status"] = (
            f"sync ok · ETL · {report.record_count} records · no changes"
        )
    else:
        parsed = {
            "domain": transformed["domain"],
            "periods": transformed["periods"],
            "types": transformed["types"],
            "facts": facts,
            "unit_count": transformed["unit_count"],
            "issues": list(report.soft_issues)[:50],
        }
        ds = await store_dataset(parsed, s["name"], f"api:{s['name']}", member)
        result["dataset_id"] = ds["id"]
        update["last_hash"] = digest
        update["last_status"] = (
            f"sync ok · ETL promoted · {report.record_count} records · {report.unit_count} units"
        )
        await sandbox_db.ingest_runs.update_one(
            {"id": run_id},
            {"$set": {"status": "promoted", "live_dataset_id": ds["id"], "updated_at": now_iso()}},
        )

    await db.api_sources.update_one({"id": s["id"]}, {"$set": update})
    await audit("source_sync", member, {"name": s["name"], **result})
    return result


async def _run_source(s: dict, action: str, member: Optional[dict]) -> dict:
    pipeline = get_pipeline(s.get("domain") or "")
    if pipeline is not None:
        return await _run_source_etl(s, action, member, pipeline)

    try:
        payload = await run_in_threadpool(_fetch_source, s)
        parsed = _parse_api_payload(payload, s["domain"])
    except (requests.RequestException, ValueError) as e:
        status = f"failed: {str(e)[:200]}"
        await db.api_sources.update_one({"id": s["id"]}, {"$set": {"last_status": status, "last_run": now_iso()}})
        await audit(f"source_{action}_failed", member, {"name": s["name"], "error": status})
        raise HTTPException(status_code=502, detail=status)
    result = {"records": len(parsed["facts"]), "units": parsed["unit_count"], "periods": parsed["periods"]}
    update = {"last_run": now_iso()}
    if action == "sync":
        digest = hashlib.sha256(json.dumps(parsed["facts"], sort_keys=True).encode()).hexdigest()
        if digest == s.get("last_hash"):
            result["unchanged"] = True
        else:
            ds = await store_dataset(parsed, s["name"], f"api:{s['name']}", member)
            result["dataset_id"] = ds["id"]
            update["last_hash"] = digest
    update["last_status"] = f"{action} ok · {result['records']} records" + (" · no changes" if result.get("unchanged") else "")
    await db.api_sources.update_one({"id": s["id"]}, {"$set": update})
    await audit(f"source_{action}", member, {"name": s["name"], **result})
    return result


@api_router.get("/sources/{source_id}/last-ingest")
async def source_last_ingest(source_id: str, member: dict = Depends(admin_only)):
    s = await db.api_sources.find_one({"id": source_id}, {"_id": 0, "id": 1, "domain": 1, "name": 1})
    if not s:
        raise HTTPException(status_code=404, detail="Not found")
    run = await sandbox_db.ingest_runs.find_one(
        {"source_id": source_id},
        {"_id": 0},
        sort=[("created_at", DESCENDING)],
    )
    return {"source": s, "ingest": run}


@api_router.post("/sources/{source_id}/{action}")
async def run_source(source_id: str, action: str, member: dict = Depends(admin_only)):
    if action not in ("test", "sync"):
        raise HTTPException(status_code=404, detail="Not found")
    s = await db.api_sources.find_one({"id": source_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Not found")
    return await _run_source(s, action, member)


async def sync_daily_sources():
    for s in await db.api_sources.find({"enabled": True, "schedule": "daily"}, {"_id": 0}).to_list(100):
        with suppress(HTTPException):
            await _run_source(s, "sync", None)


# ---------- Trends ----------
UNIT_MAP = {
    "Ahilyanagar": "Ahilyanagar", "Ahmednagar": "Ahilyanagar", "Amravati (C)": "Amravati (C)", "Amravati (R)": "Amravati (R)",
    "Chh. Sambhaji N. (C)": "Chh. Sambhaji N. (C)", "Chh. Sambhaji N. (R)": "Chh. Sambhaji N. (R)",
    "Chh. Sambhaji N. Rly": "Chh. Sambhaji N. Rly", "Mira Bhyander V.V. (C)": "Mira Bhyander V.V. (C)",
    "Mumbai (C)": "Mumbai (C)", "Mumbai Rly": "Mumbai Rly", "Nagpur (C)": "Nagpur (C)", "Nagpur Rly": "Nagpur Rly",
    "Nasik (C)": "Nasik (C)", "Nasik (R)": "Nasik (R)", "Navi Mumbai (C)": "Navi Mumbai (C)", "Pimpri Chinchwad (C)": "Pimpri Chinchwad (C)",
    "Pune (C)": "Pune (C)", "Pune (R)": "Pune (R)", "Pune Rly": "Pune Rly", "Solapur (C)": "Solapur (C)",
    "Solapur (R)": "Solapur (R)", "Thane (C)": "Thane (C)", "Thane (R)": "Thane (R)",
}

# Conviction (or display) unit → Emergency 112 Mastersheet district
UNIT_MAP_112 = {
    "Ahilyanagar": "Ahilyanagar", "Ahmednagar": "Ahilyanagar", "Amravati (C)": "Amravati City", "Amravati (R)": "Amravati Rural",
    "Chh. Sambhaji N. (C)": "Chatrapati Sambhajinagar", "Chh. Sambhaji N. (R)": "Chhatrapati Sambhajinagar Rural",
    "Mira Bhyander V.V. (C)": "MiraBhayander", "Mumbai (C)": "Mumbai City",
    "Nagpur (C)": "Nagpur City", "Nagpur (R)": "Nagpur Rural", "Nagpur Rural": "Nagpur Rural",
    "Nasik (C)": "Nashik City", "Nasik (R)": "Nashik Rural", "Navi Mumbai (C)": "Navi Mumbai",
    "Pimpri Chinchwad (C)": "Pimpri Chinchwad", "Pune (C)": "Pune City", "Pune (R)": "Pune Rural",
    "Solapur (C)": "Solapur City", "Solapur (R)": "Solapur Rural", "Thane (C)": "Thane City", "Thane (R)": "Thane Rural",
    "Osmanabad": "Dharashiv",
}

# Conviction unit → Training display name (after TRAINING_UNIT_ALIASES)
UNIT_MAP_TRAINING = {
    "Ahilyanagar": "Ahilyanagar", "Ahmednagar": "Ahilyanagar", "Amravati (C)": "Amravati (C)", "Amravati (R)": "Amravati (R)",
    "Chh. Sambhaji N. (C)": "Chh. Sambhaji N. (C)", "Chh. Sambhaji N. (R)": "Chh. Sambhaji N. (R)",
    "Mira Bhyander V.V. (C)": "Mira Bhyander V.V. (C)", "Mumbai (C)": "Mumbai (C)",
    "Nagpur (C)": "Nagpur (C)", "Nagpur (R)": "Nagpur (R)",
    "Nasik (C)": "Nasik (C)", "Nasik (R)": "Nasik (R)", "Navi Mumbai (C)": "Navi Mumbai (C)",
    "Pimpri Chinchwad (C)": "Pimpri Chinchwad (C)", "Pune (C)": "Pune (C)", "Pune (R)": "Pune (R)",
    "Solapur (C)": "Solapur (C)", "Solapur (R)": "Solapur (R)",
    "Thane (C)": "Thane (C)", "Thane (R)": "Thane (R)",
    "Osmanabad": "Dharashiv", "Nanded": "Nanded",
}

# Conviction unit → ANTF Meeting Conducted unit
UNIT_MAP_ANTF = {
    "Ahilyanagar": "Ahilyanagar", "Ahmednagar": "Ahilyanagar", "Amravati (C)": "Amravati", "Amravati (R)": "Amravati",
    "Mumbai (C)": "Mumbai City", "Nagpur (C)": "Nagpur", "Nagpur (R)": "Nagpur",
    "Nasik (C)": "Nashik", "Nasik (R)": "Nashik", "Pune (C)": "Pune", "Pune (R)": "Pune",
    "Solapur (C)": "Solapur", "Solapur (R)": "Solapur", "Thane (C)": "Thane", "Thane (R)": "Thane",
    "Aurangabad": "Aurangabad", "Osmanabad": "Osmanabad",
}

# Conviction unit → HSP display name (after HSP_UNIT_ALIASES)
UNIT_MAP_HSP = {
    "Ahilyanagar": "Ahilyanagar", "Ahmednagar": "Ahilyanagar", "Amravati (C)": "Amravati (C)", "Amravati (R)": "Amravati (R)",
    "Chh. Sambhaji N. (C)": "Chh. Sambhaji N. (C)", "Chh. Sambhaji N. (R)": "Chh. Sambhaji N. (R)",
    "Mira Bhyander V.V. (C)": "Mira Bhyander V.V. (C)", "Mumbai (C)": "Mumbai (C)",
    "Nagpur (C)": "Nagpur (C)", "Nagpur (R)": "Nagpur (R)", "Nagpur Rural": "Nagpur (R)",
    "Nasik (C)": "Nasik (C)", "Nasik (R)": "Nasik (R)",
    "Navi Mumbai (C)": "Navi Mumbai (C)", "Pimpri Chinchwad (C)": "Pimpri Chinchwad (C)",
    "Pune (C)": "Pune (C)", "Pune (R)": "Pune (R)",
    "Solapur (C)": "Solapur (C)", "Solapur (R)": "Solapur (R)",
    "Thane (C)": "Thane (C)", "Thane (R)": "Thane (R)",
    "Osmanabad": "Dharashiv", "Beed": "Beed",
}

# Conviction unit → Cyber display name (after CYBER_UNIT_ALIASES).
UNIT_MAP_CYBERCRIME = {
    "Amravati (C)": "Amravati (C)", "Amravati (R)": "Amravati (R)",
    "Chh. Sambhaji N. (C)": "Chh. Sambhaji N. (C)", "Chh. Sambhaji N. (R)": "Chh. Sambhaji N. (R)",
    "Chh. Sambhaji N. Rly": "Chh. Sambhaji N. Rly",
    "Mira Bhyander V.V. (C)": "Mira Bhyander V.V. (C)",
    "Mumbai (C)": "Mumbai (C)", "Mumbai Rly": "Mumbai Rly",
    "Nagpur (C)": "Nagpur (C)", "Nagpur (R)": "Nagpur (R)", "Nagpur Rly": "Nagpur Rly",
    "Nasik (C)": "Nasik (C)", "Nasik (R)": "Nasik (R)",
    "Navi Mumbai (C)": "Navi Mumbai (C)",
    "Pimpri Chinchwad (C)": "Pimpri Chinchwad (C)",
    "Pune (C)": "Pune (C)", "Pune (R)": "Pune (R)", "Pune Rly": "Pune Rly",
    "Solapur (C)": "Solapur (C)", "Solapur (R)": "Solapur (R)",
    "Thane (C)": "Thane (C)", "Thane (R)": "Thane (R)",
    "Ahilyanagar": "Ahilyanagar",
    "Ahmednagar": "Ahilyanagar",
    # Conviction stores Dharashiv; legacy cyber workbooks still label the same unit Osmanabad.
    "Dharashiv": "Dharashiv",
    "Osmanabad": "Dharashiv",
}

# Legacy HSP workbook labels → screenshot display names.
HSP_UNIT_ALIASES = {
    "C.S.Nagarcity": "Chh. Sambhaji N. (C)",
    "C.S.Nagar®": "Chh. Sambhaji N. (R)",
    "C.S.Nagar": "Chh. Sambhaji N. (R)",
    "MB-VV": "Mira Bhyander V.V. (C)",
    "PCPC": "Pimpri Chinchwad (C)",
    "PCMC": "Pimpri Chinchwad (C)",
    "Amaravati ®": "Amravati (R)",
    "Amaravati®": "Amravati (R)",
    "Amravati City": "Amravati (C)",
    "Chh. Sambhaji N. ®": "Chh. Sambhaji N. (R)",
    "Chh. Sambhaji N.®": "Chh. Sambhaji N. (R)",
    "Mumbai city": "Mumbai (C)",
    "Mumbai City": "Mumbai (C)",
    "Nagpur city": "Nagpur (C)",
    "Nagpur City": "Nagpur (C)",
    "Nagpur ®": "Nagpur (R)",
    "Nagpur®": "Nagpur (R)",
    "Nasik city": "Nasik (C)",
    "Nasik City": "Nasik (C)",
    "Nasik ®": "Nasik (R)",
    "Nasik®": "Nasik (R)",
    "Navi Mumbai": "Navi Mumbai (C)",
    "Pune city": "Pune (C)",
    "Pune City": "Pune (C)",
    "Pune ®": "Pune (R)",
    "Pune®": "Pune (R)",
    "Solapur city": "Solapur (C)",
    "Solapur City": "Solapur (C)",
    "Solapur ®": "Solapur (R)",
    "Solapur®": "Solapur (R)",
    "Thane city": "Thane (C)",
    "Thane City": "Thane (C)",
    "Thane ®": "Thane (R)",
    "Thane®": "Thane (R)",
}


def _normalize_hsp_unit(unit: str) -> str:
    cleaned = " ".join(str(unit or "").replace("\n", " ").split()).strip()
    return HSP_UNIT_ALIASES.get(cleaned, cleaned)

_MONTH_ORD = {m: i for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], 1)}


_QUARTER_ORD = {"Apr-Jun": 1, "Jul-Sep": 2, "Oct-Dec": 3, "Jan-Mar": 0}


def _period_key(p: str):
    parts = p.split()
    # Quarter labels: "Apr-Jun 2026"
    if len(parts) == 2 and parts[0] in _QUARTER_ORD and parts[1].isdigit():
        return (int(parts[1]), _QUARTER_ORD[parts[0]])
    if len(parts) == 2 and parts[0] in _MONTH_ORD and parts[1].isdigit():
        return (int(parts[1]), _MONTH_ORD[parts[0]])
    year = int(parts[-1]) if parts and parts[-1].isdigit() else 0
    half = 0 if p.lower().startswith("jan") else 1
    return (year, half)


def _series(entry: dict, unit: Optional[str], periods: list, scope_units: list):
    def rate_for(units, p):
        den = sum(entry["facts"].get((u, p), {}).get("den", 0) for u in units)
        num = sum(entry["facts"].get((u, p), {}).get("num", 0) for u in units)
        return round(100 * num / den, 2) if den else None
    return ({p: rate_for([unit], p) for p in periods} if unit else {}), {p: rate_for(scope_units, p) for p in periods}


def _series_112(entry: dict, unit: Optional[str], periods: list, scope_units: list):
    def pct_for(units, p):
        facts = [entry["facts"].get((u, p)) for u in units]
        facts = [f for f in facts if f]
        if not facts:
            return None
        closed = sum(f.get("num", 0) for f in facts)
        responded = sum(f.get("responded") or f.get("den", 0) for f in facts)
        return round(100 * closed / responded, 2) if responded else None
    return ({p: pct_for([unit], p) for p in periods} if unit else {}), {p: pct_for(scope_units, p) for p in periods}


@api_router.get("/trend")
async def trend(unit: str, conv_type: str, tim_type: str, member: dict = Depends(viewer)):
    rng = scope_range(member)
    out, units_meta = {}, {}
    for domain, type_ in (("conviction", conv_type), ("timeliness", tim_type), ("emergency112", "All"), ("hsp", "All"), ("training", "All"), ("antf", "All")):
        try:
            ds = await active_dataset(domain)
        except HTTPException:
            continue
        data = await load_facts(ds)
        if type_ not in data:
            if domain in ("emergency112", "training", "antf", "hsp"):
                continue
            raise HTTPException(status_code=400, detail=f"Unknown {domain} case type")
        entry = data[type_]
        scope_units = [u for u, r in entry["units"] if not rng or r == rng]
        if domain == "conviction":
            name = unit
            if unit not in scope_units:
                raise HTTPException(status_code=404, detail="Unit not found in your scope")
        elif domain == "timeliness":
            name = UNIT_MAP.get(unit, unit)
        elif domain == "emergency112":
            name = UNIT_MAP_112.get(unit, unit)
        elif domain == "training":
            name = UNIT_MAP_TRAINING.get(unit, unit)
        elif domain == "antf":
            name = UNIT_MAP_ANTF.get(unit, unit)
        else:
            name = UNIT_MAP_HSP.get(unit, unit)
        matched = name if name in scope_units else next((u for u in scope_units if u.lower() == name.lower()), None)
        units_meta[domain] = matched
        if domain == "emergency112":
            out[domain] = (ds["periods"], *_series_112(entry, matched, ds["periods"], scope_units))
        else:
            out[domain] = (ds["periods"], *_series(entry, matched, ds["periods"], scope_units))
    period_set = set()
    for v in out.values():
        period_set |= set(v[0])
    periods = sorted(period_set, key=_period_key)
    points = []
    for p in periods:
        pt = {"period": p}
        for domain in ("conviction", "timeliness", "emergency112", "hsp", "training", "antf"):
            if domain not in out:
                pt[domain] = None
                pt[f"{domain}_benchmark"] = None
                continue
            pt[domain] = out[domain][1].get(p)
            pt[f"{domain}_benchmark"] = out[domain][2].get(p)
        points.append(pt)
    return {"unit": unit, "matched": units_meta, "benchmark_label": f"{rng} average" if rng else "State average", "points": points}


# ---------- Leadership reports ----------
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


async def report_settings() -> dict:
    s = await db.settings.find_one({"key": "report"}, {"_id": 0})
    if not s:
        s = {"key": "report", "enabled": True,
             "recipients": [e.strip() for e in os.environ.get("REPORT_DEFAULT_RECIPIENTS", "").split(",") if e.strip()]}
        await db.settings.update_one({"key": "report"}, {"$setOnInsert": s}, upsert=True)
    return s


def _app_url(request: Request) -> str:
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host", "")).split(",")[0].strip()
    return f"https://{host}"


async def generate_report(trigger: str, member: Optional[dict], app_url: str) -> dict:
    policy = await get_policy()
    sections = []
    for domain in DOMAINS:
        ds = await active_dataset(domain)
        data = await load_facts(ds)
        b, l = default_periods(ds)
        type_ = ds["types"][-1]
        rows, _ = score_units(domain, data[type_]["facts"], data[type_]["units"], b, l, policy)
        sections.append(build_section(domain, type_, b, l, rows, totals(domain, rows)))
    created = datetime.now(timezone.utc)
    settings = await report_settings()
    report = {"id": str(uuid.uuid4()), "created_at": created.isoformat(), "trigger": trigger,
              "title": f"Monthly report - {created.strftime('%B %Y')}", "policy_version": policy.get("version"),
              "sections": sections, "created_by": member.get("email") if member else "schedule", "deliveries": []}
    subject, html = render_email(report, app_url)
    for to in settings["recipients"] if settings.get("enabled", True) else []:
        try:
            await send_email(to=to, subject=subject, html=html)
            report["deliveries"].append({"to": to, "status": "sent"})
        except HTTPException as e:
            report["deliveries"].append({"to": to, "status": "failed", "error": e.detail})
    await db.reports.insert_one({**report})
    await audit("report_generated", member, {"report_id": report["id"], "trigger": trigger, "deliveries": report["deliveries"]})
    return report


class ReportSettingsIn(BaseModel):
    recipients: List[str]
    enabled: bool = True


@api_router.get("/reports")
async def list_reports(member: dict = Depends(statewide)):
    reports = await db.reports.find({}, {"_id": 0, "sections": 0}).sort("created_at", -1).to_list(100)
    settings = await report_settings() if member["role"] == "admin" else None
    return {"reports": reports, "settings": settings}


@api_router.put("/reports/settings")
async def save_report_settings(body: ReportSettingsIn, member: dict = Depends(admin_only)):
    recipients = list(dict.fromkeys(e.strip().lower() for e in body.recipients if e.strip()))
    bad = [e for e in recipients if not EMAIL_RE.match(e)]
    if bad or len(recipients) > 25:
        raise HTTPException(status_code=422, detail=f"Invalid recipients: {', '.join(bad) or 'max 25'}")
    await db.settings.update_one({"key": "report"}, {"$set": {"recipients": recipients, "enabled": body.enabled}}, upsert=True)
    await audit("report_settings_changed", member, {"recipients": recipients, "enabled": body.enabled})
    return {"recipients": recipients, "enabled": body.enabled}


@api_router.post("/reports/send-now")
async def send_report_now(request: Request, member: dict = Depends(admin_only)):
    last = await db.reports.find_one({"trigger": "manual"}, {"_id": 0, "created_at": 1}, sort=[("created_at", -1)])
    if last and (datetime.now(timezone.utc) - datetime.fromisoformat(last["created_at"])).total_seconds() < 60:
        raise HTTPException(status_code=429, detail="Please wait a minute between manual sends")
    report = await generate_report("manual", member, _app_url(request))
    return {k: report[k] for k in ("id", "title", "created_at", "deliveries")}


@api_router.get("/reports/{report_id}/pdf")
async def report_pdf(report_id: str, member: dict = Depends(statewide)):
    report = await db.reports.find_one({"id": report_id}, {"_id": 0})
    if not report:
        raise HTTPException(status_code=404, detail="Not found")
    pdf = await run_in_threadpool(render_pdf, report)
    await audit("export", member, {"format": "pdf", "view": "leadership-report", "report_id": report_id})
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{report["title"].replace(" ", "_")}.pdf"'})


# ---------- Platform cron webhooks ----------
async def _cron_accept(request: Request) -> Optional[str]:
    auth = request.headers.get("authorization", "")
    secret = os.environ["WEBHOOK_CRON_SECRET"]
    if not auth.startswith("Bearer ") or not hmac.compare_digest(auth[7:], secret):
        raise HTTPException(status_code=401, detail="Unauthorized")
    raw = await request.body()
    try:
        body = json.loads(raw) if raw.strip() else {}
    except ValueError:
        body = {}
    run_id = request.headers.get("x-webhook-id") or (body if isinstance(body, dict) else {}).get("run_id") or str(uuid.uuid4())
    try:
        await db.cron_runs.insert_one({"run_id": f"{request.url.path}:{run_id}", "path": request.url.path, "ts": now_iso()})
    except DuplicateKeyError:
        return None
    return run_id


@api_router.post("/cron/daily-sync")
async def cron_daily_sync(request: Request, background: BackgroundTasks):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    run_id = await _cron_accept(request)
    if run_id:
        background.add_task(sync_daily_sources)
    return {"accepted": True, "duplicate": run_id is None}


@api_router.post("/cron/monthly-report")
async def cron_monthly_report(request: Request, background: BackgroundTasks):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    run_id = await _cron_accept(request)
    if run_id:
        background.add_task(generate_report, "schedule", None, _app_url(request))
    return {"accepted": True, "duplicate": run_id is None}


bind_auth(
    db=db,
    env=ENV,
    default_role=DEFAULT_ROLE,
    now_iso=now_iso,
    audit=audit,
    signup_directory=conviction_signup_directory,
)
app.include_router(api_router)
app.include_router(auth_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')


async def seed_datasets():
    seeds = (
        ("conviction", ("conviction_monthly.xlsx", "conviction.xlsm"), "Conviction_Performance_Dashboards_Monthly.xlsx"),
        ("timeliness", ("timeliness_monthly.xlsx", "timeliness.xlsm"), "Dashboard_60_90_Executive_and_Detailed_Monthly.xlsx"),
        ("emergency112", ("emergency112.xlsm",), "Dashboard 112_V2.xlsm"),
        ("hsp", ("hsp.xlsm",), "HSP_Executive_and_Detailed_Dashboards.xlsm"),
        ("cybercrime", ("cybercrime.xlsx",), "Financial Fraud Cyber Data.xlsx"),
        ("training", ("training_consolidated.xlsx", "training.xlsm"), "Training_and_Firing_Consolidated_Dashboards.xlsx"),
        ("antf", ("antf_v9.xlsx", "antf.xlsx"), "ANTF_NCORD_Dashboard_2026_v9.xlsx"),
    )
    for domain, fnames, label in seeds:
        if await db.datasets.count_documents({"domain": domain}):
            continue
        path = next((ROOT_DIR / "seed" / f for f in fnames if (ROOT_DIR / "seed" / f).exists()), None)
        if path is None:
            logger.warning("Seed file missing for %s: tried %s", domain, ", ".join(fnames))
            continue
        parsed = await run_in_threadpool(parse_workbook, path.read_bytes())
        await store_dataset(parsed, label, "historical workbook", None)
        logger.info("Seeded %s dataset (%d records)", domain, len(parsed["facts"]))


async def ensure_training_consolidated_dataset():
    """Promote the consolidated Training + Firing workbook when the active set is legacy-only."""
    path = ROOT_DIR / "seed" / "training_consolidated.xlsx"
    if not path.exists():
        return
    try:
        ds = await active_dataset("training")
    except HTTPException:
        return
    if "Firing" in (ds.get("types") or []):
        return
    parsed = await run_in_threadpool(parse_workbook, path.read_bytes())
    if parsed.get("domain") != "training" or "Firing" not in (parsed.get("types") or []):
        logger.warning("training_consolidated.xlsx did not parse as Training + Firing")
        return
    ds_new = await store_dataset(
        parsed, "Training_and_Firing_Consolidated_Dashboards.xlsx", "consolidated seed upgrade", None,
    )
    logger.info(
        "Upgraded training to consolidated seed (%d periods, %d records)",
        len(ds_new.get("periods") or []), ds_new.get("record_count"),
    )


async def ensure_antf_v9_dataset():
    """Promote ANTF v9 monthly Meeting Conducted when active data is still a YTD snapshot."""
    path = ROOT_DIR / "seed" / "antf_v9.xlsx"
    if not path.exists():
        return
    try:
        ds = await active_dataset("antf")
    except HTTPException:
        return
    if conviction_is_monthly(ds.get("periods") or []):
        return
    parsed = await run_in_threadpool(parse_workbook, path.read_bytes())
    if parsed.get("domain") != "antf" or not conviction_is_monthly(parsed.get("periods") or []):
        logger.warning("antf_v9.xlsx did not parse as monthly ANTF data")
        return
    ds_new = await store_dataset(
        parsed, "ANTF_NCORD_Dashboard_2026_v9.xlsx", "antf v9 seed upgrade", None,
    )
    logger.info(
        "Upgraded antf to v9 monthly seed (%d periods, %d records)",
        len(ds_new.get("periods") or []), ds_new.get("record_count"),
    )


async def ensure_conviction_monthly_dataset():
    """If active conviction data is still half-yearly, promote the monthly seed workbook.

    Period view only appears when periods parse as months (Jan 2024…). Live environments
    that were seeded from the legacy xlsm keep Jul-Dec / Jan-Jun labels until this runs.
    """
    path = ROOT_DIR / "seed" / "conviction_monthly.xlsx"
    if not path.exists():
        return
    try:
        ds = await active_dataset("conviction")
    except HTTPException:
        return
    if conviction_is_monthly(ds.get("periods") or []):
        return
    # Already have a monthly dataset on file? Prefer activating it over re-parsing.
    existing = await db.datasets.find_one(
        {"domain": "conviction", "periods.0": {"$regex": r"^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}$"}},
        {"_id": 0, "id": 1, "filename": 1},
    )
    if existing:
        await db.datasets.update_many({"domain": "conviction"}, {"$set": {"active": False}})
        await db.datasets.update_one({"id": existing["id"]}, {"$set": {"active": True}})
        _cache.pop(existing["id"], None)
        logger.info(
            "Activated existing monthly conviction dataset %s (%s)",
            existing["id"], existing.get("filename"),
        )
        return
    parsed = await run_in_threadpool(parse_workbook, path.read_bytes())
    if parsed.get("domain") != "conviction" or not conviction_is_monthly(parsed.get("periods") or []):
        logger.warning("conviction_monthly.xlsx did not parse as monthly conviction data")
        return
    ds_new = await store_dataset(
        parsed, "Conviction_Performance_Dashboards_Monthly.xlsx", "monthly seed upgrade", None,
    )
    logger.info(
        "Upgraded conviction to monthly seed (%d periods, %d records)",
        len(ds_new.get("periods") or []), ds_new.get("record_count"),
    )


async def ensure_timeliness_monthly_dataset():
    """Promote/refresh 60-90 from the monthly seed when active data is stale or half-yearly."""
    path = ROOT_DIR / "seed" / "timeliness_monthly.xlsx"
    if not path.exists():
        return
    parsed = await run_in_threadpool(parse_workbook, path.read_bytes())
    if parsed.get("domain") != "timeliness" or not conviction_is_monthly(parsed.get("periods") or []):
        logger.warning("timeliness_monthly.xlsx did not parse as monthly 60-90 data")
        return
    seed_periods = list(parsed.get("periods") or [])
    try:
        ds = await active_dataset("timeliness")
    except HTTPException:
        ds = None
    if ds and conviction_is_monthly(ds.get("periods") or []) and list(ds.get("periods") or []) == seed_periods:
        return
    existing = await db.datasets.find_one(
        {
            "domain": "timeliness",
            "periods": seed_periods,
        },
        {"_id": 0, "id": 1, "filename": 1},
    )
    if existing:
        await db.datasets.update_many({"domain": "timeliness"}, {"$set": {"active": False}})
        await db.datasets.update_one({"id": existing["id"]}, {"$set": {"active": True}})
        _cache.pop(existing["id"], None)
        logger.info(
            "Activated existing monthly timeliness dataset %s (%s)",
            existing["id"], existing.get("filename"),
        )
        return
    ds_new = await store_dataset(
        parsed, "Dashboard_60_90_Executive_and_Detailed_Monthly.xlsx", "monthly seed upgrade", None,
    )
    logger.info(
        "Upgraded timeliness to monthly seed (%d periods, %d records)",
        len(ds_new.get("periods") or []), ds_new.get("record_count"),
    )


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    for old, new in RETIRED_ROLES.items():
        await db.users.update_many({"role": old}, {"$set": {"role": new}})
    admin_id = await bootstrap_admin()
    if admin_id:
        logger.info("Bootstrapped admin account %s", admin_id)
    try:
        uat_ids = await bootstrap_uat_testers(
            db=db,
            env=ENV,
            now_iso=now_iso,
            hash_password=hash_password,
            verify_password=verify_password,
        )
        if uat_ids:
            logger.info("Bootstrapped %d UAT tester account(s)", len(uat_ids))
    except Exception as exc:
        logger.error("UAT tester bootstrap failed: %s", exc)
    try:
        nodal = await bootstrap_nodal_users(
            db=db,
            env=ENV,
            now_iso=now_iso,
            hash_password=hash_password,
            verify_password=verify_password,
            backend_root=ROOT_DIR,
            reset_passwords=os.environ.get("NODAL_RESET_PASSWORDS", "").strip().lower() in {"1", "true", "yes"},
        )
        if nodal.get("ok"):
            logger.info(
                "Bootstrapped nodal unit editors: created=%s updated=%s (from %s)",
                nodal.get("created"),
                nodal.get("updated"),
                nodal.get("path"),
            )
        else:
            logger.warning("Nodal user bootstrap skipped: %s", nodal.get("error"))
    except Exception as exc:
        logger.error("Nodal user bootstrap failed: %s", exc)
    await seed_datasets()
    await ensure_conviction_monthly_dataset()
    await ensure_timeliness_monthly_dataset()
    await ensure_training_consolidated_dataset()
    await ensure_antf_v9_dataset()
    await ensure_conviction_improvement_bands_migrated()


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
