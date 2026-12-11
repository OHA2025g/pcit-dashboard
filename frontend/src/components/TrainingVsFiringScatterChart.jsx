import { useMemo } from "react";
import {
  ResponsiveContainer, ScatterChart, Scatter, XAxis, YAxis, ZAxis,
  CartesianGrid, Tooltip, ReferenceLine, Cell,
} from "recharts";
import { Panel } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import { CHART, TipBox } from "@/lib/chartTheme";
import { MAP_LEGEND, mapCategoryColor, fmt, toProperCase } from "@/lib/format";
import { resolveOverviewChartExplain } from "@/lib/chartExplain";

const MH = { stroke: "#E07B12", dash: "5 4" };

function niceCeil(value, step = 1) {
  if (!Number.isFinite(value) || value <= 0) return step;
  return Math.ceil(value / step) * step;
}

function axisMax(values, floor = 1) {
  const nums = (values || []).filter((v) => v != null && Number.isFinite(Number(v))).map(Number);
  if (!nums.length) return floor;
  const hi = Math.max(...nums, floor);
  const step = hi > 40 ? 10 : hi > 15 ? 5 : hi > 5 ? 2.5 : 1;
  return Math.min(100, niceCeil(hi * 1.08, step));
}

function LegendDot({ color, dashed, label }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
      {dashed ? (
        <span className="inline-block w-4 h-0 border-t-2 border-dashed shrink-0" style={{ borderColor: color }} aria-hidden />
      ) : (
        <span className="inline-block h-2.5 w-2.5 rounded-full shrink-0" style={{ background: color }} aria-hidden />
      )}
      {label}
    </span>
  );
}

/**
 * Combined Training % vs Firing % scatter — Maharashtra orange crosshairs,
 * category colours, Strong/Weak quadrant labels (HTML Training dashboard).
 */
