import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceArea,
} from "recharts";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import FilterBar from "@/components/FilterBar";
import PillSwitch from "@/components/PillSwitch";
import PeriodShadeBands from "@/components/PeriodShadeBands";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import ChartsPanel from "@/components/ChartsPanel";
import TrainingUnitLevelCharts from "@/components/TrainingUnitLevelCharts";
import TrainingVsFiringScatterChart from "@/components/TrainingVsFiringScatterChart";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, toProperCase } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds, shortPeriod } from "@/lib/periodFilters";
import { rangeCohortParams, selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import {
  buildCumulativeTrainingTrend,
  countUnitsOnTrack,
  trainingFyLabel,
  trainingPeriodTargetPct,
  trainingPeriodTargetSub,
} from "@/lib/trainingForm";
import {
  buildTrainingHierarchyExplain,
  buildTrainingTrendExplain,
  buildTrainingVsFiringScatterExplain,
  trainingAboveStateFormula,
  trainingBestLowestFormula,
  trainingBestUnitFormula,
  trainingBestWorstRankFormula,
  trainingCombinedRateFormula,
  trainingCountFormula,
  trainingGapFormula,
  trainingMhScoreFormula,
  trainingOnTrackFormula,
  trainingRankFormula,
  trainingRateFormula,
  trainingSelectionScoreFormula,
  trainingStillFormula,
  trainingTargetFormula,
  trainingWeightedScoreFormula,
} from "@/lib/trainingExplain";
import { includedRows, unitNamesFromRows, unitsAboveOverallScore } from "@/lib/kpiUnits";
import { steppedPctYDomain } from "@/lib/pctYDomain";

function OverviewChartTitle({ title, explain, testId }) {
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{toProperCase(title)}</span>
      {explain ? <ChartExplainButton explain={explain} testId={testId} /> : null}
    </span>
  );
}

const TREND_MODE_OPTS = [
  { id: "cumulative", label: "Cumulative" },
  { id: "monthly", label: "Monthly" },
];

const TREND_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

const EXEC = {
  line: "#0F3D5E",
  stateLine: "#E07B12",
  stateDash: "3 4",
  targetLine: "#178A3C",
  targetDash: "6 4",
  grid: "#E8EEF2",
  tick: "#475569",
  noDataFill: "rgba(138,150,165,.12)",
  selectedFill: "rgba(18,56,92,.07)",
};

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

function rankWithinRange(rows, row) {
  if (!row?.range || row.rank == null) return null;
  const peers = rows
    .filter((r) => r.range === row.range && r.rank != null)
    .sort((a, b) => a.rank - b.rank);
  const idx = peers.findIndex((r) => r.unit === row.unit);
  return idx >= 0 ? idx + 1 : null;
}

/** Places gained/lost in completion-rate rank (higher is better). Positive = improved. */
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

const KpiRowLabel = ({ children }) => (
  <div className="flex items-center gap-2 mb-2">
    <span className="text-[11px] uppercase tracking-[0.16em] font-bold text-slate-500">{children}</span>
    <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent" />
  </div>
);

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

function filterParam(v) {
  if (Array.isArray(v)) return v.length ? v.join(",") : "All";
  return v && v !== "All" ? v : "All";
}

const initialFilters = (m) => ({
  type: (m.types || []).includes("Training") ? "Training" : m.types[m.types.length - 1],
  unit: [],
  base: m.default_base,
  latest: m.default_latest,
  range: [],
  category: "All",
  period_grain: m.default_period_grain || "monthly",
  comparison: "base_vs_latest",
});

