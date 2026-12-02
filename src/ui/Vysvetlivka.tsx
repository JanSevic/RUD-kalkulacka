// Vysvětlivky rozpočtových položek: „?“ u kódu položky nebo třídy. Ukáže název a zařazení podle
// vyhlášky č. 412/2021 Sb., o rozpočtové skladbě (příloha č. 2), její upřesnění a u položek, se kterými
// kalkulačka počítá, i to, jak s nimi zachází výpočet.
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RozpoctovaSkladba } from '../core/types';

/** Jak s položkou nebo třídou zachází výpočet (krátce, pro obec). */
const VYPOCET: Record<string, string> = {
  sdilene:
    'Sdílená daň (zákon č. 243/2000 Sb., o rozpočtovém určení daní): obec dostává procento celostátního výnosu podle vyhlášky MF. Výhled = predikce celostátního výnosu MF × podíl obcí × procento obce, zpřesněno podle skutečnosti minulých let. Procento se mění s počtem obyvatel, dětí a žáků.',
  '1111': 'Navíc 1,5 % celostátní daně ze závislé činnosti se dělí podle počtu zaměstnanců v obci.',
  '1121': 'Daň z neočekávaných zisků, kterou firmy platí spolu s daní z příjmů právnických osob, připadá jen státu – do výnosu pro obce se nepočítá.',
  '1511':
    'Daň z nemovitých věcí je celá příjmem obce. Výhled = výnos posledního roku přepočtený o změny místních koeficientů (vyhlášky obce) a inflačního koeficientu po skupinách nemovitostí, plus daň z nových rodinných domů.',
  '13': 'Ve výhledu hodnota posledního roku (u vybraných položek medián), dál roste s inflací.',
  '8115':
    'Ve výkazu vyrovnává rozpočet: přebytek se uloží na účet (záporné číslo), schodek se kryje z prostředků na účtech (kladné číslo), nejvýš do jejich výše.',
  '8123': 'Kalkulačka nové úvěry neodhaduje – čerpání zadejte sami.',
  '8124': 'Záporné číslo. Ve výhledu vyšší z mediánu splátek za poslední 3 roky a 5 % úvěrů na začátku roku.',
  '2': 'Ve výhledu hodnota posledního roku (u vybraných položek medián), dál roste s inflací.',
  '3': 'Ve výhledu hodnota posledního roku, u mimořádných prodejů majetku medián.',
  '4': 'Ve výhledu hodnota posledního roku, u mimořádných dotací medián, plus zadané dotace.',
  '5': 'Ve výhledu hodnota posledního roku (u vybraných položek medián); platy (seskupení 50) rostou s průměrnou mzdou, ostatní s inflací (predikce MF).',
  '6': 'Investice kalkulačka neodhaduje – ve výhledu jen zadané investiční akce.',
};
const SDILENE = ['1111', '1112', '1113', '1121', '1211'];

interface Cil { typ: 'polozka' | 'skupina'; kod: string }

/** Kód z výkazu („1111–1113, 1121, 1211“, „13xx a další“, „třída 5“, „8115“) → položky a skupiny. */
export function rozlozKod(kod: string): Cil[] {
  const t = kod.match(/^třída\s+(\d)$/);
  if (t) return [{ typ: 'skupina', kod: t[1] }];
  const xx = kod.match(/^(\d{2})xx/);
  if (xx) return [{ typ: 'skupina', kod: xx[1] }];
  const out: Cil[] = [];
  for (const m of kod.matchAll(/(\d{4})(?:\s*[–-]\s*(\d{4}))?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let k = a; k <= b; k++) out.push({ typ: 'polozka', kod: String(k) });
  }
  return out;
}

function vypocet(c: Cil): string[] {
  const out: string[] = [];
  if (c.typ === 'polozka' && SDILENE.includes(c.kod)) out.push(VYPOCET.sdilene);
  if (VYPOCET[c.kod]) out.push(VYPOCET[c.kod]);
  else if (c.typ === 'polozka' && VYPOCET[c.kod.slice(0, 2)]) out.push(VYPOCET[c.kod.slice(0, 2)]);
  else if (c.typ === 'polozka' && !SDILENE.includes(c.kod) && c.kod !== '1511' && VYPOCET[c.kod[0]]) out.push(VYPOCET[c.kod[0]]);
  return [...new Set(out)];
}

/** Název položky (pro tabulky); prázdné, když ji vyhláška nezná. */
export function nazevPolozky(rs: RozpoctovaSkladba | undefined, kod: string): string {
  return rs?.polozky[kod]?.nazev ?? '';
}

