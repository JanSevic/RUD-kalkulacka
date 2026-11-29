// Připraví data pro zpětný test (tests/zpetny-test.test.ts): skutečnost sdílených daní 2022–2025
// pro 50 obcí rovnoměrně podle velikosti (bez Prahy, Brna, Ostravy a Plzně, které mají zvláštní režim).
// Vyžaduje hromadná data Monitoru (npm run data:monitor-hromadne).
//
//   npx tsx scripts/zpetny-test-data.ts
import { writeFileSync } from 'node:fs';
import { dostupneObce, loadObec } from './build-data.ts';
import { SDILENE } from '../src/core/rud.ts';

const ROKY = [2022, 2023, 2024, 2025];
const obce = dostupneObce()
  .map((kod) => loadObec(kod))
  .filter((o) => o.vyhlasky[2026]?.obec.koefPP != null && ROKY.every((y) => o.monitor.obdobi[`${y}-12`]))
  .sort((a, b) => a.vyhlasky[2026].obec.obyv - b.vyhlasky[2026].obec.obyv);
const N = 50;
const vyber = Array.from({ length: N }, (_, i) => obce[Math.round((i * (obce.length - 1)) / (N - 1))]);
const data = vyber.map((o) => ({
  kod: o.kod,
  nazev: o.nazev,
  okres: o.okres,
  obyv: o.vyhlasky[2026].obec.obyv,
  skutecnost: Object.fromEntries(ROKY.map((y) => [y, Object.fromEntries(SDILENE.map((k) => [k, o.monitor.obdobi[`${y}-12`].p[k]?.[0] ?? 0]))])),
}));
writeFileSync(
  'tests/data/zpetny-test.json',
  JSON.stringify({ zdroj: 'Monitor státní pokladny (MF ČR), extrakty FIN 2-12 M; položky 1111, 1112, 1113, 1121, 1211 (Kč)', datum: new Date().toISOString().slice(0, 10), obce: data }, null, 1) + '\n',
);
console.log(`tests/data/zpetny-test.json: ${data.length} obcí (${data[0].obyv}–${data[N - 1].obyv} obyvatel)`);
