import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Loader2 } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ReferenceLine, Cell,
} from "recharts";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApi, errMsg } from "@/lib/api";
import { fmt, fmtInt, fmtDate } from "@/lib/format";
import { CHART, TipBox, OrderedLegend } from "@/lib/chartTheme";
import { periodXAxisProps } from "@/lib/chartAxis";
import { fadeUp, staggerFast } from "@/lib/motion";
import { clampLatestToBase, defaultPeriodWindow, periodsAtOrBefore } from "@/lib/periodFilters";
import { steppedPctYDomain } from "@/lib/pctYDomain";

const EXEC = {
  primary: "#0F3D5E",
  secondary: "#5B7C99",
  tertiary: "#3D5A80",
  within: "#1A6B6B",
  beyond: "#9B2C2C",
  gain: "#2D6A4F",
  decline: "#9B2C2C",
  line: "#0F3D5E",
  lateLine: "#B45309",
  grid: "#E8EEF2",
  tick: "#475569",
  zero: "#94A3B8",
};

function shortPeriod(p) {
  if (!p) return "";
  return String(p).replace(/20(\d{2})/, "$1");
}

const FilterField = ({ label, value, onChange, options, testId, disabledOptions = [] }) => (
  <div className="min-w-0">
    <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500 mb-1.5">{label}</div>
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

export default function TimelinessExecutiveOverview({ d: initial }) {
  const api = useApi();
  const seed = initial?.executive;
  const [type, setType] = useState(seed?.type || initial?.type || "Both 60 Day & 90 Day");
  const [grain, setGrain] = useState(initial?.period_grain || initial?.default_period_grain || "monthly");
  const [base, setBase] = useState(seed?.base || initial?.base || "");
  const [latest, setLatest] = useState(seed?.latest || initial?.latest || "");
  const [payload, setPayload] = useState(initial?.executive ? {
    as_of: initial.as_of,
    executive: initial.executive,
    periods: initial.periods || [],
    types: initial.types || [],
    deadline_options: initial.deadline_options || [],
    period_grain: initial.period_grain,
    period_grains: initial.period_grains,
    period_grain_options: initial.period_grain_options,
    default_period_grain: initial.default_period_grain,
  } : null);
  const [loading, setLoading] = useState(!initial?.executive);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    if (!type || !base || !latest) return;
    setLoading(true);
    setError(null);
    api("get", "/timeliness/executive", { params: { type, base, latest, grain } })
      .then((res) => {
        setPayload(res);
        setLoading(false);
      })
      .catch((e) => {
        setError(errMsg(e));
        setLoading(false);
      });
  }, [api, type, base, latest, grain]);

  useEffect(() => {
    if ((!base || !latest) && !payload?.periods?.length) {
      api("get", "/timeliness/executive", { params: { grain } })
        .then((res) => {
          setPayload(res);
          setType(res.executive?.type || res.types?.[res.types.length - 1]);
          setBase(res.executive?.base || "");
          setLatest(res.executive?.latest || "");
          if (res.period_grain) setGrain(res.period_grain);
          setLoading(false);
        })
        .catch((e) => { setError(errMsg(e)); setLoading(false); });
      return;
    }
    load();
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const deadlineOptions = useMemo(() => {
    if (payload?.deadline_options?.length) return payload.deadline_options;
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
      const win = defaultPeriodWindow(next.periods || [], nextGrain);
      setBase(next.default_base || win.base);
      setLatest(next.default_latest || win.latest);
    }
  };

  const ex = payload?.executive;
  const asOf = payload?.as_of || initial?.as_of;

  if (error) return <div className="text-rose-700 text-sm" data-testid="ov-timeliness-exec-error">{error}</div>;
  if (!ex && loading) {
    return <div className="flex items-center gap-2 text-slate-500 py-10 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading executive view…</div>;
  }
  if (!ex) return null;

  const k = ex.kpis || {};
  const trend = (ex.period_trend || []).map((p) => ({ ...p, label: shortPeriod(p.period) }));
  const trendAxis = periodXAxisProps(trend.length, { fill: EXEC.tick });
  const trendRates = trend.flatMap((p) => [p.rate, p.beyond_rate]).filter((v) => v != null && !Number.isNaN(v));
  const rateYDomain = steppedPctYDomain(trendRates.length ? Math.max(...trendRates) : 0);
  const rangeRates = (ex.range_rates || []).map((r) => ({
    ...r,
    label: r.range.replace(/ Range$/i, ""),
  }));
  const movers = (ex.movers || []).map((m) => ({
    ...m,
    label: m.unit.length > 22 ? `${m.unit.slice(0, 20)}…` : m.unit,
  }));
  const typeRates = ex.type_rates || [];
  const rangeRateDomain = steppedPctYDomain(
    Math.max(
      0,
      ...rangeRates.flatMap((r) => [r.base_rate, r.latest_rate]).filter((v) => v != null && !Number.isNaN(v)),
    ),
  );
  const typeRateDomain = steppedPctYDomain(
    Math.max(
      0,
      ...typeRates.flatMap((r) => [r.base_rate, r.latest_rate]).filter((v) => v != null && !Number.isNaN(v)),
    ),
  );
  const lateUnits = (ex.late_units || []).map((u) => ({
    ...u,
    label: u.unit.length > 22 ? `${u.unit.slice(0, 20)}…` : u.unit,
  }));

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="overview-timeliness-executive">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 tracking-tight">60–90 Day Chargesheet Performance</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Maharashtra Police · data as of {fmtDate(asOf)}
          </p>
        </div>
        <Link
          to="/timeliness"
          className="group text-sm text-brand-navy hover:text-teal-700 inline-flex items-center gap-1.5 font-medium transition-colors"
          data-testid="overview-open-timeliness"
        >
          Open unit dashboard
          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 surface-panel rounded-sm p-3" data-testid="ov-timeliness-exec-filters">
        {grainOptions.length > 0 && (
          <FilterField
            label="Period view"
            value={grain}
            onChange={onGrainChange}
            options={grainOptions}
            testId="ov-tim-filter-period-grain"
          />
        )}
        <FilterField
          label="Case deadline"
          value={type}
          onChange={setType}
          options={deadlineOptions}
          testId="ov-tim-filter-deadline"
        />
        <FilterField
          label="Base period"
          value={base}
          onChange={onBaseChange}
          options={periodOptions}
          testId="ov-tim-filter-base"
        />
        <FilterField
          label="Latest period"
          value={latest}
          onChange={setLatest}
          options={periodOptions}
          disabledOptions={latestDisabled}
          testId="ov-tim-filter-latest"
        />
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500 mb-1.5">Coverage</div>
          <div className="h-9 flex items-center px-3 rounded-sm border border-slate-200 bg-slate-50 text-sm font-num text-slate-800" data-testid="ov-tim-filter-coverage">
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
          {ex.type} · {ex.base} → {ex.latest}
        </p>

        <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi
            label="Chargesheeted Within-Time"
            value={`${fmt(k.latest_rate)}%`}
            sub={`Base rate ${fmt(k.base_rate)}%`}
            accent
            testId="ov-timeliness-exec-rate"
            formula={{
              description: "Statewide Within-Time rate for the latest period (sum of Within-Time ÷ sum of registered).",
              expression: "(Σ Within-Time ÷ Σ registered) × 100",
              example: `(${fmtInt(k.latest_within)} ÷ ${fmtInt(k.latest_registered)}) × 100 = ${fmt(k.latest_rate)}%`,
            }} titleSize="sm" />
          <Kpi
            label="Change in Within-Time rate"
            value={<Delta value={k.improvement} />}
            sub={`${ex.units_improved} of ${ex.unit_count} units improved`}
            testId="ov-timeliness-exec-change"
            formula={{
              description: "Percentage-point change between latest and base statewide Within-Time rates.",
              expression: "Latest rate − Base rate",
              example: `${fmt(k.latest_rate)}% − ${fmt(k.base_rate)}%`,
            }}
            titleSize="sm"
          />
          <Kpi
            label="Registered cases"
            value={fmtInt(k.latest_registered)}
            sub={`Base period ${fmtInt(k.base_registered)}`}
            testId="ov-timeliness-exec-registered"
            formula={{
              description: "Statewide total of registered cases in the latest period. Subtitle shows the base-period total.",
              expression: "Σ Registered cases (all units, latest period)",
              example: `Latest ${ex.latest}: ${fmtInt(k.latest_registered)} · Base ${ex.base}: ${fmtInt(k.base_registered)}`,
            }} titleSize="sm" />
          <Kpi
            label="Chargesheeted beyond time"
            value={fmtInt(k.latest_beyond)}
            sub={`${fmt(k.latest_beyond_rate)}% of registered cases`}
            testId="ov-timeliness-exec-beyond"
            formula={{
              description: "Statewide beyond-time chargesheets in the latest period, with beyond-time rate vs registered cases.",
              expression: "Σ beyond · (Σ beyond ÷ Σ registered) × 100",
              example: `${fmtInt(k.latest_beyond)} · ${fmt(k.latest_beyond_rate)}%`,
            }} titleSize="sm" />
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
          <Panel title="Within-Time And Beyond-Time Rates" subtitle="All Half-Years For The Selected Deadline" testId="ov-tim-chart-rate-trend">
            <div className="h-72">
              <ResponsiveContainer>
                <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" {...trendAxis} />
                  <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} domain={rateYDomain} />
                  <Tooltip content={<TipBox unit="%" />} />
                  <Legend content={<OrderedLegend />} />
                  <Line type="monotone" dataKey="rate" name="Within-Time" stroke={EXEC.line} strokeWidth={2.5} dot={{ r: 4, fill: "#fff", stroke: EXEC.line, strokeWidth: 2 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                  <Line type="monotone" dataKey="beyond_rate" name="Beyond time" stroke={EXEC.lateLine} strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive animationDuration={CHART.animationDuration} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel title="Registered Cases And Chargesheets" subtitle="Counts By Half-Year" testId="ov-tim-chart-volumes">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" {...trendAxis} />
                  <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} width={48} />
                  <Tooltip content={<TipBox />} />
                  <Legend content={<OrderedLegend />} />
                  <Bar dataKey="registered" name="Registered" fill={EXEC.tertiary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                  <Bar dataKey="within" name="Within-Time" fill={EXEC.within} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                  <Bar dataKey="beyond" name="Beyond time" fill={EXEC.beyond} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel title="Within-Time Rate By Range" subtitle="Ordered By Latest-Period Rate" testId="ov-tim-chart-ranges">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={rangeRates} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" domain={rangeRateDomain} />
                  <YAxis type="category" dataKey="label" width={110} tick={{ fill: EXEC.tick, fontSize: 11 }} />
                  <Tooltip content={<TipBox unit="%" />} />
                  <Legend content={<OrderedLegend />} />
                  <Bar dataKey="base_rate" name="Base" fill={EXEC.secondary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                  <Bar dataKey="latest_rate" name="Latest" fill={EXEC.primary} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Reporting groups are ordered by their latest-period Within-Time rate.</p>
          </Panel>

          <Panel title="Largest Changes In The Within-Time Rate" subtitle="Up To Three Gains And Three Declines (Pp)" testId="ov-tim-chart-movers">
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={movers} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} unit=" pp" />
                  <YAxis type="category" dataKey="label" width={110} tick={{ fill: EXEC.tick, fontSize: 11 }} />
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
            <p className="text-[11px] text-slate-500 mt-2">Up to three unit gains and three declines, in percentage points.</p>
          </Panel>

          <Panel title="Within-Time Rates By Case Deadline" subtitle="60 Day And 90 Day For Selected Periods" testId="ov-tim-chart-deadlines">
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={typeRates} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="type" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                  <YAxis tick={{ fill: EXEC.tick, fontSize: 11 }} unit="%" width={42} domain={typeRateDomain} />
                  <Tooltip content={<TipBox unit="%" />} />
                  <Legend content={<OrderedLegend />} />
                  <Bar dataKey="base_rate" name="Base" fill={EXEC.secondary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                  <Bar dataKey="latest_rate" name="Latest" fill={EXEC.primary} radius={[2, 2, 0, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Both deadline categories are shown for the selected periods.</p>
          </Panel>

          <Panel title="Units With Most Late Chargesheets" subtitle="Beyond-Time Counts In The Latest Period" testId="ov-tim-chart-late">
            <div className="h-56">
              <ResponsiveContainer>
                <BarChart data={lateUnits} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid stroke={EXEC.grid} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fill: EXEC.tick, fontSize: 11 }} />
                  <YAxis type="category" dataKey="label" width={120} tick={{ fill: EXEC.tick, fontSize: 11 }} />
                  <Tooltip content={<TipBox />} />
                  <Bar dataKey="beyond" name="Beyond-time chargesheets" fill={EXEC.beyond} radius={[0, 2, 2, 0]} isAnimationActive animationDuration={CHART.animationDuration} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Late-charge counts use the selected case deadline and latest period.</p>
          </Panel>
        </div>
      </div>
    </motion.section>
  );
}
