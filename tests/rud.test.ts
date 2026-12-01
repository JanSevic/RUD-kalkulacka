// Testovací orákulum: referenční Excel kalkulacka_RUD.xlsx (v0.5) pro Dřínov.
// Hodnoty níže jsou uložené výsledky Excelu (list Vysledek a Overeni), ne opsané z kódu.
import { describe, expect, it } from 'vitest';
import { nasobekPP, prepocetZaku, vypocetRud } from '../src/core/rud';
import { drinov, EXCEL_SKUTECNOST, excelVstupy, spolecna } from './helpers';

const ctx = (over = {}, skutecnost?: Record<number, number>) => ({
  zakon: spolecna.zakon,
  predikce: spolecna.predikce,
  obec: drinov,
  vstupy: excelVstupy(over),
  skutecnostPrepis: skutecnost,
});

// Vysledek!G5:K8
const EXCEL = {
  dph: [5267319.01099228, 5367749.98961628, 5693797.54948845, 6091914.83712053, 6545404.9569582],
  dpfo: [2601085.74243507, 2684265.48644491, 2899937.45583728, 3181806.20981678, 3505607.63660231],
  dppo: [2810555.94410722, 2710606.81746559, 2956083.26495328, 3272653.56102487, 3638432.31558559],
  celkem: [10678960.6975346, 10762622.2935268, 11549818.270279, 12546374.6079622, 13689444.9091461],
  procento: [3.065e-05, 2.95766814418257e-05, 2.98808830420808e-05, 3.06413870427184e-05, 3.15539918434837e-05],
  obyv: [515, 515, 521, 536, 554],
  pp: [547.55, 547.55, 553.97, 570.02, 589.28],
  domy: [0, 0, 2, 7, 13],
  natDph: [665.5, 702.8, 737.9, 769.9, 803.287721913539],
  natDpfo: [322.9, 345.1, 369.1, 395.1, 422.931481983202],
  natDppo: [355.1, 354.9, 383.1, 413.6, 446.528217175672],
};

describe('Dřínov – shoda s referenčním Excelem (±1 Kč)', () => {
  const r = vypocetRud(ctx({}, EXCEL_SKUTECNOST));

  it('sdílené daně 2026–2030 = 10 678 961 / 10 762 622 / 11 549 818 / 12 546 375 / 13 689 445', () => {
    expect(r.roky.map((x) => Math.round(x.celkem))).toEqual([10678961, 10762622, 11549818, 12546375, 13689445]);
    r.roky.forEach((x, i) => {
      expect(Math.abs(x.celkem - EXCEL.celkem[i])).toBeLessThan(1);
      expect(Math.abs(x.dph - EXCEL.dph[i])).toBeLessThan(1);
      expect(Math.abs(x.dpfo - EXCEL.dpfo[i])).toBeLessThan(1);
      expect(Math.abs(x.dppo - EXCEL.dppo[i])).toBeLessThan(1);
    });
  });

  it('mezivýpočty (obyvatelé, přechody, domy, procento, celostátní výnosy)', () => {
    r.roky.forEach((x, i) => {
      expect(x.obyv).toBe(EXCEL.obyv[i]);
      expect(x.nasobekPP).toBeCloseTo(EXCEL.pp[i], 9);
      expect(x.domyKumul).toBe(EXCEL.domy[i]);
      expect(x.procento / EXCEL.procento[i] - 1).toBeLessThan(1e-9);
      expect(x.natDph).toBeCloseTo(EXCEL.natDph[i], 9);
      expect(x.natDpfo).toBeCloseTo(EXCEL.natDpfo[i], 9);
      expect(x.natDppo).toBeCloseTo(EXCEL.natDppo[i], 9);
    });
  });

  it('modelové procento 2026 = 0,0030653 % proti vyhlášce 0,003065 %', () => {
    expect(r.modelVychozi * 100).toBeCloseTo(0.0030653, 7);
    expect(r.modelVychozi).toBeCloseTo(3.06529537296165e-05, 12); // Vysledek!C35
    expect(Math.abs(r.odchylkaModelu)).toBeLessThan(0.0001);
    expect(r.zaciVychoziVypocet).toBe(28);
    expect(r.zaciVychoziVyhlaska).toBe(28);
  });

  it('kalibrace 0,99588; poměry 0,9901 / 0,9986 / 0,9995 / 0,9953', () => {
    expect(r.backtest.koeficient).toBeCloseTo(0.995883567574329, 12);
    expect(r.backtest.roky.map((x) => Number(x.pomer.toFixed(4)))).toEqual([0.9901, 0.9986, 0.9995, 0.9953]);
    expect(r.backtest.roky.map((x) => Math.round(x.model))).toEqual([7259622, 8421848, 8517036, 8800432]); // Overeni!C5:F5
  });

  it('historická procenta Dřínova ze zářijových vyhlášek', () => {
    expect(r.backtest.roky.map((x) => [x.rok, x.p9, x.p11])).toEqual([
      [2022, 0.002896, 0.000935], [2023, 0.002912, 0.000863], [2024, 0.002988, 0.000938], [2025, 0.00291, 0.001053],
    ]);
    expect(drinov.vyhlasky[2026].obec.p9).toBe(0.003065);
    expect(drinov.vyhlasky[2026].obec.p11).toBe(0.001107);
  });

  it('se skutečností přímo z Monitoru (haléře) se výsledek liší nejvýš o 1 Kč', () => {
    const m = vypocetRud(ctx());
    m.roky.forEach((x, i) => expect(Math.abs(x.celkem - EXCEL.celkem[i])).toBeLessThan(1));
  });

  it('DPFO se rozpadá na 1111/1112/1113 podle skutečnosti 2025 a součet sedí', () => {
    for (const x of r.roky) expect(Object.values(x.dpfoPolozky).reduce((a, b) => a + b, 0)).toBeCloseTo(x.dpfo, 6);
    expect(r.strukturaDpfo['1111']).toBeCloseTo(1596858.0 / 2057962.12, 3);
  });
});

