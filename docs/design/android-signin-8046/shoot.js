// kosmos#8046: photographs each mock frame in mocks.html into shots/<screen>--<light|dark>.png.
// Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node <this dir>/shoot.js
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

(async () => {
  const dir = __dirname;
  const out = path.join(dir, 'shots');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 });
  await page.goto('file://' + path.join(dir, 'mocks.html'));
  const ids = await page.$$eval('section.frame', (els) => els.map((el) => el.id));
  for (const id of ids) {
    await page.locator('[id="' + id + '"]').screenshot({ path: path.join(out, id + '.png') });
  }
  await browser.close();
  console.log('shots: ' + ids.length);
})().catch((err) => { console.error(err); process.exit(1); });
