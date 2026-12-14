'use strict';

/**
 * kosmos#9843: one line saying what a file is, read from the file itself.
 *
 * A person asked a project's room what to read, and an agent had to write the list by hand: nothing knew what any
 * file was. Nobody types this line. It is the file's own first words, for the kinds of file whose first words say
 * what it is:
 *   - Markdown: the first heading, or else the first line of text;
 *   - plain text: the first line of text;
 *   - HTML: the <title>, or else the first <h1>.
 * Every other kind (a PDF, a spreadsheet, data, code) has NO line: a guess from bytes would be worse than nothing.
 *
 * Only the first HEAD_BYTES are read. The line is the file's content, so it goes only where the file itself can be
 * read (see the callers); control and invisible characters are removed and it is cut to MAX_LINE.
 *
 * `lineOfText` is pure. `lineOf` reads the file's head and never throws: anything unreadable is no line.
 */

const fs = require('node:fs');
const path = require('node:path');

const HEAD_BYTES = 4096;
const MAX_LINE = 120;
/* Review 1 (a blocker, measured): a pattern that backtracks over a long line stops the whole board, which reads these
   files on its one thread (a 4 KB line of mixed spaces took 10 s). No line is looked at past this many characters,
   and a heading is taken apart by position, not by a pattern with a lazy middle. */
const LINE_SCAN = 600;
/* Undefined on win32 (#1732 fs-const-platform-flag): captured here and ORed in undefined-safe. The identity check in
   lineOf (the opened file is a regular file and the one that was looked at) refuses a swapped link or FIFO on every
   platform; the kernel flags are a second guard where they exist. */
const NOFOLLOW = fs.constants.O_NOFOLLOW;
const NONBLOCK = fs.constants.O_NONBLOCK;
const KINDS = { '.md': 'markdown', '.markdown': 'markdown', '.mdx': 'markdown', '.txt': 'text', '.text': 'text', '.html': 'html', '.htm': 'html' };

function kindOf(name) {
  const ext = path.extname(String(name == null ? '' : name)).toLowerCase();
  return Object.prototype.hasOwnProperty.call(KINDS, ext) ? KINDS[ext] : null;
}

/* Text for one line: control characters, bidi marks, zero-width and tag characters removed (a line is shown in a list
   that speaks in Kosmos's voice), runs of space made one, cut to MAX_LINE on a whole word where one is near. */
const INVISIBLE = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]|\udb40[\udc00-\udc7f]/g;
function tidy(raw) {
  /* Invisible characters are removed, so a key with one inside it stays one run for the rules (review 6). Removing
     one can JOIN what it stood between: two halves of a character on either side of it would become a whole,
     invisible one (review 7 rebuilt tag characters that way from an HTML title). So half characters are replaced
     FIRST; after that nothing left can pair up. */
  let s = wellFormed(String(raw == null ? '' : raw)).replace(INVISIBLE, '');
  s = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length <= MAX_LINE) return wellFormed(s);
  let cut = s.slice(0, MAX_LINE - 1);
  if (/[\ud800-\udbff]$/.test(cut)) cut = cut.slice(0, -1);   // never half of a character
  const at = cut.lastIndexOf(' ');
  return wellFormed((at > MAX_LINE * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.-]+$/, '')) + '\u2026';
}
// A lone half of a surrogate pair (from a numeric HTML entity, say) is not text: it is replaced, as quotedName does.
function wellFormed(s) {
  return typeof s.toWellFormed === 'function' ? s.toWellFormed() : s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd');
}

