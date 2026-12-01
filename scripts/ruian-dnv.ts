// Odhad daně z nemovitých věcí po skupinách (§ 5a, § 10a zákona č. 338/1992 Sb.) z RÚIAN:
// stavby (způsob využití, zastavěná plocha, podlaží, byty) a parcely (druh, způsob využití, výměra, k. ú.).
// Slouží jen k rozdělení skutečného výnosu 1511 mezi skupiny – celková částka se ve výpočtu vždy
// dorovná na skutečnost. Vlastníky RÚIAN neobsahuje, proto nejde poznat osvobozené nemovitosti
// (např. obecní, státní, církevní); obec může podíly přepsat.
//
//   npm run data:ruian-dnv                 – všechny obce (stahuje ~1,5 GB, šetrně, s mezipamětí)
//   npm run data:ruian-dnv -- 534773 …     – vybrané obce (kód obce)
//
// Zdroj: RÚIAN, výměnný formát VFR, obec – základní data (OB_<kód>_UZSZ), https://vdp.cuzk.gov.cz
// Výsledek: data/dnv/odhad.json { kód obce: { skupina: odhad Kč } } (bez místních koeficientů).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { downloadFile } from './http.ts';

/** Sazby podle zákona č. 338/1992 Sb. ve znění od 1. 10. 2025 (ověřeno v e-Sbírce). */
export const SAZBY = {
  // § 11 odst. 1 (Kč/m² zastavěné plochy; jednotky Kč/m² upravené podlahové plochy)
  st_a: 3.5, st_b: 11.0, st_c: 14.5, st_d: 3.5, st_e: 18.0, st_f: 18.0, st_g: 11.0, st_h: 3.5,
  dalsiPodlazi: 1.4, // § 11 odst. 2
  jednotkaKoef: 1.22, // § 10 odst. 3 písm. a) – jednotka v bytovém domě
  // § 6 odst. 1 (podíl z ceny) a odst. 2 (Kč/m²)
  po_a: 0.0135, po_b: 0.0045, po_c: 0.0045, lesCena: 3.8, // § 5 odst. 2
  po_g: 0.08, po_h: 0.35, po_i: 0.35, po_j: 0.35,
};

/** Způsob využití stavebního objektu (RÚIAN) → skupina; null = nepočítá se (převážně osvobozené). */
export const SKUPINA_STAVBY: Record<string, keyof typeof SAZBY | null> = {
  '1': 'st_e', // průmyslový objekt
  '2': 'st_a', // zemědělská usedlost (obytná)
  '3': 'st_a', // objekt k bydlení
  '4': 'st_d', // objekt lesního hospodářství
  '5': null, // objekt občanské vybavenosti – většinou veřejné (osvobozeno)
  '6': 'st_a', // bytový dům (s 4 a více byty se počítá jako jednotky st_h)
  '7': 'st_a', // rodinný dům
  '8': 'st_b', // stavba pro rodinnou rekreaci
  '9': 'st_f', // stavba pro shromažďování většího počtu osob
  '10': 'st_f', // stavba pro obchod
  '11': 'st_f', // stavba ubytovacího zařízení
  '12': 'st_e', // stavba pro výrobu a skladování
  '13': 'st_d', // zemědělská stavba
  '14': 'st_f', // stavba pro administrativu
  '15': null, // stavba občanského vybavení – většinou veřejné (osvobozeno)
  '16': 'st_e', // stavba technického vybavení (energetika, vodní hospodářství)
  '17': 'st_e', // stavba pro dopravu
  '18': 'st_c', // garáž
  '19': 'st_g', // jiná stavba
  '20': 'st_f', // víceúčelová stavba
  '21': 'st_d', // skleník
};

/** Způsob využití ostatní plochy → skupina pozemků; null = osvobozeno nebo není předmětem daně. */
const SKUPINA_OSTATNI: Record<string, 'po_g' | 'po_h' | 'po_i' | null> = {
  '11': 'po_g', '19': 'po_g', '27': 'po_g', '30': 'po_g', // zamokřená, zeleň, neplodná půda, mez/stráň
  '26': 'po_h', // jiná plocha
  '14': null, '15': null, '16': null, '17': null, // dráha, dálnice, silnice, ostatní komunikace (§ 4 odst. 1 písm. o)
  '21': null, // pohřebiště (§ 4 odst. 1 písm. i)
};

