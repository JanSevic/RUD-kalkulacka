import type { MonitorHodnota, MonitorObdobi, ObecData, RucniZadani } from './types';

// Městské části a městské obvody: jak jim město dělí příjmy (statuty měst, stav 2026).
//
// Sdílené daně dostává vždy obec – statutární město (zákon č. 243/2000 Sb., § 4). Části mají jen
// příjmy, které jim přizná statut (zákon č. 128/2000 Sb., § 130 písm. e); hl. m. Praha: zákon
// č. 131/2000 Sb., § 17 odst. 1 písm. e); rozpočtová pravidla č. 250/2000 Sb., § 1 odst. 3).
// Převody od města (pol. 4137) se proto ve výhledu odvozují od sdílených daní města podle pravidla
// statutu; kde statut vzorec nemá (rozhoduje zastupitelstvo města v rozpočtu), je to jen předpoklad.

export interface PravidloMesta {
  /** Kód obce statutárního města. */
  mesto: string;
  nazev: string;
  /** Název města ve 2. pádě („města Brna“). */
  genitiv: string;
  /** Statut zřizuje městské obvody (jinak městské části). */
  obvody?: boolean;
  statut: string;
  prevody: {
    /** Převody roku t vycházejí ze sdílených daní města roku t − zpozdeni. */
    zpozdeni: number;
    /** Převod neklesne pod předchozí rok. */
    neklesa?: boolean;
    /** Statut výši neurčuje vzorcem – rozhoduje město v rozpočtu (růst se sdílenými daněmi je předpoklad). */
    rozhodnuti: boolean;
    popis: string;
  };
  dnv: {
    /** vlastni = výnos z vlastního území; cast = podíl (Ostrava); spolecny = společný základ s převody; zadna. */
    druh: 'vlastni' | 'cast' | 'spolecny' | 'zadna';
    popis: string;
  };
}

export const PRAVIDLA_MEST: PravidloMesta[] = [
  {
    mesto: '554782',
    nazev: 'Hlavní město Praha',
    genitiv: 'Prahy',
    statut: 'Statut hl. m. Prahy (obecně závazná vyhláška č. 55/2000 Sb. hl. m. Prahy), příloha č. 6 a 11',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: true,
      popis: 'Dotační vztah k městským částem schvaluje zastupitelstvo hl. m. Prahy každý rok v rozpočtu města, statut vzorec neurčuje. Růst se sdílenými daněmi Prahy je předpoklad.',
    },
    dnv: { druh: 'vlastni', popis: 'Daň z nemovitých věcí z vlastního území náleží městské části celá (statut, § 9 odst. 1 písm. g).' },
  },
  {
    mesto: '582786',
    nazev: 'Brno',
    genitiv: 'Brna',
    statut: 'Statut města Brna (obecně závazná vyhláška č. 20/2001), čl. 76',
    prevody: {
      zpozdeni: 2,
      neklesa: true,
      rozhodnuti: false,
      popis: 'Neúčelový příspěvek městským částem se odvozuje od daňových příjmů města z RUD předloňského roku a neklesá pod úroveň předchozího roku (statut, čl. 76).',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, městské části ji nedostávají.' },
  },
  {
    mesto: '554821',
    nazev: 'Ostrava',
    genitiv: 'Ostravy',
    obvody: true,
    statut: 'Statut města Ostravy (obecně závazná vyhláška č. 10/2022, ve znění č. 12/2023), čl. 10',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: false,
      popis: 'Obvodům jde 3,25 % (investiční) a 11,75 % (neúčelová) sdílených daní města podle návrhu rozpočtu, rozdělené klíčem (obyvatelé, rozloha, zeleň, komunikace), plus doplatek z přebytku (statut, čl. 10 odst. 28–30).',
    },
    dnv: {
      druh: 'cast',
      popis: 'Od roku 2024 dostává obvod 50 % daně z nemovitých věcí z vlastního území a podíl na zbylých 50 % za celé město podle klíče (statut, čl. 10 odst. 19 písm. h).',
    },
  },
  {
    mesto: '554791',
    nazev: 'Plzeň',
    genitiv: 'Plzně',
    obvody: true,
    statut: 'Statut města Plzně (obecně závazná vyhláška č. 8/2001)',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: true,
      popis: 'Výši dotací obvodům schvaluje zastupitelstvo města v rozpočtu, statut vzorec neurčuje. Růst se sdílenými daněmi města je předpoklad.',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, obvody ji nedostávají.' },
  },
  {
    mesto: '554804',
    nazev: 'Ústí nad Labem',
    genitiv: 'Ústí nad Labem',
    obvody: true,
    statut: 'Statut města Ústí nad Labem',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: true,
      popis: 'Výši transferů obvodům schvaluje zastupitelstvo města v rozpočtu, statut vzorec neurčuje. Růst se sdílenými daněmi města je předpoklad.',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, obvody ji nedostávají.' },
  },
  {
    mesto: '555134',
    nazev: 'Pardubice',
    genitiv: 'Pardubic',
    obvody: true,
    statut: 'Statut města Pardubic (obecně závazná vyhláška č. 4/2019), příloha č. 3',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: false,
      popis: 'Obvody mají podíl na společném základu (DPH, daně z příjmů a daň z nemovitých věcí města) podle počtu obyvatel × koeficient obvodu, ve skutečném výnosu daného roku (statut, příloha č. 3). Část se může účtovat přímo na daňové položky.',
    },
    dnv: { druh: 'spolecny', popis: 'Daň z nemovitých věcí je součástí společného základu převodů (statut, příloha č. 3).' },
  },
  {
    mesto: '563889',
    nazev: 'Liberec',
    genitiv: 'Liberce',
    obvody: true,
    statut: 'Statut města Liberec (obecně závazná vyhláška č. 3/2021), čl. 24',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: false,
      popis: 'Vratislavice nad Nisou dostávají 0,75 × podíl obyvatel obvodu na sdílených daních města (statut, čl. 24).',
    },
    dnv: { druh: 'vlastni', popis: 'Daň z nemovitých věcí z území obvodu je jeho příjmem (statut, čl. 24 odst. 2 písm. j) bod 1).' },
  },
  {
    mesto: '505927',
    nazev: 'Opava',
    genitiv: 'Opavy',
    statut: 'Statut města Opavy (obecně závazná vyhláška č. 5/2024), příloha č. 3',
    prevody: {
      zpozdeni: 2,
      rozhodnuti: false,
      popis: 'Městské části dostávají 0,45 × podíl obyvatel × velikostní koeficient (1,55 / 1,35 / 1,09 / 0,91) ze sdílených daní města předloňského roku (statut, příloha č. 3).',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, městské části ji nedostávají.' },
  },
];

