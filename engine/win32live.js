'use strict';
/**
 * THE win32 ownership join: board name -> the live Claude session behind it (#570).
 *
 * 🛑 WHY THIS MODULE EXISTS AT ALL, AND IT IS NOT A NEW FACT. Windows has no
 * tmux, so every win32 seam needs the same derivation: take `claude agents
 * --json` (which lists EVERY Claude session on the machine, the operator's own
 * included), intersect it with the fail-closed ownership record
 * (`engine/win32sessions`), and resolve the ONE name the board addresses a
 * session by. That derivation was written TWICE -- once inside
 * `win32roster.make` to emit PANE_COLUMNS, once inside `win32capture.make` to
 * look up a status -- and the second copy carries a 30-line comment explaining,
 * field by field, how it stays "BYTE-IDENTICAL" to the first. A comment
 * promising two copies agree is the shape of the defect this codebase has paid
 * for more times than any other (`engine/status.js` and `engine/remove.js` both
 * name it). `engine/runningas` needs the same join a THIRD time, so the copies
 * are collapsed here instead: one definition, three call sites.
 *
 * 🔑 THE JOIN IS ON sessionId, NEVER ON NAME, and this is the whole reason it is
 * not a one-liner. Three different names are in play:
 *   - the RECORDED name (what create filed the session under; the board's name,
 *     the claim `status.isNamedOurs` matches, the key `sendertoken` mints on),
 *   - the LIVE name (`claude agents --json` derives it from the cwd, e.g.
 *     `pigeonpete-50`), which is a DIFFERENT string for every real agent,
 *   - and the emitted name, which is the recorded one with the live one as its
 *     fallback.
 * The only stable link between the row on the board and the live session is the
 * UUID. Reading anything by name would silently miss every agent whose live name
 * differs from its recorded name -- which is all of them.
 *
 * 🛑 FAIL-CLOSED, INHERITED FROM win32sessions AND NOT RE-ARGUED HERE. An entry
 * is produced ONLY for a live session whose sessionId is in the record. An
 * unrecorded session -- the operator's own Claude window -- is never returned, so
 * no caller can act on one. Both gates the record writes under (`validId` on the
 * key, `validName` on the resolved name) are RE-APPLIED at read time, so a
 * hand-corrupted store is the sole trust root explicitly rather than by
 * construction. See `win32roster`'s header for why property 1 (never emit an
 * unrecorded session) is the load-bearing one and the synthesized command is
 * only defense in depth.
 *
 * ⚠️ A FAILED LOOK IS null, NEVER AN EMPTY LIST. "The machine has no Kosmos
 * agents" and "we could not see what is running" are different answers and only
 * one of them is ever true; returning [] for the second is the false-zero this
 * whole module family exists to stop. An empty ARRAY is a real answer (we looked,
 * nothing of ours is live) and callers may act on it.
 *
 * ⚠️ NEVER THROWS. `run` and `record.read` are injected callables, so a throwing
 * one degrades to a failed look (null). Production's pair already swallow to
 * null/{}, so this defends the seam boundary -- without it a single throwing read
 * would propagate through `status.capturePane` -> `snapshot` and blank a whole
 * board tick rather than one pane.
 */
const { execFileSync } = require('node:child_process');
const win32sessions = require('./win32sessions');

/* A tab or newline in a field would break the PANE_COLUMNS framing the roster
   emits (tab-separated, one row per line). Agent names from `claude agents
   --json` do not contain them, but a field is caller-external text, so flatten
   defensively rather than smuggle a row break. Applied HERE rather than at the
   roster so the name the capture and runningas look up is the SAME string the
   roster emits -- that identity used to be a promise in a comment. */
function flat(v) {
  return String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ');
}

/**
 * Default reader: run `claude agents --json` and parse it. Returns the array, or
 * null on ANY failure (claude missing, non-zero exit, unparseable) so the caller
 * refuses honestly. Never throws.
 */
