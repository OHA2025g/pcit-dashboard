/** Helpers for DISHA Deradicalization ATS monthly entry form. */

export const STORAGE_KEY = "pcit-deradicalization-ats-form-v1";

export const NUM_FIELDS = ["gReg", "gAct"];

export const EMPTY_NUMS = Object.fromEntries(NUM_FIELDS.map((k) => [k, ""]));

export function parseNum(raw) {
  const s = String(raw ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function pct(num, den) {
  if (num == null || den == null || !den) return null;
  return (num / den) * 100;
}

export function fmtPct(p) {
  return p == null ? "—" : `${p.toFixed(1)}%`;
}

export function loadRecords() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

export function saveRecords(recs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recs));
  } catch {
    /* ignore quota */
  }
}

export function recordKey(unit, month) {
  return unit && month ? `${unit}|${month}` : "";
}

/**
 * Validate deradicalization ATS entry (same rules as DISHA Deradicalization ATS Form.html).
 * When meeting is No, senior officer is treated as N/A.
 */
export function validateDeradicalization(values, { range, unit, month, mtg = "", off = "" }) {
  const v = {};
  NUM_FIELDS.forEach((k) => { v[k] = parseNum(values[k]); });

  const bad = new Set();
  const errors = [];
  const warnings = [];
  const meetingWarnings = [];

  NUM_FIELDS.forEach((k) => {
    const x = v[k];
    if (x != null && (Number.isNaN(x) || x < 0 || !Number.isInteger(x))) bad.add(k);
  });
  if (bad.size) errors.push("Enter whole numbers (0 or more) only.");

  const { gReg: G, gAct: A } = v;
  if (!bad.size && A != null && G != null && A > G) {
    errors.push("Active employees cannot be more than Registered employees.");
    bad.add("gAct");
  }
  if (!bad.size && G === 0) {
    warnings.push("No employees registered on NATGRID. % Active cannot be calculated.");
  }

  const p = bad.size ? null : pct(A, G);

  const noMtg = mtg === "No";
  const resolvedOff = noMtg ? "N/A" : off;
  if (noMtg) {
    meetingWarnings.push("Monthly meeting not conducted. Please make sure this is correct.");
  }

  const filled =
    NUM_FIELDS.every((k) => v[k] != null) &&
    !!mtg &&
    !!resolvedOff &&
    !!range &&
    !!unit &&
    !!month;

  return {
    values: v,
    p,
    mtg,
    off: resolvedOff,
    errors,
    warnings,
    meetingWarnings,
    bad,
    ok: filled && !errors.length,
    filled,
    hasErr: errors.length > 0,
  };
}
