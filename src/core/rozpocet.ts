// Rozpočtový výhled mimo sdílené daně a DNV: ostatní daňové, nedaňové a kapitálové příjmy,
// transfery, běžné a kapitálové výdaje, financování a bilance.
//
// Výchozí bod = očekávaná skutečnost letoška po položkách: skutečnost leden–M (Monitor) + kolik na
// položku obvykle přijde od M do konce roku (medián „celý rok − leden–M“ předchozích let). Bez dat
// za letošek je výchozím bodem poslední celý rok.
import type { MfMakro, MonitorHodnota, MonitorObec, MonitorObdobi, PolozkaSeznamu, Vstupy } from './types';
import { input, median, range, sum } from './util';
import { SDILENE } from './rud';

/**
 * Dobíhající položky (zrušené daně a poplatky, daň z hazardních her za období do roku 2023): do výhledu se
 * nepromítají a letos se počítá jen s tím, co už přišlo (jinak by „obvyklý zbytek roku“ z dřívějších let
 * přidal příjem, který už nepřijde).
 */
export const DOBIHAJICI = new Set(['1337', '1349', '1381', '1382', '1383', '1385', '1409', '1521', '1522', '1523', '1706']);

/** Splátky jistin dlouhodobých úvěrů a dluhopisů (−) a jejich čerpání (+). */
export const SPLATKY_DLOUHODOBE = ['8122', '8124', '8222', '8224'];
export const SPLATKY_VSE = ['8112', '8114', '8122', '8124', '8212', '8214', '8222', '8224'];
export const CERPANI = ['8111', '8113', '8121', '8123', '8211', '8213', '8221', '8223'];
/** Dlouhodobé úvěry a dluhopisy – čerpání. */
const DLOUHODOBE_CERPANI = ['8121', '8123', '8221', '8223'];
/** Krátkodobé úvěry a dluhopisy – čerpání (+) i splátky (−), saldo = dosud nesplacené. */
const KRATKODOBE = ['8111', '8112', '8113', '8114', '8211', '8212', '8213', '8214'];

export interface Polozka {
  kod: string;
  trida: string; // "1o" | "2" | "3" | "4" | "5" | "6"
  historie: Record<number, number>; // celé roky
  letosSkutecnost: number | null; // leden–(poslední měsíc) letošního roku
  letosSchvaleno: number | null; // schválený rozpočet letošního roku
  /** Leden–M předchozích celých let (stejný měsíc jako letošní data). */
  obdobneLoni: Record<number, number>;
  zbytekRoku: number | null; // medián (celý rok − leden–M) předchozích let
  ocekavano: number | null; // očekávaná skutečnost letoška = letos leden–M + zbytek roku
  medianPredchozich: number; // medián celých let (porovnání s výchozím bodem)
  jednorazovaAuto: boolean; // výchozí bod výrazně vybočuje z mediánu
  jednorazova: boolean; // platí po ruční volbě obce
  vyrazena: boolean; // obec ji z automatických jednorázových vyřadila
  oznacena: boolean; // obec ji sama označila jako jednorázovou
  zaklad: number; // hodnota pro výhled (od roku po výchozím bodu)
}

export interface RadekRoky { [rok: number]: number }

