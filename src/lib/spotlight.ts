// Nonprofits using Squirrels & Seeds, shown in the moving strip and in the "Give" section of the public home page.
//
// Money never passes through this site: each card links to the nonprofit's own page (or the giving page it points
// donors to), where they take the donation. Only list a nonprofit once it has said yes.
// The descriptions and published numbers come from each nonprofit's own website (checked November 2026).

export type Spotlight = {
  name: string;
  where: string;
  /** Their logo (a file in public/logos), shown in the moving strip. Square-ish logos fit best. */
  logo: string;
  /** One sentence about what they do, for the moving strip */
  does: string;
  /** A few numbers, each with a short label */
  stats: { n: string; label: string }[];
  /** A fuller, natural description of how they help and who, for the card */
  detail: string;
  /** Where the Give button goes, and a short note about it */
  url: string;
  giveNote: string;
};

export const spotlight: Spotlight[] = [
  {
    name: 'Mamas for Mamas',
    where: 'Kitchener-Waterloo',
    logo: '/logos/mamas-for-mamas.png',
    does: 'Gives parents and caregivers in crisis free diapers, formula, baby gear and clothing.',
    stats: [
      { n: '125,000+', label: 'families helped across Canada' },
      { n: '4', label: 'team members using it' },
    ],
    detail:
      'Mamas for Mamas supports parents and caregivers who are struggling with poverty. Families can get diapers, formula, baby gear and clothing for free, and the team helps them find food, housing and counselling. The Kitchener-Waterloo branch serves local families.',
    url: 'https://www.mamasformamas.org/donate/',
    giveNote: 'Donate on mamasformamas.org',
  },
  {
    name: 'Kinbridge',
    where: 'Cambridge',
    logo: '/logos/kinbridge.webp',
    does: 'Runs programs for kids, youth and newcomers, plus food cupboards and a community dining table.',
    stats: [
      { n: '3', label: 'sites' },
      { n: '7', label: 'staff using it' },
      { n: '34,000+', label: 'neighbours served' },
    ],
    detail:
      'Kinbridge Community Association runs community spaces and programs for children, youth, adults and older adults in south Galt. That includes support for newcomers and refugees, tutoring, food cupboards and the Cambridge Neighbourhood Table, a community meal. Programs are shaped by what neighbours say they need.',
    url: 'https://www.canadahelps.org/en/charities/kinbridge-community-association/',
    giveNote: 'Donate through CanadaHelps',
  },
];
