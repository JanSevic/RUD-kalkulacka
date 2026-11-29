import type { RokMapa } from './types';

export const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

/** Hodnota z mapy po letech, kde chybějící rok = poslední známý dřívější rok (nebo výchozí). */
export function carry(map: Record<string, number> | undefined, year: number, fallback: number): number {
  if (!map) return fallback;
  let best: number | null = null;
  let by = -Infinity;
  for (const [k, v] of Object.entries(map)) {
    const y = Number(k);
    if (y <= year && y > by && v != null) {
      by = y;
      best = v;
    }
  }
  return best ?? fallback;
}

/** Hodnota zadaná uživatelem pro rok, nebo null (prázdná buňka). */
export function input(map: RokMapa | undefined, year: number): number | null {
  const v = map?.[String(year)];
  return v == null || Number.isNaN(v) ? null : v;
}
