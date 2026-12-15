'use strict';
// Browser-check-surface: pj-one-agents pj-member-st d-state pj-one-notice pj-crumb

/**
 * kosmos#10009: an agent's own page and a project's member row show the same state at the same moment, because both
 * read it once, through agentStateOf, off the same board poll (LAST). Driven on the real page, no board, through the
 * poll's own path: a project is opened, one board reading (LAST) and an OLDER projects reading (the project's members,
 * set to disagree) are in place, the board poll's repaint (pjRepaintOnBoardPoll) paints the real #pj-one-agents, and
 * each agent's page pill (paintDetailState) is painted from the same card. Words and state classes are compared.
 *
 * Also, from review 1: a window Kosmos cannot tie to the agent shows its screen's state with the "Not linked to
 * Kosmos" flag and is never drawn red or listed as needing the person; a projects reading out of step does not draw a
 * row red; an agent the board has a card for but the projects roster does not reads that card, not "cannot see".
 *
 * Also, kosmos#10059: the board poll repaints the project page every five seconds, and keyboard focus on a parent
 * project's breadcrumb link stays on that link (the same element) across it; a rename still redraws the crumb.
 *
 * CONTROL: the same check against the page from before #10009 finds agents apart (PAGE_FILE=<older web/index.html>
 * EXPECT_APART=1; that page has no pjRepaintOnBoardPoll, so it paints the project the way its own timer does).
 *
 *   HEADED=0 NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-onestate-10009.js
 */
