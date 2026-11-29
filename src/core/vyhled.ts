// Celý výhled obce: sdílené daně + DNV + rozpočet + bilance + kontroly. Jediný vstupní bod jádra
// pro UI i export do Excelu.
import { vypocetDnv, type DnvVysledek } from './dnv';
import { vypocetRozpoctu, type RozpocetVysledek } from './rozpocet';
import { sdileneSkutecnost, vypocetRud, type RudVysledek } from './rud';
import type { ObecData, SpolecnaData, Vstupy } from './types';
import { input, range } from './util';

export interface BilanceRok {
  rok: number;
  sdilene: number;
  dnv: number;
  ostatniDanove: number;
  trida1: number;
  trida2: number;
  trida3: number;
  trida4: number;
  prijmy: number;
  bezne: number;
  kapitalove: number;
  vydaje: number;
  saldo: number;
  noveUvery: number;
  splatky: number;
  zapojeni: number;
  financovani: number;
  /** Příjmy − výdaje + financování. ≠ 0 → zbývá dorovnat (záporné = chybí, kladné = nezařazený přebytek). */
  zbyvaDorovnat: number;
}

export interface Upozorneni { uroven: 'info' | 'varovani'; text: string }

export interface Vysledek {
  rud: RudVysledek;
  dnv: DnvVysledek | null;
  rozpocet: RozpocetVysledek;
  bilance: BilanceRok[];
  prubezna: { rok: number; mesic: number; skutecnost: number; ocekavano: number; pomer: number } | null;
  srovnaniSchvaleny: { trida: string; schvaleno: number; vyhled: number; rozdil: number; velky: boolean }[];
  upozorneni: Upozorneni[];
}

