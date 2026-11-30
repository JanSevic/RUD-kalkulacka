# Kalkulačka RUD – výhled rozpočtu obce

Webová kalkulačka, která pro obec připraví podklad pro **střednědobý výhled rozpočtu**:

- sdílené daně podle zákona o rozpočtovém určení daní (č. 243/2000 Sb.) napojené na predikci MF,
- daň z nemovitých věcí po skupinách nemovitostí,
- běžné výdaje, financování a bilanci podle Monitoru státní pokladny.

Obec vyplní jen to, co sama ví (děti ve škole, výstavba, investice). Ostatní údaje se načtou z veřejných zdrojů a u každého je uvedený zdroj a datum.

**Stav:** etapa 2 – všech **6 254 obcí** (výběr obce na úvodní stránce, hledání bez diakritiky, u stejných názvů okres).
- Dřínov (okres Mělník, kód 534773) je ručně ověřený proti referenčnímu Excelu (etapa 1) a má vlastní výchozí vstupy.
- Ostatní obce: výchozí vstupy z vyhlášky MF a z Monitoru, podíly skupin daně z nemovitostí odhadem z RÚIAN, místní koeficienty z vyhlášek obce.

## Rychlý start

```bash
npm ci
npm run dev        # sestaví data a spustí web na http://localhost:5173
npm test           # testy (test exportu potřebuje LibreOffice, jinak se přeskočí)
npm run build      # statický web do dist/
```

## Architektura

```
data/                    zdrojová data (v gitu) – kurátorovaná + stažená skripty
  zakon.json             parametry zákona 243/2000, NV 427/2025, zákona 338/1992
  mf-predikce.json       celostátní DPH/DPFO/DPPO (VRP), daň z neočekávaných zisků
  mf-makro.json          inflace, mzdy (makro predikce MF), index cen za květen (ČSÚ)
  vyhlasky/*.json        vyhlášky MF o podílu obcí – všechny obce (e-Sbírka)
  obce/ico.json          číselník: kód obce → IČO a účetní jednotka Monitoru (všechny obce)
  obce/<kód>.json        volitelně: ručně ověřené výchozí vstupy a podíly DNV (Dřínov)
  monitor/<IČO>.json     Dřínov: skutečnost z API Monitoru (orákulum a kontrola hromadného zpracování)
  ozv/<IČO>.json         vyhlášky obce o koeficientech DNV (Sbírka předpisů ÚSC) + vyčtené koeficienty
  dnv/ceny-pudy.json     ceny zemědělské půdy podle k. ú. (vyhláška č. 298/2014 Sb.)
  polozky.json           názvy a upřesnění rozpočtových položek (vyhláška č. 412/2021 Sb., příloha č. 2) – vysvětlivky „?“ na webu
  dnv/odhad.json         odhad daně z nemovitostí po skupinách z RÚIAN (pro podíly skupin)
.tmp/monitor/<IČO>.json  Monitor pro všechny obce z extraktů – necommituje se, vzniká při buildu
scripts/                 stahování dat (šetrné, s mezipamětí) a sestavení public/data
src/core/                výpočetní jádro – čisté funkce bez DOM, sdílí ho web i export
  rud.ts                 sdílené daně, procento obce, kalibrace
  dnv.ts                 daň z nemovitých věcí, inflační koeficient § 11f
  rozpocet.ts            ostatní příjmy, výdaje, jednorázové výkyvy, financování
  vyhled.ts              celý výhled, výkaz s vyrovnáním přes 8115, kontroly
  vykaz.ts               řádky výkazu podle rozpočtové skladby, zaokrouhlený výkaz
src/ui/                  Preact UI: Přehled, Průvodce, Zpráva, Export; styl E1 v proměnných CSS (styles.css)
src/export/xlsx.ts       Excel se vzorci + výhled pro zastupitelstvo (ExcelJS)
tests/                   orákulum (referenční Excel), Monitor, DNV, export přepočtený v LibreOffice
```

Monitor ani e-Sbírka nepovolují čtení z cizí domény (CORS). Prohlížeč proto nikdy nestahuje data za běhu. Data stahují skripty (lokálně nebo v GitHub Actions) a web čte jen statické JSONy.

## Jak se počítá (zkráceně)

