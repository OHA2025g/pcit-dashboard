import { fmt } from "@/lib/format";

/** Semi-circular 0–100 score gauge (SVG stroke-dasharray). */
export default function SemiCircularGauge({
  value,
  color = "#FFBF00",
  trackColor = "#E2E8F0",
  size = 124,
  testId,
}) {
  const score = value == null || Number.isNaN(Number(value))
    ? null
    : Math.max(0, Math.min(100, Number(value)));

  const stroke = Math.max(9, Math.round(size * 0.08));
  const pad = stroke + 4;
  const width = size;
  const height = size / 2 + pad;
  const cx = width / 2;
  const cy = height - pad / 2;
  const r = Math.max(8, Math.min(cx, cy) - stroke / 2 - 2);
  const arcLen = Math.PI * r;
  const progress = score == null ? 0 : (score / 100) * arcLen;

  // Semicircle from left (−180°) to right (0°), drawn above the baseline.
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;

  return (
    <div
      className="relative mx-auto w-full overflow-visible"
      style={{ maxWidth: size }}
      data-testid={testId}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block overflow-visible"
        role="img"
        aria-label={score == null ? "No score" : `Score ${fmt(score)}`}
      >
        <path
          d={d}
          fill="none"
          stroke={trackColor}
          strokeWidth={stroke}
          strokeLinecap="round"
        />
        {progress > 0.5 && (
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${progress} ${arcLen}`}
          />
        )}
        <text
          x={cx - r}
          y={cy + Math.min(12, pad * 0.5)}
          textAnchor="middle"
          fill="#94A3B8"
          style={{ fontSize: 9, fontWeight: 600 }}
        >
          0
        </text>
        <text
          x={cx + r}
          y={cy + Math.min(12, pad * 0.5)}
          textAnchor="middle"
          fill="#94A3B8"
          style={{ fontSize: 9, fontWeight: 600 }}
        >
          100
        </text>
      </svg>
      <div
        className="absolute inset-x-0 flex justify-center pointer-events-none"
        style={{ top: `${Math.round(height * 0.38)}px` }}
      >
        <span className="font-num text-xl sm:text-[1.35rem] font-bold text-slate-900 leading-none tracking-tight">
          {score == null ? "—" : fmt(score)}
        </span>
      </div>
    </div>
  );
}
