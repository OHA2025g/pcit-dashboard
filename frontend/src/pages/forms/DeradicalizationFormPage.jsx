import { useCallback, useEffect, useMemo, useState } from "react";
import { Shield, Loader2, Trash2 } from "lucide-react";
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
  FORM_ID, NUM_FIELDS, EMPTY_NUMS, DESIGNATION_OPTIONS,
  loadRecords, saveRecords, recordKey, validateDeradicalization, fmtMeetingDate, meetingDateBounds,
} from "@/lib/deradicalizationForm";
import { buildSubmitTimestamps, clearDraft, loadDraft } from "@/lib/formDraft";
import { deleteFormSubmission, syncFormSubmission } from "@/lib/formCompliance";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useAssignedFormScope } from "@/hooks/useAssignedFormScope";
import { FormTimestampCells, FormTimestampFooterCells, FormTimestampHeaders } from "@/components/forms/FormTimestampColumns";

const Field = ({ label, id, hint, children, required = true, stretchLabel = false }) => (
  <div className={cn("min-w-0", stretchLabel && "h-full flex flex-col")}>
    <label
      htmlFor={id}
      className={cn(
        "block text-[13px] font-semibold text-slate-600 mb-1.5",
        stretchLabel && "flex-1",
      )}
    >
      {label}{required ? <span className="text-rose-600"> *</span> : null}
    </label>
    {children}
    {hint && <p className="mt-1 text-[13px] text-slate-500">{hint}</p>}
  </div>
);

