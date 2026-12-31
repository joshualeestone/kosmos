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
 * only on a Refresh press or on the board's slow timer (due(): REFRESH_MS, or once RETRY_MS after a failed read). That
 * is the opposite of readConnectionsShelf,
 * which keeps no window because a stale "not connected" there would be a false claim about a key. Here the saved list
 * carries the time it was read, and the page shows it, so an old answer says it is old.
 *
 * WHY A FRESH FOLDER OUTSIDE THE HOME FOLDER. Run in a folder Claude Code does not trust, `claude mcp list` starts no
 * local (stdio) server, user or plugin, and marks them "Not checked"; only the account's remote connectors are checked.
 * In a trusted folder it starts every plugin server (the Discord plugin among them) as a side effect, and reports
 * "Disabled for this project" for a connector the person only turned off in that one folder. Trust is inherited: a
 * fresh empty folder under a home folder the person once trusted started the Discord plugin; from an untrusted folder a
 * user-scope stdio server was not started, and in a trusted one it was (marker-file server, a throwaway config; all
 * measured 12-30, Claude Code 2.1.358). So each run gets a new empty folder in the system temp folder, removed
 * afterwards, and is refused (could-not-read) when the account's config trusts that folder or any folder above it. The
 * temp folder is usually outside the home folder on a Mac and Linux; on Windows it is inside it (AppData), so a person
 * who trusted their whole home folder sees "Could not read" there. Folders other people on the computer can write to
 * (ProgramData, Public) were tried and dropped in review 3: another account could plant a project file in them. Running
 * there leaves no trust entry in the account's config (measured: three runs, no new entries).
 *
 * WHICH ACCOUNT. One read per Claude account Kosmos knows (accounts.list()). The default account runs with
 * CLAUDE_CONFIG_DIR REMOVED, never set to ~/.claude: that path makes Claude read a decoy config inside the folder
 * (engine/accounts.js, the note at checkLive). Any other account runs with its own folder.
 *
 * WHOSE SIGN-IN. The run gets the board's environment minus the variables known to make `claude` use another sign-in, a
 * different provider, or turn account connectors off (AUTH_ENV). That list is what we know of, not a proof.
 *
 * "NONE" ONLY WHEN IT IS KNOWN. When the connector list cannot be fetched (a lapsed sign-in, a network blip), Claude
 * Code prints the header and no `claude.ai` line, exactly as for an account with none. So an empty answer reads as
 * "None" only when the account's config is readable and records no connected account connector
 * (claudeAiMcpEverConnected empty or absent; a fresh config has no such field, measured). A config that cannot be read,
 * or one that records a connector, makes an empty answer could-not-read. A person who removed every connector they once
 * had sees "Could not read", never a false "None".
 *
 * NAMES ONLY. A server URL can carry a key, so only the name and its state key are kept; a line whose name still looks
 * like it holds a URL is refused (lineOf says which shapes), so no URL of a shape we know reaches the disk or the page.
 * An output whose shape we do not recognise reads as "could not read", never as "none": the format is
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
const RETRY_MS = 30 * 60 * 1000;
const RUN_TIMEOUT_MS = 60 * 1000;
const MAX_ROWS = 200;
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

/* One state word from what follows the first " - " after the URL (everything after it, so a later " - Connected"
   cannot turn a failure into on). Disabled is tested before connected, and "needs" before
   both, so "Disabled", "Needs authentication" and "Failed to connect" never read as on. */
function stateOf(words) {
  const w = String(words || '').replace(/^[^A-Za-z]+/, '').toLowerCase();
  if (/^disabled\b/.test(w)) return 'off';
  if (/^needs\b/.test(w)) return 'needs-sign-in';
  if (/^error\b|^disconnected\b|\bfail/.test(w)) return 'failed';   // "Connected · tools fetch failed" too
  if (/^connected\b/.test(w)) return 'on';
  return 'unknown';
}

/* The output of `claude mcp list`, read. { ok: true, rows } when the output has a shape we know (rows may be empty:
   an account with no connectors), { ok: false } otherwise. */
const HEADER_RE = /^(Checking MCP server health|No MCP servers configured)/m;
/* One connector line: `claude.ai <name>: <url> - <state>`, or `claude.ai <name>: - <state>` with no URL. Anchored on
   the URL's scheme (`https://`), so free text in the state ("Failed to connect: HTTP - 502") can never move the split
   and carry the URL into the name (review 4 measured exactly that with an unanchored split). The name is the shortest
   text that reaches ": <scheme>://" or ": - ", so a name may hold ": ". A name that still looks like it holds a
   URL ("//", "?" or "="), or a state that holds "://" (a name with ": - " in it, cut short), is refused, and the whole
   answer reads could-not-read. That catches the URL shapes we know, not every string a URL could be. Null when the
   line is not that shape. */
