/**
 * Range-level scoring: sum raw unit counts, then apply the same scoring
 * rules used for units (performance, improvement, marks, overall, rank, category).
 */

import { DEFAULT_RANK_BANDS, DEFAULT_RANK_DEFAULT, TRAINING_RANK_BANDS, rankBandsForMapDomain } from "@/lib/format";

const DEFAULT_POLICY = {
  conviction: {
    perf_weight: 0.7,
    bands: [
      { op: "<=", value: 0, marks: 0 },
      { op: "<=", value: 1, marks: 2 },
      { op: "<=", value: 3, marks: 4 },
      { op: "<=", value: 5, marks: 6 },
      { op: "<=", value: 8, marks: 8 },
    ],
    default_marks: 10,
  },
  timeliness: {
    perf_weight: 0.7,
    bands: [
      { op: "<", value: 0.5, marks: 0 },
      { op: "<=", value: 1, marks: 2 },
      { op: "<=", value: 1.5, marks: 4 },
      { op: "<=", value: 2, marks: 5 },
      { op: "<", value: 3, marks: 6 },
      { op: "<=", value: 5, marks: 7 },
      { op: "<=", value: 7, marks: 8 },
      { op: "<", value: 9, marks: 9 },
    ],
    default_marks: 10,
  },
  emergency112: {
    perf_weight: 0.7,
    time_weight: 0.7,
    pct_weight: 0.3,
    bands: [
      { op: "<=", value: 0, marks: 0 },
      { op: "<", value: 1, marks: 2 },
      { op: "<", value: 2, marks: 4 },
      { op: "<", value: 3, marks: 5 },
      { op: "<", value: 4, marks: 6 },
      { op: "<", value: 6, marks: 7 },
      { op: "<", value: 8, marks: 8 },
      { op: "<", value: 10, marks: 9 },
    ],
    default_marks: 10,
    rank_bands: DEFAULT_RANK_BANDS,
    rank_default: DEFAULT_RANK_DEFAULT,
  },
  hsp: {
    perf_weight: 0.7,
    accident_perf_weight: 0.3,
    killed_perf_weight: 0.7,
    accident_imp_weight: 0.2,
    killed_imp_weight: 0.7,
    rank_bands: DEFAULT_RANK_BANDS,
    rank_default: DEFAULT_RANK_DEFAULT,
  },
  cybercrime: {
    perf_weight: 0.7,
    detection_weight: 0.4,
    freeze_weight: 0.4,
    recovery_weight: 0.2,
    min_cases: 10,
  },
  training: {
    ranking_bands: [
      { min_pct: 25, marks: 10 },
      { min_pct: 20, marks: 8 },
      { min_pct: 15, marks: 6 },
      { min_pct: 10, marks: 4 },
      { min_pct: 5, marks: 2 },
    ],
    default_marks: 0,
    rank_bands: TRAINING_RANK_BANDS,
    rank_default: DEFAULT_RANK_DEFAULT,
  },
  antf: {
    meeting_mark: 3,
    upload_mark: 2,
    rank_bands: TRAINING_RANK_BANDS,
    rank_default: DEFAULT_RANK_DEFAULT,
  },
};

const TIME_112_BANDS = [
  [8 * 60, 100], [9 * 60, 90], [10 * 60, 80], [11 * 60, 70], [12 * 60, 60],
  [13 * 60, 50], [14 * 60, 40], [15 * 60, 30], [16 * 60, 20], [17 * 60, 10],
];
const PCT_112_THRESHOLDS = [10, 20, 30, 40, 50, 60, 70, 80, 90];
const PCT_112_MARKS = [20, 30, 40, 50, 60, 70, 80, 90, 100];
const CYBER_CATEGORIES = [
  "Top Performer", "Good Performer", "Moderate Performer", "Needs Improvement", "Low Performer",
];

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function rate(n, d) {
  const den = Number(d);
  const nom = Number(n);
  if (!den) return null;
  return (100 * nom) / den;
}

function domainPolicy(policy, domain) {
  return { ...DEFAULT_POLICY[domain], ...(policy?.[domain] || {}) };
}

export function improvementMarks(value, dp) {
  if (value == null || !Number.isFinite(Number(value))) return 0;
  const v = Number(value);
  for (const b of dp?.bands || []) {
    if ((b.op === "<" && v < b.value) || (b.op === "<=" && v <= b.value)) return b.marks;
  }
  return dp?.default_marks ?? 10;
}

function rankCategory(rank, bands, fallback = DEFAULT_RANK_DEFAULT) {
  if (rank == null) return "Not scored";
  for (const b of bands || DEFAULT_RANK_BANDS) {
    if (rank <= b.max_rank) return b.label;
  }
  return fallback;
}

/** Range clubbing: 1–3 Top, 4–7 Moderate, 8+ Low. */
export const RANGE_RANK_BANDS = [
  { max_rank: 3, label: "Top Performer" },
  { max_rank: 7, label: "Moderate Performer" },
];
export const RANGE_RANK_DEFAULT = "Low Performer";

export function rangeCategoryFromRank(rank) {
  if (rank == null || !Number.isFinite(Number(rank))) return "Not scored";
  const n = Number(rank);
  if (n <= 3) return "Top Performer";
  if (n <= 7) return "Moderate Performer";
  return "Low Performer";
}

export const RANGE_CATEGORY_LEGEND = [
  { label: "Top Performer", color: "#008000" },
  { label: "Moderate Performer", color: "#FFBF00" },
  { label: "Low Performer", color: "#C41E3A" },
];

function applyRangeCategories(rows) {
  return (rows || []).map((r) => ({
    ...r,
    category: rangeCategoryFromRank(r.rank),
  }));
}

function trainingMarks(pct, dp) {
  if (pct == null) return null;
  const bands = dp?.ranking_bands || DEFAULT_POLICY.training.ranking_bands;
  for (const b of bands) {
    if (pct >= b.min_pct) return b.marks;
  }
  return dp?.default_marks ?? 0;
}

function hspReductionMarks(baseCount, latestCount) {
  if (baseCount == null || baseCount === 0) return 0;
  if (latestCount == null || latestCount >= baseCount) return 0;
  const pct = (baseCount - latestCount) / baseCount;
  if (pct >= 0.10) return 100;
  if (pct >= 0.08) return 90;
  if (pct >= 0.06) return 80;
  if (pct >= 0.04) return 70;
  if (pct >= 0.02) return 60;
  if (pct >= 0.01) return 40;
  return 20;
}

