import { useEffect } from "react";

/**
 * Auto-advance when the frontier stage becomes complete.
 * Only advances when `stage === maxUnlocked` so revisiting earlier stages stays put.
 */
export function useAutoAdvanceStage({
  stage,
  maxUnlocked,
  lastStage,
  complete,
  locked = false,
  setStage,
  setMaxUnlocked,
}) {
  useEffect(() => {
    if (locked) return;
    if (!complete) return;
    if (stage >= lastStage) return;
    if (stage !== maxUnlocked) return;
    const next = stage + 1;
    setMaxUnlocked((m) => Math.max(m, next));
    setStage(next);
  }, [complete, stage, maxUnlocked, lastStage, locked, setStage, setMaxUnlocked]);
}
