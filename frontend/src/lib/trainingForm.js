/** Helpers for DISHA Training & Firing monthly entry form. */

import { loadUserRecords, saveUserRecords } from "@/lib/formDraft";

export const STORAGE_KEY = "pcit-training-firing-form-v1";
export const FORM_ID = "training";

/** Cumulative year basis matches the HTML prototype (FY Apr–Mar). */
export const CUM_BASIS = "FY";

export const NUM_FIELDS = ["tMen", "tCourses", "tTrained", "tTrainers", "fTotal", "fDone"];

export const EMPTY_NUMS = Object.fromEntries(NUM_FIELDS.map((k) => [k, ""]));

export function parseNum(raw) {
  const s = String(raw ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function pct(num, den) {
  if (num == null || den == null || !den) return null;
  return (num / den) * 100;
}

export function fmtPct(p) {
  return p == null ? "—" : `${p.toFixed(1)}%`;
}

export function loadRecords(userId) {
  return loadUserRecords(STORAGE_KEY, userId);
}

export function saveRecords(recs, userId) {
  saveUserRecords(STORAGE_KEY, userId, recs);
}

export function recordKey(unit, month) {
  return unit && month ? `${unit}|${month}` : "";
}

function ym(y, m) {
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** Start month of the cumulative year for month m. */
export function yStart(m, basis = CUM_BASIS) {
  const [y, mm] = m.split("-").map(Number);
  return basis === "FY" ? (mm >= 4 ? ym(y, 4) : ym(y - 1, 4)) : ym(y, 1);
}

/** 1-based month index within the cumulative year. */
export function yearIdx(m, basis = CUM_BASIS) {
  const [, mm] = m.split("-").map(Number);
  return basis === "FY" ? ((mm - 4 + 12) % 12) + 1 : mm;
}

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Portal period label "Aug 2026" → "2026-08", or null. */
export function periodLabelToYm(period) {
  const mon = String(period || "").trim().replace(/\s+/g, " ").match(/^([A-Za-z]{3})\s+(20\d{2})$/);
  if (!mon) return null;
  const abbr = mon[1].charAt(0).toUpperCase() + mon[1].slice(1).toLowerCase();
  const mi = MONTH_ABBR.indexOf(abbr);
  if (mi < 0) return null;
  return `${mon[2]}-${String(mi + 1).padStart(2, "0")}`;
}

const QUARTER_END_MONTH = {
  "Jan-Mar": "Mar",
  "Apr-Jun": "Jun",
  "Jul-Sep": "Sep",
  "Oct-Dec": "Dec",
};

/** Normalize period text (en/em dashes → ASCII hyphen; collapse whitespace). */
function normalizePeriodLabel(period) {
  return String(period || "")
    .trim()
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ");
}

function parseQuarterPeriod(period) {
  const text = normalizePeriodLabel(period);
  const q = text.match(/^(Jan-Mar|Apr-Jun|Jul-Sep|Oct-Dec)\s+(20\d{2})$/i);
  if (!q) return null;
  const label = Object.keys(QUARTER_END_MONTH).find((k) => k.toLowerCase() === q[1].toLowerCase());
  if (!label) return null;
  return { label, year: q[2] };
}

function parseYtdPeriod(period) {
  const text = normalizePeriodLabel(period);
  // "YTD Oct 2026" (also allow "YTD: Oct 2026")
  const ytd = text.match(/^YTD[:\s]+([A-Za-z]{3})\s+(20\d{2})$/i);
  if (!ytd) return null;
  const mon = ytd[1].charAt(0).toUpperCase() + ytd[1].slice(1).toLowerCase();
  return { mon, year: ytd[2] };
}

/**
 * Training target % for a portal period (annual goal = 100%, FY Apr–Mar).
 *
 * Default / Base vs Latest / YTD: cumulative FY pro-rata → (FY month index ÷ 12) × 100
 *   e.g. Aug → 5/12 × 100 = 41.67%
 *
 * Selected period + monthly label: that month only → (1 ÷ 12) × 100 ≈ 8.33%
 * Selected period + quarterly label: that quarter only → (3 ÷ 12) × 100 = 25%
 *
 * Grain is inferred from the period label when it clearly identifies month/quarter/YTD.
 *
 * @param {string} period  e.g. "Aug 2026", "Apr-Jun 2026", "YTD Aug 2026"
 * @param {{ comparison?: string, grain?: string }} [opts]
 */
export function trainingPeriodTargetPct(period, opts = {}) {
  const comparison = opts.comparison;
  const grainHint = opts.grain || "monthly";
  const selected = comparison === "selected";
  const text = normalizePeriodLabel(period);

  const q = parseQuarterPeriod(text);
  if (q) {
    // Selected period → one quarter's share of the annual 100% (25%).
    if (selected) return (3 / 12) * 100;
    const endYm = periodLabelToYm(`${QUARTER_END_MONTH[q.label]} ${q.year}`);
    if (!endYm) return null;
    return (yearIdx(endYm) / 12) * 100;
  }

  const ytd = parseYtdPeriod(text);
  if (ytd) {
    const endYm = periodLabelToYm(`${ytd.mon} ${ytd.year}`);
    if (!endYm) return null;
    // YTD = cumulative from FY start through end month (same as Base vs Latest pro-rata).
    return (yearIdx(endYm) / 12) * 100;
  }

  const ym = periodLabelToYm(text);
  if (ym) {
    // Selected + monthly grain → one month only; YTD grain with a plain month label → cumulative.
    if (selected && grainHint === "monthly") return (1 / 12) * 100;
    return (yearIdx(ym) / 12) * 100;
  }

  // Last resort: grain is ytd and label embeds a month somewhere (e.g. odd formatting).
  if (grainHint === "ytd") {
    const embedded = text.match(/([A-Za-z]{3})\s+(20\d{2})/);
    if (embedded) {
      const endYm = periodLabelToYm(`${embedded[1]} ${embedded[2]}`);
      if (endYm) return (yearIdx(endYm) / 12) * 100;
    }
  }

  return null;
}

/** Subtitle under the Target KPI card. */
export function trainingPeriodTargetSub(period, targetPct, opts = {}) {
  if (targetPct == null) return period || "";
  const selected = opts.comparison === "selected";
  const text = normalizePeriodLabel(period);
  if (selected && parseQuarterPeriod(text)) {
    return `100% a year · 1/4 for ${period}`;
  }
  if (selected && (opts.grain || "monthly") === "monthly" && periodLabelToYm(text) && !parseYtdPeriod(text)) {
    return `100% a year · 1/12 for ${period}`;
  }
  const ytd = parseYtdPeriod(text);
  if (ytd) {
    return `100% a year · pro-rated through ${ytd.mon} ${ytd.year}`;
  }
  return `100% a year · pro-rated for ${period}`;
}

/** "Oct 2026" → "FY 2026-27". */
export function trainingFyLabel(period) {
  const key = periodLabelToYm(period);
  if (!key) return "";
  const [y, m] = key.split("-").map(Number);
  const startY = m >= 4 ? y : y - 1;
  return `FY ${startY}-${String(startY + 1).slice(2)}`;
}

/**
 * Build FY cumulative % trained points from monthly trend rows.
 * Cumulative num = sum of monthly trained from the start of the series through each month;
 * denominator = that month’s headcount (approved strength).
 */
export function buildCumulativeTrainingTrend(monthlyTrend, seriesKeys = []) {
  let cumNum = 0;
  let cumStateNum = 0;
  const seriesCum = Object.fromEntries((seriesKeys || []).map((k) => [k, 0]));
  let lastDen = 0;
  let lastStateDen = 0;
  const lastSeriesDen = Object.fromEntries((seriesKeys || []).map((k) => [k, 0]));

  return (monthlyTrend || []).map((p) => {
    cumNum += Number(p.num) || 0;
    cumStateNum += Number(p.state_num) || 0;
    const den = Number(p.den) || lastDen || 0;
    const stateDen = Number(p.state_den) || lastStateDen || 0;
    if (Number(p.den) > 0) lastDen = Number(p.den);
    if (Number(p.state_den) > 0) lastStateDen = Number(p.state_den);

    const point = {
      ...p,
      label: p.label || p.period || "",
      month_abbr: String(p.label || p.period || "").match(/^([A-Za-z]{3})/)?.[1]
        || (p.label || p.period || ""),
      rate: den ? (100 * cumNum) / den : (cumNum === 0 ? 0 : null),
      state_rate: stateDen ? (100 * cumStateNum) / stateDen : (cumStateNum === 0 ? 0 : null),
      target: trainingPeriodTargetPct(p.period || p.label),
      _no_data: !(Number(p.den) > 0 || Number(p.num) > 0 || Number(p.state_den) > 0 || Number(p.state_num) > 0),
    };

    for (const key of seriesKeys || []) {
      seriesCum[key] += Number(p[`${key}_num`]) || 0;
      const sDenRaw = Number(p[`${key}_den`]);
      if (sDenRaw > 0) lastSeriesDen[key] = sDenRaw;
      const sDen = sDenRaw || lastSeriesDen[key] || 0;
      point[key] = sDen ? (100 * seriesCum[key]) / sDen : (seriesCum[key] === 0 ? 0 : null);
    }
    return point;
  });
}

/** Count units at/above the period target (% trained). */
export function countUnitsOnTrack(rows, targetPct) {
  if (targetPct == null || !Array.isArray(rows)) return { onTrack: 0, pool: 0 };
  let onTrack = 0;
  let pool = 0;
  for (const r of rows) {
    if (r?.latest_rate == null) continue;
    pool += 1;
    if (r.latest_rate >= targetPct) onTrack += 1;
  }
  return { onTrack, pool };
}

/**
 * YTD totals from year start through month m.
 * @param {object} records
 * @param {string} unit
 * @param {string} month
 * @param {object} [cur] current typed values for month
 */
export function cum(records, unit, month, cur) {
  const s = yStart(month);
  let tr = 0;
  let fd = 0;
  Object.values(records).forEach((r) => {
    if (r.unit === unit && r.month >= s && r.month < month) {
      tr += Number(r.tTrained) || 0;
      fd += Number(r.fDone) || 0;
    }
  });
  const t = cur || records[`${unit}|${month}`] || {};
  tr += Number(t.tTrained) || 0;
  fd += Number(t.fDone) || 0;
  const monthIdx = month ? yearIdx(month) : null;
  return {
    tc: pct(tr, t.tMen),
    fc: pct(fd, t.fTotal),
    /** Raw YTD headcount: earlier submitted months + this month. */
    trainedYtd: tr,
    firingYtd: fd,
    /** Progressive FY/CY target: month index ÷ 12 × 100 (≈ 8.33% per month). */
    tgt: monthIdx == null ? null : (monthIdx / 12) * 100,
    monthIdx,
  };
}

/**
 * Validate training/firing entry (same rules as DISHA_Training_Firing_Form v2.html).
 */
export function validateTraining(values, { range, unit, month, records = {} }) {
  const v = {};
  NUM_FIELDS.forEach((k) => { v[k] = parseNum(values[k]); });

  const bad = new Set();
  const te = [];
  const tw = [];
  const fe = [];
  const fw = [];

  NUM_FIELDS.forEach((k) => {
    const x = v[k];
    if (x != null && (Number.isNaN(x) || x < 0 || !Number.isInteger(x))) bad.add(k);
  });
  if (["tMen", "tCourses", "tTrained", "tTrainers"].some((k) => bad.has(k))) {
    te.push("Enter whole numbers (0 or more) only.");
  }
  if (["fTotal", "fDone"].some((k) => bad.has(k))) {
    fe.push("Enter whole numbers (0 or more) only.");
  }

  const { tMen: M, tCourses: C, tTrained: T, tTrainers: N, fTotal: F, fDone: D } = v;

  if (!te.length) {
    if (T != null && M != null && T > M) {
      te.push("Men trained this month cannot be more than Total No. of Men.");
      bad.add("tTrained");
    }
    if (M === 0) te.push("Total No. of Men cannot be 0.");
    if (T > 0 && C === 0) tw.push("People were trained but 0 courses are entered. Please re-check.");
    if (C > 0 && N === 0) tw.push("Courses were conducted but 0 trainers are entered. Please re-check.");
  }
  if (!fe.length) {
    if (D != null && F != null && D > F) {
      fe.push("Officers and Men who attended firing cannot be more than Total No. of Officers and Men.");
      bad.add("fDone");
    }
    if (F === 0) fe.push("Total No. of Officers and Men cannot be 0.");
  }

  const ok1 = !te.length;
  const ok2 = !fe.length;
  const tp = ok1 ? pct(T, M) : null;
  const fp = ok2 ? pct(D, F) : null;

  // Progressive monthly target only needs the selected month (≈ 8.33% × FY month index).
  // Overall target is the fixed year-end goal of 100% — not a live progress %.
  const hasMonth = !!month;
  const monthIdx = hasMonth ? yearIdx(month) : null;
  const tgt = monthIdx == null ? null : (monthIdx / 12) * 100;
  const overallTgt = hasMonth ? 100 : null;

  const cur = {
    tMen: M,
    tTrained: T != null && !bad.has("tTrained") ? T : 0,
    fTotal: F,
    fDone: D != null && !bad.has("fDone") ? D : 0,
  };

  // YTD uses prior submitted months for the unit when available; otherwise this month alone.
  let trainedYtd = null;
  let firingYtd = null;
  let tc = null;
  let fc = null;
  if (month) {
    const c = unit
      ? cum(records, unit, month, cur)
      : {
        trainedYtd: cur.tTrained,
        firingYtd: cur.fDone,
        tc: pct(T, M),
        fc: pct(D, F),
      };
    trainedYtd = T == null && c.trainedYtd === 0 ? null : c.trainedYtd;
    firingYtd = D == null && c.firingYtd === 0 ? null : c.firingYtd;
    tc = ok1 && M != null ? c.tc : null;
    fc = ok2 && F != null ? c.fc : null;
  }

  /** Expected trained headcount by this month, when total men is known. */
  const tgtCount = hasMonth && M != null && !bad.has("tMen") && Number.isInteger(M)
    ? Math.round((M * (monthIdx || 0)) / 12)
    : null;
  const overallCount = hasMonth && M != null && !bad.has("tMen") && Number.isInteger(M) ? M : null;

  if (tc > 100) {
    tw.push(`Year-to-date trained is ${fmtPct(tc)}, more than Total No. of Men. Please re-check this and earlier months.`);
  }
  if (fc > 100) {
    fw.push(`Year-to-date firing is ${fmtPct(fc)}, more than Total No. of Officers and Men. Please re-check this and earlier months.`);
  }

  const filled = NUM_FIELDS.every((k) => v[k] != null) && !!range && !!unit && !!month;
  const hasErr = !ok1 || !ok2;

  return {
    values: v,
    tp,
    fp,
    tc,
    fc,
    trainedYtd,
    firingYtd,
    tgt,
    overallTgt,
    tgtCount,
    overallCount,
    monthIdx,
    trainingErrors: te,
    trainingWarnings: tw,
    firingErrors: fe,
    firingWarnings: fw,
    bad,
    ok: filled && !hasErr,
    filled,
    hasErr,
  };
}
