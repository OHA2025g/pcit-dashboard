import { TrendingUp, TrendingDown } from "lucide-react";
import { Panel } from "@/components/Primitives";
import CategoryDistributionChart from "@/components/CategoryDistributionChart";
import { fmt, fmtPP } from "@/lib/format";

const UnitList = ({ title, icon: Icon, rows, tone, testId }) => (
  <div data-testid={testId}>
    <div className={`flex items-center gap-1.5 text-[11px] tracking-[0.02em] font-bold mb-2 ${tone}`}>
      <Icon className="h-3.5 w-3.5" />
      {title}
    </div>
    {(rows || []).map((r) => (
      <div key={r.unit} className="flex items-center justify-between py-1.5 border-b border-slate-100 text-sm">
        <span className="truncate">
          <span className={`font-num text-xs mr-2 ${r.rank === 1 ? "text-teal-600 font-bold" : "text-slate-400"}`}>#{r.rank}</span>
          {r.unit}
        </span>
        <span className="font-num font-semibold">{fmt(r.overall_score)}</span>
      </div>
    ))}
    {!rows?.length && <div className="text-sm text-slate-500 py-2">No scored units</div>}
  </div>
);

/**
 * Cohort panels: Top & bottom, Category Distribution, Range ranking.
 * Prefer ConvictionDashboardPanels (from live rows) on domain Overview tabs.
 */
export default function DomainSnapshotPanels({
  domain,
  snapshot,
  rateLabel = "Latest rate",
  testIdPrefix = "snap",
  compareMode = true,
}) {
  if (!snapshot) return null;
  const ranges = snapshot.ranges || [];
  const hasRanges = ranges.some((r) => r.range);
  const useRangeComparison = domain === "timeliness" || hasRanges;
  const totals = snapshot.totals || {};
  const mahScore = totals.avg_overall_score;
  const mahTick = mahScore == null ? null : Math.max(0, Math.min(100, Number(mahScore)));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" data-testid={`${testIdPrefix}-cohort`}>
      <Panel title="Top & Bottom Units" subtitle="By Overall Score">
        <div className="space-y-5">
          <UnitList
            title={(snapshot.top?.length || 0) >= 5 ? "Top 5" : `Top ${snapshot.top?.length || 0}`}
            icon={TrendingUp}
            rows={snapshot.top}
            tone="text-emerald-700"
            testId={`${testIdPrefix}-top`}
          />
          {(snapshot.bottom?.length || 0) > 0 && (
            <UnitList
              title={(snapshot.bottom?.length || 0) >= 5 ? "Bottom 5" : `Bottom ${snapshot.bottom.length}`}
              icon={TrendingDown}
              rows={snapshot.bottom}
              tone="text-rose-700"
              testId={`${testIdPrefix}-bottom`}
            />
          )}
        </div>
      </Panel>
      <Panel title="Category Distribution" subtitle="Units Per Category" bodyClassName="flex items-center justify-center">
        <CategoryDistributionChart
          dist={snapshot.distribution}
          unitsByCategory={snapshot.units_by_category || {}}
          testId={`${testIdPrefix}-categories`}
        />
      </Panel>
      <Panel
        title={useRangeComparison ? "Range ranking" : "Unit Snapshot"}
        subtitle={useRangeComparison ? "Range score on the same 0–100 scale · orange tick = Maharashtra" : "Average Score"}
      >
        <div className="space-y-2.5" data-testid={`${testIdPrefix}-ranges`}>
          {useRangeComparison ? (
            ranges.length ? (
              <>
                {ranges.map((r, i) => {
                  const score = r.overall_score ?? r.avg_overall_score;
                  const width = Math.max(0, Math.min(100, Number(score) || 0));
                  const delta = r.improvement;
                  const deltaTone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-500";
                  return (
                    <div
                      key={r.range || i}
                      className="grid grid-cols-[2.25rem_1fr_2.75rem] items-center gap-2 text-xs"
                      style={{ animationDelay: `${i * 40}ms` }}
                    >
                      <span className="font-bold tabular-nums text-slate-400">#{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-slate-800">
                          {r.range || "Unassigned"}{" "}
                          <span className="text-slate-400 font-normal">
                            ({r.unit_count})
                            {r.latest_rate != null ? ` · ${fmt(r.latest_rate)}%` : ""}
                            {compareMode && delta != null ? (
                              <>
                                {" · "}
                                <span className={deltaTone}>{`${fmtPP(delta)} pp`}</span>
                              </>
                            ) : null}
                          </span>
                        </span>
                        <span className="relative mt-1 block h-1.5 rounded-sm bg-slate-100">
                          <span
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
                        </span>
                      </span>
                      <span className="font-num font-semibold text-right">{fmt(score, 1)}</span>
                    </div>
                  );
                })}
                <p className="mt-2 text-[11px] text-slate-500">
                  Maharashtra score{" "}
                  <span className="font-bold text-slate-800">{mahTick == null ? "—" : fmt(mahTick, 1)}</span>
                </p>
              </>
            ) : (
              <div className="text-sm text-slate-500 py-2">No range data</div>
            )
          ) : (
            <div className="text-sm text-slate-600">
              <div className="flex justify-between py-1">
                <span>Units scored</span>
                <span className="font-num font-semibold">{totals.scored_count} / {totals.unit_count}</span>
              </div>
              <div className="flex justify-between py-1">
                <span>Avg score</span>
                <span className="font-num font-semibold">{fmt(totals.avg_overall_score)}</span>
              </div>
              {totals.latest_rate != null && (
                <div className="flex justify-between py-1">
                  <span>{rateLabel}</span>
                  <span className="font-num font-semibold">{fmt(totals.latest_rate)}%</span>
                </div>
              )}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
