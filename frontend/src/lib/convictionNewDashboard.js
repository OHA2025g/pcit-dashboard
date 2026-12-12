/** Helpers for Conviction → New Dashboard (HTML concept → live APIs). */

import { aggregateAndScoreRanges } from "@/lib/rangeScore";

export const GRAIN_FROM_PTYPE = {
  month: "monthly",
  quarter: "quarterly",
  half: "half_yearly",
  ytd: "ytd",
  year: "yearly",
};

export const PTYPE_FROM_GRAIN = {
  monthly: "month",
  quarterly: "quarter",
  half_yearly: "half",
  ytd: "ytd",
  yearly: "year",
};

export const PTYPE_OPTIONS = [
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "half", label: "Half-year" },
  { value: "ytd", label: "Year to date" },
  { value: "year", label: "Calendar year" },
];

export function filterParam(v) {
  if (Array.isArray(v)) return v.length ? v.join(",") : "All";
  return v && v !== "All" ? v : "All";
}

export {
  shortPeriod,
  periodSpan,
  spansOverlap,
  shadeBounds,
} from "@/lib/periodFilters";

export function shiftPeriodYear(label, deltaYears = -1) {
  if (!label) return null;
  const m = String(label).match(/(20\d{2})/);
  if (!m) return null;
  const y = Number(m[1]) + deltaYears;
  if (y < 2000 || y > 2100) return null;
  return String(label).replace(m[1], String(y));
}

export function precedingPeriod(periods, latest) {
  const list = periods || [];
  const i = list.indexOf(latest);
  if (i <= 0) return null;
  return list[i - 1];
}

export function resolveBasePeriod({ baseMode, latest, periods, customBase }) {
  const list = periods || [];
  if (!latest || !list.length) return { base: null, missing: true };
  if (baseMode === "custom") {
    const b = customBase && list.includes(customBase) ? customBase : null;
    return { base: b, missing: !b };
  }
  if (baseMode === "yoy") {
    const candidate = shiftPeriodYear(latest, -1);
    if (candidate && list.includes(candidate)) return { base: candidate, missing: false };
    return { base: null, missing: true };
  }
  const prev = precedingPeriod(list, latest);
  return { base: prev, missing: !prev };
}

export function buildPresets(meta) {
  const grains = meta?.period_grains || {};
  const monthly = grains.monthly?.periods || meta?.periods || [];
  const quarterly = grains.quarterly?.periods || [];
  const ytd = grains.ytd?.periods || [];
  const yearly = grains.yearly?.periods || [];
  const out = [];
  if (monthly.length) {
    const last = monthly[monthly.length - 1];
    out.push({ label: `Current month (${shortPeriod(last)})`, ptype: "month", latest: last });
  }
  if (quarterly.length) {
    const last = quarterly[quarterly.length - 1];
    out.push({ label: `Current quarter (${last})`, ptype: "quarter", latest: last });
  }
  if (quarterly.length >= 2) {
    const prev = quarterly[quarterly.length - 2];
    out.push({ label: `Last full quarter (${prev})`, ptype: "quarter", latest: prev });
  }
  const ytdByYear = {};
  for (const p of ytd) {
    const ym = String(p).match(/(20\d{2})/);
    if (ym) ytdByYear[ym[1]] = p;
  }
  for (const y of Object.keys(ytdByYear).sort().slice(-2).reverse()) {
    out.push({ label: `YTD ${y}`, ptype: "ytd", latest: ytdByYear[y] });
  }
  for (const p of yearly.slice(-2).reverse()) {
    out.push({ label: `Entire ${p}`, ptype: "year", latest: p });
  }
  return out;
}

export function rate(num, den) {
  if (den == null || den === 0) return null;
  return (100 * (num || 0)) / den;
}

/** % reduction vs base (positive = fewer events). Matches HSP score_hsp formula. */
export function reductionPct(base, latest) {
  if (base == null || base === 0 || latest == null) return null;
  return (100.0 * (base - latest)) / base;
}

/**
 * Weighted blend of accident + fatality reduction % (HSP policy defaults: 0.2 / 0.7).
 * Positive = net reduction vs base period.
 */
export function accidentFatalityReductionPct(
  accidentReductionPct,
  killedReductionPct,
  accidentWeight = 0.2,
  killedWeight = 0.7,
) {
  const parts = [];
  const weights = [];
  if (accidentReductionPct != null && Number.isFinite(Number(accidentReductionPct))) {
    parts.push(Number(accidentReductionPct));
    weights.push(accidentWeight);
  }
  if (killedReductionPct != null && Number.isFinite(Number(killedReductionPct))) {
    parts.push(Number(killedReductionPct));
    weights.push(killedWeight);
  }
  if (!parts.length) return null;
  const wSum = weights.reduce((a, w) => a + w, 0);
  if (!wSum) return null;
  return parts.reduce((sum, v, i) => sum + v * weights[i], 0) / wSum;
}

export function rowAccidentReduction(row) {
  if (!row) return null;
  if (row.accident_reduction_pct != null && Number.isFinite(Number(row.accident_reduction_pct))) {
    return Number(row.accident_reduction_pct);
  }
  return reductionPct(row.base_accidents ?? row.base_den, row.latest_accidents ?? row.latest_den);
}

export function rowFatalityReduction(row) {
  if (!row) return null;
  if (row.killed_reduction_pct != null && Number.isFinite(Number(row.killed_reduction_pct))) {
    return Number(row.killed_reduction_pct);
  }
  return reductionPct(row.base_killed ?? row.base_num, row.latest_killed ?? row.latest_num);
}

export function rowAccidentFatalityReduction(row) {
  if (!row) return null;
  if (row.accident_fatality_reduction_pct != null
    && Number.isFinite(Number(row.accident_fatality_reduction_pct))) {
    return Number(row.accident_fatality_reduction_pct);
  }
  return accidentFatalityReductionPct(rowAccidentReduction(row), rowFatalityReduction(row));
}

export function aggregateByRange(rows, opts = {}) {
  return aggregateAndScoreRanges(rows, {
    ...opts,
    rangeKey: opts.rangeKey || ((r) => r.range || "—"),
  });
}

export function pp(v) {
  if (v == null || Number.isNaN(Number(v))) return "—";
  const n = Number(v);
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(2)} pp`;
}
