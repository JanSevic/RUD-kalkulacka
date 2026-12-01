// Paměť (výhled k dřívějšímu měsíci) a odolnost vůči datu: web musí fungovat v každém měsíci roku,
// i když Monitor už má celý loňský rok a nová vyhláška MF ještě nevyšla (únor–srpen).
import { describe, expect, it } from 'vitest';
import { prvniRokVyhledu, rozsahHorizontu } from '../src/core/roky';
import { dostupneStavy, keStavu, klicStavu, mesicMonitoru, nejnovejsiStav } from '../src/core/stav';
import type { ObecData } from '../src/core/types';
import { vychoziVstupy } from '../src/core/vstupy';
import { vypocet, type Vysledek } from '../src/core/vyhled';
import { drinov as drinovTest, drinovPlne as drinov, spolecna as spolecnaTest, spolecnaPlna as spolecna } from './helpers';

function zkontroluj(r: Vysledek, popis: string) {
  expect(r.bilance.length, popis).toBeGreaterThanOrEqual(3);
  expect(r.bilance[0].rok, popis).toBe(r.prvniRok);
  for (const b of r.bilance) {
    for (const [k, x] of Object.entries(b)) if (typeof x === 'number') expect(Number.isFinite(x), `${popis} ${b.rok} ${k}`).toBe(true);
    expect(b.sdilene, `${popis} ${b.rok} sdílené`).toBeGreaterThan(0);
    // Rozdíl 0, nebo schodek, když zůstatek na účtech nestačí (upozornění „chybí … Kč“).
    if (Math.abs(b.rozdil) > 1e-6) {
      expect(b.rozdil, `${popis} ${b.rok} rozdíl`).toBeLessThan(0);
      expect(b.stavUctu ?? 0, `${popis} ${b.rok} zůstatek při schodku`).toBeLessThan(1);
      expect(r.upozorneni.some((u) => u.text.startsWith("Prostředky na účtech nestačí") && u.text.includes(`${b.rok}: `)), popis).toBe(true);
    }
  }
}

describe('paměť: výhled podle dat známých ve zvoleném měsíci (od února 2025)', () => {
  const stavy = dostupneStavy(spolecna, drinov);

  it('nabízí každý měsíc od února 2025 do posledních dat Monitoru', () => {
    const n = nejnovejsiStav(drinov);
    expect(klicStavu(stavy[0])).toBe(klicStavu(n));
    expect(klicStavu(stavy.at(-1)!)).toBe('2025-02');
    expect(stavy.length).toBe((n.rok - 2025) * 12 + n.mesic - 1);
    // Nejnovější stav = měsíc po posledním měsíci Monitoru.
    const posledni = Object.keys(drinov.monitor.obdobi).sort().pop()!;
    expect(n.mesic === 2 ? `${n.rok - 1}-12` : klicStavu(mesicMonitoru(n))).toBe(posledni);
  });

  it('každý měsíc: výhled bez chyb, první rok podle dat, rozdíl 0', () => {
    for (const s of stavy) {
      const d = keStavu(spolecna, drinov, s);
      const r = vypocet(d.sp, d.obec, vychoziVstupy(d.obec));
      const popis = klicStavu(s);
      zkontroluj(r, popis);
      // Výhled začíná rokem, ve kterém se počítá (v lednu ještě není loňský prosinec, pak i loňským rokem).
      if (s.mesic === 1) expect([s.rok - 1, s.rok], popis).toContain(r.prvniRok);
      else expect(r.prvniRok, popis).toBe(s.rok);
      // Únor–srpen (resp. leden–srpen): vyhláška pro letošek ještě nevyšla, nebo jen lednová přechodná.
      expect(r.rud.vychoziRok, popis).toBeLessThanOrEqual(r.prvniRok);
      expect(r.prvniRok - r.rud.vychoziRok, popis).toBeLessThanOrEqual(1);
      // Model sedí na výchozí vyhlášku (váhy a počet dětí podle tehdejšího zákona).
      expect(Math.abs(r.rud.odchylkaModelu), popis).toBeLessThan(0.02);
    }
  });

  it('nepoužije nic z doby po zvoleném měsíci', () => {
    const d = keStavu(spolecna, drinov, { rok: 2025, mesic: 5 });
    expect(Object.keys(d.obec.monitor.obdobi).every((k) => k <= '2025-04')).toBe(true);
    expect(d.sp.predikce.zdroj[0].datum <= '2025-05-31').toBe(true);
    expect(d.sp.makro.zdroj[0].datum <= '2025-05-31').toBe(true);
    expect(d.obec.vychoziVyhlaska.cislo).toBe('250/2024'); // zářijová 2025 ještě nevyšla
    expect(Object.keys(d.sp.makro.cpiKveten).map(Number).every((y) => y < 2025)).toBe(true);
  });

  it('leden–srpen 2026: výchozí 301/2025 (lednová 511/2025 se v září přepočítá), od září 145/2026; novela až od 12/2025', () => {
    expect(keStavu(spolecna, drinov, { rok: 2026, mesic: 3 }).obec.vychoziVyhlaska.cislo).toBe('301/2025');
    expect(keStavu(spolecna, drinov, { rok: 2025, mesic: 11 }).sp.zakon.zaci.odVyhlasky).toBe(9999);
    expect(keStavu(spolecna, drinov, { rok: 2025, mesic: 11 }).sp.zakon.zaci.posledniVyhlaskaSeZvysenim).toBe(9999);
    expect(keStavu(spolecna, drinov, { rok: 2025, mesic: 12 }).sp.zakon.zaci.odVyhlasky).toBe(2026);
    expect(keStavu(spolecna, drinov, { rok: 2026, mesic: 9 }).obec.vychoziVyhlaska.cislo).toBe('145/2026');
    expect(keStavu(spolecna, drinov, { rok: 2025, mesic: 12 }).obec.vychoziVyhlaska.cislo).toBe('301/2025');
  });
});

