import { Kpi, Delta } from "@/components/Primitives";
import { fmt, fmtInt } from "@/lib/format";
import { shortPeriod } from "@/lib/convictionNewDashboard";

function avgField(rows, key) {
  const vals = (rows || []).map((r) => r[key]).filter((v) => v != null && !Number.isNaN(Number(v)));
  if (!vals.length) return null;
  return vals.reduce((a, v) => a + Number(v), 0) / vals.length;
}

function bestWorst(rows) {
  const scored = (rows || []).filter((r) => r.overall_score != null);
  if (!scored.length) return { best: null, worst: null };
  const sorted = [...scored].sort((a, b) => (b.overall_score ?? -1) - (a.overall_score ?? -1));
  return { best: sorted[0], worst: sorted[sorted.length - 1] };
}

function Row({ title, children }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="text-[11px] uppercase tracking-[0.14em] font-bold text-slate-500 whitespace-nowrap">{title}</div>
        <div className="h-px flex-1 bg-slate-200" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2">{children}</div>
    </div>
  );
}

function pct(v) {
  return v == null || Number.isNaN(Number(v)) ? "—" : `${fmt(v)}%`;
}

export default function NewDashboardKpis({
  state,
  selection,
  rows,
  cohortRows,
  compareMode,
  hasSelection,
  latestLabel,
  baseLabel,
}) {
  const st = state || {};
  const sel = selection || {};
  const cohort = cohortRows?.length ? cohortRows : rows || [];
  const { best, worst } = bestWorst(cohort);
  const improved = cohort.filter((r) => (r.improvement ?? 0) > 0).length;
  const aboveState = cohort.filter(
    (r) => r.latest_rate != null && st.latest_rate != null && r.latest_rate > st.latest_rate,
  ).length;

  const avgPerf = avgField(cohort, "performance_score");
  const avgImp = avgField(cohort, "improvement_score");
  const mahScore = st.avg_overall_score != null ? fmt(st.avg_overall_score, 1) : "—";
  const mahScoreSub = compareMode
    ? `Perf ${avgPerf != null ? fmt(avgPerf, 1) : "—"} · Improvement ${avgImp != null ? fmt(avgImp, 1) : "—"}`
    : "Performance only";

  const baseLbl = shortPeriod(baseLabel) || baseLabel;
  const latestLbl = shortPeriod(latestLabel) || latestLabel;

  const included = rows || [];
  const singleUnit = included.length === 1 ? included[0] : null;
  const selPerf = avgField(included, "performance_score");
  const selImp = avgField(included, "improvement_score");
  const selScore =
    singleUnit?.overall_score != null
      ? fmt(singleUnit.overall_score, 1)
      : sel.avg_overall_score != null
        ? fmt(sel.avg_overall_score, 1)
        : "—";

  return (
    <div className="space-y-4" data-testid="conviction-new-dashboard-kpis">
      <Row title="Maharashtra (statewide)">
        {compareMode ? (
          <>
            <Kpi
              label="Base conviction rate"
              value={pct(st.base_rate)}
              sub={`${baseLbl} · ${fmtInt(st.base_num)} of ${fmtInt(st.base_den)}`}
              tone="base"
              testId="cnd-kpi-mh-base-rate"
              formula={{
                description: "Convicted ÷ trial (decided) cases, statewide, base period.",
                expression: "base_convicted ÷ base_trials × 100",
              }}
            />
            <Kpi
              label="Trial cases"
              value={fmtInt(st.latest_den)}
              sub={`${latestLbl} · base ${fmtInt(st.base_den)}`}
              tone="latest"
              testId="cnd-kpi-mh-trials"
              formula={{
                description: "Cases decided in trial during the latest period.",
                expression: "Sum of trial cases (latest)",
              }}
            />
            <Kpi
              label="Convicted cases"
              value={fmtInt(st.latest_num)}
              sub={`${latestLbl} · base ${fmtInt(st.base_num)}`}
              tone="latest"
              testId="cnd-kpi-mh-convicted"
            />
            <Kpi
              label="Statewide conviction rate"
              value={pct(st.latest_rate)}
              sub={latestLbl}
              tone="latest"
              testId="cnd-kpi-mh-rate"
            />
            <Kpi
              label="Change in conviction rate"
              value={<Delta value={st.improvement} />}
              sub="Latest − base, percentage points"
              tone="change"
              testId="cnd-kpi-mh-change"
            />
            <Kpi
              label="Maharashtra score"
              value={mahScore}
              sub={mahScoreSub}
              accent
              testId="cnd-kpi-mh-score"
              formula={{
                description: "Average unit overall score statewide (policy 70/30 performance + improvement). Improvement marks: ≤0→0, ≤1→2, ≤3→4, ≤5→6, ≤8→8, else→10; score = marks × 10.",
                expression: "avg(overall_score)\noverall = 0.7×performance + 0.3×(marks×10)",
              }}
            />
            <Kpi
              label="Units improved"
              value={`${improved} / ${cohort.length}`}
              sub="Conviction rate up vs base"
              testId="cnd-kpi-mh-improved"
            />
          </>
        ) : (
          <>
            <Kpi label="Trial cases" value={fmtInt(st.latest_den)} sub={latestLbl} tone="latest" testId="cnd-kpi-mh-trials" />
            <Kpi label="Convicted cases" value={fmtInt(st.latest_num)} sub={latestLbl} tone="latest" testId="cnd-kpi-mh-convicted" />
            <Kpi label="Statewide conviction rate" value={pct(st.latest_rate)} sub={latestLbl} tone="latest" testId="cnd-kpi-mh-rate" />
            <Kpi
              label="Best unit"
              value={best?.unit || "—"}
              sub={best ? `${pct(best.latest_rate)} · ${best.range || ""}` : undefined}
              testId="cnd-kpi-mh-best"
            />
            <Kpi
              label="Lowest unit"
              value={worst?.unit || "—"}
              sub={worst ? `${pct(worst.latest_rate)} · ${worst.range || ""}` : undefined}
              testId="cnd-kpi-mh-worst"
            />
            <Kpi label="Maharashtra score" value={mahScore} sub={mahScoreSub} accent testId="cnd-kpi-mh-score" />
            <Kpi
              label="Units above state rate"
              value={`${aboveState} / ${cohort.length}`}
              sub="Rate higher than Maharashtra"
              testId="cnd-kpi-mh-above"
            />
          </>
        )}
      </Row>

      {hasSelection && (
        <Row title="Selection">
          {compareMode ? (
            <>
              <Kpi
                label="Base conviction rate"
                value={pct(sel.base_rate)}
                sub={`${fmtInt(sel.base_num)} of ${fmtInt(sel.base_den)}`}
                tone="base"
                testId="cnd-kpi-sel-base-rate"
              />
              <Kpi
                label="Trial cases"
                value={fmtInt(sel.latest_den)}
                sub={`base ${fmtInt(sel.base_den)}`}
                tone="latest"
                testId="cnd-kpi-sel-trials"
              />
              <Kpi
                label="Convicted cases"
                value={fmtInt(sel.latest_num)}
                sub={`base ${fmtInt(sel.base_num)}`}
                tone="latest"
                testId="cnd-kpi-sel-convicted"
              />
              <Kpi
                label="Conviction rate"
                value={pct(sel.latest_rate)}
                sub={`Maharashtra ${pct(st.latest_rate)}`}
                tone="latest"
                testId="cnd-kpi-sel-rate"
              />
              <Kpi
                label="Change"
                value={<Delta value={sel.improvement} />}
                sub={`Maharashtra ${st.improvement == null ? "—" : `${st.improvement > 0 ? "+" : ""}${fmt(st.improvement)} pp`}`}
                tone="change"
                testId="cnd-kpi-sel-change"
              />
              <Kpi
                label="Overall score"
                value={selScore}
                sub={
                  compareMode && (selPerf != null || selImp != null)
                    ? `Perf ${selPerf != null ? fmt(selPerf, 1) : "—"} · Improvement ${selImp != null ? fmt(selImp, 1) : "—"}`
                    : `Maharashtra ${mahScore}`
                }
                accent
                testId="cnd-kpi-sel-score"
              />
              {singleUnit ? (
                <Kpi
                  label="Rank"
                  value={`#${singleUnit.rank ?? "—"} / ${cohort.length}`}
                  sub={singleUnit.category || singleUnit.range}
                  testId="cnd-kpi-sel-rank"
                />
              ) : (
                <Kpi
                  label="Units in selection"
                  value={String(sel.unit_count ?? included.length)}
                  sub={`${fmtInt(sel.latest_den)} trial cases`}
                  testId="cnd-kpi-sel-units"
                />
              )}
            </>
          ) : (
            <>
              <Kpi label="Trial cases" value={fmtInt(sel.latest_den)} sub={latestLbl} tone="latest" testId="cnd-kpi-sel-trials" />
              <Kpi label="Convicted cases" value={fmtInt(sel.latest_num)} sub={latestLbl} tone="latest" testId="cnd-kpi-sel-convicted" />
              <Kpi
                label="Conviction rate"
                value={pct(sel.latest_rate)}
                sub={`Maharashtra ${pct(st.latest_rate)}`}
                tone="latest"
                testId="cnd-kpi-sel-rate"
              />
              <Kpi label="Overall score" value={selScore} sub={`Maharashtra ${mahScore}`} accent testId="cnd-kpi-sel-score" />
              {singleUnit ? (
                <Kpi
                  label="Rank"
                  value={`#${singleUnit.rank ?? "—"} / ${cohort.length}`}
                  sub={singleUnit.category || singleUnit.range}
                  testId="cnd-kpi-sel-rank"
                />
              ) : (
                <Kpi
                  label="Units in selection"
                  value={String(sel.unit_count ?? included.length)}
                  testId="cnd-kpi-sel-units"
                />
              )}
            </>
          )}
        </Row>
      )}
    </div>
  );
}
