// Roky výhledu odvozené z dat, ne z kalendáře: web funguje stejně v listopadu 2026, v únoru 2027
// i v roce 2028, a stejně tak při výpočtu k dřívějšímu datu (paměť).
import { koefSkupiny, velikostPomer } from './dnv';
import type { DnvObec, MonitorObec, ObecData } from './types';

/** Poslední rok, za který má Monitor celoroční data (prosinec). */
export function posledniCelyRok(monitor: MonitorObec): number {
  const roky = Object.keys(monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4)));
  if (!roky.length) throw new Error('Monitor nemá žádný celý rok – výhled nelze spočítat.');
  return Math.max(...roky);
}

/**
 * První rok výhledu = první rok, který ještě není v Monitoru uzavřený. Zářijová vyhláška MF určuje
 * procento obce pro svůj rok; od února do srpna (Monitor už má celý loňský rok, nová vyhláška ještě
 * nevyšla) je první rok výhledu o rok dál než vyhláška a procento obce se pro něj odhaduje modelem.
 */
export function prvniRokVyhledu(obec: Pick<ObecData, 'monitor' | 'vychoziVyhlaska'>): number {
  return Math.max(obec.vychoziVyhlaska.rok, posledniCelyRok(obec.monitor) + 1);
}

/** Volitelný konec výhledu (zákon č. 250/2000 Sb., § 3: zpravidla 2 až 5 let po rozpočtovém roce). */
export function rozsahHorizontu(prvniRok: number): { min: number; max: number; vychozi: number } {
  return { min: prvniRok + 2, max: prvniRok + 6, vychozi: prvniRok + 4 };
}

/**
 * Daň z nemovitých věcí s výchozím rokem posunutým na `rok` (poslední celý rok v Monitoru).
 * Podíly skupin se přepočtou změnou místních koeficientů mezi původním a novým výchozím rokem.
 */
export function posunDnv(dnv: DnvObec, rok: number): DnvObec {
  if (rok === dnv.vychoziRok) return dnv;
  const koefV = (s: DnvObec['skupiny'][number]) => {
    if (rok > dnv.vychoziRok) return koefSkupiny(dnv, s.id, rok, { dnvKoef: {} });
    const drive = Object.keys(s.koef).map(Number).filter((y) => y <= rok && s.koef[y] != null).sort((a, b) => a - b);
    return drive.length ? s.koef[drive[drive.length - 1]] : s.koefVychozi;
  };
  // Mapa koeficientů obsahuje i výchozí rok (build-data), takže po posunu zpět koefSkupiny najde
  // koeficienty pozdějších let; v paměti z ní jsou vyřazené ty, které ještě nebyly vyhlášené.
  // Váha skupiny = podíl × změna místního koeficientu × změna koeficientu velikosti obce (registr).
  const nove = dnv.skupiny.map((s) => ({ s, k: koefV(s), w: (s.podil / s.koefVychozi) * koefV(s) * velikostPomer(dnv, s.id, rok) }));
  const soucet = nove.reduce((a, x) => a + x.w, 0) || 1;
  const podilCelkem = dnv.skupiny.reduce((a, s) => a + s.podil, 0);
  return {
    ...dnv,
    vychoziRok: rok,
    skupiny: nove.map(({ s, k, w }) => ({ ...s, koefVychozi: k, podil: (w / soucet) * podilCelkem })),
  };
}
