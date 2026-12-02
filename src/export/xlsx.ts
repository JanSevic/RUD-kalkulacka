// Export do Excelu se vzorci. Struktura vychází z referenčního kalkulacka_RUD.xlsx.
// Každá buňka se vzorcem dostane i hodnotu spočtenou jádrem (soubor se otevře s čísly i bez
// přepočtu). Test tests/export-libreoffice.test.ts soubor přepočte v LibreOffice a ověří,
// že vzorce dávají totéž co jádro.
import { sdileneSkutecnost, vahyPro } from '../core/rud';
import { druhCasti, dluhNezadan, mestaGen, popisZdroje } from '../core/mc';
import { kvDomuPomer, parametryDomu, velikostPomer } from '../core/dnv';
import ExcelJS from 'exceljs';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import type { Vysledek } from '../core/vyhled';
import { carry, input, range } from '../core/util';
import { DOBIHAJICI, SPLATKY_DLOUHODOBE } from '../core/rozpocet';
import { JEDNOTKY, POZNAMKA_SKLADBA, RADKY_VYKAZU, zaokrouhlenyVykaz, type Jednotka, type KlicRadku } from '../core/vykaz';

type Val = number | string | null | undefined;
interface FormulaVal { f: string; v: Val }

const F = 'Arial';
const font = { name: F, size: 10 };
const fBold = { ...font, bold: true };
const fTitle = { name: F, size: 14, bold: true };
const fH2 = { name: F, size: 11, bold: true };
const fBlue = { ...font, color: { argb: 'FF0000FF' } };
const fLink = { ...font, color: { argb: 'FF008000' } };
const fNote = { name: F, size: 9, italic: true, color: { argb: 'FF555555' } };
const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });
const FILL_IN = fill('FFFFFF00');
const FILL_DATA = fill('FFF2F2F2');
const FILL_HEAD = fill('FFD9E1F2');
const FILL_SEC = fill('FFEDEDED');

const KC = '#,##0;-#,##0;"-"';
const MLD = '#,##0.0';
const PCT = '0.00%';
const PCT6 = '0.000000%';

