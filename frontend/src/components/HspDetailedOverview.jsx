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
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { includedRows, unitNamesFromRows } from "@/lib/kpiUnits";
import { reductionPct } from "@/lib/convictionNewDashboard";

const OUTCOME_VIEW_OPTS = [
  { id: "accidents", label: "Accidents" },
  { id: "fatalities", label: "Fatalities" },
  { id: "injured", label: "Injured" },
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
    const rangeListParams = { ...filterParams, range: "All" };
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
  const outcomeMetric = outcomeView === "fatalities"
    ? {
      id: "fatalities",
      label: "Fatalities",
      dataKey: "killed",
      stateKey: "state_killed",
      seriesSuffix: "_killed",
      stroke: EXEC.killed,
      explainId: "rates",
      testId: "hsp-det-chart-outcomes",
      infoTestId: "hsp-det-chart-outcomes-info",
      plainTitle: isAll ? "Statewide Fatalities" : "Unit Fatalities",
    }
    : outcomeView === "injured"
      ? {
        id: "injured",
        label: "Injured",
        dataKey: "injured",
        stateKey: "state_injured",
        seriesSuffix: "_injured",
        stroke: EXEC.injured,
        explainId: "rates",
        testId: "hsp-det-chart-outcomes",
        infoTestId: "hsp-det-chart-outcomes-info",
        plainTitle: isAll ? "Statewide Injured" : "Unit Injured",
      }
      : {
        id: "accidents",
        label: "Accidents",
        dataKey: "accidents",
        stateKey: "state_accidents",
        seriesSuffix: "",
        stroke: EXEC.accidents,
        explainId: "volumes",
        testId: "hsp-det-chart-outcomes",
        infoTestId: "hsp-det-chart-outcomes-info",
        plainTitle: isAll ? "Maharashtra Accidents By Period" : "Unit Accidents By Period",
      };
  const outcomeOverlayTitle = hasOverlaySeries
    ? (hasRangeSeries && hasUnitSeries
      ? `Unit, Range And Maharashtra ${outcomeMetric.label}`
      : hasRangeSeries
        ? `Range And Maharashtra ${outcomeMetric.label}`
        : `Unit And Maharashtra ${outcomeMetric.label}`)
    : outcomeMetric.plainTitle;
  const outcomeSubtitle = hasOverlaySeries
    ? `Selected ${[hasUnitSeries ? "units" : null, hasRangeSeries ? "ranges" : null].filter(Boolean).join(" + ")} with Maharashtra · ${grainLabel.toLowerCase()} · shaded = Base / Latest`
    : `${grainLabel} Counts · shaded = Base / Latest`;
  // Use full period labels for span matching; shadeBounds shortens x1/x2 to match axis ticks.
  const outcomeAxisPeriods = trend.map((p) => p.period || p.label);
  const baseShade = shadeBounds(outcomeAxisPeriods, f.base || d?.base, { shorten: true });
  const latestShade = shadeBounds(outcomeAxisPeriods, f.latest || d?.latest, { shorten: true });
  const periodBands = <PeriodShadeBands baseShade={baseShade} latestShade={latestShade} />;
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
                    formula={{
                      description: "Statewide latest-period accident count (large) vs base-period accident count (subtitle).",
                      expression: "Latest Σ accidents · Base Σ accidents",
                      example: `Latest ${fmtInt(sk.latest_accidents)} · Base ${fmtInt(sk.base_accidents)}`,
                    }}
                  />
                  <Kpi
                    label="Fatalities"
                    value={fmtInt(sk.latest_killed)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_killed)}` : undefined}
                    tone="latest"
                    testId="hsp-det-kpi-state-killed"
                    formula={{
                      description: "Statewide latest-period fatalities (large) vs base-period fatalities (subtitle).",
                      expression: "Latest Σ fatalities · Base Σ fatalities",
                      example: `Latest ${fmtInt(sk.latest_killed)} · Base ${fmtInt(sk.base_killed)}`,
                    }}
                  />
                  <Kpi
                    label="People injured"
                    value={fmtInt(sk.latest_injured)}
                    sub={showBaseCompare ? `Base period ${fmtInt(sk.base_injured)}` : undefined}
                    tone="latest"
                    testId="hsp-det-kpi-state-injured"
                    formula={{
                      description: "Statewide latest-period people injured (large) vs base-period people injured (subtitle).",
                      expression: "Latest Σ injured · Base Σ injured",
                      example: `Latest ${fmtInt(sk.latest_injured)} · Base ${fmtInt(sk.base_injured)}`,
                    }}
                  />
                  <Kpi
                    label="Fatalities per 100 accidents"
                    value={fmt(sk.fatality_per_100, 1)}
                    sub={showBaseCompare ? `Base period ${fmt(sk.base_fatality_per_100, 1)}` : undefined}
                    accent
                    tone="latest"
                    testId="hsp-det-kpi-state-severity"
                    formula={{
                      description: "Statewide latest-period fatalities per 100 accidents (large) vs base-period rate (subtitle). Rate = fatalities ÷ accidents × 100.",
                      expression: "Latest (Fatalities ÷ Accidents) × 100 · Base (Fatalities ÷ Accidents) × 100",
                      example: `Latest ${fmt(sk.fatality_per_100, 1)} (${fmtInt(sk.latest_killed)} ÷ ${fmtInt(sk.latest_accidents)}) · Base ${fmt(sk.base_fatality_per_100, 1)} (${fmtInt(sk.base_killed)} ÷ ${fmtInt(sk.base_accidents)})`,
                    }}
                  />
                  <Kpi
                    label="Maharashtra Overall Score"
                    value={sk.maharashtra_overall_score == null ? "—" : fmt(sk.maharashtra_overall_score)}
                    sub="Avg unit overall score · statewide"
                    accent
                    testId="hsp-det-kpi-state-mh-score"
                    formula={{
                      description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected Base→Latest window.",
                      expression: "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
                      example: sk.maharashtra_overall_score == null
                        ? "No scored units"
                        : `Avg overall = ${fmt(sk.maharashtra_overall_score)}`,
                    }}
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
                    formula={{
                      description: showBaseCompare
                        ? "Count of statewide units whose latest-period fatalities are strictly fewer than base-period fatalities."
                        : "Count of statewide units whose fatality rate (per 100 accidents) is strictly below the Maharashtra average in the selected period.",
                      expression: showBaseCompare
                        ? "Count(latest fatalities < base fatalities)"
                        : "Count(unit fatality rate < Maharashtra fatality rate)",
                      example: stateComparedCount == null
                        ? "No comparable units"
                        : showBaseCompare
                          ? `${fmtInt(stateFewerCount)} of ${fmtInt(stateComparedCount)} units`
                          : `${fmtInt(stateFewerCount)} of ${fmtInt(stateComparedCount)} below ${fmt(sk.fatality_per_100, 1)}`,
                    }}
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
                      formula={{
                        description: "Latest-period accident count (large) vs base-period accident count (subtitle) for the current unit/range selection.",
                        expression: "Latest Σ accidents · Base Σ accidents",
                        example: `Latest ${fmtInt(k.latest_accidents)} · Base ${fmtInt(k.base_accidents)}`,
                      }}
                    />
                    <Kpi
                      label="Fatalities"
                      value={fmtInt(k.latest_killed)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_killed)}` : undefined}
                      tone="latest"
                      testId="hsp-det-kpi-sel-killed"
                      formula={{
                        description: "Latest-period fatalities (large) vs base-period fatalities (subtitle) for the current unit/range selection.",
                        expression: "Latest Σ fatalities · Base Σ fatalities",
                        example: `Latest ${fmtInt(k.latest_killed)} · Base ${fmtInt(k.base_killed)}`,
                      }}
                    />
                    <Kpi
                      label="People injured"
                      value={fmtInt(k.latest_injured)}
                      sub={showBaseCompare ? `Base period ${fmtInt(k.base_injured)}` : undefined}
                      tone="latest"
                      testId="hsp-det-kpi-sel-injured"
                      formula={{
                        description: "Latest-period people injured (large) vs base-period people injured (subtitle) for the current unit/range selection.",
                        expression: "Latest Σ injured · Base Σ injured",
                        example: `Latest ${fmtInt(k.latest_injured)} · Base ${fmtInt(k.base_injured)}`,
                      }}
                    />
                    <Kpi
                      label={isSingle ? "Unit fatalities per 100 accidents" : "Selection fatalities per 100 accidents"}
                      value={fmt(k.fatality_per_100, 1)}
                      sub={showBaseCompare ? `Base period ${fmt(k.base_fatality_per_100, 1)}` : undefined}
                      accent
                      tone="latest"
                      testId="hsp-det-kpi-sel-severity"
                      formula={{
                        description: "Selection latest-period fatalities per 100 accidents (large) vs base-period rate (subtitle). Rate = fatalities ÷ accidents × 100.",
                        expression: "Latest (Fatalities ÷ Accidents) × 100 · Base (Fatalities ÷ Accidents) × 100",
                        example: `Latest ${fmt(k.fatality_per_100, 1)} (${fmtInt(k.latest_killed)} ÷ ${fmtInt(k.latest_accidents)}) · Base ${fmt(k.base_fatality_per_100, 1)} (${fmtInt(k.base_killed)} ÷ ${fmtInt(k.base_accidents)})`,
                      }}
                    />
                    <Kpi
                      label={isSingle ? "Unit Overall Score" : "Selection Overall Score"}
                      value={k.selection_overall_score == null ? "—" : fmt(k.selection_overall_score)}
                      sub={isSingle ? "Unit overall score" : "Avg unit overall score · selection"}
                      accent
                      testId="hsp-det-kpi-sel-score"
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
                        testId="hsp-det-kpi-sel-rank"
                        formula={{
                          description: "Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in fatality-rate rank vs the base period.",
                          expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
                          example: `#${singleUnitRank} of ${fmtInt(poolSize)}${signalUnitRrank != null ? ` · #${signalUnitRrank} in ${rankSignalRow?.range}` : ""}${signalUnitRateMove == null ? "" : ` · rate rank ${signalUnitRateMove > 0 ? `▲${signalUnitRateMove}` : signalUnitRateMove < 0 ? `▼${-signalUnitRateMove}` : "="}`}`,
                        }}
                      />
                    ) : selectedUnitCount > 1 && signalBestRank != null && signalWorstRank != null ? (
                      <Kpi
                        label="Best / worst rank"
                        value={`#${signalBestRank} — #${signalWorstRank}`}
                        sub="Statewide positions in selection"
                        testId="hsp-det-kpi-sel-best-worst-rank"
                        formula={{
                          description: "Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection.",
                          expression: "min(rank), max(rank) over selected scored units",
                          example: `#${signalBestRank} — #${signalWorstRank} · ${fmtInt(scoredSelectedRows.length)} scored units`,
                        }}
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
                        formula={{
                          description: showBaseCompare
                            ? "Count of units in the current selection whose latest-period fatalities are strictly fewer than base-period fatalities."
                            : "Count of units in the current selection whose fatality rate (per 100 accidents) is strictly below the selection average in the selected period.",
                          expression: showBaseCompare
                            ? "Count(latest fatalities < base fatalities)"
                            : "Count(unit fatality rate < selection fatality rate)",
                          example: selectionComparedCount == null
                            ? "No comparable units"
                            : showBaseCompare
                              ? `${fmtInt(selectionFewerCount)} of ${fmtInt(selectionComparedCount)} units`
                              : `${fmtInt(selectionFewerCount)} of ${fmtInt(selectionComparedCount)} below ${fmt(k.fatality_per_100, 1)}`,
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
                  rangeRateSuffix=" /100"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 mt-4">
              <ConvictionHierarchyCompareChart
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
