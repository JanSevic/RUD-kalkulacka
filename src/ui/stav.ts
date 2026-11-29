// Sdílení výpočtu odkazem: kód obce a změny vstupů proti výchozím hodnotám v části URL za #.
import type { Vstupy } from '../core/types';

function b64urlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function diff(v: Vstupy, base: Vstupy): Partial<Vstupy> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v) as (keyof Vstupy)[]) {
    if (JSON.stringify(v[k]) !== JSON.stringify(base[k])) out[k] = v[k];
  }
  return out as Partial<Vstupy>;
}

export type Pohled = 'prehled' | 'zprava';

export function zapisDoUrl(kod: string, v: Vstupy, base: Vstupy, pohled: Pohled = 'prehled') {
  const d = diff(v, base);
  const hash = `#obec=${kod}` + (pohled !== 'prehled' ? `&p=${pohled}` : '') + (Object.keys(d).length ? `&v=${b64urlEncode(JSON.stringify(d))}` : '');
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

export function ctiZUrl(): { kod: string | null; zmeny: Partial<Vstupy>; pohled: Pohled } {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  let zmeny: Partial<Vstupy> = {};
  const v = p.get('v');
  if (v) {
    try {
      zmeny = JSON.parse(b64urlDecode(v));
    } catch {
      zmeny = {};
    }
  }
  return { kod: p.get('obec'), zmeny, pohled: p.get('p') === 'zprava' ? 'zprava' : 'prehled' };
}
