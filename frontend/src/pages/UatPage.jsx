import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ClipboardCheck,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  LayoutDashboard,
  Link2,
  ListChecks,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/Primitives";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import UatTrackerDashboard from "@/components/UatTrackerDashboard";
import { useApi, useMe, errMsg } from "@/lib/api";
import { cn } from "@/lib/utils";
import { UAT_CASES, UAT_SECTIONS, UAT_STATUSES, UAT_TABS } from "@/data/uatCases";
import { UAT_TESTERS, testerFromMe, testerName } from "@/data/uatTesters";
import {
  UAT_EVIDENCE_LIMITS,
  addScreenshot as addLocalScreenshot,
  clearCaseScreenshots as clearLocalCaseScreenshots,
  clearTesterScreenshots,
  compressImageFile,
  listScreenshots as listLocalScreenshots,
  removeScreenshot as removeLocalScreenshot,
} from "@/lib/uatEvidence";
import {
  getEntry,
  mergeTesterCases,
  setEntry,
  summarizeTester,
} from "@/lib/uatResults";

const STATUS_META = {
  untested: { label: "Untested", cls: "border-slate-200 bg-slate-50 text-slate-600" },
  pass: { label: "Pass", cls: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  fail: { label: "Fail", cls: "border-rose-200 bg-rose-50 text-rose-800" },
  blocked: { label: "Blocked", cls: "border-amber-200 bg-amber-50 text-amber-900" },
};

const PRIORITY_CLS = {
  P0: "border-rose-300 bg-rose-50 text-rose-800",
  P1: "border-sky-300 bg-sky-50 text-sky-800",
  P2: "border-slate-300 bg-slate-50 text-slate-700",
};

/** Split case.steps into numbered guide lines (sentences / newlines / bullets). */
export function splitUatGuideSteps(steps) {
  if (!steps || typeof steps !== "string") return [];
  const protectedText = steps
    .replace(/\b(e\.g|i\.e|vs|etc|pp)\./gi, (m) => m.replace(/\./g, "\u0001"))
    .replace(/(\d)\.(\d)/g, "$1\u0001$2");

  const chunks = [];
  for (const rawLine of protectedText.split(/\n+/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const bullet = line.match(/^(?:[•\-*]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      chunks.push(bullet[1].trim());
      continue;
    }
    const sentences = line
      .split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/)
      .map((s) => s.trim())
      .filter(Boolean);
    chunks.push(...(sentences.length ? sentences : [line]));
  }

  return chunks
    .map((s) => s.replace(/\u0001/g, ".").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function buildUatGuide(c) {
  const fromSteps = Array.isArray(c.guide) && c.guide.length
    ? c.guide.map((s) => String(s).trim()).filter(Boolean)
    : splitUatGuideSteps(c.steps);

  const guide = [...fromSteps];
  if (c.href) {
    const openHint = `Open the target page (${c.href}) in a new tab if it is not already open.`;
    const alreadyMentionsOpen = guide.some((s) => /open\s+\//i.test(s) || /open target/i.test(s));
    if (!alreadyMentionsOpen) guide.unshift(openHint);
  }
  if (c.evidence) {
    const shotHint = c.evidenceHint
      ? `Attach screenshot evidence: ${c.evidenceHint}`
      : "Attach screenshot evidence under this case (paste clipboard or PNG/JPG/WebP file).";
    if (!guide.some((s) => /screenshot|attach|paste/i.test(s))) guide.push(shotHint);
  }
  guide.push("Compare what you see with Expected below, then mark Pass / Fail / Blocked and add notes.");
  return guide;
}

function UatCaseGuide({ c }) {
  const steps = useMemo(() => buildUatGuide(c), [c]);
  const expectedLines = useMemo(() => {
    if (!c.expected) return [];
    return String(c.expected)
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
  }, [c.expected]);

  return (
    <Accordion type="single" collapsible className="w-full rounded-sm border border-slate-200 bg-slate-50/70 px-2.5">
      <AccordionItem value="guide" className="border-0">
        <AccordionTrigger
          className="py-2.5 text-xs font-semibold text-slate-800 hover:no-underline"
          data-testid={`uat-guide-trigger-${c.id}`}
        >
          <span className="inline-flex items-center gap-2">
            <ListChecks className="h-3.5 w-3.5 text-teal-700 shrink-0" />
            How to perform this UAT test
            <span className="font-num text-[11px] font-bold text-slate-500">
              {steps.length} step{steps.length === 1 ? "" : "s"}
            </span>
          </span>
        </AccordionTrigger>
        <AccordionContent className="pb-3" data-testid={`uat-guide-${c.id}`}>
          <ol className="space-y-2 list-none m-0 p-0">
            {steps.map((step, i) => (
              <li key={`${c.id}-step-${i}`} className="flex gap-2.5 text-xs text-slate-700">
                <span className="font-num shrink-0 mt-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-brand-navy text-[11px] font-bold text-white px-1">
                  {i + 1}
                </span>
                <span className="leading-relaxed pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          {expectedLines.length > 0 && (
            <div className="mt-3 rounded-sm border border-emerald-200/80 bg-emerald-50/50 px-2.5 py-2 space-y-1">
              <div className="text-[11px] uppercase tracking-[0.12em] font-semibold text-emerald-800">
                Expected result
              </div>
              <ul className="space-y-1 m-0 pl-0 list-none">
                {expectedLines.map((line, i) => (
                  <li key={`${c.id}-exp-${i}`} className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {line.startsWith("•") ? line : `• ${line}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

function filesFromClipboardItems(items) {
  const files = [];
  if (!items) return files;
  for (const item of items) {
    if (!item?.type || !String(item.type).startsWith("image/")) continue;
    const file = typeof item.getAsFile === "function" ? item.getAsFile() : null;
    if (file) {
      const ext = (item.type.split("/")[1] || "png").replace("jpeg", "jpg");
      files.push(new File([file], file.name || `paste-${Date.now()}.${ext}`, {
        type: item.type,
        lastModified: Date.now(),
      }));
    }
  }
  return files;
}

function CaseScreenshots({ api, testerId, caseId, required, hint, count = 0, onCountChange }) {
  const inputRef = useRef(null);
  const rootRef = useRef(null);
  /** After "Paste screenshot", accept the next Ctrl/Cmd+V for a short window even if focus drifts. */
  const pasteArmedUntilRef = useRef(0);
  const [open, setOpen] = useState(Boolean(required));
  const [shots, setShots] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const migratedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!testerId || !api) {
      setShots([]);
      setLoaded(true);
      onCountChange?.(caseId, 0);
      return;
    }
    try {
      const data = await api("get", `/uat/evidence/${encodeURIComponent(caseId)}`);
      let rows = data.screenshots || [];

      if (!migratedRef.current && rows.length === 0) {
        migratedRef.current = true;
        try {
          const localRows = await listLocalScreenshots(testerId, caseId);
          for (const local of localRows) {
            // eslint-disable-next-line no-await-in-loop
            await api("post", `/uat/evidence/${encodeURIComponent(caseId)}`, {
              data: {
                dataUrl: local.dataUrl,
                name: local.name,
                width: local.width,
                height: local.height,
                bytes: local.bytes,
              },
            });
          }
          if (localRows.length) {
            await clearLocalCaseScreenshots(testerId, caseId);
            const again = await api("get", `/uat/evidence/${encodeURIComponent(caseId)}`);
            rows = again.screenshots || [];
          }
        } catch {
          /* local migrate is best-effort */
        }
      }

      setShots(rows);
      setLoaded(true);
      onCountChange?.(caseId, rows.length);
    } catch {
      setShots([]);
      setLoaded(true);
      onCountChange?.(caseId, 0);
    }
  }, [api, testerId, caseId, onCountChange]);

  useEffect(() => {
    migratedRef.current = false;
    setLoaded(false);
    setShots([]);
  }, [testerId, caseId]);

  useEffect(() => {
    if (open && !loaded && testerId) refresh();
  }, [open, loaded, testerId, refresh]);

  const uploadFiles = useCallback(async (rawFiles) => {
    const files = (rawFiles || []).filter((f) => f && String(f.type || "").startsWith("image/"));
    if (!files.length) {
      toast.error("No image found to attach. Copy a screenshot first, then paste.");
      return;
    }
    if (!testerId || !api) return;
    const known = loaded ? shots.length : count;
    if (known + files.length > UAT_EVIDENCE_LIMITS.maxPerCase) {
      toast.error(`Limit of ${UAT_EVIDENCE_LIMITS.maxPerCase} screenshots per case.`);
      return;
    }
    setOpen(true);
    setBusy(true);
    try {
      for (const file of files) {
        // eslint-disable-next-line no-await-in-loop
        const compressed = await compressImageFile(file);
        // eslint-disable-next-line no-await-in-loop
        await api("post", `/uat/evidence/${encodeURIComponent(caseId)}`, {
          data: {
            dataUrl: compressed.dataUrl,
            name: compressed.name,
            width: compressed.width,
            height: compressed.height,
            bytes: compressed.bytes,
          },
        });
        try {
          // eslint-disable-next-line no-await-in-loop
          await addLocalScreenshot(testerId, caseId, compressed);
        } catch {
          /* ignore local mirror errors */
        }
      }
      setLoaded(false);
      await refresh();
      toast.success(files.length === 1 ? "Screenshot saved" : `${files.length} screenshots saved`);
    } catch (err) {
      toast.error(errMsg(err) || err?.message || "Could not save screenshot");
    } finally {
      setBusy(false);
    }
  }, [api, caseId, count, loaded, refresh, shots.length, testerId]);

  const onPick = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    await uploadFiles(files);
  };

  const onRemove = async (shotId) => {
    try {
      await api("delete", `/uat/evidence/${encodeURIComponent(caseId)}/${encodeURIComponent(shotId)}`);
      try {
        await removeLocalScreenshot(testerId, caseId, shotId);
      } catch {
        /* ignore */
      }
      if (preview?.id === shotId) setPreview(null);
      await refresh();
    } catch (err) {
      toast.error(errMsg(err) || "Could not remove screenshot");
    }
  };

  const displayCount = loaded ? shots.length : count;
  const atLimit = displayCount >= UAT_EVIDENCE_LIMITS.maxPerCase;

  const armPasteWindow = useCallback(() => {
    pasteArmedUntilRef.current = Date.now() + 20000;
    rootRef.current?.focus?.({ preventScroll: true });
  }, []);

  const tryPasteEvent = useCallback(async (e) => {
    if (busy || !testerId || atLimit) return false;
    const files = filesFromClipboardItems(e.clipboardData?.items);
    if (!files.length) return false;
    e.preventDefault();
    e.stopPropagation();
    pasteArmedUntilRef.current = 0;
    await uploadFiles(files);
    return true;
  }, [atLimit, busy, testerId, uploadFiles]);

  // Capture paste on the whole case card (notes included) and while paste is armed after the button.
  useEffect(() => {
    const onWinPaste = (e) => {
      if (busy || !testerId || atLimit) return;
      const root = rootRef.current;
      if (!root) return;
      const article = root.closest("article");
      const target = e.target;
      const inCard = !!(
        (article && (article === target || article.contains(target)))
        || root === target
        || root.contains(target)
      );
      const armed = Date.now() < pasteArmedUntilRef.current;
      if (!inCard && !armed) return;
      const files = filesFromClipboardItems(e.clipboardData?.items);
      if (!files.length) {
        if (armed) {
          toast.message("Clipboard has no image. Copy a screenshot first (Mac: Ctrl+Cmd+Shift+4 · Win: Win+Shift+S), then Ctrl/Cmd+V.");
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      pasteArmedUntilRef.current = 0;
      uploadFiles(files);
    };
    window.addEventListener("paste", onWinPaste, true);
    return () => window.removeEventListener("paste", onWinPaste, true);
  }, [atLimit, busy, testerId, uploadFiles]);

  const onPasteCapture = async (e) => {
    await tryPasteEvent(e);
  };

  const onPasteClick = async () => {
    if (busy || !testerId || atLimit) return;
    setOpen(true);
    armPasteWindow();
    try {
      if (!navigator.clipboard?.read) {
        toast.message("Press Ctrl/Cmd+V now to paste the copied screenshot.");
        return;
      }
      const items = await navigator.clipboard.read();
      const files = [];
      for (const item of items) {
        const type = (item.types || []).find((t) => String(t).startsWith("image/"));
        if (!type) continue;
        // eslint-disable-next-line no-await-in-loop
        const blob = await item.getType(type);
        const ext = (type.split("/")[1] || "png").replace("jpeg", "jpg");
        files.push(new File([blob], `paste-${Date.now()}.${ext}`, { type }));
      }
      if (!files.length) {
        toast.message("No image in clipboard. Copy a screenshot, then press Ctrl/Cmd+V (paste armed for 20s).");
        return;
      }
      pasteArmedUntilRef.current = 0;
      await uploadFiles(files);
    } catch (err) {
      const msg = String(err?.message || err || "");
      if (/denied|permission|notallowed/i.test(msg)) {
        toast.message("Browser blocked clipboard read. Press Ctrl/Cmd+V now to paste (armed for 20s).");
      } else {
        toast.message("Press Ctrl/Cmd+V now to paste the copied screenshot (armed for 20s).");
      }
    }
  };

  return (
    <div
      ref={rootRef}
      className="rounded-sm border border-slate-200 bg-slate-50/60 p-2.5 space-y-2 outline-none focus:ring-2 focus:ring-teal-600/25 focus-within:ring-2 focus-within:ring-teal-600/25"
      data-testid={`uat-evidence-${caseId}`}
      tabIndex={0}
      onPaste={onPasteCapture}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="min-w-0 text-left"
          onClick={() => setOpen((v) => !v)}
          data-testid={`uat-evidence-toggle-${caseId}`}
        >
          <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-slate-500">
            Screenshots {required ? <span className="text-rose-700">· required</span> : <span className="text-slate-400">· optional</span>}
            {displayCount > 0 ? (
              <span className="ml-1 normal-case tracking-normal text-emerald-700 font-semibold">
                · {displayCount} saved
              </span>
            ) : null}
            <span className="ml-1 normal-case tracking-normal text-slate-400">
              · {open ? "hide" : "show"}
            </span>
          </div>
          {hint ? <p className="text-[11px] text-slate-600 mt-0.5">{hint}</p> : null}
          <p className="text-[11px] text-slate-500 mt-0.5">
            Up to {UAT_EVIDENCE_LIMITS.maxPerCase} images · Paste screenshot or Ctrl/Cmd+V · or Add file · saved for your login
          </p>
        </button>
        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="hidden"
            onChange={onPick}
            data-testid={`uat-evidence-input-${caseId}`}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-sm h-8"
            disabled={busy || !testerId || atLimit}
            onClick={onPasteClick}
            data-testid={`uat-evidence-paste-${caseId}`}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <ClipboardPaste className="h-3.5 w-3.5 mr-1.5" />}
            Paste screenshot
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-sm h-8"
            disabled={busy || !testerId || atLimit}
            onClick={() => inputRef.current?.click()}
            data-testid={`uat-evidence-attach-${caseId}`}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5 mr-1.5" />}
            Add screenshots
          </Button>
          {displayCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-sm h-8 text-rose-700"
              onClick={async () => {
                if (!window.confirm("Clear all screenshots for this case?")) return;
                try {
                  await api("delete", `/uat/evidence/${encodeURIComponent(caseId)}`);
                  await clearLocalCaseScreenshots(testerId, caseId);
                  setOpen(true);
                  await refresh();
                } catch (err) {
                  toast.error(errMsg(err) || "Could not clear screenshots");
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
      {open && (
        <>
          {!loaded && testerId ? (
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading screenshots…
            </p>
          ) : null}
          {loaded && shots.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              No screenshots yet. Use <span className="font-medium text-slate-700">Paste screenshot</span>, press Ctrl/Cmd+V here, or Add screenshots.
            </p>
          ) : null}
          {shots.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {shots.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="relative group h-16 w-24 rounded-sm overflow-hidden border border-slate-200 bg-white"
                  onClick={() => setPreview(s)}
                  data-testid={`uat-evidence-thumb-${caseId}-${s.id}`}
                >
                  <img src={s.dataUrl} alt={s.name} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {preview && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          onClick={() => setPreview(null)}
        >
          <div className="relative max-w-4xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="absolute -top-10 right-0 text-white"
              onClick={() => setPreview(null)}
            >
              <X className="h-6 w-6" />
            </button>
            <img src={preview.dataUrl} alt={preview.name} className="w-full max-h-[80vh] object-contain rounded-sm bg-black" />
            <div className="mt-2 flex justify-between text-xs text-white/90">
              <span>{preview.name}</span>
              <button type="button" className="underline" onClick={() => onRemove(preview.id)}>Remove</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function UatPage() {
  const api = useApi();
  const { me } = useMe();
  const myTester = testerFromMe(me);
  const activeTesterId = myTester?.id || null;
  const isAdmin = me?.role === "admin";
  const canMark = Boolean(activeTesterId);
  const canViewAll = canMark || isAdmin;

  const [results, setResults] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [savingIds, setSavingIds] = useState({});
  const [view, setView] = useState("cases");
  const [focusTesterId, setFocusTesterId] = useState(null);
  const [activeTab, setActiveTab] = useState(UAT_TABS[0].id);
  const [section, setSection] = useState("All");
  const [priority, setPriority] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [evidenceOnly, setEvidenceOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [shotCounts, setShotCounts] = useState({});
  const [focusCaseId, setFocusCaseId] = useState(null);
  const notesTimers = useRef({});

  const refreshResults = useCallback(async () => {
    if (!me) return;
    setLoading(true);
    setLoadError(null);
    try {
      if (canViewAll) {
        const data = await api("get", "/uat/results/all");
        setResults(data.results || {});
      } else if (activeTesterId) {
        const data = await api("get", "/uat/results");
        setResults(mergeTesterCases({}, data.tester_id, data.cases));
      } else {
        setResults({});
      }
      if (activeTesterId) {
        try {
          const countsData = await api("get", "/uat/evidence/counts");
          setShotCounts(countsData.counts || {});
        } catch {
          /* counts are non-blocking */
        }
      } else {
        setShotCounts({});
      }
    } catch (e) {
      setLoadError(errMsg(e));
      setResults({});
    } finally {
      setLoading(false);
    }
  }, [api, me, canViewAll, activeTesterId]);

  useEffect(() => {
    refreshResults();
  }, [refreshResults]);

  useEffect(() => {
    if (activeTesterId) setFocusTesterId(activeTesterId);
  }, [activeTesterId]);

  const onShotCountChange = useCallback((caseId, n) => {
    setShotCounts((prev) => (prev[caseId] === n ? prev : { ...prev, [caseId]: n }));
  }, []);

  const persistCase = useCallback(async (caseId, entry, { silent = false } = {}) => {
    if (!canMark) return;
    setSavingIds((prev) => ({ ...prev, [caseId]: true }));
    try {
      const saved = await api("put", `/uat/results/${encodeURIComponent(caseId)}`, {
        data: { status: entry.status, notes: entry.notes || "" },
      });
      setResults((prev) => setEntry(prev, caseId, activeTesterId, {
        status: saved.status,
        notes: saved.notes,
        updatedAt: saved.updatedAt,
      }));
      if (!silent) toast.success(`Saved ${caseId}`);
    } catch (e) {
      toast.error(errMsg(e));
      await refreshResults();
    } finally {
      setSavingIds((prev) => {
        const next = { ...prev };
        delete next[caseId];
        return next;
      });
    }
  }, [api, canMark, activeTesterId, refreshResults]);

  const updateCase = useCallback((id, patch, { debounceNotes = false, silent = true } = {}) => {
    if (!canMark || !activeTesterId) {
      toast.error("Sign in as a UAT tester account to mark cases.");
      return;
    }
    setResults((prev) => {
      const next = setEntry(prev, id, activeTesterId, patch);
      const entry = getEntry(next, id, activeTesterId);
      if (debounceNotes && Object.prototype.hasOwnProperty.call(patch, "notes")) {
        if (notesTimers.current[id]) window.clearTimeout(notesTimers.current[id]);
        notesTimers.current[id] = window.setTimeout(() => {
          persistCase(id, entry, { silent: true });
        }, 450);
      } else {
        if (notesTimers.current[id]) window.clearTimeout(notesTimers.current[id]);
        persistCase(id, entry, { silent });
      }
      return next;
    });
  }, [canMark, activeTesterId, persistCase]);

  const saveCaseNow = useCallback((id) => {
    if (!canMark || !activeTesterId) {
      toast.error("Sign in as a UAT tester account to save cases.");
      return;
    }
    if (notesTimers.current[id]) window.clearTimeout(notesTimers.current[id]);
    const entry = getEntry(results, id, activeTesterId);
    persistCase(id, entry, { silent: false });
  }, [canMark, activeTesterId, results, persistCase]);

  const tabSections = useMemo(() => {
    const set = new Set(
      UAT_CASES.filter((c) => c.tab === activeTab).map((c) => c.section),
    );
    return UAT_SECTIONS.filter((s) => set.has(s));
  }, [activeTab]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tid = activeTesterId;
    return UAT_CASES.filter((c) => {
      if (c.tab !== activeTab) return false;
      if (section !== "All" && c.section !== section) return false;
      if (priority !== "All" && c.priority !== priority) return false;
      if (evidenceOnly && !c.evidence) return false;
      const st = tid ? getEntry(results, c.id, tid).status : "untested";
      if (statusFilter !== "All" && st !== statusFilter) return false;
      if (!q) return true;
      return [c.id, c.title, c.area, c.steps, c.expected, c.section]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [activeTab, section, priority, statusFilter, evidenceOnly, query, results, activeTesterId]);

  const tabStats = useMemo(() => {
    const byTab = Object.fromEntries(UAT_TABS.map((t) => [t.id, {
      total: 0, pass: 0, fail: 0, blocked: 0, untested: 0, p0Open: 0, evidenceMissing: 0,
    }]));
    for (const c of UAT_CASES) {
      const bucket = byTab[c.tab] || byTab.overview;
      const st = activeTesterId ? getEntry(results, c.id, activeTesterId).status : "untested";
      bucket.total += 1;
      bucket[st] += 1;
      if (c.priority === "P0" && st !== "pass") bucket.p0Open += 1;
      if (c.evidence && !(shotCounts[c.id] > 0)) bucket.evidenceMissing += 1;
    }
    return byTab;
  }, [results, shotCounts, activeTesterId]);

  const activeSummary = useMemo(
    () => (activeTesterId ? summarizeTester(results, activeTesterId) : summarizeTester({}, "nikita")),
    [results, activeTesterId],
  );

  const counts = useMemo(() => {
    const out = {
      total: UAT_CASES.length,
      untested: activeTesterId ? activeSummary.untested : UAT_CASES.length,
      pass: activeTesterId ? activeSummary.pass : 0,
      fail: activeTesterId ? activeSummary.fail : 0,
      blocked: activeTesterId ? activeSummary.blocked : 0,
      p0Open: activeTesterId ? activeSummary.p0Open : UAT_CASES.filter((c) => c.priority === "P0").length,
      evidenceCases: UAT_CASES.filter((c) => c.evidence).length,
      evidenceMissing: 0,
    };
    for (const c of UAT_CASES) {
      if (c.evidence && !(shotCounts[c.id] > 0)) out.evidenceMissing += 1;
    }
    return out;
  }, [activeSummary, shotCounts, activeTesterId]);

  const onTabChange = (next) => {
    setActiveTab(next);
    setSection("All");
  };

  const pageUrl = typeof window !== "undefined" ? `${window.location.origin}/uat` : "/uat";

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      toast.success("UAT link copied");
    } catch {
      toast.error("Could not copy link");
    }
  };

  const exportJson = async () => {
    try {
      const evidence = {};
      if (activeTesterId) {
        const ids = UAT_CASES.map((c) => c.id).filter((id) => (shotCounts[id] || 0) > 0);
        await Promise.all(ids.map(async (id) => {
          try {
            const data = await api("get", `/uat/evidence/${encodeURIComponent(id)}`);
            evidence[id] = data.screenshots || [];
          } catch {
            evidence[id] = [];
          }
        }));
      }
      const payload = {
        exportedAt: new Date().toISOString(),
        exportedBy: me?.email || null,
        activeTester: activeTesterId ? testerName(activeTesterId) : null,
        testers: UAT_TESTERS,
        environment: pageUrl.replace(/\/uat$/, ""),
        summaryByTester: Object.fromEntries(
          UAT_TESTERS.map((t) => [t.id, summarizeTester(results, t.id)]),
        ),
        cases: UAT_CASES.map((c) => ({
          ...c,
          resultsByTester: Object.fromEntries(
            UAT_TESTERS.map((t) => [t.id, getEntry(results, c.id, t.id)]),
          ),
          screenshots: (evidence[c.id] || []).map(({ id, name, addedAt, width, height, bytes, dataUrl }) => ({
            id, name, addedAt, width, height, bytes, dataUrl,
          })),
        })),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `pcit-uat-results-${activeTesterId || "all"}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success("Results + screenshots exported");
    } catch (err) {
      toast.error(err?.message || "Export failed");
    }
  };

  const resetMine = async () => {
    if (!canMark) {
      toast.error("Sign in as a UAT tester to reset your results.");
      return;
    }
    if (!window.confirm(`Clear ${testerName(activeTesterId)}'s UAT marks and screenshots? Other testers are unaffected.`)) return;
    try {
      await api("delete", "/uat/results", { params: { scope: "mine" } });
      try {
        await clearTesterScreenshots(activeTesterId);
      } catch {
        /* local clear is best-effort */
      }
      setShotCounts({});
      await refreshResults();
      toast.success(`${testerName(activeTesterId)}'s UAT results cleared`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const jumpToCase = (finding) => {
    setView("cases");
    setFocusTesterId(finding.testerId);
    setActiveTab(finding.tab || UAT_TABS[0].id);
    setSection("All");
    setStatusFilter("All");
    setEvidenceOnly(false);
    setQuery(finding.caseId);
    setFocusCaseId(finding.caseId);
    toast.message(`Showing ${finding.caseId} (${finding.testerName})`);
  };

  useEffect(() => {
    if (!focusCaseId || view !== "cases") return undefined;
    const el = document.querySelector(`[data-testid="uat-case-${focusCaseId}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    const t = window.setTimeout(() => setFocusCaseId(null), 1200);
    return () => window.clearTimeout(t);
  }, [focusCaseId, view, filtered]);

  if (!me) {
    return (
      <div className="py-16 text-center text-sm text-slate-600" data-testid="uat-loading-me">
        <Loader2 className="h-5 w-5 animate-spin inline-block mr-2" />
        Loading session…
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="uat-page">
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[0.2em] text-teal-700 font-semibold flex items-center gap-1.5">
            <ClipboardCheck className="h-3.5 w-3.5" />
            Internal UAT · Separate logins
          </div>
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 mt-1">
            UAT Test Cases
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-3xl">
            Each UAT tester signs in with their own account. Every tester can save Pass/Fail/Blocked + notes on every case, and attach multiple screenshots per case — all stored on the server under that login.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Button type="button" variant="outline" className="rounded-sm h-9" onClick={copyLink} data-testid="uat-copy-link">
            <Copy className="h-4 w-4 mr-1.5" />Copy link
          </Button>
          <Button type="button" variant="outline" className="rounded-sm h-9" onClick={exportJson} data-testid="uat-export">
            <Download className="h-4 w-4 mr-1.5" />Export JSON
          </Button>
          <Button type="button" variant="outline" className="rounded-sm h-9 text-rose-700 hover:text-rose-800" onClick={resetMine} data-testid="uat-reset">
            <RotateCcw className="h-4 w-4 mr-1.5" />Reset my results
          </Button>
        </div>
      </div>

      <div className="surface-panel rounded-sm px-3 sm:px-4 py-3 space-y-3" data-testid="uat-tester-bar">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <Link2 className="h-4 w-4 text-teal-700 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500 font-semibold">Signed in as</div>
            <div className="text-sm text-slate-900 font-semibold">
              {me.name || me.email}
              <span className="text-slate-500 font-normal"> · {me.email}</span>
              {myTester ? (
                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-sm border border-teal-200 bg-teal-50 text-teal-900 text-[11px] uppercase tracking-[0.12em] font-semibold">
                  UAT · {myTester.name}
                </span>
              ) : isAdmin ? (
                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-sm border border-slate-200 bg-slate-50 text-slate-700 text-[11px] uppercase tracking-[0.12em] font-semibold">
                  Admin · tracker view
                </span>
              ) : (
                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-sm border border-amber-200 bg-amber-50 text-amber-900 text-[11px] uppercase tracking-[0.12em] font-semibold">
                  Not a UAT tester login
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {UAT_TESTERS.map((t) => (
            <div
              key={t.id}
              className={cn(
                "rounded-sm border px-3 py-2 text-xs",
                activeTesterId === t.id
                  ? "border-teal-600 bg-teal-50/80"
                  : "border-slate-200 bg-white",
              )}
              data-testid={`uat-login-card-${t.id}`}
            >
              <div className="font-semibold text-slate-900">{t.name}</div>
              <div className="font-num text-slate-600 break-all mt-0.5">{t.email}</div>
              {activeTesterId === t.id ? (
                <div className="text-[11px] uppercase tracking-[0.12em] font-semibold text-teal-800 mt-1">Your session</div>
              ) : null}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setView("cases")}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border text-xs font-semibold",
              view === "cases"
                ? "border-brand-navy bg-brand-navy text-white"
                : "border-slate-200 bg-white text-slate-600",
            )}
            data-testid="uat-view-cases"
          >
            <ListChecks className="h-3.5 w-3.5" />
            Test cases
          </button>
          <button
            type="button"
            onClick={() => setView("tracker")}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border text-xs font-semibold",
              view === "tracker"
                ? "border-brand-navy bg-brand-navy text-white"
                : "border-slate-200 bg-white text-slate-600",
            )}
            data-testid="uat-view-tracker"
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            Tracker dashboard
          </button>
        </div>
      </div>

      {!canMark && !isAdmin && (
        <div className="rounded-sm border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" data-testid="uat-wrong-login">
          Sign out and sign in as a UAT tester (<b>@pcit.uat</b> accounts — see UAT doc) to mark cases.
        </div>
      )}

      {loadError && (
        <div className="rounded-sm border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          Could not load UAT results: {loadError}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin inline-block mr-2" />
          Loading UAT results…
        </div>
      ) : view === "tracker" ? (
        canViewAll ? (
          <UatTrackerDashboard
            results={results}
            activeTesterId={focusTesterId || activeTesterId}
            onSelectTester={setFocusTesterId}
            onJumpToCase={jumpToCase}
          />
        ) : (
          <div className="rounded-sm border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-600">
            Tracker requires a UAT tester or admin login.
          </div>
        )
      ) : (
        <>
          {!canMark ? (
            <div className="rounded-sm border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-600">
              {isAdmin
                ? "Admin accounts can open the Tracker dashboard. Switch to a tester login to mark Pass/Fail."
                : "Use one of the three UAT tester accounts to mark cases."}
              {isAdmin && (
                <div className="mt-3">
                  <Button type="button" className="rounded-sm h-9" onClick={() => setView("tracker")}>
                    Open tracker dashboard
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5" data-testid="uat-summary">
                {[
                  { label: `${testerName(activeTesterId)} total`, value: counts.total, cls: "text-slate-900" },
                  { label: "Pass", value: counts.pass, cls: "text-emerald-700" },
                  { label: "Fail", value: counts.fail, cls: "text-rose-700" },
                  { label: "Blocked", value: counts.blocked, cls: "text-amber-800" },
                  { label: "Untested", value: counts.untested, cls: "text-slate-600" },
                  { label: "P0 open", value: counts.p0Open, cls: counts.p0Open ? "text-rose-700" : "text-emerald-700" },
                  { label: "Shots missing", value: counts.evidenceMissing, cls: counts.evidenceMissing ? "text-amber-800" : "text-emerald-700" },
                ].map((s) => (
                  <div key={s.label} className="surface-panel rounded-sm px-3 py-2.5">
                    <div className={cn("font-display text-2xl font-bold tracking-tight font-num", s.cls)}>{s.value}</div>
                    <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500 font-semibold mt-0.5">{s.label}</div>
                  </div>
                ))}
              </div>

              <Panel
                title={`Case register · ${testerName(activeTesterId)}`}
                subtitle="Marks sync to the server for your login only — other testers cannot overwrite them"
                testId="uat-register"
              >
                <Tabs value={activeTab} onValueChange={onTabChange} data-testid="uat-domain-tabs">
                  <TabsList className="rounded-sm bg-slate-100 h-auto p-1 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1 w-full mb-3">
                    {UAT_TABS.map((t) => {
                      const st = tabStats[t.id] || {};
                      return (
                        <TabsTrigger
                          key={t.id}
                          value={t.id}
                          className="rounded-sm px-2 py-1.5 text-xs sm:text-sm w-full justify-center data-[state=active]:bg-white data-[state=active]:text-brand-navy data-[state=active]:shadow-sm flex flex-col gap-0.5"
                          data-testid={`uat-tab-${t.id}`}
                        >
                          <span>{t.label}</span>
                          <span className="font-num text-[11px] text-slate-500">
                            {st.pass || 0}/{st.total || 0}
                            {st.evidenceMissing ? ` · ${st.evidenceMissing} shots` : ""}
                          </span>
                        </TabsTrigger>
                      );
                    })}
                  </TabsList>

                  {UAT_TABS.map((t) => (
                    <TabsContent key={t.id} value={t.id} className="mt-0 focus-visible:ring-0 space-y-3">
                      <div className="flex flex-wrap gap-2 items-center">
                        <div className="relative">
                          <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                          <Input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={`Search ${t.label}`}
                            className="rounded-sm h-8 pl-8 w-[160px] sm:w-[200px]"
                            data-testid="uat-search"
                          />
                        </div>
                        <select
                          value={section}
                          onChange={(e) => setSection(e.target.value)}
                          className="h-8 rounded-sm border border-slate-200 bg-white text-xs px-2"
                          data-testid="uat-filter-section"
                        >
                          <option value="All">All subsections</option>
                          {tabSections.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <select
                          value={priority}
                          onChange={(e) => setPriority(e.target.value)}
                          className="h-8 rounded-sm border border-slate-200 bg-white text-xs px-2"
                          data-testid="uat-filter-priority"
                        >
                          <option value="All">All priorities</option>
                          <option value="P0">P0</option>
                          <option value="P1">P1</option>
                          <option value="P2">P2</option>
                        </select>
                        <select
                          value={statusFilter}
                          onChange={(e) => setStatusFilter(e.target.value)}
                          className="h-8 rounded-sm border border-slate-200 bg-white text-xs px-2"
                          data-testid="uat-filter-status"
                        >
                          <option value="All">All statuses</option>
                          {UAT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
                        </select>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 font-semibold px-2 h-8 rounded-sm border border-slate-200 bg-white">
                          <input
                            type="checkbox"
                            checked={evidenceOnly}
                            onChange={(e) => setEvidenceOnly(e.target.checked)}
                            data-testid="uat-filter-evidence"
                          />
                          Screenshot cases
                        </label>
                      </div>

                      {t.id === activeTab && filtered.length === 0 && (
                        <p className="text-sm text-slate-500 py-6 text-center">No cases match the current filters in {t.label}.</p>
                      )}
                      {t.id === activeTab && filtered.map((c) => {
                        const result = getEntry(results, c.id, activeTesterId);
                        const shotN = shotCounts[c.id] || 0;
                        const others = UAT_TESTERS.filter((x) => x.id !== activeTesterId)
                          .map((x) => ({ ...x, entry: getEntry(results, c.id, x.id) }))
                          .filter((x) => x.entry.status !== "untested");
                        return (
                          <article
                            key={c.id}
                            className={cn(
                              "rounded-sm border border-slate-200/90 bg-white/70 p-3 sm:p-4 space-y-3",
                              focusCaseId === c.id && "ring-2 ring-teal-600/40",
                            )}
                            data-testid={`uat-case-${c.id}`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-num text-xs font-bold text-brand-navy">{c.id}</span>
                                  <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[11px] font-semibold", PRIORITY_CLS[c.priority])}>
                                    {c.priority}
                                  </span>
                                  <span className="text-[11px] uppercase tracking-[0.12em] text-slate-500 font-semibold">
                                    {c.section} · {c.area}
                                  </span>
                                  <span className={cn("inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[11px] font-semibold", STATUS_META[result.status].cls)}>
                                    {STATUS_META[result.status].label} · {testerName(activeTesterId)}
                                    {savingIds[c.id] ? " · saving…" : ""}
                                  </span>
                                  {(c.evidence || shotN > 0) && (
                                    <span className={cn(
                                      "inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[11px] font-semibold",
                                      shotN > 0
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                        : "border-amber-200 bg-amber-50 text-amber-900",
                                    )}
                                    >
                                      {shotN > 0
                                        ? `${shotN} shot${shotN === 1 ? "" : "s"}`
                                        : "Screenshot needed"}
                                    </span>
                                  )}
                                </div>
                                <h3 className="font-display text-sm sm:text-[15px] font-semibold text-slate-900 tracking-tight">
                                  {c.title}
                                </h3>
                                <UatCaseGuide c={c} />
                                {others.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {others.map((o) => (
                                      <span
                                        key={o.id}
                                        className={cn("inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[11px] font-semibold", STATUS_META[o.entry.status].cls)}
                                        title={o.entry.notes || undefined}
                                      >
                                        {o.name}: {STATUS_META[o.entry.status].label}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              {c.href && (
                                <Button asChild variant="outline" size="sm" className="rounded-sm h-8 shrink-0">
                                  <Link to={c.href} target="_blank" rel="noreferrer" data-testid={`uat-open-${c.id}`}>
                                    <ExternalLink className="h-3.5 w-3.5 mr-1.5" />Open target
                                  </Link>
                                </Button>
                              )}
                            </div>

                            <div className="flex flex-col lg:flex-row gap-2 lg:items-start">
                              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Status for ${c.id}`}>
                                {UAT_STATUSES.map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={!canMark}
                                    onClick={() => updateCase(c.id, { status: st })}
                                    className={cn(
                                      "px-2.5 py-1 rounded-sm border text-[11px] font-semibold transition-colors",
                                      result.status === st
                                        ? STATUS_META[st].cls
                                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
                                      !canMark && "opacity-50 cursor-not-allowed",
                                    )}
                                    data-testid={`uat-status-${c.id}-${st}`}
                                  >
                                    {STATUS_META[st].label}
                                  </button>
                                ))}
                              </div>
                              <Textarea
                                value={result.notes || ""}
                                onChange={(e) => updateCase(c.id, { notes: e.target.value, status: result.status }, { debounceNotes: true })}
                                placeholder={canMark ? `Findings / notes as ${testerName(activeTesterId)}` : "Sign in as a UAT tester to save notes"}
                                rows={2}
                                disabled={!canMark}
                                className="rounded-sm text-xs min-h-[64px] flex-1"
                                data-testid={`uat-notes-${c.id}`}
                              />
                              <Button
                                type="button"
                                size="sm"
                                className="rounded-sm h-8 shrink-0"
                                disabled={!canMark || Boolean(savingIds[c.id])}
                                onClick={() => saveCaseNow(c.id)}
                                data-testid={`uat-save-${c.id}`}
                              >
                                {savingIds[c.id]
                                  ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                                  : <Save className="h-3.5 w-3.5 mr-1.5" />}
                                Save result
                              </Button>
                            </div>

                            <CaseScreenshots
                              api={api}
                              testerId={activeTesterId}
                              caseId={c.id}
                              required={Boolean(c.evidence)}
                              count={shotN}
                              hint={
                                c.evidenceHint
                                || (c.evidence
                                  ? "Paste or attach screenshots of the KPI cards / graph for this case."
                                  : "Optional: paste or attach one or more screenshots for this case.")
                              }
                              onCountChange={onShotCountChange}
                            />
                          </article>
                        );
                      })}
                    </TabsContent>
                  ))}
                </Tabs>
              </Panel>

              <Panel title="Sign-off checklist" subtitle="Release gate before production sign-off" testId="uat-signoff">
                <ul className="text-sm text-slate-700 space-y-1.5 list-disc pl-5">
                  <li>Logged in as <b>{testerName(activeTesterId)}</b>: all P0 Pass ({counts.p0Open === 0 ? "done" : `${counts.p0Open} still open`})</li>
                  <li>Screenshot evidence attached on KPI/graph cases ({counts.evidenceMissing === 0 ? "done" : `${counts.evidenceMissing} missing`})</li>
                  <li>Use <b>Tracker dashboard</b> to compare all six UAT testers’ coverage and findings</li>
                  <li>Export JSON downloaded as evidence pack</li>
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-sm h-8"
                    onClick={() => setView("tracker")}
                  >
                    Open tracker dashboard
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-sm h-8"
                    onClick={() => {
                      const missing = UAT_CASES.filter((c) => c.evidence && !(shotCounts[c.id] > 0));
                      if (!missing.length) {
                        toast.success("All evidence cases have screenshots");
                        return;
                      }
                      setEvidenceOnly(true);
                      setStatusFilter("All");
                      setSection("All");
                      setActiveTab(missing[0]?.tab || UAT_TABS[0].id);
                      toast.message(`${missing.length} cases still need screenshots`);
                    }}
                  >
                    Show cases missing screenshots
                  </Button>
                </div>
              </Panel>
            </>
          )}
        </>
      )}
    </div>
  );
}
