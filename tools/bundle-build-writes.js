#!/usr/bin/env node
'use strict';
/* kosmos#10534: what does tools/build-kosmos-bundle.sh WRITE into the bundle, read from its text with no build?
 *
 * Usage: node tools/bundle-build-writes.js <build script>
 * Prints one line per thing the script writes under "$STAGE/":
 *   file <path>      one file, e.g. `file app/bin/agent-supervisor.sh`
 *   web              the whole web folder, copied as one tree
 *   engine           every engine/*.js that is not a test, by the build's loop
 *   keys             the signed service key set, by its staging call
 * Exit 0, or 2 when the script cannot be read. tools/check-bundle-names.sh compares this with the files the tree
 * and the engine demand.
 *
 * It reads COMMANDS, not text. Review round 2: a pattern over a line counted `npm install --prefix "$STAGE/x"` and
 * `2>"$STAGE/x"` as making x, and missed a real copy followed by `2>/dev/null`. Review round 4: reading line by line
 * took the inside of a string that spans lines, and of a here-document opened inside $( ), for commands. So the
 * whole script is scanned ONCE, carrying quotes, $( ), comments, joined lines and here-documents across lines
 * (lex below), and each simple command is judged by its command word:
 *   cp, mv                     the LAST plain word is the destination. "$STAGE/<path>" makes that path;
 *                              "$STAGE/<folder>/" makes <folder>/<name> for each source whose last part is a plain name.
 *                              (Not install or ditto: their options take values, and nothing in the build uses them.
 *                              Not cp -t / --target-directory, which put the destination first.)
 *   any command but [ [[ test  > or >> or >| "$STAGE/<path>" makes that path (not 2>, not &>: those hold errors)
 *   a compiler (COMPILERS)     -o "$STAGE/<path>" makes that path
 *   cp -R "$REPO/web" "$STAGE/app/web"                               the web folder
 *   kosmos_stage_service_keys "$REPO" "$STAGE/app/engine"            the key set
 *   the engine loop, exactly as it stands today (ENGINE_LOOP below), every engine file that is not a test
 *     where its first line is a `for` command the scan reached
 * A word counts only when it is spelled "$STAGE/..." in double quotes, as the build spells every path today.
 * A command inside $( ) is read like any other. The text of a string and the body of a here-document are not.
 *
 * What it cannot see: whether a command runs (a branch not taken, a function never called), a later command that
 * removes or moves away what an earlier one wrote, whether a cp's source is a file or a folder, and what a command
 * it does not know writes (install, rsync, ln, tee, a loop over names, a command kept in a variable or an array, a
 * command inside backticks).
 * Everything it does not recognise is NOT written, which makes the check refuse: the loud side.
 */
const fs = require('fs');

/* The loop that copies the engine, with runs of spaces collapsed. Any other spelling is not recognised, on purpose:
   a filter widened to skip one more file would otherwise still read as "copies every engine file". */
const ENGINE_LOOP = [
  'for f in "$REPO"/engine/*.js; do',
  'case "$f" in *.test.js) ;; *) cp "$f" "$STAGE/app/engine/" ;; esac',
  'done',
];

/* The whole script into simple commands: [{ line, words: [{ text, redirect }] }]. `line` is where the command's
   first word starts (1-based). `redirect` is '' for a plain word, or the operator the word is the target of. */