const LINE_RE = /^claude\.ai (.+?): (?:[a-z][a-z0-9+.-]*:\/\/\S+ )?- (.+)$/i;
function lineOf(line) {
  const m = LINE_RE.exec(line);
  if (!m || /\/\/|[?=]/.test(m[1]) || m[2].includes('://')) return null;
  return { name: m[1], words: m[2] };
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
    const l = lineOf(line);
    const name = l ? clean(l.name, MAX_NAME) : '';
    if (!name) return { ok: false };
    const words = l.words;
    if (seen.has(name)) continue;   // exact names: "Docs" and "docs" are two connectors
    seen.add(name);
    rows.push({ name, state: stateOf(words) });
    if (rows.length > MAX_ROWS) return { ok: false };   // a cut list would read as the whole one
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, rows };
}

/* The saved list with its bookkeeping (failStreak), never a fresh run. { at, accounts, failStreak }, at null when none. */
function readSaved() {
  try {
    const j = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!j || typeof j.at !== 'number' || !Array.isArray(j.accounts)) return { at: null, accounts: [], failStreak: 0 };
    /* Only well-formed accounts and rows: a hand-edited or older file must not break the page. */
    const accounts = j.accounts.filter((a) => a && typeof a === 'object' && typeof a.ok === 'boolean' && Array.isArray(a.rows)).map((a) => ({
      label: typeof a.label === 'string' ? a.label : null,
      isDefault: a.isDefault === true,
      ok: a.ok,
      rows: a.rows.filter((r) => r && typeof r.name === 'string' && Object.prototype.hasOwnProperty.call(STATES, r.state))
        .map((r) => ({ name: r.name, state: r.state })),
    }));
    /* A file without the field (hand-edited, or an earlier build) counts one failing read when it shows a failed account, none otherwise. */
    const streak = Number.isInteger(j.failStreak) && j.failStreak >= 0 ? j.failStreak : (accounts.some((a) => !a.ok) ? 1 : 0);
    return { at: j.at, accounts, failStreak: streak };
  } catch { return { at: null, accounts: [], failStreak: 0 }; }
}

/* What the page reads: the saved list without the bookkeeping. */
function read() {
  const r = readSaved();
  return { at: r.at, accounts: r.accounts };
}

/* What GET /api/connections/account answers: the saved list, and whether this computer has a Claude account at all (a
   disk read: accounts.list() reads each folder's config, never the network), so a computer with none shows no box. */
function view(deps) {
  let hasAccount = false;
  try {
    const list = deps && typeof deps.accounts === 'function' ? deps.accounts() : require('./accounts').list();
    hasAccount = (Array.isArray(list) ? list : []).some((r) => r && typeof r.dir === 'string' && r.dir && r.apiKey !== true);
  } catch { hasAccount = null; }   // not known: the page leaves the box as it is rather than hiding it (review 13)
  return { ...read(), hasAccount };
}

/* Due when never read, after REFRESH_MS, or after RETRY_MS when some account could not be read by the first failing
   read in a row (a network blip at the 6-hour tick should not hold "Could not read" for six hours). Once: an account
   that keeps failing (a lapsed sign-in, a trusted home on Windows) falls back to REFRESH_MS, so the healthy accounts
   are not health-checked every half hour forever (review 6). A Refresh press counts as a read like any other: it can
   use up the one retry, which only moves the next automatic read later, and the person can press again.
   lastAttempt (this process only) holds the timer back for RETRY_MS after any attempt, a failed one included, so a
   save that keeps failing (a full disk) is retried every 30 minutes, not on every 5-minute tick (review 7). A time in
   the future (the computer's clock set back since) counts as due, so a clock correction cannot stall the timer. */
