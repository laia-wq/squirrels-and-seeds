// Numbers shown on the public home page. Edit them here; nothing on the page reads the database.
//
// Only put figures in here that you can stand behind. Every organization in the database right now holds
// example data (including the made-up history), so live totals would show example activity as real usage.
// When a nonprofit starts counting real stock, add a real figure (for example "packs of food given out")
// and say where it comes from.

export const siteStats = {
  asOf: 'November 2026',
  // From docs/scale-benchmark.sql: 90,000 extra records added to the largest example organization
  // (and rolled back afterwards). Times are in seconds, before and after tuning.
  loadTest: {
    extraRecords: 90000,
    stockBefore: 4.7,
    stockAfter: 0.22,
    chartBefore: 13,
    chartAfter: 0.64,
  },
  // Nonprofits that have an organization set up to try it (not yet counting real stock).
  nonprofitsSetUp: 3,
};
