import { useCallback, useEffect, useMemo, useState } from "react";
import { Pill, Loader2, Trash2 } from "lucide-react";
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
  NUM_FIELDS, EMPTY_NUMS, loadRecords, saveRecords, recordKey, validateAntiNarcotics, score,
} from "@/lib/antinarcoticsForm";

const STAGES = [
  { id: "scope", label: "Scope" },
  { id: "ncord", label: "NCORD meetings" },
];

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

const StatBox = ({ label, value }) => (
  <div className="rounded-sm border border-slate-200 bg-slate-50 px-3 py-2">
    <div className="text-[10px] uppercase tracking-[0.12em] font-semibold text-slate-500">{label}</div>
    <div className="font-num text-lg font-bold text-brand-navy mt-0.5 leading-tight">{value ?? "—"}</div>
  </div>
);

export default function AntiNarcoticsFormPage() {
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
  const [activeStageIndex, setActiveStageIndex] = useState(0);
  const [maxUnlockedIndex, setMaxUnlockedIndex] = useState(0);

  const maxMonth = currentYm();

  useEffect(() => {
    let cancelled = false;
    setMetaLoading(true);
    api("get", "/meta", { params: { domain: "antf" } })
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
    () => validateAntiNarcotics(nums, { range, unit, month }),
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

  const scopeComplete = useMemo(
    () => !!(range && unit && month),
    [range, unit, month],
  );

  const progressPct = useMemo(
    () => fieldProgress([
      !!range,
      !!unit,
      !!month,
      ...NUM_FIELDS.map((k) => validation.values[k] != null),
    ]),
    [range, unit, month, validation.values],
  );

  const dataStageComplete = useMemo(
    () => NUM_FIELDS.every((k) => validation.values[k] != null) && validation.errors.length === 0,
    [validation.values, validation.errors],
  );

  const noteText = useMemo(() => {
    if (locked) return "This month is submitted. Use Edit to change it.";
    if (activeStageIndex === 0) {
      if (scopeComplete) return "Moving to the next stage…";
      return "Select range, unit and month to move to the next stage.";
    }
    if (validation.errors.length) return "Fix the red items before submitting.";
    if (dataStageComplete) return "All set. Review and Submit.";
    return "Fill all fields marked * to submit.";
  }, [locked, activeStageIndex, scopeComplete, validation.errors, dataStageComplete]);

  useAutoAdvanceStage({
    stage: activeStageIndex,
    maxUnlocked: maxUnlockedIndex,
    lastStage: STAGES.length - 1,
    complete: activeStageIndex === 0 ? scopeComplete : false,
    locked,
    setStage: setActiveStageIndex,
    setMaxUnlocked: setMaxUnlockedIndex,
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
      setMaxUnlockedIndex(STAGES.length - 1);
      setActiveStageIndex(0);
    } else {
      setNums(EMPTY_NUMS);
      setLocked(false);
      setEditingKey(null);
      setMaxUnlockedIndex(0);
      setActiveStageIndex(0);
    }
  }, [records]);

  useEffect(() => {
    if (month) setYear(yearOf(month, yearMode));
  }, [month, yearMode]);

  const onRangeChange = (v) => {
    setRange(v);
    setUnit("");
    setNums(EMPTY_NUMS);
    setLocked(false);
    setEditingKey(null);
    setMaxUnlockedIndex(0);
    setActiveStageIndex(0);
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

  const onContinue = () => {
    if (activeStageIndex === 0) {
      if (!scopeComplete) {
        toast.error("Select range, unit and month to continue.");
        return;
      }
      setMaxUnlockedIndex((m) => Math.max(m, 1));
      setActiveStageIndex(1);
      return;
    }
    if (locked) return;
    onSubmitClick();
  };

  const onBack = () => {
    if (activeStageIndex > 0) setActiveStageIndex(activeStageIndex - 1);
  };

  const onSubmitClick = () => {
    if (!validation.ok) {
      toast.error(validation.hasErr ? "Please fix the highlighted values." : "Please fill all required fields.");
      return;
    }
    setConfirmOpen(true);
  };

  const onConfirmSubmit = () => {
    const { values, pm, pu, pt } = validation;
    const k = recordKey(unit, month);
    const was = !!records[k];
    const next = {
      ...records,
      [k]: {
        range,
        unit,
        month,
        ...values,
        pm,
        pu,
        pt,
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
    let meet = 0;
    let mom = 0;
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m >= cur;
      if (!notDue) due += 1;
      if (r) {
        done += 1;
        meet += Number(r.nMeet) || 0;
        mom += Number(r.nMom) || 0;
      }
    });
    return { due, done, meet, mom, pts: score(meet, mom) };
  }, [logMonths, records, unit]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-slate-500 mt-16 justify-center" data-testid="antinarcotics-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-4"
      data-testid="antinarcotics-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <Pill className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <h1 className="font-display text-base sm:text-lg lg:text-xl font-bold tracking-tight leading-tight">
              Anti-Narcotics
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
        stages={STAGES}
        activeIndex={activeStageIndex}
        maxUnlockedIndex={maxUnlockedIndex}
        onSelect={setActiveStageIndex}
        statusLabel={statusLabel}
        statusOk={!!(existing && locked)}
        progressPct={progressPct}
        testId="antinarcotics-form-stages"
        note={noteText}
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
            {activeStageIndex > 0 && (
              <Button type="button" variant="outline" className="rounded-sm h-9" onClick={onBack}>
                Back
              </Button>
            )}
            <Button
              type="button"
              className="rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
              disabled={locked && activeStageIndex === STAGES.length - 1}
              onClick={onContinue}
              data-testid="antinarcotics-form-submit"
            >
              {activeStageIndex < STAGES.length - 1
                ? "Continue"
                : (existing ? "Resubmit" : "Submit")}
            </Button>
          </>
        )}
      >
        <div data-testid="antinarcotics-form-section-scope" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Range" id="an-range">
            <Select value={range || undefined} onValueChange={onRangeChange} disabled={locked}>
              <SelectTrigger className="h-9 rounded-sm" data-testid="antinarcotics-form-range">
                <SelectValue placeholder="Select range" />
              </SelectTrigger>
              <SelectContent className="rounded-sm max-h-72">
                {rangeOptions.map((r) => (
                  <SelectItem key={r} value={r}>{r}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Unit" id="an-unit">
            <Select value={unit || undefined} onValueChange={onUnitChange} disabled={!range || locked}>
              <SelectTrigger className="h-9 rounded-sm" data-testid="antinarcotics-form-unit">
                <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
              </SelectTrigger>
              <SelectContent className="rounded-sm max-h-72">
                {unitOptions.map((u) => (
                  <SelectItem key={u} value={u}>{u}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Month / Year" id="an-month" hint="Select the completed month to continue.">
            <Input
              id="an-month"
              type="month"
              max={maxMonth}
              value={month}
              disabled={locked}
              onChange={(e) => onMonthChange(e.target.value)}
              className="h-9 rounded-sm"
              data-testid="antinarcotics-form-month"
            />
          </Field>
          {usingSample && (
            <p className="sm:col-span-3 text-[11px] text-slate-500">
              Range and unit lists are a sample until the official list is linked.
            </p>
          )}
        </div>

        <div data-testid="antinarcotics-form-section-ncord">
          <p className="text-[11px] text-slate-500 mb-3">National Narcotics Coordination</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="No. of meetings conducted" id="nMeet">
              <NumInput
                id="nMeet"
                value={nums.nMeet}
                onChange={(v) => setNum("nMeet", v)}
                disabled={locked}
                error={validation.bad.has("nMeet")}
                testId="antinarcotics-nMeet"
              />
            </Field>
            <Field label="No. of MOM uploaded within 3 days (timely)" id="nMom">
              <NumInput
                id="nMom"
                value={nums.nMom}
                onChange={(v) => setNum("nMom", v)}
                disabled={locked}
                error={validation.bad.has("nMom")}
                testId="antinarcotics-nMom"
              />
            </Field>
          </div>
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <StatBox label="Meetings points" value={validation.pm} />
            <StatBox label="Timely MOM points" value={validation.pu} />
            <StatBox label="Total score" value={validation.pt} />
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Total score = (Meetings conducted × 3) + (Timely MOM uploads × 2).
          </p>
          <div className="mt-2 space-y-1">
            {validation.errors.map((m) => (
              <div key={m} className="text-[12px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.warnings.map((m) => (
              <div key={m} className="text-[12px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </FormStages>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="antinarcotics-form-section-log">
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
            <table className="w-full text-xs min-w-[720px]">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase tracking-[0.08em] text-[10px]">
                  <th className="text-left font-semibold px-3 py-2">Month</th>
                  <th className="text-left font-semibold px-3 py-2">Status</th>
                  <th className="text-right font-semibold px-3 py-2">Meetings</th>
                  <th className="text-right font-semibold px-3 py-2">Timely MOM</th>
                  <th className="text-right font-semibold px-3 py-2">Meetings pts</th>
                  <th className="text-right font-semibold px-3 py-2">MOM pts</th>
                  <th className="text-right font-semibold px-3 py-2">Total score</th>
                  <th className="px-3 py-2" />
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
                  return (
                    <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{monthLabel(m)}</td>
                      <td className="px-3 py-2">{status}</td>
                      {r ? (
                        <>
                          <td className="px-3 py-2 text-right font-num">{r.nMeet}</td>
                          <td className="px-3 py-2 text-right font-num">{r.nMom}</td>
                          <td className="px-3 py-2 text-right font-num">{r.nMeet * 3}</td>
                          <td className="px-3 py-2 text-right font-num">{r.nMom * 2}</td>
                          <td className="px-3 py-2 text-right font-num">{score(r.nMeet, r.nMom)}</td>
                        </>
                      ) : (
                        <td colSpan={5} className="px-3 py-2 text-center text-slate-400">—</td>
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
              {logStats.done > 0 && (
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td className="px-3 py-2">Year to date</td>
                    <td className="px-3 py-2">{logStats.done} month{logStats.done > 1 ? "s" : ""}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.meet}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.mom}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.meet * 3}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.mom * 2}</td>
                    <td className="px-3 py-2 text-right font-num">{logStats.pts}</td>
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
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {[
              ["Meetings conducted", validation.values.nMeet],
              ["Timely MOM uploads", validation.values.nMom],
              ["Meetings points", validation.pm],
              ["Timely MOM points", validation.pu],
              ["Total score", validation.pt],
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
