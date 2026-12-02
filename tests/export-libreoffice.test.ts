// Export do Excelu: sešit se uloží BEZ hodnot vzorců, LibreOffice ho přepočítá a každá buňka
// se vzorcem se porovná s hodnotou z výpočetního jádra. Tím se ověří, že vzorce v Excelu
// počítají totéž co web. Vyžaduje LibreOffice (soffice); bez něj se test přeskočí.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { vytvorExcel, vyhledProZastupitelstvo } from '../src/export/xlsx';
import { vypocet } from '../src/core/vyhled';
import { vychoziVstupy } from '../src/core/vstupy';
import type { Vstupy } from '../src/core/types';
import { drinov, drinovPlne, spolecna, spolecnaPlna } from './helpers';
import { keStavu, stavZKlice } from '../src/core/stav';
import { casti, ciselnik, loadMc, loadObec, monitorSoubor } from '../scripts/build-data';
import { obecSRucnimRozpoctem, predvyplneniCasti, rokRucnihoZadani } from '../src/core/mc';
import { prvniRokVyhledu } from '../src/core/roky';

const soffice = ['/usr/bin/soffice', '/usr/bin/libreoffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'].find(existsSync);
const TMP = join(process.cwd(), '.tmp', 'lo-test');

function profile(): string {
  const dir = join(TMP, 'profile');
  mkdirSync(join(dir, 'user'), { recursive: true });
  // Vynutí přepočet vzorců při načtení OOXML (výchozí je „nikdy“).
  writeFileSync(
    join(dir, 'user', 'registrymodifications.xcu'),
    `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="ODFRecalcMode" oor:op="fuse"><value>0</value></prop></item>
</oor:items>`,
  );
  return 'file://' + dir;
}

type Hodnoty = Record<string, Record<string, number | string | null>>;

