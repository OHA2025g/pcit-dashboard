export const fmt = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? "—" : Number(v).toFixed(d));
export const fmtInt = (v) => (v === null || v === undefined ? "—" : Math.round(v).toLocaleString("en-IN"));
export const fmtInr = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? "—" : `₹${Math.round(Number(v)).toLocaleString("en-IN")}`);
/** Amount in ₹ lakhs (1 lakh = ₹1,00,000), e.g. ₹15,45,40,365 → ₹1,545.40 L */
export const fmtInrLakh = (v, d = 2) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "—";
  const lakhs = Number(v) / 1e5;
  return `₹${lakhs.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })} L`;
};
export const fmtPP = (v) => (v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${Number(v).toFixed(2)}`);
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");

/** District / unit performance colours (Maharashtra Map legend). */
export const MAP_CATEGORY_COLORS = {
  "Top Performer": "#008000",
  "Good Performer": "#50C878",
  "Moderate Performer": "#FFBF00",
  "Low Performer": "#C41E3A",
  "Needs Improvement": "#FF4433",
};

/** District fill when a unit or district has no score for the selected Overview gauge. */
export const MAP_NO_DATA_COLOR = "#E2E8F0";
export const MAP_NO_DATA_LABEL = "No Data Available";

export const MAP_LEGEND = [
  { label: "Top Performer", color: MAP_CATEGORY_COLORS["Top Performer"] },
  { label: "Good Performer", color: MAP_CATEGORY_COLORS["Good Performer"] },
  { label: "Moderate Performer", color: MAP_CATEGORY_COLORS["Moderate Performer"] },
  { label: "Needs Improvement", color: MAP_CATEGORY_COLORS["Needs Improvement"] },
  { label: "Low Performer", color: MAP_CATEGORY_COLORS["Low Performer"] },
];

/** Fallback overall-rank clubbing (matches backend DEFAULT_POLICY). */
export const DEFAULT_RANK_BANDS = [
  { max_rank: 10, label: "Top Performer" },
  { max_rank: 20, label: "Good Performer" },
  { max_rank: 30, label: "Moderate Performer" },
  { max_rank: 40, label: "Needs Improvement" },
];
export const DEFAULT_RANK_DEFAULT = "Low Performer";

/** Training / ANTF omit Moderate Performer. */
export const TRAINING_RANK_BANDS = [
  { max_rank: 10, label: "Top Performer" },
  { max_rank: 20, label: "Good Performer" },
  { max_rank: 30, label: "Needs Improvement" },
];

/** Absolute score bands for DISHA / domain Overview gauge badges (not map colouring). */
export const DISHA_SCORE_BANDS = [
  { label: "Top Performer", logic: "≥ 90" },
  { label: "Good Performer", logic: "75–89" },
  { label: "Moderate Performer", logic: "60–74" },
  { label: "Needs Improvement", logic: "40–59" },
  { label: "Low Performer", logic: "< 40" },
];

/** Cyber Crime uses equal quintiles over the ranked pool (not fixed rank caps). */
export const CYBER_QUINTILE_BANDS = [
  { label: "Top Performer", logic: "Top 20%" },
  { label: "Good Performer", logic: "Next 20%" },
  { label: "Moderate Performer", logic: "Middle 20%" },
  { label: "Needs Improvement", logic: "Next 20%" },
  { label: "Low Performer", logic: "Bottom 20%" },
];

/**
 * Map overall rank → category label using Admin policy clubbing bands.
 * Same rule as Combined Index / Conviction (rank ≤ max_rank → label).
 */
export function categoryFromOverallRank(rank, bandsOrCfg, rankDefault = DEFAULT_RANK_DEFAULT) {
  if (rank == null || Number.isNaN(Number(rank))) return "Not scored";
  const bands = Array.isArray(bandsOrCfg)
    ? bandsOrCfg
    : (bandsOrCfg?.bands || DEFAULT_RANK_BANDS);
  const fallback = (!Array.isArray(bandsOrCfg) && bandsOrCfg?.rankDefault)
    || rankDefault
    || DEFAULT_RANK_DEFAULT;
  const n = Number(rank);
  const sorted = [...(bands || [])]
    .filter((b) => b?.label && b.max_rank != null)
    .sort((a, b) => Number(a.max_rank) - Number(b.max_rank));
  for (const b of sorted) {
    if (n <= Number(b.max_rank)) return b.label;
  }
  return fallback;
}

/**
 * Resolve rank_bands + rank_default for an Overview map domain from live /policy.
 * DISHA / Conviction / Timeliness use top-level policy.rank_bands; 112 / HSP / Training nest under the domain.
 */
export function rankBandsForMapDomain(domain, policy) {
  if (!domain || domain === "cybercrime") return null;
  // DISHA + Conviction + Charge Sheet share the portal-wide Rank Categories block.
  if (domain === "disha" || domain === "conviction" || domain === "timeliness") {
    if (policy?.rank_bands?.length) {
      return {
        bands: policy.rank_bands,
        rankDefault: policy.rank_default || DEFAULT_RANK_DEFAULT,
      };
    }
    return { bands: DEFAULT_RANK_BANDS, rankDefault: DEFAULT_RANK_DEFAULT };
  }
  const nested = policy?.[domain];
  if (nested?.rank_bands?.length) {
    return {
      bands: nested.rank_bands,
      rankDefault: nested.rank_default || DEFAULT_RANK_DEFAULT,
    };
  }
  if (domain === "training" || domain === "antf") {
    return { bands: TRAINING_RANK_BANDS, rankDefault: DEFAULT_RANK_DEFAULT };
  }
  return { bands: DEFAULT_RANK_BANDS, rankDefault: DEFAULT_RANK_DEFAULT };
}

/** Human-readable overall-rank range for each clubbing band. */
export function formatRankBandLogic(bands, rankDefault = DEFAULT_RANK_DEFAULT) {
  const sorted = [...(bands || [])]
    .filter((b) => b?.label && b.max_rank != null)
    .sort((a, b) => Number(a.max_rank) - Number(b.max_rank));
  let prev = 0;
  const items = sorted.map((b) => {
    const from = prev + 1;
    const to = Number(b.max_rank);
    prev = to;
    return {
      label: b.label,
      logic: from === to ? String(from) : `${from}–${to}`,
    };
  });
  if (rankDefault) {
    items.push({
      label: rankDefault,
      logic: `≥ ${prev + 1}`,
    });
  }
  return items;
}

const MAP_CATEGORY_ALIASES = {
  "Excellent Performer": "Top Performer",
  Excellent: "Top Performer",
  "Very Good": "Good Performer",
  Good: "Moderate Performer",
  Poor: "Low Performer",
};

/** Shared legend label for a unit category, including domain aliases. */
export function legendCategoryLabel(category) {
  if (!category || category === "Not scored") return null;
  if (MAP_CATEGORY_COLORS[category]) return category;
  return MAP_CATEGORY_ALIASES[category] || null;
}

/** Map domain-specific category labels onto the shared five-band palette. */
export function mapCategoryColor(category) {
  if (!category || category === "Not scored") return MAP_NO_DATA_COLOR;
  const label = legendCategoryLabel(category);
  return (label && MAP_CATEGORY_COLORS[label]) || "#94A3B8";
}

function withNoDataLegend(items) {
  const basis = items[0]?.basis || "overall rank";
  return [
    ...items,
    {
      label: MAP_NO_DATA_LABEL,
      color: MAP_NO_DATA_COLOR,
      logic: "—",
      basis,
    },
  ];
}

/**
 * Legend rows for the selected Overview gauge: colour + label + clubbing logic.
 * DISHA / Conviction / etc. use overall-rank bands from policy; Cyber uses rank quintiles.
 */
export function mapLegendForDomain(domain, policy) {
  if (domain === "cybercrime") {
    return withNoDataLegend(CYBER_QUINTILE_BANDS.map((item) => ({
      label: item.label,
      color: MAP_CATEGORY_COLORS[item.label],
      logic: item.logic,
      basis: "overall rank",
    })));
  }
  const cfg = rankBandsForMapDomain(domain, policy);
  const logicRows = formatRankBandLogic(cfg?.bands, cfg?.rankDefault);
  return withNoDataLegend(logicRows
    .map((row) => {
      const mapped = legendCategoryLabel(row.label) || row.label;
      const color = MAP_CATEGORY_COLORS[mapped];
      if (!color) return null;
      return {
        label: mapped,
        color,
        logic: row.logic,
        basis: "overall rank",
      };
    })
    .filter(Boolean));
}

export const CATEGORY_STYLES = {
  "Excellent Performer": { cls: "bg-emerald-50 text-emerald-900 border-emerald-200", dot: "bg-[#008000]", color: "#008000" },
  Excellent: { cls: "bg-emerald-50 text-emerald-900 border-emerald-200", dot: "bg-[#008000]", color: "#008000" },
  "Top Performer": { cls: "bg-emerald-50 text-emerald-900 border-emerald-200", dot: "bg-[#008000]", color: "#008000" },
  "Very Good": { cls: "bg-emerald-50 text-emerald-800 border-emerald-200", dot: "bg-[#50C878]", color: "#50C878" },
  "Good Performer": { cls: "bg-emerald-50 text-emerald-800 border-emerald-200", dot: "bg-[#50C878]", color: "#50C878" },
  Good: { cls: "bg-amber-50 text-amber-900 border-amber-200", dot: "bg-[#FFBF00]", color: "#FFBF00" },
  "Moderate Performer": { cls: "bg-amber-50 text-amber-900 border-amber-200", dot: "bg-[#FFBF00]", color: "#FFBF00" },
  "Needs Improvement": { cls: "bg-rose-50 text-rose-900 border-rose-200", dot: "bg-[#FF4433]", color: "#FF4433" },
  "Low Performer": { cls: "bg-red-50 text-red-950 border-red-200", dot: "bg-[#C41E3A]", color: "#C41E3A" },
  Poor: { cls: "bg-red-50 text-red-950 border-red-200", dot: "bg-[#C41E3A]", color: "#C41E3A" },
  "Not scored": { cls: "bg-slate-100 text-slate-600 border-slate-200", dot: "bg-slate-400", color: "#94A3B8" },
};

export const fmtDuration = (sec) => {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return "—";
  const s = Math.max(0, Math.round(Number(sec)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** Conjunctions and listed function words kept lowercase in Proper Case titles (except as first word). */
const PROPER_CASE_SMALL = new Set([
  "for", "and", "nor", "but", "by", "or", "yet", "so", "this", "to", "on", "with",
  "were", "was", "is", "are", "am",
]);

/** Domain / metric acronyms preserved when title-casing graph and KPI labels. */
const PROPER_CASE_ACRONYMS = {
  hsp: "HSP",
  antf: "ANTF",
  ncord: "NCORD",
  jmfc: "JMFC",
  mdt: "MDT",
  disha: "DISHA",
  ytd: "YTD",
  mh: "MH",
  ats: "ATS",
  mom: "MoM",
  co: "CO",
  do: "DO",
};

/**
 * Title-case a label for display (ALL CAPS unit names → Proper Case).
 * Keeps the listed conjunctions and function words lowercase except when they start the phrase.
 * Preserves known acronyms and tokens that already contain digits or currency/metric symbols.
 */
export function toProperCase(text) {
  if (text == null || text === "") return "";
  let wordIndex = 0;
  return String(text)
    .split(/(\s+|-|–|—|\/|\(|\)|\.|:|·|,)/g)
    .map((part) => {
      if (!part || /^[\s\-/.():·,]+$/.test(part)) return part;
      const lower = part.toLowerCase();
      const isFirst = wordIndex === 0;
      wordIndex += 1;
      if (PROPER_CASE_ACRONYMS[lower]) return PROPER_CASE_ACRONYMS[lower];
      // Keep metric / numeric tokens as authored (≤100m, 112, ₹, %).
      if (/[0-9≤≥₹%]/.test(part)) return part;
      if (!isFirst && PROPER_CASE_SMALL.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");
}

export const ROLE_LABELS = {
  admin: "Admin",
  approver: "Approver",
  state_viewer: "State viewer",
  range_viewer: "Range viewer",
  unit_editor: "Unit form filler",
  pending: "Pending approval",
};
