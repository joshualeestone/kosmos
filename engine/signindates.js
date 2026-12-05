'use strict';
/* kosmos#9977 (next slice) and #10086 item 3: when does each Claude sign-in on THIS machine end?
 *
 * WHY: on 2026-12-05 the default Claude sign-in on the release-gate machine ended at about 05:45 CST, a date that
 * could be read days ahead, and the 0.8.48 promote's agent check failed on it at 08:30. The board's own login notice
 * (#3532, status.computeLoginAdvisories) covers only accounts an agent is RUNNING on; the gate falls back to accounts
 * with no agent at all (#9079). So this reads the DEFAULT sign-in (always, even when its folder has no account record)
 * and every Claude account AI Models lists (accounts.list(), which the gate picks from), agent or not. A folder AI
 * Models does not list is not read: no agent and no gate can be started on it. A machine with no default sign-in at
 * all (unlisted and unreadable) has no default row, so it is not cannot-tell forever.
 *
 * WHAT IT PRINTS: per account, the refresh token's own end date (claudeAiOauth.refreshTokenExpiresAt). A refresh
 * renews the access token and never moves this date (measured on #9977, 12-05 04:47); only a new sign-in does.
 * Dates only: the credential body is parsed and dropped inside loginexpiry.loginTimesFor, and no token, email or
 * path leaves this tool. An account is named by its AI Models label, which a person on this machine already sees
 * there (a label is whatever they typed, folded to a-z, 0-9 and dashes, so it can be built from a name they chose).
 * A folder name not in that shape (made by hand) prints as row.<n> instead.
 *
 * PRIVACY (Splinter, 2026-12-05): it runs only when a person or our own job calls it. Nothing in the product requires
 * it (pinned by tools.signin-dates-9977.test.js), so its output never reaches a feedback report, the coordinator or a
 * diagnostics bundle.
 *
 * WHICH CREDENTIAL (the #2129 class): an agent made from any non-default row runs with the row's folder set and reads
 * that folder's hashed entry. One made from the default row runs with CLAUDE_CONFIG_DIR unset (the bare entry), UNLESS
 * the tmux server carries a global CLAUDE_CONFIG_DIR (#3417): then the supervisor sets that folder on every default
 * pane, and the release gate's probe (create.claudeProbeDir) uses it too. The default row follows the same rule.
 *
 * A KEYCHAIN DIALOG: `security find-generic-password` can raise one when the reader is not on the item's ACL. The read
 * is bounded (loginexpiry's 5 s timeout), so an unanswered dialog reads as `unreadable` with a long readMs, never a
 * hang. readMs is printed so a dialog shows up as a number someone can check. Reads run one after another, so the
 * worst case is about 5 s per account. Measured with a stand-in that never answers: 5002 to 5004 ms each, exit 2.
 * Whether a real dialog closes when `security` is killed at the timeout is not measured.
 *
 * Usage: node engine/signindates.js [--json] [--warn-days N]   (in a checkout: node tools/signin-dates.js, the same)
 * An installed app ships engine/ and not tools/, so a gate machine runs it from ~/.local/share/kosmos/app/engine/.
 * Exit: 0 every account readable with at least N x 24 hours left; 3 any account has ended or has less than
 *       N x 24 hours left ("soon"); 2 none is soon or ended but at least one could not be read (cannot tell).
 *       3 wins over 2. 2 also when no account was found, or the read itself failed (one line on stderr). 64 a bad
 *       argument, with a usage line. N is a whole number from 0 to 60, default 3; 0 turns "soon" off (ended still counts).
 *
 * Output (--json), schema 1, stable for #10086 item 3:
 *   { "schema": 1, "readAt": ISO, "warnDays": N, "worst": "ok"|"soon"|"ended"|"unreadable",
 *     "accounts": [ { "account": "default"|<row label>, "isDefault": bool,
 *                     "endsAt": ISO|null, "daysLeft": number|null, "state": "ok"|"soon"|"ended"|"unreadable",
 *                     "readMs": number } ] }
 *   endsAt and daysLeft are null only when state is unreadable. daysLeft is whole days, floored: 0 = ends within 24 h,
 *   0 or negative once ended (an end at exactly now is ended with 0). An end date past the year 9999, or before 1970,
 *   reads as unreadable. readMs is milliseconds. Accounts are sorted by endsAt, soonest
 *   first, unreadable last, ties in AI Models' order.
 *
 * stderr may carry loginexpiry's one-line refusal (no path or token), for example in a sandboxed board home off
 * macOS, where every row then reads unreadable. On macOS a sandbox reads the real keychain unless
 * KOSMOS_BC_LOGIN_UNTIL_MS stands in for it (loginexpiry.sandboxCred).
 */
