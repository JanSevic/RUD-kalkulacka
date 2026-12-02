// Monitor státní pokladny z otevřených extraktů (FIN 2-12 M a rozvaha). V etapě 1 slouží jako záloha
// pro fetch-monitor.ts (období, která API nevrátí celá: sadaFinM + finm); hromadné zpracování všech obcí
// (spuštění tohoto souboru) patří k etapě 2 a čte katalog sad, který od 30. 11. 2026 sady nevypisuje.
//
// Monitor státní pokladny hromadně pro všechny obce z otevřených extraktů (FIN 2-12 M a rozvaha).
// Výsledek má stejný tvar jako data/monitor/<IČO>.json stažené z API (fetch-monitor.ts), takže ho
// výpočet používá stejně. Data se necommitují: zapisují se do .tmp/monitor/<IČO>.json (MONITOR_OUT)
// a web je sestaví při buildu (build-data.ts).
//
//   npm run data:monitor-hromadne                    – všechny obce z data/obce/ico.json
//   npm run data:monitor-hromadne -- --overit        – navíc porovná s daty z API v data/monitor/
//
// Konsolidace jako API Monitoru (ověřeno na 7 obcích od Dřínova po Prahu, rok 2025): vyřazují se
// převody mezi vlastními účty a fondy obce a mezi statutárním městem a jeho obvody (KONSOLIDACE).
// Dluh a stav účtů z rozvahy (ověřeno proti /api/ukazatele na 22 obcích, shoda na haléř).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { downloadFile, fetchJson } from './http.ts';
import type { MonitorHodnota, MonitorObdobi, MonitorObec } from '../src/core/types.ts';

const KATALOG = 'https://monitor.statnipokladna.gov.cz/api/opendata/monitor';
// MONITOR_PRVNI_ROK: starší roky jen pro zpětné testy (např. 2020 s MONITOR_OUT=.tmp/monitor2020).
const PRVNI_ROK = Number(process.env.MONITOR_PRVNI_ROK ?? 2022);
/** Položky vyřazené konsolidací (převody mezi vlastními účty, fondy a městskými obvody). */
export const KONSOLIDACE = new Set(['4133', '4134', '4137', '4138', '4139', '4251', '5342', '5344', '5345', '5347', '5348', '5349', '6363']);
/** Ukazatel „dluh“ (rozvaha): úvěry, dluhopisy, půjčky, směnky, dlouhodobé závazky. */
export const UCTY_DLUH = ['281', '282', '283', '289', '322', '326', '451', '452', '453', '456', '459'];
/** Ukazatel „stav bankovních účtů“ obce: běžné účty, účty fondů, termínované vklady, pokladna, peníze na cestě. */
export const UCTY_STAV_BU = ['231', '236', '241', '244', '261', '262', '068'];

const OUT = process.env.MONITOR_OUT ?? join('.tmp', 'monitor');
/**
 * Zpracovaná období (hodnoty všech obcí z jednoho extraktu). Každý extrakt se stáhne a zpracuje jednou,
 * zip se hned smaže; znovu jen tehdy, když ho Monitor změní (jiné datum nebo velikost souboru – opravy
 * uzavřených období), nebo se změní číselník obcí. V CI se ukládá do mezipaměti jen tato složka.
 */
const ZPRACOVANO = join('.tmp', 'monitor-obdobi');
/** Verze zpracování – zvýšit při každé změně finmZip / rozvahaZip / konsolidace / účtů (zahodí mezipaměť). */
const VERZE_ZPRACOVANI = 1;

type Druh = 'FinM' | 'Rozvaha';
export interface Sada { druh: Druh; rok: number; mesic: number; iri: string; /** přímá adresa zipu */ url?: string }

/** Extrakt FIN 2-12 M za období podle pevné adresy (katalog od 30. 11. 2026 sady nevypisuje). */
export function sadaFinM(rok: number, mesic: number, varianta = 0): Sada {
  const url = kandidatiFinM(rok, mesic)[varianta];
  return { druh: 'FinM', rok, mesic, iri: url, url };
}