function timeMarks112(totalSec) {
  if (totalSec == null) return null;
  const sec = Math.round(Number(totalSec));
  for (const [limit, marks] of TIME_112_BANDS) {
    if (sec <= limit) return marks;
  }
  return 0;
}

function pctMarks112(pct) {
  if (pct == null) return null;
  if (pct === 0) return 0;
  if (pct < 10) return 10;
  let marks = 0;
  PCT_112_THRESHOLDS.forEach((thr, i) => {
    if (pct >= thr) marks = PCT_112_MARKS[i];
  });
  return marks;
}

function cyberCap(numVal, denVal) {
  if (!denVal) return null;
  return Math.min(100, (100 * numVal) / denVal);
}

function minmax(values) {
  const vals = values.filter((v) => v != null && Number.isFinite(Number(v))).map(Number);
  if (!vals.length) return { mn: 0, mx: 0 };
  return { mn: Math.min(...vals), mx: Math.max(...vals) };
}

function minmaxScore(v, mn, mx) {
  if (v == null) return null;
  if (mx === mn) return 100;
  return (100 * (Number(v) - mn)) / (mx - mn);
}

function cyberQuintile(rank, poolSize) {
  if (rank == null || poolSize <= 0) return "Not scored";
  const idx = Math.min(4, Math.floor(((rank - 1) * 5) / poolSize));
  return CYBER_CATEGORIES[idx];
}

function assignRanks(rows, { scoreKey = "overall_score", tieKeys = [] } = {}, bands, fallback) {
  const elig = rows.filter((r) => r[scoreKey] != null && Number.isFinite(Number(r[scoreKey])));
  const ordered = [...elig].sort((a, b) => {
    const d = Number(b[scoreKey]) - Number(a[scoreKey]);
    if (d) return d;
    for (const k of tieKeys) {
      const td = Number(b[k] || 0) - Number(a[k] || 0);
      if (td) return td;
    }
    return String(a.unit || a.range || "").localeCompare(String(b.unit || b.range || ""));
  });
  const rankBy = new Map(ordered.map((r, i) => [r.unit || r.range, i + 1]));
  return rows.map((r) => {
    const rank = rankBy.get(r.unit || r.range) ?? null;
    return {
      ...r,
      rank,
      category: rank == null ? "Not scored" : rankCategory(rank, bands, fallback),
    };
  });
}

function scoreConvictionLike(rows, domain, policy, compareMode) {
  // Selected period (!compareMode): Overall = Performance (no improvement term).
  // Base vs Latest: Overall = 70% performance + 30% improvement.
  const dp = domainPolicy(policy, domain);
  const w = Number(dp.perf_weight ?? 0.7);
  const scored = rows.map((r) => {
    const baseRate = r.base_rate ?? rate(r.base_num, r.base_den);
    const latestRate = r.latest_rate ?? rate(r.latest_num, r.latest_den);
    const eligible = compareMode
      ? baseRate != null && latestRate != null
      : latestRate != null;
    return { ...r, base_rate: baseRate, latest_rate: latestRate, eligible };
  });
  const elig = scored.filter((r) => r.eligible);
  const { mn, mx } = minmax(elig.map((r) => r.latest_rate));
  const withScores = scored.map((r) => {
    if (!r.eligible) {
      return {
        ...r,
        improvement: null,
        performance_score: null,
        improvement_marks: null,
        improvement_score: null,
        overall_score: null,
        rank: null,
        category: "Not scored",
      };
    }
    const performance = mx > mn ? ((r.latest_rate - mn) / (mx - mn)) * 100 : 0;
    if (!compareMode) {
      return {
        ...r,
        improvement: null,
        performance_score: performance,
        improvement_marks: null,
        improvement_score: null,
        overall_score: performance,
      };
    }
    const improvement = r.base_rate != null ? r.latest_rate - r.base_rate : 0;
    const marks = improvementMarks(improvement, dp);
    const improvementScore = marks * 10;
    return {
      ...r,
      improvement,
      performance_score: performance,
      improvement_marks: marks,
      improvement_score: improvementScore,
      overall_score: w * performance + (1 - w) * improvementScore,
    };
  });
  const bands = rankBandsForMapDomain(domain, policy) || {
    bands: DEFAULT_RANK_BANDS,
    rankDefault: DEFAULT_RANK_DEFAULT,
  };
  return assignRanks(withScores, { tieKeys: ["latest_rate"] }, bands.bands, bands.rankDefault);
}

