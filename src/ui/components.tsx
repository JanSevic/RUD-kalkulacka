import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Zdroj } from '../core/types';
import { datum, kc, num, parseCz } from './format';

/** Pole, které vyplňuje obec (rámeček). Česky: mezery, desetinná čárka. Prázdné = null. */
export function NumIn(props: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  label: string;
  placeholder?: string;
  decimals?: number;
  zmeneno?: boolean;
  id?: string;
  class?: string;
}) {
  const fmt = (v: number | null | undefined) => (v == null ? '' : props.decimals != null ? num(v, props.decimals) : kc(v));
  const [text, setText] = useState(fmt(props.value));
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setText(fmt(props.value));
  }, [props.value, focus]);
  return (
    <input
      id={props.id}
      class={`in n ${props.zmeneno ? 'zmeneno' : ''} ${props.class ?? ''}`}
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

export function Pole(props: { label: string; id: string; children: ComponentChildren }) {
  return (
    <div class="pole">
      <label for={props.id}>{props.label}</label>
      {props.children}
    </div>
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

export function Krokovac(props: { value: number; onChange: (v: number) => void; label: string; id?: string }) {
  return (
    <div class="krokovac">
      <button type="button" aria-label={`Ubrat – ${props.label}`} onClick={() => props.onChange(Math.max(0, props.value - 1))}>−</button>
      <NumIn id={props.id} value={props.value} label={props.label} onChange={(v) => props.onChange(v ?? 0)} />
      <button type="button" aria-label={`Přidat – ${props.label}`} onClick={() => props.onChange(props.value + 1)}>+</button>
    </div>
  );
}

export function Zdroje(props: { zdroje: (Zdroj | undefined)[] }) {
  return (
    <span>
      {props.zdroje.filter(Boolean).map((z, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          {z!.url ? <a href={z!.url} target="_blank" rel="noopener">{z!.nazev}</a> : z!.nazev}
          {z!.datum && ` (${datum(z!.datum)})`}
        </span>
      ))}
    </span>
  );
}

/** true na úzkém displeji (mobil) – výkaz pak ukazuje jeden rok. */
export function useUzky(px = 720) {
  const q = typeof window !== 'undefined' ? window.matchMedia(`(max-width: ${px}px)`) : null;
  const [uzky, setUzky] = useState(q?.matches ?? false);
  useEffect(() => {
    if (!q) return;
    const h = () => setUzky(q.matches);
    q.addEventListener('change', h);
    return () => q.removeEventListener('change', h);
  }, []);
  return uzky;
}
