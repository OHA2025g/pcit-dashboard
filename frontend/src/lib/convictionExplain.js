/**
 * Filter / toggle-aware Conviction explanations for KPI and chart (i) buttons.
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

function typeNote(courtType) {
  return courtType ? ` Court type = ${courtType}.` : "";
}

export function convictionTrialsFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  courtType,
  latestTrials,
  baseTrials,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description: showBaseCompare
      ? `Trial cases for ${who} in the latest period (large number) vs base period (subtitle).${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `Trial cases for ${who} in the selected period.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare ? "Latest Σ trial · Base Σ trial" : "Σ trial",
    example: showBaseCompare
      ? `Latest ${fmtInt(latestTrials)} · Base ${fmtInt(baseTrials)}`
      : `${fmtInt(latestTrials)}`,
  };
}

export function convictionConvictedFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  courtType,
  latestConvicted,
  baseConvicted,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description: showBaseCompare
      ? `Convicted cases for ${who} in the latest period (large number) vs base period (subtitle).${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `Convicted cases for ${who} in the selected period.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare ? "Latest Σ convicted · Base Σ convicted" : "Σ convicted",
    example: showBaseCompare
      ? `Latest ${fmtInt(latestConvicted)} · Base ${fmtInt(baseConvicted)}`
      : `${fmtInt(latestConvicted)}`,
  };
}

export function convictionRateFormula({
  scope = "statewide",
  isSingle = false,
  showBaseCompare,
  base,
  latest,
  courtType,
  latestRate,
  latestConvicted,
  latestTrials,
  baseRate,
  baseConvicted,
  baseTrials,
}) {
  const who = scope === "selection"
    ? (isSingle ? "Selected unit" : "Selection")
    : "Statewide";
  return {
    description: showBaseCompare
      ? `${who} conviction rate for latest vs base. Rate = convicted ÷ trial × 100.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `${who} conviction rate for the selected period. Rate = convicted ÷ trial × 100.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: showBaseCompare
      ? "Latest (Convicted ÷ Trial) × 100\nBase (Convicted ÷ Trial) × 100"
      : "(Convicted ÷ Trial) × 100",
    example: showBaseCompare
      ? `Latest ${fmt(latestRate)}% (${fmtInt(latestConvicted)} ÷ ${fmtInt(latestTrials)}) · Base ${fmt(baseRate)}% (${fmtInt(baseConvicted)} ÷ ${fmtInt(baseTrials)})`
      : `${fmt(latestRate)}% (${fmtInt(latestConvicted)} ÷ ${fmtInt(latestTrials)})`,
  };
}

export function convictionChangeFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  courtType,
  latestRate,
  baseRate,
  gapToState,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description:
      `${who} latest rate minus base rate (percentage points).${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`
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

export function convictionBestUnitFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  courtType,
  unit,
  rate,
}) {
  const where = scope === "selection" ? "within the current selection" : "statewide";
  return {
    description: `Unit with the highest conviction rate in the ${showBaseCompare ? "latest" : "selected"} period ${where}.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: scope === "selection"
      ? "argmax(unit conviction rate in selection)"
      : "argmax(unit conviction rate)",
    example: unit ? `${unit} · ${fmt(rate)}%` : "No units with rate",
  };
}

export function convictionLowestUnitFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  courtType,
  unit,
  rate,
}) {
  const where = scope === "selection" ? "within the current selection" : "statewide";
  return {
    description: `Unit with the lowest conviction rate in the ${showBaseCompare ? "latest" : "selected"} period ${where}.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: scope === "selection"
      ? "argmin(unit conviction rate in selection)"
      : "argmin(unit conviction rate)",
    example: unit ? `${unit} · ${fmt(rate)}%` : "No units with rate",
  };
}

export function convictionMhScoreFormula({
  showBaseCompare,
  base,
  latest,
  courtType,
  score,
}) {
  return {
    description:
      `Mean of unit overall scores across score-eligible units for the selected court type.`
      + `${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression:
      "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
    example: score == null
      ? "No scored units"
      : `Avg overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function convictionSelectionScoreFormula({
  isSingle,
  showBaseCompare,
  base,
  latest,
  courtType,
  score,
}) {
  return {
    description: isSingle
      ? `Overall score for the selected unit.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`
      : `Overall score for the current selection after summing unit raw trials and convictions, then recalculating performance and improvement on the statewide range scale.${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: isSingle
      ? "Unit overall score\nOverall = (perf weight × performance) + (improvement weight × improvement score)"
      : "Sum(selection trials, convictions)\n→ selection rates\n→ performance on range cohort + improvement marks\n→ Overall",
    example: score == null
      ? "No scored units in selection"
      : `Overall = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function convictionUnitsImprovedFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  courtType,
  improvedCount,
  scoredCount,
  mhScore,
}) {
  const who = scope === "selection" ? "in the current selection" : "statewide";
  return {
    description:
      `Count of units ${who} whose overall score is strictly greater than the Maharashtra Overall Score.`
      + `${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Count(unit overall score > Maharashtra Overall Score)",
    example: mhScore == null
      ? "No statewide score"
      : (scoredCount == null
        ? `${fmtInt(improvedCount)} units > ${fmt(mhScore)}`
        : `${fmtInt(improvedCount)} of ${fmtInt(scoredCount)} scored units > ${fmt(mhScore)}`),
  };
}

export function convictionRankFormula({
  showBaseCompare,
  base,
  latest,
  courtType,
  rank,
  poolSize,
  rangeRank,
  rangeName,
  rateMove,
}) {
  return {
    description:
      `Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in conviction-rate rank vs the base period.`
      + `${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
    example:
      `#${rank} of ${fmtInt(poolSize)}`
      + (rangeRank != null ? ` · #${rangeRank} in ${rangeName || "range"}` : "")
      + (rateMove == null
        ? ""
        : ` · rate rank ${rateMove > 0 ? `▲${rateMove}` : rateMove < 0 ? `▼${-rateMove}` : "="}`),
  };
}

export function convictionBestWorstRankFormula({
  showBaseCompare,
  base,
  latest,
  courtType,
  bestRank,
  worstRank,
  scoredCount,
}) {
  return {
    description:
      `Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection.`
      + `${typeNote(courtType)} ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "min(rank), max(rank) over selected scored units",
    example: `#${bestRank} — #${worstRank} · ${fmtInt(scoredCount)} scored units`,
  };
}

/**
 * Conviction rate trend chart (Month/Quarter × Base/Selected × overlays).
 */
