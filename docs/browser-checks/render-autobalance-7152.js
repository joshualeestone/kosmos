'use strict';

/**
 * kosmos#7152: Settings > AI Models, the row "Move agents off an account that is running out", and its switch.
 * kosmos#9795 (Josh, 12-03 08:03: "What is all this text? ... It just looks terrible.") cut it to one line of
 * description, at most one status line (only when it needs the person), the last real move, and a closed Show history.
 *
 * Drives the real paintAccounts() against a stubbed /api/accounts (no board), in Chromium and WebKit, at desktop and
 * phone width, inside the real Settings panel. The claims, each able to fail:
 *  - with one Claude subscription account the row is hidden and its switch carries no on or off (a control: shown
 *    with two);
 *  - all well (whatever the engine would move, hold, or could not read): no status line at all;
 *  - an account whose login expired is the one status line, with Sign in again, which opens that account's own sign-in;
 *  - the setting unread says so; switched off, nothing is drawn; moves or readings switched off where Kosmos is
 *    started are said, since the switch here cannot work then;
 *  - the record: the last real move as one line, today or its day, and a closed Show history holding the mover's lines
 *    newest first (never a would-have-moved or a was-seen-working line) that opens on a tap; markup shown as text;
 *  - pressing the switch sends { on: false } once and draws the next read's answer; a failed read takes earlier lines away;
 *  - at 390 px nothing scrolls sideways.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-autobalance-7152.js
 *
 * HEADED by default; HEADED=0 on a machine with no console session.
 */

const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-autobalance-7152: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const H = 3600e3, now = (() => { const d = new Date(); d.setHours(12, 0, 0, 0); return d.getTime(); })();
// Noon three days ago by the calendar, not 72 hours back: across a clock change those are an hour apart.
const threeDaysAgo = (() => { const d = new Date(now); d.setDate(d.getDate() - 3); return d.getTime(); })();
const conn = { state: 'connected', badge: 'working', checkedLive: true, because: 'a real request succeeded', observedAt: now - 9000, observedAgeMs: 9000 };
const claude = (id, extra) => ({ provider: 'anthropic', providerName: 'Anthropic / Claude', email: id + '@example.com', label: id + '@example.com', dir: '/home/.claude-' + id,
  organization: null, isDefault: false, keyTail: null, name: null, memoryShared: true, connection: conn, bulkTargetable: true,
  agentsHere: { names: [], complete: true }, weekly: { usedPct: 20, resetsAt: now + 50 * H, at: now - H }, fiveHour: null, ...extra });
