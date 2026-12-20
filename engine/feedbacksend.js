'use strict';

/**
 * Sending the daily product-feedback report off the machine (kosmos#2037, the
 * TRANSMIT half of the loop).
 *
 * engine/feedback.js writes the report to the user's own disk unconditionally.
 * THIS is the separate, gated send layer that file names: it reads a day's
 * report, scrubs it, and POSTs it to the collector -- but only when the person
 * has opted in. Storing locally is always on; SENDING is the switch.
 *
 * The contract with the collector (kosmos#2246, Ice Cream Kitty) is exactly:
 *   POST <endpoint>  application/json
 *   { install, date, generated_at, version, platform, body, consent: { given, version } }
 *   200 { ok: true, id: "<server-id>" }
 * kosmos#9924: `version` and `platform` (mac, windows, linux or cloud) are the report header's, stamped when it was
 * written, and are left out for a report written before them. Neither identifies anyone.
 * payload() below is the single source of that shape; a test pins the keys so
 * the two sides cannot drift.
 *
 * 🛑 ON BY DEFAULT. Josh ruled #2037 default-checked-on ("baked in day one",
 * 2026-09-05), and the default flips ON in the SAME change that ships the
 * Settings > Automation opt-out switch and the board send trigger (#2013: a
 * default and its control are ONE decision, landed together). So a never-asked
 * machine SENDS its scrubbed daily report by default; the person opts OUT in
 * Settings. The install-time disclosure surface (a switch on the install flow's
 * Screen 6) is the immediate fast-follow (PR-C2). A present-but-UNREADABLE file
 * still fails to OFF, the safe direction for a body leaving the machine.
 *
 * 🔑 WHAT LEAVES IS SCRUBBED. feedback.js keeps home paths / project / agent
 * names on disk on purpose (useful to the user's own agent). The SEND path is
 * where that gets redacted: scrub() rewrites home paths to `~`, redacts this
 * install's agent/project/account names, AND (kosmos#1760) redacts credential
 * shapes -- provider keys, Bearer tokens, and labelled secret assignments -- so a
 * key quoted in a "what broke" report does not leave the box. It is NOT called
 * "anonymous" anywhere -- a body can still name a project, and #2037 forbids that
 * word on this data.
 *
 * 🛑 A SEND CAN NEVER BLOCK, SLOW, OR THROW INTO A CALLER. Every path is
 * fire-and-forget with a short timeout and every error is swallowed -- the
 * ping.js discipline, for the same reason: the person asked for a report to be
 * written, not for a network round-trip.
 */

const fs = require('node:fs');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const store = require('./store');
const feedback = require('./feedback');
const projects = require('./projects');
const { maskByteRuns } = require('./byteruns');
const create = require('./create'); // for WORKERS_DIR, the one definition of the workers root

// #1856: route through the one data-root derivation (store.ROOT = dataRootFor),
// like ping/notify -- prod-inert when AGENT_WORKFORCE_DATA is unset.
const BASE = store.ROOT;
const FILE = path.join(BASE, 'feedbacksend.json');
const DEFAULT_ENDPOINT = 'https://installkosmos.com/api/feedback';

/**
 * The version tag of the opt-in copy the user agreed to. Sent inside `consent`
 * so the record is self-describing and a later wording change is traceable
 * server-side. Bump this whenever the disclosure copy changes.
 */
const CONSENT_VERSION = '2026-09-05';

/**
 * kosmos#4766: the shortest gap between two sends of the SAME day's report. A
 * report that changed after it was sent is sent again, but no sooner than this
 * after the previous send. Three hours: the board sweeps hourly, so this caps a
 * day at about eight POSTs even for an agent that rewrites its report every few
 * minutes (never a POST storm), while a same-day write-up (a slowness report, the
 * #4415 case) still leaves the machine the same working day instead of never.
 */
const RESEND_MIN_MS = 3 * 60 * 60 * 1000;

let sender = null;   // tests inject; production uses global fetch
const endpoint = () => process.env.AGENT_WORKFORCE_FEEDBACK_URL || DEFAULT_ENDPOINT;

/* kosmos#8900: at most this many earlier days wait to be sent again, and each gets this many tries. */
const PENDING_MAX = 14;
const PENDING_TRIES = 3;
/* kosmos#8900 review 2: the days Kosmos has started sending (markSent), newest last, so a note re-sends only a day that
   was already offered to the team, never a report that was kept here. */
const OFFERED_MAX = 60;

/**
 * The opt-in preference. A never-asked machine (no file) defaults ON, Josh's
 * ruling: the daily report is "baked in day one", a default-checked opt-in
 * (#2037/#2013, relayed by Splinter 2026-09-05, the launch's #1 feature). The
 * Settings switch is the opt-OUT and carries the disclosure copy; the
 * install-time disclosure checkbox is the immediate fast-follow (PR-C2).
 * A present-but-UNREADABLE file still fails to OFF (unlike the never-asked
 * default): it could be hiding an off we cannot see, and the only thing gated
 * here is a report body leaving the machine. Same split as ping.js.
 */
function read() {
  let raw;
  try { raw = fs.readFileSync(FILE, 'utf8'); }
  catch (err) {
    if (err && err.code === 'ENOENT') return { on: true, sent: null, ok: true };
    return { on: false, sent: null, ok: false };
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return { on: false, sent: null, ok: false }; }
  if (!parsed || typeof parsed !== 'object') return { on: false, sent: null, ok: false };
  // `sent` is the date key (YYYY-MM-DD) of the last report the board actually
  // sent. A non-string is treated as never-sent. kosmos#4766: `sentHash` (a
  // sha256 of that report's body) and `sentAt` (epoch ms) say WHAT was sent and
  // WHEN, so a report that changed later in the same day can be sent again. An
  // old file carries only `sent`: both read as null, meaning "sent that day,
  // content and time unknown", which sendDailyOnce resolves with at most one
  // extra send.
  const sent = typeof parsed.sent === 'string' ? parsed.sent : null;
  return {
    on: parsed.on === true,
    sent,
    sentHash: sent && typeof parsed.sentHash === 'string' ? parsed.sentHash : null,
    sentAt: sent && Number.isFinite(parsed.sentAt) ? parsed.sentAt : null,
    // kosmos#8900: earlier days whose report changed (a note) and still have to go once; only well-formed entries.
    pending: Array.isArray(parsed.pending)
      ? parsed.pending.filter((x) => x && feedback.isDateKey(x.date) && Number.isInteger(x.tries) && x.tries >= 0 && (x.h == null || /^[0-9a-f]{64}$/.test(x.h))).slice(-PENDING_MAX)
      : [],
    offered: Array.isArray(parsed.offered) ? parsed.offered.filter((d) => feedback.isDateKey(d)).slice(-OFFERED_MAX) : [],
    // kosmos#11560: days whose report had a line withdrawn and has not been delivered as it is on disk since.
    withdrawn: (() => {
      const l = [...new Set((Array.isArray(parsed.withdrawn) ? parsed.withdrawn : [parsed.withdrawn]).filter((d) => feedback.isDateKey(d)))].sort().slice(-WITHDRAWN_MAX);
      return l.length ? l : null;
    })(),
    ok: true,
  };
}

