'use strict';
/**
 * #4119: which browser checks does this page diff touch?
 *
 *   node tools/bc-pr-select.js <base> [head]   # one `<check>\t<why>` line per check
 *
 * The PR-time `browser-checks` job runs a FIXED allowlist (#2445). Twice on 2026-09-26 a page PR
 * passed it and broke a check outside it, found only at the cut: #3985 broke render-talk, #4095
 * broke render-fields. This names the checks a `web/index.html` diff reaches, so the PR job runs
 * them too. It diffs `<base>...<head>` (the merge base, as the #2518 gate does), web/index.html
 * only, and reads the changed (+/-) lines. The checks, gated.txt, tools/browser-checks.sh (for the
 * runnable labels) and tools/bc-surface-map.sh are used as they are in the working tree, so a replay
 * asks what TODAY's checks select. The page itself (its ids, function names and function bodies) is
 * read at `head`, so the diff's line numbers refer to the page they were written against; a head with
 * no page (the PR deleted or moved it) reads as an empty page.
 *
 * NOT DIFFED: test-support/ and tools/browser-checks.sh. The job fires on them, but a change there runs
 * the fixed allowlist only, as it did before #4119. server.js and web/sw.js run the list below; no
 * other web/ file starts the job.
 *
 * kosmos#10327: a change to server.js or web/sw.js (or to the list itself) selects every check named in
 * docs/browser-checks/server-reads.txt, reason `server <file>`. Those files are not diffed by line: no rule connects
 * a line of them to a check, so the list is kept by hand, and its header says how a check earns a place. A name on
 * it that cannot run is an error (exit 2), never a silent drop.
 *
 * EIGHT WAYS A CHECK IS SELECTED, each printed as its reason (`server` is described above, `parent` below the
 * other six):
 *   `changed`  the PR edits the check's own file, a `lib-*.js` helper the check requires, or
 *              another file under docs/browser-checks/ (a fixture) whose name the check's source uses.
 *   `surface`  its `// Browser-check-surface:` tokens (#2518), through
 *              `tools/bc-surface-map.sh covering`. Reused, not reimplemented, so the two cannot drift.
 *   `selector` an id or class the check's own source asks the page for appears whole-token in a
 *              changed line: a `#id` / `.class` in a query call or in any selector-shaped string
 *              (so a selector held in a constant counts), or a bare string that is an id the page
 *              has. The changed lines must also USE it as a selector, not just as a word: in a
 *              class/id/for/aria attribute value, after `.` or `#`, or inside a quoted string shaped
 *              like a class list ('stale', 'checked stamp stale'). A class named like a word (.you)
 *              was otherwise selected by every copy change using the word (#4190). This reaches the
 *              checks with no annotation. It selected render-talk for #3985 through `.msg-t` and
 *              `.mwhen`; the surface map selected nothing there.
 *   `name`     a page function or constant the check calls or reads (camelCase or UPPER_SNAKE,
 *              defined in the page) appears in a changed line. Some checks drive the page's own
 *              functions and touch no element (render-connect-skip reads frClaudeInstallNeeded).
 *   `function` the check declares `// Browser-check-functions: name ...` (first lines only) and a
 *              changed line falls INSIDE one of those page functions' bodies, or the function is gone
 *              from the page, or its end cannot be found, or it is declared twice; in those cases it
 *              selects on every page diff. #3828 changed only the body of asbAvatar(); its lines
 *              never name it, and render-assistant-hosted-3660 never calls it (it sees the bubble's
 *              image), so no rule
 *              above could connect them and the 0.6.95 cut found it. Opt-in on purpose: matching
 *              every function body a check calls would select on most page diffs (openDetail's body
 *              changed in 23 commits in two weeks), and one escape asked only for this (Liu Kang, #4119).
 *   `page`     the check declares `// Browser-check-scope: page`: it sweeps the whole page (every
 *              field, every piece of text) rather than named elements, so it runs on ANY page
 *              change. render-fields is the case: #4095 broke it through `#tsk-by`, which
 *              render-fields never names and no selector could ever connect to it.
 *   `parent`   kosmos#11681: an added line opens a NEW element (no removed line in its hunk opens the same tag
 *              with the same ids and classes), and the check asks for the row it lands in: the parent element's
 *              ids and classes, and those of the other elements at the new element's own indentation inside the parent
 *              (its siblings, when the page is indented by nesting), by its own selectors or its
 *              Browser-check-surface tokens. The parent is the nearest line above with less indentation, read
 *              from the head page. #11492 put a button with new names into the chat header row, and the four
 *              checks that measure the row were selected by nothing. `parent (hunk)`: the element's parent is not
 *              markup (a template in a function) or it is built by createElement, so the names come from the
 *              whole hunk (its removed lines too): id and class attributes, and .id / .className / classList /
 *              setAttribute calls. NOT CAUGHT: a row named in the hunk only as a selector string
 *              (querySelector('.row')); markup whose indentation does not follow its nesting; attributes after a
 *              `>` inside a tag (in a value or a ${a > b}), since a tag is read to its first `>`; an attribute in
 *              escaped quotes (class=\"a\" inside a JS string) or holding nested quotes (class="${on ? "a" : ""}"),
 *              any classList.add argument after the first, and a className set in backticks; and an element
 *              moved within one hunk, or a second copy of one, since one removed line with the same tag and names
 *              marks them all as changed; an element REMOVED from a row (only added and changed ones are read);
 *              and an attribute line whose tag opens more than 10 lines up or past a `>`. A row of more than
 *              20 names is read as a container: only the parent's own names count, which still selects every
 *              check naming that container (an element added straight into section#panel-detail selects 93,
 *              88 by `parent panel-detail` alone; before the cap it was 149). An
 *              element whose parent cannot be found (more than 400 lines up, at column 0, or under a tag whose own
 *              continuation lines are indented less than its children) falls back to `parent (hunk)` too. A diff
 *              that gives the page an id or class no other line gives as an id or class, and no check's selectors
 *              or surface tokens name, prints one stderr line
 *              naming them and the checks the parent route alone selected for the whole diff (not per name), so it
 *              is visible in the log.
 *
 * 🔑 NOT browser-checks-selectors.test.js's idsAskedFor, on purpose. That reads ids only and
 * skips lines asserting an id is ABSENT. #3985 reached render-talk through CLASSES alone, so an
 * id-only reader would have missed the case this exists for; and a change can break an absence
 * assertion as easily as a presence one.
 *
 * ⚠️ `selector` and `name` ARE HEURISTICS, and they err in both directions. A selector assembled
 * at run time from fragments that are not themselves selector-shaped is invisible, so a check can
 * still be missed; so is a class added in a quoted string that also carries punctuation, since a
 * string like that reads as copy. A common class (`.msg`) selects checks the change cannot really affect, which
 * costs PR time but never gives a wrong verdict. The fixed allowlist and the cut's full 3b are
 * unchanged. browser-checks-pr-select-4119.test.js fails if a runnable check is reachable by none
 * of these routes, so a new check cannot silently fall outside them.
 *
 * Only checks the driver can run are named: `docs/browser-checks/gated.txt` plus the labels
 * tools/browser-checks.sh runs by name. Naming anything else would make the driver's never-ran
 * guard fail the job. Exit 0 with an empty list is a real answer (nothing touched); a git error
 * exits 2, and so does a page diff when any check's Browser-check-functions line holds a word that is
 * not a function name (kosmos#9607), naming every such check. Without a page diff the headers are not
 * read here; browser-checks-pr-select-4119.test.js reads them on every PR.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const CHECKS = path.join(REPO, 'docs', 'browser-checks');
const PAGE_FILE = path.join(REPO, 'web', 'index.html');

// A string argument to a DOM query, and the #id / .class tokens inside it. The action verbs
// (click, fill, check, type, ...) count only as a METHOD call (`page.click(`, `loc.fill(`):
// checks define their own bare `check('...')` assertion helper, and its prose message is not a
// selector (`check('...and that sweep')` once read as the class `.and`).
const QUERY = /(?:(?<![\w$])(?:querySelector(?:All)?|\$\$?|\$eval|\$\$eval|locator|waitForSelector|getElementById|closest|matches)|\.(?:click|dblclick|fill|hover|isVisible|isHidden|textContent|innerText|getAttribute|dispatchEvent|press|type|check|uncheck|selectOption|focus))\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const TOKEN = /[#.]([A-Za-z][\w-]*)/g;
const BY_ID = /(?<![\w$])getElementById\(\s*['"`]([A-Za-z][\w-]*)['"`]/g;
// Any single-line string literal, and a `#id` / `.class` in selector position inside one.
const STRING = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const IN_SELECTOR = /(?:^|[\s,>+~(\[])[#.]([A-Za-z][\w-]*)/g;
// Read from the first lines only, as the README says: a quoted example deep in a file must not
// make that check run on every page change.
const PAGE_SCOPE = /^\s*\/\/\s*browser-check-scope:\s*page(\s|$)/im;
const isPageScoped = (src) => PAGE_SCOPE.test(src.split('\n').slice(0, 5).join('\n'));
// The page functions a check depends on without naming them (#4119, `function` above), from its first lines only.
const FUNCTIONS = /^\s*\/\/\s*browser-check-functions:[ \t]*(.*)$/im;   // [ \t]*: an empty line must not read the next one
/* kosmos#9607: a word that is not a function name is an ERROR, never dropped. Dropping it silently was how seven checks
   written `a, b, c` registered only their last name, so an edit to the others never selected them. */
