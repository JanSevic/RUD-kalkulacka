// Městské části a městské obvody: jak jim město dělí příjmy (statuty měst, stav 2026).
//
// Sdílené daně dostává vždy obec – statutární město (zákon č. 243/2000 Sb., § 4). Části mají jen
// příjmy, které jim přizná statut (zákon č. 128/2000 Sb., § 130 písm. e); hl. m. Praha: zákon
// č. 131/2000 Sb., § 17 odst. 1 písm. e); rozpočtová pravidla č. 250/2000 Sb., § 1 odst. 3).
// Převody od města (pol. 4137) se proto ve výhledu odvozují od sdílených daní města podle pravidla
// statutu; kde statut vzorec nemá (rozhoduje zastupitelstvo města v rozpočtu), je to jen předpoklad.

export interface PravidloMesta {
  /** Kód obce statutárního města. */
  mesto: string;
  nazev: string;
  statut: string;
  prevody: {
    /** Převody roku t vycházejí ze sdílených daní města roku t − zpozdeni. */
    zpozdeni: number;
    /** Převod neklesne pod předchozí rok. */
    neklesa?: boolean;
    /** Statut výši neurčuje vzorcem – rozhoduje město v rozpočtu (růst se sdílenými daněmi je předpoklad). */
    rozhodnuti: boolean;
    popis: string;
  };
  dnv: {
    /** vlastni = výnos z vlastního území; cast = podíl (Ostrava); spolecny = společný základ s převody; zadna. */
    druh: 'vlastni' | 'cast' | 'spolecny' | 'zadna';
    popis: string;
  };
}

export const PRAVIDLA_MEST: PravidloMesta[] = [
  {
    mesto: '554782',
    nazev: 'Hlavní město Praha',
    statut: 'Statut hl. m. Prahy (obecně závazná vyhláška č. 55/2000 Sb. hl. m. Prahy), příloha č. 6 a 11',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: true,
      popis: 'Dotační vztah k městským částem schvaluje zastupitelstvo hl. m. Prahy každý rok v rozpočtu města, statut vzorec neurčuje. Růst se sdílenými daněmi Prahy je předpoklad.',
    },
    dnv: { druh: 'vlastni', popis: 'Daň z nemovitých věcí z vlastního území náleží městské části celá (statut, § 9 odst. 1 písm. g).' },
  },
  {
    mesto: '582786',
    nazev: 'Brno',
    statut: 'Statut města Brna (obecně závazná vyhláška č. 20/2001), čl. 76',
    prevody: {
      zpozdeni: 2,
      neklesa: true,
      rozhodnuti: false,
      popis: 'Neúčelový příspěvek městským částem se odvozuje od daňových příjmů města z RUD roku t − 2 a neklesá pod úroveň předchozího roku (statut, čl. 76).',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, městské části ji nedostávají.' },
  },
  {
    mesto: '554821',
    nazev: 'Ostrava',
    statut: 'Statut města Ostravy (obecně závazná vyhláška č. 10/2022, ve znění č. 12/2023), čl. 10',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: false,
      popis: 'Obvodům jde 3,25 % (investiční) a 11,75 % (neúčelová) sdílených daní města podle návrhu rozpočtu, rozdělené klíčem (obyvatelé, rozloha, zeleň, komunikace), plus doplatek z přebytku (statut, čl. 10 odst. 28–30).',
    },
    dnv: {
      druh: 'cast',
      popis: 'Od roku 2024 dostává obvod 50 % daně z nemovitých věcí z vlastního území a podíl na zbylých 50 % za celé město podle klíče (statut, čl. 10 odst. 19 písm. h).',
    },
  },
  {
    mesto: '554791',
    nazev: 'Plzeň',
    statut: 'Statut města Plzně (obecně závazná vyhláška č. 8/2001)',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: true,
      popis: 'Výši dotací obvodům schvaluje zastupitelstvo města v rozpočtu, statut vzorec neurčuje. Růst se sdílenými daněmi města je předpoklad.',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, obvody ji nedostávají.' },
  },
  {
    mesto: '554804',
    nazev: 'Ústí nad Labem',
    statut: 'Statut města Ústí nad Labem',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: true,
      popis: 'Výši transferů obvodům schvaluje zastupitelstvo města v rozpočtu, statut vzorec neurčuje. Růst se sdílenými daněmi města je předpoklad.',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, obvody ji nedostávají.' },
  },
  {
    mesto: '555134',
    nazev: 'Pardubice',
    statut: 'Statut města Pardubic (obecně závazná vyhláška č. 4/2019), příloha č. 3',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: false,
      popis: 'Obvody mají podíl na společném základu (DPH, daně z příjmů a daň z nemovitých věcí města) podle počtu obyvatel × koeficient obvodu, ve skutečném výnosu daného roku (statut, příloha č. 3). Část se může účtovat přímo na daňové položky.',
    },
    dnv: { druh: 'spolecny', popis: 'Daň z nemovitých věcí je součástí společného základu převodů (statut, příloha č. 3).' },
  },
  {
    mesto: '563889',
    nazev: 'Liberec',
    statut: 'Statut města Liberec (obecně závazná vyhláška č. 3/2021), čl. 24',
    prevody: {
      zpozdeni: 0,
      rozhodnuti: false,
      popis: 'Vratislavice nad Nisou dostávají 0,75 × podíl obyvatel obvodu na sdílených daních města (statut, čl. 24).',
    },
    dnv: { druh: 'vlastni', popis: 'Daň z nemovitých věcí z území obvodu je jeho příjmem (statut, čl. 24 odst. 2 písm. j) bod 1).' },
  },
  {
    mesto: '505927',
    nazev: 'Opava',
    statut: 'Statut města Opavy (obecně závazná vyhláška č. 5/2024), příloha č. 3',
    prevody: {
      zpozdeni: 2,
      rozhodnuti: false,
      popis: 'Městské části dostávají 0,45 × podíl obyvatel × velikostní koeficient (1,55 / 1,35 / 1,09 / 0,91) ze sdílených daní města roku t − 2 (statut, příloha č. 3).',
    },
    dnv: { druh: 'zadna', popis: 'Daň z nemovitých věcí je příjmem města, městské části ji nedostávají.' },
  },
];

export function pravidloMesta(kodMesta: string): PravidloMesta | undefined {
  return PRAVIDLA_MEST.find((p) => p.mesto === kodMesta);
}

/**
 * Index převodů od města proti roku výchozího bodu: sdílené daně města roku t − zpoždění vůči témuž
 * v roce výchozího bodu; „neklesá“ = nejméně index předchozího roku.
 */
export function indexPrevodu(pravidlo: Pick<PravidloMesta, 'prevody'> | undefined, sdileneMesta: (rok: number) => number, rokZakladu: number): (rok: number) => number {
  const L = pravidlo?.prevody.zpozdeni ?? 0;
  const zaklad = sdileneMesta(rokZakladu - L);
  const zakl = (y: number) => (zaklad > 0 ? sdileneMesta(y - L) / zaklad : 1);
  return (y: number) => {
    if (y <= rokZakladu) return 1;
    let ix = zakl(y);
    if (pravidlo?.prevody.neklesa) {
      ix = Math.max(ix, 1);
      for (let t = rokZakladu + 1; t < y; t++) ix = Math.max(ix, zakl(t));
    }
    return ix;
  };
}
