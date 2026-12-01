// Stáhne z Monitoru státní pokladny skutečnost rozpočtu obce po položkách (příjmy, výdaje,
// financování) a ukazatele z rozvahy (dluh, stav účtů) a uloží data/monitor/<IČO>.json.
//
//   npm run data:monitor -- 00236802          – jedna obec
//   npm run data:monitor -- --all             – všechny obce z data/obce/ico.json (etapa 2)
//
// Šetrnost: 1 požadavek najednou, pauza FETCH_DELAY_MS (výchozí 700 ms), mezipaměť v .tmp/cache,
// hotové obce se přeskočí (navázání po přerušení), --force stáhne znovu.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchJson } from './http.ts';
import { finm, sadaFinM } from './monitor-extrakty.ts';
import type { MonitorHodnota, MonitorObdobi, MonitorObec } from '../src/core/types.ts';

const API = 'https://monitor.statnipokladna.gov.cz/api';
// Od 2021: paměť počítá od ledna 2025 a metodika potřebuje 4 předchozí celé roky (2021–2024).
const PRVNI_ROK = 2021;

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

const kodObdobi = (r: number, m: number) => `${String(r % 100).padStart(2, '0')}${String(m).padStart(2, '0')}`;

/** Má Monitor za období data? (Nezveřejněné období vrací prázdný strom nebo chybu.) */
async function existuje(ico: string, r: number, m: number, cacheHours: number): Promise<boolean> {
  try {
    const j = await fetchJson<Node>(`${API}/rozpocet/druhovy?obdobi=${kodObdobi(r, m)}&ic=${ico}&cast=p`, { cacheHours, retries: 1 });
    return !!(j?.budget && (j.budget.reality || j.children?.length));
  } catch {
    return false;
  }
}

/**
 * Poslední zveřejněné období. Nezávisí na kalendáři: v lednu ještě nemusí být ani prosinec,
 * proto se hledá zpětně až 15 měsíců od dneška.
 */
async function posledniObdobi(ico: string): Promise<[number, number]> {
  const d = new Date();
  let r = d.getFullYear();
  let m = d.getMonth() + 1;
  for (let i = 0; i < 15; i++) {
    if (await existuje(ico, r, m, 24)) return [r, m];
    if (--m === 0) { m = 12; r--; }
  }
  throw new Error(`${ico}: Monitor nemá data za posledních 15 měsíců`);
}

/** Účetní jednotka Monitoru (pro extrakty) podle IČO: data/obce/<kód>.json, případně číselník obcí. */
function ucjedPro(ico: string): string | null {
  for (const f of readdirSync('data/obce').filter((x) => /^\d+\.json$/.test(x))) {
    const c = JSON.parse(readFileSync(`data/obce/${f}`, 'utf8'));
    if (c.ico === ico && c.ucjed) return c.ucjed;
  }
  if (existsSync('data/obce/ico.json')) return JSON.parse(readFileSync('data/obce/ico.json', 'utf8')).obce?.find((o: any) => o.ico === ico)?.ucjed ?? null;
  return null;
}

/**
 * Záloha, když API období nevrátí celé (u starších měsíců chybí výdaje a financování): otevřený extrakt
 * FIN 2-12 M se stejnou konsolidací (ověřeno proti API, shoda na haléř). Rozvahu extrakt neřeší.
 */
