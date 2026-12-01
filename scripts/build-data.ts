// Sestaví z ručně kurátorovaných a stažených dat v data/ statické balíčky pro web (public/data).
// Stejné funkce používají testy, takže web i testy počítají ze stejných dat.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DnvObec, KonstantyVyhlasky, MonitorObec, ObecData, SpolecnaData, Vyhlaska, Zakon } from '../src/core/types.ts';
import { nasobekPP } from '../src/core/rud.ts';
import { makroKDatu } from '../src/core/stav.ts';
import { koeficientSkupiny, koeficientVelikosti, kuHlavni, odRoku, type FsKoeficienty, type OzvPredpis } from '../src/core/ozv.ts';
import { velikostVRoce, zakonnyKoefVelikosti } from '../src/core/dnv.ts';
import { vypocet } from '../src/core/vyhled.ts';
import { vychoziVstupy } from '../src/core/vstupy.ts';
import { obecSRucnimRozpoctem, pravidloMesta, rokRucnihoZadani } from '../src/core/mc.ts';

const DATA = join(import.meta.dirname, '..', 'data');
const read = (p: string) => JSON.parse(readFileSync(join(DATA, p), 'utf8'));

let spolecnaCache: SpolecnaData | null = null;
export function loadSpolecna(): SpolecnaData {
  if (spolecnaCache) return spolecnaCache;
  const polozky = existsSync(join(DATA, 'polozky.json')) ? read('polozky.json') : undefined;
  const zakon: Zakon = read('zakon.json');
  const verze = (f: string) => (existsSync(join(DATA, f)) ? read(f).verze : undefined);
  spolecnaCache = {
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
  return spolecnaCache;
}

/** Praha, Brno, Ostrava, Plzeň – procento pevně podle zákona, mimo celkové procento ostatních obcí. */
const VELKA_MESTA = new Set(['554782', '582786', '554821', '554791']);

const konstantyCache = new Map<string, KonstantyVyhlasky>();
/** Celostátní údaje vyhlášky. ΣPP ostatních obcí, není-li v textu vyhlášky, se sečte z tabulky. */
export function konstantyVyhlasky(v: Vyhlaska, zakon: Zakon): KonstantyVyhlasky {
  const c = konstantyCache.get(v.cislo);
  if (c) return c;
  if (v.cpo == null) throw new Error(`Vyhláška ${v.cislo} nemá celkové procento ostatních obcí`);
  const zv = obceSeZvysenim(v);
  const sumPP = v.sumPPostatni ?? v.obce.filter((o) => !VELKA_MESTA.has(o.kod)).reduce((s, o) => s + nasobekPP(o.obyv, zakon), 0);
  const k: KonstantyVyhlasky = {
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
  konstantyCache.set(v.cislo, k);
  return k;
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
/** `posledniCelyMax`: výchozí vyhláška nejvýš pro rok po tomto roce (městská část s opožděným Monitorem). */
export function loadObec(kod: string, posledniCelyMax = Infinity): ObecData {
  const cfgFile = join(DATA, 'obce', `${kod}.json`);
  const cfg = existsSync(cfgFile) ? read(`obce/${kod}.json`) : { kod, ico: ciselnik().get(kod)?.ico };
  if (!cfg.ico) throw new Error(`Obec ${kod} není v číselníku data/obce/ico.json`);
  const idx = vyhlaskyIndex();
  const vyhlasky: ObecData['vyhlasky'] = {};
  for (const { v, obce } of idx) {
    const o = obce.get(kod);
    if (o) vyhlasky[v.rokPrijmu!] = { cislo: v.cislo, url: v.url, ucinnostOd: v.ucinnostOd, obec: o };
  }
  const monitorFile = monitorSoubor(cfg.ico);
  if (!monitorFile) throw new Error(`Chybí data Monitoru pro IČO ${cfg.ico} – spusťte npm run data:monitor-hromadne (nebo data:monitor -- ${cfg.ico})`);
  const monitor: MonitorObec = JSON.parse(readFileSync(monitorFile, 'utf8'));
  // Výchozí vyhláška nejvýš pro rok navazující na Monitor (když se Monitor opozdí za novou vyhláškou).
  const posledniCely = Math.min(posledniCelyMax, Math.max(...Object.keys(monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)))));
  const base = ([...idx].reverse().find((x) => x.v.rokPrijmu! <= posledniCely + 1) ?? idx[idx.length - 1]).v;
  for (const y of Object.keys(vyhlasky)) if (Number(y) > base.rokPrijmu!) delete vyhlasky[y];
  const row = vyhlasky[base.rokPrijmu!]?.obec;
  if (!row) throw new Error(`Obec ${kod} chybí ve vyhlášce ${base.cislo}`);
  const { ucinnostOd: _u, prechodna: _p, ...vychoziVyhlaska } = konstantyVyhlasky(base, loadSpolecna().zakon);
  return {
    kod,
    ico: cfg.ico,
    nazev: row.nazev,
    okres: row.okres,
    kraj: row.kraj,
    vyhlasky,
    vychoziVyhlaska,
    monitor,
    dnv: cfg.dnv ? dnvSKoeficienty(cfg.dnv, cfg.ico, row.obyv, kod, row.nazev) : dnvZOdhadu(kod, cfg.ico, row.obyv, monitor),
    vychoziVstupy: cfg.vychoziVstupy,
    vychoziVstupyVyhlaska: cfg.vychoziVstupyVyhlaska,
    ...(skoly(cfg.ico) ? { skoly: skoly(cfg.ico) } : {}),
  };
}

let skolyCache: { obce: Record<string, NonNullable<ObecData['skoly']>> } | null | undefined;
/** Děti a žáci MŠ a ZŠ zřizovaných obcí (data/obce/skoly.json, scripts/fetch-skoly.ts). */
function skoly(ico: string): ObecData['skoly'] {
  if (skolyCache === undefined) {
    const f = join(DATA, 'obce', 'skoly.json');
    skolyCache = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  }
  return skolyCache?.obce[ico];
}

/**
 * Doplní místní koeficienty skupin a koeficient velikosti obce z vyhlášek obce
 * (data/ozv/<IČO>.json ze Sbírky právních předpisů ÚSC). Bez vyhlášky platí zákon: místní koeficient 1,0
 * a koeficient velikosti podle počtu obyvatel (§ 11 odst. 4).
 */
let fsCache: { od: number; do: number; zdroj: any; roky: Record<string, Record<string, any>> } | null | undefined;

/**
 * Koeficienty obce z registru Finanční správy (data/dnv/fs-koeficienty.json, scripts/fetch-fs-koeficienty.ts).
 * Nepoužije se, když registr obec popisuje jen výčtem parcel (váhu parcel neznáme) nebo jde o město
 * s částmi bez společné hodnoty.
 */
export function fsKoeficienty(kod: string): (FsKoeficienty & { zdroj: any; kv?: number; kvKu?: Record<string, number> }) | undefined {
  if (fsCache === undefined) {
    const f = join(DATA, 'dnv', 'fs-koeficienty.json');
    fsCache = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  }
  if (!fsCache) return undefined;
  const roky: FsKoeficienty['roky'] = {};
  for (let y = fsCache.od; y <= fsCache.do; y++) roky[y] = fsCache.roky[y]?.[kod];
  const hodnoty = (x: any) => x && (x.o || x.ku || x.sk);
  // Rok popsaný jen výčtem parcel (váhu parcel neznáme) registr nepokryje: platí pro něj a starší roky
  // vyhlášky obce, registr až od dalšího roku. Je-li tak popsaný poslední rok, registr se nepoužije.
  const parcelove = Object.keys(roky).map(Number).filter((y) => roky[y]?.parcely && !hodnoty(roky[y]));
  const od = parcelove.length ? Math.max(...parcelove) + 1 : fsCache.od;
  if (od > fsCache.do) return undefined;
  for (const y of Object.keys(roky).map(Number)) if (y < od) delete roky[y];
  const posl = fsCache.roky[fsCache.do]?.[kod];
  return { od, do: fsCache.do, roky, zdroj: fsCache.zdroj, kv: posl?.kv, kvKu: posl?.kvKu };
}

export function dnvSKoeficienty(cfg: any, ico: string, obyv: number, kod: string, nazev?: string, kodMesta = kod): DnvObec {
  const nazevObce = nazev ?? ciselnik().get(kod)?.nazev;
  const zakon = loadSpolecna().zakon;
  const file = join(DATA, 'ozv', `${ico}.json`);
  const ozv = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const pred: OzvPredpis[] = ozv?.predpisy ?? [];
  const y0: number = cfg.vychoziRok;
  const fs = fsKoeficienty(kod);
  // Poslední rok, od kterého se mění koeficienty (vyhláška účinná v roce R platí až od R+1, příp. R+2).
  const posledni = Math.max(y0 + 1, fs?.do ?? 0, ...pred.map((p) => odRoku(p)).filter(Number.isFinite));
  // Koeficient velikosti obce po letech z registru (obytné budovy a byty § 11 odst. 4, stavební pozemky
  // § 6 odst. 3): obce ho v roce 2025 často zvýšily a místní koeficient snížily (Mladá Boleslav 2 × 3 →
  // 3,5 × 1,7). Samostatná řada `velikost` skupiny (výpočet ji násobí poměrem k výchozímu roku); místní
  // koeficient `koef` zůstává čistě místní.
  const zakonnyKv = zakonnyKoefVelikosti(zakon, kodMesta, obyv);
  const velikost = (druh: 'kv' | 'pz', y: number): number => {
    if (!fs) return 1;
    const yy = Math.max(fs.od, Math.min(fs.do, y));
    const x: any = fs.roky[yy];
    const v = kuHlavni(x?.[druh + 'Ku'], nazevObce) ?? x?.[druh] ?? zakonnyKv;
    // Po posledním roce registru: koeficient velikosti z vyhlášky, která začne platit později (jen stavby).
    if (druh === 'kv' && y > fs.do && pred.some((p) => odRoku(p) > fs.do && odRoku(p) <= y && (p.koeficienty?.koefVelikosti != null || p.koeficienty?.velikostOKategorii))) {
      return koeficientVelikosti(pred, y, zakonnyKv) ?? v;
    }
    return v;
  };
  const druhVelikosti = (id: string) => (id === 'st_a' || id === 'st_h' ? 'kv' : id === 'po_f' ? 'pz' : null);
  const skupiny = cfg.skupiny.map((s: any) => {
    const koef: Record<string, number> = {};
    // Pojistka proti chybě čtení vyhlášky (mimo 0,5–5,0 → 1,0); registr do 2024 může mít místní × 1,5 (až 7,5).
    const k = (y: number) => { const x = koeficientSkupiny(pred, y, s.id, nazevObce, fs); return x >= 0.5 && x <= (fs && y <= Math.min(fs.do, 2024) ? 7.5 : 5) ? x : 1; };
    // Všechny roky od 2021 včetně výchozího: výhled k dřívějšímu datu posouvá výchozí rok zpět a filtruje
    // koeficienty podle toho, kdy byly vyhlášené.
    for (let y = Math.min(2021, y0); y <= posledni; y++) koef[y] = k(y);
    // Koeficient velikosti po letech – jen když se mění (jinak se nic nemění a data zůstanou stejná).
    const druh = druhVelikosti(s.id);
    const vel: Record<string, number> = {};
    if (druh) for (const y of Object.keys(koef)) vel[y] = velikost(druh, Number(y));
    const meniSe = new Set(Object.values(vel)).size > 1;
    return { ...s, koefVychozi: k(y0), koef, ...(meniSe ? { velikost: vel } : {}) };
  });
  const zakonny = zakonnyKoefVelikosti(zakon, kodMesta, obyv);
  // Koeficient velikosti: z vyhlášky platné po posledním roce registru, jinak z registru (k. ú. se jménem
  // obce, jinak obec), jinak ze zákona.
  const kvVyhlaska = fs && !pred.some((p) => odRoku(p) > fs.do && (p.koeficienty?.koefVelikosti != null || p.koeficienty?.velikostOKategorii)) ? null : koeficientVelikosti(pred, posledni, zakonny);
  // Nový dům: stejná řada jako skupina obytných budov (poslední rok); bez registru vyhláška, jinak zákon.
  const koefVelikosti = fs ? velikost('kv', posledni) : kvVyhlaska ?? zakonny;
  const zdroj = [
    ...cfg.zdroj,
    ...(fs ? [{ nazev: `Koeficienty ${fs.od}–${fs.do}: ${fs.zdroj.nazev}`, url: fs.zdroj.url, datum: fs.zdroj.datum }] : []),
    ...(pred.length
      ? pred.map((p) => ({ nazev: `Vyhláška obce č. ${p.cislo} ${p.nazev} (účinnost od ${p.ucinnostOd})`, url: p.url, datum: ozv.zdroj.datum }))
      : ozv
        ? [{ nazev: 'Obec nemá vyhlášku o koeficientech DNV – místní koeficient 1,0 (§ 12 odst. 3), koeficient velikosti dle § 11 odst. 4', url: ozv.zdroj?.url, datum: ozv.zdroj?.datum }]
        : [{ nazev: fs ? `Vyhlášky obce o koeficientech DNV ze Sbírky zatím nebyly načteny – koeficienty do roku ${fs.do} podle registru Finanční správy, dál beze změny; zkontrolujte ve Sbírce právních předpisů ÚSC` : 'Vyhlášky obce o koeficientech DNV zatím nebyly načteny – koeficienty se drží na úrovni výchozího roku; zkontrolujte ve Sbírce právních předpisů ÚSC', url: 'https://sbirkapp.gov.cz', datum: new Date().toISOString().slice(0, 10) }]),
  ];
  // Varování u vyhlášek, které platí v některém roce modelu (od 2024 – výchozí rok i paměť); vyhláška
  // zrušená dřív nevadí. „Bude zrušeno…“ ještě platí.
  const zrusenoDo = (p: any) => {
    const m = /^(?:bude\s+)?zrušeno k (\d{2})\.(\d{2})\.(\d{4})/i.exec(p.platnost ?? '');
    return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
  };
  const varovani = pred
    .filter((p: any) => { const z = zrusenoDo(p); return (z == null || z > '2024-01-01') && (p.varovani?.length ?? 0) > 0; })
    .map((p: any) => ({ vyhlaska: `č. ${p.cislo}`, url: p.url, text: p.varovani.join(' ') }));
  return { ...cfg, zdroj, skupiny, dum: { ...cfg.dum, koefVelikosti }, ...(varovani.length ? { varovani } : {}), ...(ozv ? {} : { bezVyhlasek: true }), ...(fs ? { koefFs: { do: fs.do } } : {}) };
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
export function dnvZOdhadu(kod: string, ico: string, obyv: number, monitor: MonitorObec, odhadKod = kod, nazev?: string, rokBezVynosu?: number): DnvObec | null {
  if (odhadCache === undefined) {
    const f = join(DATA, 'dnv', 'odhad.json');
    odhadCache = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  }
  const o = odhadCache?.obce[odhadKod];
  if (!o) return null;
  const roky = Object.keys(monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)));
  // Část s ručně zadaným rozpočtem: výnos zadá až uživatel – podíly skupin podle odhadu bez ukotvení.
  const y0 = roky.length ? Math.max(...roky) : rokBezVynosu!;
  let vynos = monitor.obdobi[`${y0}-12`]?.p['1511']?.[0] ?? 0;
  if (!(vynos > 0) && rokBezVynosu == null) return null;
  medianCenyCache ??= (() => {
    const c = Object.values(JSON.parse(readFileSync(join(DATA, 'dnv', 'ceny-pudy.json'), 'utf8')).ceny as Record<string, number>).sort((a, b) => a - b);
    return c[c.length >> 1];
  })();
  const cenaPudy = o.cenaPudy ?? medianCenyCache;
  const fmt = (x: number) => Math.round(x).toLocaleString('cs-CZ');
  const cfg = {
    odhadRuian: true,
    vychoziRok: y0,
    zdroj: [{ nazev: `Podíly skupin: odhad z RÚIAN a cen půdy (vyhláška č. 298/2014 Sb.), ${odhadKod !== kod ? 'za celé město (podíl zemědělských pozemků podle struktury města)' : `zemědělské pozemky ukotveny ke skutečnému výnosu ${y0}`}`, url: odhadCache!.zdroj?.url, datum: odhadCache!.zdroj?.datum }],
    skupiny: SKUPINY_DNV.map((s) => ({ ...s, podil: 0, poznamka: o.mira[s.id] ? `RÚIAN: ${fmt(o.mira[s.id])} m²${s.druh === 'stavba' ? '' : ' výměry'}, odhad daně bez koeficientů ${fmt(o.dan[s.id] ?? 0)} Kč` : 'V RÚIAN nezjištěno.' })),
    dum: { zastavenaPlocha: 130, dalsichPodlazi: 0, zahrada: 600, cenaPudy, skupinaStavby: 'st_a', skupinaZahrady: 'po_a' },
  };
  const d = dnvSKoeficienty(cfg, ico, obyv, kod, nazev, odhadKod);
  // Koeficient velikosti podle zákona platí pro celé město (i jeho části) – kód města.
  const zakonny = zakonnyKoefVelikosti(loadSpolecna().zakon, odhadKod, obyv);
  // Váhy skupin ve výchozím roce: koeficient velikosti toho roku (řada z registru), ne posledního.
  const kvY0 = (id: string) => velikostVRoce(d, id, y0) ?? d.dum.koefVelikosti;
  const vaha = (id: string) => {
    const s = d.skupiny.find((x) => x.id === id)!;
    const kv = id === 'st_a' || id === 'st_h' ? kvY0(id) / zakonny : 1;
    return (o.dan[id] ?? 0) * s.koefVychozi * kv;
  };
  const ostatni = d.skupiny.filter((s) => !s.zemedelsky).reduce((a, s) => a + vaha(s.id), 0);
  const zemOdhad = vaha('po_a') + vaha('po_b');
  if (!ostatni && !zemOdhad) return null;
  if (!(vynos > 0)) vynos = ostatni + zemOdhad;
  // Podíl zemědělských pozemků: jejich odhadnutá daň / skutečný výnos (nejvýš 90 %, bez ostatních 100 %).
  // Městská část: odhad z RÚIAN je za celé město – podíl zemědělských pozemků podle jeho struktury,
  // ne proti výnosu části (výnos části by ho mnohonásobně nadsadil).
  const zem = !ostatni ? 1 : odhadKod !== kod ? zemOdhad / (ostatni + zemOdhad) : Math.min(0.9, zemOdhad / vynos);
  for (const s of d.skupiny) {
    if (s.zemedelsky) s.podil = zem ? (vaha(s.id) / (vaha('po_a') + vaha('po_b'))) * zem : 0;
    else s.podil = ostatni ? ((1 - zem) * vaha(s.id)) / ostatni : 0;
  }
  return d;
}

