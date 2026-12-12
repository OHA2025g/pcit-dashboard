import { useMemo, useState } from "react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, Cell,
} from "recharts";
import { Panel } from "@/components/Primitives";
import PillSwitch from "@/components/PillSwitch";
import { CHART, TipBox } from "@/lib/chartTheme";
import { MAP_LEGEND, mapCategoryColor, fmt } from "@/lib/format";
import { trainingPeriodTargetPct } from "@/lib/trainingForm";
import { steppedPctYDomain } from "@/lib/pctYDomain";
import { aggregateByRangeLegacy } from "@/lib/convictionNewDashboard";
import { aggregateAndScoreRanges, RANGE_CATEGORY_LEGEND } from "@/lib/rangeScore";
import { displayRange, isRangeSelected } from "@/lib/rangeUnitFilters";
import { useIsNarrow } from "@/hooks/useMediaQuery";

const MH = { stroke: "#E07B12", dash: "6 4" };
const TARGET = { stroke: "#178A3C", dash: "6 4" };

/** Parameter above the orange line; number below. */
function MhLineLabel({ viewBox, valueText, paramText }) {
  if (!viewBox) return null;
  const x = (viewBox.x || 0) + (viewBox.width || 0) - 4;
  const y = viewBox.y || 0;
  return (
    <g data-testid="training-mh-line-label">
      <text x={x} y={y - 5} textAnchor="end" fill={MH.stroke} fontSize={11} fontWeight={700}>
        {paramText}
      </text>
      <text x={x} y={y + 13} textAnchor="end" fill={MH.stroke} fontSize={10} fontWeight={600}>
        {valueText}
      </text>
    </g>
  );
}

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

const UNIT_RANKED_TITLES = {
  training: {
    score: "Training Overall Score Ranking",
    rate: "Training % Trained Ranking",
  },
  firing: {
    score: "Firing Overall Score Ranking",
    rate: "Firing % Completed Ranking",
  },
  combined: {
    score: "Training Combined Score Ranking",
    training_score: "Training Score Ranking",
    firing_score: "Firing Score Ranking",
  },
};

function categoryAxisProps(count, narrow = false) {
  if (narrow) {
    if (count <= 10) return { angle: -45, fontSize: 10, height: 78 };
    if (count <= 20) return { angle: -60, fontSize: 9, height: 100 };
    return { angle: -90, fontSize: 8, height: 120 };
  }
  if (count <= 14) return { angle: -35, fontSize: 11, height: 72 };
  if (count <= 28) return { angle: -55, fontSize: 10, height: 100 };
  return { angle: -60, fontSize: 9, height: 110 };
}

