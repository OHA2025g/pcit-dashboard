/** Shared Range / Unit multi-select helpers for Overview filter panels. */

/** Workbook labels → portal display alias (keep in sync with backend RANGE_ALIASES). */
export const RANGE_DISPLAY_ALIASES = {
  "Thane Range": "Kokan Range",
  "Total Commrs.": "Commissionerates",
  "Total Commrs": "Commissionerates",
  "Police Commissionerates": "Commissionerates",
  "Railway Police Commissionerate & Units": "Railway Range",
};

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

/** Portal-facing range label (Commissionerates alias, etc.). */
export function displayRange(name) {
  const raw = String(name || "").trim();
  if (!raw) return raw;
  return RANGE_DISPLAY_ALIASES[raw] || raw;
}

/** Map a clicked/dashboard range label onto a meta.ranges canonical name when possible. */
export function resolveCanonicalRange(rangeName, meta) {
  const raw = String(rangeName || "").trim();
  if (!raw) return raw;
  const aliased = displayRange(raw);
  const ranges = meta?.ranges || [];
  if (ranges.includes(aliased)) return aliased;
  if (ranges.includes(raw)) return raw;
  const key = normRangeKey(aliased);
  const hit = ranges.find((r) => normRangeKey(displayRange(r)) === key || normRangeKey(r) === key);
  return hit || aliased;
}

export function rangesMatch(a, b) {
  return normRangeKey(displayRange(a)) === normRangeKey(displayRange(b));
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
  let range = curRanges;
  if (next.length && curRanges.length) {
    const parents = [...new Set(
      next.map((u) => resolveCanonicalRange(unitRanges[u], meta)).filter(Boolean),
    )];
    range = parents.length ? parents : curRanges;
  }
  return { ...prev, unit: next, range };
}

/** Filter labels in A–Z order, ignoring case. */
export function sortFilterLabels(labels) {
  return [...(labels || [])].sort((a, b) =>
    String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base" }),
  );
}

/** Unit filter labels in A–Z order, ignoring case. */
export function sortUnitNames(units) {
  return sortFilterLabels(units);
}

/** Range filter labels in A–Z order, ignoring case. */
export function sortRangeNames(ranges) {
  return sortFilterLabels(ranges);
}

export function selectedRangeList(f) {
  return asList(f?.range);
}

/**
 * Range comparison rows must stay the full range cohort.
 * A single unit selection also mirrors that unit's rank category, so both the
 * unit filter and that mirrored category would otherwise shrink the range
 * average down to the selected unit.
 */
export function rangeCohortParams(filterParams, units) {
  const selected = asList(units);
  return {
    ...filterParams,
    range: "All",
    unit: "All",
    category: selected.length === 1 ? "All" : (filterParams?.category || "All"),
  };
}

export function isRangeSelected(selectedRanges, rangeName) {
  const selected = Array.isArray(selectedRanges) ? selectedRanges : [];
  return selected.some((r) => rangesMatch(r, rangeName));
}
