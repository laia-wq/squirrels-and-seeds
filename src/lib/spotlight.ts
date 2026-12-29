// Two lists for the public home page, made from one set of entries:
//
//   `giving`     the "Give" section: nonprofits and where to donate to them. The section's text says only that Laia has been
//                working with them (not that they use the tool), so it stays true before they start.
//   `spotlight`  the moving strip: the same nonprofits, without their giving pages.
//
// Only list a nonprofit once Laia has met with them at least twice, so it is clear they are interested.
// Money never passes through this site: each Give card links to the nonprofit's own page (or the giving page it points
// donors to), where they take the donation. A nonprofit with no logo file in public/logos shows a tile with its first letter.
//
// Not listed yet: Marillac Place, Mount Forest Community Pantry, The Food Bank of Waterloo Region, The Working Centre (fewer
// than two meetings), and Reception House (two meetings, but get their OK before naming them). Their logos are already in
// public/logos. When a nonprofit is added here, also update `piloting` in siteStats.ts.

export type Spotlight = {
  name: string;
  /** Where they are */
  where: string;
  /** Their logo (a file in public/logos). Without one, a tile with the first letter is shown. */
  logo?: string;
  /** One sentence about what they do, for the moving strip */
  does: string;
  /** A few numbers, each with a short label */
  stats: { n: string; label: string }[];
  /** For the Give section: a fuller, natural description of how they help and who */
  detail?: string;
  /** For the Give section: where the Give button goes, and a short note about it */
  url?: string;
  giveNote?: string;
};

/** The nonprofits that have a giving page, for the Give section. */
export type Giver = Spotlight & { url: string; detail: string; giveNote: string };

/**
 * The nonprofits, in the order they appear. Descriptions come from their own websites and local news (checked November
 * 2026). The numbers are the ones each nonprofit or the news has published.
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
      "Mamas for Mamas helps parents and caregivers who are struggling with poverty, giving families the baby gear and everyday basics they can't afford.",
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
      'Kinbridge is a community association in south Galt that offers programs and support for neighbours of every age, with a special focus on newcomers and refugees.',
    url: 'https://www.canadahelps.org/en/charities/kinbridge-community-association/',
    giveNote: 'Donate through CanadaHelps',
  },
  {
    name: 'Food4Kids Waterloo Region',
    where: 'Waterloo Region',
    logo: '/logos/food4kids-wr.png',
    does: 'Sends weekend and school-break food packs home with children in food-insecure families.',
    stats: [{ n: '1,500', label: 'children get weekly food packs' }],
    detail:
      "Food4Kids Waterloo Region puts food in the backpacks of children whose families struggle to afford enough, so they don't go hungry over weekends and school breaks.",
    url: 'https://www.canadahelps.org/en/charities/Food4Kids-Waterloo-Region',
    giveNote: 'Donate through CanadaHelps',
  },
  {
    name: 'oneROOF Youth Services',
    where: 'Kitchener',
    logo: '/logos/oneroof.png',
    does: 'Offers shelter, resources and community support to young people experiencing homelessness.',
    stats: [{ n: '15,000+', label: 'meals a year from its kitchen' }],
    detail:
      'oneROOF supports young people aged 12 to 25 who are experiencing homelessness or at risk of it, offering a safe place to stay along with the support and community they need to move forward.',
    url: 'https://www.oneroof.org/ways-to-donate',
    giveNote: 'See ways to give on oneroof.org',
  },
  {
    name: 'FACS Foundation',
    where: 'Waterloo Region',
    logo: '/logos/facs-foundation.png',
    does: 'Supports families and communities in Waterloo Region through donations and events.',
    stats: [{ n: 'Since 1991', label: 'supporting local children and families' }],
    detail:
      'FACS Foundation supports families across Waterloo Region, and its work promotes resilience, equity and early support for children and youth.',
    url: 'https://www.facsfoundation.org/donatenow',
    giveNote: 'Donate on facsfoundation.org',
  },
  {
    name: 'Hope House Guelph',
    where: 'Guelph',
    logo: '/logos/hope-house-guelph.webp',
    does: 'A community food centre with a food market, meals, a clothing market and programs for neighbours.',
    stats: [{ n: '963', label: 'new households joined in 2024-25' }],
    detail:
      'Hope House Guelph is a community food centre that helps people in the city get good food and clothing, and brings neighbours together through programs and meals.',
    url: 'https://www.canadahelps.org/en/charities/hope-house-guelph',
    giveNote: 'Donate through CanadaHelps',
  },
  {
    name: 'KW & SP Humane Society',
    where: 'Kitchener-Waterloo, Stratford and Perth',
    logo: '/logos/kwsp-humane-society.png',
    does: 'Cares for animals in need and finds them homes, with foster, wish list and community programs.',
    stats: [{ n: '2,300+', label: 'animals taken in during 2022' }],
    detail:
      'The Humane Society cares for animals in need across Kitchener-Waterloo, Stratford and Perth County. You can give money, or donate items from its wish list.',
    url: 'https://kwsphumane.ca/donate',
    giveNote: 'Donate on kwsphumane.ca',
  },
  {
    name: 'Cambridge Food Bank',
    where: 'Cambridge',
    logo: '/logos/cambridge-food-bank.png',
    does: 'Gives out emergency food hampers and runs a mobile food market, a community pantry and wellness programs.',
    stats: [
      { n: '2,000', label: 'emergency food hampers a month, on average' },
      { n: '18,000+', label: 'people served by its mobile food market' },
    ],
    detail:
      'The Cambridge Food Bank gives neighbours in Cambridge and North Dumfries food when they need it, and builds health and belonging through food, education and advocacy.',
    url: 'https://cambridgefoodbank.org/donate-funds/',
    giveNote: 'Donate on cambridgefoodbank.org',
  },
  {
    name: 'Habitat for Humanity Waterloo Region',
    where: 'Waterloo and Cambridge',
    logo: '/logos/habitat-restore.svg',
    does: 'Helps families become homeowners, and runs ReStore shops that resell donated furniture, appliances and building materials.',
    stats: [
      { n: 'Since 1988', label: 'partnering with families on affordable housing' },
      { n: '2', label: 'ReStores, in Waterloo and Cambridge' },
    ],
    detail:
      'Habitat for Humanity Waterloo Region partners with families who need decent, affordable housing, and its ReStores raise money for that work. You can give money, or donate items to a ReStore.',
    url: 'https://www.habitatwr.ca/site/ways-to-give-habitat-for-humanity-waterloo-region',
    giveNote: 'See ways to give on habitatwr.ca',
  },
];

/** The moving strip: the same nonprofits, without their giving pages. */
export const spotlight: Spotlight[] = giving.map(({ url: _url, detail: _detail, giveNote: _giveNote, ...s }) => s);
