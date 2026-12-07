/** Helpers for DISHA Cybercrime monthly entry form (v2 Financial / Non Financial). */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";

export const STORAGE_KEY = "pcit-cybercrime-form-v2";
export const FORM_ID = "cybercrime";

export const FIN_TYPE = "Financial Fraud";
export const NF_TYPE = "Non Financial Fraud";

export const FRAUD_TYPES = [FIN_TYPE, NF_TYPE];

/** Field defs: key, label, kind n=count a=amount */
export const FIN_FIELDS = [
  { key: "reg", label: "No. of registered cases", kind: "n" },
  { key: "det", label: "No. of detected cases", kind: "n" },
  { key: "amt", label: "Fraudulent amount in Rs.", kind: "a" },
  { key: "frz", label: "Freeze / Hold / Lien amount", kind: "a" },
  { key: "rec", label: "Recovered fraudulent amount", kind: "a" },
];

export const NF_FIELDS = [
  { key: "reg", label: "No. of registered cases", kind: "n" },
  { key: "det", label: "No. of detected cases", kind: "n" },
  { key: "arr", label: "No. of arrested", kind: "n" },
];

/** @deprecated Prefer fieldsForType; kept for callers that expect a flat list of all keys. */
export const ROW_FIELDS = [
  ...FIN_FIELDS,
  { key: "arr", label: "No. of arrested", kind: "n" },
];

export function fieldsForType(type) {
  if (type === FIN_TYPE) return FIN_FIELDS;
  if (type === NF_TYPE) return NF_FIELDS;
  return [];
}

export const EMPTY_ROW = () => ({
  id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  type: "",
  reg: "",
  det: "",
  amt: "",
  frz: "",
  rec: "",
  arr: "",
});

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

export function fmtInr(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export function fmtNum(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return Math.round(n).toLocaleString("en-IN");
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

export function sumTotals(rows) {
  const T = { reg: 0, det: 0, amt: 0, frz: 0, rec: 0, arr: 0 };
  rows.forEach((o) => {
    Object.keys(T).forEach((k) => {
      const n = typeof o[k] === "number" ? o[k] : parseNum(o[k]);
      if (n != null && !Number.isNaN(n)) T[k] += n;
    });
  });
  return T;
}

/**
 * Validate cybercrime fraud rows (same rules as New HTML Files/DISHA Cybercrime Form.html).
 */
export function validateCybercrime(rows, { range, unit, month }) {
  const parsed = [];
  let anyErr = false;
  let filled = rows.length > 0;
  const T = { reg: 0, det: 0, amt: 0, frz: 0, rec: 0, arr: 0, nreg: 0 };
  const rowResults = [];

  rows.forEach((raw) => {
    const type = raw.type || "";
    const fields = fieldsForType(type);
    const o = {
      type,
      reg: parseNum(raw.reg),
      det: parseNum(raw.det),
      amt: parseNum(raw.amt),
      frz: parseNum(raw.frz),
      rec: parseNum(raw.rec),
      arr: parseNum(raw.arr),
    };
    const errors = [];
    const warnings = [];
    const bad = new Set();

    fields.forEach((f) => {
      const x = o[f.key];
      if (x != null && (Number.isNaN(x) || x < 0 || !Number.isInteger(x))) bad.add(f.key);
    });
    if (bad.size) errors.push("Enter whole numbers (0 or more) only.");
    else if (type === FIN_TYPE) {
      if (o.det != null && o.reg != null && o.det > o.reg) {
        errors.push("Detected cases cannot be more than Registered cases.");
        bad.add("det");
      }
      if (o.frz != null && o.amt != null && o.frz > o.amt) {
        errors.push("Freeze / Hold / Lien amount cannot be more than Fraudulent amount.");
        bad.add("frz");
      }
      if (o.rec != null && o.amt != null && o.rec > o.amt) {
        errors.push("Recovered amount cannot be more than Fraudulent amount.");
        bad.add("rec");
      }
      if (o.rec != null && o.frz != null && o.rec > o.frz && !bad.has("rec")) {
        warnings.push("Recovered amount is more than the Freeze amount. Please re-check.");
      }
      if (o.reg > 0 && o.amt === 0) {
        warnings.push("Cases are registered but Fraudulent amount is 0. Please re-check.");
      }
    } else if (type === NF_TYPE) {
      if (o.det != null && o.reg != null && o.det > o.reg) {
        errors.push("Detected cases cannot be more than Registered cases.");
        bad.add("det");
      }
    }

    if (!type) filled = false;
    fields.forEach((f) => {
      if (o[f.key] == null) filled = false;
    });

    const detP = bad.has("det") || bad.has("reg") ? null : pct(o.det, o.reg);
    const frzP = type === FIN_TYPE && !(bad.has("frz") || bad.has("amt")) ? pct(o.frz, o.amt) : null;
    const recP = type === FIN_TYPE && !(bad.has("rec") || bad.has("amt")) ? pct(o.rec, o.amt) : null;
    const arrP = type === NF_TYPE && !(bad.has("arr") || bad.has("reg")) ? pct(o.arr, o.reg) : null;

    if (errors.length) anyErr = true;
    if (!errors.length) {
      ["reg", "det", "amt", "frz", "rec", "arr"].forEach((k) => { T[k] += o[k] || 0; });
      if (type === NF_TYPE) T.nreg += o.reg || 0;
    }

    parsed.push(o);
    rowResults.push({ id: raw.id, errors, warnings, bad, detP, frzP, recP, arrP });
  });

  filled = filled && !!range && !!unit && !!month;

  return {
    rows: parsed,
    rowResults,
    T,
    ok: !!filled && !anyErr,
    filled: !!filled,
    hasErr: anyErr || rows.length === 0,
  };
}
