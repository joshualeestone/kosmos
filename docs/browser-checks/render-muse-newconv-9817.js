// Browser-check-surface: d-newconv d-newconv-text d-newconv-go d-newconv-msg acct-muse-warn
'use strict';
/**
 * kosmos#9817: a Meta Muse agent whose conversation Meta will not continue (card.conversationRefused) gets one
 * sentence and one remedy on its page, "Start a new conversation". The button opens the shared restart confirm in
 * its new-conversation form (its own title and words, no handoff offered), and the press sends
 * { newConversation: true } to the restart route.
 * And part 4: the Muse sign-in step says, before the press, that Meta may refuse to go on with the conversations of the
 * Meta Muse agents on this computer (#acct-muse-warn), for a sign-in here or the same account on another computer.
 *
 * HERMETIC (file://), like render-pluginreach-5309.js: it loads web/index.html directly, calls the real
 * paintDetailState() with fixture cards, presses the real buttons, and answers the routes from a window.fetch stub.
 *   HEADED=0 NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-muse-newconv-9817.js
 */
const nodePath = require('path');
const { pastFirstRun } = require('./lib-past-firstrun.js');
const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) { console.error('playwright not found; run with NODE_PATH=$HOME/work/pw-runtime/node_modules'); process.exit(2); }

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra !== undefined ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

