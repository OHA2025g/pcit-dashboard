import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Database, Info } from "lucide-react";
import { useApi, errMsg } from "@/lib/api";
import FilterBar from "@/components/FilterBar";
import ChartsPanel from "@/components/ChartsPanel";
import RankingTable from "@/components/RankingTable";
import ExplainDialog from "@/components/ExplainDialog";
import KpiRow from "@/components/KpiRow";
import ConvictionDetailedOverview from "@/components/ConvictionDetailedOverview";
import TimelinessDetailedOverview from "@/components/TimelinessDetailedOverview";
import Emergency112DetailedOverview from "@/components/Emergency112DetailedOverview";
import HspDetailedOverview from "@/components/HspDetailedOverview";
import CybercrimeDetailedOverview from "@/components/CybercrimeDetailedOverview";
import TrainingDetailedOverview from "@/components/TrainingDetailedOverview";
import TrainingUnitLevelCharts from "@/components/TrainingUnitLevelCharts";
import AntfDetailedOverview from "@/components/AntfDetailedOverview";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDate } from "@/lib/format";
import { selectedRangeList, toggleRangeFilter, toggleUnitFilter } from "@/lib/rangeUnitFilters";

const initial = (m) => ({
  type: (m.types || []).includes("Training") ? "Training" : m.types[m.types.length - 1],
  unit: [],
  base: m.default_base,
  latest: m.default_latest,
  range: [],
  category: "All",
  period_grain: m.default_period_grain || "monthly",
  comparison: "base_vs_latest",
});

function filterParam(v) {
  if (Array.isArray(v)) return v.length ? v.join(",") : "All";
  return v && v !== "All" ? v : "All";
}

function filterLabel(v) {
  if (Array.isArray(v)) return v.length ? v.join(", ") : "All";
  return v || "All";
}

