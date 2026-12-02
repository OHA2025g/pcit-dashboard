/** Per-user form draft persistence (autosave, not submitted). */

export function draftStorageKey(formId, userId) {
  return `pcit-form-draft:${formId}:${userId || "anon"}`;
}

export function userRecordsKey(baseKey, userId) {
  return `${baseKey}::${userId || "anon"}`;
}

function readRawDraft(formId, userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(draftStorageKey(formId, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function draftKey(unit, month) {
  if (!unit || !month) return null;
  return `${unit}|${month}`;
}

/** Normalize legacy flat drafts into { current, byMonth }. */
function normalizeDraftStore(parsed) {
  if (!parsed) return { current: null, byMonth: {} };
  if (parsed.current || parsed.byMonth) {
    return {
      current: parsed.current && typeof parsed.current === "object" ? parsed.current : null,
      byMonth: parsed.byMonth && typeof parsed.byMonth === "object" ? { ...parsed.byMonth } : {},
    };
  }
  const current = parsed;
  const byMonth = {};
  const k = draftKey(current.unit, current.month);
  const ts = current.autoSavedAt || current.savedAt;
  if (k && ts) byMonth[k] = ts;
  return { current, byMonth };
}

export function loadDraft(formId, userId) {
  const { current } = normalizeDraftStore(readRawDraft(formId, userId));
  return current;
}

/** Map of `unit|month` → last autosave epoch ms (includes non-current months). */
export function loadDraftTimes(formId, userId) {
  return normalizeDraftStore(readRawDraft(formId, userId)).byMonth;
}

export function saveDraft(formId, userId, payload) {
  if (!userId) return null;
  try {
    const now = Date.now();
    const store = normalizeDraftStore(readRawDraft(formId, userId));
    const current = { ...payload, savedAt: now, autoSavedAt: now };
    const k = draftKey(payload.unit, payload.month);
    const byMonth = { ...store.byMonth };
    if (k) byMonth[k] = now;
    localStorage.setItem(
      draftStorageKey(formId, userId),
      JSON.stringify({ current, byMonth }),
    );
    return { autoSavedAt: now, byMonth };
  } catch {
    return null;
  }
}

export function clearDraft(formId, userId, unit, month) {
  if (!userId) return {};
  try {
    const key = draftStorageKey(formId, userId);
    const monthKey = draftKey(unit, month);
    if (!monthKey) {
      localStorage.removeItem(key);
      return {};
    }
    const store = normalizeDraftStore(readRawDraft(formId, userId));
    const byMonth = { ...store.byMonth };
    delete byMonth[monthKey];
    const currentKey = draftKey(store.current?.unit, store.current?.month);
    const current = currentKey === monthKey ? null : store.current;
    if (!current && Object.keys(byMonth).length === 0) {
      localStorage.removeItem(key);
      return {};
    }
    localStorage.setItem(key, JSON.stringify({ current, byMonth }));
    return byMonth;
  } catch {
    return {};
  }
}

/**
 * Build submit lifecycle timestamps.
 * - autoSavedAt: last draft autosave (or previous record)
 * - submittedAt: first submit time (preserved on edit)
 * - modifiedAt: this save
 */
export function buildSubmitTimestamps(prevRecord, draftAutoSavedAt) {
  const now = Date.now();
  const prevSubmitted = prevRecord?.submittedAt ?? prevRecord?.at ?? null;
  return {
    autoSavedAt: draftAutoSavedAt ?? prevRecord?.autoSavedAt ?? null,
    submittedAt: prevSubmitted || now,
    modifiedAt: now,
    at: now,
  };
}

/**
 * Load submitted records for a user. Migrates legacy unscoped storage once.
 */
export function loadUserRecords(baseKey, userId) {
  if (!userId) return {};
  const key = userRecordsKey(baseKey, userId);
  try {
    const scoped = localStorage.getItem(key);
    if (scoped) return JSON.parse(scoped) || {};
    const legacy = localStorage.getItem(baseKey);
    if (legacy) {
      const parsed = JSON.parse(legacy) || {};
      localStorage.setItem(key, JSON.stringify(parsed));
      return parsed;
    }
    return {};
  } catch {
    return {};
  }
}

export function saveUserRecords(baseKey, userId, recs) {
  if (!userId) return;
  try {
    localStorage.setItem(userRecordsKey(baseKey, userId), JSON.stringify(recs));
  } catch {
    /* ignore quota */
  }
}
