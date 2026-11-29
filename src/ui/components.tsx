import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { RokMapa, Zdroj } from '../core/types';
import { datum, kc, num, parseCz } from './format';

/** Žluté pole – číslo zadávané obcí (česky: mezery, desetinná čárka). Prázdné = null. */
export function NumIn(props: { value: number | null | undefined; onChange: (v: number | null) => void; placeholder?: string; decimals?: number; label?: string }) {
  const fmt = (v: number | null | undefined) => (v == null ? '' : props.decimals != null ? num(v, props.decimals) : kc(v));
  const [text, setText] = useState(fmt(props.value));
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setText(fmt(props.value));
  }, [props.value, focus]);
  return (
    <input
      class="in num"
      inputMode="decimal"
      aria-label={props.label}
      value={text}
      placeholder={props.placeholder}
      onFocus={() => setFocus(true)}
      onBlur={() => {
        setFocus(false);
        setText(fmt(props.value));
      }}
      onInput={(e) => {
        const t = (e.target as HTMLInputElement).value;
        setText(t);
        const n = parseCz(t);
        if (n != null || t.trim() === '') props.onChange(n);
      }}
    />
  );
}

export function Field(props: { label: string; hint?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="field">
      <label>{props.label}</label>
      {props.children}
      {props.hint && <span class="hint">{props.hint}</span>}
    </div>
  );
}

export function Nacteno(props: { children: ComponentChildren }) {
  return <div class="val-nacteno">{props.children}</div>;
}

export function ZdrojInfo(props: { zdroje: (Zdroj | undefined)[] }) {
  return (
    <div class="zdroj">
      Zdroj:{' '}
      {props.zdroje.filter(Boolean).map((z, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          {z!.url ? (
            <a href={z!.url} target="_blank" rel="noopener">
              {z!.nazev}
            </a>
          ) : (
            z!.nazev
          )}
          {z!.datum && ` (${datum(z!.datum)})`}
        </span>
      ))}
    </div>
  );
}

export function Sekce(props: { title: string; right?: ComponentChildren; open?: boolean; id?: string; children: ComponentChildren }) {
  return (
    <details class="card" open={props.open ?? true} id={props.id}>
      <summary>
        <h2>{props.title}</h2>
        {props.right && <span class="muted small">{props.right}</span>}
      </summary>
      {props.children}
    </details>
  );
}

export function Check(props: { checked: boolean; onChange: (v: boolean) => void; children: ComponentChildren }) {
  return (
    <label class="check">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange((e.target as HTMLInputElement).checked)} />
      <span>{props.children}</span>
    </label>
  );
}

/** Řádek tabulky se žlutými vstupy po letech. */
export function RowInputs(props: { label: ComponentChildren; roky: number[]; map: RokMapa; onChange: (m: RokMapa) => void; placeholder?: (y: number) => string; pre?: number }) {
  return (
    <tr>
      <td>{props.label}</td>
      {Array.from({ length: props.pre ?? 0 }, (_, i) => <td key={'p' + i} />)}
      {props.roky.map((y) => (
        <td key={y} class="vstup">
          <NumIn
            label={`${typeof props.label === 'string' ? props.label : ''} ${y}`}
            value={props.map[String(y)] ?? null}
            placeholder={props.placeholder?.(y)}
            onChange={(v) => props.onChange({ ...props.map, [String(y)]: v })}
          />
        </td>
      ))}
    </tr>
  );
}

export function Row(props: { label: ComponentChildren; values: (number | null | undefined)[]; cls?: string; fmt?: (x: number | null | undefined) => string; cellCls?: (i: number) => string | undefined }) {
  const f = props.fmt ?? kc;
  return (
    <tr class={props.cls}>
      <td>{props.label}</td>
      {props.values.map((x, i) => (
        <td key={i} class={props.cellCls?.(i)}>
          {f(x)}
        </td>
      ))}
    </tr>
  );
}

/** Jednoduchý sloupcový graf: skutečnost vs model po letech (SVG, bez knihovny). */
export function GrafSrovnani(props: { roky: number[]; a: (number | null)[]; b: (number | null)[]; la: string; lb: string }) {
  const W = 640;
  const Hh = 220;
  const pad = { l: 56, r: 10, t: 24, b: 28 };
  const max = Math.max(1, ...props.a.map((x) => x ?? 0), ...props.b.map((x) => x ?? 0)) * 1.08;
  const n = props.roky.length;
  const gw = (W - pad.l - pad.r) / n;
  const bw = Math.min(28, gw / 3);
  const y = (v: number) => pad.t + (Hh - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  return (
    <svg class="chart" viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label={`${props.la} a ${props.lb} po letech`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#dde2e8" />
          <text x={pad.l - 6} y={y(t) + 4} text-anchor="end">
            {num(t / 1e6, 1)}
          </text>
        </g>
      ))}
      <text x={pad.l - 6} y={12} text-anchor="end">mil. Kč</text>
      {props.roky.map((r, i) => {
        const cx = pad.l + gw * i + gw / 2;
        const a = props.a[i];
        const b = props.b[i];
        return (
          <g key={r}>
            {a != null && <rect x={cx - bw - 1} y={y(a)} width={bw} height={y(0) - y(a)} fill="var(--s1)" rx="2"><title>{`${props.la} ${r}: ${kc(a)} Kč`}</title></rect>}
            {b != null && <rect x={cx + 1} y={y(b)} width={bw} height={y(0) - y(b)} fill="var(--s2)" rx="2"><title>{`${props.lb} ${r}: ${kc(b)} Kč`}</title></rect>}
            <text x={cx} y={Hh - 8} text-anchor="middle">{r}</text>
          </g>
        );
      })}
      <g transform={`translate(${pad.l + 8}, 6)`}>
        <rect width="10" height="10" fill="var(--s1)" rx="2" />
        <text x="14" y="9">{props.la}</text>
        <rect x="150" width="10" height="10" fill="var(--s2)" rx="2" />
        <text x="164" y="9">{props.lb}</text>
      </g>
    </svg>
  );
}