function write(patchOrFn) {
  const cur = read();
  /* kosmos#8900 review 5: a function patch is built from THIS read, which NARROWS (does not close) the window in which
     another process's change can be lost: there is still no lock between this read and the save below. It returns
     the patch, or null to write nothing. */
  const patch = typeof patchOrFn === 'function' ? patchOrFn(cur) : patchOrFn;
  if (patch == null) return { ok: true, skipped: true };
  // Preserve every field across a partial write: setOn must not wipe the `sent`
  // dedup marker (with its hash and time), and markSent must not flip `on`. A
  // null field is dropped, so a never-sent file stays {on:...}.
  const next = { on: cur.on };
  for (const k of ['sent', 'sentHash', 'sentAt']) if (cur[k] != null) next[k] = cur[k];
  if (cur.pending && cur.pending.length) next.pending = cur.pending;   // kosmos#8900: a partial write keeps the corrections
  if (cur.offered && cur.offered.length) next.offered = cur.offered;   // and the days already offered
  if (cur.withdrawn && cur.withdrawn.length) next.withdrawn = cur.withdrawn;   // kosmos#11560: and withdrawals not yet delivered
  Object.assign(next, patch);
  for (const k of Object.keys(next)) if (next[k] == null) delete next[k];
  delete next.ok;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    store.saveFlushed(FILE, JSON.stringify(next) + '\n');   // #5434 slice 19: flushed before the rename (a unique temp; the folder after on POSIX)
    return { ok: true };
  } catch {
    return { ok: false, because: 'we could not save that setting' };
  }
}

function setOn(on) {
  if (typeof on !== 'boolean') return { ok: false, because: 'that has to be on or off' };
  // kosmos#8900 review 1: switching sending off cancels every queued correction at once, so switching it back on
  // later (before any hourly check ran) cannot send them.
  return write(on ? { on } : { on, pending: null });
}

/**
 * Rewrite absolute home paths to `~` so a report body does not carry an account
 * name off the machine. The generic macOS shape `/Users/<name>` is rewritten
 * first (so it covers ANY account a report might quote, not just this one),
 * then this machine's own home is rewritten too -- which matters off macOS
 * (CI / a non-/Users home) where the generic shape would not have matched.
 */
// #2037 (revision): the identifying names on THIS install -- every agent name,
// every project name, and the OS account name -- gathered so scrub() can redact
// them as a BACKSTOP. The primary defence is the author prompt itself, which
// tells the report writer not to include usernames, agent names or project
// names; this catches a slip. Every source is wrapped so a source that cannot
// be read contributes nothing and the send still goes (path-scrubbed, and the
// body was authored under the prompt rule) rather than throwing on a path that
// must never throw -- the same fail-soft the module's send layer keeps.
const NAME_MINLEN = 4; // shorter than this, a name is too likely a common word to redact safely
const NAME_STOP = new Set(['kosmos']); // the product is the report's SUBJECT, never identifying
/* kosmos#9652: a profile whose folder was inside a temp folder and is gone is a test's leftover in the live data, not
   one of this person's agents, so its words are not names ("kept" was redacted out of an ordinary sentence). Both
   conditions, so an agent whose folder is gone elsewhere, or a temp folder that still exists, keeps its names. On a
   Mac or Linux the temp roots are the fixed ones sandboxed() below also uses, never os.tmpdir(): it follows TMPDIR,
   which is often pointed at a folder that persists (create.js tempRoots() refuses it for the same reason), and a
   TMPDIR of ~/work would make every removed agent there a leftover. Windows has no fixed list, so there os.tmpdir()
   is the root, but never a drive root and never the home folder or a folder above it. */