- **Sdílené daně:** celostátní hotovostní výnos (predikce MF) × podíl obcí (25,93 % od 2026) × procento obce × kalibrace.
  - U DPFO se navíc přičítá 1,5 % DPFO ze závislé činnosti podle zaměstnanců.
  - Od DPPO se odečítá daň z neočekávaných zisků.
- **Procento obce:** vzorec § 4 odst. 2 zákona 243/2000 (výměra, obyvatelé, děti a žáci, postupné přechody), počítaný relativně k poslední vyhlášce. Systematická chyba modelu se tím vyruší.
  - Roční příjem roku *t* určuje zářijová vyhláška roku *t*.
  - Zvýšení +10 dětí a žáků (NV 427/2025 § 2) končí vyhláškou 2026.
- **Daň z nemovitých věcí:** výnos výchozího roku × změna místních koeficientů (vyhláška obce) a inflačního koeficientu po skupinách + nové domy.
  - Inflační koeficient (§ 11f zákona 338/1992) = index cen za květen předchozího roku / květen 2023, zaokrouhlený dolů na 0,1. Zemědělské pozemky mají vždy 1,0.
  - Podíly skupin (obce bez ruční konfigurace): z RÚIAN – stavby podle způsobu využití, zastavěné plochy a podlaží, parcely podle druhu a výměry, sazby § 6 a § 11. Zemědělské pozemky (orná, zahrady, sady, TTP) se spočtou přesně (výměra × cena k. ú. × sazba) a ukotví ke skutečnému výnosu 1511; zbytek výnosu se rozdělí podle odhadu. RÚIAN nezná vlastníky (osvobození) ani zpevněné plochy, proto jsou podíly ostatních skupin orientační.
  - Koeficient velikosti obce: podle počtu obyvatel, statutární a lázeňská města 3,5, Praha 4,5 (§ 11 odst. 4); zvýšení vyhláškou obce (§ 11 odst. 5) se čte z vyhlášek.
- **Výchozí bod (třídy 2–6 a ostatní daňové):** očekávaná skutečnost letoška po položkách = skutečnost leden–M (Monitor) + zbytek roku, tj. medián „(celý rok − leden–M) × růst třídy od toho roku“ z předchozích 4 let (medián nepřenese mimořádnost jednoho roku, růst přepočte starší roky na dnešní úroveň). Bez letošních dat poslední celý rok.
  - Zpětný test 2017–2025 (2 086 obcí, data do září): chyba odhadu celého letoška – medián 3,5 % příjmů a běžných výdajů obce (dříve 9,5 %), saldo 8,5 % (dříve 21,5 %); výhled na rozpočtový rok – běžné výdaje 8,8 % (dříve 9,3 %), saldo 22,1 % (dříve 22,8 %).
- **Výdaje:**
  - Platy (seskupení 50) rostou s průměrnou mzdou, ostatní s CPI (predikce MF).
  - Za horizontem predikce: 2 % (cíl ČNB) + reálný růst mezd.
- **Použít medián (mimořádné položky):** automaticky jen u kapitálových příjmů (třída 3) a přijatých transferů (třída 4): výchozí bod víc než 1,5× nad mediánem celých let, bez prahu v Kč. U ostatních tříd zpětný test ukázal, že automatické vyřazování výhled zhoršuje (vyřadí i běžné kolísání). Obec může u kterékoli položky zaškrtnout nebo odškrtnout „použít medián“; do výhledu pak jde medián celých let místo posledního roku.
  - Zpětný test 2017–2024 (výhled na rozpočtový rok, data do září): příjmy 11,3 % (pravidlo pro všechny třídy s prahem 11,8 %, bez prahu 12,8 %), saldo 21,5 % (22,1 %, 22,0 %).
- **Stav účtů a dluh (rozvaha):** stav = účty 231, 236, 241, 244, 261, 262 a 068 (bez příspěvkových organizací), dluh = 281, 282, 283, 289, 322, 326, 451, 452, 453, 456, 459 – shodné s ukazateli Monitoru.
- **Splátky úvěrů:** vyšší z mediánu splátek za poslední 3 roky a 5 % dluhu na začátku roku. Po horizontu se ukáže zbytek dluhu a rok splacení (§ 3 odst. 2 zákona 250/2000).
- **Výkaz:** členění podle vyhlášky č. 412/2021 Sb., o rozpočtové skladbě (třídy 1–6 a 8). Změna stavu prostředků na účtech (8115) je vyrovnávací položka: přebytek se uloží na účet, schodek se kryje ze zůstatku nejvýš do jeho výše. Rozdíl (příjmy − výdaje + financování) je proto 0; záporný jen tehdy, když prostředky na účtech nestačí. 8115 lze po letech přepsat.
- **Investiční akce a dotace:** dva samostatné seznamy. Akce je kapitálový výdaj (třída 6) v roce výdaje, dotace je přijatý transfer (třída 4) v roce, kdy přijde na účet – často až po akci. Investice se neodhadují.