const NumInput = ({ id, value, onChange, disabled, error, testId, min = 0 }) => (
  <Input
    id={id}
    type="number"
    min={min}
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

function fieldProgress(flags) {
  if (!flags.length) return 0;
  const done = flags.filter(Boolean).length;
  return Math.round((100 * done) / flags.length);
}

function draftIsEmpty(d) {
  const numsEmpty = Object.values(d?.nums || {}).every((v) => !String(v ?? "").trim());
  const extrasEmpty = !d?.mtg && !d?.off && !d?.mDate && !d?.mCount && !d?.oName && !d?.oDesig;
  return !d?.range && !d?.unit && !d?.month && !d?.entryDate && numsEmpty && extrasEmpty;
}

export default function DeradicalizationFormPage() {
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
  const [mtg, setMtg] = useState("");
  const [off, setOff] = useState("");
  const [mDate, setMDate] = useState("");
  const [mCount, setMCount] = useState("");
  const [oName, setOName] = useState("");
  const [oDesig, setODesig] = useState("");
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

  const noMtg = mtg === "No";
  const meetingOn = mtg === "Yes";
  const officerOn = !noMtg && off === "Yes";
  const dateBounds = useMemo(() => meetingDateBounds(month), [month]);

  useEffect(() => {
    let cancelled = false;
    setMetaLoading(true);
    api("get", "/meta", { params: { domain: "deradicalization" } })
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
    () => validateDeradicalization(nums, {
      range, unit, month, mtg, off, mDate, mCount, oName, oDesig,
    }),
    [nums, range, unit, month, mtg, off, mDate, mCount, oName, oDesig],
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
      !!mtg,
      // Dependent fields count only after the parent Yes/No is answered.
      mtg === "No" || (mtg === "Yes" && !!mDate && String(mCount).trim() !== ""),
      mtg === "No" || !!off,
      mtg === "No" || off === "No" || (off === "Yes" && !!String(oName).trim() && !!String(oDesig).trim()),
    ]),
    [range, unit, month, validation.values, mtg, off, mDate, mCount, oName, oDesig],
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
      setMtg(r.mtg || "");
      setOff(r.off === "N/A" ? "" : (r.off || ""));
      setMDate(r.mDate || "");
      setMCount(r.mCount != null && r.mCount !== "" ? String(r.mCount) : "");
      setOName(r.oName || "");
      setODesig(r.oDesig || "");
      setLocked(true);
      setEditingKey(null);
    } else {
      setNums(EMPTY_NUMS);
      setMtg("");
      setOff("");
      setMDate("");
      setMCount("");
      setOName("");
      setODesig("");
      setLocked(false);
      setEditingKey(null);
    }
    setEntryDate(ymFromDate(r?.date) || (nextMonth && nextMonth <= currentYm() ? nextMonth : ""));
  }, [records]);

  const draftSnapshot = useMemo(
    () => ({
      range, unit, month, entryDate, nums, mtg, off, mDate, mCount, oName, oDesig,
    }),
    [range, unit, month, entryDate, nums, mtg, off, mDate, mCount, oName, oDesig],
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
      setMtg(d.mtg || "");
      setOff(d.off || "");
      setMDate(d.mDate || "");
      setMCount(d.mCount ?? "");
      setOName(d.oName || "");
      setODesig(d.oDesig || "");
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
    setMtg("");
    setOff("");
    setMDate("");
    setMCount("");
    setOName("");
    setODesig("");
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

  const onMtgChange = (v) => {
    setMtg(v);
    if (v === "No") {
      setOff("");
      setMDate("");
      setMCount("");
      setOName("");
      setODesig("");
    }
  };

  const onOffChange = (v) => {
    setOff(v);
    if (v !== "Yes") {
      setOName("");
      setODesig("");
    }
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
    setMtg("");
    setOff("");
    setMDate("");
    setMCount("");
    setOName("");
    setODesig("");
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
    const {
      values, mtg: m, off: o, mDate: md, mCount: mc, oName: on, oDesig: od,
    } = validation;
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
        mtg: m,
        off: o,
        mDate: m === "Yes" ? md : "",
        mCount: m === "Yes" ? mc : null,
        oName: o === "Yes" ? on : "",
        oDesig: o === "Yes" ? od : "",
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
    let meetingsHeld = 0;
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m >= cur;
      if (!notDue) due += 1;
      if (r) {
        done += 1;
        if (r.mtg === "Yes") meetingsHeld += 1;
      }
    });
    return { due, done, meetingsHeld };
  }, [logMonths, records, unit]);

  const confirmRows = useMemo(() => {
    const rows = [
      ["Total authorised users", validation.values.gTotal],
      ["Used / accessed NATGRID this month", validation.values.gUsed],
      ["Did NOT access NATGRID this month", validation.values.gNotUsed],
      ["Not started using NATGRID till now", validation.values.gNotStarted],
      ["Monthly meeting conducted?", validation.mtg],
    ];
    if (validation.mtg === "Yes") {
      rows.push(
        ["Date of meeting", fmtMeetingDate(validation.mDate)],
        ["No. of attendees", validation.mCount],
      );
    }
    rows.push(["Senior officer attended", validation.off]);
    if (validation.off === "Yes") {
      rows.push(["Officer", `${validation.oName}, ${validation.oDesig}`]);
    }
    return rows;
  }, [validation]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-lg text-slate-500 mt-16 justify-center" data-testid="derad-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-24"
      data-testid="derad-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <Shield className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <div className="text-[13px] uppercase tracking-[0.16em] font-semibold text-teal-300/90">
              DISHA · Unit monthly data entry
            </div>
            <h1 className="font-display text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-tight mt-1">
              ATS – NATGRID &amp; ATC / ATB Meeting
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
          data-testid="derad-form-lock"
        >
          <p className="text-base text-slate-800">
            This month is already submitted, so the numbers are locked. Click <b>Edit</b> to change them, or pick another month.
          </p>
          <Button type="button" size="sm" className="text-sm rounded-sm bg-brand-chrome hover:bg-brand-chrome/90 shrink-0" onClick={onEdit} data-testid="derad-form-lock-edit">
            Edit
          </Button>
        </div>
      )}

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="derad-form-section-scope">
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
              data-testid="derad-form-status"
            >
              {statusLabel}
            </span>
            <span className="text-[13px] text-slate-500" data-testid="derad-form-progress">
              {progressPct}% complete
            </span>
          </div>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <Field label="Range" id="dr-range">
              <Select key={`range-${selectionKey}`} value={range || undefined} onValueChange={onRangeChange} disabled={scopeLocked}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="derad-form-range">
                  <SelectValue placeholder="Select range" />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {rangeOptions.map((r) => (
                    <SelectItem className="text-base" key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Unit" id="dr-unit">
              <Select key={`unit-${selectionKey}-${range || "none"}`} value={unit || undefined} onValueChange={onUnitChange} disabled={scopeLocked || !range}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="derad-form-unit">
                  <SelectValue placeholder={range ? "Select unit" : "Select range first"} />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {unitOptions.map((u) => (
                    <SelectItem className="text-base" key={u} value={u}>{u}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Month / Year" id="dr-date">
              <Input
                id="dr-date"
                type="month"
                max={currentYm()}
                value={ymFromDate(entryDate) || month}
                onChange={(e) => onDateChange(e.target.value)}
                className="text-lg md:text-base h-9 rounded-sm"
                data-testid="derad-form-month"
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

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="derad-form-section-natgrid">
        <div className="px-3 py-2.5 border-b border-slate-100">
          <h2 className="font-display text-base font-semibold text-brand-navy">2. NATGRID</h2>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
            <Field stretchLabel label="Total no. of authorised users" id="gTotal">
              <NumInput
                id="gTotal"
                value={nums.gTotal}
                onChange={(v) => setNum("gTotal", v)}
                disabled={locked}
                error={validation.bad.has("gTotal")}
                testId="derad-gTotal"
              />
            </Field>
            <Field stretchLabel label="Authorised users who used / accessed NATGRID this month" id="gUsed">
              <NumInput
                id="gUsed"
                value={nums.gUsed}
                onChange={(v) => setNum("gUsed", v)}
                disabled={locked}
                error={validation.bad.has("gUsed")}
                testId="derad-gUsed"
              />
            </Field>
            <Field stretchLabel label="Authorised users who did NOT access NATGRID this month" id="gNotUsed">
              <NumInput
                id="gNotUsed"
                value={nums.gNotUsed}
                onChange={(v) => setNum("gNotUsed", v)}
                disabled={locked}
                error={validation.bad.has("gNotUsed")}
                testId="derad-gNotUsed"
              />
            </Field>
            <Field stretchLabel label="Users who have not started using NATGRID facility till now" id="gNotStarted">
              <NumInput
                id="gNotStarted"
                value={nums.gNotStarted}
                onChange={(v) => setNum("gNotStarted", v)}
                disabled={locked}
                error={validation.bad.has("gNotStarted")}
                testId="derad-gNotStarted"
              />
            </Field>
          </div>
          <div className="mt-2 space-y-1" data-testid="derad-gMsg">
            {validation.errors.map((m) => (
              <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.warnings.map((m) => (
              <div key={m} className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="derad-form-section-meeting">
        <div className="px-3 py-2.5 border-b border-slate-100">
          <h2 className="font-display text-base font-semibold text-brand-navy">3. ATC / ATB Meeting</h2>
        </div>
        <div className="p-3 md:p-4 space-y-4">
          <div>
            <div className="text-[13px] font-semibold text-slate-600 mb-1.5">
              Monthly meeting conducted? <span className="text-rose-600">*</span>
            </div>
            <div className="flex flex-wrap gap-3 items-end">
              <YesNo name="Meeting conducted" value={mtg} onChange={onMtgChange} disabled={locked} testId="derad-mtg" />
              <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-[240px]", !meetingOn && "opacity-50")}>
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
                    data-testid="derad-mDate"
                  />
                </Field>
                <Field label="No. of attendees" id="mCount">
                  <NumInput
                    id="mCount"
                    value={mCount}
                    onChange={setMCount}
                    disabled={locked || !meetingOn}
                    error={validation.countBad}
                    testId="derad-mCount"
                    min={1}
                  />
                </Field>
              </div>
            </div>
          </div>

          <div className={cn(noMtg && "opacity-50")}>
            <div className="text-[13px] font-semibold text-slate-600 mb-1.5">
              Senior officer attended (Addl. SP / SP / IG) (DCP / Addl. CP / Jt. CP / CP) <span className="text-rose-600">*</span>
            </div>
            <div className="flex flex-wrap gap-3 items-end">
              <YesNo
                name="Senior officer attended"
                value={off}
                onChange={onOffChange}
                disabled={locked || noMtg}
                testId="derad-off"
              />
              <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-[240px]", !officerOn && "opacity-50")}>
                <Field label="Officer name" id="oName">
                  <Input
                    id="oName"
                    type="text"
                    autoComplete="off"
                    placeholder="Full name"
                    value={oName}
                    disabled={locked || !officerOn}
                    onChange={(e) => setOName(e.target.value)}
                    className="text-lg md:text-base h-9 rounded-sm"
                    data-testid="derad-oName"
                  />
                </Field>
                <Field label="Designation" id="oDesig">
                  <Input
                    id="oDesig"
                    type="text"
                    list="derad-desigs"
                    autoComplete="off"
                    placeholder="e.g. SP"
                    value={oDesig}
                    disabled={locked || !officerOn}
                    onChange={(e) => setODesig(e.target.value)}
                    className="text-lg md:text-base h-9 rounded-sm"
                    data-testid="derad-oDesig"
                  />
                  <datalist id="derad-desigs">
                    {DESIGNATION_OPTIONS.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </Field>
              </div>
            </div>
            <p className="mt-1 text-[13px] text-slate-500">
              {noMtg
                ? "Not needed: no meeting was conducted this month."
                : "Did an Addl. SP, SP, IG, DCP, Addl. CP, Jt. CP or CP attend the meeting?"}
            </p>
          </div>

          <div className="space-y-1" data-testid="derad-mMsg">
            {validation.meetingErrors.map((m) => (
              <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
            ))}
            {validation.meetingWarnings.map((m) => (
              <div key={m} className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="derad-form-section-log">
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
            <table className="w-full text-sm min-w-[1280px]">
              <thead>
                <tr className="bg-slate-50 text-slate-600 tracking-[0.02em] text-[13px]">
                  <th className="text-left font-semibold px-3 py-2">Month</th>
                  <th className="text-left font-semibold px-3 py-2">Status</th>
                  <FormTimestampHeaders />
                  <th className="text-right font-semibold px-3 py-2">Authorised users</th>
                  <th className="text-right font-semibold px-3 py-2">Used</th>
                  <th className="text-right font-semibold px-3 py-2">Not accessed</th>
                  <th className="text-right font-semibold px-3 py-2">Not started</th>
                  <th className="text-right font-semibold px-3 py-2">Meeting</th>
                  <th className="text-right font-semibold px-3 py-2">Date</th>
                  <th className="text-right font-semibold px-3 py-2">Attendees</th>
                  <th className="text-right font-semibold px-3 py-2">Senior officer</th>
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
                  const officerLabel = r?.off === "Yes"
                    ? `${r.oName || ""}${r.oDesig ? `, ${r.oDesig}` : ""}`
                    : (r?.off || "—");
                  return (
                    <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{monthLabel(m)}</td>
                      <td className="px-3 py-2">{status}</td>
                      <FormTimestampCells record={r} draftAutoSavedAt={draftTimes[rowKey]} />
                      {r ? (
                        <>
                          <td className="px-3 py-2 text-right font-num">{r.gTotal ?? "—"}</td>
                          <td className="px-3 py-2 text-right font-num">{r.gUsed ?? "—"}</td>
                          <td className="px-3 py-2 text-right font-num">{r.gNotUsed ?? "—"}</td>
                          <td className="px-3 py-2 text-right font-num">{r.gNotStarted ?? "—"}</td>
                          <td className="px-3 py-2 text-right">{r.mtg}</td>
                          <td className="px-3 py-2 text-right font-num">{r.mtg === "Yes" ? fmtMeetingDate(r.mDate) : "—"}</td>
                          <td className="px-3 py-2 text-right font-num">{r.mtg === "Yes" ? (r.mCount ?? "—") : "—"}</td>
                          <td className="px-3 py-2 text-right">{officerLabel}</td>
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
                              className={cn("h-7 rounded-sm text-sm", !r && "bg-brand-chrome hover:bg-brand-chrome/90")}
                              onClick={() => {
                                setMonth(m);
                                setEntryDate(m);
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
              {logStats.done > 0 && (
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2">{logStats.done} month{logStats.done > 1 ? "s" : ""}</td>
                    <FormTimestampFooterCells />
                    <td className="px-3 py-2 text-right" />
                    <td className="px-3 py-2 text-right" />
                    <td className="px-3 py-2 text-right" />
                    <td className="px-3 py-2 text-right" />
                    <td className="px-3 py-2 text-right">{logStats.meetingsHeld} of {logStats.done} held</td>
                    <td className="px-3 py-2 text-right" />
                    <td className="px-3 py-2 text-right" />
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
        data-testid="derad-form-action-bar"
      >
        <div className="w-[90%] mx-auto flex flex-wrap items-center gap-2">
          <p className="text-[14px] text-slate-500 flex-1 min-w-[12rem]" data-testid="derad-form-note">
            {noteText}
          </p>
          <Button type="button" variant="ghost" className="text-base rounded-sm h-9" disabled={locked} onClick={onClear} data-testid="derad-form-clear">
            Clear
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-base rounded-sm h-9"
            disabled={!(existing && locked) || editingKey === recKey}
            onClick={onEdit}
            data-testid="derad-form-edit"
          >
            Edit
          </Button>
          <Button
            type="button"
            className="text-base rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
            disabled={locked}
            onClick={onSubmitClick}
            data-testid="derad-form-submit"
          >
            {existing ? "Resubmit" : "Submit"}
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="rounded-sm sm:max-w-md" data-testid="derad-form-confirm">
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
            <Button type="button" className="text-base rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit} data-testid="derad-form-confirm-yes">
              Confirm &amp; submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
