'use strict';
// Browser-check-surface: paintCloudUpdateFailed ufail-slot uabort-slot onCloudMachine
/**
 * kosmos#9925, the owner's half of #9909: a Kosmos Cloud nightly update that fails AFTER the pause used to show the
 * owner nothing. The board served the failure (`updateAttempt`, from logs/install.status), but the page read it only
 * in the press overlay, so the morning looked like a skipped night. Now a Cloud board says, in its own slot, that the
 * last update did not finish, that the machine is still on its version and works as before, and what happens next
 * (it tries again each night, said in the viewer's own clock, or press Update in Settings, Updates). No terminal.
 * The shapes are the ones a Cloud box records (engine/update.js readStatusRecord / readStartedRecord):
 *   code 1 "the installer stopped before it could restart the board", 96 (download / paused), 97 (signature), and an
 *   interrupted install (no code, ended, #9884).
 * CONTROLS: nothing for an attempt still under way (endedAt null, #9884), a success (no record), a board already on
 * the newest version (nothing on offer), a stop at the pause (the abort note speaks, this one does not), a plain
 * Linux board and a Mac.
 * HERMETIC: loads web/index.html over file://, no board. Linux and Cloud are the served metas the board writes.
 *
 *   NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-cloud-update-failed-9925.js
 */
const nodePath = require('path');
const { chromium } = require('playwright');

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

const NIGHT = '2026-12-05T08:41:00Z';
const ENDED = '2026-12-05T08:43:10Z';
const SHAPES = {
  code1: { startedAt: NIGHT, endedAt: ENDED, code: 1, because: 'the installer stopped before it could restart the board', log: '/home/kosmos/.local/share/kosmos/logs/install.log' },
  code96: { startedAt: NIGHT, endedAt: ENDED, code: 96, because: 'the update could not be downloaded, or updates are paused for now, so nothing was installed', log: null },
  code97: { startedAt: NIGHT, endedAt: ENDED, code: 97, because: 'the update could not be checked against its signed release, so nothing was installed', log: null },
  interrupted: { startedAt: NIGHT, endedAt: ENDED, code: null, because: 'the update was interrupted before it could finish', log: null },
  underway: { startedAt: NIGHT, endedAt: null, code: null, because: null, log: null },
};
const OFFER = { version: '0.8.47' };