/* kosmos#9795 round 5: the signed-out cases use an ended login, a shape the engine sends (loginStopped). */
const ENDED = { ...conn, loginEnded: true };
const TWO = [claude('full', { name: 'Work', weekly: { usedPct: 93, resetsAt: now + 35 * H, at: now - H }, agentsHere: { names: ['s-a', 's-x'], complete: true } }), claude('spare', { name: 'Spare' })];
const AGENTS = [{ sessionName: 's-a', name: 'Ada', state: 'idle' }, { sessionName: 's-x', name: '<b>Bo</b>', state: 'idle' }];
const WHY = 'it is at 93% of its weekly limit, which resets in 35 h';
const MWHY = 'its Fable limit is at 100% of the week, which resets in 41 h';   // kosmos#8862: a model's own limit
const CASES = {
  one: { accounts: [TWO[0]], autobalance: { on: true, eligible: 1, moves: [], held: [] } },
  moves: { accounts: TWO, autobalance: { on: true, eligible: 2, held: [], moves: [
    { agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY },
    { agent: 's-x', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY }] } },
  held: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [{ from: '/home/.claude-full', why: WHY }] } },
  /* kosmos#8862: one agent moving and one held on the same account, the held one named (and markup in its name shown as text). */
  heldNamed: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY }],
    held: [{ from: '/home/.claude-full', why: MWHY, agents: ['s-x'] }] } },
  /* kosmos#8862: an account at risk by one model's own limit, with none of that model's agents free. */
  modelrisk: { accounts: TWO, autobalance: { on: true, ok: true, eligible: 2, moves: [], held: [], short: [], atRisk: [{ from: '/home/.claude-full', why: MWHY, kind: 'usage', model: 'Fable' }] } },
  none: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [] } },
  short: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: ['/home/.claude-full'] } },
  off: { accounts: TWO, autobalance: { on: false, eligible: 2, moves: [], held: [] } },
  /* The two shapes the route sends when the decision fails (review 1): the switch and the count are read first. */
  bad: { accounts: [TWO[0]], autobalance: { on: true, eligible: 1, moves: [], held: [], short: [], unreadable: true } },
  badtwo: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], unreadable: true } },
  /* The shape the route sends for a setting file it could not read (review 5): off on the engine, ok false. */
  unset: { accounts: TWO, autobalance: { on: false, ok: false, eligible: 2, moves: [], held: [], short: [], atRisk: [] } },
  loginrisk: { accounts: [{ ...TWO[0], connection: ENDED }, TWO[1]], autobalance: { on: true, ok: true, eligible: 2, moves: [], held: [], short: [], atRisk: [{ from: '/home/.claude-full', why: 'its login has stopped working', kind: 'login' }] } },
  heldshort: { accounts: TWO, autobalance: { on: true, ok: true, eligible: 2, moves: [], held: [{ from: '/home/.claude-full', why: WHY }], short: ['/home/.claude-full'], atRisk: [{ from: '/home/.claude-full', why: WHY }] } },
  shortrisk: { accounts: TWO, autobalance: { on: true, ok: true, eligible: 2, moves: [], held: [], short: ['/home/.claude-full'], atRisk: [{ from: '/home/.claude-full', why: WHY }] } },
  busy: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [{ from: '/home/.claude-full', why: WHY }] } },
  /* Slice 3: the record, as the route sends it (newest first). */
  notRecording: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: false, recent: [] } },
  recorded: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, recent: [
    { kind: 'decision', at: now - 5 * 60e3, moves: [{ agent: 's-x', from: '/home/.claude-full', to: '/home/.claude-gone', toLabel: 'Old', why: WHY, kind: 'usage' }] },
    { kind: 'decision', at: now - 10 * 60e3, moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: 'its login has stopped working', kind: 'login' }] },
    { kind: 'decision', at: threeDaysAgo, moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY, kind: 'usage' }] }] } },
  /* kosmos#7548 (slice 3b): the mover's own lines, with moves switched on (moving), newest first. */
  moving: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, moving: true, armed: true, recent: [
    { kind: 'works', at: now - 1 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', works: 'no' },
    { kind: 'works', at: now - 2 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', works: 'yes' },
    { kind: 'works', at: now - 3 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', works: 'not-seen' },
    { kind: 'released', at: now - 4 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare' },
    { kind: 'skipped', at: now - 5 * 60e3, agent: 's-x', from: '/home/.claude-full', to: '/home/.claude-spare' },   // no because: an older record
    { kind: 'skipped', at: now - 5.5 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', because: 'it was working <again>' },
    { kind: 'move', at: now - 6 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', outcome: 'refused' },
    { kind: 'move', at: now - 7 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', outcome: 'unknown' },
    { kind: 'move', at: now - 8 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', outcome: 'partial' },
    { kind: 'move', at: now - 9 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', outcome: 'stopped' },
    { kind: 'move', at: now - 10 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-gone', toLabel: 'Old', outcome: 'changed', why: WHY }] } },
  /* kosmos#8048: a target the mover held because the agents would lose skills or hooks there. */
  heldLoss: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, moving: true, recent: [
    { kind: 'held-loss', at: now - 1 * 60e3, pairs: [{ from: '/home/.claude-full', to: '/home/.claude-spare' }, { from: '/home/.claude-full', to: '/home/.claude-x', toLabel: '<b>X</b>' }] }] } },
  /* CONTROL: the same record with moving left out says nothing moves on its own. */
  armedNotRecording: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: false, moving: false, armed: true, recent: [] } },
  movingOff: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, recent: [] } },
  /* Review round 6: moves switched off after a run: the mover's lines are still in the record. */
  movedThenOff: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, recent: [
    { kind: 'move', at: now - 10 * 60e3, agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', outcome: 'changed', why: WHY }] } },
  /* Review round 6: a moving board waiting for its record, and a moving board's move lines (a usage move, and one off a
     stopped login, which the mover leaves). */
  /* kosmos#8841: an off set in how Kosmos starts is named, for moves, usage readings and the record each. */
  offOutMoves: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, offOutside: { readings: false, record: false, moves: true }, recent: [] } },
  offOutReadings: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: false, offOutside: { readings: true, record: false, moves: false }, recent: [] } },
  offOutRecord: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: false, offOutside: { readings: false, record: true, moves: false }, recent: [] } },
  movingPaused: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, moving: true, movePaused: 'record', recent: [] } },
  /* kosmos#7621 review 1: a held account whose login stopped, while moving: the mover leaves it to the person. */
  movingHeldLogin: { accounts: [{ ...TWO[0], connection: ENDED }, TWO[1]], autobalance: { on: true, eligible: 2, moves: [], held: [{ from: '/home/.claude-full', why: 'its login has stopped working' }], short: [], recording: true, moving: true, recent: [],
    atRisk: [{ from: '/home/.claude-full', why: 'its login has stopped working', kind: 'login' }] } },
  /* kosmos#7621 item 3: a moving board with nowhere it can use. */
  movingHeld: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [{ from: '/home/.claude-full', why: WHY }], short: [], recording: true, moving: true, recent: [],
    atRisk: [{ from: '/home/.claude-full', why: WHY, kind: 'usage' }] } },
  /* kosmos#7621 item 6: waiting for its record, with a move it would make, in the shape the route sends. */
  movingPausedMoves: { accounts: TWO, autobalance: { on: true, eligible: 2, held: [], short: [], recording: true, moving: true, movePaused: 'record', recent: [],
    moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY }],
    atRisk: [{ from: '/home/.claude-full', why: WHY, kind: 'usage' }] } },
  movingNow: { accounts: [TWO[0], { ...TWO[1], connection: { ...conn, state: 'rejected', badge: 'rejected' } }], autobalance: { on: true, eligible: 2, held: [], short: [], recording: true, moving: true, recent: [],
    /* Review round 8: moves as ab.decide() sends them, with no kind; the kind is on the account's atRisk entry. */
    moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY },
      { agent: 's-x', from: '/home/.claude-spare', to: '/home/.claude-full', why: 'its login has stopped working' }],
    atRisk: [{ from: '/home/.claude-full', why: WHY, kind: 'usage' }, { from: '/home/.claude-spare', why: 'its login has stopped working', kind: 'login' }] } },
  /* Review round 7: a move the mover is leaving alone for now (moved or refused lately). */
  movingLeft: { accounts: TWO, autobalance: { on: true, eligible: 2, held: [], short: [], recording: true, moving: true, recent: [],
    moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY, leaving: true }],
    atRisk: [{ from: '/home/.claude-full', why: WHY, kind: 'usage' }] } },
  /* Review 20: the last check could not measure every account, and a recorded line made during a gap. */
  gapRecent: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, lastTick: 'gap',
    recent: [{ kind: 'decision', at: now - 60e3, unmeasured: ['/home/.claude-spare'], moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY, kind: 'usage' }] }] } },
  /* Review 21: a gap already written, the last tick quiet ("nothing"), and no move to draw. */
  gapWritten: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], atRisk: [], recording: true, lastTick: 'nothing', unmeasuredNow: true, recent: [] } },
  badRecent: { accounts: TWO, autobalance: { on: true, eligible: 2, moves: [], held: [], short: [], unreadable: true, recording: true,
    recent: [{ kind: 'decision', at: now - 60e3, moves: [{ agent: 's-a', from: '/home/.claude-full', to: '/home/.claude-spare', why: WHY, kind: 'usage' }] }] } },
};

