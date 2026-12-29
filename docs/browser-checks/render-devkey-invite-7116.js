'use strict';
// Browser-check-surface: plus-org-dkinvite
// Browser-check-surface: plus-org-dkjoin

/**
 * kosmos#7116 step 2, slice 2: a computer's invite, in Settings, Kosmos+. An admin's computer makes one for a member
 * (#plus-org-dkinvite); a member's computer pastes it in (#plus-org-dkjoin) and shows its key. The shipped page loaded
 * from disk, no board: fetch is a small stand-in answering as /api/org/devkeys, /members, /invite and /join do, and
 * every press is a real click, at a computer's width and a phone's, in Chromium and WebKit:
 *  - the switch off (no `join`, no `key`) shows neither box; in a company without an admin key only the paste box shows;
 *    with the company's admin key both show;
 *  - Choose a member reads the members once, and offers them by email; Make invite sends only the member's account id,
 *    shows the invite for that email in the code font with a Copy button, and says what to do with it;
 *  - a refusal is said and no invite is shown;
 *  - Add this computer sends the pasted text once (the button is off and says so while it is out), then shows this
 *    computer's key and what happens next, and clears the field; a refusal is said and shows no key;
 *  - leaving the company, or moving to another, takes everything in both boxes away, a pasted invite too;
 *  - a phone has no sideways scroll; the page throws nothing.
 *
 *   NODE_PATH="$HOME/work/pw-runtime/node_modules" node docs/browser-checks/render-devkey-invite-7116.js
 *   SHOTS=<folder> also saves a picture of each state; CONSOLE_SCHEME=dark draws them dark.
 */

const nodePath = require('node:path');
let pw;
try { pw = require('playwright'); }
catch { console.log('render-devkey-invite-7116: playwright is not on NODE_PATH - SKIPPED, not passed.'); process.exit(0); }

const PAGE = nodePath.join(__dirname, '..', '..', 'web', 'index.html');
const fails = [];
const say = (ok, label, extra) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (!ok && extra ? '  ' + extra : '')); if (!ok) fails.push(label); };

