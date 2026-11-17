// Two separate lists for the public home page:
//
//   `spotlight`  the moving strip. Until real nonprofits are using Squirrels & Seeds it shows two made-up EXAMPLE
//                nonprofits, each marked "Example". Replace them with real ones once they have started.
//   `giving`     the "Give" section: real nonprofits and where to donate to them. The section's text says only that
//                Laia has been working with them (not that they use the tool), so it stays true before they start.
//
// Money never passes through this site: each Give card links to the nonprofit's own page (or the giving page it points
// donors to), where they take the donation. Only list a nonprofit here once it is happy to be listed. Leave `giving`
// empty and the Give section and the "Donate" menu link disappear by themselves.

export type Spotlight = {
  name: string;
  /** Where they are. For an example, start it with "Example". */
  where: string;
  /** Their logo (a file in public/logos). Without one, a tile with the first letter is shown. */
  logo?: string;
  /** One sentence about what they do, for the moving strip */
  does: string;
  /** A few numbers, each with a short label */
  stats: { n: string; label: string }[];
  /** A made-up nonprofit that only shows what the page would look like. It is never shown in the Give section. */
  example?: boolean;
  /** For the Give section: a fuller, natural description of how they help and who */
  detail?: string;
  /** For the Give section: where the Give button goes, and a short note about it */
  url?: string;
  giveNote?: string;
};

export const spotlight: Spotlight[] = [
  {
    name: 'Maple Street Pantry',
    where: 'Example · Riverside',
    does: 'Hands out groceries, hygiene items and winter coats to families every week.',
    stats: [
      { n: '3', label: 'staff using it' },
      { n: '12', label: 'volunteers' },
    ],
    example: true,
  },
  {
    name: 'Harbour Closet',
    where: 'Example · Harbourtown',
    does: 'Runs a clothing closet, a food cupboard and back-to-school supply drives.',
    stats: [
      { n: '2', label: 'sites' },
      { n: '5', label: 'staff using it' },
    ],
    example: true,
  },
];

/** The nonprofits that have a giving page, for the Give section. Empty until a real one is added above. */
export type Giver = Spotlight & { url: string; detail: string; giveNote: string };

/**
 * The nonprofits in the Give section. Their descriptions and published numbers come from their own websites (checked
 * November 2026). The "using it" numbers on each entry are Laia's and are not shown on the page for now.
 */
export const giving: Giver[] = [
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