const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

(async () => {
  for (const engine of ['chromium', 'webkit']) {
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, '[' + engine + '] could not start a browser', err && err.message ? err.message.split('\n')[0] : String(err)); continue; }
    for (const [w, h] of [[1100, 900], [390, 844]]) {
      const tag = '[' + engine + ' ' + w + ']';
      const page = await browser.newPage({ viewport: { width: w, height: h }, locale: 'en-US' });
      await page.clock.setFixedTime(new Date(now));
      const errs = []; page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
      await page.goto('file://' + PAGE);
      const r = await page.evaluate(async ({ cases, agents }) => {
        if (typeof paintAccounts !== 'function') return { error: 'paintAccounts is not a function' };
        LAST = agents;
        const realFetch = window.fetch;
        let current = null;
        const puts = [];
        let reads = 0;
        window.fetch = (u, opts) => {
          const url = String(u);
          if (url.indexOf('/api/accounts') !== -1) reads += 1;
          if (url.indexOf('/api/accounts') !== -1) return current === 'fail' ? Promise.resolve({ ok: false, status: 503, json: async () => ({}) }) : Promise.resolve({ ok: true, json: async () => current });
          if (url.indexOf('/api/autobalance-setting') !== -1) {
            puts.push(opts && opts.body);
            if (current !== 'fail') current = { ...current, autobalance: { ...current.autobalance, on: false } };   // a failing read stays failing (round 3)
            return Promise.resolve({ ok: true, json: async () => ({ on: false, ok: true }) });
          }
          return realFetch(u, opts);
        };
        const list0 = document.getElementById('set-accounts');
        for (let el = list0; el && el !== document.body; el = el.parentElement) {
          if (el.hidden) el.hidden = false;
          if (getComputedStyle(el).display === 'none') el.style.display = 'block';
        }
        const panel = list0.closest('.panel');
        for (const other of document.querySelectorAll('.panel')) if (other !== panel && !other.contains(panel)) other.style.display = 'none';
        const look = () => {
          const row = document.getElementById('ab-row');
          const tog = document.getElementById('ab-toggle');
          return {
            shown: !!row && !row.hidden && row.getBoundingClientRect().height > 0,
            checked: tog && tog.hasAttribute('aria-checked') ? tog.getAttribute('aria-checked') : null,
            togHidden: !!tog && tog.hidden,
            lines: [...document.querySelectorAll('#ab-lines p')].map((p) => p.textContent.trim()),
            markup: !!document.querySelector('#ab-lines b'),
            recent: [...document.querySelectorAll('#ab-recent p')].map((p) => p.textContent.trim()),
            last: (() => { const l = document.querySelector('#ab-recent .ab-last'); return l ? l.textContent.trim() : null; })(),
            hist: [...document.querySelectorAll('#ab-recent details.ab-history p')].map((p) => p.textContent.trim()),
            histOpen: (() => { const d = document.querySelector('#ab-recent details.ab-history'); return d ? d.open : null; })(),
            histSum: (() => { const d = document.querySelector('#ab-recent details.ab-history > summary'); return d ? d.textContent.trim() : null; })(),
            reauth: (() => { const b = document.querySelector('#ab-lines button.ab-reauth'); return b ? { text: b.textContent.trim(), dir: b.dataset.abReauth, h: Math.round(b.getBoundingClientRect().height) } : null; })(),
            recentMarkup: !!document.querySelector('#ab-recent b'),
            sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        };
        const out = {};
        for (const [k, c] of Object.entries(cases)) { current = c; await paintAccounts(); out[k] = look(); }
        /* Review 2: a failed read after a good one takes the earlier lines away with the list. */
        current = cases.loginrisk; await paintAccounts();
        out.beforeFail = look();
        current = 'fail'; await paintAccounts();
        out.failed = look();
        /* Review 3: pressing the switch while a list read is out starts no second read over it (the page's own flag
           stands in for the read), clears the lines at once, and reads once that read is over. */
        current = cases.loginrisk; await paintAccounts();
        out.beforeRead = look();
        acctReadOpen = 999999;
        const before = reads;
        document.getElementById('ab-toggle').click();
        for (let i = 0; i < 50 && look().checked !== 'false'; i += 1) await new Promise((res) => setTimeout(res, 20));
        await new Promise((res) => setTimeout(res, 700));
        out.overRead = { ...look(), extra: reads - before };
        acctReadOpen = 0;
        await new Promise((res) => setTimeout(res, 900));
        out.afterRead = { extra: reads - before };
        /* Review 4: a wait whose list goes off screen (Settings closed) starts no read; twice pressed, one wait. */
        current = { ...cases.moves, autobalance: { ...cases.moves.autobalance, on: true } };
        await paintAccounts();
        acctReadOpen = 999999;
        const hid = reads;
        document.getElementById('ab-toggle').click();
        await new Promise((res) => setTimeout(res, 300));
        const shownBox = document.getElementById('set-accounts');
        const keep = shownBox.style.display;
        shownBox.style.display = 'none';
        acctReadOpen = 0;
        await new Promise((res) => setTimeout(res, 900));
        out.hidden = { extra: reads - hid };
        shownBox.style.display = keep;
        current = { ...cases.moves, autobalance: { ...cases.moves.autobalance, on: true } };
        await paintAccounts();
        acctReadOpen = 999999;
        const twice = reads;
        document.getElementById('ab-toggle').click();
        await new Promise((res) => setTimeout(res, 300));
        current = { ...cases.moves, autobalance: { ...cases.moves.autobalance, on: false } };
        await paintAccounts();   // a repaint while waiting (counts as one read)
        acctReadOpen = 999999;
        document.getElementById('ab-toggle').click();
        await new Promise((res) => setTimeout(res, 300));
        acctReadOpen = 0;
        await new Promise((res) => setTimeout(res, 1200));
        out.twice = { extra: reads - twice };
        current = { ...cases.moves, autobalance: { ...cases.moves.autobalance, on: true } };
        await paintAccounts();
        const putsBefore = puts.length;
        document.getElementById('ab-toggle').click();
        for (let i = 0; i < 50 && look().checked !== 'false'; i += 1) await new Promise((res) => setTimeout(res, 20));
        await new Promise((res) => setTimeout(res, 100));
        out.pressed = { ...look(), puts: puts.slice(putsBefore) };   // review 5: this press's own PUTs, so a double is seen
        /* kosmos#9795: Show history opens on a tap, and Sign in again opens that account's own sign-in. */
        current = cases.moving; await paintAccounts();
        const sum = document.querySelector('#ab-recent details.ab-history > summary');
        /* The box's own height: a closed <details> still lays its lines out in both engines, so a line's own rect cannot say. */
        const firstHist = () => { const x = document.querySelector('#ab-recent details.ab-history'); return x ? Math.round(x.getBoundingClientRect().height) : -1; };
        out.histClosedH = firstHist();
        if (sum) sum.click();
        await new Promise((res) => setTimeout(res, 50));
        const det = document.querySelector('#ab-recent details.ab-history');
        out.histTapped = { open: det ? det.open : null, h: firstHist(), sum: det ? det.querySelector('summary').textContent.trim() : null };
        /* Mona Lisa (design review): a repaint keeps it open, and tapping again closes it and says Show history.
           Challenge round 1: focus on the link comes back to it after the repaint. */
        if (det) det.querySelector('summary').focus();
        await paintAccounts();
        const det2 = document.querySelector('#ab-recent details.ab-history');
        out.histRepaint = { open: det2 ? det2.open : null, sum: det2 ? det2.querySelector('summary').textContent.trim() : null,
          focused: !!det2 && det2 !== det && document.activeElement === det2.querySelector('summary') };
        if (det2) det2.querySelector('summary').click();
        await new Promise((res) => setTimeout(res, 50));
        out.histClosedAgain = { open: det2 ? det2.open : null, sum: det2 ? det2.querySelector('summary').textContent.trim() : null };
        /* Challenge round 3: focus on Sign in again survives a repaint too. */
        current = cases.loginrisk; await paintAccounts();
        const rb0 = document.querySelector('#ab-lines button.ab-reauth');
        if (rb0) rb0.focus();
        await paintAccounts();
        const rb1 = document.querySelector('#ab-lines button.ab-reauth');
        out.reauthFocus = !!rb1 && rb1 !== rb0 && document.activeElement === rb1;
        /* Challenge round 3: switched off while the next read fails, the last move and the history go at once too. */
        current = cases.moving; await paintAccounts();
        out.offFailBefore = look().recent.length;
        current = 'fail';
        document.getElementById('ab-toggle').click();
        for (let i = 0; i < 50 && look().checked !== 'false' && document.querySelector('#ab-recent p'); i += 1) await new Promise((res) => setTimeout(res, 20));
        await new Promise((res) => setTimeout(res, 300));
        out.offFail = look();
        const signins = [];
        openAcctReauth = (dir, email) => { signins.push([dir, email]); };
        current = cases.loginrisk; await paintAccounts();
        const rb = document.querySelector('#ab-lines button.ab-reauth');
        if (rb) rb.click();
        out.signins = signins;
        return out;
      }, { cases: CASES, agents: AGENTS });
      if (r.error) { say(false, tag + ' ' + r.error); await page.close(); continue; }
      say(r.one && !r.one.shown && r.one.checked === null && r.one.togHidden, tag + ' one subscription account: the row is hidden, its switch neither on nor off', JSON.stringify(r.one));
      say(r.moves && r.moves.shown && r.moves.checked === 'true', tag + ' CONTROL: two accounts, the row shows and the switch reads on', JSON.stringify(r.moves && { shown: r.moves.shown, checked: r.moves.checked }));
      /* kosmos#9795: all well is silent, whatever the engine would move, hold or could not read. */
      const quiet = ['moves', 'held', 'heldNamed', 'modelrisk', 'none', 'short', 'badtwo', 'heldshort', 'shortrisk', 'busy', 'notRecording', 'recorded',
        'gapRecent', 'gapWritten', 'badRecent', 'moving', 'heldLoss', 'armedNotRecording', 'movingOff', 'movedThenOff', 'movingPaused', 'movingHeld',
        'movingPausedMoves', 'movingLeft'];
      const loud = quiet.filter((k) => !r[k] || r[k].lines.length !== 0);
      say(loud.length === 0, tag + ' all well: no status line, whatever the engine would move, hold or could not read (' + quiet.length + ' states)', JSON.stringify(loud.map((k) => [k, r[k] && r[k].lines])));
      const WORK_OUT = "Work's login expired. Sign in again";   // an ended login (the unit test covers each wording)
      say(r.loginrisk && r.loginrisk.lines.length === 1 && r.loginrisk.lines[0] === WORK_OUT && r.loginrisk.reauth && r.loginrisk.reauth.dir === '/home/.claude-full',
        tag + ' an expired login is the one status line, with Sign in again for it', JSON.stringify(r.loginrisk && { lines: r.loginrisk.lines, reauth: r.loginrisk.reauth }));
      say(r.movingHeldLogin && r.movingHeldLogin.lines.length === 1 && r.movingHeldLogin.lines[0] === WORK_OUT, tag + ' a held stopped login, moves on: the same one line', JSON.stringify(r.movingHeldLogin && r.movingHeldLogin.lines));
      say(r.movingNow && r.movingNow.lines.length === 1 && r.movingNow.lines[0] === 'Spare is not connected. Sign in again' && r.movingNow.reauth && r.movingNow.reauth.dir === '/home/.claude-spare',
        tag + ' beside a move it would make, only the expired login is said', JSON.stringify(r.movingNow && r.movingNow.lines));
      say(r.signins && r.signins.length === 1 && r.signins[0][0] === '/home/.claude-full' && r.signins[0][1] === 'full@example.com',
        tag + ' Sign in again opens that account\'s own sign-in (its directory and email)', JSON.stringify(r.signins));
      say(r.reauthFocus === true, tag + ' focus on Sign in again comes back to it after a repaint', JSON.stringify(r.reauthFocus));
      say(r.offFailBefore > 0 && r.offFail && r.offFail.recent.length === 0 && r.offFail.last === null, tag + ' switched off while the next read fails: the last move and the history go at once (drawn before it: the control)', JSON.stringify([r.offFailBefore, r.offFail && r.offFail.recent]));
      say(r.off && r.off.shown && r.off.checked === 'false' && r.off.lines.length === 0 && r.off.recent.length === 0, tag + ' switched off: it reads off and draws nothing', JSON.stringify(r.off));
      say(r.bad && !r.bad.shown, tag + ' a failed decision with one account still hides the row', JSON.stringify(r.bad));
      say(r.unset && r.unset.shown && r.unset.checked === null && r.unset.togHidden && r.unset.lines.length === 1 && r.unset.lines[0] === 'We could not read this setting just now.', tag + ' a setting file that could not be read shows unknown, not a confident Off', JSON.stringify(r.unset));
      /* kosmos#8841, as the one status line. */
      say(r.offOutMoves && r.offOutMoves.lines.length === 1 && r.offOutMoves.lines[0] === 'Automatic moves are switched off in how Kosmos starts on this computer, so the switch here cannot move agents.',
        tag + ' moves switched off in how Kosmos starts are said', JSON.stringify(r.offOutMoves && r.offOutMoves.lines));
      say(r.offOutReadings && r.offOutReadings.lines.length === 1 && r.offOutReadings.lines[0] === 'Usage readings are switched off in how Kosmos starts on this computer, so the switch here cannot move agents.',
        tag + ' usage readings switched off in how Kosmos starts are said', JSON.stringify(r.offOutReadings && r.offOutReadings.lines));
      say(r.offOutRecord && r.offOutRecord.lines.length === 1 && r.offOutRecord.lines[0] === 'Its record is switched off in how Kosmos starts on this computer, so the switch here cannot move agents.',
        tag + ' the record switched off in how Kosmos starts is said as the record', JSON.stringify(r.offOutRecord && r.offOutRecord.lines));
      /* The switch and its reads (#7152 reviews 2 to 5), on a state that draws a line, so "the lines go" can fail. */
      say(r.beforeRead && r.beforeRead.lines.length === 1 && r.overRead && r.overRead.extra === 0 && r.overRead.lines.length === 0 && r.overRead.checked === 'false', tag + ' pressed while a read is out: no read over it, and the line goes at once', JSON.stringify(r.overRead));
      say(r.afterRead && r.afterRead.extra === 1, tag + ' once that read is over, exactly one read follows', JSON.stringify(r.afterRead));
      say(r.hidden && r.hidden.extra === 0, tag + ' a wait whose list went off screen starts no read', JSON.stringify(r.hidden));
      say(r.twice && r.twice.extra === 2, tag + ' pressed twice while waiting: one wait, so one read after (the repaint between is the other)', JSON.stringify(r.twice));
      say(r.pressed && r.pressed.puts.length === 1 && r.pressed.puts[0] === '{"on":false}' && r.pressed.checked === 'false' && r.pressed.lines.length === 0,
        tag + ' pressing the switch sends off once and draws the next read', JSON.stringify(r.pressed));
      say(r.beforeFail && r.beforeFail.lines.length === 1 && r.failed && !r.failed.shown && r.failed.lines.length === 0, tag + ' a failed read takes the earlier line away (shown before it: the control)', JSON.stringify(r.failed));
      say(Object.values(r).filter((x) => x && typeof x === 'object' && 'sideways' in x).length >= 10 && Object.values(r).every((x) => !x || typeof x !== 'object' || x.sideways !== true), tag + ' nothing scrolls sideways (in every state drawn)', '');
      /* The record: the last real move, and a closed Show history. */
      const noRecord = ['notRecording', 'recorded', 'gapRecent', 'gapWritten', 'badRecent', 'armedNotRecording', 'movingOff', 'movingPaused', 'off', 'one'];
      const drew = noRecord.filter((k) => !r[k] || r[k].recent.length !== 0 || r[k].histOpen !== null);
      say(drew.length === 0, tag + ' no move and no mover line: nothing drawn under the description (would-moves, gaps and record states stay off screen)', JSON.stringify(drew.map((k) => [k, r[k] && r[k].recent])));
      const mv = r.moving;
      const wantHist = [
        /^At 11:59\sAM, Ada's first request on Spare was refused\. Move it back if it needs to work now; Kosmos will not move agents to Spare for a day\.$/,
        /^At 11:57\sAM, Ada was not seen working on Spare in the day since it moved, so Kosmos waits a day before moving another agent there\.$/,
        /^At 11:56\sAM, Ada is not on Spare now \(a person moved it or removed it, or the move did not go through\), so Kosmos leaves it where it is for a day\.$/,
        /^At 11:55\sAM, Kosmos did not move <b>Bo<\/b>, because it was no longer free to move\.$/,
        /^At 11:54\sAM, Kosmos did not move Ada, because it was working <again>\.$/,
        /^At 11:54\sAM, Kosmos tried to move Ada to Spare, and the move was refused, so it stays on Work\.$/,
        /^At 11:53\sAM, Kosmos tried to move Ada to Spare and could not tell whether it went through\. Check which account it is on above\.$/,
        /^At 11:52\sAM, Kosmos saved Spare for Ada but did not see it restart there\. Check which account it is on above\.$/,
        /^At 11:51\sAM, the move of Ada to Spare was stopped\. Check which account it is on above\.$/,
        new RegExp('^At 11:50\\sAM, Kosmos moved Ada from Work to Old, because ' + WHY + '\\.$')];
      say(mv && mv.last === 'Moved Ada to Old, today.', tag + ' the last real move is one short line', JSON.stringify(mv && mv.last));
      say(mv && mv.histOpen === false && mv.histSum === 'Show history' && mv.hist.length === wantHist.length && wantHist.every((re, i) => re.test(mv.hist[i])),
        tag + ' Show history is closed and holds the mover lines newest first, without "was seen working"', JSON.stringify(mv && { open: mv.histOpen, hist: mv.hist }));
      say(mv && mv.recent.length === wantHist.length + 1 && mv.recent.every((x) => !/would have moved|\bwas seen working on\b|^Lately$|moves them itself/.test(x)), tag + ' nothing else is drawn under the description', JSON.stringify(mv && mv.recent));
      say(r.histTapped && r.histTapped.sum === 'Hide history' && r.histRepaint && r.histRepaint.open === true && r.histRepaint.sum === 'Hide history' && r.histRepaint.focused === true
        && r.histClosedAgain && r.histClosedAgain.open === false && r.histClosedAgain.sum === 'Show history',
        tag + ' opened, the link says Hide history; a repaint keeps it open and its focus; a second tap closes it and says Show history', JSON.stringify([r.histTapped, r.histRepaint, r.histClosedAgain]));
      say(r.histClosedH > 0 && r.histTapped && r.histTapped.open === true && r.histTapped.h > r.histClosedH * 3, tag + ' the history is hidden until Show history is tapped, then shows', JSON.stringify([r.histClosedH, r.histTapped]));
      say(mv && !mv.recentMarkup && r.heldLoss && !r.heldLoss.recentMarkup, tag + ' names with markup in the record are shown as text', '');
      const day = r.movedThenOff;
      say(day && day.last === 'Moved Ada to Spare, today.' && day.hist.length === 1, tag + ' a move with moves since switched off still shows as the last move', JSON.stringify(day && { last: day.last, hist: day.hist }));
      const hl = r.heldLoss;
      say(hl && hl.last === null && hl.hist.length === 2 && /^At 11:59\sAM, Kosmos did not move agents from Work to Spare, because on Spare they would not have skills or hooks they have now, or Kosmos could not check\.$/.test(hl.hist[0])
        && /^At 11:59\sAM, Kosmos did not move agents from Work to <b>X<\/b>, because on <b>X<\/b> they would not have/.test(hl.hist[1]),
        tag + ' kosmos#8048: a hold because the agents would lose skills or hooks is in the history, one line per account; no move, no last line', JSON.stringify(hl && { last: hl.last, hist: hl.hist }));
      say(errs.length === 0, tag + ' no page errors', errs.join(' | '));
      await page.close();
    }
    await browser.close();
  }
  if (fails.length) { console.log('render-autobalance-7152: ' + fails.length + ' FAILED'); process.exit(1); }
  console.log('render-autobalance-7152: all passed');
})();
