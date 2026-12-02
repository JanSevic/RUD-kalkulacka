// Plná makroekonomická predikce MF (leden, duben, srpen, listopad): z tabulek ke stažení („Tabulky a grafy“,
// xlsx) přečte růst indexu spotřebitelských cen (tab. 3.2.1) a nominální průměrné hrubé měsíční mzdy
// (tab. 3.3.1) včetně let výhledu a zapíše je do data/mf-makro.json. Předchozí predikci archivuje
// data:predikce do mf-makro-verze.json. Index cen za květen (cpiKveten) doplňuje data:cpi.
//   npm run data:makro
import ExcelJS from 'exceljs';
import { readFileSync, writeFileSync } from 'node:fs';
import { fetchText } from './http.ts';

const WEB = 'https://mf.gov.cz';
const SEZNAM = '/cs/rozpoctova-politika/makroekonomika/makroekonomicka-predikce';
const SOUBOR = 'data/mf-makro.json';

interface Predikce { datum: string; stranka: string; xlsx: string; pdf: string | null; mesic: string }

/** Nejnovější predikce: stránky letošního a loňského roku → příloha „…_Tabulky-a-grafy.xlsx“. */
async function nejnovejsi(): Promise<Predikce | null> {
  const letos = new Date().getFullYear();
  const nalezene: Predikce[] = [];
  for (const rok of [letos, letos - 1]) {
    const html = await fetchText(`${WEB}${SEZNAM}/${rok}`, { cacheHours: 12 }).catch(() => '');
    const stranky = [...new Set(html.match(new RegExp(`${SEZNAM}/${rok}/makroekonomicka-predikce-[a-z]+-\\d{4}-\\d+`, 'g')) ?? [])];
    for (const s of stranky) {
      const d = await fetchText(WEB + s, { cacheHours: 12 });
      const xlsx = d.match(/assets\/attachments\/(\d{4}-\d{2}-\d{2})_Makroekonomicka-predikce-[^"]*Tabulky-a-grafy[^"]*\.xlsx/);
      if (!xlsx) continue;
      const pdf = d.match(/assets\/attachments\/\d{4}-\d{2}-\d{2}_Makroekonomicka-predikce-[^"]*\.pdf/);
      nalezene.push({ datum: xlsx[1], stranka: WEB + s, xlsx: `${WEB}/${xlsx[0]}`, pdf: pdf ? `${WEB}/${pdf[0]}` : null, mesic: s.match(/predikce-([a-z]+-\d{4})-/)![1] });
    }
  }
  return nalezene.sort((a, b) => b.datum.localeCompare(a.datum))[0] ?? null;
}

const text = (c: ExcelJS.Cell) => String(c.text ?? '').trim();
const cislo = (c: ExcelJS.Cell) => (typeof c.value === 'number' ? c.value : Number(String(c.value ?? '').replace(',', '.')));

/** Řádek roků (2020, 2021, …) → sloupec roku. */
function sloupceRoku(ws: ExcelJS.Worksheet): Map<number, number> {
  for (let r = 1; r <= 15; r++) {
    const m = new Map<number, number>();
    ws.getRow(r).eachCell((c, col) => { const y = cislo(c); if (Number.isInteger(y) && y >= 2000 && y <= 2100) m.set(y, col); });
    if (m.size >= 5) return m;
  }
  throw new Error(`${ws.name}: řádek s roky nenalezen`);
}

/** Růst v % (řádek s jednotkou „růst v %“) pod řádkem, jehož popis odpovídá vzoru, převedený na podíl. */
function rust(ws: ExcelJS.Worksheet, popis: RegExp, odRadku = 1): Record<string, number> {
  const roky = sloupceRoku(ws);
  for (let r = odRadku; r <= ws.rowCount; r++) {
    if (!popis.test(text(ws.getCell(r, 1)))) continue;
    for (let q = r; q <= r + 1; q++) {
      if (!/^růst v %/.test(text(ws.getCell(q, 3)))) continue;
      const out: Record<string, number> = {};
      for (const [y, col] of roky) {
        const x = cislo(ws.getCell(q, col));
        if (Number.isFinite(x)) out[y] = Math.round(x * 10) / 1000;
      }
      return out;
    }
  }
  throw new Error(`${ws.name}: řádek „${popis.source}“ nenalezen`);
}

async function main() {
  const p = await nejnovejsi();
  if (!p) throw new Error('Na webu MF nenalezena žádná makroekonomická predikce s tabulkami (xlsx).');
  const m = JSON.parse(readFileSync(SOUBOR, 'utf8'));
  if (p.datum <= (m.zdroj?.[0]?.datum ?? '')) return console.log(`Makroekonomická predikce ${p.datum} už je v datech.`);
  const res = await fetch(p.xlsx, { signal: AbortSignal.timeout(120_000), headers: { 'User-Agent': 'strednedoby-vyhled (open-source data job)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${p.xlsx}`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as any);
  const list = (n: string) => wb.worksheets.find((w) => w.name.trim() === n) ?? (() => { throw new Error(`List ${n} nenalezen`); })();
  const ceny = list('T 3.2.1');
  const prace = list('T 3.3.1');
  const cpi = rust(ceny, /^Index spotřebitelských cen/);
  // Mzda: řádek „Nominální“ pod „Průměrná hrubá měsíční mzda“.
  let odMzdy = 1;
  for (let r = 1; r <= prace.rowCount; r++) if (/^Průměrná hrubá měsíční mzda/.test(text(prace.getCell(r, 1)))) { odMzdy = r; break; }
  const mzdy = rust(prace, /^Nominální/, odMzdy);
  // Kontroly: spojitá řada roků, rozumné hodnoty, aspoň 3 roky dopředu.
  const rokP = Number(p.datum.slice(0, 4));
  for (const [nazev, r] of [['CPI', cpi], ['mzdy', mzdy]] as const) {
    const roky = Object.keys(r).map(Number);
    if (Math.max(...roky) < rokP + 2) throw new Error(`${nazev}: predikce nesahá aspoň do ${rokP + 2}`);
    for (const [y, x] of Object.entries(r)) if (x < -0.1 || x > 0.3) throw new Error(`${nazev} ${y}: nepravděpodobná hodnota ${x}`);
  }
  const od = rokP - 3;
  const vyber = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).filter(([y]) => Number(y) >= od));
  const vyhled = Object.keys(cpi).map(Number).filter((y) => y >= rokP + 2);
  const mesic = p.mesic.replace('-', ' ');
  m.zdroj = [{
    nazev: `MF ČR – Makroekonomická predikce, ${mesic} (tab. 3.2.1 Ceny, tab. 3.3.1 Trh práce${vyhled.length ? `; ${vyhled[0]}–${vyhled[vyhled.length - 1]} výhled` : ''})`,
    url: p.pdf ?? p.xlsx,
    datum: p.datum,
  }];
  m.cpi = vyber(cpi);
  m.mzdy = vyber(mzdy);
  writeFileSync(SOUBOR, JSON.stringify(m, null, 2) + '\n');
  console.log(`Makroekonomická predikce MF ${p.datum} (${mesic}): CPI ${JSON.stringify(m.cpi)}, mzdy ${JSON.stringify(m.mzdy)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
