import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Loader2, ArrowRight, TrendingUp, TrendingDown } from "lucide-react";
import { useApi, errMsg } from "@/lib/api";
import { Panel, Kpi, Delta } from "@/components/Primitives";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmt, fmtInt, fmtDate, fmtPP } from "@/lib/format";
import MaharashtraMap from "@/components/MaharashtraMap";
import OverviewDishaScoreCards from "@/components/OverviewDishaScoreCards";
import OverviewNonSubmissionDefaulters from "@/components/OverviewNonSubmissionDefaulters";
import OverviewPeriodFilters from "@/components/OverviewPeriodFilters";
import CategoryDistributionChart from "@/components/CategoryDistributionChart";
import ConvictionExecutiveOverview from "@/components/ConvictionExecutiveOverview";
import TimelinessExecutiveOverview from "@/components/TimelinessExecutiveOverview";
import Emergency112ExecutiveOverview from "@/components/Emergency112ExecutiveOverview";
import HspExecutiveOverview from "@/components/HspExecutiveOverview";
import { fadeUp, staggerContainer, staggerFast } from "@/lib/motion";

// Domain executives kept for DomainBlock/API; temporarily omitted from Overview tabs (Map only).
const DOMAIN_ORDER = [];
const TITLES = { conviction: "Conviction", timeliness: "Charge Sheet Timeliness", emergency112: "112 Performance", hsp: "HSP Performance", training: "Training Performance", antf: "ANTF Meetings" };
const TAB_LABELS = { conviction: "Conviction", timeliness: "60-90 Charge Sheet", emergency112: "112", hsp: "HSP", map: "Map" };
const MAP_TAB = "map";
const RATE = { conviction: "Conviction rate", timeliness: "Within-Time rate", emergency112: "% closed ≤100m", hsp: "Final score", training: "% people trained", antf: "Total marks" };
const DOMAIN_PATH = { conviction: "conviction", timeliness: "timeliness", emergency112: "112", hsp: "hsp", training: "training", antf: "antf" };

const UnitList = ({ title, icon: Icon, rows, tone, testId }) => (
  <div data-testid={testId}>
    <div className={`flex items-center gap-1.5 text-[11px] tracking-[0.02em] font-bold mb-2 ${tone}`}><Icon className="h-3.5 w-3.5" />{title}</div>
    {rows.map((r) => (
      <div key={r.unit} className="flex items-center justify-between py-1.5 border-b border-slate-100 text-sm">
        <span className="truncate"><span className={`font-num text-xs mr-2 ${r.rank === 1 ? "text-teal-600 font-bold" : "text-slate-400"}`}>#{r.rank}</span>{r.unit}</span>
        <span className="font-num font-semibold">{fmt(r.overall_score)}</span>
      </div>
    ))}
  </div>
);

