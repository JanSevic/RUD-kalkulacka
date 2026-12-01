// Sestaví z ručně kurátorovaných a stažených dat v data/ statické balíčky pro web (public/data).
// Stejné funkce používají testy, takže web i testy počítají ze stejných dat.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DnvObec, KonstantyVyhlasky, ObecData, SpolecnaData, Vyhlaska, Zakon } from '../src/core/types.ts';
import { nasobekPP } from '../src/core/rud.ts';
import { zakonnyKoefVelikosti } from '../src/core/dnv.ts';
import { makroKDatu } from '../src/core/stav.ts';
import { koeficientSkupiny, koeficientVelikosti, type OzvPredpis } from '../src/core/ozv.ts';

const DATA = join(import.meta.dirname, '..', 'data');
const read = (p: string) => JSON.parse(readFileSync(join(DATA, p), 'utf8'));

export function loadSpolecna(): SpolecnaData {
  const polozky = existsSync(join(DATA, 'polozky.json')) ? read('polozky.json') : undefined;
  const zakon: Zakon = read('zakon.json');
  const verze = (f: string) => (existsSync(join(DATA, f)) ? read(f).verze : undefined);
  return {
    zakon,
    predikce: read('mf-predikce.json'),
    // Nejnovější makro predikce: ručně opsaná plná, nebo novější verze z podkladů pro výbor.
    makro: makroKDatu(read('mf-makro.json'), verze('mf-makro-verze.json'), new Date().toISOString().slice(0, 10)),
    polozky,
    vyhlasky: loadVyhlasky()
      .filter((v) => v.rokPrijmu != null || /-01-01$/.test(v.ucinnostOd))
      .map((v) => konstantyVyhlasky(v, zakon))
      .sort((a, b) => a.ucinnostOd.localeCompare(b.ucinnostOd)),
    predikceVerze: verze('mf-predikce-verze.json'),
    makroVerze: verze('mf-makro-verze.json'),
  };
}

/** Praha, Brno, Ostrava, Plzeň – procento pevně podle zákona, mimo celkové procento ostatních obcí. */
const VELKA_MESTA = new Set(['554782', '582786', '554821', '554791']);

/** Celostátní údaje vyhlášky. ΣPP ostatních obcí, není-li v textu vyhlášky, se sečte z tabulky. */
export function konstantyVyhlasky(v: Vyhlaska, zakon: Zakon): KonstantyVyhlasky {
  if (v.cpo == null) throw new Error(`Vyhláška ${v.cislo} nemá celkové procento ostatních obcí`);
  const zv = obceSeZvysenim(v);
  const sumPP = v.sumPPostatni ?? v.obce.filter((o) => !VELKA_MESTA.has(o.kod)).reduce((s, o) => s + nasobekPP(o.obyv, zakon), 0);
  return {
    rok: v.rokPrijmu ?? Number(v.ucinnostOd.slice(0, 4)),
    cislo: v.cislo,
    url: v.url,
    ucinnostOd: v.ucinnostOd,
    prechodna: v.rokPrijmu == null,
    cpo: v.cpo,
    sumPPostatni: sumPP,
    uhrn: v.uhrn,
    obciSeZvysenim: zv.jiste + zv.nejiste / 2,
    obciSeZvysenimNejiste: zv.nejiste,
  };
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

export function loadObec(kod: string): ObecData {
  const cfg = read(`obce/${kod}.json`);
  const vyhl = loadVyhlasky().filter((v) => v.rokPrijmu != null).sort((a, b) => a.rokPrijmu! - b.rokPrijmu!);
  const vyhlasky: ObecData['vyhlasky'] = {};
  for (const v of vyhl) {
    const o = v.obce.find((x) => x.kod === kod);
    if (o) vyhlasky[v.rokPrijmu!] = { cislo: v.cislo, url: v.url, ucinnostOd: v.ucinnostOd, obec: o };
  }
  const monitorFile0 = join(DATA, 'monitor', `${cfg.ico}.json`);
  // Výchozí vyhláška nejvýš pro rok navazující na Monitor (když se Monitor opozdí za novou vyhláškou).
  const posledniCely = existsSync(monitorFile0)
    ? Math.max(...Object.keys(JSON.parse(readFileSync(monitorFile0, 'utf8')).obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4))))
    : Infinity;
  const base = [...vyhl].reverse().find((v) => v.rokPrijmu! <= posledniCely + 1) ?? vyhl[vyhl.length - 1];
  for (const y of Object.keys(vyhlasky)) if (Number(y) > base.rokPrijmu!) delete vyhlasky[y];
  const row = vyhlasky[base.rokPrijmu!]?.obec;
  if (!row) throw new Error(`Obec ${kod} chybí ve vyhlášce ${base.cislo}`);
  if (base.cpo == null) throw new Error(`Vyhláška ${base.cislo} nemá celkové procento ostatních obcí`);
  const monitorFile = join(DATA, 'monitor', `${cfg.ico}.json`);
  if (!existsSync(monitorFile)) throw new Error(`Chybí data Monitoru pro IČO ${cfg.ico} – spusťte npm run data:monitor -- ${cfg.ico}`);
  const { ucinnostOd: _u, prechodna: _p, ...vychoziVyhlaska } = konstantyVyhlasky(base, loadSpolecna().zakon);
  const vyhlaskyPrechodne: ObecData['vyhlasky'] = {};
  for (const v of loadVyhlasky().filter((x) => x.rokPrijmu == null && /-01-01$/.test(x.ucinnostOd))) {
    const o = v.obce.find((x) => x.kod === kod);
    if (o) vyhlaskyPrechodne[v.ucinnostOd.slice(0, 4)] = { cislo: v.cislo, url: v.url, ucinnostOd: v.ucinnostOd, obec: o };
  }
  return {
    kod,
    ico: cfg.ico,
    nazev: row.nazev,
    okres: row.okres,
    kraj: row.kraj,
    vyhlasky,
    vyhlaskyPrechodne,
    vychoziVyhlaska,
    monitor: JSON.parse(readFileSync(monitorFile, 'utf8')),
    dnv: cfg.dnv ? dnvSKoeficienty(cfg.dnv, cfg.ico, row.obyv, kod, row.nazev) : null,
    vychoziVstupy: cfg.vychoziVstupy,
    vychoziVstupyVyhlaska: cfg.vychoziVstupyVyhlaska,
  };
}

