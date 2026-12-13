"""Read legacy XLSM workbooks (no macros executed).

Supports:
- Conviction / Timeliness: wide 'Source Data' sheet
- Emergency 112: long 'Mastersheet' monthly district facts
- Training: long 'Mastersheet' quarterly unit facts, or consolidated Training Data + Firing Data
- ANTF Meetings: wide 'Meeting Conducted' unit snapshot
- HSP: long 'Quaterly' (or Master sheet) accident/killed facts
- Cybercrime: Mastersheet_2025 / Mastersheet_2026 financial fraud unit-month facts
"""
import io
import re
import warnings
from datetime import date, datetime, time, timedelta

import openpyxl

warnings.filterwarnings("ignore", module="openpyxl")

MONTH_ABBR = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


class WorkbookError(ValueError):
    pass


# Display renames applied at ingest / load so uploaded workbooks stay consistent in the app.
RANGE_ALIASES = {
    "Thane Range": "Kokan Range",
    # City commissionerates appear under several workbook labels; portal shows one alias.
    "Total Commrs.": "Commissionerates",
    "Total Commrs": "Commissionerates",
    "Police Commissionerates": "Commissionerates",
    # Training Unit Mapping: railway group renamed in consolidated workbook.
    "Railway Police Commissionerate & Units": "Railway Range",
    "Nashik Range": "Nasik Range",
    "Chhatrapati Sambhajinagar Range": "Chh. Sambhaji N. Range",
}

# Legacy HSP workbook unit labels → screenshot display names.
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


def _normalize_range(v) -> str:
    rng = str(v or "").strip()
    return RANGE_ALIASES.get(rng, rng)


def _num(v):
    try:
        return float(v) if v not in (None, "") else 0.0
    except (TypeError, ValueError):
        raise WorkbookError(f"Non-numeric count value: {v!r}")


def _clean_unit(v) -> str:
    return re.sub(r"\s+", " ", str(v or "").replace("\n", " ")).strip()


# Cyber Mastersheet labels → screenshot display names.
# Includes workbook typos and the previous portal spellings so existing facts rename on load.
CYBER_UNIT_ALIASES = {
    "Amaravati City": "Amravati (C)",
    "Amravati City": "Amravati (C)",
    "Amaravati Rural": "Amravati (R)",
    "Amravati Rural": "Amravati (R)",
    "Aurangabad City": "Chh. Sambhaji N. (C)",
    "Aurangabad Rural": "Chh. Sambhaji N. (R)",
    "Aurangabad Railways": "Chh. Sambhaji N. Rly",
    "Aurangabad Railway": "Chh. Sambhaji N. Rly",
    "Mira-Bhaindar-Vasai-Virar": "Mira Bhyander V.V. (C)",
    "Mira Bhaindar Vasai Virar": "Mira Bhyander V.V. (C)",
    "Mira-Bhayandar Vasai-Virar": "Mira Bhyander V.V. (C)",
    "Mira-Bhayandar, Vasai-Virar": "Mira Bhyander V.V. (C)",
    "Mumbai City": "Mumbai (C)",
    "Mumbai Railways": "Mumbai Rly",
    "Mumbai Railway": "Mumbai Rly",
    "Nagpur City": "Nagpur (C)",
    "Nagpur Rural": "Nagpur (R)",
    "Nagpur Railway": "Nagpur Rly",
    "Nagpur Railways": "Nagpur Rly",
    "Nashik City": "Nasik (C)",
    "Nasik City": "Nasik (C)",
    "Nashik Rural": "Nasik (R)",
    "Nasik Rural": "Nasik (R)",
    "Navi Mumbai": "Navi Mumbai (C)",
    "Pimpari Chinchwad": "Pimpri Chinchwad (C)",
    "Pimpri Chinchwad": "Pimpri Chinchwad (C)",
    "Pimpri-Chinchwad": "Pimpri Chinchwad (C)",
    "Pune City": "Pune (C)",
    "Pune Rural": "Pune (R)",
    "Pune Railway": "Pune Rly",
    "Pune Railways": "Pune Rly",
    "Solapur City": "Solapur (C)",
    "Solapur Rural": "Solapur (R)",
    "Thane City": "Thane (C)",
    "Thane Rural": "Thane (R)",
    "Ahmednagar": "Ahilyanagar",
    # Workbook still uses the former district name; portal uses Dharashiv.
    "Osmanabad": "Dharashiv",
}


def _normalize_cyber_unit(v) -> str:
    cleaned = _clean_unit(v)
    return CYBER_UNIT_ALIASES.get(cleaned, cleaned)


def _normalize_hsp_unit(v) -> str:
    cleaned = _clean_unit(v)
    return HSP_UNIT_ALIASES.get(cleaned, cleaned)


# Conviction workbook labels → screenshot display names.
CONVICTION_UNIT_ALIASES = {
    "Ahmednagar": "Ahilyanagar",
    "Nagpur Rural": "Nagpur (R)",
}


def _normalize_conviction_unit(v) -> str:
    cleaned = _clean_unit(v)
    return CONVICTION_UNIT_ALIASES.get(cleaned, cleaned)


