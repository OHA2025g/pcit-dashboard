/** Shared helpers for DISHA Conviction monthly entry form (v2). */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";

export const STORAGE_KEY = "pcit-conviction-form-v2";
export const FORM_ID = "conviction";

/** JMFC unfined counts exclude these IPC / BNS sections (DISHA Conviction Form v2). */
export const JMFC_EXCLUSIONS = [
  "Sec. 223 BNS (Sec. 188 IPC)",
  "Sec. 271 BNS (Sec. 269 IPC)",
  "Sec. 272 BNS (Sec. 270 IPC)",
  "Sec. 285 BNS (Sec. 283 IPC)",
];

/** Numeric entry fields — matches DISHA_Conviction_Form_v2.html. */
export const NUM_FIELDS = ["jTot", "jTotConv", "jUf", "jUfConv", "sTrial", "sConv"];

export const JMFC_TOTAL_FIELDS = ["jTot", "jTotConv"];
export const JMFC_UNFINED_FIELDS = ["jUf", "jUfConv"];
export const SESSIONS_FIELDS = ["sTrial", "sConv"];

/** Sample range → units from DISHA Conviction Form v2 (fallback if /meta unavailable). */
export const SAMPLE_RANGES = {
  Commissionerates: [
    "Mumbai", "Thane City", "Navi Mumbai", "Mira-Bhayandar Vasai-Virar",
    "Pune City", "Pimpri-Chinchwad", "Nagpur City", "Nashik City",
    "Amravati City", "Chhatrapati Sambhajinagar City", "Solapur City",
  ],
  "Konkan Range": ["Thane Rural", "Palghar", "Raigad", "Ratnagiri", "Sindhudurg"],
  "Nashik Range": ["Nashik Rural", "Ahilyanagar", "Dhule", "Jalgaon", "Nandurbar"],
  "Kolhapur Range": ["Kolhapur", "Pune Rural", "Sangli", "Satara", "Solapur Rural"],
  "Chhatrapati Sambhajinagar Range": [
    "Chhatrapati Sambhajinagar Rural", "Jalna", "Beed", "Dharashiv",
  ],
  "Nanded Range": ["Nanded", "Latur", "Parbhani", "Hingoli"],
  "Amravati Range": ["Amravati Rural", "Akola", "Buldhana", "Washim", "Yavatmal"],
  "Nagpur Range": ["Nagpur Rural", "Wardha", "Bhandara", "Gondia", "Chandrapur", "Gadchiroli"],
};

export function ym(y, m) {
  return `${y}-${String(m).padStart(2, "0")}`;
}

export function currentYm(d = new Date()) {
  return ym(d.getFullYear(), d.getMonth() + 1);
}

export function previousYm(d = new Date()) {
  const p = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return ym(p.getFullYear(), p.getMonth() + 1);
}

/**
 * Day-of-month when the current calendar month becomes selectable for entry.
 * On days 1–10, users may only select up to last month.
 */
export const ENTRY_MONTH_OPEN_DAY = 11;

/** Latest YYYY-MM the user may enter right now. */
export function maxEntryYm(d = new Date()) {
  return d.getDate() < ENTRY_MONTH_OPEN_DAY ? previousYm(d) : currentYm(d);
}

export function todayIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** YYYY-MM from a YYYY-MM or YYYY-MM-DD value. */
export function ymFromDate(iso) {
  if (!iso || typeof iso !== "string") return "";
  return iso.length >= 7 ? iso.slice(0, 7) : "";
}

/** YYYY-MM for the month picker (defaults to the latest selectable month). */
export function defaultDateForMonth(monthYm, d = new Date()) {
  if (!monthYm || !/^\d{4}-\d{2}$/.test(monthYm)) return maxEntryYm(d);
  const max = maxEntryYm(d);
  return monthYm > max ? max : monthYm;
}

export function monthLabel(value) {
  if (!value) return "";
  const [y, m] = value.split("-");
  return new Date(+y, +m - 1, 1).toLocaleString("en-IN", { month: "short", year: "numeric" });
}

