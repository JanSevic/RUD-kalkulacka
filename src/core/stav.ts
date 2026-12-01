// Paměť: výhled tak, jak by ho web ukázal ve zvoleném měsíci – Monitor za předchozí měsíc (data za měsíc
// vycházejí v průběhu dalšího), vyhlášky MF účinné a predikce MF zveřejněné do konce zvoleného měsíce.
// Výpočet pak proběhne stejně jako dnes, takže výsledek lze porovnat s tím, co se skutečně stalo.
import { posledniCelyRok } from './roky';
import type { MfMakro, MfPredikce, ObecData, SpolecnaData } from './types';

/** Měsíc, ve kterém se výhled počítá (data Monitoru za měsíc předchozí). */
export interface StavDat { rok: number; mesic: number }

/** Nejdřívější měsíc, ke kterému paměť počítá: od 2025 je výchozí rok daně z nemovitostí po změně
 * zákona od 2024 (konsolidační balíček) a nejstarší dostupná predikce MF je ze srpna 2024. */
export const NEJDRIVE: StavDat = { rok: 2025, mesic: 1 };

const pad = (m: number) => String(m).padStart(2, '0');
export const klicStavu = (s: StavDat) => `${s.rok}-${pad(s.mesic)}`;
export const stavZKlice = (k: string): StavDat | null => {
  const m = /^(\d{4})-(\d{2})$/.exec(k);
  return m ? { rok: Number(m[1]), mesic: Number(m[2]) } : null;
};
const posledniDen = (s: StavDat) => new Date(Date.UTC(s.rok, s.mesic, 0)).toISOString().slice(0, 10);
const porovnej = (a: StavDat, b: StavDat) => a.rok - b.rok || a.mesic - b.mesic;
const dalsi = (s: StavDat): StavDat => (s.mesic === 12 ? { rok: s.rok + 1, mesic: 1 } : { rok: s.rok, mesic: s.mesic + 1 });
/** Měsíc dat Monitoru, která jsou ve stavu `s` k dispozici. */
export const mesicMonitoru = (s: StavDat): StavDat => (s.mesic === 1 ? { rok: s.rok - 1, mesic: 12 } : { rok: s.rok, mesic: s.mesic - 1 });

/** Stav nejnovějších dat: měsíc po posledním měsíci, za který má Monitor data obce. */
export function nejnovejsiStav(obec: Pick<ObecData, 'monitor'>): StavDat {
  return dalsi(stavZKlice(Object.keys(obec.monitor.obdobi).sort().pop()!)!);
}

/** Měsíce, ke kterým lze výhled spočítat (od nejnovějšího), podle dat obce. */
export function dostupneStavy(sp: SpolecnaData, obec: ObecData): StavDat[] {
  if (!sp.vyhlasky?.length) return [nejnovejsiStav(obec)];
  const out: StavDat[] = [];
  for (let s = nejnovejsiStav(obec); porovnej(s, NEJDRIVE) >= 0; s = mesicMonitoru(s)) {
    try {
      keStavu(sp, obec, s);
      out.push(s);
    } catch {
      // k tomuto měsíci chybí některá data (vyhláška, celý rok v Monitoru, predikce)
    }
  }
  return out;
}

function predikceKDatu(sp: SpolecnaData, D: string): { predikce: MfPredikce; varovani: string[] } {
  const v = (sp.predikceVerze ?? []).filter((x) => x.datum <= D).pop();
  if (!v) throw new Error(`K ${D} není v datech žádná predikce MF`);
  const rokV = Number(v.datum.slice(0, 4));
  const roky: MfPredikce['roky'] = {};
  // Starší roky (skutečnost) z aktuálního souboru, roky verze z verze.
  const prvni = Math.min(...Object.keys(v.roky).map(Number));
  for (const [y, x] of Object.entries(sp.predikce.roky)) if (Number(y) < prvni) roky[y] = x;
  for (const [y, x] of Object.entries(v.roky)) {
    roky[y] = { ...x, stav: Number(y) < rokV ? 'skut' : Number(y) <= rokV + 1 ? 'predikce' : 'vyhled' };
  }
  const mesic = new Date(v.datum).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
  return {
    predikce: { ...sp.predikce, roky, zdroj: [{ nazev: `MF ČR – podklady pro Výbor pro rozpočtové prognózy, Tabulka II Příjmy (${mesic}), hotovostní metodika`, url: v.url, datum: v.datum }] },
    varovani: [],
  };
}

