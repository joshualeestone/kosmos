#!/usr/bin/env node
/*
 * kosmos#10756: Settings > Kosmos+, a member of a company or family whose work Kosmos is on another computer connects
 * this one with no join code. Runs the real page (web/index.html, file://) with fetch answered by a stand-in for the
 * board's /api/org routes, so nothing reaches a board or a coordinator.
 *
 *   M1 a company member: the block opens on its own with the offer above the code entry: which company, then that the
 *      other computer stops being the work Kosmos, then Connect this computer; the check was a peek ({ member, peek }).
 *   M2 Connect this computer sends /api/org/preview { member: true }, then exactly { accepted: true, ticket } to
 *      /api/org/enroll (no code), and the block says this is the work Kosmos.
 *   M3 a family member: the offer names the family; Connect this computer shows the family's words and sends no enroll
 *      until Accept and join, which sends { accepted, ticket, wordsShown: true } with no code.
 *   M4 not a member, and a peek that fails: only the "Join Company or Family Account" button; opened, no offer and the
 *      code entry's own line, as before.
 *   M5 Cancel closes the offer and the button shows; opening again shows the offer.
 *   M6 Kosmos+ says, at Connect, that the account is no longer a member: the line says so and the offer goes.
 *   M7 at phone width (390 px) the offer's lines and button stay inside the window.
 *   M9 a Kosmos just left (a leave here only, so the account is still a member) is not offered back: no peek, no offer,
 *      even when the page reads again at once.
 *   M10 Kosmos+ names another company at Connect than the offer did: nothing is enrolled, the offer names the new one,
 *      and the line asks for the press again.
 *   M11 a sign-out forgets the account's membership: signed in again as somebody in no company, no offer shows.
 *   M12 kosmos#11198, invited and not yet a member: the offer opens the block above the code entry, naming the company as
 *      text (a name with markup in it stays text) and what joining gives it; Join sends the invite's id where a code goes,
 *      through the same preview, ticket and enroll; joined.
 *   M13 the invite went since it was offered: the line says so, its offer goes, another company's stays, nothing joined.
 *   M14 Cancel sets the invites aside; opening again shows them. M15 at phone width they stay inside the window.
 *   M16 the invite was already used on another computer: the move (#10756) is offered and focused. M17 no free seat keeps
 *      the offer; after a join and a leave no spent invite is offered.
 *   M8 no page errors.
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { pastFirstRun } = require('./lib-past-firstrun.js');

const PAGE = 'file://' + path.join(path.resolve(__dirname, '..', '..'), 'web', 'index.html');
const SHOTS = process.argv[2] || null;
const fail = [];
function chk(ok, label, extra) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + label + (extra ? '  ' + extra : ''));
  if (!ok) fail.push(label);
}
const CONSENT = { reports: ['project names'], backsUp: ['agent folders'], readers: ['a parent or guardian'], never: ['keys and passwords'] };

/* window.__kind: 'company' | 'family' | 'none' | 'fail' (the peek's answer); window.__connectRefused: the member preview says not a member. */
function harness() {
  return ([consent]) => {
    window.setInterval = () => 0;
    window.__org = [];
    const enc = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = async (url, init) => {
      const u = String(url);
      const body = init && init.body ? JSON.parse(init.body) : null;
      if (u.includes('/api/org')) window.__org.push({ path: u.replace(/^.*?(\/api\/org[^?]*).*$/, '$1'), method: (init && init.method) || 'GET', body });
      const kind = window.__kind || 'company';
      const org = { name: kind === 'family' ? 'The Rivera family' : 'Acme', slug: 'acme', kind: kind === 'family' ? 'family' : 'company' };
      if (u.endsWith('/api/org/preview') && body && body.member === true && body.peek === true) {
        if (kind === 'fail') return enc({ ok: false, member: null });
        return enc(kind === 'none' ? { ok: false, member: false, ...(window.__invites ? { invites: window.__invites } : {}) } : { ok: true, member: true, org });
      }
      if (u.endsWith('/api/org/preview') && body && body.member === true) {
        if (window.__connectRefused) return enc({ ok: false, code: 'org_not_member', because: 'You are not in a company.' });
        return enc({ ok: true, move: true, org: window.__previewOrg || org, role: 'member', consent, ticket: 'tk-member' });
      }
      if (u.endsWith('/api/org/preview') && body && /^invite:/.test(String(body.code))) {
        if (window.__inviteGone) {   // what is left after it: another company's, or (joined on another computer) the membership
          if (window.__inviteGone === 'member') window.__kind = 'company'; else window.__invites = window.__invites.slice(1);
          return enc({ ok: false, code: 'org_invite_gone', because: 'That invite is no longer waiting. Ask your company for a new one.' });
        }
        if (window.__inviteRefused) return enc({ ok: false, code: 'org_pilot_full', because: 'This company has no free seat right now.' });
        return enc({ ok: true, org, role: 'member', consent, ticket: 'tk-invite' });
      }
      if (u.endsWith('/api/org/preview')) return enc({ ok: false, because: 'unexpected preview' });
      if (u.endsWith('/api/org/leave')) { window.__joined = false; return enc({ ok: true, localOnly: true }); }
      if (u.endsWith('/api/org/enroll')) { window.__joined = true; return enc({ ok: true, org, role: 'member' }); }
      if (u.endsWith('/api/org') && window.__joined) return enc({ enrolled: true, reporting: true, stoppedFor: null, leaveRefused: null, org, role: 'member', enrolledAt: '2026-12-11T00:00:00Z' });
      if (u.endsWith('/api/org')) return enc({ enrolled: false, stoppedFor: null, leaveRefused: null, org: null, role: null, enrolledAt: null });
      if (u.endsWith('/api/remote') && !(init && init.method)) return enc(window.__signedOut ? { enrolled: false, on: false } : { enrolled: true, on: true });   // a connected computer, or a signed-out one
      if (u.includes('/api/history')) return enc({ readable: false });
      return enc({});
    };
  };
}
const shown = (pg, id) => pg.evaluate((i) => { const el = document.getElementById(i); return !!el && !el.hidden && el.getClientRects().length > 0; }, id);
const text = (pg, id) => pg.evaluate((i) => document.getElementById(i).textContent.replace(/\s+/g, ' ').trim(), id);

