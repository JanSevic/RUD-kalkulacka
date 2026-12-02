import { describe, expect, it } from 'vitest';
import { KRIZE, krizovyTest, popisPrubehu } from '../src/core/krize';
import { vypocet } from '../src/core/vyhled';
import { vychoziVstupy } from '../src/core/vstupy';
import { drinov, spolecna } from './helpers';

describe('krizový test', () => {
  const v = vychoziVstupy(drinov);
  const r = vypocet(spolecna, drinov, v);
  const [k2009, k2020] = KRIZE;
  it('krize v rozpočtovém roce snižuje příjmy a prostředky na účtech; 2009 hůř než 2020', () => {
    const t = krizovyTest(spolecna, drinov, v, r, k2009)!;
    const t2 = krizovyTest(spolecna, drinov, v, r, k2020)!;
    expect(t.rok).toBe(r.prvniRok + 1);
    expect(t2.vypadek).toBeGreaterThan(0);
    expect(t.vypadek).toBeGreaterThan(t2.vypadek);
    expect(t2.stavKonec!).toBeLessThan(r.bilance.at(-1)!.stavUctu!);
  });
  it('po krizi 2020 se příjmy vrátí na výhled: delší horizont výpadek nezvětší', () => {
    const delsi = { ...v, horizont: v.horizont + 2 };
    const rd = vypocet(spolecna, drinov, delsi);
    const a = krizovyTest(spolecna, drinov, v, r, k2020)!;
    const b = krizovyTest(spolecna, drinov, delsi, rd, k2020)!;
    expect(b.vypadek).toBeCloseTo(a.vypadek, 0);
  });
  it('popis průběhu', () => {
    expect(popisPrubehu(k2009)).toBe('−13,5 %, pak +4,4 % a +0,4 %, dál růst podle predikce MF z nižší úrovně');
    expect(popisPrubehu(k2020)).toBe('−6,1 %, další rok zpět na predikci MF');
  });
});
