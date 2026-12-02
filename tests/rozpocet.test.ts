import { describe, expect, it } from 'vitest';
import { vypocet } from '../src/core/vyhled';
import { DOBIHAJICI, vypocetRozpoctu } from '../src/core/rozpocet';
import { vychoziVstupy } from '../src/core/vstupy';
import { zaokrouhlenyVykaz } from '../src/core/vykaz';
import { drinov, drinovPlne, spolecna, spolecnaPlna } from './helpers';
import { keStavu } from '../src/core/stav';

const o2025 = drinov.monitor.obdobi['2025-12'];
const tridy = (part: 'p' | 'v' | 'f', pref: string) =>
  Object.entries(o2025[part]).filter(([k]) => k.startsWith(pref)).reduce((s, [, v]) => s + v[0], 0);

describe('Monitor – Dřínov 2025 sedí na korunu', () => {
  it('třídy 1–6 z položek = souhrnné ukazatele Monitoru (nezávislý výpočet MF)', () => {
    const u = o2025.u;
    expect(tridy('p', '1')).toBeCloseTo(u.danove_prijmy_kons, 2);
    expect(tridy('p', '2')).toBeCloseTo(u.nedanove_prijmy_kons, 2);
    expect(tridy('p', '3')).toBeCloseTo(u.kapitalove_prijmy_kons, 2);
    expect(tridy('p', '4')).toBeCloseTo(u.prijate_transfery_kons, 2);
    expect(tridy('v', '5')).toBeCloseTo(u.bezne_vydaje_kons, 2);
    expect(tridy('v', '6')).toBeCloseTo(u.kapitalove_vydaje_kons, 2);
  });
  it('příjmy celkem 34 054 698,29 Kč; příjmy − výdaje + financování = 0', () => {
    const P = tridy('p', '');
    const V = tridy('v', '');
    const F = tridy('f', '8');
    expect(P).toBeCloseTo(34054698.29, 2);
    expect(V).toBeCloseTo(21011025.5, 2);
    expect(P - V + F).toBeCloseTo(0, 2);
  });
  it('sdílené daně 2022–2025 = Excel (Overeni!C4:F4) po zaokrouhlení', () => {
    const s = (k: string) => ['1111', '1112', '1113', '1121', '1211'].reduce((a, c) => a + (drinov.monitor.obdobi[k].p[c]?.[0] ?? 0), 0);
    expect([2022, 2023, 2024, 2025].map((y) => Math.round(s(`${y}-12`)))).toEqual([7187897, 8410271, 8512533, 8759226]);
    expect(Math.round(s('2026-10'))).toBe(8566027);
  });
});

