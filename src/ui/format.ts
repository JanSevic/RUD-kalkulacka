const nf0 = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
// Bez „-0“: zaokrouhlená nula se zobrazí jako 0.
export const kc = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : nf0.format(Math.round(x) || 0));
export const num = (x: number | null | undefined, d = 2) =>
  x == null || !Number.isFinite(x) ? '–' : new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: d, maximumFractionDigits: d }).format(x);
export const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? '–' : num(x * 100, d) + ' %');
/** Procento obce ve tvaru vyhlášky (0,003065). */
export const proc = (x: number) => num(x * 100, 7);
export const datum = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d && m && y ? `${Number(d)}. ${Number(m)}. ${y}` : iso;
};

/** Parsování čísla zadaného česky (mezery, čárka). Prázdné → null. */
export function parseCz(s: string): number | null {
  const t = s.replace(/[\s ]/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const MESICE_1 = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
/** „leden–říjen“ (data Monitoru od začátku roku do měsíce m). */
export const odLedna = (m: number) => (m === 1 ? 'leden' : `leden–${MESICE_1[m - 1]}`);