export function Vysvetlivka(props: { kod: string; rs: RozpoctovaSkladba | undefined }) {
  const [otevreno, setOtevreno] = useState(false);
  const [poz, setPoz] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const okno = useRef<HTMLDivElement>(null);
  const cile = rozlozKod(props.kod).filter((c) => (c.typ === 'polozka' ? props.rs?.polozky[c.kod] : props.rs?.skupiny[c.kod]));

  useEffect(() => {
    if (!otevreno) return;
    const zavri = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !okno.current?.contains(e.target as Node) && e.target !== btn.current) {
        setOtevreno(false);
        if (e instanceof KeyboardEvent) btn.current?.focus();
      }
    };
    // Posun stránky okno zavře (jinak by odjelo od tlačítka); posun obsahu okna ne.
    const posun = (e: Event) => { if (!okno.current?.contains(e.target as Node)) setOtevreno(false); };
    document.addEventListener('mousedown', zavri);
    document.addEventListener('keydown', zavri);
    addEventListener('scroll', posun, true);
    okno.current?.focus();
    return () => {
      document.removeEventListener('mousedown', zavri);
      document.removeEventListener('keydown', zavri);
      removeEventListener('scroll', posun, true);
    };
  }, [otevreno]);

  // Okno se nevejde pod tlačítko: nad něj, jinak co nejvýš (vždy celé na obrazovce).
  useLayoutEffect(() => {
    if (!otevreno || !okno.current || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = okno.current.offsetHeight;
    const top = r.bottom + 6 + h <= innerHeight - 12 ? r.bottom + 6 : r.top - 6 - h >= 12 ? r.top - 6 - h : Math.max(12, innerHeight - 12 - h);
    if (Math.abs(top - poz.top) > 0.5) setPoz((p) => ({ ...p, top }));
  }, [otevreno, poz.top]);

  if (!props.rs || !cile.length) return null;
  const otevri = () => {
    const r = btn.current!.getBoundingClientRect();
    const sirka = Math.min(420, innerWidth - 24);
    setPoz({ top: r.bottom + 6, left: Math.max(12, Math.min(r.left, innerWidth - sirka - 12)) });
    setOtevreno(!otevreno);
  };
  const id = `vysv-${props.kod.replace(/\W+/g, '-')}`;
  const ukazano = new Set<string>();
  const nadrazene = (kod: string) =>
    [kod[0], kod.slice(0, 2), kod.slice(0, 3)].filter((k) => k.length < kod.length && props.rs!.skupiny[k]);
  return (
    <>
      <button ref={btn} type="button" class="otaznik" aria-label={`Vysvětlení: ${props.kod}`} aria-expanded={otevreno} aria-controls={otevreno ? id : undefined} onClick={otevri}>?</button>
      {otevreno && createPortal(
        <div ref={okno} id={id} class="vysvetlivka" role="dialog" aria-label={`Rozpočtová skladba: ${props.kod}`} tabIndex={-1} style={{ top: `${poz.top}px`, left: `${poz.left}px` }}>
          {[...new Set(cile.flatMap(vypocet))].map((p, i) => <p key={'v' + i} class="small"><b>Ve výpočtu:</b> {p}</p>)}
          {cile.map((c) => {
            const z = c.typ === 'polozka' ? props.rs!.polozky[c.kod] : props.rs!.skupiny[c.kod];
            const zarazeni = nadrazene(c.kod);
            // Poznámky skupin se u více položek téže skupiny ukážou jen jednou.
            const pozn = [...zarazeni.flatMap((k) => props.rs!.skupiny[k].pozn), ...z.pozn].filter((x) => !ukazano.has(x) && ukazano.add(x));
            return (
              <section key={c.kod}>
                <h4>{c.typ === 'polozka' ? `Položka ${c.kod}` : c.kod.length === 1 ? `Třída ${c.kod}` : `Seskupení ${c.kod}`} – {z.nazev}</h4>
                {zarazeni.length > 0 && <p class="small muted">{zarazeni.map((k) => `${k} ${props.rs!.skupiny[k].nazev}`).join(' › ')}</p>}
                {pozn.map((p, i) => <p key={i} class="small">{p}</p>)}
              </section>
            );
          })}
          <p class="small muted">Zdroj: <a href={props.rs.zdroj.url} target="_blank" rel="noopener">{props.rs.zdroj.nazev}</a></p>
        </div>,
        document.body,
      )}
    </>
  );
}
