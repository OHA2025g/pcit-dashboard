import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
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
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { countUnitsOnTrack, trainingPeriodTargetPct } from "@/lib/trainingForm";
import { includedRows, unitNamesFromRows, unitsAboveOverallScore } from "@/lib/kpiUnits";

const TREND_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

const EXEC = {
  line: "#0F3D5E",
  stateLine: "#E07B12",
  stateDash: "3 4",
  grid: "#E8EEF2",
  tick: "#475569",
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
    <span className="text-[10px] uppercase tracking-[0.16em] font-bold text-slate-500">{children}</span>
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
  const [trendGran, setTrendGran] = useState("monthly");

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
      api("get", "/dashboard", { params: { ...dashParams, range: "All" } }),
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
  const isQuarterly = trendGran === "quarterly";
  const trend = isQuarterly
    ? aggregateTrendByQuarter(monthlyTrend, seriesKeys)
    : monthlyTrend;
  const axisPeriods = trend.map((p) => p.label || p.period);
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
    if (!trendRates.length) return [0, 10];
    const lo = Math.min(...trendRates);
    const hi = Math.max(...trendRates);
    const yMin = Math.max(0, Math.floor(lo / 2) * 2 - 2);
    const yMax = Math.max(yMin + 4, Math.ceil(hi / 2) * 2 + 2);
    return [yMin, yMax];
  })();
  const rateLineName = isAll ? "Maharashtra" : isSingle ? "Selected unit" : "Selection";
  const rateChartTitle = firing
    ? "Completion % by unit"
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
    : (hasOverlaySeries
      ? (isQuarterly
        ? `Quarterly trend for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`
        : `Every available month for selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · shaded = Base / Latest`)
      : (isQuarterly
        ? (isAll ? "Quarterly statewide attendances ÷ approved strength · shaded = Base / Latest" : "Quarterly trend for the current selection · shaded = Base / Latest")
        : (isAll ? "Every available month statewide · shaded = Base / Latest" : "Monthly attendances ÷ approved strength · shaded = Base / Latest")));
  const bars = [...dashRows]
    .filter((r) => r.included !== false && r.latest_rate != null)
    .sort((a, b) => (b.latest_rate || 0) - (a.latest_rate || 0))
    .map((r) => ({ unit: r.unit, rate: r.latest_rate, completed: r.latest_num, remaining: r.latest_beyond }));
  const rateExplain = resolveOverviewChartExplain("training_rate", firing ? "Firing completion" : "Training rate");
  const scoredState = fmtInt(sk.scored_unit_count);
  const scoredSel = fmtInt(k.scored_unit_count);
  const topState = sk.top_unit ? `#1 ${sk.top_unit}` : "";
  const topSel = k.top_unit ? `#1 ${k.top_unit}` : "";
  const combined = f.type === "Combined" || d?.combined;
  const targetPct = trainingPeriodTargetPct(f.latest);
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
  const targetSub = targetPct == null ? f.latest : `100% a year · pro-rated for ${f.latest}`;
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
  const kpiGridClass = "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto gap-3";

  const selectionSignalKpi = (() => {
    if (selectedUnitCount === 1 && singleUnitRank != null) {
      return (
        <Kpi
          testId="training-ov-sel-rank"
          label="Rank"
          value={(
            <span>
              #{singleUnitRank}
              <span className="text-[13px] font-medium text-slate-400 ml-1.5">/ {fmtInt(poolSize)}</span>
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
                    <Kpi testId="training-ov-state-officers" tone="latest" label="Total Officers and Men" value={fmtInt(sk.latest_den)} sub={f.latest} />
                    <Kpi testId="training-ov-state-completed" tone="latest" label="Completed Firing" value={fmtInt(sk.latest_num)} sub={f.latest} />
                    <Kpi testId="training-ov-state-rate" tone="latest" label="% Firing Completed" value={`${fmt(sk.latest_rate)}%`} sub={f.latest} accent />
                    <Kpi testId="training-ov-state-still" label="Still to Complete" value={fmtInt(firingStillState)} sub="Annual target: 100% of officers and men" />
                    <Kpi
                      testId="training-ov-state-best-lowest"
                      label="Best / Lowest unit"
                      value={<span className="text-base leading-snug">{firingBestState?.unit || "—"}</span>}
                      sub={firingBestState
                        ? `${fmt(firingBestState.latest_rate)}% · lowest: ${firingWorstState?.unit || "—"} ${fmt(firingWorstState?.latest_rate)}%`
                        : f.latest}
                    />
                    <Kpi testId="training-ov-state-score" label="Maharashtra score" value={fmt(sk.maharashtra_overall_score)} sub={`${scoredState} scored${topState ? ` · ${topState}` : ""}`} accent />
                    <Kpi
                      testId="training-ov-state-above-state"
                      label="Units Above State Rate"
                      value={`${fmtInt(firingAboveStateList.length)} / ${fmtInt(firingPoolState.length)}`}
                      sub="% completed higher than Maharashtra"
                      hoverUnits={firingAboveStateList}
                      hoverTitle="Units Above State Rate · Statewide"
                    />
                  </>
                ) : combined ? (
                  <>
                    <Kpi testId="training-ov-state-train-pct" tone="latest" label="Training: % Trained" value={`${fmt(sk.training_rate ?? sk.latest_rate)}%`} sub={`${f.base} → ${f.latest}${targetPct != null ? ` · target ${fmt(targetPct)}%` : ""}`} />
                    <Kpi testId="training-ov-state-fire-pct" tone="latest" label="Firing: % Completed" value={`${fmt(sk.firing_rate)}%`} sub={firePeriodLabel} accent />
                    <Kpi testId="training-ov-state-train-score" label="Training Score" value={fmt(sk.training_score)} sub={`Weight ${tw}%`} />
                    <Kpi testId="training-ov-state-fire-score" label="Firing Score" value={fmt(sk.firing_score)} sub={`Weight ${fw}%`} />
                    <Kpi testId="training-ov-state-score" label="Maharashtra Combined Score" value={fmt(sk.maharashtra_overall_score)} sub={`${scoredState} scored`} accent />
                    <Kpi
                      testId="training-ov-state-best-unit"
                      label="Best Unit"
                      value={<span className="text-base leading-snug">{sk.top_unit || "—"}</span>}
                      sub={sk.top_overall_score != null ? `Combined ${fmt(sk.top_overall_score)}` : (topState || f.latest)}
                    />
                    <Kpi
                      testId="training-ov-state-above-state"
                      label="Units Above State Rate"
                      value={`${fmtInt(combinedAboveState)} / ${fmtInt(sk.scored_unit_count)}`}
                      sub="Combined score higher than Maharashtra"
                      hoverUnits={combinedAboveStateList}
                      hoverTitle="Units Above State Rate · Statewide"
                    />
                  </>
                ) : (
                  <>
                    <Kpi testId="training-ov-state-officers" tone="latest" label="Total Officers and Men" value={fmtInt(sk.latest_den)} sub={f.latest} />
                    <Kpi testId="training-ov-state-completed" tone="latest" label="Completed Training" value={fmtInt(sk.latest_num)} sub={f.latest} />
                    <Kpi testId="training-ov-state-rate" tone="latest" label="% Training Completed" value={`${fmt(sk.latest_rate)}%`} sub={f.latest} accent />
                    <Kpi testId="training-ov-state-target" label="Target for this period" value={targetPct == null ? "—" : `${fmt(targetPct)}%`} sub={targetSub} />
                    <Kpi testId="training-ov-state-gap" label="Gap to target" value={<Delta value={gapState} />} sub={stillToTrainState == null ? f.latest : `Still to train: ${fmtInt(stillToTrainState)}`} />
                    <Kpi testId="training-ov-state-score" label="Maharashtra score" value={fmt(sk.maharashtra_overall_score)} sub={`${scoredState} scored${topState ? ` · ${topState}` : ""}`} accent />
                    <Kpi
                      testId="training-ov-state-on-track"
                      label="Units on track"
                      value={`${fmtInt(onTrackState.onTrack)} / ${fmtInt(onTrackState.pool)}`}
                      sub="At or above the period target"
                      hoverUnits={onTrackStateList}
                      hoverTitle="Units on track · Statewide"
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
                      <Kpi testId="training-ov-sel-officers" tone="latest" label="Total Officers and Men" value={fmtInt(k.latest_den)} sub={f.latest} />
                      <Kpi testId="training-ov-sel-completed" tone="latest" label="Completed Firing" value={fmtInt(k.latest_num)} sub={f.latest} />
                      <Kpi testId="training-ov-sel-rate" tone="latest" label="% Firing Completed" value={`${fmt(k.latest_rate)}%`} sub={f.latest} accent />
                      <Kpi testId="training-ov-sel-still" label="Still to Complete" value={fmtInt(firingStillSel)} sub="Annual target: 100% of officers and men" />
                      <Kpi
                        testId="training-ov-sel-best-lowest"
                        label="Best / Lowest unit"
                        value={<span className="text-base leading-snug">{firingBestSel?.unit || "—"}</span>}
                        sub={firingBestSel
                          ? `${fmt(firingBestSel.latest_rate)}% · lowest: ${firingWorstSel?.unit || "—"} ${fmt(firingWorstSel?.latest_rate)}%`
                          : f.latest}
                      />
                      <Kpi
                        testId="training-ov-sel-score"
                        label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                        value={fmt(k.selection_overall_score ?? k.selection_score)}
                        sub={isSingle ? "Unit overall score" : "Avg unit overall score · selection"}
                        accent
                      />
                      {selectionSignalKpi}
                    </>
                  ) : combined ? (
                    <>
                      <Kpi testId="training-ov-sel-train-pct" tone="latest" label="Training: % Trained" value={`${fmt(k.training_rate ?? k.latest_rate)}%`} sub={`${f.base} → ${f.latest}${targetPct != null ? ` · target ${fmt(targetPct)}%` : ""}`} />
                      <Kpi testId="training-ov-sel-fire-pct" tone="latest" label="Firing: % Completed" value={`${fmt(k.firing_rate)}%`} sub={firePeriodLabel} accent />
                      <Kpi testId="training-ov-sel-train-score" label="Training Score" value={fmt(k.training_score)} sub={`Weight ${tw}%`} />
                      <Kpi testId="training-ov-sel-fire-score" label="Firing Score" value={fmt(k.firing_score)} sub={`Weight ${fw}%`} />
                      <Kpi
                        testId="training-ov-sel-score"
                        label={isSingle ? "Unit Combined Score" : "Selection Combined Score"}
                        value={fmt(k.selection_overall_score)}
                        sub={isSingle ? "Unit combined score" : "Avg combined score · selection"}
                        accent
                      />
                      <Kpi
                        testId="training-ov-sel-best-unit"
                        label="Best Unit"
                        value={<span className="text-base leading-snug">{k.top_unit || "—"}</span>}
                        sub={k.top_overall_score != null ? `Combined ${fmt(k.top_overall_score)}` : (topSel || f.latest)}
                      />
                      {selectionSignalKpi}
                    </>
                  ) : (
                    <>
                      <Kpi testId="training-ov-sel-officers" tone="latest" label="Total Officers and Men" value={fmtInt(k.latest_den)} sub={f.latest} />
                      <Kpi testId="training-ov-sel-completed" tone="latest" label="Completed Training" value={fmtInt(k.latest_num)} sub={f.latest} />
                      <Kpi testId="training-ov-sel-rate" tone="latest" label="% Training Completed" value={`${fmt(k.latest_rate)}%`} sub={f.latest} accent />
                      <Kpi testId="training-ov-sel-target" label="Target for this period" value={targetPct == null ? "—" : `${fmt(targetPct)}%`} sub={targetSub} />
                      <Kpi testId="training-ov-sel-gap" label="Gap to target" value={<Delta value={gapSel} />} sub={stillToTrainSel == null ? f.latest : `Still to train: ${fmtInt(stillToTrainSel)}`} />
                      <Kpi
                        testId="training-ov-sel-score"
                        label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                        value={fmt(k.selection_overall_score ?? k.selection_score)}
                        sub={isSingle ? "Unit overall score" : `${scoredSel} scored${topSel ? ` · ${topSel}` : ""}`}
                        accent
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
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 mt-4">
            <ConvictionHierarchyCompareChart
              rows={rangeDashRows.length ? rangeDashRows : dashRows}
              selectedUnits={Array.isArray(f.unit) ? f.unit : []}
              selectedRanges={selectedRangeList(f)}
              maharashtraScore={k.maharashtra_overall_score}
              maharashtraRate={k.latest_rate}
              maharashtraChange={firing ? null : k.improvement}
              compareMode={!firing && f.base !== f.latest}
              periodLabel={firing ? (f.latest || "") : `${f.base} → ${f.latest}`}
              rateMetricLabel={firing ? "Completion %" : "% trained"}
              rateAxisLabel={firing ? "Completion %" : "% trained"}
              onToggleUnit={onToggleUnit}
              onToggleRange={onToggleRange}
            />

            <Panel
              title={(
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span>{rateChartTitle}</span>
                  {rateExplain && <ChartExplainButton explain={rateExplain} testId="training-trend-info" />}
                </span>
              )}
              subtitle={rateSubtitle}
              right={firing ? null : <PillSwitch value={trendGran} onChange={setTrendGran} options={TREND_OPTS} testId="training-trend-grain" />}
              testId="training-trend-chart"
            >
              <div className={firing ? "h-80" : "h-72"}>
                <ResponsiveContainer width="100%" height="100%">
                  {firing ? (
                    <BarChart data={bars} margin={{ top: 8, right: 8, left: 0, bottom: 48 }}>
                      <CartesianGrid stroke={CHART.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="unit" tick={{ fill: CHART.tick, fontSize: 10 }} interval={0} angle={-40} textAnchor="end" height={70} />
                      <YAxis tick={{ fill: CHART.tick, fontSize: 11 }} width={40} unit="%" />
                      <Tooltip content={<TipBox />} />
                      <Bar dataKey="rate" name="Completion %" fill={CHART.navy} />
                    </BarChart>
                  ) : (
                    <LineChart data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" {...trendAxis} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={42} unit="%" domain={rateYDomain} />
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
                  )}
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>

          {includedRows(dashRows).length > 0 && (
            <div className="mt-4 space-y-5" data-testid="training-det-unit-charts">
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
              />
              <ChartsPanel
                domain="training"
                rows={includedRows(dashRows)}
                chartVariant={firing ? "firing" : "training"}
                onSelectUnit={onToggleUnit}
                filterLabel={firing
                  ? `Firing · ${f.latest}`
                  : combined
                    ? `Combined · ${f.base} → ${f.latest}`
                    : `Training · ${f.base} → ${f.latest}`}
                maharashtraScore={sk.maharashtra_overall_score ?? k.maharashtra_overall_score}
                hideGroupSwitch
                testId="training-det-chart-panel"
                footnote="Click a bar to select or deselect that unit in the filters."
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
