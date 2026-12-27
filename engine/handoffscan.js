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
 * What counts: every shape engine/secretmask.js knows except two. `long_token` is its catch-all for a long random-
 * looking word, and on the fleet's own handoffs (21 files, measured 12-27) every hit it made was a file path or a web
 * address, so warning on it would teach agents to ignore the warning. `split_search_limit` says the search ran out of
 * budget, not that it found anything.
 *
 * Kept, knowing it over-warns (review 1, measured): the bare "key:" rule fires on ordinary notes such as "Cache key:
 * run-52141740261", and the named shapes fire on placeholders ("sk-ant-REDACTED", "x-access-token:${TOKEN}@"). A
 * "key: <value>" line is also how a real key gets pasted into notes, so the rule stays; a warning the agent can see is
 * a placeholder costs one look. Not caught: a key wrapped across two lines (each line is checked alone), and a file
 * whose only line breaks are bare CR (it reads as line 1, and still warns).
 *
 * Never blocks. A warned pickup is better than a missing one (the card's call), so an unreadable, missing or oversized
 * file returns no lines and the pickup goes out as before.
 */

const fs = require('fs');
const secretmask = require('./secretmask');

const NOT_A_FIND = new Set(['long_token', 'split_search_limit']);
// A handoff is a few hundred lines. The scan is synchronous; the cap keeps one runaway file from holding the board's
// event loop (2 MB measured at about 100 ms, without the board's held secrets loaded, which add work per line).
// maskUncached keeps the board's mask cache out of it (review 1).
const MAX_BYTES = 1024 * 1024;
const MAX_NAMED = 5;

/* The 1-based numbers of the lines in `text` that hold something credential-shaped. */
function credentialLines(text) {
  if (typeof text !== 'string' || !text) return [];
  const out = [];
  text.split('\n').forEach((line, i) => {
    if (!line) return;
    const r = secretmask.maskUncached(line);
    if (r && Array.isArray(r.fired) && r.fired.some((f) => f && !NOT_A_FIND.has(f.kind))) out.push(i + 1);
  });
  return out;
}

/* The credential-shaped lines of the file at `p`, or [] when it cannot be read, is not a plain file, or is too big. */
function scanFile(p) {
  try {
    if (typeof p !== 'string' || !p) return [];
    const st = fs.statSync(p);
    if (!st.isFile() || st.size > MAX_BYTES) return [];
    return credentialLines(fs.readFileSync(p, 'utf8'));
  } catch {
    return [];
  }
}

function lineWords(lines) {
  const shown = lines.slice(0, MAX_NAMED);
  const more = lines.length - shown.length;
  if (shown.length === 1) return 'line ' + shown[0];
  const list = more > 0 ? shown.join(', ') + ' and ' + more + ' more'
    : shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1];
  return 'lines ' + list;
}

/* The sentence appended to a pickup line, or '' when nothing was found. Starts with a space. */
function warning(lines) {
  if (!Array.isArray(lines) || !lines.length) return '';
  return ' Before anything else: Kosmos found text shaped like a key, password or token on ' + lineWords(lines)
    + ' of that handoff. Take it out of the file, and do not copy, post or attach the handoff until you have.';
}

function warningFor(p) { return warning(scanFile(p)); }

module.exports = { credentialLines, scanFile, warning, warningFor, MAX_BYTES, NOT_A_FIND };
