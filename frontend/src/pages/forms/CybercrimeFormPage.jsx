import { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldAlert, Loader2, Plus, Trash2 } from "lucide-react";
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
  ymFromDate, defaultDateForMonth, dateLabel,
} from "@/lib/convictionForm";
import {
  FORM_ID, FRAUD_TYPES, FIN_TYPE, NF_TYPE, ROW_FIELDS, EMPTY_ROW,
  fieldsForType, loadRecords, saveRecords, recordKey,
  validateCybercrime, fmtPct, fmtInr, fmtNum, sumTotals, parseNum, pct,
} from "@/lib/cybercrimeForm";
import { buildSubmitTimestamps, clearDraft, loadDraft } from "@/lib/formDraft";
import { deleteFormSubmission, syncFormSubmission } from "@/lib/formCompliance";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useAssignedFormScope } from "@/hooks/useAssignedFormScope";
import { FormTimestampCells, FormTimestampFooterCells, FormTimestampHeaders } from "@/components/forms/FormTimestampColumns";

const Field = ({ label, id, required = true, hint, children }) => (
  <div className="min-w-0">
    <label htmlFor={id} className="block text-[13px] font-semibold text-slate-600 mb-1.5">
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
      "text-lg md:text-base font-num text-right",
      error && "border-rose-500 focus-visible:ring-rose-500/40",
      disabled && "bg-slate-50 opacity-100",
    )}
  />
);

const StatBox = ({ label, value }) => (
  <div className="rounded-sm border border-slate-200 bg-slate-50 px-3 py-2">
    <div className="text-[13px] font-semibold text-slate-600">{label}</div>
    <div className="font-num text-xl font-bold text-brand-navy mt-0.5 leading-tight">{value}</div>
  </div>
);

function fieldProgress(flags) {
  if (!flags.length) return 0;
  const done = flags.filter(Boolean).length;
  return Math.round((100 * done) / flags.length);
}

function mapRowFromStored(row) {
  return {
    ...EMPTY_ROW(),
    type: row.type || "",
    reg: row.reg == null ? "" : String(row.reg),
    det: row.det == null ? "" : String(row.det),
    amt: row.amt == null ? "" : String(row.amt),
    frz: row.frz == null ? "" : String(row.frz),
    rec: row.rec == null ? "" : String(row.rec),
    arr: row.arr == null ? "" : String(row.arr),
  };
}

function mapDraftRows(rows) {
  const src = rows?.length ? rows : [EMPTY_ROW()];
  return src.map((row) => mapRowFromStored(row));
}

function draftIsEmpty(d) {
  if (d?.range || d?.unit || d?.month || d?.entryDate) return false;
  const rows = d?.rows;
  if (!rows?.length) return true;
  return rows.every((row) => {
    if (row.type) return false;
    return ROW_FIELDS.every((f) => !String(row[f.key] ?? "").trim());
  });
}

function rowSummaryLine(o) {
  if (o.type === FIN_TYPE) {
    return `${o.det} of ${o.reg} detected · ${fmtInr(o.amt)}`;
  }
  if (o.type === NF_TYPE) {
    return `${o.det} of ${o.reg} detected · ${o.arr} arrested`;
  }
  return "—";
}