const DomainBlock = ({ domain, d, compareMode = true }) => {
  const mahScore = d?.totals?.avg_overall_score;
  const mahTick = mahScore == null ? null : Math.max(0, Math.min(100, Number(mahScore)));
  const showRangeRanking = !(domain === "emergency112" || domain === "training" || domain === "antf" || domain === "hsp");
  return (
  <motion.section variants={fadeUp} className="space-y-4" data-testid={`overview-${domain}`}>
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 sm:gap-4">
      <div className="min-w-0">
        <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">{TITLES[domain]}</h2>
        <p className="text-xs text-slate-500 mt-0.5 break-words">{d.type} · {d.base} → {d.latest} · data as of {fmtDate(d.as_of)}</p>
      </div>
      <Link
        to={`/${DOMAIN_PATH[domain] || domain}`}
        className="group text-sm text-brand-navy hover:text-teal-700 inline-flex items-center gap-1.5 font-medium transition-colors shrink-0"
        data-testid={`overview-open-${domain}`}
      >
        Open dashboard
        <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
      </Link>
    </div>
    <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {domain === "antf" ? (
        <>
          <Kpi label="Total meetings from Jan 2026" value={fmtInt(d.totals.total_meetings)} sub={d.latest} accent testId={`ov-${domain}-meetings`} titleSize="sm" />
          <Kpi label="MoM uploaded (NCORD)" value={fmtInt(d.totals.total_mom_uploaded)} sub="Months with minutes" testId={`ov-${domain}-mom`} titleSize="sm" />
          <Kpi label="Total marks scored" value={fmtInt(d.totals.total_marks)} sub="Meetings×3 + MoM×2" accent testId={`ov-${domain}-marks`} titleSize="sm" />
          <Kpi label="Avg marks / unit" value={fmt(d.totals.avg_marks, 1)} sub={`${d.totals.scored_count} of ${d.totals.unit_count} units`} testId={`ov-${domain}-avg`} titleSize="sm" />
        </>
      ) : domain === "hsp" ? (
        <>
          <Kpi label="Latest accidents" value={fmtInt(d.totals.total_accidents)} sub={d.latest} accent testId={`ov-${domain}-accidents`} titleSize="sm" />
          <Kpi label="Latest fatalities" value={fmtInt(d.totals.total_killed)} sub={d.latest} accent testId={`ov-${domain}-killed`} titleSize="sm" />
          <Kpi label="Latest injured" value={fmtInt(d.totals.total_injured)} sub={d.latest} testId={`ov-${domain}-injured`} titleSize="sm" />
          <Kpi label="Maharashtra Overall Score" value={fmt(d.totals.avg_overall_score)} sub={`${d.totals.scored_count} of ${d.totals.unit_count} units`} testId={`ov-${domain}-avg`} titleSize="sm" />
        </>
      ) : (
        <>
          <Kpi label={`Base ${RATE[domain].toLowerCase()}`} value={`${fmt(d.totals.base_rate)}%`} sub={`${fmtInt(d.totals.base_num)} / ${fmtInt(d.totals.base_den)}`} testId={`ov-${domain}-base-rate`}
            formula={{
              description: `${RATE[domain]} for the base period from summed statewide counts (not an average of unit rates).`,
              expression: "(Σ numerator ÷ Σ denominator) × 100",
              example: `(${fmtInt(d.totals.base_num)} ÷ ${fmtInt(d.totals.base_den)}) × 100 = ${fmt(d.totals.base_rate)}%`,
            }} titleSize="sm" />
          <Kpi label={`Latest ${RATE[domain].toLowerCase()}`} value={`${fmt(d.totals.latest_rate)}%`} sub={`${fmtInt(d.totals.latest_num)} / ${fmtInt(d.totals.latest_den)}`} accent testId={`ov-${domain}-latest-rate`}
            formula={{
              description: `${RATE[domain]} for the latest period from summed statewide counts.`,
              expression: "(Σ numerator ÷ Σ denominator) × 100",
              example: `(${fmtInt(d.totals.latest_num)} ÷ ${fmtInt(d.totals.latest_den)}) × 100 = ${fmt(d.totals.latest_rate)}%`,
            }} titleSize="sm" />
          <Kpi label="Improvement" value={<Delta value={d.totals.improvement} />} sub="percentage points" testId={`ov-${domain}-improvement`}
            formula={{
              description: "Change in the statewide rate between latest and base periods, in percentage points.",
              expression: "Latest rate − Base rate",
              example: `${fmt(d.totals.latest_rate)}% − ${fmt(d.totals.base_rate)}% = ${d.totals.improvement == null ? "—" : `${d.totals.improvement >= 0 ? "+" : ""}${fmt(d.totals.improvement)} pp`}`,
            }} titleSize="sm" />
          <Kpi label="Avg overall score" value={fmt(d.totals.avg_overall_score)} sub={`${d.totals.scored_count} of ${d.totals.unit_count} units scored`} testId={`ov-${domain}-avg`}
            formula={{
              description: "Mean of unit overall scores. Each unit score blends performance against the statewide cohort with improvement over the base period (default 70% / 30%).",
              expression: "Avg(unit overall score)\nUnit overall = (perf weight × performance score) + (improvement weight × improvement score)",
              example: `${d.totals.scored_count} of ${d.totals.unit_count} units scored · average ${fmt(d.totals.avg_overall_score)}`,
            }} titleSize="sm" />
        </>
      )}
    </motion.div>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <Panel title="Top & Bottom Units" subtitle="By Overall Score">
        <div className="space-y-5">
          <UnitList
            title={(d.top?.length || 0) >= 5 ? "Top 5" : `Top ${d.top?.length || 0}`}
            icon={TrendingUp}
            rows={d.top}
            tone="text-emerald-700"
            testId={`ov-${domain}-top`}
          />
          {(d.bottom?.length || 0) > 0 && (
            <UnitList
              title={(d.bottom?.length || 0) >= 5 ? "Bottom 5" : `Bottom ${d.bottom.length}`}
              icon={TrendingDown}
              rows={d.bottom}
              tone="text-rose-700"
              testId={`ov-${domain}-bottom`}
            />
          )}
        </div>
      </Panel>
      <Panel title="Category Distribution" subtitle="Units Per Category" bodyClassName="flex items-center justify-center">
        <CategoryDistributionChart
          dist={d.distribution}
          unitsByCategory={d.units_by_category || {}}
          testId={`ov-${domain}-categories`}
        />
      </Panel>
      <Panel
        title={showRangeRanking ? "Range ranking" : "Unit Snapshot"}
        subtitle={showRangeRanking ? "Range score on the same 0–100 scale · orange tick = Maharashtra" : "Average Score"}
      >
        <div className="space-y-2.5" data-testid={`ov-${domain}-ranges`}>
          {!showRangeRanking ? (
            <div className="text-sm text-slate-600">
              <div className="flex justify-between py-1"><span>Units scored</span><span className="font-num font-semibold">{d.totals.scored_count} / {d.totals.unit_count}</span></div>
              <div className="flex justify-between py-1"><span>Avg score</span><span className="font-num font-semibold">{fmt(d.totals.avg_overall_score)}</span></div>
              {domain !== "antf" && domain !== "hsp" && <div className="flex justify-between py-1"><span>Latest {RATE[domain]}</span><span className="font-num font-semibold">{fmt(d.totals.latest_rate)}%</span></div>}
              {domain === "training" && <div className="flex justify-between py-1"><span>Avg Ranking marks</span><span className="font-num font-semibold">{fmt(d.totals.avg_marks, 1)}</span></div>}
              {domain === "antf" && <div className="flex justify-between py-1"><span>Total meetings</span><span className="font-num font-semibold">{fmtInt(d.totals.total_meetings)}</span></div>}
              {domain === "antf" && <div className="flex justify-between py-1"><span>Avg marks</span><span className="font-num font-semibold">{fmt(d.totals.avg_marks, 1)}</span></div>}
              {domain === "hsp" && <div className="flex justify-between py-1"><span>Latest accidents</span><span className="font-num font-semibold">{fmtInt(d.totals.total_accidents)}</span></div>}
              {domain === "hsp" && <div className="flex justify-between py-1"><span>Latest fatalities</span><span className="font-num font-semibold">{fmtInt(d.totals.total_killed)}</span></div>}
            </div>
          ) : (
            <>
              {(d.ranges || []).map((r, i) => {
                const score = r.overall_score ?? r.avg_overall_score;
                const width = Math.max(0, Math.min(100, Number(score) || 0));
                const delta = r.improvement;
                const deltaTone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-500";
                return (
                  <div
                    key={r.range}
                    className="grid grid-cols-[2.25rem_1fr_2.75rem] items-center gap-2 text-xs"
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    <span className="font-bold tabular-nums text-slate-400">#{i + 1}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-slate-800">
                        {r.range}{" "}
                        <span className="text-slate-400 font-normal">
                          ({r.unit_count})
                          {r.latest_rate != null ? ` · ${fmt(r.latest_rate)}%` : ""}
                          {compareMode && delta != null ? (
                            <>
                              {" · "}
                              <span className={deltaTone}>{`${fmtPP(delta)} pp`}</span>
                            </>
                          ) : null}
                        </span>
                      </span>
                      <span className="relative mt-1 block h-1.5 rounded-sm bg-slate-100">
                        <span
                          className="absolute inset-y-0 left-0 bg-brand-navy bar-grow rounded-sm"
                          style={{ width: `${width}%`, animationDelay: `${80 + i * 50}ms` }}
                        />
                        {mahTick != null ? (
                          <span
                            className="absolute -top-1 bottom-[-4px] w-0.5 bg-orange-600"
                            style={{ left: `${mahTick}%` }}
                            title={`Maharashtra ${fmt(mahTick, 1)}`}
                          />
                        ) : null}
                      </span>
                    </span>
                    <span className="font-num font-semibold text-right">{fmt(score, 1)}</span>
                  </div>
                );
              })}
              <p className="mt-2 text-[11px] text-slate-500">
                Maharashtra score{" "}
                <span className="font-bold text-slate-800">{mahTick == null ? "—" : fmt(mahTick, 1)}</span>
              </p>
            </>
          )}
        </div>
      </Panel>
    </div>
  </motion.section>
  );
};

