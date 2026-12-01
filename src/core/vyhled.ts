// Celý výhled obce: sdílené daně + DNV + rozpočet + bilance + kontroly. Jediný vstupní bod jádra
// pro UI i export do Excelu.
import { vypocetDnv, type DnvVysledek } from './dnv';
import { CERPANI, SPLATKY_VSE, vypocetRozpoctu, type RozpocetVysledek } from './rozpocet';
import { sdileneSkutecnost, vypocetRud, type RudVysledek } from './rud';
import { chybejiciRadky, indexPrevodu, pravidloMesta, type PravidloMesta } from './mc';
import { posunDnv, prvniRokVyhledu, rozsahHorizontu } from './roky';
import { vychoziVstupy } from './vstupy';
import type { DnvObec, ObecData, RokMapa, SpolecnaData, Vstupy } from './types';
import { input, range } from './util';

const MESICE_PO = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const MESICE_LEDNA = (m: number) => (m === 1 ? 'leden' : `leden–${MESICE_PO[m - 1]}`);

export interface BilanceRok {
  rok: number;
  sdilene: number;
  dnv: number;
  ostatniDanove: number;
  trida1: number;
  trida2: number;
  trida3: number;
  trida4: number;
  prijmy: number;
  bezne: number;
  kapitalove: number;
  vydaje: number;
  saldo: number;
  noveUvery: number; // 8123
  splatky: number; // 8124 (kladné číslo = splaceno)
  /** 8115 změna stavu prostředků na účtech: + zapojení zůstatku, − uložení přebytku. */
  zmenaStavuUctu: number;
  zmenaStavuUctuPrepsana: boolean;
  financovani: number; // 8123 − 8124 + 8115
  /** Příjmy − výdaje + financování. Má být 0; záporné = chybí zdroje (zůstatek na účtech nestačí). */
  rozdil: number;
  stavUctu: number | null; // prostředky na účtech k 31. 12.
  dluh: number; // úvěry k 31. 12.
}

export interface Upozorneni { uroven: 'info' | 'varovani'; text: string; /** Tlačítko u upozornění. */ akce?: 'upravitRucni' }

export interface Vysledek {
  rud: RudVysledek;
  dnv: DnvVysledek | null;
  rozpocet: RozpocetVysledek;
  bilance: BilanceRok[];
  /** Skutečnost celých let z Monitoru ve stejném členění (pro srovnání a historii v exportu). */
  skutecnost: BilanceRok[];
  prubezna: { rok: number; mesic: number; skutecnost: number; ocekavano: number; pomer: number } | null;
  srovnaniSchvaleny: { trida: string; schvaleno: number; vyhled: number; rozdil: number; velky: boolean }[];
  upozorneni: Upozorneni[];
  /** První rok výhledu (první rok, který ještě není v Monitoru uzavřený; nejdřív rok výchozí vyhlášky). */
  prvniRok: number;
  /** Rok, pro který se připravuje rozpočet (= první rok výhledu + 1). */
  rokRozpoctu: number;
  /** Vstup daně z nemovitostí s výchozím rokem = poslední celý rok v Monitoru (pro export). */
  dnvVstup: DnvObec | null;
  /** Datum použité predikce celostátních daní MF (zdroj). */
  predikceDatum: string | null;
  /** Městská část: převody od města (4137) po letech výhledu a index sdílených daní města. */
  prevodyMesta: { rok: number; castka: number; index: number; prepsano: boolean }[] | null;
  /** Městská část: pravidlo dělení příjmů podle statutu města. */
  pravidloMesta: PravidloMesta | null;
}

/** Poslední celý rok v Monitoru (výchozí rok daně z nemovitých věcí). */
function rozpocetPosledniRok(obec: ObecData): number {
  return Math.max(...Object.keys(obec.monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4))));
}