export const col = (n: number): string => {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

export interface ExportVysledek {
  buffer: ArrayBuffer;
  /** Očekávané hodnoty buněk se vzorcem ("List!A1" → hodnota z jádra) pro test v LibreOffice. */
  ocekavane: Record<string, number | string>;
}

class Builder {
  wb = new ExcelJS.Workbook();
  ocekavane: Record<string, number | string> = {};
  constructor(private cacheHodnoty: boolean) {
    this.wb.creator = 'Střednědobý výhled obce';
    this.wb.calcProperties.fullCalcOnLoad = true;
  }
  sheet(name: string, widths: Record<string, number>) {
    const ws = this.wb.getWorksheet(name) ?? this.wb.addWorksheet(name);
    for (const [k, w] of Object.entries(widths)) ws.getColumn(k).width = w;
    return ws;
  }
  put(ws: ExcelJS.Worksheet, ref: string, v: Val | FormulaVal, o: { font?: any; fmt?: string; fill?: any; note?: string; wrap?: boolean } = {}) {
    const c = ws.getCell(ref);
    if (v != null && typeof v === 'object') {
      const res = typeof v.v === 'number' && !Number.isFinite(v.v) ? undefined : v.v ?? undefined;
      c.value = { formula: v.f.replace(/^=/, ''), result: this.cacheHodnoty ? (res as any) : undefined } as any;
      if (res != null) this.ocekavane[`${ws.name}!${ref}`] = res as number | string;
    } else if (v != null) {
      c.value = v as any;
    }
    c.font = o.font ?? font;
    if (o.fmt) c.numFmt = o.fmt;
    if (o.fill) c.fill = o.fill;
    if (o.note) c.note = o.note;
    if (o.wrap) c.alignment = { wrapText: true, vertical: 'top' };
    return c;
  }
  inp(ws: ExcelJS.Worksheet, ref: string, v: Val, fmt?: string, note?: string) {
    return this.put(ws, ref, v, { font: fBlue, fmt, fill: FILL_IN, note });
  }
  dat(ws: ExcelJS.Worksheet, ref: string, v: Val | FormulaVal, fmt?: string, note?: string) {
    return this.put(ws, ref, v, { font: fBlue, fmt, fill: FILL_DATA, note });
  }
  note(ws: ExcelJS.Worksheet, ref: string, text: string) {
    return this.put(ws, ref, text, { font: fNote });
  }
  section(ws: ExcelJS.Worksheet, row: number, text: string, last = 12) {
    this.put(ws, `A${row}`, text, { font: fH2 });
    for (let c = 1; c <= last; c++) ws.getCell(row, c).fill = FILL_SEC;
  }
  header(ws: ExcelJS.Worksheet, row: number, cols: [string, string][], label = 'Položka', unit = 'Jednotka') {
    this.put(ws, `A${row}`, label, { font: fBold, fill: FILL_HEAD });
    this.put(ws, `B${row}`, unit, { font: fBold, fill: FILL_HEAD });
    for (const [c, t] of cols) {
      const cell = this.put(ws, `${c}${row}`, t, { font: fBold, fill: FILL_HEAD });
      cell.alignment = { horizontal: 'center' };
    }
  }
  list(ws: ExcelJS.Worksheet, ref: string, values: string) {
    ws.getCell(ref).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${values}"`] };
  }
}

const ano = (b: boolean) => (b ? 'ANO' : 'NE');

export async function vytvorExcel(sp: SpolecnaData, obec: ObecData, v: Vstupy, r: Vysledek, opt: { cacheHodnoty?: boolean } = {}): Promise<ExportVysledek> {
  const b = new Builder(opt.cacheHodnoty ?? true);
  const { zakon: z, predikce: p, makro: mk } = sp;
  // Městská část: sdílené daně (list Vysledek) se počítají za město – z jeho Monitoru; rozpočet je části.
  const mc = obec.mc;
  const monitorRud = mc ? mc.mestoMonitor : obec.monitor;
  const sdileneHist = (y: number) => (mc ? sdileneSkutecnost(mc.mestoMonitor.obdobi[`${y}-12`] ?? { p: {} }) : r.rozpocet.historieTrid[y]?.sdilene);
  const B = r.rud.vychoziRok;
  const H = v.horizont;
  const roky = range(B, H); // sdílené daně a vstupy: od roku výchozí vyhlášky
  // První rok výhledu: od února do srpna o rok dál než vyhláška (Monitor už má celý loňský rok).
  const PR = r.prvniRok;
  const rokyV = range(PR, H);
  const Y0 = 2022;
  const lastMF0 = Math.max(...Object.keys(sp.predikce.roky).map(Number));
  const lastMakro0 = Math.max(...Object.keys(sp.makro.mzdy).map(Number));
  // List Zakon_a_data sahá aspoň do posledního roku predikce (vzorce na něj odkazují).
  const ZY = range(Y0, Math.max(H, lastMF0, lastMakro0));
  const ZC = (y: number) => col(3 + y - Y0); // Zakon_a_data: C = 2022
  const YC = (y: number) => col(4 + y - (B - 1)); // ostatní listy: D = B−1, E = B
  const vv = obec.vyhlasky[B];
  const vo = vv.obec;
  const Z = 'Zakon_a_data';
  const V = 'Vstupy';
  const R = 'Vysledek';
  const O = 'Overeni';
  const D = 'DNV_detail';
  const P = 'Polozky';
  const RZ = 'Rozpocet';
  const lastMF = Math.max(...Object.keys(p.roky).map(Number));
  const lastMakro = Math.max(...Object.keys(mk.mzdy).map(Number));
  const rudY = (y: number) => r.rud.roky.find((x) => x.rok === y)!;
  const yearCols = (fn: (y: number) => string) => roky.map((y) => [fn(y), String(y)] as [string, string]);

  // Listy v konečném pořadí (obsah se plní níže).
  for (const nm of ['Navod', V, R, RZ, 'Vyhled', O, ...(obec.dnv ? [D] : []), P, Z]) b.sheet(nm, {});

  // =================================================================== Návod
  const wsN = b.sheet('Navod', { A: 3, B: 118 });
  b.put(wsN, 'B1', `Střednědobý výhled obce: ${obec.nazev}`, { font: fTitle });
  b.put(wsN, 'B2', `Vytvořeno ${new Date().toLocaleDateString('cs-CZ')} na webu „Střednědobý výhled obce“. Vzorce odpovídají výpočtu na webu.`, { font: fNote });
  const lines: [string, string][] = [
    ['h', 'Jak sešit používat'],
    ['in', 'Žluté buňky (list Vstupy, DNV_detail, Polozky) může obec měnit – vše ostatní se přepočítá.'],
    ['data', 'Šedé buňky jsou převzaté ze zákona, vyhlášky MF, predikce MF, ČSÚ a Monitoru státní pokladny. Mění se jen s novými daty.'],
    ['t', 'Výsledek: list Vysledek (sdílené daně a daň z nemovitých věcí), Rozpocet (rozpočtový výkaz se vzorci), Vyhled (výkaz pro zastupitelstvo, zaokrouhlený).'],
    ['t', ''],
    ['h', 'Jak se počítá'],
    ['t', 'Sdílené daně = celostátní výnos (predikce MF) × podíl obcí × procento obce × zpřesnění podle skutečnosti minulých let (list Overeni).'],
    ['t', 'Procento obce se do budoucna přepočítává vzorcem zákona (výměra, obyvatelé, děti a žáci, postupné přechody) relativně k poslední vyhlášce.'],
    ['t', 'Zářijová vyhláška MF se uplatní zpětně od 1. 1., proto určuje příjem celého roku. Zvýšení +10 dětí (NV 427/2025 § 2) končí vyhláškou 2026.'],
    ['t', 'Daň z nemovitých věcí: výnos výchozího roku × změna místních koeficientů a inflačního koeficientu (§ 11f) po skupinách + nové domy.'],
    ['t', 'Inflační koeficient: index cen za květen předchozího roku / květen 2023, dolů na 0,1; zemědělské pozemky vždy 1,0.'],
    ['t', 'Ostatní příjmy a výdaje: hodnota posledního roku, u vybraných položek medián; ostatní daňové a nedaňové příjmy a běžné výdaje rostou s inflací (platy s mzdami), běžné výdaje navíc o korekci (Vstupy C27), kapitálové příjmy a transfery zůstávají.'],
    ['t', 'Splátky úvěrů: vyšší z mediánu splátek posledních 3 let a 5 % úvěrů na začátku roku; jiné dlouhodobé závazky z rozvahy se nesplácejí.'],
    ['t', 'Změna stavu prostředků na účtech (8115) vyrovnává výkaz: přebytek se uloží, schodek se kryje ze zůstatku nejvýš do jeho výše. Rozdíl má být 0.'],
    ['t', '' + POZNAMKA_SKLADBA + ''],
    ['t', ''],
    ['h', 'Zdroje'],
    ...[...z.zdroj, ...p.zdroj, p.windfallZdroj, ...mk.zdroj, mk.cpiKvetenZdroj, obec.monitor.zdroj, ...(obec.dnv?.zdroj ?? [])].map(
      (s) => ['t', `${s.nazev}${s.datum ? ` (${datumCz(s.datum)})` : ''}${s.url ? ` – ${s.url}` : ''}`] as [string, string],
    ),
    ['t', 'Data Monitoru: zdroj dat MF ČR, podmínky užití https://monitor.statnipokladna.gov.cz/datovy-katalog/licence. MF tento sešit nevydává ani nepodporuje.'],
  ];
  lines.forEach(([k, t], i) => {
    const ref = `B${4 + i}`;
    if (k === 'h') b.put(wsN, ref, t, { font: fH2 });
    else if (k === 'in') b.put(wsN, ref, t, { font: fBlue, fill: FILL_IN });
    else if (k === 'data') b.put(wsN, ref, t, { font: fBlue, fill: FILL_DATA });
    else b.put(wsN, ref, t);
  });

  // =================================================================== Zákon a data
  const wsZ = b.sheet(Z, { A: 62, B: 9, ...Object.fromEntries(ZY.map((y) => [ZC(y), 10])), [col(3 + H - Y0 + 1)]: 3 });
  b.put(wsZ, 'A1', 'Zákon a data', { font: fTitle });
  b.put(wsZ, 'A2', 'Předvyplněno. Měnit jen při změně zákona, nové vyhlášce MF nebo nové predikci MF.', { font: fBold });
  b.header(wsZ, 4, ZY.map((y) => [ZC(y), String(y)]), 'Parametr');
  b.put(wsZ, 'A5', 'Podíl obcí na sdílených daních');
  b.put(wsZ, 'B5', '%');
  for (const y of ZY) b.dat(wsZ, `${ZC(y)}5`, carry(z.podilObci, y, 0), PCT);
  b.put(wsZ, 'A6', 'Podíl obcí dle počtu zaměstnanců (z DPFO ze závislé činnosti)');
  for (const y of ZY) b.dat(wsZ, `${ZC(y)}6`, z.podilZamestnanci, PCT);
  b.put(wsZ, 'A7', 'Celkové procento ostatních obcí (CPO)');
  b.dat(wsZ, `${ZC(B)}7`, obec.vychoziVyhlaska.cpo, PCT6, `Vyhláška ${vv.cislo} § 2. Budoucí roky = poslední známé.`);
  for (const y of range(B + 1, H)) b.dat(wsZ, `${ZC(y)}7`, { f: `=${ZC(y - 1)}7`, v: obec.vychoziVyhlaska.cpo }, PCT6);
  const natLab: [string, 'dph' | 'dpfo' | 'dppo'][] = [['Celostátní výnos DPH', 'dph'], ['Celostátní výnos DPFO celkem', 'dpfo'], ['Celostátní výnos DPPO (bez daně obcí a krajů, vč. windfall)', 'dppo']];
  const narodni: Record<number, Record<string, number>> = {};
  natLab.forEach(([lab, k], i) => {
    const row = 8 + i;
    b.put(wsZ, `A${row}`, lab);
    b.put(wsZ, `B${row}`, 'mld. Kč');
    for (const y of ZY) {
      if (p.roky[y]) {
        b.dat(wsZ, `${ZC(y)}${row}`, p.roky[y][k], MLD);
        (narodni[y] ??= {})[k] = p.roky[y][k];
      } else {
        const val = (narodni[y - 1][k] * narodni[lastMF][k]) / narodni[lastMF - 1][k];
        (narodni[y] ??= {})[k] = val;
        b.put(wsZ, `${ZC(y)}${row}`, { f: `=${ZC(y - 1)}${row}*$${ZC(lastMF)}${row}/$${ZC(lastMF - 1)}${row}`, v: val }, { fmt: MLD });
      }
    }
  });
  b.note(wsZ, `${col(3 + H - Y0 + 2)}8`, `${p.zdroj[0]?.nazev ?? 'Predikce MF'} (${p.zdroj[0]?.datum ?? ''}). Za horizontem = tempo posledního roku.`);
  b.put(wsZ, 'A11', 'Stav dat', { font: fNote });
  for (const y of ZY) b.put(wsZ, `${ZC(y)}11`, p.roky[y]?.stav ?? 'extrapol.', { font: fNote });
  b.put(wsZ, 'A12', 'Z toho daň z neočekávaných zisků (celá státu, odečte se)');
  b.put(wsZ, 'B12', 'mld. Kč');
  for (const y of ZY) b.dat(wsZ, `${ZC(y)}12`, p.windfall[y] ?? 0, MLD);
  b.section(wsZ, 13, 'Rozdělení mezi obce (§ 4 odst. 2) – váhy podle roku vyhlášky');
  ([['Váha – výměra katastru', 'vymera'], ['Váha – počet obyvatel', 'obyvatele'], ['Váha – počet dětí a žáků', 'zaci'], ['Váha – postupné přechody', 'prechody']] as const).forEach(
    ([t, k], i) => {
      b.put(wsZ, `A${14 + i}`, t);
      for (const y of ZY) b.dat(wsZ, `${ZC(y)}${14 + i}`, vahyPro(z, y)[k], '0.0000');
    },
  );
  b.section(wsZ, 19, 'Postupné přechody (příloha č. 2 zákona)');
  b.put(wsZ, 'C19', 'od (nad)', { font: fBold, fill: FILL_SEC });
  b.put(wsZ, 'D19', 'koef.', { font: fBold, fill: FILL_SEC });
  b.put(wsZ, 'E19', 'násobek', { font: fBold, fill: FILL_SEC });
  z.prechody.forEach((t, i) => {
    b.put(wsZ, `A${20 + i}`, ['0–50 obyvatel', '51–2 000', '2 001–30 000', '30 001 a více'][i]);
    b.dat(wsZ, `C${20 + i}`, t.nad, '#,##0');
    b.dat(wsZ, `D${20 + i}`, t.koef, '0.0000');
    b.dat(wsZ, `E${20 + i}`, t.zaklad, '#,##0.0');
  });
  b.section(wsZ, 25, 'Přepočet dětí a žáků (NV č. 427/2025 Sb.)');
  b.put(wsZ, 'A26', 'Koeficient – dítě v běžné MŠ');
  b.dat(wsZ, 'C26', z.zaci.koefMS, '0.0');
  b.put(wsZ, 'A27', 'Koeficient – žák ZŠ zřízené obcí');
  b.dat(wsZ, 'C27', z.zaci.koefZS, '0.0');
  b.put(wsZ, 'A28', 'Zvýšení pro obce do 500 dětí a žáků');
  b.dat(wsZ, 'C28', z.zaci.zvyseni, '0');
  b.put(wsZ, 'A29', 'Hranice pro zvýšení');
  b.dat(wsZ, 'C29', z.zaci.hraniceZvyseni, '0');
  b.put(wsZ, 'A30', 'Poslední zářijová vyhláška se zvýšením');
  b.dat(wsZ, 'C30', z.zaci.posledniVyhlaskaSeZvysenim, '0', '§ 2 NV 427/2025 pozbývá platnosti 31. 12. 2026.');
  b.put(wsZ, 'A31', 'První vyhláška s přepočteným počtem (dřív prostý počet) / poměr přepočtený : prostý');
  b.dat(wsZ, 'C31', z.zaci.odVyhlasky ?? 0, '0');
  b.dat(wsZ, 'D31', z.zaci.pomerPrepoctu ?? 1, '0.000000', 'Celostátní součet podle vyhlášek 511/2025 a 301/2025 – pro výhled od vyhlášky s prostým počtem.');
  b.section(wsZ, 32, `Celostátní součty kritérií (vyhláška ${obec.vychoziVyhlaska.cislo})`);
  const vvx = obec.vychoziVyhlaska;
  b.put(wsZ, 'A33', 'Σ výměra všech obcí');
  b.dat(wsZ, 'C33', vvx.uhrn.vymera, '#,##0');
  b.put(wsZ, 'A34', 'Σ obyvatelé všech obcí');
  b.dat(wsZ, 'C34', vvx.uhrn.obyv, '#,##0');
  b.put(wsZ, 'A35', 'Σ přepočtení žáci všech obcí');
  b.dat(wsZ, 'C35', vvx.uhrn.zaci, '#,##0.0');
  b.put(wsZ, 'A36', 'Σ násobků postupných přechodů ostatních obcí');
  b.dat(wsZ, 'C36', vvx.sumPPostatni, '#,##0.0000', 'Poznámka k příloze č. 2 vyhlášky.');
  b.put(wsZ, 'A37', 'Počet obcí se zvýšením +10 (odhad z vyhlášky)');
  b.dat(wsZ, 'C37', vvx.obciSeZvysenim, '#,##0.0', `Přepočtený počet 10–510 jistě, 510–610 nejisté (${vvx.obciSeZvysenimNejiste} obcí započteno napůl).`);
  b.section(wsZ, 38, 'Nastavení výpočtu');
  b.put(wsZ, 'A39', 'Konzervativní scénář: snížení meziročního růstu daní');
  b.dat(wsZ, 'C39', z.konzervativniSnizeni, PCT);
  b.put(wsZ, 'A40', 'Podíl DPFO ze závislé činnosti na DPFO celkem');
  b.dat(wsZ, 'C40', z.podilZavisleCinnosti, PCT, 'Odhad (MF publikuje DPFO souhrnně). Týká se jen složky 1,5 % dle zaměstnanců.');
  b.put(wsZ, 'A41', 'Daň z nemovitých věcí – index změny zákona');
  for (const y of ZY) b.dat(wsZ, `${ZC(y)}41`, carry(z.dnv.indexZmenyZakona, y, 1), '0.00');
  b.section(wsZ, 42, 'Makroekonomická predikce MF a ČSÚ');
  b.put(wsZ, 'A43', 'Růst spotřebitelských cen (průměr)');
  b.put(wsZ, 'A44', 'Růst průměrné nominální mzdy');
  b.put(wsZ, 'A45', 'Za horizontem predikce: inflační cíl ČNB');
  b.dat(wsZ, 'C45', mk.cpiZaHorizontem, PCT);
  const firstMakro = Math.min(...Object.keys(mk.cpi).map(Number));
  for (const y of ZY) {
    if (y < firstMakro) continue;
    if (mk.cpi[y] != null) b.dat(wsZ, `${ZC(y)}43`, mk.cpi[y], PCT);
    else b.put(wsZ, `${ZC(y)}43`, { f: '=$C$45', v: mk.cpiZaHorizontem }, { fmt: PCT });
    if (mk.mzdy[y] != null) b.dat(wsZ, `${ZC(y)}44`, mk.mzdy[y], PCT);
    else {
      const real = (1 + mk.mzdy[lastMakro]) / (1 + mk.cpi[lastMakro]) - 1;
      b.put(wsZ, `${ZC(y)}44`, { f: `=(1+$C$45)*(1+((1+$${ZC(lastMakro)}$44)/(1+$${ZC(lastMakro)}$43)-1))-1`, v: (1 + mk.cpiZaHorizontem) * (1 + real) - 1 }, { fmt: PCT });
    }
  }
  b.put(wsZ, 'A46', 'Index cen za květen (ČSÚ, 2025 = 100; dál odhad z růstu cen)');
  b.put(wsZ, 'A47', 'Inflační koeficient DNV (§ 11f) pro rok');
  const inf = r.dnv?.inflace ?? {};
  const kv = mk.cpiKveten;
  let kvPrev = 0;
  for (const y of ZY) {
    if (y < 2023 || y > Math.max(H, lastMakro0) - 1) continue;
    if (kv[y] != null) {
      b.dat(wsZ, `${ZC(y)}46`, kv[y], '0.0');
      kvPrev = kv[y];
    } else {
      kvPrev = kvPrev * (1 + (mk.cpi[y] ?? mk.cpiZaHorizontem));
      b.put(wsZ, `${ZC(y)}46`, { f: `=${ZC(y - 1)}46*(1+${ZC(y)}43)`, v: kvPrev }, { fmt: '0.0' });
    }
  }
  const zn = z.dnv.inflacniKoef.znamy;
  for (const y of ZY) {
    if (y < 2024) continue;
    if (zn[y] != null) b.dat(wsZ, `${ZC(y)}47`, zn[y], '0.0', 'Vyhlášený / známý koeficient.');
    else if (y === 2024) b.dat(wsZ, `${ZC(y)}47`, 1, '0.0');
    else {
      const rel = `${ZC(y - 1)}46/$${ZC(2023)}$46`;
      const fl = `ROUNDDOWN(${rel}*10+0.000000001,0)/10`;
      const pr = `${ZC(y - 1)}47`;
      b.put(wsZ, `${ZC(y)}47`, { f: `=ROUND(IF(MAX(${pr},${fl})>=${pr}*1.2,ROUNDDOWN(${pr}*1.2*10+0.000000001,0)/10,MAX(${pr},${fl})),1)`, v: inf[y]?.koef }, { fmt: '0.0' });
    }
  }
  b.section(wsZ, 49, 'Daň z nemovitých věcí – sazby (zákon 338/1992 Sb.)');
  b.put(wsZ, 'A50', 'Sazba – budova obytného domu (§ 11 odst. 1 a)');
  b.dat(wsZ, 'C50', z.dnv.sazbaObytnyDum, '0.00');
  b.put(wsZ, 'A51', 'Zvýšení za další nadzemní podlaží (§ 11 odst. 2)');
  b.dat(wsZ, 'C51', z.dnv.sazbaDalsiPodlazi, '0.00');
  b.put(wsZ, 'A52', 'Sazba – vybrané zemědělské pozemky (§ 6 odst. 1 a)');
  b.dat(wsZ, 'C52', z.dnv.sazbaVybraneZemedelske, PCT);
  wsZ.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];

  // =================================================================== Vstupy
  const wsV = b.sheet(V, { A: 58, B: 9, C: 13, D: 11, ...Object.fromEntries(roky.map((y) => [YC(y), 11])), [col(5 + H - B + 1)]: 60 });
  const noteCol = col(5 + H - B + 1);
  b.put(wsV, 'A1', 'Vstupy obce', { font: fTitle });
  b.put(wsV, 'A2', 'Žluté buňky vyplní obec. Šedé jsou převzaté z vyhlášky MF.', { font: fNote });
  b.put(wsV, 'A4', 'Název obce');
  b.dat(wsV, 'C4', obec.nazev);
  b.put(wsV, 'A5', 'Okres');
  b.dat(wsV, 'C5', obec.okres);
  b.put(wsV, 'A6', 'Kód obce / IČO');
  b.dat(wsV, 'C6', obec.kod);
  b.dat(wsV, 'D6', obec.ico);
  b.section(wsV, 8, `1. Vyhláška MF č. ${vv.cislo} Sb. – řádek obce`, 9);
  const vrows: [number, string, string, number | null, string][] = [
    [10, 'Počet obyvatel k 1. 1. (sl. 5)', 'osob', vo.obyv, '#,##0'],
    [11, 'Výměra katastru (sl. 6)', 'ha', vo.vymera, '#,##0.0000'],
    [12, 'Procentní podíl obce (sl. 9)', '%', vo.p9, '0.000000'],
    [13, 'Procentní podíl dle zaměstnanců (sl. 11)', '%', vo.p11, '0.000000'],
    [14, 'Přepočtený počet dětí a žáků (sl. 7)', 'osob', vo.zaci, '#,##0.0'],
  ];
  for (const [row, t, u, x, fmt] of vrows) {
    b.put(wsV, `A${row}`, t);
    b.put(wsV, `B${row}`, u);
    b.dat(wsV, `C${row}`, x, fmt);
  }
  b.note(wsV, `${noteCol}12`, 'Číslo přesně jako ve vyhlášce (v %). Ve výpočtu se dělí 100.');
  b.section(wsV, 16, '2. Co obec ví a volby', 9);
  const vin: [number, string, string, Val, string | undefined, string | undefined][] = [
    [18, `Děti v mateřské škole obce k 30. 9. ${B - 1}`, 'dětí', v.detiMS, '#,##0', undefined],
    [19, `Žáci základní školy obce k 30. 9. ${B - 1}`, 'žáků', v.zaciZS, '#,##0', undefined],
    [20, 'Obyvatel na jeden nový dům', 'osob', v.obyvatelNaDum, '0.0', undefined],
    [21, 'Scénář celostátních daní', '', v.scenar === 'MF' ? 'MF' : 'Konzervativní', undefined, 'MF,Konzervativní'],
    [22, 'Zpřesnit podle skutečnosti minulých let (list Overeni)', '', ano(v.kalibrace), undefined, 'ANO,NE'],
    [23, 'Přepočítat ΣŽ po skončení zvýšení +10', '', ano(v.prepocetSumyZaku), undefined, 'ANO,NE'],
    [24, 'DNV: inflační koeficient z predikce cen', '', ano(v.dnvInflacniKoef), undefined, 'ANO,NE'],
    [25, 'U zaškrtnutých položek medián (list Polozky)', '', ano(v.bezJednorazovych), undefined, 'ANO,NE'],
    [26, 'DNV: dolní odhad podle letošního vývoje', '', ano(v.dnvDolniOdhad), undefined, 'ANO,NE'],
    [27, 'Korekce růstu běžných výdajů (ročně navíc k inflaci a mzdám)', '%', v.korekceVydaju ?? 0, '0.0%', undefined],
  ];
  for (const [row, t, u, x, fmt, lst] of vin) {
    b.put(wsV, `A${row}`, t);
    b.put(wsV, `B${row}`, u);
    b.inp(wsV, `C${row}`, x, fmt);
    if (lst) b.list(wsV, `C${row}`, lst);
  }
  b.section(wsV, 28, '3. Výhled po letech – vyplňte, co víte (prázdné = jako předchozí rok / 0)', 9);
  b.header(wsV, 29, [[YC(B - 1), String(B - 1)], ...yearCols(YC)], 'Údaj');
  const vRows: [number, string, string, (y: number) => Val, number, string][] = [
    [30, 'Děti v MŠ k 30. 9.', 'dětí', (y) => input(v.detiMSRoky, y), B, '#,##0'],
    [31, 'Žáci ZŠ k 30. 9.', 'žáků', (y) => input(v.zaciZSRoky, y), B, '#,##0'],
    [32, 'Dokončené rodinné domy v roce', 'domů', (y) => input(v.domyDokoncene, y), B - 1, '#,##0'],
    [33, 'Kapitálové výdaje – přepsat celkem (jinak součet akcí)', 'Kč', (y) => input(v.kapitalove, y), B, KC],
    [34, 'Běžné výdaje – známé změny (+/−)', 'Kč', (y) => input(v.bezneZmeny, y), B, KC],
    [35, 'Běžné výdaje – přepsat celkem', 'Kč', (y) => input(v.beznePrepis, y), B, KC],
    [36, 'Ostatní daňové příjmy – přepsat', 'Kč', (y) => input(v.prijmyPrepis['1o'], y), B, KC],
    [37, 'Nedaňové příjmy (tř. 2) – přepsat', 'Kč', (y) => input(v.prijmyPrepis['2'], y), B, KC],
    [38, 'Kapitálové příjmy (tř. 3) – přepsat', 'Kč', (y) => input(v.prijmyPrepis['3'], y), B, KC],
    [39, 'Přijaté transfery (tř. 4) – přepsat celkem', 'Kč', (y) => input(v.prijmyPrepis['4'], y), B, KC],
    [40, 'Splátky úvěrů – vlastní kalendář', 'Kč', (y) => input(v.splatkyPrepis, y), B, KC],
    [41, 'Nový úvěr – čerpání (8123)', 'Kč', (y) => input(v.noveUvery, y), B, KC],
    [42, 'Změna stavu účtů 8115 – přepsat (+ zapojení / − uložení)', 'Kč', (y) => input(v.zmenaStavuUctu, y), B, KC],
  ];
  for (const [row, t, u, fn, from, fmt] of vRows) {
    b.put(wsV, `A${row}`, t);
    b.put(wsV, `B${row}`, u);
    for (const y of range(from, H)) b.inp(wsV, `${YC(y)}${row}`, fn(y) ?? null, fmt);
  }
  b.note(wsV, `${noteCol}32`, 'Dům dokončený v roce t se daní od 1. 1. t+1; jeho obyvatelé se počítají k 1. 1. t+1.');
  // Investiční akce (kapitálový výdaj, třída 6) a dotace (přijaté transfery, třída 4) – dva samostatné seznamy.
  const seznam = (hlavicka: number, titulek: string, sloupec: string, castka: string, polozky: Vstupy['akce']) => {
    b.section(wsV, hlavicka - 1, titulek, 9);
    b.put(wsV, `A${hlavicka}`, sloupec, { font: fBold, fill: FILL_HEAD });
    b.put(wsV, `C${hlavicka}`, 'Rok', { font: fBold, fill: FILL_HEAD });
    b.put(wsV, `D${hlavicka}`, castka, { font: fBold, fill: FILL_HEAD });
    const n = Math.max(polozky.length + 5, 8);
    for (let i = 0; i < n; i++) {
      const a = polozky[i];
      const row = hlavicka + 1 + i;
      b.inp(wsV, `A${row}`, a?.nazev ?? null);
      b.inp(wsV, `C${row}`, a?.rok ?? null, '0');
      b.inp(wsV, `D${row}`, a?.castka ?? null, KC);
    }
    return { rng: (c: string) => `${V}!$${c}$${hlavicka + 1}:$${c}$${hlavicka + n}`, konec: hlavicka + n };
  };
  const akceS = seznam(AKCE_HLAVICKA, '4. Investiční akce (kapitálové výdaje v roce výdaje)', 'Název akce', 'Výdaj (Kč)', v.akce);
  const dotaceS = seznam(akceS.konec + 3, '5. Dotace (přijaté transfery v roce přijetí)', 'Dotace', 'Částka (Kč)', v.dotace);
  const akceRng = akceS.rng;
  const dotaceRng = dotaceS.rng;
  b.note(wsV, `${noteCol}30`, 'Děti k 30. 9. roku t se promítnou do zářijové vyhlášky roku t+1.');
  wsV.views = [{ state: 'frozen', xSplit: 0, ySplit: 3 }];

  // =================================================================== Výsledek
  const wsR = b.sheet(R, { A: 46, B: 8, C: 13, D: 13, ...Object.fromEntries(roky.map((y) => [YC(y), 13])) });
  b.put(wsR, 'A1', mc ? `Sdílené daně města ${mc.mestoNazev} (podklad pro převody od města)` : 'Výhled daňových příjmů obce', { font: fTitle });
  b.put(wsR, 'A2', { f: `=${V}!C4&" · scénář daní: "&${V}!C21&" · zpřesnění: "&${V}!C22`, v: `${obec.nazev} · scénář daní: ${v.scenar === 'MF' ? 'MF' : 'Konzervativní'} · zpřesnění: ${ano(v.kalibrace)}` }, { font: fBold });
  b.header(wsR, 4, [[YC(B - 1), `${B - 1} skut.`], ...yearCols(YC)], 'Příjem');
  const labels: [number, string, string][] = [
    [5, '1111 DPFO ze závislé činnosti', 'Kč'], [6, '1112 DPFO z přiznání', 'Kč'], [7, '1113 DPFO srážková', 'Kč'], [8, '1121 DPPO', 'Kč'],
    [9, '1211 DPH', 'Kč'], [10, 'Sdílené daně celkem', 'Kč'], [11, '1511 Daň z nemovitých věcí', 'Kč'], [12, '  meziroční změna – sdílené daně', '%'],
  ];
  for (const [row, t, u] of labels) {
    b.put(wsR, `A${row}`, t, { font: row === 10 ? fBold : font });
    b.put(wsR, `B${row}`, u);
  }
  const last = monitorRud.obdobi[`${B - 1}-12`];
  ['1111', '1112', '1113', '1121', '1211'].forEach((c, i) => b.dat(wsR, `${YC(B - 1)}${5 + i}`, last?.p[c]?.[0] ?? 0, KC));
  b.put(wsR, `${YC(B - 1)}10`, { f: `=SUM(${YC(B - 1)}5:${YC(B - 1)}9)`, v: sdileneHist(B - 1) }, { font: fBold, fmt: KC });
  b.dat(wsR, `${YC(B - 1)}11`, last?.p['1511']?.[0] ?? 0, KC);
  b.section(wsR, 14, 'Mezivýpočet', 4 + H - B + 1);
  const mid: [number, string, string][] = [
    [15, 'Podíl obcí na sdílených daních', '%'], [16, 'Celostátní DPH podle scénáře', 'mld. Kč'], [17, 'Celostátní DPFO podle scénáře', 'mld. Kč'],
    [18, 'Celostátní DPPO bez daně z neočekávaných zisků', 'mld. Kč'], [19, 'Obyvatelé obce k 1. 1.', 'osob'], [20, 'Děti v MŠ k 30. 9.', 'dětí'],
    [21, 'Žáci ZŠ k 30. 9.', 'žáků'], [22, 'Přepočtený počet k 30. 9. (pro vyhlášku dalšího roku)', 'osob'], [23, 'Násobek postupných přechodů', ''],
    [24, 'Σ přepočtení žáci pro vyhlášku roku', 'osob'], [25, 'Procento obce (zářijová vyhláška roku)', '%'], [26, 'Procento obce dle zaměstnanců', '%'],
    [27, 'Zpřesnění podle skutečnosti', '×'], [28, 'Nové domy kumulativně (daní se)', 'domů'], [29, 'DPFO celkem', 'Kč'],
  ];
  for (const [row, t, u] of mid) {
    b.put(wsR, `A${row}`, t);
    b.put(wsR, `B${row}`, u);
  }
  // Struktura DPFO podle posledního celého roku v Monitoru (jako jádro).
  const posl = r.rozpocet.posledniRok;
  b.put(wsR, 'A31', `Struktura DPFO podle skutečnosti ${posl}`, { font: fBold });
  ['1111', '1112', '1113'].forEach((c, i) => {
    b.put(wsR, `A${32 + i}`, `  ${c}`);
    b.dat(wsR, `C${32 + i}`, monitorRud.obdobi[`${posl}-12`]?.p[c]?.[0] ?? 0, KC);
  });
  b.section(wsR, 36, 'Výchozí stav (kontrola proti vyhlášce)', 4 + H - B + 1);
  b.put(wsR, 'A37', `Násobek postupných přechodů ${B}`);
  b.put(wsR, 'A38', `Přepočtený počet k 30. 9. ${B - 1} (z údajů obce)`);
  b.put(wsR, 'A39', 'Modelové procento obce');
  b.put(wsR, 'A40', 'Odchylka od vyhlášky (má být ~0 %)');

  const pp = (ref: string) =>
    `IF(${ref}<=${Z}!$C$21,${ref}*${Z}!$D$20,IF(${ref}<=${Z}!$C$22,${Z}!$E$21+(${ref}-${Z}!$C$21)*${Z}!$D$21,` +
    `IF(${ref}<=${Z}!$C$23,${Z}!$E$22+(${ref}-${Z}!$C$22)*${Z}!$D$22,${Z}!$E$23+(${ref}-${Z}!$C$23)*${Z}!$D$23)))`;
  const prep = (ms: string, zs: string, year: number) => {
    const tot = `(N(${ms})+N(${zs}))`;
    return `IF(${year}<${Z}!$C$31,${tot},N(${ms})*${Z}!$C$26+N(${zs})*${Z}!$C$27+IF(AND(${year}<=${Z}!$C$30,${tot}>0,${tot}<=${Z}!$C$29),${Z}!$C$28,0))`;
  };
  // Váhy z listu Zakon_a_data podle roku vyhlášky.
  const model = (pop: string, ppr: string, pupils: string, cpo: string, sumZ: string, year: number) => {
    const w = (row: number) => `${Z}!$${ZC(year)}$${row}`;
    return `${w(14)}*${V}!$C$11/${Z}!$C$33+${w(15)}*${pop}/${Z}!$C$34+${w(16)}*${pupils}/${sumZ}+${w(17)}*${cpo}*${ppr}/${Z}!$C$36`;
  };
  // Σ žáků: výchozí vyhláška s prostým počtem a rok s přepočteným → přepočet poměrem; po skončení +10 bez zvýšení.
  const sumZf = (year: number) => {
    const zaklad = `${Z}!$C$35*IF(AND(${B}<${Z}!$C$31,${year}>=${Z}!$C$31),${Z}!$D$31,1)`;
    return `IF(AND(${V}!$C$23="ANO",${B}<=${Z}!$C$30,${year}>${Z}!$C$30),${zaklad}-${Z}!$C$28*${Z}!$C$37,${zaklad})`;
  };

  b.put(wsR, 'C37', { f: '=' + pp(`${V}!C10`), v: obec.vyhlasky[B] ? r.rud.roky[0].nasobekPP : 0 }, { fmt: '#,##0.00' });
  b.put(wsR, 'C38', { f: '=' + prep(`${V}!C18`, `${V}!C19`, B), v: r.rud.zaciVychoziVypocet }, { fmt: '#,##0.0' });
  b.put(wsR, 'C39', { f: '=' + model(`${V}!C10`, 'C37', 'C38', `${Z}!${ZC(B)}7`, `${YC(B)}24`, B), v: r.rud.modelVychozi }, { fmt: PCT6 });
  b.put(wsR, 'C40', { f: `=C39/(${V}!C12/100)-1`, v: r.rud.odchylkaModelu }, { fmt: '0.000%' });

  for (const y of roky) {
    const c = YC(y);
    const pc = YC(y - 1);
    const zc = ZC(y);
    const zp = ZC(y - 1);
    const x = rudY(y);
    b.put(wsR, `${c}15`, { f: `=${Z}!${zc}5`, v: x.podilObci }, { font: fLink, fmt: PCT });
    const kons = `IF(${V}!$C$21="Konzervativní",${Z}!$C$39,0)`;
    if (y === B) {
      b.put(wsR, `${c}16`, { f: `=${Z}!${zc}8`, v: x.natDph }, { font: fLink, fmt: MLD });
      b.put(wsR, `${c}17`, { f: `=${Z}!${zc}9`, v: x.natDpfo }, { font: fLink, fmt: MLD });
      b.put(wsR, `${c}18`, { f: `=${Z}!${zc}10-N(${Z}!${zc}12)`, v: x.natDppo }, { font: fLink, fmt: MLD });
      b.put(wsR, `${c}19`, { f: `=${V}!C10`, v: x.obyv }, { font: fLink, fmt: '#,##0' });
      b.put(wsR, `${c}28`, { f: `=N(${V}!${pc}32)`, v: x.domyKumul }, { fmt: '#,##0' });
      b.put(wsR, `${c}20`, { f: `=IF(${V}!${c}30="",${V}!$C$18,${V}!${c}30)`, v: x.detiMS }, { fmt: '#,##0' });
      b.put(wsR, `${c}21`, { f: `=IF(${V}!${c}31="",${V}!$C$19,${V}!${c}31)`, v: x.zaciZS }, { fmt: '#,##0' });
      b.put(wsR, `${c}25`, { f: `=${V}!$C$12/100`, v: x.procento }, { font: fLink, fmt: PCT6 });
    } else {
      b.put(wsR, `${c}16`, { f: `=${pc}16*(${Z}!${zc}8/${Z}!${zp}8-${kons})`, v: x.natDph }, { fmt: MLD });
      b.put(wsR, `${c}17`, { f: `=${pc}17*(${Z}!${zc}9/${Z}!${zp}9-${kons})`, v: x.natDpfo }, { fmt: MLD });
      b.put(wsR, `${c}18`, { f: `=${pc}18*((${Z}!${zc}10-N(${Z}!${zc}12))/(${Z}!${zp}10-N(${Z}!${zp}12))-${kons})`, v: x.natDppo }, { fmt: MLD });
      b.put(wsR, `${c}19`, { f: `=${pc}19+${V}!$C$20*N(${V}!${pc}32)`, v: x.obyv }, { fmt: '#,##0' });
      b.put(wsR, `${c}28`, { f: `=${pc}28+N(${V}!${pc}32)`, v: x.domyKumul }, { fmt: '#,##0' });
      b.put(wsR, `${c}20`, { f: `=IF(${V}!${c}30="",${pc}20,${V}!${c}30)`, v: x.detiMS }, { fmt: '#,##0' });
      b.put(wsR, `${c}21`, { f: `=IF(${V}!${c}31="",${pc}21,${V}!${c}31)`, v: x.zaciZS }, { fmt: '#,##0' });
      b.put(wsR, `${c}25`, { f: `=${V}!$C$12/100*(${model(`${c}19`, `${c}23`, `${pc}22`, `${Z}!${zc}7`, `${c}24`, y)})/$C$39`, v: x.procento }, { fmt: PCT6 });
    }
    b.put(wsR, `${c}22`, { f: '=' + prep(`${c}20`, `${c}21`, y + 1), v: x.zaciPrepocteny }, { fmt: '#,##0.0' });
    b.put(wsR, `${c}23`, { f: '=' + pp(`${c}19`), v: x.nasobekPP }, { fmt: '#,##0.00' });
    b.put(wsR, `${c}24`, { f: '=' + sumZf(y), v: x.sumaZaku }, { fmt: '#,##0.0' });
    b.put(wsR, `${c}26`, { f: `=${V}!$C$13/100`, v: x.procentoZam }, { font: fLink, fmt: PCT6 });
    b.put(wsR, `${c}27`, { f: `=IF(${V}!$C$22="ANO",${O}!$C$10,1)`, v: x.kalibrace }, { fmt: '0.00000' });
    b.put(wsR, `${c}29`, { f: `=${c}17*1000000000*(${c}15*${c}25+${Z}!$C$40*${Z}!${zc}6*${c}26)*${c}27`, v: x.dpfo }, { fmt: KC });
    ['1111', '1112', '1113'].forEach((k, i) =>
      b.put(wsR, `${c}${5 + i}`, { f: `=${c}29*($C$${32 + i}/SUM($C$32:$C$34))`, v: x.dpfoPolozky[k] }, { fmt: KC }),
    );
    b.put(wsR, `${c}8`, { f: `=${c}18*1000000000*${c}15*${c}25*${c}27`, v: x.dppo }, { fmt: KC });
    b.put(wsR, `${c}9`, { f: `=${c}16*1000000000*${c}15*${c}25*${c}27`, v: x.dph }, { fmt: KC });
    b.put(wsR, `${c}10`, { f: `=${c}9+${c}29+${c}8`, v: x.celkem }, { font: fBold, fmt: KC });
    const bl = r.bilance.find((q) => q.rok === y);
    if (!bl) {
      // Rok vyhlášky, který je už v Monitoru uzavřený: daň z nemovitostí = skutečnost.
      b.dat(wsR, `${c}11`, r.rozpocet.historieTrid[y]?.['1511'] ?? 0, KC, `Monitor – skutečnost ${y}`);
    } else {
      if (obec.dnv) b.put(wsR, `${c}11`, { f: `=${D}!${c}${dnvRowTotal(obec)}`, v: bl.dnv }, { font: fLink, fmt: KC });
      else b.dat(wsR, `${c}11`, bl.dnv, KC, y === r.prvniRok ? `Skutečnost ${r.rozpocet.posledniRok} (Monitor) – bez podrobného výpočtu se drží.` : undefined);
    }
    b.put(wsR, `${c}12`, { f: `=${c}10/${pc}10-1`, v: x.celkem / (y === B ? sdileneHist(B - 1)! : rudY(y - 1).celkem) - 1 }, { fmt: PCT });
  }
  b.note(wsR, `${col(5 + H - B + 1)}25`, 'Zářijová vyhláška: obyvatelé k 1. 1., děti k 30. 9. předchozího roku; v září se přepočte celý rok.');
  for (let row = 14; row <= 40; row++) wsR.getRow(row).outlineLevel = 1;
  b.put(wsR, 'A13', 'Mezivýpočet a kontrola jsou seskupené – rozbalíte je tlačítkem + vlevo.', { font: fNote });
  wsR.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];

  // =================================================================== Ověření
  const bt = r.rud.backtest.roky;
  const OC = (i: number) => col(3 + i);
  const wsO = b.sheet(O, { A: 62, B: 9, ...Object.fromEntries(bt.map((_, i) => [OC(i), 13])), [OC(bt.length + 1)]: 60 });
  b.put(wsO, 'A1', 'Ověření proti skutečnosti obce', { font: fTitle });
  b.header(wsO, 3, bt.map((x, i) => [OC(i), String(x.rok)]));
  b.put(wsO, 'A4', 'Skutečně přijaté sdílené daně (1111+1112+1113+1121+1211)', { font: fBold });
  b.put(wsO, 'B4', 'Kč');
  b.put(wsO, 'A5', 'Model');
  b.put(wsO, 'B5', 'Kč');
  b.put(wsO, 'A6', 'Poměr skutečnost / model');
  b.put(wsO, 'A7', 'Zahrnout do zpřesnění');
  b.put(wsO, 'B7', 'ANO/NE');
  b.put(wsO, 'A9', 'Zpřesňující koeficient (průměr poměrů)', { font: fBold });
  b.put(wsO, 'A10', '  použitý koeficient (bez dat = 1)');
  b.section(wsO, 12, 'Data pro model', bt.length + 2);
  b.put(wsO, 'A13', 'Podíl obcí na sdílených daních');
  b.put(wsO, 'A14', 'Celostátní DPH + DPPO (bez daně z neočekávaných zisků)');
  b.put(wsO, 'A15', 'Celostátní DPFO celkem');
  b.put(wsO, 'A17', 'Procento obce ze zářijové vyhlášky (sl. 9)');
  b.put(wsO, 'A19', 'Procento dle zaměstnanců (sl. 11)');
  b.put(wsO, 'A20', 'Vyhláška');
  bt.forEach((x, i) => {
    const c = OC(i);
    const zc = ZC(x.rok);
    b.dat(wsO, `${c}4`, x.skutecnost, KC, 'Monitor státní pokladny, skutečnost 12/' + x.rok);
    b.put(wsO, `${c}13`, { f: `=${Z}!${zc}5`, v: carry(z.podilObci, x.rok, 0) }, { font: fLink, fmt: PCT });
    const n = p.roky[x.rok];
    b.put(wsO, `${c}14`, { f: `=${Z}!${zc}8+${Z}!${zc}10-N(${Z}!${zc}12)`, v: n.dph + n.dppo - (p.windfall[x.rok] ?? 0) }, { font: fLink, fmt: MLD });
    b.put(wsO, `${c}15`, { f: `=${Z}!${zc}9`, v: n.dpfo }, { font: fLink, fmt: MLD });
    b.dat(wsO, `${c}17`, x.p9, '0.000000');
    b.dat(wsO, `${c}19`, x.p11, '0.000000');
    b.dat(wsO, `${c}20`, x.vyhlaska);
    b.put(wsO, `${c}5`, { f: `=((${c}14+${c}15)*${c}13*(${c}17/100)+${c}15*${Z}!$C$40*${Z}!${zc}6*(${c}19/100))*1000000000`, v: x.model }, { fmt: KC });
    b.put(wsO, `${c}6`, { f: `=IF(N(${c}4)=0,"",${c}4/${c}5)`, v: x.pomer }, { fmt: '0.0000' });
    b.inp(wsO, `${c}7`, ano(x.zahrnout));
    b.list(wsO, `${c}7`, 'ANO,NE');
  });
  const lc = OC(bt.length - 1);
  b.put(wsO, 'C10', { f: `=IFERROR(AVERAGEIFS(C6:${lc}6,C7:${lc}7,"ANO"),1)`, v: r.rud.backtest.koeficient }, { font: fBold, fmt: '0.00000' });
  b.note(wsO, `${OC(bt.length + 1)}6`, 'Kolem 1 = model sedí. Rozdíl dělá hlavně zpoždění převodů mezi měsíci.');

  // =================================================================== DNV detail
  if (obec.dnv && r.dnv) {
    const dn = r.dnvVstup ?? obec.dnv; // výchozí rok = poslední celý rok v Monitoru
    const n = dn.skupiny.length;
    const g0 = 8; // první řádek skupin
    const gl = g0 + n - 1;
    const rInf = gl + 2;
    const rFak = rInf + 1;
    const rZakl = rFak + 1;
    const rStavba = rZakl + 2;
    const rZahrada = rStavba + 1;
    const rDum = rZahrada + 1;
    const rDomy = rDum + 1;
    const rTot = dnvRowTotal(obec);
    const pStart = rTot + 3; // příspěvky skupin
    const wsD = b.sheet(D, { A: 62, B: 10, C: 10, D: 11, ...Object.fromEntries(roky.map((y) => [YC(y), 11])), [col(5 + H - B + 1)]: 70 });
    const nc = col(5 + H - B + 1);
    b.put(wsD, 'A1', 'Daň z nemovitých věcí – výpočet po skupinách', { font: fTitle });
    b.put(wsD, 'A2', 'Podíly = struktura daně výchozího roku (odhad); koeficienty = vyhláška obce; inflační koeficient § 11f.', { font: fNote });
    b.put(wsD, 'A3', `Výnos 1511 v roce ${dn.vychoziRok} (Monitor)`);
    b.dat(wsD, 'C3', r.dnv.vynosVychozi, KC);
    b.put(wsD, 'A4', `Leden–${r.dnv.ytd?.mesic ?? '?'}. měsíc: letos / loni`);
    b.dat(wsD, 'C4', r.dnv.ytd?.letos ?? null, KC);
    b.dat(wsD, 'D4', r.dnv.ytd?.loni ?? null, KC);
    b.put(wsD, `A${g0 - 1}`, 'Skupina (zákon 338/1992 Sb.)', { font: fBold, fill: FILL_HEAD });
    b.put(wsD, `B${g0 - 1}`, `podíl ${dn.vychoziRok}`, { font: fBold, fill: FILL_HEAD });
    b.put(wsD, `C${g0 - 1}`, `koef. ${dn.vychoziRok}`, { font: fBold, fill: FILL_HEAD });
    b.put(wsD, `D${g0 - 1}`, 'zemědělský', { font: fBold, fill: FILL_HEAD });
    for (const y of rokyV) b.put(wsD, `${YC(y)}${g0 - 1}`, String(y), { font: fBold, fill: FILL_HEAD });
    b.put(wsD, `${nc}${g0 - 1}`, 'Poznámka', { font: fBold, fill: FILL_HEAD });
    const yRow = r.dnv.roky;
    dn.skupiny.forEach((s, i) => {
      const row = g0 + i;
      b.put(wsD, `A${row}`, `${s.druh === 'stavba' ? 'Stavby' : 'Pozemky'} ${s.nazev}`);
      b.inp(wsD, `B${row}`, s.podil, '0.0%');
      b.inp(wsD, `C${row}`, s.koefVychozi, '0.0');
      b.dat(wsD, `D${row}`, ano(s.zemedelsky));
      for (const y of rokyV) {
        const c = YC(y);
        const k = yRow.find((q) => q.rok === y)!.skupiny.find((q) => q.id === s.id)!.koef;
        const explicit = v.dnvKoef[s.id]?.[String(y)] != null || s.koef[y] != null;
        if (explicit || y === PR) b.inp(wsD, `${c}${row}`, k, '0.0');
        else b.put(wsD, `${c}${row}`, { f: `=${YC(y - 1)}${row}`, v: k }, { font: fBlue, fill: FILL_IN, fmt: '0.0' });
        // příspěvek skupiny = podíl / k₀ × k × (inflace, není-li zemědělský)
        const castka = yRow.find((q) => q.rok === y)!.skupiny.find((q) => q.id === s.id)!;
        // × změna koeficientu velikosti obce proti výchozímu roku (jen když se mění – registr Finanční správy)
        const vp = velikostPomer(dn, s.id, y);
        const vf = Math.abs(vp - 1) > 1e-12 ? `*${vp}` : '';
        b.put(wsD, `${c}${pStart + i}`, { f: `=$B${row}/$C${row}*${c}${row}*IF($D${row}="ANO",1,${c}$${rInf}/$C$${rInf})${vf}`, v: (s.podil / s.koefVychozi) * castka.koef * castka.inf * vp }, { fmt: '0.0000' });
      }
      b.put(wsD, `A${pStart + i}`, `  příspěvek: ${s.nazev}`, { font: fNote });
      b.put(wsD, `${nc}${row}`, s.poznamka ?? '', { font: fNote });
    });
    b.put(wsD, `A${pStart - 1}`, 'Příspěvky skupin k násobku daně (podíl / k₀ × k × inflace)', { font: fBold });
    b.put(wsD, `A${gl + 1}`, '  součet podílů (musí být 100 %)');
    b.put(wsD, `B${gl + 1}`, { f: `=SUM(B${g0}:B${gl})`, v: dn.skupiny.reduce((a, s) => a + s.podil, 0) }, { fmt: '0.0%' });
    const infC0 = ZC(dn.vychoziRok);
    b.put(wsD, `A${rInf}`, 'Inflační koeficient (§ 11f)', { font: fBold });
    b.put(wsD, `C${rInf}`, { f: `=${Z}!${infC0}47`, v: r.dnv.inflace[dn.vychoziRok]?.koef ?? 1 }, { font: fLink, fmt: '0.0' });
    b.put(wsD, `A${rFak}`, 'Násobek daně stávajících nemovitostí (Σ příspěvků)');
    b.put(wsD, `A${rZakl}`, 'Základ: výnos výchozího roku (příp. dolní odhad)');
    b.put(wsD, `A${rStavba - 1}`, 'Nový rodinný dům', { font: fBold });
    b.put(wsD, `A${rStavba}`, '  daň ze stavby (plocha × (sazba + podlaží) × koef. velikosti × k_obytné × inflace)');
    b.put(wsD, `A${rZahrada}`, '  daň ze zahrady (m² × cena půdy × 1,35 % × k)');
    b.put(wsD, `A${rDum}`, '  daň z jednoho domu');
    b.put(wsD, `A${rDomy}`, '  nové domy kumulativně');
    b.put(wsD, `A${rTot}`, 'Daň z nemovitých věcí celkem', { font: fBold });
    const dum = parametryDomu(dn, v);
    const params: [string, string, number, string][] = [
      ['B', 'plocha m²', dum.zastavenaPlocha, '#,##0.0'],
      ['C', 'další podlaží', dum.dalsichPodlazi, '0'],
      ['D', 'koef. velikosti', dum.koefVelikosti, '0.0'],
    ];
    const pr = rTot + 1;
    b.put(wsD, `A${pr}`, 'Parametry domu: plocha m² / další podlaží / koef. velikosti obce / zahrada m² / cena půdy Kč/m²');
    params.forEach(([c, , x, fmt]) => b.inp(wsD, `${c}${pr}`, x, fmt));
    b.inp(wsD, `E${pr}`, dum.zahrada, '#,##0');
    b.inp(wsD, `F${pr}`, dum.cenaPudy, '0.00');
    const stRow = g0 + dn.skupiny.findIndex((s) => s.id === dum.skupinaStavby);
    const zaRow = g0 + dn.skupiny.findIndex((s) => s.id === dum.skupinaZahrady);
    for (const y of rokyV) {
      const c = YC(y);
      const ry = yRow.find((q) => q.rok === y)!;
      const zc = ZC(y);
      b.put(wsD, `${c}${rInf}`, { f: `=IF(${V}!$C$24="ANO",${Z}!${zc}47,$C$${rInf})`, v: ry.inflacniKoef }, { fmt: '0.0' });
      b.put(wsD, `${c}${rFak}`, { f: `=SUM(${c}${pStart}:${c}${pStart + n - 1})`, v: ry.faktorSkupin }, { fmt: '0.0000' });
      b.put(wsD, `${c}${rZakl}`, { f: `=IF(AND(${V}!$C$26="ANO",N($D$4)>0),IF(N($C$4)<N($D$4),$C$3*N($C$4)/N($D$4),$C$3),$C$3)`, v: ry.zaklad }, { fmt: KC });
      // × koeficient velikosti roku proti hodnotě v parametrech (řada z registru, jen když se mění)
      const kd = kvDomuPomer(dn, v, y);
      // Přepíše-li uživatel koeficient velikosti v parametrech (buňka D), platí jeho hodnota beze změny po letech.
      const kdf = Math.abs(kd - 1) > 1e-12 ? `*IF($D$${pr}=${dum.koefVelikosti},${kd},1)` : '';
      b.put(wsD, `${c}${rStavba}`, { f: `=$B$${pr}*(${Z}!$C$50+${Z}!$C$51*$C$${pr})*$D$${pr}*${c}${stRow}*(${c}${rInf}/$C$${rInf})${kdf}`, v: ry.danDomuStavba }, { fmt: KC });
      b.put(wsD, `${c}${rZahrada}`, { f: `=$E$${pr}*$F$${pr}*${Z}!$C$52*${c}${zaRow}*IF($D$${zaRow}="ANO",1,${c}${rInf}/$C$${rInf})`, v: ry.danDomuZahrada }, { fmt: KC });
      b.put(wsD, `${c}${rDum}`, { f: `=${c}${rStavba}+${c}${rZahrada}`, v: ry.danDomu }, { fmt: KC });
      // Výchozí rok DNV novější než vyhláška − 1 (únor–srpen): domy dokončené v roce vyhlášky − 1 už jsou v základu.
      const vZakladu = range(B - 1, dn.vychoziRok - 1).map((t) => `N(${V}!${YC(t)}32)`);
      b.put(wsD, `${c}${rDomy}`, { f: vZakladu.length ? `=MAX(0,${R}!${c}28-${vZakladu.join('-')})` : `=${R}!${c}28`, v: ry.domyKumul }, { font: fLink, fmt: '#,##0' });
      b.put(wsD, `${c}${rTot}`, { f: `=(${c}${rZakl}*${c}${rFak}+${c}${rDomy}*${c}${rDum})*${Z}!${zc}41`, v: ry.celkem }, { font: fBold, fmt: KC });
    }
    wsD.views = [{ state: 'frozen', xSplit: 1, ySplit: g0 - 1 }];
  }

  // =================================================================== Položky (výchozí bod a jednorázové výkyvy)
  // Výchozí bod = očekávaná skutečnost letoška: leden–M + zbytek roku (medián „celý rok − leden–M“
  // předchozích let). Bez letošních dat poslední celý rok.
  const pol = r.rozpocet.polozky;
  const hist = Object.keys(r.rozpocet.historieTrid).map(Number).sort();
  const nh = hist.length;
  const HC = (i: number) => col(3 + i); // C.. celé roky
  const MC = (i: number) => col(3 + nh + i); // leden–M týchž let
  const DC = (i: number) => col(3 + 2 * nh + i); // celý rok − leden–M
  const cLet = col(3 + 3 * nh); // letos leden–M
  const cZbyt = col(4 + 3 * nh);
  const cOS = col(5 + 3 * nh);
  const cSch = col(6 + 3 * nh);
  const cMed = col(7 + 3 * nh);
  const cAuto = col(8 + 3 * nh);
  const cRuc = col(9 + 3 * nh);
  const cJed = col(10 + 3 * nh);
  const cZak = col(11 + 3 * nh);
  const cPla = col(12 + 3 * nh);
  const L = r.rozpocet.letos;
  const wsP = b.sheet(P, { A: 10, B: 8, ...Object.fromEntries(range(3, 12 + 3 * nh).map((i) => [col(i), 12])) });
  b.put(wsP, 'A1', 'Položky rozpočtu – výchozí bod výhledu', { font: fTitle });
  b.put(wsP, 'A2', `Výchozí bod = očekávaná skutečnost ${L?.rok ?? ''} (leden–M + medián „(celý rok − leden–M) × růst třídy“ předchozích let). Použít medián: u tříd 3 a 4 automaticky, je-li výchozí bod > 1,5 × medián celých let; sloupec „ručně“ (ANO / NE) automatiku přepíše.`, { font: fNote });
  b.put(wsP, 'A4', `Letos: měsíc`);
  b.dat(wsP, 'C4', L?.mesic ?? null, '0');
  const lastCol = HC(nh - 1);
  const hdr = 6;
  const mm = L ? `1–${L.mesic}` : '1–M';
  b.header(wsP, hdr, [
    ...hist.map((y, i) => [HC(i), String(y)] as [string, string]),
    ...hist.map((y, i) => [MC(i), `${y} ${mm}`] as [string, string]),
    ...hist.map((y, i) => [DC(i), `${y} zbytek`] as [string, string]),
    [cLet, `${L?.rok ?? ''} ${mm}`], [cZbyt, 'zbytek roku'], [cOS, `${L?.rok ?? ''} očekáv.`], [cSch, `${L?.rok ?? ''} schv.`], [cMed, 'medián let'],
    [cAuto, 'medián auto'], [cRuc, 'ručně (ANO/NE)'], [cJed, 'použít medián'], [cZak, 'do výhledu'], [cPla, 'platy'],
  ], 'Položka', 'Třída');
  const p0 = hdr + 1;
  const pl = p0 + pol.length - 1;
  const ytdTridy = (t: string, y: number | null) => pol.filter((q) => q.trida === t).reduce((a, q) => a + (y == null ? q.letosSkutecnost ?? 0 : q.obdobneLoni[y] ?? 0), 0);
  const rustTridy = (t: string, y: number) => {
    const a = ytdTridy(t, null);
    const c = ytdTridy(t, y);
    return a > 0 && c > 0 ? Math.min(2, Math.max(0.5, a / c)) : 1;
  };
  pol.forEach((q, i) => {
    const row = p0 + i;
    b.dat(wsP, `A${row}`, q.kod);
    b.dat(wsP, `B${row}`, 'T' + q.trida);
    hist.forEach((y, j) => {
      b.dat(wsP, `${HC(j)}${row}`, q.historie[y] ?? 0, KC);
      const o = q.obdobneLoni[y];
      b.dat(wsP, `${MC(j)}${row}`, L && o != null ? o : null, KC);
      // (celý rok − leden–M) × růst třídy od roku y (leden–M letos / leden–M tehdy, 0,5–2).
      const sa = `SUMIFS($${cLet}$${p0}:$${cLet}$${pl},$B$${p0}:$B$${pl},$B${row})`;
      const sb = `SUMIFS($${MC(j)}$${p0}:$${MC(j)}$${pl},$B$${p0}:$B$${pl},$B${row})`;
      const rustF = `IF(AND(${sa}>0,${sb}>0),MIN(2,MAX(0.5,${sa}/${sb})),1)`;
      b.put(wsP, `${DC(j)}${row}`, { f: `=IF(${MC(j)}${row}="","",(${HC(j)}${row}-${MC(j)}${row})*${rustF})`, v: L && o != null ? ((q.historie[y] ?? 0) - o) * rustTridy(q.trida, y) : '' }, { fmt: KC });
    });
    b.dat(wsP, `${cLet}${row}`, q.letosSkutecnost, KC);
    const dr = `${DC(0)}${row}:${DC(nh - 1)}${row}`;
    // Dobíhající položka (zrušená daň apod.): letos jen to, co přišlo; do výhledu 0.
    const dobiha = DOBIHAJICI.has(q.kod);
    b.put(wsP, `${cZbyt}${row}`, { f: dobiha ? `=IF(N($C$4)=0,"",0)` : `=IF(N($C$4)=0,"",IF(COUNT(${dr})=0,N(${cLet}${row})*(12-$C$4)/$C$4,MEDIAN(${dr})))`, v: q.zbytekRoku ?? '' }, { fmt: KC });
    b.put(wsP, `${cOS}${row}`, { f: `=IF(N($C$4)=0,${lastCol}${row},N(${cLet}${row})+${cZbyt}${row})`, v: q.ocekavano ?? q.historie[r.rozpocet.posledniRok] ?? 0 }, { fmt: KC });
    b.dat(wsP, `${cSch}${row}`, q.letosSchvaleno, KC);
    // Jediný celý rok bez letošních dat (ručně zadaný rozpočet městské části): není s čím srovnat.
    const bezSrovnani = nh < 2 && !L;
    if (bezSrovnani) b.dat(wsP, `${cMed}${row}`, null, KC);
    else b.put(wsP, `${cMed}${row}`, { f: `=IF(N($C$4)=0,MEDIAN(${HC(0)}${row}:${HC(nh - 2)}${row}),MEDIAN(${HC(0)}${row}:${lastCol}${row}))`, v: q.medianPredchozich }, { fmt: KC });
    const trvala = `AND(N($C$4)>0,B${row}<>"T4",${lastCol}${row}>=0.5*${cOS}${row})`;
    if (bezSrovnani) b.dat(wsP, `${cAuto}${row}`, 'NE');
    else b.put(wsP, `${cAuto}${row}`, { f: `=IF(AND(OR(B${row}="T3",B${row}="T4"),${cOS}${row}>1.5*${cMed}${row},NOT(${trvala})),"ANO","NE")`, v: ano(q.jednorazovaAuto) });
    b.inp(wsP, `${cRuc}${row}`, q.oznacena ? 'ANO' : q.vyrazena ? 'NE' : null);
    b.list(wsP, `${cRuc}${row}`, 'ANO,NE');
    b.put(wsP, `${cJed}${row}`, { f: `=IF(${cRuc}${row}="ANO","ANO",IF(${cRuc}${row}="NE","NE",${cAuto}${row}))`, v: ano(q.jednorazova) });
    b.put(wsP, `${cZak}${row}`, { f: dobiha ? '=0' : `=IF(AND(${cJed}${row}="ANO",${V}!$C$25="ANO"),${cMed}${row},${cOS}${row})`, v: q.zaklad }, { fmt: KC });
    b.put(wsP, `${cPla}${row}`, { f: `=IF(LEFT(A${row},2)="50","ANO","NE")`, v: ano(q.kod.startsWith('50')) });
  });

  wsP.views = [{ state: 'frozen', xSplit: 2, ySplit: hdr }];

  // =================================================================== Rozpočet
  const wsRZ = b.sheet(RZ, { A: 52, B: 8, C: 13, D: 13, ...Object.fromEntries(roky.map((y) => [YC(y), 13])) });
  b.put(wsRZ, 'A1', 'Rozpočtový výhled – příjmy, výdaje, financování, bilance', { font: fTitle });
  b.header(wsRZ, 3, [[YC(PR - 1), `${PR - 1} skut.`], ...rokyV.map((y) => [YC(y), String(y)] as [string, string])], 'Kč', '');
  // V roce výchozího bodu (letos) očekávaná skutečnost, dál základ výhledu.
  const rokZakladu = r.rozpocet.rokZakladu;
  const sl = (y: number) => (L && y === L.rok ? cOS : cZak);
  const sumifs = (t: string, y: number) => `SUMIFS(${P}!$${sl(y)}$${p0}:$${sl(y)}$${pl},${P}!$B$${p0}:$B$${pl},"T${t}")`;
  const zaklad4137 = (y: number) => `SUMIFS(${P}!$${sl(y)}$${p0}:$${sl(y)}$${pl},${P}!$A$${p0}:$A$${pl},"4137")`;
  const MC_R = { nadpis: 48, index: 49, prepis: 50, prevody: 51, sdil: 52, zdroj: 53 };
  const rr = {
    t1: 5, sdil: 6, dnv: 7, o1: 8, t2: 9, t3: 10, t4: 11, prijmy: 12, bezne: 13, platy: 14, ostatni: 15, im: 16, ic: 17, kap: 18, vydaje: 19, saldo: 20,
    dluhZ: 22, splPrav: 23, spl: 24, nove: 25, zap: 26, dluhK: 27, fin: 28, bu: 29, zbyva: 31,
  };
  const rzLabels: [number, string, any?][] = [
    [rr.t1, 'Daňové příjmy (třída 1)', fBold], [rr.sdil, '  sdílené daně'], [rr.dnv, '  daň z nemovitých věcí'], [rr.o1, '  ostatní daňové příjmy'],
    [rr.t2, 'Nedaňové příjmy (třída 2)'], [rr.t3, 'Kapitálové příjmy (třída 3)'], [rr.t4, 'Přijaté transfery (třída 4)'], [rr.prijmy, 'Příjmy celkem', fBold],
    [rr.bezne, 'Běžné výdaje (třída 5)'], [rr.platy, '  platy (seskupení 50) × index mezd × korekce'], [rr.ostatni, '  ostatní × index cen × korekce'], [rr.im, '  index mezd'], [rr.ic, '  index cen'],
    [rr.kap, 'Kapitálové výdaje (třída 6)'], [rr.vydaje, 'Výdaje celkem', fBold], [rr.saldo, 'Saldo příjmů a výdajů', fBold],
    [rr.dluhZ, 'Dluh na začátku roku'], [rr.splPrav, '  splátka podle pravidla'], [rr.spl, 'Splátky jistin úvěrů (8124)'], [rr.nove, 'Nové úvěry (8123)'],
    [rr.zap, 'Změna stavu prostředků na účtech (8115): − uložení, + zapojení'], [rr.dluhK, 'Dluh na konci roku'], [rr.fin, 'Financování celkem (třída 8)', fBold],
    [rr.bu, 'Stav prostředků na účtech k 31. 12.'],
    [rr.zbyva, 'ROZDÍL (příjmy − výdaje + financování) – má být 0', fBold],
  ];
  for (const [row, t, fnt] of rzLabels) b.put(wsRZ, `A${row}`, t, { font: fnt ?? font });
  const fz = r.rozpocet.financovani;
  // Konstanty financování
  b.put(wsRZ, 'A34', 'Medián splátek dlouhodobých úvěrů (poslední 3 roky)');
  const posl3 = hist.filter((y) => y > r.rozpocet.posledniRok - 3);
  posl3.forEach((y, i) => {
    const val = -SPLATKY_DLOUHODOBE.reduce((s, c) => s + (obec.monitor.obdobi[`${y}-12`]?.f[c]?.[0] ?? 0), 0);
    b.dat(wsRZ, `${col(4 + i)}34`, val, KC, `Splátky ${y} (8122+8124+8222+8224)`);
  });
  b.put(wsRZ, 'C34', { f: `=MEDIAN(D34:${col(3 + posl3.length)}34)`, v: fz.medianSplatek }, { fmt: KC });
  b.put(wsRZ, 'A35', L ? `Letos splaceno (leden–${L.mesic})` : 'Letos splaceno');
  b.dat(wsRZ, 'C35', fz.letosSplaceno, KC);
  b.put(wsRZ, 'A37', L ? `Letos načerpané úvěry (leden–${L.mesic}) – výchozí čerpání letoška` : 'Letos načerpané úvěry – výchozí čerpání letoška');
  b.dat(wsRZ, 'C37', fz.letosNacerpano, KC);
  b.put(wsRZ, 'A36', 'Minimální roční splátka v % úvěrů');
  b.inp(wsRZ, 'C36', fz.podilSplatky, PCT);
  b.put(wsRZ, 'A33', 'Jiné dlouhodobé závazky (ne úvěry) – nesplácejí se');
  b.inp(wsRZ, 'C33', fz.ostatniZavazky, KC, fz.ostatniZavazky > 0.5 ? 'Obec v datech úvěry nečerpala ani nesplácela – dluh z rozvahy jsou jiné závazky (např. přijaté zálohy na transfery).' : undefined);
  b.put(wsRZ, 'A38', 'Historie po třídách (Monitor, konsolidováno)', { font: fBold });
  b.header(wsRZ, 39, hist.map((y, i) => [col(4 + i), String(y)] as [string, string]), 'Třída', '');
  // historie tříd: D.. = roky hist (pozor: sloupec D zde = první rok historie)
  const histCols = (y: number) => col(4 + hist.indexOf(y));
  (['1', '2', '3', '4', '5', '6', '8'] as const).forEach((t, i) => {
    const row = 40 + i;
    b.put(wsRZ, `A${row}`, { '1': 'Třída 1', '2': 'Třída 2', '3': 'Třída 3', '4': 'Třída 4', '5': 'Třída 5', '6': 'Třída 6', '8': 'Třída 8' }[t]);
    for (const y of hist) b.dat(wsRZ, `${histCols(y)}${row}`, r.rozpocet.historieTrid[y][t] ?? 0, KC);
  });
  // Sloupec skutečnosti = poslední celý rok v Monitoru (rok před prvním rokem výhledu).
  const c0 = YC(PR - 1);
  const hc = histCols(PR - 1); // sloupec posledního roku v tabulce historie
  const h0 = r.rozpocet.historieTrid[PR - 1];
  b.put(wsRZ, `${c0}${rr.t1}`, { f: `=${hc}40`, v: h0['1'] }, { fmt: KC });
  b.dat(wsRZ, `${c0}${rr.sdil}`, h0.sdilene, KC);
  b.dat(wsRZ, `${c0}${rr.dnv}`, h0['1511'], KC);
  b.put(wsRZ, `${c0}${rr.o1}`, { f: `=${c0}${rr.t1}-${c0}${rr.sdil}-${c0}${rr.dnv}`, v: h0['1o'] }, { fmt: KC });
  b.put(wsRZ, `${c0}${rr.t2}`, { f: `=${hc}41`, v: h0['2'] ?? 0 }, { fmt: KC });
  b.put(wsRZ, `${c0}${rr.t3}`, { f: `=${hc}42`, v: h0['3'] ?? 0 }, { fmt: KC });
  b.put(wsRZ, `${c0}${rr.t4}`, { f: `=${hc}43`, v: h0['4'] ?? 0 }, { fmt: KC });
  const prijmy0 = (h0['1'] ?? 0) + (h0['2'] ?? 0) + (h0['3'] ?? 0) + (h0['4'] ?? 0);
  b.put(wsRZ, `${c0}${rr.prijmy}`, { f: `=${c0}${rr.t1}+${c0}${rr.t2}+${c0}${rr.t3}+${c0}${rr.t4}`, v: prijmy0 }, { font: fBold, fmt: KC });
  b.put(wsRZ, `${c0}${rr.bezne}`, { f: `=${hc}44`, v: h0['5'] ?? 0 }, { fmt: KC });
  b.put(wsRZ, `${c0}${rr.kap}`, { f: `=${hc}45`, v: h0['6'] ?? 0 }, { fmt: KC });
  b.put(wsRZ, `${c0}${rr.vydaje}`, { f: `=${c0}${rr.bezne}+${c0}${rr.kap}`, v: (h0['5'] ?? 0) + (h0['6'] ?? 0) }, { font: fBold, fmt: KC });
  b.put(wsRZ, `${c0}${rr.saldo}`, { f: `=${c0}${rr.prijmy}-${c0}${rr.vydaje}`, v: prijmy0 - (h0['5'] ?? 0) - (h0['6'] ?? 0) }, { font: fBold, fmt: KC });
  b.put(wsRZ, `${c0}${rr.fin}`, { f: `=${hc}46`, v: h0['8'] ?? 0 }, { fmt: KC });
  // Městská část s výchozím rozpočtem mimo Monitor: odkud je dluh a stav účtů (zdroj je nemusí uvádět).
  const puvodRadku = (id: string) => {
    const rr = mc!.rucni!;
    if (rr.hodnoty[id] == null) return 'nezadáno';
    const chybi = rr.zdroj ? mc!.predvyplneni?.roky[rr.rok]?.chybi ?? [] : [];
    return !rr.zdroj || chybi.includes(id) ? 'zadáno uživatelem' : `výchozí rozpočet ${rr.rok}: ${popisZdroje(rr)}`;
  };
  b.dat(wsRZ, `${c0}${rr.dluhK}`, fz.dluhPocatek, KC, mc?.rucni ? `Dluh k 31. 12.: ${puvodRadku('dluh')}` : fz.dluhZdroj);
  b.dat(wsRZ, `${c0}${rr.bu}`, fz.stavUctuPocatek, KC, mc?.rucni ? `Stav účtů k 31. 12.: ${puvodRadku('stav_bu')}` : fz.rozvahaRok != null && fz.rozvahaRok < r.rozpocet.posledniRok ? `Dopočteno z rozvahy k 31. 12. ${fz.rozvahaRok} a změny stavu účtů (8115)` : 'Monitor – stav bankovních účtů k 31. 12.');
  const zakladPlatyF = (y: number) => `SUMIFS(${P}!$${sl(y)}$${p0}:$${sl(y)}$${pl},${P}!$B$${p0}:$B$${pl},"T5",${P}!$${cPla}$${p0}:$${cPla}$${pl},"ANO")`;
  const zakladOstatniF = (y: number) => `SUMIFS(${P}!$${sl(y)}$${p0}:$${sl(y)}$${pl},${P}!$B$${p0}:$B$${pl},"T5",${P}!$${cPla}$${p0}:$${cPla}$${pl},"NE")`;
  for (const y of rokyV) {
    const c = YC(y);
    const pc = YC(y - 1);
    const bl = r.bilance.find((q) => q.rok === y)!;
    const zc = ZC(y);
    // Městská část sdílené daně nedostává (dostává je město; v listu Vysledek jsou jen jako podklad převodů).
    if (mc) b.dat(wsRZ, `${c}${rr.sdil}`, 0, KC);
    else b.put(wsRZ, `${c}${rr.sdil}`, { f: `=${R}!${c}10`, v: bl.sdilene }, { font: fLink, fmt: KC });
    b.put(wsRZ, `${c}${rr.dnv}`, { f: `=${R}!${c}11`, v: bl.dnv }, { font: fLink, fmt: KC });
    // Ostatní daňové a nedaňové příjmy rostou s cenami (index cen roku, ve výchozím bodě 1).
    b.put(wsRZ, `${c}${rr.o1}`, { f: `=IF(${V}!${c}36="",(${sumifs('1o', y)})*${c}${rr.ic},${V}!${c}36)`, v: bl.ostatniDanove }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.t1}`, { f: `=${c}${rr.sdil}+${c}${rr.dnv}+${c}${rr.o1}`, v: bl.trida1 }, { font: fBold, fmt: KC });
    b.put(wsRZ, `${c}${rr.t2}`, { f: `=IF(${V}!${c}37="",(${sumifs('2', y)})*${c}${rr.ic},${V}!${c}37)`, v: bl.trida2 }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.t3}`, { f: `=IF(${V}!${c}38="",${sumifs('3', y)},${V}!${c}38)`, v: bl.trida3 }, { fmt: KC });
    // Městská část: převody od města (4137) = základ × index sdílených daní města, nebo zadaná částka (řádek 51).
    const t4 = mc ? `${sumifs('4', y)}-${zaklad4137(y)}+${c}${MC_R.prevody}` : sumifs('4', y);
    b.put(wsRZ, `${c}${rr.t4}`, { f: `=IF(${V}!${c}39="",${t4}+SUMIFS(${dotaceRng('D')},${dotaceRng('C')},${y}),${V}!${c}39)`, v: bl.trida4 }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.prijmy}`, { f: `=${c}${rr.t1}+${c}${rr.t2}+${c}${rr.t3}+${c}${rr.t4}`, v: bl.prijmy }, { font: fBold, fmt: KC });
    // Index růstu od roku výchozího bodu (v něm 1).
    const idx = (radek: number, g: number) => (y <= rokZakladu ? '=1' : y === PR ? `=1+${Z}!${zc}${g}` : `=${pc}${radek}*(1+${Z}!${zc}${g})`);
    b.put(wsRZ, `${c}${rr.im}`, { f: idx(rr.im, 44), v: r.rozpocet.indexMzdy[y] }, { fmt: '0.0000' });
    b.put(wsRZ, `${c}${rr.ic}`, { f: idx(rr.ic, 43), v: r.rozpocet.indexCeny[y] }, { fmt: '0.0000' });
    // Korekce růstu běžných výdajů (Vstupy C27) od roku po výchozím bodu.
    const kor = y > rokZakladu ? `*(1+N(${V}!$C$27))^${y - rokZakladu}` : '';
    b.put(wsRZ, `${c}${rr.platy}`, { f: `=${zakladPlatyF(y)}*${c}${rr.im}${kor}`, v: r.rozpocet.beznePlaty[y] }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.ostatni}`, { f: `=${zakladOstatniF(y)}*${c}${rr.ic}${kor}`, v: r.rozpocet.bezneOstatni[y] }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.bezne}`, { f: `=IF(${V}!${c}35="",${c}${rr.platy}+${c}${rr.ostatni}+N(${V}!${c}34),${V}!${c}35)`, v: bl.bezne }, { fmt: KC });
    const kapLetos = L && y === L.rok ? `${sumifs('6', y)}+` : '';
    b.put(wsRZ, `${c}${rr.kap}`, { f: `=IF(${V}!${c}33="",${kapLetos}SUMIFS(${akceRng('D')},${akceRng('C')},${y}),${V}!${c}33)`, v: bl.kapitalove }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.vydaje}`, { f: `=${c}${rr.bezne}+${c}${rr.kap}`, v: bl.vydaje }, { font: fBold, fmt: KC });
    b.put(wsRZ, `${c}${rr.saldo}`, { f: `=${c}${rr.prijmy}-${c}${rr.vydaje}`, v: bl.saldo }, { font: fBold, fmt: KC });
    const dz = y === PR ? fz.dluhPocatek : fz.dluhKonec[y - 1];
    b.put(wsRZ, `${c}${rr.dluhZ}`, { f: `=${pc}${rr.dluhK}`, v: dz }, { fmt: KC });
    const uv = `MAX(0,${c}${rr.dluhZ}-$C$33)`; // úvěrová část dluhu
    const rule = `MIN(${uv},MAX($C$34,$C$36*${uv}))`;
    const withLetos = L && y === L.rok ? `MAX(${rule},N($C$35))` : rule;
    b.put(wsRZ, `${c}${rr.nove}`, { f: L && y === L.rok ? `=IF(${V}!${c}41="",N($C$37),${V}!${c}41)` : `=N(${V}!${c}41)`, v: fz.noveUvery[y] }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.splPrav}`, { f: `=MIN(${withLetos},${uv}+${c}${rr.nove})`, v: fz.splatkyPravidlo[y] }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.spl}`, { f: `=IF(${V}!${c}40="",${c}${rr.splPrav},${V}!${c}40)`, v: fz.splatky[y] }, { fmt: KC });
    const auto = `-(${c}${rr.saldo}+${c}${rr.nove}-${c}${rr.spl})`;
    b.put(wsRZ, `${c}${rr.zap}`, { f: `=IF(${V}!${c}42="",IF(${pc}${rr.bu}="",${auto},MIN(${auto},MAX(${pc}${rr.bu},0))),${V}!${c}42)`, v: bl.zmenaStavuUctu }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.dluhK}`, { f: `=MAX(0,${c}${rr.dluhZ}+${c}${rr.nove}-${c}${rr.spl})`, v: fz.dluhKonec[y] }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.fin}`, { f: `=${c}${rr.nove}-${c}${rr.spl}+${c}${rr.zap}`, v: bl.financovani }, { font: fBold, fmt: KC });
    b.put(wsRZ, `${c}${rr.bu}`, { f: `=IF(${pc}${rr.bu}="","",${pc}${rr.bu}-${c}${rr.zap})`, v: bl.stavUctu }, { fmt: KC });
    b.put(wsRZ, `${c}${rr.zbyva}`, { f: `=${c}${rr.saldo}+${c}${rr.fin}`, v: bl.rozdil }, { font: fBold, fmt: KC });
  }
  if (mc && r.prevodyMesta) {
    b.put(wsRZ, `A${MC_R.nadpis}`, `Převody od ${mestaGen(mc.mesto, mc.mestoNazev)} (položka 4137)`, { font: fBold });
    b.put(wsRZ, `A${MC_R.index}`, `  index sdílených daní města${r.pravidloMesta?.prevody.zpozdeni === 2 ? ' (předloňský rok)' : ''}`);
    b.put(wsRZ, `A${MC_R.prepis}`, '  zadané převody (návrh rozpočtu města)');
    b.put(wsRZ, `A${MC_R.prevody}`, '  převody od města ve výhledu');
    // Sdílené daně města roku t − zpoždění: z listu Vysledek (od skutečnosti roku před vyhláškou), starší
    // roky jako skutečnost z Monitoru města.
    const Lz = r.pravidloMesta?.prevody.zpozdeni ?? 0;
    const sdilMesta = (y: number): { f?: string; v: number } => {
      if (y >= B - 1 && y <= H) return { f: `${R}!${YC(y)}10`, v: y === B - 1 ? sdileneHist(y)! : rudY(y).celkem };
      return { v: sdileneHist(y) ?? 0 };
    };
    b.put(wsRZ, `A${MC_R.sdil}`, `  sdílené daně města roku t${Lz ? ` − ${Lz}` : ''} (sloupec C: výchozí bod ${rokZakladu - Lz})`);
    const s0 = sdilMesta(rokZakladu - Lz);
    if (s0.f) b.put(wsRZ, `C${MC_R.sdil}`, { f: `=${s0.f}`, v: s0.v }, { font: fLink, fmt: KC });
    else b.dat(wsRZ, `C${MC_R.sdil}`, s0.v, KC, `Monitor města – sdílené daně ${rokZakladu - Lz}`);
    const neklesa = !!r.pravidloMesta?.prevody.neklesa;
    for (const x of r.prevodyMesta) {
      const y = x.rok;
      const c = YC(y);
      const pc = YC(y - 1);
      const vTabulce = y - 1 >= PR; // předchozí rok je ve výhledu
      const sy = sdilMesta(y - Lz);
      if (sy.f) b.put(wsRZ, `${c}${MC_R.sdil}`, { f: `=${sy.f}`, v: sy.v }, { font: fLink, fmt: KC });
      else b.dat(wsRZ, `${c}${MC_R.sdil}`, sy.v, KC, `Monitor města – sdílené daně ${y - Lz}`);
      const raw = `IF($C$${MC_R.sdil}>0,${c}${MC_R.sdil}/$C$${MC_R.sdil},1)`;
      const ixF = y <= rokZakladu ? '=1' : !neklesa ? `=${raw}` : `=MAX(${raw},${vTabulce && y - 1 > rokZakladu ? `${pc}${MC_R.index}` : '1'})`;
      b.put(wsRZ, `${c}${MC_R.index}`, { f: ixF, v: x.index }, { fmt: '0.0000' });
      b.inp(wsRZ, `${c}${MC_R.prepis}`, input(v.prevodyPrepis, y), KC);
      // Bez zadání: předchozí rok × změna indexu (zadaná částka se přenese dál); rok výchozího bodu = očekávaná skutečnost.
      let auto: string;
      if (y <= rokZakladu) auto = zaklad4137(y);
      else {
        const ref = !vTabulce || y - 1 === rokZakladu ? (vTabulce ? `IF(${pc}${MC_R.prepis}="",${zaklad4137(y)},${pc}${MC_R.prepis})` : zaklad4137(y)) : `${pc}${MC_R.prevody}`;
        const i0 = vTabulce && y - 1 > rokZakladu ? `${pc}${MC_R.index}` : '1';
        auto = `IF(${i0}>0,${ref}*${c}${MC_R.index}/${i0},${ref})`;
      }
      b.put(wsRZ, `${c}${MC_R.prevody}`, { f: `=IF(${c}${MC_R.prepis}="",${auto},${c}${MC_R.prepis})`, v: x.castka }, { fmt: KC });
    }
    if (r.pravidloMesta) b.note(wsRZ, `A${MC_R.zdroj}`, `${r.pravidloMesta.prevody.popis} Zdroj: ${r.pravidloMesta.statut}.`);
  }
  b.note(wsRZ, 'A32', 'Rozdíl má být 0. Záporný = zůstatek na účtech nestačí a chybí zdroje (úvěr, dotace, úspora). ' + POZNAMKA_SKLADBA);
  wsRZ.views = [{ state: 'frozen', xSplit: 2, ySplit: 3 }];

  // =================================================================== Výhled pro zastupitelstvo (se vzorci)
  vyhledList(b, b.sheet('Vyhled', {}), obec, v, r, vychoziVolby(r), { RZ, YC });

  b.wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 1, visibility: 'visible' }];
  const buffer = (await b.wb.xlsx.writeBuffer()) as ArrayBuffer;
  return { buffer, ocekavane: b.ocekavane };
}

