/** First period strictly after `base` in chronological order (array order). */
export function firstPeriodAfter(periods, base) {
  const list = periods || [];
  const idx = list.indexOf(base);
  if (idx < 0) return list[0] || null;
  return list[idx + 1] || null;
}

/** Base period and every earlier period — invalid for Latest. */
export function periodsAtOrBefore(periods, base) {
  const list = periods || [];
  const idx = list.indexOf(base);
  if (idx < 0) return base ? [base] : [];
  return list.slice(0, idx + 1);
}

/** Keep Latest strictly after Base; otherwise bump to the next valid period. */
export function clampLatestToBase(periods, base, latest) {
  const list = periods || [];
  const baseIdx = list.indexOf(base);
  const latestIdx = list.indexOf(latest);
  if (baseIdx < 0) return latest;
  if (latestIdx > baseIdx) return latest;
  return firstPeriodAfter(list, base) || latest;
}

/** Compact axis label: "Feb 2024" → "Feb 24". */
export function shortPeriod(p) {
  if (!p) return "";
  return String(p).replace(/20(\d{2})/, "$1");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Inclusive month-index span (year * 12 + month) for a live period label. */
export function periodSpan(label) {
  if (!label) return null;
  const text = String(label).trim();
  const ytd = text.match(/^YTD\s+([A-Za-z]{3})\s+(20\d{2})$/);
  if (ytd) {
    const m = MONTHS.indexOf(ytd[1]);
    const y = Number(ytd[2]);
    if (m < 0) return null;
    return { start: y * 12, end: y * 12 + m };
  }
  const range = text.match(/^([A-Za-z]{3})[–-]([A-Za-z]{3})\s+(20\d{2})$/);
  if (range) {
    const a = MONTHS.indexOf(range[1]);
    const b = MONTHS.indexOf(range[2]);
    const y = Number(range[3]);
    if (a < 0 || b < 0) return null;
    return { start: y * 12 + a, end: y * 12 + b };
  }
  const mon = text.match(/^([A-Za-z]{3})\s+(20\d{2})$/);
  if (mon) {
    const m = MONTHS.indexOf(mon[1]);
    const y = Number(mon[2]);
    if (m < 0) return null;
    return { start: y * 12 + m, end: y * 12 + m };
  }
  const year = text.match(/^(20\d{2})$/);
  if (year) {
    const y = Number(year[1]);
    return { start: y * 12, end: y * 12 + 11 };
  }
  return null;
}

export function spansOverlap(a, b) {
  return Boolean(a && b && a.start <= b.end && b.start <= a.end);
}

/** First/last axis labels that overlap a filter period (for ReferenceArea). */
export function shadeBounds(trendPeriods, filterLabel, { shorten = true } = {}) {
  const target = periodSpan(filterLabel);
  if (!target) return null;
  const hits = (trendPeriods || []).filter((p) => spansOverlap(periodSpan(p), target));
  if (!hits.length) return null;
  const label = shorten ? shortPeriod : (p) => p;
  return { x1: label(hits[0]), x2: label(hits[hits.length - 1]) };
}