function lex(src) {
  const text = src.replace(/\r\n?/g, '\n');
  const n = text.length; const out = [];
  let i = 0; let line = 1;
  const heredocs = [];                                            // opened on this line; their bodies start after it
  const count = (s) => { for (const ch of s) if (ch === '\n') line++; };
  /* The end of a single-quoted, $'..' or double-quoted run starting at i (the index after its closing quote).
     Inside double quotes a $( ) is scanned as commands of its own. */
  const quoted = () => {
    const c = text[i];
    if (c === "'") { const j = text.indexOf("'", i + 1); return j < 0 ? n : j + 1; }
    if (c === '$' && text[i + 1] === "'") { let j = i + 2; while (j < n && text[j] !== "'") j += text[j] === '\\' ? 2 : 1; return Math.min(j + 1, n); }
    let j = i + 1;                                                // a double quote
    while (j < n && text[j] !== '"') {
      if (text[j] === '\\') { j += 2; continue; }
      if (text[j] === '$' && text[j + 1] === '{') { j = balanced(j + 2, '{', '}'); continue; }   // "${x:-"a"}": its quotes are its own
      if (text[j] === '$' && text[j + 1] === '(' && text[j + 2] !== '(') { const save = i; const saveLine = line; count(text.slice(i, j)); i = j + 2; list(true); j = i; i = save; line = saveLine; continue; }
      j++;
    }
    return Math.min(j + 1, n);
  };
  /* The index after the bracket that closes the one before `from`, minding quotes and backslashes on the way
     (a quote inside ${x:-"}"} or arr=( "a)" ) must not end it, nor leave a quote open for the rest of the script). */
  const balanced = (from, open, close, comments) => {
    let j = from; let depth = 1;
    while (j < n && depth > 0) {
      const ch = text[j];
      // In an array (the one caller that passes `comments`) a # that starts a word is a comment: its apostrophe
      // must not open a quote. Inside ${ } and arithmetic a # is an operator, never a comment.
      if (comments && ch === '#' && /[\s(]/.test(text[j - 1])) { while (j < n && text[j] !== '\n') j++; continue; }
      if (ch === '\\') { j += 2; continue; }
      if (ch === "'") { const e = text.indexOf("'", j + 1); j = e < 0 ? n : e + 1; continue; }
      if (ch === '"') { j++; while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1; j++; continue; }
      if (ch === open) depth++; else if (ch === close) depth--;
      j++;
    }
    return Math.min(j, n);
  };
  /* A list of commands, up to the end of the text or, inside $( ), its closing parenthesis (consumed). */
  function list(inSubst) {
    let words = []; let cur = null; let curLine = 0; let redirect = ''; let startLine = 0;
    const add = (s) => { if (cur === null) { cur = ''; curLine = line; } cur += s; };
    const endWord = () => { if (cur !== null) { if (!words.length) startLine = curLine; words.push({ text: cur, redirect }); redirect = ''; cur = null; } };
    const endCommand = () => { endWord(); redirect = ''; if (words.length) out.push({ line: startLine, words }); words = []; };
    /* Inside [[ ]]: the command's first word after if / while / ! is [[ and no ]] has come yet (the word being
       built counts, so `]];` closes it). */
    const inTest = () => {
      const seen = words.map((w) => w.text); if (cur !== null) seen.push(cur);
      let k = 0; while (k < seen.length && LEADERS.has(seen[k])) k++;
      return seen[k] === '[[' && !seen.includes(']]');
    };
    while (i < n) {
      const c = text[i];
      if (c === '\\') { if (text[i + 1] === '\n') { line++; i += 2; continue; } add(text.slice(i, i + 2)); i += 2; continue; }
      if (c === "'" || c === '"' || (c === '$' && text[i + 1] === "'")) { const e = quoted(); add(text.slice(i, e)); count(text.slice(i, e)); i = e; continue; }
      if (c === '$' && text[i + 1] === '(' && text[i + 2] === '(') {            // $(( arithmetic )): text
        const j = balanced(balanced(i + 3, '(', ')'), '(', ')');
        add(text.slice(i, j)); count(text.slice(i, j)); i = j; continue;
      }
      if (c === '$' && text[i + 1] === '(') { const from = i; if (cur === null) { cur = ''; curLine = line; } i += 2; list(true); cur += text.slice(from, i); continue; }
      if (c === '$' && text[i + 1] === '{') {
        const j = balanced(i + 2, '{', '}');
        add(text.slice(i, j)); count(text.slice(i, j)); i = j; continue;
      }
      if (c === '#' && cur === null) { while (i < n && text[i] !== '\n') i++; continue; }
      if (c === '\n') {
        endCommand(); line++; i++;
        while (heredocs.length) {                                 // each body runs to its closing line, or to the end
          const h = heredocs.shift();
          while (i < n) {
            let e = text.indexOf('\n', i); if (e < 0) e = n;
            const body = text.slice(i, e); i = Math.min(e + 1, n); if (e < n) line++;
            if ((h.tabs ? body.replace(/^\t+/, '') : body) === h.end) break;
          }
        }
        continue;
      }
      if (c === ' ' || c === '\t') { endWord(); i++; continue; }
      if (c === '(' && text[i + 1] === '(' && cur === null) {     // (( arithmetic )), also after `if` or `while`: not a command
        const j = balanced(balanced(i + 2, '(', ')'), '(', ')');
        count(text.slice(i, j)); i = j; continue;
      }
      if (c === '(' && cur !== null && /=$/.test(cur)) {          // name=( an array ): text, never a command
        const j = balanced(i + 1, '(', ')', true);
        add(text.slice(i, j)); count(text.slice(i, j)); i = j; continue;
      }
      if (c === ')' && inSubst && !inTest()) { endCommand(); i++; return; }
      if (c === ';' || c === '|' || c === '&' || c === '(' || c === ')' || c === '{' || c === '}' || c === '<' || c === '>') {
        if (inTest()) { endWord(); words.push({ text: c, redirect: '' }); i++; continue; }   // inside [[ ]] these compare and join
      }
      if ((c === '{' || c === '}') && cur !== null) { add(c); i++; continue; }   // a brace inside a word is text
      if (c === ';' || c === '|' || c === '(' || c === ')' || c === '{' || c === '}') { endCommand(); i++; continue; }
      if (c === '&') {
        if (text[i + 1] === '>') { endWord(); redirect = '&>'; i += 2; if (text[i] === '>') i++; continue; }
        endCommand(); i++; continue;
      }
      if (c === '<' && text[i + 1] === '<' && text[i + 2] === '<') { endWord(); redirect = '<<<'; i += 3; continue; }   // a here-string
      if (c === '<' && text[i + 1] === '<') {                     // a here-document: its closing word, quotes removed
        endWord(); i += 2; const tabs = text[i] === '-'; if (tabs) i++;
        while (text[i] === ' ' || text[i] === '\t') i++;
        let j = i;                                                // the word may be quoted, and then may hold spaces
        while (j < n && !/[\s;&|()<>]/.test(text[j])) {
          if (text[j] === "'" || text[j] === '"') { const e = text.indexOf(text[j], j + 1); j = e < 0 || text.slice(j, e).includes('\n') ? j + 1 : e + 1; continue; }
          j++;
        }
        const end = text.slice(i, j).replace(/['"\\]/g, '');
        if (end) heredocs.push({ end, tabs });
        i = j; continue;
      }
      if (c === '>' || c === '<') {
        let fd = '';
        if (cur !== null && /^[0-9]+$/.test(cur)) { fd = cur; cur = null; } else endWord();
        let op = c; i++;
        if (text[i] === '>' || text[i] === '|') { op += text[i]; i++; }
        if (text[i] === '&') {                                    // >&2, 2>&1, <&-: a descriptor; >& file: both streams
          i++; if (/[0-9-]/.test(text[i] || '')) { while (i < n && /[0-9-]/.test(text[i])) i++; continue; }
          op += '&';
        }
        redirect = fd + op; continue;
      }
      add(c); i++;
    }
    endCommand();
  }
  list(false);
  return out;
}

const LEADERS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', 'time', 'exec', 'command']);
const COPIERS = new Set(['cp', 'mv']);
const COMPILERS = new Set(['swiftc', 'cc', 'gcc', 'clang', 'c++', 'g++', 'clang++']);
const TESTS = new Set(['[', '[[', 'test']);
const STDOUT = new Set(['>', '>>', '>|', '1>', '1>>', '1>|']);
const staged = (w) => { const m = /^"\$STAGE\/([^"$`\\*?[\]]+)"$/.exec(w); return m ? m[1] : null; };
/* The last part of a source word when it is a plain name: "$REPO/bin/x.sh" gives x.sh; "$f" and *.js give null. */
const plainName = (w) => {
  let t = w; if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') t = t.slice(1, -1);
  const base = t.slice(t.lastIndexOf('/') + 1);
  return /^[A-Za-z0-9._+-]+$/.test(base) && base !== '.' && base !== '..' ? base : null;
};

function writes(src) {
  const made = new Set();
  const cmds = lex(src);
  const forLines = new Set(cmds.filter((c) => c.words[0].text === 'for').map((c) => c.line));
  const squeezed = src.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim().replace(/[ \t]+/g, ' '));
  for (let i = 0; i + ENGINE_LOOP.length <= squeezed.length; i++) {
    if (forLines.has(i + 1) && ENGINE_LOOP.every((want, k) => squeezed[i + k] === want)) made.add('engine');
  }
  for (const cmd of cmds) {
    let plain = cmd.words.filter((w) => !w.redirect).map((w) => w.text);
    while (plain.length && (LEADERS.has(plain[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(plain[0]))) plain = plain.slice(1);
    if (plain[0] === 'xcrun' && plain.length > 1) plain = plain.slice(1);
    const name = plain[0] || ''; const args = plain.slice(1);    // no name: a group's own redirect, `} > file`
    if (TESTS.has(name)) continue;                                // inside a test, > compares and -o means "or"
    for (const w of cmd.words) {
      if (STDOUT.has(w.redirect)) { const p = staged(w.text); if (p && !p.endsWith('/')) made.add('file ' + p); }
    }
    if (COMPILERS.has(name)) {
      for (let k = 0; k + 1 < args.length; k++) if (args[k] === '-o') { const p = staged(args[k + 1]); if (p && !p.endsWith('/')) made.add('file ' + p); }
    }
    if (name === 'kosmos_stage_service_keys' && args[0] === '"$REPO"' && args[1] === '"$STAGE/app/engine"') made.add('keys');
    if (!COPIERS.has(name)) continue;
    if (args.some((a) => a === '-t' || a === '-S' || /^--(target-directory|suffix)/.test(a))) continue;   // options that take a value
    const operands = args.filter((a) => !/^-/.test(a));
    if (operands.length < 2) continue;
    const dest = operands[operands.length - 1]; const sources = operands.slice(0, -1);
    const p = staged(dest); if (!p) continue;
    if (name === 'cp' && args.some((a) => /^-[A-Za-z]*[Rr]/.test(a)) && sources.length === 1 && sources[0] === '"$REPO/web"' && p === 'app/web') { made.add('web'); continue; }
    if (p.endsWith('/')) {
      for (const s of sources) {
        const b = plainName(s); if (!b) continue;
        if (staged(s) === p + b) continue;                        // moving a file onto itself makes nothing
        made.add('file ' + p + b);
      }
    } else if (sources.length === 1) made.add('file ' + p);
  }
  return [...made].sort();
}

module.exports = { writes, lex };

if (require.main === module) {
  const file = process.argv[2];
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { console.error(`bundle-build-writes: cannot read ${file || '(no file given)'}: ${e.code || e.message}`); process.exit(2); }
  process.stdout.write(writes(text).map((l) => l + '\n').join(''));
}