const PRAHA = '554782';
/** Část s ručním zadáním bez dluhu (zdroj ho neuvádí): dluh se neukazuje jako 0. */
export function dluhNezadan(obec: ObecData): boolean {
  return !!obec.mc?.rucni && obec.mc.rucni.hodnoty['dluh'] == null;
}
/** „městská část“, nebo „městský obvod“ podle statutu města. */
export function druhCasti(kodMesta: string): string {
  return pravidloMesta(kodMesta)?.obvody ? 'městský obvod' : 'městská část';
}
/** Město ve 2. pádě: „hl. m. Prahy“, „města Brna“. */
export function mestaGen(kodMesta: string, nazev: string): string {
  if (kodMesta === PRAHA) return 'hl. m. Prahy';
  return `města ${pravidloMesta(kodMesta)?.genitiv ?? nazev}`;
}
/** Město v 1. pádě pro záhlaví: „hl. m. Praha“, „statutární město Brno“. */
export function mestoNom(kodMesta: string, nazev: string): string {
  return kodMesta === PRAHA ? 'hl. m. Praha' : `statutární město ${nazev}`;
}

export function pravidloMesta(kodMesta: string): PravidloMesta | undefined {
  return PRAVIDLA_MEST.find((p) => p.mesto === kodMesta);
}

/**
 * Index převodů od města proti roku výchozího bodu: sdílené daně města roku t − zpoždění vůči témuž
 * v roce výchozího bodu; „neklesá“ = nejméně index předchozího roku.
 */
export function indexPrevodu(pravidlo: Pick<PravidloMesta, 'prevody'> | undefined, sdileneMesta: (rok: number) => number, rokZakladu: number): (rok: number) => number {
  const L = pravidlo?.prevody.zpozdeni ?? 0;
  const zaklad = sdileneMesta(rokZakladu - L);
  const zakl = (y: number) => (zaklad > 0 ? sdileneMesta(y - L) / zaklad : 1);
  return (y: number) => {
    if (y <= rokZakladu) return 1;
    let ix = zakl(y);
    if (pravidlo?.prevody.neklesa) {
      ix = Math.max(ix, 1);
      for (let t = rokZakladu + 1; t < y; t++) ix = Math.max(ix, zakl(t));
    }
    return ix;
  };
}

// ---------------------------------------------------------------- ruční zadání rozpočtu části
// Části mimo Prahu nemají v Monitoru vlastní výkazy (vykazují se s městem pod jeho IČO). Výchozí
// rozpočet zadá část sama ze svého výkazu FIN 2-12 M za prosinec (závěrečného účtu) po souhrnných
// řádcích; z nich se sestaví jednoroční „Monitor“ a výhled se počítá stejně jako u obce.

