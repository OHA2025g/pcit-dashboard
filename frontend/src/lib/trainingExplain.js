/**
 * Filter / toggle-aware Training & Firing explanations for KPI and chart (i) buttons.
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

export function trainingCountFormula({
  scope = "statewide",
  metricLabel,
  expressionKey,
  showBaseCompare,
  base,
  latest,
  count,
}) {
  const who = scope === "selection" ? "current unit/range selection" : "Maharashtra statewide";
  return {
    description:
      `${metricLabel} for ${who} in the ${showBaseCompare ? "latest" : "selected"} period. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: `Σ ${expressionKey}`,
    example: `${fmtInt(count)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function trainingRateFormula({
  scope = "statewide",
  isSingle = false,
  mode = "training",
  showBaseCompare,
  base,
  latest,
  rate,
  num,
  den,
}) {
  const who = scope === "selection"
    ? (isSingle ? "Selected unit" : "Selection")
    : "Statewide";
  const isFiring = mode === "firing";
  const label = isFiring ? "% firing completed" : "% training completed";
  const numKey = isFiring ? "completed firing" : "people trained (attendances)";
  const denKey = isFiring ? "total officers and men" : "approved strength (men)";
  return {
    description:
      `${who} ${label} for the ${showBaseCompare ? "latest" : "selected"} period. `
      + `Rate = ${numKey} ÷ ${denKey} × 100. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: `(Σ ${numKey} ÷ Σ ${denKey}) × 100`,
    example: rate == null
      ? "—"
      : `${fmt(rate)}% (${fmtInt(num)} ÷ ${fmtInt(den)})`,
  };
}

export function trainingTargetFormula({
  showBaseCompare,
  base,
  latest,
  targetPct,
  targetSub,
}) {
  return {
    description:
      `Pro-rated annual training target for the active period under the current comparison/grain. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression:
      "Annual target = 100%\n"
      + "Selected monthly → 100 ÷ 12\n"
      + "Selected quarterly → 100 ÷ 4\n"
      + "Base vs Latest / YTD → 100 × FY month index ÷ 12",
    example: targetPct == null
      ? "No target for this period"
      : `${fmt(targetPct)}% · ${targetSub || periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function trainingGapFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  gap,
  stillToTrain,
  rate,
  targetPct,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description:
      `${who} gap to the period target (% trained − target). Still-to-train is how many more people `
      + `are needed to hit the target headcount. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression:
      "gap pp = % trained − target %\n"
      + "still to train = max(0, round((target% ÷ 100) × strength − trained))",
    example: gap == null
      ? "—"
      : `${fmt(rate)}% − ${fmt(targetPct)}% = ${gap > 0 ? "▲" : gap < 0 ? "▼" : ""}${fmt(Math.abs(gap))} pp`
        + (stillToTrain == null ? "" : ` · still ${fmtInt(stillToTrain)}`),
  };
}

export function trainingMhScoreFormula({
  mode = "training",
  showBaseCompare,
  base,
  latest,
  score,
  scoredCount,
  topUnit,
}) {
  const label = mode === "combined" ? "combined score" : "overall score";
  return {
    description:
      `Mean of unit ${label}s across score-eligible units. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: mode === "combined"
      ? "Avg(unit combined score)\nCombined = (training weight × training score) + (firing weight × firing score)"
      : mode === "firing"
        ? "Avg(unit overall score)\nFiring overall ≈ completion %"
        : "Avg(unit overall score)\nTraining overall = ranking marks × 10 (0–100)",
    example: score == null
      ? "No scored units"
      : `Avg ${label} = ${fmt(score)} · ${fmtInt(scoredCount)} scored`
        + (topUnit ? ` · #1 ${topUnit}` : ""),
  };
}

export function trainingSelectionScoreFormula({
  isSingle,
  mode = "training",
  showBaseCompare,
  base,
  latest,
  score,
}) {
  const label = mode === "combined" ? "combined score" : "overall score";
  return {
    description: isSingle
      ? `${mode === "combined" ? "Combined" : "Overall"} score for the selected unit. ${periodScope({ showBaseCompare, base, latest })}.`
      : `Mean of unit ${label}s for scored units in the current selection. ${periodScope({ showBaseCompare, base, latest })}.`,
    expression: isSingle
      ? (mode === "combined"
        ? "Unit combined score\nCombined = (w_t × training) + (w_f × firing)"
        : "Unit overall score")
      : `Avg(unit ${label} in selection)`,
    example: score == null
      ? "No scored units in selection"
      : `${label} = ${fmt(score)} · ${periodScope({ showBaseCompare, base, latest })}`,
  };
}

export function trainingOnTrackFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  onTrack,
  pool,
  targetPct,
}) {
  const who = scope === "selection" ? "in the current selection" : "statewide";
  return {
    description:
      `Count of units ${who} whose % trained is at or above the period target. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "Count(unit % trained ≥ period target %)",
    example: pool == null
      ? "—"
      : `${fmtInt(onTrack)} of ${fmtInt(pool)} at/above ${fmt(targetPct)}%`,
  };
}

export function trainingAboveStateFormula({
  scope = "statewide",
  mode = "firing",
  showBaseCompare,
  base,
  latest,
  aboveCount,
  pool,
  benchmark,
}) {
  const who = scope === "selection" ? "in the current selection" : "statewide";
  const metric = mode === "combined"
    ? "combined score higher than Maharashtra"
    : "% completed higher than Maharashtra";
  return {
    description:
      `Count of units ${who} with ${metric}. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: mode === "combined"
      ? "Count(unit combined score > Maharashtra combined score)"
      : "Count(unit completion % > Maharashtra completion %)",
    example: pool == null
      ? "—"
      : `${fmtInt(aboveCount)} of ${fmtInt(pool)} above ${fmt(benchmark)}${mode === "combined" ? "" : "%"}`,
  };
}

export function trainingStillFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  still,
  den,
  num,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  return {
    description:
      `${who} officers still to complete firing (annual target 100% of officers and men). `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "still = max(0, strength − completed)",
    example: still == null
      ? "—"
      : `${fmtInt(den)} − ${fmtInt(num)} = ${fmtInt(still)} remaining`,
  };
}

export function trainingBestLowestFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  bestUnit,
  bestRate,
  worstUnit,
  worstRate,
}) {
  const where = scope === "selection" ? "within the current selection" : "statewide";
  return {
    description:
      `Best (highest completion %) and lowest unit ${where} for the active period. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "argmax(completion %), argmin(completion %)",
    example: bestUnit
      ? `${bestUnit} ${fmt(bestRate)}% · lowest ${worstUnit || "—"} ${fmt(worstRate)}%`
      : "No units with completion %",
  };
}

export function trainingCombinedRateFormula({
  scope = "statewide",
  kind = "training",
  showBaseCompare,
  base,
  latest,
  rate,
  firePeriodLabel,
  targetPct,
}) {
  const who = scope === "selection" ? "Selection" : "Statewide";
  if (kind === "firing") {
    return {
      description:
        `${who} firing completion % in Combined view (calendar YTD window${firePeriodLabel ? `: ${firePeriodLabel}` : ""}). `
        + `${periodScope({ showBaseCompare, base, latest })}.`,
      expression: "firing % = 100 × completed ÷ officers and men",
      example: rate == null ? "—" : `${fmt(rate)}% · ${firePeriodLabel || "YTD"}`,
    };
  }
  return {
    description:
      `${who} training % trained in Combined view. `
      + (targetPct != null ? `Period target ${fmt(targetPct)}%. ` : "")
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "training % = 100 × attendances ÷ approved strength",
    example: rate == null
      ? "—"
      : `${fmt(rate)}%`
        + (targetPct != null ? ` · target ${fmt(targetPct)}%` : ""),
  };
}

export function trainingWeightedScoreFormula({
  kind = "training",
  showBaseCompare,
  base,
  latest,
  score,
  weightPct,
}) {
  const label = kind === "firing" ? "Firing score" : "Training score";
  return {
    description:
      `${label} component used in the Combined overall. Weight ${fmtInt(weightPct)}%. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: kind === "firing"
      ? "firing score ≈ completion % (0–100)"
      : "training score = ranking marks × 10 (0–100)",
    example: score == null
      ? "—"
      : `${fmt(score)} · weight ${fmtInt(weightPct)}%`,
  };
}

export function trainingBestUnitFormula({
  scope = "statewide",
  showBaseCompare,
  base,
  latest,
  unit,
  combinedScore,
}) {
  const where = scope === "selection" ? "in the current selection" : "statewide";
  return {
    description:
      `Unit with the highest combined score ${where}. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression: "argmax(unit combined score)",
    example: unit
      ? `${unit}${combinedScore != null ? ` · Combined ${fmt(combinedScore)}` : ""}`
      : "No scored units",
  };
}

export function trainingRankFormula({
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
      `Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range `
      + `and places gained/lost in rate-rank vs the base period. `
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

export function trainingBestWorstRankFormula({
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
 * Training rate / cumulative trend (i).
 */
