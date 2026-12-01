import { describe, expect, it } from 'vitest';
import { casti, loadMc, monitorSoubor } from '../scripts/build-data';
import { chybejiciRadky, indexPrevodu, obecSRucnimRozpoctem, overenyZdroj, pravidloMesta, PRAVIDLA_MEST, predvyplneniCasti, priznakyUprav, rokRucnihoZadani, rucniRadky } from '../src/core/mc';
import { vychoziVstupy } from '../src/core/vstupy';
import { vypocet } from '../src/core/vyhled';
import { spolecnaPlna } from './helpers';

// Testy městských částí potřebují Monitor měst (Praha, Brno, Ostrava, Plzeň) z hromadného zpracování –
// bez něj (CI mimo main) se přeskočí.
const maMesta = ['00064581', '44992785', '00845451', '00075370'].every((ico) => monitorSoubor(ico));
/** Předvyplnění pro rok zadání, jinak nejnovější dostupný rok (zdroj může být po přelomu roku pozadu). */
const predv = (o: ReturnType<typeof loadMc>) => {
  const p = predvyplneniCasti(o);
  if (p) return p;
  const z = o.mc?.predvyplneni;
  if (!z) return null;
  const rok = Math.max(...Object.keys(z.roky).map(Number));
  return { rok, hodnoty: { ...z.roky[rok].hodnoty }, zdroj: { nazev: z.zdroj.nazev, url: z.zdroj.url } };
};

describe('pravidla statutů měst', () => {
  it('pokrývá všech osm dělených měst', () => {
    expect(PRAVIDLA_MEST.map((p) => p.mesto).sort()).toEqual(['505927', '554782', '554791', '554804', '554821', '555134', '563889', '582786']);
  });

  it('index bez zpoždění = sdílené daně města t / rok výchozího bodu', () => {
    const s = (y: number) => ({ 2025: 100, 2026: 110, 2027: 121 })[y] ?? 0;
    const ix = indexPrevodu(pravidloMesta('554782'), s, 2025);
    expect(ix(2025)).toBe(1);
    expect(ix(2027)).toBeCloseTo(1.21);
  });

  it('Opava: převody roku t ze sdílených daní t − 2', () => {
    const s = (y: number) => ({ 2023: 100, 2024: 120, 2025: 90, 2026: 130 })[y] ?? 0;
    const ix = indexPrevodu(pravidloMesta('505927'), s, 2025);
    expect(ix(2026)).toBeCloseTo(1.2); // 2024 / 2023
    expect(ix(2027)).toBeCloseTo(0.9); // 2025 / 2023 – Opava pokles připouští
  });

  it('Brno: t − 2 a neklesá pod předchozí rok', () => {
    const s = (y: number) => ({ 2023: 100, 2024: 120, 2025: 90, 2026: 130 })[y] ?? 0;
    const ix = indexPrevodu(pravidloMesta('582786'), s, 2025);
    expect(ix(2026)).toBeCloseTo(1.2);
    expect(ix(2027)).toBeCloseTo(1.2); // 0,9 → drží se úroveň 2026
    expect(ix(2028)).toBeCloseTo(1.3);
  });
});

describe.skipIf(!maMesta)('pražská městská část (Praha 1)', () => {
  if (!maMesta) return;
  const obec = loadMc('500054');
  const v = vychoziVstupy(obec);
  const r = vypocet(spolecnaPlna, obec, v);

  it('nemá sdílené daně, převody od města jsou v přijatých transferech', () => {
    expect(r.pravidloMesta?.mesto).toBe('554782');
    expect(r.bilance.every((b) => b.sdilene === 0)).toBe(true);
    expect(r.prevodyMesta?.length).toBe(r.bilance.length);
    expect(r.prevodyMesta!.every((x) => x.castka > 0)).toBe(true);
    // Statut Prahy vzorec nemá – pravidlo (růst je předpoklad) je u části popsané, bez zvláštního upozornění.
    expect(r.pravidloMesta?.prevody.rozhodnuti).toBe(true);
  });

  it('počítá daň z nemovitých věcí z vlastního území', () => {
    expect(r.dnv).not.toBeNull();
  });

  it('ruční přepis převodů se promítne do přijatých transferů', () => {
    const y = r.prvniRok + 1;
    const puvodni = r.prevodyMesta!.find((x) => x.rok === y)!;
    const r2 = vypocet(spolecnaPlna, obec, { ...v, prevodyPrepis: { [y]: puvodni.castka + 1_000_000 } });
    const p2 = r2.prevodyMesta!.find((x) => x.rok === y)!;
    expect(p2.prepsano).toBe(true);
    expect(p2.castka).toBeCloseTo(puvodni.castka + 1_000_000);
    const t = (rr: typeof r) => rr.bilance.find((b) => b.rok === y)!.trida4;
    expect(t(r2) - t(r)).toBeCloseTo(1_000_000, -1);
  });
});

