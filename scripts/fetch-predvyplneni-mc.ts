// Předvyplnění výchozího rozpočtu městských částí mimo Prahu (Monitor je vykazuje s městem).
//  - Cityvizor (cityvizor.cz, spolek Otevřená města): účetní data, která část sama nahrává; veřejné API
//    exportů po paragrafech a položkách. Za správnost odpovídá část.
//  - Rozpočet města Plzně (rozpocetmesta.plzen.eu): skutečnost obvodů ve skladbě města (souhrnné řádky).
// Výstup data/obce/mc-predvyplneni.json: { casti: { "<kód>": { zdroj, roky: { "<rok>": { hodnoty, chybi } } } } }.
// Ukládají se uzavřené roky (předloni a loni); web použije rok, za který by část zadávala skutečnost.
//   npm run data:mc-predvyplneni
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchText } from './http.ts';

type Hodnoty = Record<string, number>;
interface Rok { hodnoty: Hodnoty; chybi: string[] }
interface Predvyplneni { zdroj: { nazev: string; url: string; datum: string }; roky: Record<string, Rok>; nevraceno?: string }

const mc = JSON.parse(readFileSync('data/obce/mc.json', 'utf8')) as { casti: { kod: string; nazev: string; mesto: string; data: string }[] };
const rucne = mc.casti.filter((c) => c.data === 'rucne');
const klic = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim();
const dnes = new Date().toISOString().slice(0, 10);
const letos = Number(dnes.slice(0, 4));
const ROKY = [letos - 2, letos - 1];
// Řádky jsou kladné částky (opravy mohou dát záporný součet – bere se 0, stejně jako při zadání).
const zaokrouhli = (h: Hodnoty) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Math.max(0, Math.round(v * 100) / 100)]));

// Převody mezi vlastními účty a fondy (jako konsolidace v Monitoru); převody s městem (4137, 4251, 5347, 6363) zůstávají.
const VLASTNI = new Set([4133, 4134, 4138, 4139, 5342, 5344, 5345, 5348, 5349]);
const SDILENE = new Set([1111, 1112, 1113, 1121, 1211]);

// ------------------------------------------------------------------ Cityvizor
async function cityvizor(): Promise<Record<string, Predvyplneni>> {
  const API = 'https://cityvizor.cz/api';
  const profily = JSON.parse(await fetchText(`${API}/public/profiles`, { cacheHours: 24 })) as { id: number; status: string; name: string; url: string }[];
  const out: Record<string, Predvyplneni> = {};
  for (const c of rucne) {
    const p = profily.find((x) => x.status === 'visible' && klic(x.name) === klic(c.nazev));
    if (!p) continue;
    const dostupne = JSON.parse(await fetchText(`${API}/exports/profiles/${p.id}/years`, { cacheHours: 24 })) as { year: number; validity: string }[];
    const roky: Record<string, Rok> = {};
    for (const rok of ROKY) {
      const r = dostupne.find((x) => x.year === rok);
      // Jen uzavřený rok (data platná k 31. 12. nebo později).
      if (!r || r.validity.slice(0, 10) < `${rok}-12-31`) continue;
      const zaznamy = (JSON.parse(await fetchText(`${API}/exports/profiles/${p.id}/accounting/${rok}`, { cacheHours: 24 })) as {
        type: string; item: number; incomeAmount: number; expenditureAmount: number; financingAmount: number;
      }[]).filter((z) => z.type !== 'ROZ' && !VLASTNI.has(z.item));
      const prijem = (f: (i: number) => boolean) => zaznamy.filter((z) => f(z.item)).reduce((a, z) => a + z.incomeAmount, 0);
      const vydaj = (f: (i: number) => boolean) => zaznamy.filter((z) => f(z.item)).reduce((a, z) => a + z.expenditureAmount, 0);
      const trida = (i: number) => Math.floor(i / 1000);
      const hodnoty: Hodnoty = {
        // Neinvestiční (4137) i investiční (4251) převody od města – statut je odvozuje od daní města.
        '4137': prijem((i) => i === 4137 || i === 4251),
        '1511': prijem((i) => i === 1511),
        '1o': prijem((i) => trida(i) === 1 && i !== 1511 && !SDILENE.has(i)),
        '2': prijem((i) => trida(i) === 2),
        '3': prijem((i) => trida(i) === 3),
        '4o': prijem((i) => trida(i) === 4 && i !== 4137 && i !== 4251),
        '50': vydaj((i) => Math.floor(i / 100) === 50),
        '5o': vydaj((i) => trida(i) === 5 && Math.floor(i / 100) !== 50),
        '6': vydaj((i) => trida(i) === 6),
        '8124': -zaznamy.filter((z) => z.item === 8124).reduce((a, z) => a + z.financingAmount, 0),
      };
      // Bez převodů od města nebo běžných výdajů by to nebyla úplná data části.
      if (!(hodnoty['4137'] > 0) || !(hodnoty['50'] + hodnoty['5o'] > 0)) continue;
      roky[rok] = { hodnoty: zaokrouhli(hodnoty), chybi: ['stav_bu', 'dluh'] };
    }
    if (Object.keys(roky).length) out[c.kod] = { zdroj: { nazev: 'Cityvizor – údaje nahrané městskou částí', url: `https://cityvizor.cz/${p.url}`, datum: dnes }, roky };
  }
  return out;
}

