import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  Legend,
} from "recharts";
import { Panel } from "@/components/Primitives";
import PeriodShadeBands from "@/components/PeriodShadeBands";
import { MAP_CATEGORY_COLORS, fmt, fmtPP } from "@/lib/format";
import { aggregateByRange, pp, shadeBounds, shortPeriod } from "@/lib/convictionNewDashboard";
import { scoreStatewideOnRangeScale } from "@/lib/rangeScore";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { CHART, OrderedLegend } from "@/lib/chartTheme";
import { steppedPctYDomain } from "@/lib/pctYDomain";

const METRIC_OPTS = [
  { id: "score", label: "Score" },
  { id: "rate", label: "Rate" },
  { id: "change", label: "Change" },
];

function metricValue(row, metric, compareMode) {
  if (metric === "rate") return row.latest_rate;
  if (metric === "change") return compareMode ? row.improvement : null;
  return row.overall_score;
}

function fmtMetric(v, metric) {
  if (v == null || Number.isNaN(Number(v))) return "—";
  if (metric === "rate") return `${Number(v).toFixed(2)}%`;
  if (metric === "change") return pp(v);
  return Number(v).toFixed(1);
}

function Seg({ value, onChange, options, testId }) {
  return (
    <div className="flex flex-wrap gap-1" data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={cn(
            "rounded-sm px-2 py-1 text-[11px] font-semibold border",
            value === o.id
              ? "bg-brand-navy text-white border-brand-navy"
              : "bg-white text-slate-600 border-slate-200 hover:border-teal-600",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function LeaderList({ heading, headingClass, rows, rankClass, compareMode, selectedUnits, onToggleUnit }) {
  return (
    <div>
      <div className={cn("text-[11px] uppercase tracking-[0.12em] font-bold mb-1", headingClass)}>{heading}</div>
      <ul>
        {rows.map((r) => {
          const selected = (selectedUnits || []).includes(r.unit);
          const delta = r.improvement;
          const deltaTone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-500";
          return (
            <li key={r.unit} className="border-b border-slate-100 last:border-0">
              <button
                type="button"
                onClick={() => onToggleUnit?.(r.unit)}
                className={cn(
                  "grid w-full grid-cols-[2.25rem_1fr_auto_auto] items-center gap-2 py-2 text-left hover:bg-slate-50",
                  selected && "bg-slate-50",
                )}
              >
                <span className={cn("text-xs font-bold tabular-nums", rankClass)}>#{r.rank}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-900">{r.unit}</span>
                  <span className="block truncate text-[11px] text-slate-400">
                    {r.range} · {r.latest_rate == null ? "—" : `${fmt(r.latest_rate)}%`}
                  </span>
                </span>
                <span className={cn("text-[11px] font-semibold tabular-nums whitespace-nowrap", deltaTone)}>
                  {compareMode ? (delta == null ? "—" : `${fmtPP(delta)} pp`) : ""}
                </span>
                <span className="text-sm font-bold tabular-nums text-slate-900 min-w-[3rem] text-right">
                  {fmt(r.overall_score, 2)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RangeRankList({ rows, stateScore, compareMode, selectedRanges, onToggleRange }) {
  const tick = stateScore == null ? null : Math.max(0, Math.min(100, Number(stateScore)));
  return (
    <div data-testid="cnd-range-ranking">
      <ul>
        {rows.map((r, i) => {
          const score = Number(r.overall_score);
          const width = Math.max(0, Math.min(100, score));
          const selected = (selectedRanges || []).includes(r.range);
          const delta = r.improvement;
          const deltaTone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-500";
          return (
            <li key={r.range}>
              <button
                type="button"
                onClick={() => onToggleRange?.(r.range)}
                className={cn(
                  "grid w-full grid-cols-[2.25rem_1fr_2.75rem] items-center gap-2 py-1.5 text-left",
                  selected && "bg-sky-50",
                )}
              >
                <span className="text-xs font-bold tabular-nums text-slate-400">#{i + 1}</span>
                <span className="min-w-0">
                  <span className={cn("block truncate text-[12.5px] text-slate-800", selected && "font-semibold text-brand-navy")}>
                    {r.range}{" "}
                    <span className="text-slate-400 font-normal">
                      ({r.unit_count}) · {r.latest_rate == null ? "—" : `${fmt(r.latest_rate)}%`}
                      {compareMode ? (
                        <>
                          {" · "}
                          <span className={deltaTone}>{delta == null ? "—" : `${fmtPP(delta)} pp`}</span>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <span className="relative mt-1 block h-1.5 rounded-sm bg-slate-100">
                    <span className="absolute inset-y-0 left-0 rounded-sm bg-brand-navy" style={{ width: `${width}%` }} />
                    {tick != null ? (
                      <span className="absolute -top-1 bottom-[-4px] w-0.5 bg-orange-600" style={{ left: `${tick}%` }} />
                    ) : null}
                  </span>
                </span>
                <span className="text-right text-sm font-bold tabular-nums text-slate-900">{fmt(score, 1)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-slate-500">
        Maharashtra score <span className="font-bold text-slate-800">{tick == null ? "—" : fmt(tick, 1)}</span>
        {" · click a range to filter"}
      </p>
    </div>
  );
}

function Tip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-sm border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm">
      <div className="font-semibold text-slate-800 mb-0.5">{label}</div>
      {payload.map((p) => (
        <div key={p.dataKey} className="text-slate-600">
          {p.name}: {typeof p.value === "number" ? p.value.toFixed(2) : p.value}
        </div>
      ))}
    </div>
  );
}

export default function NewDashboardCharts({
  rows,
  state,
  compareMode,
  selectedUnits,
  selectedRanges,
  onToggleUnit,
  onToggleRange,
  trendPack,
  trendGran,
  onTrendGran,
  baseLabel,
  latestLabel,
}) {
  const [ladderMetric, setLadderMetric] = useState("score");
  const [unitMetric, setUnitMetric] = useState("score");
  const [howOpen, setHowOpen] = useState(false);
  const api = useApi();
  const [policy, setPolicy] = useState(null);
  useEffect(() => {
    let alive = true;
    api("get", "/policy")
      .then((r) => { if (alive) setPolicy(r?.policy || r || null); })
      .catch(() => { if (alive) setPolicy(null); });
    return () => { alive = false; };
  }, [api]);

  const metricOpts = compareMode ? METRIC_OPTS : METRIC_OPTS.filter((o) => o.id !== "change");
  const safeLadderMetric = !compareMode && ladderMetric === "change" ? "score" : ladderMetric;
  const safeUnitMetric = !compareMode && unitMetric === "change" ? "score" : unitMetric;

  const st = state || {};
  const filtered = rows || [];
  const scoreOpts = useMemo(
    () => ({ domain: "conviction", compareMode, policy }),
    [compareMode, policy],
  );
  const rangeAgg = useMemo(() => aggregateByRange(filtered, scoreOpts), [filtered, scoreOpts]);
  const rangeStatewideScore = useMemo(
    () => scoreStatewideOnRangeScale(filtered, rangeAgg, "conviction", scoreOpts)?.overall_score,
    [filtered, rangeAgg, scoreOpts],
  );

  const ladderData = useMemo(() => {
    const units = (selectedUnits || []).length
      ? filtered.filter((r) => selectedUnits.includes(r.unit))
      : filtered.slice(0, 3);
    const points = [];
    for (const u of units.slice(0, 6)) {
      points.push({ name: u.unit, value: metricValue(u, safeLadderMetric, compareMode) });
      const rg = rangeAgg.find((x) => x.range === u.range);
      if (rg) {
        points.push({
          name: `${u.range} (range)`,
          value: metricValue(rg, safeLadderMetric, compareMode),
        });
      }
    }
    points.push({
      name: "Maharashtra",
      value:
        safeLadderMetric === "rate"
          ? st.latest_rate
          : safeLadderMetric === "change"
            ? st.improvement
            : (rangeStatewideScore ?? st.avg_overall_score),
    });
    const seen = new Set();
    return points.filter((p) => {
      if (seen.has(p.name) || p.value == null) return false;
      seen.add(p.name);
      return true;
    });
  }, [filtered, selectedUnits, rangeAgg, safeLadderMetric, compareMode, st, rangeStatewideScore]);

  const catDist = useMemo(() => {
    const counts = {};
    for (const r of filtered) {
      const c = r.category || "Not scored";
      counts[c] = (counts[c] || 0) + 1;
    }
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  const ranked = useMemo(
    () =>
      [...filtered]
        .filter((r) => r.overall_score != null)
        .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (b.overall_score ?? -1) - (a.overall_score ?? -1)),
    [filtered],
  );
  const sliceN = Math.min(5, Math.ceil(ranked.length / 2));
  const top = ranked.slice(0, sliceN);
  const bottom = ranked.slice(-sliceN).reverse().filter((r) => !top.some((t) => t.unit === r.unit));

  const rangeRank = useMemo(
    () => [...rangeAgg].filter((r) => r.overall_score != null).sort((a, b) => (b.overall_score ?? -1) - (a.overall_score ?? -1)),
    [rangeAgg],
  );

  const rangeRates = useMemo(
    () =>
      [...rangeAgg]
        .map((r) => ({ range: r.range, base: r.base_rate, latest: r.latest_rate }))
        .sort((a, b) => (b.latest ?? -1) - (a.latest ?? -1)),
    [rangeAgg],
  );

  const unitBars = useMemo(
    () =>
      [...filtered]
        .map((r) => ({
          unit: r.unit,
          value: metricValue(r, safeUnitMetric, compareMode),
          category: r.category,
        }))
        .filter((r) => r.value != null)
        .sort((a, b) => (b.value ?? -1) - (a.value ?? -1)),
    [filtered, safeUnitMetric, compareMode],
  );

  const stateTick =
    safeUnitMetric === "rate"
      ? st.latest_rate
      : safeUnitMetric === "change"
        ? st.improvement
        : st.avg_overall_score;

  const trendLines = trendPack?.lines || [];
  const trendData = useMemo(() => {
    const state = trendPack?.state || [];
    return state.map((p) => {
      const row = {
        period: shortPeriod(p.period),
        maharashtra: p.state_rate ?? p.rate,
      };
      for (const line of trendLines) {
        const pt = (line.points || []).find((x) => x.period === p.period);
        row[line.key] = pt?.rate ?? null;
      }
      return row;
    });
  }, [trendPack, trendLines]);

  const trendDomain = useMemo(() => {
    const vals = [];
    for (const row of trendData) {
      if (row.maharashtra != null) vals.push(row.maharashtra);
      for (const line of trendLines) {
        if (row[line.key] != null) vals.push(row[line.key]);
      }
    }
    return steppedPctYDomain(vals.length ? Math.max(...vals) : 0);
  }, [trendData, trendLines]);

  const baseShade = useMemo(
    () => (compareMode ? shadeBounds((trendPack?.state || []).map((p) => p.period), baseLabel) : null),
    [compareMode, trendPack, baseLabel],
  );
  const latestShade = useMemo(
    () => shadeBounds((trendPack?.state || []).map((p) => p.period), latestLabel),
    [trendPack, latestLabel],
  );

  const trendSubtitle = selectedUnits?.length
    ? "Units (solid), their ranges (dashed) and Maharashtra · shaded = periods in use"
    : selectedRanges?.length
      ? "Selected ranges and Maharashtra · shaded = periods in use"
      : "Maharashtra – select ranges or units to add lines · shaded = periods in use";

  return (
    <div className="space-y-4" data-testid="conviction-new-dashboard-charts">
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-3">
          <Panel
            title="Unit Vs Range Vs Maharashtra"
            right={<Seg value={safeLadderMetric} onChange={setLadderMetric} options={metricOpts} testId="cnd-ladder-metric" />}
          >
            <div className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ladderData} margin={{ top: 8, right: 8, left: 0, bottom: 48 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: CHART.tick }} interval={0} angle={-25} textAnchor="end" height={60} />
                  <YAxis tick={{ fontSize: 11, fill: CHART.tick }} />
                  <Tooltip content={<Tip />} />
                  <Bar dataKey="value" name={safeLadderMetric} fill={CHART.navy} radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </div>
        <div className="xl:col-span-2">
          <Panel title="Category Distribution" subtitle="Units Per Category (Current Filters)">
            <div className="h-[280px] flex items-center">
              {catDist.length === 0 ? (
                <div className="text-sm text-slate-500 w-full text-center">No units in view</div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={catDist} dataKey="value" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={2}>
                      {catDist.map((d) => (
                        <Cell key={d.name} fill={MAP_CATEGORY_COLORS[d.name] || "#94A3B8"} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} content={<OrderedLegend />} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel
          title="Top & Bottom Units"
          subtitle={compareMode ? "By overall score · score and change vs base · click to select" : "By overall score · click to select"}
        >
          <LeaderList
            heading={`▲ Top ${top.length}`}
            headingClass="text-emerald-700"
            rows={top}
            rankClass="text-emerald-700"
            compareMode={compareMode}
            selectedUnits={selectedUnits}
            onToggleUnit={onToggleUnit}
          />
          <LeaderList
            heading={`▼ Bottom ${bottom.length}`}
            headingClass="text-rose-700 mt-3"
            rows={bottom}
            rankClass="text-slate-400"
            compareMode={compareMode}
            selectedUnits={selectedUnits}
            onToggleUnit={onToggleUnit}
          />
        </Panel>

        <Panel title="Range Ranking" subtitle="Range Score On The Same 0–100 Scale · Orange Tick = Maharashtra">
          <RangeRankList
            rows={rangeRank}
            stateScore={rangeStatewideScore ?? st.avg_overall_score}
            compareMode={compareMode}
            selectedRanges={selectedRanges}
            onToggleRange={onToggleRange}
          />
        </Panel>

        <Panel
          title="Conviction Rate Trend"
          subtitle={trendSubtitle}
          right={
            <Seg
              value={trendGran}
              onChange={onTrendGran}
              options={[
                { id: "monthly", label: "Monthly" },
                { id: "half_yearly", label: "Half-year" },
              ]}
              testId="cnd-trend-gran"
            />
          }
        >
          <div className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 18, right: 8, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: CHART.tick }}
                  interval={trendGran === "monthly" ? 5 : 0}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: CHART.tick }}
                  domain={trendDomain}
                  tickFormatter={(v) => `${Math.round(v)}%`}
                  width={40}
                />
                <Tooltip formatter={(v) => (v == null ? "—" : `${Number(v).toFixed(2)}%`)} />
                <PeriodShadeBands baseShade={baseShade} latestShade={latestShade} />
                <Line
                  type="monotone"
                  dataKey="maharashtra"
                  name="Maharashtra"
                  stroke="#0f2238"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, stroke: "#0f2238", strokeWidth: 2, fill: "#fff" }}
                  activeDot={{ r: 5 }}
                />
                {trendLines.map((line) => (
                  <Line
                    key={line.key}
                    type="monotone"
                    dataKey={line.key}
                    name={line.name}
                    stroke={line.color}
                    strokeWidth={line.dash ? 1.6 : 2}
                    strokeDasharray={line.dash || undefined}
                    dot={line.dash ? false : { r: 3, stroke: line.color, strokeWidth: 2, fill: "#fff" }}
                    connectNulls
                  />
                ))}
                <Legend content={<OrderedLegend />} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel title={`Conviction Rate By Range · ${shortPeriod(baseLabel)} Vs ${shortPeriod(latestLabel)}`}>
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rangeRates} margin={{ top: 8, right: 8, left: 0, bottom: 48 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                <XAxis dataKey="range" tick={{ fontSize: 11, fill: CHART.tick }} interval={0} angle={-25} textAnchor="end" height={60} />
                <YAxis tick={{ fontSize: 11, fill: CHART.tick }} />
                <Tooltip content={<Tip />} />
                <Legend content={<OrderedLegend />} />
                {compareMode && <Bar dataKey="base" name="Base" fill={CHART.dual[0]} radius={[2, 2, 0, 0]} />}
                <Bar dataKey="latest" name="Latest" fill={CHART.dual[1]} radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel
          title="Every Unit, Ranked"
          subtitle="Click A Bar To Add/Remove That Unit From The Selection"
          right={<Seg value={safeUnitMetric} onChange={setUnitMetric} options={metricOpts} testId="cnd-unit-metric" />}
        >
          <div style={{ height: Math.min(720, Math.max(280, unitBars.length * 22)) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={unitBars}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                onClick={(e) => {
                  const u = e?.activePayload?.[0]?.payload?.unit;
                  if (u) onToggleUnit?.(u);
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
                <XAxis type="number" tick={{ fontSize: 11, fill: CHART.tick }} />
                <YAxis type="category" dataKey="unit" width={110} tick={{ fontSize: 11, fill: CHART.tick }} />
                <Tooltip formatter={(v) => fmtMetric(v, safeUnitMetric)} />
                {stateTick != null && <ReferenceLine x={stateTick} stroke="#EA580C" strokeDasharray="4 4" />}
                <Bar dataKey="value" name={safeUnitMetric} fill={CHART.navy} radius={[0, 2, 2, 0]} cursor="pointer" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <div className="surface-panel rounded-sm">
        <button
          type="button"
          className="w-full text-left px-4 py-3 text-sm font-semibold text-brand-navy flex justify-between"
          onClick={() => setHowOpen((v) => !v)}
          data-testid="cnd-how-ranking"
        >
          How the ranking works
          <span className="text-slate-400">{howOpen ? "−" : "+"}</span>
        </button>
        {howOpen && (
          <div className="px-4 pb-4 text-xs text-slate-600 space-y-2 leading-relaxed border-t border-slate-100 pt-3">
            <p>
              Units use the live policy formula shared with Unit Level Table and DISHA gauges: overall score =
              performance weight × performance score + improvement weight × improvement score (default 70/30).
            </p>
            <p>
              Performance maps the latest conviction rate onto a 0–100 scale. Improvement marks come from
              percentage-point change (latest − base), then × 10 for the improvement score:
            </p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Improvement ≤ 0 pp → 0 marks</li>
              <li>Improvement ≤ 1 pp → 2 marks</li>
              <li>Improvement ≤ 3 pp → 4 marks</li>
              <li>Improvement ≤ 5 pp → 6 marks</li>
              <li>Improvement ≤ 8 pp → 8 marks</li>
              <li>Otherwise (&gt; 8 pp) → 10 marks</li>
            </ul>
            <p>Rank categories come from the same server-side rank bands.</p>
          </div>
        )}
      </div>
    </div>
  );
}
