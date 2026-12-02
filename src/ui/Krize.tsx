// Krizový test po letech (Přehled i Zpráva): pro každou krizi výpadek příjmů, saldo a prostředky na účtech.
import { Fragment } from 'preact';
import { useMemo } from 'preact/hooks';
import { KRIZE, krizovyTest, popisPrubehu, type VysledekKrize } from '../core/krize';
import type { ObecData, SpolecnaData, Vstupy } from '../core/types';
import type { Vysledek } from '../core/vyhled';
import { kc } from './format';

export function useKrize(sp: SpolecnaData, obec: ObecData, v: Vstupy, r: Vysledek): VysledekKrize[] {
  return useMemo(() => KRIZE.map((k) => krizovyTest(sp, obec, v, r, k)).filter((x): x is VysledekKrize => !!x), [sp, obec, v, r]);
}

export function KrizeTabulka(props: { vys: VysledekKrize[]; trida?: string }) {
  const roky = props.vys[0].roky.map((x) => x.rok);
  const neg = (x: number | null) => (x != null && x < -0.5 ? 'neg' : '');
  return (
    <div class="scroll">
      <table class={props.trida ?? 'mini krize-tab'}>
        <thead><tr><th>Kč</th>{roky.map((y) => <th key={y}>{y}</th>)}</tr></thead>
        <tbody>
          {props.vys.map((x) => (
            <Fragment key={x.krize.id}>
              <tr class="krize-nadpis"><th colSpan={roky.length + 1} title={x.krize.zdroj}>Krize jako v roce {x.krize.id}</th></tr>
              <tr><td>Příjmy nižší o</td>{x.roky.map((q) => <td key={q.rok} class="n">{kc(q.pokles)}</td>)}</tr>
              <tr><td>Saldo</td>{x.roky.map((q) => <td key={q.rok} class={`n ${neg(q.saldo)}`}>{kc(q.saldo)}</td>)}</tr>
              <tr><td>Na účtech k 31. 12.</td>{x.roky.map((q) => <td key={q.rok} class={`n ${neg(q.stav)}`}>{q.stav == null ? '–' : kc(q.stav)}</td>)}</tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Jedna věta: jak se v krizích vyvíjejí sdílené daně a co znamená záporný stav. */
export function popisKrizi(vys: VysledekKrize[], mesto: boolean): string {
  return `Sdílené daně${mesto ? ' města' : ''} od roku ${vys[0].rok}: ${vys.map((x) => `${x.krize.id} ${popisPrubehu(x.krize)}`).join('; ')}. Výdaje beze změny; záporný stav účtů = kolik by chybělo.`;
}
