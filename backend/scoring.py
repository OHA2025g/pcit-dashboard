"""Pure KPI + scoring engine for Conviction, Timeliness, Emergency 112, Training, ANTF, HSP, and Cybercrime domains."""
from statistics import pstdev

try:
    from backend.workbook import RANGE_ALIASES as _RANGE_ALIASES
except ImportError:  # pragma: no cover - script / flat layout
    from workbook import RANGE_ALIASES as _RANGE_ALIASES


def _display_range(name: str) -> str:
    """Portal display alias for workbook range labels (e.g. Total Commrs. → Commissionerates)."""
    if not name:
        return name
    return _RANGE_ALIASES.get(name, name)


DOMAINS = {
    "conviction": {
        "label": "Conviction",
        "den": "Trial cases", "num": "Convicted cases", "rate": "Conviction rate",
        "types": ["JMFC", "Session", "Both JMFC and Session"],
    },
    "timeliness": {
        "label": "Charge Sheet Timeliness",
        "den": "Registered cases", "num": "Charge-sheeted Within-Time", "rate": "Within-Time rate",
        "beyond": "Charge-sheeted beyond time",
        "types": ["60 Day", "90 Day", "Both 60 Day & 90 Day"],
    },
    "emergency112": {
        "label": "112 Performance",
        "den": "Actionable calls", "num": "Events closed ≤100m", "rate": "% closed ≤100m",
        "types": ["All"],
    },
    "hsp": {
        "label": "HSP Performance",
        "den": "Total accidents", "num": "Total fatalities", "rate": "Fatality rate",
        "beyond": "Total injured",
        "types": ["All"],
    },
    "cybercrime": {
        "label": "Cyber Crime",
        "den": "Registered cases", "num": "Detected cases", "rate": "Detection rate",
        "beyond": "Arrested",
        "types": ["All"],
    },
    "training": {
        "label": "Training Performance",
        "den": "Unit headcount", "num": "People trained", "rate": "% people trained",
        "types": ["Training", "Firing", "Combined"],
    },
    "antf": {
        "label": "ANTF Meetings",
        "den": "Meetings conducted", "num": "MoM uploaded (NCORD)", "rate": "Upload rate",
        "types": ["All"],
    },
}

# Explanation Data / Scale: max total response seconds → performance marks
_112_TIME_BANDS = [
    (8 * 60, 100), (9 * 60, 90), (10 * 60, 80), (11 * 60, 70), (12 * 60, 60),
    (13 * 60, 50), (14 * 60, 40), (15 * 60, 30), (16 * 60, 20), (17 * 60, 10),
]
# % closed ≤100m → marks (LOOKUP floors)
_112_PCT_THRESHOLDS = [10, 20, 30, 40, 50, 60, 70, 80, 90]
_112_PCT_MARKS = [20, 30, 40, 50, 60, 70, 80, 90, 100]

DEFAULT_POLICY = {
    "version": 1,
    "conviction": {
        "perf_weight": 0.70,
        "bands": [
            {"op": "<=", "value": 0, "marks": 0},
            {"op": "<=", "value": 1, "marks": 2},
            {"op": "<=", "value": 3, "marks": 4},
            {"op": "<=", "value": 5, "marks": 6},
            {"op": "<=", "value": 8, "marks": 8},
        ],
        "default_marks": 10,
    },
    "timeliness": {
        "perf_weight": 0.70,
        "bands": [
            {"op": "<", "value": 0.5, "marks": 0},
            {"op": "<=", "value": 1, "marks": 2},
            {"op": "<=", "value": 1.5, "marks": 4},
            {"op": "<=", "value": 2, "marks": 5},
            {"op": "<", "value": 3, "marks": 6},
            {"op": "<=", "value": 5, "marks": 7},
            {"op": "<=", "value": 7, "marks": 8},
            {"op": "<", "value": 9, "marks": 9},
        ],
        "default_marks": 10,
    },
    "emergency112": {
        "perf_weight": 0.70,
        # Excel 112 Performance Explanation: Final Performance / Improvement = 70% time + 30% %≤100m
        "time_weight": 0.70,
        "pct_weight": 0.30,
        # Improvement marks × 10 = Excel improvement score (0–100)
        "bands": [
            {"op": "<=", "value": 0, "marks": 0},
            {"op": "<", "value": 1, "marks": 2},
            {"op": "<", "value": 2, "marks": 4},
            {"op": "<", "value": 3, "marks": 5},
            {"op": "<", "value": 4, "marks": 6},
            {"op": "<", "value": 6, "marks": 7},
            {"op": "<", "value": 8, "marks": 8},
            {"op": "<", "value": 10, "marks": 9},
        ],
        "default_marks": 10,
        # Category Distribution / Rank category = overall rank (same clubbing as Conviction/HSP)
        "rank_bands": [
            {"max_rank": 10, "label": "Top Performer"},
            {"max_rank": 20, "label": "Good Performer"},
            {"max_rank": 30, "label": "Moderate Performer"},
            {"max_rank": 40, "label": "Needs Improvement"},
        ],
        "rank_default": "Low Performer",
    },
    "hsp": {
        # Excel Chart / Explanation: Accidents + Killed (lower counts = better)
        # Category labels/bands match Conviction (portal-wide Category Distribution).
        "perf_weight": 0.70,
        "accident_perf_weight": 0.30,
        "killed_perf_weight": 0.70,
        "accident_imp_weight": 0.20,
        "killed_imp_weight": 0.70,
        "rank_bands": [
            {"max_rank": 10, "label": "Top Performer"},
            {"max_rank": 20, "label": "Good Performer"},
            {"max_rank": 30, "label": "Moderate Performer"},
            {"max_rank": 40, "label": "Needs Improvement"},
        ],
        "rank_default": "Low Performer",
    },
    "cybercrime": {
        # HTML v5: Detection / Freeze / Recovery 40/40/20 · overall 70/30 · exclude <10 registered
        "perf_weight": 0.70,
        "detection_weight": 0.40,
        "freeze_weight": 0.40,
        "recovery_weight": 0.20,
        "min_cases": 10,
        "rank_bands": [
            {"max_rank": 10, "label": "Top Performer"},
            {"max_rank": 20, "label": "Good Performer"},
            {"max_rank": 30, "label": "Moderate Performer"},
            {"max_rank": 40, "label": "Needs Improvement"},
        ],
        "rank_default": "Low Performer",
    },
    "training": {
        # Excel Ranking sheet — marks from % people trained (0–100 scale)
        "ranking_bands": [
            {"min_pct": 25, "marks": 10},
            {"min_pct": 20, "marks": 8},
            {"min_pct": 15, "marks": 6},
            {"min_pct": 10, "marks": 4},
            {"min_pct": 5, "marks": 2},
        ],
        "default_marks": 0,
        "rank_bands": [
            {"max_rank": 10, "label": "Top Performer"},
            {"max_rank": 20, "label": "Good Performer"},
            {"max_rank": 30, "label": "Needs Improvement"},
        ],
        "rank_default": "Low Performer",
    },
    "antf": {
        # Excel Ranking: meetings × 3 + MoM uploads × 2
        "meeting_mark": 3,
        "upload_mark": 2,
        "rank_bands": [
            {"max_rank": 10, "label": "Top Performer"},
            {"max_rank": 20, "label": "Good Performer"},
            {"max_rank": 30, "label": "Needs Improvement"},
        ],
        "rank_default": "Low Performer",
    },
    "rank_bands": [
        {"max_rank": 10, "label": "Top Performer"},
        {"max_rank": 20, "label": "Good Performer"},
        {"max_rank": 30, "label": "Moderate Performer"},
        {"max_rank": 40, "label": "Needs Improvement"},
    ],
    "rank_default": "Low Performer",
    "combined_weight": 0.5,
    # Same six domains as Overview DISHA gauges (Cyber, not ANTF).
    "combined_weights": {
        "conviction": 1 / 6, "timeliness": 1 / 6, "emergency112": 1 / 6,
        "hsp": 1 / 6, "training": 1 / 6, "cybercrime": 1 / 6,
    },
}

CATEGORIES = ["Top Performer", "Good Performer", "Moderate Performer", "Needs Improvement", "Low Performer"]
# 112 Rank category uses the same Conviction-style labels (overall rank clubbing).
EMERGENCY112_CATEGORIES = list(CATEGORIES)
TRAINING_CATEGORIES = ["Top Performer", "Good Performer", "Needs Improvement", "Low Performer"]
ANTF_CATEGORIES = ["Top Performer", "Good Performer", "Needs Improvement", "Low Performer"]
# HSP / Cyber Crime share Conviction category labels for Category Distribution.
HSP_CATEGORIES = list(CATEGORIES)
CYBERCRIME_CATEGORIES = list(CATEGORIES)


def categories_for(domain: str):
    if domain == "emergency112":
        return EMERGENCY112_CATEGORIES
    if domain == "training":
        return TRAINING_CATEGORIES
    if domain == "antf":
        return ANTF_CATEGORIES
    if domain == "hsp":
        return HSP_CATEGORIES
    if domain == "cybercrime":
        return CYBERCRIME_CATEGORIES
    return CATEGORIES


def rate(num, den):
    return 100.0 * num / den if den else None


def _band_op_label(op: str) -> str:
    if op == "<=":
        return "≤"
    if op == ">=":
        return "≥"
    if op == "<":
        return "<"
    if op == ">":
        return ">"
    return str(op)


def improvement_marks(value, dp):
    for b in dp["bands"]:
        if (b["op"] == "<" and value < b["value"]) or (b["op"] == "<=" and value <= b["value"]):
            return b["marks"]
    return dp["default_marks"]


def rank_category(rank, policy):
    for b in policy["rank_bands"]:
        if rank <= b["max_rank"]:
            return b["label"]
    return policy["rank_default"]


def score_category_112(score, dp):
    """Legacy overall-score bands (kept for older policy payloads / explain fallbacks)."""
    for b in dp.get("score_bands", []):
        if score >= b["min"]:
            return b["label"]
    return dp.get("score_default", "Low Performer")


def emergency112_rank_category(rank, dp, policy=None):
    """Map overall rank → category (Conviction/HSP-style clubbing)."""
    bands = (dp or {}).get("rank_bands")
    if not bands and policy:
        bands = policy.get("rank_bands")
    if not bands:
        bands = DEFAULT_POLICY["emergency112"]["rank_bands"]
    default = (dp or {}).get("rank_default") or (policy or {}).get("rank_default") or "Low Performer"
    for b in bands:
        if rank <= b["max_rank"]:
            return b["label"]
    return default


def _period_vals(facts, unit, period):
    f = facts.get((unit, period))
    return (f["den"], f["num"], f.get("beyond", 0)) if f else (0, 0, 0)


def _112_time_marks(total_sec):
    if total_sec is None:
        return None
    sec = round(float(total_sec))
    for limit, marks in _112_TIME_BANDS:
        if sec <= limit:
            return marks
    return 0


def _112_pct_marks(pct):
    if pct is None:
        return None
    if pct == 0:
        return 0
    if pct < 10:
        return 10
    marks = 0
    for thr, m in zip(_112_PCT_THRESHOLDS, _112_PCT_MARKS):
        if pct >= thr:
            marks = m
    return marks


def fmt_duration(sec):
    if sec is None:
        return "—"
    sec = max(0, int(round(sec)))
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def training_marks(pct, dp=None):
    """Excel Ranking sheet marks for % people trained (0–100 scale)."""
    if pct is None:
        return None
    bands = (dp or {}).get("ranking_bands") or DEFAULT_POLICY["training"]["ranking_bands"]
    default = (dp or {}).get("default_marks", 0)
    for b in bands:
        if pct >= b["min_pct"]:
            return b["marks"]
    return default


def training_rank_category(rank, dp):
    for b in dp.get("rank_bands", []):
        if rank <= b["max_rank"]:
            return b["label"]
    return dp.get("rank_default", "Low Performer")


def hsp_reduction_marks(base_count, latest_count):
    """Excel Chart nested IF for reduction % → marks (Accidents / Killed)."""
    if base_count in (None, 0):
        return 0
    if latest_count is None or latest_count >= base_count:
        return 0
    pct = (base_count - latest_count) / base_count
    # Chart formula: ≥10→100, ≥8→90, ≥6→80, ≥4→70, ≥2→60, ≥1→40, else 20
    if pct >= 0.10:
        return 100
    if pct >= 0.08:
        return 90
    if pct >= 0.06:
        return 80
    if pct >= 0.04:
        return 70
    if pct >= 0.02:
        return 60
    if pct >= 0.01:
        return 40
    return 20


def hsp_rank_category(rank, dp):
    for b in dp.get("rank_bands", []):
        if rank <= b["max_rank"]:
            return b["label"]
    return dp.get("rank_default", "Low Performer")


def score_units(domain, facts, units, base, latest, policy):
    """facts: {(unit, period): {den,num,beyond}}; units: ordered [(unit, range)]."""
    if domain == "emergency112":
        return score_emergency112(facts, units, base, latest, policy)
    if domain == "training":
        return score_training(facts, units, base, latest, policy)
    if domain == "antf":
        return score_antf(facts, units, base, latest, policy)
    if domain == "hsp":
        return score_hsp(facts, units, base, latest, policy)
    if domain == "cybercrime":
        return score_cybercrime(facts, units, base, latest, policy)
    dp = policy[domain]
    w = dp["perf_weight"]
    same_period = base == latest
    rows = []
    for unit, rng in units:
        bd, bn, bb = _period_vals(facts, unit, base)
        ld, ln, lb = _period_vals(facts, unit, latest)
        r = {
            "unit": unit, "range": _display_range(rng) if rng else rng,
            "base_den": bd, "base_num": bn, "latest_den": ld, "latest_num": ln,
            "base_rate": rate(bn, bd), "latest_rate": rate(ln, ld),
        }
        if domain == "timeliness":
            r.update(base_beyond=bb, latest_beyond=lb,
                     base_beyond_rate=rate(bb, bd), latest_beyond_rate=rate(lb, ld))
            r["beyond_change"] = (r["latest_beyond_rate"] - r["base_beyond_rate"]
                                  if r["base_beyond_rate"] is not None and r["latest_beyond_rate"] is not None else None)
        # Selected period: only latest rate required. Base vs Latest needs both.
        r["eligible"] = (
            r["latest_rate"] is not None
            if same_period
            else (r["base_rate"] is not None and r["latest_rate"] is not None)
        )
        rows.append(r)

    elig = [r for r in rows if r["eligible"]]
    lrates = [r["latest_rate"] for r in elig]
    mn, mx = (min(lrates), max(lrates)) if lrates else (0, 0)
    min_unit = next((r["unit"] for r in elig if r["latest_rate"] == mn), None)
    max_unit = next((r["unit"] for r in elig if r["latest_rate"] == mx), None)
    for r in rows:
        if not r["eligible"]:
            r.update(improvement=None, performance_score=None, improvement_marks=None,
                     improvement_score=None, overall_score=None, rank=None, category="Not scored")
            continue
        r["performance_score"] = (r["latest_rate"] - mn) / (mx - mn) * 100 if mx > mn else 0.0
        if same_period:
            # One period only — no improvement component; Overall = Performance.
            r["improvement"] = None
            r["improvement_marks"] = None
            r["improvement_score"] = None
            r["overall_score"] = r["performance_score"]
        else:
            r["improvement"] = r["latest_rate"] - r["base_rate"]
            r["improvement_marks"] = improvement_marks(r["improvement"], dp)
            r["improvement_score"] = r["improvement_marks"] * 10
            r["overall_score"] = w * r["performance_score"] + (1 - w) * r["improvement_score"]
    ordered = sorted(elig, key=lambda r: -r["overall_score"])  # stable: ties keep source order
    for i, r in enumerate(ordered, 1):
        r["rank"] = i
        r["category"] = rank_category(i, policy)
    cohort = {"min_rate": mn, "max_rate": mx, "min_unit": min_unit, "max_unit": max_unit,
              "eligible": len(elig), "covered": len(rows), "weight": w}
    return rows, cohort


def score_emergency112(facts, units, base, latest, policy):
    """Excel 112 Performance Explanation parity.

    Performance of response time and %≤100m are cohort min–max scores (latest period).
    Final Performance / Final Improvement blend time vs % with policy weights (Excel 70/30).
    Base vs Latest: Overall = perf_weight × Final Performance + (1 − perf_weight) × Final Improvement.
    Selected period (base == latest): no improvement term — Overall = Final Performance.
    """
    dp = policy["emergency112"]
    w = float(dp.get("perf_weight", 0.7))
    tw, pw = float(dp.get("time_weight", 0.7)), float(dp.get("pct_weight", 0.3))
    same_period = base == latest
    rows = []
    for unit, rng in units:
        bf, lf = facts.get((unit, base)), facts.get((unit, latest))
        r = {"unit": unit, "range": _display_range(rng) if rng else ""}
        if not bf or not lf:
            r.update(
                base_den=0, base_num=0, latest_den=0, latest_num=0,
                base_rate=None, latest_rate=None, eligible=False,
                base_total_sec=None, latest_total_sec=None,
                base_responded=0, latest_responded=0,
                base_co_sec=None, base_do_sec=None, base_mdt_sec=None,
                latest_co_sec=None, latest_do_sec=None, latest_mdt_sec=None,
            )
            rows.append(r)
            continue
        r.update(
            base_den=bf.get("den", 0), base_num=bf.get("num", 0),
            latest_den=lf.get("den", 0), latest_num=lf.get("num", 0),
            base_responded=bf.get("responded", 0), latest_responded=lf.get("responded", 0),
            base_total_sec=bf.get("total_sec"), latest_total_sec=lf.get("total_sec"),
            base_co_sec=bf.get("co_sec"), base_do_sec=bf.get("do_sec"), base_mdt_sec=bf.get("mdt_sec"),
            latest_co_sec=lf.get("co_sec"), latest_do_sec=lf.get("do_sec"), latest_mdt_sec=lf.get("mdt_sec"),
            base_rate=bf.get("pct_100m", rate(bf.get("num", 0), bf.get("responded") or bf.get("den") or 0)),
            latest_rate=lf.get("pct_100m", rate(lf.get("num", 0), lf.get("responded") or lf.get("den") or 0)),
        )
        r["eligible"] = r["base_total_sec"] is not None and r["latest_total_sec"] is not None
        rows.append(r)

    elig = [r for r in rows if r["eligible"]]
    lsecs = [r["latest_total_sec"] for r in elig if r["latest_total_sec"] is not None]
    lrates = [r["latest_rate"] for r in elig if r["latest_rate"] is not None]
    mn_sec, mx_sec = (min(lsecs), max(lsecs)) if lsecs else (0, 0)
    mn_pct, mx_pct = (min(lrates), max(lrates)) if lrates else (0, 0)
    min_sec_unit = next((r["unit"] for r in elig if r["latest_total_sec"] == mn_sec), None)
    max_sec_unit = next((r["unit"] for r in elig if r["latest_total_sec"] == mx_sec), None)
    min_unit = next((r["unit"] for r in elig if r["latest_rate"] == mn_pct), None)
    max_unit = next((r["unit"] for r in elig if r["latest_rate"] == mx_pct), None)

    for r in rows:
        if not r["eligible"]:
            r.update(
                improvement=None, performance_score=None, improvement_marks=None,
                improvement_score=None, overall_score=None, rank=None, category="Not scored",
                time_improvement_pct=None, pct_improvement=None,
                perf_time_score=None, perf_pct_score=None,
                time_improvement_score=None, pct_improvement_score=None,
            )
            continue
        base_sec, latest_sec = r["base_total_sec"], r["latest_total_sec"]
        # Excel Step 5: (Max − Unit) / (Max − Min) × 100 — lower response time is better
        if mx_sec != mn_sec and latest_sec is not None:
            r["perf_time_score"] = (mx_sec - latest_sec) / (mx_sec - mn_sec) * 100
        else:
            r["perf_time_score"] = 0.0
        # Excel Step 6: (Unit − Min) / (Max − Min) × 100 — higher % ≤100m is better
        if mx_pct != mn_pct and r["latest_rate"] is not None:
            r["perf_pct_score"] = (r["latest_rate"] - mn_pct) / (mx_pct - mn_pct) * 100
        else:
            r["perf_pct_score"] = 0.0
        # Excel Step 7: Final Performance
        r["performance_score"] = tw * r["perf_time_score"] + pw * r["perf_pct_score"]
        if same_period:
            # One period only — no improvement component; Overall = Final Performance.
            r["time_improvement_pct"] = None
            r["pct_improvement"] = None
            r["improvement"] = None
            r["time_improvement_score"] = None
            r["pct_improvement_score"] = None
            r["improvement_marks"] = None
            r["improvement_score"] = None
            r["overall_score"] = r["performance_score"]
        else:
            r["time_improvement_pct"] = ((base_sec - latest_sec) / base_sec * 100) if base_sec else 0.0
            r["pct_improvement"] = (
                r["latest_rate"] - r["base_rate"]
                if r["base_rate"] is not None and r["latest_rate"] is not None else 0.0
            )
            r["improvement"] = r["pct_improvement"]
            r["time_improvement_score"] = improvement_marks(r["time_improvement_pct"], dp) * 10
            r["pct_improvement_score"] = improvement_marks(r["pct_improvement"], dp) * 10
            r["improvement_marks"] = None
            r["improvement_score"] = tw * r["time_improvement_score"] + pw * r["pct_improvement_score"]
            r["overall_score"] = w * r["performance_score"] + (1 - w) * r["improvement_score"]

    ordered = sorted(elig, key=lambda x: -x["overall_score"])
    for i, r in enumerate(ordered, 1):
        r["rank"] = i
        r["category"] = emergency112_rank_category(i, dp, policy)
    cohort = {
        "min_rate": mn_pct, "max_rate": mx_pct, "min_unit": min_unit, "max_unit": max_unit,
        "min_sec": mn_sec, "max_sec": mx_sec,
        "min_sec_unit": min_sec_unit, "max_sec_unit": max_sec_unit,
        "eligible": len(elig), "covered": len(rows), "weight": w,
        "time_weight": tw, "pct_weight": pw,
    }
    return rows, cohort


def _training_is_firing(facts) -> bool:
    for fact in (facts or {}).values():
        return (fact or {}).get("type") == "Firing"
    return False


def _split_csv(raw):
    if raw is None or str(raw).strip() in ("", "All"):
        return []
    return [p.strip() for p in str(raw).split(",") if p.strip() and p.strip() != "All"]


def score_training_combined(train_facts, train_units, fire_facts, fire_units, base, latest, fire_period, policy, weight=0.5):
    """Combined Training + Firing score (default 50/50 of each domain's 0–100 overall)."""
    dp = policy.get("training") or DEFAULT_POLICY["training"]
    w = float(weight) if weight is not None else 0.5
    w = min(1.0, max(0.0, w))
    t_rows, _ = score_training(train_facts, train_units, base, latest, policy)
    f_rows, _ = score_training(fire_facts, fire_units, fire_period, fire_period, policy)
    t_by = {r["unit"]: r for r in t_rows}
    f_by = {r["unit"]: r for r in f_rows}
    units = {}
    for unit, rng in (train_units or []):
        units[unit] = rng
    for unit, rng in (fire_units or []):
        units.setdefault(unit, rng)
    rows = []
    for unit, rng in units.items():
        tr, fr = t_by.get(unit), f_by.get(unit)
        ts = tr.get("overall_score") if tr and tr.get("overall_score") is not None else None
        fs = fr.get("overall_score") if fr and fr.get("overall_score") is not None else None
        eligible = ts is not None and fs is not None
        r = {
            "unit": unit, "range": _display_range(rng) if rng else "",
            "base_den": tr.get("base_den") if tr else 0,
            "base_num": tr.get("base_num") if tr else 0,
            "latest_den": tr.get("latest_den") if tr else 0,
            "latest_num": tr.get("latest_num") if tr else 0,
            "base_beyond": tr.get("base_beyond") if tr else 0,
            "latest_beyond": (fr.get("latest_beyond") if fr else 0) if fr else (tr.get("latest_beyond") if tr else 0),
            "base_rate": tr.get("base_rate") if tr else None,
            "latest_rate": tr.get("latest_rate") if tr else None,
            "training_rate": tr.get("latest_rate") if tr else None,
            "firing_rate": fr.get("latest_rate") if fr else None,
            "training_score": ts,
            "firing_score": fs,
            "score_model": "combined",
            "eligible": eligible,
        }
        if eligible:
            r["overall_score"] = w * ts + (1.0 - w) * fs
            r["performance_score"] = r["overall_score"]
            r["marks"] = None
            r["base_marks"] = tr.get("base_marks") if tr else None
            r["improvement"] = tr.get("improvement") if tr else None
            r["improvement_marks"] = None
            r["improvement_score"] = None
        else:
            r.update(
                marks=None, base_marks=None, overall_score=None, performance_score=None,
                improvement=None, improvement_marks=None, improvement_score=None,
                rank=None, category="Not scored",
            )
        rows.append(r)

    elig = [r for r in rows if r["eligible"]]
    lrates = [r["latest_rate"] for r in elig if r.get("latest_rate") is not None]
    mn, mx = (min(lrates), max(lrates)) if lrates else (0, 0)
    min_unit = next((r["unit"] for r in elig if r.get("latest_rate") == mn), None)
    max_unit = next((r["unit"] for r in elig if r.get("latest_rate") == mx), None)
    ordered = sorted(elig, key=lambda x: (-(x["overall_score"] or 0), x["unit"]))
    for i, r in enumerate(ordered, 1):
        r["rank"] = i
        r["category"] = training_rank_category(i, dp)
    cohort = {
        "min_rate": mn, "max_rate": mx, "min_unit": min_unit, "max_unit": max_unit,
        "eligible": len(elig), "covered": len(rows), "weight": w,
        "score_model": "combined",
        "training_weight": w, "firing_weight": 1.0 - w,
    }
    return rows, cohort


