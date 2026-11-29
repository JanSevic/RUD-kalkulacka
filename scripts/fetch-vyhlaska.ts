// Stáhne přílohu č. 2 vyhlášek MF o podílu obcí na daních z e-Sbírky (JSON API, tabulka v XHTML)
// a uloží ji jako data/vyhlasky/<rok>-<číslo>.json pro všechny obce.
//   npm run data:vyhlasky            – všechny vyhlášky ze seznamu
//   npm run data:vyhlasky -- 145/2026 – jen vybrané
import { readFileSync, writeFileSync } from 'node:fs';
import { czNum, fetchJson, stripTags } from './http.ts';
import type { Vyhlaska, VyhlaskaObec } from '../src/core/types.ts';

const API = 'https://e-sbirka.gov.cz/sbr-cache/dokumenty-sbirky/';

interface Fragment { eli: string; xhtml?: string; kodTypuFragmentu: string }

async function fragments(eli: string): Promise<{ meta: any; frags: Fragment[] }> {
  const path = encodeURIComponent(eli);
  const meta = await fetchJson(API + path, { cacheHours: 24 * 7 });
  const frags: Fragment[] = [];
  for (let page = 0; ; page++) {
    const j = await fetchJson(`${API}${path}/fragmenty?cisloStranky=${page}`, { cacheHours: 24 * 7 });
    frags.push(...j.seznam);
    if (page + 1 >= (j.pocetStranek ?? 1)) break;
  }
  return { meta, frags };
}

function rows(table: string): string[][] {
  return [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) =>
    [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => stripTags(c[1])),
  );
}

/** Mapování sloupců podle textu záhlaví (pořadí se mezi roky může lišit). */
function mapColumns(header: string[]) {
  const find = (re: RegExp, from = 0) => {
    for (let i = from; i < header.length; i++) if (re.test(header[i])) return i;
    return -1;
  };
  const p9 = find(/Procentní podíl obce/i);
  const col = {
    kraj: find(/Název kraje/i),
    okres: find(/Název okresu/i),
    nazev: find(/Název obce/i),
    kod: find(/Kód obce/i),
    obyv: find(/Počet obyvatel/i),
    vymera: find(/výměra/i),
    zaci: find(/Přepočtený počet|Počet dětí a žáků/i),
    koefPP: find(/postupných přechodů/i),
    p9,
    zam: find(/Počet zaměstnanců/i),
    p11: find(/Procentní podíl obce/i, p9 + 1),
  };
  for (const [k, v] of Object.entries(col)) if (v < 0) throw new Error(`Ve vyhlášce chybí sloupec ${k}: ${header.join(' | ')}`);
  return col;
}

