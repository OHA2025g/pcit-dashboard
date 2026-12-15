import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend,
} from "recharts";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import FilterBar from "@/components/FilterBar";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import ChartsPanel from "@/components/ChartsPanel";
import PeriodShadeBands from "@/components/PeriodShadeBands";
import PillSwitch from "@/components/PillSwitch";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, toProperCase } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { periodXAxisProps } from "@/lib/chartAxis";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, shadeBounds } from "@/lib/periodFilters";
import { rangeCohortParams, selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { includedRows, unitsAboveOverallScore } from "@/lib/kpiUnits";
import { steppedPctYDomain } from "@/lib/pctYDomain";
import { aggregateAndScoreRanges, scoreStatewideOnRangeScale } from "@/lib/rangeScore";
import {
  buildConvictionHierarchyExplain,
  buildConvictionRateTrendExplain,
  convictionBestUnitFormula,
  convictionBestWorstRankFormula,
  convictionChangeFormula,
  convictionConvictedFormula,
  convictionLowestUnitFormula,
  convictionMhScoreFormula,
  convictionRankFormula,
  convictionRateFormula,
  convictionSelectionScoreFormula,
  convictionTrialsFormula,
  convictionUnitsImprovedFormula,
} from "@/lib/convictionExplain";

function OverviewChartTitle({ title, explain, testId }) {
  const displayTitle = toProperCase(title);
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{displayTitle}</span>
      <ChartExplainButton explain={explain} testId={testId} />
    </span>
  );
}

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