export function vypocet(sp: SpolecnaData, obec: ObecData, v0: Vstupy): Vysledek {
  // Roky z dat: první rok výhledu a povolený konec výhledu (starší sdílený odkaz se posune do rozsahu).
  const P = prvniRokVyhledu(obec);
  const H = rozsahHorizontu(P);
  const v: Vstupy = { ...v0, horizont: Math.min(H.max, Math.max(H.min, v0.horizont)) };
  // Městská část: sdílené daně se počítají za město (z jeho Monitoru) – části nepatří, slouží jako index
  // převodů od města (4137 podle statutu: podíl na sdílených daních města).
  const mc = obec.mc;
  const rud = vypocetRud({ zakon: sp.zakon, predikce: sp.predikce, obec: mc ? { ...obec, monitor: mc.mestoMonitor } : obec, vstupy: v });
  const B = rud.vychoziRok;
  const domy = (y: number) => rud.roky.find((r) => r.rok === y)?.domyKumul ?? 0;
  // Daň z nového domu: výchozí rok DNV (poslední celý rok Monitoru) už obsahuje domy dokončené dřív – od února
  // do srpna je o rok novější než vyhláška MF, dům dokončený v roce vyhlášky − 1 by se jinak započítal dvakrát.
  const zakladDnv = rozpocetPosledniRok(obec);
  const domyVZakladu = range(B - 1, zakladDnv - 1).reduce((a, t) => a + (input(v.domyDokoncene, t) ?? 0), 0);
  const domyDnv = (y: number) => Math.max(0, domy(y) - domyVZakladu);
  const sdileneMesta = (y: number) => rud.roky.find((r) => r.rok === y)?.celkem ?? (mc && mc.mestoMonitor.obdobi[`${y}-12`] ? sdileneSkutecnost(mc.mestoMonitor.obdobi[`${y}-12`]) : 0);
  const pravidlo = mc ? pravidloMesta(mc.mesto) ?? null : null;
  const rokZakladuMc = (() => {
    const roky = Object.keys(obec.monitor.obdobi).sort();
    const posl = roky.filter((k) => k.endsWith('-12')).pop();
    const letos = posl ? roky.filter((k) => !k.endsWith('-12') && k > posl).pop() : undefined;
    return Number((letos ?? posl ?? '0').slice(0, 4));
  })();
  const ixPrevodu = mc ? indexPrevodu(pravidlo ?? undefined, sdileneMesta, rokZakladuMc) : null;
  const indexPolozek = ixPrevodu ? { '4137': ixPrevodu } : undefined;
  // Převody od města po letech: zadaná částka, jinak předchozí rok × změna indexu (zadaná částka se tak
  // přenese do dalších let a u Brna převod neklesne pod zadanou úroveň). Bez zadání = základ × index.
  const prevodyRok = (y: number, p?: { zaklad: number; ocekavano: number | null }): number | null => {
    const pr = input(v.prevodyPrepis, y);
    if (pr != null) return pr;
    if (!ixPrevodu || y <= rokZakladuMc) return null; // rok výchozího bodu: očekávaná skutečnost
    let ref = p?.zaklad ?? 0; // bez převodů v historii jen zadané částky (a jejich přenos)
    let t0 = rokZakladuMc;
    for (let t = y - 1; t >= rokZakladuMc; t--) {
      const q = input(v.prevodyPrepis, t);
      if (q != null) { ref = q; t0 = t; break; }
    }
    const i0 = ixPrevodu(t0);
    return i0 > 0 ? (ref * ixPrevodu(y)) / i0 : ref;
  };
  const prepisPolozek = mc ? { '4137': prevodyRok } : undefined;
  const rozpocet = vypocetRozpoctu({ monitor: obec.monitor, makro: sp.makro, vstupy: v, indexPolozek, prepisPolozek });
  if (rozpocet.roky[0] !== P) throw new Error(`Výhled od roku ${P}, ale Monitor končí rokem ${rozpocet.posledniRok} – data nenavazují.`);
  // Daň z nemovitostí vychází z výnosu posledního celého roku v Monitoru.
  // Části, kterým statut daň z nemovitých věcí nepřiznává (nebo ji má ve společném základu převodů), ji nepočítají.
  const dnvCasti = !pravidlo || pravidlo.dnv.druh === 'vlastni' || pravidlo.dnv.druh === 'cast';
  const dnvObec = obec.dnv && dnvCasti ? posunDnv(obec.dnv, rozpocet.posledniRok) : null;
  const dnv = dnvObec
    ? vypocetDnv({ dnv: dnvObec, monitor: obec.monitor, zakon: sp.zakon, makro: sp.makro, vstupy: v, od: P, domyKumul: domyDnv })
    : null;
  const upozorneni: Upozorneni[] = [];

  // Rok s výrazně jiným poměrem skutečnost/model (např. platba zaúčtovaná do jiného roku) zkreslí
  // zpřesňující koeficient. Výpočet ho nevyřazuje sám (průměr jako v Excelu), jen upozorní.
  if (v.kalibrace && !mc) {
    const bt = rud.backtest.roky.filter((x) => x.zahrnout);
    const medianOstatnich = (rok: number) => {
      const s = bt.filter((x) => x.rok !== rok).map((x) => x.pomer).sort((a, b) => a - b);
      return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    };
    const proc = (x: number) => (x * 100).toFixed(1).replace('.', ',') + ' %';
    const odlisne = bt.length >= 3 ? bt.filter((x) => Math.abs(x.pomer / medianOstatnich(x.rok) - 1) > 0.05) : [];
    if (odlisne.length) {
      upozorneni.push({
        uroven: 'info',
        text: `Sdílené daně: skutečnost se od modelu liší v ${odlisne.length > 1 ? 'letech' : 'roce'} ${odlisne.map((x) => `${x.rok} (${proc(x.pomer)}, ostatní roky ${proc(medianOstatnich(x.rok))})`).join(', ')}. Mimořádný rok vynechte ze zpřesnění (odkaz „rozpis“ pod výkazem).`,
      });
    }
  }

  const vyhlaskyKoho = mc ? 'města' : 'obce';
  if (obec.dnv?.bezVyhlasek) {
    upozorneni.push({
      uroven: 'info',
      text: obec.dnv.koefFs
        ? `Daň z nemovitých věcí: vyhlášky ${vyhlaskyKoho} ze Sbírky právních předpisů ÚSC zatím nejsou načtené – koeficienty do roku ${obec.dnv.koefFs.do} podle registru Finanční správy a dál beze změny. Případné novější vyhlášky zkontrolujte ve Sbírce (nebo zadejte koeficienty v rozbalené dani z nemovitých věcí).`
        : `Daň z nemovitých věcí: vyhlášky ${vyhlaskyKoho} o koeficientech zatím nejsou načtené – počítá se s místním koeficientem 1,0 a koeficientem velikosti podle zákona. Zkontrolujte ve Sbírce právních předpisů ÚSC (případně zadejte koeficienty v rozbalené dani z nemovitých věcí).`,
    });
  }
  // Kontrola koeficientů podle letošní skutečnosti: daň se platí v květnu a listopadu, leden–M proti loňsku
  // ukáže, zda koeficienty (vyhlášky obce) odpovídají. Velký rozdíl = nejspíš chybně přečtená vyhláška.
  const L0 = rozpocet.letos;
  const dnvLetos = L0 && dnv?.ytd && dnv.ytd.mesic >= 6 ? dnv.roky.find((x) => x.rok === L0.rok) : undefined;
  // Jen když model letos počítá se změnou koeficientů – jinak je rozdíl nejspíš v termínech plateb.
  // Koeficienty zadané uživatelem se nekontrolují (upozornění se týká vyhlášek obce).
  const zadane = !!L0 && Object.values(v0.dnvKoef ?? {}).some((m) => m && (m[String(L0.rok)] != null || m[String(L0.rok - 1)] != null));
  const zmenaKoef = !!L0 && !zadane && (obec.dnv?.skupiny ?? []).some((s) => s.koef && (s.koef[L0.rok] ?? 1) !== (s.koef[L0.rok - 1] ?? 1));
  if (dnv?.ytd && dnvLetos && dnv.vynosVychozi > 0 && !zadane) {
    const podleSkutecnosti = dnv.vynosVychozi * dnv.ytd.pomer;
    const rozdil = dnvLetos.celkem / podleSkutecnosti - 1;
    // Beze změny koeficientů může být rozdíl i v termínech plátek – proto vyšší práh v Kč.
    if (Math.abs(rozdil) > 0.3 && Math.abs(dnvLetos.celkem - podleSkutecnosti) > (zmenaKoef ? 50000 : 100000)) {
      upozorneni.push({
        uroven: zmenaKoef ? 'varovani' : 'info',
        text: `Daň z nemovitých věcí ${L0!.rok}: výpočet podle koeficientů (${Math.round(dnvLetos.celkem).toLocaleString('cs-CZ')} Kč) se o ${Math.round(Math.abs(rozdil) * 100)} % liší od letošní skutečnosti (${MESICE_LEDNA(dnv.ytd.mesic)} ${dnv.ytd.pomer >= 1 ? '+' : ''}${Math.round((dnv.ytd.pomer - 1) * 100)} % proti loňsku). Zkontrolujte koeficienty (rozbalte Daň z nemovitých věcí)${zmenaKoef ? '' : '; rozdíl může být i v termínech plateb'}.`,
      });
    }
  }
  // Výrazně vyšší běžný výdaj, než bývá (např. jednorázová oprava): ve výhledu se drží i v dalších letech.
  const T5 = rozpocet.polozky.filter((p) => p.trida === '5');
  const zaklad5 = T5.reduce((a, p) => a + p.zaklad, 0);
  const skoky = T5.filter((p) => Object.keys(p.historie).length >= 2 && (p.historie[rozpocet.posledniRok] ?? 0) < 0.5 * p.zaklad && !p.jednorazova && p.medianPredchozich >= 0 && p.zaklad > 3 * p.medianPredchozich && p.zaklad - p.medianPredchozich > 0.1 * zaklad5);
  if (skoky.length) {
    const nazev = (k: string) => sp.polozky?.polozky[k]?.nazev ?? k;
    upozorneni.push({
      uroven: 'info',
      text: `Běžné výdaje: ${skoky.map((p) => `${p.kod} ${nazev(p.kod)} ${Math.round(p.zaklad).toLocaleString('cs-CZ')} Kč (obvykle ${Math.round(p.medianPredchozich).toLocaleString('cs-CZ')} Kč)`).join('; ')} – ve výhledu se drží i v dalších letech. Je-li výdaj mimořádný, zaškrtněte ho v rozbalených běžných výdajích (sloupec „mimořádná“).`,
    });
  }
  if (obec.dnv?.varovani?.length) {
    upozorneni.push({
      uroven: 'info',
      text: `Daň z nemovitých věcí: koeficienty z ${obec.dnv.varovani.length > 1 ? 'vyhlášek' : 'vyhlášky'} ${vyhlaskyKoho} ${obec.dnv.varovani.map((x) => x.vyhlaska).join(', ')} se nepodařilo spolehlivě přečíst – zkontrolujte je (rozbalte Daň z nemovitých věcí).`,
    });
  }

  if (P === B + 1) {
    // Městská část procento nemá (týká se města a projeví se jen v indexu převodů).
    if (!mc) upozorneni.push({
      uroven: 'info',
      text: `Vyhláška MF o podílu obcí na daních pro rok ${P} vyjde v září ${P}. Do té doby je procento obce pro rok ${P} odhad modelu z vyhlášky č. ${obec.vychoziVyhlaska.cislo} Sb. a údajů o dětech a obyvatelích.`,
    });
  } else if (P > B + 1) {
    upozorneni.push({
      uroven: 'varovani',
      text: `Chybí vyhláška MF o podílu obcí na daních pro ${P - 1 > B + 1 ? `roky ${B + 1}–${P - 1}` : `rok ${B + 1}`} (poslední v datech je ${obec.vychoziVyhlaska.cislo}). Sdílené daně se odhadují modelem; data je potřeba aktualizovat.`,
    });
  }
  if (!rozpocet.letos) {
    upozorneni.push({
      uroven: 'info',
      text: `Rok ${P} vychází ze skutečnosti ${rozpocet.posledniRok}${mc?.rucni ? '' : ` (Monitor za rok ${P} zatím data nemá)`}; kapitálové výdaje jen ze zadaných investičních akcí.`,
    });
  }
  if (rozpocet.posledniRok + 1 < B) {
    upozorneni.push({ uroven: 'varovani', text: `Monitor ještě nemá celý rok ${B - 1}; výhled od roku ${B} vychází ze skutečnosti ${rozpocet.posledniRok}.` });
  }

  const bilance: BilanceRok[] = [];
  const f = rozpocet.financovani;
  let bu = f.stavUctuPocatek;
  for (const y of range(P, v.horizont)) {
    const r = rud.roky.find((x) => x.rok === y)!;
    const dnvY = dnv?.roky.find((x) => x.rok === y)?.celkem ?? rozpocet.historieTrid[rozpocet.posledniRok]['1511'] ?? 0;
    const p = rozpocet.prijmy;
    const ostatniDanove = p['1o'][y];
    // Městská část sdílené daně nedostává (převody od města jsou v přijatých transferech).
    const sdilene = mc ? 0 : r.celkem;
    const trida1 = sdilene + dnvY + ostatniDanove;
    const prijmy = trida1 + p['2'][y] + p['3'][y] + p['4'][y];
    const bezne = rozpocet.bezne[y];
    const kapitalove = rozpocet.kapitalove[y];
    const vydaje = bezne + kapitalove;
    const saldo = prijmy - vydaje;
    // 8115 jako vyrovnávací položka: přebytek se uloží na účet, schodek se kryje ze zůstatku – nejvýš do jeho výše.
    const automaticky = -(saldo + f.noveUvery[y] - f.splatky[y]);
    const prepis = input(v.zmenaStavuUctu, y);
    const zmenaStavuUctu = prepis ?? (bu == null ? automaticky : Math.min(automaticky, Math.max(bu, 0)));
    const financovani = f.noveUvery[y] - f.splatky[y] + zmenaStavuUctu;
    if (bu != null) bu = bu - zmenaStavuUctu;
    bilance.push({
      rok: y, sdilene, dnv: dnvY, ostatniDanove, trida1, trida2: p['2'][y], trida3: p['3'][y], trida4: p['4'][y], prijmy,
      bezne, kapitalove, vydaje, saldo, noveUvery: f.noveUvery[y], splatky: f.splatky[y], zmenaStavuUctu, zmenaStavuUctuPrepsana: prepis != null,
      financovani, rozdil: saldo + financovani, stavUctu: bu, dluh: f.dluhKonec[y],
    });
  }
  // Akce a dotace mimo roky výhledu se nezapočítají – upozornit (např. po přepnutí stavu dat).
  const mimo = [...v.akce.map((a) => ({ ...a, druh: 'akce' })), ...v.dotace.map((a) => ({ ...a, druh: 'dotace' }))].filter((a) => a.castka && (a.rok < P || a.rok > v.horizont));
  if (mimo.length) {
    upozorneni.push({
      uroven: 'varovani',
      text: `Mimo roky výhledu ${P}–${v.horizont} (nezapočítá se): ${mimo.map((a) => `${a.druh} „${a.nazev || 'bez názvu'}“ ${a.rok}`).join(', ')}. Změňte rok, nebo položku smažte.`,
    });
  }

  // Částky zadané po letech před prvním rokem výhledu (starší odkaz po posunu na nová data) se nezapočítají.
  const mapy: [string, RokMapa | undefined][] = [
    ['nové úvěry', v.noveUvery], ['splátky', v.splatkyPrepis], ['běžné výdaje', v.beznePrepis], ['změny běžných výdajů', v.bezneZmeny],
    ['kapitálové výdaje', v.kapitalove], ['změna stavu účtů', v.zmenaStavuUctu], ['převody od města', v.prevodyPrepis],
    ...Object.entries(v.prijmyPrepis ?? {}).map(([t, m]): [string, RokMapa] => [t === '1o' ? 'ostatní daňové příjmy' : `třída ${t}`, m]),
  ];
  const stare = mapy.filter(([, m]) => m && Object.entries(m).some(([y, x]) => x != null && Number(y) < P)).map(([n]) => n);
  if (stare.length) {
    upozorneni.push({ uroven: 'varovani', text: `Částky zadané před rokem ${P} se nezapočítají (${stare.join(', ')}). Zkontrolujte zadání pro roky ${P}–${v.horizont}.` });
  }

  // Schodky bez krytí jedním upozorněním (rok: částka), ať výpis není dlouhý.
  const chybi = bilance.filter((b) => b.rozdil < -0.5);
  if (chybi.length) {
    const mil = (x: number) => (x / 1e6).toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    upozorneni.push({
      uroven: 'varovani',
      text: `Prostředky na účtech nestačí – chybí ${chybi.map((b) => `${b.rok}: ${mil(-b.rozdil)} mil. Kč`).join(', ')}. Doplňte úvěr (8123), dotaci nebo snižte výdaje.`,
    });
  }
  for (const b of bilance) {
    if (b.rozdil > 0.5) {
      upozorneni.push({ uroven: 'varovani', text: `V roce ${b.rok} je nezařazený přebytek ${Math.round(b.rozdil).toLocaleString('cs-CZ')} Kč (ruční změna stavu účtů 8115).` });
    }
  }

  // Průběžná kontrola letošního roku: skutečnost leden–m proti modelu × loňský podíl stejného období.
  let prubezna: Vysledek['prubezna'] = null;
  const L = rozpocet.letos;
  const rudL = L ? rud.roky.find((x) => x.rok === L.rok) : undefined;
  if (L && rudL && !mc) {
    const cur = obec.monitor.obdobi[`${L.rok}-${String(L.mesic).padStart(2, '0')}`];
    const loniCast = obec.monitor.obdobi[`${L.rok - 1}-${String(L.mesic).padStart(2, '0')}`];
    const loniCely = obec.monitor.obdobi[`${L.rok - 1}-12`];
    if (cur && loniCast && loniCely) {
      const skutecnost = sdileneSkutecnost(cur);
      const ocekavano = rudL.celkem * (sdileneSkutecnost(loniCast) / sdileneSkutecnost(loniCely));
      prubezna = { rok: L.rok, mesic: L.mesic, skutecnost, ocekavano, pomer: skutecnost / ocekavano };
    }
  }

  // Srovnání se schváleným rozpočtem roku, pro který byl zadán (jinak rozpočtový rok výhledu).
  const srovnaniSchvaleny: Vysledek['srovnaniSchvaleny'] = [];
  const rokSchvaleny = v.schvalenyRozpocetRok ?? P + 1;
  const by = bilance.find((b) => b.rok === rokSchvaleny);
  if (by) {
    const tridy: Record<string, number> = {
      '1': by.trida1, '2': by.trida2, '3': by.trida3, '4': by.trida4, '5': by.bezne, '6': by.kapitalove, '8': by.financovani,
    };
    for (const [t, vyhled] of Object.entries(tridy)) {
      const s = v.schvalenyRozpocet[t];
      if (s == null) continue;
      const rozdil = s - vyhled;
      const velky = Math.abs(rozdil) > Math.max(100000, 0.1 * Math.abs(vyhled));
      srovnaniSchvaleny.push({ trida: t, schvaleno: s, vyhled, rozdil, velky });
      if (velky) upozorneni.push({ uroven: 'varovani', text: `Třída ${t}: schválený rozpočet ${rokSchvaleny} je o ${Math.round(Math.abs(rozdil)).toLocaleString('cs-CZ')} Kč ${rozdil > 0 ? 'vyšší' : 'nižší'} než výhled.` });
    }
  }

  // Odchylka modelu od vyhlášky: jen když obec zadala děti a žáky (výchozí odhad z vyhlášky se celým
  // číslem dětí nemusí trefit přesně a výpočet je relativní k vyhlášce).
  const zv = vychoziVstupy(obec);
  const zadaneDeti = v.detiMS !== zv.detiMS || v.zaciZS !== zv.zaciZS;
  if (zadaneDeti && !mc && Math.abs(rud.odchylkaModelu) > 0.001) {
    upozorneni.push({
      uroven: 'varovani',
      text: `Model procenta obce je o ${Math.abs(rud.odchylkaModelu * 100).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} % ${rud.odchylkaModelu > 0 ? 'vyšší' : 'nižší'} než vyhláška – zkontrolujte počet dětí a žáků (přepočtený počet ${rud.zaciVychoziVypocet.toLocaleString('cs-CZ')}, vyhláška ${rud.zaciVychoziVyhlaska.toLocaleString('cs-CZ')}).`,
    });
  }
  // Inflační koeficient DNV se jako upozornění nezobrazuje (obec ho neovlivní); je vidět v podrobnostech DNV.
  const skutecnost = Object.keys(rozpocet.historieTrid).map(Number).sort().map((y) => skutecnostRoku(obec, rozpocet, y));
  const p4137 = rozpocet.polozky.find((p) => p.kod === '4137');
  const prevodyMesta = mc && ixPrevodu
    ? range(P, v.horizont).map((y) => {
        const index = ixPrevodu(y);
        const castka = prevodyRok(y, p4137) ?? (p4137 ? (rozpocet.letos && y === rozpocet.letos.rok ? p4137.ocekavano! : p4137.zaklad * index) : 0);
        return { rok: y, castka, index, prepsano: input(v.prevodyPrepis, y) != null };
      })
    : null;
  // Výchozí rozpočet části bez některých řádků (stav účtů, dluh, platy): co doplnit a proč.
  if (mc?.rucni) {
    const chybi = chybejiciRadky(obec, mc.rucni);
    if (chybi.length) {
      const nazvy = chybi.map((r) => (r.id === '50' ? 'platy (jsou v ostatních běžných výdajích, rostou s inflací)' : r.nazev.toLowerCase().replace(/ k 31\. 12\.$/, '')));
      const spl = mc.rucni.hodnoty['8124'] ?? 0;
      const proc = [
        chybi.some((r) => r.id === 'stav_bu') && 'bez prostředků na účtech se nespočítá jejich zůstatek',
        spl > 0 && chybi.some((r) => r.id === 'dluh') && `bez úvěrů se nepromítnou splátky (${Math.round(spl).toLocaleString('cs-CZ')} Kč v roce ${mc.rucni.rok})`,
      ].filter(Boolean);
      upozorneni.push({
        uroven: proc.length ? 'varovani' : 'info',
        text: `Výchozí rozpočet${mc.rucni.zdroj ? ` (${mc.rucni.zdroj.nazev})` : ''} neobsahuje ${nazvy.join(', ')}${proc.length ? ` – ${proc.join(', ')}` : ''}.`,
        akce: 'upravitRucni',
      });
    }
  }
  return { rud, dnv, rozpocet, bilance, skutecnost, prubezna, srovnaniSchvaleny, upozorneni, prvniRok: P, rokRozpoctu: P + 1, dnvVstup: dnvObec, predikceDatum: sp.predikce.zdroj[0]?.datum ?? null, prevodyMesta, pravidloMesta: pravidlo };
}

