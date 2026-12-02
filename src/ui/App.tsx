import { druhCasti, popisZdroje } from '../core/mc';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { dostupneStavy, keStavu, klicStavu, nejnovejsiStav, stavZKlice, type StavDat } from '../core/stav';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import { vypocet, type Vysledek } from '../core/vyhled';
import { vRozsahu, vychoziVstupy } from '../core/vstupy';
import type { Jednotka } from '../core/vykaz';
import { Zdroje } from './components';
import { dvojniky, HledaniObce, type IndexObci } from './HledaniObce';
import { datum } from './format';
import { ExportDialog, Nastaveni, Pruvodce } from './Okna';
import { Prehled, type Nastav } from './Prehled';
import { diff, zapisDoUrl, type Pohled } from './stav';
import { Zprava } from './Zprava';

/** Web autora v patičce. */
const AUTOR_WEB = 'https://jansevic.cz/';

const MESICE = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const MESICE_6 = ['lednu', 'únoru', 'březnu', 'dubnu', 'květnu', 'červnu', 'červenci', 'srpnu', 'září', 'říjnu', 'listopadu', 'prosinci'];
const nazevStavu = (s: StavDat, sestyPad = false) => `${(sestyPad ? MESICE_6 : MESICE)[s.mesic - 1]} ${s.rok}`;