/** Možné adresy extraktu (od 2026 složka FinM<rok>; pro jistotu i starší tvar). */
export function kandidatiFinM(rok: number, mesic: number): string[] {
  const m = String(mesic).padStart(2, '0');
  const novy = `https://monitor.statnipokladna.gov.cz/data/extrakty/csv/FinM${rok}/${rok}_${m}_Data_CSUIS_FINM${rok}.zip`;
  const stary = `https://monitor.statnipokladna.gov.cz/data/extrakty/csv/FinM/${rok}_${m}_Data_CSUIS_FINM.zip`;
  return rok >= 2026 ? [novy, stary] : [stary, novy];
}

/** Datové sady FIN 2-12 M a rozvahy po obdobích: z katalogu, a období, která katalog nevypisuje, podle
 * pevných adres souborů ověřených dotazem HEAD. */
export async function sady(): Promise<Sada[]> {
  const kat = await fetchJson<{ 'datová_sada': string[] }>(KATALOG, { cacheHours: 12 }).catch(() => ({ 'datová_sada': [] as string[] }));
  const out: Sada[] = [];
  for (const iri of kat['datová_sada']) {
    let m = iri.match(/\/FinM(?:_\d{4})?\/(\d{4})_(\d{2})_Data_CSUIS_FINM\w*$/);
    if (m) out.push({ druh: 'FinM', rok: +m[1], mesic: +m[2], iri });
    m = iri.match(/\/Rozvaha\/(\d{4})_(\d{2})_Data_CSUIS_ROZV$/);
    if (m) out.push({ druh: 'Rozvaha', rok: +m[1], mesic: +m[2], iri });
  }
  // Období, která katalog nevypisuje (výpadek katalogu, změna pojmenování sad), se ověří na pevných adresách
  // souborů – jinak by data potichu zamrzla na posledním vypsaném období.
  // 404 = soubor není; jiná chyba se zkusí znovu a nakonec ukončí běh (jinak by chybělo období).
  const existuje = async (url: string) => {
    for (let pokus = 1; ; pokus++) {
      await new Promise((ok) => setTimeout(ok, 200 * pokus * pokus));
      const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(60_000) }).catch(() => null);
      if (r?.ok) return true;
      if (r && (r.status === 404 || r.status === 410)) return false;
      if (pokus >= 5) throw new Error(`Nelze ověřit ${url}: ${r ? r.status : 'bez odpovědi'}`);
    }
  };
  const letos = new Date().getFullYear();
  const mesicTed = new Date().getMonth() + 1;
  const vypsano = (druh: string, rok: number, mesic: number) => out.some((s) => s.druh === druh && s.rok === rok && s.mesic === mesic);
  for (let rok = PRVNI_ROK; rok <= letos; rok++) {
    for (let mesic = 1; mesic <= (rok === letos ? mesicTed : 12); mesic++) {
      if (vypsano('FinM', rok, mesic)) continue;
      for (let i = 0; i < 2; i++) {
        const s = sadaFinM(rok, mesic, i);
        if (await existuje(s.url!)) { out.push(s); break; }
      }
    }
    if (rok === letos || vypsano('Rozvaha', rok, 12)) continue;
    for (const url of [
      `https://monitor.statnipokladna.gov.cz/data/extrakty/csv/Rozvaha/${rok}_12_Data_CSUIS_ROZV.zip`,
      `https://monitor.statnipokladna.gov.cz/data/extrakty/csv/Rozvaha${rok}/${rok}_12_Data_CSUIS_ROZV${rok}.zip`,
    ]) {
      if (await existuje(url)) {
        out.push({ druh: 'Rozvaha', rok, mesic: 12, iri: url, url });
        break;
      }
    }
  }
  return out;
}

/** Adresa zipu sady (pevná, nebo z katalogu). */
async function urlSady(s: Sada): Promise<string> {
  if (s.url) return s.url;
  const d = await fetchJson<{ distribuce: { 'soubor_ke_stažení'?: string }[] }>(s.iri, { cacheHours: 24 * 7 });
  const url = d.distribuce.map((x) => x['soubor_ke_stažení']).find((u) => u?.endsWith('.zip'));
  if (!url) throw new Error(`Sada ${s.iri} nemá soubor ke stažení`);
  return url;
}