/** Posune data obce o `n` let dopředu (Monitor, vyhlášky) – simulace budoucnosti nad skutečnými daty. */
function posunOLet(obec: ObecData, n: number): ObecData {
  const obdobi: ObecData['monitor']['obdobi'] = {};
  for (const [k, o] of Object.entries(obec.monitor.obdobi)) obdobi[`${Number(k.slice(0, 4)) + n}${k.slice(4)}`] = o;
  const vyhlasky: ObecData['vyhlasky'] = {};
  for (const [y, x] of Object.entries(obec.vyhlasky)) vyhlasky[Number(y) + n] = x;
  return {
    ...obec,
    monitor: { ...obec.monitor, obdobi },
    vyhlasky,
    vychoziVyhlaska: { ...obec.vychoziVyhlaska, rok: obec.vychoziVyhlaska.rok + n },
    vychoziVstupy: { ...obec.vychoziVstupy, domyDokoncene: {} },
  };
}

// Nad zmrazeným stavem dat (listopad 2026), aby pravidelná aktualizace dat test nerozbila.
describe('budoucnost: stejné chování v roce 2027 i 2028', () => {
  for (const n of [1, 2]) {
    it(`data posunutá o ${n} rok(y): výhled začíná v ${2026 + n}, horizont se posune`, () => {
      const o = posunOLet(drinovTest, n);
      const v = vychoziVstupy(o);
      expect(prvniRokVyhledu(o)).toBe(2026 + n);
      expect(v.horizont).toBe(rozsahHorizontu(2026 + n).vychozi);
      zkontroluj(vypocet(spolecnaTest, o, v), `+${n}`);
    });
  }

  it('únor 2027: Monitor má celý rok 2026, vyhláška je stále 2026 → výhled od 2027 bez chyb', () => {
    const obdobi = { ...drinovTest.monitor.obdobi };
    // celý rok 2026 = říjen 2026 × 1,2 (syntetický prosinec), nic z roku 2027
    const rijen = obdobi['2026-10'];
    const krat = (m: Record<string, [number, number, number]>) => Object.fromEntries(Object.entries(m).map(([k, x]) => [k, x.map((y) => y * 1.2)])) as typeof m;
    obdobi['2026-12'] = { p: krat(rijen.p), v: krat(rijen.v), f: krat(rijen.f), u: rijen.u };
    const o = { ...drinovTest, monitor: { ...drinovTest.monitor, obdobi } };
    const r = vypocet(spolecnaTest, o, vychoziVstupy(o));
    expect(r.rud.vychoziRok).toBe(2026);
    expect(r.prvniRok).toBe(2027);
    expect(r.upozorneni.some((u) => u.text.includes('vyjde v září 2027'))).toBe(true);
    zkontroluj(r, 'únor 2027');
  });

  it('starý sdílený odkaz s koncem výhledu mimo rozsah se posune do rozsahu', () => {
    const o = posunOLet(drinovTest, 2);
    const r = vypocet(spolecnaTest, o, { ...vychoziVstupy(o), horizont: 2030 });
    expect(r.bilance.at(-1)!.rok).toBe(rozsahHorizontu(2028).min);
  });
});
