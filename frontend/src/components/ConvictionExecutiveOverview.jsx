import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, PieChart, Pie, Cell, ReferenceLine, ReferenceArea,
} from "recharts";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, fmtDate } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { fadeUp, staggerFast } from "@/lib/motion";
import { aggregateTrendByQuarter, clampLatestToBase, periodsAtOrBefore, shadeBounds } from "@/lib/periodFilters";
import PillSwitch from "@/components/PillSwitch";

/** Settled professional palette — navy / slate / teal, clear but restrained. */
const EXEC = {
  primary: "#0F3D5E",      // brand navy — latest / main
  secondary: "#5B7C99",    // steel blue — base / comparison
  tertiary: "#3D5A80",     // mid navy — trial volumes
  convicted: "#1A6B6B",    // settled teal — convicted
  gain: "#2D6A4F",         // forest green
  decline: "#9B2C2C",      // deep red
  line: "#0F3D5E",         // navy trend
  grid: "#E8EEF2",
  tick: "#475569",
  zero: "#94A3B8",
};
const COURT_COLORS = ["#0F3D5E", "#1A6B6B"]; // JMFC navy · Session teal

const TREND_GRAN_OPTS = [
  { id: "monthly", label: "Month" },
  { id: "quarterly", label: "Quarter" },
];

function courtLabel(type, courtOptions) {
  const hit = (courtOptions || []).find((o) => o.value === type);
  if (hit) return hit.label;
  return type;
}