/** Verze souboru na serveru (Last-Modified a velikost); null, když se nepodaří zjistit. */
async function verzeSouboru(url: string): Promise<string | null> {
  const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(60_000) }).catch(() => null);
  if (!r?.ok) return null;
  // Last-Modified Monitor posílá jako čas dotazu – verzi určuje ETag (čas změny a velikost souboru).
  const etag = r.headers.get('etag');
  return etag ? `${etag}|${r.headers.get('content-length') ?? ''}` : null;
}

/**
 * Výsledek zpracování extraktu z mezipaměti zpracovaných období, jinak stáhne zip, zpracuje ho, uloží
 * výsledek a zip smaže.
 */
async function zpracovane<T>(s: Sada, ico: Map<string, string>, zpracuj: (zipFile: string) => Promise<Map<string, T>>, pouzite: Set<string>): Promise<Map<string, T>> {
  const url = await urlSady(s);
  const nazev = `${s.druh}-${s.rok}-${String(s.mesic).padStart(2, '0')}.json`;
  pouzite.add(nazev);
  const f = join(ZPRACOVANO, nazev);
  const cis = createHash('sha1').update(JSON.stringify([VERZE_ZPRACOVANI, [...ico].sort(), [...KONSOLIDACE], UCTY_DLUH, UCTY_STAV_BU])).digest('hex');
  const verze = await verzeSouboru(url);
  if (existsSync(f)) {
    try {
      const c = JSON.parse(readFileSync(f, 'utf8'));
      if (c.url === url && c.ciselnik === cis && (verze == null || c.verze === verze)) return new Map(Object.entries(c.data));
    } catch {
      // poškozený soubor (přerušený zápis) – zpracuje se znovu
    }
  }
  const z = await downloadFile(url, { cacheHours: 0 });
  const data = await zpracuj(z);
  mkdirSync(ZPRACOVANO, { recursive: true });
  writeFileSync(f + '.part', JSON.stringify({ url, verze, ciselnik: cis, data: Object.fromEntries(data) }));
  renameSync(f + '.part', f);
  try { unlinkSync(z); } catch { /* zip mezitím smazal jiný běh */ }
  return data;
}

async function zip(s: Sada): Promise<string> {
  if (s.url) return downloadFile(s.url, { cacheHours: s.mesic === 12 && s.rok < new Date().getFullYear() ? 24 * 6 : 24 });
  const d = await fetchJson<{ distribuce: { 'soubor_ke_stažení'?: string }[] }>(s.iri, { cacheHours: 24 * 7 });
  const url = d.distribuce.map((x) => x['soubor_ke_stažení']).find((u) => u?.endsWith('.zip'));
  if (!url) throw new Error(`Sada ${s.iri} nemá soubor ke stažení`);
  // Uzavřené období se už nemění (týden mezipaměti stačí); rozpracovaný rok stahujeme znovu po dni.
  return downloadFile(url, { cacheHours: s.mesic === 12 && s.rok < new Date().getFullYear() ? 24 * 6 : 24 });
}

/** Řádky CSV souboru v zipu (podle začátku názvu), bez hlavičky, rozdělené středníkem. */
async function* radky(zipFile: string, prefix: string): AsyncGenerator<string[]> {
  const p = spawn('unzip', ['-p', zipFile, `${prefix}*.csv`]);
  const rl = createInterface({ input: p.stdout, crlfDelay: Infinity });
  let prvni = true;
  for await (const line of rl) {
    if (prvni) { prvni = false; if (line.includes(':')) continue; }
    yield line.split(';');
  }
  await new Promise((r) => p.on('close', r));
}

async function obsahZipu(zipFile: string): Promise<string[]> {
  const p = spawn('unzip', ['-Z1', zipFile]);
  let out = '';
  for await (const ch of p.stdout) out += ch;
  return out.split('\n').filter(Boolean);
}

/** Částka z extraktu: "1234.56 " nebo "1234.56-" (záporná). */
function num(s: string | undefined): number {
  if (!s) return 0;
  const t = s.trim();
  if (!t) return 0;
  return t.endsWith('-') ? -Number(t.slice(0, -1)) : Number(t);
}

