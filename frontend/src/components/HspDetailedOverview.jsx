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
import PeriodShadeBands from "@/components/PeriodShadeBands";
import PillSwitch from "@/components/PillSwitch";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";

const OUTCOME_VIEW_OPTS = [
  { id: "accidents", label: "Accidents" },
  { id: "fatalities", label: "Fatalities" },
  { id: "injured", label: "Injured" },
];

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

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
  const [outcomeView, setOutcomeView] = useState("accidents");
  const [outcomeGran, setOutcomeGran] = useState("monthly");
  const [monthlyTrendRows, setMonthlyTrendRows] = useState([]);
  const [trendSeriesMeta, setTrendSeriesMeta] = useState([]);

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
    if (!f || !meta) return;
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
    // Outcome chart Month/Quarter switch always aggregates from monthly source.
    const monthlyPeriods = meta?.period_grains?.monthly?.periods || meta?.periods || [];
    const monthlyBase = defaultPeriodWindow(monthlyPeriods, "monthly").base || f.base;
    const monthlyLatest = monthlyPeriods[monthlyPeriods.length - 1] || f.latest;
    const trendParams = {
      ...filterParams,
      grain: "monthly",
      base: monthlyBase,
      latest: monthlyLatest,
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
      api("get", "/hsp/detailed", { params: trendParams }),
    ])
      .then(([res, dash, rangeDash, monthlyRes]) => {
        setPayload(res);
        setDashRows(dash?.rows || []);
        setRangeDashRows(rangeDash?.rows || []);
        setMonthlyTrendRows(monthlyRes?.detailed?.unit_trend || []);
        setTrendSeriesMeta(monthlyRes?.detailed?.trend_series || res?.detailed?.trend_series || []);
        setLoading(false);
      })
      .catch((e) => { setError(errMsg(e)); setLoading(false); });
  }, [api, f, meta]);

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
  const trendSeries = (trendSeriesMeta.length ? trendSeriesMeta : (d?.trend_series || []))
    .filter((s) => s?.key);
  const hasOverlaySeries = trendSeries.length > 0;
  const hasRangeSeries = trendSeries.some((s) => s.kind === "range");
  const hasUnitSeries = trendSeries.some((s) => s.kind === "unit");
  const seriesKeys = trendSeries.map((s) => s.key);
  const monthlyTrend = (monthlyTrendRows.length ? monthlyTrendRows : (d?.unit_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  const isQuarterly = outcomeGran === "quarterly";
  const grainTrend = isQuarterly
    ? aggregateTrendByQuarter(monthlyTrend, seriesKeys)
    : monthlyTrend;
  const trend = grainTrend.map((p) => ({
    ...p,
    label: shortPeriod(p.period || p.label),
  }));
  const outcomes = d?.outcomes || [];
  const reductions = d?.reductions || [];
  const lineName = isAll ? "Maharashtra" : isSingle ? "Selected unit" : "Selected units";
  const grainLabel = isQuarterly ? "Quarterly" : "Monthly";
  const outcomeMetric = outcomeView === "fatalities"
    ? {
      id: "fatalities",
      label: "Fatalities",
      dataKey: "killed",
      stateKey: "state_killed",
      seriesSuffix: "_killed",
      stroke: EXEC.killed,
      explainId: "rates",
      testId: "hsp-det-chart-outcomes",
      infoTestId: "hsp-det-chart-outcomes-info",
      plainTitle: isAll ? "Statewide Fatalities" : "Unit Fatalities",
    }
    : outcomeView === "injured"
      ? {
        id: "injured",
        label: "Injured",
        dataKey: "injured",
        stateKey: "state_injured",
        seriesSuffix: "_injured",
        stroke: EXEC.injured,
        explainId: "rates",
        testId: "hsp-det-chart-outcomes",
        infoTestId: "hsp-det-chart-outcomes-info",
        plainTitle: isAll ? "Statewide Injured" : "Unit Injured",
      }
      : {
        id: "accidents",
        label: "Accidents",
        dataKey: "accidents",
        stateKey: "state_accidents",
        seriesSuffix: "",
        stroke: EXEC.accidents,
        explainId: "volumes",
        testId: "hsp-det-chart-outcomes",
        infoTestId: "hsp-det-chart-outcomes-info",
        plainTitle: isAll ? "Maharashtra Accidents By Period" : "Unit Accidents By Period",
      };
  const outcomeOverlayTitle = hasOverlaySeries
    ? (hasRangeSeries && hasUnitSeries
      ? `Unit, Range And Maharashtra ${outcomeMetric.label}`
      : hasRangeSeries
        ? `Range And Maharashtra ${outcomeMetric.label}`
        : `Unit And Maharashtra ${outcomeMetric.label}`)
    : outcomeMetric.plainTitle;
  const outcomeSubtitle = hasOverlaySeries
    ? `Selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${grainLabel.toLowerCase()} · shaded = Base / Latest`
    : `${grainLabel} Counts · shaded = Base / Latest`;
  // Use full period labels for span matching; shadeBounds shortens x1/x2 to match axis ticks.
  const outcomeAxisPeriods = trend.map((p) => p.period || p.label);
  const baseShade = shadeBounds(outcomeAxisPeriods, f.base || d?.base, { shorten: true });
  const latestShade = shadeBounds(outcomeAxisPeriods, f.latest || d?.latest, { shorten: true });
  const periodBands = <PeriodShadeBands baseShade={baseShade} latestShade={latestShade} />;
  const outcomeSeriesKey = (seriesKey) => (
    outcomeMetric.seriesSuffix ? `${seriesKey}${outcomeMetric.seriesSuffix}` : seriesKey
  );
  const outcomeViewControl = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <PillSwitch
        value={outcomeView}
        onChange={setOutcomeView}
        options={OUTCOME_VIEW_OPTS}
        testId="hsp-det-outcome-view"
        ariaLabel="Outcome series"
        cols={3}
      />
      <PillSwitch
        value={outcomeGran}
        onChange={setOutcomeGran}
        options={TREND_GRAN_OPTS}
        testId="hsp-det-outcome-gran"
        ariaLabel="Outcome period grain"
        cols={2}
      />
    </div>
  );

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
                  expression: "Latest Σ fatalities · Base Σ fatalities",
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
                  expression: "Latest (Fatalities ÷ Accidents) × 100 · Base (Fatalities ÷ Accidents) × 100",
                  example: `Latest ${fmt(k.fatality_per_100, 1)} (${fmtInt(k.latest_killed)} ÷ ${fmtInt(k.latest_accidents)}) · Base ${fmt(k.base_fatality_per_100, 1)} (${fmtInt(k.base_killed)} ÷ ${fmtInt(k.base_accidents)})`,
                }}
              />
              <Kpi
                label="Maharashtra Overall Score"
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
                hoverList={{
                  title: "Fewer fatalities vs base",
                  items: (dashRows || [])
                    .filter((r) => (
                      r?.unit
                      && r.base_killed != null
                      && r.latest_killed != null
                      && r.latest_killed < r.base_killed
                    ))
                    .sort((a, b) => (a.latest_killed - a.base_killed) - (b.latest_killed - b.base_killed))
                    .map((r) => ({
                      label: r.unit,
                      meta: `${fmtInt(r.latest_killed)} ← ${fmtInt(r.base_killed)}`,
                    })),
                }}
                formula={{
                  description: "Count of units in the current selection whose latest-period fatalities are strictly fewer than base-period fatalities.",
                  expression: "Count(latest fatalities < base fatalities)",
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
                title={<OverviewChartTitle title={outcomeOverlayTitle} explainId={outcomeMetric.explainId} testId={outcomeMetric.infoTestId} />}
                subtitle={outcomeSubtitle}
                right={outcomeViewControl}
                testId={outcomeMetric.testId}
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart key={`${outcomeView}-${outcomeGran}`} data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
                      {periodBands}
                      <Legend content={hasOverlaySeries ? <AccidentsCompareLegend /> : <OrderedLegend />} />
                      {hasOverlaySeries ? (
                        <>
                          <Line
                            type="monotone"
                            dataKey={outcomeMetric.stateKey}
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
                                key={`${outcomeView}-${series.key}`}
                                type="monotone"
                                dataKey={outcomeSeriesKey(series.key)}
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
                          dataKey={outcomeMetric.dataKey}
                          name={outcomeView === "accidents" ? lineName : outcomeMetric.label}
                          stroke={outcomeMetric.stroke}
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: "#fff", stroke: outcomeMetric.stroke, strokeWidth: 2 }}
                          connectNulls
                          isAnimationActive
                          animationDuration={CHART.animationDuration}
                        />
                      )}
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
            </div>
          </>
        )}
      </div>
    </motion.section>
  );
}