function score112(rows, policy, compareMode) {
  // Excel 112: min–max time/%, 70/30 Final Performance.
  // Selected period (no compare): Overall = Final Performance (no improvement term).
  // Base vs Latest: Overall = 70% performance + 30% improvement.
  const dp = domainPolicy(policy, "emergency112");
  const w = Number(dp.perf_weight ?? 0.7);
  const tw = Number(dp.time_weight ?? 0.7);
  const pw = Number(dp.pct_weight ?? 0.3);
  const scored = rows.map((r) => {
    const latestOk = r.latest_total_sec != null && Number.isFinite(Number(r.latest_total_sec));
    const baseOk = r.base_total_sec != null && Number.isFinite(Number(r.base_total_sec));
    const eligible = compareMode ? latestOk && baseOk : latestOk;
    return { ...r, eligible };
  });
  const elig = scored.filter((r) => r.eligible);
  const secs = elig.map((r) => Number(r.latest_total_sec)).filter((n) => Number.isFinite(n));
  const pcts = elig.map((r) => Number(r.latest_rate)).filter((n) => Number.isFinite(n));
  const mnSec = secs.length ? Math.min(...secs) : 0;
  const mxSec = secs.length ? Math.max(...secs) : 0;
  const mnPct = pcts.length ? Math.min(...pcts) : 0;
  const mxPct = pcts.length ? Math.max(...pcts) : 0;
  const withScores = scored.map((r) => {
    if (!r.eligible) {
      return {
        ...r,
        performance_score: null,
        improvement_score: null,
        overall_score: null,
        rank: null,
        category: "Not scored",
      };
    }
    const sec = Number(r.latest_total_sec);
    const pct = Number(r.latest_rate);
    const perfTime = mxSec !== mnSec ? ((mxSec - sec) / (mxSec - mnSec)) * 100 : 0;
    const perfPct = mxPct !== mnPct && Number.isFinite(pct) ? ((pct - mnPct) / (mxPct - mnPct)) * 100 : 0;
    const performance = tw * perfTime + pw * perfPct;
    if (!compareMode) {
      return {
        ...r,
        perf_time_score: perfTime,
        perf_pct_score: perfPct,
        performance_score: performance,
        time_improvement_pct: null,
        pct_improvement: null,
        improvement: null,
        improvement_score: null,
        overall_score: performance,
      };
    }
    const timeImp = r.base_total_sec ? ((r.base_total_sec - r.latest_total_sec) / r.base_total_sec) * 100 : 0;
    const pctImp = r.base_rate != null && r.latest_rate != null ? r.latest_rate - r.base_rate : 0;
    const improvementScore = tw * (improvementMarks(timeImp, dp) * 10) + pw * (improvementMarks(pctImp, dp) * 10);
    return {
      ...r,
      perf_time_score: perfTime,
      perf_pct_score: perfPct,
      performance_score: performance,
      time_improvement_pct: timeImp,
      pct_improvement: pctImp,
      improvement: pctImp,
      improvement_score: improvementScore,
      overall_score: w * performance + (1 - w) * improvementScore,
    };
  });
  const bands = rankBandsForMapDomain("emergency112", policy);
  return assignRanks(withScores, { tieKeys: ["latest_rate"] }, bands.bands, bands.rankDefault);
}

function scoreHsp(rows, policy, compareMode = true) {
  // Selected period (!compareMode): Overall = Performance (no improvement term).
  // Base vs Latest: Overall = 70% performance + 30% improvement.
  const dp = domainPolicy(policy, "hsp");
  const w = Number(dp.perf_weight ?? 0.7);
  const aw = Number(dp.accident_perf_weight ?? 0.3);
  const kw = Number(dp.killed_perf_weight ?? 0.7);
  const aiw = Number(dp.accident_imp_weight ?? 0.2);
  const kiw = Number(dp.killed_imp_weight ?? 0.7);
  const scored = rows.map((r) => {
    const ba = Number(r.base_accidents ?? r.base_den) || 0;
    const bk = Number(r.base_killed ?? r.base_num) || 0;
    const la = Number(r.latest_accidents ?? r.latest_den) || 0;
    const lk = Number(r.latest_killed ?? r.latest_num) || 0;
    const eligible = r.eligible !== false && (la > 0 || lk > 0 || ba > 0 || bk > 0);
    if (!compareMode) {
      return {
        ...r,
        base_accidents: ba,
        base_killed: bk,
        latest_accidents: la,
        latest_killed: lk,
        eligible,
        accident_improvement_marks: null,
        killed_improvement_marks: null,
        improvement_score: null,
        improvement: null,
        improvement_marks: null,
        accident_reduction_pct: null,
        killed_reduction_pct: null,
      };
    }
    const accMarks = hspReductionMarks(ba, la);
    const killMarks = hspReductionMarks(bk, lk);
    return {
      ...r,
      base_accidents: ba,
      base_killed: bk,
      latest_accidents: la,
      latest_killed: lk,
      eligible,
      accident_improvement_marks: accMarks,
      killed_improvement_marks: killMarks,
      improvement_score: accMarks * aiw + killMarks * kiw,
      improvement: accMarks * aiw + killMarks * kiw,
      improvement_marks: accMarks * aiw + killMarks * kiw,
      accident_reduction_pct: ba ? (100 * (ba - la)) / ba : null,
      killed_reduction_pct: bk ? (100 * (bk - lk)) / bk : null,
    };
  });
  const elig = scored.filter((r) => r.eligible);
  const acc = minmax(elig.map((r) => r.latest_accidents));
  const kill = minmax(elig.map((r) => r.latest_killed));
  const withScores = scored.map((r) => {
    if (!r.eligible) {
      return { ...r, performance_score: null, overall_score: null, rank: null, category: "Not scored" };
    }
    const accPerf = acc.mx === acc.mn ? 0 : (100 * (acc.mx - r.latest_accidents)) / (acc.mx - acc.mn);
    const killPerf = kill.mx === kill.mn ? 0 : (100 * (kill.mx - r.latest_killed)) / (kill.mx - kill.mn);
    const performance = accPerf * aw + killPerf * kw;
    return {
      ...r,
      accident_perf_score: accPerf,
      killed_perf_score: killPerf,
      performance_score: performance,
      overall_score: compareMode
        ? performance * w + (r.improvement_score || 0) * (1 - w)
        : performance,
    };
  });
  const bands = rankBandsForMapDomain("hsp", policy);
  return assignRanks(withScores, {}, bands.bands, bands.rankDefault);
}