/** Městské části a obvody statutárních měst (data/obce/mc.json, scripts/fetch-mc.ts). */
let castiCache: Map<string, { kod: string; nazev: string; mesto: string; mestoNazev: string; ico?: string; data: 'monitor' | 'rucne' }> | undefined;
export function casti() {
  if (!castiCache) {
    const f = join(DATA, 'obce', 'mc.json');
    castiCache = new Map(existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).casti.map((c: any) => [c.kod, c]) : []);
  }
  return castiCache;
}
export function dostupneCasti(): string[] {
  // Části s daty Monitoru (Praha) a části mimo Prahu s ručním zadáním výchozího rozpočtu – vždy jen při
  // datech Monitoru města (bez hromadných dat, např. mimo main, se část přeskočí jako obec bez Monitoru).
  const mestoMa = (kod: string) => { const ico = ciselnik().get(kod)?.ico; return !!ico && !!monitorSoubor(ico); };
  return [...casti().values()].filter((c) => mestoMa(c.mesto) && ((c.ico && monitorSoubor(c.ico)) || c.data === 'rucne')).map((c) => c.kod);
}

/**
 * Data městské části / obvodu: vlastní Monitor (Praha) nebo prázdný (ruční zadání), sdílené daně
 * a vyhlášky MF města (model převodů od města), DNV podle registru Finanční správy pro část s podíly
 * skupin odhadnutými za celé město.
 */