export interface RozpocetVysledek {
  posledniRok: number;
  letos: { rok: number; mesic: number } | null;
  roky: number[]; // roky výhledu (od letoška)
  /** Rok výchozího bodu: letošek (očekávaná skutečnost), nebo poslední celý rok, když letošní data nejsou. */
  rokZakladu: number;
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
    /** Rok poslední dostupné rozvahy (null = žádná). */
    rozvahaRok: number | null;
    /** Minimální roční splátka v % dluhu (0 u obce bez úvěrů v historii). */
    podilSplatky: number;
    medianSplatek: number;
    splatky: RadekRoky;
    splatkyPravidlo: RadekRoky;
    letosSplaceno: number | null;
    /** Úvěry a dluhopisy načerpané letos leden–M (výchozí čerpání letoška). */
    letosNacerpano: number | null;
    noveUvery: RadekRoky;
    dluhKonec: RadekRoky;
    /** Úvěry po horizontu: zbývá, rok splacení a roční splátka (stejná každý rok). */
    poHorizontu: { zbyva: number; splacenoVRoce: number | null; splatkyCelkem: number; splatka: number };
    /** Jiné dlouhodobé závazky z rozvahy (ne úvěry) – ve výhledu se nesplácejí. */
    ostatniZavazky: number;
    stavUctuPocatek: number | null;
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
  /** Jen pro zpětné testy: „aditivni“ = zbytek roku bez přepočtu růstem třídy. */
  zbytek?: 'aditivni' | 'skalovany';
  /** Jen pro zpětné testy: pravidlo jednorázovosti (poměr k mediánu, absolutní práh, násobek MAD, vypnuto). */
  jednorazove?: { pomer?: number; prah?: boolean; prahPodil?: number; mad?: number; vypnuto?: boolean; tridy?: string[] };
  /**
   * Index příjmové položky podle roku (1 v roce výchozího bodu): položka roste s ním místo konstanty –
   * u městské části převody od města (4137) se sdílenými daněmi města.
   */
  indexPolozek?: Record<string, (rok: number) => number>;
  /** Přepis položky po letech (např. převody od města 4137 zadané městskou částí); null = podle modelu. */
  prepisPolozek?: Record<string, (rok: number, polozka?: Polozka) => number | null | undefined>;
}): RozpocetVysledek {
  const { monitor, makro, vstupy: v } = args;
  const keys = Object.keys(monitor.obdobi).sort();
  const celeRoky = keys.filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)));
  if (!celeRoky.length) throw new Error('Monitor nemá žádný celý rok – výhled nelze spočítat.');
  const posledniRok = Math.max(...celeRoky);
  // Metodika pracuje s posledními 4 celými roky (medián, zbytek roku); starší data slouží jen výhledu k dřívějšímu datu.
  const full = celeRoky.filter((y) => y > posledniRok - 4);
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

  // Stejný měsíc předchozích celých let (z nich „zbytek roku“).
  const mm = letos ? String(letos.mesic).padStart(2, '0') : '';
  const obdobneRoky = letos ? full.filter((y) => monitor.obdobi[`${y}-${mm}`]) : [];
  const rokZakladu = letos ? letos.rok : posledniRok;

  const polozky: Polozka[] = [];
  const codes = new Set<string>();
  for (const y of full) for (const part of ['p', 'v'] as const) for (const k of Object.keys(O(y)[part])) codes.add(k);
  if (cur) for (const part of ['p', 'v'] as const) for (const k of Object.keys(cur[part])) codes.add(k);
  // 1. průchod: údaje položek; 2. průchod: zbytek roku s růstem třídy (součty leden–M za třídu).
  const radky = [...codes].sort().flatMap((kod) => {
    const trida = tridaPolozky(kod);
    if (!trida) return [];
    const part: 'p' | 'v' = trida === '5' || trida === '6' ? 'v' : 'p';
    const historie: Record<number, number> = {};
    for (const y of full) historie[y] = val(O(y), part, kod);
    const obdobneLoni: Record<number, number> = {};
    for (const y of obdobneRoky) obdobneLoni[y] = val(monitor.obdobi[`${y}-${mm}`], part, kod);
    return [{ kod, trida, part, historie, obdobneLoni, letosSkutecnost: cur ? val(cur, part, kod) : null, letosSchvaleno: cur ? val(cur, part, kod, 1) : null }];
  });
  const ytdTridy = (t: string, y: number | null) =>
    sum(radky.filter((q) => q.trida === t).map((q) => (y == null ? q.letosSkutecnost ?? 0 : q.obdobneLoni[y] ?? 0)));
  /** Růst třídy od roku y do letoška = leden–M letos / leden–M v roce y (omezeno na 0,5–2; bez dat 1). */
  const rust = (t: string, y: number) => {
    if (args.zbytek === 'aditivni') return 1;
    const a = ytdTridy(t, null);
    const b = ytdTridy(t, y);
    return a > 0 && b > 0 ? Math.min(2, Math.max(0.5, a / b)) : 1;
  };
  for (const { kod, trida, part, historie, obdobneLoni, letosSkutecnost, letosSchvaleno } of radky) {
    // Zbytek roku = medián „(celý rok − leden–M) × růst třídy od toho roku“ přes předchozí roky:
    // medián nepřenese mimořádnost jednoho roku, růst přepočte starší roky na dnešní úroveň
    // (bez něj by zbytek roku u rostoucích výdajů systematicky chyběl – ověřeno zpětným testem 2017–2025).
    // Bez měsíčních dat předchozích let poměrem podle uplynulých měsíců.
    const dobiha = DOBIHAJICI.has(kod);
    const zbytekRoku = letos
      ? dobiha ? 0 : obdobneRoky.length
        ? median(obdobneRoky.map((y) => (historie[y] - obdobneLoni[y]) * rust(trida, y)))
        : ((letosSkutecnost ?? 0) * (12 - letos.mesic)) / letos.mesic
      : null;
    const ocekavano = letos ? (letosSkutecnost ?? 0) + zbytekRoku! : null;
    const vychozi = ocekavano ?? historie[posledniRok];
    // Jednorázový výkyv: výchozí bod > 1,5 × medián celých let (bez posledního, když výchozím bodem je on sám).
    const med = median(full.filter((y) => letos || y < posledniRok).map((y) => historie[y]));
    const p = part === 'p' ? prah.prijmy : prah.vydaje;
    // Nová trvalá úroveň (např. nově zřízená školka): zvýšení bylo už v loňském celém roce aspoň v poloviční
    // výši. U přijatých transferů (třída 4) se neuplatní – opakovaná dotace bývá víceletý projekt.
    const trvala = !!letos && trida !== '4' && historie[posledniRok] >= 0.5 * vychozi;
    // Výchozí pravidlo (zpětný test 2017–2025): skok nad 1,5× medián celých let, bez prahu v Kč, jen u kapitálových
    // příjmů a přijatých transferů (prodeje majetku, dotace). U ostatních tříd automatika výhled zhoršovala –
    // vyřazovala i běžné kolísání; obec tam může položku označit ručně.
    const J = args.jednorazove ?? { pomer: 1.5, tridy: ['3', '4'] };
    const hodnoty = full.filter((y) => letos || y < posledniRok).map((y) => historie[y]);
    const mad = median(hodnoty.map((x) => Math.abs(x - med)));
    const skok = J.mad != null ? vychozi - med > J.mad * mad && vychozi > med : vychozi > (J.pomer ?? 1.5) * med;
    const pp = J.prahPodil != null ? J.prahPodil * (part === 'p' ? (H['1'] ?? 0) + (H['2'] ?? 0) + (H['3'] ?? 0) + (H['4'] ?? 0) : (H['5'] ?? 0) + (H['6'] ?? 0)) : p;
    // Bez předchozích celých let (např. ručně zadaný jediný rok) není s čím srovnat.
    const jednorazovaAuto = hodnoty.length > 0 && !J.vypnuto && trida !== '6' && (!J.tridy || J.tridy.includes(trida)) && skok && (!(J.prah || J.prahPodil != null) || vychozi - med > pp) && !trvala;
    const vyrazena = jednorazovaAuto && v.jednorazoveVypnute.includes(kod);
    const oznacena = !jednorazovaAuto && hodnoty.length > 0 && (v.jednorazovePridane ?? []).includes(kod);
    const jednorazova = (jednorazovaAuto && !vyrazena) || oznacena;
    const zaklad = dobiha ? 0 : jednorazova && v.bezJednorazovych ? med : vychozi;
    polozky.push({
      kod, trida, historie, letosSkutecnost, letosSchvaleno, obdobneLoni, zbytekRoku, ocekavano,
      medianPredchozich: med, jednorazovaAuto, jednorazova, vyrazena, oznacena, zaklad,
    });
  }
  /** Součet za třídu: v roce výchozího bodu očekávaná skutečnost, dál základ výhledu. */
  const ix = (kod: string, y: number) => (y > rokZakladu ? args.indexPolozek?.[kod]?.(y) ?? 1 : 1);
  const prepis = (kod: string, y: number, p?: Polozka) => args.prepisPolozek?.[kod]?.(y, p) ?? null;
  const soucet = (filtr: (p: Polozka) => boolean, y: number) =>
    sum(polozky.filter(filtr).map((p) => prepis(p.kod, y, p) ?? (letos && y === letos.rok ? p.ocekavano! : p.zaklad * ix(p.kod, y))));
  // Přepsané položky, které v historii nejsou (např. převody od města zadané nově).
  const prepisNove = (t: string, y: number) =>
    sum(Object.keys(args.prepisPolozek ?? {}).filter((k) => tridaPolozky(k) === t && !polozky.some((p) => p.kod === k)).map((k) => prepis(k, y) ?? 0));

  // Růst cen a mezd od roku výchozího bodu (predikce MF; za jejím horizontem 2 % + reálný růst mezd).
  const lastMakro = Math.max(...Object.keys(makro.mzdy).map(Number));
  const realMzdy = (1 + makro.mzdy[lastMakro]) / (1 + makro.cpi[lastMakro]) - 1;
  const gCeny = (y: number) => makro.cpi[y] ?? makro.cpiZaHorizontem;
  const gMzdy = (y: number) => makro.mzdy[y] ?? (1 + makro.cpiZaHorizontem) * (1 + realMzdy) - 1;
  const indexMzdy: RadekRoky = {};
  const indexCeny: RadekRoky = {};
  {
    let im = 1;
    let ic = 1;
    for (const y of roky) {
      if (y > rokZakladu) {
        im *= 1 + gMzdy(y);
        ic *= 1 + gCeny(y);
      }
      indexMzdy[y] = im;
      indexCeny[y] = ic;
    }
  }

  // Příjmy: ostatní daňové (poplatky, hazard) a nedaňové rostou s cenami; kapitálové a přijaté transfery
  // (prodeje majetku, dotace) zůstávají na základu. Přepis uživatele po letech má přednost.
  const sCenami = new Set(['1o', '2']);
  const prijmy = { '1o': {}, '2': {}, '3': {}, '4': {} } as RozpocetVysledek['prijmy'];
  for (const t of ['1o', '2', '3', '4'] as const) {
    for (const y of roky) {
      // Zadané dotace se přičtou k přijatým transferům (pokud třídu 4 uživatel nepřepsal).
      const dotace = t === '4' ? soucetRoku(v.dotace, y) : 0;
      const k = sCenami.has(t) ? indexCeny[y] : 1;
      prijmy[t][y] = input(v.prijmyPrepis[t], y) ?? soucet((p) => p.trida === t, y) * k + prepisNove(t, y) + dotace;
    }
  }

  // Běžné výdaje: platy (seskupení 50) × růst mezd, ostatní × CPI.
  const platy = (p: Polozka) => p.trida === '5' && p.kod.startsWith('50');
  const ostatni = (p: Polozka) => p.trida === '5' && !p.kod.startsWith('50');
  // Korekce: běžné výdaje rostou ve skutečnosti typicky rychleji než inflace a mzdy (nové služby, úkoly).
  const korekce = v.korekceVydaju ?? 0;
  const indexKorekce: RadekRoky = Object.fromEntries(roky.map((y) => [y, (1 + korekce) ** Math.max(0, y - rokZakladu)]));
  const beznePlaty: RadekRoky = {};
  const bezneOstatni: RadekRoky = {};
  const bezne: RadekRoky = {};
  for (const y of roky) {
    beznePlaty[y] = soucet(platy, y) * indexMzdy[y] * indexKorekce[y];
    bezneOstatni[y] = soucet(ostatni, y) * indexCeny[y] * indexKorekce[y];
    bezne[y] = input(v.beznePrepis, y) ?? beznePlaty[y] + bezneOstatni[y] + (input(v.bezneZmeny, y) ?? 0);
  }
  const first = Math.min(...full);
  const rustHistoricky =
    full.length > 1 && historieTrid[first]['5'] > 0
      ? (historieTrid[posledniRok]['5'] / historieTrid[first]['5']) ** (1 / (posledniRok - first)) - 1
      : null;

  const kapitalove: RadekRoky = {};
  // Letos očekávaná skutečnost třídy 6 + zadané akce; dál jen zadané investiční akce.
  for (const y of roky) kapitalove[y] = input(v.kapitalove, y) ?? (letos && y === letos.rok ? soucet((p) => p.trida === '6', y) : 0) + soucetRoku(v.akce, y);

  // Financování: pravidelná splátka = max(medián splátek dlouhodobých úvěrů za poslední 3 roky, 5 % úvěrů).
  const posledni3 = full.filter((y) => y > posledniRok - 3);
  const splatkyRok = (y: number) => -sum(SPLATKY_DLOUHODOBE.map((c) => val(O(y), 'f', c)));
  const medianSplatek = median(posledni3.map(splatkyRok));
  // Rozvaha k 31. 12. posledního roku; chybí-li (obec ji nedodala), dopočte se z poslední dostupné
  // rozvahy a financování dalších let (dluh + čerpání − splátky, stav účtů − změna stavu 8115).
  const rokRozvahy = [...celeRoky].sort((a, b) => b - a).find((y) => O(y)?.u?.dluh != null || O(y)?.u?.stav_bu != null) ?? null;
  const uk: Record<string, number> = { ...(O(rokRozvahy ?? posledniRok)?.u ?? {}) };
  if (rokRozvahy != null && rokRozvahy < posledniRok) {
    for (let t = rokRozvahy + 1; t <= posledniRok; t++) {
      const f = (c: string) => val(O(t), 'f', c);
      if (uk.dluh != null) uk.dluh = Math.max(0, uk.dluh + sum(CERPANI.map(f)) + sum(SPLATKY_VSE.map(f)));
      if (uk.stav_bu != null) uk.stav_bu = uk.stav_bu - f('8115');
    }
  }
  const dluhPocatek = uk.dluh ?? 0;
  // Ukazatel „dluh“ z rozvahy zahrnuje i jiné dlouhodobé závazky (např. přijaté zálohy na transfery), které se
  // nesplácejí. Za úvěry se bere, jen když obec v datech úvěry čerpala nebo splácela (nebo jde o úvěry zadané
  // městskou částí); jinak zůstává jako stálý závazek a splácejí se jen nové úvěry výhledu.
  const maUvery = [...full.map(O), cur].some((o) => o && [...CERPANI, ...SPLATKY_VSE].some((c) => val(o, 'f', c) !== 0))
    || O(rokRozvahy ?? posledniRok)?.u?._dluhUvery === 1;
  const ostatniZavazky = maUvery ? 0 : dluhPocatek;
  const podilSplatky = 0.05;
  const letosSplaceno = cur ? -sum(SPLATKY_DLOUHODOBE.map((c) => val(cur, 'f', c))) : null;
  // Letos už načerpané úvěry a dluhopisy (leden–M) – bez nich by výdaje letoška kryté úvěrem vypadaly jako schodek.
  // Krátkodobé (překlenovací) jen v rozsahu, v jakém ještě nejsou splacené.
  const letosNacerpano = cur
    ? Math.max(0, sum(DLOUHODOBE_CERPANI.map((c) => val(cur, 'f', c))) + Math.max(0, sum(KRATKODOBE.map((c) => val(cur, 'f', c)))))
    : null;
  const splatky: RadekRoky = {};
  const splatkyPravidlo: RadekRoky = {};
  const noveUvery: RadekRoky = {};
  const dluhKonec: RadekRoky = {};
  const stavUctuPocatek = uk.stav_bu ?? null;
  let dluh = dluhPocatek;
  /** Úvěrová část dluhu (bez jiných dlouhodobých závazků). */
  const uvery = (d: number) => Math.max(0, d - ostatniZavazky);
  const pravidlo = (d: number) => Math.min(uvery(d), Math.max(medianSplatek, podilSplatky * uvery(d)));
  for (const y of roky) {
    noveUvery[y] = input(v.noveUvery, y) ?? (letos && y === letos.rok ? letosNacerpano ?? 0 : 0);
    let s = pravidlo(dluh);
    if (letos && y === letos.rok && letosSplaceno != null) s = Math.max(s, letosSplaceno);
    splatkyPravidlo[y] = Math.min(s, uvery(dluh) + noveUvery[y]);
    splatky[y] = input(v.splatkyPrepis, y) ?? splatkyPravidlo[y];
    dluh = Math.max(0, dluh + noveUvery[y] - splatky[y]);
    dluhKonec[y] = dluh;
  }
  // § 3 odst. 2 zákona 250/2000: dopady dlouhodobých závazků po celou dobu trvání. Po horizontu stejná splátka
  // každý rok – vyšší z mediánu splátek a 5 % úvěrů na konci výhledu (nejdéle 20 let).
  let zbyva = uvery(dluh);
  let splatkyCelkem = 0;
  const splatkaPoHorizontu = Math.max(medianSplatek, podilSplatky * zbyva);
  let splacenoVRoce: number | null = zbyva <= 0.5 ? v.horizont : null;
  for (let y = v.horizont + 1; zbyva > 0.5 && y < v.horizont + 100; y++) {
    const s = Math.min(zbyva, splatkaPoHorizontu);
    zbyva -= s;
    splatkyCelkem += s;
    if (zbyva <= 0.5) splacenoVRoce = y;
  }
  return {
    posledniRok,
    letos,
    roky,
    rokZakladu,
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
      dluhZdroj: rokRozvahy != null && rokRozvahy < posledniRok
        ? `Monitor – rozvaha k 31. 12. ${rokRozvahy} a financování do roku ${posledniRok} (rozvaha za ${posledniRok} chybí)`
        : `Monitor – rozvaha k 31. 12. ${posledniRok} (ukazatel „dluh“)`,
      rozvahaRok: rokRozvahy,
      podilSplatky,
      medianSplatek,
      splatky,
      splatkyPravidlo,
      letosSplaceno,
      letosNacerpano,
      noveUvery,
      dluhKonec,
      poHorizontu: { zbyva: uvery(dluh), splacenoVRoce, splatkyCelkem, splatka: splatkaPoHorizontu },
      ostatniZavazky,
      stavUctuPocatek,
    },
  };
}

/** Součet položek seznamu (akce, dotace) v roce. */
export function soucetRoku(seznam: PolozkaSeznamu[] | undefined, y: number): number {
  return sum((seznam ?? []).filter((a) => a.rok === y).map((a) => a.castka || 0));
}