function declaredFunctions(src) {
  const m = FUNCTIONS.exec(src.split('\n').slice(0, 5).join('\n'));
  if (!m) return [];
  const words = m[1].trim().split(/\s+/).filter(Boolean);   // filter: an empty line splits to ['']
  const bad = words.filter((n) => !/^[A-Za-z_$][\w$]*$/.test(n));
  if (bad.length) {
    throw new Error(`its Browser-check-functions line has ${bad.map((b) => JSON.stringify(b)).join(', ')}, which `
      + `${bad.length === 1 ? 'is not a function name' : 'are not function names'}: write function names separated by spaces`);
  }
  return words;
}

/* A page function's body as 1-based [first, last] lines: the declaration, to the first later line that is
   the declaration's own indentation followed by `}` (then optionally `;` and a `//` comment). A function
   whose braces open and close on its declaration line is that one line. null when the page does not
   declare it; 'unclosed' when no such closing line comes before the next declaration at that indentation;
   'duplicate' when more than one line declares it, nested declarations included, and so is a line in a string
   or block comment that starts like a declaration (the last top-level one is live, and a check cannot say
   which body it depends on; the fix is a unique name). It reads indentation, not syntax: a `}` at the
   declaration's indentation inside a multi-line string or template literal ends the body early (the plan's
   weakest part; browser-checks-pr-select-4119.test.js checks each declared body's braces balance). */