function dnvRowTotal(obec: ObecData): number {
  const n = obec.dnv?.skupiny.length ?? 0;
  const gl = 8 + n - 1;
  return gl + 2 + 1 + 1 + 2 + 1 + 1 + 1 + 1; // rInf, rFak, rZakl, (mezera), stavba, zahrada, dům, domy, celkem
}

export interface VolbyVyhledu {
  jednotka: Jednotka;
  odRoku: number;
  historie: boolean; // přidat skutečnost minulých let
  komentar: boolean;
  zdroje: boolean;
}

export const vychoziVolby = (r: Vysledek): VolbyVyhledu => ({ jednotka: '100tis', odRoku: r.prvniRok, historie: false, komentar: true, zdroje: true });

/** Řádky listu Rozpocet, na které výkaz odkazuje (sloupec roku = YC). */
const RZ_RADEK: Partial<Record<KlicRadku, number>> = {
  trida1: 5, sdilene: 6, dnv: 7, ostatniDanove: 8, trida2: 9, trida3: 10, trida4: 11, bezne: 13, kapitalove: 18,
  noveUvery: 25, splatky: 24, zmenaStavuUctu: 26, rozdil: 31, stavUctu: 29, dluh: 27,
};
const AKCE_HLAVICKA = 46;

/**
 * Rozpočtový výkaz pro zastupitelstvo: členění podle rozpočtové skladby, zaokrouhlený. Součty se sčítají
 * ze zaokrouhlených řádků a 8115 se dopočítá tak, aby rozdíl i po zaokrouhlení vyšel 0 (jako src/core/vykaz.ts).
 * S `ref` jsou buňky vzorce odkazující na list Rozpocet, jinak hodnoty.
 */
