'use strict';

/**
 * kosmos#9760: a Bedrock agent's own page, painted by the real painters in web/index.html.
 *
 * The page tests pin these lines by their source text; this runs them. For a Bedrock agent: the model block and the
 * line about changing the model are not shown (one model, already named on the Runs on card), the move line says its
 * earlier AWS Bedrock chat stays behind, an account whose AWS profile is not set up says so instead of asking for
 * a sign-in. A check that could not run at all still says it could not check. Then a Claude agent is painted on the
 * same page as the control: its model block, its restart line and the stock move line come back.
 *
 * WHY A BROWSER, and why a STUBBED fetch + CURRENT, as render-detail-openai-model-2140.js: the painters run against the
 * real #d-* controls on a file:// page, with window.fetch answering /api/accounts, so no board is needed.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-bedrock-agent-9760.js
 *
 * HEADED by default; HEADED=0 on a console-less machine. Asserts rendered DOM.
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-bedrock-agent-9760: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-bedrock-agent-9760: could not start a browser' + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('file://' + PAGE);

  const r = await page.evaluate(async () => {
    for (const f of ['paintModelPicker', 'paintAccountPicker', 'paintProviderPicker']) {
      if (typeof window[f] !== 'function' && typeof eval(f) !== 'function') return { error: f + ' is not a function' };   // eslint-disable-line no-eval
    }
    const settle = () => new Promise((res) => setTimeout(res, 60));
    const panel = document.getElementById('panel-detail'); if (panel) panel.hidden = false;
    const sec = document.getElementById('d-sec-model'); if (sec) sec.hidden = false;
    const shown = (el) => !!el && !el.hidden && el.getClientRects().length > 0 && !el.closest('[hidden]');
    const read = () => {
      const step = document.getElementById('d-model-row') && document.getElementById('d-model-row').closest('.mstep');
      return {
        modelBlock: shown(step),
        restartHint: shown(document.getElementById('d-model-restart-hint')),
        move: (document.getElementById('d-move-hint') || {}).textContent || '',
        msg: (document.getElementById('d-account-msg') || {}).textContent || '',
      };
    };
    const BR_DIR = '/x/.kosmos-bedrock-acme-us-east-1';
    const brRow = (connection) => ({ provider: 'bedrock', dir: BR_DIR, label: 'acme-us-east-1', authMode: 'aws', awsProfile: 'acme', awsRegion: 'us-east-1', awsNamed: true, connection });
    let rows = [];
    window.fetch = async (url) => ({ ok: true, json: async () => (String(url).startsWith('/api/accounts') ? { accounts: rows } : {}) });
    const paint = async (a) => {
      CURRENT = a;   // the painters bail unless CURRENT is the agent they paint
      ACCOUNTS = []; ACCT_PICKER_FETCH = null;
      await paintModelPicker(a);
      paintProviderPicker(a);
      await paintAccountPicker(a);
      await settle();
      return read();
    };
    const br = { sessionName: 'br1', isNamedOurs: true, runner: 'claude', account: { dir: BR_DIR, provider: 'bedrock' } };

    rows = [brRow({ state: 'none', badge: 'signed_out', profileMissing: true, because: "this computer's AWS settings have no profile called acme" })];
    const missing = await paint(br);
    rows = [brRow({ state: 'unknown', badge: 'unchecked', profileFound: true, because: 'Set up' })];
    const found = await paint(br);
    const second = { provider: 'bedrock', dir: '/x/.kosmos-bedrock-acme-us-west-2', label: 'acme-us-west-2', authMode: 'aws', awsProfile: 'acme', awsRegion: 'us-west-2', awsNamed: true, connection: { state: 'unknown', badge: 'unchecked', profileFound: true, because: 'Set up' } };
    rows = [brRow({ state: 'unknown', badge: 'unchecked', profileFound: true, because: 'Set up' }), second];
    const foundTwo = await paint(br);
    rows = [brRow({ state: 'unknown', badge: 'unchecked', because: 'we could not check this account just now' })];
    const cannotCheck = await paint(br);

    // While the accounts load, a Claude agent opened after a Bedrock one already reads the stock sentence: the fetch is
    // held open, the sentence read, then the fetch let go.
    await paint(br);
    const bedrockMove = (document.getElementById('d-move-hint') || {}).textContent || '';
    let release;
    const held = new Promise((res) => { release = res; });
    window.fetch = async () => { await held; return { ok: true, json: async () => ({ accounts: [] }) }; };
    const clAgent = { sessionName: 'cl0', isNamedOurs: true, runner: 'claude', account: { dir: '/x/.claude', provider: 'anthropic' } };
    CURRENT = clAgent; ACCOUNTS = []; ACCT_PICKER_FETCH = null;
    const pending = paintAccountPicker(clAgent);
    await settle();
    const midLoad = (document.getElementById('d-move-hint') || {}).textContent || '';
    release(); await pending; await settle();
    // A Muse agent (no accounts, an early return) after a Bedrock one gets the stock sentence too.
    window.fetch = async (url) => ({ ok: true, json: async () => (String(url).startsWith('/api/accounts') ? { accounts: rows } : {}) });
    await paint(br);
    const muse = { sessionName: 'mu1', isNamedOurs: true, runner: 'muse', account: null };
    CURRENT = muse;
    await paintAccountPicker(muse); await settle();
    const museMove = (document.getElementById('d-move-hint') || {}).textContent || '';

    // CONTROL: a Claude agent on the same page, after the Bedrock one.
    const CL_DIR = '/x/.claude';
    rows = [{ provider: 'anthropic', dir: CL_DIR, label: 'main', email: 'a@example.com', authMode: 'subscription', connection: { state: 'connected', badge: 'working' } }];
    const claude = await paint({ sessionName: 'cl1', isNamedOurs: true, runner: 'claude', account: { dir: CL_DIR, provider: 'anthropic' }, plannedModelId: 'claude-sonnet-5-5' });
    return { missing, found, foundTwo, cannotCheck, claude, bedrockMove, midLoad, museMove, stock: MOVE_HINT_STOCK };
  });

  const fail = [];
  const chk = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (ok || extra === undefined ? '' : '  ' + extra)); if (!ok) fail.push(label); };
  if (r.error) chk(false, 'the painters are on the page', r.error);
  else {
    chk(r.found.modelBlock === false, 'a Bedrock agent shows no model block', JSON.stringify(r.found));
    chk(r.found.restartHint === false, 'nor the line about changing its model', JSON.stringify(r.found));
    chk(/its earlier AWS Bedrock chat stays with the account it was on\. Moving is how you take an agent off an account that is running out\.$/.test(r.found.move),
      'the move line says its earlier AWS Bedrock chat stays behind', r.found.move);
    chk(/^The AWS profile this agent runs on is not set up on this computer yet, so it cannot run\./.test(r.missing.msg) && !/signed out|Sign it in/.test(r.missing.msg),
      'a profile not set up here says so, and asks for no sign-in', r.missing.msg);
    // One account and nowhere to move to says nothing either: the menu showing only where it is answers that (Josh, as paintAccountPicker's own comment records).
    chk(r.found.msg === '', 'a found profile says nothing under the move (its unknown state is normal)', r.found.msg);
    chk(r.foundTwo.msg === '', 'a found profile with a second Bedrock account to move to says nothing under the move', r.foundTwo.msg);
    chk(/could not check/.test(r.cannotCheck.msg), 'a Bedrock check that could not run still says it could not check', r.cannotCheck.msg);
    chk(/AWS Bedrock chat/.test(r.bedrockMove) && r.midLoad === r.stock, 'a Claude agent opened after a Bedrock one reads the stock move line while its accounts load', r.midLoad);
    chk(/AWS Bedrock chat/.test(r.bedrockMove) && r.museMove === r.stock, 'a Muse agent (no account) opened after a Bedrock one reads the stock move line', r.museMove);
    chk(r.claude.modelBlock === true, 'CONTROL: a Claude agent painted next shows its model block again', JSON.stringify(r.claude));
    chk(r.claude.restartHint === true, 'CONTROL: and its line about changing the model', JSON.stringify(r.claude));
    chk(r.claude.move === r.stock, 'CONTROL: and the stock move line, not the Bedrock one', r.claude.move);
  }
  chk(errs.length === 0, 'no page errors', errs.join(' | '));
  await browser.close();
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})();