const LEFTOVER_ROOTS = ['/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];
function leftoverRoots(platform = process.platform, tmp, home) {
  if (platform !== 'win32') return LEFTOVER_ROOTS.slice();
  // Review 7: read only here, never as default parameters, so a Mac or Linux never asks for a home folder it may not have.
  if (tmp === undefined) tmp = os.tmpdir();
  if (home === undefined) home = os.homedir();
  const w = path.win32;
  const t = w.resolve(tmp);
  const rel = w.relative(t, w.resolve(home));
  const homeOrAbove = !(rel === '..' || rel.startsWith('..' + w.sep)) && !w.isAbsolute(rel);   // home is t or below it ('' when equal)
  return w.parse(t).root === t || homeOrAbove ? [] : [t];
}
function testLeftover(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  const inside = (root) => { const rel = path.relative(root, path.resolve(dir)); return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel); };
  // Review 6: the path test first, so only a temp-root folder is ever stat'ed (a real agent on a hung share never stalls a send).
  // Review 7: anything that throws (no home folder, say) keeps the name, never ends the loop that reads every profile.
  try { if (!leftoverRoots().some(inside)) return false; } catch { return false; }
  try { fs.statSync(dir); return false; } catch (e) { return !!e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'); }
}
function installNames() {
  const names = new Set();
  const add = (v) => {
    if (typeof v !== 'string') return;
    const t = v.trim();
    if (t.length >= NAME_MINLEN && !NAME_STOP.has(t.toLowerCase())) names.add(t);
  };
  // Agents: every profile's display name and its on-disk key, except a test's leftover (kosmos#9652).
  try {
    for (const f of fs.readdirSync(store.PROFILES)) {
      if (!f.endsWith('.json')) continue;
      // One unreadable/garbled profile must not lose the display names of the rest, and still gives its key.
      let profile = null;
      try { profile = JSON.parse(fs.readFileSync(path.join(store.PROFILES, f), 'utf8')); } catch { profile = null; }
      // Review 5: an agent a person connected by hand records connectedAs (registerOnly, since #8112), and connect accepts
      // a temp folder, so such an agent is never a leftover even once its folder is wiped. A test's leftover has none.
      if (profile && !profile.connectedAs && testLeftover(profile.dir)) continue;
      add(f.slice(0, -5));
      if (profile) add(profile.displayName);
    }
  } catch { /* no profiles dir yet: nothing to add */ }
  // Agents, also by their on-disk worker folder, so an agent whose profile write
  // failed but whose folder exists is still covered. A pure-tmux agent that
  // Kosmos never created or connected has neither a profile nor a folder and is
  // left to the prompt rule -- reading the live tmux roster here would make a
  // send path depend on tmux, which it must never do.
  try {
    for (const ent of fs.readdirSync(create.WORKERS_DIR, { withFileTypes: true })) {
      if (ent.isDirectory() && !ent.name.startsWith('.')) add(ent.name);
    }
  } catch { /* no workers dir yet: nothing to add */ }
  // Projects: each project's name (readAll throws UNREADABLE on a damaged file).
  try { for (const p of projects.readAll()) add(p && p.name); } catch { /* unreadable: nothing to add */ }
  // The OS account name, which can appear in a body without a leading path arm
  // ever matching it (the "user name" case beyond home paths).
  try { add(os.userInfo().username); } catch { /* no account info: nothing to add */ }
  // Longest first, so a name that CONTAINS another (e.g. "Mona Lisa" over "Mona")
  // is redacted before its fragment, and the fragment then finds nothing left.
  return [...names].sort((a, b) => b.length - a.length);
}

function scrub(text) {
  if (text == null) return '';
  let out = String(text);
  // Any macOS or Linux account home: /Users/<name> or /home/<name> -> ~. The
  // segment stops at the next / or whitespace or quote, so ONLY the home
  // segment is replaced and EVERY account is covered (not just this machine's)
  // -- a report can quote another agent's path, and that name must not leave
  // either.
  // CASE-INSENSITIVE on purpose (the `i` flag on every arm below). macOS and
  // Windows filesystems are case-insensitive, so a body can quote `/users/joe`
  // or `c:\users\joe` for a real path; a case-sensitive guard narrower than the
  // class it names becomes the leak it was meant to prevent. Over-scrubbing a
  // capitalized non-path token (`/Home/Dashboard`) is the safe direction.
  out = out.replace(/\/(?:Users|home)\/[^/\s"']+/gi, '~');
  // Windows account home: C:\Users\<name> -> ~. store.js carries a real win32
  // branch (roaming AppData), so Windows is a supported install target and a
  // backslash home path must be redacted too -- the POSIX arm above, being
  // forward-slash bound, never reaches it.
  out = out.replace(/[A-Za-z]:\\Users\\[^\\/\s"']+/gi, '~');
  // This machine's own home, for an exotic layout the shapes above miss (a
  // custom $HOME, /var/root, or a non-C:\Users Windows home). BOUNDED with a
  // lookahead (including a backslash) so a home that PREFIXES another dir is
  // not half-rewritten -- an unbounded substring replace turns /home/jo into ~
  // inside /home/joanna, corrupting the body and leaking a fragment.
  let home = null;
  try { home = os.homedir(); } catch { home = null; }
  if (home && !/^\/(?:Users|home)\//i.test(home) && !/^[A-Za-z]:\\Users\\/i.test(home)) {
    const esc = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(esc + '(?=[/\\\\\\s"\']|$)', 'gi'), '~');
  }
  // 🛑 ORDER (kosmos#1760 iter-6): home-path arms (above) -> SECRET arms
  // (next) -> install-NAME arm (END of this function). The name arm MUST run
  // last: if it ran before the secret arms, a project/agent literally named
  // "Token"/"Secret"/"Password" would have its LABEL redacted to [redacted]
  // first, leaving the labelled-assignment secret arm nothing to anchor on and
  // the credential VALUE in the clear. Full name-arm rationale + residuals are
  // documented at that arm at the end of the function.
  // #1760 (audit slice 15): redact SECRETS with the same belt-and-suspenders the
  // names get. The body answers "what bugs did you hit / what's broken / what
  // would help technically", which invites quoting an error, a log line, or a
  // config -- exactly where a live credential rides along. The author prompt now
  // forbids secrets too (roles.js); this is the backstop for a slip, since a
  // credential is the most catastrophic thing a body leaving the machine could
  // carry, and the one class the name/path arms above never touched. Over-
  // redaction is the safe direction (the same choice every arm above makes): a
  // feedback report is about what is rough, never about a literal token value,
  // so a `[redacted-secret]` where a secret-shaped string was costs it nothing.
  //
  // High-confidence provider shapes, each anchored on its OWN fixed prefix so a
  // normal English word can never match. `sk-` also carries a leading
  // non-alphanumeric lookbehind so "risk-management-strategy" (the 's' preceded
  // by 'i') cannot match "sk-management-strategy" inside it and corrupt prose --
  // the one prefix that is a common word-tail. A legitimate word-boundary
  // kebab identifier that happens to start `sk-` (e.g. "sk-button-primary-widget")
  // IS still swallowed; that is the documented over-redaction-is-safe direction,
  // not a bug -- a real credential must not survive because a UI class name might.
  // Stripe keys use `sk_`/`rk_` (underscore, not hyphen) so they need their own
  // arm; Stripe is Kosmos's payment provider, so a Stripe secret quoted in an
  // error is a realistic leak the OpenAI hyphen arm never reaches.
  //
  // This list is a DELIBERATELY CURATED SUBSET of high-frequency prefixes, NOT an
  // exhaustive credential catalogue -- chasing every provider is a treadmill and
  // the backstop's value does not require completeness. The author prompt is the
  // primary defence; a provider not listed here falls to the labelled-assignment
  // arm below and to that prompt. Add a prefix only when it is fixed and
  // high-entropy enough that it cannot match ordinary report prose.
  // EVERY prefix arm carries the same `(?<![A-Za-z0-9])` lookbehind, so none can
  // match mid-word (e.g. `gho_` inside "flagho_..." would otherwise redact "fla"
  // and corrupt the word). The name arm above documents this reasoning for `sk-`;
  // it applies uniformly here.
  const SECRET_PATTERNS = [
    /(?<![A-Za-z0-9])sk-(?:ant-)?[A-Za-z0-9_-]{16,}/g,            // OpenAI / Anthropic keys
    /(?<![A-Za-z0-9])[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/g,      // Stripe secret / restricted keys
    /(?<![A-Za-z0-9])gh[posru]_[A-Za-z0-9]{20,}/g,               // GitHub classic tokens (ghp/gho/ghs/ghr/ghu)
    /(?<![A-Za-z0-9])github_pat_[A-Za-z0-9_]{20,}/g,             // GitHub fine-grained PAT
    /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{20,}/g,                      // npm access token
    /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}/g,                          // AWS access key id
    /(?<![A-Za-z0-9])ASIA[0-9A-Z]{16}/g,                          // AWS temporary access key id
    /(?<![A-Za-z0-9])AIza[A-Za-z0-9_-]{16,}/g,                    // Google API key
    /(?<![A-Za-z0-9])ya29\.[A-Za-z0-9_-]{20,}/g,                  // Google OAuth access token
    /(?<![A-Za-z0-9])xox[baprs]-[A-Za-z0-9-]{10,}/gi,            // Slack bot/user/app tokens
    /(?<![A-Za-z0-9])xapp-[A-Za-z0-9-]{10,}/gi,                   // Slack app-level token
    /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, // three-segment JWT
  ];
  for (const re of SECRET_PATTERNS) out = out.replace(re, '[redacted-secret]');
  out = maskByteRuns(out, '[redacted-secret]');   // long runs of byte numbers as well
  // A credential embedded in a URL's userinfo: `scheme://user:PASSWORD@host` (a
  // pasted DB connection string or curl URL, very common in a "what broke"
  // report). Keep scheme+user, redact the password before the `@`. The user part
  // is optional so `redis://:pass@host` is covered too.
  // 🛑 EVERY run here is BOUNDED (kosmos#1760 iter-7). An unbounded `*`/`+` before
  // a required terminator (`://`, `@`) is O(N^2) via backtracking, and scrub()
  // runs SYNCHRONOUSLY on the board's event loop over agent-authored free text
  // where a long dotted/hex run (a stack trace, a digest chain) or a long
  // no-`@` connection-string fragment is ordinary -- so an unbounded quantifier
  // would stall the board and break this module's "a send can never block"
  // invariant. Real schemes are <=32 chars and userinfo is short, so the caps
  // below never truncate a real credential.
  out = out.replace(/([a-z][a-z0-9+.-]{0,31}:\/\/[^\s:@/]{0,200}:)[^\s:@/]{1,200}@/gi, '$1[redacted-secret]@');
  // HTTP auth headers: keep the scheme word, redact the credential. `Bearer`
  // (JWT/opaque) ENDS on a non-`.`/`-` char so a trailing sentence period
  // ("...Bearer abc123. then") is given back, not eaten. `Basic` is base64
  // user:pass; its char class has no `.` so it stops at a period on its own. Both
  // use the non-alnum lookbehind idiom (not `\b`) for consistency with the arms above.
  out = out.replace(/(?<![A-Za-z0-9])(Bearer\s+)[A-Za-z0-9._~+/=-]{15,}[A-Za-z0-9_~+/=]/gi, '$1[redacted-secret]');
  out = out.replace(/(?<![A-Za-z0-9])(Basic\s+)[A-Za-z0-9+/]{15,}={0,2}/gi, '$1[redacted-secret]');
  // A labelled assignment `<label> = <value>`: keep the label + separator, redact
  // ONLY a >=8-char no-space value THAT LOOKS LIKE A CREDENTIAL. Four deliberate
  // parts:
  //   * The leading lookbehind is `(?<![A-Za-z0-9])` NOT `\b`: `\b` does not fire
  //     between `_` and a letter, so `client_secret=`, `access_token=`,
  //     `refresh_token:`, `api_secret=`, `private_key=` -- the exact snake_case
  //     shapes a config or .env quotes -- would slip through. The lookbehind lets
  //     a `_`/`-`/space/start precede the label, so those anchor on their trailing
  //     `secret`/`token`/`key`.
  //   * The separator group `(["']?\s*[:=]\s*["']?)` tolerates a quote on EITHER
  //     side, so a JSON body `"api_key": "value"` / `"token":"value"` -- the most
  //     common way a config or an API error is pasted into a report -- matches, not
  //     just the unquoted `token=value` form. The quotes are captured INTO $2 so
  //     they survive in the output; the value's own closing quote is left outside
  //     the match, so `"[redacted-secret]"` stays balanced.
  //   * The value carries a `(?=[^\s'"]*[0-9~=+\/])` requirement: it must contain
  //     a digit or a base64 symbol. `.` and `-` are DELIBERATELY EXCLUDED from this
  //     set even though a credential may contain them, because they are also
  //     ordinary prose: a sentence-final period ("token: undefined.") and a
  //     hyphenated word ("token: read-only", "not-found") would otherwise trip the
  //     guard and gut exactly the diagnostic bug-signal a report is FOR -- the word
  //     after the label is often the finding itself. A real credential essentially
  //     always carries a digit or a base64 symbol, or is caught by a provider arm
  //     above; the residual (a value of only letters/`.`/`-` with no digit or
  //     base64 symbol) falls to the author prompt, the primary defence.
  //   * The value class stops at `& , ;` as well as whitespace/quotes, so a query
  //     string ("token=abc123&email=x"), a comma list ("token=undefined,count=5")
  //     and a cookie/config chain ("session=x;token=def456;secure=1") each redact
  //     only their own secret param and leave the rest intact -- rather than one
  //     greedy match swallowing across the separators (kosmos#1760 iter-8). And
  //     the capture ENDS on a non-delimiter so trailing SENTENCE punctuation
  //     ("token=abc123.", "(token=abc123)") is given back, not eaten.
  //   * Every quantifier is BOUNDED (`{8}` existence gate, `{0,512}` scan + capture)
  //     so a multi-MB degenerate run in agent-authored free text cannot drive V8's
  //     regex to a stack overflow -- scrub() runs synchronously on the board event
  //     loop, so the same "no unbounded run" rule the URL arm follows applies here.
  //     512 is far above any real credential length.
  //   * Known residual, stated like the name arm states its own: a value with NO
  //     separator ("the token is abcd1234efgh") is not caught by this arm, and a
  //     generic all-letters credential (no digit/symbol) is not caught either.
  //     Both fall to the provider-shape arms above or to the author prompt, the
  //     primary defence -- this arm is the backstop, not the whole wall.
  out = out.replace(/(?<![A-Za-z0-9])(api[_-]?key|secret|token|password|passwd|key)(["']?\s*[:=]\s*["']?)(?=[^\s'"&,;]{8})(?=[^\s'"&,;]{0,512}[0-9~=+\/])([^\s'"&,;]{0,512}[^\s'"&,;.:!?()\[\]{}<>])/gi, '$1$2[redacted-secret]');
  // #2037 (revision): redact this install's identifying names as a backstop to the
  // author prompt -- AFTER the secret arms above (see the ordering note). Unicode-
  // aware lookarounds, not `\b`: `\b` fires only at ASCII, so an accented/CJK name
  // or one bordered by punctuation would leak. Longest-first (installNames sorts)
  // so a fragment cannot pre-empt a full name; a name that is also a common word is
  // over-redacted, the safe direction. Residuals (a name below NAME_MINLEN, a bare
  // fragment of a multi-word name, a normalization variant) fall to the prompt.
  for (const n of installNames()) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp('(?<![\\p{L}\\p{N}_])' + esc + '(?![\\p{L}\\p{N}_])', 'giu'), '[redacted]');
  }
  return out;
}

/** Parse `generated_at` out of a report's frontmatter header, or null. The
 *  field is the LAST line of the header, so match it WITHIN the `---`...`---`
 *  block rather than expecting more header after it (which never comes). */
function generatedAt(rawReport) {
  if (typeof rawReport !== 'string') return null;
  const fm = rawReport.match(/^---\n([\s\S]*?)\n---\n/);
  if (!fm) return null;
  const m = fm[1].match(/(?:^|\n)generated_at:\s*([^\n]+)/);
  return m ? m[1].trim() : null;
}

function versionFields(raw) {
  const v = feedback.frontmatterVersion(raw);
  return { ...(v.version ? { version: v.version } : {}), ...(v.platform ? { platform: v.platform } : {}) };
}

/**
 * The payload for a day, matching the #2246 collect contract EXACTLY. Returns
 * null when there is no report for that day (nothing to send). `consent.given`
 * is always true because a send only happens when the opt-in is on; the field
 * is kept explicit so the stored record is self-describing.
 */
function payload(date) {
  const d = date || feedback.today();
  const raw = feedback.read(d);
  if (raw == null) return null;
  let install = null;
  try { install = require('./ping').installId(); } catch { install = null; }
  return {
    install: install || 'unknown',
    date: d,
    generated_at: generatedAt(raw) || new Date().toISOString(),
    /* kosmos#9924: as the report's header says, stamped when it was written; a report written before #9924 sends
       neither (its digest line reads "version not recorded"), never the version it happens to go out from. */
    ...versionFields(raw),
    body: scrub(feedback.sendBody(d)),   // kosmos#5317: no writer names in the headings, built from the stored sections
    consent: { given: true, version: CONSENT_VERSION },
  };
}

/**
 * 🛑 A TEST RUN MUST NEVER PHONE HOME. `NODE_TEST_CONTEXT` is set by node's own
 * test runner in every test process and by nothing else, so it cannot be true
 * for a real install and cannot be false for a test -- the same signal ping.js
 * settled on after keying on a data-path variable silently disabled telemetry.
 */
function underTest() {
  return Boolean(process.env.NODE_TEST_CONTEXT);
}

/**
 * Send a day's report IF the person has opted in. Fire-and-forget: returns
 * nothing, so no future edit can make a report-write wait on the network. A
 * missing or down collector (including the 404 before the collect route ships)
 * loses nothing -- the report is already safe on disk.
 */
function maybeSend(date, onOk) {
  try {
    /* Only guard the REAL network. A test that injected its own sender touches
       no network, so guarding it there would make the send path untestable --
       ping.js's exact reasoning. */
    if (!sender && underTest()) return;
    if (!read().on) return;
    const data = payload(date);
    if (!data) return;   // no report for that day, nothing to send
    const post = sender || ((url, init) => fetch(url, init));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    Promise.resolve(post(endpoint(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
      signal: ctl.signal,
      // #5317 review 3: as sendNow, a loopback stub under test may not redirect this to a real host.
      ...(sandboxed() ? { redirect: 'error' } : {}),
    })).then((res) => {
      // kosmos#4766: `onOk` runs only when the collector accepted the report. A
      // fetch Response with ok:false (a 4xx/5xx) is a failure; an injected test
      // sender that resolves with nothing counts as accepted. It is guarded so a
      // throw in it can never become an unhandled rejection.
      if (typeof onOk === 'function' && !(res && res.ok === false)) {
        try { onOk(); } catch { /* never reach the caller */ }
      }
    }).catch(() => { /* fire and forget: no collector, no problem */ })
      .finally(() => clearTimeout(timer));
  } catch { /* nothing here may reach the caller */ }
}

/** sha256 of a report body: what the `sentHash` marker compares. The RAW body
 *  (frontmatter stripped, not scrubbed): the header's generated_at changes on
 *  every rewrite even when the words do not, and scrub() output changes when an
 *  agent or project is added, neither of which is a new report. */
function bodyHash(body) {
  return crypto.createHash('sha256').update(String(body)).digest('hex');
}

/**
 * The board-sweep entry point, called on a repeating timer (hourly). Sends a
 * day's report once, and AGAIN when it changed after it was sent (kosmos#4766),
 * but never sooner than RESEND_MIN_MS after the previous send. The short-lived
 * `kosmos feedback` CLI cannot fire-and-forget a send (it exits), so the
 * long-lived board owns the trigger (#2037 PR-C1). Dedup lives here, not in
 * maybeSend, so the direct/test callers of maybeSend keep their unguarded
 * semantics.
 *
 *   same day, same body            -> no POST, ever
 *   same day, body changed         -> POST once RESEND_MIN_MS has passed
 *   a new day                      -> POST (as before)
 *   old file (`sent` date only)    -> the content is unknown, so one POST, which
 *                                     records the hash; then as above
 *
 * The collector keeps one record per install per day and REPLACES it on a
 * same-day re-send (chaoskosmos-site api/_feedbackcore.js), so a re-send updates
 * the day's report rather than adding a second one.
 *
 * Known consequence (review of #4766, accepted): the collector keeps only the
 * LATEST version per install and day, so a shorter or different rewrite replaces
 * a fuller earlier one there. Accepted because the day's report is the agent's
 * own latest word; the latest version is the intended one.
 *
 * 🛑 THE DATE AND TIME ARE MARKED BEFORE THE POST, THE HASH ONLY AFTER IT
 * SUCCEEDS. Marking `sent`/`sentAt` up front means a down collector can never
 * make the sweep POST more than once per RESEND_MIN_MS. `sentHash` is written
 * only when the collector accepted the POST, so a FAILED send leaves the old
 * hash (or none) behind and the same content is retried after the interval,
 * rather than being recorded as delivered and lost for good. Returns nothing
 * (like maybeSend), so no caller can wait on it. `now` (epoch ms) is the test
 * seam for the clock.
 */
function sendDailyOnce(date, now) {
  try {
    // Same guard maybeSend applies, but EARLIER so a test run does not even
    // record a `sent` marker for a send that the underTest guard will block.
    // Only when nothing has been injected: a test with its own sender is
    // exercising the real path and must be allowed to mark + send.
    if (!sender && underTest()) return;
    const d = date || feedback.today();
    const t = Number.isFinite(now) ? now : Date.now();
    const st = read();                    // one read for both gates, atomic within the tick
    if (!st.on) return;                   // opt-in gate (default ON; the person opts out in Settings)
    const body = feedback.readBody(d);
    if (body == null) return;             // no report for that day, nothing to mark or send
    const h = bodyHash(body);
    if (st.sent === d) {
      if (st.sentHash === h) return;      // sent today, and nothing changed since
      // Changed (or an old marker with unknown content): wait out the interval.
      // An unknown time, or one in the future (a clock set back), counts as
      // elapsed: the send it allows records a real time, so it happens once.
      const age = st.sentAt == null ? Infinity : t - st.sentAt;
      if (age >= 0 && age < withdrawFloor(st, d)) return;   // kosmos#11560: a shorter wait after a withdrawal
    }
    // Mark first, and only send if the mark PERSISTED. If the setting-file write
    // fails (disk full/permission) we do NOT send: an unrecorded send would make
    // every hourly sweep re-POST the same report to the collector forever,
    // which is the exact failure this guard exists to prevent. A missed send
    // (favouring not-sending) is the safe direction for a best-effort report.
    // Before the POST: the date and the attempt time. The hash of what was last
    // DELIVERED is kept for the same day (a failed re-send must not erase it),
    // and dropped on a new day (it described another day's report).
    const keep = st.sent === d ? st.sentHash : null;
    if (!markSent(d, keep, t).ok) return;
    flushChangedDay(st, d, t);   // #5317: the day the record named before this mark (review 3: only once the mark held)
    maybeSend(d, () => {
      // After the collector accepted it: record what was delivered, but only if
      // no later attempt has marked since (that attempt records its own).
      delivered(d, t, h);
    });
  } catch { /* nothing here may reach the caller */ }
}

/**
 * kosmos#5317 review 1: the board's hourly sweep. Today's report, as before, and FIRST the day before when it was the
 * last day sent and its report changed since (a second agent wrote at 22:30 after the first one's report went at
 * 22:00: the resend is due at 01:30, when "today" is already the next day). Only while the send record still names
 * that day, so it cannot repeat: once today's report is sent, the record names today and the day before is done.
 */
function sweepTick(now) {
  try {
    const t = Number.isFinite(now) ? now : Date.now();
    const n = new Date(t);
    const prev = feedback.dateKey(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1));
    parkOldWithdrawal(t);   // kosmos#11560
    const st = read();
    // kosmos#8900 review 2: a queued yesterday is sent by drainCorrections alone, so it never goes twice.
    if (st.ok && st.sent === prev && !(st.pending || []).some((x) => x.date === prev)) {
      const body = feedback.readBody(prev);
      if (body != null && bodyHash(body) !== st.sentHash) sendDailyOnce(prev, t);
    }
    sendDailyOnce(feedback.dateKey(n), t);
    drainCorrections(t);   // kosmos#8900
  } catch { /* nothing here may reach the caller */ }
}

/**
 * kosmos#8900: queue an EARLIER day whose report changed (a note was added) to be sent once more. The one-day send
 * record (`sent`, `sentHash`, `sentAt`) is left alone, so today's send timing does not move. A day already queued is
 * reset to no tries. Today is refused (it goes the normal way), and so is a bad or future date.
 */
function queueCorrection(date, now) {
  const t = Number.isFinite(now) ? now : Date.now();
  if (!feedback.isDateKey(date) || date >= feedback.dateKey(new Date(t))) return { ok: false, why: 'date' };
  const st = read();
  if (!st.ok) return { ok: false, why: 'unreadable' };
  // Review 2: only a day Kosmos has already started sending (markSent's list, or the record's own day for a file from
  // before the list), so a note never sends a report that was kept here for the first time.
  if (!((st.offered || []).includes(date) || st.sent === date)) return { ok: false, why: 'unsent' };
  let full = false;
  const w = write((cur) => {
    const others = (cur.pending || []).filter((x) => x.date !== date);   // no file yet: no list
    // Review 5: a full list refuses the new day rather than dropping the oldest, which was already told it goes.
    if (others.length >= PENDING_MAX) { full = true; return null; }
    return { pending: others.concat([{ date, tries: 0 }]) };
  });
  if (full) return { ok: false, why: 'full' };
  return w.ok ? { ok: true } : { ok: false, why: 'unsaved' };
}

/**
 * kosmos#8900: the board's hourly check sends ONE queued earlier day: the first in the list, through maybeSend (the
 * same payload, scrub, endpoint, timeout and test guard as every other send). The try is counted and saved BEFORE the
 * POST, so a send that never answers still uses up a try; the day leaves the list when the collector accepts it, or
 * after PENDING_TRIES tries. With sending switched off the list is cleared, so turning sending back on later does not
 * send corrections queued before. Never throws.
 */
function drainCorrections(now) {
  try {
    if (!sender && underTest()) return;
    const st = read();
    if (!st.ok || !st.pending || !st.pending.length) return;
    if (!st.on) { write({ pending: null }); return; }
    // Review 5: a queued day that is not before today (a clock set back) is left alone: today goes the normal way.
    const today = feedback.dateKey(new Date(Number.isFinite(now) ? now : Date.now()));
    let list = st.pending.filter((x) => x.date < today);
    // Review 8: a used-up record day is found anywhere in the list, not only at its head, since keep() drops them all.
    const spentRecordDay = list.find((x) => x.tries >= PENDING_TRIES && x.date === st.sent) || null;
    while (list.length && list[0].tries >= PENDING_TRIES) list = list.slice(1);   // review 1: a used-up day does not cost the hour
    /* Review 3: a used-up day that is also the record's day is marked handled, so sweepTick's resend of yesterday and
       flushChangedDay do not go on trying it past the three tries the note promised. Review 4: with the hash its LAST
       try sent (`h`), never the report's hash now, so a rewrite after the last try is still a change and still goes. */
    const keep = (cur) => (cur.pending || []).filter((x) => x.tries < PENDING_TRIES);   // review 5: built from the write's own read
    // A used-up day with no recorded hash (its report was gone at every try) needs no marking: the hourly check resends
    // a record day only when its report exists and changed.
    if (spentRecordDay && spentRecordDay.h) {
      // Review 7: only while the record still names that day; a later day marked in between keeps its own hash.
      if (!write((cur) => { const l = keep(cur); return { ...(cur.sent === spentRecordDay.date ? { sentHash: spentRecordDay.h } : {}), pending: l.length ? l : null }; }).ok) return;
    }
    if (!list.length) { write((cur) => { const l = keep(cur); return { pending: l.length ? l : null }; }); return; }
    const first = list[0];
    const body = feedback.readBody(first.date);
    const h = body == null ? null : bodyHash(body);
    // review 4: the try records the hash it sends; review 5: the count is applied to the list as it is at write time
    const w = write((cur) => {
      const l = keep(cur).map((x) => (x.date === first.date ? { date: x.date, tries: x.tries + 1, ...(h ? { h } : {}) } : x));
      return { pending: l.length ? l : null };
    });
    if (!w.ok) return;   // the try could not be counted: do not send, so it cannot repeat for ever
    maybeSend(first.date, () => {
      // Review 2: a note added while this send was in flight changed the report: keep the day queued so it goes again.
      const nowBody = feedback.readBody(first.date);
      if (nowBody != null && h != null && bodyHash(nowBody) !== h) return;
      write((cur) => {
        if (!cur.ok) return null;
        const rest = (cur.pending || []).filter((x) => x.date !== first.date);
        const patch = { pending: rest.length ? rest : null, ...(isWithdrawn(cur, first.date) ? { withdrawn: withoutDay(cur, first.date) } : {}) };
        // Review 1: when this day is also the record's day, record what was delivered, so the record does not count it
        // as changed and undelivered.
        if (cur.sent === first.date && h != null) patch.sentHash = h;
        return patch;
      });
    });
  } catch { /* nothing here may reach the caller */ }
}

/**
 * kosmos#5317 review 2: the send record names ONE day. As it moves to a new day, the day it named is sent once more
 * if that report changed since its last delivery (a second agent wrote after the first agent's report went, or the
 * last send failed). Without this, the record moving on was the only thing that remembered the change, and it was
 * lost. At most once per change of day, so it cannot flood the collector; a failure here is not retried.
 */
function flushChangedDay(st, d, t) {
  try {
    // Only a day BEFORE the one being sent (review 4: a write that straddled midnight sends an older day, and the newer
    // day it rewinds from is left to the sweep, which sends it once).
    if (!st || !st.ok || !st.sent || !(st.sent < d)) return;
    // The last attempt may still be in flight (a send times out after 5 s), and its delivered hash is recorded only
    // when it answers: within a minute of it, whatever the record's hash says, nothing is sent again (review 3).
    if (st.sentAt != null && t - st.sentAt >= 0 && t - st.sentAt < RETRY_MIN_MS) return;
    if ((st.pending || []).some((x) => x.date === st.sent)) return;   // kosmos#8900 review 2: queued, so the drain sends it
    // kosmos#11560: a withdrawal of the day being left goes on the queue, which is retried, not on this one try.
    if (isWithdrawn(st, st.sent)) {
      let q; try { q = queueCorrection(st.sent, t); } catch { q = { ok: false }; }
      if (q && q.ok) return;   // the day stays listed until delivered, so a spent or cancelled queue is filled again
    }
    const body = feedback.readBody(st.sent);
    if (body != null && bodyHash(body) !== st.sentHash) maybeSend(st.sent);
  } catch { /* best effort */ }
}

function markSent(date, hash, at) {
  // kosmos#8900 review 2: every real send marks first, so this is where a day joins the days offered to the team.
  return write((cur) => {
    const offered = ((cur.ok && cur.offered) || []).filter((d) => d !== date).concat(feedback.isDateKey(date) ? [date] : []).sort().slice(-OFFERED_MAX);
    return { sent: date, sentHash: hash || null, sentAt: Number.isFinite(at) ? at : null, offered: offered.length ? offered : null };
  });
}

// #5294 review 2: a FAILED send (nothing delivered today) may be retried by writing again, but not sooner than this,
// so an agent looping on `feedback write` against a down or rate-limiting collector cannot flood it.
const RETRY_MIN_MS = 60 * 1000;
/* kosmos#11560: while a withdrawal of `d`'s report is not yet delivered, a changed report waits this long after the last
   send instead of RESEND_MIN_MS, in sendNow and on the hourly check alike: the team's copy still holds the line, and
   withdrawing line after line (or a write and a withdraw in a loop) still cannot send more than one report per window. */
const WITHDRAWN_MAX = 31;   // kosmos#11560: days listed as withdrawn and not yet delivered, newest kept
const WITHDRAW_MIN_MS = 10 * 60 * 1000;
/* It is the day's floor while the day is listed, so other changes made meanwhile go out on it too: still one report per
   window at most. */
function withdrawFloor(st, d, withdrawing) { return withdrawing || isWithdrawn(st, d) ? WITHDRAW_MIN_MS : RESEND_MIN_MS; }
function isWithdrawn(st, d) { return !!(st && Array.isArray(st.withdrawn) && st.withdrawn.includes(d)); }
/* The list without day d (null when empty), for a write patch. */
function withoutDay(cur, d) { const l = (cur.withdrawn || []).filter((x) => x !== d); return l.length ? l : null; }
/* kosmos#11560: a listed day before today is put back on the correction queue whenever it is not on it, at every
   hourly check while sending is on: so a queue that gave up after its tries, or was cleared by switching sending off,
   is filled again until the day is delivered as it is on disk. A day Kosmos never sent cannot be queued, and has no
   copy with the team, so it leaves the list; so does a day whose report is gone. A collector that refuses one day for
   good costs one failed send per hour until 31 newer days push it out of the list. */
function parkOldWithdrawal(t) {
  const st = read();
  if (!st.ok || !st.on || !st.withdrawn) return;
  const today = feedback.dateKey(new Date(t));
  for (const day of st.withdrawn) {
    if (!(day < today) || (read().pending || []).some((x) => x.date === day)) continue;
    let gone = false; try { gone = feedback.readBody(day) == null; } catch { gone = false; }
    if (gone) { write((cur) => (isWithdrawn(cur, day) ? { withdrawn: withoutDay(cur, day) } : null)); continue; }   // nothing left to send
    let q; try { q = queueCorrection(day, t); } catch { q = { ok: false, why: 'unsaved' }; }
    if (!q.ok && (q.why === 'unsent' || q.why === 'date')) write((cur) => (isWithdrawn(cur, day) ? { withdrawn: withoutDay(cur, day) } : null));
  }
}

/* After a delivery of `d` at `t`: record what was delivered, and end the withdrawal only when the report on disk is
   still the one delivered (a withdrawal made while it was in flight stays pending). */
function delivered(d, t, h) {
  const cur = read();
  if (!(cur.ok && cur.sent === d && cur.sentAt === t)) return;
  let now = null; try { const b = feedback.readBody(d); now = b == null ? null : bodyHash(b); } catch { now = null; }
  write(isWithdrawn(cur, d) && now === h ? { sentHash: h, withdrawn: withoutDay(cur, d) } : { sentHash: h });
}
/* #5294 review 2: a test harness is not always under `node --test` (a file run directly is not), so the runner signal
   alone let a CLI test POST a real report. Fixtures keep their data in a temp folder and a real install never does, so
   a data root under a FIXED temp root counts as a test too. Review 3: never os.tmpdir(), which follows the caller's
   TMPDIR/TEMP: a runner that sets TMPDIR=/ would make every real install look like a test. On Windows none of these
   roots resolve, so only the runner signal applies there. This gates sendNow only; the board's sweep (maybeSend,
   sendDailyOnce) keeps its runner-only guard. */
function sandboxed() {
  if (underTest()) return true;
  try {
    const roots = LEFTOVER_ROOTS.map((r) => { try { return fs.realpathSync(r); } catch { return r; } });
    let base = BASE; try { base = fs.realpathSync(BASE); } catch { /* not created yet: compare as given */ }
    return roots.some((r) => base === r || base.startsWith(r.endsWith(path.sep) ? r : r + path.sep));
  } catch { return false; }
}
/** A loopback endpoint: the only kind a sandboxed sendNow may POST to. */
function loopback(url) {
  try { return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; }
}

/**
 * kosmos#5294: send a day's report NOW and say what happened, for `kosmos feedback write`. The day-one report: an
 * agent read "It stays on this computer." (true when #2158 wrote it, stale once sending shipped), believed its report
 * never reached the team, and posted it in the community instead. The board's hourly sweep did send it, later.
 *
 * The gates sendDailyOnce uses, with two differences (review 1 of #5294): the person's opt-out (an UNREADABLE setting is
 * its own state, never called "off"); unchanged-since-delivered; then the #4766 floor (a CHANGED report waits
 * RESEND_MIN_MS) applies ONLY when a version was actually DELIVERED today (`sentHash` set). With nothing delivered,
 * the person's write is the retry, so a failed send can be retried by writing again, instead of being told to wait for
 * a board sweep that only covers today and only after the floor. Then the mark, persisted BEFORE the POST; then the
 * POST; and the delivered hash only after the collector accepted it. The test guard comes after the opt-out and the
 * report checks; it still blocks before anything is marked. Same payload, scrub, endpoint and timeout as maybeSend.
 *
 * Resolves (never rejects) to { state }, one of:
 *   sent     the collector accepted it          already  delivered today, and unchanged since
 *   later    changed, but a version was DELIVERED < 3 h ago   off   the person switched sending off
 *   unreadable  the setting file cannot be read, so nothing is sent (the safe direction)
 *   soon     nothing delivered today, and a send was started under a minute ago (RETRY_MIN_MS): failed, or in flight
 *   none     no report for that day             failed   not confirmed: refused, unreachable, or timed out (may have landed)
 *   unsent   the marker could not be saved, so nothing was sent (the sweep's own rule)
 *   blocked  a test (under the runner, or with its data in a temp folder) aimed at a real address: loopback only
 * `o.withdrawn` (kosmos#11560, `kosmos feedback withdraw`): records the withdrawal as pending, and waits WITHDRAW_MIN_MS
 * instead of RESEND_MIN_MS; inside it the answer is `held` (the hourly check sends it), never `later`.
 */
function sendNow(date, now, o) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (state) => { if (!settled) { settled = true; resolve({ state }); } };
    try {
      const d = date || feedback.today();
      const t = Number.isFinite(now) ? now : Date.now();
      const st = read();
      if (!st.ok) return done('unreadable');
      const withdrawing = !!(o && o.withdrawn === true);
      // kosmos#11560: recorded even with sending off, so switching it back on sends the withdrawal after the short wait.
      if (withdrawing && !isWithdrawn(st, d) && feedback.readBody(d) != null
        && !write((cur) => ({ withdrawn: [...(cur.withdrawn || []).filter((x) => x !== d), d].sort().slice(-WITHDRAWN_MAX) })).ok) return done('unsent');
      if (!st.on) return done('off');
      const body = feedback.readBody(d);
      if (body == null) return done('none');
      if (!sender && sandboxed() && !loopback(endpoint())) return done('blocked');
      const h = bodyHash(body);
      const age = st.sentAt == null ? Infinity : t - st.sentAt;
      if (st.sent === d && st.sentHash) {   // a version was DELIVERED today
        if (st.sentHash === h) {
          if (withdrawing || isWithdrawn(st, d)) write((cur) => (isWithdrawn(cur, d) ? { withdrawn: withoutDay(cur, d) } : null));   // the team already has it
          return done('already');
        }
        if (age >= 0 && age < withdrawFloor(st, d, withdrawing)) return done(withdrawing ? 'held' : 'later');
      } else if (st.sent === d && age >= 0 && age < RETRY_MIN_MS) {
        return done('soon');                // review 2: a failed attempt under a minute ago; do not hammer the collector
      }
      const data = payload(d);
      if (!data) return done('none');
      const keep = st.sent === d ? st.sentHash : null;
      if (!markSent(d, keep, t).ok) return done('unsent');
      flushChangedDay(st, d, t);   // #5317: the day the record named before this mark (review 3: only once the mark held)
      const post = sender || ((url, init) => fetch(url, init));
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 5000);
      Promise.resolve(post(endpoint(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
        signal: ctl.signal,
        // review 1: under test a loopback stub could redirect to a real host; refuse redirects there.
        ...(sandboxed() ? { redirect: 'error' } : {}),
      })).then((res) => {
        if (res && res.ok === false) return done('failed');
        delivered(d, t, h);
        done('sent');
      }).catch(() => done('failed'))
        .finally(() => clearTimeout(timer));
    } catch { done('failed'); }
  });
}