# Charge Sheet workbook labels → screenshot display names.
TIMELINESS_UNIT_ALIASES = {
    "AKOLA": "Akola",
    "AMRAVATI RURAL": "Amravati (R)",
    "AMRAVATI CITY": "Amravati (C)",
    "BULDHANA": "Buldhana",
    "WASHIM": "Washim",
    "YAVATMAL": "Yavatmal",
    "BEED": "Beed",
    "CHHATRAPATI SAMBHAJINAGAR (RURAL)": "Chh. Sambhaji N. (R)",
    "CHHATRAPATI SAMBHAJINAGAR CITY": "Chh. Sambhaji N. (C)",
    "DHARASHIV": "Dharashiv",
    "OSMANABAD": "Dharashiv",
    "JALNA": "Jalna",
    "BRIHAN MUMBAI CITY": "Mumbai (C)",
    "MUMBAI CITY": "Mumbai (C)",
    "Mira-Bhayandar, Vasai-Virar Police Commissioner": "Mira Bhyander V.V. (C)",
    "MIRA-BHAYANDAR, VASAI-VIRAR POLICE COMMISSIONER": "Mira Bhyander V.V. (C)",
    "NAGPUR CITY": "Nagpur (C)",
    "NASHIK CITY": "Nasik (C)",
    "NASIK CITY": "Nasik (C)",
    "NAVI MUMBAI": "Navi Mumbai (C)",
    "PIMPRI-CHINCHWAD": "Pimpri Chinchwad (C)",
    "PIMPRI CHINCHWAD": "Pimpri Chinchwad (C)",
    "PUNE CITY": "Pune (C)",
    "SOLAPUR CITY": "Solapur (C)",
    "THANE CITY": "Thane (C)",
    "GADCHIROLI": "Gadchiroli",
    "GONDIA": "Gondia",
    "PALGHAR": "Palghar",
    "RAIGAD": "Raigad",
    "RATNAGIRI": "Ratnagiri",
    "SINDHUDURG": "Sindhudurg",
    "THANE RURAL": "Thane (R)",
    "KOLHAPUR": "Kolhapur",
    "PUNE RURAL": "Pune (R)",
    "SANGLI": "Sangli",
    "SATARA": "Satara",
    "SOLAPUR RURAL": "Solapur (R)",
    "BHANDARA": "Bhandara",
    "CHANDRAPUR": "Chandrapur",
    "NAGPUR RURAL": "Nagpur (R)",
    "WARDHA": "Wardha",
    "HINGOLI": "Hingoli",
    "LATUR": "Latur",
    "NANDED": "Nanded",
    "PARBHANI": "Parbhani",
    "AHILYANAGAR": "Ahilyanagar",
    "AHMEDNAGAR": "Ahilyanagar",
    "DHULE": "Dhule",
    "JALGAON": "Jalgaon",
    "NANDURBAR": "Nandurbar",
    "NASHIK RURAL": "Nasik (R)",
    "NASIK RURAL": "Nasik (R)",
    "RAILWAY CHHATRAPATI SAMBHAJINAGAR": "Chh. Sambhaji N. Rly",
    "RAILWAY MUMBAI": "Mumbai Rly",
    "RAILWAY NAGPUR": "Nagpur Rly",
    "RAILWAY PUNE": "Pune Rly",
    "CYBER UNIT MAHARASHTRA STATE": "Cyber Unit Maharashtra State",
}


def _normalize_timeliness_unit(v) -> str:
    cleaned = _clean_unit(v)
    if cleaned in TIMELINESS_UNIT_ALIASES:
        return TIMELINESS_UNIT_ALIASES[cleaned]
    return TIMELINESS_UNIT_ALIASES.get(cleaned.upper(), cleaned)


# Training / Firing workbook labels → screenshot display names.
TRAINING_UNIT_ALIASES = {
    "Amravati Rural": "Amravati (R)",
    "Amravati City": "Amravati (C)",
    "Chhatrapati Sambhajinagar Rural": "Chh. Sambhaji N. (R)",
    "Chhatrapati Sambhajinagar City": "Chh. Sambhaji N. (C)",
    "Chh.Sambhaji Nagar Rural": "Chh. Sambhaji N. (R)",
    "Chh.Sambhaji Nagar City": "Chh. Sambhaji N. (C)",
    "Mira-Bhayandar Vasai-Virar": "Mira Bhyander V.V. (C)",
    "Mira-Bhayandar": "Mira Bhyander V.V. (C)",
    "Mumbai City": "Mumbai (C)",
    "Nagpur City": "Nagpur (C)",
    "Nagpur Rural": "Nagpur (R)",
    "Nashik City": "Nasik (C)",
    "Nashik Rural": "Nasik (R)",
    "Navi Mumbai": "Navi Mumbai (C)",
    "Pimpri Chinchwad": "Pimpri Chinchwad (C)",
    "Pune City": "Pune (C)",
    "Pune Rural": "Pune (R)",
    "Solapur City": "Solapur (C)",
    "Solapur Rural": "Solapur (R)",
    "Thane City": "Thane (C)",
    "Thane Rural": "Thane (R)",
    "Ahmednagar": "Ahilyanagar",
    "Osmanabad": "Dharashiv",
    "Naded": "Nanded",
}

