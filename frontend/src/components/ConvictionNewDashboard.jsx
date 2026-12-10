import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import NewDashboardFilters from "@/components/convictionNewDashboard/NewDashboardFilters";
import NewDashboardKpis from "@/components/convictionNewDashboard/NewDashboardKpis";
import NewDashboardCharts from "@/components/convictionNewDashboard/NewDashboardCharts";
import { useApi, errMsg } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { fadeUp } from "@/lib/motion";
import {
  GRAIN_FROM_PTYPE,
  PTYPE_FROM_GRAIN,
  buildPresets,
  filterParam,
  resolveBasePeriod,
} from "@/lib/convictionNewDashboard";

const TREND_PALETTE = ["#2b7bb9", "#e07b12", "#178a3c", "#8e44ad", "#c4173b", "#11998e"];
const TREND_GREY = ["#7f97ae", "#a3b4c4", "#5f7a94"];

function grainPeriods(meta, grain) {
  return meta?.period_grains?.[grain]?.periods || meta?.periods || [];
}

function grainDefaults(meta, grain) {
  const g = meta?.period_grains?.[grain];
  return {
    periods: g?.periods || meta?.periods || [],
    default_base: g?.default_base || meta?.default_base,
    default_latest: g?.default_latest || meta?.default_latest,
  };
}

function initialFilters(meta) {
  const grain = meta.default_period_grain || "monthly";
  const gd = grainDefaults(meta, grain);
  return {
    type: meta.types?.[meta.types.length - 1] || "Both JMFC and Session",
    units: [],
    ranges: [],
    categories: [],
    ptype: PTYPE_FROM_GRAIN[grain] || "month",
    latest: gd.default_latest,
    baseMode: "prev",
    customBase: gd.default_base,
    base: gd.default_base,
    periods: gd.periods,
    grain,
    viewMode: "compare",
    rankAmong: "all",
  };
}

