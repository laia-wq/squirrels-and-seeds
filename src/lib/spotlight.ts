// Two lists for the public home page:
//
//   `giving`     the "Give" section: real nonprofits and where to donate to them. The section's text says only that
//                Laia has been working with them (not that they use the tool), so it stays true before they start.
//   `spotlight`  the moving strip: every nonprofit in `giving`, plus the ones that have no giving page listed yet.
//
// Money never passes through this site: each Give card links to the nonprofit's own page (or the giving page it points
// donors to), where they take the donation. Only list a nonprofit here once it is happy to be listed. A nonprofit with no
// logo file in public/logos shows a tile with its first letter.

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
 * The nonprofits in the Give section, in the order they appear. Descriptions come from their own websites and local
 * news (checked November 2026). The "using it" numbers on each entry are Laia's and are not shown on the Give cards.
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
    name: 'Reception House Waterloo Region',
    where: 'Waterloo Region',
    logo: '/logos/reception-house.png',
    does: 'Welcomes and supports refugees and newcomers with settlement and housing services.',
    stats: [{ n: 'Since 1987', label: 'welcoming refugees and newcomers' }],
    detail:
      'Reception House has welcomed refugees and newcomers to Waterloo Region since 1987, helping them settle in and build a stable life here.',
    url: 'https://receptionhouse.ca/donate-in-kind-items/',
    giveNote: 'Donate on receptionhouse.ca',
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
    name: 'Marillac Place',
    where: 'Kitchener',
    logo: '/logos/marillac-place.png',
    does: 'Gives pregnant women and mothers with young children a transitional home and support.',
    stats: [{ n: '10', label: 'women housed at a time, with their babies' }],
    detail:
      'Marillac Place is a transitional shelter for women aged 16 and up who are pregnant, have a child up to two years old in their care, or are working to regain care of their child.',
    url: 'https://marillacplace.ca/donate/',
    giveNote: 'Donate on marillacplace.ca',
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
    name: 'Mount Forest Community Pantry',
    where: 'Mount Forest',
    logo: '/logos/mount-forest-pantry.png',
    does: 'A volunteer-run pantry that gives groceries to neighbours in Mount Forest and the area.',
    stats: [
      { n: '2,784', label: 'neighbours helped in 2025' },
      { n: '1,000+', label: 'of them children' },
    ],
    detail:
      'The Mount Forest Community Pantry is run entirely by volunteers. It relies on food drives, local businesses and neighbours to keep groceries on the shelves.',
    url: 'https://www.canadahelps.org/en/charities/the-community-pantry/',
    giveNote: 'Donate through CanadaHelps',
  },
  {
    name: 'The Food Bank of Waterloo Region',
    where: 'Waterloo Region',
    logo: '/logos/food-bank-waterloo-region.png',
    does: 'Collects and shares food with neighbours and community programs across the region.',
    stats: [{ n: '622,000', label: 'food hamper visits in 2024-25' }],
    detail:
      'The Food Bank of Waterloo Region collects, stores and shares food with the agencies and programs that feed people across the region. Each dollar given provides two meals.',
    url: 'https://www.thefoodbank.ca/ways-to-give/',
    giveNote: 'See ways to give on thefoodbank.ca',
  },
  {
    name: 'Guelph Food Bank',
    where: 'Guelph',
    logo: '/logos/guelph-food-bank.png',
    does: 'Provides emergency food support to people in Guelph.',
    stats: [{ n: '4,000+', label: 'people a month' }],
    detail:
      'Guelph Food Bank has helped people in the city who need food for over 30 years. It relies on community partners, sponsors and neighbours to keep its shelves stocked.',
    url: 'https://guelphfoodbank.ca/how-you-can-help',
    giveNote: 'Donate on guelphfoodbank.ca',
  },
];

/**
 * Nonprofits for the strip that are not in the Give section yet, because a giving page has not been checked. Add each one
 * to `giving` above, with its giving page, to move it there.
 */
const stripOnly: Spotlight[] = [
  {
    name: 'Cambridge Food Bank',
    where: 'Cambridge',
    logo: '/logos/cambridge-food-bank.png',
    does: 'Supplies food to people and community programs across Cambridge and North Dumfries.',
    stats: [{ n: '2,000', label: 'households a month' }],
  },
  {
    name: 'Habitat for Humanity ReStore',
    where: 'Waterloo Region',
    logo: '/logos/habitat-restore.svg',
    does: 'Resells donated furniture, appliances and building materials to fund affordable homes.',
    stats: [{ n: '2', label: 'stores, in Waterloo and Cambridge' }],
  },
  {
    name: 'The Working Centre',
    where: 'Kitchener',
    logo: '/logos/working-centre.png',
    does: 'Runs community programs in downtown Kitchener, including St. John’s Kitchen and computer recycling.',
    stats: [{ n: '400+', label: 'people supported daily at St. John’s Kitchen' }],
  },
];

/** The moving strip: the nonprofits using it, or that Laia is working with to start. */
export const spotlight: Spotlight[] = [...giving, ...stripOnly].map(({ url: _url, detail: _detail, giveNote: _giveNote, ...s }) => s);