function scoreCyber(rows, policy, compareMode) {
  const dp = domainPolicy(policy, "cybercrime");
  const w = Number(dp.perf_weight ?? 0.7);
  const wd = Number(dp.detection_weight ?? 0.4);
  const wf = Number(dp.freeze_weight ?? 0.4);
  const wr = Number(dp.recovery_weight ?? 0.2);
  const scored = rows.map((r) => {
    const lr = Number(r.latest_registered ?? r.latest_den) || 0;
    const ld = Number(r.latest_detected ?? r.latest_num) || 0;
    const br = Number(r.base_registered ?? r.base_den) || 0;
    const bd = Number(r.base_detected ?? r.base_num) || 0;
    const lfr = Number(r.latest_fraud_amt) || 0;
    const lfz = Number(r.latest_freeze_amt) || 0;
    const lrc = Number(r.latest_recover_amt) || 0;
    const bfr = Number(r.base_fraud_amt) || 0;
    const bfz = Number(r.base_freeze_amt) || 0;
    const brc = Number(r.base_recover_amt) || 0;
    const latestDp = cyberCap(ld, lr);
    const baseDp = cyberCap(bd, br);
    const latestFp = cyberCap(lfz, lfr);
    const baseFp = cyberCap(bfz, bfr);
    const latestRp = cyberCap(lrc, lfr);
    const baseRp = cyberCap(brc, bfr);
    return {
      ...r,
      latest_detection_pct: latestDp,
      base_detection_pct: baseDp,
      latest_freeze_pct: latestFp,
      base_freeze_pct: baseFp,
      latest_recovery_pct: latestRp,
      base_recovery_pct: baseRp,
      latest_rate: latestDp,
      base_rate: baseDp,
      detection_pp_change: latestDp != null && baseDp != null ? latestDp - baseDp : null,
      freeze_pp_change: latestFp != null && baseFp != null ? latestFp - baseFp : null,
      recovery_pp_change: latestRp != null && baseRp != null ? latestRp - baseRp : null,
      improvement: latestDp != null && baseDp != null ? latestDp - baseDp : null,
      eligible: latestDp != null,
    };
  });
  const pool = scored.filter((r) => r.eligible);
  const det = minmax(pool.map((r) => r.latest_detection_pct));
  const frz = minmax(pool.map((r) => r.latest_freeze_pct).filter((v) => v != null));
  const rec = minmax(pool.map((r) => r.latest_recovery_pct).filter((v) => v != null));
  const bdet = minmax(pool.map((r) => r.base_detection_pct));
  const bfrz = minmax(pool.map((r) => r.base_freeze_pct).filter((v) => v != null));
  const brec = minmax(pool.map((r) => r.base_recovery_pct).filter((v) => v != null));
  const ddet = minmax(pool.map((r) => r.detection_pp_change));
  const dfrz = minmax(pool.map((r) => r.freeze_pp_change).filter((v) => v != null));
  const drec = minmax(pool.map((r) => r.recovery_pp_change).filter((v) => v != null));
  const withScores = scored.map((r) => {
    if (!r.eligible) {
      return { ...r, performance_score: null, overall_score: null, rank: null, category: "Not scored" };
    }
    const detS = minmaxScore(r.latest_detection_pct, det.mn, det.mx);
    const frzS = r.latest_freeze_pct == null ? null : minmaxScore(r.latest_freeze_pct, frz.mn, frz.mx);
    const recS = r.latest_recovery_pct == null ? null : minmaxScore(r.latest_recovery_pct, rec.mn, rec.mx);
    const parts = [[detS, wd], [frzS, wf], [recS, wr]].filter(([s, wt]) => s != null && wt);
    const tw = parts.reduce((s, [, wt]) => s + wt, 0);
    const performance = tw ? parts.reduce((s, [sc, wt]) => s + sc * wt, 0) / tw : null;
    const bdetS = minmaxScore(r.base_detection_pct, bdet.mn, bdet.mx);
    const bfrzS = r.base_freeze_pct == null ? null : minmaxScore(r.base_freeze_pct, bfrz.mn, bfrz.mx);
    const brecS = r.base_recovery_pct == null ? null : minmaxScore(r.base_recovery_pct, brec.mn, brec.mx);
    const bparts = [[bdetS, wd], [bfrzS, wf], [brecS, wr]].filter(([s, wt]) => s != null && wt);
    const btw = bparts.reduce((s, [, wt]) => s + wt, 0);
    const basePerf = btw ? bparts.reduce((s, [sc, wt]) => s + sc * wt, 0) / btw : null;
    const ddetS = minmaxScore(r.detection_pp_change, ddet.mn, ddet.mx);
    const dfrzS = r.freeze_pp_change == null ? null : minmaxScore(r.freeze_pp_change, dfrz.mn, dfrz.mx);
    const drecS = r.recovery_pp_change == null ? null : minmaxScore(r.recovery_pp_change, drec.mn, drec.mx);
    const iparts = [[ddetS, wd], [dfrzS, wf], [drecS, wr]].filter(([s, wt]) => s != null && wt);
    const itw = iparts.reduce((s, [, wt]) => s + wt, 0);
    const improvementScore = compareMode
      ? (itw ? iparts.reduce((s, [sc, wt]) => s + sc * wt, 0) / itw : null)
      : null;
    let overall = performance;
    if (performance != null && compareMode && improvementScore != null) {
      overall = performance * w + improvementScore * (1 - w);
    }
    return {
      ...r,
      detection_perf_score: detS,
      freeze_perf_score: frzS,
      recovery_perf_score: recS,
      performance_score: performance,
      base_performance_score: compareMode ? basePerf : null,
      score_delta: compareMode && performance != null && basePerf != null ? performance - basePerf : null,
      improvement_score: improvementScore,
      improvement_marks: improvementScore,
      overall_score: overall,
    };
  });
  const ordered = withScores
    .filter((r) => r.overall_score != null)
    .sort((a, b) => Number(b.overall_score) - Number(a.overall_score)
      || String(a.unit || "").localeCompare(String(b.unit || "")));
  const poolSize = ordered.length;
  const rankBy = new Map(ordered.map((r, i) => [r.unit || r.range, i + 1]));
  return withScores.map((r) => {
    const rank = rankBy.get(r.unit || r.range) ?? null;
    return { ...r, rank, category: cyberQuintile(rank, poolSize) };
  });
}

function scoreTraining(rows, policy, chartVariant, compareMode = true) {
  // Overall is always performance-only (marks×10 / completion % / 50–50 Combined).
  // Selected period clears the display improvement field.
  const dp = domainPolicy(policy, "training");
  const firing = chartVariant === "firing" || rows.some((r) => r.score_model === "firing");
  const combined = chartVariant === "combined"
    || rows.some((r) => r.training_rate != null && r.firing_rate != null && r.score_model === "combined");
  const scored = rows.map((r) => {
    const latestRate = r.latest_rate ?? rate(r.latest_num, r.latest_den);
    const baseRate = r.base_rate ?? rate(r.base_num, r.base_den);
    const eligible = latestRate != null;
    if (!eligible) {
      return { ...r, latest_rate: latestRate, base_rate: baseRate, eligible: false, overall_score: null, rank: null, category: "Not scored" };
    }
    const improvement = compareMode && baseRate != null ? latestRate - baseRate : null;
    if (combined) {
      const tRate = r.training_rate ?? latestRate;
      const fRate = r.firing_rate;
      const tMarks = trainingMarks(tRate, dp);
      const tScore = tMarks == null ? null : tMarks * 10;
      const fScore = fRate;
      const w = 0.5;
      const overall = tScore != null && fScore != null ? w * tScore + (1 - w) * fScore : (tScore ?? fScore);
      return {
        ...r,
        latest_rate: latestRate,
        base_rate: baseRate,
        eligible: true,
        training_score: tScore,
        firing_score: fScore,
        marks: tMarks,
        performance_score: overall,
        overall_score: overall,
        improvement,
      };
    }
    if (firing) {
      return {
        ...r,
        latest_rate: latestRate,
        base_rate: baseRate,
        eligible: true,
        overall_score: latestRate,
        performance_score: latestRate,
        improvement: null,
        marks: null,
      };
    }
    const marks = trainingMarks(latestRate, dp);
    return {
      ...r,
      latest_rate: latestRate,
      base_rate: baseRate,
      eligible: true,
      marks,
      overall_score: marks * 10,
      performance_score: marks * 10,
      improvement,
    };
  });
  const bands = rankBandsForMapDomain("training", policy);
  return assignRanks(
    scored,
    { tieKeys: firing ? ["latest_num"] : ["latest_rate"] },
    bands.bands,
    bands.rankDefault,
  );
}

