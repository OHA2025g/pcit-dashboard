import { useCallback, useEffect, useMemo, useState } from "react";
import { Scale, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useApi, useMe, errMsg } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  FORM_ID, SAMPLE_RANGES, NUM_FIELDS, previousYm, maxEntryYm, monthLabel, fmtPct, yearOf,
  monthsInYear, loadRecords, saveRecords, recordKey, validateConviction, rangesFromMeta,
  ymFromDate, defaultDateForMonth, dateLabel,
} from "@/lib/convictionForm";
import { buildSubmitTimestamps, clearDraft, loadDraft } from "@/lib/formDraft";
import { useFormDraft } from "@/hooks/useFormDraft";
import { FormTimestampCells, FormTimestampFooterCells, FormTimestampHeaders } from "@/components/forms/FormTimestampColumns";

const EMPTY_NUMS = Object.fromEntries(NUM_FIELDS.map((k) => [k, ""]));
const JMFC_FIELDS = ["jTrial", "jFined", "jUnfined", "jConv"];
const SESSIONS_FIELDS = ["sTrial", "sConv"];

const Field = ({ label, id, children, hint }) => (
  <div className="min-w-0">
    <label htmlFor={id} className="block text-[10px] uppercase tracking-[0.14em] font-semibold text-slate-500 mb-1.5">
      {label} <span className="text-rose-600">*</span>
    </label>
    {children}
    {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
  </div>
);

const NumInput = ({ id, value, onChange, disabled, error, testId }) => (
  <Input
    id={id}
    type="number"
    min={0}
    step={1}
    inputMode="numeric"
    placeholder="0"
    value={value}
    disabled={disabled}
    onChange={(e) => onChange(e.target.value)}
    data-testid={testId}
    className={cn(
      "font-num text-right",
      error && "border-rose-500 focus-visible:ring-rose-500/40",
      disabled && "bg-slate-50 opacity-100",
    )}
  />
);

const RateCard = ({ title, formula, pct, barClass }) => (
  <div className="mt-3 rounded-sm border border-slate-200 bg-slate-50 px-3 py-2.5">
    <div className="flex items-end justify-between gap-3">
      <div>
        <div className="text-[10px] uppercase tracking-[0.14em] font-semibold text-slate-500">{title}</div>
        <div className="text-[11px] text-slate-500 mt-0.5">{formula}</div>
      </div>
      <div className="font-num text-xl font-bold text-brand-navy leading-none">{fmtPct(pct)}</div>
    </div>
    <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
      <div
        className={cn("h-full rounded-full transition-all", barClass)}
        style={{ width: `${Math.min(pct ?? 0, 100)}%` }}
      />
    </div>
  </div>
);

function fieldProgress(flags) {
  if (!flags.length) return 0;
  const done = flags.filter(Boolean).length;
  return Math.round((100 * done) / flags.length);
}

function draftIsEmpty(d) {
  return (
    !d?.range
    && !d?.unit
    && !d?.month
    && !d?.entryDate
    && Object.values(d?.nums || {}).every((v) => !String(v ?? "").trim())
  );
}

export default function ConvictionFormPage() {
  const api = useApi();
  const { me } = useMe();
  const userId = me?.user_id;
  const isAdmin = me?.role === "admin";
  const [rangeMap, setRangeMap] = useState(SAMPLE_RANGES);
  const [metaLoading, setMetaLoading] = useState(true);
  const [usingSample, setUsingSample] = useState(true);

  const [range, setRange] = useState("");
  const [unit, setUnit] = useState("");
  const [month, setMonth] = useState("");
  const [entryDate, setEntryDate] = useState("");
  const [nums, setNums] = useState(EMPTY_NUMS);
  const [locked, setLocked] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [records, setRecords] = useState({});
  const [yearMode, setYearMode] = useState("FY");
  const [year, setYear] = useState(() => yearOf(previousYm(), "FY"));
  const [confirmOpen, setConfirmOpen] = useState(false);

  const maxMonth = maxEntryYm();

  useEffect(() => {
    if (!userId) return;
    setRecords(loadRecords(userId));
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    setMetaLoading(true);
    api("get", "/meta", { params: { domain: "conviction" } })
      .then((meta) => {
        if (cancelled) return;
        const mapped = rangesFromMeta(meta);
        if (mapped) {
          setRangeMap(mapped);
          setUsingSample(false);
        } else {
          setRangeMap(SAMPLE_RANGES);
          setUsingSample(true);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setRangeMap(SAMPLE_RANGES);
          setUsingSample(true);
          toast.error(errMsg(e) || "Could not load units; using sample list");
        }
      })
      .finally(() => { if (!cancelled) setMetaLoading(false); });
    return () => { cancelled = true; };
  }, [api]);

  const rangeOptions = useMemo(() => Object.keys(rangeMap).sort((a, b) => a.localeCompare(b)), [rangeMap]);
  const unitOptions = useMemo(() => (range ? (rangeMap[range] || []) : []), [range, rangeMap]);

  const validation = useMemo(
    () => validateConviction(nums, { range, unit, month }),
    [nums, range, unit, month],
  );

  const recKey = recordKey(unit, month);
  const existing = recKey ? records[recKey] : null;

  const statusLabel = useMemo(() => {
    if (existing && locked) {
      const at = existing.at ? new Date(existing.at).toLocaleDateString("en-IN") : "";
      return at ? `Submitted ${at}` : "Submitted";
    }
    if (existing && !locked) return "Editing submitted month";
    return "Draft";
  }, [existing, locked]);

  const progressPct = useMemo(
    () => fieldProgress([
      !!range,
      !!unit,
      !!month,
      ...JMFC_FIELDS.map((k) => validation.values[k] != null),
      ...SESSIONS_FIELDS.map((k) => validation.values[k] != null),
    ]),
    [range, unit, month, validation.values],
  );

  const noteText = useMemo(() => {
    if (locked) return "This month is submitted. Use Edit to change it.";
    if (validation.hasErr) return "Fix the red items before submitting.";
    if (validation.ok) return "All set. Review and Submit.";
    return "Fill all fields marked *. Progress is auto-saved until you submit.";
  }, [locked, validation.hasErr, validation.ok]);

  const yearOptions = useMemo(() => {
    const now = new Date();
    const last = now.getFullYear() - (yearMode === "FY" && now.getMonth() < 3 ? 1 : 0);
    const opts = [];
    for (let y = last; y >= 2024; y -= 1) opts.push(y);
    return opts;
  }, [yearMode]);

  const loadMonth = useCallback((nextUnit, nextMonth, recs = records) => {
    const k = recordKey(nextUnit, nextMonth);
    const r = k ? recs[k] : null;
    if (r) {
      const next = { ...EMPTY_NUMS };
      NUM_FIELDS.forEach((f) => { next[f] = String(r[f] ?? ""); });
      setNums(next);
      setLocked(true);
      setEditingKey(null);
    } else {
      setNums(EMPTY_NUMS);
      setLocked(false);
      setEditingKey(null);
    }
    setEntryDate(ymFromDate(r?.date) || (nextMonth ? defaultDateForMonth(nextMonth) : ""));
  }, [records]);

  const draftSnapshot = useMemo(
    () => ({ range, unit, month, entryDate, nums }),
    [range, unit, month, entryDate, nums],
  );

  const { clearUserDraft, draftTimes } = useFormDraft({
    formId: FORM_ID,
    userId,
    snapshot: draftSnapshot,
    enabled: !!userId && !locked,
    isEmpty: draftIsEmpty,
    onRestore: (d) => {
      const ym = d.month || "";
      const u = d.unit || "";
      const recs = loadRecords(userId);
      const k = recordKey(u, ym);
      setRecords(recs);
      if (k && recs[k]) {
        clearDraft(FORM_ID, userId, u, ym);
        setRange(d.range || "");
        setUnit(u);
        setMonth(ym);
        setEntryDate(ymFromDate(d.entryDate) || d.month || "");
        loadMonth(u, ym, recs);
        return;
      }
      setRange(d.range || "");
      setUnit(u);
      setMonth(ym);
      setEntryDate(ymFromDate(d.entryDate) || d.month || "");
      setNums({ ...EMPTY_NUMS, ...(d.nums || {}) });
      setLocked(false);
      setEditingKey(null);
    },
  });

  useEffect(() => {
    if (month) setYear(yearOf(month, yearMode));
  }, [month, yearMode]);

  const onRangeChange = (v) => {
    setRange(v);
    setUnit("");
    setMonth("");
    setEntryDate("");
    setNums(EMPTY_NUMS);
    setLocked(false);
    setEditingKey(null);
  };

  const onUnitChange = (v) => {
    setUnit(v);
    loadMonth(v, month);
  };

  const onDateChange = (v) => {
    let ymVal = ymFromDate(v);
    const max = maxEntryYm();
    if (ymVal && ymVal > max) ymVal = max;
    setEntryDate(ymVal);
    setMonth(ymVal);
    loadMonth(unit, ymVal);
  };

  const setNum = (id, value) => {
    setNums((prev) => ({ ...prev, [id]: value }));
  };

  const onClear = () => {
    if (locked) return;
    setNums(EMPTY_NUMS);
    clearUserDraft(unit, month);
  };

  const onEdit = () => {
    setEditingKey(recKey);
    setLocked(false);
  };

  const onSubmitClick = () => {
    if (!validation.ok) {
      toast.error(validation.hasErr ? "Please fix the highlighted values." : "Please fill all required fields.");
      return;
    }
    setConfirmOpen(true);
  };

  const onConfirmSubmit = () => {
    const { values, jp, sp } = validation;
    const k = recordKey(unit, month);
    const was = !!records[k];
    const draft = loadDraft(FORM_ID, userId);
    const stamps = buildSubmitTimestamps(
      records[k],
      draft?.autoSavedAt || draft?.savedAt || draftTimes[k],
    );
    const next = {
      ...records,
      [k]: {
        range,
        unit,
        month,
        date: entryDate,
        ...values,
        jp,
        sp,
        ...stamps,
      },
    };
    setRecords(next);
    saveRecords(next, userId);
    clearUserDraft(unit, month);
    setConfirmOpen(false);
    setEditingKey(null);
    setLocked(true);
    toast.success(was ? "Month updated." : "Month submitted.");
  };

  const onDeleteEntry = (m) => {
    if (!isAdmin) return;
    const k = recordKey(unit, m);
    if (!k || !records[k]) return;
    if (!window.confirm(`Delete the submitted entry for ${monthLabel(m)}? This cannot be undone.`)) return;
    const next = { ...records };
    delete next[k];
    setRecords(next);
    saveRecords(next, userId);
    if (month === m) loadMonth(unit, m, next);
    toast.success(`Deleted ${monthLabel(m)}.`);
  };

  const logMonths = useMemo(() => {
    if (!unit) return [];
    return monthsInYear(year, yearMode);
  }, [unit, year, yearMode]);

  const logStats = useMemo(() => {
    const cur = maxEntryYm();
    let due = 0;
    let done = 0;
    const S = { jTrial: 0, jFined: 0, jUnfined: 0, jConv: 0, sTrial: 0, sConv: 0 };
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m > cur;
      if (!notDue) due += 1;
      if (r) {
        done += 1;
        NUM_FIELDS.forEach((f) => { S[f] += Number(r[f]) || 0; });
      }
    });
    return { due, done, S };
  }, [logMonths, records, unit]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center" data-testid="conviction-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-4"
      data-testid="conviction-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <Scale className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <h1 className="font-display text-base sm:text-lg lg:text-xl font-bold tracking-tight leading-tight">
              Conviction
            </h1>
            <p className="text-slate-400 mt-1 max-w-2xl text-[10px] md:text-[11px] leading-snug">
              Fill once a month for your unit. Enter range, unit, month, JMFC and Sessions figures on this page, then submit.
            </p>
          </div>
        </div>
      </div>

      {locked && (
        <div
          className="surface-panel rounded-sm px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 justify-between border border-amber-200 bg-amber-50/60"
          data-testid="conviction-form-lock"
        >
          <p className="text-sm text-amber-950">
            This month is already submitted, so the numbers are locked. Click <b>Edit</b> to change them, or pick another month.
          </p>
          <Button type="button" size="sm" className="rounded-sm bg-brand-chrome hover:bg-brand-chrome/90 shrink-0" onClick={onEdit} data-testid="conviction-form-lock-edit">
            Edit
          </Button>
        </div>
      )}

      <div className="surface-panel rounded-sm overflow-hidden" data-testid="conviction-form-body">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={cn(
                "inline-flex items-center rounded-sm px-2 py-0.5 text-[11px] font-semibold border",
                existing && locked
                  ? "bg-emerald-50 text-emerald-800 border-emerald-100"
                  : "bg-slate-50 text-slate-600 border-slate-200",
              )}
              data-testid="conviction-form-status"
            >
              {statusLabel}
            </span>
            <span className="text-[11px] text-slate-500" data-testid="conviction-form-progress">
              {progressPct}% complete
            </span>
          </div>
          <p className="text-[11px] text-slate-500 sm:text-right" data-testid="conviction-form-note">
            {noteText}
          </p>
        </div>

        <div className="p-3 md:p-4 space-y-5">
          <section data-testid="conviction-form-section-scope">
            <h2 className="font-display text-sm font-semibold text-brand-navy mb-3">Range, unit and month</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Range" id="conv-range">
                <Select value={range || undefined} onValueChange={onRangeChange} disabled={locked}>
                  <SelectTrigger className="h-9 rounded-sm" data-testid="conviction-form-range">
                    <SelectValue placeholder="Select range" />
                  </SelectTrigger>
                  <SelectContent className="rounded-sm max-h-72">
                    {rangeOptions.map((r) => (
                      <SelectItem key={r} value={r}>{r}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Unit" id="conv-unit">
                <Select value={unit || undefined} onValueChange={onUnitChange} disabled={!range || locked}>
                  <SelectTrigger className="h-9 rounded-sm" data-testid="conviction-form-unit">
                    <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
                  </SelectTrigger>
                  <SelectContent className="rounded-sm max-h-72">
                    {unitOptions.map((u) => (
                      <SelectItem key={u} value={u}>{u}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Month" id="conv-date" hint="Until the 10th, only last month can be selected. From the 11th, the current month is open.">
                <Input
                  id="conv-date"
                  type="month"
                  max={maxEntryYm()}
                  value={ymFromDate(entryDate) || month}
                  disabled={locked}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="h-9 rounded-sm"
                  data-testid="conviction-form-month"
                />
              </Field>
            </div>
            {usingSample && (
              <p className="mt-3 text-[11px] text-slate-500">
                Range and unit lists are a sample until the official conviction dataset is linked.
              </p>
            )}
          </section>

          <section data-testid="conviction-form-section-jmfc">
            <h2 className="font-display text-sm font-semibold text-brand-navy">JMFC court</h2>
            <p className="text-[11px] text-slate-500 mt-0.5 mb-3">Judicial Magistrate First Class</p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Field label="Trial cases" id="jTrial">
                <NumInput id="jTrial" value={nums.jTrial} onChange={(v) => setNum("jTrial", v)} disabled={locked} error={validation.bad.has("jTrial")} testId="conviction-form-jTrial" />
              </Field>
              <Field label="Fined cases" id="jFined">
                <NumInput id="jFined" value={nums.jFined} onChange={(v) => setNum("jFined", v)} disabled={locked} error={validation.bad.has("jFined")} testId="conviction-form-jFined" />
              </Field>
              <Field label="UnFined cases" id="jUnfined">
                <NumInput id="jUnfined" value={nums.jUnfined} onChange={(v) => setNum("jUnfined", v)} disabled={locked} error={validation.bad.has("jUnfined")} testId="conviction-form-jUnfined" />
              </Field>
              <Field label="Convicted cases" id="jConv">
                <NumInput id="jConv" value={nums.jConv} onChange={(v) => setNum("jConv", v)} disabled={locked} error={validation.bad.has("jConv")} testId="conviction-form-jConv" />
              </Field>
            </div>
            <RateCard
              title="JMFC conviction %"
              formula="Convicted cases ÷ UnFined cases × 100"
              pct={validation.jp}
              barClass="bg-brand-navy"
            />
            <div className="mt-2 space-y-1" data-testid="conviction-form-jMsg">
              {validation.errors.jmfc.map((m) => (
                <div key={m} className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
              ))}
              {validation.warnings.jmfc.map((m) => (
                <div key={m} className="text-[12px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
              ))}
            </div>
          </section>

          <section data-testid="conviction-form-section-sessions">
            <h2 className="font-display text-sm font-semibold text-brand-navy mb-3">Sessions court</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Trial cases" id="sTrial">
                <NumInput id="sTrial" value={nums.sTrial} onChange={(v) => setNum("sTrial", v)} disabled={locked} error={validation.bad.has("sTrial")} testId="conviction-form-sTrial" />
              </Field>
              <Field label="Convicted cases" id="sConv">
                <NumInput id="sConv" value={nums.sConv} onChange={(v) => setNum("sConv", v)} disabled={locked} error={validation.bad.has("sConv")} testId="conviction-form-sConv" />
              </Field>
            </div>
            <RateCard
              title="Sessions conviction %"
              formula="Convicted cases ÷ Trial cases × 100"
              pct={validation.sp}
              barClass="bg-teal-700"
            />
            <div className="mt-2 space-y-1" data-testid="conviction-form-sMsg">
              {validation.errors.sessions.map((m) => (
                <div key={m} className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
              ))}
            </div>
          </section>
        </div>

        <div className="px-3 py-2.5 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2 bg-slate-50/60">
          <Button type="button" variant="ghost" className="rounded-sm h-9" disabled={locked} onClick={onClear} data-testid="conviction-form-clear">
            Clear
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-sm h-9"
            disabled={!(existing && locked) || editingKey === recKey}
            onClick={onEdit}
            data-testid="conviction-form-edit"
          >
            Edit
          </Button>
          <Button
            type="button"
            className="rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
            disabled={locked}
            onClick={onSubmitClick}
            data-testid="conviction-form-submit"
          >
            {existing ? "Resubmit" : "Submit"}
          </Button>
        </div>
      </div>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="conviction-form-section-log">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-brand-navy">Submitted months</h2>
            <p className="text-[11px] text-slate-500 mt-0.5" data-testid="conviction-form-log-sub">
              {unit ? `${unit}, ${range}` : "Select range and unit"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-8 items-center rounded-sm border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                className={cn(
                  "h-7 px-2.5 rounded-sm text-xs",
                  yearMode === "FY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600",
                )}
                onClick={() => setYearMode("FY")}
                data-testid="conviction-form-fy"
              >
                Financial year
              </button>
              <button
                type="button"
                className={cn(
                  "h-7 px-2.5 rounded-sm text-xs",
                  yearMode === "CY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600",
                )}
                onClick={() => setYearMode("CY")}
                data-testid="conviction-form-cy"
              >
                Calendar year
              </button>
            </div>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-8 w-[140px] rounded-sm text-xs" data-testid="conviction-form-year">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-sm">
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {yearMode === "FY" ? `FY ${y}-${String(y + 1).slice(2)}` : `CY ${y}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {unit && (
              <span className="text-[11px] text-slate-500" data-testid="conviction-form-count">
                {logStats.done} of {logStats.due} due month{logStats.due === 1 ? "" : "s"} submitted
              </span>
            )}
          </div>
        </div>

        {!unit ? (
          <div className="p-6 text-center text-sm text-slate-500">Select a range and unit above to see its months.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[1180px]">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase tracking-[0.08em] text-[10px]">
                  <th className="text-left font-semibold px-3 py-2">Month</th>
                  <th className="text-left font-semibold px-3 py-2">Status</th>
                  <FormTimestampHeaders />
                  <th className="text-right font-semibold px-3 py-2">JMFC trial</th>
                  <th className="text-right font-semibold px-3 py-2">Fined</th>
                  <th className="text-right font-semibold px-3 py-2">UnFined</th>
                  <th className="text-right font-semibold px-3 py-2">Convicted</th>
                  <th className="text-right font-semibold px-3 py-2">JMFC %</th>
                  <th className="text-right font-semibold px-3 py-2">Sessions trial</th>
                  <th className="text-right font-semibold px-3 py-2">Convicted</th>
                  <th className="text-right font-semibold px-3 py-2">Sessions %</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {logMonths.map((m) => {
                  const rowKey = `${unit}|${m}`;
                  const r = records[rowKey];
                  const notDue = m > maxMonth;
                  let status;
                  if (r) status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-emerald-50 text-emerald-800 border border-emerald-100 font-medium">Submitted</span>;
                  else if (notDue) status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-slate-50 text-slate-500 border border-slate-100">Not due</span>;
                  else status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-amber-50 text-amber-900 border border-amber-100 font-medium">Pending</span>;
                  return (
                    <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{monthLabel(m)}</td>
                      <td className="px-3 py-2">{status}</td>
                      <FormTimestampCells record={r} draftAutoSavedAt={draftTimes[rowKey]} />
                      {r ? (
                        <>
                          <td className="px-3 py-2 text-right font-num">{r.jTrial}</td>
                          <td className="px-3 py-2 text-right font-num">{r.jFined}</td>
                          <td className="px-3 py-2 text-right font-num">{r.jUnfined}</td>
                          <td className="px-3 py-2 text-right font-num">{r.jConv}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(r.jp)}</td>
                          <td className="px-3 py-2 text-right font-num">{r.sTrial}</td>
                          <td className="px-3 py-2 text-right font-num">{r.sConv}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(r.sp)}</td>
                        </>
                      ) : (
                        <td colSpan={8} className="px-3 py-2 text-center text-slate-400">—</td>
                      )}
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(r || !notDue) && (
                            <Button
                              type="button"
                              variant={r ? "outline" : "default"}
                              size="sm"
                              className={cn("h-7 rounded-sm text-xs", !r && "bg-brand-chrome hover:bg-brand-chrome/90")}
                              onClick={() => { setMonth(m); setEntryDate(ymFromDate(records[`${unit}|${m}`]?.date) || defaultDateForMonth(m)); loadMonth(unit, m); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                            >
                              {r ? "Open" : "Fill"}
                            </Button>
                          )}
                          {r && isAdmin && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 rounded-sm text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
                              onClick={() => onDeleteEntry(m)}
                              aria-label={`Delete ${monthLabel(m)}`}
                            >
                              <Trash2 className="h-3.5 w-3.5 mr-1" />
                              Delete
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {logStats.done > 0 && (
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td className="px-3 py-2">Year to date</td>
                    <td className="px-3 py-2">{logStats.done} month{logStats.done > 1 ? "s" : ""}</td>
                    <FormTimestampFooterCells />
                    <td className="px-3 py-2 text-right font-num">{logStats.S.jTrial}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.jFined}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.jUnfined}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.jConv}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(logStats.S.jUnfined ? (100 * logStats.S.jConv) / logStats.S.jUnfined : null)}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.sTrial}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.sConv}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(logStats.S.sTrial ? (100 * logStats.S.sConv) / logStats.S.sTrial : null)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </section>

      <p className="text-[11px] text-slate-500">
        Submissions are kept in this browser for now. In DISHA they will be saved to the central database.
      </p>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="rounded-sm sm:max-w-md" data-testid="conviction-form-confirm">
          <DialogHeader>
            <DialogTitle>Confirm submission</DialogTitle>
            <DialogDescription>
              {range} · {unit} · {dateLabel(entryDate || month)}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {[
              ["JMFC trial cases", validation.values.jTrial],
              ["JMFC fined cases", validation.values.jFined],
              ["JMFC unfined cases", validation.values.jUnfined],
              ["JMFC convicted cases", validation.values.jConv],
              ["JMFC conviction %", fmtPct(validation.jp)],
              ["Sessions trial cases", validation.values.sTrial],
              ["Sessions convicted cases", validation.values.sConv],
              ["Sessions conviction %", fmtPct(validation.sp)],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-num font-semibold text-slate-900 text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-sm" onClick={() => setConfirmOpen(false)}>
              Go back
            </Button>
            <Button type="button" className="rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit} data-testid="conviction-form-confirm-yes">
              Confirm &amp; submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
