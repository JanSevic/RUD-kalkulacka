// Datový model kalkulačky. Sdílí ho datové skripty, výpočetní jádro, UI i export do Excelu.

/** Odkaz na zdroj automaticky načteného údaje (zobrazuje se u každé hodnoty). */
export interface Zdroj {
  nazev: string;
  url?: string;
  datum: string; // ISO datum vydání / stažení
}

// ---------------------------------------------------------------- vyhláška MF
export interface VyhlaskaObec {
  kod: string;
  nazev: string;
  okres: string;
  kraj: string;
  obyv: number; // sl. 5 – obyvatelé k 1. 1.
  vymera: number; // sl. 6 – ha
  zaci: number; // sl. 7 – přepočtený počet dětí a žáků (k 30. 9. předchozího roku)
  koefPP: number | null; // sl. 8 – koeficient postupných přechodů (Praha, Brno, Ostrava, Plzeň: zvláštní režim)
  p9: number; // sl. 9 – procentní podíl obce v % (např. 0,003065)
  zam: number; // sl. 10 – zaměstnanci
  p11: number; // sl. 11 – procentní podíl dle zaměstnanců v %
}

export interface Vyhlaska {
  cislo: string;
  citace: string;
  url: string;
  ucinnostOd: string;
  ucinnostDo: string | null;
  rokPrijmu: number | null;
  poznamka: string | null;
  stazeno: string;
  cpo: number | null; // celkové procento ostatních obcí jako podíl (0,527896)
  sumPPostatni: number | null; // součet násobků postupných přechodů ostatních obcí
  uhrn: { obyv: number; vymera: number; zaci: number; p9: number; zam: number; p11: number };
  pocetObci: number;
  obce: VyhlaskaObec[];
}

// ---------------------------------------------------------------- zákon a MF
export interface Zakon {
  zdroj: Zdroj[];
  /** Podíl obcí na sdílených daních (§ 4 odst. 1 zákona 243/2000) podle roku. */
  podilObci: Record<string, number>;
  /** Podíl obcí na DPFO ze závislé činnosti dělený podle zaměstnanců (§ 4 odst. 1 písm. h). */
  podilZamestnanci: number;
  /** Váhy kritérií rozdělení (§ 4 odst. 2), platné od roku. */
  vahy: { od: number; vymera: number; obyvatele: number; zaci: number; prechody: number };
  /** Váhy dřívějších znění pro vyhlášky do roku `doVyhlasky` (výpočet ke staršímu datu). */
  vahyDrive?: { doVyhlasky: number; vymera: number; obyvatele: number; zaci: number; prechody: number }[];
  /** Změny zákona (váhy, přepočet žáků, podíl obcí) od roku `odRoku`, známé od data `znamaOd` – pro paměť. */
  zmenyZakona?: { odRoku: number; znamaOd: string; popis: string }[];
  /** Příloha č. 2 zákona – postupné přechody: hranice (nad), koeficient, násobek na hranici. */
  prechody: { nad: number; koef: number; zaklad: number }[];
  /** NV č. 427/2025 Sb. */
  zaci: {
    koefMS: number;
    koefZS: number;
    zvyseni: number;
    hraniceZvyseni: number;
    posledniVyhlaskaSeZvysenim: number; // poslední rok příjmu, jehož vyhláška zvýšení +10 počítá
    /** První rok vyhlášky s přepočteným počtem (koeficienty, +10); dřív prostý počet dětí a žáků. */
    odVyhlasky?: number;
    /** Celostátní přepočtený / prostý počet (vyhlášky 511/2025 a 301/2025) – pro výhled od starší vyhlášky. */
    pomerPrepoctu?: number;
  };
  /** Podíl DPFO ze závislé činnosti na DPFO celkem (odhad; jen pro složku 1,5 %). */
  podilZavisleCinnosti: number;
  /** Konzervativní scénář: snížení meziročního růstu celostátních daní. */
  konzervativniSnizeni: number;
  dnv: DnvZakon;
}

