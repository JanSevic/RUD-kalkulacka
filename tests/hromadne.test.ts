// Hromadné testy etapy 2: vzorec procenta obce pro všechny obce z vyhlášky a zpětný test
// sdílených daní na 50 obcích různé velikosti (data: tests/data/zpetny-test.json).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadSpolecna, loadVyhlasky } from '../scripts/build-data';
import { backtest, modelProcenta, nasobekPP } from '../src/core/rud';
import type { MonitorObec, ObecData } from '../src/core/types';

const sp = loadSpolecna();
const z = sp.zakon;
const vyhlasky = loadVyhlasky();

describe('vzorec § 4 odst. 2 zákona 243/2000 pro všechny obce', () => {
  const v = vyhlasky.find((x) => x.cislo === '145/2026')!;
  const s = { vymera: v.uhrn.vymera, obyv: v.uhrn.obyv, zaci: v.uhrn.zaci, pp: v.sumPPostatni! };
  // Praha, Brno, Ostrava a Plzeň mají zvláštní režim (sl. 8 prázdný).
  const obce = v.obce.filter((o) => o.koefPP != null);

  it('vyhláška 145/2026 Sb.: 6 254 obcí, z toho 6 250 podle vzorce', () => {
    expect(v.obce).toHaveLength(6254);
    expect(obce).toHaveLength(6250);
  });

  it('model dává sloupec 9 u každé obce s přesností zaokrouhlení vyhlášky (6 desetinných míst v %)', () => {
    const odchylky = obce.map((o) => {
      const model = modelProcenta(o.vymera, o.obyv, o.zaci, nasobekPP(o.obyv, z), v.cpo!, s, z);
      // Sloupec 9 je zaokrouhlený na 0,000001 %: relativní chyba až 5e-7 / p9 (+ rezerva 1e-5).
      return { o, d: Math.abs(model / (o.p9 / 100) - 1), tol: 5e-7 / o.p9 + 1e-5 };
    });
    const nad = odchylky.filter((x) => x.d > x.tol);
    expect(nad.map((x) => `${x.o.nazev} (${x.o.okres}) ${(x.d * 100).toFixed(5)} %`)).toEqual([]);
  });
});

interface ZpetnaObec { kod: string; nazev: string; okres: string; obyv: number; skutecnost: Record<string, Record<string, number>> }
const zt: { obce: ZpetnaObec[] } = JSON.parse(readFileSync(new URL('./data/zpetny-test.json', import.meta.url), 'utf8'));

/** Minimální data obce pro zpětný test: řádky vyhlášek a skutečnost sdílených daní. */
function obecData(o: ZpetnaObec): ObecData {
  const vy: ObecData['vyhlasky'] = {};
  for (const v of vyhlasky) {
    const r = v.rokPrijmu != null && v.obce.find((x) => x.kod === o.kod);
    if (r) vy[v.rokPrijmu!] = { cislo: v.cislo, url: v.url, ucinnostOd: v.ucinnostOd, obec: r };
  }
  const monitor: MonitorObec = {
    ico: '', nazev: o.nazev, zdroj: { nazev: '', datum: '' },
    obdobi: Object.fromEntries(Object.entries(o.skutecnost).map(([y, p]) => [`${y}-12`, {
      p: Object.fromEntries(Object.entries(p).map(([k, x]) => [k, [x, 0, 0] as [number, number, number]])), v: {}, f: {}, u: {},
    }])),
  };
  return { vyhlasky: vy, monitor } as ObecData;
}

describe('zpětný test sdílených daní: rok 2025 z let 2022–2024 (50 obcí, 16–108 tis. obyvatel)', () => {
  // Chyba předpovědi 2025 při známém celostátním výnosu: zpřesnění průměrem poměrů 2022–2024.
  const vysledky = zt.obce.map((o) => {
    const bt = backtest(obecData(o), z, sp.predikce, { kalibraceRoky: [2022, 2023, 2024] });
    const p25 = bt.roky.find((r) => r.rok === 2025)!.pomer;
    return { o, sKalibraci: Math.abs(p25 / bt.koeficient - 1), bez: Math.abs(p25 - 1) };
  });
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

  it('všech 50 obcí má vyhlášky 2022–2026 i skutečnost', () => {
    expect(vysledky).toHaveLength(50);
    for (const { o } of vysledky) expect(Object.keys(obecData(o).vyhlasky)).toEqual(expect.arrayContaining(['2022', '2023', '2024', '2025', '2026']));
  });

  it('chyba se zpřesněním: medián do 0,5 %, nad 1 % nejvýš 2 obce, žádná nad 5 %', () => {
    const e = vysledky.map((x) => x.sKalibraci);
    expect(median(e)).toBeLessThan(0.005);
    // Nad 1 % je jen obec s mimořádným rokem v kalibraci: Chlumy (Plzeň-jih, 100 obyv.) mají 2023
    // o 20 % méně než sousední roky (výpočet na to upozorní a rok jde ze zpřesnění vynechat).
    const nad1 = vysledky.filter((x) => x.sKalibraci > 0.01).map((x) => `${x.o.nazev} (${x.o.okres}) ${(x.sKalibraci * 100).toFixed(2)} %`);
    expect(nad1.length, nad1.join(', ')).toBeLessThanOrEqual(2);
    expect(Math.max(...e)).toBeLessThan(0.05);
  });

  it('zpřesnění podle minulých let chybu zmenší (medián)', () => {
    expect(median(vysledky.map((x) => x.sKalibraci))).toBeLessThan(median(vysledky.map((x) => x.bez)));
  });
});
