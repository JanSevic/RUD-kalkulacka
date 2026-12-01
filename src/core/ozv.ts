// Vyčtení koeficientů daně z nemovitých věcí z textu obecně závazné vyhlášky obce (OZV).
//
// Pravidla zákona č. 338/1992 Sb.:
//  - § 11 odst. 5: obec může zvýšit koeficient podle velikosti obce o jednu kategorii (obytné budovy, jednotky),
//  - § 12 odst. 1: místní koeficient 0,5–5,0 pro obec, katastrální území nebo jednotlivou skupinu (§ 10a, § 5a),
//  - § 12 odst. 5: má-li věc koeficient pro skupinu, koeficient pro obec se na ni nepoužije,
//  - § 12ab odst. 6: koeficient pro obec / k. ú. se nevztahuje na vybrané zemědělské pozemky, TTP a nevyužitelné plochy.
//
// Parser hledá každé „ve výši X“ a přiřadí ho k odkazům (§ 10a/§ 5a písm., § 11 odst. 5, „pro obec“)
// v textu mezi předchozím a tímto výskytem. Co nepozná, vrátí jako varování k ruční kontrole.

export interface OzvKoeficienty {
  koefVelikosti: number | null; // § 11 odst. 5 (číslem)
  /** § 11 odst. 5: „zvyšuje o jednu kategorii“ bez čísla – koeficient o kategorii vyšší než zákonný. */
  velikostOKategorii?: boolean;
  /** Místní koeficient pro jednotlivá katastrální území (název k. ú. → koeficient). */
  katastralniUzemi?: Record<string, number>;
  obec: number | null; // místní koeficient pro obec
  skupiny: Record<string, number>; // místní koeficient pro skupinu (st_a … st_h, po_a … po_j)
  zrusuje: string[]; // čísla vyhlášek, které tato ruší (např. "2/2024")
  varovani: string[];
}

/** Skupiny, na které se koeficient pro obec / k. ú. nevztahuje (§ 12ab odst. 6). */
export const BEZ_KOEFICIENTU_OBCE = ['po_a', 'po_b', 'po_g'];
export const SKUPINY_STAVBY = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((l) => 'st_' + l);
export const SKUPINY_POZEMKY = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((l) => 'po_' + l);

const num = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'));
/** Místní koeficient musí být 0,5–5,0 (§ 12 odst. 2 a 3), koeficient velikosti 1,0–5,0. */
const platny = (k: number, min = 0.5) => Number.isFinite(k) && k >= min && k <= 5;

/** Písmena z výčtu „písm. d), e) a f)“ nebo „písm. b) až d)“. */
function pismena(list: string): string[] {
  const out: string[] = [];
  const re = /([a-j])\)(\s*(?:až|-|–)\s*([a-j])\))?/g;
  for (const m of list.matchAll(re)) {
    if (m[3]) for (let c = m[1].charCodeAt(0); c <= m[3].charCodeAt(0); c++) out.push(String.fromCharCode(c));
    else out.push(m[1]);
  }
  return out;
}

function odkazy(okno: string, paragraf: '10a' | '5a'): string[] {
  const re = new RegExp(`§\\s*${paragraf}\\s+odst\\.\\s*1\\s+písm\\.\\s*((?:[a-j]\\)(?:\\s*(?:,|a|až|-|–)\\s*)?)+)`, 'g');
  const out: string[] = [];
  for (const m of okno.matchAll(re)) out.push(...pismena(m[1]));
  return [...new Set(out)];
}

// Rozpoznání skupin podle názvu (vzory MV uvádějí skupiny názvem, bez § 10a / § 5a písm.).
const NAZVY: [RegExp, string][] = [
  [/obytn(?:é|ých) budov/i, 'st_a'], [/rekreační(?:ch)? budov/i, 'st_b'], [/garáž(?:e|í)\b/i, 'st_c'],
  [/zemědělské prvovýrobě/i, 'st_d'], [/průmyslu,\s*stavebnictví/i, 'st_e'], [/ostatní druhy podnikání|ostatních druhů podnikání/i, 'st_f'],
  [/ostatní(?:ch)? zdanitelné?(?:ých)? stav(?:by|eb)/i, 'st_g'], [/ostatní(?:ch)? zdanitelné?(?:ých)? jednot(?:ky|ek)/i, 'st_h'],
  [/vybran(?:é|ých) zemědělsk(?:é|ých) pozem/i, 'po_a'], [/trval(?:é|ých) travní(?:ch)? poros/i, 'po_b'],
  [/lesní(?:ch)? pozem/i, 'po_c'], [/zemědělsk(?:é|ých) zpevněn(?:é|ých) ploch/i, 'po_d'], [/ostatní(?:ch)? zpevněn(?:é|ých) ploch/i, 'po_e'],
  [/stavební(?:ch)? pozem/i, 'po_f'], [/nevyužiteln(?:é|ých) ostatní(?:ch)? ploch/i, 'po_g'], [/\bjin(?:é|ých) ploch/i, 'po_h'],
  [/vybran(?:é|ých) ostatní(?:ch)? ploch/i, 'po_i'], [/zastavěn(?:é|ých) ploch(?:y)? a nádvoří/i, 'po_j'],
];

