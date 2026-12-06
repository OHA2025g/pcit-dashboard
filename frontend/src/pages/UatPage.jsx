import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  Link2,
  RotateCcw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/Primitives";
import { cn } from "@/lib/utils";
import { UAT_CASES, UAT_SECTIONS, UAT_STATUSES } from "@/data/uatCases";

const STORAGE_KEY = "pcit.uat.results.v1";

const STATUS_META = {
  untested: { label: "Untested", cls: "border-slate-200 bg-slate-50 text-slate-600" },
  pass: { label: "Pass", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  fail: { label: "Fail", cls: "border-rose-200 bg-rose-50 text-rose-800" },
  blocked: { label: "Blocked", cls: "border-amber-200 bg-amber-50 text-amber-900" },
};

const PRIORITY_CLS = {
  P0: "border-rose-300 bg-rose-50 text-rose-800",
  P1: "border-sky-300 bg-sky-50 text-sky-800",
  P2: "border-slate-300 bg-slate-50 text-slate-700",
};

function loadResults() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function emptyResult() {
  return { status: "untested", notes: "", updatedAt: null };
}

export default function UatPage() {
  const [results, setResults] = useState(() => loadResults());
  const [section, setSection] = useState("All");
  const [priority, setPriority] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [tester, setTester] = useState(() => localStorage.getItem("pcit.uat.tester") || "");

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(results));
  }, [results]);

  useEffect(() => {
    localStorage.setItem("pcit.uat.tester", tester);
  }, [tester]);

  const updateCase = useCallback((id, patch) => {
    setResults((prev) => {
      const current = prev[id] || emptyResult();
      return {
        ...prev,
        [id]: {
          ...current,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return UAT_CASES.filter((c) => {
      if (section !== "All" && c.section !== section) return false;
      if (priority !== "All" && c.priority !== priority) return false;
      const st = (results[c.id] || emptyResult()).status;
      if (statusFilter !== "All" && st !== statusFilter) return false;
      if (!q) return true;
      return [c.id, c.title, c.area, c.steps, c.expected, c.section]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [section, priority, statusFilter, query, results]);

  const counts = useMemo(() => {
    const out = { total: UAT_CASES.length, untested: 0, pass: 0, fail: 0, blocked: 0, p0Open: 0 };
    for (const c of UAT_CASES) {
      const st = (results[c.id] || emptyResult()).status;
      out[st] += 1;
      if (c.priority === "P0" && st !== "pass") out.p0Open += 1;
    }
    return out;
  }, [results]);

  const pageUrl = typeof window !== "undefined" ? `${window.location.origin}/uat` : "/uat";

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      toast.success("UAT link copied");
    } catch {
      toast.error("Could not copy link");
    }
  };

  const exportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      tester: tester || null,
      environment: pageUrl.replace(/\/uat$/, ""),
      summary: counts,
      cases: UAT_CASES.map((c) => ({
        ...c,
        result: results[c.id] || emptyResult(),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pcit-uat-results-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success("Results exported");
  };

  const resetAll = () => {
    if (!window.confirm("Clear all local UAT results on this browser?")) return;
    setResults({});
    toast.success("UAT results cleared");
  };

  return (
    <div className="space-y-5" data-testid="uat-page">
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[0.2em] text-teal-700 font-semibold flex items-center gap-1.5">
            <ClipboardCheck className="h-3.5 w-3.5" />
            Internal UAT · Link-only
          </div>
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 mt-1">
            UAT Test Cases
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Overview, Conviction, 60-90 Charge Sheet, and all 6 forms. This page is not listed in the sidebar — share the URL with testers only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Button type="button" variant="outline" className="rounded-sm h-9" onClick={copyLink} data-testid="uat-copy-link">
            <Copy className="h-4 w-4 mr-1.5" />Copy link
          </Button>
          <Button type="button" variant="outline" className="rounded-sm h-9" onClick={exportJson} data-testid="uat-export">
            <Download className="h-4 w-4 mr-1.5" />Export JSON
          </Button>
          <Button type="button" variant="outline" className="rounded-sm h-9 text-rose-700 hover:text-rose-800" onClick={resetAll} data-testid="uat-reset">
            <RotateCcw className="h-4 w-4 mr-1.5" />Reset
          </Button>
        </div>
      </div>

      <div className="surface-panel rounded-sm px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3" data-testid="uat-link-banner">
        <Link2 className="h-4 w-4 text-teal-700 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500 font-semibold">Direct access URL</div>
          <code className="text-xs sm:text-sm text-slate-800 break-all font-num">{pageUrl}</code>
        </div>
        <Input
          value={tester}
          onChange={(e) => setTester(e.target.value)}
          placeholder="Tester name"
          className="rounded-sm h-9 max-w-xs"
          data-testid="uat-tester-name"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5" data-testid="uat-summary">
        {[
          { label: "Total", value: counts.total, cls: "text-slate-900" },
          { label: "Pass", value: counts.pass, cls: "text-emerald-700" },
          { label: "Fail", value: counts.fail, cls: "text-rose-700" },
          { label: "Blocked", value: counts.blocked, cls: "text-amber-800" },
          { label: "Untested", value: counts.untested, cls: "text-slate-600" },
          { label: "P0 open", value: counts.p0Open, cls: counts.p0Open ? "text-rose-700" : "text-emerald-700" },
        ].map((s) => (
          <div key={s.label} className="surface-panel rounded-sm px-3 py-2.5">
            <div className={cn("font-display text-2xl font-bold tracking-tight font-num", s.cls)}>{s.value}</div>
            <div className="text-[10px] uppercase tracking-[0.14em] text-slate-500 font-semibold mt-0.5">{s.label}</div>
          </div>
        ))}
      </div>

      <Panel
        title="Case register"
        subtitle={`${filtered.length} of ${UAT_CASES.length} shown · results saved in this browser only`}
        testId="uat-register"
        right={(
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search cases"
                className="rounded-sm h-8 pl-8 w-[160px] sm:w-[200px]"
                data-testid="uat-search"
              />
            </div>
            <select
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="h-8 rounded-sm border border-slate-200 bg-white text-xs px-2"
              data-testid="uat-filter-section"
            >
              <option value="All">All sections</option>
              {UAT_SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="h-8 rounded-sm border border-slate-200 bg-white text-xs px-2"
              data-testid="uat-filter-priority"
            >
              <option value="All">All priorities</option>
              <option value="P0">P0</option>
              <option value="P1">P1</option>
              <option value="P2">P2</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 rounded-sm border border-slate-200 bg-white text-xs px-2"
              data-testid="uat-filter-status"
            >
              <option value="All">All statuses</option>
              {UAT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
            </select>
          </div>
        )}
      >
        <div className="space-y-3">
          {filtered.length === 0 && (
            <p className="text-sm text-slate-500 py-6 text-center">No cases match the current filters.</p>
          )}
          {filtered.map((c) => {
            const result = results[c.id] || emptyResult();
            return (
              <article
                key={c.id}
                className="rounded-sm border border-slate-200/90 bg-white/70 p-3 sm:p-4 space-y-3"
                data-testid={`uat-case-${c.id}`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-num text-xs font-bold text-brand-navy">{c.id}</span>
                      <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[10px] font-semibold", PRIORITY_CLS[c.priority])}>
                        {c.priority}
                      </span>
                      <span className="text-[10px] uppercase tracking-[0.12em] text-slate-500 font-semibold">
                        {c.section} · {c.area}
                      </span>
                      <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[10px] font-semibold", STATUS_META[result.status].cls)}>
                        {STATUS_META[result.status].label}
                      </span>
                    </div>
                    <h3 className="font-display text-sm sm:text-[15px] font-semibold text-slate-900 tracking-tight">
                      {c.title}
                    </h3>
                    <p className="text-xs text-slate-600"><span className="font-semibold text-slate-700">Steps:</span> {c.steps}</p>
                    <p className="text-xs text-slate-600"><span className="font-semibold text-slate-700">Expected:</span> {c.expected}</p>
                  </div>
                  {c.href && (
                    <Button asChild variant="outline" size="sm" className="rounded-sm h-8 shrink-0">
                      <Link to={c.href} target="_blank" rel="noreferrer" data-testid={`uat-open-${c.id}`}>
                        <ExternalLink className="h-3.5 w-3.5 mr-1.5" />Open target
                      </Link>
                    </Button>
                  )}
                </div>

                <div className="flex flex-col lg:flex-row gap-2 lg:items-start">
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Status for ${c.id}`}>
                    {UAT_STATUSES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => updateCase(c.id, { status: st })}
                        className={cn(
                          "px-2.5 py-1 rounded-sm border text-[11px] font-semibold transition-colors",
                          result.status === st
                            ? STATUS_META[st].cls
                            : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
                        )}
                        data-testid={`uat-status-${c.id}-${st}`}
                      >
                        {STATUS_META[st].label}
                      </button>
                    ))}
                  </div>
                  <Textarea
                    value={result.notes || ""}
                    onChange={(e) => updateCase(c.id, { notes: e.target.value, status: result.status })}
                    placeholder="Actual result / evidence notes"
                    rows={2}
                    className="rounded-sm text-xs min-h-[64px] flex-1"
                    data-testid={`uat-notes-${c.id}`}
                  />
                </div>
              </article>
            );
          })}
        </div>
      </Panel>

      <Panel title="Sign-off checklist" subtitle="Release gate before production sign-off" testId="uat-signoff">
        <ul className="text-sm text-slate-700 space-y-1.5 list-disc pl-5">
          <li>All <b>P0</b> cases Pass ({counts.p0Open === 0 ? "done" : `${counts.p0Open} still open`})</li>
          <li>No open Blocked on filters or form submit</li>
          <li>Each of 6 forms: successful submit + edit + clear once</li>
          <li>Conviction &amp; 60-90: Overview charts and Unit Level Table Maharashtra Score verified</li>
          <li>Evidence pack attached (screenshots / export JSON)</li>
        </ul>
      </Panel>
    </div>
  );
}
