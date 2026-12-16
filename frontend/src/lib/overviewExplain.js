/**
 * Filter / toggle-aware Overview explanations for DISHA gauge and state-trend (i) buttons.
 * Rebuilds description, example, and live filter notes from the same inputs as the UI.
 */

import { fmt, fmtInt } from "@/lib/format";
import { OVERVIEW_GAUGE_EXPLAIN } from "@/lib/overviewGaugeExplain";

const GRAIN_LABEL = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  yearly: "Yearly",
  annual: "Annual",
};

const DOMAIN_FOOTER_LABEL = {
  conviction: "Conviction rate",
  timeliness: "Filed within 60/90 days",
  emergency112: "Calls attended in target time",
  hsp: "Deaths per 100 accidents",
  cybercrime: "Detection rate",
  training: "% people trained / firing / combined",
};

function periodScope({ comparison, base, latest }) {
  const showBaseCompare = comparison !== "selected";
  if (showBaseCompare) {
    return base && latest ? `Base ${base} → Latest ${latest}` : "Base vs Latest";
  }
  return latest || base ? `Selected period ${latest || base}` : "Selected period";
}

function grainLabel(periodType) {
  return GRAIN_LABEL[periodType] || (periodType ? String(periodType) : "Monthly");
}

function filterSteps({
  comparison,
  periodType,
  base,
  latest,
  courtType,
  caseType,
  trainingType,
  key,
  selectedKey,
}) {
  const steps = [
    `Period type = ${grainLabel(periodType)}.`,
    `Comparison = ${periodScope({ comparison, base, latest })}.`,
  ];
  if (key === "conviction" || selectedKey === "conviction") {
    steps.push(
      key === "conviction" || selectedKey === "conviction"
        ? `Court type filter (active while Conviction gauge/map is selected) = ${courtType || "—"}.`
        : "Court type filter appears when the Conviction gauge is selected.",
    );
  }
  if (key === "timeliness" || selectedKey === "timeliness") {
    steps.push(
      `Case deadline type (active while 60-90 gauge/map is selected) = ${caseType || "—"}.`,
    );
  }
  if (key === "training" || selectedKey === "training") {
    steps.push(
      `Training type (active while Training gauge/map is selected) = ${trainingType || "—"}.`,
    );
  }
  if (comparison === "selected") {
    steps.push(
      "Selected period sets base = latest for scoring so the improvement term does not dilute the domain score.",
    );
  } else {
    steps.push("Base vs Latest scores performance on latest and improvement from base → latest (70% / 30% blend where applicable).");
  }
  return steps;
}

function domainLiveBits(snap, key) {
  if (!snap?.totals) return null;
  const t = snap.totals;
  const score = t.avg_overall_score;
  const rate = t.latest_rate;
  const scored = t.scored_count;
  const units = t.unit_count;
  const bits = [];
  if (score != null) bits.push(`score ${fmt(score)}`);
  if (key === "hsp") {
    if (rate != null) bits.push(`deaths/100 accidents ${fmt(rate)}`);
  } else if (key === "training" && snap.type === "Combined") {
    // combined uses score as footer
  } else if (rate != null) {
    bits.push(`${DOMAIN_FOOTER_LABEL[key] || "rate"} ${fmt(rate)}${key === "hsp" ? "" : "%"}`);
  }
  if (scored != null && units != null) bits.push(`${fmtInt(scored)} of ${fmtInt(units)} units scored`);
  if (snap.type) bits.push(`type ${snap.type}`);
  return bits.length ? bits.join(" · ") : null;
}

/**
 * Dynamic DISHA / domain gauge explain for Overview score cards.
 */