# Screenshot Training range → unit list. Railway units are outside this list.
TRAINING_UNIT_RANGES = {
    "Akola": "Amravati Range",
    "Amravati (R)": "Amravati Range",
    "Buldhana": "Amravati Range",
    "Washim": "Amravati Range",
    "Yavatmal": "Amravati Range",
    "Beed": "Chh. Sambhaji N. Range",
    "Chh. Sambhaji N. (R)": "Chh. Sambhaji N. Range",
    "Dharashiv": "Chh. Sambhaji N. Range",
    "Jalna": "Chh. Sambhaji N. Range",
    "Amravati (C)": "Commissionerates",
    "Chh. Sambhaji N. (C)": "Commissionerates",
    "Mira Bhyander V.V. (C)": "Commissionerates",
    "Mumbai (C)": "Commissionerates",
    "Nagpur (C)": "Commissionerates",
    "Nasik (C)": "Commissionerates",
    "Navi Mumbai (C)": "Commissionerates",
    "Pimpri Chinchwad (C)": "Commissionerates",
    "Pune (C)": "Commissionerates",
    "Solapur (C)": "Commissionerates",
    "Thane (C)": "Commissionerates",
    "Gadchiroli": "Gadchiroli Range",
    "Gondia": "Gadchiroli Range",
    "Palghar": "Kokan Range",
    "Raigad": "Kokan Range",
    "Ratnagiri": "Kokan Range",
    "Sindhudurg": "Kokan Range",
    "Thane (R)": "Kokan Range",
    "Kolhapur": "Kolhapur Range",
    "Pune (R)": "Kolhapur Range",
    "Sangli": "Kolhapur Range",
    "Satara": "Kolhapur Range",
    "Solapur (R)": "Kolhapur Range",
    "Bhandara": "Nagpur Range",
    "Chandrapur": "Nagpur Range",
    "Nagpur (R)": "Nagpur Range",
    "Wardha": "Nagpur Range",
    "Hingoli": "Nanded Range",
    "Latur": "Nanded Range",
    "Nanded": "Nanded Range",
    "Parbhani": "Nanded Range",
    "Ahilyanagar": "Nasik Range",
    "Dhule": "Nasik Range",
    "Jalgaon": "Nasik Range",
    "Nandurbar": "Nasik Range",
    "Nasik (R)": "Nasik Range",
}


def _normalize_training_unit(v) -> str:
    cleaned = _clean_unit(v)
    return TRAINING_UNIT_ALIASES.get(cleaned, cleaned)


def _training_screenshot_range(unit: str) -> str:
    return TRAINING_UNIT_RANGES.get(unit, "")


def _to_seconds(v) -> float | None:
    if v in (None, ""):
        return None
    if isinstance(v, (int, float)):
        # Excel day fraction or already seconds if large
        if 0 <= float(v) < 1.5:
            return float(v) * 86400.0
        return float(v)
    if isinstance(v, time):
        return v.hour * 3600 + v.minute * 60 + v.second + v.microsecond / 1e6
    if isinstance(v, timedelta):
        return v.total_seconds()
    if isinstance(v, datetime):
        return v.hour * 3600 + v.minute * 60 + v.second + v.microsecond / 1e6
    s = str(v).strip()
    m = re.match(r"^(\d+):(\d{2})(?::(\d{2}(?:\.\d+)?))?$", s)
    if not m:
        raise WorkbookError(f"Cannot parse time value: {v!r}")
    h, mi, sec = int(m.group(1)), int(m.group(2)), float(m.group(3) or 0)
    return h * 3600 + mi * 60 + sec


def _period_label(month, year) -> str:
    try:
        m, y = int(month), int(year)
    except (TypeError, ValueError):
        raise WorkbookError(f"Invalid month/year: {month!r}/{year!r}")
    if m < 1 or m > 12:
        raise WorkbookError(f"Month out of range: {m}")
    return f"{MONTH_ABBR[m]} {y}"


def _header_period(cell) -> str | None:
    """Normalize a Source Data period header (datetime month or legacy label)."""
    if cell is None or cell == "":
        return None
    if isinstance(cell, datetime):
        return _period_label(cell.month, cell.year)
    if isinstance(cell, date):
        return _period_label(cell.month, cell.year)
    s = str(cell).strip()
    return s or None


def parse_source_data(wb) -> dict:
    rows = list(wb["Source Data"].iter_rows(values_only=True))
    if len(rows) < 3:
        raise WorkbookError("Source Data sheet is empty")
    groups = " ".join(str(c) for c in rows[0] if c).lower()
    if "trial" in groups:
        domain, n_groups = "conviction", 2
    elif "registered" in groups:
        domain, n_groups = "timeliness", 3
    else:
        raise WorkbookError("Cannot detect domain: expected 'Trial cases' or 'Registered Cases' header")
    header = rows[1]
    # First metric block only — later blocks repeat the same periods (convictions / rates).
    periods = []
    for c in header[4:]:
        p = _header_period(c)
        if p is None or p in periods:
            break
        periods.append(p)
    n = len(periods)
    if n < 2:
        raise WorkbookError("At least two reporting periods are required")
    need = n * n_groups
    facts, units, issues = [], [], []
    for i, r in enumerate(rows[2:], start=3):
        if not r or not r[2] or not r[3]:
            continue
        rng, unit, typ = _normalize_range(r[1]), str(r[2]).strip(), str(r[3]).strip()
        if domain == "conviction":
            unit = _normalize_conviction_unit(unit)
        elif domain == "timeliness":
            unit = _normalize_timeliness_unit(unit)
        vals = list(r[4:4 + need])
        if len(vals) < need:
            vals.extend([None] * (need - len(vals)))
        for k, p in enumerate(periods):
            den, num = _num(vals[k]), _num(vals[n + k])
            beyond = _num(vals[2 * n + k]) if domain == "timeliness" else 0
            if num > den:
                issues.append(f"Row {i} {unit} {typ} {p}: numerator exceeds denominator")
            facts.append({"unit": unit, "range": rng, "type": typ, "period": p,
                          "den": den, "num": num, "beyond": beyond})
        units.append(unit)
    if not facts:
        raise WorkbookError("No unit rows found")
    types = list(dict.fromkeys(f["type"] for f in facts))
    return {"domain": domain, "periods": periods, "types": types, "facts": facts,
            "unit_count": len(set(units)), "issues": issues[:50]}


