// Děti v MŠ a žáci ZŠ podle obcí – podklad pro rozdělení přepočteného počtu z vyhlášky MF (MŠ × 1,2 + ZŠ)
// na MŠ a ZŠ. Zdroje:
//  1. MF „Počty dětí a žáků ve školách zřizovaných obcemi“ (skutečné počty k 30. 9., z nichž MF počítá
//     vyhlášku; mf.gov.cz → Financování mateřských a základních škol → rok) – nejnovější zveřejněný ročník,
//  2. záloha: kapacity MŠ a ZŠ podle zřizovatele z rejstříku škol MŠMT (otevřená data, data.gov.cz) – pro
//     obce, které v tabulce MF nejsou.
// Výstup data/obce/skoly.json: { obce: { "<IČO>": { ms, zs, zdroj: "mf" | "kapacity", stavK } } }.
//   npm run data:skoly
import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { decodeEntities, downloadFile, fetchText } from './http.ts';

const MF = 'https://mf.gov.cz';
const SEKCE = '/cs/rozpoctova-politika/uzemni-rozpocty/hospodareni-uzemnich-rozpoctu/financovani-materskych-a-zakladnich-skol';
const ciselnik: { kod: string; ico: string }[] = JSON.parse(readFileSync('data/obce/ico.json', 'utf8')).obce;
const icoPodleKodu = new Map(ciselnik.map((o) => [o.kod, o.ico]));
const icos = new Set(ciselnik.map((o) => o.ico));

/** Buňky prvního listu XLSX po řádcích. */
async function listXlsx(buf: Buffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buf);
  const ss = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? '';
  const sdilene = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decodeEntities([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const list = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()[0];
  const xml = await zip.file(list)!.async('string');
  const sloupec = (ref: string) => [...ref].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
  return [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
    const radek: string[] = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = c[3]?.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? c[3]?.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '';
      radek[sloupec(c[1])] = /t="s"/.test(c[2]) ? sdilene[Number(v)] ?? '' : decodeEntities(v);
    }
    return Array.from(radek, (x) => (x ?? '').trim());
  });
}

// 1. Tabulka MF: nejnovější rok, jehož stránka „Počty dětí a žáků …“ má přílohu XLSX.
async function tabulkaMf(): Promise<{ stavK: string; url: string; obce: Map<string, { ms: number; zs: number }> } | null> {
  const letos = new Date().getFullYear();
  for (let rok = letos + 1; rok >= letos - 3; rok--) {
    const index = await fetchText(`${MF}${SEKCE}/${rok}`, { cacheHours: 24 }).catch(() => '');
    const stranka = index.match(new RegExp(`href="(${SEKCE}/${rok}/pocty-deti-a-zaku[^"]*)"`))?.[1];
    if (!stranka) continue;
    const html = await fetchText(`${MF}${stranka}`, { cacheHours: 24 });
    const priloha = html.match(/href="(\/assets\/attachments\/[^"]*\.xlsx)"/)?.[1];
    if (!priloha) continue;
    const url = `${MF}${priloha}`;
    const radky = await listXlsx(readFileSync(await downloadFile(url, { cacheHours: 24 * 7 })));
    const stav = radky.flat().join(' ').match(/k\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
    const hl = radky.findIndex((r) => r.includes('ZUJ_zriz'));
    if (hl < 0 || !stav) continue;
    const h = radky[hl].map((x) => x.replace(/\s+/g, ' ').trim());
    const i = (re: RegExp) => h.findIndex((x) => re.test(x));
    const [cZuj, cMesto, cMs, cZs] = [i(/^ZUJ_zriz$/), i(/^zuj_statut_mesto$/), i(/^Děti v MŠ celkem$/), i(/^Žáci v ZŠ celkem$/)];
    if ([cZuj, cMesto, cMs, cZs].some((x) => x < 0)) throw new Error(`Tabulka MF ${url}: nečekané sloupce (${h.join(' | ')})`);
    const cislo = (s: string | undefined) => Number((s ?? '').replace(/[\s,]/g, '')) || 0;
    const obce = new Map<string, { ms: number; zs: number }>();
    for (const r of radky.slice(hl + 1)) {
      // Městské části a obvody se počítají za statutární město (jako ve vyhlášce MF).
      const kod = r[cMesto] || r[cZuj];
      const ico = icoPodleKodu.get(kod);
      if (!ico) continue;
      const o = obce.get(ico) ?? { ms: 0, zs: 0 };
      o.ms += cislo(r[cMs]);
      o.zs += cislo(r[cZs]);
      obce.set(ico, o);
    }
    return { stavK: `${stav[3]}-${stav[2].padStart(2, '0')}-${stav[1].padStart(2, '0')}`, url, obce };
  }
  return null;
}

