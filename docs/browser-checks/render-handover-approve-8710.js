'use strict';
// Browser-check-surface: plus-org-handovers

/**
 * kosmos#8710 slice 5b: hand-overs waiting for an admin, in Settings, Kosmos+ (#plus-org-handovers). The shipped page
 * loaded from disk, no board: fetch is a small stand-in answering as /api/org/handovers does, and every press is a real
 * click, at a computer's width and a phone's, in Chromium and WebKit:
 *  - a computer with no admin key for the company, and one with a key and nothing waiting, show nothing;
 *  - a waiting hand-over, in its own box, names both people, every agent in plain text, when it started, and one
 *    Approve hand-over;
 *  - Approve sends back exactly the entry shown, once: while it is out every Approve is off and says so;
 *  - an approval's answer names the hand-over, keeps the focus, and the list is read again (the approved one goes);
 *    with nothing left waiting the heading goes and the answer stands alone; the next minute's read clears it;
 *  - a refusal is said and the hand-over stays, Approve on again; a failed read is said, and the next good read clears it;
 *  - Kosmos+ saying an admin already approved one is said as its claim, and the hand-over stays listed;
 *  - kosmos#11793: an approval refused because this computer's admin key is another email's is said, though the read
 *    after it finds no key, and the next minute's read takes the block away;
 *  - a phone has no sideways scroll, and the page throws nothing.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-handover-approve-8710.js
 *   SHOTS=<folder> also saves a picture of each state; CONSOLE_SCHEME=dark draws them dark.
 */

const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-handover-approve-8710: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (!ok && extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

/* In the page: the board's route, from window.__b. A POST can be held until window.__b.release() is called. */
function standIn() {
  const b = window.__b = { key: true, list: [], error: null, posts: [], gets: 0, answer: { ok: true, because: 'The leaving person\'s computer packs those agents next.' }, hold: false, release: null };
  window.setInterval = () => 0;
  window.fetch = async (url, init) => {
    const answer = (j, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(j)) });
    if (url !== '/api/org/handovers') return { ok: false, status: 404, json: async () => ({}) };
    if (!init || init.method !== 'POST') { b.gets += 1; return answer({ key: b.key, list: b.key ? b.list : [], ...(b.error ? { error: b.error } : {}) }); }
    b.posts.push(JSON.parse(init.body));
    if (b.hold) await new Promise((r) => { b.release = r; });
    if (b.answer.ok) b.list = b.list.filter((e) => e.id !== b.posts[b.posts.length - 1].approve.id);
    return answer(b.answer, b.answer.ok ? 200 : 409);
  };
}