def parse_emergency112(wb, rows=None) -> dict:
    rows = list(rows) if rows is not None else list(wb["Mastersheet"].iter_rows(values_only=True))
    if len(rows) < 3:
        raise WorkbookError("Mastersheet is empty")
    header = " ".join(str(c or "") for c in rows[1]).lower()
    if "district" not in header or "avg co" not in header:
        raise WorkbookError("Mastersheet does not look like Dashboard 112 data")
    facts, period_order, units_seen, issues = [], [], [], []
    for i, r in enumerate(rows[2:], start=3):
        if not r or r[3] in (None, ""):
            continue
        unit = _clean_unit(r[3])
        period = _period_label(r[1], r[2])
        if period not in period_order:
            period_order.append(period)
        try:
            den = _num(r[4])
            responded = _num(r[5])
            co_sec = _to_seconds(r[6])
            do_sec = _to_seconds(r[7])
            mdt_sec = _to_seconds(r[8])
            total_sec = _to_seconds(r[10])
            if total_sec is None and None not in (co_sec, do_sec, mdt_sec):
                total_sec = (co_sec or 0) + (do_sec or 0) + (mdt_sec or 0)
            closed = _num(r[11])
            pct = r[12]
            pct_100m = float(pct) if pct not in (None, "") else None
            if pct_100m is None and responded:
                pct_100m = 100.0 * closed / responded
            elif pct_100m is None:
                pct_100m = 0.0
        except WorkbookError as exc:
            issues.append(f"Row {i} {unit}: {exc}")
            continue
        facts.append({
            "unit": unit, "range": "", "type": "All", "period": period,
            "den": den, "num": closed, "beyond": 0,
            "responded": responded,
            "co_sec": co_sec or 0.0, "do_sec": do_sec or 0.0, "mdt_sec": mdt_sec or 0.0,
            "total_sec": total_sec if total_sec is not None else 0.0,
            "pct_100m": pct_100m,
        })
        if unit not in units_seen:
            units_seen.append(unit)
    if not facts:
        raise WorkbookError("No district rows found on Mastersheet")
    if len(period_order) < 2:
        raise WorkbookError("At least two months are required")
    return {
        "domain": "emergency112",
        "periods": period_order,
        "types": ["All"],
        "facts": facts,
        "unit_count": len(units_seen),
        "issues": issues[:50],
    }


_MONTH_FULL = {
    "january": "Jan", "february": "Feb", "march": "Mar", "april": "Apr",
    "may": "May", "june": "Jun", "july": "Jul", "august": "Aug",
    "september": "Sep", "october": "Oct", "november": "Nov", "december": "Dec",
    "jan": "Jan", "feb": "Feb", "mar": "Mar", "apr": "Apr", "jun": "Jun",
    "jul": "Jul", "aug": "Aug", "sep": "Sep", "oct": "Oct", "nov": "Nov", "dec": "Dec",
}


def _sheet_rows(ws):
    return list(ws.iter_rows(values_only=True))


def _header_index(rows, required):
    """Return (row_index, {lower header: col}) for the first row containing all required labels."""
    need = {s.lower() for s in required}
    for i, row in enumerate(rows[:12]):
        labels = {}
        for j, cell in enumerate(row or []):
            key = str(cell or "").strip().lower()
            if key:
                labels[key] = j
        if need.issubset(labels):
            return i, labels
    return None, {}


def _cell(row, idx):
    if idx is None or row is None or idx >= len(row):
        return None
    return row[idx]


def _month_label(month, year):
    key = str(month or "").strip().lower()
    abbr = _MONTH_FULL.get(key)
    if not abbr or year in (None, ""):
        return None
    try:
        y = int(float(year))
    except (TypeError, ValueError):
        return None
    return f"{abbr} {y}"


def _yes(v) -> bool:
    return str(v or "").strip().lower() in ("yes", "y", "true", "1")