export function buildTrainingTrendExplain({
  title,
  isCumulative,
  grainLabel,
  showBaseCompare,
  base,
  latest,
  hasOverlaySeries,
  hasUnitSeries,
  hasRangeSeries,
  fyLabel,
  targetPct,
  mhLatestRate,
  dataMax,
}) {
  const shade = isCumulative
    ? "Apr–May often shaded as no data; Selected band marks the Base→Latest window on the cumulative axis."
    : (showBaseCompare
      ? "Shaded bands: Base (beige) and Latest (blue-grey)."
      : "Shaded band: single Selected label for the chosen period when Selected period mode is active.");
  const series = hasOverlaySeries
    ? `Solid lines = selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")}; `
      + (isCumulative ? "navy = Maharashtra; green dashed = target." : "dashed orange = Maharashtra.")
    : (isCumulative
      ? "Navy = Maharashtra (or selection); green dashed = period target."
      : "Solid = Maharashtra (or selection); dashed orange = Maharashtra when a unit/range is selected.");

  if (isCumulative) {
    return {
      title: title || "Cumulative % Trained Vs Target",
      description:
        `Cumulative % trained from April (FY start${fyLabel ? `, ${fyLabel}` : ""}) through each month, `
        + `compared with the pro-rated annual target. `
        + `${periodScope({ showBaseCompare, base, latest })}.`,
      expression:
        "cumulative % = 100 × Σ people trained (Apr → month) ÷ approved strength\n"
        + "target % = 100 × FY month index ÷ 12\n"
        + yAxisNote(dataMax),
      example: [
        mhLatestRate == null ? null : `Maharashtra ${fmt(mhLatestRate)}%`,
        targetPct == null ? null : `target ${fmt(targetPct)}%`,
      ].filter(Boolean).join(" · ") || "—",
      steps: [
        series,
        shade,
        "Toggle Cumulative | Monthly to switch this chart and explanation.",
        "Apr–May submissions are often missing and count as zero toward the cumulative total.",
      ],
    };
  }

  return {
    title: title || "Training Rate",
    description:
      `${grainLabel} training rate (attendances ÷ approved strength × 100) under the current filters. `
      + `Comparison = ${showBaseCompare ? "Base vs Latest" : "Selected period"}. `
      + `${periodScope({ showBaseCompare, base, latest })}.`,
    expression:
      `rate % = 100 × attendances ÷ approved strength\nGrain = ${grainLabel}\n${yAxisNote(dataMax)}`,
    example: mhLatestRate == null
      ? "—"
      : `Maharashtra ${fmt(mhLatestRate)}% · ${grainLabel} grain.`,
    steps: [
      series,
      shade,
      "Toggle Cumulative | Monthly for cumulative vs period rate; Month | Quarter only changes bucketing.",
      "Approved strength stays the denominator; Month/Quarter does not change the formula.",
    ],
  };
}

