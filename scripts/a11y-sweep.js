// Accessibility sweep. With the dev server running and signed in as an admin, paste this
// whole file into the browser console (or run it with a browser tool). It loads axe-core
// from the dev server, visits every menu screen in light and dark, and prints WCAG 2.0/2.1/2.2
// A and AA violations plus axe best-practice findings. An empty list means axe found nothing;
// it does not replace keyboard and screen-reader testing.
(async () => {
  const src = await (await fetch('/node_modules/axe-core/axe.min.js')).text();
  (0, eval)(src);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
  const nav = (t) => [...document.querySelectorAll('aside .nav')].find((b) => b.textContent.trim() === t)?.click();
  const found = [];
  const names = [...document.querySelectorAll('aside .nav')].map((b) => b.textContent.trim());
  for (const theme of ['light', 'dark']) {
    document.documentElement.dataset.theme = theme;
    for (const name of names) {
      nav(name);
      await sleep(700);
      const res = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
      for (const v of res.violations) {
        found.push({ screen: `${theme}/${name}`, rule: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) });
      }
    }
  }
  delete document.documentElement.dataset.theme;
  console.log(found.length ? found : `No violations on ${names.length * 2} screen views.`);
  return found;
})();