const r2 = (x: number) => Math.round(x * 100) / 100;

function pridej(m: Record<string, MonitorHodnota>, k: string, v: MonitorHodnota) {
  const o = m[k];
  m[k] = o ? [o[0] + v[0], o[1] + v[1], o[2] + v[2]] : v;
}

function vycisti(m: Record<string, MonitorHodnota>): Record<string, MonitorHodnota> {
  const out: Record<string, MonitorHodnota> = {};
  for (const k of Object.keys(m).sort()) {
    const v = m[k].map(r2) as MonitorHodnota;
    if (v[0] || v[1] || v[2]) out[k] = v;
  }
  return out;
}

export async function finm(s: Sada, ico: Map<string, string>): Promise<Map<string, MonitorObdobi>> {
  return finmZip(await zip(s), ico);
}

async function finmZip(z: string, ico: Map<string, string>): Promise<Map<string, MonitorObdobi>> {
  const res = new Map<string, MonitorObdobi>();
  const get = (i: string) => {
    if (!res.has(i)) res.set(i, { p: {}, v: {}, f: {}, u: {} });
    return res.get(i)!;
  };
  const soubory = await obsahZipu(z);
  if (soubory.some((f) => f.startsWith('FINM01_UJ'))) {
    // Formát od roku 2026: příjmy, výdaje i financování v jednom souboru (FINM01_UJ),
    // sloupce: 9 položka, 15 schválený, 16 po změnách, 17 výsledek; navíc partner (14).
    for await (const c of radky(z, 'FINM01_UJ')) {
      if (c.length < 18 || ico.get(c[4]) !== c[3]) continue;
      const pol = c[9];
      if (!/^[1-68]\d{3}$/.test(pol) || KONSOLIDACE.has(pol)) continue;
      const o = get(c[4]);
      pridej(pol < '5' ? o.p : pol < '8' ? o.v : o.f, pol, [num(c[17]), num(c[15]), num(c[16])]);
    }
    for (const o of res.values()) { o.p = vycisti(o.p); o.v = vycisti(o.v); o.f = vycisti(o.f); }
    return res;
  }
  // Formát do roku 2025. FINM201: příjmy a výdaje po paragrafech a položkách → součet po položkách.
  for await (const c of radky(z, 'FINM201')) {
    if (c.length < 13 || ico.get(c[4]) !== c[3]) continue;
    const pol = c[9];
    if (!/^[1-6]\d{3}$/.test(pol) || KONSOLIDACE.has(pol)) continue;
    pridej(pol < '5' ? get(c[4]).p : get(c[4]).v, pol, [num(c[12]), num(c[10]), num(c[11])]);
  }
  // FINM202: financování (řádek 8000 je součet).
  for await (const c of radky(z, 'FINM202')) {
    if (c.length < 11 || ico.get(c[4]) !== c[3]) continue;
    const pol = c[7];
    if (!/^8\d{3}$/.test(pol) || pol === '8000') continue;
    pridej(get(c[4]).f, pol, [num(c[10]), num(c[8]), num(c[9])]);
  }
  for (const o of res.values()) { o.p = vycisti(o.p); o.v = vycisti(o.v); o.f = vycisti(o.f); }
  return res;
}

async function rozvahaZip(z: string, ico: Map<string, string>): Promise<Map<string, Record<string, number>>> {
  const res = new Map<string, Record<string, number>>();
  const dl = new Set(UCTY_DLUH);
  const bu = new Set(UCTY_STAV_BU);
  for await (const c of radky(z, 'ROZV')) {
    if (c.length < 14 || ico.get(c[4]) !== c[3]) continue;
    const ucet = c[9];
    if (!dl.has(ucet) && !bu.has(ucet)) continue;
    if (!res.has(c[4])) res.set(c[4], { dluh: 0, stav_bu: 0 });
    const u = res.get(c[4])!;
    // ZU_AONET = běžné období (netto); pasiva mají hodnotu jen v tomto sloupci.
    if (dl.has(ucet)) u.dluh += num(c[12]);
    if (bu.has(ucet)) u.stav_bu += num(c[12]);
  }
  for (const u of res.values()) { u.dluh = r2(u.dluh); u.stav_bu = r2(u.stav_bu); }
  return res;
}