export function buildConvictionRateTrendExplain({
  title,
  grainLabel,
  showBaseCompare,
  base,
  latest,
  courtType,
  hasOverlaySeries,
  hasUnitSeries,
  hasRangeSeries,
  yDomainMax,
  dataMax,
  mhLatestRate,
}) {
  const shade = showBaseCompare
    ? "Shaded bands: Base (beige) and Latest (blue-grey)."
    : "Shaded band: single Selected label for the chosen period (not overlapping Base + Latest).";
  const series = hasOverlaySeries
    ? `Solid lines = selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")}; dashed orange = Maharashtra.`
    : "Solid line = Maharashtra (or current selection); dashed orange = Maharashtra when a unit/range is selected.";

  return {
    title: title || "Conviction Rate Trend",
    description:
      `${grainLabel} conviction rate trend under the current filters.${typeNote(courtType)} `
      + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: `rate% = 100 × convicted ÷ trial\nGrain = ${grainLabel}\n${yAxisNote(dataMax)}`,
    example:
      (mhLatestRate == null ? "—" : `Maharashtra latest/selected rate ${fmt(mhLatestRate)}%`)
      + `. Y max on chart = ${yDomainMax}.`,
    steps: [
      series,
      shade,
      "Month | Quarter only changes how periods are bucketed; the rate formula stays the same.",
      showBaseCompare
        ? "Base vs Latest keeps every available period and shades Base and Latest from the top filters."
        : "Selected period keeps the full series and shades the chosen period.",
    ],
  };
}