## Pohledy webu

- **Přehled** (výchozí): vlevo jen to, co obec ví (školka a škola, výstavba, investiční akce, dotace), vpravo rozpočtový výkaz. Když se výkaz vedle panelu nevejde v plné šířce (okno užší než 1080 px), panel přejde nad výkaz a jeho bloky se řadí vedle sebe. Na mobilu jsou vstupy sbalené nad výkazem. Řádky s ▸ se rozbalí do položek, výpočtu a polí k přepsání (dotace jde upravit i u přijatých transferů, akce u kapitálových výdajů); globální volby jsou v Nastavení výpočtu. Na mobilu výkaz ukazuje jeden rok.
- **Vyplnit průvodcem** (volitelné): 5 kroků s živým dopadem, změny se hned propisují.
- **Zpráva**: dokument pro zastupitelstvo, zaokrouhlený výkaz (Kč / tis. / 100 tis.), vstupy a třídy 3, 4, 6 jde přepsat přímo v textu a tabulce, komentář, tisk.
- **Export**: výhled pro zastupitelstvo (jeden list, volby jednotek, let, historie, komentáře a zdrojů) nebo pracovní sešit se vzorci.
- U kódů položek a tříd je „?“: název a zařazení podle vyhlášky č. 412/2021 Sb., její upřesnění a jak s položkou zachází výpočet.
- Stav (obec, vstupy, pohled) je v odkazu za `#`.

**Grafický styl (E1):** hranaté tvary a linky jako v tištěném výkazu, písmo Source Sans 3 a nadpisy Source Serif 4, grafit a ocelová modrá. Písma jsou součástí webu (balíčky `@fontsource`, jen latinka s diakritikou), web nic nenačítá z cizích serverů. Barvy a písma jsou v proměnných na začátku `src/ui/styles.css`.

## Roční aktualizace dat

Každý krok končí `npm test` a kontrolou rozdílů v PR (`git diff data/`).

| Kdy | Co | Postup |
|---|---|---|
| **září** (vyhláška MF vychází v srpnu, účinná od 1. 9.) | nová vyhláška o podílu obcí | 1. Přidejte řádek do `data/vyhlasky/seznam.json` (číslo, ELI cesta, `rokPrijmu`).<br>2. Spusťte `npm run data:vyhlasky -- 145/2027`.<br>3. Skript kontroluje součty sloupců 9 a 11 (100 %) i obyvatel proti úhrnu.<br>4. Po vyhlášce za rok 2027 už nebude zvýšení +10 – ověřte, že parametr `zaci.posledniVyhlaskaSeZvysenim` v `data/zakon.json` stále platí (nové NV?). |
| **duben, srpen** | predikce daní MF (VRP, Tabulka II Příjmy) | 1. Přepište `data/mf-predikce.json`: hotovostní metodika, mld. Kč na 1 desetinné místo, včetně stavu (skut/predikce/vyhled) a odkazu na zdroj.<br>2. Zkontrolujte daň z neočekávaných zisků (`windfall`). |
| **leden, duben, srpen, listopad** | makro predikce MF | Do `data/mf-makro.json` opište růst CPI (tab. 3.2.1) a průměrné nominální mzdy (tab. 3.3.1). |
| **červen–červenec** | index cen za květen (inflační koeficient DNV) | Spusťte `npm run data:cpi`. Pokud MF vyhlásí sdělením nový inflační koeficient, zapište ho do `zakon.json → dnv.inflacniKoef.znamy`. |
| **při každém nasazení a týdně (automaticky)** | Monitor – všechny obce | `npm run data:monitor-hromadne` stáhne otevřené extrakty FIN 2-12 M a rozvahu (~250 MB, mezipaměť) a za minutu připraví data všech obcí do `.tmp/monitor`. Konsolidace a ukazatele jsou ověřené proti API Monitoru (`-- --overit` porovná s `data/monitor/`). Jednotlivě z API: `npm run data:monitor -- <IČO>`. |
| **měsíčně (automaticky, PR)** | číselník obcí, vyhlášky obcí o DNV | Workflow „Aktualizace dat“: `npm run data:ciselnik` a `npm run data:ozv -- --all` (navazuje, obce starší než 30 dní, ~7 h celkem, rozloženo do více běhů). |
| **čtvrtletně (automaticky, PR)** | podíly skupin DNV | `npm run data:ruian-dnv` – RÚIAN po obcích (~1,5 GB, ~2 h, soubory se průběžně mažou). |
| **leden (automaticky, PR)** | ceny zemědělské půdy | `npm run data:ceny-pudy` – vyhláška č. 298/2014 Sb. v aktuálním znění. |
| **průběžně (vyhláška obce účinná od 1. 1.)** | místní koeficienty DNV | `npm run data:ozv -- <IČO>` (PDF potřebuje `pdftotext` z balíku poppler-utils). Skript najde obec ve Sbírce právních předpisů ÚSC podle IČO, vybere vyhlášky o dani z nemovitých věcí, přečte jejich text a vyčte koeficient velikosti obce (§ 11 odst. 5), koeficient pro obec a koeficienty skupin (§ 10a, § 5a), včetně toho, kterou dřívější vyhlášku ruší. Co nerozpozná, vypíše jako varování. Výsledek je v `data/ozv/<IČO>.json` i s textem vyhlášky ke kontrole. |
| **změna zákona** | podíl obcí, váhy, sazby DNV | Upravte `data/zakon.json` (podíl obcí po letech, váhy, postupné přechody, sazby, `indexZmenyZakona`). Přidejte test a doplňte zdroj. |

