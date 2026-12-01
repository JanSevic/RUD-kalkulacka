// Místní koeficienty DNV vyčtené z vyhlášek obce (Sbírka právních předpisů ÚSC) proti referenčnímu Excelu.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { koeficientSkupiny, koeficientVelikosti, odRoku, parseOzv, platneKRoku, type OzvPredpis } from '../src/core/ozv';
import { drinov } from './helpers';

const ozv = JSON.parse(readFileSync('data/ozv/00236802.json', 'utf8'));
const pred = ozv.predpisy;
const text = (c: string) => pred.find((p: any) => p.cislo === c).text as string;

describe('vyhlášky obce Dřínov o koeficientech DNV', () => {
  it('2/2024 (od 2025): velikost 1,4, obec 3, skupiny b)–f) 4,5; ruší 3/2021', () => {
    const k = parseOzv(text('2/2024'));
    expect(k.koefVelikosti).toBe(1.4);
    expect(k.obec).toBe(3);
    expect(k.skupiny).toEqual({ st_b: 4.5, st_c: 4.5, st_d: 4.5, st_e: 4.5, st_f: 4.5 });
    expect(k.zrusuje).toEqual(['3/2021']);
    expect(k.varovani).toEqual([]);
  });

  it('2/2026 (od 2027): velikost 1,4, a) a h) 3,5, b)–g) 5,0, bez koeficientu pro obec; ruší 2/2024', () => {
    const k = parseOzv(text('2/2026'));
    expect(k.koefVelikosti).toBe(1.4);
    expect(k.obec).toBeNull();
    expect(k.skupiny).toEqual({ st_a: 3.5, st_h: 3.5, st_b: 5, st_c: 5, st_d: 5, st_e: 5, st_f: 5, st_g: 5 });
    expect(k.zrusuje).toEqual(['2/2024']);
  });

  it('platnost: 2025–2026 platí 2/2024, od 2027 jen 2/2026', () => {
    expect(platneKRoku(pred, 2025).map((p) => p.cislo)).toEqual(['2/2024']);
    expect(platneKRoku(pred, 2026).map((p) => p.cislo)).toEqual(['2/2024']);
    expect(platneKRoku(pred, 2027).map((p) => p.cislo)).toEqual(['2/2026']);
    expect(koeficientVelikosti(pred, 2027)).toBe(1.4);
  });

  it('koeficient pro obec se nevztahuje na zemědělské pozemky, TTP a nevyužitelné plochy (§ 12ab odst. 6)', () => {
    expect(koeficientSkupiny(pred, 2025, 'po_a')).toBe(1);
    expect(koeficientSkupiny(pred, 2025, 'po_b')).toBe(1);
    expect(koeficientSkupiny(pred, 2025, 'po_g')).toBe(1);
    expect(koeficientSkupiny(pred, 2025, 'po_c')).toBe(3);
  });

  it('koeficienty v datech obce = list DNV_detail referenčního Excelu', () => {
    const excel: Record<string, [number, number]> = {
      st_a: [3, 3.5], st_b: [4.5, 5], st_c: [4.5, 5], st_d: [4.5, 5], st_e: [4.5, 5], st_f: [4.5, 5], st_g: [3, 5], st_h: [3, 3.5],
      po_a: [1, 1], po_b: [1, 1], po_c: [3, 1], po_d: [3, 1], po_e: [3, 1], po_f: [3, 1], po_g: [1, 1], po_h: [3, 1], po_i: [3, 1], po_j: [3, 1],
    };
    for (const s of drinov.dnv!.skupiny) {
      expect([s.koefVychozi, s.koef[2027]], s.id).toEqual(excel[s.id]);
      expect(s.koef[2026], s.id).toBe(excel[s.id][0]);
    }
    expect(drinov.dnv!.dum.koefVelikosti).toBe(1.4);
  });

  it('obec bez vyhlášky: místní koeficient 1,0', () => {
    expect(koeficientSkupiny([], 2027, 'st_a')).toBe(1);
  });
});