def parse_training_consolidated(wb) -> dict:
    """Monthly refresher facts + annual firing snapshot from the consolidated workbook."""
    train_rows = _sheet_rows(wb["Training Data"])
    fire_rows = _sheet_rows(wb["Firing Data"])
    map_rows = _sheet_rows(wb["Unit Mapping"]) if "Unit Mapping" in wb.sheetnames else []
    appr_rows = _sheet_rows(wb["Approved Strength"]) if "Approved Strength" in wb.sheetnames else []

    _, map_h = _header_index(map_rows, ["canonical unit", "range / group"])
    ranges = {}
    if map_h:
        for row in map_rows:
            unit = _normalize_training_unit(_cell(row, map_h.get("canonical unit")))
            if not unit or unit.lower() == "canonical unit":
                continue
            ranges[unit] = _training_screenshot_range(unit) or _normalize_range(_cell(row, map_h.get("range / group")))

    _, appr_h = _header_index(appr_rows, ["canonical unit", "approved population"])
    approved = {}
    if appr_h:
        for row in appr_rows:
            raw_unit = _clean_unit(_cell(row, appr_h.get("canonical unit")))
            unit = _normalize_training_unit(raw_unit)
            if not unit or unit.lower() == "canonical unit":
                continue
            try:
                approved[unit] = _num(_cell(row, appr_h.get("approved population")))
            except WorkbookError:
                continue

    hi, th = _header_index(train_rows, ["canonical unit", "month", "year", "training attendances", "effective inclusion"])
    if hi is None:
        raise WorkbookError("Training Data sheet is missing expected headers")
    facts, period_order, units_seen, issues = [], [], [], []
    for i, row in enumerate(train_rows[hi + 1:], start=hi + 2):
        if not _yes(_cell(row, th.get("effective inclusion"))):
            continue
        raw_unit = _clean_unit(_cell(row, th.get("canonical unit")))
        unit = _normalize_training_unit(raw_unit)
        period = _month_label(_cell(row, th.get("month")), _cell(row, th.get("year")))
        if not unit or not period:
            continue
        if unit not in TRAINING_UNIT_RANGES:
            continue
        try:
            attend = _num(_cell(row, th.get("training attendances")))
            reported = _num(_cell(row, th.get("reported strength"))) if "reported strength" in th else 0
        except WorkbookError as exc:
            issues.append(f"Training row {i} {unit}: {exc}")
            continue
        den = approved.get(unit) or approved.get(raw_unit) or reported
        if den <= 0:
            issues.append(f"Training row {i} {unit}: missing approved/reported strength")
            continue
        if period not in period_order:
            period_order.append(period)
        facts.append({
            "unit": unit, "range": ranges.get(unit) or _training_screenshot_range(unit), "type": "Training", "period": period,
            "den": den, "num": attend, "beyond": 0,
        })
        if unit not in units_seen:
            units_seen.append(unit)
    if not facts:
        raise WorkbookError("No included training rows found")

    def _month_key(label):
        parts = str(label).split()
        order = {a: i for i, a in enumerate(MONTH_ABBR)}
        if len(parts) == 2 and parts[0] in order and parts[1].isdigit():
            return (int(parts[1]), order[parts[0]])
        return (9999, 99)

    period_order.sort(key=_month_key)

    fi, fh = _header_index(fire_rows, ["canonical unit", "total officers and staff", "completed firing"])
    firing_units = 0
    if fi is None:
        issues.append("Firing Data sheet is missing expected headers")
    else:
        for i, row in enumerate(fire_rows[fi + 1:], start=fi + 2):
            unit = _normalize_training_unit(_cell(row, fh.get("canonical unit")))
            if not unit or unit.lower() == "canonical unit" or unit not in TRAINING_UNIT_RANGES:
                continue
            try:
                den = _num(_cell(row, fh.get("total officers and staff")))
                num = _num(_cell(row, fh.get("completed firing")))
                remaining = _num(_cell(row, fh.get("remaining"))) if "remaining" in fh else max(den - num, 0)
            except WorkbookError as exc:
                issues.append(f"Firing row {i} {unit}: {exc}")
                continue
            rng = ranges.get(unit) or _training_screenshot_range(unit) or _normalize_range(_cell(row, fh.get("range / commissionerate")))
            facts.append({
                "unit": unit, "range": rng, "type": "Firing", "period": "YTD 2026",
                "den": den, "num": num, "beyond": remaining,
            })
            firing_units += 1
            if unit not in units_seen:
                units_seen.append(unit)
    if firing_units == 0:
        issues.append("No firing unit rows found")

    return {
        "domain": "training",
        "periods": period_order,
        "types": ["Training", "Firing"] if firing_units else ["Training"],
        "facts": facts,
        "unit_count": len(units_seen),
        "issues": issues[:50],
    }


def parse_training(wb, rows=None) -> dict:
    """Quarterly Training / Refresher Mastersheet (Unit × Quarter)."""
    rows = list(rows) if rows is not None else list(wb["Mastersheet"].iter_rows(values_only=True))
    if len(rows) < 2:
        raise WorkbookError("Training Mastersheet is empty")
    # Header may be row 1 (index 0)
    header_row = rows[0]
    header = " ".join(str(c or "") for c in header_row).lower()
    if "unit name" not in header or ("people present" not in header and "% of people trained" not in header):
        raise WorkbookError("Mastersheet does not look like Training Data")
    facts, period_order, units_seen, issues = [], [], [], []
    for i, r in enumerate(rows[1:], start=2):
        if not r or r[1] in (None, ""):
            continue
        unit = _clean_unit(r[1])
        period = str(r[2] or "").strip()
        if not period:
            issues.append(f"Row {i} {unit}: missing quarter")
            continue
        if period not in period_order:
            period_order.append(period)
        try:
            den, num = _num(r[3]), _num(r[4])
        except WorkbookError as exc:
            issues.append(f"Row {i} {unit}: {exc}")
            continue
        facts.append({
            "unit": unit, "range": "", "type": "All", "period": period,
            "den": den, "num": num, "beyond": 0,
        })
        if unit not in units_seen:
            units_seen.append(unit)
    if not facts:
        raise WorkbookError("No unit rows found on Training Mastersheet")
    if len(period_order) < 2:
        raise WorkbookError("At least two quarters are required")
    return {
        "domain": "training",
        "periods": period_order,
        "types": ["All"],
        "facts": facts,
        "unit_count": len(units_seen),
        "issues": issues[:50],
    }


