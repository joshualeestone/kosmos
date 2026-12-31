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
 * WHY A FRESH FOLDER OUTSIDE THE HOME FOLDER. Run in a folder Claude Code does not trust, `claude mcp list` starts no
 * local (stdio) server, user or plugin, and marks them "Not checked"; only the account's remote connectors are checked.
 * In a trusted folder it starts every plugin server (the Discord plugin among them) as a side effect, and reports
 * "Disabled for this project" for a connector the person only turned off in that one folder. Trust is inherited: a
 * fresh empty folder under a home folder the person once trusted started the Discord plugin; from an untrusted folder a
 * user-scope stdio server was not started, and in a trusted one it was (marker-file server, a throwaway config; all
 * measured 12-30, Claude Code 2.1.358). So each run gets a new empty folder, removed afterwards, in the first base
 * folder (runBases) no trusted folder covers. On a Mac and Linux the system temp folder is outside the home folder; on
 * Windows it is inside it (AppData), so ProgramData and the Public folder are tried first. When every base is covered,
 * the run is refused and the account reads could-not-read.
 *
 * WHICH ACCOUNT. One read per Claude account Kosmos knows (accounts.list()). The default account runs with
 * CLAUDE_CONFIG_DIR REMOVED, never set to ~/.claude: that path makes Claude read a decoy config inside the folder
 * (engine/accounts.js, the note at checkLive). Any other account runs with its own folder.
 *
 * WHOSE SIGN-IN. The run gets the board's environment minus the variables that would make `claude` use another sign-in
 * or turn account connectors off (AUTH_ENV), so each account answers for itself.
 *
 * "NONE" ONLY WHEN IT IS KNOWN. When the connector list cannot be fetched (a lapsed sign-in, a network blip), Claude
 * Code prints the header and no `claude.ai` line, exactly as for an account with none. So an empty answer reads as
 * "None" only when the account's config has never recorded a connected account connector (claudeAiMcpEverConnected);
 * otherwise it is could-not-read. A person who removed every connector they once had sees "Could not read", never a
 * false "None".
 *
 * NAMES ONLY. A server URL can carry a key, so only the name and its state are kept; the URL never reaches the disk
 * or the page. An output whose shape we do not recognise reads as "could not read", never as "none": the format is
 * Claude Code's human-readable text, not a contract, and a parser that silently matched nothing would say the person
 * has no connectors.
 *
 * NOT ON A TEST BOARD. The real run happens only where engine/claudesignout.js would run its real logout
 * (mayRunForReal: live execution on, not a test board or dry run, the real home). That also keeps Kosmos's home and the
 * process HOME one folder, so the default account Kosmos lists is the one `claude` reads with CLAUDE_CONFIG_DIR
 * removed. Elsewhere the run answers could-not-read and nothing is started.
 *
 * Never throws to a caller.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const store = require('./store');
const { envDelete, envSet } = require('./win32env');   // #5386: on Windows any spelling of the name counts

const REFRESH_MS = 6 * 60 * 60 * 1000;
const RUN_TIMEOUT_MS = 60 * 1000;
const MAX_ROWS = 60;
const MAX_NAME = 80;
const MAX_ACCOUNTS = 20;

/* The states a row can have, and their words. Keep the keys fixed: the page keeps the same words (CA_WORDS) and
   server.acctconn-12022.test.js checks the two agree. */
const STATES = Object.freeze({ on: 'On', off: 'Off', 'needs-sign-in': 'Needs sign-in', failed: 'Not responding', unknown: 'Unknown' });

function file() { return path.join(store.ROOT, 'acctconn.json'); }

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
const LINE_RE = /^claude\.ai (.+?): (.*)$/;
/* The state is what follows the last " - " (a URL holds no space); a line with no URL starts its rest with "- ". */
function stateWords(rest) {
  const i = rest.lastIndexOf(' - ');
  if (i >= 0) return rest.slice(i + 3);
  return rest.startsWith('- ') ? rest.slice(2) : null;
}
function parse(text) {
  const s = String(text == null ? '' : text);
  if (!HEADER_RE.test(s)) return { ok: false };
  const rows = [];
  const seen = new Set();
  for (const raw of s.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('claude.ai ')) continue;
    /* A connector line we cannot read makes the whole answer could-not-read: skipping it would show "None". */
    const m = LINE_RE.exec(line);
    const words = m ? stateWords(m[2]) : null;
    const name = m ? clean(m[1], MAX_NAME) : '';
    if (!name || words == null) return { ok: false };
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    rows.push({ name, state: stateOf(words) });
    if (rows.length >= MAX_ROWS) break;
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, rows };
}

/* What the page reads: the saved list, never a fresh run. { at, accounts } or { at: null, accounts: [] }. */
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

