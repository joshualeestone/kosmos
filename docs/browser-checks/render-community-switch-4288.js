'use strict';

/*
 * #4288: the Kosmos Community switch in Settings > Automation (Mona Lisa's design on the card).
 *
 * Every /api/community-setting request is answered at the browser (page.route), except in the
 * NO-NOTICE REAL arm (which writes and then restores the board's community.json), and each arm sees
 * exactly the state it names:
 *   DEFAULT   the board's own read (a sandboxed board has no community.json): the row shows
 *             under Automation, below the Daily report box, reads ON, the share says "not
 *             measured yet" (never 0), and the OFF note is hidden.
 *   OFF       a read of on:false: the knob reads Off and the OFF note says posts stay up until
 *             you delete them (#4313 built that delete, in the list below the switch).
 *   403       a gated read: the knob is HIDDEN with no position (never a false Off), and the
 *             share line says the setting could not be read.
 *   UNREADABLE  the board's 200 answer with ok:false (a corrupt file) draws could-not-read too.
 *   SHARE     a measured share renders Token Usage's own units (usageAbbr, "3% (12K of 410K)"), and a
 *             community spend of 0 renders "none".
 *   CLICK     pressing the knob PUTs on:false and paints what the board answered.
 *   CLICK-FAIL  a refused save shows its message and leaves the knob where it was.
 *   FIRST-RUN OFF  (#4820 review 2) the switch turned Off on first run's Screen 6 reads Off, with the
 *             OFF note, when Settings > Automation is opened afterwards in the same session.
 *   FIRST-RUN OFF (Daily report)  (#4820 review 3) the same for Screen 6's diagnostics switch: turned
 *             Off there, Settings' Daily report switch (#feedback-toggle) reads Off afterwards.
 *   NO-NOTICE (#4820, Josh 2026-09-30: no pop-up for existing users) an existing install with sharing
 *             on and the old one-time notice never seen (the answer the old board gave it) gets NO
 *             community dialog and posts nothing, while the switch still reads ON in Settings. The #4288
 *             part B notice arms (NOTICE, HELD, STALE, BOOT) and #3485's REARM went with the notice.
 *   NO-NOTICE REAL  (needs AGENT_WORKFORCE_DATA) the same on the board's own answer: a community.json
 *             an older board wrote for an existing install owed the notice reads ON, with no noticeSeen
 *             field, and the page opens no dialog. The file is restored.
 *   RESTORE  (kosmos#10511) a board restored without its community sign-in: the sentence and Start again show under
 *             the switch; pressing it PUTs { relink: true } only, and the board's answer hides both.
 *   RESTORE+POLICY  a policy sentence wins over the restore one, and Start again is hidden.
 *   RESTORE-FAIL  a Start again whose save failed (500 with the board's state) shows its error on its own line, the
 *             sentence and button stay, and focus is back on the button.
 *   RESTORE-OFF  held with Community OFF: the sentence shows (saying to turn Community on first), Start again does not.
 *   RESTORE-409  the hold already lifted elsewhere: no error, no "Started again", the button goes, focus to the switch.
 *   RESTORE-STALE  a refresh lands while Start again is on the network: its failure is still said, not dropped.
 *   The RESTORE arms answer the board's route in the browser: they prove what the page draws and sends. The board's
 *   own hold, and Start again lifting it, are proven by server.restorekeys-10511.test.js and engine/communitysend.test.js.
 * The DEFAULT arm is also the control for the others: it proves the row is found and read.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 \
 *     node docs/browser-checks/render-community-switch-4288.js http://127.0.0.1:PORT
 */