const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-onestate-10009: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const FILE = process.env.PAGE_FILE || nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const PAGE = require('node:url').pathToFileURL(FILE).href;
const EXPECT_APART = process.env.EXPECT_APART === '1';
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
  const got = await page.evaluate(() => {
    const now = Date.now();
    const base = (n, more) => Object.assign({ sessionName: n, name: n[0].toUpperCase() + n.slice(1), nameDerived: true, isNamedOurs: true, running: true }, more);
    /* The board poll: one card per agent, each a state the two views used to tell differently. */
    const cards = [
      base('wanda', { state: 'working' }),
      base('vinny', { state: 'idle', deliveryStall: { since: now - 600000, count: 2 } }),
      base('ursa', { state: 'idle', neverTurned: true }),
      base('tobin', { state: 'needs_you', isNamedOurs: false }),            // an untied window asking something
      base('sable', { state: 'stopped', running: false }),                   // not on the projects roster
      base('remy', { state: 'restarting', disruption: { cause: 'model', at: now - 5000 }, modelName: 'Opus 4' }),   // review 3: worded from modelName
      base('quill', { state: 'working' }),                                   // a reply landed after this sample
      base('pip', { state: 'needs_trust', running: false }),                 // not on the projects roster
      base('kip', { state: 'needs_trust' }),
      base('zed', { state: 'needs_you', stateReportedBy: 'agent', because: 'Which colour?', stateProject: 'p10009' }),   // review 7: a new question here, board first
      base('lou', { state: 'idle', running: false, crashLoop: { looping: true, count: 4 } }),   // review 4: stopped, looping between runs
      base('oona', { state: 'working' }),                                    // just answered: the projects poll still says needs_you
      base('nell', { state: 'needs_you', because: 'Which file?' }),            // in step: both polls, a counted red (#5688)
      base('mo', { state: 'needs_you', because: 'Ship it?' }),                 // in step, quieted by the engine (#6341)
    ];
    /* The projects poll, an older reading. */
    const proj = {
      wanda: { state: 'idle' }, vinny: { state: 'idle', deliveryStall: { since: now - 600000, count: 2 } }, ursa: { state: 'idle' }, tobin: { state: 'unknown', tied: false },
      sable: { present: false, state: 'unknown' }, remy: { state: 'idle' }, quill: { state: 'idle' }, pip: { present: false, tied: false, state: 'unknown' },   // review 4: as production sends it (a stopped agent is not on the projects roster)
      lou: { present: false, tied: false, state: 'unknown' },
      kip: { state: 'idle' },
      zed: { state: 'idle' },   // review 6: the board poll saw the trust prompt first; the projects poll still says idle
      oona: { state: 'needs_you', needsYouHere: 'error' },
      nell: { state: 'needs_you', because: 'Which file?', needsYouHere: 'question' },
      mo: { state: 'needs_you', because: 'Ship it?', needsYouHere: null, needsYouQuiet: { reason: 'question', because: 'dismissed' } },   // as the engine sends a quieted one
    };
    const members = cards.map((c) => Object.assign({ sessionName: c.sessionName, name: c.name, nameDerived: true, present: true, tied: true }, proj[c.sessionName]));
    LAST = cards;
    LAST_AT = now - 10000;
    // kosmos#10059: the board reading is aged by when its poll was sent: 10 s before the projects one, still laid over.
    if (typeof LAST_ASKED_AT !== 'undefined') { LAST_ASKED_AT = now - 10000; PJ_ASKED_AT = now; }
    DM_SPOKE_AT.set('quill', { learnedAt: now });
    PROJECTS = [{ id: 'p10009', name: 'Ten', agents: members }];
    PJ_CURRENT = 'p10009';
    const panel = document.getElementById('panel-projects');
    if (panel) panel.hidden = false;
    for (let n = document.getElementById('pj-one-agents'); n; n = n.parentElement) { n.removeAttribute('hidden'); if (getComputedStyle(n).display === 'none') n.style.display = 'block'; }
    const add = document.getElementById('pj-add-view'); if (add) add.hidden = true;
    const conf = document.getElementById('pj-one-confirm'); if (conf) conf.hidden = true;
    const viaPoll = typeof pjRepaintOnBoardPoll === 'function';
    if (viaPoll) pjRepaintOnBoardPoll(); else paintOneProject();
    const list = document.getElementById('pj-one-agents');
    const notice = (document.getElementById('pj-one-notice') || {}).textContent || '';
    const out = [];
    for (const c of cards) {
      paintDetailState(c);
      const pill = document.getElementById('d-state');
      const dmWord = pill.querySelector('b') ? pill.querySelector('b').textContent : '';
      const dmSt = (/\bst-([a-z_-]+)/.exec(pill.className) || [])[1] || '';
      const row = list.querySelector('.pj-member[data-agent="' + c.sessionName + '"]');
      const st = row && row.querySelector('.pj-member-st');
      out.push({
        who: c.sessionName, dmWord, dmSt, colWord: st ? st.textContent : null, colSt: st ? st.dataset.st : null,
        vh: !!(row && row.querySelector('small.vh')), dot: !!(row && row.querySelector('.pj-face.pjd')),
        red: !!(row && /\bpjm-attn\b/.test(row.className)), wash: !!(row && /\bpjm-(working|attn|idle)\b/.test(row.className)), unseen: !!(row && row.classList.contains('unseen')),
        /* The untied flag is in the Settings members list, not the project column (#3437: name and role only there). */
        flag: (() => { const d = document.createElement('div'); d.innerHTML = pjMember(members.find((x) => x.sessionName === c.sessionName), true, false, false); return !!d.querySelector('.auntied'); })(),
        colFlag: !!(row && row.querySelector('.auntied')), inNotice: notice.indexOf(c.name) > -1,
      });
    }
    /* The board poll itself (tick, every five seconds) is what calls the repaint: the "same moment" half. */
    const tickCalls = typeof tick === 'function' && /pjRepaintOnBoardPoll\(\)/.test(String(tick));
    return { viaPoll, tickCalls, out, notice };
  });
  let apart = 0;
  for (const r of got.out) {
    /* The word is always the agent's own; the state class too, except on a row this project deliberately calms (quiet). */
    /* The word is always the agent's own; the state class too, except on the two rows this project calms by name:
       mo (#6341, dismissed) and tobin (an untied window). Any other calm row is a split. */
    const calmed = ['mo', 'tobin'].includes(r.who) && r.colSt === 'quiet';
    const same = r.colWord === r.dmWord && (r.colSt === r.dmSt || (calmed && !EXPECT_APART));
    if (!same) apart++;
    if (EXPECT_APART) { console.log((same ? 'same  ' : 'APART ') + r.who + '  ' + JSON.stringify(r)); continue; }
    say(same, r.who + ': the project row and the agent page say the same', JSON.stringify(r));
  }
  if (EXPECT_APART) {
    say(apart > 0, 'CONTROL: the page before #10009 shows agents differently in the two views', apart + ' apart');
  } else {
    const by = Object.fromEntries(got.out.map((r) => [r.who, r]));
    say(got.viaPoll, 'the rows were painted by the board poll\'s own repaint (pjRepaintOnBoardPoll)');
    say(got.tickCalls, 'the board poll (tick) calls that repaint, so the rows move with the agent page, not five seconds apart');
    say(by.tobin.flag && !by.tobin.colFlag && !by.tobin.red && !by.tobin.inNotice, 'tobin (an untied window asking): flagged "Not linked to Kosmos" in the Settings list, not in the project column, not red, not in the needs-you notice', JSON.stringify(by.tobin));
    say(by.sable.vh && by.pip.vh && !by.sable.dot && !by.pip.dot, 'review 6: a stopped member keeps #3212\'s screen-reader sentence and no dot over its "?" (#3991)', JSON.stringify([by.sable.vh, by.sable.dot, by.pip.vh, by.pip.dot]));
    say(by.kip.red && !by.kip.inNotice, 'kip (the board saw the trust prompt first) is red at once, as on its page; the notice waits for the projects poll, so it never lists it with a reason the engine has not given', JSON.stringify(by.kip));
    say(by.zed.colWord === by.zed.dmWord && !by.zed.inNotice && !/another project/.test(got.notice), 'review 7: zed (a new question here, board first) reads as on its page and is not listed as about another project', JSON.stringify(by.zed) + ' ' + JSON.stringify(got.notice.slice(0, 200)));
    say(by.sable.unseen && by.pip.unseen && by.sable.colWord === by.sable.dmWord, 'sable and pip (stopped, on the board poll only) read their cards\' words and keep #3212\'s "cannot reach" mark', JSON.stringify([by.sable.unseen, by.pip.unseen]));
    say(by.nell.red && by.nell.inNotice, 'CONTROL: nell (in step, a counted question) is red and in the notice: the project red still works', JSON.stringify(by.nell));
    say(!by.mo.red && by.mo.colSt === 'quiet' && !by.mo.inNotice, 'mo (in step, quieted by the engine) is calm, with no red dot in the new look', JSON.stringify(by.mo));
    say(by.tobin.colSt === 'quiet', 'tobin has no red dot in the new look either', JSON.stringify(by.tobin));
    say(by.pip.red && by.pip.inNotice, 'pip (stopped on a trust prompt, not on the projects roster) is red and in the needs-you notice, as on its page', JSON.stringify(by.pip));
    say(by.lou.colWord === by.lou.dmWord && by.lou.red === (by.lou.dmSt === 'attn') && by.lou.inNotice === by.lou.red, 'lou (stopped, looping) reads as its page does, and is listed when red', JSON.stringify(by.lou));
    say(by.remy.colWord === by.remy.dmWord && /Opus 4/.test(by.remy.dmWord), 'remy (switching model) is worded the same, naming the model, in both views', JSON.stringify(by.remy));
    say(!by.tobin.wash, 'tobin (untied) keeps a neutral surface in the project column', JSON.stringify(by.tobin));
    say(by.vinny.red, 'vinny (a stall the projects poll carries too, in step) is red, as the engine now judges it', JSON.stringify(by.vinny));
    say(!by.oona.red, 'oona (the projects poll still says needs_you; the board says working): the row is not red on the stale flag', JSON.stringify(by.oona));
    say(!by.wanda.flag, 'CONTROL: a tied agent carries no "Not linked" flag');
  }
  if (!EXPECT_APART) {
    const crumb = await page.evaluate(() => {
      PROJECTS = [{ id: 'pTop', name: 'Top', agents: [] }, Object.assign(PROJECTS[0], { parent: 'pTop' })];
      pjRepaintOnBoardPoll();
      const at = () => document.querySelector('#pj-crumb .pj-crumb-link[data-project="pTop"]');
      /* The first-run dialog, open on this bare page, makes the panel inert and pulls focus back to itself. */
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      for (let n = at(); n; n = n.parentElement) { n.inert = false; n.removeAttribute('hidden'); if (getComputedStyle(n).display === 'none') n.style.display = 'block'; }
      const link = at();
      if (!link) return { link: false };
      link.focus();
      const focused = document.activeElement === link;
      pjRepaintOnBoardPoll(); pjRepaintOnBoardPoll();
      const kept = document.activeElement === link && at() === link;
      PROJECTS[0].name = 'Renamed';
      pjRepaintOnBoardPoll();
      return { link: true, focused, kept, renamed: at() ? at().textContent : null };
    });
    say(crumb.link && crumb.focused, 'CONTROL: the parent project\'s breadcrumb link takes keyboard focus', JSON.stringify(crumb));
    say(crumb.kept === true, 'kosmos#10059: the breadcrumb link keeps keyboard focus across the board poll\'s repaints', JSON.stringify(crumb));
    say(crumb.renamed === 'Renamed', 'a renamed parent project is still redrawn in the breadcrumb', JSON.stringify(crumb));
  }
  say(got.out.length === 14, 'every agent was painted in both views', String(got.out.length));
  say(errs.length === 0, 'no page errors', errs.join(' | '));
  await browser.close();
  console.log(fails.length ? 'FAILED: ' + fails.length : 'ALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
