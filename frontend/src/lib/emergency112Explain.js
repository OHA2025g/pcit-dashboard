/**
 * Filter / toggle-aware 112 explanations for KPI and chart (i) buttons.
 * Rebuilds description, formula, and live example from the same inputs as the UI.
 */

import { fmt, fmtInt, fmtDuration } from "@/lib/format";
import { steppedPctYMax } from "@/lib/pctYDomain";

function periodScope({ showBaseCompare, base, latest }) {
  if (showBaseCompare) {
    return base && latest ? `Base ${base} → Latest ${latest}` : "Base vs Latest";
  }
  return latest || base ? `Selected period ${latest || base}` : "Selected period";
}

function yAxisNote(dataMax) {
  const yMax = steppedPctYMax(dataMax ?? 0);
  return `Y-axis 0–${yMax} (steps: ≤24→25, >24→40, >36→60, >56→100; current data max ${fmt(dataMax ?? 0)}%).`;
}

export function e112ActionableFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  latestActionable,
  baseActionable,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description: showBaseCompare
      ? `Actionable calls for ${who} in the latest period (large number) vs base period (subtitle). ${periodScope({ showBaseCompare, base, latest })}.`
      : `Actionable calls for ${who} in the selected period. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare ? "Latest Σ actionable · Base Σ actionable" : "Σ actionable",
    example: showBaseCompare
      ? `Latest ${fmtInt(latestActionable)} · Base ${fmtInt(baseActionable)}`
      : `${fmtInt(latestActionable)}`,
  };
}

export function e112ResponseTimeFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  latestSec,
  baseSec,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} average response time for latest vs base (lower is better). ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} average response time for the selected period (lower is better). ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Avg(total response time)",
    example: showBaseCompare
      ? `Latest ${fmtDuration(latestSec)} · Base ${fmtDuration(baseSec)}`
      : `${fmtDuration(latestSec)}`,
  };
}

export function e112ClosureFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  latestRate,
  latestClosed,
  latestActionable,
  baseRate,
  baseClosed,
  baseActionable,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} share of events closed within 100m for latest vs base. ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} share of events closed within 100m for the selected period. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest (Σ closed ≤100m ÷ Σ actionable) × 100\nBase (Σ closed ≤100m ÷ Σ actionable) × 100"
      : "(Σ closed ≤100m ÷ Σ actionable) × 100",
    example: showBaseCompare
      ? `Latest ${fmt(latestRate)}% (${fmtInt(latestClosed)} ÷ ${fmtInt(latestActionable)}) · Base ${fmt(baseRate)}% (${fmtInt(baseClosed)} ÷ ${fmtInt(baseActionable)})`
      : `${fmt(latestRate)}% (${fmtInt(latestClosed)} ÷ ${fmtInt(latestActionable)})`,
  };
}

export function e112TimeImprovementFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  pct,
  latestSec,
  baseSec,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description:
      `Percent reduction in ${who.toLowerCase()} average response time from base to latest. Positive = faster. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "(Base time − Latest time) ÷ Base time × 100",
    example: pct == null
      ? "No base/latest time"
      : `(${fmtDuration(baseSec)} − ${fmtDuration(latestSec)}) ÷ base = ${fmt(pct)}%`,
  };
}

export function e112FastestUnitFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  unit,
  sec,
}) {
  const where = scope === "selection" ? "within the current selection" : "statewide";
  return {
    description: `Unit with the lowest average response time in the ${showBaseCompare ? "latest" : "selected"} period ${where}. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: scope === "selection"
      ? "argmin(unit response time in selection)"
      : "argmin(unit response time)",
    example: unit ? `${unit} · ${fmtDuration(sec)}` : "No units with response time",
  };
}

export function e112SlowestUnitFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  unit,
  sec,
}) {
  const where = scope === "selection" ? "within the current selection" : "statewide";
  return {
    description: `Unit with the highest average response time in the ${showBaseCompare ? "latest" : "selected"} period ${where}. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: scope === "selection"
      ? "argmax(unit response time in selection)"
      : "argmax(unit response time)",
    example: unit ? `${unit} · ${fmtDuration(sec)}` : "No units with response time",
  };
}

