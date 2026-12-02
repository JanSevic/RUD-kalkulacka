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

export interface RokKrize {
  rok: number;
  /** O kolik méně příjmů než ve výhledu. */
  pokles: number;
  /** Příjmy − výdaje v krizi. */
  saldo: number;
  /** Prostředky na účtech k 31. 12.; záporné = kolik by chybělo (nutný úvěr). Null bez údaje o účtech. */
  stav: number | null;
}

export interface VysledekKrize {
  krize: Krize;
  /** Rok krize (rozpočtový rok výhledu). */
  rok: number;
  /** Roky od krize do konce výhledu. */
  roky: RokKrize[];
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
  const predikce = Object.fromEntries(Object.entries(p).map(([y, x]) => [y, pomer[Number(y)] != null ? { ...x, dph: x.dph * pomer[Number(y)], dpfo: x.dpfo * pomer[Number(y)], dppo: x.dppo * pomer[Number(y)] } : x]));
  const windfall = Object.fromEntries(Object.entries(sp.predikce.windfall).map(([y, x]) => [y, pomer[Number(y)] != null ? x * pomer[Number(y)] : x]));
  const rk = vypocet({ ...sp, predikce: { ...sp.predikce, roky: predikce, windfall } }, obec, v);
  // Stav účtů: dokud stačí, jako ve výpočtu; schodek nad zůstatek se odečte (záporný stav = chybí).
  let chybi = 0;
  const roky: RokKrize[] = [];
  for (const b of rk.bilance) {
    if (b.rozdil < -0.5) chybi -= b.rozdil;
    if (b.rok < rok) continue;
    const zakl = r.bilance.find((x) => x.rok === b.rok);
    roky.push({ rok: b.rok, pokles: (zakl?.prijmy ?? b.prijmy) - b.prijmy, saldo: b.saldo, stav: b.stavUctu == null ? null : b.stavUctu - chybi });
  }
  return { krize: k, rok, roky };
}
