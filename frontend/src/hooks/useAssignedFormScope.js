import { useEffect } from "react";

/**
 * Unit editors (nodal officers) are locked to their org_range / org_unit.
 * Applies the assignment into the form's range/unit state and signals the UI to disable pickers.
 */
export function useAssignedFormScope(me, { setRange, setUnit } = {}) {
  const assignedRange = (me?.org_range || "").trim();
  const assignedUnit = (me?.org_unit || "").trim();
  const scopeLocked = me?.role === "unit_editor" && !!assignedRange && !!assignedUnit;

  useEffect(() => {
    if (!scopeLocked || !setRange || !setUnit) return;
    setRange(assignedRange);
    setUnit(assignedUnit);
  }, [scopeLocked, assignedRange, assignedUnit, setRange, setUnit]);

  return { scopeLocked, assignedRange, assignedUnit };
}
