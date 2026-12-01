import { Component, render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import { App } from './App';
import { HledaniObce, type IndexObci } from './HledaniObce';
import { ctiZUrl, posledniHash, type Pohled } from './stav';
// Písma z vlastního webu (žádné požadavky na cizí servery); jen latinka a latinka s diakritikou.
import '@fontsource/source-sans-3/latin-400.css';
import '@fontsource/source-sans-3/latin-ext-400.css';
import '@fontsource/source-sans-3/latin-600.css';
import '@fontsource/source-sans-3/latin-ext-600.css';
import '@fontsource/source-sans-3/latin-700.css';
import '@fontsource/source-sans-3/latin-ext-700.css';
import '@fontsource/source-serif-4/latin-600.css';
import '@fontsource/source-serif-4/latin-ext-600.css';
import './styles.css';

// Bez obce v odkazu se ukáže úvodní výběr obce. Stav (obec, stav dat, vstupy, pohled) je v části URL za #.
function Root(props: { sp: SpolecnaData; index: IndexObci }) {
  const prvni = useMemo(() => ctiZUrl(), []);
  const platny = (k: string | null) => (k && props.index.some((o) => o[0] === k) ? k : null);
  const [kod, setKod] = useState<string | null>(platny(prvni.kod));
  const [stav, setStav] = useState<{ obec: ObecData; zmeny: Partial<Vstupy>; pohled: Pohled; stavDat: string | null } | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [verze, setVerze] = useState(0);
  const [zmeny, setZmeny] = useState<{ zmeny: Partial<Vstupy>; pohled: Pohled; stavDat: string | null }>({ zmeny: prvni.zmeny, pohled: prvni.pohled, stavDat: prvni.stav });

  useEffect(() => {
    if (!kod) { setStav(null); return; }
    let zruseno = false;
    setChyba(null);
    fetch(`./data/obce/${kod}.json`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<ObecData>; })
      .then((obec) => { if (!zruseno) setStav({ obec, ...zmeny }); })
      .catch((e) => !zruseno && setChyba((e as Error).message));
    return () => { zruseno = true; };
  }, [kod]);

  // Ruční změna obce v adrese (zpět / vpřed v prohlížeči).
  useEffect(() => {
    const h = () => {
      const u = ctiZUrl();
      const k = platny(u.kod);
      if (k !== kod) { setZmeny({ zmeny: u.zmeny, pohled: u.pohled, stavDat: u.stav }); setKod(k); }
      // Téže obce, ale jiná adresa, než jakou web naposledy zapsal (ruční úprava k= nebo v=): načíst znovu.
      else if (stav && location.hash !== posledniHash) { setStav({ ...stav, zmeny: u.zmeny, pohled: u.pohled, stavDat: u.stav }); setVerze((x) => x + 1); }
    };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, [kod, stav]);

  const zmenitObec = (k: string) => {
    // Vstupy patří k obci – u jiné obce se začíná od výchozích hodnot.
    setZmeny({ zmeny: {}, pohled: stav?.pohled ?? 'prehled', stavDat: null });
    history.pushState(null, '', `#obec=${k}`);
    setKod(k);
  };

  if (!kod) return <Uvod index={props.index} onVyber={zmenitObec} />;
  if (chyba) return <p style="padding:16px">Data obce se nepodařilo načíst: {chyba}</p>;
  if (!stav || stav.obec.kod !== kod) return <p style="padding:16px">Načítám data obce…</p>;
  return (
    <Pojistka key={`${kod}|${verze}`} fallback={(chyba) => (
      <>
        <Uvod index={props.index} onVyber={zmenitObec} />
        <p class="uvod small" role="alert">Výhled pro obec {stav.obec.nazev} se nepodařilo spočítat ({chyba}). Zvolte jinou obec.</p>
      </>
    )}>
      <App sp={props.sp} obec={stav.obec} zmeny={stav.zmeny} pohled={stav.pohled} stav={stav.stavDat} index={props.index} zmenitObec={zmenitObec} />
    </Pojistka>
  );
}

/** Chyba výpočtu u jedné obce nesmí nechat prázdnou stránku – ukáže se výběr obce se zprávou. */
class Pojistka extends Component<{ fallback: (chyba: string) => ComponentChildren; children: ComponentChildren }, { chyba: string | null }> {
  state = { chyba: null as string | null };
  componentDidCatch(e: unknown) {
    this.setState({ chyba: e instanceof Error ? e.message : String(e) });
  }
  render() {
    return this.state.chyba ? this.props.fallback(this.state.chyba) : this.props.children;
  }
}

function Uvod(props: { index: IndexObci; onVyber: (kod: string) => void }) {
  return (
    <>
      <header class="top"><span class="brand">Kalkulačka RUD</span></header>
      <main class="uvod">
        <label for="uvod-obec" class="uvod-popis">Obec</label>
        <HledaniObce id="uvod-obec" index={props.index} onVyber={props.onVyber} autoFocus />
        <p class="small muted">Výhled rozpočtu obce: sdílené daně podle zákona č. 243/2000 Sb. a predikce MF, daň z nemovitých věcí, výdaje a financování podle Monitoru státní pokladny. {props.index.length.toLocaleString('cs-CZ')} obcí.</p>
      </main>
    </>
  );
}

async function start() {
  const el = document.getElementById('app')!;
  try {
    const [sp, index] = await Promise.all([
      fetch('./data/spolecna.json').then((r) => r.json() as Promise<SpolecnaData>),
      fetch('./data/obce.json').then((r) => r.json() as Promise<IndexObci>),
    ]);
    el.textContent = '';
    render(<Root sp={sp} index={index} />, el);
  } catch (e) {
    el.innerHTML = `<p style="padding:16px">Data se nepodařilo načíst: ${(e as Error).message}</p>`;
  }
}
start();
