import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LabelList, ReferenceLine,
} from "recharts";
import { Panel } from "@/components/Primitives";
import PillSwitch from "@/components/PillSwitch";
import ChartExplainButton from "@/components/ChartExplainButton";
import {
  aggregateByRange,
  aggregateByRangeLegacy,
  pp,
  rowAccidentReduction,
  rowFatalityReduction,
  reductionPct,
} from "@/lib/convictionNewDashboard";
import { CHART } from "@/lib/chartTheme";
import { categoryXAxisProps } from "@/lib/chartAxis";
import { fmtDuration, toProperCase } from "@/lib/format";
import { steppedPctYDomain } from "@/lib/pctYDomain";
import { displayRange, isRangeSelected } from "@/lib/rangeUnitFilters";
import { inferRangeScoreDomain, scoreStatewideOnRangeScale } from "@/lib/rangeScore";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/utils";

const DEFAULT_METRIC_OPTS = [
  { id: "score", label: "Overall Score" },
  { id: "rate", label: "Conviction Rate" },
  { id: "change", label: "Change (pp)" },
];

const TIME_IMP_METRIC = { id: "time_imp", label: "Time Improvement" };
const RESP_TIME_METRIC = { id: "resp_time", label: "Response time" };
const ACCIDENT_REDUCTION_METRIC = { id: "acc_reduction", label: "Accident Reduction" };
const FATALITY_REDUCTION_METRIC = { id: "fatality_reduction", label: "Fatality Reduction" };
const HSP_REDUCTION_METRICS = [ACCIDENT_REDUCTION_METRIC, FATALITY_REDUCTION_METRIC];
const FROZEN_METRIC = { id: "frozen", label: "Frozen" };
const RECOVERED_METRIC = { id: "recovered", label: "Recovered" };
const SCORE_DELTA_METRIC = { id: "score_delta", label: "Δ Score" };
const CYBER_RATE_METRICS = [FROZEN_METRIC, RECOVERED_METRIC];
const BEYOND_METRIC = { id: "beyond", label: "Beyond Time Rate" };
const TRAINING_SCORE_METRIC = { id: "training_score", label: "Training Score" };
const FIRING_SCORE_METRIC = { id: "firing_score", label: "Firing Score" };
const TRAINING_COMBINED_SCORE_METRICS = [TRAINING_SCORE_METRIC, FIRING_SCORE_METRIC];
const COMPARE_METRIC_IDS = new Set([
  "change", "time_imp", "acc_reduction", "fatality_reduction", "score_delta",
]);
const PCT_METRIC_IDS = new Set(["rate", "beyond", "frozen", "recovered"]);

const COLORS = {
  unit: "#0F3D5E",
  range: "#5B7C99",
  maharashtra: "#EA580C",
};

const UNIT_LEGEND_ORDER = ["Unit", "Its range", "Maharashtra"];
const RANGE_LEGEND_ORDER = ["Range", "Maharashtra"];

/** Legend follows the left-to-right bar order. Recharts payload is not that order. */
function HierarchyLegend({ payload, mode }) {
  const order = mode === "unit" ? UNIT_LEGEND_ORDER : RANGE_LEGEND_ORDER;
  const byName = new Map((payload || []).map((entry) => [entry.value, entry]));
  const items = order.map((name) => byName.get(name)).filter(Boolean);
  for (const entry of payload || []) {
    if (!items.includes(entry)) items.push(entry);
  }
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 pt-1 text-[11px] text-slate-600">
      {items.map((entry) => (
        <li key={String(entry.value)} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
            style={{ background: entry.color || CHART.navy }}
          />
          <span>{entry.value}</span>
        </li>
      ))}
    </ul>
  );
}

function isSignedMetric(metric) {
  return COMPARE_METRIC_IDS.has(metric);
}

function metricOf(row, metric) {
  if (!row) return null;
  if (metric === "rate") return row.latest_rate;
  if (metric === "beyond") return row.latest_beyond_rate;
  if (metric === "resp_time") return row.latest_total_sec;
  if (metric === "change") return row.improvement;
  if (metric === "time_imp") return row.time_improvement_pct;
  if (metric === "acc_reduction") return rowAccidentReduction(row);
  if (metric === "fatality_reduction") return rowFatalityReduction(row);
  if (metric === "frozen") return row.latest_freeze_pct;
  if (metric === "recovered") return row.latest_recovery_pct;
  if (metric === "score_delta") return row.score_delta;
  if (metric === "training_score") return row.training_score;
  if (metric === "firing_score") return row.firing_score;
  return row.overall_score;
}

