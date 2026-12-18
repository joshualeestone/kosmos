/**
 * #5805 slice 2b: a person's own message to an agent out of usage is held (not typed into its limit screen).
 * kosmos#11466 (Josh 2026-12-18): the person never needs to know a message waits, so a held row shows nothing under it
 * (no words, no reason, no button), a send the board answers held reads as a sent one (the box empties, nothing is said
 * under it or to a screen reader), and a message that could not be sent still shows its failed line.
 *
 * Loads the page over file:// with fetch stubbed (the render-dm-send-shows-now pattern). Run:
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" HEADED=0 node docs/browser-checks/render-dm-held-5805.js
 */
const path = require('node:path');
const { chromium } = require('playwright');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');

const fail = [];
const chk = (ok, label, extra) => {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
};

const ago = (s) => new Date(Date.now() - s * 1000).toISOString();
const UNTIL = new Date(Date.now() + 3 * 3600e3).toISOString();
// One row for each thing a message can be held for, and one that could not be sent (the control).
const HOLDS = [
  ['out of usage', { state: 'held', held: true, heldBy: 'limit', heldUntil: UNTIL, because: 'held: it is out of usage until ' + UNTIL + '; Kosmos sends it after the reset' }],
  ['its message box', { state: 'held', held: true, heldBy: 'limit', heldFor: 'input', heldUntil: null, because: 'held: its input box holds text not yet sent; Kosmos sends it once the box is clear' }],
  ['queued behind', { state: 'held', held: true, behind: true, behindFor: 'input', because: 'held: it still has messages kept while its input box held text not yet sent; Kosmos sends this one after them' }],
  ['signed out', { state: 'held', held: true, heldFor: 'signin', because: 'held: it is signed out' }],
  ['tried and stuck', { state: 'held', held: true, stuck: { because: 'no window', at: ago(10) } }],
];
const FAILED = { state: 'could_not', because: 'Kosmos kept it for a day and could not type it' };
const BASE = {
  messages: [{ from: 'april', at: ago(300), text: 'ready when you are.' }, { at: ago(250), text: 'the sent row', delivery: { state: 'placed', paneState: 'idle' } }]
    .concat(HOLDS.map(([w, d], i) => ({ at: ago(200 - i), text: 'held row ' + w, delivery: d })))
    .concat([{ at: ago(100), text: 'the failed row', delivery: FAILED }]),
  olderCount: 0, historyBecause: null, historyUnfilable: false,
  presence: 'on', presenceBecause: null, asking: false, question: null, questionBecause: null, options: null,
};

function readRow(page, words) {
  return page.evaluate((w) => {
    const th = document.getElementById('d-dmthread');
    const r = [...th.querySelectorAll('.msg')].filter((x) => x.textContent.includes(w)).pop() || null;
    if (!r) return null;
    const pill = r.querySelector('.delivery');
    return {
      pill: pill ? pill.textContent : null,
      buttons: [...r.querySelectorAll('button')].map((b) => b.textContent.trim()),
      failed: r.querySelector('.dm-failed') ? r.querySelector('.dm-failed').textContent : null,
      text: r.textContent,
    };
  }, words);
}