_ANTF_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"]


def _antf_meeting_count(cell) -> int:
    """Count meetings in a month cell (date, multi-line dates, or NIL)."""
    if cell is None or cell == "":
        return 0
    if isinstance(cell, (datetime, date)):
        return 1
    text = str(cell).strip()
    if not text:
        return 0
    upper = text.upper().replace("--", " ").strip()
    if "NIL" in upper or upper in ("-", "NA", "N/A", "."):
        return 0
    parts = re.split(r"[\n;]+", text)
    count = 0
    for part in parts:
        part = part.strip()
        if not part:
            continue
        if "NIL" in part.upper():
            continue
        count += 1
    return count


def parse_antf_v9(wb, rows=None) -> dict:
    """Monthly ANTF Meeting Conducted (v9): Jan–Oct date cells + YTD timely MoM total."""
    sheet = "Meeting Conducted" if "Meeting Conducted" in wb.sheetnames else None
    if sheet is None:
        raise WorkbookError("Sheet 'Meeting Conducted' not found")
    rows = list(rows) if rows is not None else list(wb[sheet].iter_rows(values_only=True))
    if len(rows) < 3:
        raise WorkbookError("Meeting Conducted sheet is empty")
    header_row = rows[1]
    labels = {str(c or "").strip().lower(): i for i, c in enumerate(header_row or []) if str(c or "").strip()}
    if "name of unit" not in labels:
        raise WorkbookError("Meeting Conducted does not look like ANTF Meetings data")
    month_cols = []
    for abbr in _ANTF_MONTHS:
        idx = labels.get(abbr.lower())
        if idx is None:
            raise WorkbookError(f"Meeting Conducted missing month column {abbr}")
        month_cols.append((abbr, idx))
    mom_idx = labels.get("uploaded/not uploaded on ncord portal")
    if mom_idx is None:
        for key, idx in labels.items():
            if "uploaded" in key and "ncord" in key:
                mom_idx = idx
                break
    year = 2026
    facts, period_order, units_seen, issues = [], [], [], []
    for i, r in enumerate(rows[2:], start=3):
        if not r or r[0] in (None, ""):
            continue
        unit = _clean_unit(r[0])
        if not unit or unit.lower() in ("name of unit", "total meeting", "total meetings"):
            continue
        try:
            mom_ytd = _num(r[mom_idx]) if mom_idx is not None and mom_idx < len(r) else 0
        except WorkbookError:
            mom_ytd = 0
        month_counts = []
        for abbr, idx in month_cols:
            count = _antf_meeting_count(r[idx] if idx < len(r) else None)
            month_counts.append((abbr, count))
        if sum(c for _, c in month_counts) <= 0 and mom_ytd <= 0:
            # Skip blank template rows
            continue
        for abbr, count in month_counts:
            period = f"{abbr} {year}"
            if period not in period_order:
                period_order.append(period)
            facts.append({
                "unit": unit, "range": "", "type": "All", "period": period,
                "den": float(count), "num": 0.0, "beyond": 0,
                "meetings": float(count), "mom_uploaded": 0.0, "mom_ytd": float(mom_ytd),
            })
        if unit not in units_seen:
            units_seen.append(unit)
    if not facts:
        raise WorkbookError("No unit rows found on Meeting Conducted")

    def _month_key(label):
        parts = str(label).split()
        order = {a: i for i, a in enumerate(MONTH_ABBR)}
        if len(parts) == 2 and parts[0] in order and parts[1].isdigit():
            return (int(parts[1]), order[parts[0]])
        return (9999, 99)

    period_order.sort(key=_month_key)
    return {
        "domain": "antf",
        "periods": period_order,
        "types": ["All"],
        "facts": facts,
        "unit_count": len(units_seen),
        "issues": issues[:50],
    }