/**
 * kosmos#5294: the one sentence `kosmos feedback write` prints after saving, per sendNow state. Both CLIs (install/
 * kosmos and tools/windows/kosmos-cli.js) print THIS, so they cannot drift. Each says where the report is and, when
 * it left the computer, where it went and what was taken out first.
 */
const WRITE_MESSAGES = Object.freeze({
  sent: 'Saved today\'s product-feedback report and sent it to the Kosmos team (installkosmos.com), with home paths and the names and keys Kosmos recognises taken out first. A copy stays on this computer.',
  already: 'Saved today\'s product-feedback report. It is the same as the one already sent to the Kosmos team today, so nothing new was sent.',
  later: 'Saved today\'s product-feedback report. A report from today (this one or another agent\'s) already reached the Kosmos team, and Kosmos sends the updated day at most every three hours, so this one goes with the next send.',
  off: 'Saved today\'s product-feedback report on this computer only. Sending feedback to the Kosmos team is switched off (Settings, Automation), so it was not sent.',
  unreadable: 'Saved today\'s product-feedback report on this computer only. Kosmos could not read its feedback-sending setting, so it did not send it.',
  none: 'Saved today\'s product-feedback report on this computer.',
  failed: 'Saved today\'s product-feedback report on this computer, but Kosmos could not confirm it reached the Kosmos team just now. Kosmos may try again later today while it is running; to be sure, write the same report again with kosmos feedback write in a few minutes.',
  soon: 'Saved today\'s product-feedback report on this computer. A send started less than a minute ago has not been confirmed yet, so this one waits: write it again with kosmos feedback write in a minute.',
  unsent: 'Saved today\'s product-feedback report on this computer, but it could not be sent: Kosmos could not record the send. It was not sent.',
  blocked: 'Saved today\'s product-feedback report on this computer. Not sent: this is a test run (or its data is in a temporary folder).',
});
function writeMessage(state) { return WRITE_MESSAGES[state] || WRITE_MESSAGES.none; }
/* kosmos#8896: what `kosmos feedback note` prints after adding a note to TODAY's report and sending it, per sendNow
   state, in both CLIs. Its own table, not write's: write's "failed" and "soon" say to write the report again, and a
   whole write replaces the section, so it would delete the note the agent just added. */