export default function TrainingDetailedOverview() {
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
  const [trendMode, setTrendMode] = useState("cumulative");
  const [trendGran, setTrendGran] = useState("monthly");
  const [chartGroupBy, setChartGroupBy] = useState("range");

  const onToggleRange = useCallback((rangeName) => {
    setF((prev) => toggleRangeFilter(prev, rangeName, meta));
  }, [meta]);

  const onToggleUnit = useCallback((unitName) => {
    setF((prev) => toggleUnitFilter(prev, unitName, meta));
  }, [meta]);

  useEffect(() => {
    api("get", "/meta", { params: { domain: "training" } })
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
    const firing = f.type === "Firing";
    const filterParams = {
      type: f.type || "Training",
      unit: filterParam(f.unit),
      base: f.base,
      latest: f.latest,
      range: filterParam(f.range),
      category: f.category || "All",
      grain: firing ? "ytd" : (f.period_grain || meta.default_period_grain || "monthly"),
    };
    const monthlyPeriods = meta.period_grains?.monthly?.periods || meta.periods || [];
    const monthlyWin = defaultPeriodWindow(monthlyPeriods, "monthly");
    const trendParams = firing ? null : {
      ...filterParams,
      grain: "monthly",
      base: monthlyWin.base || f.base,
      latest: monthlyPeriods[monthlyPeriods.length - 1] || f.latest,
    };
    const dashParams = {
      domain: "training",
      type: f.type || "Training",
      ...filterParams,
    };
    const calls = [
      api("get", "/training/detailed", { params: filterParams }),
      api("get", "/dashboard", { params: dashParams }),
      api("get", "/dashboard", { params: { ...dashParams, ...rangeCohortParams(filterParams, f.unit) } }),
    ];
    if (trendParams) calls.push(api("get", "/training/detailed", { params: trendParams }));
    Promise.all(calls)
      .then(([res, dash, rangeDash, trendRes]) => {
        setPayload(res);
        setDashRows(dash?.rows || []);
        setRangeDashRows(rangeDash?.rows || []);
        const detail = (trendRes || res)?.detailed || {};
        setMonthlyTrendRows(detail.unit_trend || []);
        setTrendSeriesMeta(detail.trend_series || res?.detailed?.trend_series || []);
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

  if (error) return <div className="text-rose-700 text-sm" data-testid="training-detailed-error">{error}</div>;
  if (!meta || !f) {
    return <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading overview…</div>;
  }

  const d = payload?.detailed;
  const k = d?.kpis || {};
  const firing = f.type === "Firing" || d?.firing;
  const mode = d?.selection_mode || (d?.unit === "All" ? "all" : "single");
  const isAll = mode === "all";
  const isSingle = mode === "single";
  const showBaseCompare = f?.comparison !== "selected";
  const showSelection = hasUnitOrRangeSelection(f);
  const sk = d?.state_kpis || (isAll || !showSelection ? k : null) || {};
  const trendSeries = (trendSeriesMeta.length ? trendSeriesMeta : (d?.trend_series || []))
    .filter((s) => s?.key);
  const hasOverlaySeries = trendSeries.length > 0;
  const hasRangeSeries = trendSeries.some((s) => s.kind === "range");
  const hasUnitSeries = trendSeries.some((s) => s.kind === "unit");
  const seriesKeys = trendSeries.map((s) => s.key);
  const monthlyTrend = (monthlyTrendRows.length ? monthlyTrendRows : (d?.unit_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  const isCumulative = !firing && trendMode === "cumulative";
  const isQuarterly = !isCumulative && trendGran === "quarterly";
  const cumulativeTrend = firing ? [] : buildCumulativeTrainingTrend(monthlyTrend, seriesKeys);
  const trend = isCumulative
    ? cumulativeTrend
    : (isQuarterly ? aggregateTrendByQuarter(monthlyTrend, seriesKeys) : monthlyTrend);
  const baseShade = shadeBounds(
    trend.map((p) => p.label || p.period),
    f.base || d?.base,
    { shorten: false },
  );
  const latestShade = shadeBounds(
    trend.map((p) => p.label || p.period),
    f.latest || d?.latest,
    { shorten: false },
  );
  const noDataLabels = isCumulative
    ? trend.filter((p) => p._no_data).map((p) => p.month_abbr || p.label || p.period)
    : [];
  const noDataShade = noDataLabels.length
    ? { x1: noDataLabels[0], x2: noDataLabels[noDataLabels.length - 1] }
    : null;
  const selectedCumShade = (() => {
    if (!isCumulative) return null;
    const base = f.base || d?.base;
    const latest = f.latest || d?.latest;
    if (!base || !latest) return null;
    const idxBase = trend.findIndex((p) => (p.period || p.label) === base);
    const idxLatest = trend.findIndex((p) => (p.period || p.label) === latest);
    if (idxBase < 0 || idxLatest < 0) return null;
    const a = Math.min(idxBase, idxLatest);
    const b = Math.max(idxBase, idxLatest);
    return {
      x1: trend[a].month_abbr || trend[a].label || trend[a].period,
      x2: trend[b].month_abbr || trend[b].label || trend[b].period,
    };
  })();
  const selectedShade = (!isCumulative && !showBaseCompare)
    ? shadeBounds(
      trend.map((p) => p.label || p.period),
      f.latest || f.base || d?.latest || d?.base,
      { shorten: false },
    )
    : null;
  const periodBands = isCumulative ? null : (
    <PeriodShadeBands
      baseShade={baseShade}
      latestShade={latestShade}
      selectedShade={selectedShade}
    />
  );
  const periodCtx = {
    showBaseCompare,
    base: f.base || d?.base,
    latest: f.latest || d?.latest,
  };
  const trendAxis = {
    interval: 0,
    angle: isCumulative ? 0 : (isQuarterly ? -25 : -45),
    textAnchor: isCumulative ? "middle" : "end",
    height: isCumulative ? 28 : (isQuarterly ? 48 : 58),
    tick: { fill: EXEC.tick, fontSize: 11 },
    minTickGap: 0,
  };
  const trendRates = trend.flatMap((p) => {
    const vals = isCumulative
      ? [p.state_rate, p.target, ...(hasOverlaySeries ? [] : [p.rate])]
      : (hasOverlaySeries ? [p.state_rate] : [p.rate, p.state_rate]);
    for (const key of seriesKeys) vals.push(p[key]);
    return vals;
  }).filter((v) => v != null && !Number.isNaN(v));
  const rateYDomain = steppedPctYDomain(trendRates.length ? Math.max(...trendRates) : 0);
  const rateLineName = isAll ? "Maharashtra" : isSingle ? "Selected unit" : "Selection";
  const fyLabel = trainingFyLabel(f.latest || d?.latest || trend[trend.length - 1]?.period);
  const rateChartTitle = firing
    ? "Completion % by unit"
    : isCumulative
      ? "Cumulative % trained vs target"
      : (!hasOverlaySeries && isAll
        ? "Maharashtra Training Rate"
        : hasRangeSeries && hasUnitSeries
          ? "Unit, Range And Maharashtra Training Rates"
          : hasRangeSeries
            ? "Range And Maharashtra Training Rates"
            : hasOverlaySeries
              ? "Unit And Maharashtra Training Rates"
              : "Training rate");
  const rateSubtitle = firing
    ? f.latest
    : isCumulative
      ? [
        `Apr → month${fyLabel ? `, ${fyLabel}` : ""}`,
        hasOverlaySeries
          ? "units (solid), ranges (dashed), Maharashtra"
          : "select ranges or units to add lines",
        "Apr–May: no data",
      ].join(" · ")
      : (hasOverlaySeries
        ? (isQuarterly
          ? `Quarterly trend for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`
          : `Every available month for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`)
        : (isQuarterly
          ? (isAll ? "Quarterly statewide attendances ÷ approved strength · shaded = Base / Latest" : "Quarterly trend for the current selection · shaded = Base / Latest")
          : (isAll ? "Every available month statewide · shaded = Base / Latest" : "Monthly attendances ÷ approved strength · shaded = Base / Latest")));
  const rateExplain = firing
    ? null
    : buildTrainingTrendExplain({
      title: rateChartTitle,
      isCumulative,
      grainLabel: isQuarterly ? "Quarterly" : "Monthly",
      ...periodCtx,
      hasOverlaySeries,
      hasUnitSeries,
      hasRangeSeries,
      fyLabel,
      targetPct: trainingPeriodTargetPct(f.latest, { comparison: f.comparison, grain: f.period_grain || "monthly" }),
      mhLatestRate: sk.latest_rate ?? k.latest_rate,
      dataMax: trendRates.length ? Math.max(...trendRates) : 0,
    });
  const scatterExplain = buildTrainingVsFiringScatterExplain({
    ...periodCtx,
    trainingPeriodLabel: (() => {
      const b = shortPeriod(f.base);
      const l = shortPeriod(f.latest);
      if (b && l && f.base !== f.latest) {
        const bm = String(f.base || "").match(/^([A-Za-z]{3})/);
        const lm = String(f.latest || "").match(/^([A-Za-z]{3})/);
        if (bm && lm) return `${bm[1]}–${lm[1]}`;
        return `${b} → ${l}`;
      }
      return l || b || "";
    })(),
    mhTrainingRate: sk.training_rate ?? sk.latest_rate ?? k.training_rate ?? k.latest_rate,
    mhFiringRate: sk.firing_rate ?? k.firing_rate,
  });
  const scoredState = fmtInt(sk.scored_unit_count);
  const scoredSel = fmtInt(k.scored_unit_count);
  const topState = sk.top_unit ? `#1 ${sk.top_unit}` : "";
  const topSel = k.top_unit ? `#1 ${k.top_unit}` : "";
  const combined = f.type === "Combined" || d?.combined;
  const targetOpts = { comparison: f.comparison, grain: f.period_grain || "monthly" };
  const targetPct = trainingPeriodTargetPct(f.latest, targetOpts);
  const gapState = (sk.latest_rate != null && targetPct != null) ? (sk.latest_rate - targetPct) : null;
  const gapSel = (k.latest_rate != null && targetPct != null) ? (k.latest_rate - targetPct) : null;
  const stillToTrainState = (sk.latest_den != null && sk.latest_num != null && targetPct != null)
    ? Math.max(0, Math.round((targetPct / 100) * sk.latest_den - sk.latest_num))
    : null;
  const stillToTrainSel = (k.latest_den != null && k.latest_num != null && targetPct != null)
    ? Math.max(0, Math.round((targetPct / 100) * k.latest_den - k.latest_num))
    : null;
  const selectedRows = includedRows(dashRows);
  const onTrackState = countUnitsOnTrack(dashRows.length ? dashRows : [], targetPct);
  const onTrackSel = countUnitsOnTrack(selectedRows.length ? selectedRows : [], targetPct);
  const targetSub = trainingPeriodTargetSub(f.latest, targetPct, targetOpts);
  const firingPoolState = (dashRows || []).filter((r) => r?.latest_rate != null);
  const firingPoolSel = selectedRows.filter((r) => r?.latest_rate != null);
  const firingRankedState = [...firingPoolState].sort((a, b) => (b.latest_rate || 0) - (a.latest_rate || 0));
  const firingRankedSel = [...firingPoolSel].sort((a, b) => (b.latest_rate || 0) - (a.latest_rate || 0));
  const firingBestState = firingRankedState[0] || null;
  const firingWorstState = firingRankedState.length ? firingRankedState[firingRankedState.length - 1] : null;
  const firingBestSel = firingRankedSel[0] || null;
  const firingWorstSel = firingRankedSel.length ? firingRankedSel[firingRankedSel.length - 1] : null;
  const firingStillState = (sk.latest_den != null && sk.latest_num != null)
    ? Math.max(0, Math.round(sk.latest_den - sk.latest_num))
    : (sk.latest_beyond ?? null);
  const firingStillSel = (k.latest_den != null && k.latest_num != null)
    ? Math.max(0, Math.round(k.latest_den - k.latest_num))
    : (k.latest_beyond ?? null);
  const firingAboveStateList = unitNamesFromRows(
    firingPoolState,
    (r) => sk.latest_rate != null && Number(r.latest_rate) > Number(sk.latest_rate),
  );
  const firingAboveSelList = unitNamesFromRows(
    firingPoolSel,
    (r) => k.latest_rate != null && Number(r.latest_rate) > Number(k.latest_rate),
  );
  const tw = Math.round(((payload?.detailed?.training_weight ?? 0.5) * 100));
  const fw = Math.round(((payload?.detailed?.firing_weight ?? (1 - (payload?.detailed?.training_weight ?? 0.5))) * 100));
  const combinedAboveState = sk.units_above_state;
  const combinedAboveSel = k.units_above_state;
  const combinedAboveStateList = Array.isArray(sk.units_above_state_names) && sk.units_above_state_names.length
    ? sk.units_above_state_names
    : unitsAboveOverallScore(dashRows, sk.maharashtra_overall_score);
  const combinedAboveSelList = Array.isArray(k.units_above_state_names) && k.units_above_state_names.length
    ? k.units_above_state_names
    : unitsAboveOverallScore(selectedRows, sk.maharashtra_overall_score ?? k.maharashtra_overall_score);
  const onTrackStateList = unitNamesFromRows(
    dashRows,
    (r) => targetPct != null && r.latest_rate != null && Number(r.latest_rate) >= Number(targetPct),
  );
  const onTrackSelList = unitNamesFromRows(
    selectedRows,
    (r) => targetPct != null && r.latest_rate != null && Number(r.latest_rate) >= Number(targetPct),
  );
  const selectedUnits = selectedFilterValues(f?.unit);
  const selectedUnitCount = selectedUnits.length;
  const poolSize = dashRows.filter((r) => r?.rank != null).length || sk.scored_unit_count || 0;
  const scoredSelectedRows = selectedRows.filter((r) => r?.rank != null);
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
      names = "Selection";
    }
    return `Selection · ${fmtInt(count)} · ${names}`;
  })();
  const firePeriodLabel = payload?.detailed?.firing_period || "YTD";
  const kpiGridClass = "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-7 gap-3 items-stretch [&>*]:min-w-0 [&>*]:h-full";

  const selectionSignalKpi = (() => {
    if (selectedUnitCount === 1 && singleUnitRank != null) {
      return (
        <Kpi
          testId="training-ov-sel-rank"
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
          formula={trainingRankFormula({
            ...periodCtx,
            rank: singleUnitRank,
            poolSize,
            rangeRank: signalUnitRrank,
            rangeName: rankSignalRow?.range,
            rateMove: signalUnitRateMove,
          })}
        />
      );
    }
    if (selectedUnitCount > 1 && signalBestRank != null && signalWorstRank != null) {
      return (
        <Kpi
          testId="training-ov-sel-best-worst-rank"
          label="Best / worst rank"
          value={`#${signalBestRank} — #${signalWorstRank}`}
          sub="Statewide positions in selection"
          formula={trainingBestWorstRankFormula({
            ...periodCtx,
            bestRank: signalBestRank,
            worstRank: signalWorstRank,
            scoredCount: scoredSelectedRows.length,
          })}
        />
      );
    }
    if (firing) {
      return (
        <Kpi
          testId="training-ov-sel-above-state"
          label="Units Above State Rate"
          value={`${fmtInt(firingAboveSelList.length)} / ${fmtInt(firingPoolSel.length)}`}
          sub="% completed higher than Maharashtra"
          hoverUnits={firingAboveSelList}
          hoverTitle="Units Above State Rate · Selection"
          formula={trainingAboveStateFormula({
            scope: "selection",
            mode: "firing",
            ...periodCtx,
            aboveCount: firingAboveSelList.length,
            pool: firingPoolSel.length,
            benchmark: k.latest_rate,
          })}
        />
      );
    }
    if (combined) {
      return (
        <Kpi
          testId="training-ov-sel-above-state"
          label="Units Above State Rate"
          value={`${fmtInt(combinedAboveSel)} / ${fmtInt(k.scored_unit_count)}`}
          sub="Combined score higher than Maharashtra"
          hoverUnits={combinedAboveSelList}
          hoverTitle="Units Above State Rate · Selection"
          formula={trainingAboveStateFormula({
            scope: "selection",
            mode: "combined",
            ...periodCtx,
            aboveCount: combinedAboveSel,
            pool: k.scored_unit_count,
            benchmark: sk.maharashtra_overall_score ?? k.maharashtra_overall_score,
          })}
        />
      );
    }
    return (
      <Kpi
        testId="training-ov-sel-on-track"
        label="Units on track"
        value={`${fmtInt(onTrackSel.onTrack)} / ${fmtInt(onTrackSel.pool)}`}
        sub="At or above the period target"
        hoverUnits={onTrackSelList}
        hoverTitle="Units on track · Selection"
        formula={trainingOnTrackFormula({
          scope: "selection",
          ...periodCtx,
          onTrack: onTrackSel.onTrack,
          pool: onTrackSel.pool,
          targetPct,
        })}
      />
    );
  })();

  return (
    <div data-testid="training-detailed-overview">
      <FilterBar
        meta={meta}
        f={f}
        set={setF}
        onReset={() => setF(initialFilters(meta))}
        unitCategories={unitCategories}
        embedded
      />
      {loading && !d ? (
        <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating…</div>
      ) : (
        <>
          <div className="mt-4 space-y-4" data-testid="training-overview-kpis">
            <div>
              {showSelection && <KpiRowLabel>Statewide</KpiRowLabel>}
              <div className={kpiGridClass}>
                {firing ? (
                  <>
                    <Kpi
                      testId="training-ov-state-officers"
                      tone="latest"
                      label="Total Officers and Men"
                      value={fmtInt(sk.latest_den)}
                      sub={f.latest}
                      formula={trainingCountFormula({
                        metricLabel: "Total Officers and Men",
                        expressionKey: "officers and men",
                        ...periodCtx,
                        count: sk.latest_den,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-completed"
                      tone="latest"
                      label="Completed Firing"
                      value={fmtInt(sk.latest_num)}
                      sub={f.latest}
                      formula={trainingCountFormula({
                        metricLabel: "Completed Firing",
                        expressionKey: "completed firing",
                        ...periodCtx,
                        count: sk.latest_num,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-rate"
                      tone="latest"
                      label="% Firing Completed"
                      value={`${fmt(sk.latest_rate)}%`}
                      sub={f.latest}
                      accent
                      formula={trainingRateFormula({
                        mode: "firing",
                        ...periodCtx,
                        rate: sk.latest_rate,
                        num: sk.latest_num,
                        den: sk.latest_den,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-still"
                      label="Still to Complete"
                      value={fmtInt(firingStillState)}
                      sub="Annual target: 100% of officers and men"
                      formula={trainingStillFormula({
                        ...periodCtx,
                        still: firingStillState,
                        den: sk.latest_den,
                        num: sk.latest_num,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-best-lowest"
                      label="Best / Lowest unit"
                      value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{firingBestState?.unit || "—"}</span>}
                      sub={firingBestState
                        ? `${fmt(firingBestState.latest_rate)}% · lowest: ${firingWorstState?.unit || "—"} ${fmt(firingWorstState?.latest_rate)}%`
                        : f.latest}
                      formula={trainingBestLowestFormula({
                        ...periodCtx,
                        bestUnit: firingBestState?.unit,
                        bestRate: firingBestState?.latest_rate,
                        worstUnit: firingWorstState?.unit,
                        worstRate: firingWorstState?.latest_rate,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-score"
                      label="Maharashtra score"
                      value={fmt(sk.maharashtra_overall_score)}
                      sub={`${scoredState} scored${topState ? ` · ${topState}` : ""}`}
                      accent
                      formula={trainingMhScoreFormula({
                        mode: "firing",
                        ...periodCtx,
                        score: sk.maharashtra_overall_score,
                        scoredCount: sk.scored_unit_count,
                        topUnit: sk.top_unit,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-above-state"
                      label="Units Above State Rate"
                      value={`${fmtInt(firingAboveStateList.length)} / ${fmtInt(firingPoolState.length)}`}
                      sub="% completed higher than Maharashtra"
                      hoverUnits={firingAboveStateList}
                      hoverTitle="Units Above State Rate · Statewide"
                      formula={trainingAboveStateFormula({
                        mode: "firing",
                        ...periodCtx,
                        aboveCount: firingAboveStateList.length,
                        pool: firingPoolState.length,
                        benchmark: sk.latest_rate,
                      })}
                    />
                  </>
                ) : combined ? (
                  <>
                    <Kpi
                      testId="training-ov-state-train-pct"
                      tone="latest"
                      label="Training: % Trained"
                      value={`${fmt(sk.training_rate ?? sk.latest_rate)}%`}
                      sub={`${showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base)}${targetPct != null ? ` · target ${fmt(targetPct)}%` : ""}`}
                      formula={trainingCombinedRateFormula({
                        kind: "training",
                        ...periodCtx,
                        rate: sk.training_rate ?? sk.latest_rate,
                        targetPct,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-fire-pct"
                      tone="latest"
                      label="Firing: % Completed"
                      value={`${fmt(sk.firing_rate)}%`}
                      sub={firePeriodLabel}
                      accent
                      formula={trainingCombinedRateFormula({
                        kind: "firing",
                        ...periodCtx,
                        rate: sk.firing_rate,
                        firePeriodLabel,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-train-score"
                      label="Training Score"
                      value={fmt(sk.training_score)}
                      sub={`Weight ${tw}%`}
                      formula={trainingWeightedScoreFormula({
                        kind: "training",
                        ...periodCtx,
                        score: sk.training_score,
                        weightPct: tw,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-fire-score"
                      label="Firing Score"
                      value={fmt(sk.firing_score)}
                      sub={`Weight ${fw}%`}
                      formula={trainingWeightedScoreFormula({
                        kind: "firing",
                        ...periodCtx,
                        score: sk.firing_score,
                        weightPct: fw,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-score"
                      label="Maharashtra Combined Score"
                      value={fmt(sk.maharashtra_overall_score)}
                      sub={`${scoredState} scored`}
                      accent
                      formula={trainingMhScoreFormula({
                        mode: "combined",
                        ...periodCtx,
                        score: sk.maharashtra_overall_score,
                        scoredCount: sk.scored_unit_count,
                        topUnit: sk.top_unit,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-best-unit"
                      label="Best Unit"
                      value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{sk.top_unit || "—"}</span>}
                      sub={sk.top_overall_score != null ? `Combined ${fmt(sk.top_overall_score)}` : (topState || f.latest)}
                      formula={trainingBestUnitFormula({
                        ...periodCtx,
                        unit: sk.top_unit,
                        combinedScore: sk.top_overall_score,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-above-state"
                      label="Units Above State Rate"
                      value={`${fmtInt(combinedAboveState)} / ${fmtInt(sk.scored_unit_count)}`}
                      sub="Combined score higher than Maharashtra"
                      hoverUnits={combinedAboveStateList}
                      hoverTitle="Units Above State Rate · Statewide"
                      formula={trainingAboveStateFormula({
                        mode: "combined",
                        ...periodCtx,
                        aboveCount: combinedAboveState,
                        pool: sk.scored_unit_count,
                        benchmark: sk.maharashtra_overall_score,
                      })}
                    />
                  </>
                ) : (
                  <>
                    <Kpi
                      testId="training-ov-state-officers"
                      tone="latest"
                      label="Approved strength (Men)"
                      value={fmtInt(sk.latest_den)}
                      sub={f.latest}
                      formula={trainingCountFormula({
                        metricLabel: "Approved strength (Men)",
                        expressionKey: "approved strength (men)",
                        ...periodCtx,
                        count: sk.latest_den,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-completed"
                      tone="latest"
                      label="Completed Training"
                      value={fmtInt(sk.latest_num)}
                      sub={f.latest}
                      formula={trainingCountFormula({
                        metricLabel: "Completed Training",
                        expressionKey: "people trained (attendances)",
                        ...periodCtx,
                        count: sk.latest_num,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-rate"
                      tone="latest"
                      label="% Training Completed"
                      value={`${fmt(sk.latest_rate)}%`}
                      sub={f.latest}
                      accent
                      formula={trainingRateFormula({
                        mode: "training",
                        ...periodCtx,
                        rate: sk.latest_rate,
                        num: sk.latest_num,
                        den: sk.latest_den,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-target"
                      label="Target for this period"
                      value={targetPct == null ? "—" : `${fmt(targetPct)}%`}
                      sub={targetSub}
                      formula={trainingTargetFormula({
                        ...periodCtx,
                        targetPct,
                        targetSub,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-gap"
                      label="Gap to target"
                      value={<Delta value={gapState} />}
                      sub={stillToTrainState == null ? f.latest : `Still to train: ${fmtInt(stillToTrainState)}`}
                      formula={trainingGapFormula({
                        ...periodCtx,
                        gap: gapState,
                        stillToTrain: stillToTrainState,
                        rate: sk.latest_rate,
                        targetPct,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-score"
                      label="Maharashtra score"
                      value={fmt(sk.maharashtra_overall_score)}
                      sub={`${scoredState} scored${topState ? ` · ${topState}` : ""}`}
                      accent
                      formula={trainingMhScoreFormula({
                        mode: "training",
                        ...periodCtx,
                        score: sk.maharashtra_overall_score,
                        scoredCount: sk.scored_unit_count,
                        topUnit: sk.top_unit,
                      })}
                    />
                    <Kpi
                      testId="training-ov-state-on-track"
                      label="Units on track"
                      value={`${fmtInt(onTrackState.onTrack)} / ${fmtInt(onTrackState.pool)}`}
                      sub="At or above the period target"
                      hoverUnits={onTrackStateList}
                      hoverTitle="Units on track · Statewide"
                      formula={trainingOnTrackFormula({
                        ...periodCtx,
                        onTrack: onTrackState.onTrack,
                        pool: onTrackState.pool,
                        targetPct,
                      })}
                    />
                  </>
                )}
              </div>
            </div>

            {showSelection && (
              <div>
                <KpiRowLabel>{selectionHeader}</KpiRowLabel>
                <div className={kpiGridClass}>
                  {firing ? (
                    <>
                      <Kpi
                        testId="training-ov-sel-officers"
                        tone="latest"
                        label="Total Officers and Men"
                        value={fmtInt(k.latest_den)}
                        sub={f.latest}
                        formula={trainingCountFormula({
                          scope: "selection",
                          metricLabel: "Total Officers and Men",
                          expressionKey: "officers and men",
                          ...periodCtx,
                          count: k.latest_den,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-completed"
                        tone="latest"
                        label="Completed Firing"
                        value={fmtInt(k.latest_num)}
                        sub={f.latest}
                        formula={trainingCountFormula({
                          scope: "selection",
                          metricLabel: "Completed Firing",
                          expressionKey: "completed firing",
                          ...periodCtx,
                          count: k.latest_num,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-rate"
                        tone="latest"
                        label="% Firing Completed"
                        value={`${fmt(k.latest_rate)}%`}
                        sub={f.latest}
                        accent
                        formula={trainingRateFormula({
                          scope: "selection",
                          isSingle,
                          mode: "firing",
                          ...periodCtx,
                          rate: k.latest_rate,
                          num: k.latest_num,
                          den: k.latest_den,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-still"
                        label="Still to Complete"
                        value={fmtInt(firingStillSel)}
                        sub="Annual target: 100% of officers and men"
                        formula={trainingStillFormula({
                          scope: "selection",
                          ...periodCtx,
                          still: firingStillSel,
                          den: k.latest_den,
                          num: k.latest_num,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-best-lowest"
                        label="Best / Lowest unit"
                        value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{firingBestSel?.unit || "—"}</span>}
                        sub={firingBestSel
                          ? `${fmt(firingBestSel.latest_rate)}% · lowest: ${firingWorstSel?.unit || "—"} ${fmt(firingWorstSel?.latest_rate)}%`
                          : f.latest}
                        formula={trainingBestLowestFormula({
                          scope: "selection",
                          ...periodCtx,
                          bestUnit: firingBestSel?.unit,
                          bestRate: firingBestSel?.latest_rate,
                          worstUnit: firingWorstSel?.unit,
                          worstRate: firingWorstSel?.latest_rate,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-score"
                        label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                        value={fmt(k.selection_overall_score ?? k.selection_score)}
                        sub={isSingle ? "Unit overall score" : "Avg unit overall score · selection"}
                        accent
                        formula={trainingSelectionScoreFormula({
                          isSingle,
                          mode: "firing",
                          ...periodCtx,
                          score: k.selection_overall_score ?? k.selection_score,
                        })}
                      />
                      {selectionSignalKpi}
                    </>
                  ) : combined ? (
                    <>
                      <Kpi
                        testId="training-ov-sel-train-pct"
                        tone="latest"
                        label="Training: % Trained"
                        value={`${fmt(k.training_rate ?? k.latest_rate)}%`}
                        sub={`${showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base)}${targetPct != null ? ` · target ${fmt(targetPct)}%` : ""}`}
                        formula={trainingCombinedRateFormula({
                          scope: "selection",
                          kind: "training",
                          ...periodCtx,
                          rate: k.training_rate ?? k.latest_rate,
                          targetPct,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-fire-pct"
                        tone="latest"
                        label="Firing: % Completed"
                        value={`${fmt(k.firing_rate)}%`}
                        sub={firePeriodLabel}
                        accent
                        formula={trainingCombinedRateFormula({
                          scope: "selection",
                          kind: "firing",
                          ...periodCtx,
                          rate: k.firing_rate,
                          firePeriodLabel,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-train-score"
                        label="Training Score"
                        value={fmt(k.training_score)}
                        sub={`Weight ${tw}%`}
                        formula={trainingWeightedScoreFormula({
                          kind: "training",
                          ...periodCtx,
                          score: k.training_score,
                          weightPct: tw,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-fire-score"
                        label="Firing Score"
                        value={fmt(k.firing_score)}
                        sub={`Weight ${fw}%`}
                        formula={trainingWeightedScoreFormula({
                          kind: "firing",
                          ...periodCtx,
                          score: k.firing_score,
                          weightPct: fw,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-score"
                        label={isSingle ? "Unit Combined Score" : "Selection Combined Score"}
                        value={fmt(k.selection_overall_score)}
                        sub={isSingle ? "Unit combined score" : "Avg combined score · selection"}
                        accent
                        formula={trainingSelectionScoreFormula({
                          isSingle,
                          mode: "combined",
                          ...periodCtx,
                          score: k.selection_overall_score,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-best-unit"
                        label="Best Unit"
                        value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{k.top_unit || "—"}</span>}
                        sub={k.top_overall_score != null ? `Combined ${fmt(k.top_overall_score)}` : (topSel || f.latest)}
                        formula={trainingBestUnitFormula({
                          scope: "selection",
                          ...periodCtx,
                          unit: k.top_unit,
                          combinedScore: k.top_overall_score,
                        })}
                      />
                      {selectionSignalKpi}
                    </>
                  ) : (
                    <>
                      <Kpi
                        testId="training-ov-sel-officers"
                        tone="latest"
                        label="Approved strength (Men)"
                        value={fmtInt(k.latest_den)}
                        sub={f.latest}
                        formula={trainingCountFormula({
                          scope: "selection",
                          metricLabel: "Approved strength (Men)",
                          expressionKey: "approved strength (men)",
                          ...periodCtx,
                          count: k.latest_den,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-completed"
                        tone="latest"
                        label="Completed Training"
                        value={fmtInt(k.latest_num)}
                        sub={f.latest}
                        formula={trainingCountFormula({
                          scope: "selection",
                          metricLabel: "Completed Training",
                          expressionKey: "people trained (attendances)",
                          ...periodCtx,
                          count: k.latest_num,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-rate"
                        tone="latest"
                        label="% Training Completed"
                        value={`${fmt(k.latest_rate)}%`}
                        sub={f.latest}
                        accent
                        formula={trainingRateFormula({
                          scope: "selection",
                          isSingle,
                          mode: "training",
                          ...periodCtx,
                          rate: k.latest_rate,
                          num: k.latest_num,
                          den: k.latest_den,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-target"
                        label="Target for this period"
                        value={targetPct == null ? "—" : `${fmt(targetPct)}%`}
                        sub={targetSub}
                        formula={trainingTargetFormula({
                          ...periodCtx,
                          targetPct,
                          targetSub,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-gap"
                        label="Gap to target"
                        value={<Delta value={gapSel} />}
                        sub={stillToTrainSel == null ? f.latest : `Still to train: ${fmtInt(stillToTrainSel)}`}
                        formula={trainingGapFormula({
                          scope: "selection",
                          ...periodCtx,
                          gap: gapSel,
                          stillToTrain: stillToTrainSel,
                          rate: k.latest_rate,
                          targetPct,
                        })}
                      />
                      <Kpi
                        testId="training-ov-sel-score"
                        label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                        value={fmt(k.selection_overall_score ?? k.selection_score)}
                        sub={isSingle ? "Unit overall score" : `${scoredSel} scored${topSel ? ` · ${topSel}` : ""}`}
                        accent
                        formula={trainingSelectionScoreFormula({
                          isSingle,
                          mode: "training",
                          ...periodCtx,
                          score: k.selection_overall_score ?? k.selection_score,
                        })}
                      />
                      {selectionSignalKpi}
                    </>
                  )}
                </div>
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
                domain="training"
                chartVariant={firing ? "firing" : combined ? "combined" : "training"}
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 mt-4">
            <ConvictionHierarchyCompareChart
              scoreDomain="training"
              chartVariant={firing ? "firing" : combined ? "combined" : "training"}
              rows={rangeDashRows.length ? rangeDashRows : dashRows}
              selectedUnits={Array.isArray(f.unit) ? f.unit : []}
              selectedRanges={selectedRangeList(f)}
              maharashtraScore={k.maharashtra_overall_score}
              maharashtraRate={k.latest_rate}
              maharashtraChange={firing ? null : k.improvement}
              maharashtraTrainingScore={combined ? (sk.training_score ?? k.training_score) : null}
              maharashtraFiringScore={combined ? (sk.firing_score ?? k.firing_score) : null}
              includeTrainingCombinedScores={combined}
              compareMode={showBaseCompare && !firing && f.base !== f.latest}
              periodLabel={firing ? (f.latest || "") : (showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base || ""))}
              rateMetricLabel={firing ? "Completion %" : "% trained"}
              rateAxisLabel={firing ? "Completion %" : "% trained"}
              onToggleUnit={onToggleUnit}
              onToggleRange={onToggleRange}
              buildExplain={(ctx) => buildTrainingHierarchyExplain({
                ...ctx,
                rateMetricLabel: firing ? "Completion %" : "% trained",
                maharashtraScore: sk.maharashtra_overall_score ?? k.maharashtra_overall_score,
                maharashtraRate: sk.latest_rate ?? k.latest_rate,
                maharashtraChange: firing ? null : (k.improvement ?? sk.improvement),
                maharashtraTrainingScore: combined ? (sk.training_score ?? k.training_score) : null,
                maharashtraFiringScore: combined ? (sk.firing_score ?? k.firing_score) : null,
                includeTrainingCombinedScores: combined,
              })}
            />

            {combined ? (
              <TrainingVsFiringScatterChart
                rows={dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                maharashtraTrainingRate={sk.training_rate ?? sk.latest_rate ?? k.training_rate ?? k.latest_rate}
                maharashtraFiringRate={sk.firing_rate ?? k.firing_rate}
                trainingPeriodLabel={(() => {
                  const base = shortPeriod(f.base);
                  const latest = shortPeriod(f.latest);
                  if (base && latest && f.base !== f.latest) {
                    const bm = String(f.base || "").match(/^([A-Za-z]{3})/);
                    const lm = String(f.latest || "").match(/^([A-Za-z]{3})/);
                    if (bm && lm) return `${bm[1]}–${lm[1]}`;
                    return `${base} → ${latest}`;
                  }
                  return latest || base || "";
                })()}
                explain={scatterExplain}
                onToggleUnit={onToggleUnit}
              />
            ) : !firing ? (
              <Panel
                title={<OverviewChartTitle title={rateChartTitle} explain={rateExplain} testId="training-trend-info" />}
                subtitle={rateSubtitle}
                right={(
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <PillSwitch
                      value={trendMode}
                      onChange={setTrendMode}
                      options={TREND_MODE_OPTS}
                      testId="training-trend-mode"
                      ariaLabel="Training trend view"
                      cols={2}
                    />
                    {!isCumulative ? (
                      <PillSwitch
                        value={trendGran}
                        onChange={setTrendGran}
                        options={TREND_OPTS}
                        testId="training-trend-grain"
                        ariaLabel="Training trend grain"
                        cols={2}
                      />
                    ) : null}
                  </div>
                )}
                testId="training-trend-chart"
              >
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={trend}
                      margin={{ top: 18, right: 12, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis
                        dataKey={isCumulative ? "month_abbr" : "label"}
                        {...trendAxis}
                      />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={42} unit="%" domain={rateYDomain} />
                      <Tooltip content={<TipBox unit="%" />} />
                      {periodBands}
                      {isCumulative && noDataShade?.x1 ? (
                        <ReferenceArea
                          x1={noDataShade.x1}
                          x2={noDataShade.x2}
                          fill={EXEC.noDataFill}
                          fillOpacity={1}
                          label={{
                            value: "No data",
                            position: "insideTop",
                            fill: "#8a96a5",
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                          ifOverflow="visible"
                        />
                      ) : null}
                      {isCumulative && selectedCumShade?.x1 ? (
                        <ReferenceArea
                          x1={selectedCumShade.x1}
                          x2={selectedCumShade.x2 || selectedCumShade.x1}
                          fill={EXEC.selectedFill}
                          fillOpacity={1}
                          label={{
                            value: "Selected",
                            position: "insideTop",
                            fill: "#12385c",
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                          ifOverflow="visible"
                        />
                      ) : null}
                      <Legend content={<OrderedLegend />} />
                      {isCumulative ? (
                        <Line
                          type="monotone"
                          dataKey="target"
                          name="Target"
                          stroke={EXEC.targetLine}
                          strokeWidth={1.75}
                          strokeDasharray={EXEC.targetDash}
                          dot={false}
                          connectNulls
                          isAnimationActive
                          animationDuration={CHART.animationDuration}
                        />
                      ) : null}
                      {hasOverlaySeries || isCumulative ? (
                        <>
                          <Line
                            type="monotone"
                            dataKey="state_rate"
                            name="Maharashtra"
                            stroke={isCumulative ? EXEC.line : EXEC.stateLine}
                            strokeWidth={isCumulative ? 2.75 : 2.25}
                            strokeDasharray={isCumulative ? undefined : EXEC.stateDash}
                            dot={{ r: 3, fill: "#fff", stroke: isCumulative ? EXEC.line : EXEC.stateLine, strokeWidth: 2 }}
                            activeDot={{ r: 5, fill: isCumulative ? EXEC.line : EXEC.stateLine }}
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
                                strokeDasharray={series.kind === "range" ? "5 4" : undefined}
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
                            dataKey="rate"
                            name={rateLineName}
                            stroke={EXEC.line}
                            strokeWidth={2.5}
                            dot={{ r: 3, fill: "#fff", stroke: EXEC.line, strokeWidth: 2 }}
                            connectNulls
                            isAnimationActive
                            animationDuration={CHART.animationDuration}
                          />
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
            ) : null}
          </div>

          {includedRows(dashRows).length > 0 && (
            <div className="mt-4 space-y-5" data-testid="training-det-unit-charts">
              {/* Headcount / % Trained (and Firing completion) are base-vs-latest clubs —
                  hide in Selected Period for Training & Firing; keep for Combined. */}
              {(showBaseCompare || combined) && (
                <ChartsPanel
                  domain="training"
                  rows={includedRows(dashRows)}
                  chartVariant={firing ? "firing" : combined ? "combined" : "training"}
                  onSelectUnit={onToggleUnit}
                  filterLabel={firing
                    ? `Firing · ${f.latest}`
                    : combined
                      ? `Combined · ${showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base || "")}`
                      : `Training · ${f.base} → ${f.latest}`}
                  maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                  maharashtraRate={sk.latest_rate ?? k.latest_rate}
                  compareMode={showBaseCompare}
                  testId="training-det-chart-panel"
                  footnote="Click a bar to select or deselect that unit in the filters."
                  groupBy={chartGroupBy}
                  onGroupByChange={setChartGroupBy}
                />
              )}
              <TrainingUnitLevelCharts
                rows={includedRows(dashRows)}
                state={{
                  avg_overall_score: sk.maharashtra_overall_score ?? k.maharashtra_overall_score,
                  latest_rate: sk.latest_rate ?? k.latest_rate,
                }}
                f={f}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={selectedRangeList(f)}
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
                chartVariant={firing ? "firing" : combined ? "combined" : "training"}
                groupBy={chartGroupBy}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