/** Text od poslední hranice věty, dvojtečky nebo středníku (zkratky „odst.“, „písm.“ hranici netvoří). */
function blizko(okno: string): string {
  const hr = [...okno.matchAll(/[:;]|(?<!\bk\.\s?ú)\.\s+(?=[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ])/g)].map((m) => m.index! + m[0].length);
  if (!hr.length) return okno;
  const i = hr[hr.length - 1];
  // Vzor „rekreační budovy: koeficient 3,0“ – za dvojtečkou nic, skupinu (k. ú.) určuje text před ní.
  if (okno[i - 1] === ':' && /^\s*$/.test(okno.slice(i))) return okno.slice(hr.length > 1 ? hr[hr.length - 2] : 0, i - 1);
  return okno.slice(i);
}

/** Výjimky z koeficientu pro obec (§ 12ab odst. 6) – zmíněné skupiny nejsou ty, pro které koeficient platí. */
function bezVyjimek(s: string): string {
  return s
    .replace(/s\s*výjimkou[\s\S]{0,200}?písm\.\s*(?:[a-j]\)(?:\s*(?:,|a|až|-|–)\s*)?)+/gi, ' ')
    .replace(/s\s*výjimkou\s+pozemků[\s\S]{0,250}?nevyužiteln\S*\s+ostatní\S*\s+ploch\S*/gi, ' ');
}