export default function CybercrimeFormPage() {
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
  const [rows, setRows] = useState(() => [EMPTY_ROW()]);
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
    () => validateCybercrime(rows, { range, unit, month }),
    [rows, range, unit, month],
  );

  const recKey = recordKey(unit, month);
  const existing = recKey ? records[recKey] : null;

  const usedTypes = useMemo(() => rows.map((r) => r.type).filter(Boolean), [rows]);
  const hasFin = useMemo(() => validation.rows.some((o) => o.type === FIN_TYPE), [validation.rows]);
  const hasNf = useMemo(() => validation.rows.some((o) => o.type === NF_TYPE), [validation.rows]);

  const statusLabel = useMemo(() => {
    if (existing && locked) {
      const at = existing.at ? new Date(existing.at).toLocaleDateString("en-IN") : "";
      return at ? `Submitted ${at}` : "Submitted";
    }
    if (existing && !locked) return "Editing Submitted Month";
    return "Draft";
  }, [existing, locked]);

  const progressPct = useMemo(() => {
    const flags = [!!range, !!unit, !!month];
    rows.forEach((row) => {
      flags.push(!!row.type);
      fieldsForType(row.type).forEach((f) => { flags.push(parseNum(row[f.key]) != null); });
    });
    return fieldProgress(flags);
  }, [range, unit, month, rows]);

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
    if (r?.rows?.length) {
      setRows(r.rows.map((row) => mapRowFromStored(row)));
      setLocked(true);
      setEditingKey(null);
    } else {
      setRows([EMPTY_ROW()]);
      setLocked(false);
      setEditingKey(null);
    }
    setEntryDate(ymFromDate(r?.date) || (nextMonth ? defaultDateForMonth(nextMonth) : ""));
  }, [records]);

  const draftSnapshot = useMemo(
    () => ({ range, unit, month, entryDate, rows }),
    [range, unit, month, entryDate, rows],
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
      setRows(mapDraftRows(d.rows));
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
    setMonth("");
    setEntryDate("");
    setRows([EMPTY_ROW()]);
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

  const updateRow = (id, patch) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const onTypeChange = (id, type) => {
    setRows((prev) => prev.map((r) => {
      if (r.id !== id) return r;
      // Keep shared counts; clear fields that do not apply to the new type.
      if (type === FIN_TYPE) {
        return { ...r, type, arr: "" };
      }
      if (type === NF_TYPE) {
        return { ...r, type, amt: "", frz: "", rec: "" };
      }
      return { ...r, type };
    }));
  };

  const addRow = () => {
    if (locked || rows.length >= FRAUD_TYPES.length) return;
    setRows((prev) => [...prev, EMPTY_ROW()]);
  };

  const removeRow = (id) => {
    if (locked || rows.length < 2) return;
    setRows((prev) => prev.filter((r) => r.id !== id));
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
    setRows([EMPTY_ROW()]);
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
        rows: validation.rows,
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
    const S = { reg: 0, det: 0, amt: 0, frz: 0, rec: 0, arr: 0 };
    logMonths.forEach((m) => {
      const r = records[`${unit}|${m}`];
      const notDue = m >= cur;
      if (!notDue) due += 1;
      if (r?.rows) {
        done += 1;
        const T = sumTotals(r.rows);
        Object.keys(S).forEach((k) => { S[k] += T[k]; });
      }
    });
    return { due, done, S };
  }, [logMonths, records, unit]);

  const confirmLines = useMemo(() => {
    const lines = [];
    validation.rows.forEach((o) => {
      lines.push([o.type, rowSummaryLine(o)]);
    });
    lines.push(
      ["Total Registered", fmtNum(validation.T.reg)],
      ["Total Detected", fmtNum(validation.T.det)],
      ["Detection %", fmtPct(pct(validation.T.det, validation.T.reg))],
    );
    if (hasFin) {
      lines.push(
        ["Fraudulent Amount", fmtInr(validation.T.amt)],
        ["Freeze / Hold / Lien", `${fmtInr(validation.T.frz)} (${fmtPct(pct(validation.T.frz, validation.T.amt))})`],
        ["Recovered", `${fmtInr(validation.T.rec)} (${fmtPct(pct(validation.T.rec, validation.T.amt))})`],
      );
    }
    if (hasNf) {
      lines.push(
        ["Arrested", `${fmtNum(validation.T.arr)} (${fmtPct(pct(validation.T.arr, validation.T.nreg))})`],
      );
    }
    return lines;
  }, [validation.rows, validation.T, hasFin, hasNf]);

  if (metaLoading) {
    return (
      <div className="flex items-center gap-2 text-lg text-slate-500 mt-16 justify-center" data-testid="cybercrime-form-loading">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading form…
      </div>
    );
  }

  return (
    <div
      className="mt-4 w-[90%] mx-auto flex flex-col gap-4 pb-24"
      data-testid="cybercrime-form-page"
    >
      <div className="bg-brand-chrome text-white rounded-sm px-3 py-3 md:px-4 md:py-3.5 relative overflow-hidden">
        <div className="absolute inset-0 grid-texture grid-texture-animated opacity-60" />
        <div className="relative flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-teal-300 shrink-0 mt-0.5" aria-hidden />
          <div>
            <div className="text-[13px] uppercase tracking-[0.16em] font-semibold text-teal-300/90">
              DISHA · Unit monthly data entry
            </div>
            <h1 className="font-display text-lg sm:text-xl lg:text-2xl font-bold tracking-tight leading-tight mt-1">
              Cybercrime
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
          data-testid="cybercrime-form-lock"
        >
          <p className="text-base text-slate-800">
            This month is already submitted, so the numbers are locked. Click <b>Edit</b> to change them, or pick another month.
          </p>
          <Button type="button" size="sm" className="text-sm rounded-sm bg-brand-chrome hover:bg-brand-chrome/90 shrink-0" onClick={onEdit} data-testid="cybercrime-form-lock-edit">
            Edit
          </Button>
        </div>
      )}

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="cybercrime-form-section-scope">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-brand-navy">1. Range, Unit And Month</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-semibold border",
                existing && locked
                  ? "bg-emerald-50 text-emerald-800 border-emerald-100"
                  : "bg-slate-50 text-slate-600 border-slate-200",
              )}
              data-testid="cybercrime-form-status"
            >
              {statusLabel}
            </span>
            <span className="text-[13px] text-slate-500" data-testid="cybercrime-form-progress">
              {progressPct}% complete
            </span>
          </div>
        </div>
        <div className="p-3 md:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
            <Field label="Range" id="cyber-range">
              <Select key={`range-${selectionKey}`} value={range || undefined} onValueChange={onRangeChange} disabled={scopeLocked}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="cybercrime-form-range">
                  <SelectValue placeholder="Select Range" />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {rangeOptions.map((r) => (
                    <SelectItem className="text-base" key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Unit" id="cyber-unit">
              <Select key={`unit-${selectionKey}-${range || "none"}`} value={unit || undefined} onValueChange={onUnitChange} disabled={scopeLocked || !range}>
                <SelectTrigger className="text-base h-9 rounded-sm" data-testid="cybercrime-form-unit">
                  <SelectValue placeholder={range ? "Select Unit" : "Select Range First"} />
                </SelectTrigger>
                <SelectContent className="rounded-sm max-h-72">
                  {unitOptions.map((u) => (
                    <SelectItem className="text-base" key={u} value={u}>{u}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Month / Year" id="cyber-date">
              <Input
                id="cyber-date"
                type="month"
                max={currentYm()}
                value={ymFromDate(entryDate) || month}
                onChange={(e) => onDateChange(e.target.value)}
                className="text-lg md:text-base h-9 rounded-sm"
                data-testid="cybercrime-form-month"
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

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="cybercrime-form-section-fraud">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-brand-navy">2. Cyber Fraud Cases</h2>
        </div>
        <div className="p-3 md:p-4 space-y-3">
          {rows.map((row, idx) => {
            const result = validation.rowResults[idx] || {
              errors: [], warnings: [], bad: new Set(), detP: null, frzP: null, recP: null, arrP: null,
            };
            const fields = fieldsForType(row.type);
            const countFields = fields.filter((f) => f.kind === "n");
            const amountFields = fields.filter((f) => f.kind === "a");
            return (
              <div
                key={row.id}
                className="rounded-sm border border-slate-200 bg-sky-50/40 p-3 space-y-3"
                data-testid={`cybercrime-fraud-row-${idx}`}
              >
                <div className="flex flex-col sm:flex-row sm:items-end gap-2 justify-between">
                  <Field label="Type Of Fraud" id={`${row.id}-type`}>
                    <Select
                      value={row.type || undefined}
                      onValueChange={(v) => onTypeChange(row.id, v)}
                      disabled={locked}
                    >
                      <SelectTrigger className="text-base h-9 rounded-sm min-w-[220px] bg-white" data-testid={`cybercrime-type-${idx}`}>
                        <SelectValue placeholder="Select Type Of Fraud" />
                      </SelectTrigger>
                      <SelectContent className="rounded-sm">
                        {FRAUD_TYPES.map((t) => (
                          <SelectItem className="text-base"
                            key={t}
                            value={t}
                            disabled={usedTypes.includes(t) && row.type !== t}
                          >
                            {t}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  {!locked && rows.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-sm rounded-sm h-9 text-slate-500"
                      onClick={() => removeRow(row.id)}
                      aria-label="Remove this fraud type"
                    >
                      Remove
                    </Button>
                  )}
                </div>

                {!row.type ? (
                  <p className="text-[14px] text-slate-500 m-0">Select the type of fraud to see its questions.</p>
                ) : (
                  <>
                    <div className={cn(
                      "grid gap-3",
                      countFields.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2",
                    )}
                    >
                      {countFields.map((f) => (
                        <Field key={f.key} label={f.label} id={`${row.id}-${f.key}`}>
                          <NumInput
                            id={`${row.id}-${f.key}`}
                            value={row[f.key]}
                            onChange={(v) => updateRow(row.id, { [f.key]: v })}
                            disabled={locked}
                            error={result.bad.has(f.key)}
                            testId={`cybercrime-${f.key}-${idx}`}
                          />
                        </Field>
                      ))}
                    </div>
                    {amountFields.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {amountFields.map((f) => {
                          const n = Number(String(row[f.key]).trim());
                          const showAmt = Number.isFinite(n) && n > 0;
                          return (
                            <Field key={f.key} label={f.label} id={`${row.id}-${f.key}`} hint={showAmt ? fmtInr(n) : undefined}>
                              <NumInput
                                id={`${row.id}-${f.key}`}
                                value={row[f.key]}
                                onChange={(v) => updateRow(row.id, { [f.key]: v })}
                                disabled={locked}
                                error={result.bad.has(f.key)}
                                testId={`cybercrime-${f.key}-${idx}`}
                              />
                            </Field>
                          );
                        })}
                      </div>
                    )}

                    {row.type === FIN_TYPE ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <StatBox label="Detection %" value={fmtPct(result.detP)} />
                        <StatBox label="Freeze Amount %" value={fmtPct(result.frzP)} />
                        <StatBox label="Recovered Amount %" value={fmtPct(result.recP)} />
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <StatBox label="Detection %" value={fmtPct(result.detP)} />
                        <StatBox label="Arrested %" value={fmtPct(result.arrP)} />
                      </div>
                    )}
                  </>
                )}

                <div className="space-y-1">
                  {result.errors.map((m) => (
                    <div key={m} className="text-[14px] text-rose-700 bg-rose-50 border border-rose-100 rounded-sm px-2 py-1">{m}</div>
                  ))}
                  {result.warnings.map((m) => (
                    <div key={m} className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">{m}</div>
                  ))}
                </div>
              </div>
            );
          })}

          <Button
            type="button"
            variant="outline"
            className="text-base w-full rounded-sm h-9 border-dashed"
            disabled={locked || rows.length >= FRAUD_TYPES.length}
            onClick={addRow}
            data-testid="cybercrime-add-row"
          >
            <Plus className="h-4 w-4 mr-1.5" /> Add Fraud Type
          </Button>

          <p className="text-[13px] text-slate-500 leading-snug">
            Detection % = Detected ÷ Registered × 100. Freeze amount % = Freeze / Hold / Lien amount ÷ Fraudulent amount × 100. Recovered amount % = Recovered amount ÷ Fraudulent amount × 100. Arrested % (Non financial fraud) = No. of arrested ÷ Registered cases × 100. Amounts in whole rupees.
          </p>

          <div className="space-y-1" data-testid="cybercrime-form-cMsg">
            {rows.length === 0 && (
              <div className="text-[14px] text-amber-900 bg-amber-50 border border-amber-100 rounded-sm px-2 py-1">
                Add at least one type of fraud.
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="surface-panel rounded-sm overflow-hidden" data-testid="cybercrime-form-section-log">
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
                Financial Year
              </button>
              <button
                type="button"
                className={cn("h-7 px-2.5 rounded-sm text-sm", yearMode === "CY" ? "bg-brand-chrome text-white font-semibold" : "text-slate-600")}
                onClick={() => setYearMode("CY")}
              >
                Calendar Year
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
            <table className="w-full text-sm min-w-[1360px]">
              <thead>
                <tr className="bg-slate-50 text-slate-600 tracking-[0.02em] text-[13px]">
                  <th className="text-left font-semibold px-3 py-2">Month</th>
                  <th className="text-left font-semibold px-3 py-2">Status</th>
                  <FormTimestampHeaders />
                  <th className="text-right font-semibold px-3 py-2">Fraud Types</th>
                  <th className="text-right font-semibold px-3 py-2">Registered</th>
                  <th className="text-right font-semibold px-3 py-2">Detected</th>
                  <th className="text-right font-semibold px-3 py-2">Detection %</th>
                  <th className="text-right font-semibold px-3 py-2">Arrested</th>
                  <th className="text-right font-semibold px-3 py-2">Fraudulent Amt (₹)</th>
                  <th className="text-right font-semibold px-3 py-2">Freeze Amt (₹)</th>
                  <th className="text-right font-semibold px-3 py-2">Recovered Amt (₹)</th>
                  <th className="text-right font-semibold px-3 py-2">Freeze %</th>
                  <th className="text-right font-semibold px-3 py-2">Recovered %</th>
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
                  else if (notDue) status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-slate-50 text-slate-500 border border-slate-100">Not Due</span>;
                  else status = <span className="inline-flex px-1.5 py-0.5 rounded-sm bg-amber-50 text-amber-900 border border-amber-100 font-medium">Pending</span>;
                  const T = r?.rows ? sumTotals(r.rows) : null;
                  return (
                    <tr key={m} className={cn("border-t border-slate-100", m === month && "bg-teal-50/40")}>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">{monthLabel(m)}</td>
                      <td className="px-3 py-2">{status}</td>
                      <FormTimestampCells record={r} draftAutoSavedAt={draftTimes[rowKey]} />
                      {T ? (
                        <>
                          <td className="px-3 py-2 text-right font-num">{r.rows.length}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtNum(T.reg)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtNum(T.det)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(pct(T.det, T.reg))}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtNum(T.arr)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtNum(T.amt)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtNum(T.frz)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtNum(T.rec)}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(pct(T.frz, T.amt))}</td>
                          <td className="px-3 py-2 text-right font-num">{fmtPct(pct(T.rec, T.amt))}</td>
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
                    <td className="px-3 py-2 text-right font-num">—</td>
                    <td className="px-3 py-2 text-right font-num">{fmtNum(logStats.S.reg)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtNum(logStats.S.det)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(pct(logStats.S.det, logStats.S.reg))}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtNum(logStats.S.arr)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtNum(logStats.S.amt)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtNum(logStats.S.frz)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtNum(logStats.S.rec)}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(pct(logStats.S.frz, logStats.S.amt))}</td>
                    <td className="px-3 py-2 text-right font-num">{fmtPct(pct(logStats.S.rec, logStats.S.amt))}</td>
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
        data-testid="cybercrime-form-action-bar"
      >
        <div className="w-[90%] mx-auto flex flex-wrap items-center gap-2">
          <p className="text-[14px] text-slate-500 flex-1 min-w-[12rem]" data-testid="cybercrime-form-note">
            {noteText}
          </p>
          <Button type="button" variant="ghost" className="text-base rounded-sm h-9" disabled={locked} onClick={onClear} data-testid="cybercrime-form-clear">
            Clear
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-base rounded-sm h-9"
            disabled={!(existing && locked) || editingKey === recKey}
            onClick={onEdit}
            data-testid="cybercrime-form-edit"
          >
            Edit
          </Button>
          <Button
            type="button"
            className="text-base rounded-sm h-9 bg-brand-chrome hover:bg-brand-chrome/90"
            disabled={locked}
            onClick={onSubmitClick}
            data-testid="cybercrime-form-submit"
          >
            {existing ? "Resubmit" : "Submit"}
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="rounded-sm sm:max-w-md" data-testid="cybercrime-form-confirm">
          <DialogHeader>
            <DialogTitle className="text-xl">Confirm Submission</DialogTitle>
            <DialogDescription className="text-base">
              {range} · {unit} · {dateLabel(entryDate || month)}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-base max-h-72 overflow-y-auto">
            {confirmLines.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-num font-semibold text-slate-900 text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <DialogFooter>
            <Button type="button" variant="outline" className="text-base rounded-sm" onClick={() => setConfirmOpen(false)}>
              Go Back
            </Button>
            <Button type="button" className="text-base rounded-sm bg-brand-chrome hover:bg-brand-chrome/90" onClick={onConfirmSubmit} data-testid="cybercrime-form-confirm-yes">
              Confirm &amp; Submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
