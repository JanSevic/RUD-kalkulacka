// Místní koeficienty daně z nemovitých věcí podle § 12 (znění do roku 2024) pro všechny obce v letech
// 2019–2024 z přehledu Finanční správy (informace podle zákona č. 106/1999 Sb., GFŘ 2024, č. 71).
// Do roku 2024 šel místní koeficient stanovit jen pro celou obec, katastrální území nebo výčet parcel,
// takže přehled popisuje tyto roky úplně – i vyhlášky, které obce do Sbírky právních předpisů ÚSC
// (od roku 2022) nevložily. Výstup: data/dnv/fs-koeficienty.json
//   { roky: { "2024": { "<kód obce>": { o?: 3, ku?: { "Název k. ú.": 2 }, parcely?: true } } } }
// Obec, která v roce chybí, místní koeficient neměla (1,0).
//   npm run data:fs-koeficienty
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { decodeEntities, downloadFile } from './http.ts';

const URL = 'https://financnisprava.gov.cz/assets/cs/prilohy/fs-generalni-financni-reditelstvi/Informace_106_2024_071.zip';
const ROKY = [2019, 2020, 2021, 2022, 2023, 2024];

type Radek = string[];

/** Buňky prvního listu XLSX (sdílené řetězce i čísla) po řádcích. */
async function listXlsx(buf: Buffer): Promise<Radek[]> {
  const zip = await JSZip.loadAsync(buf);
  const ss = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? '';
  const sdilene = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decodeEntities([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const list = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()[0];
  const xml = await zip.file(list)!.async('string');
  const sloupec = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const out: Radek[] = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const radek: Radek = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = c[3]?.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? c[3]?.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '';
      radek[sloupec(c[1])] = /t="s"/.test(c[2]) ? sdilene[Number(v)] ?? '' : decodeEntities(v);
    }
    out.push(Array.from(radek, (x) => (x ?? '').trim()));
  }
  return out;
}

type Obec = { o?: number; ku?: Record<string, number>; parcely?: boolean };
const cislo = (s: string | undefined) => { const x = Number((s ?? '').replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : undefined; };
const nazevKu = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(U|Nad|Pod|V|Na|Ve|Pri|Při)\b/g, (x) => x.toLowerCase());

/** Řádky jednoho roku → obce. Tři tvary: 2019–2021 (obec, koeficient), 2022 (dlouhý výpis O/K/V), 2023–2024. */
function zpracuj(radky: Radek[]): Record<string, Obec> {
  const out: Record<string, Obec> = {};
  const obec = (kod: string) => (out[kod] ??= {});
  const hlavicka = radky.findIndex((r) => r.some((x) => /^(Č\. OBCE|c_obce|Číslo obce)$/i.test(x)));
  const h = radky[hlavicka].map((x) => x.toLowerCase());
  for (const r of radky.slice(hlavicka + 1)) {
    if (h.includes('c_obce')) {
      const kod = r[h.indexOf('c_obce')];
      const typ = r[h.indexOf('typ_cobce')];
      const k = cislo(r[h.indexOf('k_k113')]);
      if (!/^\d{6}$/.test(kod) || !k) continue;
      if (typ === 'O') obec(kod).o = k;
      else if (typ === 'K') (obec(kod).ku ??= {})[nazevKu(r[h.indexOf('nazev_ku')])] = k;
      else if (typ === 'V') obec(kod).parcely = true;
    } else if (h.includes('č. obce')) {
      const kod = r[h.indexOf('č. obce')];
      const k = cislo(r[h.indexOf('koef.')]);
      if (/^\d{6}$/.test(kod) && k) obec(kod).o = k;
    } else {
      const kod = r[h.findIndex((x) => x === 'číslo obce')];
      if (!/^\d{6}$/.test(kod)) continue;
      const ko = cislo(r[2]);
      const kk = cislo(r[5]);
      const kp = cislo(r[7]);
      if (ko) obec(kod).o = ko;
      if (kk && r[3]) (obec(kod).ku ??= {})[nazevKu(r[3])] = kk;
      if (kp) obec(kod).parcely = true;
    }
  }
  return out;
}

const zipFile = await downloadFile(URL, { cacheHours: 24 * 30 });
const vnejsi = await JSZip.loadAsync(readFileSync(zipFile));
const vnitrni = Object.values(vnejsi.files).find((f) => /\.zip$/i.test(f.name));
if (!vnitrni) throw new Error('V archivu Finanční správy chybí vnořený ZIP s tabulkami.');
const data = await JSZip.loadAsync(await vnitrni.async('nodebuffer'));
const roky: Record<string, Record<string, Obec>> = {};
for (const f of Object.values(data.files)) {
  const rok = ROKY.find((y) => f.name.includes(String(y)));
  if (!rok || !/\.xlsx$/i.test(f.name)) continue;
  roky[rok] = zpracuj(await listXlsx(await f.async('nodebuffer')));
  console.log(`${rok}: ${Object.keys(roky[rok]).length} obcí s místním koeficientem`);
}
const chybi = ROKY.filter((y) => !roky[y]);
if (chybi.length) throw new Error(`Chybí roky ${chybi.join(', ')}`);
writeFileSync(
  join('data', 'dnv', 'fs-koeficienty.json'),
  JSON.stringify({
    zdroj: { nazev: 'Finanční správa: Místní koeficienty 2019–2024 (informace podle zákona č. 106/1999 Sb., GFŘ 2024/71)', url: URL, datum: new Date().toISOString().slice(0, 10) },
    od: ROKY[0],
    do: ROKY[ROKY.length - 1],
    roky,
  }) + '\n',
);
