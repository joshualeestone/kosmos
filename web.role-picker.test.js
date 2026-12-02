"use strict";
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #737: the step-one role pickers match the pack: taller rows, a check mark
 * when chosen (no radio dot), the Project Manager description with
 * Recommended after it, and the pack's line under the heading.
 *
 *   node --test web.role-picker.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const PAGE = fs.readFileSync('web/index.html', 'utf8');
const SCRIPT = PAGE.match(/<script>([\s\S]*?)<\/script>/)[1];

test('the rows carry a check mark and keep their radio for the keyboard; the description sits beside every row', () => {
  const body = PAGE.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(body, /<h2 id="cstep-role-title" tabindex="-1">What should this agent do\?<\/h2>\s*<p class="dhint"[^>]*>You can change any of this later\.<\/p>/);
  for (const id of ['pick-pm', 'pick-list', 'pick-own']) {
    const at = body.indexOf('id="' + id + '"');
    const row = body.slice(at, body.indexOf('</label>', at));
    assert.match(row, /<input type="radio" name="rmode"/, id + ' lost its radio');
    assert.match(row, /<span class="pickmark" aria-hidden="true">&#10003;<\/span>/, id + ' has no check mark');
  }
  assert.match(body, /<span class="p2n" id="pick-pm-name"><\/span>\s*<span class="p2d" id="pick-pm-desc"><\/span>/, 'the Project Manager row has no description span');
  assert.match(PAGE, /\.pick2 > input\[type="radio"\] \{\n  position: absolute; opacity: 0;/);
  assert.doesNotMatch(PAGE, /\.pick2 > input\[type="radio"\] \{[^}]*display: none/);
  assert.match(PAGE, /\.pick2:has\(input:checked\) \.pickmark \{ color: var\(--label\); \}/);
  assert.match(PAGE, /\.pickmark \{ color: transparent;/);
  assert.match(PAGE, /border-radius: var\(--radius-control\); padding: 24px 18px; position: relative;\n\}/, 'the rows are not twice as fat');
});

test('the Project Manager row says what the role does, and Recommended comes after the words', () => {
  assert.match(SCRIPT, /getElementById\('pick-pm-desc'\)\.textContent = pm\.blurb \|\| '';/);

  const at = SCRIPT.indexOf('function updateRecPill');
  const fn = SCRIPT.slice(at, SCRIPT.indexOf('\n}\n', at) + 3);
  assert.match(fn, /getElementById\('pick-pm-desc'\)/, 'the pill is not aimed at the description');
  assert.doesNotMatch(fn, /getElementById\('pick-pm-name'\)/, 'the pill still lands on the name');
  const kids = []; const el = { textContent: 'Breaks down work', querySelector: (sel) => kids.find((k) => k.className === sel.slice(1)) || null, appendChild: (k) => { kids.push(k); } };
  const document = { getElementById: (id) => (id === 'pick-pm-desc' ? el : null), createElement: (t) => ({ tag: t, className: '', textContent: '' }), createTextNode: (t) => ({ text: t, className: '' }) };
  // eslint-disable-next-line no-new-func
  const run = new Function('document', 'ROLES', fn + '\nreturn updateRecPill;')(document, [{ key: 'pm' }]);
  run(); run();
  assert.equal(kids.filter((k) => k.className === 'prec').length, 1, 'the pill was added twice');
  assert.equal(kids[kids.length - 1].textContent, 'Recommended');
});


test('a role\'s limit is said on step one, under the dropdown, the moment it is chosen; nothing for a role without one', () => {
  const body = PAGE.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(body, /<select id="rolesel"><\/select>\s*<p class="rolelimit" id="pick-limit" hidden><\/p>/);
  const at = SCRIPT.indexOf('function paintPickLimit'); const fn = SCRIPT.slice(at, SCRIPT.indexOf('\n}\n', at) + 3);
  const run = (picked, hidden, caution, path) => {
    const line = { textContent: '', hidden: undefined };
    const document = { getElementById: (id) => (id === 'pick-limit' ? line : { hidden }) };
    // eslint-disable-next-line no-new-func
    new Function('document', 'PICKED', 'roleByKey', 'CREATE_PATH', fn + '\npaintPickLimit();')(document, picked, () => ({ caution }), path);
    return line;
  };
  const ea = run('ea', false, 'It never sends anything.');
  assert.equal(ea.hidden, false); assert.equal(ea.textContent, 'It never sends anything.');
  assert.equal(run('bk', false, null).hidden, true, 'a role with no limit draws a line');
  assert.equal(run('ea', true, 'It never sends anything.').hidden, true, 'the line shows while the dropdown is closed');
  assert.equal(run('own', false, 'x').hidden, true, 'describe-it-yourself has no limit to say');
  // #4871: on the swarm path the operational line goes (Josh 10-01); a professional-advice disclaimer stays (Josh 08-10).
  const om = 'It drafts customer messages and plans; nothing goes out without the owner.';
  assert.equal(run('officemanager', false, om, 'swarm').hidden, true, 'the swarm path still shows an operational line under the menu');
  assert.equal(run('officemanager', false, om, 'single').hidden, false, 'the single-agent path lost its line');
  // Every built-in role's caution, through the real function: one that disclaims professional advice survives the
  // swarm path; the single path keeps every one.
  const roles = require('./engine/roles');
  const builtin = (roles.ROLES || []).filter((r) => r.caution);
  assert.ok(builtin.length >= 3, 'the built-in roles carry no cautions to check');
  for (const r of builtin) assert.equal(run(r.key, false, r.caution, 'single').hidden, false, 'single path hid ' + r.key);
  // The built-in disclaimers by name, not by a copy of the pattern: each must survive the swarm path.
  for (const key of ['legal', 'finance', 'books']) {
    const r = builtin.find((x) => x.key === key);
    assert.ok(r, 'the built-in ' + key + ' role lost its caution');
    assert.equal(run(key, false, r.caution, 'swarm').hidden, false, 'swarm path hid the disclaimer of ' + key);
  }
  // ACCEPTED, so it is a decision and not an accident: an operational line that names a professional word is KEPT on
  // the swarm path. A wrong keep shows one sentence too many; a wrong hide would break the 08-10 condition.
  assert.equal(run('x', false, 'It tracks tax deadlines; nothing is filed without the owner.', 'swarm').hidden, false);
  for (const c of ['Not a lawyer, and not legal advice. It drafts and explains.', 'Not financial advice. It records and reconciles.',
    'It is not medical advice.', 'It organises paperwork; it is not tax advice.', 'It is not an accountant or a financial adviser.',
    'It organizes care; it never gives veterinary advice.', 'It is not a doctor.', 'It is not a therapist.',
    'It is not legal counsel.', 'It is not a financial planner.', 'It never diagnoses anything.', 'It is not a CPA.',
    'It does not replace lawyers or doctors.', 'It gives no advice on taxes.', 'It is not a licensed professional.', 'It is not a nurse.',
    'It is not an advisory service.', 'It is not legally binding.', 'It is not a counselor.', 'It does not practise medicine.', 'It is not therapy.']) {
    const l = run('x', false, c, 'swarm');
    assert.equal(l.hidden, false, 'a professional-advice disclaimer was hidden on the swarm path: ' + c); assert.equal(l.textContent, c);
  }
  assert.match(SCRIPT, /PICKED = document\.getElementById\('rolesel'\)\.value;\n  paintPickLimit\(\);/);
  // #4871: repainting the path's options repaints the line, so the swarm rule does not wait on a later loadRoles paint.
  assert.match(SCRIPT, /paintTeamOrgchartNote\(\);\n  paintPickLimit\(\);[^\n]*\n\}/, 'paintPathOptions no longer repaints the line under the menu');
  // #4871 review: a superseded roles answer that keeps the old menu keeps the old line under it too.
  const kc = SCRIPT.slice(SCRIPT.indexOf('const keepChoice = () => {'), SCRIPT.indexOf('if (chosen) sel.value = chosen;'));
  assert.ok(kc.length > 0 && kc.indexOf('oldLimit = limit.textContent') < kc.indexOf('paintPathOptions()'),
    'keepChoice no longer saves the line before repainting');
  assert.match(kc, /sel\.innerHTML = oldHtml; sel\.dataset\.menu = oldSig;\n\s*limit\.textContent = oldLimit; limit\.hidden = oldLimitHidden;/,
    'keepChoice puts the old menu back without its line');
  assert.match(SCRIPT, /getElementById\('role-next'\)\.disabled = importing;\n  paintPickLimit\(\);\n\}/);   // #4556: the org chart moved to the Team screen
});

