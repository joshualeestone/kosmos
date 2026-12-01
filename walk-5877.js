// kosmos#5877 walk (never merge): first run on a served Linux board, screen by screen, and Settings > Computer.
const { chromium } = require('playwright'); const fs = require('fs');
const MAC = /\b(Mac|macOS|Dock|Applications folder|Finder|System Settings|Lock Screen|menu bar|this Mac|Battery on a laptop|App Background)\b/;
(async () => {
  fs.mkdirSync('shots', { recursive: true });
  const b = await chromium.launch(); let bad = 0;
  for (const [name, vp] of [['desktop', { width: 1280, height: 860 }], ['phone', { width: 390, height: 844 }]]) {
    const c = await b.newContext({ viewport: vp }); const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto('http://127.0.0.1:16180/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(8000);
    console.log('W ' + name + ' platform=' + await p.evaluate(() => JSON.stringify({ on: typeof onLinux === 'function' ? onLinux() : 'none', seq: typeof frStepSequence === 'function' ? frStepSequence() : 'none', shown: !!document.querySelector('#firstrun:not([hidden])') })));
    const seen = [];
    for (let i = 0; i < 14; i++) {
      const s = await p.evaluate(() => { const f = document.getElementById('firstrun'); if (!f || f.hidden) return null;
        const pane = [...f.querySelectorAll('.fr-pane')].find((x) => !x.hidden); const n = document.getElementById('fr-next');
        return { pane: pane && pane.id, text: f.innerText, next: n && !n.hidden ? n.innerText + (n.disabled ? ' (disabled)' : '') : 'none' }; });
      if (!s) { console.log('W ' + name + ' first run is closed'); break; }
      const hit = s.text.split('\n').filter((l) => MAC.test(l)); if (hit.length) bad++;
      console.log('W ' + name + ' ' + s.pane + ' next=' + s.next + ' MACWORDS=' + JSON.stringify(hit)); console.log('T ' + name + ' ' + s.pane + ' ' + JSON.stringify(s.text.replace(/\s+/g, ' ').slice(0, 900)));
      await p.screenshot({ path: 'shots/' + name + '-' + i + '-' + s.pane + '.png' });
      if (seen.filter((x) => x === s.pane).length > 1) { console.log('W ' + name + ' stuck on ' + s.pane); break; } seen.push(s.pane);
      const n = p.locator('#fr-next'); if (!(await n.isVisible()) || await n.isDisabled()) { console.log('W ' + name + ' Next is ' + s.next + ', forcing the next step by frGo'); await p.evaluate(() => { const q = frStepSequence(); const f = [...document.querySelectorAll('#firstrun .fr-pane')].find((x) => !x.hidden); const at = q.indexOf(Number(f.id.slice(8))); if (at >= 0 && q[at + 1]) frGo(q[at + 1]); }); }
      else await n.click().catch((e) => console.log('W click ' + e.message.slice(0, 80)));
      await p.waitForTimeout(2500);
    }
    console.log('W ' + name + ' order=' + seen.join(','));
    if (name === 'desktop') {
      const m = await p.evaluate(async () => { const r = await fetch('/api/machine'); return r.status + ' ' + (await r.text()).slice(0, 4000); }); console.log('M ' + m.replace(/\n/g, ' '));
    }
    console.log('W ' + name + ' page errors ' + errs.length + ' ' + errs.slice(0, 2).join(' | ')); await c.close();
  }
  await b.close(); console.log('W steps with Mac words: ' + bad);
})().catch((e) => { console.log('W FAILED ' + e.stack); process.exit(1); });
