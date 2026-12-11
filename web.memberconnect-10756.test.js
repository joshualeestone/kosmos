'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10756: a member of a company or family whose work Kosmos is on another computer is offered this computer in
   Settings, with no code: which company, then that the other computer stops being the work Kosmos, then Connect this
   computer. A family's words come first; somebody in no company sees the code entry as before.
     node --test web.memberconnect-10756.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const out = PAGE.slice(PAGE.indexOf('<div id="plus-org-out" hidden>'), PAGE.indexOf('<div id="plus-org-family"'));
const fn = (name) => { const at = PAGE.indexOf(name); return at < 0 ? '' : PAGE.slice(at, PAGE.indexOf('\n}\n', at)); };

test('#10756: the offer sits above the code entry: what, then the other computer stopping, then the button', () => {
  const m = out.indexOf('id="plus-org-member"');
  const say = out.indexOf('id="plus-org-member-say"');
  const other = out.indexOf('id="plus-org-member-other"');
  const btn = out.indexOf('id="plus-org-member-connect">Connect this computer</button>');
  const code = out.indexOf('id="plus-org-code"');
  assert.ok(m > 0 && m < say && say < other && other < btn && btn < code, 'the member offer is not in order above the code entry');
  assert.match(out, /<div id="plus-org-member" hidden>/, 'the offer shows before anyone asked');
  assert.match(PAGE, /getElementById\('plus-org-member-connect'\)\.addEventListener\('click', plusOrgMemberConnect\)/);
});