const le = require('./loginexpiry');

const STATE_RANK = { ended: 3, soon: 2, unreadable: 1, ok: 0 };

const SAFE_LABEL = /^[a-z0-9][a-z0-9-]{0,39}$/;   // accounts.dirForLabel's shape: every label Kosmos makes fits it
const MAX_DATE_MS = Date.UTC(9999, 11, 31);           // beyond it a date is not a real end (and toISOString throws)

/* The rows to read.
 * - The DEFAULT sign-in, read the way an agent made from the default row reads it (review 2, the #2129 class): when the
 *   tmux server carries a global CLAUDE_CONFIG_DIR (the #3417 pin, which the supervisor sets on every default-account
 *   pane and which create.claudeProbeDir, the release gate's probe, follows), that folder's entry; otherwise the bare
 *   one. `pinned` is sessionccd.globalClaudeDir(): a folder, '' (none), or null (tmux could not be asked: read as none,
 *   as claudeProbeDir does). It is read even when AI Models does not list it (review 1), and dropped only when it is
 *   both unlisted and unreadable: then there is no default sign-in at all (review 2), rather than a cannot-tell forever.
 * - Every other non-API-key row AI Models lists, by its folder. A row that reads the same keychain entry as the
 *   default (the pin names it) is not read twice.
 * Names are AI Models' own row labels, which a person on this machine already sees there. A label not in Kosmos's
 * shape (a hand-made folder) prints as row.<n>, its place in the list: Kosmos labels never hold a dot, so it cannot
 * collide with one. */
function rowsToRead(list, { pinned = null } = {}) {
  const rows = Array.isArray(list) ? list : [];
  const defCcd = pinned ? pinned : undefined;
  const defService = le.serviceNameFor(defCcd);
  const listed = rows.some((a) => a && a.isDefault === true);
  const out = [{ account: 'default', isDefault: true, ccd: defCcd, dropIfUnreadable: !listed }];
  rows.forEach((a, i) => {
    if (!a || !a.dir || a.apiKey || a.isDefault) return;   // an API-key row has no sign-in to end (#2433)
    if (le.serviceNameFor(a.dir) === defService) return;    // the pinned default: already read above
    out.push({ account: SAFE_LABEL.test(a.label || '') && a.label !== 'default' ? a.label : 'row.' + (i + 1), isDefault: false, ccd: a.dir });
  });
  return out;
}

/* The tmux server's global CLAUDE_CONFIG_DIR (sessionccd.globalClaudeDir's answer: a folder, '' none, null could not
 * ask), asked through the first tmux that exists in the supervisor's own order (AGENT_WORKFORCE_TMUX_BIN, the known
 * places, Kosmos's own copy beside this app, then PATH), so a launchd job with a short PATH still asks the right
 * server. stderr is kept out: tmux says "unknown variable" when nothing is pinned, and that is not this tool's line. */
function pinnedDefault({ exists = (f) => { try { return require('fs').statSync(f).isFile(); } catch { return false; } } } = {}) {
  const { execFileSync } = require('child_process');
  const path = require('path');
  const cands = [process.env.AGENT_WORKFORCE_TMUX_BIN, '/opt/homebrew/bin/tmux', '/usr/local/bin/tmux',
    path.join(__dirname, '..', '..', 'tmux', 'bin', 'tmux')].filter((c) => c && exists(c));
  const bin = cands[0] || 'tmux';
  const env = { ...process.env };
  delete env.TMUX;   // the default server the supervisor uses, not a pane's (sessionccd review 2)
  const run = (args) => {
    try { return { ran: true, status: 0, out: execFileSync(bin, args, { encoding: 'utf8', timeout: 5000, env, stdio: ['ignore', 'pipe', 'ignore'] }) }; } catch (e) {
      const status = e && typeof e.status === 'number' ? e.status : null;
      return { ran: status !== null, status, out: '' };
    }
  };
  return require('./sessionccd').globalClaudeDir({ run });
}

