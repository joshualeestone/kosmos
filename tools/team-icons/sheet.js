'use strict';
/* The picture for Josh: today, then the new icons beside existing ones, at shelf size and at badge size, light and dark.
   NODE_PATH=<playwright> node sheet.js <market-art folder> <out folder> */
const fs = require('node:fs');
const path = require('node:path');
const pw = require('playwright');
const { draw } = require('./draw.js');
const first = require('./icons.js');
const icons = { svg: (k) => draw(k, first[k]) };
const [art, out] = process.argv.slice(2);
const NAMES = { marketing: 'Marketing', sales: 'Sales', support: 'Support', accounting: 'Accounting', website: 'Website', home: 'Home', hr: 'People and HR', ecommerce: 'Online store',
  'wedding-planning': 'Wedding planning', 'meal-planning': 'Meal planning', 'learning-and-tutoring': 'Learning', finance: 'Finance' };
const OLD = { 'help-desk': 'Help Desk', 'support-inbox': 'Support Inbox', 'month-end-close': 'Month-End Close', 'expense-review': 'Expense Review', 'family-budget': 'Family Budget', 'new-hire-onboarding': 'New Hire Onboarding' };
const old = (k) => `<img src="data:image/webp;base64,${fs.readFileSync(path.join(art, k + '-icon.webp')).toString('base64')}" alt="">`;
const cell = (pic, name) => `<div class="c"><span class="i">${pic}</span><b>${name}</b></div>`;
const html = (dark) => `<!doctype html><style>
  body { margin: 0; padding: 36px 40px; width: 1200px; box-sizing: border-box; font: 15px -apple-system, system-ui, sans-serif; background: ${dark ? '#0d0e10' : '#faf8f4'}; color: ${dark ? '#f1efe9' : '#1d1c19'}; }
  h2 { font-size: 19px; margin: 30px 0 14px; } h2:first-child { margin-top: 0; }
  .g { display: grid; grid-template-columns: repeat(6, 1fr); gap: 22px 12px; } .c { text-align: center; } .c b { display: block; margin-top: 9px; font-weight: 600; font-size: 14px; }
  .i svg, .i img { width: 112px; height: 112px; border-radius: 25px; display: inline-block; object-fit: cover; }
  .s { display: flex; gap: 16px; } .s svg, .s img { width: 24px; height: 24px; border-radius: 6px; object-fit: cover; }
</style><h2>New: the first twelve</h2><div class="g">${Object.keys(NAMES).map((k) => cell(icons.svg(k), NAMES[k])).join('')}</div>
<h2>Already in the store, for comparison</h2><div class="g">${Object.keys(OLD).map((k) => cell(old(k), OLD[k])).join('')}</div>
<h2>At badge size, as on an agent's picture</h2><div class="s">${Object.keys(NAMES).map((k) => icons.svg(k)).join('')}${Object.keys(OLD).map(old).join('')}</div>`;
(async () => {
  const b = await pw.chromium.launch();
  for (const dark of [false, true]) {
    const p = await b.newPage({ viewport: { width: 1200, height: 600 }, deviceScaleFactor: 2 });
    await p.setContent(html(dark));
    await p.screenshot({ path: path.join(out, `first-twelve--${dark ? 'dark' : 'light'}.png`), fullPage: true });
  }
  await b.close();
})();