const NOTE_MESSAGES = Object.freeze({
  sent: 'Added the note to today\'s product-feedback report and sent the report to the Kosmos team (installkosmos.com), with home paths and the names and keys Kosmos recognises taken out first. A copy stays on this computer.',
  already: 'Added the note to today\'s product-feedback report on this computer. Nothing new was sent just now.',
  later: 'Added the note to today\'s product-feedback report. A report from today already reached the Kosmos team, and Kosmos sends the updated day at most every three hours, so the note goes with the next send while Kosmos is running.',
  off: 'Added the note to today\'s product-feedback report on this computer only. Sending feedback to the Kosmos team is switched off (Settings, Automation), so it was not sent.',
  unreadable: 'Added the note to today\'s product-feedback report on this computer only. Kosmos could not read its feedback-sending setting, so it did not send it.',
  none: 'Added the note to today\'s product-feedback report on this computer.',
  failed: 'Added the note to today\'s product-feedback report on this computer, but Kosmos could not confirm the report reached the Kosmos team just now. Nothing more to do: Kosmos tries again on a later hourly check while it is running. Do not write the whole report again for this: that would replace the note.',
  soon: 'Added the note to today\'s product-feedback report on this computer. A send started less than a minute ago has not been confirmed yet, so the note waits: nothing more to do, Kosmos sends the changed report on a later hourly check while it is running. Do not write the whole report again for this: that would replace the note.',
  unsent: 'Added the note to today\'s product-feedback report on this computer, but it could not be sent: Kosmos could not record the send. It was not sent.',
  blocked: 'Added the note to today\'s product-feedback report on this computer. Not sent: this is a test run (or its data is in a temporary folder).',
});
function noteMessage(state) { return NOTE_MESSAGES[state] || NOTE_MESSAGES.none; }
/* kosmos#11560: what `kosmos feedback withdraw` prints after taking a line out of TODAY's report and sending it (sendNow
   with `withdrawn`, so never `later`). The team keeps one copy per computer and day, and a send takes the place of the
   copy that had the line. Every answer that sent nothing says an earlier copy may still have it. */
