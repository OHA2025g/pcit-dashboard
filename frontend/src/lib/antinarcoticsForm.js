/** Helpers for DISHA Anti-Narcotics (NCORD) monthly entry form (v2). */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";
import { todayIso } from "@/lib/convictionForm";

export const STORAGE_KEY = "pcit-antinarcotics-form-v2";
export const FORM_ID = "antinarcotics";

export function fmtMeetingDate(iso) {
  if (!iso) return "—";
  const [y, mo, da] = String(iso).split("-");
  if (!y || !mo || !da) return iso;
  return `${da}-${mo}-${y}`;
}

/** Meeting date must fall in the selected month and not after today. */
export function meetingDateBounds(monthYm, d = new Date()) {
  const today = todayIso(d);
  if (!monthYm || !/^\d{4}-\d{2}$/.test(monthYm)) {
    return { min: undefined, max: today };
  }
  const [y, mm] = monthYm.split("-").map(Number);
  const last = new Date(y, mm, 0).getDate();
  const monthEnd = `${monthYm}-${String(last).padStart(2, "0")}`;
  return {
    min: `${monthYm}-01`,
    max: monthEnd < today ? monthEnd : today,
  };
}

export function addDays(iso, n) {
  const t = new Date(`${iso}T00:00:00`);
  t.setDate(t.getDate() + n);
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, "0");
  const d = String(t.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Upload date choices: meeting day + next 3 days (DISHA Anti-Narcotics Form.html). */
export function uploadDateOptions(meetingDate) {
  if (!meetingDate) return [];
  return [0, 1, 2, 3].map((n) => {
    const value = addDays(meetingDate, n);
    const label = n === 0
      ? `${fmtMeetingDate(value)} (same day)`
      : `${fmtMeetingDate(value)} (day ${n})`;
    return { value, label };
  });
}

/** Score from Yes/No answers — Meeting=3, timely MOM=2. */
export function score(mtg, mom) {
  return (mtg === "Yes" ? 3 : 0) + (mom === "Yes" ? 2 : 0);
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
 * Meeting score = 3 if conducted; Minutes score = 2 if uploaded within 3 days.
 */
export function validateAntiNarcotics({
  range,
  unit,
  month,
  mtg = "",
  mDate = "",
  mom = "",
  uDate = "",
}) {
  const errors = [];
  const warnings = [];
  let dateBad = false;

  const noMtg = mtg === "No";
  let resolvedMDate = "";
  if (mtg === "Yes") {
    resolvedMDate = String(mDate || "").trim();
    dateBad = !!(resolvedMDate && month && !resolvedMDate.startsWith(month));
    if (dateBad) errors.push("Date of meeting must be in the selected month.");
  }

  const resolvedMom = mtg === "Yes" ? mom : (noMtg ? "N/A" : "");
  const resolvedUDate = resolvedMom === "Yes" ? String(uDate || "").trim() : "";

  if (resolvedMom === "Yes" && resolvedMDate && resolvedUDate) {
    const allowed = new Set(uploadDateOptions(resolvedMDate).map((o) => o.value));
    if (!allowed.has(resolvedUDate)) {
      errors.push("Date of upload must be the meeting date or one of the next 3 days.");
    }
  }

  if (noMtg) {
    warnings.push("Monthly meeting not conducted. Please make sure this is correct.");
  }
  if (resolvedMom === "No") {
    warnings.push("Minutes of Meeting not uploaded within 3 days. Minutes of Meeting score will be 0.");
  }

  const pm = mtg ? (mtg === "Yes" ? 3 : 0) : null;
  const pu = mtg === "No"
    ? 0
    : (resolvedMom === "Yes" ? 2 : (resolvedMom === "No" ? 0 : null));
  const pt = pm != null && pu != null ? pm + pu : null;

  const detOk =
    (mtg !== "Yes" || (!!resolvedMDate && !!resolvedMom && (resolvedMom !== "Yes" || !!resolvedUDate)))
    && !dateBad
    && errors.length === 0;

  const filled = !!mtg && detOk && !!range && !!unit && !!month;

  return {
    mtg,
    mDate: resolvedMDate,
    mom: resolvedMom,
    uDate: resolvedUDate,
    pm,
    pu,
    pt,
    errors,
    warnings,
    dateBad,
    ok: filled && !errors.length,
    filled,
    hasErr: errors.length > 0,
  };
}
