import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ObecData, RokMapa, SpolecnaData, Vstupy } from '../core/types';
import { vypocet } from '../core/vyhled';
import { HORIZONT_MAX, HORIZONT_MIN, vychoziVstupy } from '../core/vstupy';
import { range } from '../core/util';
import { Check, Field, GrafSrovnani, NumIn, Row, RowInputs, Sekce, ZdrojInfo } from './components';
import { datum, kc, num, pct, proc } from './format';
import { zapisDoUrl } from './stav';

const NAZEV_TRIDY: Record<string, string> = {
  '1o': 'Ostatní daňové příjmy (poplatky, správní poplatky…)',
  '2': 'Nedaňové příjmy (třída 2)',
  '3': 'Kapitálové příjmy (třída 3)',
  '4': 'Přijaté transfery (třída 4)',
  '5': 'Běžné výdaje (třída 5)',
  '6': 'Kapitálové výdaje (třída 6)',
};

export function App(props: { sp: SpolecnaData; obec: ObecData; zmeny: Partial<Vstupy> }) {
  const { sp, obec } = props;
  const base = useMemo(() => vychoziVstupy(obec), [obec]);
  const [v, setV] = useState<Vstupy>({ ...base, ...props.zmeny });
  const set = <K extends keyof Vstupy>(k: K, val: Vstupy[K]) => setV((s) => ({ ...s, [k]: val }));
  useEffect(() => zapisDoUrl(obec.kod, v, base), [v]);
  const r = useMemo(() => vypocet(sp, obec, v), [sp, obec, v]);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const B = r.rud.vychoziRok;
  const roky = range(B, v.horizont);
  const vv = obec.vyhlasky[B];
  const hist = Object.keys(obec.monitor.obdobi).filter((k) => k.endsWith('-12')).map((k) => Number(k.slice(0, 4))).sort();
  const f = r.rozpocet.financovani;
  const L = r.rozpocet.letos;
  const rokRadek = (fn: (y: number) => number | null | undefined) => roky.map(fn);

  async function exportuj(typ: 'xlsx' | 'podklad') {
    setBusy(typ);
    try {
      const m = await import('../export/xlsx');
      const buf = typ === 'xlsx' ? await m.excelSeVzorci(sp, obec, v, r) : await m.podkladovyList(sp, obec, v, r);
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      // Název bez diakritiky – některé prohlížeče jinak soubor pojmenují „download“.
      const ascii = obec.nazev.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_');
      a.download = typ === 'xlsx' ? `kalkulacka_RUD_${ascii}_${B}.xlsx` : `podkladovy_list_${ascii}_${B + 1}-${v.horizont}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      alert('Export se nepovedl: ' + (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div class="wrap">
      <header class="top">
        <div>
          <h1>Výhled rozpočtu obce {obec.nazev}</h1>
          <div class="muted small">
            okres {obec.okres} · kód obce {obec.kod} · IČO {obec.ico} · výchozí vyhláška MF č. {vv.cislo} Sb.
          </div>
        </div>
        <div class="legend" aria-label="Legenda barev">
          <span class="l-vstup">vyplní obec</span>
          <span class="l-nacteno">načteno automaticky (se zdrojem)</span>
          <span class="l-vypocet">výpočet</span>
        </div>
      </header>

      {r.upozorneni.filter((u) => u.uroven === 'varovani').map((u, i) => (
        <div key={i} class="alert">{u.text}</div>
      ))}

      {/* ------------------------------------------------------------ souhrn */}
      <div class="card">
        <div class="kpi">
          <div>Sdílené daně {B}<b>{kc(r.rud.roky[0].celkem)} Kč</b></div>
          <div>Sdílené daně {v.horizont}<b>{kc(r.rud.roky[r.rud.roky.length - 1].celkem)} Kč</b></div>
          <div>Daň z nemovitých věcí {B + 1}<b>{kc(r.bilance[1]?.dnv)} Kč</b></div>
          <div>
            Zbývá dorovnat {B + 1}
            <b class={r.bilance[1]?.zbyvaDorovnat < 0 ? 'neg' : ''}>{kc(r.bilance[1]?.zbyvaDorovnat)} Kč</b>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ vstupy */}
      <Sekce title="1. Co vyplní obec" right="žlutá pole; vše ostatní se načte samo">
        <div class="grid">
          <Field label={`Děti v mateřské škole obce k 30. 9. ${B - 1}`} hint={`Z výkazu S 1-01. Výchozí hodnota odvozena z vyhlášky (přepočtený počet ${num(vv.obec.zaci, 1)}).`}>
            <NumIn value={v.detiMS} onChange={(x) => set('detiMS', x ?? 0)} label="Děti v MŠ" />
          </Field>
          <Field label={`Žáci základní školy obce k 30. 9. ${B - 1}`}>
            <NumIn value={v.zaciZS} onChange={(x) => set('zaciZS', x ?? 0)} label="Žáci ZŠ" />
          </Field>
          <Field label="Obyvatel na jeden nový dům">
            <NumIn value={v.obyvatelNaDum} decimals={1} onChange={(x) => set('obyvatelNaDum', x ?? 0)} label="Obyvatel na dům" />
          </Field>
          <Field label="Scénář celostátních daní" hint="MF = predikce Ministerstva financí; konzervativní = růst o 1,5 p. b. ročně nižší.">
            <select class="in" value={v.scenar} onChange={(e) => set('scenar', (e.target as HTMLSelectElement).value as Vstupy['scenar'])}>
              <option value="MF">MF (predikce Ministerstva financí)</option>
              <option value="konzervativni">Konzervativní</option>
            </select>
          </Field>
          <Field label="Výhled do roku" hint="Zákon 250/2000 Sb. § 3: zpravidla 2 až 5 let po rozpočtovém roce.">
            <select class="in" value={v.horizont} onChange={(e) => set('horizont', Number((e.target as HTMLSelectElement).value))}>
              {range(HORIZONT_MIN, HORIZONT_MAX).map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </Field>
          <Field label="Zpřesnění podle skutečnosti minulých let">
            <Check checked={v.kalibrace} onChange={(x) => set('kalibrace', x)}>
              zapnout (koeficient {num(r.rud.backtest.koeficient, 4)})
            </Check>
          </Field>
        </div>
        {r.rud.zaciVychoziVypocet !== r.rud.zaciVychoziVyhlaska && (
          <div class="alert">
            Z vašich počtů vychází přepočtený počet {num(r.rud.zaciVychoziVypocet, 1)}, vyhláška uvádí {num(r.rud.zaciVychoziVyhlaska, 1)}. Zkontrolujte počty dětí a žáků (vyhláška
            může zahrnovat i další zařízení obce – např. školní družinu, ZUŠ).
          </div>
        )}
        <h3>Výhled po letech (prázdné = jako předchozí rok)</h3>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Údaj</th>
                {range(B - 1, v.horizont - 1).map((y) => <th key={y}>{y}</th>)}
              </tr>
            </thead>
            <tbody>
              <RowInputs label="Děti v MŠ k 30. 9." roky={range(B, v.horizont - 1)} pre={1} map={v.detiMSRoky} onChange={(m) => set('detiMSRoky', m)} />
              <RowInputs label="Žáci ZŠ k 30. 9." roky={range(B, v.horizont - 1)} pre={1} map={v.zaciZSRoky} onChange={(m) => set('zaciZSRoky', m)} />
              <RowInputs label="Dokončené rodinné domy v roce" roky={range(B - 1, v.horizont - 1)} map={v.domyDokoncene} onChange={(m) => set('domyDokoncene', m)} placeholder={() => '0'} />
            </tbody>
          </table>
        </div>
        <p class="small muted">
          Dům dokončený v roce t se daní od 1. 1. t+1 a jeho obyvatelé se počítají k 1. 1. t+1. Děti k 30. 9. roku t se do příjmů promítnou zářijovou vyhláškou roku t+1.
        </p>
      </Sekce>

      {/* ------------------------------------------------------------ sdílené daně */}
      <Sekce title="2. Sdílené daně" right={`scénář ${v.scenar === 'MF' ? 'MF' : 'konzervativní'}`}>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Položka (Kč)</th>
                <th class="hist">{B - 1} skut.</th>
                {roky.map((y) => <th key={y}>{y === B ? `${y} odhad` : y}</th>)}
              </tr>
            </thead>
            <tbody>
              {(['1111', '1112', '1113'] as const).map((c) => (
                <Row key={c} label={`${c} DPFO ${c === '1111' ? 'ze závislé činnosti' : c === '1112' ? 'z přiznání' : 'srážková'}`}
                  values={[obec.monitor.obdobi[`${B - 1}-12`]?.p[c]?.[0], ...r.rud.roky.map((x) => x.dpfoPolozky[c])]} cellCls={(i) => (i === 0 ? 'hist' : undefined)} />
              ))}
              <Row label="1121 DPPO" values={[obec.monitor.obdobi[`${B - 1}-12`]?.p['1121']?.[0], ...r.rud.roky.map((x) => x.dppo)]} cellCls={(i) => (i === 0 ? 'hist' : undefined)} />
              <Row label="1211 DPH" values={[obec.monitor.obdobi[`${B - 1}-12`]?.p['1211']?.[0], ...r.rud.roky.map((x) => x.dph)]} cellCls={(i) => (i === 0 ? 'hist' : undefined)} />
              <Row cls="sum" label="Sdílené daně celkem" values={[r.rozpocet.historieTrid[B - 1]?.sdilene, ...r.rud.roky.map((x) => x.celkem)]} />
              <Row cls="sub" label="meziroční změna" fmt={(x) => pct(x)} values={[null, ...r.rud.roky.map((x, i, a) => (i === 0 ? x.celkem / (r.rozpocet.historieTrid[B - 1]?.sdilene ?? NaN) - 1 : x.celkem / a[i - 1].celkem - 1))]} />
            </tbody>
          </table>
        </div>
        <details class="sub">
          <summary>Mezivýpočet</summary>
          <div class="scroll">
            <table>
              <thead><tr><th>Údaj</th>{roky.map((y) => <th key={y}>{y}</th>)}</tr></thead>
              <tbody>
                <Row label="Podíl obcí na sdílených daních" fmt={(x) => pct(x, 2)} values={r.rud.roky.map((x) => x.podilObci)} cellCls={() => 'nacteno'} />
                <Row label="Celostátní DPH (mld. Kč)" fmt={(x) => num(x, 1)} values={r.rud.roky.map((x) => x.natDph)} />
                <Row label="Celostátní DPFO (mld. Kč)" fmt={(x) => num(x, 1)} values={r.rud.roky.map((x) => x.natDpfo)} />
                <Row label="Celostátní DPPO bez daně z neočekávaných zisků (mld. Kč)" fmt={(x) => num(x, 1)} values={r.rud.roky.map((x) => x.natDppo)} />
                <Row label="Obyvatelé obce k 1. 1." values={r.rud.roky.map((x) => x.obyv)} />
                <Row label="Nové domy kumulativně (daní se)" values={r.rud.roky.map((x) => x.domyKumul)} />
                <Row label="Přepočtený počet dětí a žáků pro vyhlášku roku" fmt={(x) => num(x, 1)} values={r.rud.roky.map((_, i, a) => (i === 0 ? r.rud.zaciVychoziVypocet : a[i - 1].zaciPrepocteny))} />
                <Row label="Celostátní ΣŽ použitá ve výpočtu" values={r.rud.roky.map((x) => x.sumaZaku)} />
                <Row label="Násobek postupných přechodů" fmt={(x) => num(x, 2)} values={r.rud.roky.map((x) => x.nasobekPP)} />
                <Row label="Procento obce (sl. 9 vyhlášky, %)" fmt={(x) => (x == null ? '–' : proc(x))} values={r.rud.roky.map((x) => x.procento)} cellCls={(i) => (i === 0 ? 'nacteno' : undefined)} />
                <Row label="Procento dle zaměstnanců (sl. 11, %)" fmt={(x) => (x == null ? '–' : proc(x))} values={r.rud.roky.map((x) => x.procentoZam)} cellCls={() => 'nacteno'} />
                <Row label="Zpřesnění podle skutečnosti" fmt={(x) => num(x, 4)} values={r.rud.roky.map((x) => x.kalibrace)} />
              </tbody>
            </table>
          </div>
          <p class="small">
            Model procenta obce {B}: {proc(r.rud.modelVychozi)} % proti vyhlášce {proc(vv.obec.p9 / 100)} % (odchylka {pct(r.rud.odchylkaModelu, 3)}). Další roky:
            procento z vyhlášky × model(t) / model({B}), takže se systematická chyba modelu vyruší.
          </p>
          <Check checked={v.prepocetSumyZaku} onChange={(x) => set('prepocetSumyZaku', x)}>
            Přepočítat celostátní ΣŽ po skončení zvýšení +10 (od vyhlášky {sp.zakon.zaci.posledniVyhlaskaSeZvysenim + 1}: −10 × {num(obec.vychoziVyhlaska.obciSeZvysenim, 1)} obcí)
          </Check>
          <ZdrojInfo zdroje={[...sp.predikce.zdroj, sp.predikce.windfallZdroj, { nazev: `Vyhláška MF č. ${vv.cislo} Sb.`, url: vv.url, datum: vv.ucinnostOd }, ...sp.zakon.zdroj.slice(0, 2)]} />
        </details>
      </Sekce>

      {/* ------------------------------------------------------------ kontrola */}
      <Sekce title="3. Kontrola proti skutečnosti" right="Monitor státní pokladny">
        <GrafSrovnani
          roky={r.rud.backtest.roky.map((x) => x.rok)}
          a={r.rud.backtest.roky.map((x) => x.skutecnost)}
          b={r.rud.backtest.roky.map((x) => x.model)}
          la="Skutečnost (Monitor)"
          lb="Model (vyhláška × MF)"
        />
        <div class="scroll">
          <table>
            <thead>
              <tr><th>Sdílené daně</th>{r.rud.backtest.roky.map((x) => <th key={x.rok}>{x.rok}</th>)}</tr>
            </thead>
            <tbody>
              <Row label="Skutečnost (Monitor)" values={r.rud.backtest.roky.map((x) => x.skutecnost)} cellCls={() => 'nacteno'} />
              <Row label="Model" values={r.rud.backtest.roky.map((x) => x.model)} />
              <Row label="Poměr skutečnost / model" fmt={(x) => num(x, 4)} values={r.rud.backtest.roky.map((x) => x.pomer)} />
              <tr>
                <td>Zahrnout do zpřesnění</td>
                {r.rud.backtest.roky.map((x) => (
                  <td key={x.rok} class="vstup">
                    <input type="checkbox" checked={x.zahrnout} aria-label={`Zahrnout ${x.rok}`} onChange={(e) => {
                      const on = (e.target as HTMLInputElement).checked;
                      const cur = v.kalibraceRoky ?? r.rud.backtest.roky.map((q) => q.rok);
                      set('kalibraceRoky', on ? [...new Set([...cur, x.rok])].sort() : cur.filter((q) => q !== x.rok));
                    }} />
                  </td>
                ))}
              </tr>
              <Row label="Vyhláška (sl. 9, %)" fmt={(x) => (x == null ? '–' : num(x, 6))} values={r.rud.backtest.roky.map((x) => x.p9)} cellCls={() => 'nacteno'} />
            </tbody>
          </table>
        </div>
        {r.prubezna && (
          <p>
            Průběžně {r.prubezna.rok}: skutečnost leden–{r.prubezna.mesic}. měsíc <b>{kc(r.prubezna.skutecnost)} Kč</b>, podle modelu a loňského rozložení během roku
            {' '}{kc(r.prubezna.ocekavano)} Kč (poměr {num(r.prubezna.pomer, 3)}).
          </p>
        )}
        <ZdrojInfo zdroje={[obec.monitor.zdroj]} />
      </Sekce>

      {/* ------------------------------------------------------------ DNV */}
      {r.dnv && obec.dnv && (
        <Sekce title="4. Daň z nemovitých věcí (1511)" right="podrobně po skupinách nemovitostí">
          <div class="scroll">
            <table>
              <thead><tr><th>Kč</th><th class="hist">{r.dnv.vychoziRok} skut.</th>{roky.map((y) => <th key={y}>{y}</th>)}</tr></thead>
              <tbody>
                <Row label="Stávající nemovitosti" values={[r.dnv.vynosVychozi, ...r.dnv.roky.map((x) => x.zaklad * x.faktorSkupin * x.indexZakona)]} cellCls={(i) => (i === 0 ? 'nacteno' : undefined)} />
                <Row label="Nové domy" values={[null, ...r.dnv.roky.map((x) => x.domyKumul * x.danDomu * x.indexZakona)]} />
                <Row cls="sum" label="Daň z nemovitých věcí" values={[r.dnv.vynosVychozi, ...r.dnv.roky.map((x) => x.celkem)]} />
                <Row cls="sub" label="Inflační koeficient (§ 11f)" fmt={(x) => num(x, 1)} values={[1, ...r.dnv.roky.map((x) => x.inflacniKoef)]} />
                <Row cls="sub" label="Daň z jednoho nového domu" values={[null, ...r.dnv.roky.map((x) => x.danDomu)]} />
              </tbody>
            </table>
          </div>
          <div class="grid">
            <Check checked={v.dnvInflacniKoef} onChange={(x) => set('dnvInflacniKoef', x)}>
              Inflační koeficient z predikce inflace MF (jinak 1,0 jako v Excelu)
            </Check>
            {r.dnv.ytd && (
              <Check checked={v.dnvDolniOdhad} onChange={(x) => set('dnvDolniOdhad', x)}>
                Dolní odhad: leden–{r.dnv.ytd.mesic}. měsíc letos {kc(r.dnv.ytd.letos)} Kč vs. loni {kc(r.dnv.ytd.loni)} Kč ({pct(r.dnv.ytd.pomer - 1)})
              </Check>
            )}
          </div>
          <details class="sub">
            <summary>Skupiny nemovitostí a místní koeficienty</summary>
            <div class="scroll">
              <table>
                <thead>
                  <tr><th>Skupina</th><th>podíl</th><th>koef. {r.dnv.vychoziRok}</th>{roky.map((y) => <th key={y}>{y}</th>)}</tr>
                </thead>
                <tbody>
                  {obec.dnv.skupiny.map((s) => (
                    <tr key={s.id}>
                      <td title={s.poznamka}>{s.druh === 'stavba' ? 'Stavby ' : 'Pozemky '}{s.nazev}{s.zemedelsky ? ' *' : ''}</td>
                      <td class="nacteno">{pct(s.podil)}</td>
                      <td class="nacteno">{num(s.koefVychozi, 1)}</td>
                      {roky.map((y) => {
                        const cur = r.dnv!.roky.find((q) => q.rok === y)!.skupiny.find((q) => q.id === s.id)!.koef;
                        return (
                          <td key={y} class="vstup">
                            <NumIn decimals={1} value={v.dnvKoef[s.id]?.[String(y)] ?? cur} label={`${s.nazev} ${y}`}
                              onChange={(x) => set('dnvKoef', { ...v.dnvKoef, [s.id]: { ...(v.dnvKoef[s.id] ?? {}), [String(y)]: x } })} />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p class="small muted">* zemědělský pozemek – inflační koeficient je podle § 11f odst. 6 vždy 1,0. Podíly jsou odhad struktury daně {r.dnv.vychoziRok}; celková výše se dorovná na skutečný výnos.</p>
            <h3>Nový rodinný dům</h3>
            <div class="grid">
              {([
                ['zastavenaPlocha', 'Zastavěná plocha (m²)', 0],
                ['dalsichPodlazi', 'Další nadzemní podlaží', 0],
                ['koefVelikosti', 'Koeficient podle velikosti obce (§ 11 odst. 4–5)', 1],
                ['zahrada', 'Zahrada (m²)', 0],
                ['cenaPudy', 'Cena zemědělské půdy k. ú. (Kč/m²)', 2],
              ] as const).map(([k, l, d]) => (
                <Field key={k} label={l}>
                  <NumIn decimals={d || undefined} value={(v.dnvDum as any)[k] ?? (obec.dnv as any).dum[k]} onChange={(x) => set('dnvDum', { ...v.dnvDum, [k]: x ?? undefined })} label={l} />
                </Field>
              ))}
            </div>
            <ZdrojInfo zdroje={[...obec.dnv.zdroj, sp.zakon.zdroj[2], sp.makro.cpiKvetenZdroj]} />
          </details>
        </Sekce>
      )}

      {/* ------------------------------------------------------------ ostatní příjmy a výdaje */}
      <Sekce title="5. Ostatní příjmy a výdaje" right={`výchozí bod = skutečnost ${r.rozpocet.posledniRok}`}>
        <Check checked={v.bezJednorazovych} onChange={(x) => set('bezJednorazovych', x)}>
          Výhled bez jednorázových výkyvů (nahradit mediánem předchozích let)
        </Check>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Kč</th>
                {hist.map((y) => <th key={y} class="hist">{y}</th>)}
                {L && <th class="hist">{L.rok} 1–{L.mesic}</th>}
                {roky.map((y) => <th key={y}>{y}</th>)}
              </tr>
            </thead>
            <tbody>
              {(['1o', '2', '3', '4'] as const).map((t) => (
                <>
                  <Row key={t} label={NAZEV_TRIDY[t]} values={[...hist.map((y) => r.rozpocet.historieTrid[y][t]), ...(L ? [sumLetos(r, t)] : []), ...rokRadek((y) => r.rozpocet.prijmy[t][y])]}
                    cellCls={(i) => (i < hist.length + (L ? 1 : 0) ? 'hist' : undefined)} />
                  <RowInputs key={t + 'i'} label={<span class="small muted">↳ přepsat (např. dotace na akci)</span>} pre={hist.length + (L ? 1 : 0)} roky={roky}
                    map={v.prijmyPrepis[t] ?? {}} onChange={(m) => set('prijmyPrepis', { ...v.prijmyPrepis, [t]: m })} />
                </>
              ))}
              <Row label={NAZEV_TRIDY['5']} values={[...hist.map((y) => r.rozpocet.historieTrid[y]['5']), ...(L ? [sumLetos(r, '5')] : []), ...rokRadek((y) => r.rozpocet.bezne[y])]}
                cellCls={(i) => (i < hist.length + (L ? 1 : 0) ? 'hist' : undefined)} />
              <RowInputs label={<span class="small muted">↳ známé změny (+/−), např. provoz nové školky</span>} pre={hist.length + (L ? 1 : 0)} roky={roky} map={v.bezneZmeny} onChange={(m) => set('bezneZmeny', m)} />
              <RowInputs label={<span class="small muted">↳ přepsat celkem</span>} pre={hist.length + (L ? 1 : 0)} roky={roky} map={v.beznePrepis} onChange={(m) => set('beznePrepis', m)} />
              <Row label={NAZEV_TRIDY['6']} values={[...hist.map((y) => r.rozpocet.historieTrid[y]['6']), ...(L ? [sumLetos(r, '6')] : []), ...rokRadek((y) => r.rozpocet.kapitalove[y])]}
                cellCls={(i) => (i < hist.length + (L ? 1 : 0) ? 'hist' : undefined)} />
              <RowInputs label={<span class="small muted">↳ plánované investiční akce</span>} pre={hist.length + (L ? 1 : 0)} roky={roky} map={v.kapitalove} onChange={(m) => set('kapitalove', m)} placeholder={() => '0'} />
            </tbody>
          </table>
        </div>
        <p class="small muted">
          Běžné výdaje: platy (seskupení 50) rostou s průměrnou mzdou, ostatní s inflací (predikce MF; za horizontem 2 % + reálný růst mezd). Průměrný historický růst
          běžných výdajů {hist[0]}–{r.rozpocet.posledniRok}: {pct(r.rozpocet.rustHistoricky)} ročně (jen pro srovnání).
        </p>
        <details class="sub">
          <summary>Jednorázové výkyvy ({r.rozpocet.polozky.filter((p) => p.jednorazova).length})</summary>
          <p class="small muted">
            Položka je jednorázová, když je v roce {r.rozpocet.posledniRok} víc než 1,5× nad mediánem předchozích let, rozdíl přesahuje {kc(r.rozpocet.prah.prijmy)} Kč (příjmy) / {kc(r.rozpocet.prah.vydaje)} Kč (výdaje)
            a letošní schválený rozpočet ani čerpání ji nepotvrzují.
          </p>
          <div class="scroll">
            <table>
              <thead><tr><th>Položka</th>{hist.map((y) => <th key={y}>{y}</th>)}<th>schv. {L?.rok}</th><th>do výhledu</th><th>jednorázová</th></tr></thead>
              <tbody>
                {r.rozpocet.polozky.filter((p) => p.jednorazova).map((p) => (
                  <tr key={p.kod}>
                    <td>{p.kod} ({NAZEV_TRIDY[p.trida]?.split(' (')[0]})</td>
                    {hist.map((y) => <td key={y} class="nacteno">{kc(p.historie[y])}</td>)}
                    <td class="nacteno">{kc(p.letosSchvaleno)}</td>
                    <td>{kc(p.zaklad)}</td>
                    <td class="vstup">
                      <input type="checkbox" aria-label={`Jednorázová ${p.kod}`} checked={!p.vyrazena} onChange={(e) => {
                        const on = (e.target as HTMLInputElement).checked;
                        set('jednorazoveVypnute', on ? v.jednorazoveVypnute.filter((k) => k !== p.kod) : [...v.jednorazoveVypnute, p.kod]);
                      }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <ZdrojInfo zdroje={[obec.monitor.zdroj, ...sp.makro.zdroj]} />
      </Sekce>

      {/* ------------------------------------------------------------ financování */}
      <Sekce title="6. Financování (třída 8)" right={`dluh k 31. 12. ${r.rozpocet.posledniRok}: ${kc(f.dluhPocatek)} Kč`}>
        <div class="scroll">
          <table>
            <thead><tr><th>Kč</th>{roky.map((y) => <th key={y}>{y}</th>)}</tr></thead>
            <tbody>
              <Row label="Splátky jistin úvěrů (8124)" values={rokRadek((y) => -f.splatky[y])} />
              <RowInputs label={<span class="small muted">↳ vlastní splátkový kalendář</span>} roky={roky} map={v.splatkyPrepis} onChange={(m) => set('splatkyPrepis', m)}
                placeholder={(y) => kc(f.splatkyPravidlo[y])} />
              <RowInputs label="Nový úvěr – čerpání (8123)" roky={roky} map={v.noveUvery} onChange={(m) => set('noveUvery', m)} placeholder={() => '0'} />
              <RowInputs label="Zapojení zůstatku z minulých let (8115)" roky={roky} map={v.zapojeniZustatku} onChange={(m) => set('zapojeniZustatku', m)} placeholder={() => '0'} />
              <Row cls="sum" label="Financování celkem" values={rokRadek((y) => f.noveUvery[y] - f.splatky[y] + f.zapojeni[y])} />
              <Row cls="sub" label="Dluh na konci roku" values={rokRadek((y) => f.dluhKonec[y])} />
              <Row cls="sub" label="Stav bankovních účtů (bez dorovnání)" values={rokRadek((y) => f.stavUctu[y])} />
            </tbody>
          </table>
        </div>
        <p class="small">
          Výchozí splátka = vyšší z mediánu splátek {r.rozpocet.posledniRok - 2}–{r.rozpocet.posledniRok} ({kc(f.medianSplatek)} Kč) a 5 % dluhu na začátku roku.
          {f.letosSplaceno != null && L && ` Letos splaceno do ${L.mesic}. měsíce: ${kc(f.letosSplaceno)} Kč.`}
          {f.poHorizontu.zbyva > 0.5 && ` Po roce ${v.horizont} zbývá ${kc(f.poHorizontu.zbyva)} Kč; při stejném pravidle splaceno v roce ${f.poHorizontu.splacenoVRoce ?? '?'} (§ 3 odst. 2 zákona 250/2000 Sb.).`}
        </p>
        <ZdrojInfo zdroje={[{ nazev: f.dluhZdroj, url: obec.monitor.zdroj.url, datum: obec.monitor.zdroj.datum }]} />
      </Sekce>

      {/* ------------------------------------------------------------ bilance */}
      <Sekce title="7. Bilance výhledu" right="příjmy − výdaje + financování">
        <div class="scroll">
          <table>
            <thead><tr><th>Kč</th>{roky.map((y) => <th key={y}>{y === B ? `${y} odhad` : y === B + 1 ? `${y} rozpočet` : y}</th>)}</tr></thead>
            <tbody>
              <Row label="Daňové příjmy (třída 1)" values={r.bilance.map((b) => b.trida1)} />
              <Row cls="sub" label="z toho sdílené daně" values={r.bilance.map((b) => b.sdilene)} />
              <Row cls="sub" label="z toho daň z nemovitých věcí" values={r.bilance.map((b) => b.dnv)} />
              <Row label="Nedaňové příjmy (třída 2)" values={r.bilance.map((b) => b.trida2)} />
              <Row label="Kapitálové příjmy (třída 3)" values={r.bilance.map((b) => b.trida3)} />
              <Row label="Přijaté transfery (třída 4)" values={r.bilance.map((b) => b.trida4)} />
              <Row cls="sum" label="Příjmy celkem" values={r.bilance.map((b) => b.prijmy)} />
              <Row label="Běžné výdaje (třída 5)" values={r.bilance.map((b) => b.bezne)} />
              <Row label="Kapitálové výdaje (třída 6)" values={r.bilance.map((b) => b.kapitalove)} />
              <Row cls="sum" label="Výdaje celkem" values={r.bilance.map((b) => b.vydaje)} />
              <Row label="Saldo příjmů a výdajů" values={r.bilance.map((b) => b.saldo)} />
              <Row label="Financování (třída 8)" values={r.bilance.map((b) => b.financovani)} />
              <tr class="sum">
                <td>Zbývá dorovnat</td>
                {r.bilance.map((b) => (
                  <td key={b.rok} class={b.zbyvaDorovnat < -0.5 ? 'neg' : b.zbyvaDorovnat > 0.5 ? 'pos' : ''}>{kc(b.zbyvaDorovnat)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p class="small muted">Záporné číslo = chybí zdroje, kladné = nezařazený přebytek. Rozdíl se nikam neschovává – dorovnejte ho výdaji, úvěrem nebo zapojením zůstatku.</p>
        <details class="sub">
          <summary>Porovnat se schváleným rozpočtem {B + 1}</summary>
          <div class="scroll">
            <table>
              <thead><tr><th>Třída</th><th>schválený rozpočet</th><th>výhled</th><th>rozdíl</th></tr></thead>
              <tbody>
                {['1', '2', '3', '4', '5', '6', '8'].map((t) => {
                  const c = r.srovnaniSchvaleny.find((q) => q.trida === t);
                  return (
                    <tr key={t}>
                      <td>Třída {t}</td>
                      <td class="vstup"><NumIn value={v.schvalenyRozpocet[t] ?? null} label={`Schválený rozpočet třída ${t}`} onChange={(x) => set('schvalenyRozpocet', { ...v.schvalenyRozpocet, [t]: x })} /></td>
                      <td>{c ? kc(c.vyhled) : ''}</td>
                      <td class={c?.velky ? 'neg' : ''}>{c ? kc(c.rozdil) : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      </Sekce>

      {r.upozorneni.filter((u) => u.uroven === 'info').map((u, i) => (
        <div key={i} class="alert info">{u.text}</div>
      ))}

      <div class="card noprint">
        <h2>Export a sdílení</h2>
        <div class="toolbar" style="margin-top:8px">
          <button class="btn" disabled={!!busy} onClick={() => exportuj('xlsx')}>{busy === 'xlsx' ? 'Připravuji…' : 'Excel se vzorci'}</button>
          <button class="btn" disabled={!!busy} onClick={() => exportuj('podklad')}>{busy === 'podklad' ? 'Připravuji…' : 'Podkladový list (zaokr. na 100 tis.)'}</button>
          <button class="btn sec" onClick={async () => {
            try { await navigator.clipboard.writeText(location.href); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { prompt('Odkaz na výpočet:', location.href); }
          }}>{copied ? 'Zkopírováno' : 'Zkopírovat odkaz'}</button>
          <button class="btn sec" onClick={() => setV(base)}>Výchozí hodnoty</button>
        </div>
      </div>

      <footer>
        Data: vyhlášky MF (e-Sbírka), predikce MF, Monitor státní pokladny – zdroj dat MF ČR,{' '}
        <a href="https://monitor.statnipokladna.gov.cz/datovy-katalog/licence" target="_blank" rel="noopener">podmínky užití</a>; ČSÚ. Ministerstvo financí tuto kalkulačku nevydává
        ani nepodporuje. Data Monitoru staženo {datum(obec.monitor.zdroj.datum)}. Výpočet je odhad, nenahrazuje rozpočtovou odpovědnost obce.
      </footer>
    </div>
  );
}

function sumLetos(r: ReturnType<typeof vypocet>, t: string): number | null {
  const L = r.rozpocet.letos;
  if (!L) return null;
  return r.rozpocet.polozky.filter((p) => p.trida === t).reduce((s, p) => s + (p.letosSkutecnost ?? 0), 0);
}

export type { RokMapa };
