// Browser-check-surface: acct-gemini-flow acct-gemini-pick acct-gemini-sub-step acct-keyed-install acct-gemini-sub-paste-row acct-gemini-sub-paste acct-gemini-sub-paste-go acct-gemini-sub-page acct-gemini-sub-terms-row acct-gemini-sub-terms-share acct-gemini-sub-terms-go acct-success-make acct-gemini-sub-spin
// Browser-check-functions: acctMakeAgentOn createEnter openCreate createStart cstep
'use strict';
/**
 * kosmos#3874: Settings, AI Models, Add a provider offers Gemini on a Google subscription, as the
 * first-run Gemini row does. HERMETIC (file://, fetch stubbed; Antigravity's routes answer from a
 * script). Asserts:
 *   - where it is offered, picking Google Gemini shows the choice (Sign in with Google / Use an
 *     API key) first, with no key box and no download showing, and focus on the first choice;
 *   - "Use an API key" with the Gemini CLI missing goes to its download step;
 *   - switching provider and back returns to the choice (nothing left over);
 *   - "Sign in with Google" walks not installed -> Install Antigravity -> Sign in with Google (the
 *     hidden sign-in, #3998) -> the code pasted in the dialog -> the gold connected box, in the
 *     dialog, each press posting only its own route, with focus kept inside the dialog;
 *   - #4960: Antigravity's terms are asked in the dialog (both links, the data-sharing box as
 *     Antigravity has it, focus on Agree and continue), and the person's answer goes to the board;
 *   - Stop partway returns to the choice;
 *   - a slow availability read answering after the dialog closed, or after a switch to Grok, paints
 *     no Gemini choice (the visit re-check after agyAsk), and the same read on an open dialog does;
 *   - a keyboard press on the step's button keeps focus in the dialog (on Stop) while it hides;
 *   - at a 320px viewport the "Google Gemini (Google subscription)" row keeps its mark and name on one line;
 *   - control: where it is NOT offered, the choice never shows and Gemini goes to its download.
 *   - kosmos#9796: the connected card offers Make a Gemini agent (focused, the way out reads Done), and pressing it
 *     closes the dialog on the New agent form; the check after a sign-in says what it is and shows progress; the
 *     Gemini row draws a confirmed sign-in green, with Check now.
 * SHOT_DIR=<dir> saves screenshots of the choice, the terms (#4960) and of Ready.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-settings-agy-3874.js
 */
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { console.log('render-settings-agy-3874: playwright not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

async function openPage(browser, offered) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  await page.addInitScript((isOffered) => {
    window.__posts = [];
    window.__check = [{ installed: false, signedIn: false }];
    window.__signin = [{ state: 'starting' }];   // #3998: what GET /api/antigravity/signin answers, in turn
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.setInterval = () => 0;
    window.fetch = async (url, opts) => {
      const u = String(url);
      const post = opts && opts.method === 'POST';
      // #3998: the hidden sign-in's addresses (engine/agysignin.js stood in for).
      if (/\/api\/antigravity\/signin(\/(code|show|stop|agree|switch))?$/.test(u)) {   // #9809 added switch
        const which = u.endsWith('/signin') ? 'signin' : u.split('/').pop();
        const ID = 'a1b2c3d4e5f60718';   // the sign-in start() names; every state read carries it
        if (!post) return enc({ id: ID, ...(window.__signin.length > 1 ? window.__signin.shift() : window.__signin[0]) });
        window.__posts.push(which);
        if (which === 'code') { const b = JSON.parse(opts.body || '{}'); window.__codeSent = b.code; window.__codeId = b.id; }
        if (which === 'agree') { window.__agree = JSON.parse(opts.body || '{}'); window.__signin = [{ state: 'setup', step: 'terms' }, { state: 'done' }]; }
        return enc({ ok: true, id: ID, state: which === 'signin' || which === 'switch' ? 'starting' : 'checking' });
      }
      if (/\/api\/antigravity\/(check|install)$/.test(u) && post) {
        const which = u.split('/').pop();
        window.__posts.push(which);
        if (which === 'check') return enc(window.__check.length > 1 ? window.__check.shift() : window.__check[0]);
        return enc({ ok: true, installed: true });
      }
      if (/\/api\/antigravity(\?|$)/.test(u)) {
        if (window.__agyHold) await window.__agyHold;   // a slow availability read, released by the check
        return enc({ enabled: true, supported: isOffered, installed: window.__agyInstalled === true });   // #9809: an installed computer settles the read
      }
      if (/\/api\/runners(\?|$)/.test(u) && window.__runnersHold) await window.__runnersHold;   // #9809: a runner read that answers late
      if (/\/api\/runners(\?|$)/.test(u)) return enc({ runners: { gemini: { present: false, downloadBytes: 20772697, job: null }, grok: { present: true } } });
      if (/\/api\/accounts(\?|$)/.test(u)) return enc({ accounts: window.__accounts || [] });
      if (/\/api\/history(\?|$)/.test(u)) return enc({ readable: false });   // Settings reads it when shown (#9796 row arm)
      return enc({});
    };
  }, offered);
  await page.goto(PAGE);
  return { page, errs, q: (fn, arg) => page.evaluate(fn, arg) };
}
const settle = () => new Promise((r) => setTimeout(r, 300));
const view = () => ({
  flow: !document.getElementById('acct-gemini-flow').hidden,
  pick: !document.getElementById('acct-gemini-pick').hidden,
  sub: !document.getElementById('acct-gemini-sub-step').hidden,
  key: !document.getElementById('acct-apikey-flow').hidden,
  install: !document.getElementById('acct-keyed-install').hidden,
  text: document.getElementById('acct-gemini-sub-code').textContent,
  button: document.getElementById('acct-gemini-sub-go').hidden ? '' : document.getElementById('acct-gemini-sub-go').textContent,
  stop: !document.getElementById('acct-gemini-sub-cancel-row').hidden,
  focus: document.activeElement && document.activeElement.id,
  posts: window.__posts.slice(),
});

(async () => {
  let browser;
  try { browser = await chromium.launch({ headless: process.env.HEADED === '0' }); }
  catch (err) {
    console.error('FAIL  render-settings-agy-3874: could not start a browser' + (process.env.HEADED === '0' ? '.' : ' (headed; try HEADED=0).'));
    process.exit(1);
  }
  const shots = process.env.SHOT_DIR;
  const { page, errs, q } = await openPage(browser, true);
  const V = `(${view})()`;
  const look = () => q(V);
  const open = async (which) => { await q((w) => { if (w === 'open') openAcctAdd(); else acctPick(w); }, which); await q(settle); };

  await q(() => { frClose(); });   // first run is up on a fresh page and makes the rest inert (as render-keyed-install-3713)
  await open('open');
  await open('google');
  const a = await look();
  chk(a.flow && a.pick && !a.sub && !a.key && !a.install && a.focus === 'acct-gemini-pick-sub',
    'offered: Google Gemini shows the choice first, no key box and no download, focus on Sign in with Google', JSON.stringify(a));
  const labels = await q(() => [document.getElementById('acct-gemini-pick-sub').textContent, document.getElementById('acct-gemini-pick-key').textContent]);
  chk(labels[0] === 'Sign in with Google' && labels[1] === 'Use an API key', 'the choice names the provider, as Settings\' Grok and ChatGPT do', JSON.stringify(labels));
  if (shots) await page.locator('#acct-add-dialog').screenshot({ path: path.join(shots, 'settings-gemini-choice-3874.png') });

  await q(() => document.getElementById('acct-gemini-pick-key').click());
  await q(settle);
  const b = await look();
  chk(!b.flow && b.install && !b.key, 'Use an API key with the Gemini CLI missing goes to its download', JSON.stringify(b));

  await open('xai');
  await open('google');
  const c = await look();
  chk(c.flow && c.pick && !c.install && !c.key, 'switching provider and back returns to the choice, nothing left over', JSON.stringify(c));

  await q(() => { window.__check = [{ installed: false, signedIn: false }, { installed: true, signedIn: true }]; document.getElementById('acct-gemini-pick-sub').click(); });
  await q(settle);
  const d1 = await look();
  chk(d1.sub && !d1.pick && /not on this computer yet/.test(d1.text) && d1.button === 'Install Antigravity' && d1.stop && d1.posts.join() === 'check',
    'Sign in with Google checks at once and offers Install Antigravity, with Stop', JSON.stringify(d1));
  await q(() => { const g = document.getElementById('acct-gemini-sub-go'); g.focus(); g.click(); });
  await q(settle);
  const d2 = await look();
  chk(d2.focus === 'acct-gemini-sub-cancel' || d2.focus === 'acct-gemini-sub-go', 'a keyboard press keeps focus inside the dialog while the button it pressed hides', JSON.stringify({ focus: d2.focus }));
  chk(d2.button === 'Sign in with Google' && d2.posts.join() === 'check,install', 'Install runs, then offers Sign in with Google (no check spent)', JSON.stringify(d2));
  /* #3998: no Terminal. The press starts the hidden sign-in; the step shows a paste box for the code
     Google's page shows, with a way back to Google's page. */
  await q(() => { window.__signin = [{ state: 'code', url: 'https://accounts.google.com/o/oauth2/auth?x=1' }]; document.getElementById('acct-gemini-sub-go').click(); });
  await q(() => new Promise((r) => setTimeout(r, 1500)));
  const d3 = await q(() => ({
    posts: window.__posts.slice(), text: document.getElementById('acct-gemini-sub-code').textContent,
    paste: !document.getElementById('acct-gemini-sub-paste-row').hidden,
    page: document.getElementById('acct-gemini-sub-page').getAttribute('href'),
    focus: document.activeElement && document.activeElement.id,
  }));
  chk(d3.posts.join() === 'check,install,signin' && d3.paste && /copy the code Google shows and paste it below/.test(d3.text)
      && d3.page === 'https://accounts.google.com/o/oauth2/auth?x=1' && d3.focus === 'acct-gemini-sub-paste',
    '#3998 Sign in with Google starts the hidden sign-in and asks for Google\'s code in the dialog, focus in the box', JSON.stringify(d3));
  if (shots) await page.locator('#acct-add-dialog').screenshot({ path: path.join(shots, 'settings-gemini-paste-3998.png') });
  /* #4960: after the code, Antigravity's terms, asked in the dialog with the box as Antigravity has it (ticked). */
  await q(() => { document.getElementById('acct-gemini-sub-paste').value = '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v';
    window.__signin = [{ state: 'checking', step: 'code-sent' }, { state: 'terms', step: 'terms', terms: { dataUse: true, termsUrl: 'https://antigravity.google/terms', privacyUrl: 'https://policies.google.com/privacy' } }];
    document.getElementById('acct-gemini-sub-paste-go').click(); });
  await q(() => new Promise((r) => setTimeout(r, 2800)));
  const t1 = await q(() => {
    const row = document.getElementById('acct-gemini-sub-terms-row');
    const box = document.getElementById('acct-gemini-sub-terms-share');
    return { shown: !row.hidden && row.offsetParent !== null, checked: box.checked,
      tos: document.getElementById('acct-gemini-sub-terms-tos').getAttribute('href'), privacy: document.getElementById('acct-gemini-sub-terms-privacy').getAttribute('href'),
      focus: document.activeElement && document.activeElement.id, text: document.getElementById('acct-gemini-sub-code').textContent,
      label: box.labels && box.labels[0] ? box.labels[0].textContent.trim() : '' };
  });
  chk(t1.shown && t1.checked && t1.tos === 'https://antigravity.google/terms' && t1.privacy === 'https://policies.google.com/privacy'
      && t1.focus === 'acct-gemini-sub-terms-intro' && t1.text === 'Almost done. One last step from Google:' && /^Also let Google collect/.test(t1.label),
    '#4960 the terms are asked in the dialog: both links, the box as Antigravity has it, focus on their first words (not Agree)', JSON.stringify(t1));
  if (shots) await page.locator('#acct-add-dialog').screenshot({ path: path.join(shots, 'settings-gemini-terms-4960.png') });
  await q(() => { document.getElementById('acct-gemini-sub-terms-share').click(); document.getElementById('acct-gemini-sub-terms-go').click(); });
  await q(() => new Promise((r) => setTimeout(r, 2800)));
  const t2 = await q(() => window.__agree);
  chk(t2 && t2.id === 'a1b2c3d4e5f60718' && t2.dataUse === false, '#4960 Agree and continue sends the person\'s answer (unticked: no data sharing) for this sign-in', JSON.stringify(t2));
  const d4 = await q(() => ({
    code: window.__codeSent, codeId: window.__codeId, box: !document.getElementById('acct-success-box').hidden,
    focusIn: !!(document.activeElement && document.activeElement !== document.body && document.activeElement.closest('#acct-add-dialog')),
    boxText: document.getElementById('acct-success-box').textContent.replace(/\s+/g, ' ').trim(),
    flow: !document.getElementById('acct-gemini-flow').hidden,
  }));
  chk(d4.focusIn, '#3998 focus stays inside the dialog after the paste box hides (not dropped behind it)', JSON.stringify({ focusIn: d4.focusIn }));
  chk(d4.code === '4/0AXlqoi78ZmW2ZEDHmXTxfTTbEqk1iq3YSD1LPLn9DJBTH8v' && d4.codeId === 'a1b2c3d4e5f60718' && d4.box && /Gemini is connected/.test(d4.boxText) && !d4.flow,
    '#3998 the pasted code goes to the board, and the dialog ends on the gold connected box, like GPT and Grok', JSON.stringify(d4));
  /* kosmos#9796: the connected card is not a dead end. */
  const m1 = await q(() => {
    const make = document.getElementById('acct-success-make'); const close = document.getElementById('acct-success-close');
    const r = make.getBoundingClientRect();
    return { shown: !make.hidden && r.width > 0 && r.height > 0, label: make.textContent, focus: document.activeElement && document.activeElement.id,
      close: close.textContent, box: document.getElementById('acct-success-box').textContent.replace(/\s+/g, ' ').trim() };
  });
  chk(m1.shown && m1.label === 'Make a Gemini agent' && m1.focus === 'acct-success-make' && m1.close === 'Done' && /answered Kosmos just now, so it is working/.test(m1.box),
    '#9796 the connected card offers Make a Gemini agent (focused), the way out reads Done, and the box says Antigravity answered', JSON.stringify(m1));
  if (shots) await page.locator('#acct-add-dialog').screenshot({ path: path.join(shots, 'settings-gemini-connected-3998.png') });
  await q(() => { closeAcctAdd(); });
  await open('open');

  await open('xai');
  await open('google');
  await q(() => { window.__check = [{ installed: false, signedIn: false }]; document.getElementById('acct-gemini-pick-sub').click(); });
  await q(settle);
  await q(() => document.getElementById('acct-gemini-sub-cancel').click());
  const e = await look();
  chk(e.pick && !e.sub && e.focus === 'acct-gemini-pick-sub' && e.button === 'Sign in with Google', 'Stop partway returns to the choice, the step\'s button reset', JSON.stringify(e));
  chk(errs.length === 0, 'no page errors (offered)', errs.join(' | '));
  await page.close();

  // A slow availability read: closed, then switched, mid-read. Each on a fresh page (agyAsk settles once).
  for (const leave of ['close', 'switch', 'stay']) {
    const s = await openPage(browser, true);
    const r = await s.q(async (how) => {
      let release; window.__agyHold = new Promise((ok) => { release = ok; });
      frClose(); openAcctAdd(); acctPick('google');
      await new Promise((ok) => setTimeout(ok, 200));
      if (how === 'close') closeAcctAdd(); else if (how === 'switch') acctPick('xai');
      release();
      await new Promise((ok) => setTimeout(ok, 300));
      return { flow: !document.getElementById('acct-gemini-flow').hidden, grok: !document.getElementById('acct-grok-flow').hidden,
        modal: !document.getElementById('acct-add-modal').hidden };
    }, leave);
    if (leave === 'stay') chk(r.flow && r.modal, 'control: the same slow read on an open dialog does paint the choice', JSON.stringify(r));
    else chk(!r.flow, 'a slow availability read answering after a ' + leave + ' paints no Gemini choice', JSON.stringify(r));
    chk(s.errs.length === 0, 'no page errors (slow read, ' + leave + ')', s.errs.join(' | '));
    await s.page.close();
  }

  // A narrow screen: the long name stays on its mark's line (it shrinks with an ellipsis), only the
  // pill wraps. Measured 360px down to 240px: the list holds at 288px and the name shrinks in place.
  {
    const s = await openPage(browser, true);
    await s.page.setViewportSize({ width: 320, height: 700 });
    await s.q(settle);
    const g = await s.q(() => {
      const select = document.getElementById('create-provider');
      const wrap = select && select.parentNode.querySelector('.pcombo');
      if (!wrap) return { fatal: 'no .pcombo on #create-provider' };
      for (let p = select; p && p !== document.body; p = p.parentNode) {
        if (p.hasAttribute && p.hasAttribute('hidden')) p.hidden = false;
        if (p.style && p.style.display === 'none') p.style.display = '';
      }
      wrap.querySelector('.pcombo-trigger').click();
      const li = wrap.querySelector('.pcombo-opt[data-value="antigravity"]');
      if (!li || li.offsetParent === null) return { fatal: 'the antigravity row is not showing' };
      const m = li.querySelector('.pcombo-mark').getBoundingClientRect();
      const n = li.querySelector('.pcombo-name').getBoundingClientRect();
      return { sameLine: Math.abs((m.top + m.height / 2) - (n.top + n.height / 2)) < 6, mark: Math.round(m.top), name: Math.round(n.top) };
    });
    chk(!g.fatal && g.sameLine, 'at 320px the Gemini (Google subscription) row keeps its mark and name on one line', JSON.stringify(g));
    await s.page.close();
  }

  /* kosmos#9796: pressing Make a Gemini agent leaves the dialog for the New agent form; another provider's success
     after it has no such button (control); the confirming step says what it is, with its progress mark. */
  {
    const g = await openPage(browser, true);
    await g.q(() => { frClose(); openAcctAdd(); }); await g.q(settle);
    const c0 = await g.q(() => {
      acctShowSuccess('your Claude account');
      const make = document.getElementById('acct-success-make');
      return { hidden: make.hidden, close: document.getElementById('acct-success-close').textContent, focus: document.activeElement && document.activeElement.id };
    });
    chk(c0.hidden && c0.close === 'Close' && c0.focus === 'acct-success-close', '#9796 control: a success with no next step keeps the one Close button', JSON.stringify(c0));
    await g.q(() => { closeAcctAdd(); openAcctAdd(); acctPick('google'); }); await g.q(settle);
    await g.q(() => document.getElementById('acct-gemini-pick-sub').click()); await g.q(settle);
    const w = await g.q(() => {
      ACCT_AGY_SUB.say(AGY_CONFIRMING_WORDS, '', false, false, true);
      const spin = document.getElementById('acct-gemini-sub-spin'); const r = spin.getBoundingClientRect();
      const out = { text: document.getElementById('acct-gemini-sub-code').textContent, spin: !spin.hidden && r.width > 0 && r.height > 0,
        stop: !document.getElementById('acct-gemini-sub-cancel-row').hidden };
      ACCT_AGY_SUB.say('Paste the code', '', false);
      out.after = spin.hidden;
      return out;
    });
    chk(/^Confirming the sign-in: Kosmos is asking Antigravity one short question\. This can take up to a minute/.test(w.text) && w.spin && w.stop && w.after,
      '#9796 the check after a sign-in says what it is and how long, shows its progress mark with Stop, and the mark goes when the step waits on the person', JSON.stringify(w));
    await g.q(() => { closeAcctAdd(); openAcctAdd(); acctPick('google'); }); await g.q(settle);
    await g.q(() => { window.__check = [{ installed: true, signedIn: true }]; document.getElementById('acct-gemini-pick-sub').click(); }); await g.q(settle);
    const m2 = await g.q(async () => {
      const before = { make: !document.getElementById('acct-success-make').hidden, modal: !document.getElementById('acct-add-modal').hidden };
      document.getElementById('acct-success-make').click();
      await new Promise((r) => setTimeout(r, 400));
      let pref = null; try { pref = localStorage.getItem(CREATE_PREF_KEYS.provider); } catch { pref = 'blocked'; }
      const panel = document.getElementById('panel-create'); const r = panel.getBoundingClientRect();
      const a = document.activeElement;
      return { before, modalOpen: !document.getElementById('acct-add-modal').hidden, create: !panel.hidden && r.width > 0 && r.height > 0, pref,
        focusIn: !!(a && a !== document.body && panel.contains(a)), focusOn: a && (a.id || a.className) };
    });
    chk(m2.before.make && m2.before.modal && !m2.modalOpen && m2.create && m2.pref === 'antigravity' && m2.focusIn,
      '#9796 Make a Gemini agent closes the dialog and opens the New agent form, with Gemini on the subscription recorded as the provider to open on and focus inside the form', JSON.stringify(m2));
    chk(g.errs.length === 0, 'no page errors (#9796 success card)', g.errs.join(' | '));
    await g.page.close();
  }
  /* kosmos#9796: the row in AI Models. A sign-in a real request confirmed is green; the control row is the muted one. */
  const dots = [];
  for (const [name, conn, cls, words] of [
    ['confirmed', { state: 'connected', badge: 'working', observedFrom: 'check', observedAgeMs: 120000 }, 'acct-connected', /^Signed in · confirmed 2 minutes ago/],
    ['control: no date', { state: 'connected', badge: 'signed_in_unverified' }, 'acct-unknown', /^Signed in/]]) {
    const g = await openPage(browser, true);
    const r = await g.q(async (c) => {
      window.__accounts = [{ provider: 'antigravity', providerName: 'Gemini', dir: null, authMode: 'antigravity', email: null, connection: c }];
      frClose(); showTab('settings'); settingsOpen('accounts');
      await paintAccounts();
      await new Promise((ok) => setTimeout(ok, 300));
      const row = document.querySelector('[data-agy-row]');
      if (!row) return { row: false };
      const pill = row.querySelector('.acct-box-top > span:last-child');
      const check = row.querySelector('[data-agy-check]'); const cr = check ? check.getBoundingClientRect() : { width: 0, height: 0 };
      return { row: true, cls: pill.className, words: pill.textContent, check: !!check && cr.width > 0 && cr.height > 0, checkText: check && check.textContent,
        color: getComputedStyle(pill.querySelector('.dot')).backgroundColor };
    }, conn);
    chk(r.row && r.cls === cls && words.test(r.words) && r.check && r.checkText === 'Check now', '#9796 the Gemini row, ' + name + ': ' + cls + ' with Check now', JSON.stringify(r));
    chk(g.errs.length === 0, 'no page errors (#9796 row, ' + name + ')', g.errs.join(' | '));
    dots.push(r.color);
    await g.page.close();
  }
  chk(dots.length === 2 && dots[0] && dots[1] && dots[0] !== dots[1], '#9796 the confirmed row\'s dot is drawn a different colour from the unconfirmed control\'s', JSON.stringify(dots));

  /* kosmos#9809: Use a different account on the row. Antigravity signs out at once and asks nothing, so the row asks:
     one press arms and shows the warning (naming the account) and starts nothing; the second starts the sign-in at
     the switch address, once, and the step says it is signing out. */
  {
    const g = await openPage(browser, true);
    const r = await g.q(async () => {
      window.__accounts = [{ provider: 'antigravity', providerName: 'Gemini', dir: null, authMode: 'antigravity', email: 'someone@example.com', connection: { state: 'connected', badge: 'signed_in_unverified' } }];
      window.__signin = [{ state: 'signing-out', switching: true }];
      frClose(); showTab('settings'); settingsOpen('accounts');
      await paintAccounts();
      await new Promise((ok) => setTimeout(ok, 300));
      const row = document.querySelector('[data-agy-row]');
      const btn = row && row.querySelector('[data-agy-switch]');
      const say = row && row.querySelector('[data-agy-switch-say]');
      if (!btn || !say) return { found: false };
      const shown = (el) => { const b = el.getBoundingClientRect(); return !el.hidden && b.width > 0 && b.height > 0; };
      const out = { found: true, name: row.querySelector('.acct-who b').textContent, rest: { text: btn.textContent, button: shown(btn), warning: shown(say) } };
      btn.focus(); btn.click();
      await new Promise((ok) => setTimeout(ok, 200));
      out.armed = { text: btn.textContent, label: btn.getAttribute('aria-label'), warning: shown(say), words: say.textContent, posts: window.__posts.slice(),
        modal: !document.getElementById('acct-add-modal').hidden, colour: getComputedStyle(btn).color };
      /* Review 1: a second press that follows the first at once (a double-click) is the same gesture and starts nothing. */
      btn.click();
      await new Promise((ok) => setTimeout(ok, 100));
      out.quick = { text: btn.textContent, warning: shown(say), posts: window.__posts.slice(), modal: !document.getElementById('acct-add-modal').hidden };
      await new Promise((ok) => setTimeout(ok, 800));   // past the page's AGY_SWITCH_ARM_MS
      btn.click();
      await new Promise((ok) => setTimeout(ok, 1800));   // the step waits for the availability read before it starts
      out.second = { posts: window.__posts.slice(), modal: !document.getElementById('acct-add-modal').hidden, step: !document.getElementById('acct-gemini-sub-step').hidden,
        text: document.getElementById('acct-gemini-sub-code').textContent, spin: !document.getElementById('acct-gemini-sub-spin').hidden,
        paste: !document.getElementById('acct-gemini-sub-paste-row').hidden, stop: !document.getElementById('acct-gemini-sub-cancel-row').hidden };
      return out;
    });
    chk(r.found && r.name === 'someone@example.com' && r.rest.text === 'Use a different account' && r.rest.button && !r.rest.warning,
      '#9809 the Gemini row names its Google account and offers Use a different account, its warning not yet shown', JSON.stringify(r.found ? { name: r.name, rest: r.rest } : r));
    chk(r.found && r.armed.text === 'Sign out and switch?' && /^Sign out and switch\? /.test(r.armed.label) && r.armed.warning
      && /^This signs Antigravity out of someone@example\.com on this computer straight away\./.test(r.armed.words) && r.armed.posts.length === 0 && !r.armed.modal,
      '#9809 the first press only arms: the button asks, the warning names the account, and nothing has started', JSON.stringify(r.armed));
    chk(r.found && r.quick.text === 'Sign out and switch?' && r.quick.warning && r.quick.posts.length === 0 && !r.quick.modal,
      '#9809 a second press straight after the first (a double-click) starts nothing: still asking, the warning still up', JSON.stringify(r.quick));
    chk(r.found && r.second.posts.join() === 'switch' && r.second.modal && r.second.step && /^Signing Antigravity out of its Google account/.test(r.second.text)
      && r.second.spin && !r.second.paste && r.second.stop,
      '#9809 the second press starts the sign-in at the switch address, once, and the step says it is signing out, with its progress mark and Stop', JSON.stringify(r.second));
    chk(g.errs.length === 0, 'no page errors (#9809 Use a different account)', g.errs.join(' | '));
    await g.page.close();
  }
  /* kosmos#9809 (found by the design shots, 12-03): on a computer where Antigravity is INSTALLED the availability read
     is already settled, so the second press starts the switch at once, and the dialog's own runner read answers
     after it. That late answer must not put the choice back over the step and stop the sign-in it just started.
     The arm above cannot see this: its availability read says not installed, so the two reads finish together. */
  {
    const g = await openPage(browser, true);
    const r = await g.q(async () => {
      window.__agyInstalled = true;
      window.__accounts = [{ provider: 'antigravity', providerName: 'Gemini', dir: null, authMode: 'antigravity', email: 'someone@example.com', connection: { state: 'connected', badge: 'signed_in_unverified' } }];
      window.__signin = [{ state: 'signing-out', switching: true }];
      frClose(); showTab('settings'); settingsOpen('accounts');
      await paintAccounts();
      await new Promise((ok) => setTimeout(ok, 300));
      const btn = document.querySelector('[data-agy-row] [data-agy-switch]');
      if (!btn) return { found: false };
      let release; window.__runnersHold = new Promise((ok) => { release = ok; });
      btn.focus(); btn.click();
      await new Promise((ok) => setTimeout(ok, 900));
      btn.click();
      await new Promise((ok) => setTimeout(ok, 600));
      const drawn = (id) => { const el = document.getElementById(id); const b = el.getBoundingClientRect(); return !el.hidden && b.width > 0 && b.height > 0; };
      // While the runner read is still out: the step must already be on screen (it was written into a box put away).
      const before = { posts: window.__posts.slice(), text: document.getElementById('acct-gemini-sub-code').textContent, words: drawn('acct-gemini-sub-code') };
      release();
      await new Promise((ok) => setTimeout(ok, 800));
      // Seen, not merely un-hidden: the step sits in Gemini's box, and a box still put away draws none of it.
      const seen = (id) => { const el = document.getElementById(id); const b = el.getBoundingClientRect(); return !el.hidden && b.width > 0 && b.height > 0; };
      return { found: true, before, posts: window.__posts.slice(), step: seen('acct-gemini-sub-step'), words: seen('acct-gemini-sub-code'),
        pick: seen('acct-gemini-pick'), text: document.getElementById('acct-gemini-sub-code').textContent };
    });
    chk(r.found && r.before.posts.join() === 'switch' && /^Signing Antigravity out/.test(r.before.text),
      'CONTROL: with Antigravity installed the second press starts the switch before the runner read answers', JSON.stringify(r.found ? r.before : r));
    chk(r.found && r.before.words,
      '#9809 with the runner read still out, the signing-out words are already on screen (Gemini\'s box is shown by the step, not only by that read)', JSON.stringify(r.found ? r.before : r));
    chk(r.found && r.posts.join() === 'switch' && r.step && r.words && !r.pick && /^Signing Antigravity out/.test(r.text),
      '#9809 a runner read that answers after the switch started leaves the step on screen, its words drawn, and stops nothing', JSON.stringify(r));
    chk(g.errs.length === 0, 'no page errors (#9809 installed, late runner read)', g.errs.join(' | '));
    await g.page.close();
  }
  /* CONTROL for the arm above: Sign in again on the same row never asks the switch address. */
  {
    const g = await openPage(browser, true);
    const r = await g.q(async () => {
      window.__accounts = [{ provider: 'antigravity', providerName: 'Gemini', dir: null, authMode: 'antigravity', email: 'someone@example.com', connection: { state: 'connected', badge: 'signed_in_unverified' } }];
      frClose(); showTab('settings'); settingsOpen('accounts');
      await paintAccounts();
      await new Promise((ok) => setTimeout(ok, 300));
      document.querySelector('[data-agy-row] [data-agy-reauth]').click();
      await new Promise((ok) => setTimeout(ok, 1800));
      return { posts: window.__posts.slice(), text: document.getElementById('acct-gemini-sub-code').textContent };
    });
    chk(r.posts.join() === 'signin' && !/Signing Antigravity out/.test(r.text), '#9809 control: Sign in again starts the plain sign-in and signs nothing out', JSON.stringify(r));
    chk(g.errs.length === 0, 'no page errors (#9809 control)', g.errs.join(' | '));
    await g.page.close();
  }

  // CONTROL: not offered (not a Mac, or switched off): no choice, today's path.
  const n = await openPage(browser, false);
  await n.q(() => { frClose(); openAcctAdd(); }); await n.q(settle);
  await n.q(() => acctPick('google')); await n.q(settle);
  const f = await n.q(V);
  chk(!f.flow && f.install, 'control: not offered, Gemini goes straight to its download, no choice', JSON.stringify(f));
  chk(n.errs.length === 0, 'no page errors (not offered)', n.errs.join(' | '));
  await browser.close();
  if (fail.length) { for (const x of fail) console.error('  FAIL  ' + x); process.exit(1); }
  console.log('render-settings-agy-3874: all passed');
})().catch((err) => { console.error('FAIL  render-settings-agy-3874: the check itself threw: ' + (err && err.stack || err)); process.exit(1); });
