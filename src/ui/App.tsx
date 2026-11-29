import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import { vypocet } from '../core/vyhled';
import { vychoziVstupy } from '../core/vstupy';
import type { Jednotka } from '../core/vykaz';
import { Zdroje } from './components';
import { HledaniObce, type IndexObci } from './HledaniObce';
import { datum } from './format';
import { ExportDialog, Nastaveni, Pruvodce } from './Okna';
import { Prehled, type Nastav } from './Prehled';
import { zapisDoUrl, type Pohled } from './stav';
import { Zprava } from './Zprava';

/** Web autora v patičce. */
const AUTOR_WEB = 'https://jansevic.cz/';

export function App(props: { sp: SpolecnaData; obec: ObecData; zmeny: Partial<Vstupy>; pohled: Pohled; index: IndexObci; zmenitObec: (kod: string) => void }) {
  const { sp, obec } = props;
  const base = useMemo(() => vychoziVstupy(obec), [obec]);
  const [v, setV] = useState<Vstupy>({ ...base, ...props.zmeny });
  const [pohled, setPohled] = useState<Pohled>(props.pohled);
  const [okno, setOkno] = useState<null | 'pruvodce' | 'nastaveni' | 'export'>(null);
  const [exportVolby, setExportVolby] = useState<{ jednotka?: Jednotka; odRoku?: number } | undefined>();
  const [zkopirovano, setZkopirovano] = useState(false);
  const [hledat, setHledat] = useState(false);
  const set: Nastav = (k, val) => setV((s) => ({ ...s, [k]: val }));
  useEffect(() => zapisDoUrl(obec.kod, v, base, pohled), [v, pohled]);
  const r = useMemo(() => vypocet(sp, obec, v), [sp, obec, v]);
  const vv = obec.vyhlasky[r.rud.vychoziRok];

  return (
    <>
      <header class="top">
        <span class="brand">Kalkulačka RUD</span>
        <div class="obec-vyber">
          <button type="button" class="obec" aria-expanded={hledat} onClick={() => setHledat(!hledat)} title="Změnit obec">
            {obec.nazev} <span class="muted small">okres {obec.okres}</span> <span aria-hidden="true" class="sipka-dolu">▾</span>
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
          { nazev: 'Monitor státní pokladny', url: obec.monitor.zdroj.url, datum: obec.monitor.zdroj.datum },
          ...(obec.dnv ? [{ nazev: 'vyhlášky obce o dani z nemovitých věcí', url: obec.dnv.zdroj.find((z) => z.url?.includes('sbirkapp'))?.url, datum: '' }] : []),
        ]} />
      </div>

      {pohled === 'prehled'
        ? <Prehled sp={sp} obec={obec} v={v} set={set} r={r} otevriNastaveni={() => setOkno('nastaveni')} />
        : <Zprava sp={sp} obec={obec} v={v} set={set} r={r} exportuj={(jednotka, odRoku) => { setExportVolby({ jednotka, odRoku }); setOkno('export'); }} />}

      <footer class="paticka">
        <p class="autor">
          <b>Kalkulačka RUD</b> · vytvořil <a href={AUTOR_WEB} target="_blank" rel="noopener">Ing. Jan Ševic</a>
        </p>
        Data: vyhlášky MF (e-Sbírka), predikce MF, Monitor státní pokladny – zdroj dat MF ČR (<a href="https://monitor.statnipokladna.gov.cz/datovy-katalog/licence" target="_blank" rel="noopener">podmínky užití</a>, staženo {datum(obec.monitor.zdroj.datum)}), ČSÚ, Sbírka právních předpisů ÚSC.
        Ministerstvo financí kalkulačku nevydává ani nepodporuje. Výpočet je odhad, nenahrazuje rozpočtovou odpovědnost obce. Členění výkazu podle vyhlášky č. 412/2021 Sb., o rozpočtové skladbě.
        {' '}<button type="button" class="btn link" onClick={() => setV(base)}>Obnovit výchozí hodnoty</button>
      </footer>

      {okno === 'pruvodce' && <Pruvodce sp={sp} obec={obec} v={v} setV={setV} zavrit={() => setOkno(null)} />}
      {okno === 'nastaveni' && <Nastaveni v={v} set={set} r={r} zavrit={() => setOkno(null)} />}
      {okno === 'export' && <ExportDialog sp={sp} obec={obec} v={v} r={r} vychozi={exportVolby} zavrit={() => setOkno(null)} />}
    </>
  );
}
