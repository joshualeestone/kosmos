'use strict';
// Browser-check-surface: plus-org-devkeys

/**
 * kosmos#7116 step 2, slice 1: computers waiting for an admin to add their key, in Settings, Kosmos+ (#plus-org-devkeys).
 * The shipped page loaded from disk, no board: fetch is a small stand-in answering as /api/org/devkeys does, and every
 * press is a real click, at a computer's width and a phone's, in Chromium and WebKit:
 *  - no admin key, and a key with nothing waiting, show nothing;
 *  - a waiting computer, in its own box, names whose it is (or "A member's computer" with no email), its key in the
 *    code font, how many admins approved, whether this computer sent the invite, and one Approve;
 *  - another admin's invite names who sent it ("Invited by"); this computer's own does not;
 *  - a refused entry says why in a sentence and offers no Approve;
 *  - Approve sends back only the id, the challenge (a hash of what is signed) and the invite flag shown, once; while it
 *    is out every Approve is off;
 *  - the answer names the computer, keeps the focus, and the list is read again; a refusal keeps it, Approve on again;
 *  - a minute's read keeps rows in the order first shown (a new one goes last), and a row whose request changed since it
 *    was first shown says so (so a different request cannot slip under the Approve button unnoticed);
 *  - a failed read is said; a phone has no sideways scroll; the page throws nothing.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-devkey-approve-7116.js
 *   SHOTS=<folder> also saves a picture of each state; CONSOLE_SCHEME=dark draws them dark.
 */

const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-devkey-approve-7116: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (!ok && extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

function standIn() {
  const b = window.__b = { key: true, list: [], error: null, posts: [], gets: 0, answer: { ok: true, because: 'Approved here. Kosmos+ adds it once the other approvals are in.' }, hold: false, release: null };
  window.setInterval = () => 0;
  window.fetch = async (url, init) => {
    const answer = (j, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(j)) });
    if (url !== '/api/org/devkeys') return { ok: false, status: 404, json: async () => ({}) };
    if (!init || init.method !== 'POST') { b.gets += 1; return answer(b.keyUnread ? { key: false, keyUnread: true, list: [] } : { key: b.key, list: b.key ? b.list : [], ...(b.error ? { error: b.error } : {}) }); }
    b.posts.push(JSON.parse(init.body));
    if (b.hold) await new Promise((r) => { b.release = r; });
    if (b.answer.ok) b.list = b.list.filter((e) => e.id !== b.posts[b.posts.length - 1].approve.id);
    return answer(b.answer, b.answer.ok ? 200 : 409);
  };
}

const FP = '3f9a2c71 0be4d855 91c07a3e 6d2f18b4';
const CH = 'a'.repeat(64);
const ROW = { id: 'dk-1', email: 'sam.lee@meridian.example.gov', fingerprint: FP, challenge: CH, inviterChecked: true, unusual: false, approvals: 1, refused: null };
const ROW2 = { id: 'dk-2', invitedBy: 'kim.park@meridian.example.gov', email: null, fingerprint: '00aa11bb 22cc33dd 44ee55ff 66007788', challenge: 'b'.repeat(64), inviterChecked: false, unusual: false, approvals: 0, refused: null };
// kosmos#7116 slice 2: a request its own computer has not signed yet: no Approve, and it says what it waits for.
const UNSIGNED = { id: 'dk-4', email: 'lee@meridian.example.gov', fingerprint: '12345678 12345678 12345678 12345678', challenge: 'd'.repeat(64), inviterChecked: false, unusual: false, approvals: 0, refused: null, waitingForComputer: true };
const BAD = { id: 'dk-3', email: null, fingerprint: null, challenge: null, inviterChecked: false, unusual: false, approvals: 0, refused: 'this request could not be read' };

