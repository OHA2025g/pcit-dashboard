import { useCallback, useEffect, useMemo, useState } from "react";
import { MessageSquare, Loader2, Trash2, Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useApi, useMe, errMsg } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  SAMPLE_RANGES, currentYm, monthLabel, yearOf, monthsInYear, rangesFromMeta,
  ymFromDate, dateLabel,
} from "@/lib/convictionForm";
import {
  FORM_ID, FORM_PATH, EMPTY_FEEDBACK, MEETING_TYPES, loadRecords, saveRecords, recordKey, validateFeedback,
} from "@/lib/meetingTrainingFeedbackForm";
import { buildSubmitTimestamps, clearDraft, loadDraft } from "@/lib/formDraft";
import { deleteFormSubmission, fetchUnitFormRecords, syncFormSubmission } from "@/lib/formCompliance";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useAssignedFormScope } from "@/hooks/useAssignedFormScope";
import FormScopePickers from "@/components/forms/FormScopePickers";
import { FormTimestampCells, FormTimestampFooterCells, FormTimestampHeaders } from "@/components/forms/FormTimestampColumns";

const Field = ({ label, id, children, required = true, hint }) => (
  <div className="min-w-0">
    <label htmlFor={id} className="block text-[15px] font-semibold text-slate-600 mb-1.5">
      {label}{required ? <span className="text-rose-600"> *</span> : null}
    </label>
    {children}
    {hint ? <p className="mt-1 text-[15px] text-slate-500">{hint}</p> : null}
  </div>
);