function scoreAntf(rows, policy) {
  const dp = domainPolicy(policy, "antf");
  const meet = Number(dp.meeting_mark ?? 3);
  const upload = Number(dp.upload_mark ?? 2);
  const scored = rows.map((r) => {
    const meetings = Number(r.latest_meetings ?? r.meetings ?? r.latest_den) || 0;
    const mom = Number(r.mom_uploaded ?? r.latest_num) || 0;
    const includeMom = r.mom_scored !== false;
    const meetingMarks = meetings * meet;
    const uploadMarks = (includeMom ? mom : 0) * upload;
    const marks = meetingMarks + uploadMarks;
    const baseMeetings = Number(r.base_meetings ?? r.base_den) || 0;
    return {
      ...r,
      meetings,
      latest_meetings: meetings,
      mom_uploaded: mom,
      meeting_marks: meetingMarks,
      upload_marks: uploadMarks,
      marks,
      overall_score: marks,
      performance_score: marks,
      improvement: meetings - baseMeetings,
      eligible: true,
    };
  });
  const bands = rankBandsForMapDomain("antf", policy);
  return assignRanks(scored, { tieKeys: ["meetings", "mom_uploaded"] }, bands.bands, bands.rankDefault);
}

export function inferRangeScoreDomain(rows) {
  const r = (rows || [])[0] || {};
  if (r.latest_fraud_amt != null || r.latest_detection_pct != null || r.latest_registered != null) return "cybercrime";
  if (r.latest_accidents != null || r.latest_killed != null) return "hsp";
  if (r.latest_total_sec != null || r.base_total_sec != null) return "emergency112";
  if (r.meetings != null || r.mom_uploaded != null || r.latest_meetings != null) return "antf";
  if (r.training_rate != null || r.firing_rate != null || r.marks != null || r.score_model) return "training";
  if (r.latest_beyond != null || r.latest_beyond_rate != null) return "timeliness";
  return "conviction";
}

/**
 * Score already-aggregated range rows (raw counts already summed).
 */
export function scoreRangeRows(domain, rows, opts = {}) {
  const d = domain || inferRangeScoreDomain(rows);
  const compareMode = opts.compareMode !== false;
  const policy = opts.policy || null;
  let scored;
  switch (d) {
    case "timeliness":
      scored = scoreConvictionLike(rows, "timeliness", policy, compareMode);
      break;
    case "conviction":
      scored = scoreConvictionLike(rows, "conviction", policy, compareMode);
      break;
    case "emergency112":
      scored = score112(rows, policy, compareMode);
      break;
    case "hsp":
      scored = scoreHsp(rows, policy, compareMode);
      break;
    case "cybercrime":
      scored = scoreCyber(rows, policy, compareMode);
      break;
    case "training":
      scored = scoreTraining(rows, policy, opts.chartVariant, compareMode);
      break;
    case "antf":
      scored = scoreAntf(rows, policy);
      break;
    default: {
      const _exhaustive = d;
      void _exhaustive;
      scored = scoreConvictionLike(rows, "conviction", policy, compareMode);
    }
  }
  return applyRangeCategories(scored);
}

const POOL_SUM_KEYS = [
  "base_den", "base_num", "latest_den", "latest_num",
  "base_beyond", "latest_beyond", "base_pending", "latest_pending",
  "meetings", "mom_uploaded", "latest_meetings", "base_meetings",
  "base_accidents", "latest_accidents", "base_killed", "latest_killed",
  "base_injured", "latest_injured",
  "base_registered", "latest_registered", "base_detected", "latest_detected",
  "base_fraud_amt", "latest_fraud_amt", "base_freeze_amt", "latest_freeze_amt",
  "base_recover_amt", "latest_recover_amt",
  "base_responded", "latest_responded",
];

const DURATION_KEYS = [
  "base_total_sec", "latest_total_sec",
  "base_co_sec", "latest_co_sec", "base_do_sec", "latest_do_sec", "base_mdt_sec", "latest_mdt_sec",
];

function weightedAvg(units, key, weightKeys) {
  let sum = 0;
  let weight = 0;
  let plain = 0;
  let count = 0;
  for (const u of units || []) {
    const v = num(u?.[key]);
    if (v == null) continue;
    count += 1;
    plain += v;
    const w = (weightKeys || []).map((k) => Number(u?.[k]) || 0).find((n) => n > 0) || 0;
    if (w > 0) {
      sum += v * w;
      weight += w;
    }
  }
  if (weight > 0) return sum / weight;
  return count ? plain / count : null;
}

function weightedRate(units, rateKey, denKey) {
  let n = 0;
  let d = 0;
  for (const u of units || []) {
    const den = Number(u?.[denKey]) || 0;
    const rt = num(u?.[rateKey]);
    if (den && rt != null) {
      n += (rt / 100) * den;
      d += den;
    }
  }
  return d ? (100 * n) / d : null;
}

