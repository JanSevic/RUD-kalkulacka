// Koeficienty daně z nemovitých věcí všech obcí z registrů Finanční správy (portál MOJE daně,
// veřejné číselníky; Finanční správa na ně odkazuje jako na zveřejněný přehled koeficientů):
//  - č. 41 koef_mistni – místní koeficienty (§ 12): pro obec, k. ú., městskou část, skupinu nemovitých věcí,
//  - č. 17 koef_k15 – koeficient 1,5 (§ 11 odst. 3 písm. b, do 2024) podle kódu stavby / jednotky,
//  - č. 39 koef_sta – koeficient podle velikosti obce pro stavby (§ 11 odst. 4, zvýšený vyhláškou),
//  - č. 38 koef_poz – koeficient podle velikosti obce pro stavební pozemky (§ 6 odst. 3),
//  - č. 34 katuz – katastrální území (názvy, příslušnost k obci),
//  - č. 4 obce – městské části / obvody statutárních měst (typ 1),
//  - č. 36 drnem – kódy nemovitých věcí (převod na skupiny § 5a / § 10a).
// Registr obsahuje i vyhlášky, které obce do Sbírky právních předpisů ÚSC nevložily, a je to stav, podle
// kterého správce daně daň vyměřuje. Výstup data/dnv/fs-koeficienty.json – po letech od..do:
//   roky["2026"]["<kód obce>"] = { o?, ku?: {název k. ú.: k}, sk?: {st_b: k, …}, k15?: [st_b, …], kv?, kvKu?, pz?, pzKu?, parcely? }
// Rok bez záznamu obce = bez místního koeficientu (1,0).
//   npm run data:fs-koeficienty
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { downloadFile } from './http.ts';

const API = 'https://adisspr.mfcr.cz/mepo/pub/api/ciselniky/soubor/';
const OD = 2019;
/** Kód nemovité věci (číselník drnem, od 2024/2025) → skupina § 10a / § 5a. */
export const KOD_SKUPINY: Record<string, string> = {
  H: 'st_a', I: 'st_a', J: 'st_b', K: 'st_b', L: 'st_c', V: 'st_c', M: 'st_d', S: 'st_d', N: 'st_e', T: 'st_e',
  O: 'st_f', U: 'st_f', P: 'st_g', R: 'st_h', Z: 'st_h',
  A: 'po_a', B: 'po_b', C: 'po_c', X: 'po_d', Y: 'po_e', F: 'po_f', W: 'po_g', Q: 'po_h', G: 'po_i', E: 'po_j',
};

