import { useCallback, useEffect, useMemo, useState } from "react";
import { GraduationCap, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import ChartExplainButton from "@/components/ChartExplainButton";
import { useApi, useMe, errMsg } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  SAMPLE_RANGES, previousYm, currentYm, monthLabel, yearOf, monthsInYear, rangesFromMeta,
  ymFromDate, dateLabel, pct,
} from "@/lib/convictionForm";
import {
  FORM_ID, NUM_FIELDS, EMPTY_NUMS, loadRecords, saveRecords, recordKey, validateTraining, fmtPct, cum,
} from "@/lib/trainingForm";
import { buildSubmitTimestamps, clearDraft, loadDraft } from "@/lib/formDraft";
import { deleteFormSubmission, syncFormSubmission } from "@/lib/formCompliance";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useAssignedFormScope } from "@/hooks/useAssignedFormScope";
import { FormTimestampCells, FormTimestampFooterCells, FormTimestampHeaders } from "@/components/forms/FormTimestampColumns";

const CUMULATIVE_TARGET_EXPLAIN = {
  title: "Cumulative monthly target",
  description:
    "This is a schedule target for the selected month in the financial year (April–March). It does not use Men trained — only the month position (and Total No. of Men for the headcount).",
  expression:
    "monthIdx = ((calendarMonth − 4 + 12) mod 12) + 1\n" +
    "  (April = 1 … March = 12)\n\n" +
    "Cumulative monthly target % = (monthIdx ÷ 12) × 100\n" +
    "  ≈ 8.33% more each month\n\n" +
    "Target headcount = round((Total No. of Men × monthIdx) ÷ 12)",
  steps: [
    "April → 8.3%, May → 16.7%, November → 66.7%, March → 100%.",
    "Headcount appears once Total No. of Men is entered.",
    "Compare this target with % trained (year to date) to see if the unit is on schedule.",
  ],
  example: "If Total No. of Men = 120 and the month is November (FY month 8), target = round(120 × 8 ÷ 12) = 80 people (66.7%).",
};

const OVERALL_TARGET_EXPLAIN = {
  title: "Overall target",
  description:
    "Year-end goal for the financial year: train all Men (Police Amaldar) once. The percentage is always 100%; the headcount is Total No. of Men.",
  expression:
    "Overall target % = 100%\n" +
    "Overall count = Total No. of Men (M)",
  steps: [
    "This is a fixed year-end goal, not driven by Men trained this month.",
    "The count updates when you enter Total No. of Men.",
    "% trained (year to date) shows progress toward this overall goal.",
  ],
  example: "If Total No. of Men = 120, overall target is 120 people (100%) by the end of the financial year.",
};

const Field = ({ label, id, hint, children, stretchLabel = false }) => (
  <div className={cn("min-w-0", stretchLabel && "h-full flex flex-col")}>
    <label
      htmlFor={id}
      className={cn(
        "block text-[13px] font-semibold text-slate-600 mb-1.5",
        stretchLabel && "flex-1",
      )}
    >
      {label} <span className="text-rose-600">*</span>
    </label>
    {children}
    {hint ? <p className="mt-1 text-[13px] text-slate-500">{hint}</p> : null}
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
      "text-lg md:text-base font-num text-right",
      error && "border-rose-500 focus-visible:ring-rose-500/40",
      disabled && "bg-slate-50 opacity-100",
    )}
  />
);

const RateCard = ({ title, pct, barClass, sub, value, explain, explainTestId }) => (
  <div className="rounded-sm border border-slate-200 bg-slate-50 px-3 py-2.5">
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="text-[13px] font-semibold text-slate-600 truncate">{title}</div>
          {explain ? (
            <ChartExplainButton
              explain={explain}
              testId={explainTestId}
              eyebrow="How this target works"
            />
          ) : null}
        </div>
        {sub ? <div className="text-[13px] text-slate-500 mt-0.5 leading-snug">{sub}</div> : null}
      </div>
      <div className="font-num text-[22px] font-bold text-brand-navy leading-none shrink-0">
        {value ?? fmtPct(pct)}
      </div>
    </div>
    <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
      <div
        className={cn("h-full rounded-full transition-all", barClass)}
        style={{ width: `${Math.min(pct ?? 0, 100)}%` }}
      />
    </div>
  </div>
);