function functionRange(page, name) {
  const lines = page.split('\n');
  const decl = new RegExp(`^(\\s*)(?:async\\s+)?function\\s+${name.replace(/\$/g, '\\$')}\\s*\\(`);
  if (lines.filter((l) => decl.test(l)).length > 1) return 'duplicate';
  for (let i = 0; i < lines.length; i += 1) {
    const m = decl.exec(lines[i]);
    if (!m) continue;
    // Braces inside a string or after `//` do not open or close the body, so they are removed before counting.
    // A line is one function only if its braces balance, it ends with `}` (or `};`), and stripping left no quote unpaired:
    // `function f(a = {})` with its body on the next line balances but is not one, and a regex literal holding
    // a quote leaves one unpaired, so both fall through to the multi-line scan.
    const code = lines[i].replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""').replace(/\/\/.*$/, '');
    const opens = (code.match(/\{/g) || []).length;
    if (opens > 0 && opens === (code.match(/\}/g) || []).length && /\}\s*;?\s*$/.test(code)
      && !/['"`]/.test(code.replace(/""/g, ''))) return [i + 1, i + 1];
    const close = new RegExp(`^${m[1]}\\}\\s*;?\\s*(//.*)?$`);
    // Another declaration at this indentation first means this one's closer was missed: stop there, rather
    // than run on to that function's own `}` and claim its body too.
    const next = new RegExp(`^${m[1]}(?:async\\s+)?function\\s+[A-Za-z_$][\\w$]*\\s*\\(`);
    for (let j = i + 1; j < lines.length; j += 1) {
      if (close.test(lines[j])) return [i + 1, j + 1];
      if (next.test(lines[j])) return 'unclosed';
    }
    return 'unclosed';
  }
  return null;
}

/* The head-side line numbers a diff changes in web/index.html: each added line, and for a removed line the
   head line it was removed before. Only hunks count, and (unlike changedLines) only the page's: a hunk under
   another file's `+++` header is skipped. A hunk whose new side is empty (`+N,0`, as -U0 writes a pure
   deletion) sits AFTER head line N. */
function touchedLines(diff) {
  return pageHunks(diff).flatMap((h) => h.filter((l) => l.kind !== ' ').map((l) => l.n));
}

/* kosmos#11681: the same walk as touchedLines, kept per hunk and with every line: { kind: '+' | '-' | ' ', text (the
   line without its prefix), n (the head line: an added or context line's own, a removed line's the one it sat
   before) }. Only the page's hunks. */
function pageHunks(diff) {
  const hunks = [];
  let cur = null;
  let next = null;
  let inPage = true;   // a diff with no file headers (a hand-built one) is taken as the page's
  let afterMinus = false;
  let inHunk = false;   // file headers are read only between hunks, never from a hunk's own +/- lines
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) { next = null; cur = null; inPage = true; afterMinus = false; inHunk = false; continue; }
    if (!inHunk && afterMinus && l.startsWith('+++ ')) { inPage = /^(b\/)?web\/index\.html$/.test(l.slice(4)); afterMinus = false; continue; }
    afterMinus = !inHunk && l.startsWith('--- ');
    if (afterMinus) continue;
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (h) {
      inHunk = true;
      next = inPage ? Number(h[1]) + (h[2] === '0' ? 1 : 0) : null;
      cur = next === null ? null : [];
      if (cur) hunks.push(cur);
      continue;
    }
    if (next === null) continue;
    if (l[0] === '+') { cur.push({ kind: '+', text: l.slice(1), n: next }); next += 1; }
    else if (l[0] === '-') cur.push({ kind: '-', text: l.slice(1), n: next });
    else if (l[0] === ' ') { cur.push({ kind: ' ', text: l.slice(1), n: next }); next += 1; }
  }
  return hunks;
}

/* kosmos#11681 (Baron's call, 12-21): an element added to a row reshapes the row, and the checks that measure the row
   name the row and its other members, not the new element. #11492 put a button with new names (d-mute, mutebtn)
   into the chat header row; four checks measure that row, none was selected, and main went red. So each added line
   that opens an element selects the checks that ask for its ROW: its parent element's ids and classes, and those of
   the elements at its own indentation inside the parent (its siblings, where the page is indented by nesting).
   The parent is read from the HEAD page by indentation (the nearest line above with less), never from the diff, so
   a hunk cut anywhere still finds it. One level only: climbing to the panel would select every check that names a
   big container on any change inside it.
   When the line's parent is not markup (a template literal inside a function, as card() is) or the line builds an
   element in script (createElement), there is no row to read, and the names come from the whole hunk instead. */
