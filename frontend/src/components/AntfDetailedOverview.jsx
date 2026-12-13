import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import FilterBar from "@/components/FilterBar";
import PillSwitch from "@/components/PillSwitch";
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import ConvictionHierarchyCompareChart from "@/components/ConvictionHierarchyCompareChart";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, toProperCase } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { periodXAxisProps } from "@/lib/chartAxis";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { defaultPeriodWindow, monthToQuarterLabel } from "@/lib/periodFilters";
import { rangeCohortParams, selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";
import { unitNamesFromRows } from "@/lib/kpiUnits";

const TREND_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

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

function rollQuarterMeetings(points) {
  const groups = new Map();
  const order = [];
  for (const p of points || []) {
    const key = monthToQuarterLabel(p.period) || p.period;
    if (!groups.has(key)) {
      order.push(key);
      groups.set(key, []);
    }
    groups.get(key).push(p);
  }
  return order.map((key) => {
    const rows = groups.get(key) || [];
    const meetings = rows.reduce((s, r) => s + (Number(r.meetings) || 0), 0);
    const state = rows.reduce((s, r) => s + (Number(r.state_meetings) || 0), 0);
    return { period: key, label: key, meetings, state_meetings: state };
  });
}

export default function AntfDetailedOverview() {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [payload, setPayload] = useState(null);
  const [dashRows, setDashRows] = useState([]);
  const [rangeDashRows, setRangeDashRows] = useState([]);
  const [monthlyTrend, setMonthlyTrend] = useState([]);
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
    api("get", "/meta", { params: { domain: "antf" } })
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
      grain: f.period_grain || meta.default_period_grain || "monthly",
    };
    const monthlyPeriods = meta.period_grains?.monthly?.periods || meta.periods || [];
    const monthlyWin = defaultPeriodWindow(monthlyPeriods, "monthly");
    const trendParams = {
      ...filterParams,
      grain: "monthly",
      base: monthlyWin.base || f.base,
      latest: monthlyPeriods[monthlyPeriods.length - 1] || f.latest,
    };
    const dashParams = {
      domain: "antf",
      type: f.type || "All",
      ...filterParams,
    };
    Promise.all([
      api("get", "/antf/detailed", { params: filterParams }),
      api("get", "/dashboard", { params: dashParams }),
      api("get", "/dashboard", { params: { ...dashParams, ...rangeCohortParams(filterParams, f.unit) } }),
      api("get", "/antf/detailed", { params: trendParams }),
    ])
      .then(([res, dash, rangeDash, trendRes]) => {
        setPayload(res);
        setDashRows(dash?.rows || []);
        setRangeDashRows(rangeDash?.rows || []);
        const detail = (trendRes || res)?.detailed || {};
        const stateBy = Object.fromEntries((detail.state_trend || []).map((p) => [p.period, p]));
        setMonthlyTrend((detail.unit_trend || []).map((p) => ({
          ...p,
          label: p.period,
          state_meetings: stateBy[p.period]?.meetings ?? null,
        })));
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

  if (error) return <div className="text-rose-700 text-sm" data-testid="antf-detailed-error">{error}</div>;
  if (!meta || !f) {
    return <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading overview…</div>;
  }

  const d = payload?.detailed;
  const k = d?.kpis || {};
  const showBaseCompare = f?.comparison !== "selected";
  const unitsImprovedList = unitNamesFromRows(
    dashRows,
    (r) => r.improvement != null && Number(r.improvement) > 0,
  );
  const trend = trendGran === "quarterly"
    ? rollQuarterMeetings(monthlyTrend)
    : monthlyTrend.map((p) => ({ ...p, label: String(p.period || "").replace(/20(\d{2})/, "$1") }));
  const rateExplain = resolveOverviewChartExplain("antf_meetings", "ANTF meetings");
  const trendAxis = periodXAxisProps(trend.length, { quarterly: trendGran === "quarterly" });
  const scored = fmtInt(k.scored_unit_count);
  const top = k.top_unit ? `#1 ${k.top_unit}` : "";
  const momNote = d?.mom_scored ? "MoM included in score" : "MoM YTD shown · scored on full Jan–Oct only";

  return (
    <div data-testid="antf-detailed-overview">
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
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" data-testid="antf-overview-kpis">
            {showBaseCompare && (
              <Kpi testId="antf-ov-base-meetings" label="Base meetings" value={fmtInt(k.base_meetings)} sub={f.base} />
            )}
            <Kpi
              testId="antf-ov-latest-meetings"
              label={showBaseCompare ? "Latest meetings" : "Meetings"}
              value={fmtInt(k.latest_meetings)}
              sub={f.latest}
              accent
            />
            <Kpi testId="antf-ov-mom" label="MoM uploaded (YTD)" value={fmtInt(k.mom_uploaded)} sub={momNote} />
            <Kpi testId="antf-ov-marks" label="Total marks" value={fmtInt(k.total_marks)} sub={d?.mom_scored ? "Meetings×3 + MoM×2" : "Meetings×3"} accent />
            {showBaseCompare && (
              <Kpi testId="antf-ov-improvement" label="Improvement" value={<Delta value={k.improvement} suffix="" />} sub="Latest − base meetings" />
            )}
            <Kpi testId="antf-ov-attention" label="Units needing attention" value={fmtInt(k.units_needing_attention)} sub="Needs Improvement + Low" />
            <Kpi testId="antf-ov-score" label="Maharashtra Overall Score" value={fmt(k.maharashtra_overall_score, 1)} sub={`${scored} scored${top ? ` · ${top}` : ""}`} accent />
            {showBaseCompare && (
              <Kpi
                testId="antf-ov-improved"
                label="Units improved"
                value={fmtInt(k.units_improved)}
                sub={`${fmtInt(k.units_compared)} compared`}
                hoverUnits={unitsImprovedList}
                hoverTitle="Units improved"
                formula={{
                  description: "Count of units in the current selection whose meeting count improved versus the base period.",
                  expression: "Count(latest meetings − base meetings > 0)",
                  example: `${fmtInt(k.units_improved)} of ${fmtInt(k.units_compared)} compared units`,
                }}
              />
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
                domain="antf"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 mt-4">
            <ConvictionHierarchyCompareChart
              scoreDomain="antf"
              rows={rangeDashRows.length ? rangeDashRows : dashRows}
              selectedUnits={Array.isArray(f.unit) ? f.unit : []}
              selectedRanges={selectedRangeList(f)}
              maharashtraScore={k.maharashtra_overall_score}
              maharashtraRate={null}
              maharashtraChange={k.improvement}
              compareMode={showBaseCompare && f.base !== f.latest}
              periodLabel={showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base || "")}
              rateMetricLabel="Meetings"
              rateAxisLabel="Meetings"
              onToggleUnit={onToggleUnit}
              onToggleRange={onToggleRange}
            />

            <Panel
              title={(
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span>{toProperCase("Meetings by period")}</span>
                  {rateExplain && <ChartExplainButton explain={rateExplain} testId="antf-trend-info" />}
                </span>
              )}
              subtitle={trendGran === "quarterly" ? "Quarterly meeting counts" : "Monthly meeting counts"}
              right={<PillSwitch value={trendGran} onChange={setTrendGran} options={TREND_OPTS} testId="antf-trend-grain" />}
              testId="antf-trend-chart"
            >
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                    <CartesianGrid stroke={CHART.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="label" {...trendAxis} />
                    <YAxis tick={{ fill: CHART.tick, fontSize: 11 }} width={40} allowDecimals={false} />
                    <Tooltip content={<TipBox />} />
                    <Legend content={<OrderedLegend />} />
                    <Line type="monotone" dataKey="meetings" name="Selection" stroke={CHART.navy} strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="state_meetings" name="Maharashtra" stroke="#E07B12" strokeDasharray="6 4" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
