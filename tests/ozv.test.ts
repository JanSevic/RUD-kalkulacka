// Místní koeficienty DNV vyčtené z vyhlášek obce (Sbírka právních předpisů ÚSC) proti referenčnímu Excelu.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { koeficientSkupiny, koeficientVelikosti, odRoku, parseOzv, platneKRoku, type FsKoeficienty, type OzvPredpis } from '../src/core/ozv';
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

describe('kontrola etapy 2, 6. kolo: k. ú., výjimky, „pro město“, zrušení', () => {
  it('k. ú. zkratkou a více k. ú. v jedné větě; nikdy jako koeficient pro obec', () => {
    const k = parseOzv('Čl. 1 Místní koeficient pro jednotlivé katastrální území Město Tábor stanovuje místní koeficient pro jednotlivé katastrální území, a to v následující výši: k.ú. Hlinice koeficient 1,1, k.ú. Stoklasná Lhota koeficient 1,1, k.ú. Tábor koeficient 2. Čl. 2 (2) Pro katastrální území Malesice a pro katastrální území Dolní Vlkýš se stanovuje místní koeficient pro jednotlivé katastrální území ve výši 0,5.');
    expect(k.obec).toBeNull();
    expect(k.katastralniUzemi).toEqual({ Hlinice: 1.1, 'Stoklasná Lhota': 1.1, Tábor: 2, Malesice: 0.5, 'Dolní Vlkýš': 0.5 });
  });

  it('k. ú. v článku o koeficientu, kterým se násobí sazba (velikost, § 6), se nepoužije', () => {
    const k = parseOzv('Čl. 1 Pro jednotlivá katastrální území města se stanovují následující koeficienty, jimiž se násobí sazba daně ze staveb uvedených v § 11 odst. 1 písm. a) zákona: a) k.ú. Bolevec koeficient 4,5 k.ú. Plzeň koeficient 4,5 Čl. 2 Místní koeficient');
    expect(k.katastralniUzemi).toBeUndefined();
    expect(k.obec).toBeNull();
  });

  it('výjimka § 5a písm. a), b) a g) není výčet skupin; „pro město“ = koeficient pro obec', () => {
    const k = parseOzv('Čl. 2 Místní koeficient pro obec Místní koeficient, kterým se násobí daň poplatníka, s výjimkou pozemků uvedených v § 5a odst. 1 písm. a), b) a g) zákona, se pro obec Přišimasy stanoví ve výši 3,0. Čl. 3 Obec stanovuje koeficient pro jednotlivé skupiny staveb a jednotek dle § 10a odst. 1 zákona, a to v následující výši: a. zdanitelné stavby a koeficient ve výši 5,0. zdanitelné jednotky pro podnikání [§ 10a odst. 1 písm. d), e), f)] Čl. 4');
    expect(k.obec).toBe(3);
    expect(k.skupiny).toEqual({ st_d: 5, st_e: 5, st_f: 5 });
    expect(parseOzv('Čl. 1 Místní koeficient pro město Město Dobříš stanovuje místní koeficient pro město ve výši 3.').obec).toBe(3);
  });

  const v = (cislo: string, ucinnostOd: string, zverejneno: string | undefined, koef: Partial<OzvPredpis['koeficienty'] & object> | null, platnost = 'Platné', nazev = 'o stanovení místního koeficientu'): OzvPredpis => ({
    cislo, nazev, url: '', ucinnostOd, zverejneno, platnost, soubor: null,
    koeficienty: koef && { koefVelikosti: null, obec: null, skupiny: {}, zrusuje: [], varovani: [], ...koef },
  });
  it('vyhláška zrušená před účinností nikdy neplatila (Krhanice)', () => {
    const pred = [
      v('2/2020', '2022-01-01', '2024-05-09', { obec: 2 }, 'Zrušeno k 01.01.2025'),
      v('7/2023', '2023-12-17', '2023-12-16', { zrusuje: ['6/2023'] }, 'Platné', 'kterou se zrušuje obecně závazná vyhláška č. 6/2023'),
      v('6/2023', '2024-01-01', '2023-06-19', { obec: 3, zrusuje: ['2/2020'] }, 'Zrušeno k 17.12.2023'),
      v('4/2024', '2025-01-01', '2024-07-23', { obec: 2.5, zrusuje: ['2/2020'] }),
    ];
    expect([2023, 2024, 2025].map((y) => koeficientSkupiny(pred, y, 'st_a'))).toEqual([2, 2, 2.5]);
  });
  it('zrušení bez rušící vyhlášky v seznamu: jako účinnost vyhlášky (do 1. 10. → od dalšího roku, později o rok dál)', () => {
    // Pozdní zrušení se v dani projeví až po roce (Opatovice n. L. 2026, Úherce, Blatnice – Monitor).
    const pozde = [v('3/2021', '2022-01-01', '2021-11-01', { obec: 1.5 }, 'Zrušeno k 15.10.2025')];
    expect([2025, 2026, 2027].map((y) => koeficientSkupiny(pozde, y, 'st_a'))).toEqual([1.5, 1.5, 1]);
    const vcas = [v('3/2021', '2022-01-01', '2021-11-01', { obec: 1.5 }, 'Zrušeno k 01.01.2026')];
    expect([2025, 2026].map((y) => koeficientSkupiny(vcas, y, 'st_a'))).toEqual([1.5, 1]);
  });
  it('vyhláška, která ruší neznámou předchozí: dřívější roky s jejími koeficienty', () => {
    const pred = [v('1/2024', '2025-01-01', '2024-09-09', { obec: 4, zrusuje: ['1/2012'] })];
    expect([2024, 2025].map((y) => koeficientSkupiny(pred, y, 'st_a'))).toEqual([4, 4]);
    const nova = [v('1/2024', '2025-01-01', '2024-09-09', { obec: 4 })]; // nic neruší → dřív zákonný koeficient 1
    expect([2024, 2025].map((y) => koeficientSkupiny(nova, y, 'st_a'))).toEqual([1, 4]);
  });
  it('nezacyklí se: neznámá předchozí + nečitelná náhrada v prvním roce', () => {
    const pred = [
      v('1/2025', '2025-04-29', '2025-04-14', { obec: 2, zrusuje: ['1/2010'] }, 'Zrušeno k 07.07.2025'),
      v('5/2025', '2025-07-07', '2025-06-22', null),
    ];
    expect([2024, 2025, 2026, 2027].map((y) => koeficientSkupiny(pred, y, 'st_a'))).toEqual([1, 1, 1, 1]);
    expect(() => koeficientVelikosti(pred, 2026, 1)).not.toThrow();
  });
  it('„Bude zrušeno k …“ platí do data zrušení', () => {
    const pred = [v('1/2008', '2009-01-01', undefined, { obec: 2 }, 'Bude zrušeno k 01.01.2027'), v('1/2026', '2027-01-01', '2026-06-01', { skupiny: { st_a: 2 } })];
    expect([2026, 2027].map((y) => koeficientSkupiny(pred, y, 'st_b'))).toEqual([2, 1]);
  });
  it('neznámá předchozí se nedoplňuje přes jinou platnou vyhlášku (Částkov)', () => {
    const pred = [v('1/2024', '2025-01-01', '2024-09-01', { obec: 1.5 }), v('1/2025', '2026-01-01', '2025-09-01', { obec: 0.5, zrusuje: ['1/2024', '1/2010'] })];
    expect([2024, 2025, 2026].map((y) => koeficientSkupiny(pred, y, 'st_a'))).toEqual([1, 1.5, 0.5]);
  });
  it('číslo usnesení není číslo rušené vyhlášky', () => {
    expect(parseOzv('Zrušuje se obecně závazná vyhláška obce ze dne 30.5.2024, usnesení č.19/16VZ. Místní koeficient pro obec ve výši 2.').zrusuje).toEqual([]);
  });
  it('„usn…“ uvnitř názvu obce nebrání čtení rušené vyhlášky; vlastní číslo vyhlášku neruší', () => {
    expect(parseOzv('Zrušuje se obecně závazná vyhláška obce Dolní Brusnice č. 1/2010. Místní koeficient pro obec ve výši 2.').zrusuje).toEqual(['1/2010']);
    const pred = [v('14/2019', '2020-01-01', undefined, { obec: 1.5, zrusuje: ['14/2019'] })];
    expect(koeficientSkupiny(pred, 2024, 'st_c')).toBe(1.5);
  });
});