async function ciselnik(zkratka: string): Promise<Record<string, string>[]> {
  const f = await downloadFile(API + zkratka, { cacheHours: 12 });
  const buf = readFileSync(f);
  const text = (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString('utf8');
  const [hlavicka, ...radky] = text.split(/\r?\n/).filter(Boolean);
  const h = hlavicka.split('|');
  return radky.map((r) => Object.fromEntries(r.split('|').map((v, i) => [h[i], v.trim()])));
}

/** Platí záznam k 1. 1. roku (stav, podle kterého se daň na rok vyměřuje)? */
const platiVRoce = (r: Record<string, string>, y: number) => r.d_pocpl <= `${y}-01-01` && (!r.d_ukopl || r.d_ukopl >= `${y}-01-01`);
const k = (s: string) => { const x = Number(s.replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : undefined; };
const titulek = (s: string) =>
  s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()).replace(/(?<=\s)(U|Nad|Pod|V|Na|Ve|Při)(?=\s)/gu, (x) => x.toLowerCase());

type Obec = { o?: number; ku?: Record<string, number>; mc?: number[]; sk?: Record<string, number>; k15?: string[]; kv?: number; kvKu?: Record<string, number>; pz?: number; pzKu?: Record<string, number>; parcely?: boolean; mestoCasti?: number };

const [mistni, k15, sta, poz, katuz, obceCis] = await Promise.all([ciselnik('koef_mistni'), ciselnik('koef_k15'), ciselnik('koef_sta'), ciselnik('koef_poz'), ciselnik('katuz'), ciselnik('obce')]);

/** Skupiny, na které se koeficient pro obec nevztahuje (do 2024 § 5 odst. 1, od 2025 § 12ab odst. 6). */
const bezKoefObce = (y: number) => (y <= 2024 ? ['po_a', 'po_b', 'po_c'] : ['po_a', 'po_b', 'po_g']);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Statutární města dělená na městské části / obvody (kód obce → začátek názvu části, okres pro části bez jména města). */
const DELENA_MESTA: [string, string, string | null][] = [
  ['554782', 'PRAHA', null], ['582786', 'BRNO', null], ['554821', 'OSTRAVA', 'OKRES OSTRAVA-MĚSTO'], ['554791', 'PLZEŇ', null],
  ['554804', 'ÚSTÍ NAD LABEM', null], ['555134', 'PARDUBICE', null], ['563889', 'LIBEREC', null], ['505927', 'OPAVA', 'OKRES OPAVA'],
];
/** Městské části / obvody (číselník obcí, typ 1) platné k 1. 1. roku, podle města. */
function castiMest(y: number): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of obceCis) {
    if (r.typ_obce !== '1' || !platiVRoce(r, y)) continue;
    const m = DELENA_MESTA.find(([, nazev]) => r.naz_obce.startsWith(nazev)) ?? DELENA_MESTA.find(([, , okres]) => okres && r.naz_zko === okres);
    if (m) (out.get(m[0]) ?? out.set(m[0], []).get(m[0])!).push(r.c_obce);
  }
  return out;
}
// Poslední úplný rok registru: počet obcí s místním koeficientem (bez výčtu parcel) platným k 1. 1.
// aspoň 80 % předchozího roku – rozpracovaný rok (registr se plní postupně) se ještě nepoužije.
const obciVRoce = (y: number) => new Set(mistni.filter((r) => r.typ_cobce !== 'V' && platiVRoce(r, y)).map((r) => r.c_obce)).size;
// Totéž pro koeficient velikosti (číselník 39 má záznam pro každou obec) – rok, kde chybí, se nepoužije.
const obciVelikost = (y: number) => new Set(sta.filter((r) => r.typ_cobce === 'O' && platiVRoce(r, y)).map((r) => r.c_obce)).size;
let DO = 2024;
for (let y = 2025; y <= new Date().getFullYear() + 1; y++) {
  if (obciVRoce(y) >= 0.95 * obciVRoce(y - 1) && obciVelikost(y) >= 0.95 * obciVelikost(y - 1)) DO = y;
  else break;
}
if (mistni.length < 10000 || obciVRoce(DO) < 500 || obciVelikost(DO) < 5000 || katuz.length < 10000 || obceCis.length < 5000) {
  throw new Error(`Registr koeficientů vypadá neúplně (${mistni.length} záznamů, ${obciVRoce(DO)} obcí v roce ${DO}, velikost ${obciVelikost(DO)}, k. ú. ${katuz.length}) – data se neuloží.`);
}
const nazevKu = new Map(katuz.filter((r) => !r.d_ukopl).map((r) => [r.c_katuz, titulek(r.n_katuz)]));
const kuObce = new Map<string, string[]>();
for (const r of katuz) if (!r.d_ukopl && r.c_obce) (kuObce.get(r.c_obce) ?? kuObce.set(r.c_obce, []).get(r.c_obce)!).push(titulek(r.n_katuz));
// Městské části / obvody (vlastní kód obce) → statutární město.
const mestoCasti = new Map<string, string>();
for (const r of katuz) if (r.c_mesta && r.c_obce && r.c_mesta !== r.c_obce) mestoCasti.set(r.c_obce, r.c_mesta);

