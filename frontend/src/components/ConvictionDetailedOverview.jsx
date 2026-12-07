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
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import PeriodShadeBands from "@/components/PeriodShadeBands";
import PillSwitch from "@/components/PillSwitch";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";

function OverviewChartTitle({ title, explainId, testId }) {
  const explain = resolveOverviewChartExplain(explainId, title);
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{title}</span>
      <ChartExplainButton explain={explain} testId={testId} />
    </span>
  );
}

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

const EXEC = {
  primary: "#0F3D5E",
  secondary: "#5B7C99",
  tertiary: "#3D5A80",
  convicted: "#1A6B6B",
  gain: "#2D6A4F",
  decline: "#9B2C2C",
  line: "#0F3D5E",
  stateLine: "#E07B12", // Maharashtra — orange dotted
  stateDash: "3 4",
  grid: "#E8EEF2",
  tick: "#475569",
};

/** Distinct strokes for multi unit / range rate lines. */
const TREND_SERIES_COLORS = [
  "#0F3D5E",
  "#1A6B6B",
  "#9B2C2C",
  "#B45309",
  "#5B21B6",
  "#0369A1",
  "#15803D",
  "#BE123C",
  "#0F766E",
  "#7C2D12",
];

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

export default function ConvictionDetailedOverview({
  meta: sharedMeta = null,
  f: sharedF = null,
  setF: sharedSetF = null,
  unitCategories: sharedUnitCategories = null,
  hideFilters = false,
  onReset = null,
} = {}) {
  const api = useApi();
  const controlled = Boolean(sharedMeta && sharedF && sharedSetF);
  const [localMeta, setLocalMeta] = useState(null);
  const [localF, setLocalF] = useState(null);
  const meta = controlled ? sharedMeta : localMeta;
  const f = controlled ? sharedF : localF;
  const setF = controlled ? sharedSetF : setLocalF;
  const [payload, setPayload] = useState(null);
  const [dashRows, setDashRows] = useState([]);
  const [rangeDashRows, setRangeDashRows] = useState([]);
  const [monthlyTrendRows, setMonthlyTrendRows] = useState([]);
  const [trendSeriesMeta, setTrendSeriesMeta] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [trendGran, setTrendGran] = useState("monthly");

  const onToggleRange = useCallback((rangeName) => {
    if (!setF) return;
    setF((prev) => {
      if (!prev) return prev;
      const cur = Array.isArray(prev.range) ? prev.range : (prev.range && prev.range !== "All" ? [prev.range] : []);
      const next = cur.includes(rangeName) ? cur.filter((r) => r !== rangeName) : [...cur, rangeName];
      const unitRanges = meta?.unit_ranges || {};
      const curUnits = Array.isArray(prev.unit) ? prev.unit : (prev.unit && prev.unit !== "All" ? [prev.unit] : []);
      const unit = next.length ? curUnits.filter((u) => next.includes(unitRanges[u])) : curUnits;
      return { ...prev, range: next, unit };
    });
  }, [meta?.unit_ranges, setF]);

  const onToggleUnit = useCallback((unitName) => {
    if (!setF) return;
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
  }, [meta?.unit_ranges, setF]);

  useEffect(() => {
    if (controlled) return undefined;
    api("get", "/meta", { params: { domain: "conviction" } })
      .then((m) => {
        setLocalMeta(m);
        setLocalF(initialFilters(m));
      })
      .catch((e) => { setError(errMsg(e)); setLoading(false); });
    return undefined;
  }, [api, controlled]);

  const load = useCallback(() => {
    if (!f || !meta) return;
    setLoading(true);
    setError(null);
    const grain = f.period_grain || meta?.default_period_grain || "monthly";
    const filterParams = {
      unit: filterParam(f.unit),
      type: f.type,
      base: f.base,
      latest: f.latest,
      range: filterParam(f.range),
      category: f.category || "All",
      grain,
    };
    // Trend charts always use monthly series; top period-grain only drives Base/Latest bands + KPIs.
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
      api("get", "/conviction/detailed", { params: filterParams }),
      api("get", "/dashboard", { params: { domain: "conviction", ...filterParams } }),
      api("get", "/dashboard", { params: { domain: "conviction", ...rangeListParams } }),
      api("get", "/conviction/detailed", { params: trendParams }),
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

  const localUnitCategories = useMemo(() => {
    const map = {};
    for (const r of dashRows) {
      if (r?.unit && r.category) map[r.unit] = r.category;
    }
    return map;
  }, [dashRows]);
  const unitCategories = sharedUnitCategories || localUnitCategories;

  if (error) return <div className="text-rose-700 text-sm" data-testid="conviction-detailed-error">{error}</div>;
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
  const trend = trendGran === "quarterly"
    ? aggregateTrendByQuarter(monthlyTrend, seriesKeys)
    : monthlyTrend;
  const isQuarterly = trendGran === "quarterly";
  const axisPeriods = trend.map((p) => p.label || p.period);
  // Bands follow filter Base/Latest (any grain); trend series stays monthly/quarterly.
  const baseShade = shadeBounds(axisPeriods, f.base || d?.base, { shorten: false });
  const latestShade = shadeBounds(axisPeriods, f.latest || d?.latest, { shorten: false });
  const periodBands = <PeriodShadeBands baseShade={baseShade} latestShade={latestShade} />;
  const trendAxis = {
    interval: 0,
    angle: isQuarterly ? -25 : -45,
    textAnchor: "end",
    height: isQuarterly ? 48 : 58,
    tick: { fill: EXEC.tick, fontSize: 10 },
    minTickGap: 0,
  };
  const trendRates = trend.flatMap((p) => {
    const vals = hasOverlaySeries ? [p.state_rate] : [p.rate, p.state_rate];
    for (const key of seriesKeys) vals.push(p[key]);
    return vals;
  }).filter((v) => v != null && !Number.isNaN(v));
  const rateYDomain = (() => {
    if (!trendRates.length) return [0, 100];
    const lo = Math.min(...trendRates);
    const hi = Math.max(...trendRates);
    const yMin = lo >= 20 ? 20 : Math.max(0, Math.floor(lo / 5) * 5 - 5);
    const yMax = Math.max(yMin + 10, Math.ceil(hi / 5) * 5 + 5);
    return [yMin, yMax];
  })();
  const comparison = d?.comparison || [];
  const courtRates = d?.court_rates || [];
  const rateLineName = isAll ? "All units" : isSingle ? "Selected unit" : "Selected units";
  const rateChartTitle = !hasOverlaySeries && isAll
    ? "Statewide Conviction Rate"
    : hasRangeSeries && hasUnitSeries
      ? "Unit, range and Maharashtra conviction rates"
      : hasRangeSeries
        ? "Range and Maharashtra conviction rates"
        : "Unit and Maharashtra conviction rates";
  const rateSubtitleMulti = hasOverlaySeries
    ? (isQuarterly
      ? `Quarterly trend for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`
      : `Every available month for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`)
    : null;
  const trendGranControl = (
    <PillSwitch
      value={trendGran}
      onChange={setTrendGran}
      options={TREND_GRAN_OPTS}
      testId="ov-det-trend-gran"
      ariaLabel="Trend grain"
      cols={2}
    />
  );
  const rateSubtitle = rateSubtitleMulti || (isQuarterly
    ? (isAll ? "Quarterly trend across all units · shaded = Base / Latest" : "Quarterly trend for the current selection · shaded = Base / Latest")
    : (isAll ? "Every available month across all units · shaded = Base / Latest" : "Every available month for the current selection · shaded = Base / Latest"));
  const volumesSubtitle = isQuarterly
    ? "Trial and convicted counts by quarter · shaded = Base / Latest"
    : "Trial and convicted counts for every available month · shaded = Base / Latest";

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="conviction-detailed">
      {!hideFilters && (
        <FilterBar
          meta={meta}
          f={f}
          set={setF}
          onReset={onReset || (() => setF(initialFilters(meta)))}
          embedded
          unitCategories={unitCategories}
          testId="conviction-detailed-filters"
        />
      )}

      <div className="relative">
        {(loading || !d) && (
          <div className="absolute inset-0 z-10 bg-white/60 flex items-center justify-center rounded-sm min-h-[12rem]">
            <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
          </div>
        )}

        {d && (
          <>
            <p className="text-xs text-slate-500 mb-3">
              {unitSummary} · {rangeSummary} · {categorySummary} · {d.type} ·{" "}
              {meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"} · {d.base} → {d.latest}
            </p>

            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              <Kpi
                label="Trial cases"
                value={fmtInt(k.latest_trials)}
                sub={`Base period ${fmtInt(k.base_trials)}`}
                tone="latest"
                testId="ov-det-kpi-trials"
                formula={{
                  description: "Latest-period trial cases (large) vs base-period trial cases (subtitle) for the current selection.",
                  expression: "Latest Σ trial · Base Σ trial",
                  example: `Latest ${fmtInt(k.latest_trials)} · Base ${fmtInt(k.base_trials)}`,
                }}
              />
              <Kpi
                label="Convicted cases"
                value={fmtInt(k.latest_convicted)}
                sub={`Base period ${fmtInt(k.base_convicted)}`}
                tone="latest"
                testId="ov-det-kpi-convicted"
                formula={{
                  description: "Latest-period convicted cases (large) vs base-period convicted cases (subtitle) for the current selection.",
                  expression: "Latest Σ convicted · Base Σ convicted",
                  example: `Latest ${fmtInt(k.latest_convicted)} · Base ${fmtInt(k.base_convicted)}`,
                }}
              />
              <Kpi
                label={isAll ? "Statewide Conviction Rate" : isSingle ? "Unit conviction rate" : "Selection conviction rate"}
                value={`${fmt(k.latest_rate)}%`}
                sub={`Base period ${fmt(k.base_rate)}%`}
                accent
                tone="latest"
                testId="ov-det-kpi-rate"
                formula={{
                  description: "Latest-period conviction rate (large) vs base-period rate (subtitle). Rate = convicted ÷ trial × 100.",
                  expression: "Latest (Convicted ÷ Trial) × 100 · Base (Convicted ÷ Trial) × 100",
                  example: `Latest ${fmt(k.latest_rate)}% (${fmtInt(k.latest_convicted)} ÷ ${fmtInt(k.latest_trials)}) · Base ${fmt(k.base_rate)}% (${fmtInt(k.base_convicted)} ÷ ${fmtInt(k.base_trials)})`,
                }}
              />
              <Kpi
                label="Change in conviction rate"
                value={<Delta value={k.improvement} />}
                sub={isAll
                  ? "Statewide change vs base"
                  : `Gap to state ${k.gap_to_state == null ? "—" : `${k.gap_to_state >= 0 ? "+" : ""}${fmt(k.gap_to_state)} pp`}`}
                testId="ov-det-kpi-change"
                formula={{
                  description: isAll
                    ? "Statewide latest rate minus base rate. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change). Example: 50% → 46.8% is −3.20 pp."
                    : "Selection latest rate minus base rate. Subtitle is selection latest minus statewide latest. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change).",
                  expression: isAll ? "Latest − Base" : "Latest − Base · Gap = Selection − State",
                  example: `${fmt(k.latest_rate)}% − ${fmt(k.base_rate)}%`,
                }}
              />
              <Kpi
                label="Maharashtra Overall Score"
                value={k.maharashtra_overall_score == null ? "—" : fmt(k.maharashtra_overall_score)}
                sub="Avg unit overall score · statewide"
                accent
                testId="ov-det-kpi-mh-score"
                formula={{
                  description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected court type and Base→Latest window.",
                  expression: "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
                  example: k.maharashtra_overall_score == null
                    ? "No scored units"
                    : `Avg overall = ${fmt(k.maharashtra_overall_score)}`,
                }}
              />
              <Kpi
                label="Unit Improved"
                value={k.units_improved == null ? "—" : fmtInt(k.units_improved)}
                sub={
                  k.scored_unit_count == null
                    ? "Units above Maharashtra score"
                    : `${fmtInt(k.units_improved)} of ${fmtInt(k.scored_unit_count)} scored units`
                }
                testId="ov-det-kpi-units-improved"
                formula={{
                  description: "Count of units in the current selection whose overall score is strictly greater than the Maharashtra Overall Score (statewide average).",
                  expression: "Count(unit overall score > Maharashtra Overall Score)",
                  example: k.maharashtra_overall_score == null
                    ? "No statewide score"
                    : `${fmtInt(k.units_improved)} units > ${fmt(k.maharashtra_overall_score)}`,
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
                maharashtraRate={isAll ? k.latest_rate : (d.state_rate ?? null)}
                maharashtraChange={isAll ? k.improvement : null}
                compareMode={f.base !== f.latest}
                periodLabel={f.base && f.latest ? `${f.base} → ${f.latest}` : ""}
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
              />

              <Panel
                title={
                  <OverviewChartTitle
                    title={rateChartTitle}
                    explainId="rates"
                    testId="ov-det-chart-rates-info"
                  />
                }
                subtitle={rateSubtitle}
                right={trendGranControl}
                testId="ov-det-chart-rates"
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" {...trendAxis} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} domain={rateYDomain} />
                      <Tooltip content={<TipBox unit="%" />} />
                      {periodBands}
                      <Legend content={<OrderedLegend />} />
                      {hasOverlaySeries ? (
                        <>
                          <Line
                            type="monotone"
                            dataKey="state_rate"
                            name="Maharashtra"
                            stroke={EXEC.stateLine}
                            strokeWidth={2.25}
                            strokeDasharray={EXEC.stateDash}
                            dot={{ r: 3, fill: "#fff", stroke: EXEC.stateLine, strokeWidth: 2 }}
                            activeDot={{ r: 5, fill: EXEC.stateLine }}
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
                          <Line type="monotone" dataKey="rate" name={rateLineName} stroke={EXEC.line} strokeWidth={2.5} dot={{ r: 3, fill: "#fff", stroke: EXEC.line, strokeWidth: 2 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                          {!isAll && (
                            <Line
                              type="monotone"
                              dataKey="state_rate"
                              name="Maharashtra"
                              stroke={EXEC.stateLine}
                              strokeWidth={2.25}
                              strokeDasharray={EXEC.stateDash}
                              dot={{ r: 3, fill: "#fff", stroke: EXEC.stateLine, strokeWidth: 2 }}
                              activeDot={{ r: 5, fill: EXEC.stateLine }}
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
                    title={isAll ? "Statewide Case Volumes" : isSingle ? "Unit case volumes" : "Selection case volumes"}
                    explainId="volumes"
                    testId="ov-det-chart-volumes-info"
                  />
                }
                subtitle={volumesSubtitle}
                right={(
                  <PillSwitch
                    value={trendGran}
                    onChange={setTrendGran}
                    options={TREND_GRAN_OPTS}
                    testId="ov-det-volumes-trend-gran"
                    ariaLabel="Trend grain"
                    cols={2}
                  />
                )}
                testId="ov-det-chart-volumes"
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" {...trendAxis} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
                      {periodBands}
                      <Legend content={<OrderedLegend />} />
                      <Bar dataKey="trials" name="Trial cases" fill={EXEC.tertiary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="convicted" name="Convicted cases" fill={EXEC.convicted} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
              <Panel
                title={
                  <OverviewChartTitle
                    title="Unit, Range And Statewide Conviction Rates"
                    explainId="comparison"
                    testId="ov-det-chart-comparison-info"
                  />
                }
                subtitle="Base Vs Latest For The Current Selection"
                testId="ov-det-chart-comparison"
              >
                <div style={{ height: Math.max(224, Math.min(480, 36 + comparison.length * 44)) }}>
                  <ResponsiveContainer>
                    <BarChart data={comparison} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" />
                      <YAxis type="category" dataKey="label" width={130} tick={{ fill: EXEC.tick, fontSize: 10 }} />
                      <Tooltip content={<TipBox unit="%" />} />
                      <Legend content={<OrderedLegend />} />
                      <Bar dataKey="base_rate" name="Base" fill={EXEC.secondary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="latest_rate" name="Latest" fill={EXEC.primary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-slate-500 mt-2">Comparisons use the same case type and period selections.</p>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title={isAll ? "Statewide Conviction Rates by Type" : "Conviction rates by Type"}
                    explainId="courts"
                    testId="ov-det-chart-courts-info"
                  />
                }
                subtitle={isAll ? "JMFC and Session across all units" : "JMFC and Session for the current selection"}
                testId="ov-det-chart-courts"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={courtRates} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="type" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} />
                      <Tooltip content={<TipBox unit="%" />} />
                      <Legend content={<OrderedLegend />} />
                      <Bar dataKey="base_rate" name="Base" fill={EXEC.secondary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="latest_rate" name="Latest" fill={EXEC.primary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-slate-500 mt-2">
                  Latest trials{(d.court_rates || []).map((c) => ` · ${c.type} ${fmtInt(c.latest_trials)}`).join("") || " —"}
                </p>
              </Panel>
            </div>
          </>
        )}
      </div>
    </motion.section>
  );
}
