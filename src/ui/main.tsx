import { render } from 'preact';
import type { ObecData, SpolecnaData } from '../core/types';
import { App } from './App';
import { ctiZUrl } from './stav';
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

const DEFAULT_OBEC = '534773'; // Dřínov – etapa 1

async function start() {
  const el = document.getElementById('app')!;
  try {
    const [sp, index] = await Promise.all([
      fetch('./data/spolecna.json').then((r) => r.json() as Promise<SpolecnaData>),
      fetch('./data/obce.json').then((r) => r.json() as Promise<{ kod: string }[]>),
    ]);
    const { kod, zmeny, pohled, stav } = ctiZUrl();
    const k = kod && index.some((o) => o.kod === kod) ? kod : DEFAULT_OBEC;
    const obec = (await fetch(`./data/obce/${k}.json`).then((r) => r.json())) as ObecData;
    el.textContent = '';
    render(<App sp={sp} obec={obec} zmeny={zmeny} pohled={pohled} stav={stav} />, el);
  } catch (e) {
    el.innerHTML = `<p style="padding:16px">Data se nepodařilo načíst: ${(e as Error).message}</p>`;
  }
}
start();