export default function DomainDashboard({ domain }) {
  const api = useApi();
  const [meta, setMeta] = useState(null);
  const [f, setF] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [explainUnit, setExplainUnit] = useState(null);
  const [convictionTab, setConvictionTab] = useState("overview");

  useEffect(() => {
    setMeta(null); setF(null); setData(null); setError(null); setConvictionTab("overview");
    api("get", "/meta", { params: { domain } }).then((m) => { setMeta(m); setF(initial(m)); }).catch((e) => setError(errMsg(e)));
  }, [domain, api]);

  const load = useCallback(() => {
    if (!f) return;
    const params = {
      domain,
      type: f.type,
      base: f.base,
      latest: f.latest,
      category: f.category,
      unit: filterParam(f.unit),
      range: filterParam(f.range),
    };
    if (domain === "emergency112" || domain === "hsp" || domain === "cybercrime" || domain === "conviction" || domain === "timeliness" || domain === "training" || domain === "antf") {
      params.grain = f.type === "Firing" ? "ytd" : (f.period_grain || "monthly");
    }
    api("get", "/dashboard", { params }).then(setData).catch((e) => setError(errMsg(e)));
  }, [api, domain, f]);
  useEffect(load, [load]);

  const context = useMemo(() => f && ({
    Domain: meta?.labels.label,
    ...(domain === "conviction" ? { "Court Type": f.type } : domain === "training" ? { "Training Type": f.type } : { "Case type": f.type }),
    Unit: filterLabel(f.unit),
    Comparison: f.comparison === "selected" ? "Selected period" : "Base vs Latest",
    ...(f.comparison === "selected"
      ? { Period: f.latest }
      : { "Base period": f.base, "Latest period": f.latest }),
    Range: filterLabel(f.range),
    "Rank category": f.category,
    ...((domain === "emergency112" || domain === "hsp" || domain === "cybercrime" || domain === "conviction" || domain === "timeliness" || domain === "antf" || (domain === "training" && f.type !== "Firing"))
      ? { "Period view": f.period_grain || "monthly" }
      : {}),
    ...(meta?.scope_range ? { "Access scope": meta.scope_range } : {}),
  }), [f, meta, domain]);

  const unitCategories = useMemo(() => {
    const map = {};
    for (const r of data?.rows || []) {
      if (r?.unit && r.category) map[r.unit] = r.category;
    }
    return map;
  }, [data]);

  if (error) return <div className="text-rose-700 text-sm mt-10" data-testid="dashboard-error">{error}</div>;
  if (!meta || !f) return <div className="flex items-center gap-2 text-slate-500 mt-20 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading…</div>;

  const labels = meta.labels;
  const included = data ? data.rows.filter((r) => r.included) : [];
  const samePeriod = f.base === f.latest && f.comparison !== "selected";
  const w = Math.round((data?.weight ?? 0.7) * 100);
  const notes = domain === "emergency112"
    ? [
      "Period performance = 80% response-time Scale score (latest A+B+C) + 20% %≤100m Scale score.",
      `Time improvement % = (base − latest) ÷ base × 100. Final score = ${w}% period performance + ${100 - w}% final improvement (80% time / 20% %≤100m bands). Category from score thresholds (Excellent ≥90 …).`,
      `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
    ]
    : domain === "training"
      ? (f.type === "Firing"
        ? [
          "Firing completion % = 100 × officers who completed firing ÷ total officers and staff. Rank by completion % (1 = highest).",
          "Category uses the same rank clubbing as Training: Top ≤10, Good ≤20, Needs Improvement ≤30, else Low. Score = completion %.",
          `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
        ]
        : f.type === "Combined"
          ? [
            "Combined score = 50% Training score + 50% Firing score (both on a 0–100 scale).",
            "Only units with both Training and Firing data are ranked. Training uses the selected Base→Latest window; Firing uses the YTD period.",
            `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
          ]
        : [
          "% trained = 100 × training attendances ÷ approved strength. Marks from the Ranking bands (≥25%→10 … <5%→0).",
          "Rank by Marks (1 = highest). Category: Top ≤10, Good ≤20, Needs Improvement ≤30, else Low. Score = Marks × 10. Period view rolls attendances; approved strength stays the denominator.",
          `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
        ])
      : domain === "antf"
        ? [
          "Meetings counted from Meeting Conducted date cells (multi-date months count as multiple). MoM uploaded is the Jan–Oct YTD total from the workbook.",
          "Marks = (latest-window meetings × 3) + (MoM × 2 only when the window is full Jan–Oct YTD). Rank by marks (ties share rank). Category: Top ≤10 · Good ≤20 · Needs ≤30 · else Low.",
          `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
        ]
        : domain === "cybercrime"
          ? [
            "Financial fraud: Detection % = detected ÷ registered; Freeze % / Recovery % = amount ÷ fraud ₹ (capped at 100).",
            "Performance = cohort min–max of Detection 40% + Freeze 40% + Recovery 20%. Improvement uses the same weights on percentage-point change. Overall = 70% performance + 30% improvement. Rank eligibility scales the ≥10 registered rule by period type (Monthly ≥1 · Quarterly ≥3 · Half-yearly ≥5 · YTD/Yearly ≥10); Nodal Cyber PS is excluded. Categories are quintiles of the ranked pool.",
            `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
          ]
        : domain === "hsp"
          ? [
            "Lower accident and fatality counts score better. Performance = inverted min–max on latest accidents (30%) and fatalities (70%).",
            `Improvement from reduction % bands (Excel Chart). Final score = ${w}% performance + ${100 - w}% improvement (accidents 20% / fatalities 70%). Category by rank (Conviction bands): Top ≤10 · Good ≤20 · Moderate ≤30 · Needs ≤40 · else Low.`,
            `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
          ]
        : domain === "conviction"
          ? [
            `Rate = 100 × ${labels.num} ÷ ${labels.den}. Improvement = latest − base (pp). Marks: ≤0→0, ≤1→2, ≤3→4, ≤5→6, ≤8→8, else→10; improvement score = marks × 10.`,
            `Performance score = (unit latest rate − cohort min) ÷ (cohort max − cohort min) × 100. Overall = ${w}% performance + ${100 - w}% improvement score.`,
            `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
          ]
        : [
          `Rate = 100 × ${labels.num} ÷ ${labels.den}. Improvement = latest rate − base rate (percentage points).`,
          `Performance score = (unit latest rate − cohort min) ÷ (cohort max − cohort min) × 100. Overall = ${w}% performance + ${100 - w}% improvement score.`,
          `Scoring policy v${data?.policy_version ?? "-"} · dataset ${meta.dataset.filename} (${meta.dataset.source}) · as of ${fmtDate(meta.dataset.uploaded_at)}`,
        ];

  return (
    <div data-testid={`dashboard-${domain}`}>
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end justify-between gap-3 sm:gap-4 mb-4 sm:mb-5">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900" data-testid="dashboard-title">
            {`${String(labels.label || "").replace(/\s*Performance\s*$/i, "").trim()} Performance`}
          </h1>
        </div>
        <div className="flex items-start sm:items-center gap-2 text-xs text-slate-600 surface-panel px-3 py-2 rounded-sm w-full sm:w-auto max-w-full" data-testid="dataset-status">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-sm bg-emerald-50 text-emerald-700 shrink-0">
            <Database className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 break-words">Source: {meta.dataset.filename} · {meta.dataset.record_count} records · {fmtDate(meta.dataset.uploaded_at)}</span>
        </div>
      </div>
      {domain === "conviction" ? (
        <div className="mt-2">
          <Tabs value={convictionTab} onValueChange={setConvictionTab} data-testid="conviction-section-tabs">
            <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-1 sm:grid-cols-3 gap-1 w-full mb-4">
              <TabsTrigger
                value="overview"
                className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
                data-testid="conviction-tab-overview"
              >
                Overview
              </TabsTrigger>
              <TabsTrigger
                value="rankings"
                className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
                data-testid="conviction-tab-rankings"
              >
                Unit Level Details
              </TabsTrigger>
              <TabsTrigger
                value="score-table"
                className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
                data-testid="conviction-tab-score-table"
              >
                Unit Level Table
              </TabsTrigger>
            </TabsList>
            <div className="mb-4">
              <FilterBar
                meta={meta}
                f={f}
                set={setF}
                onReset={() => setF(initial(meta))}
                unitCategories={unitCategories}
                embedded
                testId="conviction-shared-filters"
              />
            </div>
            <TabsContent value="overview" className="mt-0 focus-visible:ring-0">
              <ConvictionDetailedOverview
                meta={meta}
                f={f}
                setF={setF}
                unitCategories={unitCategories}
                hideFilters
                onReset={() => setF(initial(meta))}
              />
            </TabsContent>
            <TabsContent value="rankings" className="mt-0 focus-visible:ring-0">
              {samePeriod && <div className="mt-1 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
              {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
              {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
                <div className="space-y-5 mt-5">
                  <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
                  <ChartsPanel domain={domain} rows={included} onSelectUnit={setExplainUnit} filterLabel={`${f.type} · ${f.base} → ${f.latest}`} />
                </div>
              )}
            </TabsContent>
            <TabsContent value="score-table" className="mt-0 focus-visible:ring-0">
              {samePeriod && <div className="mt-1 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
              {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
              {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
                <div className="space-y-5 mt-5">
                  <RankingTable domain={domain} labels={labels} rows={data.rows} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
                  <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      ) : domain === "timeliness" ? (
        <Tabs defaultValue="overview" className="mt-2" data-testid="timeliness-section-tabs">
          <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-1 sm:grid-cols-3 gap-1 w-full mb-4">
            <TabsTrigger
              value="overview"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="timeliness-tab-overview"
            >
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="rankings"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="timeliness-tab-rankings"
            >
              Unit Level Details
            </TabsTrigger>
            <TabsTrigger
              value="score-table"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="timeliness-tab-score-table"
            >
              Unit Level Table
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="mt-0 focus-visible:ring-0">
            <TimelinessDetailedOverview />
          </TabsContent>
          <TabsContent value="rankings" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
                <ChartsPanel
                  domain={domain}
                  rows={included}
                  onSelectUnit={setExplainUnit}
                  filterLabel={`${meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"} · ${f.type} · ${f.base} → ${f.latest}`}
                />
              </div>
            )}
          </TabsContent>
          <TabsContent value="score-table" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <RankingTable domain={domain} labels={labels} rows={data.rows} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
                <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      ) : domain === "emergency112" ? (
        <Tabs defaultValue="overview" className="mt-2" data-testid="emergency112-section-tabs">
          <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-1 sm:grid-cols-3 gap-1 w-full mb-4">
            <TabsTrigger
              value="overview"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="emergency112-tab-overview"
            >
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="rankings"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="emergency112-tab-rankings"
            >
              Unit Level Details
            </TabsTrigger>
            <TabsTrigger
              value="score-table"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="emergency112-tab-score-table"
            >
              Unit Level Table
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="mt-0 focus-visible:ring-0">
            <Emergency112DetailedOverview />
          </TabsContent>
          <TabsContent value="rankings" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
                <ChartsPanel
                  domain={domain}
                  rows={included}
                  onSelectUnit={setExplainUnit}
                  filterLabel={`${meta.period_grains?.[f.period_grain || "monthly"]?.label || "Monthly"} · ${f.base} → ${f.latest}`}
                  maharashtraScore={data.state?.avg_overall_score}
                />
              </div>
            )}
          </TabsContent>
          <TabsContent value="score-table" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <RankingTable domain={domain} labels={labels} rows={data.rows} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
                <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      ) : domain === "hsp" ? (
        <Tabs defaultValue="overview" className="mt-2" data-testid="hsp-section-tabs">
          <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-1 sm:grid-cols-3 gap-1 w-full mb-4">
            <TabsTrigger
              value="overview"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="hsp-tab-overview"
            >
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="rankings"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="hsp-tab-rankings"
            >
              Unit Level Details
            </TabsTrigger>
            <TabsTrigger
              value="score-table"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="hsp-tab-score-table"
            >
              Unit Level Table
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="mt-0 focus-visible:ring-0">
            <HspDetailedOverview />
          </TabsContent>
          <TabsContent value="rankings" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
                <ChartsPanel
                  domain={domain}
                  rows={included}
                  onSelectUnit={setExplainUnit}
                  filterLabel={`${f.base} → ${f.latest}`}
                />
              </div>
            )}
          </TabsContent>
          <TabsContent value="score-table" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <RankingTable domain={domain} labels={labels} rows={data.rows} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
                <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      ) : domain === "cybercrime" ? (
        <Tabs defaultValue="overview" className="mt-2" data-testid="cybercrime-section-tabs">
          <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-1 sm:grid-cols-3 gap-1 w-full mb-4">
            <TabsTrigger
              value="overview"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="cybercrime-tab-overview"
            >
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="rankings"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="cybercrime-tab-rankings"
            >
              Unit Level Details
            </TabsTrigger>
            <TabsTrigger
              value="score-table"
              className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm"
              data-testid="cybercrime-tab-score-table"
            >
              Unit Level Table
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="mt-0 focus-visible:ring-0">
            <CybercrimeDetailedOverview />
          </TabsContent>
          <TabsContent value="rankings" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
                <ChartsPanel
                  domain={domain}
                  rows={included}
                  onSelectUnit={setExplainUnit}
                  filterLabel={`${f.base} → ${f.latest}`}
                />
              </div>
            )}
          </TabsContent>
          <TabsContent value="score-table" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <RankingTable domain={domain} labels={labels} rows={data.rows} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
                <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      ) : domain === "training" ? (
        <Tabs defaultValue="overview" className="mt-2" data-testid="training-section-tabs">
          <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-1 sm:grid-cols-3 gap-1 w-full mb-4">
            <TabsTrigger value="overview" className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm" data-testid="training-tab-overview">Overview</TabsTrigger>
            <TabsTrigger value="rankings" className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm" data-testid="training-tab-rankings">Unit Level Details</TabsTrigger>
            <TabsTrigger value="score-table" className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm" data-testid="training-tab-score-table">Unit Level Table</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="mt-0 focus-visible:ring-0">
            <TrainingDetailedOverview />
          </TabsContent>
          <TabsContent value="rankings" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && f.type !== "Firing" && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
                <TrainingUnitLevelCharts
                  rows={included}
                  state={data.state}
                  f={f}
                  selectedUnits={Array.isArray(f.unit) ? f.unit : []}
                  selectedRanges={selectedRangeList(f)}
                  onToggleUnit={(unitName) => setF((prev) => toggleUnitFilter(prev, unitName, meta))}
                  onToggleRange={(rangeName) => setF((prev) => toggleRangeFilter(prev, rangeName, meta))}
                  chartVariant={f.type === "Firing" ? "firing" : f.type === "Combined" ? "combined" : "training"}
                />
                <ChartsPanel
                  domain={domain}
                  rows={included}
                  chartVariant={f.type === "Firing" ? "firing" : "training"}
                  onSelectUnit={setExplainUnit}
                  filterLabel={f.type === "Firing"
                    ? `${f.type} · ${f.latest}`
                    : f.type === "Combined"
                      ? `Combined · ${f.base} → ${f.latest}`
                      : `${f.type} · ${f.base} → ${f.latest}`}
                  maharashtraScore={data.state?.avg_overall_score}
                />
              </div>
            )}
          </TabsContent>
          <TabsContent value="score-table" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && f.type !== "Firing" && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <RankingTable domain={domain} labels={labels} rows={data.rows} type={f.type} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
                <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      ) : domain === "antf" ? (
        <Tabs defaultValue="overview" className="mt-2" data-testid="antf-section-tabs">
          <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-1 sm:grid-cols-3 gap-1 w-full mb-4">
            <TabsTrigger value="overview" className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm" data-testid="antf-tab-overview">Overview</TabsTrigger>
            <TabsTrigger value="rankings" className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm" data-testid="antf-tab-rankings">Unit Level Details</TabsTrigger>
            <TabsTrigger value="score-table" className="rounded-sm px-3 py-1.5 text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm" data-testid="antf-tab-score-table">Unit Level Table</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="mt-0 focus-visible:ring-0">
            <AntfDetailedOverview />
          </TabsContent>
          <TabsContent value="rankings" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
                <ChartsPanel
                  domain={domain}
                  rows={included}
                  onSelectUnit={setExplainUnit}
                  filterLabel={`${f.base} → ${f.latest}`}
                />
              </div>
            )}
          </TabsContent>
          <TabsContent value="score-table" className="mt-0 focus-visible:ring-0">
            <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
            {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
            {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
            {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
              <div className="space-y-5 mt-5">
                <RankingTable domain={domain} labels={labels} rows={data.rows} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
                <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
              </div>
            )}
          </TabsContent>
        </Tabs>
      ) : (
        <>
          <FilterBar meta={meta} f={f} set={setF} onReset={() => setF(initial(meta))} unitCategories={unitCategories} />
          {samePeriod && <div className="mt-4 flex items-center gap-2 text-xs bg-teal-50 border border-teal-200 text-teal-800 px-3 py-2 rounded-sm" data-testid="same-period-warning"><Info className="h-4 w-4" />Base and latest period are the same — improvement will be zero.</div>}
          {meta.scope_range && <div className="mt-4 text-xs text-slate-600 bg-sky-50 border border-sky-200 px-3 py-2 rounded-sm" data-testid="scope-notice">Showing units of <b>{meta.scope_range}</b> only. Ranks and scores are computed against the full statewide cohort.</div>}
          {!data ? <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Calculating scores…</div> : (
            <div className="space-y-5 mt-5">
              <KpiRow domain={domain} data={data} f={f} labels={labels} included={included} />
              <ChartsPanel
                domain={domain}
                rows={included}
                onSelectUnit={setExplainUnit}
                filterLabel={`${f.type} · ${f.base} → ${f.latest}`}
              />
              <RankingTable domain={domain} labels={labels} rows={data.rows} onExplain={setExplainUnit} exportContext={context} exportNotes={notes} />
              <p className="text-[11px] text-slate-500 leading-relaxed" data-testid="definitions-note">{notes.join(" ")} Table shows only units matching the current unit, range, and category filters.</p>
            </div>
          )}
        </>
      )}
      <ExplainDialog open={!!explainUnit} onOpenChange={(o) => !o && setExplainUnit(null)} labels={labels}
        params={explainUnit ? {
          domain,
          type: f.type,
          ...(domain === "training" ? { grain: f.type === "Firing" ? "ytd" : (f.period_grain || "monthly") } : {}),
          base: f.base,
          latest: f.latest,
          unit: explainUnit,
          ...((domain === "emergency112" || domain === "hsp" || domain === "cybercrime" || domain === "conviction" || domain === "timeliness" || domain === "antf")
            ? { grain: f.period_grain || "monthly" }
            : {}),
        } : null} />
    </div>
  );
}
