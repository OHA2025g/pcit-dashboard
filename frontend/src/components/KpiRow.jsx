import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Kpi, Delta } from "@/components/Primitives";
import { fmt, fmtInt, fmtDuration } from "@/lib/format";
import { staggerFast } from "@/lib/motion";
import { countUnitsOnTrack, trainingPeriodTargetPct, trainingPeriodTargetSub } from "@/lib/trainingForm";
import { unitNamesFromRows } from "@/lib/kpiUnits";

function listLabel(v) {
  if (Array.isArray(v)) return v.length ? (v.length <= 2 ? v.join(", ") : `${v[0]} +${v.length - 1}`) : null;
  return v && v !== "All" ? v : null;
}

function selectionLabel(f) {
  const parts = [];
  const unit = listLabel(f.unit);
  const range = listLabel(f.range);
  if (unit) parts.push(unit);
  if (range) parts.push(range);
  if (f.category && f.category !== "All") parts.push(f.category);
  return parts.length ? parts.join(" · ") : "Current filter selection";
}

/** Selection row header: count + unit/range names (no category). */
function selectionHeaderLabel(f, sel) {
  const units = selectedFilterValues(f?.unit);
  const ranges = selectedFilterValues(f?.range);
  const count = sel?.unit_count ?? (units.length || 0);
  let names;
  if (units.length) {
    names = units.length <= 3 ? units.join(", ") : `${units.slice(0, 2).join(", ")} +${units.length - 2}`;
  } else if (ranges.length) {
    names = ranges.length <= 2 ? ranges.join(", ") : `${ranges[0]} +${ranges.length - 1}`;
  } else {
    names = selectionLabel(f);
  }
  return `Selection · ${fmtInt(count)} · ${names}`;
}

/** Normalize Unit/Range filter values; treat All / empty as no selection. */
function selectedFilterValues(raw) {
  const list = Array.isArray(raw)
    ? raw
    : (raw && raw !== "All" ? [raw] : []);
  return list
    .map((v) => String(v ?? "").trim())
    .filter((v) => v && v !== "All");
}

/**
 * Selection KPI row (Conviction, 60-90, 112, HSP, Training, ANTF):
 * show only when at least one Unit or Range is chosen.
 */
function hasUnitOrRangeSelection(f) {
  return selectedFilterValues(f?.unit).length > 0 || selectedFilterValues(f?.range).length > 0;
}

/** Rank of `unit` among peers in the same range (by statewide rank). */
function rankWithinRange(rows, row) {
  if (!row?.range || row.rank == null) return null;
  const peers = rows
    .filter((r) => r.range === row.range && r.rank != null)
    .sort((a, b) => a.rank - b.rank);
  const idx = peers.findIndex((r) => r.unit === row.unit);
  return idx >= 0 ? idx + 1 : null;
}

/** Places gained/lost in conviction-rate rank (base → latest). Positive = improved. */
function rateRankMovement(rows, unit) {
  const byLatest = rows
    .filter((r) => r.latest_rate != null)
    .slice()
    .sort((a, b) => b.latest_rate - a.latest_rate || String(a.unit).localeCompare(String(b.unit)));
  const byBase = rows
    .filter((r) => r.base_rate != null)
    .slice()
    .sort((a, b) => b.base_rate - a.base_rate || String(a.unit).localeCompare(String(b.unit)));
  const latestIdx = byLatest.findIndex((r) => r.unit === unit);
  const baseIdx = byBase.findIndex((r) => r.unit === unit);
  if (latestIdx < 0 || baseIdx < 0) return null;
  return (baseIdx + 1) - (latestIdx + 1);
}

/** Statewide range ranks from unit overall scores (mean of scored units in each range). */
function rangeRankTable(rows) {
  const buckets = {};
  for (const r of rows) {
    if (!r.range || r.overall_score == null) continue;
    const b = buckets[r.range] || (buckets[r.range] = { name: r.range, scores: [] });
    b.scores.push(r.overall_score);
  }
  const list = Object.values(buckets)
    .map((b) => ({
      name: b.name,
      score: b.scores.reduce((a, v) => a + v, 0) / b.scores.length,
    }))
    .sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name)));
  list.forEach((r, i) => {
    r.rank = i + 1;
  });
  return list;
}

function RankMoveMark({ value }) {
  if (value == null) return null;
  if (value > 0) return <span className="text-emerald-700 font-semibold">▲{value}</span>;
  if (value < 0) return <span className="text-rose-700 font-semibold">▼{-value}</span>;
  return <span className="text-slate-500 font-semibold">=</span>;
}

const RowLabel = ({ children }) => (
  <div className="flex items-center gap-2 mb-2">
    <span className="text-[10px] uppercase tracking-[0.16em] font-bold text-slate-500">{children}</span>
    <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent" />
  </div>
);