function formatMetric(v, metric) {
  if (v == null || Number.isNaN(Number(v))) return "—";
  if (metric === "resp_time") return fmtDuration(v);
  if (PCT_METRIC_IDS.has(metric)) return `${Number(v).toFixed(1)}%`;
  if (metric === "change") return pp(v);
  if (metric === "score_delta") {
    const n = Number(v);
    const sign = n > 0 ? "+" : "";
    return `${sign}${n.toFixed(1)}`;
  }
  if (metric === "time_imp" || metric === "acc_reduction" || metric === "fatality_reduction") {
    const n = Number(v);
    const sign = n > 0 ? "+" : "";
    return `${sign}${n.toFixed(1)}%`;
  }
  return Number(v).toFixed(1);
}

function yDomain(metric, rows, keys) {
  const vals = [];
  for (const row of rows) {
    for (const key of keys) {
      const v = row[key];
      if (v != null && Number.isFinite(Number(v))) vals.push(Number(v));
    }
  }
  if (!vals.length) {
    if (isSignedMetric(metric)) return [-10, 10];
    if (metric === "resp_time") return [0, 600];
    return [0, 100];
  }
  if (isSignedMetric(metric)) {
    const lo = Math.min(...vals, 0);
    const hi = Math.max(...vals, 0);
    const pad = Math.max(2, (hi - lo) * 0.15);
    return [Math.floor(lo - pad), Math.ceil(hi + pad)];
  }
  if (metric === "resp_time") {
    const hi = Math.max(...vals, 0);
    const pad = Math.max(30, hi * 0.1);
    return [0, Math.ceil(hi + pad)];
  }
  if (PCT_METRIC_IDS.has(metric)) {
    return steppedPctYDomain(Math.max(...vals, 0));
  }
  return [0, 100];
}

function ValueLabel(props) {
  const { x, y, width, height, value, metric } = props;
  if (value == null || Number.isNaN(Number(value))) return null;
  const n = Number(value);
  const cx = Number(x) + Number(width || 0) / 2;
  const top = Number(y) || 0;
  const h = Number(height) || 0;
  // Recharts may use signed height for below-baseline bars (y at the tip).
  // Always put the label outside the bar so dark navy/orange fills never cover it.
  const barTop = h >= 0 ? top : top + h;
  const barBottom = h >= 0 ? top + h : top;
  const above = n >= 0;
  const labelY = above ? barTop - 6 : barBottom + 11;
  return (
    <text
      x={cx}
      y={labelY}
      textAnchor="middle"
      dominantBaseline={above ? "auto" : "hanging"}
      fill="#334155"
      className="font-num"
      style={{ fontSize: 10, fontWeight: 700 }}
    >
      {formatMetric(value, metric)}
    </text>
  );
}

