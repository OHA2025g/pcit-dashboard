"""HSP API → sandbox transform/validate (Master-sheet-aligned accident/killed/injured facts)."""

from __future__ import annotations

import math
from typing import Any

try:
    from etl.base import ValidationReport
except ImportError:  # pragma: no cover
    from backend.etl.base import ValidationReport

try:
    from workbook import WorkbookError, _normalize_hsp_unit, _normalize_range
except ImportError:  # pragma: no cover
    from backend.workbook import WorkbookError, _normalize_hsp_unit, _normalize_range

_NUMERIC_COMPARE_KEYS = ("den", "num", "beyond", "accidents", "killed", "injured")


def _req_float(value: Any, field: str) -> float:
    if value is None or value == "":
        raise WorkbookError(f"missing {field}")
    try:
        n = float(value)
    except (TypeError, ValueError) as exc:
        raise WorkbookError(f"invalid {field}: {exc}") from exc
    if not math.isfinite(n):
        raise WorkbookError(f"non-finite {field}")
    return n


def _first_present(x: dict, *keys: str) -> Any:
    for k in keys:
        if k in x and x[k] is not None and x[k] != "":
            return x[k]
    return None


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


class HspPipeline:
    domain = "hsp"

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
                unit = _normalize_hsp_unit(x["unit"])
                type_ = str(x.get("type") or "All")
                period = str(x["period"])
                # Preferred: accidents/killed/injured. Also accept §3A denominator/numerator/beyond.
                accidents = _req_float(
                    _first_present(x, "accidents", "denominator"),
                    "accidents|denominator",
                )
                killed = _req_float(
                    _first_present(x, "killed", "numerator"),
                    "killed|numerator",
                )
                injured_raw = _first_present(x, "injured", "beyond")
                injured = 0.0 if injured_raw is None else _req_float(injured_raw, "injured|beyond")
                if accidents < 0 or killed < 0 or injured < 0:
                    raise WorkbookError("negative accidents/killed/injured")
            except KeyError as e:
                raise WorkbookError(f"Record {i}: missing/invalid field {e}") from e
            except WorkbookError as e:
                raise WorkbookError(f"Record {i}: {e}") from e

            # Soft: unused alternate keys ignored silently; flag if only §3A used without named fields
            if "accidents" not in x and "denominator" in x:
                soft.append(f"Record {i}: mapped denominator→accidents")
            if "killed" not in x and "numerator" in x:
                soft.append(f"Record {i}: mapped numerator→killed")

            fact = {
                "unit": unit,
                "range": _normalize_range(x.get("range", "") or ""),
                "type": type_,
                "period": period,
                "den": accidents,
                "num": killed,
                "beyond": injured,
                "accidents": accidents,
                "killed": killed,
                "injured": injured,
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
            for req in ("unit", "type", "period"):
                if f.get(req) is None or f.get(req) == "":
                    hard.append(f"Fact {i}: missing required field {req}")
            for k in ("accidents", "killed", "injured", "den", "num", "beyond"):
                v = f.get(k)
                if v is None:
                    hard.append(f"Fact {i} ({f.get('unit')}/{f.get('period')}): {k} required for auto-promote")
                    continue
                try:
                    n = float(v)
                    if not math.isfinite(n) or n < 0:
                        hard.append(f"Fact {i}: invalid {k}")
                except (TypeError, ValueError):
                    hard.append(f"Fact {i}: invalid {k}")

        soft = soft[:50]
        hard = list(dict.fromkeys(hard))[:50]

        return ValidationReport(
            ok=not hard,
            hard_errors=hard,
            soft_issues=soft,
            record_count=len(facts),
            unit_count=len(units),
            period_count=len(periods),
        )