function readSigninDates({ rows, now = Date.now(), warnDays = le.WARN_DAYS, readCred, clock = Date.now } = {}) {
  const accounts = [];
  for (const r of rows) {
    const t0 = clock();
    const times = le.loginTimesFor(r.ccd, readCred ? { readCred } : {});
    const readMs = Math.max(0, clock() - t0);
    let at = times.refreshExpiresAt;
    if (at != null && (at < 0 || at > MAX_DATE_MS)) at = null;   // review 2: 1e300 threw and hid every other row
    if (at == null) {
      if (r.dropIfUnreadable) continue;
      accounts.push({ account: r.account, isDefault: r.isDefault, endsAt: null, daysLeft: null, state: 'unreadable', readMs });
      continue;
    }
    const daysLeft = le.daysLeftOf(at, now);
    const state = at <= now ? 'ended' : at - now < warnDays * le.DAY_MS ? 'soon' : 'ok';
    accounts.push({ account: r.account, isDefault: r.isDefault, endsAt: new Date(at).toISOString(), daysLeft, state, readMs });
  }
  accounts.sort((a, b) => (a.endsAt == null) - (b.endsAt == null) || String(a.endsAt).localeCompare(String(b.endsAt)));
  const worst = accounts.length ? accounts.reduce((w, a) => (STATE_RANK[a.state] > STATE_RANK[w] ? a.state : w), 'ok') : 'unreadable';
  return { schema: 1, readAt: new Date(now).toISOString(), warnDays, worst, accounts };
}

function exitCodeFor(worst) { return worst === 'ended' || worst === 'soon' ? 3 : worst === 'unreadable' ? 2 : 0; }

function textOf(report) {
  if (!report.accounts.length) return 'no Claude sign-in accounts found on this machine';
  return report.accounts.map((a) => {
    const when = a.state === 'unreadable' ? 'could not be read (' + a.readMs + ' ms)'
      : a.state === 'ended' ? 'ENDED ' + a.endsAt
        : 'ends ' + a.endsAt + ' (' + a.daysLeft + (a.daysLeft === 1 ? ' day' : ' days') + ' left)' + (a.state === 'soon' ? ', SIGN IN AGAIN' : '');
    return a.account + ': ' + when;
  }).join('\n');
}

function parseArgs(argv) {
  const o = { json: false, warnDays: le.WARN_DAYS };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--json') o.json = true;
    else if (argv[i] === '--warn-days') {
      const v = argv[i + 1];
      if (typeof v !== 'string' || !/^[0-9]{1,2}$/.test(v) || Number(v) > 60) throw new Error('--warn-days needs a whole number of days, 0 to 60');
      o.warnDays = Number(v); i += 1;
    } else throw new Error('unknown argument: ' + argv[i]);
  }
  return o;
}

/* The command: prints the report and returns the exit code (the caller exits with it). */
/* out, err, list and readCred are seams (a test must never read the real keychain: on macOS loginexpiry reads it
 * even under node --test). */
function main(argv, { out = (t) => console.log(t), err = (t) => console.error(t), list = () => require('./accounts').list(),
  pinned = pinnedDefault, readCred, now } = {}) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { err('signin-dates: ' + e.message); err('usage: signindates.js [--json] [--warn-days N]   (N 0 to 60, default 3)'); return 64; }
  let report;
  try { report = readSigninDates({ rows: rowsToRead(list(), { pinned: pinned() }), warnDays: opts.warnDays, readCred, ...(now != null ? { now } : {}) }); } catch (e) {
    err('signin-dates: could not read the accounts (' + String((e && e.code) || 'error') + ')');   // never e.message: it can hold a path
    return 2;
  }
  out(opts.json ? JSON.stringify(report, null, 2) : textOf(report));
  return exitCodeFor(report.worst);
}

/* Run directly from an installed app, where tools/ does not ship:
 *   ~/.local/share/kosmos/runtime/bin/node ~/.local/share/kosmos/app/engine/signindates.js --json */
if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { rowsToRead, readSigninDates, exitCodeFor, textOf, parseArgs, main, pinnedDefault };
