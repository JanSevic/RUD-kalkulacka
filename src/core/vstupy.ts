import { prvniRokVyhledu, rozsahHorizontu } from './roky';
import type { ObecData, Vstupy } from './types';

/**
 * Výchozí korekce růstu běžných výdajů (ročně). Zpětný test 2023–2025 (všechny obce, horizont 1 a 2 roky):
 * medián potřebné korekce 3 %; podhodnocení výdajů je dvakrát horší než přecenění (schodek proti přebytku)
 * a s touto vahou vychází nejlépe 5 %.
 */
export const KOREKCE_VYDAJU = 0.05;

/**
 * Výchozí počet dětí v MŠ odvozený z přepočteného počtu ve vyhlášce (obec s MŠ a bez ZŠ):
 * (Ž − 10) / 1,2 při zvýšení +10, jinak Ž / 1,2. Obec ho může přepsat.
 */
/**
 * Děti v MŠ a žáci ZŠ odhadem z přepočteného počtu ve vyhlášce MF (MŠ × 1,2 + ZŠ, do vyhlášky 2026 +10
 * u obcí do 500 dětí a žáků) rozdělením v poměru kapacit MŠ a ZŠ zřizovaných obcí (rejstřík škol MŠMT).
 * Bez kapacit (obec školu nezřizuje, nebo data nejsou) všichni jako děti v MŠ.
 */
export function odhadDetiAZaku(zaci: number, rokVyhlasky: number, kapacity?: { ms: number; zs: number; stavK?: string; zdroj?: string }): { ms: number; zs: number } {
  if (zaci <= 0) return { ms: 0, zs: 0 };
  // Skutečné počty MF ke stejnému 30. 9., ze kterého počítá vyhláška – přímo.
  if (kapacity?.zdroj === 'mf' && kapacity.stavK && Number(kapacity.stavK.slice(0, 4)) === rokVyhlasky - 1) return { ms: kapacity.ms, zs: kapacity.zs };
  if (!kapacity || kapacity.ms + kapacity.zs <= 0) return { ms: odhadDetiMS(zaci, rokVyhlasky), zs: 0 };
  if (rokVyhlasky < 2026) {
    const c = zaci / (kapacity.ms + kapacity.zs);
    const ms = Math.round(c * kapacity.ms);
    return { ms, zs: Math.round(zaci) - ms };
  }
  const rozdel = (bez: number) => {
    const c = bez / (1.2 * kapacity.ms + kapacity.zs);
    return { ms: Math.round(c * kapacity.ms), zs: Math.round(c * kapacity.zs) };
  };
  // Zvýšení +10 (NV 427/2025 Sb.) jen do vyhlášky 2026 a jen u obcí s nejvýš 500 dětmi a žáky.
  if (rokVyhlasky <= ZVYSENI_DO && zaci > ZVYSENI) {
    const s10 = rozdel(zaci - ZVYSENI);
    if (s10.ms + s10.zs <= HRANICE_ZVYSENI) return s10;
  }
  return rozdel(zaci);
}

const ZVYSENI = 10;
const HRANICE_ZVYSENI = 500;
const ZVYSENI_DO = 2026;

export function odhadDetiMS(zaci: number, rokVyhlasky = 2026): number {
  if (zaci <= 0) return 0;
  if (rokVyhlasky < 2026) return Math.round(zaci); // dřívější znění: prostý počet dětí a žáků
  if (rokVyhlasky <= ZVYSENI_DO && zaci > ZVYSENI && (zaci - ZVYSENI) / 1.2 <= HRANICE_ZVYSENI) return Math.round((zaci - ZVYSENI) / 1.2);
  return Math.round(zaci / 1.2);
}

/** Konec výhledu v povoleném rozsahu (starší sdílený odkaz po roce může mít rok mimo rozsah). */
export function vRozsahu(obec: ObecData, v: Vstupy): Vstupy {
  const H = rozsahHorizontu(prvniRokVyhledu(obec));
  const h = Math.min(H.max, Math.max(H.min, v.horizont));
  return h === v.horizont ? v : { ...v, horizont: h };
}

export function vychoziVstupy(obec: ObecData): Vstupy {
  const base = obec.vyhlasky[obec.vychoziVyhlaska.rok].obec;
  const v: Vstupy = {
    horizont: rozsahHorizontu(prvniRokVyhledu(obec)).vychozi,
    scenar: 'MF',
    kalibrace: true,
    kalibraceRoky: null,
    prepocetSumyZaku: true,
    ...(() => { const o = odhadDetiAZaku(base.zaci, obec.vychoziVyhlaska.rok, obec.skoly); return { detiMS: o.ms, zaciZS: o.zs }; })(),
    detiMSRoky: {},
    zaciZSRoky: {},
    domyDokoncene: {},
    obyvatelNaDum: 3,
    dnvInflacniKoef: true,
    dnvDolniOdhad: false,
    dnvKoef: {},
    dnvDum: {},
    bezJednorazovych: true,
    korekceVydaju: KOREKCE_VYDAJU,
    jednorazoveVypnute: [],
    jednorazovePridane: [],
    prijmyPrepis: {},
    bezneZmeny: {},
    beznePrepis: {},
    kapitalove: {},
    akce: [],
    dotace: [],
    splatkyPrepis: {},
    noveUvery: {},
    prevodyPrepis: {},
    zmenaStavuUctu: {},
    komentar: '',
    schvalenyRozpocet: {},
  };
  const zadane = { ...(obec.vychoziVstupy ?? {}) };
  // Děti a žáci zadaní k jiné vyhlášce (starší nebo novější) neplatí – odhadnou se z výchozí vyhlášky.
  if (obec.vychoziVstupyVyhlaska && obec.vychoziVstupyVyhlaska !== obec.vychoziVyhlaska.cislo) {
    delete zadane.detiMS;
    delete zadane.zaciZS;
  }
  return { ...v, ...zadane };
}