describe('vzory vyhlášek: koeficient velikosti, výčty skupin za hodnotou', () => {
  it('Prachatice 3/2024: § 6 se nepoužije, § 11 odst. 4 = velikost 2,5, místní 1,5 pro b)–f)', () => {
    const t = 'Čl. 2 Stanovení koeficientu u skupiny stavebních pozemků U pozemků zařazených do skupiny stavebních pozemků se pro všechna katastrální území stanovuje koeficient, kterým se násobí základní sazba daně, ve výši 2,5 podle členění koeficientů dle § 6 odst. 3 zákona o dani z nemovitých věcí. Čl. 3 Stanovení koeficientu u vybraných skupin staveb a jednotek U zdanitelných staveb zařazených ve skupině obytných budov a u zdanitelných jednotek zařazených ve skupině ostatních zdanitelných jednotek se pro všechna katastrální území stanovuje koeficient, kterým se násobí základní sazba daně, ve výši 2,5 podle členění koeficientů dle § 11 odst. 4 zákona o dani z nemovitých věcí. Čl. 4 Místní koeficient pro jednotlivé skupiny nemovitých věcí (1) Město Prachatice stanovuje místní koeficient pro jednotlivé skupiny staveb a jednotek dle § 10a odst. 1 zákona o dani z nemovitých věcí, a to ve výši 1,5 pro: b) rekreační budovy c) garáže d) zdanitelné stavby a zdanitelné jednotky pro podnikání v zemědělské prvovýrobě, lesním nebo vodním hospodářství e) zdanitelné stavby a zdanitelné jednotky pro podnikání v průmyslu, stavebnictví, dopravě, energetice nebo ostatní zemědělské výrobě f) zdanitelné stavby a zdanitelné jednotky pro ostatní druhy podnikání. (2) Místní koeficient se vztahuje na celé území města.';
    const k = parseOzv(t);
    expect(k.koefVelikosti).toBe(2.5);
    expect(k.skupiny).toEqual({ st_b: 1.5, st_c: 1.5, st_d: 1.5, st_e: 1.5, st_f: 1.5 });
  });

  it('Blížejov 6/2024: skupiny vyjmenované názvy za hodnotou', () => {
    const t = 'Čl. 2 Místní koeficient pro jednotlivé skupiny nemovitých věcí Obec Blížejov stanovuje místní koeficient pro jednotlivé skupiny staveb a jednotek dle § 10a odst. 1 zákona o dani z nemovitých věcí, a to ve výši 1,5: rekreační budovy garáže zdanitelné stavby a zdanitelné jednotky pro podnikání v zemědělské prvovýrobě, lesním nebo vodním hospodářství zdanitelné stavby a zdanitelné jednotky pro podnikání v průmyslu, stavebnictví, dopravě, energetice nebo ostatní zemědělské výrobě zdanitelné stavby a zdanitelné jednotky pro ostatní druhy podnikání Místní koeficient pro jednotlivou skupinu nemovitých věcí se vztahuje na všechny nemovité věci dané skupiny. Čl. 3 Zvýšení koeficientu u skupiny obytných budov se zvyšuje o jednu kategorii podle členění koeficientů dle § 11 odst. 4 zákona.';
    const k = parseOzv(t);
    expect(k.skupiny).toEqual({ st_b: 1.5, st_c: 1.5, st_d: 1.5, st_e: 1.5, st_f: 1.5 });
    expect(k.koefVelikosti).toBeNull();
  });

  it('znění před 2024: koeficient pro stavby § 11 odst. 1 písm. b)–d) se nepoužije, písm. a) je velikost', () => {
    const t = '(1) U zdanitelných staveb uvedených v § 11 odst. 1 písm. a) zákona se stanovuje koeficient, kterým se násobí základní sazba daně, ve výši 1,4. (2) U zdanitelných staveb uvedených v § 11 odst. 1 písm. b) až d) zákona se stanovuje koeficient, kterým se násobí základní sazba daně, ve výši 1,5. Čl. 2 Místní koeficient Na území obce se stanovuje místní koeficient, kterým se násobí daň poplatníka, ve výši 3.';
    const k = parseOzv(t);
    expect(k.koefVelikosti).toBe(1.4);
    expect(k.skupiny).toEqual({});
  });
});

