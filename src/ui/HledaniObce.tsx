import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

/** Index obcí: [kód, název, okres]. */
export type IndexObci = [string, string, string][];

// Spojovník = mezera („brno stred“ najde Brno-Střed).
const bezDiakritiky = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s*-\s*/g, ' ');

/**
 * Hledání obce podle názvu (bez ohledu na diakritiku). Stejně pojmenované obce rozliší okres
 * (např. Dřínov je v okresech Kladno, Mělník a Kroměříž). Ovládání šipkami, Enter, Esc.
 */
export function HledaniObce(props: { index: IndexObci; onVyber: (kod: string) => void; autoFocus?: boolean; onZavrit?: () => void; id?: string }) {
  const [q, setQ] = useState('');
  const [aktivni, setAktivni] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (props.autoFocus) ref.current?.focus(); }, []);
  const norm = useMemo(() => props.index.map((o) => bezDiakritiky(o[1])), [props.index]);
  const dvojice = useMemo(() => dvojniky(props.index), [props.index]);
  const vysledky = useMemo(() => {
    const t = bezDiakritiky(q.trim());
    if (!t) return [];
    const zacina: number[] = [];
    const obsahuje: number[] = [];
    norm.forEach((n, i) => {
      if (n.startsWith(t)) zacina.push(i);
      else if (n.includes(t)) obsahuje.push(i);
    });
    return [...zacina, ...obsahuje].slice(0, 30).map((i) => props.index[i]);
  }, [q, norm]);
  const id = props.id ?? 'hledani-obce';
  const vyber = (kod: string) => { setQ(''); props.onVyber(kod); };
  return (
    <div class="hledani">
      <input
        ref={ref}
        id={id}
        class="in"
        type="search"
        role="combobox"
        list={undefined}
        aria-expanded={vysledky.length > 0}
        aria-controls={`${id}-seznam`}
        aria-activedescendant={vysledky.length ? `${id}-${aktivni}` : undefined}
        aria-label="Hledat obec"
        placeholder="Název obce…"
        autocomplete="off"
        value={q}
        onInput={(e) => { setQ((e.target as HTMLInputElement).value); setAktivni(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAktivni((a) => Math.min(a + 1, vysledky.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAktivni((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && vysledky[aktivni]) { e.preventDefault(); vyber(vysledky[aktivni][0]); }
          else if (e.key === 'Escape') { setQ(''); props.onZavrit?.(); }
        }}
      />
      {vysledky.length > 0 && (
        <ul class="hledani-seznam" id={`${id}-seznam`} role="listbox" aria-label="Nalezené obce">
          {vysledky.map((o, i) => (
            <li
              key={o[0]}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === aktivni}
              onMouseDown={(e) => { e.preventDefault(); vyber(o[0]); }}
              onMouseEnter={() => setAktivni(i)}
            >
              <span>{o[1]}</span> <span class="muted small">okres {o[2]}{dvojice.has(o[0]) && ` · kód ${o[0]}`}</span>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && !vysledky.length && <p class="small muted hledani-nic">Obec nenalezena.</p>}
    </div>
  );
}

/** Kódy obcí, které mají stejný název i okres jako jiná obec (rozliší se kódem). */
export function dvojniky(index: IndexObci): Set<string> {
  const pocet = new Map<string, number>();
  for (const o of index) pocet.set(`${o[1]}|${o[2]}`, (pocet.get(`${o[1]}|${o[2]}`) ?? 0) + 1);
  return new Set(index.filter((o) => (pocet.get(`${o[1]}|${o[2]}`) ?? 0) > 1).map((o) => o[0]));
}
