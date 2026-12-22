'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #4119: tools/bc-pr-select.js names the browser checks a page diff touches, so the PR-time
 * `browser-checks` job runs them before merge instead of the cut finding them.
 *
 * The replay arms run against the REAL commits (test.yml checks out full history, #1794). A
 * missing commit FAILS rather than skips: a replay that silently did not run is the unarmed guard
 * this card is about.
 *   - #3985 (5a2aae1e3) broke render-talk. The #2518 surface map alone does not select it; the
 *     check's own selectors do.
 *   - #4095 (743711ea6) broke render-fields. No selector can select it; its page scope does.
 *   - #4131 (a936fb83f..d586f361a, rebase-merged) broke render-room-msgbox-2806 on main after its
 *     PR job passed. The surface map alone does not select it; its `pj-post` selector does.
 *
 *   node --test browser-checks-pr-select-4119.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const TOOL = path.join(__dirname, 'tools', 'bc-pr-select.js');
const CHECKS = path.join(__dirname, 'docs', 'browser-checks');
const sel = require(TOOL);

function run(...args) {
  return execFileSync('node', [TOOL, ...args], { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}
function rows(out) {
  return new Map(out.split('\n').filter(Boolean).map((l) => l.split('\t')));
}
function needCommit(c) {
  try { execFileSync('git', ['cat-file', '-e', `${c}^{commit}`], { cwd: __dirname, stdio: 'ignore' }); }
  catch { assert.fail(`${c} is not in this clone; the replay cannot run (needs full history: git fetch --unshallow)`); }
}

test('#4131 replay: render-room-msgbox-2806 is selected by its pj-post selector, which the surface map alone misses', () => {
  const [base, head] = ['a936fb83f', 'd586f361a']; // the PR was rebase-merged: its commits sit on base
  needCommit(base); needCommit(head);
  const got = rows(run(base, head));
  assert.match(got.get('render-room-msgbox-2806') || '', /selector .*\bpj-post\b/);
  const diff = execFileSync('git', ['diff', `${base}...${head}`, '--', 'web/index.html'], { cwd: __dirname, encoding: 'utf8', maxBuffer: 64 << 20 });
  const covering = execFileSync('bash', ['tools/bc-surface-map.sh', 'covering'], { cwd: __dirname, input: diff, encoding: 'utf8' });
  assert.ok(covering.trim().length > 0, 'the surface map selected nothing at all, so this comparison is vacuous');
  assert.ok(!/^render-room-msgbox-2806\.js$/m.test(covering), 'the surface map now selects it by itself; update this arm');
});

test('#3985 replay: render-talk is selected by its own selectors, which the surface map alone misses', () => {
  const c = '5a2aae1e3';
  needCommit(c);
  const got = rows(run(`${c}^`, c));
  assert.match(got.get('render-talk') || '', /selector .*\bmsg\b/, 'render-talk must be selected by a selector it queries');
  // Why the selector half exists: the annotation map, fed the same diff, does not reach it.
  const diff = execFileSync('git', ['diff', `${c}^...${c}`, '--', 'web/index.html'], { cwd: __dirname, encoding: 'utf8', maxBuffer: 64 << 20 });
  const covering = execFileSync('bash', ['tools/bc-surface-map.sh', 'covering'], { cwd: __dirname, input: diff, encoding: 'utf8' });
  assert.ok(covering.trim().length > 0, 'the surface map selected nothing at all, so this comparison is vacuous');
  assert.ok(!/^render-talk\.js$/m.test(covering), 'the surface map now selects render-talk by itself; update this arm');
});

test('#4095 replay: render-fields is selected by page scope', () => {
  const c = '743711ea6';
  needCommit(c);
  const got = rows(run(`${c}^`, c));
  assert.match(got.get('render-fields') || '', /\bpage\b/);
  assert.match(got.get('contrast') || '', /\bpage\b/);
  // The PR's own edited checks run as `changed`.
  assert.match(got.get('render-tasks-view-3559') || '', /\bchanged\b/);
});

test('controls: a PR that does not touch the page selects no page checks', () => {
  // #4102 edits render-talk.js only: it runs that check and nothing the page would select.
  needCommit('4a339863');
  assert.deepEqual([...rows(run('4a339863^', '4a339863')).entries()], [['render-talk', 'changed']]);
  // An engine-only PR (a5907aca4) and a docs-only one (fe735b965, the browser-checks README only, which DOES trigger this job's path filter) select nothing.
  for (const c of ['a5907aca4', 'fe735b965']) {
    needCommit(c);
    assert.equal(run(`${c}^`, c), '', `${c} touches no page and no check, so it must select nothing`);
  }
});

test('every check the driver runs is reachable by some route, so none falls outside the selector', () => {
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const index = sel.pageIndex(page);
  const surface = new Set(execFileSync('bash', ['tools/bc-surface-map.sh', 'map'], { cwd: __dirname, encoding: 'utf8' })
    .split('\n').filter(Boolean).map((l) => l.split('\t')[0].replace(/\.js$/, '')));
  const unreachable = [];
  for (const n of sel.runnable()) {
    const f = path.join(CHECKS, `${n}.js`);
    if (!fs.existsSync(f)) continue; // a label with no file of its name is the next test's business
    const src = fs.readFileSync(f, 'utf8');
    if (sel.selectorsOf(src, index).size || sel.namesOf(src, index).size || surface.has(n) || sel.isPageScoped(src)) continue;
    unreachable.push(n);
  }
  assert.deepEqual(unreachable, [], 'these checks name no selector, page function, surface token or page scope: '
    + 'give each a `// Browser-check-surface:` or `// Browser-check-scope: page` line');
});

test('the driver runs each check under its own file name, so selecting by file selects the label', () => {
  // Read the driver itself, not runnable(): the risk is a check run under a label that is not
  // its file name, which select() would then silently drop.
  const driver = fs.readFileSync(path.join(__dirname, 'tools', 'browser-checks.sh'), 'utf8').replace(/\\\n/g, ' ');
  const pairs = [...driver.matchAll(/run_one\s+"([\w-]+)"[^\n]*?docs\/browser-checks\/([\w-]+)\.js/g)];
  assert.ok(pairs.length > 20, `found only ${pairs.length} run_one lines naming a check file; the driver moved`);
  const wrong = pairs.filter((m) => m[1] !== m[2]).map((m) => `${m[1]} runs ${m[2]}.js`);
  assert.deepEqual(wrong, []);
  assert.match(driver, /run_one "\$n" node "docs\/browser-checks\/\$n\.js"/, 'the gated.txt loop no longer runs <name>.js as <name>');
  // runnable() reads literal labels only. A label built at run time is invisible to it, so a new
  // one must be seen here: add it to runnable() (or gated.txt), then to this list.
  const built = [...driver.matchAll(/run_one\s+"([^"]*\$[^"]*)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(built, ['$n', 'mobile-shots-cover-${_arm%%:*}', 'mobile-shots-leak-${_arm%%:*}']);
});

test('editing a shared lib-*.js helper selects every check that requires it', () => {
  const requirers = sel.requirersOf('lib-sandbox-guard');
  assert.ok(requirers.length >= 5, `only ${requirers.length} checks require lib-sandbox-guard; the require pattern broke`);
  const why = sel.select('', ['lib-sandbox-guard']);
  const can = sel.runnable();
  for (const r of requirers.filter((n) => can.has(n))) assert.match((why.get(r) || []).join(' '), /changed lib-sandbox-guard/);
  assert.ok(!why.has('lib-sandbox-guard'), 'a helper is not a check and must not be named');
});

test('editing a fixture under docs/browser-checks/ selects every check that loads it', () => {
  const users = sel.referrersOf('fixtures/agent-card.json');
  assert.ok(users.includes('render-talk'), `render-talk loads fixtures/agent-card.json; found only ${users.join(' ')}`);
  const why = sel.select('', ['fixtures/agent-card.json']);
  assert.match((why.get('render-talk') || []).join(' '), /changed fixtures\/agent-card\.json/);
  assert.equal(sel.select('', ['README.md']).size, 0, 'the README is not a fixture');
  assert.equal(sel.select('', ['fixtures/no-check-loads-this.json']).size, 0, 'a file no check names selects nothing');
});

test('editing a top-level helper that is not a check selects the checks that use it', () => {
  assert.ok(!sel.runnable().has('thread-server'), 'thread-server became a check: point this arm at another helper');
  const why = sel.select('', ['thread-server']);
  assert.match((why.get('render-thread') || []).join(' '), /changed thread-server/);
  assert.ok(!why.has('thread-server'));
});

test('only a plain check name is ever emitted, since the workflow reads the list unquoted', () => {
  const why = sel.select('', ['render-talk', 'render-talk $(touch x)', 'a b']);
  assert.deepEqual([...why.keys()], ['render-talk']);
});

test('a known-red check is left out and said to be left out, unless the PR edits it', () => {
  const n = 'render-provider-combobox-1040';
  assert.ok(sel.KNOWN_RED[n], `${n} left KNOWN_RED: point this arm at an entry that is still there, or delete it`);
  const diff = 'diff --git a/web/index.html b/web/index.html\n@@ -1 +1 @@\n+<ul id="pcombo-list"></ul>\n';
  const why = sel.select(diff, []);
  assert.ok(!why.has(n), `${n} is known red on the runner and must not be selected by the page diff`);
  assert.match(why.skipped.get(n) || '', /selector[^;]*pcombo-list.*LEFT OUT, known red/);
  const fix = sel.select('', [n]);
  assert.deepEqual(fix.get(n), ['changed'], 'a PR that edits a known-red check runs it, so its fix can show green');
  assert.ok(!fix.skipped.has(n));
});

test('the whole-page checks carry the page scope, on their first lines only', () => {
  for (const f of ['render-fields', 'contrast']) {
    assert.ok(sel.isPageScoped(fs.readFileSync(path.join(CHECKS, `${f}.js`), 'utf8')), `${f}.js lost its page scope`);
  }
  assert.equal(sel.isPageScoped('\n'.repeat(10) + '// Browser-check-scope: page\n'), false, 'a marker deep in a file must not count');
});

test('selectorsOf reads queries, selector-shaped strings and real page ids, not method names or paths', () => {
  const index = { ids: new Set(['auto-toggle']) };
  const got = sel.selectorsOf(`
    page.querySelector('#d-send .msg-t');
    page.locator(".mwhen").click();
    document.getElementById('tsk-by');
    const SURVIVAL = '#grid .acard';
    const ROWS = [{ id: 'auto-toggle' }, { id: 'not-on-the-page' }];
    rows.map((x) => x.length);
    Foo.prototype('see board.html');
    check('...and that sweep was real');
    check(\`classified \${r.s}\`);
    const f = 'docs/browser-checks/x.js';
    // don't read this: '#in-a-comment'
  `, index);
  assert.deepEqual([...got].sort(), ['acard', 'auto-toggle', 'd-send', 'grid', 'msg-t', 'mwhen', 'tsk-by']);
});

test('namesOf reads distinctive page functions the check calls, not plain words or comments', () => {
  const index = sel.pageIndex('function frClaudeInstallNeeded() {}\nfunction open() {}\nconst KOSMOS_MAX = 3;');
  const got = sel.namesOf('page.evaluate(() => frClaudeInstallNeeded() && open() && KOSMOS_MAX); // frClaudeGone()', index);
  assert.deepEqual([...got].sort(), ['KOSMOS_MAX', 'frClaudeInstallNeeded']);
});

test('an id the PR removes still counts, so a check asking for it is selected', () => {
  const index = sel.pageIndex('<div id="kept"></div>', '-<div id="gone-now"></div>');
  assert.ok(index.ids.has('gone-now'));
});

test('a selector token counts only where the diff uses it as a selector, not in prose (Johnny Cage, #4190)', () => {
  assert.equal(sel.usedAsSelector('you', '+  <p>Thank you, you are in.</p>'), false, 'a class named like a word is not hit by the word');
  assert.equal(sel.usedAsSelector('on', '+  <p>Turn it on now</p>'), false);
  assert.equal(sel.usedAsSelector('pj-empty', '+  return \'<div class="pj-empty boardfail">\''), true, 'the first class in an attribute');
  assert.equal(sel.usedAsSelector('boardfail', '+  <div class="pj-empty boardfail">'), true);
  assert.equal(sel.usedAsSelector('pj-list', '+  <ul id="pj-list">'), true);
  assert.equal(sel.usedAsSelector('msg', "+  el.querySelector('.msg')"), true);
  assert.equal(sel.usedAsSelector('on', "+  el.classList.toggle('on')"), true);
  assert.equal(sel.usedAsSelector('pj-empty', '+  <div class="pj-emptyish">'), false, 'whole token only');
  // The page's own ways of setting classes in script (review of this change: all four were missed).
  assert.equal(sel.usedAsSelector('stale', "+  checked.className = 'checked stamp stale';"), true, 'a class list string');
  assert.equal(sel.usedAsSelector('stale', "+  (age > 30 ? ' stale' : '')"), true, 'a class glued on with a space');
  assert.equal(sel.usedAsSelector('conn', "+  el.className = 'conn ' + state;"), true, 'a class prefix');
  assert.equal(sel.usedAsSelector('you', '+  el.setAttribute("class", "a you");'), true, 'setAttribute class');
  assert.equal(sel.usedAsSelector('you', "+  msg = 'Thank you, you are in.';"), false, 'quoted copy with punctuation');
  assert.equal(sel.usedAsSelector('you', '+  <div data-id="x">thank you</div>'), false, 'id inside data-id is not an id attribute');
});

test('through select(): the word "you" in copy no longer picks the check that queries .you, the class still does', () => {
  const diff = (line) => `diff --git a/web/index.html b/web/index.html\n@@ -1 +1 @@\n${line}\n`;
  assert.ok(!sel.select(diff('+<p>Thank you, you are all set.</p>'), []).has('render-assistant-hosted-3660'), 'selected by prose');
  const why = sel.select(diff('+<div class="you">'), []).get('render-assistant-hosted-3660') || [];
  assert.match(why.join(' '), /selector .*\byou\b/, 'the control: a real .you change must still select it');
});

test('hits is whole-token, the #2518 boundary', () => {
  assert.equal(sel.hits('tsk', '+<input id="tsk-by">'), false);
  assert.equal(sel.hits('tsk-by', '+<input id="tsk-by">'), true);
  assert.equal(sel.hits('msg', '+  .msg-t { color: red }'), false);
  assert.equal(sel.hits('msg', '+  .msg { color: red }'), true);
});

test('only changed lines inside hunks count, including one that itself begins with --', () => {
  const diff = [
    'diff --git a/web/index.html b/web/index.html',
    '--- a/web/index.html',
    '+++ b/web/index.html',
    '@@ -1,3 +1,3 @@',
    ' <div id="unchanged-context">',
    '-<b class="old">',
    '--- a css comment line that starts with two dashes, class .dashed',
    '+<b class="new">',
  ].join('\n');
  const text = sel.changedLines(diff);
  assert.equal(sel.hits('unchanged-context', text), false);
  assert.equal(sel.hits('old', text), true);
  assert.equal(sel.hits('new', text), true);
  assert.equal(sel.hits('dashed', text), true);
  assert.equal(sel.hits('index', text), false);
});

/* ---- `function`: a change inside the body of a page function a check declares (#4119, Liu Kang's go-ahead) ---- */

test('#3828 replay: render-assistant-hosted-3660 is selected by `function asbAvatar`, which no other rule reaches', () => {
  const c = '0f95dcf36'; // #3828, squash-merged: it changed only lines INSIDE asbAvatar(), and the 0.6.95 cut found it
  needCommit(c);
  const got = rows(run(`${c}^`, c));
  assert.equal(got.get('render-assistant-hosted-3660'), 'function asbAvatar', 'selected by the function rule, and by it alone');
  assert.match(got.get('render-assistant-bubble-3034') || '', /\bfunction asbAvatar\b/);
  // CONTROL: without its declaration the check is not selected at all, so this is the rule doing it.
  const diff = execFileSync('git', ['diff', `${c}^...${c}`, '--', 'web/index.html'], { cwd: __dirname, encoding: 'utf8', maxBuffer: 64 << 20 });
  const page = execFileSync('git', ['show', `${c}:web/index.html`], { cwd: __dirname, encoding: 'utf8', maxBuffer: 64 << 20 });
  const src = fs.readFileSync(path.join(CHECKS, 'render-assistant-hosted-3660.js'), 'utf8');
  const orig = fs.readFileSync;
  fs.readFileSync = (p, ...a) => (String(p).endsWith('render-assistant-hosted-3660.js')
    ? src.replace(/^\/\/ Browser-check-functions:.*\n/m, '') : orig(p, ...a));
  try { assert.equal(sel.select(diff, [], page).has('render-assistant-hosted-3660'), false, 'something else now selects it; update this arm'); }
  finally { fs.readFileSync = orig; }
});

test('touchedLines numbers the head side: each added line, and the head line a removed line sat before', () => {
  const diff = [
    'diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
    '@@ -10,4 +10,4 @@', ' ctx10', '-gone', '+new11', ' ctx12', '--- a removed line starting with dashes', ' ctx13',
    '@@ -40,2 +40,3 @@', ' ctx40', '+added41', ' ctx42',
  ].join('\n');
  assert.deepEqual(sel.touchedLines(diff), [11, 11, 13, 41]);
});

test('functionRange runs from the declaration to its own closing brace, and is null for a function the page lacks', () => {
  const page = ['x', 'function outer(a) {', '  if (a) {', '  }', '  function inner() {', '  }', '}', 'function next() {', '}'].join('\n');
  assert.deepEqual(sel.functionRange(page, 'outer'), [2, 7]);
  assert.deepEqual(sel.functionRange(page, 'inner'), [5, 6]);
  assert.equal(sel.functionRange(page, 'missing'), null);
});

test('declaredFunctions is read from a check\'s first lines only', () => {
  assert.deepEqual(sel.declaredFunctions('// Browser-check-surface: a\n// Browser-check-functions: asbAvatar fooBar\n'), ['asbAvatar', 'fooBar']);
  assert.deepEqual(sel.declaredFunctions('1\n2\n3\n4\n5\n// Browser-check-functions: late\n'), []);
});

test('kosmos#9607: a header word that is not a function name is an error, never dropped', () => {
  // Seven checks once wrote `a, b, c`; every name but the last was dropped in silence, so edits to them selected nothing.
  assert.throws(() => sel.declaredFunctions('// Browser-check-functions: stateReason, card, pillSay\n'),
    /"stateReason,", "card,", which are not function names: write function names separated by spaces/);
  assert.throws(() => sel.declaredFunctions('// Browser-check-functions: a-b\n'), /"a-b", which is not a function name/);
  assert.deepEqual(sel.declaredFunctions('// Browser-check-functions:   stateReason  card\tpillSay \r\n'), ['stateReason', 'card', 'pillSay'],
    'CONTROL: names separated by any whitespace read in full, a CRLF line too');
  // An empty header line names nothing; it must not read the line after it.
  assert.deepEqual(sel.declaredFunctions("// Browser-check-functions:\n'use strict';\n"), []);
  assert.deepEqual(sel.declaredFunctions('// Browser-check-functions:   \n/**\n'), []);
});

test('kosmos#9607: through select(), a bad header stops the selection and names the check', () => {
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const [start] = sel.functionRange(page, 'asbAvatar');
  const hunk = ['diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
    `@@ -${start + 2},1 +${start + 2},1 @@`, '-  const probeOld = 1;', '+  const probeNew = 2;'].join('\n');
  const real = fs.readFileSync;
  const target = path.join(CHECKS, 'render-restarted-8979.js');
  fs.readFileSync = function (p, ...rest) {
    const text = real.call(this, p, ...rest);
    return path.resolve(String(p)) === target ? String(text).replace(/(Browser-check-functions:.*)$/m, '$1, card,') : text;
  };
  try {
    assert.throws(() => sel.select(hunk, [], page), /render-restarted-8979\.js: its Browser-check-functions line has "card,"/);
    const second = path.join(CHECKS, 'render-onestep-8286.js');
    const realPatched = fs.readFileSync;
    fs.readFileSync = function (p, ...rest) {
      const text = realPatched.call(this, p, ...rest);
      return path.resolve(String(p)) === second ? String(text).replace(/(Browser-check-functions:.*)$/m, '$1, x,') : text;
    };
    try {
      assert.throws(() => sel.select(hunk, [], page), (e) => /render-onestep-8286\.js: /.test(e.message) && /render-restarted-8979\.js: /.test(e.message),
        'every bad header is named in one run');
    } finally { fs.readFileSync = realPatched; }
  } finally { fs.readFileSync = real; }
  assert.doesNotThrow(() => sel.select(hunk, [], page), 'CONTROL: the real headers select without error');
});

test('through select(): a line inside the declared body selects, a line outside does not, and a vanished function selects', () => {
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const [start, end] = sel.functionRange(page, 'asbAvatar');
  const hunk = (at) => ['diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
    `@@ -${at},1 +${at},1 @@`, '-  const probeOld = 1;', '+  const probeNew = 2;'].join('\n');
  assert.match((sel.select(hunk(start + 2), [], page).get('render-assistant-hosted-3660') || []).join(';'), /function asbAvatar/);
  assert.doesNotMatch((sel.select(hunk(end + 5), [], page).get('render-assistant-hosted-3660') || []).join(';'), /function asbAvatar/, 'CONTROL: a line after the body');
  assert.doesNotMatch((sel.select(hunk(start - 1), [], page).get('render-assistant-hosted-3660') || []).join(';'), /function asbAvatar/, 'CONTROL: the line before the declaration');
  const renamed = page.replace('function asbAvatar(', 'function asbAvatarRenamed(');
  assert.match((sel.select(hunk(end + 5), [], renamed).get('render-assistant-hosted-3660') || []).join(';'), /function asbAvatar \(not on the page\)/);
});

test('every function a check declares is defined on the page today, so no declaration selects on every diff', () => {
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const declared = [];
  for (const f of fs.readdirSync(CHECKS).filter((x) => x.endsWith('.js'))) {
    let names;
    // kosmos#9607: a bad header fails here on every PR, page or not, so it names the check as the selector does.
    try { names = sel.declaredFunctions(fs.readFileSync(path.join(CHECKS, f), 'utf8')); } catch (e) { throw new Error(`${f}: ${e.message}`); }
    for (const fn of names) {
      declared.push(`${f}:${fn}`);
      const r = sel.functionRange(page, fn);
      assert.ok(Array.isArray(r), `${f} declares ${fn}, which web/index.html ${r === 'unclosed' ? 'declares with no closing brace at its own indentation' : r === 'duplicate' ? 'declares more than once' : 'no longer defines'}`);
      // The range is the body, checked independently of how the finder finds its end: its braces balance once
      // strings and // comments are removed. A range that ends early or runs on leaves them unbalanced.
      let open = 0; let close = 0;
      for (const l of page.split('\n').slice(r[0] - 1, r[1])) {
        const code = l.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""').replace(/\/\/.*$/, '');
        open += (code.match(/\{/g) || []).length; close += (code.match(/\}/g) || []).length;
      }
      assert.ok(open > 0 && open === close, `${f}'s ${fn} range [${r}] is not one balanced body (${open} { against ${close} })`);
      // A one-line range is checked by the same stripping, so also: the next line is not indented deeper (a body).
      if (r[0] === r[1]) {
        const lines = page.split('\n');
        const ind = (l) => /^(\s*)/.exec(l || '')[1].length;
        const after = lines.slice(r[0]).find((l) => l.trim() !== '');   // the next non-blank line
        assert.ok(ind(after) <= ind(lines[r[0] - 1]), `${f}'s ${fn} reads as one line but the line after it is indented deeper`);
      }
    }
  }
  assert.ok(declared.length >= 2, `CONTROL: the walker found ${declared.length} declarations; it must see the two this card added`);
});

test('functionRange: a closing line may carry ; or a comment, a one-line function is one line, and a missing end says so', () => {
  const page = ['x', 'function a() { return 1; }', 'function b(x) {', '  y();', '}; // end of b', 'function c() {', '  z();', 'function d() {', '}'].join('\n');
  assert.deepEqual(sel.functionRange(page, 'a'), [2, 2]);
  assert.deepEqual(sel.functionRange(page, 'b'), [3, 5]);
  // c has no closer before d's: it is 'unclosed', never stretched over d (d's own `}` is at the same indentation).
  assert.equal(sel.functionRange(page, 'c'), 'unclosed');
  assert.equal(sel.functionRange(page, 'nope'), null);
  // Declared twice: JavaScript runs the last, so neither body can be trusted as the check's; it selects always.
  assert.equal(sel.functionRange(['function a() {', '}', 'function a() {', '  b();', '}'].join('\n'), 'a'), 'duplicate');
  // A brace in a string or a trailing comment does not make a one-line function; indentation and a
  // destructured parameter's braces are handled.
  const more = ['function f() { const s = "}"', '  g();', '}', 'function h() { return 1; } // {',
    '  function k({a} = {}) {', '    q();', '  }'].join('\n');
  assert.deepEqual(sel.functionRange(more, 'f'), [1, 3]);
  assert.deepEqual(sel.functionRange(more, 'h'), [4, 4]);
  assert.deepEqual(sel.functionRange(more, 'k'), [5, 7]);
  // Balanced braces on a declaration line whose body starts on the next line are NOT a one-line function.
  const nextLine = ['function f(a = {})', '{', '  g();', '}'].join('\n');
  assert.deepEqual(sel.functionRange(nextLine, 'f'), [1, 4]);
  // A regex literal holding a quote on the declaration line is not a one-line function either.
  const rx = ['function f(s) { if (/\'/.test(s)) { g(\'x\'); }', '  more();', '}'].join('\n');
  assert.deepEqual(sel.functionRange(rx, 'f'), [1, 3]);
});

test('through select(): an unclosed declared function selects its check with its own reason, not "not on the page"', () => {
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const [start, end] = sel.functionRange(page, 'asbAvatar');
  const lines = page.split('\n');
  const broken = [...lines.slice(0, end - 1), '  // (closing brace removed)', ...lines.slice(end)].join('\n');
  const diff = ['diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
    `@@ -${start + 2},1 +${start + 2},1 @@`, '-  const probeOld = 1;', '+  const probeNew = 2;'].join('\n');
  const got = (sel.select(diff, [], broken).get('render-assistant-hosted-3660') || []).join(';');
  assert.match(got, /function asbAvatar \(its end was not found\)/);
  assert.doesNotMatch(got, /not on the page/);
  // Wherever the change lands: a hunk on the page's first lines still selects it for the same reason.
  const far = ['diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
    '@@ -2,1 +2,1 @@', '-<html lang="en">', '+<html lang="en" >'].join('\n');
  assert.match((sel.select(far, [], broken).get('render-assistant-hosted-3660') || []).join(';'), /function asbAvatar \(its end was not found\)/);
});

test('touchedLines counts only web/index.html hunks, and places a -U0 pure deletion after its head line', () => {
  const diff = ['diff --git a/x.js b/x.js', '--- a/x.js', '+++ b/x.js', '@@ -1,1 +1,1 @@', '-a', '+b',
    'diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
    '@@ -10,2 +9,0 @@', '-gone1', '-gone2', '@@ -20 +20 @@', '-old', '+new'].join('\n');
  assert.deepEqual(sel.touchedLines(diff), [10, 10, 20, 20]);
  // A header without a/ b/ prefixes (diff.noprefix) is still the page's.
  const noprefix = ['diff --git web/index.html web/index.html', '--- web/index.html', '+++ web/index.html', '@@ -5 +5 @@', '-a', '+b'].join('\n');
  assert.deepEqual(sel.touchedLines(noprefix), [5, 5]);
});

test('pageAt: the page at a head that has it, an empty page at one that does not, and a thrown error for a bad ref', () => {
  assert.ok(sel.pageAt('HEAD').includes('<html'), 'the page at HEAD was not read');
  const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';   // git's empty tree: no web/index.html in it
  assert.equal(sel.pageAt(EMPTY_TREE), '', 'a head without the page must read as an empty page');
  assert.throws(() => sel.pageAt('no-such-ref-4119'), 'a bad ref must fail loudly, not read as an empty page');
});

test('main() diffs with the flags that keep user git config out of the headers and line numbers', () => {
  const src = fs.readFileSync(TOOL, 'utf8');
  const call = src.slice(src.indexOf("diff = git(["), src.indexOf("'--', 'web/index.html']);") + 30);
  for (const flag of ['diff.suppressBlankEmpty=false', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/']) {
    assert.ok(call.includes(flag), `main()'s git diff lost ${flag}`);
  }
});

test('through select(): a head without the page (pageAt gave "") selects every declaring check as "not on the page"', () => {
  const diff = ['diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
    '@@ -2,1 +2,1 @@', '-<html lang="en">', '+<html lang="en" >'].join('\n');
  assert.match((sel.select(diff, [], '').get('render-assistant-hosted-3660') || []).join(';'), /function asbAvatar \(not on the page\)/);
});

// kosmos#10327: a change to server.js or web/sw.js runs the checks named in docs/browser-checks/server-reads.txt.
test('#10048 replay (kosmos#8909): its server.js and web/sw.js change selects the three checks it broke', () => {
  needCommit('09a72eaa92');
  const got = rows(run('09a72eaa92~6', '09a72eaa92'));
  for (const n of ['render-otheraccounts-6178', 'render-allagents-4812', 'render-avatar-bundle-9672']) {
    assert.match(got.get(n) || '', /server server\.js/, `${n} was not selected by #10048's server.js change`);
    assert.match(got.get(n) || '', /server web\/sw\.js/, `${n} was not selected by #10048's web/sw.js change`);
  }
});

test('server-reads.txt: every name on it can run today, none is left out as known red, and the list is not empty', () => {
  const names = sel.serverReads();
  assert.ok(names.length >= 3, 'server-reads.txt names fewer than the three checks #10048 broke');
  for (const n of names) assert.ok(!(n in sel.KNOWN_RED), `${n} is on server-reads.txt and known red, so it would never run`);
});

test('server-reads.txt: a name the driver cannot run stops the selection rather than being dropped', () => {
  const can = new Set(['render-a', 'render-b']);
  assert.deepEqual(sel.serverReads('# a comment\nrender-a   # why\n\nrender-b\n', can), ['render-a', 'render-b']);
  assert.throws(() => sel.serverReads('render-a\nrender-gone\n', can), /render-gone/);
  assert.throws(() => sel.serverReads('render-a; rm\n', can), /render-a; rm/);
  assert.throws(() => sel.serverReads('render-a\nrender-b\nrender-a  # again\n', can), /render-a more than once/);
});

test('through select(): server.js or web/sw.js selects the list, no server change does not, and editing the list does', () => {
  const listed = sel.serverReads();
  const none = sel.select('', [], '', []);
  for (const n of listed) assert.ok(!none.has(n), `${n} selected with no server change`);
  for (const f of sel.SERVER_FILES) {
    const got = sel.select('', [], '', [f]);
    for (const n of listed) assert.match((got.get(n) || []).join(';'), new RegExp(`server ${f.replace('.', '\\.')}`), `${f} did not select ${n}`);
  }
  // A missing list is an error too: falling back to no names would drop every check and stay green.
  assert.throws(() => sel.readServerList(path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'srvlist-')), 'gone.txt')),
    /server-reads\.txt could not be read .*ENOENT/);
  assert.match(sel.readServerList(), /render-allagents-4812/, 'CONTROL: the real list reads');
  const edited = sel.select('', ['server-reads.txt'], '', []);
  for (const n of listed) assert.ok(edited.has(n), `editing server-reads.txt did not run ${n}`);
});

/* kosmos#11681: an element added to a row selects the checks that measure the row (route `parent`). */
const parentOf11681 = (why) => [...why.entries()].filter(([, r]) => r.some((x) => x.startsWith('parent'))).map(([n]) => n).sort();
const FOUR_11681 = ['render-convmode-5624', 'render-dm-sideways-3969', 'render-dm-chatfirst-718', 'render-titletrunc-9608'];

test('#11492 replay (kosmos#11681): the bell added to the chat header row selects the four checks that measure the row', () => {
  // #11492 was rebase-merged as 18 commits ending at 4af43260b9. Before #11681 this range selected 62 checks and none
  // of these four (measured 12-21): the bell used only new names, and no route read the row it went into.
  const head = '4af43260b9';
  needCommit(head); needCommit(`${head}~18`);   // the whole range, not only its head (a shallow clone has one, not the other)
  const base = execFileSync('git', ['rev-parse', `${head}~18`], { cwd: __dirname, encoding: 'utf8' }).trim();
  const out = execFileSync('node', [TOOL, base, head], { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
  const got = rows(out);
  for (const c of FOUR_11681) assert.match(got.get(c) || '', /(^|; )parent [^;]*(?<![\w-])(d-talk-caprow|d-talk-label|d-talk-search-wrap|d-conv)(?![\w-])/, `${c} must be selected by the row`);
});

/* A small page with one row, and a hunk that adds a button as the row's last child. */
function rowPage11681(rowClass) {
  return ['<section class="dbox" id="zz-box-11681">', `  <div class="${rowClass}">`, '    <h3 id="zz-label-11681"></h3>',
    '    <button class="zz-new-11681" id="zz-newbtn-11681" type="button"></button>', '  </div>', '</section>', ''].join('\n');
}
const rowHunk11681 = (removed = [], rowClass = 'd-talk-caprow') => ['diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html',
  `@@ -2,${2 + removed.length} +2,3 @@`, `   <div class="${rowClass}">`, '     <h3 id="zz-label-11681"></h3>', ...removed.map((l) => `-${l}`),
  '+    <button class="zz-new-11681" id="zz-newbtn-11681" type="button"></button>'].join('\n');

test('kosmos#11681: a new element selects the checks that ask for its row, and a row no check names selects none', () => {
  const named = sel.select(rowHunk11681(), [], rowPage11681('d-talk-caprow'));
  for (const c of ['render-convmode-5624', 'render-dm-sideways-3969', 'render-titletrunc-9608']) {
    assert.match((named.get(c) || []).join('; '), /(^|; )parent d-talk-caprow\b/, `${c} asks for d-talk-caprow, the new button's row`);
  }
  const unnamed = sel.select(rowHunk11681([], 'zz-row-11681'), [], rowPage11681('zz-row-11681'));
  assert.deepEqual(parentOf11681(unnamed), [], 'CONTROL: the same button in a row no check names selects nothing by parent');
  assert.deepEqual(unnamed.unnamed, { names: ['zz-new-11681', 'zz-newbtn-11681'], byParent: [] }, 'its new names are reported, with no check picked');
  assert.ok(!FOUR_11681.some((c) => unnamed.has(c)), 'CONTROL: none of the four is reached any other way');
});

test('kosmos#11681: an element only changed, same tag and names, does not read its row; a class added to it does', () => {
  const page = rowPage11681('d-talk-caprow');
  const same = sel.select(rowHunk11681(['    <button class="zz-new-11681" id="zz-newbtn-11681" type="button">Old</button>']), [], page);
  assert.deepEqual(parentOf11681(same), [], 'the button was there before with the same names, so its own names are its reach');
  const restyled = sel.select(rowHunk11681(['    <button id="zz-newbtn-11681" type="button"></button>']), [], page);
  assert.ok(parentOf11681(restyled).includes('render-titletrunc-9608'), 'CONTROL: a class added to it is a change the row can feel');
});

test('kosmos#11681: an element with no markup parent (a template in a function, or createElement) reads its whole hunk', () => {
  const page = ['function zzCard11681() {', '  return `<div class="d-talk-caprow">', '  <b class="zz-x-11681"></b>', '  <i class="zz-y-11681"></i>`;', '}', ''].join('\n');
  const hunk = ['diff --git a/web/index.html b/web/index.html', '--- a/web/index.html', '+++ b/web/index.html', '@@ -2,2 +2,3 @@',
    '   return `<div class="d-talk-caprow">', '   <b class="zz-x-11681"></b>', '+  <i class="zz-y-11681"></i>`;'].join('\n');
  assert.match((sel.select(hunk, [], page).get('render-titletrunc-9608') || []).join('; '), /(^|; )parent \(hunk\) d-talk-caprow\b/);
  assert.equal(sel.rowNames(page.split('\n'), 4), null, 'its parent is the function line, not markup');
  const made = ['@@ -1,1 +1,2 @@', ' const zzHost11681 = document.querySelector(".d-talk-caprow");', '+const zzB11681 = document.createElement("button");'].join('\n');
  assert.deepEqual([...sel.parentNames(made, ['const zzHost11681 = document.querySelector(".d-talk-caprow");', 'const zzB11681 = document.createElement("button");']).hunk], [],
    'a hunk naming its row only as a selector string gives no attribute or script name: a known gap, said in the header');
  const named = ['@@ -1,1 +1,2 @@', ' zzHost.className = "d-talk-caprow";', '+zzHost.append(document.createElement("button"));'].join('\n');
  assert.deepEqual([...sel.parentNames(named, ['zzHost.className = "d-talk-caprow";', 'zzHost.append(document.createElement("button"));']).hunk], ['d-talk-caprow']);
});

test('kosmos#11681: rowNames takes the parent tag and its siblings\' own tags, not what is nested inside them or the new element itself', () => {
  const lines = ['<div class="zz-row-11681" id="zz-rowid-11681">', '  <span class="zz-wrap-11681"><button class="zz-inner-11681"></button></span>',
    '  <div class="zz-kid-11681"', '       id="zz-kidid-11681">', '    <em class="zz-deep-11681"></em>', '  </div>', '  <b class="zz-new-11681"></b>', '</div>'];
  assert.deepEqual([...sel.rowNames(lines, 7)].sort(), ['zz-kid-11681', 'zz-kidid-11681', 'zz-row-11681', 'zz-rowid-11681', 'zz-wrap-11681'],
    'the new element\'s own name (zz-new-11681) is not its row: `selector` reads it');
});

test('kosmos#11681: main() says the new names no check asks for, and the checks their rows picked, on stderr only', () => {
  const head = '4af43260b9';
  needCommit(head); needCommit(`${head}~18`);   // the whole range, not only its head (a shallow clone has one, not the other)
  const base = execFileSync('git', ['rev-parse', `${head}~18`], { cwd: __dirname, encoding: 'utf8' }).trim();
  const r = require('node:child_process').spawnSync('node', [TOOL, base, head], { cwd: __dirname, encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^bc-pr-select: new ids or classes no check asks for: \S.*; checks only the parent route selected: .*\brender-(dm-chatfirst-718|titletrunc-9608|dm-sideways-3969|convmode-5624)\b/m,
    'if every name #11492 added is asked for by some check now, pick another replay for this arm');
  assert.doesNotMatch(r.stdout, /new ids or classes/, 'the stdout list stays one check per line');
});

test('kosmos#11681: an element whose text changed, or a name added by script, is reported only when it is really new', () => {
  const page = rowPage11681('zz-row-11681');
  const textOnly = sel.select(rowHunk11681(['    <button class="zz-new-11681" id="zz-newbtn-11681" type="button">Old</button>']), [], page);
  assert.equal(textOnly.unnamed, null, 'the removed line had both names, so nothing is new');
  const lines = ['const zzEl11681 = document.createElement("b");', 'zzEl11681.className = "zz-made-11681";', ''];
  const made = ['@@ -1,1 +1,2 @@', ' const zzEl11681 = document.createElement("b");', '+zzEl11681.className = "zz-made-11681";'].join('\n');
  assert.deepEqual(sel.introducedNames(made, lines), ['zz-made-11681'], 'a class set in script counts as introduced');
  assert.deepEqual(sel.introducedNames(made, [...lines, '<i class="zz-made-11681"></i>']), [], 'CONTROL: not when another line already has it');
});

test('kosmos#11681: two different multi-line tags in one hunk are not read as one element changed', () => {
  const page = ['<section class="dbox" id="zz-box-11681">', '  <div class="d-talk-caprow">', '    <button', '      class="zz-new-11681" type="button"></button>',
    '  </div>', '</section>', ''].join('\n');
  const hunk = (cls) => ['@@ -2,4 +2,4 @@', '   <div class="d-talk-caprow">', '-    <button', `-      class="${cls}" type="button"></button>`,
    '+    <button', '+      class="zz-new-11681" type="button"></button>', '   </div>'].join('\n');
  assert.ok(parentOf11681(sel.select(hunk('zz-old-11681'), [], page)).includes('render-titletrunc-9608'), 'a different button replaced: its row is read');
  assert.deepEqual(parentOf11681(sel.select(hunk('zz-new-11681'), [], page)), [], 'CONTROL: the same button, its whole tag unchanged');
});

test('kosmos#11681: a multi-line tag restyled on its class line reads its row, and one changed only in text does not', () => {
  const page = ['<section class="dbox" id="zz-box-11681">', '  <div class="d-talk-caprow">', '    <button', '      class="zz-new-11681" type="button">',
    '      Hi</button>', '  </div>', '</section>', ''].join('\n');
  const restyle = ['@@ -3,2 +3,2 @@', '     <button', '-      class="zz-old-11681" type="button">', '+      class="zz-new-11681" type="button">'].join('\n');
  assert.ok(parentOf11681(sel.select(restyle, [], page)).includes('render-titletrunc-9608'), 'its class changed on the second line: the row is read');
  const text = ['@@ -3,3 +3,3 @@', '     <button', '     class="zz-new-11681" type="button">', '-      Old</button>', '+      Hi</button>'].join('\n');
  assert.deepEqual(parentOf11681(sel.select(text, [], page)), [], 'CONTROL: only its text changed');
});

test('kosmos#11681: a tag longer than the diff context is found on the page, and a script line naming id is not an attribute', () => {
  const tag = ['    <button', '      type="button"', '      data-a="1"', '      data-b="2"', '      data-c="3"', '      class="zz-new-11681">'];
  const page = ['<section class="dbox" id="zz-box-11681">', '  <div class="d-talk-caprow">', ...tag, '      Hi</button>', '  </div>', '</section>', ''].join('\n');
  const restyle = ['@@ -6,3 +6,3 @@', '       data-b="2"', '       data-c="3"', '-      class="zz-old-11681">', '+      class="zz-new-11681">', '       Hi</button>'].join('\n');
  assert.ok(parentOf11681(sel.select(restyle, [], page)).includes('render-titletrunc-9608'), 'its opening line is 5 lines up, outside the hunk');
  const script = ['<div class="d-talk-caprow">', '  <b', '  x.id = "zz-s-11681";', ''].join('\n');
  assert.deepEqual([...sel.parentNames(['@@ -2,1 +2,2 @@', '   <b', '+  x.id = "zz-s-11681";'].join('\n'), script.split('\n')).row], [], 'CONTROL: x.id = in script is not an attribute');
});

test('kosmos#11681: a class built at run time gives no name, not a stub', () => {
  assert.deepEqual([...sel.attrNames('<b class="card-${t} zz-k-11681 a${b}c">')], ['zz-k-11681']);
});

test('kosmos#11681: a row of more than 20 names is a container, and only the parent\'s own names count', () => {
  const kids = Array.from({ length: 22 }, (_, i) => `  <b class="zz-kid${i}-11681"></b>`);
  const lines = ['<div class="d-talk-caprow">', ...kids, '  <i class="zz-new-11681"></i>', '</div>'];
  assert.deepEqual([...sel.rowNames(lines, 24)], ['d-talk-caprow'], 'a big row keeps only its parent');
  assert.equal(sel.rowNames(lines.slice(0, 5).concat(lines.slice(-2)), 6).size, 5, 'CONTROL: a small row keeps its siblings');
});

test('kosmos#11681: markup built mid-line in script falls back to the hunk, and a comment naming a tag does not', () => {
  const lines = ['function zz11681() {', '  let h = \'\';', '  h += \'<b class="d-talk-caprow">\';', '}'];
  const built = sel.parentNames(['@@ -2,1 +2,2 @@', "   let h = '';", '+  h += \'<b class="d-talk-caprow">\';'].join('\n'), lines);
  assert.ok(built.hunk.has('d-talk-caprow'), 'the hunk is read');
  const note = sel.parentNames(['@@ -2,1 +2,2 @@', "   let h = '';", '+  // like <b class="d-talk-caprow">'].join('\n'), lines);
  assert.equal(note.hunk.size, 0, 'CONTROL: a comment is not markup');
});
