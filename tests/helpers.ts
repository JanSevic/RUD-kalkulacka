import { loadObec, loadSpolecna } from '../scripts/build-data';
import { vychoziVstupy } from '../src/core/vstupy';
import type { Vstupy } from '../src/core/types';

export const spolecna = loadSpolecna();
export const drinov = loadObec('534773');

/** Vstupy odpovídající referenčnímu Excelu (Vstupy!C16:C22, G29:K29). */
export function excelVstupy(over: Partial<Vstupy> = {}): Vstupy {
  return {
    ...vychoziVstupy(drinov),
    horizont: 2030,
    scenar: 'MF',
    kalibrace: true,
    detiMS: 15,
    zaciZS: 0,
    // Excel zadává „domy zdaněné poprvé“ 2027–2030: 0/2/5/6 = dokončené 2026–2029.
    domyDokoncene: { 2026: 0, 2027: 2, 2028: 5, 2029: 6 },
    obyvatelNaDum: 3,
    prepocetSumyZaku: false,
    ...over,
  };
}

/** Skutečnost sdílených daní tak, jak je v Excelu (Overeni!C4:F4, celé Kč). */
export const EXCEL_SKUTECNOST = { 2022: 7187897, 2023: 8410271, 2024: 8512533, 2025: 8759226 };