/** Display label for YYYY-MM-DD (falls back to month label). */
export function dateLabel(iso) {
  if (!iso) return "";
  if (/^\d{4}-\d{2}$/.test(iso)) return monthLabel(iso);
  const [y, m, da] = iso.split("-");
  if (!da) return monthLabel(iso);
  return new Date(+y, +m - 1, +da).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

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

export function yearOf(month, mode) {
  const [y, mm] = month.split("-").map(Number);
  return mode === "FY" ? (mm >= 4 ? y : y - 1) : y;
}

export function monthsInYear(year, mode) {
  const out = [];
  for (let i = 0; i < 12; i += 1) {
    const d = mode === "FY" ? new Date(year, 3 + i, 1) : new Date(year, i, 1);
    out.push(ym(d.getFullYear(), d.getMonth() + 1));
  }
  return out;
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
 * Validate conviction entry values (same rules as DISHA_Conviction_Form_v2.html).
 * JMFC % = jUfConv ÷ jUf × 100 (excluding listed sections).
 * Fined = Total − Unfined.
 * Sessions % = sConv ÷ sTrial × 100.
 * @returns {{ values, jp, sp, jFin, jFinConv, ok, filled, hasErr, errors, warnings, bad }}
 */
export function validateConviction(values, { range, unit, month }) {
  const v = {};
  NUM_FIELDS.forEach((k) => { v[k] = parseNum(values[k]); });

  const je = [];
  const jw = [];
  const se = [];
  const bad = new Set();

  NUM_FIELDS.forEach((k) => {
    const x = v[k];
    if (x != null && (Number.isNaN(x) || x < 0 || !Number.isInteger(x))) bad.add(k);
  });
  if (bad.size) je.push("Enter whole numbers (0 or more) only.");

  const { jTot: T, jTotConv: TC, jUf: t, jUfConv: c, sTrial: st, sConv: sc } = v;

  if (!bad.size) {
    if (TC != null && T != null && TC > T) {
      je.push("Total: convicted cases cannot be more than cases with judgement delivered.");
      bad.add("jTotConv");
    }
    if (c != null && t != null && c > t) {
      je.push("Convicted cases (excluding above sections) cannot be more than cases with judgement delivered (excluding above sections).");
      bad.add("jUfConv");
    }
    if (t != null && T != null && t > T) {
      je.push("Cases excluding above sections cannot be more than Total cases.");
      bad.add("jUf");
    }
    if (c != null && TC != null && c > TC) {
      je.push("Convicted cases excluding above sections cannot be more than Total convicted cases.");
      bad.add("jUfConv");
    }
  }

  const ok4 = [T, TC, t, c].every((x) => x != null)
    && !["jTot", "jTotConv", "jUf", "jUfConv"].some((k) => bad.has(k));
  const jFin = ok4 ? T - t : null;
  const jFinConv = ok4 ? TC - c : null;
  if (ok4 && jFinConv > jFin) {
    jw.push(
      `Fined convicted (${jFinConv}) is more than Fined trial cases (${jFin}). Please re-check the Total and excluding-sections figures.`,
    );
  }

  if (sc != null && st != null && sc > st) {
    se.push("Convicted cases cannot be more than Trial cases.");
    bad.add("sConv");
  }

  // Match HTML: hide JMFC % when unfined inputs are invalid; Sessions % when sConv invalid.
  const jp = bad.has("jUf") || bad.has("jUfConv") ? null : pct(c, t);
  const sp = bad.has("sConv") ? null : pct(sc, st);

  const filled = NUM_FIELDS.every((k) => v[k] != null) && !!range && !!unit && !!month;
  const hasErr = je.length + se.length > 0;
  const ok = filled && !hasErr;

  return {
    values: v,
    jp,
    sp,
    jFin,
    jFinConv,
    ok,
    filled,
    hasErr,
    errors: { jmfc: je, sessions: se },
    warnings: { jmfc: jw },
    bad,
  };
}

/** Build range → units map from /meta unit_ranges. */
export function rangesFromMeta(meta) {
  if (!meta?.unit_ranges) return null;
  const map = {};
  Object.entries(meta.unit_ranges).forEach(([unit, range]) => {
    if (!range) return;
    if (!map[range]) map[range] = [];
    map[range].push(unit);
  });
  Object.keys(map).forEach((r) => map[r].sort((a, b) => a.localeCompare(b)));
  if (!Object.keys(map).length) return null;
  return map;
}
