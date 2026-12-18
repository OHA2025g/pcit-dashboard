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
  SAMPLE_RANGES, previousYm, currentYm, monthLabel, yearOf, monthsInYear, rangesFromMeta,
  ymFromDate, dateLabel,
} from "@/lib/convictionForm";
import {
  FORM_ID, loadRecords, saveRecords, recordKey, validateAntiNarcotics, score,
  fmtMeetingDate, meetingDateBounds, uploadDateOptions,
} from "@/lib/antinarcoticsForm";
import { buildSubmitTimestamps, clearDraft, loadDraft } from "@/lib/formDraft";
import { deleteFormSubmission, syncFormSubmission } from "@/lib/formCompliance";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useAssignedFormScope } from "@/hooks/useAssignedFormScope";
import { FormTimestampCells, FormTimestampFooterCells, FormTimestampHeaders } from "@/components/forms/FormTimestampColumns";

const Field = ({ label, id, hint, children, required = true }) => (
  <div className="min-w-0">
    <label htmlFor={id} className="block text-[13px] font-semibold text-slate-600 mb-1.5">
      {label}{required ? <span className="text-rose-600"> *</span> : null}
    </label>
    {children}
    {hint && <p className="mt-1 text-[13px] text-slate-500">{hint}</p>}
  </div>
);

const YesNo = ({ name, value, onChange, disabled, testId }) => (
  <div
    className="inline-flex h-9 items-center rounded-sm border border-brand-navy/40 bg-white overflow-hidden shrink-0"
    role="radiogroup"
    aria-label={name}
    data-testid={testId}
  >
    {["Yes", "No"].map((opt) => {
      const on = value === opt;
      return (
        <button
          key={opt}
          type="button"
          role="radio"
          aria-checked={on}
          disabled={disabled}
          onClick={() => onChange(opt)}
          className={cn(
            "h-9 min-w-[72px] px-4 text-base font-semibold transition-colors",
            on ? "bg-brand-chrome text-white" : "text-brand-navy hover:bg-slate-50",
            disabled && "opacity-45 cursor-not-allowed",
          )}
        >
          {opt}
        </button>
      );
    })}
  </div>
);

const StatBox = ({ label, value, highlight = false, testId }) => (
  <div
    className={cn(
      "rounded-sm border px-3 py-2",
      highlight ? "border-brand-navy/30 bg-sky-50" : "border-slate-200 bg-slate-50",
    )}
    data-testid={testId}
  >
    <div className="text-[13px] font-semibold text-slate-600">{label}</div>
    <div className="font-num text-xl font-bold text-brand-navy mt-0.5 leading-tight">{value ?? "—"}</div>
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
    && !d?.mtg
    && !d?.mom
    && !d?.mDate
    && !d?.uDate
  );
}

