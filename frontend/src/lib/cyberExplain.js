/**
 * Filter / toggle-aware Cyber Crime explanations for KPI and chart (i) buttons.
 * Rebuilds description, formula, and live example from the same inputs as the UI.
 */

import { fmt, fmtInt, fmtInrLakh } from "@/lib/format";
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

/** Statewide or selection volume KPI. */
export function cyberRegisteredFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  latestRegistered,
  baseRegistered,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description: showBaseCompare
      ? `Registered financial-fraud cases for ${who} in the latest period (large number) vs base period (subtitle). ${periodScope({ showBaseCompare, base, latest })}.`
      : `Registered financial-fraud cases for ${who} in the selected period. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest Σ registered · Base Σ registered"
      : "Σ registered",
    example: showBaseCompare
      ? `Latest ${fmtInt(latestRegistered)} · Base ${fmtInt(baseRegistered)}`
      : `${fmtInt(latestRegistered)}`,
  };
}

export function cyberDetectionFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  latestPct,
  latestDetected,
  latestRegistered,
  basePct,
  baseDetected,
  baseRegistered,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} detection rate for latest vs base. Detected ÷ registered × 100 (capped at 100). ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} detection rate for the selected period. Detected ÷ registered × 100 (capped at 100). ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest min(100, Detected ÷ Registered × 100)\nBase min(100, Detected ÷ Registered × 100)"
      : "min(100, Detected ÷ Registered × 100)",
    example: showBaseCompare
      ? `Latest ${fmt(latestPct)}% (${fmtInt(latestDetected)} ÷ ${fmtInt(latestRegistered)}) · Base ${fmt(basePct)}% (${fmtInt(baseDetected)} ÷ ${fmtInt(baseRegistered)})`
      : `${fmt(latestPct)}% (${fmtInt(latestDetected)} ÷ ${fmtInt(latestRegistered)})`,
  };
}

export function cyberFreezeFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  latestPct,
  latestFreezeAmt,
  latestFraudAmt,
  basePct,
  baseFreezeAmt,
  baseFraudAmt,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} freeze / hold / lien ₹ ÷ fraud ₹ × 100 for latest vs base. ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} freeze / hold / lien ₹ ÷ fraud ₹ × 100 for the selected period. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest Freeze ₹ ÷ Fraud ₹ × 100\nBase Freeze ₹ ÷ Fraud ₹ × 100"
      : "Freeze ₹ ÷ Fraud ₹ × 100",
    example: latestPct == null
      ? "—"
      : (showBaseCompare
        ? `Latest ${fmt(latestPct)}% (${fmtInrLakh(latestFreezeAmt)} ÷ ${fmtInrLakh(latestFraudAmt)}) · Base ${fmt(basePct)}%${baseFreezeAmt == null ? "" : ` (${fmtInrLakh(baseFreezeAmt)} ÷ ${fmtInrLakh(baseFraudAmt)})`}`
        : `${fmt(latestPct)}% (${fmtInrLakh(latestFreezeAmt)} ÷ ${fmtInrLakh(latestFraudAmt)})`),
  };
}

export function cyberRecoveryFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  latestPct,
  latestRecoverAmt,
  latestFraudAmt,
  basePct,
  baseRecoverAmt,
  baseFraudAmt,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} recovered ₹ ÷ fraud ₹ × 100 for latest vs base. ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} recovered ₹ ÷ fraud ₹ × 100 for the selected period. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest Recovered ₹ ÷ Fraud ₹ × 100\nBase Recovered ₹ ÷ Fraud ₹ × 100"
      : "Recovered ₹ ÷ Fraud ₹ × 100",
    example: latestPct == null
      ? "—"
      : (showBaseCompare
        ? `Latest ${fmt(latestPct)}% (${fmtInrLakh(latestRecoverAmt)} ÷ ${fmtInrLakh(latestFraudAmt)}) · Base ${fmt(basePct)}%${baseRecoverAmt == null ? "" : ` (${fmtInrLakh(baseRecoverAmt)} ÷ ${fmtInrLakh(baseFraudAmt)})`}`
        : `${fmt(latestPct)}% (${fmtInrLakh(latestRecoverAmt)} ÷ ${fmtInrLakh(latestFraudAmt)})`),
  };
}

export function cyberMhScoreFormula({
  showBaseCompare,
  base,
  latest,
  score,
}) {
  return {
    description: `Mean of unit overall scores across score-eligible Cyber units (registered threshold scales by period grain; Nodal excluded). ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Avg(unit overall score)\nOverall = 70% performance + 30% improvement\nPerformance = Detection 40% + Freeze 40% + Recovery 20%",
    example: score == null ? "No scored units" : `Avg overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function cyberSelectionScoreFormula({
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
      ? "Unit overall score\nOverall = 70% performance + 30% improvement"
      : "Avg(unit overall score in selection)",
    example: score == null
      ? "No scored units in selection"
      : `Overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function cyberHigherDetectionFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  higherCount,
  comparedCount,
  benchmarkPct,
}) {
  const who = scope === "selection" ? "selection" : "statewide";
  return {
    description: showBaseCompare
      ? `Count of ${who} units whose latest detection % is strictly greater than base detection %. ${periodScope({ showBaseCompare, base, latest })}.`
      : scope === "selection"
        ? `Count of units in the current selection whose detection % is strictly above the selection average. ${periodScope({ showBaseCompare, base, latest })}.`
        : `Count of statewide units whose detection % is strictly above the Maharashtra average. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Count(latest detection % > base detection %)"
      : (scope === "selection"
        ? "Count(unit detection % > selection detection %)"
        : "Count(unit detection % > Maharashtra detection %)"),
    example: comparedCount == null
      ? "No comparable units"
      : (showBaseCompare
        ? `${fmtInt(higherCount)} of ${fmtInt(comparedCount)} units · ${periodScope({ showBaseCompare, base, latest })}`
        : `${fmtInt(higherCount)} of ${fmtInt(comparedCount)} above ${fmt(benchmarkPct)}%`),
  };
}

/**
 * Outcome trend chart (Detection | Freeze | Recovery × Month/Quarter × Base/Selected).
 */
export function buildCyberOutcomeTrendExplain({
  title,
  metricId,
  grainLabel,
  showBaseCompare,
  base,
  latest,
  hasOverlaySeries,
  hasUnitSeries,
  hasRangeSeries,
  yDomainMax,
  dataMax,
  mhLatestPct,
}) {
  const metric = metricId === "freeze"
    ? {
      label: "Freeze %",
      expression: "freeze% = Freeze ₹ ÷ Fraud ₹ × 100",
      exampleCore: mhLatestPct == null ? "—" : `Maharashtra latest/selected freeze ${fmt(mhLatestPct)}%`,
    }
    : metricId === "recovery"
      ? {
        label: "Recovery %",
        expression: "recovery% = Recovered ₹ ÷ Fraud ₹ × 100",
        exampleCore: mhLatestPct == null ? "—" : `Maharashtra latest/selected recovery ${fmt(mhLatestPct)}%`,
      }
      : {
        label: "Detection %",
        expression: "detection% = Detected ÷ Registered × 100 (capped at 100)",
        exampleCore: mhLatestPct == null ? "—" : `Maharashtra latest/selected detection ${fmt(mhLatestPct)}%`,
      };

  const shade = showBaseCompare
    ? "Shaded bands: Base (beige) and Latest (blue-grey)."
    : "Shaded band: single Selected label for the chosen period (not overlapping Base + Latest).";

  const series = hasOverlaySeries
    ? `Solid lines = selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")}; dashed orange = Maharashtra.`
    : "Solid line = Maharashtra (or current statewide selection).";

  return {
    title: title || `Maharashtra ${metric.label} By Period`,
    description: `${grainLabel} ${metric.label} trend under the current filters. Active metric tab = ${metric.label}. Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: `${metric.expression}\nGrain = ${grainLabel}\n${yAxisNote(dataMax)}`,
    example: `${metric.exampleCore}. Y max on chart = ${yDomainMax}.`,
    steps: [
      series,
      shade,
      "Toggle Detection % / Freeze % / Recovery % to change the plotted metric and this explanation.",
      "Month | Quarter only changes how periods are bucketed; formulas stay the same.",
    ],
  };
}

/**
 * ChartsPanel Cyber chart (i) — updates with tab, Range|Unit, and Base vs Latest vs Selected.
 */
export function buildCyberPanelChartExplain({
  def,
  chartId,
  title,
  byRange,
  compareMode,
  filterLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraFreeze,
  maharashtraRecovery,
  maharashtraScoreDelta,
  maharashtraPerf,
}) {
  if (!def) return null;
  const scope = byRange ? "range" : "unit";
  const period = filterLabel || (compareMode ? "Base → Latest" : "Selected period");
  const id = def.id || chartId;

  const mhBits = [
    maharashtraScore != null ? `MH overall ${fmt(maharashtraScore)}` : null,
    maharashtraPerf != null ? `MH performance ${fmt(maharashtraPerf)}` : null,
    maharashtraRate != null ? `MH detection ${fmt(maharashtraRate)}%` : null,
    maharashtraFreeze != null ? `MH freeze ${fmt(maharashtraFreeze)}%` : null,
    maharashtraRecovery != null ? `MH recovery ${fmt(maharashtraRecovery)}%` : null,
    maharashtraScoreDelta != null ? `MH Δ score ${fmt(maharashtraScoreDelta)}` : null,
  ].filter(Boolean).join(" · ");

  const commonSteps = [
    `Grouping = by ${scope} (Range | Unit switch).`,
    `Period filter = ${period}.`,
    compareMode
      ? "Comparison = Base vs Latest (compare-only tabs visible)."
      : "Comparison = Selected period (Base vs Latest / improvement tabs hidden).",
    mhBits ? `Live Maharashtra ticks: ${mhBits}.` : "Maharashtra reference line uses statewide figures for the active metric.",
  ];

  if (id === "bvl_score" || (chartId === "base_vs_latest" && id === "bvl_score")) {
    return {
      title: title || def.title,
      description: `Performance score by ${scope} for base vs latest under ${period}. Each period is scored 40/40/20 within its own cohort.`,
      expression: "performance = Detection×40% + Frozen×40% + Recovered×20% (min–max within period)\nY-axis fixed 0–100 (score, not rate)",
      example: mhBits || "Dark bar = latest score; light bar = base score.",
      steps: commonSteps,
    };
  }
  if (id === "bvl_detection") {
    return {
      title: title || def.title,
      description: `Detection % by ${scope}: base vs latest. ${period}.`,
      expression: "detection% = Detected ÷ Registered × 100\nY-axis stepped 0–25 / 40 / 60 / 100 from data max",
      example: maharashtraRate == null ? "—" : `MH detection ${fmt(maharashtraRate)}%`,
      steps: commonSteps,
    };
  }
  if (id === "bvl_frozen") {
    return {
      title: title || def.title,
      description: `Frozen % of fraud amount by ${scope}: base vs latest. ${period}.`,
      expression: "frozen% = Freeze ₹ ÷ Fraud ₹ × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraFreeze == null ? "—" : `MH freeze ${fmt(maharashtraFreeze)}%`,
      steps: commonSteps,
    };
  }
  if (id === "bvl_recovered") {
    return {
      title: title || def.title,
      description: `Recovered % of fraud amount by ${scope}: base vs latest. ${period}.`,
      expression: "recovered% = Recovered ₹ ÷ Fraud ₹ × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRecovery == null ? "—" : `MH recovery ${fmt(maharashtraRecovery)}%`,
      steps: commonSteps,
    };
  }
  if (id === "amounts") {
    return {
      title: title || def.title,
      description: `Latest-period fraud / frozen / recovered amounts by ${scope} in ₹ Lakh. ${period}.`,
      expression: "₹ Lakh = amount ÷ 1,00,000",
      example: "Bars ordered by highest fraud amount first.",
      steps: commonSteps,
    };
  }
  if (id === "score") {
    return {
      title: title || def.title,
      description: `Overall Cyber score ranking by ${scope} (0–100). Colour = category. ${period}.`,
      expression: "overall = 70% performance + 30% improvement\nperformance = Detection 40% + Freeze 40% + Recovery 20%",
      example: maharashtraScore == null ? "—" : `MH overall ${fmt(maharashtraScore)}`,
      steps: [...commonSteps, "Y-axis fixed 0–100 (score)."],
    };
  }
  if (id === "detection") {
    return {
      title: title || def.title,
      description: `Detection rate ranking by ${scope}, high → low. ${period}.`,
      expression: "detection% = Detected ÷ Registered × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `MH detection ${fmt(maharashtraRate)}%`,
      steps: commonSteps,
    };
  }
  if (id === "frozen" || id === "freeze") {
    return {
      title: title || def.title,
      description: `Frozen % ranking by ${scope}. ${period}.`,
      expression: "frozen% = Freeze ₹ ÷ Fraud ₹ × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraFreeze == null ? "—" : `MH freeze ${fmt(maharashtraFreeze)}%`,
      steps: commonSteps,
    };
  }
  if (id === "recovered" || id === "recovery") {
    return {
      title: title || def.title,
      description: `Recovered % ranking by ${scope}. ${period}.`,
      expression: "recovered% = Recovered ₹ ÷ Fraud ₹ × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRecovery == null ? "—" : `MH recovery ${fmt(maharashtraRecovery)}%`,
      steps: commonSteps,
    };
  }
  if (id === "score_delta" || id === "delta") {
    return {
      title: title || def.title,
      description: `Change in performance score vs base by ${scope}. Requires Base vs Latest. ${period}.`,
      expression: "Δ Score = latest performance_score − base_performance_score\n(each period scored 40/40/20 in its own cohort)",
      example: maharashtraScoreDelta == null ? "—" : `MH Δ score ${fmt(maharashtraScoreDelta)}`,
      steps: [
        ...commonSteps,
        "Hidden when Comparison = Selected period (compare-only).",
      ],
    };
  }

  // Fallback: keep any static explain on the def, with live context notes.
  if (def.explain) {
    return {
      ...def.explain,
      title: title || def.title || def.label,
      steps: [...(def.explain.steps || []), ...commonSteps],
    };
  }
  return {
    title: title || def.title || def.label,
    description: def.unit || "Cyber Crime chart for the current filters.",
    expression: (def.keys || []).map(([k, label]) => `${label} ← ${k}`).join("\n") || "See table for fields.",
    steps: commonSteps,
  };
}

/** Hierarchy compare chart for Cyber (Score | Detection | Frozen | Recovered | Δ Score). */
export function buildCyberHierarchyExplain({
  metric,
  mode,
  compareMode,
  periodLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraFreeze,
  maharashtraRecovery,
  maharashtraScoreDelta,
}) {
  const period = periodLabel || (compareMode ? "Base → Latest" : "Selected period");
  const grouping = mode === "unit"
    ? "Bars: selected unit · its range · Maharashtra"
    : "Bars: selected range · Maharashtra";

  const byMetric = {
    score: {
      label: "Overall Score",
      expression: "overall = 70% performance + 30% improvement\nperformance = Detection 40% + Freeze 40% + Recovery 20%",
      example: maharashtraScore == null ? "—" : `Maharashtra score ${fmt(maharashtraScore)}`,
      note: "Y-axis 0–100 (score).",
    },
    rate: {
      label: "Detection Rate",
      expression: "detection% = Detected ÷ Registered × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `Maharashtra detection ${fmt(maharashtraRate)}%`,
      note: "Uses Detection Rate metric toggle.",
    },
    frozen: {
      label: "Frozen %",
      expression: "frozen% = Freeze ₹ ÷ Fraud ₹ × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraFreeze == null ? "—" : `Maharashtra freeze ${fmt(maharashtraFreeze)}%`,
      note: "Amount share of fraud, not case count.",
    },
    recovered: {
      label: "Recovered %",
      expression: "recovered% = Recovered ₹ ÷ Fraud ₹ × 100\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRecovery == null ? "—" : `Maharashtra recovery ${fmt(maharashtraRecovery)}%`,
      note: "Amount share of fraud, not case count.",
    },
    score_delta: {
      label: "Δ Score",
      expression: "Δ Score = latest performance − base performance\n(each period scored 40/40/20 in its own cohort)",
      example: maharashtraScoreDelta == null ? "—" : `Maharashtra Δ score ${fmt(maharashtraScoreDelta)}`,
      note: "Only meaningful under Base vs Latest; may be hidden in Selected period.",
    },
  };

  const m = byMetric[metric] || byMetric.score;
  return {
    title: mode === "unit" ? "Unit Vs Its Range Vs Maharashtra" : "Range Vs Maharashtra",
    description: `Cyber hierarchy comparison on ${m.label}. Period = ${period}. Active metric toggle drives which values are plotted and which formula this dialog shows.`,
    expression: m.expression,
    example: m.example,
    steps: [
      grouping,
      m.note,
      compareMode
        ? "Comparison = Base vs Latest (Δ Score available when periods differ)."
        : "Comparison = Selected period (improvement / Δ Score metrics may be unavailable).",
      "Click a bar group to remove that unit/range from the filter selection.",
    ],
  };
}
