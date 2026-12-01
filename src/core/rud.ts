// Sdílené daně obce podle zákona o rozpočtovém určení daní (zákon č. 243/2000 Sb.).
//
// Vzorce a pořadí operací odpovídají referenčnímu Excelu (build2.py, listy Vysledek a Overeni),
// aby výsledek pro Dřínov seděl na ±1 Kč.
//
// Princip:  příjem = celostátní výnos(t) × podíl obcí(t) × procento obce(t) × kalibrace
//           DPFO navíc + celostátní DPFO × podíl závislé činnosti × 1,5 % × procento dle zaměstnanců
// Časování: roční příjem roku t určuje zářijová vyhláška roku t (v září se nárok přepočte od 1. 1.).
//           Ta bere obyvatele k 1. 1. t a děti/žáky k 30. 9. t−1.
import type { MfPredikce, ObecData, Vstupy, Zakon } from './types';
import { carry, input, range } from './util';

export const SDILENE = ['1111', '1112', '1113', '1121', '1211'] as const;
export const DPFO_POLOZKY = ['1111', '1112', '1113'] as const;

// ------------------------------------------------------------------ celostátní výnosy
export interface NarodniRok {
  rok: number;
  /** Surová řada MF (mld. Kč) prodloužená za horizont tempem posledního roku. */
  dph: number;
  dpfo: number;
  dppoHruba: number; // včetně daně z neočekávaných zisků
  windfall: number;
  stav: string;
}

export function narodniRada(p: MfPredikce, doRoku: number): Record<number, NarodniRok> {
  const roky = Object.keys(p.roky).map(Number).sort((a, b) => a - b);
  const last = roky[roky.length - 1];
  const out: Record<number, NarodniRok> = {};
  for (const y of roky) {
    const r = p.roky[y];
    out[y] = { rok: y, dph: r.dph, dpfo: r.dpfo, dppoHruba: r.dppo, windfall: p.windfall[y] ?? 0, stav: r.stav };
  }
  // Za horizontem predikce: tempo posledního roku (Excel: K = J*J/I).
  const a = out[last - 1];
  const b = out[last];
  for (let y = last + 1; y <= doRoku; y++) {
    const prev = out[y - 1];
    out[y] = {
      rok: y,
      dph: (prev.dph * b.dph) / a.dph,
      dpfo: (prev.dpfo * b.dpfo) / a.dpfo,
      dppoHruba: (prev.dppoHruba * b.dppoHruba) / a.dppoHruba,
      windfall: p.windfall[y] ?? 0,
      stav: 'extrapolace',
    };
  }
  return out;
}

export interface ScenarRok { dph: number; dpfo: number; dppo: number }

/** Celostátní výnosy podle scénáře; výchozí rok = data MF, dál meziroční růst (konzervativní −1,5 p. b.). */
export function scenarRada(
  rada: Record<number, NarodniRok>,
  od: number,
  doRoku: number,
  konzervativni: boolean,
  snizeni: number,
): Record<number, ScenarRok> {
  const net = (y: number) => rada[y].dppoHruba - rada[y].windfall;
  const s = konzervativni ? snizeni : 0;
  const out: Record<number, ScenarRok> = {};
  out[od] = { dph: rada[od].dph, dpfo: rada[od].dpfo, dppo: net(od) };
  for (let y = od + 1; y <= doRoku; y++) {
    const p = out[y - 1];
    out[y] = {
      dph: p.dph * (rada[y].dph / rada[y - 1].dph - s),
      dpfo: p.dpfo * (rada[y].dpfo / rada[y - 1].dpfo - s),
      dppo: p.dppo * (net(y) / net(y - 1) - s),
    };
  }
  return out;
}

// ------------------------------------------------------------------ procento obce
/** Násobek postupných přechodů (příloha č. 2 zákona). */
export function nasobekPP(obyv: number, z: Zakon): number {
  const t = z.prechody; // [0–50, 51–2000, 2001–30000, 30001+]
  if (obyv <= t[1].nad) return obyv * t[0].koef;
  if (obyv <= t[2].nad) return t[1].zaklad + (obyv - t[1].nad) * t[1].koef;
  if (obyv <= t[3].nad) return t[2].zaklad + (obyv - t[2].nad) * t[2].koef;
  return t[3].zaklad + (obyv - t[3].nad) * t[3].koef;
}

