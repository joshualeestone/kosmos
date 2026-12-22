'use strict';
// Browser-check-surface: frConnectStart frClaudeConfirmOpen frConnectStartConfirmed acct-add acct-add-confirm acctAddStart onCloudMachine
/**
 * kosmos#11098 item (3): a Kosmos+ Cloud computer does not ask "we need to install Claude Code first". Pressing Connect
 * on Claude (first run) and "Start the sign-in" (Settings, Accounts) go straight to the sign-in there.
 * CONTROL: the same page stamped as a Mac asks at both, so the cloud stamp is what skips the question.
 * HERMETIC: loads web/index.html over file://, no board. The page's own entries run; the two workers that would POST
 * (frConnectStartConfirmed, acctAddStart) are replaced by recorders, and /api/first-run is answered with an install
 * pending (willInstall true), so nothing is downloaded and nothing is sent.
 *
 *   NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-cloud-claude-11098.js
 */
const nodePath = require('path');
const { chromium } = require('playwright');

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

async function arm(browser, cloud) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.setInterval = () => 0; });
  await page.goto('file://' + PAGE);
  const got = await page.evaluate(async (cloud) => {
    let m = document.querySelector('meta[name="kosmos-cloud-machine"]');
    if (!m) { m = document.createElement('meta'); m.setAttribute('name', 'kosmos-cloud-machine'); document.head.appendChild(m); }
    m.setAttribute('content', cloud ? '1' : '0');
    if (typeof onCloudMachine !== 'function' || onCloudMachine() !== cloud) return { error: 'the page did not read the cloud meta as set' };
    if (typeof frConnectStart !== 'function' || typeof FR === 'undefined') return { error: 'frConnectStart / FR missing' };
    const seen = [];
    // The page's top-level functions are globals, so these replace what the entries call by name.
    window.frClaudeConfirmOpen = () => { seen.push('first-run asked'); };
    window.frConnectStartConfirmed = (confirmed) => { seen.push('first-run started confirmed=' + confirmed); };
    window.acctAddStart = (confirmed) => { seen.push('accounts started confirmed=' + confirmed); };
    // FR is the page's first-run record (null until /api/first-run answers, which over file:// never comes).
    if (!FR) FR = {};
    FR.connect = Object.assign({}, FR.connect || {}, { willInstall: true });
    await frConnectStart({});
    // Settings, Accounts: its click reads /api/first-run first, answered here with an install pending.
    const realFetch = window.fetch;
    window.fetch = async (u, o) => (String(u).includes('/api/first-run')
      ? new Response(JSON.stringify({ connect: { willInstall: true } }), { headers: { 'content-type': 'application/json' } })
      : realFetch(u, o));
    const btn = document.getElementById('acct-add');
    const box = document.getElementById('acct-add-confirm');
    if (!btn || !box) return { error: 'acct-add or its confirm is missing' };
    box.hidden = true;
    btn.disabled = false;
    btn.click();
    for (let i = 0; i < 50 && btn.disabled && box.hidden && !seen.some((s) => s.startsWith('accounts')); i++) await new Promise((r) => setTimeout(r, 20));
    return { seen, acctAsked: !box.hidden };
  }, cloud);
  got.errors = errors;
  await page.close();
  return got;
}

(async () => {
  const browser = await chromium.launch();
  const c = await arm(browser, true);
  const k = await arm(browser, false);
  if (c.error || k.error) {
    check('the arms ran', false, c.error || k.error);
  } else {
    check('cloud: first-run Connect goes straight to the sign-in, unconfirmed', JSON.stringify(c.seen.filter((s) => s.startsWith('first-run'))) === JSON.stringify(['first-run started confirmed=false']), JSON.stringify(c.seen));
    check('CONTROL mac: first-run Connect asks first and starts nothing', JSON.stringify(k.seen.filter((s) => s.startsWith('first-run'))) === JSON.stringify(['first-run asked']), JSON.stringify(k.seen));
    check('cloud: Accounts "Start the sign-in" starts it without the question', !c.acctAsked && c.seen.includes('accounts started confirmed=false'), JSON.stringify([c.acctAsked, c.seen]));
    check('CONTROL mac: Accounts shows the question and starts nothing', k.acctAsked && !k.seen.some((s) => s.startsWith('accounts')), JSON.stringify([k.acctAsked, k.seen]));
    check('no page errors', c.errors.length === 0 && k.errors.length === 0, c.errors.concat(k.errors).join(' | '));
  }
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
