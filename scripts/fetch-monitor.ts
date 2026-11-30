// Stáhne z Monitoru státní pokladny skutečnost rozpočtu obce po položkách (příjmy, výdaje,
// financování) a ukazatele z rozvahy (dluh, stav účtů) a uloží data/monitor/<IČO>.json.
//
//   npm run data:monitor -- 00236802          – jedna obec
//   npm run data:monitor -- --all             – všechny obce z data/obce/ico.json (etapa 2)
//
// Šetrnost: 1 požadavek najednou, pauza FETCH_DELAY_MS (výchozí 700 ms), mezipaměť v .tmp/cache,
// hotové obce se přeskočí (navázání po přerušení), --force stáhne znovu.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchJson } from './http.ts';
import type { MonitorHodnota, MonitorObdobi, MonitorObec } from '../src/core/types.ts';

const API = 'https://monitor.statnipokladna.gov.cz/api';
const PRVNI_ROK = 2022;

interface Node { code?: string; name: string; budget: { reality: number; approved: number; afterChanges: number }; children?: Node[] }

function leaves(n: Node, out: Record<string, MonitorHodnota>): Record<string, MonitorHodnota> {
  const kids = n.children ?? [];
  if (!kids.length && n.code && /^\d{4}$/.test(n.code)) {
    const b = n.budget;
    if (b.reality || b.approved || b.afterChanges) {
      const prev = out[n.code];
      const v: MonitorHodnota = [b.reality, b.approved, b.afterChanges];
      out[n.code] = prev ? [prev[0] + v[0], prev[1] + v[1], prev[2] + v[2]] : v;
    }
  }
  for (const k of kids) leaves(k, out);
  return out;
}

async function druhovy(ico: string, obdobi: string, cast: 'p' | 'v' | 'f') {
  const j = await fetchJson<Node>(`${API}/rozpocet/druhovy?obdobi=${obdobi}&ic=${ico}&cast=${cast}`, { cacheHours: 24 * 7 });
  const l = leaves(j, {});
  // Kontrola: součet listů musí sedět na kořen (strom je konsolidovaný).
  const sum = Object.values(l).reduce((s, v) => s + v[0], 0);
  if (Math.abs(sum - j.budget.reality) > 1) throw new Error(`${ico} ${obdobi} ${cast}: součet položek ${sum} ≠ ${j.budget.reality}`);
  return { name: j.name, leaves: l };
}

async function ukazatele(ico: string, obdobi: string): Promise<Record<string, number>> {
  try {
    const j = await fetchJson<Record<string, { value: number }>>(`${API}/ukazatele?obdobi=${obdobi}&ic=${ico}`, { cacheHours: 24 * 7 });
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(j)) if (typeof v?.value === 'number') out[k] = v.value;
    return out;
  } catch {
    return {};
  }
}

/** Poslední měsíc letošního roku, za který Monitor už má data. */
async function posledniMesic(ico: string, rok: number): Promise<number | null> {
  const now = new Date();
  const maxM = rok === now.getFullYear() ? now.getMonth() + 1 : 12;
  for (let m = maxM; m >= 1; m--) {
    const o = `${String(rok % 100).padStart(2, '0')}${String(m).padStart(2, '0')}`;
    try {
      const j = await fetchJson<Node>(`${API}/rozpocet/druhovy?obdobi=${o}&ic=${ico}&cast=p`, { cacheHours: 24 });
      if (j?.budget && (j.budget.reality || j.children?.length)) return m;
    } catch { /* období zatím není */ }
  }
  return null;
}

async function obec(ico: string): Promise<MonitorObec> {
  const now = new Date();
  const letos = now.getFullYear();
  const obdobi: Record<string, MonitorObdobi> = {};
  let nazev = '';
  const periods: [number, number][] = [];
  for (let r = PRVNI_ROK; r < letos; r++) periods.push([r, 12]);
  const m = await posledniMesic(ico, letos);
  // Letošní rozpracovaný rok a loňské stejné období (průběžná kontrola, dolní odhad DNV).
  if (m) periods.push([letos, m]);
  // Stejný měsíc předchozích let: kolik na položku obvykle přijde do konce roku (očekávaná skutečnost).
  if (m && m !== 12) for (let r = PRVNI_ROK; r < letos; r++) periods.push([r, m]);
  for (const [r, mm] of periods) {
    const o = `${String(r % 100).padStart(2, '0')}${String(mm).padStart(2, '0')}`;
    const p = await druhovy(ico, o, 'p');
    const v = await druhovy(ico, o, 'v');
    const f = await druhovy(ico, o, 'f');
    // Rozvaha je čtvrtletní: pro rozpracovaný rok vezmi poslední skončené čtvrtletí.
    const uq = mm === 12 ? o : `${String(r % 100).padStart(2, '0')}${String(Math.floor(mm / 3) * 3 || 3).padStart(2, '0')}`;
    const u = await ukazatele(ico, uq);
    if (mm !== 12) u._obdobiUkazatelu = Number(uq);
    nazev = p.name;
    obdobi[`${r}-${String(mm).padStart(2, '0')}`] = { p: p.leaves, v: v.leaves, f: f.leaves, u };
  }
  return {
    ico,
    nazev,
    zdroj: {
      nazev: 'Monitor státní pokladny (MF ČR), rozpočet – druhové třídění, konsolidováno; ukazatele z rozvahy',
      url: `https://monitor.statnipokladna.gov.cz/ucetni-jednotka/${ico}`,
      datum: now.toISOString().slice(0, 10),
    },
    obdobi,
  };
}

const args = process.argv.slice(2);
const force = args.includes('--force');
let icos = args.filter((a) => /^\d{8}$/.test(a));
if (args.includes('--all')) icos = JSON.parse(readFileSync('data/obce/ico.json', 'utf8')).obce.map((x: any) => x.ico);
if (!icos.length) throw new Error('Zadejte IČO obce nebo --all');
let n = 0;
for (const ico of icos) {
  const file = `data/monitor/${ico}.json`;
  if (!force && existsSync(file)) {
    const old: MonitorObec = JSON.parse(readFileSync(file, 'utf8'));
    if (Date.now() - Date.parse(old.zdroj.datum) < 20 * 864e5) continue; // stažené v posledních 20 dnech
  }
  const d = await obec(ico);
  writeFileSync(file, JSON.stringify(d, null, 1) + '\n');
  console.log(`${++n}/${icos.length} ${ico} ${d.nazev}: ${Object.keys(d.obdobi).join(', ')}`);
}