const CumulativeCountCard = ({ title, hint, value, testId }) => (
  <div
    className="rounded-sm bg-brand-chrome text-white px-4 py-3.5 flex items-center justify-between gap-4"
    data-testid={testId}
  >
    <div className="min-w-0">
      <div className="text-base font-semibold leading-snug">{title}</div>
      <div className="text-[14px] text-slate-300 mt-1 leading-snug">{hint}</div>
    </div>
    <div className="font-num text-[28px] font-bold leading-none shrink-0 tabular-nums">
      {value == null ? "—" : value.toLocaleString("en-IN")}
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

export default function TrainingFormPage() {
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

  const maxMonth = currentYm();

  useEffect(() => {
    if (!userId) return;
    setRecords(loadRecords(userId));
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    setMetaLoading(true);
    api("get", "/meta", { params: { domain: "training" } })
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
      .catch(() => {
        if (cancelled) return;
        return api("get", "/meta", { params: { domain: "conviction" } }).then((meta) => {
          if (cancelled) return;
          const mapped = rangesFromMeta(meta);
          if (mapped) {
            setRangeMap(mapped);
            setUsingSample(false);
          } else {
            setRangeMap(SAMPLE_RANGES);
            setUsingSample(true);
          }
        });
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
    () => validateTraining(nums, { range, unit, month, records }),
    [nums, range, unit, month, records],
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

  const [selectionKey, setSelectionKey] = useState(0);
  const { scopeLocked } = useAssignedFormScope(me, { setRange, setUnit });

  const { clearUserDraft, draftTimes } = useFormDraft({
    formId: FORM_ID,
    userId,
    snapshot: draftSnapshot,
    enabled: !!userId && !locked,
    restoreOnLoad: false,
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
    const { values, tp, fp, tc, fc, tgt, overallTgt } = validation;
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
        tp,
        fp,
        tc,
        fc,
        tgt,
        overallTgt,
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

  const logMonths = useMemo(() => {
    if (!unit) return [];
    return monthsInYear(year, yearMode);
  }, [unit, year, yearMode]);

  const logStats = useMemo(() => {
    const cur = currentYm();
    let due = 0;
    let done = 0;
    let last = null;
    const S = { tCourses: 0, tTrained: 0, tTrainers: 0, fDone: 0 };
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m >= cur;
      if (!notDue) due += 1;
      if (r) {
        done += 1;
        last = r;
        S.tCourses += Number(r.tCourses) || 0;
        S.tTrained += Number(r.tTrained) || 0;
        S.tTrainers += Number(r.tTrainers) || 0;
        S.fDone += Number(r.fDone) || 0;
      }
    });
    return { due, done, last, S };
  }, [logMonths, records, unit]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-lg text-slate-500 mt-16 justify-center" data-testid="training-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-24"
      data-testid="training-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <GraduationCap className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <div className="text-[13px] uppercase tracking-[0.16em] font-semibold text-teal-300/90">
              DISHA · Unit monthly data entry
            </div>
            <h1 className="font-display text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-tight mt-1">
              Training &amp; Firing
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
          data-testid="training-form-lock"
        >
          <p className="text-base text-slate-800">
            This month is already submitted, so the numbers are locked. Click <b>Edit</b> to change them, or pick another month.
          </p>
          <Button type="button" size="sm" className="text-sm rounded-sm bg-brand-chrome hover:bg-brand-chrome/90 shrink-0" onClick={onEdit} data-testid="training-form-lock-edit">
            Edit
          </Button>
        </div>
      )}

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="training-form-section-scope">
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
              data-testid="training-form-status"
            >
              {statusLabel}
            </span>
            <span className="text-[13px] text-slate-500" data-testid="training-form-progress">
              {progressPct}% complete
            </span>
          </div>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <Field label="Range" id="tr-range">
              <Select key={`range-${selectionKey}`} value={range || undefined} onValueChange={onRangeChange} disabled={scopeLocked}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="training-form-range">
                  <SelectValue placeholder="Select range" />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {rangeOptions.map((r) => (
                    <SelectItem className="text-base" key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Unit" id="tr-unit">
              <Select key={`unit-${selectionKey}-${range || "none"}`} value={unit || undefined} onValueChange={onUnitChange} disabled={scopeLocked || !range}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="training-form-unit">
                  <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {unitOptions.map((u) => (
                    <SelectItem className="text-base" key={u} value={u}>{u}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Month / Year" id="tr-date">
              <Input
                id="tr-date"
                type="month"
                max={currentYm()}
                value={ymFromDate(entryDate) || month}
                onChange={(e) => onDateChange(e.target.value)}
                className="text-lg md:text-base h-9 rounded-sm"
                data-testid="training-form-month"
              />
            </Field>
          </div>
          <p className="mt-3 text-[13px] text-slate-500">
            {usingSample
              ? "Enter data for the completed month. Range and unit lists are a sample until the official list is added."
              : "Enter data for the completed month."}
          </p>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="training-form-section-training">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-brand-navy">2. Training</h2>
          <span className="text-[13px] text-slate-500">Refresher courses</span>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
            {[
              ["tMen", "Total No. of Men (Police Amaldar)"],
              ["tCourses", "No. of refresher courses conducted"],
              ["tTrained", "Total No. of Men (Police Amaldar) Trained (this month)"],
              ["tTrainers", "No. of trainers"],
            ].map(([id, label]) => (
              <Field key={id} stretchLabel label={label} id={id}>
                <NumInput
                  id={id}
                  value={nums[id]}
                  onChange={(v) => setNum(id, v)}
                  disabled={locked}
                  error={validation.bad.has(id)}
                  testId={`training-${id}`}
                />
              </Field>
            ))}
          </div>
          <div className="mt-3">
            <CumulativeCountCard
              title="Cumulative Men (Police Amaldar) trained – year to date"
              hint="Men trained in earlier submitted months of this year + this month"
              value={validation.trainedYtd}
              testId="training-trained-ytd"
            />
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <RateCard title="% trained (current month)" pct={validation.tp} barClass="bg-brand-navy" />
            <RateCard title="% trained (year to date)" pct={validation.tc} barClass="bg-teal-700" />
            <RateCard
              title="Cumulative monthly target"
              pct={validation.tgt}
              barClass="bg-slate-500"
              explain={CUMULATIVE_TARGET_EXPLAIN}
              explainTestId="training-cum-target-info"
              sub={
                validation.monthIdx == null
                  ? "Select Month / Year"
                  : `FY month ${validation.monthIdx}/12 · grows ~8.33% each month`
              }
            />
            <RateCard
              title="Overall target"
              pct={validation.overallTgt}
              barClass="bg-emerald-600"
              explain={OVERALL_TARGET_EXPLAIN}
              explainTestId="training-overall-target-info"
              value={validation.overallTgt != null ? "100%" : "—"}
              sub={validation.overallTgt != null ? "Fixed year-end goal (not monthly progress)" : "Select Month / Year"}
            />
          </div>
          <p className="mt-2 text-[13px] text-slate-500 leading-snug">
            % trained = Men trained this month ÷ Total No. of Men × 100. Year to date = all trained so far this year ÷ Total No. of Men. Cumulative monthly target grows ~8.33% each month of the year. Overall target stays 100% (year-end goal).
          </p>
          <div className="mt-2 space-y-1" data-testid="training-form-tMsg">
            {validation.trainingErrors.map((m) => (
              <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.trainingWarnings.map((m) => (
              <div key={m} className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="training-form-section-firing">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-brand-navy">3. Firing</h2>
          <span className="text-[13px] text-slate-500">Enter Officers and Men who attended firing practice this month</span>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            <Field stretchLabel label="Total No. of Officers and Men (Police Adhikari and Police Amaldar)" id="fTotal">
              <NumInput
                id="fTotal"
                value={nums.fTotal}
                onChange={(v) => setNum("fTotal", v)}
                disabled={locked}
                error={validation.bad.has("fTotal")}
                testId="training-fTotal"
              />
            </Field>
            <Field stretchLabel label="No. of Officers and Men (Police Adhikari and Police Amaldar) who attended firing practice (this month)" id="fDone">
              <NumInput
                id="fDone"
                value={nums.fDone}
                onChange={(v) => setNum("fDone", v)}
                disabled={locked}
                error={validation.bad.has("fDone")}
                testId="training-fDone"
              />
            </Field>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <RateCard title="% firing completed (current month)" pct={validation.fp} barClass="bg-brand-navy" />
            <RateCard title="% firing completed (year to date)" pct={validation.fc} barClass="bg-teal-700" />
          </div>
          <p className="mt-2 text-[13px] text-slate-500 leading-snug">
            % firing completed = Officers and Men who attended firing ÷ Total No. of Officers and Men × 100. Year to date = all completed so far this year ÷ Total No. of Officers and Men.
          </p>
          <div className="mt-2 space-y-1" data-testid="training-form-fMsg">
            {validation.firingErrors.map((m) => (
              <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.firingWarnings.map((m) => (
              <div key={m} className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="training-form-section-log">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-brand-navy">Submitted Months</h2>
            <p className="text-[13px] text-slate-500 mt-0.5">
              {unit ? `${unit}, ${range}` : "Select range and unit"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-8 items-center rounded-sm border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                className={cn("h-7 px-2.5 rounded-sm text-sm", yearMode === "FY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600")}
                onClick={() => setYearMode("FY")}
              >
                Financial year
              </button>
              <button
                type="button"
                className={cn("h-7 px-2.5 rounded-sm text-sm", yearMode === "CY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600")}
                onClick={() => setYearMode("CY")}
              >
                Calendar year
              </button>
            </div>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-8 w-[140px] rounded-sm text-sm">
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
              <span className="text-[13px] text-slate-500">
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
            <table className="w-full text-sm min-w-[1420px]">
              <thead>
                <tr className="bg-slate-50 text-slate-600 tracking-[0.02em] text-[13px]">
                  <th rowSpan={2} className="text-left font-semibold px-3 py-2 align-bottom">Month</th>
                  <th rowSpan={2} className="text-left font-semibold px-3 py-2 align-bottom">Status</th>
                  <FormTimestampHeaders rowSpan={2} />
                  <th colSpan={7} className="text-center font-semibold px-3 py-2 border-b border-slate-200 text-slate-700">Training</th>
                  <th colSpan={4} className="text-center font-semibold px-3 py-2 border-b border-slate-200 text-slate-700">Firing</th>
                  <th rowSpan={2} className="px-3 py-2" />
                </tr>
                <tr className="bg-slate-50 text-slate-600 tracking-[0.02em] text-[13px]">
                  {[
                    ["men", "Officers & Staff"], ["courses", "Courses"], ["trained", "Trained"], ["trainers", "Trainers"],
                    ["tpct", "% trained"], ["tytd", "YTD %"], ["tgt", "Target"],
                    ["staff", "Officers & Staff"], ["done", "Completed"], ["fpct", "%"], ["fytd", "YTD %"],
                  ].map(([k, h]) => (
                    <th key={k} className="text-right font-semibold px-3 py-2">{h}</th>
                  ))}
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
                  const cc = r ? cum(records, unit, m) : null;
                  return (
                    <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{monthLabel(m)}</td>
                      <td className="px-3 py-2">{status}</td>
                      <FormTimestampCells record={r} draftAutoSavedAt={draftTimes[rowKey]} />
                      {r ? (
                        <>
                          <td className="px-3 py-2 text-right font-num">{r.tMen}</td>
                          <td className="px-3 py-2 text-right font-num">{r.tCourses}</td>
                          <td className="px-3 py-2 text-right font-num">{r.tTrained}</td>
                          <td className="px-3 py-2 text-right font-num">{r.tTrainers}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(pct(r.tTrained, r.tMen))}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(cc.tc)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(cc.tgt)}</td>
                          <td className="px-3 py-2 text-right font-num">{r.fTotal}</td>
                          <td className="px-3 py-2 text-right font-num">{r.fDone}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(pct(r.fDone, r.fTotal))}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(cc.fc)}</td>
                        </>
                      ) : (
                        <td colSpan={11} className="px-3 py-2 text-center text-slate-400">—</td>
                      )}
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(r || !notDue) && (
                            <Button
                              type="button"
                              variant={r ? "outline" : "default"}
                              size="sm"
                              className={cn("h-7 rounded-sm text-sm", !r && "bg-brand-chrome hover:bg-brand-chrome/90")}
                              onClick={() => {
                                setMonth(m);
                                setEntryDate(ymFromDate(records[`${unit}|${m}`]?.date) || m);
                                loadMonth(unit, m);
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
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
              {logStats.last && (
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2">{logStats.done} month{logStats.done > 1 ? "s" : ""}</td>
                    <FormTimestampFooterCells />
                    <td className="px-3 py-2 text-right font-num">{logStats.last.tMen}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.tCourses}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.tTrained}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.tTrainers}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(pct(logStats.S.tTrained, logStats.last.tMen))}</td>
                    <td className="px-3 py-2 text-right" />
                    <td className="px-3 py-2 text-right" />
                    <td className="px-3 py-2 text-right font-num">{logStats.last.fTotal}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.S.fDone}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(pct(logStats.S.fDone, logStats.last.fTotal))}</td>
                    <td className="px-3 py-2 text-right" />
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
        data-testid="training-form-action-bar"
      >
        <div className="w-[90%] mx-auto flex flex-wrap items-center gap-2">
          <p className="text-[14px] text-slate-500 flex-1 min-w-[12rem]" data-testid="training-form-note">
            {noteText}
          </p>
          <Button type="button" variant="ghost" className="text-base rounded-sm h-9" disabled={locked} onClick={onClear} data-testid="training-form-clear">
            Clear
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-base rounded-sm h-9"
            disabled={!(existing && locked) || editingKey === recKey}
            onClick={onEdit}
            data-testid="training-form-edit"
          >
            Edit
          </Button>
          <Button
            type="button"
            className="text-base rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
            disabled={locked}
            onClick={onSubmitClick}
            data-testid="training-form-submit"
          >
            {existing ? "Resubmit" : "Submit"}
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="rounded-sm sm:max-w-md" data-testid="training-form-confirm">
          <DialogHeader>
            <DialogTitle className="text-xl">Confirm submission</DialogTitle>
            <DialogDescription className="text-base">
              {range} · {unit} · {dateLabel(entryDate || month)}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-base max-h-72 overflow-y-auto">
            {[
              ["Training – Total No. of Men (Police Amaldar)", validation.values.tMen],
              ["Refresher courses conducted", validation.values.tCourses],
              ["Men (Police Amaldar) trained this month", validation.values.tTrained],
              ["No. of trainers", validation.values.tTrainers],
              ["Cumulative Men trained (YTD)", validation.trainedYtd ?? "—"],
              ["% trained (current month)", fmtPct(validation.tp)],
              ["% trained (year to date)", fmtPct(validation.tc)],
              ["Cumulative monthly target", fmtPct(validation.tgt)],
              ["Firing – Total No. of Officers and Men", validation.values.fTotal],
              ["Attended firing practice (this month)", validation.values.fDone],
              ["% firing completed (current month)", fmtPct(validation.fp)],
              ["% firing completed (year to date)", fmtPct(validation.fc)],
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
            <Button type="button" className="text-base rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit} data-testid="training-form-confirm-yes">
              Confirm &amp; submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}