/** Náhradní zastavěná plocha, když ji RÚIAN neuvádí (m²). */
const PLOCHA_NAHRADNI: Record<string, number> = { st_a: 110, st_b: 40, st_c: 20, st_d: 300, st_e: 300, st_f: 200, st_g: 30, st_h: 400 };

export interface Stavba { zpusob: string; plocha: number | null; podlazi: number | null; byty: number | null; podlahova: number | null; parcela: string | null }
export interface Parcela { id: string; druh: string; vymera: number; ku: string; zpusob: string | null }

/** Čte VFR (UZSZ) po řádcích – soubor velkého města má stovky MB. */
export async function nactiRuian(zipFile: string): Promise<{ stavby: Stavba[]; parcely: Parcela[] }> {
  const p = spawn('unzip', ['-p', zipFile]);
  const rl = createInterface({ input: p.stdout, crlfDelay: Infinity });
  const stavby: Stavba[] = [];
  const parcely: Parcela[] = [];
  let so: Stavba | null = null;
  let pa: Partial<Parcela> | null = null;
  let vIdentParcele = false;
  let vKu = false;
  const val = (line: string, tag: string) => {
    const i = line.indexOf(`<${tag}>`);
    if (i < 0) return null;
    const j = line.indexOf('<', i + tag.length + 2);
    return line.slice(i + tag.length + 2, j);
  };
  for await (const line of rl) {
    if (line.includes('<vf:StavebniObjekt ')) { so = { zpusob: '', plocha: null, podlazi: null, byty: null, podlahova: null, parcela: null }; continue; }
    if (so) {
      if (line.includes('</vf:StavebniObjekt>')) { stavby.push(so); so = null; continue; }
      if (line.includes('<soi:IdentifikacniParcela>')) vIdentParcele = true;
      else if (line.includes('</soi:IdentifikacniParcela>')) vIdentParcele = false;
      let v: string | null;
      if (vIdentParcele && (v = val(line, 'pai:Id')) != null) so.parcela = v;
      else if ((v = val(line, 'soi:ZpusobVyuzitiKod')) != null) so.zpusob = v;
      else if ((v = val(line, 'soi:ZastavenaPlocha')) != null) so.plocha = Number(v);
      else if ((v = val(line, 'soi:PocetPodlazi')) != null) so.podlazi = Number(v);
      else if ((v = val(line, 'soi:PocetBytu')) != null) so.byty = Number(v);
      else if ((v = val(line, 'soi:PodlahovaPlocha')) != null) so.podlahova = Number(v);
      continue;
    }
    if (line.includes('<vf:Parcela ')) { pa = { zpusob: null }; continue; }
    if (pa) {
      if (line.includes('</vf:Parcela>')) { if (pa.id && pa.druh && pa.ku) parcely.push(pa as Parcela); pa = null; continue; }
      if (line.includes('<pai:KatastralniUzemi>')) vKu = true;
      else if (line.includes('</pai:KatastralniUzemi>')) vKu = false;
      let v: string | null;
      if (vKu && (v = val(line, 'kui:Kod')) != null) pa.ku = v;
      else if (!pa.id && (v = val(line, 'pai:Id')) != null) pa.id = v;
      else if ((v = val(line, 'pai:VymeraParcely')) != null) pa.vymera = Number(v);
      else if ((v = val(line, 'pai:DruhPozemkuKod')) != null) pa.druh = v;
      else if ((v = val(line, 'pai:ZpusobyVyuzitiPozemku')) != null) pa.zpusob = v;
    }
  }
  await new Promise((r) => p.on('close', r));
  return { stavby, parcely };
}

export type OdhadSkupin = Record<string, number>;

/**
 * Odhad daně po skupinách (Kč) bez místních koeficientů obce. koefVelikosti = zákonný koeficient
 * podle § 11 odst. 4 (obytné budovy a jednotky). Vrací i výměry a plochy pro popis.
 */