/**
 * Porovná výsledek s daty z API (data/monitor/<IČO>.json). Vrací seznam rozdílů.
 * Rozpracovaný rok se porovná jen tehdy, když extrakt končí stejným měsícem jako uložená data z API.
 */
export function porovnej(ext: MonitorObec, api: MonitorObec, jenUzavrene = false): string[] {
  const out: string[] = [];
  for (const [k, a] of Object.entries(api.obdobi)) {
    const e = ext.obdobi[k];
    if (!k.endsWith('-12') && (jenUzavrene || !e)) continue;
    if (Number(k.slice(0, 4)) < PRVNI_ROK) continue; // starší roky hromadné zpracování nedělá
    if (!e) { out.push(`${k}: chybí v extraktu`); continue; }
    for (const cast of ['p', 'v', 'f'] as const) {
      const kody = new Set([...Object.keys(a[cast]), ...Object.keys(e[cast])]);
      for (const kod of kody) {
        const x = a[cast][kod] ?? [0, 0, 0];
        const y = e[cast][kod] ?? [0, 0, 0];
        for (let i = 0; i < 3; i++) if (Math.abs(x[i] - y[i]) > 0.01) out.push(`${k} ${cast} ${kod}[${i}]: API ${x[i]} × extrakt ${y[i]}`);
      }
    }
    if (k.endsWith('-12')) {
      for (const u of ['dluh', 'stav_bu']) {
        if (a.u[u] != null && Math.abs(a.u[u] - (e.u[u] ?? 0)) > 0.01) out.push(`${k} ${u}: API ${a.u[u]} × extrakt ${e.u[u]}`);
      }
    }
  }
  return out;
}

