// Krizový test: sdílené daně se od rozpočtového roku vyvíjejí jako v minulé krizi (skutečné meziroční změny
// celostátního výnosu), potom podle predikce MF – po krizi 2020 se vrátí na predikci, po krizi 2009 rostou
// podle predikce z dosažené (nižší) úrovně. Výdaje a ostatní příjmy beze změny. U městské části se změna
// přenese přes sdílené daně města do převodů od města.
import type { ObecData, SpolecnaData, Vstupy } from './types';
import { vypocet, type Vysledek } from './vyhled';

export interface Krize {
  id: string;
  nazev: string;
  /** Meziroční změny sdílených daní od roku krize (první = propad). */
  prubeh: number[];
  /** Po krizi zpět na predikci MF (jinak růst podle predikce z dosažené úrovně). */
  navrat: boolean;
  zdroj: string;
}

/** Průběh minulých krizí (meziroční změny výnosu sdílených daní). */
export const KRIZE: Krize[] = [
  {
    id: '2009', nazev: 'jako v roce 2009', prubeh: [-0.135, 0.044, 0.004], navrat: false,
    zdroj: 'DPH, DPFO a DPPO celostátně 2008–2011: 579,1 → 501,2 → 523,4 → 525,4 mld. Kč (státní závěrečné účty 2009–2011)',
  },
  {
    id: '2020', nazev: 'jako v roce 2020', prubeh: [-0.061], navrat: true,
    zdroj: 'sdílené daně všech obcí 2019–2021: 209,3 → 196,5 → 220,4 mld. Kč (Monitor)',
  },
];

/** Popis průběhu pro text: „−13,5 %, pak +4,4 % a +0,4 %, dál podle predikce z nižší úrovně“. */
export function popisPrubehu(k: Krize): string {
  const p = (x: number) => `${x < 0 ? '−' : '+'}${(Math.abs(x) * 100).toFixed(1).replace('.', ',')} %`;
  const dal = k.prubeh.slice(1).map(p);
  return `${p(k.prubeh[0])}${dal.length ? `, pak ${dal.join(' a ')}` : ''}, ${k.navrat ? 'další rok zpět na predikci MF' : 'dál růst podle predikce MF z nižší úrovně'}`;
}

export interface VysledekKrize {
  krize: Krize;
  /** Rok propadu (rozpočtový rok výhledu). */
  rok: number;
  /** O kolik by byly příjmy nižší než ve výhledu: sečteno od roku krize do konce výhledu (dřív se nic nemění) a v samotném roce krize. */
  vypadek: number;
  vypadekRokKrize: number;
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
  const suma = (y: number) => (p[y] ? p[y].dph + p[y].dpfo + p[y].dppo : null);
  if (suma(rok - 1) == null || suma(rok) == null) return null;
  // Úroveň v krizi a po ní; poměr k predikci se uplatní na všechny tři daně stejně.
  const pomer: Record<number, number> = {};
  let uroven = suma(rok - 1)!;
  for (let y = rok; suma(y) != null; y++) {
    const t = y - rok;
    if (t < k.prubeh.length) uroven *= 1 + k.prubeh[t];
    else uroven = k.navrat ? suma(y)! : uroven * (suma(y)! / suma(y - 1)!);
    pomer[y] = uroven / suma(y)!;
  }
  const roky = Object.fromEntries(Object.entries(p).map(([y, x]) => [y, pomer[Number(y)] != null ? { ...x, dph: x.dph * pomer[Number(y)], dpfo: x.dpfo * pomer[Number(y)], dppo: x.dppo * pomer[Number(y)] } : x]));
  const windfall = Object.fromEntries(Object.entries(sp.predikce.windfall).map(([y, x]) => [y, pomer[Number(y)] != null ? x * pomer[Number(y)] : x]));
  const rk = vypocet({ ...sp, predikce: { ...sp.predikce, roky, windfall } }, obec, v);
  const bilance = rk.bilance;
  const sStavem = bilance.filter((b) => b.stavUctu != null);
  const min = sStavem.length ? sStavem.reduce((a, b) => (b.stavUctu! < a.stavUctu! ? b : a)) : null;
  const chybi = bilance.filter((b) => b.rozdil < -0.5);
  return {
    krize: k,
    rok,
    vypadek: r.bilance.reduce((s, b) => s + b.prijmy, 0) - bilance.reduce((s, b) => s + b.prijmy, 0),
    vypadekRokKrize: (r.bilance.find((b) => b.rok === rok)?.prijmy ?? 0) - (bilance.find((b) => b.rok === rok)?.prijmy ?? 0),
    stavKonec: bilance[bilance.length - 1]?.stavUctu ?? null,
    stavMin: min?.stavUctu ?? null,
    rokMin: min?.rok ?? null,
    chybi: chybi.reduce((s, b) => s - b.rozdil, 0),
    rokyChybi: chybi.map((b) => b.rok),
  };
}
