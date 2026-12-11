/**
 * Filter / toggle-aware HSP explanations for KPI and chart (i) buttons.
 * Rebuilds description, formula, and live example from the same inputs as the UI.
 */

import { fmt, fmtInt } from "@/lib/format";

function periodScope({ showBaseCompare, base, latest }) {
  if (showBaseCompare) {
    return base && latest ? `Base ${base} → Latest ${latest}` : "Base vs Latest";
  }
  return latest || base ? `Selected period ${latest || base}` : "Selected period";
}

export function hspCountFormula({
  scope = "statewide",
  metricLabel,
  expressionKey,
  showBaseCompare,
  base,
  latest,
  latestCount,
  baseCount,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description: showBaseCompare
      ? `${metricLabel} for ${who} in the latest period (large number) vs base period (subtitle). ${periodScope({ showBaseCompare, base, latest })}.`
      : `${metricLabel} for ${who} in the selected period. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? `Latest Σ ${expressionKey} · Base Σ ${expressionKey}`
      : `Σ ${expressionKey}`,
    example: showBaseCompare
      ? `Latest ${fmtInt(latestCount)} · Base ${fmtInt(baseCount)}`
      : `${fmtInt(latestCount)}`,
  };
}

export function hspFatalityRateFormula({
  scope = "statewide",
  isSingle = false,
  showBaseCompare,
  base,
  latest,
  latestRate,
  latestKilled,
  latestAccidents,
  baseRate,
  baseKilled,
  baseAccidents,
}) {
  const who = scope === "selection"
    ? (isSingle ? "Selected unit" : "Selection")
    : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} fatalities per 100 accidents for latest vs base. Rate = fatalities ÷ accidents × 100 (lower is better). ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} fatalities per 100 accidents for the selected period. Rate = fatalities ÷ accidents × 100 (lower is better). ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest (Fatalities ÷ Accidents) × 100\nBase (Fatalities ÷ Accidents) × 100"
      : "(Fatalities ÷ Accidents) × 100",
    example: showBaseCompare
      ? `Latest ${fmt(latestRate, 1)} (${fmtInt(latestKilled)} ÷ ${fmtInt(latestAccidents)}) · Base ${fmt(baseRate, 1)} (${fmtInt(baseKilled)} ÷ ${fmtInt(baseAccidents)})`
      : `${fmt(latestRate, 1)} (${fmtInt(latestKilled)} ÷ ${fmtInt(latestAccidents)})`,
  };
}

export function hspMhScoreFormula({
  showBaseCompare,
  base,
  latest,
  score,
}) {
  return {
    description:
      `Mean of unit overall scores across score-eligible HSP units. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression:
      "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
    example: score == null
      ? "No scored units"
      : `Avg overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function hspSelectionScoreFormula({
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
      ? "Unit overall score\nOverall = (perf weight × performance) + (improvement weight × improvement score)"
      : "Avg(unit overall score in selection)",
    example: score == null
      ? "No scored units in selection"
      : `Overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function hspFewerFatalitiesFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  fewerCount,
  comparedCount,
  benchmarkRate,
}) {
  const who = scope === "selection" ? "in the current selection" : "statewide";
  return {
    description: showBaseCompare
      ? `Count of units ${who} whose latest-period fatalities are strictly fewer than base-period fatalities. ${periodScope({ showBaseCompare, base, latest })}.`
      : scope === "selection"
        ? `Count of units in the current selection whose fatality rate (per 100 accidents) is strictly below the selection average. ${periodScope({ showBaseCompare, base, latest })}.`
        : `Count of statewide units whose fatality rate (per 100 accidents) is strictly below the Maharashtra average. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Count(latest fatalities < base fatalities)"
      : (scope === "selection"
        ? "Count(unit fatality rate < selection fatality rate)"
        : "Count(unit fatality rate < Maharashtra fatality rate)"),
    example: comparedCount == null
      ? "No comparable units"
      : (showBaseCompare
        ? `${fmtInt(fewerCount)} of ${fmtInt(comparedCount)} units · ${periodScope({ showBaseCompare, base, latest })}`
        : `${fmtInt(fewerCount)} of ${fmtInt(comparedCount)} below ${fmt(benchmarkRate, 1)}`),
  };
}

export function hspRankFormula({
  showBaseCompare,
  base,
  latest,
  rank,
  poolSize,
  rangeRank,
  rangeName,
  rateMove,
}) {
  return {
    description:
      `Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in fatality-rate rank vs the base period. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
    example:
      `#${rank} of ${fmtInt(poolSize)}`
      + (rangeRank != null ? ` · #${rangeRank} in ${rangeName || "range"}` : "")
      + (rateMove == null
        ? ""
        : ` · rate rank ${rateMove > 0 ? `▲${rateMove}` : rateMove < 0 ? `▼${-rateMove}` : "="}`),
  };
}

