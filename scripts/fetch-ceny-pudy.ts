// Průměrné základní ceny zemědělských pozemků podle katastrálních území (vyhláška č. 298/2014 Sb.,
// příloha) pro daň z pozemků (§ 5 odst. 1 zákona č. 338/1992 Sb.). Výsledek: data/dnv/ceny-pudy.json
// { kód k. ú. (ČSÚ): cena Kč/m² }.
//
//   npm run data:ceny-pudy                    – znění účinné k 1. 1. letošního roku
//   npm run data:ceny-pudy -- 2026-01-01      – znění k danému dni
import { mkdirSync, writeFileSync } from 'node:fs';
import { czNum } from './http.ts';
import { fragments, rows } from './esbirka.ts';

const den = process.argv[2] ?? `${new Date().getFullYear()}-01-01`;
const eli = `/sb/2014/298/${den}`;
const { meta, frags } = await fragments(eli);
const tab = frags.find((f) => f.kodTypuFragmentu === 'Tabulka' && f.eli.includes('/prilohy/'));
if (!tab?.xhtml) throw new Error(`Ve vyhlášce ${eli} není tabulka přílohy`);
const r = rows(tab.xhtml);
const hlavicka = r.findIndex((x) => x.some((c) => /Kód ČSÚ/i.test(c)));
const h = r[hlavicka];
const iCena = h.findIndex((c) => /Průměrná základní cena/i.test(c));
const iKod = h.findIndex((c) => /Kód ČSÚ/i.test(c));
const ceny: Record<string, number> = {};
let chyb = 0;
for (const x of r.slice(hlavicka + 1)) {
  const kod = x[iKod]?.replace(/\s/g, '');
  const cena = czNum(x[iCena]);
  if (!/^\d{6}$/.test(kod ?? '') || cena == null) { if (x.join('').trim()) chyb++; continue; }
  if (ceny[kod] != null && ceny[kod] !== cena) throw new Error(`K. ú. ${kod} má dvě ceny`);
  ceny[kod] = cena;
}
if (Object.keys(ceny).length < 13000) throw new Error(`Příliš málo k. ú.: ${Object.keys(ceny).length}`);
mkdirSync('data/dnv', { recursive: true });
writeFileSync(
  'data/dnv/ceny-pudy.json',
  JSON.stringify({
    zdroj: { nazev: `${meta.uplnaCitace?.split(',')[0] ?? 'Vyhláška č. 298/2014 Sb.'} (znění k ${den}), příloha`, url: `https://e-sbirka.gov.cz${eli}`, datum: den },
    ceny,
  }).replace(/,"/g, ',\n"') + '\n',
);
console.log(`data/dnv/ceny-pudy.json: ${Object.keys(ceny).length} katastrálních území, nerozpoznaných řádků ${chyb}; k. ú. Dřínov 633089 = ${ceny['633089']} Kč/m²`);
