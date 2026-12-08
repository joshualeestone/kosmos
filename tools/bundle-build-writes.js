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
 * It reads COMMANDS, not text (review round 2: a pattern over the line counted `npm install --prefix "$STAGE/x"` and
 * `2>"$STAGE/x"` as making x, and missed a real copy followed by `2>/dev/null`). Each line is split into simple
 * commands and each command into words, minding quotes, $( ), comments and backslash-joined lines. Then:
 *   cp, mv                     the LAST plain word is the destination. "$STAGE/<path>" makes that path;
 *                              "$STAGE/<folder>/" makes <folder>/<name> for each source whose last part is a plain name.
 *                              (Not install or ditto: their options take values, and nothing in the build uses them.
 *                              Not cp -t / --target-directory, which put the destination first.)
 *   any command but [ [[ test  > or >> or >| "$STAGE/<path>" makes that path (not 2>, not &>: those hold errors)
 *   a compiler (COMPILERS)     -o "$STAGE/<path>" makes that path
 *   cp -R "$REPO/web" "$STAGE/app/web"                               the web folder
 *   kosmos_stage_service_keys "$REPO" "$STAGE/app/engine"            the key set
 *   the engine loop, exactly as it stands today (ENGINE_LOOP below)  every engine file that is not a test
 * A word counts only when it is spelled "$STAGE/..." in double quotes, as the build spells every path today.
 *
 * What it cannot see: whether a command runs (a branch not taken, a function never called), a later command that
 * removes or moves away what an earlier one wrote, and what a command it does not know writes (install, rsync, ln,
 * tee, a loop over names). The body of a here-document is skipped. Everything it does not recognise is NOT written,
 * which makes the check refuse: the loud side.
 */
const fs = require('fs');

/* The loop that copies the engine, with runs of spaces collapsed. Any other spelling is not recognised, on purpose:
   a filter widened to skip one more file would otherwise still read as "copies every engine file". */
const ENGINE_LOOP = [
  'for f in "$REPO"/engine/*.js; do',
  'case "$f" in *.test.js) ;; *) cp "$f" "$STAGE/app/engine/" ;; esac',
  'done',
];

/* One logical line into simple commands, each a list of words: { text, redirect } where redirect is '' for a plain
   word or the operator ('>', '>>', '>|', '2>', '&>', '<' ...) the word is the target of. */
function commands(line) {
  const out = []; let words = []; let cur = null; let pendingRedirect = '';
  const endWord = () => { if (cur !== null) { words.push({ text: cur, redirect: pendingRedirect }); pendingRedirect = ''; cur = null; } };
  const endCommand = () => { endWord(); pendingRedirect = ''; if (words.length) out.push(words); words = []; };
  let i = 0; const n = line.length;
  while (i < n) {
    const c = line[i];
    if (c === '\\') { cur = (cur === null ? '' : cur) + line.slice(i, i + 2); i += 2; continue; }
    if (c === '$' && line[i + 1] === "'") {                    // $'...': a backslash escapes the next character
      let j = i + 2; while (j < n && line[j] !== "'") j += line[j] === '\\' ? 2 : 1;
      cur = (cur === null ? '' : cur) + line.slice(i, Math.min(j + 1, n)); i = j + 1; continue;
    }
    if (c === "'") { const j = line.indexOf("'", i + 1); const e = j < 0 ? n : j + 1; cur = (cur === null ? '' : cur) + line.slice(i, e); i = e; continue; }
    if (c === '"') {
      let j = i + 1; let depth = 0;
      while (j < n) {
        if (line[j] === '\\') { j += 2; continue; }
        if (line[j] === '$' && line[j + 1] === '(') { depth++; j += 2; continue; }
        if (line[j] === ')' && depth > 0) { depth--; j++; continue; }
        if (line[j] === '"' && depth === 0) break;
        j++;
      }
      cur = (cur === null ? '' : cur) + line.slice(i, Math.min(j + 1, n)); i = j + 1; continue;
    }
    if (c === '$' && line[i + 1] === '(') {
      let j = i + 2; let depth = 1;
      while (j < n && depth > 0) { if (line[j] === '\\') { j += 2; continue; } if (line[j] === '(') depth++; else if (line[j] === ')') depth--; j++; }
      cur = (cur === null ? '' : cur) + line.slice(i, j); i = j; continue;
    }
    if (c === '$' && line[i + 1] === '{') {
      const j = line.indexOf('}', i); const e = j < 0 ? n : j + 1; cur = (cur === null ? '' : cur) + line.slice(i, e); i = e; continue;
    }
    if (c === '#' && cur === null) break;                       // a comment to the end of the line
    if (c === ' ' || c === '\t') { endWord(); i++; continue; }
    if (c === ';' || c === '|' || c === '(' || c === ')' || c === '{' || c === '}') {
      if ((c === '{' || c === '}') && cur !== null) { cur += c; i++; continue; }   // a brace inside a word is text
      endCommand(); i++; continue;
    }
    if (c === '&') {
      if (line[i + 1] === '>') { endWord(); pendingRedirect = '&>'; i += 2; if (line[i] === '>') i++; continue; }
      if (cur !== null && /^[0-9]*[<>]$/.test(cur)) { cur += c; i++; continue; }   // 2>&1: one word, a redirect to a descriptor
      endCommand(); i++; continue;
    }
    if (c === '<' && line[i + 1] === '<' && line[i + 2] !== '<') {   // a here-document, seen only outside quotes
      endWord(); i += 2; if (line[i] === '-') i++;
      while (line[i] === ' ' || line[i] === '\t') i++;
      const m = /^(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(line.slice(i));
      if (m) { out.heredoc = m[2]; i += m[0].length; }
      continue;
    }
    if (c === '>' || c === '<') {
      let fd = '';
      if (cur !== null && /^[0-9]+$/.test(cur)) { fd = cur; cur = null; } else endWord();
      let op = c; i++;
      if (line[i] === '>' || line[i] === '|') { op += line[i]; i++; }
      if (line[i] === '&') { while (i < n && line[i] !== ' ' && line[i] !== '\t' && line[i] !== ';') i++; continue; }   // >&2, 2>&1
      pendingRedirect = fd + op; continue;
    }
    cur = (cur === null ? '' : cur) + c; i++;
  }
  endCommand();
  return out;
}

const LEADERS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', 'time', 'exec', 'command']);
const COPIERS = new Set(['cp', 'mv']);
const COMPILERS = new Set(['swiftc', 'cc', 'gcc', 'clang', 'c++', 'g++', 'clang++']);
const TESTS = new Set(['[', '[[', 'test']);
const staged = (w) => { const m = /^"\$STAGE\/([^"$`\\*?[\]]+)"$/.exec(w); return m ? m[1] : null; };
/* The last part of a source word when it is a plain name: "$REPO/bin/x.sh" gives x.sh; "$f" and *.js give null. */
const plainName = (w) => {
  let t = w; if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') t = t.slice(1, -1);
  const base = t.slice(t.lastIndexOf('/') + 1);
  return /^[A-Za-z0-9._+-]+$/.test(base) && base !== '.' && base !== '..' ? base : null;
};

function writes(text) {
  const made = new Set();
  const logical = text.replace(/\\\r?\n/g, ' ').split(/\r?\n/);
  const squeezed = logical.map((l) => l.trim().replace(/[ \t]+/g, ' '));
  for (let i = 0; i + ENGINE_LOOP.length <= squeezed.length; i++) {
    if (ENGINE_LOOP.every((want, k) => squeezed[i + k] === want)) made.add('engine');
  }
  let heredocEnd = null;
  for (const line of logical) {
    if (heredocEnd !== null) { if (line.trim() === heredocEnd) heredocEnd = null; continue; }   // a here-document's body is text
    const cmds = commands(line); if (cmds.heredoc) heredocEnd = cmds.heredoc;
    for (const cmdWords of cmds) {
      let plain = cmdWords.filter((w) => !w.redirect && !/^[0-9]*[<>]/.test(w.text)).map((w) => w.text);
      while (plain.length && (LEADERS.has(plain[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(plain[0]))) plain = plain.slice(1);
      if (plain[0] === 'xcrun' && plain.length > 1) plain = plain.slice(1);
      const name = plain[0] || ''; const args = plain.slice(1);  // no name: a group's own redirect, `} > file`
      if (TESTS.has(name)) continue;                              // inside a test, > compares and -o means "or"
      for (const w of cmdWords) {
        if (w.redirect === '>' || w.redirect === '>>' || w.redirect === '>|' || w.redirect === '1>' || w.redirect === '1>>') { const p = staged(w.text); if (p && !p.endsWith('/')) made.add('file ' + p); }
      }
      if (COMPILERS.has(name)) {
        for (let k = 0; k + 1 < args.length; k++) if (args[k] === '-o') { const p = staged(args[k + 1]); if (p && !p.endsWith('/')) made.add('file ' + p); }
      }
      if (name === 'kosmos_stage_service_keys' && args[0] === '"$REPO"' && args[1] === '"$STAGE/app/engine"') made.add('keys');
      if (!COPIERS.has(name)) continue;
      if (args.some((a) => a === '-t' || /^--target-directory/.test(a))) continue;
      const operands = args.filter((a) => !/^-/.test(a));
      if (operands.length < 2) continue;
      const dest = operands[operands.length - 1]; const sources = operands.slice(0, -1);
      const p = staged(dest); if (!p) continue;
      if (name === 'cp' && args.some((a) => /^-[A-Za-z]*[Rr]/.test(a)) && sources.length === 1 && sources[0] === '"$REPO/web"' && p === 'app/web') { made.add('web'); continue; }
      if (p.endsWith('/')) {
        for (const s of sources) {
          const b = plainName(s); if (!b) continue;
          if (staged(s) === p + b) continue;                    // moving a file onto itself makes nothing
          made.add('file ' + p + b);
        }
      } else if (sources.length === 1) made.add('file ' + p);
    }
  }
  return [...made].sort();
}

module.exports = { writes, commands };

if (require.main === module) {
  const file = process.argv[2];
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { console.error(`bundle-build-writes: cannot read ${file || '(no file given)'}: ${e.code || e.message}`); process.exit(2); }
  process.stdout.write(writes(text).map((l) => l + '\n').join(''));
}
