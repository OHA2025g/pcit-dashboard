/** Helpers for DISHA Deradicalization ATS monthly entry form (v2). */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";
import { todayIso } from "@/lib/convictionForm";

export const STORAGE_KEY = "pcit-deradicalization-ats-form-v2";
export const FORM_ID = "deradicalization";

export const NUM_FIELDS = ["gTotal", "gUsed", "gNotUsed", "gNotStarted"];

export const EMPTY_NUMS = Object.fromEntries(NUM_FIELDS.map((k) => [k, ""]));

/** Senior officer designations from DISHA_Deradicalization_ATS_Form v2.html */
export const DESIGNATION_OPTIONS = [
  "Addl. SP", "SP", "IG", "DCP", "Addl. CP", "Jt. CP", "CP",
];

export function parseNum(raw) {
  const s = String(raw ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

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
 * Validate deradicalization ATS entry (same rules as DISHA_Deradicalization_ATS_Form v2.html).
 * When meeting is No, senior officer is treated as N/A and detail fields are ignored.
 */
export function validateDeradicalization(
  values,
  {
    range,
    unit,
    month,
    mtg = "",
    off = "",
    mDate = "",
    mCount = "",
    oName = "",
    oDesig = "",
  },
) {
  const v = {};
  NUM_FIELDS.forEach((k) => { v[k] = parseNum(values[k]); });

  const bad = new Set();
  const errors = [];
  const warnings = [];
  const meetingErrors = [];
  const meetingWarnings = [];

  NUM_FIELDS.forEach((k) => {
    const x = v[k];
    if (x != null && (Number.isNaN(x) || x < 0 || !Number.isInteger(x))) bad.add(k);
  });
  if (bad.size) errors.push("Enter whole numbers (0 or more) only.");

  const { gTotal: T, gUsed: U, gNotUsed: N, gNotStarted: Z } = v;

  if (!bad.size) {
    if (U != null && T != null && U > T) {
      errors.push("Users who used NATGRID cannot be more than Total authorised users.");
      bad.add("gUsed");
    }
    if (N != null && T != null && N > T) {
      errors.push("Users who did not access NATGRID cannot be more than Total authorised users.");
      bad.add("gNotUsed");
    }
    if (!errors.length && T != null && U != null && N != null && U + N !== T) {
      errors.push(`Used (${U}) + Not accessed (${N}) = ${U + N}, which should equal Total authorised users (${T}).`);
      bad.add("gUsed");
      bad.add("gNotUsed");
    }
    if (Z != null && N != null && Z > N) {
      errors.push("Users who have not started till now cannot be more than users who did not access NATGRID this month.");
      bad.add("gNotStarted");
    }
    if (!errors.length && T === 0) {
      warnings.push("Total authorised users is 0. Please make sure this is correct.");
    }
  }

  const noMtg = mtg === "No";
  let resolvedMDate = "";
  let resolvedMCount = null;
  let dateBad = false;
  let countBad = false;

  if (mtg === "Yes") {
    resolvedMDate = String(mDate || "").trim();
    const cs = String(mCount ?? "").trim();
    resolvedMCount = cs === "" ? null : Number(cs);

    dateBad = !!(resolvedMDate && month && !resolvedMDate.startsWith(month));
    if (dateBad) meetingErrors.push("Date of meeting must be in the selected month.");

    countBad = resolvedMCount != null && (!Number.isInteger(resolvedMCount) || resolvedMCount < 1);
    if (countBad) meetingErrors.push("No. of attendees must be a whole number, 1 or more.");
  }

  if (noMtg) {
    meetingWarnings.push("Monthly ATC / ATB meeting not conducted. Please make sure this is correct.");
  }

  const resolvedOff = noMtg ? "N/A" : off;
  const resolvedOName = resolvedOff === "Yes" ? String(oName || "").trim() : "";
  const resolvedODesig = resolvedOff === "Yes" ? String(oDesig || "").trim() : "";

  const detOk =
    (mtg !== "Yes" || (resolvedMDate && resolvedMCount != null && !dateBad && !countBad))
    && (resolvedOff !== "Yes" || (!!resolvedOName && !!resolvedODesig));

  const filled =
    NUM_FIELDS.every((k) => v[k] != null)
    && !!mtg
    && !!resolvedOff
    && detOk
    && !!range
    && !!unit
    && !!month;

  const hasErr = errors.length + meetingErrors.length > 0;

  return {
    values: v,
    mtg,
    off: resolvedOff,
    mDate: resolvedMDate,
    mCount: resolvedMCount,
    oName: resolvedOName,
    oDesig: resolvedODesig,
    errors,
    warnings,
    meetingErrors,
    meetingWarnings,
    bad,
    dateBad,
    countBad,
    ok: filled && !hasErr,
    filled,
    hasErr,
  };
}
