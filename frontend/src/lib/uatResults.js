/** Per-tester UAT result helpers. Server is source of truth; nested shape for UI. */

import { UAT_CASES } from "@/data/uatCases";
import { UAT_TESTERS } from "@/data/uatTesters";

export function emptyEntry() {
  return { status: "untested", notes: "", updatedAt: null };
}

/** Shape: { [caseId]: { [testerId]: { status, notes, updatedAt } } } */
export function getEntry(results, caseId, testerId) {
  return results?.[caseId]?.[testerId] || emptyEntry();
}

export function setEntry(results, caseId, testerId, patch) {
  const current = getEntry(results, caseId, testerId);
  return {
    ...results,
    [caseId]: {
      ...(results[caseId] || {}),
      [testerId]: {
        ...current,
        ...patch,
        updatedAt: patch.updatedAt || new Date().toISOString(),
      },
    },
  };
}

/** Merge one tester's flat map { caseId: entry } into nested results. */
export function mergeTesterCases(results, testerId, cases) {
  let next = { ...results };
  Object.entries(cases || {}).forEach(([caseId, entry]) => {
    next = setEntry(next, caseId, testerId, {
      status: entry.status || "untested",
      notes: entry.notes || "",
      updatedAt: entry.updatedAt || null,
    });
  });
  return next;
}

export function summarizeTester(results, testerId) {
  const out = {
    total: UAT_CASES.length,
    untested: 0,
    pass: 0,
    fail: 0,
    blocked: 0,
    tested: 0,
    findings: 0,
    p0Open: 0,
  };
  for (const c of UAT_CASES) {
    const st = getEntry(results, c.id, testerId).status;
    out[st] += 1;
    if (st !== "untested") out.tested += 1;
    if (st === "fail" || st === "blocked") out.findings += 1;
    if (c.priority === "P0" && st !== "pass") out.p0Open += 1;
  }
  out.coveragePct = out.total ? Math.round((100 * out.tested) / out.total) : 0;
  return out;
}

export function collectFindings(results, { testerId = null, statuses = ["fail", "blocked"] } = {}) {
  const rows = [];
  for (const c of UAT_CASES) {
    for (const t of UAT_TESTERS) {
      if (testerId && t.id !== testerId) continue;
      const entry = getEntry(results, c.id, t.id);
      if (!statuses.includes(entry.status)) continue;
      rows.push({
        caseId: c.id,
        title: c.title,
        tab: c.tab,
        section: c.section,
        priority: c.priority,
        testerId: t.id,
        testerName: t.name,
        status: entry.status,
        notes: entry.notes || "",
        updatedAt: entry.updatedAt,
      });
    }
  }
  rows.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  return rows;
}

export function domainProgressByTester(results) {
  const tabs = [...new Set(UAT_CASES.map((c) => c.tab))];
  return tabs.map((tab) => {
    const cases = UAT_CASES.filter((c) => c.tab === tab);
    const byTester = {};
    for (const t of UAT_TESTERS) {
      let tested = 0;
      let pass = 0;
      let fail = 0;
      let blocked = 0;
      for (const c of cases) {
        const st = getEntry(results, c.id, t.id).status;
        if (st !== "untested") tested += 1;
        if (st === "pass") pass += 1;
        if (st === "fail") fail += 1;
        if (st === "blocked") blocked += 1;
      }
      byTester[t.id] = {
        total: cases.length,
        tested,
        pass,
        fail,
        blocked,
        coveragePct: cases.length ? Math.round((100 * tested) / cases.length) : 0,
      };
    }
    return { tab, total: cases.length, byTester };
  });
}

export function recentActivity(results, limit = 20) {
  const rows = [];
  for (const c of UAT_CASES) {
    for (const t of UAT_TESTERS) {
      const entry = getEntry(results, c.id, t.id);
      if (!entry.updatedAt || entry.status === "untested") continue;
      rows.push({
        caseId: c.id,
        title: c.title,
        tab: c.tab,
        testerId: t.id,
        testerName: t.name,
        status: entry.status,
        notes: entry.notes || "",
        updatedAt: entry.updatedAt,
      });
    }
  }
  rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return rows.slice(0, limit);
}
