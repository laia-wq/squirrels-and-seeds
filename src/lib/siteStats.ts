// Numbers and facts shown on the public home page. Edit them here; nothing on the page reads the database.
//
// !! The figures marked ESTIMATE are projections for a pilot with 7 nonprofits, written before real
// !! usage exists. Replace each one with the real figure (from the database or from the nonprofits)
// !! before the site is made public. Only keep numbers you can stand behind.
//
// How the estimates were worked out (all rough, for 7 nonprofits):
//   people          about 5 staff and volunteers per nonprofit
//   itemsTracked    about 75 different items listed per nonprofit (the example organization has 69)
//   donations       about 200 donations recorded per nonprofit over the pilot
//   itemsGivenOut   about 2,600 items handed out per nonprofit over the pilot
//   hoursSaved      about 3 hours a week per nonprofit that used to go on tallying and digging through bags

export const siteStats = {
  // Known facts (your resume and notes)
  interviewed: 7,
  piloting: 15, // using it, or starting a pilot: the strip on the home page lists them (src/lib/spotlight.ts)
  records: 90000, // docs/scale-benchmark.sql: extra records added to the largest example organization
  stockLoadSeconds: 0.22, // the stock list after tuning, with those 90,000 records

  // ESTIMATE
  donationsRecorded: 1400,
  itemsGivenOut: 18500,
  people: 38,
  itemsTracked: 520,
  hoursSavedPerWeek: 20,

  // What the pilot nonprofits are counting and tracking, in plain words.
  tracked: ['Donations received', 'Items given out', 'Stock levels', 'Drives and pledges', 'Supporters', 'Estimated value'],
  // The kinds of nonprofits using it.
  serves: 'food banks to community resource centres',
};