export function vypocet(sp: SpolecnaData, obec: ObecData, v: Vstupy): Vysledek {
  const rud = vypocetRud({ zakon: sp.zakon, predikce: sp.predikce, obec, vstupy: v });
  const B = rud.vychoziRok;
  const domy = (y: number) => rud.roky.find((r) => r.rok === y)?.domyKumul ?? 0;
  const dnv = obec.dnv
    ? vypocetDnv({ dnv: obec.dnv, monitor: obec.monitor, zakon: sp.zakon, makro: sp.makro, vstupy: v, od: B, domyKumul: domy })
    : null;
  const rozpocet = vypocetRozpoctu({ monitor: obec.monitor, makro: sp.makro, vstupy: v });
  const upozorneni: Upozorneni[] = [];

  if (rozpocet.roky[0] !== B) {
    upozorneni.push({ uroven: 'varovani', text: `Poslední celý rok v Monitoru (${rozpocet.posledniRok}) nenavazuje na výchozí vyhlášku (${B}).` });
  }

  const bilance: BilanceRok[] = [];
  for (const y of range(B, v.horizont)) {
    const r = rud.roky.find((x) => x.rok === y)!;
    const dnvY = dnv?.roky.find((x) => x.rok === y)?.celkem ?? rozpocet.historieTrid[rozpocet.posledniRok]['1511'] ?? 0;
    const p = rozpocet.prijmy;
    const ostatniDanove = p['1o'][y];
    const trida1 = r.celkem + dnvY + ostatniDanove;
    const prijmy = trida1 + p['2'][y] + p['3'][y] + p['4'][y];
    const bezne = rozpocet.bezne[y];
    const kapitalove = rozpocet.kapitalove[y];
    const vydaje = bezne + kapitalove;
    const f = rozpocet.financovani;
    const financovani = f.noveUvery[y] - f.splatky[y] + f.zapojeni[y];
    const saldo = prijmy - vydaje;
    bilance.push({
      rok: y, sdilene: r.celkem, dnv: dnvY, ostatniDanove, trida1, trida2: p['2'][y], trida3: p['3'][y], trida4: p['4'][y], prijmy,
      bezne, kapitalove, vydaje, saldo, noveUvery: f.noveUvery[y], splatky: f.splatky[y], zapojeni: f.zapojeni[y], financovani,
      zbyvaDorovnat: saldo + financovani,
    });
  }

  // Průběžná kontrola letošního roku: skutečnost leden–m proti modelu × loňský podíl stejného období.
  let prubezna: Vysledek['prubezna'] = null;
  const L = rozpocet.letos;
  if (L && L.rok === B) {
    const cur = obec.monitor.obdobi[`${L.rok}-${String(L.mesic).padStart(2, '0')}`];
    const loniCast = obec.monitor.obdobi[`${L.rok - 1}-${String(L.mesic).padStart(2, '0')}`];
    const loniCely = obec.monitor.obdobi[`${L.rok - 1}-12`];
    if (cur && loniCast && loniCely) {
      const skutecnost = sdileneSkutecnost(cur);
      const ocekavano = rud.roky[0].celkem * (sdileneSkutecnost(loniCast) / sdileneSkutecnost(loniCely));
      prubezna = { rok: L.rok, mesic: L.mesic, skutecnost, ocekavano, pomer: skutecnost / ocekavano };
    }
  }

  // Srovnání se schváleným rozpočtem prvního roku výhledu (rozpočtový rok = B + 1).
  const srovnaniSchvaleny: Vysledek['srovnaniSchvaleny'] = [];
  const by = bilance.find((b) => b.rok === B + 1);
  if (by) {
    const tridy: Record<string, number> = {
      '1': by.trida1, '2': by.trida2, '3': by.trida3, '4': by.trida4, '5': by.bezne, '6': by.kapitalove, '8': by.financovani,
    };
    for (const [t, vyhled] of Object.entries(tridy)) {
      const s = v.schvalenyRozpocet[t];
      if (s == null) continue;
      const rozdil = s - vyhled;
      const velky = Math.abs(rozdil) > Math.max(100000, 0.1 * Math.abs(vyhled));
      srovnaniSchvaleny.push({ trida: t, schvaleno: s, vyhled, rozdil, velky });
      if (velky) upozorneni.push({ uroven: 'varovani', text: `Třída ${t}: schválený rozpočet ${B + 1} se od výhledu liší o ${Math.round(rozdil).toLocaleString('cs-CZ')} Kč.` });
    }
  }

  for (const t of rozpocet.financovani.varovani) upozorneni.push({ uroven: 'varovani', text: t });
  if (Math.abs(rud.odchylkaModelu) > 0.001) {
    upozorneni.push({
      uroven: 'varovani',
      text: `Model procenta obce se od vyhlášky liší o ${(rud.odchylkaModelu * 100).toLocaleString('cs-CZ', { maximumFractionDigits: 2 })} %. Zkontrolujte počet dětí a žáků (z vašich údajů vychází přepočtený počet ${rud.zaciVychoziVypocet.toLocaleString('cs-CZ')}, vyhláška uvádí ${rud.zaciVychoziVyhlaska.toLocaleString('cs-CZ')}).`,
    });
  }
  const inf = dnv?.inflace;
  if (inf && v.dnvInflacniKoef) {
    for (const r of Object.values(inf)) {
      if (r.rok >= B && r.nejiste) {
        upozorneni.push({
          uroven: 'info',
          text: `Inflační koeficient daně z nemovitých věcí pro rok ${r.rok} (${r.koef.toLocaleString('cs-CZ', { minimumFractionDigits: 1 })}) je blízko hranice: index cen za květen ${r.rok - 1} vychází na ${(r.relativne * 100).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} % května 2023 (odhad z predikce MF).`,
        });
      }
    }
  }
  if (rozpocet.prijmy && input(v.kapitalove, B + 1) == null) {
    upozorneni.push({ uroven: 'info', text: 'Kapitálové výdaje (investice) se neodhadují – zadejte plánované akce po letech.' });
  }
  return { rud, dnv, rozpocet, bilance, prubezna, srovnaniSchvaleny, upozorneni };
}
