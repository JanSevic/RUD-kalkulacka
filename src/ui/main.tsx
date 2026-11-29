import { render } from 'preact';
import type { ObecData, SpolecnaData } from '../core/types';
import { App } from './App';
import { ctiZUrl } from './stav';
import './styles.css';

const DEFAULT_OBEC = '534773'; // Dřínov – etapa 1

async function start() {
  const el = document.getElementById('app')!;
  try {
    const [sp, index] = await Promise.all([
      fetch('./data/spolecna.json').then((r) => r.json() as Promise<SpolecnaData>),
      fetch('./data/obce.json').then((r) => r.json() as Promise<{ kod: string }[]>),
    ]);
    const { kod, zmeny, pohled } = ctiZUrl();
    const k = kod && index.some((o) => o.kod === kod) ? kod : DEFAULT_OBEC;
    const obec = (await fetch(`./data/obce/${k}.json`).then((r) => r.json())) as ObecData;
    el.textContent = '';
    render(<App sp={sp} obec={obec} zmeny={zmeny} pohled={pohled} />, el);
  } catch (e) {
    el.innerHTML = `<p style="padding:16px">Data se nepodařilo načíst: ${(e as Error).message}</p>`;
  }
}
start();
