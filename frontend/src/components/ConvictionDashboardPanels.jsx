import { TrendingUp, TrendingDown } from "lucide-react";
import { Panel } from "@/components/Primitives";
import CategoryDistributionChart, { unitsByCategoryFromRows } from "@/components/CategoryDistributionChart";
import { displayRange, isRangeSelected } from "@/lib/rangeUnitFilters";
import { fmt, fmtPP, slug } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Top / Bottom unit rows.
 * Base vs Latest: rank · unit · range · rate% · change pp · score
 * Selected period: rank · unit · range · rate% · score (performance only)
 */
const UnitList = ({ title, icon: Icon, rows, tone, rankClass, compareMode, testId }) => (
  <div data-testid={testId}>
    <div className={`flex items-center gap-1.5 text-[11px] tracking-[0.02em] font-bold mb-2 ${tone}`}>
      <Icon className="h-3.5 w-3.5" />
      {title}
    </div>
    {rows.map((r) => {
      const delta = r.improvement;
      const deltaTone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-500";
      const rangeLabel = displayRange(r.range) || r.range || "—";
      const rateLabel = r.latest_rate == null ? "—" : `${fmt(r.latest_rate)}%`;
      return (
        <div
          key={r.unit}
          className={cn(
            "grid items-center gap-2 py-1.5 border-b border-slate-100 text-sm",
            compareMode ? "grid-cols-[2.25rem_1fr_auto_auto]" : "grid-cols-[2.25rem_1fr_auto]",
          )}
        >
          <span className={cn("font-num text-xs font-bold tabular-nums", rankClass || (r.rank === 1 ? "text-teal-600" : "text-slate-400"))}>
            #{r.rank}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold text-slate-900">{r.unit}</span>
            <span className="block truncate text-[11px] text-slate-400">
              {rangeLabel} · {rateLabel}
            </span>
          </span>
          {compareMode ? (
            <span className={cn("text-[11px] font-semibold tabular-nums whitespace-nowrap", deltaTone)}>
              {delta == null ? "—" : `${fmtPP(delta)} pp`}
            </span>
          ) : null}
          <span className="font-num font-semibold shrink-0 min-w-[3rem] text-right tabular-nums text-slate-900">
            {fmt(r.overall_score, 2)}
          </span>
        </div>
      );
    })}
    {!rows.length ? <div className="text-sm text-slate-500 py-2">No scored units</div> : null}
  </div>
);

function statewideOverallScore(rows) {
  const scores = (rows || []).map((r) => r.overall_score).filter((v) => v != null && Number.isFinite(Number(v)));
  if (!scores.length) return null;
  return scores.reduce((a, b) => a + Number(b), 0) / scores.length;
}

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
  const byRange = new Map();
  for (const r of rows) {
    const key = displayRange(r.range) || "Unassigned";
    if (!byRange.has(key)) byRange.set(key, []);
    byRange.get(key).push(r);
  }
  const ranges = [...byRange.entries()].map(([range, list]) => {
    const scores = list.map((r) => r.overall_score).filter((v) => v != null);
    return {
      range,
      unit_count: list.length,
      avg_overall_score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    };
  }).sort((a, b) => (b.avg_overall_score || 0) - (a.avg_overall_score || 0));
  return { top, bottom, dist, ranges };
}