/** Názvy k. ú. ve větě: „katastrální území Netvořice“, „k. ú. Hlinice“, „pro k. ú. Malesice a pro k. ú. Dolní Vlkýš“. */
function nazvyKu(bl: string): string[] {
  const re = /(?:[Kk]atastrální(?:m|ho)?\s+území|[Kk]\.\s*ú\.?)\s*:?\s*(?:č\.\s*)?(?:\d{6}\s+)?(?:(?:obce|města|městyse)\s+)?([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][\p{L}\d.\- ]*?)(?=\s+a\s|\s*[,(]|\s+se\s|\s+[Kk]oeficient|\s+[Mm]ístní|\s+ve\s+výši|\s*$)/gu;
  return [...new Set([...bl.matchAll(re)].map((m) => m[1].trim()).filter((n) => n && !/^(?:Obce|Města|Městyse)$/.test(n)))];
}

export function parseOzv(text: string): OzvKoeficienty {
  const t = text.replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ');
  const res: OzvKoeficienty = { koefVelikosti: null, obec: null, skupiny: {}, zrusuje: [], varovani: [] };

  // Zrušované vyhlášky
  for (const m of t.matchAll(/\bz?ruš\S*[\s\S]{0,250}?(?<!\busn\S*\s*)č\.\s*(\d+)\s*\/\s*(\d{4}|\d{2})(?!\d)/gi)) {
    const r = m[2].length === 2 ? (Number(m[2]) > 30 ? '19' : '20') + m[2] : m[2];
    res.zrusuje.push(`${m[1]}/${r}`);
  }
  res.zrusuje = [...new Set(res.zrusuje)];

  if (/opatřením obecné povahy|vymezené nemovité věci/i.test(t)) res.varovani.push('Vyhláška zmiňuje koeficient pro vymezené nemovité věci (OOP) – ten parser nezpracovává.');

  // § 11 odst. 5 bez čísla: „koeficient … se zvyšuje o jednu kategorii … dle § 11 odst. 4“.
  if (/zvyšuje\s+o\s+jednu\s+kategorii[^§]{0,200}§\s*11\s+odst\.\s*4/i.test(t)) res.velikostOKategorii = true;

  // Hodnota: „ve výši 1,5“ i „koeficient 1,5“ (vzory MV).
  const matches = [...t.matchAll(/(?:ve\s+výši|koeficient(?:em)?)\s*(?::\s*)?(?:(?:…|\.{2,})\s*)?(\d+(?:[,.]\d+|,\s\d(?=\s*[.;]))?)(?![\d,.]*\s*(?:%|Kč|obyvatel))/g)];
  if (!matches.length && !res.velikostOKategorii) res.varovani.push('V textu není žádný koeficient („ve výši …“ / „koeficient …“) – zadejte ručně.');
  let from = 0;
  for (const [mi, m] of matches.entries()) {
    const okno = t.slice(from, m.index);
    from = m.index! + m[0].length;
    const k = num(m[1]);
    const bl = bezVyjimek(blizko(okno));
    if (!platny(k)) {
      res.varovani.push(`Koeficient ${m[1]} je mimo zákonný rozsah 0,5–5,0 – nepoužit, zkontrolujte ručně.`);
      continue;
    }
    // Koeficient velikosti obce: věta (i za hodnotou, „ve výši 2,5 podle … § 11 odst. 4“) o § 11 odst. 4/5,
    // ve znění před 2024 „násobí základní sazba“ u § 11 odst. 1 písm. a). Jiná věta „násobí základní sazba“
    // (§ 6 stavební pozemky, § 11 odst. 1 písm. b–d) se nepoužije a nikdy nepřiřadí skupině podle názvu.
    // Zbytek věty za hodnotou – nejvýš po další koeficient (výčty „a) … koeficient 4,2 b) … koeficient 4,2“).
    const za = (() => {
      const r = t.slice(from, Math.min(matches[mi + 1]?.index ?? Infinity, from + 600));
      const e = r.search(/;|(?<!\bk\.\s?ú)\.\s+(?=[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ(])|\s(?=Čl\.\s*\d)|\s(?=\(\d+\)\s)/); // konec věty, článku, odstavce
      return e >= 0 ? r.slice(0, e) : r;
    })();
    const veta = `${bl} ${za}`;
    const zakladni = /násobí\s+základní\s+sazb|základní\s+sazb\S*\s+daně[^;]{0,200}násobí|jímž\s+se\s+násobí\s+sazba/i.test(veta) && !/místní koeficient/i.test(bl);
    if (!/místní koeficient/i.test(bl)) {
      if (/§\s*11\s+odst\.\s*[45]\b|o\s+jednu\s+kategorii/i.test(veta) || (zakladni && /§\s*11\s+odst\.\s*1\s+písm\.\s*a\)/i.test(veta))) {
        res.koefVelikosti = k;
        continue;
      }
      if (zakladni) continue; // § 6 / § 11 odst. 1 písm. b)–d) ve znění před 2024 – pro výhled bez významu
    }
    // Výčet skupin až za hodnotou: „místní koeficient … dle § 10a odst. 1 … ve výši 1,5 pro: b) … c) …“.
    if (/místní koeficient/i.test(bl) && /^\s*(?:pro\s*)?:/i.test(za) && /§\s*(10a|5a)/.test(bl)) {
      const pref = /§\s*10a/.test(bl) ? 'st_' : 'po_';
      const pismena = [...za.matchAll(/(?:^|[\s:,])([a-j])\)\s/g)].map((x) => pref + x[1]);
      // Bez písmen: skupiny vyjmenované názvy („ve výši 1,5: rekreační budovy garáže …“).
      const nazvy = pismena.length ? pismena : NAZVY.filter(([re]) => re.test(za)).map(([, id]) => id).filter((id) => id.startsWith(pref));
      if (nazvy.length) {
        for (const id of nazvy) res.skupiny[id] = k;
        continue;
      }
    }
    // Skupina odkazem (§ 10a / § 5a odst. 1 písm.) v nejbližším úseku, jinak v celém okně.
    let st = odkazy(bl, '10a').map((l) => 'st_' + l);
    let po = odkazy(bl, '5a').map((l) => 'po_' + l);
    if (!st.length && !po.length) {
      // Odkaz až za hodnotou: „koeficient ve výši 5,0. zdanitelné jednotky pro podnikání [§ 10a odst. 1 písm. d), e), f)]“
      st = odkazy(bezVyjimek(za), '10a').map((l) => 'st_' + l);
      po = odkazy(bezVyjimek(za), '5a').map((l) => 'po_' + l);
    }
    if (!st.length && !po.length) {
      st = odkazy(bezVyjimek(okno), '10a').map((l) => 'st_' + l);
      po = odkazy(bezVyjimek(okno), '5a').map((l) => 'po_' + l);
    }
    const lokalni = /místní koeficient/i.test(okno) || st.length + po.length > 0;
    if (st.length || po.length) {
      for (const id of [...st, ...po]) res.skupiny[id] = k;
      if (k < 0.5 || k > 5) res.varovani.push(`Koeficient ${m[1]} je mimo rozsah 0,5–5,0.`);
      continue;
    }
    // Skupina názvem v nejbližším úseku (výčet „… pro: vybrané zemědělské pozemky ve výši 1,5,“).
    const nazvy = NAZVY.filter(([re]) => re.test(bl)).map(([, id]) => id);
    if (nazvy.length && !/pro\s*(?:obec|(?:statutární\s+)?město|městys)\b/i.test(bl)) {
      for (const id of nazvy) res.skupiny[id] = k;
      if (k < 0.5 || k > 5) res.varovani.push(`Koeficient ${m[1]} je mimo rozsah 0,5–5,0.`);
      continue;
    }
    const velikost =
      /§\s*11\s+odst\.\s*5|o\s+jednu\s+kategorii|§\s*11\s+odst\.\s*4/i.test(okno) ||
      (/násobí\s+základní\s+sazba/i.test(okno) && /§\s*11\s+odst\.\s*1\s+písm\.\s*a\)/i.test(okno)); // znění před 2024 (§ 11 odst. 3)
    const posledni = (re: RegExp) => { let i = -1; for (const x of okno.matchAll(re)) i = x.index!; return i; };
    const zaVelikosti = posledni(/místní\s+koeficient/gi) > posledni(/§\s*11\s+odst\.\s*[45]|o\s+jednu\s+kategorii|násobí\s+základní\s+sazba/gi);
    if (velikost && !zaVelikosti && !/místní koeficient pro obec/i.test(okno) && !/místní koeficient/i.test(bl)) {
      res.koefVelikosti = k;
      continue;
    }
    // Koeficient pro celou obec i ve tvaru „pro celé katastrální území obce X“ / „na celém území obce“.
    if (/místní koeficient/i.test(bl) && /pro\s*(?:obec|(?:statutární\s+)?město|městys)\b|pro\s+celé\s+(?:katastrální\s+)?území\s+(?:obce|města|městyse)|na\s+celém\s+území\s+(?:obce|města|městyse)/i.test(bl)) {
      res.obec = k;
      continue;
    }
    // (až po koeficientu velikosti – ten může být také uveden „pro katastrální území …“)
    // Koeficient pro katastrální území: „katastrální území Netvořice koeficient 2,5“.
    const ku = nazvyKu(bl);
    if (ku.length) {
      // Článek o koeficientu, kterým se násobí sazba (velikost obce / § 6 po k. ú.), ne místní koeficient.
      const cl = t.slice(Math.max(0, ...[...t.slice(0, m.index).matchAll(/Čl(?:ánek)?\.?\s*\d/g)].map((x) => x.index!)), m.index);
      if (!/místní\s+koeficient/i.test(cl) && /(?:jímž|jimiž|kterým|kterými)\s+se\s+násobí|násobí\s+(?:základní\s+)?sazb/i.test(cl)) {
        res.varovani.push(`Koeficient ${m[1]} pro k. ú. ${ku.join(', ')} násobí sazbu daně (koeficient velikosti / § 6 po k. ú.) – pro výhled se nepoužije.`);
        continue;
      }
      for (const n of ku) (res.katastralniUzemi ??= {})[n] = k;
      continue;
    }
    if (/násobí\s+základní\s+sazba/i.test(okno) && /§\s*11\s+odst\.\s*1\s+písm\.\s*b\)/i.test(okno)) {
      res.varovani.push(`Koeficient ${m[1]} pro stavby podle § 11 odst. 1 písm. b)–d) ve znění zákona před 2024 – pro výhled se nepoužije.`);
      continue;
    }
    if (/pro\s*(?:obec|(?:statutární\s+)?město|městys)\b/i.test(bl) && /místní koeficient/i.test(okno)) {
      res.obec = k;
      continue;
    }
    if (/místní koeficient pro obec|na\s+území\s+(?:celé\s+)?obce/i.test(okno) && /místní koeficient/i.test(okno)) {
      res.obec = k;
      continue;
    }
    if (/jednotliv\S*\s+katastrální/i.test(okno) && lokalni) {
      res.varovani.push(`Koeficient ${m[1]} pro katastrální území, které se nepodařilo určit – nepoužit, zkontrolujte ručně.`);
      continue;
    }
    if (/katastrální(?:m|ho)?\s+území/i.test(okno) && lokalni) {
      res.varovani.push(`Koeficient ${m[1]} pro katastrální území – u obce s více k. ú. zkontrolujte ručně; použit jako koeficient pro obec.`);
      res.obec ??= k;
      continue;
    }
    // Záložně podle názvů skupin
    const podleNazvu = NAZVY.filter(([re]) => re.test(okno)).map(([, id]) => id);
    if (lokalni && podleNazvu.length) {
      for (const id of podleNazvu) res.skupiny[id] = k;
      res.varovani.push(`Skupiny ${podleNazvu.join(', ')} rozpoznány jen podle názvu – zkontrolujte.`);
      continue;
    }
    res.varovani.push(`Nerozpoznaný koeficient ${m[1]} – zkontrolujte ručně.`);
  }
  if (res.katastralniUzemi) {
    const hodnoty = new Set(Object.values(res.katastralniUzemi));
    if (hodnoty.size > 1 || Object.keys(res.katastralniUzemi).length > 1) res.varovani.push(`Různé koeficienty pro katastrální území (${Object.entries(res.katastralniUzemi).map(([n, k]) => `${n} ${String(k).replace('.', ',')}`).join(', ')}) – použit koeficient k. ú. se jménem obce (není-li uvedeno, žádný); zkontrolujte.`);
  }
  return res;
}

