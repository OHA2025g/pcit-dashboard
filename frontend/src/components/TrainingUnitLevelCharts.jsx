import { useMemo, useState } from "react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, Cell, LabelList,
} from "recharts";
import { Panel } from "@/components/Primitives";
import PillSwitch from "@/components/PillSwitch";
import { CHART, TipBox } from "@/lib/chartTheme";
import { MAP_LEGEND, mapCategoryColor, fmt } from "@/lib/format";
import { shortPeriod } from "@/lib/periodFilters";
import { trainingPeriodTargetPct } from "@/lib/trainingForm";
import { displayRange, isRangeSelected } from "@/lib/rangeUnitFilters";
import { useIsNarrow } from "@/hooks/useMediaQuery";

const MH = { stroke: "#E07B12", dash: "6 4" };
const TARGET = { stroke: "#178A3C", dash: "6 4" };
const ABOVE = "#12385C";
const BELOW = "#8FA6BD";

const VIEW_OPTS = [
  { id: "ranked", label: "Every unit" },
  { id: "vs_target", label: "Vs target" },
];

const UNIT_METRIC_OPTS = {
  training: [
    { id: "score", label: "Overall score" },
    { id: "rate", label: "% trained" },
  ],
  firing: [
    { id: "score", label: "Overall score" },
    { id: "rate", label: "% completed" },
  ],
  combined: [
    { id: "score", label: "Combined score" },
    { id: "training_score", label: "Training score" },
    { id: "firing_score", label: "Firing score" },
  ],
};

const RR_OPTS = [
  { id: "range", label: "Ranges" },
  { id: "unit", label: "Units" },
];

function categoryAxisProps(count, narrow = false) {
  if (narrow) {
    if (count <= 10) return { angle: -45, fontSize: 9, height: 78 };
    if (count <= 20) return { angle: -60, fontSize: 8, height: 100 };
    return { angle: -90, fontSize: 7, height: 120 };
  }
  if (count <= 14) return { angle: -35, fontSize: 10, height: 72 };
  if (count <= 28) return { angle: -55, fontSize: 9, height: 100 };
  return { angle: -60, fontSize: 8, height: 110 };
}

function chartHeight(count, narrow = false) {
  return (narrow ? 200 : 220) + categoryAxisProps(count, narrow).height;
}

function shortRangeLabel(name) {
  return String(name || "").replace(/\s+Range$/i, "").trim() || name;
}

function rate(num, den) {
  return den ? (100 * num) / den : null;
}

function avg(vals) {
  const nums = vals.filter((v) => v != null && !Number.isNaN(Number(v)));
  return nums.length ? nums.reduce((a, b) => a + Number(b), 0) / nums.length : null;
}

function aggregateRanges(rows) {
  const groups = new Map();
  for (const r of rows || []) {
    const key = displayRange(r.range) || "Unassigned";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.entries()].map(([rangeName, units]) => {
    const latest_num = units.reduce((s, u) => s + (Number(u.latest_num) || 0), 0);
    const latest_den = units.reduce((s, u) => s + (Number(u.latest_den) || 0), 0);
    return {
      key: rangeName,
      label: shortRangeLabel(rangeName),
      range: rangeName,
      unit_count: units.length,
      latest_rate: rate(latest_num, latest_den),
      latest_num,
      latest_den,
      overall_score: avg(units.map((u) => u.overall_score)),
      training_score: avg(units.map((u) => u.training_score)),
      firing_score: avg(units.map((u) => u.firing_score)),
      _isRange: true,
    };
  });
}

function metricValue(row, metricId) {
  if (metricId === "rate") return row.latest_rate;
  if (metricId === "training_score") return row.training_score;
  if (metricId === "firing_score") return row.firing_score;
  return row.overall_score;
}

/** HTML-dashboard style: map a metric onto 0–100 within the current cohort (best = 100). */
function normScore(value, minV, maxV) {
  if (value == null || Number.isNaN(Number(value))) return null;
  const v = Number(value);
  if (!Number.isFinite(minV) || !Number.isFinite(maxV) || maxV === minV) return 50;
  return Math.max(0, Math.min(100, ((v - minV) / (maxV - minV)) * 100));
}