/**
 * Training vs Firing scatter (Combined) (i).
 */
export function buildTrainingVsFiringScatterExplain({
  showBaseCompare,
  base,
  latest,
  trainingPeriodLabel,
  mhTrainingRate,
  mhFiringRate,
}) {
  return {
    title: "Training Vs Firing: Where Each Unit Stands",
    description:
      `Scatter of every unit’s training % (X) against firing completion % (Y). `
      + `Orange dashed lines mark Maharashtra on each axis. `
      + `${periodScope({ showBaseCompare, base, latest })}.`
      + (trainingPeriodLabel ? ` Training axis period = ${trainingPeriodLabel}.` : ""),
    expression:
      "X = training_rate % · Y = firing_rate %\n"
      + "Maharashtra lines = statewide mean training % and firing %",
    example: [
      mhTrainingRate == null ? null : `MH training ${fmt(mhTrainingRate)}%`,
      mhFiringRate == null ? null : `MH firing ${fmt(mhFiringRate)}%`,
    ].filter(Boolean).join(" · ") || "—",
    steps: [
      "Dot colour = combined performance category.",
      "Top-right of the Maharashtra cross = Strong on both; bottom-left = Weak on both.",
      "Click a dot to add or remove that unit in the filters; other dots dim when a selection is active.",
    ],
  };
}

