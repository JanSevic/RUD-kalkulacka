import { prvniRokVyhledu, rozsahHorizontu } from './roky';
import type { ObecData, Vstupy } from './types';

/**
 * Výchozí počet dětí v MŠ odvozený z přepočteného počtu ve vyhlášce (obec s MŠ a bez ZŠ):
 * (Ž − 10) / 1,2 při zvýšení +10, jinak Ž / 1,2. Obec ho může přepsat.
 */
export function odhadDetiMS(zaci: number, rokVyhlasky = 2026): number {
  if (zaci <= 0) return 0;
  if (rokVyhlasky < 2026) return Math.round(zaci); // dřívější znění: prostý počet dětí a žáků
  const bez = zaci > 10 && zaci <= 610 ? zaci - 10 : zaci;
  return Math.round(bez / 1.2);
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
    detiMS: odhadDetiMS(base.zaci, obec.vychoziVyhlaska.rok),
    zaciZS: 0,
    detiMSRoky: {},
    zaciZSRoky: {},
    domyDokoncene: {},
    obyvatelNaDum: 3,
    dnvInflacniKoef: true,
    dnvDolniOdhad: false,
    dnvKoef: {},
    dnvDum: {},
    bezJednorazovych: true,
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
