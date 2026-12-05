/** Helpers for DISHA 60-90 Days Charge Sheet monthly entry form (v2). */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";

export const STORAGE_KEY = "pcit-chargesheet-form-v2";
export const FORM_ID = "chargesheet";

/** Editable numeric fields — matches DISHA_Chargesheet_Form v2.html (pending is auto). */
export const NUM_FIELDS = ["aReg", "aIn", "aOut", "bReg", "bIn", "bOut"];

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
 * Validate chargesheet entry (same rules as DISHA_Chargesheet_Form v2.html).
 * Prefixes: a = 60 Day, b = 90 Day.
 * Pending = Registered − Within − Beyond (auto).
 * % pending = Pending ÷ Registered × 100.
 */
export function validateChargesheet(values, { range, unit, month }) {
  const v = {};
  NUM_FIELDS.forEach((k) => { v[k] = parseNum(values[k]); });

  const bad = new Set();
  NUM_FIELDS.forEach((k) => {
    const x = v[k];
    if (x != null && (Number.isNaN(x) || x < 0 || !Number.isInteger(x))) bad.add(k);
  });

  const sections = {};
  const pending = {};
  let anyErr = false;

  ["a", "b"].forEach((p) => {
    const errors = [];
    const warnings = [];
    const R = v[`${p}Reg`];
    const I = v[`${p}In`];
    const O = v[`${p}Out`];
    const keys = [`${p}Reg`, `${p}In`, `${p}Out`];

    if (keys.some((k) => bad.has(k))) {
      errors.push("Enter whole numbers (0 or more) only.");
    } else {
      if (I != null && R != null && I > R) {
        errors.push("Chargesheeted within time cannot be more than Registered cases.");
        bad.add(`${p}In`);
      }
      if (O != null && R != null && O > R) {
        errors.push("Chargesheeted beyond time cannot be more than Registered cases.");
        bad.add(`${p}Out`);
      }
      if (!errors.length && R != null && I != null && O != null && I + O > R) {
        errors.push(`Within (${I}) + Beyond (${O}) = ${I + O}, which is more than Registered cases (${R}).`);
        bad.add(`${p}In`);
        bad.add(`${p}Out`);
      }
    }

    const pi = bad.has(`${p}In`) || bad.has(`${p}Reg`) ? null : pct(I, R);
    const po = bad.has(`${p}Out`) || bad.has(`${p}Reg`) ? null : pct(O, R);
    const P = (!errors.length && R != null && I != null && O != null) ? R - I - O : null;
    const pp = P == null ? null : pct(P, R);
    pending[p] = P;

    if (errors.length) anyErr = true;
    sections[p] = { errors, warnings, pi, po, pp, pending: P };
  });

  const filled = NUM_FIELDS.every((k) => v[k] != null) && !!range && !!unit && !!month;

  return {
    values: v,
    aP: pending.a,
    bP: pending.b,
    api: sections.a.pi,
    apo: sections.a.po,
    app: sections.a.pp,
    bpi: sections.b.pi,
    bpo: sections.b.po,
    bpp: sections.b.pp,
    sections,
    bad,
    ok: filled && !anyErr,
    filled,
    hasErr: anyErr,
  };
}