async function zExtraktu(ico: string, r: number, mm: number): Promise<Pick<MonitorObdobi, 'p' | 'v' | 'f'> | null> {
  const ucjed = ucjedPro(ico);
  if (!ucjed) return null;
  for (let i = 0; i < 2; i++) {
    const s = sadaFinM(r, mm, i);
    const h = await fetch(s.url!, { method: 'HEAD', signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (h?.ok) return (await finm(s, new Map([[ico, ucjed]]))).get(ico) ?? null;
  }
  return null;
}

async function obec(ico: string, stare?: MonitorObec): Promise<MonitorObec> {
  const now = new Date();
  const obdobi: Record<string, MonitorObdobi> = {};
  let nazev = stare?.nazev ?? '';
  // Všechny měsíce od PRVNI_ROK do posledního zveřejněného období: výhled lze spočítat i k dřívějšímu
  // měsíci (paměť) a pro zbytek roku je k dispozici stejný měsíc předchozích let.
  // Poslední období: z API, ale nikdy starší než poslední uložené (výpadek API nesmí data zkrátit).
  let [lr, lm] = await posledniObdobi(ico).catch((e) => {
    if (!stare) throw e;
    console.warn(`${ico}: ${(e as Error).message}`);
    return [0, 0] as [number, number];
  });
  const ulozene = stare ? Object.keys(stare.obdobi).sort().pop() : undefined;
  if (ulozene && ulozene > `${lr}-${String(lm).padStart(2, '0')}`) [lr, lm] = [Number(ulozene.slice(0, 4)), Number(ulozene.slice(5))];
  const periods: [number, number][] = [];
  for (let r = PRVNI_ROK; r <= lr; r++) for (let mm = 1; mm <= (r === lr ? lm : 12); mm++) periods.push([r, mm]);
  // Znovu se stahují jen poslední 4 měsíce a do dubna loňský prosinec (roční uzávěrka), s --force i prosince
  // posledních 3 let (opravy uzavřených období); starší období se převezmou z uloženého souboru.
  const znovu = (r: number, mm: number) => r * 12 + mm > lr * 12 + lm - 4 || (r === lr - 1 && mm === 12 && lm <= 4) || (force && mm === 12 && r >= lr - 3);
  for (const [r, mm] of periods) {
    // --rocne: jen prosince a poslední zveřejněný měsíc (s týmž měsícem předchozích let) – jako hromadné
    // zpracování obcí; pro městské části (API, bez extraktů).
    if (ROCNE && mm !== 12 && mm !== lm) continue;
    const o = kodObdobi(r, mm);
    const klic = `${r}-${String(mm).padStart(2, '0')}`;
    if (stare?.obdobi[klic] && !znovu(r, mm)) {
      obdobi[klic] = stare.obdobi[klic];
      continue;
    }
    let pvf: Pick<MonitorObdobi, 'p' | 'v' | 'f'> | null = null;
    try {
      if (!(r === lr && mm === lm) && !(await existuje(ico, r, mm, 24 * 30))) throw new Error('období v API není');
      const p = await druhovy(ico, o, 'p');
      const v = await druhovy(ico, o, 'v');
      const f = await druhovy(ico, o, 'f');
      nazev = p.name;
      pvf = { p: p.leaves, v: v.leaves, f: f.leaves };
    } catch (e) {
      pvf = await zExtraktu(ico, r, mm);
      console.warn(`${ico} ${klic}: API – ${(e as Error).message}; ${pvf ? 'doplněno z extraktu' : 'vynecháno'}`);
      if (!pvf && stare?.obdobi[klic]) obdobi[klic] = stare.obdobi[klic];
      if (!pvf) continue;
    }
    // Rozvaha je čtvrtletní: pro rozpracovaný rok vezmi poslední skončené čtvrtletí.
    const q = Math.floor(mm / 3) * 3;
    const uq = mm === 12 ? o : q ? kodObdobi(r, q) : kodObdobi(r - 1, 12); // leden, únor: loňský prosinec
    let u = await ukazatele(ico, uq);
    // Rozvaha bez aktiv = ještě nezpracovaná (API pak vrací nuly) – jako by chyběla.
    const maRozvahu = (x: Record<string, number> | undefined) => !!x && (x.aktiva ?? 0) > 0;
    if (!maRozvahu(u)) u = {};
    // Výpadek ukazatelů (dluh, stav účtů) nesmí přepsat uložené hodnoty prázdnými.
    if (!Object.keys(u).length && maRozvahu(stare?.obdobi[klic]?.u)) {
      console.warn(`${ico} ${klic}: ukazatele z rozvahy nedostupné – ponechány uložené`);
      u = stare!.obdobi[klic].u;
    } else if (!Object.keys(u).length && mm === 12 && (r === lr || (r === lr - 1 && lm <= 4))) {
      // Roční rozvaha posledního roku ještě není: prosinec ani pozdější měsíce se zatím neuloží (příště).
      console.warn(`${ico} ${klic}: ukazatele z rozvahy za prosinec zatím nejsou – období od ${klic} se uloží později`);
      for (const k2 of Object.keys(stare?.obdobi ?? {})) if (k2 >= klic) obdobi[k2] = stare!.obdobi[k2];
      break;
    } else if (!Object.keys(u).length && mm === 12) {
      console.warn(`${ico} ${klic}: ukazatele z rozvahy nejsou (starší rok – uloženo bez nich)`);
    }
    if (mm !== 12 && Object.keys(u).length) u._obdobiUkazatelu = Number(uq);
    obdobi[klic] = { ...pvf, u };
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

/** Kanonický zápis pro porovnání: seřazené klíče, částky na haléře (API a extrakt se liší jen formou). */
function kanon(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(kanon).join(',')}]`;
  if (typeof x === 'number') return String(Math.round(x * 100) / 100);
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${kanon((x as any)[k])}`).join(',')}}`;
  return JSON.stringify(x);
}

const args = process.argv.slice(2);
const force = args.includes('--force');
const ROCNE = args.includes('--rocne');
let icos = args.filter((a) => /^\d{8}$/.test(a));
if (args.includes('--mc')) {
  // Městské části s vlastním IČO a daty v Monitoru (Praha) – data/obce/mc.json (scripts/fetch-mc.ts).
  icos = JSON.parse(readFileSync('data/obce/mc.json', 'utf8')).casti.filter((x: any) => x.ico).map((x: any) => x.ico);
}
if (args.includes('--all')) {
  const c = JSON.parse(readFileSync('data/obce/ico.json', 'utf8'));
  icos = (Array.isArray(c) ? c : c.obce).map((x: any) => x.ico);
}
if (!icos.length) throw new Error('Zadejte IČO obce nebo --all');
let n = 0;
for (const ico of icos) {
  const file = `data/monitor/${ico}.json`;
  const old: MonitorObec | undefined = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  if (!force && old && Date.now() - Date.parse(old.zdroj.datum) < 20 * 864e5) continue; // stažené v posledních 20 dnech
  const d = await obec(ico, old);
  // Beze změny dat se soubor nepřepisuje (jen datum stažení by vytvořilo zbytečnou změnu).
  if (old && kanon(old.obdobi) === kanon(d.obdobi)) {
    console.log(`${++n}/${icos.length} ${ico} ${d.nazev}: beze změny`);
    continue;
  }
  writeFileSync(file, JSON.stringify(d, null, 1) + '\n');
  console.log(`${++n}/${icos.length} ${ico} ${d.nazev}: ${Object.keys(d.obdobi).join(', ')}`);
}
