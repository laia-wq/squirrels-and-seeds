// Nonprofits using Squirrels & Seeds, shown in the moving strip and in the "Give" section of the public home page.
//
// Money never passes through this site: each card links to the nonprofit's own page, where they take the donation.
// Only list a nonprofit once it has said yes, and point "url" at its own donate page.

export type Spotlight = {
  name: string;
  where: string;
  /** A short line for the moving strip */
  short: string;
  /** More facts for the moving strip, written as short sentences */
  facts: string;
  /** A sentence for the card */
  what: string;
  url: string;
};

export const spotlight: Spotlight[] = [
  {
    name: 'Mamas for Mamas',
    where: 'Kitchener-Waterloo',
    short: 'Baby supplies, diapers and formula',
    facts: 'A team of 4 shares one live count of diapers, formula and baby supplies.',
    what: 'Diapers, formula and baby supplies for families who need a hand.',
    url: 'https://www.mamasformamas.org',
  },
  {
    name: 'KinBridge',
    where: 'Cambridge',
    short: 'Clothing and household goods across 3 sites',
    facts: '7 staff see what each site has, so finding a coat takes a search instead of a phone call.',
    what: 'Neighbourhood support across three sites, with clothing and household goods.',
    url: 'https://www.kinbridge.ca',
  },
];
