import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, MapPinned } from "lucide-react";
import {
  ResponsiveContainer, RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Tooltip,
} from "recharts";
import { Panel, CategoryBadge } from "@/components/Primitives";
import { useApi, errMsg } from "@/lib/api";
import {
  fmt, fmtDuration, slug, mapCategoryColor, mapLegendForDomain, toProperCase,
  MAP_NO_DATA_COLOR, MAP_NO_DATA_LABEL, CATEGORY_STYLES,
  rankBandsForMapDomain, categoryFromOverallRank,
} from "@/lib/format";
import { CHART, TipBox } from "@/lib/chartTheme";
import useMediaQuery from "@/hooks/useMediaQuery";
import { shortPeriod } from "@/lib/periodFilters";
import { performerFromScore } from "@/components/OverviewDishaScoreCards";
import OverviewStateTrend from "@/components/OverviewStateTrend";
import { isOverviewDeferredPanelsVisible } from "@/lib/overviewDeferredPanels";
import { displayRange } from "@/lib/rangeUnitFilters";
import geo from "@/data/maharashtra-districts.json";
/** Domains fetched for map coloring / side panel. */
const DOMAIN_OPTIONS = [
  { key: "conviction", label: "Conviction" },
  { key: "timeliness", label: "60-90 Charge Sheet" },
  { key: "emergency112", label: "112" },
  { key: "hsp", label: "HSP" },
  { key: "cybercrime", label: "Cyber" },
  { key: "training", label: "Training" },
];

/** Overview domain tiles → unit dashboard routes (matches AppShell / App.js). */
const DOMAIN_DASHBOARD_PATH = {
  conviction: "/conviction",
  timeliness: "/timeliness",
  emergency112: "/112",
  hsp: "/hsp",
  cybercrime: "/cybercrime",
  training: "/training",
};

/** Includes virtual Overall DISHA composite used by Overview score cards. */
const MAP_DOMAIN_OPTIONS = [
  { key: "disha", label: "Overall DISHA score" },
  ...DOMAIN_OPTIONS,
];

/**
 * Places that commonly appear as City / Rural / Railway units.
 * Bare names without a role (e.g. 112 "Chatrapati Sambhajinagar") map to city.
 */
const MULTI_ROLE_PLACES = new Set([
  "csnagar", "amravati", "mumbai", "nagpur", "nasik", "pune", "solapur", "thane",
  // 112 / commissioner feeds often omit City/(C) for these urban units.
  "mirabhyander", "pimprichinchwad", "navi mumbai",
]);

/**
 * Collapse renamed / abbreviated place spellings onto one token.
 * Longer patterns first so "chhatrapati sambhajinagar" wins over shorter fragments.
 */
function canonicalizePlace(place) {
  let p = place;
  const rules = [
    [/\b(chhatrapati|chatrapati)\s+sambhajinagar\b/g, "csnagar"],
    [/\bchh\s+sambhaji\s+n(?:agar)?\b/g, "csnagar"],
    [/\bc\s+s\s+nagar\b/g, "csnagar"],
    [/\baurangabad\b/g, "csnagar"],
    [/\bahilyanagar\b/g, "ahmednagar"],
    [/\bdharashiv\b/g, "osmanabad"],
    [/\bnashik\b/g, "nasik"],
    // HSP "Amaravati ®" vs Conviction "Amravati (R)".
    [/\bamaravati\b/g, "amravati"],
    // MiraBhayander / Mira Bhyander V.V. / Mira-Bhayandar / Cyber "Mira-Bhaindar-Vasai-Virar".
    [/\bmira[\s-]*bh(?:aindar|ayandar|ayander|ayender|yandar|yander)(?:[\s.\-]*v[\s.\-]*v)?\b.*/g, "mirabhyander"],
    [/\bmirabh(?:aindar|ayandar|ayander|ayender|yandar|yander)\b/g, "mirabhyander"],
    [/\bmb\s+vv\b/g, "mirabhyander"],
    // Pimpri Chinchwad / Cyber typo "Pimpari Chinchwad" / PCMC.
    [/\bpimpar[iy]\s+chinchwad\b/g, "pimprichinchwad"],
    [/\bpimpri\s+chinchwad\b/g, "pimprichinchwad"],
    [/\bpcmc\b|\bpcpc\b/g, "pimprichinchwad"],
  ];
  for (const [re, to] of rules) p = p.replace(re, to);
  return p.replace(/\s+/g, " ").trim();
}

/**
 * Stable identity for the same police unit across domains
 * (casing / (C)↔City / ®↔Rural / Rly↔Railway / renamed districts).
 */
