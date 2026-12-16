import { useMemo } from "react";
import SemiCircularGauge from "@/components/SemiCircularGauge";
import ChartExplainButton from "@/components/ChartExplainButton";
import { CATEGORY_STYLES, MAP_CATEGORY_COLORS, fmt, toProperCase } from "@/lib/format";
import { buildOverviewGaugeExplain } from "@/lib/overviewExplain";
import { cn } from "@/lib/utils";

const DOMAIN_KEYS = ["conviction", "timeliness", "emergency112", "hsp", "cybercrime", "training"];

const CARD_META = {
  disha: {
    key: "disha",
    title: "Overall DISHA Score",
    mapDomain: "disha",
    scoreCaption: null,
    footer: () => "Average of the 6 domain scores",
  },
  conviction: {
    key: "conviction",
    title: "Conviction",
    mapDomain: "conviction",
    scoreCaption: "Domain score",
    footer: (t) => (t?.latest_rate == null ? "Conviction rate —" : `Conviction rate ${fmt(t.latest_rate)}%`),
  },
  timeliness: {
    key: "timeliness",
    title: "60-90 Charge Sheet",
    mapDomain: "timeliness",
    scoreCaption: "Domain score",
    footer: (t) => (t?.latest_rate == null
      ? "Filed within 60/90 days —"
      : `Filed within 60/90 days ${fmt(t.latest_rate)}%`),
  },
  emergency112: {
    key: "emergency112",
    title: "112",
    mapDomain: "emergency112",
    scoreCaption: "Domain score",
    footer: (t) => (t?.latest_rate == null
      ? "Calls attended in target time —"
      : `Calls attended in target time ${fmt(t.latest_rate)}%`),
  },
  hsp: {
    key: "hsp",
    title: "HSP",
    mapDomain: "hsp",
    scoreCaption: "Domain score",
    footer: (t) => (t?.latest_rate == null
      ? "Deaths per 100 accidents —"
      : `Deaths per 100 accidents ${fmt(t.latest_rate)}`),
  },
  cybercrime: {
    key: "cybercrime",
    title: "Cyber",
    mapDomain: "cybercrime",
    scoreCaption: "Domain score",
    footer: (t) => (t?.latest_rate == null
      ? "Detection rate —"
      : `Detection rate ${fmt(t.latest_rate)}%`),
  },
  training: {
    key: "training",
    title: "Training",
    mapDomain: "training",
    scoreCaption: "Domain score",
    footer: (t, type) => {
      if (type === "Firing") {
        return t?.latest_rate == null
          ? "% firing completed —"
          : `% firing completed ${fmt(t.latest_rate)}%`;
      }
      if (type === "Combined") {
        return t?.avg_overall_score == null
          ? "Combined domain score —"
          : `Combined score ${fmt(t.avg_overall_score)}`;
      }
      return t?.latest_rate == null
        ? "% people trained —"
        : `% people trained ${fmt(t.latest_rate)}%`;
    },
  },
};

/** Statewide average score → performer band (aligned with 112 score bands). */
export function performerFromScore(score) {
  if (score == null || Number.isNaN(Number(score))) return null;
  const v = Number(score);
  if (v >= 90) return "Excellent Performer";
  if (v >= 75) return "Good Performer";
  if (v >= 60) return "Moderate Performer";
  if (v >= 40) return "Needs Improvement";
  return "Low Performer";
}

function badgeLabel(category) {
  if (!category) return null;
  // Match mock copy: "Moderate performer"
  if (category.endsWith("Performer")) {
    return category.replace(/ Performer$/, " performer");
  }
  return category;
}

