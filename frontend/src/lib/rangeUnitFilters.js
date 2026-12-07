/** Shared Range / Unit multi-select helpers for Overview filter panels. */

function asList(v) {
  if (Array.isArray(v)) return v.filter(Boolean);
  if (v && v !== "All") return [v];
  return [];
}

function normRangeKey(name) {
  return String(name || "")
    .trim()
    .replace(/\.+$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Map a clicked/dashboard range label onto a meta.ranges canonical name when possible. */
export function resolveCanonicalRange(rangeName, meta) {
  const raw = String(rangeName || "").trim();
  if (!raw) return raw;
  const ranges = meta?.ranges || [];
  if (ranges.includes(raw)) return raw;
  const key = normRangeKey(raw);
  const hit = ranges.find((r) => normRangeKey(r) === key);
  return hit || raw;
}

export function rangesMatch(a, b) {
  return normRangeKey(a) === normRangeKey(b);
}

export function toggleRangeFilter(prev, rangeName, meta) {
  if (!prev) return prev;
  const canonical = resolveCanonicalRange(rangeName, meta);
  const cur = asList(prev.range).map((r) => resolveCanonicalRange(r, meta));
  const next = cur.some((r) => rangesMatch(r, canonical))
    ? cur.filter((r) => !rangesMatch(r, canonical))
    : [...cur, canonical];
  const unitRanges = meta?.unit_ranges || {};
  const curUnits = asList(prev.unit);
  const unit = next.length
    ? curUnits.filter((u) => next.some((r) => rangesMatch(r, unitRanges[u])))
    : curUnits;
  return { ...prev, range: next, unit };
}

export function toggleUnitFilter(prev, unitName, meta) {
  if (!prev) return prev;
  const cur = asList(prev.unit);
  const next = cur.includes(unitName) ? cur.filter((u) => u !== unitName) : [...cur, unitName];
  const unitRanges = meta?.unit_ranges || {};
  const curRanges = asList(prev.range).map((r) => resolveCanonicalRange(r, meta));
  const parent = resolveCanonicalRange(unitRanges[unitName], meta);
  const range = (next.length && parent && curRanges.length)
    ? (curRanges.some((r) => rangesMatch(r, parent)) ? curRanges : [...curRanges, parent])
    : curRanges;
  return { ...prev, unit: next, range };
}

export function selectedRangeList(f) {
  return asList(f?.range);
}

export function isRangeSelected(selectedRanges, rangeName) {
  const selected = Array.isArray(selectedRanges) ? selectedRanges : [];
  return selected.some((r) => rangesMatch(r, rangeName));
}