def score_training(facts, units, base, latest, policy):
    """Training: Ranking marks from % trained. Firing: rank by completion rate, same clubbing.

    Overall is always performance-only (marks×10 or completion %). Selected period
    clears the display improvement field; Base vs Latest may still show rate change.
    """
    dp = policy.get("training") or DEFAULT_POLICY["training"]
    firing = _training_is_firing(facts)
    same_period = base == latest
    rows = []
    for unit, rng in units:
        bf, lf = facts.get((unit, base)), facts.get((unit, latest))
        bd = bf.get("den", 0) if bf else 0
        bn = bf.get("num", 0) if bf else 0
        ld = lf.get("den", 0) if lf else 0
        ln = lf.get("num", 0) if lf else 0
        r = {
            "unit": unit, "range": _display_range(rng) if rng else "",
            "base_den": bd, "base_num": bn, "latest_den": ld, "latest_num": ln,
            "base_beyond": bf.get("beyond", 0) if bf else 0,
            "latest_beyond": lf.get("beyond", 0) if lf else 0,
            "base_rate": rate(bn, bd) if bf else None,
            "latest_rate": rate(ln, ld) if lf else None,
            "score_model": "firing" if firing else "training",
        }
        r["eligible"] = r["latest_rate"] is not None
        if r["eligible"] and firing:
            r["marks"] = None
            r["base_marks"] = None
            r["overall_score"] = r["latest_rate"]
            r["performance_score"] = r["overall_score"]
            r["improvement"] = None
            r["improvement_marks"] = None
            r["improvement_score"] = None
        elif r["eligible"]:
            r["marks"] = training_marks(r["latest_rate"], dp)
            r["base_marks"] = (
                None if same_period
                else (training_marks(r["base_rate"], dp) if r["base_rate"] is not None else None)
            )
            r["overall_score"] = r["marks"] * 10
            r["performance_score"] = r["overall_score"]
            r["improvement"] = (
                None if same_period or r["base_rate"] is None
                else r["latest_rate"] - r["base_rate"]
            )
            r["improvement_marks"] = None
            r["improvement_score"] = None
        else:
            r.update(
                marks=None, base_marks=None, overall_score=None, performance_score=None,
                improvement=None, improvement_marks=None, improvement_score=None,
                rank=None, category="Not scored",
            )
        rows.append(r)

    elig = [r for r in rows if r["eligible"]]
    lrates = [r["latest_rate"] for r in elig]
    mn, mx = (min(lrates), max(lrates)) if lrates else (0, 0)
    min_unit = next((r["unit"] for r in elig if r["latest_rate"] == mn), None)
    max_unit = next((r["unit"] for r in elig if r["latest_rate"] == mx), None)
    if firing:
        ordered = sorted(elig, key=lambda x: (-(x["latest_rate"] or 0), -(x["latest_num"] or 0), x["unit"]))
    else:
        ordered = sorted(elig, key=lambda x: (-x["marks"], -x["latest_rate"]))
    for i, r in enumerate(ordered, 1):
        r["rank"] = i
        r["category"] = training_rank_category(i, dp)
    cohort = {
        "min_rate": mn, "max_rate": mx, "min_unit": min_unit, "max_unit": max_unit,
        "eligible": len(elig), "covered": len(rows), "weight": 1.0,
        "score_model": "firing" if firing else "training",
    }
    return rows, cohort


def _training_trend(facts, unit_pairs, periods):
    out = []
    for period in periods or []:
        den = num = beyond = 0.0
        for unit, _rng in unit_pairs:
            fact = facts.get((unit, period)) or {}
            den += float(fact.get("den") or 0)
            num += float(fact.get("num") or 0)
            beyond += float(fact.get("beyond") or 0)
        out.append({
            "period": period,
            "den": den,
            "num": num,
            "beyond": beyond,
            "rate": rate(num, den),
        })
    return out


def training_executive(data, rows, periods, base, latest, type_="Training", totals_override=None):
    """Overview executive payload: KPIs + statewide monthly % people trained trend."""
    entry = (data or {}).get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    if totals_override is not None:
        tot = totals_override
    elif rows:
        tot = totals("training", rows)
    else:
        tot = {}
    return {
        "base": base,
        "latest": latest,
        "type": type_,
        "kpis": {
            "base_rate": tot.get("base_rate"),
            "latest_rate": tot.get("latest_rate"),
            "base_den": tot.get("base_den"),
            "base_num": tot.get("base_num"),
            "latest_den": tot.get("latest_den"),
            "latest_num": tot.get("latest_num"),
            "improvement": tot.get("improvement"),
            "unit_count": tot.get("unit_count"),
            "scored_count": tot.get("scored_count"),
        },
        "period_trend": _training_trend(facts, units, periods),
    }


def _training_period_totals(facts, unit_names, period):
    """Sum den/num/beyond for named units in one period."""
    den = num = beyond = 0.0
    for unit in unit_names or []:
        fact = facts.get((unit, period)) or {}
        den += float(fact.get("den") or 0)
        num += float(fact.get("num") or 0)
        beyond += float(fact.get("beyond") or 0)
    return den, num, beyond


def training_detailed(data, periods, policy, unit, type_, base, latest, range_, category):
    """Overview payload for Training | Firing: KPIs, trend, Maharashtra score."""
    entry = (data or {}).get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    rows, _cohort = score_training(facts, units, base, latest, policy)
    firing = _training_is_firing(facts) or type_ == "Firing"
    unit_names = sorted({u for u, _ in units})
    ranges = sorted({_display_range(r) for _, r in units if r})
    unit_ranges = {u: (_display_range(r) if r else r) for u, r in units}
    sel_units = _csv_filter(unit, unit_names)
    sel_ranges = _csv_filter(range_, ranges)
    cat_filter = set(_split_csv(category))
    focus = []
    for row in rows:
        if sel_ranges and row.get("range") not in sel_ranges:
            continue
        if sel_units and row.get("unit") not in sel_units:
            continue
        if cat_filter and row.get("category") not in cat_filter:
            continue
        focus.append(row)
    filtered = bool(sel_ranges or sel_units or cat_filter)
    selected = focus if filtered else rows
    state_totals = totals("training", rows)
    sel_totals = totals("training", selected)
    focus_pairs = [(r["unit"], r.get("range") or "") for r in selected]
    all_pairs = [(u, rng) for u, rng in units]
    ranked = [r for r in selected if r.get("rank") is not None]
    top = min(ranked, key=lambda r: r["rank"]) if ranked else None
    # Overview trend overlays: one line per selected unit + parent/selected ranges.
    trend_series = _trend_overlay_series(sel_units, sel_ranges, unit_ranges)
    unit_trend = []
    for period in periods or []:
        den = num = beyond = 0.0
        for u_name, _rng in focus_pairs:
            fact = facts.get((u_name, period)) or {}
            den += float(fact.get("den") or 0)
            num += float(fact.get("num") or 0)
            beyond += float(fact.get("beyond") or 0)
        state_den = state_num = state_beyond = 0.0
        for u_name, _rng in all_pairs:
            fact = facts.get((u_name, period)) or {}
            state_den += float(fact.get("den") or 0)
            state_num += float(fact.get("num") or 0)
            state_beyond += float(fact.get("beyond") or 0)
        point = {
            "period": period,
            "den": den,
            "num": num,
            "beyond": beyond,
            "rate": rate(num, den),
            "state_den": state_den,
            "state_num": state_num,
            "state_beyond": state_beyond,
            "state_rate": rate(state_num, state_den),
        }
        for series in trend_series:
            key = series["key"]
            if series["kind"] == "unit":
                names = [series["id"]]
            else:
                names = [u for u, r in units if r == series["id"]]
            s_den, s_num, s_beyond = _training_period_totals(facts, names, period)
            point[key] = rate(s_num, s_den)
            point[f"{key}_den"] = s_den
            point[f"{key}_num"] = s_num
            point[f"{key}_beyond"] = s_beyond
        unit_trend.append(point)
    has_selection = bool(sel_units or sel_ranges)
    selection_mode = (
        "single" if len(sel_units) == 1 and not sel_ranges
        else ("all" if not has_selection else "multi")
    )
    single_unit = len(sel_units) == 1 and not sel_ranges
    single_row = next((r for r in selected if r.get("unit") == sel_units[0]), None) if single_unit else None

    def _improved_bucket(src_rows):
        comparable = [r for r in src_rows if r.get("improvement") is not None]
        names = sorted(r["unit"] for r in comparable if (r.get("improvement") or 0) > 0)
        return names, len(comparable)

    state_improved_names, state_compared = _improved_bucket(rows)
    focus_improved_names, focus_compared = _improved_bucket(selected)
    mh_overall = state_totals.get("avg_overall_score")
    scored_focus = [r for r in selected if r.get("overall_score") is not None]
    selection_avg_score = (
        None if not scored_focus else
        sum(r["overall_score"] for r in scored_focus) / len(scored_focus)
    )
    state_ranked = [r for r in rows if r.get("rank") is not None]
    state_top = min(state_ranked, key=lambda r: r["rank"]) if state_ranked else None

    state_kpis = {
        "base_den": state_totals.get("base_den"),
        "base_num": state_totals.get("base_num"),
        "latest_den": state_totals.get("latest_den"),
        "latest_num": state_totals.get("latest_num"),
        "latest_beyond": state_totals.get("latest_beyond"),
        "base_rate": state_totals.get("base_rate"),
        "latest_rate": state_totals.get("latest_rate"),
        "improvement": state_totals.get("improvement"),
        "avg_marks": state_totals.get("avg_marks"),
        "selection_score": mh_overall,
        "selection_overall_score": mh_overall,
        "maharashtra_overall_score": mh_overall,
        "units_improved": len(state_improved_names),
        "units_improved_names": state_improved_names,
        "units_compared": state_compared,
        "scored_unit_count": state_totals.get("scored_count"),
        "unit_count": state_totals.get("unit_count"),
        "top_unit": state_top["unit"] if state_top else None,
        "top_rank": state_top["rank"] if state_top else None,
        "rank": None,
    }

    return {
        "type": type_,
        "firing": firing,
        "base": base,
        "latest": latest,
        "unit": _selection_label(sel_units, "All"),
        "units_selected": list(sel_units),
        "ranges_selected": list(sel_ranges),
        "selection_mode": selection_mode,
        "category": category if category and category != "All" else "All",
        "kpis": {
            "base_den": sel_totals.get("base_den"),
            "base_num": sel_totals.get("base_num"),
            "latest_den": sel_totals.get("latest_den"),
            "latest_num": sel_totals.get("latest_num"),
            "latest_beyond": sel_totals.get("latest_beyond"),
            "base_rate": sel_totals.get("base_rate"),
            "latest_rate": sel_totals.get("latest_rate"),
            "improvement": sel_totals.get("improvement"),
            "avg_marks": sel_totals.get("avg_marks"),
            "selection_score": sel_totals.get("avg_overall_score"),
            "selection_overall_score": (
                single_row.get("overall_score") if single_unit and single_row
                else selection_avg_score
            ),
            "maharashtra_overall_score": mh_overall,
            "units_improved": len(focus_improved_names),
            "units_improved_names": focus_improved_names,
            "units_compared": focus_compared,
            "scored_unit_count": sel_totals.get("scored_count"),
            "unit_count": sel_totals.get("unit_count"),
            "top_unit": top["unit"] if top else None,
            "top_rank": top["rank"] if top else None,
            "rank": single_row.get("rank") if single_unit and single_row else None,
        },
        "state_kpis": state_kpis,
        "unit_trend": unit_trend,
        "state_trend": _training_trend(facts, all_pairs, periods),
        "trend_series": trend_series,
    }


def _antf_meetings(fact) -> float:
    if not fact:
        return 0.0
    if fact.get("meetings") is not None:
        return float(fact.get("meetings") or 0)
    return float(fact.get("den") or 0)


def _antf_mom_ytd(fact) -> float:
    if not fact:
        return 0.0
    if fact.get("mom_ytd") is not None:
        return float(fact.get("mom_ytd") or 0)
    if fact.get("mom_uploaded") is not None:
        return float(fact.get("mom_uploaded") or 0)
    return float(fact.get("num") or 0)


def _antf_include_mom(period: str, facts: dict) -> bool:
    """MoM marks only when the scored period is the full Jan–Oct YTD window."""
    try:
        from backend.period_grain import antf_period_is_full_ytd
    except ModuleNotFoundError:
        from period_grain import antf_period_is_full_ytd
    months = [p for (_, p) in (facts or {}) if p]
    if antf_period_is_full_ytd(period, months):
        return True
    # Legacy single-period snapshot
    sample = next(iter((facts or {}).values()), None)
    if sample and str(period).startswith("YTD ") and not any(
        str(p).startswith(("Jan ", "Feb ", "Mar ", "Apr ", "May ", "Jun ", "Jul ", "Aug ", "Sep ", "Oct "))
        for p in months
    ):
        return True
    return False


def score_antf(facts, units, base, latest, policy):
    """ANTF Meetings — marks = meetings×3 (+ MoM×2 on full Jan–Oct); rank clubbing."""
    dp = policy.get("antf") or DEFAULT_POLICY["antf"]
    meet_pts = float(dp.get("meeting_mark", 3))
    upload_pts = float(dp.get("upload_mark", 2))
    include_mom = _antf_include_mom(latest, facts)
    rows = []
    for unit, rng in units:
        bf = facts.get((unit, base))
        lf = facts.get((unit, latest)) or bf
        base_meetings = _antf_meetings(bf)
        latest_meetings = _antf_meetings(lf)
        mom_ytd = _antf_mom_ytd(lf) or _antf_mom_ytd(bf)
        scored_mom = mom_ytd if include_mom else 0.0
        r = {
            "unit": unit, "range": _display_range(rng) if rng else "",
            "base_den": base_meetings, "base_num": mom_ytd,
            "latest_den": latest_meetings, "latest_num": mom_ytd,
            "base_rate": None, "latest_rate": None,
            "base_meetings": base_meetings, "latest_meetings": latest_meetings,
            "meetings": latest_meetings, "mom_uploaded": mom_ytd, "mom_ytd": mom_ytd,
            "mom_scored": include_mom,
            "eligible": lf is not None or bf is not None,
        }
        if r["eligible"]:
            r["meeting_marks"] = latest_meetings * meet_pts
            r["upload_marks"] = scored_mom * upload_pts
            r["marks"] = r["meeting_marks"] + r["upload_marks"]
            r["overall_score"] = r["marks"]
            r["performance_score"] = r["marks"]
            r["improvement"] = (
                latest_meetings - base_meetings
                if bf is not None and lf is not None else None
            )
            r["improvement_marks"] = None
            r["improvement_score"] = None
        else:
            r.update(
                meeting_marks=None, upload_marks=None, marks=None, overall_score=None,
                performance_score=None, improvement=None, improvement_marks=None,
                improvement_score=None, rank=None, category="Not scored",
            )
        rows.append(r)

    elig = [r for r in rows if r["eligible"]]
    marks_vals = [r["marks"] for r in elig]
    mn, mx = (min(marks_vals), max(marks_vals)) if marks_vals else (0, 0)
    min_unit = next((r["unit"] for r in elig if r["marks"] == mn), None)
    max_unit = next((r["unit"] for r in elig if r["marks"] == mx), None)
    ordered = sorted(elig, key=lambda x: (-x["marks"], -x["meetings"], -x["mom_uploaded"], x["unit"]))
    # Competition rank (ties share rank; next rank skips) — matches Excel
    i = 0
    while i < len(ordered):
        j = i + 1
        while j < len(ordered) and ordered[j]["marks"] == ordered[i]["marks"]:
            j += 1
        rank = i + 1
        for k in range(i, j):
            ordered[k]["rank"] = rank
            ordered[k]["category"] = training_rank_category(rank, dp)
        i = j
    cohort = {
        "min_rate": mn, "max_rate": mx, "min_unit": min_unit, "max_unit": max_unit,
        "eligible": len(elig), "covered": len(rows), "weight": 1.0,
        "mom_scored": include_mom,
    }
    return rows, cohort


def _antf_trend(facts, unit_pairs, periods):
    out = []
    for period in periods or []:
        meetings = 0.0
        for unit, _rng in unit_pairs:
            fact = facts.get((unit, period)) or {}
            meetings += _antf_meetings(fact)
        out.append({"period": period, "meetings": meetings, "den": meetings, "num": 0})
    return out


def antf_detailed(data, periods, policy, unit, type_, base, latest, range_, category):
    """Overview payload for ANTF: KPIs, meeting trend, Maharashtra avg marks."""
    entry = (data or {}).get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    rows, _cohort = score_antf(facts, units, base, latest, policy)
    range_filter = set(_split_csv(range_))
    unit_filter = set(_split_csv(unit))
    cat_filter = set(_split_csv(category))
    selected = []
    for row in rows:
        if range_filter and row.get("range") not in range_filter:
            continue
        if unit_filter and row.get("unit") not in unit_filter:
            continue
        if cat_filter and row.get("category") not in cat_filter:
            continue
        selected.append(row)
    filtered = bool(range_filter or unit_filter or cat_filter)
    focus = selected if filtered else rows
    state_totals = totals("antf", rows)
    sel_totals = totals("antf", focus)
    focus_pairs = [(r["unit"], r.get("range") or "") for r in focus]
    all_pairs = list(units)
    improved = sum(1 for r in focus if r.get("improvement") is not None and r["improvement"] > 0)
    compared = sum(1 for r in focus if r.get("improvement") is not None)
    needing = sum(1 for r in focus if r.get("category") in ("Needs Improvement", "Low Performer"))
    ranked = [r for r in focus if r.get("rank") is not None]
    top = min(ranked, key=lambda r: r["rank"]) if ranked else None
    return {
        "type": type_,
        "base": base,
        "latest": latest,
        "mom_scored": bool(_cohort.get("mom_scored")),
        "kpis": {
            "base_meetings": sel_totals.get("base_den"),
            "latest_meetings": sel_totals.get("latest_den") or sel_totals.get("total_meetings"),
            "mom_uploaded": sel_totals.get("total_mom_uploaded"),
            "total_marks": sel_totals.get("total_marks"),
            "avg_marks": sel_totals.get("avg_marks"),
            "selection_score": sel_totals.get("avg_overall_score"),
            "maharashtra_overall_score": state_totals.get("avg_overall_score") or state_totals.get("avg_marks"),
            "units_improved": improved,
            "units_compared": compared,
            "units_needing_attention": needing,
            "scored_unit_count": sel_totals.get("scored_count"),
            "unit_count": sel_totals.get("unit_count"),
            "top_unit": top["unit"] if top else None,
            "top_rank": top["rank"] if top else None,
            "improvement": sel_totals.get("improvement"),
        },
        "unit_trend": _antf_trend(facts, focus_pairs, periods),
        "state_trend": _antf_trend(facts, all_pairs, periods),
    }


def score_hsp(facts, units, base, latest, policy):
    """HSP Chart/Explanation: inverted min-max performance on accidents+killed + reduction improvement.

    Base vs Latest: Overall = perf_weight × Performance + (1 − perf_weight) × Improvement.
    Selected period (base == latest): no improvement term — Overall = Performance.
    """
    dp = policy.get("hsp") or DEFAULT_POLICY["hsp"]
    w = float(dp.get("perf_weight", 0.7))
    aw = float(dp.get("accident_perf_weight", 0.3))
    kw = float(dp.get("killed_perf_weight", 0.7))
    aiw = float(dp.get("accident_imp_weight", 0.2))
    kiw = float(dp.get("killed_imp_weight", 0.7))
    same_period = base == latest
    rows = []
    for unit, rng in units:
        bf, lf = facts.get((unit, base)), facts.get((unit, latest))
        ba = (bf.get("accidents") if bf and bf.get("accidents") is not None else (bf.get("den", 0) if bf else 0)) or 0
        bk = (bf.get("killed") if bf and bf.get("killed") is not None else (bf.get("num", 0) if bf else 0)) or 0
        bi = (bf.get("injured") if bf and bf.get("injured") is not None else (bf.get("beyond", 0) if bf else 0)) or 0
        la = (lf.get("accidents") if lf and lf.get("accidents") is not None else (lf.get("den", 0) if lf else 0)) or 0
        lk = (lf.get("killed") if lf and lf.get("killed") is not None else (lf.get("num", 0) if lf else 0)) or 0
        li = (lf.get("injured") if lf and lf.get("injured") is not None else (lf.get("beyond", 0) if lf else 0)) or 0
        # Selected period only needs latest facts; Base vs Latest needs both.
        eligible = lf is not None if same_period else (bf is not None and lf is not None)
        r = {
            "unit": unit, "range": _display_range(rng) if rng else "",
            "base_den": ba, "base_num": bk, "latest_den": la, "latest_num": lk,
            "base_accidents": ba, "base_killed": bk, "base_injured": bi,
            "latest_accidents": la, "latest_killed": lk, "latest_injured": li,
            "base_rate": rate(bk, ba), "latest_rate": rate(lk, la),
            "eligible": eligible,
        }
        if r["eligible"] and not same_period:
            r["accident_reduction_pct"] = None if ba == 0 else 100.0 * (ba - la) / ba
            r["killed_reduction_pct"] = None if bk == 0 else 100.0 * (bk - lk) / bk
            r["accident_improvement_marks"] = hsp_reduction_marks(ba, la)
            r["killed_improvement_marks"] = hsp_reduction_marks(bk, lk)
            r["improvement_score"] = (
                r["accident_improvement_marks"] * aiw + r["killed_improvement_marks"] * kiw
            )
            r["improvement"] = r["improvement_score"]
            r["improvement_marks"] = r["improvement_score"]
        elif r["eligible"]:
            r["accident_reduction_pct"] = None
            r["killed_reduction_pct"] = None
            r["accident_improvement_marks"] = None
            r["killed_improvement_marks"] = None
            r["improvement_score"] = None
            r["improvement"] = None
            r["improvement_marks"] = None
        else:
            r.update(
                accident_reduction_pct=None, killed_reduction_pct=None,
                accident_improvement_marks=None, killed_improvement_marks=None,
                improvement=None, improvement_marks=None, improvement_score=None,
                accident_perf_score=None, killed_perf_score=None, performance_score=None,
                overall_score=None, rank=None, category="Not scored",
            )
        rows.append(r)

    elig = [r for r in rows if r["eligible"]]
    acc_vals = [r["latest_accidents"] for r in elig]
    kill_vals = [r["latest_killed"] for r in elig]
    amin, amax = (min(acc_vals), max(acc_vals)) if acc_vals else (0, 0)
    kmin, kmax = (min(kill_vals), max(kill_vals)) if kill_vals else (0, 0)
    min_unit = next((r["unit"] for r in elig if r["latest_accidents"] == amin), None)
    max_unit = next((r["unit"] for r in elig if r["latest_accidents"] == amax), None)
    for r in elig:
        # Lower count = better → inverted min-max
        r["accident_perf_score"] = 0.0 if amax == amin else 100.0 * (amax - r["latest_accidents"]) / (amax - amin)
        r["killed_perf_score"] = 0.0 if kmax == kmin else 100.0 * (kmax - r["latest_killed"]) / (kmax - kmin)
        r["performance_score"] = r["accident_perf_score"] * aw + r["killed_perf_score"] * kw
        if same_period:
            r["overall_score"] = r["performance_score"]
        else:
            r["overall_score"] = r["performance_score"] * w + r["improvement_score"] * (1 - w)

    ordered = sorted(elig, key=lambda x: (-(x["overall_score"] or 0), x["unit"]))
    for i, r in enumerate(ordered, 1):
        r["rank"] = i
        r["category"] = hsp_rank_category(i, dp)
    cohort = {
        "min_rate": amin, "max_rate": amax, "min_unit": min_unit, "max_unit": max_unit,
        "min_killed": kmin, "max_killed": kmax,
        "eligible": len(elig), "covered": len(rows), "weight": w,
        "accident_weight": aw, "killed_weight": kw,
        "accident_imp_weight": aiw, "killed_imp_weight": kiw,
    }
    return rows, cohort


