// Sestaví z ručně kurátorovaných a stažených dat v data/ statické balíčky pro web (public/data).
// Stejné funkce používají testy, takže web i testy počítají ze stejných dat.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DnvObec, ObecData, SpolecnaData, Vyhlaska } from '../src/core/types.ts';
import { koeficientSkupiny, koeficientVelikosti, type OzvPredpis } from '../src/core/ozv.ts';

const DATA = join(import.meta.dirname, '..', 'data');
const read = (p: string) => JSON.parse(readFileSync(join(DATA, p), 'utf8'));

export function loadSpolecna(): SpolecnaData {
  return { zakon: read('zakon.json'), predikce: read('mf-predikce.json'), makro: read('mf-makro.json') };
}

/** Hromadně zpracovaný Monitor (monitor-extrakty.ts); přednost mají data z API v data/monitor. */
const MONITOR_HROMADNE = process.env.MONITOR_OUT ?? join(import.meta.dirname, '..', '.tmp', 'monitor');

export function monitorSoubor(ico: string): string | null {
  for (const dir of [join(DATA, 'monitor'), MONITOR_HROMADNE]) {
    const f = join(dir, `${ico}.json`);
    if (existsSync(f)) return f;
  }
  return null;
}

interface CiselnikObec { kod: string; ico: string; nazev: string; okres: string; kraj: string }
let ciselnikCache: Map<string, CiselnikObec> | null = null;
export function ciselnik(): Map<string, CiselnikObec> {
  if (!ciselnikCache) ciselnikCache = new Map((read('obce/ico.json').obce as CiselnikObec[]).map((o) => [o.kod, o]));
  return ciselnikCache;
}

let vyhlaskyCache: Vyhlaska[] | null = null;
export function loadVyhlasky(): Vyhlaska[] {
  if (!vyhlaskyCache) {
    vyhlaskyCache = readdirSync(join(DATA, 'vyhlasky'))
      .filter((f) => /^\d+-\d{4}\.json$/.test(f))
      .map((f) => read(`vyhlasky/${f}`) as Vyhlaska);
  }
  return vyhlaskyCache;
}

let obceSeZvysenimCache: { jiste: number; nejiste: number } | null = null;

/** Počet obcí, jejichž přepočtený počet žáků obsahuje zvýšení +10 (NV 427/2025 § 2). */
export function obceSeZvysenim(v: Vyhlaska): { jiste: number; nejiste: number } {
  // Se zvýšením je přepočtený počet ≥ 10,1. Obec s nejvýš 500 dětmi a žáky má (při běžných
  // koeficientech 1–1,2) přepočtený počet nejvýš 510 + 10 = 610; 10 < Ž ≤ 510 je téměř jistě se zvýšením,
  // 510 < Ž ≤ 610 nejisté (záleží na skladbě dětí). Etapa 2: zpřesnit z dat MŠMT.
  let jiste = 0;
  let nejiste = 0;
  for (const o of v.obce) {
    if (o.zaci > 10 && o.zaci <= 510) jiste++;
    else if (o.zaci > 510 && o.zaci <= 610) nejiste++;
  }
  return { jiste, nejiste };
}

let vyhlaskyPodleKodu: { v: Vyhlaska; obce: Map<string, Vyhlaska['obce'][number]> }[] | null = null;
function vyhlaskyIndex() {
  if (!vyhlaskyPodleKodu) {
    vyhlaskyPodleKodu = loadVyhlasky()
      .filter((v) => v.rokPrijmu != null)
      .sort((a, b) => a.rokPrijmu! - b.rokPrijmu!)
      .map((v) => ({ v, obce: new Map(v.obce.map((o) => [o.kod, o])) }));
  }
  return vyhlaskyPodleKodu;
}

/**
 * Data obce pro výpočet. Ručně připravená konfigurace (data/obce/<kód>.json: výchozí vstupy, podíly
 * skupin DNV) je volitelná; jinak se IČO vezme z číselníku a DNV se drží na skutečnosti.
 */