const ELEMENT_LINE = /^\s*<([A-Za-z][\w-]*)(?=[\s>/]|$)/;
// A quoted id or class attribute, as markup writes it (not `x.id = 'a'` or `const id = 5` in script).
const ATTR_LINE = /(?<![\w.$-])(?:id|class)\s*=\s*["']/;
// A tag with an id or class after other text on the line, as script that builds markup writes it.
const MID_TAG = /\S.*<[A-Za-z][\w-]*\s[^>]*(?<![\w.$-])(?:id|class)\s*=/;
const PARENT_REACH = 400;   // lines searched above an element for its parent; past that it reads as script
const ROW_REACH = 3000;     // lines read below the parent for its children; a row is never near this long
// A row with more names than this is a container, not a row (section#panel-detail's children give 58): only the
// parent's own names count there, as an element added straight into the panel would otherwise select 149 checks.
const ROW_MAX_NAMES = 20;
const indentOf = (l) => l.length - l.trimStart().length;

/* The ids and classes a piece of markup gives itself: id="x" and class="a b", with ${...} taken out of a template. */
function attrNames(text) {
  const out = new Set();
  for (const m of text.matchAll(/(?<![\w-])(id|class)\s*=\s*(["'])((?:(?!\2).)*)\2/g)) {
    // A word with a ${...} inside or against it is built at run time: no name, rather than a stub (`card-`).
    const v = m[3].replace(/\$\{[^}]*\}/g, '\u0000');
    for (const w of (m[1] === 'id' ? [v.trim()] : v.split(/\s+/))) if (/^[A-Za-z][\w-]*$/.test(w)) out.add(w);
  }
  return out;
}

/* The ids and classes script gives an element: .id = 'x', .className = 'a b', classList.add/toggle('x'),
   setAttribute('id' | 'class', '...'). */
function scriptNames(text) {
  const out = new Set();
  const words = (v) => v.split(/\s+/).filter((w) => /^[A-Za-z][\w-]*$/.test(w));
  for (const m of text.matchAll(/\.(?:id|className)\s*=\s*(["'])([^"'\n]*)\1/g)) for (const w of words(m[2])) out.add(w);
  for (const m of text.matchAll(/classList\.(?:add|toggle)\(\s*(["'])([\w-]+)\1/g)) out.add(m[2]);
  for (const m of text.matchAll(/setAttribute\(\s*(["'])(?:id|class)\1\s*,\s*(["'])([^"'\n]*)\2/g)) for (const w of words(m[3])) out.add(w);
  return out;
}

/* An opening tag's own text, to its first `>`: its line and, when the tag runs on, the lines after it (at most 10).
   Only the tag itself, so an element written on the same line inside it (the crumb's button, inside its span) does
   not lend the row its names. */
function tagText(lines, i) {
  let t = lines[i];
  for (let j = i + 1; j < lines.length && j < i + 10 && !/>/.test(t); j += 1) t += `\n${lines[j]}`;
  const end = t.indexOf('>');
  return end < 0 ? t : t.slice(0, end + 1);
}

/* The names of the row the element on head line n sits in, not counting that element's own (which `selector` already
   reads), or only the parent's own when the row has more than ROW_MAX_NAMES, or null when its parent is not markup. */
function rowNames(lines, n) {
  const own = indentOf(lines[n - 1]);
  let p = -1;
  for (let i = n - 2; i >= 0 && i >= n - 1 - PARENT_REACH; i -= 1) {
    if (lines[i].trim() === '') continue;
    if (indentOf(lines[i]) < own) { p = i; break; }
  }
  if (p < 0 || !ELEMENT_LINE.test(lines[p])) return null;
  const parentOwn = attrNames(tagText(lines, p));
  const out = new Set(parentOwn);
  const top = indentOf(lines[p]);
  for (let i = p + 1; i < lines.length && i <= p + ROW_REACH; i += 1) {
    if (lines[i].trim() === '') continue;
    const d = indentOf(lines[i]);
    if (d <= top) break;
    if (i === n - 1 || d !== own || !ELEMENT_LINE.test(lines[i])) continue;
    for (const w of attrNames(tagText(lines, i))) out.add(w);
  }
  return out.size > ROW_MAX_NAMES ? parentOwn : out;
}

/* Every name an added element's row gives (`row`), and every name taken from a whole hunk because an added element
   there has no row to read (`hunk`). */
function parentNames(diff, lines) {
  const row = new Set();
  const hunk = new Set();
  // A NEW element only: an added line that opens the same tag with the same ids and classes as a removed line of its
  // hunk is that element changed, and its own names, which the `selector` route already reads, reach the checks
  // that measure it. #11492 changed card()'s name line that way; read as new, it added 54 checks to the run.
  // The whole opening tag, across lines of the same side of the hunk, so two different multi-line tags are not
  // read as one (their first lines can both be a bare `<button`).
  const sig = (side, k) => {
    const m = ELEMENT_LINE.exec(side[k]);
    return m ? `${m[1].toLowerCase()} ${[...attrNames(tagText(side, k))].sort().join(' ')}` : null;
  };
  const made = (t) => { const m = /(?<![\w$])createElement\s*\(\s*(["'`])([\w-]+)\1/.exec(t); return m ? m[2].toLowerCase() : null; };
  for (const h of pageHunks(diff)) {
    let fallback = false;
    const minus = h.filter((l) => l.kind !== '+').map((l) => l.text);   // the removed side, context included
    const plus = h.filter((l) => l.kind !== '-');                        // the added side
    const plusText = plus.map((l) => l.text);
    const gone = new Set();
    h.filter((l) => l.kind !== '+').forEach((l, k) => {
      if (l.kind !== '-') return;
      for (const g of [sig(minus, k), made(l.text) && `made ${made(l.text)}`]) if (g) gone.add(g);
    });
    // An attribute line that changed is matched by its names against the hunk's removed attribute lines.
    const attrSig = (t) => `attr ${[...attrNames(t)].sort().join(' ')}`;
    for (const l of h) {
      if (l.kind === '-' && !ELEMENT_LINE.test(l.text) && ATTR_LINE.test(l.text)) gone.add(attrSig(l.text));
    }
    const read = new Set();   // head lines of the tags already handled
    const readRow = (n) => {
      if (read.has(n)) return;
      read.add(n);
      const r = n >= 1 && n <= lines.length ? rowNames(lines, n) : null;
      if (r) for (const w of r) row.add(w); else fallback = true;
    };
    for (const [k, l] of plus.entries()) {
      if (l.kind !== '+') continue;
      if (ELEMENT_LINE.test(l.text)) {
        if (!gone.has(sig(plusText, k))) readRow(l.n);
      } else if (MID_TAG.test(l.text) && !/^\s*(?:\/\/|\/?\*|<!--)/.test(l.text)) {
        // Markup built mid-line in script (`h += '<button class="x">'`) has no row on the page: the hunk is read.
        fallback = true;
      } else if (ATTR_LINE.test(l.text)) {
        // A quoted id or class on a line inside a tag that opens above it (a multi-line tag restyled on its class
        // line) is that tag changing. The opening line is found on the HEAD page, up to 10 lines up with no `>`
        // between, so a tag longer than the diff's context is still found.
        if (gone.has(attrSig(l.text))) continue;
        for (let j = l.n - 2; j >= 0 && j >= l.n - 11 && !/>/.test(lines[j]); j -= 1) {
          if (ELEMENT_LINE.test(lines[j])) { readRow(j + 1); break; }
        }
      } else if (/(?<![\w$])createElement\s*\(/.test(l.text) && !gone.has(`made ${made(l.text)}`)) fallback = true;
    }
    if (fallback) for (const l of h) for (const w of [...attrNames(l.text), ...scriptNames(l.text)]) hunk.add(w);
  }
  return { row, hunk };
}

/* A check's `// Browser-check-surface:` tokens, read as tools/lib/browser-check-surface-lib.sh's bc_surface_tokens_of
   reads them: the first such line anywhere in the file, the key in any case. */
function surfaceTokens(src) {
  const m = /^[^\S\n]*\/\/[^\S\n]*browser-check-surface:[^\S\n]*(.*)$/im.exec(src);   // [[:space:]] on one line
  return new Set(m ? m[1].trim().split(/\s+/).filter(Boolean) : []);
}

/* The ids and classes the diff's added lines give the page (as attributes, or in script as parentNames' hunk fallback
   reads them) that no other line gives as an id or class (a CSS rule or a selector string does not
   count): not another line of the head page, and not a line the diff removed, so an element
   whose text or position changed is not reported as new. */
function introducedNames(diff, lines) {
  const added = new Set();
  const mine = new Set();
  const before = new Set();
  const namesIn = (t) => [...attrNames(t), ...scriptNames(t)];
  for (const h of pageHunks(diff)) {
    for (const l of h) {
      if (l.kind === '+') { added.add(l.n); for (const w of namesIn(l.text)) mine.add(w); }
      else if (l.kind === '-') for (const w of namesIn(l.text)) before.add(w);
    }
  }
  if (!mine.size) return [];
  const elsewhere = new Set(before);
  lines.forEach((l, i) => {
    if (!added.has(i + 1) && /(?:id|class|className)\s*=|classList|setAttribute/.test(l)) for (const w of namesIn(l)) elsewhere.add(w);
  });
  return [...mine].filter((w) => !elsewhere.has(w)).sort();
}

/* Checks that are red on the runner for a reason that is not the PR's, per the nightly card
   (#3973). Selecting one would turn every page PR that touches it red for someone else's defect,
   so it is left out and printed as left out, unless the PR edits the check itself: a fix to it
   has to be able to show green. Each entry names why; remove it when the nightly shows it green. */
const KNOWN_RED = {
  'render-provider-combobox-1040': '#3973: red on the macos-latest runner, unexplained, passes on a dev Mac',
};

// camelCase or UPPER_SNAKE only: a plain word (`open`, `close`, `build`) is also a page function,
// and matching it would select checks on every diff that says it.
const distinctive = (n) => /^[a-z][a-z0-9]*[A-Z]\w*$/.test(n) || /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/.test(n);

/* Comments out, as browser-checks-selectors.test.js does it: a comment quoting an old id is not a
   selector, and an apostrophe in one ("don't") pairs with the next quote and misreads every string
   after it. */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/^([^'"`\n]*)\/\/.*$/gm, '$1');
}

/* What the page defines: its ids, and its distinctive function and constant names. `extra` is the
   diff's changed text, so an id or function the PR RENAMES or REMOVES still counts: it is no
   longer on the page, and it is exactly what a check asking for it will break on. */
function pageIndex(page, extra = '') {
  const both = `${page}\n${extra}`;
  const ids = new Set([...both.matchAll(/\bid=["']([A-Za-z][\w-]*)["']/g)].map((m) => m[1]));
  const names = new Set();
  for (const m of both.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)) if (distinctive(m[1])) names.add(m[1]);
  for (const m of both.matchAll(/^[+-]?\s*(?:let|var|const)\s+([A-Za-z_][\w]*)\s*=/gm)) if (distinctive(m[1])) names.add(m[1]);
  return { ids, names };
}

function selectorsOf(src, index = { ids: new Set() }) {
  const code = stripComments(src);
  const out = new Set();
  for (const m of code.matchAll(QUERY)) for (const t of m[2].replace(/\$\{[^}]*\}/g, ' ').matchAll(TOKEN)) out.add(t[1]);
  for (const m of code.matchAll(BY_ID)) out.add(m[1]);
  for (const m of code.matchAll(STRING)) {
    const s = m[1] === '`' ? m[2].replace(/\$\{[^}]*\}/g, ' ') : m[2];
    if (/^[A-Za-z][\w-]*$/.test(s)) { if (index.ids.has(s)) out.add(s); continue; }
    if (/[/\\]/.test(s)) continue; // a path or URL, not a selector
    for (const t of s.matchAll(IN_SELECTOR)) out.add(t[1]);
  }
  return out;
}

function namesOf(src, index = { names: new Set() }) {
  const out = new Set();
  for (const m of stripComments(src).matchAll(/\b([A-Za-z_$][\w$]{3,})\b/g)) if (index.names.has(m[1])) out.add(m[1]);
  return out;
}

// Whole-token, the same boundary as the #2518 gate (bc_surface_token_hits): a token is not
// matched inside a longer id, so `tsk` does not hit `tsk-by`.
function hits(token, text) {
  const esc = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_-])${esc}([^A-Za-z0-9_-]|$)`, 'm').test(text);
}

/* A selector token counts only where the changed lines use it as a selector (#4119 follow-up,
   Johnny Cage on #4190): in a class/id/for/aria attribute value, after . or #, or as a whole
   quoted string (classList.toggle('on')). Matched anywhere, a class named like a word (.you,
   .note) was selected by every copy change that used the word. */
/* The most classes one class-list string may hold and still count (the page's longest is 4,
   class="acard attn notrunning needstrust"). A longer quoted run of words is a phrase of copy. */
const CLASS_LIST_MAX_WORDS = 5;

function usedAsSelector(token, text) {
  const e = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const W = '(?<![A-Za-z0-9_-])' + e + '(?![A-Za-z0-9_-])';
  // An HTML attribute that names elements: class="a you b", id="you", for=, aria-*=.
  if (new RegExp(`(?<![\\w-])(?:class|id|for|aria-controls|aria-labelledby|aria-describedby)\\s*=\\s*(["'])(?:(?!\\1).)*${W}`, 'm').test(text)) return true;
  // A CSS or query selector: .you, #you. (Also fires on obj.you and "...you": over-selection, the safe side.)
  if (new RegExp(`[.#]${W}`, 'm').test(text)) return true;
  // A quoted string shaped like a class list, the token whole inside it: 'you', ' stale', 'checked stamp
  // stale', "conn " + ..., setAttribute("class", "a you"). Only letters, digits, _, - and spaces or tabs
  // (never a newline, so a quote cannot pair with one lines later), and at most CLASS_LIST_MAX_WORDS
  // words: "Thank you, you are in." and "you can still add the project" are copy, not class lists.
  const whole = new RegExp(W);
  for (const m of text.matchAll(/(["'`])([A-Za-z0-9_ \t-]*)\1/g)) {
    const words = m[2].trim().split(/[ \t]+/).filter(Boolean);
    if (words.length && words.length <= CLASS_LIST_MAX_WORDS && whole.test(m[2])) return true;
  }
  return false;
}

function git(args) {
  return execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/* The +/- lines inside hunks. Parsed by position, not by prefix: a removed line that itself
   begins `-- ` reads as `--- ` and would be dropped by a prefix rule. */
function changedLines(diff) {
  const out = [];
  let inHunk = false;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) { inHunk = false; continue; }
    if (l.startsWith('@@')) { inHunk = true; continue; }
    if (inHunk && (l[0] === '+' || l[0] === '-')) out.push(l);
  }
  return out.join('\n');
}

function runnable() {
  const names = new Set();
  const gated = fs.readFileSync(path.join(CHECKS, 'gated.txt'), 'utf8');
  for (const l of gated.split('\n')) { const n = l.trim(); if (n && !n.startsWith('#')) names.add(n); }
  const driver = fs.readFileSync(path.join(REPO, 'tools', 'browser-checks.sh'), 'utf8');
  for (const m of driver.matchAll(/run_one\s+"([\w-]+)"/g)) names.add(m[1]);
  return names;
}

/* A shared helper (`lib-*.js`) is not a check, so `changed` cannot name it; every check that
   requires it is what a change to it can break. */
function requirersOf(lib) {
  const re = new RegExp(`require\\(\\s*['"\`](?:\\./)?${lib.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\.js)?['"\`]\\s*\\)`);
  return fs.readdirSync(CHECKS).filter((f) => f.endsWith('.js') && re.test(fs.readFileSync(path.join(CHECKS, f), 'utf8')))
    .map((f) => f.slice(0, -3));
}

/* A changed file under docs/browser-checks/ that is not a check (a fixture) can break every check
   that loads it; those are the checks whose source names it. */
function referrersOf(rel) {
  if (/\.md$/.test(rel) || rel === 'gated.txt' || rel === 'server-reads.txt') return []; // docs and the run lists, not fixtures
  const base = path.basename(rel);
  return fs.readdirSync(CHECKS)
    .filter((f) => f.endsWith('.js') && f !== rel && stripComments(fs.readFileSync(path.join(CHECKS, f), 'utf8')).includes(base))
    .map((f) => f.slice(0, -3));
}

/* A top-level helper that is not a check and not a `lib-*` (thread-server.js, which the driver
   starts for render-thread): the checks whose code, comments stripped, names it whole-token. */
function namersOf(name) {
  const re = new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
  return fs.readdirSync(CHECKS)
    .filter((f) => f.endsWith('.js') && f !== `${name}.js` && re.test(stripComments(fs.readFileSync(path.join(CHECKS, f), 'utf8'))))
    .map((f) => f.slice(0, -3));
}

const SERVER_FILES = ['server.js', 'web/sw.js'];
const SERVER_LIST = path.join(CHECKS, 'server-reads.txt');

/* A missing or unreadable list is an error, never an empty list: an empty one would drop every check and stay green. */
function readServerList(file = SERVER_LIST) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { throw new Error(`server-reads.txt could not be read (${file}): ${e.code || e.message}`); }
}

/* kosmos#10327: the names in server-reads.txt, comments and blank lines out. A name the driver cannot run throws
   (main() exits 2), because add() below drops a name it cannot run without a word, which here would read as
   "this check ran" when it never could. */
function serverReads(text = readServerList(), can = runnable()) {
  const names = text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  const bad = names.filter((n) => !/^[\w-]+$/.test(n) || !can.has(n));
  if (bad.length) throw new Error(`server-reads.txt names ${bad.join(', ')}, which the driver cannot run`);
  const twice = names.filter((n, i) => names.indexOf(n) !== i);
  if (twice.length) throw new Error(`server-reads.txt names ${[...new Set(twice)].join(', ')} more than once`);
  return names;
}

function select(diff, changedChecks = [], page = null, serverChanged = []) {
  const text = changedLines(diff);
  const can = runnable();
  const why = new Map();
  // A name reaches the workflow's shell unquoted, so only a plain check name is ever emitted.
  const add = (name, reason) => {
    if (!/^[\w-]+$/.test(name) || !can.has(name)) return false;
    if (!why.has(name)) why.set(name, []);
    why.get(name).push(reason);
    return true;
  };
  for (const n of changedChecks) {
    if (/[./]/.test(n)) for (const r of referrersOf(n)) add(r, `changed ${n}`);
    else if (/^lib-/.test(n)) for (const r of requirersOf(n)) add(r, `changed ${n}`);
    else if (can.has(n)) add(n, 'changed');
    else for (const r of new Set([...requirersOf(n), ...namersOf(n)])) add(r, `changed ${n}`);
  }
  const unnamed = text ? selectByPage(diff, text, add, page === null ? fs.readFileSync(PAGE_FILE, 'utf8') : page) : null;
  const servers = [...serverChanged, ...(changedChecks.includes('server-reads.txt') ? ['docs/browser-checks/server-reads.txt'] : [])];
  if (servers.length) for (const n of serverReads(undefined, can)) for (const f of servers) add(n, `server ${f}`);
  const skipped = new Map();
  for (const [n, reason] of Object.entries(KNOWN_RED)) {
    if (why.has(n) && !why.get(n).includes('changed')) { skipped.set(n, `${why.get(n).join('; ')} -- LEFT OUT, known red: ${reason}`); why.delete(n); }
  }
  why.skipped = skipped;
  // kosmos#11681: names the PR introduces that no check asks for, and, for the whole diff, the checks only the parent
  // route selected (after the known-red removal above, so a check left out is not named). null when nothing is
  // unnamed.
  const rowOnly = (n) => why.has(n) && why.get(n).every((r) => r.startsWith('parent'));
  why.unnamed = unnamed && unnamed.names.length ? { names: unnamed.names, byParent: unnamed.byParent.filter(rowOnly) } : null;
  return why;
}

function selectByPage(diff, text, add, page) {
  const covering = execFileSync('bash', [path.join(REPO, 'tools', 'bc-surface-map.sh'), 'covering', CHECKS], {
    cwd: REPO, input: diff, encoding: 'utf8',
  });
  for (const l of covering.split('\n')) if (l.trim()) add(l.trim().replace(/\.js$/, ''), 'surface');

  const index = pageIndex(page, text);
  const touched = touchedLines(diff);
  const lines = page.split('\n');
  const family = parentNames(diff, lines);   // kosmos#11681
  const named = new Set();                   // every name some check asks for, for the unnamed line
  const byParent = [];
  const badHeaders = [];   // kosmos#9607: every bad header in one run, not one per CI round
  for (const f of fs.readdirSync(CHECKS).filter((x) => x.endsWith('.js')).sort()) {
    const name = f.slice(0, -3);
    const src = fs.readFileSync(path.join(CHECKS, f), 'utf8');
    if (isPageScoped(src)) add(name, 'page');
    let declared = [];
    try { declared = declaredFunctions(src); } catch (e) { badHeaders.push(`${f}: ${e.message}`); }
    for (const fn of declared) {
      const r = functionRange(page, fn);
      if (!r) add(name, `function ${fn} (not on the page)`);
      else if (r === 'unclosed') add(name, `function ${fn} (its end was not found)`);
      else if (r === 'duplicate') add(name, `function ${fn} (declared more than once on the page)`);
      else if (touched.some((n) => n >= r[0] && n <= r[1])) add(name, `function ${fn}`);
    }
    const asked = selectorsOf(src, index);
    const sel = [...asked].filter((t) => hits(t, text) && usedAsSelector(t, text)).sort();
    if (sel.length) add(name, `selector ${sel.join(' ')}`);
    const nm = [...namesOf(src, index)].filter((t) => hits(t, text)).sort();
    if (nm.length) add(name, `name ${nm.join(' ')}`);
    // kosmos#11681: the row an added element lands in, by the check's own selectors or its surface tokens.
    const tokens = new Set([...asked, ...surfaceTokens(src)]);
    for (const t of tokens) named.add(t);
    const row = [...family.row].filter((t) => tokens.has(t)).sort();
    const hunk = [...family.hunk].filter((t) => tokens.has(t) && !family.row.has(t)).sort();
    let picked = false;
    if (row.length) picked = add(name, `parent ${row.join(' ')}`) || picked;
    if (hunk.length) picked = add(name, `parent (hunk) ${hunk.join(' ')}`) || picked;
    if (picked) byParent.push(name);
  }
  if (badHeaders.length) throw new Error(badHeaders.join('; '));   // main exits 2
  return { names: introducedNames(diff, lines).filter((w) => !named.has(w)), byParent };
}

/* The page as of `head`, or '' when head has no web/index.html (the PR deleted or moved it): every declaring
   check then selects. ls-tree answers an empty listing (exit 0) for a path head does not have, and throws for
   anything else (a bad ref, a broken repository), so only a genuinely absent page reads as empty. */
function pageAt(head) {
  return git(['ls-tree', head, '--', 'web/index.html']).trim() === '' ? '' : git(['show', `${head}:web/index.html`]);
}

function main(argv) {
  const [base, head = 'HEAD'] = argv;
  if (!base) {
    process.stderr.write('usage: node tools/bc-pr-select.js <base> [head]\n');
    return 2;
  }
  let diff;
  let changedChecks;
  let why;
  try {
    // Prefixes pinned: a diff.noprefix or diff.dstPrefix setting would change the `+++` header touchedLines reads.
    diff = git(['-c', 'diff.suppressBlankEmpty=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color',
      '--src-prefix=a/', '--dst-prefix=b/', `${base}...${head}`, '--', 'web/index.html']);
    // A check the PR edits runs too: a changed assertion is only proven by running it. A top-level
    // .js is a check or lib by name; any other file is passed by its path under the directory.
    changedChecks = git(['diff', '--name-only', `${base}...${head}`, '--', 'docs/browser-checks/'])
      .split('\n').filter(Boolean).map((f) => f.replace(/^docs\/browser-checks\//, ''))
      .map((f) => (/^[\w-]+\.js$/.test(f) ? f.slice(0, -3) : f));
    // kosmos#10327: server.js and web/sw.js run the checks in server-reads.txt.
    const serverChanged = git(['diff', '--name-only', `${base}...${head}`, '--', ...SERVER_FILES]).split('\n').filter(Boolean);
    // The diff keeps its header, so bc-surface-map.sh file-scopes it as the gate does.
    // The head's own page: a `function` range is read against the lines this diff numbers.
    // A head without the page (the PR deleted or moved it) is an empty page, so every declaring check selects.
    // Only that case: any other git failure still exits 2 below, which fails the job loudly.
    why = select(diff, changedChecks, pageAt(head), serverChanged);
  } catch (e) {
    process.stderr.write(`bc-pr-select: could not select for ${base}...${head}: ${e.message}\n`);
    return 2;
  }
  const names = [...why.keys()].sort();
  for (const n of names) process.stdout.write(`${n}\t${why.get(n).join('; ')}\n`);
  for (const [n, r] of why.skipped) process.stderr.write(`bc-pr-select: ${n}: ${r}\n`);
  // kosmos#11681: a new name no check measures is said in the run log, never silent.
  if (why.unnamed) {
    process.stderr.write(`bc-pr-select: new ids or classes no check asks for: ${why.unnamed.names.join(' ')}; `
      + `checks only the parent route selected: ${why.unnamed.byParent.join(' ') || 'none'}\n`);
  }
  return 0;
}

module.exports = { SERVER_FILES, serverReads, readServerList, KNOWN_RED, isPageScoped, declaredFunctions, functionRange, touchedLines, pageAt,
  pageHunks, attrNames, scriptNames, rowNames, parentNames, surfaceTokens, introducedNames, requirersOf, referrersOf, namersOf, usedAsSelector, selectorsOf, namesOf, pageIndex, stripComments, hits, changedLines, runnable, select, PAGE_SCOPE };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