/** Koeficient pro obec z koeficientů katastrálních území: k. ú. stejného jména jako obec, jinak nejvyšší. */
/**
 * Koeficient pro obec z koeficientů katastrálních území: k. ú. stejného jména jako obec. Když hlavní k. ú.
 * ve vyhlášce není (koeficient jen pro okrajová k. ú.), na celou obec se nepoužije (null).
 */
export function koeficientKu(ku: Record<string, number>, nazevObce?: string): number | null {
  const n = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^(?:c\.\s*\d+\s*)?(?:obce|mesta|mestyse)\s+/, '').trim();
  const hodnoty = [...new Set(Object.values(ku))];
  if (!nazevObce) return Object.keys(ku).length === 1 || hodnoty.length === 1 ? hodnoty[0] : null;
  // Hlavní k. ú.: stejné jméno, nebo jméno obce s přívlastkem („Bor u Tachova“, „Znojmo-Město“).
  const hlavni = Object.entries(ku).find(([nazev]) => n(nazev) === n(nazevObce) || n(nazev).startsWith(n(nazevObce) + ' ') || n(nazev) === n(nazevObce) + '-mesto');
  if (hlavni) return hlavni[1];
  // Hlavní k. ú. není jmenované, ale všechna uvedená mají stejný koeficient (např. „č. 791504 města Zbiroh“).
  return Object.keys(ku).some((x) => n(x).includes(n(nazevObce))) && hodnoty.length === 1 ? hodnoty[0] : null;
}