/**
 * Přepočtený počet dětí a žáků pro vyhlášku roku `rokVyhlasky` (NV 427/2025 Sb.):
 * MŠ × 1,2 + ZŠ × 1,0, + 10 pro obce s 0 < počet ≤ 500, jen do vyhlášky roku 2026 (§ 2 platí do 31. 12. 2026).
 */
export function prepocetZaku(ms: number, zs: number, rokVyhlasky: number, z: Zakon): number {
  const tot = ms + zs;
  if (rokVyhlasky < (z.zaci.odVyhlasky ?? 0)) return tot; // dřívější znění: prostý počet
  const plus = rokVyhlasky <= z.zaci.posledniVyhlaskaSeZvysenim && tot > 0 && tot <= z.zaci.hraniceZvyseni ? z.zaci.zvyseni : 0;
  return ms * z.zaci.koefMS + zs * z.zaci.koefZS + plus;
}

export interface Soucty { vymera: number; obyv: number; zaci: number; pp: number }

/** Váhy kritérií platné pro vyhlášku daného roku. */
export function vahyPro(z: Zakon, rokVyhlasky: number): Zakon['vahy'] {
  const d = (z.vahyDrive ?? []).filter((x) => rokVyhlasky <= x.doVyhlasky).sort((a, b) => a.doVyhlasky - b.doVyhlasky)[0];
  return d && rokVyhlasky < z.vahy.od ? { od: 0, ...d } : z.vahy;
}

/** Procento obce podle vzorce § 4 odst. 2 (jako podíl, ne v %), s vahami platnými pro vyhlášku `rokVyhlasky`. */
export function modelProcenta(vymera: number, obyv: number, zaci: number, pp: number, cpo: number, s: Soucty, z: Zakon, rokVyhlasky = z.vahy.od): number {
  const w = vahyPro(z, rokVyhlasky);
  return (w.vymera * vymera) / s.vymera + (w.obyvatele * obyv) / s.obyv + (w.zaci * zaci) / s.zaci + (w.prechody * cpo * pp) / s.pp;
}

// ------------------------------------------------------------------ výhled
export interface RudRok {
  rok: number;
  podilObci: number;
  natDph: number;
  natDpfo: number;
  natDppo: number; // bez daně z neočekávaných zisků
  obyv: number;
  detiMS: number; // k 30. 9. roku
  zaciZS: number;
  zaciPrepocteny: number; // k 30. 9. roku, pro vyhlášku roku+1
  nasobekPP: number;
  sumaZaku: number; // ΣŽ použitá pro vyhlášku tohoto roku
  procento: number; // podíl (0,00003065)
  procentoZam: number;
  kalibrace: number;
  domyKumul: number;
  dph: number;
  dpfo: number;
  dppo: number;
  dpfoPolozky: Record<string, number>;
  celkem: number;
}

export interface Backtest {
  roky: { rok: number; skutecnost: number; model: number; pomer: number; zahrnout: boolean; vyhlaska: string; p9: number; p11: number; celyRok: boolean }[];
  koeficient: number;
}

export interface RudVysledek {
  vychoziRok: number;
  modelVychozi: number; // modelové procento ve výchozím roce
  odchylkaModelu: number; // model / vyhláška − 1
  zaciVychoziVypocet: number; // přepočtený počet z vstupů obce (kontrola proti vyhlášce)
  zaciVychoziVyhlaska: number;
  roky: RudRok[];
  backtest: Backtest;
  strukturaDpfo: Record<string, number>;
}

export function sdileneSkutecnost(o: { p: Record<string, [number, number, number]> }): number {
  return SDILENE.reduce((s, k) => s + (o.p[k]?.[0] ?? 0), 0);
}

