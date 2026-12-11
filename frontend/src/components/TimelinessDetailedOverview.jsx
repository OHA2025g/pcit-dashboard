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
import ChartsPanel from "@/components/ChartsPanel";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, toProperCase } from "@/lib/format";
import { CHART, TipBox, OrderedLegend, legendItemsInSeriesOrder } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { includedRows, unitsAboveOverallScore } from "@/lib/kpiUnits";

const TREND_VIEW_OPTS = [
  { id: "intime", label: "Within-Time" },
  { id: "beyond", label: "Beyond-Time" },
  { id: "volumes", label: "Volumes" },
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
  const items = legendItemsInSeriesOrder(payload || []);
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
  const displayTitle = toProperCase(title);
  const explain = resolveOverviewChartExplain(explainId, displayTitle);
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{displayTitle}</span>
      <ChartExplainButton explain={explain} testId={testId} />
    </span>
  );
}

const EXEC = {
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

function selectedFilterValues(raw) {
  const list = Array.isArray(raw)
    ? raw
    : (raw && raw !== "All" ? [raw] : []);
  return list
    .map((v) => String(v ?? "").trim())
    .filter((v) => v && v !== "All");
}

function hasUnitOrRangeSelection(f) {
  return selectedFilterValues(f?.unit).length > 0 || selectedFilterValues(f?.range).length > 0;
}

/** Rank of `unit` among peers in the same range (by statewide rank). */
function rankWithinRange(rows, row) {
  if (!row?.range || row.rank == null) return null;
  const peers = rows
    .filter((r) => r.range === row.range && r.rank != null)
    .sort((a, b) => a.rank - b.rank);
  const idx = peers.findIndex((r) => r.unit === row.unit);
  return idx >= 0 ? idx + 1 : null;
}

/** Places gained/lost in Within-Time rate rank (base → latest). Positive = improved. */
function rateRankMovement(rows, unit) {
  const byLatest = rows
    .filter((r) => r.latest_rate != null)
    .slice()
    .sort((a, b) => b.latest_rate - a.latest_rate || String(a.unit).localeCompare(String(b.unit)));
  const byBase = rows
    .filter((r) => r.base_rate != null)
    .slice()
    .sort((a, b) => b.base_rate - a.base_rate || String(a.unit).localeCompare(String(b.unit)));
  const latestIdx = byLatest.findIndex((r) => r.unit === unit);
  const baseIdx = byBase.findIndex((r) => r.unit === unit);
  if (latestIdx < 0 || baseIdx < 0) return null;
  return (baseIdx + 1) - (latestIdx + 1);
}

function RankMoveMark({ value }) {
  if (value == null) return null;
  if (value > 0) return <span className="text-emerald-700 font-semibold">▲{value}</span>;
  if (value < 0) return <span className="text-rose-700 font-semibold">▼{-value}</span>;
  return <span className="text-slate-500 font-semibold">=</span>;
}

/** Highest / lowest Within-Time rate units for Selected period KPI cards. */
function bestLowestByRate(rows) {
  const scored = (rows || []).filter((r) => r?.latest_rate != null && !Number.isNaN(Number(r.latest_rate)));
  if (!scored.length) return { best: null, lowest: null };
  const sorted = [...scored].sort(
    (a, b) => Number(b.latest_rate) - Number(a.latest_rate)
      || String(a.unit || "").localeCompare(String(b.unit || "")),
  );
  return { best: sorted[0], lowest: sorted[sorted.length - 1] };
}

function unitRateSub(row) {
  if (!row) return undefined;
  const rate = row.latest_rate == null ? "—" : `${fmt(row.latest_rate)}%`;
  const range = row.range || "";
  return range ? `${rate} · ${range}` : rate;
}

function UnitNameValue({ name }) {
  return (
    <span className="block w-full text-base sm:text-lg leading-snug break-words whitespace-normal line-clamp-2" title={name || undefined}>
      {name || "—"}
    </span>
  );
}

const KpiRowLabel = ({ children }) => (
  <div className="flex items-center gap-2 mb-2">
    <span className="text-[11px] uppercase tracking-[0.16em] font-bold text-slate-500">{children}</span>
    <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent" />
  </div>
);

/** Equal-height KPI row; 6 cols for Base vs Latest, 7 for Selected period (Best + Lowest). */
const KPI_GRID_6 = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 items-stretch [&>*]:min-w-0 [&>*]:h-full";
const KPI_GRID_7 = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7 gap-3 items-stretch [&>*]:min-w-0 [&>*]:h-full";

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
  const [trendView, setTrendView] = useState("intime");
  const [trendGran, setTrendGran] = useState("monthly");

  const onToggleRange = useCallback((rangeName) => {
    setF((prev) => toggleRangeFilter(prev, rangeName, meta));
  }, [meta]);

  const onToggleUnit = useCallback((unitName) => {
    setF((prev) => toggleUnitFilter(prev, unitName, meta));
  }, [meta]);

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
  const showBaseCompare = f?.comparison !== "selected";
  const showSelection = hasUnitOrRangeSelection(f);
  const unitSummary = summarizeList(d?.units_selected || [], "All units");
  const rangeSummary = summarizeList(d?.ranges_selected || [], "All ranges");
  const categorySummary = d?.category && d.category !== "All" ? d.category : "All categories";
  const k = d?.kpis || {};
  const sk = d?.state_kpis || (isAll || !showSelection ? k : null) || {};
  const stateBestLowest = bestLowestByRate(dashRows);
  const selectionBestLowest = bestLowestByRate(includedRows(dashRows));
  const stateImprovedList = Array.isArray(sk.units_improved_names) && sk.units_improved_names.length
    ? sk.units_improved_names
    : unitsAboveOverallScore(dashRows, sk.maharashtra_overall_score ?? k.maharashtra_overall_score);
  const unitsImprovedList = Array.isArray(k.units_improved_names) && k.units_improved_names.length
    ? k.units_improved_names
    : unitsAboveOverallScore(dashRows, k.maharashtra_overall_score);
  const selectedUnits = selectedFilterValues(f?.unit);
  const selectedUnitCount = selectedUnits.length;
  const poolSize = dashRows.filter((r) => r?.rank != null).length
    || sk.scored_unit_count
    || 0;
  const scoredSelectedRows = includedRows(dashRows).filter((r) => r?.rank != null);
  const rankSignalRow = selectedUnitCount === 1
    ? (
      dashRows.find((r) => r.unit === selectedUnits[0] && r.rank != null)
      || dashRows.find((r) => r.unit === selectedUnits[0])
      || null
    )
    : null;
  const singleUnitRank = rankSignalRow?.rank ?? k.rank ?? null;
  const signalUnitRrank = rankSignalRow ? rankWithinRange(dashRows, rankSignalRow) : null;
  const signalUnitRateMove = rankSignalRow ? rateRankMovement(dashRows, rankSignalRow.unit) : null;
  const signalBestRank = selectedUnitCount > 1 && scoredSelectedRows.length
    ? Math.min(...scoredSelectedRows.map((r) => r.rank))
    : null;
  const signalWorstRank = selectedUnitCount > 1 && scoredSelectedRows.length
    ? Math.max(...scoredSelectedRows.map((r) => r.rank))
    : null;
  const selectionHeader = (() => {
    const units = selectedFilterValues(f?.unit);
    const ranges = selectedFilterValues(f?.range);
    const count = k.scored_unit_count ?? units.length;
    let names;
    if (units.length) {
      names = units.length <= 3 ? units.join(", ") : `${units.slice(0, 2).join(", ")} +${units.length - 2}`;
    } else if (ranges.length) {
      names = ranges.length <= 2 ? ranges.join(", ") : `${ranges[0]} +${ranges.length - 1}`;
    } else {
      names = unitSummary;
    }
    return `Selection · ${fmtInt(count)} · ${names}`;
  })();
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
  // Volumes use the same monthly source + Month/Quarter grain as the rate trend.
  const volumeMonthly = (monthlyTrendRows.length ? monthlyTrendRows : (d?.unit_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  const volumeGrainRows = isQuarterly
    ? aggregateTrendByQuarter(volumeMonthly, [])
    : volumeMonthly;
  const volumeTrend = volumeGrainRows.map((p) => ({
    ...p,
    label: shortPeriod(p.period || p.label),
  }));
  const showVolumes = trendView === "volumes";
  const showBeyondRates = trendView === "beyond";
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
  const hasRangeSeries = trendSeries.some((s) => s.kind === "range");
  const hasUnitSeries = trendSeries.some((s) => s.kind === "unit");
  const selectionKind = hasRangeSeries && hasUnitSeries
    ? "Unit, Range"
    : hasRangeSeries
      ? "Range"
      : "Unit";
  const grainLabel = isQuarterly ? "quarterly" : "monthly";
  const clubbedChartTitle = showVolumes
    ? (isAll ? "Statewide Registered Cases And Chargesheets" : "Unit Registered Cases And Chargesheets")
    : showBeyondRates
      ? (showSelectionLines
        ? `${selectionKind} And Beyond-time filing trend (lower is better)`
        : "Beyond-time filing trend (lower is better)")
      : (showSelectionLines
        ? `${selectionKind} And Within-Time Filing Trend`
        : "Within-Time Filing Trend");
  const clubbedChartSubtitle = showVolumes
    ? `Registered, Within-Time, and beyond-time counts · ${grainLabel} · shaded = Base / Latest`
    : showBeyondRates
      ? (showSelectionLines
        ? `Selected unit/range vs statewide beyond-time ÷ registered · ${grainLabel} · shaded = Base / Latest`
        : `Statewide beyond-time ÷ registered · ${grainLabel} · shaded = Base / Latest`)
      : (showSelectionLines
        ? `Selected unit/range vs statewide Within-Time ÷ registered · ${grainLabel} · shaded = Base / Latest`
        : `Statewide Within-Time ÷ registered · ${grainLabel} · shaded = Base / Latest`);
  const clubbedExplainId = showVolumes ? "volumes" : (showBeyondRates ? "beyond" : "rates");
  const axisPeriods = (showVolumes ? volumeTrend : trend).map((p) => p.period || p.label);
  const baseShade = shadeBounds(axisPeriods, f.base || d?.base, { shorten: true });
  const latestShade = shadeBounds(axisPeriods, f.latest || d?.latest, { shorten: true });
  const periodBands = <PeriodShadeBands baseShade={baseShade} latestShade={latestShade} />;
  const clubbedChartControls = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <PillSwitch
        value={trendView}
        onChange={setTrendView}
        options={TREND_VIEW_OPTS}
        testId="tim-det-trend-view"
        ariaLabel="Trend view"
        cols={3}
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
              {meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"} ·{" "}
              {showBaseCompare ? `${d.base} → ${d.latest}` : (d.latest || d.base)}
            </p>

            <div className="space-y-4">
              <div>
                {showSelection && <KpiRowLabel>Statewide</KpiRowLabel>}
                <motion.div variants={staggerFast} initial="hidden" animate="show" className={showBaseCompare ? KPI_GRID_6 : KPI_GRID_7}>
                  <Kpi
                    label="Registered cases"
                    value={fmtInt(sk.latest_registered)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_registered)}` : undefined}
                    tone="latest"
                    testId="tim-det-kpi-state-registered"
                    formula={{
                      description: "Statewide latest-period registered cases (large) vs base-period registered cases (subtitle).",
                      expression: "Latest Σ registered · Base Σ registered",
                      example: `Latest ${fmtInt(sk.latest_registered)} · Base ${fmtInt(sk.base_registered)}`,
                    }}
                  />
                  <Kpi
                    label="Charge-sheeted Within-Time"
                    value={fmtInt(sk.latest_within)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_within)}` : undefined}
                    tone="latest"
                    testId="tim-det-kpi-state-within"
                    formula={{
                      description: "Statewide latest-period Within-Time chargesheets (large) vs base-period Within-Time counts (subtitle).",
                      expression: "Latest Σ within · Base Σ within",
                      example: `Latest ${fmtInt(sk.latest_within)} · Base ${fmtInt(sk.base_within)}`,
                    }}
                  />
                  <Kpi
                    label="Statewide Within-Time rate"
                    value={`${fmt(sk.latest_rate)}%`}
                    sub={showBaseCompare ? `Base period ${fmt(sk.base_rate)}%` : undefined}
                    accent
                    tone="latest"
                    testId="tim-det-kpi-state-rate"
                    formula={{
                      description: "Statewide latest-period Within-Time rate (large) vs base-period rate (subtitle). Rate = within ÷ registered × 100.",
                      expression: "Latest (Within ÷ Registered) × 100 · Base (Within ÷ Registered) × 100",
                      example: `Latest ${fmt(sk.latest_rate)}% (${fmtInt(sk.latest_within)} ÷ ${fmtInt(sk.latest_registered)}) · Base ${fmt(sk.base_rate)}% (${fmtInt(sk.base_within)} ÷ ${fmtInt(sk.base_registered)})`,
                    }}
                  />
                  {showBaseCompare ? (
                  <Kpi
                    label="Change in Within-Time rate"
                    value={<Delta value={sk.improvement} />}
                    sub="Statewide change vs base"
                    testId="tim-det-kpi-state-change"
                    formula={{
                      description: "Statewide latest Within-Time rate minus base rate. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change).",
                      expression: "Latest − Base",
                      example: `${fmt(sk.latest_rate)}% − ${fmt(sk.base_rate)}%`,
                    }}
                  />
                  ) : (
                  <>
                    <Kpi
                      label="Best Unit"
                      value={<UnitNameValue name={stateBestLowest.best?.unit} />}
                      sub={unitRateSub(stateBestLowest.best)}
                      testId="tim-det-kpi-state-best-unit"
                      formula={{
                        description: "Unit with the highest Within-Time rate in the selected period (statewide).",
                        expression: "argmax(unit Within-Time rate)",
                        example: stateBestLowest.best
                          ? `${stateBestLowest.best.unit} · ${fmt(stateBestLowest.best.latest_rate)}%`
                          : "No units with rate",
                      }}
                    />
                    <Kpi
                      label="Lowest Unit"
                      value={<UnitNameValue name={stateBestLowest.lowest?.unit} />}
                      sub={unitRateSub(stateBestLowest.lowest)}
                      testId="tim-det-kpi-state-lowest-unit"
                      formula={{
                        description: "Unit with the lowest Within-Time rate in the selected period (statewide).",
                        expression: "argmin(unit Within-Time rate)",
                        example: stateBestLowest.lowest
                          ? `${stateBestLowest.lowest.unit} · ${fmt(stateBestLowest.lowest.latest_rate)}%`
                          : "No units with rate",
                      }}
                    />
                  </>
                  )}
                  <Kpi
                    label="Maharashtra Overall Score"
                    value={sk.maharashtra_overall_score == null ? "—" : fmt(sk.maharashtra_overall_score)}
                    sub="Avg unit overall score · statewide"
                    accent
                    testId="tim-det-kpi-state-mh-score"
                    formula={{
                      description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected deadline and Base→Latest window.",
                      expression: "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
                      example: sk.maharashtra_overall_score == null
                        ? "No scored units"
                        : `Avg overall = ${fmt(sk.maharashtra_overall_score)}`,
                    }}
                  />
                  <Kpi
                    label="Unit Improved"
                    value={sk.units_improved == null ? "—" : fmtInt(sk.units_improved)}
                    sub={
                      sk.scored_unit_count == null
                        ? "Units above Maharashtra score"
                        : `${fmtInt(sk.units_improved)} of ${fmtInt(sk.scored_unit_count)} scored units`
                    }
                    testId="tim-det-kpi-state-units-improved"
                    hoverUnits={stateImprovedList}
                    hoverTitle="Unit Improved · Statewide"
                    formula={{
                      description: "Count of statewide units whose overall score is strictly greater than the Maharashtra Overall Score.",
                      expression: "Count(unit overall score > Maharashtra Overall Score)",
                      example: sk.maharashtra_overall_score == null
                        ? "No statewide score"
                        : `${fmtInt(sk.units_improved)} units > ${fmt(sk.maharashtra_overall_score)}`,
                    }}
                  />
                </motion.div>
              </div>

              {showSelection && (
                <div>
                  <KpiRowLabel>{selectionHeader}</KpiRowLabel>
                  <motion.div variants={staggerFast} initial="hidden" animate="show" className={showBaseCompare ? KPI_GRID_6 : KPI_GRID_7}>
                    <Kpi
                      label="Registered cases"
                      value={fmtInt(k.latest_registered)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_registered)}` : undefined}
                      tone="latest"
                      testId="tim-det-kpi-sel-registered"
                      formula={{
                        description: "Latest-period registered cases (large) vs base-period registered cases (subtitle) for the current unit/range selection.",
                        expression: "Latest Σ registered · Base Σ registered",
                        example: `Latest ${fmtInt(k.latest_registered)} · Base ${fmtInt(k.base_registered)}`,
                      }}
                    />
                    <Kpi
                      label="Charge-sheeted Within-Time"
                      value={fmtInt(k.latest_within)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_within)}` : undefined}
                      tone="latest"
                      testId="tim-det-kpi-sel-within"
                      formula={{
                        description: "Latest-period Within-Time chargesheets (large) vs base-period Within-Time counts (subtitle) for the current unit/range selection.",
                        expression: "Latest Σ within · Base Σ within",
                        example: `Latest ${fmtInt(k.latest_within)} · Base ${fmtInt(k.base_within)}`,
                      }}
                    />
                    <Kpi
                      label={isSingle ? "Unit Within-Time rate" : "Selection Within-Time rate"}
                      value={`${fmt(k.latest_rate)}%`}
                      sub={showBaseCompare ? `Base period ${fmt(k.base_rate)}%` : undefined}
                      accent
                      tone="latest"
                      testId="tim-det-kpi-sel-rate"
                      formula={{
                        description: "Selection latest-period Within-Time rate (large) vs base-period rate (subtitle). Rate = within ÷ registered × 100.",
                        expression: "Latest (Within ÷ Registered) × 100 · Base (Within ÷ Registered) × 100",
                        example: `Latest ${fmt(k.latest_rate)}% (${fmtInt(k.latest_within)} ÷ ${fmtInt(k.latest_registered)}) · Base ${fmt(k.base_rate)}% (${fmtInt(k.base_within)} ÷ ${fmtInt(k.base_registered)})`,
                      }}
                    />
                    {showBaseCompare ? (
                    <Kpi
                      label="Change in Within-Time rate"
                      value={<Delta value={k.improvement} />}
                      sub={`Gap to state ${k.gap_to_state == null ? "—" : `${k.gap_to_state >= 0 ? "+" : ""}${fmt(k.gap_to_state)} pp`}`}
                      testId="tim-det-kpi-sel-change"
                      formula={{
                        description: "Selection latest rate minus base rate. Subtitle is selection latest minus statewide latest.",
                        expression: "Latest − Base · Gap = Selection − State",
                        example: `${fmt(k.latest_rate)}% − ${fmt(k.base_rate)}%`,
                      }}
                    />
                    ) : selectedUnitCount !== 1 ? (
                    <>
                      <Kpi
                        label="Best Unit"
                        value={<UnitNameValue name={selectionBestLowest.best?.unit} />}
                        sub={unitRateSub(selectionBestLowest.best)}
                        testId="tim-det-kpi-sel-best-unit"
                        formula={{
                          description: "Unit with the highest Within-Time rate in the selected period within the current selection.",
                          expression: "argmax(unit Within-Time rate in selection)",
                          example: selectionBestLowest.best
                            ? `${selectionBestLowest.best.unit} · ${fmt(selectionBestLowest.best.latest_rate)}%`
                            : "No units with rate",
                        }}
                      />
                      <Kpi
                        label="Lowest Unit"
                        value={<UnitNameValue name={selectionBestLowest.lowest?.unit} />}
                        sub={unitRateSub(selectionBestLowest.lowest)}
                        testId="tim-det-kpi-sel-lowest-unit"
                        formula={{
                          description: "Unit with the lowest Within-Time rate in the selected period within the current selection.",
                          expression: "argmin(unit Within-Time rate in selection)",
                          example: selectionBestLowest.lowest
                            ? `${selectionBestLowest.lowest.unit} · ${fmt(selectionBestLowest.lowest.latest_rate)}%`
                            : "No units with rate",
                        }}
                      />
                    </>
                    ) : null}
                    <Kpi
                      label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                      value={k.selection_overall_score == null ? "—" : fmt(k.selection_overall_score)}
                      sub={isSingle ? "Unit overall score" : "Avg unit overall score · selection"}
                      accent
                      testId="tim-det-kpi-sel-score"
                      formula={{
                        description: isSingle
                          ? "Overall score for the selected unit."
                          : "Mean of unit overall scores across scored units in the current selection.",
                        expression: isSingle
                          ? "Unit overall score"
                          : "Avg(unit overall score in selection)",
                        example: k.selection_overall_score == null
                          ? "No scored units in selection"
                          : `Overall = ${fmt(k.selection_overall_score)}`,
                      }}
                    />
                    {selectedUnitCount === 1 && singleUnitRank != null ? (
                      <Kpi
                        label="Rank"
                        value={(
                          <span>
                            #{singleUnitRank}
                            <span className="text-sm font-medium text-slate-400 ml-1.5">/ {fmtInt(poolSize)}</span>
                          </span>
                        )}
                        sub={(
                          <span>
                            {signalUnitRrank != null
                              ? `#${signalUnitRrank} in ${rankSignalRow?.range || "range"}`
                              : (rankSignalRow?.range || "—")}
                            {signalUnitRateMove != null && (
                              <>
                                {" · rate rank "}
                                <RankMoveMark value={signalUnitRateMove} />
                              </>
                            )}
                          </span>
                        )}
                        testId="tim-det-kpi-sel-rank"
                        formula={{
                          description: "Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in Within-Time rate rank vs the base period.",
                          expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
                          example: `#${singleUnitRank} of ${fmtInt(poolSize)}${signalUnitRrank != null ? ` · #${signalUnitRrank} in ${rankSignalRow?.range}` : ""}${signalUnitRateMove == null ? "" : ` · rate rank ${signalUnitRateMove > 0 ? `▲${signalUnitRateMove}` : signalUnitRateMove < 0 ? `▼${-signalUnitRateMove}` : "="}`}`,
                        }}
                      />
                    ) : selectedUnitCount > 1 && signalBestRank != null && signalWorstRank != null ? (
                      <Kpi
                        label="Best / worst rank"
                        value={`#${signalBestRank} — #${signalWorstRank}`}
                        sub="Statewide positions in selection"
                        testId="tim-det-kpi-sel-best-worst-rank"
                        formula={{
                          description: "Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection.",
                          expression: "min(rank), max(rank) over selected scored units",
                          example: `#${signalBestRank} — #${signalWorstRank} · ${fmtInt(scoredSelectedRows.length)} scored units`,
                        }}
                      />
                    ) : (
                      <Kpi
                        label="Unit Improved"
                        value={k.units_improved == null ? "—" : fmtInt(k.units_improved)}
                        sub={
                          k.scored_unit_count == null
                            ? "Units above Maharashtra score"
                            : `${fmtInt(k.units_improved)} of ${fmtInt(k.scored_unit_count)} scored units`
                        }
                        testId="tim-det-kpi-sel-units-improved"
                        hoverUnits={unitsImprovedList}
                        hoverTitle="Unit Improved · Selection"
                        formula={{
                          description: "Count of units in the current selection whose overall score is strictly greater than the Maharashtra Overall Score (statewide average).",
                          expression: "Count(unit overall score > Maharashtra Overall Score)",
                          example: k.maharashtra_overall_score == null
                            ? "No statewide score"
                            : `${fmtInt(k.units_improved)} units > ${fmt(k.maharashtra_overall_score)}`,
                        }}
                      />
                    )}
                  </motion.div>
                </div>
              )}
            </div>

            {(dashRows.length > 0 || rangeDashRows.length > 0) && (
              <div className="mt-4">
                <ConvictionDashboardPanels
                  rows={dashRows}
                  rangeRows={rangeDashRows.length ? rangeDashRows : dashRows}
                  selectedRanges={selectedRangeList(f)}
                  onToggleRange={onToggleRange}
                compareMode={showBaseCompare}
              />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
                rows={rangeDashRows.length ? rangeDashRows : dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={selectedRangeList(f)}
                maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                maharashtraRate={sk.latest_rate ?? d.state_rate ?? null}
                maharashtraBeyondRate={sk.latest_beyond_rate ?? k.latest_beyond_rate ?? null}
                maharashtraChange={sk.improvement ?? null}
                includeBeyondRate
                compareMode={f.base !== f.latest}
                periodLabel={f.base && f.latest ? `${f.base} → ${f.latest}` : ""}
                rateMetricLabel="Within-Time Rate"
                rateAxisLabel="Within-Time Rate (%)"
                beyondAxisLabel="Beyond Time Rate (%)"
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 mt-4">
              <Panel
                title={
                  <OverviewChartTitle
                    title={clubbedChartTitle}
                    explainId={clubbedExplainId}
                    testId="tim-det-chart-trend-info"
                  />
                }
                subtitle={clubbedChartSubtitle}
                right={clubbedChartControls}
                bodyClassName={showVolumes ? "p-2 sm:p-3" : undefined}
                testId="tim-det-chart-trend"
              >
                <div className="h-72 w-full min-w-0">
                  {showVolumes ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        key={`volumes-${trendGran}`}
                        data={volumeTrend}
                        margin={{ top: 18, right: 4, left: 0, bottom: isQuarterly ? 8 : 0 }}
                        barCategoryGap={isQuarterly ? "18%" : "8%"}
                        barGap={2}
                      >
                        {periodBands}
                        <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: EXEC.tick, fontSize: 11 }}
                          padding={{ left: 0, right: 0 }}
                          interval={isQuarterly ? 0 : "preserveStartEnd"}
                          angle={isQuarterly ? 0 : -35}
                          textAnchor={isQuarterly ? "middle" : "end"}
                          height={isQuarterly ? 28 : 48}
                        />
                        <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={44} />
                        <Tooltip content={<TipBox />} />
                        <Legend content={<OrderedLegend />} />
                        <Bar dataKey="registered" name="Registered" fill={EXEC.tertiary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                        <Bar dataKey="within" name="Within-Time" fill={EXEC.within} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                        <Bar dataKey="beyond" name="Beyond time" fill={EXEC.beyond} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart key={`${trendView}-${trendGran}`} data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                        <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: EXEC.tick, fontSize: 11 }}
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
                              key={`${trendView}-${series.key}`}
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
                  )}
                </div>
              </Panel>
            </div>

            {includedRows(dashRows).length > 0 && (
              <div className="mt-4" data-testid="tim-det-unit-charts">
                <ChartsPanel
                  domain="timeliness"
                  rows={includedRows(dashRows)}
                  onSelectUnit={onToggleUnit}
                  filterLabel={showBaseCompare ? `${f.type} · ${f.base} → ${f.latest}` : `${f.type} · ${f.latest || f.base}`}
                  maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                  maharashtraRate={sk.latest_rate ?? d.state_rate ?? k.latest_rate ?? null}
                  maharashtraBeyondRate={sk.latest_beyond_rate ?? k.latest_beyond_rate ?? null}
                  maharashtraChange={sk.improvement ?? k.improvement ?? null}
                  compareMode={showBaseCompare}
                  testId="tim-det-chart-panel-timeliness"
                  footnote="Same unit charts as Rankings · click a bar to select or deselect that unit in the filters."
                />
              </div>
            )}
          </>
        )}
      </div>
    </motion.section>
  );
}
