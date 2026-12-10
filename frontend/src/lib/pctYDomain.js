/**
 * Stepped Y domain for percentage rate charts.
 * Default 0–25; open to 40 / 60 / 100 when any series (or MH) value crosses
 * 24 / 36 / 56 respectively.
 */
export const PCT_Y_DOMAIN_DYNAMIC = {
  softMax: 25,
  steps: [
    { openAbove: 24, max: 40 },
    { openAbove: 36, max: 60 },
    { openAbove: 56, max: 100 },
  ],
};

/** Resolve the Y max for a data max using softMax + optional stepped thresholds. */
export function steppedPctYMax(dataMax, cfg = PCT_Y_DOMAIN_DYNAMIC) {
  const max = Number(dataMax);
  const soft = Number(cfg?.softMax);
  const softMax = Number.isFinite(soft) ? soft : 25;
  if (!Number.isFinite(max)) return softMax;

  const steps = Array.isArray(cfg?.steps) ? cfg.steps : [];
  if (steps.length) {
    let chosen = softMax;
    for (const step of steps) {
      const above = Number(step?.openAbove);
      const stepMax = Number(step?.max);
      if (Number.isFinite(above) && Number.isFinite(stepMax) && max > above) {
        chosen = stepMax;
      }
    }
    return chosen;
  }

  const hard = Number(cfg?.hardMax);
  const openAboveRaw = Number(cfg?.openAbove);
  const hardMax = Number.isFinite(hard) ? hard : 100;
  const openAbove = Number.isFinite(openAboveRaw) ? openAboveRaw : softMax;
  return max > openAbove ? hardMax : softMax;
}

export function steppedPctYDomain(dataMax, cfg = PCT_Y_DOMAIN_DYNAMIC) {
  return [0, steppedPctYMax(dataMax, cfg)];
}