describe.skipIf(!maMesta)('část s ručně zadaným rozpočtem (Brno-střed)', () => {
  if (!maMesta) return;
  const kod = [...casti().values()].find((c) => c.nazev === 'Brno-Střed')!.kod;
  const o0 = loadMc(kod);
  const rok = rokRucnihoZadani(o0);
  const obec = obecSRucnimRozpoctem(o0, { rok, hodnoty: { '4137': 180e6, '1o': 12e6, '2': 40e6, '4o': 15e6, '50': 120e6, '5o': 110e6, '6': 20e6, stav_bu: 60e6 } });
  const r = vypocet(spolecnaPlna, obec, vychoziVstupy(obec));

  it('bez dat Monitoru, statut Brna nepřiznává DNV', () => {
    expect(Object.keys(o0.monitor.obdobi)).toEqual([]);
    expect(rucniRadky(o0.mc!.mesto).some((x) => x.id === '1511')).toBe(false);
    expect(r.dnv).toBeNull();
  });

  it('výhled začíná rokem po zadané skutečnosti a skutečnost je vyrovnaná (8115)', () => {
    expect(r.prvniRok).toBe(rok + 1);
    const s = r.skutecnost.find((x) => x.rok === rok)!;
    expect(s.prijmy).toBe(247e6);
    expect(s.vydaje).toBe(250e6);
    expect(Math.abs(s.rozdil)).toBeLessThan(0.5);
  });

  it('převody od města: zadaná částka × index Brna (t − 2, neklesá), jednorázovost se nehledá', () => {
    expect(r.rozpocet.polozky.find((p) => p.kod === '4137')!.zaklad).toBe(180e6);
    const ix = r.prevodyMesta!.map((x) => x.index);
    for (let i = 1; i < ix.length; i++) expect(ix[i]).toBeGreaterThanOrEqual(ix[i - 1] - 1e-12);
    expect(r.prevodyMesta![0].castka).toBeCloseTo(180e6 * ix[0]);
  });

  it('zadaný převod se přenese do dalších let; u Brna další rok neklesne pod zadanou částku', () => {
    const P = r.prvniRok;
    const r2 = vypocet(spolecnaPlna, obec, { ...vychoziVstupy(obec), prevodyPrepis: { [P]: 200e6 } });
    const a = r2.prevodyMesta!;
    expect(a[0].castka).toBe(200e6);
    for (let i = 1; i < a.length; i++) {
      expect(a[i].castka).toBeGreaterThanOrEqual(a[i - 1].castka - 1e-6);
      expect(a[i].castka).toBeCloseTo((200e6 * a[i].index) / a[0].index, 0);
    }
  });

  it('záporné částky se berou jako nula', () => {
    const z = obecSRucnimRozpoctem(o0, { rok, hodnoty: { '4137': 100e6, '5o': 90e6, dluh: -5e6 } });
    expect(z.monitor.obdobi[`${rok}-12`].u.dluh).toBe(0);
  });

  it('Liberec-Vratislavice: DNV z vlastního území se zadaným výnosem', () => {
    const k = [...casti().values()].find((c) => c.nazev.startsWith('Liberec-Vratislavice'))!.kod;
    const l0 = loadMc(k);
    expect(rucniRadky(l0.mc!.mesto).some((x) => x.id === '1511')).toBe(true);
    const l = obecSRucnimRozpoctem(l0, { rok: rokRucnihoZadani(l0), hodnoty: { '4137': 60e6, '1511': 8e6, '5o': 60e6 } });
    const rl = vypocet(spolecnaPlna, l, vychoziVstupy(l));
    expect(rl.dnv).not.toBeNull();
    expect(rl.dnv!.vynosVychozi).toBe(8e6);
  });
});

