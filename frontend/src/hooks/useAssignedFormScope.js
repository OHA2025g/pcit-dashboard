import { useEffect, useState } from "react";

/**
 * Unit editors (nodal officers) are locked to their org_range / org_unit.
 * Returns effective range/unit immediately from `me` (no wait for useEffect),
 * so dropdowns never flash empty after login.
 */
export function useAssignedFormScope(me) {
  const assignedRange = (me?.org_range || "").trim();
  const assignedUnit = (me?.org_unit || "").trim();
  const scopeLocked = me?.role === "unit_editor" && !!assignedRange && !!assignedUnit;

  const [range, setRangeState] = useState("");
  const [unit, setUnitState] = useState("");

  // Keep local state in sync when the account assignment arrives or changes.
  useEffect(() => {
    if (!scopeLocked) return;
    setRangeState(assignedRange);
    setUnitState(assignedUnit);
  }, [scopeLocked, assignedRange, assignedUnit]);

  const setRange = (v) => {
    if (scopeLocked) return;
    setRangeState(v);
  };

  const setUnit = (v) => {
    if (scopeLocked) return;
    setUnitState(v);
  };

  return {
    scopeLocked,
    assignedRange,
    assignedUnit,
    // Prefer assignment immediately so Select has a value on first paint with `me`.
    range: scopeLocked ? assignedRange : range,
    unit: scopeLocked ? assignedUnit : unit,
    setRange,
    setUnit,
  };
}
