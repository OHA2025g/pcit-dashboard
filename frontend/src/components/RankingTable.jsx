import { useMemo, useState } from "react";
import { ArrowUpDown, Search, Calculator } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Panel, CategoryBadge, Delta } from "@/components/Primitives";
import ExportMenu from "@/components/ExportMenu";
import { fmt, fmtInt, fmtDuration, slug } from "@/lib/format";

/** Domains that show statewide MH score immediately before the unit overall/final score. */
const MH_SCORE_TABLE_DOMAINS = new Set([
  "conviction",
  "timeliness",
  "emergency112",
  "hsp",
  "cybercrime",
  "training",
]);

const MH_SCORE_COL = { key: "maharashtra_score", label: "Maharashtra Score" };

/** Insert Maharashtra Score immediately before overall_score when present. */
function withMaharashtraBeforeOverall(cols, domain) {
  if (!MH_SCORE_TABLE_DOMAINS.has(domain)) return cols;
  const out = [];
  for (const col of cols) {
    if (col.key === "overall_score") out.push(MH_SCORE_COL);
    if (col.key === "maharashtra_score") continue; // avoid duplicates
    out.push(col);
  }
  return out;
}

export const tableColumns = (domain, labels, type) => {
  let cols;
  if (domain === "emergency112") {
    cols = [
      { key: "rank", label: "Rank" },
      { key: "unit", label: "District" },
      { key: "base_total_sec", label: "Base Response Time" },
      { key: "latest_total_sec", label: "Latest Response Time" },
      { key: "base_co_sec", label: "Base CO" },
      { key: "latest_co_sec", label: "Latest CO" },
      { key: "base_do_sec", label: "Base DO" },
      { key: "latest_do_sec", label: "Latest DO" },
      { key: "base_mdt_sec", label: "Base MDT" },
      { key: "latest_mdt_sec", label: "Latest MDT" },
      { key: "base_rate", label: "Base % ≤100m" },
      { key: "latest_rate", label: "Latest % ≤100m" },
      { key: "time_improvement_pct", label: "Time Improvement %" },
      { key: "pct_improvement", label: "100m Improvement (pp)" },
      { key: "performance_score", label: "Period Performance" },
      { key: "improvement_score", label: "Final Improvement" },
      { key: "overall_score", label: "Final Score" },
      { key: "category", label: "Category" },
      { key: "rank_movement", label: "Rank Move" },
    ];
  } else if (domain === "training" && type === "Firing") {
    cols = [
      { key: "rank", label: "Rank" },
      { key: "unit", label: "Unit" },
      { key: "latest_den", label: "Strength" },
      { key: "latest_num", label: "Completed" },
      { key: "latest_beyond", label: "Remaining" },
      { key: "latest_rate", label: "Completion %" },
      { key: "overall_score", label: "Score" },
      { key: "category", label: "Category" },
      { key: "rank_movement", label: "Rank Move" },
    ];
  } else if (domain === "training") {
    cols = [
      { key: "rank", label: "Rank" },
      { key: "unit", label: "Unit" },
      { key: "base_den", label: "Base Headcount" },
      { key: "base_num", label: "Base Trained" },
      { key: "base_rate", label: "Base % Trained" },
      { key: "latest_den", label: "Latest Headcount" },
      { key: "latest_num", label: "Latest Trained" },
      { key: "latest_rate", label: "Latest % Trained" },
      { key: "marks", label: "Marks" },
      { key: "overall_score", label: "Score (×10)" },
      { key: "category", label: "Category" },
      { key: "rank_movement", label: "Rank Move" },
    ];
  } else if (domain === "antf") {
    cols = [
      { key: "rank", label: "Rank" },
      { key: "unit", label: "Unit" },
      { key: "base_meetings", label: "Base Meetings" },
      { key: "latest_meetings", label: "Latest Meetings" },
      { key: "mom_uploaded", label: "MoM YTD (NCORD)" },
      { key: "meeting_marks", label: "Meeting Marks (×3)" },
      { key: "upload_marks", label: "MoM Marks (×2)" },
      { key: "marks", label: "Total Marks" },
      { key: "improvement", label: "Δ Meetings" },
      { key: "category", label: "Category" },
      { key: "rank_movement", label: "Rank Move" },
    ];
  } else if (domain === "hsp") {
    cols = [
      { key: "rank", label: "Rank" },
      { key: "unit", label: "Unit" },
      { key: "base_accidents", label: "Base Accidents" },
      { key: "latest_accidents", label: "Latest Accidents" },
      { key: "base_killed", label: "Base Fatalities" },
      { key: "latest_killed", label: "Latest Fatalities" },
      { key: "accident_perf_score", label: "Accident Perf." },
      { key: "killed_perf_score", label: "Fatalities Perf." },
      { key: "performance_score", label: "Final Performance" },
      { key: "accident_improvement_marks", label: "Acc. Imp. Marks" },
      { key: "killed_improvement_marks", label: "Fatalities Imp. Marks" },
      { key: "improvement_score", label: "Final Improvement" },
      { key: "overall_score", label: "Final Score" },
      { key: "category", label: "Category" },
      { key: "rank_movement", label: "Rank Move" },
    ];
  } else if (domain === "cybercrime") {
    cols = [
      { key: "rank", label: "Rank" },
      { key: "unit", label: "Unit" },
      { key: "range", label: "Range" },
      { key: "latest_registered", label: "Latest Registered" },
      { key: "latest_detection_pct", label: "Detection %" },
      { key: "latest_freeze_pct", label: "Freeze %" },
      { key: "latest_recovery_pct", label: "Recovery %" },
      { key: "performance_score", label: "Performance" },
      { key: "improvement_score", label: "Improvement" },
      { key: "overall_score", label: "Overall Score" },
      { key: "category", label: "Category" },
      { key: "rank_movement", label: "Rank Move" },
    ];
  } else {
    cols = [
      { key: "rank", label: "Rank" },
      { key: "unit", label: "Unit" },
      { key: "range", label: "Range" },
      { key: "base_den", label: `Base ${labels.den}` },
      { key: "base_num", label: `Base ${labels.num}` },
      { key: "base_rate", label: "Base Rate %" },
      { key: "latest_den", label: `Latest ${labels.den}` },
      { key: "latest_num", label: `Latest ${labels.num}` },
      { key: "latest_rate", label: "Latest Rate %" },
      { key: "improvement", label: "Improvement (pp)" },
      ...(domain === "timeliness"
        ? [{ key: "base_beyond_rate", label: "Base Beyond %" }, { key: "latest_beyond_rate", label: "Latest Beyond %" }, { key: "latest_beyond", label: "Latest Beyond-Time" },
           { key: "latest_pending", label: "Latest Pending" }, { key: "latest_pending_rate", label: "Pending %" }]
        : [{ key: "latest_acquittal_rate", label: "Acquittal %" }]),
      { key: "rank_movement", label: "Rank Move" },
      { key: "performance_score", label: "Performance Score" },
      { key: "improvement_marks", label: "Imp. Marks" },
      { key: "improvement_score", label: "Imp. Score" },
      { key: "overall_score", label: "Overall Score" },
      { key: "category", label: "Rank Category" },
    ];
  }
  return withMaharashtraBeforeOverall(cols, domain);
};