describe('rozpočtový výhled Dřínova', () => {
  // Výchozí hodnota nových domů je 0 (vyplňuje obec); test počítá s domy referenčního Excelu.
  const v = { ...vychoziVstupy(drinov), domyDokoncene: { 2027: 2, 2028: 5, 2029: 6, 2030: 4 } };
  const r = vypocet(spolecna, drinov, v);
  const f = r.rozpocet.financovani;

  it('výchozí bod = očekávaná skutečnost 2026: leden–říjen + medián zbytku roku 2022–2025 × růst třídy', () => {
    expect(r.rozpocet.rokZakladu).toBe(2026);
    const p = (k: string) => r.rozpocet.polozky.find((q) => q.kod === k)!;
    // 2119: 0 / 0 / 8 960 / 29 567, letos do října 217 Kč a po říjnu v žádném roce nic nepřišlo.
    expect(p('2119').zbytekRoku).toBe(0);
    expect(p('2119').ocekavano).toBeCloseTo(216.59, 2);
    expect(p('2119').zaklad).toBeCloseTo(216.59, 2);
    // Zbytek roku = medián (celý rok − leden–říjen) × růst třídy (leden–říjen 2026 / leden–říjen roku y, 0,5–2).
    const P = r.rozpocet.polozky;
    const ytd = (t: string, y: number | null) => P.filter((q) => q.trida === t).reduce((a, q) => a + (y == null ? q.letosSkutecnost ?? 0 : q.obdobneLoni[y]), 0);
    const rust = (t: string, y: number) => (ytd(t, null) > 0 && ytd(t, y) > 0 ? Math.min(2, Math.max(0.5, ytd(t, null) / ytd(t, y))) : 1);
    expect(rust('5', 2022)).toBeGreaterThan(1); // běžné výdaje od roku 2022 rostly
    for (const q of P) {
      const z = [2022, 2023, 2024, 2025].map((y) => (q.historie[y] - q.obdobneLoni[y]) * rust(q.trida, y)).sort((a, b) => a - b);
      // Dobíhající položky (zrušené daně, daň z hazardu za období do 2023): zbytek roku 0.
      expect(q.zbytekRoku).toBeCloseTo(DOBIHAJICI.has(q.kod) ? 0 : (z[1] + z[2]) / 2, 6);
      expect(q.ocekavano).toBeCloseTo((q.letosSkutecnost ?? 0) + q.zbytekRoku!, 6);
    }
  });

  it('jednorázové výkyvy jen u tříd 3 a 4 (skok nad 1,5× medián, bez prahu): 3111, 4116, 4213, 4216, 4222; MŠ 5331 a 5163 ne', () => {
    const j = r.rozpocet.polozky.filter((p) => p.jednorazova).map((p) => p.kod);
    expect(j.sort()).toEqual(['3111', '4116', '4213', '4216', '4222']);
    expect(r.rozpocet.polozky.find((q) => q.kod === '4213')!.zaklad).toBe(0); // do výhledu medián let
  });

  it('ruční volba: označit 2119 jako jednorázovou, vyřadit 4213 z jednorázových', () => {
    const s = vypocet(spolecna, drinov, { ...v, jednorazovePridane: ['2119'], jednorazoveVypnute: ['4213'] });
    const p = (k: string) => s.rozpocet.polozky.find((q) => q.kod === k)!;
    expect(p('2119').jednorazova).toBe(true);
    expect(p('2119').zaklad).toBe(4480); // medián 0 / 0 / 8 960 / 29 567
    expect(p('4213').jednorazova).toBe(false);
    expect(p('4213').zaklad).toBeCloseTo(p('4213').ocekavano!, 6);
  });

  it('pravidelná splátka = max(medián 902 256 Kč, 5 % dluhu), dluh se nikdy nepřečerpá, bez upozornění na úvěr', () => {
    expect(r.upozorneni.some((u) => /úvěr/i.test(u.text))).toBe(false);
    expect(f.medianSplatek).toBe(902256);
    expect(f.dluhPocatek).toBeCloseTo(21386809.78, 2);
    expect(f.splatky[2026]).toBeCloseTo(0.05 * 21386809.78, 2);
    expect(f.splatky[2027]).toBeCloseTo(0.05 * (21386809.78 - 0.05 * 21386809.78), 2);
    for (const y of r.rozpocet.roky) expect(f.splatky[y]).toBeGreaterThanOrEqual(902256 - 1e-6);
    expect(f.poHorizontu.splacenoVRoce).toBeGreaterThan(2030);
  });

  it('výkaz: 8115 vyrovná přebytek uložením na účet, rozdíl = 0, stav účtů roste', () => {
    let bu = f.stavUctuPocatek!;
    for (const b of r.bilance) {
      expect(b.prijmy).toBeCloseTo(b.sdilene + b.dnv + b.ostatniDanove + b.trida2 + b.trida3 + b.trida4, 6);
      expect(b.zmenaStavuUctu).toBeCloseTo(-(b.saldo + b.noveUvery - b.splatky), 6);
      expect(b.rozdil).toBeCloseTo(0, 6);
      bu -= b.zmenaStavuUctu;
      expect(b.stavUctu).toBeCloseTo(bu, 6);
    }
    // 2026: saldo očekávané skutečnosti − splátka 1 069 340 se uloží (Monitor 1–10/2026: saldo 4,49 mil.); bez
    // fiktivního zbytku roku dobíhající daně z hazardu 1381 (6 923 Kč).
    expect(r.bilance[0].zmenaStavuUctu).toBeCloseTo(-4113149, 0);
    // Stav účtů obce bez příspěvkových organizací: k 31. 12. 2025 = 1 242 517,93 Kč (231 + 261 z rozvahy).
    expect(f.stavUctuPocatek).toBeCloseTo(1242517.93, 2);
    // Bez dobíhající daně z hazardu 1381; ostatní daňové a nedaňové příjmy rostou s inflací, běžné výdaje
    // navíc o korekci 3 % ročně.
    expect(r.bilance.at(-1)!.stavUctu).toBeCloseTo(10126215, 0);
  });

  it('schodek se kryje ze zůstatku jen do jeho výše, zbytek ukáže rozdíl (chybí)', () => {
    const s = vypocet(spolecna, drinov, { ...v, akce: [{ nazev: 'Chodník', rok: 2027, castka: 12_000_000 }], dotace: [{ nazev: 'Chodník', rok: 2027, castka: 1_000_000 }] });
    const b27 = s.bilance.find((b) => b.rok === 2027)!;
    const b26 = s.bilance.find((b) => b.rok === 2026)!;
    expect(b27.kapitalove).toBe(12_000_000);
    expect(b27.trida4).toBeCloseTo(r.bilance[1].trida4 + 1_000_000, 6);
    expect(b27.zmenaStavuUctu).toBeCloseTo(b26.stavUctu!, 6); // zapojí celý zůstatek
    expect(b27.stavUctu).toBeCloseTo(0, 6);
    expect(b27.rozdil).toBeLessThan(0);
    expect(b27.rozdil).toBeCloseTo(b27.saldo - b27.splatky + b27.zmenaStavuUctu, 6);
    expect(s.upozorneni.some((u) => u.text.startsWith('Prostředky na účtech nestačí') && u.text.includes('2027: '))).toBe(true);
    // Úvěr 5 mil. schodek pokryje
    const u = vypocet(spolecna, drinov, { ...v, akce: [{ nazev: 'Chodník', rok: 2027, castka: 12_000_000 }], dotace: [{ nazev: 'Chodník', rok: 2027, castka: 1_000_000 }], noveUvery: { 2027: 5_000_000 } });
    expect(u.bilance.find((b) => b.rok === 2027)!.rozdil).toBeCloseTo(0, 6);
  });

  it('zaokrouhlený výkaz (100 tis.) dává rozdíl 0 a součty sedí', () => {
    for (const b of r.bilance) {
      const z = zaokrouhlenyVykaz(b, '100tis');
      expect(z.rozdil).toBe(0);
      expect(z.prijmy).toBe(z.trida1! + z.trida2! + z.trida3! + z.trida4!);
      expect(z.financovani).toBe(z.noveUvery! + z.splatky! + z.zmenaStavuUctu!);
      for (const k of ['trida1', 'bezne', 'splatky'] as const) expect(Math.abs(z[k]! % 100)).toBe(0);
    }
    // 2027: saldo ze zaokrouhlených řádků (daňové příjmy = součet podřádků) 1 900 − 1 000 splátky
    expect(zaokrouhlenyVykaz(r.bilance[1], '100tis').zmenaStavuUctu).toBe(-900);
    for (const b of r.bilance) {
      const z = zaokrouhlenyVykaz(b, '100tis');
      expect(z.trida1).toBe(z.sdilene! + z.dnv! + z.ostatniDanove!);
    }
  });

  it('běžné výdaje: platy × růst mezd, ostatní × CPI od výchozího bodu 2026 (predikce MF listopad 2026)', () => {
    expect(r.rozpocet.indexMzdy[2026]).toBe(1);
    expect(r.rozpocet.indexMzdy[2027]).toBeCloseTo(1.063, 12);
    expect(r.rozpocet.indexCeny[2028]).toBeCloseTo(1.031 * 1.024, 12);
    expect(r.rozpocet.bezne[2026]).toBeCloseTo(r.rozpocet.beznePlaty[2026] + r.rozpocet.bezneOstatni[2026], 6);
  });

  it('průběžná kontrola 1–10/2026 a upozornění na velký rozdíl proti schválenému rozpočtu', () => {
    expect(r.prubezna!.pomer).toBeGreaterThan(0.98);
    expect(r.prubezna!.pomer).toBeLessThan(1.02);
    const s = vypocet(spolecna, drinov, { ...v, schvalenyRozpocet: { '1': 20_000_000 } });
    expect(s.srovnaniSchvaleny[0].velky).toBe(true);
    expect(s.upozorneni.some((u) => u.text.startsWith('Třída 1'))).toBe(true);
  });
});

