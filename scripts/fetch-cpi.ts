// Stáhne z ČSÚ index spotřebitelských cen (průměr roku 2025 = 100) za květen každého roku od 2023
// a zapíše ho do data/mf-makro.json (cpiKveten). Slouží k výpočtu inflačního koeficientu daně
// z nemovitých věcí (§ 11f zákona 338/1992 Sb.: květen předchozího roku / květen 2023).
import { readFileSync, writeFileSync } from 'node:fs';
import { fetchText } from './http.ts';

const URL = 'https://data.csu.gov.cz/opendata/sady/WCEN01/distribuce/csv';
const csv = await fetchText(URL, { cacheHours: 24 });
const lines = csv.trim().split(/\r?\n/).slice(1).map((l) => l.split('","').map((x) => x.replace(/^"|"$/g, '')));
// Sloupce: Ukazatel, IndicatorType, Území, Uz0, Měsíce, CasMW, Hodnota, MJ_TEXT, MJ_SYMBOL
const baze = lines.filter((l) => l[1] === '6134J10' && /-05$/.test(l[5]));
if (!baze.length) throw new Error('ČSÚ: řada 6134J10 (průměr 2025 = 100) nenalezena – změnil se formát?');
const kveten: Record<string, number> = {};
for (const l of baze) {
  const y = Number(l[5].slice(0, 4));
  if (y >= 2023) kveten[y] = Number(l[6]);
}
if (!kveten[2023]) throw new Error('Chybí květen 2023 (základ inflačního koeficientu).');
const file = 'data/mf-makro.json';
const m = JSON.parse(readFileSync(file, 'utf8'));
if (JSON.stringify(m.cpiKveten) === JSON.stringify(kveten)) {
  console.log('Index cen za květen beze změny.');
  process.exit(0);
}
m.cpiKveten = kveten;
m.cpiKvetenZdroj = {
  nazev: 'ČSÚ, Index spotřebitelských cen (WCEN01), bazický index průměr 2025 = 100, květen',
  url: URL,
  datum: new Date().toISOString().slice(0, 10),
};
writeFileSync(file, JSON.stringify(m, null, 2) + '\n');
console.log('Index cen za květen:', kveten);