/**
 * Doplní místní koeficienty skupin a koeficient velikosti obce z vyhlášek obce
 * (data/ozv/<IČO>.json ze Sbírky právních předpisů ÚSC). Bez vyhlášky platí zákon: místní koeficient 1,0
 * a koeficient velikosti podle počtu obyvatel (§ 11 odst. 4).
 */
export function dnvSKoeficienty(cfg: any, ico: string, obyv: number, kod: string, nazevObce?: string): DnvObec {
  const zakon = loadSpolecna().zakon;
  const file = join(DATA, 'ozv', `${ico}.json`);
  const ozv = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const pred: OzvPredpis[] = ozv?.predpisy ?? [];
  const y0: number = cfg.vychoziRok;
  const posledni = Math.max(y0 + 1, ...pred.map((p) => Number(p.ucinnostOd.slice(0, 4))).filter(Number.isFinite));
  const skupiny = cfg.skupiny.map((s: any) => {
    const koef: Record<string, number> = {};
    // Pojistka: koeficient mimo zákonný rozsah 0,5–5,0 (chyba čtení vyhlášky) se nahradí 1,0.
    const k = (y: number) => { const x = koeficientSkupiny(pred, y, s.id, nazevObce); return x >= 0.5 && x <= 5 ? x : 1; };
    // Všechny roky od 2021 včetně výchozího: výhled k dřívějšímu datu posouvá výchozí rok zpět a filtruje
    // koeficienty podle toho, kdy byly vyhlášené.
    for (let y = Math.min(2021, y0); y <= posledni; y++) koef[y] = k(y);
    return { ...s, koefVychozi: k(y0), koef };
  });
  const zakonny = zakonnyKoefVelikosti(zakon, kod, obyv);
  const koefVelikosti = koeficientVelikosti(pred, posledni, zakonny) ?? zakonny;
  const zdroj = [
    ...cfg.zdroj,
    ...(pred.length
      ? pred.map((p) => ({ nazev: `Vyhláška obce č. ${p.cislo} ${p.nazev} (účinnost od ${p.ucinnostOd})`, url: p.url, datum: ozv.zdroj.datum }))
      : [{ nazev: 'Obec nemá vyhlášku o koeficientech DNV – místní koeficient 1,0 (§ 12 odst. 3), koeficient velikosti dle § 11 odst. 4', datum: new Date().toISOString().slice(0, 10) }]),
  ];
  // Jen platné nebo budoucí vyhlášky – u zrušených varování nevadí.
  const varovani = pred
    .filter((p: any) => !/^zrušeno/i.test(p.platnost ?? '') && (p.varovani?.length ?? 0) > 0) // „Bude zrušeno…“ ještě platí
    .map((p: any) => ({ vyhlaska: `č. ${p.cislo}`, url: p.url, text: p.varovani.join(' ') }));
  return { ...cfg, zdroj, skupiny, dum: { ...cfg.dum, koefVelikosti }, ...(varovani.length ? { varovani } : {}) };
}

export function dostupneObce(): string[] {
  return readdirSync(join(DATA, 'obce'))
    .filter((f) => /^\d{6}\.json$/.test(f))
    .map((f) => f.slice(0, 6));
}

if (process.argv[1]?.endsWith('build-data.ts')) {
  const out = join(import.meta.dirname, '..', 'public', 'data');
  rmSync(join(out, 'obce'), { recursive: true, force: true }); // žádné zbytky z dřívějšího sestavení
  mkdirSync(join(out, 'obce'), { recursive: true });
  writeFileSync(join(out, 'spolecna.json'), JSON.stringify(loadSpolecna()));
  const index = [];
  for (const kod of dostupneObce()) {
    const o = loadObec(kod);
    writeFileSync(join(out, 'obce', `${kod}.json`), JSON.stringify(o));
    index.push({ kod, ico: o.ico, nazev: o.nazev, okres: o.okres, kraj: o.kraj });
  }
  writeFileSync(join(out, 'obce.json'), JSON.stringify(index));
  console.log(`public/data: ${index.length} obcí (${index.map((o) => o.nazev).join(', ')})`);
}
