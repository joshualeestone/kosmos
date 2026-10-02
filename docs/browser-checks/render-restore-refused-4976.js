'use strict';

/**
 * kosmos#4976: a REFUSED Restore says why. The engine refuses some restores for a reason a retry cannot clear
 * (another agent now holds the folder, #4896; the account folder is gone, #2615), and the page used to drop that
 * reason and say "Restore failed. Try again." for every one of them.
 *
 * Drives the real `paintRemoved()` and the real Restore click against a stubbed /api/removed and a stubbed
 * /api/agent/<name>/restore (no board), and reads the rendered row and #removed-msg.
 *
 * One press sequence on one page, never clearing #removed-msg between presses (review 1: a check that clears the
 * region itself cannot see a page that leaves a stale sentence up or wipes a true one):
 *   1 refused   : 400 { outcome: 'refused', because } -> the row reads "Not restored", its accessible name says what
 *                 pressing it does, and #removed-msg reads "Not restored: <because>" (the engine's own words).
 *   2 CONTROL   : a failure with NO reason (a 500, no body) -> "Restore failed. Try again." on ITS row, and the
 *                 region still carries row 1's refusal (still true: that row is still not restored).
 *   3 blocked   : pressing an unavailable Restore leads with its explanation and KEEPS row 1's refusal.
 *   4 working   : a Restore that works says "Starting <name> again" and keeps BOTH held sentences (both rows are
 *                 still listed and both are still true). Nothing reappears that was not on screen just before.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-restore-refused-4976.js
 */