describe('pravidla zákona a NV', () => {
  const z = spolecna.zakon;
  it('postupné přechody navazují na hranicích', () => {
    expect(nasobekPP(50, z)).toBe(50);
    expect(nasobekPP(2000, z)).toBeCloseTo(2136.5, 9);
    expect(nasobekPP(30000, z)).toBeCloseTo(34400.9, 6);
    expect(nasobekPP(515, z)).toBeCloseTo(547.55, 9);
  });
  it('zvýšení +10 jen pro 0 < počet ≤ 500 a jen do vyhlášky 2026', () => {
    expect(prepocetZaku(15, 0, 2026, z)).toBe(28);
    expect(prepocetZaku(15, 0, 2027, z)).toBe(18);
    expect(prepocetZaku(0, 0, 2026, z)).toBe(0);
    expect(prepocetZaku(300, 201, 2026, z)).toBe(300 * 1.2 + 201);
  });
  it('konzervativní scénář snižuje růst od prvního roku výhledu', () => {
    const mf = vypocetRud(ctx());
    const k = vypocetRud(ctx({ scenar: 'konzervativni' }));
    expect(k.roky[0].celkem).toBeCloseTo(mf.roky[0].celkem, 6);
    for (let i = 1; i < k.roky.length; i++) expect(k.roky[i].celkem).toBeLessThan(mf.roky[i].celkem);
  });
  it('přepočet ΣŽ po skončení +10 zvýší procento Dřínova od 2027 asi o 0,14 %', () => {
    const a = vypocetRud(ctx());
    const b = vypocetRud(ctx({ prepocetSumyZaku: true }));
    expect(b.roky[0].celkem).toBeCloseTo(a.roky[0].celkem, 6);
    const d = b.roky[1].celkem / a.roky[1].celkem - 1;
    expect(d).toBeGreaterThan(0.001);
    expect(d).toBeLessThan(0.002);
  });
  it('výchozí vyhláška už bez zvýšení +10: celostátní součet se neupravuje', () => {
    // Simulace: zvýšení skončilo před výchozí vyhláškou → přepínač nesmí odečítat.
    const z2 = { ...spolecna.zakon, zaci: { ...spolecna.zakon.zaci, posledniVyhlaskaSeZvysenim: drinov.vychoziVyhlaska.rok - 1 } };
    const a = vypocetRud({ ...ctx(), zakon: z2 });
    const b = vypocetRud({ ...ctx({ prepocetSumyZaku: true }), zakon: z2 });
    b.roky.forEach((x, i) => expect(x.celkem).toBeCloseTo(a.roky[i].celkem, 6));
  });
});
