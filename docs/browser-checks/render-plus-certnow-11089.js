// Browser-check-surface: plus-certnow plus-certnow-btn plus-certnow-said plus-status
// (#2518) the tokens this check asserts: Try again now in the Plus screen, for a computer waiting for its first certificate.
/* kosmos#11089: the tunnel's wait for a first certificate grows to 4 hours (kosmos-relay#989). The Plus screen shows that
 * wait in plain words and a Try again now button, which asks at once and shows the answer.
 *
 * 🔑 WHAT ONLY A BROWSER CAN SAY: that the button really shows, under the status line, at desktop and phone width, that a
 * press reaches the route and its answer is said beside it, and that the good news stays on screen across repaints
 * (this check calls paintPlus itself) until the computer is connected.
 * CONTROLS: an ordinary failure (no firstCert) shows no button; connected shows neither the button nor the answer.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-plus-certnow-11089.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-certnow-11089-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-certnow-workers-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-certnow-projects-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-certnow-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-certnow-config-'));
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-plus-certnow-11089: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');

const fail = [];
function chk(ok, label, extra) { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fail.push(label); }
const LINE = "this computer has no certificate yet: this computer's certificate was asked for 120s ago; asking again in 480s";
const WORDS = 'This computer is waiting for its certificate. Kosmos asks for it again on its own in about 8 minutes.';
const remote = (status) => ({ configured: true, on: true, ok: true, enrolled: true, email: 'you@example.com', status });
const WAITING = remote({ state: 'restarting', address: null, because: LINE, firstCert: { nextInSecs: 480, refusal: null, words: WORDS } });
const OTHER = remote({ state: 'restarting', address: null, because: 'relay refused the tunnel: bad ticket' });
const UP = remote({ state: 'up', address: 'you1021.kosmosplus.com', because: null });
const ARRIVED_WORDS = 'This computer has its certificate. It connects within two minutes.';
const ARRIVED = remote({ state: 'restarting', address: null, because: LINE, certArrived: { words: ARRIVED_WORDS } });
const REFUSED = 'Kosmos+ said: the certificate limit clears on its own, in about 5 hours.';
const GOT = 'Your certificate is here. This computer connects within two minutes.';

(async () => {
  fleet.install([fleet.agent('april', { state: 'idle', displayName: 'April', role: 'a researcher' })]);
  const server = await srv.start(0);
  const BASE = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const W of [1400, 390]) {
      const page = await browser.newPage({ viewport: { width: W, height: W > 800 ? 950 : 844 } });
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const json = (o, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(o) });
      const cur = { remote: WAITING, answer: { status: 400, body: { error: 'x', words: REFUSED } } };
      let presses = 0;
      await page.route('**/api/remote', (route, req) => route.fulfill(json(req.method() === 'GET' ? cur.remote : { ok: true })));
      await page.route('**/api/remote/cert-now', (route) => { presses += 1; route.fulfill(json(cur.answer.body, cur.answer.status)); });
      const paint = async () => { await page.evaluate(async () => { await paintPlus(); }); await page.waitForTimeout(150); };
      const read = () => page.evaluate(() => {
        const vis = (id) => { const e = document.getElementById(id); return !!(e && !e.hidden && e.getBoundingClientRect().height > 0); };
        const t = (id) => { const e = document.getElementById(id); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; };
        return { box: vis('plus-certnow'), btn: vis('plus-certnow-btn'), said: t('plus-certnow-said'), status: t('plus-status') };
      });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      await page.evaluate(() => showTab('settings'));
      await page.evaluate(() => { const b = document.querySelector('#s-nav button[data-go="plus"]'); if (b) b.click(); });
      await page.waitForSelector('#plus-flow', { state: 'visible', timeout: 5000 });

      await paint();
      const wait = await read();
      chk(wait.box && wait.btn, '[' + W + '] waiting for a first certificate: Try again now shows', JSON.stringify(wait));
      chk(wait.status === WORDS, '[' + W + '] the status line says the wait in plain words, not the tunnel\'s line', wait.status);

      await page.click('#plus-certnow-btn');
      await page.waitForTimeout(400);
      const refused = await read();
      chk(presses === 1, '[' + W + '] the press reached /api/remote/cert-now once', String(presses));
      chk(refused.said === REFUSED && refused.btn, '[' + W + '] a refused try says Kosmos+\'s words, and the button stays', JSON.stringify(refused));

      cur.answer = { status: 200, body: { ok: true, words: GOT } };
      await page.click('#plus-certnow-btn');
      await page.waitForTimeout(400);
      cur.remote = OTHER;   // the next poll: the wait may be gone from the status before the tunnel is up
      await paint();
      const got = await read();
      chk(got.said === GOT && got.box && !got.btn, '[' + W + '] a fetched certificate keeps its line across a poll, without the button', JSON.stringify(got));

      cur.remote = ARRIVED;   // the real next status: the certificate is on disk, the tunnel's old line still there
      await paint();
      const arrived = await read();
      chk(!arrived.box && arrived.status === ARRIVED_WORDS, '[' + W + '] once the status says the certificate came, the status line says it, once, and the box steps aside', JSON.stringify(arrived));

      cur.remote = UP;
      await paint();
      const up = await read();
      chk(!up.box && !up.btn, '[' + W + '] CONTROL: connected, the block goes', JSON.stringify(up));

      cur.remote = OTHER;
      await paint();
      const other = await read();
      chk(!other.box && !other.btn, '[' + W + '] CONTROL: an ordinary failure shows no Try again now', JSON.stringify(other));
      chk(/^Relay refused the tunnel: bad ticket\.?$/.test(other.status), '[' + W + '] CONTROL: and its status line is the tunnel\'s sentence as before', other.status);

      chk(errs.length === 0, '[' + W + '] no page errors', errs.join(' | '));
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall plus-certnow checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
