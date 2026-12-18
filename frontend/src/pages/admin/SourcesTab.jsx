import { useCallback, useEffect, useState } from "react";
import { Plug, Trash2, Play, RefreshCw, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/Primitives";
import { useApi, errMsg } from "@/lib/api";
import { fmtDate } from "@/lib/format";

const EMPTY = {
  name: "",
  url: "",
  domain: "conviction",
  auth_mode: "none",
  auth_header: "",
  auth_value: "",
  oauth_token_url: "",
  oauth_client_id: "",
  oauth_client_secret: "",
  oauth_scope: "",
  schedule: "daily",
};

const SAMPLE_GENERIC = `{
  "periods": ["Jul-Dec 2025", "Jan-Jun 2026"],
  "records": [
    { "unit": "Akola", "range": "Amravati Range", "type": "JMFC",
      "period": "Jan-Jun 2026", "denominator": 2860, "numerator": 1977, "beyond": 0 }
  ]
}`;

const SAMPLE_112 = `{
  "periods": ["May 2025", "Jun 2025"],
  "records": [
    { "unit": "Akola", "type": "All", "period": "Jun 2025",
      "denominator": 1250, "numerator": 980, "beyond": 0,
      "responded": 1200, "total_sec": 842, "pct_100m": 81.67 }
  ]
}`;

const SAMPLE_HSP = `{
  "periods": ["May 2025", "Jun 2025"],
  "records": [
    { "unit": "Akola", "type": "All", "period": "Jun 2025",
      "accidents": 42, "killed": 11, "injured": 28 }
  ]
}`;

function sampleForDomain(domain) {
  if (domain === "emergency112") return SAMPLE_112;
  if (domain === "hsp") return SAMPLE_HSP;
  return SAMPLE_GENERIC;
}

function authModeLabel(mode) {
  if (mode === "client_credentials") return "OAuth Client Credentials";
  if (mode === "static") return "Static header";
  return "None";
}

export default function SourcesTab() {
  const api = useApi();
  const [list, setList] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(null);
  const [ingestBySource, setIngestBySource] = useState({});
  const load = useCallback(() => api("get", "/sources").then(setList), [api]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const ids = list.filter((s) => s.domain === "emergency112" || s.domain === "hsp").map((s) => s.id);
    if (!ids.length) {
      setIngestBySource({});
      return;
    }
    let cancelled = false;
    (async () => {
      const next = {};
      await Promise.all(ids.map(async (id) => {
        try {
          const r = await api("get", `/sources/${id}/last-ingest`);
          if (r?.ingest) next[id] = r.ingest;
        } catch {
          /* ignore — source may never have synced */
        }
      }));
      if (!cancelled) setIngestBySource(next);
    })();
    return () => { cancelled = true; };
  }, [api, list]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const create = async () => {
    try {
      await api("post", "/sources", { data: form });
      toast.success("Source saved");
      setForm(EMPTY);
      load();
    } catch (e) {
      toast.error("Not saved", { description: errMsg(e) });
    }
  };
  const run = async (s, action) => {
    setBusy(`${s.id}-${action}`);
    try {
      const r = await api("post", `/sources/${s.id}/${action}`);
      const etlBit = r.sandbox
        ? (action === "sync" && r.dataset_id
          ? " · ETL promoted to live"
          : r.unchanged
            ? " · ETL · no changes"
            : " · ETL validated")
        : "";
      toast.success(`${action === "sync" ? "Synced" : "Connection OK"}`, {
        description: `${r.records} records · ${r.units} units${etlBit}`,
      });
    } catch (e) {
      toast.error(`${action} failed`, { description: errMsg(e) });
    }
    setBusy(null);
    load();
  };
  const remove = async (s) => { await api("delete", `/sources/${s.id}`); load(); };
  const setSchedule = async (s, schedule) => {
    await api("patch", `/sources/${s.id}`, { data: { schedule } });
    toast.success(schedule === "daily" ? "Daily auto-sync on" : "Switched to manual sync");
    load();
  };

  const canSave = Boolean(form.name && form.url)
    && (form.auth_mode !== "static" || (form.auth_header && form.auth_value))
    && (form.auth_mode !== "client_credentials"
      || (form.oauth_token_url && form.oauth_client_id && form.oauth_client_secret));

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,380px)_1fr] gap-5">
      <Panel
        title="Connect An Authorised Source API"
        subtitle="Read-only JSON endpoint. 112 / HSP: Sync → sandbox ETL → auto-promote when valid. Other domains: Sync creates a live dataset version immediately."
      >
        <div className="space-y-3">
          <Input placeholder="Source name (e.g. CCTNS aggregate feed)" value={form.name} onChange={set("name")} className="rounded-sm" data-testid="source-name-input" />
          <Input placeholder="https://source.example.gov/api/conviction" value={form.url} onChange={set("url")} className="rounded-sm" data-testid="source-url-input" />
          <select value={form.domain} onChange={set("domain")} className="w-full h-9 border rounded-sm px-2 text-sm bg-white" data-testid="source-domain-select">
            <option value="conviction">Conviction</option>
            <option value="timeliness">Charge Sheet Timeliness</option>
            <option value="emergency112">112 Performance</option>
            <option value="hsp">HSP Performance</option>
            <option value="cybercrime">Cyber Crime</option>
            <option value="training">Training Performance</option>
            <option value="antf">ANTF Meetings</option>
          </select>
          <select value={form.schedule} onChange={set("schedule")} className="w-full h-9 border rounded-sm px-2 text-sm bg-white" data-testid="source-schedule-select">
            <option value="daily">Sync automatically every day (6:00 IST)</option>
            <option value="manual">Manual sync only</option>
          </select>

          <div>
            <div className="text-[11px] font-semibold text-slate-500 mb-1">Authentication</div>
            <select
              value={form.auth_mode}
              onChange={set("auth_mode")}
              className="w-full h-9 border rounded-sm px-2 text-sm bg-white"
              data-testid="source-auth-mode-select"
            >
              <option value="none">None</option>
              <option value="static">Static header (API key / long-lived Bearer)</option>
              <option value="client_credentials">OAuth 2.0 Client Credentials (fresh token each sync)</option>
            </select>
          </div>

          {form.auth_mode === "static" ? (
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Auth header (e.g. Authorization)" value={form.auth_header} onChange={set("auth_header")} className="rounded-sm" data-testid="source-auth-header-input" />
              <Input type="password" placeholder="Header value" value={form.auth_value} onChange={set("auth_value")} className="rounded-sm" data-testid="source-auth-value-input" />
            </div>
          ) : null}

          {form.auth_mode === "client_credentials" ? (
            <div className="space-y-2 rounded-sm border border-slate-200 bg-slate-50/80 p-3">
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Before each Test / Sync / daily cron run, PCIT requests a new access token from the token URL, then calls the data URL with <span className="font-num">Authorization: Bearer …</span>. No user login or redirect URLs.
              </p>
              <Input
                placeholder="Token URL (https://…/oauth/token)"
                value={form.oauth_token_url}
                onChange={set("oauth_token_url")}
                className="rounded-sm"
                data-testid="source-oauth-token-url-input"
              />
              <Input
                placeholder="Client ID"
                value={form.oauth_client_id}
                onChange={set("oauth_client_id")}
                className="rounded-sm"
                data-testid="source-oauth-client-id-input"
              />
              <Input
                type="password"
                placeholder="Client secret"
                value={form.oauth_client_secret}
                onChange={set("oauth_client_secret")}
                className="rounded-sm"
                data-testid="source-oauth-client-secret-input"
              />
              <Input
                placeholder="Scope (optional)"
                value={form.oauth_scope}
                onChange={set("oauth_scope")}
                className="rounded-sm"
                data-testid="source-oauth-scope-input"
              />
            </div>
          ) : null}

          <Button
            className="rounded-sm bg-brand-navy hover:bg-brand-navy/90 w-full"
            onClick={create}
            disabled={!canSave}
            data-testid="source-save-btn"
          >
            <Plug className="h-4 w-4 mr-1.5" />
            Save source
          </Button>
        </div>
        <div className="mt-5 text-[11px] tracking-[0.02em] font-bold text-slate-500 mb-1.5">Expected response format</div>
        <pre className="text-[11px] bg-brand-chrome text-teal-200 p-3 rounded-sm overflow-x-auto font-num">{sampleForDomain(form.domain)}</pre>
        <p className="text-[11px] text-slate-500 mt-2">
          {form.domain === "hsp"
            ? "HSP: accidents / killed / injured (or denominator / numerator / beyond). Sandbox ETL auto-promotes when ≥2 periods and all counts are valid."
            : form.domain === "emergency112"
              ? "112: denominator / numerator plus total_sec (required for auto-promote). Prefer responded / pct_100m / time splits."
              : "denominator = trial / registered cases · numerator = convicted / within-time · beyond = beyond-time (timeliness only)."}
        </p>
      </Panel>
      <Panel title="Configured Sources" subtitle={`${list.length} source(s)`}>
        {list.length === 0 && <div className="text-sm text-slate-500 py-8 text-center" data-testid="sources-empty">No API sources yet. Data currently comes from uploaded workbooks.</div>}
        <div className="space-y-3">
          {list.map((s) => (
            <div key={s.id} className="border border-slate-200 rounded-sm p-4 flex flex-wrap items-center gap-4" data-testid={`source-row-${s.id}`}>
              <div className="flex-1 min-w-[220px]">
                <div className="font-semibold">
                  {s.name}{" "}
                  <span className="text-xs font-normal text-slate-500 capitalize">· {s.domain}</span>
                </div>
                <div className="text-xs text-slate-500 font-num truncate">{s.url}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Auth: {authModeLabel(s.auth_mode)}
                  {s.auth_mode === "client_credentials" && s.has_oauth_secret ? " · secret saved" : ""}
                  {s.auth_mode === "static" && s.has_secret ? " · secret saved" : ""}
                </div>
                <div className="text-xs mt-1">
                  {s.last_status}{" "}
                  {s.last_run && <span className="text-slate-400">· {fmtDate(s.last_run)}</span>}
                </div>
                {(s.domain === "emergency112" || s.domain === "hsp") && ingestBySource[s.id] ? (
                  <div className="text-[11px] text-slate-500 mt-0.5" data-testid={`source-ingest-${s.id}`}>
                    Sandbox: {ingestBySource[s.id].status}
                    {ingestBySource[s.id].live_dataset_id ? " · promoted" : ""}
                    {ingestBySource[s.id].report?.error_count
                      ? ` · ${ingestBySource[s.id].report.error_count} hard error(s)`
                      : ""}
                    {ingestBySource[s.id].error ? ` · ${ingestBySource[s.id].error}` : ""}
                  </div>
                ) : null}
              </div>
              <select value={s.schedule || "manual"} onChange={(e) => setSchedule(s, e.target.value)} className="h-8 border rounded-sm px-2 text-xs bg-white" data-testid={`source-row-schedule-${s.id}`}>
                <option value="daily">Daily auto-sync</option>
                <option value="manual">Manual only</option>
              </select>
              <Button size="sm" variant="outline" className="rounded-sm" onClick={() => run(s, "test")} disabled={!!busy} data-testid={`source-test-${s.id}`}>
                {busy === `${s.id}-test` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                <span className="ml-1">Test</span>
              </Button>
              <Button size="sm" className="rounded-sm bg-slate-900" onClick={() => run(s, "sync")} disabled={!!busy} data-testid={`source-sync-${s.id}`}>
                {busy === `${s.id}-sync` ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                <span className="ml-1">Sync now</span>
              </Button>
              <button onClick={() => remove(s)} className="text-slate-400 hover:text-rose-600" data-testid={`source-delete-${s.id}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
