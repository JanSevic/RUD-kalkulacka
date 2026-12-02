// Paměť: výhled tak, jak by ho web ukázal ve zvoleném měsíci – Monitor za předchozí měsíc (data za měsíc
// vycházejí v průběhu dalšího; prosinec až v únoru), vyhlášky MF účinné, predikce MF zveřejněné a změny
// zákona vyhlášené do konce zvoleného měsíce. Výpočet pak proběhne stejně jako dnes, takže výsledek lze
// porovnat s tím, co se skutečně stalo.
import { posledniCelyRok } from './roky';
import type { MfMakro, MfPredikce, ObecData, SpolecnaData, Zakon } from './types';

/** Měsíc, ve kterém se výhled počítá. */
export interface StavDat { rok: number; mesic: number }

/** Nejdřívější měsíc, ke kterému paměť počítá: výchozí rok daně z nemovitostí musí být až po změně
 * zákona od 2024 (konsolidační balíček, v modelu není) a nejstarší dostupná predikce MF je ze srpna 2024. */
export const NEJDRIVE: StavDat = { rok: 2025, mesic: 2 };

const pad = (m: number) => String(m).padStart(2, '0');
export const klicStavu = (s: StavDat) => `${s.rok}-${pad(s.mesic)}`;
export const stavZKlice = (k: string): StavDat | null => {
  const m = /^(\d{4})-(\d{2})$/.exec(k);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? { rok: Number(m[1]), mesic: Number(m[2]) } : null;
};
export const posledniDen = (s: StavDat) => new Date(Date.UTC(s.rok, s.mesic, 0)).toISOString().slice(0, 10);
const porovnej = (a: StavDat, b: StavDat) => a.rok - b.rok || a.mesic - b.mesic;
const dalsi = (s: StavDat): StavDat => (s.mesic === 12 ? { rok: s.rok + 1, mesic: 1 } : { rok: s.rok, mesic: s.mesic + 1 });
const predchozi = (s: StavDat): StavDat => (s.mesic === 1 ? { rok: s.rok - 1, mesic: 12 } : { rok: s.rok, mesic: s.mesic - 1 });
/** Nejnovější měsíc dat Monitoru, který mohl být ve stavu `s` zveřejněný (prosinec až v únoru). */
export const mesicMonitoru = (s: StavDat): StavDat => (s.mesic === 1 ? { rok: s.rok - 1, mesic: 11 } : predchozi(s));

/** Stav nejnovějších dat: měsíc, ve kterém je poslední měsíc Monitoru k dispozici (prosinec v únoru). */
/**
 * Monitor, podle kterého se určuje stav dat: u městské části Monitor města (sdílené daně, převody) –
 * vlastní výkazy pražských částí jsou jen roční a části mimo Prahu mají rozpočet zadaný za celý rok.
 */
const monitorStavu = (obec: Pick<ObecData, 'monitor' | 'mc'>) => obec.mc?.mestoMonitor ?? obec.monitor;

export function nejnovejsiStav(obec: Pick<ObecData, 'monitor' | 'mc'>): StavDat {
  const m = stavZKlice(Object.keys(monitorStavu(obec).obdobi).sort().pop()!)!;
  return m.mesic === 12 ? { rok: m.rok + 1, mesic: 2 } : dalsi(m);
}

/** Měsíce, ke kterým lze výhled spočítat (od nejnovějšího), podle dat obce. */
export function dostupneStavy(sp: SpolecnaData, obec: ObecData): StavDat[] {
  if (!sp.vyhlasky?.length) return [nejnovejsiStav(obec)];
  const out: StavDat[] = [];
  for (let s = nejnovejsiStav(obec); porovnej(s, NEJDRIVE) >= 0; s = predchozi(s)) {
    // Jen měsíce, kdy má obec data Monitoru za předchozí měsíc (leden a červenec se nezveřejňují –
    // pak platí měsíc před nimi). Obce z hromadného zpracování mají jen prosince a aktuální měsíc.
    const M = mesicMonitoru(s);
    const ma = (x: StavDat) => !!monitorStavu(obec).obdobi[klicStavu(x)];
    if (!ma(M) && !((M.mesic === 1 || M.mesic === 7) && ma(predchozi(M)))) continue;
    try {
      keStavu(sp, obec, s);
      out.push(s);
    } catch {
      // k tomuto měsíci chybí některá data (vyhláška, celý rok v Monitoru, predikce)
    }
  }
  return out;
}