// 2. Kapacity z rejstříku škol (stav k 30. 9.).
async function kapacity(): Promise<{ stavK: string; url: string; obce: Map<string, { ms: number; zs: number }> }> {
  const dotaz = `PREFIX dcat: <http://www.w3.org/ns/dcat#> PREFIX dct: <http://purl.org/dc/terms/>
SELECT ?url WHERE { ?ds a dcat:Dataset ; dct:title ?t ; dcat:distribution ?d . ?d dcat:downloadURL ?url .
FILTER(CONTAINS(LCASE(STR(?t)), "rejstřík škol") && CONTAINS(STR(?url), "-09-30.jsonld") && CONTAINS(LCASE(STR(?url)), "cela-cr")) }`;
  const csv = await fetchText(`https://data.gov.cz/sparql?query=${encodeURIComponent(dotaz)}&format=text%2Fcsv`, { cacheHours: 24 });
  const url = csv.split(/\r?\n/).slice(1).map((l) => l.replace(/"/g, '').trim()).filter(Boolean).sort().pop();
  if (!url) throw new Error('V katalogu data.gov.cz chybí rejstřík škol se stavem k 30. 9.');
  const data = JSON.parse(readFileSync(await downloadFile(url, { cacheHours: 24 * 30 }), 'utf8')) as {
    list: { zrizovatele?: { ico?: string | null; nazevOsoby?: string | null }[]; skolyAZarizeni?: { druh: string; kapacity?: { nejvyssiPovolenyPocet?: number }[] }[] }[];
  };
  // Školy městských částí se počítají za celé statutární město: pražské části mají vlastní IČO
  // (data/obce/mc.json), části ostatních měst v rejstříku IČO nemají („Statutární město Brno, městská část …“).
  const mc = JSON.parse(readFileSync('data/obce/mc.json', 'utf8'));
  const castNaMesto = new Map<string, string>((mc.casti as { ico?: string; mesto: string }[]).filter((c) => c.ico).map((c) => [c.ico!, mc.mesta.find((m: { kod: string }) => m.kod === c.mesto).ico]));
  const mestaPodleNazvu: [string, string][] = (mc.mesta as { nazev: string; ico: string }[]).map((m) => [m.nazev, m.ico]);
  const icoZrizovatele = (z: { ico?: string | null; nazevOsoby?: string | null }): string | null => {
    if (z.ico) return castNaMesto.get(z.ico.padStart(8, '0')) ?? z.ico.padStart(8, '0');
    const m = /^Statutární město ([^,]+),\s*(?:městská část|městský obvod)/i.exec(z.nazevOsoby ?? '');
    return m ? mestaPodleNazvu.find(([n]) => m[1].trim().startsWith(n.replace('Hlavní město ', '')))?.[1] ?? null : null;
  };
  const obce = new Map<string, { ms: number; zs: number }>();
  for (const ps of data.list) {
    // Škola více zřizovatelů (např. obec a svazek obcí) se rozdělí rovným dílem.
    const zr = (ps.zrizovatele ?? []).map(icoZrizovatele).filter((x): x is string => !!x);
    for (const s of ps.skolyAZarizeni ?? []) {
      const druh = s.druh === 'A00' ? 'ms' : s.druh === 'B00' ? 'zs' : null;
      if (!druh || !zr.length) continue;
      const kap = (s.kapacity ?? []).reduce((a, k) => a + (k.nejvyssiPovolenyPocet ?? 0), 0);
      for (const ico of zr) {
        const o = obce.get(ico) ?? { ms: 0, zs: 0 };
        o[druh] += kap / zr.length;
        obce.set(ico, o);
      }
    }
  }
  return { stavK: url.match(/(\d{4}-09-30)/)![1], url, obce };
}

const mf = await tabulkaMf();
const kap = await kapacity();
const vystup: Record<string, { ms: number; zs: number; zdroj: 'mf' | 'kapacity'; stavK: string }> = {};
for (const [ico, k] of kap.obce) if (icos.has(ico)) vystup[ico] = { ms: Math.round(k.ms), zs: Math.round(k.zs), zdroj: 'kapacity', stavK: kap.stavK };
for (const [ico, k] of mf?.obce ?? []) if (k.ms + k.zs > 0) vystup[ico] = { ms: k.ms, zs: k.zs, zdroj: 'mf', stavK: mf!.stavK };
writeFileSync(
  'data/obce/skoly.json',
  JSON.stringify({
    zdroj: [
      ...(mf ? [{ nazev: `MF: Počty dětí a žáků ve školách zřizovaných obcemi (k ${mf.stavK})`, url: mf.url }] : []),
      { nazev: `MŠMT: Rejstřík škol a školských zařízení – kapacity MŠ a ZŠ podle zřizovatele (k ${kap.stavK})`, url: kap.url },
    ],
    obce: Object.fromEntries(Object.entries(vystup).sort()),
  }) + '\n',
);
const v = Object.values(vystup);
console.log(`Děti a žáci: ${v.length} obcí (skutečné počty MF k ${mf?.stavK ?? '–'}: ${v.filter((x) => x.zdroj === 'mf').length}, kapacity k ${kap.stavK}: ${v.filter((x) => x.zdroj === 'kapacity').length}).`);
