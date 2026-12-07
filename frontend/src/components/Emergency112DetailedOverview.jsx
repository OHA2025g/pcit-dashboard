import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend,
} from "recharts";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import FilterBar from "@/components/FilterBar";
import PillSwitch from "@/components/PillSwitch";
import PeriodShadeBands from "@/components/PeriodShadeBands";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, fmtDuration } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

/** Distinct strokes for selected unit / range response-time lines. */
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

/** Dotted Maharashtra benchmark — never reused for unit/range series. */
const MH_TREND = { stroke: "#E07B12", dash: "6 4" };

function MhCompareLegend({ payload }) {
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
  tertiary: "#3D5A80",
  responded: "#1A6B6B",
  line: "#0F3D5E",
  stateLine: "#1A6B6B",
  closure: "#0F766E",
  closureState: "#14B8A6",
  co: "#0F3D5E",
  do: "#5B7C99",
  mdt: "#1A6B6B",
  grid: "#E8EEF2",
  tick: "#475569",
};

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

const initialFilters = (m) => {
  const grain = m.default_period_grain || "monthly";
  const grainMeta = m.period_grains?.[grain];
  return {
    type: m.types[m.types.length - 1],
    unit: [],
    base: grainMeta?.default_base || m.default_base,
    latest: grainMeta?.default_latest || m.default_latest,
    range: [],
    category: "All",
    period_grain: grain,
    comparison: "base_vs_latest",
  };
};

