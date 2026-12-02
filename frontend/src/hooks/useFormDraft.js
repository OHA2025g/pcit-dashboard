import { useEffect, useRef, useState } from "react";
import { clearDraft, loadDraft, loadDraftTimes, saveDraft } from "@/lib/formDraft";

/**
 * Autosave an in-progress (unsubmitted) form draft per user, and restore it on login.
 *
 * @param {object} opts
 * @param {string} opts.formId
 * @param {string|null|undefined} opts.userId
 * @param {object} opts.snapshot — serializable draft state
 * @param {boolean} opts.enabled — typically !locked && !!userId
 * @param {(draft: object) => void} opts.onRestore
 * @param {(snap: object) => boolean} opts.isEmpty — true when nothing worth saving
 */
export function useFormDraft({
  formId,
  userId,
  snapshot,
  enabled,
  onRestore,
  isEmpty,
}) {
  const restoredForUser = useRef(null);
  const skipNextSave = useRef(false);
  const onRestoreRef = useRef(onRestore);
  const isEmptyRef = useRef(isEmpty);
  onRestoreRef.current = onRestore;
  isEmptyRef.current = isEmpty;

  const [draftTimes, setDraftTimes] = useState(() => loadDraftTimes(formId, userId));

  // Restore once per user session on this page.
  useEffect(() => {
    if (!userId) {
      setDraftTimes({});
      return;
    }
    setDraftTimes(loadDraftTimes(formId, userId));
    if (restoredForUser.current === userId) return;
    restoredForUser.current = userId;
    const draft = loadDraft(formId, userId);
    if (!draft || isEmptyRef.current(draft)) return;
    skipNextSave.current = true;
    onRestoreRef.current(draft);
    setDraftTimes(loadDraftTimes(formId, userId));
  }, [formId, userId]);

  // Debounced autosave while editing.
  useEffect(() => {
    if (!userId || !enabled) return undefined;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return undefined;
    }
    const handle = window.setTimeout(() => {
      if (isEmptyRef.current(snapshot)) {
        const byMonth = clearDraft(formId, userId, snapshot.unit, snapshot.month);
        setDraftTimes(byMonth || {});
      } else {
        const result = saveDraft(formId, userId, snapshot);
        if (result?.byMonth) setDraftTimes(result.byMonth);
      }
    }, 450);
    return () => window.clearTimeout(handle);
  }, [formId, userId, enabled, snapshot]);

  return {
    clearUserDraft: (unit, month) => {
      const byMonth = clearDraft(formId, userId, unit, month);
      setDraftTimes(byMonth || {});
    },
    draftTimes,
  };
}