/** Hodnoty buněk přímo z XML (ExcelJS při čtení zahazuje nulové výsledky vzorců). */
async function ctiHodnoty(file: string): Promise<Hodnoty> {
  const zip = await JSZip.loadAsync(readFileSync(file));
  const wbXml = await zip.file('xl/workbook.xml')!.async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
  const ssXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? '';
  const shared = [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
  const dec = (x: string) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const out: Hodnoty = {};
  for (const m of wbXml.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const target = rels.match(new RegExp(`Id="${m[2]}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${m[2]}"`))![1];
    const xml = await zip.file('xl/' + target.replace(/^\/?xl\//, ''))!.async('string');
    const cells: Record<string, number | string | null> = {};
    for (const c of xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const t = c[2].match(/t="([^"]+)"/)?.[1];
      const v = c[3]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (v == null) cells[c[1]] = null;
      else if (t === 's') cells[c[1]] = shared[Number(v)];
      else if (t === 'str' || t === 'inlineStr') cells[c[1]] = dec(v);
      else if (t === 'b') cells[c[1]] = v === '1' ? 'TRUE' : 'FALSE';
      else cells[c[1]] = Number(v);
    }
    out[dec(m[1])] = cells;
  }
  return out;
}

async function prepocti(name: string, buf: ArrayBuffer): Promise<Hodnoty> {
  const inDir = join(TMP, 'in');
  const outDir = join(TMP, 'out');
  mkdirSync(inDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  const f = join(inDir, `${name}.xlsx`);
  writeFileSync(f, Buffer.from(buf));
  execFileSync(soffice!, [`-env:UserInstallation=${profile()}`, '--headless', '--norestore', '--convert-to', 'xlsx', '--outdir', outDir, f], { stdio: 'pipe', timeout: 120000 });
  return ctiHodnoty(join(outDir, `${name}.xlsx`));
}

function porovnej(wb: Hodnoty, ocekavane: Record<string, number | string>) {
  const chyby: string[] = [];
  let n = 0;
  for (const [key, exp] of Object.entries(ocekavane)) {
    const [sheet, ref] = key.split('!');
    const got = wb[sheet]?.[ref];
    n++;
    if (typeof exp === 'number') {
      const g = typeof got === 'number' ? got : Number(got);
      const tol = Math.max(1e-6, Math.abs(exp) * 1e-9);
      if (got == null || !Number.isFinite(g) || Math.abs(g - exp) > tol) chyby.push(`${key}: LibreOffice ${got} ≠ jádro ${exp}`);
    } else if (String(got ?? '') !== exp) {
      chyby.push(`${key}: LibreOffice "${got}" ≠ jádro "${exp}"`);
    }
  }
  return { chyby, n };
}

const varianty: [string, Partial<Vstupy>][] = [
  ['vychozi', {}],
  [
    'zmeny',
    {
      scenar: 'konzervativni', horizont: 2032, prepocetSumyZaku: true, kalibraceVynechane: [2022], dnvDolniOdhad: true,
      detiMSRoky: { 2027: 22 }, zaciZSRoky: { 2028: 30 }, kapitalove: { 2027: 4_000_000 }, bezneZmeny: { 2028: 250_000 },
      splatkyPrepis: { 2027: 1_800_000 }, noveUvery: { 2028: 3_000_000 }, zmenaStavuUctu: { 2027: 1_000_000 },
      akce: [{ nazev: 'Chodník', rok: 2028, castka: 9_000_000 }, { nazev: 'Hřiště', rok: 2029, castka: 500_000 }],
      dotace: [{ nazev: 'Chodník (IROP)', rok: 2029, castka: 2_000_000 }, { nazev: 'Hasiči', rok: 2030, castka: 300_000 }],
      prijmyPrepis: { '4': { 2027: 2_500_000 } }, jednorazoveVypnute: ['5339'], dnvKoef: { st_a: { 2029: 4.0 } }, dnvDum: { dalsichPodlazi: 1 },
    },
  ],
  ['bez_inflace_a_kalibrace', { dnvInflacniKoef: false, kalibrace: false, bezJednorazovych: false, horizont: 2028 }],
];

describe.skipIf(!soffice)('export do Excelu – přepočet v LibreOffice = výpočetní jádro', () => {
  rmSync(TMP, { recursive: true, force: true });
  for (const [name, over] of varianty) {
    it(`varianta „${name}“: všechny vzorce dávají hodnoty jádra`, async () => {
      const v = { ...vychoziVstupy(drinov), ...over } as Vstupy;
      const r = vypocet(spolecna, drinov, v);
      const { buffer, ocekavane } = await vytvorExcel(spolecna, drinov, v, r, { cacheHodnoty: false });
      const wb = await prepocti(name, buffer);
      const { chyby, n } = porovnej(wb, ocekavane);
      console.log(`varianta ${name}: porovnáno ${n} buněk se vzorcem`);
      expect(n).toBeGreaterThan(300);
      expect(chyby.slice(0, 15)).toEqual([]);
    });
  }

  // Obce bez ruční konfigurace (DNV z RÚIAN a vyhlášek obce, Monitor z extraktů): spustí se jen tam,
  // kde jsou hromadná data Monitoru (npm run data:monitor-hromadne), jinak se přeskočí.
  for (const [kod, nazev] of [['529621', 'Divišov'], ['554782', 'Praha'], ['582786', 'Brno']]) {
    const ico = ciselnik().get(kod)?.ico;
    it.skipIf(!ico || !monitorSoubor(ico))(`obec ${nazev}: všechny vzorce dávají hodnoty jádra`, async () => {
      const obec = loadObec(kod);
      const v = vychoziVstupy(obec);
      const r = vypocet(spolecnaPlna, obec, v);
      const { buffer, ocekavane } = await vytvorExcel(spolecnaPlna, obec, v, r, { cacheHodnoty: false });
      const wb = await prepocti(`obec_${kod}`, buffer);
      const { chyby, n } = porovnej(wb, ocekavane);
      console.log(`obec ${nazev}: porovnáno ${n} buněk se vzorcem`);
      expect(n).toBeGreaterThan(300);
      expect(chyby.slice(0, 15)).toEqual([]);
    });
  }

  // Městské části: Praha 1 (Monitor, převody od města s ručním přepisem) a Brno-střed (ručně zadaný rozpočet).
  // Potřebuje Monitor měst z hromadného zpracování (Praha, Brno, Ostrava, Plzeň).
  it.skipIf(!['00064581', '44992785', '00845451', '00075370'].every((ico) => monitorSoubor(ico)))('městské části: všechny vzorce dávají hodnoty jádra', async () => {
    const p1 = loadMc('500054');
    const brno = [...casti().values()].find((c) => c.nazev === 'Brno-Střed')!;
    const bs0 = loadMc(brno.kod);
    const bs = obecSRucnimRozpoctem(bs0, { rok: rokRucnihoZadani(bs0), hodnoty: { '4137': 180e6, '1o': 12e6, '2': 40e6, '4o': 15e6, '50': 120e6, '5o': 110e6, '6': 20e6, stav_bu: 60e6 } });
    const P1 = prvniRokVyhledu(p1);
    const PB = prvniRokVyhledu(bs);
    const scen: [string, typeof p1, Partial<Vstupy>][] = [
      ['praha1', p1, { prevodyPrepis: { [P1 + 1]: 9e8 } }],
      ['praha1_konz', p1, { scenar: 'konzervativni', kalibrace: false, prevodyPrepis: { [P1]: 8e8, [P1 + 2]: 1e9 } }],
      ['brno_stred', bs, {}],
      ['brno_stred_prepis', bs, { prevodyPrepis: { [PB]: 200e6 }, scenar: 'konzervativni' }],
      ...([['moap_cityvizor', 'Ostrava-Moravská Ostrava a Přívoz'], ['plzen1', 'Plzeň 1']] as const).flatMap(([n, nazev]) => {
        const o = loadMc([...casti().values()].find((c) => c.nazev === nazev)!.kod);
        const p = predvyplneniCasti(o);
        return p ? [[n, obecSRucnimRozpoctem(o, p), { domyDokoncene: { [PB]: 10 } }] as [string, typeof p1, Partial<Vstupy>]] : [];
      }),
    ];
    for (const [nazev, obec, over] of scen) {
      const v = { ...vychoziVstupy(obec), ...over } as Vstupy;
      const r = vypocet(spolecnaPlna, obec, v);
      const { buffer, ocekavane } = await vytvorExcel(spolecnaPlna, obec, v, r, { cacheHodnoty: false });
      const wb = await prepocti(`mc_${nazev}`, buffer);
      const { chyby, n } = porovnej(wb, ocekavane);
      console.log(`${nazev}: porovnáno ${n} buněk se vzorcem`);
      expect(n).toBeGreaterThan(200);
      expect(chyby.slice(0, 15)).toEqual([]);
    }
  });

  // Koeficient velikosti nového domu měněný registrem (řada po letech) – i v paměti k dřívějšímu datu.
  it('nové domy s koeficientem velikosti z registru: vzorce dávají hodnoty jádra', async () => {
    const pripady: [string, string, string | null, Record<number, number>][] = [
      ['straz', '561207', null, { 2025: 20 }],
      ['kamyk', '540439', null, { 2025: 20 }],
      ['radoun_2025_09', '509108', '2025-09', { 2025: 10 }],
      ['straz_vymazano', '561207', null, { 2025: 20 }],
    ];
    for (const [nazev, kod, stav, domy] of pripady) {
      if (!ciselnik().get(kod) || !monitorSoubor(ciselnik().get(kod)!.ico)) continue;
      const d = stav ? keStavu(spolecnaPlna, loadObec(kod), stavZKlice(stav)!) : { sp: spolecnaPlna, obec: loadObec(kod) };
      // Vymazaná pole parametrů domu (null) = 0.
      const dnvDum = nazev.endsWith('vymazano') ? ({ zastavenaPlocha: null, koefVelikosti: null } as unknown as Vstupy['dnvDum']) : {};
      const v = { ...vychoziVstupy(d.obec), domyDokoncene: domy, dnvDum } as Vstupy;
      const r = vypocet(d.sp, d.obec, v);
      const { buffer, ocekavane } = await vytvorExcel(d.sp, d.obec, v, r, { cacheHodnoty: false });
      const wb = await prepocti(`kv_${nazev}`, buffer);
      const { chyby } = porovnej(wb, ocekavane);
      expect(chyby.slice(0, 10)).toEqual([]);
    }
  });

  // Paměť: výhled k dřívějšímu měsíci. Květen 2025 = výhled začíná rokem po vyhlášce (250/2024, staré
  // váhy a prostý počet žáků); září 2025 = nová vyhláška 301/2025; leden–březen 2026 = model z 301/2025.
  for (const k of ['2025-02', '2025-05', '2025-09', '2026-01', '2026-02', '2026-03']) {
    it(`stav dat ${k}: všechny vzorce dávají hodnoty jádra`, async () => {
      const d = keStavu(spolecnaPlna, drinovPlne, stavZKlice(k)!);
      const v = { ...vychoziVstupy(d.obec), akce: [{ nazev: 'Chodník', rok: Number(k.slice(0, 4)) + 1, castka: 3_000_000 }] } as Vstupy;
      const r = vypocet(d.sp, d.obec, v);
      const { buffer, ocekavane } = await vytvorExcel(d.sp, d.obec, v, r, { cacheHodnoty: false });
      const wb = await prepocti(`stav_${k}`, buffer);
      const { chyby, n } = porovnej(wb, ocekavane);
      console.log(`stav ${k}: porovnáno ${n} buněk se vzorcem`);
      expect(n).toBeGreaterThan(300);
      expect(chyby.slice(0, 15)).toEqual([]);
    });
  }

  it('sešit s uloženými hodnotami: sdílené daně Dřínova 2026–2030 jako v referenčním Excelu', async () => {
    // Orákulum referenčního Excelu: konstantní celostátní součet žáků (bez přepočtu po skončení +10).
    const v = { ...vychoziVstupy(drinov), domyDokoncene: { 2027: 2, 2028: 5, 2029: 6 }, prepocetSumyZaku: false } as Vstupy;
    const r = vypocet(spolecna, drinov, v);
    const { buffer } = await vytvorExcel(spolecna, drinov, v, r);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet('Vysledek')!;
    const vals = ['E', 'F', 'G', 'H', 'I'].map((c) => Math.round((ws.getCell(`${c}10`).value as any).result));
    expect(vals).toEqual([10678961, 10762622, 11549818, 12546375, 13689445]);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Navod', 'Vstupy', 'Vysledek', 'Rozpocet', 'Vyhled', 'Overeni', 'DNV_detail', 'Polozky', 'Zakon_a_data']);
  });

  it('výhled pro zastupitelstvo: jeden list, 100 tis. Kč, rozdíl 0; volby jednotek a historie', async () => {
    const v = { ...vychoziVstupy(drinov), komentar: 'Priorita: chodník k MŠ.' } as Vstupy;
    const r = vypocet(spolecna, drinov, v);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await vyhledProZastupitelstvo(spolecna, drinov, v, r));
    expect(wb.worksheets.length).toBe(1);
    const ws = wb.worksheets[0];
    const radek = (nazev: string) => { let n = 0; ws.eachRow((row, i) => { if (String(row.getCell(1).value).trim().startsWith(nazev)) n = i; }); return n; };
    const rozdil = ws.getRow(radek('Kontrola: saldo'));
    for (let c = 3; c <= 7; c++) expect(rozdil.getCell(c).value).toBe(0);
    // 2027 (výchozí bod = očekávaná skutečnost 2026); součet zaokrouhlených řádků (daňové = sdílené + DNV + ostatní)
    expect(ws.getRow(radek('Příjmy celkem')).getCell(4).value).toBe(13900);
    let komentar = false;
    ws.eachRow((row) => { if (row.getCell(1).value === 'Priorita: chodník k MŠ.') komentar = true; });
    expect(komentar).toBe(true);
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(await vyhledProZastupitelstvo(spolecna, drinov, v, r, { jednotka: 'Kc', historie: true }));
    const ws2 = wb2.worksheets[0];
    expect(ws2.getRow(4).getCell(3).value).toBe('2022 skut.');
    let n = 0; ws2.eachRow((row, i) => { if (String(row.getCell(1).value).startsWith('Příjmy celkem')) n = i; });
    expect(ws2.getRow(n).getCell(6).value).toBe(34054697); // 2025 skutečnost (součet řádků zaokrouhlených na Kč)
  });
});
