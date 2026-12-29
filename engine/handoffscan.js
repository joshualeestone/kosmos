'use strict';

/*
 * kosmos#11911: a handoff file is read by a fresh session, copied, and sometimes attached, so a credential written into
 * one spreads quietly (a person's report on 0.8.78: an agent overwriting an old handoff found a credential in it).
 * Kosmos does not write the handoff itself; the agent does. So the check runs where Kosmos next touches the finished
 * file: the pickup line it types into the fresh session, which names the handoff's path (engine/handoff-restart.js).
 *
 * What it reports: line numbers only. Never a value, a kind, or any text from the line, so the warning itself cannot
 * carry what it found into a pane, a log or a transcript.
 *
 * What counts: every shape engine/secretmask.js knows except `long_token`, its catch-all for a long random-looking
 * word. On the fleet's own handoffs (21 files, measured 12-27) every hit it made was a file path or a web address, so
 * warning on it would teach agents to ignore the warning. `split_search_limit` DOES count: secretmask gives up on such a
 * line before its key shapes run and hides the whole line as unchecked (review 2), so a key there would otherwise pass.
 * A private key block counts from its BEGIN line through its END line (review 2): its body lines match nothing but the
 * catch-all, and an agent told only the BEGIN line would leave the key in the file.
 *
 * Kept, knowing it over-warns (review 1, measured): the bare "key:" rule fires on ordinary notes such as "Cache key:
 * run-52141740261", and the named shapes fire on placeholders (the "sk-ant-" prefix followed by the word
 * REDACTED, "x-access-token:${TOKEN}@"). A "key: <value>" line is also how a real key gets pasted into notes, so the
 * rule stays; a warning the agent can see is a placeholder costs one look. Not caught: a key wrapped across two
 * lines (each line is checked alone), and a file whose only line breaks are bare CR (it reads as line 1, and still
 * warns).
 *
 * Never blocks. A warned pickup is better than a missing one (the card's call), so an unreadable, missing or oversized
 * file returns no lines and the pickup goes out as before.
 */

const fs = require('fs');
const secretmask = require('./secretmask');

const NOT_A_FIND = new Set(['long_token']);
const PEM_BEGIN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;   // BLOCK: a PGP private key (review 3)
const PEM_END = /-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;
const PEM_MAX_LINES = 200;   // a block with no END line is reported for this many lines, not to the end of the file
// A handoff is a few hundred lines (about 20 KB on this fleet; only archives, which no pickup names, reach a megabyte).
// The scan is synchronous, inside the restart and account-move pickups, so the cap keeps one runaway file from holding
// the board's event loop: 1 MB took about 260 ms with two held secrets (review 3), so the cap is 256 KB.
// maskUncached keeps the board's mask cache out of it (review 1).
const MAX_BYTES = 256 * 1024;
const MAX_NAMED = 8;   // runs named in the warning (review 4); past that, the rest is counted in LINES

/* The 1-based numbers of the lines in `text` that hold something credential-shaped. */
function credentialLines(text) {
  if (typeof text !== 'string' || !text) return [];
  const out = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (PEM_BEGIN.test(line)) {
      let j = i, ended = false, start = i;
      while (j < lines.length && j - start < PEM_MAX_LINES) {
        if (j > i && PEM_BEGIN.test(lines[j])) start = j;   // review 4: a new BEGIN restarts the cap, so a real key after a quoted one is whole
        out.push(j + 1);
        if (PEM_END.test(j > i ? lines[j] : line.slice(line.search(PEM_BEGIN) + 11))) { ended = true; break; }
        j++;
      }
      // Ended: the loop's i++ moves past the END line. Capped (review 3): line j was not reported, so it is checked next.
      i = ended ? j : j - 1;
      continue;
    }
    const r = secretmask.maskUncached(line);
    if (r && Array.isArray(r.fired) && r.fired.some((f) => f && !NOT_A_FIND.has(f.kind))) out.push(i + 1);
  }
  return out;
}

/* The credential-shaped lines of the file at `p`, or [] when it cannot be read, is not a plain file, or is too big. */
function scanFile(p) {
  try {
    if (typeof p !== 'string' || !p) return [];
    const st = fs.statSync(p);
    if (!st.isFile() || st.size > MAX_BYTES) return [];
    return credentialLines(decode(fs.readFileSync(p)));
  } catch {
    return [];
  }
}

/* UTF-8 by default; UTF-16 when the file starts with its byte order mark (review 2: Windows PowerShell 5's > and
   Out-File write UTF-16LE with one, and read as UTF-8 that text matches nothing). UTF-16 with no mark is read as UTF-8. */
function decode(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const le = Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1)));
    le.swap16();
    return le.toString('utf16le');
  }
  return buf.toString('utf8');
}

/* Consecutive lines are named as one run ("lines 2 to 28"), so a key block does not crowd out a token found after it
   (review 4: five single numbers hid both the block's end and a later token). */
function lineWords(lines) {
  const runs = [];
  for (const n of [...new Set(lines)].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
  }
  // A run of two reads better as two numbers ("9, 11 and 12", not "11 to 12").
  for (let k = runs.length - 1; k >= 0; k--) if (runs[k][1] === runs[k][0] + 1) runs.splice(k, 1, [runs[k][0], runs[k][0]], [runs[k][1], runs[k][1]]);
  if (runs.length === 1 && runs[0][0] === runs[0][1]) return 'line ' + runs[0][0];
  const words = runs.map(([a, b]) => (a === b ? String(a) : a + ' to ' + b));
  const shown = words.slice(0, MAX_NAMED);
  const rest = runs.slice(MAX_NAMED).reduce((n, [a, b]) => n + b - a + 1, 0);
  if (rest) return 'lines ' + shown.join(', ') + ' and ' + rest + ' more ' + (rest === 1 ? 'line' : 'lines');
  if (shown.length === 1) return 'lines ' + shown[0];
  return 'lines ' + shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1];
}

/* The sentence appended to a pickup line, or '' when nothing was found. Starts with a space. */
function warning(lines) {
  if (!Array.isArray(lines) || !lines.length) return '';
  return ' Before anything else: Kosmos found text shaped like a key, password or token on ' + lineWords(lines)
    + ' of that handoff. If it is real, take it out of the file, and do not copy, post or attach the handoff until you have.';
}

function warningFor(p) { return warning(scanFile(p)); }

module.exports = { credentialLines, scanFile, decode, warning, warningFor, MAX_BYTES, NOT_A_FIND };
