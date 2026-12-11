import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, LabelList,
} from "recharts";
import { Loader2 } from "lucide-react";
import { Panel } from "@/components/Primitives";
import ChartExplainButton from "@/components/ChartExplainButton";
import { useApi, errMsg } from "@/lib/api";
import { fmt, toProperCase } from "@/lib/format";
import { isOverviewDeferredPanelsVisible } from "@/lib/overviewDeferredPanels";
import { shortPeriod } from "@/lib/periodFilters";
import { CHART, TipBox } from "@/lib/chartTheme";
import { buildOverviewStateTrendExplain } from "@/lib/overviewExplain";

const DOMAIN_KEYS = ["conviction", "timeliness", "emergency112", "hsp"];

const TITLE_BY_KEY = {
  disha: "State Composite",
  conviction: "Conviction Score",
  timeliness: "60-90 Charge Sheet Score",
  emergency112: "112 Score",
  hsp: "HSP Score",
};

function periodValue(domainKey, point) {
  if (!point) return null;
  if (domainKey === "hsp") {
    const fatality = point.fatality_per_100;
    if (fatality == null || Number.isNaN(Number(fatality))) return null;
    // Invert fatalities into a 0–100-ish score so the composite stays readable.
    return Math.max(0, Math.min(100, 100 - Number(fatality)));
  }
  if (domainKey === "emergency112") {
    const v = point.closure_rate ?? point.pct_100m ?? point.closure_rate_vs_responded;
    return v == null || Number.isNaN(Number(v)) ? null : Number(v);
  }
  const v = point.rate;
  return v == null || Number.isNaN(Number(v)) ? null : Number(v);
}

function sliceByWindow(points, base, latest) {
  const list = points || [];
  if (!list.length) return [];
  if (!base && !latest) return list;
  let lo = base ? list.findIndex((p) => p.period === base) : 0;
  let hi = latest ? list.findIndex((p) => p.period === latest) : list.length - 1;
  if (lo < 0) lo = 0;
  if (hi < 0) hi = list.length - 1;
  if (lo > hi) [lo, hi] = [hi, lo];
  return list.slice(lo, hi + 1);
}

function withWindowFallback(rows, base, latest) {
  const sliced = sliceByWindow(rows, base, latest);
  // Prefer the filter window, but keep a readable chart if the slice collapses.
  if (sliced.length >= 2 || rows.length < 2) return sliced;
  return rows;
}

function buildTrendRows(overview, selectedKey, base, latest) {
  const key = selectedKey || "disha";
  if (key === "disha") {
    const byPeriod = new Map();
    DOMAIN_KEYS.forEach((domainKey) => {
      const trend = overview?.[domainKey]?.executive?.period_trend || [];
      trend.forEach((p) => {
        if (!p?.period) return;
        const v = periodValue(domainKey, p);
        if (v == null) return;
        const bucket = byPeriod.get(p.period) || { period: p.period, vals: [] };
        bucket.vals.push(v);
        byPeriod.set(p.period, bucket);
      });
    });
    const ordered = [];
    // Prefer conviction period order when available (shared monthly grain).
    const convOrder = (overview?.conviction?.executive?.period_trend || []).map((p) => p.period);
    const periods = convOrder.length
      ? convOrder.filter((p) => byPeriod.has(p))
      : [...byPeriod.keys()];
    periods.forEach((period) => {
      const bucket = byPeriod.get(period);
      if (!bucket?.vals?.length) return;
      const score = bucket.vals.reduce((a, b) => a + b, 0) / bucket.vals.length;
      ordered.push({
        period,
        label: shortPeriod(period),
        score: Number(score.toFixed(1)),
      });
    });
    return withWindowFallback(ordered, base, latest);
  }

  const trend = overview?.[key]?.executive?.period_trend || [];
  const rows = trend
    .map((p) => {
      const score = periodValue(key, p);
      if (score == null) return null;
      return {
        period: p.period,
        label: shortPeriod(p.period),
        score: Number(Number(score).toFixed(1)),
      };
    })
    .filter(Boolean);
  return withWindowFallback(rows, base, latest);
}

function classifyUnit(unit, range) {
  const u = String(unit || "");
  const r = String(range || "");
  if (/rly|railway|cyber|antf|ats|special/i.test(u) || /railway|special/i.test(r)) {
    return "special";
  }
  if (/^commissionerates$/i.test(r) || /\(C\)|\bCity\b/i.test(u)) {
    return "commissionerate";
  }
  return "district";
}

function ScoreLabel({ x, y, value }) {
  if (value == null || Number.isNaN(Number(value))) return null;
  return (
    <text
      x={x}
      y={y}
      dy={-10}
      textAnchor="middle"
      className="fill-brand-navy font-num"
      style={{ fontSize: 11, fontWeight: 700 }}
    >
      {fmt(value, 1)}
    </text>
  );
}

