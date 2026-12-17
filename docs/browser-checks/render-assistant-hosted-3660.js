// Browser-check-surface: asblayer asb asb-nudge asp asp-in asp-say asp-msg asp-note asb-row setup-guide hosted
// Browser-check-functions: asbAvatar
'use strict';

/**
 * The setup assistant on Kosmos's own model, the bubble side (#3660; Josh 2026-09-24 18:07 "let's do it").
 * With no guide agent yet, the bubble asks the hosted assistant (POST /api/setup-guide/hosted) instead of
 * a guide's thread, but only where the board says it can (GET /api/setup-guide `hosted`, true only when a
 * connector exists at a real path).
 *
 * 🛑 NOTHING HERE MAY REACH THE PRODUCTION COORDINATOR. The connector is a fake that only records that it
 * ran, and the hosted route is answered by the check itself; H12 asserts the fake never ran.
 *
 *   NODE_PATH=~/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-assistant-hosted-3660.js [shots-dir]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts (this check then sets its own home)

const ROOTS = [];
const mkroot = (tag) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-asbh-' + tag)); ROOTS.push(d); return d; };
const SANDBOX = mkroot('');
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = mkroot('workers-');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = mkroot('config-');
process.env.AGENT_WORKFORCE_LAUNCH = mkroot('launch-');
process.env.AGENT_WORKFORCE_PROJECTS = mkroot('projects-');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TUNNEL_STATE = mkroot('tunnel-');
/* Its own home, so "has this person a model of their own" reads the sandbox, never this Mac's real accounts
   (which would make the check pass on a clean CI box and fail on a developer's Mac, or the reverse). */
const HOME = mkroot('home-');
process.env.AGENT_WORKFORCE_HOME = HOME;
/* The fake connector: it exists (so the board says hosted), and if anything ever runs it, it leaves a mark. */
const TUNNEL_DIR = mkroot('bin-');
const FAKE_TUNNEL = path.join(TUNNEL_DIR, 'kosmos-tunnel');
const RAN = path.join(TUNNEL_DIR, 'ran');
fs.writeFileSync(FAKE_TUNNEL, '#!/bin/sh\ntouch "' + RAN + '"\necho "error: unrecognized subcommand" >&2\nexit 2\n', { mode: 0o755 });
const NO_TUNNEL = path.join(TUNNEL_DIR, 'absent-kosmos-tunnel');
process.env.AGENT_WORKFORCE_TUNNEL_BIN = FAKE_TUNNEL;
/* H12's positive control, before anything else: the mark appears when the fake DOES run, so its absence at
   the end means something. */
require('node:child_process').spawnSync(FAKE_TUNNEL, ['assistant-chat']);
const MARK_WORKS = fs.existsSync(RAN);
fs.rmSync(RAN, { force: true });

const { chromium } = require('playwright');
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

const state = (page) => page.evaluate(() => {
  const vis = (id) => { const el = document.getElementById(id); return !!el && !el.hidden && el.getClientRects().length > 0; };
  const b = document.getElementById('asb');
  const note = document.querySelector('#asp .asp-note');
  return { layer: !!document.getElementById('asblayer'), bubble: vis('asb'), nudge: vis('asb-nudge'), panel: vis('asp'),
    src: b ? (document.querySelector('#asp .asp-h img').getAttribute('src') || '') : '', note: note ? note.textContent : '',
    you: [...document.querySelectorAll('#asp-th .asp-m.you')].map((m) => m.textContent),
    him: [...document.querySelectorAll('#asp-th .asp-m.him')].map((m) => m.textContent),
    msg: (document.getElementById('asp-msg') || {}).textContent || '', box: (document.getElementById('asp-say') || {}).value || '',
    live: (document.getElementById('asp-live') || {}).textContent || '' };
});
const waitFor = (page, fn, ms = 6000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true, () => false);
/* The assistant is the guide josh: the chat's picture (the corner has none since kosmos#11315) is its /avatar URL (a guide with a picture) or, since #3828 (#3707),
   its initial drawn on a disc, a data: SVG from face() whose text node is J (this fixture's guide has
   no picture). Runs in the page. Used by H8 and H19, which both required the URL alone and so either
   failed (H8, which blocked the 0.6.95 cut) or silently timed out (H19). */
const BUBBLE_ON_JOSH = () => {
  const img = document.querySelector('#asp .asp-h img');
  const src = img ? img.getAttribute('src') || '' : '';
  if (ASB.guide !== 'josh') return false;
  if (/\/api\/agent\/josh\/avatar/.test(src)) return true;
  if (!src.startsWith('data:image/svg+xml')) return false;
  let svg = ''; try { svg = decodeURIComponent(src.slice(src.indexOf(',') + 1)); } catch { return false; }
  return />J<\/text>/.test(svg);
};
/* The same, and the bubble is showing. Self-contained on purpose: waitFor hands the function's SOURCE
   to the page, so it cannot call BUBBLE_ON_JOSH by name. */
const BUBBLE_SHOWN_ON_JOSH = () => {
  const b = document.getElementById('asb');
  if (!b || b.hidden || ASB.guide !== 'josh') return false;
  const img = document.querySelector('#asp .asp-h img');
  const src = img ? img.getAttribute('src') || '' : '';
  if (/\/api\/agent\/josh\/avatar/.test(src)) return true;
  if (!src.startsWith('data:image/svg+xml')) return false;
  let svg = ''; try { svg = decodeURIComponent(src.slice(src.indexOf(',') + 1)); } catch { return false; }
  return />J<\/text>/.test(svg);
};

