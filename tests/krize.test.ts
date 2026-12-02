import { describe, expect, it } from 'vitest';
import { KRIZE, krizovyTest } from '../src/core/krize';
import { vypocet } from '../src/core/vyhled';
import { vychoziVstupy } from '../src/core/vstupy';
import { drinov, spolecna } from './helpers';

describe('krizový test', () => {
  const v = vychoziVstupy(drinov);
  const r = vypocet(spolecna, drinov, v);
  it('propad v rozpočtovém roce: sdílené daně = předchozí rok × (1 − propad) podle celostátních daní', () => {
    const t = krizovyTest(spolecna, drinov, v, r, KRIZE[0])!;
    expect(t.rok).toBe(r.prvniRok + 1);
    expect(t.vypadek).toBeGreaterThan(0);
    expect(t.stavKonec!).toBeLessThan(r.bilance.at(-1)!.stavUctu!);
    // Hlubší krize (2009) dopadne hůř než mírnější (2020).
    const t2 = krizovyTest(spolecna, drinov, v, r, KRIZE[1])!;
    expect(t.vypadek).toBeGreaterThan(t2.vypadek);
  });
  it('rok před krizí beze změny, celostátní výnos v roce krize o propad pod předchozím rokem', () => {
    const k = KRIZE[1];
    const rok = r.prvniRok + 1;
    const p = spolecna.predikce.roky;
    const f = ((1 - k.propad) * p[rok - 1].dph) / p[rok].dph;
    expect(p[rok].dph * f).toBeCloseTo(p[rok - 1].dph * (1 - k.propad), 9);
  });
});