/** Sum raw unit counts into one statewide (or range) row. */
export function poolRawUnits(units, name = "Maharashtra") {
  const list = units || [];
  const sum = (k) => list.reduce((s, u) => s + (Number(u[k]) || 0), 0);
  const pooled = {
    unit: name,
    range: name,
    eligible: true,
    score_model: list.find((u) => u.score_model)?.score_model,
    mom_scored: list.some((u) => u.mom_scored !== false),
  };
  for (const k of POOL_SUM_KEYS) pooled[k] = sum(k);
  if (!pooled.meetings) pooled.meetings = pooled.latest_meetings;
  if (!pooled.latest_meetings) pooled.latest_meetings = pooled.meetings;
  if (!pooled.base_meetings) pooled.base_meetings = pooled.base_den;
  if (!pooled.base_accidents) pooled.base_accidents = pooled.base_den;
  if (!pooled.latest_accidents) pooled.latest_accidents = pooled.latest_den;
  if (!pooled.base_killed) pooled.base_killed = pooled.base_num;
  if (!pooled.latest_killed) pooled.latest_killed = pooled.latest_num;
  if (!pooled.latest_registered) pooled.latest_registered = pooled.latest_den;
  if (!pooled.latest_detected) pooled.latest_detected = pooled.latest_num;
  if (!pooled.base_registered) pooled.base_registered = pooled.base_den;
  if (!pooled.base_detected) pooled.base_detected = pooled.base_num;
  pooled.base_rate = rate(pooled.base_num, pooled.base_den);
  pooled.latest_rate = rate(pooled.latest_num, pooled.latest_den);
  for (const k of DURATION_KEYS) {
    pooled[k] = weightedAvg(
      list,
      k,
      k.startsWith("base_") ? ["base_responded", "base_den"] : ["latest_responded", "latest_den"],
    );
  }
  if (list.some((u) => u.training_rate != null)) {
    pooled.training_rate = weightedRate(list, "training_rate", "latest_den")
      ?? pooled.latest_rate;
  }
  if (list.some((u) => u.firing_rate != null)) {
    pooled.firing_rate = weightedRate(list, "firing_rate", "firing_den")
      ?? weightedRate(list, "firing_rate", "latest_den");
  }
  return pooled;
}

function clampScore(v) {
  if (v == null || !Number.isFinite(Number(v))) return v;
  return Math.max(0, Math.min(100, Number(v)));
}

function scorePooledOnRangeCohort(pooled, rangeRows, domain, opts = {}) {
  const compareMode = opts.compareMode !== false;
  const policy = opts.policy || null;
  if (domain === "emergency112" || domain === "training" || domain === "antf") {
    return scoreRangeRows(domain, [pooled], opts)[0] || null;
  }
  const cohort = (rangeRows || []).filter((r) => r && r.unit !== "Maharashtra" && r.eligible !== false);
  if (domain === "hsp") {
    const dp = domainPolicy(policy, "hsp");
    const w = Number(dp.perf_weight ?? 0.7);
    const aw = Number(dp.accident_perf_weight ?? 0.3);
    const kw = Number(dp.killed_perf_weight ?? 0.7);
    const aiw = Number(dp.accident_imp_weight ?? 0.2);
    const kiw = Number(dp.killed_imp_weight ?? 0.7);
    const acc = minmax(cohort.map((r) => r.latest_accidents ?? r.latest_den));
    const kill = minmax(cohort.map((r) => r.latest_killed ?? r.latest_num));
    const la = Number(pooled.latest_accidents ?? pooled.latest_den) || 0;
    const lk = Number(pooled.latest_killed ?? pooled.latest_num) || 0;
    const ba = Number(pooled.base_accidents ?? pooled.base_den) || 0;
    const bk = Number(pooled.base_killed ?? pooled.base_num) || 0;
    const accPerf = acc.mx === acc.mn ? 0 : (100 * (acc.mx - la)) / (acc.mx - acc.mn);
    const killPerf = kill.mx === kill.mn ? 0 : (100 * (kill.mx - lk)) / (kill.mx - kill.mn);
    const performance = clampScore(accPerf) * aw + clampScore(killPerf) * kw;
    if (!compareMode) {
      return {
        ...pooled,
        latest_accidents: la,
        latest_killed: lk,
        performance_score: performance,
        improvement_score: null,
        overall_score: performance,
      };
    }
    const accMarks = hspReductionMarks(ba, la);
    const killMarks = hspReductionMarks(bk, lk);
    const improvementScore = accMarks * aiw + killMarks * kiw;
    return {
      ...pooled,
      latest_accidents: la,
      latest_killed: lk,
      performance_score: performance,
      improvement_score: improvementScore,
      overall_score: performance * w + improvementScore * (1 - w),
    };
  }
  if (domain === "cybercrime") {
    const scoredRange = cohort.length ? cohort : [pooled];
    const det = minmax(scoredRange.map((r) => r.latest_detection_pct ?? r.latest_rate));
    const frz = minmax(scoredRange.map((r) => r.latest_freeze_pct).filter((v) => v != null));
    const rec = minmax(scoredRange.map((r) => r.latest_recovery_pct).filter((v) => v != null));
    const bdet = minmax(scoredRange.map((r) => r.base_detection_pct ?? r.base_rate));
    const bfrz = minmax(scoredRange.map((r) => r.base_freeze_pct).filter((v) => v != null));
    const brec = minmax(scoredRange.map((r) => r.base_recovery_pct).filter((v) => v != null));
    const ddet = minmax(scoredRange.map((r) => r.detection_pp_change));
    const dfrz = minmax(scoredRange.map((r) => r.freeze_pp_change).filter((v) => v != null));
    const drec = minmax(scoredRange.map((r) => r.recovery_pp_change).filter((v) => v != null));
    const dp = domainPolicy(policy, "cybercrime");
    const w = Number(dp.perf_weight ?? 0.7);
    const wd = Number(dp.detection_weight ?? 0.4);
    const wf = Number(dp.freeze_weight ?? 0.4);
    const wr = Number(dp.recovery_weight ?? 0.2);
    const latestDp = cyberCap(pooled.latest_detected, pooled.latest_registered);
    const latestFp = cyberCap(pooled.latest_freeze_amt, pooled.latest_fraud_amt);
    const latestRp = cyberCap(pooled.latest_recover_amt, pooled.latest_fraud_amt);
    const baseDp = cyberCap(pooled.base_detected, pooled.base_registered);
    const baseFp = cyberCap(pooled.base_freeze_amt, pooled.base_fraud_amt);
    const baseRp = cyberCap(pooled.base_recover_amt, pooled.base_fraud_amt);
    const detS = minmaxScore(latestDp, det.mn, det.mx);
    const frzS = latestFp == null ? null : minmaxScore(latestFp, frz.mn, frz.mx);
    const recS = latestRp == null ? null : minmaxScore(latestRp, rec.mn, rec.mx);
    const parts = [[detS, wd], [frzS, wf], [recS, wr]].filter(([s, wt]) => s != null && wt);
    const tw = parts.reduce((s, [, wt]) => s + wt, 0);
    const performance = tw ? parts.reduce((s, [sc, wt]) => s + sc * wt, 0) / tw : null;
    const bdetS = minmaxScore(baseDp, bdet.mn, bdet.mx);
    const bfrzS = baseFp == null ? null : minmaxScore(baseFp, bfrz.mn, bfrz.mx);
    const brecS = baseRp == null ? null : minmaxScore(baseRp, brec.mn, brec.mx);
    const bparts = [[bdetS, wd], [bfrzS, wf], [brecS, wr]].filter(([s, wt]) => s != null && wt);
    const btw = bparts.reduce((s, [, wt]) => s + wt, 0);
    const basePerf = btw ? bparts.reduce((s, [sc, wt]) => s + sc * wt, 0) / btw : null;
    const ddetS = minmaxScore(latestDp != null && baseDp != null ? latestDp - baseDp : null, ddet.mn, ddet.mx);
    const dfrzS = latestFp != null && baseFp != null ? minmaxScore(latestFp - baseFp, dfrz.mn, dfrz.mx) : null;
    const drecS = latestRp != null && baseRp != null ? minmaxScore(latestRp - baseRp, drec.mn, drec.mx) : null;
    const iparts = [[ddetS, wd], [dfrzS, wf], [drecS, wr]].filter(([s, wt]) => s != null && wt);
    const itw = iparts.reduce((s, [, wt]) => s + wt, 0);
    const improvementScore = compareMode
      ? (itw ? iparts.reduce((s, [sc, wt]) => s + sc * wt, 0) / itw : null)
      : null;
    let overall = performance;
    if (performance != null && compareMode && improvementScore != null) {
      overall = performance * w + improvementScore * (1 - w);
    }
    return {
      ...pooled,
      latest_detection_pct: latestDp,
      latest_freeze_pct: latestFp,
      latest_recovery_pct: latestRp,
      base_detection_pct: baseDp,
      base_freeze_pct: baseFp,
      base_recovery_pct: baseRp,
      performance_score: performance,
      base_performance_score: compareMode ? basePerf : null,
      score_delta: compareMode && performance != null && basePerf != null ? performance - basePerf : null,
      improvement_score: improvementScore,
      overall_score: overall,
    };
  }
  const dp = domainPolicy(policy, domain === "timeliness" ? "timeliness" : "conviction");
  const w = Number(dp.perf_weight ?? 0.7);
  const { mn, mx } = minmax(cohort.map((r) => r.latest_rate));
  const latestRate = pooled.latest_rate ?? rate(pooled.latest_num, pooled.latest_den);
  const baseRate = pooled.base_rate ?? rate(pooled.base_num, pooled.base_den);
  const performance = latestRate == null ? null : clampScore(mx > mn ? ((latestRate - mn) / (mx - mn)) * 100 : 0);
  if (!compareMode) {
    return {
      ...pooled,
      latest_rate: latestRate,
      base_rate: baseRate,
      improvement: null,
      performance_score: performance,
      improvement_marks: null,
      improvement_score: null,
      overall_score: performance,
    };
  }
  const improvement = baseRate != null && latestRate != null ? latestRate - baseRate : 0;
  const marks = improvementMarks(improvement, dp);
  const improvementScore = marks * 10;
  return {
    ...pooled,
    latest_rate: latestRate,
    base_rate: baseRate,
    improvement,
    performance_score: performance,
    improvement_marks: marks,
    improvement_score: improvementScore,
    overall_score: performance == null ? null : w * performance + (1 - w) * improvementScore,
  };
}