const roky: Record<string, Record<string, Obec>> = {};
for (let y = OD; y <= DO; y++) {
  const out: Record<string, Obec> = {};
  const obec = (kod: string) => (out[kod] ??= {});
  for (const r of mistni) {
    if (!platiVRoce(r, y)) continue;
    const v = k(r.k_k113);
    if (!v) continue;
    const o = obec(r.c_obce);
    if (r.typ_cobce === 'O') o.o = v;
    else if (r.typ_cobce === 'K') (o.ku ??= {})[nazevKu.get(r.c_katuz) ?? r.c_katuz] = v;
    else if (r.typ_cobce === 'S') {
      const id = KOD_SKUPINY[r.typ_koef];
      // Stavba i jednotka téže skupiny mají v praxi stejný koeficient; přednost má první (stavba).
      if (id) (o.sk ??= {})[id] ??= v;
    } else if (r.typ_cobce === 'V') o.parcely = true;
    else if (r.typ_cobce === 'M') (o.mc ??= []).push(v);
  }
  if (y <= 2024) {
    for (const r of k15) {
      const id = KOD_SKUPINY[r.k_stavby];
      if (id && platiVRoce(r, y) && !(out[r.c_obce]?.k15 ?? []).includes(id)) (obec(r.c_obce).k15 ??= []).push(id);
    }
  }
  // Koeficient velikosti obce (§ 11 odst. 4): pro obec, nebo pro k. ú. se jménem obce (doplní build).
  for (const r of sta) {
    if (r.typ_koef !== '1' || (r.typ_cobce !== 'O' && r.typ_cobce !== 'K') || !platiVRoce(r, y)) continue;
    const v = k(r.k_k113);
    if (!v) continue;
    const o = obec(r.c_obce);
    if (r.typ_cobce === 'O') o.kv ??= v;
    else (o.kvKu ??= {})[nazevKu.get(r.c_katuz) ?? r.c_katuz] = v;
  }
  // Koeficient velikosti obce pro stavební pozemky (§ 6 odst. 3).
  for (const r of poz) {
    if (r.typ_koef !== '1' || (r.typ_cobce !== 'O' && r.typ_cobce !== 'K') || !platiVRoce(r, y)) continue;
    const v = k(r.k_k64);
    if (!v) continue;
    const o = obec(r.c_obce);
    if (r.typ_cobce === 'O') o.pz ??= v;
    else (o.pzKu ??= {})[nazevKu.get(r.c_katuz) ?? r.c_katuz] = v;
  }
  // Koeficient pro všechna k. ú. obce stejný → koeficient pro celou obec (Loučná nad Desnou nemá k. ú.
  // se jménem obce).
  for (const [kod, o] of Object.entries(out)) {
    if (o.o || !o.ku) continue;
    const vsechna = kuObce.get(kod) ?? [];
    const h = new Set(Object.values(o.ku));
    if (vsechna.length && h.size === 1 && vsechna.every((n) => n in o.ku!)) o.o = [...h][0];
  }
  // Totéž pro koeficient velikosti: od 2025 registr často uvádí za obec zákonnou hodnotu a zvýšenou pro
  // každé k. ú. – stejná hodnota všech k. ú. obce přebije hodnotu za obec.
  for (const [kod, o] of Object.entries(out)) {
    const vsechna = kuObce.get(kod) ?? [];
    for (const [ku, cel] of [['kvKu', 'kv'], ['pzKu', 'pz']] as const) {
      const m = o[ku];
      if (!m || !vsechna.length || !vsechna.every((n) => n in m)) continue;
      const h = new Set(vsechna.map((n) => m[n]));
      if (h.size === 1) o[cel] = [...h][0];
    }
  }
  for (const o of Object.values(out)) delete o.mc;
  // Statutární města s městskými částmi / obvody: registr je vede jen po částech. Za město se pro každou
  // skupinu vezme medián účinného koeficientu všech jeho částí (část bez záznamu = 1,0; váhy částí na dani
  // neznáme, medián je vůči nim nejodolnější); stejně koeficient velikosti.
  for (const [mesto, casti] of castiMest(y)) {
    const ucinny = (o: Obec | undefined, id: string) => {
      let v = o?.sk?.[id] ?? (bezKoefObce(y).includes(id) ? 1 : o?.o ?? 1);
      if (o?.k15?.includes(id)) v *= 1.5;
      return v;
    };
    // Část se jménem města (Opava, Liberec – jádro města) se vezme sama, jinak medián všech částí.
    const nazev = DELENA_MESTA.find(([k]) => k === mesto)![1];
    const jadro = obceCis.find((r) => r.typ_obce === '1' && platiVRoce(r, y) && r.naz_obce === nazev && casti.includes(r.c_obce))?.c_obce;
    const zdroje = jadro ? [jadro] : casti;
    const sk: Record<string, number> = {};
    for (const id of new Set(Object.values(KOD_SKUPINY))) sk[id] = median(zdroje.map((c) => ucinny(out[c], id)));
    const kv = zdroje.map((c) => out[c]?.kv).filter((x): x is number => x != null);
    const pz = zdroje.map((c) => out[c]?.pz).filter((x): x is number => x != null);
    out[mesto] = { sk, ...(kv.length ? { kv: median(kv) } : {}), ...(pz.length ? { pz: median(pz) } : {}), mestoCasti: casti.length } as Obec;
  }
  // Jen obce, které mají nějaký koeficient (velikost bez místního koeficientu stačí).
  for (const [kod, o] of Object.entries(out)) if (!Object.keys(o).length) delete out[kod];
  roky[y] = out;
  console.log(`${y}: ${Object.values(out).filter((o) => o.o || o.ku || o.sk).length} obcí s místním koeficientem`);
}

// Datum zdroje se změní jen se změnou dat (jinak by každý týdenní běh vytvořil commit a nasazení).
const soubor = join('data', 'dnv', 'fs-koeficienty.json');
const stary = existsSync(soubor) ? JSON.parse(readFileSync(soubor, 'utf8')) : null;
const beze_zmeny = stary && stary.od === OD && stary.do === DO && JSON.stringify(stary.roky) === JSON.stringify(roky);
writeFileSync(
  soubor,
  JSON.stringify({
    zdroj: { nazev: 'Finanční správa, portál MOJE daně: registr koeficientů daně z nemovitých věcí (číselníky č. 17, 38, 39 a 41)', url: 'https://adisspr.mfcr.cz/pmd/dokumentace/ciselniky', datum: beze_zmeny ? stary.zdroj.datum : new Date().toISOString().slice(0, 10) },
    od: OD,
    do: DO,
    roky,
  }) + '\n',
);
console.log(`Registr do roku ${DO}.`);