// ------------------------------------------------------------------ Plzeň
async function plzen(): Promise<Record<string, Predvyplneni>> {
  const casti = rucne.filter((c) => c.mesto === '554791');
  if (!casti.length) return {};
  const WEB = 'https://rozpocetmesta.plzen.eu';
  // Identifikátor dotazu „getNode“ se mění s každým nasazením webu – najde se v jeho skriptech.
  const html = await fetchText(`${WEB}/struktura`, { cacheHours: 0 });
  let akce: string | undefined;
  for (const js of [...new Set(html.match(/\/_next\/static\/chunks\/[^"\\]+\.js/g) ?? [])]) {
    akce = /createServerReference\)\("([0-9a-f]{40,})"[^)]*"getNode"\)/.exec(await fetchText(`${WEB}${js}`, { cacheHours: 24 }))?.[1];
    if (akce) break;
  }
  if (!akce) throw new Error('Rozpočet Plzně: dotaz getNode se nenašel (změnil se web?)');
  const uzel = async (n: string, org: string, rok: number): Promise<{ nodeId: number; title: string; real: number; hasChild: boolean }[]> => {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(`${WEB}/struktura`, {
          method: 'POST',
          headers: { 'Next-Action': akce!, Accept: 'text/x-component', 'Content-Type': 'text/plain;charset=UTF-8', 'User-Agent': 'strednedoby-vyhled (open-source data job)' },
          body: JSON.stringify([n, org, String(rok)]),
          signal: AbortSignal.timeout(60e3),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = JSON.parse((await r.text()).split('\n').find((l) => l.startsWith('1:'))!.slice(2));
        if (j.isError) throw new Error('isError');
        return j.data;
      } catch (e) {
        if (i >= 3) throw e;
        await new Promise((s) => setTimeout(s, 2000 * 2 ** i));
      }
    }
  };
  /** Strom obvodu: název řádku → skutečnost v Kč (web uvádí tis. Kč). */
  const strom = async (org: string, rok: number) => {
    const m = new Map<string, number>();
    const projdi = async (n: string, hloubka: number) => {
      for (const x of await uzel(n, org, rok)) {
        m.set(x.title.trim(), (m.get(x.title.trim()) ?? 0) + x.real * 1000);
        if (x.hasChild && hloubka < 4) await projdi(String(x.nodeId), hloubka + 1);
      }
    };
    await projdi('0', 0);
    return m;
  };
  const out: Record<string, Predvyplneni> = {};
  for (const c of casti) {
    const cislo = /^Plzeň (\d+)/.exec(c.nazev)?.[1];
    if (!cislo) continue;
    const roky: Record<string, Rok> = {};
    for (const rok of ROKY) {
      // Skutečnost roku je v rozpočtu města uzavřená po finančním vypořádání (do konce února dalšího roku).
      if (dnes < `${rok + 1}-03-01`) continue;
      const m = await strom(`UMO${cislo}`, rok);
      if (!m.size) continue;
      if (!m.has('Převody MMPxMO - podíl na daních') || !m.has('Provozní výdaje')) throw new Error(`Rozpočet Plzně ${c.nazev} ${rok}: nečekaná struktura (změnil se web?)`);
      // Řádek, který obvod v roce nemá (např. žádné kapitálové příjmy), je 0.
      const v = (t: string) => m.get(t) ?? 0;
      // Převody od města podle statutu (podíl na daních, na výkonu státní správy, fixní složka). Ostatní převody
      // a finanční vypořádání s městem: příjem (+) mezi ostatní přijaté transfery, odvod (−) do běžných výdajů.
      const prevody = v('Převody MMPxMO - podíl na daních') + v('Převody MMPxMO - podíl na VSS') + v('Převody MMPxMO - fixní složka finančního vztahu');
      const ostatniPrijem = v('Převody MMPxMO ostatní (+)') + v('Převody MMPxMO v rámci fin. vypořádání (+)');
      const ostatniOdvod = -(v('Převody MMPxMO ostatní (-)') + v('Převody MMPxMO v rámci fin. vypořádání (-)'));
      if (!(prevody > 0)) continue;
      roky[rok] = {
        hodnoty: zaokrouhli({
          '4137': prevody,
          '1o': v('Vlastní příjmy daňové'),
          '2': v('Vlastní příjmy nedaňové'),
          '3': v('Kapitálové příjmy') - v('Přijaté transfery investiční'),
          '4o': v('Přijaté transfery provozní') + v('Přijaté transfery investiční') + ostatniPrijem,
          // Město neuvádí platy zvlášť – provozní výdaje celkem (včetně platů) jako ostatní běžné výdaje.
          '5o': v('Provozní výdaje') + ostatniOdvod,
          '6': v('Kapitálové výdaje'),
        }),
        chybi: ['50', '8124', 'stav_bu', 'dluh'],
      };
    }
    if (Object.keys(roky).length) out[c.kod] = { zdroj: { nazev: 'Rozpočet města Plzně', url: WEB, datum: dnes }, roky };
  }
  return out;
}

const SOUBOR = 'data/obce/mc-predvyplneni.json';
const predchozi: Record<string, Predvyplneni> = existsSync(SOUBOR) ? JSON.parse(readFileSync(SOUBOR, 'utf8')).casti : {};
// Každý zdroj zvlášť: výpadek jednoho nezastaví druhý.
const selhalo: string[] = [];
const zeZdroje = async (nazev: string, f: () => Promise<Record<string, Predvyplneni>>) =>
  f().catch((e) => (selhalo.push(nazev), console.error(`${nazev}: ${(e as Error).message}`), {} as Record<string, Predvyplneni>));
const nove: Record<string, Predvyplneni> = { ...(await zeZdroje('Cityvizor', cityvizor)), ...(await zeZdroje('Rozpočet města Plzně', plzen)) };
const vysledek: Record<string, Predvyplneni> = {};
for (const [kod, x] of Object.entries(nove)) {
  const p = predchozi[kod];
  // Roky, které zdroj teď nevrátil (např. starší), zůstanou; datum se mění, jen když se změnila čísla.
  const roky = { ...(p?.roky ?? {}), ...x.roky };
  const stejne = p && p.zdroj.nazev === x.zdroj.nazev && p.zdroj.url === x.zdroj.url && JSON.stringify(p.roky) === JSON.stringify(roky);
  vysledek[kod] = { zdroj: stejne ? p.zdroj : x.zdroj, roky };
}
// Část, kterou zdroj tentokrát nevrátil (výpadek, změna webu), si ponechá předchozí data. Úloha selže při
// prvním výpadku části (a pokaždé, když selže celý zdroj); trvale chybějící část už další běhy neshodí.
const chybejici = Object.keys(predchozi).filter((k) => !nove[k]);
const noveChybi = chybejici.filter((k) => !predchozi[k].nevraceno);
for (const k of chybejici) vysledek[k] = { ...predchozi[k], nevraceno: predchozi[k].nevraceno ?? dnes };
const zmena = JSON.stringify(vysledek) !== JSON.stringify(predchozi);
const datum = zmena || !existsSync(SOUBOR) ? dnes : JSON.parse(readFileSync(SOUBOR, 'utf8')).datum;
writeFileSync(SOUBOR, JSON.stringify({ datum, casti: Object.fromEntries(Object.entries(vysledek).sort()) }, null, 1) + '\n');
const podle = Object.values(vysledek).reduce((a: Record<string, number>, x) => ((a[x.zdroj.nazev] = (a[x.zdroj.nazev] ?? 0) + 1), a), {});
console.log(`Předvyplněno ${Object.keys(vysledek).length} z ${rucne.length} částí`, podle);
if (chybejici.length) console.error(`Zdroj nevrátil data částí ${chybejici.join(', ')} – ponechána předchozí.`);
if (selhalo.length || noveChybi.length) {
  console.error(`Prověřte zdroj: ${[...selhalo, ...noveChybi].join(', ')}`);
  process.exit(1);
}
