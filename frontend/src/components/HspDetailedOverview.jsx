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
import { fmt, fmtInt, toProperCase } from "@/lib/format";
import { CHART, TipBox, OrderedLegend, legendItemsInSeriesOrder } from "@/lib/chartTheme";
import { periodXAxisProps } from "@/lib/chartAxis";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { rangeCohortParams, selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { includedRows, unitNamesFromRows } from "@/lib/kpiUnits";
import { reductionPct } from "@/lib/convictionNewDashboard";
import {
  buildHspHierarchyExplain,
  buildHspOutcomeTrendExplain,
  hspBestWorstRankFormula,
  hspCountFormula,
  hspFatalityRateFormula,
  hspFewerFatalitiesFormula,
  hspMhScoreFormula,
  hspRankFormula,
  hspSelectionScoreFormula,
} from "@/lib/hspExplain";

const OUTCOME_VIEW_OPTS = [
  { id: "accidents", label: "Accidents" },
  { id: "fatalities", label: "Fatalities" },
  { id: "injured", label: "Injured" },
];

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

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
  accidents: "#3D5A80",
  killed: "#9B2C2C",
  injured: "#B45309",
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

/** Places gained/lost in fatality-rate rank (base → latest; lower is better). Positive = improved. */
function fatalityRateRankMovement(rows, unit) {
  const rateOf = (r, which) => {
    const killed = which === "latest" ? r.latest_killed : r.base_killed;
    const accidents = which === "latest" ? r.latest_accidents : r.base_accidents;
    if (killed == null || accidents == null || !accidents) return null;
    return (100.0 * Number(killed)) / Number(accidents);
  };
  const byLatest = rows
    .map((r) => ({ unit: r.unit, rate: rateOf(r, "latest") }))
    .filter((r) => r.rate != null)
    .sort((a, b) => a.rate - b.rate || String(a.unit).localeCompare(String(b.unit)));
  const byBase = rows
    .map((r) => ({ unit: r.unit, rate: rateOf(r, "base") }))
    .filter((r) => r.rate != null)
    .sort((a, b) => a.rate - b.rate || String(a.unit).localeCompare(String(b.unit)));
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

export default function HspDetailedOverview() {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [payload, setPayload] = useState(null);
  const [dashRows, setDashRows] = useState([]);
  const [rangeDashRows, setRangeDashRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [outcomeView, setOutcomeView] = useState("accidents");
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
    api("get", "/meta", { params: { domain: "hsp" } })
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
    const rangeListParams = rangeCohortParams(filterParams, f.unit);
    Promise.all([
      api("get", "/hsp/detailed", { params: filterParams }),
      api("get", "/dashboard", {
        params: {
          domain: "hsp",
          type: f.type || "All",
          ...filterParams,
        },
      }),
      api("get", "/dashboard", {
        params: {
          domain: "hsp",
          type: f.type || "All",
          ...rangeListParams,
        },
      }),
      api("get", "/hsp/detailed", { params: trendParams }),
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

  if (error) return <div className="text-rose-700 text-sm" data-testid="hsp-detailed-error">{error}</div>;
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
  const maharashtraAccidentReduction = reductionPct(sk.base_accidents, sk.latest_accidents);
  const maharashtraFatalityReduction = reductionPct(sk.base_killed, sk.latest_killed);
  const maharashtraAvgAccidents = (() => {
    const vals = (dashRows || [])
      .map((r) => Number(r?.latest_accidents))
      .filter((n) => Number.isFinite(n));
    if (!vals.length) return null;
    return vals.reduce((s, n) => s + n, 0) / vals.length;
  })();
  const unitFatalityPer100 = (r) => {
    if (r?.fatality_per_100 != null && !Number.isNaN(Number(r.fatality_per_100))) return Number(r.fatality_per_100);
    const killed = r?.latest_killed;
    const accidents = r?.latest_accidents;
    if (killed == null || accidents == null || !Number(accidents)) return null;
    return (100.0 * Number(killed)) / Number(accidents);
  };
  // Base vs Latest: latest fatalities < base. Selected period: fatality rate below Maharashtra avg.
  const fewerFatalitiesPredicate = showBaseCompare
    ? (r) => r.base_killed != null
      && r.latest_killed != null
      && Number(r.latest_killed) < Number(r.base_killed)
    : (r) => {
      const rate = unitFatalityPer100(r);
      return rate != null
        && sk.fatality_per_100 != null
        && !Number.isNaN(Number(sk.fatality_per_100))
        && rate < Number(sk.fatality_per_100);
    };
  const selectionFewerFatalitiesPredicate = showBaseCompare
    ? fewerFatalitiesPredicate
    : (r) => {
      const rate = unitFatalityPer100(r);
      const bench = k.fatality_per_100 ?? sk.fatality_per_100;
      return rate != null
        && bench != null
        && !Number.isNaN(Number(bench))
        && rate < Number(bench);
    };
  const stateFewerFatalitiesList = showBaseCompare
    && Array.isArray(sk.units_fewer_fatalities_names)
    && sk.units_fewer_fatalities_names.length
    ? sk.units_fewer_fatalities_names
    : unitNamesFromRows(dashRows, fewerFatalitiesPredicate);
  const unitsFewerFatalitiesList = showBaseCompare
    && Array.isArray(k.units_fewer_fatalities_names)
    && k.units_fewer_fatalities_names.length
    ? k.units_fewer_fatalities_names
    : unitNamesFromRows(includedRows(dashRows), selectionFewerFatalitiesPredicate);
  const stateFewerCount = showBaseCompare ? sk.units_fewer_fatalities : stateFewerFatalitiesList.length;
  const selectionFewerCount = showBaseCompare ? k.units_fewer_fatalities : unitsFewerFatalitiesList.length;
  const stateComparedCount = showBaseCompare
    ? sk.units_compared
    : dashRows.filter((r) => unitFatalityPer100(r) != null).length || null;
  const selectionComparedCount = showBaseCompare
    ? k.units_compared
    : includedRows(dashRows).filter((r) => unitFatalityPer100(r) != null).length || null;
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
  const signalUnitRateMove = rankSignalRow ? fatalityRateRankMovement(dashRows, rankSignalRow.unit) : null;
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
  const trendAxis = periodXAxisProps(trend.length, { quarterly: isQuarterly, fill: EXEC.tick });
  const outcomeMetric = outcomeView === "fatalities"
    ? {
      id: "fatalities",
      label: "Fatalities",
      dataKey: "killed",
      stateKey: "state_killed",
      seriesSuffix: "_killed",
      stroke: EXEC.killed,
      testId: "hsp-det-chart-outcomes",
      infoTestId: "hsp-det-chart-outcomes-info",
      plainTitle: isAll ? "Statewide Fatalities" : "Unit Fatalities",
      mhCount: sk.latest_killed ?? k.latest_killed,
    }
    : outcomeView === "injured"
      ? {
        id: "injured",
        label: "Injured",
        dataKey: "injured",
        stateKey: "state_injured",
        seriesSuffix: "_injured",
        stroke: EXEC.injured,
        testId: "hsp-det-chart-outcomes",
        infoTestId: "hsp-det-chart-outcomes-info",
        plainTitle: isAll ? "Statewide Injured" : "Unit Injured",
        mhCount: sk.latest_injured ?? k.latest_injured,
      }
      : {
        id: "accidents",
        label: "Accidents",
        dataKey: "accidents",
        stateKey: "state_accidents",
        seriesSuffix: "",
        stroke: EXEC.accidents,
        testId: "hsp-det-chart-outcomes",
        infoTestId: "hsp-det-chart-outcomes-info",
        plainTitle: isAll ? "Maharashtra Accidents By Period" : "Unit Accidents By Period",
        mhCount: sk.latest_accidents ?? k.latest_accidents,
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
    : `${grainLabel} Counts · ${shadeNote}`;
  // Use full period labels for span matching; shadeBounds shortens x1/x2 to match axis ticks.
  const outcomeAxisPeriods = trend.map((p) => p.period || p.label);
  const filterBase = f.base || d?.base;
  const filterLatest = f.latest || d?.latest;
  const periodCtx = {
    showBaseCompare,
    base: filterBase,
    latest: filterLatest,
  };
  const outcomeExplain = buildHspOutcomeTrendExplain({
    title: outcomeOverlayTitle,
    metricId: outcomeMetric.id,
    grainLabel,
    ...periodCtx,
    hasOverlaySeries,
    hasUnitSeries,
    hasRangeSeries,
    mhLatestCount: outcomeMetric.mhCount,
  });
  const baseShade = showBaseCompare
    ? shadeBounds(outcomeAxisPeriods, filterBase, { shorten: true })
    : null;
  const latestShade = showBaseCompare
    ? shadeBounds(outcomeAxisPeriods, filterLatest, { shorten: true })
    : null;
  const selectedShade = showBaseCompare
    ? null
    : shadeBounds(outcomeAxisPeriods, filterLatest || filterBase, { shorten: true });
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
  const outcomeViewControl = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <PillSwitch
        value={outcomeView}
        onChange={setOutcomeView}
        options={OUTCOME_VIEW_OPTS}
        testId="hsp-det-outcome-view"
        ariaLabel="Outcome series"
        cols={3}
      />
      <PillSwitch
        value={outcomeGran}
        onChange={setOutcomeGran}
        options={TREND_GRAN_OPTS}
        testId="hsp-det-outcome-gran"
        ariaLabel="Outcome period grain"
        cols={2}
      />
    </div>
  );

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="hsp-detailed">
      <FilterBar
        meta={meta}
        f={f}
        set={setF}
        onReset={() => setF(initialFilters(meta))}
        embedded
        unitCategories={unitCategories}
        testId="hsp-detailed-filters"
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
              {unitSummary} · {rangeSummary} · {categorySummary} ·{" "}
              {showBaseCompare ? `${d.base} → ${d.latest}` : (d.latest || d.base)}
            </p>

            <div className="space-y-4">
              <div>
                {showSelection && <KpiRowLabel>Statewide</KpiRowLabel>}
                <motion.div variants={staggerFast} initial="hidden" animate="show" className={KPI_GRID}>
                  <Kpi
                    label="Total accidents"
                    value={fmtInt(sk.latest_accidents)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_accidents)}` : undefined}
                    tone="latest"
                    testId="hsp-det-kpi-state-accidents"
                    formula={hspCountFormula({
                      scope: "statewide",
                      metricLabel: "Accident count",
                      expressionKey: "accidents",
                      ...periodCtx,
                      latestCount: sk.latest_accidents,
                      baseCount: sk.base_accidents,
                    })}
                  />
                  <Kpi
                    label="Fatalities"
                    value={fmtInt(sk.latest_killed)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_killed)}` : undefined}
                    tone="latest"
                    testId="hsp-det-kpi-state-killed"
                    formula={hspCountFormula({
                      scope: "statewide",
                      metricLabel: "Fatalities",
                      expressionKey: "fatalities",
                      ...periodCtx,
                      latestCount: sk.latest_killed,
                      baseCount: sk.base_killed,
                    })}
                  />
                  <Kpi
                    label="People injured"
                    value={fmtInt(sk.latest_injured)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_injured)}` : undefined}
                    tone="latest"
                    testId="hsp-det-kpi-state-injured"
                    formula={hspCountFormula({
                      scope: "statewide",
                      metricLabel: "People injured",
                      expressionKey: "injured",
                      ...periodCtx,
                      latestCount: sk.latest_injured,
                      baseCount: sk.base_injured,
                    })}
                  />
                  <Kpi
                    label="Fatalities per 100 accidents"
                    value={fmt(sk.fatality_per_100, 1)}
                    sub={showBaseCompare ? `Base period ${fmt(sk.base_fatality_per_100, 1)}` : undefined}
                    accent
                    tone="latest"
                    testId="hsp-det-kpi-state-severity"
                    formula={hspFatalityRateFormula({
                      scope: "statewide",
                      ...periodCtx,
                      latestRate: sk.fatality_per_100,
                      latestKilled: sk.latest_killed,
                      latestAccidents: sk.latest_accidents,
                      baseRate: sk.base_fatality_per_100,
                      baseKilled: sk.base_killed,
                      baseAccidents: sk.base_accidents,
                    })}
                  />
                  <Kpi
                    label="Maharashtra Overall Score"
                    value={sk.maharashtra_overall_score == null ? "—" : fmt(sk.maharashtra_overall_score)}
                    sub="Avg unit overall score · statewide"
                    accent
                    testId="hsp-det-kpi-state-mh-score"
                    formula={hspMhScoreFormula({
                      ...periodCtx,
                      score: sk.maharashtra_overall_score,
                    })}
                  />
                  <Kpi
                    label="Units with fewer fatalities"
                    value={stateFewerCount == null ? "—" : fmtInt(stateFewerCount)}
                    sub={
                      showBaseCompare
                        ? (
                          stateComparedCount == null
                            ? "Latest fatalities < base"
                            : `${fmtInt(stateFewerCount)} of ${fmtInt(stateComparedCount)} compared units`
                        )
                        : (
                          stateComparedCount == null
                            ? "Below Maharashtra fatality rate"
                            : `${fmtInt(stateFewerCount)} of ${fmtInt(stateComparedCount)} units · below MH rate`
                        )
                    }
                    testId="hsp-det-kpi-state-fewer-fatalities"
                    hoverUnits={stateFewerFatalitiesList}
                    hoverTitle="Units with fewer fatalities · Statewide"
                    formula={hspFewerFatalitiesFormula({
                      scope: "statewide",
                      ...periodCtx,
                      fewerCount: stateFewerCount,
                      comparedCount: stateComparedCount,
                      benchmarkRate: sk.fatality_per_100,
                    })}
                  />
                </motion.div>
              </div>

              {showSelection && (
                <div>
                  <KpiRowLabel>{selectionHeader}</KpiRowLabel>
                  <motion.div variants={staggerFast} initial="hidden" animate="show" className={KPI_GRID}>
                    <Kpi
                      label="Total accidents"
                      value={fmtInt(k.latest_accidents)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_accidents)}` : undefined}
                      tone="latest"
                      testId="hsp-det-kpi-sel-accidents"
                      formula={hspCountFormula({
                        scope: "selection",
                        metricLabel: "Accident count",
                        expressionKey: "accidents",
                        ...periodCtx,
                        latestCount: k.latest_accidents,
                        baseCount: k.base_accidents,
                      })}
                    />
                    <Kpi
                      label="Fatalities"
                      value={fmtInt(k.latest_killed)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_killed)}` : undefined}
                      tone="latest"
                      testId="hsp-det-kpi-sel-killed"
                      formula={hspCountFormula({
                        scope: "selection",
                        metricLabel: "Fatalities",
                        expressionKey: "fatalities",
                        ...periodCtx,
                        latestCount: k.latest_killed,
                        baseCount: k.base_killed,
                      })}
                    />
                    <Kpi
                      label="People injured"
                      value={fmtInt(k.latest_injured)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_injured)}` : undefined}
                      tone="latest"
                      testId="hsp-det-kpi-sel-injured"
                      formula={hspCountFormula({
                        scope: "selection",
                        metricLabel: "People injured",
                        expressionKey: "injured",
                        ...periodCtx,
                        latestCount: k.latest_injured,
                        baseCount: k.base_injured,
                      })}
                    />
                    <Kpi
                      label={isSingle ? "Unit fatalities per 100 accidents" : "Selection fatalities per 100 accidents"}
                      value={fmt(k.fatality_per_100, 1)}
                      sub={showBaseCompare ? `Base period ${fmt(k.base_fatality_per_100, 1)}` : undefined}
                      accent
                      tone="latest"
                      testId="hsp-det-kpi-sel-severity"
                      formula={hspFatalityRateFormula({
                        scope: "selection",
                        isSingle,
                        ...periodCtx,
                        latestRate: k.fatality_per_100,
                        latestKilled: k.latest_killed,
                        latestAccidents: k.latest_accidents,
                        baseRate: k.base_fatality_per_100,
                        baseKilled: k.base_killed,
                        baseAccidents: k.base_accidents,
                      })}
                    />
                    <Kpi
                      label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                      value={k.selection_overall_score == null ? "—" : fmt(k.selection_overall_score)}
                      sub={isSingle ? "Unit overall score" : "Avg unit overall score · selection"}
                      accent
                      testId="hsp-det-kpi-sel-score"
                      formula={hspSelectionScoreFormula({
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
                                {" · rate rank "}
                                <RankMoveMark value={signalUnitRateMove} />
                              </>
                            )}
                          </span>
                        )}
                        testId="hsp-det-kpi-sel-rank"
                        formula={hspRankFormula({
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
                        testId="hsp-det-kpi-sel-best-worst-rank"
                        formula={hspBestWorstRankFormula({
                          ...periodCtx,
                          bestRank: signalBestRank,
                          worstRank: signalWorstRank,
                          scoredCount: scoredSelectedRows.length,
                        })}
                      />
                    ) : (
                      <Kpi
                        label="Units with fewer fatalities"
                        value={selectionFewerCount == null ? "—" : fmtInt(selectionFewerCount)}
                        sub={
                          showBaseCompare
                            ? (
                              selectionComparedCount == null
                                ? "Latest fatalities < base"
                                : `${fmtInt(selectionFewerCount)} of ${fmtInt(selectionComparedCount)} compared units`
                            )
                            : (
                              selectionComparedCount == null
                                ? "Below selection fatality rate"
                                : `${fmtInt(selectionFewerCount)} of ${fmtInt(selectionComparedCount)} units · below selection rate`
                            )
                        }
                        testId="hsp-det-kpi-sel-fewer-fatalities"
                        hoverUnits={unitsFewerFatalitiesList}
                        hoverTitle="Units with fewer fatalities · Selection"
                        formula={hspFewerFatalitiesFormula({
                          scope: "selection",
                          ...periodCtx,
                          fewerCount: selectionFewerCount,
                          comparedCount: selectionComparedCount,
                          benchmarkRate: k.fatality_per_100,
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
                  domain="hsp"
                  showRangeChange={false}
                  rangeRateSuffix=" /100"
                  rangeMetaKey={showBaseCompare
                    ? "Total fatalities · Fatalities per 100 accidents · Fatality reduction"
                    : "Total fatalities · Fatalities per 100 accidents"}
                  formatRangeMeta={(r) => {
                    const fatalities = r.latest_killed ?? r.latest_num;
                    const rate = r.latest_rate;
                    const reduction = r.killed_reduction_pct != null
                      ? Number(r.killed_reduction_pct)
                      : reductionPct(r.base_killed ?? r.base_num, r.latest_killed ?? r.latest_num);
                    const reductionTone = reduction > 0
                      ? "text-emerald-700"
                      : reduction < 0
                        ? "text-rose-700"
                        : "text-slate-500";
                    const reductionMark = reduction > 0 ? "▼ " : reduction < 0 ? "▲ " : "";
                    return (
                      <>
                        {fatalities == null ? "—" : `${fmtInt(fatalities)} fatalities`}
                        {" · "}
                        {rate == null ? "—" : `${fmt(rate, 1)}/100`}
                        {showBaseCompare ? (
                          <>
                            {" · "}
                            <span className={reductionTone}>
                              {reduction == null || Number.isNaN(reduction)
                                ? "—"
                                : `${reductionMark}${fmt(Math.abs(reduction), 1)}% fatalities`}
                            </span>
                          </>
                        ) : null}
                      </>
                    );
                  }}
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
                scoreDomain="hsp"
                rows={rangeDashRows.length ? rangeDashRows : dashRows}
                selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                selectedRanges={selectedRangeList(f)}
                maharashtraScore={k.maharashtra_overall_score}
                maharashtraRate={sk.fatality_per_100}
                maharashtraAccidentReduction={maharashtraAccidentReduction}
                maharashtraFatalityReduction={maharashtraFatalityReduction}
                hideChange
                includeAccidentFatalityReduction
                compareMode={showBaseCompare && f.base !== f.latest}
                periodLabel={showBaseCompare && f.base && f.latest ? `${f.base} → ${f.latest}` : (f.latest || f.base || "")}
                rateMetricLabel="Fatality Rate"
                rateAxisLabel="Fatality / 100 accidents"
                onToggleUnit={onToggleUnit}
                onToggleRange={onToggleRange}
                buildExplain={(ctx) => buildHspHierarchyExplain({
                  ...ctx,
                  maharashtraScore: k.maharashtra_overall_score,
                  maharashtraRate: sk.fatality_per_100,
                  maharashtraAccidentReduction,
                  maharashtraFatalityReduction,
                })}
              />

              <Panel
                title={<OverviewChartTitle title={outcomeOverlayTitle} explain={outcomeExplain} testId={outcomeMetric.infoTestId} />}
                subtitle={outcomeSubtitle}
                right={outcomeViewControl}
                testId={outcomeMetric.testId}
              >
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart key={`${outcomeView}-${outcomeGran}`} data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" {...trendAxis} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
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
                          name={outcomeView === "accidents" ? lineName : outcomeMetric.label}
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
              <div className="mt-4" data-testid="hsp-det-unit-charts">
                <ChartsPanel
                  domain="hsp"
                  rows={includedRows(dashRows)}
                  onSelectUnit={onToggleUnit}
                  filterLabel={showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base)}
                  maharashtraScore={k.maharashtra_overall_score}
                  maharashtraRate={sk.fatality_per_100}
                  maharashtraChange={maharashtraFatalityReduction}
                  maharashtraAccidents={maharashtraAvgAccidents}
                  compareMode={showBaseCompare}
                  testId="hsp-det-chart-panel-hsp"
                  footnote="Fatalities/100 accidents = fatalities ÷ accidents × 100 (lower is better). Fatality reduction = % fewer fatalities vs base (positive = improvement). Click a bar to select or deselect that unit."
                />
              </div>
            )}
          </>
        )}
      </div>
    </motion.section>
  );
}