export default function Emergency112DetailedOverview() {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [payload, setPayload] = useState(null);
  const [dashRows, setDashRows] = useState([]);
  const [rangeDashRows, setRangeDashRows] = useState([]);
  const [monthlyTrendRows, setMonthlyTrendRows] = useState([]);
  const [trendSeriesMeta, setTrendSeriesMeta] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [trendGran, setTrendGran] = useState("monthly");

  const onToggleRange = useCallback((rangeName) => {
    setF((prev) => {
      if (!prev) return prev;
      const cur = Array.isArray(prev.range) ? prev.range : (prev.range && prev.range !== "All" ? [prev.range] : []);
      const next = cur.includes(rangeName) ? cur.filter((r) => r !== rangeName) : [...cur, rangeName];
      const unitRanges = meta?.unit_ranges || {};
      const curUnits = Array.isArray(prev.unit) ? prev.unit : (prev.unit && prev.unit !== "All" ? [prev.unit] : []);
      const unit = next.length ? curUnits.filter((u) => next.includes(unitRanges[u])) : curUnits;
      return { ...prev, range: next, unit };
    });
  }, [meta?.unit_ranges]);

  const onToggleUnit = useCallback((unitName) => {
    setF((prev) => {
      if (!prev) return prev;
      const cur = Array.isArray(prev.unit) ? prev.unit : (prev.unit && prev.unit !== "All" ? [prev.unit] : []);
      const next = cur.includes(unitName) ? cur.filter((u) => u !== unitName) : [...cur, unitName];
      const unitRanges = meta?.unit_ranges || {};
      const curRanges = Array.isArray(prev.range) ? prev.range : (prev.range && prev.range !== "All" ? [prev.range] : []);
      const parent = unitRanges[unitName];
      const range = (next.length && parent && curRanges.length)
        ? (curRanges.includes(parent) ? curRanges : [...curRanges, parent])
        : curRanges;
      return { ...prev, unit: next, range };
    });
  }, [meta?.unit_ranges]);

  useEffect(() => {
    api("get", "/meta", { params: { domain: "emergency112" } })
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
    const grain = f.period_grain || "monthly";
    const filterParams = {
      unit: filterParam(f.unit),
      base: f.base,
      latest: f.latest,
      range: filterParam(f.range),
      category: f.category || "All",
      grain,
    };
    // Response-time chart stays monthly/quarterly; filter grain still drives KPIs / Base–Latest.
    const monthlyPeriods = meta?.period_grains?.monthly?.periods || meta?.periods || [];
    const monthlyWin = defaultPeriodWindow(monthlyPeriods, "monthly");
    const trendParams = {
      ...filterParams,
      grain: "monthly",
      base: monthlyWin.base || f.base,
      latest: monthlyPeriods[monthlyPeriods.length - 1] || f.latest,
    };
    const rangeListParams = { ...filterParams, range: "All" };
    Promise.all([
      api("get", "/emergency112/detailed", { params: filterParams }),
      api("get", "/dashboard", {
        params: {
          domain: "emergency112",
          type: f.type || "All",
          ...filterParams,
        },
      }),
      api("get", "/dashboard", {
        params: {
          domain: "emergency112",
          type: f.type || "All",
          ...rangeListParams,
        },
      }),
      api("get", "/emergency112/detailed", { params: trendParams }),
    ])
      .then(([res, dash, rangeDash, monthlyRes]) => {
        setPayload(res);
        setDashRows(dash?.rows || []);
        setRangeDashRows(rangeDash?.rows || []);
        setMonthlyTrendRows(monthlyRes?.detailed?.unit_trend || []);
        setTrendSeriesMeta(
          monthlyRes?.detailed?.trend_series
          || res?.detailed?.trend_series
          || [],
        );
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

  if (error) return <div className="text-rose-700 text-sm" data-testid="112-detailed-error">{error}</div>;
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
  const isQuarterly = trendGran === "quarterly";
  const timeTrend = (isQuarterly
    ? aggregateTrendByQuarter(monthlyTrend, seriesKeys)
    : monthlyTrend
  ).map((p) => ({ ...p, label: shortPeriod(p.period || p.label) }));
  // Volumes / other charts still follow filter-grain detailed series.
  const trend = (d?.unit_trend || []).map((p) => ({ ...p, label: shortPeriod(p.period) }));
  const components = d?.component_periods || [];
  const rateLineName = isAll
    ? "All units"
    : isSingle
      ? "Selected unit"
      : ((d?.units_selected || []).length > 1
        ? "Selected units"
        : ((d?.ranges_selected || []).length ? "Selected ranges" : "Selected units"));
  const timeAxisPeriods = timeTrend.map((p) => p.label || p.period);
  const baseShade = shadeBounds(timeAxisPeriods, f.base || d?.base, { shorten: true });
  const latestShade = shadeBounds(timeAxisPeriods, f.latest || d?.latest, { shorten: true });
  const periodBands = <PeriodShadeBands baseShade={baseShade} latestShade={latestShade} />;
  const timeAxis = {
    interval: 0,
    angle: isQuarterly ? -25 : -45,
    textAnchor: "end",
    height: isQuarterly ? 48 : 58,
    tick: { fill: EXEC.tick, fontSize: 10 },
    minTickGap: 0,
  };
  const timeMinutes = timeTrend.flatMap((p) => {
    const vals = [p.mean_minutes, p.state_minutes];
    if (hasOverlaySeries) {
      for (const s of trendSeries) vals.push(p[s.key]);
    }
    return vals;
  }).filter((v) => v != null && !Number.isNaN(v));
  const timeYDomain = (() => {
    if (!timeMinutes.length) return [0, 12];
    const hi = Math.max(...timeMinutes);
    const yMax = Math.max(3, Math.ceil(hi / 3) * 3 + 3);
    return [0, yMax];
  })();
  const showMhBenchmark = !isAll || hasOverlaySeries;
  const timeChartTitle = hasOverlaySeries
    ? "Response time by selection (minutes)"
    : isAll
      ? "Statewide Response Time (minutes)"
      : "Unit and Maharashtra response time (minutes)";
  const timeSubtitle = hasOverlaySeries
    ? (isQuarterly
      ? `Quarterly trend for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`
      : `Every available month for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`)
    : isQuarterly
      ? (isAll
        ? "Quarterly trend across all units · shaded = Base / Latest"
        : "Selected unit/range vs statewide · quarterly · shaded = Base / Latest · orange = Maharashtra")
      : (isAll
        ? "Every available month across all units · shaded = Base / Latest"
        : "Selected unit/range vs statewide · monthly · shaded = Base / Latest · orange = Maharashtra");
  const volumesTitle = isAll
    ? "Statewide Call Volumes"
    : isSingle
      ? "Unit call volumes"
      : "Selection call volumes";
  const volumesSubtitle = isQuarterly
    ? "Actionable and responded counts by quarter · shaded = Base / Latest"
    : "Actionable and responded counts for every available month · shaded = Base / Latest";
  const trendGranControl = (
    <PillSwitch
      value={trendGran}
      onChange={setTrendGran}
      options={TREND_GRAN_OPTS}
      testId="112-det-trend-gran"
      ariaLabel="Trend grain"
      cols={2}
    />
  );

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="112-detailed">
      <FilterBar
        meta={meta}
        f={f}
        set={setF}
        onReset={() => setF(initialFilters(meta))}
        embedded
        unitCategories={unitCategories}
        testId="112-detailed-filters"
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
              {unitSummary} · {rangeSummary} · {categorySummary}
              {" · "}
              {meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"}
              {" · "}
              {d.base} → {d.latest}
            </p>

            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              <Kpi
                label="Actionable calls"
                value={fmtInt(k.latest_actionable)}
                sub={`Base period ${fmtInt(k.base_actionable)}`}
                tone="latest"
                testId="112-det-kpi-actionable"
                formula={{
                  description: "Latest-period actionable calls (large) vs base-period actionable calls (subtitle) for the current selection.",
                  expression: "Latest Σ actionable · Base Σ actionable",
                  example: `Latest ${fmtInt(k.latest_actionable)} · Base ${fmtInt(k.base_actionable)}`,
                }}
              />
              <Kpi
                label="Average response time"
                value={fmtDuration(k.latest_mean_sec)}
                sub={`Base period ${fmtDuration(k.base_mean_sec)}`}
                accent
                tone="latest"
                testId="112-det-kpi-time"
                formula={{
                  description: isAll
                    ? "Unweighted mean of unit response times for the latest period vs base period."
                    : "Average response time for the current selection: latest (large) vs base (subtitle).",
                  expression: "Avg(total response time)",
                  example: `Latest ${fmtDuration(k.latest_mean_sec)} · Base ${fmtDuration(k.base_mean_sec)}`,
                }}
              />
              <Kpi
                label="Closed within 100m"
                value={`${fmt(k.latest_closure_rate)}%`}
                sub={`Base period ${fmt(k.base_closure_rate)}%`}
                tone="latest"
                testId="112-det-kpi-closure"
                formula={{
                  description: "Latest-period share of events closed within 100m (large) vs base period (subtitle). Rate = closed ≤100m ÷ actionable × 100.",
                  expression: "Latest (Σ closed ≤100m ÷ Σ actionable) × 100 · Base (Σ closed ≤100m ÷ Σ actionable) × 100",
                  example: `Latest ${fmt(k.latest_closure_rate)}% (${fmtInt(k.latest_closed_100m)} ÷ ${fmtInt(k.latest_actionable)}) · Base ${fmt(k.base_closure_rate)}% (${fmtInt(k.base_closed_100m)} ÷ ${fmtInt(k.base_actionable)})`,
                }}
              />
              <Kpi
                label="Time improvement"
                value={<Delta value={k.time_improvement_pct} suffix="%" />}
                sub="Faster vs base (response time)"
                testId="112-det-kpi-time-imp"
                formula={{
                  description: "Percent reduction in average response time from base to latest. Positive = faster.",
                  expression: "(Base time − Latest time) ÷ Base time × 100",
                  example: k.time_improvement_pct == null
                    ? "No base/latest time"
                    : `(${fmtDuration(k.base_mean_sec)} − ${fmtDuration(k.latest_mean_sec)}) ÷ base = ${fmt(k.time_improvement_pct)}%`,
                }}
              />
              <Kpi
                label="Maharashtra Score"
                value={k.maharashtra_overall_score == null ? "—" : fmt(k.maharashtra_overall_score)}
                sub="Avg unit overall score · statewide"
                accent
                testId="112-det-kpi-mh-score"
                formula={{
                  description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected Base→Latest window.",
                  expression: "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement)",
                  example: k.maharashtra_overall_score == null
                    ? "No scored units"
                    : `Avg overall = ${fmt(k.maharashtra_overall_score)}`,
                }}
              />
              <Kpi
                label="Unit Faster"
                value={k.units_faster == null ? "—" : fmtInt(k.units_faster)}
                sub={
                  k.scored_unit_count == null
                    ? "Response time down vs base"
                    : `${fmtInt(k.units_faster)} of ${fmtInt(k.scored_unit_count)} units · slower ${fmtInt(k.units_slower ?? 0)}`
                }
                testId="112-det-kpi-units-faster"
                formula={{
                  description: "Count of units in the current selection whose average response time improved (time improvement % > 0) versus base.",
                  expression: "Count(time improvement % > 0)",
                  example: k.scored_unit_count == null
                    ? "No comparable units"
                    : `${fmtInt(k.units_faster)} faster · ${fmtInt(k.units_slower ?? 0)} slower of ${fmtInt(k.scored_unit_count)}`,
                }}
              />
            </motion.div>

            {(dashRows.length > 0 || rangeDashRows.length > 0) && (
              <div className="mt-4">
                <ConvictionDashboardPanels
                  rows={dashRows}
                  rangeRows={rangeDashRows.length ? rangeDashRows : dashRows}
                  selectedRanges={Array.isArray(f.range) ? f.range : []}
                  onToggleRange={onToggleRange}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
                rows={rangeDashRows.length ? rangeDashRows : dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={Array.isArray(f.range) ? f.range : []}
                maharashtraScore={k.maharashtra_overall_score}
                maharashtraRate={null}
                maharashtraChange={null}
                compareMode={f.base !== f.latest}
                periodLabel={f.base && f.latest ? `${f.base} → ${f.latest}` : ""}
                rateMetricLabel="Response rate"
                rateAxisLabel="Response / closure rate (%)"
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
              />

              <Panel
                title={
                  <OverviewChartTitle
                    title={timeChartTitle}
                    explainId="rates"
                    testId="112-det-chart-time-info"
                  />
                }
                subtitle={timeSubtitle}
                right={trendGranControl}
                testId="112-det-chart-time"
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={timeTrend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" {...timeAxis} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit=" min" width={48} domain={timeYDomain} />
                      <Tooltip content={<TipBox unit=" min" />} />
                      {periodBands}
                      <Legend content={showMhBenchmark ? <MhCompareLegend /> : <OrderedLegend />} />
                      {hasOverlaySeries ? (
                        <>
                          <Line
                            type="monotone"
                            dataKey="state_minutes"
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
                        <>
                          <Line
                            type="monotone"
                            dataKey="mean_minutes"
                            name={rateLineName}
                            stroke={EXEC.line}
                            strokeWidth={2.5}
                            dot={{ r: 3, fill: "#fff", stroke: EXEC.line, strokeWidth: 2 }}
                            connectNulls
                            isAnimationActive
                            animationDuration={CHART.animationDuration}
                          />
                          {showMhBenchmark && (
                            <Line
                              type="monotone"
                              dataKey="state_minutes"
                              name="Maharashtra"
                              stroke={MH_TREND.stroke}
                              strokeWidth={2.75}
                              strokeDasharray={MH_TREND.dash}
                              dot={{ r: 3, fill: "#fff", stroke: MH_TREND.stroke, strokeWidth: 2 }}
                              connectNulls
                              isAnimationActive
                              animationDuration={CHART.animationDuration}
                            />
                          )}
                        </>
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title={volumesTitle}
                    explainId="volumes"
                    testId="112-det-chart-volumes-info"
                  />
                }
                subtitle={volumesSubtitle}
                right={(
                  <PillSwitch
                    value={trendGran}
                    onChange={setTrendGran}
                    options={TREND_GRAN_OPTS}
                    testId="112-det-volumes-trend-gran"
                    ariaLabel="Trend grain"
                    cols={2}
                  />
                )}
                testId="112-det-chart-volumes"
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={timeTrend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" {...timeAxis} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={56} />
                      <Tooltip content={<TipBox />} />
                      {periodBands}
                      <Legend content={<OrderedLegend />} />
                      <Bar dataKey="actionable" name="Actionable" fill={EXEC.tertiary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="responded" name="Responded" fill={EXEC.responded} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
              <Panel
                title={
                  <OverviewChartTitle
                    title="Response Components By Period (Minutes)"
                    explainId="comparison"
                    testId="112-det-chart-components-info"
                  />
                }
                subtitle="CO, DO And MDT Averages For Base And Latest"
                testId="112-det-chart-components"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={components} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="period" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={42} />
                      <Tooltip content={<TipBox unit=" min" />} />
                      <Legend />
                      <Bar dataKey="co_minutes" name="CO" fill={EXEC.co} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="do_minutes" name="DO" fill={EXEC.do} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="mdt_minutes" name="MDT" fill={EXEC.mdt} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-slate-500 mt-2">Components use the CO, DO and MDT times recorded in the source.</p>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title={isAll ? "Statewide closures within 100m by month" : "Closures Within 100m By Month"}
                    explainId="beyond"
                    testId="112-det-chart-closure-info"
                  />
                }
                subtitle="Closed ≤100m ÷ Actionable"
                testId="112-det-chart-closure"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} />
                      <Tooltip content={<TipBox unit="%" />} />
                      <Legend />
                      <Line type="monotone" dataKey="closure_rate" name={rateLineName} stroke={EXEC.closure} strokeWidth={2.5} dot={{ r: 4, fill: "#fff", stroke: EXEC.closure, strokeWidth: 2 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                      {!isAll && (
                        <Line type="monotone" dataKey="state_closure_rate" name="Statewide" stroke={EXEC.closureState} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                      )}
                    </LineChart>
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