(async () => {
  fleet.install([fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
  fs.writeFileSync(tipsStore.FILE(), JSON.stringify({ seen: [], off: true }));
  unseed();
  const server = await srv.start(0);
  const URL = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const badResponses = [];
    /* Allowed: the hosted refusals the check asks for, and H14's not-guide, a 409 since #3034 (a refusal, by design). */
    page.on('response', (r) => { if (r.status() >= 400 && !/\/api\/setup-guide\/hosted$/.test(r.url()) && !(r.status() === 409 && /\/api\/setup-guide$/.test(r.url()))) badResponses.push(r.status() + ' ' + r.url()); });
    /* The hosted route, answered here. `answer` is what the next question gets. */
    const asked = [];
    let answer = { status: 200, body: { reply: 'Click New agent at the top, then pick what it should do.', remaining: 29 } };
    let slow = 0;
    /* #6027: this handler waits before it answers, so the answer can land after the browser closed; inside the try,
       its late rejection is caught instead of crashing the check after it passed. */
    await page.route('**/api/setup-guide/hosted', async (route) => {
      try {
        asked.push(JSON.parse(route.request().postData() || '{}'));
        if (slow) await new Promise((r) => setTimeout(r, slow));
        await route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify(answer.body) });
      } catch { await route.abort().catch(() => {}); }
    });
    const pageReports = [];
    const threadPosts = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/setup-guide/page')) pageReports.push(r.url());
      if (r.method() === 'POST' && /\/api\/agent\/[^/]+\/thread$/.test(r.url())) threadPosts.push(r.url());
    });
    const boot = async () => {
      await page.goto(URL, { waitUntil: 'networkidle' });
      if (await page.$('#firstrun:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
    };

    // H1 CONTROL first: no connector at a real path, so no hosted assistant and no bubble.
    process.env.AGENT_WORKFORCE_TUNNEL_BIN = NO_TUNNEL;
    const off = await (await fetch(URL + '/api/setup-guide')).json();
    chk(off.ok === false && off.reason === 'none' && off.hosted === false, 'H1 CONTROL: with no connector the board says no guide and not hosted', JSON.stringify(off));
    await boot();
    await page.waitForTimeout(2500);
    chk(!(await state(page)).bubble, 'H1 CONTROL: and no bubble is drawn');

    // H1: a connector exists, so with no guide the hosted assistant stands in.
    process.env.AGENT_WORKFORCE_TUNNEL_BIN = FAKE_TUNNEL;
    const on = await (await fetch(URL + '/api/setup-guide')).json();
    chk(on.ok === false && on.reason === 'none' && on.hosted === true, 'H1 precondition: the board says no guide, hosted', JSON.stringify(on));
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000), 'H1 with no guide but a connector, the bubble shows');
    const h1 = await state(page);
    chk(h1.src === '/icons/setup-guide-avatar.jpg', 'H1 with the bundled picture of Josh', h1.src);
    chk(await page.evaluate(async () => { const r = await fetch('/icons/setup-guide-avatar.jpg'); const n = (await r.arrayBuffer()).byteLength; return r.ok && /image\//.test(r.headers.get('content-type') || '') && n > 1000; }), 'H1 and the picture is served');
    chk(await waitFor(page, () => !document.getElementById('asb-nudge').hidden, 4000), 'H1 and the nudge shows before the person has asked anything');

    // H2: the chat says where it runs, greets, and reports no screen to a guide that does not exist.
    await page.click('#asb');
    chk(await waitFor(page, () => !document.getElementById('asp').hidden), 'H2 the chat opens');
    const h2 = await state(page);
    chk(h2.note === 'Until you connect your own AI, your questions go online to Kosmos\'s AI.', 'H2 it says their questions go online to Kosmos\'s AI until they connect theirs', h2.note);
    chk(await page.evaluate(() => (document.querySelector('#asp-th .asp-m.him.asp-open') || {}).textContent === 'Hi I\'m Josh, an AI Assistant to help you get your Kosmos setup. I am context aware, so I can help with whatever screen you are stuck on or even with troubleshooting agents. What can I help you with?'), 'H2 and opens with the guide\'s own first message, Josh\'s words (#3738, #3947)');
    await page.waitForTimeout(1800);
    chk(pageReports.length === 0, 'H2 no screen report goes to a guide that does not exist (its 404 would reset the bubble)', JSON.stringify(pageReports));

    // H3: a question goes to the hosted route with the screen, and the answer shows.
    slow = 1500;
    await page.fill('#asp-say', 'How do I make an agent?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => { const b = document.getElementById('asp-busy'); return !!b && !b.hidden && b.querySelectorAll('.act i').length === 3 && /Josh is working/.test(b.textContent); }, 2000), 'H3 while the answer comes, the chat shows the app\'s working row (#3733)');
    chk(await waitFor(page, () => [...document.querySelectorAll('#asp-th .asp-m.him')].some((m) => /New agent/.test(m.textContent))), 'H3 the answer shows in the chat');
    chk(await page.evaluate(() => document.getElementById('asp-busy').hidden), 'H3 and the working row is gone once it answers');
    slow = 0;
    const h3 = await state(page);
    chk(asked.length === 1 && JSON.stringify(asked[0].messages) === JSON.stringify([{ role: 'user', content: 'How do I make an agent?' }]) && JSON.stringify(asked[0].page) === JSON.stringify({ screen: 'board' }),
      'H3 it asked once, with the question and only the screen it was asked on', JSON.stringify(asked));
    chk(h3.box === '' && h3.you.length === 1 && h3.live === 'Click New agent at the top, then pick what it should do.', 'H3 the box empties and the answer is read out', JSON.stringify(h3));
    chk(h3.msg === '', 'H3 CONTROL: with plenty left, no count is shown', h3.msg);
    chk(threadPosts.length === 0, 'H3 and nothing is written to any agent\'s thread', JSON.stringify(threadPosts));

    // H4: the second question carries the conversation, and a low allowance is said.
    answer = { status: 200, body: { reply: 'Yes, from its page.', remaining: 3 } };
    await page.fill('#asp-say', 'Can I rename it later?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /3 questions left today/.test(document.getElementById('asp-msg').textContent)), 'H4 with 3 left today, it says so');
    chk(asked.length === 2 && asked[1].messages.length === 3 && asked[1].messages[1].role === 'assistant', 'H4 the second question carries the conversation', JSON.stringify(asked[1].messages));

    // H5: a refusal keeps the words in the box, shows the board's sentence, and asks nothing new of the thread.
    answer = { status: 429, body: { error: "you've reached today's limit for the setup assistant. It resets at midnight.", code: 'assistant_limit' } };
    await page.fill('#asp-say', 'One more?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /today's limit/.test(document.getElementById('asp-msg').textContent)), 'H5 a refusal shows the board\'s sentence');
    const h5 = await state(page);
    chk(h5.box === 'One more?' && h5.you.length === 2 && !h5.you.includes('One more?'), 'H5 and the words stay in the box, not in the chat', JSON.stringify(h5));
    chk(/^You've reached today's limit/.test(h5.msg), 'H5 the sentence starts with a capital', h5.msg);
    // H5b: the next question that goes through carries alternating turns, with the refused one asked once.
    answer = { status: 200, body: { reply: 'Sure.', remaining: 20 } };
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => [...document.querySelectorAll('#asp-th .asp-m.him')].some((m) => m.textContent === 'Sure.')), 'H5b precondition: the retried question is answered');
    const turns = asked[asked.length - 1].messages;
    chk(turns.every((m, i) => i === 0 || m.role !== turns[i - 1].role) && turns[0].role === 'user' && turns[turns.length - 1].content === 'One more?' && turns.filter((m) => m.content === 'One more?').length === 1,
      'H5b after a refusal the turns still alternate, and the refused question is asked once', JSON.stringify(turns));

    // H6: the conversation survives a reload in the same window.
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden; }, 8000), 'H6 precondition: the bubble is back after a reload');
    await page.waitForTimeout(2500);
    chk(await page.evaluate(() => ASB.readOnce === true && document.getElementById('asb-nudge').hidden), 'H6 and no nudge once the person has asked (after the conversation was read)');
    await page.click('#asb');
    chk(await waitFor(page, () => document.querySelectorAll('#asp-th .asp-m:not(.asp-open)').length === 6), 'H6 the earlier conversation is still there', JSON.stringify((await state(page)).you));
    await page.click('#asp-fold');

    // H7: Settings shows the switch while the hosted assistant stands in.
    await page.evaluate(() => showTab('settings'));
    chk(await waitFor(page, () => document.getElementById('asb-row') && !document.getElementById('asb-row').hidden), 'H7 Settings shows the Setup assistant switch');
    await page.evaluate(() => showTab('agents'));

    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.click('#asb'); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, 'asb-hosted.png') }); await page.click('#asp-fold'); }

    // H8 precondition: a hosted allowance line is showing when the guide arrives (no reload), so H8's "gone" can fail.
    answer = { status: 200, body: { reply: 'Here.', remaining: 3 } };
    await page.click('#asb');
    await page.fill('#asp-say', 'Before the guide?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /3 questions left today/.test(document.getElementById('asp-msg').textContent)), 'H8 precondition: the hosted allowance line is showing');
    await page.click('#asp-fold');
    // H8: a guide is made (the person connected a model): the bubble moves to it (its picture, or its
    // drawn initial when it has none, #3828), and questions go to its thread, not the hosted route.
    fleet.install([fleet.agent('josh', { state: 'idle', displayName: 'Josh', role: 'Setup guide' }),
      fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
    seedGuide('josh');
    await page.route('**/api/agent/josh/thread', (route) => route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify(route.request().method() === 'POST' ? { delivery: { state: 'placed' }, recorded: true } : { messages: [], olderCount: 0 }) }));
    const jpg = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'icons', 'setup-guide-avatar.jpg'));
    await page.route('**/api/agent/josh/avatar*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpg }));
    await page.evaluate(() => { ASB.nextFind = 0; });
    chk(await waitFor(page, BUBBLE_ON_JOSH, 20000), 'H8 once a guide exists the bubble moves to it, with its picture or (no picture) its initial');
    await page.click('#asb');
    /* Read before anything is sent to the guide: a send clears the line on its own, which would hide a missing clear. */
    chk(!/questions? left today/.test((await state(page)).msg), 'H8 the guide\'s chat opens without the hosted allowance line', (await state(page)).msg);
    const before8 = asked.length;
    await page.fill('#asp-say', 'Hello guide');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => document.getElementById('asp-say').value === ''), 'H8 precondition: the question was sent');
    chk(asked.length === before8 && threadPosts.some((u) => /\/api\/agent\/josh\/thread$/.test(u)), 'H8 and it went to the guide\'s thread, not the hosted route', JSON.stringify({ asked: asked.length - before8, threadPosts }));
    chk((await state(page)).note === '', 'H8 the guide has no footer line (#3738), the hosted one is gone');
    await page.click('#asp-fold');

    // H9: an app whose connector predates the assistant (501), asked with the chat open: it says so, and the chat
    // stays, with nothing more to send, for as long as it is open (nothing is timed). Closing it is reading it: the
    // bubble goes and the keyboard goes back to the page.
    unseed();
    fleet.install([fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true; }, 8000), 'H9 precondition: hosted again with the guide gone');
    answer = { status: 501, body: { error: 'the setup assistant arrives with the next Kosmos update', unsupported: true } };
    await page.click('#asb');
    await page.fill('#asp-say', 'Hello?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /arrives with the next Kosmos update/.test(document.getElementById('asp-msg').textContent)), 'H9 an old connector: it says the assistant arrives with the next update');
    await page.waitForTimeout(8000);
    const h9 = await page.evaluate(() => ({ panel: !document.getElementById('asp').hidden, send: document.getElementById('asp-send').disabled, focusIn: !!document.activeElement && !!document.activeElement.closest('#asblayer') }));
    chk(h9.panel && h9.send && h9.focusIn, 'H9 eight seconds on it is still open, with the keyboard and nothing more to send (no timed close)', JSON.stringify(h9));
    await page.click('#asp-x');
    chk(await waitFor(page, () => document.getElementById('asb').hidden && document.getElementById('asp').hidden, 3000), 'H9 the x closes it without asking, and the bubble steps aside');
    chk(await waitFor(page, () => !!document.activeElement && document.activeElement !== document.body && !document.activeElement.closest('#asblayer'), 2000), 'H9 and the keyboard goes back to the page, not nowhere',
      await page.evaluate(() => document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : 'none'));
    await page.evaluate(() => showTab('settings'));
    /* #4405: the switch STAYS (it is how a person gets an assistant back), still ON, with the not-set-up line. */
    chk(await waitFor(page, () => !document.getElementById('asb-row').hidden && document.getElementById('asb-toggle').getAttribute('aria-checked') === 'true' && !document.getElementById('asb-row-state').hidden),
      'H9 and the Settings switch stays, ON, saying none is set up yet (#4405)',
      JSON.stringify(await page.evaluate(() => ({ hidden: document.getElementById('asb-row').hidden, checked: document.getElementById('asb-toggle').getAttribute('aria-checked'), guide: ASB.guide, hosted: ASB.hosted, off: ASB.hostedOff, setting: ASB.setting }))));
    await page.evaluate(() => showTab('agents'));
    await boot();
    await page.waitForTimeout(3000);
    chk(!(await state(page)).bubble, 'H9b after a reload in the same window it stays aside, not said again');

    // H18: a 501 that lands while the chat is folded is not lost: the bubble stays with the gold dot (and says so
    // to a screen reader), the sentence is there when it is opened and stays while open, and folding it ends it.
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true; }, 8000), 'H18 precondition: hosted again');
    slow = 1500;
    await page.click('#asb');
    await page.fill('#asp-say', 'Folded refusal?');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await page.click('#asp-fold');
    await page.waitForTimeout(8000);
    const h18 = await page.evaluate(() => ({ bubble: !document.getElementById('asb').hidden, dot: !document.querySelector('#asb .asb-dot').hidden, label: document.getElementById('asb').getAttribute('aria-label') }));
    chk(h18.bubble && h18.dot && /something new to read/.test(h18.label), 'H18 a refusal while folded keeps the bubble, with the gold dot, and its label says so', JSON.stringify(h18));
    slow = 0;
    await page.click('#asb');
    chk(await waitFor(page, () => !document.getElementById('asp').hidden && /arrives with the next Kosmos update/.test(document.getElementById('asp-msg').textContent), 2000), 'H18 and opening it shows the sentence');
    await page.waitForTimeout(7000);
    const h18b = await page.evaluate(() => ({ panel: !document.getElementById('asp').hidden, msg: document.getElementById('asp-msg').textContent, focusIn: !!document.activeElement && !!document.activeElement.closest('#asblayer') }));
    chk(h18b.panel && /next Kosmos update/.test(h18b.msg) && h18b.focusIn, 'H18 it stays open, with the sentence and the keyboard, seven seconds after opening', JSON.stringify(h18b));
    const h18ro = await page.evaluate(() => { const b = document.getElementById('asp-say'); return { ro: b.readOnly, desc: b.getAttribute('aria-describedby') }; });
    chk(h18ro.ro && h18ro.desc === 'asp-msg', 'H18 the box takes no words and points a screen reader at why', JSON.stringify(h18ro));
    await page.keyboard.press('Escape');
    chk(await waitFor(page, () => document.getElementById('asb').hidden && document.getElementById('asp').hidden, 3000), 'H18 folding it (Escape) ends it: read, it steps aside');

    // H10: the switch off hides the hosted bubble too (the same setting as the guide's).
    await fetch(URL + '/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ setupAssistant: { on: false } }) });
    answer = { status: 200, body: { reply: 'ok', remaining: 20 } };
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });   // so only the switch can hide it
    await boot();
    await page.waitForTimeout(3000);
    chk(!(await state(page)).bubble && await page.evaluate(() => ASB.hosted === true), 'H10 switched off, the hosted assistant shows no bubble (it is still hosted)');
    // H10b: switched off, with neither a guide nor hosted (they connected their own AI later): the Settings switch is
    // still there to turn it back on, as "Close forever" promises.
    fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'person@example.com' } }));
    fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
    await boot();
    await page.evaluate(() => showTab('settings'));
    chk(await waitFor(page, () => ASB.hosted === false && ASB.guide === null && !!document.getElementById('asb-row') && !document.getElementById('asb-row').hidden, 8000), 'H10b switched off with no assistant at all, the Settings switch is still there');
    await page.evaluate(() => showTab('agents'));
    fs.rmSync(path.join(HOME, '.claude.json'), { force: true });
    await fetch(URL + '/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ setupAssistant: { on: true } }) });

    // H20: they connect their own AI while the hosted chat is open, so the board flips to not hosted at the same
    // moment the route refuses (the real shape). The sentence is still readable for six seconds, then it goes.
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true; }, 8000), 'H20 precondition: hosted');
    await page.click('#asb');
    answer = { status: 409, body: { error: "you've connected your own AI, so this chat has ended", code: 'own_model' } };
    fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'person@example.com' } }));
    fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
    await page.fill('#asp-say', 'Still you?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /connected your own AI/.test(document.getElementById('asp-msg').textContent)), 'H20 the sentence shows');
    await page.waitForTimeout(3500);
    chk(await page.evaluate(() => !document.getElementById('asp').hidden && ASB.hosted === false && /connected your own AI/.test(document.getElementById('asp-msg').textContent)),
      'H20 with the board already saying not hosted, it is still readable a few seconds on', JSON.stringify(await page.evaluate(() => ({ panel: !document.getElementById('asp').hidden, hosted: ASB.hosted }))));
    await page.click('#asp-x');
    chk(await waitFor(page, () => document.getElementById('asb').hidden && document.getElementById('asp').hidden, 3000), 'H20 closed, it goes');
    fs.rmSync(path.join(HOME, '.claude.json'), { force: true });

    // H21: the board withdraws hosted while the chat is open and nothing is being asked (they connected their own AI
    // in Settings). The chat says why rather than vanishing, and goes when they close it.
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true; }, 8000), 'H21 precondition: hosted');
    await page.click('#asb');
    fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'person@example.com' } }));
    fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
    await page.evaluate(() => { ASB.nextFind = 0; });
    chk(await waitFor(page, () => ASB.hosted === false, 8000), 'H21 precondition: the board has withdrawn it');
    const h21 = await page.evaluate(() => ({ panel: !document.getElementById('asp').hidden, msg: document.getElementById('asp-msg').textContent, send: document.getElementById('asp-send').disabled }));
    chk(h21.panel && /connected your own AI/.test(h21.msg) && h21.send, 'H21 the open chat says why and takes no more questions', JSON.stringify(h21));
    await page.click('#asp-fold');
    chk(await waitFor(page, () => document.getElementById('asb').hidden, 3000), 'H21 closed, it goes');
    fs.rmSync(path.join(HOME, '.claude.json'), { force: true });

    // H22: withdrawn while FOLDED, for someone who was using it: the bubble waits with the dot, and the reason is there
    // when opened. CONTROL (H22b): someone who never asked anything has no news to keep, and the bubble simply goes.
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    answer = { status: 200, body: { reply: 'Sure.', remaining: 20 } };
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true; }, 8000), 'H22 precondition: hosted');
    await page.click('#asb');
    await page.fill('#asp-say', 'One thing?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => ASB.wroteOnce === true && !ASB.sending), 'H22 precondition: they asked something');
    await page.click('#asp-fold');
    fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'person@example.com' } }));
    fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
    await page.evaluate(() => { ASB.nextFind = 0; });
    chk(await waitFor(page, () => ASB.hosted === false, 8000), 'H22 precondition: the board has withdrawn it');
    await page.waitForTimeout(2000);
    const h22 = await page.evaluate(() => ({ bubble: !document.getElementById('asb').hidden, dot: !document.querySelector('#asb .asb-dot').hidden }));
    chk(h22.bubble && h22.dot, 'H22 withdrawn while folded, the bubble waits with the dot', JSON.stringify(h22));
    await page.click('#asb');
    await waitFor(page, () => /connected your own AI/.test(document.getElementById('asp-msg').textContent), 2000);
    const h22o = await page.evaluate(() => ({ msg: document.getElementById('asp-msg').textContent, note: document.querySelector('#asp .asp-note').textContent }));
    chk(/connected your own AI/.test(h22o.msg) && /^This chat has ended/.test(h22o.note), 'H22 opened, it says why, and the note no longer offers the service', JSON.stringify(h22o));
    await page.click('#asp-x');
    chk(await waitFor(page, () => document.getElementById('asb').hidden, 3000), 'H22 closed, it goes');
    fs.rmSync(path.join(HOME, '.claude.json'), { force: true });
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true && ASB.wroteOnce === false; }, 8000), 'H22b precondition: hosted, never asked');
    fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'person@example.com' } }));
    await page.evaluate(() => { ASB.nextFind = 0; });
    chk(await waitFor(page, () => ASB.hosted === false && document.getElementById('asb').hidden, 8000), 'H22b CONTROL: never asked anything, it simply goes');
    fs.rmSync(path.join(HOME, '.claude.json'), { force: true });

    // H23: the board could not check which AI is connected (503 unchecked): nothing ends, the words stay, and a
    // later question goes through. H24: 409 no_connector: the board's sentence, and the chat has ended.
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true; }, 8000), 'H23 precondition: hosted');
    await page.click('#asb');
    answer = { status: 503, body: { error: 'we could not check which AI is connected just now; try again in a moment', code: 'unchecked' } };
    await page.fill('#asp-say', 'Check?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /could not check which AI/.test(document.getElementById('asp-msg').textContent)), 'H23 unchecked says so');
    const h23 = await page.evaluate(() => ({ box: document.getElementById('asp-say').value, hosted: ASB.hosted, ro: document.getElementById('asp-say').readOnly, send: document.getElementById('asp-send').disabled }));
    chk(h23.box === 'Check?' && h23.hosted === true && !h23.ro && !h23.send, 'H23 and nothing ends: the words stay and it can be asked again', JSON.stringify(h23));
    answer = { status: 409, body: { error: 'the setup assistant is not available on this computer right now', code: 'no_connector' } };
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => /not available on this computer right now/.test(document.getElementById('asp-msg').textContent) && document.getElementById('asp-say').readOnly), 'H24 no_connector: the board\'s sentence, and the chat has ended');
    await page.click('#asp-x');
    chk(await waitFor(page, () => document.getElementById('asb').hidden, 3000), 'H24 closed, it goes');

    // H26: a reason waiting behind the dot survives a reload in the same window, and is read after it.
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true; }, 8000), 'H26 precondition: hosted');
    answer = { status: 501, body: { error: 'the setup assistant arrives with the next Kosmos update', unsupported: true } };
    slow = 1500;
    await page.click('#asb');
    await page.fill('#asp-say', 'Reload me?');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await page.click('#asp-fold');
    chk(await waitFor(page, () => ASB.asideOnOpen === true, 4000), 'H26 precondition: a reason is waiting');
    slow = 0;
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && !b.querySelector('.asb-dot').hidden; }, 8000), 'H26 after a reload the bubble is back with its dot');
    await page.click('#asb');
    chk(await waitFor(page, () => /next Kosmos update/.test(document.getElementById('asp-msg').textContent), 2000), 'H26 and opening it reads the reason');
    await page.click('#asp-x');
    chk(await waitFor(page, () => document.getElementById('asb').hidden, 3000), 'H26 closed, it goes');

    // H13: a model of their own is connected (an install from before the guide, or a guide removed): the hosted
    // assistant is not offered and the route refuses, so Kosmos's key is never spent for them. CONTROL: H1.
    fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'person@example.com' } }));
    fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
    const own = await (await fetch(URL + '/api/setup-guide')).json();
    chk(own.reason === 'none' && own.hosted === false, 'H13 with a model of their own and no guide, the board does not offer the hosted assistant', JSON.stringify(own));
    const refused = await fetch(URL + '/api/setup-guide/hosted', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) });
    const rb = await refused.json();
    chk(refused.status === 409 && rb.code === 'own_model', 'H13 and the hosted route refuses them (it never reaches the connector)', JSON.stringify({ status: refused.status, rb }));
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    await page.waitForTimeout(3000);
    chk(!(await state(page)).bubble && await page.evaluate(() => ASB.hosted === false), 'H13 and no bubble is drawn');

    // H14: an unrelated agent took a name the guide seed recorded (409 not-guide): still no guide, so the hosted
    // assistant stands in rather than the bubble vanishing. CONTROL: H13, where a model of their own keeps it off.
    fs.rmSync(path.join(HOME, '.claude.json'), { force: true });
    fs.mkdirSync(path.dirname(instructions.fileFor('josh')), { recursive: true });
    fs.writeFileSync(instructions.fileFor('josh'), '# josh\n');
    fs.rmSync(path.join(path.dirname(instructions.fileFor('josh')), setupAssistant.GUIDE_MARKER), { force: true });
    setupAssistant.markSetupAssistantSeeded({ name: 'josh', via: 'browser-check' });
    const ng = await fetch(URL + '/api/setup-guide');
    const ngb = await ng.json();
    chk(ngb.reason === 'not-guide' && ngb.hosted === true, 'H14 precondition: a name that is not the guide answers not-guide, and says hosted', JSON.stringify({ status: ng.status, ngb }));
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true && ASB.guide === null; }, 8000), 'H14 and the hosted bubble stands in');
    unseed();

    // H16: an answer that lands while the chat is folded lights the gold dot, as a guide's reply does.
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true && ASB.guide === null; }, 8000), 'H16 precondition: hosted, no guide');
    answer = { status: 200, body: { reply: 'Folded answer.', remaining: 20 } };
    slow = 1500;
    await page.click('#asb');
    await page.fill('#asp-say', 'Fold me?');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await page.click('#asp-fold');
    chk(await waitFor(page, () => { const d = document.querySelector('#asb .asb-dot'); return !!d && !d.hidden; }, 5000), 'H16 answered while folded, the gold dot lights');
    slow = 0;

    // H17: a guide is made while a hosted answer is on its way: the late answer is kept with the hosted
    // conversation and nothing of it is written over the guide's chat (its allowance line, its reply).
    await page.click('#asb');
    answer = { status: 200, body: { reply: 'Late hosted answer.', remaining: 2 } };
    slow = 14000;
    await page.fill('#asp-say', 'Race?');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    fleet.install([fleet.agent('josh', { state: 'idle', displayName: 'Josh', role: 'Setup guide' }),
      fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
    seedGuide('josh');
    await page.evaluate(() => { ASB.nextFind = 0; });
    chk(await waitFor(page, () => ASB.guide === 'josh', 12000) && await page.evaluate(() => ASB.sending === true && !!document.querySelector('#asp-send[disabled]')),
      'H17 precondition: the guide is adopted while the answer is still on its way');
    await waitFor(page, () => ASB.sending === false, 16000);
    await page.waitForTimeout(300);
    const h17 = await page.evaluate(() => ({ msg: document.getElementById('asp-msg').textContent, th: document.getElementById('asp-th').textContent,
      sending: ASB.sending, send: document.getElementById('asp-send').disabled, kept: (sessionStorage.getItem('kosmos.asb.hosted.v1') || '').includes('Late hosted answer.') }));
    chk(!/left today/.test(h17.msg) && !/Late hosted answer/.test(h17.th), 'H17 the late hosted answer writes nothing over the guide\'s chat', JSON.stringify(h17));
    chk(!h17.sending && !h17.send && h17.kept, 'H17 and Send works again, with the answer kept in the hosted conversation', JSON.stringify(h17));
    slow = 0;
    unseed();
    fleet.install([fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);

    // H19: a refusal while folded (their own AI connected), then the guide is made before they open it: the guide's
    // chat opens clean, Send works, and no hosted step-aside runs against it.
    await page.evaluate(() => { try { sessionStorage.clear(); } catch { /* */ } });
    await boot();
    chk(await waitFor(page, () => { const b = document.getElementById('asb'); return b && !b.hidden && ASB.hosted === true && ASB.guide === null; }, 8000), 'H19 precondition: hosted, no guide');
    answer = { status: 409, body: { error: "you've connected your own AI, so this chat has ended", code: 'own_model' } };
    slow = 1500;
    await page.click('#asb');
    await page.fill('#asp-say', 'Still there?');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await page.click('#asp-fold');
    chk(await waitFor(page, () => ASB.asideOnOpen === true, 4000), 'H19 precondition: a folded refusal is waiting to be read');
    slow = 0;
    fleet.install([fleet.agent('josh', { state: 'idle', displayName: 'Josh', role: 'Setup guide' }),
      fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
    seedGuide('josh');
    await page.evaluate(() => { ASB.nextFind = 0; });
    chk(await waitFor(page, () => ASB.guide === 'josh', 15000), 'H19 precondition: the guide is adopted');
    chk(await waitFor(page, BUBBLE_SHOWN_ON_JOSH, 6000), 'H19 precondition: the bubble has repainted to the guide');
    const h19pre = await page.evaluate(() => ({ pending: ASB.asideOnOpen, dot: !document.querySelector('#asb .asb-dot').hidden && !document.getElementById('asb').hidden, bubble: !document.getElementById('asb').hidden }));
    chk(h19pre.bubble && h19pre.pending === false && !h19pre.dot, 'H19 the waiting hosted refusal and its dot are dropped when the guide is adopted', JSON.stringify(h19pre));
    await page.click('#asb');
    await page.waitForTimeout(500);
    const h19 = await page.evaluate(() => ({ sending: ASB.sending, send: document.getElementById('asp-send').disabled, msg: document.getElementById('asp-msg').textContent, pending: ASB.asideOnOpen }));
    chk(!h19.sending && !h19.send && h19.msg === '' && h19.pending === false, 'H19 the guide\'s chat opens clean: Send works and no hosted refusal runs against it', JSON.stringify(h19));
    // H25: the guide goes while its chat is open, and the hosted assistant stands in: the next question is asked of
    // the hosted assistant, not refused as "not on this computer".
    unseed();
    answer = { status: 200, body: { reply: 'Hosted here.', remaining: 20 } };
    const before25 = asked.length;
    await page.fill('#asp-say', 'Who answers?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => [...document.querySelectorAll('#asp-th .asp-m.him')].some((m) => m.textContent === 'Hosted here.'), 8000) && asked.length === before25 + 1,
      'H25 the guide gone, the question goes to the hosted assistant that stands in', JSON.stringify({ asked: asked.length - before25, msg: (await state(page)).msg }));
    chk(await page.evaluate(() => !document.getElementById('asp').hidden && ASB.hosted === true && ASB.guide === null), 'H25 and the chat stays open for the answer, now the hosted assistant\'s');
    await page.click('#asp-fold');
    fleet.install([fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);

    // H27 (#3660 fallback, Josh 2026-09-25 07:22): the guide is there but its OpenAI account is out of credits, so the
    // board says own_model_failing. The chat says so in one line with the fix, and questions go to the backup (the
    // hosted route), not the guide's thread. CONTROL: H8, the same guide answering, goes to its thread with no line.
    // The fleet fixture cannot make a card read out of credits, so the board's answer for that state (#3762's shape,
    // tested on the board side) is given here; the guide, its thread and everything else are the real board's.
    fleet.install([fleet.agent('josh', { state: 'idle', displayName: 'Josh', role: 'Setup guide' }),
      fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);
    seedGuide('josh');
    let failing27 = { ok: true, name: 'josh', hosted: true, hostedWhy: 'own_model_failing', problem: 'rate_limited', runner: 'codex' };
    await page.route(/\/api\/setup-guide$/, (route) => (failing27 && route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(failing27) }) : route.continue()));
    await page.evaluate(() => { ASB.nextFind = 0; });
    chk(await waitFor(page, () => ASB.guide === 'josh' && !!ASB.fallback, 20000), 'H27 the bubble takes the guide, and knows it cannot answer');
    await page.click('#asb');
    chk(await waitFor(page, () => document.querySelector('#asp .asp-note').textContent === "Your OpenAI account isn't answering right now, so I'm helping on Kosmos's backup. Add credits with OpenAI, or wait until the limit resets.", 6000),
      'H27 the chat says so in one line, with the fix', JSON.stringify((await state(page)).note));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'fallback-light.png') });
    answer = { status: 200, body: { reply: 'Your OpenAI account needs credits. Here is how.', remaining: 25 } };
    const before27 = asked.length, posts27 = threadPosts.length;
    await page.fill('#asp-say', 'Why is nothing working?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => [...document.querySelectorAll('#asp-th .asp-m.him')].some((m) => m.textContent === 'Your OpenAI account needs credits. Here is how.'), 8000)
      && asked.length === before27 + 1 && threadPosts.length === posts27, 'H27 the question goes to the backup, not the guide\'s thread, and the answer shows',
      JSON.stringify({ asked: asked.length - before27, posts: threadPosts.length - posts27 }));
    chk(await page.evaluate(() => document.getElementById('asp-say').value === '' && !document.getElementById('asp').hidden && document.querySelector('#asp .asp-note').textContent !== 'This chat has ended.'),
      'H27 the words left the box, and the chat carries on');
    // H28: the backup refuses with own_model (their AI answers again before the board's 15-second memo says so): back to
    // the guide, "answering again", the words kept in the box, and nothing ends.
    answer = { status: 409, body: { error: 'you\'ve connected your own AI, so this chat has ended', code: 'own_model' } };
    await page.fill('#asp-say', 'Still there?');
    await page.keyboard.press('Enter');
    chk(await waitFor(page, () => document.getElementById('asp-msg').textContent === 'Your own AI is answering again.', 8000), 'H28 a refusal in the fallback says their own AI is answering again', (await state(page)).msg);
    const h28 = await page.evaluate(() => ({ box: document.getElementById('asp-say').value, open: !document.getElementById('asp').hidden, note: document.querySelector('#asp .asp-note').textContent, fb: ASB.fallback, aside: ASB.asideShowing }));
    chk(h28.box === 'Still there?' && h28.open && h28.note === '' && h28.fb === null && !h28.aside, 'H28 the words stay in the box for the guide, and the chat does not end', JSON.stringify(h28));
    // H29: the board then says the guide answers (the real board: its card is idle): the next question goes to the
    // guide's thread. First the fallback again, so this reads the board's word, not H28's.
    failing27 = { ok: true, name: 'josh', hosted: true, hostedWhy: 'own_model_failing', problem: 'auth_failed', runner: null };
    chk(await waitFor(page, () => !!ASB.fallback && document.querySelector('#asp .asp-note').textContent === "Your Claude account isn't answering right now, so I'm helping on Kosmos's backup. Its Claude sign-in has stopped working: open the guide's page and choose Sign in again.", 15000),
      'H29 precondition: back in the fallback from the board\'s answer (a sign-in problem, no runner reads as Claude)', (await state(page)).note);
    failing27 = null;
    const g29 = await (await fetch(URL + '/api/setup-guide')).json();
    const back29 = g29.ok === true && g29.name === 'josh' && g29.hosted !== true;
    const before29 = asked.length, posts29 = threadPosts.length;
    await page.keyboard.press('Enter');
    chk(back29 && await waitFor(page, () => document.getElementById('asp-say').value === '', 8000) && asked.length === before29 && threadPosts.length === posts29 + 1,
      'H29 once the board says it answers, the question goes to the guide\'s thread', JSON.stringify({ back29, asked: asked.length - before29, posts: threadPosts.length - posts29 }));
    /* #4203: waited for, not read once. The send clears ASB.fallback when the board answers, then posts, and only
       repaints the note in its finally, AFTER one more poll round trip (asbSend: `await asbPoll(true); asbPaint()`).
       The waits above end when the box clears, which is before that repaint, so a single read could catch the old
       backup line for the length of one poll. Bounded: a note that never clears still fails, with what it said. */
    chk(await waitFor(page, () => ASB.fallback === null && document.querySelector('#asp .asp-note').textContent === '', 8000),
      'H29 and the backup line is gone', (await state(page)).note);
    chk((await state(page)).msg === 'Your own AI is answering again.', 'H29 and the chat says their own AI is answering again', (await state(page)).msg);
    await page.unroute(/\/api\/setup-guide$/);
    await page.click('#asp-fold');
    unseed();
    fleet.install([fleet.agent('beatrix', { state: 'idle', displayName: 'Beatrix', role: 'Collections Coordinator' })]);

    chk(MARK_WORKS && !fs.existsSync(RAN), 'H12 the connector never ran (CONTROL: run by hand at the start, it leaves its mark)', JSON.stringify({ MARK_WORKS }));
    chk(badResponses.length === 0, 'H11 no failed resource other than the refusals the check asked for', badResponses.join(' | '));
    chk(errs.length === 0, 'H11 no page errors', errs.join(' | '));
  } finally {
    await browser.close();
    server.close();
    for (const d of ROOTS) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); for (const f of fail) console.error('  FAIL  ' + f); process.exit(1); }
  console.log('\nall assistant-hosted checks passed (' + pass + ')');
})().catch((e) => { console.error(e); process.exit(1); });
