'use strict';
/* kosmos#11192: turns the drawings into what ships: web/market-art/<team>-icon.webp, and the page's TEAM_ICONS table (which
   teams have a drawn icon, and the colour their project wears, taken from the icon's own ground).
   Run after changing a drawing:  NODE_PATH=<playwright> node tools/team-icons/build.js
   Only the table:                node tools/team-icons/build.js --table */
const fs = require('node:fs');
const path = require('node:path');
const all = require('./all.js');
const WEB = path.join(__dirname, '..', '..', 'web');
const keys = Object.keys(all).sort();

/* The ground's hue, at the middle lightness the other teams' colours have, so it shows on a light page and a dark one. */
function tone(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const s = Math.min(0.62, d ? d / (1 - Math.abs(2 * l - 1)) : 0);
  const L = 0.42;
  const a = s * Math.min(L, 1 - L);
  const at = (n) => { const k = (n + h * 2) % 12; return Math.round(255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return '#' + at(0) + at(8) + at(4);
}
function table() {
  const rows = [];
  for (let i = 0; i < keys.length; i += 3) rows.push('  ' + keys.slice(i, i + 3).map((k) => `'${k}': '${tone(all[k][0])}'`).join(', ') + ',');
  return 'const TEAM_ICONS = {\n' + rows.join('\n') + '\n};';
}
module.exports = { keys, table };

if (require.main === module) (async () => {
  const page = path.join(WEB, 'index.html');
  const was = fs.readFileSync(page, 'utf8');
  if ((was.match(/const TEAM_ICONS = \{\n[\s\S]*?\n\};/g) || []).length !== 1) throw new Error('TEAM_ICONS is not in the page exactly once');
  fs.writeFileSync(page, was.replace(/const TEAM_ICONS = \{\n[\s\S]*?\n\};/, () => table()));
  if (process.argv.includes('--table')) return;
  const { draw } = require('./draw.js');
  const b = await require('playwright').chromium.launch();
  const p = await b.newPage();
  for (const k of keys) {
    const url = await p.evaluate(async (svg) => {
      const im = new Image();
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', '<svg width="256" height="256" '));
      await im.decode();
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      c.getContext('2d').drawImage(im, 0, 0, 256, 256);
      return c.toDataURL('image/webp', 0.92);
    }, draw(k, all[k]));
    if (!url.startsWith('data:image/webp;base64,')) throw new Error('no WebP for ' + k);
    fs.writeFileSync(path.join(WEB, 'market-art', k + '-icon.webp'), Buffer.from(url.split(',')[1], 'base64'));
  }
  await b.close();
  console.log(keys.length + ' icons written');
})().catch((e) => { console.error(e); process.exit(1); });
