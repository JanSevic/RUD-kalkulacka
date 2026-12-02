// Najde v e-Sbírce novou vyhlášku MF o procentním podílu obcí na daních a rovnou ji zpracuje.
// Předpisy jsou číslované v rámci roku; skript projde čísla od posledního známého, dokud
// nenarazí na řadu neexistujících (ještě nevyhlášených). Prohledaná čísla si pamatuje v seznamu.
//   npm run data:vyhlasky-nove           – hledá v letošním a loňském roce, nové stáhne
//   npm run data:vyhlasky-nove -- --jen-hledat
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchJson, stripTags } from './http.ts';
import { fragments } from './esbirka.ts';
import { parsujSdeleni, zapisKoeficienty, znameKoeficienty } from './inflacni-koef.ts';

const API = 'https://e-sbirka.gov.cz/sbr-cache/dokumenty-sbirky/';
const SEZNAM = 'data/vyhlasky/seznam.json';
const NAZEV = /procentním podílu jednotlivých obcí/i;
const MEZERA = 25; // tolik neexistujících čísel za sebou = konec vyhlášených předpisů

interface Polozka { cislo: string; eli: string; rokPrijmu: number | null; poznamka?: string }
interface Meta { zkracenaCitace?: string | null; nazev?: string | null; staleUrl?: string | null; datumUcinnostiZneniOd?: string | null; datumUcinnostiOd?: string | null }

/** Zářijová vyhláška (účinnost 1. 9.) určuje příjem celého roku zpětně od 1. 1.; lednová platí jen do září. */
export function zarazeni(cislo: string, meta: Meta): Polozka | null {
  const od = meta.datumUcinnostiZneniOd ?? meta.datumUcinnostiOd ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(od)) return null; // účinnost zatím neuvedená – zařadí se při dalším běhu
  const [r, n] = cislo.split('/').reverse();
  const eli = meta.staleUrl ?? `/sb/${r}/${n}`;
  // Zářijová (účinnost od 1. 9., případně jindy ve 2. pololetí) určuje příjem celého roku.
  if (!/-01-01$/.test(od) && Number(od.slice(5, 7)) >= 7) return { cislo, eli, rokPrijmu: Number(od.slice(0, 4)) };
  const rok = od.slice(0, 4);
  return { cislo, eli, rokPrijmu: null, poznamka: `Platí od ${od.split('-').reverse().map(Number).join('. ')} do zářijové vyhlášky ${rok}, která ji nahradí zpětně od 1. 1. Jen pro informaci.` };
}

// Novela vyhlášky („kterou se mění…“) není nová vyhláška o podílu.
export const jeVyhlaskaOPodilu = (m: Meta) => /^Vyhláška/i.test(m.zkracenaCitace ?? '') && NAZEV.test(m.nazev ?? '') && !/kterou se mění/i.test(m.nazev ?? '');

/**
 * Zvýšení +10 dětí a žáků pro malé obce (§ 2 NV č. 427/2025 Sb.): z aktuálního znění nařízení přečte, do kdy
 * platí, a podle toho upraví zakon.json → zaci.posledniVyhlaskaSeZvysenim. Když větu o konci platnosti
 * nenajde (nařízení změněno jinak nebo zrušeno), skončí chybou k ručnímu prověření.
 */
export function konecZvyseni(text: string): number | null {
  const m = text.replace(/\s+/g, ' ').match(/§ 2 pozbývá platnosti uplynutím dne 31\. prosince (\d{4})/);
  return m ? Number(m[1]) : null;
}
async function overZvyseni() {
  const NV = '/sb/2025/427';
  const meta = await fetchJson<Meta & { datumUcinnostiDo?: string | null }>(API + encodeURIComponent(NV), { cacheHours: 12, retries: 2 });
  const { frags } = await fragments(meta.staleUrl ?? NV);
  const rok = konecZvyseni(frags.map((f) => stripTags(f.xhtml ?? '')).join(' '));
  if (!rok || meta.datumUcinnostiDo) throw new Error('NV č. 427/2025 Sb.: konec zvýšení +10 dětí a žáků (§ 3 odst. 2) nenalezen nebo je nařízení zrušené – prověřte a upravte data/zakon.json (zaci).');
  const zakon = readFileSync('data/zakon.json', 'utf8');
  const dosud = Number(zakon.match(/"posledniVyhlaskaSeZvysenim": (\d+)/)?.[1]);
  if (dosud !== rok) {
    writeFileSync('data/zakon.json', zakon.replace(/("posledniVyhlaskaSeZvysenim": )\d+/, `$1${rok}`));
    console.log(`Zvýšení +10 dětí a žáků platí do 31. 12. ${rok} (dosud ${dosud}) – upraveno v data/zakon.json.`);
  } else console.log(`Zvýšení +10 dětí a žáků: platí do 31. 12. ${rok} (beze změny).`);
}

