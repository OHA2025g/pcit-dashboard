import { fmt, fmtInt } from "@/lib/format";

function isRankKey(key) {
  const k = String(key || "");
  return k === "rank" || k === "_metric_rank" || (k.endsWith("_rank") && k !== "rank_movement");
}

/** Tooltip numbers: ranks as whole places (1, 2, 3…); other metrics keep 2 decimals. */
export function formatTipNumber(key, v, suffix = "") {
  if (v == null || v === undefined) return "—";
  if (isRankKey(key)) {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? `${n}${suffix}` : "—";
  }
  return `${fmt(v)}${suffix}`;
}

function pickCount(row, keys) {
  if (!row || !keys?.length) return null;
  for (const k of keys) {
    const v = row?.[k];
    if (v != null && v !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

function countPairText(row, pair) {
  if (!pair) return "";
  const baseKeys = pair.base || (pair[0] != null ? [pair[0]] : []);
  const latestKeys = pair.latest || (pair[1] != null ? [pair[1]] : []);
  const b = pickCount(row, baseKeys);
  const l = pickCount(row, latestKeys);
  if (b == null && l == null) return "";
  return ` · ${b == null ? "—" : fmtInt(b)} → ${l == null ? "—" : fmtInt(l)}`;
}

/** Shared Recharts theme — cool command-centre steel + teal. */

export const CHART = {
  navy: "#0F3D5E",
  navySoft: "#94A3B8",
  amber: "#0F766E", // teal accent (legacy key kept for call sites)
  emerald: "#15803D",
  rose: "#BE123C",
  grid: "#D8E0E8",
  tick: "#475569",
  cursor: "rgba(15,61,94,0.06)",
  tooltipBg: "#0B1220",
  dual: ["#94A3B8", "#0F3D5E"],
  animationDuration: 600,
  /** Overview / Combined domain radar — longer grow-in so the polygon is easy to notice. */
  radarAnimationDuration: 1100,
  radarAnimationBegin: 100,
  radarAnimationEasing: "ease-out",
};

/**
 * Preferred series ranks when names are known — Trial→Convicted, Base→Latest.
 * Used only when every legend item is one of these pairs (never reorder mixed charts).
 */
function seriesRank(key) {
  const k = String(key || "").toLowerCase();
  if (k.includes("trial")) return 0;
  if (k.includes("convict") && !k.includes("conviction rate")) return 1;
  if (k === "base" || k.startsWith("base_") || k.startsWith("base ") || /\bbase\b/.test(k)) return 10;
  if (k === "latest" || k.startsWith("latest_") || k.startsWith("latest ") || /\blatest\b/.test(k)) return 11;
  return 50;
}

const seriesKeyOf = (p) => p?.dataKey ?? p?.id ?? p?.value ?? p?.name;

/**
 * Recharts 3 emits Legend payload in reverse of Bar/Line JSX order.
 * Reverse back so legend matches bar left→right (and stack bottom→top).
 * When the series are only Base/Latest or Trial/Convicted, also sort to that order.
 */
export function legendItemsInSeriesOrder(items, keyFn = seriesKeyOf) {
  const raw = items || [];
  if (raw.length < 2) return [...raw];
  const inBarOrder = [...raw].reverse();
  const ranks = inBarOrder.map((p) => seriesRank(keyFn(p)));
  if (ranks.every((r) => r < 50)) {
    return [...inBarOrder].sort((a, b) => seriesRank(keyFn(a)) - seriesRank(keyFn(b)));
  }
  return inBarOrder;
}

/**
 * Tooltip payloads already follow Bar/Line JSX order — do not reverse.
 * Still normalize Base/Latest or Trial/Convicted pairs when present.
 */
export function tooltipItemsInSeriesOrder(items, keyFn = seriesKeyOf) {
  const raw = items || [];
  if (raw.length < 2) return [...raw];
  const ranks = raw.map((p) => seriesRank(keyFn(p)));
  if (ranks.every((r) => r < 50)) {
    return [...raw].sort((a, b) => seriesRank(keyFn(a)) - seriesRank(keyFn(b)));
  }
  return [...raw];
}

export function orderSeriesItems(items, keyFn = seriesKeyOf) {
  return legendItemsInSeriesOrder(items, keyFn);
}

/**
 * Custom Recharts Legend — same left→right order as bars/lines in the chart.
 */
export function OrderedLegend({ payload }) {
  const raw = payload || [];
  if (!raw.length) return null;
  const items = legendItemsInSeriesOrder(raw);
  return (
    <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 pt-1 text-[11px] text-slate-600">
      {items.map((entry) => (
        <li key={String(entry.value)} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
            style={{ background: entry.color || CHART.navy }}
          />
          <span>{entry.value}</span>
        </li>
      ))}
    </ul>
  );
}

export const TipBox = ({ active, payload, label, unit = "", extras = [], countKeys = null }) => {
  if (!active || !payload?.length) return null;
  const rows = tooltipItemsInSeriesOrder(payload);
  const row = payload[0]?.payload;
  return (
    <div className="rounded-sm bg-[#0B1220] text-white text-xs px-3 py-2 shadow-lg border border-slate-800">
      <div className="font-semibold mb-1 text-slate-200">{label}</div>
      {rows.map((p) => (
        <div key={p.dataKey} className="font-num flex items-center gap-2">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ background: p.color || CHART.navy }} />
          <span className="text-slate-400">{p.name}:</span>
          <span className="font-semibold">
            {p.value == null || p.value === undefined
              ? "—"
              : `${formatTipNumber(p.dataKey, p.value, unit)}${countPairText(row, countKeys?.[p.dataKey])}`}
          </span>
        </div>
      ))}
      {(extras || []).map((extra) => {
        const [key, name, suffix = ""] = extra || [];
        if (!key) return null;
        const v = row?.[key];
        const display = v == null || v === undefined
          ? "—"
          : (typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)))
            ? formatTipNumber(key, v, suffix)
            : String(v));
        return (
          <div key={key} className="font-num flex items-center gap-2">
            <span className="h-2 w-2 rounded-full shrink-0 bg-slate-500" />
            <span className="text-slate-400">{name}:</span>
            <span className="font-semibold">{display}</span>
          </div>
        );
      })}
    </div>
  );
};