const FilterField = ({ label, value, onChange, options, testId, disabledOptions = [] }) => (
  <div className="min-w-0">
    <div className="text-[10px] uppercase tracking-[0.14em] font-semibold text-slate-500 mb-1.5">{label}</div>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 rounded-sm bg-white text-sm border-slate-200 focus:ring-2 focus:ring-teal-600/35" data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72 rounded-sm">
        {options.map((o) => {
          const disabled = disabledOptions.includes(o.value);
          return (
            <SelectItem
              key={o.value}
              value={o.value}
              disabled={disabled}
              className={disabled ? "text-slate-400 opacity-50" : undefined}
            >
              {o.label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  </div>
);

export default function ConvictionExecutiveOverview({ d: initial }) {
  const api = useApi();
  const seed = initial?.executive;
  const [type, setType] = useState(seed?.type || initial?.type || "Both JMFC and Session");
  const [grain, setGrain] = useState(initial?.period_grain || initial?.default_period_grain || "monthly");
  const [base, setBase] = useState(seed?.base || initial?.base || "");
  const [latest, setLatest] = useState(seed?.latest || initial?.latest || "");
  const [payload, setPayload] = useState(initial?.executive ? {
    as_of: initial.as_of,
    executive: initial.executive,
    periods: initial.periods || [],
    types: initial.types || [],
    court_options: initial.court_options || [],
    period_grain: initial.period_grain,
    period_grains: initial.period_grains,
    period_grain_options: initial.period_grain_options,
    default_period_grain: initial.default_period_grain,
  } : null);
  const [loading, setLoading] = useState(!initial?.executive);
  const [error, setError] = useState(null);
  const [trendGran, setTrendGran] = useState("monthly");
  const [monthlyTrendRows, setMonthlyTrendRows] = useState(
    () => (initial?.period_grain === "monthly" || !initial?.period_grain
      ? (initial?.executive?.period_trend || [])
      : []),
  );
  const grainMetaRef = useRef(initial?.period_grains || null);
  useEffect(() => {
    if (payload?.period_grains) grainMetaRef.current = payload.period_grains;
  }, [payload?.period_grains]);

  const load = useCallback(() => {
    if (!type || !base || !latest) return;
    setLoading(true);
    setError(null);
    const grains = grainMetaRef.current || initial?.period_grains;
    const monthlyPeriods = grains?.monthly?.periods || [];
    const monthlyBase = monthlyPeriods[Math.max(0, monthlyPeriods.length - 2)] || base;
    const monthlyLatest = monthlyPeriods[monthlyPeriods.length - 1] || latest;
    Promise.all([
      api("get", "/conviction/executive", { params: { type, base, latest, grain } }),
      api("get", "/conviction/executive", {
        params: { type, base: monthlyBase, latest: monthlyLatest, grain: "monthly" },
      }),
    ])
      .then(([res, monthlyRes]) => {
        setPayload(res);
        setMonthlyTrendRows(monthlyRes?.executive?.period_trend || []);
        setLoading(false);
      })
      .catch((e) => {
        setError(errMsg(e));
        setLoading(false);
      });
  }, [api, type, base, latest, grain, initial?.period_grains]);

  useEffect(() => {
    if ((!base || !latest) && !payload?.periods?.length) {
      api("get", "/conviction/executive", { params: { grain } })
        .then((res) => {
          setPayload(res);
          setType(res.executive?.type || res.types?.[res.types.length - 1]);
          setBase(res.executive?.base || "");
          setLatest(res.executive?.latest || "");
          if (res.period_grain) setGrain(res.period_grain);
          const monthlyPeriods = res.period_grains?.monthly?.periods || [];
          if (res.period_grain === "monthly") {
            setMonthlyTrendRows(res.executive?.period_trend || []);
            setLoading(false);
            return;
          }
          const monthlyBase = monthlyPeriods[Math.max(0, monthlyPeriods.length - 2)];
          const monthlyLatest = monthlyPeriods[monthlyPeriods.length - 1];
          if (!monthlyBase || !monthlyLatest) {
            setMonthlyTrendRows([]);
            setLoading(false);
            return;
          }
          return api("get", "/conviction/executive", {
            params: {
              type: res.executive?.type || res.types?.[res.types.length - 1],
              base: monthlyBase,
              latest: monthlyLatest,
              grain: "monthly",
            },
          }).then((monthlyRes) => {
            setMonthlyTrendRows(monthlyRes?.executive?.period_trend || []);
            setLoading(false);
          });
        })
        .catch((e) => { setError(errMsg(e)); setLoading(false); });
      return;
    }
    load();
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const courtOptions = useMemo(() => {
    if (payload?.court_options?.length) return payload.court_options;
    const types = payload?.types || initial?.types || [];
    return types.map((t) => ({ value: t, label: t }));
  }, [payload, initial]);

  const periods = useMemo(() => payload?.periods || initial?.periods || [], [payload, initial]);
  const periodOptions = useMemo(() => periods.map((p) => ({ value: p, label: p })), [periods]);
  const grainOptions = useMemo(
    () => (payload?.period_grain_options || initial?.period_grain_options || []).map((o) => ({ value: o.id, label: o.label })),
    [payload, initial],
  );
  const latestDisabled = useMemo(() => periodsAtOrBefore(periods, base), [periods, base]);
  const onBaseChange = (v) => {
    setBase(v);
    setLatest((cur) => clampLatestToBase(periods, v, cur));
  };
  const onGrainChange = (nextGrain) => {
    const next = (payload?.period_grains || initial?.period_grains)?.[nextGrain];
    setGrain(nextGrain);
    if (next?.periods?.length) {
      setBase(next.default_base || next.periods[Math.max(0, next.periods.length - 2)]);
      setLatest(next.default_latest || next.periods[next.periods.length - 1]);
    }
  };

  const ex = payload?.executive;
  const asOf = payload?.as_of || initial?.as_of;

  if (error) return <div className="text-rose-700 text-sm" data-testid="ov-conviction-exec-error">{error}</div>;
  if (!ex && loading) {
    return <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading executive view…</div>;
  }
  if (!ex) return null;

  const k = ex.kpis || {};
  const monthlyTrend = (monthlyTrendRows.length ? monthlyTrendRows : (ex.period_trend || []))
    .map((p) => ({ ...p, label: p.period || "" }));
  const isQuarterly = trendGran === "quarterly";
  const trend = isQuarterly ? aggregateTrendByQuarter(monthlyTrend) : monthlyTrend;
  const axisPeriods = trend.map((p) => p.label || p.period);
  // Bands follow selected Base/Latest; trend series stays monthly/quarterly regardless of period grain.
  const baseShade = shadeBounds(axisPeriods, base || ex.base, { shorten: false });
  const latestShade = shadeBounds(axisPeriods, latest || ex.latest, { shorten: false });
  const trendAxis = {
    interval: 0,
    angle: isQuarterly ? -25 : -45,
    textAnchor: "end",
    height: isQuarterly ? 48 : 58,
    tick: { fill: EXEC.tick, fontSize: 10 },
    minTickGap: 0,
  };
  const trendRates = trend.map((p) => p.rate).filter((v) => v != null && !Number.isNaN(v));
  // Prefer a 20% floor when rates sit above it; otherwise drop so Session (~11–15%) still plots.
  const rateYDomain = (() => {
    if (!trendRates.length) return [0, 100];
    const lo = Math.min(...trendRates);
    const hi = Math.max(...trendRates);
    const yMin = lo >= 20 ? 20 : Math.max(0, Math.floor(lo / 5) * 5 - 5);
    const yMax = Math.max(yMin + 10, Math.ceil(hi / 5) * 5 + 5);
    return [yMin, yMax];
  })();
  const periodBands = (
    <>
      {baseShade ? (
        <ReferenceArea
          x1={baseShade.x1}
          x2={baseShade.x2}
          fill="#E7D7B4"
          fillOpacity={0.55}
          label={{ value: "Base", position: "insideTop", fill: "#8a6a28", fontSize: 11, fontWeight: 700 }}
        />
      ) : null}
      {latestShade ? (
        <ReferenceArea
          x1={latestShade.x1}
          x2={latestShade.x2}
          fill="#E4EAF1"
          fillOpacity={0.9}
          label={{ value: "Latest", position: "insideTop", fill: "#0F3D5E", fontSize: 11, fontWeight: 700 }}
        />
      ) : null}
    </>
  );
  const rateSubtitle = isQuarterly
    ? "Quarterly trend · shaded = Base / Latest"
    : "Every available month · shaded = Base / Latest";
  const volumesSubtitle = isQuarterly
    ? "Trial and convicted counts by quarter · shaded = Base / Latest"
    : "Trial and convicted counts for every available month · shaded = Base / Latest";
  const rangeRates = (ex.range_rates || []).map((r) => ({
    ...r,
    label: r.range.replace(/ Range$/i, ""),
  }));
  const movers = (ex.movers || []).map((m) => ({
    ...m,
    label: m.unit.length > 22 ? `${m.unit.slice(0, 20)}…` : m.unit,
  }));
  const typeRates = ex.type_rates || [];
  const share = (ex.type_trial_share || []).map((t) => ({ name: t.type, value: t.trials || 0 }));
  const shareTotal = share.reduce((a, b) => a + b.value, 0);

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="overview-conviction-executive">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 tracking-tight">Statewide Conviction Performance</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Maharashtra Police · data as of {fmtDate(asOf)}
          </p>
        </div>
        <Link
          to="/conviction"
          className="group text-sm text-brand-navy hover:text-teal-700 inline-flex items-center gap-1.5 font-medium transition-colors"
          data-testid="overview-open-conviction"
        >
          Open unit dashboard
          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 surface-panel rounded-sm p-3" data-testid="ov-conviction-exec-filters">
        {grainOptions.length > 0 && (
          <FilterField
            label="Period view"
            value={grain}
            onChange={onGrainChange}
            options={grainOptions}
            testId="ov-conv-filter-period-grain"
          />
        )}
        <FilterField
          label="Case type"
          value={type}
          onChange={setType}
          options={courtOptions}
          testId="ov-conv-filter-court"
        />
        <FilterField
          label="Base period"
          value={base}
          onChange={onBaseChange}
          options={periodOptions}
          testId="ov-conv-filter-base"
        />
        <FilterField
          label="Latest period"
          value={latest}
          onChange={setLatest}
          options={periodOptions}
          disabledOptions={latestDisabled}
          testId="ov-conv-filter-latest"
        />
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.14em] font-semibold text-slate-500 mb-1.5">Statewide coverage</div>
          <div className="h-9 flex items-center px-3 rounded-sm border border-slate-200 bg-slate-50 text-sm font-num text-slate-800" data-testid="ov-conv-filter-coverage">
            {ex.unit_count} police units
          </div>
        </div>
      </div>

      <div className="relative">
        {loading && (
          <div className="absolute inset-0 z-10 bg-white/60 flex items-center justify-center rounded-sm">
            <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
          </div>
        )}

        <p className="text-xs text-slate-500 mb-3">
          {courtLabel(ex.type, courtOptions)} · {ex.base} → {ex.latest}
        </p>

        <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi
            label="Conviction rate"
            value={`${fmt(k.latest_rate)}%`}
            sub={`Base rate ${fmt(k.base_rate)}%`}
            accent
            testId="ov-conviction-exec-rate"
            formula={{
              description: "Statewide Conviction Rate for the latest period (sum of convictions ÷ sum of trials).",
              expression: "(Σ convicted ÷ Σ trial) × 100",
              example: `(${fmtInt(k.latest_convicted)} ÷ ${fmtInt(k.latest_trials)}) × 100 = ${fmt(k.latest_rate)}%`,
            }}
          />
          <Kpi
            label="Change in conviction rate"
            value={<Delta value={k.improvement} />}
            sub={`${ex.units_improved} of ${ex.unit_count} units improved`}
            testId="ov-conviction-exec-change"
            formula={{
              description: "Change between latest and base statewide rates. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change). Example: 50% → 46.8% is −3.20 pp.",
              expression: "Latest rate − Base rate",
              example: `${fmt(k.latest_rate)}% − ${fmt(k.base_rate)}%`,
            }}
          />
          <Kpi
            label="Trial cases"
            value={fmtInt(k.latest_trials)}
            sub={`Base period ${fmtInt(k.base_trials)}`}
            testId="ov-conviction-exec-trials"
            formula={{
              description: "Statewide total of trial cases in the latest period for the selected case type (sum across all police units). The subtitle shows the same total for the base period.",
              expression: "Σ Trial cases (all units, latest period)",
              example: `Latest ${ex.latest}: ${fmtInt(k.latest_trials)} · Base ${ex.base}: ${fmtInt(k.base_trials)}`,
            }}
          />
          <Kpi
            label="Convicted cases"
            value={fmtInt(k.latest_convicted)}
            sub={`Base period ${fmtInt(k.base_convicted)}`}
            testId="ov-conviction-exec-convicted"
            formula={{
              description: "Statewide total of convicted cases in the latest period for the selected case type (sum across all police units). The subtitle shows the same total for the base period. Conviction rate uses these counts as the numerator over trial cases.",
              expression: "Σ Convicted cases (all units, latest period)",
              example: `Latest ${ex.latest}: ${fmtInt(k.latest_convicted)} · Base ${ex.base}: ${fmtInt(k.base_convicted)}`,
            }}
          />
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
          <Panel
            title="Statewide Conviction Rate"
            subtitle={rateSubtitle}
            right={(
              <PillSwitch
                value={trendGran}
                onChange={setTrendGran}
                options={TREND_GRAN_OPTS}
                testId="ov-conv-trend-gran"
                ariaLabel="Trend grain"
                cols={2}
              />
            )}
            testId="ov-conv-chart-rate-trend"
          >
            <div className="h-72">
              <ResponsiveContainer>
                <LineChart data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" {...trendAxis} />
                  <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} domain={rateYDomain} />
                  <Tooltip content={<TipBox unit="%" />} />
                  {periodBands}
                  <Line
                    type="monotone"
                    dataKey="rate"
                    name="Statewide"
                    stroke={EXEC.line}
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: "#fff", stroke: EXEC.line, strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                    connectNulls
                    isAnimationActive
                    animationDuration={CHART.animationDuration}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel
            title="Statewide Case Volumes"
            subtitle={volumesSubtitle}
            right={(
              <PillSwitch
                value={trendGran}
                onChange={setTrendGran}
                options={TREND_GRAN_OPTS}
                testId="ov-conv-volumes-trend-gran"
                ariaLabel="Trend grain"
                cols={2}
              />
            )}
            testId="ov-conv-chart-volumes"
          >
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={trend} margin={{ top: 18, right: 12, left: 0, bottom: 8 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" {...trendAxis} />
                  <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                  <Tooltip content={<TipBox />} />
                  <Legend content={<OrderedLegend />} />
                  {periodBands}
                  <Bar dataKey="trials" name="Trial cases" fill={EXEC.tertiary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                  <Bar dataKey="convicted" name="Convicted cases" fill={EXEC.convicted} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel title="Conviction Rates By Range" subtitle="Ordered By Latest-Period Rate" testId="ov-conv-chart-ranges">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={rangeRates} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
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
            <p className="text-[11px] text-slate-500 mt-2">Reporting groups are ordered by their latest-period rate.</p>
          </Panel>

          <Panel title="Maximum Improvements And Declines" subtitle="Up To Three Gains And Three Declines (Pp)" testId="ov-conv-chart-movers">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={movers} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} unit=" pp" />
                  <YAxis type="category" dataKey="label" width={110} tick={{ fill: EXEC.tick, fontSize: 10 }} />
                  <Tooltip content={<TipBox unit=" pp" />} />
                  <ReferenceLine x={0} stroke={EXEC.zero} />
                  <Bar dataKey="improvement" name="Rate change" radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration}>
                    {movers.map((m) => (
                      <Cell key={m.unit} fill={m.improvement >= 0 ? EXEC.gain : EXEC.decline} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Up to three gains and three declines, in percentage points.</p>
          </Panel>

          <Panel title="Statewide Conviction Rates By Conviction Type" subtitle="JMFC And Session For Selected Periods" testId="ov-conv-chart-types">
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={typeRates} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="type" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                  <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} />
                  <Tooltip content={<TipBox unit="%" />} />
                  <Legend content={<OrderedLegend />} />
                  <Bar dataKey="base_rate" name="Base" fill={EXEC.secondary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                  <Bar dataKey="latest_rate" name="Latest" fill={EXEC.primary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Both court types are shown for the selected periods.</p>
          </Panel>

          <Panel title="Share Of Latest Trials By Conviction Type" subtitle="Trial Volume Share In The Latest Period" testId="ov-conv-chart-share">
            <div className="h-56 flex items-center gap-4">
              <div className="h-48 w-48 shrink-0">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={share}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={48}
                      outerRadius={72}
                      paddingAngle={2}
                      stroke="none"
                      isAnimationActive
                      animationDuration={CHART.animationDuration}
                    >
                      {share.map((s, i) => (
                        <Cell key={s.name} fill={COURT_COLORS[i % COURT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v, name) => [`${fmtInt(v)} (${shareTotal ? fmt((100 * v) / shareTotal) : 0}%)`, name]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 text-sm">
                {share.map((s, i) => (
                  <div key={s.name} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: COURT_COLORS[i % COURT_COLORS.length] }} />
                    <span className="text-slate-700">{s.name}</span>
                    <span className="font-num font-semibold text-slate-900">
                      {shareTotal ? `${fmt((100 * s.value) / shareTotal)}%` : "—"}
                    </span>
                    <span className="text-xs text-slate-500 font-num">{fmtInt(s.value)} trials</span>
                  </div>
                ))}
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </motion.section>
  );
}