describe('vzory vyhlášek: další tvary (kontrola etapy 2)', () => {
  it('Chvatěruby 1/2025: „rekreační budovy: koeficient 3,0 garáže: koeficient 3,0 …“', () => {
    const t = 'se stanovuje místní koeficient daně z nemovitých věcí pro obec ve výši 2,0. Čl. 2 … pro jednotlivé skupiny staveb a jednotek dle ust. § 10a odst. 1) zákona, a to v následující výši: rekreační budovy: koeficient 3,0 garáže: koeficient 3,0 zdanitelné stavby a zdanitelné jednotky pro podnikání v zemědělské prvovýrobě, lesním nebo vodním hospodářství: koeficient 3,0 zdanitelné stavby a zdanitelné jednotky pro podnikání v průmyslu, stavebnictví, dopravě, energetice nebo ostatní zemědělské výrobě: koeficient 3,0 zdanitelné stavby a zdanitelné jednotky pro ostatní druhy podnikání: koeficient 3,0 Čl. 3 Závěrečná ustanovení';
    const k = parseOzv(t);
    expect(k.obec).toBe(2);
    expect(k.skupiny).toEqual({ st_b: 3, st_c: 3, st_d: 3, st_e: 3, st_f: 3 });
  });

  it('hodnota bez mezery („ve výši1,5“) a za dvojtečkou („ve výši: 2,0“)', () => {
    const k = parseOzv('Obec stanovuje místní koeficient pro obec, a to ve výši: 2,0. Obec stanovuje místní koeficient pro jednotlivou skupinu staveb dle § 10a odst. 1, a to pro: rekreační budovy ve výši 3,5, garáže ve výši1,5.');
    expect(k.obec).toBe(2);
    expect(k.skupiny).toEqual({ st_b: 3.5, st_c: 1.5 });
  });

  it('Nymburk 3/2025: k. ú. za článkem o § 11 odst. 4 není koeficient velikosti', () => {
    const t = 'Čl. 2 Zvýšení koeficientu U zdanitelných staveb zařazených ve skupině obytných budov se koeficient, jímž se násobí sazba daně, zvyšuje o jednu kategorii podle členění koeficientů dle § 11 odst. 4 zákona o dani z nemovitých věcí, a to pro všechny tyto stavby na území jednotlivého katastrálního území: Nymburk, Drahelice. Čl. 3 Místní koeficient pro jednotlivé katastrální území Město Nymburk stanovuje místní koeficient pro jednotlivé katastrální území, a to v následující výši: katastrální území Nymburk koeficient 2, katastrální území Drahelice koeficient 2. Čl. 4 Zrušovací ustanovení';
    const k = parseOzv(t);
    expect(k.koefVelikosti).toBeNull();
    expect(k.velikostOKategorii).toBe(true);
    expect(k.katastralniUzemi).toEqual({ Nymburk: 2, Drahelice: 2 });
  });

  it('„Místní koeficient se pro celé území obce X stanoví ve výši 3“', () => {
    expect(parseOzv('Čl. 2 Místní koeficient Místní koeficient se pro celé území města Jílové stanovuje ve výši 3, kterým se násobí daň.').obec).toBe(3);
  });
});

describe('od kterého roku vyhláška platí (§ 16a: vyhlášena do 1. 10., účinná do 1. 1.)', () => {
  const p = (ucinnostOd: string, zverejneno?: string) => ({ ucinnostOd, zverejneno });
  it('podle data vyhlášení', () => {
    expect(odRoku(p('2025-01-01', '2024-09-12'))).toBe(2025); // Dřínov 2/2024
    expect(odRoku(p('2025-01-01', '2024-12-19'))).toBe(2026); // Švihov 4/2024 – vyhlášena po 1. 10.
    expect(odRoku(p('2024-10-10', '2024-09-25'))).toBe(2025); // Velký Chlumec 1/2024 – účinná v říjnu
    expect(odRoku(p('2027-01-01', '2026-06-16'))).toBe(2027);
  });
  it('bez data vyhlášení a u předpisů vložených do Sbírky dodatečně podle účinnosti', () => {
    expect(odRoku(p('2022-01-01', '2022-08-23'))).toBe(2022); // Dřínov 3/2021 (Sbírka později než účinnost)
    expect(odRoku(p('2025-01-01'))).toBe(2025);
    expect(odRoku(p('2024-10-10'))).toBe(2026);
    expect(odRoku(p('2008-05-24', '2024-12-19'))).toBe(2009);
  });

  const v = (cislo: string, ucinnostOd: string, zverejneno: string, koef: Partial<OzvPredpis['koeficienty'] & object> | null, platnost = 'Platné'): OzvPredpis => ({
    cislo, nazev: 'o stanovení místního koeficientu', url: '', ucinnostOd, zverejneno, platnost, soubor: null,
    koeficienty: koef && { koefVelikosti: null, obec: null, skupiny: {}, zrusuje: [], varovani: [], ...koef },
  });
  it('zrušení platí až od roku, kdy začne platit rušící vyhláška', () => {
    const pred = [v('1/2023', '2024-01-01', '2023-09-22', { obec: 3 }, 'Zrušeno k 01.01.2025'), v('2/2024', '2025-01-01', '2024-12-03', { obec: 2, zrusuje: ['1/2023'] })];
    expect([2024, 2025, 2026].map((y) => koeficientSkupiny(pred, y, 'st_a'))).toEqual([3, 3, 2]);
  });
  it('vyhláška bez čitelných koeficientů (i jen zrušovací) – drží se dosavadní koeficienty', () => {
    const pred = [v('1/2023', '2024-01-01', '2023-09-22', { obec: 3 }, 'Zrušeno k 01.01.2025'), v('2/2024', '2025-01-01', '2024-12-03', { zrusuje: ['1/2023'] })];
    expect([2024, 2025, 2026, 2028].map((y) => koeficientSkupiny(pred, y, 'st_a'))).toEqual([3, 3, 3, 3]);
    const pozdeji = [...pred, v('1/2026', '2027-01-01', '2026-06-01', { obec: 1.5 })];
    expect([2026, 2027].map((y) => koeficientSkupiny(pozdeji, y, 'st_a'))).toEqual([3, 1.5]);
  });
});
