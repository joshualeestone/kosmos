'use strict';
/* kosmos#9977 (next slice) and #10086 item 3: when does each Claude sign-in on THIS machine end?
 *
 * WHY: on 2026-12-05 the default Claude sign-in on the release-gate machine ended at about 05:45 CST, a date that
 * could be read days ahead, and the 0.8.48 promote's agent check failed on it at 08:30. The board's own login notice
 * (#3532, status.computeLoginAdvisories) covers only accounts an agent is RUNNING on; the gate falls back to accounts
 * with no agent at all (#9079). So this reads the DEFAULT sign-in (always, even when its folder has no account record)
 * and every Claude account AI Models lists (accounts.list(), which the gate picks from), agent or not. A folder AI
 * Models does not list is not read: no agent and no gate can be started on it.
 *
 * WHAT IT PRINTS: per account, the refresh token's own end date (claudeAiOauth.refreshTokenExpiresAt). A refresh
 * renews the access token and never moves this date (measured on #9977, 12-05 04:47); only a new sign-in does.
 * Dates only: the credential body is parsed and dropped inside loginexpiry.loginTimesFor, and no token, email or
 * path leaves this tool. An account's name is printed only in the shape Kosmos gives a row (letters, digits, dashes);
 * any other folder name prints as account-<n>, so a hand-made folder named for a person is never echoed.
 *
 * PRIVACY (Splinter, 2026-12-05): it runs only when a person or our own job calls it. Nothing in the product requires
 * it (pinned by tools.signin-dates-9977.test.js), so its output never reaches a feedback report, the coordinator or a
 * diagnostics bundle.
 *
 * WHICH CREDENTIAL (the #2129 class): an agent made from the default row runs with CLAUDE_CONFIG_DIR unset and reads
 * the bare keychain entry; one made from any other row runs with the row's folder set and reads that folder's hashed
 * entry. So the default row is read as unset and every other row as its folder, the same rule status.dirOf uses.
 *
 * A KEYCHAIN DIALOG: `security find-generic-password` can raise one when the reader is not on the item's ACL. The read
 * is bounded (loginexpiry's 5 s timeout), so an unanswered dialog reads as `unreadable` with a long readMs, never a
 * hang. readMs is printed so a dialog shows up as a number someone can check.
 *
 * Usage: node engine/signindates.js [--json] [--warn-days N]   (in a checkout: node tools/signin-dates.js, the same)
 * An installed app ships engine/ and not tools/, so a gate machine runs it from ~/.local/share/kosmos/app/engine/.
 * Exit: 0 every account readable with at least N x 24 hours left; 3 any account has ended or has less than
 *       N x 24 hours left ("soon"); 2 none is soon or ended but at least one could not be read (cannot tell).
 *       3 wins over 2. 2 also when no account was found, or the read itself failed (one line on stderr). 64 a bad
 *       argument. N is a whole number from 0 to 60, default 3; 0 turns "soon" off (ended still counts).
 *
 * Output (--json), schema 1, stable for #10086 item 3:
 *   { "schema": 1, "readAt": ISO, "warnDays": N, "worst": "ok"|"soon"|"ended"|"unreadable",
 *     "accounts": [ { "account": "default"|<row label>, "isDefault": bool,
 *                     "endsAt": ISO|null, "daysLeft": number|null, "state": "ok"|"soon"|"ended"|"unreadable",
 *                     "readMs": number } ] }
 *   endsAt and daysLeft are null only when state is unreadable. daysLeft is whole days, floored: 0 = ends within 24 h,
 *   negative once ended. An end at exactly now is ended. readMs is milliseconds. Accounts are sorted by endsAt, soonest
 *   first, unreadable last, ties in AI Models' order.
 *
 * stderr may carry loginexpiry's one-line refusal (no path or token), for example in a sandboxed board home off
 * macOS, where every row then reads unreadable. On macOS a sandbox reads the real keychain unless
 * KOSMOS_BC_LOGIN_UNTIL_MS stands in for it (loginexpiry.sandboxCred).
 */
const le = require('./loginexpiry');

const STATE_RANK = { ended: 3, soon: 2, unreadable: 1, ok: 0 };

const SAFE_LABEL = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;
/* The rows to read: the default sign-in always (review 1: accounts.list() drops a folder with no account record, and
 * the default is the one the gate tries first), then every other non-API-key row. A name not in Kosmos's own shape
 * prints as account-<n> (its place in the list), so no folder name a person chose is echoed. */
function rowsToRead(list) {
  const rows = [{ account: 'default', isDefault: true, ccd: undefined }];
  (Array.isArray(list) ? list : []).forEach((a, i) => {
    if (!a || !a.dir || a.apiKey || a.isDefault) return;   // an API-key row has no sign-in to end (#2433)
    rows.push({ account: SAFE_LABEL.test(a.label || '') && a.label !== 'default' ? a.label : 'account-' + (i + 1), isDefault: false, ccd: a.dir });
  });
  return rows;
}

function readSigninDates({ rows, now = Date.now(), warnDays = le.WARN_DAYS, readCred, clock = Date.now } = {}) {
  const accounts = rows.map((r) => {
    const t0 = clock();
    const times = le.loginTimesFor(r.ccd, readCred ? { readCred } : {});
    const readMs = Math.max(0, clock() - t0);
    const at = times.refreshExpiresAt;
    if (at == null) return { account: r.account, isDefault: r.isDefault, endsAt: null, daysLeft: null, state: 'unreadable', readMs };
    const daysLeft = le.daysLeftOf(at, now);
    const state = at <= now ? 'ended' : at - now < warnDays * le.DAY_MS ? 'soon' : 'ok';
    return { account: r.account, isDefault: r.isDefault, endsAt: new Date(at).toISOString(), daysLeft, state, readMs };
  });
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
function main(argv, { out = (t) => console.log(t), err = (t) => console.error(t), list = () => require('./accounts').list(), readCred } = {}) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { err('signin-dates: ' + e.message); return 64; }
  let report;
  try { report = readSigninDates({ rows: rowsToRead(list()), warnDays: opts.warnDays, readCred }); } catch (e) {
    err('signin-dates: could not read the accounts (' + String((e && e.code) || 'error') + ')');   // never e.message: it can hold a path
    return 2;
  }
  out(opts.json ? JSON.stringify(report, null, 2) : textOf(report));
  return exitCodeFor(report.worst);
}

/* Run directly from an installed app, where tools/ does not ship:
 *   ~/.local/share/kosmos/runtime/bin/node ~/.local/share/kosmos/app/engine/signindates.js --json */
if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { rowsToRead, readSigninDates, exitCodeFor, textOf, parseArgs, main };
