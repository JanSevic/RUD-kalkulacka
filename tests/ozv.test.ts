// Místní koeficienty DNV vyčtené z vyhlášek obce (Sbírka právních předpisů ÚSC) proti referenčnímu Excelu.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { koeficientSkupiny, koeficientVelikosti, parseOzv, platneKRoku } from '../src/core/ozv';
import { drinov } from './helpers';

const ozv = JSON.parse(readFileSync('data/ozv/00236802.json', 'utf8'));
const pred = ozv.predpisy;
const text = (c: string) => pred.find((p: any) => p.cislo === c).text as string;

describe('vyhlášky obce Dřínov o koeficientech DNV', () => {
  it('2/2024 (od 2025): velikost 1,4, obec 3, skupiny b)–f) 4,5; ruší 3/2021', () => {
    const k = parseOzv(text('2/2024'));
    expect(k.koefVelikosti).toBe(1.4);
    expect(k.obec).toBe(3);
    expect(k.skupiny).toEqual({ st_b: 4.5, st_c: 4.5, st_d: 4.5, st_e: 4.5, st_f: 4.5 });
    expect(k.zrusuje).toEqual(['3/2021']);
    expect(k.varovani).toEqual([]);
  });

  it('2/2026 (od 2027): velikost 1,4, a) a h) 3,5, b)–g) 5,0, bez koeficientu pro obec; ruší 2/2024', () => {
    const k = parseOzv(text('2/2026'));
    expect(k.koefVelikosti).toBe(1.4);
    expect(k.obec).toBeNull();
    expect(k.skupiny).toEqual({ st_a: 3.5, st_h: 3.5, st_b: 5, st_c: 5, st_d: 5, st_e: 5, st_f: 5, st_g: 5 });
    expect(k.zrusuje).toEqual(['2/2024']);
  });

  it('platnost: 2025–2026 platí 2/2024, od 2027 jen 2/2026', () => {
    expect(platneKRoku(pred, 2025).map((p) => p.cislo)).toEqual(['2/2024']);
    expect(platneKRoku(pred, 2026).map((p) => p.cislo)).toEqual(['2/2024']);
    expect(platneKRoku(pred, 2027).map((p) => p.cislo)).toEqual(['2/2026']);
    expect(koeficientVelikosti(pred, 2027)).toBe(1.4);
  });

  it('koeficient pro obec se nevztahuje na zemědělské pozemky, TTP a nevyužitelné plochy (§ 12ab odst. 6)', () => {
    expect(koeficientSkupiny(pred, 2025, 'po_a')).toBe(1);
    expect(koeficientSkupiny(pred, 2025, 'po_b')).toBe(1);
    expect(koeficientSkupiny(pred, 2025, 'po_g')).toBe(1);
    expect(koeficientSkupiny(pred, 2025, 'po_c')).toBe(3);
  });

  it('koeficienty v datech obce = list DNV_detail referenčního Excelu', () => {
    const excel: Record<string, [number, number]> = {
      st_a: [3, 3.5], st_b: [4.5, 5], st_c: [4.5, 5], st_d: [4.5, 5], st_e: [4.5, 5], st_f: [4.5, 5], st_g: [3, 5], st_h: [3, 3.5],
      po_a: [1, 1], po_b: [1, 1], po_c: [3, 1], po_d: [3, 1], po_e: [3, 1], po_f: [3, 1], po_g: [1, 1], po_h: [3, 1], po_i: [3, 1], po_j: [3, 1],
    };
    for (const s of drinov.dnv!.skupiny) {
      expect([s.koefVychozi, s.koef[2027]], s.id).toEqual(excel[s.id]);
      expect(s.koef[2026], s.id).toBe(excel[s.id][0]);
    }
    expect(drinov.dnv!.dum.koefVelikosti).toBe(1.4);
  });

  it('obec bez vyhlášky: místní koeficient 1,0', () => {
    expect(koeficientSkupiny([], 2027, 'st_a')).toBe(1);
  });
});