(async () => {
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: 'light' });
    const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      if (/ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) return; // avatar fetch over file:// has no server
      errs.push('console ' + m.text());
    });
    await page.addInitScript(() => {
      window.__fx = null;
      window.__sendAnswer = null;
      const enc = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } });
      window.setInterval = () => 0;
      window.fetch = async (url, opts) => {
        const u = String(url);
        if (opts && opts.method === 'POST' && /\/thread$/.test(u)) return enc(window.__sendAnswer);
        if (u.includes('/thread')) return enc(window.__fx);
        if (u.includes('/api/status')) return enc({ agents: [], version: '0.0.0' });
        return enc({});
      };
    });
    await page.goto(PAGE);
    await page.evaluate((f) => {
      window.__fx = f;
      CURRENT = { sessionName: 'april', name: 'April' };
      document.getElementById('panel-detail').hidden = false;
      const fr = document.getElementById('firstrun'); if (fr) fr.hidden = true;
      document.querySelectorAll('body > *').forEach((el) => { el.inert = false; });
    }, BASE);
    await page.evaluate(() => paintTalk('april', 'April'));
    await page.waitForTimeout(300);

    /* 1. Every held row reads as a sent one: nothing under it, and no button a sent row does not have. */
    const sent = await readRow(page, 'the sent row');
    console.log('  sent: ' + JSON.stringify(sent));
    chk(!!sent && !sent.pill && !sent.failed, 'CONTROL: the sent row is drawn, with nothing under it', JSON.stringify(sent));
    for (const [w] of HOLDS) {
      const r = await readRow(page, 'held row ' + w);
      console.log('  ' + w + ': ' + JSON.stringify(r));
      chk(!!r, 'the row held for ' + w + ' is drawn');
      chk(r && sent && !r.pill && !r.failed && JSON.stringify(r.buttons) === JSON.stringify(sent.buttons), 'held for ' + w + ': nothing under it, and only the buttons a sent row has', JSON.stringify(r));
      chk(r && !/out of usage|signed out|Waiting|Queued|delivers|Send now|held|Kosmos tried/i.test(r.text.replace('held row ' + w, '')),
        'held for ' + w + ': none of the waiting words', r && r.text);
    }
    /* CONTROL: a message that could not be sent still says so, so the checks above can see a line when there is one. */
    const failed = await readRow(page, 'the failed row');
    console.log('  failed: ' + JSON.stringify(failed));
    chk(failed && /^Message failed to deliver/.test(failed.failed || ''), 'CONTROL: the failed row keeps its failed line', JSON.stringify(failed));

    /* 2. A new message the board answers held: said as a sent one. The box empties, nothing under it, nothing heard. */
    await page.evaluate(() => { const r = document.getElementById('d-reply-say'); if (r) r.textContent = ''; });
    await page.evaluate((u) => {
      window.__sendAnswer = { delivery: { state: 'held', heldUntil: u, because: 'held: it is out of usage', at: new Date().toISOString() }, recorded: true, recordedBecause: null };
      const s = document.getElementById('d-say'); s.value = 'and the notes'; sendTalk('and the notes');
    }, UNTIL);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
      line: document.getElementById('d-say-msg').textContent,
      box: document.getElementById('d-say').value,
      heard: (document.getElementById('d-reply-say') || {}).textContent || '',
    }));
    console.log('  after a held send: ' + JSON.stringify(after));
    chk(after.line.trim() === '', 'nothing under the box', JSON.stringify(after.line));
    chk(after.box === '', 'the words are not put back in the box (the message is kept; a second send would be a copy)', JSON.stringify(after.box));
    chk(!/usage|signed out|Waiting|Queued|delivers|held|later/i.test(after.heard), 'a screen reader hears nothing about a wait', JSON.stringify(after.heard));

    /* 2b. The same while a search hides the new row: still nothing under the box, as for a sent message. */
    await page.evaluate((u) => {
      TALK_QUERY = 'zzz-no-match';
      window.__sendAnswer = { delivery: { state: 'held', heldUntil: u, because: 'held: it is out of usage', at: new Date().toISOString() }, recorded: true, recordedBecause: null };
      const s = document.getElementById('d-say'); s.value = 'one more'; sendTalk('one more');
    }, UNTIL);
    await page.waitForTimeout(400);
    const searching = await page.evaluate(() => document.getElementById('d-say-msg').textContent);
    chk(searching.trim() === '', 'while searching, nothing under the box either', JSON.stringify(searching));
    await page.evaluate(() => { TALK_QUERY = ''; });

    chk(errs.length === 0, 'no page errors', errs.join(' | '));
    await page.close();
  } finally {
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' FAILED'); process.exit(1); }
  console.log('\nall passed');
})().catch((e) => { console.error(e); process.exit(2); });