export function App(props: { sp: SpolecnaData; obec: ObecData; zmeny: Partial<Vstupy>; pohled: Pohled; stav?: string | null; index: IndexObci; zmenitObec: (kod: string) => void; upravitRucni?: () => void }) {
  const nejnovejsi = useMemo(() => nejnovejsiStav(props.obec), [props.obec]);
  const stavy = useMemo(() => dostupneStavy(props.sp, props.obec), [props.sp, props.obec]);
  // Paměť: výpočet podle dat známých ve zvoleném měsíci (null = nejnovější data).
  const [stav, setStavDat] = useState<StavDat | null>(() => {
    const s = props.stav ? stavZKlice(props.stav) : null;
    return s && stavy.some((x) => klicStavu(x) === klicStavu(s)) && klicStavu(s) !== klicStavu(nejnovejsi) ? s : null;
  });
  const { sp, obec } = useMemo(() => (stav ? keStavu(props.sp, props.obec, stav) : { sp: props.sp, obec: props.obec }), [stav, props.sp, props.obec]);
  const base = useMemo(() => vychoziVstupy(obec), [obec]);
  const [v, setV] = useState<Vstupy>(() => vRozsahu(obec, { ...base, ...props.zmeny }));
  // Údaje, které uživatel zadal (i když se shodují s výchozí hodnotou některého měsíce), a jím zvolený
  // konec výhledu – po přepnutí měsíce zůstanou, ostatní se vezme z výchozích hodnot zvoleného měsíce.
  const dotcene = useRef<Set<keyof Vstupy>>(new Set(Object.keys(props.zmeny) as (keyof Vstupy)[]));
  const chtenyHorizont = useRef<number | null>(props.zmeny.horizont ?? null);
  const zmenStav = (k: string) => {
    const s = k ? stavZKlice(k) : null;
    const novy = s && klicStavu(s) !== klicStavu(nejnovejsi) ? s : null;
    const d = novy ? keStavu(props.sp, props.obec, novy) : { sp: props.sp, obec: props.obec };
    setV((cur) => {
      const nv: Vstupy = { ...vychoziVstupy(d.obec) };
      for (const key of new Set([...dotcene.current, ...(Object.keys(diff(cur, base)) as (keyof Vstupy)[])])) {
        if (key !== 'horizont') (nv as any)[key] = cur[key];
      }
      return vRozsahu(d.obec, chtenyHorizont.current != null ? { ...nv, horizont: chtenyHorizont.current } : nv);
    });
    setStavDat(novy);
  };
  const setVUzivatel = (nv: Vstupy) => {
    for (const key of Object.keys(nv) as (keyof Vstupy)[]) if (JSON.stringify(nv[key]) !== JSON.stringify(v[key])) dotcene.current.add(key);
    if (nv.horizont !== v.horizont) chtenyHorizont.current = nv.horizont;
    setV(nv);
  };
  const obnovit = () => {
    dotcene.current.clear();
    chtenyHorizont.current = null;
    setV(base);
  };
  // Pro porovnání: dnes známá skutečnost let, která v době zvoleného stavu byla budoucností.
  const skutecnostDnes = useMemo(() => (stav ? vypocet(props.sp, props.obec, vychoziVstupy(props.obec)).skutecnost : null), [stav]);
  const [pohled, setPohled] = useState<Pohled>(props.pohled);
  const [okno, setOkno] = useState<null | 'pruvodce' | 'nastaveni' | 'export'>(null);
  const [exportVolby, setExportVolby] = useState<{ jednotka?: Jednotka; odRoku?: number } | undefined>();
  const [zkopirovano, setZkopirovano] = useState(false);
  const [hledat, setHledat] = useState(false);
  const dvojice = useMemo(() => dvojniky(props.index), [props.index]);
  const set: Nastav = (k, val) => {
    dotcene.current.add(k);
    if (k === 'horizont') chtenyHorizont.current = val as number;
    setV((s) => ({ ...s, [k]: val }));
  };
  useEffect(() => zapisDoUrl(obec.kod, v, base, pohled, stav ? klicStavu(stav) : null, props.obec.mc?.rucni), [v, pohled, stav]);
  const r = useMemo(() => vypocet(sp, obec, v), [sp, obec, v]);
  const vv = obec.vyhlasky[r.rud.vychoziRok];

  return (
    <>
      <header class="top">
        <span class="brand">Střednědobý výhled obce</span>
        <div class="obec-vyber">
          <button type="button" class="obec" aria-expanded={hledat} onClick={() => setHledat(!hledat)} title="Změnit obec">
            {obec.nazev} <span class="muted small">{obec.mc ? `${druhCasti(obec.mc.mesto)} · ${obec.mc.mesto === '554782' ? 'hl. m. Praha' : obec.mc.mestoNazev}` : `okres ${obec.okres}`}{dvojice.has(obec.kod) && ` · kód ${obec.kod}`}</span> <span aria-hidden="true" class="sipka-dolu">▾</span>
          </button>
          {hledat && (
            <div class="obec-popover">
              <HledaniObce id="zmena-obce" index={props.index} autoFocus onZavrit={() => setHledat(false)} onVyber={(k) => { setHledat(false); if (k !== obec.kod) props.zmenitObec(k); }} />
            </div>
          )}
        </div>
        <div class="seg" role="group" aria-label="Pohled">
          <button type="button" aria-pressed={pohled === 'prehled'} onClick={() => setPohled('prehled')}>Přehled</button>
          <button type="button" aria-pressed={pohled === 'zprava'} onClick={() => setPohled('zprava')}>Zpráva</button>
        </div>
        <span class="grow" />
        <button type="button" class="btn primary" onClick={() => setOkno('pruvodce')}>Vyplnit průvodcem</button>
        <button type="button" class="btn" onClick={() => { setExportVolby(undefined); setOkno('export'); }}>Export</button>
        <button type="button" class="btn" onClick={async () => {
          try { await navigator.clipboard.writeText(location.href); setZkopirovano(true); setTimeout(() => setZkopirovano(false), 2000); } catch { prompt('Odkaz na výpočet:', location.href); }
        }}>{zkopirovano ? 'Zkopírováno' : 'Sdílet odkaz'}</button>
      </header>
      <div class="zdroje">
        Načteno: <Zdroje zdroje={[
          { nazev: `vyhláška MF č. ${vv.cislo} Sb.`, url: vv.url, datum: vv.ucinnostOd },
          { nazev: 'predikce MF', url: sp.predikce.zdroj[0].url, datum: sp.predikce.zdroj[0].datum },
          { nazev: 'makro MF', url: sp.makro.zdroj[0].url, datum: sp.makro.zdroj[0].datum },
          obec.mc?.rucni
            ? { nazev: obec.mc.rucni.zdroj ? popisZdroje(obec.mc.rucni) : 'rozpočet zadaný ručně', url: obec.mc.rucni.zdroj?.url, datum: obec.mc.predvyplneni && obec.mc.rucni.zdroj ? obec.mc.predvyplneni.zdroj.datum : '' }
            : { nazev: 'Monitor státní pokladny', url: obec.monitor.zdroj.url, datum: obec.monitor.zdroj.datum },
          ...(obec.dnv && !obec.dnv.bezVyhlasek ? [{ nazev: 'vyhlášky obce o dani z nemovitých věcí', url: obec.dnv.zdroj.find((z) => z.url?.includes('sbirkapp'))?.url, datum: '' }] : []),
        ]} />
        {stavy.length > 1 && (
          <label class="stav-dat">
            {' · '}Data k:{' '}
            <select value={stav ? klicStavu(stav) : ''} onChange={(e) => zmenStav((e.target as HTMLSelectElement).value)} aria-label="Stav dat ke konci měsíce">
              <option value="">{nazevStavu(nejnovejsi)} (nejnovější)</option>
              {stavy.filter((s) => klicStavu(s) !== klicStavu(nejnovejsi)).map((s) => <option key={klicStavu(s)} value={klicStavu(s)}>{nazevStavu(s)}</option>)}
            </select>
          </label>
        )}
      </div>

      {(stav || r.upozorneni.length > 0) && (
        <div class="upozorneni">
          {stav && (
            <div class="alert">
              <b>Výhled podle dat známých v {nazevStavu(stav, true)}.</b>
              {skutecnostDnes && <SkutecnostOdTe skutecnost={skutecnostDnes} r={r} />}
              {' '}<button type="button" class="btn link" onClick={() => zmenStav('')}>Zpět na nejnovější data</button>
            </div>
          )}
          <Upozorneni seznam={r.upozorneni} upravitRucni={props.upravitRucni} />
        </div>
      )}

      {pohled === 'prehled'
        ? <Prehled key={klicStavu(stav ?? nejnovejsi)} sp={sp} obec={obec} v={v} set={set} r={r} otevriNastaveni={() => setOkno('nastaveni')} upravitRucni={props.upravitRucni} />
        : <Zprava key={klicStavu(stav ?? nejnovejsi)} sp={sp} obec={obec} v={v} set={set} r={r} exportuj={(jednotka, odRoku) => { setExportVolby({ jednotka, odRoku }); setOkno('export'); }} />}

      <footer class="paticka">
        <p class="autor">
          <b>Střednědobý výhled obce</b> · vytvořil <a href={AUTOR_WEB} target="_blank" rel="noopener">Ing. Jan Ševic</a>
        </p>
        Data: vyhlášky MF (e-Sbírka), predikce MF, Monitor státní pokladny – zdroj dat MF ČR (<a href="https://monitor.statnipokladna.gov.cz/datovy-katalog/licence" target="_blank" rel="noopener">podmínky užití</a>, staženo {datum((obec.mc?.mestoMonitor ?? obec.monitor).zdroj.datum)}), ČSÚ, Sbírka právních předpisů ÚSC{obec.mc?.rucni?.zdroj ? `, ${popisZdroje(obec.mc.rucni)}` : ''}.
        Ministerstvo financí kalkulačku nevydává ani nepodporuje. Výpočet je odhad, nenahrazuje rozpočtovou odpovědnost obce.
        {' '}<button type="button" class="btn link" onClick={obnovit}>Obnovit výchozí hodnoty</button>
      </footer>

      {okno === 'pruvodce' && <Pruvodce sp={sp} obec={obec} v={v} setV={setVUzivatel} zavrit={() => setOkno(null)} />}
      {okno === 'nastaveni' && <Nastaveni sp={sp} v={v} set={set} r={r} zavrit={() => setOkno(null)} />}
      {okno === 'export' && <ExportDialog sp={sp} obec={obec} v={v} r={r} vychozi={exportVolby} zavrit={() => setOkno(null)} />}
    </>
  );
}

