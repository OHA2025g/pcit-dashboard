import { motion } from "framer-motion";

/** Soft recessed pill toggle (Range/Unit style) with a sliding white thumb. */
export default function PillSwitch({ value, onChange, options, testId, ariaLabel, cols }) {
  const activeIdx = Math.max(0, options.findIndex((o) => o.id === value));
  const colCount = cols || options.length;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
      className="relative inline-grid w-full sm:w-auto items-center rounded-full p-1 max-w-full"
      style={{
        gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
        background: "#E8ECF1",
        boxShadow: "inset 0 1px 2px rgba(15, 23, 42, 0.12), inset 0 -1px 1px rgba(255,255,255,0.7)",
      }}
    >
      <motion.span
        aria-hidden
        className="absolute top-1 bottom-1 left-1 rounded-full bg-white"
        style={{
          width: `calc(${100 / colCount}% - 4px)`,
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.16), 0 0 0 1px rgba(15, 23, 42, 0.04)",
        }}
        animate={{ x: `${activeIdx * 100}%` }}
        transition={{ type: "spring", stiffness: 420, damping: 36 }}
      />
      {colCount === 2 && (
        <span aria-hidden className="pointer-events-none absolute left-1/2 top-2 bottom-2 w-px -translate-x-1/2 bg-slate-300/70 z-[1]" />
      )}
      {options.map((opt) => {
        const active = value === opt.id;
        const disabled = !!opt.disabled;
        return (
          <button
            key={opt.id}
            type="button"
            data-testid={`${testId}-${opt.id}`}
            aria-pressed={active}
            aria-disabled={disabled || undefined}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              onChange(opt.id);
            }}
            className={`relative z-[2] min-w-0 sm:min-w-[3.75rem] px-2 sm:px-3 py-1.5 text-[12px] sm:text-[13px] leading-tight sm:leading-none truncate transition-colors ${
              disabled
                ? "text-slate-400 font-medium cursor-not-allowed opacity-60"
                : active
                  ? "text-slate-900 font-semibold"
                  : "text-slate-500 font-medium hover:text-slate-700"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