function chartHeight(count, narrow = false) {
  return (narrow ? 200 : 220) + categoryAxisProps(count, narrow).height;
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
  groupBy = "range",
}) {
  const firing = chartVariant === "firing";
  const combined = chartVariant === "combined";
  const domainKey = firing ? "firing" : combined ? "combined" : "training";
  const metricOpts = UNIT_METRIC_OPTS[domainKey];
  const [unitMetric, setUnitMetric] = useState("score");
  const narrow = useIsNarrow();

  const hasRanges = (rows || []).some((r) => r.range);
  const byRange = groupBy === "range" && hasRanges;

  const activeUnitMetric = metricOpts.some((o) => o.id === unitMetric)
    ? unitMetric
    : metricOpts[0].id;

  const targetPct = firing || combined
    ? null
    : trainingPeriodTargetPct(f?.latest, { comparison: f?.comparison, grain: f?.period_grain || "monthly" });
  const mhRate = state?.latest_rate ?? null;
  const mhScore = state?.avg_overall_score ?? null;

  const cohortRows = useMemo(() => {
    const base = rows || [];
    if (!byRange) return base;
    const rangeKey = (r) => displayRange(r.range) || "Unassigned";
    if (chartVariant === "training") {
      const grouped = new Map();
      for (const row of base) {
        const key = rangeKey(row);
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(row);
      }
      return aggregateByRangeLegacy(base.map((row) => ({ ...row, range: rangeKey(row) }))).map((rangeRow) => {
        const units = grouped.get(rangeRow.range) || [];
        const scored = units.filter((unit) => unit.category && unit.category !== "Not scored");
        const counts = {};
        scored.forEach((unit) => { counts[unit.category] = (counts[unit.category] || 0) + 1; });
        const maxCount = scored.length ? Math.max(...Object.values(counts)) : 0;
        const tied = Object.keys(counts).filter((category) => counts[category] === maxCount);
        let category = tied[0] || null;
        if (tied.length > 1) {
          let bestAvg = Infinity;
          tied.forEach((label) => {
            const vals = scored.filter((unit) => unit.category === label && unit.overall_score != null).map((unit) => Number(unit.overall_score));
            const mean = vals.length ? vals.reduce((sum, value) => sum + value, 0) / vals.length : Infinity;
            if (mean < bestAvg) {
              bestAvg = mean;
              category = label;
            }
          });
        }
        const ranks = units.map((unit) => unit.rank).filter((rank) => rank != null && Number.isFinite(Number(rank)));
        return {
          ...rangeRow,
          unit: rangeRow.range,
          included: true,
          category,
          rank: ranks.length ? ranks.reduce((sum, rank) => sum + Number(rank), 0) / ranks.length : null,
        };
      });
    }
    return aggregateAndScoreRanges(base, {
      domain: "training",
      chartVariant,
      compareMode: f?.comparison !== "selected",
      rangeKey,
    });
  }, [rows, byRange, chartVariant, f]);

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
    const scored = (cohortRows || []).filter((r) => {
      const v = rawGetter(r);
      return v != null && !Number.isNaN(Number(v)) && r.included !== false;
    });
    const bounds = useRelativeScore ? cohortBounds(scored, rawGetter) : { min: 0, max: 0 };
    return [...scored]
      .map((r) => {
        const raw = Number(rawGetter(r));
        const value = useRelativeScore ? normScore(raw, bounds.min, bounds.max) : raw;
        const label = byRange ? (r.unit || r.range) : r.unit;
        return {
          ...r,
          label,
          raw_value: raw,
          value,
          selected: byRange
            ? isRangeSelected(selectedRanges, label)
            : (Array.isArray(selectedUnits) && selectedUnits.includes(r.unit)),
        };
      })
      .sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0)
        || String(a.label || "").localeCompare(String(b.label || "")));
  }, [cohortRows, activeUnitMetric, selectedUnits, selectedRanges, combined, byRange]);

  const scoreBounds = useMemo(() => {
    const useRelativeScore = activeUnitMetric === "score"
      || activeUnitMetric === "training_score"
      || activeUnitMetric === "firing_score";
    if (!useRelativeScore) return null;
    const rawGetter = (r) => {
      if (activeUnitMetric === "score" && !combined) return r.latest_rate;
      return metricValue(r, activeUnitMetric);
    };
    const scored = (cohortRows || []).filter((r) => {
      const v = rawGetter(r);
      return v != null && !Number.isNaN(Number(v)) && r.included !== false;
    });
    return cohortBounds(scored, rawGetter);
  }, [cohortRows, activeUnitMetric, combined]);

  const unitAxis = categoryAxisProps(unitBarRows.length, narrow);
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
    ? steppedPctYDomain(Math.max(
      0,
      ...unitBarRows.map((r) => r.value).filter((v) => v != null),
      mhRate || 0,
      targetPct || 0,
    ))
    : [0, 100];

  const unitRefs = [];
  if (mhUnitRef != null && Number.isFinite(Number(mhUnitRef))) {
    const mhValue = `${fmt(mhUnitRef, 1)}${isRateMetric ? "%" : ""}`;
    unitRefs.push({
      y: Number(mhUnitRef),
      stroke: MH.stroke,
      isMh: true,
      valueText: mhValue,
      paramText: isRateMetric ? "Maharashtra rate" : "Maharashtra score",
    });
  }
  if (isRateMetric && targetPct != null) {
    unitRefs.push({
      y: Number(targetPct),
      stroke: TARGET.stroke,
      isMh: false,
      label: `Target ${fmt(targetPct, 1)}%`,
    });
  }

  const onBarClick = (label) => {
    if (!label) return;
    if (byRange) {
      if (onToggleRange) onToggleRange(label);
      return;
    }
    if (onToggleUnit) onToggleUnit(label);
  };

  const groupNoun = byRange ? "ranges" : "units";
  const subtitle = `${unitBarRows.length} ${groupNoun} shown · sorted high → low · colour = category · click a bar to add/remove it${useRelativeScore ? " · score = relative 0–100 within this set (best = 100)" : ""}`;
  const rankedTitle = UNIT_RANKED_TITLES[domainKey]?.[activeUnitMetric]
    || UNIT_RANKED_TITLES.training.score;
  const legendItems = byRange && chartVariant !== "training" ? RANGE_CATEGORY_LEGEND : MAP_LEGEND;

  return (
    <div data-testid="training-unit-level-charts">
      <Panel
        testId="training-unit-ranked-chart"
        title={rankedTitle}
        subtitle={subtitle}
        right={(
          <PillSwitch
            value={activeUnitMetric}
            onChange={setUnitMetric}
            options={metricOpts}
            testId="training-unit-ranked-metric"
            ariaLabel={byRange ? "Range ranked metric" : "Unit ranked metric"}
            cols={metricOpts.length}
          />
        )}
      >
        {unitBarRows.length === 0 ? (
          <div className="h-[280px] flex items-center justify-center text-sm text-slate-500">
            {byRange ? "No scored ranges match the current filters." : "No scored units match the current filters."}
          </div>
        ) : (
          <div className="w-full min-w-0" style={{ height: chartHeight(unitBarRows.length, narrow) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={unitBarRows}
                margin={{ top: 18, right: 48, left: 0, bottom: 4 }}
                onClick={(e) => onBarClick(e?.activeLabel)}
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
                  tick={{ fontSize: 11, fill: CHART.tick }}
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
                        ...(byRange
                          ? [["unit_count", "Units"]]
                          : [["range", "Range"]]),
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
                      key={r.label || r.unit}
                      fill={mapCategoryColor(r.category)}
                      stroke={r.selected ? CHART.navy : "transparent"}
                      strokeWidth={r.selected ? 2 : 0}
                    />
                  ))}
                </Bar>
                {unitRefs.map((ref) => (
                  <ReferenceLine
                    key={ref.isMh ? `mh-${ref.y}` : `target-${ref.y}`}
                    y={ref.y}
                    stroke={ref.stroke}
                    strokeWidth={2}
                    strokeDasharray={MH.dash}
                    ifOverflow="extendDomain"
                    label={ref.isMh
                      ? <MhLineLabel valueText={ref.valueText} paramText={ref.paramText} />
                      : {
                        value: ref.label,
                        position: "insideTopRight",
                        fill: ref.stroke,
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
            <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap justify-center gap-x-3 gap-y-1.5">
              {legendItems.map((item) => (
                <LegendSwatch key={item.label} color={item.color} label={item.label} />
              ))}
              <LegendSwatch color={MH.stroke} dashed label="Maharashtra" />
              {isRateMetric && targetPct != null ? (
                <LegendSwatch color={TARGET.stroke} dashed label="Target" />
              ) : null}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
