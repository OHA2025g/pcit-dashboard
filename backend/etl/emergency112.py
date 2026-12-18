"""Emergency 112 API → sandbox transform/validate (Mastersheet-aligned facts)."""

from __future__ import annotations

import math
from typing import Any

try:
    from etl.base import ValidationReport
except ImportError:  # pragma: no cover
    from backend.etl.base import ValidationReport

try:
    from workbook import WorkbookError, _normalize_range
except ImportError:  # pragma: no cover
    from backend.workbook import WorkbookError, _normalize_range

# Conviction / alias → canonical 112 Mastersheet district name (mirrors server.UNIT_MAP_112).
_UNIT_MAP_112 = {
    "Ahilyanagar": "Ahilyanagar",
    "Ahmednagar": "Ahilyanagar",
    "Amravati (C)": "Amravati City",
    "Amravati (R)": "Amravati Rural",
    "Chh. Sambhaji N. (C)": "Chatrapati Sambhajinagar",
    "Chh. Sambhaji N. (R)": "Chhatrapati Sambhajinagar Rural",
    "Mira Bhyander V.V. (C)": "MiraBhayander",
    "Mumbai (C)": "Mumbai City",
    "Nagpur (C)": "Nagpur City",
    "Nagpur (R)": "Nagpur Rural",
    "Nagpur Rural": "Nagpur Rural",
    "Nasik (C)": "Nashik City",
    "Nasik (R)": "Nashik Rural",
    "Navi Mumbai (C)": "Navi Mumbai",
    "Pimpri Chinchwad (C)": "Pimpri Chinchwad",
    "Pune (C)": "Pune City",
    "Pune (R)": "Pune Rural",
    "Solapur (C)": "Solapur City",
    "Solapur (R)": "Solapur Rural",
    "Thane (C)": "Thane City",
    "Thane (R)": "Thane Rural",
    "Osmanabad": "Dharashiv",
}

# Identity aliases for known Mastersheet names + mapped aliases.
UNIT_ALIASES_112: dict[str, str] = {**_UNIT_MAP_112}
for _canon in set(_UNIT_MAP_112.values()):
    UNIT_ALIASES_112.setdefault(_canon, _canon)

_NUMERIC_COMPARE_KEYS = (
    "den", "num", "beyond", "responded", "total_sec", "pct_100m", "co_sec", "do_sec", "mdt_sec",
)


def _normalize_112_unit(unit: str) -> str:
    u = str(unit or "").strip()
    return UNIT_ALIASES_112.get(u, u)


def _opt_float(value: Any, field: str, idx: int, soft: list[str]) -> float | None:
    if value is None or value == "":
        return None
    try:
        n = float(value)
    except (TypeError, ValueError):
        soft.append(f"Record {idx}: {field} not numeric; ignored")
        return None
    if not math.isfinite(n):
        soft.append(f"Record {idx}: {field} not finite; ignored")
        return None
    return n


def _req_float(value: Any, field: str, idx: int) -> float:
    if value is None or value == "":
        raise WorkbookError(f"missing {field}")
    try:
        n = float(value)
    except (TypeError, ValueError) as exc:
        raise WorkbookError(f"invalid {field}: {exc}") from exc
    if not math.isfinite(n):
        raise WorkbookError(f"non-finite {field}")
    return n


def _nums_conflict(a: dict, b: dict) -> bool:
    for k in _NUMERIC_COMPARE_KEYS:
        av, bv = a.get(k), b.get(k)
        if av is None and bv is None:
            continue
        if av is None or bv is None:
            return True
        if abs(float(av) - float(bv)) > 1e-6:
            return True
    return False