export function odhadDane(r: { stavby: Stavba[]; parcely: Parcela[] }, ceny: Record<string, number>, koefVelikosti: number) {
  const dan: OdhadSkupin = {};
  const mira: Record<string, number> = {}; // m² (stavby: zastavěná / upravená podlahová plocha; pozemky: výměra)
  const add = (g: string, kc: number, m2: number) => { dan[g] = (dan[g] ?? 0) + kc; mira[g] = (mira[g] ?? 0) + m2; };
  const zastavenoNaParcele = new Map<string, number>();
  // Mediány zastavěných ploch podle skupiny pro stavby bez údaje.
  const plochy: Record<string, number[]> = {};
  const skupinaStavby = (s: Stavba) => {
    const g = SKUPINA_STAVBY[s.zpusob];
    if (g === 'st_a' && s.zpusob === '6' && (s.byty ?? 0) >= 4) return 'st_h';
    return g ?? null;
  };
  for (const s of r.stavby) {
    const g = skupinaStavby(s);
    if (g && s.plocha) (plochy[g] ??= []).push(s.plocha);
    if (s.parcela && s.plocha) zastavenoNaParcele.set(s.parcela, (zastavenoNaParcele.get(s.parcela) ?? 0) + s.plocha);
  }
  const median = (a: number[] | undefined, g: string) => {
    if (!a?.length) return PLOCHA_NAHRADNI[g];
    const x = [...a].sort((p, q) => p - q);
    return x[x.length >> 1];
  };
  let chybiCena = 0;
  let cenaVaha = 0;
  let cenaSuma = 0;
  for (const s of r.stavby) {
    const g = skupinaStavby(s);
    if (!g) continue;
    const plocha = s.plocha ?? median(plochy[g], g);
    const podlazi = Math.max(1, s.podlazi ?? 1);
    if (g === 'st_h') {
      // Jednotky: upravená podlahová plocha × sazba × koeficient velikosti (§ 10 odst. 3, § 11 odst. 1 písm. j).
      const podlahova = s.podlahova ?? plocha * podlazi * 0.75;
      add(g, podlahova * SAZBY.jednotkaKoef * SAZBY.st_h * koefVelikosti, podlahova * SAZBY.jednotkaKoef);
    } else {
      const sazba = (SAZBY[g as keyof typeof SAZBY] as number) + SAZBY.dalsiPodlazi * (podlazi - 1);
      add(g, plocha * sazba * (g === 'st_a' ? koefVelikosti : 1), plocha);
    }
  }
  for (const p of r.parcely) {
    const d = p.druh;
    if (['2', '3', '4', '5', '6', '7'].includes(d)) {
      const cena = ceny[p.ku];
      if (cena == null) { chybiCena++; continue; }
      if (d === '7') add('po_b', p.vymera * cena * SAZBY.po_b, p.vymera);
      else { add('po_a', p.vymera * cena * SAZBY.po_a, p.vymera); cenaSuma += p.vymera * cena; cenaVaha += p.vymera; }
    } else if (d === '10') add('po_c', p.vymera * SAZBY.lesCena * SAZBY.po_c, p.vymera);
    else if (d === '13') {
      // Pozemek pod zdanitelnou stavbou není předmětem daně (§ 2 odst. 2 písm. a): jen nádvoří.
      const nadvori = Math.max(0, p.vymera - (zastavenoNaParcele.get(p.id) ?? 0));
      add('po_j', nadvori * SAZBY.po_j, nadvori);
    } else if (d === '14') {
      const g = p.zpusob && p.zpusob in SKUPINA_OSTATNI ? SKUPINA_OSTATNI[p.zpusob] : 'po_i';
      if (g) add(g, p.vymera * SAZBY[g], p.vymera);
    }
  }
  const round = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
  // Průměrná cena půdy obce vážená výměrou orné půdy, zahrad a sadů (pro zahradu nového domu).
  const cenaPudy = cenaVaha ? Math.round((cenaSuma / cenaVaha) * 100) / 100 : null;
  return { dan: round(dan), mira: round(mira), chybiCena, cenaPudy };
}

/** Poslední dostupné datum VFR (poslední den předchozího měsíce, případně dřívějšího). */
async function datumVfr(kodObce: string): Promise<string> {
  const d = new Date();
  for (let i = 0; i < 4; i++) {
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 0));
    const s = last.toISOString().slice(0, 10).replace(/-/g, '');
    const res = await fetch(`https://vdp.cuzk.gov.cz/vymenny_format/soucasna/${s}_OB_${kodObce}_UZSZ.xml.zip`, { method: 'HEAD' });
    if (res.ok) return s;
  }
  throw new Error('Nenalezen aktuální výměnný formát RÚIAN');
}

