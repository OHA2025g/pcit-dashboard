/**
 * Filter / toggle-aware 60-90 Charge Sheet explanations for KPI and chart (i) buttons.
 * Rebuilds description, formula, and live example from the same inputs as the UI.
 */

import { fmt, fmtInt } from "@/lib/format";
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

function typeNote(caseType) {
  return caseType ? ` Case type = ${caseType}.` : "";
}

export function timelinessRegisteredFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  caseType,
  latestRegistered,
  baseRegistered,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description: showBaseCompare
      ? `Registered cases for ${who} in the latest period (large number) vs base period (subtitle).${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `Registered cases for ${who} in the selected period.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare ? "Latest Σ registered · Base Σ registered" : "Σ registered",
    example: showBaseCompare
      ? `Latest ${fmtInt(latestRegistered)} · Base ${fmtInt(baseRegistered)}`
      : `${fmtInt(latestRegistered)}`,
  };
}

export function timelinessWithinFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  caseType,
  latestWithin,
  baseWithin,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description: showBaseCompare
      ? `Within-Time chargesheets for ${who} in the latest period (large number) vs base period (subtitle).${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `Within-Time chargesheets for ${who} in the selected period.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare ? "Latest Σ within · Base Σ within" : "Σ within",
    example: showBaseCompare
      ? `Latest ${fmtInt(latestWithin)} · Base ${fmtInt(baseWithin)}`
      : `${fmtInt(latestWithin)}`,
  };
}

export function timelinessRateFormula({
  scope = "statewide",
  isSingle = false,
  showBaseCompare,
  base,
  latest,
  caseType,
  latestRate,
  latestWithin,
  latestRegistered,
  baseRate,
  baseWithin,
  baseRegistered,
}) {
  const who = scope === "selection"
    ? (isSingle ? "Selected unit" : "Selection")
    : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} Within-Time rate for latest vs base. Rate = within ÷ registered × 100.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} Within-Time rate for the selected period. Rate = within ÷ registered × 100.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest (Within ÷ Registered) × 100\nBase (Within ÷ Registered) × 100"
      : "(Within ÷ Registered) × 100",
    example: showBaseCompare
      ? `Latest ${fmt(latestRate)}% (${fmtInt(latestWithin)} ÷ ${fmtInt(latestRegistered)}) · Base ${fmt(baseRate)}% (${fmtInt(baseWithin)} ÷ ${fmtInt(baseRegistered)})`
      : `${fmt(latestRate)}% (${fmtInt(latestWithin)} ÷ ${fmtInt(latestRegistered)})`,
  };
}

export function timelinessChangeFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  caseType,
  latestRate,
  baseRate,
  gapToState,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description:
      `${who} latest Within-Time rate minus base rate (percentage points).${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`
      + (scope === "selection"
        ? " Subtitle gap = selection latest − statewide latest."
        : " pp = absolute difference between two rates, not percent-of-percent."),
    expression: scope === "selection"
      ? "Latest − Base · Gap = Selection − State"
      : "Latest − Base",
    example: gapToState == null
      ? `${fmt(latestRate)}% − ${fmt(baseRate)}%`
      : `${fmt(latestRate)}% − ${fmt(baseRate)}% · gap ${gapToState >= 0 ? "+" : ""}${fmt(gapToState)} pp`,
  };
}

export function timelinessBestUnitFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  caseType,
  unit,
  rate,
}) {
  const where = scope === "selection" ? "within the current selection" : "statewide";
  return {
    description: `Unit with the highest Within-Time rate in the ${showBaseCompare ? "latest" : "selected"} period ${where}.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: scope === "selection"
      ? "argmax(unit Within-Time rate in selection)"
      : "argmax(unit Within-Time rate)",
    example: unit ? `${unit} · ${fmt(rate)}%` : "No units with rate",
  };
}

export function timelinessLowestUnitFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  caseType,
  unit,
  rate,
}) {
  const where = scope === "selection" ? "within the current selection" : "statewide";
  return {
    description: `Unit with the lowest Within-Time rate in the ${showBaseCompare ? "latest" : "selected"} period ${where}.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: scope === "selection"
      ? "argmin(unit Within-Time rate in selection)"
      : "argmin(unit Within-Time rate)",
    example: unit ? `${unit} · ${fmt(rate)}%` : "No units with rate",
  };
}