function cohortBounds(rows, getter) {
  const vals = (rows || [])
    .map((r) => getter(r))
    .filter((v) => v != null && !Number.isNaN(Number(v)))
    .map(Number);
  if (!vals.length) return { min: 0, max: 0 };
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

function periodTitle(base, latest) {
  if (!latest) return "";
  if (!base || base === latest) return shortPeriod(latest) || latest;
  const a = shortPeriod(base) || base;
  const b = shortPeriod(latest) || latest;
  if (/^[A-Za-z]{3}/.test(String(base)) && /^[A-Za-z]{3}/.test(String(latest))) {
    const am = String(base).match(/^([A-Za-z]{3})/);
    const bm = String(latest).match(/^([A-Za-z]{3})\s+(20\d{2})/);
    if (am && bm) return `${am[1]}–${bm[1]} ${bm[2]}`;
  }
  return `${a} → ${b}`;
}

function LegendSwatch({ color, dashed, label }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
      {dashed ? (
        <span className="inline-block w-4 h-0 border-t-2 border-dashed shrink-0" style={{ borderColor: color }} aria-hidden />
      ) : (
        <span className="inline-block h-2.5 w-2.5 rounded-[2px] shrink-0" style={{ background: color }} aria-hidden />
      )}
      {label}
    </span>
  );
}

