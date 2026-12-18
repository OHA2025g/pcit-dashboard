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
  FORM_ID, SAMPLE_RANGES, NUM_FIELDS, JMFC_EXCLUSIONS, previousYm, currentYm, monthLabel, fmtPct, pct, yearOf,
  monthsInYear, loadRecords, saveRecords, recordKey, validateConviction, rangesFromMeta,
  ymFromDate, dateLabel,
} from "@/lib/convictionForm";
import { buildSubmitTimestamps, clearDraft, loadDraft } from "@/lib/formDraft";
import { deleteFormSubmission, syncFormSubmission } from "@/lib/formCompliance";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useAssignedFormScope } from "@/hooks/useAssignedFormScope";
import { FormTimestampCells, FormTimestampFooterCells, FormTimestampHeaders } from "@/components/forms/FormTimestampColumns";

const EMPTY_NUMS = Object.fromEntries(NUM_FIELDS.map((k) => [k, ""]));

const Field = ({ label, id, children, hint, required = true, stretchLabel = false }) => (
  <div className={cn("min-w-0", stretchLabel && "h-full flex flex-col")}>
    <label
      htmlFor={id}
      className={cn(
        "block text-[13px] font-semibold text-slate-600 mb-1.5",
        stretchLabel && "flex-1",
      )}
    >
      {label}{required && <span className="text-rose-600"> *</span>}
    </label>
    {children}
    {hint && <p className="mt-1 text-[13px] text-slate-500">{hint}</p>}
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
      "text-lg md:text-base font-num text-right h-9 rounded-sm",
      error && "border-rose-500 focus-visible:ring-rose-500/40",
      disabled && "bg-slate-50 opacity-100 border-dashed",
    )}
  />
);

const RateCard = ({ title, formula, pctVal, barClass, testId }) => (
  <div className="mt-4 rounded-sm border border-slate-200 bg-slate-50 px-3 py-2.5" data-testid={testId}>
    <div className="flex items-end justify-between gap-3">
      <div>
        <div className="text-[13px] font-semibold text-slate-600">{title}</div>
        <div className="text-[13px] text-slate-500 mt-0.5">{formula}</div>
      </div>
      <div className="font-num text-[22px] font-bold text-brand-navy leading-none">{fmtPct(pctVal)}</div>
    </div>
    <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
      <div
        className={cn("h-full rounded-full transition-all", barClass)}
        style={{ width: `${Math.min(pctVal ?? 0, 100)}%` }}
      />
    </div>
  </div>
);

const CalcBox = ({ title, formula, value, testId }) => (
  <div className="rounded-sm border border-slate-200 bg-slate-50 px-3 py-2.5" data-testid={testId}>
    <div className="font-num text-[28px] font-bold text-brand-navy leading-none">
      {value == null ? "—" : value}
    </div>
    <div className="text-[13px] font-semibold text-slate-600 mt-1.5">{title}</div>
    <div className="text-[13px] text-slate-500 mt-0.5">{formula}</div>
  </div>
);

