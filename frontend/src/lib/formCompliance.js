/** Server-backed form submission sync for Overview non-submission compliance. */

export const EXPECTED_FORMS = [
  { id: "conviction", label: "Conviction" },
  { id: "chargesheet", label: "60-90 Days Charge Sheet" },
  { id: "cybercrime", label: "Cyber Crime" },
  { id: "antinarcotics", label: "Anti-Narcotics" },
  { id: "training", label: "Training & Firing" },
  { id: "deradicalization", label: "Deradicalization - ATS" },
];

export const EXPECTED_FORM_COUNT = EXPECTED_FORMS.length;

/**
 * Upsert a unit/month form submission on the server.
 * Does not throw — callers should keep localStorage save as source of truth.
 */
export async function syncFormSubmission(api, { formId, unit, range, month }) {
  if (!api || !formId || !unit || !range || !month) return false;
  try {
    await api("post", "/forms/submissions", {
      data: { form_id: formId, unit, range, month },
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