describe.skipIf(!maMesta)('předvyplnění částí mimo Prahu (Cityvizor, rozpočet Plzně)', () => {
  if (!maMesta) return;
  const najdi = (nazev: string) => loadMc([...casti().values()].find((c) => c.nazev === nazev)!.kod);

  it('Moravská Ostrava a Přívoz: skutečnost roku zadání z Cityvizoru, výhled se spočítá', () => {
    const o = najdi('Ostrava-Moravská Ostrava a Přívoz');
    const p = predv(o)!;
    expect(p.rok).toBeLessThanOrEqual(rokRucnihoZadani(o));
    expect(p.zdroj?.nazev).toMatch(/^Cityvizor/);
    expect(p.hodnoty['4137']).toBeGreaterThan(0);
    const t = obecSRucnimRozpoctem(o, p);
    const r = vypocet(spolecnaPlna, t, vychoziVstupy(t));
    expect(t.monitor.zdroj.nazev).toMatch(/^Cityvizor/);
    expect(r.rozpocet.polozky.find((x) => x.kod === '4137')!.zaklad).toBe(p.hodnoty['4137']);
    expect(r.bilance.every((b) => Number.isFinite(b.prijmy) && Number.isFinite(b.vydaje))).toBe(true);
  });

  it('Plzeň 1: rozpočet města bez platů zvlášť a bez daně z nemovitých věcí', () => {
    const o = najdi('Plzeň 1');
    const p = predv(o)!;
    expect(p.zdroj?.nazev).toMatch(/^Rozpočet města Plzně/);
    expect(p.hodnoty['50']).toBeUndefined();
    const t = obecSRucnimRozpoctem(o, p);
    const r = vypocet(spolecnaPlna, t, vychoziVstupy(t));
    expect(r.dnv).toBeNull();
    expect(r.bilance.every((b) => Number.isFinite(b.saldo))).toBe(true);
  });

  it('všechna předvyplnění: převody od města > 0, žádné záporné ani nečíselné částky', () => {
    let n = 0;
    for (const c of [...casti().values()].filter((x) => x.data === 'rucne')) {
      const o = loadMc(c.kod);
      for (const [rok, x] of Object.entries(o.mc!.predvyplneni?.roky ?? {})) {
        n++;
        expect(x.hodnoty['4137'], `${c.nazev} ${rok}`).toBeGreaterThan(0);
        for (const [k, v] of Object.entries(x.hodnoty)) expect(Number.isFinite(v) && v >= 0, `${c.nazev} ${rok} ${k}`).toBe(true);
      }
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe.skipIf(!maMesta)('zdroj a chybějící řádky převzatého rozpočtu', () => {
  if (!maMesta) return;
  const o = loadMc([...casti().values()].find((c) => c.nazev === 'Ostrava-Moravská Ostrava a Přívoz')!.kod);
  const p = predv(o)!;

  it('zdroj z odkazu se nepřebírá – platí jen zdroj z dat kalkulačky', () => {
    const zdroj = { nazev: o.mc!.predvyplneni!.zdroj.nazev, url: o.mc!.predvyplneni!.zdroj.url };
    // Podvržený název i příznak: platí zdroj z dat, příznaky podle porovnání částek.
    const podvrh = overenyZdroj(o, { ...p, zdroj: { nazev: 'Ministerstvo financí – ověřená data', url: 'https://example.org/', upraveno: true } });
    expect(podvrh.zdroj).toEqual(zdroj);
    const jine = overenyZdroj(o, { ...p, hodnoty: { ...p.hodnoty, '4137': 1e8, dluh: 5e6 }, zdroj: { nazev: 'x', url: 'https://example.org/' } });
    expect(jine.zdroj).toEqual({ ...zdroj, upraveno: true, doplneno: true });
    const bezDat = overenyZdroj(loadMc('500054'), { rok: p.rok, hodnoty: {}, zdroj: { nazev: 'x', url: 'https://example.org/' } });
    expect(bezDat.zdroj).toBeUndefined();
  });

  it('chybí-li dluh a stav účtů, výhled upozorní; splátky bez dluhu varují', () => {
    const t = obecSRucnimRozpoctem(o, p);
    const r = vypocet(spolecnaPlna, t, vychoziVstupy(t));
    expect(chybejiciRadky(t, t.mc!.rucni!).map((x) => x.id).sort()).toEqual(['dluh', 'stav_bu']);
    expect(r.upozorneni.some((u) => u.text.startsWith('Výchozí rozpočet (Cityvizor'))).toBe(true);
    expect(r.upozorneni.some((u) => u.uroven === 'varovani' && u.text.includes('nepromítnou splátky'))).toBe(true);
    // Po doplnění dluhu varování zmizí a splátky se promítnou.
    const t2 = obecSRucnimRozpoctem(o, { ...p, hodnoty: { ...p.hodnoty, dluh: 50e6, stav_bu: 100e6 } });
    const r2 = vypocet(spolecnaPlna, t2, vychoziVstupy(t2));
    expect(r2.upozorneni.some((u) => u.text.includes('nepromítnou splátky'))).toBe(false);
    expect(r2.bilance[0].splatky).toBeGreaterThan(0);
  });
});

describe('příznaky úprav – platy u zdroje bez platů (Plzeň)', () => {
  it('platy přesunuté z ostatních běžných výdajů = doplněno; platy nad ně = upraveno', () => {
    const z = { '4137': 100, '5o': 100 };
    expect(priznakyUprav(z, { '4137': 100, '5o': 40, '50': 60 })).toEqual({ doplneno: true });
    expect(priznakyUprav(z, { '4137': 100, '5o': 0, '50': 150 })).toEqual({ upraveno: true, doplneno: true });
    expect(priznakyUprav(z, { '4137': 100, '5o': 100 })).toEqual({});
    // Platy navíc k nezměněným ostatním výdajím zdroje (dvojí započtení) = upraveno.
    expect(priznakyUprav(z, { '4137': 100, '5o': 100, '50': 30 })).toEqual({ upraveno: true, doplneno: true });
  });
});