export default function TrainingVsFiringScatterChart({
  rows = [],
  selectedUnits = [],
  maharashtraTrainingRate = null,
  maharashtraFiringRate = null,
  trainingPeriodLabel = "",
  onToggleUnit = null,
}) {
  const selectedSet = useMemo(
    () => new Set(Array.isArray(selectedUnits) ? selectedUnits : []),
    [selectedUnits],
  );
  const anySelected = selectedSet.size > 0;

  const points = useMemo(() => (
    (rows || [])
      .filter((r) => (
        r?.included !== false
        && r.training_rate != null
        && r.firing_rate != null
        && Number.isFinite(Number(r.training_rate))
        && Number.isFinite(Number(r.firing_rate))
      ))
      .map((r) => {
        const selected = selectedSet.has(r.unit);
        return {
          ...r,
          _x: Number(r.training_rate),
          _y: Number(r.firing_rate),
          selected,
          dimmed: anySelected && !selected,
        };
      })
  ), [rows, selectedSet, anySelected]);

  const xMax = useMemo(
    () => axisMax([...points.map((p) => p._x), maharashtraTrainingRate], 1),
    [points, maharashtraTrainingRate],
  );
  const yMax = useMemo(
    () => Math.min(100, axisMax([...points.map((p) => p._y), maharashtraFiringRate], 1)),
    [points, maharashtraFiringRate],
  );

  const mhX = maharashtraTrainingRate != null && Number.isFinite(Number(maharashtraTrainingRate))
    ? Number(maharashtraTrainingRate)
    : null;
  const mhY = maharashtraFiringRate != null && Number.isFinite(Number(maharashtraFiringRate))
    ? Number(maharashtraFiringRate)
    : null;

  const xLabel = trainingPeriodLabel
    ? `Training: % trained (${trainingPeriodLabel}) →`
    : "Training: % trained →";
  const yLabel = "Firing: % completed →";

  const explain = resolveOverviewChartExplain(
    "training_vs_firing",
    "Training vs firing",
  );

  const onPointClick = (unit) => {
    if (!unit || !onToggleUnit) return;
    onToggleUnit(unit);
  };

  return (
    <Panel
      testId="training-vs-firing-scatter"
      title={(
        <span className="inline-flex items-center gap-2 min-w-0">
          <span>{toProperCase("Training vs firing: where each unit stands")}</span>
          {explain && <ChartExplainButton explain={explain} testId="training-vs-firing-info" />}
        </span>
      )}
      subtitle="Each dot = a unit · orange lines = Maharashtra · colour = category · click a dot to select"
    >
      {points.length === 0 ? (
        <div className="h-[280px] flex items-center justify-center text-sm text-slate-500">
          No units with both training and firing rates for the current filters.
        </div>
      ) : (
        <div className="relative w-full min-w-0 h-[300px]">
          <div
            className="pointer-events-none absolute z-[1] top-3 right-4 text-[11px] font-bold text-emerald-700"
            aria-hidden
          >
            Strong on both
          </div>
          <div
            className="pointer-events-none absolute z-[1] bottom-10 left-12 text-[11px] font-bold text-rose-700"
            aria-hidden
          >
            Weak on both
          </div>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart
              margin={{ top: 22, right: 16, left: 8, bottom: 28 }}
              onClick={(e) => onPointClick(e?.activePayload?.[0]?.payload?.unit)}
            >
              <CartesianGrid strokeDasharray="2 4" stroke={CHART.grid} />
              <XAxis
                type="number"
                dataKey="_x"
                name="Training %"
                domain={[0, xMax]}
                tick={{ fontSize: 11, fill: CHART.tick }}
                tickFormatter={(v) => `${v}%`}
                label={{
                  value: xLabel,
                  position: "insideBottom",
                  offset: -14,
                  style: { fill: CHART.tick, fontSize: 11, fontWeight: 600 },
                }}
              />
              <YAxis
                type="number"
                dataKey="_y"
                name="Firing %"
                domain={[0, yMax]}
                tick={{ fontSize: 11, fill: CHART.tick }}
                width={44}
                tickFormatter={(v) => `${v}%`}
                label={{
                  value: yLabel,
                  angle: -90,
                  position: "insideLeft",
                  offset: 4,
                  style: { fill: CHART.tick, fontSize: 11, fontWeight: 600 },
                }}
              />
              <ZAxis type="number" range={[90, 90]} />
              <Tooltip
                cursor={{ strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0].payload;
                  return (
                    <TipBox
                      active
                      label={row.unit}
                      payload={[
                        { dataKey: "training_rate", name: "Training %", value: row._x, color: CHART.navy },
                        { dataKey: "firing_rate", name: "Firing %", value: row._y, color: MH.stroke },
                      ]}
                      extras={[
                        ["overall_score", "Combined score"],
                        ["category", "Category"],
                        ["range", "Range"],
                        ["rank", "Rank"],
                      ]}
                      unit="%"
                    />
                  );
                }}
              />
              {mhX != null ? (
                <ReferenceLine
                  x={mhX}
                  stroke={MH.stroke}
                  strokeWidth={1.5}
                  strokeDasharray={MH.dash}
                  ifOverflow="extendDomain"
                />
              ) : null}
              {mhY != null ? (
                <ReferenceLine
                  y={mhY}
                  stroke={MH.stroke}
                  strokeWidth={1.5}
                  strokeDasharray={MH.dash}
                  ifOverflow="extendDomain"
                />
              ) : null}
              <Scatter
                name="Units"
                data={points}
                isAnimationActive={false}
                className="cursor-pointer"
                shape={(props) => {
                  const { cx, cy, payload } = props;
                  if (cx == null || cy == null || Number.isNaN(cx) || Number.isNaN(cy)) return null;
                  const selected = !!payload?.selected;
                  return (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={selected ? 6.5 : 5}
                      fill={mapCategoryColor(payload?.category)}
                      stroke={selected ? CHART.navy : "#fff"}
                      strokeWidth={selected ? 2 : 1.2}
                      opacity={payload?.dimmed ? 0.3 : 0.92}
                      className="cursor-pointer"
                      onClick={(evt) => {
                        evt.stopPropagation();
                        onPointClick(payload?.unit);
                      }}
                    />
                  );
                }}
              >
                {points.map((r) => (
                  <Cell key={r.unit} fill={mapCategoryColor(r.category)} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
        {MAP_LEGEND.map((item) => (
          <LegendDot key={item.label} color={item.color} label={item.label} />
        ))}
        <LegendDot
          color={MH.stroke}
          dashed
          label={mhX != null || mhY != null
            ? `Maharashtra${mhX != null ? ` train ${fmt(mhX, 1)}%` : ""}${mhY != null ? ` · fire ${fmt(mhY, 1)}%` : ""}`
            : "Maharashtra"}
        />
      </div>
    </Panel>
  );
}
