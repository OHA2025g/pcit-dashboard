import { Children } from "react";
import { cn } from "@/lib/utils";

/** Equal-weight field completion → 0–100. */
export function fieldProgress(flags) {
  if (!flags?.length) return 0;
  const filled = flags.filter(Boolean).length;
  return Math.round((filled / flags.length) * 100);
}

function CircleProgress({ value = 0, testId }) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const size = 36;
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - pct / 100);

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      title={`${pct}% complete`}
      data-testid={testId}
      aria-label={`${pct}% complete`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#16a34a"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-num text-[13px] font-bold text-brand-navy leading-none">
        {pct}
      </span>
    </div>
  );
}

/**
 * Locked stage-tab wizard for DISHA monthly forms.
 * Future stages (index > maxUnlockedIndex) are not selectable.
 * Already unlocked stages (including earlier ones) remain clickable for review.
 */
export default function FormStages({
  stages,
  activeIndex,
  maxUnlockedIndex,
  onSelect,
  statusLabel,
  statusOk = false,
  progressPct = 0,
  children,
  note,
  actions,
  testId = "form-stages",
}) {
  const panels = Children.toArray(children);

  return (
    <div className="flex flex-col gap-4" data-testid={testId}>
      <div className="surface-panel rounded-sm overflow-hidden">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Form stages"
            data-testid={`${testId}-tabs`}
          >
            {stages.map((s, i) => {
              const unlocked = i <= maxUnlockedIndex;
              const active = i === activeIndex;
              const done = i < activeIndex || (i <= maxUnlockedIndex && i !== activeIndex && unlocked);
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-disabled={!unlocked}
                  disabled={!unlocked}
                  onClick={() => { if (unlocked) onSelect(i); }}
                  data-testid={`${testId}-tab-${s.id}`}
                  className={cn(
                    "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-sm text-sm font-semibold transition-colors border",
                    active && "bg-brand-chrome text-white border-brand-chrome",
                    !active && unlocked && "bg-white text-brand-navy border-slate-200 hover:border-brand-navy/40",
                    !unlocked && "bg-slate-50 text-slate-400 border-slate-100 cursor-not-allowed",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex h-5 w-5 items-center justify-center rounded-sm text-[13px] font-bold",
                      active && "bg-white/20 text-white",
                      !active && unlocked && "bg-slate-100 text-brand-navy",
                      !unlocked && "bg-slate-100 text-slate-400",
                      done && !active && unlocked && "bg-emerald-50 text-emerald-800",
                    )}
                  >
                    {i + 1}
                  </span>
                  <span className="whitespace-nowrap">{s.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            <CircleProgress value={progressPct} testId={`${testId}-progress`} />
            {statusLabel && (
              <span
                className={cn(
                  "text-[13px] uppercase tracking-[0.12em] font-semibold px-2 py-0.5 rounded-sm border",
                  statusOk
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-slate-50 text-slate-600 border-slate-200",
                )}
                data-testid={`${testId}-status`}
              >
                {statusLabel}
              </span>
            )}
          </div>
        </div>

        <div
          className="p-3"
          role="tabpanel"
          data-testid={`${testId}-panel`}
        >
          {panels[activeIndex] ?? null}
        </div>
      </div>

      <div className="sticky bottom-0 z-30 border border-slate-200 rounded-sm bg-white/95 backdrop-blur-sm shadow-[0_-8px_24px_-16px_rgba(15,23,42,0.35)]">
        <div className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div className="text-base text-slate-600" data-testid={`${testId}-note`}>{note}</div>
          <div className="flex items-center gap-2 justify-end flex-wrap">{actions}</div>
        </div>
      </div>
    </div>
  );
}