function unitMatchKey(name) {
  // ® is used as Rural in HSP / some workbooks — preserve before stripping symbols.
  let s = String(name || "")
    .toLowerCase()
    .replace(/®/g, " rural ")
    .replace(/[().,_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let role = "";
  if (/\b(railway|railways|rly)\b/.test(s)) role = "rly";
  else if (/\b(city|urban|commissioner)\b/.test(s) || /(^|\s)c(\s|$)/.test(s)) role = "city";
  else if (/\brural\b/.test(s) || /(^|\s)r(\s|$)/.test(s)) role = "rural";

  let place = s
    .replace(/\b(railway|railways|rly|city|urban|rural|commissioner|police)\b/g, " ")
    .replace(/(^|\s)[cr](\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  place = canonicalizePlace(place);

  if (!role && MULTI_ROLE_PLACES.has(place)) role = "city";
  return role ? `${place} ${role}` : place;
}

function preferUnitName(current, candidate) {
  if (!current) return candidate;
  if (!candidate) return current;
  const curAllCaps = current === current.toUpperCase() && /[A-Z]/.test(current);
  const candAllCaps = candidate === candidate.toUpperCase() && /[A-Z]/.test(candidate);
  if (curAllCaps && !candAllCaps) return candidate;
  if (!curAllCaps && candAllCaps) return current;
  return candidate.length > current.length ? candidate : current;
}

/** Conviction unit spelling keyed by unitMatchKey — shared Overview map labels. */
function convictionNameByKey(convictionRows) {
  const byKey = {};
  (convictionRows || []).forEach((r) => {
    if (!r?.unit) return;
    const key = unitMatchKey(r.unit);
    if (key) byKey[key] = r.unit;
  });
  return byKey;
}

/**
 * Relabel domain rows to Conviction unit names when a match exists
 * (60-90 / 112 / HSP workbooks use different spellings for the same unit).
 */
function withConvictionUnitNames(rows, convictionRows) {
  const names = convictionNameByKey(convictionRows);
  if (!Object.keys(names).length) return rows || [];
  return (rows || []).map((r) => {
    if (!r?.unit) return r;
    const canon = names[unitMatchKey(r.unit)];
    if (!canon || canon === r.unit) return r;
    return { ...r, unit: canon, unit_source: r.unit };
  });
}

/** Per-unit equal average of the four domain scores (same definition as Overview DISHA gauge). */
/**
 * Overall DISHA unit rows: omit-null mean of six domain scores, then rank high→low
 * and club with Conviction / Combined Index policy rank_bands (not absolute score bands).
 */
function buildDishaRows(domainRows, policy) {
  const byUnit = {};
  DOMAIN_OPTIONS.forEach((o) => {
    (domainRows[o.key] || []).forEach((r) => {
      if (!r?.unit) return;
      const key = unitMatchKey(r.unit);
      if (!key) return;
      if (!byUnit[key]) {
        byUnit[key] = { unit: r.unit, range: "", scoresByDomain: {}, hasConvictionName: false };
      }
      // Overview DISHA map labels must match Conviction unit spelling/casing.
      if (o.key === "conviction") {
        byUnit[key].unit = r.unit;
        byUnit[key].hasConvictionName = true;
        if (r.range) byUnit[key].range = r.range;
      } else if (!byUnit[key].hasConvictionName) {
        byUnit[key].unit = preferUnitName(byUnit[key].unit, r.unit);
      }
      // Prefer Conviction range; otherwise keep the first non-empty range from any domain.
      if (!byUnit[key].range && r.range) byUnit[key].range = r.range;
      const v = r.overall_score;
      if (v != null && !Number.isNaN(Number(v))) {
        // One score per domain so name variants in the same feed do not skew the average.
        byUnit[key].scoresByDomain[o.key] = Number(v);
      }
    });
  });
  const rows = Object.values(byUnit).map(({ unit, range, scoresByDomain }) => {
    const scores = Object.values(scoresByDomain);
    const overall_score = scores.length
      ? scores.reduce((a, b) => a + b, 0) / scores.length
      : null;
    return {
      unit,
      range: range || "",
      overall_score,
      rank: null,
      category: "Not scored",
    };
  });
  const scored = rows
    .filter((r) => r.overall_score != null && !Number.isNaN(Number(r.overall_score)))
    .sort((a, b) => {
      const d = Number(b.overall_score) - Number(a.overall_score);
      if (d !== 0) return d;
      return String(a.unit || "").localeCompare(String(b.unit || ""));
    });
  const club = rankBandsForMapDomain("disha", policy);
  scored.forEach((r, i) => {
    r.rank = i + 1;
    r.category = categoryFromOverallRank(r.rank, club);
  });
  return rows;
}

/** Best and worst five units by overall score (API rank when every row has one). */
function rankExtremes(rows) {
  const seen = new Set();
  const scored = [];
  (rows || []).forEach((r) => {
    if (!r?.unit) return;
    if (r.overall_score == null || Number.isNaN(Number(r.overall_score))) return;
    if (seen.has(r.unit)) return;
    seen.add(r.unit);
    scored.push(r);
  });
  const useApiRank = scored.length > 0 && scored.every((r) => r.rank != null && !Number.isNaN(Number(r.rank)));
  const ordered = [...scored].sort((a, b) => {
    if (useApiRank) {
      const byRank = Number(a.rank) - Number(b.rank);
      if (byRank) return byRank;
    } else {
      const byScore = Number(b.overall_score) - Number(a.overall_score);
      if (byScore) return byScore;
    }
    return String(a.unit).localeCompare(String(b.unit));
  });
  const ranked = ordered.map((r, i) => ({
    unit: r.unit,
    overall_score: Number(r.overall_score),
    category: r.category,
    rank: useApiRank ? Number(r.rank) : i + 1,
  }));
  // Keep Top and Bottom disjoint: same take on both ends. 1–5 → Top only.
  const n = ranked.length;
  if (n <= 5) return { top: ranked, bottom: [] };
  const take = Math.min(5, Math.floor(n / 2));
  return {
    top: ranked.slice(0, take),
    bottom: ranked.slice(n - take).reverse(),
  };
}

const MAP_PANEL_TITLE = "text-sm font-semibold tracking-normal text-slate-700";
/** Shared body type for Top 5 / Bottom 5 / Legend rows. */
const MAP_PANEL_ITEM = "text-sm leading-snug text-slate-700";

function MapRankList({ title, rows, testId, onPick, selectedUnit }) {
  if (!rows.length) return null;
  return (
    <div data-testid={testId} className="min-w-0">
      <div className={MAP_PANEL_TITLE}>{title}</div>
      <div className="mt-2 flex flex-col gap-0.5">
        {rows.map((r) => {
          const active = selectedUnit === r.unit;
          const label = toProperCase(r.unit);
          return (
            <button
              key={r.unit}
              type="button"
              title={`${label}${r.overall_score != null ? ` · ${fmt(r.overall_score, 1)}` : ""}${r.rank ? ` · #${r.rank}` : ""}`}
              onClick={() => onPick(r)}
              className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 rounded-sm px-0.5 py-1 text-left ${MAP_PANEL_ITEM} transition-colors hover:bg-white/55 ${active ? "bg-white/70 font-semibold text-brand-navy" : "font-normal"}`}
              data-testid={`${testId}-${slug(r.unit)}`}
            >
              <span className="font-num shrink-0 text-slate-500 tabular-nums">#{r.rank}</span>
              <span className="break-words">{label}</span>
              <span className="inline-flex shrink-0 items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full border border-black/10"
                  style={{ background: mapCategoryColor(r.category) }}
                  aria-hidden
                />
                <span className="font-num min-w-[2.25rem] text-right tabular-nums text-slate-800">{fmt(r.overall_score, 1)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const DOMAIN_CARD_META = {
  conviction: { label: "Conviction", rateLabel: "Conviction Rate" },
  timeliness: { label: "60-90 Charge Sheet", rateLabel: "Within-Time Rate" },
  emergency112: { label: "112", rateLabel: "Average Response Time" },
  hsp: { label: "HSP", rateLabel: "Fatalities / Accidents" },
  cybercrime: { label: "Cyber", rateLabel: "Detection Rate" },
  training: { label: "Training", rateLabel: "% People Trained" },
};

/** Explicit unit → geo district when auto-match is ambiguous. */
const UNIT_DISTRICT = {
  "Ahilyanagar": "Ahmednagar",
  "Ahmednagar": "Ahmednagar",
  "Amravati (R)": "Amravati",
  "Amravati (C)": "Amravati",
  "Chh. Sambhaji N. (R)": "Aurangabad",
  "Chh. Sambhaji N. (C)": "Aurangabad",
  "Chh. Sambhaji N. Rly": "Aurangabad",
  "Dharashiv": "Osmanabad",
  "Osmanabad": "Osmanabad",
  "Mira Bhyander V.V. (C)": "Thane",
  "Mira-Bhayandar Vasai-Virar": "Thane",
  "Mira-Bhaindar-Vasai-Virar": "Thane",
  "Amaravati City": "Amravati",
  "Amaravati Rural": "Amravati",
  "Aurangabad City": "Aurangabad",
  "Aurangabad Rural": "Aurangabad",
  "Aurangabad Railways": "Aurangabad",
  "Mumbai City": "Mumbai",
  "Mumbai (C)": "Mumbai",
  "Mumbai Rly": "Mumbai",
  "Mumbai Railways": "Mumbai",
  "Nagpur City": "Nagpur",
  "Nagpur Railway": "Nagpur",
  "Nashik City": "Nashik",
  "Nashik Rural": "Nashik",
  "Navi Mumbai": "Thane",
  "MiraBhayander": "Thane",
  "Pune City": "Pune",
  "Pune Rural": "Pune",
  "Pune Railway": "Pune",
  "Solapur City": "Solapur",
  "Solapur Rural": "Solapur",
  "Thane City": "Thane",
  "Thane Rural": "Thane",
  "Nagpur (C)": "Nagpur",
  "Nagpur (R)": "Nagpur",
  "Nagpur Rural": "Nagpur",
  "Nagpur Rly": "Nagpur",
  "Nasik (C)": "Nashik",
  "Nasik (R)": "Nashik",
  "Navi Mumbai (C)": "Thane",
  "Pimpri Chinchwad (C)": "Pune",
  "Pimpri Chinchwad": "Pune",
  "Pimpari Chinchwad": "Pune",
  "Pune (C)": "Pune",
  "Pune (R)": "Pune",
  "Pune Rly": "Pune",
  "Solapur (C)": "Solapur",
  "Solapur (R)": "Solapur",
  "Thane (C)": "Thane",
  "Thane (R)": "Thane",
  "BRIHAN MUMBAI CITY": "Mumbai",
  "AMRAVATI CITY": "Amravati",
  "AMRAVATI RURAL": "Amravati",
  "CHHATRAPATI SAMBHAJINAGAR CITY": "Aurangabad",
  "CHHATRAPATI SAMBHAJINAGAR (RURAL)": "Aurangabad",
  "RAILWAY CHHATRAPATI SAMBHAJINAGAR": "Aurangabad",
  "Mira-Bhayandar, Vasai-Virar Police Commissioner": "Thane",
  "NAGPUR CITY": "Nagpur",
  "NAGPUR RURAL": "Nagpur",
  "RAILWAY NAGPUR": "Nagpur",
  "NASHIK CITY": "Nashik",
  "NASHIK RURAL": "Nashik",
  "NAVI MUMBAI": "Thane",
  "PIMPRI-CHINCHWAD": "Pune",
  "PUNE CITY": "Pune",
  "PUNE RURAL": "Pune",
  "RAILWAY PUNE": "Pune",
  "RAILWAY MUMBAI": "Mumbai",
  "SOLAPUR CITY": "Solapur",
  "SOLAPUR RURAL": "Solapur",
  "THANE CITY": "Thane",
  "THANE RURAL": "Thane",
  "AHILYANAGAR": "Ahmednagar",
  "Amaravati ®": "Amravati",
  "Amravati City": "Amravati",
  "Chh. Sambhaji N. ®": "Aurangabad",
  "Mumbai city": "Mumbai",
  "Nagpur city": "Nagpur",
  "Nagpur ®": "Nagpur",
  "Nasik city": "Nashik",
  "Nasik ®": "Nashik",
  "PCMC": "Pune",
  "Pune city": "Pune",
  "Pune ®": "Pune",
  "Solapur city": "Solapur",
  "Solapur ®": "Solapur",
  "Thane city": "Thane",
  "Thane ®": "Thane",
  "Amravati Rural": "Amravati",
  "Amravati City": "Amravati",
  "Chhatrapati Sambhajinagar City": "Aurangabad",
  "Chhatrapati Sambhajinagar Rural": "Aurangabad",
  "Mira-Bhayandar Vasai-Virar": "Thane",
  "Mira-Bhayandar": "Thane",
  "Nagpur City": "Nagpur",
  "Nashik City": "Nashik",
  "Nashik Rural": "Nashik",
};

/** Prefer City → Rural → Railway ordering when fanning markers in a district. */
function unitMarkerSortKey(name) {
  const k = unitMatchKey(name);
  if (k.endsWith(" city")) return `0:${k}`;
  if (k.endsWith(" rural")) return `1:${k}`;
  if (k.endsWith(" rly")) return `2:${k}`;
  return `3:${k}`;
}

function unitRole(name) {
  const k = unitMatchKey(name);
  if (k.endsWith(" city")) return "city";
  if (k.endsWith(" rural")) return "rural";
  if (k.endsWith(" rly")) return "rly";
  return null;
}

function angleDelta(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

/**
 * Spread multiple units around a district centroid in screen pixels so dots stay
 * distinct without drifting into neighbouring districts.
 * (Older lon/lat offsets of ~0.58° pushed Nagpur City onto Wardha, etc.)
 * City → west, Rural → east, Railway → north when those roles are present.
 */
function multiUnitPixelOffsets(ordered, mapW) {
  const n = ordered.length;
  if (n <= 1) return [{ dx: 0, dy: 0, angle: -Math.PI / 2 }];

  // ~8–14px — enough to separate City/Rural/Rly without leaving the home polygon.
  const baseR = Math.max(8, Math.min(14, Math.round(mapW * 0.014))) * (n >= 3 ? 1.12 : 1);
  const roleAngles = {
    city: Math.PI, // west
    rural: 0, // east
    rly: -Math.PI / 2, // north
  };

  const angles = new Array(n).fill(null);
  const claimedRoles = new Set();
  ordered.forEach((r, i) => {
    const role = unitRole(r.unit);
    if (role && !claimedRoles.has(role)) {
      angles[i] = roleAngles[role];
      claimedRoles.add(role);
    }
  });

  const even = Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2 - Math.PI / 2);
  let ei = 0;
  for (let i = 0; i < n; i += 1) {
    if (angles[i] != null) continue;
    let picked = even[i];
    for (let attempt = 0; attempt < n * 2; attempt += 1) {
      const cand = even[ei % n] + Math.floor(ei / n) * 0.2;
      ei += 1;
      const clash = angles.some((a) => a != null && angleDelta(a, cand) < 0.55);
      if (!clash) {
        picked = cand;
        break;
      }
    }
    angles[i] = picked;
  }

  return angles.map((angle) => ({
    dx: Math.cos(angle) * baseR,
    dy: Math.sin(angle) * baseR,
    angle,
  }));
}

/** Push clustered markers apart in screen space until each pair clears minDist. */
function separateClusterDots(points, minDist = 18) {
  const byDist = {};
  points.forEach((p, idx) => {
    (byDist[p.district] || (byDist[p.district] = [])).push(idx);
  });
  Object.values(byDist).forEach((idxs) => {
    if (idxs.length < 2) return;
    for (let pass = 0; pass < 10; pass += 1) {
      let moved = false;
      for (let i = 0; i < idxs.length; i += 1) {
        for (let j = i + 1; j < idxs.length; j += 1) {
          const a = points[idxs[i]];
          const b = points[idxs[j]];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.01;
          if (dist >= minDist) continue;
          const push = (minDist - dist) / 2;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
          // Keep label leaders attached to the moved dots.
          a.lx -= ux * push;
          a.ly -= uy * push;
          b.lx += ux * push;
          b.ly += uy * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
  });
  return points;
}

const ALIASES = {
  ahmednagar: ["ahilyanagar"],
  aurangabad: ["chh sambhaji n", "chhatrapati sambhajinagar", "chatrapati sambhajinagar", "c s nagar"],
  osmanabad: ["dharashiv"],
  nashik: ["nasik"],
  mumbai: ["mumbai city", "mumbai suburban"],
  thane: [
    "mira bhyander", "mira bhayander", "mira bhayandar", "mira bhaindar",
    "mira bhayandar vasai virar", "mira bhaindar vasai virar", "mb vv", "navi mumbai",
  ],
  pune: ["pimpri chinchwad", "pimpari chinchwad", "pcpc", "pcmc"],
};

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[®().,_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function districtKey(name) {
  return norm(name).replace(/\s+(rural|city|rly|urban)$/g, "").trim();
}

function findUnitRow(list, unitName) {
  if (!list?.length || !unitName) return null;
  const key = unitMatchKey(unitName);
  const byKey = list.find((r) => unitMatchKey(r.unit) === key);
  if (byKey) return byKey;
  const n = districtKey(unitName);
  const exact = list.find((r) => districtKey(r.unit) === n);
  if (exact) return exact;
  return list.find((r) => {
    const u = districtKey(r.unit);
    return u.length >= 4 && (u.includes(n) || n.includes(u));
  }) || null;
}

function avg(vals) {
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/** Statewide summary row shaped like a unit score row for DomainSnapshotCard / radar. */
function stateDomainRow(domainKey, rows, overviewTotals) {
  const list = rows || [];
  const tot = overviewTotals || {};
  const scored = list.filter((r) => r.overall_score != null);
  const overall = tot.avg_overall_score ?? avg(scored.map((r) => r.overall_score));
  if (overall == null && !list.length) return null;

  let latestRate = tot.latest_rate;
  if (latestRate == null && domainKey !== "hsp") {
    const ld = list.reduce((s, r) => s + (r.latest_den || 0), 0);
    const ln = list.reduce((s, r) => s + (r.latest_num || 0), 0);
    latestRate = ld > 0 ? (100 * ln) / ld : avg(list.map((r) => r.latest_rate).filter((v) => v != null));
  }
  if (latestRate == null && domainKey === "hsp") {
    const la = list.reduce((s, r) => s + (r.latest_accidents || 0), 0);
    const lk = list.reduce((s, r) => s + (r.latest_killed || 0), 0);
    latestRate = la > 0 ? (100 * lk) / la : null;
  }

  // Statewide card badge should reflect the average score band, not the modal unit category.
  const cat = overall != null ? performerFromScore(overall) : districtCategory(scored);

  const unitTimes = list
    .map((r) => r.latest_total_sec)
    .filter((v) => v != null && Number.isFinite(Number(v)))
    .map(Number);
  const latestTotalSec = domainKey === "emergency112"
    ? (tot.latest_total_sec ?? (unitTimes.length ? avg(unitTimes) : null))
    : null;

  return {
    unit: "Maharashtra (statewide)",
    overall_score: overall,
    rank: null,
    category: cat,
    latest_rate: latestRate,
    latest_total_sec: latestTotalSec,
    latest_accidents: tot.total_accidents ?? list.reduce((s, r) => s + (r.latest_accidents || 0), 0),
    latest_killed: tot.total_killed ?? list.reduce((s, r) => s + (r.latest_killed || 0), 0),
    latest_injured: tot.total_injured ?? list.reduce((s, r) => s + (r.latest_injured || 0), 0),
    unit_count: tot.unit_count ?? list.length,
    scored_count: tot.scored_count ?? scored.length,
  };
}

function fmtIntSafe(v) {
  if (v == null || Number.isNaN(v)) return "—";
  return Math.round(Number(v)).toLocaleString("en-IN");
}

/** Primary series field on executive.period_trend for each domain. */
function trendFieldForDomain(domainKey) {
  if (domainKey === "hsp") return "fatality_per_100";
  if (domainKey === "emergency112") return "closure_rate";
  if (domainKey === "cybercrime") return "detection_pct";
  return "rate";
}

function sliceTrendByFilter(periodTrend, base, latest) {
  const list = periodTrend || [];
  if (!list.length) return [];
  if (!base && !latest) return list;
  let lo = base ? list.findIndex((p) => p.period === base) : 0;
  let hi = latest ? list.findIndex((p) => p.period === latest) : list.length - 1;
  if (lo < 0) lo = 0;
  if (hi < 0) hi = list.length - 1;
  if (lo > hi) [lo, hi] = [hi, lo];
  return list.slice(lo, hi + 1);
}

/** KPI pair used when period_trend collapses to fewer than 2 points. */
function trendFallbackPair(domainKey, overviewSnap, filterBase, filterLatest) {
  const ex = overviewSnap?.executive;
  const k = ex?.kpis || {};
  const tot = overviewSnap?.totals || {};
  const full = ex?.period_trend || [];
  const bPeriod = filterBase || overviewSnap?.base;
  const lPeriod = filterLatest || overviewSnap?.latest;
  const pair = [];
  if (domainKey === "hsp") {
    const b = full.find((p) => p.period === bPeriod) || full.find((p) => p.period === overviewSnap?.base);
    const l = full.find((p) => p.period === lPeriod) || full.find((p) => p.period === overviewSnap?.latest);
    if (b?.fatality_per_100 != null) pair.push(Number(b.fatality_per_100));
    if (l?.fatality_per_100 != null) pair.push(Number(l.fatality_per_100));
  } else if (domainKey === "emergency112") {
    // 112 executive KPIs use pct_100m / closure_rate — not base_rate / latest_rate.
    const candidates = [
      k.base_pct_100m ?? k.base_closure_rate ?? tot.base_rate,
      k.latest_pct_100m ?? k.latest_closure_rate ?? tot.latest_rate,
    ];
    for (const v of candidates) {
      if (v != null && v !== "" && Number.isFinite(Number(v))) pair.push(Number(v));
    }
  } else if (domainKey === "cybercrime") {
    const candidates = [
      k.base_detection_pct ?? tot.base_rate,
      k.latest_detection_pct ?? tot.latest_rate,
    ];
    for (const v of candidates) {
      if (v != null && v !== "" && Number.isFinite(Number(v))) pair.push(Number(v));
    }
  } else {
    if (k.base_rate != null) pair.push(Number(k.base_rate));
    else if (tot.base_rate != null) pair.push(Number(tot.base_rate));
    if (k.latest_rate != null) pair.push(Number(k.latest_rate));
    else if (tot.latest_rate != null) pair.push(Number(tot.latest_rate));
  }
  return pair.filter((v) => Number.isFinite(v));
}

/** Selected-period grains that still need a sparkline (multi-bucket periods). */
const SELECTED_PERIOD_TREND_GRAINS = new Set(["quarterly", "half_yearly", "ytd"]);

/**
 * Statewide metric values for the Overview top date filter.
 * Prefer the shared filter window (not domain-clamped base/latest): domains like 112 have a
 * shorter series, so clamping often collapses Base→Latest to one month and hides the sparkline.
 * When the filter Base label is missing from a domain series, sliceTrendByFilter starts at the
 * first available period so the overlap still plots.
 * Returns { values, startPeriod, endPeriod } so labels can follow the plotted months
 * (e.g. Training monthly series may start after the Overview Base filter).
 *
 * When Selected period + quarterly/half-yearly/YTD, expand Base to the first point in
 * period_trend so the sparkline still has ≥2 buckets ending at the selected period.
 */
function statewideTrendSeries(domainKey, overviewSnap, filterWindow) {
  const ex = overviewSnap?.executive;
  const field = trendFieldForDomain(domainKey);
  const full = ex?.period_trend || [];
  let winBase = filterWindow?.base || overviewSnap?.base;
  let winLatest = filterWindow?.latest || overviewSnap?.latest;
  if (
    filterWindow?.expandSelectedTrend
    && winBase
    && winLatest
    && winBase === winLatest
    && full.length >= 2
  ) {
    winBase = full[0]?.period || winBase;
  }
  let sliced = sliceTrendByFilter(full, winBase, winLatest);
  let points = sliced
    .map((p) => ({ period: p?.period, value: p?.[field] }))
    .map((p) => ({
      period: p.period,
      value: (p.value == null || p.value === "" ? null : Number(p.value)),
    }))
    .filter((p) => p.value != null && Number.isFinite(p.value));
  // Domain-clamped single period (or empty overlap): retry with domain endpoints, then KPI pair.
  if (points.length < 2) {
    sliced = sliceTrendByFilter(ex?.period_trend, overviewSnap?.base, overviewSnap?.latest);
    points = sliced
      .map((p) => ({ period: p?.period, value: p?.[field] }))
      .map((p) => ({
        period: p.period,
        value: (p.value == null || p.value === "" ? null : Number(p.value)),
      }))
      .filter((p) => p.value != null && Number.isFinite(p.value));
  }
  if (points.length >= 2) {
    return {
      values: points.map((p) => p.value),
      startPeriod: points[0].period || winBase,
      endPeriod: points[points.length - 1].period || winLatest,
    };
  }
  const fallback = trendFallbackPair(domainKey, overviewSnap, winBase, winLatest);
  return {
    values: fallback,
    startPeriod: winBase,
    endPeriod: winLatest,
  };
}

function categoryTrendColor(category) {
  return (CATEGORY_STYLES[category] || CATEGORY_STYLES["Not scored"]).color;
}

/** Trend line for domain cards — ~56% of card width (30% less than prior 80%); unit count on the right. */
function DomainSparkline({ values, stroke = "#0F3D5E", testId, startLabel, endLabel, trailing }) {
  const pts = (values || [])
    .map((v) => (v == null || v === "" ? null : Number(v)))
    .filter((v) => v != null && Number.isFinite(v));
  if (pts.length < 2) {
    return (
      <div className="flex items-center justify-between gap-3 min-w-0" data-testid={testId}>
        <span className="inline-flex h-9 w-[56%] min-w-0 items-center text-[11px] text-slate-400">
          No trend
        </span>
        {trailing}
      </div>
    );
  }
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const w = 160;
  const h = 36;
  const pad = 5; // room for point dots at the edges
  const span = max - min || 1;
  const coords = pts.map((v, i) => ({
    x: pad + (i / (pts.length - 1)) * (w - pad * 2),
    y: h - pad - ((v - min) / span) * (h - pad * 2),
  }));
  const path = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
    .join(" ");
  const color = stroke;
  const showEnds = !!(startLabel && endLabel && startLabel !== endLabel);
  return (
    <div className="flex items-center justify-between gap-3 min-w-0" data-testid={testId}>
      <div className="w-[56%] min-w-0">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-9 w-full"
          preserveAspectRatio="none"
          role="img"
          aria-label={
            showEnds
              ? `Domain trend from ${startLabel} to ${endLabel}`
              : "Domain trend for selected periods"
          }
        >
          <path
            d={path}
            fill="none"
            stroke={color}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {coords.map((c, i) => (
            <circle
              key={`dot-${i}`}
              cx={c.x}
              cy={c.y}
              r={i === coords.length - 1 ? 2.6 : 1.9}
              fill={color}
              stroke="#fff"
              strokeWidth="0.9"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {showEnds ? (
          <div className="flex justify-between gap-1 mt-0.5 text-[9px] leading-tight text-slate-400 font-medium">
            <span className="truncate max-w-[48%]" title={startLabel}>{startLabel}</span>
            <span className="truncate max-w-[48%] text-right" title={endLabel}>{endLabel}</span>
          </div>
        ) : null}
      </div>
      {trailing}
    </div>
  );
}

function DomainSnapshotCard({
  domainKey,
  row,
  trendValues,
  trendStartLabel,
  trendEndLabel,
  showTrend = true,
}) {
  const meta = DOMAIN_CARD_META[domainKey];
  const href = DOMAIN_DASHBOARD_PATH[domainKey];
  const missing = !row || row.overall_score == null;
  let metric = "—";
  if (!missing) {
    if (domainKey === "hsp") {
      metric = `${fmtIntSafe(row.latest_killed)} / ${fmtIntSafe(row.latest_accidents)}`;
    } else if (domainKey === "emergency112") {
      metric = fmtDuration(row.latest_total_sec);
    } else if (row.latest_rate != null) {
      metric = `${fmt(row.latest_rate)}%`;
    }
  }
  const unitOrRank = row?.rank != null
    ? `#${row.rank}`
    : (row?.scored_count != null || row?.unit_count != null
      ? `${row.scored_count ?? row.unit_count} units`
      : "avg");
  const body = (
    <>
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="text-[11px] tracking-[0.12em] font-bold text-slate-500 truncate">{toProperCase(meta.label)}</div>
        {row?.category ? <CategoryBadge value={row.category} /> : null}
      </div>
      {missing ? (
        <div className="text-xs text-slate-400 mt-1">No matching unit</div>
      ) : (
        <div className="mt-1.5 space-y-1">
          {showTrend ? (
            <DomainSparkline
              values={trendValues}
              stroke={categoryTrendColor(row?.category)}
              startLabel={trendStartLabel}
              endLabel={trendEndLabel}
              testId={`map-domain-trend-${domainKey}`}
              trailing={(
                <span className="font-num text-xs text-slate-600 shrink-0 tabular-nums">
                  {unitOrRank}
                </span>
              )}
            />
          ) : (
            <div
              className="flex items-end justify-between gap-3 min-w-0"
              data-testid={`map-domain-score-${domainKey}`}
            >
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400 font-medium">{toProperCase("Performance score")}</div>
                <div className="font-num text-xl font-semibold text-slate-900 tabular-nums leading-tight mt-0.5">
                  {fmt(row.overall_score)}
                </div>
              </div>
              <span className="font-num text-xs text-slate-600 shrink-0 tabular-nums pb-0.5">
                {unitOrRank}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="truncate">{toProperCase(meta.rateLabel)}</span>
            <span className="font-num font-semibold text-slate-800 shrink-0">{metric}</span>
          </div>
        </div>
      )}
    </>
  );
  const cardClass =
    "block w-full text-left rounded-sm border border-slate-200 bg-white px-2.5 py-2 shadow-sm shadow-slate-900/5 transition-shadow hover:shadow-md hover:shadow-slate-900/10 hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy/40";
  if (href) {
    return (
      <Link
        to={href}
        className={cardClass}
        data-testid={`map-domain-card-${domainKey}`}
        aria-label={`Open ${meta.label} dashboard`}
      >
        {body}
      </Link>
    );
  }
  return (
    <div className={cardClass} data-testid={`map-domain-card-${domainKey}`}>
      {body}
    </div>
  );
}

function UnitDomainRadar({ snapshots, replayKey = "state" }) {
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const data = (snapshots || []).map((d) => ({
    subject: DOMAIN_CARD_META[d.key]?.label || d.key,
    score: d.row?.overall_score == null || Number.isNaN(Number(d.row.overall_score))
      ? 0
      : Number(d.row.overall_score),
    fullMark: 100,
  }));
  const hasAny = (snapshots || []).some((d) => d.row?.overall_score != null);
  if (!hasAny) {
    return <div className="text-xs text-slate-400 py-6 text-center">No domain scores for this unit</div>;
  }
  // Fingerprint scores so filter/period changes also replay the grow-in.
  const scoreSig = data.map((d) => `${d.subject}:${d.score}`).join("|");
  return (
    <div className="h-[200px] w-full min-w-0" data-testid="map-unit-radar">
      <ResponsiveContainer width="100%" height={200}>
        <RadarChart
          key={`${replayKey}|${scoreSig}`}
          data={data}
          cx="50%"
          cy="52%"
          outerRadius="58%"
        >
          <PolarGrid stroke={CHART.grid} />
          <PolarAngleAxis
            dataKey="subject"
            tick={{ fill: CHART.tick, fontSize: 10, fontWeight: 600 }}
          />
          <PolarRadiusAxis
            angle={90}
            domain={[0, 100]}
            tick={{ fill: CHART.tick, fontSize: 10 }}
            tickCount={5}
          />
          <Tooltip content={<TipBox />} />
          <Radar
            name="Score"
            dataKey="score"
            stroke={CHART.navy}
            fill={CHART.navy}
            fillOpacity={0.28}
            strokeWidth={2}
            isAnimationActive={!reduceMotion}
            animationBegin={reduceMotion ? 0 : CHART.radarAnimationBegin}
            animationDuration={reduceMotion ? 0 : CHART.radarAnimationDuration}
            animationEasing={CHART.radarAnimationEasing}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Prefer the most common unit category in a district; ties break toward the lower score. */
function districtCategory(list) {
  const scored = list.filter((r) => r.category && r.category !== "Not scored");
  if (!scored.length) return null;
  const counts = {};
  scored.forEach((r) => { counts[r.category] = (counts[r.category] || 0) + 1; });
  const maxCount = Math.max(...Object.values(counts));
  const tied = Object.keys(counts).filter((c) => counts[c] === maxCount);
  if (tied.length === 1) return tied[0];
  const byCat = {};
  scored.forEach((r) => {
    if (!tied.includes(r.category) || r.overall_score == null) return;
    (byCat[r.category] || (byCat[r.category] = [])).push(r.overall_score);
  });
  let best = tied[0];
  let bestAvg = Infinity;
  tied.forEach((c) => {
    const vals = byCat[c] || [];
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : Infinity;
    if (avg < bestAvg) {
      bestAvg = avg;
      best = c;
    }
  });
  return best;
}

function ringCentroid(ring) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[j];
    const [x1, y1] = ring[i];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-9) {
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }
  return [cx / (6 * a), cy / (6 * a)];
}

function geomCentroid(geom) {
  if (geom.type === "Polygon") return ringCentroid(geom.coordinates[0]);
  if (geom.type === "MultiPolygon") {
    let best = null;
    let bestArea = -1;
    geom.coordinates.forEach((poly) => {
      const ring = poly[0];
      let a = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      }
      a = Math.abs(a / 2);
      if (a > bestArea) {
        bestArea = a;
        best = ringCentroid(ring);
      }
    });
    return best;
  }
  return null;
}

function projectFactory(features, width, height, pad = 16) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (coords) => {
    if (!coords?.length) return;
    if (typeof coords[0] === "number") {
      const [x, y] = coords;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      return;
    }
    coords.forEach(walk);
  };
  features.forEach((f) => walk(f.geometry.coordinates));
  const dx = maxX - minX || 1;
  const dy = maxY - minY || 1;
  const scale = Math.min((width - pad * 2) / dx, (height - pad * 2) / dy);
  const ox = (width - dx * scale) / 2;
  const oy = (height - dy * scale) / 2;
  const project = ([x, y]) => [ox + (x - minX) * scale, height - (oy + (y - minY) * scale)];
  const ringPath = (ring) => ring.map((p, i) => `${i ? "L" : "M"}${project(p).join(",")}`).join(" ") + "Z";
  const geomPath = (geom) => {
    if (geom.type === "Polygon") return geom.coordinates.map(ringPath).join(" ");
    if (geom.type === "MultiPolygon") {
      return geom.coordinates.map((poly) => poly.map(ringPath).join(" ")).join(" ");
    }
    return "";
  };
  return { project, geomPath };
}

function resolveDistrict(unit, districtNames) {
  if (UNIT_DISTRICT[unit]) return UNIT_DISTRICT[unit];
  const uKey = districtKey(unit);
  const exact = districtNames.find((d) => districtKey(d) === uKey);
  if (exact) return exact;
  for (const d of districtNames) {
    const dKey = districtKey(d);
    const aliases = [dKey, ...(ALIASES[dKey] || []).map(norm)];
    if (aliases.some((a) => uKey === a || uKey.includes(a) || a.includes(uKey))) return d;
  }
  return null;
}

function labelSize(name, fontSize = 11) {
  // Approx Source Sans glyph width — keep boxes conservative so names never overlap
  const w = Math.max(28, String(name).length * fontSize * 0.58);
  const h = fontSize + 4;
  return { w, h };
}

/**
 * Push label boxes apart until none overlap (or max passes), but never let a
 * label drift farther than maxLeader from its marker — otherwise names land on
 * neighbouring districts (e.g. Amravati (R) over Nagpur).
 */
function resolveLabelOverlaps(points, mapW, mapH, pad = 4) {
  const maxLeader = Math.max(28, Math.min(48, Math.round(mapW * 0.05)));
  const items = points.map((p) => {
    const { w, h } = labelSize(p.unit);
    return {
      ...p,
      lw: w,
      lh: h,
      lx: p.lx,
      ly: p.ly,
      homeLx: p.lx,
      homeLy: p.ly,
    };
  });
  const clampBox = (p) => {
    p.lx = Math.max(2, Math.min(mapW - p.lw - 2, p.lx));
    p.ly = Math.max(p.lh, Math.min(mapH - 2, p.ly));
  };
  const clampLeader = (p) => {
    const dx = p.lx - p.x;
    const dy = p.ly - p.y;
    const d = Math.hypot(dx, dy);
    if (d > maxLeader && d > 0.01) {
      const s = maxLeader / d;
      p.lx = p.x + dx * s;
      p.ly = p.y + dy * s;
    }
  };
  const settle = (p) => {
    clampBox(p);
    clampLeader(p);
    clampBox(p);
  };
  items.forEach(settle);

  for (let pass = 0; pass < 40; pass += 1) {
    let moved = false;
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        const ax0 = a.lx;
        const ay0 = a.ly - a.lh;
        const ax1 = a.lx + a.lw;
        const ay1 = a.ly;
        const bx0 = b.lx;
        const by0 = b.ly - b.lh;
        const bx1 = b.lx + b.lw;
        const by1 = b.ly;
        const overlapX = Math.min(ax1, bx1) - Math.max(ax0, bx0);
        const overlapY = Math.min(ay1, by1) - Math.max(ay0, by0);
        if (overlapX <= pad || overlapY <= pad) continue;
        const pushX = (overlapX + pad) / 2;
        const pushY = (overlapY + pad) / 2;
        const acx = (ax0 + ax1) / 2;
        const bcx = (bx0 + bx1) / 2;
        const acy = (ay0 + ay1) / 2;
        const bcy = (by0 + by1) / 2;
        if (Math.abs(acx - bcx) >= Math.abs(acy - bcy)) {
          if (acx <= bcx) {
            a.lx -= pushX;
            b.lx += pushX;
          } else {
            a.lx += pushX;
            b.lx -= pushX;
          }
        } else if (acy <= bcy) {
          a.ly -= pushY;
          b.ly += pushY;
        } else {
          a.ly += pushY;
          b.ly -= pushY;
        }
        settle(a);
        settle(b);
        moved = true;
      }
    }
    // Soft pull back toward the preferred (near-marker) slot so labels don't wander.
    items.forEach((p) => {
      p.lx += (p.homeLx - p.lx) * 0.08;
      p.ly += (p.homeLy - p.ly) * 0.08;
      settle(p);
    });
    if (!moved) break;
  }
  return items;
}

export default function MaharashtraMap({
  overview,
  domain: domainProp,
  trendBase,
  trendLatest,
  comparison = "base_vs_latest",
  periodGrain = "monthly",
}) {
  const api = useApi();
  const [domainInternal, setDomainInternal] = useState(domainProp || "disha");
  const domain = domainProp ?? domainInternal;
  const [domainRows, setDomainRows] = useState({});
  const [policy, setPolicy] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [size, setSize] = useState({ w: 720, h: 520 });
  // Selected period: trend for Quarterly / Half-yearly / YTD; Performance score for Monthly / Yearly.
  // Base vs Latest: trend whenever Base and Latest differ.
  const showDomainTrend = comparison === "selected"
    ? SELECTED_PERIOD_TREND_GRAINS.has(periodGrain || "monthly")
    : !!(trendBase && trendLatest && trendBase !== trendLatest);

  // Domain is selected via Overview DISHA gauge cards.
  useEffect(() => {
    if (domainProp == null) return undefined;
    if (!MAP_DOMAIN_OPTIONS.some((o) => o.key === domainProp)) return undefined;
    setDomainInternal(domainProp);
    return undefined;
  }, [domainProp]);

  // Live rank-clubbing rules so Legend matches Admin Policy for the selected gauge.
  useEffect(() => {
    let cancelled = false;
    api("get", "/policy")
      .then((r) => {
        if (!cancelled) setPolicy(r?.policy || null);
      })
      .catch(() => {
        if (!cancelled) setPolicy(null);
      });
    return () => { cancelled = true; };
  }, [api]);

  const legendItems = useMemo(
    () => mapLegendForDomain(domain, policy),
    [domain, policy],
  );

  useEffect(() => {
    const onResize = () => {
      const gutter = window.innerWidth < 640 ? 32 : window.innerWidth < 1024 ? 64 : 160;
      const avail = Math.max(280, window.innerWidth - gutter);
      const w = Math.round(Math.min(920, avail));
      setSize({ w, h: Math.round(w * (window.innerWidth < 640 ? 0.85 : 0.72)) });
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const available = DOMAIN_OPTIONS.filter((o) => overview?.[o.key]);
    if (!available.length) {
      setDomainRows({});
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all(
      available.map((o) => {
        const snap = overview[o.key];
        const params = {
          domain: o.key,
          type: snap.type,
          base: snap.base,
          latest: snap.latest,
        };
        // Conviction / timeliness / 112 / HSP all use grain-aware periods (e.g. YTD Jan 2024).
        if (snap.period_grain) params.grain = snap.period_grain;
        return api("get", "/dashboard", { params })
          .then((d) => [o.key, d.rows || []])
          .catch(() => [o.key, []]);
      }),
    )
      .then((entries) => {
        if (!cancelled) setDomainRows(Object.fromEntries(entries));
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [api, overview]);

  const rows = useMemo(() => {
    if (domain === "disha") return buildDishaRows(domainRows, policy);
    if (domain === "conviction") return domainRows.conviction || [];
    // 60-90 / 112 / HSP: same unit labels as Conviction & Overall DISHA.
    return withConvictionUnitNames(domainRows[domain], domainRows.conviction);
  }, [domain, domainRows, policy]);

  const districtNames = useMemo(
    () => (geo.features || []).map((f) => f.properties.district),
    [],
  );

  const centroids = useMemo(() => {
    const m = {};
    (geo.features || []).forEach((f) => {
      const c = geomCentroid(f.geometry);
      if (c) m[f.properties.district] = c;
    });
    return m;
  }, []);

  const { project, geomPath } = useMemo(
    () => projectFactory(geo.features || [], size.w, size.h),
    [size.w, size.h],
  );

  const markers = useMemo(() => {
    const byDist = {};
    rows.forEach((r) => {
      const dist = resolveDistrict(r.unit, districtNames);
      if (!dist || !centroids[dist]) return;
      (byDist[dist] || (byDist[dist] = [])).push(r);
    });

    const districtScores = {};
    const districtCats = {};
    Object.entries(byDist).forEach(([dist, list]) => {
      const vals = list.map((r) => r.overall_score).filter((v) => v != null);
      districtScores[dist] = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
      districtCats[dist] = districtCategory(list);
    });
    const districtColors = {};
    Object.entries(districtCats).forEach(([dist, cat]) => {
      districtColors[dist] = mapCategoryColor(cat);
    });
    const covered = Object.values(districtCats).filter(Boolean).length;

    const raw = [];
    // Plot every unit on the map (Overall DISHA and single-domain views).
    // District fill still uses the district composite score / category.
    Object.entries(byDist).forEach(([dist, list]) => {
      const [lon, lat] = centroids[dist];
      const [cx, cy] = project([lon, lat]);
      const n = list.length;
      const ordered = [...list].sort((a, b) => (
        unitMarkerSortKey(a.unit).localeCompare(unitMarkerSortKey(b.unit))
      ));
      const offsets = multiUnitPixelOffsets(ordered, size.w);
      ordered.forEach((r, i) => {
        const off = offsets[i] || { dx: 0, dy: 0, angle: -Math.PI / 2 };
        // Pixel fan-out from the district centroid (not lon/lat) keeps dots home.
        const x = cx + off.dx;
        const y = cy + off.dy;
        const labelR = n === 1 ? 0 : Math.max(10, Math.min(16, Math.round(size.w * 0.016)));
        const lx = x + (n === 1 ? 8 : Math.cos(off.angle) * labelR + 4);
        const ly = y + (n === 1 ? 3 : Math.sin(off.angle) * labelR * 0.85);
        raw.push({
          ...r,
          district: dist,
          districtScore: districtScores[dist],
          districtCategory: districtCats[dist],
          clusterSize: n,
          x,
          y,
          lx,
          ly,
        });
      });
    });

    // Enforce a minimum pixel gap between dots that share a district.
    separateClusterDots(raw, Math.max(12, Math.round(size.w * 0.016)));
    const points = resolveLabelOverlaps(raw, size.w, size.h);
    return {
      points,
      districtColors,
      districtScores,
      districtCats,
      placed: points.length,
      total: rows.length,
      covered,
    };
  }, [rows, centroids, districtNames, project, size.w, size.h]);

  const rankLists = useMemo(() => rankExtremes(rows), [rows]);

  const selectedInfo = selected || null;

  const filterWindow = useMemo(
    () => ({
      base: trendBase || null,
      latest: trendLatest || null,
      // Selected period collapses Base=Latest; expand series start for multi-bucket grains.
      expandSelectedTrend: comparison === "selected" && SELECTED_PERIOD_TREND_GRAINS.has(periodGrain || "monthly"),
    }),
    [trendBase, trendLatest, comparison, periodGrain],
  );

  const stateSnapshots = useMemo(
    () => DOMAIN_OPTIONS.map((o) => {
      const series = statewideTrendSeries(o.key, overview?.[o.key], filterWindow);
      return {
        key: o.key,
        row: stateDomainRow(o.key, domainRows[o.key], overview?.[o.key]?.totals),
        trendValues: series.values,
        trendStart: series.startPeriod,
        trendEnd: series.endPeriod,
      };
    }),
    [domainRows, overview, filterWindow],
  );

  const domainSnapshots = useMemo(() => {
    if (!selectedInfo?.unit) return stateSnapshots;
    return DOMAIN_OPTIONS.map((o) => {
      const row = findUnitRow(domainRows[o.key], selectedInfo.unit);
      const unitTrend = (row?.sparkline || [])
        .map((v) => (v == null || v === "" ? null : Number(v)))
        .filter((v) => v != null && Number.isFinite(v));
      const stateSnap = stateSnapshots.find((s) => s.key === o.key);
      // Selected multi-bucket grains often collapse unit sparkline to one point — use statewide series.
      const useStateTrend = showDomainTrend && unitTrend.length < 2 && (stateSnap?.trendValues?.length || 0) >= 2;
      return {
        key: o.key,
        row,
        trendValues: useStateTrend ? stateSnap.trendValues : (row?.sparkline || []),
        trendStart: useStateTrend ? stateSnap.trendStart : undefined,
        trendEnd: useStateTrend ? stateSnap.trendEnd : undefined,
      };
    });
  }, [domainRows, selectedInfo?.unit, stateSnapshots, showDomainTrend]);

  const detailMode = selectedInfo ? "unit" : "state";
  const stateUnitCount = stateSnapshots.find((d) => d.row?.unit_count)?.row?.unit_count
    || stateSnapshots.find((d) => d.row?.scored_count)?.row?.scored_count
    || null;

  const snap = domain === "disha"
    ? (DOMAIN_OPTIONS.map((o) => overview?.[o.key]).find(Boolean) || null)
    : overview?.[domain];
  const unplaced = markers.total - markers.placed;

  const domainLabel = MAP_DOMAIN_OPTIONS.find((o) => o.key === domain)?.label || domain;

  const pickRanked = (r) => {
    const placed = markers.points.find((p) => p.unit === r.unit);
    const next = placed || {
      ...r,
      district: resolveDistrict(r.unit, districtNames),
    };
    setSelected((prev) => (prev?.unit === next.unit ? null : next));
  };

  return (
    <div className="space-y-4" data-testid="overview-map">
      <div className="min-w-0">
        <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">Maharashtra Map</h2>
        <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
          {domainLabel} · All units plotted on district boundaries
          {snap ? ` · ${snap.base} → ${snap.latest}` : ""}.
        </p>
      </div>

      {error && <div className="text-sm text-rose-700" data-testid="map-error">{error}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(260px,340px)] gap-4 items-start">
        <div className="min-w-0 space-y-4">
        <Panel
          title="District-Wise Details"
          subtitle={`${markers.covered} districts coloured · ${markers.placed} unit labels${unplaced ? ` · ${unplaced} unmatched` : ""}`}
          testId="map-panel"
          className="h-auto"
        >
          {loading ? (
            <div className="h-[320px] flex items-center justify-center text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <div className="space-y-3">
              <svg
                viewBox={`0 0 ${size.w} ${size.h}`}
                className="w-full h-auto rounded-sm bg-slate-50 border border-slate-100"
                role="img"
                aria-label="Maharashtra district score map"
                data-testid="maharashtra-map-svg"
              >
                {(geo.features || []).map((f) => {
                  const name = f.properties.district;
                  const active = selected?.district === name;
                  const fill = markers.districtColors[name] || MAP_NO_DATA_COLOR;
                  const distScore = markers.districtScores[name];
                  const distCat = markers.districtCats[name];
                  return (
                    <path
                      key={name}
                      d={geomPath(f.geometry)}
                      fill={fill}
                      stroke={active ? "#0F3D5E" : "#FFFFFF"}
                      strokeWidth={active ? 1.8 : 0.8}
                      className="cursor-pointer"
                      opacity={active ? 1 : 0.92}
                      onClick={() => {
                        const units = markers.points.filter((p) => p.district === name);
                        const next = units[0] || {
                          unit: name,
                          district: name,
                          overall_score: distScore,
                          districtScore: distScore,
                          districtCategory: distCat,
                          rank: null,
                          category: distCat,
                          range: "",
                        };
                        setSelected((prev) => (prev?.unit === next.unit && prev?.district === next.district ? null : next));
                      }}
                      data-testid={`map-district-${slug(name)}`}
                    >
                      <title>{`${name}${distCat ? ` · ${distCat}` : ""}${distScore != null ? ` · ${fmt(distScore)}` : ` · ${MAP_NO_DATA_LABEL}`}`}</title>
                    </path>
                  );
                })}
                {markers.points.map((m) => {
                  const active = selected?.unit === m.unit;
                  const clustered = (m.clusterSize || 1) > 1;
                  const dotR = active ? 4.2 : (clustered ? 3.6 : (size.w < 520 ? 2.8 : 2.4));
                  return (
                    <g
                      key={m.unit}
                      className="cursor-pointer"
                      onClick={() => setSelected((prev) => (prev?.unit === m.unit ? null : m))}
                      data-testid={`map-unit-${slug(m.unit)}`}
                    >
                      {size.w >= 520 && (
                        <line
                          x1={m.x}
                          y1={m.y}
                          x2={m.lx - 2}
                          y2={m.ly - 2}
                          stroke={active ? "#0F3D5E" : "rgba(15,23,42,0.4)"}
                          strokeWidth={active ? 1.4 : 0.8}
                        />
                      )}
                      {/* Halo so dots stay visible on dark district fills / borders */}
                      <circle
                        cx={m.x}
                        cy={m.y}
                        r={dotR + 1.8}
                        fill="#FFFFFF"
                        opacity={0.95}
                        pointerEvents="none"
                      />
                      <circle
                        cx={m.x}
                        cy={m.y}
                        r={dotR}
                        fill="#FFFFFF"
                        stroke={active ? "#0F3D5E" : "#0F172A"}
                        strokeWidth={clustered || active ? 1.6 : 1.25}
                      />
                      {size.w >= 520 && (
                        <text
                          x={m.lx}
                          y={m.ly}
                          fontSize={11}
                          fontWeight={active ? 700 : 600}
                          fill={active ? "#0F3D5E" : "#0F172A"}
                          stroke="#FFFFFF"
                          strokeWidth={3}
                          paintOrder="stroke"
                          style={{ fontFamily: "Source Sans 3, sans-serif", pointerEvents: "none" }}
                        >
                          {toProperCase(m.unit)}
                        </text>
                      )}
                      <title>{`${toProperCase(m.unit)}${m.overall_score != null ? ` · ${fmt(m.overall_score)}` : ""}${m.rank ? ` · #${m.rank}` : ""}`}</title>
                    </g>
                  );
                })}
              </svg>
              {/* Below the map (not overlaid) so Top/Bottom/Legend never cover districts on 13–14" screens. */}
              <div
                className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3"
                data-testid="map-rank-extremes"
              >
                {rankLists.top.length > 0 && (
                  <div className="min-w-0 rounded-sm border border-slate-200 bg-white px-3 py-2.5 shadow-sm shadow-slate-900/5">
                    <MapRankList
                      title={rankLists.top.length >= 5 ? "Top 5" : `Top ${rankLists.top.length}`}
                      rows={rankLists.top}
                      testId="map-top-5"
                      selectedUnit={selected?.unit}
                      onPick={pickRanked}
                    />
                  </div>
                )}
                {rankLists.bottom.length > 0 && (
                  <div className="min-w-0 rounded-sm border border-slate-200 bg-white px-3 py-2.5 shadow-sm shadow-slate-900/5">
                    <MapRankList
                      title={rankLists.bottom.length >= 5 ? "Bottom 5" : `Bottom ${rankLists.bottom.length}`}
                      rows={rankLists.bottom}
                      testId="map-bottom-5"
                      selectedUnit={selected?.unit}
                      onPick={pickRanked}
                    />
                  </div>
                )}
                <div
                  className="min-w-0 rounded-sm border border-slate-200 bg-white px-3 py-2.5 shadow-sm shadow-slate-900/5"
                  data-testid="map-category-legend"
                >
                  <div className={MAP_PANEL_TITLE}>Legend</div>
                  <div className="mt-1 text-xs leading-snug text-slate-500">
                    {legendItems[0]?.basis === "overall score"
                      ? "Based on overall score"
                      : "Based on overall rank"}
                  </div>
                  <table className={`mt-2 w-full border-collapse ${MAP_PANEL_ITEM}`}>
                    <thead>
                      <tr className="border-b border-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <th scope="col" className="pb-1.5 pr-2 text-left font-semibold">Category</th>
                        <th scope="col" className="pb-1.5 text-left font-semibold whitespace-nowrap">
                          {legendItems[0]?.basis === "overall score" ? "Score" : "Rank"}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {legendItems.map((item) => (
                        <tr key={item.label} className="border-b border-slate-50 last:border-0">
                          <td className="py-1.5 pr-2 align-middle">
                            <span className="inline-flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/10"
                                style={{ background: item.color }}
                                aria-hidden
                              />
                              <span>{toProperCase(item.label)}</span>
                            </span>
                          </td>
                          <td className="py-1.5 align-middle font-num text-slate-600 whitespace-nowrap">
                            {item.logic || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {!isOverviewDeferredPanelsVisible() && (
                <p
                  className="mt-2 text-[9px] leading-relaxed text-slate-400 max-w-3xl"
                  data-testid="overview-deferred-panels-disclaimer"
                >
                  Disclaimer: The State Composite trend chart and Form Non-submission defaulters panel will appear automatically from 1 April 2027.
                </p>
              )}
            </div>
          )}
        </Panel>
        <OverviewStateTrend
          overview={overview}
          selectedKey={domain}
          base={trendBase}
          latest={trendLatest}
          comparison={comparison}
          periodType={periodGrain}
        />
        </div>

        <Panel
          title={detailMode === "unit" ? "Unit Detail" : "State Detail"}
          subtitle={detailMode === "unit" ? selectedInfo.unit : "Maharashtra · Statewide Averages"}
          testId="map-detail"
          className="h-auto self-start"
          right={detailMode === "unit" ? (
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-xs text-brand-navy hover:text-teal-700 font-medium shrink-0"
              data-testid="map-show-state"
            >
              Statewide
            </button>
          ) : null}
        >
          <div className="space-y-3" data-testid={detailMode === "unit" ? "map-unit-detail" : "map-state-detail"}>
            <div className="space-y-1.5" data-testid="map-domain-cards">
              <div className="font-semibold text-slate-900">
                {toProperCase(detailMode === "unit"
                  ? `${selectedInfo.unit} Project Performance Score`
                  : "Statewide Project Performance Score")}
              </div>
              {domainSnapshots?.map((d) => (
                <DomainSnapshotCard
                  key={d.key}
                  domainKey={d.key}
                  row={d.row}
                  trendValues={d.trendValues}
                  trendStartLabel={shortPeriod(d.trendStart || filterWindow.base)}
                  trendEndLabel={shortPeriod(d.trendEnd || filterWindow.latest)}
                  showTrend={showDomainTrend}
                />
              ))}
            </div>

            <div data-testid="map-radar-scope">
              <div className="text-[11px] tracking-[0.02em] font-bold text-slate-500">
                {detailMode === "unit" ? "Unit" : "Scope"}
              </div>
              {detailMode === "unit" ? (
                <>
                  <div className="font-semibold text-slate-900 mt-0.5">{selectedInfo.unit}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {selectedInfo.range
                      ? `${selectedInfo.district} · ${displayRange(selectedInfo.range)}`
                      : (selectedInfo.district || "—")}
                  </div>
                  {selectedInfo.districtScore != null && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      District avg {fmt(selectedInfo.districtScore)}
                      {selectedInfo.districtCategory ? ` · ${selectedInfo.districtCategory}` : ""}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="font-semibold text-slate-900 mt-0.5 inline-flex items-center gap-1.5">
                    <MapPinned className="h-3.5 w-3.5 text-teal-700" />
                    Maharashtra (state)
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {stateUnitCount != null ? `${stateUnitCount} police units · ` : ""}
                    click a unit marker for unit-level detail
                  </div>
                </>
              )}
            </div>

            <div className="rounded-sm border border-slate-200 bg-white px-1 pt-1 pb-1 shadow-sm shadow-slate-900/5" data-testid="map-domain-radar-block">
              <div className="text-[11px] tracking-[0.02em] font-bold text-slate-500 px-2.5 pt-1.5">
                {toProperCase("Domain radar")}
              </div>
              <UnitDomainRadar
                snapshots={domainSnapshots}
                replayKey={detailMode === "unit" ? selectedInfo.unit : "maharashtra"}
              />
            </div>

          </div>
        </Panel>
      </div>
    </div>
  );
}
