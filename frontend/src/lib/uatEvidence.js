/** Browser-side evidence store for UAT screenshots (IndexedDB), scoped per tester. */

const DB_NAME = "pcit-uat-evidence";
const DB_VERSION = 2;
const STORE = "screenshots";
const MAX_PER_CASE = 12;
const MAX_EDGE = 1400;
const JPEG_QUALITY = 0.72;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: "key" });
        os.createIndex("caseId", "caseId", { unique: false });
        os.createIndex("scopeKey", "scopeKey", { unique: false });
      } else if (req.oldVersion < 2) {
        const tx = req.transaction;
        const os = tx.objectStore(STORE);
        if (!os.indexNames.contains("scopeKey")) {
          os.createIndex("scopeKey", "scopeKey", { unique: false });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

/** Scope screenshots to a tester so each login keeps separate evidence. */
export function evidenceScopeKey(testerId, caseId) {
  return `${testerId || "anon"}::${caseId}`;
}

export function screenshotKey(testerId, caseId, shotId) {
  return `${evidenceScopeKey(testerId, caseId)}::${shotId}`;
}

/** Compress an image File/Blob to a JPEG data URL. */
export function compressImageFile(file, { maxEdge = MAX_EDGE, quality = JPEG_QUALITY } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type || "").startsWith("image/")) {
      reject(new Error("Please choose an image file (PNG, JPG, or WebP)."));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const w0 = img.naturalWidth || img.width;
        const h0 = img.naturalHeight || img.height;
        const scale = Math.min(1, maxEdge / Math.max(w0, h0));
        const w = Math.max(1, Math.round(w0 * scale));
        const h = Math.max(1, Math.round(h0 * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        URL.revokeObjectURL(url);
        resolve({
          dataUrl,
          width: w,
          height: h,
          bytes: Math.round((dataUrl.length * 3) / 4),
          name: file.name || "screenshot.jpg",
        });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image"));
    };
    img.src = url;
  });
}

export async function listScreenshots(testerId, caseId) {
  const scopeKey = evidenceScopeKey(testerId, caseId);
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const useScope = store.indexNames.contains("scopeKey");
    const req = useScope
      ? store.index("scopeKey").getAll(scopeKey)
      : store.index("caseId").getAll(caseId);
    req.onsuccess = () => {
      let rows = req.result || [];
      if (!useScope) {
        rows = rows.filter((r) => !r.scopeKey || r.scopeKey === scopeKey);
      }
      rows.sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt)));
      resolve(rows);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function addScreenshot(testerId, caseId, { dataUrl, name, width, height, bytes }) {
  const existing = await listScreenshots(testerId, caseId);
  if (existing.length >= MAX_PER_CASE) {
    throw new Error(`Limit of ${MAX_PER_CASE} screenshots per case reached.`);
  }
  const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const scopeKey = evidenceScopeKey(testerId, caseId);
  const row = {
    key: screenshotKey(testerId, caseId, id),
    scopeKey,
    caseId,
    testerId: testerId || null,
    id,
    name: name || "screenshot.jpg",
    dataUrl,
    width: width || null,
    height: height || null,
    bytes: bytes || null,
    addedAt: new Date().toISOString(),
  };
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(row);
  await txDone(tx);
  return row;
}

export async function removeScreenshot(testerId, caseId, shotId) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(screenshotKey(testerId, caseId, shotId));
  await txDone(tx);
}

export async function clearCaseScreenshots(testerId, caseId) {
  const rows = await listScreenshots(testerId, caseId);
  if (!rows.length) return;
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const os = tx.objectStore(STORE);
  rows.forEach((r) => os.delete(r.key));
  await txDone(tx);
}

export async function clearTesterScreenshots(testerId) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const all = await new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  all.filter((r) => r.testerId === testerId || String(r.scopeKey || "").startsWith(`${testerId}::`))
    .forEach((r) => store.delete(r.key));
  await txDone(tx);
}

export async function clearAllScreenshots() {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).clear();
  await txDone(tx);
}

export async function exportEvidenceBundle(testerId, caseIds) {
  const out = {};
  for (const id of caseIds) {
    // eslint-disable-next-line no-await-in-loop
    out[id] = await listScreenshots(testerId, id);
  }
  return out;
}

export const UAT_EVIDENCE_LIMITS = {
  maxPerCase: MAX_PER_CASE,
  maxEdge: MAX_EDGE,
};