export interface DnvZakon {
  sazbaObytnyDum: number; // § 11 odst. 1 písm. a) Kč/m²
  sazbaDalsiPodlazi: number; // § 11 odst. 2 Kč/m²
  sazbaVybraneZemedelske: number; // § 6 odst. 1 písm. a) – podíl z ceny
  koefVelikosti: { doObyv: number | null; koef: number }[]; // § 11 odst. 4 / § 6 odst. 3
  /** Statutární města a lázeňská města (3,5) a Praha (4,5) bez ohledu na počet obyvatel. */
  koefVelikostiZvlastni?: { kod: string; nazev: string; koef: number; duvod: string }[];
  /** Inflační koeficient (§ 11f): známé (vyhlášené) hodnoty podle roku; další se počítají z CPI za květen. */
  inflacniKoef: { znamy: Record<string, number> };
  /** Index změny zákona proti výchozímu roku (1,00 = beze změny), podle roku. */
  indexZmenyZakona: Record<string, number>;
}

export interface MfPredikce {
  zdroj: Zdroj[];
  /** mld. Kč, hotovostní metodika. stav: skut | predikce | vyhled */
  roky: Record<string, { dph: number; dpfo: number; dppo: number; stav: string }>;
  /** Daň z neočekávaných zisků obsažená v DPPO (celá státu), mld. Kč. */
  windfall: Record<string, number>;
  /** Poslední rok, za který se daň z neočekávaných zisků platila (pozdější hodnoty jsou doplatky). */
  windfallDanDo?: number;
  windfallZdroj: Zdroj;
}

export interface MfMakro {
  zdroj: Zdroj[];
  /** Meziroční růst průměrného indexu spotřebitelských cen, podíl (0,021). */
  cpi: Record<string, number>;
  /** Meziroční růst průměrné nominální hrubé mzdy, podíl. */
  mzdy: Record<string, number>;
  /** Za horizontem predikce: inflační cíl ČNB. */
  cpiZaHorizontem: number;
  /** Index spotřebitelských cen za květen (ČSÚ, průměr 2025 = 100) – pro inflační koeficient DNV. */
  cpiKveten: Record<string, number>;
  cpiKvetenZdroj: Zdroj;
}

// ---------------------------------------------------------------- Monitor
/** Hodnoty položky: [skutečnost, schválený rozpočet, rozpočet po změnách] v Kč. */
export type MonitorHodnota = [number, number, number];

export interface MonitorObdobi {
  p: Record<string, MonitorHodnota>; // příjmy (položky 1xxx–4xxx), konsolidované
  v: Record<string, MonitorHodnota>; // výdaje (5xxx–6xxx)
  f: Record<string, MonitorHodnota>; // financování (8xxx), + = zdroj
  u: Record<string, number>; // ukazatele z rozvahy: dluh, stav_bu (bankovní účty, vklady a pokladna obce bez příspěvkových organizací)
}

export interface RucniZadani {
  rok: number;
  hodnoty: Record<string, number>;
  /** Převzato z veřejného zdroje; upraveno = uživatel převzatou částku změnil, doplněno = přidal chybějící řádek. */
  zdroj?: { nazev: string; url: string; upraveno?: boolean; doplneno?: boolean };
}

export interface MonitorObec {
  ico: string;
  nazev: string;
  zdroj: Zdroj;
  /** Klíč "YYYY-MM" (12 = celý rok). */
  obdobi: Record<string, MonitorObdobi>;
}

// ---------------------------------------------------------------- DNV obce
export interface DnvSkupina {
  id: string; // např. "st_a", "po_a"
  nazev: string;
  druh: 'stavba' | 'pozemek';
  zemedelsky: boolean; // § 1a písm. n) – inflační koeficient vždy 1,0
  podil: number; // podíl na dani výchozího roku
  koefVychozi: number; // místní koeficient ve výchozím roce
  koef: Record<string, number>; // místní koeficient podle roku (chybějící rok = předchozí)
  /** Koeficient velikosti obce podle roku (§ 11 odst. 4 / § 6 odst. 3; jen obytné budovy, byty, stavební pozemky; jen když se mění). */
  velikost?: Record<string, number>;
  poznamka?: string;
}

