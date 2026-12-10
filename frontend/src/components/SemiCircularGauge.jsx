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
  // Round stroke caps hang stroke/2 below the arc baseline; keep labels clear of them.
  const endLabelGap = 6;
  const endLabelSize = 10;
  const labelPad = Math.ceil(stroke / 2) + endLabelGap + endLabelSize + 2;
  const pad = stroke / 2 + 2;
  const width = size;
  const height = size / 2 + pad + labelPad;
  const cx = width / 2;
  const cy = pad + (size / 2 - pad);
  const r = Math.max(8, (size / 2) - pad - stroke / 2);
  const arcLen = Math.PI * r;
  const progress = score == null ? 0 : (score / 100) * arcLen;

  // Semicircle from left (−180°) to right (0°), drawn above the baseline.
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  // Sit the value in the open bowl, clear of the stroke.
  const scoreY = cy - Math.max(10, r * 0.22);
  const scoreFont = Math.max(15, Math.round(size * 0.145));
  const endLabelY = cy + stroke / 2 + endLabelGap;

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
          x={cx}
          y={scoreY}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="#0F172A"
          className="font-num"
          style={{ fontSize: scoreFont, fontWeight: 700 }}
        >
          {score == null ? "—" : fmt(score)}
        </text>
        <text
          x={cx - r}
          y={endLabelY}
          textAnchor="middle"
          dominantBaseline="hanging"
          fill="#94A3B8"
          style={{ fontSize: endLabelSize, fontWeight: 600 }}
        >
          0
        </text>
        <text
          x={cx + r}
          y={endLabelY}
          textAnchor="middle"
          dominantBaseline="hanging"
          fill="#94A3B8"
          style={{ fontSize: endLabelSize, fontWeight: 600 }}
        >
          100
        </text>
      </svg>
    </div>
  );
}