async function open(browser, kind, errs, width = 1200, extra) {
  const pg = await browser.newPage({ viewport: { width, height: 900 } });
  pg.on('pageerror', (e) => errs.push(kind + ': ' + e.message));
  await pg.addInitScript(harness(), [CONSENT]);
  await pg.addInitScript((k) => { window.__kind = k; }, kind);
  if (extra) await pg.addInitScript(extra);
  await pg.goto(PAGE);
  await pastFirstRun(pg);
  await pg.evaluate(() => { showTab('settings'); settingsGo('plus'); });
  // The page's first read of /api/org, then its peek, then a frame.
  await pg.waitForFunction(() => (window.__org || []).some((x) => x.body && x.body.peek === true), null, { timeout: 10000 }).catch(() => {});
  await pg.waitForTimeout(300);
  return pg;
}
const posts = (pg) => pg.evaluate(() => window.__org.filter((x) => x.method === 'POST').map((x) => ({ path: x.path, body: x.body })));

(async () => {
  const browser = await chromium.launch();
  const errs = [];
  try {
    // M1
    const pg = await open(browser, 'company', errs);
    const m1 = { out: await shown(pg, 'plus-org-out'), opener: await shown(pg, 'plus-org-open'), box: await shown(pg, 'plus-org-member'),
      say: await text(pg, 'plus-org-member-say'), other: await text(pg, 'plus-org-member-other'), button: await text(pg, 'plus-org-member-connect'),
      hint: await text(pg, 'plus-org-code-hint'), code: await shown(pg, 'plus-org-code'),
      order: await pg.evaluate(() => ['plus-org-member-say', 'plus-org-member-other', 'plus-org-member-connect', 'plus-org-code'].map((i) => document.getElementById(i).getBoundingClientRect().top)),
      peek: (await posts(pg)).map((x) => x.body) };
    const ordered = m1.order.every((v, i, a) => i === 0 || a[i - 1] < v);
    chk(m1.out && !m1.opener && m1.box && m1.say === 'Your Kosmos+ account is in Acme.'
        && m1.other === 'Connect this computer to make this Kosmos your work Kosmos. If another computer is your work Kosmos now, it stops being one.'
        && m1.button === 'Connect this computer' && m1.hint === 'Or enter a code from another company or family.' && m1.code && ordered
        && JSON.stringify(m1.peek) === JSON.stringify([{ member: true, peek: true }]),
      'M1 a company member: the offer opens on its own, in order above the code entry, after one peek', JSON.stringify(m1));
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'memberconnect-company.png') });

    // M2
    const before = (await posts(pg)).length;
    await pg.click('#plus-org-member-connect');
    await pg.waitForFunction(() => !document.getElementById('plus-org-in').hidden || document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    const sent2 = (await posts(pg)).slice(before);
    const m2 = { sent: sent2, in: await shown(pg, 'plus-org-in'), say: await text(pg, 'plus-org-say'), box: await shown(pg, 'plus-org-member') };
    chk(sent2.length === 2 && sent2[0].path === '/api/org/preview' && JSON.stringify(sent2[0].body) === JSON.stringify({ member: true })
        && sent2[1].path === '/api/org/enroll' && JSON.stringify(sent2[1].body) === JSON.stringify({ accepted: true, ticket: 'tk-member' })
        && m2.in && m2.say.startsWith('This Kosmos is your work Kosmos for Acme') && !m2.box,
      'M2 Connect this computer: preview { member: true }, then enroll { accepted, ticket } with no code; joined', JSON.stringify(m2));
    await pg.close();

    // M3
    const pf = await open(browser, 'family', errs);
    const m3a = { say: await text(pf, 'plus-org-member-say'), other: await text(pf, 'plus-org-member-other') };
    const b3 = (await posts(pf)).length;
    await pf.click('#plus-org-member-connect');
    await pf.waitForFunction(() => !document.getElementById('plus-org-family').hidden, null, { timeout: 5000 }).catch(() => {});
    const m3b = { words: await shown(pf, 'plus-org-family'), sent: (await posts(pf)).slice(b3) };
    if (SHOTS) await pf.screenshot({ path: path.join(SHOTS, 'memberconnect-family-words.png') });
    await pf.click('#plus-org-family-accept');
    await pf.waitForFunction(() => !document.getElementById('plus-org-in').hidden || document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    const m3c = (await posts(pf)).slice(b3);
    chk(m3a.say === 'Your Kosmos+ account is in The Rivera family, a family account.' && m3a.other === "Connect this computer to make this Kosmos your family's Kosmos. If another computer is your family's Kosmos now, it stops being one. A parent or guardian reads the family's words first."
        && m3b.words && m3b.sent.length === 1 && JSON.stringify(m3b.sent[0].body) === JSON.stringify({ member: true })
        && m3c.length === 2 && m3c[1].path === '/api/org/enroll' && JSON.stringify(m3c[1].body) === JSON.stringify({ accepted: true, ticket: 'tk-member', wordsShown: true }),
      'M3 a family member: the words first, no enroll until Accept and join, which moves with no code', JSON.stringify({ m3a, m3b, m3c }));
    await pf.close();

    // M4
    for (const kind of ['none', 'fail']) {
      const pn = await open(browser, kind, errs);
      const closed = { opener: await shown(pn, 'plus-org-open'), out: await shown(pn, 'plus-org-out') };
      await pn.click('#plus-org-open');
      const opened = { box: await shown(pn, 'plus-org-member'), hint: await text(pn, 'plus-org-code-hint'), code: await shown(pn, 'plus-org-code') };
      chk(closed.opener && !closed.out && !opened.box && opened.hint === 'Enter the code your company or family gave you to connect this Kosmos.' && opened.code,
        'M4 ' + (kind === 'none' ? 'not a member' : 'a peek that fails') + ': only the button; opened, the code entry as before', JSON.stringify({ closed, opened }));
      await pn.close();
    }

    // M5
    const pc = await open(browser, 'company', errs);
    await pc.click('#plus-org-cancel');
    const m5a = { out: await shown(pc, 'plus-org-out'), opener: await shown(pc, 'plus-org-open') };
    await pc.click('#plus-org-open');
    const m5b = { box: await shown(pc, 'plus-org-member') };
    chk(!m5a.out && m5a.opener && m5b.box, 'M5 Cancel closes the offer; the button opens it again', JSON.stringify({ m5a, m5b }));
    await pc.close();

    // M6
    const pr = await open(browser, 'company', errs, 1200, () => { window.__connectRefused = true; });
    await pr.click('#plus-org-member-connect');
    await pr.waitForFunction(() => document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    const m6 = { msg: await text(pr, 'plus-org-msg'), box: await shown(pr, 'plus-org-member'), enrolls: (await posts(pr)).filter((x) => x.path === '/api/org/enroll').length };
    chk(m6.msg === 'You are not in a company.' && !m6.box && m6.enrolls === 0, 'M6 no longer a member at Connect: said, the offer goes, nothing enrolled', JSON.stringify(m6));
    await pr.close();

    // M7
    const pp = await open(browser, 'company', errs, 390);
    const m7 = await pp.evaluate(() => ['plus-org-member-say', 'plus-org-member-other', 'plus-org-member-connect'].map((i) => {
      const r = document.getElementById(i).getBoundingClientRect(); return { i, left: Math.round(r.left), right: Math.round(r.right), w: window.innerWidth };
    }));
    if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, 'memberconnect-phone.png') });
    chk(m7.every((r) => r.left >= 0 && r.right <= r.w), 'M7 at 390 px the offer stays inside the window', JSON.stringify(m7));
    await pp.close();

    // M9
    const pl = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    pl.on('pageerror', (e) => errs.push('leave: ' + e.message));
    await pl.addInitScript(harness(), [CONSENT]);
    await pl.addInitScript(() => { window.__kind = 'company'; window.__joined = true; });
    await pl.goto(PAGE);
    await pastFirstRun(pl);
    await pl.evaluate(() => { showTab('settings'); settingsGo('plus'); });
    await pl.waitForFunction(() => !document.getElementById('plus-org-in').hidden, null, { timeout: 10000 }).catch(() => {});
    const joinedPeeks = (await posts(pl)).filter((x) => x.body && x.body.peek === true).length;
    await pl.click('#plus-org-leave');
    await pl.click('#plus-org-leave-yes');
    await pl.waitForFunction(() => document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    const n9 = (await posts(pl)).length;
    await pl.evaluate(() => { PLUS_ORG.at = 0; plusOrgMaybe(); });   // the page reads again at once, as a Settings repaint does
    await pl.waitForFunction(() => window.__org.filter((x) => x.path === '/api/org' && x.method === 'GET').length >= 3, null, { timeout: 5000 }).catch(() => {});
    await pl.waitForTimeout(400);
    const m9 = { joinedPeeks, msg: await text(pl, 'plus-org-msg'), peeks: (await posts(pl)).slice(n9).filter((x) => x.body && x.body.peek === true).length,
      box: await shown(pl, 'plus-org-member'), reads: await pl.evaluate(() => window.__org.filter((x) => x.path === '/api/org' && x.method === 'GET').length) };
    chk(m9.joinedPeeks === 0 && /your work Kosmos is elsewhere/.test(m9.msg) && m9.peeks === 0 && !m9.box && m9.reads >= 3,
      'M9 a Kosmos just left is not offered back at once', JSON.stringify(m9));
    await pl.close();

    // M10
    const pm = await open(browser, 'company', errs, 1200, () => { window.__previewOrg = { name: 'Beta', slug: 'beta', kind: 'company' }; });
    await pm.click('#plus-org-member-connect');
    await pm.waitForFunction(() => document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    const m10 = { say: await text(pm, 'plus-org-member-say'), msg: await text(pm, 'plus-org-msg'), box: await shown(pm, 'plus-org-member'),
      enrolls: (await posts(pm)).filter((x) => x.path === '/api/org/enroll').length };
    chk(m10.say === 'Your Kosmos+ account is in Beta.' && /press Connect this computer again/.test(m10.msg) && m10.box && m10.enrolls === 0,
      'M10 another company at Connect: nothing enrolled, the offer names it, the press is asked again', JSON.stringify(m10));
    await pm.close();

    // M11
    const ps = await open(browser, 'company', errs);
    const before11 = await shown(ps, 'plus-org-member');
    await ps.evaluate(async () => { window.__signedOut = true; await paintPlus(); });
    await ps.evaluate(async () => { window.__signedOut = false; window.__kind = 'none'; await paintPlus(); });
    await ps.waitForFunction(() => window.__org.filter((x) => x.body && x.body.peek === true).length >= 2, null, { timeout: 5000 }).catch(() => {});
    await ps.waitForTimeout(300);
    const m11 = { before: before11, after: await shown(ps, 'plus-org-member'), peeks: await ps.evaluate(() => window.__org.filter((x) => x.body && x.body.peek === true).length),
      member: await ps.evaluate(() => PLUS_ORG.member) };
    chk(m11.before && !m11.after && m11.peeks >= 2 && m11.member === null, 'M11 a sign-out forgets the membership; the next account is asked afresh', JSON.stringify(m11));
    await ps.close();

    // M12 (kosmos#11198)
    const A = 'a'.repeat(24), B = 'b'.repeat(24);
    const offer = () => ([a, b, n]) => { window.__invites = [{ id: a, name: n }, { id: b, name: 'Birch' }]; };
    const openInvited = async (name, width, gone) => {
      const p = await browser.newPage({ viewport: { width, height: 900 } });
      await p.addInitScript(offer(), [A, B, name]);
      if (gone) await p.addInitScript((g) => { window.__inviteGone = g; }, gone);
      p.on('pageerror', (e) => errs.push('invited: ' + e.message));
      await p.addInitScript(harness(), [CONSENT]);
      await p.addInitScript(() => { window.__kind = 'none'; });
      await p.goto(PAGE);
      await pastFirstRun(p);
      await p.evaluate(() => { showTab('settings'); settingsGo('plus'); });
      await p.waitForSelector('.plus-org-invited-join', { state: 'visible', timeout: 10000 }).catch(() => {});
      return p;
    };
    const joins = (p) => p.evaluate(() => [...document.querySelectorAll('.plus-org-invited-join')].filter((b) => b.getClientRects().length).map((b) => b.textContent));
    const odd = 'Acme <img src=x onerror=alert(1)>';
    const pi = await openInvited(odd, 1200);
    const m12 = { joins: await joins(pi), box: await text(pi, 'plus-org-invited'), img: await pi.evaluate(() => document.querySelectorAll('#plus-org-invited img').length),
      above: await pi.evaluate(() => document.getElementById('plus-org-invited').getBoundingClientRect().bottom <= document.getElementById('plus-org-code').getBoundingClientRect().top),
      member: await shown(pi, 'plus-org-member'), hint: await text(pi, 'plus-org-code-hint') };
    const b12 = (await posts(pi)).length;
    await pi.click('.plus-org-invited-join').catch(() => {});
    await pi.waitForFunction(() => !document.getElementById('plus-org-in').hidden || document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    const s12 = (await posts(pi)).slice(b12);
    const after12 = { in: await shown(pi, 'plus-org-in'), box: await shown(pi, 'plus-org-invited'), msg: await text(pi, 'plus-org-msg') };
    chk(m12.joins.length === 2 && m12.joins[0] === 'Join ' + odd && m12.img === 0 && m12.above && !m12.member && m12.hint === 'Or enter a code from another company or family.'
        && m12.box.includes('the company sees its agents, projects and token use, and can back up its files. Join only a company you know.')
        && s12.length === 2 && JSON.stringify(s12[0]) === JSON.stringify({ path: '/api/org/preview', body: { code: 'invite:' + A } })
        && JSON.stringify(s12[1]) === JSON.stringify({ path: '/api/org/enroll', body: { code: 'invite:' + A, accepted: true, ticket: 'tk-invite' } })
        && after12.in && !after12.box && after12.msg === '',
      'M12 invited: the offer names the company as text and what joining gives it; Join goes the way a code goes, with the invite', JSON.stringify({ m12, s12, after12 }));
    await pi.close();

    // M13
    const pg13 = await openInvited('Acme', 1200, true);
    await pg13.click('.plus-org-invited-join').catch(() => {});
    await pg13.waitForFunction(() => document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    const m13 = { msg: await text(pg13, 'plus-org-msg'), joins: await joins(pg13), in: await shown(pg13, 'plus-org-in'), enrolls: (await posts(pg13)).filter((x) => x.path === '/api/org/enroll').length,
      off: await pg13.evaluate(() => document.querySelector('.plus-org-invited-join') && document.querySelector('.plus-org-invited-join').disabled) };
    chk(m13.msg === 'That invite is no longer waiting. Ask your company for a new one.' && JSON.stringify(m13.joins) === '["Join Birch"]' && !m13.in && m13.enrolls === 0 && m13.off === false,
      'M13 an invite that went: said, its offer gone, the other still there to press, nothing joined', JSON.stringify(m13));

    // M14
    await pg13.evaluate(() => plusOrgCancel());
    const closed14 = { out: await shown(pg13, 'plus-org-out'), opener: await shown(pg13, 'plus-org-open') };
    await pg13.click('#plus-org-open').catch(() => {});
    const m14 = await joins(pg13);
    chk(!closed14.out && closed14.opener && JSON.stringify(m14) === '["Join Birch"]', 'M14 Cancel sets the invites aside; opening again shows them', JSON.stringify({ closed14, m14 }));
    await pg13.close();

    // M16: joined already on another computer: the move is offered, not "ask for a new one".
    const p16 = await openInvited('Acme', 1200, 'member');
    await p16.click('.plus-org-invited-join').catch(() => {});
    await p16.waitForSelector('#plus-org-member-connect', { state: 'visible', timeout: 5000 }).catch(() => {});
    const m16 = { msg: await text(p16, 'plus-org-msg'), joins: await joins(p16), move: await shown(p16, 'plus-org-member-connect'), focus: await p16.evaluate(() => document.activeElement.id) };
    chk(m16.msg === 'You are already in Acme. Press Connect this computer to use it here.' && m16.joins.length === 0 && m16.move && m16.focus === 'plus-org-member-connect',
      'M16 an invite already used on another computer: the move is offered instead', JSON.stringify(m16));
    await p16.close();

    // M17: no free seat keeps the offer to press again; joined another way, then left: the spent invite is not offered.
    const p17 = await openInvited('Acme', 1200);
    await p17.evaluate(() => { window.__inviteRefused = true; });
    await p17.click('.plus-org-invited-join').catch(() => {});
    await p17.waitForFunction(() => document.getElementById('plus-org-msg').textContent !== '', null, { timeout: 5000 }).catch(() => {});
    await p17.waitForTimeout(100);
    const full17 = { msg: await text(p17, 'plus-org-msg'), joins: await joins(p17), off: await p17.evaluate(() => [...document.querySelectorAll('.plus-org-invited-join')].filter((b) => b.disabled).length) };
    const left17 = await p17.evaluate(() => {
      PLUS_ORG.state = { enrolled: true, org: { name: 'Acme', slug: 'acme', kind: 'company' } }; plusOrgPaint();
      PLUS_ORG.state = { enrolled: false }; PLUS_ORG.open = true; plusOrgPaint();
      return [...document.querySelectorAll('.plus-org-invited-join')].filter((b) => b.getClientRects().length).length;
    });
    chk(full17.msg === 'This company has no free seat right now.' && full17.joins.length === 2 && full17.off === 0 && left17 === 0, 'M17 no free seat keeps the offer; after a join and a leave no spent invite is offered', JSON.stringify({ full17, left17 }));
    await p17.close();

    // M15: a company name at its longest (the server's 80), with nowhere to break.
    const p15 = await openInvited('W'.repeat(80), 390);
    const m15 = await p15.evaluate(() => [...document.querySelectorAll('#plus-org-invited p, #plus-org-invited button')].map((e) => Math.round(e.getBoundingClientRect().right)));
    chk(m15.length === 6 && m15.every((r) => r <= 390), 'M15 at 390 px a long company name stays inside the window', JSON.stringify(m15));
    await p15.close();

    chk(errs.length === 0, 'M8 no page errors', errs.join(' | '));
  } finally {
    await browser.close();
  }
  if (fail.length) { console.log('\n' + fail.length + ' failed'); process.exit(1); }
  console.log('\nall member-connect checks passed');
})();
