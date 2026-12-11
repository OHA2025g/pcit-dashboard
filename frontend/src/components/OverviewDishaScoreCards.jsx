import { useMemo } from "react";
import SemiCircularGauge from "@/components/SemiCircularGauge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CATEGORY_STYLES, MAP_CATEGORY_COLORS, fmt, toProperCase } from "@/lib/format";
import { cn } from "@/lib/utils";

const DOMAIN_KEYS = ["conviction", "timeliness", "emergency112", "hsp", "cybercrime", "training"];

export const DEFAULT_TRAINING_TYPE_OPTIONS = [
  { value: "Training", label: "Training" },
  { value: "Firing", label: "Firing" },
  { value: "Combined", label: "Combined" },
];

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
        return "Average of training + firing scores";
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
  testId,
  footerFilter = null,
}) {
  const band = performerFromScore(score);
  const styles = band ? CATEGORY_STYLES[band] : null;
  const arcColor = band
    ? (MAP_CATEGORY_COLORS[band]
      || (band === "Excellent Performer" ? MAP_CATEGORY_COLORS["Top Performer"] : "#FFBF00"))
    : "#FFBF00";

  return (
    <div
      data-testid={testId}
      aria-pressed={selected}
      className={cn(
        "text-center rounded-sm bg-white px-2.5 py-2 transition-shadow w-full h-full flex flex-col",
        "border shadow-sm shadow-slate-900/5 hover:shadow-md hover:shadow-slate-900/10",
        selected ? "border-slate-900 ring-1 ring-slate-900" : "border-slate-200",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className="w-full text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 rounded-sm"
        data-testid={`${testId}-select`}
      >
        <div className="font-display text-sm font-semibold text-brand-navy tracking-tight leading-tight">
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

      {footerFilter ? (
        <div className="mt-auto pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
          {footerFilter}
        </div>
      ) : null}
    </div>
  );
}

export default function OverviewDishaScoreCards({
  overview,
  selectedKey = "disha",
  onSelect,
  trainingType = "Training",
  trainingTypeOptions = DEFAULT_TRAINING_TYPE_OPTIONS,
  onTrainingTypeChange,
}) {
  const cards = useMemo(() => {
    const scores = DOMAIN_KEYS.map((k) => overview?.[k]?.totals?.avg_overall_score)
      .filter((v) => v != null && !Number.isNaN(Number(v)))
      .map(Number);
    const dishaScore = scores.length
      ? scores.reduce((a, b) => a + b, 0) / scores.length
      : null;
    const trainingTypeLive = overview?.training?.type || trainingType;

    return [
      {
        meta: CARD_META.disha,
        score: dishaScore,
        footer: CARD_META.disha.footer(),
      },
      ...DOMAIN_KEYS.map((k) => {
        const tot = overview?.[k]?.totals;
        const footer = k === "training"
          ? CARD_META[k].footer(tot, trainingTypeLive)
          : CARD_META[k].footer(tot);
        return {
          meta: CARD_META[k],
          score: tot?.avg_overall_score ?? null,
          footer,
        };
      }),
    ];
  }, [overview, trainingType]);

  const typeOptions = trainingTypeOptions?.length
    ? trainingTypeOptions
    : DEFAULT_TRAINING_TYPE_OPTIONS;

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7 gap-3"
      data-testid="overview-disha-score-cards"
    >
      {cards.map((c) => (
        <ScoreCard
          key={c.meta.key}
          meta={c.meta}
          score={c.score}
          footer={c.footer}
          selected={selectedKey === c.meta.key}
          onSelect={() => onSelect?.(c.meta)}
          testId={`overview-score-card-${c.meta.key}`}
          footerFilter={c.meta.key === "training" && onTrainingTypeChange ? (
            <div className="text-left">
              <div className="text-[10px] uppercase tracking-[0.12em] font-semibold text-slate-500 mb-1">
                Training type
              </div>
              <Select value={trainingType} onValueChange={onTrainingTypeChange}>
                <SelectTrigger
                  className="h-8 rounded-sm bg-white text-xs border-slate-200 focus:ring-2 focus:ring-teal-600/35"
                  data-testid="overview-training-type"
                  onClick={(e) => e.stopPropagation()}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-sm">
                  {typeOptions.map((o) => {
                    const value = typeof o === "object" ? o.value : o;
                    const label = typeof o === "object" ? (o.label ?? o.value) : o;
                    return (
                      <SelectItem key={value} value={value} className="text-xs">
                        {label}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        />
      ))}
    </div>
  );
}
