/**
 * Info-panel copy for Overview DISHA gauge cards.
 * Each entry lists the on-card parameters and how they are calculated.
 */

const BANDS = [
  "Score ≥ 90 → Excellent / Top performer (dark green)",
  "Score ≥ 75 → Good performer (green)",
  "Score ≥ 60 → Moderate performer (amber)",
  "Score ≥ 40 → Needs improvement (burgundy)",
  "Score < 40 → Low performer (red)",
];

const COMMON_SCORE = {
  name: "Domain score (gauge centre)",
  logic:
    "Statewide mean of each unit’s overall_score (0–100) for the active Overview filters (period grain, base/latest or selected period, and domain type filters when shown).",
  expression:
    "domain_score = Avg(unit overall_score)\nover unit rows that have an overall_score",
};

const COMMON_BADGE = {
  name: "Performer badge",
  logic:
    "Colour band from the domain score only (not from the footer rate). Same thresholds as the Overview DISHA score cards.",
  expression: BANDS.join("\n"),
};

const COMMON_MAP = {
  name: "Click / Shown on map",
  logic:
    "Selecting the card colours the Maharashtra map from that domain’s unit scores and rank categories. Overview period filters still apply.",
};

/**
 * @typedef {{ name: string, logic: string, expression?: string }} GaugeParam
 * @typedef {{ title: string, summary: string, parameters: GaugeParam[] }} GaugeExplain
 */

