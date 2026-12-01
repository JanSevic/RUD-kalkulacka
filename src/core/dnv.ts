// Daň z nemovitých věcí – detailní výpočet po skupinách (zákon č. 338/1992 Sb.).
//
// DNV(t) = [ výnos 1511 výchozího roku × Σ_skupiny podíl × (k(t)/k₀) × (inf(t)/inf₀)
//            + nové domy kumulativně × daň z domu(t) ] × index změny zákona(t)
//
// k = místní koeficient z vyhlášky obce (§ 12), inf = inflační koeficient (§ 11f),
// pro zemědělské pozemky (§ 1a písm. n) – orná, zahrada, sad, TTP …) je inflační koeficient vždy 1,0.
// Daň z nového domu = stavba (plocha × (3,50 + 1,40 × další podlaží) × koef. velikosti × k_obytné × inf)
//                   + zahrada (m² × cena půdy × 1,35 % × k_zem. pozemky).
// Referenční Excel počítá dům zjednodušeně jako 700 Kč × k_obytné a inflační koeficient drží na 1,0.
import type { DnvObec, MfMakro, MonitorObec, Vstupy, Zakon } from './types';
import { carry, range } from './util';

/** Koeficient velikosti obce podle zákona (§ 11 odst. 4, § 6 odst. 3), bez zvýšení vyhláškou obce. */
export function zakonnyKoefVelikosti(zakon: Zakon, kod: string, obyv: number): number {
  const z = zakon.dnv.koefVelikostiZvlastni?.find((x) => x.kod === kod);
  if (z) return z.koef;
  return zakon.dnv.koefVelikosti.find((k) => k.doObyv == null || obyv <= k.doObyv)!.koef;
}

export interface InflacniRok {
  rok: number;
  kvetenPredchozi: number; // index cen za květen roku t−1 (ČSÚ, 2025 = 100)
  odhadIndexu: boolean; // květen t−1 je odhad z predikce CPI
  relativne: number; // vůči květnu 2023
  koef: number;
  nejiste: boolean; // odhad je blízko hranice zaokrouhlení
}

/** Inflační koeficient (§ 11f): květen(t−1)/květen 2023, dolů na 0,1, neklesá, nejvýš +1/5 za rok. */
export function inflacniKoeficienty(makro: MfMakro, zakon: Zakon, od: number, doRoku: number): Record<number, InflacniRok> {
  const kv = makro.cpiKveten;
  const zaklad = kv['2023'];
  if (!zaklad) throw new Error('Chybí index cen za květen 2023 (data/mf-makro.json → npm run data:cpi).');
  const known = Object.keys(kv).map(Number);
  const lastKnown = Math.max(...known);
  const index: Record<number, { v: number; odhad: boolean }> = {};
  for (const y of known) index[y] = { v: kv[y], odhad: false };
  for (let y = lastKnown + 1; y < doRoku; y++) {
    const g = makro.cpi[y] ?? makro.cpiZaHorizontem;
    index[y] = { v: index[y - 1].v * (1 + g), odhad: true };
  }
  const out: Record<number, InflacniRok> = {};
  let prev = carry(zakon.dnv.inflacniKoef.znamy, od - 1, 1.0);
  for (const y of range(od, doRoku)) {
    const ix = index[y - 1];
    const rel = ix.v / zaklad;
    let k = Math.floor(rel * 10 + 1e-9) / 10;
    k = Math.max(prev, k);
    if (k >= prev * 1.2) k = Math.floor(prev * 1.2 * 10 + 1e-9) / 10;
    const vyhlaseny = zakon.dnv.inflacniKoef.znamy[y];
    if (vyhlaseny != null) k = vyhlaseny;
    k = Math.round(k * 10) / 10;
    const dist = Math.abs(rel * 10 - Math.round(rel * 10)) / 10;
    out[y] = { rok: y, kvetenPredchozi: ix.v, odhadIndexu: ix.odhad, relativne: rel, koef: k, nejiste: ix.odhad && dist < 0.01 && vyhlaseny == null };
    prev = k;
  }
  return out;
}