export default function TrainingUnitLevelCharts({
  rows = [],
  state = null,
  f,
  selectedUnits = [],
  selectedRanges = [],
  onToggleUnit,
  onToggleRange,
  chartVariant = "training",
}) {
  const firing = chartVariant === "firing";
  const combined = chartVariant === "combined";
  const domainKey = firing ? "firing" : combined ? "combined" : "training";
  const metricOpts = UNIT_METRIC_OPTS[domainKey];
  const [view, setView] = useState("ranked");
  const [unitMetric, setUnitMetric] = useState("score");
  const [rrMode, setRrMode] = useState("range");
  const narrow = useIsNarrow();

  const activeUnitMetric = metricOpts.some((o) => o.id === unitMetric)
    ? unitMetric
    : metricOpts[0].id;
  const showRanked = view === "ranked";

  const targetPct = firing || combined ? null : trainingPeriodTargetPct(f?.latest);
  const mhRate = state?.latest_rate ?? null;
  const mhScore = state?.avg_overall_score ?? null;
  const periodLabel = periodTitle(f?.base, f?.latest);
  const rateNoun = firing ? "% completed" : "% trained";
  const vsLine = firing ? mhRate : targetPct;

  const unitBarRows = useMemo(() => {
    // Ranking marks×10 collapse every unit under 5% trained to score 0, so bars vanish.
    // Match the HTML Unit Level chart: Overall score = % trained (or completion) scaled
    // 0–100 within the current cohort so every unit keeps a visible relative bar.
    const useRelativeScore = activeUnitMetric === "score"
      || activeUnitMetric === "training_score"
      || activeUnitMetric === "firing_score";
    const rawGetter = (r) => {
      if (activeUnitMetric === "score" && !combined) return r.latest_rate;
      return metricValue(r, activeUnitMetric);
    };
    const scored = (rows || []).filter((r) => {
      const v = rawGetter(r);
      return v != null && !Number.isNaN(Number(v)) && r.included !== false;
    });
    const bounds = useRelativeScore ? cohortBounds(scored, rawGetter) : { min: 0, max: 0 };
    return [...scored]
      .map((r) => {
        const raw = Number(rawGetter(r));
        const value = useRelativeScore ? normScore(raw, bounds.min, bounds.max) : raw;
        return {
          ...r,
          label: r.unit,
          raw_value: raw,
          value,
          selected: Array.isArray(selectedUnits) && selectedUnits.includes(r.unit),
        };
      })
      .sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0)
        || String(a.unit || "").localeCompare(String(b.unit || "")));
  }, [rows, activeUnitMetric, selectedUnits, combined]);

  const scoreBounds = useMemo(() => {
    const useRelativeScore = activeUnitMetric === "score"
      || activeUnitMetric === "training_score"
      || activeUnitMetric === "firing_score";
    if (!useRelativeScore) return null;
    const rawGetter = (r) => {
      if (activeUnitMetric === "score" && !combined) return r.latest_rate;
      return metricValue(r, activeUnitMetric);
    };
    const scored = (rows || []).filter((r) => {
      const v = rawGetter(r);
      return v != null && !Number.isNaN(Number(v)) && r.included !== false;
    });
    return cohortBounds(scored, rawGetter);
  }, [rows, activeUnitMetric, combined]);

  const rateRows = useMemo(() => {
    if (rrMode === "unit") {
      const pool = (rows || []).filter((r) => r.latest_rate != null && r.included !== false);
      return [...pool]
        .sort((a, b) => (Number(b.latest_rate) || 0) - (Number(a.latest_rate) || 0)
          || String(a.unit || "").localeCompare(String(b.unit || "")))
        .map((r) => ({
          key: r.unit,
          label: r.unit,
          value: Number(r.latest_rate),
          latest_num: r.latest_num,
          latest_den: r.latest_den,
          range: r.range,
          selected: Array.isArray(selectedUnits) && selectedUnits.includes(r.unit),
          _isRange: false,
        }));
    }
    return aggregateRanges((rows || []).filter((r) => r.included !== false))
      .filter((r) => r.latest_rate != null)
      .sort((a, b) => (Number(b.latest_rate) || 0) - (Number(a.latest_rate) || 0)
        || String(a.label || "").localeCompare(String(b.label || "")))
      .map((r) => ({
        ...r,
        value: Number(r.latest_rate),
        selected: isRangeSelected(selectedRanges, r.range),
      }));
  }, [rows, rrMode, selectedUnits, selectedRanges]);

  const unitAxis = categoryAxisProps(unitBarRows.length, narrow);
  const rateAxis = categoryAxisProps(rateRows.length, narrow);
  const isRateMetric = activeUnitMetric === "rate";
  const useRelativeScore = !isRateMetric;
  const mhUnitRef = (() => {
    if (isRateMetric) return mhRate;
    if (!scoreBounds) return mhScore;
    const rawMh = (!combined && activeUnitMetric === "score")
      ? mhRate
      : (activeUnitMetric === "training_score" || activeUnitMetric === "firing_score"
        ? null
        : mhScore);
    if (rawMh == null) return normScore(mhScore, scoreBounds.min, scoreBounds.max);
    return normScore(rawMh, scoreBounds.min, scoreBounds.max);
  })();
  const unitMetricLabel = metricOpts.find((o) => o.id === activeUnitMetric)?.label || "Overall score";
  const unitYDomain = isRateMetric
    ? (() => {
      const vals = unitBarRows.map((r) => r.value).filter((v) => v != null);
      const hi = Math.max(10, ...(vals.length ? vals : [0]), mhRate || 0, targetPct || 0);
      if ((targetPct || 0) >= 40) return [0, 100];
      return [0, Math.min(100, Math.ceil((hi + 2) / 5) * 5)];
    })()
    : [0, 100];

  const unitRefs = [];
  if (mhUnitRef != null && Number.isFinite(Number(mhUnitRef))) {
    unitRefs.push({
      y: Number(mhUnitRef),
      stroke: MH.stroke,
      label: `Maharashtra ${fmt(mhUnitRef, 1)}${isRateMetric ? "%" : ""}`,
    });
  }
  if (isRateMetric && targetPct != null) {
    unitRefs.push({
      y: Number(targetPct),
      stroke: TARGET.stroke,
      label: `Target ${fmt(targetPct, 1)}%`,
    });
  }

  const rateRefs = [];
  if (mhRate != null && Number.isFinite(Number(mhRate))) {
    rateRefs.push({ y: Number(mhRate), stroke: MH.stroke, label: `Maharashtra ${fmt(mhRate, 1)}%` });
  }
  if (targetPct != null) {
    rateRefs.push({ y: Number(targetPct), stroke: TARGET.stroke, label: `Target ${fmt(targetPct, 1)}%` });
  }

  const onUnitClick = (label) => {
    if (!label || !onToggleUnit) return;
    onToggleUnit(label);
  };
  const onRateClick = (row) => {
    if (!row) return;
    if (row._isRange) onToggleRange?.(row.range);
    else onToggleUnit?.(row.key);
  };

  const rateTitle = firing
    ? `% firing completed by ${rrMode === "unit" ? "unit" : "range"}: YTD`
    : `% trained by ${rrMode === "unit" ? "unit" : "range"} vs target: ${periodLabel}`;

  const rateScope = rrMode === "unit"
    ? (selectedUnits.length
      ? `${selectedUnits.length} selected unit${selectedUnits.length > 1 ? "s" : ""}`
      : selectedRanges.length
        ? `Units in selected range${selectedRanges.length > 1 ? "s" : ""}`
        : "All units")
    : "All ranges";

  const showValueLabels = rateRows.length <= 14;
  const title = showRanked ? "Every unit, ranked" : rateTitle;
  const subtitle = showRanked
    ? `${unitBarRows.length} units shown · sorted high → low · colour = category · click a bar to add/remove it${useRelativeScore ? " · score = relative 0–100 within this set (best = 100)" : ""}`
    : `${rateScope} · sorted high → low · click to select/deselect`;

  const headerRight = (
    <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-end gap-2 w-full">
      <PillSwitch
        value={view}
        onChange={setView}
        options={VIEW_OPTS}
        testId="training-unit-level-view"
        ariaLabel="Unit level chart view"
        cols={2}
      />
      {showRanked ? (
        <PillSwitch
          value={activeUnitMetric}
          onChange={setUnitMetric}
          options={metricOpts}
          testId="training-unit-ranked-metric"
          ariaLabel="Unit ranked metric"
          cols={metricOpts.length}
        />
      ) : (
        <PillSwitch
          value={rrMode}
          onChange={setRrMode}
          options={RR_OPTS}
          testId="training-rate-vs-target-mode"
          ariaLabel="Range or unit view"
          cols={2}
        />
      )}
    </div>
  );

  return (
    <div data-testid="training-unit-level-charts">
      <Panel
        testId={showRanked ? "training-unit-ranked-chart" : "training-rate-vs-target-chart"}
        title={title}
        subtitle={subtitle}
        right={headerRight}
      >
        {showRanked ? (
          unitBarRows.length === 0 ? (
            <div className="h-[280px] flex items-center justify-center text-sm text-slate-500">
              No scored units match the current filters.
            </div>
          ) : (
            <div className="w-full min-w-0" style={{ height: chartHeight(unitBarRows.length, narrow) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={unitBarRows}
                  margin={{ top: 18, right: 48, left: 0, bottom: 4 }}
                  onClick={(e) => onUnitClick(e?.activeLabel)}
                >
                  <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} vertical={false} />
                  <XAxis
                    dataKey="label"
                    interval={0}
                    angle={unitAxis.angle}
                    textAnchor="end"
                    height={unitAxis.height}
                    tick={{ fontSize: unitAxis.fontSize, fill: CHART.tick }}
                    minTickGap={0}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: CHART.tick }}
                    width={40}
                    domain={unitYDomain}
                    unit={isRateMetric ? "%" : undefined}
                  />
                  <Tooltip
                    content={(props) => (
                      <TipBox
                        {...props}
                        unit={isRateMetric ? "%" : ""}
                        extras={[
                          ...(useRelativeScore
                            ? [["raw_value", (!combined && activeUnitMetric === "score")
                              ? (firing ? "% completed" : "% trained")
                              : "Source value"]]
                            : []),
                          ["category", "Category"],
                          ["range", "Range"],
                          ["rank", "Rank"],
                        ]}
                      />
                    )}
                    cursor={{ fill: CHART.cursor }}
                  />
                  <Bar
                    dataKey="value"
                    name={unitMetricLabel}
                    radius={[2, 2, 0, 0]}
                    className="cursor-pointer"
                    isAnimationActive
                    animationDuration={CHART.animationDuration}
                  >
                    {unitBarRows.map((r) => (
                      <Cell
                        key={r.unit}
                        fill={mapCategoryColor(r.category)}
                        stroke={r.selected ? CHART.navy : "transparent"}
                        strokeWidth={r.selected ? 2 : 0}
                      />
                    ))}
                  </Bar>
                  {unitRefs.map((ref) => (
                    <ReferenceLine
                      key={ref.label}
                      y={ref.y}
                      stroke={ref.stroke}
                      strokeWidth={2}
                      strokeDasharray={MH.dash}
                      ifOverflow="extendDomain"
                      label={{
                        value: ref.label,
                        position: "insideTopRight",
                        fill: ref.stroke,
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
              <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap justify-center gap-x-3 gap-y-1.5">
                {MAP_LEGEND.map((item) => (
                  <LegendSwatch key={item.label} color={item.color} label={item.label} />
                ))}
                <LegendSwatch color={MH.stroke} dashed label="Maharashtra" />
                {isRateMetric && targetPct != null ? (
                  <LegendSwatch color={TARGET.stroke} dashed label="Target" />
                ) : null}
              </div>
            </div>
          )
        ) : (
          rateRows.length === 0 ? (
            <div className="h-[280px] flex items-center justify-center text-sm text-slate-500">
              No rate data for the current filters.
            </div>
          ) : (
            <div className="w-full min-w-0" style={{ height: chartHeight(rateRows.length, narrow) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={rateRows}
                  margin={{ top: showValueLabels ? 22 : 12, right: 48, left: 0, bottom: 4 }}
                  onClick={(e) => {
                    const label = e?.activeLabel;
                    const row = rateRows.find((r) => r.label === label);
                    onRateClick(row);
                  }}
                >
                  <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} vertical={false} />
                  <XAxis
                    dataKey="label"
                    interval={0}
                    angle={rateAxis.angle}
                    textAnchor="end"
                    height={rateAxis.height}
                    tick={{ fontSize: rateAxis.fontSize, fill: CHART.tick }}
                    minTickGap={0}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: CHART.tick }}
                    width={42}
                    domain={[0, 100]}
                    unit="%"
                  />
                  <Tooltip
                    content={(props) => (
                      <TipBox
                        {...props}
                        unit="%"
                        extras={rrMode === "unit"
                          ? [["range", "Range"], ["latest_num", "Trained / completed"], ["latest_den", "Headcount"]]
                          : [["unit_count", "Units"], ["latest_num", "Trained / completed"], ["latest_den", "Headcount"]]}
                      />
                    )}
                    cursor={{ fill: CHART.cursor }}
                  />
                  <Bar
                    dataKey="value"
                    name={rateNoun}
                    radius={[2, 2, 0, 0]}
                    className="cursor-pointer"
                    isAnimationActive
                    animationDuration={CHART.animationDuration}
                  >
                    {rateRows.map((r) => {
                      const above = vsLine == null ? true : Number(r.value) >= Number(vsLine);
                      return (
                        <Cell
                          key={r.key}
                          fill={above ? ABOVE : BELOW}
                          stroke={r.selected ? CHART.navy : "transparent"}
                          strokeWidth={r.selected ? 2 : 0}
                        />
                      );
                    })}
                    {showValueLabels ? (
                      <LabelList
                        dataKey="value"
                        position="top"
                        formatter={(v) => (v == null ? "" : `${Number(v).toFixed(1)}%`)}
                        style={{ fill: CHART.tick, fontSize: 9, fontWeight: 600 }}
                      />
                    ) : null}
                  </Bar>
                  {rateRefs.map((ref) => (
                    <ReferenceLine
                      key={ref.label}
                      y={ref.y}
                      stroke={ref.stroke}
                      strokeWidth={2}
                      strokeDasharray={MH.dash}
                      ifOverflow="extendDomain"
                      label={{
                        value: ref.label,
                        position: "insideTopRight",
                        fill: ref.stroke,
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
              <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap justify-center gap-x-3 gap-y-1.5">
                <LegendSwatch
                  color={ABOVE}
                  label={firing ? "At/above Maharashtra" : "At/above target"}
                />
                <LegendSwatch
                  color={BELOW}
                  label={firing ? "Below Maharashtra" : "Below target"}
                />
                {targetPct != null ? (
                  <LegendSwatch color={TARGET.stroke} dashed label={`Target ${fmt(targetPct, 1)}%`} />
                ) : null}
                {mhRate != null ? (
                  <LegendSwatch color={MH.stroke} dashed label={`Maharashtra ${fmt(mhRate, 1)}%`} />
                ) : null}
              </div>
              {vsLine == null && !firing ? (
                <p className="pt-1 text-[11px] text-slate-500">
                  No period target for the current selection — bars use a single colour.
                </p>
              ) : null}
            </div>
          )
        )}
      </Panel>
    </div>
  );
}
