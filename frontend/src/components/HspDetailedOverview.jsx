import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ReferenceLine,
} from "recharts";
import { Panel, Kpi } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import FilterBar from "@/components/FilterBar";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";

function OverviewChartTitle({ title, explainId, testId }) {
  const explain = resolveOverviewChartExplain(explainId, title);
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{title}</span>
      <ChartExplainButton explain={explain} testId={testId} />
    </span>
  );
}

const EXEC = {
  primary: "#0F3D5E",
  secondary: "#5B7C99",
  accidents: "#3D5A80",
  killed: "#9B2C2C",
  injured: "#B45309",
  line: "#0F3D5E",
  unit: "#1A6B6B",
  state: "#94A3B8",
  grid: "#E8EEF2",
  tick: "#475569",
};

const TREND_SERIES_COLORS = [
  "#0F3D5E",
  "#1A6B6B",
  "#9B2C2C",
  "#5B21B6",
  "#0369A1",
  "#15803D",
  "#BE123C",
  "#0F766E",
  "#7C2D12",
  "#334155",
];

const MH_TREND = { stroke: "#E07B12", dash: "6 4" };

function AccidentsCompareLegend({ payload }) {
  const items = payload || [];
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 pt-1 text-[11px] text-slate-600">
      {items.map((entry) => {
        const isMh = entry.value === "Maharashtra";
        return (
          <li key={String(entry.value)} className="inline-flex items-center gap-1.5">
            {isMh ? (
              <span
                aria-hidden
                className="inline-block w-4 shrink-0"
                style={{ borderTop: `2.5px dashed ${entry.color || MH_TREND.stroke}` }}
              />
            ) : (
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{ background: entry.color || CHART.navy }}
              />
            )}
            <span>{entry.value}</span>
          </li>
        );
      })}
    </ul>
  );
}

function shortPeriod(p) {
  if (!p) return "";
  return String(p).replace(/20(\d{2})/, "$1");
}

function summarizeList(selected, allLabel) {
  if (!selected?.length) return allLabel;
  if (selected.length === 1) return selected[0];
  if (selected.length === 2) return `${selected[0]}, ${selected[1]}`;
  return `${selected[0]} +${selected.length - 1}`;
}

function filterParam(v) {
  if (Array.isArray(v)) return v.length ? v.join(",") : "All";
  return v && v !== "All" ? v : "All";
}

const initialFilters = (m) => ({
  type: m.types[m.types.length - 1],
  unit: [],
  base: m.default_base,
  latest: m.default_latest,
  range: [],
  category: "All",
  period_grain: m.default_period_grain || "monthly",
  comparison: "base_vs_latest",
});

