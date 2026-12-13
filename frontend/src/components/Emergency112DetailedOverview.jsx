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
import { fmt, fmtInt, fmtDuration, toProperCase } from "@/lib/format";
import { CHART, TipBox, OrderedLegend, legendItemsInSeriesOrder } from "@/lib/chartTheme";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { rangeCohortParams, selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { includedRows, unitNamesFromRows } from "@/lib/kpiUnits";
import { steppedPctYDomain } from "@/lib/pctYDomain";
import {
  buildE112HierarchyExplain,
  buildE112TrendExplain,
  e112ActionableFormula,
  e112BestWorstRankFormula,
  e112ClosureFormula,
  e112FastestUnitFormula,
  e112MhScoreFormula,
  e112RankFormula,
  e112ResponseTimeFormula,
  e112SelectionScoreFormula,
  e112SlowestUnitFormula,
  e112TimeImprovementFormula,
  e112UnitsFasterFormula,
} from "@/lib/emergency112Explain";

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

const TIME_TREND_VIEW_OPTS = [
  { id: "time", label: "Response time" },
  { id: "closure", label: "≤100m %" },
  { id: "volumes", label: "Volumes" },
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

function OverviewChartTitle({ title, explain, testId }) {
  const displayTitle = toProperCase(title);
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{displayTitle}</span>
      <ChartExplainButton explain={explain} testId={testId} />
    </span>
  );
}

const EXEC = {
  tertiary: "#3D5A80",
  responded: "#1A6B6B",
  line: "#0F3D5E",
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

/** Places gained/lost in response-time rank (base → latest; lower time = better). Positive = improved. */
function responseTimeRankMovement(rows, unit) {
  const byLatest = rows
    .filter((r) => r.latest_total_sec != null)
    .slice()
    .sort((a, b) => a.latest_total_sec - b.latest_total_sec || String(a.unit).localeCompare(String(b.unit)));
  const byBase = rows
    .filter((r) => r.base_total_sec != null)
    .slice()
    .sort((a, b) => a.base_total_sec - b.base_total_sec || String(a.unit).localeCompare(String(b.unit)));
  const latestIdx = byLatest.findIndex((r) => r.unit === unit);
  const baseIdx = byBase.findIndex((r) => r.unit === unit);
  if (latestIdx < 0 || baseIdx < 0) return null;
  return (baseIdx + 1) - (latestIdx + 1);
}

/** Fastest / slowest response-time units for Selected period KPI cards (lower sec = faster). */
function fastestSlowestByTime(rows) {
  const scored = (rows || []).filter(
    (r) => r?.latest_total_sec != null && !Number.isNaN(Number(r.latest_total_sec)),
  );
  if (!scored.length) return { fastest: null, slowest: null };
  const sorted = [...scored].sort(
    (a, b) => Number(a.latest_total_sec) - Number(b.latest_total_sec)
      || String(a.unit || "").localeCompare(String(b.unit || "")),
  );
  return { fastest: sorted[0], slowest: sorted[sorted.length - 1] };
}

function unitTimeSub(row) {
  if (!row) return undefined;
  const time = row.latest_total_sec == null ? "—" : fmtDuration(row.latest_total_sec);
  const range = row.range || "";
  return range ? `${time} · ${range}` : time;
}

function UnitNameValue({ name }) {
  return (
    <span className="block w-full text-base sm:text-lg leading-snug break-words whitespace-normal line-clamp-2" title={name || undefined}>
      {name || "—"}
    </span>
  );
}

/** Units strictly faster than a benchmark mean response time (Selected period Unit Faster). */
function unitsFasterThanMean(rows, meanSec) {
  if (meanSec == null || Number.isNaN(Number(meanSec))) return [];
  const mh = Number(meanSec);
  return unitNamesFromRows(
    rows,
    (r) => r.latest_total_sec != null && !Number.isNaN(Number(r.latest_total_sec)) && Number(r.latest_total_sec) < mh,
  );
}

function RankMoveMark({ value }) {
  if (value == null) return null;
  if (value > 0) return <span className="text-emerald-700 font-semibold">▲{value}</span>;
  if (value < 0) return <span className="text-rose-700 font-semibold">▼{-value}</span>;
  return <span className="text-slate-500 font-semibold">=</span>;
}

const KpiRowLabel = ({ children }) => (
  <div className="flex items-center gap-2 mb-2">
    <span className="text-[11px] uppercase tracking-[0.16em] font-bold text-slate-500">{children}</span>
    <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent" />
  </div>
);

/** Equal-height KPI row; 6 cols for Base vs Latest, 7 for Selected period (Fastest + Slowest). */
const KPI_GRID_6 = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 items-stretch [&>*]:min-w-0 [&>*]:h-full";
const KPI_GRID_7 = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7 gap-3 items-stretch [&>*]:min-w-0 [&>*]:h-full";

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
  const [timeTrendView, setTimeTrendView] = useState("time");
  const showClosureTrend = timeTrendView === "closure";
  const showVolumesTrend = timeTrendView === "volumes";

  const onToggleRange = useCallback((rangeName) => {
    setF((prev) => toggleRangeFilter(prev, rangeName, meta));
  }, [meta]);

  const onToggleUnit = useCallback((unitName) => {
    setF((prev) => toggleUnitFilter(prev, unitName, meta));
  }, [meta]);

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
    const rangeListParams = rangeCohortParams(filterParams, f.unit);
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
  const showBaseCompare = f?.comparison !== "selected";
  const showSelection = hasUnitOrRangeSelection(f);
  const unitSummary = summarizeList(d?.units_selected || [], "All units");
  const rangeSummary = summarizeList(d?.ranges_selected || [], "All ranges");
  const categorySummary = d?.category && d.category !== "All" ? d.category : "All categories";
  const k = d?.kpis || {};
  const sk = d?.state_kpis || (isAll || !showSelection ? k : null) || {};
  const stateBestLowest = fastestSlowestByTime(dashRows);
  const selectionBestLowest = fastestSlowestByTime(includedRows(dashRows));
  const stateFasterList = showBaseCompare
    ? (
      Array.isArray(sk.units_faster_names) && sk.units_faster_names.length
        ? sk.units_faster_names
        : unitNamesFromRows(dashRows, (r) => r.time_improvement_pct != null && Number(r.time_improvement_pct) > 0)
    )
    : unitsFasterThanMean(dashRows, sk.latest_mean_sec);
  const unitsFasterList = showBaseCompare
    ? (
      Array.isArray(k.units_faster_names) && k.units_faster_names.length
        ? k.units_faster_names
        : unitNamesFromRows(
          includedRows(dashRows),
          (r) => r.time_improvement_pct != null && Number(r.time_improvement_pct) > 0,
        )
    )
    : unitsFasterThanMean(includedRows(dashRows), k.latest_mean_sec ?? sk.latest_mean_sec);
  const stateFasterCount = showBaseCompare ? sk.units_faster : stateFasterList.length;
  const selectionFasterCount = showBaseCompare ? k.units_faster : unitsFasterList.length;
  const stateScoredForFaster = showBaseCompare
    ? sk.scored_unit_count
    : dashRows.filter((r) => r?.latest_total_sec != null).length || null;
  const selectionScoredForFaster = showBaseCompare
    ? k.scored_unit_count
    : includedRows(dashRows).filter((r) => r?.latest_total_sec != null).length || null;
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
  const signalUnitRateMove = rankSignalRow ? responseTimeRankMovement(dashRows, rankSignalRow.unit) : null;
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
  const rateLineName = isAll
    ? "Maharashtra"
    : isSingle
      ? "Selected unit"
      : ((d?.units_selected || []).length > 1
        ? "Selected units"
        : ((d?.ranges_selected || []).length ? "Selected ranges" : "Selected units"));
  // Use full period labels for span matching; shadeBounds shortens x1/x2 to match axis ticks.
  const timeAxisPeriods = timeTrend.map((p) => p.period || p.label);
  const filterBase = f.base || d?.base;
  const filterLatest = f.latest || d?.latest;
  const shadeNote = showBaseCompare ? "shaded = Base / Latest" : "shaded = Selected";
  const baseShade = showBaseCompare
    ? shadeBounds(timeAxisPeriods, filterBase, { shorten: true })
    : null;
  const latestShade = showBaseCompare
    ? shadeBounds(timeAxisPeriods, filterLatest, { shorten: true })
    : null;
  const selectedShade = showBaseCompare
    ? null
    : shadeBounds(timeAxisPeriods, filterLatest || filterBase, { shorten: true });
  const periodBands = (
    <PeriodShadeBands
      baseShade={baseShade}
      latestShade={latestShade}
      selectedShade={selectedShade}
    />
  );
  const timeAxis = {
    interval: 0,
    angle: isQuarterly ? -25 : -45,
    textAnchor: "end",
    height: isQuarterly ? 48 : 58,
    tick: { fill: EXEC.tick, fontSize: 11 },
    minTickGap: 0,
  };
  const timeMinutes = timeTrend.flatMap((p) => {
    const vals = [p.mean_minutes, p.state_minutes];
    if (hasOverlaySeries) {
      for (const s of trendSeries) vals.push(p[s.key]);
    }
    return vals;
  }).filter((v) => v != null && !Number.isNaN(v));
  const closureRates = timeTrend.flatMap((p) => {
    const vals = [p.closure_rate, p.state_closure_rate];
    if (hasOverlaySeries) {
      for (const s of trendSeries) vals.push(p[`${s.key}_closure`]);
    }
    return vals;
  }).filter((v) => v != null && !Number.isNaN(Number(v))).map(Number);
  const timeYDomain = (() => {
    if (!timeMinutes.length) return [0, 12];
    const hi = Math.max(...timeMinutes);
    const yMax = Math.max(3, Math.ceil(hi / 3) * 3 + 3);
    return [0, yMax];
  })();
  const closureDataMax = closureRates.length ? Math.max(...closureRates) : 0;
  const closureYDomain = steppedPctYDomain(closureDataMax);
  const showMhBenchmark = !isAll || hasOverlaySeries;
  const grainLabel = isQuarterly ? "Quarterly" : "Monthly";
  const periodCtx = {
    showBaseCompare,
    base: filterBase,
    latest: filterLatest,
  };
  const volumesTitle = isAll
    ? "Statewide Call Volumes"
    : isSingle
      ? "Unit Call Volumes"
      : "Selection Call Volumes";
  const volumesSubtitle = isQuarterly
    ? `Actionable and responded counts by quarter · ${shadeNote}`
    : `Actionable and responded counts for every available month · ${shadeNote}`;
  let timeChartTitle;
  if (showVolumesTrend) {
    timeChartTitle = volumesTitle;
  } else if (showClosureTrend) {
    timeChartTitle = hasOverlaySeries
      ? (hasRangeSeries && hasUnitSeries
        ? "Unit, Range And Maharashtra Closures Within 100m"
        : hasRangeSeries
          ? "Range And Maharashtra Closures Within 100m"
          : "Unit And Maharashtra Closures Within 100m")
      : isAll
        ? "Closures within 100m trend"
        : "Unit And Maharashtra Closures Within 100m";
  } else {
    timeChartTitle = hasOverlaySeries
      ? (hasRangeSeries && hasUnitSeries
        ? "Unit, Range And Maharashtra Response Time"
        : hasRangeSeries
          ? "Range And Maharashtra Response Time"
          : "Unit And Maharashtra Response Time")
      : isAll
        ? "Response time trend (mm:ss)"
        : "Unit And Maharashtra Response Time";
  }
  let timeSubtitle;
  if (showVolumesTrend) {
    timeSubtitle = volumesSubtitle;
  } else if (showClosureTrend) {
    timeSubtitle = hasOverlaySeries
      ? (isQuarterly
        ? `Quarterly ≤100m % for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${shadeNote}`
        : `Monthly ≤100m % for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${shadeNote}`)
      : isQuarterly
        ? (isAll
          ? `Quarterly statewide ≤100m % · ${shadeNote}`
          : `Selected unit/range vs statewide · quarterly ≤100m % · ${shadeNote} · orange = Maharashtra`)
        : (isAll
          ? `Every available month statewide · ≤100m % · ${shadeNote}`
          : `Selected unit/range vs statewide · monthly ≤100m % · ${shadeNote} · orange = Maharashtra`);
  } else {
    timeSubtitle = hasOverlaySeries
      ? (isQuarterly
        ? `Quarterly trend for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${shadeNote}`
        : `Every available month for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${shadeNote}`)
      : isQuarterly
        ? (isAll
          ? `Quarterly statewide trend · ${shadeNote}`
          : `Selected unit/range vs statewide · quarterly · ${shadeNote} · orange = Maharashtra`)
        : (isAll
          ? `Every available month statewide · ${shadeNote}`
          : `Selected unit/range vs statewide · monthly · ${shadeNote} · orange = Maharashtra`);
  }
  const activeYDomainForExplain = showClosureTrend ? closureYDomain : timeYDomain;
  const timeTrendExplain = buildE112TrendExplain({
    title: timeChartTitle,
    trendView: timeTrendView,
    grainLabel,
    ...periodCtx,
    hasOverlaySeries,
    hasUnitSeries,
    hasRangeSeries,
    yDomainMax: activeYDomainForExplain[1],
    dataMax: showClosureTrend ? closureDataMax : (timeMinutes.length ? Math.max(...timeMinutes) : 0),
    mhLatestSec: sk.latest_mean_sec ?? k.latest_mean_sec,
    mhLatestClosure: sk.latest_closure_rate ?? k.latest_closure_rate,
  });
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
  const timeTrendControls = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <PillSwitch
        value={timeTrendView}
        onChange={setTimeTrendView}
        options={TIME_TREND_VIEW_OPTS}
        testId="112-det-time-trend-view"
        ariaLabel="Trend metric"
        cols={3}
      />
      {trendGranControl}
    </div>
  );
  const primaryTimeKey = showClosureTrend ? "closure_rate" : "mean_minutes";
  const mhTimeKey = showClosureTrend ? "state_closure_rate" : "state_minutes";
  const seriesTimeKey = (key) => (showClosureTrend ? `${key}_closure` : key);
  const timeTooltipUnit = showClosureTrend ? "%" : " min";
  const timeAxisUnit = showClosureTrend ? "%" : " min";
  const activeYDomain = showClosureTrend ? closureYDomain : timeYDomain;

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
              {showBaseCompare ? `${d.base} → ${d.latest}` : (d.latest || d.base)}
            </p>

            <div className="space-y-4">
              <div>
                {showSelection && <KpiRowLabel>Statewide</KpiRowLabel>}
                <motion.div variants={staggerFast} initial="hidden" animate="show" className={showBaseCompare ? KPI_GRID_6 : KPI_GRID_7}>
                  <Kpi
                    label="Actionable calls"
                    value={fmtInt(sk.latest_actionable)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_actionable)}` : undefined}
                    tone="latest"
                    testId="112-det-kpi-state-actionable"
                    formula={e112ActionableFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestActionable: sk.latest_actionable,
                      baseActionable: sk.base_actionable,
                    })}
                  />
                  <Kpi
                    label="Average response time"
                    value={fmtDuration(sk.latest_mean_sec)}
                    sub={showBaseCompare ? `Base period ${fmtDuration(sk.base_mean_sec)}` : undefined}
                    accent
                    tone="latest"
                    testId="112-det-kpi-state-time"
                    formula={e112ResponseTimeFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestSec: sk.latest_mean_sec,
                      baseSec: sk.base_mean_sec,
                    })}
                  />
                  <Kpi
                    label="Closed within 100m"
                    value={`${fmt(sk.latest_closure_rate)}%`}
                    sub={showBaseCompare ? `Base period ${fmt(sk.base_closure_rate)}%` : undefined}
                    tone="latest"
                    testId="112-det-kpi-state-closure"
                    formula={e112ClosureFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestRate: sk.latest_closure_rate,
                      latestClosed: sk.latest_closed_100m,
                      latestActionable: sk.latest_actionable,
                      baseRate: sk.base_closure_rate,
                      baseClosed: sk.base_closed_100m,
                      baseActionable: sk.base_actionable,
                    })}
                  />
                  {showBaseCompare ? (
                  <Kpi
                    label="Time improvement"
                    value={<Delta value={sk.time_improvement_pct} suffix="%" arrows />}
                    sub="Statewide faster vs base"
                    testId="112-det-kpi-state-time-imp"
                    formula={e112TimeImprovementFormula({
                      scope: "statewide",
                      ...periodCtx,
                      pct: sk.time_improvement_pct,
                      latestSec: sk.latest_mean_sec,
                      baseSec: sk.base_mean_sec,
                    })}
                  />
                  ) : (
                  <>
                    <Kpi
                      label="Fastest Unit"
                      value={<UnitNameValue name={stateBestLowest.fastest?.unit} />}
                      sub={unitTimeSub(stateBestLowest.fastest)}
                      testId="112-det-kpi-state-fastest-unit"
                      formula={e112FastestUnitFormula({
                        scope: "statewide",
                        ...periodCtx,
                        unit: stateBestLowest.fastest?.unit,
                        sec: stateBestLowest.fastest?.latest_total_sec,
                      })}
                    />
                    <Kpi
                      label="Slowest Unit"
                      value={<UnitNameValue name={stateBestLowest.slowest?.unit} />}
                      sub={unitTimeSub(stateBestLowest.slowest)}
                      testId="112-det-kpi-state-slowest-unit"
                      formula={e112SlowestUnitFormula({
                        scope: "statewide",
                        ...periodCtx,
                        unit: stateBestLowest.slowest?.unit,
                        sec: stateBestLowest.slowest?.latest_total_sec,
                      })}
                    />
                  </>
                  )}
                  <Kpi
                    label="Maharashtra Score"
                    value={sk.maharashtra_overall_score == null ? "—" : fmt(sk.maharashtra_overall_score)}
                    sub="Avg unit overall score · statewide"
                    accent
                    testId="112-det-kpi-state-mh-score"
                    formula={e112MhScoreFormula({
                      ...periodCtx,
                      score: sk.maharashtra_overall_score,
                    })}
                  />
                  <Kpi
                    label="Unit Faster"
                    value={stateFasterCount == null ? "—" : fmtInt(stateFasterCount)}
                    sub={
                      showBaseCompare
                        ? (
                          stateScoredForFaster == null
                            ? "Response time down vs base"
                            : `${fmtInt(stateFasterCount)} of ${fmtInt(stateScoredForFaster)} units · slower ${fmtInt(sk.units_slower ?? 0)}`
                        )
                        : (
                          stateScoredForFaster == null
                            ? "Faster than Maharashtra avg"
                            : `${fmtInt(stateFasterCount)} of ${fmtInt(stateScoredForFaster)} units · below MH avg time`
                        )
                    }
                    testId="112-det-kpi-state-units-faster"
                    hoverUnits={stateFasterList}
                    hoverTitle="Unit Faster · Statewide"
                    formula={e112UnitsFasterFormula({
                      scope: "statewide",
                      ...periodCtx,
                      fasterCount: stateFasterCount,
                      scoredCount: stateScoredForFaster,
                      slowerCount: sk.units_slower,
                      benchmarkSec: sk.latest_mean_sec,
                    })}
                  />
                </motion.div>
              </div>

              {showSelection && (
                <div>
                  <KpiRowLabel>{selectionHeader}</KpiRowLabel>
                  <motion.div variants={staggerFast} initial="hidden" animate="show" className={showBaseCompare ? KPI_GRID_6 : KPI_GRID_7}>
                    <Kpi
                      label="Actionable calls"
                      value={fmtInt(k.latest_actionable)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_actionable)}` : undefined}
                      tone="latest"
                      testId="112-det-kpi-sel-actionable"
                      formula={e112ActionableFormula({
                        scope: "selection",
                        ...periodCtx,
                        latestActionable: k.latest_actionable,
                        baseActionable: k.base_actionable,
                      })}
                    />
                    <Kpi
                      label="Average response time"
                      value={fmtDuration(k.latest_mean_sec)}
                      sub={showBaseCompare ? `Base period ${fmtDuration(k.base_mean_sec)}` : undefined}
                      accent
                      tone="latest"
                      testId="112-det-kpi-sel-time"
                      formula={e112ResponseTimeFormula({
                        scope: "selection",
                        ...periodCtx,
                        latestSec: k.latest_mean_sec,
                        baseSec: k.base_mean_sec,
                      })}
                    />
                    <Kpi
                      label="Closed within 100m"
                      value={`${fmt(k.latest_closure_rate)}%`}
                      sub={showBaseCompare ? `Base period ${fmt(k.base_closure_rate)}%` : undefined}
                      tone="latest"
                      testId="112-det-kpi-sel-closure"
                      formula={e112ClosureFormula({
                        scope: "selection",
                        ...periodCtx,
                        latestRate: k.latest_closure_rate,
                        latestClosed: k.latest_closed_100m,
                        latestActionable: k.latest_actionable,
                        baseRate: k.base_closure_rate,
                        baseClosed: k.base_closed_100m,
                        baseActionable: k.base_actionable,
                      })}
                    />
                    {showBaseCompare ? (
                      <Kpi
                        label="Time improvement"
                        value={<Delta value={k.time_improvement_pct} suffix="%" arrows />}
                        sub="Faster vs base (response time)"
                        testId="112-det-kpi-sel-time-imp"
                        formula={e112TimeImprovementFormula({
                          scope: "selection",
                          ...periodCtx,
                          pct: k.time_improvement_pct,
                          latestSec: k.latest_mean_sec,
                          baseSec: k.base_mean_sec,
                        })}
                      />
                    ) : selectedUnitCount !== 1 ? (
                      <>
                        <Kpi
                          label="Fastest Unit"
                          value={<UnitNameValue name={selectionBestLowest.fastest?.unit} />}
                          sub={unitTimeSub(selectionBestLowest.fastest)}
                          testId="112-det-kpi-sel-fastest-unit"
                          formula={e112FastestUnitFormula({
                            scope: "selection",
                            ...periodCtx,
                            unit: selectionBestLowest.fastest?.unit,
                            sec: selectionBestLowest.fastest?.latest_total_sec,
                          })}
                        />
                        <Kpi
                          label="Slowest Unit"
                          value={<UnitNameValue name={selectionBestLowest.slowest?.unit} />}
                          sub={unitTimeSub(selectionBestLowest.slowest)}
                          testId="112-det-kpi-sel-slowest-unit"
                          formula={e112SlowestUnitFormula({
                            scope: "selection",
                            ...periodCtx,
                            unit: selectionBestLowest.slowest?.unit,
                            sec: selectionBestLowest.slowest?.latest_total_sec,
                          })}
                        />
                      </>
                    ) : null}
                    <Kpi
                      label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                      value={k.selection_overall_score == null ? "—" : fmt(k.selection_overall_score)}
                      sub={isSingle ? "Unit overall score" : "Avg unit overall score · selection"}
                      accent
                      testId="112-det-kpi-sel-score"
                      formula={e112SelectionScoreFormula({
                        isSingle,
                        ...periodCtx,
                        score: k.selection_overall_score,
                      })}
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
                                {" · time rank "}
                                <RankMoveMark value={signalUnitRateMove} />
                              </>
                            )}
                          </span>
                        )}
                        testId="112-det-kpi-sel-rank"
                        formula={e112RankFormula({
                          ...periodCtx,
                          rank: singleUnitRank,
                          poolSize,
                          rangeRank: signalUnitRrank,
                          rangeName: rankSignalRow?.range,
                          timeMove: signalUnitRateMove,
                        })}
                      />
                    ) : selectedUnitCount > 1 && signalBestRank != null && signalWorstRank != null ? (
                      <Kpi
                        label="Best / worst rank"
                        value={`#${signalBestRank} — #${signalWorstRank}`}
                        sub="Statewide positions in selection"
                        testId="112-det-kpi-sel-best-worst-rank"
                        formula={e112BestWorstRankFormula({
                          ...periodCtx,
                          bestRank: signalBestRank,
                          worstRank: signalWorstRank,
                          scoredCount: scoredSelectedRows.length,
                        })}
                      />
                    ) : (
                      <Kpi
                        label="Unit Faster"
                        value={selectionFasterCount == null ? "—" : fmtInt(selectionFasterCount)}
                        sub={
                          showBaseCompare
                            ? (
                              selectionScoredForFaster == null
                                ? "Response time down vs base"
                                : `${fmtInt(selectionFasterCount)} of ${fmtInt(selectionScoredForFaster)} units · slower ${fmtInt(k.units_slower ?? 0)}`
                            )
                            : (
                              selectionScoredForFaster == null
                                ? "Faster than selection avg"
                                : `${fmtInt(selectionFasterCount)} of ${fmtInt(selectionScoredForFaster)} units · below selection avg time`
                            )
                        }
                        testId="112-det-kpi-sel-units-faster"
                        hoverUnits={unitsFasterList}
                        hoverTitle="Unit Faster · Selection"
                        formula={e112UnitsFasterFormula({
                          scope: "selection",
                          ...periodCtx,
                          fasterCount: selectionFasterCount,
                          scoredCount: selectionScoredForFaster,
                          slowerCount: k.units_slower,
                          benchmarkSec: k.latest_mean_sec,
                        })}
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
                  domain="emergency112"
              />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
                scoreDomain="emergency112"
                rows={rangeDashRows.length ? rangeDashRows : dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={selectedRangeList(f)}
                maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                maharashtraRate={sk.latest_closure_rate ?? k.latest_closure_rate ?? null}
                maharashtraTime={sk.latest_mean_sec ?? k.latest_mean_sec ?? null}
                maharashtraTimeImprovement={sk.time_improvement_pct ?? null}
                hideChange
                includeResponseTime
                includeTimeImprovement
                compareMode={showBaseCompare && f.base !== f.latest}
                periodLabel={showBaseCompare && f.base && f.latest ? `${f.base} → ${f.latest}` : (f.latest || f.base || "")}
                rateMetricLabel="≤100m %"
                rateAxisLabel="≤100m %"
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
                buildExplain={(ctx) => buildE112HierarchyExplain({
                  ...ctx,
                  maharashtraScore: sk.maharashtra_overall_score ?? k.maharashtra_overall_score,
                  maharashtraRate: sk.latest_closure_rate ?? k.latest_closure_rate ?? null,
                  maharashtraTime: sk.latest_mean_sec ?? k.latest_mean_sec ?? null,
                  maharashtraTimeImprovement: sk.time_improvement_pct ?? null,
                })}
              />

              <Panel
                title={
                  <OverviewChartTitle
                    title={timeChartTitle}
                    explain={timeTrendExplain}
                    testId="112-det-chart-time-info"
                  />
                }
                subtitle={timeSubtitle}
                right={timeTrendControls}
                testId="112-det-chart-time"
              >
                <div className="h-72 w-full min-w-0">
                  {showVolumesTrend ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        key={`volumes-trend-${trendGran}`}
                        data={timeTrend}
                        margin={{ top: 18, right: 12, left: 0, bottom: 8 }}
                      >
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
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        key={`time-trend-${timeTrendView}-${trendGran}`}
                        data={timeTrend}
                        margin={{ top: 18, right: 12, left: 0, bottom: 8 }}
                      >
                        <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                        <XAxis dataKey="label" {...timeAxis} />
                        <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit={timeAxisUnit} width={48} domain={activeYDomain} />
                        <Tooltip content={<TipBox unit={timeTooltipUnit} />} />
                        {periodBands}
                        <Legend content={showMhBenchmark ? <MhCompareLegend /> : <OrderedLegend />} />
                        {hasOverlaySeries ? (
                          <>
                            <Line
                              type="monotone"
                              dataKey={mhTimeKey}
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
                                  key={`${series.key}-${timeTrendView}`}
                                  type="monotone"
                                  dataKey={seriesTimeKey(series.key)}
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
                              dataKey={primaryTimeKey}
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
                                dataKey={mhTimeKey}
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
                  )}
                </div>
              </Panel>
            </div>

            {includedRows(dashRows).length > 0 && (
              <div className="mt-4" data-testid="112-det-unit-charts">
                <ChartsPanel
                  domain="emergency112"
                  rows={includedRows(dashRows)}
                  onSelectUnit={onToggleUnit}
                  filterLabel={showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base)}
                  maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                  maharashtraRate={sk.latest_closure_rate ?? k.latest_closure_rate ?? null}
                  maharashtraTime={sk.latest_mean_sec ?? k.latest_mean_sec ?? null}
                  maharashtraTimeImprovement={sk.time_improvement_pct ?? k.time_improvement_pct ?? null}
                  compareMode={showBaseCompare}
                  testId="112-det-chart-panel-emergency112"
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