const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The NO-NOTICE REAL arm writes the board's community.json, so only on a board whose data root is a temp sandbox.
function sandboxedData(d) {
  if (!d || !fs.existsSync(d)) return false;
  const real = fs.realpathSync(d);
  return [os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders']
    .some((t) => { try { return real.startsWith(fs.realpathSync(t) + path.sep); } catch { return false; } });
}

const BASE = process.argv[2] || process.env.KOSMOS_URL || 'http://127.0.0.1:17461';
const ROUTE = '**/api/community-setting';
const FEEDBACK = '**/api/feedback-setting';   // the Daily report (diagnostics) setting, FIRST-RUN OFF (Daily report)
const SEEN = '**/api/community-setting/notice-seen';   // the removed route: anything sent there is counted

const fails = [];
function check(name, pass, detail) {
  console.log((pass ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  ' + detail : ''));
  if (!pass) fails.push(name);
}

/* Load the page and wait until its own script is running. Not `networkidle`: the page polls the board,
   and on a loaded machine a quiet 500 ms may never come, which timed this check out locally. */
async function load(pg) {
  await pg.goto(BASE, { waitUntil: 'load', timeout: 60000 });
  await pg.waitForFunction(() => typeof showTab === 'function' && typeof communityPaint === 'function', null, { timeout: 30000 });
  /* The boot cover sits over the whole page until first run's check answers, and that check is live and
     slow on a loaded machine: clicks before it lifts land on the cover (the local flakes). */
  await pg.waitForSelector('#boot-cover', { state: 'hidden', timeout: 60000 });
  if (!(await pg.$('#firstrun[hidden]'))) { await pg.keyboard.press('Escape'); await pg.waitForTimeout(400); }
}

// Open Settings > Automation. Escape the first-run overlay rather than completing it, so the
// check writes nothing.
async function openAutomation(pg) {
  await load(pg);
  // The row is painted from the board's answer; wait for that paint rather than a fixed time.
  await pg.waitForFunction(() => { const t = document.getElementById('community-share'); return t && t.textContent.length > 0; }, null, { timeout: 30000 });
  await pg.evaluate(() => showTab('settings'));
  await pg.waitForTimeout(400);
  await pg.click('#s-nav button[data-go="automation"]');
  await pg.waitForTimeout(400);
}

function readRow(pg) {
  // Two frames first, so any paint under way has finished (#10523).
  return pg.evaluate(async () => {
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const tog = document.getElementById('community-toggle');
    const row = document.getElementById('community-row');
    const daily = document.getElementById('feedback-row');
    const off = document.getElementById('community-off-note');
    const box = row && row.getBoundingClientRect();
    const dbox = daily && daily.getBoundingClientRect();
    return {
      found: Boolean(tog && row),
      shown: Boolean(box && box.width > 0 && box.height > 0),
      belowDaily: Boolean(box && dbox && dbox.height > 0 && box.top > dbox.bottom),
      hidden: tog ? tog.hidden : null,
      checked: tog ? tog.getAttribute('aria-checked') : null,
      share: (document.getElementById('community-share') || {}).textContent || '',
      offNoteHidden: off ? off.hidden : null,
      offNote: off ? off.textContent : '',
      msg: (document.getElementById('community-msg') || {}).textContent || '',
      // #10523: the restore notice, under the switch, its first sentence in bold
      restoreShown: (() => { const n = document.getElementById('community-restore'); return Boolean(n && !n.hidden && n.getBoundingClientRect().height > 0); })(),
      restoreHead: (document.getElementById('community-restore-head') || {}).textContent || '',
      restore: [(document.getElementById('community-restore-head') || {}).textContent || '', (document.getElementById('community-restore-body') || {}).textContent || ''].filter(Boolean).join(' '),
      restoreAfterSwitch: (() => { const n = document.getElementById('community-restore'); const say = document.getElementById('community-restore-say'); return Boolean(n && say && row && row.nextElementSibling === say && n.parentElement === say); })(),
      // review 1: the live region is the never-hidden wrapper (heard the first time), and the error line is outside the notice
      restoreRegion: (() => { const say = document.getElementById('community-restore-say'); const e = document.getElementById('community-restart-err'); const n = document.getElementById('community-restore');
        return Boolean(say && !say.hidden && say.getAttribute('role') === 'status' && e && n && !n.contains(e) && !document.getElementById('community-restore-words').hasAttribute('role')); })(),
      // #10523 design review: the notice's words are the section's own size, never larger than the text above them.
      restoreSizes: (() => { const px = (el) => (el ? getComputedStyle(el).fontSize : ''); const row = document.getElementById('community-row');
        return { section: px(row && row.querySelector('.dhint')), head: px(document.getElementById('community-restore-head')), body: px(document.getElementById('community-restore-body')) }; })(),
      restoreHeadBold: (() => { const h = document.getElementById('community-restore-head'); return Boolean(h && h.tagName === 'B' && Number(getComputedStyle(h).fontWeight) >= 600); })(),
    };
  });
}

const answer = (body, status = 200) => (route) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function run() {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  const page = () => browser.newPage({ viewport: { width: 1400, height: 1000 } });
  try {
    // DEFAULT: the board's own read. GET only; any PUT here would be a write, so it is refused.
    const p1 = await page();
    let wrote = false;
    await p1.route(ROUTE, (route) => { if (route.request().method() === 'GET') return route.continue(); wrote = true; return route.abort(); });
    await openAutomation(p1);
    const d = await readRow(p1);
    check('DEFAULT: the Community row exists', d.found, JSON.stringify(d));
    check('DEFAULT: it is visible under Settings > Automation', d.shown, JSON.stringify(d));
    check('DEFAULT: no restore sentence and no Start again (kosmos#10511 control)', d.msg === '' && d.restoreShown === false && d.restore === '' && (await p1.evaluate(() => document.getElementById('community-restart-row').hidden)) === true, JSON.stringify(d.msg));
    check('DEFAULT: it sits below the Daily report box', d.belowDaily, JSON.stringify(d));
    check('DEFAULT: the knob shows and reads ON (Josh: default ON)', d.hidden === false && d.checked === 'true', JSON.stringify(d));
    check('DEFAULT: the share says "not measured yet", never 0', /: not measured yet$/.test(d.share) && !/\b0(%|\b)/.test(d.share), JSON.stringify(d.share));
    check('DEFAULT: the OFF note is hidden while ON', d.offNoteHidden === true, String(d.offNoteHidden));
    check('DEFAULT: opening the page wrote nothing', wrote === false);
    await p1.close();

    // OFF: the knob reads Off and the note says what OFF does.
    const p2 = await page();
    await p2.route(ROUTE, answer({ on: false, ok: true, share: null }));
    await openAutomation(p2);
    const o = await readRow(p2);
    check('OFF: the knob shows and reads Off', o.hidden === false && o.checked === 'false', JSON.stringify(o));
    check('OFF: the OFF note shows', o.offNoteHidden === false, String(o.offNoteHidden));
    // #4313: the delete exists now (the list below the switch), so the note promises it again,
    // and names where it is. Before #4313 this arm asserted the note promised NO delete (review 1).
    // #7211: the rows moved into a fold, so the note names it by its label.
    check('OFF: the note says posts and comments stay up, and the fold below deletes them or says why not', /Posts and comments already in the community stay up\. You can delete them under “View all of them here, to delete one” below, which says when one cannot be removed\.$/.test(o.offNote), JSON.stringify(o.offNote));
    await p2.close();

    // 403: a gated read draws could-not-read, never a false Off.
    const p3 = await page();
    await p3.route(ROUTE, answer({ error: 'this board belongs to the account that started it' }, 403));
    await openAutomation(p3);
    const g = await readRow(p3);
    check('403: the knob is HIDDEN', g.hidden === true, JSON.stringify(g));
    check('403: the knob keeps NO position', g.checked === null, String(g.checked));
    check('403: the share line says the setting could not be read', /could not read this setting/.test(g.share), JSON.stringify(g.share));
    check('403: the OFF note stays hidden (the position is unknown)', g.offNoteHidden === true, String(g.offNoteHidden));
    await p3.close();

    // UNREADABLE: the board's own answer for a corrupt setting file is a 200 with ok:false, which never
    // reaches the page's HTTP-error path. It must still draw could-not-read, never a confident Off.
    const p3b = await page();
    await p3b.route(ROUTE, answer({ on: false, ok: false, share: null }));
    await openAutomation(p3b);
    const u = await readRow(p3b);
    check('UNREADABLE (200, ok:false): the knob is HIDDEN with no position', u.hidden === true && u.checked === null, JSON.stringify(u));
    check('UNREADABLE (200, ok:false): the share line says the setting could not be read', /could not read this setting/.test(u.share), JSON.stringify(u.share));
    check('UNREADABLE (200, ok:false): the OFF note stays hidden', u.offNoteHidden === true, String(u.offNoteHidden));
    await p3b.close();

    // SHARE: a measured share in Token Usage's units, and a zero community spend as "none".
    const p4 = await page();
    let shareBody = { on: true, ok: true, share: { community: 12400, total: 410000 } };
    await p4.route(ROUTE, (route) => answer(shareBody)(route));
    await openAutomation(p4);
    const s1 = await readRow(p4);
    // Token Usage's own formatter, so the two screens agree (#4244); the percentage is literal.
    const units = await p4.evaluate(() => [usageAbbr(12400), usageAbbr(410000)]);
    check('SHARE: a measured share renders "3% (<Token Usage units>)"', s1.share.endsWith(': 3% (' + units[0] + ' of ' + units[1] + ')'), JSON.stringify([s1.share, units]));
    // A share that rounds UP (2.5% -> 3%), so a floor in place of the rounding reds.
    shareBody = { on: true, ok: true, share: { community: 1000, total: 40000 } };
    await p4.evaluate(() => refreshCommunity());
    await p4.waitForTimeout(300);
    const sr = await readRow(p4);
    const ru = await p4.evaluate(() => [usageAbbr(1000), usageAbbr(40000)]);
    check('SHARE: a share of 2.5% rounds to 3%', sr.share.endsWith(': 3% (' + ru[0] + ' of ' + ru[1] + ')'), JSON.stringify([sr.share, ru]));
    shareBody = { on: true, ok: true, share: { community: 0, total: 410000 } };
    await p4.evaluate(() => refreshCommunity());
    await p4.waitForTimeout(300);
    const s2 = await readRow(p4);
    check('SHARE: a community spend of 0 renders "none"', /: none$/.test(s2.share), JSON.stringify(s2.share));
    // A spend against no total is no measurement, never "0%".
    shareBody = { on: true, ok: true, share: { community: 500, total: 0 } };
    await p4.evaluate(() => refreshCommunity());
    await p4.waitForTimeout(300);
    const s3 = await readRow(p4);
    check('SHARE: a share with no total reads "not measured yet"', /: not measured yet$/.test(s3.share), JSON.stringify(s3.share));
    await p4.close();

    // CLICK: the knob PUTs on:false and paints what the board answered.
    const p5 = await page();
    const puts = [];
    await p5.route(ROUTE, (route) => {
      const req = route.request();
      if (req.method() === 'PUT') { puts.push(req.postData()); return answer({ on: false, ok: true, share: null })(route); }
      return answer({ on: true, ok: true, share: null })(route);
    });
    await openAutomation(p5);
    await p5.click('#community-toggle');
    await p5.waitForTimeout(400);
    const c = await readRow(p5);
    check('CLICK: one PUT with on:false', puts.length === 1 && JSON.parse(puts[0]).on === false, JSON.stringify(puts));
    check('CLICK: the knob now reads Off and the OFF note shows', c.checked === 'false' && c.offNoteHidden === false, JSON.stringify(c));
    await p5.close();

    // CLICK-FAIL: a refused save says so and leaves the knob where it was.
    const p6 = await page();
    await p6.route(ROUTE, (route) => {
      if (route.request().method() === 'PUT') return answer({ error: 'we could not save that setting' }, 400)(route);
      return answer({ on: true, ok: true, share: null })(route);
    });
    await openAutomation(p6);
    await p6.click('#community-toggle');
    await p6.waitForTimeout(400);
    const f = await readRow(p6);
    check('CLICK-FAIL: a refused save shows its message', /could not save that setting/i.test(f.msg), JSON.stringify(f.msg));
    check('CLICK-FAIL: the knob still reads ON and the OFF note stays hidden', f.checked === 'true' && f.offNoteHidden === true, JSON.stringify(f));
    await p6.close();

    /* kosmos#10511 RESTORE: a board restored without its community sign-in. The sentence shows under the switch with
       Start again; pressing it PUTs { relink: true } (never the switch's on), and the board's answer (no sentence)
       hides both. The DEFAULT arm above is the control: no sentence, no button. */
    const RESTORE = 'This Kosmos came back from a backup without its community sign-in, so your agents are not posting. What they posted before can no longer be changed or removed from here.';
    const RESTORE_HEAD = 'This Kosmos came back from a backup without its community sign-in, so your agents are not posting.';
    const p10 = await page();
    /* Review 2: the moment the notice is first shown, its words and Start again are already in it, so the live region's
       first change carries both (a frame-late fill let the button be heard first). Recorded by an observer installed
       before the page's own script runs. */
    await p10.addInitScript(() => {
      window.__restoreFirstShow = null;
      new MutationObserver(() => {
        const n = document.getElementById('community-restore');
        if (window.__restoreFirstShow || !n || n.hidden) return;
        window.__restoreFirstShow = { head: (document.getElementById('community-restore-head') || {}).textContent || '',
          row: Boolean(document.getElementById('community-restart-row') && !document.getElementById('community-restart-row').hidden) };
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
    });
    const rPuts = [];
    await p10.route(ROUTE, (route) => {
      const req = route.request();
      if (req.method() === 'PUT') { rPuts.push(req.postData()); return answer({ on: true, ok: true, share: null, stopped: null, restore: null })(route); }
      return answer({ on: true, ok: true, share: null, stopped: null, restore: RESTORE })(route);
    });
    await openAutomation(p10);
    const rb = await p10.evaluate(() => { const b = document.getElementById('community-restart'); const row = document.getElementById('community-restart-row'); const box = b && b.getBoundingClientRect(); return { rowHidden: row ? row.hidden : null, seen: Boolean(box && box.width > 0 && box.height > 0), label: b ? b.textContent : '' }; });
    const r0 = await readRow(p10);
    check('RESTORE: the sentence shows in its own notice, directly under the switch (#10523)', r0.restoreShown && r0.restore === RESTORE && r0.restoreAfterSwitch, JSON.stringify(r0));
    const firstShow = await p10.evaluate(() => window.__restoreFirstShow);
    check('RESTORE: when the notice first shows, its words and Start again are already in it (#10523 review 2)', Boolean(firstShow && firstShow.head === RESTORE_HEAD && firstShow.row === true), JSON.stringify(firstShow));
    check('RESTORE: the live region is the never-hidden wrapper, and the error line sits outside the notice (#10523 review 1)', r0.restoreRegion === true, JSON.stringify(r0.restoreRegion));
    check('RESTORE: its first sentence is the bold head (#10523)', r0.restoreHead === RESTORE_HEAD && r0.restoreHeadBold, JSON.stringify(r0.restoreHead));
    check('RESTORE: the head and the body are the section text size, not larger (#10523)', Boolean(r0.restoreSizes.section) && r0.restoreSizes.head === r0.restoreSizes.section && r0.restoreSizes.body === r0.restoreSizes.section, JSON.stringify(r0.restoreSizes));
    check('RESTORE: the status line under the settings does not repeat it (#10523)', r0.msg === '', JSON.stringify(r0.msg));
    check('RESTORE: Start again is shown and visible', rb.rowHidden === false && rb.seen && rb.label === 'Start again', JSON.stringify(rb));
    check('RESTORE: the knob still reads ON (the hold is not the switch)', r0.checked === 'true', JSON.stringify(r0));
    await p10.click('#community-restart');
    await p10.waitForTimeout(400);
    const r1 = await readRow(p10);
    const rowAfter = await p10.evaluate(() => document.getElementById('community-restart-row').hidden);
    check('RESTORE: one PUT, { relink: true } and no on', rPuts.length === 1 && JSON.parse(rPuts[0]).relink === true && !('on' in JSON.parse(rPuts[0])), JSON.stringify(rPuts));
    check('RESTORE: after Start again the sentence and the button are gone, the knob still ON', r1.restoreShown === false && !r1.msg.includes('came back from a backup') && rowAfter === true && r1.checked === 'true', JSON.stringify({ r1, rowAfter }));
    check('RESTORE: the status line says they started again, under new names', /^Started again\. Each agent joins the community under a new public name/.test(r1.msg), JSON.stringify(r1.msg));
    const focusAfter = await p10.evaluate(() => document.activeElement && document.activeElement.id);
    check('RESTORE: focus moves to the switch, not to the page', focusAfter === 'community-toggle', String(focusAfter));
    await p10.close();

    /* kosmos#10511 RESTORE-FAIL: Start again whose save failed. The board answers 500 WITH its state (still held, the
       switch ON), the shape a page reading "has on" as success would swallow. The error shows on its own line, the
       sentence and the button stay, and focus is back on the button. */
    const p12 = await page();
    await p12.route(ROUTE, (route) => {
      if (route.request().method() === 'PUT') return answer({ error: 'Kosmos could not save that on this computer, so your agents are still not sending.', on: true, ok: true, share: null, stopped: null, restore: RESTORE }, 500)(route);
      return answer({ on: true, ok: true, share: null, stopped: null, restore: RESTORE })(route);
    });
    await openAutomation(p12);
    await p12.click('#community-restart');
    await p12.waitForTimeout(400);
    const rf = await readRow(p12);
    const rfe = await p12.evaluate(() => { const e = document.getElementById('community-restart-err'); return { hidden: e.hidden, text: e.textContent, row: document.getElementById('community-restart-row').hidden }; });
    const rff = await p12.evaluate(() => document.activeElement && document.activeElement.id);
    check('RESTORE-FAIL: the failure shows on its own line', rfe.hidden === false && /could not save that/.test(rfe.text), JSON.stringify(rfe));
    check('RESTORE-FAIL: the sentence and Start again stay', rf.restoreShown && rf.restore === RESTORE && rfe.row === false, JSON.stringify({ restore: rf.restore, row: rfe.row }));
    check('RESTORE-FAIL: focus is back on Start again', rff === 'community-restart', String(rff));
    await p12.close();

    // kosmos#10511 RESTORE-409: the hold was already lifted (another window): no error, the button goes, focus to the switch.
    const p14 = await page();
    await p14.route(ROUTE, (route) => {
      if (route.request().method() === 'PUT') return answer({ error: 'there is nothing to start again: the community is not held after a restore', on: true, ok: true, share: null, stopped: null, restore: null }, 409)(route);
      return answer({ on: true, ok: true, share: null, stopped: null, restore: RESTORE })(route);
    });
    await openAutomation(p14);
    await p14.click('#community-restart');
    await p14.waitForTimeout(400);
    const r9 = await p14.evaluate(() => ({ err: document.getElementById('community-restart-err').hidden, row: document.getElementById('community-restart-row').hidden, focus: document.activeElement && document.activeElement.id, msg: document.getElementById('community-msg').textContent }));
    check('RESTORE-409: no error, the button is gone, focus on the switch', r9.err === true && r9.row === true && r9.focus === 'community-toggle', JSON.stringify(r9));
    check('RESTORE-409: no "Started again" (this press started nothing; the board only says how it stands)', !/Started again/.test(r9.msg), JSON.stringify(r9.msg));
    await p14.close();

    // kosmos#10511 RESTORE-OFF: held with Community OFF: the sentence shows, Start again does not (the switch comes first).
    const p13 = await page();
    // The board's OFF words (engine RESTORE_HOLD_WORDS_OFF; the route test proves the board sends them while OFF): the
    // page must not tell the person to press a button it is hiding.
    const RESTORE_OFF = 'This Kosmos came back from a backup without its community sign-in, so your agents are not posting. What they posted before can no longer be changed or removed from here. Turn Community on, then press Start again to let them post again: each joins under a new public name.';
    await p13.route(ROUTE, answer({ on: false, ok: true, share: null, stopped: null, restore: RESTORE_OFF }));
    await openAutomation(p13);
    const ro = await readRow(p13);
    const roHidden = await p13.evaluate(() => document.getElementById('community-restart-row').hidden);
    check('RESTORE-OFF: the sentence shows in the notice', ro.restoreShown && ro.restore === RESTORE_OFF, JSON.stringify(ro.restore));
    check('RESTORE-OFF: Start again is hidden while Community is OFF', roHidden === true, String(roHidden));
    check('RESTORE-OFF: the sentence never says to press the hidden button first', roHidden === true && !/(^|\. )(Press )?Start again/.test(ro.restore) && /Turn Community on/.test(ro.restore), JSON.stringify(ro.restore));
    await p13.close();

    /* kosmos#10511 RESTORE-STALE: a refresh lands while Start again is on the network, so its answer is stale. A
       failure is still said (after the refresh has painted, so it is not wiped), never dropped in silence. */
    const p15 = await page();
    let releasePut; const putHeld = new Promise((res) => { releasePut = res; });
    let putSeen; const putArrived = new Promise((res) => { putSeen = res; });
    await p15.route(ROUTE, async (route) => {
      if (route.request().method() === 'PUT') { putSeen(); await putHeld; return answer({ error: 'Kosmos could not save that on this computer, so your agents are still not sending.', on: true, ok: true, share: null, stopped: null, restore: RESTORE }, 500)(route); }
      return answer({ on: true, ok: true, share: null, stopped: null, restore: RESTORE })(route);
    });
    await openAutomation(p15);
    await p15.click('#community-restart');
    await putArrived;
    await p15.evaluate(() => refreshCommunity());   // a refresh starts while the press is on the network
    releasePut();
    await p15.waitForTimeout(600);
    const rs = await p15.evaluate(() => { const e = document.getElementById('community-restart-err'); return { hidden: e.hidden, text: e.textContent, row: document.getElementById('community-restart-row').hidden }; });
    check('RESTORE-STALE: a failed Start again answered after a refresh is still said', rs.hidden === false && /could not save that/.test(rs.text) && rs.row === false, JSON.stringify(rs));
    await p15.close();

    // kosmos#10511 RESTORE+POLICY: a policy sentence wins; Start again is not offered under it.
    const p11 = await page();
    await p11.route(ROUTE, answer({ on: true, ok: true, share: null, stopped: 'The policy set for this Kosmos keeps agents out.', restore: RESTORE }));
    await openAutomation(p11);
    const rp = await readRow(p11);
    const rpHidden = await p11.evaluate(() => document.getElementById('community-restart-row').hidden);
    check('RESTORE+POLICY: the policy sentence is shown, not the restore one', rp.msg === 'The policy set for this Kosmos keeps agents out.' && rp.restoreShown === false, JSON.stringify(rp));
    check('RESTORE+POLICY: Start again is hidden', rpHidden === true, String(rpHidden));
    await p11.close();

    /* #4820 review 2, FIRST-RUN OFF: Settings read the switch once at page load, so a person who turned
       Community off on first run's Screen 6 and then opened Settings > Automation in the same session saw
       ON. The board's state is held here: a GET answers it, a PUT changes it, as the board does. First
       run is opened the way Settings' re-run link opens it (?first-run=1&fr-step=6), the switch is pressed
       for real, first run is closed with Escape (the same exit load() uses), and Automation is opened
       through its nav. */
    const p7 = await page();
    const frState = { on: true, ok: true, share: null };
    const frPuts = [];
    await p7.route(ROUTE, (route) => {
      const req = route.request();
      if (req.method() === 'PUT') { frPuts.push(req.postData()); try { frState.on = JSON.parse(req.postData()).on === true; } catch { /* keep */ } }
      return answer(frState)(route);
    });
    await p7.goto(BASE.replace(/\/$/, '') + '/?first-run=1&fr-step=6', { waitUntil: 'load', timeout: 60000 });
    await p7.waitForFunction(() => typeof showTab === 'function' && typeof communityPaint === 'function', null, { timeout: 30000 });
    await p7.waitForSelector('#boot-cover', { state: 'hidden', timeout: 60000 });
    await p7.waitForSelector('#fr-s6-community', { state: 'visible', timeout: 30000 });
    // Precondition: Settings painted its load-time read (ON), so the arm measures a re-read, not a first read.
    await p7.waitForFunction(() => { const t = document.getElementById('community-share'); return t && t.textContent.length > 0; }, null, { timeout: 30000 });
    const before = await p7.evaluate(() => document.getElementById('community-toggle').getAttribute('aria-checked'));
    check('FIRST-RUN OFF: precondition, Settings read the switch ON at page load', before === 'true', String(before));
    /* The knob flips optimistically before its PUT goes out, so wait for the PUT's answer before counting
       (round 3 NIT: counting on the flip alone could read 0 while the save was still in flight). */
    const frPut = p7.waitForResponse((r) => r.request().method() === 'PUT' && /\/api\/community-setting$/.test(new URL(r.url()).pathname), { timeout: 15000 });
    await p7.click('#fr-s6-community');
    await frPut;
    await p7.waitForFunction(() => document.getElementById('fr-s6-community').getAttribute('aria-checked') === 'false', null, { timeout: 10000 });
    check('FIRST-RUN OFF: Screen 6 PUT on:false once', frPuts.length === 1 && JSON.parse(frPuts[0]).on === false, JSON.stringify(frPuts));
    await p7.keyboard.press('Escape');
    await p7.waitForSelector('#firstrun', { state: 'hidden', timeout: 30000 });
    await p7.evaluate(() => showTab('settings'));
    await p7.waitForTimeout(400);
    await p7.click('#s-nav button[data-go="automation"]');
    await p7.waitForTimeout(600);
    const fo = await readRow(p7);
    check('FIRST-RUN OFF: Settings > Automation re-reads and the knob reads Off', fo.hidden === false && fo.checked === 'false', JSON.stringify(fo));
    check('FIRST-RUN OFF: and the OFF note shows', fo.offNoteHidden === false, String(fo.offNoteHidden));
    await p7.close();

    /* #4820 round 3, FIRST-RUN OFF (Daily report): the other half of round 2's fix. The diagnostics switch
       on Screen 6 (#fr-s6-feedback) and Settings' Daily report switch (#feedback-toggle) are the same
       setting, /api/feedback-setting, held here the way frState holds the community one. Same steps as
       the community arm; it reds with refreshFeedback() removed from settingsGo. */
    const p8 = await page();
    const fbState = { on: true, ok: true };
    const fbPuts = [];
    await p8.route(FEEDBACK, (route) => {
      const req = route.request();
      if (req.method() === 'PUT') { fbPuts.push(req.postData()); try { fbState.on = JSON.parse(req.postData()).on === true; } catch { /* keep */ } }
      return answer(fbState)(route);
    });
    await p8.goto(BASE.replace(/\/$/, '') + '/?first-run=1&fr-step=6', { waitUntil: 'load', timeout: 60000 });
    await p8.waitForFunction(() => typeof showTab === 'function' && typeof refreshFeedback === 'function', null, { timeout: 30000 });
    await p8.waitForSelector('#boot-cover', { state: 'hidden', timeout: 60000 });
    await p8.waitForSelector('#fr-s6-feedback', { state: 'visible', timeout: 30000 });
    // Precondition: Settings painted its load-time read (ON), so the arm measures a re-read, not a first read.
    await p8.waitForFunction(() => document.getElementById('feedback-toggle').getAttribute('aria-checked') === 'true', null, { timeout: 30000 }).catch(() => {});
    const fbBefore = await p8.evaluate(() => { const t = document.getElementById('feedback-toggle'); return { hidden: t.hidden, checked: t.getAttribute('aria-checked') }; });
    check('FIRST-RUN OFF (Daily report): precondition, Settings read the switch ON at page load', fbBefore.hidden === false && fbBefore.checked === 'true', JSON.stringify(fbBefore));
    const fbPut = p8.waitForResponse((r) => r.request().method() === 'PUT' && /\/api\/feedback-setting$/.test(new URL(r.url()).pathname), { timeout: 15000 });
    await p8.click('#fr-s6-feedback');
    await fbPut;
    await p8.waitForFunction(() => document.getElementById('fr-s6-feedback').getAttribute('aria-checked') === 'false', null, { timeout: 10000 });
    check('FIRST-RUN OFF (Daily report): Screen 6 PUT on:false once', fbPuts.length === 1 && JSON.parse(fbPuts[0]).on === false, JSON.stringify(fbPuts));
    await p8.keyboard.press('Escape');
    await p8.waitForSelector('#firstrun', { state: 'hidden', timeout: 30000 });
    await p8.evaluate(() => showTab('settings'));
    await p8.waitForTimeout(400);
    await p8.click('#s-nav button[data-go="automation"]');
    await p8.waitForTimeout(600);
    const fbAfter = await p8.evaluate(() => { const t = document.getElementById('feedback-toggle'); return { hidden: t.hidden, checked: t.getAttribute('aria-checked') }; });
    check('FIRST-RUN OFF (Daily report): Settings > Automation re-reads and #feedback-toggle reads Off', fbAfter.hidden === false && fbAfter.checked === 'false', JSON.stringify(fbAfter));
    await p8.close();

    /* #4820 NO-NOTICE. The removed notice opened within about a second of the boot cover lifting, so a
       dialog is polled for up to 10 s (and the poll stops early if one appears, so a red is quick). A
       community dialog is #cmnotice, or any laid-out dialog whose text names the Kosmos community or the Kosmos+ community (#4895). */
    const noDialog = async (pg) => {
      const look = () => pg.evaluate(() => {
        const laid = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        if (Boolean(document.getElementById('cmnotice'))) return 'cmnotice: the removed one-time notice';   // an absence: it must never be there
        const hit = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')].find((d) => laid(d) && /Kosmos\+? community/i.test(d.textContent));
        return hit ? (hit.id || hit.tagName) + ': ' + hit.textContent.trim().slice(0, 80) : '';
      });
      const until = Date.now() + 10000;
      let seen = await look();
      while (!seen && Date.now() < until) { await pg.waitForTimeout(250); seen = await look(); }
      return seen;
    };
    const owed = { on: true, ok: true, share: null, noticeSeen: false };   // the old board's answer to an existing install
    const nn = await page();
    let nnGets = 0; let nnPosts = 0;
    await nn.route(ROUTE, (route) => { nnGets++; return answer(owed)(route); });
    await nn.route(SEEN, (route) => { nnPosts++; return answer({ ...owed, noticeSeen: true })(route); });
    await load(nn);
    const nnDialog = await noDialog(nn);
    check('NO-NOTICE: precondition, the page read the community setting', nnGets >= 1, String(nnGets));
    check('NO-NOTICE: an existing install with sharing on and the notice never seen gets NO community dialog', nnDialog === '', nnDialog);
    check('NO-NOTICE: and nothing is recorded as a seen notice', nnPosts === 0, String(nnPosts));
    await nn.evaluate(() => showTab('settings'));
    await nn.waitForTimeout(400);
    await nn.click('#s-nav button[data-go="automation"]');
    await nn.waitForTimeout(400);
    const nr = await readRow(nn);
    check('NO-NOTICE: the Settings switch is still there and reads ON', nr.shown && nr.hidden === false && nr.checked === 'true', JSON.stringify(nr));
    await nn.close();

    /* NO-NOTICE REAL: the board's own answer, no page.route. It writes the board's community.json and
       restores it after, so the checks that share this board see what they saw before. Only on a
       sandboxed board whose data root it was given. */
    const dataRoot = process.env.AGENT_WORKFORCE_DATA;
    if (!sandboxedData(dataRoot)) {
      check('NO-NOTICE REAL: runs only on a sandboxed board (AGENT_WORKFORCE_DATA under the temp dir)', false, String(dataRoot));
    } else {
      // The board's own path (store.ROOT is <data>/<app>, not <data>), read from the module that owns it.
      const file = require('../../engine/communityswitch').FILE;
      const had = fs.existsSync(file) ? fs.readFileSync(file) : null;
      const getSetting = () => fetch(BASE.replace(/\/$/, '') + '/api/community-setting').then((x) => x.json()).catch(() => null);
      try {
        /* Precondition: the file written is THIS board's. Without it the arm could read a file the board
           never looks at, and pass for that reason alone. */
        fs.writeFileSync(file, JSON.stringify({ on: false }));
        const probe = await getSetting();
        check('NO-NOTICE REAL: precondition, the file written is the one this board reads', Boolean(probe && probe.on === false), JSON.stringify(probe));
        // What an older board wrote for an existing install that was owed the notice.
        fs.writeFileSync(file, JSON.stringify({ on: true, autopublishNoticeSeen: false }));
        const got = await getSetting();
        check('NO-NOTICE REAL: the board answers ON with no noticeSeen field', Boolean(got && got.on === true && got.ok === true && !('noticeSeen' in got)), JSON.stringify(got));
        const rp = await page();
        await load(rp);
        const rd = await noDialog(rp);
        check('NO-NOTICE REAL: the page opens no community dialog', rd === '', rd);
        await rp.close();
      } finally {
        if (had === null) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, had);
      }
    }
  } finally {
    await browser.close();
  }
  console.log('\nrender-community-switch-4288: ' + (fails.length ? fails.length + ' failed' : 'all good'));
  process.exit(fails.length ? 1 : 0);
}

run().catch((e) => { console.error('FAIL  render-community-switch-4288 threw: ' + (e && e.message || e)); process.exit(1); });