const EXEC = {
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

/** Places gained/lost in conviction-rate rank (base → latest). Positive = improved. */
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

/** Highest / lowest conviction-rate units for Selected period KPI cards. */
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
    setF((prev) => toggleRangeFilter(prev, rangeName, meta));
  }, [meta, setF]);

  const onToggleUnit = useCallback((unitName) => {
    if (!setF) return;
    setF((prev) => toggleUnitFilter(prev, unitName, meta));
  }, [meta, setF]);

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
    // Trend charts always use the full monthly series; top period filters only drive Base/Latest bands + KPIs.
    const monthlyPeriods = meta?.period_grains?.monthly?.periods || meta?.periods || [];
    const monthlyBase = monthlyPeriods[0] || f.base;
    const monthlyLatest = monthlyPeriods[monthlyPeriods.length - 1] || f.latest;
    const trendParams = {
      ...filterParams,
      grain: "monthly",
      base: monthlyBase,
      latest: monthlyLatest,
    };
    const rangeListParams = rangeCohortParams(filterParams, f.unit);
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

  const showBaseCompare = f?.comparison !== "selected";
  const selectionOverallScore = useMemo(() => {
    const d = payload?.detailed;
    const apiScore = d?.kpis?.selection_overall_score;
    const mode = d?.selection_mode || (d?.unit === "All" ? "all" : "single");
    if (mode === "single") return apiScore ?? null;
    const selected = includedRows(dashRows);
    const cohort = includedRows(rangeDashRows.length ? rangeDashRows : dashRows);
    if (!selected.length || !cohort.length) return apiScore ?? null;
    const scoreOpts = { domain: "conviction", compareMode: showBaseCompare };
    const rangeAgg = aggregateAndScoreRanges(cohort, scoreOpts);
    const scored = scoreStatewideOnRangeScale(selected, rangeAgg, "conviction", scoreOpts);
    return scored?.overall_score ?? apiScore ?? null;
  }, [payload, dashRows, rangeDashRows, showBaseCompare]);

  if (error) return <div className="text-rose-700 text-sm" data-testid="conviction-detailed-error">{error}</div>;
  if (!meta || !f) {
    return <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading overview…</div>;
  }

  const d = payload?.detailed;
  const mode = d?.selection_mode || (d?.unit === "All" ? "all" : "single");
  const isSingle = mode === "single";
  const isAll = mode === "all";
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
  const hasOverlaySeries = trendSeries.length > 0;
  const hasRangeSeries = trendSeries.some((s) => s.kind === "range");
  const hasUnitSeries = trendSeries.some((s) => s.kind === "unit");
  const seriesKeys = trendSeries.map((s) => s.key);
  const filterBase = f.base || d?.base;
  const filterLatest = f.latest || d?.latest;
  const monthlyTrendFull = (monthlyTrendRows.length ? monthlyTrendRows : (d?.unit_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  // Keep every available month/quarter. Base vs Latest and Selected Period only move the shaded bands.
  const monthlyTrend = monthlyTrendFull;
  const trend = trendGran === "quarterly"
    ? aggregateTrendByQuarter(monthlyTrend, seriesKeys)
    : monthlyTrend;
  const isQuarterly = trendGran === "quarterly";
  const axisPeriods = trend.map((p) => p.label || p.period);
  // Bands follow filter Base/Latest (any grain: month / quarter / half / year / YTD).
  const baseShade = showBaseCompare ? shadeBounds(axisPeriods, filterBase, { shorten: false }) : null;
  const latestShade = showBaseCompare ? shadeBounds(axisPeriods, filterLatest, { shorten: false }) : null;
  const selectedShade = showBaseCompare
    ? null
    : shadeBounds(axisPeriods, filterLatest || filterBase, { shorten: false });
  const periodBands = (
    <PeriodShadeBands
      baseShade={baseShade}
      latestShade={latestShade}
      selectedShade={selectedShade}
    />
  );
  const trendAxis = periodXAxisProps(trend.length, { quarterly: isQuarterly, fill: EXEC.tick });
  const trendRates = trend.flatMap((p) => {
    const vals = hasOverlaySeries ? [p.state_rate] : [p.rate, p.state_rate];
    for (const key of seriesKeys) vals.push(p[key]);
    return vals;
  }).filter((v) => v != null && !Number.isNaN(v));
  const rateDataMax = trendRates.length ? Math.max(...trendRates) : 0;
  const rateYDomain = steppedPctYDomain(rateDataMax);
  const rateLineName = isAll ? "Maharashtra" : isSingle ? "Selected unit" : "Selected units";
  const rateChartTitle = !hasOverlaySeries && isAll
    ? "Conviction rate trend"
    : hasRangeSeries && hasUnitSeries
      ? "Unit, Range And Maharashtra Conviction Rates"
      : hasRangeSeries
        ? "Range And Maharashtra Conviction Rates"
        : "Unit And Maharashtra Conviction Rates";
  const shadeNote = showBaseCompare ? "shaded = Base / Latest" : "shaded = Selected";
  const plottedStart = trend[0]?.label || trend[0]?.period || null;
  const plottedEnd = trend[trend.length - 1]?.label || trend[trend.length - 1]?.period || null;
  const periodNote = plottedStart && plottedEnd
    ? (plottedStart === plottedEnd ? plottedStart : `${plottedStart} → ${plottedEnd}`)
    : (showBaseCompare && filterBase && filterLatest && filterBase !== filterLatest
      ? `${filterBase} → ${filterLatest}`
      : (filterLatest || filterBase || null));
  const subtitleTail = [periodNote, shadeNote].filter(Boolean).join(" · ");
  const rateSubtitleMulti = hasOverlaySeries
    ? (isQuarterly
      ? `Quarterly trend for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${subtitleTail}`
      : `Monthly trend for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${subtitleTail}`)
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
    ? (isAll
      ? `Quarterly statewide trend · ${subtitleTail}`
      : `Quarterly trend for the current selection · ${subtitleTail}`)
    : (isAll
      ? `Monthly statewide trend · ${subtitleTail}`
      : `Monthly trend for the current selection · ${subtitleTail}`));
  const grainLabel = isQuarterly ? "Quarterly" : "Monthly";
  const courtType = d?.type || f?.type;
  const periodCtx = {
    showBaseCompare,
    base: filterBase,
    latest: filterLatest,
    courtType,
  };
  const rateTrendExplain = buildConvictionRateTrendExplain({
    title: rateChartTitle,
    grainLabel,
    ...periodCtx,
    hasOverlaySeries,
    hasUnitSeries,
    hasRangeSeries,
    yDomainMax: rateYDomain[1],
    dataMax: rateDataMax,
    mhLatestRate: sk.latest_rate ?? d?.state_rate ?? k.latest_rate,
  });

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
              {meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"} ·{" "}
              {showBaseCompare ? `${d.base} → ${d.latest}` : (d.latest || d.base)}
            </p>

            <div className="space-y-4">
              <div>
                {showSelection && <KpiRowLabel>Statewide</KpiRowLabel>}
                <motion.div variants={staggerFast} initial="hidden" animate="show" className={showBaseCompare ? KPI_GRID_6 : KPI_GRID_7}>
                  <Kpi
                    label="Trial cases"
                    value={fmtInt(sk.latest_trials)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_trials)}` : undefined}
                    tone="latest"
                    testId="ov-det-kpi-state-trials"
                    formula={convictionTrialsFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestTrials: sk.latest_trials,
                      baseTrials: sk.base_trials,
                    })}
                  />
                  <Kpi
                    label="Convicted cases"
                    value={fmtInt(sk.latest_convicted)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_convicted)}` : undefined}
                    tone="latest"
                    testId="ov-det-kpi-state-convicted"
                    formula={convictionConvictedFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestConvicted: sk.latest_convicted,
                      baseConvicted: sk.base_convicted,
                    })}
                  />
                  <Kpi
                    label="Statewide Conviction Rate"
                    value={`${fmt(sk.latest_rate)}%`}
                    sub={showBaseCompare ? `Base period ${fmt(sk.base_rate)}%` : undefined}
                    accent
                    tone="latest"
                    testId="ov-det-kpi-state-rate"
                    formula={convictionRateFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestRate: sk.latest_rate,
                      latestConvicted: sk.latest_convicted,
                      latestTrials: sk.latest_trials,
                      baseRate: sk.base_rate,
                      baseConvicted: sk.base_convicted,
                      baseTrials: sk.base_trials,
                    })}
                  />
                  {showBaseCompare ? (
                  <Kpi
                    label="Change in conviction rate"
                    value={<Delta value={sk.improvement} arrows />}
                    sub="Statewide change vs base"
                    testId="ov-det-kpi-state-change"
                    formula={convictionChangeFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestRate: sk.latest_rate,
                      baseRate: sk.base_rate,
                    })}
                  />
                  ) : (
                  <>
                    <Kpi
                      label="Best Unit"
                      value={<UnitNameValue name={stateBestLowest.best?.unit} />}
                      sub={unitRateSub(stateBestLowest.best)}
                      testId="ov-det-kpi-state-best-unit"
                      formula={convictionBestUnitFormula({
                        scope: "statewide",
                        ...periodCtx,
                        unit: stateBestLowest.best?.unit,
                        rate: stateBestLowest.best?.latest_rate,
                      })}
                    />
                    <Kpi
                      label="Lowest Unit"
                      value={<UnitNameValue name={stateBestLowest.lowest?.unit} />}
                      sub={unitRateSub(stateBestLowest.lowest)}
                      testId="ov-det-kpi-state-lowest-unit"
                      formula={convictionLowestUnitFormula({
                        scope: "statewide",
                        ...periodCtx,
                        unit: stateBestLowest.lowest?.unit,
                        rate: stateBestLowest.lowest?.latest_rate,
                      })}
                    />
                  </>
                  )}
                  <Kpi
                    label="Maharashtra Overall Score"
                    value={sk.maharashtra_overall_score == null ? "—" : fmt(sk.maharashtra_overall_score)}
                    sub="Avg unit overall score · statewide"
                    accent
                    testId="ov-det-kpi-state-mh-score"
                    formula={convictionMhScoreFormula({
                      ...periodCtx,
                      score: sk.maharashtra_overall_score,
                    })}
                  />
                  <Kpi
                    label="Unit Improved"
                    value={sk.units_improved == null ? "—" : fmtInt(sk.units_improved)}
                    sub={
                      sk.scored_unit_count == null
                        ? "Units above Maharashtra score"
                        : `${fmtInt(sk.units_improved)} of ${fmtInt(sk.scored_unit_count)} scored units`
                    }
                    testId="ov-det-kpi-state-units-improved"
                    hoverUnits={stateImprovedList}
                    hoverTitle="Unit Improved · Statewide"
                    formula={convictionUnitsImprovedFormula({
                      scope: "statewide",
                      ...periodCtx,
                      improvedCount: sk.units_improved,
                      scoredCount: sk.scored_unit_count,
                      mhScore: sk.maharashtra_overall_score,
                    })}
                  />
                </motion.div>
              </div>

              {showSelection && (
                <div>
                  <KpiRowLabel>{selectionHeader}</KpiRowLabel>
                  <motion.div variants={staggerFast} initial="hidden" animate="show" className={showBaseCompare ? KPI_GRID_6 : KPI_GRID_7}>
                    <Kpi
                      label="Trial cases"
                      value={fmtInt(k.latest_trials)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_trials)}` : undefined}
                      tone="latest"
                      testId="ov-det-kpi-sel-trials"
                      formula={convictionTrialsFormula({
                        scope: "selection",
                        ...periodCtx,
                        latestTrials: k.latest_trials,
                        baseTrials: k.base_trials,
                      })}
                    />
                    <Kpi
                      label="Convicted cases"
                      value={fmtInt(k.latest_convicted)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_convicted)}` : undefined}
                      tone="latest"
                      testId="ov-det-kpi-sel-convicted"
                      formula={convictionConvictedFormula({
                        scope: "selection",
                        ...periodCtx,
                        latestConvicted: k.latest_convicted,
                        baseConvicted: k.base_convicted,
                      })}
                    />
                    <Kpi
                      label={isSingle ? "Unit conviction rate" : "Selection conviction rate"}
                      value={`${fmt(k.latest_rate)}%`}
                      sub={showBaseCompare ? `Base period ${fmt(k.base_rate)}%` : undefined}
                      accent
                      tone="latest"
                      testId="ov-det-kpi-sel-rate"
                      formula={convictionRateFormula({
                        scope: "selection",
                        isSingle,
                        ...periodCtx,
                        latestRate: k.latest_rate,
                        latestConvicted: k.latest_convicted,
                        latestTrials: k.latest_trials,
                        baseRate: k.base_rate,
                        baseConvicted: k.base_convicted,
                        baseTrials: k.base_trials,
                      })}
                    />
                    {showBaseCompare ? (
                    <Kpi
                      label="Change in conviction rate"
                      value={<Delta value={k.improvement} arrows />}
                      sub={`Gap to state ${k.gap_to_state == null ? "—" : `${k.gap_to_state >= 0 ? "+" : ""}${fmt(k.gap_to_state)} pp`}`}
                      testId="ov-det-kpi-sel-change"
                      formula={convictionChangeFormula({
                        scope: "selection",
                        ...periodCtx,
                        latestRate: k.latest_rate,
                        baseRate: k.base_rate,
                        gapToState: k.gap_to_state,
                      })}
                    />
                    ) : selectedUnitCount !== 1 ? (
                    <>
                      <Kpi
                        label="Best Unit"
                        value={<UnitNameValue name={selectionBestLowest.best?.unit} />}
                        sub={unitRateSub(selectionBestLowest.best)}
                        testId="ov-det-kpi-sel-best-unit"
                        formula={convictionBestUnitFormula({
                          scope: "selection",
                          ...periodCtx,
                          unit: selectionBestLowest.best?.unit,
                          rate: selectionBestLowest.best?.latest_rate,
                        })}
                      />
                      <Kpi
                        label="Lowest Unit"
                        value={<UnitNameValue name={selectionBestLowest.lowest?.unit} />}
                        sub={unitRateSub(selectionBestLowest.lowest)}
                        testId="ov-det-kpi-sel-lowest-unit"
                        formula={convictionLowestUnitFormula({
                          scope: "selection",
                          ...periodCtx,
                          unit: selectionBestLowest.lowest?.unit,
                          rate: selectionBestLowest.lowest?.latest_rate,
                        })}
                      />
                    </>
                    ) : null}
                    <Kpi
                      label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                      value={selectionOverallScore == null ? "—" : fmt(selectionOverallScore)}
                      sub={isSingle ? "Unit overall score" : "Score from summed selection raws"}
                      accent
                      testId="ov-det-kpi-sel-score"
                      formula={convictionSelectionScoreFormula({
                        isSingle,
                        ...periodCtx,
                        score: selectionOverallScore,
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
                                {" · rate rank "}
                                <RankMoveMark value={signalUnitRateMove} />
                              </>
                            )}
                          </span>
                        )}
                        testId="ov-det-kpi-sel-rank"
                        formula={convictionRankFormula({
                          ...periodCtx,
                          rank: singleUnitRank,
                          poolSize,
                          rangeRank: signalUnitRrank,
                          rangeName: rankSignalRow?.range,
                          rateMove: signalUnitRateMove,
                        })}
                      />
                    ) : selectedUnitCount > 1 && signalBestRank != null && signalWorstRank != null ? (
                      <Kpi
                        label="Best / worst rank"
                        value={`#${signalBestRank} — #${signalWorstRank}`}
                        sub="Statewide positions in selection"
                        testId="ov-det-kpi-sel-best-worst-rank"
                        formula={convictionBestWorstRankFormula({
                          ...periodCtx,
                          bestRank: signalBestRank,
                          worstRank: signalWorstRank,
                          scoredCount: scoredSelectedRows.length,
                        })}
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
                        testId="ov-det-kpi-sel-units-improved"
                        hoverUnits={unitsImprovedList}
                        hoverTitle="Unit Improved · Selection"
                        formula={convictionUnitsImprovedFormula({
                          scope: "selection",
                          ...periodCtx,
                          improvedCount: k.units_improved,
                          scoredCount: k.scored_unit_count,
                          mhScore: k.maharashtra_overall_score ?? sk.maharashtra_overall_score,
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
                  domain="conviction"
              />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
                scoreDomain="conviction"
                rows={rangeDashRows.length ? rangeDashRows : dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={selectedRangeList(f)}
                maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                maharashtraRate={sk.latest_rate ?? d.state_rate ?? null}
                maharashtraChange={sk.improvement ?? null}
                compareMode={showBaseCompare && f.base !== f.latest}
                periodLabel={showBaseCompare && f.base && f.latest ? `${f.base} → ${f.latest}` : (f.latest || f.base || "")}
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
                buildExplain={(ctx) => buildConvictionHierarchyExplain({
                  ...ctx,
                  maharashtraScore: sk.maharashtra_overall_score ?? k.maharashtra_overall_score,
                  maharashtraRate: sk.latest_rate ?? d.state_rate ?? null,
                  maharashtraChange: sk.improvement ?? null,
                })}
              />

              <Panel
                title={
                  <OverviewChartTitle
                    title={rateChartTitle}
                    explain={rateTrendExplain}
                    testId="ov-det-chart-rates-info"
                  />
                }
                subtitle={rateSubtitle}
                right={trendGranControl}
                testId="ov-det-chart-rates"
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend} margin={{ top: 22, right: 36, left: 4, bottom: 8 }}>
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
            </div>

            {includedRows(dashRows).length > 0 && (
              <div className="mt-4" data-testid="ov-det-conviction-unit-charts">
                <ChartsPanel
                  domain="conviction"
                  rows={includedRows(dashRows)}
                  rangeRows={includedRows(rangeDashRows.length ? rangeDashRows : dashRows)}
                  onSelectUnit={onToggleUnit}
                  filterLabel={showBaseCompare ? `${f.type} · ${f.base} → ${f.latest}` : `${f.type} · ${f.latest || f.base}`}
                  maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                  maharashtraRate={sk.latest_rate ?? d.state_rate ?? k.latest_rate ?? null}
                  maharashtraChange={sk.improvement ?? k.improvement ?? null}
                  compareMode={showBaseCompare}
                  testId="ov-det-chart-panel-conviction"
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
