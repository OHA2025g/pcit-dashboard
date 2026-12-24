/** Server-backed form submission sync for Overview non-submission compliance. */

import { loadUserRecords } from "@/lib/formDraft";

export const EXPECTED_FORMS = [
  { id: "conviction", label: "Conviction" },
  { id: "chargesheet", label: "60-90 Days Charge Sheet" },
  { id: "cybercrime", label: "Cyber Crime" },
  { id: "antinarcotics", label: "Anti-Narcotics" },
  { id: "training", label: "Training & Firing" },
  { id: "deradicalization", label: "Deradicalization - ATS" },
];

export const EXPECTED_FORM_COUNT = EXPECTED_FORMS.length;

const LOCAL_FORM_STORES = [
  { formId: "conviction", storageKey: "pcit-conviction-form-v2" },
  { formId: "chargesheet", storageKey: "pcit-chargesheet-form-v2" },
  { formId: "cybercrime", storageKey: "pcit-cybercrime-form-v2" },
  { formId: "antinarcotics", storageKey: "pcit-antinarcotics-form-v2" },
  { formId: "training", storageKey: "pcit-training-firing-form-v1" },
  { formId: "deradicalization", storageKey: "pcit-deradicalization-ats-form-v2" },
  { formId: "meeting_training_feedback", storageKey: "pcit-meeting-training-feedback-v1" },
];

function recordHasPayload(rec) {
  if (!rec || typeof rec !== "object") return false;
  if (rec.has_payload) return true;
  return Object.keys(rec).some((k) => !["unit", "month", "range", "has_payload", "server_submitted_at"].includes(k));
}

/**
 * Upsert a unit/month form submission on the server, including the filled payload.
 */
export async function syncFormSubmission(api, { formId, unit, range, month, payload }) {
  if (!api || !formId || !unit || !range || !month) return false;
  try {
    await api("post", "/forms/submissions", {
      data: { form_id: formId, unit, range, month, payload: payload || undefined },
    });
    return true;
  } catch {
    return false;
  }
}

/** Admin delete of a server submission for unit/month/form. */
export async function deleteFormSubmission(api, { formId, unit, month }) {
  if (!api || !formId || !unit || !month) return false;
  try {
    await api("delete", "/forms/submissions", {
      params: { form_id: formId, unit, month },
    });
    return true;
  } catch {
    return false;
  }
}

/** Load every scoped submission for a form, used to list units that have filled it. */
export async function fetchFormSubmissions(api, { formId, month } = {}) {
  if (!api || !formId) return {};
  const params = { form_id: formId };
  if (month) params.month = month;
  const data = await api("get", "/forms/submissions", { params });
  return data?.records || {};
}

/** Load server records for one unit, migrating this officer's browser-only entries once. */
export async function fetchUnitFormRecords(api, {
  formId,
  unit,
  range,
  userId,
  loadRecords,
  saveRecords,
  canMigrate = false,
}) {
  const data = await api("get", "/forms/submissions", { params: { form_id: formId, unit } });
  const merged = { ...(data?.records || {}) };
  const local = (userId && loadRecords) ? (loadRecords(userId) || {}) : {};
  if (canMigrate) {
    for (const rec of Object.values(local)) {
      if (!rec || rec.unit !== unit || !rec.month) continue;
      const key = `${unit}|${rec.month}`;
      if (recordHasPayload(merged[key])) continue;
      merged[key] = rec;
      await syncFormSubmission(api, {
        formId,
        unit,
        range: rec.range || range,
        month: rec.month,
        payload: rec,
      });
    }
  }
  if (userId && saveRecords) {
    saveRecords({ ...local, ...merged }, userId);
  }
  return merged;
}

/** Push browser-only submitted months for this user onto the server (unit editors). */
export async function migrateLocalFormRecords(api, userId) {
  if (!api || !userId) return;
  for (const form of LOCAL_FORM_STORES) {
    const recs = loadUserRecords(form.storageKey, userId);
    const byUnit = {};
    Object.values(recs || {}).forEach((rec) => {
      if (!rec?.unit || !rec?.month || !rec?.range) return;
      if (!byUnit[rec.unit]) byUnit[rec.unit] = [];
      byUnit[rec.unit].push(rec);
    });
    for (const [unit, unitRecs] of Object.entries(byUnit)) {
      let server = {};
      try {
        const data = await api("get", "/forms/submissions", { params: { form_id: form.formId, unit } });
        server = data?.records || {};
      } catch {
        continue;
      }
      for (const rec of unitRecs) {
        const key = `${rec.unit}|${rec.month}`;
        if (recordHasPayload(server[key])) continue;
        await syncFormSubmission(api, {
          formId: form.formId,
          unit: rec.unit,
          range: rec.range,
          month: rec.month,
          payload: rec,
        });
      }
    }
  }
}