def parse_antf(wb, rows=None) -> dict:
    """ANTF Meetings Conducted sheet — v9 monthly or legacy cumulative snapshot."""
    sheet = "Meeting Conducted" if "Meeting Conducted" in wb.sheetnames else None
    if sheet is None:
        raise WorkbookError("Sheet 'Meeting Conducted' not found")
    rows = list(rows) if rows is not None else list(wb[sheet].iter_rows(values_only=True))
    if len(rows) < 3:
        raise WorkbookError("Meeting Conducted sheet is empty")
    header = " ".join(str(c or "") for c in rows[1]).lower()
    if "name of unit" not in header:
        raise WorkbookError("Meeting Conducted does not look like ANTF Meetings data")
    # v9: month columns + Total (not "total number of meetings")
    if " jan " in f" {header} " and "total number of meetings" not in header and re.search(r"\bjan\b", header):
        return parse_antf_v9(wb, rows=rows)
    if "total number of meetings" not in header:
        # Still try v9 if Jan..Oct headers exist
        labels = {str(c or "").strip().lower() for c in (rows[1] or [])}
        if {"jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct"} <= labels:
            return parse_antf_v9(wb, rows=rows)
        raise WorkbookError("Meeting Conducted does not look like ANTF Meetings data")
    # Column layout (row 2 header): unit, established, Jan..Oct, meetings, mom, meet_marks, min_marks, total, rank, clubbing
    facts, units_seen, issues = [], [], []
    period = "YTD 2026"
    for i, r in enumerate(rows[2:], start=3):
        if not r or r[0] in (None, ""):
            continue
        unit = _clean_unit(r[0])
        try:
            meetings = _num(r[12])
            mom = _num(r[13])
        except WorkbookError as exc:
            issues.append(f"Row {i} {unit}: {exc}")
            continue
        # den = meetings conducted; num = MoM uploaded count (NCORD)
        facts.append({
            "unit": unit, "range": "", "type": "All", "period": period,
            "den": meetings, "num": mom, "beyond": 0,
            "meetings": meetings, "mom_uploaded": mom, "mom_ytd": mom,
        })
        if unit not in units_seen:
            units_seen.append(unit)
    if not facts:
        raise WorkbookError("No unit rows found on Meeting Conducted")
    return {
        "domain": "antf",
        "periods": [period],
        "types": ["All"],
        "facts": facts,
        "unit_count": len(units_seen),
        "issues": issues[:50],
    }


def parse_hsp(wb, rows=None) -> dict:
    """HSP facts — prefer Master sheet monthly Date rows; fall back to Quaterly."""
    # Master sheet has Year/Month/Date monthly rows; Quaterly is pre-aggregated quarters
    if "Master sheet" in wb.sheetnames:
        sheet = "Master sheet"
    elif "Quaterly" in wb.sheetnames:
        sheet = "Quaterly"
    else:
        raise WorkbookError("Sheet 'Master sheet' or 'Quaterly' not found")
    rows = list(rows) if rows is not None else list(wb[sheet].iter_rows(values_only=True))
    if len(rows) < 2:
        raise WorkbookError(f"{sheet} sheet is empty")
    header = " ".join(str(c or "") for c in rows[0]).lower()
    if "total accident" not in header or "total killed" not in header:
        raise WorkbookError(f"{sheet} does not look like HSP accident/killed data")
    # Quaterly: Sr, Unit, Quarter, Accident, Killed, Injured, ...
    # Master sheet: Sr, Unit, Year, Month, Accident, Killed, Injured, Date, ..., Quarter
    is_master = sheet == "Master sheet"
    facts_map = {}  # (unit, period) -> fact
    period_order, units_seen, issues = [], [], []
    for i, r in enumerate(rows[1:], start=2):
        if not r or r[1] in (None, ""):
            continue
        unit = _normalize_hsp_unit(r[1])
        try:
            if is_master:
                # Prefer Year+Month; Date column is the monthly anchor
                period = _period_label(r[3], r[2])
                accidents, killed, injured = _num(r[4]), _num(r[5]), _num(r[6])
            else:
                period = str(r[2] or "").strip()
                accidents, killed, injured = _num(r[3]), _num(r[4]), _num(r[5])
        except WorkbookError as exc:
            issues.append(f"Row {i} {unit}: {exc}")
            continue
        if not period:
            issues.append(f"Row {i} {unit}: missing period")
            continue
        key = (unit, period)
        if key in facts_map:
            # Duplicate rows — keep first (Master is one row per unit-month)
            continue
        facts_map[key] = {
            "unit": unit, "range": "", "type": "All", "period": period,
            "den": accidents, "num": killed, "beyond": injured,
            "accidents": accidents, "killed": killed, "injured": injured,
        }
        if period not in period_order:
            period_order.append(period)
        if unit not in units_seen:
            units_seen.append(unit)
    if not facts_map:
        raise WorkbookError(f"No unit rows found on HSP {sheet} sheet")
    if len(period_order) < 2:
        raise WorkbookError("At least two reporting periods are required")

    # Chronological order: monthly "Jan 2025" or quarterly "Jan-Mar 2025"
    _month_ord = {m: i for i, m in enumerate(MONTH_ABBR[1:], 1)}
    _qord = {"Jan-Mar": 0, "Apr-Jun": 1, "Jul-Sep": 2, "Oct-Dec": 3}

    def _pkey(p):
        parts = str(p).split()
        if len(parts) == 2 and parts[0] in _month_ord and parts[1].isdigit():
            return (int(parts[1]), _month_ord[parts[0]])
        if len(parts) == 2 and parts[0] in _qord and parts[1].isdigit():
            return (int(parts[1]), _qord[parts[0]])
        return (0, 0, p)

    period_order = sorted(period_order, key=_pkey)

    return {
        "domain": "hsp",
        "periods": period_order,
        "types": ["All"],
        "facts": list(facts_map.values()),
        "unit_count": len(units_seen),
        "issues": issues[:50],
    }


