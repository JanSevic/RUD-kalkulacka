// Městské části a městské obvody statutárních měst s vlastní samosprávou → data/obce/mc.json.
//  - seznam a kódy: číselník obcí Finanční správy (portál MOJE daně, číselník č. 4 „obce“, typ 1 = část),
//  - IČO a účetní jednotka: číselník účetních jednotek Monitoru (ucjed.xml) – vlastní IČO a vlastní výkazy
//    mají jen městské části hl. m. Prahy (druh účetní jednotky 30); části ostatních měst vykazuje Monitor
//    společně s městem (stejné IČO), jejich rozpočet se proto zadává ručně.
//   npx tsx scripts/fetch-mc.ts
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';
import { downloadFile } from './http.ts';

/** Dělená statutární města: kód obce, IČO, název, začátek názvu částí, okres částí bez jména města, jádro bez samosprávy. */
const MESTA = [
  { kod: '554782', ico: '00064581', nazev: 'Hlavní město Praha', prefix: 'PRAHA', okres: null },
  { kod: '582786', ico: '44992785', nazev: 'Brno', prefix: 'BRNO', okres: null },
  { kod: '554821', ico: '00845451', nazev: 'Ostrava', prefix: 'OSTRAVA', okres: 'OKRES OSTRAVA-MĚSTO' },
  { kod: '554791', ico: '00075370', nazev: 'Plzeň', prefix: 'PLZEŇ', okres: null },
  { kod: '554804', ico: '00081531', nazev: 'Ústí nad Labem', prefix: 'ÚSTÍ NAD LABEM', okres: null },
  { kod: '555134', ico: '00274046', nazev: 'Pardubice', prefix: 'PARDUBICE', okres: null },
  { kod: '563889', ico: '00262978', nazev: 'Liberec', prefix: 'LIBEREC', okres: null },
  { kod: '505927', ico: '00300535', nazev: 'Opava', prefix: 'OPAVA', okres: 'OKRES OPAVA' },
] as const;

const dnes = new Date().toISOString().slice(0, 10);
const zip = readFileSync(await downloadFile('https://adisspr.mfcr.cz/mepo/pub/api/ciselniky/soubor/obce', { cacheHours: 24 * 7 }));
const text = (zip[0] === 0x1f && zip[1] === 0x8b ? gunzipSync(zip) : zip).toString('utf8');
const [h, ...radky] = text.split(/\r?\n/).filter(Boolean);
const sl = h.split('|');
const obce = radky.map((r) => Object.fromEntries(r.split('|').map((v, i) => [sl[i], v.trim()])));
const platne = obce.filter((r) => r.typ_obce === '1' && r.d_pocpl <= dnes && (!r.d_ukopl || r.d_ukopl >= dnes));

// Pražské městské části v Monitoru (vlastní IČO).
const praha = new Map<string, { ico: string; ucjed: string; nazev: string }>();
const rl = createInterface({ input: createReadStream(await downloadFile('https://monitor.statnipokladna.gov.cz/data/xml/ucjed.xml'), 'utf8'), crlfDelay: Infinity });
let row: Record<string, string> = {};
for await (const line of rl) {
  const t = line.trim();
  if (t === '<row>') row = {};
  else if (t === '</row>') {
    if (row.druhuj_id === '30' && row.zrizovatel_ico === '00064581' && row.start_date <= dnes && row.end_date >= dnes) {
      praha.set(klic(row.nazev.replace(/^Městská část\s+/i, '')), { ico: row.ico, ucjed: row.csuis_ucjed_id, nazev: row.nazev });
    }
  } else {
    const m = /^<(\w+)>(.*)<\/\1>$/.exec(t);
    if (m) row[m[1]] = m[2];
  }
}

function klic(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim();
}
const titulek = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()).replace(/(?<=\s)(U|Nad|Pod|V|Na|A)(?=\s)/gu, (x) => x.toLowerCase());

const casti: { kod: string; nazev: string; mesto: string; mestoNazev: string; ico?: string; ucjed?: string; nazevUj?: string; data: string }[] = [];
for (const r of platne) {
  const m = MESTA.find((x) => r.naz_obce.startsWith(x.prefix)) ?? MESTA.find((x) => x.okres && r.naz_zko === x.okres);
  if (!m) continue;
  // Jádro města bez vlastní samosprávy (část se jménem města – Liberec, Opava).
  if (r.naz_obce === m.prefix) continue;
  const p = m.kod === '554782' ? praha.get(klic(r.naz_obce)) : undefined;
  if (m.kod === '554782' && !p) console.warn(`Praha: ${r.naz_obce} – v Monitoru nenalezena`);
  casti.push({
    kod: r.c_obce,
    nazev: m.okres && !r.naz_obce.startsWith(m.prefix) ? `${m.nazev}-${titulek(r.naz_obce)}` : titulek(r.naz_obce),
    mesto: m.kod,
    mestoNazev: m.nazev,
    ...(p ? { ico: p.ico, ucjed: p.ucjed, nazevUj: p.nazev } : {}),
    data: p ? 'monitor' : 'rucne',
  });
}
casti.sort((a, b) => a.nazev.localeCompare(b.nazev, 'cs'));
writeFileSync('data/obce/mc.json', JSON.stringify({ zdroj: { nazev: 'Číselník obcí Finanční správy (portál MOJE daně) a číselník účetních jednotek Monitoru', datum: dnes }, mesta: MESTA, casti }, null, 1) + '\n');
const podle = Object.fromEntries(MESTA.map((m) => [m.nazev, casti.filter((c) => c.mesto === m.kod).length]));
console.log(`Městských částí a obvodů: ${casti.length} (s daty Monitoru ${casti.filter((c) => c.data === 'monitor').length})`, podle);
