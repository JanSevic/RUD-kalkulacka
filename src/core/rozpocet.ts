// Rozpočtový výhled mimo sdílené daně a DNV: ostatní daňové, nedaňové a kapitálové příjmy,
// transfery, běžné a kapitálové výdaje, financování a bilance. Výchozí bod = skutečnost
// posledního celého roku z Monitoru.
import type { MfMakro, MonitorHodnota, MonitorObec, MonitorObdobi, Vstupy } from './types';
import { input, median, range, sum } from './util';
import { SDILENE } from './rud';

/** Splátky jistin dlouhodobých úvěrů a dluhopisů (−) a jejich čerpání (+). */
export const SPLATKY_DLOUHODOBE = ['8122', '8124', '8222', '8224'];
export const SPLATKY_VSE = ['8112', '8114', '8122', '8124', '8212', '8214', '8222', '8224'];
export const CERPANI = ['8111', '8113', '8121', '8123', '8211', '8213', '8221', '8223'];

export interface Polozka {
  kod: string;
  trida: string; // "1o" | "2" | "3" | "4" | "5" | "6"
  historie: Record<number, number>; // celé roky
  letosSkutecnost: number | null; // leden–(poslední měsíc) letošního roku
  letosSchvaleno: number | null; // schválený rozpočet letošního roku
  medianPredchozich: number;
  jednorazova: boolean; // výrazně vybočuje a letošek ji nepotvrzuje
  vyrazena: boolean; // uživatel ji z jednorázových vyřadil
  zaklad: number; // hodnota pro výhled
}

export interface RadekRoky { [rok: number]: number }

export interface RozpocetVysledek {
  posledniRok: number;
  letos: { rok: number; mesic: number } | null;
  roky: number[]; // roky výhledu (od letoška)
  polozky: Polozka[];
  prah: { prijmy: number; vydaje: number };
  prijmy: { '1o': RadekRoky; '2': RadekRoky; '3': RadekRoky; '4': RadekRoky };
  bezne: RadekRoky;
  beznePlaty: RadekRoky;
  bezneOstatni: RadekRoky;
  indexMzdy: RadekRoky;
  indexCeny: RadekRoky;
  rustHistoricky: number | null; // průměrný roční růst běžných výdajů (CAGR)
  kapitalove: RadekRoky;
  historieTrid: Record<number, Record<string, number>>; // rok → třída → Kč
  financovani: {
    dluhPocatek: number;
    dluhZdroj: string;
    medianSplatek: number;
    splatky: RadekRoky;
    splatkyPravidlo: RadekRoky;
    letosSplaceno: number | null;
    noveUvery: RadekRoky;
    zapojeni: RadekRoky;
    dluhKonec: RadekRoky;
    poHorizontu: { zbyva: number; splacenoVRoce: number | null; splatkyCelkem: number };
    stavUctuPocatek: number | null;
    stavUctu: RadekRoky;
    varovani: string[];
  };
}

const val = (o: MonitorObdobi | undefined, part: 'p' | 'v' | 'f', kod: string, i = 0) => o?.[part][kod]?.[i] ?? 0;

export function tridaPolozky(kod: string): string | null {
  const c = kod[0];
  if (c === '1') return (SDILENE as readonly string[]).includes(kod) || kod === '1511' ? null : '1o';
  if ('23456'.includes(c)) return c;
  return null;
}

