// Browser-check-surface: data-fed-ui pj-mode pj-add-ext-person pj-add-ext-agent pj-invite-panel pj-join-mode plus-gate-modal plus-gate-msg plus-gate-note plus-gate-close pj-mode-join plus-gate-signin PLUS_ENROLLED fr-invited frInvitedJoin pjEnterJoin
'use strict';
/**
 * fed-plus-gate: the #3312 federation UI gates on the Kosmos+ launch mode (Josh, 2026-09-21).
 *
 * WHAT THIS EXISTS TO CATCH. Federation is a Kosmos+ feature. fedGateMode() computes the mode
 * (show / signup / hidden) and fedGateStamp() stamps it on <html> as data-fed-ui, which the CSS
 * gate and fedShow() both read. The Create/Join toggle and both Add-external buttons always show;
 * the Plus-only content (#pj-invite-panel, #pj-join-mode) shows only in "show". A non-"show"
 * viewer who picks Join or an Add-external door gets the shared #plus-gate-modal (#3495).
 *
 * THE LEAK THIS MUST PREVENT: a non-member / unknown viewer on a live prod reaching the Plus-only
 * content. Arms 3 and 4 below.
 *
 * ARMS: 1-6 stamp each mode and read computed display (and that the removed standalone
 * #pj-plus-signup card stays gone; CONTROL #pj-add-agent stays shown). 7: the modal's Sign up
 * routes to the in-app Plus section. 8: Join and both Add-external doors open the modal with the
 * right copy, and Escape returns focus. 8c (#10537): "I already have Kosmos+, sign in" is in the Tab
 * trap and opens Settings' Kosmos+ email step; it is hidden on a computer read as signed in. 9: a
 * pre-flip member gets the coming-soon line with no Sign up (non-member control). 10: a live member
 * is not gated. 11 (#10540): first run's "I was invited to a project" ends setup and opens the
 * Kosmos+ prompt without Kosmos+, or Join a project's code field with it.
 *
 * HERMETIC: loads web/index.html over file://, boots no server; boot fetches stubbed before load.
 *
 * Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-fed-plus-gate.js
 */

const nodePath = require('node:path');

let playwright;
try { playwright = require('playwright'); }
catch {
  console.log('render-fed-plus-gate: playwright is not on NODE_PATH - SKIPPED, not passed.');
  process.exit(0);
}

const PAGE = 'file://' + nodePath.join(__dirname, '..', '..', 'web', 'index.html');
// #3495 (Angel): the Create/Join toggle and the Add-external buttons now ALWAYS show (grayed for a
// non-"show" viewer, which gates by MESSAGE via showPlusGate, not by hiding). Only the Plus-only
// CONTENT stays display-gated. So assertions split: ALWAYS shown in every arm, GATED hidden unless "show".
const ALWAYS = ['.pj-mode', '#pj-add-ext-person', '#pj-add-ext-agent'];
const GATED = ['#pj-invite-panel', '#pj-join-mode'];
const FED = ALWAYS.concat(GATED); // union, for the displays() queries below
const SIGNUP = '#pj-plus-signup';
const CONTROL = '#pj-add-agent';

const problems = [];
function check(name, pass, detail) {
  if (!pass) problems.push(name + (detail ? '  ' + detail : ''));
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  ' + detail : ''));
}

function initStub() {
  const enc = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  window.fetch = async () => enc(200, { agents: [] });
}

const displays = (page, sels) => page.evaluate((sels) => {
  const out = {};
  for (const s of sels) {
    const el = document.querySelector(s);
    out[s] = el ? getComputedStyle(el).display : 'MISSING';
  }
  return out;
}, sels);

// Drive the REAL shipped gate: stamp via fedGateStamp with fixture /api/status data,
// or clear the attribute for the default arm.
async function stamp(page, data) {
  await page.evaluate((d) => {
    if (d === null) document.documentElement.removeAttribute('data-fed-ui');
    else fedGateStamp(d);
  }, data);
}
const shown = (v) => v !== 'none' && v !== 'MISSING';