function standIn() {
  const b = window.__b = { key: true, join: true, members: { ok: true, list: [{ member: 'acct_1', email: 'sam.lee@meridian.example.gov' }, { member: 'acct_2', email: 'kim.park@meridian.example.gov' }] },
    invite: { ok: true, because: 'Send this invite to them. They paste it in Kosmos on their own computer, in Settings, Kosmos+. It works for one computer for 30 days, and replaces any invite you made for them before.', invite: 'kosmos-computer-invite-1.' + 'eyJvIjoib3JnXzEiLCJtIjoiYWNjdF8yIn0'.repeat(4), email: 'kim.park@meridian.example.gov' },
    joinAnswer: { ok: true, because: 'Sent. Your admins check this key against the one shown here, then approve it. It waits up to 30 minutes; if it is not approved by then, paste the invite again.', fingerprint: '3f9a2c71 0be4d855 91c07a3e 6d2f18b4' },
    posts: [], memberReads: 0, hold: false, release: null };
  window.setInterval = () => 0;
  window.fetch = async (url, init) => {
    const answer = (j, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(j)) });
    if (url === '/api/org/devkeys' && (!init || init.method !== 'POST')) {
      if (b.holdRead) await new Promise((r) => { b.releaseRead = r; });
      return answer({ key: b.key, list: [], ...(b.keyUnread ? { keyUnread: true } : {}), ...(b.join ? { join: true } : {}), ...(b.org ? { org: b.org } : {}) });
    }
    if (url === '/api/org/devkeys/members') {
      b.memberReads += 1;
      if (b.holdMembers) await new Promise((r) => { b.releaseMembers = r; });
      return answer(b.members, b.members.ok ? 200 : 409);
    }
    if (url === '/api/org/devkeys/invite' || url === '/api/org/devkeys/join') {
      b.posts.push([url, JSON.parse(init.body)]);
      if (b.hold) await new Promise((r) => { b.release = r; });
      const a = url.endsWith('invite') ? b.invite : b.joinAnswer;
      if (a === 'no-json') return { ok: false, status: 500, json: async () => { throw new Error('not json'); } };
      return answer(a, a.ok ? 200 : 409);
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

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
    await page.waitForFunction(() => typeof plusDkBoxes === 'function');
    await page.evaluate(() => {
      for (let a = document.getElementById('plus-org-dkinvite'); a && a !== document.body; a = a.parentElement) { a.hidden = false; if (getComputedStyle(a).display === 'none') a.style.display = 'block'; }
      for (const d of document.querySelectorAll('[id^="s-sec-"]')) if (d.id !== 's-sec-plus') d.hidden = true;
    });
    const inv = page.locator('#plus-org-dkinvite');
    const join = page.locator('#plus-org-dkjoin');
    const board = async (more, company = true) => {
      await page.evaluate(([m, c]) => { Object.assign(window.__b, m); PLUS_DK.at = 0; return plusDevkeysMaybe(c); }, [more, company]);
    };
    const pic = async (name, loc) => {
      if (process.env.SHOTS && await loc.isVisible()) await loc.screenshot({ path: nodePath.join(process.env.SHOTS, `devkey-invite-${name}-${width}-${dark ? 'dark' : 'light'}-${engine}.png`) });
      const over = await page.evaluate(() => [document.getElementById('plus-org-dkinvite'), document.getElementById('plus-org-dkjoin')].some((box) => {
        const r = box.getBoundingClientRect(); return [...box.querySelectorAll('*')].some((e) => e.getClientRects().length && e.getBoundingClientRect().right > r.right + 1); }));
      if (width === 390) say(!over, `${tag} ${name}: nothing runs past the section's edge`);
    };

    await board({ key: false, join: false });
    say(!(await inv.isVisible()) && !(await join.isVisible()), `${tag} the switch off shows neither box`);
    await board({ key: false, join: true });
    say(!(await inv.isVisible()) && await join.isVisible(), `${tag} in a company with no admin key here, only the paste box shows`);
    await board({ key: true, join: true });
    say(await inv.isVisible() && await join.isVisible(), `${tag} with the company's admin key here, both show`);
    say((await page.locator('#plus-org-dkinvite-head').innerText()) === 'Invite a member\'s computer', `${tag} the invite box says what it is`);
    say(!(await page.locator('#plus-org-dkinvite-pick').isVisible()) && !(await page.locator('#plus-org-dkinvite-out').isVisible()), `${tag} nothing is asked of Kosmos+ or shown before Choose a member`);
    say((await page.evaluate(() => window.__b.memberReads)) === 0, `${tag} the members are not read until asked`);
    await pic('start', inv);

    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => !document.getElementById('plus-org-dkinvite-pick').hidden);
    const opts = await page.locator('#plus-org-dkinvite-who option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
    say(JSON.stringify(opts) === JSON.stringify([['acct_1', 'sam.lee@meridian.example.gov'], ['acct_2', 'kim.park@meridian.example.gov']]), `${tag} members are offered by email`, JSON.stringify(opts));
    say((await page.evaluate(() => window.__b.memberReads)) === 1, `${tag} the members were read once`);
    say((await page.locator('#plus-org-dkinvite-start').innerText()) === 'Read the list again', `${tag} once the list is open the button reads it again`);
    say(await page.evaluate(() => { document.body.classList.add('plus-active'); const c = getComputedStyle(document.getElementById('plus-org-dkinvite-who')); const out = c.color !== c.backgroundColor && c.color === 'rgb(20, 22, 26)'; document.body.classList.remove('plus-active'); return out; }), `${tag} the member choice is dark text on white on the Kosmos+ skin (round 32)`);
    say(await page.evaluate(() => document.activeElement && document.activeElement.id === 'plus-org-dkinvite-who'), `${tag} focus goes to the member choice (round 18)`);
    // Round 23: nobody is chosen until the admin chooses, and Make invite then asks for a choice and sends nothing.
    await page.evaluate(() => { window.__b.posts = []; });
    say((await page.locator('#plus-org-dkinvite-who').inputValue()) === '', `${tag} the first read chooses nobody`);
    await page.locator('#plus-org-dkinvite-make').click();
    say((await page.locator('#plus-org-dkinvite-msg').innerText()) === 'Choose a member first.' && (await page.evaluate(() => window.__b.posts.length)) === 0, `${tag} Make invite with nobody chosen asks for a choice`);
    await page.locator('#plus-org-dkinvite-who').selectOption('acct_2');
    await pic('pick', inv);
    await page.locator('#plus-org-dkinvite-make').click();
    await page.waitForFunction(() => !document.getElementById('plus-org-dkinvite-out').hidden);
    const posts = await page.evaluate(() => window.__b.posts);
    say(posts.length === 1 && JSON.stringify(posts[0]) === JSON.stringify(['/api/org/devkeys/invite', { member: 'acct_2' }]), `${tag} Make invite sends only the member's account id, once`, JSON.stringify(posts));
    say((await page.locator('#plus-org-dkinvite-for').innerText()) === 'Invite for kim.park@meridian.example.gov', `${tag} it says whom the invite is for`);
    say((await page.locator('#plus-org-dkinvite-text').inputValue()).startsWith('kosmos-computer-invite-1.'), `${tag} the invite is shown`);
    say(await page.evaluate(() => getComputedStyle(document.getElementById('plus-org-dkinvite-text')).fontFamily !== getComputedStyle(document.getElementById('plus-org-dkinvite-head')).fontFamily), `${tag} the invite is in the code font`);
    say((await page.locator('#plus-org-dkinvite-copy').innerText()) === 'Copy invite', `${tag} there is a Copy button`);
    say(/^Send this invite to them\./.test(await page.locator('#plus-org-dkinvite-msg').innerText()), `${tag} it says what to do with it`);
    say(await page.evaluate(() => document.activeElement && document.activeElement.id === 'plus-org-dkinvite-msg'), `${tag} the answer takes the focus`);
    await pic('made', inv);
    await page.locator('#plus-org-dkinvite-copy').click();
    await page.waitForFunction(() => /^(Copied|Select the invite)/.test(document.getElementById('plus-org-dkinvite-msg').textContent), null, { timeout: 5000 }).catch(() => {});
    const copied = await page.evaluate(() => { const t = document.getElementById('plus-org-dkinvite-text');
      return { msg: document.getElementById('plus-org-dkinvite-msg').textContent, all: t.selectionStart === 0 && t.selectionEnd === t.value.length && t.value.length > 0 }; });
    // Either the clipboard took it, or (no clipboard permission here) the whole invite is selected for the person to copy.
    say(copied.msg === 'Copied. Send it to them.' || (copied.msg === 'Select the invite and copy it.' && copied.all), `${tag} Copy invite copies it, or selects all of it`, JSON.stringify(copied));

    await page.evaluate(() => { window.__b.invite = { ok: false, because: 'That person is no longer a member of your company, so no invite was made.' }; });
    await page.locator('#plus-org-dkinvite-make').click();
    await page.waitForFunction(() => /no longer a member/.test(document.getElementById('plus-org-dkinvite-msg').textContent));
    say(!(await page.locator('#plus-org-dkinvite-out').isVisible()), `${tag} a refused invite is said and no invite is shown`);
    await pic('refused', inv);
    // Round 8: Presenting blurs both fields (an invite holds a join code).
    const blurred = await page.evaluate(() => { document.body.classList.add('presenting');
      const f = (id) => getComputedStyle(document.getElementById(id)).filter; const out = [f('plus-org-dkinvite-text'), f('plus-org-dkjoin-text'), f('plus-org-dkinvite-who'), f('plus-org-dkinvite-for')];
      document.body.classList.remove('presenting'); return out; });
    say(blurred.every((x) => /blur/.test(x)), `${tag} Presenting blurs the invite, the pasted invite and the members' emails`, JSON.stringify(blurred));
    // Round 24: one failed read of the admin key on the poll keeps the invite shown.
    await page.evaluate(() => { window.__b.invite = { ok: true, because: 'Send this invite to them.', invite: 'kosmos-computer-invite-1.kept', email: 'kim.park@meridian.example.gov' }; });
    await page.locator('#plus-org-dkinvite-who').selectOption('acct_2');
    await page.locator('#plus-org-dkinvite-make').click();
    await page.waitForFunction(() => !document.getElementById('plus-org-dkinvite-out').hidden);
    await board({ key: false, keyUnread: true, join: true });
    say((await page.locator('#plus-org-dkinvite-text').inputValue()) === 'kosmos-computer-invite-1.kept' && (await page.locator('#plus-org-dkinvite-out').isVisible()), `${tag} one failed read of the admin key keeps the invite shown`);
    await board({ key: false, keyUnread: true, join: false });
    say(await page.locator('#plus-org-dkjoin').isVisible(), `${tag} a read that failed for the company too keeps the paste box (round 28)`);
    await board({ key: true, keyUnread: false, join: true });
    // Round 24: a list read again that comes back empty takes the shown invite with it too.
    const listWas = await page.evaluate(() => window.__b.members);
    await page.evaluate(() => { window.__b.members = { ok: true, list: [] }; });
    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => /no members/.test(document.getElementById('plus-org-dkinvite-msg').textContent));
    say((await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && !(await page.locator('#plus-org-dkinvite-out').isVisible()), `${tag} an empty list read again takes the shown invite with it`);
    await page.evaluate((l) => { window.__b.members = l; }, listWas);
    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => document.getElementById('plus-org-dkinvite-who').options.length === 2);
    // Round 28: the shown invite's own member, not the dropdown's, decides: Kim's invite goes when Kim leaves.
    await page.evaluate(() => { window.__b.invite = { ok: true, because: 'Send this invite to them.', invite: 'kosmos-computer-invite-1.kim2', email: 'kim.park@meridian.example.gov' }; });
    await page.locator('#plus-org-dkinvite-who').selectOption('acct_2');
    await page.locator('#plus-org-dkinvite-make').click();
    await page.waitForFunction(() => !document.getElementById('plus-org-dkinvite-out').hidden);
    await page.locator('#plus-org-dkinvite-who').selectOption('acct_1');
    const fullList = await page.evaluate(() => window.__b.members);
    await page.evaluate(() => { window.__b.members = { ok: true, list: [{ member: 'acct_1', email: 'sam.lee@meridian.example.gov' }] }; });
    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => document.getElementById('plus-org-dkinvite-who').options.length === 1);
    say(!(await page.locator('#plus-org-dkinvite-out').isVisible()) && (await page.locator('#plus-org-dkinvite-text').inputValue()) === '', `${tag} the shown invite goes when its member leaves, whoever the dropdown shows`);
    await page.evaluate((l) => { window.__b.members = l; }, fullList);
    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => document.getElementById('plus-org-dkinvite-who').options.length === 2);
    // Round 22: an invite shown for a member who then drops off the list goes with them.
    await page.evaluate(() => { window.__b.invite = { ok: true, because: 'Send this invite to them.', invite: 'kosmos-computer-invite-1.kim', email: 'kim.park@meridian.example.gov' }; });
    await page.locator('#plus-org-dkinvite-who').selectOption('acct_2');
    await page.locator('#plus-org-dkinvite-make').click();
    await page.waitForFunction(() => !document.getElementById('plus-org-dkinvite-out').hidden);
    // Round 8: the chosen member gone from a list read again leaves nothing chosen, so Make invite makes nothing.
    await page.evaluate(() => { window.__b.members = { ok: true, list: [{ member: 'acct_1', email: 'sam.lee@meridian.example.gov' }] }; window.__b.posts = []; });
    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => /no longer listed/.test(document.getElementById('plus-org-dkinvite-msg').textContent));
    say((await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && !(await page.locator('#plus-org-dkinvite-out').isVisible()), `${tag} the gone member's invite is no longer shown`);
    await page.locator('#plus-org-dkinvite-make').click();
    say((await page.locator('#plus-org-dkinvite-who').inputValue()) === '' && (await page.evaluate(() => window.__b.posts.length)) === 0, `${tag} a chosen member gone leaves nothing chosen and makes no invite`);
    await page.evaluate(() => { window.__b.members = { ok: true, list: [{ member: 'acct_1', email: 'sam.lee@meridian.example.gov' }, { member: 'acct_2', email: 'kim.park@meridian.example.gov' }] }; });
    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => document.getElementById('plus-org-dkinvite-who').options.length === 2);
    await page.locator('#plus-org-dkinvite-who').selectOption('acct_2');
    // Round 6: a remote session asked to sign in again is shown that sentence, not "try again in a moment".
    await page.evaluate((a) => { window.__b.invite = a; }, { code: 'remote_step_up', error: 'Sign in again on this device to make this change.' });
    await page.locator('#plus-org-dkinvite-make').click();
    await page.waitForFunction(() => document.getElementById('plus-org-dkinvite-msg').textContent !== '');
    say((await page.locator('#plus-org-dkinvite-msg').innerText()) === 'Sign in again on this device to make this change.', `${tag} Make invite shows a sign-in-again refusal as given`);
    say(!(await page.locator('#plus-org-dkinvite-make').isDisabled()) && !(await page.locator('#plus-org-dkinvite-start').isDisabled()), `${tag} both invite buttons work again afterwards`);
    // Round 17: the admin key goes away while Make invite is out: the answer's invite is not written behind the hidden box.
    await page.evaluate(() => { Object.assign(window.__b, { hold: true, release: null, invite: { ok: true, because: 'Send this invite to them.', invite: 'kosmos-computer-invite-1.late', email: 'kim.park@meridian.example.gov' } }); });
    await page.locator('#plus-org-dkinvite-make').click();
    await page.waitForFunction(() => typeof window.__b.release === 'function');
    await board({ key: false, join: true });
    await page.evaluate(async () => { window.__b.hold = false; window.__b.release(); await new Promise((r) => setTimeout(r, 50)); });
    say((await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && (await page.locator('#plus-org-dkinvite-out').evaluate((e) => e.hidden)),
      `${tag} an invite answered after the admin key went away is not kept`);
    await board({ key: true, join: true });
    // Round 18: the same for the member list: an answer after the key went away fills nothing behind the hidden box.
    await page.evaluate(() => { Object.assign(window.__b, { holdMembers: true, releaseMembers: null }); });
    await page.locator('#plus-org-dkinvite-start').click();
    await page.waitForFunction(() => typeof window.__b.releaseMembers === 'function');
    await board({ key: false, join: true });
    await page.evaluate(async () => { window.__b.holdMembers = false; window.__b.releaseMembers(); await new Promise((r) => setTimeout(r, 50)); });
    say((await page.locator('#plus-org-dkinvite-who option').count()) === 0 && (await page.locator('#plus-org-dkinvite-msg').textContent()) === '',
      `${tag} a member list answered after the admin key went away is not kept`);
    await board({ key: true, join: true });

    // The member's computer.
    // Round 19: an empty press says what to do, and sends nothing.
    await page.evaluate(() => { window.__b.posts = []; });
    await page.locator('#plus-org-dkjoin-text').fill('  ');
    await page.locator('#plus-org-dkjoin-go').click();
    say((await page.locator('#plus-org-dkjoin-msg').innerText()) === 'Paste the invite first.' && (await page.evaluate(() => window.__b.posts.length)) === 0, `${tag} an empty paste says so and sends nothing`);
    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.\n  ab c\n');   // a mail program's line breaks
    await page.evaluate(() => { window.__b.hold = true; window.__b.posts = []; });
    await page.locator('#plus-org-dkjoin-go').click();
    await page.waitForFunction(() => typeof window.__b.release === 'function');
    const go = page.locator('#plus-org-dkjoin-go');
    say(await go.isDisabled() && (await go.innerText()) === 'Adding...', `${tag} while it is out the button is off and says so`);
    await go.click({ force: true }).catch(() => {});
    await page.evaluate(() => { window.__b.hold = false; window.__b.release(); });
    await page.waitForFunction(() => !document.getElementById('plus-org-dkjoin-key').hidden);
    const jp = await page.evaluate(() => window.__b.posts);
    say(jp.length === 1 && JSON.stringify(jp[0]) === JSON.stringify(['/api/org/devkeys/join', { invite: 'kosmos-computer-invite-1.abc' }]), `${tag} it sends the pasted invite once, without its spaces and line breaks`, JSON.stringify(jp));
    say((await page.locator('#plus-org-dkjoin-key').innerText()) === 'This computer\'s key: 3f9a2c71 0be4d855 91c07a3e 6d2f18b4', `${tag} it shows this computer's key`);
    say(/^Sent\. Your admins check this key/.test(await page.locator('#plus-org-dkjoin-msg').innerText()), `${tag} it says what happens next`);
    say((await page.locator('#plus-org-dkjoin-text').inputValue()) === '', `${tag} the field is cleared`);
    say((await go.innerText()) === 'Add this computer' && !(await go.isDisabled()), `${tag} the button is back`);
    await pic('joined', join);
    // Round 10: an oversized paste after a joined one does not leave the earlier key showing.
    await page.locator('#plus-org-dkjoin-text').fill('x'.repeat(5000));
    await page.locator('#plus-org-dkjoin-go').click();
    say(/longer than an invite/.test(await page.locator('#plus-org-dkjoin-msg').innerText()) && !(await page.locator('#plus-org-dkjoin-key').isVisible()), `${tag} an oversized paste after a joined one shows no key`);

    await page.evaluate(() => { window.__b.joinAnswer = { ok: false, because: 'That invite is for another company, not the one this computer is in.' }; });
    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.zzz');
    await page.locator('#plus-org-dkjoin-go').click();
    await page.waitForFunction(() => /another company/.test(document.getElementById('plus-org-dkjoin-msg').textContent));
    say(!(await page.locator('#plus-org-dkjoin-key').isVisible()), `${tag} a refused invite is said and shows no key`);
    await pic('joinrefused', join);
    // Round 28: a refusal with only the board's own error says that error.
    await page.evaluate(() => { window.__b.joinAnswer = { ok: false, error: 'only you can add this computer, from Settings' }; });
    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.err');
    await page.locator('#plus-org-dkjoin-go').click();
    await page.waitForFunction(() => /^Only you can add/.test(document.getElementById('plus-org-dkjoin-msg').textContent));
    say(/from Settings/.test(await page.locator('#plus-org-dkjoin-msg').innerText()), `${tag} a refusal with only the board's error says it`);
    // Round 26: no readable answer may still have arrived, so the page says that.
    await page.evaluate(() => { window.__b.joinAnswer = 'no-json'; });
    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.nojson');
    await page.locator('#plus-org-dkjoin-go').click();
    await page.waitForFunction(() => /may or may not have arrived/.test(document.getElementById('plus-org-dkjoin-msg').textContent));
    say(/may or may not have arrived/.test(await page.locator('#plus-org-dkjoin-msg').innerText()), `${tag} no readable answer says the key may or may not have arrived`);
    // Round 25: a join answered after its box hid (the switch went off between reads) writes nothing into it.
    await page.evaluate(() => { Object.assign(window.__b, { hold: true, release: null, joinAnswer: { ok: true, fingerprint: 'aaaaaaaa bbbbbbbb cccccccc dddddddd', because: 'LATE ANSWER' } }); });
    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.late');
    await page.locator('#plus-org-dkjoin-go').click();
    await page.waitForFunction(() => typeof window.__b.release === 'function');
    say(await page.locator('#plus-org-dkjoin-text').evaluate((e) => e.readOnly), `${tag} the field is read-only while the join is out (round 28)`);
    await board({ key: true, join: false });
    await page.evaluate(async () => { window.__b.hold = false; window.__b.release(); await new Promise((r) => setTimeout(r, 50)); });
    await board({ key: true, join: true });
    say(!/LATE ANSWER/.test(await page.locator('#plus-org-dkjoin-msg').innerText()) && !/aaaaaaaa/.test(await page.locator('#plus-org-dkjoin-key').textContent()), `${tag} a join answered after its box hid writes nothing into it`);
    // Round 8: a paste far longer than an invite is said at once and nothing is sent.
    await page.evaluate(() => { window.__b.posts = []; });
    await page.locator('#plus-org-dkjoin-text').fill('x'.repeat(5000));
    await page.locator('#plus-org-dkjoin-go').click();
    say(/longer than an invite/.test(await page.locator('#plus-org-dkjoin-msg').innerText()) && (await page.evaluate(() => window.__b.posts.length)) === 0, `${tag} an oversized paste is said and nothing is sent`);
    // Round 7: a refusal that keeps the request open at Kosmos+ shows the key the admins will compare.
    await page.evaluate(() => { window.__b.joinAnswer = { ok: false, fingerprint: '11112222 33334444 55556666 77778888', because: 'Kosmos+ has this computer\'s key but has not added it yet. Ask your admins to compare the key shown here and approve it again.' }; });
    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.kept');
    await page.locator('#plus-org-dkjoin-go').click();
    await page.waitForFunction(() => /has not added it yet/.test(document.getElementById('plus-org-dkjoin-msg').textContent));
    say((await page.locator('#plus-org-dkjoin-key').innerText()) === 'This computer\'s key: 11112222 33334444 55556666 77778888' && (await page.locator('#plus-org-dkjoin-text').inputValue()) !== '',
      `${tag} a request kept open shows the key, and the invite stays pasted`);
    await page.evaluate((a) => { window.__b.joinAnswer = a; }, { code: 'remote_step_up', error: 'Sign in again on this device to make this change.' });
    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.abc');
    await page.locator('#plus-org-dkjoin-go').click();
    await page.waitForFunction(() => /Sign in again/.test(document.getElementById('plus-org-dkjoin-msg').textContent));
    say((await page.locator('#plus-org-dkjoin-msg').innerText()) === 'Sign in again on this device to make this change.', `${tag} Add this computer shows a sign-in-again refusal as given`);

    await page.locator('#plus-org-dkjoin-text').fill('kosmos-computer-invite-1.leftover');
    await board({}, false);
    say(!(await inv.isVisible()) && !(await join.isVisible()), `${tag} leaving the company takes both boxes away`);
    await board({ key: true, join: true });
    say((await page.locator('#plus-org-dkinvite-start').innerText()) === 'Choose a member' && !(await page.locator('#plus-org-dkinvite-out').isVisible()) && (await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && (await page.locator('#plus-org-dkjoin-msg').innerText()) === '' && (await page.locator('#plus-org-dkjoin-text').inputValue()) === '',
      `${tag} coming back shows nothing from before`);
    // Round 5: the admin key goes away in the same company: a made invite is not kept behind the hidden box.
    await page.evaluate(() => { document.getElementById('plus-org-dkinvite-out').hidden = false; document.getElementById('plus-org-dkinvite-text').value = 'kosmos-computer-invite-1.made';
      document.getElementById('plus-org-dkinvite-msg').textContent = 'Send this invite to them.'; });
    await board({ key: false, join: true });
    say(!(await inv.isVisible()) && (await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && (await page.locator('#plus-org-dkinvite-msg').textContent()) === '',
      `${tag} no admin key any more: the made invite and its sentence are cleared`);
    await board({ key: true, join: true });
    // Round 3: moving straight from one company to another, with no render in between saying "no company".
    await page.evaluate(() => {
      document.getElementById('plus-org-dkinvite-out').hidden = false;
      document.getElementById('plus-org-dkinvite-text').value = 'kosmos-computer-invite-1.fromtheoldcompany';
      document.getElementById('plus-org-dkjoin-text').value = 'kosmos-computer-invite-1.pastedintheold';
    });
    await board({ key: true, join: true }, 'org-other');
    say(!(await page.locator('#plus-org-dkinvite-out').isVisible()) && (await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && (await page.locator('#plus-org-dkjoin-text').inputValue()) === '',
      `${tag} another company shows nothing from the last one`);
    // Round 13: two companies the page names alike (no slug, no name) are told apart by the board's company id.
    await board({ key: true, join: true, org: 'org_A' }, 'company');
    await page.evaluate(() => {
      document.getElementById('plus-org-dkinvite-out').hidden = false;
      document.getElementById('plus-org-dkinvite-text').value = 'kosmos-computer-invite-1.fromcompanya';
      document.getElementById('plus-org-dkjoin-text').value = 'kosmos-computer-invite-1.pastedina';
      const o = document.createElement('option'); o.value = 'acct_a1'; o.textContent = 'a member of A';
      document.getElementById('plus-org-dkinvite-who').replaceChildren(o);
    });
    await board({ key: true, join: true, org: 'org_A' }, 'company');
    say((await page.locator('#plus-org-dkinvite-text').inputValue()) === 'kosmos-computer-invite-1.fromcompanya', `${tag} CONTROL: the same company keeps its invite`);
    await board({ key: true, join: true, org: 'org_B' }, 'company');
    say(!(await page.locator('#plus-org-dkinvite-out').isVisible()) && (await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && (await page.locator('#plus-org-dkjoin-text').inputValue()) === ''
      && (await page.locator('#plus-org-dkinvite-who option').count()) === 0,
      `${tag} another company with the same words shows nothing from the last one, and keeps no member chosen`);
    // Round 14: an answer naming no company (a read that failed) is not a change of company.
    await page.evaluate(() => { document.getElementById('plus-org-dkinvite-text').value = 'kosmos-computer-invite-1.fromcompanyb'; });
    await board({ key: true, join: true, org: '' }, 'company');
    say((await page.locator('#plus-org-dkinvite-text').inputValue()) === 'kosmos-computer-invite-1.fromcompanyb', `${tag} a read naming no company keeps what is shown`);
    await page.evaluate(() => { window.__b.org = ''; });
    // Round 12: cleared at once, not when the new company's list answers.
    await page.evaluate(() => {
      document.getElementById('plus-org-dkinvite-out').hidden = false;
      document.getElementById('plus-org-dkinvite-text').value = 'kosmos-computer-invite-1.fromtheoldcompany';
      document.getElementById('plus-org-dkjoin-text').value = 'kosmos-computer-invite-1.pastedintheold';
      Object.assign(window.__b, { holdRead: true, releaseRead: null });
      PLUS_DK.at = 0;
      window.__pending = plusDevkeysMaybe('org-third');
    });
    await page.waitForFunction(() => typeof window.__b.releaseRead === 'function');
    say(!(await page.locator('#plus-org-dkinvite-out').isVisible()) && (await page.locator('#plus-org-dkinvite-text').inputValue()) === '' && (await page.locator('#plus-org-dkjoin-text').inputValue()) === '',
      `${tag} another company clears the last one before its list answers`);
    await page.evaluate(async () => { window.__b.holdRead = false; window.__b.releaseRead(); await window.__pending; });

    say(errs.length === 0, `${tag} the page threw nothing`, errs.join(' | '));
    await browser.close();
  }
  console.log(fails.length ? `${fails.length} FAILED` : 'all passed');
  process.exit(fails.length ? 1 : 0);
})();
