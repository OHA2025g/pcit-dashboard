import { UAT_TABS } from "@/data/uatCases";
import { UAT_TESTERS } from "@/data/uatTesters";
import {
  collectFindings,
  domainProgressByTester,
  recentActivity,
  summarizeTester,
} from "@/lib/uatResults";
import { Panel } from "@/components/Primitives";
import { cn } from "@/lib/utils";

const STATUS_CLS = {
  untested: "text-slate-500",
  pass: "text-emerald-700",
  fail: "text-rose-700",
  blocked: "text-amber-800",
};

const STATUS_PILL = {
  pass: "border-emerald-200 bg-emerald-50 text-emerald-800",
  fail: "border-rose-200 bg-rose-50 text-rose-800",
  blocked: "border-amber-200 bg-amber-50 text-amber-900",
  untested: "border-slate-200 bg-slate-50 text-slate-600",
};

function tabLabel(id) {
  return UAT_TABS.find((t) => t.id === id)?.label || id;
}

function fmtWhen(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export default function UatTrackerDashboard({
  results,
  activeTesterId,
  onSelectTester,
  onJumpToCase,
}) {
  const summaries = UAT_TESTERS.map((t) => ({
    ...t,
    stats: summarizeTester(results, t.id),
  }));
  const findings = collectFindings(results);
  const progress = domainProgressByTester(results);
  const activity = recentActivity(results, 25);

  return (
    <div className="space-y-4" data-testid="uat-tracker-dashboard">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {summaries.map((t) => {
          const active = t.id === activeTesterId;
          const s = t.stats;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTester?.(t.id)}
              className={cn(
                "text-left rounded-sm border px-3 py-3 transition-colors",
                active
                  ? "border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/30"
                  : "border-slate-200 bg-white hover:bg-slate-50",
              )}
              data-testid={`uat-tracker-tester-${t.id}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-display text-lg font-semibold text-slate-900">{t.name}</div>
                  {t.email ? <div className="font-num text-[11px] text-slate-500 break-all">{t.email}</div> : null}
                </div>
                {active ? (
                  <span className="text-[10px] uppercase tracking-[0.12em] font-semibold text-teal-800">Focus</span>
                ) : null}
              </div>
              <div className="mt-2 grid grid-cols-4 gap-2">
                <div>
                  <div className={cn("font-num text-xl font-bold", STATUS_CLS.pass)}>{s.pass}</div>
                  <div className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-semibold">Pass</div>
                </div>
                <div>
                  <div className={cn("font-num text-xl font-bold", STATUS_CLS.fail)}>{s.fail}</div>
                  <div className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-semibold">Fail</div>
                </div>
                <div>
                  <div className={cn("font-num text-xl font-bold", STATUS_CLS.blocked)}>{s.blocked}</div>
                  <div className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-semibold">Blocked</div>
                </div>
                <div>
                  <div className="font-num text-xl font-bold text-slate-800">{s.coveragePct}%</div>
                  <div className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-semibold">Done</div>
                </div>
              </div>
              <div className="mt-2 text-xs text-slate-600">
                {s.tested} of {s.total} tested · {s.findings} finding{s.findings === 1 ? "" : "s"} · P0 open {s.p0Open}
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-teal-600"
                  style={{ width: `${Math.min(100, s.coveragePct)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      <Panel
        title="Domain progress by tester"
        subtitle="Who has covered each UAT tab"
        testId="uat-tracker-progress"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs min-w-[640px]">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-[0.12em] text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3 font-semibold">Domain</th>
                {UAT_TESTERS.map((t) => (
                  <th key={t.id} className="py-2 px-2 font-semibold">{t.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {progress.map((row) => (
                <tr key={row.tab} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-medium text-slate-800">{tabLabel(row.tab)}</td>
                  {UAT_TESTERS.map((t) => {
                    const cell = row.byTester[t.id];
                    return (
                      <td key={t.id} className="py-2 px-2">
                        <div className="font-num text-slate-800">
                          {cell.tested}/{cell.total}
                          <span className="text-slate-500"> · {cell.coveragePct}%</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          <span className="text-emerald-700">P{cell.pass}</span>
                          {" · "}
                          <span className="text-rose-700">F{cell.fail}</span>
                          {" · "}
                          <span className="text-amber-800">B{cell.blocked}</span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel
          title="Findings"
          subtitle={`${findings.length} fail / blocked with notes`}
          testId="uat-tracker-findings"
        >
          {findings.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">No fail or blocked results yet.</p>
          ) : (
            <ul className="space-y-2 max-h-[420px] overflow-y-auto">
              {findings.map((f) => (
                <li
                  key={`${f.testerId}-${f.caseId}`}
                  className="rounded-sm border border-slate-200 bg-white px-3 py-2"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-num text-xs font-bold text-brand-navy">{f.caseId}</span>
                    <span className={cn("inline-flex px-1.5 py-0.5 rounded-sm border text-[10px] font-semibold", STATUS_PILL[f.status])}>
                      {f.status}
                    </span>
                    <span className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-semibold">
                      {f.testerName} · {tabLabel(f.tab)}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-slate-900 mt-1">{f.title}</div>
                  {f.notes ? (
                    <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap">{f.notes}</p>
                  ) : (
                    <p className="text-xs text-slate-400 mt-1 italic">No notes</p>
                  )}
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400 font-num">{fmtWhen(f.updatedAt)}</span>
                    {onJumpToCase ? (
                      <button
                        type="button"
                        className="text-[11px] font-semibold text-teal-700 hover:underline"
                        onClick={() => onJumpToCase(f)}
                      >
                        Open case
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Recent activity"
          subtitle="Latest status updates across testers"
          testId="uat-tracker-activity"
        >
          {activity.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">No activity yet. Select a tester and mark cases.</p>
          ) : (
            <ul className="space-y-2 max-h-[420px] overflow-y-auto">
              {activity.map((a) => (
                <li
                  key={`${a.testerId}-${a.caseId}-${a.updatedAt}`}
                  className="rounded-sm border border-slate-200 bg-white px-3 py-2 flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] uppercase tracking-[0.12em] font-semibold text-slate-500">{a.testerName}</span>
                      <span className={cn("inline-flex px-1.5 py-0.5 rounded-sm border text-[10px] font-semibold", STATUS_PILL[a.status])}>
                        {a.status}
                      </span>
                      <span className="font-num text-xs font-bold text-brand-navy">{a.caseId}</span>
                    </div>
                    <div className="text-sm text-slate-800 mt-0.5 truncate">{a.title}</div>
                    {a.notes ? <p className="text-xs text-slate-600 mt-1 line-clamp-2">{a.notes}</p> : null}
                  </div>
                  <div className="text-[10px] text-slate-400 font-num shrink-0">{fmtWhen(a.updatedAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