export interface DnvRok {
  rok: number;
  zaklad: number;
  faktorSkupin: number; // Σ podíl × k/k₀ × inf/inf₀
  inflacniKoef: number;
  domyKumul: number;
  danDomu: number;
  danDomuStavba: number;
  danDomuZahrada: number;
  indexZakona: number;
  celkem: number;
  skupiny: { id: string; koef: number; inf: number; castka: number }[];
}

export interface DnvVysledek {
  vychoziRok: number;
  vynosVychozi: number;
  ytd: { letos: number; loni: number; mesic: number; pomer: number } | null;
  dolniOdhadPouzit: boolean;
  roky: DnvRok[];
  inflace: Record<number, InflacniRok>;
}

export function koefSkupiny(dnv: DnvObec, id: string, y: number, v: Pick<Vstupy, 'dnvKoef'>): number {
  const s = dnv.skupiny.find((x) => x.id === id)!;
  if (y <= dnv.vychoziRok) return s.koefVychozi;
  // Přepis uživatele > vyhláška obce > předchozí rok.
  let k = s.koefVychozi;
  for (let t = dnv.vychoziRok + 1; t <= y; t++) {
    const u = v.dnvKoef[id]?.[String(t)];
    if (u != null) k = u;
    else if (s.koef[t] != null) k = s.koef[t];
  }
  return k;
}

/** Poměr koeficientu velikosti obce v roce k výchozímu roku (chybějící rok = předchozí). */
export function velikostPomer(dnv: DnvObec, id: string, y: number): number {
  const v = velikostVRoce(dnv, id, y);
  return v == null ? 1 : v / velikostVRoce(dnv, id, dnv.vychoziRok)!;
}

/** Koeficient velikosti obce skupiny v roce (řada z registru; chybějící rok = předchozí, před první = první). */
export function velikostVRoce(dnv: DnvObec, id: string, y: number): number | undefined {
  const v = dnv.skupiny.find((x) => x.id === id)?.velikost;
  if (!v) return undefined;
  const roky = Object.keys(v).map(Number).sort((a, b) => a - b);
  let x = v[roky[0]];
  for (const t of roky) if (t <= y) x = v[t];
  return x;
}

/**
 * Koeficient velikosti nového domu v roce y proti dum.koefVelikosti (= poslední známá hodnota řady obytných
 * budov); zadá-li ho uživatel, platí jeho hodnota (poměr 1).
 */
export function kvDomuPomer(dnv: DnvObec, v: Pick<Vstupy, 'dnvDum'>, y: number): number {
  const dum = parametryDomu(dnv, v);
  const k = velikostVRoce(dnv, dum.skupinaStavby, y);
  // Zadaná hodnota odlišná od výchozí platí beze změny po letech (stejně jako v Excelu: IF(D=výchozí; …)).
  const zadana = v.dnvDum?.koefVelikosti === null ? 0 : v.dnvDum?.koefVelikosti;
  const vlastni = zadana != null && Number.isFinite(zadana) && Math.abs(zadana - dnv.dum.koefVelikosti) > 1e-12;
  return k == null || vlastni || !dum.koefVelikosti ? 1 : k / dum.koefVelikosti;
}

/**
 * Parametry nového domu: výchozí hodnoty obce, přepsané zadanými. Vymazané pole (null) = 0 – lidé starou
 * hodnotu často jen smažou a nulu nepíšou. Nečíselné hodnoty (undefined, NaN) se ignorují.
 */
export function parametryDomu(dnv: DnvObec, v: Pick<Vstupy, 'dnvDum'>): DnvObec['dum'] {
  const zadane = Object.fromEntries(
    Object.entries(v.dnvDum ?? {})
      .map(([k, x]) => [k, x === null ? 0 : x] as const)
      .filter(([, x]) => x !== undefined && (typeof x !== 'number' || Number.isFinite(x))),
  );
  return { ...dnv.dum, ...zadane };
}

