// Browser-check-surface: asblayer asb asb-nudge asb-dot asp asp-ask asp-in asp-say asp-x asp-fold asb-row asb-toggle asb-row-who asb-row-pic asb-row-msg asb-row-models asb-row-state asb-row-setup setup-guide asp-busy asb-act asp-open asp-hide asp-hide-yes asp-hide-no asb-close asb-close-msg d-dmoff d-busy dmoff asbLift
// Browser-check-functions: asbAvatar
'use strict';

/**
 * The setup assistant bubble (#3034, Josh 2026-09-24: 16:05 bottom-right app-wide, context aware;
 * 18:02 "I love it", plus the first-x choice and a Settings switch to bring it back).
 *
 * The board is real (the guide lookup, the setting, the page-context reports); the chat thread is
 * answered by a route here, because delivering to a live agent is the direct-message route's own job
 * and has its own checks. Every "shows only when" arm has a control that shows it from the same state.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-assistant-bubble-3034.js [shots-dir]
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOTS = [];
const mkroot = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-asb-' + tag)); ROOTS.push(d); return d; };
const SANDBOX = mkroot('');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkroot('workers-');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mkroot('config-');
process.env.AGENT_WORKFORCE_LAUNCH = mkroot('launch-');
process.env.AGENT_WORKFORCE_PROJECTS = mkroot('projects-');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';

const { chromium, webkit } = require('playwright');
const fleet = require('../../test-support/fleet');
const srv = require('../../server.js');
const instructions = require('../../engine/instructions');
const setupAssistant = require('../../engine/setup-assistant');
const tipsStore = require('../../engine/tips');

const SHOTS = process.argv[2] || null;
const fail = [];
let pass = 0;
function chk(ok, label, extra) {
  if (ok) { pass++; console.log('PASS  ' + label + (extra ? '  ' + extra : '')); }
  else { fail.push(label); console.log('FAIL  ' + label + (extra ? '  --  ' + extra : '')); }
}

function seedGuide(name) {
  const dir = path.dirname(instructions.fileFor(name));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# ' + name + '\n');
  fs.writeFileSync(path.join(dir, setupAssistant.GUIDE_MARKER), name + '\n');
  setupAssistant.markSetupAssistantSeeded({ name, via: 'browser-check' });
}
const unseed = () => fs.rmSync(setupAssistant.flagPath(), { force: true });

const bubble = (page) => page.evaluate(() => {
  const vis = (id) => { const el = document.getElementById(id); return !!el && !el.hidden && el.getClientRects().length > 0; };
  const b = document.getElementById('asb');
  return { layer: !!document.getElementById('asblayer'), bubble: vis('asb'), nudge: vis('asb-nudge'), panel: vis('asp'), ask: vis('asp-ask'), hide: vis('asp-hide'),
    dot: !!b && !b.querySelector('.asb-dot').hidden && vis('asb'), src: b ? (b.querySelector('img').getAttribute('src') || '') : '' };
});
const waitFor = (page, fn, ms = 6000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true, () => false);

(async () => {
  /* The person's OWN agent called "Josh" (session josh-2) comes first: the guide must be found by its
     session name ("josh"), never by a display name the person's agent can share (B2's picture proves it). */
  fleet.install([fleet.agent('josh-2', { state: 'idle', displayName: 'Josh', role: 'Personal assistant' }),
    fleet.agent('josh', { state: 'idle', displayName: 'Josh', role: 'Setup guide' }),
    fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
  /* Tips quiet: they are their own feature with their own check, and a tip must not cover the corner. */
  fs.writeFileSync(tipsStore.FILE(), JSON.stringify({ seen: [], off: true }));
  unseed();
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const setting = async (patch) => (await fetch(URL + '/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ setupAssistant: patch }) })).json();
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const consoleErrs = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrs.push(m.text()); });
    /* The guide's thread, answered here. */
    let thread = [{ from: 'josh', text: 'Want me to set up your first agent with you?', at: new Date().toISOString() }];
    const sent = [];
    let verdict = { delivery: { state: 'placed' }, recorded: true };
    await page.route('**/api/agent/josh/thread', async (route) => {
      const r = route.request();
      if (r.method() === 'POST') {
        const body = JSON.parse(r.postData() || '{}');
        sent.push(body.text);
        if (verdict.recorded) thread = thread.concat([{ from: 'you', text: body.text, at: new Date().toISOString() }]);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(verdict) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messages: thread, olderCount: 0 }) });
    });
    const pageReports = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/setup-guide/page')) pageReports.push(JSON.parse(r.postData() || '{}')); });
    const boot = async () => {
      await page.goto(URL, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
    };

    // B1: no guide on this computer, so nothing is drawn at all (control: B2, the same board with a guide).
    await boot();
    await page.waitForTimeout(3800);
    const none = await bubble(page);
    chk(!none.layer && !none.bubble, 'B1 with no setup guide, no bubble and no layer', JSON.stringify(none));
    /* #4405: with no guide the Settings switch is STILL there (it is how a person gets one). It shows the setting,
       ON by default (Josh: "has to turn it off"), with a line saying none is set up yet and the one click. It used
       to hide, which left a person with no guide no way to the assistant. */
    await page.evaluate(() => { showTab('settings'); document.querySelector('#s-nav button[data-go="mac"]').click(); });
    chk(await waitFor(page, () => !!document.getElementById('asb-row') && !document.getElementById('asb-row').hidden, 4000),
      'B1 and the Setup assistant switch IS in Settings > Help (#4405: the way to get one)',
      JSON.stringify(await page.evaluate(() => ({ setting: ASB.setting, fr: document.getElementById('firstrun') ? document.getElementById('firstrun').hidden : 'none', box: document.getElementById('tips-box').hidden, row: document.getElementById('asb-row').hidden }))));
    // Josh's picture beside his title, so the row stands out (#4405): a real, loaded image, and his words.
    const who = await page.evaluate(() => { const i = document.querySelector('#asb-row .asb-row-pic'); const b = document.querySelector('#asb-row b');
      return { src: i && i.getAttribute('src'), loaded: !!i && i.complete && i.naturalWidth > 0, w: i && i.getBoundingClientRect().width, title: b && b.textContent }; });
    chk(who.loaded && who.w > 0 && who.w <= 32 && who.title === 'Kosmos Guide', 'B1 the row shows Josh\'s small picture beside "Kosmos Guide"', JSON.stringify(who));
    chk(await page.evaluate(() => document.getElementById('asb-toggle').getAttribute('aria-checked') === 'true'),
      'B1 and it reads ON, the default', await page.evaluate(() => document.getElementById('asb-toggle').getAttribute('aria-checked')));
    chk(await page.evaluate(() => !document.getElementById('asb-row-state').hidden && /not set up on this computer yet/.test(document.getElementById('asb-row-state').textContent)),
      'B1 and it says the Kosmos Guide is not set up yet, with Set it up now');
    // B1b (never had a guide, no model connected): Set it up now tries to make the guide and says why it could not.
    await page.click('#asb-row-setup');
    chk(await waitFor(page, () => /needs a connected AI model/.test(document.getElementById('asb-row-msg').textContent) && !document.getElementById('asb-row-msg').hidden, 6000),
      'B1b with no model: it says a connected model is needed', await page.evaluate(() => document.getElementById('asb-row-msg').textContent));
    chk(await page.evaluate(() => !!document.getElementById('asb-row-models')), 'B1b and it offers the way there (Open AI Models)');
    /* kosmos#8484/#8491: the two answers the board can give besides a missing model. A guide in doubt can be under either
       name, so 'unclear' names both; a refusal that will not clear by waiting carries its own sentence, shown as sent. */
    const notMade = await page.evaluate(() => {
      const m = document.getElementById('asb-row-msg');
      asbSayNotMade({ state: 'unclear', seeded: false });
      const unclear = m.textContent;
      asbSayNotMade({ state: 'refused', seeded: false, because: 'Kosmos did not set up the Kosmos Guide, because the name Josh is in use. Then choose Set it up now.' });
      const held = m.textContent;
      asbSayNotMade({ state: 'refused', seeded: false });
      return { unclear, held, plain: m.textContent };
    });
    chk(/If one of your agents is called Josh or Josh AI, look at it in Agents\.$/.test(notMade.unclear), 'B1b2 an unclear answer names both guide names', notMade.unclear);
    chk(notMade.held === 'Kosmos did not set up the Kosmos Guide, because the name Josh is in use. Then choose Set it up now.', 'B1b2 a refusal with a sentence shows that sentence, not "Try again in a moment"', notMade.held);
    chk(/Try again in a moment\.$/.test(notMade.plain), 'B1b2 CONTROL: a refusal with no sentence still says try again', notMade.plain);
    await page.click('#asb-row-setup');   // back to what B1b left, the no-model line, for the checks after it
    await waitFor(page, () => /needs a connected AI model/.test(document.getElementById('asb-row-msg').textContent), 6000);
    chk(await page.evaluate(() => document.getElementById('asb-row-setup').disabled === false && document.getElementById('asb-toggle').getAttribute('aria-checked') === 'true'),
      'B1b and the button is usable again, the switch still ON');
    // B1c: switching OFF is a real choice even with no guide (recorded, and the not-set-up line goes).
    await page.click('#asb-toggle');
    chk(await waitFor(page, () => document.getElementById('asb-toggle').getAttribute('aria-checked') === 'false' && document.getElementById('asb-row-state').hidden, 4000),
      'B1c switching OFF with no guide is recorded, and the not-set-up line goes');
    await page.click('#asb-toggle');   // back ON (the default) for the arms below
    await waitFor(page, () => document.getElementById('asb-toggle').getAttribute('aria-checked') === 'true', 6000);
    await page.evaluate(() => showTab('agents'));
    /* Asking for the guide on an install without one must not put a failed resource (a 404) in the console:
       every other browser check counts console errors as page errors (it went red in CI once). */
    chk(!consoleErrs.some((t) => /404|Failed to load resource/.test(t)), 'B1 asking for a guide that does not exist logs no failed resource', consoleErrs.join(' | '));

    // B1b: the guide is created AFTER the page loaded (a new install: end of first run, or the first
    // model connecting). The page keeps looking and the bubble arrives without a reload.
    seedGuide('josh');   // the slug, as createAgent records it (production shape, per Renet #3670)
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 15000), 'B1b a guide created after the page loaded shows up without a reload');

    // B2: a guide exists and the setting is on (the default): the bubble with the guide's picture, and the nudge.
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000), 'B2 with a guide, the bubble shows');
    const two = await bubble(page);
    /* #3707: this guide has no picture (the fixture saves none), so the bubble shows its initial on its disc, as its
       board card does, never a broken image. Both <img>s, and each one has really drawn. */
    const face2 = await page.evaluate(() => [document.querySelector('#asb img'), document.querySelector('#asp .asp-h img')].map((i) => ({
      src: (i.getAttribute('src') || '').slice(0, 40), svg: decodeURIComponent(i.getAttribute('src') || ''), drawn: i.complete && i.naturalWidth > 0 })));
    chk(face2.every((x) => x.src.startsWith('data:image/svg+xml') && x.drawn && />J<\/text>/.test(x.svg)), 'B2 with no picture, the guide shows its initial (J) on its disc, not a broken image (#3707)',
      JSON.stringify(face2.map((x) => ({ src: x.src, drawn: x.drawn }))));
    // CONTROL: a guide WITH a picture gets its picture (the same function, the row saying it has one).
    const withPic = await page.evaluate(() => asbAvatar({ sessionName: 'josh', name: 'Josh', hasAvatar: true, avatarVer: 3 }));
    chk(withPic === '/api/agent/josh/avatar?v=3', 'B2 CONTROL: a guide with a picture shows its picture', withPic);
    chk(two.nudge, 'B2 the nudge shows before the person has written to the guide');
    // kosmos#3881 (Josh): the nudge reads exactly "Need help?" (it said "Want help setting up Kosmos?").
    const nudgeText = await page.evaluate(() => (document.getElementById('asb-nudge-go') || {}).textContent || '');
    chk(nudgeText.trim() === 'Need help?', 'B2 the nudge says "Need help?"', JSON.stringify(nudgeText));
    // B2b: the lookup itself, with the person's own "Josh" (session josh-2) placed FIRST: the guide is found by
    // its session name, never by a display name the person's agent can share.
    const b2b = await page.evaluate(() => {
      const keep = LAST;
      LAST = [{ name: 'Josh', sessionName: 'josh-2' }, { name: 'Josh', sessionName: 'josh' }];
      const row = asbGuideRow();
      LAST = keep;
      return row && row.sessionName;
    });
    chk(b2b === 'josh', 'B2b with the person\'s own "Josh" listed first, the guide is still the agent whose session is josh', String(b2b));
    chk(await waitFor(page, () => ASB.heard !== null && ASB.readOnce === true), 'B2 precondition: the first thread read has landed');
    chk(!(await bubble(page)).dot, 'B2 a reply already in the thread does not light the dot on load (control: B6 lights it for a new one)');
    /* Measured from the page's content edge (body.clientWidth). The root reserves a stable scrollbar
       gutter (scrollbar-gutter: stable), and a fixed element sits inside it, as the tip card does. */
    const pos = await page.evaluate(() => { const r = document.getElementById('asb').getBoundingClientRect(); return { right: Math.round(document.body.clientWidth - r.right), bottom: Math.round(document.documentElement.clientHeight - r.bottom) }; });
    chk(pos.right === 16 && pos.bottom === 16, 'B2 it sits in the bottom-right corner', JSON.stringify(pos));
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'bubble-light.png') }); }

    // B2x (#4496, Josh 09-28 15:14-15:15): hold the pointer on the bubble about a second and a small circled X shows at its
    // top-right. The hit area is ONLY the circle: a click just outside it (still inside the X's square box, on the
    // avatar) opens the chat, the circle itself switches the Guide off (Settings > Help), reversibly.
    const xs = async () => page.evaluate(() => {
      const x = document.getElementById('asb-close'), b = document.getElementById('asb');
      const xr = x.getBoundingClientRect(), br = b.getBoundingClientRect();
      return { on: x.classList.contains('on') && getComputedStyle(x).visibility === 'visible', cx: xr.left + xr.width / 2, cy: xr.top + xr.height / 2,
        w: xr.width, bRight: br.right, bTop: br.top, bx: br.left + br.width / 2, by: br.top + br.height / 2, label: x.getAttribute('aria-label') };
    });
    // The stored setting, read back (a GET: an empty POST patch answers without it).
    const saOn = async () => page.evaluate(async () => { const r = await fetch('/api/settings'); const b = await r.json(); return b && b.setupAssistant ? b.setupAssistant.on : 'missing'; });
    chk((await saOn()) === true, 'B2x precondition: the Guide switch reads ON before the X is tried');
    let x0 = await xs();
    chk(!x0.on, 'B2x the X is not shown before a hover', JSON.stringify(x0));
    await page.mouse.move(x0.bx, x0.by); await page.waitForTimeout(300);
    chk(!(await xs()).on, 'B2x a short hover (0.3 s) does not show it yet');
    await page.waitForTimeout(1000);
    x0 = await xs();
    chk(x0.on && x0.w === 20 && Math.abs(x0.cx - (x0.bRight - 4)) <= 1 && Math.abs(x0.cy - (x0.bTop + 4)) <= 1,
      'B2x held about a second, a 20px X shows on the bubble\'s top-right corner', JSON.stringify(x0));
    chk(x0.label === 'Close the Kosmos Guide', 'B2x the X is labelled "Close the Kosmos Guide"', String(x0.label));
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'bubble-x-chromium.png'), clip: { x: 1180, y: 740, width: 100, height: 110 } }); }
    // Tight: a point 11.3px from the X's centre (outside its 10px circle, INSIDE its 20px square box) is the avatar.
    const nearX = { x: x0.cx - 8, y: x0.cy + 8 };
    const hitNear = await page.evaluate((p) => { const e = document.elementFromPoint(p.x, p.y); return e && (e.closest('#asb-close') ? 'x' : e.closest('#asb') ? 'bubble' : e.tagName); }, nearX);
    chk(hitNear === 'bubble', 'B2x just outside the circle (inside its square box) is the avatar, not the X', String(hitNear));
    await page.mouse.click(nearX.x, nearX.y);
    chk(await waitFor(page, () => !document.getElementById('asp').hidden, 4000), 'B2x a click just outside the circle opens the chat');
    chk((await saOn()) === true, 'B2x and it does not switch the Guide off');
    await page.evaluate(() => asbFold());
    chk(await waitFor(page, () => !document.getElementById('asb').hidden && document.getElementById('asp').hidden, 4000), 'B2x precondition: the chat folded back to the bubble');
    // After a fold (which focuses the bubble by script, not by keyboard), a hold shows the X and leaving hides it.
    {
      const fb = await xs();
      await page.mouse.move(fb.bx, fb.by); await page.waitForTimeout(1250);
      const heldOn = (await xs()).on;
      await page.mouse.move(2, 2); await page.waitForTimeout(500);
      const after = await page.evaluate(() => ({ on: document.getElementById('asb-close').classList.contains('on'), focus: document.activeElement && document.activeElement.id }));
      chk(heldOn && !after.on, 'B2x after a fold, a hold shows the X and leaving hides it (the fold\'s focus does not pin it)', JSON.stringify({ heldOn, ...after }));
    }
    // Keyboard: reaching the bubble shows the X at once, and Tab goes on to it.
    await page.mouse.move(2, 2);
    await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });   // the click above left the bubble focused
    let tabs = 0;
    while (tabs < 200 && !(await page.evaluate(() => document.activeElement && document.activeElement.id === 'asb'))) { await page.keyboard.press('Tab'); tabs++; }
    const kb = await page.evaluate(() => document.activeElement && document.activeElement.id === 'asb' && document.getElementById('asb-close').classList.contains('on'));
    await page.keyboard.press('Tab');
    const kb2 = await page.evaluate(() => document.activeElement && document.activeElement.id);
    chk(kb && kb2 === 'asb-close', 'B2x from the keyboard, the X shows when the bubble is reached and Tab goes on to it', JSON.stringify({ kb, kb2, tabs }));
    // Keyboard focus on the X is visible INSIDE its clip (an outline would be cut): its ring changes colour.
    // Read the ring with the keyboard only (a script blur would hide the X and drop focus to the page, which would
    // leave the arm below starting from the wrong place): focused on the X, then Shift+Tab to the bubble (the X stays
    // shown by the bubble's keyboard focus), then Tab back to the X.
    const fRing = await page.evaluate(() => getComputedStyle(document.getElementById('asb-close')).borderTopColor);
    await page.keyboard.press('Shift+Tab');
    const uRing = await page.evaluate(() => ({ c: getComputedStyle(document.getElementById('asb-close')).borderTopColor, focus: document.activeElement && document.activeElement.id }));
    await page.keyboard.press('Tab');
    const back = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, on: document.getElementById('asb-close').classList.contains('on') }));
    chk(uRing.focus === 'asb' && fRing !== uRing.c, 'B2x keyboard focus on the X paints a ring inside its clip', JSON.stringify({ fRing, uRing }));
    chk(back.focus === 'asb-close' && back.on, 'B2x precondition: back on the X from the keyboard, shown', JSON.stringify(back));
    // Keyboard focus leaving backwards (X -> bubble -> the element before it) takes the X away.
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Shift+Tab'); await page.waitForTimeout(100);
    const kbOff = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, on: document.getElementById('asb-close').classList.contains('on') }));
    chk(kbOff.focus !== 'asb' && kbOff.focus !== 'asb-close' && !kbOff.on, 'B2x focus leaving the bubble backwards hides the X', JSON.stringify(kbOff));
    // The circle itself: switches the Guide OFF (recorded) and the bubble goes. Start from nothing shown, so the
    // re-hold below is what shows it (not keyboard focus left over from above).
    await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await page.mouse.move(2, 2); await page.waitForTimeout(400);
    chk(!(await xs()).on, 'B2x precondition: nothing shown before the re-hold');
    x0 = await xs();
    await page.mouse.move(x0.bx, x0.by); await page.waitForTimeout(1250);
    x0 = await xs();
    chk(x0.on, 'B2x the X shows again after a hold');
    // A save that fails keeps the X shown and focused and says so, and records nothing (one refused POST).
    let refusedX = 0;
    const refuseX = (route) => { if (route.request().method() === 'POST' && refusedX === 0) { refusedX++; return route.fulfill({ status: 500, body: '{}' }); } return route.continue(); };
    await page.route('**/api/settings', refuseX);
    await page.mouse.click(x0.cx, x0.cy);
    const failed = await waitFor(page, () => !document.getElementById('asb-close-msg').hidden, 4000);
    const fs2 = await page.evaluate(() => ({ on: document.getElementById('asb-close').classList.contains('on'), focus: document.activeElement && document.activeElement.id, bub: !document.getElementById('asb').hidden }));
    await page.unroute('**/api/settings', refuseX);
    chk(refusedX === 1 && failed && fs2.on && fs2.focus === 'asb-close' && fs2.bub, 'B2x a failed save keeps the X shown and focused, the bubble stays, and says so', JSON.stringify({ refusedX, failed, ...fs2 }));
    chk((await saOn()) === true, 'B2x and nothing was recorded off');
    // The try-again button stays when the pointer leaves after a failed click (it holds focus).
    await page.mouse.move(2, 2); await page.waitForTimeout(500);
    chk(await page.evaluate(() => document.getElementById('asb-close').classList.contains('on')), 'B2x after a failed click, leaving with the pointer keeps the X (try again stays one press away)');
    // The message is filled after it is shown (so a screen reader reads it), and the Settings row is not touched.
    const said = await waitFor(page, () => /could not turn the Kosmos Guide off/.test(document.getElementById('asb-close-msg').textContent), 2000);
    const rowMsg = await page.evaluate(() => { const m = document.getElementById('asb-row-msg'); return m ? { hidden: m.hidden, text: m.textContent } : null; });
    chk(said, 'B2x the failure words arrive in the live region');
    chk(!rowMsg || (rowMsg.hidden && !rowMsg.text), 'B2x the X\'s failure leaves the Settings row\'s message alone', JSON.stringify(rowMsg));
    // A click while a save is already running (the Settings switch mid-save) is a no-op, not a failure: no message.
    await page.evaluate(() => { document.getElementById('asb-close-msg').hidden = true; ASB.turning = true; });
    const busy = await page.evaluate(async () => { document.getElementById('asb-close').click(); await new Promise((r) => setTimeout(r, 300)); return document.getElementById('asb-close-msg').hidden; });
    await page.evaluate(() => { ASB.turning = false; });
    chk(busy === true, 'B2x a click while a save is running says nothing (it is not a failure)');
    chk((await saOn()) === true, 'B2x and that click recorded nothing');
    x0 = await xs();
    // A fresh failure (words showing), then at once a success: the success takes the words away.
    let refusedY = 0;
    const refuseY = (route) => { if (route.request().method() === 'POST' && refusedY === 0) { refusedY++; return route.fulfill({ status: 500, body: '{}' }); } return route.continue(); };
    await page.route('**/api/settings', refuseY);
    await page.mouse.click(x0.cx, x0.cy);
    const shownAgain = await waitFor(page, () => /could not turn the Kosmos Guide off/.test(document.getElementById('asb-close-msg').textContent) && !document.getElementById('asb-close-msg').hidden, 3000);
    await page.unroute('**/api/settings', refuseY);
    chk(refusedY === 1 && shownAgain, 'B2x precondition: a fresh failure is showing its words', JSON.stringify({ refusedY, shownAgain }));
    x0 = await xs();
    await page.mouse.click(x0.cx, x0.cy);
    const msgGone = await waitFor(page, () => document.getElementById('asb-close-msg').hidden, 1500);
    chk(msgGone, 'B2x a success right after a failure takes the failure words away (well inside their 5 s)');
    chk(await waitFor(page, () => document.getElementById('asb').hidden && !document.getElementById('asb-close').classList.contains('on'), 4000),
      'B2x a click on the circle hides the bubble and its X');
    const xOff = await saOn();
    chk(xOff === false, 'B2x and it is recorded as the Kosmos Guide switch OFF', String(xOff));
    // Back ON for the rest of the check (the switch is the way back).
    await setting({ on: true });
    await boot();
    // The bubble needs the guide agent to exist, so its return proves the X deleted nothing.
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000), 'B2x switched back on, the same guide\'s bubble returns (the X deleted nothing)');
    // B2w (#4496): the tight hit area in WEBKIT, the Mac app's engine (the premise the chromium arm cannot prove).
    {
      const wb = await webkit.launch({ headless: process.env.HEADED === '0' });
      try {
        const wp = await wb.newPage({ viewport: { width: 1280, height: 860 } });
        await wp.goto(URL, { waitUntil: 'networkidle' });
        if (await wp.$('#firstrun:not([hidden])')) { await wp.keyboard.press('Escape'); await wp.waitForTimeout(200); }
        const up = await waitFor(wp, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000);
        chk(up, 'B2w precondition: webkit shows the bubble');
        const wbub = await wp.evaluate(() => { const r = document.getElementById('asb').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await wp.mouse.move(wbub.x, wbub.y); await wp.waitForTimeout(1250);
        const wx = await wp.evaluate(() => { const x = document.getElementById('asb-close'); const r = x.getBoundingClientRect(); return { on: x.classList.contains('on'), cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; });
        chk(wx.on, 'B2w webkit shows the X after a hold', JSON.stringify(wx));
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await wp.screenshot({ path: path.join(SHOTS, 'bubble-x-webkit.png'), clip: { x: 1180, y: 740, width: 100, height: 110 } }); }
        const who = await wp.evaluate((p) => { const at = (x, y) => { const e = document.elementFromPoint(x, y); return e && (e.closest('#asb-close') ? 'x' : e.closest('#asb') ? 'bubble' : e.tagName); };
          return { near: at(p.cx - 8, p.cy + 8), centre: at(p.cx, p.cy) }; }, wx);
        chk(who.near === 'bubble' && who.centre === 'x', 'B2w webkit: just outside the circle (inside its square) is the avatar; the centre is the X', JSON.stringify(who));
      } finally { await wb.close(); }
    }

    // B15: the corner is shared. On an agent's page the chat's Send button lives there: the bubble lifts
    // above it, Send is still what the pointer hits, and the open panel does not cover it either.
    await page.evaluate(() => { const a = document.querySelector('#grid [data-agent="beatrix"]'); if (a) a.click(); });
    chk(await waitFor(page, () => { const s = document.getElementById('d-send'); return !!s && s.getClientRects().length > 0; }), 'B15 precondition: an agent page with its Send button');
    await page.waitForTimeout(1700);   // a tick: the bubble re-measures the corner
    const b15 = await page.evaluate(() => {
      const hitAt = (el) => { const r = el.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && !!h.closest('#d-send'); };
      const s = document.getElementById('d-send').getBoundingClientRect(), a = document.getElementById('asb').getBoundingClientRect();
      return { sendReachable: hitAt(document.getElementById('d-send')), overlap: s.left < a.right && s.right > a.left && s.top < a.bottom && s.bottom > a.top, lifted: document.getElementById('asb').style.bottom };
    });
    chk(b15.sendReachable && !b15.overlap, 'B15 on an agent\'s page the bubble sits clear of Send, which still takes the click', JSON.stringify(b15));
    // B15x (#4496): held on the LIFTED bubble, the X sits on the lifted bubble's corner (not where it was at 16/16).
    {
      const lb = await page.evaluate(() => { const r = document.getElementById('asb').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.move(lb.x, lb.y); await page.waitForTimeout(1250);
      const lx = await page.evaluate(() => { const x = document.getElementById('asb-close'), b = document.getElementById('asb'); const xr = x.getBoundingClientRect(), br = b.getBoundingClientRect();
        return { on: x.classList.contains('on'), cx: xr.left + xr.width / 2, cy: xr.top + xr.height / 2, bRight: br.right, bTop: br.top, lifted: b.style.bottom }; });
      chk(lx.on && parseFloat(lx.lifted) > 16 && Math.abs(lx.cx - (lx.bRight - 4)) <= 1 && Math.abs(lx.cy - (lx.bTop + 4)) <= 1,
        'B15x on a lifted bubble the X sits on its corner', JSON.stringify(lx));
      await page.mouse.move(2, 2); await page.waitForTimeout(400);
    }
    /* B15n (kosmos#10837): the lines at an agent page's message box are words, not controls, and the bubble and its
       "Need help?" sat over the one that says why it cannot send. Every arm sets its line and measures in ONE evaluate
       (the page's own thread repaint cannot land between), and every arm first measures the line against the bubble
       and the nudge where they sat BEFORE the line appeared (over Send alone), so each one proves its line really was
       in the way, and a pass is the lift's doing rather than the line sitting elsewhere. */
    {
      const saved = await page.evaluate(() => { const off = document.getElementById('d-dmoff'), busy = document.getElementById('d-busy');
        return { g: ASB.nudgeGone, w: ASB.wroteOnce, r: ASB.readOnce, offText: off.textContent, offHidden: off.hidden, busyHtml: busy.innerHTML, busyHidden: busy.hidden }; });
      const REASON = 'Beatrix cannot be handed a message: there is no Claude running in its window right now, so anything we typed would be run as a command instead of read.';
      /* `id`: the line to show; `text`: its words. Returns where things were before (pre) and after the paint. */
      const arm = (id, text, toTop) => page.evaluate(([id, t, toTop]) => {
        const off = document.getElementById('d-dmoff'), busy = document.getElementById('d-busy');
        off.hidden = true; off.textContent = ''; busy.hidden = true; busy.textContent = '';
        ASB.nudgeGone = false; ASB.wroteOnce = false; ASB.readOnce = true;
        asbPaint();   // the place over Send alone, nudge up
        const R = (r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height });
        const box = (e) => { if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width >= 1 && r.height >= 1 ? R(r) : null; };
        const hits = (a, b) => !!a && !!b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
        const words = (e) => { const rg = document.createRange(); rg.selectNodeContents(e); return Array.from(rg.getClientRects()).filter((x) => x.width >= 1).map(R); };
        const asb = document.getElementById('asb'), nudgeEl = document.getElementById('asb-nudge');
        const before = asb.style.bottom, bub0 = box(asb), nudge0 = box(nudgeEl);
        const el = document.getElementById(id);
        el.textContent = t; el.hidden = false;
        // toTop (the short-window arm): the person has scrolled the notice up to the window's top. scrollIntoView
        // alone stops below the sticky header (the page's scroll-padding-top), so the scroller that moved is then
        // scrolled on by what is left, as a wheel would. Every scroller's place is kept and put back after the
        // measure, so the later arms see the page as it was.
        const kept = [];
        if (toTop) {
          for (let e = el.parentElement; e; e = e.parentElement) kept.push([e, e.scrollTop]);
          el.scrollIntoView({ block: 'start' });
          const moved = kept.find(([e, y]) => e.scrollTop !== y);
          if (moved) moved[0].scrollTop += el.getBoundingClientRect().top;
        }
        const line0 = box(el), words0 = words(el);
        const pre = { boxHit: hits(bub0, line0) || hits(nudge0, line0), wordsHit: words0.some((w) => hits(bub0, w) || hits(nudge0, w)),
          inView: !!line0 && line0.t >= 0 && line0.b <= innerHeight, atTop: !!line0 && line0.t >= 0 && line0.t <= 8 };
        asbPaint();
        const bub = box(asb), nudge = box(nudgeEl), line = box(el), ws = words(el), send = box(document.getElementById('d-send'));
        const f = nudge && nudge.t < bub.t ? bub.t - nudge.t : 0;
        const scrolled = kept.some(([e, y]) => e.scrollTop !== y);
        for (const [e, y] of kept) e.scrollTop = y;
        return { before, scrolled, lifted: asb.style.bottom, pre, bub, nudge, line, vh: innerHeight, vw: innerWidth,
          cap: Math.round(Math.max(16, innerHeight - asb.offsetHeight - f - 12)),
          over: (id === 'd-dmoff' ? [line] : ws).some((w) => hits(bub, w) || hits(nudge, w)), sendOver: hits(bub, send), send: !!send };
      }, [id, text, !!toTop]);
      const up = (x) => parseFloat(x.lifted) > (parseFloat(x.before) || 16);
      // The notice, with the engine's long reason: in the way before, clear after, by a lift.
      const n = await arm('d-dmoff', REASON);
      chk(!!n.nudge && n.pre.boxHit, 'B15n precondition: the notice sat under the bubble or "Need help?" before it rose', JSON.stringify(n));
      chk(!n.over && up(n), 'B15n the bubble and "Need help?" rise clear of the notice above the message box', JSON.stringify(n));
      // CONTROL: the same notice with no words is still a bordered box in the way, and does not lift.
      const e = await arm('d-dmoff', '');
      chk(e.pre.boxHit && e.lifted === e.before, 'B15n CONTROL: the notice with no words (a box with height, in the way) does not lift the bubble', JSON.stringify(e));
      // The working line is measured by its words: a short one whose box (not its words) is in the way stays put; a long one lifts.
      const bs = await arm('d-busy', 'Beatrix is working.');
      chk(bs.pre.boxHit && !bs.pre.wordsHit && bs.lifted === bs.before, 'B15n a short working line whose box, but not its words, is in the way does not lift the bubble', JSON.stringify(bs));
      const bl = await arm('d-busy', REASON + ' ' + REASON);
      chk(bl.pre.wordsHit && up(bl) && !bl.over, 'B15n a working line whose words are in the way lifts the bubble clear of them', JSON.stringify(bl));
      /* CONTROL: a form message elsewhere (not one of the message-box lines), right under the bubble, keeps the old
         behaviour: the bubble floats over it rather than climbing. */
      const other = await page.evaluate(() => {
        const off = document.getElementById('d-dmoff'), busy = document.getElementById('d-busy');
        off.hidden = true; off.textContent = ''; busy.hidden = true; busy.textContent = ''; asbPaint();   // back over Send alone
        const asb = document.getElementById('asb'), before = asb.style.bottom, a = asb.getBoundingClientRect();
        const p = document.createElement('p'); p.className = 'fmsg'; p.dataset.check = 'b15n'; p.textContent = 'Saved. This line is somewhere else on the page.';
        p.style.cssText = 'position:fixed;right:0;width:320px;margin:0;top:' + Math.round(a.top + 10) + 'px';
        document.body.appendChild(p);
        const pb = p.getBoundingClientRect();
        const preHit = pb.left < a.right && pb.right > a.left && pb.top < a.bottom && pb.bottom > a.top;
        asbPaint();
        const after = asb.style.bottom; p.remove(); asbPaint();
        return { before, after, preHit };
      });
      chk(other.preHit && other.after === other.before, 'B15n CONTROL: a form message elsewhere under the bubble does not lift it', JSON.stringify(other));
      /* A short window: the notice asks for more lift than the window allows, so the cap decides, and the bubble and
         "Need help?" stay wholly on screen. Measured (two closing runs): on this page the notice is laid out at a fixed
         place from the top (y 192 at 300px and at 160px alike), below a short window, so neither a longer notice nor a
         shorter window brings it up. A person scrolls it up: the arm scrolls the notice to the window's top and asks
         about 300px against a cap of about 236. scrollIntoView alone stopped its top at 112 at eight reasons and at
         fourteen alike (the page's scroll-padding-top keeps it below the sticky header), so the arm scrolls on from
         there. Fourteen reasons keep the notice taller than the window once it is at the top. */
      await page.setViewportSize({ width: 1280, height: 300 });
      await page.waitForTimeout(300);
      const sh = await arm('d-dmoff', Array(14).fill(REASON).join(' '), true);
      chk(sh.scrolled && sh.pre.atTop && sh.pre.boxHit && parseFloat(sh.lifted) === sh.cap, 'B15n precondition: on a 300px-high window, the notice scrolled to the top asks for more lift than the cap', JSON.stringify(sh));
      chk(!!sh.bub && !!sh.nudge && sh.bub.t >= 0 && sh.nudge.t >= 0 && sh.bub.b <= sh.vh && sh.nudge.b <= sh.vh,
        'B15n on a short window the cap keeps the bubble and "Need help?" wholly on screen (the nudge by its geometry; its own cap term is a guard)', JSON.stringify(sh));
      /* Narrow: below 40rem the stylesheet hides the nudge while its hidden flag stays false; counting its empty box
         once pinned every lift to 16px. */
      await page.setViewportSize({ width: 500, height: 860 });
      await page.waitForTimeout(300);
      const w = await arm('d-dmoff', REASON);
      chk(w.vw === 500 && !w.nudge && w.pre.boxHit && w.pre.inView && w.send, 'B15n precondition: on a narrow window the notice is in view and in the bubble\'s way, the nudge hidden', JSON.stringify(w));
      chk(up(w) && parseFloat(w.lifted) > 16 && !w.over && !w.sendOver, 'B15n on a narrow window the bubble still rises clear of the notice and Send', JSON.stringify(w));
      await page.setViewportSize({ width: 1280, height: 860 });
      await page.waitForTimeout(300);
      const back = await page.evaluate((v) => {
        const off = document.getElementById('d-dmoff'), busy = document.getElementById('d-busy');
        off.textContent = v.offText; off.hidden = v.offHidden; busy.innerHTML = v.busyHtml; busy.hidden = v.busyHidden;
        ASB.nudgeGone = v.g; ASB.wroteOnce = v.w; ASB.readOnce = v.r; asbPaint();
        return document.getElementById('asb').style.bottom;
      }, saved);
      chk(back === n.before, 'B15n with the lines gone and the window back, the bubble returns to where it sat over Send', JSON.stringify({ back, before: n.before }));
    }
    await page.click('#asb');
    await page.waitForTimeout(300);
    const b15p = await page.evaluate(() => { const r = document.getElementById('d-send').getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && !!h.closest('#d-send'); });
    chk(b15p, 'B15 with the chat open, the page\'s Send button is still reachable');
    await page.click('#asp-fold');
    // B17: a short window. The lift is capped, so the bubble and the open chat stay wholly on screen.
    await page.setViewportSize({ width: 1280, height: 420 });
    /* A tall control in the corner. The bubble only clips it, so it no longer climbs it (Josh 2026-09-25: the
       chat stays in the corner); either way the bubble and the open chat must stay on screen. */
    await page.evaluate(() => { const t = document.createElement('button'); t.dataset.check = 'b17'; t.textContent = 'tall'; t.style.cssText = 'position:fixed;right:0;bottom:0;width:120px;height:380px;z-index:1'; document.body.appendChild(t); });
    await page.waitForTimeout(1700);
    const b17 = await page.evaluate(() => { const r = document.getElementById('asb').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight }; });
    await page.click('#asb');
    await page.waitForTimeout(300);
    const b17p = await page.evaluate(() => { const r = document.getElementById('asp').getBoundingClientRect(); const h = document.querySelector('.apphead').getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, head: Math.round(Math.max(0, h.bottom)) }; });
    chk(b17.top >= 0 && b17.bottom <= b17.vh && b17p.top >= 0 && b17p.bottom <= b17p.vh, 'B17 on a short window the lifted bubble and the open chat stay on screen', JSON.stringify({ b17, b17p }));
    /* Josh 2026-09-25: the chat keeps to the bubble's corner and gives up height, never sliding up under the header. */
    chk(b17p.top >= b17p.head, 'B17 and the open chat never runs under the header bar', JSON.stringify(b17p));
    await page.click('#asp-fold');
    await page.evaluate(() => document.querySelector('[data-check="b17"]').remove());
    await page.setViewportSize({ width: 1280, height: 860 });
    // B31 (#3821, Josh 2026-09-25 16:25 on Windows): the open chat sits where the bubble was, its bottom-right on the
    // bubble's, growing upward below the header, at every window height. A wide control in the bottom band beside the
    // bubble (his Settings page's "+ Add a provider") used to lift it to just under the header; it must not now.
    // CONTROL: the folded bubble is at the same corner in each size, so the arm reads the panel against a known place.
    await page.evaluate(() => showTab('settings'));   // Josh's screen: Settings, nothing in the bubble's own corner
    await page.evaluate(() => { const t = document.createElement('button'); t.dataset.check = 'b31'; t.textContent = 'Add a provider';
      t.style.cssText = 'position:fixed;right:90px;bottom:120px;width:560px;height:42px;z-index:1'; document.body.appendChild(t); });
    const got31 = [];
    for (const [w, h] of [[1520, 858], [1280, 720], [1280, 1200]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(1700);   // a tick: the bubble re-measures the corner
      /* From the page's right edge (clientWidth): Settings scrolls, and the tab layout keeps a scrollbar gutter. */
      const bub31 = await page.evaluate(() => { const r = document.getElementById('asb').getBoundingClientRect(); return { right: Math.round(document.documentElement.clientWidth - r.right), bottom: Math.round(innerHeight - r.bottom) }; });
      await page.click('#asb');
      await page.waitForTimeout(300);
      const p31 = await page.evaluate(() => { const r = document.getElementById('asp').getBoundingClientRect(); const hd = document.querySelector('.apphead').getBoundingClientRect();
        return { right: Math.round(document.documentElement.clientWidth - r.right), bottom: Math.round(innerHeight - r.bottom), top: Math.round(r.top), head: Math.round(hd.bottom), h: Math.round(r.height) }; });
      got31.push({ w, h, bub31, p31 });
      await page.click('#asp-fold');
      await page.waitForTimeout(200);
    }
    /* The right offset is not a fixed number: it depends on whether this machine draws a scrollbar in the gutter the
       tab layout reserves. What is fixed is that the bubble keeps one corner at every size, 16px from the bottom. */
    chk(got31.every((g) => g.bub31.bottom === 16 && g.bub31.right === got31[0].bub31.right && g.bub31.right >= 16 && g.bub31.right <= 32),
      'B31 CONTROL: the folded bubble keeps one bottom-right corner at each size, 16px from the bottom', JSON.stringify(got31.map((g) => g.bub31)));
    chk(got31.every((g) => g.p31.right === g.bub31.right && g.p31.bottom === g.bub31.bottom && g.p31.top >= g.p31.head && g.p31.h >= 160),
      'B31 the open chat sits on the bubble\'s corner and grows upward below the header, at 1520x858, 1280x720 and 1280x1200 (#3821)', JSON.stringify(got31.map((g) => ({ w: g.w, h: g.h, p: g.p31 }))));
    if (SHOTS) { await page.setViewportSize({ width: 1520, height: 858 }); await page.waitForTimeout(1700); await page.click('#asb'); await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, 'panel-anchored-1520x858.png') }); await page.click('#asp-fold'); }
    await page.evaluate(() => document.querySelector('[data-check="b31"]').remove());
    await page.setViewportSize({ width: 1280, height: 860 });
    // B32 (#3821 review): the chat opened on an agent's page (the bubble lifted over Send), then Settings with it still
    // open: the chat comes down to the bubble's corner there, rather than keeping the agent page's lift.
    await page.evaluate(() => { showTab('agents'); const a = document.querySelector('#grid [data-agent="beatrix"]'); if (a) a.click(); });
    await waitFor(page, () => { const s2 = document.getElementById('d-send'); return !!s2 && s2.getClientRects().length > 0; });
    await page.waitForTimeout(1700);
    await page.click('#asb');
    await page.waitForTimeout(300);
    const up32 = await page.evaluate(() => Math.round(innerHeight - document.getElementById('asp').getBoundingClientRect().bottom));
    await page.evaluate(() => showTab('settings'));
    await page.waitForTimeout(1700);   // a tick of the assistant
    const down32 = await page.evaluate(() => ({ open: !document.getElementById('asp').hidden, bottom: Math.round(innerHeight - document.getElementById('asp').getBoundingClientRect().bottom) }));
    chk(up32 > 40 && down32.open && down32.bottom === 16, 'B32 an open chat follows the bubble when the page under it changes (lifted over Send, then down on Settings)', JSON.stringify({ up32, down32 }));
    await page.click('#asp-fold');
    await page.evaluate(() => showTab('agents'));
    await page.waitForTimeout(300);

    // B3: clicking it opens the chat in place, headed Josh and tagged as AI, and tells the guide the screen.
    pageReports.length = 0;
    /* A card-sized control under the corner (a board full of agent cards): the bubble dodged it, and the chat dodged
       anything in the bottom band, so both climbed toward the header. Now both stay in the corner over it. */
    await page.evaluate(() => { const t = document.createElement('button'); t.dataset.check = 'b3band'; t.textContent = 'card'; t.style.cssText = 'position:fixed;right:0;bottom:0;width:280px;height:250px;z-index:1'; document.body.appendChild(t); });
    await page.waitForTimeout(1700);   // a tick: the bubble re-measures the corner
    const b3bub = await page.evaluate(() => { const r = document.getElementById('asb').getBoundingClientRect(); return { right: Math.round(r.right), bottom: Math.round(r.bottom), fromBottom: Math.round(document.documentElement.clientHeight - r.bottom) }; });
    chk(b3bub.fromBottom === 16, 'B3 a card under the corner does not push the bubble up (it only clips the card)', JSON.stringify(b3bub));
    await page.click('#asb');
    chk(await waitFor(page, () => !document.getElementById('asp').hidden), 'B3 the chat opens');
    /* Josh 2026-09-25: it pops up in the bottom-right corner like a support chat, its bottom-right corner where the
       bubble was, growing up and left; not pinned under the header (a board full of cards used to push it there). */
    const b3pan = await page.evaluate(() => { const r = document.getElementById('asp').getBoundingClientRect(); const h = document.querySelector('.apphead').getBoundingClientRect();
      return { right: Math.round(r.right), bottom: Math.round(r.bottom), top: Math.round(r.top), height: Math.round(r.height), head: Math.round(Math.max(0, h.bottom)) }; });
    chk(Math.abs(b3pan.right - b3bub.right) <= 1 && Math.abs(b3pan.bottom - b3bub.bottom) <= 1 && b3pan.top > b3pan.head && b3pan.height === 420,
      'B3 the chat opens in the bottom-right corner, its corner where the bubble was, at full height below the header', JSON.stringify({ b3bub, b3pan }));
    await page.evaluate(() => document.querySelector('[data-check="b3band"]').remove());
    await waitFor(page, () => document.querySelectorAll('#asp-th .asp-m.him').length > 0);   // the thread's first read
    const head = await page.evaluate(() => {
      const note = document.querySelector('.asp-note');
      const him = [...document.querySelectorAll('#asp-th .asp-m.him')], you = document.querySelector('#asp-th .asp-m.you');
      const rs = getComputedStyle(document.documentElement);
      return { who: document.querySelector('.asp-who b').textContent, tag: !!document.querySelector('#asp .asp-tag'),
        note: note ? note.textContent : '', noteShown: !!note && getComputedStyle(note).display !== 'none',
        him: him.map((m) => m.textContent), place: document.getElementById('asp-say').placeholder,
        himBg: him[0] ? getComputedStyle(him[0]).backgroundColor : null, agentMsg: rs.getPropertyValue('--agent-msg').trim(),
        focus: document.activeElement && document.activeElement.id };
    });
    /* #3738 (Josh 08:51): "Josh, Kosmos Guide", no pill, no footer, one opening message, the new placeholder. */
    chk(head.who === 'Josh, Kosmos Guide' && !head.tag && !head.noteShown, 'B3 headed "Josh, Kosmos Guide", with no pill and no footer line (#3738)', JSON.stringify(head));
    chk(head.him[0] === 'Hi I\'m Josh, an AI Assistant to help you get your Kosmos setup. I am context aware, so I can help with whatever screen you are stuck on or even with troubleshooting agents. What can I help you with?' && head.him.length === 2 && head.place === 'Ask about Kosmos\u2026',
      'B3 the opening message (Josh\'s words, #3947) is the first guide bubble, then the thread; the box says "Ask about Kosmos..."', JSON.stringify(head));
    chk(head.focus === 'asp-say', 'B3 and puts the cursor in the box', JSON.stringify(head));
    /* The two lines Josh cut are gone from the page, its scripts included, so no template or fallback can bring
       one back (a starting note in the panel's markup carried one after the paint had dropped it). */
    const cut = await page.evaluate(() => { const h = document.documentElement.innerHTML; return ['Hi, I built Kosmos', 'An AI that knows Kosmos', 'AI guide. Ask me anything'].filter((w) => h.includes(w)); });
    chk(cut.length === 0, 'B3 none of the cut lines is anywhere in the page (#3738, #3947)', JSON.stringify(cut));
    /* The guide's bubble is the DM's agent cream (the same token, read, not a copy of its value). */
    chk(await page.evaluate(() => { const t = document.createElement('div'); t.style.background = 'var(--agent-msg)'; document.body.appendChild(t); const v = getComputedStyle(t).backgroundColor; t.remove();
      return v === getComputedStyle(document.querySelector('#asp-th .asp-m.him')).backgroundColor; }), 'B3 the guide\'s bubbles are the DM agent cream (--agent-msg)', JSON.stringify(head));
    for (let i = 0; i < 8 && !pageReports.some((p) => p.screen === 'board'); i++) await page.waitForTimeout(250);
    chk(pageReports.some((p) => p.screen === 'board'), 'B3 the guide is told the person is on the board', JSON.stringify(pageReports));
    const usable = await page.evaluate(() => { const b = document.getElementById('new-agent') || document.getElementById('rail-agents-new'); const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && !!hit.closest('#new-agent, #rail-agents-new'); });
    chk(usable, 'B3 the page stays usable beside it (New agent is still under the pointer)');
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, 'panel-light.png') });
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.screenshot({ path: path.join(SHOTS, 'panel-dark.png') });
      await page.emulateMedia({ colorScheme: 'light' });
    }

    // B4: moving to another screen while it is open tells the guide the new one.
    pageReports.length = 0;
    await page.click('#tabs [data-tab="projects"]');
    for (let i = 0; i < 12 && !pageReports.some((p) => p.screen === 'projects'); i++) await page.waitForTimeout(250);
    chk(pageReports.some((p) => p.screen === 'projects'), 'B4 the guide is told when the screen changes', JSON.stringify(pageReports));
    await page.click('#tabs [data-tab="agents"]');

    // B5: sending goes to the guide's own thread, the box empties, and the nudge never returns.
    await page.fill('#asp-say', 'How do I make an agent?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => [...document.querySelectorAll('#asp-th .asp-m.you')].some((m) => m.textContent === 'How do I make an agent?')), 'B5 the message shows in the chat');
    chk(await page.evaluate(() => { const t = document.createElement('div'); t.style.background = 'var(--usermsg-tint)'; document.body.appendChild(t); const v = getComputedStyle(t).backgroundColor; t.remove();
      return v === getComputedStyle(document.querySelector('#asp-th .asp-m.you')).backgroundColor; }), 'B5 the person\'s bubble is the DM blue (--usermsg-tint, #3738)');
    chk(sent.length === 1 && sent[0] === 'How do I make an agent?' && await page.evaluate(() => document.getElementById('asp-say').value === ''), 'B5 it went to the guide\'s thread once and the box emptied', JSON.stringify(sent));

    // B5b: unconfirmed and NOT kept in the thread: the box is the only copy, so the words stay, and it says so.
    verdict = { delivery: { state: 'unconfirmed' }, recorded: false };
    await page.fill('#asp-say', 'Is it working?');
    await page.keyboard.press('Enter');
    await waitFor(page, () => /still in the box/.test(document.getElementById('asp-msg').textContent));
    await waitFor(page, () => ASB.sending === false);   // the send (and its re-read) has finished before the next
    const b5b = await page.evaluate(() => ({ box: document.getElementById('asp-say').value, msg: document.getElementById('asp-msg').textContent }));
    chk(b5b.box === 'Is it working?' && /still in the box/.test(b5b.msg), 'B5b an unconfirmed send that was not kept leaves the words in the box and says so', JSON.stringify(b5b));
    // B5c: could_not keeps them too, with the reason as a sentence.
    verdict = { delivery: { state: 'could_not', because: 'the assistant is not running' }, recorded: false };
    await page.keyboard.press('Enter');
    await waitFor(page, () => /could not get that/.test(document.getElementById('asp-msg').textContent));
    await waitFor(page, () => ASB.sending === false);
    const b5c = await page.evaluate(() => ({ box: document.getElementById('asp-say').value, msg: document.getElementById('asp-msg').textContent }));
    chk(b5c.box === 'Is it working?' && /The assistant is not running/.test(b5c.msg), 'B5c a send that could not go keeps the words and gives the reason', JSON.stringify(b5c));
    verdict = { delivery: { state: 'placed' }, recorded: true };
    await page.fill('#asp-say', '');

    // B6: the minus folds it back to the bubble; a reply while folded lights the dot; opening clears it.
    await page.click('#asp-fold');
    const folded = await bubble(page);
    chk(!folded.panel && folded.bubble && !folded.nudge, 'B6 the minus folds it to the bubble, and the nudge is gone for good after writing', JSON.stringify(folded));
    chk(!folded.dot, 'B6 CONTROL: no dot before a reply');
    thread = thread.concat([{ from: 'josh', text: 'Click New agent, top left.', at: new Date().toISOString() }]);
    await page.evaluate(() => asbPoll(true));
    chk((await bubble(page)).dot, 'B6 a reply while folded lights the gold dot');
    /* The reply was timed when the dot lit; opening the chat later keeps that time (a fresh stamp would hide a real
       "working" until the next board snapshot). */
    const litAt = await page.evaluate(() => ASB.heardAt);
    await page.waitForTimeout(60);
    await page.click('#asb');
    await page.waitForTimeout(300);
    chk(litAt > 0 && await page.evaluate((t) => ASB.heardAt === t, litAt), 'B6 opening keeps the time the reply landed, not the time it was opened', String(litAt));
    chk(!(await bubble(page)).dot && await page.evaluate(() => [...document.querySelectorAll('#asp-th .asp-m.him:not(.asp-open)')].length === 2), 'B6 opening it shows the reply and clears the dot');

    // B20 (#3733, Josh 08:23): while the guide is working on a reply, the chat shows the app's working row (the same
    // .act dots and "is working" the agent page uses) and the folded bubble shows the dots, so a message does not
    // feel lost. CONTROL: idle, neither shows.
    const guideState = (st) => fleet.install([fleet.agent('josh-2', { state: 'idle', displayName: 'Josh', role: 'Personal assistant' }),
      fleet.agent('josh', { state: st, displayName: 'Josh', role: 'Setup guide' }),
      fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
    /* A thread long enough to scroll, read to its end, so the arms below can see whether the row pushes a reply out of view. */
    for (let i = 0; i < 12; i++) thread = thread.concat([{ from: i % 2 ? 'josh' : 'you', text: 'Line ' + i + ' of an earlier conversation.', at: new Date().toISOString() }]);
    await page.evaluate(() => asbPoll(true));
    await page.evaluate(() => { const th = document.getElementById('asp-th'); th.scrollTop = th.scrollHeight; });
    chk(await page.evaluate(() => { const th = document.getElementById('asp-th'); return th.scrollHeight > th.clientHeight + 40; }), 'B20 precondition: the thread scrolls');
    guideState('working');
    chk(await waitFor(page, () => { const b = document.getElementById('asp-busy'); return !!b && !b.hidden && b.querySelectorAll('.act i').length === 3 && /Josh is working/.test(b.textContent); }, 12000),
      'B20 the guide working: the open chat shows the working row', await page.evaluate(() => document.getElementById('asp-busy').outerHTML.slice(0, 200)));
    /* The row took the thread's height as it showed: the thread, at its end before, is still at its end. */
    const atEnd20 = await page.evaluate(() => { const th = document.getElementById('asp-th'); return Math.round(th.scrollHeight - th.scrollTop - th.clientHeight); });
    chk(atEnd20 <= 2, 'B20 as the working row shows, the thread stays at its end (its last message is not under the row)', 'from end: ' + atEnd20);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'asb-working-open.png') }); }
    // B20: the dots keep ONE node across paints (#3421): a rebuilt node restarts their loop every tick.
    await page.evaluate(() => { document.querySelector('#asp-busy .act').__kept = true; });
    await page.waitForTimeout(3500);
    chk(await page.evaluate(() => !!document.querySelector('#asp-busy .act') && document.querySelector('#asp-busy .act').__kept === true), 'B20 the working dots are not rebuilt across ticks (one continuous animation)');
    // B20: a reply that lands while the board still says working: the row steps aside for it.
    thread = thread.concat([{ from: 'josh', text: 'Here you go.', at: new Date().toISOString() }]);
    await page.evaluate(() => asbPoll(true));
    chk(await page.evaluate(() => document.getElementById('asp-busy').hidden), 'B20 a reply that has landed outranks the stale "working" from the last board snapshot');
    /* The row took the thread's height while it showed; the thread stayed at its end, so the reply is in view. */
    const inView = await page.evaluate(() => { const th = document.getElementById('asp-th'), last = th.lastElementChild;
      const a = th.getBoundingClientRect(), b = last.getBoundingClientRect(); return { text: last.textContent, bottom: Math.round(b.bottom), thBottom: Math.round(a.bottom) }; });
    chk(inView.text === 'Here you go.' && inView.bottom <= inView.thBottom + 1, 'B20 the reply that lands under the working row is in view, not scrolled under it', JSON.stringify(inView));
    /* The next snapshot still says working: its announcement goes to its own region and leaves the reply's alone. */
    await page.evaluate(() => tick());
    await waitFor(page, () => !document.getElementById('asp-busy').hidden, 6000);
    const lives = await page.evaluate(() => ({ reply: document.getElementById('asp-live').textContent, busy: document.getElementById('asp-live-busy').textContent }));
    chk(lives.reply === 'Here you go.' && lives.busy === 'Josh is working', 'B20 "working" again does not replace the reply a screen reader has yet to read', JSON.stringify(lives));
    await page.click('#asp-fold');
    await page.evaluate(() => tick());   // the next board snapshot, forced: it is newer than the reply, so "working" counts again
    chk(await waitFor(page, () => { const a = document.querySelector('#asb .asb-act'); return !!a && !a.hidden && getComputedStyle(a).display !== 'none'; }, 6000)
      && await page.evaluate(() => /Josh is working/.test(document.getElementById('asb').getAttribute('aria-label'))),
      'B20 folded, the bubble shows the working dots and says so to a screen reader');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'asb-working-folded.png'), clip: { x: 1100, y: 700, width: 180, height: 160 } });
    guideState('idle');
    chk(await waitFor(page, () => { const a = document.querySelector('#asb .asb-act'); return !!a && a.hidden; }, 12000), 'B20 CONTROL: idle, the dots go');
    await page.click('#asb');
    chk(await page.evaluate(() => document.getElementById('asp-busy').hidden), 'B20 CONTROL: and no working row in the chat');
    // B20: the guide's sign-in broken: the chat says so (busyRow's line), and the folded bubble shows no working dots.
    guideState('auth_failed');
    chk(await waitFor(page, () => { const b = document.getElementById('asp-busy'); return !!b && !b.hidden && /sign-in isn.t working/.test(b.textContent) && !b.querySelector('.act'); }, 12000), 'B20 a broken sign-in says so in the chat, not silence');
    /* Said once, in words only (the row's face and "!" are hidden from a screen reader), and not again when only its
       evidence changes, which it does from poll to poll. */
    const said20 = await page.evaluate(() => document.getElementById('asp-live-busy').textContent);
    chk(/^Josh\u2019s Claude sign-in isn\u2019t working/.test(said20), 'B20 the broken sign-in is said once, in words only', JSON.stringify(said20));
    const again20 = await page.evaluate(() => { const l = document.getElementById('asp-live-busy'); l.textContent = '';
      const r = asbGuideRow(); r.stateEvidence = 'evidence that moved on'; asbPaint(); return l.textContent; });
    chk(again20 === '', 'B20 and is not said again when only its evidence changes', JSON.stringify(again20));
    await page.click('#asp-fold');
    await page.waitForTimeout(400);
    chk(await page.evaluate(() => document.querySelector('#asb .asb-act').hidden), 'B20 and the folded bubble shows no working dots for it');
    guideState('idle');
    await page.click('#asb');
    await waitFor(page, () => document.getElementById('asp-busy').hidden, 12000);

    // B7: the first x asks once; Close for now keeps it and records the ask; a later x just closes.
    await page.click('#asp-x');
    const ask = await bubble(page);
    chk(ask.panel && ask.ask, 'B7 the first x asks Close the assistant?');
    // B7b (#3758, Josh 11:07): his words: "Close for now", "Close forever", and the line under them.
    const words = await page.evaluate(() => ({ now: document.getElementById('asp-close-now').textContent, off: document.getElementById('asp-close-off').textContent,
      line: document.querySelector('#asp-ask small').textContent.replace(/\u00a0/g, ' ') }));   // non-breaking spaces hold the path together
    chk(words.now === 'Close for now' && words.off === 'Close forever' && words.line === 'You can turn it back on under Settings > Computer', 'B7b the ask reads in Josh\'s words (#3758)', JSON.stringify(words));
    // The Settings section it names is called that: CONTROL for the words above pointing somewhere real.
    const navName = await page.evaluate(() => document.querySelector('#s-nav [data-go="mac"]').textContent.trim());
    chk(navName === 'Computer', 'B7b the Settings section the line names is called Computer (#3758)', JSON.stringify(navName));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'ask-light.png') });
    await page.click('#asp-close-now');
    await page.waitForTimeout(300);
    const kept = await bubble(page);
    const s7 = (await (await fetch(URL + '/api/settings')).json()).setupAssistant;
    chk(!kept.panel && kept.bubble && s7.asked === true && s7.on === true, 'B7 Close for now closes it, keeps the bubble, and remembers it asked', JSON.stringify({ kept, s7 }));
    // #3947: that first x came on an opening with nothing typed, so it is the first of the two before the hide offer.
    chk(await page.evaluate(() => asbIdleGet()) === 1, 'B7 and, nothing typed in that opening, it counts as the first idle close (#3947)');
    // A later x, after the person used the chat (here: wrote a question), just closes, without asking again.
    await page.click('#asb');
    await page.fill('#asp-say', 'how do I add an agent?');
    await page.click('#asp-x');
    await page.waitForTimeout(200);
    const again = await bubble(page);
    chk(!again.panel && !again.ask && again.bubble, 'B7 a later x after writing in the chat just closes, without asking again', JSON.stringify(again));
    chk(await page.evaluate(() => asbIdleGet()) === 1, 'B7 CONTROL: a close after writing is not counted (#3947)');
    // B7c (#3947, Josh 2026-09-26 08:13, verbatim: "If I click on the assistant and hit the X on him and haven't typed
    // a message, and I do that twice, then it should prompt me to close the agent forever"). This replaces the 09-25
    // rule that asked on EVERY such close. The count and the Keep it answer live in the page's storage; start known.
    const fresh = (idle, kept) => page.evaluate(([i, k]) => { localStorage.setItem(ASB_IDLE_KEY, String(i)); if (k) localStorage.setItem(ASB_KEPT_KEY, '1'); else localStorage.removeItem(ASB_KEPT_KEY); }, [idle, kept]);
    const idleNow = () => page.evaluate(() => asbIdleGet());
    await fresh(0, false);
    // The first open-and-close with nothing typed just closes, and is counted. The question written above is still in
    // the box, unsent: a draft from an earlier visit is not typing in this one, and a stray space is not typing either.
    await page.click('#asb');
    chk(await page.evaluate(() => document.getElementById('asp-say').value === 'how do I add an agent?'), 'B7c precondition: the earlier unsent draft is still in the box');
    await page.press('#asp-say', 'End');
    await page.keyboard.type(' ');
    await page.click('#asp-x');
    await page.waitForTimeout(250);
    const first = await bubble(page);
    chk(!first.panel && !first.ask && !first.hide && first.bubble && await idleNow() === 1, 'B7c the first open-and-close with nothing typed just closes, and is counted (#3947)', JSON.stringify(first));
    // The second one offers to hide the guide for good.
    await page.click('#asb');
    await page.click('#asp-x');
    await page.waitForTimeout(200);
    const second = await bubble(page);
    const hideWords = await page.evaluate(() => { const g = document.getElementById('asp-hide'); return { head: g.querySelector('b').textContent, yes: document.getElementById('asp-hide-yes').textContent,
      no: document.getElementById('asp-hide-no').textContent, line: g.querySelector('small').textContent.replace(/ /g, ' '), focus: document.activeElement && document.activeElement.id,
      group: g.getAttribute('role'), named: (document.getElementById(g.getAttribute('aria-labelledby')) || {}).textContent }; });
    chk(second.panel && second.hide && !second.ask, 'B7c the second open-and-close with nothing typed offers to hide the guide (#3947)', JSON.stringify(second));
    chk(hideWords.head === 'Hide the guide for good?' && hideWords.yes === 'Hide it' && hideWords.no === 'Keep it' && hideWords.line === 'You can turn it back on under Settings > Computer'
      && hideWords.focus === 'asp-hide-yes' && hideWords.group === 'group' && hideWords.named === 'Hide the guide for good?',
      'B7c it asks "Hide the guide for good?" (a named group) with Hide it (focused) / Keep it, and says where to turn it back on', JSON.stringify(hideWords));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'hide-offer-light.png') });
    // X on the offer is "not now": it closes, and is not another close to count.
    await page.click('#asp-x');
    await page.waitForTimeout(250);
    const notNow = await bubble(page);
    chk(!notNow.panel && !notNow.hide && notNow.bubble && await idleNow() === 1, 'B7c X on the hide offer just closes it and counts nothing more', JSON.stringify(notNow));
    // Keep it: closes, keeps the bubble, and is not offered again (nor counted).
    await page.click('#asb');
    await page.click('#asp-x');
    await page.waitForTimeout(200);
    chk((await bubble(page)).hide, 'B7c precondition: the next idle close offers again');
    await page.click('#asp-hide-no');
    await page.waitForTimeout(250);
    const keptIt = await bubble(page);
    const s7ck = (await (await fetch(URL + '/api/settings')).json()).setupAssistant;
    chk(!keptIt.panel && keptIt.bubble && s7ck.on === true && await page.evaluate(() => asbKept()) && await idleNow() === 0, 'B7c Keep it closes it, keeps the bubble, and remembers the answer', JSON.stringify({ keptIt, s7ck }));
    for (let i = 0; i < 2; i++) { await page.click('#asb'); await page.click('#asp-x'); await page.waitForTimeout(250); }
    const after = await bubble(page);
    chk(!after.panel && !after.hide && after.bubble && await idleNow() === 0, 'B7c after Keep it, two more idle closes just close, and are not counted', JSON.stringify(after));
    // A message sent (an attempt to send) restarts the count: counted once, then a send, then an idle close counts 1 again.
    await fresh(1, false);
    verdict = { delivery: { state: 'placed' }, recorded: true };
    await page.click('#asb');
    await page.fill('#asp-say', 'Thanks, that helps');
    await page.keyboard.press('Enter');
    await waitFor(page, () => ASB.sending === false && document.getElementById('asp-say').value === '');
    chk(await idleNow() === 0, 'B7c a sent message sets the count back to 0 (#3947)');
    await page.click('#asp-x');
    await page.waitForTimeout(250);
    await page.click('#asb');
    await page.click('#asp-x');
    await page.waitForTimeout(250);
    const afterSend = await bubble(page);
    chk(!afterSend.hide && !afterSend.panel && await idleNow() === 1, 'B7c CONTROL: after the send, the next idle close counts 1 and does not offer', JSON.stringify(afterSend));
    // Storage that refuses: nothing is counted, and x simply closes (never an error, never the offer).
    await fresh(0, false);
    // Reads refuse as well as writes: in a window with storage blocked, merely reading it throws.
    await page.evaluate(() => { window.__lsSet = Storage.prototype.setItem; window.__lsGet = Storage.prototype.getItem; Storage.prototype.setItem = () => { throw new Error('refused'); }; Storage.prototype.getItem = () => { throw new Error('refused'); }; });
    // Stop at the first close that did not close: a throw inside x leaves the chat open and hides the bubble, so the
    // next click would only time out; this way that defect fails under this check's own name.
    let refused = null;
    for (let i = 0; i < 2; i++) {
      await page.click('#asb'); await page.click('#asp-x'); await page.waitForTimeout(250);
      refused = await bubble(page);
      if (refused.panel || !refused.bubble) break;
    }
    await page.evaluate(() => { Storage.prototype.setItem = window.__lsSet; Storage.prototype.getItem = window.__lsGet; });
    chk(!refused.panel && !refused.hide && refused.bubble, 'B7c with storage refusing, idle closes just close', JSON.stringify(refused));
    // Keep it while storage refuses to save: the answer is not remembered, but the chat still closes.
    await fresh(1, false);
    await page.click('#asb');
    await page.click('#asp-x');
    await page.waitForTimeout(200);
    chk((await bubble(page)).hide, 'B7c precondition: the offer is up before storage starts refusing');
    await page.evaluate(() => { window.__lsSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('refused'); }; });
    await page.click('#asp-hide-no');
    await page.waitForTimeout(250);
    const keptRefused = await bubble(page);
    await page.evaluate(() => { Storage.prototype.setItem = window.__lsSet; });
    chk(!keptRefused.panel && !keptRefused.hide && keptRefused.bubble, 'B7c Keep it with storage refusing still closes the chat', JSON.stringify(keptRefused));
    // Hide it: the same board switch as Close forever.
    await fresh(1, false);
    await page.click('#asb');
    await page.click('#asp-x');
    await page.waitForTimeout(200);
    chk((await bubble(page)).hide, 'B7c precondition: counted once already, the next idle close offers to hide');
    await page.click('#asp-hide-yes');
    await page.waitForTimeout(300);
    const hid = await bubble(page);
    const s7ch = (await (await fetch(URL + '/api/settings')).json()).setupAssistant;
    chk(!hid.bubble && !hid.panel && s7ch.on === false && await idleNow() === 0, 'B7c Hide it turns the guide off, bubble and all (#3947)', JSON.stringify({ hid, s7ch }));
    await setting({ on: true });
    await boot();   // the page reads the switch at load: Hide it turned it off here
    await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000);
    // A Hide it whose save fails keeps the offer up, says so, and counts nothing; the next try works and clears it.
    await fresh(1, false);
    await page.click('#asb');
    await page.click('#asp-x');
    await page.waitForTimeout(200);
    chk((await bubble(page)).hide, 'B7c precondition: the offer is up for the failing Hide it');
    let hideFailed = 0;
    await page.route('**/api/settings', (route) => {
      if (route.request().method() === 'POST' && hideFailed === 0) { hideFailed++; return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"no"}' }); }
      return route.continue();
    });
    await page.click('#asp-hide-yes');
    await page.waitForTimeout(300);
    const hideFail = await bubble(page);
    const failMsg = await page.evaluate(() => document.getElementById('asp-msg').textContent);
    const s7cf = (await (await fetch(URL + '/api/settings')).json()).setupAssistant;
    chk(hideFailed === 1 && hideFail.panel && hideFail.hide && failMsg === 'We could not save that just now. Try again in a moment.' && s7cf.on === true && await idleNow() === 1,
      'B7c a Hide it that could not be saved keeps the offer, says so, and leaves the guide on', JSON.stringify({ hideFail, failMsg, s7cf }));
    await page.click('#asp-hide-yes');
    await page.waitForTimeout(300);
    await page.unroute('**/api/settings');
    const hideRetry = await bubble(page);
    const retryMsg = await page.evaluate(() => document.getElementById('asp-msg').textContent);
    chk(!hideRetry.bubble && !hideRetry.panel && retryMsg === '' && (await (await fetch(URL + '/api/settings')).json()).setupAssistant.on === false,
      'B7c the next Hide it works and the failure line is gone', JSON.stringify({ hideRetry, retryMsg }));
    await setting({ on: true });
    // The FIRST x on an opening where something was typed: Close for now is not counted as an idle close.
    await setting({ asked: false });
    await boot();
    await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000);
    await fresh(0, false);
    await page.click('#asb');
    await page.fill('#asp-say', 'where do my agents live?');
    await page.click('#asp-x');
    chk((await bubble(page)).ask, 'B7 precondition: the first x asks again once the ask is reset');
    await page.click('#asp-close-now');
    await page.waitForTimeout(300);
    chk(await idleNow() === 0, 'B7 CONTROL: a first Close for now after typing is not counted as an idle close (#3947)');
    await fresh(0, false);

    // B8: Close forever turns it off; the Settings switch reads that and brings it back.
    await setting({ asked: false });
    await boot();
    await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000);
    await page.click('#asb');
    await page.click('#asp-x');
    await page.click('#asp-close-off');
    await page.waitForTimeout(300);
    const off = await bubble(page);
    const s8 = (await (await fetch(URL + '/api/settings')).json()).setupAssistant;
    chk(!off.bubble && !off.panel && s8.on === false && s8.asked === true, 'B8 Close forever hides it and turns it off', JSON.stringify({ off, s8 }));
    await page.evaluate(() => showTab('settings'));
    await page.evaluate(() => { const b = document.querySelector('[data-sec="mac"], [data-sec="computer"]'); if (b) b.click(); });
    const row = await page.evaluate(() => ({ hidden: document.getElementById('asb-row').hidden, on: document.getElementById('asb-toggle').getAttribute('aria-checked'),
      head: document.getElementById('tips-box').querySelector('.dlab').textContent }));
    chk(row.hidden === false && row.on === 'false' && row.head === 'Help', 'B8 Settings shows the Setup assistant switch, off, under Help', JSON.stringify(row));
    await page.evaluate(() => document.getElementById('asb-toggle').click());
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }), 'B8 switching it on brings the bubble back at once');
    chk((await (await fetch(URL + '/api/settings')).json()).setupAssistant.on === true, 'B8 and the board remembers it is on');

    // B9: first run is its own full-screen flow, so the bubble steps out of it (control: B8's last arm).
    await page.evaluate(() => { const fr = document.getElementById('firstrun'); if (fr) fr.hidden = false; });
    chk(await waitFor(page, () => document.getElementById('asb').hidden), 'B9 during first run the bubble is hidden');
    await page.evaluate(() => { const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true; });
    chk(await waitFor(page, () => !document.getElementById('asb').hidden), 'B9 CONTROL: it comes back when first run is gone');

    // B12: the board refuses a page report with 409 (it could not write the report, or could not check
    // just now). That is not "no guide": the chat stays open and the bubble does not blink away.
    await page.route('**/api/setup-guide/page', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: '{"error":"we could not tell the setup guide which screen you are on"}' }));
    await page.click('#asb');
    await page.waitForTimeout(2500);
    const b12 = await bubble(page);
    chk(b12.panel && await page.evaluate(() => ASB.guide === 'josh'), 'B12 a refused page report (409) keeps the guide and the open chat', JSON.stringify(b12));
    await page.unroute('**/api/setup-guide/page');
    await page.click('#asp-fold');

    // B13: the settings read fails once at load; it is read again and the bubble arrives without a reload.
    let settingsFailed = 0;
    /* Only the assistant's own read fails: the first settings GET once the page knows the guide (other
       parts of the app read /api/settings too, and failing one of theirs would test nothing here). */
    /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
       its late rejection is caught instead of crashing the check after it passed. */
    await page.route('**/api/settings', async (route) => {
      try {
        const knowsGuide = await page.evaluate(() => typeof ASB !== 'undefined' && !!ASB.guide && !ASB.setting).catch(() => false);
        if (route.request().method() === 'GET' && settingsFailed === 0 && knowsGuide) { settingsFailed++; return await route.abort().catch(() => {}); }
        return await route.continue();
      } catch { await route.abort().catch(() => {}); }
    });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 15000) && settingsFailed === 1, 'B13 a settings read that failed at load is retried and the bubble arrives', 'failed=' + settingsFailed);
    await page.unroute('**/api/settings');

    // B16: the tips cannot be read. The Setup assistant switch lives in the same Help box and must still be
    // there ("Close forever" promises it is), while the tips row hides (B1: since #4405 the row shows with no
    // guide too).
    /* The page retries a failed tips read every second (tipsCheck), and a retry that succeeds repaints the
       row before this arm reads it: hold the retry off for the arm, then let it run again. */
    await page.evaluate(() => { TIPS_LOAD_NEXT = Date.now() + 1e9; TIPS_STATE = { ok: false, seen: [], off: true }; paintTipsToggle(); showTab('settings'); document.querySelector('#s-nav button[data-go="mac"]').click(); });
    await page.waitForTimeout(300);
    const b16 = await page.evaluate(() => ({ box: document.getElementById('tips-box').hidden, tipsRow: document.getElementById('tips-row').hidden, asbRow: document.getElementById('asb-row').hidden }));
    chk(b16.box === false && b16.asbRow === false && b16.tipsRow === true, 'B16 with the tips unreadable, the Help box still offers the Setup assistant switch', JSON.stringify(b16));
    await page.evaluate(() => { TIPS_LOAD_NEXT = 0; showTab('agents'); });

    // B14: a new agent takes the guide's name (its folder has no guide marker). The board answers 409
    // "not-guide"; unlike a check it could not make (B12), that means the guide is gone.
    const marker14 = path.join(path.dirname(instructions.fileFor('josh')), setupAssistant.GUIDE_MARKER);
    chk((await bubble(page)).bubble, 'B14 precondition: the bubble is showing');
    fs.rmSync(marker14, { force: true });
    await page.evaluate(() => asbPoll(true));
    chk(await waitFor(page, () => document.getElementById('asb').hidden && ASB.guide === null, 6000), 'B14 a folder that is not the guide\'s (a new agent took the name) is not used as the guide');
    fs.writeFileSync(marker14, 'josh\n');   // the real guide back, for the arms after
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 15000), 'B14 CONTROL: the marked guide is found again');

    // B19: the guide goes while the person is typing. Send says why, keeps their words, and the chat closes a
    // moment later rather than vanishing with the message unread.
    await page.click('#asb');
    await waitFor(page, () => !document.getElementById('asp').hidden);
    unseed();
    await page.fill('#asp-say', 'Are you there?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /not on this computer any more/.test(document.getElementById('asp-msg').textContent) && !document.getElementById('asp').hidden), 'B19 a send refused because the guide went says so in the open chat');
    chk(await page.evaluate(() => document.getElementById('asp-say').value === 'Are you there?'), 'B19 and the words stay in the box');
    chk(await waitFor(page, () => document.getElementById('asp').hidden && ASB.guide === null, 8000), 'B19 then the chat closes with the guide gone');
    seedGuide('josh');
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 15000), 'B19 CONTROL: the guide back, the bubble returns');

    // B10: the guide goes while the chat is FOLDED: the next thread read asks the board first, is told
    // there is no guide, and the page stops using the name (a new agent that took it must never get the
    // guide's chat or light its dot). CONTROL: the bubble is showing just before.
    chk(!(await bubble(page)).panel && (await bubble(page)).bubble, 'B10 precondition: folded, bubble showing');
    unseed();
    await page.evaluate(() => asbPoll(true));
    chk(await waitFor(page, () => document.getElementById('asb').hidden && document.getElementById('asp').hidden, 6000), 'B10 a guide gone while folded: the next read notices and the bubble goes');
    chk(await page.evaluate(() => ASB.guide === null), 'B10 and the page no longer holds the name');
    // B10b: and a fresh page with no guide shows none.
    await boot();
    await page.waitForTimeout(3800);
    chk(!(await bubble(page)).bubble, 'B10b once the board names no guide, a fresh page shows no bubble');

    /* B33 (kosmos#11315, a person asked for the bubble to stop covering a list on a phone): on a phone it is gone while the page goes down and back on the way up. */
    seedGuide('josh');
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 15000), 'B33 premise: the bubble shows');
    await page.evaluate(() => { document.body.style.paddingBottom = '3000px'; });
    const seen33 = () => page.evaluate(() => { const b = document.getElementById('asb'); return !b.hidden && getComputedStyle(b).visibility === 'visible'; });
    // A scroll by the person, and what `read` says in the same turn as the scroll event, before a tick can repaint.
    const inTurn33 = (by, read) => page.evaluate(([dy, src]) => new Promise((done) => {
      window.addEventListener('scroll', () => done((0, eval)('(' + src + ')')()), { once: true });
      window.dispatchEvent(new Event('touchmove')); window.scrollBy(0, dy);
    }), [by, String(read)]);
    const go33 = async (y) => { await page.mouse.move(6, 420); await page.mouse.wheel(0, y - await page.evaluate(() => window.scrollY)); await page.waitForTimeout(350); return seen33(); };
    const at33 = async () => ({ top: await go33(0), down: await go33(600), more: await go33(900), up: await go33(840), downAgain: await go33(1000), end: await go33(0) });
    const wide33 = await at33();
    await page.evaluate(() => { document.getElementById('asb').style.bottom = '431px'; });
    await go33(600);
    await page.evaluate(() => { document.getElementById('asb').style.bottom = '431px'; });
    chk(await inTurn33(-300, () => document.getElementById('asb').style.bottom) === '431px', 'B33 CONTROL: on a computer a scroll does not move it');
    chk(Object.values(wide33).every(Boolean), 'B33 CONTROL: on a computer it stays put however the page moves', JSON.stringify(wide33));
    await go33(600);
    chk(await page.evaluate(() => !document.getElementById('asb').classList.contains('away')), 'B33 CONTROL: on a computer it is never marked away');
    await go33(0);
    await page.setViewportSize({ width: 390, height: 844 });
    const phone33 = await at33();
    chk(JSON.stringify(phone33) === JSON.stringify({ top: true, down: false, more: false, up: true, downAgain: false, end: true }), 'B33 on a phone: gone on the way down, back on the way up and at the top', JSON.stringify(phone33));
    chk(await go33(600) === false, 'B33 premise: away before the reply');
    await page.evaluate(() => { ASB.dot = true; asbPaint(); });
    await page.waitForTimeout(350);
    chk(await seen33() && await go33(900), 'B33 a reply waiting brings it back, and it stays while the page goes down');
    await page.evaluate(() => { ASB.dot = false; asbPaint(); window.scrollTo(0, 0); });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.scrollTo(0, 700));
    await page.waitForTimeout(350);
    chk(await page.evaluate(() => window.scrollY) === 700 && await seen33(), 'B33 the page moving by itself does not take the bubble away');
    chk(await go33(1000) === false, 'B33 premise: away again');
    await page.evaluate(() => document.getElementById('asb-close').classList.add('on'));
    await page.waitForTimeout(250);
    chk(await page.evaluate(() => getComputedStyle(document.getElementById('asb-close')).visibility) === 'hidden', 'B33 and its X goes with it');
    await page.evaluate(() => { document.getElementById('asb').style.bottom = '431px'; });   // where the last page had put it
    chk(await inTurn33(-100, () => document.getElementById('asb').style.bottom) !== '431px', 'B33 coming back, it finds its place again');
    await inTurn33(200, () => true);
    await page.waitForTimeout(250);
    chk(!(await seen33()), 'B33 a finger sends it away as a wheel does');
    // The end of the page: an iPhone goes past it and springs back. Chromium cannot, so the page is told it did.
    chk(await go33(99999) === false, 'B33 premise: away at the end of the page');
    chk(await page.evaluate(() => {
      const end = window.scrollY, b = document.getElementById('asb'), real = Object.getOwnPropertyDescriptor(window, 'scrollY');
      for (const y of [end + 70, end + 30, end]) { Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y }); window.dispatchEvent(new Event('wheel')); window.dispatchEvent(new Event('scroll')); }
      Object.defineProperty(window, 'scrollY', real);
      return b.classList.contains('away') && window.scrollY === end;
    }), 'B33 springing back from the end of the page does not bring it back');
    // Off, the page scrolled down, and on again (its switch is far down Settings): there at once.
    await go33(0);
    await page.evaluate(() => { window.b33Shows = asbShows; asbShows = () => false; asbPaint(); });
    await go33(900);
    await page.evaluate(() => { asbShows = window.b33Shows; asbPaint(); });
    chk(await seen33(), 'B33 switched on far down a page, it shows at once');
    // Off while it is away, and on again with no scroll between.
    chk(await go33(1200) === false, 'B33 premise: away as it is switched off');
    await page.evaluate(() => { asbShows = () => false; asbPaint(); asbShows = window.b33Shows; asbPaint(); });
    chk(await page.evaluate(() => { const b = document.getElementById('asb'); return !b.hidden && !b.classList.contains('away'); }), 'B33 switched off while away, it is there when switched on again');
    chk(await go33(1500) === false, 'B33 premise: away as the chat opens');
    await page.evaluate(() => { document.getElementById('asb-close').classList.remove('on'); asbOpen(); });
    await page.click('#asp-fold');
    await page.waitForTimeout(300);
    chk(await seen33(), 'B33 opening and closing the chat brings it back');
    // Scrolled behind the open chat and folded at once, before a poll can repaint it.
    await page.evaluate(() => asbOpen());
    await page.evaluate(() => new Promise((done) => {
      window.addEventListener('scroll', () => { asbFold(); done(); }, { once: true });
      window.dispatchEvent(new Event('wheel')); window.scrollBy(0, 300);
    }));
    await page.waitForTimeout(300);
    chk(await seen33() && await page.evaluate(() => document.activeElement.id) === 'asb', 'B33 closing the chat leaves the bubble there, with the keyboard on it');
    await page.evaluate(() => { document.body.style.paddingBottom = ''; });
    await page.setViewportSize({ width: 1280, height: 860 });
    unseed();

    chk(errs.length === 0, 'B11 no page errors', errs.join(' | '));
  } finally {
    await browser.close();
    server.close();
    for (const d of ROOTS) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); for (const f of fail) console.error('  FAIL  ' + f); process.exit(1); }
  console.log('\nall assistant-bubble checks passed (' + pass + ')');
})().catch((e) => { console.error(e); process.exit(1); });