export default function AntiNarcoticsFormPage() {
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
  const [mtg, setMtg] = useState("");
  const [mDate, setMDate] = useState("");
  const [mom, setMom] = useState("");
  const [uDate, setUDate] = useState("");
  const [locked, setLocked] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [records, setRecords] = useState({});
  const [yearMode, setYearMode] = useState("FY");
  const [year, setYear] = useState(() => yearOf(previousYm(), "FY"));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selectionKey, setSelectionKey] = useState(0);
  const { scopeLocked } = useAssignedFormScope(me, { setRange, setUnit });

  const maxMonth = currentYm();
  const noMtg = mtg === "No";
  const meetingOn = mtg === "Yes";
  const momOn = meetingOn && mom === "Yes";
  const dateBounds = useMemo(() => meetingDateBounds(month), [month]);
  const uploadOpts = useMemo(
    () => (meetingOn && mDate && mDate.startsWith(month || "") ? uploadDateOptions(mDate) : []),
    [meetingOn, mDate, month],
  );

  useEffect(() => {
    if (!userId) return;
    setRecords(loadRecords(userId));
  }, [userId]);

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
    () => validateAntiNarcotics({ range, unit, month, mtg, mDate, mom, uDate }),
    [range, unit, month, mtg, mDate, mom, uDate],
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
      !!mtg,
      // Dependent fields count only after the parent Yes/No is answered.
      mtg === "No" || (mtg === "Yes" && !!mDate),
      mtg === "No" || !!mom,
      mtg === "No" || mom === "No" || (mom === "Yes" && !!uDate),
    ]),
    [range, unit, month, mtg, mDate, mom, uDate],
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
      setMtg(r.mtg || "");
      setMom(r.mom === "N/A" ? "" : (r.mom || ""));
      setMDate(r.mDate || "");
      setUDate(r.uDate || "");
      setLocked(true);
      setEditingKey(null);
    } else {
      setMtg("");
      setMom("");
      setMDate("");
      setUDate("");
      setLocked(false);
      setEditingKey(null);
    }
    setEntryDate(ymFromDate(r?.date) || (nextMonth && nextMonth <= currentYm() ? nextMonth : ""));
  }, [records]);

  const draftSnapshot = useMemo(
    () => ({ range, unit, month, entryDate, mtg, mDate, mom, uDate }),
    [range, unit, month, entryDate, mtg, mDate, mom, uDate],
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
      setMtg(d.mtg || "");
      setMom(d.mom || "");
      setMDate(d.mDate || "");
      setUDate(d.uDate || "");
      setLocked(false);
      setEditingKey(null);
    },
  });

  useEffect(() => {
    if (month) setYear(yearOf(month, yearMode));
  }, [month, yearMode]);

  // Drop upload date if meeting date changes and the prior choice is no longer allowed.
  useEffect(() => {
    if (!uDate) return;
    if (!uploadOpts.some((o) => o.value === uDate)) setUDate("");
  }, [uploadOpts, uDate]);

  const onRangeChange = (v) => {
    if (scopeLocked) return;
    setRange(v);
    setUnit("");
    setMtg("");
    setMom("");
    setMDate("");
    setUDate("");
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

  const onMtgChange = (v) => {
    setMtg(v);
    if (v === "No") {
      setMom("");
      setMDate("");
      setUDate("");
    }
  };

  const onMomChange = (v) => {
    setMom(v);
    if (v !== "Yes") setUDate("");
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
    setMtg("");
    setMom("");
    setMDate("");
    setUDate("");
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
    const { mtg: m, mDate: md, mom: mo, uDate: ud, pm, pu, pt } = validation;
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
        mtg: m,
        mDate: md,
        mom: mo,
        uDate: ud,
        pm,
        pu,
        pt,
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
    let meetingsHeld = 0;
    let timelyMom = 0;
    let meetPts = 0;
    let momPts = 0;
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m >= cur;
      if (!notDue) due += 1;
      if (r) {
        done += 1;
        if (r.mtg === "Yes") {
          meetingsHeld += 1;
          meetPts += 3;
        }
        if (r.mom === "Yes") {
          timelyMom += 1;
          momPts += 2;
        }
      }
    });
    return { due, done, meetingsHeld, timelyMom, meetPts, momPts, totalPts: meetPts + momPts };
  }, [logMonths, records, unit]);

  const confirmRows = useMemo(() => {
    const rows = [["Monthly meeting conducted?", validation.mtg]];
    if (validation.mtg === "Yes") {
      rows.push(
        ["Date of meeting", fmtMeetingDate(validation.mDate)],
        ["Minutes of Meeting uploaded within 3 days?", validation.mom],
      );
    }
    if (validation.mom === "Yes") {
      rows.push(["Date of upload of Minutes of Meeting", fmtMeetingDate(validation.uDate)]);
    }
    rows.push(
      ["Meeting score", validation.pm],
      ["Minutes of Meeting score", validation.pu],
      ["Total score", validation.pt],
    );
    return rows;
  }, [validation]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-lg text-slate-500 mt-16 justify-center" data-testid="antinarcotics-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-24"
      data-testid="antinarcotics-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <Pill className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <div className="text-[13px] uppercase tracking-[0.16em] font-semibold text-teal-300/90">
              DISHA · Unit monthly data entry
            </div>
            <h1 className="font-display text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-tight mt-1">
              Anti-Narcotics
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
          data-testid="antinarcotics-form-lock"
        >
          <p className="text-base text-slate-800">
            This month is already submitted, so the numbers are locked. Click <b>Edit</b> to change them, or pick another month.
          </p>
          <Button type="button" size="sm" className="text-sm rounded-sm bg-brand-chrome hover:bg-brand-chrome/90 shrink-0" onClick={onEdit} data-testid="antinarcotics-form-lock-edit">
            Edit
          </Button>
        </div>
      )}

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="antinarcotics-form-section-scope">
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
              data-testid="antinarcotics-form-status"
            >
              {statusLabel}
            </span>
            <span className="text-[13px] text-slate-500" data-testid="antinarcotics-form-progress">
              {progressPct}% complete
            </span>
          </div>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <Field label="Range" id="an-range">
              <Select key={`range-${selectionKey}`} value={range || undefined} onValueChange={onRangeChange} disabled={scopeLocked}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="antinarcotics-form-range">
                  <SelectValue placeholder="Select range" />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {rangeOptions.map((r) => (
                    <SelectItem className="text-base" key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Unit" id="an-unit">
              <Select key={`unit-${selectionKey}-${range || "none"}`} value={unit || undefined} onValueChange={onUnitChange} disabled={scopeLocked || !range}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="antinarcotics-form-unit">
                  <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {unitOptions.map((u) => (
                    <SelectItem className="text-base" key={u} value={u}>{u}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Month / Year" id="an-date">
              <Input
                id="an-date"
                type="month"
                max={currentYm()}
                value={ymFromDate(entryDate) || month}
                onChange={(e) => onDateChange(e.target.value)}
                className="text-lg md:text-base h-9 rounded-sm"
                data-testid="antinarcotics-form-month"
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

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="antinarcotics-form-section-ncord">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-brand-navy">2. NCORD Meetings</h2>
          <span className="text-[13px] text-slate-500">National Narcotics Coordination</span>
        </div>
        <div className="p-3 md:p-4 space-y-4">
          <div>
            <div className="text-[13px] font-semibold text-slate-600 mb-1.5">
              Monthly meeting conducted? <span className="text-rose-600">*</span>
            </div>
            <div className="flex flex-wrap gap-3 items-end">
              <YesNo name="Meeting conducted" value={mtg} onChange={onMtgChange} disabled={locked} testId="antinarcotics-mtg" />
              <div className={cn("flex-1 min-w-[220px] max-w-sm", !meetingOn && "opacity-50")}>
                <Field label="Date of meeting" id="mDate">
                  <Input
                    id="mDate"
                    type="date"
                    min={dateBounds.min}
                    max={dateBounds.max}
                    value={mDate}
                    disabled={locked || !meetingOn}
                    onChange={(e) => setMDate(e.target.value)}
                    className={cn("text-lg md:text-base h-9 rounded-sm", validation.dateBad && "border-rose-500")}
                    data-testid="antinarcotics-mDate"
                  />
                </Field>
              </div>
            </div>
          </div>

          <div className={cn(!meetingOn && "opacity-50")}>
            <div className="text-[13px] font-semibold text-slate-600 mb-1.5">
              Whether Minutes of Meeting uploaded within 3 days (timely)? <span className="text-rose-600">*</span>
            </div>
            <div className="flex flex-wrap gap-3 items-end">
              <YesNo
                name="Minutes uploaded timely"
                value={mom}
                onChange={onMomChange}
                disabled={locked || !meetingOn}
                testId="antinarcotics-mom"
              />
              <div className={cn("flex-1 min-w-[220px] max-w-sm", !momOn && "opacity-50")}>
                <Field label="Date of upload of Minutes of Meeting" id="uDate">
                  <Select
                    key={`upload-${selectionKey}-${mDate || "none"}`}
                    value={uDate || undefined}
                    onValueChange={setUDate}
                    disabled={locked || !momOn || !uploadOpts.length}
                  >
                    <SelectTrigger className="text-base h-9 rounded-sm" data-testid="antinarcotics-uDate">
                      <SelectValue placeholder={mDate ? "Select date" : "Select date of meeting first"} />
                    </SelectTrigger>
                    <SelectContent className="rounded-sm">
                      {uploadOpts.map((o) => (
                        <SelectItem className="text-base" key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </div>
            <p className="mt-1 text-[13px] text-slate-500">
              {noMtg
                ? "Not needed: no meeting was conducted this month."
                : "Only the date of meeting and the next 3 days can be chosen."}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <StatBox label="Meeting score" value={validation.pm} testId="antinarcotics-pMeet" />
            <StatBox label="Minutes of Meeting score" value={validation.pu} testId="antinarcotics-pMom" />
            <StatBox label="Total score" value={validation.pt} highlight testId="antinarcotics-pTot" />
          </div>
          <p className="text-[13px] text-slate-500">
            Meeting score = 3 if the monthly meeting was conducted. Minutes of Meeting score = 2 if the Minutes of Meeting were uploaded within 3 days. Total score = Meeting score + Minutes of Meeting score (maximum 5 a month).
          </p>
          <div className="space-y-1" data-testid="antinarcotics-form-ncord-msg">
            {validation.errors.map((m) => (
              <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.warnings.map((m) => (
              <div key={m} className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="antinarcotics-form-section-log">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-brand-navy">Submitted Months</h2>
            <p className="text-[13px] text-slate-500 mt-0.5" data-testid="antinarcotics-form-log-sub">
              {unit ? `${unit}, ${range}` : "Select range and unit"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-8 items-center rounded-sm border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                className={cn("h-7 px-2.5 rounded-sm text-sm", yearMode === "FY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600")}
                onClick={() => setYearMode("FY")}
                data-testid="antinarcotics-form-fy"
              >
                Financial year
              </button>
              <button
                type="button"
                className={cn("h-7 px-2.5 rounded-sm text-sm", yearMode === "CY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600")}
                onClick={() => setYearMode("CY")}
                data-testid="antinarcotics-form-cy"
              >
                Calendar year
              </button>
            </div>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-8 w-[140px] rounded-sm text-sm" data-testid="antinarcotics-form-year">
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
              <span className="text-[13px] text-slate-500" data-testid="antinarcotics-form-count">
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
            <table className="w-full text-sm min-w-[1280px]">
              <thead>
                <tr className="bg-slate-50 text-slate-600 tracking-[0.02em] text-[13px]">
                  <th className="text-left font-semibold px-3 py-2">Month</th>
                  <th className="text-left font-semibold px-3 py-2">Status</th>
                  <FormTimestampHeaders />
                  <th className="text-right font-semibold px-2 py-2">Meeting conducted</th>
                  <th className="text-right font-semibold px-2 py-2">Date of meeting</th>
                  <th className="text-right font-semibold px-2 py-2">Minutes of Meeting within 3 days</th>
                  <th className="text-right font-semibold px-2 py-2">Date of upload of Minutes of Meeting</th>
                  <th className="text-right font-semibold px-2 py-2">Meeting score</th>
                  <th className="text-right font-semibold px-2 py-2">Minutes of Meeting score</th>
                  <th className="text-right font-semibold px-2 py-2">Total score</th>
                  <th className="px-3 py-2" />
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
                  return (
                    <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap sticky left-0 bg-inherit">{monthLabel(m)}</td>
                      <td className="px-3 py-2">{status}</td>
                      <FormTimestampCells record={r} draftAutoSavedAt={draftTimes[rowKey]} />
                      {r ? (
                        <>
                          <td className="px-2 py-2 text-right">{r.mtg}</td>
                          <td className="px-2 py-2 text-right font-num">{r.mtg === "Yes" ? fmtMeetingDate(r.mDate) : "—"}</td>
                          <td className="px-2 py-2 text-right">{r.mom}</td>
                          <td className="px-2 py-2 text-right font-num">{r.mom === "Yes" ? fmtMeetingDate(r.uDate) : "—"}</td>
                          <td className="px-2 py-2 text-right font-num">{r.mtg === "Yes" ? 3 : 0}</td>
                          <td className="px-2 py-2 text-right font-num">{r.mom === "Yes" ? 2 : 0}</td>
                          <td className="px-2 py-2 text-right font-num">{score(r.mtg, r.mom)}</td>
                        </>
                      ) : (
                        <td colSpan={7} className="px-3 py-2 text-center text-slate-400">—</td>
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
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2">{logStats.done} month{logStats.done > 1 ? "s" : ""}</td>
                    <FormTimestampFooterCells />
                    <td className="px-2 py-2 text-right">{logStats.meetingsHeld} of {logStats.done} held</td>
                    <td className="px-2 py-2 text-right" />
                    <td className="px-2 py-2 text-right">{logStats.timelyMom} timely</td>
                    <td className="px-2 py-2 text-right" />
                    <td className="px-2 py-2 text-right font-num">{logStats.meetPts}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.momPts}</td>
                    <td className="px-2 py-2 text-right font-num">{logStats.totalPts}</td>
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
        data-testid="antinarcotics-form-action-bar"
      >
        <div className="w-[90%] mx-auto flex flex-wrap items-center gap-2">
          <p className="text-[14px] text-slate-500 flex-1 min-w-[12rem]" data-testid="antinarcotics-form-note">
            {noteText}
          </p>
          <Button type="button" variant="ghost" className="text-base rounded-sm h-9" disabled={locked} onClick={onClear} data-testid="antinarcotics-form-clear">
            Clear
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-base rounded-sm h-9"
            disabled={!(existing && locked) || editingKey === recKey}
            onClick={onEdit}
            data-testid="antinarcotics-form-edit"
          >
            Edit
          </Button>
          <Button
            type="button"
            className="text-base rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
            disabled={locked}
            onClick={onSubmitClick}
            data-testid="antinarcotics-form-submit"
          >
            {existing ? "Resubmit" : "Submit"}
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="rounded-sm sm:max-w-md" data-testid="antinarcotics-form-confirm">
          <DialogHeader>
            <DialogTitle className="text-xl">Confirm submission</DialogTitle>
            <DialogDescription className="text-base">
              {range} · {unit} · {dateLabel(entryDate || month)}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-base">
            {confirmRows.map(([k, v]) => (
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
            <Button type="button" className="text-base rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit} data-testid="antinarcotics-form-confirm-yes">
              Confirm &amp; submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
