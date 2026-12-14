/** Portal-wide default: Base is ~6 months before Latest. */
export const DEFAULT_BASE_LAG_MONTHS = 6;

/** Steps back from Latest ≈ 6 calendar months for a period grain. */
export function defaultBaseSteps(grain) {
  const g = grain || "monthly";
  if (g === "monthly" || g === "ytd") return DEFAULT_BASE_LAG_MONTHS;
  if (g === "quarterly") return Math.max(1, Math.floor(DEFAULT_BASE_LAG_MONTHS / 3));
  if (g === "half_yearly" || g === "yearly") return 1;
  return DEFAULT_BASE_LAG_MONTHS;
}

/**
 * Default Base → Latest window (~6 months on monthly series).
 * Falls back to earliest available period when history is shorter.
 */
export function defaultPeriodWindow(periods, grain) {
  const list = periods || [];
  if (!list.length) return { base: null, latest: null };
  if (list.length === 1) return { base: list[0], latest: list[0] };
  const latest = list[list.length - 1];
  const steps = defaultBaseSteps(grain);
  const baseIdx = Math.max(0, list.length - 1 - steps);
  return { base: list[baseIdx], latest };
}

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

/** "Jan 2024" → "Q1 2024"; non-month labels return null. */
export function monthToQuarterLabel(period) {
  if (!period) return null;
  const mon = String(period).trim().match(/^([A-Za-z]{3})\s+(20\d{2})$/);
  if (!mon) return null;
  const m = MONTHS.indexOf(mon[1]);
  if (m < 0) return null;
  return `Q${Math.floor(m / 3) + 1} ${mon[2]}`;
}

/**
 * Roll monthly trend rows into calendar quarters.
 * Conviction: volumes sum trials/convicted; rates recomputed.
 * Timeliness: volumes sum registered/within/beyond; rates recomputed.
 * Cyber Crime: volumes sum registered/detected and fraud/freeze/recover amounts; rates recomputed.
 * HSP: volumes sum accidents/killed/injured (+ state and overlay series); ratios recomputed.
 * Optional `seriesKeys` (e.g. ["s0","s1"]) keep per-unit / per-range rates.
 * Non-month rows pass through unchanged.
 */