export function buildOverviewGaugeExplain(key, ctx = {}) {
  const baseExplain = OVERVIEW_GAUGE_EXPLAIN[key];
  if (!baseExplain) return null;

  const {
    comparison = "base_vs_latest",
    periodType = "monthly",
    base,
    latest,
    courtType,
    caseType,
    trainingType,
    selectedKey,
    overview,
    score,
    band,
    footer,
  } = ctx;

  const scope = periodScope({ comparison, base, latest });
  const grain = grainLabel(periodType);
  const liveSteps = filterSteps({
    comparison,
    periodType,
    base,
    latest,
    courtType,
    caseType,
    trainingType,
    key,
    selectedKey,
  });

  if (key === "disha") {
    const domainKeys = [
      ["conviction", "Conviction"],
      ["timeliness", "60-90 Charge Sheet"],
      ["emergency112", "112"],
      ["hsp", "HSP"],
      ["cybercrime", "Cyber"],
      ["training", "Training"],
    ];
    const parts = domainKeys
      .map(([k, label]) => {
        const v = overview?.[k]?.totals?.avg_overall_score;
        if (v == null || Number.isNaN(Number(v))) return { k, label, v: null, scored: overview?.[k]?.totals?.scored_count, units: overview?.[k]?.totals?.unit_count };
        return {
          k,
          label,
          v: Number(v),
          scored: overview?.[k]?.totals?.scored_count,
          units: overview?.[k]?.totals?.unit_count,
        };
      });
    const present = parts.filter((p) => p.v != null);
    const sum = present.reduce((a, p) => a + p.v, 0);
    const mean = present.length ? sum / present.length : null;
    const partStr = present.map((p) => `${p.label} ${fmt(p.v)}`).join(" + ");
    const missing = parts.filter((p) => p.v == null).map((p) => p.label);

    const parameters = [
      ...(baseExplain.parameters || []),
      {
        name: "Live domain inputs (current filters)",
        logic:
          parts.map((p) => {
            const cohort = (p.scored != null && p.units != null)
              ? ` · ${fmtInt(p.scored)}/${fmtInt(p.units)} units scored`
              : "";
            return p.v == null
              ? `• ${p.label}: not scored (omitted from DISHA)${cohort}`
              : `• ${p.label}: ${fmt(p.v)}${cohort}`;
          }).join("\n")
          + (missing.length
            ? `\nOmitted from average: ${missing.join(", ")}.`
            : "\nAll six domains are present in the average."),
        formula: mean == null
          ? "DISHA = — (no domain scores)"
          : `DISHA = (${partStr}) / ${present.length} = ${fmt(mean)}`,
      },
      {
        name: "Live gauge & badge",
        logic:
          score == null
            ? "Gauge not scored for the current filters."
            : `Gauge shows ${fmt(score)}${band ? ` · badge “${band}”` : ""}. `
              + "Footer reads “Average of the 6 domain scores” (N may be less than 6 when domains are omitted).",
      },
    ];

    return {
      ...baseExplain,
      description:
        `Composite statewide DISHA score under the current Overview filters (${grain}; ${scope}). `
        + "Equal-weight omit-null mean of the six domain gauges (Conviction, 60-90, 112, HSP, Cyber, Training).",
      parameters,
      example: mean == null
        ? "No domain scores available for the current filters — DISHA cannot be computed until at least one domain gauge has a score."
        : `Live working: (${partStr}) ÷ ${present.length} = ${fmt(mean)}`
          + (band ? ` · badge ${band}` : "")
          + (score != null ? ` · gauge ${fmt(score)}` : ""),
      steps: [
        ...(baseExplain.steps || []),
        ...liveSteps,
        mean == null
          ? "No live domain scores — open domain gauges or widen filters until scores appear."
          : `Live DISHA uses ${present.length} of 6 domains`
            + (missing.length ? ` (skipped: ${missing.join(", ")})` : "")
            + `.`,
        "Selecting this card colours the map by ranking each unit’s equal-weight omit-null DISHA average high → low, then applying Conviction / Combined Index rank clubbing bands.",
      ],
    };
  }

  const snap = overview?.[key];
  const live = domainLiveBits(snap, key);
  const typeNote = key === "conviction"
    ? ` Court type = ${courtType || snap?.type || "—"}.`
    : key === "timeliness"
      ? ` Case type = ${caseType || snap?.type || "—"}.`
      : key === "training"
        ? ` Training type = ${trainingType || snap?.type || "—"}.`
        : "";

  const parameters = (baseExplain.parameters || []).map((p) => {
    if (p.name?.startsWith("Footer") && live) {
      return {
        ...p,
        logic: `${p.logic}\nLive footer under current filters: ${footer || live}.`,
      };
    }
    if (p.name?.includes("Domain score") || p.name?.includes("Gauge value")) {
      return {
        ...p,
        logic:
          `${p.logic}\nLive gauge under ${grain} · ${scope}${typeNote}: `
          + (score == null ? "not scored" : `${fmt(score)}${band ? ` · ${band}` : ""}`),
      };
    }
    return p;
  });

  return {
    ...baseExplain,
    description:
      `${baseExplain.description} Active filters: ${grain}; ${scope}.${typeNote}`,
    parameters,
    example: live
      ? `Live: ${live}${band ? ` · badge ${band}` : ""}${footer ? ` · shown as “${footer}”` : ""}`
      : (score == null ? "Not scored for the current filters." : `Gauge ${fmt(score)}${band ? ` · ${band}` : ""}`),
    steps: [
      ...(baseExplain.steps || []),
      ...liveSteps,
      selectedKey === key
        ? "This gauge is selected — map colours follow its domain categories under the same filters."
        : "Click the card to show this domain on the map; domain-specific type filters appear when selected.",
    ],
  };
}

/**
 * Overview state composite / domain trend chart explain.
 */
export function buildOverviewStateTrendExplain({
  selectedKey = "disha",
  comparison,
  periodType,
  base,
  latest,
  monthCount,
  yDomain,
  lastScore,
  title,
}) {
  const scope = periodScope({ comparison, base, latest });
  const grain = grainLabel(periodType);
  const metricNote = selectedKey === "disha"
    ? "Each period’s composite = mean of available domain period metrics (Conviction rate, 60-90 within-time %, 112 closure %, inverted HSP fatality score)."
    : selectedKey === "hsp"
      ? "HSP trend plots inverted deaths-per-100-accidents (100 − fatality/100) so higher is better on the chart."
      : selectedKey === "emergency112"
        ? "112 trend plots statewide closure / ≤100m rate for each period."
        : selectedKey === "timeliness"
          ? "60-90 trend plots statewide within-time filing rate for each period."
          : "Conviction trend plots statewide conviction rate for each period.";

  return {
    title: title || "State Trend",
    description:
      `Statewide ${selectedKey === "disha" ? "composite" : "domain"} trend for the active Overview gauge, clipped to the filter window (${grain}; ${scope}).`,
    expression:
      `${metricNote}\n`
      + "Y-axis pads around the plotted min/max (clamped 0–100).",
    example: monthCount < 2
      ? "Not enough periods in the current window to plot a trend."
      : `${monthCount} periods · last point ${lastScore == null ? "—" : fmt(lastScore)}`
        + (yDomain ? ` · Y ${yDomain[0]}–${yDomain[1]}` : ""),
    steps: [
      "Follows the selected DISHA / domain gauge above the map.",
      `Window = ${scope} (falls back to a wider series if the slice has fewer than 2 points).`,
      "Point labels show the period score on the area chart.",
      comparison === "selected"
        ? "Selected period still uses base/latest window bounds when both are set to the same period."
        : "Base vs Latest shades the comparison window used elsewhere on Overview.",
    ],
  };
}