def _cyber_is_nodal(unit: str) -> bool:
    return "nodal" in str(unit or "").lower()


def _cyber_counts(f):
    if not f:
        return 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
    registered = f.get("registered") if f.get("registered") is not None else f.get("den", 0)
    detected = f.get("detected") if f.get("detected") is not None else f.get("num", 0)
    arrested = f.get("arrested") if f.get("arrested") is not None else f.get("beyond", 0)
    fraud = f.get("fraud_amt") or 0
    freeze = f.get("freeze_amt") or 0
    recover = f.get("recover_amt") or 0
    return (
        float(registered or 0), float(detected or 0), float(arrested or 0),
        float(fraud or 0), float(freeze or 0), float(recover or 0),
    )


def _cyber_cap_pct(num, den):
    if not den:
        return None
    return min(100.0, 100.0 * num / den)


def _cyber_minmax(values_by_unit: dict):
    vals = [v for v in values_by_unit.values() if v is not None]
    if not vals:
        return {u: None for u in values_by_unit}
    mn, mx = min(vals), max(vals)
    if mx == mn:
        return {u: (100.0 if v is not None else None) for u, v in values_by_unit.items()}
    return {
        u: (None if v is None else 100.0 * (v - mn) / (mx - mn))
        for u, v in values_by_unit.items()
    }


def _cyber_wavg(pairs):
    usable = [(s, w) for s, w in pairs if s is not None and w]
    total_w = sum(w for _, w in usable)
    if not total_w:
        return None
    return sum(s * w for s, w in usable) / total_w


def _cyber_period_grain(label: str) -> str:
    """Infer period grain from a cybercrime period label."""
    text = str(label or "").strip()
    if text.upper().startswith("YTD "):
        return "ytd"
    if "Jan-Mar" in text or "Apr-Jun" in text or "Jul-Sep" in text or "Oct-Dec" in text:
        return "quarterly"
    if "Jan-Jun" in text or "Jul-Dec" in text:
        return "half_yearly"
    if text.isdigit() and len(text) == 4:
        return "yearly"
    return "monthly"


def _cyber_effective_min_cases(base, latest, dp) -> float:
    """
    HTML uses ≥10 registered on the selected window. For Monthly/Quarterly/Half-yearly
    that window is much shorter than YTD, so scale the threshold down so the dashboard
    still ranks a usable cohort instead of collapsing to a handful of city units.
    """
    base_min = float(dp.get("min_cases", 10))
    grain = _cyber_period_grain(latest) or _cyber_period_grain(base)
    scale = {
        "monthly": 0.1,       # 10 → 1
        "quarterly": 0.3,     # 10 → 3
        "half_yearly": 0.5,   # 10 → 5
        "yearly": 1.0,
        "ytd": 1.0,
    }.get(grain, 1.0)
    return max(1.0, round(base_min * scale))


def _cyber_rank_category(rank: int, pool_size: int) -> str:
    """HTML v5-style quintiles over the ranked pool (Conviction category labels)."""
    if rank is None or pool_size <= 0:
        return "Not scored"
    # 0-based index → bucket 0..4
    idx = min(4, int((rank - 1) * 5 / pool_size))
    return CATEGORIES[idx]


def score_cybercrime(facts, units, base, latest, policy):
    """Financial fraud scoring: Detection/Freeze/Recovery 40/40/20.

    Base vs Latest: Overall = 70% performance + 30% improvement.
    Selected period (base == latest): no improvement term — Overall = Performance.
    """
    dp = policy.get("cybercrime") or DEFAULT_POLICY["cybercrime"]
    w = float(dp.get("perf_weight", 0.7))
    wd = float(dp.get("detection_weight", 0.4))
    wf = float(dp.get("freeze_weight", 0.4))
    wr = float(dp.get("recovery_weight", 0.2))
    same_period = base == latest
    min_cases = _cyber_effective_min_cases(base, latest, dp)
    rows = []
    for unit, rng in units:
        bf, lf = facts.get((unit, base)), facts.get((unit, latest))
        br, bd, ba, bfr, bfz, brc = _cyber_counts(bf)
        lr, ld, la, lfr, lfz, lrc = _cyber_counts(lf)
        base_dp = _cyber_cap_pct(bd, br)
        latest_dp = _cyber_cap_pct(ld, lr)
        base_fp = _cyber_cap_pct(bfz, bfr)
        latest_fp = _cyber_cap_pct(lfz, lfr)
        base_rp = _cyber_cap_pct(brc, bfr)
        latest_rp = _cyber_cap_pct(lrc, lfr)
        # Selected period only needs latest facts; Base vs Latest needs both.
        has_periods = lf is not None if same_period else (bf is not None and lf is not None)
        nodal = _cyber_is_nodal(unit)
        rank_eligible = (
            has_periods and not nodal and lr >= min_cases
        )
        r = {
            "unit": unit, "range": _display_range(rng) if rng else "",
            "base_den": br, "base_num": bd, "latest_den": lr, "latest_num": ld,
            "base_registered": br, "base_detected": bd, "base_arrested": ba,
            "latest_registered": lr, "latest_detected": ld, "latest_arrested": la,
            "base_fraud_amt": bfr, "base_freeze_amt": bfz, "base_recover_amt": brc,
            "latest_fraud_amt": lfr, "latest_freeze_amt": lfz, "latest_recover_amt": lrc,
            "base_detection_pct": base_dp, "latest_detection_pct": latest_dp,
            "base_freeze_pct": base_fp, "latest_freeze_pct": latest_fp,
            "base_recovery_pct": base_rp, "latest_recovery_pct": latest_rp,
            "base_rate": base_dp, "latest_rate": latest_dp,
            "eligible": has_periods,
            "rank_eligible": rank_eligible,
            "nodal": nodal,
        }
        if has_periods:
            if same_period:
                r["detection_pp_change"] = None
                r["freeze_pp_change"] = None
                r["recovery_pp_change"] = None
                r["improvement"] = None
            else:
                r["detection_pp_change"] = None if base_dp is None or latest_dp is None else latest_dp - base_dp
                r["freeze_pp_change"] = None if base_fp is None or latest_fp is None else latest_fp - base_fp
                r["recovery_pp_change"] = None if base_rp is None or latest_rp is None else latest_rp - base_rp
                r["improvement"] = r["detection_pp_change"]
            # Non-eligible units (nodal / below min cases) stay unscored but must keep rank keys.
            r.setdefault("rank", None)
            r.setdefault("category", "Not scored")
            r.setdefault("performance_score", None)
            r.setdefault("base_performance_score", None)
            r.setdefault("score_delta", None)
            r.setdefault("improvement_score", None)
            r.setdefault("overall_score", None)
        else:
            r.update(
                detection_pp_change=None, freeze_pp_change=None, recovery_pp_change=None,
                improvement=None, detection_perf_score=None, freeze_perf_score=None,
                recovery_perf_score=None, performance_score=None, base_performance_score=None,
                score_delta=None, improvement_score=None,
                improvement_marks=None, overall_score=None, rank=None, category="Not scored",
            )
        rows.append(r)

    pool = [r for r in rows if r.get("rank_eligible")]
    det_map = {r["unit"]: r.get("latest_detection_pct") for r in pool}
    frz_map = {r["unit"]: r.get("latest_freeze_pct") for r in pool}
    rec_map = {r["unit"]: r.get("latest_recovery_pct") for r in pool}
    det_n = _cyber_minmax(det_map)
    frz_n = _cyber_minmax(frz_map)
    rec_n = _cyber_minmax(rec_map)
    ddet_n = _cyber_minmax({r["unit"]: r.get("detection_pp_change") for r in pool})
    dfrz_n = _cyber_minmax({r["unit"]: r.get("freeze_pp_change") for r in pool})
    drec_n = _cyber_minmax({r["unit"]: r.get("recovery_pp_change") for r in pool})

    # Base-period performance uses the same 40/40/20 weights, scaled among pool units
    # in the base period (HTML Δ Score = latest perf − base perf).
    bdet_n = _cyber_minmax({r["unit"]: r.get("base_detection_pct") for r in pool})
    bfrz_n = _cyber_minmax({r["unit"]: r.get("base_freeze_pct") for r in pool})
    brec_n = _cyber_minmax({r["unit"]: r.get("base_recovery_pct") for r in pool})

    for r in pool:
        u = r["unit"]
        r["detection_perf_score"] = det_n.get(u)
        r["freeze_perf_score"] = frz_n.get(u)
        r["recovery_perf_score"] = rec_n.get(u)
        r["performance_score"] = _cyber_wavg([
            (r["detection_perf_score"], wd),
            (r["freeze_perf_score"], wf),
            (r["recovery_perf_score"], wr),
        ])
        r["base_performance_score"] = _cyber_wavg([
            (bdet_n.get(u), wd),
            (bfrz_n.get(u), wf),
            (brec_n.get(u), wr),
        ])
        if same_period:
            r["base_performance_score"] = None
            r["score_delta"] = None
            r["improvement_score"] = None
            r["improvement_marks"] = None
            r["overall_score"] = r["performance_score"]
        else:
            r["score_delta"] = (
                None if r["performance_score"] is None or r["base_performance_score"] is None
                else r["performance_score"] - r["base_performance_score"]
            )
            r["improvement_score"] = _cyber_wavg([
                (ddet_n.get(u), wd),
                (dfrz_n.get(u), wf),
                (drec_n.get(u), wr),
            ])
            r["improvement_marks"] = r["improvement_score"]
            if r["performance_score"] is None:
                r["overall_score"] = None
            elif r["improvement_score"] is None:
                r["overall_score"] = r["performance_score"]
            else:
                r["overall_score"] = r["performance_score"] * w + r["improvement_score"] * (1.0 - w)

    ordered = sorted(
        [r for r in pool if r.get("overall_score") is not None],
        key=lambda x: (-(x["overall_score"] or 0), x["unit"]),
    )
    pool_size = len(ordered)
    for i, r in enumerate(ordered, 1):
        r["rank"] = i
        r["category"] = _cyber_rank_category(i, pool_size)
    for r in rows:
        if r.get("rank") is None:
            r["rank"] = None
            r.setdefault("category", "Not scored")
            r.setdefault("performance_score", None)
            r.setdefault("base_performance_score", None)
            r.setdefault("score_delta", None)
            r.setdefault("improvement_score", None)
            r.setdefault("overall_score", None)

    det_vals = [v for v in det_map.values() if v is not None]
    cohort = {
        "min_rate": min(det_vals) if det_vals else None,
        "max_rate": max(det_vals) if det_vals else None,
        "eligible": len(pool),
        "covered": len(rows),
        "weight": w,
        "detection_weight": wd,
        "freeze_weight": wf,
        "recovery_weight": wr,
        "min_cases": min_cases,
        "period_grain": _cyber_period_grain(latest),
    }
    return rows, cohort


def _rate_at(facts, unit, period):
    f = facts.get((unit, period))
    return rate(f["num"], f["den"]) if f else None


def _state_rate(facts, units, period):
    den = sum(facts.get((u, period), {}).get("den", 0) for u, _ in units)
    num = sum(facts.get((u, period), {}).get("num", 0) for u, _ in units)
    return rate(num, den)


def _prev_ranks_for_window(domain, facts, units, prev_window, policy):
    if not prev_window:
        return {}, None
    prev_rows, _ = score_units(domain, facts, units, *prev_window, policy)
    return {r["unit"]: r["rank"] for r in prev_rows if r.get("rank") is not None}, prev_window


def _112_movement_from_monthly(monthly_facts, units, policy):
    """
    When the active grain has no prior window (e.g. half-yearly with 2 periods starting at index 0,
    or yearly with a single year), derive rank movement from half-yearly snapshots built from months.
    """
    try:
        from backend.period_grain import aggregate_112_facts
    except ModuleNotFoundError:
        from period_grain import aggregate_112_facts

    if not monthly_facts:
        return {}, None
    half_facts, half_periods = aggregate_112_facts(monthly_facts, "half_yearly")
    if len(half_periods) < 2:
        return {}, None
    # Previous = first half only; current = first→second half (same shape as a 2-period grain)
    prev_b, cur_b, cur_l = half_periods[-2], half_periods[-2], half_periods[-1]
    prev_rows, _ = score_units("emergency112", half_facts, units, prev_b, prev_b, policy)
    cur_rows, _ = score_units("emergency112", half_facts, units, cur_b, cur_l, policy)
    prev = {r["unit"]: r["rank"] for r in prev_rows if r.get("rank") is not None}
    cur = {r["unit"]: r["rank"] for r in cur_rows if r.get("rank") is not None}
    movement = {}
    for u, pr in prev.items():
        cr = cur.get(u)
        if cr is not None:
            movement[u] = pr - cr
    return movement, (prev_b, cur_l)


def _sparkline_count(domain, fact):
    """Primary count for Top/Bottom unit sparklines across the selected period span."""
    if not fact:
        return None
    if domain == "hsp":
        accidents, _killed, _injured = _hsp_counts(fact)
        return accidents
    if domain == "cybercrime":
        registered, _d, _a, _fr, _fz, _rc = _cyber_counts(fact)
        return registered
    if domain == "antf":
        if fact.get("meetings") is not None:
            return fact.get("meetings")
        return fact.get("den")
    if domain == "emergency112":
        if fact.get("responded") is not None:
            return fact.get("responded")
        return fact.get("den")
    # conviction / timeliness / training → numerator (convicted / within time / trained)
    if fact.get("num") is not None:
        return fact.get("num")
    return None


def enrich(domain, rows, data, types, type_, periods, base, latest, policy, monthly_facts=None):
    """Section A indicators: acquittal / pending, Session-JMFC gap, consistency, rank movement, workload share."""
    entry = data[type_]
    facts, units = entry["facts"], entry["units"]
    state_latest = sum(r["latest_den"] for r in rows)
    ib, il = periods.index(base), periods.index(latest)
    lo, hi = (ib, il) if ib <= il else (il, ib)
    spark_periods = periods[lo:hi + 1]
    prev, prev_window = {}, None
    movement_override = None
    if ib > 0 and il > 0:
        # Equal-span prior window (e.g. monthly Aug→Sep vs Jul→Aug)
        prev, prev_window = _prev_ranks_for_window(
            domain, facts, units, (periods[ib - 1], periods[il - 1]), policy,
        )
    elif ib == 0 and il > ib:
        # Coarse grains often start at the first bucket (half-yearly/yearly with 2 periods).
        # Compare ranks from a base-only snapshot vs the current base→latest window.
        prev, prev_window = _prev_ranks_for_window(domain, facts, units, (base, base), policy)
    elif domain == "emergency112" and ib == il:
        # Single period (typical yearly with one calendar year) — fall back to half-year movement
        movement_override, prev_window = _112_movement_from_monthly(monthly_facts or facts, units, policy)
    jmfc, session = (data.get(types[0]), data.get(types[1])) if len(types) >= 2 else (None, None)
    for r in rows:
        u = r["unit"]
        r["workload_share"] = 100.0 * r["latest_den"] / state_latest if state_latest else None
        r["sparkline"] = [_sparkline_count(domain, facts.get((u, p))) for p in spark_periods]
        r["sparkline_periods"] = list(spark_periods)
        if domain == "emergency112":
            vals = []
            for p in periods:
                f = facts.get((u, p))
                if f and f.get("pct_100m") is not None:
                    vals.append(f["pct_100m"])
        else:
            vals = [v for v in (_rate_at(facts, u, p) for p in periods) if v is not None]
        r["volatility"] = pstdev(vals) if len(vals) > 1 else None
        if movement_override is not None:
            move = movement_override.get(u)
            r["prev_rank"] = None if move is None else (r["rank"] + move if r.get("rank") is not None else None)
            r["rank_movement"] = move
        else:
            r["prev_rank"] = prev.get(u)
            r["rank_movement"] = (
                r["prev_rank"] - r["rank"]
                if r.get("prev_rank") is not None and r.get("rank") is not None
                else None
            )
        if domain == "conviction":
            r["base_acquittal_rate"] = None if r["base_rate"] is None else 100 - r["base_rate"]
            r["latest_acquittal_rate"] = None if r["latest_rate"] is None else 100 - r["latest_rate"]
            sr = _rate_at(session["facts"], u, latest) if session else None
            jr = _rate_at(jmfc["facts"], u, latest) if jmfc else None
            r["session_rate"], r["jmfc_rate"] = sr, jr
            r["session_jmfc_gap"] = sr - jr if sr is not None and jr is not None else None
        elif domain == "timeliness":
            for k in ("base", "latest"):
                pend = max(r[f"{k}_den"] - r[f"{k}_num"] - r[f"{k}_beyond"], 0)
                r[f"{k}_pending"] = pend
                r[f"{k}_pending_rate"] = rate(pend, r[f"{k}_den"])
    extras = {"prev_window": prev_window}
    if domain == "conviction" and jmfc and session:
        s_rate, j_rate = _state_rate(session["facts"], session["units"], latest), _state_rate(jmfc["facts"], jmfc["units"], latest)
        extras.update(state_session_rate=s_rate, state_jmfc_rate=j_rate,
                      state_session_jmfc_gap=s_rate - j_rate if s_rate is not None and j_rate is not None else None)
    if domain == "emergency112" and rows:
        bt = [r["base_total_sec"] for r in rows if r.get("base_total_sec") is not None]
        lt = [r["latest_total_sec"] for r in rows if r.get("latest_total_sec") is not None]
        extras.update(
            state_base_total_sec=(sum(bt) / len(bt) if bt else None),
            state_latest_total_sec=(sum(lt) / len(lt) if lt else None),
        )
    return extras


def combined_weights(policy):
    """Equal-share weights for Overview DISHA domains (includes Cyber, excludes ANTF)."""
    keys = ("conviction", "timeliness", "emergency112", "hsp", "training", "cybercrime")
    cw = policy.get("combined_weights") or {}
    if all(k in cw for k in keys):
        return {k: float(cw[k]) for k in keys}
    # Migrate older ANTF-based combined_weights to the DISHA six.
    if all(k in cw for k in ("conviction", "timeliness", "emergency112", "hsp", "training", "antf")):
        return {k: 1.0 / 6.0 for k in keys}
    # Legacy single conviction weight → split remainder equally
    w = float(policy.get("combined_weight", 0.5))
    rem = (1.0 - w) / 5.0
    return {
        "conviction": w, "timeliness": rem, "emergency112": rem,
        "hsp": rem, "training": rem, "cybercrime": rem,
    }


def _norm_unit(name: str) -> str:
    return " ".join(str(name or "").upper().replace("-", " ").replace(",", " ").split())


def _index_by_map(rows, unit_map):
    idx = {_norm_unit(r["unit"]): r for r in rows}
    for src, dst in unit_map.items():
        row = next((r for r in rows if _norm_unit(r["unit"]) == _norm_unit(dst)), None)
        if row:
            idx[_norm_unit(src)] = row
    return idx


def combine(conv_rows, tim_rows, e112_rows, training_rows, cyber_rows, hsp_rows,
            unit_map, unit_map_112, unit_map_training, unit_map_cyber, unit_map_hsp, policy):
    """Combined index aligned with Overview DISHA (six domains, Cyber instead of ANTF).

    Score is the weighted mean of whichever domain overall scores exist for the unit
    (omit-null), matching Overview DISHA gauge behaviour.
    """
    weights = combined_weights(policy)
    tim = _index_by_map(tim_rows, {k: v for k, v in unit_map.items()})
    # timeliness map values are uppercase names already used as lookup
    for c_unit, t_name in unit_map.items():
        row = next((r for r in tim_rows if _norm_unit(r["unit"]) == _norm_unit(t_name)), None)
        if row:
            tim[_norm_unit(c_unit)] = row
            tim[_norm_unit(t_name)] = row
    e112 = _index_by_map(e112_rows, unit_map_112)
    train = _index_by_map(training_rows, unit_map_training)
    cyber = _index_by_map(cyber_rows, unit_map_cyber)
    hsp = _index_by_map(hsp_rows, unit_map_hsp)
    out = []
    for c in conv_rows:
        t = tim.get(_norm_unit(unit_map.get(c["unit"], c["unit"].upper()))) or tim.get(_norm_unit(c["unit"]))
        e = e112.get(_norm_unit(unit_map_112.get(c["unit"], c["unit"]))) or e112.get(_norm_unit(c["unit"]))
        tr = train.get(_norm_unit(unit_map_training.get(c["unit"], c["unit"]))) or train.get(_norm_unit(c["unit"]))
        cy = cyber.get(_norm_unit(unit_map_cyber.get(c["unit"], c["unit"]))) or cyber.get(_norm_unit(c["unit"]))
        h = hsp.get(_norm_unit(unit_map_hsp.get(c["unit"], c["unit"]))) or hsp.get(_norm_unit(c["unit"]))
        row = {
            "unit": c["unit"], "range": c["range"],
            "conviction_score": c["overall_score"], "conviction_rank": c["rank"],
            "timeliness_unit": t["unit"] if t else None,
            "timeliness_score": t["overall_score"] if t else None,
            "timeliness_rank": t["rank"] if t else None,
            "emergency112_unit": e["unit"] if e else None,
            "emergency112_score": e["overall_score"] if e else None,
            "emergency112_rank": e["rank"] if e else None,
            "hsp_unit": h["unit"] if h else None,
            "hsp_score": h["overall_score"] if h else None,
            "hsp_rank": h["rank"] if h else None,
            "training_unit": tr["unit"] if tr else None,
            "training_score": tr["overall_score"] if tr else None,
            "training_rank": tr["rank"] if tr else None,
            "cybercrime_unit": cy["unit"] if cy else None,
            "cybercrime_score": cy["overall_score"] if cy else None,
            "cybercrime_rank": cy["rank"] if cy else None,
        }
        parts = []
        for key, score_key in (
            ("conviction", "conviction_score"), ("timeliness", "timeliness_score"),
            ("emergency112", "emergency112_score"), ("hsp", "hsp_score"),
            ("training", "training_score"), ("cybercrime", "cybercrime_score"),
        ):
            if row[score_key] is not None:
                parts.append((weights[key], row[score_key]))
        if parts:
            total_w = sum(w for w, _ in parts)
            row["combined_score"] = sum(w * s for w, s in parts) / total_w if total_w else None
        else:
            row["combined_score"] = None
        out.append(row)
    scored = sorted([r for r in out if r["combined_score"] is not None], key=lambda r: -r["combined_score"])
    for i, r in enumerate(scored, 1):
        r["rank"], r["category"] = i, rank_category(i, policy)
    for r in out:
        r.setdefault("rank", None)
        r.setdefault("category", "Not scored")
    return out, weights