describe('místní koeficienty z přehledu Finanční správy (2019–2024)', () => {
  const v = (cislo: string, ucinnostOd: string, zverejneno: string | undefined, koef: Partial<OzvPredpis['koeficienty'] & object> | null): OzvPredpis => ({
    cislo, nazev: 'o stanovení místního koeficientu', url: '', ucinnostOd, zverejneno, platnost: 'Platné', soubor: null,
    koeficienty: koef && { koefVelikosti: null, obec: null, skupiny: {}, zrusuje: [], varovani: [], ...koef },
  });
  const fs = (roky: FsKoeficienty['roky']): FsKoeficienty => ({ od: 2019, do: 2024, roky });
  it('do 2024 podle přehledu, od 2025 podle vyhlášek (Dřínov)', () => {
    const pred = [v('3/2021', '2022-01-01', '2022-08-23', { obec: 3 }), v('2/2024', '2025-01-01', '2024-09-12', { obec: 3, skupiny: { st_b: 4.5, st_e: 4.5 }, zrusuje: ['3/2021'] })];
    const k15 = ['st_b', 'st_c', 'st_d', 'st_e', 'st_f'];
    const f = fs({ 2021: { o: 2, k15 }, 2022: { o: 3, k15 }, 2023: { o: 3, k15 }, 2024: { o: 3, k15 } });
    expect([2021, 2022, 2024, 2025].map((y) => koeficientSkupiny(pred, y, 'st_a', 'Dřínov', f))).toEqual([2, 3, 3, 3]);
    // Do 2024 koeficient 1,5 (§ 11 odst. 3 písm. b) × místní 3 = 4,5, od 2025 skupina 4,5 z vyhlášky.
    expect([2024, 2025].map((y) => koeficientSkupiny(pred, y, 'st_e', 'Dřínov', f))).toEqual([4.5, 4.5]);
    expect(koeficientSkupiny(pred, 2024, 'po_a', 'Dřínov', f)).toBe(1);
  });
  it('skupiny z registru a nová vyhláška jen pro některé skupiny bez rušení', () => {
    const f = fs({ 2024: { o: 3 } });
    const pred = [v('1/2024', '2025-01-01', '2024-06-01', { skupiny: { st_b: 5 } })];
    expect([2025, 2026].map((y) => koeficientSkupiny(pred, y, 'st_a', 'X', f))).toEqual([3, 3]);
    expect(koeficientSkupiny(pred, 2025, 'st_b', 'X', f)).toBe(5);
    const g = fs({ 2025: { o: 2, sk: { st_b: 4 } } });
    expect([koeficientSkupiny([], 2025, 'st_b', 'X', { ...g, do: 2025 }), koeficientSkupiny([], 2025, 'po_g', 'X', { ...g, do: 2025 }), koeficientSkupiny([], 2025, 'po_c', 'X', { ...g, do: 2025 })]).toEqual([4, 1, 2]);
  });
  it('stará vyhláška mimo Sbírku platí podle přehledu, dokud ji nenahradí nová', () => {
    const f = fs({ 2024: { o: 2 } });
    expect([2024, 2025, 2028].map((y) => koeficientSkupiny([], y, 'st_a', 'X', f))).toEqual([2, 2, 2]);
    const pred = [v('1/2025', '2026-01-01', '2025-06-01', { obec: 3, zrusuje: ['1/2008'] })];
    expect([2025, 2026].map((y) => koeficientSkupiny(pred, y, 'st_a', 'X', f))).toEqual([2, 3]);
  });
  it('nečitelná vyhláška z doby přehledu: její koeficient zná přehled', () => {
    const pred = [v('1/2019', '2020-01-01', '2024-11-26', null)];
    const f = fs({ 2020: { o: 2 }, 2024: { o: 2 } });
    expect([2019, 2020, 2025, 2027].map((y) => koeficientSkupiny(pred, y, 'st_a', 'X', f))).toEqual([1, 2, 2, 2]);
  });
  it('koeficient pro k. ú. se jménem obce', () => {
    const f = fs({ 2024: { ku: { Kuchař: 3, 'Vysoký Újezd u Berouna': 5 } } });
    expect(koeficientSkupiny([], 2024, 'st_a', 'Vysoký Újezd', f)).toBe(5);
  });
});