if (process.argv[1]?.endsWith('ruian-dnv.ts')) {
  const { zakonnyKoefVelikosti } = await import('../src/core/dnv.ts');
  const zakon = JSON.parse(readFileSync('data/zakon.json', 'utf8'));
  const ceny = JSON.parse(readFileSync('data/dnv/ceny-pudy.json', 'utf8')).ceny as Record<string, number>;
  // Obyvatelé z nejnovější zářijové vyhlášky MF (prahy koeficientu velikosti obce).
  const seznamV = JSON.parse(readFileSync('data/vyhlasky/seznam.json', 'utf8')).vyhlasky as { cislo: string; rokPrijmu: number | null }[];
  const soubV = (c: string) => `data/vyhlasky/${c.replace('/', '-')}.json`;
  const poslV = seznamV.filter((x) => x.rokPrijmu && existsSync(soubV(x.cislo))).sort((a, b) => a.rokPrijmu! - b.rokPrijmu!).pop()!;
  const vyhl = JSON.parse(readFileSync(soubV(poslV.cislo), 'utf8'));
  const obyv = new Map<string, number>(vyhl.obce.map((o: any) => [o.kod, o.obyv]));
  const ciselnik = JSON.parse(readFileSync('data/obce/ico.json', 'utf8')).obce as { kod: string; nazev: string }[];
  const vyber = process.argv.slice(2).filter((a) => /^\d{6}$/.test(a));
  const obce = vyber.length ? ciselnik.filter((o) => vyber.includes(o.kod)) : ciselnik;
  const soubor = 'data/dnv/odhad.json';
  const vysledek = existsSync(soubor) ? JSON.parse(readFileSync(soubor, 'utf8')) : { zdroj: null, obce: {} };
  const datum = await datumVfr(obce[0].kod);
  // Navázání po přerušení: obce spočtené z VFR mladšího než 80 dní se přeskočí (čtvrtletní obnova).
  const stari = vysledek.datumVfr ? (Date.parse(`${datum.slice(0, 4)}-${datum.slice(4, 6)}-${datum.slice(6, 8)}`) - Date.parse(`${vysledek.datumVfr.slice(0, 4)}-${vysledek.datumVfr.slice(4, 6)}-${vysledek.datumVfr.slice(6, 8)}`)) / 864e5 : Infinity;
  const hotovo = stari < 80 ? new Set(Object.keys(vysledek.obce)) : new Set();
  vysledek.datumVfr = datum;
  let n = 0;
  for (const o of obce) {
    n++;
    if (hotovo.has(o.kod) && !vyber.length) continue;
    const zip = await downloadFile(`https://vdp.cuzk.gov.cz/vymenny_format/soucasna/${datum}_OB_${o.kod}_UZSZ.xml.zip`, { cacheHours: 24 * 120 });
    const r = await nactiRuian(zip);
    const odh = odhadDane(r, ceny, zakonnyKoefVelikosti(zakon, o.kod, obyv.get(o.kod) ?? 0));
    vysledek.obce[o.kod] = { dan: odh.dan, mira: odh.mira, cenaPudy: odh.cenaPudy, ...(odh.chybiCena ? { chybiCena: odh.chybiCena } : {}) };
    // Soubory VFR se nenechávají na disku (celkem ~1,5 GB); výsledek je v odhad.json.
    if (!process.env.RUIAN_PONECHAT) rmSync(zip, { force: true });
    if (n % 200 === 0 || obce.length < 20) console.log(`${n}/${obce.length} ${o.nazev}: ${Object.values(odh.dan).reduce((s, x) => s + x, 0).toLocaleString('cs-CZ')} Kč`);
    if (n % 200 === 0) writeFileSync(soubor, JSON.stringify(vysledek));
  }
  vysledek.zdroj = {
    nazev: `RÚIAN – výměnný formát VFR k ${datum.slice(6, 8)}. ${datum.slice(4, 6)}. ${datum.slice(0, 4)} (stavební objekty a parcely obce), ceny půdy podle vyhlášky č. 298/2014 Sb.; sazby zákona č. 338/1992 Sb.`,
    url: 'https://vdp.cuzk.gov.cz/vdp/ruian/vymennyformat',
    datum: `${datum.slice(0, 4)}-${datum.slice(4, 6)}-${datum.slice(6, 8)}`,
  };
  // Jeden řádek na obec – čitelné diffy.
  const kody = Object.keys(vysledek.obce).sort();
  writeFileSync(soubor, '{"zdroj":' + JSON.stringify(vysledek.zdroj) + ',"datumVfr":' + JSON.stringify(datum) + ',"obce":{\n' + kody.map((k) => JSON.stringify(k) + ':' + JSON.stringify(vysledek.obce[k])).join(',\n') + '\n}}\n');
  console.log(`${soubor}: ${kody.length} obcí`);
}
