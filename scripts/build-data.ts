// Sestaví z ručně kurátorovaných a stažených dat v data/ statické balíčky pro web (public/data).
// Stejné funkce používají testy, takže web i testy počítají ze stejných dat.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DnvObec, MonitorObec, ObecData, SpolecnaData, Vyhlaska } from '../src/core/types.ts';
import { koeficientSkupiny, koeficientVelikosti, type OzvPredpis } from '../src/core/ozv.ts';
import { zakonnyKoefVelikosti } from '../src/core/dnv.ts';

const DATA = join(import.meta.dirname, '..', 'data');
const read = (p: string) => JSON.parse(readFileSync(join(DATA, p), 'utf8'));

export function loadSpolecna(): SpolecnaData {
  const polozky = existsSync(join(DATA, 'polozky.json')) ? read('polozky.json') : undefined;
  return { zakon: read('zakon.json'), predikce: read('mf-predikce.json'), makro: read('mf-makro.json'), polozky };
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
  const monitor: MonitorObec = JSON.parse(readFileSync(monitorFile, 'utf8'));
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
    monitor,
    dnv: cfg.dnv ? dnvSKoeficienty(cfg.dnv, cfg.ico, row.obyv, kod) : dnvZOdhadu(kod, cfg.ico, row.obyv, monitor),
    vychoziVstupy: cfg.vychoziVstupy,
  };
}

/**
 * Doplní místní koeficienty skupin a koeficient velikosti obce z vyhlášek obce
 * (data/ozv/<IČO>.json ze Sbírky právních předpisů ÚSC). Bez vyhlášky platí zákon: místní koeficient 1,0
 * a koeficient velikosti podle počtu obyvatel (§ 11 odst. 4).
 */
export function dnvSKoeficienty(cfg: any, ico: string, obyv: number, kod: string): DnvObec {
  const nazevObce = ciselnik().get(kod)?.nazev;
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
    for (let y = y0 + 1; y <= posledni; y++) koef[y] = k(y);
    return { ...s, koefVychozi: k(y0), koef };
  });
  const zakonny = zakonnyKoefVelikosti(zakon, kod, obyv);
  const koefVelikosti = koeficientVelikosti(pred, posledni, zakonny) ?? zakonny;
  const zdroj = [
    ...cfg.zdroj,
    ...(pred.length
      ? pred.map((p) => ({ nazev: `Vyhláška obce č. ${p.cislo} ${p.nazev} (účinnost od ${p.ucinnostOd})`, url: p.url, datum: ozv.zdroj.datum }))
      : ozv
        ? [{ nazev: 'Obec nemá vyhlášku o koeficientech DNV – místní koeficient 1,0 (§ 12 odst. 3), koeficient velikosti dle § 11 odst. 4', url: ozv.zdroj?.url, datum: ozv.zdroj?.datum }]
        : [{ nazev: 'Vyhlášky obce o koeficientech DNV zatím nebyly načteny – koeficienty se drží na úrovni výchozího roku; zkontrolujte ve Sbírce právních předpisů ÚSC', url: 'https://sbirkapp.gov.cz', datum: new Date().toISOString().slice(0, 10) }]),
  ];
  // Jen platné nebo budoucí vyhlášky – u zrušených varování nevadí.
  const varovani = pred
    .filter((p: any) => !/zrušeno/i.test(p.platnost ?? '') && (p.varovani?.length ?? 0) > 0)
    .map((p: any) => ({ vyhlaska: `č. ${p.cislo}`, url: p.url, text: p.varovani.join(' ') }));
  return { ...cfg, zdroj, skupiny, dum: { ...cfg.dum, koefVelikosti }, ...(varovani.length ? { varovani } : {}) };
}

/** Obce, pro které jsou data Monitoru (z API nebo z hromadného zpracování). */
/** Skupiny daně z nemovitých věcí (§ 5a, § 10a zákona č. 338/1992 Sb.); zemědělské pozemky nemají inflační koeficient. */
export const SKUPINY_DNV: { id: string; druh: 'stavba' | 'pozemek'; zemedelsky: boolean; nazev: string }[] = [
  { id: 'st_a', druh: 'stavba', zemedelsky: false, nazev: 'a) obytné budovy' },
  { id: 'st_b', druh: 'stavba', zemedelsky: false, nazev: 'b) rekreační budovy' },
  { id: 'st_c', druh: 'stavba', zemedelsky: false, nazev: 'c) garáže' },
  { id: 'st_d', druh: 'stavba', zemedelsky: false, nazev: 'd) podnikání – zemědělská prvovýroba, lesnictví, vodní hospodářství' },
  { id: 'st_e', druh: 'stavba', zemedelsky: false, nazev: 'e) podnikání – průmysl, stavebnictví, doprava, energetika' },
  { id: 'st_f', druh: 'stavba', zemedelsky: false, nazev: 'f) podnikání – ostatní druhy' },
  { id: 'st_g', druh: 'stavba', zemedelsky: false, nazev: 'g) ostatní zdanitelné stavby' },
  { id: 'st_h', druh: 'stavba', zemedelsky: false, nazev: 'h) ostatní zdanitelné jednotky (byty)' },
  { id: 'po_a', druh: 'pozemek', zemedelsky: true, nazev: 'a) vybrané zemědělské pozemky (orná, zahrady, sady)' },
  { id: 'po_b', druh: 'pozemek', zemedelsky: true, nazev: 'b) trvalé travní porosty' },
  { id: 'po_c', druh: 'pozemek', zemedelsky: false, nazev: 'c) lesní pozemky' },
  { id: 'po_d', druh: 'pozemek', zemedelsky: false, nazev: 'd) zemědělské zpevněné plochy' },
  { id: 'po_e', druh: 'pozemek', zemedelsky: false, nazev: 'e) ostatní zpevněné plochy' },
  { id: 'po_f', druh: 'pozemek', zemedelsky: false, nazev: 'f) stavební pozemky' },
  { id: 'po_g', druh: 'pozemek', zemedelsky: false, nazev: 'g) nevyužitelné ostatní plochy (vč. zeleně)' },
  { id: 'po_h', druh: 'pozemek', zemedelsky: false, nazev: 'h) jiné plochy' },
  { id: 'po_i', druh: 'pozemek', zemedelsky: false, nazev: 'i) vybrané ostatní plochy' },
  { id: 'po_j', druh: 'pozemek', zemedelsky: false, nazev: 'j) zastavěné plochy a nádvoří' },
];

