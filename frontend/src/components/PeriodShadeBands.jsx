import { ReferenceArea, ReferenceLine } from "recharts";

const BASE = {
  fill: "#E7D7B4",
  fillOpacity: 0.55,
  label: "Base",
  labelFill: "#8a6a28",
};
const LATEST = {
  fill: "#E4EAF1",
  fillOpacity: 0.9,
  label: "Latest",
  labelFill: "#0F3D5E",
};

/** Minimum pixel width so a single-category Base/Latest still shows a visible strip. */
const MIN_BAND_PX = 20;

function expandBandShape(props) {
  const {
    x = 0,
    y = 0,
    width = 0,
    height = 0,
    fill,
    fillOpacity,
    opacity,
  } = props;
  const rawW = Number(width) || 0;
  const w = Math.max(rawW, MIN_BAND_PX);
  const cx = Number(x) + rawW / 2;
  return (
    <rect
      x={cx - w / 2}
      y={y}
      width={w}
      height={height}
      fill={fill}
      fillOpacity={fillOpacity ?? opacity ?? 1}
    />
  );
}

function Shade({ shade, style }) {
  if (!shade?.x1 || !shade?.x2) return null;
  const single = shade.x1 === shade.x2;
  const label = {
    value: style.label,
    position: single ? "top" : "insideTop",
    fill: style.labelFill,
    fontSize: 11,
    fontWeight: 700,
  };

  // Categorical ReferenceArea with x1===x2 paints zero width; use a thick ReferenceLine strip.
  if (single) {
    return (
      <ReferenceLine
        x={shade.x1}
        stroke={style.fill}
        strokeWidth={MIN_BAND_PX}
        strokeOpacity={Math.min(1, style.fillOpacity + 0.15)}
        ifOverflow="visible"
        label={label}
      />
    );
  }

  return (
    <ReferenceArea
      x1={shade.x1}
      x2={shade.x2}
      fill={style.fill}
      fillOpacity={style.fillOpacity}
      label={label}
      shape={expandBandShape}
    />
  );
}

/** Base (beige) + Latest (blue-grey) period highlights for conviction trend charts. */
export default function PeriodShadeBands({ baseShade, latestShade }) {
  return (
    <>
      <Shade shade={baseShade} style={BASE} />
      <Shade shade={latestShade} style={LATEST} />
    </>
  );
}
