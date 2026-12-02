/** Helpers for DISHA Deradicalization ATS monthly entry form. */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";

export const STORAGE_KEY = "pcit-deradicalization-ats-form-v2";
export const FORM_ID = "deradicalization";

export const NUM_FIELDS = ["gSdpo"];

export const EMPTY_NUMS = Object.fromEntries(NUM_FIELDS.map((k) => [k, ""]));

/** Points awarded per NATGRID portal use. */
export const NATGRID_POINTS = 5;

export const DESIGNATION_OPTIONS = ["IG", "DIG", "SP", "Addl. SP", "DSP", "SDPO"];

export function parseNum(raw) {
  const s = String(raw ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function fmtScore(score) {
  return score == null ? "—" : String(score);
}

export function fmtMeetingDate(iso) {
  if (!iso) return "—";
  const [y, mo, da] = String(iso).split("-");
  if (!y || !mo || !da) return iso;
  return `${da}-${mo}-${y}`;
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
 * Validate deradicalization ATS entry (same rules as DISHA Deradicalization ATS Form.html).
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

  const P = v.gSdpo;
  if (!bad.size && P === 0) {
    warnings.push("Portal not used this month. The score will be 0.");
  }

  const p = bad.size || P == null ? null : P * NATGRID_POINTS;

  const noMtg = mtg === "No";
  let resolvedMDate = "";
  let resolvedMCount = null;
  let dateBad = false;
  let countBad = false;

  if (mtg === "Yes") {
    resolvedMDate = String(mDate || "").trim();
    const cs = String(mCount ?? "").trim();
    resolvedMCount = cs === "" ? null : Number(cs);

    const t = new Date();
    const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    const monthStart = month && /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : "";

    // Allow through today's date (not capped at month-end); still not before the selected month.
    if (resolvedMDate && monthStart && resolvedMDate < monthStart) {
      dateBad = true;
      meetingErrors.push("Date of meeting cannot be before the selected month.");
    } else if (resolvedMDate && resolvedMDate > today) {
      dateBad = true;
      meetingErrors.push("Date of meeting cannot be after today.");
    }

    countBad = resolvedMCount != null && (!Number.isInteger(resolvedMCount) || resolvedMCount < 1);
    if (countBad) meetingErrors.push("No. of attendees must be a whole number, 1 or more.");
  }

  if (noMtg) {
    meetingWarnings.push("Monthly meeting not conducted. Please make sure this is correct.");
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
    p,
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
