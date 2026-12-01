// kosmos#5877 walk (never merge): first run on a served Linux board, screen by screen, and Settings > Computer.
const { chromium } = require('playwright'); const fs = require('fs');
const cp = require('child_process');
// The address a person's browser is handed, through the CLI's own seam (KOSMOS_OPEN_BIN); used, never printed.
function openUrl() { const out = process.env.RUNNER_TEMP + '/open-url'; fs.rmSync(out, { force: true }); fs.writeFileSync('opener.sh', '#!/bin/sh\numask 077\nprintf %s "$1" > ' + JSON.stringify(out) + '\n', { mode: 0o755 });
  cp.execFileSync(process.env.HOME + '/.local/share/kosmos/bin/kosmos', ['open'], { env: { ...process.env, KOSMOS_OPEN_BIN: process.cwd() + '/opener.sh', KOSMOS_NO_OPEN: '' }, stdio: 'ignore' });
  const u = fs.readFileSync(out, 'utf8'); fs.rmSync(out, { force: true }); return u; }
const MAC = /\b(Mac|macOS|Dock|Applications folder|Finder|System Settings|Lock Screen|menu bar|this Mac|Battery on a laptop|App Background)\b/;
(async () => {
  fs.mkdirSync('shots', { recursive: true });
  const b = await chromium.launch(); let bad = 0;
  for (const [name, vp] of [['desktop', { width: 1280, height: 860 }], ['phone', { width: 390, height: 844 }]]) {
    const c = await b.newContext({ viewport: vp }); const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(openUrl(), { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(8000);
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
  // kosmos#8219: a kosmosplus.com link pasted in a room draws its picture (desktop and phone widths).
  for (const [name, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const p = await b.newPage({ viewport: vp }); await p.goto(openUrl(), { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(6000);
    const made = await p.evaluate(async (nm) => { await fetch('/api/first-run/complete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const h = { 'content-type': 'application/json' }; const r = await fetch('/api/projects', { method: 'POST', headers: h, body: JSON.stringify({ name: 'Links ' + nm }) }); const id = r.ok ? (await r.json()).project.id : null; if (!id) return { error: 'project ' + r.status };
      const out = []; for (const text of ['See https://kosmosplus.com/', 'And https://kosmosplus.com/enterprise']) { const q = await fetch('/api/project/' + id + '/room', { method: 'POST', headers: h, body: JSON.stringify({ text }) }); out.push(q.status + ' ' + (await q.text()).slice(0, 120)); } return { id, out }; }, name);
    console.log('L ' + name + ' ' + JSON.stringify(made)); await p.goto('http://127.0.0.1:16180/', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(6000);
    await p.evaluate(() => { const f = document.getElementById('firstrun'); if (f && !f.hidden && typeof frFinish === 'function') frFinish(); }).catch(() => {});
    await p.click('[data-tab="projects"]').catch((e) => console.log('L tab ' + e.message.slice(0, 90))); await p.waitForTimeout(1500);
    await p.locator('#pj-list').getByText('Links ' + name, { exact: true }).first().click().catch((e) => console.log('L open ' + e.message.slice(0, 90)));
    await p.waitForTimeout(12000);
    console.log('L ' + name + ' cards ' + JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('a.lpv')].map((x) => { const i = x.querySelector('.lpv-img img'); return { url: x.href, title: (x.querySelector('.lpv-title') || {}).innerText, img: !!i, natural: i ? i.naturalWidth + 'x' + i.naturalHeight : null, box: i ? Math.round(i.getBoundingClientRect().width) + 'x' + Math.round(i.getBoundingClientRect().height) : null }; })))); await p.screenshot({ path: 'shots/links-' + name + '.png' }); await p.close();
  }
  await b.close(); console.log('W steps with Mac words: ' + bad);
})().catch((e) => { console.log('W FAILED ' + e.stack); process.exit(1); });