// Markdown's inline marks around words, so "# **Plan** for `Q3`" reads "Plan for Q3". Links keep their words. Only
// marks at a word's edge go: "my_file_name" and "2 * 3" are the heading's own words (review 1).
function plainMarkdown(s) {
  return String(s)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`+|~~/g, '')
    .replace(/(^|[\s(["'])[*_]{1,3}(?=\S)/g, '$1')
    .replace(/(\S)[*_]{1,3}(?=$|[\s.,;:!?)\]"'])/g, '$1')
    .replace(/<[^>]{0,200}>/g, ' ');
}
/* A heading line's words ("## Title ##" gives "Title"), or null when the line is not one. Taken apart by position:
   up to three spaces, one to six #, a space or tab, then the rest with a closing run of # removed when a space
   comes before it. */
function headingWords(l) {
  let i = 0;
  while (i < 3 && l[i] === ' ') i += 1;
  let n = 0;
  while (l[i + n] === '#') n += 1;
  if (n < 1 || n > 6) return null;
  const after = l[i + n];
  if (after !== ' ' && after !== '\t') return null;
  let rest = l.slice(i + n).trim();
  let end = rest.length;
  while (end > 0 && rest[end - 1] === '#') end -= 1;
  if (end < rest.length && (end === 0 || rest[end - 1] === ' ' || rest[end - 1] === '\t')) rest = rest.slice(0, end).trim();
  return rest;
}

function markdownLine(text) {
  const lines = String(text).split(/\r?\n/).map((l) => (l.length > LINE_SCAN ? l.slice(0, LINE_SCAN) : l));
  let i = 0;
  // Front matter (--- ... ---) at the very top is settings, not what the file is; a `title:` in it is.
  if (lines[0] !== undefined && /^---\s*$/.test(lines[0])) {
    const end = lines.findIndex((l, n) => n > 0 && /^(---|\.\.\.)\s*$/.test(l));
    if (end > 0) {
      const t = lines.slice(1, end).map((l) => l.match(/^title:\s*(.+)$/i)).find(Boolean);
      if (t) { const said = tidy(t[1].replace(/^(["'])(.*)\1$/, '$2')); if (said) return said; }
      i = end + 1;
    }
  }
  let first = '';
  let fence = false;
  for (; i < lines.length; i += 1) {
    const l = lines[i];
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    const h = headingWords(l);
    if (h !== null) { const said = tidy(plainMarkdown(h)); if (said) return said; continue; }
    // A line underlined with === or --- is a heading too.
    if (l.trim() && lines[i + 1] !== undefined && /^\s{0,3}(=+|-{2,})\s*$/.test(lines[i + 1]) && !/^\s*([-*+]|\d+\.)\s/.test(l)) {
      const said = tidy(plainMarkdown(l)); if (said) return said;
    }
    if (!first && !/^\s*\|/.test(l)) {
      // Not a rule, a table's row or a bare list mark: the first line with words in it.
      const words = tidy(plainMarkdown(l.replace(/^\s*(>+|[-*+]|\d+\.)\s+/, '')));
      if (words && /[\p{L}\p{N}]/u.test(words)) first = words;
    }
  }
  return first;
}

function textLine(text) {
  for (const l of String(text).split(/\r?\n/)) {
    const words = tidy(l.length > LINE_SCAN ? l.slice(0, LINE_SCAN) : l);
    if (words && /[\p{L}\p{N}]/u.test(words)) return words;
  }
  return '';
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function unescapeHtml(s) {
  return String(s).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k[0] !== '#') return Object.prototype.hasOwnProperty.call(ENTITIES, k) ? ENTITIES[k] : m;
    const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    try { return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : m; } catch { return m; }
  });
}
function htmlLine(text) {
  const s = String(text);
  for (const re of [/<title[^>]*>([\s\S]*?)<\/title\s*>/i, /<h1[^>]*>([\s\S]*?)<\/h1\s*>/i]) {
    const m = s.match(re);
    if (!m) continue;
    const said = tidy(unescapeHtml(m[1].replace(/<[^>]*>/g, ' ')));
    if (said && /[\p{L}\p{N}]/u.test(said)) return said;
  }
  return '';
}

/* The line for `name` (its extension decides the kind) given the start of its text. '' when the kind has no line or
   the text gives none. Pure. */
function lineOfText(name, text) {
  const kind = kindOf(name);
  if (!kind || typeof text !== 'string' || !text) return '';
  // A file that is not text (a binary saved under a text name) has NUL bytes or mostly replacement characters.
  if (text.includes('\u0000') || (text.match(/\ufffd/g) || []).length > 8) return '';
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return kind === 'markdown' ? markdownLine(body) : kind === 'html' ? htmlLine(body) : textLine(body);
}

/* Splinter's ruling (kosmos#9843): an agent's file can be a key, a token dump or a note of passwords, and then its
   first line IS the secret, shown on the page and printed to every agent. So a line is shown only when
     - the file's name does not itself say it holds one (secret, token, key, password, credential, .env), and
     - the diagnostics redactor would not change it: the same test kosmos#9837 uses for names (a key or token shape, an
       email address, this computer's user or computer name, the home folder). A redactor that cannot be built
       shows no line at all.
   Review 5 measured what that redactor lets through (it is tuned for diagnostics, where a false alarm costs a
   useful line): a bare hex key, a short key with no prefix, "pw: x", "user:pass", a wallet's seed words. A false alarm
   HERE costs one description, so the rules below are much stricter, and the name rule much wider.
   Not caught: a secret with no shape at all (one plain word as a file's first line, in a file with an innocent name). */
const NAME_WORDS = ['secrets?', 'tokens?', 'credentials?', 'creds?', 'passwords?', 'passwd', 'passphrases?', 'passcodes?', 'pw', 'pwd', 'pass',
  'keys?', 'keyfile', 'keychain', 'env', 'dotenv', 'envvars?', 'wallets?', 'seed', 'seeds', 'mnemonics?', 'logins?', 'auth', '2fa', 'otp', 'totp',
  'pem', 'ssh', 'netrc', 'jwt', 'bearer', 'cookies?', 'vault', 'kubeconfig', 'htpasswd', 'pins?', 'keys?[0-9]+', 'keystore', 'authkey'];
const SECRET_NAME = new RegExp('(^|[^a-z0-9])(' + NAME_WORDS.join('|') + ')($|[^a-z0-9])'
  + '|secret|credential|passw|passphrase|(api|ssh|access|private|signing|master|encryption)[-_ .]?keys?|(recovery|backup)[-_ .]?(codes?|keys?|phrases?)|seed[-_ .]?phrase|id_(rsa|ed25519|ecdsa)', 'i');
// "key-findings.md" is the commonest report name there is: a key that is plainly the adjective keeps its line.
const KEY_ADJECTIVE = /(^|[^a-z0-9])keys?[-_ .]+(findings?|decisions?|points?|takeaways?|dates?|results?|facts?|questions?|risks?|metrics?|messages?|people|contacts?|learnings?|lessons?)/i;
function secretName(name) {
  const base = path.basename(String(name == null ? '' : name));
  if (!SECRET_NAME.test(base)) return false;
  if (/(api|ssh|access|private|signing|master|encryption|secret|license)[-_ .]?keys?/i.test(base)) return true;
  if (KEY_ADJECTIVE.test(base) && !SECRET_NAME.test(base.replace(/keys?/ig, ' '))) return false;
  return true;
}
/* What a line itself can say. Each rule names the shape review 5 found shown. */
const LINE_SECRET = [
  /[0-9a-f]{16,}/i,                                             // a hex key, bare or after words
  /(?=[A-Za-z0-9+\/_=]*[0-9])[A-Za-z0-9+\/_=]{16,}/,            // a run of key characters with a digit in it
  /(?=[A-Za-z0-9+\/_=-]*[0-9])(?=[A-Za-z0-9+\/_=-]*[A-Z])(?=[A-Za-z0-9+\/_=-]*[a-z])[A-Za-z0-9+\/_=-]{20,}/,   // the same with hyphens, mixed case
  /(^|[^a-z0-9])(pw|pwd|pass|passcode|passphrase|password|passwd|pin|login|logon|token|secret|key|credentials?|user(name)?|auth|seed|mnemonic|phrase|recovery)\s*[:=]\s*\S/i,   // "pw: x", "login: a / b", "Seed: ..."
  /(^|[^a-z0-9])(pw|pwd|pass|passcode|passphrase|password|passwd|token|secret|key)\s+(?=\S*[0-9])\S{6,}/i,   // "password hunter22", "API key ab12cd34"
  /(^|[^a-z0-9])(pw|pwd|passcode|passphrase|password|passwd)\s+(is|was)\s+\S/i,   // "my password is hunter"
  /[A-Za-z][\w.-]*:(?![\/\s])(?=\S*[0-9$])\S{4,}/,              // "admin:hunter2", "curl -u a:b", an htpasswd line
  /^\S+:\s+(?!\d{4}-\d{2}-\d{2}$)(?=\S*[^A-Za-z\s])\S{6,}$/,    // the whole line is "service: value" (a plain date is not one)
  /^(?:\S+(?: \S+)?:\s*)?(?:(?:\d+[.)]\s*)?[a-z]{3,8}[\s,;]+){11,}(?:\d+[.)]?\s*)?[a-z]{0,8}[.\u2026]?$/i,   // twelve or more bare short words, any case, labelled, numbered or comma'd: a seed phrase
  /\bmachine\s+\S+\s+login\b/i,                                 // a netrc line
];
/* A key written in groups ("3f9a 1c7b ...", "aa:bb:cc", a card number): four or more hex groups holding a digit and
   16 or more hex characters in all. A date and time has fewer. */
const GROUPED = /\b[0-9a-f]{2,}(?:[-:. ][0-9a-f]{2,}){3,}\b/ig;   // whole groups: "Updated 2026-12-03 20:15:42" does not lend its "ed"
function groupedKey(line) {
  for (const m of line.match(GROUPED) || []) {
    const hex = m.replace(/[^0-9a-f]/ig, '');
    if (hex.length >= 16 && /[0-9]/.test(hex)) return true;
  }
  return false;
}
function lineLooksSecret(line) { return LINE_SECRET.some((re) => re.test(line)) || groupedKey(line); }
let REDACTOR;   // undefined: not built yet; null: it could not be built
function looksPrivate(line, redactor) {
  let r = redactor;
  if (r === undefined) {
    if (REDACTOR === undefined) { try { REDACTOR = require('./diagredact').makeRedactor(); } catch { REDACTOR = null; } }
    r = REDACTOR;
  }
  if (!r || typeof r.redactText !== 'function') return true;
  try {
    if (r.redactText(line) !== line) return true;
    return false;
  } catch { return true; }
}
/* The line as it may be shown: '' when the name or the line itself says it may be a secret. `redactor` is for tests. */
function shownLine(name, line, redactor) {
  if (typeof line !== 'string' || !line || line.length > MAX_LINE + 1) return '';   // only a tidied line (the rules are quadratic in its length)
  if (secretName(name)) return '';
  if (lineLooksSecret(line)) return '';
  return looksPrivate(line, redactor) ? '' : line;
}

/* The line for the file at `abs`, read from its first HEAD_BYTES. Only a regular file is read, and never through a
   link: the open does not follow one or wait on a FIFO where the platform has those flags, and on every platform the
   file that was OPENED must be a regular file and the same one that was looked at (`deps.st`, the caller's own walk of
   the listing, or else this function's own look), so a file swapped between the look and the open gives no line
   (review 1). Never throws. */
function lineOf(abs, deps) {
  const io = (deps && deps.fs) || fs;
  if (typeof abs !== 'string' || !path.isAbsolute(abs) || !kindOf(abs)) return '';
  let fd = null;
  try {
    /* kosmos#11057: this function's own look is exact (bigint): an NTFS file id is 64 bits and a number keeps 53, so two
       files can share a number id (#7229) and a file swapped in between the look and the open would pass. */
    const looked = (deps && deps.st) || io.lstatSync(abs, { bigint: true });
    if (!looked || typeof looked.isFile !== 'function' || !looked.isFile()) return '';
    fd = io.openSync(abs, fs.constants.O_RDONLY | (NOFOLLOW || 0) | (NONBLOCK || 0));
    /* kosmos#11057: the opened file's id as exact as the look's. A caller with its own exact reader passes it
       (projects.exactOpenedStat, so projects.sameOpenedFile compares the exact id on BOTH sides; with a number stat
       here that rule fell back to number ids). Otherwise a bigint stat when the look was one. */
    const st = deps && typeof deps.opened === 'function' ? deps.opened(io.fstatSync(fd), fd)
      : io.fstatSync(fd, typeof looked.ino === 'bigint' ? { bigint: true } : undefined);
    // The caller's own same-file rule where it has one (projects.sameOpenedFile knows Windows' file ids).
    const same = deps && typeof deps.same === 'function' ? deps.same : (a, b) => a.ino === b.ino && a.dev === b.dev;
    if (!st.isFile() || !same(looked, st)) return '';
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = io.readSync(fd, buf, 0, HEAD_BYTES, 0);
    if (!(n > 0)) return '';
    let text = buf.subarray(0, n).toString('utf8');
    // The cut can fall inside a line or a character: when more of the file follows, the last partial line is dropped.
    if (n === HEAD_BYTES && st.size > HEAD_BYTES) { const at = text.lastIndexOf('\n'); if (at > 0) text = text.slice(0, at); }
    return shownLine(abs, lineOfText(abs, text), deps && deps.redactor);
  } catch { return ''; } finally {
    if (fd !== null) { try { io.closeSync(fd); } catch { /* closed */ } }
  }
}

module.exports = { lineOf, lineOfText, shownLine, secretName, kindOf, HEAD_BYTES, MAX_LINE, LINE_SCAN };