function vyhledList(b: Builder, ws: ExcelJS.Worksheet, obec: ObecData, v: Vstupy, r: Vysledek, vol: VolbyVyhledu, ref?: { RZ: string; YC: (y: number) => string }) {
  const B = r.prvniRok; // první rok výhledu (odhad), B + 1 = rozpočet
  const j = JEDNOTKY[vol.jednotka];
  const hist = vol.historie ? r.skutecnost : [];
  const proj = r.bilance.filter((x) => x.rok >= vol.odRoku);
  const sloupce = [...hist.map((x) => ({ b: x, hist: true })), ...proj.map((x) => ({ b: x, hist: false }))];
  const C = (i: number) => col(3 + i);
  ws.getColumn('A').width = 46;
  ws.getColumn('B').width = 16;
  sloupce.forEach((_, i) => (ws.getColumn(C(i)).width = 13));
  const prvni = proj[0]?.rok ?? B;
  const oznB = r.rozpocet.letos ? 'oček.' : 'odhad';
  b.put(ws, 'A1', `Střednědobý výhled rozpočtu – ${obec.mc ? druhCasti(obec.mc.mesto) : 'obec'} ${obec.nazev}`, { font: fTitle });
  b.put(ws, 'A2', `Rozpočet ${B + 1}, výhled ${v.horizont > B + 2 ? `${B + 2}–${v.horizont}` : v.horizont}${prvni <= B ? `, ${r.rozpocet.letos ? 'očekávaná skutečnost' : 'odhad'} ${B}` : ''}${hist.length ? `, skutečnost ${hist[0].rok}–${hist[hist.length - 1].rok}` : ''} · v ${j.popis}`, { font: fNote });
  b.header(ws, 4, sloupce.map((s2, i) => [C(i), s2.hist ? `${s2.b.rok} skut.` : s2.b.rok === B ? `${s2.b.rok} ${oznB}` : s2.b.rok === B + 1 ? `${s2.b.rok} rozpočet` : String(s2.b.rok)] as [string, string]), 'Ukazatel', 'Rozpočtová skladba');
  const fmt = vol.jednotka === 'Kc' ? KC : '#,##0;-#,##0;"0"';
  const radekKlice: Partial<Record<KlicRadku, number>> = {};
  let row = 5;
  let oddil = '';
  const nadpisy: Record<string, string> = { prijmy: 'PŘÍJMY', vydaje: 'VÝDAJE', financovani: 'FINANCOVÁNÍ', stav: 'STAVOVÉ ÚDAJE' };
  for (const rd of RADKY_VYKAZU) {
    if (rd.oddil !== oddil && nadpisy[rd.oddil]) b.section(ws, row++, nadpisy[rd.oddil], 2 + sloupce.length);
    oddil = rd.oddil;
    radekKlice[rd.klic] = row;
    const bold = !!rd.soucet;
    b.put(ws, `A${row}`, (rd.uroven ? '   ' : '') + rd.nazev, { font: bold ? fBold : rd.uroven ? fNote : font });
    b.put(ws, `B${row}`, rd.kod ?? '', { font: fNote });
    row++;
  }
  const R_ = radekKlice as Record<KlicRadku, number>;
  sloupce.forEach((s2, i) => {
    const c = C(i);
    const z = zaokrouhlenyVykaz(s2.b, vol.jednotka);
    const zaokr = (src: string) => `ROUND((${src})/${j.krok},0)*${j.krok}/${j.delitel}`;
    for (const rd of RADKY_VYKAZU) {
      const k = rd.klic;
      const cell = `${c}${R_[k]}`;
      const val = z[k];
      const st = { font: rd.soucet ? fBold : rd.uroven ? fNote : font, fmt };
      // Dluh, který výchozí rozpočet části neuvádí, zůstane prázdný (ne 0).
      if (k === 'dluh' && dluhNezadan(obec)) continue;
      if (!ref || s2.hist) {
        b.put(ws, cell, val, st);
        continue;
      }
      const rc = ref.YC(s2.b.rok);
      const RZr = (kk: KlicRadku) => `${ref.RZ}!${rc}${RZ_RADEK[kk]}`;
      let f: string;
      switch (k) {
        // Daňové příjmy = součet zaokrouhlených podřádků (jako ve Zprávě).
        case 'trida1': f = `=${c}${R_.sdilene}+${c}${R_.dnv}+${c}${R_.ostatniDanove}`; break;
        case 'prijmy': f = `=${c}${R_.trida1}+${c}${R_.trida2}+${c}${R_.trida3}+${c}${R_.trida4}`; break;
        case 'vydaje': f = `=${c}${R_.bezne}+${c}${R_.kapitalove}`; break;
        case 'saldo': f = `=${c}${R_.prijmy}-${c}${R_.vydaje}`; break;
        case 'splatky': f = '=' + zaokr(`-${RZr('splatky')}`); break;
        case 'zmenaStavuUctu': f = `=IF(ABS(${RZr('rozdil')})<0.5,-(${c}${R_.saldo}+${c}${R_.noveUvery}+${c}${R_.splatky}),${zaokr(RZr('zmenaStavuUctu'))})`; break;
        case 'financovani': f = `=${c}${R_.noveUvery}+${c}${R_.splatky}+${c}${R_.zmenaStavuUctu}`; break;
        case 'rozdil': f = `=${c}${R_.saldo}+${c}${R_.financovani}`; break;
        case 'stavUctu': f = `=IF(${RZr('stavUctu')}="","",${zaokr(RZr('stavUctu'))})`; break;
        default: f = '=' + zaokr(RZr(k));
      }
      b.put(ws, cell, { f, v: val ?? undefined }, st);
    }
  });
  let n = row + 1;
  if (vol.komentar && v.komentar.trim()) {
    b.put(ws, `A${n++}`, 'Komentář', { font: fBold });
    for (const line of v.komentar.split(/\n/)) b.put(ws, `A${n++}`, line, { wrap: false });
    n++;
  }
  b.put(ws, `A${n++}`, POZNAMKA_SKLADBA, { font: fNote });
  if (vol.jednotka !== 'Kc') b.put(ws, `A${n++}`, `Každý řádek je zaokrouhlen samostatně; součty jsou součty zaokrouhlených řádků a změna stavu na účtech (8115) je dopočtena tak, aby rozdíl byl 0.`, { font: fNote });
  if (vol.zdroje) {
    b.put(ws, `A${n++}`, `Zdroje: sdílené daně podle predikce MF (${sp_datum(r)}) a vyhlášky MF č. ${obec.vychoziVyhlaska.cislo} Sb.; ${obec.mc?.rucni ? `výchozí rozpočet ${obec.mc.rucni.rok}: ${popisZdroje(obec.mc.rucni)}` : `skutečnost a stav účtů z Monitoru státní pokladny – zdroj dat MF ČR (${datumCz(obec.monitor.zdroj.datum)})`}; daň z nemovitých věcí podle vyhlášek ${obec.mc ? mestaGen(obec.mc.mesto, obec.mc.mestoNazev) : 'obce'}.`, { font: fNote });
    b.put(ws, `A${n++}`, 'Zpracováno na webu „Střednědobý výhled obce“; MF ho nevydává ani nepodporuje.', { font: fNote });
  }
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1 } as any;
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];
}

/** 2026-12-01 → 1. 12. 2026 (jiný text beze změny). */
const datumCz = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().map(Number).join('. ') : d);
const sp_datum = (r: Vysledek) => {
  const d = r.predikceDatum;
  return d ? new Date(d).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' }) : 'MF';
};

/** Celý sešit se vzorci (pro web). */
export async function excelSeVzorci(sp: SpolecnaData, obec: ObecData, v: Vstupy, r: Vysledek): Promise<ArrayBuffer> {
  return (await vytvorExcel(sp, obec, v, r)).buffer;
}

/** Výhled pro zastupitelstvo: jeden list, hodnoty, volby jednotek a let. */
export async function vyhledProZastupitelstvo(_sp: SpolecnaData, obec: ObecData, v: Vstupy, r: Vysledek, volby?: Partial<VolbyVyhledu>): Promise<ArrayBuffer> {
  const b = new Builder(true);
  const ws = b.sheet('Vyhled', {});
  vyhledList(b, ws, obec, v, r, { ...vychoziVolby(r), ...volby });
  return (await b.wb.xlsx.writeBuffer()) as ArrayBuffer;
}
