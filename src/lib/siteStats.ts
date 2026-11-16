// Numbers and facts shown on the public home page. Edit them here; nothing on the page reads the database.
//
// Only put figures in here that you can stand behind on the day the site goes public.
// Where each one comes from:
//   interviewed, piloting   the nonprofits you interviewed, and how many of them agreed to pilot (your resume says 7)
//   goodsMoved              the two donation drives (resume: $50,000 in goods)
//   records, stockLoadSeconds   docs/scale-benchmark.sql: 90,000 extra records, stock list after tuning
//   feedbackRounds          the "Pilot feedback round N" database migrations (rounds 1 to 6 so far)
//   passwords               sign-in is a code sent by email

export const siteStats = {
  interviewed: 7,
  piloting: 7,
  goodsMoved: 50000,
  records: 90000,
  stockLoadSeconds: 0.22,
  feedbackRounds: 6,
  passwords: 0,
  // What the pilot nonprofits are counting and tracking, in plain words.
  tracked: ['Donations received', 'Items given out', 'Stock levels', 'Drives and pledges', 'Supporters', 'Estimated value'],
  // The kinds of nonprofits using it.
  serves: 'food banks, family support programs and community resource centres',
};
