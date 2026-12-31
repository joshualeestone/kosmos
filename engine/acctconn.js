'use strict';

/*
 * kosmos#12022: the connectors in the person's own Claude account, for the Connections tab.
 *
 * A connector added on claude.ai or in the Claude app works inside an agent's session, but no file Kosmos reads holds
 * it (engine/roomconnections.js says so), so the tab never showed it. The one reader is Claude Code itself:
 * `claude mcp list` prints each account connector as `claude.ai <name>: <url> - <state>` (measured on 2.1.358).
 *
 * WHY A CACHE, AND WHY IT IS NOT THE SHELF'S RULE. `claude mcp list` health-checks every server it prints, so it is
 * never run because the tab opened (Splinter, 12-30 17:58). The page reads what was last saved here; a fresh read runs
 * only on a Refresh press or on the board's slow timer (REFRESH_MS). That is the opposite of readConnectionsShelf,
 * which keeps no window because a stale "not connected" there would be a false claim about a key. Here the saved list
 * carries the time it was read, and the page shows it, so an old answer says it is old.
 *
 * WHY AN EMPTY FOLDER OF OUR OWN. Run in a folder Claude Code has never trusted, `claude mcp list` starts no local
 * (stdio) server, user or plugin, and marks them "Not checked"; only the account's remote connectors are checked. In
 * a project folder it would start every plugin server (the Discord plugin among them) as a side effect, and report
 * "Disabled for this project" for a connector the person only turned off in that one folder (both measured 12-30).
 * The folder is ours, under store.ROOT, and nothing ever runs `claude` interactively in it, so it stays untrusted.
 *
 * WHICH ACCOUNT. One read per Claude account Kosmos knows (accounts.list()). The default account runs with
 * CLAUDE_CONFIG_DIR REMOVED, never set to ~/.claude: that path makes Claude read a decoy config inside the folder
 * (engine/accounts.js, the note at checkLive). Any other account runs with its own folder.
 *
 * NAMES ONLY. A server URL can carry a key, so only the name and its state are kept; the URL never reaches the disk
 * or the page. An output whose shape we do not recognise reads as "could not read", never as "none": the format is
 * Claude Code's human-readable text, not a contract, and a parser that silently matched nothing would say the person
 * has no connectors.
 *
 * Never throws to a caller.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const store = require('./store');

const REFRESH_MS = 6 * 60 * 60 * 1000;
const RUN_TIMEOUT_MS = 60 * 1000;
const MAX_ROWS = 60;
const MAX_NAME = 80;
const MAX_ACCOUNTS = 20;

/* The states a row can have, as the page words them. Keep the keys fixed: the page and the tests switch on them. */
const STATES = Object.freeze({ on: 'On', off: 'Off', 'needs-sign-in': 'Needs sign-in', failed: 'Not responding', unknown: 'Unknown' });

function file() { return path.join(store.ROOT, 'acctconn.json'); }
function runDir() { return path.join(store.ROOT, 'acctconn-run'); }

function clean(v, max) {
  // eslint-disable-next-line no-control-regex
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]+/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

/* One state word from what follows the last " - " on a line. Disabled is tested before connected, and "needs" before
   both, so "Disabled", "Needs authentication" and "Failed to connect" never read as on. */
function stateOf(words) {
  const w = String(words || '').replace(/^[^A-Za-z]+/, '').toLowerCase();
  if (/^disabled\b/.test(w)) return 'off';
  if (/^needs\b|authenticat/.test(w)) return 'needs-sign-in';
  if (/^failed\b|^error\b|^disconnected\b/.test(w)) return 'failed';
  if (/^connected\b/.test(w)) return 'on';
  return 'unknown';
}

/* The output of `claude mcp list`, read. { ok: true, rows } when the output has a shape we know (rows may be empty:
   an account with no connectors), { ok: false } otherwise. */