function defaultRun() {
  let out;
  try {
    // Resolve `claude` through the codebase's ONE runner-resolution seam
    // (engine/runners.resolveBin) so the AGENT_WORKFORCE_CLAUDE_BIN sandbox
    // override is honoured, exactly like every other claude invocation
    // (connect/create/machine/subscription) rather than a second bare `claude`.
    const bin = require('./runners').resolveBin('claude').bin;
    // ⚠️ maxBuffer RAISED to 16 MiB for the SAME reason machine.js:43-50 did:
    // a busy machine with many concurrent sessions makes `claude agents --json`
    // large (long cwd/name fields), and Node's 1 MiB default would make
    // execFileSync throw -> null -> the whole roster blanks on a healthy box.
    out = execFileSync(bin, ['agents', '--json'], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
  } catch {
    return null;
  }
  let parsed;
  try { parsed = JSON.parse(out); } catch { return null; }
  return Array.isArray(parsed) ? parsed : null;
}

/**
 * A pid is only usable if it is a positive integer. `claude agents --json`
 * reports a number, but a background/registering session can report none, and a
 * caller that shells on a pid must never be handed a string or a 0. null means
 * "this session has no process we can inspect", which is a different answer from
 * "there is no such session" -- callers distinguish them.
 */
function pidOf(a) {
  const n = a && a.pid;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Every LIVE session Kosmos owns, in `claude agents --json` order.
 *
 * @param {object} [opts]
 * @param {() => (Array|null)} [opts.run] the `claude agents --json` reader,
 *   injectable for tests; returns the parsed array or null on failure.
 * @param {{ read: () => object }} [opts.record] the ownership record (default
 *   the real win32sessions), injectable for tests.
 * @returns {Array<{name, sessionId, pid, status, liveName, runner}>|null} the
 *   owned live sessions, or null on a failed look (see the header: null is not []).
 *   `name` is the board's name -- what the roster emits as session AND claim,
 *   what the capture is asked for, what `sendertoken` keyed the mint on.
 */
function entries(opts) {
  const run = opts && typeof opts.run === 'function' ? opts.run : defaultRun;
  const record = opts && opts.record ? opts.record : win32sessions;
  let agents;
  try {
    agents = run();
    // NULL, not []: a failed look must refuse, never read as an empty machine.
    if (!Array.isArray(agents)) return null;
  } catch {
    return null;
  }
  let owned;
  try {
    // Read the record only AFTER the live read succeeded -- a persistently
    // failing `agents --json` should not cost a disk read on every board tick.
    owned = record.read();
  } catch {
    return null;
  }
  if (!owned || typeof owned !== 'object') return null;
  const out = [];
  for (const a of agents) {
    if (!a || typeof a !== 'object') continue;
    const id = a.sessionId;
    // Re-validate the live id against the SAME gate record() writes under, so the
    // record store is the sole trust root EXPLICITLY, not merely by construction.
    // e.g. JSON.parse of `{"__proto__":...}` yields an OWN "__proto__" key, which
    // hasOwnProperty below would accept and validId rejects here.
    if (!win32sessions.validId(id)) continue;
    // FAIL CLOSED: only sessions Kosmos created. hasOwnProperty, not `in`: `in`
    // walks the prototype chain, so a session id of "toString" would see a
    // phantom hit on a record that holds nothing of the sort.
    if (!Object.prototype.hasOwnProperty.call(owned, id)) continue;
    const rec = owned[id] || {};
    // Prefer the RECORDED name (what Kosmos filed it under) and fall back to the
    // LIVE name. No `typeof` guard on either: flat() coerces via String(), so a
    // hand-corrupted truthy non-string name resolves one way for every caller
    // rather than being skipped by one seam and emitted by another.
    const name = flat(rec.name || a.name || '');
    // Re-check the resolved name against the SAME visible-char gate record()
    // writes under. A whitespace/zero-width name passes a bare truthiness test
    // (and status.js's .trim(), which does not strip U+200B) and would put a
    // degenerate invisible row on the board that reads as ours.
    if (!win32sessions.validName(name)) continue;
    out.push({
      name,
      sessionId: id,
      pid: pidOf(a),
      status: a.status,
      // The live name is carried RAW because it is a different fact from `name`
      // and a caller comparing the two (an operator asking "why is this row
      // called that?") needs both.
      liveName: a.name,
      runner: flat(rec.runner || ''),
    });
  }
  return out;
}

/**
 * The same join, keyed by the board's name, for the callers that look one up.
 *
 * ⚠️ NAME UNIQUENESS IS ASSUMED among live owned sessions and this Map is where
 * the assumption becomes visible: if two sessionIds carry the same resolved name
 * (a stale record never forget()-ed before a same-named session is re-created),
 * the LATER one in `agents --json` order wins the key. `entries()` still returns
 * both, and the roster emits both, so nothing is hidden -- but a lookup answers
 * for one of them. The guard belongs in the create/restart flow that could mint
 * the collision (see win32create), not in the reader.
 *
 * @returns {Map<string, object>|null} name -> entry, or null on a failed look.
 */
function byName(opts) {
  const list = entries(opts);
  if (list === null) return null;
  const map = new Map();
  for (const e of list) map.set(e.name, e);
  return map;
}

module.exports = { entries, byName, defaultRun, flat, pidOf };
