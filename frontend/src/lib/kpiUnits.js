/** Prefer selection-included dashboard rows (falls back to all when flag missing). */
export function includedRows(rows) {
  const list = rows || [];
  if (!list.some((r) => Object.prototype.hasOwnProperty.call(r || {}, "included"))) {
    return list;
  }
  return list.filter((r) => r?.included !== false);
}

/** Sorted unique unit names from dashboard rows matching an optional predicate. */
export function unitNamesFromRows(rows, predicate) {
  const names = [];
  const seen = new Set();
  for (const r of includedRows(rows)) {
    const unit = r?.unit;
    if (!unit || seen.has(unit)) continue;
    if (predicate && !predicate(r)) continue;
    seen.add(unit);
    names.push(unit);
  }
  names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return names;
}

/** Units whose overall score is strictly above the Maharashtra average (Unit Improved). */
export function unitsAboveOverallScore(rows, mhScore) {
  if (mhScore == null || Number.isNaN(Number(mhScore))) return [];
  const mh = Number(mhScore);
  return unitNamesFromRows(
    rows,
    (r) => r.overall_score != null && !Number.isNaN(Number(r.overall_score)) && Number(r.overall_score) > mh,
  );
}
