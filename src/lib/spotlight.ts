// Nonprofits featured in the "Give" section of the public home page.
//
// Money never passes through this site: each card links to the nonprofit's own page, where they take the donation.
// Only list a nonprofit once it has said yes, and point "url" at its own donate page.

export type Spotlight = {
  name: string;
  where: string;
  what: string;
  url: string;
};

export const spotlight: Spotlight[] = [
  {
    name: 'Mamas for Mamas',
    where: 'Kitchener-Waterloo',
    what: 'Diapers, formula and baby supplies for families who need a hand.',
    url: 'https://www.mamasformamas.org',
  },
  {
    name: 'KinBridge',
    where: 'Cambridge',
    what: 'Neighbourhood support across three sites, with clothing and household goods.',
    url: 'https://www.kinbridge.ca',
  },
];