/**
 * Skutečnost celého roku z Monitoru ve členění výkazu. Financování: čerpání úvěrů a dluhopisů (81x1, 81x3),
 * jejich splátky a zbytek třídy 8 jako změna stavu na účtech (převážně 8115; operace řízení likvidity se v roce vyruší).
 */
export function skutecnostRoku(obec: ObecData, rozpocet: RozpocetVysledek, y: number): BilanceRok {
  const o = obec.monitor.obdobi[`${y}-12`];
  const h = rozpocet.historieTrid[y];
  const f = (c: string) => o?.f[c]?.[0] ?? 0;
  const noveUvery = CERPANI.reduce((a, c) => a + f(c), 0);
  const splatky = -SPLATKY_VSE.reduce((a, c) => a + f(c), 0);
  const financovani = h['8'] ?? 0;
  const prijmy = (h['1'] ?? 0) + (h['2'] ?? 0) + (h['3'] ?? 0) + (h['4'] ?? 0);
  const vydaje = (h['5'] ?? 0) + (h['6'] ?? 0);
  return {
    rok: y, sdilene: h.sdilene, dnv: h['1511'], ostatniDanove: h['1o'], trida1: h['1'] ?? 0, trida2: h['2'] ?? 0, trida3: h['3'] ?? 0,
    trida4: h['4'] ?? 0, prijmy, bezne: h['5'] ?? 0, kapitalove: h['6'] ?? 0, vydaje, saldo: prijmy - vydaje, noveUvery, splatky,
    zmenaStavuUctu: financovani - noveUvery + splatky, zmenaStavuUctuPrepsana: false, financovani, rozdil: prijmy - vydaje + financovani,
    // Chybí-li rozvaha posledního roku, platí dopočet z předchozí rozvahy a financování (jako výchozí bod výhledu).
    ...(y === rozpocet.posledniRok && rozpocet.financovani.rozvahaRok != null && rozpocet.financovani.rozvahaRok < y
      ? { stavUctu: rozpocet.financovani.stavUctuPocatek, dluh: rozpocet.financovani.dluhPocatek }
      : { stavUctu: o?.u?.stav_bu ?? null, dluh: o?.u?.dluh ?? 0 }),
  };
}