def totals(domain, rows):
    t = {k: sum(r[k] for r in rows) for k in ("base_den", "base_num", "latest_den", "latest_num")}
    if domain == "emergency112":
        br = sum(r.get("base_responded", 0) for r in rows)
        lr = sum(r.get("latest_responded", 0) for r in rows)
        t["base_responded"], t["latest_responded"] = br, lr
        t["base_rate"] = rate(t["base_num"], br or t["base_den"])
        t["latest_rate"] = rate(t["latest_num"], lr or t["latest_den"])
        bt = [r["base_total_sec"] for r in rows if r.get("base_total_sec") is not None]
        lt = [r["latest_total_sec"] for r in rows if r.get("latest_total_sec") is not None]
        t["base_total_sec"] = sum(bt) / len(bt) if bt else None
        t["latest_total_sec"] = sum(lt) / len(lt) if lt else None
        t["time_improvement_pct"] = (
            (t["base_total_sec"] - t["latest_total_sec"]) / t["base_total_sec"] * 100
            if t["base_total_sec"] else None
        )
    else:
        t["base_rate"] = rate(t["base_num"], t["base_den"])
        t["latest_rate"] = rate(t["latest_num"], t["latest_den"])
    t["improvement"] = (t["latest_rate"] - t["base_rate"]
                        if t["base_rate"] is not None and t["latest_rate"] is not None else None)
    if domain == "timeliness":
        t["base_beyond"] = sum(r["base_beyond"] for r in rows)
        t["latest_beyond"] = sum(r["latest_beyond"] for r in rows)
        t["base_beyond_rate"] = rate(t["base_beyond"], t["base_den"])
        t["latest_beyond_rate"] = rate(t["latest_beyond"], t["latest_den"])
        for k in ("base", "latest"):
            t[f"{k}_pending"] = max(t[f"{k}_den"] - t[f"{k}_num"] - t[f"{k}_beyond"], 0)
            t[f"{k}_pending_rate"] = rate(t[f"{k}_pending"], t[f"{k}_den"])
    elif domain == "conviction":
        t["base_acquittal_rate"] = None if t["base_rate"] is None else 100 - t["base_rate"]
        t["latest_acquittal_rate"] = None if t["latest_rate"] is None else 100 - t["latest_rate"]
    elif domain == "training":
        marks = [r["marks"] for r in rows if r.get("marks") is not None]
        t["avg_marks"] = sum(marks) / len(marks) if marks else None
        t["base_beyond"] = sum(r.get("base_beyond") or 0 for r in rows)
        t["latest_beyond"] = sum(r.get("latest_beyond") or 0 for r in rows)
    elif domain == "antf":
        t["total_meetings"] = sum(r.get("meetings") or r.get("latest_den") or 0 for r in rows)
        t["total_mom_uploaded"] = sum(r.get("mom_uploaded") or r.get("latest_num") or 0 for r in rows)
        marks = [r["marks"] for r in rows if r.get("marks") is not None]
        t["avg_marks"] = sum(marks) / len(marks) if marks else None
        t["total_marks"] = sum(marks) if marks else None
        t["improvement"] = (
            (t["latest_den"] - t["base_den"])
            if t.get("base_den") is not None and t.get("latest_den") is not None else None
        )
    elif domain == "hsp":
        t["total_accidents"] = sum(r.get("latest_accidents") or r.get("latest_den") or 0 for r in rows)
        t["total_killed"] = sum(r.get("latest_killed") or r.get("latest_num") or 0 for r in rows)
        t["total_injured"] = sum(r.get("latest_injured") or 0 for r in rows)
        t["base_accidents"] = sum(r.get("base_accidents") or r.get("base_den") or 0 for r in rows)
        t["base_killed"] = sum(r.get("base_killed") or r.get("base_num") or 0 for r in rows)
        t["base_injured"] = sum(r.get("base_injured") or 0 for r in rows)
    elif domain == "cybercrime":
        t["total_registered"] = sum(r.get("latest_registered") or r.get("latest_den") or 0 for r in rows)
        t["total_detected"] = sum(r.get("latest_detected") or r.get("latest_num") or 0 for r in rows)
        t["total_arrested"] = sum(r.get("latest_arrested") or 0 for r in rows)
        t["total_fraud_amt"] = sum(r.get("latest_fraud_amt") or 0 for r in rows)
        t["total_freeze_amt"] = sum(r.get("latest_freeze_amt") or 0 for r in rows)
        t["total_recover_amt"] = sum(r.get("latest_recover_amt") or 0 for r in rows)
        t["base_registered"] = sum(r.get("base_registered") or r.get("base_den") or 0 for r in rows)
        t["base_detected"] = sum(r.get("base_detected") or r.get("base_num") or 0 for r in rows)
        t["base_fraud_amt"] = sum(r.get("base_fraud_amt") or 0 for r in rows)
        t["base_freeze_amt"] = sum(r.get("base_freeze_amt") or 0 for r in rows)
        t["base_recover_amt"] = sum(r.get("base_recover_amt") or 0 for r in rows)
        t["latest_detection_pct"] = rate(t["total_detected"], t["total_registered"])
        t["base_detection_pct"] = rate(t["base_detected"], t["base_registered"])
        t["latest_freeze_pct"] = rate(t["total_freeze_amt"], t["total_fraud_amt"])
        t["base_freeze_pct"] = rate(t["base_freeze_amt"], t["base_fraud_amt"])
        t["latest_recovery_pct"] = rate(t["total_recover_amt"], t["total_fraud_amt"])
        t["base_recovery_pct"] = rate(t["base_recover_amt"], t["base_fraud_amt"])
    moved = [r.get("rank_movement") for r in rows if r.get("rank_movement") is not None]
    t["moved_up"] = sum(1 for m in moved if m > 0)
    t["moved_down"] = sum(1 for m in moved if m < 0)
    steady = sorted([r for r in rows if r.get("volatility") is not None], key=lambda r: r["volatility"])
    t["most_consistent"] = {"unit": steady[0]["unit"], "volatility": steady[0]["volatility"]} if steady else None
    scored = [r["overall_score"] for r in rows if r["overall_score"] is not None]
    t["avg_overall_score"] = sum(scored) / len(scored) if scored else None
    if domain == "cybercrime":
        deltas = [r["score_delta"] for r in rows if r.get("score_delta") is not None]
        t["avg_score_delta"] = sum(deltas) / len(deltas) if deltas else None
        perfs = [r["performance_score"] for r in rows if r.get("performance_score") is not None]
        t["avg_performance_score"] = sum(perfs) / len(perfs) if perfs else None
    t["unit_count"] = len(rows)
    t["scored_count"] = len(scored)
    return t


def _sum_period(facts_by_unit_period, units, period):
    den = num = 0.0
    for unit, rng in units:
        f = facts_by_unit_period.get((unit, period))
        if not f:
            continue
        den += f.get("den") or 0
        num += f.get("num") or 0
    return den, num


def _sum_period_full(facts_by_unit_period, units, period):
    den = num = beyond = 0.0
    for unit, rng in units:
        f = facts_by_unit_period.get((unit, period))
        if not f:
            continue
        den += f.get("den") or 0
        num += f.get("num") or 0
        beyond += f.get("beyond") or 0
    return den, num, beyond


def conviction_executive(data, rows, periods, base, latest, type_):
    """Statewide Executive Dashboard series (Conviction_Performance_Dashboards.xlsm)."""
    entry = data.get(type_) or {}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []

    period_trend = []
    for p in periods:
        den, num = _sum_period(facts, units, p)
        period_trend.append({
            "period": p,
            "trials": den,
            "convicted": num,
            "rate": rate(num, den),
        })

    range_map = {}
    for unit, rng in units:
        key = rng or "Unassigned"
        bucket = range_map.setdefault(key, {"base_den": 0.0, "base_num": 0.0, "latest_den": 0.0, "latest_num": 0.0})
        bf = facts.get((unit, base))
        lf = facts.get((unit, latest))
        if bf:
            bucket["base_den"] += bf.get("den") or 0
            bucket["base_num"] += bf.get("num") or 0
        if lf:
            bucket["latest_den"] += lf.get("den") or 0
            bucket["latest_num"] += lf.get("num") or 0
    range_rates = []
    for rng, b in range_map.items():
        br = rate(b["base_num"], b["base_den"])
        lr = rate(b["latest_num"], b["latest_den"])
        range_rates.append({
            "range": _display_range(rng),
            "base_rate": br,
            "latest_rate": lr,
        })
    range_rates.sort(key=lambda x: -(x["latest_rate"] if x["latest_rate"] is not None else -1))

    improved = [r for r in rows if r.get("improvement") is not None and r["improvement"] > 0]
    declined = [r for r in rows if r.get("improvement") is not None and r["improvement"] < 0]
    gains = sorted(improved, key=lambda r: -r["improvement"])[:3]
    drops = sorted(declined, key=lambda r: r["improvement"])[:3]
    movers = []
    for r in gains:
        movers.append({"unit": r["unit"], "improvement": r["improvement"], "side": "gain"})
    for r in drops:
        movers.append({"unit": r["unit"], "improvement": r["improvement"], "side": "decline"})

    court_types = [t for t in ("JMFC", "Session") if t in data]
    type_rates = []
    type_trial_share = []
    for ct in court_types:
        c_entry = data[ct]
        c_facts = c_entry.get("facts") or {}
        c_units = c_entry.get("units") or []
        bd, bn = _sum_period(c_facts, c_units, base)
        ld, ln = _sum_period(c_facts, c_units, latest)
        type_rates.append({
            "type": ct,
            "base_rate": rate(bn, bd),
            "latest_rate": rate(ln, ld),
        })
        type_trial_share.append({"type": ct, "trials": ld})

    tot = totals("conviction", rows)
    return {
        "type": type_,
        "base": base,
        "latest": latest,
        "unit_count": tot["unit_count"],
        "units_improved": len(improved),
        "kpis": {
            "latest_rate": tot["latest_rate"],
            "base_rate": tot["base_rate"],
            "improvement": tot["improvement"],
            "latest_trials": tot["latest_den"],
            "latest_convicted": tot["latest_num"],
            "base_trials": tot["base_den"],
            "base_convicted": tot["base_num"],
        },
        "period_trend": period_trend,
        "range_rates": range_rates,
        "movers": movers,
        "type_rates": type_rates,
        "type_trial_share": type_trial_share,
    }


def _period_rate_for_unit(facts, unit, period):
    f = facts.get((unit, period))
    if not f:
        return None, 0.0, 0.0
    den = f.get("den") or 0
    num = f.get("num") or 0
    return rate(num, den), den, num


def _norm_filter_key(name):
    return " ".join(str(name or "").strip().rstrip(".").lower().split())


def _csv_filter(raw, allowed):
    """Parse All / comma-separated filter into a list of allowed values (empty = All)."""
    if raw is None:
        return []
    if isinstance(raw, (list, tuple)):
        parts = [str(p).strip() for p in raw if str(p).strip()]
    else:
        s = str(raw).strip()
        if not s or s == "All":
            return []
        parts = [p.strip() for p in s.split(",") if p.strip()]
    allowed_set = set(allowed)
    by_norm = {_norm_filter_key(a): a for a in allowed}
    out = []
    seen = set()
    for p in parts:
        if p == "All":
            continue
        aliased = _display_range(p) if p else p
        hit = (
            aliased if aliased in allowed_set
            else p if p in allowed_set
            else by_norm.get(_norm_filter_key(aliased))
            or by_norm.get(_norm_filter_key(p))
        )
        if hit and hit not in seen:
            seen.add(hit)
            out.append(hit)
    return out


def _selection_label(selected, all_label="All"):
    if not selected:
        return all_label
    if len(selected) == 1:
        return selected[0]
    if len(selected) == 2:
        return f"{selected[0]}, {selected[1]}"
    return f"{selected[0]} +{len(selected) - 1}"


def _trend_overlay_series(sel_units, sel_ranges, unit_ranges):
    """Build Overview trend overlays: selected units + selected/parent ranges.

    Always emits one line per selected unit. Range lines are the union of:
    - ranges explicitly selected in the filter, and
    - each selected unit's parent range (so Unit + Range + Maharashtra always
      appear together when units are picked, even if the range filter is empty
      or failed to match).
    """
    series = []
    for i, u in enumerate(sel_units or []):
        series.append({"key": f"u{i}", "label": u, "kind": "unit", "id": u})
    range_ids = []
    seen = set()
    for r in list(sel_ranges or []):
        if r and r not in seen:
            seen.add(r)
            range_ids.append(r)
    for u in sel_units or []:
        r = (unit_ranges or {}).get(u) or ""
        if r and r not in seen:
            seen.add(r)
            range_ids.append(r)
    for i, r in enumerate(range_ids):
        series.append({
            "key": f"r{i}",
            "label": _display_range(r) or r,
            "kind": "range",
            "id": r,
        })
    return series


def conviction_detailed(data, periods, policy, unit, type_, base, latest, range_filter="All", category="All"):
    """Unit-level Detailed Dashboard series (Conviction_Performance_Dashboards.xlsm).

    ``unit`` / ``range_filter`` may be ``All``, a single name, or a comma-separated multi-select.
    ``category`` mirrors Unit rankings Rank category (``All`` or a rank band label).
    """
    type_ = type_ if type_ in data else (list(data.keys())[-1] if data else type_)
    entry = data.get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    unit_names = sorted({u for u, _ in units})
    ranges = sorted({_display_range(r) for _, r in units if r})
    unit_ranges = {u: (_display_range(r) if r else r) for u, r in units}
    category = category if category and category != "All" else "All"

    sel_units = _csv_filter(unit, unit_names)
    sel_ranges = _csv_filter(range_filter, ranges)
    single_unit = len(sel_units) == 1
    all_units = not sel_units
    unit_label = _selection_label(sel_units, "All")
    focus_pairs = units if all_units else [(u, r) for u, r in units if u in sel_units]
    unit_range = unit_ranges.get(sel_units[0], "") if single_unit else ""

    rows, _ = score_units("conviction", facts, units, base, latest, policy)
    row = next((r for r in rows if r["unit"] == sel_units[0]), None) if single_unit else None
    focus_rows = rows if all_units else [r for r in rows if r["unit"] in sel_units]
    # Range-only selection: scope KPIs to units in the chosen ranges.
    if sel_ranges and all_units:
        focus_rows = [r for r in rows if r.get("range") in sel_ranges]
    elif sel_ranges and sel_units:
        focus_rows = [r for r in focus_rows if r.get("range") in sel_ranges]
    if category != "All":
        focus_rows = [r for r in focus_rows if r.get("category") == category]
    focus_names = {r["unit"] for r in focus_rows}
    if not all_units or sel_ranges or category != "All":
        focus_pairs = [(u, r) for u, r in units if u in focus_names] if focus_names else []
    focus_tot = totals("conviction", focus_rows) if focus_rows else {}
    state = totals("conviction", rows)
    state_latest = state.get("latest_rate")
    state_base = state.get("base_rate")
    has_selection = bool(sel_units or sel_ranges)

    range_rows = [r for r in rows if r.get("range") == unit_range] if unit_range else []
    range_tot = totals("conviction", range_rows) if range_rows else {}

    trend_pairs = focus_pairs
    if sel_ranges:
        ranged = [(u, r) for u, r in trend_pairs if r in sel_ranges]
        if ranged:
            trend_pairs = ranged

    # Trend overlays: selected units + selected/parent ranges (+ Maharashtra on client).
    trend_series = _trend_overlay_series(sel_units, sel_ranges, unit_ranges)

    unit_trend = []
    for p in periods:
        sd, sn = _sum_period(facts, units, p)
        state_rate = rate(sn, sd)
        if single_unit and not sel_ranges:
            ur, ud, un = _period_rate_for_unit(facts, sel_units[0], p)
        else:
            ud, un = _sum_period(facts, trend_pairs, p)
            ur = rate(un, ud)
        point = {"period": p, "trials": ud, "convicted": un, "rate": ur, "state_rate": state_rate}
        for series in trend_series:
            key = series["key"]
            if series["kind"] == "unit":
                sr, std, stn = _period_rate_for_unit(facts, series["id"], p)
            else:
                pairs = [(u, r) for u, r in units if r == series["id"]]
                std, stn = _sum_period(facts, pairs, p)
                sr = rate(stn, std)
            point[key] = sr
            point[f"{key}_trials"] = std
            point[f"{key}_convicted"] = stn
        unit_trend.append(point)

    if single_unit:
        comparison = [
            {
                "label": sel_units[0],
                "base_rate": row.get("base_rate") if row else None,
                "latest_rate": row.get("latest_rate") if row else None,
            },
            {
                "label": _display_range(unit_range) or "Range",
                "base_rate": range_tot.get("base_rate"),
                "latest_rate": range_tot.get("latest_rate"),
            },
            {
                "label": "Statewide",
                "base_rate": state_base,
                "latest_rate": state_latest,
            },
        ]
    elif len(sel_units) > 1:
        # One Base/Latest bar group per selected unit (do not club into "Unit +N").
        comparison = []
        by_unit = {r["unit"]: r for r in rows}
        for u in sel_units:
            ur = by_unit.get(u) or {}
            comparison.append({
                "label": u,
                "base_rate": ur.get("base_rate"),
                "latest_rate": ur.get("latest_rate"),
            })
        comparison.append({
            "label": "Statewide",
            "base_rate": state_base,
            "latest_rate": state_latest,
        })
    elif len(sel_ranges) > 1:
        # One Base/Latest bar group per selected range.
        comparison = []
        for rng in sel_ranges:
            scoped = [r for r in rows if r.get("range") == rng]
            if category != "All":
                scoped = [r for r in scoped if r.get("category") == category]
            scoped_tot = totals("conviction", scoped) if scoped else {}
            comparison.append({
                "label": _display_range(rng) or rng,
                "base_rate": scoped_tot.get("base_rate"),
                "latest_rate": scoped_tot.get("latest_rate"),
            })
        comparison.append({
            "label": "Statewide",
            "base_rate": state_base,
            "latest_rate": state_latest,
        })
    else:
        comparison = [
            {
                "label": ("All units" if all_units and category == "All"
                          else (category if all_units else unit_label)),
                "base_rate": focus_tot.get("base_rate"),
                "latest_rate": focus_tot.get("latest_rate"),
            },
        ]
        if sel_ranges:
            scoped = [r for r in rows if r.get("range") in sel_ranges]
            if category != "All":
                scoped = [r for r in scoped if r.get("category") == category]
            scoped_tot = totals("conviction", scoped) if scoped else {}
            comparison.append({
                "label": _display_range(sel_ranges[0]) or sel_ranges[0],
                "base_rate": scoped_tot.get("base_rate"),
                "latest_rate": scoped_tot.get("latest_rate"),
            })
        if not all_units or category != "All":
            comparison.append({
                "label": "Statewide",
                "base_rate": state_base,
                "latest_rate": state_latest,
            })

    # Top scores follow selected ranges; if only units are picked, use those units' ranges.
    if sel_ranges:
        scope_rows = [r for r in rows if r.get("range") in sel_ranges]
        top_scores_scope = ",".join(_display_range(r) or r for r in sel_ranges)
    elif sel_units:
        unit_range_ids = {unit_ranges.get(u) for u in sel_units}
        unit_range_ids.discard(None)
        unit_range_ids.discard("")
        if unit_range_ids:
            scope_rows = [r for r in rows if r.get("range") in unit_range_ids]
            top_scores_scope = ",".join(
                _display_range(r) or r for r in sorted(unit_range_ids)
            )
        else:
            scope_rows = [r for r in rows if r["unit"] in sel_units]
            top_scores_scope = "selected units"
    else:
        scope_rows = list(rows)
        top_scores_scope = "statewide"
    if category != "All":
        scope_rows = [r for r in scope_rows if r.get("category") == category]
    scored_scope = [r for r in scope_rows if r.get("overall_score") is not None]
    top_scores = sorted(scored_scope, key=lambda r: -r["overall_score"])[:5]
    if sel_units:
        have = {r["unit"] for r in top_scores}
        extras = [r for r in scored_scope if r["unit"] in sel_units and r["unit"] not in have]
        if extras:
            top_scores = sorted(top_scores + extras, key=lambda r: -r["overall_score"])[:8]
    top_scores = [
        {"unit": r["unit"], "rank": r.get("rank"), "overall_score": r["overall_score"], "label": f"#{r.get('rank')}  {r['unit']}"}
        for r in top_scores
    ]

    court_rates = []
    for ct in [t for t in ("JMFC", "Session") if t in data]:
        c_entry = data[ct] or {}
        c_facts = c_entry.get("facts") or {}
        c_units = c_entry.get("units") or units
        if single_unit:
            c_focus = [(u, r) for u, r in c_units if u == sel_units[0]]
            br, _, _ = _period_rate_for_unit(c_facts, sel_units[0], base)
            lr, ld, ln = _period_rate_for_unit(c_facts, sel_units[0], latest)
        else:
            focus_names = {u for u, _ in focus_pairs}
            c_focus = [(u, r) for u, r in c_units if u in focus_names] if focus_names else c_units
            bd, bn = _sum_period(c_facts, c_focus, base)
            ld, ln = _sum_period(c_facts, c_focus, latest)
            br, lr = rate(bn, bd), rate(ln, ld)
        court_rates.append({
            "type": ct,
            "base_rate": br,
            "latest_rate": lr,
            "latest_trials": ld,
            "latest_convicted": ln,
        })

    w = float((policy.get("conviction") or {}).get("perf_weight", 0.7))
    if single_unit:
        perf = (row or {}).get("performance_score")
        imp_score = (row or {}).get("improvement_score")
        perf_points = None if perf is None else perf * w
        imp_points = None if imp_score is None else imp_score * (1.0 - w)
        unit_latest = (row or {}).get("latest_rate")
        unit_base = (row or {}).get("base_rate")
        improvement = (row or {}).get("improvement")
        gap_to_state = (
            unit_latest - state_latest
            if unit_latest is not None and state_latest is not None else None
        )
        latest_trials = (row or {}).get("latest_den")
        latest_convicted = (row or {}).get("latest_num")
        base_trials = (row or {}).get("base_den")
        base_convicted = (row or {}).get("base_num")
        rank = (row or {}).get("rank")
        unit_category = (row or {}).get("category")
        overall = (row or {}).get("overall_score")
    else:
        perf = imp_score = perf_points = imp_points = None
        unit_latest = focus_tot.get("latest_rate")
        unit_base = focus_tot.get("base_rate")
        improvement = focus_tot.get("improvement")
        gap_to_state = (
            None if not has_selection else (
                unit_latest - state_latest
                if unit_latest is not None and state_latest is not None else None
            )
        )
        latest_trials = focus_tot.get("latest_den")
        latest_convicted = focus_tot.get("latest_num")
        base_trials = focus_tot.get("base_den")
        base_convicted = focus_tot.get("base_num")
        rank = unit_category = overall = None

    # Statewide mean of unit overall scores — benchmark for “Unit Improved”.
    mh_overall = state.get("avg_overall_score")
    scored_focus = [r for r in focus_rows if r.get("overall_score") is not None]
    scored_state = [r for r in rows if r.get("overall_score") is not None]
    state_improved_names = sorted(
        r["unit"] for r in scored_state
        if mh_overall is not None and r["overall_score"] > mh_overall
    )
    state_units_improved = len(state_improved_names) if mh_overall is not None else None
    focus_improved_names = sorted(
        r["unit"] for r in scored_focus
        if mh_overall is not None and r["overall_score"] > mh_overall
    )
    units_improved = len(focus_improved_names) if mh_overall is not None else None
    selection_avg_score = (
        None if not scored_focus else
        sum(r["overall_score"] for r in scored_focus) / len(scored_focus)
    )

    score_points = [
        {
            "component": "Relative conviction rate",
            "earned": perf_points,
            "remaining": None if perf_points is None else max(0.0, 100.0 * w - perf_points),
            "maximum": 100.0 * w,
        },
        {
            "component": "Rate improvement",
            "earned": imp_points,
            "remaining": None if imp_points is None else max(0.0, 100.0 * (1.0 - w) - imp_points),
            "maximum": 100.0 * (1.0 - w),
        },
    ]

    state_kpis = {
        "latest_rate": state_latest,
        "base_rate": state_base,
        "improvement": state.get("improvement"),
        "gap_to_state": None,
        "latest_trials": state.get("latest_den"),
        "latest_convicted": state.get("latest_num"),
        "base_trials": state.get("base_den"),
        "base_convicted": state.get("base_num"),
        "rank": None,
        "category": None,
        "overall_score": None,
        "performance_score": None,
        "improvement_score": None,
        "maharashtra_overall_score": mh_overall,
        "selection_overall_score": mh_overall,
        "units_improved": state_units_improved,
        "units_improved_names": state_improved_names,
        "scored_unit_count": len(scored_state),
    }

    return {
        "unit": unit_label if all_units and not sel_ranges else (
            ",".join(sel_units) if sel_units else _selection_label(
                [_display_range(r) or r for r in sel_ranges], "All"
            )
        ),
        "units_selected": sel_units,
        "selection_mode": (
            "single" if single_unit else ("all" if not has_selection else "multi")
        ),
        "range": unit_range,
        "type": type_,
        "base": base,
        "latest": latest,
        "range_filter": "All" if not sel_ranges else ",".join(sel_ranges),
        "ranges_selected": sel_ranges,
        "category": category,
        "units": unit_names,
        "ranges": ranges,
        "unit_ranges": unit_ranges,
        "kpis": {
            "latest_rate": unit_latest,
            "base_rate": unit_base,
            "improvement": improvement,
            "gap_to_state": gap_to_state,
            "latest_trials": latest_trials,
            "latest_convicted": latest_convicted,
            "base_trials": base_trials,
            "base_convicted": base_convicted,
            "rank": rank,
            "category": unit_category,
            "overall_score": overall,
            "performance_score": perf,
            "improvement_score": imp_score,
            "maharashtra_overall_score": mh_overall,
            "selection_overall_score": overall if single_unit else selection_avg_score,
            "units_improved": units_improved,
            "units_improved_names": focus_improved_names,
            "scored_unit_count": len(scored_focus),
        },
        "state_kpis": state_kpis,
        "unit_trend": unit_trend,
        "trend_series": trend_series,
        "comparison": comparison,
        "top_scores": top_scores,
        "top_scores_scope": top_scores_scope,
        "court_rates": court_rates,
        "score_points": score_points,
        "state_rate": state_latest,
    }