export default function KpiRow({ domain, data, f, labels, included }) {
  const [showSignals, setShowSignals] = useState(false);
  const s = data.state;
  const sel = data.selection;
  const scope = data.scope_range ? data.scope_range : "State";
  const top = included.filter((r) => r.rank).sort((a, b) => a.rank - b.rank)[0];
  const mc = s.most_consistent;
  const w = Math.round((data.weight ?? 0.7) * 100);
  const iw = 100 - w;
  const selName = selectionLabel(f);
  const showSelection = hasUnitOrRangeSelection(f);
  const selectedUnits = selectedFilterValues(f?.unit);
  const selectedRanges = selectedFilterValues(f?.range);
  const selectionItemCount = selectedUnits.length + (selectedUnits.length ? 0 : selectedRanges.length);
  const scoredIncluded = included.filter((r) => r.rank != null);
  const allRows = data.rows || [];
  const poolSize = allRows.filter((r) => r.rank != null).length || s.scored_count || 0;
  const singleUnit = selectedUnits.length === 1;
  const unitName = singleUnit ? selectedUnits[0] : (Array.isArray(f.unit) ? f.unit[0] : f.unit);
  const singleSelectionEntity = selectionItemCount === 1;
  const rankSignalRow = singleUnit
    ? (allRows.find((r) => r.unit === selectedUnits[0] && r.rank != null)
      || allRows.find((r) => r.unit === selectedUnits[0])
      || null)
    : null;
  const singleRangeName = !selectedUnits.length && selectedRanges.length === 1 ? selectedRanges[0] : null;
  const rangeRanks = singleRangeName ? rangeRankTable(allRows) : [];
  const rankSignalRange = singleRangeName
    ? rangeRanks.find((r) => r.name === singleRangeName) || null
    : null;
  const signalUnitRrank = rankSignalRow ? rankWithinRange(allRows, rankSignalRow) : null;
  const signalUnitRateMove = rankSignalRow ? rateRankMovement(allRows, rankSignalRow.unit) : null;
  const signalBestRank = !singleSelectionEntity && scoredIncluded.length
    ? Math.min(...scoredIncluded.map((r) => r.rank))
    : null;
  const signalWorstRank = !singleSelectionEntity && scoredIncluded.length
    ? Math.max(...scoredIncluded.map((r) => r.rank))
    : null;
  const selectionRankMoves = included
    .map((r) => r.rank_movement)
    .filter((m) => m != null);
  const selMovedUp = selectionRankMoves.filter((m) => m > 0).length;
  const selMovedDown = selectionRankMoves.filter((m) => m < 0).length;
  const movedUp = showSelection ? selMovedUp : s.moved_up;
  const movedDown = showSelection ? selMovedDown : s.moved_down;
  const rankMoveScope = showSelection
    ? (singleUnit ? selectedUnits[0] : (singleRangeName || `${fmtInt(included.length)} selected units`))
    : scope;
  const showBaseCompare = f?.comparison !== "selected";

  if (domain === "antf") {
    const selHead = selectionHeaderLabel(f, sel);
    const momScored = included.some((r) => r.mom_scored) || data?.cohort?.mom_scored;
    const marksSub = momScored ? "Meetings×3 + MoM×2" : "Meetings×3 · MoM YTD only";
    return (
      <div className="space-y-5">
        <div>
          <RowLabel>{scope}</RowLabel>
          <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(6,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-row">
            {showBaseCompare && (
              <Kpi testId="kpi-base-meetings" label="Base meetings" value={fmtInt(s.base_den)} sub={f.base} />
            )}
            <Kpi testId="kpi-latest-meetings" label={showBaseCompare ? "Latest meetings" : "Meetings"} value={fmtInt(s.latest_den ?? s.total_meetings)} sub={f.latest} accent />
            <Kpi testId="kpi-mom-uploaded" label="MoM uploaded (YTD)" value={fmtInt(s.total_mom_uploaded)} sub="Jan–Oct NCORD total" />
            <Kpi testId="kpi-total-marks" label="Total marks" value={fmtInt(s.total_marks)} sub={marksSub} accent />
            {showBaseCompare && (
              <Kpi testId="kpi-improvement" label="Improvement" value={<Delta value={s.improvement} suffix="" />} sub="Latest − base meetings" />
            )}
            <Kpi testId="kpi-mh-score" label="Maharashtra Overall Score" value={fmt(s.avg_overall_score ?? s.avg_marks, 1)} sub={`${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} scored`} accent />
          </motion.div>
        </div>
        {showSelection && (
          <div>
            <RowLabel>{selHead}</RowLabel>
            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(6,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
              {showBaseCompare && (
                <Kpi testId="kpi-sel-base-meetings" label="Base meetings" value={fmtInt(sel.base_den)} sub={f.base} />
              )}
              <Kpi testId="kpi-sel-latest-meetings" label={showBaseCompare ? "Latest meetings" : "Meetings"} value={fmtInt(sel.latest_den ?? sel.total_meetings)} sub={f.latest} accent />
              <Kpi testId="kpi-sel-mom" label="MoM uploaded (YTD)" value={fmtInt(sel.total_mom_uploaded)} sub="Jan–Oct NCORD total" />
              <Kpi testId="kpi-sel-marks" label="Total marks" value={fmtInt(sel.total_marks)} sub={marksSub} accent />
              {showBaseCompare && (
                <Kpi testId="kpi-sel-improvement" label="Improvement" value={<Delta value={sel.improvement} suffix="" />} sub="Latest − base meetings" />
              )}
              <Kpi testId="kpi-avg-score" label="Avg overall" value={fmt(sel.avg_overall_score ?? sel.avg_marks, 1)} sub={`${fmtInt(sel.scored_count)} scored${top ? ` · #1 ${top.unit}` : ""}`} accent />
            </motion.div>
          </div>
        )}
      </div>
    );
  }

  if (domain === "hsp") {
    const baseFatalityRate = s.base_rate;
    const latestFatalityRate = s.latest_rate;
    const selBaseFatalityRate = sel?.base_rate;
    const selLatestFatalityRate = sel?.latest_rate;
    return (
      <div className="space-y-5">
        <div>
          <RowLabel>Statewide</RowLabel>
          <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-row">
            {showBaseCompare && (
              <>
                <Kpi testId="kpi-base-accidents" label={`${scope} base accidents`} value={fmtInt(s.base_accidents ?? s.base_den)} sub={f.base} />
                <Kpi testId="kpi-base-killed" label={`${scope} base fatalities`} value={fmtInt(s.base_killed ?? s.base_num)} sub={f.base} />
                <Kpi testId="kpi-base-injured" label={`${scope} base injured`} value={fmtInt(s.base_injured)} sub={f.base} />
              </>
            )}
            <Kpi testId="kpi-latest-accidents" label={showBaseCompare ? `${scope} latest accidents` : `${scope} accidents`} value={fmtInt(s.total_accidents ?? s.latest_den)} sub={f.latest} accent />
            <Kpi testId="kpi-latest-killed" label={showBaseCompare ? `${scope} latest fatalities` : `${scope} fatalities`} value={fmtInt(s.total_killed ?? s.latest_num)} sub={f.latest} accent />
            <Kpi testId="kpi-latest-injured" label={showBaseCompare ? `${scope} latest injured` : `${scope} injured`} value={fmtInt(s.total_injured)} sub={f.latest} accent />
            {showBaseCompare && (
              <Kpi
                testId="kpi-improvement"
                label="Improvement"
                value={<Delta value={s.improvement} invert />}
                sub="Latest − base fatality rate"
                formula={{
                  description: "Change in statewide fatalities per accident between latest and base periods. Lower fatality rate is better, so a drop shows as an improvement.",
                  expression: "Latest fatality rate − Base fatality rate",
                  example: `${fmt(latestFatalityRate)}% − ${fmt(baseFatalityRate)}% = ${s.improvement == null ? "—" : `${s.improvement >= 0 ? "+" : ""}${fmt(s.improvement)} pp`}`,
                }}
              />
            )}
            <Kpi
              testId="kpi-mh-overall-score"
              label="Maharashtra Overall Score"
              value={s.avg_overall_score == null ? "—" : fmt(s.avg_overall_score)}
              sub={`${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units scored`}
              accent
              formula={{
                description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected Base→Latest window.",
                expression: `Avg(unit overall score)\nOverall = ${w}% performance + ${iw}% improvement`,
                example: s.avg_overall_score == null
                  ? "No scored units"
                  : `${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units · average ${fmt(s.avg_overall_score)}`,
              }}
            />
          </motion.div>
        </div>
        {showSelection && (
          <div>
            <RowLabel>{selectionHeaderLabel(f, sel)}</RowLabel>
            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
              {showBaseCompare && (
                <>
                  <Kpi testId="kpi-unit-base-accidents" label="Base accidents" value={fmtInt(sel.base_accidents ?? sel.base_den)} sub={f.base} />
                  <Kpi testId="kpi-unit-base-killed" label="Base fatalities" value={fmtInt(sel.base_killed ?? sel.base_num)} sub={f.base} />
                  <Kpi testId="kpi-unit-base-injured" label="Base injured" value={fmtInt(sel.base_injured)} sub={f.base} />
                </>
              )}
              <Kpi testId="kpi-unit-latest-accidents" label={showBaseCompare ? "Latest accidents" : "Accidents"} value={fmtInt(sel.total_accidents ?? sel.latest_den)} sub={f.latest} accent />
              <Kpi testId="kpi-unit-latest-killed" label={showBaseCompare ? "Latest fatalities" : "Fatalities"} value={fmtInt(sel.total_killed ?? sel.latest_num)} sub={f.latest} accent />
              <Kpi testId="kpi-unit-latest-injured" label={showBaseCompare ? "Latest injured" : "Injured"} value={fmtInt(sel.total_injured)} sub={f.latest} accent />
              {showBaseCompare && (
                <Kpi
                  testId="kpi-unit-improvement"
                  label="Improvement"
                  value={<Delta value={sel.improvement} invert />}
                  sub="Latest − base fatality rate"
                  formula={{
                    description: "Change in the selection’s fatalities per accident between latest and base periods. Lower fatality rate is better, so a drop shows as an improvement.",
                    expression: "Selection latest fatality rate − Selection base fatality rate",
                    example: `${fmt(selLatestFatalityRate)}% − ${fmt(selBaseFatalityRate)}% = ${sel.improvement == null ? "—" : `${sel.improvement >= 0 ? "+" : ""}${fmt(sel.improvement)} pp`}`,
                  }}
                />
              )}
              <Kpi
                testId="kpi-avg-score"
                label="Avg overall score"
                value={fmt(sel.avg_overall_score)}
                sub={`${fmtInt(sel.scored_count)} scored${top ? ` · #1 ${top.unit}` : ""}`}
                accent
                formula={{
                  description: `Mean overall score of scored units in the current selection. Unit overall = ${w}% performance + ${iw}% improvement.`,
                  expression: "AVERAGEIF(Include=1, Overall score)",
                  example: `${fmtInt(sel.scored_count)} of ${fmtInt(sel.unit_count)} units scored · average ${fmt(sel.avg_overall_score)}`,
                }}
              />
            </motion.div>
          </div>
        )}
      </div>
    );
  }

  if (domain === "cybercrime") {
    const fmtPctOrDash = (v) => (v == null ? "—" : `${fmt(v)}%`);
    const freezeRecovery = (freezePct, recoveryPct) => (
      <span className="flex flex-col items-start gap-1 leading-none text-lg sm:text-xl">
        <span className="whitespace-nowrap">{fmtPctOrDash(freezePct)}</span>
        <span className="whitespace-nowrap">/ {fmtPctOrDash(recoveryPct)}</span>
      </span>
    );
    const baseDetection = s.base_detection_pct ?? s.base_rate;
    const latestDetection = s.latest_detection_pct ?? s.latest_rate;
    const selBaseDetection = sel?.base_detection_pct ?? sel?.base_rate;
    const selLatestDetection = sel?.latest_detection_pct ?? sel?.latest_rate;
    return (
      <div className="space-y-5">
        <div>
          <RowLabel>Statewide</RowLabel>
          <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-row">
            {showBaseCompare && (
              <>
                <Kpi testId="kpi-base-registered" label={`${scope} base registered`} value={fmtInt(s.base_registered ?? s.base_den)} sub={f.base} />
                <Kpi testId="kpi-base-detection" label={`${scope} base detection %`} value={fmtPctOrDash(baseDetection)} sub={f.base} />
                <Kpi
                  testId="kpi-base-freeze-recovery"
                  label={`${scope} base freeze / recovery %`}
                  value={freezeRecovery(s.base_freeze_pct, s.base_recovery_pct)}
                  sub={f.base}
                />
              </>
            )}
            <Kpi testId="kpi-latest-registered" label={showBaseCompare ? `${scope} latest registered` : `${scope} registered`} value={fmtInt(s.total_registered ?? s.latest_den)} sub={f.latest} accent />
            <Kpi testId="kpi-latest-detection" label={showBaseCompare ? `${scope} latest detection %` : `${scope} detection %`} value={fmtPctOrDash(latestDetection)} sub={f.latest} accent />
            <Kpi
              testId="kpi-latest-freeze-recovery"
              label={showBaseCompare ? `${scope} latest freeze / recovery %` : `${scope} freeze / recovery %`}
              value={freezeRecovery(s.latest_freeze_pct, s.latest_recovery_pct)}
              sub={f.latest}
              accent
            />
            {showBaseCompare && (
              <Kpi
                testId="kpi-improvement"
                label="Improvement"
                value={<Delta value={s.improvement} />}
                sub="Latest − base detection %"
                formula={{
                  description: "Change in statewide detection % between latest and base periods. pp = percentage points.",
                  expression: "Latest detection % − Base detection %",
                  example: `${fmtPctOrDash(latestDetection)} − ${fmtPctOrDash(baseDetection)} = ${s.improvement == null ? "—" : `${s.improvement >= 0 ? "+" : ""}${fmt(s.improvement)} pp`}`,
                }}
              />
            )}
            <Kpi
              testId="kpi-mh-overall-score"
              label="Maharashtra Overall Score"
              value={s.avg_overall_score == null ? "—" : fmt(s.avg_overall_score)}
              sub={`${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units scored`}
              accent
              formula={{
                description: "Mean of unit overall scores across score-eligible units in Maharashtra for the selected Base→Latest window.",
                expression: `Avg(unit overall score)\nOverall = ${w}% performance + ${iw}% improvement\nPerformance = Detection 40% + Freeze 40% + Recovery 20%`,
                example: s.avg_overall_score == null
                  ? "No scored units"
                  : `${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units · average ${fmt(s.avg_overall_score)}`,
              }}
            />
          </motion.div>
        </div>
        {showSelection && (
          <div>
            <RowLabel>{selectionHeaderLabel(f, sel)}</RowLabel>
            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
              {showBaseCompare && (
                <>
                  <Kpi testId="kpi-unit-base-registered" label="Base registered" value={fmtInt(sel.base_registered ?? sel.base_den)} sub={f.base} />
                  <Kpi testId="kpi-unit-base-detection" label="Base detection %" value={fmtPctOrDash(selBaseDetection)} sub={f.base} />
                  <Kpi
                    testId="kpi-unit-base-freeze-recovery"
                    label="Base freeze / recovery %"
                    value={freezeRecovery(sel.base_freeze_pct, sel.base_recovery_pct)}
                    sub={f.base}
                  />
                </>
              )}
              <Kpi testId="kpi-unit-latest-registered" label={showBaseCompare ? "Latest registered" : "Registered"} value={fmtInt(sel.total_registered ?? sel.latest_den)} sub={f.latest} accent />
              <Kpi testId="kpi-unit-latest-detection" label={showBaseCompare ? "Latest detection %" : "Detection %"} value={fmtPctOrDash(selLatestDetection)} sub={f.latest} accent />
              <Kpi
                testId="kpi-unit-latest-freeze-recovery"
                label={showBaseCompare ? "Latest freeze / recovery %" : "Freeze / recovery %"}
                value={freezeRecovery(sel.latest_freeze_pct, sel.latest_recovery_pct)}
                sub={f.latest}
                accent
              />
              {showBaseCompare && (
                <Kpi
                  testId="kpi-unit-improvement"
                  label="Improvement"
                  value={<Delta value={sel.improvement} />}
                  sub="Latest − base detection %"
                  formula={{
                    description: "Change in the selection’s detection % between latest and base periods. pp = percentage points.",
                    expression: "Selection latest detection % − Selection base detection %",
                    example: `${fmtPctOrDash(selLatestDetection)} − ${fmtPctOrDash(selBaseDetection)} = ${sel.improvement == null ? "—" : `${sel.improvement >= 0 ? "+" : ""}${fmt(sel.improvement)} pp`}`,
                  }}
                />
              )}
              <Kpi
                testId="kpi-avg-score"
                label="Avg overall score"
                value={fmt(sel.avg_overall_score)}
                sub={`${fmtInt(sel.scored_count)} scored${top ? ` · #1 ${top.unit}` : ""}`}
                accent
                formula={{
                  description: `Mean overall score of scored units in the current selection. Unit overall = ${w}% performance + ${iw}% improvement.`,
                  expression: "AVERAGEIF(Include=1, Overall score)",
                  example: `${fmtInt(sel.scored_count)} of ${fmtInt(sel.unit_count)} units scored · average ${fmt(sel.avg_overall_score)}`,
                }}
              />
            </motion.div>
          </div>
        )}
      </div>
    );
  }

  if (domain === "training") {
    const firing = f.type === "Firing";
    const combined = f.type === "Combined";
    const selHead = selectionHeaderLabel(f, sel);
    const scoreSub = `${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units scored`;
    const targetOpts = { comparison: f.comparison, grain: f.period_grain || "monthly" };
    const targetPct = trainingPeriodTargetPct(f.latest, targetOpts);
    const stateGap = (s.latest_rate != null && targetPct != null) ? (s.latest_rate - targetPct) : null;
    const stateStill = (s.latest_den != null && s.latest_num != null && targetPct != null)
      ? Math.max(0, Math.round((targetPct / 100) * s.latest_den - s.latest_num))
      : null;
    const stateOnTrack = countUnitsOnTrack(allRows, targetPct);
    const stateOnTrackList = unitNamesFromRows(
      allRows,
      (r) => targetPct != null && r.latest_rate != null && Number(r.latest_rate) >= Number(targetPct),
    );
    const selGap = (sel.latest_rate != null && targetPct != null) ? (sel.latest_rate - targetPct) : null;
    const selStill = (sel.latest_den != null && sel.latest_num != null && targetPct != null)
      ? Math.max(0, Math.round((targetPct / 100) * sel.latest_den - sel.latest_num))
      : null;
    const selOnTrack = countUnitsOnTrack(included, targetPct);
    const selOnTrackList = unitNamesFromRows(
      included,
      (r) => targetPct != null && r.latest_rate != null && Number(r.latest_rate) >= Number(targetPct),
    );
    const targetSub = trainingPeriodTargetSub(f.latest, targetPct, targetOpts);
    const firingPool = allRows.filter((r) => r?.latest_rate != null);
    const firingRanked = [...firingPool].sort((a, b) => (b.latest_rate || 0) - (a.latest_rate || 0));
    const firingBest = firingRanked[0] || null;
    const firingWorst = firingRanked.length ? firingRanked[firingRanked.length - 1] : null;
    const firingStill = (s.latest_den != null && s.latest_num != null)
      ? Math.max(0, Math.round(s.latest_den - s.latest_num))
      : (s.latest_beyond ?? null);
    const firingAboveStateList = unitNamesFromRows(
      firingPool,
      (r) => s.latest_rate != null && Number(r.latest_rate) > Number(s.latest_rate),
    );
    const firingAboveState = firingAboveStateList.length;
    const selFiringPool = included.filter((r) => r?.latest_rate != null);
    const selFiringRanked = [...selFiringPool].sort((a, b) => (b.latest_rate || 0) - (a.latest_rate || 0));
    const selFiringBest = selFiringRanked[0] || null;
    const selFiringWorst = selFiringRanked.length ? selFiringRanked[selFiringRanked.length - 1] : null;
    const selFiringStill = (sel.latest_den != null && sel.latest_num != null)
      ? Math.max(0, Math.round(sel.latest_den - sel.latest_num))
      : (sel.latest_beyond ?? null);
    const selFiringAboveStateList = unitNamesFromRows(
      selFiringPool,
      (r) => sel.latest_rate != null && Number(r.latest_rate) > Number(sel.latest_rate),
    );
    const selFiringAboveState = selFiringAboveStateList.length;
    const meanField = (rows, key) => {
      const vals = (rows || []).map((r) => r?.[key]).filter((v) => v != null && !Number.isNaN(Number(v)));
      if (!vals.length) return null;
      return vals.reduce((a, b) => a + Number(b), 0) / vals.length;
    };
    const combinedPool = allRows.filter((r) => r?.overall_score != null);
    const combinedTrainPct = meanField(combinedPool, "training_rate") ?? s.latest_rate;
    const combinedFirePct = meanField(combinedPool, "firing_rate");
    const combinedTrainScore = meanField(combinedPool, "training_score");
    const combinedFireScore = meanField(combinedPool, "firing_score");
    const combinedBest = [...combinedPool].sort((a, b) => (a.rank || 9999) - (b.rank || 9999))[0] || null;
    const combinedAboveList = unitNamesFromRows(
      combinedPool,
      (r) => s.avg_overall_score != null && Number(r.overall_score) > Number(s.avg_overall_score),
    );
    const combinedAbove = combinedAboveList.length;
    const tw = Math.round(((data?.cohort?.training_weight ?? 0.5) * 100));
    const fw = 100 - tw;
    const selCombinedPool = included.filter((r) => r?.overall_score != null);
    const selCombinedTrainPct = meanField(selCombinedPool, "training_rate") ?? sel.latest_rate;
    const selCombinedFirePct = meanField(selCombinedPool, "firing_rate");
    const selCombinedTrainScore = meanField(selCombinedPool, "training_score");
    const selCombinedFireScore = meanField(selCombinedPool, "firing_score");
    const selCombinedBest = [...selCombinedPool].sort((a, b) => (a.rank || 9999) - (b.rank || 9999))[0] || null;
    const selCombinedAboveList = unitNamesFromRows(
      selCombinedPool,
      (r) => sel.avg_overall_score != null && Number(r.overall_score) > Number(sel.avg_overall_score),
    );
    const selCombinedAbove = selCombinedAboveList.length;
    return (
      <div className="space-y-5">
        <div>
          <RowLabel>{scope}</RowLabel>
          {firing ? (
            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-row">
              <Kpi testId="kpi-latest-den" label="Total Officers and Men" value={fmtInt(s.latest_den)} sub={f.latest} />
              <Kpi testId="kpi-latest-num" label="Completed Firing" value={fmtInt(s.latest_num)} sub={f.latest} />
              <Kpi testId="kpi-latest-rate" label="% Firing Completed" value={`${fmt(s.latest_rate)}%`} sub={f.latest} accent />
              <Kpi testId="kpi-still" label="Still to Complete" value={fmtInt(firingStill)} sub="Annual target: 100% of officers and men" />
              <Kpi
                testId="kpi-best-lowest"
                label="Best / Lowest unit"
                value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{firingBest?.unit || "—"}</span>}
                sub={firingBest
                  ? `${fmt(firingBest.latest_rate)}% · lowest: ${firingWorst?.unit || "—"} ${fmt(firingWorst?.latest_rate)}%`
                  : f.latest}
              />
              <Kpi testId="kpi-mh-score" label="Maharashtra score" value={fmt(s.avg_overall_score)} sub={scoreSub} accent />
              <Kpi
                testId="kpi-above-state"
                label="Units Above State Rate"
                value={`${fmtInt(firingAboveState)} / ${fmtInt(firingPool.length)}`}
                sub="% completed higher than Maharashtra"
                hoverUnits={firingAboveStateList}
                hoverTitle="Units Above State Rate"
              />
            </motion.div>
          ) : combined ? (
            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-row">
              <Kpi testId="kpi-train-pct" label="Training: % Trained" value={`${fmt(combinedTrainPct)}%`} sub={`${showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base)}${targetPct != null ? ` · target ${fmt(targetPct)}%` : ""}`} />
              <Kpi testId="kpi-fire-pct" label="Firing: % Completed" value={`${fmt(combinedFirePct)}%`} sub="YTD firing" accent />
              <Kpi testId="kpi-train-score" label="Training Score" value={fmt(combinedTrainScore)} sub={`Weight ${tw}%`} />
              <Kpi testId="kpi-fire-score" label="Firing Score" value={fmt(combinedFireScore)} sub={`Weight ${fw}%`} />
              <Kpi testId="kpi-mh-score" label="Maharashtra Combined Score" value={fmt(s.avg_overall_score)} sub={scoreSub} accent />
              <Kpi
                testId="kpi-best-unit"
                label="Best Unit"
                value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{combinedBest?.unit || "—"}</span>}
                sub={combinedBest ? `Combined ${fmt(combinedBest.overall_score)}${combinedBest.range ? ` · ${combinedBest.range}` : ""}` : f.latest}
              />
              <Kpi
                testId="kpi-above-state"
                label="Units Above State Rate"
                value={`${fmtInt(combinedAbove)} / ${fmtInt(combinedPool.length)}`}
                sub="Combined score higher than Maharashtra"
                hoverUnits={combinedAboveList}
                hoverTitle="Units Above State Rate"
              />
            </motion.div>
          ) : (
            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-row">
              <Kpi testId="kpi-latest-den" label="Total Officers and Men" value={fmtInt(s.latest_den)} sub={f.latest} />
              <Kpi testId="kpi-latest-num" label="Completed Training" value={fmtInt(s.latest_num)} sub={f.latest} />
              <Kpi testId="kpi-latest-rate" label="% Training Completed" value={`${fmt(s.latest_rate)}%`} sub={f.latest} accent />
              <Kpi testId="kpi-target" label="Target for this period" value={targetPct == null ? "—" : `${fmt(targetPct)}%`} sub={targetSub} />
              <Kpi testId="kpi-gap" label="Gap to target" value={<Delta value={stateGap} />} sub={stateStill == null ? f.latest : `Still to train: ${fmtInt(stateStill)}`} />
              <Kpi testId="kpi-mh-score" label="Maharashtra score" value={fmt(s.avg_overall_score)} sub={scoreSub} accent />
              <Kpi
                testId="kpi-on-track"
                label="Units on track"
                value={`${fmtInt(stateOnTrack.onTrack)} / ${fmtInt(stateOnTrack.pool)}`}
                sub="At or above the period target"
                hoverUnits={stateOnTrackList}
                hoverTitle="Units on track"
              />
            </motion.div>
          )}
        </div>
        {showSelection && (
          <div>
            <RowLabel>{selHead}</RowLabel>
            {firing ? (
              <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
                <Kpi testId="kpi-sel-latest-den" label="Total Officers and Men" value={fmtInt(sel.latest_den)} sub={f.latest} />
                <Kpi testId="kpi-sel-latest-num" label="Completed Firing" value={fmtInt(sel.latest_num)} sub={f.latest} />
                <Kpi testId="kpi-sel-latest-rate" label="% Firing Completed" value={`${fmt(sel.latest_rate)}%`} sub={f.latest} accent />
                <Kpi testId="kpi-sel-still" label="Still to Complete" value={fmtInt(selFiringStill)} sub="Annual target: 100% of officers and men" />
                <Kpi
                  testId="kpi-sel-best-lowest"
                  label="Best / Lowest unit"
                  value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{selFiringBest?.unit || "—"}</span>}
                  sub={selFiringBest
                    ? `${fmt(selFiringBest.latest_rate)}% · lowest: ${selFiringWorst?.unit || "—"} ${fmt(selFiringWorst?.latest_rate)}%`
                    : f.latest}
                />
                <Kpi testId="kpi-avg-score" label="Maharashtra score" value={fmt(sel.avg_overall_score)} sub={`${fmtInt(sel.scored_count)} scored${top ? ` · #1 ${top.unit}` : ""}`} accent />
                <Kpi
                  testId="kpi-sel-above-state"
                  label="Units Above State Rate"
                  value={`${fmtInt(selFiringAboveState)} / ${fmtInt(selFiringPool.length)}`}
                  sub="% completed higher than selection rate"
                  hoverUnits={selFiringAboveStateList}
                  hoverTitle="Units Above State Rate"
                />
              </motion.div>
            ) : combined ? (
              <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
                <Kpi testId="kpi-sel-train-pct" label="Training: % Trained" value={`${fmt(selCombinedTrainPct)}%`} sub={showBaseCompare ? `${f.base} → ${f.latest}` : (f.latest || f.base)} />
                <Kpi testId="kpi-sel-fire-pct" label="Firing: % Completed" value={`${fmt(selCombinedFirePct)}%`} sub="YTD firing" accent />
                <Kpi testId="kpi-sel-train-score" label="Training Score" value={fmt(selCombinedTrainScore)} sub={`Weight ${tw}%`} />
                <Kpi testId="kpi-sel-fire-score" label="Firing Score" value={fmt(selCombinedFireScore)} sub={`Weight ${fw}%`} />
                <Kpi testId="kpi-avg-score" label="Maharashtra Combined Score" value={fmt(sel.avg_overall_score)} sub={`${fmtInt(sel.scored_count)} scored${top ? ` · #1 ${top.unit}` : ""}`} accent />
                <Kpi
                  testId="kpi-sel-best-unit"
                  label="Best Unit"
                  value={<span className="block w-full text-base leading-snug break-words whitespace-normal line-clamp-2">{selCombinedBest?.unit || "—"}</span>}
                  sub={selCombinedBest ? `Combined ${fmt(selCombinedBest.overall_score)}` : f.latest}
                />
                <Kpi
                  testId="kpi-sel-above-state"
                  label="Units Above State Rate"
                  value={`${fmtInt(selCombinedAbove)} / ${fmtInt(selCombinedPool.length)}`}
                  sub="Combined score higher than selection average"
                  hoverUnits={selCombinedAboveList}
                  hoverTitle="Units Above State Rate"
                />
              </motion.div>
            ) : (
              <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
                <Kpi testId="kpi-sel-latest-den" label="Total Officers and Men" value={fmtInt(sel.latest_den)} sub={f.latest} />
                <Kpi testId="kpi-sel-latest-num" label="Completed Training" value={fmtInt(sel.latest_num)} sub={f.latest} />
                <Kpi testId="kpi-sel-latest-rate" label="% Training Completed" value={`${fmt(sel.latest_rate)}%`} sub={f.latest} accent />
                <Kpi testId="kpi-sel-target" label="Target for this period" value={targetPct == null ? "—" : `${fmt(targetPct)}%`} sub={targetSub} />
                <Kpi testId="kpi-sel-gap" label="Gap to target" value={<Delta value={selGap} />} sub={selStill == null ? f.latest : `Still to train: ${fmtInt(selStill)}`} />
                <Kpi testId="kpi-avg-score" label="Maharashtra score" value={fmt(sel.avg_overall_score)} sub={`${fmtInt(sel.scored_count)} scored${top ? ` · #1 ${top.unit}` : ""}`} accent />
                <Kpi
                  testId="kpi-sel-on-track"
                  label="Units on track"
                  value={`${fmtInt(selOnTrack.onTrack)} / ${fmtInt(selOnTrack.pool)}`}
                  sub="At or above the period target"
                  hoverUnits={selOnTrackList}
                  hoverTitle="Units on track"
                />
              </motion.div>
            )}
          </div>
        )}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <button type="button" onClick={() => setShowSignals((v) => !v)} aria-expanded={showSignals} data-testid="signals-toggle"
              className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em] font-bold text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50 rounded-sm">
              Signals
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showSignals ? "rotate-0" : "-rotate-90"}`} aria-hidden />
            </button>
            <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent" />
          </div>
          <AnimatePresence initial={false}>
            {showSignals && (
              <motion.div key="signals-row" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3" data-testid="kpi-extra-row">
                  <Kpi testId="kpi-rank-movement" label="Rank movement" value={<span><span className="text-emerald-700">▲ {movedUp}</span> <span className="text-rose-700 ml-2">▼ {movedDown}</span></span>}
                    sub={data.prev_window ? `vs ${data.prev_window[0]} → ${data.prev_window[1]}${showSelection ? ` · ${rankMoveScope}` : ""}` : "No earlier window"} />
                  <Kpi testId="kpi-most-consistent" label="Most consistent unit" value={<span className="text-lg">{mc ? mc.unit : "—"}</span>} sub={mc ? `±${fmt(mc.volatility)} pp` : ""} />
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  if (domain === "emergency112") {
    return (
      <div className="space-y-5">
        <div>
          <RowLabel>Statewide</RowLabel>
          <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-row">
            {showBaseCompare && (
              <>
                <Kpi testId="kpi-base-den" label={`${scope} base actionable calls`} value={fmtInt(s.base_den)} sub={f.base} />
                <Kpi testId="kpi-base-time" label="Base avg response time" value={fmtDuration(s.base_total_sec)} sub={f.base} />
                <Kpi testId="kpi-base-rate" label="Base % ≤100m" value={`${fmt(s.base_rate)}%`} sub={f.base} />
              </>
            )}
            <Kpi testId="kpi-latest-den" label={showBaseCompare ? `${scope} latest actionable calls` : `${scope} actionable calls`} value={fmtInt(s.latest_den)} sub={f.latest} />
            <Kpi testId="kpi-latest-time" label={showBaseCompare ? "Latest avg response time" : "Avg response time"} value={fmtDuration(s.latest_total_sec)} sub={f.latest} accent />
            <Kpi testId="kpi-latest-rate" label={showBaseCompare ? "Latest % ≤100m" : "% ≤100m"} value={`${fmt(s.latest_rate)}%`} sub={f.latest} accent />
            {showBaseCompare && (
              <Kpi testId="kpi-improvement" label="Time improvement" value={<Delta value={s.time_improvement_pct} />} sub="% faster vs base" />
            )}
            <Kpi
              testId="kpi-mh-overall-score"
              label="Maharashtra Overall Score"
              value={s.avg_overall_score == null ? "—" : fmt(s.avg_overall_score)}
              sub={`${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units scored`}
              accent
              formula={{
                description: "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected Base→Latest window.",
                expression: `Avg(unit overall score)\nOverall = ${w}% performance + ${iw}% improvement`,
                example: s.avg_overall_score == null
                  ? "No scored units"
                  : `${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units · average ${fmt(s.avg_overall_score)}`,
              }}
            />
          </motion.div>
        </div>
        {showSelection && (
          <div>
            <RowLabel>{selectionHeaderLabel(f, sel)}</RowLabel>
            <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
              {showBaseCompare && (
                <>
                  <Kpi
                    testId="kpi-unit-base-den"
                    label="Base actionable calls"
                    value={fmtInt(sel.base_den)}
                    sub={f.base}
                    formula={{
                      description: "Sum of actionable calls for the filtered selection in the base period.",
                      expression: "Σ actionable calls over selected units (base)",
                      example: `${singleUnit ? unitName : selName}: ${fmtInt(sel.base_den)}`,
                    }}
                  />
                  <Kpi
                    testId="kpi-unit-base-time"
                    label="Base avg response time"
                    value={fmtDuration(sel.base_total_sec)}
                    sub={f.base}
                    formula={{
                      description: "Average response time for the filtered selection in the base period.",
                      expression: "Avg(total response time) over selected units (base)",
                      example: `${f.base}: ${fmtDuration(sel.base_total_sec)}`,
                    }}
                  />
                  <Kpi
                    testId="kpi-unit-base-rate"
                    label="Base % ≤100m"
                    value={`${fmt(sel.base_rate)}%`}
                    sub={f.base}
                    formula={{
                      description: "Share of events closed within 100m for the filtered selection in the base period.",
                      expression: "(Σ closed ≤100m ÷ Σ actionable) × 100",
                      example: `(${fmtInt(sel.base_num)} ÷ ${fmtInt(sel.base_den)}) × 100 = ${fmt(sel.base_rate)}%`,
                    }}
                  />
                </>
              )}
              <Kpi
                testId="kpi-unit-latest-den"
                label={showBaseCompare ? "Latest actionable calls" : "Actionable calls"}
                value={fmtInt(sel.latest_den)}
                sub={f.latest}
                formula={{
                  description: "Sum of actionable calls for the filtered selection in the latest period.",
                  expression: "Σ actionable calls over selected units (latest)",
                  example: `${f.latest}: ${fmtInt(sel.latest_den)}`,
                }}
              />
              <Kpi
                testId="kpi-unit-latest-time"
                label={showBaseCompare ? "Latest avg response time" : "Avg response time"}
                value={fmtDuration(sel.latest_total_sec)}
                sub={f.latest}
                accent
                formula={{
                  description: "Average response time for the filtered selection in the latest period.",
                  expression: "Avg(total response time) over selected units (latest)",
                  example: `${f.latest}: ${fmtDuration(sel.latest_total_sec)}`,
                }}
              />
              <Kpi
                testId="kpi-unit-latest-rate"
                label={showBaseCompare ? "Latest % ≤100m" : "% ≤100m"}
                value={`${fmt(sel.latest_rate)}%`}
                sub={f.latest}
                accent
                formula={{
                  description: "Share of events closed within 100m for the filtered selection in the latest period.",
                  expression: "(Σ closed ≤100m ÷ Σ actionable) × 100",
                  example: `(${fmtInt(sel.latest_num)} ÷ ${fmtInt(sel.latest_den)}) × 100 = ${fmt(sel.latest_rate)}%`,
                }}
              />
              {showBaseCompare && (
                <Kpi
                  testId="kpi-time-imp"
                  label="Time improvement"
                  value={<Delta value={sel.time_improvement_pct} />}
                  sub="% faster vs base"
                  formula={{
                    description: "Percent reduction in average response time from base to latest for the filtered selection. Positive = faster.",
                    expression: "(Base time − Latest time) ÷ Base time × 100",
                    example: sel.time_improvement_pct == null
                      ? "No base/latest time"
                      : `(${fmtDuration(sel.base_total_sec)} − ${fmtDuration(sel.latest_total_sec)}) ÷ base = ${fmt(sel.time_improvement_pct)}%`,
                  }}
                />
              )}
              <Kpi
                testId="kpi-avg-score"
                label="Avg overall score"
                value={sel.avg_overall_score == null ? "—" : fmt(sel.avg_overall_score)}
                sub={`${fmtInt(sel.scored_count)} scored${top ? ` · #1 ${top.unit}` : ""}`}
                accent
                formula={{
                  description: `Mean overall score of scored units in the current selection. Unit overall = ${w}% performance + ${iw}% improvement.`,
                  expression: "AVERAGEIF(Include=1, Overall score)",
                  example: sel.avg_overall_score == null
                    ? "No scored units"
                    : `${fmtInt(sel.scored_count)} of ${fmtInt(sel.unit_count)} units scored · average ${fmt(sel.avg_overall_score)}`,
                }}
              />
            </motion.div>
          </div>
        )}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <button type="button" onClick={() => setShowSignals((v) => !v)} aria-expanded={showSignals} data-testid="signals-toggle"
              className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em] font-bold text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50 rounded-sm">
              Signals
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showSignals ? "rotate-0" : "-rotate-90"}`} aria-hidden />
            </button>
            <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent" />
          </div>
          <AnimatePresence initial={false}>
            {showSignals && (
              <motion.div key="signals-row" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                <motion.div
                  variants={staggerFast}
                  initial="hidden"
                  animate="show"
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${showSelection ? "lg:grid-cols-5" : "md:grid-cols-4"}`}
                  data-testid="kpi-extra-row"
                >
                  {showSelection && singleSelectionEntity && rankSignalRow?.rank != null && (
                    <Kpi
                      testId="kpi-signal-rank"
                      label="Rank"
                      value={(
                        <span>
                          #{rankSignalRow.rank}
                          <span className="text-[13px] font-medium text-slate-400 ml-1.5">/ {fmtInt(poolSize)}</span>
                        </span>
                      )}
                      sub={(
                        <span>
                          {signalUnitRrank != null ? `#${signalUnitRrank} in ${rankSignalRow.range}` : (rankSignalRow.range || "—")}
                          {signalUnitRateMove != null && (
                            <>
                              {" · rate rank "}
                              <RankMoveMark value={signalUnitRateMove} />
                            </>
                          )}
                        </span>
                      )}
                      formula={{
                        description: "Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in % ≤100m rate rank vs the base period.",
                        expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
                        example: `#${rankSignalRow.rank} of ${fmtInt(poolSize)}${signalUnitRrank != null ? ` · #${signalUnitRrank} in ${rankSignalRow.range}` : ""}${signalUnitRateMove == null ? "" : ` · rate rank ${signalUnitRateMove > 0 ? `▲${signalUnitRateMove}` : signalUnitRateMove < 0 ? `▼${-signalUnitRateMove}` : "="}`}`,
                      }}
                    />
                  )}
                  {showSelection && singleSelectionEntity && !rankSignalRow && rankSignalRange && (
                    <Kpi
                      testId="kpi-signal-rank"
                      label="Rank"
                      value={(
                        <span>
                          #{rankSignalRange.rank}
                          <span className="text-[13px] font-medium text-slate-400 ml-1.5">/ {fmtInt(rangeRanks.length)}</span>
                        </span>
                      )}
                      sub="Among ranges"
                      formula={{
                        description: "Rank of the selected range by mean unit overall score among all ranges (1 = best).",
                        expression: "Rank ranges by Avg(unit overall score)",
                        example: `#${rankSignalRange.rank} of ${fmtInt(rangeRanks.length)} ranges`,
                      }}
                    />
                  )}
                  {showSelection && !singleSelectionEntity && signalBestRank != null && signalWorstRank != null && (
                    <Kpi
                      testId="kpi-signal-best-worst-rank"
                      label="Best / worst rank"
                      value={`#${signalBestRank} — #${signalWorstRank}`}
                      sub="Statewide positions in selection"
                      formula={{
                        description: "Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection.",
                        expression: "min(rank), max(rank) over selected scored units",
                        example: `#${signalBestRank} — #${signalWorstRank} · ${fmtInt(scoredIncluded.length)} scored units`,
                      }}
                    />
                  )}
                  <Kpi testId="kpi-closed" label="Events closed ≤100m (latest)" value={fmtInt(s.latest_num)} sub={`of ${fmtInt(s.latest_responded || s.latest_den)} responded`} />
                  {showBaseCompare && (
                    <Kpi testId="kpi-pct-imp" label="% ≤100m improvement" value={<Delta value={s.improvement} />} sub="statewide pp" />
                  )}
                  <Kpi testId="kpi-rank-movement" label="Rank movement" value={<span><span className="text-emerald-700">▲ {movedUp}</span> <span className="text-rose-700 ml-2">▼ {movedDown}</span></span>}
                    sub={data.prev_window ? `vs ${data.prev_window[0]} → ${data.prev_window[1]}${showSelection ? ` · ${rankMoveScope}` : ""}` : "No earlier window"} />
                  <Kpi testId="kpi-most-consistent" label="Most consistent district" value={<span className="text-lg">{mc ? mc.unit : "—"}</span>} sub={mc ? `±${fmt(mc.volatility)} pp` : ""} />
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <RowLabel>Statewide</RowLabel>
        <motion.div
          variants={staggerFast}
          initial="hidden"
          animate="show"
          className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 ${(domain === "conviction" || domain === "timeliness") ? "xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto" : "xl:grid-cols-[repeat(7,minmax(max-content,1fr))] xl:overflow-x-auto"}`}
          data-testid="kpi-row"
        >
          {showBaseCompare && (
            <>
              <Kpi testId="kpi-base-den" label={`${scope} base ${labels.den.toLowerCase()}`} value={fmtInt(s.base_den)} sub={f.base}
                formula={{ description: `Total ${labels.den.toLowerCase()} statewide for the base period.`, expression: `Σ ${labels.den} (base period)`, example: `${f.base}: ${fmtInt(s.base_den)}` }} />
              <Kpi testId="kpi-base-num" label={`${scope} base ${labels.num.toLowerCase()}`} value={fmtInt(s.base_num)} sub={domain === "timeliness" ? `Beyond time: ${fmtInt(s.base_beyond)}` : f.base}
                formula={{ description: `Total ${labels.num.toLowerCase()} statewide for the base period.`, expression: `Σ ${labels.num} (base period)`, example: domain === "timeliness" ? `${f.base}: ${fmtInt(s.base_num)} within time · ${fmtInt(s.base_beyond)} beyond time` : `${f.base}: ${fmtInt(s.base_num)}` }} />
              <Kpi testId="kpi-base-rate" label={`Base ${labels.rate.toLowerCase()}`} value={`${fmt(s.base_rate)}%`} sub={f.base}
                formula={{ description: `${labels.rate} for the base period from summed statewide counts.`, expression: `(Σ ${labels.num} ÷ Σ ${labels.den}) × 100`, example: `(${fmtInt(s.base_num)} ÷ ${fmtInt(s.base_den)}) × 100 = ${fmt(s.base_rate)}%` }} />
            </>
          )}
          <Kpi testId="kpi-latest-den" label={showBaseCompare ? `${scope} latest ${labels.den.toLowerCase()}` : `${scope} ${labels.den.toLowerCase()}`} value={fmtInt(s.latest_den)} sub={f.latest}
            formula={{ description: `Total ${labels.den.toLowerCase()} statewide for the latest period.`, expression: `Σ ${labels.den} (latest period)`, example: `${f.latest}: ${fmtInt(s.latest_den)}` }} />
          <Kpi testId="kpi-latest-num" label={showBaseCompare ? `${scope} latest ${labels.num.toLowerCase()}` : `${scope} ${labels.num.toLowerCase()}`} value={fmtInt(s.latest_num)} sub={domain === "timeliness" ? `Beyond time: ${fmtInt(s.latest_beyond)}` : f.latest}
            formula={{ description: `Total ${labels.num.toLowerCase()} statewide for the latest period.`, expression: `Σ ${labels.num} (latest period)`, example: domain === "timeliness" ? `${f.latest}: ${fmtInt(s.latest_num)} within time · ${fmtInt(s.latest_beyond)} beyond time` : `${f.latest}: ${fmtInt(s.latest_num)}` }} />
          <Kpi testId="kpi-latest-rate" label={showBaseCompare ? `Latest ${labels.rate.toLowerCase()}` : labels.rate} value={`${fmt(s.latest_rate)}%`} sub={f.latest} accent
            formula={{ description: `${labels.rate} for the latest period from summed statewide counts.`, expression: `(Σ ${labels.num} ÷ Σ ${labels.den}) × 100`, example: `(${fmtInt(s.latest_num)} ÷ ${fmtInt(s.latest_den)}) × 100 = ${fmt(s.latest_rate)}%` }} />
          {showBaseCompare && (
            <Kpi testId="kpi-improvement" label="Improvement" value={<Delta value={s.improvement} />} sub="Latest − base rate"
              formula={{ description: "Change in the statewide rate between latest and base periods. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change). Example: 50% → 46.8% is −3.20 pp.", expression: "Latest rate − Base rate", example: `${fmt(s.latest_rate)}% − ${fmt(s.base_rate)}% = ${s.improvement == null ? "—" : `${s.improvement >= 0 ? "+" : ""}${fmt(s.improvement)} pp`}` }} />
          )}
          {(domain === "conviction" || domain === "timeliness") && (
            <Kpi
              testId="kpi-mh-overall-score"
              label="Maharashtra Overall Score"
              value={s.avg_overall_score == null ? "—" : fmt(s.avg_overall_score)}
              sub={`${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units scored`}
              accent
              formula={{
                description: domain === "timeliness"
                  ? "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected case type and Base→Latest window."
                  : "Mean of unit overall scores across all score-eligible units in Maharashtra for the selected court type and Base→Latest window.",
                expression: `Avg(unit overall score)\nOverall = ${w}% performance + ${iw}% improvement`,
                example: s.avg_overall_score == null
                  ? "No scored units"
                  : `${fmtInt(s.scored_count)} of ${fmtInt(s.unit_count)} units · average ${fmt(s.avg_overall_score)}`,
              }}
            />
          )}
        </motion.div>
      </div>

      {showSelection && (
        <div>
          <RowLabel>{selectionHeaderLabel(f, sel)}</RowLabel>
          <motion.div variants={staggerFast} initial="hidden" animate="show" className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[repeat(8,minmax(max-content,1fr))] xl:overflow-x-auto gap-3" data-testid="kpi-unit-row">
            {showBaseCompare && (
              <>
                <Kpi testId="kpi-unit-base-den" label={`Base ${labels.den.toLowerCase()}`} value={fmtInt(sel.base_den)} sub={f.base}
                  formula={{ description: `Sum of ${labels.den.toLowerCase()} for the filtered selection in the base period.`, expression: `Σ ${labels.den} over selected units (base)`, example: `${singleUnit ? unitName : selName}: ${fmtInt(sel.base_den)}` }} />
                <Kpi testId="kpi-unit-base-num" label={`Base ${labels.num.toLowerCase()}`} value={fmtInt(sel.base_num)} sub={domain === "timeliness" ? `Beyond time: ${fmtInt(sel.base_beyond)}` : f.base}
                  formula={{ description: `Sum of ${labels.num.toLowerCase()} for the filtered selection in the base period.`, expression: `Σ ${labels.num} over selected units (base)`, example: domain === "timeliness" ? `${fmtInt(sel.base_num)} within time · ${fmtInt(sel.base_beyond)} beyond time` : `${fmtInt(sel.base_num)}` }} />
                <Kpi testId="kpi-unit-base-rate" label={`Base ${labels.rate.toLowerCase()}`} value={`${fmt(sel.base_rate)}%`} sub={f.base}
                  formula={{ description: `${labels.rate} for the filtered selection in the base period.`, expression: `(Σ ${labels.num} ÷ Σ ${labels.den}) × 100`, example: `(${fmtInt(sel.base_num)} ÷ ${fmtInt(sel.base_den)}) × 100 = ${fmt(sel.base_rate)}%` }} />
              </>
            )}
            <Kpi testId="kpi-unit-latest-den" label={showBaseCompare ? `Latest ${labels.den.toLowerCase()}` : labels.den} value={fmtInt(sel.latest_den)} sub={f.latest}
              formula={{ description: `Sum of ${labels.den.toLowerCase()} for the filtered selection in the latest period.`, expression: `Σ ${labels.den} over selected units (latest)`, example: `${fmtInt(sel.latest_den)}` }} />
            <Kpi testId="kpi-unit-latest-num" label={showBaseCompare ? `Latest ${labels.num.toLowerCase()}` : labels.num} value={fmtInt(sel.latest_num)} sub={domain === "timeliness" ? `Beyond time: ${fmtInt(sel.latest_beyond)}` : f.latest}
              formula={{ description: `Sum of ${labels.num.toLowerCase()} for the filtered selection in the latest period.`, expression: `Σ ${labels.num} over selected units (latest)`, example: domain === "timeliness" ? `${fmtInt(sel.latest_num)} within time · ${fmtInt(sel.latest_beyond)} beyond time` : `${fmtInt(sel.latest_num)}` }} />
            <Kpi testId="kpi-unit-latest-rate" label={showBaseCompare ? `Latest ${labels.rate.toLowerCase()}` : labels.rate} value={`${fmt(sel.latest_rate)}%`} sub={f.latest} accent
              formula={{ description: `${labels.rate} for the filtered selection in the latest period.`, expression: `(Σ ${labels.num} ÷ Σ ${labels.den}) × 100`, example: `(${fmtInt(sel.latest_num)} ÷ ${fmtInt(sel.latest_den)}) × 100 = ${fmt(sel.latest_rate)}%` }} />
            {showBaseCompare && (
              <Kpi testId="kpi-unit-improvement" label="Improvement" value={<Delta value={sel.improvement} />} sub="Latest − base rate"
                formula={{ description: "Change in the filtered selection’s rate between latest and base periods. pp = percentage points: the absolute difference between two rates (not a percent-of-percent change). Example: 50% → 46.8% is −3.20 pp.", expression: "Selection latest rate − Selection base rate", example: `${fmt(sel.latest_rate)}% − ${fmt(sel.base_rate)}% = ${sel.improvement == null ? "—" : `${sel.improvement >= 0 ? "+" : ""}${fmt(sel.improvement)} pp`}` }} />
            )}
            <Kpi testId="kpi-avg-score" label="Avg overall score" value={fmt(sel.avg_overall_score)}
              sub={`${sel.scored_count} scored${top ? ` · #1 ${top.unit}` : ""}`} accent
              formula={{ description: `Mean overall score of scored units in the current selection. Unit overall = ${w}% performance + ${iw}% improvement.`, expression: `AVERAGEIF(Include=1, Overall score)`, example: `${sel.scored_count} of ${sel.unit_count} units scored · average ${fmt(sel.avg_overall_score)}` }} />
          </motion.div>
        </div>
      )}

      <div>
        <div className="flex items-center gap-2 mb-2">
          <button
            type="button"
            onClick={() => setShowSignals((v) => !v)}
            aria-expanded={showSignals}
            data-testid="signals-toggle"
            className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.16em] font-bold text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50 rounded-sm"
          >
            Signals
            <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showSignals ? "rotate-0" : "-rotate-90"}`} aria-hidden />
          </button>
          <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent" />
        </div>
        <AnimatePresence initial={false}>
          {showSignals && (
            <motion.div
              key="signals-row"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <motion.div
                variants={staggerFast}
                initial="hidden"
                animate="show"
                className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${showSelection ? "lg:grid-cols-5" : "md:grid-cols-4"}`}
                data-testid="kpi-extra-row"
              >
                {showSelection && singleSelectionEntity && rankSignalRow?.rank != null && (
                  <Kpi
                    testId="kpi-signal-rank"
                    label="Rank"
                    value={(
                      <span>
                        #{rankSignalRow.rank}
                        <span className="text-[13px] font-medium text-slate-400 ml-1.5">/ {fmtInt(poolSize)}</span>
                      </span>
                    )}
                    sub={(
                      <span>
                        {signalUnitRrank != null ? `#${signalUnitRrank} in ${rankSignalRow.range}` : (rankSignalRow.range || "—")}
                        {signalUnitRateMove != null && (
                          <>
                            {" · rate rank "}
                            <RankMoveMark value={signalUnitRateMove} />
                          </>
                        )}
                      </span>
                    )}
                    formula={{
                      description: "Statewide overall-score rank of the selected unit (1 = best). Subline shows rank within its range and places gained/lost in conviction-rate rank vs the base period.",
                      expression: "Rank by overall score among scored units\nRate-rank move = base rate-rank − latest rate-rank",
                      example: `#${rankSignalRow.rank} of ${fmtInt(poolSize)}${signalUnitRrank != null ? ` · #${signalUnitRrank} in ${rankSignalRow.range}` : ""}${signalUnitRateMove == null ? "" : ` · rate rank ${signalUnitRateMove > 0 ? `▲${signalUnitRateMove}` : signalUnitRateMove < 0 ? `▼${-signalUnitRateMove}` : "="}`}`,
                    }}
                  />
                )}
                {showSelection && singleSelectionEntity && !rankSignalRow && rankSignalRange && (
                  <Kpi
                    testId="kpi-signal-rank"
                    label="Rank"
                    value={(
                      <span>
                        #{rankSignalRange.rank}
                        <span className="text-[13px] font-medium text-slate-400 ml-1.5">/ {fmtInt(rangeRanks.length)}</span>
                      </span>
                    )}
                    sub="Among ranges"
                    formula={{
                      description: "Rank of the selected range by mean unit overall score among all ranges (1 = best).",
                      expression: "Rank ranges by Avg(unit overall score)",
                      example: `#${rankSignalRange.rank} of ${fmtInt(rangeRanks.length)} ranges`,
                    }}
                  />
                )}
                {showSelection && !singleSelectionEntity && signalBestRank != null && signalWorstRank != null && (
                  <Kpi
                    testId="kpi-signal-best-worst-rank"
                    label="Best / worst rank"
                    value={`#${signalBestRank} — #${signalWorstRank}`}
                    sub="Statewide positions in selection"
                    formula={{
                      description: "Best (lowest number) and worst (highest number) statewide overall-score ranks among units in the current selection.",
                      expression: "min(rank), max(rank) over selected scored units",
                      example: `#${signalBestRank} — #${signalWorstRank} · ${fmtInt(scoredIncluded.length)} scored units`,
                    }}
                  />
                )}
                {domain === "conviction" ? (
                  <>
                    <Kpi testId="kpi-acquittal-rate" label={`${scope} acquittal rate`} value={`${fmt(s.latest_acquittal_rate)}%`} sub={`Base ${fmt(s.base_acquittal_rate)}% · lower is better`}
                      formula={{ description: "Share of trial cases that did not end in conviction. Lower is better.", expression: "100 − Conviction rate", example: `Latest: 100 − ${fmt(s.latest_rate)} = ${fmt(s.latest_acquittal_rate)}%` }} />
                    <Kpi testId="kpi-session-jmfc-gap" label={data.scope_range ? "State Session − JMFC gap" : "Session − JMFC gap"} value={<Delta value={s.state_session_jmfc_gap} />} sub={`Session ${fmt(s.state_session_rate)}% vs JMFC ${fmt(s.state_jmfc_rate)}% · ${f.latest}`}
                      formula={{ description: "Session-court minus JMFC conviction rate for the latest period.", expression: "Session rate − JMFC rate", example: `${fmt(s.state_session_rate)}% − ${fmt(s.state_jmfc_rate)}%` }} />
                  </>
                ) : domain === "timeliness" ? (
                  <>
                    <Kpi testId="kpi-pending" label={`${scope} pending charge sheets`} value={fmtInt(s.latest_pending)} sub={`${fmt(s.latest_pending_rate)}% of registered · base ${fmtInt(s.base_pending)}`}
                      formula={{ description: "Registered cases neither within time nor beyond time.", expression: "Registered − Within time − Beyond time", example: `${fmtInt(s.latest_pending)} (${fmt(s.latest_pending_rate)}%)` }} />
                    <Kpi testId="kpi-late-rate" label="Late charge-sheet rate" value={`${fmt(s.latest_beyond_rate)}%`} sub={`Base ${fmt(s.base_beyond_rate)}% · lower is better`}
                      formula={{ description: "Share charge-sheeted beyond prescribed time.", expression: "(Beyond-time ÷ Registered) × 100", example: `(${fmtInt(s.latest_beyond)} ÷ ${fmtInt(s.latest_den)}) × 100 = ${fmt(s.latest_beyond_rate)}%` }} />
                  </>
                ) : null}
                <Kpi testId="kpi-rank-movement" label="Rank movement" value={<span><span className="text-emerald-700">▲ {movedUp}</span> <span className="text-rose-700 ml-2">▼ {movedDown}</span></span>}
                  sub={data.prev_window ? `vs ${data.prev_window[0]} → ${data.prev_window[1]}${showSelection ? ` · ${rankMoveScope}` : ""}` : "No earlier window to compare"}
                  formula={{
                    description: showSelection
                      ? "Units in the current Unit/Range selection that improved or declined in overall rank vs the previous window."
                      : "Units that improved or declined in overall rank vs the previous window.",
                    expression: "▲ count (prev − current > 0)\n▼ count (prev − current < 0)",
                    example: data.prev_window
                      ? `▲ ${movedUp} · ▼ ${movedDown}${showSelection ? ` · ${rankMoveScope}` : ""}`
                      : "No earlier window.",
                  }} />
                <Kpi testId="kpi-most-consistent" label="Most consistent unit" value={<span className="text-lg">{mc ? mc.unit : "—"}</span>} sub={mc ? `±${fmt(mc.volatility)} pp across all periods` : ""}
                  formula={{ description: "Unit with the lowest rate volatility across periods.", expression: "argmin(pstdev(rates))", example: mc ? `${mc.unit}: ±${fmt(mc.volatility)} pp` : "No unit with enough history." }} />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