export interface OzvPredpis {
  cislo: string;
  nazev: string;
  url: string;
  ucinnostOd: string; // ISO
  /** Datum zveřejnění ve Sbírce (ISO). U předpisů vydaných před jejím spuštěním (2021) je pozdější než účinnost. */
  zverejneno?: string;
  /** Stav ve Sbírce, např. „Platné“, „Zrušeno k 01.01.2025“, „Bude zrušeno k …“. */
  platnost?: string;
  soubor: string | null;
  koeficienty: OzvKoeficienty | null;
}

/** Vyhlášky platné k 1. 1. daného roku (účinné a nezrušené pozdější účinnou vyhláškou). */
/**
 * První rok, pro který se koeficienty vyhlášky použijí (§ 16a zákona č. 338/1992 Sb.): vyhláška se použije
 * pro rok Y, byla-li vyhlášena nejpozději 1. 10. roku Y−1 a nabyla-li účinnosti nejpozději 1. 1. roku Y.
 * Bez data vyhlášení (a u předpisů z doby před Sbírkou, vložených do ní dodatečně) podle účinnosti:
 * k 1. 1. → týž rok, nejpozději 1. 10. → následující rok, později → rok po něm.
 */
export function odRoku(p: Pick<OzvPredpis, 'ucinnostOd' | 'zverejneno'>): number {
  const u = p.ucinnostOd;
  const r = Number(u.slice(0, 4));
  const md = u.slice(5);
  const z = p.zverejneno;
  if (!z || z > u || u < '2021-01-01') return md === '01-01' ? r : md <= '10-01' ? r + 1 : r + 2;
  const podleUcinnosti = md === '01-01' ? r : r + 1;
  const rz = Number(z.slice(0, 4));
  const den = new Date(Date.UTC(rz, 9, 1)).getUTCDay(); // 1. 10. v sobotu/neděli → lhůta do pondělí
  const lhuta = `10-0${den === 6 ? 3 : den === 0 ? 2 : 1}`;
  const podleVyhlaseni = rz + (z.slice(5) <= lhuta ? 1 : 2);
  return Math.max(podleUcinnosti, podleVyhlaseni);
}

