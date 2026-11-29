// e-Sbírka (JSON API): fragmenty právního předpisu a čtení tabulek v XHTML.
import { fetchJson, stripTags } from './http.ts';

const API = 'https://e-sbirka.gov.cz/sbr-cache/dokumenty-sbirky/';

export interface Fragment { eli: string; xhtml?: string; kodTypuFragmentu: string }

/** Všechny fragmenty předpisu (ELI cesta, např. /sb/2014/298/2026-01-01). */
export async function fragments(eli: string): Promise<{ meta: any; frags: Fragment[] }> {
  const path = encodeURIComponent(eli);
  const meta = await fetchJson(API + path, { cacheHours: 24 * 7 });
  const frags: Fragment[] = [];
  for (let page = 0; ; page++) {
    const j = await fetchJson(`${API}${path}/fragmenty?cisloStranky=${page}`, { cacheHours: 24 * 7 });
    frags.push(...j.seznam);
    if (page + 1 >= (j.pocetStranek ?? 1)) break;
  }
  return { meta, frags };
}

/** Řádky tabulky XHTML jako pole textů buněk. */
export function rows(table: string): string[][] {
  return [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) =>
    [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => stripTags(c[1])),
  );
}