/** Rok skutečnosti (poslední celý rok, který má Monitor města), řádek → Kč (kladná čísla), případně zdroj. */
export type RucniRozpocet = RucniZadani;

/** Popis zdroje výchozího rozpočtu (s příznakem úprav uživatele). */
export function popisZdroje(rr: RucniZadani): string {
  if (!rr.zdroj) return 'zadaný městskou částí';
  return `${rr.zdroj.nazev}${rr.zdroj.upraveno ? ', upraveno' : rr.zdroj.doplneno ? ', doplněno' : ''}`;
}

/**
 * Zdroj zadání z odkazu nebo prohlížeče se nepřebírá (mohl by být podvržený): platí jen zdroj z dat
 * kalkulačky a příznaky úprav se spočítají porovnáním částek s ním.
 */
export function overenyZdroj(obec: ObecData, rr: RucniZadani): RucniZadani {
  const p = obec.mc?.predvyplneni;
  if (!rr.zdroj || !p || !p.roky[rr.rok]) {
    const { zdroj: _z, ...bez } = rr;
    return bez;
  }
  return { ...rr, zdroj: { nazev: p.zdroj.nazev, url: p.zdroj.url, ...priznakyUprav(p.roky[rr.rok].hodnoty, rr.hodnoty) } };
}

/** Příznaky úprav převzatého rozpočtu: změněná převzatá částka = upraveno, přidaný řádek = doplněno. */
export function priznakyUprav(zdroj: Record<string, number>, hodnoty: Record<string, number>): { upraveno?: true; doplneno?: true } {
  // Platy doplněné ke zdroji, který je má v ostatních běžných výdajích (Plzeň), se od nich odečetly – to není úprava.
  const p50 = hodnoty['50'] ?? 0;
  const presunPlatu = !('50' in zdroj) && p50 > 0 && p50 <= (zdroj['5o'] ?? 0) + 0.5 && Math.abs((zdroj['5o'] ?? 0) - p50 - (hodnoty['5o'] ?? 0)) <= 0.5;
  // Platy zadané navíc k nezměněným ostatním běžným výdajím zdroje (v nichž už jsou) = úprava (dvojí započtení).
  const platyNavic = !('50' in zdroj) && p50 > 0 && Math.abs((hodnoty['5o'] ?? 0) - (zdroj['5o'] ?? 0)) <= 0.5;
  const upraveno = platyNavic || Object.keys(zdroj).some((k) => !(k === '5o' && presunPlatu) && Math.abs((hodnoty[k] ?? 0) - zdroj[k]) > 0.5);
  const doplneno = Object.keys(hodnoty).some((k) => !(k in zdroj) && hodnoty[k] > 0);
  return { ...(upraveno ? { upraveno: true } : {}), ...(doplneno ? { doplneno: true } : {}) };
}

/** Řádky, které převzatý zdroj neobsahuje a uživatel je nedoplnil. */
export function chybejiciRadky(obec: ObecData, rr: RucniZadani): RucniRadek[] {
  // Převzaté zadání: řádky, které zdroj neuvádí; vlastní zadání: prostředky na účtech (a úvěry, jsou-li splátky).
  const chybi = rr.zdroj ? obec.mc?.predvyplneni?.roky[rr.rok]?.chybi ?? [] : ['stav_bu', ...((rr.hodnoty['8124'] ?? 0) > 0 ? ['dluh'] : [])];
  return rucniRadky(obec.mc!.mesto).filter((r) => chybi.includes(r.id) && rr.hodnoty[r.id] == null);
}

/** Předvyplnění z veřejného zdroje pro rok, za který část zadává skutečnost (jinak null). */
export function predvyplneniCasti(obec: ObecData): RucniRozpocet | null {
  const p = obec.mc?.predvyplneni;
  if (!p) return null;
  const rok = rokRucnihoZadani(obec);
  const r = p.roky[rok];
  return r ? { rok, hodnoty: { ...r.hodnoty }, zdroj: { nazev: p.zdroj.nazev, url: p.zdroj.url } } : null;
}

export interface RucniRadek {
  id: string;
  cast: 'p' | 'v' | 'f' | 'u';
  /** Položka rozpočtové skladby, pod kterou se řádek ve výhledu vede (určuje třídu a způsob růstu). */
  kod: string;
  nazev: string;
  napoveda: string;
  /** Jen pro části, kterým statut daň z nemovitých věcí přiznává. */
  dnv?: boolean;
}