async function one(item: { cislo: string; eli: string; rokPrijmu: number | null; poznamka?: string }): Promise<Vyhlaska> {
  const { meta, frags } = await fragments(item.eli);
  // Tabulka obcí = fragment s tabulkou o více než 6 000 řádcích (záhlaví se mezi roky liší).
  const tableFrag = frags.find((f) => f.xhtml?.includes('<table') && (f.xhtml.match(/<tr/g)?.length ?? 0) > 6000);
  if (!tableFrag?.xhtml) throw new Error(`Tabulka obcí nenalezena: ${item.cislo}`);
  const all = rows(tableFrag.xhtml);
  const hi = all.findIndex((r) => r.some((x) => /Kód\s*obce/i.test(x)));
  if (hi < 0) throw new Error(`Záhlaví tabulky nenalezeno: ${item.cislo}`);
  const header = all[hi];
  const c = mapColumns(header);
  const obce: VyhlaskaObec[] = [];
  let uhrn: Vyhlaska['uhrn'] | null = null;
  for (const r of all.slice(hi + 1)) {
    if (r[0]?.startsWith('Úhrn')) {
      // Úhrnný řádek má sloučené první 4 buňky: [Úhrn, obyv, výměra, žáci, (PP), p9, zam, p11]
      const n = [null, ...r.slice(1).map((x) => czNum(x))];
      uhrn = { obyv: n[1]!, vymera: n[2]!, zaci: n[3]!, p9: n[5]!, zam: n[6]!, p11: n[7]! };
      continue;
    }
    if (r.length !== header.length || !/\d/.test(r[c.kod] ?? '')) continue; // řádek s čísly sloupců apod.
    if (/^\d+$/.test(r[0])) continue;
    obce.push({
      kod: r[c.kod].replace(/\D/g, ''),
      nazev: r[c.nazev],
      okres: r[c.okres],
      kraj: r[c.kraj],
      obyv: czNum(r[c.obyv])!,
      vymera: czNum(r[c.vymera])!,
      zaci: czNum(r[c.zaci]) ?? 0,
      koefPP: czNum(r[c.koefPP]),
      p9: czNum(r[c.p9])!,
      zam: czNum(r[c.zam]) ?? 0,
      p11: czNum(r[c.p11])!,
    });
  }
  if (!uhrn) throw new Error(`Úhrnný řádek nenalezen: ${item.cislo}`);
  const texts = frags.map((f) => (f.xhtml && !f.xhtml.includes('<table') ? stripTags(f.xhtml) : ''));
  const cpoText = texts.find((t) => /Celkové procento, kterým se obce s výjimkou/i.test(t));
  const cpo = cpoText ? czNum(cpoText.match(/činí\s+([\d\s,]+)\s*%/)?.[1]) : null;
  const ppText = texts.find((t) => /Součet násobků postupných přechodů/i.test(t));
  const sumPP = ppText ? czNum(ppText.match(/činí\s+([\d\s ,]+?)\.(\s|$)/)?.[1]) : null;

  // Kontroly konzistence – chyba parseru se nesmí projevit tichou chybou výpočtu.
  const sum = (k: 'obyv' | 'p9' | 'p11') => obce.reduce((s, o) => s + o[k], 0);
  if (Math.abs(sum('obyv') - uhrn.obyv) > 0.5) throw new Error(`${item.cislo}: součet obyvatel ${sum('obyv')} ≠ úhrn ${uhrn.obyv}`);
  if (Math.abs(sum('p9') - 100) > 0.01) throw new Error(`${item.cislo}: součet sl. 9 = ${sum('p9')}`);
  if (Math.abs(sum('p11') - 100) > 0.01) throw new Error(`${item.cislo}: součet sl. 11 = ${sum('p11')}`);

  return {
    cislo: item.cislo,
    citace: meta.zkracenaCitace,
    url: 'https://e-sbirka.gov.cz' + (meta.staleUrl ?? item.eli),
    ucinnostOd: meta.datumUcinnostiZneniOd,
    ucinnostDo: meta.datumUcinnostiZneniDo ?? null,
    rokPrijmu: item.rokPrijmu,
    poznamka: item.poznamka ?? null,
    stazeno: new Date().toISOString().slice(0, 10),
    cpo: cpo != null ? cpo / 100 : null,
    sumPPostatni: sumPP,
    uhrn,
    pocetObci: obce.length,
    obce,
  };
}

const seznam = JSON.parse(readFileSync('data/vyhlasky/seznam.json', 'utf8')).vyhlasky as any[];
const only = process.argv.slice(2);
for (const item of seznam) {
  if (only.length && !only.includes(item.cislo)) continue;
  const v = await one(item);
  const file = `data/vyhlasky/${item.cislo.replace('/', '-')}.json`;
  // Kompaktní zápis: jeden řádek na obec (čitelné diffy v PR, rozumná velikost).
  const { obce, ...head } = v;
  const body = JSON.stringify(head, null, 1).replace(/\n}$/, ',\n "obce": [\n') +
    obce.map((o) => '  ' + JSON.stringify(o)).join(',\n') + '\n ]\n}\n';
  writeFileSync(file, body);
  console.log(`${v.citace}: ${v.pocetObci} obcí, CPO ${v.cpo ?? '—'}, ΣPP ${v.sumPPostatni ?? '—'} → ${file}`);
}