export function backtest(obec: ObecData, z: Zakon, p: MfPredikce, vstupy: Pick<Vstupy, 'kalibraceRoky' | 'kalibraceVynechane'>, skutecnostPrepis?: Record<number, number>): Backtest {
  const roky: Backtest['roky'] = [];
  for (const [key, o] of Object.entries(obec.monitor.obdobi)) {
    const [ys, ms] = key.split('-');
    const rok = Number(ys);
    const celyRok = ms === '12';
    const v = obec.vyhlasky[rok];
    const n = p.roky[rok];
    if (!v || !n || !celyRok) continue;
    const podil = carry(z.podilObci, rok, 0);
    const P = v.obec.p9 / 100;
    const H = v.obec.p11 / 100;
    const c14 = n.dph + n.dppo - (p.windfall[rok] ?? 0);
    const c15 = n.dpfo;
    const model = ((c14 + c15) * podil * P + c15 * z.podilZavisleCinnosti * z.podilZamestnanci * H) * 1000000000;
    const skutecnost = skutecnostPrepis?.[rok] ?? sdileneSkutecnost(o);
    roky.push({ rok, skutecnost, model, pomer: skutecnost / model, zahrnout: true, vyhlaska: v.cislo, p9: v.obec.p9, p11: v.obec.p11, celyRok });
  }
  roky.sort((a, b) => a.rok - b.rok);
  // Vynechané roky; starší odkazy ukládaly zahrnuté (rok, který ve výběru není, se vynechá jen tehdy,
  // když výběr pokrývá aspoň jeden rok dat – jinak se neuplatní vůbec).
  const sel = vstupy.kalibraceRoky && roky.some((r) => vstupy.kalibraceRoky!.includes(r.rok)) ? vstupy.kalibraceRoky : null;
  const vyn = vstupy.kalibraceVynechane ?? (sel ? roky.map((r) => r.rok).filter((y) => !sel.includes(y)) : []);
  for (const r of roky) r.zahrnout = !vyn.includes(r.rok);
  const inc = roky.filter((r) => r.zahrnout);
  const koeficient = inc.length ? inc.reduce((s, r) => s + r.pomer, 0) / inc.length : 1;
  return { roky, koeficient };
}

export interface RudVstupKontext {
  zakon: Zakon;
  predikce: MfPredikce;
  obec: ObecData;
  vstupy: Vstupy;
  /** Jen pro test proti Excelu: skutečnost sdílených daní zaokrouhlená jako v Excelu. */
  skutecnostPrepis?: Record<number, number>;
}