const nazevMesice = (d: string) => new Date(d).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });

function predikceKDatu(sp: SpolecnaData, D: string): MfPredikce {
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
  // Doplatky daně z neočekávaných zisků po jejím skončení (windfallDanDo) se před jejich rokem neznají.
  const rokD = Number(D.slice(0, 4));
  const doRoku = sp.predikce.windfallDanDo ?? Infinity;
  const windfall = Object.fromEntries(Object.entries(sp.predikce.windfall).map(([y, x]) => [y, Number(y) > doRoku && Number(y) > rokD ? 0 : x]));
  return { ...sp.predikce, roky, windfall, zdroj: [{ nazev: `MF ČR – podklady pro Výbor pro rozpočtové prognózy, Tabulka II Příjmy (${nazevMesice(v.datum)}), hotovostní metodika`, url: v.url, datum: v.datum }] };
}

/**
 * Nejnovější makroekonomická predikce MF zveřejněná do data D: plná predikce
 * (mf-makro.json) nebo novější verze z podkladů pro Výbor pro rozpočtové prognózy.
 * Index cen za květen jen za roky, kdy už byl zveřejněný (v červnu).
 */
export function makroKDatu(makro: MfMakro, verze: SpolecnaData['makroVerze'], D: string): MfMakro {
  const kveten = Object.fromEntries(Object.entries(makro.cpiKveten).filter(([y]) => `${y}-06-15` <= D));
  const datumAkt = makro.zdroj[0]?.datum ?? '';
  const v = (verze ?? []).filter((x) => x.datum <= D && x.datum > (datumAkt <= D ? datumAkt : '')).pop();
  if (!v) {
    if (datumAkt > D) throw new Error(`K ${D} není v datech žádná makroekonomická predikce MF`);
    return { ...makro, cpiKveten: kveten };
  }
  const prvni = Math.min(...Object.keys(v.cpi).map(Number));
  const starsi = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).filter(([y]) => Number(y) < prvni));
  return {
    ...makro,
    cpi: { ...starsi(makro.cpi), ...v.cpi },
    mzdy: { ...starsi(makro.mzdy), ...v.mzdy },
    cpiKveten: kveten,
    zdroj: [{ nazev: v.nazev ?? `MF ČR – makroekonomická predikce pro Výbor pro rozpočtové prognózy (${nazevMesice(v.datum)}); mzdy = objem mezd / zaměstnanost`, url: v.url, datum: v.datum }],
  };
}

/** Zákon tak, jak byl znám k datu D: nevyhlášená změna (nové váhy, přepočet žáků, podíl obcí) se neuplatní. */
export function zakonKDatu(z: Zakon, D: string): Zakon {
  // Inflační koeficient roku Y je známý od zveřejnění indexu cen za květen Y − 1 (sdělení MF do 30. 6.).
  const znamy = Object.fromEntries(Object.entries(z.dnv.inflacniKoef.znamy).filter(([y]) => `${Number(y) - 1}-06-15` <= D));
  let out: Zakon = { ...z, dnv: { ...z.dnv, inflacniKoef: { ...z.dnv.inflacniKoef, znamy } } };
  for (const zm of z.zmenyZakona ?? []) {
    if (zm.znamaOd <= D) continue;
    const drive = (z.vahyDrive ?? []).find((x) => x.doVyhlasky === zm.odRoku - 1);
    const podilObci = Object.fromEntries(Object.entries(out.podilObci).filter(([y]) => Number(y) < zm.odRoku));
    out = {
      ...out,
      podilObci,
      vahy: drive && out.vahy.od === zm.odRoku ? { od: out.vahy.od, vymera: drive.vymera, obyvatele: drive.obyvatele, zaci: drive.zaci, prechody: drive.prechody } : out.vahy,
      vahyDrive: drive && out.vahy.od === zm.odRoku ? [] : out.vahyDrive,
      zaci: (out.zaci.odVyhlasky ?? 0) >= zm.odRoku ? { ...out.zaci, odVyhlasky: 9999, posledniVyhlaskaSeZvysenim: 9999 } : out.zaci,
    };
  }
  return out;
}

