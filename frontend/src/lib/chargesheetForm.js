/** Helpers for DISHA 60-90 Days Charge Sheet monthly entry form. */

export const STORAGE_KEY = "pcit-chargesheet-form-v1";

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
 * Validate chargesheet entry (same rules as DISHA Chargesheet Form.html).
 * Prefixes: a = 60 Day, b = 90 Day.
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
  let anyErr = false;

  ["a", "b"].forEach((p) => {
    const errors = [];
    const R = v[`${p}Reg`];
    const I = v[`${p}In`];
    const O = v[`${p}Out`];

    if ([`${p}Reg`, `${p}In`, `${p}Out`].some((k) => bad.has(k))) {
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
    if (errors.length) anyErr = true;
    sections[p] = { errors, pi, po };
  });

  const filled = NUM_FIELDS.every((k) => v[k] != null) && !!range && !!unit && !!month;

  return {
    values: v,
    api: sections.a.pi,
    apo: sections.a.po,
    bpi: sections.b.pi,
    bpo: sections.b.po,
    sections,
    bad,
    ok: filled && !anyErr,
    filled,
    hasErr: anyErr,
  };
}
