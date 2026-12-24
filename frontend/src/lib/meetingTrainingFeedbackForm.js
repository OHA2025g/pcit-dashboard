/** Helpers for the Meeting Conducted feedback form. */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";

export const STORAGE_KEY = "pcit-meeting-training-feedback-v1";
export const FORM_ID = "meeting_training_feedback";
export const FORM_PATH = "/forms/meeting-training-feedback";

export const DEFAULT_MEETING_TYPE = "Hybrid (at DG office Mumbai & over zoom call)";

export const MEETING_TYPES = [
  DEFAULT_MEETING_TYPE,
  "NCORD / Anti-Narcotics",
  "ATS / Deradicalization",
  "Unit review",
  "Crime review",
  "Other",
];

export const EMPTY_FEEDBACK = {
  meetingConducted: "Yes",
  meetingDate: "2026-12-24",
  meetingType: DEFAULT_MEETING_TYPE,
  meetingTopic: "Training of forms filling for Disha Project",
  meetingChair: "KMPG Team",
  meetingVenue: "DG office, Colaba Mumbai",
  meetingAttendees: "",
  meetingRating: "",
  meetingWentWell: "",
  meetingSuggestions: "",
  meetingNotHeldReason: "",
};

export function loadRecords(userId) {
  return loadUserRecords(STORAGE_KEY, userId);
}

export function saveRecords(recs, userId) {
  saveUserRecords(STORAGE_KEY, userId, recs);
}

export function recordKey(unit, month) {
  return unit && month ? `${unit}|${month}` : "";
}

function parseCount(raw) {
  const s = String(raw ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function ratingOk(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 5;
}

export function validateFeedback(values, { range, unit, month }) {
  const errors = [];
  if (!range) errors.push("Select a range.");
  if (!unit) errors.push("Select a unit.");
  if (!month) errors.push("Select a month.");

  const meetingOn = values.meetingConducted === "Yes";

  if (!values.meetingConducted) errors.push("Say whether a meeting was conducted.");
  if (values.meetingConducted === "No" && !String(values.meetingNotHeldReason || "").trim()) {
    errors.push("Give a reason if the meeting was not conducted.");
  }
  if (meetingOn) {
    if (!values.meetingDate) errors.push("Enter the meeting date.");
    else if (month && !String(values.meetingDate).startsWith(month)) errors.push("Meeting date must fall in the selected month.");
    if (!values.meetingType) errors.push("Select the meeting type.");
    if (!String(values.meetingTopic || "").trim()) errors.push("Enter the meeting topic.");
    if (!String(values.meetingChair || "").trim()) errors.push("Enter the chair / presiding officer.");
    const attendees = parseCount(values.meetingAttendees);
    if (attendees == null || Number.isNaN(attendees) || attendees < 0) errors.push("Enter meeting attendees.");
    if (!ratingOk(values.meetingRating)) errors.push("Rate the meeting from 1 to 5.");
    if (!String(values.meetingWentWell || "").trim()) errors.push("Enter meeting feedback.");
  }

  return {
    ok: errors.length === 0,
    hasErr: errors.length > 0,
    errors,
    values: { ...values },
  };
}