function initStub() {
  window.__posted = [];
  window.setInterval = () => 0;   // the page's own polling must not repaint over the hand-driven steps
  const enc = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
  window.fetch = async (url, opts) => {
    const u = String(url);
    const method = (opts && opts.method ? String(opts.method) : 'GET').toUpperCase();
    if (/\/api\/agent\/[^/]+\/restart$/.test(u) && method === 'POST') {
      window.__posted.push({ url: u, body: opts && typeof opts.body === 'string' ? opts.body : null });
      return enc({ outcome: 'refused', steps: [], because: 'Mira is in quiet hours. Nothing was changed.' }, 400);
    }
    return enc({ agents: [] });
  };
}

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: 'light' });
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(initStub);
    await page.goto('file://' + PAGE);
    await pastFirstRun(page);

    const painted = await page.evaluate(() => {
      if (typeof paintDetailState !== 'function') return { error: 'paintDetailState is not a function (renamed? re-anchor this check)' };
      const p = document.getElementById('d-newconv');
      const t = document.getElementById('d-newconv-text');
      const b = document.getElementById('d-newconv-go');
      if (!p || !t || !b) return { error: 'the #d-newconv notice markup is missing (re-anchor this check)' };
      const mk = (o) => ({ sessionName: 'mira', name: 'Mira', state: 'blocked', stateEvidence: '', told: {}, instructions: {}, ...o });
      const snap = (o) => { paintDetailState(mk(o)); return { hidden: p.hidden, text: t.textContent.trim(), aim: b.dataset.restartAgent || '' }; };
      return {
        refused: snap({ conversationRefused: true }),
        failing: snap({ conversationRefused: false }),
        missing: snap({}),
        notBlocked: snap({ conversationRefused: true, state: 'idle' }),
        again: snap({ conversationRefused: true }),
      };
    });
    if (painted.error) chk(false, painted.error);
    else {
      console.log('  measured: ' + JSON.stringify(painted));
      chk(painted.refused.hidden === false, 'a refused conversation SHOWS the notice', JSON.stringify(painted.refused));
      chk(/^Mira cannot go on with its conversation/.test(painted.refused.text) && /Meta will not continue/.test(painted.refused.text)
        && /kept aside, not deleted/.test(painted.refused.text), 'the notice names the agent, the cause, and that the earlier conversation is kept', painted.refused.text);
      chk(painted.refused.aim === 'mira', 'the button is aimed at this agent', painted.refused.aim);
      chk(painted.failing.hidden === true, 'CONTROL: turns failing another way hide the notice', JSON.stringify(painted.failing));
      chk(painted.missing.hidden === true, 'CONTROL: a card without the field hides the notice', JSON.stringify(painted.missing));
      chk(painted.notBlocked.hidden === true, 'CONTROL: a card that is no longer blocked hides the notice', JSON.stringify(painted.notBlocked));
      chk(painted.again.hidden === false, 'it shows again when the card says so again', JSON.stringify(painted.again));
    }

    // The real button opens the shared confirm in its new-conversation form.
    await page.evaluate(() => {
      LAST = [{ sessionName: 'mira', name: 'Mira', displayName: 'Mira' }];
      CURRENT = { sessionName: 'mira', name: 'Mira' };
      document.querySelectorAll('body > [inert]').forEach((el) => el.removeAttribute('inert'));
      const b = document.getElementById('d-newconv-go');
      for (let n = b; n && n !== document.body; n = n.parentElement) { if (n.hidden) n.hidden = false; }   // its page section, for the click
      b.click();
    });
    const dialog = await page.evaluate(() => ({
      open: !document.getElementById('rst-modal').hidden,
      title: document.getElementById('rst-title').textContent,
      small: document.getElementById('rst-small').textContent,
      go: document.getElementById('rst-go').textContent,
      handoffHidden: document.getElementById('rst-handoff-go').hidden,
      focus: document.activeElement ? document.activeElement.id : '',
    }));
    chk(dialog.open && dialog.title === 'Start a new conversation with Mira?', 'the button opens the confirm with its own title', JSON.stringify(dialog));
    chk(/will not remember the earlier one/.test(dialog.small) && /kept aside, not deleted/.test(dialog.small), 'the confirm says what is lost and what is kept', dialog.small);
    chk(dialog.go === 'Start a new conversation', 'the confirm\'s button says what it does', dialog.go);
    chk(dialog.handoffHidden === true, 'no handoff is offered (the agent cannot run a turn to write one)', String(dialog.handoffHidden));
    chk(dialog.focus === 'rst-keep', 'focus lands on the harmless answer', dialog.focus);

    await page.evaluate(() => { window.__kosmosRestartHoldMs = 0; document.getElementById('rst-go').click(); });
    await page.waitForFunction(() => window.__posted.length > 0, null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => !document.getElementById('rst-go').hidden && !document.getElementById('rst-go').disabled, null, { timeout: 5000 }).catch(() => {});
    const sent = await page.evaluate(() => ({
      posted: window.__posted,
      go: document.getElementById('rst-go').textContent,
      handoffHidden: document.getElementById('rst-handoff-go').hidden,
      msg: document.getElementById('rst-msg').textContent,
    }));
    chk(sent.posted.length === 1 && /\/api\/agent\/mira\/restart$/.test(sent.posted[0].url) && sent.posted[0].body === JSON.stringify({ newConversation: true }),
      'the press sends newConversation to this agent\'s restart route, once', JSON.stringify(sent.posted));
    chk(/quiet hours/.test(sent.msg), 'a refusal is said in the confirm', sent.msg);
    chk(sent.go === 'Start a new conversation' && sent.handoffHidden === true, 'after a refusal the confirm is still the new-conversation form', JSON.stringify({ go: sent.go, handoffHidden: sent.handoffHidden }));

    // CONTROL: the ordinary Restart, opened after it, is the ordinary confirm and sends no newConversation.
    const plain = await page.evaluate(async () => {
      document.getElementById('rst-keep').click();
      window.__posted = [];
      const host = document.createElement('div');
      host.innerHTML = '<button type="button" data-restart-agent="mira">Restart</button><span class="instr-restart-note"></span>';
      document.body.appendChild(host);
      host.querySelector('button').click();
      const shape = { title: document.getElementById('rst-title').textContent, go: document.getElementById('rst-go').textContent, handoffHidden: document.getElementById('rst-handoff-go').hidden };
      document.getElementById('rst-go').click();
      await new Promise((r) => setTimeout(r, 300));
      return { ...shape, posted: window.__posted };
    });
    chk(plain.title === 'Restart Mira?' && plain.go === 'Restart Mira' && plain.handoffHidden === false, 'CONTROL: a plain Restart opens the ordinary confirm, handoff offered', JSON.stringify(plain));
    chk(plain.posted.length === 1 && !/newConversation/.test(plain.posted[0].body || ''), 'CONTROL: a plain Restart sends no newConversation', JSON.stringify(plain.posted));

    // Review 2: once a new conversation was started for this agent, the offer stays away while its card still says
    // refused (a second press would set the NEW conversation aside), and comes back only after the card has moved on.
    const again = await page.evaluate(() => {
      if (typeof NEWCONV_STARTED !== 'string') return { error: 'NEWCONV_STARTED is missing (re-anchor this check)' };
      const p = document.getElementById('d-newconv');
      const mk = (o) => ({ sessionName: 'mira', name: 'Mira', state: 'blocked', stateEvidence: '', told: {}, instructions: {}, ...o });
      const paint = (o) => { paintDetailState(mk(o)); return p.hidden; };
      const out = { before: paint({ conversationRefused: true }) };
      NEWCONV_STARTED = 'mira';                                   // what a restart that took sets
      out.justStarted = paint({ conversationRefused: true });     // the old report still stands
      out.other = (() => { paintDetailState({ ...mk({ conversationRefused: true }), sessionName: 'noor', name: 'Noor' }); return p.hidden; })();   // CONTROL: another agent
      out.movedOn = paint({ state: 'idle' });                     // the new conversation's first report
      out.cleared = NEWCONV_STARTED;
      out.refusedAgain = paint({ conversationRefused: true });    // Meta refuses the new one too: offered again
      return out;
    });
    if (again.error) chk(false, again.error);
    else {
      chk(again.before === false, 'CONTROL: the offer is shown for a refused conversation', JSON.stringify(again));
      chk(again.justStarted === true, 'after a new conversation was started, the offer is away while the old report stands', JSON.stringify(again));
      chk(again.other === false, 'CONTROL: another agent\'s refused conversation is still offered', JSON.stringify(again));
      chk(again.movedOn === true && again.cleared === '', 'the card moving on ends that hold', JSON.stringify(again));
      chk(again.refusedAgain === false, 'a refusal of the new conversation is offered again', JSON.stringify(again));
    }

    // Part 4: the warning before a Muse sign-in, written from the cards the page holds when the step is shown.
    const warn = await page.evaluate(() => {
      if (typeof acctMuseShow !== 'function' || typeof museSigninWarning !== 'function') return { error: 'acctMuseShow or museSigninWarning is missing (re-anchor this check)' };
      const w = document.getElementById('acct-muse-warn');
      if (!w) return { error: 'the #acct-muse-warn line is missing (re-anchor this check)' };
      const muse = (n) => ({ sessionName: n.toLowerCase(), name: n, runner: 'muse' });
      const show = (cards) => { LAST = cards; acctMuseShow(true); return { hidden: w.hidden, text: w.textContent }; };
      const out = {
        one: show([muse('Mira'), { sessionName: 'april', name: 'April', runner: 'claude' }]),
        two: show([muse('Mira'), muse('Noor')]),
        four: show([muse('Mira'), muse('Noor'), muse('Odo'), muse('Pax')]),
        none: show([{ sessionName: 'april', name: 'April', runner: 'claude' }, { sessionName: 'gem', name: 'Gem', runner: 'antigravity' }]),
      };
      LAST = [muse('Mira')]; acctMuseShow(true); acctMuseShow(false);
      out.putAway = { hidden: w.hidden, text: w.textContent };
      return out;
    });
    if (warn.error) chk(false, warn.error);
    else {
      chk(warn.one.hidden === false && /^Mira has a Meta Muse conversation on this computer\./.test(warn.one.text), 'one Muse agent: the sign-in step names it before the press', warn.one.text);
      chk(/a new sign-in here, or the same Meta account signing in on another computer/.test(warn.one.text) && /may refuse to go on with it\./.test(warn.one.text),
        'the warning covers both a sign-in here and the same account on another computer, and says may', warn.one.text);
      chk(/offers \u201cStart a new conversation\u201d; the earlier one is kept aside\.$/.test(warn.one.text), 'it says what the person can do if it happens', warn.one.text);
      chk(/^Mira and Noor have /.test(warn.two.text) && /go on with them\./.test(warn.two.text), 'two Muse agents are both named', warn.two.text);
      chk(/^Mira, Noor and 2 more have /.test(warn.four.text), 'more than two are counted, not listed', warn.four.text);
      chk(warn.none.hidden === true && warn.none.text === '', 'CONTROL: with no Muse agent there is no warning', JSON.stringify(warn.none));
      chk(warn.putAway.hidden === true && warn.putAway.text === '', 'the warning goes when the step is put away', JSON.stringify(warn.putAway));
    }

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    await page.close();
  } finally {
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
