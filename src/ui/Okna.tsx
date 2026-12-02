import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import { vypocet, type Vysledek } from '../core/vyhled';
import { rozsahHorizontu } from '../core/roky';
import { JEDNOTKY, type Jednotka } from '../core/vykaz';
import { dluhNezadan } from '../core/mc';
import { KOREKCE_VYDAJU } from '../core/vstupy';
import { range } from '../core/util';
import { RokyVstup, SeznamEditor, type Nastav } from './Prehled';
import { Check, Krokovac, NumIn, Pole } from './components';
import { kc, num, odLedna } from './format';

function useEsc(zavrit: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && zavrit();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}

function Dialog(props: { titulek: string; zavrit: () => void; children: ComponentChildren; paticka?: ComponentChildren; sirka?: string }) {
  useEsc(props.zavrit);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('input,select,button')?.focus(), []);
  return (
    <div class="overlay" onClick={(e) => e.target === e.currentTarget && props.zavrit()}>
      <div class="dialog" role="dialog" aria-modal="true" aria-label={props.titulek} ref={ref} style={props.sirka ? `width:min(${props.sirka},100%)` : undefined}>
        <header><h2>{props.titulek}</h2><button type="button" class="btn" onClick={props.zavrit} aria-label="Zavřít">✕</button></header>
        {props.children}
        {props.paticka && <footer>{props.paticka}</footer>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ nastavení výpočtu
export function Nastaveni(props: { sp: SpolecnaData; v: Vstupy; set: Nastav; r: Vysledek; zavrit: () => void }) {
  const { v, set, r } = props;
  useEsc(props.zavrit);
  return (
    <>
      <div class="overlay" style="z-index:55" onClick={props.zavrit} />
      <div class="drawer" role="dialog" aria-modal="true" aria-label="Nastavení výpočtu">
        <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0;font-size:17px">Nastavení výpočtu</h2><button type="button" class="btn" onClick={props.zavrit} aria-label="Zavřít">✕</button></div>
        <Pole label="Scénář celostátních daní" id="n-sc">
          <select id="n-sc" class="in" value={v.scenar} onChange={(e) => set('scenar', (e.target as HTMLSelectElement).value as Vstupy['scenar'])}>
            <option value="MF">Predikce MF</option>
            <option value="konzervativni">Konzervativní (−1,5 p. b. ročně)</option>
          </select>
        </Pole>
        <Pole label="Výhled do roku" id="n-hz">
          <select id="n-hz" class="in" value={v.horizont} onChange={(e) => set('horizont', Number((e.target as HTMLSelectElement).value))}>
            {range(rozsahHorizontu(r.prvniRok).min, rozsahHorizontu(r.prvniRok).max).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </Pole>
        <p class="pozn" style="margin-top:-8px">Zákon č. 250/2000 Sb., § 3: zpravidla 2 až 5 let po rozpočtovém roce.</p>
        {!r.prevodyMesta && <Check checked={v.kalibrace} onChange={(x) => set('kalibrace', x)}>Zpřesnit sdílené daně podle skutečnosti minulých let (koeficient {num(r.rud.backtest.koeficient, 4)})</Check>}
        {!r.prevodyMesta && r.rud.vychoziRok <= props.sp.zakon.zaci.posledniVyhlaskaSeZvysenim && props.sp.zakon.zaci.posledniVyhlaskaSeZvysenim < v.horizont && <Check checked={v.prepocetSumyZaku} onChange={(x) => set('prepocetSumyZaku', x)}>Konec zvýšení +10 dětí promítnout i do celostátního součtu (od {props.sp.zakon.zaci.posledniVyhlaskaSeZvysenim + 1})</Check>}
        <Pole label="Korekce růstu běžných výdajů (% ročně)" id="n-kor"><NumIn id="n-kor" label="Korekce růstu běžných výdajů" decimals={1} value={(v.korekceVydaju ?? 0) * 100} onChange={(x) => set('korekceVydaju', (x ?? 0) / 100)} /></Pole>
        <p class="pozn" style="margin-top:-8px">Běžné výdaje obcí rostou typicky rychleji než inflace a mzdy (zpětný test na všech obcích: o 3 % ročně). Výchozích {num(KOREKCE_VYDAJU * 100, 0)} % je opatrnější – podhodnocené výdaje jsou horší než přeceněné.</p>
        <Check checked={v.bezJednorazovych} onChange={(x) => set('bezJednorazovych', x)}>Mimořádné položky počítat mediánem</Check>
        <Check checked={v.dnvInflacniKoef} onChange={(x) => set('dnvInflacniKoef', x)}>Daň z nemovitých věcí: inflační koeficient podle predikce cen (§ 11f)</Check>
        <p class="pozn">Další přepisy (splátky, změna stavu účtů, třídy příjmů a výdajů, koeficienty daně z nemovitých věcí) jsou v rozbalených řádcích výkazu.</p>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ průvodce
const KROKY = ['Školka a škola', 'Výstavba', 'Investice a dotace', 'Úvěry', 'Shrnutí'];

export function Pruvodce(props: { sp: SpolecnaData; obec: ObecData; v: Vstupy; setV: (v: Vstupy) => void; zavrit: () => void }) {
  const { v, setV } = props;
  const pocatek = useMemo(() => v, []);
  const r = useMemo(() => vypocet(props.sp, props.obec, v), [v]);
  // Městská část nemá krok „Školka a škola“ (podíl na sdílených daních se jí netýká) a bez daně
  // z nemovitých věcí ani „Výstavbu“ (nové domy by měnily jen sdílené daně města).
  const viditelne = KROKY.map((_, i) => i).filter((i) => !(props.obec.mc && (i === 0 || (i === 1 && !r.dnv))));
  const [krok, setKrok] = useState(viditelne[0]);
  const poradi = viditelne.indexOf(krok);
  const dalsi = viditelne[poradi + 1];
  const predchozi = viditelne[poradi - 1];
  const set: Nastav = (k, val) => setV({ ...v, [k]: val });
  const B = r.rud.vychoziRok; // rok výchozí vyhlášky (děti, domy)
  const P = r.prvniRok; // první rok výhledu
  const H = v.horizont;
  const posl = r.bilance[r.bilance.length - 1];
  const zmeny = popisZmen(pocatek, v);
  return (
    <Dialog
      titulek="Vyplnit průvodcem"
      zavrit={props.zavrit}
      paticka={
        <>
          <button type="button" class="btn" disabled={predchozi == null} onClick={() => predchozi != null && setKrok(predchozi)}>← Zpět</button>
          <div style="display:flex;gap:8px">
            {dalsi != null
              ? <button type="button" class="btn primary" onClick={() => setKrok(dalsi)}>Další →</button>
              : <button type="button" class="btn primary" onClick={props.zavrit}>Hotovo</button>}
          </div>
        </>
      }
    >
      <ol class="kroky" aria-label="Kroky">
        {viditelne.map((i, n) => (
          <li key={KROKY[i]}><button type="button" aria-current={i === krok ? 'step' : undefined} onClick={() => setKrok(i)}>{n + 1} {KROKY[i]}</button></li>
        ))}
      </ol>
      <div class="telo pruvodce-telo">
        <div>
          {krok === 0 && (
            <>
              <h3>Kolik dětí chodí do školy a školky obce?</h3>
              <p class="muted" style="margin:0">Stav k 30. září {B - 1} (školní výkazy). Děti a žáci zvyšují podíl obce na daních.</p>
              <Pole label="Děti v mateřské škole" id="p-ms"><Krokovac id="p-ms" label="Děti v MŠ" value={v.detiMS} onChange={(x) => set('detiMS', x)} /></Pole>
              <Pole label="Žáci základní školy" id="p-zs"><Krokovac id="p-zs" label="Žáci ZŠ" value={v.zaciZS} onChange={(x) => set('zaciZS', x)} /></Pole>
              <details><summary style="cursor:pointer">Změní se počet dětí a žáků v dalších letech?</summary>
                <RokyVstup label="Děti v MŠ k 30. 9." popsat roky={range(B, H - 1)} mapa={v.detiMSRoky} onChange={(m) => set('detiMSRoky', m)} />
                <RokyVstup label="Žáci ZŠ k 30. 9." popsat roky={range(B, H - 1)} mapa={v.zaciZSRoky} onChange={(m) => set('zaciZSRoky', m)} />
              </details>
            </>
          )}
          {krok === 1 && (
            <>
              <h3>Kolik rodinných domů se v obci dokončí?</h3>
              <p class="muted" style="margin:0">Dům se daní a jeho obyvatelé se počítají od 1. ledna po roce dokončení.</p>
              {range(B - 1, H - 1).map((y) => (
                <Pole key={y} label={String(y)} id={`p-d${y}`}><Krokovac id={`p-d${y}`} label={`Domy ${y}`} value={v.domyDokoncene[y] ?? 0} onChange={(x) => set('domyDokoncene', { ...v.domyDokoncene, [y]: x })} /></Pole>
              ))}
              <Pole label="Obyvatel na jeden dům" id="p-ob"><NumIn id="p-ob" label="Obyvatel na dům" decimals={1} value={v.obyvatelNaDum} onChange={(x) => set('obyvatelNaDum', x ?? 0)} /></Pole>
            </>
          )}
          {krok === 2 && (
            <>
              <h3>Jaké investice plánujete?</h3>
              <p class="muted" style="margin:0">Kalkulačka investice sama neodhaduje. Zadejte akce v roce výdaje a dotace v roce, kdy přijdou na účet – často to bývá až rok po akci.</p>
              <h4 class="mezinadpis">Investiční akce</h4>
              <SeznamEditor druh="akce" polozky={v.akce} roky={range(P, H)} onChange={(a) => set('akce', a)} />
              <h4 class="mezinadpis">Dotace</h4>
              <SeznamEditor druh="dotace" polozky={v.dotace} roky={range(P, H)} onChange={(a) => set('dotace', a)} />
            </>
          )}
          {krok === 3 && (
            <>
              <h3>Plánujete nový úvěr?</h3>
              <p class="muted" style="margin:0">{dluhNezadan(props.obec) ? 'Úvěry výchozí rozpočet neuvádí.' : `Úvěry k 31. 12. ${r.rozpocet.posledniRok}: ${kc(Math.max(0, r.rozpocet.financovani.dluhPocatek - r.rozpocet.financovani.ostatniZavazky))} Kč.`} Stávající úvěry se splácejí jako v posledních letech; vlastní splátky zadáte v Přehledu.</p>
              <RokyVstup label="Čerpání nového úvěru" roky={range(P, H)} mapa={v.noveUvery} onChange={(m) => set('noveUvery', m)} placeholder="0" />
              {(r.rozpocet.financovani.letosNacerpano ?? 0) > 0 && r.rozpocet.letos && (
                <p class="pozn">V roce {r.rozpocet.letos.rok} obec už načerpala {kc(r.rozpocet.financovani.letosNacerpano)} Kč (Monitor, {odLedna(r.rozpocet.letos.mesic)}) – s tím se počítá. Zadáte-li částku, je to čerpání za celý rok.</p>
              )}
            </>
          )}
          {krok === 4 && (
            <>
              <h3>Shrnutí</h3>
              {zmeny.length ? (
                <ul style="margin:0;padding-left:18px">{zmeny.map((z) => <li key={z}>{z}</li>)}</ul>
              ) : <p class="muted" style="margin:0">Nic jste nezměnili.</p>}
              <p class="muted" style="margin:0">Změny se už promítly do Přehledu i Zprávy.</p>
              {zmeny.length > 0 && <button type="button" class="btn" style="align-self:flex-start" onClick={() => setV(pocatek)}>Vrátit změny</button>}
            </>
          )}
        </div>
        <aside aria-label="Dopad na výsledek">
          <b>Dopad na výsledek</b>
          {r.prevodyMesta ? (
            <div class="radek-dopad"><span>Převody od města {H}</span><span class="n">{kc(r.prevodyMesta.at(-1)!.castka)} Kč</span></div>
          ) : (
            <>
              <div class="radek-dopad"><span>Obyvatelé {H}</span><span class="n">{kc(r.rud.roky.at(-1)!.obyv)}</span></div>
              <div class="radek-dopad"><span>Sdílené daně {H}</span><span class="n">{kc(r.rud.roky.at(-1)!.celkem)} Kč</span></div>
            </>
          )}
          <div class="radek-dopad"><span>Investice {P}–{H}</span><span class="n">{kc(r.bilance.reduce((s, b) => s + b.kapitalove, 0))} Kč</span></div>
          <div class="radek-dopad"><span>Prostředky na účtech k 31. 12. {H}</span><span class="n">{posl.stavUctu == null ? '–' : `${kc(posl.stavUctu)} Kč`}</span></div>
          {r.bilance.some((b) => b.rozdil < -0.5) && (
            <div class="radek-dopad" style="color:var(--neg);font-weight:700"><span>Chybí zdroje</span><span>{r.bilance.filter((b) => b.rozdil < -0.5).map((b) => b.rok).join(', ')}</span></div>
          )}
        </aside>
      </div>
    </Dialog>
  );
}

function popisZmen(a: Vstupy, b: Vstupy): string[] {
  const out: string[] = [];
  if (a.detiMS !== b.detiMS) out.push(`Děti v MŠ: ${a.detiMS} → ${b.detiMS}`);
  if (a.zaciZS !== b.zaciZS) out.push(`Žáci ZŠ: ${a.zaciZS} → ${b.zaciZS}`);
  if (JSON.stringify(a.detiMSRoky) !== JSON.stringify(b.detiMSRoky)) out.push('Výhled dětí v MŠ po letech');
  if (JSON.stringify(a.zaciZSRoky) !== JSON.stringify(b.zaciZSRoky)) out.push('Výhled žáků ZŠ po letech');
  if (JSON.stringify(a.domyDokoncene) !== JSON.stringify(b.domyDokoncene)) {
    const s = (m: Vstupy['domyDokoncene']) => Object.values(m).reduce<number>((x, y) => x + (y ?? 0), 0);
    out.push(`Dokončené domy celkem: ${s(a.domyDokoncene)} → ${s(b.domyDokoncene)}`);
  }
  if (a.obyvatelNaDum !== b.obyvatelNaDum) out.push(`Obyvatel na dům: ${a.obyvatelNaDum} → ${b.obyvatelNaDum}`);
  if (JSON.stringify(a.akce) !== JSON.stringify(b.akce)) out.push(`Investiční akce: ${a.akce.length} → ${b.akce.length}`);
  if (JSON.stringify(a.dotace) !== JSON.stringify(b.dotace)) out.push(`Dotace: ${a.dotace.length} → ${b.dotace.length}`);
  if (JSON.stringify(a.noveUvery) !== JSON.stringify(b.noveUvery)) out.push('Nové úvěry');
  return out;
}

// ------------------------------------------------------------------ export
export function ExportDialog(props: { sp: SpolecnaData; obec: ObecData; v: Vstupy; r: Vysledek; zavrit: () => void; vychozi?: { jednotka?: Jednotka; odRoku?: number } }) {
  const { r } = props;
  const B = r.prvniRok;
  const [co, setCo] = useState<'vyhled' | 'sesit'>('vyhled');
  const [jednotka, setJednotka] = useState<Jednotka>(props.vychozi?.jednotka ?? '100tis');
  const [odRoku, setOdRoku] = useState(props.vychozi?.odRoku ?? B);
  const [historie, setHistorie] = useState(false);
  const [komentar, setKomentar] = useState(true);
  const [zdroje, setZdroje] = useState(true);
  const [busy, setBusy] = useState(false);
  const ascii = props.obec.nazev.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_');
  async function stahni() {
    setBusy(true);
    try {
      const m = await import('../export/xlsx');
      const buf = co === 'vyhled'
        ? await m.vyhledProZastupitelstvo(props.sp, props.obec, props.v, r, { jednotka, odRoku, historie, komentar, zdroje })
        : await m.excelSeVzorci(props.sp, props.obec, props.v, r);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = co === 'vyhled' ? `vyhled_rozpoctu_${ascii}_${odRoku}-${props.v.horizont}.xlsx` : `kalkulacka_RUD_${ascii}_${B}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      props.zavrit();
    } catch (e) {
      alert('Export se nepovedl: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog titulek="Export do Excelu" zavrit={props.zavrit}
      paticka={<><span /><div style="display:flex;gap:8px"><button type="button" class="btn" onClick={props.zavrit}>Zrušit</button><button type="button" class="btn primary" disabled={busy} onClick={stahni}>{busy ? 'Připravuji…' : 'Stáhnout .xlsx'}</button></div></>}>
      <div class="telo" style="display:flex;flex-direction:column;gap:16px">
        <fieldset style="border:0;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px">
          <legend style="font-weight:700;margin-bottom:8px">Co chcete stáhnout</legend>
          {([['vyhled', 'Výhled pro zastupitelstvo', 'Jeden list k tisku, stejný obsah jako Zpráva.'],
            ['sesit', 'Pracovní sešit se vzorci', 'Celý výpočet se vzorci; po změně vstupů se přepočítá.']] as const).map(([k, t, p]) => (
            <label key={k} style={`display:flex;gap:10px;border:${co === k ? '2px' : '1px'} solid var(--line-strong);border-radius:var(--radius);padding:12px;cursor:pointer`}>
              <input type="radio" name="exp-co" checked={co === k} onChange={() => setCo(k)} />
              <span><b>{t}</b><br /><span class="small muted">{p}</span></span>
            </label>
          ))}
        </fieldset>
        <fieldset disabled={co !== 'vyhled'} style="border:1px solid var(--line);border-radius:var(--radius);margin:0;padding:12px;display:flex;flex-direction:column;gap:8px">
          <legend style="font-weight:700;padding:0 6px">Volby výhledu</legend>
          <Pole label="Jednotky a zaokrouhlení" id="e-j">
            <select id="e-j" class="in" value={jednotka} onChange={(e) => setJednotka((e.target as HTMLSelectElement).value as Jednotka)}>
              {(Object.keys(JEDNOTKY) as Jednotka[]).map((j) => <option key={j} value={j}>{JEDNOTKY[j].popis}</option>)}
            </select>
          </Pole>
          <Pole label="Období" id="e-r">
            <select id="e-r" class="in" value={odRoku} onChange={(e) => setOdRoku(Number((e.target as HTMLSelectElement).value))}>
              <option value={B}>{B} ({r.rozpocet.letos ? 'oček.' : 'odhad'}) – {props.v.horizont}</option>
              <option value={B + 1}>{B + 1} (rozpočet) – {props.v.horizont}</option>
            </select>
          </Pole>
          <Check checked={historie} onChange={setHistorie}>Přidat skutečnost {r.skutecnost[0]?.rok}–{r.skutecnost.at(-1)?.rok}</Check>
          <Check checked={komentar} onChange={setKomentar}>Přidat komentář ze Zprávy</Check>
          <Check checked={zdroje} onChange={setZdroje}>Přidat zdroje dat a datum</Check>
        </fieldset>
      </div>
    </Dialog>
  );
}