let predvyplneniCache: Record<string, NonNullable<NonNullable<ObecData['mc']>['predvyplneni']>> | undefined;
/** Skutečnost částí mimo Prahu z veřejných zdrojů (scripts/fetch-predvyplneni-mc.ts). */
function predvyplneni() {
  if (!predvyplneniCache) {
    const f = join(DATA, 'obce', 'mc-predvyplneni.json');
    predvyplneniCache = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).casti : {};
  }
  return predvyplneniCache!;
}

export function loadMc(kod: string): ObecData {
  const c = casti().get(kod);
  if (!c) throw new Error(`Městská část ${kod} není v data/obce/mc.json`);
  const prazdny: MonitorObec = { ico: c.ico ?? '', nazev: c.nazev, zdroj: { nazev: 'Rozpočet zadaný ručně (městská část v Monitoru samostatně není)', url: '', datum: '' }, obdobi: {} };
  const monitor: MonitorObec = c.data === 'monitor' && c.ico ? JSON.parse(readFileSync(monitorSoubor(c.ico)!, 'utf8')) : prazdny;
  // Vyhlášky města nejvýš pro rok navazující na poslední celý rok části (Monitor části se může opozdit).
  const celeCasti = Object.keys(monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)));
  const mesto = loadObec(c.mesto, c.data === 'monitor' && celeCasti.length ? Math.max(...celeCasti) : Infinity);
  // Sdílené daně města po obdobích (jen položky sdílených daní – zbytek Monitoru města část nepotřebuje).
  const mestoMonitor: MonitorObec = {
    ...mesto.monitor,
    obdobi: Object.fromEntries(Object.entries(mesto.monitor.obdobi).map(([k, o]) => [k, { p: Object.fromEntries(Object.entries(o.p).filter(([pol]) => /^1[12]/.test(pol))), v: {}, f: {}, u: {} }])),
  };
  const obyv = mesto.vyhlasky[mesto.vychoziVyhlaska.rok]?.obec.obyv ?? 0;
  // Koeficienty DNV stanovuje vyhláškou město (pro své části / k. ú.); registr FS je vede po částech.
  const dnvCasti = ['vlastni', 'cast'].includes(pravidloMesta(c.mesto)?.dnv.druh ?? '');
  const rokMesta = Math.max(...Object.keys(mesto.monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4))));
  const dnv = !dnvCasti ? null
    : c.data === 'monitor' && c.ico ? dnvZOdhadu(kod, mesto.ico, obyv, monitor, c.mesto, c.nazev)
    : dnvZOdhadu(kod, mesto.ico, obyv, prazdny, c.mesto, c.nazev, rokMesta);
  return {
    ...mesto,
    kod,
    ico: c.ico ?? '',
    nazev: c.nazev,
    monitor,
    dnv,
    mc: { mesto: c.mesto, mestoNazev: c.mestoNazev, data: c.data, mestoMonitor, ...(c.data === 'rucne' && predvyplneni()[kod] ? { predvyplneni: predvyplneni()[kod] } : {}) },
  };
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
  const sp = loadSpolecna();
  let vynechano = 0;
  for (const kod of [...dostupneObce(), ...dostupneCasti()]) {
    // Obec, pro kterou výpočet neproběhne (např. Monitor bez celého roku, obec chybí v nové vyhlášce MF, část
    // bez Monitoru města), se na web nedá – stránka by spadla. Městská část s ručně zadávaným rozpočtem nemá
    // data Monitoru – výpočet proběhne až po zadání.
    let o: ObecData | undefined;
    try {
      o = casti().has(kod) ? loadMc(kod) : loadObec(kod);
      // Část s ručním zadáním: zkušební výpočet se vzorovým rozpočtem (ověří data města).
      const t = o.mc?.data === 'rucne' ? obecSRucnimRozpoctem(o, { rok: rokRucnihoZadani(o), hodnoty: { '4137': 50e6, '1511': 5e6, '1o': 2e6, '2': 5e6, '50': 30e6, '5o': 30e6, stav_bu: 10e6 } }) : o;
      vypocet(sp, t, vychoziVstupy(t));
    } catch (e) {
      console.log(`Vynechána obec ${kod} ${o?.nazev ?? ''}: ${(e as Error).message}`);
      // Výpadek dat u mnoha obcí nesmí potichu zmenšit web – sestavení selže.
      if (++vynechano > 20) throw new Error('Vynecháno víc než 20 obcí – zkontrolujte data Monitoru.');
      continue;
    }
    writeFileSync(join(out, 'obce', `${kod}.json`), JSON.stringify(o));
    index.push([kod, o.nazev, o.okres]);
  }
  index.sort((a, b) => a[1].localeCompare(b[1], 'cs') || a[2].localeCompare(b[2], 'cs'));
  writeFileSync(join(out, 'obce.json'), JSON.stringify(index));
  console.log(`public/data: ${index.length} obcí`);
}