/**
 * ChartsPanel Conviction chart (i) — updates with tab, Range|Unit, and Base vs Latest vs Selected.
 */
export function buildConvictionPanelChartExplain({
  def,
  chartId,
  title,
  byRange,
  compareMode,
  filterLabel,
  maharashtraScore,
  maharashtraRate,
  maharashtraChange,
}) {
  if (!def) return null;
  const scope = byRange ? "range" : "unit";
  const period = filterLabel || (compareMode ? "Base → Latest" : "Selected period");
  const id = def.id || chartId;

  const mhBits = [
    maharashtraScore != null ? `MH overall ${fmt(maharashtraScore)}` : null,
    maharashtraRate != null ? `MH conviction ${fmt(maharashtraRate)}%` : null,
    maharashtraChange != null ? `MH change ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)} pp` : null,
  ].filter(Boolean).join(" · ");

  const commonSteps = [
    `Grouping = by ${scope} (Range | Unit switch).`,
    `Period / court filter = ${period}.`,
    compareMode
      ? "Comparison = Base vs Latest (compare-only tabs visible)."
      : "Comparison = Selected period (Base vs Latest / Change / Improvement tabs hidden).",
    mhBits ? `Live Maharashtra ticks: ${mhBits}.` : "Maharashtra reference line uses statewide figures for the active metric.",
  ];

  if (id === "rates") {
    return {
      title: title || def.title,
      description: `Conviction rate by ${scope}: base vs latest. ${period}.`,
      expression: "rate% = 100 × convicted ÷ trial\nY-axis stepped 0–25 / 40 / 60 / 100 from data max",
      example: maharashtraRate == null ? "—" : `MH conviction ${fmt(maharashtraRate)}%`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "improvement" || id === "change") {
    return {
      title: title || def.title,
      description: `Change in conviction rate (pp) by ${scope}. ${period}.`,
      expression:
        "improvement_pp = latest_rate% − base_rate%\n"
        + "Marks: ≤0→0, ≤1→2, ≤3→4, ≤5→6, ≤8→8, else→10 (×10 = improvement score)",
      example: maharashtraChange == null
        ? "—"
        : `MH change ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)} pp`,
      steps: [...commonSteps, "Compare-only: hidden when Comparison = Selected period."],
    };
  }
  if (id === "score") {
    return {
      title: title || def.title,
      description: `Overall Conviction rank / score by ${scope}. ${period}.`,
      expression:
        "overall_score = w × performance_score + (1 − w) × improvement_score\n"
        + "improvement_score = improvement_marks × 10\n"
        + "Bars = rank (1 = best); area = overall score 0–100",
      example: maharashtraScore == null ? "—" : `MH overall ${fmt(maharashtraScore)}`,
      steps: commonSteps,
    };
  }
  if (id === "rate") {
    return {
      title: title || def.title,
      description: `Conviction rate ranking by ${scope}, high → low. ${period}.`,
      expression: "rate% = 100 × convicted ÷ trial\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `MH conviction ${fmt(maharashtraRate)}%`,
      steps: commonSteps,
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
    description: def.unit || "Conviction chart for the current filters.",
    expression: (def.keys || []).map(([k, label]) => `${label} ← ${k}`).join("\n") || "See table for fields.",
    steps: commonSteps,
  };
}

/** Hierarchy compare chart for Conviction (Score | Conviction Rate | Change). */
export function buildConvictionHierarchyExplain({
  metric,
  mode,
  compareMode,
  periodLabel,
  maharashtraScore,
  maharashtraRate,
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
      label: "Conviction Rate",
      expression: "rate% = 100 × convicted ÷ trial\nY-axis stepped 0–25 / 40 / 60 / 100",
      example: maharashtraRate == null ? "—" : `Maharashtra conviction ${fmt(maharashtraRate)}%`,
      note: "Uses Conviction Rate metric toggle.",
    },
    change: {
      label: "Change (pp)",
      expression: "change_pp = latest_rate% − base_rate%",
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
      `Conviction hierarchy comparison on ${m.label}. Period = ${period}. `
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
