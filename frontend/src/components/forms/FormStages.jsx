import { Children } from "react";
import { cn } from "@/lib/utils";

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
  children,
  note,
  actions,
  testId = "form-stages",
}) {
  const panels = Children.toArray(children);

  return (
    <div className="flex flex-col gap-4 flex-1 min-h-0" data-testid={testId}>
      <div className="surface-panel rounded-sm overflow-hidden flex flex-col flex-1 min-h-0">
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
                    "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-sm text-xs font-semibold transition-colors border",
                    active && "bg-brand-chrome text-white border-brand-chrome",
                    !active && unlocked && "bg-white text-brand-navy border-slate-200 hover:border-brand-navy/40",
                    !unlocked && "bg-slate-50 text-slate-400 border-slate-100 cursor-not-allowed",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex h-5 w-5 items-center justify-center rounded-sm text-[10px] font-bold",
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
          {statusLabel && (
            <span
              className={cn(
                "text-[10px] uppercase tracking-[0.12em] font-semibold px-2 py-0.5 rounded-sm border shrink-0 self-start sm:self-auto",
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

        <div
          className="p-3 flex-1"
          role="tabpanel"
          data-testid={`${testId}-panel`}
        >
          {panels[activeIndex] ?? null}
        </div>
      </div>

      <div className="sticky bottom-0 z-30 mt-auto border border-slate-200 rounded-sm bg-white/95 backdrop-blur-sm shadow-[0_-8px_24px_-16px_rgba(15,23,42,0.35)]">
        <div className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <div className="text-sm text-slate-600" data-testid={`${testId}-note`}>{note}</div>
          <div className="flex items-center gap-2 justify-end flex-wrap">{actions}</div>
        </div>
      </div>
    </div>
  );
}