(async () => {
  const dark = process.env.CONSOLE_SCHEME === 'dark';
  for (const engine of ['chromium', 'webkit']) for (const width of [1280, 390]) {
    const tag = `[${engine} ${width}]`;
    let browser;
    try { browser = await pw[engine].launch({ headless: process.env.HEADED === '0' }); }
    catch (err) { say(false, tag + ' could not start a browser', String(err && err.message).split('\n')[0]); continue; }
    const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: dark ? 'dark' : 'light' });
    const errs = [];
    page.on('pageerror', (e) => { if (!/due to access control checks/.test(e.message)) errs.push(e.message); });
    await page.addInitScript(standIn);
    await page.goto('file://' + PAGE);
    await page.waitForFunction(() => typeof plusDevkeysMaybe === 'function');
    await page.evaluate(() => {
      for (let a = document.getElementById('plus-org-devkeys'); a && a !== document.body; a = a.parentElement) { a.hidden = false; if (getComputedStyle(a).display === 'none') a.style.display = 'block'; }
      for (const d of document.querySelectorAll('[id^="s-sec-"]')) if (d.id !== 's-sec-plus') d.hidden = true;
    });
    const box = page.locator('#plus-org-devkeys');
    const msg = page.locator('#plus-org-devkeys-msg');
    const board = async (more) => {
      await page.evaluate((m) => { Object.assign(window.__b, m); PLUS_DK.at = 0; return plusDevkeysMaybe(true); }, more);
    };
    const pic = async (name) => {
      if (process.env.SHOTS && await box.isVisible()) await box.screenshot({ path: nodePath.join(process.env.SHOTS, `devkey-approve-${name}-${width}-${dark ? 'dark' : 'light'}-${engine}.png`) });
      const over = await page.evaluate(() => { const r = document.getElementById('plus-org-devkeys').getBoundingClientRect(); return [...document.querySelectorAll('#plus-org-devkeys *')].some((e) => e.getClientRects().length && e.getBoundingClientRect().right > r.right + 1); });
      if (width === 390) say(!over, `${tag} ${name}: nothing runs past the section's edge`);
    };

    await board({ key: false, list: [ROW] });
    say(!(await box.isVisible()), `${tag} no admin key for the company shows nothing`);
    await board({ key: true, list: [] });
    say(!(await box.isVisible()), `${tag} a key and nothing waiting shows nothing`);

    await board({ key: true, list: [UNSIGNED] });
    const un = await page.locator('#plus-org-devkeys-list li').allInnerTexts();
    say(un.length === 1 && un[0].includes('Waiting for that computer to send its key.') && !un[0].includes('12345678') && (await page.locator('#plus-org-devkeys-list button').count()) === 0,
      `${tag} a request its computer has not signed yet says so, shows no key yet (round 23) and offers no Approve`, JSON.stringify(un));
    await page.evaluate(() => { PLUS_DK.seen = new Map(); });
    await board({ key: true, list: [ROW, ROW2, BAD] });
    say(await box.isVisible(), `${tag} waiting computers are shown`);
    say(await page.evaluate(() => getComputedStyle(document.getElementById('plus-org-devkeys')).borderTopStyle === 'solid'), `${tag} they sit in their own box`);
    const items = await page.locator('#plus-org-devkeys-list li').allInnerTexts();
    say(items.length === 3, `${tag} one row each`, JSON.stringify(items));
    say(/^sam\.lee@meridian\.example\.gov's computer, as Kosmos\+ names it\n/.test(items[0]) && items[0].includes('Its key: ' + FP), `${tag} it names whose computer, as Kosmos+'s word, and shows its key`, JSON.stringify(items[0]));
    say(items[0].includes('You invited this computer, and its key matches your invite.'), `${tag} it says this computer sent the invite`);
    say(items[0].includes('Kosmos+ says one admin has approved it so far.'), `${tag} it says how many admins approved, as Kosmos+'s word`);
    say(/^A member's computer\n/.test(items[1]) && !items[1].includes('You invited') && !items[1].includes('approved it so far'), `${tag} with no email it says a member's computer, and claims nothing else`, JSON.stringify(items[1]));
    say(items[1].includes('Invited by kim.park@meridian.example.gov.') && !items[0].includes('Invited by'), `${tag} another admin's invite names who sent it; this computer's own does not`, JSON.stringify(items));
    say(await page.evaluate(() => getComputedStyle(document.querySelector('#plus-org-devkeys .plus-dk-code')).fontFamily !== getComputedStyle(document.querySelector('#plus-org-devkeys-list li p')).fontFamily), `${tag} the code is in the code font`);
    say(items[2].includes('This request could not be read.'), `${tag} a refused one says why in a sentence`, JSON.stringify(items[2]));
    const buttons = await page.locator('#plus-org-devkeys-list li').evaluateAll((ls) => ls.map((l) => l.querySelectorAll('button').length));
    say(JSON.stringify(buttons) === '[1,1,0]', `${tag} one Approve each, none on a refused one`, JSON.stringify(buttons));
    say((await page.locator('#plus-org-devkeys-list button').first().innerText()) === 'Approve', `${tag} the button says Approve`);
    await pic('waiting');

    await page.evaluate(() => { window.__b.hold = true; });
    await page.locator('#plus-org-devkeys-list button').first().click();
    await page.waitForFunction(() => typeof window.__b.release === 'function');
    const offs = await page.locator('#plus-org-devkeys-list button').evaluateAll((bs) => bs.map((b) => [b.disabled, b.textContent]));
    say(offs.length === 2 && offs.every(([d]) => d) && offs[0][1] === 'Approving...', `${tag} while an approval is out every Approve is off, and the pressed one says so`, JSON.stringify(offs));
    await pic('approving');
    await page.evaluate(() => { window.__b.hold = false; window.__b.release(); });
    await page.waitForFunction(() => !PLUS_DK.busy && document.getElementById('plus-org-devkeys-msg').textContent !== '');
    const posts = await page.evaluate(() => window.__b.posts);
    say(posts.length === 1 && JSON.stringify(posts[0]) === JSON.stringify({ approve: { id: 'dk-1', challenge: CH, inviterChecked: true } }), `${tag} it sends back only the id, the challenge and the invite flag shown, once`, JSON.stringify(posts));
    const said = await msg.innerText();
    say(said === 'sam.lee@meridian.example.gov\'s computer: Approved here. Kosmos+ adds it once the other approvals are in.', `${tag} the answer names the computer`, JSON.stringify(said));
    say(await page.evaluate(() => document.activeElement && document.activeElement.id === 'plus-org-devkeys-msg'), `${tag} the answer keeps the focus`);
    say((await page.locator('#plus-org-devkeys-list li').count()) === 2, `${tag} the list is read again and the approved one is gone`);
    await pic('approved');

    await page.evaluate(() => { window.__b.answer = { ok: false, because: 'That computer\'s key is not the one shown any more, so nothing was signed. Look at it again before approving.' }; });
    await page.locator('#plus-org-devkeys-list button').first().click();
    await page.waitForFunction(() => !PLUS_DK.busy && /not the one shown/.test(document.getElementById('plus-org-devkeys-msg').textContent));
    say(/^A member's computer: That computer's key is not the one shown/.test(await msg.innerText()), `${tag} a refusal is said, naming the computer`);
    say((await page.locator('#plus-org-devkeys-list li').count()) === 2, `${tag} a refused computer stays`);
    say(!(await page.locator('#plus-org-devkeys-list button').first().isDisabled()), `${tag} Approve is on again after a refusal`);
    await pic('refused');

    // A minute's read: a new request first, and one with the same id but other bytes. Order stays; the change is said.
    await board({ answer: { ok: true, because: 'x' }, list: [{ ...ROW, id: 'dk-9', email: 'new@meridian.example.gov' }, { ...ROW2, challenge: 'e'.repeat(64) }, BAD] });
    const after = await page.locator('#plus-org-devkeys-list li').allInnerTexts();
    say(/^A member's computer/.test(after[0]) && /^new@meridian/.test(after[2]), `${tag} rows keep the order first shown, a new one last`, JSON.stringify(after.map((t) => t.split('\n')[0])));
    say(after[0].includes('This request changed since it was first shown.') && !after[2].includes('changed since'), `${tag} a request that changed since it was first shown says so`, JSON.stringify(after[0]));
    await pic('changed');

    // kosmos#7116 slice 2 round 33: one failed read of this computer's admin key is not "nothing waiting": the list stays.
    await board({ key: true, list: [ROW], error: null });
    const listed = await page.locator('#plus-org-devkeys-list li').count();
    await board({ keyUnread: true });
    say(listed === 1 && await box.isVisible() && (await page.locator('#plus-org-devkeys-list li').count()) === 1,
      `${tag} one failed read of the admin key keeps the waiting list shown (round 33)`, String(listed));
    await board({ keyUnread: true });
    say(!(await box.isVisible()) && (await page.locator('#plus-org-devkeys-list li').count()) === 0,
      `${tag} a second failed read in a row is no admin key: the list goes (2a round 5)`);
    await board({ keyUnread: false });
    await board({ keyUnread: true });
    say(await box.isVisible() && (await page.locator('#plus-org-devkeys-list li').count()) === 1,
      `${tag} a good read in between starts the count again (2a round 5)`);
    await board({ keyUnread: false });
    await board({ error: 'Kosmos+ could not be asked which computers are waiting. Try again in a moment.', list: [] });
    say(await box.isVisible() && /could not be asked/.test(await msg.innerText()), `${tag} a failed read is said`);
    await board({ error: null });
    say(!(await box.isVisible()), `${tag} the next good read with nothing waiting takes the block away`);

    say(errs.length === 0, `${tag} the page threw nothing`, errs.join(' | '));
    await browser.close();
  }
  console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})();