export default function ConvictionDashboardPanels({
  rows,
  rangeRows = null,
  selectedRanges = [],
  onToggleRange = null,
  compareMode = true,
}) {
  const included = rows.filter((r) => r.included !== false);
  const { top, bottom, dist } = buildPanels(included);
  const rangeSource = (rangeRows || rows).filter((r) => r.included !== false);
  const { ranges: allRanges } = buildPanels(rangeSource);
  // When ranges are selected in the filter, show only those (hide the rest) — same as Range Vs Maharashtra.
  const ranges = selectedRanges?.length
    ? allRanges.filter((r) => isRangeSelected(selectedRanges, r.range))
    : allRanges;
  const unitsByCategory = unitsByCategoryFromRows(
    included.filter((r) => r.rank != null && r.category && r.category !== "Not scored"),
  );
  // Statewide benchmark (full cohort), same idea as New Dashboard “Maharashtra score”.
  const mahScore = statewideOverallScore(rangeRows || rows);
  const mahTick = mahScore == null ? null : Math.max(0, Math.min(100, Number(mahScore)));
  const filterable = typeof onToggleRange === "function";
  const rangesFiltered = !!(selectedRanges?.length);
  const topBottomSubtitle = compareMode
    ? "By overall score · score and change vs base · click to select"
    : "By overall score · performance only · click to select";

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="conviction-dashboard-panels">
      <Panel title="Top & bottom units" subtitle={topBottomSubtitle}>
        <div className="space-y-5">
          <UnitList
            title={top.length >= 5 ? "Top 5" : `Top ${top.length}`}
            icon={TrendingUp}
            rows={top}
            tone="text-emerald-700"
            rankClass="text-emerald-700"
            compareMode={compareMode}
            testId="conviction-dash-top"
          />
          {bottom.length > 0 && (
            <UnitList
              title={bottom.length >= 5 ? "Bottom 5" : `Bottom ${bottom.length}`}
              icon={TrendingDown}
              rows={bottom}
              tone="text-rose-700"
              rankClass="text-slate-400"
              compareMode={compareMode}
              testId="conviction-dash-bottom"
            />
          )}
        </div>
      </Panel>
      <Panel title="Category Distribution" subtitle="Units Per Category" bodyClassName="flex items-center justify-center">
        <CategoryDistributionChart dist={dist} unitsByCategory={unitsByCategory} testId="conviction-dash-categories" />
      </Panel>
      <Panel
        title="Range Comparison"
        subtitle={
          rangesFiltered
            ? "Selected ranges · Average Overall Score · Orange Tick = Maharashtra · Click To Remove"
            : filterable
              ? "Average Overall Score Per Range · Orange Tick = Maharashtra · Click A Range To Filter"
              : "Average Overall Score Per Range · Orange Tick = Maharashtra"
        }
      >
        <div className="space-y-2.5" data-testid="conviction-dash-ranges">
          {ranges.map((r, i) => {
            const width = Math.max(0, Math.min(100, Number(r.avg_overall_score) || 0));
            const isSelected = isRangeSelected(selectedRanges, r.range);
            const rowClass = cn(
              "w-full text-left text-xs rounded-sm px-1 -mx-1 py-0.5 transition-colors",
              filterable && "hover:bg-sky-50/80 cursor-pointer",
              isSelected && !rangesFiltered && "bg-sky-50 ring-1 ring-sky-200",
            );
            const body = (
              <>
                <div className="flex justify-between mb-1 gap-2">
                  <span className={cn("truncate", isSelected && !rangesFiltered ? "font-semibold text-brand-navy" : "text-slate-700")}>
                    {r.range} <span className="text-slate-400 font-normal">({r.unit_count})</span>
                  </span>
                  <span className="font-num font-semibold shrink-0">{fmt(r.avg_overall_score, 1)}</span>
                </div>
                <div className="relative h-1.5 rounded-sm bg-slate-100">
                  <div
                    className="absolute inset-y-0 left-0 bg-brand-navy bar-grow rounded-sm"
                    style={{ width: `${width}%`, animationDelay: `${80 + i * 50}ms` }}
                  />
                  {mahTick != null ? (
                    <span
                      className="absolute -top-1 bottom-[-4px] w-0.5 bg-orange-600"
                      style={{ left: `${mahTick}%` }}
                      title={`Maharashtra ${fmt(mahTick, 1)}`}
                    />
                  ) : null}
                </div>
              </>
            );
            return filterable ? (
              <button
                key={r.range}
                type="button"
                className={rowClass}
                onClick={() => onToggleRange(r.range)}
                aria-pressed={isSelected}
                data-testid={`conviction-dash-range-${slug(r.range)}`}
              >
                {body}
              </button>
            ) : (
              <div key={r.range} className={rowClass}>
                {body}
              </div>
            );
          })}
          <p className="pt-1 text-[11px] text-slate-500">
            Maharashtra score{" "}
            <span className="font-bold text-slate-800">{mahTick == null ? "—" : fmt(mahTick, 1)}</span>
            {filterable ? (rangesFiltered ? " · click a range to remove it" : " · click a range to filter") : ""}
          </p>
        </div>
      </Panel>
    </div>
  );
}
