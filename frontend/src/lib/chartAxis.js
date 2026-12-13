import { CHART } from "@/lib/chartTheme";

/**
 * Unit and range charts: show every category, rotate crowded names,
 * and reserve enough axis height for the full label.
 * Matches Conviction "Rate By Unit" — vertical labels once the axis is crowded.
 */
export function categoryAxisProps(count, narrow = false) {
  const n = Number(count) || 0;
  if (narrow) {
    if (n <= 10) return { angle: -45, fontSize: 10, height: 78 };
    if (n <= 20) return { angle: -60, fontSize: 9, height: 100 };
    return { angle: -90, fontSize: 8, height: 130 };
  }
  if (n <= 14) return { angle: -35, fontSize: 11, height: 72 };
  if (n <= 28) return { angle: -55, fontSize: 10, height: 100 };
  return { angle: -90, fontSize: 9, height: 140 };
}

export function categoryXAxisProps(count, narrow = false, fill = CHART.tick) {
  const axis = categoryAxisProps(count, narrow);
  return {
    interval: 0,
    angle: axis.angle,
    textAnchor: axis.angle === 0 ? "middle" : "end",
    height: axis.height,
    tick: { fill, fontSize: axis.fontSize },
    minTickGap: 0,
  };
}

/**
 * Period charts: show every period label, rotated once the axis is crowded
 * so month names stay fully readable instead of overlapping or being skipped.
 */
export function periodXAxisProps(count, { quarterly = false, narrow = false, fill = CHART.tick } = {}) {
  const n = Number(count) || 0;
  let angle = 0;
  let fontSize = 11;
  let height = 28;

  if (narrow) {
    if (n <= 4) {
      angle = 0;
      fontSize = 10;
      height = 28;
    } else if (n <= 8) {
      angle = -45;
      fontSize = 10;
      height = 56;
    } else if (n <= 14) {
      angle = -60;
      fontSize = 9;
      height = 64;
    } else {
      angle = -90;
      fontSize = 8;
      height = 78;
    }
  } else if (quarterly || n <= 6) {
    angle = n > 4 ? -25 : 0;
    height = angle ? 48 : 32;
  } else if (n <= 16) {
    angle = -45;
    height = 58;
  } else {
    angle = -45;
    fontSize = 10;
    height = 64;
  }

  return {
    interval: 0,
    angle,
    textAnchor: angle === 0 ? "middle" : "end",
    height,
    tick: { fill, fontSize },
    minTickGap: 0,
  };
}