function Tip({ active, payload, label, metric }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-sm border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm">
      <div className="font-semibold text-slate-800 mb-0.5">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-1.5 text-slate-600">
          <span className="h-2 w-2 rounded-[2px] shrink-0" style={{ background: p.color }} />
          <span>{p.name}:</span>
          <span className="font-num font-semibold text-slate-900">{formatMetric(p.value, metric)}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Grouped bars: all ranges vs Maharashtra, or selected units vs their range vs Maharashtra.
 * Click a group to toggle that range/unit in the shared filters.
 */
export default function ConvictionHierarchyCompareChart({
  rows = [],
  selectedUnits = [],
  selectedRanges = [],
  maharashtraScore = null,
  maharashtraRate = null,
  maharashtraChange = null,
  maharashtraTimeImprovement = null,
  maharashtraAccidentReduction = null,
  maharashtraFatalityReduction = null,
  maharashtraFreeze = null,
  maharashtraRecovery = null,
  maharashtraScoreDelta = null,
  maharashtraBeyondRate = null,
  maharashtraTime = null,
  includeTimeImprovement = false,
  includeAccidentFatalityReduction = false,
  includeCyberRates = false,
  includeScoreDelta = false,
  includeBeyondRate = false,
  includeResponseTime = false,
  includeTrainingCombinedScores = false,
  hideChange = false,
  hideRateMetric = false,
  compareMode = true,
  scoreDomain: scoreDomainProp = null,
  chartVariant = null,
  periodLabel = "",
  scoreMetricLabel = "Overall Score",
  rateMetricLabel = "Conviction Rate",
  rateAxisLabel = "Conviction Rate (%)",
  beyondAxisLabel = "Beyond Time Rate (%)",
  maharashtraTrainingScore = null,
  maharashtraFiringScore = null,
  onToggleUnit = null,
  onToggleRange = null,
  buildExplain = null,
}) {
  const api = useApi();
  const [policy, setPolicy] = useState(null);
  useEffect(() => {
    let alive = true;
    api("get", "/policy")
      .then((r) => { if (alive) setPolicy(r?.policy || r || null); })
      .catch(() => { if (alive) setPolicy(null); });
    return () => { alive = false; };
  }, [api]);
  const [metric, setMetric] = useState("score");
  const metricOptsBase = [];
  for (const o of DEFAULT_METRIC_OPTS) {
    if (hideChange && o.id === "change") continue;
    if (o.id === "score") {
      metricOptsBase.push({ ...o, label: scoreMetricLabel });
      // 112: Overall Score → Response time → ≤100m % (rate) → Time Improvement
      if (includeResponseTime) metricOptsBase.push(RESP_TIME_METRIC);
      // Training Combined: Overall Score → Training Score → Firing Score → …
      if (includeTrainingCombinedScores) metricOptsBase.push(...TRAINING_COMBINED_SCORE_METRICS);
      continue;
    }
    if (o.id === "rate") {
      if (!hideRateMetric) metricOptsBase.push({ ...o, label: rateMetricLabel });
      // 60-90: insert Beyond Time Rate as the 3rd toggle (after Score + Within rate).
      if (includeBeyondRate) metricOptsBase.push(BEYOND_METRIC);
      continue;
    }
    metricOptsBase.push(o);
  }
  if (includeTimeImprovement) metricOptsBase.push(TIME_IMP_METRIC);
  if (includeAccidentFatalityReduction) metricOptsBase.push(...HSP_REDUCTION_METRICS);
  if (includeCyberRates) metricOptsBase.push(...CYBER_RATE_METRICS);
  if (includeScoreDelta) metricOptsBase.push(SCORE_DELTA_METRIC);
  const metricOpts = compareMode
    ? metricOptsBase
    : metricOptsBase.filter((o) => !COMPARE_METRIC_IDS.has(o.id));
  const allowedMetricIds = new Set(metricOpts.map((o) => o.id));
  const needsCompare = COMPARE_METRIC_IDS.has(metric);
  const safeMetric = (
    (!compareMode && needsCompare) || !allowedMetricIds.has(metric)
  ) ? "score" : metric;

  const included = useMemo(
    () => (rows || [])
      .filter((r) => r.included !== false)
      .map((r) => ({
        ...r,
        range: displayRange(r.range) || r.range || "Unassigned",
      })),
    [rows],
  );
  const scoreDomain = scoreDomainProp || inferRangeScoreDomain(included);
  const legacyRange = scoreDomain === "conviction" || scoreDomain === "timeliness" || scoreDomain === "emergency112" || scoreDomain === "hsp" || scoreDomain === "cybercrime" || (scoreDomain === "training" && chartVariant === "training");
  const scoreOpts = useMemo(
    () => ({ domain: scoreDomain, compareMode, chartVariant, policy }),
    [scoreDomain, compareMode, chartVariant, policy],
  );
  const rangeAgg = useMemo(
    () => (legacyRange ? aggregateByRangeLegacy(included) : aggregateByRange(included, scoreOpts)),
    [included, scoreOpts, legacyRange],
  );
  const rangeStatewide = useMemo(
    () => (legacyRange ? null : scoreStatewideOnRangeScale(included, rangeAgg, scoreDomain, scoreOpts)),
    [included, rangeAgg, scoreDomain, scoreOpts, legacyRange],
  );
  const rangeByName = useMemo(() => {
    const map = new Map();
    rangeAgg.forEach((r) => map.set(r.range, r));
    return map;
  }, [rangeAgg]);

  const derivedState = useMemo(() => {
    let baseDen = 0;
    let baseNum = 0;
    let latestDen = 0;
    let latestNum = 0;
    let latestBeyond = 0;
    let latestFraud = 0;
    let latestFreeze = 0;
    let latestRecover = 0;
    const scores = [];
    const trainingScores = [];
    const firingScores = [];
    const scoreDeltas = [];
    const baseSecs = [];
    const latestSecs = [];
    included.forEach((r) => {
      baseDen += r.base_den || 0;
      baseNum += r.base_num || 0;
      latestDen += r.latest_den || 0;
      latestNum += r.latest_num || 0;
      latestBeyond += Number(r.latest_beyond) || 0;
      latestFraud += Number(r.latest_fraud_amt) || 0;
      latestFreeze += Number(r.latest_freeze_amt) || 0;
      latestRecover += Number(r.latest_recover_amt) || 0;
      if (r.overall_score != null && Number.isFinite(Number(r.overall_score))) scores.push(Number(r.overall_score));
      if (r.training_score != null && Number.isFinite(Number(r.training_score))) {
        trainingScores.push(Number(r.training_score));
      }
      if (r.firing_score != null && Number.isFinite(Number(r.firing_score))) {
        firingScores.push(Number(r.firing_score));
      }
      if (r.score_delta != null && Number.isFinite(Number(r.score_delta))) scoreDeltas.push(Number(r.score_delta));
      if (r.base_total_sec != null && Number.isFinite(Number(r.base_total_sec))) baseSecs.push(Number(r.base_total_sec));
      if (r.latest_total_sec != null && Number.isFinite(Number(r.latest_total_sec))) latestSecs.push(Number(r.latest_total_sec));
    });
    const baseRate = baseDen ? (100 * baseNum) / baseDen : null;
    const latestRate = latestDen ? (100 * latestNum) / latestDen : null;
    const avgBase = baseSecs.length ? baseSecs.reduce((a, b) => a + b, 0) / baseSecs.length : null;
    const avgLatest = latestSecs.length ? latestSecs.reduce((a, b) => a + b, 0) / latestSecs.length : null;
    return {
      score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      training_score: trainingScores.length
        ? trainingScores.reduce((a, b) => a + b, 0) / trainingScores.length
        : null,
      firing_score: firingScores.length
        ? firingScores.reduce((a, b) => a + b, 0) / firingScores.length
        : null,
      rate: latestRate,
      beyond: latestDen ? (100 * latestBeyond) / latestDen : null,
      resp_time: avgLatest,
      change: latestRate != null && baseRate != null ? latestRate - baseRate : null,
      time_imp:
        avgBase != null && avgLatest != null && avgBase
          ? ((avgBase - avgLatest) / avgBase) * 100
          : null,
      acc_reduction: reductionPct(baseDen, latestDen),
      fatality_reduction: reductionPct(baseNum, latestNum),
      frozen: latestFraud ? (100 * latestFreeze) / latestFraud : null,
      recovered: latestFraud ? (100 * latestRecover) / latestFraud : null,
      score_delta: scoreDeltas.length
        ? scoreDeltas.reduce((a, b) => a + b, 0) / scoreDeltas.length
        : null,
    };
  }, [included]);

  const mahValue = useMemo(() => {
    if (safeMetric === "rate") return maharashtraRate ?? derivedState.rate;
    if (safeMetric === "beyond") return maharashtraBeyondRate ?? derivedState.beyond;
    if (safeMetric === "resp_time") return maharashtraTime ?? derivedState.resp_time;
    if (safeMetric === "change") return maharashtraChange ?? derivedState.change;
    if (safeMetric === "time_imp") return maharashtraTimeImprovement ?? derivedState.time_imp;
    if (safeMetric === "acc_reduction") return maharashtraAccidentReduction ?? derivedState.acc_reduction;
    if (safeMetric === "fatality_reduction") {
      return maharashtraFatalityReduction ?? derivedState.fatality_reduction;
    }
    if (safeMetric === "frozen") return maharashtraFreeze ?? derivedState.frozen;
    if (safeMetric === "recovered") return maharashtraRecovery ?? derivedState.recovered;
    if (safeMetric === "score_delta") {
      const rangeMode = !(selectedUnits || []).length;
      if (legacyRange) return maharashtraScoreDelta ?? derivedState.score_delta;
      return (rangeMode ? rangeStatewide?.score_delta : null)
        ?? maharashtraScoreDelta
        ?? derivedState.score_delta;
    }
    const rangeMode = !(selectedUnits || []).length;
    if (safeMetric === "training_score") {
      if (legacyRange) return maharashtraTrainingScore ?? derivedState.training_score;
      return (rangeMode ? rangeStatewide?.training_score : null)
        ?? maharashtraTrainingScore
        ?? derivedState.training_score;
    }
    if (safeMetric === "firing_score") {
      if (legacyRange) return maharashtraFiringScore ?? derivedState.firing_score;
      return (rangeMode ? rangeStatewide?.firing_score : null)
        ?? maharashtraFiringScore
        ?? derivedState.firing_score;
    }
    if (legacyRange) return maharashtraScore ?? derivedState.score;
    if (rangeMode) return rangeStatewide?.overall_score ?? maharashtraScore ?? derivedState.score;
    return maharashtraScore ?? derivedState.score;
  }, [
    safeMetric,
    maharashtraRate,
    maharashtraBeyondRate,
    maharashtraTime,
    maharashtraChange,
    maharashtraTimeImprovement,
    maharashtraAccidentReduction,
    maharashtraFatalityReduction,
    maharashtraFreeze,
    maharashtraRecovery,
    maharashtraScoreDelta,
    maharashtraTrainingScore,
    maharashtraFiringScore,
    maharashtraScore,
    derivedState,
    rangeStatewide,
    selectedUnits,
    legacyRange,
  ]);

  const unitsSelected = (selectedUnits || []).length > 0;
  const mode = unitsSelected ? "unit" : "range";
  const lowerBetter = safeMetric === "resp_time";

  const chartRows = useMemo(() => {
    if (mode === "unit") {
      return (selectedUnits || [])
        .map((unitName) => {
          const unit = included.find((r) => r.unit === unitName);
          if (!unit) return null;
          const rangeRow = rangeByName.get(unit.range);
          return {
            key: unit.unit,
            name: unit.unit,
            unit: metricOf(unit, safeMetric),
            its_range: metricOf(rangeRow, safeMetric),
            maharashtra: mahValue,
            unitId: unit.unit,
            rangeId: unit.range,
          };
        })
        .filter(Boolean);
    }

    // When ranges are selected in the filter, show only those ranges (hide the rest).
    const ranges = selectedRanges?.length
      ? rangeAgg.filter((r) => isRangeSelected(selectedRanges, r.range))
      : rangeAgg;
    return [...ranges]
      .map((r) => ({
        key: r.range,
        name: String(r.range || "").replace(/\s+Range$/i, "") || r.range,
        range: metricOf(r, safeMetric),
        maharashtra: mahValue,
        rangeId: r.range,
      }))
      .filter((r) => r.range != null)
      .sort((a, b) => (
        lowerBetter
          ? (Number(a.range) || Infinity) - (Number(b.range) || Infinity)
          : (Number(b.range) || -Infinity) - (Number(a.range) || -Infinity)
      ));
  }, [mode, selectedUnits, selectedRanges, included, rangeAgg, rangeByName, safeMetric, mahValue, lowerBetter]);

  const keys = mode === "unit" ? ["unit", "its_range", "maharashtra"] : ["range", "maharashtra"];
  const domain = yDomain(safeMetric, chartRows, keys);

  let metricLabel = `${scoreMetricLabel} (0–100)`;
  if (safeMetric === "training_score") metricLabel = "Training Score (0–100)";
  else if (safeMetric === "firing_score") metricLabel = "Firing Score (0–100)";
  else if (safeMetric === "rate") metricLabel = rateAxisLabel;
  else if (safeMetric === "beyond") metricLabel = beyondAxisLabel;
  else if (safeMetric === "resp_time") metricLabel = "Response time (mm:ss · lower is better)";
  else if (safeMetric === "change") metricLabel = "Change (pp)";
  else if (safeMetric === "time_imp") metricLabel = "response time improvement vs base (% faster)";
  else if (safeMetric === "acc_reduction") metricLabel = "Accident reduction vs base (%)";
  else if (safeMetric === "fatality_reduction") metricLabel = "Fatality reduction vs base (%)";
  else if (safeMetric === "frozen") metricLabel = "Frozen % (of fraud amount)";
  else if (safeMetric === "recovered") metricLabel = "Recovered % (of fraud amount)";
  else if (safeMetric === "score_delta") {
    metricLabel = "change in performance score vs base (points; latest − base, each scored 40/40/20 within its own period)";
  }

  const title = mode === "unit" ? "Unit Vs Its Range Vs Maharashtra" : "Range Vs Maharashtra";
  const subtitle = [
    metricLabel,
    periodLabel || null,
    mode === "unit"
      ? "selected units · click a group to remove it"
      : selectedRanges?.length
        ? "selected ranges · click a group to remove it"
        : "pick units in the filter (or click bars below) to see Unit → Range → Maharashtra",
  ].filter(Boolean).join(" · ");
  const hierarchyExplain = typeof buildExplain === "function"
    ? buildExplain({
      metric: safeMetric,
      mode,
      compareMode,
      periodLabel,
    })
    : null;
  const titleNode = hierarchyExplain
    ? (
      <span className="inline-flex items-center gap-2 min-w-0">
        <span className="min-w-0">{toProperCase(title)}</span>
        <ChartExplainButton explain={hierarchyExplain} testId="ov-det-hierarchy-compare-info" />
      </span>
    )
    : toProperCase(title);

  const handleClick = (entry) => {
    if (!entry) return;
    if (mode === "unit" && entry.unitId) onToggleUnit?.(entry.unitId);
    else if (mode === "range" && entry.rangeId) onToggleRange?.(entry.rangeId);
  };

  return (
    <Panel
      title={titleNode}
      subtitle={subtitle}
      right={(
        <PillSwitch
          value={safeMetric}
          onChange={setMetric}
          options={metricOpts}
          testId="ov-det-hierarchy-metric"
          ariaLabel="Comparison metric"
          cols={metricOpts.length}
        />
      )}
      testId="ov-det-hierarchy-compare"
    >
      {chartRows.length === 0 ? (
        <div className="h-64 flex items-center justify-center text-sm text-slate-500">
          No scored ranges or units to compare for the current filters.
        </div>
      ) : (
        <div className={cn("w-full min-w-0", chartRows.length > 6 ? "h-80" : "h-72")}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartRows}
              margin={{
                top: 22,
                right: 12,
                left: 0,
                // Extra room under negative Change (pp) tips so outside labels are not clipped.
                bottom: isSignedMetric(safeMetric) ? 22 : 8,
              }}
              barCategoryGap="18%"
              barGap={3}
            >
              <CartesianGrid stroke={CHART.grid} strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="name"
                {...categoryXAxisProps(chartRows.length)}
              />
              <YAxis
                domain={domain}
                tick={{ fill: CHART.tick, fontSize: 11 }}
                width={safeMetric === "resp_time" ? 52 : 42}
                tickFormatter={(v) => (
                  safeMetric === "resp_time"
                    ? fmtDuration(v)
                    : (PCT_METRIC_IDS.has(safeMetric) ? `${v}` : String(v))
                )}
              />
              <Tooltip content={<Tip metric={safeMetric} />} />
              <Legend content={<HierarchyLegend mode={mode} />} />
              {isSignedMetric(safeMetric) ? (
                <ReferenceLine y={0} stroke="#334155" strokeDasharray="3 3" />
              ) : null}
              {mode === "unit" ? (
                <>
                  <Bar
                    dataKey="unit"
                    name="Unit"
                    fill={COLORS.unit}
                    radius={[2, 2, 0, 0]}
                    cursor="pointer"
                    onClick={(d) => handleClick(d?.payload)}
                  >
                    <LabelList dataKey="unit" content={(p) => <ValueLabel {...p} metric={safeMetric} />} />
                  </Bar>
                  <Bar
                    dataKey="its_range"
                    name="Its range"
                    fill={COLORS.range}
                    radius={[2, 2, 0, 0]}
                    cursor="pointer"
                    onClick={(d) => handleClick(d?.payload)}
                  >
                    <LabelList dataKey="its_range" content={(p) => <ValueLabel {...p} metric={safeMetric} />} />
                  </Bar>
                  <Bar
                    dataKey="maharashtra"
                    name="Maharashtra"
                    fill={COLORS.maharashtra}
                    radius={[2, 2, 0, 0]}
                    cursor="pointer"
                    onClick={(d) => handleClick(d?.payload)}
                  >
                    <LabelList dataKey="maharashtra" content={(p) => <ValueLabel {...p} metric={safeMetric} />} />
                  </Bar>
                </>
              ) : (
                <>
                  <Bar
                    dataKey="range"
                    name="Range"
                    fill={COLORS.unit}
                    radius={[2, 2, 0, 0]}
                    cursor="pointer"
                    onClick={(d) => handleClick(d?.payload)}
                  >
                    <LabelList dataKey="range" content={(p) => <ValueLabel {...p} metric={safeMetric} />} />
                  </Bar>
                  <Bar
                    dataKey="maharashtra"
                    name="Maharashtra"
                    fill={COLORS.maharashtra}
                    radius={[2, 2, 0, 0]}
                    cursor="pointer"
                    onClick={(d) => handleClick(d?.payload)}
                  >
                    <LabelList dataKey="maharashtra" content={(p) => <ValueLabel {...p} metric={safeMetric} />} />
                  </Bar>
                </>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}