(async () => {
  let browser;
  try { browser = await playwright.chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-fed-plus-gate: could not start a browser'
      + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    console.error('  ' + (err && err.message ? err.message.split('\n')[0] : err));
    process.exit(1);
  }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addInitScript(initStub);
  const page = await ctx.newPage();
  await page.goto(PAGE);

  // Un-hide the ancestors of every gated node so the CSS gate is the only thing that can hide
  // them, and clear the two follow-on panels' own `hidden` attribute so THEIR display reflects
  // the gate too, not the attribute.
  const revealed = await page.evaluate((ids) => {
    let ok = true;
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) { ok = false; continue; }
      for (let n = el.parentElement; n; n = n.parentElement) {
        n.removeAttribute && n.removeAttribute('hidden');
        if (getComputedStyle(n).display === 'none') n.style.display = 'block';
      }
    }
    for (const id of ['pj-invite-panel', 'pj-join-mode']) {
      const el = document.getElementById(id);
      if (el) el.removeAttribute('hidden');
    }
    return ok;
  }, ['pj-mode-create', 'pj-add-ext-person', 'pj-add-ext-agent', 'pj-invite-panel', 'pj-join-mode', 'pj-add-agent']);
  if (!revealed) {
    check('fed-plus-gate: the federation entry points and the control are on the page', false,
      'one of pj-mode/pj-add-ext-*/pj-invite-panel/pj-join-mode/pj-add-agent is gone');
    await browser.close();
    process.exit(1);
  }

  // ARM 1: prod, NOT flipped -> both fed UI and sign-up hidden; control shown (ready-to-flip).
  await stamp(page, { sourceChannel: 'prod', federationLive: false, kosmos_plus: true });
  let d = await displays(page, FED.concat([SIGNUP, CONTROL]));
  check('prod NOT flipped: the toggle + Add-external buttons still show (grayed, gate by message)', ALWAYS.every((s) => shown(d[s])), JSON.stringify(d));
  check('prod NOT flipped: the Plus-only content (invite panel + join form) is hidden', GATED.every((s) => d[s] === 'none'), JSON.stringify(d));
  // #3495: the standalone sign-up card was removed (the shared modal carries sign-up).
  check('#3495 the standalone sign-up card is gone', d[SIGNUP] === 'MISSING', SIGNUP + ' = ' + d[SIGNUP]);
  check('prod NOT flipped: the local "Add an agent" control is still shown', shown(d[CONTROL]), CONTROL + ' = ' + d[CONTROL]);

  // ARM 2: prod, flipped + member -> fed UI shown, sign-up hidden.
  await stamp(page, { sourceChannel: 'prod', federationLive: true, kosmos_plus: true });
  d = await displays(page, FED.concat([SIGNUP]));
  check('prod flipped + MEMBER: the federation entry points are shown', FED.every((s) => shown(d[s])), JSON.stringify(d));

  // ARM 3: prod, flipped + non-member -> fed UI hidden, sign-up SHOWN.
  await stamp(page, { sourceChannel: 'prod', federationLive: true, kosmos_plus: false });
  d = await displays(page, FED.concat([SIGNUP]));
  check('prod flipped + NON-MEMBER: the toggle + Add-external buttons still show (grayed, gate by message)', ALWAYS.every((s) => shown(d[s])), JSON.stringify(d));
  check('prod flipped + NON-MEMBER: the Plus-only content (invite panel + join form) is hidden', GATED.every((s) => d[s] === 'none'), JSON.stringify(d));

  // ARM 4 (THE LEAK CONTROL): prod, flipped + UNKNOWN entitlement -> fed hidden, sign-up shown.
  await stamp(page, { sourceChannel: 'prod', federationLive: true, kosmos_plus: undefined });
  d = await displays(page, FED.concat([SIGNUP]));
  check('prod flipped + UNKNOWN: the Plus-only content stays hidden (FAIL-SAFE, no leak)', GATED.every((s) => d[s] === 'none'), JSON.stringify(d));
  check('prod flipped + UNKNOWN: the toggle + Add-external buttons still show (grayed)', ALWAYS.every((s) => shown(d[s])), JSON.stringify(d));

  // ARM 5: staging, entitlement unwired -> fed UI shown (review continuity), sign-up hidden.
  await stamp(page, { sourceChannel: 'staging', federationLive: false, kosmos_plus: undefined });
  d = await displays(page, FED.concat([SIGNUP]));
  check('staging (entitlement unwired): the federation entry points are shown for review', FED.every((s) => shown(d[s])), JSON.stringify(d));

  // ARM 6 (safe default): no data-fed-ui stamped yet -> both hidden (no first-tick flash).
  await stamp(page, null);
  d = await displays(page, FED.concat([SIGNUP]));
  check('default (no mode stamped): the Plus-only content is hidden (no first-tick flash)', GATED.every((s) => d[s] === 'none'), JSON.stringify(d));
  check('default (no mode stamped): the toggle + Add-external buttons still show (always-on)', ALWAYS.every((s) => shown(d[s])), JSON.stringify(d));

  // ARM 7 (the modal's Sign up is an ACTUAL go-sign-up, not dead copy): clicking it routes into
  // the in-app Kosmos Plus section (Josh's spec), driving the real handlers.
  await stamp(page, { sourceChannel: 'prod', federationLive: true, kosmos_plus: false });
  const routed = await page.evaluate(() => {
    showPlusGate('join');
    document.getElementById('plus-gate-go').click();
    const plus = document.querySelector('#panel-settings .dsec[data-sec="plus"]');
    const settingsTabOn = !!document.querySelector('.tab[data-tab="settings"].on, .tab[data-tab="settings"][aria-selected="true"]');
    return { plusShown: !!plus && !plus.hidden, settingsSec: (typeof SETTINGS_SEC !== 'undefined' ? SETTINGS_SEC : null), settingsTabOn };
  });
  check('the modal sign-up button routes into the in-app Kosmos Plus section', routed.plusShown && routed.settingsSec === 'plus', JSON.stringify(routed));

  // ARM 8 (#3495 Angel, the message-gate behaviour): a non-"show" viewer who SELECTS Join, or
  // CLICKS a grayed Add-external button, gets the shared Plus-gate MODAL (Josh's "show a message"),
  // not the gated form / a minted invite. Drive the REAL handlers (fedShow reads data-fed-ui) and
  // read the modal open-state + its copy. This is the behaviour this half exists to add.
  await page.evaluate(() => document.documentElement.setAttribute('data-fed-ui', 'signup')); // live, non-member -> not "show"
  const gate = await page.evaluate(() => {
    const modal = document.getElementById('plus-gate-modal');
    const msg = document.getElementById('plus-gate-msg');
    const closeBtn = document.getElementById('plus-gate-close');
    const note = document.getElementById('plus-gate-note');
    const signin = document.getElementById('plus-gate-signin');
    const read = () => ({ open: !!modal && !modal.hidden, copy: (msg && msg.textContent) || '', note: note && !note.hidden ? note.textContent : '',   // #10538
      signin: !!signin && !signin.closest('[hidden]') });   // #10537
    if (closeBtn) closeBtn.click();
    const joinR = document.getElementById('pj-mode-join');
    joinR.checked = true; joinR.dispatchEvent(new Event('change', { bubbles: true }));
    const join = read();
    const revertedToCreate = document.getElementById('pj-mode-create').checked === true;
    if (closeBtn) closeBtn.click();
    document.getElementById('pj-add-ext-person').click();
    const connect = read();
    if (closeBtn) closeBtn.click();
    document.getElementById('pj-add-ext-agent').click();
    const connectAgent = read();
    if (closeBtn) closeBtn.click();
    return { join, revertedToCreate, connect, connectAgent };
  });
  check('#3495 non-member selecting Join opens the Plus-gate modal, not the join form', gate.join.open, JSON.stringify(gate.join));
  check('#3495 the Join gate shows the JOIN copy', /must be logged in to access it/.test(gate.join.copy), gate.join.copy.slice(0, 90));
  // #10538: Join carries the line that joining needs an account and who to ask; Connect does not (the control).
  check('#10538 the Join gate says who to ask when there is no Kosmos+ account', /^If someone invited you and you do not have a Kosmos\+ account, ask them/.test(gate.join.note), gate.join.note);
  check('#10538 control: the connect gate carries no account line', gate.connect.note === '' && gate.connectAgent.note === '', JSON.stringify([gate.connect.note, gate.connectAgent.note]));
  check('#10537 the Join and both connect gates offer "I already have Kosmos+, sign in"', gate.join.signin && gate.connect.signin && gate.connectAgent.signin,
    JSON.stringify([gate.join.signin, gate.connect.signin, gate.connectAgent.signin]));
  check('#3495 selecting Join snaps the toggle back to Create (gated form never shown)', gate.revertedToCreate, 'create checked=' + gate.revertedToCreate);
  check('#3495 clicking a grayed Add-external button opens the Plus-gate modal', gate.connect.open, JSON.stringify({ open: gate.connect.open }));
  check('#3495 the connect gate shows the CONNECT copy', /signed in as a Kosmos\+ user/.test(gate.connect.copy), gate.connect.copy.slice(0, 90));
  // ARM 8b: the way out is real. Open the Join gate through the handler, press Escape, and the
  // modal closes with focus back on the selected Create tab (the explicit-opener path).
  // The file:// boot has no agents, so first-run opens and makes the rest of the page inert; a
  // person on the Projects screen has already closed it, so close it the same way (frClose).
  // frClose shows the board, which re-hides the add-project form, so reveal it again the way the
  // setup at the top does (the opener must be rendered to take focus back).
  await page.evaluate(() => {
    if (typeof frClose === 'function') frClose();
    for (let n = document.getElementById('pj-mode-create').parentElement; n; n = n.parentElement) {
      n.removeAttribute && n.removeAttribute('hidden');
      if (getComputedStyle(n).display === 'none') n.style.display = 'block';
    }
  });
  await page.evaluate(() => { const j = document.getElementById('pj-mode-join'); j.checked = true; j.dispatchEvent(new Event('change', { bubbles: true })); });
  const opened = await page.evaluate(() => document.activeElement && document.activeElement.id);
  check('#3495 opening the gate moves focus into it (Not now)', opened === 'plus-gate-close', 'focus=' + opened);
  await page.keyboard.press('Escape');
  const esc = await page.evaluate(() => ({ closed: document.getElementById('plus-gate-modal').hidden, focus: document.activeElement && document.activeElement.id }));
  check('#3495 Escape closes the gate and returns focus to the Create tab', esc.closed && esc.focus === 'pj-mode-create', JSON.stringify(esc));
  const tip = await page.evaluate(() => document.getElementById('pj-add-ext-person').title);
  check('#3495 a gated Add-external door says it needs Kosmos Plus before the click', /needs Kosmos\+/.test(tip), tip);

  // ARM 8c (#10537): the sign-in is reached by the real Tab trap (Sign up -> sign-in -> wraps to Not now), and
  // pressing it closes the prompt and opens Settings' Kosmos+ section at its email step (the stub answers
  // /api/remote with no `enrolled`, so this computer reads as not signed in).
  await page.evaluate(() => { const j = document.getElementById('pj-mode-join'); j.checked = true; j.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.focus('#plus-gate-go');
  await page.keyboard.press('Tab');
  const tab1 = await page.evaluate(() => document.activeElement && document.activeElement.id);
  await page.keyboard.press('Tab');
  const tab2 = await page.evaluate(() => document.activeElement && document.activeElement.id);
  check('#10537 Tab from Sign up reaches the sign-in, then wraps to Not now', tab1 === 'plus-gate-signin' && tab2 === 'plus-gate-close', tab1 + ' then ' + tab2);
  await page.click('#plus-gate-signin');
  const landed = await page.waitForFunction(() => {
    const email = document.getElementById('plus-signin-email');
    return document.getElementById('plus-gate-modal').hidden && document.activeElement === email && !!email && email.getClientRects().length > 0;
  }, null, { timeout: 5000 }).then(() => true, () => false);
  const where = await page.evaluate(() => ({ modalHidden: document.getElementById('plus-gate-modal').hidden, focus: document.activeElement && document.activeElement.id,
    sec: typeof SETTINGS_SEC !== 'undefined' ? SETTINGS_SEC : null }));
  check('#10537 the sign-in closes the prompt and lands on the Kosmos+ email field', landed && where.sec === 'plus', JSON.stringify(where));
  // Hidden on a computer the Kosmos+ section read as signed in (a lapsed account: "sign in" would be false); CONTROL: shown when not.
  const enrolled = await page.evaluate(() => {
    const row = () => !document.getElementById('plus-gate-signin').closest('[hidden]');
    PLUS_ENROLLED = true; showPlusGate('join', null); const on = row(); hidePlusGate();   // eslint-disable-line no-undef
    PLUS_ENROLLED = false; showPlusGate('join', null); const off = row(); hidePlusGate();   // eslint-disable-line no-undef
    return { on, off };
  });
  check('#10537 a computer read as signed in gets no sign-in on the prompt (control: one that is not does)', enrolled.on === false && enrolled.off === true, JSON.stringify(enrolled));
  check('#3495 the grayed Add-external AGENT button opens the same modal with the CONNECT copy',
    gate.connectAgent.open && /signed in as a Kosmos\+ user/.test(gate.connectAgent.copy), JSON.stringify({ open: gate.connectAgent.open }));

  // ARM 9 (#3495): a MEMBER gated only because prod has not flipped gets the "soon" copy and no
  // Sign up button (telling a paying member to sign up is false). Control: a non-member on the
  // same channel still gets Josh's copy and the button.
  const member = await page.evaluate(() => {
    fedGateStamp({ sourceChannel: 'prod', federationLive: false, kosmos_plus: true });
    const go = document.getElementById('plus-gate-go');
    const joinR = document.getElementById('pj-mode-join');
    joinR.checked = true; joinR.dispatchEvent(new Event('change', { bubbles: true }));
    const m = { open: !document.getElementById('plus-gate-modal').hidden, copy: document.getElementById('plus-gate-msg').textContent, goHidden: go.hidden, noteHidden: document.getElementById('plus-gate-note').hidden,
      signinHidden: !!document.getElementById('plus-gate-signin').closest('[hidden]') };   // #10537
    document.getElementById('plus-gate-close').click();
    fedGateStamp({ sourceChannel: 'prod', federationLive: false, kosmos_plus: false });
    joinR.checked = true; joinR.dispatchEvent(new Event('change', { bubbles: true }));
    const n = { copy: document.getElementById('plus-gate-msg').textContent, goHidden: go.hidden };
    document.getElementById('plus-gate-close').click();
    return { m, n };
  });
  check('#3495 a member before the flip gets the coming-soon copy, with no Sign up button',
    member.m.open && /already a member/.test(member.m.copy) && member.m.goHidden === true && member.m.noteHidden === true && member.m.signinHidden === true, JSON.stringify(member.m));   // #10538: no account line for a member
  check('#3495 control: a non-member before the flip still gets the JOIN copy and the Sign up button',
    /must be logged in to access it/.test(member.n.copy) && member.n.goHidden === false, JSON.stringify(member.n));

  // ARM 10 (#3495): the ALLOWED branch. A "show" viewer selecting Join reaches the join mode, and
  // the Add-external buttons do not open the gate. Control: ARM 8 proves the gate opens when not "show".
  const allowed = await page.evaluate(() => {
    fedGateStamp({ sourceChannel: 'prod', federationLive: true, kosmos_plus: true });
    window.pjMintInvite = () => {};
    const modal = document.getElementById('plus-gate-modal');
    const joinR = document.getElementById('pj-mode-join');
    joinR.checked = true; joinR.dispatchEvent(new Event('change', { bubbles: true }));
    const joinOpen = !modal.hidden; const joinStays = joinR.checked;
    document.getElementById('pj-mode-create').checked = true;
    document.getElementById('pj-mode-create').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('pj-add-ext-person').click();
    const connectOpen = !modal.hidden;
    return { joinOpen, joinStays, connectOpen };
  });
  check('#3495 a member on a live channel selecting Join is NOT gated (no modal, Join stays selected)', !allowed.joinOpen && allowed.joinStays, JSON.stringify(allowed));
  check('#3495 a member on a live channel clicking Add-external is NOT gated (no modal)', !allowed.connectOpen, JSON.stringify(allowed));

  // ARM 11 (#10540): a fresh page opens first run (no agents). "I was invited to a project" ends setup through
  // frFinish and, without Kosmos+, opens the prompt with focus on Not now; CONTROL: with Kosmos+, Join a project's
  // code field takes focus and no prompt opens. The gate is held so the next status tick cannot restamp it.
  for (const mode of ['signup', 'show']) {
    const fp = await ctx.newPage();
    await fp.goto(PAGE);
    const shownFr = await fp.waitForSelector('#fr-invited', { state: 'visible', timeout: 8000 }).then(() => true, () => false);
    await fp.evaluate((m) => {
      document.documentElement.setAttribute('data-fed-ui', m);
      window.fedGateStamp = () => document.documentElement.setAttribute('data-fed-ui', m);
    }, mode);
    if (shownFr) await fp.click('#fr-invited');
    const want = mode === 'show' ? 'pj-join-code' : 'plus-gate-close';
    const ok = shownFr && await fp.waitForFunction((w) => document.activeElement && document.activeElement.id === w, want, { timeout: 8000 }).then(() => true, () => false);
    const st = await fp.evaluate(() => ({ firstRunHidden: document.getElementById('firstrun').hidden, gateOpen: !document.getElementById('plus-gate-modal').hidden,
      focus: document.activeElement && document.activeElement.id }));
    if (mode === 'signup') check('#10540 "I was invited to a project" without Kosmos+ ends setup and opens the Kosmos+ prompt (focus on Not now)', ok && st.firstRunHidden && st.gateOpen, JSON.stringify(Object.assign({ shownFr }, st)));
    else check('#10540 control: with Kosmos+ it ends setup and focuses Join a project\'s code, no prompt', ok && st.firstRunHidden && !st.gateOpen, JSON.stringify(Object.assign({ shownFr }, st)));
    await fp.close();
  }

  await browser.close();
  if (problems.length) {
    console.error('render-fed-plus-gate: ' + problems.length + ' problem(s)');
    for (const p of problems) console.error('  FAIL  ' + p);
    process.exit(1);
  }
  console.log('render-fed-plus-gate: all arms passed.');
})().catch((err) => { console.error('FAIL  render-fed-plus-gate: crashed: ' + (err && err.message ? err.message : err)); process.exit(1); });
