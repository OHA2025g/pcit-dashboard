/** Helpers for DISHA Anti-Narcotics (NCORD) monthly entry form. */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";
import { todayIso } from "@/lib/convictionForm";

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

/** Format stored YYYY-MM-DD as DD/MM/YYYY for display. */
export function formatMeetingDate(iso) {
  const s = String(iso || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || "—";
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y}`;
}

/** Allowed meeting-date window for the reporting month (not after today). */
export function meetingDateBounds(monthYm, d = new Date()) {
  const today = todayIso(d);
  if (!monthYm || !/^\d{4}-\d{2}$/.test(monthYm)) {
    return { min: undefined, max: today };
  }
  const [y, mo] = monthYm.split("-").map(Number);
  const lastDay = new Date(y, mo, 0).getDate();
  const monthEnd = `${monthYm}-${String(lastDay).padStart(2, "0")}`;
  return {
    min: `${monthYm}-01`,
    max: monthEnd < today ? monthEnd : today,
  };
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
 * Total Score = (Meetings × 3) + (Timely MOM × 2).
 */
export function validateAntiNarcotics(values, { range, unit, month, meetingDate = "" }) {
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

  const resolvedMeetingDate = String(meetingDate || "").trim();
  let dateBad = false;
  const bounds = meetingDateBounds(month);
  if (resolvedMeetingDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(resolvedMeetingDate)) {
      dateBad = true;
      errors.push("Enter date of meeting as DD/MM/YYYY.");
    } else if (bounds.min && resolvedMeetingDate < bounds.min) {
      dateBad = true;
      errors.push("Date of meeting cannot be before the selected month.");
    } else if (bounds.max && resolvedMeetingDate > bounds.max) {
      dateBad = true;
      errors.push("Date of meeting cannot be after today (or outside the selected month).");
    }
  }

  const okM = M != null && !bad.has("nMeet");
  const okU = U != null && !bad.has("nMom");
  const pm = okM ? M * 3 : null;
  const pu = okU ? U * 2 : null;
  const pt = okM && okU && !errors.length ? pm + pu : null;

  const filled =
    NUM_FIELDS.every((k) => v[k] != null)
    && !!resolvedMeetingDate
    && !dateBad
    && !!range
    && !!unit
    && !!month;

  return {
    values: v,
    meetingDate: resolvedMeetingDate,
    pm,
    pu,
    pt,
    errors,
    warnings,
    bad,
    dateBad,
    ok: filled && !errors.length,
    filled,
    hasErr: errors.length > 0,
  };
}
