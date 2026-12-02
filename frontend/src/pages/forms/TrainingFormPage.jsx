import { useCallback, useEffect, useMemo, useState } from "react";
import { GraduationCap, Loader2, Trash2 } from "lucide-react";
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
  SAMPLE_RANGES, currentYm, previousYm, monthLabel, yearOf, monthsInYear, rangesFromMeta,
} from "@/lib/convictionForm";
import FormStages, { fieldProgress } from "@/components/forms/FormStages";
import { useAutoAdvanceStage } from "@/components/forms/useAutoAdvanceStage";
import {
  NUM_FIELDS, EMPTY_NUMS, loadRecords, saveRecords, recordKey, validateTraining, fmtPct, cum,
} from "@/lib/trainingForm";

const TRAINING_STAGES = [
  { id: "scope", label: "Scope" },
  { id: "training", label: "Training" },
  { id: "firing", label: "Firing" },
];

const TRAINING_FIELDS = ["tMen", "tCourses", "tTrained", "tTrainers"];

const Field = ({ label, id, hint, children }) => (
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

const RateCard = ({ title, pct, barClass, fixed }) => (
  <div className="rounded-sm border border-slate-200 bg-slate-50 px-3 py-2.5">
    <div className="flex items-end justify-between gap-3">
      <div className="text-[10px] uppercase tracking-[0.14em] font-semibold text-slate-500">{title}</div>
      <div className="font-num text-xl font-bold text-brand-navy leading-none">{fixed ?? fmtPct(pct)}</div>
    </div>
    <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden">
      <div
        className={cn("h-full rounded-full transition-all", barClass)}
        style={{ width: `${Math.min(fixed != null ? 100 : (pct ?? 0), 100)}%` }}
      />
    </div>
  </div>
);

export default function TrainingFormPage() {
  const api = useApi();
  const { me } = useMe();
  const isAdmin = me?.role === "admin";
  const [rangeMap, setRangeMap] = useState(SAMPLE_RANGES);
  const [metaLoading, setMetaLoading] = useState(true);
  const [usingSample, setUsingSample] = useState(true);

  const [range, setRange] = useState("");
  const [unit, setUnit] = useState("");
  const [month, setMonth] = useState("");
  const [nums, setNums] = useState(EMPTY_NUMS);
  const [locked, setLocked] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [records, setRecords] = useState(() => loadRecords());
  const [yearMode, setYearMode] = useState("FY");
  const [year, setYear] = useState(() => yearOf(previousYm(), "FY"));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [maxUnlocked, setMaxUnlocked] = useState(0);

  const maxMonth = currentYm();
  const lastStageIndex = TRAINING_STAGES.length - 1;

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

  const scopeComplete = !!(range && unit && month);

  const progressPct = useMemo(
    () => fieldProgress([
      !!range,
      !!unit,
      !!month,
      ...NUM_FIELDS.map((k) => validation.values[k] != null),
    ]),
    [range, unit, month, validation.values],
  );

  const trainingComplete = useMemo(() => {
    const filled = TRAINING_FIELDS.every((k) => validation.values[k] != null);
    return filled && !validation.trainingErrors.length;
  }, [validation]);

  const firingComplete = useMemo(() => {
    const { fTotal, fDone } = validation.values;
    return fTotal != null && fDone != null && !validation.firingErrors.length;
  }, [validation]);

  const stageComplete = useMemo(() => {
    if (stageIndex === 0) return scopeComplete;
    if (stageIndex === 1) return trainingComplete;
    if (stageIndex === 2) return firingComplete;
    return false;
  }, [stageIndex, scopeComplete, trainingComplete, firingComplete]);

  const noteText = useMemo(() => {
    if (locked) return "This month is submitted. Use Edit to change it.";
    if (stageIndex === lastStageIndex && validation.filled && !validation.hasErr) {
      return "All set. Review and Submit.";
    }
    if (stageIndex === lastStageIndex && validation.hasErr) return "Fix the red items before submitting.";
    if (!stageComplete) return "Fill all fields marked * to move to the next stage.";
    if (stageIndex < lastStageIndex) return "Moving to the next stage…";
    return "Fill all fields marked * to submit.";
  }, [locked, stageIndex, lastStageIndex, stageComplete, validation.filled, validation.hasErr]);

  useAutoAdvanceStage({
    stage: stageIndex,
    maxUnlocked,
    lastStage: lastStageIndex,
    complete: !!stageComplete,
    locked,
    setStage: setStageIndex,
    setMaxUnlocked,
  });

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
      setStageIndex(0);
      setMaxUnlocked(lastStageIndex);
    } else {
      setNums(EMPTY_NUMS);
      setLocked(false);
      setEditingKey(null);
      setStageIndex(0);
      setMaxUnlocked(0);
    }
  }, [records, lastStageIndex]);

  useEffect(() => {
    if (month) setYear(yearOf(month, yearMode));
  }, [month, yearMode]);

  const onRangeChange = (v) => {
    setRange(v);
    setUnit("");
    setNums(EMPTY_NUMS);
    setLocked(false);
    setEditingKey(null);
    setStageIndex(0);
    setMaxUnlocked(0);
  };

  const onUnitChange = (v) => {
    setUnit(v);
    loadMonth(v, month);
  };

  const onMonthChange = (v) => {
    setMonth(v);
    loadMonth(unit, v);
  };

  const setNum = (id, value) => {
    setNums((prev) => ({ ...prev, [id]: value }));
  };

  const onClear = () => {
    if (locked) return;
    setNums(EMPTY_NUMS);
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

  const onContinue = () => {
    if (!stageComplete) {
      toast.error("Please complete this step before continuing.");
      return;
    }
    if (stageIndex < lastStageIndex) {
      setMaxUnlocked((m) => Math.max(m, stageIndex + 1));
      setStageIndex(stageIndex + 1);
      return;
    }
    onSubmitClick();
  };

  const onBack = () => {
    if (stageIndex > 0) setStageIndex(stageIndex - 1);
  };

  const onConfirmSubmit = () => {
    const { values, tp, fp, tc, fc, tgt } = validation;
    const k = recordKey(unit, month);
    const was = !!records[k];
    const next = {
      ...records,
      [k]: {
        range,
        unit,
        month,
        ...values,
        tp,
        fp,
        tc,
        fc,
        tgt,
        at: Date.now(),
      },
    };
    setRecords(next);
    saveRecords(next);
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
    saveRecords(next);
    if (month === m) loadMonth(unit, m, next);
    toast.success(`Deleted ${monthLabel(m)}.`);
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
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m >= cur;
      if (!notDue) due += 1;
      if (r) {
        done += 1;
        last = r;
      }
    });
    const cc = last ? cum(records, unit, last.month) : null;
    return { due, done, last, cc };
  }, [logMonths, records, unit]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center" data-testid="training-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-4"
      data-testid="training-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <GraduationCap className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <h1 className="font-display text-base sm:text-lg lg:text-xl font-bold tracking-tight leading-tight">
              Training &amp; Firing
            </h1>
            <p className="text-slate-400 mt-1 max-w-2xl text-[10px] md:text-[11px] leading-snug">
              Fill once a month for your unit. Grey boxes calculate on their own. Check the figures, then Submit.
              You can Edit a submitted month later.
            </p>
          </div>
        </div>
      </div>

      {locked && (
        <div className="surface-panel rounded-sm px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 justify-between border border-amber-200 bg-amber-50/60">
          <p className="text-sm text-amber-950">
            This month is already submitted, so the numbers are locked. Click <b>Edit</b> to change them, or pick another month.
          </p>
          <Button type="button" size="sm" className="rounded-sm bg-brand-chrome hover:bg-brand-chrome/90 shrink-0" onClick={onEdit}>
            Edit
          </Button>
        </div>
      )}

      <FormStages
        stages={TRAINING_STAGES}
        activeIndex={stageIndex}
        maxUnlockedIndex={maxUnlocked}
        onSelect={setStageIndex}
        statusLabel={statusLabel}
        statusOk={!!(existing && locked)}
        progressPct={progressPct}
        note={noteText}
        testId="training-form-stages"
        actions={(
          <>
            <Button type="button" variant="ghost" className="rounded-sm h-9" disabled={locked} onClick={onClear}>
              Clear
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-sm h-9"
              disabled={!(existing && locked) || editingKey === recKey}
              onClick={onEdit}
            >
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              className="rounded-sm h-9"
              disabled={stageIndex === 0}
              onClick={onBack}
              data-testid="training-form-back"
            >
              Back
            </Button>
            <Button
              type="button"
              className="rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
              disabled={locked && stageIndex === lastStageIndex}
              onClick={onContinue}
              data-testid={stageIndex === lastStageIndex ? "training-form-submit" : "training-form-continue"}
            >
              {stageIndex === lastStageIndex ? (existing ? "Resubmit" : "Submit") : "Continue"}
            </Button>
          </>
        )}
      >
        <div data-testid="training-form-section-scope">
          <h2 className="font-display text-sm font-semibold text-brand-navy mb-3">Range, unit and month</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Range" id="tr-range">
              <Select value={range || undefined} onValueChange={onRangeChange}>
                <SelectTrigger className="h-9 rounded-sm" data-testid="training-form-range">
                  <SelectValue placeholder="Select range" />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {rangeOptions.map((r) => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Unit" id="tr-unit">
              <Select value={unit || undefined} onValueChange={onUnitChange} disabled={!range}>
                <SelectTrigger className="h-9 rounded-sm" data-testid="training-form-unit">
                  <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {unitOptions.map((u) => (
                    <SelectItem key={u} value={u}>{u}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Month / Year" id="tr-month" hint="Select the completed month to continue.">
              <Input
                id="tr-month"
                type="month"
                max={maxMonth}
                value={month}
                onChange={(e) => onMonthChange(e.target.value)}
                className="h-9 rounded-sm"
                data-testid="training-form-month"
              />
            </Field>
          </div>
          {usingSample && (
            <p className="mt-3 text-[11px] text-slate-500">
              Range and unit lists are a sample until the official list is linked.
            </p>
          )}
        </div>

        <div data-testid="training-form-section-training">
          <h2 className="font-display text-sm font-semibold text-brand-navy">Training</h2>
          <p className="text-[11px] text-slate-500 mt-0.5 mb-3">Refresher courses</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ["tMen", "Unit wise count of men"],
              ["tCourses", "No. of refresher courses conducted"],
              ["tTrained", "People trained (current month)"],
              ["tTrainers", "No. of trainers"],
            ].map(([id, label]) => (
              <Field key={id} label={label} id={id}>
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
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <RateCard title="% trained (current month)" pct={validation.tp} barClass="bg-brand-navy" />
            <RateCard title="% trained (year to date)" pct={validation.tc} barClass="bg-teal-700" />
            <RateCard title="Cumulative monthly target" pct={validation.tgt} barClass="bg-slate-500" />
            <RateCard title="Overall target" fixed="100%" barClass="bg-emerald-600" />
          </div>
          <p className="mt-2 text-[11px] text-slate-500 leading-snug">
            % trained = People trained ÷ Count of men × 100. Year to date = all trained so far this year ÷ Count of men.
            Target grows 8.33% each month of the year.
          </p>
          <div className="mt-2 space-y-1">
            {validation.trainingErrors.map((m) => (
              <div key={m} className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.trainingWarnings.map((m) => (
              <div key={m} className="text-[12px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>

        <div data-testid="training-form-section-firing">
          <h2 className="font-display text-sm font-semibold text-brand-navy">Firing</h2>
          <p className="text-[11px] text-slate-500 mt-0.5 mb-3">Enter officers &amp; staff who completed firing in the current month</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Total officers & staff" id="fTotal">
              <NumInput
                id="fTotal"
                value={nums.fTotal}
                onChange={(v) => setNum("fTotal", v)}
                disabled={locked}
                error={validation.bad.has("fTotal")}
                testId="training-fTotal"
              />
            </Field>
            <Field label="Completed firing" id="fDone">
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
          <p className="mt-2 text-[11px] text-slate-500 leading-snug">
            % firing completed = Completed firing ÷ Total officers &amp; staff × 100.
            Year to date = all completed so far this year ÷ Total officers &amp; staff.
          </p>
          <div className="mt-2 space-y-1">
            {validation.firingErrors.map((m) => (
              <div key={m} className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.firingWarnings.map((m) => (
              <div key={m} className="text-[12px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </FormStages>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="training-form-section-log">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-brand-navy">Submitted months</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {unit ? `${unit}, ${range}` : "Select range and unit"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-8 items-center rounded-sm border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                className={cn("h-7 px-2.5 rounded-sm text-xs", yearMode === "FY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600")}
                onClick={() => setYearMode("FY")}
              >
                Financial year
              </button>
              <button
                type="button"
                className={cn("h-7 px-2.5 rounded-sm text-xs", yearMode === "CY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600")}
                onClick={() => setYearMode("CY")}
              >
                Calendar year
              </button>
            </div>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-8 w-[140px] rounded-sm text-xs">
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
              <span className="text-[11px] text-slate-500">
                {logStats.done} of {logStats.due} due month{logStats.due === 1 ? "" : "s"} submitted
              </span>
            )}
          </div>
        </div>

        {!unit ? (
          <div className="p-6 text-center text-sm text-slate-500">Select a range and unit above to see its months.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[1100px]">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase tracking-[0.08em] text-[10px]">
                  <th rowSpan={2} className="text-left font-semibold px-3 py-2 align-bottom">Month</th>
                  <th rowSpan={2} className="text-left font-semibold px-3 py-2 align-bottom">Status</th>
                  <th colSpan={7} className="text-center font-semibold px-3 py-2 border-b border-slate-200 text-slate-700">Training</th>
                  <th colSpan={4} className="text-center font-semibold px-3 py-2 border-b border-slate-200 text-slate-700">Firing</th>
                  <th rowSpan={2} className="px-3 py-2" />
                </tr>
                <tr className="bg-slate-50 text-slate-500 uppercase tracking-[0.08em] text-[10px]">
                  {[
                    ["men", "Men"], ["courses", "Courses"], ["trained", "Trained"], ["trainers", "Trainers"],
                    ["tpct", "% trained"], ["tytd", "YTD %"], ["tgt", "Target"],
                    ["staff", "Officers & staff"], ["done", "Completed"], ["fpct", "%"], ["fytd", "YTD %"],
                  ].map(([k, h]) => (
                    <th key={k} className="text-right font-semibold px-3 py-2">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logMonths.map((m) => {
                  const r = records[`${unit}|${m}`];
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
                      {r ? (
                        <>
                          <td className="px-3 py-2 text-right font-num">{r.tMen}</td>
                          <td className="px-3 py-2 text-right font-num">{r.tCourses}</td>
                          <td className="px-3 py-2 text-right font-num">{r.tTrained}</td>
                          <td className="px-3 py-2 text-right font-num">{r.tTrainers}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(r.tMen ? (100 * r.tTrained) / r.tMen : null)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(cc.tc)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(cc.tgt)}</td>
                          <td className="px-3 py-2 text-right font-num">{r.fTotal}</td>
                          <td className="px-3 py-2 text-right font-num">{r.fDone}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(r.fTotal ? (100 * r.fDone) / r.fTotal : null)}</td>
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
                              className={cn("h-7 rounded-sm text-xs", !r && "bg-brand-chrome hover:bg-brand-chrome/90")}
                              onClick={() => { setMonth(m); loadMonth(unit, m); window.scrollTo({ top: 0, behavior: "smooth" }); }}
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
              {logStats.last && (
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td className="px-3 py-2">Latest submitted</td>
                    <td className="px-3 py-2">{logStats.done} month{logStats.done > 1 ? "s" : ""}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.last.tMen}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.last.tCourses}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.last.tTrained}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.last.tTrainers}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(logStats.last.tMen ? (100 * logStats.last.tTrained) / logStats.last.tMen : null)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(logStats.cc?.tc)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(logStats.cc?.tgt)}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.last.fTotal}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.last.fDone}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(logStats.last.fTotal ? (100 * logStats.last.fDone) / logStats.last.fTotal : null)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(logStats.cc?.fc)}</td>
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
        <DialogContent className="rounded-sm sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm submission</DialogTitle>
            <DialogDescription>
              {range} · {unit} · {monthLabel(month)}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm max-h-72 overflow-y-auto">
            {[
              ["Count of men", validation.values.tMen],
              ["Refresher courses", validation.values.tCourses],
              ["People trained", validation.values.tTrained],
              ["Trainers", validation.values.tTrainers],
              ["% trained (month)", fmtPct(validation.tp)],
              ["% trained (YTD)", fmtPct(validation.tc)],
              ["Monthly target", fmtPct(validation.tgt)],
              ["Total officers & staff", validation.values.fTotal],
              ["Completed firing", validation.values.fDone],
              ["% firing (month)", fmtPct(validation.fp)],
              ["% firing (YTD)", fmtPct(validation.fc)],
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
            <Button type="button" className="rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit}>
              Confirm &amp; submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
