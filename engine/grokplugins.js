'use strict';

/**
 * A Kosmos Grok agent never gets the person's Claude Code plugins (kosmos#9897; Splinter's ruling, 2026-12-04 12:11).
 *
 * Grok loads every plugin the person has enabled for Claude Code: its commands and skills, and it starts the plugin's
 * MCP server. The launcher's compat switches (GROK_CLAUDE_*_ENABLED) do not cover plugins; Grok's own guide says so,
 * and a closed run measured it (grok 1.0.100: 18 slash commands with the switches set, 16 with the plugins named).
 * Grok has no switch that refuses all outside plugins at once. Its only control is a list of names:
 *
 *     [plugins]
 *     disabled = ["discord", "swift-lsp"]
 *
 * So before EVERY launch the supervisor runs this file, which reads the plugin names Claude Code knows now and writes
 * them into the agent's own work folder, `<workdir>/.grok/config.toml` (measured: Grok reads the list from there as it
 * does from its home). The work folder and not the Grok home, because a default-account agent's home is the person's
 * own ~/.grok, and a list written there would change their own Grok too.
 *
 * WHAT THIS CANNOT DO, stated so nobody reads it as more:
 *   - A list of names passes a name it does not hold. A plugin the person enables for Claude AFTER a launch reaches
 *     that running agent's next Grok start only if the list was rewritten first; writing at every launch narrows the
 *     gap to "enabled between two launches of the same agent". It does not close it.
 *   - It reads names from Claude's settings and its installed-plugins record. A plugin Grok finds some other way
 *     (a folder no record names) is not listed.
 *   - A `plugins` table written in a form this file does not edit (a dotted key, an inline table) is left alone and
 *     reported; the agent still launches.
 *
 * ZERO ENGINE DEPENDENCIES beyond node builtins and securewrite: the supervisor passes the work folder and the
 * Claude folders; the folders above the work folder and the managed settings path are worked out here.
 */

const fs = require('node:fs');
const path = require('node:path');
const securewrite = require('./securewrite');

/* A plugin is recorded as "name@marketplace"; Grok's list holds the bare name. */
function bareName(key) {
  const s = String(key || '');
  const at = s.lastIndexOf('@');
  return (at > 0 ? s.slice(0, at) : s).trim();
}

/* A name this writes: 1 to 200 characters, none a control character, a DEL or half of a surrogate pair (a string TOML
   would reject). Real plugin names are plain words; anything else is left out and counted. */
function saneName(name) {
  if (typeof name !== 'string' || name.length < 1 || name.length > 200) return false;
  for (const ch of name) {   // by character, so a whole pair (an emoji) passes and only a lone half fails
    const c = ch.codePointAt(0);
    if (c < 0x20 || c === 0x7f || (c >= 0xd800 && c <= 0xdfff)) return false;
  }
  return true;
}

/* { ok, value }: ok false when the file is there and could not be read as JSON (a byte order mark is allowed). */
function readJson(file) {
  let raw;
  try {
    /* Only a plain file is opened: reading a named pipe put there would never return and would hold the launch (review 4). */
    if (!fs.statSync(file).isFile()) return { ok: false, value: null };
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) { return { ok: !e || e.code === 'ENOENT' || e.code === 'ENOTDIR', value: null }; }
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
  try { return { ok: true, value: JSON.parse(raw) }; } catch { return { ok: false, value: null }; }
}

/* Where Claude Code keeps settings an administrator set for the whole computer. */
function managedSettings() {
  if (process.platform === 'darwin') return ['/Library/Application Support/ClaudeCode/managed-settings.json'];
  if (process.platform === 'win32') return ['C:\\Program Files\\ClaudeCode\\managed-settings.json'];
  return ['/etc/claude-code/managed-settings.json'];
}

/**
 * { names, unread, skipped }. names: every plugin name Claude Code knows in these places, sorted, each once. Enabled
 * or not: a plugin switched off today can be switched on between two launches, and naming one Grok would not have
 * loaded costs nothing. unread: files that are there and could not be read (their plugins are NOT in names; the
 * caller says so). skipped: how many names were left out as not writable (saneName).
 *   claudeHomes: folders holding settings.json, settings.local.json and plugins/installed_plugins.json
 *   workdir:     the agent's work folder. Its .claude/settings*.json can enable plugins, and so can the same files in
 *                every folder above it (Claude Code reads a project's settings from above), and the managed settings.
 */
