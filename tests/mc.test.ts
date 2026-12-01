import { describe, expect, it } from 'vitest';
import { loadMc } from '../scripts/build-data';
import { indexPrevodu, pravidloMesta, PRAVIDLA_MEST } from '../src/core/mc';
import { vychoziVstupy } from '../src/core/vstupy';
import { vypocet } from '../src/core/vyhled';
import { spolecnaPlna } from './helpers';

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

describe('pražská městská část (Praha 1)', () => {
  const obec = loadMc('500054');
  const v = vychoziVstupy(obec);
  const r = vypocet(spolecnaPlna, obec, v);

  it('nemá sdílené daně, převody od města jsou v přijatých transferech', () => {
    expect(r.pravidloMesta?.mesto).toBe('554782');
    expect(r.bilance.every((b) => b.sdilene === 0)).toBe(true);
    expect(r.prevodyMesta?.length).toBe(r.bilance.length);
    expect(r.prevodyMesta!.every((x) => x.castka > 0)).toBe(true);
    // Statut Prahy vzorec nemá – výhled upozorní, že růst je předpoklad.
    expect(r.upozorneni.some((u) => u.text.startsWith('Převody od města (4137)'))).toBe(true);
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