export function aggregateTrendByQuarter(points, seriesKeys = []) {
  const groups = new Map();
  const order = [];
  for (const p of points || []) {
    const src = p.period || p.label || "";
    const key = monthToQuarterLabel(src) || src;
    if (!key) continue;
    if (!groups.has(key)) {
      order.push(key);
      groups.set(key, []);
    }
    groups.get(key).push(p);
  }
  const keys = Array.isArray(seriesKeys) ? seriesKeys.filter(Boolean) : [];
  return order.map((key) => {
    const rows = groups.get(key) || [];
    const is112 = rows.some((r) => r.mean_minutes != null || r.mean_sec != null || r.actionable != null);
    // Cyber rows also carry `registered`. Check cyber fields before the timeliness branch,
    // which otherwise drops detection / freeze / recovery rates from the quarterly series.
    const isCyber = rows.some((r) => (
      r.detection_pct != null || r.freeze_pct != null || r.recovery_pct != null
      || r.state_detection_pct != null || r.state_freeze_pct != null || r.state_recovery_pct != null
      || r.detected != null || r.fraud_amt != null || r.freeze_amt != null || r.recover_amt != null
    ));
    const isTimeliness = !isCyber && rows.some((r) => r.registered != null || r.within != null || r.beyond != null);

    if (is112) {
      const avgField = (field) => {
        const vals = rows.map((r) => r[field]).filter((v) => v != null && !Number.isNaN(Number(v)));
        if (!vals.length) return null;
        return vals.reduce((s, v) => s + Number(v), 0) / vals.length;
      };
      const actionable = rows.reduce((s, r) => s + (Number(r.actionable) || 0), 0);
      const responded = rows.reduce((s, r) => s + (Number(r.responded) || 0), 0);
      const closed_100m = rows.reduce((s, r) => s + (Number(r.closed_100m) || 0), 0);
      const mean_minutes = avgField("mean_minutes");
      const mean_sec = avgField("mean_sec");
      const state_minutes = avgField("state_minutes");
      const out = {
        period: key,
        label: key,
        actionable,
        responded,
        closed_100m,
        mean_minutes: mean_minutes ?? (mean_sec == null ? null : mean_sec / 60.0),
        mean_sec,
        state_minutes,
        closure_rate: actionable > 0 ? (100 * closed_100m) / actionable : avgField("closure_rate"),
        state_closure_rate: avgField("state_closure_rate"),
        co_minutes: avgField("co_minutes"),
        do_minutes: avgField("do_minutes"),
        mdt_minutes: avgField("mdt_minutes"),
      };
      for (const sk of keys) {
        out[sk] = avgField(sk);
        out[`${sk}_sec`] = avgField(`${sk}_sec`);
        out[`${sk}_closure`] = avgField(`${sk}_closure`);
      }
      return out;
    }

    if (isTimeliness) {
      const registered = rows.reduce((s, r) => s + (Number(r.registered) || 0), 0);
      const within = rows.reduce((s, r) => s + (Number(r.within) || 0), 0);
      const beyond = rows.reduce((s, r) => s + (Number(r.beyond) || 0), 0);
      const rate = registered > 0 ? (100 * within) / registered : null;
      const beyond_rate = registered > 0 ? (100 * beyond) / registered : null;
      const weightedState = (field) => {
        let weighted = 0;
        let weight = 0;
        for (const r of rows) {
          if (r[field] == null || Number.isNaN(Number(r[field]))) continue;
          const w = Number(r.registered) || 0;
          if (w > 0) {
            weighted += Number(r[field]) * w;
            weight += w;
          } else {
            weighted += Number(r[field]);
            weight += 1;
          }
        }
        return weight > 0 ? weighted / weight : null;
      };
      const out = {
        period: key,
        label: key,
        registered,
        within,
        beyond,
        rate,
        beyond_rate,
        state_rate: weightedState("state_rate"),
        state_beyond_rate: weightedState("state_beyond_rate"),
      };
      for (const sk of keys) {
        const reg = rows.reduce((s, r) => s + (Number(r[`${sk}_registered`]) || 0), 0);
        const win = rows.reduce((s, r) => s + (Number(r[`${sk}_within`]) || 0), 0);
        const late = rows.reduce((s, r) => s + (Number(r[`${sk}_beyond_count`]) || 0), 0);
        out[`${sk}_registered`] = reg;
        out[`${sk}_within`] = win;
        out[`${sk}_beyond_count`] = late;
        out[sk] = reg > 0 ? (100 * win) / reg : null;
        out[`${sk}_beyond`] = reg > 0 ? (100 * late) / reg : null;
      }
      return out;
    }

    if (isCyber) {
      const sumField = (field) => rows.reduce((s, r) => s + (Number(r[field]) || 0), 0);
      const weightedRate = (pctField, weightField) => {
        let weighted = 0;
        let weight = 0;
        for (const r of rows) {
          if (r[pctField] == null || Number.isNaN(Number(r[pctField]))) continue;
          const w = Number(r[weightField]) || 0;
          if (w > 0) {
            weighted += Number(r[pctField]) * w;
            weight += w;
          } else {
            weighted += Number(r[pctField]);
            weight += 1;
          }
        }
        return weight > 0 ? weighted / weight : null;
      };
      const registered = sumField("registered");
      const detected = sumField("detected");
      const arrested = sumField("arrested");
      const fraud_amt = sumField("fraud_amt");
      const freeze_amt = sumField("freeze_amt");
      const recover_amt = sumField("recover_amt");
      const state_registered = sumField("state_registered");
      const state_detected = sumField("state_detected");
      const state_fraud = sumField("state_fraud_amt");
      const state_freeze = sumField("state_freeze_amt");
      const state_recover = sumField("state_recover_amt");
      const state_fraud_amt = state_fraud;
      const state_freeze_amt = state_freeze;
      const state_recover_amt = state_recover;
      const out = {
        period: key,
        label: key,
        registered,
        detected,
        arrested,
        fraud_amt,
        freeze_amt,
        recover_amt,
        detection_pct: registered > 0 ? (100 * detected) / registered : null,
        freeze_pct: fraud_amt > 0 ? (100 * freeze_amt) / fraud_amt : null,
        recovery_pct: fraud_amt > 0 ? (100 * recover_amt) / fraud_amt : null,
        state_registered,
        state_detected,
        state_fraud_amt,
        state_freeze_amt,
        state_recover_amt,
        state_detection_pct: state_registered > 0
          ? (100 * state_detected) / state_registered
          : weightedRate("state_detection_pct", "state_registered"),
        state_freeze_pct: state_fraud > 0
          ? (100 * state_freeze) / state_fraud
          : weightedRate("state_freeze_pct", "state_fraud_amt"),
        state_recovery_pct: state_fraud > 0
          ? (100 * state_recover) / state_fraud
          : weightedRate("state_recovery_pct", "state_fraud_amt"),
      };
      for (const sk of keys) {
        const reg = sumField(`${sk}_registered`);
        // Overlay series store rate values on the key itself for detection; recompute when volumes exist.
        if (reg > 0) {
          // Not available as volumes on overlays — keep weighted average of rate keys.
        }
        const vals = rows.map((r) => r[sk]).filter((v) => v != null && !Number.isNaN(Number(v)));
        out[sk] = vals.length ? vals.reduce((s, v) => s + Number(v), 0) / vals.length : null;
        const fz = rows.map((r) => r[`${sk}_freeze`]).filter((v) => v != null && !Number.isNaN(Number(v)));
        out[`${sk}_freeze`] = fz.length ? fz.reduce((s, v) => s + Number(v), 0) / fz.length : null;
        const rc = rows.map((r) => r[`${sk}_recovery`]).filter((v) => v != null && !Number.isNaN(Number(v)));
        out[`${sk}_recovery`] = rc.length ? rc.reduce((s, v) => s + Number(v), 0) / rc.length : null;
      }
      return out;
    }

    const isHsp = rows.some((r) => (
      r.accidents != null || r.killed != null || r.injured != null || r.state_accidents != null
    ));
    if (isHsp) {
      const sumField = (field) => rows.reduce((s, r) => s + (Number(r[field]) || 0), 0);
      const accidents = sumField("accidents");
      const killed = sumField("killed");
      const injured = sumField("injured");
      const state_accidents = sumField("state_accidents");
      const state_killed = sumField("state_killed");
      const state_injured = sumField("state_injured");
      const out = {
        period: key,
        label: key,
        accidents,
        killed,
        injured,
        fatality_per_100: accidents > 0 ? (100 * killed) / accidents : null,
        state_accidents,
        state_killed,
        state_injured,
        state_fatality_per_100: state_accidents > 0 ? (100 * state_killed) / state_accidents : null,
      };
      for (const sk of keys) {
        const a = sumField(sk);
        const k = sumField(`${sk}_killed`);
        const i = sumField(`${sk}_injured`);
        out[sk] = a;
        out[`${sk}_killed`] = k;
        out[`${sk}_injured`] = i;
        out[`${sk}_fatality`] = a > 0 ? (100 * k) / a : null;
      }
      return out;
    }

    // Training / ANTF-style rate: sum attendances (num), max approved strength (den).
    const isTrainingRate = rows.some((r) => (
      (r.den != null || r.num != null) && r.trials == null && r.registered == null
    ));
    if (isTrainingRate) {
      const sumField = (field) => rows.reduce((s, r) => s + (Number(r[field]) || 0), 0);
      const maxField = (field) => Math.max(0, ...rows.map((r) => Number(r[field]) || 0));
      const num = sumField("num");
      const den = maxField("den");
      const stateNum = sumField("state_num");
      const stateDen = maxField("state_den");
      const out = {
        period: key,
        label: key,
        num,
        den,
        beyond: sumField("beyond"),
        rate: den > 0 ? (100 * num) / den : null,
        state_num: stateNum,
        state_den: stateDen,
        state_rate: stateDen > 0 ? (100 * stateNum) / stateDen : null,
      };
      for (const sk of keys) {
        const sNum = sumField(`${sk}_num`);
        const sDen = maxField(`${sk}_den`);
        out[`${sk}_num`] = sNum;
        out[`${sk}_den`] = sDen;
        out[`${sk}_beyond`] = sumField(`${sk}_beyond`);
        out[sk] = sDen > 0 ? (100 * sNum) / sDen : null;
      }
      return out;
    }

    const trials = rows.reduce((s, r) => s + (Number(r.trials) || 0), 0);
    const convicted = rows.reduce((s, r) => s + (Number(r.convicted) || 0), 0);
    const rate = trials > 0 ? (100 * convicted) / trials : null;
    let stateWeighted = 0;
    let stateWeight = 0;
    for (const r of rows) {
      if (r.state_rate == null || Number.isNaN(Number(r.state_rate))) continue;
      const w = Number(r.trials) || 0;
      if (w > 0) {
        stateWeighted += Number(r.state_rate) * w;
        stateWeight += w;
      } else {
        stateWeighted += Number(r.state_rate);
        stateWeight += 1;
      }
    }
    const out = {
      period: key,
      label: key,
      trials,
      convicted,
      rate,
      state_rate: stateWeight > 0 ? stateWeighted / stateWeight : null,
    };
    for (const sk of keys) {
      const t = rows.reduce((s, r) => s + (Number(r[`${sk}_trials`]) || 0), 0);
      const c = rows.reduce((s, r) => s + (Number(r[`${sk}_convicted`]) || 0), 0);
      out[`${sk}_trials`] = t;
      out[`${sk}_convicted`] = c;
      out[sk] = t > 0 ? (100 * c) / t : null;
    }
    return out;
  });
}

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
  // Same-year month span: "Jan-Jun 2025", "Apr–Sep 2025", "Jan-Mar 2026"
  const range = text.match(/^([A-Za-z]{3})[–-]([A-Za-z]{3})\s+(20\d{2})$/);
  if (range) {
    const a = MONTHS.indexOf(range[1]);
    const b = MONTHS.indexOf(range[2]);
    const y = Number(range[3]);
    if (a < 0 || b < 0) return null;
    return { start: y * 12 + a, end: y * 12 + b };
  }
  // Cross-year month span: "Oct 2025–Mar 2026"
  const cross = text.match(/^([A-Za-z]{3})\s+(20\d{2})[–-]([A-Za-z]{3})\s+(20\d{2})$/);
  if (cross) {
    const a = MONTHS.indexOf(cross[1]);
    const y1 = Number(cross[2]);
    const b = MONTHS.indexOf(cross[3]);
    const y2 = Number(cross[4]);
    if (a < 0 || b < 0) return null;
    return { start: y1 * 12 + a, end: y2 * 12 + b };
  }
  const quarter = text.match(/^Q([1-4])\s+(20\d{2})$/);
  if (quarter) {
    const q = Number(quarter[1]) - 1;
    const y = Number(quarter[2]);
    return { start: y * 12 + q * 3, end: y * 12 + q * 3 + 2 };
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

/**
 * Keep trend points that fall inside the filter Base→Latest window.
 * Grain-aware via periodSpan (month / quarter / half / year / YTD).
 * Falls back to exact period-label index match when spans are unavailable.
 */
export function sliceTrendByWindow(points, baseLabel, latestLabel) {
  const list = points || [];
  if (!list.length) return [];
  if (!baseLabel && !latestLabel) return list;

  const baseSpan = periodSpan(baseLabel);
  const latestSpan = periodSpan(latestLabel);
  if (baseSpan || latestSpan) {
    const windowStart = Math.min(
      baseSpan?.start ?? latestSpan.start,
      latestSpan?.start ?? baseSpan.start,
    );
    const windowEnd = Math.max(
      baseSpan?.end ?? latestSpan.end,
      latestSpan?.end ?? baseSpan.end,
    );
    const hits = list.filter((p) => {
      const span = periodSpan(p.period || p.label);
      return span && span.start <= windowEnd && span.end >= windowStart;
    });
    if (hits.length) return hits;
  }

  const labels = list.map((p) => p.period || p.label);
  let lo = baseLabel ? labels.indexOf(baseLabel) : 0;
  let hi = latestLabel ? labels.indexOf(latestLabel) : labels.length - 1;
  if (lo < 0) lo = 0;
  if (hi < 0) hi = labels.length - 1;
  if (lo > hi) [lo, hi] = [hi, lo];
  return list.slice(lo, hi + 1);
}
