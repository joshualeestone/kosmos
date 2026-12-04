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
const KINDS = { '.md': 'markdown', '.markdown': 'markdown', '.mdx': 'markdown', '.txt': 'text', '.text': 'text', '.html': 'html', '.htm': 'html' };

function kindOf(name) {
  const ext = path.extname(String(name == null ? '' : name)).toLowerCase();
  return Object.prototype.hasOwnProperty.call(KINDS, ext) ? KINDS[ext] : null;
}

/* Text for one line: control characters, bidi marks, zero-width and tag characters removed (a line is shown in a list
   that speaks in Kosmos's voice), runs of space made one, cut to MAX_LINE on a whole word where one is near. */
function tidy(raw) {
  const s = String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]|\udb40[\udc00-\udc7f]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  if (s.length <= MAX_LINE) return s;
  const cut = s.slice(0, MAX_LINE - 1);
  const at = cut.lastIndexOf(' ');
  return (at > MAX_LINE * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.-]+$/, '') + '\u2026';
}

// Markdown's inline marks around words, so "# **Plan** for `Q3`" reads "Plan for Q3". Links keep their words.
function plainMarkdown(s) {
  return String(s)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/<[^>]{0,200}>/g, ' ');
}

function markdownLine(text) {
  const lines = String(text).split(/\r?\n/);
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
    const h = l.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (h) { const said = tidy(plainMarkdown(h[1])); if (said) return said; continue; }
    // A line underlined with === or --- is a heading too.
    if (l.trim() && lines[i + 1] !== undefined && /^\s{0,3}(=+|-{2,})\s*$/.test(lines[i + 1]) && !/^\s*([-*+]|\d+\.)\s/.test(l)) {
      const said = tidy(plainMarkdown(l)); if (said) return said;
    }
    if (!first) {
      // Not a rule, a comment, a table's edge or a bare list mark: the first line with words in it.
      const words = tidy(plainMarkdown(l.replace(/^\s*(>+|[-*+]|\d+\.)\s+/, '')));
      if (words && /[\p{L}\p{N}]/u.test(words)) first = words;
    }
  }
  return first;
}

function textLine(text) {
  for (const l of String(text).split(/\r?\n/)) {
    const words = tidy(l);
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

/* The line for the file at `abs`, read from its first HEAD_BYTES. Only a regular file is opened, and never through a
   link (O_NOFOLLOW where the platform has it): the caller's listing already left links out, and this does not rely on
   that. Never throws. */
function lineOf(abs, deps) {
  const io = (deps && deps.fs) || fs;
  if (typeof abs !== 'string' || !path.isAbsolute(abs) || !kindOf(abs)) return '';
  let fd = null;
  try {
    const st = io.lstatSync(abs);
    if (!st.isFile()) return '';
    fd = io.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = io.readSync(fd, buf, 0, HEAD_BYTES, 0);
    if (!(n > 0)) return '';
    let text = buf.subarray(0, n).toString('utf8');
    // The cut can fall inside a line or a character: when more of the file follows, the last partial line is dropped.
    if (n === HEAD_BYTES && st.size > HEAD_BYTES) { const at = text.lastIndexOf('\n'); if (at > 0) text = text.slice(0, at); }
    return lineOfText(abs, text);
  } catch { return ''; } finally {
    if (fd !== null) { try { io.closeSync(fd); } catch { /* closed */ } }
  }
}

module.exports = { lineOf, lineOfText, kindOf, HEAD_BYTES, MAX_LINE };