export interface DnvObec {
  zdroj: Zdroj[];
  /** Vyhlášky obce, jejichž koeficienty se nepodařilo spolehlivě přečíst (k ruční kontrole). */
  varovani?: { vyhlaska: string; url?: string; text: string }[];
  /** Vyhlášky obce o koeficientech zatím nebyly načtené (počítá se s koeficientem ze zákona). */
  bezVyhlasek?: boolean;
  /** Koeficienty podle registru Finanční správy (roky do registr.do). */
  koefFs?: { do: number };
  /** Podíly skupin odhadem z RÚIAN (ne ručně ověřené). */
  odhadRuian?: boolean;
  vychoziRok: number; // rok, jehož výnos 1511 je základem
  skupiny: DnvSkupina[];
  /** Nový rodinný dům – parametry odhadu daně. */
  dum: {
    zastavenaPlocha: number;
    dalsichPodlazi: number;
    koefVelikosti: number; // § 11 odst. 4, příp. zvýšený vyhláškou obce (§ 11 odst. 5)
    zahrada: number; // m²
    cenaPudy: number; // Kč/m² (vyhláška 298/2014 Sb. pro k. ú.)
    skupinaStavby: string; // id skupiny, jejíž místní koeficient se použije na stavbu
    skupinaZahrady: string; // id skupiny pro zahradu
  };
}

// ---------------------------------------------------------------- balíček dat obce
export interface ObecData {
  kod: string;
  ico: string;
  nazev: string;
  okres: string;
  kraj: string;
  /** Vyhlášky (řádek obce) podle roku příjmu. */
  vyhlasky: Record<string, { cislo: string; url: string; ucinnostOd: string; obec: VyhlaskaObec }>;
  /** Lednové vyhlášky (platné do zářijové) podle roku – jen pro výhled k dřívějšímu datu. */
  vyhlaskyPrechodne?: Record<string, { cislo: string; url: string; ucinnostOd: string; obec: VyhlaskaObec }>;
  /** Celostátní údaje výchozí vyhlášky. */
  vychoziVyhlaska: {
    rok: number;
    cislo: string;
    url: string;
    cpo: number;
    sumPPostatni: number;
    uhrn: Vyhlaska['uhrn'];
    /** Počet obcí, jejichž přepočtený počet obsahuje zvýšení +10 (pro přepočet ΣŽ). */
    obciSeZvysenim: number;
    obciSeZvysenimNejiste: number;
  };
  monitor: MonitorObec;
  dnv: DnvObec | null;
  /** Výchozí vstupy, které obec dříve zadala (např. z Excelu). */
  vychoziVstupy?: Partial<Vstupy>;
  /** Vyhláška MF, ke které patří děti a žáci ve výchozích vstupech (k 30. 9. před jejím rokem). */
  vychoziVstupyVyhlaska?: string;
  /**
   * Městská část / městský obvod statutárního města. Sdílené daně nedostává přímo – převody od města
   * (4137) rostou se sdílenými daněmi města. Vyhlášky MF a vstupy pro sdílené daně jsou města,
   * `mestoMonitor` jsou sdílené daně města z Monitoru (pro model města).
   */
  mc?: {
    mesto: string;
    mestoNazev: string;
    data: 'monitor' | 'rucne';
    mestoMonitor: MonitorObec;
    /** Výchozí rozpočet zadaný (nebo převzatý) pro části mimo Prahu. */
    rucni?: RucniZadani;
    /** Skutečnost části z veřejného zdroje (Cityvizor, rozpočet Plzně) po letech – předvyplnění zadání. */
    predvyplneni?: { zdroj: { nazev: string; url: string; datum: string }; roky: Record<string, { hodnoty: Record<string, number>; chybi: string[] }> };
  };
  /**
   * Děti v MŠ a žáci ZŠ obce: skutečné počty z tabulky MF k 30. 9. („mf“), jinak kapacity škol podle
   * rejstříku MŠMT („kapacity“) – rozdělení přepočteného počtu z vyhlášky MF na MŠ a ZŠ.
   */
  skoly?: { ms: number; zs: number; stavK: string; zdroj?: 'mf' | 'kapacity' };
}

/** Rozpočtová skladba (vyhláška č. 412/2021 Sb., příloha č. 2): názvy a upřesnění položek a skupin. */
export interface RozpoctovaSkladba {
  zdroj: Zdroj;
  skupiny: Record<string, { nazev: string; pozn: string[] }>; // třída (1 číslice), seskupení (2), podseskupení (3)
  polozky: Record<string, { nazev: string; pozn: string[] }>;
}

/** Celostátní údaje vyhlášky MF potřebné k výpočtu procenta obce. */
export type KonstantyVyhlasky = ObecData['vychoziVyhlaska'] & {
  ucinnostOd: string;
  /** Lednová vyhláška platná do zářijové (např. 511/2025 při změně zákona od 2026). */
  prechodna: boolean;
};

export interface VerzePredikce { datum: string; url: string; roky: Record<string, { dph: number; dpfo: number; dppo: number }> }
export interface VerzeMakro { datum: string; url: string; nazev?: string; cpi: Record<string, number>; mzdy: Record<string, number> }