describe('výchozí vstupy', () => {
  it('nové domy jsou ve výchozím stavu 0 u všech obcí (vyplňuje obec)', () => {
    expect(vychoziVstupy(drinov).domyDokoncene).toEqual({});
  });
});

describe('financování: dluh z rozvahy a splátky (syntetická data)', () => {
  // Čtyři celé roky; dluh 1 mil. Kč v rozvaze. Bez/s čerpáním a splátkami úvěrů, s chybějící rozvahou.
  const obdobi = (f: Record<string, [number, number, number]>, u: Record<string, number> = { dluh: 1e6, stav_bu: 5e5 }) => ({ p: { '1111': [1e6, 0, 0] as [number, number, number] }, v: { '5169': [8e5, 0, 0] as [number, number, number] }, f, u });
  const monitor = (o: Record<string, ReturnType<typeof obdobi>>) => ({ ico: 'x', nazev: 'x', zdroj: { nazev: 'test', url: '', datum: '' }, obdobi: o });
  const v = { ...vychoziVstupy(drinov), horizont: 2030 };
  const roky = ['2022-12', '2023-12', '2024-12', '2025-12'];

  it('dluh bez úvěrů v historii (jiné závazky) se nesplácí; nový úvěr se splácí jen sám', () => {
    const m = monitor(Object.fromEntries(roky.map((k) => [k, obdobi({})])));
    const r = vypocetRozpoctu({ monitor: m, makro: spolecna.makro, vstupy: v });
    expect(r.financovani.ostatniZavazky).toBe(1e6);
    expect(Object.values(r.financovani.splatky).every((x) => x === 0)).toBe(true);
    const r2 = vypocetRozpoctu({ monitor: m, makro: spolecna.makro, vstupy: { ...v, noveUvery: { 2028: 2e5 } } });
    expect(r2.financovani.splatky[2027]).toBe(0);
    expect(r2.financovani.splatky[2029]).toBeCloseTo(0.05 * 2e5, 6);
  });

  it('úvěry v historii: 5 % / medián; po horizontu splaceno (nejdéle 20 let)', () => {
    const m = monitor(Object.fromEntries(roky.map((k) => [k, obdobi({ '8124': [-5e4, 0, 0] })])));
    const r = vypocetRozpoctu({ monitor: m, makro: spolecna.makro, vstupy: v });
    expect(r.financovani.ostatniZavazky).toBe(0);
    expect(r.financovani.splatky[2026]).toBe(5e4);
    expect(r.financovani.poHorizontu.splacenoVRoce).not.toBeNull();
    expect(r.financovani.poHorizontu.splacenoVRoce! - 2030).toBeLessThanOrEqual(20);
  });

  it('chybí-li rozvaha posledního roku, dluh a stav účtů se dopočtou z předchozí a financování', () => {
    const o = Object.fromEntries(roky.map((k) => [k, obdobi({ '8124': [-1e5, 0, 0], '8115': [5e4, 0, 0] })]));
    o['2025-12'] = obdobi({ '8124': [-1e5, 0, 0], '8115': [5e4, 0, 0] }, {});
    const r = vypocetRozpoctu({ monitor: monitor(o), makro: spolecna.makro, vstupy: v });
    expect(r.financovani.rozvahaRok).toBe(2024);
    expect(r.financovani.dluhPocatek).toBe(9e5);
    expect(r.financovani.stavUctuPocatek).toBe(4.5e5);
  });
});

describe('daň z nemovitých věcí: nové domy od února do srpna (kontrola A)', () => {
  it('dům dokončený v roce vyhlášky − 1 se nepřičte k základu, který ho už obsahuje', () => {
    const d = keStavu(spolecnaPlna, drinovPlne, { rok: 2026, mesic: 3 });
    const B = d.obec.vychoziVyhlaska.rok;
    const bez = vypocet(d.sp, d.obec, vychoziVstupy(d.obec));
    const s = vypocet(d.sp, d.obec, { ...vychoziVstupy(d.obec), domyDokoncene: { [B - 1]: 10 } });
    expect(bez.dnv!.vychoziRok).toBeGreaterThan(B - 1);
    expect(s.dnv!.roky.map((x) => x.celkem)).toEqual(bez.dnv!.roky.map((x) => x.celkem));
  });
});