if (process.argv[1]?.endsWith('monitor-extrakty.ts')) {
  const args = process.argv.slice(2);
  const ciselnik: { obce: { kod: string; ico: string; ucjed: string; nazev: string }[] } = JSON.parse(readFileSync('data/obce/ico.json', 'utf8'));
  // IČO → identifikátor účetní jednotky (ZC_UCJED); řádky jiných jednotek se stejným IČO se vynechají.
  const ico = new Map(ciselnik.obce.map((o) => [o.ico, o.ucjed]));
  const vse = await sady();
  const fin = vse.filter((s) => s.druh === 'FinM');
  const roz = vse.filter((s) => s.druh === 'Rozvaha');
  const ma = (arr: Sada[], r: number, m: number) => arr.find((s) => s.rok === r && s.mesic === m);
  // Celé roky od PRVNI_ROK, pro které je FIN i rozvaha za prosinec.
  const roky: number[] = [];
  for (let r = PRVNI_ROK; ma(fin, r, 12) && ma(roz, r, 12); r++) roky.push(r);
  if (!roky.length) throw new Error('V katalogu Monitoru chybí roční extrakty');
  const posledni = roky[roky.length - 1];
  // Rozpracovaný rok: poslední měsíc, ke kterému existuje stejný měsíc ve všech celých rocích
  // (z nich se počítá, kolik na položku obvykle přijde do konce roku).
  const letos = fin
    .filter((s) => s.rok === posledni + 1 && s.mesic < 12 && roky.every((r) => ma(fin, r, s.mesic)))
    .sort((a, b) => a.mesic - b.mesic)
    .pop();
  const obdobi: [Sada, Sada | undefined][] = roky.map((r) => [ma(fin, r, 12)!, ma(roz, r, 12)]);
  if (letos) obdobi.push([letos, undefined], ...roky.map((r) => [ma(fin, r, letos.mesic)!, undefined] as [Sada, undefined]));

  const data = new Map<string, MonitorObec>();
  const dnes = new Date().toISOString().slice(0, 10);
  for (const o of ciselnik.obce) {
    data.set(o.ico, {
      ico: o.ico,
      nazev: o.nazev,
      zdroj: {
        nazev: 'Monitor státní pokladny (MF ČR) – extrakty FIN 2-12 M a rozvaha; konsolidováno jako na portálu Monitor',
        url: `https://monitor.statnipokladna.gov.cz/ucetni-jednotka/${o.ico}`,
        datum: dnes,
      },
      obdobi: {},
    });
  }
  const pouzite = new Set<string>();
  for (const [f, r] of obdobi) {
    const klic = `${f.rok}-${String(f.mesic).padStart(2, '0')}`;
    const t = Date.now();
    const fm = await zpracovane(f, ico, (z) => finmZip(z, ico), pouzite);
    const rz = r ? await zpracovane(r, ico, (z) => rozvahaZip(z, ico), pouzite) : new Map();
    for (const [i, o] of data) {
      const x = fm.get(i);
      if (!x) continue;
      x.u = rz.get(i) ?? {};
      o.obdobi[klic] = x;
    }
    console.log(`${klic}: ${fm.size} obcí (${((Date.now() - t) / 1000).toFixed(0)} s)`);
  }
  // Zpracovaná období, která už nejsou potřeba (starší měsíce rozpracovaného roku), se smažou.
  for (const f of readdirSync(ZPRACOVANO)) if (!pouzite.has(f)) unlinkSync(join(ZPRACOVANO, f));
  mkdirSync(OUT, { recursive: true });
  let bezDat = 0;
  for (const [i, o] of data) {
    if (!o.obdobi[`${posledni}-12`]) bezDat++;
    writeFileSync(join(OUT, `${i}.json`), JSON.stringify(o));
  }
  console.log(`${OUT}: ${data.size} obcí, bez dat za ${posledni}: ${bezDat}`);
  // Aktuálnost: od července má být uzavřený loňský rok a letošní data nejvýš 3 měsíce stará.
  const ted = new Date();
  const [Y, M] = [ted.getFullYear(), ted.getMonth() + 1];
  if (M >= 7 && (posledni < Y - 1 || !letos || letos.rok !== Y || letos.mesic < M - 3)) {
    const zprava = `Monitor: extrakty končí rokem ${posledni}${letos ? ` a obdobím ${letos.rok}-${String(letos.mesic).padStart(2, '0')}` : ''} – prověřte katalog a adresy extraktů.`;
    if (args.includes('--jen-varovat')) console.log(`::warning::${zprava}`);
    else { console.error(zprava); process.exitCode = 1; }
  }
  if (args.includes('--overit')) {
    let chyb = 0;
    for (const f of ciselnik.obce.map((o) => o.ico).filter((i) => existsSync(`data/monitor/${i}.json`))) {
      const vse = porovnej(data.get(f)!, JSON.parse(readFileSync(`data/monitor/${f}.json`, 'utf8')), args.includes('--jen-uzavrene'));
      // Prosinec novější, než mají extrakty (API zveřejní rozvahu dřív než extrakt), jen ohlásit – nasazení
      // nesmí zastavit rozdílné tempo zveřejňování; rozdíl v hodnotách nebo starší chybějící rok ano.
      const novejsi = (r: string) => /^(\d{4})-12: chybí v extraktu$/.exec(r) && Number(r.slice(0, 4)) > Number(posledni);
      const rozdily = vse.filter((r) => !novejsi(r));
      for (const r of vse.filter(novejsi)) console.log(`Upozornění ${f}: ${r} (extrakt ještě není zveřejněný)`);
      chyb += rozdily.length;
      console.log(`Ověření ${f} proti API: ${rozdily.length ? rozdily.slice(0, 20).join('\n  ') : 'shoda'}`);
    }
    // --jen-varovat (nasazení): rozdíl jen ohlásit (GitHub upozornění) – opravené starší období v extraktu
    // nesmí zastavit nasazení; týdenní aktualizace dat (bez přepínače) skončí chybou a pošle e-mail.
    if (chyb && args.includes('--jen-varovat')) console.log(`::warning::Monitor: extrakty se od dat z API liší (${chyb} rozdílů) – viz výpis ověření.`);
    else if (chyb) process.exit(1);
  }
}
