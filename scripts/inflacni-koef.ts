// Známé inflační koeficienty daně z nemovitých věcí (§ 11f zákona 338/1992 Sb.) v data/zakon.json
// (dnv.inflacniKoef.znamy). Zapisuje data:cpi (dopočet z indexu ČSÚ za květen) a data:vyhlasky-nove
// (sdělení MF ve Sbírce zákonů, které má přednost).
import { readFileSync, writeFileSync } from 'node:fs';

const SOUBOR = 'data/zakon.json';

export function znameKoeficienty(): Record<string, number> {
  return JSON.parse(readFileSync(SOUBOR, 'utf8')).dnv.inflacniKoef.znamy;
}

/** Zapíše jen blok „znamy“ (zbytek souboru beze změny formátu). */
export function zapisKoeficienty(znamy: Record<string, number>) {
  const txt = readFileSync(SOUBOR, 'utf8');
  const blok = Object.entries(znamy).sort().map(([y, k]) => `    "${y}": ${k.toFixed(1)}`).join(',\n');
  const nove = txt.replace(/("znamy": \{)[^}]*(\n\s*\})/, `$1\n${blok}$2`);
  if (nove === txt && JSON.stringify(znameKoeficienty()) !== JSON.stringify(znamy)) throw new Error(`${SOUBOR}: blok dnv.inflacniKoef.znamy nenalezen`);
  writeFileSync(SOUBOR, nove);
}

/** Sdělení MF o inflačním koeficientu: rok zdaňovacího období a hodnota z textu, jinak null. */
export function parsujSdeleni(text: string): { rok: number; koef: number } | null {
  const t = text.replace(/\s+/g, ' ');
  const rok = t.match(/zdaňovací(?:m|ho)? obdob\S*(?: roku)? (\d{4})/i) ?? t.match(/na rok (\d{4})/i);
  const koef = t.match(/inflační koeficient[^.]{0,200}?(?:činí|je|ve výši)\s+(\d+,\d)/i);
  if (!rok || !koef) return null;
  return { rok: Number(rok[1]), koef: Number(koef[1].replace(',', '.')) };
}
