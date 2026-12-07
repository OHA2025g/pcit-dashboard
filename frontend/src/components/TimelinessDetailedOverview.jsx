import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ReferenceLine,
} from "recharts";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import FilterBar from "@/components/FilterBar";
import PillSwitch from "@/components/PillSwitch";
import PeriodShadeBands from "@/components/PeriodShadeBands";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";

const RATE_VIEW_OPTS = [
  { id: "intime", label: "In-time" },
  { id: "beyond", label: "Beyond-time" },
];

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

/** Distinct strokes for selected unit / range rate lines (Maharashtra uses its own colour). */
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

function RateCompareLegend({ payload }) {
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
  within: "#1A6B6B",
  beyond: "#9B2C2C",
  line: "#0F3D5E",
  stateLine: "#1A6B6B",
  lateLine: "#B45309",
  lateState: "#D97706",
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

export default function TimelinessDetailedOverview() {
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
  const [rateView, setRateView] = useState("intime");
  const [trendGran, setTrendGran] = useState("monthly");
  const [volumeGran, setVolumeGran] = useState("monthly");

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
    api("get", "/meta", { params: { domain: "timeliness" } })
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
    // Rate chart stays monthly/quarterly only; filter grain still drives KPIs / Base–Latest.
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
      api("get", "/timeliness/detailed", { params: filterParams }),
      api("get", "/dashboard", { params: { domain: "timeliness", ...filterParams } }),
      api("get", "/dashboard", { params: { domain: "timeliness", ...rangeListParams } }),
      api("get", "/timeliness/detailed", { params: trendParams }),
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

  if (error) return <div className="text-rose-700 text-sm" data-testid="timeliness-detailed-error">{error}</div>;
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
  const multiTrend = trendSeries.length > 0;
  const seriesKeys = trendSeries.map((s) => s.key);
  // Unit picks, multi unit, or range-only picks (backend may still report mode "all")
  const showSelectionLines = !isAll || multiTrend;
  const selectionLineName = isSingle
    ? (d?.units_selected?.[0] || "Selected unit")
    : multiTrend
      ? null
      : (showSelectionLines ? "Selection" : null);
  const monthlyTrend = (monthlyTrendRows.length ? monthlyTrendRows : (d?.unit_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  const isQuarterly = trendGran === "quarterly";
  const grainTrend = isQuarterly
    ? aggregateTrendByQuarter(monthlyTrend, seriesKeys)
    : monthlyTrend;
  const trend = grainTrend.map((p) => ({
    ...p,
    label: shortPeriod(p.period || p.label),
    // Always use statewide aggregates for the Maharashtra benchmark line
    mh_rate: showSelectionLines ? (p.state_rate ?? p.rate) : p.rate,
    mh_beyond_rate: showSelectionLines ? (p.state_beyond_rate ?? p.beyond_rate) : p.beyond_rate,
  }));
  // Volumes chart uses monthly source so Month/Quarter can aggregate independently of the filter grain.
  const volumeMonthly = (monthlyTrendRows.length ? monthlyTrendRows : (d?.unit_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  const isVolumeQuarterly = volumeGran === "quarterly";
  const volumeGrainRows = isVolumeQuarterly
    ? aggregateTrendByQuarter(volumeMonthly, [])
    : volumeMonthly;
  const volumeTrend = volumeGrainRows.map((p) => ({
    ...p,
    label: shortPeriod(p.period || p.label),
  }));
  const volumeAxisPeriods = volumeTrend.map((p) => p.period || p.label);
  const volumeBaseShade = shadeBounds(volumeAxisPeriods, f.base || d?.base, { shorten: true });
  const volumeLatestShade = shadeBounds(volumeAxisPeriods, f.latest || d?.latest, { shorten: true });
  const volumePeriodBands = (
    <PeriodShadeBands baseShade={volumeBaseShade} latestShade={volumeLatestShade} />
  );
  const volumeGranControl = (
    <PillSwitch
      value={volumeGran}
      onChange={setVolumeGran}
      options={TREND_GRAN_OPTS}
      testId="tim-det-volume-gran"
      ariaLabel="Volume grain"
      cols={2}
    />
  );
  const showBeyondRates = rateView === "beyond";
  const mhRateKey = showBeyondRates ? "mh_beyond_rate" : "mh_rate";
  // When comparing to a selection, Maharashtra is always the dotted orange benchmark
  const mhRateStroke = showSelectionLines ? MH_TREND.stroke : (showBeyondRates ? EXEC.lateLine : EXEC.line);
  const mhDasharray = showSelectionLines ? MH_TREND.dash : undefined;
  const selectionRateKey = showBeyondRates ? "beyond_rate" : "rate";
  const seriesRateKey = (key) => (showBeyondRates ? `${key}_beyond` : key);
  const trendRates = trend.flatMap((p) => {
    const vals = [p[mhRateKey]];
    if (showSelectionLines && multiTrend) {
      for (const s of trendSeries) vals.push(p[seriesRateKey(s.key)]);
    } else if (showSelectionLines) {
      vals.push(p[selectionRateKey]);
    }
    return vals;
  }).filter((v) => v != null && !Number.isNaN(v));
  const rateYDomain = (() => {
    if (!trendRates.length) return [0, 100];
    const lo = Math.min(...trendRates);
    const hi = Math.max(...trendRates);
    const yMin = lo >= 20 ? 20 : Math.max(0, Math.floor(lo / 5) * 5 - 5);
    const yMax = Math.max(yMin + 10, Math.ceil(hi / 5) * 5 + 5, 100);
    return [yMin, Math.min(100, yMax)];
  })();
  const comparison = d?.comparison || [];
  const topScores = d?.top_scores || [];
  const topScoresScope = d?.top_scores_scope || "";
  const mhOverallTick = k.maharashtra_overall_score == null
    ? null
    : Math.max(0, Math.min(100, Number(k.maharashtra_overall_score)));
  const topScoresSubtitle = (() => {
    const scope = String(topScoresScope || "").trim();
    if (!scope || scope === "statewide") {
      return "Top 5 units statewide · orange line = Maharashtra";
    }
    if (scope === "selected units") {
      return "Selected units · orange line = Maharashtra";
    }
    return `Top units in ${scope} · orange line = Maharashtra`;
  })();
  const selectionKind = multiTrend && trendSeries[0]?.kind === "range" ? "Range" : "Unit";
  const rateChartTitle = showBeyondRates
    ? (showSelectionLines ? `${selectionKind} and Maharashtra beyond-time rates` : "Maharashtra beyond-time rates")
    : (showSelectionLines ? `${selectionKind} and Maharashtra in-time rates` : "Maharashtra in-time rates");
  const grainLabel = isQuarterly ? "quarterly" : "monthly";
  const rateChartSubtitle = showBeyondRates
    ? (showSelectionLines
      ? `Selected unit/range vs statewide beyond-time ÷ registered · ${grainLabel} · shaded = Base / Latest`
      : `Statewide beyond-time ÷ registered · ${grainLabel} · shaded = Base / Latest`)
    : (showSelectionLines
      ? `Selected unit/range vs statewide within-time ÷ registered · ${grainLabel} · shaded = Base / Latest`
      : `Statewide within-time ÷ registered · ${grainLabel} · shaded = Base / Latest`);
  const axisPeriods = trend.map((p) => p.period || p.label);
  const baseShade = shadeBounds(axisPeriods, f.base || d?.base, { shorten: true });
  const latestShade = shadeBounds(axisPeriods, f.latest || d?.latest, { shorten: true });
  const periodBands = <PeriodShadeBands baseShade={baseShade} latestShade={latestShade} />;
  const rateChartControls = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <PillSwitch
        value={rateView}
        onChange={setRateView}
        options={RATE_VIEW_OPTS}
        testId="tim-det-rate-view"
        ariaLabel="Rate series"
        cols={2}
      />
      <PillSwitch
        value={trendGran}
        onChange={setTrendGran}
        options={TREND_GRAN_OPTS}
        testId="tim-det-trend-gran"
        ariaLabel="Trend grain"
        cols={2}
      />
    </div>
  );

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="timeliness-detailed">
      <FilterBar
        meta={meta}
        f={f}
        set={setF}
        onReset={() => setF(initialFilters(meta))}
        embedded
        unitCategories={unitCategories}
        testId="timeliness-detailed-filters"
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
              {unitSummary} · {rangeSummary} · {categorySummary} · {d.type}
              {" · "}
              {meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"} · {d.base} → {d.latest}
            </p>

            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              <Kpi
                label="Registered cases"
                value={fmtInt(k.latest_registered)}
                sub={`Base period ${fmtInt(k.base_registered)}`}
                tone="latest"
                testId="tim-det-kpi-registered"
                formula={{
                  description: "Latest-period registered cases (large) vs base-period registered cases (subtitle) for the current selection.",
                  expression: "Latest Σ registered · Base Σ registered",
                  example: `Latest ${fmtInt(k.latest_registered)} · Base ${fmtInt(k.base_registered)}`,
                }}
              />
              <Kpi
                label="Charge-sheeted within time"
                value={fmtInt(k.latest_within)}
                sub={`Base period ${fmtInt(k.base_within)}`}
                tone="latest"
                testId="tim-det-kpi-within"
                formula={{
                  description: "Latest-period within-time chargesheets (large) vs base-period within-time counts (subtitle) for the current selection.",
                  expression: "Latest Σ within · Base Σ within",
                  example: `Latest ${fmtInt(k.latest_within)} · Base ${fmtInt(k.base_within)}`,
                }}
              />
              <Kpi
                label={isAll ? "Statewide in-time rate" : isSingle ? "Unit in-time rate" : "Selection in-time rate"}
                value={`${fmt(k.latest_rate)}%`}
                sub={`Base period ${fmt(k.base_rate)}%`}
                accent
                tone="latest"
                testId="tim-det-kpi-rate"
                formula={{
                  description: "Latest-period in-time rate (large) vs base-period rate (subtitle). Rate = within ÷ registered × 100.",
                  expression: "Latest (Within ÷ Registered) × 100 · Base (Within ÷ Registered) × 100",
                  example: `Latest ${fmt(k.latest_rate)}% (${fmtInt(k.latest_within)} ÷ ${fmtInt(k.latest_registered)}) · Base ${fmt(k.base_rate)}% (${fmtInt(k.base_within)} ÷ ${fmtInt(k.base_registered)})`,
                }}
              />
              <Kpi
                label="Change in in-time rate"
                value={<Delta value={k.improvement} />}
                sub={isAll
                  ? "Statewide change vs base"
                  : `Gap to state ${k.gap_to_state == null ? "—" : `${k.gap_to_state >= 0 ? "+" : ""}${fmt(k.gap_to_state)} pp`}`}
                testId="tim-det-kpi-change"
                formula={{
                  description: isAll
                    ? "Statewide latest in-time rate minus base rate. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change)."
                    : "Selection latest rate minus base rate. Subtitle is selection latest minus statewide latest.",
                  expression: isAll ? "Latest − Base" : "Latest − Base · Gap = Selection − State",
                  example: `${fmt(k.latest_rate)}% − ${fmt(k.base_rate)}%`,
                }}
              />
              <Kpi
                label="Maharashtra Overall Score"
                value={k.maharashtra_overall_score == null ? "—" : fmt(k.maharashtra_overall_score)}
                sub="Avg unit overall score · statewide"
                accent
                testId="tim-det-kpi-mh-score"
                formula={{
                  description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected deadline and Base→Latest window.",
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
                testId="tim-det-kpi-units-improved"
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
                rateMetricLabel="In-time rate"
                rateAxisLabel="In-time rate (%)"
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
              <Panel
                className="lg:col-span-2"
                title={
                  <OverviewChartTitle
                    title={rateChartTitle}
                    explainId={showBeyondRates ? "beyond" : "rates"}
                    testId="tim-det-chart-rates-info"
                  />
                }
                subtitle={rateChartSubtitle}
                right={rateChartControls}
                testId="tim-det-chart-rates"
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart key={`${rateView}-${trendGran}`} data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: EXEC.tick, fontSize: 10 }}
                        interval={0}
                        angle={isQuarterly ? -25 : -45}
                        textAnchor="end"
                        height={isQuarterly ? 48 : 58}
                        minTickGap={0}
                      />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} domain={rateYDomain} />
                      <Tooltip content={<TipBox unit="%" />} />
                      {periodBands}
                      <Legend content={showSelectionLines ? <RateCompareLegend /> : <OrderedLegend />} />
                      {showSelectionLines && multiTrend && trendSeries.map((series, idx) => {
                        const color = TREND_SERIES_COLORS[idx % TREND_SERIES_COLORS.length];
                        return (
                          <Line
                            key={`${rateView}-${series.key}`}
                            type="monotone"
                            dataKey={seriesRateKey(series.key)}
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
                      {showSelectionLines && !multiTrend && (
                        <Line
                          type="monotone"
                          dataKey={selectionRateKey}
                          name={selectionLineName || "Selection"}
                          stroke={EXEC.line}
                          strokeWidth={2.5}
                          dot={{ r: 3.5, fill: "#fff", stroke: EXEC.line, strokeWidth: 2 }}
                          connectNulls
                          isAnimationActive
                          animationDuration={CHART.animationDuration}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey={mhRateKey}
                        name="Maharashtra"
                        stroke={mhRateStroke}
                        strokeWidth={2.75}
                        strokeDasharray={mhDasharray}
                        dot={{ r: showSelectionLines ? 3 : 4, fill: "#fff", stroke: mhRateStroke, strokeWidth: 2 }}
                        connectNulls
                        isAnimationActive
                        animationDuration={CHART.animationDuration}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                className="lg:col-span-2"
                bodyClassName="p-2 sm:p-3"
                title={
                  <OverviewChartTitle
                    title={isAll ? "Statewide registered cases and chargesheets" : "Unit registered cases and chargesheets"}
                    explainId="volumes"
                    testId="tim-det-chart-volumes-info"
                  />
                }
                subtitle={`Registered, within-time, and beyond-time counts · ${isVolumeQuarterly ? "quarterly" : "monthly"} · shaded = Base / Latest`}
                right={volumeGranControl}
                testId="tim-det-chart-volumes"
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      key={volumeGran}
                      data={volumeTrend}
                      margin={{ top: 18, right: 4, left: 0, bottom: isVolumeQuarterly ? 8 : 0 }}
                      barCategoryGap={isVolumeQuarterly ? "18%" : "8%"}
                      barGap={2}
                    >
                      {volumePeriodBands}
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: EXEC.tick, fontSize: 11 }}
                        padding={{ left: 0, right: 0 }}
                        interval={isVolumeQuarterly ? 0 : "preserveStartEnd"}
                        angle={isVolumeQuarterly ? 0 : -35}
                        textAnchor={isVolumeQuarterly ? "middle" : "end"}
                        height={isVolumeQuarterly ? 28 : 48}
                      />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={44} />
                      <Tooltip content={<TipBox />} />
                      <Legend />
                      <Bar dataKey="registered" name="Registered" fill={EXEC.tertiary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="within" name="Within time" fill={EXEC.within} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="beyond" name="Beyond time" fill={EXEC.beyond} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title={
                      multiTrend && trendSeries[0]?.kind === "range"
                        ? "Range And Statewide Chargesheets Within Time"
                        : "Unit And Statewide Chargesheets Within Time"
                    }
                    explainId="comparison"
                    testId="tim-det-chart-comparison-info"
                  />
                }
                subtitle="Base vs Latest within-time counts · one bar group per selected unit/range"
                testId="tim-det-chart-comparison"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={comparison} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} allowDecimals={false} />
                      <YAxis type="category" dataKey="label" width={130} tick={{ fill: EXEC.tick, fontSize: 10 }} />
                      <Tooltip content={<TipBox />} />
                      <Legend content={<OrderedLegend />} />
                      <Bar dataKey="base_within" name="Base" fill={EXEC.secondary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="latest_within" name="Latest" fill={EXEC.primary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title="Highest Overall Scores In The Selected Range"
                    explainId="topscores"
                    testId="tim-det-chart-topscores-info"
                  />
                }
                subtitle={topScoresSubtitle}
                testId="tim-det-chart-topscores"
              >
                <div style={{ height: Math.max(224, Math.min(320, 28 + topScores.length * 40)) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topScores} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} domain={[0, 100]} />
                      <YAxis type="category" dataKey="label" width={140} tick={{ fill: EXEC.tick, fontSize: 10 }} />
                      <Tooltip content={<TipBox />} />
                      <Bar
                        dataKey="overall_score"
                        name="Overall score"
                        fill={EXEC.primary}
                        radius={[0, 2, 2, 0]}
                        isAnimationActive
                        animationDuration={CHART.animationDuration}
                      />
                      {mhOverallTick != null && (
                        <ReferenceLine
                          x={mhOverallTick}
                          stroke="#EA580C"
                          strokeWidth={2}
                          ifOverflow="visible"
                          label={{
                            value: "MH",
                            position: "top",
                            fill: "#EA580C",
                            fontSize: 10,
                            fontWeight: 700,
                          }}
                        />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="pt-1 text-[11px] text-slate-500">
                  Maharashtra score{" "}
                  <span className="font-bold text-slate-800">
                    {mhOverallTick == null ? "—" : fmt(mhOverallTick, 1)}
                  </span>
                </p>
              </Panel>
            </div>
          </>
        )}
      </div>
    </motion.section>
  );
}
