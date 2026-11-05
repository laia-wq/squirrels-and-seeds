// Builds drafts.html (one-click Gmail drafts) and email-drafts.md from the list below.
// Run: node docs/outreach/build.js
const fs = require('fs');
const path = require('path');
const ME = 'laia.lehmanngimenez@gmail.com';
const SITE = 'squirrels-and-seeds.pages.dev';

const drafts = [
  {
    to: 'Amy, KinBridge',
    note: 'Send first. They agreed to pilot in early November.',
    subject: 'Getting KinBridge set up on the inventory tool',
    body: `Hi Amy,

Thank you again for the time and the kind feedback on the demo. I've made a few more changes since, and it's now ready for you to try with real data.

Because multi-site lookup was the feature your team liked most, you can now see which site has an item and how many, right from the inventory list. We'll start with clothing and household items, as we agreed, and food can come later.

To get you set up, could you send me:
1. The email addresses of the people who will use it first
2. The names of your three sites
3. Which of these times works for a 20-minute call (Eastern Time): Mon Nov 9 between 3:00 and 5:00 PM, or Sun Nov 8 any time. Or suggest another time

I'll create your categories before you log in, so it's ready when you are.

Thanks,
Laia`,
  },
  {
    to: 'Allie, Mamas for Mamas',
    note: 'She wanted to test at the new storefront.',
    subject: 'Inventory tool for the new storefront',
    body: `Hi Allie,

Thanks again for walking me through how Mamas for Mamas works. I've built the first version of the inventory tool, and I think it fits the storefront well.

You asked about diapers and formula, so those now record brand and size (and type and stage for formula). Volunteers can log donations and hand items out from a tablet, and you can check what's in stock without going to the shelves.

If you're still happy to try it, could you send me:
1. The emails of the volunteers who'd use it
2. The diaper brands and sizes you carry most
3. A time for a short call. I am free Tue Nov 10 11:30 AM to 1:00 PM, or Sat Nov 14 10:00 AM to 1:00 PM (Eastern), or suggest another

I'll set up your categories ahead of time.

Thanks,
Laia`,
  },
  {
    to: 'Hillary, Marillac Place',
    note: 'She asked for low-stock flags, value tracking and staff-side entry.',
    subject: 'The inventory tool is ready to try',
    body: `Hi Hillary,

Thank you for your time and your thoughtful answers. I took your list seriously, and the first version is ready to try.

It now has low-stock flags with a number you set for each item, an optional estimated value for donations (visible only to staff), and brand and size for diapers. After each donation you can print a short receipt with a tear-off thank-you slip, or copy a thank-you message. Staff can enter everything from a phone or tablet.

Would you like to try it? If so, could you send me the emails of the staff who would use it, and a time for a 20-minute call? I am free Thu Nov 12 11:30 AM to 1:00 PM, or Fri Nov 13 11:30 AM to 12:30 PM (Eastern). I will set up your categories beforehand.

Thanks,
Laia`,
  },
  {
    to: 'Emma, Humane Society',
    note: 'She was waiting on her manager. Keep this one light.',
    subject: 'Checking in on the donation tool',
    body: `Hi Emma,

I hope the new role is going well. I wanted to check in, since you mentioned your manager might be open to a pilot.

I now have a working version to show. It tracks what's coming in and going out, keeps a donor and drive history, and has a needs list that updates as stock changes, which should help with the many wishlists you mentioned.

If it helps, I'm happy to give your manager a short demo, or send a few screenshots first. Either way, no pressure.

Thanks,
Laia`,
  },
  {
    to: 'Sue, Hope House',
    note: 'Her focus was drive tracking. She also offered an intro to Alex.',
    subject: 'Drive tracking prototype, and an intro to Alex',
    body: `Hi Sue,

Thanks again for talking me through how drives work at Hope House. I've built a first version focused on what you described.

You can record each drive, who organized it, what you hope to collect, and what actually came in, including totals in pounds. It also keeps a history of past drives and donors, so you can see ahead of time who usually gives in April.

I'd love for you to try it with a real drive. Could you also introduce me to Alex, as you offered? I'd like to learn how the food market tracks things.

Thanks,
Laia`,
  },
  {
    to: 'Nadine, food bank',
    note: 'Her pain point was pickup coordination, which is not built yet. This email says so.',
    subject: 'Update on the drive tool, and a question',
    body: `Hi Nadine,

Thank you for explaining how the Food and Fun Drives run. It was a big help.

I've built a first version that tracks drives, what organizers plan to collect, drop-off points, promises, and totals in pounds. I should be honest that scheduling pickups, which you said takes the most time, isn't built yet.

Would it help to see what's there now? If pickup scheduling would be the most useful next step, I'd like to build that around how your team really works. And if you've had a chance to speak with your supervisor about the warehouse connection, I'd be glad to hear what they said.

Thanks,
Laia`,
  },
  {
    to: 'Andrea, OneRoof',
    note: 'She wanted stock visibility, a current needs list and donor history.',
    subject: 'A first version of the donation inventory tool',
    body: `Hi Andrea,

Thank you for taking the time to talk about how donations reach OneRoof. I have a first version ready that tackles the three problems you named.

You can see what's in stock at a glance, keep a needs list that updates as supplies run low, and keep a history of donors and drives, so you can reach out to returning groups before the busy season. Volunteers can record donations on a phone or tablet in a few taps.

Would you like to try it? If so, could you send me the emails of the staff who'd use it first, and any other staff you think I should talk to? I can set it up for you ahead of time.

Thanks,
Laia`,
  },
  {
    to: 'Trevor',
    note: 'He offered feedback. Add a screenshot or two before sending.',
    subject: 'Taking you up on the feedback offer',
    body: `Hi Trevor,

You kindly offered to give me feedback on the tool, and I'd like to take you up on it. You don't need to use it day to day.

It's a simple inventory and donation tracker for small nonprofits. Here is the live version: https://${SITE}. I've attached a few screenshots too, since you'd need a sign-in to log in.

I'm especially curious about three things:
1. What's unclear on first look
2. What you'd expect it to do that it doesn't
3. Anything that would stop a busy volunteer from using it

Even ten minutes of your thoughts would help a lot.

Thanks,
Laia`,
  },
];

