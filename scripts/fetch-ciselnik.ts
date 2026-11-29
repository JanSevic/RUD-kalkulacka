// Číselník obcí: kód obce (ZÚJ) → IČO z číselníku účetních jednotek Monitoru (ucjed.xml, ~400 MB),
// spárovaný se seznamem obcí poslední vyhlášky MF. Výsledek: data/obce/ico.json.
//
//   npm run data:ciselnik
//
// Zdroj: https://monitor.statnipokladna.gov.cz/api/opendata/monitor/ciselnik-ucetni-jednotka
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { downloadFile } from './http.ts';
import { loadVyhlasky } from './build-data.ts';

const URL = 'https://monitor.statnipokladna.gov.cz/data/xml/ucjed.xml';
const DRUH_OBEC = '4'; // druh účetní jednotky 4 = obec (vč. hl. m. Prahy)

const file = await downloadFile(URL);
const rl = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
const dnes = new Date().toISOString().slice(0, 10);
const icoPodleKodu = new Map<string, Set<string>>();
const ucjedPodleIco = new Map<string, Set<string>>();
let row: Record<string, string> = {};
let export_ = '';
for await (const line of rl) {
  if (!export_) export_ = line.match(/<ciselnik_UCJED_export_(\d+)>/)?.[1] ?? '';
  if (line.startsWith('<row>')) row = {};
  else if (line.startsWith('</row>')) {
    if (row.druhuj_id === DRUH_OBEC && row.zuj_id && row.end_date >= dnes && row.start_date <= dnes) {
      if (!icoPodleKodu.has(row.zuj_id)) icoPodleKodu.set(row.zuj_id, new Set());
      icoPodleKodu.get(row.zuj_id)!.add(row.ico);
      if (!ucjedPodleIco.has(row.ico)) ucjedPodleIco.set(row.ico, new Set());
      ucjedPodleIco.get(row.ico)!.add(row.csuis_ucjed_id);
    }
  } else {
    const m = line.match(/^<(\w+)>(.*)<\/\1>$/);
    if (m) row[m[1]] = m[2];
  }
}

const vyhl = loadVyhlasky().filter((v) => v.rokPrijmu != null).sort((a, b) => b.rokPrijmu! - a.rokPrijmu!)[0];
const chyby: string[] = [];
const obce = vyhl.obce.map((o) => {
  const ico = [...(icoPodleKodu.get(o.kod) ?? [])];
  if (ico.length !== 1) chyby.push(`${o.kod} ${o.nazev} (${o.okres}): IČO ${ico.join(', ') || 'chybí'}`);
  // Identifikátor účetní jednotky v extraktech (ZC_UCJED): Praha má pod stejným IČO i řádky kraje.
  const ucjed = [...(ucjedPodleIco.get(ico[0]) ?? [])];
  if (ucjed.length !== 1) chyby.push(`${o.kod} ${o.nazev}: účetní jednotka ${ucjed.join(', ') || 'chybí'}`);
  return { kod: o.kod, ico: ico[0] ?? null, ucjed: ucjed[0] ?? null, nazev: o.nazev, okres: o.okres, kraj: o.kraj };
});
if (chyby.length) throw new Error(`Obce bez jednoznačného IČO (${chyby.length}):\n${chyby.join('\n')}`);
writeFileSync(
  'data/obce/ico.json',
  JSON.stringify({
    zdroj: { nazev: `Číselník účetních jednotek Monitoru (export ${export_}), druh 4 = obec; seznam obcí z vyhlášky č. ${vyhl.cislo} Sb.`, url: URL, datum: dnes },
    obce,
  }).replace(/\},\{/g, '},\n{') + '\n',
);
console.log(`data/obce/ico.json: ${obce.length} obcí`);
