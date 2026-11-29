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
  koefVelikosti: number | null; // § 11 odst. 5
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

// Záložní rozpoznání skupin podle názvu (když vyhláška neuvádí § 10a / § 5a).
const NAZVY: [RegExp, string][] = [
  [/obytných budov/i, 'st_a'], [/rekreačních budov/i, 'st_b'], [/garáží/i, 'st_c'],
  [/zemědělské prvovýrobě/i, 'st_d'], [/průmyslu, stavebnictví/i, 'st_e'], [/ostatní druhy podnikání|ostatních druhů podnikání/i, 'st_f'],
  [/ostatních zdanitelných staveb/i, 'st_g'], [/ostatních zdanitelných jednotek/i, 'st_h'],
  [/stavebních pozemků/i, 'po_f'], [/lesních pozemků/i, 'po_c'], [/ostatních zpevněných ploch/i, 'po_e'],
  [/zastavěných ploch a nádvoří/i, 'po_j'], [/vybraných ostatních ploch/i, 'po_i'], [/jiných ploch/i, 'po_h'],
];

export function parseOzv(text: string): OzvKoeficienty {
  const t = text.replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ');
  const res: OzvKoeficienty = { koefVelikosti: null, obec: null, skupiny: {}, zrusuje: [], varovani: [] };

  // Zrušované vyhlášky
  for (const m of t.matchAll(/zruš[\s\S]{0,250}?č\.\s*(\d+\/\d{4})/gi)) res.zrusuje.push(m[1]);
  res.zrusuje = [...new Set(res.zrusuje)];

  if (/opatřením obecné povahy|vymezené nemovité věci/i.test(t)) res.varovani.push('Vyhláška zmiňuje koeficient pro vymezené nemovité věci (OOP) – ten parser nezpracovává.');

  const matches = [...t.matchAll(/ve\s+výši\s+(\d+(?:,\d+)?)/g)];
  if (!matches.length) res.varovani.push('V textu není žádné „ve výši …“ – koeficienty zadejte ručně.');
  let from = 0;
  for (const m of matches) {
    const okno = t.slice(from, m.index);
    from = m.index! + m[0].length;
    const k = num(m[1]);
    // Okno od posledního článku/odstavce (nečíst preambuli k dalším koeficientům).
    const st = odkazy(okno, '10a').map((l) => 'st_' + l);
    const po = odkazy(okno, '5a').map((l) => 'po_' + l);
    const lokalni = /místní koeficient/i.test(okno) || st.length + po.length > 0;
    if (st.length || po.length) {
      for (const id of [...st, ...po]) res.skupiny[id] = k;
      if (k < 0.5 || k > 5) res.varovani.push(`Koeficient ${m[1]} je mimo rozsah 0,5–5,0.`);
      continue;
    }
    const velikost =
      /§\s*11\s+odst\.\s*5|o\s+jednu\s+kategorii|§\s*11\s+odst\.\s*4/i.test(okno) ||
      (/násobí\s+základní\s+sazba/i.test(okno) && /§\s*11\s+odst\.\s*1\s+písm\.\s*a\)/i.test(okno)); // znění před 2024 (§ 11 odst. 3)
    if (velikost && !/místní koeficient pro obec/i.test(okno)) {
      res.koefVelikosti = k;
      continue;
    }
    if (/násobí\s+základní\s+sazba/i.test(okno) && /§\s*11\s+odst\.\s*1\s+písm\.\s*b\)/i.test(okno)) {
      res.varovani.push(`Koeficient ${m[1]} pro stavby podle § 11 odst. 1 písm. b)–d) ve znění zákona před 2024 – pro výhled se nepoužije.`);
      continue;
    }
    if (/místní koeficient pro obec|na\s+území\s+(?:celé\s+)?obce/i.test(okno) && /místní koeficient/i.test(okno)) {
      res.obec = k;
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
    res.varovani.push(`Nerozpoznaný koeficient „ve výši ${m[1]}“ – zkontrolujte ručně.`);
  }
  return res;
}

export interface OzvPredpis {
  cislo: string;
  nazev: string;
  url: string;
  ucinnostOd: string; // ISO
  soubor: string | null;
  koeficienty: OzvKoeficienty | null;
}

/** Vyhlášky platné k 1. 1. daného roku (účinné a nezrušené pozdější účinnou vyhláškou). */
export function platneKRoku(predpisy: OzvPredpis[], rok: number): OzvPredpis[] {
  const den = `${rok}-01-01`;
  const ucinne = predpisy.filter((p) => p.ucinnostOd <= den && p.koeficienty);
  const zrusene = new Set(ucinne.flatMap((p) => p.koeficienty!.zrusuje));
  return ucinne.filter((p) => !zrusene.has(p.cislo));
}

/** Místní koeficient skupiny v roce podle platných vyhlášek (výchozí 1,0). */
export function koeficientSkupiny(predpisy: OzvPredpis[], rok: number, id: string): number {
  const platne = platneKRoku(predpisy, rok).sort((a, b) => a.ucinnostOd.localeCompare(b.ucinnostOd));
  let skupina: number | null = null;
  let obec: number | null = null;
  for (const p of platne) {
    const k = p.koeficienty!;
    if (k.skupiny[id] != null) skupina = k.skupiny[id];
    if (k.obec != null) obec = k.obec;
  }
  if (skupina != null) return skupina; // § 12 odst. 5 – koeficient skupiny má přednost
  if (obec != null && !BEZ_KOEFICIENTU_OBCE.includes(id)) return obec;
  return 1.0;
}

export function koeficientVelikosti(predpisy: OzvPredpis[], rok: number): number | null {
  let k: number | null = null;
  for (const p of platneKRoku(predpisy, rok).sort((a, b) => a.ucinnostOd.localeCompare(b.ucinnostOd))) {
    if (p.koeficienty!.koefVelikosti != null) k = p.koeficienty!.koefVelikosti;
  }
  return k;
}