export function vypocetRud(ctx: RudVstupKontext): RudVysledek {
  const { zakon: z, predikce: p, obec, vstupy: v } = ctx;
  const vv = obec.vychoziVyhlaska;
  const B = vv.rok;
  const E = v.horizont;
  const base = obec.vyhlasky[B].obec;
  const rada = narodniRada(p, E);
  const scen = scenarRada(rada, B, E, v.scenar === 'konzervativni', z.konzervativniSnizeni);

  const odPrepoctu = z.zaci.odVyhlasky ?? 0;
  const soucty = (rokVyhlasky: number): Soucty => {
    let zaci = vv.uhrn.zaci;
    // Výchozí vyhláška s prostým počtem, rok už s přepočteným: celostátní součet se přepočte poměrem.
    if (B < odPrepoctu && rokVyhlasky >= odPrepoctu) zaci *= z.zaci.pomerPrepoctu ?? 1;
    // Jen když výchozí vyhláška zvýšení ještě obsahuje (novější vyhlášky ho v součtu nemají).
    if (v.prepocetSumyZaku && B <= z.zaci.posledniVyhlaskaSeZvysenim && rokVyhlasky > z.zaci.posledniVyhlaskaSeZvysenim) zaci -= z.zaci.zvyseni * vv.obciSeZvysenim;
    return { vymera: vv.uhrn.vymera, obyv: vv.uhrn.obyv, zaci, pp: vv.sumPPostatni };
  };

  // Výchozí stav: model s údaji vyhlášky a vstupy obce o dětech (Excel Vysledek!C33:C36).
  const zaciVychozi = prepocetZaku(v.detiMS, v.zaciZS, B, z);
  const ppVychozi = nasobekPP(base.obyv, z);
  const modelVychozi = modelProcenta(base.vymera, base.obyv, zaciVychozi, ppVychozi, vv.cpo, soucty(B), z, B);

  const bt = backtest(obec, z, p, v, ctx.skutecnostPrepis);
  const k = v.kalibrace ? bt.koeficient : 1;

  // Struktura DPFO podle poslední celoroční skutečnosti.
  const fullYears = Object.keys(obec.monitor.obdobi).filter((x) => x.endsWith('-12')).sort();
  const lastFull = obec.monitor.obdobi[fullYears[fullYears.length - 1]];
  const dpfoSum = DPFO_POLOZKY.reduce((s, c) => s + (lastFull?.p[c]?.[0] ?? 0), 0);
  const strukturaDpfo: Record<string, number> = {};
  for (const c of DPFO_POLOZKY) strukturaDpfo[c] = dpfoSum > 0 ? (lastFull.p[c]?.[0] ?? 0) / dpfoSum : 1 / 3;

  const roky: RudRok[] = [];
  let obyv = base.obyv;
  let ms = v.detiMS;
  let zs = v.zaciZS;
  let domy = 0;
  const domyDok = (y: number) => input(v.domyDokoncene, y) ?? 0;
  domy = domyDok(B - 1); // dům dokončený v roce B−1 se daní od B (obyvatelé už jsou ve vyhlášce B)
  for (const y of range(B, E)) {
    if (y > B) {
      obyv = obyv + v.obyvatelNaDum * domyDok(y - 1);
      domy += domyDok(y - 1);
    }
    const msPrev = ms;
    const zsPrev = zs;
    // Děti/žáci k 30. 9. roku y (prázdné = jako předchozí rok).
    ms = input(v.detiMSRoky, y) ?? ms;
    zs = input(v.zaciZSRoky, y) ?? zs;
    const zaciPrepocteny = prepocetZaku(ms, zs, y + 1, z);
    const pp = nasobekPP(obyv, z);
    const podil = carry(z.podilObci, y, 0);
    let procento: number;
    if (y === B) {
      procento = base.p9 / 100;
    } else {
      const zaciProVyhlasku = prepocetZaku(msPrev, zsPrev, y, z); // = zaciPrepocteny roku y−1
      procento = ((base.p9 / 100) * modelProcenta(base.vymera, obyv, zaciProVyhlasku, pp, vv.cpo, soucty(y), z, y)) / modelVychozi;
    }
    const procentoZam = base.p11 / 100;
    const s = scen[y];
    const dph = s.dph * 1000000000 * podil * procento * k;
    const dpfo = s.dpfo * 1000000000 * (podil * procento + z.podilZavisleCinnosti * z.podilZamestnanci * procentoZam) * k;
    const dppo = s.dppo * 1000000000 * podil * procento * k;
    const dpfoPolozky: Record<string, number> = {};
    for (const c of DPFO_POLOZKY) dpfoPolozky[c] = dpfo * strukturaDpfo[c];
    roky.push({
      rok: y, podilObci: podil, natDph: s.dph, natDpfo: s.dpfo, natDppo: s.dppo, obyv, detiMS: ms, zaciZS: zs,
      zaciPrepocteny, nasobekPP: pp, sumaZaku: soucty(y).zaci, procento, procentoZam, kalibrace: k, domyKumul: domy,
      dph, dpfo, dppo, dpfoPolozky, celkem: dph + dpfo + dppo,
    });
  }
  return {
    vychoziRok: B,
    modelVychozi,
    odchylkaModelu: modelVychozi / (base.p9 / 100) - 1,
    zaciVychoziVypocet: zaciVychozi,
    zaciVychoziVyhlaska: base.zaci,
    roky,
    backtest: bt,
    strukturaDpfo,
  };
}