const nodePath = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  console.log('render-restore-refused-4976: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
/* A real engine sentence (engine/remove.js restoreInner, #2609), not invented text (review 1). */
const WHY = 'Carl ran on an account whose folder is gone (/Users/x/.kosmos-accounts/c), so restoring it now would start it pointing at a directory that no longer exists. Add that account back under the same name first, then restore.';
const AGENTS = [
  { name: 'carl9', shownAs: 'Carl', removedAt: '2026-10-01T00:00:00Z', stopped: true, accountFolderGone: false },
  { name: 'mia9', shownAs: 'Mia', removedAt: '2026-10-01T00:00:00Z', stopped: true, accountFolderGone: false },
  { name: 'gone9', shownAs: 'Gone', removedAt: '2026-10-01T00:00:00Z', stopped: true, accountFolderGone: true },
  { name: 'fay9', shownAs: 'Fay', removedAt: '2026-10-01T00:00:00Z', stopped: true, accountFolderGone: false },
  { name: 'ned9', shownAs: 'Ned', removedAt: '2026-10-01T00:00:00Z', stopped: true, accountFolderGone: false },
];
const WHY2 = 'we could not check which agents use Ned\'s folder, so we did not restore it. Try again in a moment.';

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-restore-refused-4976: could not start a browser'
      + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.goto('file://' + PAGE);

  const r = await page.evaluate(async ({ agents, why, why2 }) => {
    const realFetch = window.fetch;
    window.fetch = (u, opts) => {
      const url = String(u);
      if (url.indexOf('/api/removed') !== -1) return Promise.resolve({ ok: true, json: async () => ({ agents }) });
      if (url.indexOf('/api/agent/carl9/restore') !== -1) {
        if (window.__carlNoReason) return Promise.resolve({ ok: false, status: 500, json: async () => { throw new Error('no body'); } });
        return Promise.resolve({ ok: false, status: 400, json: async () => ({ outcome: 'refused', because: why }) });
      }
      if (url.indexOf('/api/agent/ned9/restore') !== -1) {
        return Promise.resolve({ ok: false, status: 400, json: async () => ({ outcome: 'refused', because: why2 }) });
      }
      if (url.indexOf('/api/agent/mia9/restore') !== -1) {
        return Promise.resolve({ ok: false, status: 500, json: async () => { throw new Error('no body'); } });
      }
      if (url.indexOf('/api/agent/fay9/restore') !== -1) return Promise.resolve({ ok: true, json: async () => ({ outcome: 'restored' }) });
      return realFetch(u, opts);
    };
    if (typeof paintRemoved !== 'function') return { error: 'paintRemoved is not a function' };
    await paintRemoved();
    const toggle = document.getElementById('removed-toggle');
    if (toggle) toggle.click();
    await new Promise((res) => setTimeout(res, 30));
    if (document.getElementById('removed-list').hidden) return { error: 'the removed list is still hidden after the toggle' };
    const btnOf = (shown) => [...document.querySelectorAll('#removed-list [data-restore]')]
      .find((x) => (x.dataset.shownAs || '') === shown);
    const msg = document.getElementById('removed-msg');
    if (!msg) return { error: 'there is no #removed-msg' };
    const carl = btnOf('Carl');
    const mia = btnOf('Mia');
    const fay = btnOf('Fay');
    const gone = [...document.querySelectorAll('#removed-list [data-restore-blocked]')].find((x) => (x.dataset.shownAs || '') === 'Gone');
    if (!carl || !mia || !fay || !gone) return { error: 'a Restore control is missing: ' + JSON.stringify({ carl: !!carl, mia: !!mia, fay: !!fay, gone: !!gone }) };
    const now = () => (msg.textContent || '').trim();
    const wait = () => new Promise((res) => setTimeout(res, 120));
    carl.click(); await wait();
    const s1 = { button: (carl.textContent || '').trim(), label: carl.getAttribute('aria-label') || '', title: carl.getAttribute('title') || '', msg: now(), disabled: carl.disabled };
    mia.click(); await wait();
    const s2 = { button: (mia.textContent || '').trim(), msg: now(), carlTitle: carl.getAttribute('title') || '', miaTitle: mia.getAttribute('title') || '', miaLabel: mia.getAttribute('aria-label') || '' };
    gone.click(); await wait();
    const s3 = { msg: now() };
    fay.click(); await wait();
    const s4 = { msg: now() };
    // Review 2's additions. 5: a SECOND refusal: the region takes the newest, each row keeps its own.
    const ned = btnOf('Ned');
    if (!ned) return { error: 'the Ned row is missing', s1, s2, s3, s4 };
    ned.click(); await wait();
    const s5 = { msg: now(), carlTitle: carl.getAttribute('title') || '', nedTitle: ned.getAttribute('title') || '' };
    // 6: a retry of Carl that fails with NO reason: its refusal name and tooltip must not outlive the press.
    window.__carlNoReason = true;
    carl.click(); await wait();
    const s6 = { button: (carl.textContent || '').trim(), label: carl.getAttribute('aria-label'), title: carl.getAttribute('title') };
    // 7: leave the Agents tab and come back, then press the unavailable row: nothing held may reappear.
    if (typeof showTab !== 'function') return { error: 'showTab is not a function', s1, s2, s3, s4, s5, s6 };
    showTab('settings'); await wait();
    const leftMsg = now();
    showTab('agents'); await wait();
    const gone2 = [...document.querySelectorAll('#removed-list [data-restore-blocked]')].find((x) => (x.dataset.shownAs || '') === 'Gone');
    if (gone2) { gone2.click(); await wait(); }
    const s7 = { leftMsg, msg: now(), pressed: !!gone2 };
    return { s1, s2, s3, s4, s5, s6, s7 };
  }, { agents: AGENTS, why: WHY, why2: WHY2 });

  await browser.close();
  const problems = [];
  if (r.error) problems.push(r.error);
  else {
    const refusal = 'Not restored: ' + WHY;
    if (r.s1.button !== 'Not restored') problems.push('1: a refused Restore reads ' + JSON.stringify(r.s1.button) + ', not "Not restored"');
    if (!/Restore Carl again/.test(r.s1.label)) problems.push('1: the refused control\'s name does not say what pressing it does: ' + JSON.stringify(r.s1.label));
    if (r.s1.msg !== refusal) problems.push('1: #removed-msg is not the engine\'s reason, prefixed: ' + JSON.stringify(r.s1.msg));
    if (/try again/i.test(r.s1.button)) problems.push('1: a refusal a retry cannot clear still says "Try again" on its row');
    if (r.s1.disabled) problems.push('1: the refused row\'s Restore was left disabled');
    // Review 2: the region holds one refusal, so each refused row carries its own reason too.
    if (r.s1.title !== refusal) problems.push('1: the refused row does not carry its own reason (title): ' + JSON.stringify(r.s1.title));
    if (r.s2.carlTitle !== refusal) problems.push('2: row 1 lost its own reason after another row was pressed: ' + JSON.stringify(r.s2.carlTitle));
    if (r.s2.miaTitle || r.s2.miaLabel) problems.push('2 CONTROL: a reason-less failure gave its row a refusal name or tooltip: ' + JSON.stringify([r.s2.miaLabel, r.s2.miaTitle]));
    if (r.s2.button !== 'Restore failed. Try again.') problems.push('2 CONTROL: a reason-less failure reads ' + JSON.stringify(r.s2.button));
    if (r.s2.msg !== refusal) problems.push('2 CONTROL: a reason-less failure changed the region (it must neither invent a reason nor wipe row 1\'s true one): ' + JSON.stringify(r.s2.msg));
    if (!/^Gone cannot be restored yet/.test(r.s3.msg)) problems.push('3: an unavailable press does not lead with its explanation: ' + JSON.stringify(r.s3.msg));
    if (r.s3.msg.indexOf(refusal) === -1) problems.push('3: an unavailable press wiped row 1\'s refusal, which is still true: ' + JSON.stringify(r.s3.msg));
    if (!/^Starting Fay again/.test(r.s4.msg)) problems.push('4: a working restore does not lead with "Starting Fay again": ' + JSON.stringify(r.s4.msg));
    if (r.s4.msg.indexOf(refusal) === -1) problems.push('4: a working restore wiped row 1\'s refusal, which is still true: ' + JSON.stringify(r.s4.msg));
    if (!/Gone cannot be restored yet/.test(r.s4.msg)) problems.push('4: a working restore dropped the blocked explanation while Gone is still blocked: ' + JSON.stringify(r.s4.msg));
    const refusal2 = 'Not restored: ' + WHY2;
    if (!r.s5.msg.startsWith(refusal2)) problems.push('5: a second refusal does not lead the region: ' + JSON.stringify(r.s5.msg));
    if (r.s5.carlTitle !== refusal) problems.push('5: row 1 lost its own reason after a second refusal: ' + JSON.stringify(r.s5.carlTitle));
    if (r.s5.nedTitle !== refusal2) problems.push('5: the second refused row does not carry its own reason: ' + JSON.stringify(r.s5.nedTitle));
    if (r.s6.button !== 'Restore failed. Try again.') problems.push('6: a reason-less retry reads ' + JSON.stringify(r.s6.button));
    if (r.s6.label !== null || r.s6.title !== null) problems.push('6: the earlier refusal\'s name or tooltip outlived the retry: ' + JSON.stringify([r.s6.label, r.s6.title]));
    if (r.s7.leftMsg !== '') problems.push('7: the removed-list message stood under Settings: ' + JSON.stringify(r.s7.leftMsg));
    if (!r.s7.pressed) problems.push('7: the unavailable row was not found after the tab round-trip');
    if (/Not restored:/.test(r.s7.msg)) problems.push('7: a refusal held from before the tab round-trip reappeared: ' + JSON.stringify(r.s7.msg));
    if (!/^Gone cannot be restored yet/.test(r.s7.msg)) problems.push('7: the unavailable press after the round-trip did not explain itself: ' + JSON.stringify(r.s7.msg));
  }
  console.log('  ' + JSON.stringify(r));
  if (problems.length) {
    console.error(`render-restore-refused-4976: ${problems.length} problem(s)`);
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log('render-restore-refused-4976: a refused Restore says "Not restored" and shows the engine\'s reason, which stays up while true through a reason-less failure, an unavailable press and a working restore.');
})().catch((err) => {
  console.error('FAIL  render-restore-refused-4976: the check itself threw: ' + (err && err.message ? err.message.split('\n')[0] : err));
  process.exit(1);
});
