import { useEffect, useState } from "react";
import { TrendingUp, TrendingDown } from "lucide-react";
import { Panel } from "@/components/Primitives";
import CategoryDistributionChart, { unitsByCategoryFromRows } from "@/components/CategoryDistributionChart";
import { displayRange, isRangeSelected } from "@/lib/rangeUnitFilters";
import { aggregateByRange, aggregateByRangeLegacy } from "@/lib/convictionNewDashboard";
import { inferRangeScoreDomain, scoreStatewideOnRangeScale } from "@/lib/rangeScore";
import { useApi } from "@/lib/api";
import { fmt, fmtPP, slug } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Tiny SVG sparkline for monthly counts across the selected period span. */
function Sparkline({ values, stroke = "#0F3D5E", className }) {
  const pts = (values || [])
    .map((v) => (v == null || v === "" ? null : Number(v)))
    .filter((v) => v != null && Number.isFinite(v));
  if (pts.length < 2) {
    return <span className={cn("w-14 h-5 shrink-0", className)} aria-hidden />;
  }
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const w = 56;
  const h = 20;
  const pad = 1.5;
  const span = max - min || 1;
  const path = pts
    .map((v, i) => {
      const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={cn("w-14 h-5 shrink-0", className)}
      role="img"
      aria-label="Monthly count trend"
    >
      <path
        d={path}
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const UnitList = ({ title, icon: Icon, rows, tone, stroke, testId }) => (
  <div data-testid={testId}>
    <div className={`flex items-center gap-1.5 text-[11px] tracking-[0.02em] font-bold mb-2 ${tone}`}>
      <Icon className="h-3.5 w-3.5" />
      {title}
    </div>
    {rows.map((r) => (
      <div key={r.unit} className="flex items-center gap-2 py-1.5 border-b border-slate-100 text-sm">
        <span className="truncate min-w-0 flex-1">
          <span className={`font-num text-xs mr-2 ${r.rank === 1 ? "text-teal-600 font-bold" : "text-slate-400"}`}>#{r.rank}</span>
          {r.unit}
        </span>
        <Sparkline values={r.sparkline} stroke={stroke} />
        <span className="font-num font-semibold shrink-0 w-[3.25rem] text-right tabular-nums">{fmt(r.overall_score)}</span>
      </div>
    ))}
  </div>
);

const CATEGORY_ORDER = [
  "Top Performer",
  "Good Performer",
  "Moderate Performer",
  "Needs Improvement",
  "Low Performer",
  "Excellent Performer",
  "Excellent",
  "Very Good",
  "Good",
  "Poor",
  "Not scored",
];

function orderedDistribution(rows, { scoredOnly = true } = {}) {
  const source = scoredOnly
    ? (rows || []).filter((r) => r.rank != null && r.category && r.category !== "Not scored")
    : (rows || []);
  const counts = {};
  for (const r of source) {
    const c = r.category || "Not scored";
    counts[c] = (counts[c] || 0) + 1;
  }
  const keys = Object.keys(counts).sort((a, b) => {
    const ai = CATEGORY_ORDER.indexOf(a);
    const bi = CATEGORY_ORDER.indexOf(b);
    const ao = ai === -1 ? CATEGORY_ORDER.length : ai;
    const bo = bi === -1 ? CATEGORY_ORDER.length : bi;
    return ao - bo || a.localeCompare(b);
  });
  const dist = {};
  for (const k of keys) dist[k] = counts[k];
  return dist;
}

function buildPanels(rows) {
  const scored = [...rows].filter((r) => r.rank != null).sort((a, b) => a.rank - b.rank);
  // Avoid Top/Bottom overlap when the scored cohort is small (common on Monthly cybercrime).
  const take = Math.min(5, Math.max(1, Math.floor(scored.length / 2)));
  const top = scored.slice(0, Math.min(5, scored.length));
  const bottom = scored.length <= 5
    ? []
    : scored.slice(Math.max(take, scored.length - 5)).reverse();
  // Match Conviction Category Distribution: ranked units only, Conviction label order.
  const dist = orderedDistribution(rows, { scoredOnly: true });
  return { top, bottom, dist };
}

function statewideOverallScore(rows) {
  const scores = (rows || []).map((r) => r.overall_score).filter((v) => v != null && Number.isFinite(Number(v)));
  if (!scores.length) return null;
  return scores.reduce((a, b) => a + Number(b), 0) / scores.length;
}

function usesLegacyRangeAggregation(domain, chartVariant = null) {
  if (domain === "training") return chartVariant === "training";
  return domain === "conviction" || domain === "timeliness" || domain === "emergency112" || domain === "hsp" || domain === "cybercrime";
}

function buildRangeRanking(rows, scoreOpts, legacyRange = false) {
  const normalized = (rows || []).map((r) => ({
    ...r,
    range: displayRange(r.range) || r.range || "Unassigned",
  }));
  const aggregated = legacyRange
    ? aggregateByRangeLegacy(normalized)
    : aggregateByRange(normalized, scoreOpts);
  return aggregated
    .filter((r) => r.overall_score != null)
    .sort((a, b) => (
      legacyRange
        ? (b.overall_score ?? -1) - (a.overall_score ?? -1)
        : (a.rank ?? 999) - (b.rank ?? 999) || (b.overall_score ?? -1) - (a.overall_score ?? -1)
    ));
}

export default function ConvictionDashboardPanels({
  rows,
  rangeRows = null,
  selectedRanges = [],
  onToggleRange = null,
  compareMode = true,
  domain = null,
  chartVariant = null,
  /** When false, Range ranking omits pp change even in Base vs Latest. */
  showRangeChange = null,
  /** Suffix after latest_rate in Range ranking (e.g. "%" or " /100"). */
  rangeRateSuffix = "%",
  /** Optional custom Range ranking meta (overrides rate + change). */
  formatRangeMeta = null,
  /** Key shown under Range ranking when the meta line has more than the rate. */
  rangeMetaKey = null,
}) {
  const api = useApi();
  const [policy, setPolicy] = useState(null);
  useEffect(() => {
    let alive = true;
    api("get", "/policy")
      .then((r) => { if (alive) setPolicy(r?.policy || r || null); })
      .catch(() => { if (alive) setPolicy(null); });
    return () => { alive = false; };
  }, [api]);
  const showChange = showRangeChange == null ? compareMode : showRangeChange;
  const included = rows.filter((r) => r.included !== false);
  const { top, bottom, dist } = buildPanels(included);
  const rangeSource = (rangeRows || rows).filter((r) => r.included !== false);
  const legacyRange = usesLegacyRangeAggregation(domain, chartVariant);
  const scoreDomain = domain || inferRangeScoreDomain(rangeSource);
  const scoreOpts = { domain: scoreDomain, compareMode, chartVariant, policy };
  const allRanges = buildRangeRanking(rangeSource, scoreOpts, legacyRange);
  // When ranges are selected in the filter, show only those (hide the rest) — same as Range Vs Maharashtra.
  const ranges = selectedRanges?.length
    ? allRanges.filter((r) => isRangeSelected(selectedRanges, r.range))
    : allRanges;
  const unitsByCategory = unitsByCategoryFromRows(
    included.filter((r) => r.rank != null && r.category && r.category !== "Not scored"),
  );
  // Conviction, Charge Sheet, 112, HSP, Cyber Crime, and Training range ranking use the mean of unit overall scores. Combined Training and Firing still score the statewide total on the range scale.
  const mahScore = legacyRange
    ? statewideOverallScore(rangeRows || rows)
    : scoreStatewideOnRangeScale(rangeSource, allRanges, scoreDomain, scoreOpts)?.overall_score;
  const mahTick = mahScore == null ? null : Math.max(0, Math.min(100, Number(mahScore)));
  const filterable = typeof onToggleRange === "function";
  const rangesFiltered = !!(selectedRanges?.length);
  const rangeSubtitle = rangesFiltered
    ? "Selected ranges · 0–100 scale · orange tick = Maharashtra · click to remove"
    : "Range score on the same 0–100 scale · orange tick = Maharashtra";

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="conviction-dashboard-panels">
      <Panel title="Top & Bottom Units" subtitle="By Overall Score (Current Filters)">
        <div className="space-y-5">
          <UnitList
            title={top.length >= 5 ? "Top 5" : `Top ${top.length}`}
            icon={TrendingUp}
            rows={top}
            tone="text-emerald-700"
            stroke="#047857"
            testId="conviction-dash-top"
          />
          {bottom.length > 0 && (
            <UnitList
              title={bottom.length >= 5 ? "Bottom 5" : `Bottom ${bottom.length}`}
              icon={TrendingDown}
              rows={bottom}
              tone="text-rose-700"
              stroke="#be123c"
              testId="conviction-dash-bottom"
            />
          )}
        </div>
      </Panel>
      <Panel title="Category Distribution" subtitle="Units Per Category" bodyClassName="flex items-center justify-center">
        <CategoryDistributionChart dist={dist} unitsByCategory={unitsByCategory} testId="conviction-dash-categories" />
      </Panel>
      <Panel title="Range ranking" subtitle={rangeSubtitle}>
        <div data-testid="conviction-dash-ranges">
          <ul>
            {ranges.map((r, i) => {
              const score = Number(r.overall_score);
              const width = Math.max(0, Math.min(100, score));
              const isSelected = isRangeSelected(selectedRanges, r.range);
              const delta = r.improvement;
              const deltaTone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-500";
              const customMeta = typeof formatRangeMeta === "function";
              const rowClass = cn(
                "grid w-full grid-cols-[2.25rem_1fr_2.75rem] gap-2 py-1.5 text-left rounded-sm",
                customMeta ? "items-start" : "items-center",
                filterable && "hover:bg-sky-50/80 cursor-pointer",
                isSelected && !rangesFiltered && "bg-sky-50",
              );
              const body = (
                <>
                  <span className={cn("text-xs font-bold tabular-nums text-slate-400", customMeta && "pt-0.5")}>#{i + 1}</span>
                  <span className="min-w-0">
                    <span className={cn(
                      "block text-[12.5px] text-slate-800",
                      customMeta ? "leading-snug" : "truncate",
                      isSelected && !rangesFiltered && "font-semibold text-brand-navy",
                    )}>
                      {r.range}{" "}
                      <span className="text-slate-400 font-normal">
                        ({r.unit_count})
                        {customMeta ? null : (
                          <>
                            {" · "}
                            {r.latest_rate == null ? "—" : `${fmt(r.latest_rate)}${rangeRateSuffix}`}
                            {showChange ? (
                              <>
                                {" · "}
                                <span className={deltaTone}>{delta == null ? "—" : `${fmtPP(delta)} pp`}</span>
                              </>
                            ) : null}
                          </>
                        )}
                      </span>
                    </span>
                    {customMeta ? (
                      <span className="mt-0.5 block text-[11px] leading-snug text-slate-500 font-normal whitespace-nowrap">
                        {formatRangeMeta(r)}
                      </span>
                    ) : null}
                    <span className="relative mt-1 block h-1.5 rounded-sm bg-slate-100">
                      <span
                        className="absolute inset-y-0 left-0 rounded-sm bg-brand-navy bar-grow"
                        style={{ width: `${width}%`, animationDelay: `${80 + i * 50}ms` }}
                      />
                      {mahTick != null ? (
                        <span
                          className="absolute -top-1 bottom-[-4px] w-0.5 bg-orange-600"
                          style={{ left: `${mahTick}%` }}
                          title={`Maharashtra ${fmt(mahTick, 1)}`}
                        />
                      ) : null}
                    </span>
                  </span>
                  <span className="text-right text-sm font-bold tabular-nums text-slate-900">{fmt(score, 1)}</span>
                </>
              );
              return (
                <li key={r.range}>
                  {filterable ? (
                    <button
                      type="button"
                      className={rowClass}
                      onClick={() => onToggleRange(r.range)}
                      aria-pressed={isSelected}
                      data-testid={`conviction-dash-range-${slug(r.range)}`}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className={rowClass}>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {!ranges.length ? <div className="text-sm text-slate-500 py-2">No range data</div> : null}
          {rangeMetaKey ? (
            <p className="mt-2 text-[11px] text-slate-500" data-testid="conviction-dash-range-meta-key">
              {rangeMetaKey}
            </p>
          ) : null}
          <p className="mt-2 text-[11px] text-slate-500">
            Maharashtra score{" "}
            <span className="font-bold text-slate-800">{mahTick == null ? "—" : fmt(mahTick, 1)}</span>
            {filterable ? (rangesFiltered ? " · click a range to remove it" : " · click a range to filter") : ""}
          </p>
        </div>
      </Panel>
    </div>
  );
}
