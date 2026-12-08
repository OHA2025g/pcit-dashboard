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
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { aggregateTrendByQuarter, defaultPeriodWindow, shadeBounds } from "@/lib/periodFilters";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { countUnitsOnTrack, trainingPeriodTargetPct } from "@/lib/trainingForm";
import { unitNamesFromRows, unitsAboveOverallScore } from "@/lib/kpiUnits";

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
  const scored = fmtInt(k.scored_unit_count);
  const top = k.top_unit ? `#1 ${k.top_unit}` : "";
  const combined = f.type === "Combined";
  const targetPct = trainingPeriodTargetPct(f.latest);
  const gap = (k.latest_rate != null && targetPct != null) ? (k.latest_rate - targetPct) : null;
  const stillToTrain = (k.latest_den != null && k.latest_num != null && targetPct != null)
    ? Math.max(0, Math.round((targetPct / 100) * k.latest_den - k.latest_num))
    : null;
  const onTrack = countUnitsOnTrack(dashRows.length ? dashRows : [], targetPct);
  const targetSub = targetPct == null ? f.latest : `100% a year · pro-rated for ${f.latest}`;
  const firingPool = (dashRows || []).filter((r) => r?.latest_rate != null && r.included !== false);
  const firingRanked = [...firingPool].sort((a, b) => (b.latest_rate || 0) - (a.latest_rate || 0));
  const firingBest = firingRanked[0] || null;
  const firingWorst = firingRanked.length ? firingRanked[firingRanked.length - 1] : null;
  const firingStill = (k.latest_den != null && k.latest_num != null)
    ? Math.max(0, Math.round(k.latest_den - k.latest_num))
    : (k.latest_beyond ?? null);
  const firingAboveStateList = unitNamesFromRows(
    firingPool,
    (r) => k.latest_rate != null && Number(r.latest_rate) > Number(k.latest_rate),
  );
  const firingAboveState = firingAboveStateList.length;
  const tw = Math.round(((payload?.detailed?.training_weight ?? 0.5) * 100));
  const fw = Math.round(((payload?.detailed?.firing_weight ?? (1 - (payload?.detailed?.training_weight ?? 0.5))) * 100));
  const combinedBestUnit = k.top_unit || null;
  const combinedAbove = k.units_above_state;
  const combinedAboveList = unitsAboveOverallScore(dashRows, k.maharashtra_overall_score);
  const combinedPoolN = k.scored_unit_count;
  const onTrackList = unitNamesFromRows(
    dashRows,
    (r) => targetPct != null && r.latest_rate != null && Number(r.latest_rate) >= Number(targetPct),
  );
  const firePeriodLabel = payload?.detailed?.firing_period || "YTD";
  const kpiGridClass = "xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto";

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
          <div className={`mt-4 grid grid-cols-1 sm:grid-cols-2 ${kpiGridClass} gap-3`} data-testid="training-overview-kpis">
            {firing ? (
              <>
                <Kpi testId="training-ov-officers" tone="latest" label="Total Officers and Men" value={fmtInt(k.latest_den)} sub={f.latest} />
                <Kpi testId="training-ov-completed" tone="latest" label="Completed Firing" value={fmtInt(k.latest_num)} sub={f.latest} />
                <Kpi testId="training-ov-rate" tone="latest" label="% Firing Completed" value={`${fmt(k.latest_rate)}%`} sub={f.latest} accent />
                <Kpi testId="training-ov-still" label="Still to Complete" value={fmtInt(firingStill)} sub="Annual target: 100% of officers and men" />
                <Kpi
                  testId="training-ov-best-lowest"
                  label="Best / Lowest unit"
                  value={<span className="text-base leading-snug">{firingBest?.unit || "—"}</span>}
                  sub={firingBest
                    ? `${fmt(firingBest.latest_rate)}% · lowest: ${firingWorst?.unit || "—"} ${fmt(firingWorst?.latest_rate)}%`
                    : f.latest}
                />
                <Kpi testId="training-ov-score" label="Maharashtra score" value={fmt(k.maharashtra_overall_score)} sub={`${scored} scored${top ? ` · ${top}` : ""}`} accent />
                <Kpi
                  testId="training-ov-above-state"
                  label="Units Above State Rate"
                  value={`${fmtInt(firingAboveState)} / ${fmtInt(firingPool.length)}`}
                  sub="% completed higher than Maharashtra"
                  hoverUnits={firingAboveStateList}
                  hoverTitle="Units Above State Rate"
                />
              </>
            ) : combined ? (
              <>
                <Kpi testId="training-ov-train-pct" tone="latest" label="Training: % Trained" value={`${fmt(k.training_rate ?? k.latest_rate)}%`} sub={`${f.base} → ${f.latest}${targetPct != null ? ` · target ${fmt(targetPct)}%` : ""}`} />
                <Kpi testId="training-ov-fire-pct" tone="latest" label="Firing: % Completed" value={`${fmt(k.firing_rate)}%`} sub={firePeriodLabel} accent />
                <Kpi testId="training-ov-train-score" label="Training Score" value={fmt(k.training_score)} sub={`Weight ${tw}%`} />
                <Kpi testId="training-ov-fire-score" label="Firing Score" value={fmt(k.firing_score)} sub={`Weight ${fw}%`} />
                <Kpi testId="training-ov-score" label="Maharashtra Combined Score" value={fmt(k.maharashtra_overall_score)} sub={`${scored} scored`} accent />
                <Kpi
                  testId="training-ov-best-unit"
                  label="Best Unit"
                  value={<span className="text-base leading-snug">{combinedBestUnit || "—"}</span>}
                  sub={k.top_overall_score != null ? `Combined ${fmt(k.top_overall_score)}` : (top || f.latest)}
                />
                <Kpi
                  testId="training-ov-above-state"
                  label="Units Above State Rate"
                  value={`${fmtInt(combinedAbove)} / ${fmtInt(combinedPoolN)}`}
                  sub="Combined score higher than Maharashtra"
                  hoverUnits={combinedAboveList}
                  hoverTitle="Units Above State Rate"
                />
              </>
            ) : (
              <>
                <Kpi testId="training-ov-officers" tone="latest" label="Total Officers and Men" value={fmtInt(k.latest_den)} sub={f.latest} />
                <Kpi testId="training-ov-completed" tone="latest" label="Completed Training" value={fmtInt(k.latest_num)} sub={f.latest} />
                <Kpi testId="training-ov-rate" tone="latest" label="% Training Completed" value={`${fmt(k.latest_rate)}%`} sub={f.latest} accent />
                <Kpi testId="training-ov-target" label="Target for this period" value={targetPct == null ? "—" : `${fmt(targetPct)}%`} sub={targetSub} />
                <Kpi testId="training-ov-gap" label="Gap to target" value={<Delta value={gap} />} sub={stillToTrain == null ? f.latest : `Still to train: ${fmtInt(stillToTrain)}`} />
                <Kpi testId="training-ov-score" label="Maharashtra score" value={fmt(k.maharashtra_overall_score)} sub={`${scored} scored${top ? ` · ${top}` : ""}`} accent />
                <Kpi
                  testId="training-ov-on-track"
                  label="Units on track"
                  value={`${fmtInt(onTrack.onTrack)} / ${fmtInt(onTrack.pool)}`}
                  sub="At or above the period target"
                  hoverUnits={onTrackList}
                  hoverTitle="Units on track"
                />
              </>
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
        </>
      )}
    </div>
  );
}