test('the fourth option imports an agent from a file: its own panel, the shared Continue hidden, a client-side read into the textarea, and a parse-only post', () => {
  const body = PAGE.replace(/<!--[\s\S]*?-->/g, '');
  // The row is a real pick option: radio for the keyboard, check mark when chosen.
  const at = body.indexOf('id="pick-import"');
  const row = body.slice(at, body.indexOf('</label>', at));
  assert.match(row, /<input type="radio" name="rmode" value="import"/, 'pick-import lost its radio');
  assert.match(row, /<span class="pickmark" aria-hidden="true">&#10003;<\/span>/, 'pick-import has no check mark');
  // Its panel holds a paste box, a file picker, and its own advance button.
  assert.match(body, /<textarea id="import-text"/);
  // #1800: the paste box is dressed by the SAME rule as #create-instr, so the two
  // textareas on this flow cannot drift apart; the browser gate measures the result,
  // this pins the selector so the fast suite sees a split too.
  assert.match(PAGE, /#create-instr,\s*#import-text\s*\{/, 'import-text shares create-instr\'s field rule (#1800)');
  // ...and no other rule NAMES it, in any shape. A bare `^#import-text {` guard was
  // probed against five planted competitors and missed four (`.rolepick #import-text`,
  // `#importpick #import-text`, `textarea#import-text`, `#x, #import-text`), which are
  // exactly the ones that win the cascade. So: collect every selector text that names
  // the id and require the set to be the shared pair and nothing else. (A descendant
  // rule such as `#importpick textarea` names no id and is NOT seen here; the browser
  // gate's render-fields.js measures the resolved result and is the guard for that.)
  // Scanned over the (first and only) STYLESHEET block: the same regex over the whole 2 MB page
  // backtracks for ~18 s and would also report a JS line mentioning the id as a rule.
  const STYLE = PAGE.match(/<style>([\s\S]*?)<\/style>/)[1];
  // kosmos#9574: anchored at a brace (or the start), so the leading [^{}]* is not retried from every position (6 s).
  const importSelectors = [...STYLE.matchAll(/(?<=^|[{}])([^{}]*#import-text[^{}]*)\{/g)]
    .map((m) => m[1].trim().replace(/^[\s\S]*\*\/\s*/, '').replace(/\s+/g, ' '))
    .filter((sel) => sel.includes('#import-text'))   // a COMMENT naming the id is not a rule
    .sort();
  assert.deepStrictEqual(importSelectors,
    ['#create-instr, #import-text', '#create-instr:focus-visible, #import-text:focus-visible'],
    'the only rules naming #import-text are the shared pair (#1800)');
  assert.match(body, /<input type="file" id="import-file"[^>]*hidden>/);
  assert.match(body, /<button class="btn uprime" type="button" id="import-load">/);
  // Gated exactly like `own` (both use the own role key), so it never offers a
  // path whose create would refuse.
  assert.match(SCRIPT, /getElementById\('pick-import'\)\.hidden = !OWN_ROLE \|\| swarmPath;/);   // #4556: and never for a swarm
  // pickMode routes 'import' to its own panel and takes the shared Continue out
  // of the flow -- the panel's own button is the advance.
  assert.match(SCRIPT, /const importing = mode === 'import';/);
  assert.match(SCRIPT, /getElementById\('importpick'\)\.hidden = !importing;/);
  assert.match(SCRIPT, /getElementById\('role-next'\)\.hidden = importing;/);
  // Import PARSES then reuses the one create path: it reads the file client-side,
  // posts it to the parse endpoint, and a refusal is shown rather than advanced past.
  assert.match(SCRIPT, /readAsText\(f\)/);
  assert.match(SCRIPT, /fetch\('\/api\/agent-import'/);
  assert.match(SCRIPT, /importMsg\(data\.because/);
});
