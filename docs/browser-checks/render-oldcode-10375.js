// Browser-check-surface: d-oldcode d-oldcode-text d-oldcode-restart d-oldcode-msg
'use strict';
/**
 * kosmos#10375: a Windows agent whose supervisor started on another Kosmos version (card.olderCode) gets one sentence
 * and the shared Restart on its page (#d-oldcode). Not beside the lost-link or new-conversation notice, which each
 * offer a restart of their own, and not on a stopped, signed-out or restarting agent.
 *
 * HERMETIC (file://), like render-muse-newconv-9817.js: it loads web/index.html directly, calls the real
 * paintDetailState() with fixture cards, measures the note laid out in the page, and presses the real button.
 *   HEADED=0 NODE_PATH=$HOME/work/pw-runtime/node_modules node docs/browser-checks/render-oldcode-10375.js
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
  window.setInterval = () => 0;   // the page's own polling must not repaint over the hand-driven steps
  window.fetch = async () => new Response(JSON.stringify({ agents: [] }), { headers: { 'content-type': 'application/json' } });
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
      const p = document.getElementById('d-oldcode');
      const t = document.getElementById('d-oldcode-text');
      const b = document.getElementById('d-oldcode-restart');
      if (!p || !t || !b) return { error: 'the #d-oldcode note markup is missing (re-anchor this check)' };
      const mk = (o) => ({ sessionName: 'raph', name: 'Raph', state: 'idle', stateEvidence: '', told: {}, instructions: {}, ...o });
      const snap = (o) => { paintDetailState(mk(o)); return { hidden: p.hidden, text: t.textContent.trim(), aim: b.dataset.restartAgent || '' }; };
      return {
        older: snap({ olderCode: true }),
        missing: snap({}),
        notTrue: snap({ olderCode: false }),
        stopped: snap({ olderCode: true, state: 'stopped' }),
        lost: snap({ olderCode: true, linkLost: true }),
        refused: snap({ olderCode: true, conversationRefused: true }),
        again: snap({ olderCode: true, state: 'working' }),
      };
    });
    if (painted.error) chk(false, painted.error);
    else {
      console.log('  measured: ' + JSON.stringify(painted));
      chk(painted.older.hidden === false, 'a card with olderCode SHOWS the note', JSON.stringify(painted.older));
      chk(/^Raph is still running the version of Kosmos it started with/.test(painted.older.text) && /Restart it to bring it in step\.$/.test(painted.older.text),
        'the note names the agent and the remedy', painted.older.text);
      chk(painted.older.aim === 'raph', 'the Restart is aimed at this agent', painted.older.aim);
      chk(painted.missing.hidden === true && painted.notTrue.hidden === true, 'CONTROL: no field, or false, hides it', JSON.stringify([painted.missing, painted.notTrue]));
      chk(painted.stopped.hidden === true, 'a stopped agent does not show it', JSON.stringify(painted.stopped));
      chk(painted.lost.hidden === true && painted.refused.hidden === true, 'not beside the lost-link or new-conversation notice', JSON.stringify([painted.lost, painted.refused]));
      chk(painted.again.hidden === false, 'it shows again, on a working agent', JSON.stringify(painted.again));
    }

    // Laid out in the page: its section shown, the note and its button have a real box, and the text is not clipped.
    const box = await page.evaluate(() => {
      const p = document.getElementById('d-oldcode');
      for (let n = p; n && n !== document.body; n = n.parentElement) { if (n.hidden) n.hidden = false; }
      const r = p.getBoundingClientRect();
      const b = document.getElementById('d-oldcode-restart').getBoundingClientRect();
      const t = document.getElementById('d-oldcode-text');
      return { w: r.width, h: r.height, bw: b.width, bh: b.height, buttonBelow: b.top >= t.getBoundingClientRect().bottom - 1,
        /* The note is a block <p>; its sentence a span inside it. Clipping is measured on the <p> (an inline span has no
           client box, so its own scroll sizes are 0 and could never differ), and the sentence must end inside it. */
        clipped: p.scrollWidth > p.clientWidth + 1 || t.getBoundingClientRect().right > r.right + 1,
        textW: t.getBoundingClientRect().width, color: getComputedStyle(p).color };
    });
    chk(box.w > 100 && box.h > 20 && box.bw > 20 && box.bh > 15 && box.textW > 100, 'the note and its Restart are laid out with a real size', JSON.stringify(box));
    chk(box.buttonBelow === true && box.clipped === false, 'the Restart sits under the sentence and the sentence is not clipped', JSON.stringify(box));

    // The real button opens the ordinary restart confirm for this agent.
    const dialog = await page.evaluate(() => {
      LAST = [{ sessionName: 'raph', name: 'Raph', displayName: 'Raph' }];
      CURRENT = { sessionName: 'raph', name: 'Raph' };
      document.querySelectorAll('body > [inert]').forEach((el) => el.removeAttribute('inert'));
      document.getElementById('d-oldcode-restart').click();
      return { open: !document.getElementById('rst-modal').hidden, title: document.getElementById('rst-title').textContent,
        go: document.getElementById('rst-go').textContent };
    });
    chk(dialog.open && dialog.title === 'Restart Raph?' && dialog.go === 'Restart Raph', 'the Restart opens the ordinary confirm for this agent', JSON.stringify(dialog));

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    await page.close();
  } finally {
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
