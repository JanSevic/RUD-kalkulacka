import { describe, expect, it } from 'vitest';
import { KRIZE, krizovyTest, popisPrubehu } from '../src/core/krize';
import { vypocet } from '../src/core/vyhled';
import { vychoziVstupy } from '../src/core/vstupy';
import { drinov, spolecna } from './helpers';

describe('krizový test', () => {
  const v = vychoziVstupy(drinov);
  const r = vypocet(spolecna, drinov, v);
  const [k2009, k2020] = KRIZE;
  const celkem = (t: ReturnType<typeof krizovyTest>) => t!.roky.reduce((s, q) => s + q.pokles, 0);
  it('roky od krize do konce výhledu; příjmy nižší a stav účtů nižší; 2009 hůř než 2020', () => {
    const t = krizovyTest(spolecna, drinov, v, r, k2009)!;
    const t2 = krizovyTest(spolecna, drinov, v, r, k2020)!;
    expect(t.rok).toBe(r.prvniRok + 1);
    expect(t.roky.map((q) => q.rok)).toEqual(r.bilance.filter((b) => b.rok >= t.rok).map((b) => b.rok));
    expect(t2.roky[0].pokles).toBeGreaterThan(0);
    expect(celkem(t)).toBeGreaterThan(celkem(t2));
    expect(t2.roky.at(-1)!.stav!).toBeLessThan(r.bilance.at(-1)!.stavUctu!);
    // Saldo = příjmy − výdaje; v roce krize nižší přesně o výpadek příjmů (výdaje beze změny).
    const b = r.bilance.find((x) => x.rok === t.rok)!;
    expect(t.roky[0].saldo).toBeCloseTo(b.saldo - t.roky[0].pokles, 6);
  });
  it('po krizi 2020 se příjmy vrátí na výhled: delší horizont výpadek nezvětší', () => {
    const delsi = { ...v, horizont: v.horizont + 2 };
    const rd = vypocet(spolecna, drinov, delsi);
    const a = krizovyTest(spolecna, drinov, v, r, k2020)!;
    const b = krizovyTest(spolecna, drinov, delsi, rd, k2020)!;
    expect(celkem(b)).toBeCloseTo(celkem(a), 0);
    expect(b.roky.at(-1)!.pokles).toBeCloseTo(0, 0);
  });
  it('popis průběhu', () => {
    expect(popisPrubehu(k2009)).toBe('−13,5 %, pak +4,4 % a +0,4 %, dál růst podle predikce MF z nižší úrovně');
    expect(popisPrubehu(k2020)).toBe('−6,1 %, další rok zpět na predikci MF');
  });
});