export function vypocetDnv(args: {
  dnv: DnvObec;
  monitor: MonitorObec;
  zakon: Zakon;
  makro: MfMakro;
  vstupy: Vstupy;
  od: number;
  domyKumul: (rok: number) => number;
}): DnvVysledek {
  const { dnv, monitor, zakon, makro, vstupy: v, od, domyKumul } = args;
  const E = v.horizont;
  const vynosVychozi = monitor.obdobi[`${dnv.vychoziRok}-12`]?.p['1511']?.[0] ?? 0;
  // Letošní leden–(poslední měsíc) proti loňskému stejnému období.
  let ytd: DnvVysledek['ytd'] = null;
  const posledniCely = Math.max(...Object.keys(monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4))));
  const cur = Object.keys(monitor.obdobi).filter((k) => !k.endsWith('-12') && Number(k.slice(0, 4)) > posledniCely).sort().pop();
  if (cur) {
    const [y, m] = cur.split('-');
    const loniKey = `${Number(y) - 1}-${m}`;
    const letos = monitor.obdobi[cur].p['1511']?.[0];
    const loni = monitor.obdobi[loniKey]?.p['1511']?.[0];
    if (letos != null && loni) ytd = { letos, loni, mesic: Number(m), pomer: letos / loni };
  }
  const dolniOdhadPouzit = v.dnvDolniOdhad && !!ytd && ytd.pomer < 1;
  const zaklad = dolniOdhadPouzit ? vynosVychozi * ytd!.pomer : vynosVychozi;
  const inflace = inflacniKoeficienty(makro, zakon, dnv.vychoziRok, E);
  const inf0 = inflace[dnv.vychoziRok]?.koef ?? 1;
  const dum = parametryDomu(dnv, v);
  const kvDomu = (y: number) => kvDomuPomer(dnv, v, y);
  const roky: DnvRok[] = [];
  for (const y of range(od, E)) {
    const infY = v.dnvInflacniKoef ? inflace[y].koef : inf0;
    let faktor = 0;
    const skupiny: DnvRok['skupiny'] = [];
    for (const s of dnv.skupiny) {
      const k = koefSkupiny(dnv, s.id, y, v);
      const inf = s.zemedelsky ? 1 : infY / inf0;
      const f = (s.podil / s.koefVychozi) * k * inf * velikostPomer(dnv, s.id, y);
      faktor += f;
      skupiny.push({ id: s.id, koef: k, inf, castka: zaklad * f });
    }
    const kSt = koefSkupiny(dnv, dum.skupinaStavby, y, v);
    const kZa = koefSkupiny(dnv, dum.skupinaZahrady, y, v);
    const zahradaZemedelska = dnv.skupiny.find((x) => x.id === dum.skupinaZahrady)?.zemedelsky ?? true;
    const danDomuStavba =
      dum.zastavenaPlocha * (zakon.dnv.sazbaObytnyDum + zakon.dnv.sazbaDalsiPodlazi * dum.dalsichPodlazi) * dum.koefVelikosti * kvDomu(y) * kSt * (infY / inf0);
    const danDomuZahrada = dum.zahrada * dum.cenaPudy * zakon.dnv.sazbaVybraneZemedelske * kZa * (zahradaZemedelska ? 1 : infY / inf0);
    const danDomu = danDomuStavba + danDomuZahrada;
    const domy = domyKumul(y);
    const indexZakona = carry(zakon.dnv.indexZmenyZakona, y, 1);
    roky.push({
      rok: y, zaklad, faktorSkupin: faktor, inflacniKoef: infY, domyKumul: domy, danDomu, danDomuStavba, danDomuZahrada,
      indexZakona, celkem: (zaklad * faktor + domy * danDomu) * indexZakona, skupiny,
    });
  }
  return { vychoziRok: dnv.vychoziRok, vynosVychozi, ytd, dolniOdhadPouzit, roky, inflace };
}