const W_HEAD = 'Withdrew the line from today\'s product-feedback report';
const W_STILL = ' If an earlier copy of today\'s report reached the Kosmos team, it still has the line.';
const W_LATER = ' Kosmos sends it on a later hourly check while it is running, usually within the hour; until then their copy may still have the line.';
const WITHDRAW_MESSAGES = Object.freeze({
  sent: W_HEAD + ' and sent the changed report to the Kosmos team (installkosmos.com), where it should take the place of the copy they had for today.',
  already: W_HEAD + ' on this computer. Nothing new was sent just now.',
  off: W_HEAD + ' on this computer. Sending feedback to the Kosmos team is switched off (Settings, Automation), so nothing was sent. If sending is switched back on, the changed report goes on a later hourly check.' + W_STILL,
  unreadable: W_HEAD + ' on this computer. Kosmos could not read its feedback-sending setting, so it did not send the changed report.' + W_STILL,
  none: W_HEAD + ' on this computer.',
  failed: W_HEAD + ' on this computer, but Kosmos could not confirm the changed report reached the Kosmos team just now.' + W_LATER,
  soon: W_HEAD + ' on this computer. A send started less than a minute ago has not been confirmed yet.' + W_LATER,
  held: W_HEAD + ' on this computer. A send of today\'s report was started less than ten minutes ago.' + W_LATER,
  unsent: W_HEAD + ' on this computer, but the changed report could not be sent: Kosmos could not record the send.' + W_STILL,
  blocked: W_HEAD + ' on this computer. Not sent: this is a test run (or its data is in a temporary folder).' + W_STILL,
});
function withdrawMessage(state) { return WITHDRAW_MESSAGES[state] || WITHDRAW_MESSAGES.none; }
/* kosmos#11560: said after every withdrawal, whatever was sent: the verb reaches the two copies of the report, nothing else. */
const WITHDRAW_REACH = 'Anything already copied out of a report that was sent (a copy the team downloaded, a card, a summary) is not changed by this. Only the line itself was taken out: if the point went on over more lines, withdraw each of them too (kosmos feedback show lists the report).';
/* kosmos#8896, #8900: after a note on an EARLIER day's report, queue that day to be sent once more (drainCorrections,
   on the board's hourly check) and say what will happen. One function, so the sentence can never promise a send that
   was not queued. `date` is the day the note was added to. Never throws. */
