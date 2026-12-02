// Stáhne ze Sbírky právních předpisů ÚSC (sbirkapp.gov.cz) vyhlášky obce o koeficientech daně
// z nemovitých věcí, vyčte z textu koeficienty a uloží data/ozv/<IČO>.json.
//   npm run data:ozv -- 00236802
// Text: .docx/.odt přes JSZip, .pdf přes `pdftotext` (balík poppler-utils). Skenované PDF bez
// textové vrstvy se označí k ruční kontrole.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { decodeEntities, fetchJson, fetchText, stripTags } from './http.ts';
import { parseOzv, type OzvPredpis } from '../src/core/ozv.ts';

const BASE = 'https://sbirkapp.gov.cz';

async function datovaSchranka(ico: string): Promise<{ ds: string; nazev: string }> {
  const list = await fetchJson<{ kod: string; name: string }[]>(`${BASE}/xhr/naseptavac/ovm?q=${ico}`, { cacheHours: 24 * 30 });
  const hit = list.find((x) => x.name.includes(`IČO: ${ico}`));
  if (!hit) throw new Error(`Sbírka ÚSC: vydavatel s IČO ${ico} nenalezen`);
  return { ds: hit.kod, nazev: hit.name };
}

async function seznam(ds: string): Promise<{ id: string; cislo: string; nazev: string }[]> {
  const out = new Map<string, { id: string; cislo: string; nazev: string }>();
  for (let page = 1; page < 50; page++) {
    const html = await fetchText(`${BASE}/vydavatel/${ds}?hlavni_typ=pp&page=${page}`, { cacheHours: 24 * 7 });
    const before = out.size;
    const texts = new Map<string, string[]>();
    for (const m of html.matchAll(/<a[^>]*href="\/detail\/([A-Z0-9]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const arr = texts.get(m[1]) ?? [];
      arr.push(stripTags(m[2]));
      texts.set(m[1], arr);
    }
    for (const [id, t] of texts) {
      if (out.has(id)) continue;
      const cislo = t.find((x) => /^\d+\/\d{4}$/.test(x)) ?? '';
      out.set(id, { id, cislo, nazev: t.filter((x) => x !== cislo).join(' ') });
    }
    if (out.size === before || !html.includes(`page=${page + 1}`)) break;
  }
  return [...out.values()];
}

// Texty vyhlášek se ukládají do mezipaměti mimo repozitář, aby šlo vylepšený parser spustit znovu
// bez stahování (npm run data:ozv -- --preparsovat).
const TEXTY = join('.tmp', 'ozv-texty');

async function textPrilohy(id: string): Promise<{ soubor: string; text: string | null }> {
  const cache = join(TEXTY, `${id}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
  const v = await textPrilohyStahnout(id);
  // Dočasná chyba serveru se neukládá – příště se text stáhne znovu (jinak by vyhláška vypadala jako sken).
  // Obec se pak započítá jako chyba a ponechá se její dosavadní soubor (nepřepíše se „nečitelnou“ vyhláškou).
  if (v.docasnaChyba) throw new Error(`Sbírka: příloha ${id} dočasně nedostupná (server)`);
  mkdirSync(TEXTY, { recursive: true });
  writeFileSync(cache, JSON.stringify(v));
  return { soubor: v.soubor, text: v.text };
}

async function textPrilohyStahnout(id: string): Promise<{ soubor: string; text: string | null; docasnaChyba?: boolean }> {
  let res: Response | undefined;
  for (let i = 0; i < 3; i++) {
    res = await fetch(`${BASE}/detail/${id}/text`, { headers: { 'User-Agent': 'strednedoby-vyhled (open-source data job)' }, signal: AbortSignal.timeout(120e3) }).catch(() => undefined);
    if (res && res.status !== 429 && res.status < 500) break;
    await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
  }
  if (!res || res.status === 429 || res.status >= 500) return { soubor: '', text: null, docasnaChyba: true };
  if (!res.ok) return { soubor: '', text: null };
  const soubor = res.headers.get('content-disposition')?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)/)?.[1] ?? 'priloha';
  const buf = Buffer.from(await res.arrayBuffer());
  if (/\.(docx|odt)$/i.test(soubor)) {
    const zip = await JSZip.loadAsync(buf);
    const xml = (await zip.file('word/document.xml')?.async('string')) ?? (await zip.file('content.xml')?.async('string')) ?? '';
    // Text odstavce = spojené textové úseky (Word dělí text do <w:t> i uprostřed čísla „3,5“).
    const paras = [...xml.matchAll(/<(?:w:p|text:p|text:h)[ >][\s\S]*?<\/(?:w:p|text:p|text:h)>/g)].map((m) =>
      decodeEntities(m[0].replace(/<w:tab\/>|<text:tab\/>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(),
    );
    return { soubor, text: paras.filter(Boolean).join('\n') };
  }
  if (/\.pdf$/i.test(soubor)) {
    const dir = join(tmpdir(), 'rud-ozv');
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `${id}.pdf`);
    writeFileSync(f, buf);
    try {
      const text = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return { soubor, text: text.trim().length > 50 ? text : null };
    } catch (e: any) {
      if (e?.code === 'ENOENT') throw new Error('Chybí pdftotext (balík poppler-utils).');
      return { soubor, text: null }; // poškozené nebo nečitelné PDF – koeficienty k ruční kontrole
    }
  }
  return { soubor, text: null };
}

function datum(cz: string | undefined): string | null {
  const m = cz?.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

async function obec(ico: string) {
  const { ds, nazev } = await datovaSchranka(ico);
  const vse = await seznam(ds);
  const kandidati = vse.filter((p) => /nemovit|koeficient/i.test(p.nazev));
  const predpisy: (OzvPredpis & { platnost: string; varovani: string[]; text: string | null })[] = [];
  for (const p of kandidati) {
    const html = await fetchText(`${BASE}/detail/${p.id}`, { cacheHours: 24 * 7 });
    const t = stripTags(html.replace(/<script[\s\S]*?<\/script>/g, ''));
    // I zrušovací vyhlášky („… o stanovení koeficientu pro výpočet daně z nemovitých věcí“, jen 2. pád).
    if (!/daň\S*\s+z\s+nemovit|koeficient/i.test(t)) continue;
    const ucinnostOd = datum(t.match(/Datum nabytí účinnosti\s+([\d. ]+)/)?.[1]) ?? '';
    // Datum vyhlášení (zveřejnění ve Sbírce) – rozhoduje, od kterého roku se koeficienty použijí (§ 16a).
    const zverejneno = datum(t.match(/zveřejnění ve sbírce\s+([\d. ]+)/i)?.[1]) ?? undefined;
    const platnost = t.match(/Platnost\s+(.+?)\s+(?:Verze|Předchozí|ID zprávy)/)?.[1] ?? '';
    const { soubor, text } = await textPrilohy(p.id);
    const koeficienty = text ? parseOzv(text) : null;
    predpisy.push({
      cislo: p.cislo, nazev: p.nazev, url: `${BASE}/detail/${p.id}`, ucinnostOd, zverejneno, platnost, soubor, koeficienty, text,
      varovani: text ? koeficienty!.varovani : ['Text přílohy nelze přečíst (sken?) – koeficienty zadejte ručně.'],
    });
  }
  predpisy.sort((a, b) => a.ucinnostOd.localeCompare(b.ucinnostOd));
  return { ico, datovaSchranka: ds, vydavatel: nazev, zdroj: { nazev: 'Sbírka právních předpisů územních samosprávných celků (MV ČR)', url: `${BASE}/vydavatel/${ds}`, datum: new Date().toISOString().slice(0, 10) }, predpisy };
}

// Hromadně: npm run data:ozv -- --all   (všechny obce z data/obce/ico.json; navazuje po přerušení –
// obce stažené v posledních 30 dnech přeskočí; texty vyhlášek se neukládají, jen vyčtené koeficienty).
const args = process.argv.slice(2);
if (args.includes('--preparsovat')) {
  // Znovu vyčte koeficienty ze stažených textů (mezipaměť .tmp/ozv-texty) bez přístupu k síti.
  const { readdirSync } = await import('node:fs');
  let n = 0;
  for (const f of readdirSync('data/ozv')) {
    const d = JSON.parse(readFileSync(`data/ozv/${f}`, 'utf8'));
    for (const p of d.predpisy) {
      const id = p.url.split('/').pop();
      const cache = join(TEXTY, `${id}.json`);
      const text = p.text ?? (existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')).text : null);
      if (!p.zverejneno) {
        const det = join('.tmp', 'cache', createHash('sha1').update(p.url).digest('hex'));
        if (existsSync(det)) {
          const z = datum(stripTags(JSON.parse(readFileSync(det, 'utf8')).body).match(/zveřejnění ve sbírce\s+([\d. ]+)/i)?.[1]);
          if (z) p.zverejneno = z;
        }
      }
      if (!text) continue;
      p.koeficienty = parseOzv(text);
      p.varovani = p.koeficienty.varovani;
    }
    writeFileSync(`data/ozv/${f}`, JSON.stringify(d, null, 1) + '\n');
    n++;
  }
  console.log(`Znovu vyčteno: ${n} obcí`);
  process.exit(0);
}
const vse = args.includes('--all');
// Hromadné stahování může psát mimo repozitář (OZV_OUT=.tmp/ozv-nove) a výsledek se přenese najednou.
const OUT = process.env.OZV_OUT ?? 'data/ozv';
let icos = args.filter((a) => /^\d{8}$/.test(a));
if (vse) icos = JSON.parse(readFileSync('data/obce/ico.json', 'utf8')).obce.map((o: { ico: string }) => o.ico);
if (!icos.length) throw new Error('Zadejte IČO obce nebo --all');
mkdirSync(OUT, { recursive: true });
// Obce s ruční konfigurací (data/obce/<kód>.json, např. Dřínov): texty vyhlášek zůstávají ke kontrole a testům.
const rucne = new Set(readdirSync('data/obce').filter((f) => /^\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(`data/obce/${f}`, 'utf8')).ico));
let n = 0;
let chyb = 0;
for (const ico of icos) {
  n++;
  const file = `${OUT}/${ico}.json`;
  const stary = [file, `data/ozv/${ico}.json`].find((f) => existsSync(f));
  if (vse && stary) {
    const old = JSON.parse(readFileSync(stary, 'utf8'));
    if (Date.now() - Date.parse(old.zdroj?.datum ?? 0) < 30 * 864e5) continue;
  }
  let d;
  try {
    d = await obec(ico);
  } catch (e) {
    chyb++;
    console.log(`${n}/${icos.length} ${ico} CHYBA: ${(e as Error).message}`);
    continue;
  }
  if (vse && !rucne.has(ico)) for (const p of d.predpisy) p.text = null; // texty jen u ručně kontrolovaných obcí
  writeFileSync(file, JSON.stringify(d, null, 1) + '\n');
  if (!vse || n % 100 === 0) console.log(`${n}/${icos.length} ${ico} ${d.vydavatel} (chyb ${chyb})`);
  if (!vse) {
    for (const p of d.predpisy) console.log(`  ${p.cislo} od ${p.ucinnostOd} (${p.platnost}): ${JSON.stringify(p.koeficienty && { vel: p.koeficienty.koefVelikosti, obec: p.koeficienty.obec, sk: p.koeficienty.skupiny, zrusuje: p.koeficienty.zrusuje })} ${p.varovani.join(' | ')}`);
    if (!d.predpisy.length) console.log('  žádná vyhláška o koeficientech DNV – platí koeficienty ze zákona (místní 1,0).');
  }
}
