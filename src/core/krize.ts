// Krizový test: sdílené daně v rozpočtovém roce meziročně propadnou jako v minulé krizi a dál rostou podle
// predikce MF z nižší úrovně (ztrátu nedoženou). Výdaje a ostatní příjmy beze změny. U městské části se
// propad přenese přes sdílené daně města do převodů od města.
import type { ObecData, SpolecnaData, Vstupy } from './types';
import { vypocet, type Vysledek } from './vyhled';

export interface Krize { id: string; nazev: string; propad: number; zdroj: string }

/** Meziroční propad celostátních sdílených daní v minulých krizích. */
export const KRIZE: Krize[] = [
  { id: '2009', nazev: 'jako v roce 2009', propad: 0.135, zdroj: 'DPH, DPFO a DPPO celostátně 2008 → 2009: 579,1 → 501,2 mld. Kč (státní závěrečný účet 2009)' },
  { id: '2020', nazev: 'jako v roce 2020', propad: 0.061, zdroj: 'sdílené daně všech obcí 2019 → 2020: 209,3 → 196,5 mld. Kč (Monitor)' },
];

export interface VysledekKrize {
  krize: Krize;
  /** Rok propadu (rozpočtový rok výhledu). */
  rok: number;
  /** Výpadek příjmů proti výhledu za roky výhledu celkem. */
  vypadek: number;
  stavKonec: number | null;
  stavMin: number | null;
  rokMin: number | null;
  /** Co by chybělo (prostředky na účtech nestačí), celkem a po letech. */
  chybi: number;
  rokyChybi: number[];
}

export function krizovyTest(sp: SpolecnaData, obec: ObecData, v: Vstupy, r: Vysledek, k: Krize): VysledekKrize | null {
  const rok = r.prvniRok + 1;
  const p = sp.predikce.roky;
  const p0 = p[rok - 1];
  const p1 = p[rok];
  if (!p0 || !p1) return null;
  // Rok krize = předchozí rok × (1 − propad); další roky si ponechají růst podle predikce.
  const f = { dph: ((1 - k.propad) * p0.dph) / p1.dph, dpfo: ((1 - k.propad) * p0.dpfo) / p1.dpfo, dppo: ((1 - k.propad) * p0.dppo) / p1.dppo };
  const roky = Object.fromEntries(Object.entries(p).map(([y, x]) => [y, Number(y) >= rok ? { ...x, dph: x.dph * f.dph, dpfo: x.dpfo * f.dpfo, dppo: x.dppo * f.dppo } : x]));
  const windfall = Object.fromEntries(Object.entries(sp.predikce.windfall).map(([y, x]) => [y, Number(y) >= rok ? x * f.dppo : x]));
  const rk = vypocet({ ...sp, predikce: { ...sp.predikce, roky, windfall } }, obec, v);
  const bilance = rk.bilance;
  const sStavem = bilance.filter((b) => b.stavUctu != null);
  const min = sStavem.length ? sStavem.reduce((a, b) => (b.stavUctu! < a.stavUctu! ? b : a)) : null;
  const chybi = bilance.filter((b) => b.rozdil < -0.5);
  return {
    krize: k,
    rok,
    vypadek: r.bilance.reduce((s, b) => s + b.prijmy, 0) - bilance.reduce((s, b) => s + b.prijmy, 0),
    stavKonec: bilance[bilance.length - 1]?.stavUctu ?? null,
    stavMin: min?.stavUctu ?? null,
    rokMin: min?.rok ?? null,
    chybi: chybi.reduce((s, b) => s - b.rozdil, 0),
    rokyChybi: chybi.map((b) => b.rok),
  };
}
