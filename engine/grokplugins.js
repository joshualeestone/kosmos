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
 * ZERO ENGINE DEPENDENCIES beyond node builtins and securewrite: the supervisor passes every path.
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

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/**
 * Every plugin name Claude Code knows in these places, sorted, each once. Enabled or not: a plugin switched off today
 * can be switched on between two launches, and naming one Grok would not have loaded costs nothing.
 *   claudeHomes: folders holding settings.json, settings.local.json and plugins/installed_plugins.json
 *   workdir:     the agent's work folder (its .claude/settings.json and settings.local.json can enable plugins too)
 */
function claudePluginNames(claudeHomes, workdir) {
  const names = new Set();
  const take = (obj) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const k of Object.keys(obj)) { const n = bareName(k); if (n) names.add(n); }
  };
  const settingsIn = (dir) => {
    for (const f of ['settings.json', 'settings.local.json']) {
      const j = readJson(path.join(dir, f));
      if (j) take(j.enabledPlugins);
    }
  };
  for (const home of claudeHomes || []) {
    if (!home) continue;
    settingsIn(home);
    const inst = readJson(path.join(home, 'plugins', 'installed_plugins.json'));
    if (inst) take(inst.plugins);
  }
  if (workdir) settingsIn(path.join(workdir, '.claude'));
  return [...names].sort();
}

/* The text of a TOML table header line, or null: "[plugins]" gives "plugins". An array-of-tables line gives null. */
function tableName(line) {
  const m = /^\s*\[([^\[\]]+)\]\s*(#.*)?$/.exec(line);
  if (!m) return null;
  return m[1].split('.').map((p) => p.trim().replace(/^(["'])(.*)\1$/, '$2')).join('.');
}

/* Where the array that opens on lines[i] ends: the index of its last line. Brackets inside strings do not count. */
function arrayEnd(lines, i, from) {
  let depth = 0; let seen = false;
  for (let k = i; k < lines.length; k++) {
    const s = k === i ? lines[k].slice(from) : lines[k];
    let q = null;
    for (let c = 0; c < s.length; c++) {
      const ch = s[c];
      if (q) { if (ch === '\\' && q === '"') c++; else if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") q = ch;
      else if (ch === '#') break;
      else if (ch === '[') { depth++; seen = true; }
      else if (ch === ']') { depth--; if (seen && depth === 0) return k; }
    }
  }
  return -1;
}

function stringsIn(text) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1] !== undefined) { try { out.push(JSON.parse('"' + m[1] + '"')); } catch { out.push(m[1]); } } else out.push(m[2]);
  }
  return out;
}

function listLine(names) {
  return 'disabled = [' + names.map((n) => JSON.stringify(n)).join(', ') + ']';
}

/**
 * `text` (a config.toml, or '' for none) with every name in `names` under [plugins] disabled, keeping the names and
 * everything else already there. Returns { text, changed } or { refused: 'why' } for a form this does not edit.
 */
function mergeDisabled(text, names) {
  const src = String(text || '');
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const lines = src === '' ? [] : src.split(/\r?\n/);
  let table = '';
  let head = -1; let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const t = tableName(lines[i]);
    if (t !== null) {
      if (head >= 0 && end === lines.length) end = i;
      table = t;
      if (t === 'plugins') {
        if (head >= 0) return { refused: 'the file has two [plugins] tables' };
        head = i;
      }
      continue;
    }
    if (/^\s*\[\[/.test(lines[i])) { if (head >= 0 && end === lines.length) end = i; table = '[[]]'; continue; }
    if (table === '' && /^\s*(plugins|"plugins"|'plugins')\s*(\.|=)/.test(lines[i])) {
      return { refused: 'the file sets plugins as a dotted key or an inline table' };
    }
  }
  if (head < 0) {
    if (!names.length) return { text: src, changed: false };
    const body = src === '' || /\r?\n$/.test(src) ? src : src + eol;
    return { text: body + (body === '' ? '' : eol) + '[plugins]' + eol + listLine(names) + eol, changed: true };
  }
  for (let i = head + 1; i < end; i++) {
    const m = /^(\s*)(disabled|"disabled"|'disabled')\s*=\s*/.exec(lines[i]);
    if (!m) continue;
    if (lines[i][m[0].length] !== '[') return { refused: 'plugins.disabled is not a list' };
    const last = arrayEnd(lines, i, m[0].length);
    if (last < 0 || last >= end) return { refused: 'the plugins.disabled list never closes' };
    const had = stringsIn(lines.slice(i, last + 1).join('\n').slice(m[0].length));
    const all = [...new Set([...had, ...names])];
    if (all.length === had.length) return { text: src, changed: false };
    const out = [...lines.slice(0, i), m[1] + listLine(all), ...lines.slice(last + 1)];
    return { text: out.join(eol), changed: true };
  }
  if (!names.length) return { text: src, changed: false };
  const out = [...lines.slice(0, head + 1), listLine(names), ...lines.slice(head + 1)];
  return { text: out.join(eol), changed: true };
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
    const st = fs.statSync(configPath);
    if (!st.isFile()) return { written: false, because: 'the config path is not a file' };
    mode = st.mode & 0o777;
    text = fs.readFileSync(configPath, 'utf8');
  } catch (e) {
    if (!e || e.code !== 'ENOENT') return { written: false, because: 'the config file could not be read' };
  }
  const r = mergeDisabled(text, names);
  if (r.refused) return { written: false, because: r.refused };
  if (!r.changed) return { written: true, changed: false, count: names.length };
  try {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    /* Through securewrite, as engine/groksettings.js writes its file: a temp name no other writer has, flushed before
       the rename, never an in-place write (the raw-write guard, kosmos#8718), and an existing file keeps its mode. */
    securewrite.writeSecret(configPath, r.text, mode, { atomicOnly: true, ownTempsOnly: true, umaskDefault: true });
  } catch {
    return { written: false, because: 'the config file could not be written' };
  }
  return { written: true, changed: true, count: names.length };
}

module.exports = { bareName, claudePluginNames, mergeDisabled, ensureDisabled };

/* The supervisor's call: node grokplugins.js <workdir> <claude home> [<another claude home> ...]
   Prints nothing when all is well; a reason on stderr, and exit 1, when the list could not be written. */
if (require.main === module) {
  const [workdir, ...homes] = process.argv.slice(2);
  if (!workdir) { process.stderr.write('kosmos#9897: no work folder given, so the Claude plugins were not named as off for Grok\n'); process.exit(1); }
  const names = claudePluginNames(homes, workdir);
  const r = ensureDisabled(path.join(workdir, '.grok', 'config.toml'), names);
  if (!r.written) { process.stderr.write('kosmos#9897: the Claude plugins were not named as off for Grok: ' + r.because + '\n'); process.exit(1); }
}