def timeliness_executive(data, rows, periods, base, latest, type_):
    """Statewide Executive Dashboard series (Dashboard_60_90_Executive_and_Detailed.xlsm)."""
    entry = data.get(type_) or {}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []

    period_trend = []
    for p in periods:
        den, num, beyond = _sum_period_full(facts, units, p)
        period_trend.append({
            "period": p,
            "registered": den,
            "within": num,
            "beyond": beyond,
            "rate": rate(num, den),
            "beyond_rate": rate(beyond, den),
        })

    range_map = {}
    for unit, rng in units:
        key = rng or "Unassigned"
        bucket = range_map.setdefault(
            key, {"base_den": 0.0, "base_num": 0.0, "latest_den": 0.0, "latest_num": 0.0},
        )
        bf = facts.get((unit, base))
        lf = facts.get((unit, latest))
        if bf:
            bucket["base_den"] += bf.get("den") or 0
            bucket["base_num"] += bf.get("num") or 0
        if lf:
            bucket["latest_den"] += lf.get("den") or 0
            bucket["latest_num"] += lf.get("num") or 0
    range_rates = []
    for rng, b in range_map.items():
        range_rates.append({
            "range": _display_range(rng),
            "base_rate": rate(b["base_num"], b["base_den"]),
            "latest_rate": rate(b["latest_num"], b["latest_den"]),
        })
    range_rates.sort(key=lambda x: -(x["latest_rate"] if x["latest_rate"] is not None else -1))

    improved = [r for r in rows if r.get("improvement") is not None and r["improvement"] > 0]
    declined = [r for r in rows if r.get("improvement") is not None and r["improvement"] < 0]
    gains = sorted(improved, key=lambda r: -r["improvement"])[:3]
    drops = sorted(declined, key=lambda r: r["improvement"])[:3]
    movers = []
    for r in gains:
        movers.append({"unit": r["unit"], "improvement": r["improvement"], "side": "gain"})
    for r in drops:
        movers.append({"unit": r["unit"], "improvement": r["improvement"], "side": "decline"})

    deadline_types = [t for t in ("60 Day", "90 Day") if t in data]
    type_rates = []
    for ct in deadline_types:
        c_entry = data[ct]
        c_facts = c_entry.get("facts") or {}
        c_units = c_entry.get("units") or []
        bd, bn, _ = _sum_period_full(c_facts, c_units, base)
        ld, ln, _ = _sum_period_full(c_facts, c_units, latest)
        type_rates.append({
            "type": ct,
            "base_rate": rate(bn, bd),
            "latest_rate": rate(ln, ld),
        })

    late_units = sorted(
        [r for r in rows if (r.get("latest_beyond") or 0) > 0],
        key=lambda r: -(r.get("latest_beyond") or 0),
    )[:5]
    late_units = [{"unit": r["unit"], "beyond": r.get("latest_beyond") or 0} for r in late_units]

    tot = totals("timeliness", rows)
    return {
        "type": type_,
        "base": base,
        "latest": latest,
        "unit_count": tot["unit_count"],
        "units_improved": len(improved),
        "kpis": {
            "latest_rate": tot["latest_rate"],
            "base_rate": tot["base_rate"],
            "improvement": tot["improvement"],
            "latest_registered": tot["latest_den"],
            "latest_within": tot["latest_num"],
            "latest_beyond": tot["latest_beyond"],
            "latest_beyond_rate": tot.get("latest_beyond_rate"),
            "base_registered": tot["base_den"],
            "base_within": tot["base_num"],
            "base_beyond": tot["base_beyond"],
        },
        "period_trend": period_trend,
        "range_rates": range_rates,
        "movers": movers,
        "type_rates": type_rates,
        "late_units": late_units,
    }


def _period_counts_for_unit(facts, unit, period):
    f = facts.get((unit, period))
    if not f:
        return None, None, 0.0, 0.0, 0.0
    den = f.get("den") or 0
    num = f.get("num") or 0
    beyond = f.get("beyond") or 0
    return rate(num, den), rate(beyond, den), den, num, beyond


def timeliness_detailed(data, periods, policy, unit, type_, base, latest, range_filter="All", category="All"):
    """Unit-level Detailed Dashboard series (Dashboard_60_90_Executive_and_Detailed.xlsm)."""
    type_ = type_ if type_ in data else (list(data.keys())[-1] if data else type_)
    entry = data.get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    unit_names = sorted({u for u, _ in units})
    ranges = sorted({_display_range(r) for _, r in units if r})
    unit_ranges = {u: (_display_range(r) if r else r) for u, r in units}
    category = category if category and category != "All" else "All"

    sel_units = _csv_filter(unit, unit_names)
    sel_ranges = _csv_filter(range_filter, ranges)
    single_unit = len(sel_units) == 1
    all_units = not sel_units
    unit_label = _selection_label(sel_units, "All")
    focus_pairs = units if all_units else [(u, r) for u, r in units if u in sel_units]
    unit_range = unit_ranges.get(sel_units[0], "") if single_unit else ""

    rows, _ = score_units("timeliness", facts, units, base, latest, policy)
    row = next((r for r in rows if r["unit"] == sel_units[0]), None) if single_unit else None
    focus_rows = rows if all_units else [r for r in rows if r["unit"] in sel_units]
    if sel_ranges and all_units:
        focus_rows = [r for r in rows if r.get("range") in sel_ranges]
    elif sel_ranges and sel_units:
        focus_rows = [r for r in focus_rows if r.get("range") in sel_ranges]
    if category != "All":
        focus_rows = [r for r in focus_rows if r.get("category") == category]
    focus_names = {r["unit"] for r in focus_rows}
    if not all_units or sel_ranges or category != "All":
        focus_pairs = [(u, r) for u, r in units if u in focus_names]
    focus_tot = totals("timeliness", focus_rows) if focus_rows else {}
    state = totals("timeliness", rows)
    state_latest = state.get("latest_rate")
    state_base = state.get("base_rate")
    has_selection = bool(sel_units or sel_ranges)

    range_rows = [r for r in rows if r.get("range") == unit_range] if unit_range else []
    range_tot = totals("timeliness", range_rows) if range_rows else {}

    trend_pairs = focus_pairs
    if sel_ranges:
        ranged = [(u, r) for u, r in trend_pairs if r in sel_ranges]
        if ranged:
            trend_pairs = ranged

    # Trend overlays: selected units + selected/parent ranges (+ Maharashtra on client).
    trend_series = _trend_overlay_series(sel_units, sel_ranges, unit_ranges)

    unit_trend = []
    for p in periods:
        sd, sn, sb = _sum_period_full(facts, units, p)
        state_rate = rate(sn, sd)
        state_beyond_rate = rate(sb, sd)
        if single_unit and not sel_ranges:
            ur, ubr, ud, un, ubeyond = _period_counts_for_unit(facts, sel_units[0], p)
        else:
            ud, un, ubeyond = _sum_period_full(facts, trend_pairs, p)
            ur, ubr = rate(un, ud), rate(ubeyond, ud)
        point = {
            "period": p,
            "registered": ud,
            "within": un,
            "beyond": ubeyond,
            "rate": ur,
            "beyond_rate": ubr,
            "state_rate": state_rate,
            "state_beyond_rate": state_beyond_rate,
        }
        for series in trend_series:
            key = series["key"]
            if series["kind"] == "unit":
                sr, sbr, std, stn, stb = _period_counts_for_unit(facts, series["id"], p)
            else:
                pairs = [(u, r) for u, r in units if r == series["id"]]
                std, stn, stb = _sum_period_full(facts, pairs, p)
                sr, sbr = rate(stn, std), rate(stb, std)
            point[key] = sr
            point[f"{key}_beyond"] = sbr
            point[f"{key}_registered"] = std
            point[f"{key}_within"] = stn
            point[f"{key}_beyond_count"] = stb
        unit_trend.append(point)

    def _comparison_row(label, src):
        """Base/Latest within-time chargesheet counts (+ rates) for one comparison bar group."""
        return {
            "label": label,
            "base_within": src.get("base_num") if "base_num" in src else src.get("base_within"),
            "latest_within": src.get("latest_num") if "latest_num" in src else src.get("latest_within"),
            "base_registered": src.get("base_den") if "base_den" in src else src.get("base_registered"),
            "latest_registered": src.get("latest_den") if "latest_den" in src else src.get("latest_registered"),
            "base_rate": src.get("base_rate"),
            "latest_rate": src.get("latest_rate"),
        }

    state_cmp = {
        "base_num": state.get("base_num"),
        "latest_num": state.get("latest_num"),
        "base_den": state.get("base_den"),
        "latest_den": state.get("latest_den"),
        "base_rate": state_base,
        "latest_rate": state_latest,
    }

    if single_unit:
        comparison = [
            _comparison_row(sel_units[0], row or {}),
            _comparison_row(_display_range(unit_range) or "Range", {
                "base_num": range_tot.get("base_num"),
                "latest_num": range_tot.get("latest_num"),
                "base_den": range_tot.get("base_den"),
                "latest_den": range_tot.get("latest_den"),
                "base_rate": range_tot.get("base_rate"),
                "latest_rate": range_tot.get("latest_rate"),
            }),
            _comparison_row("Statewide", state_cmp),
        ]
    elif len(sel_units) > 1:
        # One Base/Latest bar group per selected unit (do not club into "Unit +N").
        comparison = []
        by_unit = {r["unit"]: r for r in rows}
        for u in sel_units:
            comparison.append(_comparison_row(u, by_unit.get(u) or {}))
        comparison.append(_comparison_row("Statewide", state_cmp))
    elif len(sel_ranges) > 1:
        comparison = []
        for rng in sel_ranges:
            scoped = [r for r in rows if r.get("range") == rng]
            if category != "All":
                scoped = [r for r in scoped if r.get("category") == category]
            scoped_tot = totals("timeliness", scoped) if scoped else {}
            comparison.append(_comparison_row(_display_range(rng) or rng, scoped_tot))
        comparison.append(_comparison_row("Statewide", state_cmp))
    else:
        comparison = [
            _comparison_row(
                ("All units" if all_units and category == "All"
                 else (category if all_units else unit_label)),
                focus_tot,
            ),
        ]
        if sel_ranges:
            scoped = [r for r in rows if r.get("range") in sel_ranges]
            if category != "All":
                scoped = [r for r in scoped if r.get("category") == category]
            scoped_tot = totals("timeliness", scoped) if scoped else {}
            comparison.append(_comparison_row(_display_range(sel_ranges[0]) or sel_ranges[0], scoped_tot))
        if not all_units or category != "All":
            comparison.append(_comparison_row("Statewide", state_cmp))

    # Top scores follow selected ranges; if only units are picked, use those units' ranges.
    if sel_ranges:
        scope_rows = [r for r in rows if r.get("range") in sel_ranges]
        top_scores_scope = ",".join(_display_range(r) or r for r in sel_ranges)
    elif sel_units:
        unit_range_ids = {unit_ranges.get(u) for u in sel_units}
        unit_range_ids.discard(None)
        unit_range_ids.discard("")
        if unit_range_ids:
            scope_rows = [r for r in rows if r.get("range") in unit_range_ids]
            top_scores_scope = ",".join(
                _display_range(r) or r for r in sorted(unit_range_ids)
            )
        else:
            scope_rows = [r for r in rows if r["unit"] in sel_units]
            top_scores_scope = "selected units"
    else:
        scope_rows = list(rows)
        top_scores_scope = "statewide"
    if category != "All":
        scope_rows = [r for r in scope_rows if r.get("category") == category]
    scored_scope = [r for r in scope_rows if r.get("overall_score") is not None]
    top_scores = sorted(scored_scope, key=lambda r: -r["overall_score"])[:5]
    # Keep selected units visible even when they fall outside the top 5 peers.
    if sel_units:
        have = {r["unit"] for r in top_scores}
        extras = [r for r in scored_scope if r["unit"] in sel_units and r["unit"] not in have]
        if extras:
            top_scores = sorted(top_scores + extras, key=lambda r: -r["overall_score"])[:8]
    top_scores = [
        {"unit": r["unit"], "rank": r.get("rank"), "overall_score": r["overall_score"],
         "label": f"#{r.get('rank')}  {r['unit']}"}
        for r in top_scores
    ]

    deadline_rates = []
    for ct in [t for t in ("60 Day", "90 Day") if t in data]:
        c_entry = data[ct] or {}
        c_facts = c_entry.get("facts") or {}
        c_units = c_entry.get("units") or units
        if single_unit:
            br, _, _, _, _ = _period_counts_for_unit(c_facts, sel_units[0], base)
            lr, _, ld, ln, lb = _period_counts_for_unit(c_facts, sel_units[0], latest)
        else:
            focus_names = {u for u, _ in focus_pairs}
            c_focus = [(u, r) for u, r in c_units if u in focus_names] if focus_names else c_units
            bd, bn, _ = _sum_period_full(c_facts, c_focus, base)
            ld, ln, lb = _sum_period_full(c_facts, c_focus, latest)
            br, lr = rate(bn, bd), rate(ln, ld)
        deadline_rates.append({
            "type": ct,
            "base_rate": br,
            "latest_rate": lr,
            "latest_registered": ld,
            "latest_within": ln,
            "latest_beyond": lb,
        })

    w = float((policy.get("timeliness") or {}).get("perf_weight", 0.7))
    if single_unit:
        perf = (row or {}).get("performance_score")
        imp_score = (row or {}).get("improvement_score")
        perf_points = None if perf is None else perf * w
        imp_points = None if imp_score is None else imp_score * (1.0 - w)
        unit_latest = (row or {}).get("latest_rate")
        unit_base = (row or {}).get("base_rate")
        improvement = (row or {}).get("improvement")
        beyond_change = (row or {}).get("beyond_change")
        gap_to_state = (
            unit_latest - state_latest
            if unit_latest is not None and state_latest is not None else None
        )
        latest_registered = (row or {}).get("latest_den")
        latest_within = (row or {}).get("latest_num")
        latest_beyond = (row or {}).get("latest_beyond")
        base_registered = (row or {}).get("base_den")
        base_within = (row or {}).get("base_num")
        base_beyond = (row or {}).get("base_beyond")
        latest_beyond_rate = (row or {}).get("latest_beyond_rate")
        base_beyond_rate = (row or {}).get("base_beyond_rate")
        rank = (row or {}).get("rank")
        unit_category = (row or {}).get("category")
        overall = (row or {}).get("overall_score")
    else:
        perf = imp_score = perf_points = imp_points = None
        unit_latest = focus_tot.get("latest_rate")
        unit_base = focus_tot.get("base_rate")
        improvement = focus_tot.get("improvement")
        beyond_change = None
        if focus_tot.get("latest_beyond_rate") is not None and focus_tot.get("base_beyond_rate") is not None:
            beyond_change = focus_tot["latest_beyond_rate"] - focus_tot["base_beyond_rate"]
        gap_to_state = (
            None if not has_selection else (
                unit_latest - state_latest
                if unit_latest is not None and state_latest is not None else None
            )
        )
        latest_registered = focus_tot.get("latest_den")
        latest_within = focus_tot.get("latest_num")
        latest_beyond = focus_tot.get("latest_beyond")
        base_registered = focus_tot.get("base_den")
        base_within = focus_tot.get("base_num")
        base_beyond = focus_tot.get("base_beyond")
        latest_beyond_rate = focus_tot.get("latest_beyond_rate")
        base_beyond_rate = focus_tot.get("base_beyond_rate")
        rank = unit_category = overall = None

    # Late-rate reduction is positive when beyond rate falls
    late_reduction = None if beyond_change is None else -beyond_change

    def _pending(reg, within, beyond):
        if reg is None:
            return None, None
        pend = max((reg or 0) - (within or 0) - (beyond or 0), 0)
        return pend, rate(pend, reg)

    latest_pending, latest_pending_rate = _pending(latest_registered, latest_within, latest_beyond)
    base_pending, base_pending_rate = _pending(base_registered, base_within, base_beyond)
    state_latest_pending, state_latest_pending_rate = _pending(
        state.get("latest_den"), state.get("latest_num"), state.get("latest_beyond"),
    )
    state_base_pending, state_base_pending_rate = _pending(
        state.get("base_den"), state.get("base_num"), state.get("base_beyond"),
    )
    state_beyond_change = None
    if state.get("latest_beyond_rate") is not None and state.get("base_beyond_rate") is not None:
        state_beyond_change = state["latest_beyond_rate"] - state["base_beyond_rate"]
    state_late_reduction = None if state_beyond_change is None else -state_beyond_change

    # Statewide Maharashtra score (mean of unit overall / perf / improvement scores).
    mh_overall = state.get("avg_overall_score")
    scored_all = [r for r in rows if r.get("overall_score") is not None]
    mh_perf = (
        sum(r["performance_score"] for r in scored_all) / len(scored_all)
        if scored_all else None
    )
    mh_imp = (
        sum(r["improvement_score"] for r in scored_all if r.get("improvement_score") is not None)
        / len([r for r in scored_all if r.get("improvement_score") is not None])
        if any(r.get("improvement_score") is not None for r in scored_all) else None
    )
    # Base-period performance only: Maharashtra base within-time % on the unit base-rate scale.
    base_rates = [r["base_rate"] for r in rows if r.get("base_rate") is not None]
    if state_base is not None and base_rates:
        bmn, bmx = min(base_rates), max(base_rates)
        mh_base_perf = 0.0 if bmx <= bmn else (state_base - bmn) / (bmx - bmn) * 100.0
    else:
        mh_base_perf = None

    # Unit Improved = units whose overall score is above Maharashtra average (Conviction Overview parity).
    scored_focus = [r for r in focus_rows if r.get("overall_score") is not None]
    scored_state = [r for r in rows if r.get("overall_score") is not None]
    state_improved_names = sorted(
        r["unit"] for r in scored_state
        if mh_overall is not None and r["overall_score"] > mh_overall
    )
    state_units_improved = len(state_improved_names) if mh_overall is not None else None
    focus_improved_names = sorted(
        r["unit"] for r in scored_focus
        if mh_overall is not None and r["overall_score"] > mh_overall
    )
    units_improved = len(focus_improved_names) if mh_overall is not None else None
    scored_unit_count = len(scored_focus)
    selection_avg_score = (
        None if not scored_focus else
        sum(r["overall_score"] for r in scored_focus) / len(scored_focus)
    )
    moved = [r for r in (focus_rows or rows) if r.get("improvement") is not None]
    units_declined = sum(1 for r in moved if r["improvement"] < 0)
    units_unchanged = sum(1 for r in moved if r["improvement"] == 0)
    units_above_mh_base = (
        sum(1 for r in moved if r.get("base_rate") is not None and state_base is not None and r["base_rate"] > state_base)
        if state_base is not None else None
    )

    score_points = [
        {
            "component": "Relative Within-Time rate",
            "earned": perf_points,
            "remaining": None if perf_points is None else max(0.0, 100.0 * w - perf_points),
            "maximum": 100.0 * w,
        },
        {
            "component": "Rate improvement",
            "earned": imp_points,
            "remaining": None if imp_points is None else max(0.0, 100.0 * (1.0 - w) - imp_points),
            "maximum": 100.0 * (1.0 - w),
        },
    ]

    state_kpis = {
        "latest_rate": state_latest,
        "base_rate": state_base,
        "improvement": state.get("improvement"),
        "late_reduction": state_late_reduction,
        "beyond_change": state_beyond_change,
        "gap_to_state": None,
        "latest_registered": state.get("latest_den"),
        "latest_within": state.get("latest_num"),
        "latest_beyond": state.get("latest_beyond"),
        "latest_beyond_rate": state.get("latest_beyond_rate"),
        "latest_pending": state_latest_pending,
        "latest_pending_rate": state_latest_pending_rate,
        "base_registered": state.get("base_den"),
        "base_within": state.get("base_num"),
        "base_beyond": state.get("base_beyond"),
        "base_beyond_rate": state.get("base_beyond_rate"),
        "base_pending": state_base_pending,
        "base_pending_rate": state_base_pending_rate,
        "rank": None,
        "category": None,
        "overall_score": None,
        "performance_score": None,
        "improvement_score": None,
        "maharashtra_overall_score": mh_overall,
        "maharashtra_performance_score": mh_perf,
        "maharashtra_improvement_score": mh_imp,
        "maharashtra_base_performance": mh_base_perf,
        "selection_overall_score": mh_overall,
        "units_improved": state_units_improved,
        "units_improved_names": state_improved_names,
        "units_declined": None,
        "units_unchanged": None,
        "scored_unit_count": len(scored_state),
        "units_above_maharashtra_base": None,
    }

    return {
        "unit": unit_label if all_units and not sel_ranges else (
            ",".join(sel_units) if sel_units else _selection_label(
                [_display_range(r) or r for r in sel_ranges], "All"
            )
        ),
        "units_selected": sel_units,
        "selection_mode": (
            "single" if single_unit else ("all" if not has_selection else "multi")
        ),
        "range": unit_range,
        "type": type_,
        "base": base,
        "latest": latest,
        "range_filter": "All" if not sel_ranges else ",".join(sel_ranges),
        "ranges_selected": sel_ranges,
        "category": category,
        "units": unit_names,
        "ranges": ranges,
        "unit_ranges": unit_ranges,
        "kpis": {
            "latest_rate": unit_latest,
            "base_rate": unit_base,
            "improvement": improvement,
            "late_reduction": late_reduction,
            "beyond_change": beyond_change,
            "gap_to_state": gap_to_state,
            "latest_registered": latest_registered,
            "latest_within": latest_within,
            "latest_beyond": latest_beyond,
            "latest_beyond_rate": latest_beyond_rate,
            "latest_pending": latest_pending,
            "latest_pending_rate": latest_pending_rate,
            "base_registered": base_registered,
            "base_within": base_within,
            "base_beyond": base_beyond,
            "base_beyond_rate": base_beyond_rate,
            "base_pending": base_pending,
            "base_pending_rate": base_pending_rate,
            "rank": rank,
            "category": unit_category,
            "overall_score": overall,
            "performance_score": perf,
            "improvement_score": imp_score,
            "maharashtra_overall_score": mh_overall,
            "maharashtra_performance_score": mh_perf,
            "maharashtra_improvement_score": mh_imp,
            "maharashtra_base_performance": mh_base_perf,
            "selection_overall_score": overall if single_unit else selection_avg_score,
            "units_improved": units_improved,
            "units_improved_names": focus_improved_names,
            "units_declined": units_declined,
            "units_unchanged": units_unchanged,
            "scored_unit_count": scored_unit_count,
            "units_above_maharashtra_base": units_above_mh_base,
        },
        "state_kpis": state_kpis,
        "unit_trend": unit_trend,
        "trend_series": trend_series,
        "comparison": comparison,
        "top_scores": top_scores,
        "top_scores_scope": top_scores_scope,
        "deadline_rates": deadline_rates,
        "score_points": score_points,
        "state_rate": state_latest,
    }


def _112_period_stats(facts, units, period):
    """Statewide / selection aggregates for one 112 period (Excel Executive helper)."""
    den = responded = closed = 0.0
    times = []
    for unit, _rng in units:
        f = facts.get((unit, period))
        if not f:
            continue
        den += f.get("den") or 0
        responded += f.get("responded") or 0
        closed += f.get("num") or 0
        if f.get("total_sec") is not None:
            times.append(f["total_sec"])
    mean_sec = sum(times) / len(times) if times else None
    return {
        "actionable": den,
        "responded": responded,
        "closed_100m": closed,
        "mean_sec": mean_sec,
        "mean_minutes": None if mean_sec is None else mean_sec / 60.0,
        "response_rate": rate(responded, den),
        # Excel: closures within 100m / actionable calls
        "closure_rate": rate(closed, den),
        # App scoring uses closed / responded for unit pct_100m
        "closure_rate_vs_responded": rate(closed, responded or den),
    }


