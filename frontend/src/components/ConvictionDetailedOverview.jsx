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
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds, sliceTrendByWindow } from "@/lib/periodFilters";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { includedRows, unitsAboveOverallScore } from "@/lib/kpiUnits";
import { steppedPctYDomain } from "@/lib/pctYDomain";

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
  const hasOverlaySeries = trendSeries.length > 0;
  const hasRangeSeries = trendSeries.some((s) => s.kind === "range");
  const hasUnitSeries = trendSeries.some((s) => s.kind === "unit");
  const seriesKeys = trendSeries.map((s) => s.key);
  const filterBase = f.base || d?.base;
  const filterLatest = f.latest || d?.latest;
  const monthlyTrendFull = (monthlyTrendRows.length ? monthlyTrendRows : (d?.unit_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  // Base vs Latest: zoom X-axis to the compare window.
  // Selected Period: keep the full monthly/quarterly series and shade the chosen period
  // (same pattern as 60-90 Within-Time Filing Trend).
  const monthlyTrend = showBaseCompare
    ? sliceTrendByWindow(monthlyTrendFull, filterBase, filterLatest)
    : monthlyTrendFull;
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
  const trendAxis = {
    interval: 0,
    angle: isQuarterly ? -25 : -45,
    textAnchor: "end",
    height: isQuarterly ? 48 : 58,
    tick: { fill: EXEC.tick, fontSize: 11 },
    minTickGap: 0,
  };
  const trendRates = trend.flatMap((p) => {
    const vals = hasOverlaySeries ? [p.state_rate] : [p.rate, p.state_rate];
    for (const key of seriesKeys) vals.push(p[key]);
    return vals;
  }).filter((v) => v != null && !Number.isNaN(v));
  const rateYDomain = steppedPctYDomain(trendRates.length ? Math.max(...trendRates) : 0);
  const rateLineName = isAll ? "Maharashtra" : isSingle ? "Selected unit" : "Selected units";
  const rateChartTitle = !hasOverlaySeries && isAll
    ? "Conviction rate trend"
    : hasRangeSeries && hasUnitSeries
      ? "Unit, Range And Maharashtra Conviction Rates"
      : hasRangeSeries
        ? "Range And Maharashtra Conviction Rates"
        : "Unit And Maharashtra Conviction Rates";
  const shadeNote = showBaseCompare ? "shaded = Base / Latest" : "shaded = Selected";
  const periodNote = showBaseCompare && filterBase && filterLatest && filterBase !== filterLatest
    ? `${filterBase} → ${filterLatest}`
    : (filterLatest || filterBase || null);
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
                    formula={{
                      description: showBaseCompare
                        ? "Statewide latest-period trial cases (large) vs base-period trial cases (subtitle)."
                        : "Statewide trial cases for the selected period.",
                      expression: showBaseCompare ? "Latest Σ trial · Base Σ trial" : "Σ trial",
                      example: showBaseCompare
                        ? `Latest ${fmtInt(sk.latest_trials)} · Base ${fmtInt(sk.base_trials)}`
                        : `${fmtInt(sk.latest_trials)}`,
                    }}
                  />
                  <Kpi
                    label="Convicted cases"
                    value={fmtInt(sk.latest_convicted)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_convicted)}` : undefined}
                    tone="latest"
                    testId="ov-det-kpi-state-convicted"
                    formula={{
                      description: showBaseCompare
                        ? "Statewide latest-period convicted cases (large) vs base-period convicted cases (subtitle)."
                        : "Statewide convicted cases for the selected period.",
                      expression: showBaseCompare ? "Latest Σ convicted · Base Σ convicted" : "Σ convicted",
                      example: showBaseCompare
                        ? `Latest ${fmtInt(sk.latest_convicted)} · Base ${fmtInt(sk.base_convicted)}`
                        : `${fmtInt(sk.latest_convicted)}`,
                    }}
                  />
                  <Kpi
                    label="Statewide Conviction Rate"
                    value={`${fmt(sk.latest_rate)}%`}
                    sub={showBaseCompare ? `Base period ${fmt(sk.base_rate)}%` : undefined}
                    accent
                    tone="latest"
                    testId="ov-det-kpi-state-rate"
                    formula={{
                      description: showBaseCompare
                        ? "Statewide latest-period conviction rate (large) vs base-period rate (subtitle). Rate = convicted ÷ trial × 100."
                        : "Statewide conviction rate for the selected period. Rate = convicted ÷ trial × 100.",
                      expression: showBaseCompare
                        ? "Latest (Convicted ÷ Trial) × 100 · Base (Convicted ÷ Trial) × 100"
                        : "(Convicted ÷ Trial) × 100",
                      example: showBaseCompare
                        ? `Latest ${fmt(sk.latest_rate)}% (${fmtInt(sk.latest_convicted)} ÷ ${fmtInt(sk.latest_trials)}) · Base ${fmt(sk.base_rate)}% (${fmtInt(sk.base_convicted)} ÷ ${fmtInt(sk.base_trials)})`
                        : `${fmt(sk.latest_rate)}% (${fmtInt(sk.latest_convicted)} ÷ ${fmtInt(sk.latest_trials)})`,
                    }}
                  />
                  {showBaseCompare ? (
                  <Kpi
                    label="Change in conviction rate"
                    value={<Delta value={sk.improvement} />}
                    sub="Statewide change vs base"
                    testId="ov-det-kpi-state-change"
                    formula={{
                      description: "Statewide latest rate minus base rate. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change).",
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
                      testId="ov-det-kpi-state-best-unit"
                      formula={{
                        description: "Unit with the highest conviction rate in the selected period (statewide).",
                        expression: "argmax(unit conviction rate)",
                        example: stateBestLowest.best
                          ? `${stateBestLowest.best.unit} · ${fmt(stateBestLowest.best.latest_rate)}%`
                          : "No units with rate",
                      }}
                    />
                    <Kpi
                      label="Lowest Unit"
                      value={<UnitNameValue name={stateBestLowest.lowest?.unit} />}
                      sub={unitRateSub(stateBestLowest.lowest)}
                      testId="ov-det-kpi-state-lowest-unit"
                      formula={{
                        description: "Unit with the lowest conviction rate in the selected period (statewide).",
                        expression: "argmin(unit conviction rate)",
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
                    testId="ov-det-kpi-state-mh-score"
                    formula={{
                      description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected court type and Base→Latest window.",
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
                    testId="ov-det-kpi-state-units-improved"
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
                      label="Trial cases"
                      value={fmtInt(k.latest_trials)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_trials)}` : undefined}
                      tone="latest"
                      testId="ov-det-kpi-sel-trials"
                      formula={{
                        description: showBaseCompare
                          ? "Latest-period trial cases (large) vs base-period trial cases (subtitle) for the current unit/range selection."
                          : "Trial cases for the selected period and unit/range selection.",
                        expression: showBaseCompare ? "Latest Σ trial · Base Σ trial" : "Σ trial",
                        example: showBaseCompare
                          ? `Latest ${fmtInt(k.latest_trials)} · Base ${fmtInt(k.base_trials)}`
                          : `${fmtInt(k.latest_trials)}`,
                      }}
                    />
                    <Kpi
                      label="Convicted cases"
                      value={fmtInt(k.latest_convicted)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_convicted)}` : undefined}
                      tone="latest"
                      testId="ov-det-kpi-sel-convicted"
                      formula={{
                        description: showBaseCompare
                          ? "Latest-period convicted cases (large) vs base-period convicted cases (subtitle) for the current unit/range selection."
                          : "Convicted cases for the selected period and unit/range selection.",
                        expression: showBaseCompare ? "Latest Σ convicted · Base Σ convicted" : "Σ convicted",
                        example: showBaseCompare
                          ? `Latest ${fmtInt(k.latest_convicted)} · Base ${fmtInt(k.base_convicted)}`
                          : `${fmtInt(k.latest_convicted)}`,
                      }}
                    />
                    <Kpi
                      label={isSingle ? "Unit conviction rate" : "Selection conviction rate"}
                      value={`${fmt(k.latest_rate)}%`}
                      sub={showBaseCompare ? `Base period ${fmt(k.base_rate)}%` : undefined}
                      accent
                      tone="latest"
                      testId="ov-det-kpi-sel-rate"
                      formula={{
                        description: showBaseCompare
                          ? "Selection latest-period conviction rate (large) vs base-period rate (subtitle). Rate = convicted ÷ trial × 100."
                          : "Selection conviction rate for the selected period. Rate = convicted ÷ trial × 100.",
                        expression: showBaseCompare
                          ? "Latest (Convicted ÷ Trial) × 100 · Base (Convicted ÷ Trial) × 100"
                          : "(Convicted ÷ Trial) × 100",
                        example: showBaseCompare
                          ? `Latest ${fmt(k.latest_rate)}% (${fmtInt(k.latest_convicted)} ÷ ${fmtInt(k.latest_trials)}) · Base ${fmt(k.base_rate)}% (${fmtInt(k.base_convicted)} ÷ ${fmtInt(k.base_trials)})`
                          : `${fmt(k.latest_rate)}% (${fmtInt(k.latest_convicted)} ÷ ${fmtInt(k.latest_trials)})`,
                      }}
                    />
                    {showBaseCompare ? (
                    <Kpi
                      label="Change in conviction rate"
                      value={<Delta value={k.improvement} />}
                      sub={`Gap to state ${k.gap_to_state == null ? "—" : `${k.gap_to_state >= 0 ? "+" : ""}${fmt(k.gap_to_state)} pp`}`}
                      testId="ov-det-kpi-sel-change"
                      formula={{
                        description: "Selection latest rate minus base rate. Subtitle is selection latest minus statewide latest. pp = percentage points.",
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
                        testId="ov-det-kpi-sel-best-unit"
                        formula={{
                          description: "Unit with the highest conviction rate in the selected period within the current selection.",
                          expression: "argmax(unit conviction rate in selection)",
                          example: selectionBestLowest.best
                            ? `${selectionBestLowest.best.unit} · ${fmt(selectionBestLowest.best.latest_rate)}%`
                            : "No units with rate",
                        }}
                      />
                      <Kpi
                        label="Lowest Unit"
                        value={<UnitNameValue name={selectionBestLowest.lowest?.unit} />}
                        sub={unitRateSub(selectionBestLowest.lowest)}
                        testId="ov-det-kpi-sel-lowest-unit"
                        formula={{
                          description: "Unit with the lowest conviction rate in the selected period within the current selection.",
                          expression: "argmin(unit conviction rate in selection)",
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
                      testId="ov-det-kpi-sel-score"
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
                        testId="ov-det-kpi-sel-rank"
                        formula={{
                          description: "Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in conviction-rate rank vs the base period.",
                          expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
                          example: `#${singleUnitRank} of ${fmtInt(poolSize)}${signalUnitRrank != null ? ` · #${signalUnitRrank} in ${rankSignalRow?.range}` : ""}${signalUnitRateMove == null ? "" : ` · rate rank ${signalUnitRateMove > 0 ? `▲${signalUnitRateMove}` : signalUnitRateMove < 0 ? `▼${-signalUnitRateMove}` : "="}`}`,
                        }}
                      />
                    ) : selectedUnitCount > 1 && signalBestRank != null && signalWorstRank != null ? (
                      <Kpi
                        label="Best / worst rank"
                        value={`#${signalBestRank} — #${signalWorstRank}`}
                        sub="Statewide positions in selection"
                        testId="ov-det-kpi-sel-best-worst-rank"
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
                        testId="ov-det-kpi-sel-units-improved"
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
                maharashtraChange={sk.improvement ?? null}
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
            </div>

            {includedRows(dashRows).length > 0 && (
              <div className="mt-4" data-testid="ov-det-conviction-unit-charts">
                <ChartsPanel
                  domain="conviction"
                  rows={includedRows(dashRows)}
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
