// Exact rational numbers for gear speeds. Every speed in the game is a
// product of small integer ratios, so fractions never overflow.

export interface Frac {
  n: number;
  d: number;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

export function frac(n: number, d = 1): Frac {
  if (d === 0) throw new Error('zero denominator');
  if (d < 0) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

export const ZERO: Frac = { n: 0, d: 1 };
export const ONE: Frac = { n: 1, d: 1 };

export const mul = (a: Frac, b: Frac): Frac => frac(a.n * b.n, a.d * b.d);
export const neg = (a: Frac): Frac => ({ n: -a.n, d: a.d });
export const abs = (a: Frac): Frac => ({ n: Math.abs(a.n), d: a.d });
export const eq = (a: Frac, b: Frac): boolean => a.n === b.n && a.d === b.d;
export const sign = (a: Frac): -1 | 0 | 1 => (a.n > 0 ? 1 : a.n < 0 ? -1 : 0);
export const val = (a: Frac): number => a.n / a.d;
export const isZero = (a: Frac) => a.n === 0;

/** "×2", "×½", "×1½", "×⅔" — how speeds read on badges. */
export function speedLabel(a: Frac): string {
  const x = abs(a);
  const named: Record<string, string> = { '1/2': '½', '1/3': '⅓', '2/3': '⅔', '3/2': '1½', '1/4': '¼', '3/4': '¾', '4/3': '1⅓', '9/4': '2¼', '9/2': '4½', '4/9': '4/9' };
  const k = `${x.n}/${x.d}`;
  if (x.d === 1) return `×${x.n}`;
  return `×${named[k] ?? k}`;
}