/** Co se v letech výhledu skutečně stalo (dnes známá skutečnost celých let). */
function SkutecnostOdTe(props: { skutecnost: Vysledek['skutecnost']; r: Vysledek }) {
  const roky = props.r.bilance.map((b) => ({ b, s: props.skutecnost.find((x) => x.rok === b.rok) })).filter((x) => x.s);
  if (!roky.length) return null;
  const kc = (x: number) => Math.round(x / 1000).toLocaleString('cs-CZ');
  return (
    <span>
      {' '}Skutečnost (tis. Kč, výhled → skutečnost):{' '}
      {roky.map(({ b, s }, i) => (
        <span key={b.rok}>{i > 0 && '; '}{b.rok} příjmy {kc(b.prijmy)} → {kc(s!.prijmy)}, výdaje {kc(b.vydaje)} → {kc(s!.vydaje)}, saldo {kc(b.saldo)} → {kc(s!.saldo)}</span>
      ))}.
    </span>
  );
}

/** Upozornění: nejdřív varování, nejvýš dvě viditelná, ostatní sbalená. */
function Upozorneni(props: { seznam: Vysledek['upozorneni']; upravitRucni?: () => void }) {
  const serazene = [...props.seznam].sort((a, b) => (a.uroven === b.uroven ? 0 : a.uroven === 'varovani' ? -1 : 1));
  const radek = (u: Vysledek['upozorneni'][number], i: number) => (
    <div key={i} class={`alert${u.uroven === 'info' ? ' info' : ''}`}>
      {u.text}
      {u.akce === 'upravitRucni' && props.upravitRucni && <>{' '}<button type="button" class="btn link" onClick={props.upravitRucni}>Upravit zadání</button></>}
    </div>
  );
  return (
    <>
      {serazene.slice(0, 2).map(radek)}
      {serazene.length > 2 && (
        <details class="dalsi-upozorneni">
          <summary>Další poznámky ({serazene.length - 2})</summary>
          {serazene.slice(2).map((u, i) => radek(u, i + 2))}
        </details>
      )}
    </>
  );
}
