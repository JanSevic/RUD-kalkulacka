// Názvy a zařazení rozpočtových položek (druhové třídění) z vyhlášky č. 412/2021 Sb., o rozpočtové
// skladbě, příloha č. 2, včetně upřesňujících odstavců u položek a skupin. Výsledek: data/polozky.json.
//
//   npm run data:polozky                   – znění k 1. 1. letošního roku
//   npm run data:polozky -- 2026-01-01
import { writeFileSync } from 'node:fs';
import { stripTags } from './http.ts';
import { fragments } from './esbirka.ts';

const den = process.argv[2] ?? `${new Date().getFullYear()}-01-01`;
const eli = `/sb/2021/412/${den}`;
const { frags } = await fragments(eli);
const skupiny: Record<string, { nazev: string; pozn: string[] }> = {};
const polozky: Record<string, { nazev: string; pozn: string[] }> = {};
let cur: { nazev: string; pozn: string[] } | null = null;
for (const f of frags.filter((x) => x.eli.includes('/prilohy/priloha_2'))) {
  const t = stripTags(f.xhtml ?? '');
  if (!t || /^Příloha č\.|^Druhové třídění$|^Poznámka:?$/.test(t)) continue;
  const p = t.match(/^Položka (\d{4}) – (.+)$/);
  // Společný nadpis dvou podseskupení („Podseskupení položek 122 a 123 – …“) platí pro obě.
  const h = t.match(/^(?:Třída|Seskupení položek|Podseskupení položek) (\d{1,3})(?: a (\d{1,3}))? – (.+)$/);
  if (p) cur = polozky[p[1]] = { nazev: p[2], pozn: [] };
  else if (h) {
    cur = skupiny[h[1]] = { nazev: h[3], pozn: [] };
    if (h[2]) skupiny[h[2]] = cur;
  }
  else if (cur) cur.pozn.push(t.replace(/\s+([,.)])/g, '$1'));
}
const n = Object.keys(polozky).length;
if (n < 450) throw new Error(`Příliš málo položek: ${n}`);
for (const k of ['1111', '1511', '2111', '4116', '5169', '6121', '8115', '8124']) if (!polozky[k]) throw new Error(`Chybí položka ${k}`);
writeFileSync(
  'data/polozky.json',
  JSON.stringify({
    zdroj: { nazev: `Vyhláška č. 412/2021 Sb., o rozpočtové skladbě (znění k ${den.split('-').reverse().map(Number).join('. ')}), příloha č. 2 – druhové třídění`, url: `https://e-sbirka.gov.cz${eli}`, datum: den },
    skupiny,
    polozky,
  }).replace(/\},"/g, '},\n"') + '\n',
);
console.log(`data/polozky.json: ${n} položek, ${Object.keys(skupiny).length} tříd a skupin; 2111 = ${polozky['2111'].nazev}`);