def emergency112_executive(data, rows, periods, base, latest, type_="All"):
    """Statewide Executive Dashboard series (Dashboard_112_Executive_and_Detailed.xlsm)."""
    entry = data.get(type_) or data.get("All") or {}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []

    period_trend = []
    for p in periods:
        stats = _112_period_stats(facts, units, p)
        period_trend.append({"period": p, **stats})

    slowest = sorted(
        [r for r in rows if r.get("latest_total_sec") is not None],
        key=lambda r: -r["latest_total_sec"],
    )[:5]
    slowest_units = [{
        "unit": r["unit"],
        "base_minutes": None if r.get("base_total_sec") is None else r["base_total_sec"] / 60.0,
        "latest_minutes": None if r.get("latest_total_sec") is None else r["latest_total_sec"] / 60.0,
        "base_sec": r.get("base_total_sec"),
        "latest_sec": r.get("latest_total_sec"),
    } for r in slowest]

    with_delta = []
    for r in rows:
        if r.get("base_total_sec") is None or r.get("latest_total_sec") is None:
            continue
        saved = r["base_total_sec"] - r["latest_total_sec"]
        with_delta.append({"unit": r["unit"], "seconds_saved": saved})
    gains = sorted([x for x in with_delta if x["seconds_saved"] > 0], key=lambda x: -x["seconds_saved"])[:3]
    drops = sorted([x for x in with_delta if x["seconds_saved"] < 0], key=lambda x: x["seconds_saved"])[:3]
    movers = gains + drops

    tot = totals("emergency112", rows)
    base_stats = _112_period_stats(facts, units, base)
    latest_stats = _112_period_stats(facts, units, latest)
    seconds_saved = None
    if tot.get("base_total_sec") is not None and tot.get("latest_total_sec") is not None:
        seconds_saved = tot["base_total_sec"] - tot["latest_total_sec"]

    return {
        "type": type_,
        "base": base,
        "latest": latest,
        "unit_count": tot["unit_count"],
        "kpis": {
            "latest_actionable": latest_stats["actionable"],
            "base_actionable": base_stats["actionable"],
            "latest_responded": latest_stats["responded"],
            "base_responded": base_stats["responded"],
            "latest_response_rate": latest_stats["response_rate"],
            "latest_mean_sec": tot.get("latest_total_sec"),
            "base_mean_sec": tot.get("base_total_sec"),
            "seconds_saved": seconds_saved,
            "latest_closure_rate": latest_stats["closure_rate"],
            "latest_closed_100m": latest_stats["closed_100m"],
            "base_closed_100m": base_stats["closed_100m"],
            "latest_pct_100m": tot.get("latest_rate"),
            "base_pct_100m": tot.get("base_rate"),
        },
        "period_trend": period_trend,
        "slowest_units": slowest_units,
        "movers": movers,
    }


def emergency112_detailed(data, periods, policy, unit, type_, base, latest, range_filter="All", category="All"):
    """Unit-level Detailed Dashboard series (Dashboard_112_Executive_and_Detailed.xlsm)."""
    type_ = type_ if type_ in data else ("All" if "All" in data else (list(data.keys())[-1] if data else type_))
    entry = data.get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    unit_names = sorted({u for u, _ in units})
    ranges = sorted({_display_range(r) for _, r in units if r})
    unit_ranges = {u: (_display_range(r) if r else r) for u, r in units}
    category = category if category and category != "All" else "All"

    sel_units = _csv_filter(unit, unit_names)
    sel_ranges = _csv_filter(range_filter, ranges)
    single_unit = len(sel_units) == 1
    # Unit picks win; otherwise range picks; otherwise statewide.
    if sel_units:
        focus_pairs = [(u, r) for u, r in units if u in sel_units]
    elif sel_ranges:
        focus_pairs = [(u, r) for u, r in units if r in sel_ranges]
    else:
        focus_pairs = list(units)
    all_units = not sel_units and not sel_ranges
    unit_label = _selection_label(sel_units, "All")
    unit_range = unit_ranges.get(sel_units[0], "") if single_unit else ""
    focus_names = {u for u, _ in focus_pairs}

    rows, _ = score_units("emergency112", facts, units, base, latest, policy)
    row = next((r for r in rows if r["unit"] == sel_units[0]), None) if single_unit else None
    focus_rows = rows if all_units else [r for r in rows if r["unit"] in focus_names]
    if category != "All":
        focus_rows = [r for r in focus_rows if r.get("category") == category]
        focus_names = {r["unit"] for r in focus_rows}
        focus_pairs = [(u, r) for u, r in focus_pairs if u in focus_names]
    focus_tot = totals("emergency112", focus_rows) if focus_rows else {}
    state = totals("emergency112", rows)
    state_latest_sec = state.get("latest_total_sec")
    state_base_sec = state.get("base_total_sec")

    # Trend overlays: selected units + selected/parent ranges (+ Maharashtra on client).
    trend_series = _trend_overlay_series(sel_units, sel_ranges, unit_ranges)

    unit_trend = []
    for p in periods:
        state_stats = _112_period_stats(facts, units, p)
        if single_unit and not sel_ranges:
            f = facts.get((sel_units[0], p)) or {}
            den = f.get("den") or 0
            responded = f.get("responded") or 0
            closed = f.get("num") or 0
            mean_sec = f.get("total_sec")
            co_sec, do_sec, mdt_sec = f.get("co_sec"), f.get("do_sec"), f.get("mdt_sec")
            closure = rate(closed, den)
        else:
            sel_stats = _112_period_stats(facts, focus_pairs, p)
            den = sel_stats["actionable"]
            responded = sel_stats["responded"]
            closed = sel_stats["closed_100m"]
            mean_sec = sel_stats["mean_sec"]
            closure = sel_stats["closure_rate"]
            # component means across selection
            cos, dos, mdts = [], [], []
            for u, _ in focus_pairs:
                ff = facts.get((u, p))
                if not ff:
                    continue
                if ff.get("co_sec") is not None:
                    cos.append(ff["co_sec"])
                if ff.get("do_sec") is not None:
                    dos.append(ff["do_sec"])
                if ff.get("mdt_sec") is not None:
                    mdts.append(ff["mdt_sec"])
            co_sec = sum(cos) / len(cos) if cos else None
            do_sec = sum(dos) / len(dos) if dos else None
            mdt_sec = sum(mdts) / len(mdts) if mdts else None
        point = {
            "period": p,
            "actionable": den,
            "responded": responded,
            "closed_100m": closed,
            "mean_sec": mean_sec,
            "mean_minutes": None if mean_sec is None else mean_sec / 60.0,
            "state_minutes": state_stats["mean_minutes"],
            "closure_rate": closure,
            "state_closure_rate": state_stats["closure_rate"],
            "co_minutes": None if co_sec is None else co_sec / 60.0,
            "do_minutes": None if do_sec is None else do_sec / 60.0,
            "mdt_minutes": None if mdt_sec is None else mdt_sec / 60.0,
        }
        for series in trend_series:
            key = series["key"]
            if series["kind"] == "unit":
                ff = facts.get((series["id"], p)) or {}
                sec = ff.get("total_sec")
                point[key] = None if sec is None else sec / 60.0
                point[f"{key}_sec"] = sec
                u_den = ff.get("den") or 0
                u_closed = ff.get("num") or 0
                point[f"{key}_closure"] = rate(u_closed, u_den)
            else:
                pairs = [(u, r) for u, r in units if r == series["id"]]
                stats = _112_period_stats(facts, pairs, p)
                point[key] = stats["mean_minutes"]
                point[f"{key}_sec"] = stats["mean_sec"]
                point[f"{key}_closure"] = stats["closure_rate"]
        unit_trend.append(point)

    # Response components for base vs latest (Excel component chart)
    component_periods = []
    for label, period in (("Base", base), ("Latest", latest)):
        if single_unit:
            f = facts.get((sel_units[0], period)) or {}
            co_sec, do_sec, mdt_sec = f.get("co_sec"), f.get("do_sec"), f.get("mdt_sec")
        else:
            cos, dos, mdts = [], [], []
            for u, _ in focus_pairs:
                ff = facts.get((u, period))
                if not ff:
                    continue
                if ff.get("co_sec") is not None:
                    cos.append(ff["co_sec"])
                if ff.get("do_sec") is not None:
                    dos.append(ff["do_sec"])
                if ff.get("mdt_sec") is not None:
                    mdts.append(ff["mdt_sec"])
            co_sec = sum(cos) / len(cos) if cos else None
            do_sec = sum(dos) / len(dos) if dos else None
            mdt_sec = sum(mdts) / len(mdts) if mdts else None
        component_periods.append({
            "period": label,
            "co_minutes": None if co_sec is None else co_sec / 60.0,
            "do_minutes": None if do_sec is None else do_sec / 60.0,
            "mdt_minutes": None if mdt_sec is None else mdt_sec / 60.0,
        })

    scope_rows = rows if not sel_ranges else [r for r in rows if r.get("range") in sel_ranges]
    if category != "All":
        scope_rows = [r for r in scope_rows if r.get("category") == category]
    top_scores = sorted(
        [r for r in scope_rows if r.get("overall_score") is not None],
        key=lambda r: -r["overall_score"],
    )[:5]
    top_scores = [
        {"unit": r["unit"], "rank": r.get("rank"), "overall_score": r["overall_score"],
         "label": f"#{r.get('rank')}  {r['unit']}"}
        for r in top_scores
    ]

    dp = policy.get("emergency112") or DEFAULT_POLICY["emergency112"]
    w = float(dp.get("perf_weight", 0.7))
    tw = float(dp.get("time_weight", 0.7))
    pw = float(dp.get("pct_weight", 0.3))

    if single_unit and row:
        latest_mean = row.get("latest_total_sec")
        base_mean = row.get("base_total_sec")
        latest_response_rate = rate(row.get("latest_responded") or 0, row.get("latest_den") or 0)
        base_response_rate = rate(row.get("base_responded") or 0, row.get("base_den") or 0)
        latest_closure = rate(row.get("latest_num") or 0, row.get("latest_den") or 0)
        base_closure = rate(row.get("base_num") or 0, row.get("base_den") or 0)
        latest_closed = row.get("latest_num")
        base_closed = row.get("base_num")
        latest_responded = row.get("latest_responded")
        base_responded = row.get("base_responded")
        latest_actionable = row.get("latest_den")
        base_actionable = row.get("base_den")
        time_improvement_pct = row.get("time_improvement_pct")
        rank = row.get("rank")
        unit_category = row.get("category")
        overall = row.get("overall_score")
        perf_time = row.get("perf_time_score")
        perf_pct = row.get("perf_pct_score")
        time_imp = row.get("time_improvement_score")
        pct_imp = row.get("pct_improvement_score")
    else:
        latest_mean = focus_tot.get("latest_total_sec")
        base_mean = focus_tot.get("base_total_sec")
        latest_response_rate = rate(focus_tot.get("latest_responded") or 0, focus_tot.get("latest_den") or 0)
        base_response_rate = rate(focus_tot.get("base_responded") or 0, focus_tot.get("base_den") or 0)
        latest_closure = rate(focus_tot.get("latest_num") or 0, focus_tot.get("latest_den") or 0)
        base_closure = rate(focus_tot.get("base_num") or 0, focus_tot.get("base_den") or 0)
        latest_closed = focus_tot.get("latest_num")
        base_closed = focus_tot.get("base_num")
        latest_responded = focus_tot.get("latest_responded")
        base_responded = focus_tot.get("base_responded")
        latest_actionable = focus_tot.get("latest_den")
        base_actionable = focus_tot.get("base_den")
        time_improvement_pct = focus_tot.get("time_improvement_pct")
        rank = unit_category = overall = None
        perf_time = perf_pct = time_imp = pct_imp = None

    # Statewide mean overall score; Units faster = response time improved vs base.
    mh_overall = state.get("avg_overall_score")
    has_selection = bool(sel_units or sel_ranges)

    def _faster_bucket(src_rows):
        comparable = [
            r for r in src_rows
            if r.get("time_improvement_pct") is not None
            and r.get("base_total_sec") is not None
            and r.get("latest_total_sec") is not None
        ]
        faster_names = sorted(
            r["unit"] for r in comparable if r["time_improvement_pct"] > 0
        )
        slower = sum(1 for r in comparable if r["time_improvement_pct"] < 0)
        return faster_names, slower, len(comparable)

    state_faster_names, state_units_slower, state_scored_count = _faster_bucket(rows)
    focus_faster_names, units_slower, scored_unit_count = _faster_bucket(focus_rows)
    state_units_faster = len(state_faster_names)
    units_faster = len(focus_faster_names)
    scored_focus = [r for r in focus_rows if r.get("overall_score") is not None]
    selection_avg_score = (
        None if not scored_focus else
        sum(r["overall_score"] for r in scored_focus) / len(scored_focus)
    )

    score_points = [
        {
            "component": "Response-time performance",
            "earned": None if perf_time is None else perf_time * w * tw,
            "remaining": None if perf_time is None else max(0.0, 100.0 * w * tw - perf_time * w * tw),
            "maximum": 100.0 * w * tw,
        },
        {
            "component": "100m closure performance",
            "earned": None if perf_pct is None else perf_pct * w * pw,
            "remaining": None if perf_pct is None else max(0.0, 100.0 * w * pw - perf_pct * w * pw),
            "maximum": 100.0 * w * pw,
        },
        {
            "component": "Time improvement",
            "earned": None if time_imp is None else time_imp * (1.0 - w) * tw,
            "remaining": None if time_imp is None else max(0.0, 100.0 * (1.0 - w) * tw - time_imp * (1.0 - w) * tw),
            "maximum": 100.0 * (1.0 - w) * tw,
        },
        {
            "component": "100m closure improvement",
            "earned": None if pct_imp is None else pct_imp * (1.0 - w) * pw,
            "remaining": None if pct_imp is None else max(0.0, 100.0 * (1.0 - w) * pw - pct_imp * (1.0 - w) * pw),
            "maximum": 100.0 * (1.0 - w) * pw,
        },
    ]

    state_kpis = {
        "latest_mean_sec": state.get("latest_total_sec"),
        "base_mean_sec": state.get("base_total_sec"),
        "latest_response_rate": rate(state.get("latest_responded") or 0, state.get("latest_den") or 0),
        "base_response_rate": rate(state.get("base_responded") or 0, state.get("base_den") or 0),
        "latest_closure_rate": rate(state.get("latest_num") or 0, state.get("latest_den") or 0),
        "base_closure_rate": rate(state.get("base_num") or 0, state.get("base_den") or 0),
        "latest_closed_100m": state.get("latest_num"),
        "base_closed_100m": state.get("base_num"),
        "latest_responded": state.get("latest_responded"),
        "base_responded": state.get("base_responded"),
        "latest_actionable": state.get("latest_den"),
        "base_actionable": state.get("base_den"),
        "time_improvement_pct": state.get("time_improvement_pct"),
        "rank": None,
        "category": None,
        "overall_score": None,
        "maharashtra_overall_score": mh_overall,
        "selection_overall_score": mh_overall,
        "units_faster": state_units_faster,
        "units_faster_names": state_faster_names,
        "units_slower": state_units_slower,
        "scored_unit_count": state_scored_count,
        "state_latest_sec": state_latest_sec,
        "state_base_sec": state_base_sec,
    }

    return {
        "unit": (
            "All" if all_units
            else (",".join(sel_units) if sel_units else ",".join(
                _display_range(r) or r for r in sel_ranges
            ))
        ),
        "units_selected": sel_units,
        "selection_mode": (
            "single" if single_unit else ("all" if not has_selection else "multi")
        ),
        "range": unit_range,
        "type": type_,
        "base": base,
        "latest": latest,
        "range_filter": "All" if not sel_ranges else ",".join(sel_ranges),
        "ranges_selected": sel_ranges,
        "category": category,
        "units": unit_names,
        "ranges": ranges,
        "unit_ranges": unit_ranges,
        "trend_series": trend_series,
        "kpis": {
            "latest_mean_sec": latest_mean,
            "base_mean_sec": base_mean,
            "latest_response_rate": latest_response_rate,
            "base_response_rate": base_response_rate,
            "latest_closure_rate": latest_closure,
            "base_closure_rate": base_closure,
            "latest_closed_100m": latest_closed,
            "base_closed_100m": base_closed,
            "latest_responded": latest_responded,
            "base_responded": base_responded,
            "latest_actionable": latest_actionable,
            "base_actionable": base_actionable,
            "time_improvement_pct": time_improvement_pct,
            "rank": rank,
            "category": unit_category,
            "overall_score": overall,
            "maharashtra_overall_score": mh_overall,
            "selection_overall_score": overall if single_unit else selection_avg_score,
            "units_faster": units_faster,
            "units_faster_names": focus_faster_names,
            "units_slower": units_slower,
            "scored_unit_count": scored_unit_count,
            "state_latest_sec": state_latest_sec,
            "state_base_sec": state_base_sec,
        },
        "state_kpis": state_kpis,
        "unit_trend": unit_trend,
        "component_periods": component_periods,
        "top_scores": top_scores,
        "score_points": score_points,
    }


def _hsp_counts(f):
    if not f:
        return 0.0, 0.0, 0.0
    accidents = f.get("accidents") if f.get("accidents") is not None else f.get("den", 0)
    killed = f.get("killed") if f.get("killed") is not None else f.get("num", 0)
    injured = f.get("injured") if f.get("injured") is not None else f.get("beyond", 0)
    return (accidents or 0), (killed or 0), (injured or 0)


def _hsp_period_stats(facts, units, period):
    accidents = killed = injured = 0.0
    for unit, _rng in units:
        a, k, i = _hsp_counts(facts.get((unit, period)))
        accidents += a
        killed += k
        injured += i
    return {
        "accidents": accidents,
        "killed": killed,
        "injured": injured,
        "fatality_per_100": (100.0 * killed / accidents) if accidents else None,
    }


def _hsp_calendar_key(period):
    parts = str(period or "").rsplit(" ", 1)
    if len(parts) == 2 and parts[1].isdigit():
        return parts[0], int(parts[1])
    return str(period or ""), None


def _pct_change(latest, base):
    if base in (None, 0) or latest is None:
        return None
    return 100.0 * (latest - base) / base


def hsp_executive(data, rows, periods, base, latest, type_="All"):
    """Statewide Executive Dashboard series (HSP_Executive_and_Detailed_Dashboards.xlsm)."""
    entry = data.get(type_) or data.get("All") or {}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []

    period_trend = [{"period": p, **_hsp_period_stats(facts, units, p)} for p in periods]

    fatal_units = sorted(
        [r for r in rows if (r.get("latest_killed") or 0) > 0],
        key=lambda r: -(r.get("latest_killed") or 0),
    )[:5]
    top_fatalities = [{"unit": r["unit"], "killed": r.get("latest_killed") or 0} for r in fatal_units]

    movers = []
    for r in rows:
        if not r.get("eligible"):
            continue
        reduced = (r.get("base_killed") or 0) - (r.get("latest_killed") or 0)
        movers.append({"unit": r["unit"], "fatalities_reduced": reduced})
    gains = sorted([m for m in movers if m["fatalities_reduced"] > 0], key=lambda m: -m["fatalities_reduced"])[:3]
    drops = sorted([m for m in movers if m["fatalities_reduced"] < 0], key=lambda m: m["fatalities_reduced"])[:3]
    fatality_movers = gains + drops

    # Matching calendar quarters across years (e.g. Jul-Sep 2025 vs Jul-Sep 2026)
    by_cal = {}
    for p in periods:
        cal, year = _hsp_calendar_key(p)
        if year is None:
            continue
        stats = _hsp_period_stats(facts, units, p)
        by_cal.setdefault(cal, {})[year] = stats.get("killed")
    years = sorted({y for d in by_cal.values() for y in d})
    yoy_years = years[-2:] if len(years) >= 2 else years
    calendar_compare = []
    if len(yoy_years) == 2:
        y0, y1 = yoy_years
        for cal in sorted(by_cal.keys(), key=lambda c: next((i for i, p in enumerate(periods) if _hsp_calendar_key(p)[0] == c), 99)):
            calendar_compare.append({
                "calendar_quarter": cal,
                "year_a": y0,
                "year_b": y1,
                "killed_a": by_cal[cal].get(y0),
                "killed_b": by_cal[cal].get(y1),
            })

    base_stats = _hsp_period_stats(facts, units, base)
    latest_stats = _hsp_period_stats(facts, units, latest)
    tot = totals("hsp", rows)

    return {
        "type": type_,
        "base": base,
        "latest": latest,
        "unit_count": tot["unit_count"],
        "kpis": {
            "latest_accidents": latest_stats["accidents"],
            "base_accidents": base_stats["accidents"],
            "accidents_pct_change": _pct_change(latest_stats["accidents"], base_stats["accidents"]),
            "latest_killed": latest_stats["killed"],
            "base_killed": base_stats["killed"],
            "killed_pct_change": _pct_change(latest_stats["killed"], base_stats["killed"]),
            "latest_injured": latest_stats["injured"],
            "base_injured": base_stats["injured"],
            "injured_pct_change": _pct_change(latest_stats["injured"], base_stats["injured"]),
            "latest_fatality_per_100": latest_stats["fatality_per_100"],
            "base_fatality_per_100": base_stats["fatality_per_100"],
        },
        "period_trend": period_trend,
        "top_fatalities": top_fatalities,
        "fatality_movers": fatality_movers,
        "calendar_compare": calendar_compare,
        "yoy_years": yoy_years,
    }


