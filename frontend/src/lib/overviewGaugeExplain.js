/**
 * Overview DISHA gauge-card explanations (info “i” popup).
 * Each entry documents every value shown on the card and how it is derived.
 */

const SCORE_BANDS = [
  "≥ 90 → Excellent / Top Performer",
  "75–89 → Good Performer",
  "60–74 → Moderate Performer",
  "40–59 → Needs Improvement",
  "< 40 → Low Performer",
];

const DOMAIN_SCORE_BLEND =
  "Base vs Latest: unit overall = (70% × Performance) + (30% × Improvement).\n"
  + "Selected period: unit overall = Performance only.\n"
  + "Domain score on the gauge = average of unit overall scores statewide (scored units only).";

export const OVERVIEW_GAUGE_EXPLAIN = {
  disha: {
    title: "Overall DISHA Score",
    description:
      "Composite statewide score on the leftmost Overview gauge. It rolls up the six DISHA domain gauges "
      + "(Conviction, 60-90 Charge Sheet, 112, HSP, Cyber, Training) under the active period and comparison filters.",
    expression:
      "Statewide DISHA (gauge)\n"
      + "  = mean of available domain statewide scores\n"
      + "  = (Conviction + 60-90 + 112 + HSP + Cyber + Training) ÷ N\n"
      + "  where N = count of domains that currently have a score (omit-null)\n"
      + "\n"
      + "Each domain statewide score\n"
      + "  = average of unit overall scores in that domain (scored units only)\n"
      + "\n"
      + "Typical unit overall (Conviction / 60-90 / 112 / HSP / Cyber)\n"
      + "  Base vs Latest = (70% × Performance) + (30% × Improvement)\n"
      + "  Selected period = Performance only\n"
      + "\n"
      + "Unit DISHA on the map\n"
      + "  = equal-weight omit-null mean of that unit’s six domain overall scores",
    parameters: [
      {
        name: "1. What the gauge shows",
        logic:
          "A single 0–100 composite for Maharashtra under the current Overview filters "
          + "(period type / grain, Base vs Latest or Selected period). "
          + "It is not a separate dataset — it is derived only from the six domain scores shown on the other gauges.",
      },
      {
        name: "2. Statewide DISHA formula",
        logic:
          "Take each domain’s statewide average overall score (the number on that domain’s gauge). "
          + "Average only the domains that have a score; skip domains that are not scored for the active filters. "
          + "Default policy gives each of the six domains equal weight (1/6); when a domain is missing, weights are renormalised over the remaining domains (omit-null mean).",
        formula:
          "DISHA = Σ (domain_score_i) / N\n"
          + "Domains: Conviction, 60-90 Charge Sheet, 112, HSP, Cyber, Training",
      },
      {
        name: "3. How each domain score is built",
        logic:
          "For every domain, each police unit receives an overall score; the domain gauge is the statewide mean of those unit scores (scored units only).\n"
          + "• Conviction — performance from latest conviction rate (cohort min–max 0–100); Base vs Latest overall ≈ 70% performance + 30% improvement; Selected period Overall = Performance only. Court type (JMFC / Session / Both) applies when that gauge is selected.\n"
          + "• 60-90 Charge Sheet — same as Conviction using within-time filing rate; case deadline type (60 / 90 / Both) when selected.\n"
          + "• 112 — Excel Explanation: min–max response-time and %≤100m scores blended 70/30 into Final Performance; Base vs Latest Overall = 70% performance + 30% improvement; Selected period Overall = Final Performance only.\n"
          + "• HSP — lower accidents/fatalities score better (policy accident vs killed weights inside performance); Base vs Latest 70/30 with improvement; Selected period Overall = Performance only.\n"
          + "• Cyber — performance = Detection 40% + Freeze 40% + Recovery 20% (cohort-scaled); Base vs Latest 70/30 with improvement; Selected period Overall = Performance only. Min-cases eligibility and nodal cyber stations excluded from ranking.\n"
          + "• Training — overall is always performance-only (marks from % trained, firing completion, or Combined blend); no improvement weight.",
      },
      {
        name: "4. Unit overall score (inside each domain)",
        logic:
          "Base vs Latest (Conviction / 60-90 / 112 / HSP / Cyber):",
        formula:
          "overall = (0.70 × performance_score) + (0.30 × improvement_score)\n"
          + "Selected period / Training: overall = performance_score\n"
          + "performance_score ∈ [0, 100] · improvement_score ∈ [0, 100] (policy may adjust weights)",
      },
      {
        name: "5. Performance badge on this card",
        logic:
          `Absolute score bands on the composite DISHA value (same bands as domain Overview gauges):\n${SCORE_BANDS.join("\n")}\n`
          + "These badge bands are independent of map rank clubbing (Top ≤10, Good ≤20, …).",
      },
      {
        name: "6. Footer — Average of the 6 domain scores",
        logic:
          "Caption confirming the composite definition. Live N may be less than 6 if some domains have no score for the current filters.",
      },
      {
        name: "7. Map (Overall DISHA view)",
        logic:
          "Selecting this card first computes each unit’s DISHA composite (equal-weight omit-null mean of Conviction, 60-90, 112, HSP, Training and Cyber overall scores). "
          + "Units are then ranked high → low by that score and coloured with the same Admin Rank Categories as Conviction / Combined Index "
          + "(default: ranks 1–10 Top Performer, 11–20 Good, 21–30 Moderate, 31–40 Needs Improvement, 41+ Low Performer). "
          + "Map colours follow rank clubbing — not the absolute Excellent/Good badge bands on this gauge card.",
      },
      {
        name: "8. Filters that change the number",
        logic:
          "• Period type (Monthly / Quarterly / Half-yearly / Yearly) changes which facts are aggregated.\n"
          + "• Base vs Latest uses two periods for performance (latest) and improvement (base → latest).\n"
          + "• Selected period sets base = latest so improvement does not dilute domain scores.\n"
          + "• Domain-specific type filters (court type, 60/90 case type, training type) apply when those gauges are selected and feed into their domain scores — and therefore into DISHA.",
      },
    ],
    steps: [
      "Score each unit in each of the six DISHA domains under the active Overview filters.",
      "Compute each domain’s statewide score = average of that domain’s unit overall scores (scored units only).",
      "DISHA gauge = equal-weight mean of the domain scores that exist (omit domains with no score).",
      "Badge the gauge with absolute score bands (≥90 Excellent … <40 Low).",
      "On the map: compute each unit’s omit-null DISHA mean, rank units high → low, then colour by policy rank clubbing (same bands as Conviction).",
    ],
    example:
      "If the six domain gauges are 40, 50, 60, 55, 45 and 20, DISHA = (40+50+60+55+45+20) ÷ 6 = 45. "
      + "If Cyber is missing, DISHA = (40+50+60+55+45) ÷ 5 = 50.",
  },

  conviction: {
    title: "Conviction",
    description:
      "Statewide Conviction domain score and the underlying conviction rate for the selected court type and periods.",
    expression: DOMAIN_SCORE_BLEND,
    parameters: [
      {
        name: "Domain score (gauge)",
        logic:
          "Mean of unit overall scores. Each unit is ranked after scoring:\n"
          + "• Performance score = unit’s latest conviction rate scaled 0–100 vs the statewide min/max cohort.\n"
          + "• Improvement = latest rate − base rate (percentage points), converted to marks then ×10 → improvement score (0–100).\n"
          + "• Base vs Latest: Overall = 70% performance + 30% improvement (policy weights).\n"
          + "• Selected period: Overall = Performance (no improvement term).",
      },
      {
        name: "Footer — Conviction rate",
        logic:
          "Statewide rate for Latest: (Σ convicted cases ÷ Σ trial cases) × 100 for the active court type (JMFC / Session / Both).",
      },
      {
        name: "Performance badge",
        logic:
          `From the domain score using absolute bands:\n${SCORE_BANDS.join("\n")}`,
      },
      {
        name: "Map",
        logic:
          "Colours districts by unit category from overall rank clubbing (e.g. ranks 1–10 Top Performer), not from these absolute score bands.",
      },
    ],
    steps: [
      "Court type filter (when this gauge is selected) scopes both the rate and the domain score.",
      "Base vs Latest uses two periods; Selected period sets Overall = Performance only (no improvement term).",
    ],
  },

  timeliness: {
    title: "60-90 Charge Sheet",
    description:
      "Charge-sheet timeliness domain score and the share of cases filed within the 60/90-day deadline.",
    expression: DOMAIN_SCORE_BLEND,
    parameters: [
      {
        name: "Domain score (gauge)",
        logic:
          "Same model as Conviction using within-time filing rate. Base vs Latest: 70% performance + 30% improvement. Selected period: Overall = Performance only.",
      },
      {
        name: "Footer — Filed within 60/90 days",
        logic:
          "Statewide Latest within-time rate: (Σ charge-sheeted within time ÷ Σ registered cases) × 100 for the active case deadline type (60 Day / 90 Day / Both).",
      },
      {
        name: "Performance badge",
        logic:
          `From the domain score:\n${SCORE_BANDS.join("\n")}`,
      },
      {
        name: "Map",
        logic:
          "District colours follow overall-rank categories for this domain under the active filters.",
      },
    ],
  },

  emergency112: {
    title: "112",
    description:
      "Emergency 112 domain score and the share of actionable calls closed within the target attendance time.",
    expression:
      "Unit score blends response-time performance and % closed ≤100m (policy time/pct weights),\n"
      + "then overall = 70% performance + 30% improvement (when base ≠ latest).",
    parameters: [
      {
        name: "Domain score (gauge)",
        logic:
          "Statewide average of unit overall scores. Performance is Excel-style min–max of latest response time (lower better) and % closed ≤100m, blended 70/30. Base vs Latest: Overall = 70% Final Performance + 30% Final Improvement. Selected period: Overall = Final Performance (no improvement term).",
      },
      {
        name: "Footer — Calls attended in target time",
        logic:
          "Statewide Latest closure rate: events closed within the target time window ÷ actionable calls (shown as %).",
      },
      {
        name: "Performance badge",
        logic:
          `From the domain score:\n${SCORE_BANDS.join("\n")}`,
      },
      {
        name: "Map",
        logic:
          "Uses overall-rank category clubbing for 112 units (Conviction-style labels).",
      },
    ],
  },

  hsp: {
    title: "HSP",
    description:
      "Highway Safety Patrol domain score and the fatality burden per 100 accidents.",
    expression:
      "Lower accidents / fatalities score better.\n"
      + "Base vs Latest: Overall ≈ 70% performance + 30% improvement (policy).\n"
      + "Selected period: Overall = Performance only.",
    parameters: [
      {
        name: "Domain score (gauge)",
        logic:
          "Average unit overall score. Performance rewards lower accident and fatality counts (policy splits accident vs killed weights). Base vs Latest blends with improvement; Selected period uses Performance only.",
      },
      {
        name: "Footer — Deaths per 100 accidents",
        logic:
          "Statewide Latest: (Σ fatalities ÷ Σ accidents) × 100. Higher is worse for road safety; it is a context metric, not the gauge score itself.",
      },
      {
        name: "Performance badge",
        logic:
          `From the domain score:\n${SCORE_BANDS.join("\n")}`,
      },
      {
        name: "Map",
        logic:
          "District fills use HSP overall-rank categories under the active period filters.",
      },
    ],
  },

  cybercrime: {
    title: "Cyber",
    description:
      "Financial-fraud Cyber Crime domain score and the statewide detection rate.",
    expression:
      "Unit performance = weighted mix of Detection / Freeze / Recovery (default 40% / 40% / 20%).\n"
      + "Base vs Latest: overall = 70% performance + 30% improvement.\n"
      + "Selected period: Overall = Performance only.\n"
      + "Category on the map uses rank quintiles over eligible units.",
    parameters: [
      {
        name: "Domain score (gauge)",
        logic:
          "Average overall score of rank-eligible units. Units need enough registered cases in the window (min-cases rule; scaled down for short monthly/quarterly grains). Nodal cyber stations are excluded from ranking. Selected period does not apply the improvement blend.",
      },
      {
        name: "Footer — Detection rate",
        logic:
          "Statewide Latest: (Σ detected ÷ Σ registered) × 100 for financial-fraud rows in the active period grain.",
      },
      {
        name: "Performance badge",
        logic:
          `From the domain score:\n${SCORE_BANDS.join("\n")}`,
      },
      {
        name: "Map",
        logic:
          "Eligible units are split into five equal rank bands (top 20% → Top Performer … bottom 20% → Low Performer).",
      },
    ],
  },

  training: {
    title: "Training",
    description:
      "Training domain score for the Training Type selected in Overview filters (Training / Firing / Combined).",
    expression:
      "Training type: marks from % people trained → overall score & rank.\n"
      + "Firing type: completion % drives score.\n"
      + "Combined: blends Training and Firing unit scores.",
    parameters: [
      {
        name: "Domain score (gauge)",
        logic:
          "Statewide average overall score for the active Training Type. Training uses ranking marks from % of approved strength trained; Firing uses firing completion; Combined merges both per scoring rules.",
      },
      {
        name: "Footer metric",
        logic:
          "Training → % people trained (Latest).\n"
          + "Firing → % firing completed (Latest).\n"
          + "Combined → combined domain score caption.\n"
          + "Change Training Type in the filter bar (when this gauge is selected) to refresh gauge, footer, and map.",
      },
      {
        name: "Performance badge",
        logic:
          `From the domain score:\n${SCORE_BANDS.join("\n")}`,
      },
      {
        name: "Map",
        logic:
          "Shows units included for the selected Training Type. Categories follow Training rank bands (Top / Good / Needs Improvement / Low — no Moderate band).",
      },
    ],
    steps: [
      "Annual refresher target is 100% of approved strength in FY Apr–Mar; KPI “Target for this period” on the Training dashboard is a separate pro-rata figure and is not shown on this Overview gauge.",
    ],
  },
};