export default function HspDetailedOverview() {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [payload, setPayload] = useState(null);
  const [dashRows, setDashRows] = useState([]);
  const [rangeDashRows, setRangeDashRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const onToggleRange = useCallback((rangeName) => {
    setF((prev) => toggleRangeFilter(prev, rangeName, meta));
  }, [meta]);

  const onToggleUnit = useCallback((unitName) => {
    setF((prev) => toggleUnitFilter(prev, unitName, meta));
  }, [meta]);

  useEffect(() => {
    api("get", "/meta", { params: { domain: "hsp" } })
      .then((m) => {
        setMeta(m);
        setF(initialFilters(m));
      })
      .catch((e) => { setError(errMsg(e)); setLoading(false); });
  }, [api]);

  const load = useCallback(() => {
    if (!f) return;
    setLoading(true);
    setError(null);
    const filterParams = {
      unit: filterParam(f.unit),
      base: f.base,
      latest: f.latest,
      range: filterParam(f.range),
      category: f.category || "All",
      grain: f.period_grain || meta?.default_period_grain || "monthly",
    };
    const rangeListParams = { ...filterParams, range: "All" };
    Promise.all([
      api("get", "/hsp/detailed", { params: filterParams }),
      api("get", "/dashboard", {
        params: {
          domain: "hsp",
          type: f.type || "All",
          ...filterParams,
        },
      }),
      api("get", "/dashboard", {
        params: {
          domain: "hsp",
          type: f.type || "All",
          ...rangeListParams,
        },
      }),
    ])
      .then(([res, dash, rangeDash]) => {
        setPayload(res);
        setDashRows(dash?.rows || []);
        setRangeDashRows(rangeDash?.rows || []);
        setLoading(false);
      })
      .catch((e) => { setError(errMsg(e)); setLoading(false); });
  }, [api, f, meta?.default_period_grain]);

  useEffect(() => { load(); }, [load]);

  const unitCategories = useMemo(() => {
    const map = {};
    for (const r of dashRows) {
      if (r?.unit && r.category) map[r.unit] = r.category;
    }
    return map;
  }, [dashRows]);

  if (error) return <div className="text-rose-700 text-sm" data-testid="hsp-detailed-error">{error}</div>;
  if (!meta || !f) {
    return <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading overview…</div>;
  }

  const d = payload?.detailed;
  const mode = d?.selection_mode || (d?.unit === "All" ? "all" : "single");
  const isSingle = mode === "single";
  const isAll = mode === "all";
  const unitSummary = summarizeList(d?.units_selected || [], "All units");
  const rangeSummary = summarizeList(d?.ranges_selected || [], "All ranges");
  const categorySummary = d?.category && d.category !== "All" ? d.category : "All categories";
  const k = d?.kpis || {};
  const trendSeries = (d?.trend_series || []).filter((s) => s?.key);
  const hasOverlaySeries = trendSeries.length > 0;
  const hasRangeSeries = trendSeries.some((s) => s.kind === "range");
  const hasUnitSeries = trendSeries.some((s) => s.kind === "unit");
  const trend = (d?.unit_trend || []).map((p) => ({ ...p, label: shortPeriod(p.period) }));
  const outcomes = d?.outcomes || [];
  const reductions = d?.reductions || [];
  const topScores = d?.top_scores || [];
  const lineName = isAll ? "Maharashtra" : isSingle ? "Selected unit" : "Selected units";
  const accidentsTitle = hasOverlaySeries
    ? (hasRangeSeries && hasUnitSeries
      ? "Unit, Range And Maharashtra Accidents"
      : hasRangeSeries
        ? "Range And Maharashtra Accidents"
        : "Unit And Maharashtra Accidents")
    : (isAll ? "Maharashtra Accidents By Period" : "Unit Accidents By Period");
  const accidentsSubtitle = hasOverlaySeries
    ? `Selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · quarterly`
    : "Quarterly Accident Counts";

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="hsp-detailed">
      <FilterBar
        meta={{ ...meta, period_grain_options: undefined, period_grains: undefined }}
        f={f}
        set={setF}
        onReset={() => setF(initialFilters(meta))}
        embedded
        unitCategories={unitCategories}
        testId="hsp-detailed-filters"
      />

      <div className="relative">
        {(loading || !d) && (
          <div className="absolute inset-0 z-10 bg-white/60 flex items-center justify-center rounded-sm min-h-[12rem]">
            <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
          </div>
        )}

        {d && (
          <>
            <p className="text-xs text-slate-500 mb-3">
              {unitSummary} · {rangeSummary} · {categorySummary} · {d.base} → {d.latest}
            </p>

            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              <Kpi
                label="Total accidents"
                value={fmtInt(k.latest_accidents)}
                sub={`Base period ${fmtInt(k.base_accidents)}`}
                tone="latest"
                testId="hsp-det-kpi-accidents"
                formula={{
                  description: "Latest-period accident count (large) vs base-period accident count (subtitle) for the current selection.",
                  expression: "Latest Σ accidents · Base Σ accidents",
                  example: `Latest ${fmtInt(k.latest_accidents)} · Base ${fmtInt(k.base_accidents)}`,
                }}
              />
              <Kpi
                label="Fatalities"
                value={fmtInt(k.latest_killed)}
                sub={`Base period ${fmtInt(k.base_killed)}`}
                tone="latest"
                testId="hsp-det-kpi-killed"
                formula={{
                  description: "Latest-period fatalities (large) vs base-period fatalities (subtitle) for the current selection.",
                  expression: "Latest Σ killed · Base Σ killed",
                  example: `Latest ${fmtInt(k.latest_killed)} · Base ${fmtInt(k.base_killed)}`,
                }}
              />
              <Kpi
                label="People injured"
                value={fmtInt(k.latest_injured)}
                sub={`Base period ${fmtInt(k.base_injured)}`}
                tone="latest"
                testId="hsp-det-kpi-injured"
                formula={{
                  description: "Latest-period people injured (large) vs base-period people injured (subtitle) for the current selection.",
                  expression: "Latest Σ injured · Base Σ injured",
                  example: `Latest ${fmtInt(k.latest_injured)} · Base ${fmtInt(k.base_injured)}`,
                }}
              />
              <Kpi
                label="Fatalities per 100 accidents"
                value={fmt(k.fatality_per_100, 1)}
                sub={`Base period ${fmt(k.base_fatality_per_100, 1)}`}
                accent
                tone="latest"
                testId="hsp-det-kpi-severity"
                formula={{
                  description: "Latest-period fatalities per 100 accidents (large) vs base-period rate (subtitle). Rate = fatalities ÷ accidents × 100.",
                  expression: "Latest (Killed ÷ Accidents) × 100 · Base (Killed ÷ Accidents) × 100",
                  example: `Latest ${fmt(k.fatality_per_100, 1)} (${fmtInt(k.latest_killed)} ÷ ${fmtInt(k.latest_accidents)}) · Base ${fmt(k.base_fatality_per_100, 1)} (${fmtInt(k.base_killed)} ÷ ${fmtInt(k.base_accidents)})`,
                }}
              />
              <Kpi
                label="Maharashtra score"
                value={k.maharashtra_overall_score == null ? "—" : fmt(k.maharashtra_overall_score)}
                sub="Avg unit overall score · statewide"
                accent
                testId="hsp-det-kpi-mh-score"
                formula={{
                  description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected Base→Latest window.",
                  expression: "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
                  example: k.maharashtra_overall_score == null
                    ? "No scored units"
                    : `Avg overall = ${fmt(k.maharashtra_overall_score)}`,
                }}
              />
              <Kpi
                label="Units with fewer fatalities"
                value={k.units_fewer_fatalities == null ? "—" : fmtInt(k.units_fewer_fatalities)}
                sub={
                  k.units_compared == null
                    ? "Latest fatalities < base"
                    : `${fmtInt(k.units_fewer_fatalities)} of ${fmtInt(k.units_compared)} compared units`
                }
                testId="hsp-det-kpi-fewer-fatalities"
                formula={{
                  description: "Count of units in the current selection whose latest-period fatalities are strictly fewer than base-period fatalities.",
                  expression: "Count(latest killed < base killed)",
                  example: k.units_compared == null
                    ? "No comparable units"
                    : `${fmtInt(k.units_fewer_fatalities)} of ${fmtInt(k.units_compared)} units`,
                }}
              />
            </motion.div>

            {(dashRows.length > 0 || rangeDashRows.length > 0) && (
              <div className="mt-4">
                <ConvictionDashboardPanels
                  rows={dashRows}
                  rangeRows={rangeDashRows.length ? rangeDashRows : dashRows}
                  selectedRanges={selectedRangeList(f)}
                  onToggleRange={onToggleRange}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
                rows={rangeDashRows.length ? rangeDashRows : dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={selectedRangeList(f)}
                maharashtraScore={k.maharashtra_overall_score}
                maharashtraRate={null}
                maharashtraChange={null}
                compareMode={f.base !== f.latest}
                periodLabel={f.base && f.latest ? `${f.base} → ${f.latest}` : ""}
                rateMetricLabel="Fatality Rate"
                rateAxisLabel="Fatality / 100 accidents"
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
              />

              <Panel
                title={<OverviewChartTitle title={accidentsTitle} explainId="volumes" testId="hsp-det-chart-accidents-info" />}
                subtitle={accidentsSubtitle}
                testId="hsp-det-chart-accidents"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
                      <Legend content={hasOverlaySeries ? <AccidentsCompareLegend /> : <OrderedLegend />} />
                      {hasOverlaySeries ? (
                        <>
                          <Line
                            type="monotone"
                            dataKey="state_accidents"
                            name="Maharashtra"
                            stroke={MH_TREND.stroke}
                            strokeWidth={2.75}
                            strokeDasharray={MH_TREND.dash}
                            dot={{ r: 3, fill: "#fff", stroke: MH_TREND.stroke, strokeWidth: 2 }}
                            connectNulls
                            isAnimationActive
                            animationDuration={CHART.animationDuration}
                          />
                          {trendSeries.map((series, idx) => {
                            const color = TREND_SERIES_COLORS[idx % TREND_SERIES_COLORS.length];
                            return (
                              <Line
                                key={series.key}
                                type="monotone"
                                dataKey={series.key}
                                name={series.label || series.id || series.key}
                                stroke={color}
                                strokeWidth={2.25}
                                dot={{ r: 2.5, fill: "#fff", stroke: color, strokeWidth: 2 }}
                                connectNulls
                                isAnimationActive
                                animationDuration={CHART.animationDuration}
                              />
                            );
                          })}
                        </>
                      ) : (
                        <Line
                          type="monotone"
                          dataKey="accidents"
                          name={lineName}
                          stroke={EXEC.accidents}
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: "#fff", stroke: EXEC.accidents, strokeWidth: 2 }}
                          connectNulls
                          isAnimationActive
                          animationDuration={CHART.animationDuration}
                        />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={<OverviewChartTitle title={isAll ? "Statewide Fatalities" : "Unit Fatalities"} explainId="rates" testId="hsp-det-chart-fatalities-info" />}
                subtitle="Quarterly Counts"
                testId="hsp-det-chart-fatalities"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
                      <Line type="monotone" dataKey="killed" name="Fatalities" stroke={EXEC.killed} strokeWidth={2.5} dot={{ r: 3, fill: "#fff", stroke: EXEC.killed, strokeWidth: 2 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={<OverviewChartTitle title={isAll ? "Statewide Injured" : "Unit Injured"} explainId="rates" testId="hsp-det-chart-injured-info" />}
                subtitle="Quarterly Counts"
                testId="hsp-det-chart-injured"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
                      <Line type="monotone" dataKey="injured" name="Injured" stroke={EXEC.injured} strokeWidth={2.5} dot={{ r: 3, fill: "#fff", stroke: EXEC.injured, strokeWidth: 2 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
              <Panel
                title={<OverviewChartTitle title="Unit Outcomes In The Selected Periods" explainId="comparison" testId="hsp-det-chart-compare-info" />}
                subtitle="Base Vs Latest Counts"
                testId="hsp-det-chart-compare"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={outcomes} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="outcome" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
                      <Legend content={<OrderedLegend />} />
                      <Bar dataKey="base" name="Base" fill={EXEC.secondary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="latest" name="Latest" fill={EXEC.primary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-slate-500 mt-2">Counts compare the selected base and latest quarters.</p>
              </Panel>

              <Panel
                title={<OverviewChartTitle title="Reductions From Base Period (%)" explainId="beyond" testId="hsp-det-chart-reductions-info" />}
                subtitle="Positive Percentages Indicate Reductions"
                testId="hsp-det-chart-reductions"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={reductions} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="outcome" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} />
                      <Tooltip content={<TipBox unit="%" />} />
                      <Legend />
                      <ReferenceLine y={0} stroke={EXEC.tick} />
                      <Bar dataKey="unit" name={isAll ? "Statewide" : lineName} fill={EXEC.unit} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      {!isAll && (
                        <Bar dataKey="statewide" name="Statewide" fill={EXEC.state} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={<OverviewChartTitle title="Highest Scores In The Selected Category" explainId="topscores" testId="hsp-det-chart-topscores-info" />}
                subtitle={categorySummary === "All categories" ? "Top 5 units statewide" : `Top 5 in ${categorySummary}`}
                testId="hsp-det-chart-topscores"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={topScores} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} domain={[0, 100]} />
                      <YAxis type="category" dataKey="label" width={140} tick={{ fill: EXEC.tick, fontSize: 10 }} />
                      <Tooltip content={<TipBox />} />
                      <Bar dataKey="overall_score" name="Overall score" fill={EXEC.primary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>
          </>
        )}
      </div>
    </motion.section>
  );
}
