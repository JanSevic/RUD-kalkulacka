import { druhCasti, dluhNezadan, mestaGen, mestoNom, popisZdroje } from '../core/mc';
import { useMemo, useState } from 'preact/hooks';
import { KRIZE, krizovyTest, type VysledekKrize } from '../core/krize';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import type { Vysledek } from '../core/vyhled';
import { JEDNOTKY, POZNAMKA_SKLADBA, RADKY_VYKAZU, zaokrouhlenyVykaz, type Jednotka, type KlicRadku } from '../core/vykaz';
import { NumIn } from './components';
import { datum, kc, num, odLedna, pct } from './format';
import type { Nastav } from './Prehled';

const EDITOVATELNE: Partial<Record<KlicRadku, 'prijmy3' | 'prijmy4' | 'kapitalove'>> = { trida3: 'prijmy3', trida4: 'prijmy4', kapitalove: 'kapitalove' };

export function Zprava(props: { sp: SpolecnaData; obec: ObecData; v: Vstupy; set: Nastav; r: Vysledek; exportuj: (j: Jednotka, odRoku: number) => void }) {
  const { obec, v, set, r, sp } = props;
  const B = r.prvniRok;
  const [jednotka, setJednotka] = useState<Jednotka>('100tis');
  const [odRoku, setOdRoku] = useState(B);
  const J = JEDNOTKY[jednotka];
  const roky = r.bilance.filter((b) => b.rok >= odRoku);
  // Jen domy, které se v horizontu výhledu projeví (dokončené nejpozději rok před jeho koncem).
  const domyVHorizontu = Object.entries(v.domyDokoncene).filter(([y, x]) => x && Number(y) < v.horizont);
  const domy = domyVHorizontu.map(([y, x]) => `${x} v roce ${y}`);
  const domyCelkem = domyVHorizontu.reduce<number>((s, [, x]) => s + (x ?? 0), 0);
  const bt = r.rud.backtest.roky;
  // 1 rodinný dům, 2–4 rodinné domy, 5 a více rodinných domů
  const domuText = (n: number) => (n === 1 ? 'rodinný dům' : n >= 2 && n <= 4 ? 'rodinné domy' : 'rodinných domů');
  const kdo = obec.mc ? druhCasti(obec.mc.mesto) : 'obec';
  const oznaceniB = r.rozpocet.letos ? `očekávané skutečnosti ${B}` : `odhadu ${B}`;
  const koho = obec.mc ? mestaGen(obec.mc.mesto, obec.mc.mestoNazev) : 'obce';
  const vyhlaskyDnv = `vyhlášek ${koho}`;
  const f = r.rozpocet.financovani;
  const posl = r.bilance[r.bilance.length - 1];
  const krize = useMemo(() => KRIZE.map((k) => krizovyTest(sp, obec, v, r, k)).filter((x): x is VysledekKrize => !!x), [sp, obec, v, r]);

  const ulozPrepis = (k: KlicRadku, rok: number, x: number | null) => {
    const kc_ = x == null ? null : x * J.delitel;
    const e = EDITOVATELNE[k];
    if (e === 'kapitalove') set('kapitalove', { ...v.kapitalove, [rok]: kc_ });
    else if (e) {
      const t = e === 'prijmy3' ? '3' : '4';
      set('prijmyPrepis', { ...v.prijmyPrepis, [t]: { ...(v.prijmyPrepis[t] ?? {}), [rok]: kc_ } });
    }
  };
  const prepsano = (k: KlicRadku, rok: number) => {
    const e = EDITOVATELNE[k];
    if (e === 'kapitalove') return v.kapitalove[rok] != null;
    if (e) return v.prijmyPrepis[e === 'prijmy3' ? '3' : '4']?.[rok] != null;
    return false;
  };

  const oddily: Record<string, string> = { prijmy: 'PŘÍJMY', vydaje: 'VÝDAJE', financovani: 'FINANCOVÁNÍ' };
  let oddil = '';
  return (
    <div class="zprava-bg">
      <div class="zprava-nastroje noprint">
        <label for="z-j">Jednotky</label>
        <select id="z-j" class="in" value={jednotka} onChange={(e) => setJednotka((e.target as HTMLSelectElement).value as Jednotka)}>
          {(Object.keys(JEDNOTKY) as Jednotka[]).map((j) => <option key={j} value={j}>{JEDNOTKY[j].popis}</option>)}
        </select>
        <label for="z-o">Období</label>
        <select id="z-o" class="in" value={odRoku} onChange={(e) => setOdRoku(Number((e.target as HTMLSelectElement).value))}>
          <option value={B}>{B}–{v.horizont}</option>
          <option value={B + 1}>{B + 1}–{v.horizont}</option>
        </select>
        <span class="grow" />
        <button type="button" class="btn" onClick={() => window.print()}>Tisk / PDF</button>
        <button type="button" class="btn primary" onClick={() => props.exportuj(jednotka, odRoku)}>Stáhnout výhled (.xlsx)</button>
      </div>

      <article class="dokument">
        <div class="small muted" style="text-transform:uppercase;letter-spacing:.06em">{obec.mc ? `${kdo} ${obec.nazev} · ${mestoNom(obec.mc.mesto, obec.mc.mestoNazev)}` : `Obec ${obec.nazev} · okres ${obec.okres}`}</div>
        <h1>Střednědobý výhled rozpočtu na {v.horizont > B + 2 ? `roky ${B + 2}–${v.horizont}` : `rok ${v.horizont}`}</h1>
        <p class="muted">včetně rozpočtu na rok {B + 1}{odRoku <= B ? ` a ${oznaceniB}` : ''}</p>

        <h2>1. Výchozí předpoklady</h2>
        <p class="veta">
          {!obec.mc && (
            <>
              Mateřské školy obce navštěvuje{' '}
              <NumIn label="Děti v MŠ" value={v.detiMS} onChange={(x) => set('detiMS', x ?? 0)} /> dětí a základní školy{' '}
              <NumIn label="Žáci ZŠ" value={v.zaciZS} onChange={(x) => set('zaciZS', x ?? 0)} /> žáků.{' '}
            </>
          )}
          {domyCelkem > 0
            ? <>Dokončí se {domyCelkem} {domuText(domyCelkem)} ({domy.join(', ')}), v každém bydlí v průměru <NumIn label="Obyvatel na dům" decimals={1} value={v.obyvatelNaDum} onChange={(x) => set('obyvatelNaDum', x ?? 0)} /> obyvatele.{' '}</>
            : 'Nepočítá se s novými rodinnými domy. '}
          {v.akce.length ? `Plánované investice: ${v.akce.map((a) => `${a.nazev || 'akce'} (${a.rok}, ${kc(a.castka)} Kč)`).join('; ')}.` : 'Investiční akce zatím nejsou zadané.'}{' '}
          {v.dotace.length ? `Očekávané dotace: ${v.dotace.map((a) => `${a.nazev || 'dotace'} (${a.rok}, ${kc(a.castka)} Kč)`).join('; ')}.` : ''}
        </p>
        <p class="muted" style="margin-top:8px;font-size:14px">
          {obec.mc
            ? `Sdílené daně dostává město (zákon č. 243/2000 Sb., § 4). Převody od ${mestaGen(obec.mc.mesto, obec.mc.mestoNazev)} (položka 4137) se odvozují od sdílených daní města podle predikce Ministerstva financí (${datum(sp.predikce.zdroj[0].datum)}) a vyhlášky MF č. ${obec.vychoziVyhlaska.cislo} Sb.${r.pravidloMesta ? ` ${r.pravidloMesta.prevody.popis}` : ''}${r.prevodyMesta?.some((x) => x.prepsano) ? ` Převody v letech ${r.prevodyMesta.filter((x) => x.prepsano).map((x) => x.rok).join(', ')} jsou zadané ručně.` : ''}`
            : <>Sdílené daně vycházejí z predikce Ministerstva financí ({datum(sp.predikce.zdroj[0].datum)}) a z procenta obce podle vyhlášky MF č. {obec.vychoziVyhlaska.cislo} Sb.
              {bt.length > 0 && ` Model se za roky ${bt[0].rok}–${bt[bt.length - 1].rok} od skutečnosti liší nejvýš o ${num(Math.max(...bt.map((x) => Math.abs(1 - x.pomer))) * 100, 1)} %.`}</>}
          {' '}Ostatní příjmy a výdaje vycházejí {r.rozpocet.letos ? `z očekávané skutečnosti ${r.rozpocet.letos.rok} (${odLedna(r.rozpocet.letos.mesic)} podle Monitoru a obvyklý zbytek roku)` : `ze skutečnosti ${r.rozpocet.posledniRok}`}, u mimořádných položek z mediánu předchozích let. Ostatní daňové a nedaňové příjmy a běžné výdaje dál rostou s inflací (platy s mzdami) podle predikce MF, běžné výdaje navíc o {num((v.korekceVydaju ?? 0) * 100, 1)} % ročně (obvyklý růst nad inflaci); kapitálové příjmy a dotace zůstávají na výchozí úrovni.
          {r.dnv && (obec.dnv?.bezVyhlasek
            ? ` Daň z nemovitých věcí: vyhlášky ${koho} o koeficientech nejsou načtené – ${obec.dnv.koefFs ? 'koeficienty podle registru Finanční správy' : 'počítá se s místním koeficientem 1,0'}.`
            : obec.dnv?.varovani?.length
              ? ` Daň z nemovitých věcí: koeficienty podle ${vyhlaskyDnv}; ${obec.dnv.varovani.length > 1 ? 'vyhlášky' : 'vyhlášku'} ${obec.dnv.varovani.map((x) => x.vyhlaska).join(', ')} je třeba ověřit.`
              : ` Daň z nemovitých věcí odpovídá platným ${obec.mc ? `vyhláškám ${mestaGen(obec.mc.mesto, obec.mc.mestoNazev)}` : 'vyhláškám obce'} o koeficientech.`)}
        </p>

        <h2>2. Rekapitulace ({J.zkratka})</h2>
        <div class="scroll">
          <table class="vykaz">
            <thead><tr><th>Ukazatel</th>{roky.map((b) => <th key={b.rok}>{b.rok === B ? `${b.rok} ${r.rozpocet.letos ? 'oček.' : 'odhad'}` : b.rok === B + 1 ? `${b.rok} rozpočet` : b.rok}</th>)}</tr></thead>
            <tbody>
              {RADKY_VYKAZU.map((rd) => {
                const head = rd.oddil !== oddil && oddily[rd.oddil];
                oddil = rd.oddil;
                const cls = rd.klic === 'saldo' ? 'saldo' : rd.klic === 'rozdil' ? 'rozdil' : rd.soucet ? 'soucet' : rd.uroven ? 'sub' : '';
                return (
                  <>
                    {head && <tr class="oddil" key={'o' + rd.oddil}><td colSpan={roky.length + 1}>{oddily[rd.oddil]}</td></tr>}
                    {rd.oddil === 'stav' && rd.klic === 'stavUctu' && <tr key="mez"><td colSpan={roky.length + 1} style="border:0;height:8px" /></tr>}
                    <tr class={cls} key={rd.klic}>
                      <td>{rd.nazev}</td>
                      {roky.map((b) => {
                        const x = rd.klic === 'dluh' && dluhNezadan(obec) ? null : zaokrouhlenyVykaz(b, jednotka)[rd.klic];
                        if (EDITOVATELNE[rd.klic]) {
                          return <td key={b.rok} class="n"><NumIn label={`${rd.nazev} ${b.rok}`} value={x} zmeneno={prepsano(rd.klic, b.rok)} onChange={(y) => ulozPrepis(rd.klic, b.rok, y)} /></td>;
                        }
                        return <td key={b.rok} class={`n ${rd.klic === 'rozdil' && x ? 'neg' : ''}`}>{x == null ? '' : kc(x)}</td>;
                      })}
                    </tr>
                  </>
                );
              })}
            </tbody>
          </table>
        </div>
        <p class="pozn">{POZNAMKA_SKLADBA} {jednotka !== 'Kc' && 'Každý řádek je zaokrouhlen samostatně; součty jsou součty zaokrouhlených řádků a změna stavu na účtech je dopočtena tak, aby rozdíl byl 0.'} <span class="noprint">Rámeček = lze přepsat (projeví se i v Přehledu).</span></p>

        <h2>3. Dlouhodobé závazky</h2>
        <p>
          {dluhNezadan(obec) && !r.bilance.some((b) => b.noveUvery || b.splatky)
            ? 'Úvěry výchozí rozpočet neuvádí.'
            : f.dluhPocatek - f.ostatniZavazky < 0.5 && !r.bilance.some((b) => b.noveUvery || b.splatky)
              ? `${kdo[0].toUpperCase()}${kdo.slice(1)} nemá úvěry${f.ostatniZavazky > 0.5 ? ` (jiné dlouhodobé závazky ${kc(f.ostatniZavazky)} Kč se nesplácejí)` : ''}.`
              : <>Zůstatek úvěrů k 31. 12. {r.rozpocet.posledniRok} činil {kc(Math.max(0, f.dluhPocatek - f.ostatniZavazky))} Kč{f.ostatniZavazky > 0.5 && ` (jiné dlouhodobé závazky ${kc(f.ostatniZavazky)} Kč se nesplácejí)`}. Do konce roku {v.horizont} {kdo} splatí {kc(r.bilance.reduce((s, b) => s + b.splatky, 0))} Kč
              {r.bilance.some((b) => b.noveUvery) && ` a načerpá nové úvěry ${kc(r.bilance.reduce((s, b) => s + b.noveUvery, 0))} Kč`}; zůstatek k 31. 12. {v.horizont} bude {kc(Math.max(0, posl.dluh - f.ostatniZavazky))} Kč.
              {f.poHorizontu.zbyva > 0.5 && ` Při splátce ${kc(f.poHorizontu.splatka)} Kč ročně budou úvěry splaceny v roce ${f.poHorizontu.splacenoVRoce} (§ 3 odst. 2 zákona č. 250/2000 Sb.).`}</>}
          {posl.stavUctu != null && ` Prostředky na účtech k 31. 12. ${v.horizont}: ${kc(posl.stavUctu)} Kč.`}
        </p>

        {krize.length > 0 && (
          <>
            <h2>4. Krizový test</h2>
            <p>
              {krize.map((x, i) => (
                <span key={x.krize.id}>
                  {i === 0
                    ? `Kdyby sdílené daně${obec.mc ? ' města' : ''} v roce ${x.rok} propadly ${x.krize.nazev} (o ${pct(x.krize.propad)}) a dál rostly podle predikce MF z nižší úrovně, byly by příjmy za roky ${B}–${v.horizont} nižší o ${kc(x.vypadek)} Kč`
                    : ` Při propadu ${x.krize.nazev} (o ${pct(x.krize.propad)}) by byly nižší o ${kc(x.vypadek)} Kč`}
                  {x.stavKonec != null && ` a prostředky na účtech k 31. 12. ${v.horizont} by činily ${kc(x.stavKonec)} Kč`}
                  {x.chybi > 0.5 ? `; chybělo by ${kc(x.chybi)} Kč (${x.rokyChybi.join(', ')}).` : '.'}
                </span>
              ))}
            </p>
          </>
        )}

        <h2>{krize.length > 0 ? 5 : 4}. Komentář</h2>
        <label for="z-kom" class="sr">Komentář pro zastupitele</label>
        <textarea id="z-kom" class={`in${v.komentar.trim() ? '' : ' noprint'}`} rows={4} placeholder="Volný text obce: priority, rizika, plánované akce…" value={v.komentar} onInput={(e) => set('komentar', (e.target as HTMLTextAreaElement).value)} />

        <p class="pozn" style="margin-top:28px;border-top:1px solid var(--line);padding-top:10px">
          Zdroje: vyhláška MF č. {obec.vychoziVyhlaska.cislo} Sb.; predikce MF ({datum(sp.predikce.zdroj[0].datum)}, makro {datum(sp.makro.zdroj[0].datum)});
          Monitor státní pokladny – zdroj dat MF ČR ({datum((obec.mc?.mestoMonitor ?? obec.monitor).zdroj.datum)}){obec.mc?.rucni ? `; výchozí rozpočet ${obec.mc.rucni.rok}: ${popisZdroje(obec.mc.rucni)}` : ''}; vyhlášky {koho} o dani z nemovitých věcí. Zpracováno na webu „Střednědobý výhled obce“; MF ho nevydává ani nepodporuje.
        </p>
      </article>
    </div>
  );
}