export function hspBestWorstRankFormula({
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
 * Outcome trend: Accidents | Fatalities | Injured × Month/Quarter × Base/Selected.
 */
export function buildHspOutcomeTrendExplain({
  title,
  metricId,
  grainLabel,
  showBaseCompare,
  base,
  latest,
  hasOverlaySeries,
  hasUnitSeries,
  hasRangeSeries,
  mhLatestCount,
}) {
  const metric = metricId === "fatalities"
    ? { label: "Fatalities", expression: "Σ fatalities (persons)", exampleKey: "fatalities" }
    : metricId === "injured"
      ? { label: "Injured", expression: "Σ people injured", exampleKey: "injured" }
      : { label: "Accidents", expression: "Σ accidents", exampleKey: "accidents" };

  const shade = showBaseCompare
    ? "Shaded bands: Base (beige) and Latest (blue-grey)."
    : "Shaded band: single Selected label for the chosen period when Selected period mode is active.";
  const series = hasOverlaySeries
    ? `Solid lines = selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")}; dashed orange = Maharashtra.`
    : "Solid line = Maharashtra (or current selection).";

  return {
    title: title || `Maharashtra ${metric.label} By Period`,
    description:
      `${grainLabel} ${metric.label} count trend under the current filters. `
      + `Active metric tab = ${metric.label}. `
      + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: `${metric.expression}\nGrain = ${grainLabel}\nY-axis auto-scales to counts (not a % rate)`,
    example: mhLatestCount == null
      ? "—"
      : `Maharashtra latest/selected ${metric.exampleKey} ${fmtInt(mhLatestCount)}.`,
    steps: [
      series,
      shade,
      "Toggle Accidents / Fatalities / Injured to change the plotted metric and this explanation.",
      "Month | Quarter only changes how periods are bucketed; formulas stay the same.",
    ],
  };
}

/**
 * ChartsPanel HSP chart (i).
 */
export function buildHspPanelChartExplain({
  def,
  chartId,
  title,
  byRange,
  compareMode,
  filterLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraChange,
  maharashtraAccidents,
}) {
  if (!def) return null;
  const scope = byRange ? "range" : "unit";
  const period = filterLabel || (compareMode ? "Base → Latest" : "Selected period");
  const id = def.id || chartId;
  const isCompareBlock = chartId === "accidents_killed";
  const isRanked = chartId === "every_unit_ranked";

  const mhBits = [
    maharashtraScore != null ? `MH overall ${fmt(maharashtraScore)}` : null,
    maharashtraRate != null ? `MH fatalities/100 ${fmt(maharashtraRate, 1)}` : null,
    maharashtraChange != null
      ? `MH fatality reduction ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)}%`
      : null,
    maharashtraAccidents != null ? `MH avg accidents ${fmt(maharashtraAccidents, 1)}` : null,
  ].filter(Boolean).join(" · ");

  const commonSteps = [
    `Grouping = by ${scope} (Range | Unit switch).`,
    `Period filter = ${period}.`,
    compareMode
      ? "Comparison = Base vs Latest (compare-only tabs visible)."
      : "Comparison = Selected period (Base vs Latest / reduction tabs hidden).",
    mhBits ? `Live Maharashtra ticks: ${mhBits}.` : "Maharashtra reference line uses statewide figures for the active metric.",
  ];

  if (id === "fatality_rate" && isCompareBlock) {
    return {
      title: title || def.title,
      description: `Fatalities per 100 accidents by ${scope}: base vs latest (lower is better). ${period}.`,
      expression: "fatalities/100 = 100 × fatalities ÷ accidents",
      example: maharashtraRate == null ? "—" : `MH fatalities/100 ${fmt(maharashtraRate, 1)}`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "killed") {
    return {
      title: title || def.title,
      description: `Total fatalities by ${scope}: base vs latest (lower is better). ${period}.`,
      expression: "Bars = Σ fatalities",
      example: "Light bar = base; dark bar = latest.",
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "accidents" && isCompareBlock) {
    return {
      title: title || def.title,
      description: `Total accidents by ${scope}: base vs latest (lower is better). ${period}.`,
      expression: "Lines/bars = Σ accidents",
      example: maharashtraAccidents == null ? "—" : `MH avg accidents ${fmt(maharashtraAccidents, 1)}`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "reduction") {
    return {
      title: title || def.title,
      description: `Reduction vs base (%) by ${scope} for fatalities, accidents, and injured. Positive = fewer than base. ${period}.`,
      expression:
        "reduction% = (Base − Latest) ÷ Base × 100\n"
        + "Injured reduction is shown for context and is not scored",
      example: maharashtraChange == null
        ? "—"
        : `MH fatality reduction ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)}%`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "score") {
    return {
      title: title || def.title,
      description: `Overall HSP score ranking by ${scope}. ${period}.`,
      expression:
        "overall = (perf weight × performance) + (improvement weight × improvement)\nY-axis fixed 0–100",
      example: maharashtraScore == null ? "—" : `MH overall ${fmt(maharashtraScore)}`,
      steps: commonSteps,
    };
  }
  if (id === "fatality_rate" && isRanked) {
    return {
      title: title || def.title,
      description: `Fatalities per 100 accidents ranking by ${scope} (lower is better). ${period}.`,
      expression: "fatalities/100 = 100 × fatalities ÷ accidents",
      example: maharashtraRate == null ? "—" : `MH fatalities/100 ${fmt(maharashtraRate, 1)}`,
      steps: commonSteps,
    };
  }
  if (id === "accidents_ranked") {
    return {
      title: title || def.title,
      description: `Accident count ranking by ${scope} (lower is better). ${period}.`,
      expression: "latest_accidents count",
      example: maharashtraAccidents == null ? "—" : `MH avg accidents ${fmt(maharashtraAccidents, 1)}`,
      steps: commonSteps,
    };
  }
  if (id === "fatality_reduction") {
    return {
      title: title || def.title,
      description: `Fatality reduction % ranking by ${scope} (% fewer fatalities vs base). ${period}.`,
      expression: "fatality reduction % = (Base fatalities − Latest fatalities) ÷ Base fatalities × 100",
      example: maharashtraChange == null
        ? "—"
        : `MH fatality reduction ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)}%`,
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
    description: def.unit || "HSP chart for the current filters.",
    expression: (def.keys || []).map(([k, label]) => `${label} ← ${k}`).join("\n") || "See table for fields.",
    steps: commonSteps,
  };
}

/** Hierarchy compare for HSP (Score | Fatality Rate | Accident Reduction | Fatality Reduction). */
export function buildHspHierarchyExplain({
  metric,
  mode,
  compareMode,
  periodLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraAccidentReduction,
  maharashtraFatalityReduction,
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
    rate: {
      label: "Fatality Rate",
      expression: "fatalities/100 = 100 × fatalities ÷ accidents (lower is better)",
      example: maharashtraRate == null ? "—" : `Maharashtra fatalities/100 ${fmt(maharashtraRate, 1)}`,
      note: "Uses Fatality Rate metric toggle.",
    },
    acc_reduction: {
      label: "Accident Reduction",
      expression: "accident reduction % = (Base accidents − Latest accidents) ÷ Base accidents × 100",
      example: maharashtraAccidentReduction == null
        ? "—"
        : `Maharashtra accident reduction ${maharashtraAccidentReduction >= 0 ? "+" : ""}${fmt(maharashtraAccidentReduction)}%`,
      note: "Only meaningful under Base vs Latest; hidden in Selected period.",
    },
    fatality_reduction: {
      label: "Fatality Reduction",
      expression: "fatality reduction % = (Base fatalities − Latest fatalities) ÷ Base fatalities × 100",
      example: maharashtraFatalityReduction == null
        ? "—"
        : `Maharashtra fatality reduction ${maharashtraFatalityReduction >= 0 ? "+" : ""}${fmt(maharashtraFatalityReduction)}%`,
      note: "Only meaningful under Base vs Latest; hidden in Selected period.",
    },
  };

  const m = byMetric[metric] || byMetric.score;
  return {
    title: mode === "unit" ? "Unit Vs Its Range Vs Maharashtra" : "Range Vs Maharashtra",
    description:
      `HSP hierarchy comparison on ${m.label}. Period = ${period}. `
      + "Active metric toggle drives which values are plotted and which formula this dialog shows.",
    expression: m.expression,
    example: m.example,
    steps: [
      grouping,
      m.note,
      compareMode
        ? "Comparison = Base vs Latest (reduction metrics available when periods differ)."
        : "Comparison = Selected period (reduction metrics may be unavailable).",
      "Click a bar group to remove that unit/range from the filter selection.",
    ],
  };
}
