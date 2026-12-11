import { ReferenceArea } from "recharts";

const BASE = {
  fill: "#E7D7B4",
  fillOpacity: 0.35,
  label: "Base",
  labelFill: "#8a6a28",
};
const LATEST = {
  fill: "#C5D4E3",
  fillOpacity: 0.4,
  label: "Latest",
  labelFill: "#0F3D5E",
};
const SELECTED = {
  fill: "#C5D4E3",
  fillOpacity: 0.4,
  label: "Selected",
  labelFill: "#0F3D5E",
};

/** Minimum pixel width so a single-category Base/Latest still shows a visible strip. */
const MIN_BAND_PX = 28;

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
      style={{ pointerEvents: "none" }}
    />
  );
}

function sameBand(a, b) {
  return !!(a?.x1 && a?.x2 && b?.x1 && b?.x2 && a.x1 === b.x1 && a.x2 === b.x2);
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

  // Always use ReferenceArea (with expanded shape for single categories) behind the series
  // so bars/lines stay visible. Avoid thick ReferenceLine overlays that cover chart marks.
  return (
    <ReferenceArea
      x1={shade.x1}
      x2={shade.x2}
      fill={style.fill}
      fillOpacity={style.fillOpacity}
      label={label}
      shape={expandBandShape}
      isFront={false}
      ifOverflow="visible"
    />
  );
}

/**
 * Period highlights for overview trend charts.
 * - Base (beige) + Latest (blue-grey) when comparing two periods
 * - Selected (blue-grey, single label) for Selected Period mode
 * - If Base and Latest land on the same tick, collapse to one "Selected" band
 */
export default function PeriodShadeBands({ baseShade, latestShade, selectedShade }) {
  if (selectedShade?.x1 && selectedShade?.x2) {
    return <Shade shade={selectedShade} style={SELECTED} />;
  }
  if (sameBand(baseShade, latestShade)) {
    return <Shade shade={latestShade || baseShade} style={SELECTED} />;
  }
  return (
    <>
      <Shade shade={baseShade} style={BASE} />
      <Shade shade={latestShade} style={LATEST} />
    </>
  );
}