/** Pool every unit into one statewide row, then score it on the range cohort scale. */
export function scoreStatewideOnRangeScale(unitRows, rangeRows, domain, opts = {}) {
  const units = unitRows || [];
  if (!units.length) return null;
  const d = domain || inferRangeScoreDomain(units);
  const pooled = poolRawUnits(units, "Maharashtra");
  // HSP performance is an inverted min-max of counts. Statewide totals sit outside
  // the range cohort, so the Maharashtra score stays the mean of unit overall scores.
  if (d === "hsp") {
    const scores = units
      .map((r) => (r?.overall_score == null ? null : Number(r.overall_score)))
      .filter((n) => n != null && Number.isFinite(n));
    return {
      ...pooled,
      overall_score: scores.length ? scores.reduce((sum, n) => sum + n, 0) / scores.length : null,
    };
  }
  return scorePooledOnRangeCohort(pooled, rangeRows, d, opts);
}

const RANGE_AVG_KEYS = [
  "rank_movement", "volatility", "session_jmfc_gap", "workload_share",
];

function avgFinite(vals) {
  const nums = (vals || []).filter((v) => v != null && Number.isFinite(Number(v))).map(Number);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

function reductionPct(base, latest) {
  if (base == null || base === 0 || latest == null) return null;
  const b = Number(base);
  const l = Number(latest);
  if (!Number.isFinite(b) || !Number.isFinite(l) || b === 0) return null;
  return (100 * (b - l)) / b;
}

function accidentFatalityReductionPct(accidentReduction, killedReduction) {
  if (accidentReduction == null && killedReduction == null) return null;
  const a = Number(accidentReduction);
  const k = Number(killedReduction);
  if (Number.isFinite(a) && Number.isFinite(k)) return (a + k) / 2;
  return Number.isFinite(a) ? a : k;
}

/** Sum one range's unit raw counts, then rebuild rates used by range scoring. */
export function poolUnitsAsRange(units, rangeName) {
  const list = units || [];
  const sum = (k) => list.reduce((s, u) => s + (Number(u[k]) || 0), 0);
  const pooled = {
    unit: rangeName,
    range: rangeName,
    eligible: true,
    unit_count: list.length,
    _isRange: true,
    score_model: list.find((u) => u.score_model)?.score_model,
    mom_scored: list.some((u) => u.mom_scored !== false),
  };
  for (const k of POOL_SUM_KEYS) pooled[k] = sum(k);
  if (!pooled.meetings) pooled.meetings = pooled.latest_meetings;
  if (!pooled.latest_meetings) pooled.latest_meetings = pooled.meetings || pooled.latest_den;
  if (!pooled.base_meetings) pooled.base_meetings = pooled.base_den;
  if (!pooled.base_accidents) pooled.base_accidents = pooled.base_den;
  if (!pooled.latest_accidents) pooled.latest_accidents = pooled.latest_den;
  if (!pooled.base_killed) pooled.base_killed = pooled.base_num;
  if (!pooled.latest_killed) pooled.latest_killed = pooled.latest_num;
  if (!pooled.latest_registered) pooled.latest_registered = pooled.latest_den;
  if (!pooled.latest_detected) pooled.latest_detected = pooled.latest_num;
  if (!pooled.base_registered) pooled.base_registered = pooled.base_den;
  if (!pooled.base_detected) pooled.base_detected = pooled.base_num;

  // 112 ≤100m % matches unit scoring: closed ÷ actionable (base_den / latest_den).
  // Response time stays weighted by responded calls in the duration block below.
  pooled.base_rate = rate(pooled.base_num, pooled.base_den);
  pooled.latest_rate = rate(pooled.latest_num, pooled.latest_den);
  pooled.improvement = pooled.latest_rate != null && pooled.base_rate != null
    ? pooled.latest_rate - pooled.base_rate
    : null;
  pooled.base_acquittal_rate = pooled.base_rate == null ? null : 100 - pooled.base_rate;
  pooled.latest_acquittal_rate = pooled.latest_rate == null ? null : 100 - pooled.latest_rate;
  pooled.base_beyond_rate = rate(pooled.base_beyond, pooled.base_den);
  pooled.latest_beyond_rate = rate(pooled.latest_beyond, pooled.latest_den);
  pooled.base_pending_rate = rate(pooled.base_pending, pooled.base_den);
  pooled.latest_pending_rate = rate(pooled.latest_pending, pooled.latest_den);
  pooled.beyond_change = pooled.base_beyond_rate != null && pooled.latest_beyond_rate != null
    ? pooled.latest_beyond_rate - pooled.base_beyond_rate
    : null;
  pooled.accident_reduction_pct = reductionPct(
    pooled.base_accidents ?? pooled.base_den,
    pooled.latest_accidents ?? pooled.latest_den,
  );
  pooled.killed_reduction_pct = reductionPct(
    pooled.base_killed ?? pooled.base_num,
    pooled.latest_killed ?? pooled.latest_num,
  );
  pooled.injured_reduction_pct = reductionPct(pooled.base_injured, pooled.latest_injured);
  pooled.accident_fatality_reduction_pct = accidentFatalityReductionPct(
    pooled.accident_reduction_pct,
    pooled.killed_reduction_pct,
  );
  pooled.base_detection_pct = rate(pooled.base_detected ?? pooled.base_num, pooled.base_registered ?? pooled.base_den);
  pooled.latest_detection_pct = rate(pooled.latest_detected ?? pooled.latest_num, pooled.latest_registered ?? pooled.latest_den);
  pooled.base_freeze_pct = rate(pooled.base_freeze_amt, pooled.base_fraud_amt);
  pooled.latest_freeze_pct = rate(pooled.latest_freeze_amt, pooled.latest_fraud_amt);
  pooled.base_recovery_pct = rate(pooled.base_recover_amt, pooled.base_fraud_amt);
  pooled.latest_recovery_pct = rate(pooled.latest_recover_amt, pooled.latest_fraud_amt);
  pooled.latest_fraud_lakh = pooled.latest_fraud_amt ? pooled.latest_fraud_amt / 1e5 : (pooled.latest_fraud_amt === 0 ? 0 : null);
  pooled.latest_freeze_lakh = pooled.latest_freeze_amt ? pooled.latest_freeze_amt / 1e5 : (pooled.latest_freeze_amt === 0 ? 0 : null);
  pooled.latest_recover_lakh = pooled.latest_recover_amt ? pooled.latest_recover_amt / 1e5 : (pooled.latest_recover_amt === 0 ? 0 : null);

  for (const k of DURATION_KEYS) {
    pooled[k] = weightedAvg(
      list,
      k,
      k.startsWith("base_") ? ["base_responded", "base_den"] : ["latest_responded", "latest_den"],
    );
  }
  pooled.time_improvement_pct = pooled.base_total_sec && pooled.latest_total_sec != null
    ? ((pooled.base_total_sec - pooled.latest_total_sec) / pooled.base_total_sec) * 100
    : null;

  if (list.some((u) => u.training_rate != null) || pooled.score_model === "combined" || pooled.score_model === "training") {
    pooled.training_rate = pooled.latest_rate;
  }
  if (list.some((u) => u.firing_rate != null) || pooled.score_model === "combined" || pooled.score_model === "firing") {
    pooled.firing_rate = weightedRate(list, "firing_rate", "firing_den")
      ?? weightedRate(list, "firing_rate", "latest_den")
      ?? (pooled.score_model === "firing" ? pooled.latest_rate : null);
  }
  for (const k of RANGE_AVG_KEYS) pooled[k] = avgFinite(list.map((u) => u[k]));
  return pooled;
}

/** Group unit rows by range and sum raw counts. Does not score. */
export function poolRangeGroups(rows, opts = {}) {
  const rangeKey = typeof opts.rangeKey === "function"
    ? opts.rangeKey
    : (r) => r.range || "Unassigned";
  const groups = new Map();
  for (const r of rows || []) {
    const key = rangeKey(r) || "Unassigned";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.entries()].map(([rangeName, units]) => poolUnitsAsRange(units, rangeName));
}

/** Sum unit raw data by range, then recalculate performance, improvement, overall, rank, and category. */
export function aggregateAndScoreRanges(rows, opts = {}) {
  const pooled = poolRangeGroups(rows, opts);
  const domain = opts.domain || inferRangeScoreDomain(rows);
  return scoreRangeRows(domain, pooled, opts);
}