def parse_cybercrime(wb) -> dict:
    """Financial Fraud Cyber Data — union Mastersheet_2025 + Mastersheet_2026 (or Mastersheet)."""
    sheet_names = []
    for name in ("Mastersheet_2025", "Mastersheet_2026", "Mastersheet"):
        if name in wb.sheetnames and name not in sheet_names:
            sheet_names.append(name)
    if not sheet_names:
        raise WorkbookError("Cybercrime Mastersheet_2025 / Mastersheet_2026 not found")

    facts_map = {}
    period_order, units_seen, issues = [], [], []

    for sheet in sheet_names:
        rows = list(wb[sheet].iter_rows(values_only=True))
        if len(rows) < 2:
            continue
        header = " ".join(str(c or "") for c in rows[0]).lower()
        if "registered" not in header or "detected" not in header:
            raise WorkbookError(f"{sheet} does not look like cybercrime financial-fraud data")
        for i, r in enumerate(rows[1:], start=2):
            if not r or r[1] in (None, ""):
                continue
            unit = _normalize_cyber_unit(r[1])
            try:
                # Cols: Unit, Month name, Reg, Det, Arr, Fraud, Freeze, Recovered, Month#, Year, …
                period = _period_label(r[9], r[10])
                registered, detected, arrested = _num(r[3]), _num(r[4]), _num(r[5])
                fraud_amt, freeze_amt, recover_amt = _num(r[6]), _num(r[7]), _num(r[8])
            except WorkbookError as exc:
                issues.append(f"{sheet} row {i} {unit}: {exc}")
                continue
            if not period:
                issues.append(f"{sheet} row {i} {unit}: missing period")
                continue
            key = (unit, period)
            if key in facts_map:
                continue
            facts_map[key] = {
                "unit": unit, "range": "", "type": "All", "period": period,
                "den": registered, "num": detected, "beyond": arrested,
                "registered": registered, "detected": detected, "arrested": arrested,
                "fraud_amt": fraud_amt, "freeze_amt": freeze_amt, "recover_amt": recover_amt,
            }
            if period not in period_order:
                period_order.append(period)
            if unit not in units_seen:
                units_seen.append(unit)

    if not facts_map:
        raise WorkbookError("No unit rows found on cybercrime mastersheets")
    if len(period_order) < 2:
        raise WorkbookError("At least two reporting periods are required")

    _month_ord = {m: i for i, m in enumerate(MONTH_ABBR[1:], 1)}

    def _pkey(p):
        parts = str(p).split()
        if len(parts) == 2 and parts[0] in _month_ord and parts[1].isdigit():
            return (int(parts[1]), _month_ord[parts[0]])
        return (0, 0, p)

    period_order = sorted(period_order, key=_pkey)
    # Drop trailing empty months (workbook often pads future months with zeros)
    while period_order:
        p = period_order[-1]
        total_reg = sum(float(facts_map[k].get("registered") or 0) for k in facts_map if k[1] == p)
        if total_reg > 0:
            break
        period_order.pop()
        for k in [key for key in facts_map if key[1] == p]:
            del facts_map[k]
    if len(period_order) < 2:
        raise WorkbookError("At least two reporting periods with data are required")
    return {
        "domain": "cybercrime",
        "periods": period_order,
        "types": ["All"],
        "facts": list(facts_map.values()),
        "unit_count": len(units_seen),
        "issues": issues[:50],
    }


def parse_workbook(content: bytes):
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise WorkbookError(f"Cannot open workbook: {exc}")
    names = wb.sheetnames
    # Year-split cybercrime workbooks (Financial Fraud Cyber Data.xlsx)
    if "Mastersheet_2025" in names or "Mastersheet_2026" in names:
        return parse_cybercrime(wb)
    if "Quaterly" in names or ("Master sheet" in names and "Killed_Working" in names):
        return parse_hsp(wb)
    if "Training Data" in names and "Firing Data" in names:
        return parse_training_consolidated(wb)
    if "Meeting Conducted" in names:
        return parse_antf(wb)
    if "Mastersheet" in names:
        # read_only sheets are single-pass — load once
        ms_rows = list(wb["Mastersheet"].iter_rows(values_only=True))
        h0 = " ".join(str(c or "") for c in (ms_rows[0] if ms_rows else []))
        h1 = " ".join(str(c or "") for c in (ms_rows[1] if len(ms_rows) > 1 else []))
        if "fraudulent" in h0.lower() or ("registered" in h0.lower() and "freeze" in h0.lower()):
            # Re-open — Mastersheet already consumed in read_only mode
            wb2 = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            return parse_cybercrime(wb2)
        # Training: headers on row 1
        if "unit name" in h0.lower() and ("people present" in h0.lower() or "% of people trained" in h0.lower()):
            return parse_training(wb, rows=ms_rows)
        # 112: headers on row 2
        if "district" in h1.lower() and "avg co" in h1.lower():
            return parse_emergency112(wb, rows=ms_rows)
    if "Source Data" in names:
        return parse_source_data(wb)
    raise WorkbookError("Sheet 'Source Data', Quaterly/HSP, Meeting Conducted, 112 Mastersheet, Training Mastersheet, Training Data, or Cybercrime Mastersheet not found")
