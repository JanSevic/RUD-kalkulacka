// Výchozí rozpočet městské části / obvodu mimo Prahu: Monitor je vykazuje společně s městem, část proto
// zadá skutečnost posledního roku ze svého výkazu FIN 2-12 M za prosinec (nebo závěrečného účtu).
import { useState } from 'preact/hooks';
import { predvyplneniCasti, pravidloMesta, rokRucnihoZadani, rucniRadky, type RucniRozpocet } from '../core/mc';
import type { ObecData } from '../core/types';
import { NumIn } from './components';

const KLIC = (kod: string) => `rud-rucni-${kod}`;

/** Naposledy zadaný rozpočet části v tomto prohlížeči (jen pohodlí – odkaz ho nese také). */
export function ulozenyRucni(kod: string): RucniRozpocet | null {
  try {
    const s = localStorage.getItem(KLIC(kod));
    return s ? (JSON.parse(s) as RucniRozpocet) : null;
  } catch {
    return null;
  }
}
function ulozRucni(kod: string, rr: RucniRozpocet) {
  try {
    localStorage.setItem(KLIC(kod), JSON.stringify(rr));
  } catch {
    /* bez úložiště jen odkaz */
  }
}

export function RucniRozpocetForm(props: { obec: ObecData; puvodni: RucniRozpocet | null; lzeZpet?: boolean; onUlozit: (rr: RucniRozpocet) => void; onZpet: () => void }) {
  const { obec } = props;
  const mc = obec.mc!;
  const rok = rokRucnihoZadani(obec);
  const radky = rucniRadky(mc.mesto);
  const pravidlo = pravidloMesta(mc.mesto);
  // Zadání k jinému roku (starší odkaz) se nabídne k úpravě, ale rok se posune na aktuální.
  const predv = predvyplneniCasti(obec);
  const chybi = predv ? obec.mc!.predvyplneni!.roky[rok].chybi : [];
  const [h, setH] = useState<Record<string, number>>(() => ({ ...(props.puvodni?.hodnoty ?? predv?.hodnoty ?? {}) }));
  const [h0] = useState(h); // hodnoty při otevření formuláře
  // Zdroj se uvede, jen když zadání vychází z převzatých dat (ne u vlastního zadání části).
  const zeZdroje = !!predv && (!props.puvodni || !!props.puvodni.zdroj);
  const stary = props.puvodni && props.puvodni.rok !== rok;
  const ok = (h['4137'] ?? 0) > 0 && radky.filter((r) => r.cast === 'v').some((r) => (h[r.id] ?? 0) > 0);
  const ulozit = (e: Event) => {
    e.preventDefault();
    if (!ok) return;
    const hodnoty: Record<string, number> = Object.fromEntries(Object.entries(h).filter(([, x]) => x != null && Number.isFinite(x)));
    // Zdroj má platy v ostatních běžných výdajích (Plzeň): zadané platy se od nich odečtou. Platí, dokud
    // uživatel ostatní běžné výdaje sám nezměnil (při otevření = zdroj − dříve zadané platy); vymazané
    // platy vrátí ostatní běžné výdaje na hodnotu zdroje.
    if (zeZdroje && chybi.includes('50')) {
      const zdroj5o = predv!.hodnoty['5o'] ?? 0;
      // Ostatní běžné výdaje rovné hodnotě zdroje obsahují platy vždy (zdroj je zvlášť neuvádí).
      const nedotceno =
        Math.abs((hodnoty['5o'] ?? 0) - zdroj5o) <= 0.5 ||
        (Math.abs((hodnoty['5o'] ?? 0) - (h0['5o'] ?? 0)) <= 0.5 && Math.abs((h0['5o'] ?? 0) - Math.max(0, zdroj5o - (h0['50'] ?? 0))) <= 0.5);
      if (nedotceno) hodnoty['5o'] = Math.max(0, zdroj5o - (hodnoty['50'] ?? 0));
    }
    const rr: RucniRozpocet = {
      rok,
      hodnoty,
      // Příznaky upraveno / doplněno doplní overenyZdroj porovnáním s převzatými částkami.
      ...(zeZdroje && predv!.zdroj ? { zdroj: { ...predv!.zdroj } } : {}),
    };
    ulozRucni(obec.kod, rr);
    props.onUlozit(rr);
  };
  return (
    <>
      <header class="top"><span class="brand">Kalkulačka RUD</span></header>
      <main class="uvod rucni">
        <h1 class="uvod-popis">{obec.nazev}</h1>
        <p class="small">
          Městská část / obvod statutárního města {mc.mestoNazev}. Monitor státní pokladny vykazuje části společně s městem, proto zadejte
          skutečnost roku <b>{rok}</b> ze svého výkazu FIN 2-12 M za prosinec nebo ze závěrečného účtu (v Kč, bez konsolidace s městem).
        </p>
        {zeZdroje && predv?.zdroj && (
          <p class="small">
            Předvyplněno: <a href={predv.zdroj.url} target="_blank" rel="noopener">{predv.zdroj.nazev}</a>. Zkontrolujte a doplňte prázdné řádky.
          </p>
        )}
        {pravidlo && <p class="small muted">{pravidlo.prevody.popis} {pravidlo.dnv.popis}</p>}
        {stary && <p class="small" role="status">Odkaz obsahuje rozpočet za rok {props.puvodni!.rok}; zkontrolujte částky a doplňte skutečnost {rok}.</p>}
        <form onSubmit={ulozit}>
          <table class="rucni-tab">
            <tbody>
              {(['p', 'v', 'f', 'u'] as const).map((cast) => (
                <>
                  <tr><th colSpan={2} class="text">{{ p: 'Příjmy', v: 'Výdaje', f: 'Financování', u: 'Stav k 31. 12.' }[cast]}</th></tr>
                  {radky.filter((r) => r.cast === cast).map((r) => (
                    <tr key={r.id}>
                      <td>
                        <label for={`rr-${r.id}`}>{r.nazev}</label>
                        <div class="pozn">{r.napoveda}</div>
                        {zeZdroje && r.id === '50' && chybi.includes('50') && <div class="pozn">Zdroj má platy v ostatních běžných výdajích – zadané platy se od nich odečtou (pokud je neměníte ručně).</div>}
                      </td>
                      <td><NumIn id={`rr-${r.id}`} label={r.nazev} value={h[r.id]} placeholder={chybi.includes(r.id) ? 'zdroj neuvádí' : undefined} onChange={(x) => setH((s) => ({ ...s, [r.id]: x ?? (undefined as unknown as number) }))} /></td>
                    </tr>
                  ))}
                </>
              ))}
            </tbody>
          </table>
          {!ok && <p class="pozn">Vyplňte aspoň převody od města a běžné výdaje.</p>}
          <div style="display:flex;gap:8px;margin-top:12px">
            <button type="submit" class="btn primary" disabled={!ok}>Spočítat výhled</button>
            <button type="button" class="btn" onClick={props.onZpet}>{props.puvodni && !stary && props.lzeZpet ? 'Zpět bez změny' : 'Vybrat jinou obec'}</button>
          </div>
        </form>
        <p class="pozn">Zadané částky zůstávají jen v odkazu na tuto stránku a v tomto prohlížeči; nikam se neodesílají.</p>
      </main>
    </>
  );
}
