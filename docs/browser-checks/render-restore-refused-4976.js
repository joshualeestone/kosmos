'use strict';

/**
 * kosmos#4976: a REFUSED Restore says why. The engine refuses some restores for a reason a retry cannot clear
 * (another agent now holds the folder, #4896; the account folder is gone, #2615), and the page used to drop that
 * reason and say "Restore failed. Try again." for every one of them.
 *
 * Drives the real `paintRemoved()` and the real Restore click against a stubbed /api/removed and a stubbed
 * /api/agent/<name>/restore (no board), and reads the rendered row and #removed-msg.
 *
 * Arms:
 *   refused  : 400 { outcome: 'refused', because } -> the row reads "Not restored" and #removed-msg carries the
 *              reason, first letter raised. No "Try again" anywhere.
 *   CONTROL  : a failure with NO reason (a 500 with no body) -> "Restore failed. Try again." as before, and
 *              #removed-msg does not carry the previous arm's reason. Without this a page that wrote any old sentence
 *              would pass.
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
const WHY = "carl's folder is now connected as dan9, and one folder holds one agent. Remove dan9 first to restore Carl.";
const AGENTS = [
  { name: 'carl9', shownAs: 'Carl', removedAt: '2026-10-01T00:00:00Z', stopped: true, accountFolderGone: false },
  { name: 'mia9', shownAs: 'Mia', removedAt: '2026-10-01T00:00:00Z', stopped: true, accountFolderGone: false },
];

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

  const r = await page.evaluate(async ({ agents, why }) => {
    const realFetch = window.fetch;
    window.fetch = (u, opts) => {
      const url = String(u);
      if (url.indexOf('/api/removed') !== -1) return Promise.resolve({ ok: true, json: async () => ({ agents }) });
      if (url.indexOf('/api/agent/carl9/restore') !== -1) {
        return Promise.resolve({ ok: false, status: 400, json: async () => ({ outcome: 'refused', because: why }) });
      }
      if (url.indexOf('/api/agent/mia9/restore') !== -1) {
        return Promise.resolve({ ok: false, status: 500, json: async () => { throw new Error('no body'); } });
      }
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
    if (!carl || !mia) return { error: 'a Restore control is missing: ' + JSON.stringify({ carl: !!carl, mia: !!mia }) };
    msg.textContent = '';
    carl.click();
    await new Promise((res) => setTimeout(res, 80));
    const refused = { button: (carl.textContent || '').trim(), msg: (msg.textContent || '').trim(), disabled: carl.disabled };
    msg.textContent = '';
    mia.click();
    await new Promise((res) => setTimeout(res, 80));
    const plain = { button: (mia.textContent || '').trim(), msg: (msg.textContent || '').trim() };
    return { refused, plain };
  }, { agents: AGENTS, why: WHY });

  await browser.close();
  const problems = [];
  if (r.error) problems.push(r.error);
  else {
    const want = WHY.charAt(0).toUpperCase() + WHY.slice(1);
    if (r.refused.button !== 'Not restored') problems.push('a refused Restore reads ' + JSON.stringify(r.refused.button) + ', not "Not restored"');
    if (r.refused.msg !== want) problems.push('the refusal reason is not in #removed-msg as the engine wrote it: ' + JSON.stringify(r.refused.msg));
    if (/try again/i.test(r.refused.button + ' ' + r.refused.msg)) problems.push('a refusal a retry cannot clear still says "Try again"');
    if (r.refused.disabled) problems.push('the refused row\'s Restore was left disabled');
    // CONTROL: a failure with no reason keeps the old, true sentence and does not borrow a reason.
    if (r.plain.button !== 'Restore failed. Try again.') problems.push('CONTROL: a reason-less failure reads ' + JSON.stringify(r.plain.button));
    if (/dan9|one folder/i.test(r.plain.msg)) problems.push('CONTROL: a reason-less failure wrote a refusal reason: ' + JSON.stringify(r.plain.msg));
  }
  console.log('  ' + JSON.stringify(r));
  if (problems.length) {
    console.error(`render-restore-refused-4976: ${problems.length} problem(s)`);
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log('render-restore-refused-4976: a refused Restore says "Not restored" and shows the engine\'s reason; a failure with no reason still says "Restore failed. Try again."');
})().catch((err) => {
  console.error('FAIL  render-restore-refused-4976: the check itself threw: ' + (err && err.message ? err.message.split('\n')[0] : err));
  process.exit(1);
});
