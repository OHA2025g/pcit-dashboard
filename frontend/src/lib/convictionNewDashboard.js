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

/** Mean of unit overall scores, with range rates recomputed from summed counts. Used by Conviction, Charge Sheet, 112, HSP, Cyber Crime, and Training range charts. */
export function aggregateByRangeLegacy(rows) {
  const map = {};
  for (const r of rows || []) {
    const key = r.range || "—";
    if (!map[key]) {
      map[key] = {
        range: key,
        unit_count: 0,
        base_den: 0,
        base_num: 0,
        latest_den: 0,
        latest_num: 0,
        base_beyond: 0,
        latest_beyond: 0,
        base_fraud_amt: 0,
        latest_fraud_amt: 0,
        base_freeze_amt: 0,
        latest_freeze_amt: 0,
        base_recover_amt: 0,
        latest_recover_amt: 0,
        scores: [],
        trainingScores: [],
        firingScores: [],
        scoreDeltas: [],
        baseSecs: [],
        latestSecs: [],
      };
    }
    const b = map[key];
    b.unit_count += 1;
    b.base_den += r.base_den || 0;
    b.base_num += r.base_num || 0;
    b.latest_den += r.latest_den || 0;
    b.latest_num += r.latest_num || 0;
    b.base_beyond += Number(r.base_beyond) || 0;
    b.latest_beyond += Number(r.latest_beyond) || 0;
    b.base_fraud_amt += Number(r.base_fraud_amt) || 0;
    b.latest_fraud_amt += Number(r.latest_fraud_amt) || 0;
    b.base_freeze_amt += Number(r.base_freeze_amt) || 0;
    b.latest_freeze_amt += Number(r.latest_freeze_amt) || 0;
    b.base_recover_amt += Number(r.base_recover_amt) || 0;
    b.latest_recover_amt += Number(r.latest_recover_amt) || 0;
    if (r.overall_score != null) b.scores.push(r.overall_score);
    if (r.training_score != null && Number.isFinite(Number(r.training_score))) {
      b.trainingScores.push(Number(r.training_score));
    }
    if (r.firing_score != null && Number.isFinite(Number(r.firing_score))) {
      b.firingScores.push(Number(r.firing_score));
    }
    if (r.score_delta != null && Number.isFinite(Number(r.score_delta))) {
      b.scoreDeltas.push(Number(r.score_delta));
    }
    if (r.base_total_sec != null && Number.isFinite(Number(r.base_total_sec))) {
      b.baseSecs.push(Number(r.base_total_sec));
    }
    if (r.latest_total_sec != null && Number.isFinite(Number(r.latest_total_sec))) {
      b.latestSecs.push(Number(r.latest_total_sec));
    }
  }
  return Object.values(map).map((b) => {
    const avgBase = b.baseSecs.length
      ? b.baseSecs.reduce((a, x) => a + x, 0) / b.baseSecs.length
      : null;
    const avgLatest = b.latestSecs.length
      ? b.latestSecs.reduce((a, x) => a + x, 0) / b.latestSecs.length
      : null;
    const accident_reduction_pct = reductionPct(b.base_den, b.latest_den);
    const killed_reduction_pct = reductionPct(b.base_num, b.latest_num);
    return {
      range: b.range,
      unit_count: b.unit_count,
      base_den: b.base_den,
      base_num: b.base_num,
      latest_den: b.latest_den,
      latest_num: b.latest_num,
      base_accidents: b.base_den,
      latest_accidents: b.latest_den,
      base_killed: b.base_num,
      latest_killed: b.latest_num,
      base_rate: rate(b.base_num, b.base_den),
      latest_rate: rate(b.latest_num, b.latest_den),
      improvement:
        rate(b.latest_num, b.latest_den) != null && rate(b.base_num, b.base_den) != null
          ? rate(b.latest_num, b.latest_den) - rate(b.base_num, b.base_den)
          : null,
      overall_score: b.scores.length ? b.scores.reduce((a, x) => a + x, 0) / b.scores.length : null,
      training_score: b.trainingScores.length
        ? b.trainingScores.reduce((a, x) => a + x, 0) / b.trainingScores.length
        : null,
      firing_score: b.firingScores.length
        ? b.firingScores.reduce((a, x) => a + x, 0) / b.firingScores.length
        : null,
      score_delta: b.scoreDeltas.length
        ? b.scoreDeltas.reduce((a, x) => a + x, 0) / b.scoreDeltas.length
        : null,
      base_total_sec: avgBase,
      latest_total_sec: avgLatest,
      time_improvement_pct:
        avgBase != null && avgLatest != null && avgBase
          ? ((avgBase - avgLatest) / avgBase) * 100
          : null,
      accident_reduction_pct,
      killed_reduction_pct,
      accident_fatality_reduction_pct: accidentFatalityReductionPct(
        accident_reduction_pct,
        killed_reduction_pct,
      ),
      base_beyond_rate: rate(b.base_beyond, b.base_den),
      latest_beyond_rate: rate(b.latest_beyond, b.latest_den),
      base_freeze_pct: rate(b.base_freeze_amt, b.base_fraud_amt),
      latest_freeze_pct: rate(b.latest_freeze_amt, b.latest_fraud_amt),
      base_recovery_pct: rate(b.base_recover_amt, b.base_fraud_amt),
      latest_recovery_pct: rate(b.latest_recover_amt, b.latest_fraud_amt),
      latest_fraud_amt: b.latest_fraud_amt,
      latest_freeze_amt: b.latest_freeze_amt,
      latest_recover_amt: b.latest_recover_amt,
    };
  });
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