export function e112MhScoreFormula({
  showBaseCompare,
  base,
  latest,
  score,
}) {
  return {
    description:
      `Mean of unit overall scores across score-eligible 112 units. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression:
      "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement)",
    example: score == null
      ? "No scored units"
      : `Avg overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function e112SelectionScoreFormula({
  isSingle,
  showBaseCompare,
  base,
  latest,
  score,
}) {
  return {
    description: isSingle
      ? `Overall score for the selected unit. ${periodScope({ showBaseCompare, base, latest })}.`
      : `Mean of unit overall scores for scored units in the current selection. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: isSingle
      ? "Unit overall score\nOverall = (perf weight × performance) + (improvement weight × improvement)"
      : "Avg(unit overall score in selection)",
    example: score == null
      ? "No scored units in selection"
      : `Overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function e112UnitsFasterFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  fasterCount,
  scoredCount,
  slowerCount,
  benchmarkSec,
}) {
  const who = scope === "selection" ? "in the current selection" : "statewide";
  return {
    description: showBaseCompare
      ? `Count of units ${who} whose average response time improved (time improvement % > 0) versus base. ${periodScope({ showBaseCompare, base, latest })}.`
      : scope === "selection"
        ? `Count of units in the current selection whose average response time is strictly faster (lower) than the selection average. ${periodScope({ showBaseCompare, base, latest })}.`
        : `Count of statewide units whose average response time is strictly faster (lower) than the Maharashtra average. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Count(time improvement % > 0)"
      : (scope === "selection"
        ? "Count(unit response time < selection avg response time)"
        : "Count(unit response time < Maharashtra avg response time)"),
    example: scoredCount == null
      ? "No comparable units"
      : (showBaseCompare
        ? `${fmtInt(fasterCount)} faster · ${fmtInt(slowerCount ?? 0)} slower of ${fmtInt(scoredCount)}`
        : `${fmtInt(fasterCount)} of ${fmtInt(scoredCount)} faster than ${fmtDuration(benchmarkSec)}`),
  };
}

export function e112RankFormula({
  showBaseCompare,
  base,
  latest,
  rank,
  poolSize,
  rangeRank,
  rangeName,
  timeMove,
}) {
  return {
    description:
      `Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in response-time rank vs the base period. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Rank by overall score among scored units\nTime-rank move = base time-rank − latest time-rank",
    example:
      `#${rank} of ${fmtInt(poolSize)}`
      + (rangeRank != null ? ` · #${rangeRank} in ${rangeName || "range"}` : "")
      + (timeMove == null
        ? ""
        : ` · time rank ${timeMove > 0 ? `▲${timeMove}` : timeMove < 0 ? `▼${-timeMove}` : "="}`),
  };
}

export function e112BestWorstRankFormula({
  showBaseCompare,
  base,
  latest,
  bestRank,
  worstRank,
  scoredCount,
}) {
  return {
    description:
      `Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "min(rank), max(rank) over selected scored units",
    example: `#${bestRank} — #${worstRank} · ${fmtInt(scoredCount)} scored units`,
  };
}

/**
 * Trend chart: Response time | ≤100m % | Volumes × Month/Quarter × Base/Selected.
 */
export function buildE112TrendExplain({
  title,
  trendView,
  grainLabel,
  showBaseCompare,
  base,
  latest,
  hasOverlaySeries,
  hasUnitSeries,
  hasRangeSeries,
  yDomainMax,
  dataMax,
  mhLatestSec,
  mhLatestClosure,
}) {
  const shade = showBaseCompare
    ? "Shaded bands: Base (beige) and Latest (blue-grey)."
    : "Shaded band: single Selected label for the chosen period when Selected period mode is active.";
  const series = hasOverlaySeries
    ? `Solid lines = selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")}; dashed orange = Maharashtra.`
    : "Solid line = Maharashtra (or current selection); dashed orange = Maharashtra when a unit/range is selected.";

  if (trendView === "volumes") {
    return {
      title: title || "Call Volumes",
      description:
        `${grainLabel} volume bars (Actionable / Responded) under the current filters. `
        + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
        + `${periodScope({ showBaseCompare, base, latest })}.`,
      expression: "Bars = period counts\nActionable · Responded\nGrain = Month | Quarter",
      example: `${periodScope({ showBaseCompare, base, latest })} · ${grainLabel} grain.`,
      steps: [
        "Toggle Response time / ≤100m % / Volumes to change the chart and this explanation.",
        "Month | Quarter only changes how periods are bucketed.",
        shade,
      ],
    };
  }

  if (trendView === "closure") {
    return {
      title: title || "Closures Within 100m",
      description:
        `${grainLabel} ≤100m % trend under the current filters. `
        + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
        + `${periodScope({ showBaseCompare, base, latest })}.`,
      expression: `≤100m % = 100 × closed ≤100m ÷ actionable\nGrain = ${grainLabel}\n${yAxisNote(dataMax)}`,
      example:
        (mhLatestClosure == null ? "—" : `Maharashtra ≤100m ${fmt(mhLatestClosure)}%`)
        + `. Y max on chart = ${yDomainMax}.`,
      steps: [
        series,
        shade,
        "Toggle Response time / ≤100m % / Volumes to change the plotted metric and this explanation.",
        "Month | Quarter only changes how periods are bucketed; formulas stay the same.",
      ],
    };
  }

  return {
    title: title || "Response Time Trend",
    description:
      `${grainLabel} average response time (minutes) under the current filters. Lower is better. `
      + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: `mean minutes = Avg(total response time) ÷ 60\nGrain = ${grainLabel}\nY-axis pads above data max (minutes)`,
    example:
      (mhLatestSec == null ? "—" : `Maharashtra avg ${fmtDuration(mhLatestSec)}`)
      + `. Y max on chart = ${yDomainMax} min.`,
    steps: [
      series,
      shade,
      "Toggle Response time / ≤100m % / Volumes to change the plotted metric and this explanation.",
      "Month | Quarter only changes how periods are bucketed; formulas stay the same.",
    ],
  };
}

/**
 * ChartsPanel 112 chart (i).
 */
export function buildE112PanelChartExplain({
  def,
  chartId,
  title,
  byRange,
  compareMode,
  filterLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraTime,
  maharashtraTimeImprovement,
}) {
  if (!def) return null;
  const scope = byRange ? "range" : "unit";
  const period = filterLabel || (compareMode ? "Base → Latest" : "Selected period");
  const id = def.id || chartId;
  const isImprove = chartId === "improvement_tabs";
  const isRanked = chartId === "every_unit_ranked";

  const mhBits = [
    maharashtraScore != null ? `MH overall ${fmt(maharashtraScore)}` : null,
    maharashtraRate != null ? `MH ≤100m ${fmt(maharashtraRate)}%` : null,
    maharashtraTime != null ? `MH time ${fmtDuration(maharashtraTime)}` : null,
    maharashtraTimeImprovement != null
      ? `MH time imp ${maharashtraTimeImprovement >= 0 ? "+" : ""}${fmt(maharashtraTimeImprovement)}%`
      : null,
  ].filter(Boolean).join(" · ");

  const commonSteps = [
    `Grouping = by ${scope} (Range | Unit switch).`,
    `Period filter = ${period}.`,
    compareMode
      ? "Comparison = Base vs Latest (compare-only tabs visible)."
      : "Comparison = Selected period (Base vs Latest / time-improvement tabs hidden).",
    mhBits ? `Live Maharashtra ticks: ${mhBits}.` : "Maharashtra reference line uses statewide figures for the active metric.",
  ];

  if (id === "response_time" && isImprove) {
    return {
      title: title || def.title,
      description: `Average response time by ${scope}: base vs latest (lower is better). ${period}.`,
      expression: "Avg(total response time) shown as mm:ss\nSorted fastest first",
      example: maharashtraTime == null ? "—" : `MH time ${fmtDuration(maharashtraTime)}`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "closed_100m") {
    return {
      title: title || def.title,
      description: `≤100m event counts by ${scope}: base vs latest. ${period}.`,
      expression: "Bars = closed ≤100m event counts\nTooltip also shows ≤100m %",
      example: maharashtraRate == null ? "—" : `MH ≤100m ${fmt(maharashtraRate)}%`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "components") {
    return {
      title: title || def.title,
      description: `Latest-period response time components by ${scope} (CO + DO + MDT). ${period}.`,
      expression: "Stack = CO (call handling) + DO (dispatch) + MDT (travel)\nDuration axis · fastest total first",
      example: maharashtraTime == null ? "—" : `MH total ${fmtDuration(maharashtraTime)}`,
      steps: commonSteps,
    };
  }
  if (id === "score") {
    return {
      title: title || def.title,
      description: `Overall 112 score ranking by ${scope}. ${period}.`,
      expression:
        "overall = (perf weight × performance) + (improvement weight × improvement)\nY-axis fixed 0–100",
      example: maharashtraScore == null ? "—" : `MH overall ${fmt(maharashtraScore)}`,
      steps: commonSteps,
    };
  }
  if (id === "response_time" && isRanked) {
    return {
      title: title || def.title,
      description: `Response time ranking by ${scope} (lower is better). ${period}.`,
      expression: "latest_total_sec as mm:ss\nSorted fastest first",
      example: maharashtraTime == null ? "—" : `MH time ${fmtDuration(maharashtraTime)}`,
      steps: commonSteps,
    };
  }
  if (id === "closure") {
    return {
      title: title || def.title,
      description: `≤100m % ranking by ${scope}, high → low. ${period}.`,
      expression: `≤100m % = 100 × closed ≤100m ÷ actionable\n${yAxisNote(maharashtraRate)}`,
      example: maharashtraRate == null ? "—" : `MH ≤100m ${fmt(maharashtraRate)}%`,
      steps: commonSteps,
    };
  }
  if (id === "time_imp") {
    return {
      title: title || def.title,
      description: `Time improvement % ranking by ${scope} (% faster vs base). ${period}.`,
      expression: "time_improvement % = (Base time − Latest time) ÷ Base time × 100",
      example: maharashtraTimeImprovement == null
        ? "—"
        : `MH time imp ${maharashtraTimeImprovement >= 0 ? "+" : ""}${fmt(maharashtraTimeImprovement)}%`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }

  if (def.explain) {
    return {
      ...def.explain,
      title: title || def.title || def.label,
      steps: [...(def.explain.steps || []), ...commonSteps],
    };
  }
  return {
    title: title || def.title || def.label,
    description: def.unit || "112 chart for the current filters.",
    expression: (def.keys || []).map(([k, label]) => `${label} ← ${k}`).join("\n") || "See table for fields.",
    steps: commonSteps,
  };
}

/** Hierarchy compare for 112 (Score | Response time | ≤100m % | Time Improvement). */
export function buildE112HierarchyExplain({
  metric,
  mode,
  compareMode,
  periodLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraTime,
  maharashtraTimeImprovement,
}) {
  const period = periodLabel || (compareMode ? "Base → Latest" : "Selected period");
  const grouping = mode === "unit"
    ? "Bars: selected unit · its range · Maharashtra"
    : "Bars: selected range · Maharashtra";

  const byMetric = {
    score: {
      label: "Overall Score",
      expression:
        "overall = (perf weight × performance) + (improvement weight × improvement)\nY-axis 0–100 (score)",
      example: maharashtraScore == null ? "—" : `Maharashtra score ${fmt(maharashtraScore)}`,
      note: "Uses Overall Score metric toggle.",
    },
    resp_time: {
      label: "Response time",
      expression: "Avg(total response time) as mm:ss · lower is better",
      example: maharashtraTime == null ? "—" : `Maharashtra time ${fmtDuration(maharashtraTime)}`,
      note: "Uses Response time metric toggle.",
    },
    rate: {
      label: "≤100m %",
      expression: "≤100m % = 100 × closed ≤100m ÷ actionable\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `Maharashtra ≤100m ${fmt(maharashtraRate)}%`,
      note: "Uses ≤100m % metric toggle.",
    },
    time_imp: {
      label: "Time Improvement",
      expression: "time_improvement % = (Base time − Latest time) ÷ Base time × 100",
      example: maharashtraTimeImprovement == null
        ? "—"
        : `Maharashtra time imp ${maharashtraTimeImprovement >= 0 ? "+" : ""}${fmt(maharashtraTimeImprovement)}%`,
      note: "Only meaningful under Base vs Latest; hidden in Selected period.",
    },
  };

  const m = byMetric[metric] || byMetric.score;
  return {
    title: mode === "unit" ? "Unit Vs Its Range Vs Maharashtra" : "Range Vs Maharashtra",
    description:
      `112 hierarchy comparison on ${m.label}. Period = ${period}. `
      + "Active metric toggle drives which values are plotted and which formula this dialog shows.",
    expression: m.expression,
    example: m.example,
    steps: [
      grouping,
      m.note,
      compareMode
        ? "Comparison = Base vs Latest (Time Improvement available when periods differ)."
        : "Comparison = Selected period (Time Improvement may be unavailable).",
      "Click a bar group to remove that unit/range from the filter selection.",
    ],
  };
}