function claudePlugins(claudeHomes, workdir, managed = managedSettings()) {
  const names = new Set(); const unread = []; let skipped = 0;
  const take = (obj) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const k of Object.keys(obj)) {
      const nm = bareName(k);
      if (!nm) { skipped++; continue; }
      if (saneName(nm)) names.add(nm); else skipped++;
    }
  };
  const settings = (file) => {
    const j = readJson(file);
    if (!j.ok) unread.push(file);
    else if (j.value) take(j.value.enabledPlugins);
  };
  const settingsIn = (dir) => { settings(path.join(dir, 'settings.json')); settings(path.join(dir, 'settings.local.json')); };
  for (const home of claudeHomes || []) {
    if (!home) continue;
    settingsIn(home);
    const file = path.join(home, 'plugins', 'installed_plugins.json');
    const inst = readJson(file);
    if (!inst.ok) unread.push(file);
    else if (inst.value) take(inst.value.plugins);
  }
  if (workdir) {
    let dir = path.resolve(workdir);
    for (let up = 0; up < 64; up++) {
      settingsIn(path.join(dir, '.claude'));
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  for (const file of managed || []) settings(file);
  return { names: [...names].sort(), unread: [...new Set(unread)], skipped };   // a file reached by two routes is said once
}

/* A name as a TOML basic string. JSON's escapes are TOML's for everything saneName lets through. */
function tomlString(name) { return JSON.stringify(name); }

/**
 * A reader of TOML just deep enough to edit ONE list in place (review 1: the first version worked line by line, and a
 * comment, a nested list or a multi-line string each made it miss a name, drop one, or write a file TOML rejects).
 * It walks the file statement by statement and knows comments, the four kinds of string, lists and inline tables to
 * any depth, and table headings. It finds the [plugins] table and its `disabled` list, reads the strings the list
 * holds (and only those: a name in a comment is not disabled), and remembers where a new name can be put.
 * Anything it cannot read is { refused }: the caller then writes nothing.
 */
function readToml(src) {
  const n = src.length;
  const refused = (why) => ({ refused: why });
  const isNl = (k) => src[k] === '\n' || (src[k] === '\r' && src[k + 1] === '\n');
  const ws = (k) => { while (k < n && (src[k] === ' ' || src[k] === '\t')) k++; return k; };
  const comment = (k) => { while (k < n && !isNl(k)) k++; return k; };
  /* The text of a basic string's body as TOML reads it, or null for an escape TOML does not have (review 2: this
     used JSON's reader, which has no \U and no line-ending backslash, and fell back to the raw text). */
  const unescape = (body, multi) => {
    let out = '';
    for (let p = 0; p < body.length; p++) {
      const c = body[p];
      if (c !== '\\') { out += c; continue; }
      const d = body[++p];
      if (d === 'b') out += '\b'; else if (d === 't') out += '\t'; else if (d === 'n') out += '\n';
      else if (d === 'f') out += '\f'; else if (d === 'r') out += '\r'; else if (d === '"') out += '"'; else if (d === '\\') out += '\\';
      else if (d === 'u' || d === 'U') {
        const len = d === 'u' ? 4 : 8;
        const hex = body.slice(p + 1, p + 1 + len);
        if (hex.length !== len || /[^0-9A-Fa-f]/.test(hex)) return null;
        const cp = parseInt(hex, 16);
        if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
        out += String.fromCodePoint(cp); p += len;
      } else if (multi && d !== undefined && /^[ \t]*\r?\n/.test(body.slice(p))) {
        const m = /^[ \t\r\n]*/.exec(body.slice(p));   // a backslash ending a line takes the line break and the blanks after it
        p += m[0].length - 1;
      } else return null;
    }
    return out;
  };
  /* After a string that opens at k: { end, text } with the text as TOML reads it, or null. */
  const str = (k) => {
    const q = src[k];
    if (src.startsWith(q + q + q, k)) {
      let e = k + 3;
      for (;;) {
        e = src.indexOf(q + q + q, e);
        if (e < 0) return null;
        if (q === '"') { let b = 0; while (src[e - 1 - b] === '\\') b++; if (b % 2) { e++; continue; } }
        let extra = 0;
        while (extra < 2 && src[e + 3 + extra] === q) extra++;   // up to two more quotes may end the text itself
        e += extra;
        let body = src.slice(k + 3, e);
        if (body.startsWith('\r\n')) body = body.slice(2); else if (body.startsWith('\n')) body = body.slice(1);
        if (q === "'") return { end: e + 3, text: body };
        const text = unescape(body, true);
        return text === null ? null : { end: e + 3, text };
      }
    }
    let e = k + 1;
    while (e < n && src[e] !== q) {
      if (src[e] === '\n') return null;
      e += (q === '"' && src[e] === '\\') ? 2 : 1;
    }
    if (e >= n) return null;
    const body = src.slice(k + 1, e);
    if (q === "'") return { end: e + 1, text: body };
    const text = unescape(body, false);
    return text === null ? null : { end: e + 1, text };
  };
  /* A key at k: { parts, end }, or null. Bare or quoted parts, joined by dots. */
  const key = (k) => {
    const parts = [];
    for (;;) {
      k = ws(k);
      if (src[k] === '"' || src[k] === "'") {
        if (src.startsWith(src[k] + src[k] + src[k], k)) return null;
        const s = str(k); if (!s) return null;
        parts.push(s.text); k = s.end;
      } else {
        let e = k;
        while (e < n && /[A-Za-z0-9_-]/.test(src[e])) e++;
        if (e === k) return null;
        parts.push(src.slice(k, e)); k = e;
      }
      k = ws(k);
      if (src[k] !== '.') return { parts, end: k };
      k++;
    }
  };
  /* After the value at k, or -1. depth guards a file built to nest without end. */
  const value = (k, depth) => {
    if (depth > 64) return -1;
    const c = src[k];
    if (c === '"' || c === "'") { const s = str(k); return s ? s.end : -1; }
    if (c === '[') { const a = list(k, depth + 1); return a ? a.end : -1; }
    if (c === '{') {
      k++;
      for (;;) {
        while (k < n && (src[k] === ' ' || src[k] === '\t' || src[k] === ',' || isNl(k) || src[k] === '\r' || src[k] === '\n')) k++;
        if (k >= n) return -1;
        if (src[k] === '}') return k + 1;
        if (src[k] === '#') { k = comment(k); continue; }
        const ky = key(k); if (!ky) return -1;
        k = ws(ky.end); if (src[k] !== '=') return -1;
        k = value(ws(k + 1), depth + 1); if (k < 0) return -1;
      }
    }
    let e = k;
    while (e < n && !isNl(e) && src[e] !== ',' && src[e] !== ']' && src[e] !== '}' && src[e] !== '#') e++;
    const bare = src.slice(k, e);
    return bare.trim() === '' || /[\r"'=\[{]/.test(bare) ? -1 : e;   // a number, a date or a boolean holds none of these
  };
  /* The list that opens at k: { end, strings, at, last }. at: where a new item goes. last: 'open' (nothing in the list
     yet), 'value' (after an item) or 'comma' (after a comma). */
  function list(k, depth) {
    const strings = []; let at = k + 1; let last = 'open';
    k++;
    for (;;) {
      while (k < n && (src[k] === ' ' || src[k] === '\t' || src[k] === '\r' || src[k] === '\n')) k++;
      if (k >= n) return null;
      if (src[k] === '#') { k = comment(k); continue; }
      if (src[k] === ']') return { end: k + 1, strings, at, last };
      if (src[k] === ',') { if (last !== 'value') return null; k++; at = k; last = 'comma'; continue; }
      if (last === 'value') return null;   // two items with no comma between them
      if (src[k] === '"' || src[k] === "'") {
        const s = str(k); if (!s) return null;
        strings.push(s.text); k = s.end;
      } else {
        k = value(k, depth); if (k < 0) return null;
      }
      at = k; last = 'value';
    }
  }

  let k = 0; let inPlugins = false; let tables = 0; let headEnd = -1; let disabled = null; let rootLevel = true;
  const lineEnd = (e) => {   // after a statement: only blanks and a comment may follow on its line. Returns the next line's start, or -1.
    e = ws(e);
    if (src[e] === '#') e = comment(e);
    if (e >= n) return n;
    if (src[e] === '\r' && src[e + 1] === '\n') return e + 2;
    if (src[e] === '\n') return e + 1;
    return -1;
  };
  while (k < n) {
    k = ws(k);
    if (k >= n) break;
    if (src[k] === '\n') { k++; continue; }
    if (src[k] === '\r' && src[k + 1] === '\n') { k += 2; continue; }
    if (src[k] === '#') { k = comment(k); continue; }
    if (src[k] === '[') {
      const many = src[k + 1] === '[';
      const ky = key(k + (many ? 2 : 1));
      if (!ky || !src.startsWith(many ? ']]' : ']', ky.end)) return refused('a table heading could not be read');
      const next = lineEnd(ky.end + (many ? 2 : 1));
      if (next < 0) return refused('a table heading could not be read');
      const ours = ky.parts.length === 1 && ky.parts[0] === 'plugins';
      /* [plugins.disabled] or anything under it makes disabled a table: a list beside it is a file TOML rejects (review 2). */
      if (ky.parts.length > 1 && ky.parts[0] === 'plugins' && ky.parts[1] === 'disabled') return refused('plugins.disabled is not a list');
      if (ours && many) return refused('the file sets plugins as a list of tables');
      inPlugins = ours; rootLevel = false;
      if (ours) {
        if (++tables > 1) return refused('the file has two [plugins] tables');
        headEnd = next;
      }
      k = next; continue;
    }
    const ky = key(k);
    if (!ky) return refused('a line could not be read');
    let e = ws(ky.end);
    if (src[e] !== '=') return refused('a line could not be read');
    e = ws(e + 1);
    const top = ky.parts[0];
    if (rootLevel && top === 'plugins') return refused(ky.parts.length > 1 ? 'the file sets plugins as a dotted key or an inline table' : src[e] === '{' ? 'the file sets plugins as a dotted key or an inline table' : 'the file sets plugins as a value, not a table');
    if (inPlugins && top === 'disabled') {
      if (ky.parts.length > 1) return refused('plugins.disabled is not a list');
      if (disabled) return refused('the file sets plugins.disabled twice');
      if (src[e] !== '[') return refused('plugins.disabled is not a list');
      const a = list(e, 1);
      if (!a) return refused('the plugins.disabled list never closes, or could not be read');
      disabled = a; e = a.end;
    } else {
      e = value(e, 0);
      if (e < 0) return refused('a value could not be read');
    }
    const next = lineEnd(e);
    if (next < 0) return refused('a line could not be read');
    k = next;
  }
  return { headEnd, disabled };
}

function listLine(names) {
  return 'disabled = [' + names.map(tomlString).join(', ') + ']';
}

/**
 * `text` (a config.toml, or '' for none) with every name in `names` under [plugins] disabled. Only the missing names
 * are put in, at one place; every other byte of the file stays (its comments, its line endings, its byte order mark).
 * Returns { text, changed } or { refused: 'why' } for a file this cannot read or a form it does not edit.
 */
function mergeDisabled(text, names) {
  let src = String(text || '');
  let bom = '';
  if (src.charCodeAt(0) === 0xfeff) { bom = src[0]; src = src.slice(1); }
  const want = [...new Set((Array.isArray(names) ? names : []).filter(saneName))];
  const r = readToml(src);
  if (r.refused) return r;
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  if (r.disabled) {
    const had = new Set(r.disabled.strings);
    const missing = want.filter((nm) => !had.has(nm));
    if (!missing.length) return { text: bom + src, changed: false };
    const items = missing.map(tomlString).join(', ');
    const put = r.disabled.last === 'value' ? ', ' + items : r.disabled.last === 'comma' ? ' ' + items : items;
    return { text: bom + src.slice(0, r.disabled.at) + put + src.slice(r.disabled.at), changed: true };
  }
  if (!want.length) return { text: bom + src, changed: false };
  if (r.headEnd >= 0) {
    const before = src.slice(0, r.headEnd);
    const gap = before === '' || /\n$/.test(before) ? '' : eol;   // the heading was the file's last line, with no line break
    return { text: bom + before + gap + listLine(want) + eol + src.slice(r.headEnd), changed: true };
  }
  const body = src === '' || /\n$/.test(src) ? src : src + eol;
  return { text: bom + body + (body === '' ? '' : eol) + '[plugins]' + eol + listLine(want) + eol, changed: true };
}

/**
 * Make `configPath` name every plugin in `names` as disabled. Returns { written:true, changed, count } or
 * { written:false, because }. Never throws for an expected shape: the caller launches the agent either way and puts
 * the reason in the agent's log.
 */
function ensureDisabled(configPath, names) {
  let text = '';
  let mode = null;   // a new file takes the umask default, as a person's own config file does
  try {
    /* The .grok folder too: through a link to a folder the write would land somewhere else (review 2). */
    if (fs.lstatSync(path.dirname(configPath)).isSymbolicLink()) return { written: false, because: 'the .grok folder is a link' };
  } catch { /* not there yet: made below */ }
  try {
    /* lstat: a link is not followed. Writing through one would replace the link with a file and leave what it pointed
       at unchanged, which reads as written and is not (review 1). */
    const st = fs.lstatSync(configPath);
    if (st.isSymbolicLink()) return { written: false, because: 'the config path is a link' };
    if (!st.isFile()) return { written: false, because: 'the config path is not a file' };
    mode = st.mode & 0o777;
    /* Bytes first: a file that is not UTF-8 would be read with a stand-in character for each bad byte and written
       back that way, changing bytes this never meant to touch (review 3). Such a file is left alone. */
    const raw = fs.readFileSync(configPath);
    text = raw.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(raw)) return { written: false, because: 'the config file is not UTF-8 text' };
  } catch (e) {
    if (!e || e.code !== 'ENOENT') return { written: false, because: 'the config file could not be read' };
  }
  const want = [...new Set((Array.isArray(names) ? names : []).filter(saneName))];   // what mergeDisabled will take
  const r = mergeDisabled(text, want);
  if (r.refused) return { written: false, because: r.refused };
  if (!r.changed) return { written: true, changed: false, count: want.length };
  try {
    /* Only the .grok folder is made, never the work folder above it: an agent whose folder is gone gets no new one here. */
    try { fs.mkdirSync(path.dirname(configPath)); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; }
    /* Through securewrite, as engine/groksettings.js writes its file: a temp name no other writer has, flushed before
       the rename, never an in-place write (the raw-write guard, kosmos#8718), and an existing file keeps its mode. */
    securewrite.writeSecret(configPath, r.text, mode, { atomicOnly: true, ownTempsOnly: true, umaskDefault: true });
  } catch {
    return { written: false, because: 'the config file could not be written' };
  }
  return { written: true, changed: true, count: want.length };
}

/* The lines the agent's log gets. One copy, used by the Mac CLI below and by the Windows turn step
   (engine/win32keyed.js), so a wording change or a new step reaches both (kosmos#9933 follow-up). */
const NOT_NAMED = 'kosmos#9897: the Claude plugins were not named as off for Grok: ';
const UNREAD = 'kosmos#9897: a Claude settings file could not be read, so plugins named only there are NOT off for Grok: ';
const skippedLine = (n) => 'kosmos#9897: ' + n + ' plugin name(s) were left out as not writable';

/**
 * The whole step, for both launchers: read the Claude plugins from `homes` (the .claude folders, already chosen by the
 * caller) and name them all as off in `<workdir>/.grok/config.toml`. Writes nothing to stderr itself and never throws.
 * Returns { lines: what to say (unread settings files, names left out, or why nothing was written), read: whether the
 * Claude settings were read, written: whether the list is in the config file }.
 *
 * @param {string} workdir
 * @param {string[]} homes
 * @param {string[]} [managed]  seam: Claude Code's managed-settings files (undefined: claudePlugins' own default)
 */
function namePluginsOff(workdir, homes, managed) {
  const lines = [];
  let read = false;
  const fail = (why) => { lines.push(NOT_NAMED + why); return { lines, read, written: false }; };
  try {
    if (!workdir) return fail('no work folder given');
    let isDir = false;
    try { isDir = fs.statSync(workdir).isDirectory(); } catch { /* not there */ }
    if (!isDir) return fail('the work folder is not there');
    const found = claudePlugins(Array.isArray(homes) ? homes : [], workdir, managed);
    read = true;
    for (const file of found.unread) lines.push(UNREAD + file);
    if (found.skipped) lines.push(skippedLine(found.skipped));
    const w = ensureDisabled(path.join(workdir, '.grok', 'config.toml'), found.names);
    if (!w.written) return fail(w.because);
    return { lines, read, written: true };
  } catch (e) {
    /* The cause goes in the line: before this was shared, the Mac CLI's log got the stack trace (review 3). */
    return fail('the list could not be made (' + String((e && (e.code || e.message)) || e) + ')');
  }
}

module.exports = { bareName, saneName, claudePlugins, mergeDisabled, ensureDisabled, namePluginsOff, NOT_NAMED, UNREAD };

/* The supervisor's call: node grokplugins.js <workdir> <claude home> [<another claude home> ...]
   Prints nothing when all is well. On stderr, which the supervisor sends to the agent's log: a line for each Claude
   settings file that is there and could not be read, and how many plugin names were left out as not writable (the list
   is still written from the rest, exit 0); and the reason when the list could not be written or made, with the cause
   of anything unexpected (exit 1). exitCode, not exit(): the lines are written out before the process ends. */
if (require.main === module) {
  const [workdir, ...given] = process.argv.slice(2);
  const homes = [...new Set(given.filter(Boolean).map((h) => path.resolve(h)))];   // one folder given twice is read once
  const r = namePluginsOff(workdir, homes);
  for (const line of r.lines) process.stderr.write(line + '\n');
  if (!r.written) process.exitCode = 1;
}