test('#10756: the words name the company or family and say the other computer stops, and a non-member keeps the old line', () => {
  const p = fn('function plusOrgMemberPaint(org)');
  assert.ok(p.length > 100, 'plusOrgMemberPaint is gone');
  assert.match(p, /'Your Kosmos\+ account is in ' \+ org\.name \+ '\.'/);
  // Through plusOrgIn, so a family reads "your family's Kosmos" (kosmos#6565).
  assert.match(p, /plusOrgIn\(org, 'Connect this computer to make this Kosmos your work Kosmos\. If another computer is your work Kosmos now, it stops being one\.'\)/);
  assert.match(p, /fam \? ' A parent or guardian reads the family\\'s words first\.' : ''/);
  // Finished 4: the line over the code field is unchanged for somebody in no company.
  assert.match(p, /org \? 'Or enter a code from another company or family\.' : 'Enter the code your company or family gave you to connect this Kosmos\.'/);
  assert.match(out, /id="plus-org-code-hint">Enter the code your company or family gave you to connect this Kosmos\.<\/p>/);
});

test('#10756: the check is a peek with no ticket, throttled, and never while joining', () => {
  const k = fn('function plusOrgMemberMaybe()');
  assert.match(k, /plusOrgPost\('preview', \{ member: true, peek: true \}\)/, 'the offer check is not a peek');
  assert.match(k, /if \(PLUS_ORG\.busy \|\| PLUS_ORG_FAMILY\) return;/, 'it can run while a code or family words are in flight');
  assert.match(k, /PLUS_ORG_MEMBER_EVERY_MS/);
  assert.match(PAGE, /var PLUS_ORG_MEMBER_EVERY_MS = 10 \* 60 \* 1000;/);
  assert.match(k, /else if \(k && k\.member === false\) PLUS_ORG\.member = null;/, 'an answer of not a member must clear the offer');
  // It runs from the read, and a joined Kosmos drops it.
  assert.match(fn('function plusOrgMaybe('), /if \(j && j\.enrolled === true\) PLUS_ORG\.member = null; else if \(j && typeof j === 'object'\) plusOrgMemberMaybe\(\);/);
  // A peek asked before a sign-out (and maybe a sign-in as someone else) is dropped.
  assert.match(k, /const gen = PLUS_ORG\.memberGen;[\s\S]*if \(PLUS_ORG\.memberGen !== gen\) return;/);
  // ...bumped in paintPlus's not-enrolled branch, the one a sign-out reaches (it returns before #plus-org is painted).
  const pp = fn('async function paintPlus()');
  const notEnrolled = pp.indexOf('if (!r || r.enrolled !== true) {');
  const reset = pp.indexOf("Object.assign(PLUS_ORG, { member: null, memberAt: 0, memberDismissed: null, memberGen: (PLUS_ORG.memberGen || 0) + 1 })");
  assert.ok(notEnrolled > 0 && reset > notEnrolled && reset < pp.indexOf('state1.hidden = false;', notEnrolled), 'the sign-out reset is not in the not-enrolled branch');
  assert.ok(reset < pp.indexOf("getElementById('plus-org')"), 'the sign-out reset sits after #plus-org is painted, which a sign-out never reaches');
  assert.match(k, /if \(PLUS_ENROLLED !== true\) return;/);
  // A peek that could not ask is asked again in a minute, not in 10.
  assert.match(k, /else PLUS_ORG\.memberAt = Date\.now\(\) - PLUS_ORG_MEMBER_EVERY_MS \+ 60 \* 1000;/);
  // A peek that lands while something is being joined is dropped and asked again.
  assert.match(k, /if \(PLUS_ORG\.busy \|\| PLUS_ORG_FAMILY\) \{ PLUS_ORG\.memberAt = 0; return; \}/);
  // A real leave is not offered back at once.
  assert.match(fn('async function plusOrgLeave()'), /if \(changed\) \{ PLUS_ORG\.member = null; PLUS_ORG\.memberAt = Date\.now\(\); PLUS_ORG\.memberDismissed = \(st0 && st0\.org && st0\.org\.slug\) \|\| '\*'; \}/);
});

test('#10756: the offer opens the block until Cancel, and only while this Kosmos is not the connected one', () => {
  const paint = fn('function plusOrgPaint()');
  assert.match(paint, /const member = !here && PLUS_ORG\.member \? PLUS_ORG\.member : null;/);
  assert.match(paint, /\|\| \(!!member && PLUS_ORG\.memberDismissed !== member\.slug && PLUS_ORG\.memberDismissed !== '\*'\)/);
  assert.match(paint, /plusOrgMemberPaint\(member\);/);
  assert.match(fn('function plusOrgCancel()'), /if \(PLUS_ORG\.member\) PLUS_ORG\.memberDismissed = PLUS_ORG\.member\.slug \|\| '\*';/);
});

test('#10756: Connect this computer fetches the words with a ticket, moves a company with no code, and shows a family its words first', () => {
  const c = fn('async function plusOrgMemberConnect()');
  assert.ok(c.length > 100, 'plusOrgMemberConnect is gone');
  const pv = c.indexOf("plusOrgPost('preview', { member: true })");
  const fam = c.indexOf("if (p.org && p.org.kind === 'family') { p.viaMember = true; plusOrgFamilyShow(null, p); return; }");
  const en = c.indexOf("plusOrgPost('enroll', { accepted: true, ticket: p.ticket })");
  assert.ok(pv > 0 && fam > pv && en > fam, 'not preview, then a family\'s words, then the move');
  assert.doesNotMatch(c, /code:/, 'the move sends a code');
  assert.match(c, /if \(PLUS_ORG\.busy\) return;/);
  // A preview naming another company than the offer joins nothing: the offer is redrawn and the press asked again.
  const mm = c.indexOf("if (!shown || !p.org || p.org.slug !== shown.slug || (p.org.kind === 'family') !== (shown.kind === 'family')) {");
  assert.ok(mm > pv && mm < fam && mm < en, 'the company the offer named is not checked before joining');
  // Refusals name this button, not Connect Account or a code (the engine's and the route's sentences are for the code flow).
  const say = new Function(fn('function plusOrgMemberSay(t)') + '\n}\nreturn plusOrgMemberSay;')();
  assert.equal(say('Nothing was joined. Press Connect Account again.'), 'Nothing was joined. Press Connect this computer again.');
  assert.equal(say('sign in again with the child\u2019s account, and enter the family\u2019s join code again.'), 'sign in again with the child\u2019s account, and press Connect this computer if it shows, or enter the family\u2019s join code.');
  assert.equal(say(undefined), '');
  assert.match(c, /msg\.textContent = plusOrgMemberSay\(r\.because\) \|\| 'Connecting did not go through\.'/);
  assert.match(c, /p\.viaMember = true; plusOrgFamilyShow\(null, p\)/);
  const acc = fn('async function plusOrgFamilyAccept()');
  assert.match(acc, /else if \(f\.p\.viaMember === true\) \{[^}]*msg\.textContent = plusOrgMemberSay\(msg\.textContent\);/);
  // An enroll refused as not a member (or another's) takes the offer away, on both paths.
  const gone = /if \(r\.code === 'org_not_member' \|\| r\.code === 'org_other_org'\) \{ PLUS_ORG\.member = null; plusOrgPaint\(\);/;
  assert.match(c, gone, 'a company refusal leaves the offer up');
  assert.match(acc, gone, 'a family refusal leaves the offer up');
  assert.match(acc, /f\.p\.viaMember === true && !document\.getElementById\('plus-org-member'\)\.hidden\) document\.getElementById\('plus-org-member-connect'\)\.focus\(\)/);
  // The family's Accept and join sends the move with no code (plusOrgFamilyAccept reads p.move).
  assert.match(fn('async function plusOrgFamilyAccept()'), /f\.p\.move \? \{ accepted: true, ticket: f\.p\.ticket, wordsShown: true \}/);
});