async function arm(browser, kind, ctxOpts) {
  const page = await browser.newPage(Object.assign({ viewport: { width: 1280, height: 1000 } }, ctxOpts || {}));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { window.setInterval = () => 0; });
  await page.goto('file://' + PAGE);
  const got = await page.evaluate(({ k, SHAPES, OFFER }) => {
    const meta = (name, content) => {
      let m = document.querySelector('meta[name="' + name + '"]');
      if (!m) { m = document.createElement('meta'); m.setAttribute('name', name); document.head.appendChild(m); }
      m.setAttribute('content', content);
    };
    if (k === 'linux' || k === 'cloud') meta('kosmos-platform', 'linux');
    if (k === 'cloud') meta('kosmos-cloud-machine', '1');
    if (typeof paintCloudUpdateFailed !== 'function') return { error: 'paintCloudUpdateFailed missing' };
    const slot = () => document.getElementById('ufail-slot');
    if (!slot()) return { error: '#ufail-slot missing' };
    // Review 2: the slot is NOT reset between calls. Every read first paints a real failure (so the slot holds a note),
    // then the case under test, so a hide control also proves the note CLEARS, not only that it never painted.
    const prime = () => paintCloudUpdateFailed({ version: '0.8.46', updateAttempt: SHAPES.code1, update: OFFER, updateManual: null, updateAbort: null });
    const read = (attempt, offer, manual, abort) => {
      const s = slot();
      prime();
      if (k === 'cloud' && !s.textContent.trim()) return { text: 'PRIME DID NOT PAINT', shown: true, role: null };
      paintCloudUpdateFailed({ version: '0.8.46', updateAttempt: attempt, update: offer, updateManual: manual, updateAbort: abort });
      const shown = getComputedStyle(s).display !== 'none' && s.textContent.trim() !== '';
      return { text: s.textContent.replace(/\s+/g, ' ').trim(), shown, role: (s.querySelector('[role]') || {}).getAttribute ? s.querySelector('[role]').getAttribute('role') : null };
    };
    const out = {};
    for (const n of Object.keys(SHAPES)) out[n] = read(SHAPES[n], OFFER, null, null);
    // The two shapes engine/update.js manualOffer gives a Linux board with no button: a command, or a hold.
    out.manualCmd = read(SHAPES.code1, null, { version: '0.8.47', command: 'kosmos update' }, null);
    out.manualHeld = read(SHAPES.code1, null, { version: '0.8.47', held: 'another computer owns this install' }, null);
    // An abort marker from an EARLIER night does not hide a newer failure; one from the same attempt or later does.
    out.olderAbort = read(SHAPES.code1, OFFER, null, { count: 1, reason: 'board-would-not-pause', same: 1, port: 16180, ts: '2026-12-04T08:20:00Z' });
    // Review 3: a board press's start has milliseconds, the marker's ts whole seconds; a stop at the pause in the press's
    // own second is the same attempt and still hides this note.
    out.sameSecondAbort = read(Object.assign({}, SHAPES.code1, { startedAt: '2026-12-05T08:41:00.300Z' }), OFFER, null, { count: 1, reason: 'board-would-not-pause', same: 1, port: 16180, ts: '2026-12-05T08:41:00Z' });
    out.newerAbort = read(SHAPES.code1, OFFER, null, { count: 1, reason: 'board-would-not-pause', same: 1, port: 16180, ts: '2026-12-05T08:50:00Z' });
    out.success = read(null, OFFER, null, null);
    out.current = read(SHAPES.code1, null, null, null);
    out.withAbort = read(SHAPES.code1, OFFER, null, { count: 1, reason: 'board-would-not-pause', same: 1, port: 16180, ts: '' });
    // Then it clears: the next status after a good night carries no record.
    out.cleared = read(null, null, null, null);
    return out;
  }, { k: kind, SHAPES, OFFER });
  await page.close();
  return Object.assign(got, { errors });
}

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  const c = await arm(browser, 'cloud');
  const l = await arm(browser, 'linux');
  const m = await arm(browser, 'mac');
  const cin = await arm(browser, 'cloud', { timezoneId: 'Asia/Kolkata', locale: 'en-GB' });
  if (c.error || l.error || m.error) {
    check('the page has the slot and the function this check drives', false, c.error || l.error || m.error);
  } else {
    const TERMINAL = /kosmos restart|terminal|SSH|install\.log|code \d/i;
    for (const n of ['code1', 'code96', 'code97', 'interrupted']) {
      const t = c[n].text;
      check(`cloud, ${n}: the board says the last update did not finish`, c[n].shown && /did not finish/i.test(t), t);
      check(`cloud, ${n}: still on its version and works as before; agents keep working`, /still on 0\.8\.46/.test(t) && /works as before/.test(t) && /agents keep working/i.test(t), t);
      check(`cloud, ${n}: what happens next, in the viewer's time, and the press`, /tries again by itself each night between .+ and .+ your time/.test(t) && /press Update in Settings, Updates/.test(t), t);
      check(`cloud, ${n}: no terminal, no SSH, no log path or code`, !TERMINAL.test(t), t);
    }
    for (const n of ['manualCmd', 'manualHeld']) {
      check(`cloud, ${n}: no button, so the note still shows and never says press Update`, c[n].shown && /did not finish/.test(c[n].text) && !/press Update/.test(c[n].text) && !TERMINAL.test(c[n].text), c[n].text);
    }
    check('cloud: the headline names no version (the record carries none)', /^The last update did not finish\./.test(c.code1.text) && !/0\.8\.47/.test(c.code1.text), c.code1.text);
    check('cloud: an abort marker from an earlier night does not hide a newer failure', c.olderAbort.shown, c.olderAbort.text);
    check('CONTROL cloud: an abort marker in the same second as a press (ms start, whole-second ts) hides it', !c.sameSecondAbort.shown, c.sameSecondAbort.text);
    check('CONTROL cloud: an abort marker from the same attempt or later hides it', !c.newerAbort.shown, c.newerAbort.text);
    check('cloud: announced politely (role=status)', c.code1.role === 'status', String(c.code1.role));
    // Hard-coded, so the check cannot agree with the product by sharing its code: 08:00 and 10:00 UTC in Kolkata.
    check('cloud, en-GB in Kolkata: "between 13:30 and 15:30 your time"', /between 13:30 and 15:30 your time/.test(cin.code1.text), cin.code1.text);
    check('CONTROL cloud: an attempt still under way (endedAt null) says nothing', !c.underway.shown, c.underway.text);
    check('CONTROL cloud: a success (no record) says nothing', !c.success.shown, c.success.text);
    check('CONTROL cloud: already on the newest version (nothing on offer) says nothing', !c.current.shown, c.current.text);
    check('CONTROL cloud: a stop at the pause leaves the words to the abort note', !c.withAbort.shown, c.withAbort.text);
    check('CONTROL cloud: the note clears on the next status with no failure', !c.cleared.shown, c.cleared.text);
    check('CONTROL plain linux: says nothing', ['code1', 'interrupted'].every((n) => !l[n].shown), l.code1.text);
    check('CONTROL mac: says nothing', ['code1', 'interrupted'].every((n) => !m[n].shown), m.code1.text);
    check('no page errors', c.errors.length + l.errors.length + m.errors.length + cin.errors.length === 0, c.errors.concat(l.errors, m.errors, cin.errors).join(' | '));
  }
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