/** @type {Record<string, GaugeExplain>} */
export const OVERVIEW_GAUGE_EXPLAIN = {
  disha: {
    title: "Overall DISHA Score",
    summary:
      "Single statewide composite of the six domain gauges. It is not a separate scoring engine — it averages the six domain scores already shown on the other cards.",
    parameters: [
      {
        name: "Gauge value",
        logic:
          "Equal-weight average of Conviction, 60-90 Charge Sheet, 112, HSP, Cyber, and Training domain scores (any domain missing a score is skipped).",
        expression:
          "DISHA = (Σ domain_score) ÷ (number of domains with a score)\nEach domain_score = Avg(unit overall_score) for that domain",
      },
      COMMON_BADGE,
      {
        name: "Footer — Average of the 6 domain scores",
        logic: "Plain-language reminder that DISHA is the mean of the six domain gauges, not a seventh independent KPI.",
      },
      COMMON_MAP,
    ],
  },

  conviction: {
    title: "Conviction",
    summary:
      "Measures how units convert trial cases into convictions, then blends current performance with improvement over the base period.",
    parameters: [
      {
        ...COMMON_SCORE,
        expression:
          "unit overall_score = 0.70 × performance_score + 0.30 × improvement_score\nperformance_score = min–max scale of latest conviction rate in the cohort (0–100)\nimprovement_score = marks from (latest_rate − base_rate) pp bands × 10\ndomain_score = Avg(unit overall_score)",
      },
      {
        name: "Footer — Conviction rate",
        logic:
          "Statewide latest conviction rate from summed counts (not an average of unit rates).",
        expression:
          "conviction_rate% = 100 × Σ convicted_cases ÷ Σ trial_cases\n(for the Latest / selected period)",
      },
      COMMON_BADGE,
      {
        name: "Court type filter (when this gauge is active)",
        logic:
          "JMFC, Session, or Both scopes which case types enter the score and the footer rate.",
      },
      COMMON_MAP,
    ],
  },

  timeliness: {
    title: "60-90 Charge Sheet",
    summary:
      "Measures charge-sheets filed within the 60/90-day deadline, then blends latest performance with improvement versus base.",
    parameters: [
      {
        ...COMMON_SCORE,
        expression:
          "unit overall_score = 0.70 × performance_score + 0.30 × improvement_score\nperformance from latest within-time rate (cohort min–max)\nimprovement from (latest − base) pp mark bands\ndomain_score = Avg(unit overall_score)",
      },
      {
        name: "Footer — Filed within 60/90 days",
        logic:
          "Statewide share of registered cases charge-sheeted within time in the Latest / selected period.",
        expression:
          "within_time_rate% = 100 × Σ charge-sheeted_within_time ÷ Σ registered_cases",
      },
      COMMON_BADGE,
      {
        name: "Case type filter (when this gauge is active)",
        logic: "60 Day, 90 Day, or Both scopes the deadline cohort used for scoring and the footer rate.",
      },
      COMMON_MAP,
    ],
  },

  emergency112: {
    title: "112",
    summary:
      "Emergency 112 response quality: response-time marks and share of actionable calls closed within the target window, blended into an overall score.",
    parameters: [
      {
        ...COMMON_SCORE,
        expression:
          "unit performance mixes time marks (response seconds bands) and % closed ≤100m marks (policy weights, default ~80/20 of performance)\noverall_score = 0.70 × performance + 0.30 × improvement\n(when Base = Latest / selected period, improvement is undefined and overall uses performance only)\ndomain_score = Avg(unit overall_score)",
      },
      {
        name: "Footer — Calls attended in target time",
        logic:
          "Statewide % of actionable calls closed within the target time window for the Latest / selected period (the % closed ≤100m style rate used on Overview).",
        expression:
          "closure_rate% = 100 × Σ events_closed_in_target ÷ Σ actionable_calls",
      },
      COMMON_BADGE,
      COMMON_MAP,
    ],
  },

  hsp: {
    title: "HSP",
    summary:
      "Highway Safety Patrol score from accident and fatality burden (lower counts are better), combining performance and improvement.",
    parameters: [
      {
        ...COMMON_SCORE,
        expression:
          "Performance blends accident and killed components (policy weights; killed weighted higher)\nImprovement uses change in those counts/rates versus base\noverall_score = 0.70 × performance + 0.30 × improvement (policy)\ndomain_score = Avg(unit overall_score)",
      },
      {
        name: "Footer — Deaths per 100 accidents",
        logic:
          "Statewide fatality intensity in the Latest / selected period.",
        expression:
          "deaths_per_100 = 100 × Σ fatalities ÷ Σ accidents",
      },
      COMMON_BADGE,
      COMMON_MAP,
    ],
  },

  cybercrime: {
    title: "Cyber",
    summary:
      "Financial-fraud cyber performance from Detection, Freeze, and Recovery, with a minimum registered-cases rule for ranking.",
    parameters: [
      {
        ...COMMON_SCORE,
        expression:
          "performance = 0.40×detection_norm + 0.40×freeze_norm + 0.20×recovery_norm\n(each metric min–max scaled in the eligible pool)\noverall_score = 0.70 × performance + 0.30 × improvement\nUnits below min registered cases (scaled by period grain) or nodal units are Not scored\ndomain_score = Avg(scored unit overall_score)",
      },
      {
        name: "Footer — Detection rate",
        logic:
          "Statewide latest detection rate from summed registered/detected cases.",
        expression:
          "detection_rate% = 100 × Σ detected ÷ Σ registered\n(capped at 100% per unit before statewide roll-up where applicable)",
      },
      COMMON_BADGE,
      {
        name: "Map categories (when Cyber is on the map)",
        logic:
          "Unit map colours use equal quintiles of overall rank among eligible units (Top 20% … Bottom 20%), which can differ from this gauge’s score-band badge.",
      },
      COMMON_MAP,
    ],
  },

  training: {
    title: "Training",
    summary:
      "Refresher training / firing / combined score for the Overview Training Type filter. The footer metric follows the selected type.",
    parameters: [
      {
        name: "Domain score (gauge centre)",
        logic:
          "Mean of unit overall scores for the active Training Type (Training, Firing, or Combined) under Overview period filters.",
        expression:
          "Training: marks from % people trained bands → ranked overall_score\nFiring: completion % ranked into overall_score\nCombined: blend of Training and Firing unit scores\ndomain_score = Avg(unit overall_score)",
      },
      {
        name: "Footer — % people trained / % firing completed / Combined score",
        logic:
          "Training: statewide people trained ÷ approved strength (men).\nFiring: statewide completed firing ÷ officers & staff.\nCombined: shows the combined domain score caption when that type is selected.",
        expression:
          "Training: rate% = 100 × Σ trained ÷ Σ approved_strength\nFiring: rate% = 100 × Σ completed_firing ÷ Σ strength",
      },
      COMMON_BADGE,
      {
        name: "Training type filter (when this gauge is active)",
        logic:
          "Switches the gauge, footer, and map between Training, Firing, and Combined scoring.",
      },
      COMMON_MAP,
    ],
  },
};

export function overviewGaugeExplain(key) {
  return OVERVIEW_GAUGE_EXPLAIN[key] || null;
}