export default function ConvictionNewDashboard() {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [dash, setDash] = useState(null);
  const [cohortRows, setCohortRows] = useState([]);
  const [trendPack, setTrendPack] = useState({ state: [], lines: [] });
  const [trendGran, setTrendGran] = useState("monthly");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    api("get", "/meta", { params: { domain: "conviction" } })
      .then((m) => {
        setMeta(m);
        setF(initialFilters(m));
      })
      .catch((e) => {
        setError(errMsg(e));
        setLoading(false);
      });
  }, [api]);

  const set = useCallback(
    (patch) => {
      setF((prev) => {
        if (!prev || !meta) return prev;
        let next = { ...prev, ...patch };

        if (patch.ptype != null && patch.ptype !== prev.ptype) {
          const grain = GRAIN_FROM_PTYPE[patch.ptype] || "monthly";
          const gd = grainDefaults(meta, grain);
          next.grain = grain;
          next.periods = gd.periods;
          next.latest = gd.default_latest;
          next.customBase = gd.default_base;
        }

        if (
          patch.latest != null ||
          patch.ptype != null ||
          patch.baseMode != null ||
          patch.customBase != null ||
          patch.viewMode != null
        ) {
          const grain = next.grain || GRAIN_FROM_PTYPE[next.ptype] || "monthly";
          const periods = next.periods?.length ? next.periods : grainPeriods(meta, grain);
          next.periods = periods;
          const compare = next.viewMode !== "single";
          if (!compare) {
            next.base = next.latest;
          } else {
            const resolved = resolveBasePeriod({
              baseMode: next.baseMode,
              latest: next.latest,
              periods,
              customBase: next.customBase,
            });
            next.base = resolved.missing && next.baseMode === "yoy" ? next.latest : resolved.base || next.latest;
          }
        }

        return next;
      });
    },
    [meta],
  );

  const compareMode = f?.viewMode !== "single";
  const yoyMissing = useMemo(() => {
    if (!f || !compareMode || f.baseMode !== "yoy") return false;
    return resolveBasePeriod({
      baseMode: "yoy",
      latest: f.latest,
      periods: f.periods,
      customBase: f.customBase,
    }).missing;
  }, [f, compareMode]);

  const effectiveCompare = compareMode && !yoyMissing;
  const presets = useMemo(() => (meta ? buildPresets(meta) : []), [meta]);

  const onPreset = useCallback(
    (p) => set({ ptype: p.ptype, latest: p.latest, viewMode: "compare", baseMode: "prev" }),
    [set],
  );

  const onReset = useCallback(() => {
    if (meta) setF(initialFilters(meta));
  }, [meta]);

  const onToggleUnit = useCallback((unit) => {
    setF((prev) => {
      if (!prev) return prev;
      const units = prev.units || [];
      if (units.includes(unit)) return { ...prev, units: units.filter((u) => u !== unit) };
      return { ...prev, units: [...units, unit] };
    });
  }, []);

  const onToggleRange = useCallback((range) => {
    setF((prev) => {
      if (!prev) return prev;
      const ranges = prev.ranges || [];
      if (ranges.includes(range)) return { ...prev, ranges: ranges.filter((r) => r !== range) };
      return { ...prev, ranges: [...ranges, range] };
    });
  }, []);

  const load = useCallback(() => {
    if (!f || !meta) return;
    setLoading(true);
    setError(null);

    const grain = f.grain || GRAIN_FROM_PTYPE[f.ptype] || "monthly";
    const base = effectiveCompare ? f.base : f.latest;
    const categoryParam = f.categories?.length === 1 ? f.categories[0] : "All";

    const filterParams = {
      unit: filterParam(f.units),
      type: f.type,
      base,
      latest: f.latest,
      range: filterParam(f.ranges),
      category: categoryParam,
      grain,
    };

    const trendPeriods = grainPeriods(meta, trendGran);
    const trendLatest = trendPeriods[trendPeriods.length - 1] || f.latest;
    const trendBase = trendPeriods.length >= 2 ? trendPeriods[trendPeriods.length - 2] : trendLatest;
    const trendBaseParams = {
      type: f.type,
      base: trendBase,
      latest: trendLatest,
      category: "All",
      grain: trendGran,
    };

    const statewideParams = { ...filterParams, unit: "All", range: "All", category: "All" };

    const fetchTrend = (unit, range) =>
      api("get", "/conviction/detailed", {
        params: { ...trendBaseParams, unit, range },
      }).then((res) => res?.detailed?.unit_trend || []);

    Promise.all([
      api("get", "/dashboard", { params: { domain: "conviction", ...filterParams } }),
      api("get", "/dashboard", { params: { domain: "conviction", ...statewideParams } }),
    ])
      .then(async ([dashRes, stateDash]) => {
        const cohort = stateDash?.rows || [];
        const unitRange = {};
        for (const r of cohort) {
          if (r?.unit) unitRange[r.unit] = r.range;
        }
        const stateTrend = await fetchTrend("All", "All");
        const lines = [];
        if (f.units?.length) {
          const units = f.units.slice(0, 5);
          const ranges = [...new Set(units.map((u) => unitRange[u]).filter(Boolean))].slice(0, 3);
          const rangeSeries = await Promise.all(ranges.map((name) => fetchTrend("All", name)));
          ranges.forEach((name, i) => {
            lines.push({
              key: `r${i}`,
              name,
              color: TREND_GREY[i % TREND_GREY.length],
              dash: "5 4",
              points: rangeSeries[i],
            });
          });
          const unitSeries = await Promise.all(units.map((name) => fetchTrend(name, "All")));
          units.forEach((name, i) => {
            lines.push({
              key: `u${i}`,
              name,
              color: TREND_PALETTE[i % TREND_PALETTE.length],
              dash: null,
              points: unitSeries[i],
            });
          });
        } else if (f.ranges?.length) {
          const ranges = f.ranges.slice(0, 6);
          const rangeSeries = await Promise.all(ranges.map((name) => fetchTrend("All", name)));
          ranges.forEach((name, i) => {
            lines.push({
              key: `r${i}`,
              name,
              color: TREND_PALETTE[i % TREND_PALETTE.length],
              dash: null,
              points: rangeSeries[i],
            });
          });
        }
        setDash(dashRes);
        setCohortRows(cohort);
        setTrendPack({ state: stateTrend, lines });
        setLoading(false);
      })
      .catch((e) => {
        setError(errMsg(e));
        setLoading(false);
      });
  }, [api, f, meta, effectiveCompare, trendGran]);

  useEffect(() => {
    load();
  }, [load]);

  const hasSelection = (f?.units?.length > 0) || (f?.ranges?.length > 0);

  const displayRows = useMemo(() => {
    let rows = (dash?.rows || []).filter((r) => r.included !== false);
    if (f?.categories?.length) rows = rows.filter((r) => f.categories.includes(r.category));
    return rows;
  }, [dash, f?.categories]);

  const chartRows = useMemo(() => {
    if (f?.rankAmong === "selection" && hasSelection) return displayRows;
    let rows = cohortRows.length ? cohortRows : dash?.rows || [];
    if (f?.categories?.length) rows = rows.filter((r) => f.categories.includes(r.category));
    return rows;
  }, [cohortRows, dash, displayRows, f?.categories, f?.rankAmong, hasSelection]);

  if (error) {
    return (
      <div className="text-rose-700 text-sm" data-testid="conviction-new-dashboard-error">
        {error}
      </div>
    );
  }
  if (!meta || !f) {
    return (
      <div className="flex items-center gap-2 text-slate-500 py-10 justify-center">
        <Loader2 className="h-5 w-5 animate-spin" />
        Loading new dashboard…
      </div>
    );
  }

  const weight = dash?.weight ?? 0.7;
  const wPct = Math.round(Number(weight) * 100);
  const weightNote = `${wPct}/${100 - wPct}`;

  return (
    <motion.section variants={fadeUp} className="space-y-4" data-testid="conviction-new-dashboard">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 tracking-tight">New Dashboard</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          State → Range → Unit view · data as of {fmtDate(dash?.as_of || meta.dataset?.uploaded_at)}
        </p>
      </div>

      <NewDashboardFilters
        meta={meta}
        f={f}
        set={set}
        presets={presets}
        onPreset={onPreset}
        onReset={onReset}
        compareMode={f.viewMode !== "single"}
        yoyMissing={yoyMissing}
        weightNote={weightNote}
      />

      {loading && !dash ? (
        <div className="flex items-center gap-2 text-slate-500 py-10 justify-center">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading…
        </div>
      ) : (
        <>
          <NewDashboardKpis
            state={dash?.state || {}}
            selection={dash?.selection || {}}
            rows={displayRows}
            cohortRows={cohortRows}
            compareMode={effectiveCompare}
            hasSelection={hasSelection}
            latestLabel={f.latest}
            baseLabel={effectiveCompare ? f.base : f.latest}
            weight={weight}
          />
          <NewDashboardCharts
            rows={chartRows}
            state={dash?.state || {}}
            compareMode={effectiveCompare}
            hasSelection={hasSelection}
            selectedUnits={f.units}
            selectedRanges={f.ranges}
            onToggleUnit={onToggleUnit}
            onToggleRange={onToggleRange}
            trendPack={trendPack}
            trendGran={trendGran}
            onTrendGran={setTrendGran}
            baseLabel={effectiveCompare ? f.base : f.latest}
            latestLabel={f.latest}
          />
        </>
      )}

      {loading && dash ? (
        <div className="flex items-center gap-2 text-slate-400 text-xs justify-end">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Updating…
        </div>
      ) : null}
    </motion.section>
  );
}