/**
 * ChartsPanel Training / Firing chart (i).
 */
export function buildTrainingPanelChartExplain({
  def,
  chartId,
  title,
  byRange,
  compareMode,
  filterLabel,
  maharashtraScore,
  maharashtraRate,
  chartVariant = "training",
}) {
  if (!def) return null;
  const scope = byRange ? "range" : "unit";
  const period = filterLabel || (compareMode ? "Base → Latest" : "Selected period");
  const id = def.id || chartId;
  const isFiring = chartVariant === "firing";

  const mhBits = [
    maharashtraScore != null ? `MH overall ${fmt(maharashtraScore)}` : null,
    maharashtraRate != null
      ? (isFiring ? `MH completion ${fmt(maharashtraRate)}%` : `MH % trained ${fmt(maharashtraRate)}%`)
      : null,
  ].filter(Boolean).join(" · ");

  const commonSteps = [
    `Grouping = by ${scope} (Range | Unit switch).`,
    `Period filter = ${period}.`,
    compareMode
      ? "Comparison = Base vs Latest (headcount / % trained compare tabs shown)."
      : "Comparison = Selected period (Base vs Latest headcount tabs hidden for Training/Firing; Combined may still show).",
    mhBits ? `Live Maharashtra ticks: ${mhBits}.` : "Maharashtra reference line uses statewide figures for the active metric.",
  ];

  if (id === "rates") {
    return {
      title: title || def.title,
      description: `Training % trained vs target by ${scope} (sorted high → low). ${period}.`,
      expression: "rate % = 100 × attendances ÷ approved strength\nBars: Base % · Latest %",
      example: maharashtraRate == null ? "—" : `MH % trained ${fmt(maharashtraRate)}%`,
      steps: [...commonSteps, yAxisNote(maharashtraRate)],
    };
  }
  if (id === "trained") {
    return {
      title: title || def.title,
      description: `People trained by ${scope}: base vs latest. ${period}.`,
      expression: "Bars = Σ people trained (attendances)",
      example: "Light bar = base; dark bar = latest.",
      steps: commonSteps,
    };
  }
  if (id === "headcount") {
    return {
      title: title || def.title,
      description: `Unit headcount (approved strength) by ${scope}: base vs latest. ${period}.`,
      expression: "Bars = Σ approved strength (men)",
      example: "Light bar = base; dark bar = latest.",
      steps: commonSteps,
    };
  }
  if (id === "completion") {
    return {
      title: title || def.title,
      description: `Firing completion % by ${scope}. ${period}.`,
      expression: "completion % = 100 × completed ÷ officers and men",
      example: maharashtraRate == null ? "—" : `MH completion ${fmt(maharashtraRate)}%`,
      steps: [...commonSteps, yAxisNote(maharashtraRate)],
    };
  }
  if (id === "remaining") {
    return {
      title: title || def.title,
      description: `Completed firing vs remaining officers by ${scope}. ${period}.`,
      expression: "Completed = latest_num\nRemaining = strength − completed",
      example: "Stacked / paired bars for completed and remaining.",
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
    description: def.unit || "Training chart for the current filters.",
    expression: (def.keys || []).map(([k, label]) => `${label} ← ${k}`).join("\n") || "See table for fields.",
    steps: commonSteps,
  };
}

/** Hierarchy compare for Training / Firing / Combined. */
export function buildTrainingHierarchyExplain({
  metric,
  mode,
  compareMode,
  periodLabel,
  rateMetricLabel = "% Trained",
  maharashtraScore,
  maharashtraRate,
  maharashtraChange,
  maharashtraTrainingScore,
  maharashtraFiringScore,
  includeTrainingCombinedScores = false,
}) {
  const period = periodLabel || (compareMode ? "Base → Latest" : "Selected period");
  const grouping = mode === "unit"
    ? "Bars: selected unit · its range · Maharashtra"
    : "Bars: selected range · Maharashtra";

  const byMetric = {
    score: {
      label: includeTrainingCombinedScores ? "Combined Score" : "Overall Score",
      expression: includeTrainingCombinedScores
        ? "combined = (training weight × training score) + (firing weight × firing score)\nY-axis 0–100"
        : "overall = ranking / completion policy score\nY-axis 0–100",
      example: maharashtraScore == null ? "—" : `Maharashtra score ${fmt(maharashtraScore)}`,
      note: "Uses Overall / Combined Score metric toggle.",
    },
    training_score: {
      label: "Training Score",
      expression: "training score = ranking marks × 10 (0–100)",
      example: maharashtraTrainingScore == null ? "—" : `Maharashtra training ${fmt(maharashtraTrainingScore)}`,
      note: "Combined view only · Training Score toggle.",
    },
    firing_score: {
      label: "Firing Score",
      expression: "firing score ≈ completion % (0–100)",
      example: maharashtraFiringScore == null ? "—" : `Maharashtra firing ${fmt(maharashtraFiringScore)}`,
      note: "Combined view only · Firing Score toggle.",
    },
    rate: {
      label: rateMetricLabel,
      expression: rateMetricLabel.toLowerCase().includes("completion")
        ? "completion % = 100 × completed ÷ officers and men"
        : "% trained = 100 × attendances ÷ approved strength",
      example: maharashtraRate == null ? "—" : `Maharashtra ${fmt(maharashtraRate)}%`,
      note: `Uses ${rateMetricLabel} metric toggle.`,
    },
    change: {
      label: "Improvement",
      expression: "improvement pp = latest % − base %",
      example: maharashtraChange == null
        ? "—"
        : `Maharashtra change ${maharashtraChange >= 0 ? "+" : ""}${fmt(maharashtraChange)} pp`,
      note: "Only meaningful under Base vs Latest; often hidden for Firing (single YTD window).",
    },
  };

  const m = byMetric[metric] || byMetric.score;
  return {
    title: mode === "unit" ? "Unit Vs Its Range Vs Maharashtra" : "Range Vs Maharashtra",
    description:
      `Training hierarchy comparison on ${m.label}. Period = ${period}. `
      + "Active metric toggle drives which values are plotted and which formula this dialog shows.",
    expression: m.expression,
    example: m.example,
    steps: [
      grouping,
      m.note,
      compareMode
        ? "Comparison = Base vs Latest (improvement metric available when periods differ)."
        : "Comparison = Selected period (improvement may be unavailable).",
      "Click a bar group to remove that unit/range from the filter selection.",
    ],
  };
}
