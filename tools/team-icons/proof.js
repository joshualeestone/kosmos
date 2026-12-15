'use strict';
/* A plain proof sheet of one set, for looking at while drawing: large, then badge size.
   NODE_PATH=<playwright> node proof.js <set file> <out.png> */
const path = require('node:path');
const pw = require('playwright');
const { draw } = require('./draw.js');
const [file, out] = process.argv.slice(2);
const set = require(path.resolve(file));
const keys = Object.keys(set);
const html = `<!doctype html><style>body{margin:0;padding:20px;width:1120px;font:12px -apple-system,sans-serif;background:#faf8f4}.g{display:grid;grid-template-columns:repeat(8,1fr);gap:14px 8px}
  .c{text-align:center}.c svg{width:116px;height:116px}.s{margin-top:18px;display:flex;flex-wrap:wrap;gap:10px}.s svg{width:24px;height:24px}</style>
  <div class="g">${keys.map((k) => `<div class="c">${draw(k, set[k])}<div>${k.slice(0, 22)}</div></div>`).join('')}</div><div class="s">${keys.map((k) => draw(k + '-s', set[k])).join('')}</div>`;
(async () => {
  const b = await pw.chromium.launch();
  const p = await b.newPage({ viewport: { width: 1160, height: 300 }, deviceScaleFactor: 2 });
  await p.setContent(html);
  await p.screenshot({ path: out, fullPage: true });
  await b.close();
})();
