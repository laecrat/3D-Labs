/**
 * Numeric formatting, significant-figure helpers, and safe input guards.
 * Ensures readings never display raw floating-point artifacts like 0.30000000000000004.
 */

export function cleanFloat(value: number, precision = 12): number {
  if (!Number.isFinite(value)) return NaN;
  const rounded = Number.parseFloat(value.toPrecision(precision));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatFixed(value: number, decimalPlaces: number): string {
  if (!Number.isFinite(value)) return '—';
  const safePlaces = Math.max(0, Math.min(8, decimalPlaces));
  const fixed = cleanFloat(value).toFixed(safePlaces);
  return fixed === '-0' || /^-0\.0+$/.test(fixed) ? fixed.slice(1) : fixed;
}

export function formatSigFigs(value: number, sigFigs: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return sigFigs <= 1 ? '0' : `0.${'0'.repeat(sigFigs - 1)}`;
  const n = Math.max(1, Math.min(8, sigFigs));
  return Number.parseFloat(value.toPrecision(n)).toPrecision(n);
}

export function snapToLeastCount(value: number, leastCount: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(leastCount) || leastCount <= 0) {
    return value;
  }
  return cleanFloat(Math.round(value / leastCount) * leastCount);
}

export function parseFiniteNumber(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function percentError(measured: number, expected: number): number {
  if (!Number.isFinite(measured) || !Number.isFinite(expected) || expected === 0) {
    return NaN;
  }
  return Math.abs((measured - expected) / expected) * 100;
}

export function isWithinTolerance(
  measured: number,
  expected: number,
  tolerancePercent: number
): boolean {
  const err = percentError(measured, expected);
  return Number.isFinite(err) && err <= tolerancePercent;
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
