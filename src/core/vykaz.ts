// Rozpočtový výkaz v členění podle vyhlášky č. 412/2021 Sb., o rozpočtové skladbě (druhové třídění),
// včetně zaokrouhlené verze pro zastupitelstvo. Sdílí ho Přehled, Zpráva i export do Excelu.
import type { BilanceRok } from './vyhled';

export type Jednotka = 'Kc' | 'tis' | '100tis';

export const JEDNOTKY: Record<Jednotka, { popis: string; krok: number; delitel: number; zkratka: string }> = {
  Kc: { popis: 'Kč', krok: 1, delitel: 1, zkratka: 'Kč' },
  tis: { popis: 'tis. Kč', krok: 1000, delitel: 1000, zkratka: 'tis. Kč' },
  '100tis': { popis: 'tis. Kč (po 100 tis.)', krok: 100000, delitel: 1000, zkratka: 'tis. Kč' },
};

/** Zaokrouhlení jako Excel ROUND: polovina od nuly. */
export const roundExcel = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

export type KlicRadku =
  | 'trida1' | 'sdilene' | 'dnv' | 'ostatniDanove' | 'trida2' | 'trida3' | 'trida4' | 'prijmy'
  | 'bezne' | 'kapitalove' | 'vydaje' | 'saldo'
  | 'noveUvery' | 'splatky' | 'zmenaStavuUctu' | 'financovani' | 'rozdil' | 'stavUctu' | 'dluh';

export interface RadekVykazu {
  klic: KlicRadku;
  nazev: string;
  kod?: string; // položka / třída rozpočtové skladby (pomocný popisek)
  oddil: 'prijmy' | 'vydaje' | 'saldo' | 'financovani' | 'rozdil' | 'stav';
  uroven: 0 | 1; // 1 = „z toho“
  soucet?: boolean;
}

export const RADKY_VYKAZU: RadekVykazu[] = [
  { klic: 'trida1', nazev: 'Daňové příjmy', kod: 'třída 1', oddil: 'prijmy', uroven: 0 },
  { klic: 'sdilene', nazev: 'sdílené daně', kod: '1111–1113, 1121, 1211', oddil: 'prijmy', uroven: 1 },
  { klic: 'dnv', nazev: 'daň z nemovitých věcí', kod: '1511', oddil: 'prijmy', uroven: 1 },
  { klic: 'ostatniDanove', nazev: 'ostatní daňové příjmy', kod: '13xx a další', oddil: 'prijmy', uroven: 1 },
  { klic: 'trida2', nazev: 'Nedaňové příjmy', kod: 'třída 2', oddil: 'prijmy', uroven: 0 },
  { klic: 'trida3', nazev: 'Kapitálové příjmy', kod: 'třída 3', oddil: 'prijmy', uroven: 0 },
  { klic: 'trida4', nazev: 'Přijaté transfery', kod: 'třída 4', oddil: 'prijmy', uroven: 0 },
  { klic: 'prijmy', nazev: 'Příjmy celkem', oddil: 'prijmy', uroven: 0, soucet: true },
  { klic: 'bezne', nazev: 'Běžné výdaje', kod: 'třída 5', oddil: 'vydaje', uroven: 0 },
  { klic: 'kapitalove', nazev: 'Kapitálové výdaje', kod: 'třída 6', oddil: 'vydaje', uroven: 0 },
  { klic: 'vydaje', nazev: 'Výdaje celkem', oddil: 'vydaje', uroven: 0, soucet: true },
  { klic: 'saldo', nazev: 'Saldo příjmů a výdajů', oddil: 'saldo', uroven: 0, soucet: true },
  { klic: 'noveUvery', nazev: 'Přijaté úvěry', kod: '8123', oddil: 'financovani', uroven: 0 },
  { klic: 'splatky', nazev: 'Splátky úvěrů', kod: '8124', oddil: 'financovani', uroven: 0 },
  { klic: 'zmenaStavuUctu', nazev: 'Změna stavu prostředků na účtech', kod: '8115', oddil: 'financovani', uroven: 0 },
  { klic: 'financovani', nazev: 'Financování celkem', kod: 'třída 8', oddil: 'financovani', uroven: 0, soucet: true },
  { klic: 'rozdil', nazev: 'Kontrola: saldo + financování', oddil: 'rozdil', uroven: 0, soucet: true },
  { klic: 'stavUctu', nazev: 'Prostředky na účtech k 31. 12.', oddil: 'stav', uroven: 0 },
  { klic: 'dluh', nazev: 'Dluh k 31. 12.', oddil: 'stav', uroven: 0 },
];

export type HodnotyVykazu = Record<KlicRadku, number | null>;

/** Přesné hodnoty výkazu (Kč) z jednoho roku bilance; splátky se zobrazují záporně. */
export function hodnotyVykazu(b: BilanceRok): HodnotyVykazu {
  return {
    trida1: b.trida1, sdilene: b.sdilene, dnv: b.dnv, ostatniDanove: b.ostatniDanove, trida2: b.trida2, trida3: b.trida3, trida4: b.trida4,
    prijmy: b.prijmy, bezne: b.bezne, kapitalove: b.kapitalove, vydaje: b.vydaje, saldo: b.saldo,
    noveUvery: b.noveUvery, splatky: -b.splatky, zmenaStavuUctu: b.zmenaStavuUctu, financovani: b.financovani, rozdil: b.rozdil,
    stavUctu: b.stavUctu, dluh: b.dluh,
  };
}

/**
 * Zaokrouhlený výkaz v jednotkách `j`. Každý řádek se zaokrouhlí samostatně, součty se sečtou ze zaokrouhlených
 * řádků a 8115 se dopočítá tak, aby rozdíl i po zaokrouhlení vyšel 0 (pokud vychází 0 přesně).
 */
export function zaokrouhlenyVykaz(b: BilanceRok, j: Jednotka): HodnotyVykazu {
  const { krok, delitel } = JEDNOTKY[j];
  const r = (x: number | null) => (x == null ? null : (roundExcel(x / krok) * krok) / delitel);
  const h = hodnotyVykazu(b);
  const o = {} as HodnotyVykazu;
  for (const k of ['trida1', 'sdilene', 'dnv', 'ostatniDanove', 'trida2', 'trida3', 'trida4', 'bezne', 'kapitalove', 'noveUvery', 'splatky', 'stavUctu', 'dluh'] as KlicRadku[]) {
    o[k] = r(h[k]);
  }
  // Součty ze zaokrouhlených řádků (zastupitel je sečte sám): daňové příjmy z jejich tří podřádků.
  o.trida1 = o.sdilene! + o.dnv! + o.ostatniDanove!;
  o.prijmy = o.trida1 + o.trida2! + o.trida3! + o.trida4!;
  o.vydaje = o.bezne! + o.kapitalove!;
  o.saldo = o.prijmy - o.vydaje;
  o.zmenaStavuUctu = Math.abs(b.rozdil) < 0.5 ? -(o.saldo + o.noveUvery! + o.splatky!) : r(h.zmenaStavuUctu);
  o.financovani = o.noveUvery! + o.splatky! + o.zmenaStavuUctu!;
  o.rozdil = o.saldo + o.financovani;
  return o;
}

export const POZNAMKA_SKLADBA = 'Členění podle vyhlášky č. 412/2021 Sb., o rozpočtové skladbě (druhové třídění: třídy 1–6 a 8).';