export default function OverviewStateTrend({
  overview,
  selectedKey = "disha",
  base,
  latest,
  comparison = "base_vs_latest",
  periodType = "monthly",
}) {
  const visible = isOverviewDeferredPanelsVisible();
  const api = useApi();
  const [standings, setStandings] = useState({
    districts: null,
    commissionerates: null,
    special: null,
    ranges: null,
  });
  const [standingsError, setStandingsError] = useState(null);
  const [standingsLoading, setStandingsLoading] = useState(true);

  const rows = useMemo(
    () => buildTrendRows(overview, selectedKey, base, latest),
    [overview, selectedKey, base, latest],
  );

  const titleStem = TITLE_BY_KEY[selectedKey] || TITLE_BY_KEY.disha;
  const monthCount = rows.length;
  const title = monthCount
    ? `${titleStem} — ${monthCount}-Month Trend`
    : `${titleStem} — Trend`;

  const yDomain = useMemo(() => {
    const vals = rows.map((r) => r.score).filter((v) => v != null);
    if (!vals.length) return [0, 100];
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = Math.max(2, (hi - lo) * 0.15);
    return [
      Math.max(0, Math.floor(lo - pad)),
      Math.min(100, Math.ceil(hi + pad)),
    ];
  }, [rows]);

  const lastScore = rows.length ? rows[rows.length - 1]?.score : null;
  const trendExplain = useMemo(
    () => buildOverviewStateTrendExplain({
      selectedKey,
      comparison,
      periodType,
      base,
      latest,
      monthCount,
      yDomain,
      lastScore,
      title,
    }),
    [selectedKey, comparison, periodType, base, latest, monthCount, yDomain, lastScore, title],
  );
  const titleNode = (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="min-w-0">{toProperCase(title)}</span>
      <ChartExplainButton explain={trendExplain} testId="overview-state-trend-info" />
    </span>
  );

  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    setStandingsLoading(true);
    api("get", "/meta", { params: { domain: "conviction" } })
      .then((meta) => {
        if (cancelled) return;
        const unitRanges = meta?.unit_ranges || {};
        let districts = 0;
        let commissionerates = 0;
        let special = 0;
        const rangeSet = new Set();
        Object.entries(unitRanges).forEach(([unit, range]) => {
          const kind = classifyUnit(unit, range);
          if (kind === "commissionerate") commissionerates += 1;
          else if (kind === "special") special += 1;
          else districts += 1;
          if (range && !/^commissionerates$/i.test(range)) rangeSet.add(range);
        });
        setStandings({
          districts,
          commissionerates,
          special,
          ranges: rangeSet.size,
        });
        setStandingsError(null);
      })
      .catch((e) => {
        if (!cancelled) setStandingsError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setStandingsLoading(false);
      });
    return () => { cancelled = true; };
  }, [api, visible]);

  if (!visible) return null;

  const pills = [
    { key: "districts", label: "Districts", value: standings.districts },
    { key: "commissionerates", label: "Commissionerates", value: standings.commissionerates },
    { key: "special", label: "Special Units", value: standings.special },
    { key: "ranges", label: "Ranges — view roll-up", value: standings.ranges },
  ];

  return (
    <Panel title={titleNode} testId="overview-state-trend" className="h-auto">
      {rows.length < 2 ? (
        <div className="h-56 flex items-center justify-center text-sm text-slate-500">
          Not enough period data to plot a trend for this gauge.
        </div>
      ) : (
        <div className="h-64 sm:h-72 min-h-[256px]" data-testid="overview-state-trend-chart">
          <ResponsiveContainer width="100%" height="100%" minHeight={256}>
            <AreaChart data={rows} margin={{ top: 24, right: 12, left: 0, bottom: 8 }}>
              <defs>
                <linearGradient id="overviewStateTrendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0F766E" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#0F766E" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={CHART.grid} strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: CHART.tick, fontSize: 11 }}
                interval={0}
                angle={rows.length > 8 ? -35 : 0}
                textAnchor={rows.length > 8 ? "end" : "middle"}
                height={rows.length > 8 ? 48 : 28}
              />
              <YAxis
                domain={yDomain}
                tick={{ fill: CHART.tick, fontSize: 11 }}
                width={36}
              />
              <Tooltip content={<TipBox unit="" />} />
              <Area
                type="monotone"
                dataKey="score"
                name="Score"
                stroke="#0F766E"
                strokeWidth={2.25}
                fill="url(#overviewStateTrendFill)"
                dot={{ r: 3.5, fill: "#0F766E", stroke: "#fff", strokeWidth: 1.5 }}
                activeDot={{ r: 5 }}
                isAnimationActive
                animationDuration={CHART.animationDuration}
              >
                <LabelList dataKey="score" content={ScoreLabel} />
              </Area>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-5 pt-4 border-t border-slate-100" data-testid="overview-state-standings">
        <div className="font-display text-sm font-semibold text-brand-navy tracking-tight">
          Where the state stands
        </div>
        {standingsLoading ? (
          <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading unit counts…
          </div>
        ) : standingsError ? (
          <div className="mt-3 text-xs text-rose-700">{standingsError}</div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {pills.map((p) => (
              <div
                key={p.key}
                className="inline-flex items-center gap-1.5 rounded-sm border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] text-slate-700"
                data-testid={`overview-standing-${p.key}`}
              >
                <span className="font-num font-bold text-brand-navy">{p.value ?? "—"}</span>
                <span>{p.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
