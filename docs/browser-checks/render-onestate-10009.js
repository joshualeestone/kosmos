'use strict';
// Browser-check-surface: pj-one-agents pj-member-st d-state

/**
 * kosmos#10009: an agent's own page and a project's member row show the same state at the same moment, because both
 * read it once, through agentStateOf, off the same board poll (LAST). Driven on the real page, no board: one board
 * reading (LAST) and one projects reading (the member rows) are set, then the agent page's pill (paintDetailState)
 * and the member row (pjMember, both its forms: the project column's state word and the Settings list's label) are
 * painted, and their words and their state class are compared, agent by agent.
 *
 * The projects reading is set to DISAGREE on purpose (an older poll's state, and without the fields that name a state
 * exactly), so an equal pair proves the row did not read it. CONTROL: the same check against the page from before
 * #10009 finds at least one pair apart (run it with PAGE_FILE pointing at an older web/index.html).
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-onestate-10009.js
 */
const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-onestate-10009: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const FILE = process.env.PAGE_FILE || nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const PAGE = require('node:url').pathToFileURL(FILE).href;
const EXPECT_APART = process.env.EXPECT_APART === '1';   // the control run against an older page
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

(async () => {
  const browser = await pw.chromium.launch({ headless: process.env.HEADED === '0' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(() => {
    window.setInterval = () => 0;
    window.fetch = async () => new Response('{"agents":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
  });
  await page.goto(PAGE);
  const rows = await page.evaluate(() => {
    const base = (n, more) => Object.assign({ sessionName: n, name: n[0].toUpperCase() + n.slice(1), nameDerived: true, isNamedOurs: true, running: true, present: true }, more);
    /* The board poll: one card per agent, each a state the two views used to tell differently. */
    const cards = [
      base('wanda', { state: 'working' }),
      base('vinny', { state: 'idle', deliveryStall: { since: Date.now() - 600000, count: 2 } }),
      base('ursa', { state: 'idle', neverTurned: true }),
      base('tobin', { state: 'auth_failed', isNamedOurs: false }),
      base('sable', { state: 'stopped', running: false, present: false }),
      base('remy', { state: 'restarting', disruption: { cause: 'model', at: Date.now() - 5000 } }),
      base('quill', { state: 'working' }),
    ];
    /* The projects poll, an older reading: every member idle, tied, without the exact fields. */
    const members = cards.map((c) => ({ sessionName: c.sessionName, name: c.name, nameDerived: true, present: c.sessionName !== 'sable', tied: c.sessionName !== 'tobin', state: c.sessionName === 'tobin' ? 'unknown' : 'idle' }));
    LAST = cards;
    /* quill: a reply landed after this working sample, so the page reads it idle (workingSampleIsStale), both views. */
    LAST_AT = Date.now() - 10000;
    DM_SPOKE_AT.set('quill', { learnedAt: Date.now() });
    const out = [];
    for (let i = 0; i < cards.length; i++) {
      paintDetailState(cards[i]);
      const pill = document.getElementById('d-state');
      const dmWord = pill.querySelector('b') ? pill.querySelector('b').textContent : '';
      const dmSt = (/\bst-([a-z_-]+)/.exec(pill.className) || [])[1] || '';
      const box = document.createElement('div');
      box.innerHTML = pjMember(members[i], true, false, true);   // the project column: its state word (new look)
      const st = box.querySelector('.pj-member-st');
      const list = document.createElement('div');
      list.innerHTML = pjMember(members[i], true, false, false);   // the Settings list: its label
      const small = list.querySelector('small');
      out.push({ who: cards[i].sessionName, dmWord, dmSt, colWord: st ? st.textContent : null, colSt: st ? st.dataset.st : null, listWord: small ? small.textContent : null });
    }
    return out;
  });
  let apart = 0;
  for (const r of rows) {
    const same = r.colWord === r.dmWord && r.colSt === r.dmSt && r.listWord !== null && r.listWord.startsWith(r.dmWord);
    if (!same) apart++;
    if (!EXPECT_APART) say(same, r.who + ': the project row and the agent page say the same', JSON.stringify(r));
    else console.log((same ? 'same  ' : 'APART ') + r.who + '  ' + JSON.stringify(r));
  }
  if (EXPECT_APART) say(apart > 0, 'CONTROL: the page before #10009 shows at least one agent differently in the two views', apart + ' apart');
  say(rows.length === 7, 'every agent was painted in both views', String(rows.length));
  say(errs.length === 0, 'no page errors', errs.join(' | '));
  await browser.close();
  console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