export function vypocetRozpoctu(args: {
  monitor: MonitorObec;
  makro: MfMakro;
  vstupy: Vstupy;
}): RozpocetVysledek {
  const { monitor, makro, vstupy: v } = args;
  const keys = Object.keys(monitor.obdobi).sort();
  const full = keys.filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)));
  const posledniRok = Math.max(...full);
  const curKey = keys.filter((k) => !k.endsWith('-12') && Number(k.slice(0, 4)) > posledniRok).pop();
  const letos = curKey ? { rok: Number(curKey.slice(0, 4)), mesic: Number(curKey.slice(5)) } : null;
  const prvniRokVyhledu = posledniRok + 1;
  const roky = range(prvniRokVyhledu, v.horizont);
  const O = (y: number) => monitor.obdobi[`${y}-12`];
  const cur = curKey ? monitor.obdobi[curKey] : undefined;

  // Historie po třídách (celé roky).
  const historieTrid: Record<number, Record<string, number>> = {};
  for (const y of full) {
    const o = O(y);
    const t: Record<string, number> = {};
    for (const [part, codes] of [['p', o.p], ['v', o.v], ['f', o.f]] as [string, Record<string, MonitorHodnota>][]) {
      for (const [k, x] of Object.entries(codes)) {
        const key = part === 'f' ? '8' : k[0];
        t[key] = (t[key] ?? 0) + x[0];
      }
    }
    t.sdilene = sum(SDILENE.map((c) => val(o, 'p', c)));
    t['1511'] = val(o, 'p', '1511');
    t['1o'] = (t['1'] ?? 0) - t.sdilene - t['1511'];
    historieTrid[y] = t;
  }

  // Práh pro jednorázový výkyv: rozdíl proti mediánu > max(100 000 Kč, 1 % příjmů/výdajů posledního roku).
  const H = historieTrid[posledniRok];
  const prah = {
    prijmy: Math.max(100000, 0.01 * ((H['1'] ?? 0) + (H['2'] ?? 0) + (H['3'] ?? 0) + (H['4'] ?? 0))),
    vydaje: Math.max(100000, 0.01 * ((H['5'] ?? 0) + (H['6'] ?? 0))),
  };

  const polozky: Polozka[] = [];
  const codes = new Set<string>();
  for (const y of full) for (const part of ['p', 'v'] as const) for (const k of Object.keys(O(y)[part])) codes.add(k);
  for (const kod of [...codes].sort()) {
    const trida = tridaPolozky(kod);
    if (!trida) continue;
    const part = trida === '5' || trida === '6' ? 'v' : 'p';
    const historie: Record<number, number> = {};
    for (const y of full) historie[y] = val(O(y), part, kod);
    const last = historie[posledniRok];
    const prev = full.filter((y) => y < posledniRok).map((y) => historie[y]);
    const med = median(prev);
    const letosSkutecnost = cur ? val(cur, part, kod) : null;
    const letosSchvaleno = cur ? val(cur, part, kod, 1) : null;
    const p = part === 'p' ? prah.prijmy : prah.vydaje;
    // Letošek výkyv potvrzuje, pokud schválený rozpočet nebo dosavadní čerpání přepočtené na rok dosahuje aspoň poloviny.
    const potvrzeno =
      (letosSchvaleno ?? 0) >= 0.5 * last || (letos && letosSkutecnost != null ? (letosSkutecnost * 12) / letos.mesic >= 0.5 * last : false);
    const jednorazova = trida !== '6' && last > 1.5 * med && last - med > p && !potvrzeno;
    const vyrazena = v.jednorazoveVypnute.includes(kod);
    const zaklad = jednorazova && v.bezJednorazovych && !vyrazena ? med : last;
    polozky.push({ kod, trida, historie, letosSkutecnost, letosSchvaleno, medianPredchozich: med, jednorazova, vyrazena, zaklad });
  }

  // Příjmy: konstantní na základu, přepis uživatele po letech.
  const prijmy = { '1o': {}, '2': {}, '3': {}, '4': {} } as RozpocetVysledek['prijmy'];
  for (const t of ['1o', '2', '3', '4'] as const) {
    const z = sum(polozky.filter((p) => p.trida === t).map((p) => p.zaklad));
    for (const y of roky) prijmy[t][y] = input(v.prijmyPrepis[t], y) ?? z;
  }

  // Běžné výdaje: platy (seskupení 50) × růst mezd, ostatní × CPI (predikce MF; za horizontem 2 % + reálný růst mezd).
  const lastMakro = Math.max(...Object.keys(makro.mzdy).map(Number));
  const realMzdy = (1 + makro.mzdy[lastMakro]) / (1 + makro.cpi[lastMakro]) - 1;
  const gCeny = (y: number) => makro.cpi[y] ?? makro.cpiZaHorizontem;
  const gMzdy = (y: number) => makro.mzdy[y] ?? (1 + makro.cpiZaHorizontem) * (1 + realMzdy) - 1;
  const zakladPlaty = sum(polozky.filter((p) => p.trida === '5' && p.kod.startsWith('50')).map((p) => p.zaklad));
  const zakladOstatni = sum(polozky.filter((p) => p.trida === '5' && !p.kod.startsWith('50')).map((p) => p.zaklad));
  const indexMzdy: RadekRoky = {};
  const indexCeny: RadekRoky = {};
  const beznePlaty: RadekRoky = {};
  const bezneOstatni: RadekRoky = {};
  const bezne: RadekRoky = {};
  let im = 1;
  let ic = 1;
  for (const y of roky) {
    im *= 1 + gMzdy(y);
    ic *= 1 + gCeny(y);
    indexMzdy[y] = im;
    indexCeny[y] = ic;
    beznePlaty[y] = zakladPlaty * im;
    bezneOstatni[y] = zakladOstatni * ic;
    bezne[y] = input(v.beznePrepis, y) ?? beznePlaty[y] + bezneOstatni[y] + (input(v.bezneZmeny, y) ?? 0);
  }
  const first = Math.min(...full);
  const rustHistoricky =
    full.length > 1 && historieTrid[first]['5'] > 0
      ? (historieTrid[posledniRok]['5'] / historieTrid[first]['5']) ** (1 / (posledniRok - first)) - 1
      : null;

  const kapitalove: RadekRoky = {};
  for (const y of roky) kapitalove[y] = input(v.kapitalove, y) ?? 0;

  // Financování: pravidelná splátka = max(medián splátek dlouhodobých úvěrů za poslední 3 roky, 5 % dluhu).
  const varovani: string[] = [];
  const posledni3 = full.filter((y) => y > posledniRok - 3);
  const splatkyRok = (y: number) => -sum(SPLATKY_DLOUHODOBE.map((c) => val(O(y), 'f', c)));
  const medianSplatek = median(posledni3.map(splatkyRok));
  const uk = O(posledniRok)?.u ?? {};
  const dluhPocatek = uk.dluh ?? 0;
  const dluhPred = O(posledniRok - 1)?.u?.dluh;
  const cerpaniPosledni = sum(CERPANI.map((c) => val(O(posledniRok), 'f', c)));
  if (dluhPred != null && dluhPocatek - dluhPred > 1000 && dluhPocatek - dluhPred > cerpaniPosledni - splatkyRok(posledniRok) + 1000) {
    varovani.push(
      `Dluh v rozvaze vzrostl v roce ${posledniRok} z ${fmt(dluhPred)} na ${fmt(dluhPocatek)} Kč, ale rozpočet čerpání úvěru (${CERPANI.slice(2, 4).join(', ')}) ` +
        `vykazuje jen ${fmt(cerpaniPosledni)} Kč. Úvěr byl nejspíš načerpán mimo rozpočet (např. předfinancování dotace). Ověřte splátkový kalendář.`,
    );
  }
  const letosSplaceno = cur ? -sum(SPLATKY_DLOUHODOBE.map((c) => val(cur, 'f', c))) : null;
  const splatky: RadekRoky = {};
  const splatkyPravidlo: RadekRoky = {};
  const noveUvery: RadekRoky = {};
  const zapojeni: RadekRoky = {};
  const dluhKonec: RadekRoky = {};
  const stavUctu: RadekRoky = {};
  const stavUctuPocatek = uk.stav_bu_celkem ?? null;
  let dluh = dluhPocatek;
  let bu = stavUctuPocatek ?? 0;
  const pravidlo = (d: number) => Math.min(d, Math.max(medianSplatek, 0.05 * d));
  for (const y of roky) {
    noveUvery[y] = input(v.noveUvery, y) ?? 0;
    let s = pravidlo(dluh);
    if (letos && y === letos.rok && letosSplaceno != null) s = Math.max(s, letosSplaceno);
    splatkyPravidlo[y] = Math.min(s, dluh + noveUvery[y]);
    splatky[y] = input(v.splatkyPrepis, y) ?? splatkyPravidlo[y];
    dluh = Math.max(0, dluh + noveUvery[y] - splatky[y]);
    dluhKonec[y] = dluh;
    zapojeni[y] = input(v.zapojeniZustatku, y) ?? 0;
    bu -= zapojeni[y];
    stavUctu[y] = bu;
    if (stavUctuPocatek != null && bu < 0) varovani.push(`V roce ${y} by zapojení zůstatků překročilo stav účtů (${fmt(bu)} Kč).`);
  }
  // § 3 odst. 2 zákona 250/2000: dopady dlouhodobých závazků po celou dobu trvání.
  let zbyva = dluh;
  let splatkyCelkem = 0;
  let splacenoVRoce: number | null = zbyva <= 0.5 ? v.horizont : null;
  for (let y = v.horizont + 1; zbyva > 0.5 && y < v.horizont + 100; y++) {
    const s = pravidlo(zbyva);
    zbyva -= s;
    splatkyCelkem += s;
    if (zbyva <= 0.5) splacenoVRoce = y;
  }
  return {
    posledniRok,
    letos,
    roky,
    polozky,
    prah,
    prijmy,
    bezne,
    beznePlaty,
    bezneOstatni,
    indexMzdy,
    indexCeny,
    rustHistoricky,
    kapitalove,
    historieTrid,
    financovani: {
      dluhPocatek,
      dluhZdroj: `Monitor – rozvaha k 31. 12. ${posledniRok} (ukazatel „dluh“)`,
      medianSplatek,
      splatky,
      splatkyPravidlo,
      letosSplaceno,
      noveUvery,
      zapojeni,
      dluhKonec,
      poHorizontu: { zbyva: dluh, splacenoVRoce, splatkyCelkem },
      stavUctuPocatek,
      stavUctu,
      varovani,
    },
  };
}

function fmt(x: number): string {
  return Math.round(x).toLocaleString('cs-CZ');
}