const HEADER_RE = /^(Checking MCP server health|No MCP servers configured)/m;
const LINE_RE = /^claude\.ai (.+?): .* - (.+)$/;
function parse(text) {
  const s = String(text == null ? '' : text);
  if (!HEADER_RE.test(s)) return { ok: false };
  const rows = [];
  const seen = new Set();
  for (const raw of s.split(/\r?\n/)) {
    const m = LINE_RE.exec(raw.trim());
    if (!m) continue;
    const name = clean(m[1], MAX_NAME);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    rows.push({ name, state: stateOf(m[2]) });
    if (rows.length >= MAX_ROWS) break;
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, rows };
}

/* What the page and the CLI read: the saved list, never a fresh run. { at, accounts } or { at: null, accounts: [] }. */
function read() {
  try {
    const j = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!j || typeof j.at !== 'number' || !Array.isArray(j.accounts)) return { at: null, accounts: [] };
    return { at: j.at, accounts: j.accounts };
  } catch { return { at: null, accounts: [] }; }
}

/* What GET /api/connections/account answers: the saved list, and whether this computer has a Claude account at all (a
   disk read: accounts.list() reads each folder's config, never the network), so a computer with none shows no box. */
function view(deps) {
  let hasAccount = false;
  try {
    const list = deps && typeof deps.accounts === 'function' ? deps.accounts() : require('./accounts').list();
    hasAccount = (Array.isArray(list) ? list : []).some((r) => r && typeof r.dir === 'string' && r.dir && r.apiKey !== true);
  } catch { hasAccount = false; }
  return { ...read(), hasAccount };
}

function due(now) {
  const at = read().at;
  return at == null || (now == null ? Date.now() : now) - at >= REFRESH_MS;
}

/* Run `claude mcp list` once for one account. Resolves { stdout } or { stdout: '', err }; never rejects. */
function runList(row, deps) {
  if (deps && typeof deps.run === 'function') return Promise.resolve().then(() => deps.run(row)).catch((err) => ({ stdout: '', err }));
  return new Promise((resolve) => {
    let bin;
    try { bin = require('./runners').resolveBin('claude').bin; } catch (err) { resolve({ stdout: '', err }); return; }
    const cwd = runDir();
    try { fs.mkdirSync(cwd, { recursive: true }); } catch (err) { resolve({ stdout: '', err }); return; }
    const env = { ...process.env };
    delete env.CLAUDE_CONFIG_DIR;
    if (!row.isDefault) env.CLAUDE_CONFIG_DIR = row.dir;
    execFile(bin, ['mcp', 'list'], { env, cwd, timeout: RUN_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      resolve({ stdout: String(stdout || ''), err: err || null });
    });
  });
}

/* One account's answer, as saved. The folder path is not saved: the label names it, as Settings does. */
async function readAccount(row, deps) {
  const out = await runList(row, deps);
  const p = parse(out && out.stdout);
  return {
    label: row.isDefault ? null : clean(row.label, MAX_NAME) || null,
    isDefault: row.isDefault === true,
    ok: p.ok,
    rows: p.ok ? p.rows : [],
  };
}

let inflight = null;
/* Read every account again and save the answer. One run at a time: a second press while one runs joins it. */
function refresh(deps) {
  if (inflight) return inflight;
  inflight = (async () => {
    let rows = [];
    try {
      const list = deps && typeof deps.accounts === 'function' ? deps.accounts() : require('./accounts').list();
      rows = (Array.isArray(list) ? list : []).filter((r) => r && typeof r.dir === 'string' && r.dir && r.apiKey !== true).slice(0, MAX_ACCOUNTS);
    } catch { rows = []; }
    const accounts = [];
    for (const r of rows) accounts.push(await readAccount(r, deps));   // one at a time: each run is a health check
    const saved = { at: deps && typeof deps.now === 'function' ? deps.now() : Date.now(), accounts };
    try {
      fs.mkdirSync(path.dirname(file()), { recursive: true });
      const tmp = file() + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(saved), { mode: 0o600 });
      fs.renameSync(tmp, file());
    } catch { /* the page keeps the last saved list */ }
    return saved;
  })().finally(() => { inflight = null; });
  return inflight;
}

module.exports = { REFRESH_MS, STATES, file, runDir, parse, stateOf, read, view, due, refresh };