let lastAttempt = null;
/* Test seam: forget the in-memory hold, as a board start does, so a test can check the saved file's rule alone. */
function forgetAttempt() { lastAttempt = null; }
function due(now) {
  const t = now == null ? Date.now() : now;
  if (lastAttempt != null && t >= lastAttempt && t - lastAttempt < RETRY_MS) return false;
  const r = readSaved();
  if (r.at == null) return true;
  const age = t - r.at;
  if (age < 0) return true;
  const retry = r.accounts.some((a) => !a.ok) && r.failStreak <= 1;
  return age >= (retry ? RETRY_MS : REFRESH_MS);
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
const AUTH_ENV = Object.freeze(['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN',
  'ENABLE_CLAUDEAI_MCP_SERVERS', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY']);

/* The base folders a run folder may go in, in order: only the system temp folder (see the header for why). */
function runBases() { return [os.tmpdir()]; }

/* Whether the account's config lets an empty answer mean "None": 'no' when it is readable and records no connected
   account connector, 'yes' when it records one, 'unknown' when it cannot be read or the field is not a list. */
function everConnected(configFile) {
  let j;
  try { j = JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch { return 'unknown'; }
  if (!j || typeof j !== 'object') return 'unknown';
  const v = j.claudeAiMcpEverConnected;
  if (v === undefined) return 'no';
  if (!Array.isArray(v)) return 'unknown';
  return v.length ? 'yes' : 'no';
}

/* Run `claude mcp list` once for one account. Resolves { stdout, err }; never rejects. `deps.run` stands in for the
   whole run; `deps.mayRun` and `deps.tmp` let a test drive the real path with a fake claude. */
function runList(row, deps) {
  if (deps && typeof deps.run === 'function') return Promise.resolve().then(() => deps.run(row)).catch((err) => ({ stdout: '', err }));
  const may = deps && typeof deps.mayRun === 'boolean' ? deps.mayRun : mayRunForReal();
  if (!may) return Promise.resolve({ stdout: '', err: new Error('not a board that runs claude for real') });
  return new Promise((resolve) => {
    let cwd = null;
    let answered = false;
    const done = (out) => {
      if (answered) return;
      answered = true;
      if (cwd) { try { fs.rmSync(cwd, { recursive: true, force: true }); } catch { /* temp */ } }
      resolve(out);
    };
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
      /* The timeout sends SIGTERM and the callback waits for the child to exit, so a `claude` that ignores SIGTERM would
         never answer. A hard limit SIGKILLs it and answers, whatever the child does. */
      let child = null;
      const hard = setTimeout(() => {
        try { if (child) child.kill('SIGKILL'); } catch { /* gone */ }
        done({ stdout: '', err: new Error('claude mcp list did not finish') });
      }, (deps && deps.hardMs) || RUN_TIMEOUT_MS + 10 * 1000);
      if (hard && typeof hard.unref === 'function') hard.unref();
      child = execFile(bin, ['mcp', 'list'], { env, cwd, timeout: (deps && deps.timeoutMs) || RUN_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        clearTimeout(hard);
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
  if (p.ok && !p.rows.length && out.ever !== undefined && out.ever !== 'no') p = { ok: false };   // see "NONE" ONLY WHEN IT IS KNOWN
  return {
    label: row.isDefault ? null : clean(row.label, MAX_NAME) || null,
    isDefault: row.isDefault === true,
    ok: p.ok,
    rows: p.ok ? p.rows : [],
  };
}

let inflight = null;
/* Read every account again and save the answer. One run at a time: a second press while one runs joins it. Answers the
   page's shape; when nothing could be checked or saved it answers the saved list with `checked: false`, and the page
   says "Could not check" rather than painting an old list as a fresh one (review 9). */
function refresh(deps) {
  if (inflight) return inflight;
  inflight = (async () => {
    const now = () => (deps && typeof deps.now === 'function' ? deps.now() : Date.now());
    let rows = [];
    try {
      const list = deps && typeof deps.accounts === 'function' ? deps.accounts() : require('./accounts').list();
      rows = (Array.isArray(list) ? list : []).filter((r) => r && typeof r.dir === 'string' && r.dir && r.apiKey !== true).slice(0, MAX_ACCOUNTS);
    } catch {
      /* Not knowing which accounts there are is not "no accounts": keep the saved list as it is (review 8). */
      lastAttempt = now();
      return { ...read(), checked: false };
    }
    /* No account to ask: nothing was checked, so nothing is saved or stamped (a saved empty read would later show a
       box with "Checked <when>" and no rows, for an account that was never asked; review 10). */
    if (!rows.length) { lastAttempt = now(); return { ...read(), checked: false }; }
    const accounts = [];
    for (const r of rows) accounts.push(await readAccount(r, deps));   // one at a time: each run is a health check
    /* How many reads in a row had an account that could not be read (due() retries only after the first). */
    const failStreak = accounts.some((a) => !a.ok) ? readSaved().failStreak + 1 : 0;
    lastAttempt = now();
    const saved = { at: now(), accounts, failStreak };
    try {
      fs.mkdirSync(path.dirname(file()), { recursive: true });
      const tmp = file() + '.' + process.pid + '.tmp';
      try { fs.rmSync(tmp, { force: true }); } catch { /* none */ }   // a left-over temp would keep its own mode
      fs.writeFileSync(tmp, JSON.stringify(saved), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file());
    } catch { return { ...read(), checked: false }; }   // not saved: the answer is the list on disk, marked unchecked
    return { at: saved.at, accounts: saved.accounts };   // the page's shape, as read() gives it
  })().finally(() => { inflight = null; });
  return inflight;
}

module.exports = { forgetAttempt, REFRESH_MS, RETRY_MS, STATES, AUTH_ENV, file, parse, runBases, stateOf, trustedAbove, mayRunForReal, read, view, due, refresh, setRunner };