let medianCenyCache: number | undefined;
let odhadCache: { zdroj: any; obce: Record<string, { dan: Record<string, number>; mira: Record<string, number>; cenaPudy: number | null }> } | null | undefined;

/**
 * DNV obce bez ruční konfigurace: podíly skupin z odhadu podle RÚIAN (data/dnv/odhad.json).
 * Zemědělské pozemky (a, b) se počítají přesně – výměra × úřední cena × sazba, místní koeficient se na ně
 * nevztahuje – a jejich daň se ukotví ke skutečnému výnosu 1511. Zbytek výnosu se rozdělí mezi ostatní
 * skupiny podle odhadu (× místní koeficient z vyhlášky obce, je-li známa). RÚIAN nezná vlastníky ani
 * zpevněné plochy, proto jsou podíly ostatních skupin hrubší; celková částka vždy odpovídá skutečnosti.
 */
export function dnvZOdhadu(kod: string, ico: string, obyv: number, monitor: MonitorObec): DnvObec | null {
  if (odhadCache === undefined) {
    const f = join(DATA, 'dnv', 'odhad.json');
    odhadCache = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  }
  const o = odhadCache?.obce[kod];
  if (!o) return null;
  const roky = Object.keys(monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)));
  const y0 = Math.max(...roky);
  const vynos = monitor.obdobi[`${y0}-12`]?.p['1511']?.[0] ?? 0;
  if (!(vynos > 0)) return null;
  medianCenyCache ??= (() => {
    const c = Object.values(JSON.parse(readFileSync(join(DATA, 'dnv', 'ceny-pudy.json'), 'utf8')).ceny as Record<string, number>).sort((a, b) => a - b);
    return c[c.length >> 1];
  })();
  const cenaPudy = o.cenaPudy ?? medianCenyCache;
  const fmt = (x: number) => Math.round(x).toLocaleString('cs-CZ');
  const cfg = {
    vychoziRok: y0,
    zdroj: [{ nazev: `Podíly skupin: odhad z RÚIAN a cen půdy (vyhláška č. 298/2014 Sb.), zemědělské pozemky ukotveny ke skutečnému výnosu ${y0}`, url: odhadCache!.zdroj?.url, datum: odhadCache!.zdroj?.datum }],
    skupiny: SKUPINY_DNV.map((s) => ({ ...s, podil: 0, poznamka: o.mira[s.id] ? `RÚIAN: ${fmt(o.mira[s.id])} m²${s.druh === 'stavba' ? '' : ' výměry'}, odhad daně bez koeficientů ${fmt(o.dan[s.id] ?? 0)} Kč` : 'V RÚIAN nezjištěno.' })),
    dum: { zastavenaPlocha: 130, dalsichPodlazi: 0, zahrada: 600, cenaPudy, skupinaStavby: 'st_a', skupinaZahrady: 'po_a' },
  };
  const d = dnvSKoeficienty(cfg, ico, obyv, kod);
  const zakonny = zakonnyKoefVelikosti(loadSpolecna().zakon, kod, obyv);
  const vaha = (id: string) => {
    const s = d.skupiny.find((x) => x.id === id)!;
    const kv = id === 'st_a' || id === 'st_h' ? d.dum.koefVelikosti / zakonny : 1;
    return (o.dan[id] ?? 0) * s.koefVychozi * kv;
  };
  const ostatni = d.skupiny.filter((s) => !s.zemedelsky).reduce((a, s) => a + vaha(s.id), 0);
  const zemOdhad = vaha('po_a') + vaha('po_b');
  if (!ostatni && !zemOdhad) return null;
  // Podíl zemědělských pozemků: jejich odhadnutá daň / skutečný výnos (nejvýš 90 %, bez ostatních 100 %).
  const zem = ostatni ? Math.min(0.9, zemOdhad / vynos) : 1;
  for (const s of d.skupiny) {
    if (s.zemedelsky) s.podil = zem ? (vaha(s.id) / (vaha('po_a') + vaha('po_b'))) * zem : 0;
    else s.podil = ostatni ? ((1 - zem) * vaha(s.id)) / ostatni : 0;
  }
  return d;
}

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
