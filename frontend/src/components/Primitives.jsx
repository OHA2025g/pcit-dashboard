import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { motion } from "framer-motion";
import { CATEGORY_STYLES, toProperCase } from "@/lib/format";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fadeUp } from "@/lib/motion";
import { cn } from "@/lib/utils";

export const CategoryBadge = ({ value, testId }) => {
  const s = CATEGORY_STYLES[value] || CATEGORY_STYLES["Not scored"];
  return (
    <span data-testid={testId} className={`inline-flex items-center gap-1.5 border px-2 py-0.5 rounded-sm text-[11px] font-semibold whitespace-nowrap ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />{value}
    </span>
  );
};

export const Panel = ({ title, subtitle, right, children, className = "", bodyClassName = "", testId, tone = "default" }) => {
  const displayTitle = typeof title === "string" ? toProperCase(title) : title;
  return (
  <motion.section
    variants={fadeUp}
    initial="hidden"
    animate="show"
    data-testid={testId}
    className={cn(
      "rounded-sm rise overflow-hidden flex flex-col h-full",
      tone === "emphasis" ? "surface-panel-emphasis" : "surface-panel",
      className,
    )}
  >
    {(displayTitle || right) && (
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 px-3 sm:px-5 pt-3 sm:pt-4 pb-3 border-b border-slate-100/90 bg-gradient-to-b from-white to-slate-50/40 shrink-0">
        <div className="min-w-0">
          <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 tracking-tight">{displayTitle}</h3>
          {subtitle && <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>}
        </div>
        {right ? <div className="w-full sm:w-auto shrink-0 min-w-0">{right}</div> : null}
      </div>
    )}
    <div className={cn("p-3 sm:p-5 flex-1 min-w-0", bodyClassName)}>{children}</div>
  </motion.section>
  );
};

/** Dark unit-list tip — same look as category-distribution legend hover. */
function KpiUnitsTooltip({ title, units, testId, style, onMouseEnter, onMouseLeave }) {
  return (
    <div
      className="rounded-sm bg-[#0B1220] text-white text-xs px-3 py-2 shadow-lg border border-slate-800 w-max min-w-[12rem] max-w-[260px] max-h-56 overflow-y-auto"
      style={style}
      data-testid={testId}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="font-semibold mb-1.5 text-slate-200">
        {title}{" "}
        <span className="font-num text-slate-400">({units.length})</span>
      </div>
      {units.length ? (
        <ul className="space-y-0.5">
          {units.map((u) => (
            <li key={u} className="text-slate-300 leading-snug whitespace-nowrap">{u}</li>
          ))}
        </ul>
      ) : (
        <div className="text-slate-500">No units listed</div>
      )}
    </div>
  );
}

export const Kpi = ({
  label,
  value,
  sub,
  accent,
  tone,
  testId,
  formula,
  hoverUnits,
  hoverTitle,
  /** Overview keeps compact titles; domain sections use the larger default. */
  titleSize = "md",
}) => {
  const cardRef = useRef(null);
  const closeTimer = useRef(null);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [tipPos, setTipPos] = useState(null);
  const displayLabel = typeof label === "string" ? toProperCase(label) : label;
  const displayHoverTitle = typeof hoverTitle === "string" ? toProperCase(hoverTitle) : hoverTitle;
  const compactTitle = titleSize === "sm";
  const isBase = tone === "base" || (typeof testId === "string" && /(^|-)base(-|$)/.test(testId));
  const isLatest = tone === "latest" || (typeof testId === "string" && /(^|-)latest(-|$)/.test(testId));
  const isChange =
    tone === "change" ||
    (typeof testId === "string" && /(^|-)(improvement|improv|time-imp|pct-imp)(-|$)/.test(testId));
  const units = Array.isArray(hoverUnits) ? hoverUnits : [];
  const showUnitList = units.length > 0;

  const openUnits = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setUnitsOpen(true);
  };
  const scheduleCloseUnits = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setUnitsOpen(false), 120);
  };

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  useLayoutEffect(() => {
    if (!unitsOpen || !showUnitList || !cardRef.current) {
      setTipPos(null);
      return undefined;
    }
    const place = () => {
      const r = cardRef.current.getBoundingClientRect();
      const tipWidth = Math.min(260, Math.max(192, r.width));
      const left = Math.min(
        Math.max(8, r.left),
        window.innerWidth - tipWidth - 8,
      );
      const spaceBelow = window.innerHeight - r.bottom;
      const placeAbove = spaceBelow < 180 && r.top > spaceBelow;
      setTipPos({
        position: "fixed",
        left,
        width: tipWidth,
        zIndex: 80,
        ...(placeAbove
          ? { bottom: window.innerHeight - r.top + 6, top: "auto" }
          : { top: r.bottom + 6, bottom: "auto" }),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [unitsOpen, showUnitList, units.length]);

  return (
  <motion.div
    ref={cardRef}
    variants={fadeUp}
    initial="hidden"
    whileInView="show"
    viewport={{ once: true, margin: "-20px" }}
    data-testid={testId}
    onMouseEnter={showUnitList ? openUnits : undefined}
    onMouseLeave={showUnitList ? scheduleCloseUnits : undefined}
    className={cn(
      "surface-panel rounded-sm px-2.5 py-3 sm:px-3 sm:py-3.5 relative overflow-visible h-full flex flex-col transition-shadow duration-200 hover:shadow-md hover:shadow-slate-900/5 min-w-0",
      accent && !isBase && !isLatest && !isChange && "kpi-accent-rail",
      isBase && "kpi-base",
      isLatest && !isBase && "kpi-latest",
      isChange && !isBase && !isLatest && "kpi-change",
      showUnitList && "cursor-default",
    )}
  >
    {formula && (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid={testId ? `${testId}-info` : undefined}
            aria-label={`How ${displayLabel} is calculated`}
            className="kpi-info-btn absolute top-2 right-2 z-10 h-6 w-6 inline-flex items-center justify-center rounded-sm border border-slate-200 bg-white text-slate-500 hover:text-brand-navy hover:border-teal-600 hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/50 transition-colors"
          >
            <Info className="h-3.5 w-3.5" strokeWidth={2.25} />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" side="bottom" className="w-80 p-3.5 rounded-sm border-slate-200 shadow-lg bg-white surface-panel">
          <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-teal-700">How it’s calculated</div>
          <div className="text-sm font-semibold text-slate-900 mt-1 leading-snug">{displayLabel}</div>
          {typeof formula === "string" ? (
            <p className="text-xs text-slate-600 mt-2 leading-relaxed whitespace-pre-wrap">{formula}</p>
          ) : (
            <div className="mt-2 space-y-2">
              {formula.description && <p className="text-xs text-slate-600 leading-relaxed">{formula.description}</p>}
              {formula.expression && (
                <div className="rounded-sm bg-slate-50 border border-slate-100 px-2.5 py-2 font-mono text-[11px] text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {formula.expression}
                </div>
              )}
              {formula.example && <p className="text-[11px] text-slate-500 leading-relaxed">{formula.example}</p>}
            </div>
          )}
        </PopoverContent>
      </Popover>
    )}
    <div
      className={cn(
        "kpi-label tracking-[0.02em] font-semibold text-slate-600 leading-snug break-words whitespace-normal line-clamp-2",
        compactTitle ? "text-[11px] h-[2.6em]" : "text-sm h-[2.75em]",
        formula ? "pr-7" : "pr-0",
      )}
      title={typeof displayLabel === "string" ? displayLabel : undefined}
    >
      {displayLabel}
    </div>
    <div className="kpi-figure font-num text-xl sm:text-2xl font-semibold text-slate-900 mt-2 tracking-tight leading-snug h-[3.1rem] sm:h-[3.5rem] min-w-0 break-words whitespace-normal [overflow-wrap:anywhere] flex items-end [&>*]:min-w-0 [&>*]:max-w-full [&>*]:break-words [&>*]:whitespace-normal [&>*]:line-clamp-2">
      {value}
    </div>
    <div className="kpi-sub text-xs text-slate-500 mt-auto pt-1.5 min-h-[2.5rem] leading-snug break-words whitespace-normal line-clamp-2">{sub || "\u00A0"}</div>
    {showUnitList && unitsOpen && tipPos && typeof document !== "undefined" && createPortal(
      <KpiUnitsTooltip
        title={displayHoverTitle || displayLabel}
        units={units}
        testId={testId ? `${testId}-units` : "kpi-units-tooltip"}
        style={tipPos}
        onMouseEnter={openUnits}
        onMouseLeave={scheduleCloseUnits}
      />,
      document.body,
    )}
  </motion.div>
  );
};

export const Delta = ({ value, suffix = " pp", invert = false, arrows = false, testId }) => {
  if (value === null || value === undefined) return <span data-testid={testId}>—</span>;
  const signed = invert ? -value : value;
  const tone = signed > 0 ? "delta-positive" : signed < 0 ? "delta-negative" : "delta-zero";
  const mark = arrows
    ? (value > 0 ? "▲ " : value < 0 ? "▼ " : "")
    : (value > 0 ? "+" : "");
  const figure = arrows ? Math.abs(Number(value)).toFixed(2) : Number(value).toFixed(2);
  return (
    <span data-testid={testId} className={`font-num font-semibold ${tone}`}>
      {mark}{figure}{suffix}
    </span>
  );
};