export function loadObec(kod: string): ObecData {
  const cfgFile = join(DATA, 'obce', `${kod}.json`);
  const cfg = existsSync(cfgFile) ? read(`obce/${kod}.json`) : { kod, ico: ciselnik().get(kod)?.ico };
  if (!cfg.ico) throw new Error(`Obec ${kod} není v číselníku data/obce/ico.json`);
  const idx = vyhlaskyIndex();
  const vyhlasky: ObecData['vyhlasky'] = {};
  for (const { v, obce } of idx) {
    const o = obce.get(kod);
    if (o) vyhlasky[v.rokPrijmu!] = { cislo: v.cislo, url: v.url, ucinnostOd: v.ucinnostOd, obec: o };
  }
  const base = idx[idx.length - 1].v;
  const row = vyhlasky[base.rokPrijmu!]?.obec;
  if (!row) throw new Error(`Obec ${kod} chybí ve vyhlášce ${base.cislo}`);
  if (base.cpo == null || base.sumPPostatni == null) throw new Error(`Vyhláška ${base.cislo} nemá CPO nebo ΣPP`);
  const zv = obceSeZvysenimCache ??= obceSeZvysenim(base);
  const monitorFile = monitorSoubor(cfg.ico);
  if (!monitorFile) throw new Error(`Chybí data Monitoru pro IČO ${cfg.ico} – spusťte npm run data:monitor-hromadne (nebo data:monitor -- ${cfg.ico})`);
  return {
    kod,
    ico: cfg.ico,
    nazev: row.nazev,
    okres: row.okres,
    kraj: row.kraj,
    vyhlasky,
    vychoziVyhlaska: {
      rok: base.rokPrijmu!,
      cislo: base.cislo,
      url: base.url,
      cpo: base.cpo,
      sumPPostatni: base.sumPPostatni,
      uhrn: base.uhrn,
      obciSeZvysenim: zv.jiste + zv.nejiste / 2,
      obciSeZvysenimNejiste: zv.nejiste,
    },
    monitor: JSON.parse(readFileSync(monitorFile, 'utf8')),
    dnv: cfg.dnv ? dnvSKoeficienty(cfg.dnv, cfg.ico, row.obyv) : null,
    vychoziVstupy: cfg.vychoziVstupy,
  };
}

/**
 * Doplní místní koeficienty skupin a koeficient velikosti obce z vyhlášek obce
 * (data/ozv/<IČO>.json ze Sbírky právních předpisů ÚSC). Bez vyhlášky platí zákon: místní koeficient 1,0
 * a koeficient velikosti podle počtu obyvatel (§ 11 odst. 4).
 */
export function dnvSKoeficienty(cfg: any, ico: string, obyv: number): DnvObec {
  const zakon = loadSpolecna().zakon;
  const file = join(DATA, 'ozv', `${ico}.json`);
  const ozv = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const pred: OzvPredpis[] = ozv?.predpisy ?? [];
  const y0: number = cfg.vychoziRok;
  const posledni = Math.max(y0 + 1, ...pred.map((p) => Number(p.ucinnostOd.slice(0, 4))).filter(Number.isFinite));
  const skupiny = cfg.skupiny.map((s: any) => {
    const koef: Record<string, number> = {};
    for (let y = y0 + 1; y <= posledni; y++) koef[y] = koeficientSkupiny(pred, y, s.id);
    return { ...s, koefVychozi: koeficientSkupiny(pred, y0, s.id), koef };
  });
  const zakonny = zakon.dnv.koefVelikosti.find((k) => k.doObyv == null || obyv <= k.doObyv)!.koef;
  const koefVelikosti = koeficientVelikosti(pred, posledni) ?? zakonny;
  const zdroj = [
    ...cfg.zdroj,
    ...(pred.length
      ? pred.map((p) => ({ nazev: `Vyhláška obce č. ${p.cislo} ${p.nazev} (účinnost od ${p.ucinnostOd})`, url: p.url, datum: ozv.zdroj.datum }))
      : [{ nazev: 'Obec nemá vyhlášku o koeficientech DNV – místní koeficient 1,0 (§ 12 odst. 3), koeficient velikosti dle § 11 odst. 4', datum: new Date().toISOString().slice(0, 10) }]),
  ];
  return { ...cfg, zdroj, skupiny, dum: { ...cfg.dum, koefVelikosti } };
}

/** Obce, pro které jsou data Monitoru (z API nebo z hromadného zpracování). */
export function dostupneObce(): string[] {
  return [...ciselnik().values()].filter((o) => monitorSoubor(o.ico)).map((o) => o.kod);
}

if (process.argv[1]?.endsWith('build-data.ts')) {
  const out = join(import.meta.dirname, '..', 'public', 'data');
  rmSync(join(out, 'obce'), { recursive: true, force: true });
  mkdirSync(join(out, 'obce'), { recursive: true });
  writeFileSync(join(out, 'spolecna.json'), JSON.stringify(loadSpolecna()));
  // Index pro vyhledávání: [kód, název, okres] – kompaktní, načítá se při startu webu.
  const index: [string, string, string][] = [];
  for (const kod of dostupneObce()) {
    const o = loadObec(kod);
    writeFileSync(join(out, 'obce', `${kod}.json`), JSON.stringify(o));
    index.push([kod, o.nazev, o.okres]);
  }
  index.sort((a, b) => a[1].localeCompare(b[1], 'cs') || a[2].localeCompare(b[2], 'cs'));
  writeFileSync(join(out, 'obce.json'), JSON.stringify(index));
  console.log(`public/data: ${index.length} obcí`);
}
