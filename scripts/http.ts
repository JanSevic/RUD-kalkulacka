// Šetrné stahování: jeden požadavek najednou, pauza mezi požadavky, opakování s rostoucí
// prodlevou a mezipaměť na disku (.tmp/cache), aby šlo stahování po přerušení navázat.
import { createHash } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Za proxy (HTTPS_PROXY) použije vestavěný fetch proxy jen s NODE_USE_ENV_PROXY=1
// (nastavuje se v package.json). V GitHub Actions proxy není a proměnná nic nemění.
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  console.warn('Varování: HTTPS_PROXY je nastaveno, spusťte skript s NODE_USE_ENV_PROXY=1.');
}

const CACHE = join(process.cwd(), '.tmp', 'cache');
const DELAY_MS = Number(process.env.FETCH_DELAY_MS ?? 700);
let last = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface FetchOpts {
  /** Platnost mezipaměti v hodinách; 0 = vždy stáhnout znovu. */
  cacheHours?: number;
  retries?: number;
}

export async function fetchText(url: string, opts: FetchOpts = {}): Promise<string> {
  const { cacheHours = 24, retries = 4 } = opts;
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, createHash('sha1').update(url).digest('hex'));
  if (cacheHours > 0 && existsSync(file)) {
    const { t, body } = JSON.parse(readFileSync(file, 'utf8'));
    if (Date.now() - t < cacheHours * 3600e3) return body;
  }
  let err: unknown;
  for (let i = 0; i <= retries; i++) {
    const wait = last + DELAY_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      // Časový limit: Monitor u nezveřejněného období někdy neodpoví vůbec.
      // Monitor API u starších období vrací 500, když Accept-Language není „en“ (Node posílá „*“).
      const res = await fetch(url, {
        headers: { 'User-Agent': 'rud-kalkulacka (open-source data job)', ...(url.includes('monitor.statnipokladna.gov.cz') ? { 'Accept-Language': 'en' } : {}) },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.status === 404) throw Object.assign(new Error(`404 ${url}`), { fatal: true });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const body = await res.text();
      writeFileSync(file, JSON.stringify({ t: Date.now(), url, body }));
      return body;
    } catch (e: any) {
      err = e;
      if (e?.fatal) break;
      await sleep(1000 * 2 ** i);
    }
  }
  throw err;
}

export async function fetchJson<T = any>(url: string, opts?: FetchOpts): Promise<T> {
  return JSON.parse(await fetchText(url, opts)) as T;
}

/** Číslo v českém zápisu ("1 234,56", nezlomitelné mezery) → number; prázdné → null. */
export function czNum(s: string | undefined | null): number | null {
  if (s == null) return null;
  const t = s.replace(/[\s  ]/g, '').replace(',', '.');
  if (t === '' || t === '-' || t === '–') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`Nelze převést číslo: "${s}"`);
  return n;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