const SubHead = ({ children }) => (
  <h3 className="text-[14px] font-semibold text-brand-navy mt-4 mb-2 first:mt-0">{children}</h3>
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
  // Start blank so the form loads in reset mode until the user picks scope.
  const [month, setMonth] = useState("");
  const [entryDate, setEntryDate] = useState("");
  const [nums, setNums] = useState(EMPTY_NUMS);
  const [locked, setLocked] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [records, setRecords] = useState({});
  const [yearMode, setYearMode] = useState("FY");
  const [year, setYear] = useState(() => yearOf(previousYm(), "FY"));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selectionKey, setSelectionKey] = useState(0);
  const { scopeLocked } = useAssignedFormScope(me, { setRange, setUnit });

  const maxMonth = currentYm();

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
      ...NUM_FIELDS.map((k) => validation.values[k] != null),
    ]),
    [range, unit, month, validation.values],
  );

  const noteText = useMemo(() => {
    if (locked) return "This month is submitted. Use Edit to change it.";
    if (validation.hasErr) return "Fix the red items before submitting.";
    if (validation.ok) return "All set. Review and Submit.";
    return "Fill all fields marked * to submit.";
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
    setEntryDate(ymFromDate(r?.date) || (nextMonth && nextMonth <= currentYm() ? nextMonth : ""));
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
    restoreOnLoad: false,
    isEmpty: draftIsEmpty,
    onRestore: (d) => {
      const ymVal = d.month || "";
      const u = d.unit || "";
      const recs = loadRecords(userId);
      const k = recordKey(u, ymVal);
      setRecords(recs);
      if (k && recs[k]) {
        clearDraft(FORM_ID, userId, u, ymVal);
        setRange(d.range || "");
        setUnit(u);
        setMonth(ymVal);
        setEntryDate(ymFromDate(d.entryDate) || d.month || "");
        loadMonth(u, ymVal, recs);
        return;
      }
      setRange(d.range || "");
      setUnit(u);
      setMonth(ymVal);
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
    if (scopeLocked) return;
    setRange(v);
    setUnit("");
    setNums(EMPTY_NUMS);
    setLocked(false);
    setEditingKey(null);
  };

  const onUnitChange = (v) => {
    if (scopeLocked) return;
    setUnit(v);
    loadMonth(v, month);
  };

  const onDateChange = (v) => {
    let ymVal = ymFromDate(v);
    const max = currentYm();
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
    clearUserDraft("", "");
    if (!scopeLocked) {
      setRange("");
      setUnit("");
    }
    setMonth("");
    setEntryDate("");
    setNums(EMPTY_NUMS);
    setLocked(false);
    setEditingKey(null);
    setConfirmOpen(false);
    setSelectionKey((k) => k + 1);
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

  const onConfirmSubmit = async () => {
    const { values, jp, sp, jFin, jFinConv } = validation;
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
        jFin,
        jFinConv,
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
    const synced = await syncFormSubmission(api, { formId: FORM_ID, unit, range, month });
    if (!synced) toast.error("Saved locally, but server sync failed.");
  };

  const onDeleteEntry = async (m) => {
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
    await deleteFormSubmission(api, { formId: FORM_ID, unit, month: m });
  };

  const openMonth = (m) => {
    setMonth(m);
    setEntryDate(m);
    loadMonth(unit, m);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const logMonths = useMemo(() => {
    if (!unit) return [];
    return monthsInYear(year, yearMode);
  }, [unit, year, yearMode]);

  const logStats = useMemo(() => {
    const cur = currentYm();
    let due = 0;
    let done = 0;
    const S = { jTot: 0, jTotConv: 0, jUf: 0, jUfConv: 0, sTrial: 0, sConv: 0 };
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m >= cur;
      if (!notDue) due += 1;
      if (r) {
        done += 1;
        NUM_FIELDS.forEach((f) => { S[f] += Number(r[f]) || 0; });
      }
    });
    return {
      due,
      done,
      S,
      jFin: S.jTot - S.jUf,
      jFinConv: S.jTotConv - S.jUfConv,
      jp: pct(S.jUfConv, S.jUf),
      sp: pct(S.sConv, S.sTrial),
    };
  }, [logMonths, records, unit]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-lg text-slate-500 mt-16 justify-center" data-testid="conviction-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-24"
      data-testid="conviction-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <Scale className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <div className="text-[13px] uppercase tracking-[0.16em] font-semibold text-teal-300/90">
              DISHA · Unit monthly data entry
            </div>
            <h1 className="font-display text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-tight mt-1">
              Conviction
            </h1>
            <p className="text-slate-400 mt-1 max-w-2xl text-[13px] md:text-sm leading-snug">
              Fill once a month for your unit. Grey boxes calculate on their own. Check the figures, then Submit. You can Edit a submitted month later.
            </p>
          </div>
        </div>
      </div>

      {locked && (
        <div
          className="rounded-sm px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 justify-between border border-sky-300 bg-sky-50"
          data-testid="conviction-form-lock"
        >
          <p className="text-base text-slate-800">
            This month is already submitted, so the numbers are locked. Click <b>Edit</b> to change them, or pick another month.
          </p>
          <Button type="button" size="sm" className="text-sm rounded-sm bg-brand-chrome hover:bg-brand-chrome/90 shrink-0" onClick={onEdit} data-testid="conviction-form-lock-edit">
            Edit
          </Button>
        </div>
      )}

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="conviction-form-section-scope">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-brand-navy">1. Range, Unit and Month</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-semibold border",
                existing && locked
                  ? "bg-emerald-50 text-emerald-800 border-emerald-100"
                  : "bg-slate-50 text-slate-600 border-slate-200",
              )}
              data-testid="conviction-form-status"
            >
              {statusLabel}
            </span>
            <span className="text-[13px] text-slate-500" data-testid="conviction-form-progress">
              {progressPct}% complete
            </span>
          </div>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <Field label="Range" id="conv-range">
              <Select key={`range-${selectionKey}`} value={range || undefined} onValueChange={onRangeChange} disabled={scopeLocked}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="conviction-form-range">
                  <SelectValue placeholder="Select range" />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {rangeOptions.map((r) => (
                    <SelectItem className="text-base" key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Unit" id="conv-unit">
              <Select key={`unit-${selectionKey}-${range || "none"}`} value={unit || undefined} onValueChange={onUnitChange} disabled={scopeLocked || !range}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="conviction-form-unit">
                  <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {unitOptions.map((u) => (
                    <SelectItem className="text-base" key={u} value={u}>{u}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Month / Year" id="conv-date" hint="Data for the completed month.">
              <Input
                id="conv-date"
                type="month"
                max={currentYm()}
                value={ymFromDate(entryDate) || month}
                onChange={(e) => onDateChange(e.target.value)}
                className="text-lg md:text-base h-9 rounded-sm"
                data-testid="conviction-form-month"
              />
            </Field>
          </div>
          {scopeLocked && (
            <p className="mt-3 text-[13px] text-slate-600 bg-sky-50 border border-sky-200 rounded-sm px-3 py-2" data-testid="conviction-form-scope-locked">
              Range and unit are fixed for your account. Enter the month and figures below, then Submit.
            </p>
          )}
          {usingSample && !scopeLocked && (
            <p className="mt-3 text-[13px] text-slate-500">
              Range and unit lists are a sample until the official list is added.
            </p>
          )}
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="conviction-form-section-jmfc">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-brand-navy">2. JMFC Court</h2>
          <span className="text-[13px] text-slate-500">Judicial Magistrate First Class</span>
        </div>
        <div className="p-3 md:p-4">
          <SubHead>Total Cases</SubHead>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            <Field stretchLabel label="No. of all cases in which trial completed and judgement delivered" id="jTot">
              <NumInput id="jTot" value={nums.jTot} onChange={(v) => setNum("jTot", v)} disabled={locked} error={validation.bad.has("jTot")} testId="conviction-form-jTot" />
            </Field>
            <Field stretchLabel label="No. of convicted cases" id="jTotConv">
              <NumInput id="jTotConv" value={nums.jTotConv} onChange={(v) => setNum("jTotConv", v)} disabled={locked} error={validation.bad.has("jTotConv")} testId="conviction-form-jTotConv" />
            </Field>
          </div>

          <SubHead>Unfined Cases – Excluding Below Sections</SubHead>
          <div className="mb-3 rounded-sm border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[14px] text-amber-950" data-testid="conviction-form-exclusions">
            <p className="font-semibold">Exclude these sections:</p>
            <ul className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 list-disc pl-4">
              {JMFC_EXCLUSIONS.map((section) => (
                <li key={section}>{section}</li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            <Field stretchLabel label="No. of cases in which trial completed and judgement delivered, excluding above sections" id="jUf">
              <NumInput id="jUf" value={nums.jUf} onChange={(v) => setNum("jUf", v)} disabled={locked} error={validation.bad.has("jUf")} testId="conviction-form-jUf" />
            </Field>
            <Field stretchLabel label="No. of convicted cases, excluding above sections" id="jUfConv">
              <NumInput id="jUfConv" value={nums.jUfConv} onChange={(v) => setNum("jUfConv", v)} disabled={locked} error={validation.bad.has("jUfConv")} testId="conviction-form-jUfConv" />
            </Field>
          </div>

          <SubHead>Fined Cases (Total − Unfined)</SubHead>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CalcBox
              title="Fined trial cases"
              formula="Total cases − Cases excluding above sections"
              value={validation.jFin}
              testId="conviction-form-jFin"
            />
            <CalcBox
              title="Fined convicted cases"
              formula="Total convicted − Convicted excluding above sections"
              value={validation.jFinConv}
              testId="conviction-form-jFinConv"
            />
          </div>

          <RateCard
            title="JMFC conviction %"
            formula="No. of convicted cases, excluding above sections ÷ No. of cases in which trial completed and judgement delivered, excluding above sections × 100"
            pctVal={validation.jp}
            barClass="bg-brand-navy"
            testId="conviction-form-jPct"
          />
          <div className="mt-2 space-y-1" data-testid="conviction-form-jMsg">
            {validation.errors.jmfc.map((m) => (
              <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.warnings.jmfc.map((m) => (
              <div key={m} className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="conviction-form-section-sessions">
        <div className="px-3 py-2.5 border-b border-slate-100">
          <h2 className="font-display text-base font-semibold text-brand-navy">3. Sessions Court</h2>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            <Field stretchLabel label="No. of all cases in which trial completed and judgement delivered" id="sTrial">
              <NumInput id="sTrial" value={nums.sTrial} onChange={(v) => setNum("sTrial", v)} disabled={locked} error={validation.bad.has("sTrial")} testId="conviction-form-sTrial" />
            </Field>
            <Field stretchLabel label="No. of convicted cases" id="sConv">
              <NumInput id="sConv" value={nums.sConv} onChange={(v) => setNum("sConv", v)} disabled={locked} error={validation.bad.has("sConv")} testId="conviction-form-sConv" />
            </Field>
          </div>
          <RateCard
            title="Sessions conviction %"
            formula="No. of convicted cases ÷ No. of cases in which trial completed and judgement delivered × 100"
            pctVal={validation.sp}
            barClass="bg-teal-700"
            testId="conviction-form-sPct"
          />
          <div className="mt-2 space-y-1" data-testid="conviction-form-sMsg">
            {validation.errors.sessions.map((m) => (
              <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="conviction-form-section-log">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-brand-navy">Submitted Months</h2>
            <p className="text-[13px] text-slate-500 mt-0.5" data-testid="conviction-form-log-sub">
              {unit ? `${unit}, ${range}` : "Select range and unit"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-8 items-center rounded-sm border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                className={cn(
                  "h-7 px-2.5 rounded-sm text-sm",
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
                  "h-7 px-2.5 rounded-sm text-sm",
                  yearMode === "CY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600",
                )}
                onClick={() => setYearMode("CY")}
                data-testid="conviction-form-cy"
              >
                Calendar year
              </button>
            </div>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-8 w-[140px] rounded-sm text-sm" data-testid="conviction-form-year">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-sm">
                {yearOptions.map((y) => (
                  <SelectItem className="text-base" key={y} value={String(y)}>
                    {yearMode === "FY" ? `FY ${y}-${String(y + 1).slice(2)}` : `CY ${y}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {unit && (
              <span className="text-[13px] text-slate-500" data-testid="conviction-form-count">
                {logStats.done} of {logStats.due} due month{logStats.due === 1 ? "" : "s"} submitted
              </span>
            )}
          </div>
        </div>

        {!unit ? (
          <div className="p-6 text-center text-base text-slate-500">Select a range and unit above to see its months.</div>
        ) : (
          <>
            <p className="sm:hidden text-[13px] text-slate-500 mb-2">Swipe horizontally to see all columns.</p>
            <div className="table-scroll">
            <table className="w-full text-sm min-w-[1180px]">
              <thead>
                <tr className="bg-slate-50 text-slate-600 tracking-[0.02em] text-[13px]">
                  <th rowSpan={2} className="text-left font-semibold px-3 py-2 align-bottom">Month</th>
                  <th rowSpan={2} className="text-left font-semibold px-3 py-2 align-bottom">Status</th>
                  <FormTimestampHeaders rowSpan={2} />
                  <th colSpan={7} className="text-center font-semibold px-3 py-1.5 border-b border-slate-200 text-brand-navy">JMFC</th>
                  <th colSpan={3} className="text-center font-semibold px-3 py-1.5 border-b border-slate-200 text-brand-navy">Sessions</th>
                  <th rowSpan={2} className="px-3 py-2" />
                </tr>
                <tr className="bg-slate-50 text-slate-600 tracking-[0.02em] text-[13px]">
                  <th className="text-right font-semibold px-2 py-2">Total tried</th>
                  <th className="text-right font-semibold px-2 py-2">Total convicted</th>
                  <th className="text-right font-semibold px-2 py-2">Trial excl. sections (Unfined)</th>
                  <th className="text-right font-semibold px-2 py-2">Convicted excl. sections (Unfined)</th>
                  <th className="text-right font-semibold px-2 py-2">Fined trial</th>
                  <th className="text-right font-semibold px-2 py-2">Fined convicted</th>
                  <th className="text-right font-semibold px-2 py-2">JMFC %</th>
                  <th className="text-right font-semibold px-2 py-2">Tried</th>
                  <th className="text-right font-semibold px-2 py-2">Convicted</th>
                  <th className="text-right font-semibold px-2 py-2">Sessions %</th>
                </tr>
              </thead>
              <tbody>
                {logMonths.map((m) => {
                  const rowKey = `${unit}|${m}`;
                  const r = records[rowKey];
                  const notDue = m >= maxMonth;
                  let status;
                  if (r) status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-emerald-50 text-emerald-800 border border-emerald-100 font-medium">Submitted</span>;
                  else if (notDue) status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-slate-50 text-slate-500 border border-slate-100">Not due</span>;
                  else status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-amber-50 text-amber-900 border border-amber-100 font-medium">Pending</span>;
                  const finedTrial = r ? (Number(r.jTot) || 0) - (Number(r.jUf) || 0) : null;
                  const finedConv = r ? (Number(r.jTotConv) || 0) - (Number(r.jUfConv) || 0) : null;
                  return (
                    <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap sticky left-0 bg-inherit">{monthLabel(m)}</td>
                      <td className="px-3 py-2">{status}</td>
                      <FormTimestampCells record={r} draftAutoSavedAt={draftTimes[rowKey]} />
                      {r ? (
                        <>
                          <td className="px-2 py-2 text-right font-num">{r.jTot}</td>
                          <td className="px-2 py-2 text-right font-num">{r.jTotConv}</td>
                          <td className="px-2 py-2 text-right font-num">{r.jUf}</td>
                          <td className="px-2 py-2 text-right font-num">{r.jUfConv}</td>
                          <td className="px-2 py-2 text-right font-num">{finedTrial}</td>
                          <td className="px-2 py-2 text-right font-num">{finedConv}</td>
                          <td className="px-2 py-2 text-right font-num">{fmtPct(pct(r.jUfConv, r.jUf))}</td>
                          <td className="px-2 py-2 text-right font-num">{r.sTrial}</td>
                          <td className="px-2 py-2 text-right font-num">{r.sConv}</td>
                          <td className="px-2 py-2 text-right font-num">{fmtPct(pct(r.sConv, r.sTrial))}</td>
                        </>
                      ) : (
                        <td colSpan={10} className="px-3 py-2 text-center text-slate-400">—</td>
                      )}
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(r || !notDue) && (
                            <Button
                              type="button"
                              variant={r ? "outline" : "default"}
                              size="sm"
                              className={cn("h-7 rounded-sm text-sm", !r && "bg-brand-chrome hover:bg-brand-chrome/90")}
                              onClick={() => openMonth(m)}
                            >
                              {r ? "Open" : "Fill"}
                            </Button>
                          )}
                          {r && isAdmin && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 rounded-sm text-sm text-rose-700 border-rose-200 hover:bg-rose-50"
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
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                    <td className="px-3 py-2">Year to date</td>
                    <td className="px-3 py-2">{logStats.done} month{logStats.done > 1 ? "s" : ""}</td>
                    <FormTimestampFooterCells />
                    <td className="px-2 py-2 text-right font-num">{logStats.S.jTot}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.S.jTotConv}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.S.jUf}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.S.jUfConv}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.jFin}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.jFinConv}</td>
                    <td className="px-2 py-2 text-right font-num">{fmtPct(logStats.jp)}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.S.sTrial}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.S.sConv}</td>
                    <td className="px-2 py-2 text-right font-num">{fmtPct(logStats.sp)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          </>
        )}
      </section>

      <p className="text-[13px] text-slate-500">
        Prototype: submissions are kept in this browser only. In DISHA they will be saved to the central database.
      </p>

      <div
        className="fixed left-0 right-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md px-3 sm:px-4 py-2.5"
        data-testid="conviction-form-action-bar"
      >
        <div className="w-[90%] mx-auto flex flex-wrap items-center gap-2">
          <p className="text-[14px] text-slate-500 flex-1 min-w-[12rem]" data-testid="conviction-form-note">
            {noteText}
          </p>
          <Button type="button" variant="ghost" className="text-base rounded-sm h-9" disabled={locked} onClick={onClear} data-testid="conviction-form-clear">
            Clear
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-base rounded-sm h-9"
            disabled={!(existing && locked) || editingKey === recKey}
            onClick={onEdit}
            data-testid="conviction-form-edit"
          >
            Edit
          </Button>
          <Button
            type="button"
            className="text-base rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
            disabled={locked}
            onClick={onSubmitClick}
            data-testid="conviction-form-submit"
          >
            {existing ? "Resubmit" : "Submit"}
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="rounded-sm sm:max-w-md" data-testid="conviction-form-confirm">
          <DialogHeader>
            <DialogTitle className="text-xl">Confirm submission</DialogTitle>
            <DialogDescription className="text-base">
              {range} · {unit} · {dateLabel(entryDate || month)}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-base">
            {[
              ["JMFC – total cases, judgement delivered", validation.values.jTot],
              ["JMFC – total convicted", validation.values.jTotConv],
              ["JMFC – Cases with judgement delivered, excluding above sections", validation.values.jUf],
              ["JMFC – Convicted cases, excluding above sections", validation.values.jUfConv],
              ["JMFC – Fined trial cases", validation.jFin],
              ["JMFC – Fined convicted cases", validation.jFinConv],
              ["JMFC conviction %", fmtPct(validation.jp)],
              ["Sessions – cases, judgement delivered", validation.values.sTrial],
              ["Sessions – convicted cases", validation.values.sConv],
              ["Sessions conviction %", fmtPct(validation.sp)],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-num font-semibold text-slate-900 text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <DialogFooter>
            <Button type="button" variant="outline" className="text-base rounded-sm" onClick={() => setConfirmOpen(false)}>
              Go back
            </Button>
            <Button type="button" className="text-base rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit} data-testid="conviction-form-confirm-yes">
              Confirm &amp; submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