/* The same test as engine/claudesignout.js mayRunForReal (see NOT ON A TEST BOARD above). Unreadable answers no. */
function mayRunForReal() {
  try {
    if (process.env.NODE_TEST_CONTEXT || process.env.AGENT_WORKFORCE_DRY_RUN || process.env.AGENT_WORKFORCE_CLAUDE_CONFIG) return false;
    if (!require('./live-execution').liveExecutionAllowed() || require('./testboardhome').isTestBoard()) return false;
    const real = (p) => { const r = fs.realpathSync.native(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
    const own = real(os.userInfo().homedir);
    return real(os.homedir()) === own && real(process.env.AGENT_WORKFORCE_HOME || os.homedir()) === own;
  } catch { return false; }
}

/* Whether the account's config marks `dir`, or any folder above it, trusted. Both spellings of the folder are tried
   (the temp folder is a symlink on a Mac). An unreadable config answers true: run only on a known answer. */
function trustedAbove(dir, configFile) {
  let projects;
  try {
    const j = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    projects = j && typeof j === 'object' && j.projects && typeof j.projects === 'object' ? j.projects : {};
  } catch (err) { return !(err && err.code === 'ENOENT'); }
  const norm = (p) => (process.platform === 'win32' ? p.toLowerCase().replace(/\\/g, '/') : p);
  const trusted = new Set(Object.keys(projects).filter((k) => projects[k] && projects[k].hasTrustDialogAccepted === true).map(norm));
  const spellings = [path.resolve(dir)];
  try { spellings.push(fs.realpathSync.native(dir)); } catch { /* the resolved one */ }
  for (const sp of spellings) {
    for (let d = sp; ; d = path.dirname(d)) {
      if (trusted.has(norm(d))) return true;
      if (path.dirname(d) === d) break;
    }
  }
  return false;
}

/* Variables that would make the run use a sign-in other than the account's own, or turn account connectors off. */
const AUTH_ENV = Object.freeze(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ENABLE_CLAUDEAI_MCP_SERVERS',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX']);

/* The base folders a run folder may go in, in order. Windows puts the temp folder under the home folder (AppData). */
function runBases() {
  const out = [];
  if (process.platform === 'win32') {
    if (process.env.ProgramData) out.push(path.join(process.env.ProgramData, 'Kosmos'));
    if (process.env.PUBLIC) out.push(path.join(process.env.PUBLIC, 'Kosmos'));
  }
  out.push(os.tmpdir());
  return out;
}

/* Whether the account has ever had a connected account connector (Claude Code records their names). */
function everConnected(configFile) {
  try {
    const j = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    return Array.isArray(j && j.claudeAiMcpEverConnected) && j.claudeAiMcpEverConnected.length > 0;
  } catch { return false; }
}

/* Run `claude mcp list` once for one account. Resolves { stdout, err }; never rejects. `deps.run` stands in for the
   whole run; `deps.mayRun` and `deps.tmp` let a test drive the real path with a fake claude. */
function runList(row, deps) {
  if (deps && typeof deps.run === 'function') return Promise.resolve().then(() => deps.run(row)).catch((err) => ({ stdout: '', err }));
  const may = deps && typeof deps.mayRun === 'boolean' ? deps.mayRun : mayRunForReal();
  if (!may) return Promise.resolve({ stdout: '', err: new Error('not a board that runs claude for real') });
  return new Promise((resolve) => {
    let cwd = null;
    const done = (out) => { if (cwd) { try { fs.rmSync(cwd, { recursive: true, force: true }); } catch { /* temp */ } } resolve(out); };
    try {
      const bin = require('./runners').resolveBin('claude').bin;
      const cfg = require('./accounts').configFile(row.dir);
      const bases = deps && deps.tmp ? [].concat(deps.tmp) : runBases();
      for (const base of bases) {
        let d = null;
        try { fs.mkdirSync(base, { recursive: true }); d = fs.mkdtempSync(path.join(base, 'kosmos-acctconn-')); } catch { d = null; }
        if (!d) continue;
        if (!trustedAbove(d, cfg)) { cwd = d; break; }
        try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* temp */ }
      }
      if (!cwd) { done({ stdout: '', err: new Error('every folder a run could use is trusted') }); return; }
      const env = { ...process.env };
      for (const k of AUTH_ENV) envDelete(env, k);
      envDelete(env, 'CLAUDE_CONFIG_DIR');
      if (!row.isDefault) envSet(env, 'CLAUDE_CONFIG_DIR', row.dir);
      execFile(bin, ['mcp', 'list'], { env, cwd, timeout: RUN_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        done({ stdout: String(stdout || ''), err: err || null, ever: everConnected(cfg) });
      });
    } catch (err) { done({ stdout: '', err }); }
  });
}

let runner = null;
/* The server test's seam: stands in for the whole run (as deps.run does), since a test board never runs it for real. */
function setRunner(fn) { runner = typeof fn === 'function' ? fn : null; }

/* One account's answer, as saved. The folder path is not saved: the label names it, as Settings does. */
async function readAccount(row, deps) {
  const out = await runList(row, runner && !(deps && deps.run) ? { ...(deps || {}), run: runner } : deps);
  /* A run that failed (a timeout, a signal, a non-zero exit) can leave a partial list: never shown as the whole one. */
  let p = out && out.err ? { ok: false } : parse(out && out.stdout);
  if (p.ok && !p.rows.length && out.ever === true) p = { ok: false };   // see "NONE" ONLY WHEN IT IS KNOWN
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
      try { fs.rmSync(tmp, { force: true }); } catch { /* none */ }   // a left-over temp would keep its own mode
      fs.writeFileSync(tmp, JSON.stringify(saved), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file());
    } catch { /* the page keeps the last saved list */ }
    return saved;
  })().finally(() => { inflight = null; });
  return inflight;
}

module.exports = { REFRESH_MS, STATES, AUTH_ENV, file, parse, runBases, stateOf, trustedAbove, mayRunForReal, read, view, due, refresh, setRunner };