const NUM_INT = ["base_den", "base_num", "latest_den", "latest_num", "latest_beyond", "latest_pending", "improvement_marks", "improvement_score", "meetings", "base_meetings", "latest_meetings", "mom_uploaded", "meeting_marks", "upload_marks", "marks", "base_accidents", "latest_accidents", "base_killed", "latest_killed", "base_injured", "latest_injured", "accident_improvement_marks", "killed_improvement_marks", "latest_registered", "base_registered", "latest_detected", "base_detected"];

export default function RankingTable({ domain, labels, rows, onExplain, exportContext, exportNotes, type }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState({ key: "rank", dir: 1 });
  const cols = tableColumns(domain, labels, type);
  // Statewide Maharashtra score = mean of all scored unit overall scores (full cohort).
  const maharashtraScore = useMemo(() => {
    const scores = (rows || [])
      .map((r) => r.overall_score)
      .filter((v) => v != null && Number.isFinite(Number(v)))
      .map(Number);
    if (!scores.length) return null;
    return scores.reduce((a, b) => a + b, 0) / scores.length;
  }, [rows]);
  // When unit/range/category filters are active, hide non-matching rows entirely.
  // Clearing those filters restores the full cohort table.
  const scopedRows = useMemo(() => {
    const hasExcluded = (rows || []).some((r) => r.included === false);
    return hasExcluded ? rows.filter((r) => r.included) : (rows || []);
  }, [rows]);
  const filtered = scopedRows.length !== (rows || []).length;
  const view = useMemo(() => {
    const injectMh = MH_SCORE_TABLE_DOMAINS.has(domain);
    const list = scopedRows
      .filter((r) => r.unit.toLowerCase().includes(q.toLowerCase()) || (r.range || "").toLowerCase().includes(q.toLowerCase()))
      .map((r) => (injectMh ? { ...r, maharashtra_score: maharashtraScore } : r));
    return [...list].sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === "string" ? x.localeCompare(y) : x - y) * sort.dir;
    });
  }, [scopedRows, q, sort, domain, maharashtraScore]);
  const toggle = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }));

  const render = (r, c) => {
    const v = r[c.key];
    if (c.key === "category") return <CategoryBadge value={v} />;
    if (c.key === "improvement") return <Delta value={v} suffix="" />;
    if (c.key === "rank_movement") return v === null || v === undefined ? <span className="text-slate-400">—</span> : <span className={`font-num font-semibold ${v > 0 ? "text-emerald-700" : v < 0 ? "text-rose-700" : "text-slate-500"}`}>{v > 0 ? `▲ ${v}` : v < 0 ? `▼ ${-v}` : "="}</span>;
    if (c.key === "session_jmfc_gap") return <Delta value={v} suffix="" />;
    if (c.key === "unit") return <span className="font-medium text-slate-900">{v}</span>;
    if (c.key === "range") return <span className="text-slate-500">{v}</span>;
    if (c.key === "rank") return <span className={`font-num font-bold ${v === 1 ? "text-teal-600" : "text-slate-900"}`}>{v ?? "—"}</span>;
    if (c.key === "maharashtra_score") {
      return <span className="font-num text-slate-700">{v == null ? "—" : fmt(v)}</span>;
    }
    if (c.key === "overall_score") return <span className="font-num font-bold text-brand-navy">{fmt(v)}</span>;
    if (c.key === "marks") return <span className="font-num font-bold text-teal-800">{v ?? "—"}</span>;
    if (
      c.key === "base_total_sec" || c.key === "latest_total_sec"
      || c.key === "base_co_sec" || c.key === "latest_co_sec"
      || c.key === "base_do_sec" || c.key === "latest_do_sec"
      || c.key === "base_mdt_sec" || c.key === "latest_mdt_sec"
    ) {
      return <span className="font-num">{fmtDuration(v)}</span>;
    }
    if (c.key === "time_improvement_pct" || c.key === "pct_improvement") return <Delta value={v} suffix="" />;
    return <span className="font-num">{NUM_INT.includes(c.key) ? fmtInt(v) : fmt(v)}</span>;
  };

  return (
    <Panel
      testId={`ranking-table-${domain}`}
      title="Unit-Wise Ranking And Score Calculation"
      subtitle={
        filtered
          ? `${view.length} selected of ${rows.length} units · Rank 1 = highest overall score · click a column to sort`
          : `${view.length} of ${rows.length} units · Rank 1 = highest overall score · click a column to sort`
      }
      right={
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-52">
            <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search unit or range" className="h-9 pl-8 w-full rounded-sm" data-testid="ranking-search-input" />
          </div>
          <ExportMenu title={`${labels.label} Rankings`} view={`${domain}-rankings`} columns={cols} rows={view} context={exportContext} notes={exportNotes} testId="ranking-export" />
        </div>
      }
    >
      <p className="sm:hidden text-[11px] text-slate-500 mb-2 -mt-1">Swipe horizontally to see all columns.</p>
      <div className="table-scroll overflow-y-auto max-h-[min(70vh,640px)] -mx-3 sm:-mx-5 -mb-3 sm:-mb-5 border-t border-slate-100">
        <table className="w-full min-w-[640px] sm:min-w-[720px] text-[12px] sm:text-[12.5px]" data-testid="ranking-table">
          <thead className="sticky top-0 bg-slate-50/95 backdrop-blur-sm z-10 shadow-[0_1px_0_0_rgb(241,245,249)]">
            <tr>
              {cols.map((c) => (
                <th key={c.key} onClick={() => toggle(c.key)} data-testid={`sort-${c.key}`}
                  className="text-left text-[11px] tracking-[0.02em] font-bold text-slate-600 px-3 py-2.5 whitespace-nowrap cursor-pointer select-none hover:text-slate-900 border-b border-slate-200">
                  <span className="inline-flex items-center gap-1">{c.label}{sort.key === c.key && <ArrowUpDown className="h-3 w-3" />}</span>
                </th>
              ))}
              <th className="px-3 py-2.5 border-b border-slate-200 text-[11px] tracking-[0.02em] font-bold text-slate-600">Explain</th>
            </tr>
          </thead>
          <tbody>
            {view.map((r) => (
              <tr key={r.unit} className={`border-b border-slate-100 hover:bg-teal-50/60 transition-colors ${r.rank === 1 ? "bg-teal-50/30" : ""}`} data-testid={`ranking-row-${slug(r.unit)}`}>
                {cols.map((c) => <td key={c.key} className="px-3 py-2 whitespace-nowrap">{render(r, c)}</td>)}
                <td className="px-3 py-2">
                  <button disabled={!r.eligible} onClick={() => onExplain(r.unit)} data-testid={`explain-btn-${slug(r.unit)}`}
                    className="inline-flex items-center gap-1 text-xs text-brand-navy hover:text-teal-700 disabled:opacity-30 transition-colors font-medium">
                    <Calculator className="h-3.5 w-3.5" />Steps
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
