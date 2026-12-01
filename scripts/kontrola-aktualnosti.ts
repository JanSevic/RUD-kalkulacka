// Kontrola aktuálnosti dat (týdenní aktualizace): zdroj, který se přestane aktualizovat (změna adresy nebo
// názvu na webu MF, výpadek), by jinak prošel potichu. Skončí chybou s výpisem zastaralých zdrojů.
// Hromadná data Monitoru kontroluje scripts/monitor-extrakty.ts.
//   npm run data:kontrola
import { existsSync, readFileSync } from 'node:fs';

const dnes = new Date();
const Y = dnes.getFullYear();
const iso = dnes.toISOString().slice(0, 10);
const json = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const mesicu = (od: string) => (dnes.getTime() - new Date(od).getTime()) / (30.44 * 864e5);
const chyby: string[] = [];

// Predikce MF vycházejí v lednu, dubnu, srpnu a listopadu.
for (const [f, nazev] of [['data/mf-predikce-verze.json', 'Predikce daňových příjmů MF'], ['data/mf-makro-verze.json', 'Makroekonomická predikce MF']]) {
  const posl = (json(f).verze as { datum: string }[]).map((v) => v.datum).sort().pop()!;
  if (mesicu(posl) > 7) chyby.push(`${nazev}: poslední verze ${posl}`);
}

// Zářijová vyhláška MF o podílu obcí na daních pro letošní rok: do poloviny října.
const seznam = json('data/vyhlasky/seznam.json').vyhlasky as { cislo: string; rokPrijmu: number | null }[];
const roky = seznam.filter((x) => x.rokPrijmu && existsSync(`data/vyhlasky/${x.cislo.replace('/', '-')}.json`)).map((x) => x.rokPrijmu!);
const ocekavany = iso >= `${Y}-10-15` ? Y : Y - 1;
if (Math.max(...roky) < ocekavany) chyby.push(`Vyhláška MF o podílu obcí na daních pro rok ${ocekavany} chybí (poslední pro rok ${Math.max(...roky)})`);

// Monitor z API (Dřínov, každý týden): měsíční data vycházejí zhruba 6–8 týdnů po konci měsíce.
const obdobi = Object.keys(json('data/monitor/00236802.json').obdobi).sort();
const poslMonitor = obdobi[obdobi.length - 1];
if (mesicu(`${poslMonitor}-28`) > 4) chyby.push(`Monitor (API): poslední období ${poslMonitor}`);

if (chyby.length) {
  console.error(`Zastaralá data – prověřte zdroj:\n  ${chyby.join('\n  ')}`);
  process.exit(1);
}
console.log('Data jsou aktuální.');