/**
 * Data obce a společná data tak, jak byla známá ve měsíci `s`. Vyhodí chybu, když k tomu datu
 * chybí potřebná data.
 */
export function keStavu(sp: SpolecnaData, obec: ObecData, s: StavDat): { sp: SpolecnaData; obec: ObecData } {
  const D = posledniDen(s);
  // Leden a červenec Monitor nezveřejňuje → poslední dostupný měsíc.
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
  const monitor = { ...obec.monitor, obdobi, zdroj: { ...obec.monitor.zdroj, nazev: `${obec.monitor.zdroj.nazev} – data za ${M.mesic}/${M.rok}` } };
  const posledni = posledniCelyRok(monitor);

  // Zářijové vyhlášky MF účinné do konce měsíce, nejvýš pro rok navazující na Monitor. Lednová přechodná
  // (511/2025) má údaje předchozí zářijové a zálohy podle ní se v září přepočtou – výchozí není; procento
  // pro rok se do září odhaduje modelem jako v ostatních letech (z ní je jen celostátní poměr přepočtu žáků).
  const vyhlasky: ObecData['vyhlasky'] = {};
  for (const [y, x] of Object.entries(obec.vyhlasky)) if (x.ucinnostOd <= D && Number(y) <= posledni + 1) vyhlasky[y] = x;
  const roky = Object.keys(vyhlasky).map(Number);
  if (!roky.length) throw new Error(`K ${D} není účinná žádná vyhláška MF v datech`);
  const B = Math.max(...roky);
  const k = sp.vyhlasky?.find((x) => x.cislo === vyhlasky[B].cislo);
  if (!k) throw new Error(`Chybí celostátní údaje vyhlášky ${vyhlasky[B].cislo}`);
  const { ucinnostOd: _u, prechodna: _p, ...vychoziVyhlaska } = k;

  // Vyhlášky obce o koeficientech DNV: účinnost od 1. 1. roku Y, vyhlášené nejpozději 1. 10. roku Y−1
  // (§ 12 zákona č. 338/1992 Sb.) – koeficient roku Y je znám od 1. 10. Y−1.
  const skupinyK = obec.dnv?.skupiny.map((x) => ({
      ...x,
      koef: Object.fromEntries(Object.entries(x.koef).filter(([y]) => `${Number(y) - 1}-10-01` <= D)),
      ...(x.velikost ? { velikost: Object.fromEntries(Object.entries(x.velikost).filter(([y]) => `${Number(y) - 1}-10-01` <= D)) } : {}),
  }));
  // Koeficient velikosti nového domu = poslední hodnota řady obytných budov známá k datu.
  const velDomu = obec.dnv && skupinyK!.find((x) => x.id === obec.dnv!.dum.skupinaStavby)?.velikost;
  const rokyVel = Object.keys(velDomu ?? {}).map(Number).sort((a, b) => a - b);
  const dnv = obec.dnv && {
    ...obec.dnv,
    skupiny: skupinyK!,
    ...(rokyVel.length ? { dum: { ...obec.dnv.dum, koefVelikosti: velDomu![rokyVel[rokyVel.length - 1]] } } : {}),
  };

  // Městská část: sdílené daně města (model převodů) se stejným výběrem období.
  const mc = obec.mc && {
    ...obec.mc,
    mestoMonitor: { ...obec.mc.mestoMonitor, obdobi: Object.fromEntries(Object.entries(obec.mc.mestoMonitor.obdobi).filter(([k]) => k <= kM)) },
  };
  return {
    sp: { ...sp, zakon: zakonKDatu(sp.zakon, D), predikce: predikceKDatu(sp, D), makro: makroKDatu(sp.makro, sp.makroVerze, D) },
    obec: { ...obec, monitor, vyhlasky, vychoziVyhlaska, dnv, ...(mc ? { mc } : {}) },
  };
}
