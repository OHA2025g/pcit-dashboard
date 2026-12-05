/** Helpers for DISHA Anti-Narcotics (NCORD) monthly entry form. */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";

export const STORAGE_KEY = "pcit-antinarcotics-form-v1";
export const FORM_ID = "antinarcotics";

export const NUM_FIELDS = ["nMeet", "nMom"];

export const EMPTY_NUMS = Object.fromEntries(NUM_FIELDS.map((k) => [k, ""]));

export function parseNum(raw) {
  const s = String(raw ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function score(meetings, mom) {
  return meetings * 3 + mom * 2;
}

export function loadRecords(userId) {
  return loadUserRecords(STORAGE_KEY, userId);
}

export function saveRecords(recs, userId) {
  saveUserRecords(STORAGE_KEY, userId, recs);
}

export function recordKey(unit, month) {
  return unit && month ? `${unit}|${month}` : "";
}

/**
 * Validate anti-narcotics entry (same rules as DISHA Anti-Narcotics Form.html).
 * Total score = (Meetings × 3) + (Timely MOM × 2).
 */
export function validateAntiNarcotics(values, { range, unit, month }) {
  const v = {};
  NUM_FIELDS.forEach((k) => { v[k] = parseNum(values[k]); });

  const bad = new Set();
  const errors = [];
  const warnings = [];

  NUM_FIELDS.forEach((k) => {
    const x = v[k];
    if (x != null && (Number.isNaN(x) || x < 0 || !Number.isInteger(x))) bad.add(k);
  });
  if (bad.size) errors.push("Enter whole numbers (0 or more) only.");

  const { nMeet: M, nMom: U } = v;
  if (!bad.size && M != null && U != null && U > M) {
    errors.push("Timely MOM uploads cannot be more than Meetings conducted.");
    bad.add("nMom");
  }
  if (!bad.size && M === 0 && U === 0) {
    warnings.push("No meetings this month. The score will be 0.");
  }

  const okM = M != null && !bad.has("nMeet");
  const okU = U != null && !bad.has("nMom");
  const pm = okM ? M * 3 : null;
  const pu = okU ? U * 2 : null;
  const pt = okM && okU && !errors.length ? pm + pu : null;

  const filled =
    NUM_FIELDS.every((k) => v[k] != null)
    && !!range
    && !!unit
    && !!month;

  return {
    values: v,
    pm,
    pu,
    pt,
    errors,
    warnings,
    bad,
    ok: filled && !errors.length,
    filled,
    hasErr: errors.length > 0,
  };
}
