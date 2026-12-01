import { fmt } from "@/lib/format";

/** Semi-circular 0–100 score gauge (SVG). */
export default function SemiCircularGauge({
  value,
  color = "#FFBF00",
  trackColor = "#E2E8F0",
  size = 168,
  testId,
}) {
  const score = value == null || Number.isNaN(Number(value))
    ? null
    : Math.max(0, Math.min(100, Number(value)));
  const stroke = Math.max(10, Math.round(size * 0.08));
  const pad = stroke / 2 + 2;
  const r = (size / 2) - pad;
  const cx = size / 2;
  const cy = size / 2;
  const vbH = size / 2 + pad + 4;

  const polar = (t) => {
    // t: 0 → left (π), 1 → right (0)
    const a = Math.PI * (1 - t);
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  };

  const arcPath = (fromT, toT) => {
    const [x0, y0] = polar(fromT);
    const [x1, y1] = polar(toT);
    const large = toT - fromT > 0.5 ? 1 : 0;
    return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
  };

  const fillT = score == null ? 0 : score / 100;
  const [z0x] = polar(0);
  const [z1x] = polar(1);

  return (
    <div className="relative mx-auto w-full max-w-[180px]" style={{ maxWidth: size }} data-testid={testId}>
      <svg
        viewBox={`0 0 ${size} ${vbH}`}
        className="w-full h-auto block"
        role="img"
        aria-label={score == null ? "No score" : `Score ${fmt(score)}`}
      >
        <path
          d={arcPath(0, 1)}
          fill="none"
          stroke={trackColor}
          strokeWidth={stroke}
          strokeLinecap="round"
        />
        {fillT > 0.001 && (
          <path
            d={arcPath(0, fillT)}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
          />
        )}
        <text x={z0x} y={cy + 14} textAnchor="middle" className="fill-slate-400" style={{ fontSize: 10, fontWeight: 600 }}>0</text>
        <text x={z1x} y={cy + 14} textAnchor="middle" className="fill-slate-400" style={{ fontSize: 10, fontWeight: 600 }}>100</text>
      </svg>
      <div
        className="absolute inset-x-0 flex justify-center pointer-events-none"
        style={{ top: `${Math.max(28, size * 0.28)}px` }}
      >
        <span className="font-num text-2xl sm:text-[1.65rem] font-bold text-slate-900 leading-none tracking-tight">
          {score == null ? "—" : fmt(score)}
        </span>
      </div>
    </div>
  );
}