Všechny požadavky jdou přes `scripts/http.ts`, které zajišťuje šetrné tempo stahování:
- požadavky jdou po jednom a mezi nimi je pauza (`FETCH_DELAY_MS`, výchozí 700 ms),
- při chybě se zkouší znovu s rostoucí prodlevou,
- výsledky se ukládají do mezipaměti v `.tmp/cache`.

## Testy a ověření

- `tests/rud.test.ts` – **orákulum**: Dřínov, scénář MF, 15 dětí v MŠ, domy 0/2/5/6 → sdílené daně 2026–2030 = 10 678 961 / 10 762 622 / 11 549 818 / 12 546 375 / 13 689 445 Kč.
  - Největší odchylka od referenčního Excelu je 0,00006 Kč; se skutečností přímo z Monitoru 0,04 Kč.
  - Model procenta 2026 = 0,0030653 %, kalibrace 0,995884, poměry 0,9901 / 0,9986 / 0,9995 / 0,9953.
- `tests/hromadne.test.ts` – vzorec § 4 odst. 2 dává sloupec 9 vyhlášky 145/2026 u všech 6 250 obcí (kromě 4 velkých měst se zvláštním režimem) s přesností zaokrouhlení. Zpětný test: rok 2025 z let 2022–2024 na 50 obcích 16–108 tis. obyvatel. Na všech obcích: medián chyby 0,29 %, 90 % obcí do 0,45 %, 99 % do 0,75 %.
- `tests/rozpocet.test.ts` – třídy 1–6 z položek Monitoru = souhrnné ukazatele MF. Příjmy 2025 = 34 054 698,29 Kč, bilance 2025 vychází na nulu.
- `tests/ozv.test.ts` – koeficienty vyčtené z vyhlášek Dřínova 2/2024 a 2/2026 = list DNV_detail referenčního Excelu (všech 18 skupin).
- `tests/dnv.test.ts` – režim „jako Excel“ dává hodnoty referenčního Excelu ±1 Kč; dále inflační koeficient a dolní odhad.
- `tests/export-libreoffice.test.ts` – export se uloží bez hodnot. LibreOffice ho přepočítá a všech ~1 000 buněk se vzorcem musí sedět na jádro (relativně 1e-9).

## Licence dat

- Data Monitoru: zdroj MF ČR, [podmínky užití](https://monitor.statnipokladna.gov.cz/datovy-katalog/licence). MF tuto kalkulačku nevydává ani nepodporuje.
- Právní předpisy (e-Sbírka) jsou úřední dílo.
- Data ČSÚ jsou otevřená data.
- Kalkulačka nezpracovává osobní údaje ani vlastníky nemovitostí.
