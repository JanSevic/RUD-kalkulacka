import { describe, expect, it } from 'vitest';
import { parsujSdeleni } from '../scripts/inflacni-koef';
import { zakonKDatu } from '../src/core/stav';
import { spolecna } from './helpers';

describe('inflační koeficient (§ 11f)', () => {
  it('sdělení MF: rok a hodnota z textu', () => {
    expect(parsujSdeleni('Sdělení Ministerstva financí o výši inflačního koeficientu pro zdaňovací období roku 2028. Inflační koeficient platný ve zdaňovacím období roku 2028 činí 1,1.')).toEqual({ rok: 2028, koef: 1.1 });
    expect(parsujSdeleni('Sdělení o něčem jiném')).toBeNull();
  });
  it('paměť: koeficient roku Y je známý až od zveřejnění indexu za květen Y − 1', () => {
    const z = { ...spolecna.zakon, dnv: { ...spolecna.zakon.dnv, inflacniKoef: { znamy: { 2025: 1, 2026: 1, 2027: 1 } } } };
    expect(Object.keys(zakonKDatu(z, '2026-03-31').dnv.inflacniKoef.znamy)).toEqual(['2025', '2026']);
    expect(Object.keys(zakonKDatu(z, '2026-06-30').dnv.inflacniKoef.znamy)).toEqual(['2025', '2026', '2027']);
  });
});
