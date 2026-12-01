// Sdílení výpočtu odkazem: kód obce a změny vstupů proti výchozím hodnotám v části URL za #.
import type { RucniRozpocet } from '../core/mc';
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

/** Starší odkazy měly u akce výdaj i dotaci v jednom řádku – rozdělí se na akci a dotaci. */
function migruj(z: Partial<Vstupy>): Partial<Vstupy> {
  const stare = z.akce as unknown as { nazev: string; rok: number; vydaj?: number; dotace?: number; castka?: number }[] | undefined;
  if (!Array.isArray(stare) || !stare.some((a) => 'vydaj' in a || 'dotace' in a)) return z;
  return {
    ...z,
    akce: stare.map((a) => ({ nazev: a.nazev, rok: a.rok, castka: a.castka ?? a.vydaj ?? 0 })),
    dotace: [...(z.dotace ?? []), ...stare.filter((a) => a.dotace).map((a) => ({ nazev: a.nazev, rok: a.rok, castka: a.dotace! }))],
  };
}

export type Pohled = 'prehled' | 'zprava';

/** Adresa, kterou naposledy zapsal web (jiná při hashchange = ruční úprava nebo zpět/vpřed). */
export let posledniHash = '';

export function zapisDoUrl(kod: string, v: Vstupy, base: Vstupy, pohled: Pohled = 'prehled', stav: string | null = null, rucni?: RucniRozpocet | null) {
  const d = diff(v, base);
  const hash = `#obec=${kod}` + (stav ? `&k=${stav}` : '') + (pohled !== 'prehled' ? `&p=${pohled}` : '') + (rucni ? `&r=${b64urlEncode(JSON.stringify(rucni))}` : '') + (Object.keys(d).length ? `&v=${b64urlEncode(JSON.stringify(d))}` : '');
  posledniHash = hash;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

export function ctiZUrl(): { kod: string | null; zmeny: Partial<Vstupy>; pohled: Pohled; stav: string | null; rucni: RucniRozpocet | null } {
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
  return { kod: p.get('obec'), zmeny: migruj(zmeny), pohled: p.get('p') === 'zprava' ? 'zprava' : 'prehled', stav: p.get('k'), rucni: ctiRucni(p.get('r')) };
}

/** Ručně zadaný rozpočet městské části z odkazu (neplatný = žádný). */
function ctiRucni(r: string | null): RucniRozpocet | null {
  if (!r) return null;
  try {
    const x = JSON.parse(b64urlDecode(r));
    if (!Number.isInteger(x?.rok) || typeof x.hodnoty !== 'object' || !x.hodnoty) return null;
    const hodnoty = Object.fromEntries(Object.entries(x.hodnoty).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number>;
    const z = x.zdroj;
    const zdroj = z && typeof z.nazev === 'string' && typeof z.url === 'string' && /^https:\/\//.test(z.url) ? { nazev: z.nazev, url: z.url, ...(z.upraveno ? { upraveno: true } : {}) } : undefined;
    return { rok: x.rok, hodnoty, ...(zdroj ? { zdroj } : {}) };
  } catch {
    return null;
  }
}
