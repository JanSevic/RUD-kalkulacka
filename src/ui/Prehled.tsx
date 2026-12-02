import { druhCasti, dluhNezadan, mestaGen, popisZdroje, RUCNI_RADKY } from '../core/mc';
import { parametryDomu } from '../core/dnv';
import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { KRIZE, krizovyTest, popisPrubehu, type VysledekKrize } from '../core/krize';
import type { ObecData, PolozkaSeznamu, RokMapa, SpolecnaData, Vstupy } from '../core/types';
import type { BilanceRok, Vysledek } from '../core/vyhled';
import { hodnotyVykazu, POZNAMKA_SKLADBA, RADKY_VYKAZU, type KlicRadku } from '../core/vykaz';
import { range } from '../core/util';
import { vychoziVstupy } from '../core/vstupy';
import { Check, NumIn, Pole, useUzky } from './components';
import { soucetRoku } from '../core/rozpocet';
import { Vysvetlivka } from './Vysvetlivka';
import { kc, num, odLedna, pct, proc } from './format';

export type Nastav = <K extends keyof Vstupy>(k: K, val: Vstupy[K]) => void;

interface Props {
  sp: SpolecnaData;
  obec: ObecData;
  v: Vstupy;
  set: Nastav;
  r: Vysledek;
  otevriNastaveni: () => void;
  upravitRucni?: () => void;
}

interface Sloupec { rok: number; hist: boolean; b: BilanceRok }

// ------------------------------------------------------------------ levý panel: co ví obec
export function CoVite(props: { obec: ObecData; v: Vstupy; set: Nastav; r: Vysledek; otevriNastaveni?: () => void; upravitRucni?: () => void }) {
  const { obec, v, set, r } = props;
  const B = r.rud.vychoziRok; // rok výchozí vyhlášky (děti, domy)
  const P = r.prvniRok; // první rok výhledu
  const uzky = useUzky();
  const obsah = (
    <>
      {obec.mc && (
        <div class="blok">
          <h3>{druhCasti(obec.mc.mesto) === 'městský obvod' ? 'Městský obvod' : 'Městská část'}</h3>
          <p class="small" style="margin:0">{obec.nazev} je {druhCasti(obec.mc.mesto)} {obec.mc.mesto === '554782' ? 'hl. m. Prahy' : `statutárního ${mestaGen(obec.mc.mesto, obec.mc.mestoNazev)}`}. Sdílené daně dostává město (zákon č. 243/2000 Sb., § 4).</p>
          {r.pravidloMesta && (
            <>
              <p class="small"><b>Převody od města (4137):</b> {r.pravidloMesta.prevody.popis}</p>
              <p class="small">{r.pravidloMesta.dnv.popis}</p>
              <p class="pozn">Zdroj: {r.pravidloMesta.statut}.</p>
            </>
          )}
          {obec.mc.rucni && (
            <p class="small">
              Výchozí rozpočet (skutečnost {obec.mc.rucni.rok}):{' '}
              {obec.mc.rucni.zdroj
                ? <><a href={obec.mc.rucni.zdroj.url} target="_blank" rel="noopener">{obec.mc.rucni.zdroj.nazev}</a>{popisZdroje(obec.mc.rucni).slice(obec.mc.rucni.zdroj.nazev.length)}.</>
                : 'zadaný ručně.'}{' '}
              {props.upravitRucni && <button type="button" class="btn link" onClick={props.upravitRucni}>Upravit zadání</button>}
            </p>
          )}
        </div>
      )}
      {!obec.mc && <div class="blok">
        <h3>Školka a škola</h3>
        <Pole label={`Děti v MŠ k 30. 9. ${B - 1}`} id="ms"><NumIn id="ms" label="Děti v MŠ" value={v.detiMS} onChange={(x) => set('detiMS', x ?? 0)} /></Pole>
        <Pole label={`Žáci ZŠ k 30. 9. ${B - 1}`} id="zs"><NumIn id="zs" label="Žáci ZŠ" value={v.zaciZS} onChange={(x) => set('zaciZS', x ?? 0)} /></Pole>
        {obec.vychoziVstupy?.detiMS == null && v.detiMS === vychoziVstupy(obec).detiMS && v.zaciZS === vychoziVstupy(obec).zaciZS && v.detiMS + v.zaciZS > 0 && (
          <p class="pozn">
            {obec.skoly && obec.skoly.ms + obec.skoly.zs > 0
              ? obec.skoly.zdroj === 'mf' && Number(obec.skoly.stavK.slice(0, 4)) === obec.vychoziVyhlaska.rok - 1
                ? `Počty dětí a žáků podle MF k ${obec.skoly.stavK.split('-').reverse().map(Number).join('. ')} (podklad vyhlášky MF). Změňte je, pokud se liší.`
                : `Odhad: počet dětí a žáků z vyhlášky MF rozdělený v poměru ${obec.skoly.zdroj === 'mf' ? 'skutečných počtů MŠ a ZŠ podle MF' : 'kapacit MŠ a ZŠ v rejstříku škol MŠMT'} (k ${obec.skoly.stavK.split('-').reverse().map(Number).join('. ')}). Zadejte skutečné počty.`
              : 'Odhad z vyhlášky MF: všechny děti a žáci jsou započtení jako děti v MŠ (obec v rejstříku škol žádnou školu nezřizuje). Zadejte skutečné počty v MŠ i v ZŠ.'}
          </p>
        )}
        <details>
          <summary class="small muted" style="cursor:pointer">Výhled po letech (prázdné = jako předchozí rok)</summary>
          <RokyVstup label="Děti v MŠ k 30. 9." popsat roky={range(B, v.horizont - 1)} mapa={v.detiMSRoky} onChange={(m) => set('detiMSRoky', m)} />
          <RokyVstup label="Žáci ZŠ k 30. 9." popsat roky={range(B, v.horizont - 1)} mapa={v.zaciZSRoky} onChange={(m) => set('zaciZSRoky', m)} />
        </details>
        {r.rud.zaciVychoziVypocet !== r.rud.zaciVychoziVyhlaska && (
          <p class="small" style="margin:0">Z vašich počtů vychází přepočtený počet {num(r.rud.zaciVychoziVypocet, 1)}, vyhláška MF uvádí {num(r.rud.zaciVychoziVyhlaska, 1)}.</p>
        )}
      </div>}
      {/* Městské části bez daně z nemovitých věcí nové domy neovlivní (sdílené daně dostává město). */}
      {(!obec.mc || r.dnv) && <div class="blok">
        <h3>Výstavba – dokončené rodinné domy</h3>
        <RokyVstup label="Dokončené domy" roky={range(B - 1, v.horizont - 1)} mapa={v.domyDokoncene} onChange={(m) => set('domyDokoncene', m)} placeholder="0" />
        <Pole label="Obyvatel na jeden dům" id="obd"><NumIn id="obd" label="Obyvatel na dům" decimals={1} value={v.obyvatelNaDum} onChange={(x) => set('obyvatelNaDum', x ?? 0)} /></Pole>
        <p class="small muted" style="margin:0">Dům se daní a jeho obyvatelé se počítají od 1. ledna po roce dokončení.</p>
      </div>}
      <div class="blok">
        <h3>Investiční akce</h3>
        <SeznamEditor druh="akce" polozky={v.akce} roky={range(P, v.horizont)} onChange={(a) => set('akce', a)} />
      </div>
      <div class="blok">
        <h3>Dotace</h3>
        <SeznamEditor druh="dotace" polozky={v.dotace} roky={range(P, v.horizont)} onChange={(a) => set('dotace', a)} />
      </div>
      {props.otevriNastaveni && (
        <button type="button" class="btn ghost nastaveni" onClick={props.otevriNastaveni}>⚙ Nastavení výpočtu</button>
      )}
    </>
  );
  // Na mobilu jsou vstupy sbalené nad výkazem (jako v drátěném modelu), jinak panel vedle výkazu.
  return uzky ? (
    <details class="aside-mobil">
      <summary>Co víte jen vy ({[!obec.mc && 'školka', (!obec.mc || r.dnv) && 'výstavba', 'investice', 'dotace'].filter(Boolean).join(', ')})</summary>
      <div class="aside">{obsah}</div>
    </details>
  ) : (
    <aside class="aside" aria-label="Co víte jen vy">
      <h2>Co víte jen vy</h2>
      {obsah}
    </aside>
  );
}

