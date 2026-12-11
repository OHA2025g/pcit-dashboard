import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend,
} from "recharts";
import { Panel, Kpi } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import FilterBar from "@/components/FilterBar";
import PeriodShadeBands from "@/components/PeriodShadeBands";
import PillSwitch from "@/components/PillSwitch";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import ChartsPanel from "@/components/ChartsPanel";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, fmtInrLakh, toProperCase } from "@/lib/format";
import { CHART, TipBox, OrderedLegend, legendItemsInSeriesOrder } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { includedRows, unitNamesFromRows } from "@/lib/kpiUnits";
import { steppedPctYDomain } from "@/lib/pctYDomain";

const OUTCOME_VIEW_OPTS = [
  { id: "detection", label: "Detection %" },
  { id: "freeze", label: "Freeze %" },
  { id: "recovery", label: "Recovery %" },
];

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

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
  primary: "#0F3D5E",
  secondary: "#5B7C99",
  detection: "#3D5A80",
  freeze: "#1A6B6B",
  recovery: "#B45309",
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

/** Places gained/lost in detection-rate rank (base → latest; higher is better). Positive = improved. */
function detectionRateRankMovement(rows, unit) {
  const byLatest = rows
    .filter((r) => r.latest_detection_pct != null)
    .slice()
    .sort((a, b) => b.latest_detection_pct - a.latest_detection_pct || String(a.unit).localeCompare(String(b.unit)));
  const byBase = rows
    .filter((r) => r.base_detection_pct != null)
    .slice()
    .sort((a, b) => b.base_detection_pct - a.base_detection_pct || String(a.unit).localeCompare(String(b.unit)));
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

/** Percent + secondary figure with durable spacing (KPI figure line-clamp can collapse flex gap). */
function PctSecondaryValue({ pct, secondary }) {
  if (pct == null) return "—";
  return (
    <span className="min-w-0 max-w-full">
      <span className="whitespace-nowrap">{fmt(pct)}%</span>
      {secondary != null && secondary !== "" ? (
        <>
          <span className="mx-1.5 opacity-70" aria-hidden>·</span>
          <span className="text-sm font-medium opacity-80 break-words">{secondary}</span>
        </>
      ) : null}
    </span>
  );
}

function PctAmtValue({ pct, amt }) {
  return <PctSecondaryValue pct={pct} secondary={amt == null ? null : fmtInrLakh(amt)} />;
}

function PctDetectedValue({ pct, detected }) {
  return (
    <PctSecondaryValue
      pct={pct}
      secondary={detected == null ? null : `Detected ${fmtInt(detected)}`}
    />
  );
}

const KPI_GRID = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 items-stretch [&>*]:min-w-0 [&>*]:h-full";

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

export default function CybercrimeDetailedOverview() {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [payload, setPayload] = useState(null);
  const [dashRows, setDashRows] = useState([]);
  const [rangeDashRows, setRangeDashRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [outcomeView, setOutcomeView] = useState("detection");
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
    api("get", "/meta", { params: { domain: "cybercrime" } })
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
    // Drop stale KPI/panels while the new period grain window loads.
    setPayload(null);
    setDashRows([]);
    setRangeDashRows([]);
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
      api("get", "/cybercrime/detailed", { params: filterParams }),
      api("get", "/dashboard", {
        params: {
          domain: "cybercrime",
          type: f.type || "All",
          ...filterParams,
        },
      }),
      api("get", "/dashboard", {
        params: {
          domain: "cybercrime",
          type: f.type || "All",
          ...rangeListParams,
        },
      }),
      api("get", "/cybercrime/detailed", { params: trendParams }),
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

  if (error) return <div className="text-rose-700 text-sm" data-testid="cybercrime-detailed-error">{error}</div>;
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
  // Base vs Latest: latest detection % > base. Selected period: detection % above Maharashtra avg.
  const higherDetectionPredicate = showBaseCompare
    ? (r) => r.base_detection_pct != null
      && r.latest_detection_pct != null
      && Number(r.latest_detection_pct) > Number(r.base_detection_pct)
    : (r) => r.latest_detection_pct != null
      && sk.latest_detection_pct != null
      && !Number.isNaN(Number(sk.latest_detection_pct))
      && Number(r.latest_detection_pct) > Number(sk.latest_detection_pct);
  const selectionHigherDetectionPredicate = showBaseCompare
    ? higherDetectionPredicate
    : (r) => {
      const bench = k.latest_detection_pct ?? sk.latest_detection_pct;
      return r.latest_detection_pct != null
        && bench != null
        && !Number.isNaN(Number(bench))
        && Number(r.latest_detection_pct) > Number(bench);
    };
  const stateImprovedList = showBaseCompare
    && Array.isArray(sk.units_improved_names)
    && sk.units_improved_names.length
    ? sk.units_improved_names
    : unitNamesFromRows(dashRows, higherDetectionPredicate);
  const unitsImprovedList = showBaseCompare
    && Array.isArray(k.units_improved_names)
    && k.units_improved_names.length
    ? k.units_improved_names
    : unitNamesFromRows(includedRows(dashRows), selectionHigherDetectionPredicate);
  const stateHigherCount = showBaseCompare ? sk.units_improved : stateImprovedList.length;
  const selectionHigherCount = showBaseCompare ? k.units_improved : unitsImprovedList.length;
  const stateComparedCount = showBaseCompare
    ? sk.units_compared
    : dashRows.filter((r) => r?.latest_detection_pct != null).length || null;
  const selectionComparedCount = showBaseCompare
    ? k.units_compared
    : includedRows(dashRows).filter((r) => r?.latest_detection_pct != null).length || null;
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
  const signalUnitRateMove = rankSignalRow ? detectionRateRankMovement(dashRows, rankSignalRow.unit) : null;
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
  const isQuarterly = outcomeGran === "quarterly";
  const grainTrend = isQuarterly
    ? aggregateTrendByQuarter(monthlyTrend, seriesKeys)
    : monthlyTrend;
  const trend = grainTrend.map((p) => ({
    ...p,
    label: shortPeriod(p.period || p.label),
  }));
  const lineName = isAll ? "Maharashtra" : isSingle ? "Selected unit" : "Selected units";
  const grainLabel = isQuarterly ? "Quarterly" : "Monthly";
  const outcomeMetric = outcomeView === "freeze"
    ? {
      id: "freeze",
      label: "Freeze %",
      dataKey: "freeze_pct",
      stateKey: "state_freeze_pct",
      seriesSuffix: "_freeze",
      stroke: EXEC.freeze,
      explainId: "rates",
      testId: "cyber-det-chart-outcomes",
      infoTestId: "cyber-det-chart-outcomes-info",
      plainTitle: isAll ? "Maharashtra Freeze Rate By Period" : "Unit Freeze Rate By Period",
    }
    : outcomeView === "recovery"
      ? {
        id: "recovery",
        label: "Recovery %",
        dataKey: "recovery_pct",
        stateKey: "state_recovery_pct",
        seriesSuffix: "_recovery",
        stroke: EXEC.recovery,
        explainId: "rates",
        testId: "cyber-det-chart-outcomes",
        infoTestId: "cyber-det-chart-outcomes-info",
        plainTitle: isAll ? "Maharashtra Recovery Rate By Period" : "Unit Recovery Rate By Period",
      }
      : {
        id: "detection",
        label: "Detection %",
        dataKey: "detection_pct",
        stateKey: "state_detection_pct",
        seriesSuffix: "",
        stroke: EXEC.detection,
        explainId: "rates",
        testId: "cyber-det-chart-outcomes",
        infoTestId: "cyber-det-chart-outcomes-info",
        plainTitle: isAll ? "Maharashtra Detection Rate By Period" : "Unit Detection Rate By Period",
      };
  const outcomeOverlayTitle = hasOverlaySeries
    ? (hasRangeSeries && hasUnitSeries
      ? `Unit, Range And Maharashtra ${outcomeMetric.label}`
      : hasRangeSeries
        ? `Range And Maharashtra ${outcomeMetric.label}`
        : `Unit And Maharashtra ${outcomeMetric.label}`)
    : outcomeMetric.plainTitle;
  const shadeNote = showBaseCompare ? "shaded = Base / Latest" : "shaded = Selected";
  const outcomeSubtitle = hasOverlaySeries
    ? `Selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${grainLabel.toLowerCase()} · ${shadeNote}`
    : `${grainLabel} Rates · ${shadeNote}`;
  // Use full period labels for span matching; shadeBounds shortens x1/x2 to match axis ticks.
  const outcomeAxisPeriods = trend.map((p) => p.period || p.label);
  const selectedPeriodKey = f.latest || d?.latest || f.base || d?.base;
  const baseShade = showBaseCompare
    ? shadeBounds(outcomeAxisPeriods, f.base || d?.base, { shorten: true })
    : null;
  const latestShade = showBaseCompare
    ? shadeBounds(outcomeAxisPeriods, f.latest || d?.latest, { shorten: true })
    : null;
  const selectedShade = showBaseCompare
    ? null
    : shadeBounds(outcomeAxisPeriods, selectedPeriodKey, { shorten: true });
  const periodBands = (
    <PeriodShadeBands
      baseShade={baseShade}
      latestShade={latestShade}
      selectedShade={selectedShade}
    />
  );
  const outcomeSeriesKey = (seriesKey) => (
    outcomeMetric.seriesSuffix ? `${seriesKey}${outcomeMetric.seriesSuffix}` : seriesKey
  );
  const outcomeRates = trend.flatMap((p) => {
    const vals = hasOverlaySeries
      ? [p[outcomeMetric.stateKey]]
      : [p[outcomeMetric.dataKey], p[outcomeMetric.stateKey]];
    for (const s of trendSeries) vals.push(p[outcomeSeriesKey(s.key)]);
    return vals;
  }).filter((v) => v != null && !Number.isNaN(Number(v))).map(Number);
  const outcomeYDomain = steppedPctYDomain(outcomeRates.length ? Math.max(...outcomeRates) : 0);
  const outcomeViewControl = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <PillSwitch
        value={outcomeView}
        onChange={setOutcomeView}
        options={OUTCOME_VIEW_OPTS}
        testId="cyber-det-outcome-view"
        ariaLabel="Outcome series"
        cols={3}
      />
      <PillSwitch
        value={outcomeGran}
        onChange={setOutcomeGran}
        options={TREND_GRAN_OPTS}
        testId="cyber-det-outcome-gran"
        ariaLabel="Outcome period grain"
        cols={2}
      />
    </div>
  );

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="cybercrime-detailed">
      <FilterBar
        meta={meta}
        f={f}
        set={setF}
        onReset={() => setF(initialFilters(meta))}
        embedded
        unitCategories={unitCategories}
        testId="cybercrime-detailed-filters"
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
              {meta.period_grains?.[f.period_grain || meta.default_period_grain || "monthly"]?.label || "Monthly"}
              {" · "}
              {showBaseCompare ? `${d.base} → ${d.latest}` : (d.latest || d.base)}
            </p>

            <div className="space-y-4">
              <div>
                {showSelection && <KpiRowLabel>Statewide</KpiRowLabel>}
                <motion.div variants={staggerFast} initial="hidden" animate="show" className={KPI_GRID}>
                  <Kpi
                    label="Registered cases"
                    value={fmtInt(sk.latest_registered)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_registered)}` : undefined}
                    tone="latest"
                    testId="cyber-det-kpi-state-registered"
                    formula={{
                      description: "Statewide latest-period registered financial-fraud cases vs base-period count.",
                      expression: "Latest Σ registered · Base Σ registered",
                      example: `Latest ${fmtInt(sk.latest_registered)} · Base ${fmtInt(sk.base_registered)}`,
                    }}
                  />
                  <Kpi
                    label="Detection %"
                    value={<PctDetectedValue pct={sk.latest_detection_pct} detected={sk.latest_detected} />}
                    sub={showBaseCompare
                      ? `Base ${sk.base_detection_pct == null ? "—" : `${fmt(sk.base_detection_pct)}%`} · Detected ${fmtInt(sk.base_detected)}`
                      : undefined}
                    tone="latest"
                    testId="cyber-det-kpi-state-detection"
                    formula={{
                      description: "Statewide detected ÷ registered × 100 for the latest period (capped at 100).",
                      expression: "min(100, Detected ÷ Registered × 100)",
                      example: `Latest ${fmt(sk.latest_detection_pct)}% (${fmtInt(sk.latest_detected)} ÷ ${fmtInt(sk.latest_registered)})`,
                    }}
                  />
                  <Kpi
                    label="Freeze %"
                    value={<PctAmtValue pct={sk.latest_freeze_pct} amt={sk.latest_freeze_amt} />}
                    sub={showBaseCompare
                      ? `Base ${sk.base_freeze_pct == null ? "—" : `${fmt(sk.base_freeze_pct)}%`}${sk.base_freeze_amt == null ? "" : ` · ${fmtInrLakh(sk.base_freeze_amt)}`}`
                      : undefined}
                    tone="latest"
                    testId="cyber-det-kpi-state-freeze"
                    formula={{
                      description: "Statewide freeze / hold / lien amount ÷ fraudulent amount × 100 for the latest period.",
                      expression: "Freeze ₹ ÷ Fraud ₹ × 100",
                      example: sk.latest_freeze_pct == null
                        ? "—"
                        : `Latest ${fmt(sk.latest_freeze_pct)}% (${fmtInrLakh(sk.latest_freeze_amt)} ÷ ${fmtInrLakh(sk.latest_fraud_amt)})`,
                    }}
                  />
                  <Kpi
                    label="Recovery %"
                    value={<PctAmtValue pct={sk.latest_recovery_pct} amt={sk.latest_recover_amt} />}
                    sub={showBaseCompare
                      ? `Base ${sk.base_recovery_pct == null ? "—" : `${fmt(sk.base_recovery_pct)}%`}${sk.base_recover_amt == null ? "" : ` · ${fmtInrLakh(sk.base_recover_amt)}`}`
                      : undefined}
                    accent
                    tone="latest"
                    testId="cyber-det-kpi-state-recovery"
                    formula={{
                      description: "Statewide recovered amount ÷ fraudulent amount × 100 for the latest period.",
                      expression: "Recovered ₹ ÷ Fraud ₹ × 100",
                      example: sk.latest_recovery_pct == null
                        ? "—"
                        : `Latest ${fmt(sk.latest_recovery_pct)}% (${fmtInrLakh(sk.latest_recover_amt)} ÷ ${fmtInrLakh(sk.latest_fraud_amt)})`,
                    }}
                  />
                  <Kpi
                    label="Maharashtra score"
                    value={sk.maharashtra_overall_score == null ? "—" : fmt(sk.maharashtra_overall_score)}
                    sub="Avg unit overall score · statewide"
                    accent
                    testId="cyber-det-kpi-state-mh-score"
                    formula={{
                      description: "Mean of unit overall scores across score-eligible units (registered threshold scales by period type; Nodal excluded). Default period view is Monthly.",
                      expression: "Avg(unit overall score)\nOverall = 70% performance + 30% improvement\nPerformance = Detection 40% + Freeze 40% + Recovery 20%",
                      example: sk.maharashtra_overall_score == null
                        ? "No scored units"
                        : `Avg overall = ${fmt(sk.maharashtra_overall_score)}`,
                    }}
                  />
                  <Kpi
                    label="Units with higher detection"
                    value={stateHigherCount == null ? "—" : fmtInt(stateHigherCount)}
                    sub={
                      showBaseCompare
                        ? (
                          stateComparedCount == null
                            ? "Latest detection % > base"
                            : `${fmtInt(stateHigherCount)} of ${fmtInt(stateComparedCount)} compared units`
                        )
                        : (
                          stateComparedCount == null
                            ? "Above Maharashtra detection %"
                            : `${fmtInt(stateHigherCount)} of ${fmtInt(stateComparedCount)} units · above MH detection %`
                        )
                    }
                    testId="cyber-det-kpi-state-improved"
                    hoverUnits={stateImprovedList}
                    hoverTitle="Units with higher detection · Statewide"
                    formula={{
                      description: showBaseCompare
                        ? "Count of statewide units whose latest detection % is strictly greater than base detection %."
                        : "Count of statewide units whose detection % is strictly above the Maharashtra average in the selected period.",
                      expression: showBaseCompare
                        ? "Count(latest detection % > base detection %)"
                        : "Count(unit detection % > Maharashtra detection %)",
                      example: stateComparedCount == null
                        ? "No comparable units"
                        : showBaseCompare
                          ? `${fmtInt(stateHigherCount)} of ${fmtInt(stateComparedCount)} units`
                          : `${fmtInt(stateHigherCount)} of ${fmtInt(stateComparedCount)} above ${fmt(sk.latest_detection_pct)}%`,
                    }}
                  />
                </motion.div>
              </div>

              {showSelection && (
                <div>
                  <KpiRowLabel>{selectionHeader}</KpiRowLabel>
                  <motion.div variants={staggerFast} initial="hidden" animate="show" className={KPI_GRID}>
                    <Kpi
                      label="Registered cases"
                      value={fmtInt(k.latest_registered)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_registered)}` : undefined}
                      tone="latest"
                      testId="cyber-det-kpi-sel-registered"
                      formula={{
                        description: "Latest-period registered financial-fraud cases vs base-period count for the current unit/range selection.",
                        expression: "Latest Σ registered · Base Σ registered",
                        example: `Latest ${fmtInt(k.latest_registered)} · Base ${fmtInt(k.base_registered)}`,
                      }}
                    />
                    <Kpi
                      label="Detection %"
                      value={<PctDetectedValue pct={k.latest_detection_pct} detected={k.latest_detected} />}
                      sub={showBaseCompare
                        ? `Base ${k.base_detection_pct == null ? "—" : `${fmt(k.base_detection_pct)}%`} · Detected ${fmtInt(k.base_detected)}`
                        : undefined}
                      tone="latest"
                      testId="cyber-det-kpi-sel-detection"
                      formula={{
                        description: "Selection detected ÷ registered × 100 for the latest period (capped at 100).",
                        expression: "min(100, Detected ÷ Registered × 100)",
                        example: `Latest ${fmt(k.latest_detection_pct)}% (${fmtInt(k.latest_detected)} ÷ ${fmtInt(k.latest_registered)})`,
                      }}
                    />
                    <Kpi
                      label="Freeze %"
                      value={<PctAmtValue pct={k.latest_freeze_pct} amt={k.latest_freeze_amt} />}
                      sub={showBaseCompare
                        ? `Base ${k.base_freeze_pct == null ? "—" : `${fmt(k.base_freeze_pct)}%`}${k.base_freeze_amt == null ? "" : ` · ${fmtInrLakh(k.base_freeze_amt)}`}`
                        : undefined}
                      tone="latest"
                      testId="cyber-det-kpi-sel-freeze"
                      formula={{
                        description: "Selection freeze / hold / lien amount ÷ fraudulent amount × 100 for the latest period.",
                        expression: "Freeze ₹ ÷ Fraud ₹ × 100",
                        example: k.latest_freeze_pct == null
                          ? "—"
                          : `Latest ${fmt(k.latest_freeze_pct)}% (${fmtInrLakh(k.latest_freeze_amt)} ÷ ${fmtInrLakh(k.latest_fraud_amt)})`,
                      }}
                    />
                    <Kpi
                      label="Recovery %"
                      value={<PctAmtValue pct={k.latest_recovery_pct} amt={k.latest_recover_amt} />}
                      sub={showBaseCompare
                        ? `Base ${k.base_recovery_pct == null ? "—" : `${fmt(k.base_recovery_pct)}%`}${k.base_recover_amt == null ? "" : ` · ${fmtInrLakh(k.base_recover_amt)}`}`
                        : undefined}
                      accent
                      tone="latest"
                      testId="cyber-det-kpi-sel-recovery"
                      formula={{
                        description: "Selection recovered amount ÷ fraudulent amount × 100 for the latest period.",
                        expression: "Recovered ₹ ÷ Fraud ₹ × 100",
                        example: k.latest_recovery_pct == null
                          ? "—"
                          : `Latest ${fmt(k.latest_recovery_pct)}% (${fmtInrLakh(k.latest_recover_amt)} ÷ ${fmtInrLakh(k.latest_fraud_amt)})`,
                      }}
                    />
                    <Kpi
                      label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                      value={k.selection_overall_score == null ? "—" : fmt(k.selection_overall_score)}
                      sub={isSingle ? "Unit overall score" : "Avg unit overall score · selection"}
                      accent
                      testId="cyber-det-kpi-sel-score"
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
                        testId="cyber-det-kpi-sel-rank"
                        formula={{
                          description: "Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in detection-rate rank vs the base period.",
                          expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
                          example: `#${singleUnitRank} of ${fmtInt(poolSize)}${signalUnitRrank != null ? ` · #${signalUnitRrank} in ${rankSignalRow?.range}` : ""}${signalUnitRateMove == null ? "" : ` · rate rank ${signalUnitRateMove > 0 ? `▲${signalUnitRateMove}` : signalUnitRateMove < 0 ? `▼${-signalUnitRateMove}` : "="}`}`,
                        }}
                      />
                    ) : selectedUnitCount > 1 && signalBestRank != null && signalWorstRank != null ? (
                      <Kpi
                        label="Best / worst rank"
                        value={`#${signalBestRank} — #${signalWorstRank}`}
                        sub="Statewide positions in selection"
                        testId="cyber-det-kpi-sel-best-worst-rank"
                        formula={{
                          description: "Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection.",
                          expression: "min(rank), max(rank) over selected scored units",
                          example: `#${signalBestRank} — #${signalWorstRank} · ${fmtInt(scoredSelectedRows.length)} scored units`,
                        }}
                      />
                    ) : (
                      <Kpi
                        label="Units with higher detection"
                        value={selectionHigherCount == null ? "—" : fmtInt(selectionHigherCount)}
                        sub={
                          showBaseCompare
                            ? (
                              selectionComparedCount == null
                                ? "Latest detection % > base"
                                : `${fmtInt(selectionHigherCount)} of ${fmtInt(selectionComparedCount)} compared units`
                            )
                            : (
                              selectionComparedCount == null
                                ? "Above selection detection %"
                                : `${fmtInt(selectionHigherCount)} of ${fmtInt(selectionComparedCount)} units · above selection detection %`
                            )
                        }
                        testId="cyber-det-kpi-sel-improved"
                        hoverUnits={unitsImprovedList}
                        hoverTitle="Units with higher detection · Selection"
                        formula={{
                          description: showBaseCompare
                            ? "Count of units in the current selection whose latest detection % is strictly greater than base detection %."
                            : "Count of units in the current selection whose detection % is strictly above the selection average in the selected period.",
                          expression: showBaseCompare
                            ? "Count(latest detection % > base detection %)"
                            : "Count(unit detection % > selection detection %)",
                          example: selectionComparedCount == null
                            ? "No comparable units"
                            : showBaseCompare
                              ? `${fmtInt(selectionHigherCount)} of ${fmtInt(selectionComparedCount)} units`
                              : `${fmtInt(selectionHigherCount)} of ${fmtInt(selectionComparedCount)} above ${fmt(k.latest_detection_pct)}%`,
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
                  showRangeChange={false}
                  formatRangeMeta={(r) => {
                    const freeze = r.latest_freeze_pct;
                    const recovery = r.latest_recovery_pct;
                    return `Freeze ${freeze == null ? "—" : `${fmt(freeze)}%`} · Recovery ${recovery == null ? "—" : `${fmt(recovery)}%`}`;
                  }}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
                rows={rangeDashRows.length ? rangeDashRows : dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={selectedRangeList(f)}
                maharashtraScore={k.maharashtra_overall_score}
                maharashtraRate={sk.latest_detection_pct ?? k.latest_detection_pct}
                maharashtraFreeze={sk.latest_freeze_pct ?? k.latest_freeze_pct}
                maharashtraRecovery={sk.latest_recovery_pct ?? k.latest_recovery_pct}
                maharashtraScoreDelta={sk.maharashtra_score_delta ?? k.maharashtra_score_delta}
                hideChange
                includeCyberRates
                includeScoreDelta
                compareMode={showBaseCompare && f.base !== f.latest}
                periodLabel={showBaseCompare && f.base && f.latest ? `${f.base} → ${f.latest}` : (f.latest || f.base || "")}
                scoreMetricLabel="Score"
                rateMetricLabel="Detection Rate"
                rateAxisLabel="Detection %"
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
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={48} domain={outcomeYDomain} />
                      <Tooltip content={<TipBox unit="%" />} />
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
                          name={outcomeView === "detection" ? lineName : outcomeMetric.label}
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

            {includedRows(dashRows).length > 0 && (
              <div className="mt-4" data-testid="cyber-det-unit-charts">
                <ChartsPanel
                  domain="cybercrime"
                  rows={includedRows(dashRows)}
                  onSelectUnit={onToggleUnit}
                  filterLabel={showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base)}
                  maharashtraScore={k.maharashtra_overall_score}
                  maharashtraPerf={sk.maharashtra_performance_score ?? k.maharashtra_performance_score}
                  maharashtraRate={sk.latest_detection_pct ?? k.latest_detection_pct}
                  maharashtraFreeze={sk.latest_freeze_pct ?? k.latest_freeze_pct}
                  maharashtraRecovery={sk.latest_recovery_pct ?? k.latest_recovery_pct}
                  maharashtraScoreDelta={sk.maharashtra_score_delta ?? k.maharashtra_score_delta}
                  compareMode={showBaseCompare}
                  includeChartIds={["base_vs_latest", "every_unit_ranked"]}
                  testId="cyber-det-chart-panel"
                  footnote="Click a bar to select or deselect that unit in the filters. Detection = detected ÷ registered · Frozen / Recovered = amount ÷ fraud ₹ · Δ Score = latest − base performance (points) · Amounts in ₹ Lakh."
                />
              </div>
            )}
          </>
        )}
      </div>
    </motion.section>
  );
}