class Emergency112Pipeline:
    domain = "emergency112"

    def transform(self, raw_payload: Any) -> dict[str, Any]:
        if not isinstance(raw_payload, dict):
            raise WorkbookError("Response must be a JSON object")
        recs = raw_payload.get("records")
        if not isinstance(recs, list) or not recs:
            raise WorkbookError("Response must be JSON with a non-empty 'records' array")

        soft: list[str] = []
        by_key: dict[tuple[str, str, str], dict] = {}
        duplicate_keys: list[str] = []
        conflict_keys: list[str] = []

        for i, x in enumerate(recs):
            if not isinstance(x, dict):
                raise WorkbookError(f"Record {i}: expected object")
            try:
                unit = _normalize_112_unit(x["unit"])
                type_ = str(x["type"])
                period = str(x["period"])
                den = _req_float(x["denominator"], "denominator", i)
                num = _req_float(x["numerator"], "numerator", i)
                beyond = float(x.get("beyond", 0) or 0)
                if beyond < 0 or den < 0 or num < 0:
                    raise WorkbookError("negative den/num/beyond")
            except KeyError as e:
                raise WorkbookError(f"Record {i}: missing/invalid field {e}") from e
            except WorkbookError as e:
                raise WorkbookError(f"Record {i}: {e}") from e

            responded = _opt_float(x.get("responded"), "responded", i, soft)
            total_sec = _opt_float(x.get("total_sec"), "total_sec", i, soft)
            pct_100m = _opt_float(x.get("pct_100m"), "pct_100m", i, soft)
            co_sec = _opt_float(x.get("co_sec"), "co_sec", i, soft)
            do_sec = _opt_float(x.get("do_sec"), "do_sec", i, soft)
            mdt_sec = _opt_float(x.get("mdt_sec"), "mdt_sec", i, soft)

            if total_sec is None and None not in (co_sec, do_sec, mdt_sec):
                total_sec = (co_sec or 0.0) + (do_sec or 0.0) + (mdt_sec or 0.0)

            if pct_100m is None and responded and responded > 0:
                pct_100m = 100.0 * num / responded
                soft.append(f"Record {i}: pct_100m derived from numerator/responded")

            fact = {
                "unit": unit,
                "range": _normalize_range(x.get("range", "") or ""),
                "type": type_,
                "period": period,
                "den": den,
                "num": num,
                "beyond": beyond,
                "responded": responded,
                "co_sec": co_sec,
                "do_sec": do_sec,
                "mdt_sec": mdt_sec,
                "total_sec": total_sec,
                "pct_100m": pct_100m,
            }

            key = (unit, type_, period)
            if key in by_key:
                duplicate_keys.append(f"{unit}|{type_}|{period}")
                if _nums_conflict(by_key[key], fact):
                    conflict_keys.append(f"{unit}|{type_}|{period}")
            by_key[key] = fact  # last wins

        facts = list(by_key.values())
        periods = raw_payload.get("periods") or list(dict.fromkeys(f["period"] for f in facts))
        if not isinstance(periods, list):
            periods = list(dict.fromkeys(f["period"] for f in facts))
        types = list(dict.fromkeys(f["type"] for f in facts))
        meta = {
            "duplicate_keys": duplicate_keys,
            "conflict_keys": conflict_keys,
            "soft_issues": soft,
        }
        return {
            "domain": self.domain,
            "periods": periods,
            "types": types,
            "facts": facts,
            "unit_count": len({f["unit"] for f in facts}),
            "issues": soft[:50],
            "meta": meta,
        }

    def validate(self, facts: list[dict], meta: dict[str, Any] | None = None) -> ValidationReport:
        meta = meta or {}
        hard: list[str] = []
        soft: list[str] = list(meta.get("soft_issues") or [])

        if not facts:
            hard.append("No facts after transform")
            return ValidationReport(ok=False, hard_errors=hard, soft_issues=soft)

        periods = list(dict.fromkeys(f.get("period") for f in facts if f.get("period")))
        units = {f.get("unit") for f in facts if f.get("unit")}

        if len(periods) < 2:
            hard.append(f"At least two distinct periods required (got {len(periods)})")

        conflict_keys = meta.get("conflict_keys") or []
        if conflict_keys:
            hard.append(
                f"Duplicate (unit,type,period) with conflicting values: {conflict_keys[0]}"
                + (f" (+{len(conflict_keys) - 1} more)" if len(conflict_keys) > 1 else "")
            )
        elif meta.get("duplicate_keys"):
            soft.append(
                f"Deduped {len(meta['duplicate_keys'])} duplicate key(s) (last wins, values matched)"
            )

        for i, f in enumerate(facts):
            for req in ("unit", "type", "period", "den", "num"):
                if f.get(req) is None or f.get(req) == "":
                    hard.append(f"Fact {i}: missing required field {req}")
            for k in ("den", "num", "beyond"):
                v = f.get(k)
                if v is not None:
                    try:
                        n = float(v)
                        if not math.isfinite(n) or n < 0:
                            hard.append(f"Fact {i}: invalid {k}")
                    except (TypeError, ValueError):
                        hard.append(f"Fact {i}: invalid {k}")
            ts = f.get("total_sec")
            if ts is None:
                hard.append(f"Fact {i} ({f.get('unit')}/{f.get('period')}): total_sec required for auto-promote")
            else:
                try:
                    n = float(ts)
                    if not math.isfinite(n) or n < 0:
                        hard.append(f"Fact {i}: invalid total_sec")
                except (TypeError, ValueError):
                    hard.append(f"Fact {i}: invalid total_sec")

            if f.get("responded") is None:
                soft.append(f"Fact {i} ({f.get('unit')}): responded missing")
            if f.get("pct_100m") is None:
                soft.append(f"Fact {i} ({f.get('unit')}): pct_100m missing")
            if f.get("co_sec") is None or f.get("do_sec") is None or f.get("mdt_sec") is None:
                soft.append(f"Fact {i} ({f.get('unit')}): optional time splits incomplete")

        # Cap soft list
        soft = soft[:50]
        # Deduplicate hard errors that might flood
        hard = list(dict.fromkeys(hard))[:50]

        return ValidationReport(
            ok=not hard,
            hard_errors=hard,
            soft_issues=soft,
            record_count=len(facts),
            unit_count=len(units),
            period_count=len(periods),
        )