export interface SpolecnaData {
  zakon: Zakon;
  predikce: MfPredikce;
  makro: MfMakro;
  /** Pro výhled k dřívějšímu datu (paměť): všechny vyhlášky a verze predikcí MF. */
  vyhlasky?: KonstantyVyhlasky[];
  predikceVerze?: VerzePredikce[];
  makroVerze?: VerzeMakro[];
  polozky?: RozpoctovaSkladba;
}

// ---------------------------------------------------------------- vstupy uživatele
export type RokMapa = Record<string, number | null | undefined>;

/** Položka seznamu zadaného obcí: investiční akce (výdaj, třída 6) nebo dotace (příjem, třída 4). */
export interface PolozkaSeznamu {
  nazev: string;
  rok: number;
  castka: number; // Kč
}

export interface Vstupy {
  /** Poslední rok výhledu (2028–2032). */
  horizont: number;
  scenar: 'MF' | 'konzervativni';
  kalibrace: boolean;
  /** Roky zahrnuté do kalibrace (výchozí všechny celé roky s daty). */
  /** Starší odkazy: roky zahrnuté do zpřesnění (nové roky by vypadly) – nahrazeno kalibraceVynechane. */
  kalibraceRoky: number[] | null;
  /** Roky vynechané ze zpřesnění sdílených daní (nové roky se zahrnou samy). */
  kalibraceVynechane?: number[];
  /** Přepočítat celostátní ΣŽ po skončení zvýšení +10 (výchozí od etapy 2 ANO). */
  prepocetSumyZaku: boolean;
  /** Děti v MŠ a žáci ZŠ obce k 30. 9. roku předcházejícího výchozí vyhlášce. */
  detiMS: number;
  zaciZS: number;
  /** Výhled dětí/žáků k 30. 9. daného roku (prázdné = jako předchozí rok). */
  detiMSRoky: RokMapa;
  zaciZSRoky: RokMapa;
  /** Dokončené rodinné domy v roce (daní se a obyvatelé se počítají od 1. 1. dalšího roku). */
  domyDokoncene: RokMapa;
  obyvatelNaDum: number;
  /** DNV */
  dnvInflacniKoef: boolean; // počítat inflační koeficient z predikce CPI
  dnvDolniOdhad: boolean; // základ snížit podle letošního vývoje (leden–říjen)
  dnvKoef: Record<string, RokMapa>; // přepsané místní koeficienty skupin
  dnvDum: Partial<DnvObec['dum']>;
  /** Rozpočet */
  bezJednorazovych: boolean;
  /** Korekce růstu běžných výdajů: ročně navíc k inflaci a mzdám (zpětný test na všech obcích: 3 %). */
  korekceVydaju: number;
  jednorazoveVypnute: string[]; // položky, které uživatel z jednorázových vyřadil
  /** Položky, které obec sama označila jako jednorázové (do výhledu jde medián celých let). */
  jednorazovePridane?: string[];
  prijmyPrepis: Record<string, RokMapa>; // třídy "1o" (ostatní daňové), "2", "3", "4"
  bezneZmeny: RokMapa; // známé změny běžných výdajů (+/−)
  beznePrepis: RokMapa; // přepis běžných výdajů celkem
  kapitalove: RokMapa; // přepis kapitálových výdajů celkem (jinak součet akcí)
  /** Investiční akce – kapitálové výdaje (třída 6) v roce výdaje. */
  akce: PolozkaSeznamu[];
  /** Očekávané dotace – přijaté transfery (třída 4) v roce přijetí; nezávisle na akcích. */
  dotace: PolozkaSeznamu[];
  splatkyPrepis: RokMapa;
  noveUvery: RokMapa;
  /** Městská část: převody od města (pol. 4137) po letech, např. z návrhu rozpočtu města. Prázdné = podle statutu. */
  prevodyPrepis?: RokMapa;
  /** Přepis 8115 (změna stavu prostředků na účtech): + zapojení zůstatku, − uložení. Prázdné = dopočítá se. */
  zmenaStavuUctu: RokMapa;
  komentar: string;
  schvalenyRozpocet: Record<string, number | null>; // třída → Kč
  /** Rok, pro který byl schválený rozpočet zadán (bez něj rozpočtový rok výhledu). */
  schvalenyRozpocetRok?: number;
}