function noteEarlierDay(date, now) { return earlierDay(date, now, 'Added the note to', 'note'); }
/* kosmos#11560: the same, after `kosmos feedback withdraw` on an earlier day. */
function withdrawEarlierDay(date, now) {
  // Listed as withdrawn, as today's are, so the hourly check queues it again until it is delivered: a spent queue, or
  // sending switched off and back on, does not lose it. Only a day Kosmos has sent: one it never sent has no copy there.
  let listed = false;
  try {
    const st = read();
    if (st.ok && ((st.offered || []).includes(date) || st.sent === date)) {
      listed = isWithdrawn(st, date)
        || write((cur) => ({ withdrawn: [...(cur.withdrawn || []).filter((x) => x !== date), date].sort().slice(-WITHDRAWN_MAX) })).ok;
    }
  } catch { listed = false; }
  return earlierDay(date, now, 'Withdrew the line from', 'change', 'If a copy of that day\'s report already reached the Kosmos team, it still has the line.',
    'Until it goes, the copy they have of that day may still have the line.', listed);
}
function earlierDay(date, now, lead, thing, still, until, listed) {
  const head = lead + ' your report of ' + date + ', on this computer. ';
  const end = still ? ' ' + still : '';   // kosmos#11560: a withdrawal that will not be sent says a sent copy keeps the line
  let st;
  try { st = read(); } catch { st = { ok: false }; }
  if (!st || !st.ok) return head + 'Kosmos could not read its feedback-sending setting, so it cannot say whether the ' + thing + ' will be sent.' + end;
  if (!st.on) return head + 'Sending feedback to the Kosmos team is switched off (Settings, Automation), so it ' + (listed ? 'was not sent; it goes once sending is back on.' : 'will not be sent.') + end;
  // As sendNow's `blocked`: a test run (data in a temp folder, no injected sender) sends nothing.
  if (!sender && sandboxed() && !loopback(endpoint())) return head + 'Not sent: this is a test run (or its data is in a temporary folder).' + end;
  let q;
  try { q = queueCorrection(date, now); } catch { q = { ok: false }; }
  // Review 3: "no record", not "not sent": a file written before `offered` existed knows only the record's own day.
  if (q && !q.ok && q.why === 'full') return head + 'Kosmos already has ' + PENDING_MAX + ' earlier days waiting to be sent, so this ' + thing + (listed ? ' goes on a later hourly check, once there is room.' : ' stays on this computer.') + end;
  if (q && !q.ok && q.why === 'unsent') return head + 'Kosmos has no record of sending that day, so this ' + thing + ' stays on this computer.' + (still ? ' Reports sent before Kosmos kept that record are not listed: if a copy of that day\'s report reached the Kosmos team then, it still has the line.' : '');
  if (!q || !q.ok) return head + 'Kosmos could not record it to be sent, so this ' + thing + ' stays on this computer.' + end;
  return head + 'The changed report goes to the Kosmos team on one of Kosmos\'s hourly checks while it is running (' + (listed ? 'tried again on later checks until it reaches them' : 'tried up to three times; switching sending off cancels it') + '), with home paths and the names and keys Kosmos recognises taken out first.' + (until ? ' ' + until : '');
}

/* Test hooks. Production never calls these. */
function setSender(f) { sender = f; }

module.exports = {
  sweepTick,
  FILE, read, setOn, write, scrub, payload, maybeSend, sendDailyOnce, markSent,
  setSender, underTest, DEFAULT_ENDPOINT, CONSENT_VERSION,
  leftoverRoots,   // kosmos#9652
  sendNow, writeMessage, WRITE_MESSAGES, loopback, sandboxed, RETRY_MIN_MS, WITHDRAW_MIN_MS,   // kosmos#5294, kosmos#11560
  noteMessage, NOTE_MESSAGES, noteEarlierDay, withdrawEarlierDay, withdrawMessage, WITHDRAW_MESSAGES, WITHDRAW_REACH, queueCorrection, drainCorrections, PENDING_MAX, PENDING_TRIES, OFFERED_MAX,   // kosmos#8896, #8900
};