export const RUCNI_RADKY: RucniRadek[] = [
  { id: '4137', cast: 'p', kod: '4137', nazev: 'Převody od města', napoveda: 'položky 4137 a 4251 – neinvestiční a investiční převody od města' },
  { id: '1511', cast: 'p', kod: '1511', nazev: 'Daň z nemovitých věcí', napoveda: 'položka 1511', dnv: true },
  { id: '1o', cast: 'p', kod: '1361', nazev: 'Poplatky a ostatní daňové příjmy', napoveda: 'třída 1 bez sdílených daní a daně z nemovitých věcí (místní a správní poplatky …)' },
  { id: '2', cast: 'p', kod: '2111', nazev: 'Nedaňové příjmy', napoveda: 'třída 2 (nájemné, služby, úroky …)' },
  { id: '3', cast: 'p', kod: '3111', nazev: 'Kapitálové příjmy', napoveda: 'třída 3 (prodej majetku)' },
  { id: '4o', cast: 'p', kod: '4116', nazev: 'Ostatní přijaté transfery', napoveda: 'třída 4 bez 4137 a 4251 (dotace ze státního rozpočtu, kraje …)' },
  { id: '50', cast: 'v', kod: '5011', nazev: 'Platy a pojistné', napoveda: 'seskupení 50 (rostou s průměrnou mzdou)' },
  { id: '5o', cast: 'v', kod: '5169', nazev: 'Ostatní běžné výdaje', napoveda: 'třída 5 bez seskupení 50 (rostou s inflací)' },
  { id: '6', cast: 'v', kod: '6121', nazev: 'Kapitálové výdaje', napoveda: 'třída 6 (investice)' },
  { id: '8124', cast: 'f', kod: '8124', nazev: 'Splátky úvěrů', napoveda: 'splátky jistin dlouhodobých úvěrů (8124) za rok' },
  { id: 'stav_bu', cast: 'u', kod: 'stav_bu', nazev: 'Prostředky na účtech k 31. 12.', napoveda: 'bankovní účty a pokladna' },
  { id: 'dluh', cast: 'u', kod: 'dluh', nazev: 'Úvěry a půjčky k 31. 12.', napoveda: 'nesplacené úvěry, půjčky a dluhopisy' },
];

/** Řádky formuláře pro část (bez DNV, kterou statut části nepřiznává). */
export function rucniRadky(kodMesta: string): RucniRadek[] {
  const p = pravidloMesta(kodMesta);
  const dnv = p?.dnv.druh === 'vlastni' || p?.dnv.druh === 'cast';
  return RUCNI_RADKY.filter((r) => !r.dnv || dnv);
}

/** Rok, za který část zadává skutečnost: poslední celý rok v Monitoru města. */
export function rokRucnihoZadani(obec: ObecData): number {
  const roky = Object.keys(obec.mc?.mestoMonitor.obdobi ?? {}).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)));
  return Math.max(...roky);
}

/** Data části s ručně zadaným rozpočtem: jednoroční Monitor sestavený ze zadaných řádků. */
export function obecSRucnimRozpoctem(obec: ObecData, rr: RucniRozpocet): ObecData {
  const o: MonitorObdobi = { p: {}, v: {}, f: {}, u: {} };
  for (const r of rucniRadky(obec.mc!.mesto)) {
    // Řádky jsou kladné částky (splátky i dluh se zadávají jako kladné); záporné se berou jako 0.
    const x = Math.max(0, rr.hodnoty[r.id] ?? NaN);
    if (!Number.isFinite(x)) continue;
    if (r.cast === 'u') o.u[r.kod] = x;
    else if (r.cast === 'f') o.f[r.kod] = [-Math.abs(x), 0, 0];
    else o[r.cast][r.kod] = [x, 0, 0];
    // Zadaný dluh části jsou úvěry a půjčky (splácejí se podle pravidla).
    if (r.kod === 'dluh' && x > 0) o.u._dluhUvery = 1;
  }
  // Skutečnost roku je vyrovnaná: rozdíl příjmů, výdajů a úvěrů jde na změnu stavu účtů (8115).
  const soucet = (x: Record<string, MonitorHodnota>) => Object.values(x).reduce((a, q) => a + q[0], 0);
  o.f['8115'] = [-(soucet(o.p) - soucet(o.v) + soucet(o.f)), 0, 0];
  return {
    ...obec,
    // Bez zadané daně z nemovitých věcí (nebo když ji statut části nepřiznává) se počítat nedá.
    dnv: o.p['1511']?.[0] ? obec.dnv && { ...obec.dnv, vychoziRok: rr.rok } : null,
    monitor: {
      ...obec.monitor,
      zdroj: rr.zdroj
        ? { nazev: `${popisZdroje(rr)} – skutečnost ${rr.rok}`, url: rr.zdroj.url, datum: obec.mc!.predvyplneni?.zdroj.datum ?? '' }
        : { nazev: `Rozpočet zadaný městskou částí (skutečnost ${rr.rok})`, url: '', datum: '' },
      obdobi: { [`${rr.rok}-12`]: o },
    },
    mc: { ...obec.mc!, rucni: rr },
  };
}