def hsp_detailed(data, periods, policy, unit, type_, base, latest, range_filter="All", category="All"):
    """Unit-level Detailed Dashboard series (HSP_Executive_and_Detailed_Dashboards.xlsm)."""
    type_ = type_ if type_ in data else ("All" if "All" in data else (list(data.keys())[-1] if data else type_))
    entry = data.get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    unit_names = sorted({u for u, _ in units})
    ranges = sorted({_display_range(r) for _, r in units if r})
    unit_ranges = {u: (_display_range(r) if r else r) for u, r in units}
    category = category if category and category != "All" else "All"

    sel_units = _csv_filter(unit, unit_names)
    sel_ranges = _csv_filter(range_filter, ranges)
    single_unit = len(sel_units) == 1
    if sel_units:
        focus_pairs = [(u, r) for u, r in units if u in sel_units]
    elif sel_ranges:
        focus_pairs = [(u, r) for u, r in units if r in sel_ranges]
    else:
        focus_pairs = list(units)
    all_units = not sel_units and not sel_ranges
    unit_label = _selection_label(sel_units, "All")
    unit_range = unit_ranges.get(sel_units[0], "") if single_unit else ""
    focus_names = {u for u, _ in focus_pairs}

    rows, _ = score_units("hsp", facts, units, base, latest, policy)
    row = next((r for r in rows if r["unit"] == sel_units[0]), None) if single_unit else None
    focus_rows = rows if all_units else [r for r in rows if r["unit"] in focus_names]
    if category != "All":
        focus_rows = [r for r in focus_rows if r.get("category") == category]
        focus_names = {r["unit"] for r in focus_rows}
        focus_pairs = [(u, r) for u, r in focus_pairs if u in focus_names]
    focus_tot = totals("hsp", focus_rows) if focus_rows else {}
    state = totals("hsp", rows)

    trend_series = _trend_overlay_series(sel_units, sel_ranges, unit_ranges)

    unit_trend = []
    for p in periods:
        state_stats = _hsp_period_stats(facts, units, p)
        if single_unit and not sel_ranges:
            a, k, i = _hsp_counts(facts.get((sel_units[0], p)))
        else:
            sel_stats = _hsp_period_stats(facts, focus_pairs, p)
            a, k, i = sel_stats["accidents"], sel_stats["killed"], sel_stats["injured"]
        point = {
            "period": p,
            "accidents": a,
            "killed": k,
            "injured": i,
            "fatality_per_100": (100.0 * k / a) if a else None,
            "state_accidents": state_stats["accidents"],
            "state_killed": state_stats["killed"],
            "state_injured": state_stats["injured"],
            "state_fatality_per_100": state_stats.get("fatality_per_100"),
        }
        for series in trend_series:
            key = series["key"]
            if series["kind"] == "unit":
                sa, sk, si = _hsp_counts(facts.get((series["id"], p)))
            else:
                pairs = [(u, r) for u, r in units if r == series["id"]]
                stats = _hsp_period_stats(facts, pairs, p)
                sa, sk, si = stats["accidents"], stats["killed"], stats["injured"]
            point[key] = sa
            point[f"{key}_killed"] = sk
            point[f"{key}_injured"] = si
            point[f"{key}_fatality"] = (100.0 * sk / sa) if sa else None
        unit_trend.append(point)

    if single_unit and row:
        outcomes = [
            {"outcome": "Accidents", "base": row.get("base_accidents"), "latest": row.get("latest_accidents")},
            {"outcome": "Fatalities", "base": row.get("base_killed"), "latest": row.get("latest_killed")},
            {"outcome": "People injured", "base": row.get("base_injured"), "latest": row.get("latest_injured")},
        ]
        unit_reductions = {
            "accidents": row.get("accident_reduction_pct"),
            "killed": row.get("killed_reduction_pct"),
            "injured": (
                None if not row.get("base_injured")
                else 100.0 * ((row.get("base_injured") or 0) - (row.get("latest_injured") or 0)) / row["base_injured"]
            ),
        }
        latest_accidents = row.get("latest_accidents")
        latest_killed = row.get("latest_killed")
        latest_injured = row.get("latest_injured")
        base_accidents = row.get("base_accidents")
        base_killed = row.get("base_killed")
        base_injured = row.get("base_injured")
        fatality_per_100 = rate(latest_killed or 0, latest_accidents or 0)
        base_fatality_per_100 = rate(base_killed or 0, base_accidents or 0)
        rank = row.get("rank")
        unit_category = row.get("category")
        overall = row.get("overall_score")
        acc_perf = row.get("accident_perf_score")
        kill_perf = row.get("killed_perf_score")
        acc_imp_marks = row.get("accident_improvement_marks")
        kill_imp_marks = row.get("killed_improvement_marks")
        accidents_pct_change = _pct_change(latest_accidents, base_accidents)
        killed_pct_change = _pct_change(latest_killed, base_killed)
        injured_pct_change = _pct_change(latest_injured, base_injured)
    else:
        outcomes = [
            {"outcome": "Accidents", "base": focus_tot.get("base_accidents") or focus_tot.get("base_den"),
             "latest": focus_tot.get("total_accidents") or focus_tot.get("latest_den")},
            {"outcome": "Fatalities", "base": focus_tot.get("base_killed") or focus_tot.get("base_num"),
             "latest": focus_tot.get("total_killed") or focus_tot.get("latest_num")},
            {"outcome": "People injured", "base": focus_tot.get("base_injured"),
             "latest": focus_tot.get("total_injured")},
        ]
        ba = outcomes[0]["base"] or 0
        bk = outcomes[1]["base"] or 0
        bi = outcomes[2]["base"] or 0
        la = outcomes[0]["latest"] or 0
        lk = outcomes[1]["latest"] or 0
        li = outcomes[2]["latest"] or 0
        unit_reductions = {
            "accidents": None if ba == 0 else 100.0 * (ba - la) / ba,
            "killed": None if bk == 0 else 100.0 * (bk - lk) / bk,
            "injured": None if bi == 0 else 100.0 * (bi - li) / bi,
        }
        latest_accidents, latest_killed, latest_injured = la, lk, li
        base_accidents, base_killed, base_injured = ba, bk, bi
        fatality_per_100 = rate(lk, la)
        base_fatality_per_100 = rate(bk, ba)
        rank = unit_category = overall = None
        acc_perf = kill_perf = acc_imp_marks = kill_imp_marks = None
        accidents_pct_change = _pct_change(la, ba)
        killed_pct_change = _pct_change(lk, bk)
        injured_pct_change = _pct_change(li, bi)

    state_ba = state.get("base_accidents") or state.get("base_den") or 0
    state_bk = state.get("base_killed") or state.get("base_num") or 0
    state_bi = state.get("base_injured") or 0
    state_la = state.get("total_accidents") or state.get("latest_den") or 0
    state_lk = state.get("total_killed") or state.get("latest_num") or 0
    state_li = state.get("total_injured") or 0
    state_reductions = {
        "accidents": None if state_ba == 0 else 100.0 * (state_ba - state_la) / state_ba,
        "killed": None if state_bk == 0 else 100.0 * (state_bk - state_lk) / state_bk,
        "injured": None if state_bi == 0 else 100.0 * (state_bi - state_li) / state_bi,
    }
    reductions = [
        {"outcome": "Accidents", "unit": unit_reductions["accidents"], "statewide": state_reductions["accidents"]},
        {"outcome": "Fatalities", "unit": unit_reductions["killed"], "statewide": state_reductions["killed"]},
        {"outcome": "People injured", "unit": unit_reductions["injured"], "statewide": state_reductions["injured"]},
    ]

    scope_rows = rows if not sel_ranges else [r for r in rows if r.get("range") in sel_ranges]
    if category != "All":
        scope_rows = [r for r in scope_rows if r.get("category") == category]
    top_scores = sorted(
        [r for r in scope_rows if r.get("overall_score") is not None],
        key=lambda r: -r["overall_score"],
    )[:5]
    top_scores = [
        {"unit": r["unit"], "rank": r.get("rank"), "overall_score": r["overall_score"],
         "label": f"#{r.get('rank')}  {r['unit']}"}
        for r in top_scores
    ]

    count_rows = focus_rows
    if sel_ranges:
        count_rows = [r for r in count_rows if r.get("range") in sel_ranges]
    if category != "All":
        count_rows = [r for r in count_rows if r.get("category") == category]
    has_selection = bool(sel_units or sel_ranges)

    def _fewer_fatalities_bucket(src_rows):
        comparable = [
            r for r in src_rows
            if r.get("base_killed") is not None and r.get("latest_killed") is not None
        ]
        names = sorted(
            r["unit"] for r in comparable
            if (r.get("latest_killed") or 0) < (r.get("base_killed") or 0)
        )
        return names, len(comparable)

    state_fewer_names, state_units_compared = _fewer_fatalities_bucket(rows)
    focus_fewer_names, units_compared = _fewer_fatalities_bucket(count_rows)
    state_units_fewer_fatalities = len(state_fewer_names)
    units_fewer_fatalities = len(focus_fewer_names)
    mh_overall = state.get("avg_overall_score")
    scored_focus = [r for r in count_rows if r.get("overall_score") is not None]
    selection_avg_score = (
        None if not scored_focus else
        sum(r["overall_score"] for r in scored_focus) / len(scored_focus)
    )
    state_fatality_per_100 = rate(state_lk, state_la)
    state_base_fatality_per_100 = rate(state_bk, state_ba)
    state_accidents_pct_change = _pct_change(state_la, state_ba)
    state_killed_pct_change = _pct_change(state_lk, state_bk)
    state_injured_pct_change = _pct_change(state_li, state_bi)

    dp = policy.get("hsp") or DEFAULT_POLICY["hsp"]
    w = float(dp.get("perf_weight", 0.7))
    aw = float(dp.get("accident_perf_weight", 0.3))
    kw = float(dp.get("killed_perf_weight", 0.7))
    aiw = float(dp.get("accident_imp_weight", 0.2))
    kiw = float(dp.get("killed_imp_weight", 0.7))
    # improvement marks are already 0–100 style band scores in hsp_reduction_marks
    score_points = [
        {
            "component": "Accident performance",
            "earned": None if acc_perf is None else acc_perf * w * aw,
            "remaining": None if acc_perf is None else max(0.0, 100.0 * w * aw - acc_perf * w * aw),
            "maximum": 100.0 * w * aw,
        },
        {
            "component": "Fatality performance",
            "earned": None if kill_perf is None else kill_perf * w * kw,
            "remaining": None if kill_perf is None else max(0.0, 100.0 * w * kw - kill_perf * w * kw),
            "maximum": 100.0 * w * kw,
        },
        {
            "component": "Accident reduction",
            "earned": None if acc_imp_marks is None else acc_imp_marks * (1.0 - w) * aiw,
            "remaining": None if acc_imp_marks is None else max(0.0, 100.0 * (1.0 - w) * aiw - acc_imp_marks * (1.0 - w) * aiw),
            "maximum": 100.0 * (1.0 - w) * aiw,
        },
        {
            "component": "Fatality reduction",
            "earned": None if kill_imp_marks is None else kill_imp_marks * (1.0 - w) * kiw,
            "remaining": None if kill_imp_marks is None else max(0.0, 100.0 * (1.0 - w) * kiw - kill_imp_marks * (1.0 - w) * kiw),
            "maximum": 100.0 * (1.0 - w) * kiw,
        },
    ]

    state_kpis = {
        "latest_accidents": state_la,
        "base_accidents": state_ba,
        "accidents_pct_change": state_accidents_pct_change,
        "latest_killed": state_lk,
        "base_killed": state_bk,
        "killed_pct_change": state_killed_pct_change,
        "latest_injured": state_li,
        "base_injured": state_bi,
        "injured_pct_change": state_injured_pct_change,
        "fatality_per_100": state_fatality_per_100,
        "base_fatality_per_100": state_base_fatality_per_100,
        "rank": None,
        "category": None,
        "overall_score": None,
        "maharashtra_overall_score": mh_overall,
        "selection_overall_score": mh_overall,
        "units_fewer_fatalities": state_units_fewer_fatalities,
        "units_fewer_fatalities_names": state_fewer_names,
        "units_compared": state_units_compared,
        "scored_unit_count": sum(1 for r in rows if r.get("rank") is not None),
    }

    return {
        "unit": (
            "All" if all_units
            else (",".join(sel_units) if sel_units else ",".join(
                _display_range(r) or r for r in sel_ranges
            ))
        ),
        "units_selected": sel_units,
        "selection_mode": (
            "single" if single_unit else ("all" if not has_selection else "multi")
        ),
        "range": unit_range,
        "type": type_,
        "base": base,
        "latest": latest,
        "range_filter": "All" if not sel_ranges else ",".join(sel_ranges),
        "ranges_selected": sel_ranges,
        "category": category,
        "units": unit_names,
        "ranges": ranges,
        "unit_ranges": unit_ranges,
        "kpis": {
            "latest_accidents": latest_accidents,
            "base_accidents": base_accidents,
            "accidents_pct_change": accidents_pct_change,
            "latest_killed": latest_killed,
            "base_killed": base_killed,
            "killed_pct_change": killed_pct_change,
            "latest_injured": latest_injured,
            "base_injured": base_injured,
            "injured_pct_change": injured_pct_change,
            "fatality_per_100": fatality_per_100,
            "base_fatality_per_100": base_fatality_per_100,
            "rank": rank,
            "category": unit_category,
            "overall_score": overall,
            "maharashtra_overall_score": mh_overall,
            "selection_overall_score": overall if single_unit else selection_avg_score,
            "units_fewer_fatalities": units_fewer_fatalities,
            "units_fewer_fatalities_names": focus_fewer_names,
            "units_compared": units_compared,
            "scored_unit_count": sum(1 for r in count_rows if r.get("rank") is not None),
        },
        "state_kpis": state_kpis,
        "unit_trend": unit_trend,
        "trend_series": trend_series,
        "outcomes": outcomes,
        "reductions": reductions,
        "top_scores": top_scores,
        "score_points": score_points,
    }


def _cyber_period_stats(facts, units, period):
    registered = detected = arrested = fraud = freeze = recover = 0.0
    for unit, _rng in units:
        r, d, a, fr, fz, rc = _cyber_counts(facts.get((unit, period)))
        registered += r
        detected += d
        arrested += a
        fraud += fr
        freeze += fz
        recover += rc
    return {
        "registered": registered,
        "detected": detected,
        "arrested": arrested,
        "fraud_amt": fraud,
        "freeze_amt": freeze,
        "recover_amt": recover,
        "detection_pct": rate(detected, registered),
        "freeze_pct": rate(freeze, fraud),
        "recovery_pct": rate(recover, fraud),
    }


def cybercrime_executive(data, rows, periods, base, latest, type_="All"):
    entry = data.get(type_) or data.get("All") or {}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    period_trend = [{"period": p, **_cyber_period_stats(facts, units, p)} for p in periods]
    base_stats = _cyber_period_stats(facts, units, base)
    latest_stats = _cyber_period_stats(facts, units, latest)
    tot = totals("cybercrime", rows)
    return {
        "type": type_,
        "base": base,
        "latest": latest,
        "unit_count": tot["unit_count"],
        "kpis": {
            "latest_registered": latest_stats["registered"],
            "base_registered": base_stats["registered"],
            "registered_pct_change": _pct_change(latest_stats["registered"], base_stats["registered"]),
            "latest_detected": latest_stats["detected"],
            "base_detected": base_stats["detected"],
            "latest_detection_pct": latest_stats["detection_pct"],
            "base_detection_pct": base_stats["detection_pct"],
            "latest_freeze_pct": latest_stats["freeze_pct"],
            "base_freeze_pct": base_stats["freeze_pct"],
            "latest_recovery_pct": latest_stats["recovery_pct"],
            "base_recovery_pct": base_stats["recovery_pct"],
            "latest_fraud_amt": latest_stats["fraud_amt"],
            "base_fraud_amt": base_stats["fraud_amt"],
        },
        "period_trend": period_trend,
    }


def cybercrime_detailed(data, periods, policy, unit, type_, base, latest, range_filter="All", category="All"):
    """Unit-level Detailed Dashboard series for Cyber Crime financial fraud."""
    type_ = type_ if type_ in data else ("All" if "All" in data else (list(data.keys())[-1] if data else type_))
    entry = data.get(type_) or {"facts": {}, "units": []}
    facts = entry.get("facts") or {}
    units = entry.get("units") or []
    unit_names = sorted({u for u, _ in units})
    ranges = sorted({_display_range(r) for _, r in units if r})
    unit_ranges = {u: (_display_range(r) if r else r) for u, r in units}
    category = category if category and category != "All" else "All"

    sel_units = _csv_filter(unit, unit_names)
    sel_ranges = _csv_filter(range_filter, ranges)
    single_unit = len(sel_units) == 1
    if sel_units:
        focus_pairs = [(u, r) for u, r in units if u in sel_units]
    elif sel_ranges:
        focus_pairs = [(u, r) for u, r in units if r in sel_ranges]
    else:
        focus_pairs = list(units)
    all_units = not sel_units and not sel_ranges
    unit_label = _selection_label(sel_units, "All")
    unit_range = unit_ranges.get(sel_units[0], "") if single_unit else ""
    focus_names = {u for u, _ in focus_pairs}

    rows, _ = score_units("cybercrime", facts, units, base, latest, policy)
    row = next((r for r in rows if r["unit"] == sel_units[0]), None) if single_unit else None
    focus_rows = rows if all_units else [r for r in rows if r["unit"] in focus_names]
    if category != "All":
        focus_rows = [r for r in focus_rows if r.get("category") == category]
        focus_names = {r["unit"] for r in focus_rows}
        focus_pairs = [(u, r) for u, r in focus_pairs if u in focus_names]
    focus_tot = totals("cybercrime", focus_rows) if focus_rows else {}
    state = totals("cybercrime", rows)
    trend_series = _trend_overlay_series(sel_units, sel_ranges, unit_ranges)

    unit_trend = []
    for p in periods:
        state_stats = _cyber_period_stats(facts, units, p)
        if single_unit and not sel_ranges:
            stats = _cyber_period_stats(facts, [(sel_units[0], unit_ranges.get(sel_units[0], ""))], p)
        else:
            stats = _cyber_period_stats(facts, focus_pairs, p)
        point = {
            "period": p,
            "registered": stats["registered"],
            "detected": stats["detected"],
            "arrested": stats["arrested"],
            "fraud_amt": stats["fraud_amt"],
            "freeze_amt": stats["freeze_amt"],
            "recover_amt": stats["recover_amt"],
            "detection_pct": stats["detection_pct"],
            "freeze_pct": stats["freeze_pct"],
            "recovery_pct": stats["recovery_pct"],
            "state_registered": state_stats["registered"],
            "state_detected": state_stats["detected"],
            "state_fraud_amt": state_stats["fraud_amt"],
            "state_freeze_amt": state_stats["freeze_amt"],
            "state_recover_amt": state_stats["recover_amt"],
            "state_detection_pct": state_stats["detection_pct"],
            "state_freeze_pct": state_stats["freeze_pct"],
            "state_recovery_pct": state_stats["recovery_pct"],
        }
        for series in trend_series:
            key = series["key"]
            if series["kind"] == "unit":
                sstats = _cyber_period_stats(facts, [(series["id"], unit_ranges.get(series["id"], ""))], p)
            else:
                pairs = [(u, r) for u, r in units if r == series["id"]]
                sstats = _cyber_period_stats(facts, pairs, p)
            point[key] = sstats["detection_pct"]
            point[f"{key}_freeze"] = sstats["freeze_pct"]
            point[f"{key}_recovery"] = sstats["recovery_pct"]
            point[f"{key}_registered"] = sstats["registered"]
        unit_trend.append(point)

    if single_unit and row:
        latest_registered = row.get("latest_registered")
        base_registered = row.get("base_registered")
        latest_detected = row.get("latest_detected")
        base_detected = row.get("base_detected")
        latest_detection_pct = row.get("latest_detection_pct")
        base_detection_pct = row.get("base_detection_pct")
        latest_freeze_pct = row.get("latest_freeze_pct")
        base_freeze_pct = row.get("base_freeze_pct")
        latest_recovery_pct = row.get("latest_recovery_pct")
        base_recovery_pct = row.get("base_recovery_pct")
        latest_fraud_amt = row.get("latest_fraud_amt")
        base_fraud_amt = row.get("base_fraud_amt")
        latest_freeze_amt = row.get("latest_freeze_amt")
        base_freeze_amt = row.get("base_freeze_amt")
        latest_recover_amt = row.get("latest_recover_amt")
        base_recover_amt = row.get("base_recover_amt")
        rank = row.get("rank")
        unit_category = row.get("category")
        overall = row.get("overall_score")
        outcomes = [
            {"outcome": "Registered", "base": base_registered, "latest": latest_registered},
            {"outcome": "Detected", "base": base_detected, "latest": latest_detected},
            {"outcome": "Fraud ₹", "base": base_fraud_amt, "latest": latest_fraud_amt},
        ]
    else:
        latest_registered = focus_tot.get("total_registered") or focus_tot.get("latest_den")
        base_registered = focus_tot.get("base_registered") or focus_tot.get("base_den")
        latest_detected = focus_tot.get("total_detected") or focus_tot.get("latest_num")
        base_detected = focus_tot.get("base_detected") or focus_tot.get("base_num")
        latest_detection_pct = focus_tot.get("latest_detection_pct") or focus_tot.get("latest_rate")
        base_detection_pct = focus_tot.get("base_detection_pct") or focus_tot.get("base_rate")
        latest_freeze_pct = focus_tot.get("latest_freeze_pct")
        base_freeze_pct = focus_tot.get("base_freeze_pct")
        latest_recovery_pct = focus_tot.get("latest_recovery_pct")
        base_recovery_pct = focus_tot.get("base_recovery_pct")
        latest_fraud_amt = focus_tot.get("total_fraud_amt")
        base_fraud_amt = focus_tot.get("base_fraud_amt")
        latest_freeze_amt = focus_tot.get("total_freeze_amt")
        base_freeze_amt = focus_tot.get("base_freeze_amt")
        latest_recover_amt = focus_tot.get("total_recover_amt")
        base_recover_amt = focus_tot.get("base_recover_amt")
        rank = unit_category = overall = None
        outcomes = [
            {"outcome": "Registered", "base": base_registered, "latest": latest_registered},
            {"outcome": "Detected", "base": base_detected, "latest": latest_detected},
            {"outcome": "Fraud ₹", "base": base_fraud_amt, "latest": latest_fraud_amt},
        ]

    count_rows = focus_rows
    if sel_ranges:
        count_rows = [r for r in count_rows if r.get("range") in sel_ranges]
    if category != "All":
        count_rows = [r for r in count_rows if r.get("category") == category]
    has_selection = bool(sel_units or sel_ranges)

    def _higher_detection_bucket(src_rows):
        comparable = [
            r for r in src_rows
            if r.get("base_detection_pct") is not None and r.get("latest_detection_pct") is not None
        ]
        names = sorted(
            r["unit"] for r in comparable
            if (r.get("latest_detection_pct") or 0) > (r.get("base_detection_pct") or 0)
        )
        return names, len(comparable)

    state_improved_names, state_units_compared = _higher_detection_bucket(rows)
    focus_improved_names, units_compared = _higher_detection_bucket(count_rows)
    state_units_improved = len(state_improved_names)
    units_improved = len(focus_improved_names)
    mh_overall = state.get("avg_overall_score")
    mh_score_delta = state.get("avg_score_delta")
    mh_performance = state.get("avg_performance_score")
    scored_focus = [r for r in count_rows if r.get("overall_score") is not None]
    selection_avg_score = (
        None if not scored_focus else
        sum(r["overall_score"] for r in scored_focus) / len(scored_focus)
    )
    focus_deltas = [r["score_delta"] for r in count_rows if r.get("score_delta") is not None]
    selection_score_delta = (
        None if not focus_deltas else
        sum(focus_deltas) / len(focus_deltas)
    )
    reductions = [
        {
            "outcome": "Detection %",
            "unit": None if base_detection_pct is None or latest_detection_pct is None
            else latest_detection_pct - base_detection_pct,
            "statewide": None if state.get("base_detection_pct") is None or state.get("latest_detection_pct") is None
            else state["latest_detection_pct"] - state["base_detection_pct"],
        },
        {
            "outcome": "Freeze %",
            "unit": None if base_freeze_pct is None or latest_freeze_pct is None
            else latest_freeze_pct - base_freeze_pct,
            "statewide": None if state.get("base_freeze_pct") is None or state.get("latest_freeze_pct") is None
            else state["latest_freeze_pct"] - state["base_freeze_pct"],
        },
        {
            "outcome": "Recovery %",
            "unit": None if base_recovery_pct is None or latest_recovery_pct is None
            else latest_recovery_pct - base_recovery_pct,
            "statewide": None if state.get("base_recovery_pct") is None or state.get("latest_recovery_pct") is None
            else state["latest_recovery_pct"] - state["base_recovery_pct"],
        },
    ]

    state_kpis = {
        "latest_registered": state.get("total_registered") or state.get("latest_den"),
        "base_registered": state.get("base_registered") or state.get("base_den"),
        "registered_pct_change": _pct_change(
            state.get("total_registered") or state.get("latest_den"),
            state.get("base_registered") or state.get("base_den"),
        ),
        "latest_detected": state.get("total_detected") or state.get("latest_num"),
        "base_detected": state.get("base_detected") or state.get("base_num"),
        "latest_detection_pct": state.get("latest_detection_pct"),
        "base_detection_pct": state.get("base_detection_pct"),
        "latest_freeze_pct": state.get("latest_freeze_pct"),
        "base_freeze_pct": state.get("base_freeze_pct"),
        "latest_recovery_pct": state.get("latest_recovery_pct"),
        "base_recovery_pct": state.get("base_recovery_pct"),
        "latest_fraud_amt": state.get("total_fraud_amt"),
        "base_fraud_amt": state.get("base_fraud_amt"),
        "latest_freeze_amt": state.get("total_freeze_amt"),
        "base_freeze_amt": state.get("base_freeze_amt"),
        "latest_recover_amt": state.get("total_recover_amt"),
        "base_recover_amt": state.get("base_recover_amt"),
        "rank": None,
        "category": None,
        "overall_score": None,
        "maharashtra_overall_score": mh_overall,
        "selection_overall_score": mh_overall,
        "maharashtra_performance_score": mh_performance,
        "maharashtra_score_delta": mh_score_delta,
        "selection_score_delta": mh_score_delta,
        "units_improved": state_units_improved,
        "units_improved_names": state_improved_names,
        "units_compared": state_units_compared,
        "scored_unit_count": sum(1 for r in rows if r.get("rank") is not None),
    }

    return {
        "unit": (
            "All" if all_units
            else (",".join(sel_units) if sel_units else ",".join(
                _display_range(r) or r for r in sel_ranges
            ))
        ),
        "units_selected": sel_units,
        "selection_mode": (
            "single" if single_unit else ("all" if not has_selection else "multi")
        ),
        "range": unit_range,
        "type": type_,
        "base": base,
        "latest": latest,
        "range_filter": "All" if not sel_ranges else ",".join(sel_ranges),
        "ranges_selected": sel_ranges,
        "category": category,
        "units": unit_names,
        "ranges": ranges,
        "unit_ranges": unit_ranges,
        "kpis": {
            "latest_registered": latest_registered,
            "base_registered": base_registered,
            "registered_pct_change": _pct_change(latest_registered, base_registered),
            "latest_detected": latest_detected,
            "base_detected": base_detected,
            "latest_detection_pct": latest_detection_pct,
            "base_detection_pct": base_detection_pct,
            "latest_freeze_pct": latest_freeze_pct,
            "base_freeze_pct": base_freeze_pct,
            "latest_recovery_pct": latest_recovery_pct,
            "base_recovery_pct": base_recovery_pct,
            "latest_fraud_amt": latest_fraud_amt,
            "base_fraud_amt": base_fraud_amt,
            "latest_freeze_amt": latest_freeze_amt,
            "base_freeze_amt": base_freeze_amt,
            "latest_recover_amt": latest_recover_amt,
            "base_recover_amt": base_recover_amt,
            "rank": rank,
            "category": unit_category,
            "overall_score": overall,
            "maharashtra_overall_score": mh_overall,
            "selection_overall_score": overall if single_unit else selection_avg_score,
            "maharashtra_performance_score": mh_performance,
            "score_delta": (
                row.get("score_delta") if single_unit and row else selection_score_delta
            ),
            "maharashtra_score_delta": mh_score_delta,
            "selection_score_delta": (
                row.get("score_delta") if single_unit and row else selection_score_delta
            ),
            "units_improved": units_improved,
            "units_improved_names": focus_improved_names,
            "units_compared": units_compared,
            "scored_unit_count": sum(1 for r in count_rows if r.get("rank") is not None),
        },
        "state_kpis": state_kpis,
        "unit_trend": unit_trend,
        "trend_series": trend_series,
        "outcomes": outcomes,
        "reductions": reductions,
    }