const enc = encodeURIComponent;
const gmail = (d) => `https://mail.google.com/mail/?view=cm&fs=1&authuser=${enc(ME)}&su=${enc(d.subject)}&body=${enc(d.body)}`;
const mailto = (d) => `mailto:?subject=${enc(d.subject)}&body=${enc(d.body)}`;
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const cards = drafts
  .map(
    (d) => `<section class="card">
  <h2>${esc(d.to)}</h2>
  <p class="note">${esc(d.note)}</p>
  <p class="subject"><b>Subject:</b> ${esc(d.subject)}</p>
  <pre>${esc(d.body)}</pre>
  <p class="actions"><a class="btn" href="${gmail(d)}" target="_blank" rel="noopener">Open as a Gmail draft</a> <a class="alt" href="${mailto(d)}">Open in my mail app</a></p>
</section>`,
  )
  .join('\n');

fs.writeFileSync(
  path.join(__dirname, 'drafts.html'),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Email drafts</title>
<style>
  body { font: 16px/1.5 Figtree, system-ui, sans-serif; background: #edebe0; color: #1b2a22; margin: 0; padding: 24px; }
  main { max-width: 760px; margin: 0 auto; }
  h1 { font-family: Georgia, serif; }
  .card { background: #f8f6ee; border: 1px solid #d8d6c6; border-radius: 14px; padding: 18px 22px; margin: 18px 0; }
  .card h2 { margin: 0 0 4px; font-family: Georgia, serif; }
  .note { color: #586458; margin: 0 0 10px; font-size: 14px; }
  pre { white-space: pre-wrap; font: inherit; background: #fff; border-radius: 10px; padding: 12px 14px; border: 1px solid #e3e1d3; }
  .btn { display: inline-block; background: #1f3b2d; color: #edebe0; padding: 10px 16px; border-radius: 10px; text-decoration: none; font-weight: 700; }
  .alt { margin-left: 10px; color: #1f3b2d; font-weight: 600; }
</style></head><body><main>
<h1>Email drafts</h1>
<p>Each button opens a draft in your Gmail with the subject and message filled in. Add the recipient's address, read it over, and send. Nothing is sent until you press Send.</p>
${cards}
</main></body></html>`,
);

fs.writeFileSync(
  path.join(__dirname, 'email-drafts.md'),
  drafts.map((d) => `## ${d.to}\n*${d.note}*\n\n**Subject:** ${d.subject}\n\n${d.body}\n`).join('\n---\n\n'),
);
console.log('built', drafts.length, 'drafts');