export function RokyVstup(props: { label: string; roky: number[]; mapa: RokMapa; onChange: (m: RokMapa) => void; placeholder?: string; popsat?: boolean }) {
  return (
    <>
    {props.popsat && <div class="small muted" style="margin-top:6px">{props.label}</div>}
    <div class="roky" role="group" aria-label={props.label}>
      {props.roky.map((y) => (
        <label key={y}>
          {y}
          <NumIn label={`${props.label} ${y}`} value={props.mapa[y] ?? null} placeholder={props.placeholder}
            onChange={(x) => props.onChange({ ...props.mapa, [y]: x })} />
        </label>
      ))}
    </div>
    </>
  );
}

const DRUH = {
  akce: { sloupec: 'Název', castka: 'Výdaj Kč', prazdne: 'Zatím žádná akce. Investice kalkulačka sama neodhaduje.', pridat: '+ Přidat akci', aria: 'akce' },
  dotace: { sloupec: 'Název', castka: 'Částka Kč', prazdne: 'Zatím žádná dotace. Zadejte rok, kdy peníze přijdou na účet.', pridat: '+ Přidat dotaci', aria: 'dotace' },
};

/** Seznam investičních akcí (třída 6) nebo dotací (třída 4): název, rok, částka. */
export function SeznamEditor(props: { druh: 'akce' | 'dotace'; polozky: PolozkaSeznamu[]; roky: number[]; onChange: (a: PolozkaSeznamu[]) => void }) {
  const d = DRUH[props.druh];
  const upd = (i: number, p: Partial<PolozkaSeznamu>) => props.onChange(props.polozky.map((a, j) => (j === i ? { ...a, ...p } : a)));
  return (
    <div class="seznam">
      {props.polozky.length === 0 && <span class="small muted">{d.prazdne}</span>}
      {props.polozky.length > 0 && (
        <div class="akce hlavicka"><span class="hl">{d.sloupec}</span><span class="hl">Rok</span><span class="hl">{d.castka}</span><span /></div>
      )}
      {props.polozky.map((a, i) => (
        <div class="akce" key={i}>
          <input class="in" aria-label={`Název – ${d.aria}`} value={a.nazev} placeholder="název" onInput={(e) => upd(i, { nazev: (e.target as HTMLInputElement).value })} />
          <select class="in" aria-label={`Rok – ${d.aria}`} value={a.rok} onChange={(e) => upd(i, { rok: Number((e.target as HTMLSelectElement).value) })}>
            {!props.roky.includes(a.rok) && <option value={a.rok}>{a.rok} – mimo výhled</option>}
            {props.roky.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <NumIn label={`Částka – ${d.aria}`} placeholder="Kč" value={a.castka} onChange={(x) => upd(i, { castka: x ?? 0 })} />
          <button type="button" class="btn" aria-label={`Smazat ${a.nazev || d.aria}`} onClick={() => props.onChange(props.polozky.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button type="button" class="btn" style="align-self:flex-start" onClick={() => props.onChange([...props.polozky, { nazev: '', rok: props.roky[1] ?? props.roky[0], castka: 0 }])}>{d.pridat}</button>
    </div>
  );
}

// ------------------------------------------------------------------ výkaz
export function Prehled(props: Props) {
  const { obec, v, set, r } = props;
  const B = r.rud.vychoziRok; // rok výchozí vyhlášky
  const P = r.prvniRok; // první rok výhledu
  const uzky = useUzky();
  const [rokMobil, setRokMobil] = useState(P + 1);
  const [otevrene, setOtevrene] = useState<Set<string>>(new Set());
  const [kontrola, setKontrola] = useState(false);
  const toggle = (k: string) => setOtevrene((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const posledni = r.skutecnost[r.skutecnost.length - 1];
  const vse: Sloupec[] = [{ rok: posledni.rok, hist: true, b: posledni }, ...r.bilance.map((b) => ({ rok: b.rok, hist: false, b }))];
  const sloupce = uzky ? vse.filter((s) => !s.hist && s.rok === rokMobil) : vse;
  const ncol = sloupce.length + 1;

  const Bunky = (p: { f: (s: Sloupec) => number | null | undefined; fmt?: (x: number) => string }) => (
    <>{sloupce.map((s) => {
      const x = p.f(s);
      return <td key={s.rok} class={`n ${s.hist ? 'hist' : ''}`}>{x == null ? '' : (p.fmt ?? kc)(x)}</td>;
    })}</>
  );
  const Det = (p: { label: ComponentChildren; f: (s: Sloupec) => number | null | undefined; fmt?: (x: number) => string }) => (
    <tr class="det"><td>{p.label}</td><Bunky f={p.f} fmt={p.fmt} /></tr>
  );
  const Vstup = (p: { label: string; mapa: RokMapa; onChange: (m: RokMapa) => void; placeholder?: (s: Sloupec) => string }) => (
    <tr class="det">
      <td>{p.label}</td>
      {sloupce.map((s) => (
        <td key={s.rok} class="vstupy">
          {!s.hist && (
            <NumIn label={`${p.label} ${s.rok}`} value={p.mapa[s.rok] ?? null} zmeneno={p.mapa[s.rok] != null} placeholder={p.placeholder?.(s)}
              onChange={(x) => p.onChange({ ...p.mapa, [s.rok]: x })} />
          )}
        </td>
      ))}
    </tr>
  );
  const Text = (p: { children: ComponentChildren }) => <tr class="det"><td class="text" colSpan={ncol}>{p.children}</td></tr>;

  const rozbalitelne: Partial<Record<KlicRadku, () => ComponentChildren>> = {
    sdilene: () => obec.mc ? (
      <Text>Sdílené daně dostává město. Převody od {mestaGen(obec.mc.mesto, obec.mc.mestoNazev)} (položka 4137) jsou v přijatých transferech a odvozují se od sdílených daní města podle statutu.</Text>
    ) : (
      <>
        <Det label="DPFO (1111–1113)" f={(s) => (s.hist ? sumPol(obec, s.rok, ['1111', '1112', '1113']) : rudRok(r, s.rok)?.dpfo)} />
        <Det label="DPPO (1121)" f={(s) => (s.hist ? sumPol(obec, s.rok, ['1121']) : rudRok(r, s.rok)?.dppo)} />
        <Det label="DPH (1211)" f={(s) => (s.hist ? sumPol(obec, s.rok, ['1211']) : rudRok(r, s.rok)?.dph)} />
        <Det label="Procento obce (vyhláška MF, %)" f={(s) => (s.hist ? (obec.vyhlasky[s.rok]?.obec.p9 ?? 0) / 100 : rudRok(r, s.rok)?.procento)} fmt={proc} />
        <Det label="Obyvatelé k 1. 1." f={(s) => (s.hist ? obec.vyhlasky[s.rok]?.obec.obyv : rudRok(r, s.rok)?.obyv)} />
        <Det label="Celostátní DPH + DPFO + DPPO (mld. Kč)" f={(s) => (s.hist ? null : (rudRok(r, s.rok)!.natDph + rudRok(r, s.rok)!.natDpfo + rudRok(r, s.rok)!.natDppo))} fmt={(x) => num(x, 1)} />
        <Text>
          Výpočet: celostátní výnos (predikce MF) × podíl obcí {pct(rudRok(r, P)!.podilObci, 2)} × procento obce × zpřesnění {num(r.rud.backtest.koeficient, 4)}. Procento obce se mění s počtem obyvatel a dětí.
          {B <= props.sp.zakon.zaci.posledniVyhlaskaSeZvysenim && props.sp.zakon.zaci.posledniVyhlaskaSeZvysenim < v.horizont && (obec.vyhlasky[B]?.obec.zaci ?? 999) <= props.sp.zakon.zaci.hraniceZvyseni + props.sp.zakon.zaci.zvyseni && ` Od roku ${props.sp.zakon.zaci.posledniVyhlaskaSeZvysenim + 1} končí zvýšení +10 dětí pro malé obce (NV 427/2025 Sb.).`}
        </Text>
      </>
    ),
    dnv: () => (r.dnv ? <DnvDetail {...props} Det={Det} Text={Text} />
      : <Text>{r.pravidloMesta && r.pravidloMesta.dnv.druh !== 'vlastni' && r.pravidloMesta.dnv.druh !== 'cast' ? r.pravidloMesta.dnv.popis : 'Podrobný výpočet daně z nemovitých věcí není k dispozici – výnos se drží na skutečnosti posledního roku.'}</Text>),
    ostatniDanove: () => <Polozky {...props} trida="1o" Vstup={Vstup} Text={Text} />,
    trida2: () => <Polozky {...props} trida="2" Vstup={Vstup} Text={Text} />,
    trida3: () => <Polozky {...props} trida="3" Vstup={Vstup} Text={Text} />,
    trida4: () => (
      <>
        {r.prevodyMesta && (
          <>
            <Det label={`převody od ${obec.mc?.mesto === '554782' ? 'hl. m. Prahy' : 'města'} (4137)`} f={(s) => (s.hist ? sumPol(obec, s.rok, ['4137']) : v.prijmyPrepis['4']?.[s.rok] != null ? null : r.prevodyMesta!.find((x) => x.rok === s.rok)?.castka)} />
            <Det label={`index sdílených daní města${r.pravidloMesta?.prevody.zpozdeni === 2 ? ' (předloňský rok)' : ''}`} f={(s) => (s.hist ? null : r.prevodyMesta!.find((x) => x.rok === s.rok)?.index)} fmt={(x) => num(x, 3)} />
            <Vstup label="převody od města – známé částky (návrh rozpočtu města)" mapa={v.prevodyPrepis ?? {}} onChange={(m) => set('prevodyPrepis', m)} />
            {r.pravidloMesta && <Text>{r.pravidloMesta.prevody.popis}</Text>}
          </>
        )}
        <Det label="zadané dotace" f={(s) => (s.hist || v.prijmyPrepis['4']?.[s.rok] != null ? null : soucetRoku(v.dotace, s.rok))} />
        <Det label="ostatní transfery" f={(s) => (s.hist || v.prijmyPrepis['4']?.[s.rok] != null ? null : s.b.trida4 - soucetRoku(v.dotace, s.rok) - (r.prevodyMesta?.find((x) => x.rok === s.rok)?.castka ?? 0))} />
        <Text><b>Dotace</b><SeznamEditor druh="dotace" polozky={v.dotace} roky={range(P, v.horizont)} onChange={(a) => set('dotace', a)} /></Text>
        <Polozky {...props} trida="4" Vstup={Vstup} Text={Text} />
      </>
    ),
    bezne: () => (
      <>
        <Det label="platy (seskupení 50) × růst mezd a korekce" f={(s) => (s.hist ? null : r.rozpocet.beznePlaty[s.rok])} />
        <Det label="ostatní × růst cen a korekce" f={(s) => (s.hist ? null : r.rozpocet.bezneOstatni[s.rok])} />
        <Vstup label="známé změny (+/−)" mapa={v.bezneZmeny} onChange={(m) => set('bezneZmeny', m)} />
        <Vstup label="přepsat celkem" mapa={v.beznePrepis} onChange={(m) => set('beznePrepis', m)} />
        <Polozky {...props} trida="5" Vstup={Vstup} Text={Text} bezPrepisu />
        <Text>Růst mezd a cen podle predikce MF, za jejím horizontem 2 % + reálný růst mezd; navíc korekce {num((v.korekceVydaju ?? 0) * 100, 1)} % ročně (Nastavení výpočtu).{r.rozpocet.rustHistoricky != null && ` Běžné výdaje rostly v letech ${Math.min(...Object.keys(r.rozpocet.historieTrid).map(Number))}–${r.rozpocet.posledniRok} v průměru o ${pct(r.rozpocet.rustHistoricky)} ročně.`}</Text>
      </>
    ),
    kapitalove: () => (
      <>
        {r.rozpocet.letos && (
          <Det label={`očekávaná skutečnost ${r.rozpocet.letos.rok} (Monitor)`} f={(s) => (s.hist || s.rok !== r.rozpocet.letos!.rok || v.kapitalove[s.rok] != null ? null : s.b.kapitalove - soucetRoku(v.akce, s.rok))} />
        )}
        <Det label="investiční akce" f={(s) => (s.hist || v.kapitalove[s.rok] != null ? null : soucetRoku(v.akce, s.rok))} />
        <Text><b>Investiční akce</b><SeznamEditor druh="akce" polozky={v.akce} roky={range(P, v.horizont)} onChange={(a) => set('akce', a)} /></Text>
        <Vstup label="přepsat celkem" mapa={v.kapitalove} onChange={(m) => set('kapitalove', m)} />
      </>
    ),
    noveUvery: () => <Vstup label="čerpání nového úvěru" mapa={v.noveUvery} onChange={(m) => set('noveUvery', m)} />,
    splatky: () => {
      const f = r.rozpocet.financovani;
      const rokySplatek = Object.keys(r.rozpocet.historieTrid).map(Number).filter((y) => y > r.rozpocet.posledniRok - 3).sort();
      return (
        <>
          <Det label="podle pravidla" f={(s) => (s.hist ? null : -f.splatkyPravidlo[s.rok])} />
          <Vstup label="vlastní splátkový kalendář" mapa={v.splatkyPrepis} onChange={(m) => set('splatkyPrepis', m)} />
          <Text>
            Pravidlo: vyšší {rokySplatek.length > 1 ? `z mediánu splátek ${rokySplatek[0]}–${rokySplatek.at(-1)}` : `ze splátek ${rokySplatek[0]}`} ({kc(f.medianSplatek)} Kč) a 5 % úvěrů na začátku roku.
            {f.ostatniZavazky > 0.5 && ` Dluh z rozvahy (${kc(f.ostatniZavazky)} Kč) nejsou úvěry – nesplácí se.`}
            {f.letosSplaceno != null && r.rozpocet.letos && ` Letos splaceno (${odLedna(r.rozpocet.letos.mesic)}): ${kc(f.letosSplaceno)} Kč.`}
            {f.poHorizontu.zbyva > 0.5 && ` Po roce ${v.horizont} zbývá ${kc(f.poHorizontu.zbyva)} Kč úvěrů, při splátce ${kc(f.poHorizontu.splatka)} Kč ročně splaceno v roce ${f.poHorizontu.splacenoVRoce} (§ 3 odst. 2 zákona 250/2000 Sb.).`}
          </Text>
        </>
      );
    },
    zmenaStavuUctu: () => (
      <>
        <Vstup label="přepsat (+ zapojení / − uložení)" mapa={v.zmenaStavuUctu} onChange={(m) => set('zmenaStavuUctu', m)} />
        <Text>Dopočítá se tak, aby rozdíl byl 0: přebytek se uloží na účet (−), schodek se kryje zapojením zůstatku (+), nejvýš do výše prostředků na účtech.</Text>
      </>
    ),
  };

  const oddily: Record<string, string> = { prijmy: 'PŘÍJMY', vydaje: 'VÝDAJE', financovani: 'FINANCOVÁNÍ' };
  const radky: ComponentChildren[] = [];
  let oddil = '';
  for (const rd of RADKY_VYKAZU.filter((x) => x.oddil !== 'stav')) {
    if (rd.oddil !== oddil && oddily[rd.oddil]) radky.push(<tr class="oddil" key={'o' + rd.oddil}><td colSpan={ncol}>{oddily[rd.oddil]}</td></tr>);
    oddil = rd.oddil;
    const det = rozbalitelne[rd.klic];
    const open = otevrene.has(rd.klic);
    const cls = rd.klic === 'saldo' ? 'saldo' : rd.klic === 'rozdil' ? 'rozdil' : rd.soucet ? 'soucet' : rd.uroven ? 'sub' : '';
    radky.push(
      <tr class={cls} key={rd.klic}>
        <td>
          {det ? (
            <button type="button" class="rozbal" aria-expanded={open} onClick={() => toggle(rd.klic)}><span aria-hidden="true" class="sipka">{open ? '▾' : '▸'}</span>{rd.nazev}</button>
          ) : rd.nazev}
          {rd.kod && <span class="kod">{rd.kod}<Vysvetlivka kod={rd.kod} rs={props.sp.polozky} /></span>}
        </td>
        {sloupce.map((s) => {
          const x = hodnotyVykazu(s.b)[rd.klic];
          return <td key={s.rok} class={`n ${s.hist ? 'hist' : ''} ${rd.klic === 'rozdil' && x != null && Math.abs(x) > 0.5 ? 'neg' : ''}`}>{x == null ? '' : kc(Math.abs(x) < 0.5 ? 0 : x)}</td>;
        })}
      </tr>,
    );
    if (det && open) radky.push(<>{det()}</>);
  }

  return (
    <div class="layout">
      <CoVite obec={obec} v={v} set={set} r={r} otevriNastaveni={props.otevriNastaveni} upravitRucni={props.upravitRucni} />
      <main class="main">
        {uzky && (
          <div class="rokovky" role="group" aria-label="Rok">
            {r.bilance.map((b) => (
              <button key={b.rok} type="button" class={`btn ${b.rok === rokMobil ? 'primary' : ''}`} aria-pressed={b.rok === rokMobil} onClick={() => setRokMobil(b.rok)}>{b.rok}</button>
            ))}
          </div>
        )}
        <div class="scroll">
          <table class="vykaz">
            <thead>
              <tr>
                <th>Výhled rozpočtu, Kč</th>
                {sloupce.map((s) => (
                  <th key={s.rok} class={s.hist ? 'hist' : ''}>{s.hist ? `${s.rok} skut.` : s.rok === P ? `${s.rok} ${r.rozpocet.letos ? 'oček.' : 'odhad'}` : s.rok === P + 1 ? `${s.rok} rozpočet` : s.rok}</th>
                ))}
              </tr>
            </thead>
            <tbody>{radky}</tbody>
            <tbody class="stavove">
              <tr class="mezera"><td colSpan={ncol} /></tr>
              {RADKY_VYKAZU.filter((x) => x.oddil === 'stav').map((rd) => (
                <tr key={rd.klic}><td>{rd.nazev}</td>{sloupce.map((s) => { const x = rd.klic === 'dluh' && dluhNezadan(obec) ? null : hodnotyVykazu(s.b)[rd.klic]; return <td key={s.rok} class={`n ${s.hist ? 'hist' : ''}`}>{x == null ? '' : kc(x)}</td>; })}</tr>
              ))}
            </tbody>
          </table>
        </div>
        {!obec.mc && <p class="pozn">
          Model sdílených daní se v letech {r.rud.backtest.roky[0]?.rok}–{r.rud.backtest.roky.at(-1)?.rok} lišil od skutečnosti nejvýš o {pct(Math.max(...r.rud.backtest.roky.map((x) => Math.abs(x.pomer - 1))))}
          {r.prubezna && `, letos o ${pct(Math.abs(r.prubezna.pomer - 1))}`}.{' '}
          <button type="button" class="btn link" aria-expanded={kontrola} onClick={() => setKontrola(!kontrola)}>rozpis</button>
        </p>}
        {kontrola && !obec.mc && <Kontrola r={r} v={v} set={set} />}
        <KrizovyTest {...props} />
        <details style="margin-top:10px">
          <summary class="small" style="cursor:pointer">Porovnat se schváleným rozpočtem {v.schvalenyRozpocetRok ?? P + 1}</summary>
          <table class="mini" style="margin-top:6px">
            <thead><tr><th>Třída</th><th>Schválený rozpočet</th><th>Výhled</th><th>Rozdíl</th></tr></thead>
            <tbody>
              {['1', '2', '3', '4', '5', '6', '8'].map((t) => {
                const c = r.srovnaniSchvaleny.find((q) => q.trida === t);
                return (
                  <tr key={t}>
                    <td>Třída {t}</td>
                    <td><NumIn label={`Schválený rozpočet třída ${t}`} value={v.schvalenyRozpocet[t] ?? null} onChange={(x) => {
                      const nove = { ...v.schvalenyRozpocet, [t]: x };
                      set('schvalenyRozpocet', nove);
                      // Rok se zafixuje s prvním zadaným číslem a uvolní, když jsou pole zase prázdná.
                      if (Object.values(nove).every((y) => y == null)) set('schvalenyRozpocetRok', undefined);
                      else if (v.schvalenyRozpocetRok == null) set('schvalenyRozpocetRok', P + 1);
                    }} /></td>
                    <td class="n">{c ? kc(c.vyhled) : ''}</td>
                    <td class={`n ${c?.velky ? 'neg' : ''}`}>{c ? kc(c.rozdil) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
        <p class="pozn">{POZNAMKA_SKLADBA} Řádky s ▸ se rozbalí do položek, výpočtu a polí k přepsání.</p>
      </main>
    </div>
  );
}

/** Krizový test: propad sdílených daní jako v minulých krizích (core/krize.ts). */
function KrizovyTest(props: Props) {
  const { sp, obec, v, r } = props;
  const vys = useMemo(() => KRIZE.map((k) => krizovyTest(sp, obec, v, r, k)).filter((x): x is VysledekKrize => !!x), [sp, obec, v, r]);
  if (!vys.length) return null;
  const H = v.horizont;
  return (
    <div class="krize">
      <h3>Krizový test</h3>
      <p class="pozn">Sdílené daně{obec.mc ? ' města' : ''} se od roku {vys[0].rok} vyvíjejí jako v minulé krizi; výdaje beze změny. Příjmy nižší = o kolik méně než ve výhledu.</p>
      <div class="scroll">
        <table class="mini">
          <thead><tr><th>Krize jako v roce</th><th>Příjmy nižší v roce {vys[0].rok}</th><th>Příjmy nižší celkem {r.prvniRok}–{H}</th><th>Prostředky na účtech k 31. 12. {H}</th><th>Nejníž</th><th>Chybí</th></tr></thead>
          <tbody>
            {vys.map((x) => (
              <tr key={x.krize.id}>
                <td title={x.krize.zdroj}>{x.krize.id}: {popisPrubehu(x.krize)}</td>
                <td>{kc(x.vypadekRokKrize)}</td>
                <td>{kc(x.vypadek)}</td>
                <td>{x.stavKonec == null ? '–' : kc(x.stavKonec)}</td>
                <td>{x.stavMin == null ? '–' : `${kc(x.stavMin)} (${x.rokMin})`}</td>
                <td class={x.chybi > 0.5 ? 'neg' : ''}>{x.chybi > 0.5 ? `${kc(x.chybi)} (${x.rokyChybi.join(', ')})` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="pozn">Zdroj: {vys.map((x) => x.krize.zdroj).join('; ')}.</p>
    </div>
  );
}

function rudRok(r: Vysledek, y: number) {
  return r.rud.roky.find((x) => x.rok === y);
}
function sumPol(obec: ObecData, y: number, kody: string[]) {
  const o = obec.monitor.obdobi[`${y}-12`];
  return kody.reduce((s, k) => s + (o?.p[k]?.[0] ?? 0), 0);
}

/** Rozbalené seznamy položek (přežijí překreslení výkazu po změně vstupu). */
const OTEVRENE_POLOZKY = new Set<string>();

function Polozky(props: Props & { trida: string; Vstup: any; Text: any; bezPrepisu?: boolean }) {
  const { r, v, set, trida, Vstup, Text } = props;
  const L = r.rozpocet.letos;
  const pol = r.rozpocet.polozky.filter((p) => p.trida === trida && (p.historie[r.rozpocet.posledniRok] || p.zaklad || p.ocekavano || p.letosSkutecnost));
  const hist = Object.keys(r.rozpocet.historieTrid).map(Number).sort();
  const pridane = v.jednorazovePridane ?? [];
  const prepni = (p: (typeof pol)[number], on: boolean) => {
    // Medián zapnutý automaticky lze vypnout, u kterékoli jiné položky ručně zapnout.
    if (p.jednorazovaAuto) set('jednorazoveVypnute', on ? v.jednorazoveVypnute.filter((k) => k !== p.kod) : [...v.jednorazoveVypnute, p.kod]);
    else set('jednorazovePridane', on ? [...pridane, p.kod] : pridane.filter((k) => k !== p.kod));
  };
  return (
    <>
      {!props.bezPrepisu && <Vstup label="přepsat celkem" mapa={v.prijmyPrepis[trida] ?? {}} onChange={(m: RokMapa) => set('prijmyPrepis', { ...v.prijmyPrepis, [trida]: m })} />}
      <Text>
        <details open={OTEVRENE_POLOZKY.has(trida)} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; o ? OTEVRENE_POLOZKY.add(trida) : OTEVRENE_POLOZKY.delete(trida); }}>
          <summary style="cursor:pointer">Položky ({pol.length}){pol.some((p) => p.jednorazova) ? `, medián u ${pol.filter((p) => p.jednorazova).length}` : ''}</summary>
          <div class="scroll">
            <table class="mini" style="margin-top:6px">
              <thead>
                <tr>
                  <th>Položka</th>{hist.map((y) => <th key={y}>{y}</th>)}
                  {L && <><th title="Skutečnost od začátku roku">{L.rok} {odLedna(L.mesic)}</th><th title="Skutečnost od začátku roku + obvyklý zbytek roku">{L.rok} oček.</th></>}
                  <th>do výhledu</th>{hist.length > 1 && <th>mimořádná (medián)</th>}
                </tr>
              </thead>
              <tbody>
                {pol.map((p) => (
                  <tr key={p.kod}>
                    <td>{props.obec.mc?.rucni ? (RUCNI_RADKY.find((x) => x.kod === p.kod)?.nazev ?? p.kod) : <>{p.kod}<Vysvetlivka kod={p.kod} rs={props.sp.polozky} /></>}</td>
                    {hist.map((y) => <td key={y}>{kc(p.historie[y])}</td>)}
                    {L && <><td>{kc(p.letosSkutecnost ?? 0)}</td><td>{kc(p.ocekavano ?? 0)}</td></>}
                    <td>{kc(p.zaklad)}</td>
                    {hist.length > 1 && (
                      <td title={p.jednorazovaAuto ? 'zapnuto automaticky' : ''}>
                        <input type="checkbox" aria-label={`Položka ${p.kod}: mimořádná (medián)`} checked={p.jednorazova} onChange={(e) => prepni(p, (e.target as HTMLInputElement).checked)} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="pozn">
            Do výhledu jde {L ? `očekávaná skutečnost ${L.rok}` : `skutečnost ${r.rozpocet.posledniRok}`}{hist.length > 1 && `, se zaškrtnutím medián let ${hist[0]}–${hist[hist.length - 1]}`}{(trida === '1o' || trida === '2') && '; dál roste s inflací'}.
            {hist.length > 1 && (trida === '3' || trida === '4') && ' Zaškrtne se samo, když je poslední rok víc než 1,5× nad mediánem.'}
          </p>
        </details>
      </Text>
    </>
  );
}

function DnvDetail(props: Props & { Det: any; Text: any }) {
  const { obec, v, set, r, Det, Text } = props;
  const d = r.dnv!;
  const B = r.prvniRok;
  const roky = range(B, v.horizont);
  const dum = parametryDomu(obec.dnv!, v);
  return (
    <>
      <Det label="stávající nemovitosti" f={(s: Sloupec) => { const x = d.roky.find((q) => q.rok === s.rok); return s.hist ? null : x && x.zaklad * x.faktorSkupin * x.indexZakona; }} />
      <Det label="nové domy" f={(s: Sloupec) => { const x = d.roky.find((q) => q.rok === s.rok); return s.hist ? null : x && x.domyKumul * x.danDomu * x.indexZakona; }} />
      <Det label="inflační koeficient (§ 11f)" f={(s: Sloupec) => (s.hist ? null : d.roky.find((q) => q.rok === s.rok)?.inflacniKoef)} fmt={(x: number) => num(x, 1)} />
      <Text>
        <details>
          <summary style="cursor:pointer">Skupiny nemovitostí a místní koeficienty (vyhlášky {obec.mc ? 'města' : 'obce'})</summary>
          <div class="scroll">
            <table class="mini" style="margin-top:6px">
              <thead><tr><th>Skupina</th><th>podíl</th><th>{d.vychoziRok}</th>{roky.map((y) => <th key={y}>{y}</th>)}</tr></thead>
              <tbody>
                {(r.dnvVstup ?? obec.dnv!).skupiny.map((sk) => (
                  <tr key={sk.id}>
                    <td title={sk.poznamka}>{sk.druh === 'stavba' ? 'Stavby ' : 'Pozemky '}{sk.nazev}</td>
                    <td>{pct(sk.podil)}</td>
                    <td>{num(sk.koefVychozi, 1)}</td>
                    {roky.map((y) => {
                      const k = d.roky.find((q) => q.rok === y)!.skupiny.find((q) => q.id === sk.id)!.koef;
                      return (
                        <td key={y}>
                          <NumIn decimals={1} label={`${sk.nazev} ${y}`} value={v.dnvKoef[sk.id]?.[y] ?? k} zmeneno={v.dnvKoef[sk.id]?.[y] != null}
                            onChange={(x) => set('dnvKoef', { ...v.dnvKoef, [sk.id]: { ...(v.dnvKoef[sk.id] ?? {}), [y]: x } })} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {obec.dnv!.odhadRuian
            ? <p class="pozn">Podíly skupin jsou odhad (RÚIAN), celková daň odpovídá skutečnosti {d.vychoziRok}.</p>
            : <p class="pozn">Podíly skupin jsou odhad, celková daň odpovídá skutečnosti {d.vychoziRok}.</p>}
          {obec.dnv!.varovani?.map((x) => (
            <p key={x.vyhlaska} class="pozn">Vyhláška <a href={x.url} target="_blank" rel="noopener">{x.vyhlaska}</a>: koeficienty se nepodařilo spolehlivě načíst – zkontrolujte je.</p>
          ))}
        </details>
        <details>
          <summary style="cursor:pointer">Nový rodinný dům: {kc(d.roky[1]?.danDomu ?? d.roky[0].danDomu)} Kč ročně</summary>
          <div style="display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:6px">
            {([['zastavenaPlocha', 'Zastavěná plocha m²', undefined], ['dalsichPodlazi', 'Další podlaží', undefined], ['koefVelikosti', 'Koef. velikosti obce', 1], ['zahrada', 'Zahrada m²', undefined], ['cenaPudy', 'Cena půdy Kč/m²', 2]] as const).map(([k, l, dec]) => (
              <label key={k} class="small" style="display:flex;flex-direction:column;gap:2px">{l}
                <NumIn label={l} decimals={dec} value={(dum as any)[k]} onChange={(x) => set('dnvDum', { ...v.dnvDum, [k]: x ?? 0 })} />
              </label>
            ))}
          </div>
        </details>
        {d.ytd && d.ytd.pomer < 1 && (
          <Check checked={v.dnvDolniOdhad} onChange={(x) => set('dnvDolniOdhad', x)}>
            Počítat s letošním poklesem výběru ({odLedna(d.ytd.mesic)} −{pct(1 - d.ytd.pomer)} proti loňsku)
          </Check>
        )}
      </Text>
    </>
  );
}

function Kontrola(props: { r: Vysledek; v: Vstupy; set: Nastav }) {
  const { r, v, set } = props;
  const bt = r.rud.backtest;
  return (
    <div class="scroll">
      <table class="mini">
        <thead><tr><th>Sdílené daně</th>{bt.roky.map((x) => <th key={x.rok}>{x.rok}</th>)}</tr></thead>
        <tbody>
          <tr><td>Skutečnost (Monitor)</td>{bt.roky.map((x) => <td key={x.rok}>{kc(x.skutecnost)}</td>)}</tr>
          <tr><td>Model (vyhláška × celostátní výnos)</td>{bt.roky.map((x) => <td key={x.rok}>{kc(x.model)}</td>)}</tr>
          <tr><td>Poměr</td>{bt.roky.map((x) => <td key={x.rok}>{num(x.pomer, 4)}</td>)}</tr>
          <tr>
            <td>Započítat do zpřesnění</td>
            {bt.roky.map((x) => (
              <td key={x.rok}>
                <input type="checkbox" aria-label={`Započítat ${x.rok}`} checked={x.zahrnout} onChange={(e) => {
                  const on = (e.target as HTMLInputElement).checked;
                  const vyn = bt.roky.filter((q) => !q.zahrnout).map((q) => q.rok);
                  set('kalibraceVynechane', on ? vyn.filter((q) => q !== x.rok) : [...new Set([...vyn, x.rok])].sort());
                  if (v.kalibraceRoky) set('kalibraceRoky', null);
                }} />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <p class="pozn">Zpřesňující koeficient = průměr započtených poměrů = {num(bt.koeficient, 5)}{v.kalibrace ? '' : ' (vypnuto v nastavení)'}.</p>
    </div>
  );
}
