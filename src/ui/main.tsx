import { Component, render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import { App } from './App';
import { HledaniObce, type IndexObci } from './HledaniObce';
import { obecSRucnimRozpoctem, overenyZdroj, predvyplneniCasti, rokRucnihoZadani, type RucniRozpocet } from '../core/mc';
import { RucniRozpocetForm, ulozenyRucni } from './RucniRozpocet';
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

/** Výchozí rozpočet části: z odkazu, z tohoto prohlížeče, jinak z veřejného zdroje (Cityvizor, rozpočet Plzně). */
function vychoziRucni(obec: ObecData, zOdkazu: RucniRozpocet | null): RucniRozpocet | null {
  const rok = rokRucnihoZadani(obec);
  const ulozeny = ulozenyRucni(obec.kod);
  const rr = [zOdkazu, ulozeny].find((x) => x?.rok === rok) ?? predvyplneniCasti(obec) ?? zOdkazu ?? ulozeny;
  return rr && overenyZdroj(obec, rr);
}

// Bez obce v odkazu se ukáže úvodní výběr obce. Stav (obec, stav dat, vstupy, pohled) je v části URL za #.
function Root(props: { sp: SpolecnaData; index: IndexObci }) {
  const prvni = useMemo(() => ctiZUrl(), []);
  const platny = (k: string | null) => (k && props.index.some((o) => o[0] === k) ? k : null);
  const [kod, setKod] = useState<string | null>(platny(prvni.kod));
  const [stav, setStav] = useState<{ obec: ObecData; zmeny: Partial<Vstupy>; pohled: Pohled; stavDat: string | null; rucni: RucniRozpocet | null } | null>(null);
  const [upravaRucni, setUpravaRucni] = useState(false);
  // Část s ručním zadáním počítá s jednoročním „Monitorem“ ze zadaných částek (zadání k jinému roku = znovu zadat).
  const rucniPlatny = !!stav?.rucni && stav.obec.mc?.data === 'rucne' && stav.rucni.rok === rokRucnihoZadani(stav.obec);
  const obecVypoctu = useMemo(() => (stav && rucniPlatny ? obecSRucnimRozpoctem(stav.obec, stav.rucni!) : stav?.obec ?? null), [stav, rucniPlatny]);
  const [chyba, setChyba] = useState<string | null>(null);
  const [verze, setVerze] = useState(0);
  const [zmeny, setZmeny] = useState<{ zmeny: Partial<Vstupy>; pohled: Pohled; stavDat: string | null; rucni: RucniRozpocet | null }>({ zmeny: prvni.zmeny, pohled: prvni.pohled, stavDat: prvni.stav, rucni: prvni.rucni });

  useEffect(() => {
    if (!kod) { setStav(null); return; }
    let zruseno = false;
    setChyba(null);
    fetch(`./data/obce/${kod}.json`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<ObecData>; })
      // Městská část s ručním zadáním: rozpočet z odkazu, jinak naposledy zadaný v tomto prohlížeči.
      .then((obec) => { if (!zruseno) { setUpravaRucni(false); setStav({ obec, ...zmeny, rucni: obec.mc?.data === 'rucne' ? vychoziRucni(obec, zmeny.rucni) : null }); } })
      .catch((e) => !zruseno && setChyba((e as Error).message));
    return () => { zruseno = true; };
  }, [kod]);

  // Ruční změna obce v adrese (zpět / vpřed v prohlížeči).
  useEffect(() => {
    const h = () => {
      const u = ctiZUrl();
      const k = platny(u.kod);
      if (k !== kod) { setZmeny({ zmeny: u.zmeny, pohled: u.pohled, stavDat: u.stav, rucni: u.rucni }); setKod(k); }
      // Téže obce, ale jiná adresa, než jakou web naposledy zapsal (ruční úprava k= nebo v=): načíst znovu.
      else if (stav && location.hash !== posledniHash) { setStav({ ...stav, zmeny: u.zmeny, pohled: u.pohled, stavDat: u.stav, rucni: u.rucni ? overenyZdroj(stav.obec, u.rucni) : stav.rucni }); setVerze((x) => x + 1); }
    };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, [kod, stav]);

  const zmenitObec = (k: string) => {
    // Vstupy patří k obci – u jiné obce se začíná od výchozích hodnot.
    setZmeny({ zmeny: {}, pohled: stav?.pohled ?? 'prehled', stavDat: null, rucni: null });
    history.pushState(null, '', `#obec=${k}`);
    setKod(k);
  };

  if (!kod) return <Uvod index={props.index} onVyber={zmenitObec} />;
  if (chyba) return <p style="padding:16px">Data obce se nepodařilo načíst: {chyba}</p>;
  if (!stav || stav.obec.kod !== kod) return <p style="padding:16px">Načítám data obce…</p>;
  // Městská část mimo Prahu: nejdřív zadání výchozího rozpočtu (Monitor ji vykazuje s městem).
  if (stav.obec.mc?.data === 'rucne' && (!rucniPlatny || upravaRucni)) {
    return (
      <RucniRozpocetForm
        key={kod}
        obec={stav.obec}
        puvodni={stav.rucni}
        lzeZpet={rucniPlatny && upravaRucni}
        onUlozit={(rr) => {
          // Změny vstupů provedené mezitím ve výhledu jsou v adrese.
          const u = ctiZUrl();
          setStav({ ...stav, zmeny: u.kod === kod ? u.zmeny : stav.zmeny, rucni: overenyZdroj(stav.obec, rr) });
          setUpravaRucni(false);
          setVerze((x) => x + 1);
        }}
        onZpet={() => {
          if (rucniPlatny && upravaRucni) setUpravaRucni(false);
          else { history.pushState(null, '', '#'); setKod(null); }
        }}
      />
    );
  }
  const obec = obecVypoctu!;
  return (
    <Pojistka key={`${kod}|${verze}`} fallback={(chyba) => (
      <>
        <Uvod index={props.index} onVyber={zmenitObec} />
        <p class="uvod small" role="alert">Výhled pro obec {stav.obec.nazev} se nepodařilo spočítat ({chyba}). Zvolte jinou obec.</p>
      </>
    )}>
      <App sp={props.sp} obec={obec} zmeny={stav.zmeny} pohled={stav.pohled} stav={stav.stavDat} index={props.index} zmenitObec={zmenitObec} upravitRucni={obec.mc?.rucni ? () => setUpravaRucni(true) : undefined} />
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
      <header class="top"><span class="brand">Střednědobý výhled obce</span></header>
      <main class="uvod">
        <label for="uvod-obec" class="uvod-popis">Obec</label>
        <HledaniObce id="uvod-obec" index={props.index} onVyber={props.onVyber} autoFocus />
        <p class="small muted">Výhled rozpočtu obce: sdílené daně podle zákona č. 243/2000 Sb. a predikce MF, daň z nemovitých věcí, výdaje a financování podle Monitoru státní pokladny. {props.index.length.toLocaleString('cs-CZ')} obcí a městských částí.</p>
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