export function timelinessMhScoreFormula({
  showBaseCompare,
  base,
  latest,
  caseType,
  score,
}) {
  return {
    description:
      `Mean of unit overall scores across score-eligible units for the selected deadline type.`
      + `${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression:
      "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
    example: score == null
      ? "No scored units"
      : `Avg overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function timelinessSelectionScoreFormula({
  isSingle,
  showBaseCompare,
  base,
  latest,
  caseType,
  score,
}) {
  return {
    description: isSingle
      ? `Overall score for the selected unit.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `Mean of unit overall scores for scored units in the current selection.${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: isSingle
      ? "Unit overall score\nOverall = (perf weight × performance) + (improvement weight × improvement score)"
      : "Avg(unit overall score in selection)",
    example: score == null
      ? "No scored units in selection"
      : `Overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function timelinessUnitsImprovedFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  caseType,
  improvedCount,
  scoredCount,
  mhScore,
}) {
  const who = scope === "selection" ? "in the current selection" : "statewide";
  return {
    description:
      `Count of units ${who} whose overall score is strictly greater than the Maharashtra Overall Score.`
      + `${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Count(unit overall score > Maharashtra Overall Score)",
    example: mhScore == null
      ? "No statewide score"
      : (scoredCount == null
        ? `${fmtInt(improvedCount)} units > ${fmt(mhScore)}`
        : `${fmtInt(improvedCount)} of ${fmtInt(scoredCount)} scored units > ${fmt(mhScore)}`),
  };
}

export function timelinessRankFormula({
  showBaseCompare,
  base,
  latest,
  caseType,
  rank,
  poolSize,
  rangeRank,
  rangeName,
  rateMove,
}) {
  return {
    description:
      `Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in Within-Time rate rank vs the base period.`
      + `${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
    example:
      `#${rank} of ${fmtInt(poolSize)}`
      + (rangeRank != null ? ` · #${rangeRank} in ${rangeName || "range"}` : "")
      + (rateMove == null
        ? ""
        : ` · rate rank ${rateMove > 0 ? `▲${rateMove}` : rateMove < 0 ? `▼${-rateMove}` : "="}`),
  };
}

export function timelinessBestWorstRankFormula({
  showBaseCompare,
  base,
  latest,
  caseType,
  bestRank,
  worstRank,
  scoredCount,
}) {
  return {
    description:
      `Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection.`
      + `${typeNote(caseType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "min(rank), max(rank) over selected scored units",
    example: `#${bestRank} — #${worstRank} · ${fmtInt(scoredCount)} scored units`,
  };
}

/**
 * Clubbed trend chart: Within-Time | Beyond-Time | Volumes × Month/Quarter × Base/Selected.
 */
export function buildTimelinessTrendExplain({
  title,
  trendView,
  grainLabel,
  showBaseCompare,
  base,
  latest,
  caseType,
  showSelectionLines,
  hasUnitSeries,
  hasRangeSeries,
  yDomainMax,
  dataMax,
  mhLatestRate,
  mhLatestBeyond,
}) {
  const shade = showBaseCompare
    ? "Shaded bands: Base (beige) and Latest (blue-grey)."
    : "Shaded band: single Selected label for the chosen period when Selected period mode is active.";

  const selectionNote = showSelectionLines
    ? `Solid lines = selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ") || "selection"}; dashed orange = Maharashtra.`
    : "Solid line = Maharashtra (statewide).";

  if (trendView === "volumes") {
    return {
      title: title || "Registered Cases And Chargesheets",
      description:
        `${grainLabel} volume bars (Registered / Within-Time / Beyond time) under the current filters.${typeNote(caseType)} `
        + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
        + `${periodScope({ showBaseCompare, base, latest })}.`,
      expression: "Bars = period counts\nRegistered · Within-Time · Beyond time\nGrain = Month | Quarter",
      example: `${periodScope({ showBaseCompare, base, latest })} · ${grainLabel} grain.`,
      steps: [
        "Toggle Within-Time / Beyond-Time / Volumes to change the chart and this explanation.",
        "Month | Quarter only changes how periods are bucketed.",
        shade,
      ],
    };
  }

  const isBeyond = trendView === "beyond";
  const rateLabel = isBeyond ? "Beyond-time %" : "Within-Time %";
  const expression = isBeyond
    ? "beyond% = 100 × beyond-time ÷ registered (lower is better)"
    : "within% = 100 × within ÷ registered";
  const mhEx = isBeyond
    ? (mhLatestBeyond == null ? "—" : `Maharashtra beyond ${fmt(mhLatestBeyond)}%`)
    : (mhLatestRate == null ? "—" : `Maharashtra within ${fmt(mhLatestRate)}%`);

  return {
    title: title || `${rateLabel} Trend`,
    description:
      `${grainLabel} ${rateLabel} trend under the current filters.${typeNote(caseType)} `
      + `Active view = ${isBeyond ? "Beyond-Time" : "Within-Time"}. `
      + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: `${expression}\nGrain = ${grainLabel}\n${yAxisNote(dataMax)}`,
    example: `${mhEx}. Y max on chart = ${yDomainMax}.`,
    steps: [
      selectionNote,
      shade,
      "Toggle Within-Time / Beyond-Time / Volumes to change the plotted metric and this explanation.",
      "Month | Quarter only changes how periods are bucketed; formulas stay the same.",
    ],
  };
}

/**
 * ChartsPanel timeliness chart (i).
 */
export function buildTimelinessPanelChartExplain({
  def,
  chartId,
  title,
  byRange,
  compareMode,
  filterLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraBeyondRate,
  maharashtraChange,
}) {
  if (!def) return null;
  const scope = byRange ? "range" : "unit";
  const period = filterLabel || (compareMode ? "Base → Latest" : "Selected period");
  const id = def.id || chartId;
  const isFiling = chartId === "filing_status";
  const isRanked = chartId === "every_unit_ranked";

  const mhBits = [
    maharashtraScore != null ? `MH overall ${fmt(maharashtraScore)}` : null,
    maharashtraRate != null ? `MH within ${fmt(maharashtraRate)}%` : null,
    maharashtraBeyondRate != null ? `MH beyond ${fmt(maharashtraBeyondRate)}%` : null,
    maharashtraChange != null ? `MH change ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)} pp` : null,
  ].filter(Boolean).join(" · ");

  const commonSteps = [
    `Grouping = by ${scope} (Range | Unit switch).`,
    `Period / case filter = ${period}.`,
    compareMode
      ? "Comparison = Base vs Latest (compare-only tabs visible)."
      : "Comparison = Selected period (Base vs Latest / Change / Improvement tabs hidden).",
    mhBits ? `Live Maharashtra ticks: ${mhBits}.` : "Maharashtra reference line uses statewide figures for the active metric.",
  ];

  if (id === "intime" && isFiling) {
    return {
      title: title || def.title,
      description: `Within-Time % by ${scope}: base vs latest. ${period}.`,
      expression: "within% = 100 × within ÷ registered\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `MH within ${fmt(maharashtraRate)}%`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "beyond" && isFiling) {
    return {
      title: title || def.title,
      description: `Beyond-time % by ${scope}: base vs latest (lower is better). ${period}.`,
      expression: "beyond% = 100 × beyond ÷ registered\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraBeyondRate == null ? "—" : `MH beyond ${fmt(maharashtraBeyondRate)}%`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "mix") {
    return {
      title: title || def.title,
      description: `Latest-period filing status mix by ${scope} (Within / Beyond / Pending). ${period}.`,
      expression: "Stack shares of registered = Within-Time % + Beyond % + Pending %\nY-axis fixed 0–100",
      example: maharashtraRate == null ? "—" : `MH within ${fmt(maharashtraRate)}% (latest mix context)`,
      steps: commonSteps,
    };
  }
  if (id === "improvement" || (id === "change" && isRanked)) {
    return {
      title: title || def.title,
      description: `Change in Within-Time rate (pp) by ${scope}. ${period}.`,
      expression: "improvement_pp = latest_within% − base_within%",
      example: maharashtraChange == null
        ? "—"
        : `MH change ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)} pp`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "score") {
    return {
      title: title || def.title,
      description: `Overall Charge Sheet score ranking by ${scope}. ${period}.`,
      expression:
        "overall = (perf weight × performance) + (improvement weight × improvement score)\nY-axis fixed 0–100",
      example: maharashtraScore == null ? "—" : `MH overall ${fmt(maharashtraScore)}`,
      steps: commonSteps,
    };
  }
  if (id === "intime" && isRanked) {
    return {
      title: title || def.title,
      description: `Within-Time rate ranking by ${scope}, high → low. ${period}.`,
      expression: "within% = 100 × within ÷ registered\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `MH within ${fmt(maharashtraRate)}%`,
      steps: commonSteps,
    };
  }
  if (id === "beyond" && isRanked) {
    return {
      title: title || def.title,
      description: `Beyond-time rate ranking by ${scope}, low → high (lower is better). ${period}.`,
      expression: "beyond% = 100 × beyond ÷ registered\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraBeyondRate == null ? "—" : `MH beyond ${fmt(maharashtraBeyondRate)}%`,
      steps: commonSteps,
    };
  }
  if (id === "pending") {
    return {
      title: title || def.title,
      description: `Pending share of registered by ${scope}: base vs latest (lower is better). ${period}.`,
      expression: "pending% = 100 × pending ÷ registered",
      example: "Light bar = base pending %; dark bar = latest pending %.",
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
    description: def.unit || "60-90 Charge Sheet chart for the current filters.",
    expression: (def.keys || []).map(([k, label]) => `${label} ← ${k}`).join("\n") || "See table for fields.",
    steps: commonSteps,
  };
}

/** Hierarchy compare for 60-90 (Score | Within-Time | Beyond | Change). */
export function buildTimelinessHierarchyExplain({
  metric,
  mode,
  compareMode,
  periodLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraBeyondRate,
  maharashtraChange,
}) {
  const period = periodLabel || (compareMode ? "Base → Latest" : "Selected period");
  const grouping = mode === "unit"
    ? "Bars: selected unit · its range · Maharashtra"
    : "Bars: selected range · Maharashtra";

  const byMetric = {
    score: {
      label: "Overall Score",
      expression:
        "overall = (perf weight × performance) + (improvement weight × improvement score)\nY-axis 0–100 (score)",
      example: maharashtraScore == null ? "—" : `Maharashtra score ${fmt(maharashtraScore)}`,
      note: "Uses Overall Score metric toggle.",
    },
    rate: {
      label: "Within-Time Rate",
      expression: "within% = 100 × within ÷ registered\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `Maharashtra within ${fmt(maharashtraRate)}%`,
      note: "Uses Within-Time Rate metric toggle.",
    },
    beyond: {
      label: "Beyond Time Rate",
      expression: "beyond% = 100 × beyond ÷ registered (lower is better)\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraBeyondRate == null ? "—" : `Maharashtra beyond ${fmt(maharashtraBeyondRate)}%`,
      note: "Uses Beyond Time Rate metric toggle.",
    },
    change: {
      label: "Change (pp)",
      expression: "change_pp = latest_within% − base_within%",
      example: maharashtraChange == null
        ? "—"
        : `Maharashtra change ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)} pp`,
      note: "Only meaningful under Base vs Latest; hidden in Selected period.",
    },
  };

  const m = byMetric[metric] || byMetric.score;
  return {
    title: mode === "unit" ? "Unit Vs Its Range Vs Maharashtra" : "Range Vs Maharashtra",
    description:
      `60-90 Charge Sheet hierarchy comparison on ${m.label}. Period = ${period}. `
      + "Active metric toggle drives which values are plotted and which formula this dialog shows.",
    expression: m.expression,
    example: m.example,
    steps: [
      grouping,
      m.note,
      compareMode
        ? "Comparison = Base vs Latest (Change available when periods differ)."
        : "Comparison = Selected period (Change metric may be unavailable).",
      "Click a bar group to remove that unit/range from the filter selection.",
    ],
  };
}
