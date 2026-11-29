import { describe, expect, it } from 'vitest';
import { vypocet } from '../src/core/vyhled';
import { vychoziVstupy } from '../src/core/vstupy';
import { drinov, spolecna } from './helpers';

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
  const v = vychoziVstupy(drinov);
  const r = vypocet(spolecna, drinov, v);
  const f = r.rozpocet.financovani;

  it('jednorázové výkyvy: dotace 4116/4213/4216, prodej 3129 a výdaj 5339 ano; nová MŠ (5331) ne', () => {
    const j = r.rozpocet.polozky.filter((p) => p.jednorazova).map((p) => p.kod);
    for (const k of ['3129', '4116', '4213', '4216', '5339']) expect(j).toContain(k);
    expect(j).not.toContain('5331'); // příspěvek MŠ – potvrzen schváleným rozpočtem 2026
    expect(j).not.toContain('5163');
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

  it('bilance: zbývá dorovnat = příjmy − výdaje + financování a nic se neschovává', () => {
    for (const b of r.bilance) {
      expect(b.prijmy).toBeCloseTo(b.sdilene + b.dnv + b.ostatniDanove + b.trida2 + b.trida3 + b.trida4, 6);
      expect(b.zbyvaDorovnat).toBeCloseTo(b.prijmy - b.vydaje + b.noveUvery - b.splatky + b.zapojeni, 6);
    }
    const s = vypocet(spolecna, drinov, { ...v, kapitalove: { 2027: 5_000_000 } });
    const b27 = s.bilance.find((b) => b.rok === 2027)!;
    const a27 = r.bilance.find((b) => b.rok === 2027)!;
    expect(b27.zbyvaDorovnat).toBeCloseTo(a27.zbyvaDorovnat - 5_000_000, 6);
  });

  it('běžné výdaje: platy × růst mezd, ostatní × CPI (predikce MF listopad 2026)', () => {
    expect(r.rozpocet.indexMzdy[2026]).toBeCloseTo(1.064, 12);
    expect(r.rozpocet.indexCeny[2027]).toBeCloseTo(1.021 * 1.031, 12);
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