async function main() {
  await overZvyseni();
  const data = JSON.parse(readFileSync(SEZNAM, 'utf8')) as { popis: string; prohledano?: Record<string, number>; vyhlasky: Polozka[] };
  const prohledano = (data.prohledano ??= {});
  const letos = new Date().getFullYear();
  const nove: string[] = [];
  for (const rok of [letos - 1, letos]) {
    const zname = data.vyhlasky.filter((v) => v.cislo.endsWith(`/${rok}`)).map((v) => Number(v.cislo.split('/')[0]));
    let n = Math.max(prohledano[rok] ?? 0, ...zname, 0);
    let posledniExistujici = n;
    let chybi = 0;
    while (chybi < MEZERA) {
      n++;
      // Nevyhlášené číslo: prázdná odpověď nebo HTTP 400/404. Jiná chyba ukončí běh (kurzor se neposune).
      const meta = await fetchJson<Meta>(API + encodeURIComponent(`/sb/${rok}/${n}`), { cacheHours: 12, retries: 2 }).catch((e: Error) => {
        if (/HTTP 400|^404/.test(e.message)) return null;
        throw e;
      });
      if (!meta?.zkracenaCitace) { chybi++; continue; }
      chybi = 0;
      posledniExistujici = n;
      // Sdělení MF o inflačním koeficientu daně z nemovitých věcí (vychází jen při jeho zvýšení, do 30. 6.).
      if (/^Sdělení Ministerstva financí/i.test(meta.zkracenaCitace ?? '') && /inflační\w* koeficient/i.test(meta.nazev ?? '')) {
        const { frags } = await fragments(meta.staleUrl ?? `/sb/${rok}/${n}`);
        const s = parsujSdeleni([meta.nazev ?? '', ...frags.map((f) => stripTags(f.xhtml ?? ''))].join(' '));
        if (!s) throw new Error(`${meta.zkracenaCitace}: inflační koeficient se nepodařilo přečíst – doplňte ho do data/zakon.json ručně`);
        const znamy = znameKoeficienty();
        if (znamy[s.rok] !== s.koef) {
          zapisKoeficienty({ ...znamy, [s.rok]: s.koef });
          console.log(`${meta.zkracenaCitace}: inflační koeficient ${s.rok} = ${s.koef}${znamy[s.rok] != null ? ` (dopočteno bylo ${znamy[s.rok]})` : ''}`);
        }
      }
      // Nové nařízení vlády o koeficientech dětí a žáků (náhrada NV č. 427/2025 Sb.): k ručnímu prověření.
      if (/^Nařízení vlády/i.test(meta.zkracenaCitace ?? '') && /koeficientech, kterými se násobí počty dětí/i.test(meta.nazev ?? '') && !/427\/2025/.test(meta.zkracenaCitace ?? '')) {
        throw new Error(`${meta.zkracenaCitace}: nové nařízení o koeficientech dětí a žáků – prověřte data/zakon.json (zaci) a váhy.`);
      }
      if (jeVyhlaskaOPodilu(meta) && !data.vyhlasky.some((v) => v.cislo === `${n}/${rok}`)) {
        const p = zarazeni(`${n}/${rok}`, meta);
        if (!p) {
          console.warn(`${meta.zkracenaCitace}: účinnost zatím neuvedená, zařadí se později`);
          continue;
        }
        data.vyhlasky.push(p);
        nove.push(p.cislo);
        console.log(`Nová: ${meta.zkracenaCitace} (účinnost ${meta.datumUcinnostiZneniOd}) → rokPrijmu ${p.rokPrijmu ?? '— (jen pro informaci)'}`);
      }
    }
    prohledano[rok] = posledniExistujici;
    console.log(`${rok}: prohledáno do č. ${posledniExistujici}`);
  }
  data.vyhlasky.sort((a, b) => {
    const [na, ra] = a.cislo.split('/').map(Number);
    const [nb, rb] = b.cislo.split('/').map(Number);
    return ra - rb || na - nb;
  });
  // Vyhlášky ze seznamu, které ještě nejsou zpracované (např. zpracování minule selhalo).
  const nezpracovane = data.vyhlasky.filter((v) => !nove.includes(v.cislo) && !existsSync(`data/vyhlasky/${v.cislo.replace('/', '-')}.json`)).map((v) => v.cislo);
  if (!nove.length && !nezpracovane.length) return console.log('Žádná nová vyhláška.');
  const puvodni = readFileSync(SEZNAM, 'utf8');
  // Bez nové vyhlášky se soubor nemění (kurzor by jinak každý týden vytvořil změnu v datech).
  if (nove.length) writeFileSync(SEZNAM, JSON.stringify(data, null, 2).replace(/\{\n\s+("cislo"[^}]*?)\n\s+\}/g, (_, x) => `{ ${x.replace(/,\n\s+/g, ', ')} }`) + '\n');
  if (process.argv.includes('--jen-hledat')) return;
  // Zpracování: tabulka obcí, celkové procento, součet násobků přechodů a kontrolní součty. Když selže,
  // seznam se vrátí – nová vyhláška se zkusí znovu při dalším běhu (jinak by zůstala zapsaná bez dat).
  try {
    execFileSync('npx', ['tsx', 'scripts/fetch-vyhlaska.ts', ...nove, ...nezpracovane], { stdio: 'inherit' });
  } catch (e) {
    writeFileSync(SEZNAM, puvodni);
    throw e;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