def explain_cybercrime(row, cohort, policy, base, latest):
    dp = policy.get("cybercrime") or DEFAULT_POLICY["cybercrime"]
    w = float(dp.get("perf_weight", 0.7))
    wd = float(dp.get("detection_weight", 0.4))
    wf = float(dp.get("freeze_weight", 0.4))
    wr = float(dp.get("recovery_weight", 0.2))
    f2 = lambda v: "—" if v is None else f"{v:.2f}"
    n0 = lambda v: f"{v:,.0f}"
    return [
        {"step": 1, "title": "Selection", "lines": [["Unit", row["unit"]], ["Base period", base], ["Latest period", latest]]},
        {"step": 2, "title": f"Latest period · {latest}",
         "lines": [
             ["Registered", n0(row.get("latest_registered"))],
             ["Detected", n0(row.get("latest_detected"))],
             ["Detection %", f2(row.get("latest_detection_pct"))],
             ["Freeze %", f2(row.get("latest_freeze_pct"))],
             ["Recovery %", f2(row.get("latest_recovery_pct"))],
         ]},
        {"step": 3, "title": "Performance (cohort min–max)",
         "formula": (
             f"Detection×{round(wd * 100)}% + Freeze×{round(wf * 100)}% + Recovery×{round(wr * 100)}% "
             f"= {f2(row.get('performance_score'))}"
         )},
        {"step": 4, "title": "Base performance (same weights, base-period min–max)",
         "formula": (
             f"Base detection/freeze/recovery min–max → {f2(row.get('base_performance_score'))}"
         )},
        {"step": 5, "title": "Δ Score (points)",
         "formula": (
             f"Latest performance − Base performance = {f2(row.get('performance_score'))} − "
             f"{f2(row.get('base_performance_score'))} = {f2(row.get('score_delta'))}"
         )},
        {"step": 6, "title": "Improvement (pp change min–max)",
         "formula": (
             "Selected period: no improvement term"
             if base == latest or row.get("improvement_score") is None
             else f"Same 40/40/20 on pp change = {f2(row.get('improvement_score'))}"
         )},
        {"step": 7, "title": "Overall score",
         "formula": (
             f"Selected period: Overall = Performance = {f2(row.get('overall_score'))}"
             if base == latest or row.get("improvement_score") is None
             else (
                 f"{round(w * 100)}% × {f2(row.get('performance_score'))} + "
                 f"{round((1 - w) * 100)}% × {f2(row.get('improvement_score'))} = {f2(row.get('overall_score'))}"
             )
         )},
        {"step": 8, "title": "Rank / category",
         "lines": [["Rank", str(row.get("rank") or "—")], ["Category", row.get("category") or "—"],
                   ["Min cases", str(cohort.get("min_cases", 10))]]},
    ]


def explain(domain, row, cohort, policy, type_, base, latest):
    if domain == "emergency112":
        return explain_emergency112(row, cohort, policy, base, latest)
    if domain == "training":
        return explain_training(row, cohort, policy, base, latest)
    if domain == "antf":
        return explain_antf(row, cohort, policy, base, latest)
    if domain == "hsp":
        return explain_hsp(row, cohort, policy, base, latest)
    if domain == "cybercrime":
        return explain_cybercrime(row, cohort, policy, base, latest)
    d = DOMAINS[domain]
    dp = policy[domain]
    w = dp["perf_weight"]
    f2 = lambda v: "—" if v is None else f"{v:.2f}"
    n0 = lambda v: f"{v:,.0f}"
    steps = [
        {"step": 1, "title": "Selection", "lines": [["Case type", type_], ["Unit", row["unit"]], ["Range", row["range"]]]},
        {"step": 2, "title": f"Base period · {base}", "lines": [[d["den"], row["base_den"]], [d["num"], row["base_num"]]],
         "formula": f"({d['num']} ÷ {d['den']}) × 100 = ({n0(row['base_num'])} ÷ {n0(row['base_den'])}) × 100 = {f2(row['base_rate'])}%"},
        {"step": 3, "title": f"Latest period · {latest}", "lines": [[d["den"], row["latest_den"]], [d["num"], row["latest_num"]]],
         "formula": f"({d['num']} ÷ {d['den']}) × 100 = ({n0(row['latest_num'])} ÷ {n0(row['latest_den'])}) × 100 = {f2(row['latest_rate'])}%"},
        {"step": 4, "title": "Performance score",
         "lines": [[f"Minimum latest {d['rate'].lower()} ({cohort['min_unit']})", f2(cohort["min_rate"]) + "%"],
                   [f"Maximum latest {d['rate'].lower()} ({cohort['max_unit']})", f2(cohort["max_rate"]) + "%"]],
         "formula": f"(Latest − Min) ÷ (Max − Min) × 100 = ({f2(row['latest_rate'])} − {f2(cohort['min_rate'])}) ÷ ({f2(cohort['max_rate'])} − {f2(cohort['min_rate'])}) × 100 = {f2(row['performance_score'])}"},
        {"step": 5, "title": "Improvement",
         "formula": (
             "Selected period: no improvement term"
             if base == latest or row.get("improvement_score") is None
             else f"Latest rate − Base rate = {f2(row['latest_rate'])} − {f2(row['base_rate'])} = {f2(row['improvement'])} pp"
         )},
        {"step": 6, "title": "Improvement marks",
         "table": [[f"Improvement {_band_op_label(b['op'])} {b['value']} pp", b["marks"]] for b in dp["bands"]] + [["Otherwise (> last band)", dp["default_marks"]]],
         "formula": (
             "Selected period: not applicable"
             if base == latest or row.get("improvement_score") is None
             else f"{f2(row['improvement'])} pp → {row['improvement_marks']} marks"
         )},
        {"step": 7, "title": "Improvement score",
         "formula": (
             "Selected period: not applicable"
             if base == latest or row.get("improvement_score") is None
             else f"Improvement marks × 10 = {row['improvement_marks']} × 10 = {row['improvement_score']}"
         )},
        {"step": 8, "title": "Overall score",
         "formula": (
             f"Selected period: Overall = Performance = {f2(row.get('overall_score'))}"
             if base == latest or row.get("improvement_score") is None
             else f"({f2(row['performance_score'])} × {round(w*100)}%) + ({row['improvement_score']} × {round((1-w)*100)}%) = {f2(row['overall_score'])}"
         )},
        {"step": 9, "title": "Rank", "formula": f"Rank {row['rank']} of {cohort['eligible']} score-eligible units (1 = highest overall score)"},
        {"step": 10, "title": "Rank category",
         "table": [[f"Rank ≤ {b['max_rank']}", b["label"]] for b in policy["rank_bands"]] + [["Otherwise", policy["rank_default"]]],
         "formula": f"Rank {row['rank']} → {row['category']}"},
    ]
    extra = [["Share of state workload (latest cases)", f"{f2(row.get('workload_share'))}%"],
             ["Consistency: std. deviation of rate across all periods", f"{f2(row.get('volatility'))} pp"],
             ["Rank movement vs previous window", "—" if row.get("rank_movement") is None else f"{row['rank_movement']:+d} (was #{row['prev_rank']})"]]
    if domain == "conviction":
        extra = [["Acquittal / non-conviction rate (latest)", f"{f2(row.get('latest_acquittal_rate'))}%"],
                 ["Session − JMFC conviction gap (latest)", f"{f2(row.get('session_jmfc_gap'))} pp"]] + extra
    else:
        extra = [["Pending charge sheets (latest)", f"{n0(row.get('latest_pending', 0))} ({f2(row.get('latest_pending_rate'))}%)"]] + extra
    if domain == "timeliness":
        steps.append({"step": 11, "title": "Beyond-time context (not scored)",
                      "lines": [[f"Base beyond-time cases ({base})", row["base_beyond"]], [f"Latest beyond-time cases ({latest})", row["latest_beyond"]]],
                      "formula": f"Beyond-time rate {f2(row['base_beyond_rate'])}% → {f2(row['latest_beyond_rate'])}% (change {f2(row['beyond_change'])} pp)"})
    steps.append({"step": len(steps) + 1, "title": "Additional indicators (not scored)", "lines": extra})
    return steps


def explain_training(row, cohort, policy, base, latest):
    dp = policy.get("training") or DEFAULT_POLICY["training"]
    f2 = lambda v: "—" if v is None else f"{v:.2f}"
    n0 = lambda v: f"{v:,.0f}"
    bands = dp.get("ranking_bands", [])
    if row.get("score_model") == "firing":
        return [
            {"step": 1, "title": "Selection", "lines": [["Type", "Firing"], ["Unit", row["unit"]], ["Period", latest or base]]},
            {"step": 2, "title": f"Firing · {latest or base}",
             "lines": [
                 ["Officers and staff", n0(row.get("latest_den"))],
                 ["Completed firing", n0(row.get("latest_num"))],
                 ["Remaining", n0(row.get("latest_beyond"))],
             ],
             "formula": f"Completion % = ({n0(row.get('latest_num'))} ÷ {n0(row.get('latest_den'))}) × 100 = {f2(row.get('latest_rate'))}%"},
            {"step": 3, "title": "Score",
             "formula": f"Overall score = completion % = {f2(row.get('overall_score'))}"},
            {"step": 4, "title": "Rank",
             "formula": f"Rank {row.get('rank')} of {cohort['eligible']} units by completion % (1 = highest)"},
            {"step": 5, "title": "Category (same clubbing as Training)",
             "table": [[f"Rank ≤ {b['max_rank']}", b["label"]] for b in dp.get("rank_bands", [])] + [["Otherwise", dp.get("rank_default", "Low Performer")]],
             "formula": f"Rank {row.get('rank')} → {row.get('category')}"},
        ]
    return [
        {"step": 1, "title": "Selection", "lines": [["Unit", row["unit"]], ["Base period", base], ["Latest period", latest]]},
        {"step": 2, "title": f"Base period · {base}",
         "lines": [["Unit headcount", n0(row.get("base_den"))], ["People trained", n0(row.get("base_num"))]],
         "formula": f"% trained = ({n0(row.get('base_num'))} ÷ {n0(row.get('base_den'))}) × 100 = {f2(row.get('base_rate'))}% → Marks {row.get('base_marks')}"},
        {"step": 3, "title": f"Latest period · {latest}",
         "lines": [["Unit headcount", n0(row.get("latest_den"))], ["People trained", n0(row.get("latest_num"))]],
         "formula": f"% trained = ({n0(row.get('latest_num'))} ÷ {n0(row.get('latest_den'))}) × 100 = {f2(row.get('latest_rate'))}%"},
        {"step": 4, "title": "Ranking marks (latest % trained)",
         "table": [[f"≥ {b['min_pct']}%", b["marks"]] for b in bands] + [["Otherwise", dp.get("default_marks", 0)]],
         "formula": f"{f2(row.get('latest_rate'))}% → {row.get('marks')} marks"},
        {"step": 5, "title": "Score (for charts / combined index)",
         "formula": f"Marks × 10 = {row.get('marks')} × 10 = {f2(row.get('overall_score'))}"},
        {"step": 6, "title": "Rank",
         "formula": f"Rank {row.get('rank')} of {cohort['eligible']} units by marks (1 = highest)"},
        {"step": 7, "title": "Category (Excel clubbing)",
         "table": [[f"Rank ≤ {b['max_rank']}", b["label"]] for b in dp.get("rank_bands", [])] + [["Otherwise", dp.get("rank_default", "Low Performer")]],
         "formula": f"Rank {row.get('rank')} → {row.get('category')}"},
    ]


def explain_antf(row, cohort, policy, base, latest):
    dp = policy.get("antf") or DEFAULT_POLICY["antf"]
    meet_pts = dp.get("meeting_mark", 3)
    upload_pts = dp.get("upload_mark", 2)
    n0 = lambda v: f"{v:,.0f}"
    mom_note = "included" if row.get("mom_scored") else "YTD only · not scored in this window"
    return [
        {"step": 1, "title": "Selection", "lines": [["Unit", row["unit"]], ["Base period", base], ["Latest period", latest or base]]},
        {"step": 2, "title": "Meetings",
         "lines": [
             [f"Base meetings · {base}", n0(row.get("base_meetings") if row.get("base_meetings") is not None else row.get("base_den"))],
             [f"Latest meetings · {latest or base}", n0(row.get("latest_meetings") if row.get("latest_meetings") is not None else row.get("meetings"))],
             ["MoM uploaded (Jan–Oct YTD)", n0(row.get("mom_uploaded"))],
             ["MoM in score", mom_note],
         ]},
        {"step": 3, "title": "Marks",
         "formula": (
             f"(Latest meetings × {meet_pts}) + (MoM × {upload_pts} when full YTD) = "
             f"{n0(row.get('meeting_marks'))} + {n0(row.get('upload_marks'))} = {n0(row.get('marks'))}"
         )},
        {"step": 4, "title": "Rank",
         "formula": f"Rank {row.get('rank')} of {cohort['eligible']} units by total marks (1 = highest; ties share rank)"},
        {"step": 5, "title": "Performance",
         "table": [[f"Rank ≤ {b['max_rank']}", b["label"]] for b in dp.get("rank_bands", [])] + [["Otherwise", dp.get("rank_default", "Low Performer")]],
         "formula": f"Rank {row.get('rank')} → {row.get('category')}"},
    ]


def explain_emergency112(row, cohort, policy, base, latest):
    dp = policy["emergency112"]
    w = float(dp.get("perf_weight", 0.7))
    tw, pw = float(dp.get("time_weight", 0.7)), float(dp.get("pct_weight", 0.3))
    f2 = lambda v: "—" if v is None else f"{v:.2f}"
    steps = [
        {"step": 1, "title": "Selection", "lines": [["Unit", row["unit"]], ["Base period", base], ["Latest period", latest]]},
        {"step": 2, "title": f"Base period · {base}",
         "lines": [["Total response time (A+B+C)", fmt_duration(row.get("base_total_sec"))],
                   ["% closed ≤100m (D)", f2(row.get("base_rate")) + "%"],
                   ["Actionable calls", row.get("base_den")], ["Responded calls", row.get("base_responded")]]},
        {"step": 3, "title": f"Latest period · {latest}",
         "lines": [["Total response time (A+B+C)", fmt_duration(row.get("latest_total_sec"))],
                   ["% closed ≤100m (D)", f2(row.get("latest_rate")) + "%"],
                   ["Actionable calls", row.get("latest_den")], ["Responded calls", row.get("latest_responded")]]},
        {"step": 4, "title": "Performance score of A+B+C (latest response time)",
         "lines": [
             ["Minimum latest response (fastest)", f"{fmt_duration(cohort.get('min_sec'))} · {cohort.get('min_sec_unit') or '—'}"],
             ["Maximum latest response (slowest)", f"{fmt_duration(cohort.get('max_sec'))} · {cohort.get('max_sec_unit') or '—'}"],
         ],
         "formula": (
             f"(Max − Unit) ÷ (Max − Min) × 100 = ({fmt_duration(cohort.get('max_sec'))} − "
             f"{fmt_duration(row.get('latest_total_sec'))}) ÷ ({fmt_duration(cohort.get('max_sec'))} − "
             f"{fmt_duration(cohort.get('min_sec'))}) × 100 = {f2(row.get('perf_time_score'))}"
         )},
        {"step": 5, "title": "Performance score of D (% ≤100m)",
         "lines": [
             ["Minimum % ≤100m", f"{f2(cohort.get('min_rate'))}% · {cohort.get('min_unit') or '—'}"],
             ["Maximum % ≤100m", f"{f2(cohort.get('max_rate'))}% · {cohort.get('max_unit') or '—'}"],
         ],
         "formula": (
             f"(Unit − Min) ÷ (Max − Min) × 100 = ({f2(row.get('latest_rate'))} − {f2(cohort.get('min_rate'))}) ÷ "
             f"({f2(cohort.get('max_rate'))} − {f2(cohort.get('min_rate'))}) × 100 = {f2(row.get('perf_pct_score'))}"
         )},
        {"step": 6, "title": "Final performance score",
         "formula": f"({f2(row.get('perf_time_score'))} × {round(tw*100)}%) + ({f2(row.get('perf_pct_score'))} × {round(pw*100)}%) = {f2(row.get('performance_score'))}"},
        {"step": 7, "title": "Time improvement %",
         "formula": f"(Base − Latest) ÷ Base × 100 = ({fmt_duration(row.get('base_total_sec'))} − {fmt_duration(row.get('latest_total_sec'))}) ÷ base = {f2(row.get('time_improvement_pct'))}%"},
        {"step": 8, "title": "100m improvement (pp)",
         "formula": f"Latest % − Base % = {f2(row.get('latest_rate'))} − {f2(row.get('base_rate'))} = {f2(row.get('pct_improvement'))} pp"},
        {"step": 9, "title": "Final improvement",
         "formula": f"({f2(row.get('time_improvement_score'))} × {round(tw*100)}%) + ({f2(row.get('pct_improvement_score'))} × {round(pw*100)}%) = {f2(row.get('improvement_score'))}"},
        {"step": 10, "title": "Final score",
         "formula": (
             f"Selected period: Overall = Final Performance = {f2(row.get('overall_score'))}"
             if base == latest or row.get("improvement_score") is None
             else f"({f2(row.get('performance_score'))} × {round(w*100)}%) + ({f2(row.get('improvement_score'))} × {round((1-w)*100)}%) = {f2(row.get('overall_score'))}"
         )},
        {"step": 11, "title": "Rank", "formula": f"Rank {row.get('rank')} of {cohort['eligible']} scored districts"},
        {"step": 12, "title": "Category (overall rank)",
         "table": [[f"Rank ≤ {b['max_rank']}", b["label"]] for b in (dp.get("rank_bands") or DEFAULT_POLICY["emergency112"]["rank_bands"])]
         + [["Otherwise", dp.get("rank_default", "Low Performer")]],
         "formula": f"Rank {row.get('rank')} → {row.get('category')}"},
    ]
    return steps


def explain_hsp(row, cohort, policy, base, latest):
    dp = policy.get("hsp") or DEFAULT_POLICY["hsp"]
    w = float(dp.get("perf_weight", 0.7))
    aw = float(dp.get("accident_perf_weight", 0.3))
    kw = float(dp.get("killed_perf_weight", 0.7))
    aiw = float(dp.get("accident_imp_weight", 0.2))
    kiw = float(dp.get("killed_imp_weight", 0.7))
    f2 = lambda v: "—" if v is None else f"{v:.2f}"
    n0 = lambda v: f"{v:,.0f}"
    return [
        {"step": 1, "title": "Selection", "lines": [["Unit", row["unit"]], ["Base period", base], ["Latest period", latest]]},
        {"step": 2, "title": f"Base period · {base}",
         "lines": [["Total accidents", n0(row.get("base_accidents"))], ["Total fatalities", n0(row.get("base_killed"))],
                   ["Total injured", n0(row.get("base_injured"))]]},
        {"step": 3, "title": f"Latest period · {latest}",
         "lines": [["Total accidents", n0(row.get("latest_accidents"))], ["Total fatalities", n0(row.get("latest_killed"))],
                   ["Total injured", n0(row.get("latest_injured"))]]},
        {"step": 4, "title": "Performance score of accidents (latest)",
         "lines": [["Minimum latest accidents", n0(cohort.get("min_rate"))],
                   ["Maximum latest accidents", n0(cohort.get("max_rate"))]],
         "formula": (
             f"(Max − Unit) ÷ (Max − Min) × 100 = ({n0(cohort.get('max_rate'))} − {n0(row.get('latest_accidents'))}) ÷ "
             f"({n0(cohort.get('max_rate'))} − {n0(cohort.get('min_rate'))}) × 100 = {f2(row.get('accident_perf_score'))}"
         )},
        {"step": 5, "title": "Performance score of fatalities (latest)",
         "lines": [["Minimum latest fatalities", n0(cohort.get("min_killed"))],
                   ["Maximum latest fatalities", n0(cohort.get("max_killed"))]],
         "formula": (
             f"(Max − Unit) ÷ (Max − Min) × 100 = ({n0(cohort.get('max_killed'))} − {n0(row.get('latest_killed'))}) ÷ "
             f"({n0(cohort.get('max_killed'))} − {n0(cohort.get('min_killed'))}) × 100 = {f2(row.get('killed_perf_score'))}"
         )},
        {"step": 6, "title": "Final performance score",
         "formula": (
             f"({f2(row.get('accident_perf_score'))} × {round(aw * 100)}%) + "
             f"({f2(row.get('killed_perf_score'))} × {round(kw * 100)}%) = {f2(row.get('performance_score'))}"
         )},
        {"step": 7, "title": "Accident reduction marks",
         "formula": (
             f"(Base − Latest) ÷ Base × 100 = ({n0(row.get('base_accidents'))} − {n0(row.get('latest_accidents'))}) ÷ "
             f"{n0(row.get('base_accidents'))} = {f2(row.get('accident_reduction_pct'))}% → "
             f"{row.get('accident_improvement_marks')} marks"
         )},
        {"step": 8, "title": "Fatalities reduction marks",
         "formula": (
             f"(Base − Latest) ÷ Base × 100 = ({n0(row.get('base_killed'))} − {n0(row.get('latest_killed'))}) ÷ "
             f"{n0(row.get('base_killed'))} = {f2(row.get('killed_reduction_pct'))}% → "
             f"{row.get('killed_improvement_marks')} marks"
         )},
        {"step": 9, "title": "Final improvement",
         "formula": (
             "Selected period: no improvement term"
             if base == latest or row.get("improvement_score") is None
             else (
                 f"({row.get('accident_improvement_marks')} × {round(aiw * 100)}%) + "
                 f"({row.get('killed_improvement_marks')} × {round(kiw * 100)}%) = {f2(row.get('improvement_score'))}"
             )
         )},
        {"step": 10, "title": "Final score",
         "formula": (
             f"Selected period: Overall = Performance = {f2(row.get('overall_score'))}"
             if base == latest or row.get("improvement_score") is None
             else (
                 f"({f2(row.get('performance_score'))} × {round(w * 100)}%) + "
                 f"({f2(row.get('improvement_score'))} × {round((1 - w) * 100)}%) = {f2(row.get('overall_score'))}"
             )
         )},
        {"step": 11, "title": "Rank",
         "formula": f"Rank {row.get('rank')} of {cohort['eligible']} units by final score (1 = highest)"},
        {"step": 12, "title": "Category (by rank)",
         "table": [[f"Rank ≤ {b['max_rank']}", b["label"]] for b in dp.get("rank_bands", [])]
         + [["Otherwise", dp.get("rank_default", "Low Performer")]],
         "formula": f"Rank {row.get('rank')} → {row.get('category')}"},
    ]