function ScoreCard({
  meta,
  score,
  footer,
  selected,
  onSelect,
  explain,
  pdfContext,
  testId,
}) {
  const band = performerFromScore(score);
  const styles = band ? CATEGORY_STYLES[band] : null;
  const arcColor = band
    ? (MAP_CATEGORY_COLORS[band]
      || (band === "Excellent Performer" ? MAP_CATEGORY_COLORS["Top Performer"] : "#FFBF00"))
    : "#FFBF00";

  return (
    <div
      className={cn(
        "relative text-center rounded-sm bg-white px-2.5 py-2 transition-shadow w-full h-full",
        "border shadow-sm shadow-slate-900/5 hover:shadow-md hover:shadow-slate-900/10",
        selected ? "border-slate-900 ring-1 ring-slate-900" : "border-slate-200",
      )}
      data-testid={testId}
    >
      {explain ? (
        <div className="absolute top-1.5 right-1.5 z-10">
          <ChartExplainButton
            explain={explain}
            size="sm"
            eyebrow="How this gauge works"
            testId={`${testId}-info`}
            pdfContext={pdfContext}
          />
        </div>
      ) : null}

      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="w-full text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 rounded-sm"
        data-testid={`${testId}-select`}
      >
        <div className={cn(
          "font-display text-sm font-semibold text-brand-navy tracking-tight leading-tight",
          explain ? "pr-4" : null,
        )}
        >
          {toProperCase(meta.title)}
        </div>
        <div className="mt-0.5 text-[11px] text-slate-500 flex items-center justify-center gap-1.5 leading-tight">
          {selected ? (
            <>
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden />
              <span className="text-emerald-700 font-medium">Shown on map</span>
            </>
          ) : (
            <span>Click to show on map</span>
          )}
        </div>

        <div className="mt-1">
          <SemiCircularGauge
            value={score}
            color={arcColor}
            size={124}
            testId={`${testId}-gauge`}
          />
        </div>

        {meta.scoreCaption ? (
          <div className="mt-0.5 text-center text-[11px] font-medium text-slate-500 tracking-wide" data-testid={`${testId}-score-caption`}>
            {meta.scoreCaption}
          </div>
        ) : null}

        <div className="mt-0.5 flex justify-center">
          {band ? (
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-px text-[11px] font-semibold",
                styles?.cls || "bg-amber-50 text-amber-900 border-amber-200",
              )}
            >
              {badgeLabel(band)}
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-px text-[11px] font-semibold text-slate-500">
              Not scored
            </span>
          )}
        </div>

        <div className="mt-1 text-center text-xs text-slate-600 leading-snug">
          {footer}
        </div>
      </button>
    </div>
  );
}

export default function OverviewDishaScoreCards({
  overview,
  selectedKey = "disha",
  onSelect,
  comparison = "base_vs_latest",
  periodType = "monthly",
  base = null,
  latest = null,
  courtType = null,
  caseType = null,
  trainingType = null,
}) {
  const filterCtx = useMemo(() => ({
    comparison,
    periodType,
    base,
    latest,
    courtType,
    caseType,
    trainingType,
    selectedKey,
    overview,
  }), [
    comparison,
    periodType,
    base,
    latest,
    courtType,
    caseType,
    trainingType,
    selectedKey,
    overview,
  ]);

  const cards = useMemo(() => {
    const scores = DOMAIN_KEYS.map((k) => overview?.[k]?.totals?.avg_overall_score)
      .filter((v) => v != null && !Number.isNaN(Number(v)))
      .map(Number);
    const dishaScore = scores.length
      ? scores.reduce((a, b) => a + b, 0) / scores.length
      : null;

    return [
      {
        meta: CARD_META.disha,
        score: dishaScore,
        footer: CARD_META.disha.footer(),
      },
      ...DOMAIN_KEYS.map((k) => {
        const snap = overview?.[k];
        const tot = snap?.totals;
        return {
          meta: CARD_META[k],
          score: tot?.avg_overall_score ?? null,
          footer: CARD_META[k].footer(tot, snap?.type),
        };
      }),
    ];
  }, [overview]);

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7 gap-3"
      data-testid="overview-disha-score-cards"
    >
      {cards.map((c) => {
        const band = performerFromScore(c.score);
        const explain = buildOverviewGaugeExplain(c.meta.key, {
          ...filterCtx,
          score: c.score,
          band,
          footer: c.footer,
        });
        const pdfContext = {
          Gauge: c.meta.title,
          "Period type": periodType,
          Comparison: comparison === "selected" ? "Selected period" : "Base vs Latest",
          Base: base || "—",
          Latest: latest || "—",
          ...(c.meta.key === "conviction" || selectedKey === "conviction"
            ? { "Court type": courtType || "—" }
            : {}),
          ...(c.meta.key === "timeliness" || selectedKey === "timeliness"
            ? { "Case type": caseType || "—" }
            : {}),
          ...(c.meta.key === "training" || selectedKey === "training"
            ? { "Training type": trainingType || "—" }
            : {}),
          "Live score": c.score == null ? "—" : fmt(c.score),
          Badge: band || "Not scored",
          Footer: c.footer || "—",
        };
        return (
          <ScoreCard
            key={c.meta.key}
            meta={c.meta}
            score={c.score}
            footer={c.footer}
            selected={selectedKey === c.meta.key}
            onSelect={() => onSelect?.(c.meta)}
            explain={explain}
            pdfContext={pdfContext}
            testId={`overview-score-card-${c.meta.key}`}
          />
        );
      })}
    </div>
  );
}
