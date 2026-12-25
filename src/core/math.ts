/**
 * Deterministic PRNG (Mulberry32), Gaussian noise, linear regression, and error helpers.
 * Keeps simulated lab readings realistic and reproducible per seed.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface LinearFitResult {
  slope: number;
  intercept: number;
  rSquared: number;
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomGaussian(rng: () => number, mean = 0, stdDev = 1): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return mean + z * stdDev;
}

export function mean(values: number[]): number {
  if (values.length === 0) return NaN;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

export function linearRegression(points: Point2D[], forceOrigin = false): LinearFitResult {
  if (points.length < 2) {
    return { slope: NaN, intercept: NaN, rSquared: NaN };
  }

  if (forceOrigin) {
    let sxx = 0;
    let sxy = 0;
    for (const p of points) {
      sxx += p.x * p.x;
      sxy += p.x * p.y;
    }
    if (sxx === 0) return { slope: NaN, intercept: 0, rSquared: NaN };
    const slope = sxy / sxx;
    const yMean = mean(points.map((p) => p.y));
    let ssTot = 0;
    let ssRes = 0;
    for (const p of points) {
      const yHat = slope * p.x;
      ssRes += (p.y - yHat) ** 2;
      ssTot += (p.y - yMean) ** 2;
    }
    return {
      slope,
      intercept: 0,
      rSquared: ssTot === 0 ? 1 : Math.max(0, 1 - ssRes / ssTot),
    };
  }

  const xMean = mean(points.map((p) => p.x));
  const yMean = mean(points.map((p) => p.y));
  let num = 0;
  let den = 0;
  for (const p of points) {
    const dx = p.x - xMean;
    num += dx * (p.y - yMean);
    den += dx * dx;
  }
  if (den === 0) return { slope: NaN, intercept: NaN, rSquared: NaN };

  const slope = num / den;
  const intercept = yMean - slope * xMean;
  let ssTot = 0;
  let ssRes = 0;
  for (const p of points) {
    const yHat = slope * p.x + intercept;
    ssRes += (p.y - yHat) ** 2;
    ssTot += (p.y - yMean) ** 2;
  }
  return {
    slope,
    intercept,
    rSquared: ssTot === 0 ? 1 : Math.max(0, 1 - ssRes / ssTot),
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
