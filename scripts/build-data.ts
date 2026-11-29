// Sestaví z ručně kurátorovaných a stažených dat v data/ statické balíčky pro web (public/data).
// Stejné funkce používají testy, takže web i testy počítají ze stejných dat.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DnvObec, ObecData, SpolecnaData, Vyhlaska } from '../src/core/types.ts';
import { koeficientSkupiny, koeficientVelikosti, type OzvPredpis } from '../src/core/ozv.ts';

const DATA = join(import.meta.dirname, '..', 'data');
const read = (p: string) => JSON.parse(readFileSync(join(DATA, p), 'utf8'));

export function loadSpolecna(): SpolecnaData {
  const polozky = existsSync(join(DATA, 'polozky.json')) ? read('polozky.json') : undefined;
  return { zakon: read('zakon.json'), predikce: read('mf-predikce.json'), makro: read('mf-makro.json'), polozky };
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
  const base = vyhl[vyhl.length - 1];
  const row = vyhlasky[base.rokPrijmu!]?.obec;
  if (!row) throw new Error(`Obec ${kod} chybí ve vyhlášce ${base.cislo}`);
  if (base.cpo == null || base.sumPPostatni == null) throw new Error(`Vyhláška ${base.cislo} nemá CPO nebo ΣPP`);
  const zv = obceSeZvysenim(base);
  const monitorFile = join(DATA, 'monitor', `${cfg.ico}.json`);
  if (!existsSync(monitorFile)) throw new Error(`Chybí data Monitoru pro IČO ${cfg.ico} – spusťte npm run data:monitor -- ${cfg.ico}`);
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

export function dostupneObce(): string[] {
  return readdirSync(join(DATA, 'obce'))
    .filter((f) => /^\d{6}\.json$/.test(f))
    .map((f) => f.slice(0, 6));
}

if (process.argv[1]?.endsWith('build-data.ts')) {
  const out = join(import.meta.dirname, '..', 'public', 'data');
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