/** Datum ze stavu ve Sbírce „Zrušeno k DD.MM.RRRR“ (ISO), jinak null. */
function datumZruseni(p: OzvPredpis): string | null {
  const m = /^(?:bude\s+)?zrušeno k (\d{2})\.(\d{2})\.(\d{4})/i.exec(p.platnost ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * První rok, kdy už zrušená vyhláška neplatí: podle vyhlášky, která ji ruší (účinné k datu zrušení nebo
 * ji jmenuje), jinak podle data zrušení jako účinnosti.
 */
function zrusenaOdRoku(p: OzvPredpis, predpisy: OzvPredpis[]): number | null {
  const d = datumZruseni(p);
  if (!d) return null;
  const rusici = predpisy.filter((q) => q !== p && (q.ucinnostOd === d || q.koeficienty?.zrusuje.includes(p.cislo)) && q.ucinnostOd <= d && !nikdyNeplatila(q));
  if (rusici.length) return Math.min(...rusici.map(odRoku));
  // Bez rušící vyhlášky: zrušení k datu d se projeví jako změna koeficientu – nejdřív od roku, kdy by
  // platila vyhláška účinná k d (§ 12: vyhlášená do 1. 10. předchozího roku).
  return odRoku({ ucinnostOd: d });
}

/** Zrušená dřív, než nabyla účinnosti (nebo k témuž dni) – nikdy neplatila. */
const nikdyNeplatila = (p: OzvPredpis) => { const d = datumZruseni(p); return d != null && d <= p.ucinnostOd; };

/** První rok podle účinnosti (bez ohledu na datum vyhlášení). */
const odRokuPodleUcinnosti = (p: OzvPredpis) => odRoku({ ucinnostOd: p.ucinnostOd });

/** Vyhláška jen ruší jinou (název „kterou se zrušuje …“ bez stanovení koeficientů). */
const jenRusi = (p: OzvPredpis) =>
  /ruš/i.test(p.nazev) && !/stanov|úprav|použití/i.test(p.nazev.replace(/(?:kterou\s+se\s+z?ruš\S*|o\s+zrušení|zrušovací)[\s\S]*$/i, ''));

/**
 * Vyhláška o koeficientech, jejíž koeficienty neznáme: text nejde přečíst, nebo je čitelný, ale nenašla
 * se v něm žádná hodnota (např. výčet „…3,0“ bez slova koeficient). Patří sem i vyhláška, která jen ruší
 * předchozí: Monitor ukazuje, že po pozdě vyhlášeném zrušení (Úherce, Blatnice 2024) se dál vybírá daň
 * s původním koeficientem – výpočet proto drží dosavadní koeficienty. Vyhlášky o osvobození se nepočítají.
 */
function necitelna(p: OzvPredpis): boolean {
  if (/osvoboz|poplat/i.test(p.nazev) && !/koeficient/i.test(p.nazev)) return false;
  const k = p.koeficienty;
  if (!k) return true;
  // Včas vyhlášené zrušení (Kostelec 2024: Monitor −24 %) platí; pozdě vyhlášené (Úherce, Blatnice) ne.
  if (jenRusi(p) && k.zrusuje.length && odRoku(p) === odRokuPodleUcinnosti(p)) return false;
  const hodnoty = k.obec != null || k.koefVelikosti != null || !!k.velikostOKategorii || Object.keys(k.skupiny).length > 0 || Object.keys(k.katastralniUzemi ?? {}).length > 0;
  return !hodnoty;
}

/**
 * Nečitelná vyhláška, která v daném roce platí jako poslední (žádná čitelná od stejného nebo pozdějšího
 * roku) – pak se drží koeficienty z roku před ní. Nečitelná vyhláška zrušená dřív, než začala platit, se
 * nepočítá.
 */
function posledniNecitelna(predpisy: OzvPredpis[], rok: number): OzvPredpis | undefined {
  const plati = predpisy.filter((p) => odRoku(p) <= rok && !nikdyNeplatila(p) && !((zrusenaOdRoku(p, predpisy) ?? Infinity) <= Math.max(odRoku(p), rok)));
  const nec = plati.filter(necitelna).sort((a, b) => odRoku(b) - odRoku(a))[0];
  if (!nec) return undefined;
  return plati.some((p) => !necitelna(p) && odRoku(p) >= odRoku(nec)) ? undefined : nec;
}

/**
 * Rok bez známé vyhlášky, po němž přijde vyhláška, která ruší neznámou (chybí ve Sbírce, nebo nejde
 * přečíst) – předchozí koeficienty neznáme a nejpravděpodobnější je, že byly stejné jako v nové
 * (Monitor: u ~80 % obcí žádný skok). Vrátí tu vyhlášku, jinak undefined.
 */
function nahrazujeNeznamou(predpisy: OzvPredpis[], rok: number): OzvPredpis | undefined {
  if (platneKRoku(predpisy, rok).length) return undefined;
  const znama = (c: string) => predpisy.some((p) => p.cislo === c && !necitelna(p));
  const nahr = predpisy
    .filter((q) => odRoku(q) > rok && q.koeficienty && !necitelna(q) && !nikdyNeplatila(q) && !jenRusi(q) && platneKRoku(predpisy, odRoku(q)).includes(q))
    .filter((q) => q.koeficienty!.zrusuje.some((c) => !znama(c)) || predpisy.some((p) => necitelna(p) && odRoku(p) < odRoku(q)))
    .sort((a, b) => odRoku(a) - odRoku(b))[0];
  // Mezi rokem a tou vyhláškou platí jiná (čitelná) vyhláška – stav před ní je známý, nic se nedoplňuje.
  if (nahr && predpisy.some((p) => p !== nahr && odRoku(p) > rok && odRoku(p) < odRoku(nahr) && p.koeficienty && !necitelna(p) && !nikdyNeplatila(p))) return undefined;
  return nahr;
}

export function platneKRoku(predpisy: OzvPredpis[], rok: number): OzvPredpis[] {
  // Zrušená podle Sbírky („Zrušeno k DD.MM.RRRR“) neplatí od roku, kdy začne platit rušící vyhláška.
  const zrusena = (p: OzvPredpis) => (zrusenaOdRoku(p, predpisy) ?? Infinity) <= rok;
  const ucinne = predpisy.filter((p) => odRoku(p) <= rok && p.koeficienty && !necitelna(p) && !nikdyNeplatila(p) && !zrusena(p));
  // Vlastní číslo (např. „Příloha k vyhlášce č. 14/2019“) vyhlášku neruší.
  const zrusene = new Set(ucinne.flatMap((p) => p.koeficienty!.zrusuje.filter((c) => c !== p.cislo)));
  return ucinne.filter((p) => !zrusene.has(p.cislo));
}

/**
 * Rok, jehož platné vyhlášky určují koeficienty roku `rok`: platí-li nečitelná vyhláška, rok před ní
 * (drží se dosavadní koeficienty); je-li předchozí stav neznámý, rok vyhlášky, která ho nahradila.
 * Každý rok se navštíví nejvýš jednou (pojistka proti zacyklení).
 */
function rokKoeficientu(predpisy: OzvPredpis[], rok: number, doplnit = true): number {
  const navstiveno = new Set<number>();
  let y = rok;
  while (!navstiveno.has(y)) {
    navstiveno.add(y);
    const nec = posledniNecitelna(predpisy, y);
    if (nec) { y = odRoku(nec) - 1; continue; }
    const nahr = doplnit ? nahrazujeNeznamou(predpisy, y) : undefined;
    if (nahr) { y = odRoku(nahr); continue; }
    return y;
  }
  return y;
}

/**
 * Koeficienty obce z registru Finanční správy (portál MOJE daně) po letech od–do: koeficient pro obec,
 * pro k. ú., pro skupiny (od 2025) a dřívější koeficient 1,5 (§ 11 odst. 3 písm. b, do 2024). Registr
 * obsahuje i vyhlášky, které ve Sbírce právních předpisů ÚSC chybějí. Rok bez záznamu = koeficient 1,0.
 */
export interface FsKoeficienty {
  od: number;
  do: number;
  roky: Record<string, { o?: number; ku?: Record<string, number>; sk?: Record<string, number>; k15?: string[]; parcely?: boolean } | undefined>;
}

/** Skupiny, na které se koeficient pro obec / k. ú. nevztahuje: do 2024 pozemky § 5 odst. 1 (zemědělské, lesy), od 2025 § 12ab odst. 6. */
const bezKoeficientuObce = (rok: number) => (rok <= 2024 ? ['po_a', 'po_b', 'po_c'] : BEZ_KOEFICIENTU_OBCE);

/**
 * Hodnota pro hlavní k. ú. obce v registru Finanční správy (registr uvádí k. ú. jen jako výjimky z hodnoty
 * pro obec): stejné jméno, „<obec>-Město“ nebo „<obec> u/nad/pod/v/na …“. Jinak undefined.
 */
export function kuHlavni(ku: Record<string, number> | undefined, nazevObce?: string): number | undefined {
  if (!ku || !nazevObce) return undefined;
  const n = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s*-\s*/g, '-').trim();
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Jméno obce i jeho části se spojovníkem („Frýdek-Místek“ → Frýdek, Místek).
  const jmena = [n(nazevObce), ...n(nazevObce).split('-').filter((x) => x.length > 2)];
  const hlavni = (x: string) =>
    jmena.some((o) => x === o || x === o + '-mesto' || new RegExp(`^${esc(o)} (?:i|ii|iii|iv)$`).test(x) || new RegExp(`^${esc(o)} (?:u|nad|pod|v|ve|na|pri) `).test(x));
  const hodnoty = Object.entries(ku).filter(([k]) => hlavni(n(k))).map(([, v]) => v).sort((a, b) => a - b);
  return hodnoty.length ? hodnoty[hodnoty.length >> 1] : undefined;
}

/** Koeficient skupiny podle registru Finanční správy v roce (mimo jeho roky nejbližší rok). */
function fsKoef(fs: FsKoeficienty, rok: number, id: string, nazevObce?: string): number {
  const y = Math.max(fs.od, Math.min(fs.do, rok));
  const x = fs.roky[String(y)];
  let k = 1;
  if (x?.sk?.[id] != null) k = x.sk[id];
  else if (!bezKoeficientuObce(y).includes(id)) k = kuHlavni(x?.ku, nazevObce) ?? x?.o ?? 1;
  return x?.k15?.includes(id) ? k * 1.5 : k;
}

const SKUPINY_VSE = [...SKUPINY_STAVBY, ...SKUPINY_POZEMKY];
const vysvetlenoCache = new WeakMap<OzvPredpis[], WeakMap<FsKoeficienty, Map<string, boolean>>>();
/** Popisují vyhlášky ve Sbírce stav posledního roku registru (všechny skupiny stejně)? */
function vysvetleno(predpisy: OzvPredpis[], fs: FsKoeficienty, nazevObce?: string): boolean {
  let podleFs = vysvetlenoCache.get(predpisy);
  if (!podleFs) vysvetlenoCache.set(predpisy, (podleFs = new WeakMap()));
  let podleNazvu = podleFs.get(fs);
  if (!podleNazvu) podleFs.set(fs, (podleNazvu = new Map()));
  let v = podleNazvu.get(nazevObce ?? '');
  if (v === undefined) {
    const y = rokKoeficientu(predpisy, fs.do, false);
    v = SKUPINY_VSE.every((id) => Math.abs(zVyhlasek(predpisy, y, id, nazevObce) - fsKoef(fs, fs.do, id, nazevObce)) < 1e-9);
    podleNazvu.set(nazevObce ?? '', v);
  }
  return v;
}

/**
 * Místní koeficient skupiny v roce (výchozí 1,0). S registrem Finanční správy: v jeho letech podle něj,
 * později podle vyhlášek ve Sbírce. Nepopisují-li vyhlášky stav posledního roku registru (vyhláška mimo
 * Sbírku, nečitelná), platí registr, dokud nezačne platit nová vyhláška; nová vyhláška jen pro některé
 * skupiny, která nic neruší, mění jen ty skupiny. Bez registru jen podle vyhlášek (neznámá předchozí
 * vyhláška se doplní podle nové).
 */
export function koeficientSkupiny(predpisy: OzvPredpis[], rok: number, id: string, nazevObce?: string, fs?: FsKoeficienty): number {
  // Před prvním rokem registru (u obce popsané v registru část let jen výčtem parcel) platí vyhlášky.
  if (!fs || rok < fs.od) return zVyhlasek(predpisy, rokKoeficientu(predpisy, rok), id, nazevObce);
  if (rok <= fs.do) return fsKoef(fs, rok, id, nazevObce);
  // Platí-li ještě nečitelná vyhláška z doby registru, její koeficient registr zná (stav posledního roku).
  const y = rokKoeficientu(predpisy, rok, false);
  if (y <= fs.do) return fsKoef(fs, fs.do, id, nazevObce);
  if (vysvetleno(predpisy, fs, nazevObce)) return zVyhlasek(predpisy, y, id, nazevObce);
  const nove = platneKRoku(predpisy, y).filter((p) => odRoku(p) > fs.do);
  if (!nove.length) return fsKoef(fs, fs.do, id, nazevObce);
  const celkova = nove.some((p) => p.koeficienty!.obec != null || Object.keys(p.koeficienty!.katastralniUzemi ?? {}).length || p.koeficienty!.zrusuje.length);
  if (celkova) return zVyhlasek(predpisy, y, id, nazevObce);
  const sk = nove.map((p) => p.koeficienty!.skupiny[id]).filter((x): x is number => x != null).pop();
  return sk ?? fsKoef(fs, fs.do, id, nazevObce);
}

/** Koeficient skupiny podle vyhlášek platných v roce `rok` (už po posunu přes nečitelné vyhlášky). */
function zVyhlasek(predpisy: OzvPredpis[], rok: number, id: string, nazevObce?: string): number {
  const platne = platneKRoku(predpisy, rok).sort((a, b) => odRoku(a) - odRoku(b) || a.ucinnostOd.localeCompare(b.ucinnostOd));
  let skupina: number | null = null;
  let obec: number | null = null;
  for (const p of platne) {
    const k = p.koeficienty!;
    if (k.skupiny[id] != null) skupina = k.skupiny[id];
    if (k.obec != null) obec = k.obec;
    else if (k.katastralniUzemi && Object.keys(k.katastralniUzemi).length) obec = koeficientKu(k.katastralniUzemi, nazevObce) ?? obec;
  }
  if (skupina != null) return skupina; // § 12 odst. 5 – koeficient skupiny má přednost
  if (obec != null && !bezKoeficientuObce(rok).includes(id)) return obec;
  return 1.0;
}

/** Kategorie koeficientu velikosti obce (§ 11 odst. 4; 4,5 lze zvýšit na 5,0 – § 11 odst. 5). */
const KATEGORIE_VELIKOSTI = [1.0, 1.4, 1.6, 2.0, 2.5, 3.5, 4.5, 5.0];

export function koeficientVelikosti(predpisy: OzvPredpis[], rok: number, zakonny?: number): number | null {
  let k: number | null = null;
  for (const p of platneKRoku(predpisy, rokKoeficientu(predpisy, rok)).sort((a, b) => odRoku(a) - odRoku(b) || a.ucinnostOd.localeCompare(b.ucinnostOd))) {
    // Jen platné kategorie (§ 11 odst. 4); jiná hodnota je chyba čtení (např. 1,5 z § 11 odst. 1 písm. b–d).
    const kv = p.koeficienty!.koefVelikosti;
    if (kv != null && KATEGORIE_VELIKOSTI.includes(kv) && (zakonny == null || kv >= zakonny)) k = kv;
    else if (p.koeficienty!.velikostOKategorii && zakonny != null) {
      const i = KATEGORIE_VELIKOSTI.indexOf(zakonny);
      k = i >= 0 && i < KATEGORIE_VELIKOSTI.length - 1 ? KATEGORIE_VELIKOSTI[i + 1] : zakonny;
    }
  }
  return k;
}