function splitOverviewPayload(payload) {
  if (!payload) return { domains: null, filter: null };
  const { filter, ...rest } = payload;
  return { domains: rest, filter: filter || null };
}

export default function Overview() {
  const api = useApi();
  const [data, setData] = useState(null);
  const [filterMeta, setFilterMeta] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(null);
  const [selectedScoreKey, setSelectedScoreKey] = useState("disha");
  const [mapDomain, setMapDomain] = useState("disha");
  const [comparison, setComparison] = useState("base_vs_latest");
  const [periodType, setPeriodType] = useState("monthly");
  const [base, setBase] = useState(null);
  const [latest, setLatest] = useState(null);
  const [courtType, setCourtType] = useState("Both JMFC and Session");
  const [caseType, setCaseType] = useState("Both 60 Day & 90 Day");
  const [trainingType, setTrainingType] = useState("Training");
  const [filtersReady, setFiltersReady] = useState(false);
  const showCourtType = selectedScoreKey === "conviction" || mapDomain === "conviction";
  const showCaseType = selectedScoreKey === "timeliness" || mapDomain === "timeliness";
  const showTrainingType = selectedScoreKey === "training" || mapDomain === "training";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = {};
    if (filtersReady) {
      if (periodType) params.grain = periodType;
      if (comparison === "selected" && latest) {
        params.base = latest;
        params.latest = latest;
      } else {
        if (base) params.base = base;
        if (latest) params.latest = latest;
      }
    } else {
      params.grain = periodType || "monthly";
    }
    // Domain-specific filters only scope when that gauge/map is active.
    if (showCourtType && courtType) params.conviction_type = courtType;
    if (showCaseType && caseType) params.timeliness_type = caseType;
    if (showTrainingType && trainingType) params.training_type = trainingType;
    api("get", "/overview", { params })
      .then((res) => {
        if (cancelled) return;
        const { domains, filter } = splitOverviewPayload(res);
        setData(domains);
        if (filter) {
          setFilterMeta(filter);
          if (!filtersReady) {
            setPeriodType(filter.default_period_grain || "monthly");
            setBase(filter.default_base || null);
            setLatest(filter.default_latest || null);
            setFiltersReady(true);
          } else {
            const nextPeriods = filter.period_grains?.[periodType]?.periods || filter.periods || [];
            if (base && nextPeriods.length && !nextPeriods.includes(base)) {
              setBase(filter.default_base || nextPeriods[0] || null);
            }
            if (latest && nextPeriods.length && !nextPeriods.includes(latest)) {
              setLatest(filter.default_latest || nextPeriods[nextPeriods.length - 1] || null);
            }
          }
        } else {
          setFiltersReady(true);
        }
        const convTypes = domains?.conviction?.types;
        if (
          showCourtType
          && Array.isArray(convTypes)
          && convTypes.length
          && courtType
          && !convTypes.includes(courtType)
        ) {
          setCourtType(convTypes[convTypes.length - 1]);
        }
        const timTypes = domains?.timeliness?.types;
        if (
          showCaseType
          && Array.isArray(timTypes)
          && timTypes.length
          && caseType
          && !timTypes.includes(caseType)
        ) {
          setCaseType(timTypes[timTypes.length - 1]);
        }
        const trainOpts = (domains?.training?.training_type_options || [])
          .map((o) => (typeof o === "object" ? o.value : o))
          .filter(Boolean);
        const trainTypes = trainOpts.length
          ? trainOpts
          : (domains?.training?.types || []);
        if (
          showTrainingType
          && Array.isArray(trainTypes)
          && trainTypes.length
          && trainingType
          && !trainTypes.includes(trainingType)
        ) {
          setTrainingType(trainTypes.includes("Training") ? "Training" : trainTypes[0]);
        }
        setError(null);
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [api, filtersReady, comparison, periodType, base, latest, courtType, showCourtType, caseType, showCaseType, trainingType, showTrainingType]);

  const domainPayload = data;
  const domains = useMemo(
    () => (domainPayload ? DOMAIN_ORDER.filter((k) => domainPayload[k]) : []),
    [domainPayload],
  );
  const tabs = useMemo(() => [MAP_TAB, ...domains], [domains]);
  const activeTab = tab && tabs.includes(tab) ? tab : tabs[0];
  const showTabBar = domains.length > 0;

  const periodTypeOptions = useMemo(
    () => (filterMeta?.period_grain_options || []).map((o) => ({ value: o.id, label: o.label })),
    [filterMeta],
  );
  const periods = useMemo(() => {
    if (!filterMeta) return [];
    return filterMeta.period_grains?.[periodType]?.periods || filterMeta.periods || [];
  }, [filterMeta, periodType]);

  const courtTypeOptions = useMemo(() => {
    const fromApi = domainPayload?.conviction?.court_options
      || (domainPayload?.conviction?.types || []).map((t) => ({ value: t, label: t }));
    if (fromApi?.length) return fromApi;
    return ["JMFC", "Session", "Both JMFC and Session"];
  }, [domainPayload]);

  const caseTypeOptions = useMemo(() => {
    const fromApi = domainPayload?.timeliness?.deadline_options
      || (domainPayload?.timeliness?.types || []).map((t) => ({ value: t, label: t }));
    if (fromApi?.length) return fromApi;
    return ["60 Day", "90 Day", "Both 60 Day & 90 Day"];
  }, [domainPayload]);

  const trainingTypeOptions = useMemo(() => {
    const fromApi = domainPayload?.training?.training_type_options
      || (domainPayload?.training?.types || []).map((t) => ({ value: t, label: t }));
    if (fromApi?.length) return fromApi;
    return ["Training", "Firing", "Combined"];
  }, [domainPayload]);

  const onSelectScoreCard = (meta) => {
    setSelectedScoreKey(meta.key);
    if (meta.mapDomain) setMapDomain(meta.mapDomain);
  };

  const onComparisonChange = (mode) => {
    setComparison(mode);
    if (mode === "selected" && latest) {
      setBase(latest);
    } else if (mode === "base_vs_latest" && filterMeta) {
      const block = filterMeta.period_grains?.[periodType];
      if (block?.default_base) setBase(block.default_base);
      if (block?.default_latest) setLatest(block.default_latest);
    }
  };

  const onPeriodTypeChange = (next) => {
    setPeriodType(next);
    const block = filterMeta?.period_grains?.[next];
    if (block) {
      setBase(block.default_base || null);
      setLatest(block.default_latest || null);
    }
  };

  if (error) return <div className="text-rose-700 text-sm mt-10" data-testid="overview-error">{error}</div>;
  if (!domainPayload && loading) {
    return <div className="flex items-center gap-2 text-slate-500 mt-20 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading overview…</div>;
  }
  if (!domainPayload) return <div className="text-rose-700 text-sm mt-10">No overview data.</div>;

  return (
    <motion.div className="space-y-8" data-testid="overview-page" variants={staggerContainer} initial="hidden" animate="show">
      <motion.div variants={fadeUp} className="space-y-0">
        <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
          <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
          <div className="absolute -top-8 right-0 h-20 w-20 rounded-full bg-teal-500/10 blur-2xl pointer-events-none" />
          <div className="relative">
            <h1 className="font-display text-base sm:text-lg lg:text-xl font-bold tracking-tight leading-tight">
              Sr. Police Officers Dashboard
            </h1>
            <p className="text-slate-400 mt-1 max-w-xl text-[11px] md:text-xs leading-snug">
              Conviction, charge-sheet timeliness, 112, and HSP are scored separately, then combined.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-4 relative" data-testid="overview-map-only">
          {filterMeta && base && latest && (
            <OverviewPeriodFilters
              comparison={comparison}
              onComparisonChange={onComparisonChange}
              periodType={periodType}
              onPeriodTypeChange={onPeriodTypeChange}
              periodTypeOptions={periodTypeOptions}
              periods={periods}
              base={base}
              latest={latest}
              onBaseChange={setBase}
              onLatestChange={setLatest}
              onPeriodChange={(p) => {
                setLatest(p);
                setBase(p);
              }}
              showCourtType={showCourtType}
              courtType={courtType}
              courtTypeOptions={courtTypeOptions}
              onCourtTypeChange={setCourtType}
              showCaseType={showCaseType}
              caseType={caseType}
              caseTypeOptions={caseTypeOptions}
              onCaseTypeChange={setCaseType}
              showTrainingType={showTrainingType}
              trainingType={trainingType}
              trainingTypeOptions={trainingTypeOptions}
              onTrainingTypeChange={setTrainingType}
            />
          )}
          {loading && (
            <div className="absolute inset-0 z-10 bg-white/50 flex items-start justify-center pt-10 rounded-sm">
              <Loader2 className="h-5 w-5 animate-spin text-slate-500" />
            </div>
          )}
          <OverviewDishaScoreCards
            overview={domainPayload}
            selectedKey={selectedScoreKey}
            onSelect={onSelectScoreCard}
            comparison={comparison}
            periodType={periodType}
            base={base}
            latest={latest}
            courtType={courtType}
            caseType={caseType}
            trainingType={trainingType}
          />
          {showTabBar ? (
            <Tabs value={activeTab} onValueChange={setTab} data-testid="overview-domain-tabs">
              <TabsList className="rounded-sm bg-white border border-slate-200 h-auto p-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1 w-full">
                {tabs.map((k) => (
                  <TabsTrigger
                    key={k}
                    value={k}
                    className="rounded-sm px-2 sm:px-3 py-2 text-[11px] sm:text-sm w-full justify-center whitespace-normal text-center leading-snug data-[state=active]:bg-brand-chrome data-[state=active]:text-white data-[state=active]:shadow-none"
                    data-testid={`overview-tab-${k}`}
                  >
                    {TAB_LABELS[k] || TITLES[k]}
                  </TabsTrigger>
                ))}
              </TabsList>
              {domains.map((k) => (
                <TabsContent key={k} value={k} className="mt-5 focus-visible:ring-0">
                  {k === "conviction"
                    ? <ConvictionExecutiveOverview d={domainPayload[k]} />
                    : k === "timeliness"
                      ? <TimelinessExecutiveOverview d={domainPayload[k]} />
                      : k === "emergency112"
                        ? <Emergency112ExecutiveOverview d={domainPayload[k]} />
                        : k === "hsp"
                          ? <HspExecutiveOverview d={domainPayload[k]} />
                          : <DomainBlock domain={k} d={domainPayload[k]} compareMode={comparison !== "selected"} />}
                </TabsContent>
              ))}
              <TabsContent value={MAP_TAB} className="mt-5 focus-visible:ring-0">
                <MaharashtraMap
                  overview={domainPayload}
                  domain={mapDomain}
                  trendBase={base}
                  trendLatest={latest}
                  comparison={comparison}
                  periodGrain={periodType}
                />
              </TabsContent>
            </Tabs>
          ) : (
            <MaharashtraMap
              overview={domainPayload}
              domain={mapDomain}
              trendBase={base}
              trendLatest={latest}
              comparison={comparison}
              periodGrain={periodType}
            />
          )}
          <OverviewNonSubmissionDefaulters />
        </div>
      </motion.div>

    </motion.div>
  );
}