const YesNo = ({ name, value, onChange, disabled, testId }) => (
  <div className="inline-flex h-10 items-center rounded-sm border border-brand-navy/40 bg-white overflow-hidden shrink-0" role="radiogroup" aria-label={name} data-testid={testId}>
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
            "h-10 min-w-[72px] px-4 text-lg font-semibold transition-colors",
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

const Rating = ({ value, onChange, disabled, testId }) => (
  <div className="flex flex-wrap gap-1.5" data-testid={testId}>
    {[1, 2, 3, 4, 5].map((n) => {
      const on = String(value) === String(n);
      return (
        <button
          key={n}
          type="button"
          disabled={disabled}
          onClick={() => onChange(String(n))}
          className={cn(
            "h-10 w-10 rounded-sm border text-lg font-semibold",
            on ? "bg-brand-chrome text-white border-brand-chrome" : "border-slate-200 text-brand-navy hover:bg-slate-50",
            disabled && "opacity-45 cursor-not-allowed",
          )}
        >
          {n}
        </button>
      );
    })}
  </div>
);

function draftIsEmpty(d) {
  return !d?.range && !d?.unit && !d?.month && Object.values(d?.fields || {}).every((v) => !String(v ?? "").trim());
}

export default function MeetingTrainingFeedbackFormPage() {
  const api = useApi();
  const { me } = useMe();
  const userId = me?.user_id;
  const isAdmin = me?.role === "admin";
  const [rangeMap, setRangeMap] = useState(SAMPLE_RANGES);
  const [metaLoading, setMetaLoading] = useState(true);
  const { scopeLocked, range, unit, setRange, setUnit } = useAssignedFormScope(me);
  const [month, setMonth] = useState(() => currentYm());
  const [entryDate, setEntryDate] = useState(() => currentYm());
  const [fields, setFields] = useState(EMPTY_FEEDBACK);
  const [locked, setLocked] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [records, setRecords] = useState({});
  const [yearMode, setYearMode] = useState("FY");
  const [year, setYear] = useState(() => yearOf(currentYm(), "FY"));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selectionKey, setSelectionKey] = useState(0);

  const maxMonth = currentYm();
  const meetingOn = fields.meetingConducted === "Yes";
  const trainingOn = fields.trainingConducted === "Yes";

  useEffect(() => {
    if (!userId || !unit) {
      setRecords({});
      return undefined;
    }
    let cancelled = false;
    fetchUnitFormRecords(api, {
      formId: FORM_ID,
      unit,
      range,
      userId,
      loadRecords,
      saveRecords,
      canMigrate: me?.role === "unit_editor",
    })
      .then((recs) => { if (!cancelled) setRecords(recs); })
      .catch((e) => { if (!cancelled) toast.error(errMsg(e) || "Could not load submitted months"); });
    return () => { cancelled = true; };
  }, [api, userId, unit, range, me?.role]);

  useEffect(() => {
    let cancelled = false;
    setMetaLoading(true);
    api("get", "/meta", { params: { domain: "conviction" } })
      .then((meta) => {
        if (cancelled) return;
        const mapped = rangesFromMeta(meta);
        if (mapped) setRangeMap(mapped);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setMetaLoading(false); });
    return () => { cancelled = true; };
  }, [api]);

  const rangeOptions = useMemo(() => Object.keys(rangeMap).sort((a, b) => a.localeCompare(b)), [rangeMap]);
  const unitOptions = useMemo(() => (range ? (rangeMap[range] || []) : []), [range, rangeMap]);
  const recKey = recordKey(unit, month);
  const existing = recKey ? records[recKey] : null;
  const validation = useMemo(() => validateFeedback(fields, { range, unit, month }), [fields, range, unit, month]);

  const setField = (key, value) => setFields((prev) => ({ ...prev, [key]: value }));

  const loadMonth = useCallback((nextUnit, nextMonth, recs = records) => {
    const k = recordKey(nextUnit, nextMonth);
    const r = k ? recs[k] : null;
    if (r) {
      const next = { ...EMPTY_FEEDBACK };
      Object.keys(EMPTY_FEEDBACK).forEach((f) => { next[f] = r[f] ?? ""; });
      setFields(next);
      setLocked(true);
      setEditingKey(null);
    } else {
      setFields(EMPTY_FEEDBACK);
      setLocked(false);
      setEditingKey(null);
    }
    setEntryDate(ymFromDate(r?.date) || (nextMonth && nextMonth <= currentYm() ? nextMonth : ""));
  }, [records]);

  useEffect(() => {
    if (!userId || !unit || !month) return;
    loadMonth(unit, month);
  }, [userId, unit, month, loadMonth]);

  const draftSnapshot = useMemo(
    () => ({ range, unit, month, entryDate, fields }),
    [range, unit, month, entryDate, fields],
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
      const k = recordKey(u, ymVal);
      if (k && records[k]) {
        clearDraft(FORM_ID, userId, u, ymVal);
        setRange(d.range || "");
        setUnit(u);
        setMonth(ymVal);
        loadMonth(u, ymVal, records);
        return;
      }
      setRange(d.range || "");
      setUnit(u);
      setMonth(ymVal);
      setEntryDate(ymFromDate(d.entryDate) || d.month || "");
      setFields({ ...EMPTY_FEEDBACK, ...(d.fields || {}) });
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
    setFields(EMPTY_FEEDBACK);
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

  const onClear = () => {
    if (locked) return;
    clearUserDraft("", "");
    if (!scopeLocked) {
      setRange("");
      setUnit("");
    }
    const ymNow = currentYm();
    setMonth(ymNow);
    setEntryDate(ymNow);
    setFields(EMPTY_FEEDBACK);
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
      toast.error(validation.errors[0] || "Please fill all required fields.");
      return;
    }
    setConfirmOpen(true);
  };

  const onConfirmSubmit = async () => {
    const k = recordKey(unit, month);
    const was = !!records[k];
    const draft = loadDraft(FORM_ID, userId);
    const stamps = buildSubmitTimestamps(records[k], draft?.autoSavedAt || draft?.savedAt || draftTimes[k]);
    const next = {
      ...records,
      [k]: { range, unit, month, date: entryDate, ...fields, ...stamps },
    };
    setRecords(next);
    saveRecords(next, userId);
    clearUserDraft(unit, month);
    setConfirmOpen(false);
    setEditingKey(null);
    setLocked(true);
    toast.success(was ? "Feedback updated." : "Feedback submitted.");
    const synced = await syncFormSubmission(api, { formId: FORM_ID, unit, range, month, payload: next[k] });
    if (!synced) toast.error("Saved locally, but server sync failed.");
  };

  const onDeleteEntry = async (m) => {
    if (!isAdmin) return;
    const k = recordKey(unit, m);
    if (!k || !records[k]) return;
    if (!window.confirm(`Delete the feedback for ${monthLabel(m)}? This cannot be undone.`)) return;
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

  const yearOptions = useMemo(() => {
    const now = new Date();
    const last = now.getFullYear() - (yearMode === "FY" && now.getMonth() < 3 ? 1 : 0);
    const opts = [];
    for (let y = last; y >= 2024; y -= 1) opts.push(y);
    return opts;
  }, [yearMode]);

  const logMonths = useMemo(() => (unit ? monthsInYear(year, yearMode) : []), [unit, year, yearMode]);
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}${FORM_PATH}` : FORM_PATH;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Feedback form link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  };

  if (!me) {
    return <div className="flex items-center gap-2 text-slate-500 mt-20 justify-center"><Loader2 className="h-5 w-5 animate-spin" />Loading…</div>;
  }

  return (
    <div className="mt-4 space-y-4 pb-24" data-testid="meeting-training-feedback-page">
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <MessageSquare className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
            <div>
              <h1 className="font-display text-base sm:text-lg lg:text-xl font-bold tracking-tight leading-tight">
                Meeting & Training Feedback
              </h1>
              <p className="text-slate-400 mt-1 max-w-2xl text-[11px] md:text-xs leading-snug">
                Separate monthly feedback return for meetings and training conducted by the unit.
              </p>
            </div>
          </div>
          <Button type="button" variant="outline" className="rounded-sm h-9 bg-white/10 border-white/20 text-white hover:bg-white/20" onClick={copyLink} data-testid="feedback-copy-link">
            <Link2 className="h-4 w-4 mr-1.5" />Copy form link
          </Button>
        </div>
      </div>

      {locked && existing && (
        <div className="rounded-sm border border-emerald-100 bg-emerald-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[15px] text-emerald-900">This month is submitted. Use Edit to change it.</p>
          <Button type="button" size="sm" className="rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onEdit}>Edit</Button>
        </div>
      )}

      <section className="surface-panel rounded-sm overflow-hidden">
        <div className="px-3 py-2.5 border-b border-slate-100">
          <h2 className="font-display text-lg font-semibold text-brand-navy">1. Range, Unit and Month</h2>
        </div>
        <div className="p-3 md:p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FormScopePickers
            scopeLocked={scopeLocked}
            range={range}
            unit={unit}
            rangeOptions={rangeOptions}
            unitOptions={unitOptions}
            onRangeChange={onRangeChange}
            onUnitChange={onUnitChange}
            selectionKey={selectionKey}
            rangeId="fb-range"
            unitId="fb-unit"
            rangeTestId="feedback-range"
            unitTestId="feedback-unit"
          />
          <Field label="Month / Year" id="fb-month">
            <Input id="fb-month" type="month" max={maxMonth} value={ymFromDate(entryDate) || month} onChange={(e) => onDateChange(e.target.value)} className="text-lg h-10 rounded-sm" data-testid="feedback-month" />
          </Field>
        </div>
        {metaLoading ? <p className="px-4 pb-3 text-sm text-slate-500">Loading units…</p> : null}
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="feedback-meeting-section">
        <div className="px-3 py-2.5 border-b border-slate-100">
          <h2 className="font-display text-lg font-semibold text-brand-navy">2. Meeting conducted</h2>
        </div>
        <div className="p-3 md:p-4 space-y-4">
          <div>
            <div className="text-[15px] font-semibold text-slate-600 mb-1.5">Meeting conducted this month? <span className="text-rose-600">*</span></div>
            <YesNo name="Meeting conducted" value={fields.meetingConducted} onChange={(v) => setField("meetingConducted", v)} disabled={locked} testId="feedback-meeting-conducted" />
          </div>
          {fields.meetingConducted === "No" && (
            <Field label="Reason meeting was not conducted" id="fb-mtg-reason">
              <Textarea id="fb-mtg-reason" value={fields.meetingNotHeldReason} disabled={locked} onChange={(e) => setField("meetingNotHeldReason", e.target.value)} className="rounded-sm min-h-[80px]" />
            </Field>
          )}
          {meetingOn && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Date of meeting" id="fb-mtg-date">
                <Input id="fb-mtg-date" type="date" value={fields.meetingDate} disabled={locked} onChange={(e) => setField("meetingDate", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Meeting type" id="fb-mtg-type">
                <Select value={fields.meetingType || undefined} onValueChange={(v) => setField("meetingType", v)} disabled={locked}>
                  <SelectTrigger className="h-10 rounded-sm"><SelectValue placeholder="Select type" /></SelectTrigger>
                  <SelectContent>{MEETING_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Topic / agenda" id="fb-mtg-topic">
                <Input id="fb-mtg-topic" value={fields.meetingTopic} disabled={locked} onChange={(e) => setField("meetingTopic", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Chair / presiding officer" id="fb-mtg-chair">
                <Input id="fb-mtg-chair" value={fields.meetingChair} disabled={locked} onChange={(e) => setField("meetingChair", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Venue" id="fb-mtg-venue" required={false}>
                <Input id="fb-mtg-venue" value={fields.meetingVenue} disabled={locked} onChange={(e) => setField("meetingVenue", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="No. of attendees" id="fb-mtg-att">
                <Input id="fb-mtg-att" type="number" min={0} value={fields.meetingAttendees} disabled={locked} onChange={(e) => setField("meetingAttendees", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Overall meeting rating (1–5)" id="fb-mtg-rating">
                  <Rating value={fields.meetingRating} onChange={(v) => setField("meetingRating", v)} disabled={locked} testId="feedback-meeting-rating" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Feedback — what went well" id="fb-mtg-well">
                  <Textarea id="fb-mtg-well" value={fields.meetingWentWell} disabled={locked} onChange={(e) => setField("meetingWentWell", e.target.value)} className="rounded-sm min-h-[80px]" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Suggestions for improvement" id="fb-mtg-sug" required={false}>
                  <Textarea id="fb-mtg-sug" value={fields.meetingSuggestions} disabled={locked} onChange={(e) => setField("meetingSuggestions", e.target.value)} className="rounded-sm min-h-[80px]" />
                </Field>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="feedback-training-section">
        <div className="px-3 py-2.5 border-b border-slate-100">
          <h2 className="font-display text-lg font-semibold text-brand-navy">3. Training conducted</h2>
        </div>
        <div className="p-3 md:p-4 space-y-4">
          <div>
            <div className="text-[15px] font-semibold text-slate-600 mb-1.5">Training conducted this month? <span className="text-rose-600">*</span></div>
            <YesNo name="Training conducted" value={fields.trainingConducted} onChange={(v) => setField("trainingConducted", v)} disabled={locked} testId="feedback-training-conducted" />
          </div>
          {fields.trainingConducted === "No" && (
            <Field label="Reason training was not conducted" id="fb-trn-reason">
              <Textarea id="fb-trn-reason" value={fields.trainingNotHeldReason} disabled={locked} onChange={(e) => setField("trainingNotHeldReason", e.target.value)} className="rounded-sm min-h-[80px]" />
            </Field>
          )}
          {trainingOn && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Date of training" id="fb-trn-date">
                <Input id="fb-trn-date" type="date" value={fields.trainingDate} disabled={locked} onChange={(e) => setField("trainingDate", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Training title / subject" id="fb-trn-title">
                <Input id="fb-trn-title" value={fields.trainingTitle} disabled={locked} onChange={(e) => setField("trainingTitle", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Trainer / faculty" id="fb-trn-fac">
                <Input id="fb-trn-fac" value={fields.trainingFaculty} disabled={locked} onChange={(e) => setField("trainingFaculty", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Venue" id="fb-trn-venue" required={false}>
                <Input id="fb-trn-venue" value={fields.trainingVenue} disabled={locked} onChange={(e) => setField("trainingVenue", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Personnel trained" id="fb-trn-att">
                <Input id="fb-trn-att" type="number" min={0} value={fields.trainingAttendees} disabled={locked} onChange={(e) => setField("trainingAttendees", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Duration (hours)" id="fb-trn-hrs">
                <Input id="fb-trn-hrs" type="number" min={0} step="0.5" value={fields.trainingHours} disabled={locked} onChange={(e) => setField("trainingHours", e.target.value)} className="h-10 rounded-sm" />
              </Field>
              <Field label="Overall training rating (1–5)" id="fb-trn-rating">
                <Rating value={fields.trainingRating} onChange={(v) => setField("trainingRating", v)} disabled={locked} testId="feedback-training-rating" />
              </Field>
              <Field label="Usefulness rating (1–5)" id="fb-trn-use">
                <Rating value={fields.trainingUsefulness} onChange={(v) => setField("trainingUsefulness", v)} disabled={locked} testId="feedback-training-usefulness" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Feedback — what went well" id="fb-trn-well">
                  <Textarea id="fb-trn-well" value={fields.trainingWentWell} disabled={locked} onChange={(e) => setField("trainingWentWell", e.target.value)} className="rounded-sm min-h-[80px]" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Suggestions for improvement" id="fb-trn-sug" required={false}>
                  <Textarea id="fb-trn-sug" value={fields.trainingSuggestions} disabled={locked} onChange={(e) => setField("trainingSuggestions", e.target.value)} className="rounded-sm min-h-[80px]" />
                </Field>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-brand-navy">Submitted months</h2>
            <p className="text-[15px] text-slate-500">{unit ? `${unit}, ${range}` : "Select range and unit"}</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant={yearMode === "FY" ? "default" : "outline"} className="rounded-sm" onClick={() => setYearMode("FY")}>Financial year</Button>
            <Button type="button" size="sm" variant={yearMode === "CY" ? "default" : "outline"} className="rounded-sm" onClick={() => setYearMode("CY")}>Calendar year</Button>
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="h-8 w-[120px] rounded-sm"><SelectValue /></SelectTrigger>
              <SelectContent>{yearOptions.map((y) => <SelectItem key={y} value={String(y)}>{yearMode === "FY" ? `FY ${y}-${String(y + 1).slice(-2)}` : y}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div className="table-scroll">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] text-slate-500">
              <tr>
                <th className="text-left px-3 py-2">Month</th>
                <th className="text-left px-3 py-2">Status</th>
                <FormTimestampHeaders />
                <th className="text-left px-3 py-2">Meeting</th>
                <th className="text-left px-3 py-2">Training</th>
                <th className="text-right px-3 py-2">Meeting rating</th>
                <th className="text-right px-3 py-2">Training rating</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {logMonths.map((m) => {
                const rowKey = `${unit}|${m}`;
                const r = records[rowKey];
                const notDue = m > maxMonth;
                return (
                  <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                    <td className="px-3 py-2 font-medium whitespace-nowrap">{monthLabel(m)}</td>
                    <td className="px-3 py-2">
                      {r ? <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-emerald-50 text-emerald-800 border border-emerald-100">Submitted</span>
                        : notDue ? <span className="text-slate-400">Not due</span>
                          : <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-amber-50 text-amber-900 border border-amber-100">Pending</span>}
                    </td>
                    <FormTimestampCells record={r} draftAutoSavedAt={draftTimes[rowKey]} />
                    <td className="px-3 py-2">{r ? r.meetingConducted : "—"}</td>
                    <td className="px-3 py-2">{r ? r.trainingConducted : "—"}</td>
                    <td className="px-3 py-2 text-right font-num">{r?.meetingConducted === "Yes" ? r.meetingRating : "—"}</td>
                    <td className="px-3 py-2 text-right font-num">{r?.trainingConducted === "Yes" ? r.trainingRating : "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex gap-1.5">
                        {(r || !notDue) && (
                          <Button type="button" size="sm" variant={r ? "outline" : "default"} className="h-7 rounded-sm" onClick={() => openMonth(m)}>
                            {r ? "Open" : "Fill"}
                          </Button>
                        )}
                        {r && isAdmin && (
                          <Button type="button" size="sm" variant="outline" className="h-7 rounded-sm text-rose-700 border-rose-200" onClick={() => onDeleteEntry(m)}>
                            <Trash2 className="h-3.5 w-3.5 mr-1" />Delete
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td /><td />
                <FormTimestampFooterCells />
                <td colSpan={5} />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <p className="text-[15px] text-slate-500">
        Direct link: <span className="font-num">{shareUrl}</span>. Submissions are saved to the central database. Admins can view, edit, and delete any unit.
      </p>

      <div className="fixed left-0 right-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md px-3 sm:px-4 py-2.5">
        <div className="w-[90%] mx-auto flex flex-wrap items-center gap-2">
          <p className="text-base text-slate-500 flex-1 min-w-[12rem]">
            {locked ? "This month is submitted. Use Edit to change it." : validation.ok ? "All set. Review and Submit." : "Fill all fields marked * to submit."}
          </p>
          <Button type="button" variant="ghost" className="rounded-sm h-10" disabled={locked} onClick={onClear}>Clear</Button>
          <Button type="button" variant="outline" className="rounded-sm h-10" disabled={!(existing && locked) || editingKey === recKey} onClick={onEdit}>Edit</Button>
          <Button type="button" className="rounded-sm h-10 bg-brand-chrome hover:bg-brand-chrome/90" disabled={locked} onClick={onSubmitClick} data-testid="feedback-submit">
            {existing ? "Resubmit" : "Submit"}
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="rounded-sm sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm feedback</DialogTitle>
            <DialogDescription>{range} · {unit} · {dateLabel(entryDate || month)}</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-slate-500">Meeting conducted</dt><dd className="text-right font-semibold">{fields.meetingConducted}</dd>
            <dt className="text-slate-500">Training conducted</dt><dd className="text-right font-semibold">{fields.trainingConducted}</dd>
          </dl>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-sm" onClick={() => setConfirmOpen(false)}>Go back</Button>
            <Button type="button" className="rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit} data-testid="feedback-confirm-yes">Confirm & submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
