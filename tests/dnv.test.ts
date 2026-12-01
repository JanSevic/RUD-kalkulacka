import { describe, expect, it } from 'vitest';
import { inflacniKoeficienty, vypocetDnv } from '../src/core/dnv';
import { drinov, excelVstupy, spolecna } from './helpers';

const domy: Record<number, number> = { 2026: 0, 2027: 0, 2028: 2, 2029: 7, 2030: 13 }; // Vysledek!G30:K30

function run(over = {}, dumOver = {}) {
  return vypocetDnv({
    dnv: drinov.dnv!,
    monitor: drinov.monitor,
    zakon: spolecna.zakon,
    makro: spolecna.makro,
    vstupy: { ...excelVstupy(over), dnvDum: dumOver },
    od: 2026,
    domyKumul: (y) => domy[y],
  });
}

describe('DNV – detailní výpočet', () => {
  it('v režimu „jako Excel“ (inflační koef. 1,0, dům 700 Kč × k) dává hodnoty Excelu ±1 Kč', () => {
    // Excel (Detailní): 1 582 712 × Σ podíl/k25 × k(t) + domy × 700 × k_obytné(t)
    const r = run({ dnvInflacniKoef: false }, { zastavenaPlocha: 700 / (3.5 * 1.4), zahrada: 0 });
    // 2026 = koeficienty OZV 2/2024 (index 1); od 2027 OZV 2/2026: Σ podíl/k25 × k27 = 0,953705…; dům 700 × 3,5.
    const excel = [2026, 2027, 2028, 2029, 2030].map((y) => (y === 2026 ? 1582712 : 1582712 * 0.9537055555555556 + domy[y] * 2450));
    r.roky.forEach((x, i) => expect(Math.abs(x.celkem - excel[i])).toBeLessThan(1));
    // Excel má výnos 2025 zaokrouhlený na 1 582 712 Kč, Monitor 1 582 712,38 Kč → rozdíl < 0,4 Kč.
    expect(r.vynosVychozi).toBeCloseTo(1582712.38, 2);
  });

  it('daň z nového domu podle zákona: 130 m² × 3,50 × 1,4 × k + zahrada 600 m² × 7,59 × 1,35 %', () => {
    const r = run();
    expect(r.roky[0].danDomu).toBeCloseTo(130 * 3.5 * 1.4 * 3.0 + 600 * 7.59 * 0.0135, 9); // 1 972,49
    expect(r.roky[1].danDomu).toBeCloseTo(130 * 3.5 * 1.4 * 3.5 + 600 * 7.59 * 0.0135, 9); // 2 290,99
  });

  it('inflační koeficient: 2025–2027 = 1,0 (květen 2026 = 107,1 % května 2023), 2028 = 1,1 podle predikce CPI', () => {
    const inf = inflacniKoeficienty(spolecna.makro, spolecna.zakon, 2025, 2032);
    expect(inf[2025].koef).toBe(1.0);
    expect(inf[2026].koef).toBe(1.0);
    expect(inf[2027].koef).toBe(1.0);
    expect(inf[2027].odhadIndexu).toBe(false);
    expect(inf[2027].relativne).toBeCloseTo(102.0 / 95.2, 9);
    expect(inf[2028].koef).toBe(1.1);
    expect(inf[2028].odhadIndexu).toBe(true);
    expect(inf[2028].nejiste).toBe(true); // 110,46 % – blízko hranice 110 %
    for (let y = 2026; y <= 2032; y++) expect(inf[y].koef).toBeGreaterThanOrEqual(inf[y - 1].koef);
  });

  it('inflační koeficient se nevztahuje na zemědělské pozemky (orná, zahrady, TTP)', () => {
    const r = run();
    const y2028 = r.roky.find((x) => x.rok === 2028)!;
    const zem = y2028.skupiny.filter((s) => ['po_a', 'po_b'].includes(s.id));
    const nezem = y2028.skupiny.filter((s) => !['po_a', 'po_b'].includes(s.id));
    zem.forEach((s) => expect(s.inf).toBe(1));
    nezem.forEach((s) => expect(s.inf).toBeCloseTo(1.1, 12));
  });

  it('dolní odhad: leden–říjen 2026 je o 3,06 % pod loňskem', () => {
    const r = run({ dnvDolniOdhad: true });
    expect(r.ytd!.letos).toBeCloseTo(1165739, 0);
    expect(r.ytd!.loni).toBeCloseTo(1202524, 0);
    expect(r.ytd!.pomer).toBeCloseTo(0.9694, 4);
    expect(r.dolniOdhadPouzit).toBe(true);
    expect(r.roky[0].celkem).toBeCloseTo(1582712 * r.ytd!.pomer, 0);
  });
});

describe('parametry nového domu', () => {
  it('vymazané pole (null) znamená 0, nečíselná hodnota se ignoruje – nikdy NaN', async () => {
    const { vypocet } = await import('../src/core/vyhled');
    const { vychoziVstupy } = await import('./../src/core/vstupy');
    const { spolecna, drinov } = await import('./helpers');
    const v0 = { ...vychoziVstupy(drinov), domyDokoncene: { 2026: 5 } };
    const zaklad = vypocet(spolecna, drinov, v0);
    // Nečíselná hodnota (undefined) = výchozí.
    const r1 = vypocet(spolecna, drinov, { ...v0, dnvDum: { zastavenaPlocha: undefined } });
    expect(r1.dnv!.roky.map((x) => x.celkem)).toEqual(zaklad.dnv!.roky.map((x) => x.celkem));
    // Vymazaná plocha (null) = 0 m²: daň ze stavby nového domu je 0, zahrada zůstává.
    const r2 = vypocet(spolecna, drinov, { ...v0, dnvDum: { zastavenaPlocha: null as unknown as number } });
    for (const x of r2.dnv!.roky) {
      expect(x.danDomuStavba).toBe(0);
      expect(Number.isFinite(x.celkem)).toBe(true);
    }
    expect(r2.dnv!.roky.at(-1)!.danDomuZahrada).toBe(zaklad.dnv!.roky.at(-1)!.danDomuZahrada);
    // Vymazaný koeficient velikosti = 0 se chová stejně jako zadaná nula.
    const r3 = vypocet(spolecna, drinov, { ...v0, dnvDum: { koefVelikosti: null as unknown as number } });
    const r4 = vypocet(spolecna, drinov, { ...v0, dnvDum: { koefVelikosti: 0 } });
    expect(r3.dnv!.roky.map((x) => x.celkem)).toEqual(r4.dnv!.roky.map((x) => x.celkem));
  });
});
