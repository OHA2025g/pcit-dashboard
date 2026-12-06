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
import ConvictionDashboardPanels from "@/components/ConvictionDashboardPanels";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";
import { fadeUp, staggerFast } from "@/lib/motion";

function OverviewChartTitle({ title, explainId, testId }) {
  const explain = resolveOverviewChartExplain(explainId, title);
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{title}</span>
      <ChartExplainButton explain={explain} testId={testId} />
    </span>
  );
}

const EXEC = {
  primary: "#0F3D5E",
  secondary: "#5B7C99",
  tertiary: "#3D5A80",
  within: "#1A6B6B",
  beyond: "#9B2C2C",
  line: "#0F3D5E",
  stateLine: "#1A6B6B",
  lateLine: "#B45309",
  lateState: "#D97706",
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

export default function TimelinessDetailedOverview() {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [payload, setPayload] = useState(null);
  const [dashRows, setDashRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    api("get", "/meta", { params: { domain: "timeliness" } })
      .then((m) => {
        setMeta(m);
        setF(initialFilters(m));
      })
      .catch((e) => { setError(errMsg(e)); setLoading(false); });
  }, [api]);

  const load = useCallback(() => {
    if (!f) return;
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
    Promise.all([
      api("get", "/timeliness/detailed", { params: filterParams }),
      api("get", "/dashboard", { params: { domain: "timeliness", ...filterParams } }),
    ])
      .then(([res, dash]) => {
        setPayload(res);
        setDashRows(dash?.rows || []);
        setLoading(false);
      })
      .catch((e) => { setError(errMsg(e)); setLoading(false); });
  }, [api, f, meta?.default_period_grain]);

  useEffect(() => { load(); }, [load]);

  const unitCategories = useMemo(() => {
    const map = {};
    for (const r of dashRows) {
      if (r?.unit && r.category) map[r.unit] = r.category;
    }
    return map;
  }, [dashRows]);

  if (error) return <div className="text-rose-700 text-sm" data-testid="timeliness-detailed-error">{error}</div>;
  if (!meta || !f) {
    return <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading overview…</div>;
  }

  const d = payload?.detailed;
  const mode = d?.selection_mode || (d?.unit === "All" ? "all" : "single");
  const isSingle = mode === "single";
  const isAll = mode === "all";
  const unitSummary = summarizeList(d?.units_selected || [], "All units");
  const rangeSummary = summarizeList(d?.ranges_selected || [], "All ranges");
  const categorySummary = d?.category && d.category !== "All" ? d.category : "All categories";
  const k = d?.kpis || {};
  const trend = (d?.unit_trend || []).map((p) => ({ ...p, label: shortPeriod(p.period) }));
  const trendRates = trend.flatMap((p) => [p.rate, p.state_rate, p.beyond_rate, p.state_beyond_rate]).filter((v) => v != null && !Number.isNaN(v));
  const rateYDomain = (() => {
    if (!trendRates.length) return [0, 100];
    const lo = Math.min(...trendRates);
    const hi = Math.max(...trendRates);
    const yMin = lo >= 20 ? 20 : Math.max(0, Math.floor(lo / 5) * 5 - 5);
    const yMax = Math.max(yMin + 10, Math.ceil(hi / 5) * 5 + 5, 100);
    return [yMin, Math.min(100, yMax)];
  })();
  const comparison = d?.comparison || [];
  const topScores = d?.top_scores || [];
  const rateLineName = isAll ? "All units" : isSingle ? "Selected unit" : "Selected units";
  const rangesSelected = Array.isArray(f.range) ? f.range : [];

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="timeliness-detailed">
      <FilterBar
        meta={meta}
        f={f}
        set={setF}
        onReset={() => setF(initialFilters(meta))}
        embedded
        singleSelectUnitRange
        unitCategories={unitCategories}
        testId="timeliness-detailed-filters"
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
              {unitSummary} · {rangeSummary} · {categorySummary} · {d.type}
              {" · "}
              {meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"} · {d.base} → {d.latest}
            </p>

            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              <Kpi
                label="Registered cases"
                value={fmtInt(k.latest_registered)}
                sub={`Base period ${fmtInt(k.base_registered)}`}
                tone="latest"
                testId="tim-det-kpi-registered"
                formula={{
                  description: "Latest-period registered cases (large) vs base-period registered cases (subtitle) for the current selection.",
                  expression: "Latest Σ registered · Base Σ registered",
                  example: `Latest ${fmtInt(k.latest_registered)} · Base ${fmtInt(k.base_registered)}`,
                }}
              />
              <Kpi
                label="Charge-sheeted within time"
                value={fmtInt(k.latest_within)}
                sub={`Base period ${fmtInt(k.base_within)}`}
                tone="latest"
                testId="tim-det-kpi-within"
                formula={{
                  description: "Latest-period within-time chargesheets (large) vs base-period within-time counts (subtitle) for the current selection.",
                  expression: "Latest Σ within · Base Σ within",
                  example: `Latest ${fmtInt(k.latest_within)} · Base ${fmtInt(k.base_within)}`,
                }}
              />
              <Kpi
                label={isAll ? "Statewide in-time rate" : isSingle ? "Unit in-time rate" : "Selection in-time rate"}
                value={`${fmt(k.latest_rate)}%`}
                sub={`Base period ${fmt(k.base_rate)}%`}
                accent
                tone="latest"
                testId="tim-det-kpi-rate"
                formula={{
                  description: "Latest-period in-time rate (large) vs base-period rate (subtitle). Rate = within ÷ registered × 100.",
                  expression: "Latest (Within ÷ Registered) × 100 · Base (Within ÷ Registered) × 100",
                  example: `Latest ${fmt(k.latest_rate)}% (${fmtInt(k.latest_within)} ÷ ${fmtInt(k.latest_registered)}) · Base ${fmt(k.base_rate)}% (${fmtInt(k.base_within)} ÷ ${fmtInt(k.base_registered)})`,
                }}
              />
              <Kpi
                label="Change in in-time rate"
                value={<Delta value={k.improvement} />}
                sub={isAll
                  ? "Statewide change vs base"
                  : `Gap to state ${k.gap_to_state == null ? "—" : `${k.gap_to_state >= 0 ? "+" : ""}${fmt(k.gap_to_state)} pp`}`}
                testId="tim-det-kpi-change"
                formula={{
                  description: isAll
                    ? "Statewide latest in-time rate minus base rate. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change)."
                    : "Selection latest rate minus base rate. Subtitle is selection latest minus statewide latest.",
                  expression: isAll ? "Latest − Base" : "Latest − Base · Gap = Selection − State",
                  example: `${fmt(k.latest_rate)}% − ${fmt(k.base_rate)}%`,
                }}
              />
              <Kpi
                label="Maharashtra Overall Score"
                value={k.maharashtra_overall_score == null ? "—" : fmt(k.maharashtra_overall_score)}
                sub="Avg unit overall score · statewide"
                accent
                testId="tim-det-kpi-mh-score"
                formula={{
                  description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected deadline and Base→Latest window.",
                  expression: "Avg(unit overall score)\nOverall = (perf weight × performance) + (improvement weight × improvement score)",
                  example: k.maharashtra_overall_score == null
                    ? "No scored units"
                    : `Avg overall = ${fmt(k.maharashtra_overall_score)}`,
                }}
              />
              <Kpi
                label="Unit Improved"
                value={k.units_improved == null ? "—" : fmtInt(k.units_improved)}
                sub={
                  k.scored_unit_count == null
                    ? "Units above Maharashtra score"
                    : `${fmtInt(k.units_improved)} of ${fmtInt(k.scored_unit_count)} scored units`
                }
                testId="tim-det-kpi-units-improved"
                formula={{
                  description: "Count of units in the current selection whose overall score is strictly greater than the Maharashtra Overall Score (statewide average).",
                  expression: "Count(unit overall score > Maharashtra Overall Score)",
                  example: k.maharashtra_overall_score == null
                    ? "No statewide score"
                    : `${fmtInt(k.units_improved)} units > ${fmt(k.maharashtra_overall_score)}`,
                }}
              />
            </motion.div>

            {dashRows.length > 0 && (
              <div className="mt-4">
                <ConvictionDashboardPanels rows={dashRows} />
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
              <Panel
                title={
                  <OverviewChartTitle
                    title={isAll ? "Statewide in-time rates" : "Unit and statewide in-time rates"}
                    explainId="rates"
                    testId="tim-det-chart-rates-info"
                  />
                }
                subtitle={isAll ? "All half-years across all units" : "All half-years for the current selection"}
                testId="tim-det-chart-rates"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} domain={rateYDomain} />
                      <Tooltip content={<TipBox unit="%" />} />
                      <Legend />
                      <Line type="monotone" dataKey="rate" name={rateLineName} stroke={EXEC.line} strokeWidth={2.5} dot={{ r: 4, fill: "#fff", stroke: EXEC.line, strokeWidth: 2 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                      {!isAll && (
                        <Line type="monotone" dataKey="state_rate" name="Statewide" stroke={EXEC.stateLine} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title={isAll ? "Statewide registered cases and chargesheets" : "Unit registered cases and chargesheets"}
                    explainId="volumes"
                    testId="tim-det-chart-volumes-info"
                  />
                }
                subtitle="Registered, Within-Time, And Beyond-Time Counts"
                testId="tim-det-chart-volumes"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                      <Tooltip content={<TipBox />} />
                      <Legend />
                      <Bar dataKey="registered" name="Registered" fill={EXEC.tertiary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="within" name="Within time" fill={EXEC.within} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="beyond" name="Beyond time" fill={EXEC.beyond} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title={isAll ? "Statewide beyond-time rates" : "Unit and statewide beyond-time rates"}
                    explainId="beyond"
                    testId="tim-det-chart-beyond-info"
                  />
                }
                subtitle="Late-Rate Charts Use Beyond-Time ÷ Registered"
                testId="tim-det-chart-beyond"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                      <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} domain={rateYDomain} />
                      <Tooltip content={<TipBox unit="%" />} />
                      <Legend />
                      <Line type="monotone" dataKey="beyond_rate" name={rateLineName} stroke={EXEC.lateLine} strokeWidth={2.5} dot={{ r: 4, fill: "#fff", stroke: EXEC.lateLine, strokeWidth: 2 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                      {!isAll && (
                        <Line type="monotone" dataKey="state_beyond_rate" name="Statewide" stroke={EXEC.lateState} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title="Unit, Range And Statewide In-Time Rates"
                    explainId="comparison"
                    testId="tim-det-chart-comparison-info"
                  />
                }
                subtitle="Base Vs Latest For The Current Selection"
                testId="tim-det-chart-comparison"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={comparison} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" />
                      <YAxis type="category" dataKey="label" width={110} tick={{ fill: EXEC.tick, fontSize: 10 }} />
                      <Tooltip content={<TipBox unit="%" />} />
                      <Legend content={<OrderedLegend />} />
                      <Bar dataKey="base_rate" name="Base" fill={EXEC.secondary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                      <Bar dataKey="latest_rate" name="Latest" fill={EXEC.primary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              <Panel
                title={
                  <OverviewChartTitle
                    title="Highest Overall Scores In The Selected Range"
                    explainId="topscores"
                    testId="tim-det-chart-topscores-info"
                  />
                }
                subtitle={!rangesSelected.length ? "Top 5 units statewide" : `Top 5 units in ${rangeSummary}`}
                testId="tim-det-chart-topscores"
              >
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={topScores} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                      <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} domain={[0, 100]} />
                      <YAxis type="category" dataKey="label" width={140} tick={{ fill: EXEC.tick, fontSize: 10 }} />
                      <Tooltip content={<TipBox />} />
                      <Bar dataKey="overall_score" name="Overall score" fill={EXEC.primary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>
          </>
        )}
      </div>
    </motion.section>
  );
}