function makroKDatu(sp: SpolecnaData, s: StavDat, D: string): MfMakro {
  const akt = sp.makro;
  const kveten = Object.fromEntries(Object.entries(akt.cpiKveten).filter(([y]) => Number(y) < s.rok || (Number(y) === s.rok && s.mesic >= 6)));
  if ((akt.zdroj[0]?.datum ?? '') <= D) return { ...akt, cpiKveten: kveten };
  const v = (sp.makroVerze ?? []).filter((x) => x.datum <= D).pop();
  if (!v) throw new Error(`K ${D} není v datech žádná makroekonomická predikce MF`);
  const prvni = Math.min(...Object.keys(v.cpi).map(Number));
  const starsi = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).filter(([y]) => Number(y) < prvni));
  const mesic = new Date(v.datum).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
  return {
    ...akt,
    cpi: { ...starsi(akt.cpi), ...v.cpi },
    mzdy: { ...starsi(akt.mzdy), ...v.mzdy },
    cpiKveten: kveten,
    zdroj: [{ nazev: v.nazev ?? `MF ČR – makroekonomická predikce pro Výbor pro rozpočtové prognózy (${mesic}); mzdy = objem mezd / zaměstnanost`, url: v.url, datum: v.datum }],
  };
}

/**
 * Data obce a společná data tak, jak byla známá ve měsíci `s` (Monitor za předchozí měsíc,
 * vyhlášky a predikce MF do konce měsíce `s`). Vyhodí chybu, když k tomu datu chybí potřebná data.
 */
export function keStavu(sp: SpolecnaData, obec: ObecData, s: StavDat): { sp: SpolecnaData; obec: ObecData } {
  const D = posledniDen(s);
  // Monitor za předchozí měsíc; leden a červenec Monitor nezveřejňuje → poslední dostupný měsíc.
  const kM = Object.keys(obec.monitor.obdobi).filter((k) => k <= klicStavu(mesicMonitoru(s))).sort().pop();
  if (!kM) throw new Error(`Monitor nemá data do ${klicStavu(mesicMonitoru(s))}`);
  const M = stavZKlice(kM)!;
  const mm = pad(M.mesic);
  // Monitor: celé roky do roku dat, stejný měsíc předchozích let a měsíc dat.
  const obdobi: ObecData['monitor']['obdobi'] = {};
  for (const [k, o] of Object.entries(obec.monitor.obdobi)) {
    const y = Number(k.slice(0, 4));
    const m = k.slice(5);
    if ((y < M.rok && (m === '12' || m === mm)) || (y === M.rok && m === mm)) obdobi[k] = o;
  }
  if (!obdobi[klicStavu(M)]) throw new Error(`Monitor nemá data za ${klicStavu(M)}`);
  const monitor = { ...obec.monitor, obdobi, zdroj: { ...obec.monitor.zdroj, nazev: `${obec.monitor.zdroj.nazev} – data za ${M.mesic}/${M.rok}`, datum: D } };
  posledniCelyRok(monitor);

  // Vyhlášky MF účinné do konce měsíce; lednová platí, dokud nevyjde zářijová téhož roku.
  const vyhlasky: ObecData['vyhlasky'] = {};
  for (const [y, x] of Object.entries(obec.vyhlasky)) if (x.ucinnostOd <= D) vyhlasky[y] = x;
  for (const [y, x] of Object.entries(obec.vyhlaskyPrechodne ?? {})) if (x.ucinnostOd <= D && !vyhlasky[y]) vyhlasky[y] = x;
  const roky = Object.keys(vyhlasky).map(Number);
  if (!roky.length) throw new Error(`K ${D} není účinná žádná vyhláška MF v datech`);
  const B = Math.max(...roky);
  const k = sp.vyhlasky?.find((x) => x.cislo === vyhlasky[B].cislo);
  if (!k) throw new Error(`Chybí celostátní údaje vyhlášky ${vyhlasky[B].cislo}`);
  const { ucinnostOd: _u, prechodna: _p, ...vychoziVyhlaska } = k;

  // Výchozí vstupy obce (děti, žáci) patří k nejnovější vyhlášce; ke starší se odhadnou z ní.
  const vychoziVstupy = { ...(obec.vychoziVstupy ?? {}) };
  if (vyhlasky[B].cislo !== obec.vychoziVyhlaska.cislo) {
    delete vychoziVstupy.detiMS;
    delete vychoziVstupy.zaciZS;
  }

  const { predikce } = predikceKDatu(sp, D);
  const makro = makroKDatu(sp, s, D);
  return {
    sp: { ...sp, predikce, makro },
    obec: { ...obec, monitor, vyhlasky, vychoziVyhlaska, vychoziVstupy },
  };
}