const ROW = { id: 'ho-1', from: 'acct-a', to: 'acct-b', fromEmail: 'a.rivera@meridian.example.gov', toEmail: 'r.ortiz@meridian.example.gov', agents: ['notes', 'helper', 'grants-clerk'], createdAt: 1797000000 };
const ROW2 = { id: 'ho-2', from: 'acct-c', to: 'acct-d', fromEmail: 'd.cho@meridian.example.gov', toEmail: 'new.hire@meridian.example.gov', agents: ['field-notes'], createdAt: 1797100000 };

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
    await page.waitForFunction(() => typeof plusHandoversMaybe === 'function');
    await page.evaluate(() => {
      for (let a = document.getElementById('plus-org-handovers'); a && a !== document.body; a = a.parentElement) { a.hidden = false; if (getComputedStyle(a).display === 'none') a.style.display = 'block'; }
      for (const d of document.querySelectorAll('[id^="s-sec-"]')) if (d.id !== 's-sec-plus') d.hidden = true;
    });
    const box = page.locator('#plus-org-handovers');
    /* What the board answers from now on, read by the page as it does at its next look. */
    const board = async (more) => {
      await page.evaluate((m) => { Object.assign(window.__b, m); PLUS_HO.at = 0; return plusHandoversMaybe(true); }, more);
    };
    const pic = async (name) => {
      if (process.env.SHOTS && await box.isVisible()) await box.screenshot({ path: nodePath.join(process.env.SHOTS, `handover-approve-${name}-${width}-${dark ? 'dark' : 'light'}-${engine}.png`) });
      const over = await page.evaluate(() => { const r = document.getElementById('plus-org-handovers').getBoundingClientRect(); return [...document.querySelectorAll('#plus-org-handovers *')].some((e) => e.getClientRects().length && e.getBoundingClientRect().right > r.right + 1); });
      if (width === 390) say(!over, `${tag} ${name}: nothing runs past the section's edge`);
    };

    await board({ key: false, list: [ROW] });
    say(!(await box.isVisible()), `${tag} a computer with no admin key for the company is shown nothing`);
    await board({ key: true, list: [] });
    say(!(await box.isVisible()), `${tag} a key and nothing waiting shows nothing`);

    await board({ key: true, list: [ROW] });
    say(await box.isVisible(), `${tag} a waiting hand-over is shown`);
    const text = await box.innerText();
    say(/a\.rivera@meridian\.example\.gov is leaving\. Their 3 agents move to r\.ortiz@meridian\.example\.gov:/.test(text), `${tag} it names both people and how many agents`, JSON.stringify(text.slice(0, 300)));
    say(text.includes('notes, helper, grants-clerk'), `${tag} every agent is named, in order`);
    say(await page.locator('#plus-org-handovers code').count() === 0, `${tag} agent names are plain text, not the code font`);
    say(await page.evaluate(() => getComputedStyle(document.getElementById('plus-org-handovers')).borderTopStyle === 'solid'), `${tag} the hand-overs sit in their own box`);
    say(/Started \S/.test(text), `${tag} it says when it started`);
    const labels = await page.locator('#plus-org-handovers-list button').allInnerTexts();
    say(labels.length === 1 && labels[0] === 'Approve hand-over', `${tag} one Approve hand-over`, JSON.stringify(labels));
    await pic('waiting');

    // Approve, held: every Approve is off while it is out.
    await board({ list: [ROW, ROW2] });
    await page.evaluate(() => { window.__b.hold = true; });
    await page.locator('#plus-org-handovers-list button').first().click();
    await page.waitForFunction(() => typeof window.__b.release === 'function');
    const offs = await page.locator('#plus-org-handovers-list button').evaluateAll((bs) => bs.map((b) => [b.disabled, b.textContent]));
    say(offs.length === 2 && offs.every(([d]) => d) && offs[0][1] === 'Approving...', `${tag} while an approval is out every Approve is off, and the pressed one says so`, JSON.stringify(offs));
    await pic('approving');
    await page.evaluate(() => { window.__b.hold = false; window.__b.release(); });
    await page.waitForFunction(() => !PLUS_HO.busy && document.getElementById('plus-org-handovers-msg').textContent !== '');
    const posts = await page.evaluate(() => window.__b.posts);
    say(posts.length === 1, `${tag} one approval was sent`, JSON.stringify(posts));
    say(JSON.stringify(posts[0]) === JSON.stringify({ approve: { id: 'ho-1', from: 'acct-a', to: 'acct-b', agents: ['notes', 'helper', 'grants-clerk'] } }), `${tag} it sends back exactly the entry shown`, JSON.stringify(posts[0]));
    const said = await page.locator('#plus-org-handovers-msg').innerText();
    say(said === 'Approved: a.rivera@meridian.example.gov\'s 3 agents to r.ortiz@meridian.example.gov. The leaving person\'s computer packs those agents next.', `${tag} the answer names the hand-over`, JSON.stringify(said));
    say(await page.evaluate(() => document.activeElement && document.activeElement.id === 'plus-org-handovers-msg'), `${tag} the answer keeps the focus`);
    const left = await page.locator('#plus-org-handovers-list li').allInnerTexts();
    say(left.length === 1 && left[0].includes('d.cho@'), `${tag} the list is read again and the approved one is gone`, JSON.stringify(left));
    await pic('approved');

    // A refusal: said, the hand-over stays, Approve on again.
    await page.evaluate(() => { window.__b.answer = { ok: false, because: 'That hand-over is not the one shown any more, so nothing was signed. Look at it again before approving.' }; });
    await page.locator('#plus-org-handovers-list button').first().click();
    await page.waitForFunction(() => !PLUS_HO.busy && /not the one shown/.test(document.getElementById('plus-org-handovers-msg').textContent));
    say(await page.locator('#plus-org-handovers-list li').count() === 1, `${tag} a refused hand-over stays`);
    say(!(await page.locator('#plus-org-handovers-list button').first().isDisabled()), `${tag} Approve is on again after a refusal`);
    await pic('refused');

    // Kosmos+ saying an admin already approved it is its claim: neither "Approved" nor "Not approved", and it stays listed.
    await page.evaluate(() => { window.__b.answer = { ok: false, kosmosSays: true, because: 'Kosmos+ says an admin already approved it. Nothing was signed here.' }; });
    await page.locator('#plus-org-handovers-list button').first().click();
    await page.waitForFunction(() => !PLUS_HO.busy && /Kosmos\+ says/.test(document.getElementById('plus-org-handovers-msg').textContent));
    const claim = await page.locator('#plus-org-handovers-msg').innerText();
    say(/^d\.cho@\S+'s one agent to new\.hire@\S+\. Kosmos\+ says an admin already approved it\./.test(claim), `${tag} Kosmos+'s claim is said as its own, not as approved here`, JSON.stringify(claim));
    say(await page.locator('#plus-org-handovers-list li').count() === 1, `${tag} a hand-over Kosmos+ calls approved stays listed`);

    // The next minute's read clears an approval's answer.
    await board({});
    say((await page.locator('#plus-org-handovers-msg').innerText()) === '', `${tag} the next minute's read clears the last answer`);

    // A failed read is said, and the next good read clears it.
    await board({ error: 'Kosmos+ could not be asked which hand-overs are waiting. Try again in a moment.' });
    say(/could not be asked/.test(await page.locator('#plus-org-handovers-msg').innerText()), `${tag} a failed read is said`);
    await board({ error: null });
    say((await page.locator('#plus-org-handovers-msg').innerText()) === '', `${tag} the next good read clears a failed read's line`);

    // The last one approved: nothing waits, so the heading and help go and the answer stands alone.
    await page.evaluate(() => { window.__b.answer = { ok: true, because: 'The leaving person\'s computer packs those agents next.' }; });
    await page.locator('#plus-org-handovers-list button').first().click();
    await page.waitForFunction(() => !PLUS_HO.busy && /^Approved: d\.cho@/.test(document.getElementById('plus-org-handovers-msg').textContent));
    say(await box.isVisible(), `${tag} the answer stays up after the last one goes`);
    say(!(await page.locator('#plus-org-handovers-head').isVisible()), `${tag} with nothing waiting the heading goes`);
    await pic('approved-last');

    // kosmos#11793: a key made for another email. The approval is refused, the read after it finds no key: the answer
    // still stands, and the next minute's read (no key, nothing listed) takes the block away.
    await board({ key: true, list: [ROW] });
    await page.evaluate(() => { window.__b.key = false; window.__b.answer = { ok: false, because: 'This computer\'s admin key was made for another Kosmos+ email, so it cannot approve a hand-over.' }; });
    await page.locator('#plus-org-handovers-list button').first().click();
    await page.waitForFunction(() => !PLUS_HO.busy && /another Kosmos\+ email/.test(document.getElementById('plus-org-handovers-msg').textContent));
    say(await box.isVisible(), `${tag} a refusal for a key of another email stays on screen, though the read after it finds no key`);
    say(/^Not approved: a\.rivera@\S+'s 3 agents to r\.ortiz@\S+\. This computer's admin key was made for another Kosmos\+ email/.test(await page.locator('#plus-org-handovers-msg').innerText()),
      `${tag} it says why`, JSON.stringify(await page.locator('#plus-org-handovers-msg').innerText()));
    say(await page.locator('#plus-org-handovers-list li').count() === 0, `${tag} with no key nothing is listed`);
    say(await page.evaluate(() => document.activeElement && document.activeElement.id === 'plus-org-handovers-msg'), `${tag} the answer keeps the focus`);
    await pic('refused-other-email');
    await board({});
    say(!(await box.isVisible()), `${tag} the next minute's read, with no key, takes the block away`);

    say(errs.length === 0, `${tag} the page threw nothing`, errs.join(' | '));
    await browser.close();
  }
  console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})();
