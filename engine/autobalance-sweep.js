'use strict';
/**
 * kosmos#7152 slice 3: usage auto-balance on a timer, RECORDING ONLY. Each tick reads the cheap rows (no live check),
 * runs slice 2's decision (engine/autobalance.js) and writes it to a record when it CHANGES, so a person (and the PM)
 * can read a day of what Kosmos would have moved, and why, before anything moves on its own. (In this file: since
 * kosmos#9795 Settings no longer shows what it would have moved.)
 *
 * 🛑 NOTHING HERE MOVES AN AGENT. Moving is slice 3b, built on branch automove-live-7152 and split out after eight review
 * rounds found every warning of rounds 4 to 8 in the moving half (a person's own move, a Stop, partial and unknown
 * moves, holds that had to survive a restart). The plan says what 3b must satisfy before it ships.
 *
 * Plan: .claude/plans/automove-7152.md. The board wires it (server.js autobalanceSweepDeps(), the sweep beside slice
 * 1's usage poll); every effect is a dep, so a test drives it with no files but the record's.
 *
 * THE RECORD: JSON lines in the board's data folder, newest last, at most KEEP_LINES (plus the last real move, kosmos#9795). Agent names, account folders and
 * labels, and the decision's own reason (percentages and hours, or "its login has stopped working"): never an email.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ab = require('./autobalance');

const FILE = 'autobalance-record.jsonl';
/* kosmos#7548 review round 7: shared by decisions, the mover's lines and person lines, and the mover rebuilds its holds
   from them (rules 7, 8, 10). A decision is written only when it changes, so 500 is days of lines at the default
   period; a sweep set to its one-minute floor with many bulk moves could push a live hold out within a day. */
const KEEP_LINES = 500;
const RECENT = 10;
const CLOCK_SLACK_MS = 60 * 1000;   // a record line stamped further ahead than this is not trusted
const GAP_TICKS = 3;                // review 20: a gap writes nothing for this many ticks, then is written, named

/* AGENT_WORKFORCE_AUTOBALANCE_SWEEP_OFF=1 is the operator's brake on the sweep (the setting is the person's). */
/* kosmos#8846 review 2: the sweep's own period, 10 minutes. It was the usage poll's, and that slowed to 30; the sweep sends
   nothing, so it stays fast for the rescue at the limit. server.js abSweepMs, and engine/automove.js's default period. */
const SWEEP_MS = 10 * 60 * 1000;
function sweepOn(env = process.env) { return env.AGENT_WORKFORCE_AUTOBALANCE_SWEEP_OFF !== '1'; }

/* Review 9: only a record that does not exist yet is an empty one. Any other read failure THROWS, so create() leaves the
   sweep off and append() refuses to write, rather than either taking a record it could not read for an empty one and
   replacing 500 lines of history with one. */
function readLines(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { if (err && err.code === 'ENOENT') return []; throw err; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const j = JSON.parse(line); if (j && typeof j === 'object') out.push(j); } catch { /* one bad line is skipped, and dropped at the next write */ }
  }
  return out;
}

/* Append one entry, keeping the newest KEEP_LINES. Written whole and renamed into place, so a reader never sees half a
   file, under a temp name unique to the write. Never throws: a record that cannot be written must not stop the sweep.
   appendAll writes several entries in one write (kosmos#7548: a person's move of many agents is one line each). */
function append(file, entry) { return appendAll(file, [entry]); }
function appendAll(file, entries) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    const lines = readLines(file);
    lines.push(...entries);
    const keep = lines.slice(-KEEP_LINES);
    /* kosmos#9795 (challenge round 6): Settings shows the last real move, so trimming never drops the newest move that
       changed accounts; it stays as the oldest line (at most KEEP_LINES + 1), so the file stays in time order. Round 7:
       the lines after it (its works or released line) may be trimmed away, so it is marked keptFor 'settings' and the
       mover's rebuild skips it (engine/automove.js): it is there to be shown, never to be watched again. The same test as
       recent() picks it, so the two always agree on which move is the last. */
    const now = Date.now();
    if (!keep.some((l) => l && isLastMove(l, now))) {
      const last = lines.slice(0, Math.max(0, lines.length - KEEP_LINES)).reverse().find((l) => l && isLastMove(l, now));
      if (last) keep.unshift({ ...last, keptFor: 'settings' });
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, keep.map((l) => JSON.stringify(l)).join('\n') + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch {
    try { fs.unlinkSync(tmp); } catch { /* nothing left to remove */ }
    return false;
  }
}

const objects = (x) => (Array.isArray(x) ? x : []).filter((y) => y && typeof y === 'object');   // an odd line must not throw

/* Review round 6: only what Settings draws (web/index.html abRecentHtml), so a line it cannot draw takes no slot.
   kosmos#9795 (Josh: "What is all this text?"): Settings no longer draws what it would have moved (decision lines) or
   "was seen working" (works yes), so neither takes a slot now; both stay in the file. */
const DRAWN_MOVES = new Set(['changed', 'stopped', 'partial', 'unknown', 'refused']);
const DRAWN_WORKS = new Set(['no', 'not-seen']);
const trusted = (l, now) => Number.isFinite(l.at) && l.at <= now + CLOCK_SLACK_MS;   // review 10: as create() distrusts it
/* The last real move Settings shows: a move that changed accounts, naming its agent, at a trusted time. */
function isLastMove(l, now) { return l.kind === 'move' && l.outcome === 'changed' && typeof l.agent === 'string' && trusted(l, now); }
const drawn = (l) => (l.kind === 'move' && DRAWN_MOVES.has(l.outcome) && typeof l.agent === 'string')
  /* kosmos#7548 (slice 3b): the mover's own lines (engine/automove.js). A move that only started draws nothing (its
     ending line says how it went), and a person's move is the mover's hold, not news. */
  || (l.kind === 'works' && DRAWN_WORKS.has(l.works) && typeof l.agent === 'string')
  || ((l.kind === 'skipped' || l.kind === 'released') && typeof l.agent === 'string')
  /* kosmos#8048 review 1: a target held because the move would lose skills or hooks, so the page can say why. */
  || (l.kind === 'held-loss' && Array.isArray(l.pairs) && l.pairs.length > 0);
/* Review round 6: by time, not by place in the file: a move's ending written at the next start keeps the move's own
   time, and lines that waited for a writable record are written late. Stable, so equal times keep file order. */
const byTime = (lines) => lines.map((l, i) => [l, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(([l]) => l);
/* The newest RECENT entries Settings draws, newest first: the mover's own lines. kosmos#9795: Settings shows the last
   real move (a move that changed accounts) on its own line, so when that move is older than the newest RECENT, it is
   added after them as the oldest entry. Throws when the record cannot be read (the route answers it as empty). */
function recent(file, n = RECENT) {
  const now = Date.now();
  const all = byTime(readLines(file).filter((l) => trusted(l, now) && drawn(l)));
  const out = all.slice(-n).reverse();
  const isLast = (l) => isLastMove(l, now);
  if (!out.some(isLast)) {
    const last = all.slice(0, Math.max(0, all.length - n)).reverse().find(isLast);
    if (last) out.push(last);
  }
  return out;
}

/* What a decision is, for "has it changed": the moves, the held accounts and the accounts at risk. Built from the
   decision or from its record line alike, so a restart does not record the same decision again. */
function keyOf(d) {
  /* Review 17: each list sorted, so the order entries arrive in never makes one decision look like two. */
  const sorted = (xs) => xs.map((x) => JSON.stringify(x)).sort();
  const dirs = (xs) => (Array.isArray(xs) ? xs : []).filter((x) => typeof x === 'string').sort();
  /* kosmos#8862 review 3: a model-only risk is part of the decision too, and so is which limit holds an account's agents
     (review 4: not who is held, which follows every idle or busy change through a hold that can last days; review 5:
     not the reason's words, which carry an hourly countdown). An older record line has neither, and keys as before. */
  const heldKey = (x) => (Array.isArray(x.agents) ? [x.from, typeof x.model === 'string' ? x.model : ''] : x.from);
  return JSON.stringify({ m: sorted(objects(d.moves).map((x) => [x.agent, x.from, x.to])), h: sorted(objects(d.held).map(heldKey)),
    r: sorted(objects(d.atRisk).map((x) => (typeof x.model === 'string' && x.model ? [x.from, x.kind, x.model] : [x.from, x.kind]))), u: dirs(d.unmeasured) });   // review 20: what was not measured is part of it
}

/**
 * One sweep: the last decision recorded, rebuilt from the record's newest decision line (a line stamped in the future
 * is not trusted). Reads only; nothing is written until a tick has something new to say.
 */
function create({ file, nowMs = Date.now() }) {
  /* last: the newest decision line (moves, held, atRisk, unmeasured). gapTicks: ticks in a row that were a gap.
     lastDid: what the last tick did, for Settings (review 20). */
  const state = { lastKey: null, last: null, writeFailed: false, gapTicks: 0, lastDid: null, unmeasuredNow: [], busyAtRiskNow: false };   // kosmos#8846: busyAtRiskNow
  for (const l of readLines(file)) {
    if (l.kind === 'decision' && Number.isFinite(l.at) && l.at <= nowMs + CLOCK_SLACK_MS) {
      state.lastKey = keyOf(l);
      state.last = { moves: objects(l.moves), held: objects(l.held), atRisk: objects(l.atRisk),
        unmeasured: (Array.isArray(l.unmeasured) ? l.unmeasured : []).filter((x) => typeof x === 'string') };
    }
  }

  /**
   * deps: list() (accounts.list), readUsage(dir, nowMs), agentsOn(dir, isDefault), roster() (the board roster, or null
   * when it cannot be read), records() (every project), readCommitment(session), settingOn() (true only when the switch
   * reads on), labelOf(dir); optional sameLogin(rec, account) (rowsFromReadings'), isGuide/guideName (movableFor's).
   * Resolves to { did: 'off' | 'nothing' | 'recorded' | 'cleared' | 'gap' | 'unreadable' }. state.writeFailed says the last write failed.
   */
  async function tick(deps, nowMs = Date.now()) {
    const r = await step(deps, nowMs);
    state.lastDid = r.did;
    return r;
  }

  async function step(deps, nowMs) {
    state.busyAtRiskNow = false;   // kosmos#8846 review 5: true only when THIS tick measured it, so an early return cannot keep it
    if (deps.settingOn() !== true) {
      // kosmos#8083: a switch that could not be read reads off; the board log says which (deps.settingUnreadable is optional).
      let unreadable = false;
      try { unreadable = typeof deps.settingUnreadable === 'function' && deps.settingUnreadable() === true; } catch { unreadable = true; }
      return unreadable ? { did: 'off', because: 'setting-unreadable' } : { did: 'off' };
    }
    let decision;
    let rows = [];
    try {
      const list = deps.list();
      /* Fewer than two Claude subscription accounts (slice 2's eligible rule) is nothing to balance; stop before the
         agents walk. */
      if (ab.eligible((Array.isArray(list) ? list : []).map((a) => (a && !a.apiKey ? { provider: 'anthropic', dir: a.dir } : null))).length < 2) {
        return { did: 'nothing', because: 'fewer-than-two' };   // kosmos#8083: said as such in the board log
      }
      rows = ab.rowsFromReadings({ list, readUsage: deps.readUsage, agentsOn: deps.agentsOn, nowMs, ...(deps.sameLogin ? { sameLogin: deps.sameLogin } : {}) });
      const movable = ab.movableOnDemand(() => ab.movableFor({ cards: deps.roster(), records: deps.records, readCommitment: deps.readCommitment,
        ...(deps.isGuide ? { isGuide: deps.isGuide } : {}), ...(deps.guideName ? { guideName: deps.guideName } : {}) }));
      decision = ab.decide({ rows, movable, nowMs, modelOf: ab.modelOfFrom(() => deps.roster(), nowMs) });   // kosmos#8862
    } catch (err) { return { did: 'unreadable', because: String((err && err.message) || err) }; }   // review 17: the board logs why
    /* Review 14, 16, 18, 20: WHEN IT CANNOT MEASURE, IT SAYS SO. An account is in a gap when it cannot be read now (no
       figure still fresh, no refused login) and the last recorded decision named it (at risk, the target of a
       would-move, or already unmeasured); a decision is also in a gap when an account at risk has an agent list that
       may be short. For GAP_TICKS ticks in a row such a gap writes nothing (most gaps are a blip). After that the
       decision is written with the unmeasured accounts named (`unmeasured`, part of its key), so a gap is never a
       silent hole: slice 1 never renews an idle account's expired token, so a gap can last for days (review 20). The
       line is true as written: with those accounts unmeasured, this is the decision. It stays the decision while they
       stay unmeasured, and the next line, once they are measured again, says what changed. Reviews 16 and 17 tried
       carrying the unmeasured account's old entries instead; that kept old reasons alive past their reset. */
    /* kosmos#8846 review 3: an account the usage poll chose not to read is RESTING, not unmeasured: it has no agents on
       it, the last decision did not name it, and no account with agents on it is at risk for usage (usagepoll.planPoll
       reads empty accounts only then). Counting it kept a calm board saying "could not check everything" forever. */
    const namedBefore = new Set(state.last ? [...state.last.atRisk.map((x) => x.from), ...state.last.moves.map((x) => x.to), ...(state.last.unmeasured || [])] : []);
    const byDir = new Map(rows.map((r) => [r.dir, r]));
    const noAgents = (r) => !!r && !!r.agentsHere && r.agentsHere.complete === true && Array.isArray(r.agentsHere.names) && r.agentsHere.names.length === 0;
    const busyAtRisk = decision.atRisk.some((x) => x && x.kind === 'usage' && !noAgents(byDir.get(x.from)));
    /* Review 4 (nit): a held line says no account could take the agents, so while one is written the resting spares are
       named as not measured, rather than the line claiming they could not. */
    const resting = (r) => noAgents(r) && !namedBefore.has(r.dir) && !busyAtRisk && !decision.held.length;
    /* Review 4: whether a busy account is at risk for usage on THIS tick, written or not (a gap tick writes nothing for up
       to GAP_TICKS), so the usage poll reads the targets without waiting for the decision to be recorded. */
    state.busyAtRiskNow = busyAtRisk;
    const unmeasured = new Set(rows.filter((r) => r.measured === false && !resting(r)).map((r) => r.dir));
    state.unmeasuredNow = [...unmeasured].sort();   // review 22: every account not measured this tick, named or not
    const named = state.last ? [...state.last.atRisk.map((x) => x.from), ...state.last.moves.map((x) => x.to), ...(state.last.unmeasured || [])] : [];
    const gapDirs = [...new Set(named.filter((dir) => unmeasured.has(dir)))];
    if (gapDirs.length || decision.short.length) {
      state.gapTicks += 1;
      if (state.gapTicks < GAP_TICKS) {
        return { did: 'gap', because: gapDirs.length ? 'an account the last decision named could not be measured' : 'an account at risk has an agent list that may be short' };
      }
    } else state.gapTicks = 0;
    decision = { ...decision, unmeasured: gapDirs };
    const key = keyOf(decision);
    /* Review 17: the record already holds this decision, so there is nothing a failed write left unsaid. */
    if (key === state.lastKey) { state.writeFailed = false; return { did: 'nothing' }; }
    /* Review 10: the end of a risk is written too (an empty decision), so a board restart rebuilds "nothing at risk"
       and a risk that comes back is recorded again. Only a first tick with nothing at risk writes nothing. */
    const empty = !(decision.moves.length || decision.held.length || decision.atRisk.length || decision.unmeasured.length);
    if (empty && state.lastKey === null) { state.lastKey = key; state.last = null; return { did: 'nothing' }; }
    const label = (dir) => { try { return deps.labelOf(dir); } catch { return null; } };
    const kindOf = (dir) => (decision.atRisk.find((x) => x.from === dir) || {}).kind || null;
    const written = append(file, { kind: 'decision', at: nowMs,
      ...(decision.unmeasured.length ? { unmeasured: decision.unmeasured } : {}), ...(decision.short.length ? { short: decision.short } : {}),
      /* Review 22: every account not measured when this was decided, outside the key (a held line then says that an
         account that could have taken the agents was not measured, rather than reading as "none could"). */
      ...(state.unmeasuredNow.length ? { notMeasured: state.unmeasuredNow } : {}),
      moves: decision.moves.map((m) => ({ agent: m.agent, from: m.from, to: m.to, fromLabel: label(m.from), toLabel: label(m.to), why: m.why, kind: kindOf(m.from) })),
      held: decision.held.map((h) => ({ from: h.from, fromLabel: label(h.from), why: h.why, ...(Array.isArray(h.agents) ? { agents: h.agents } : {}), ...(h.model ? { model: h.model } : {}) })),   // kosmos#8862: who is held, and by which model's limit
      atRisk: decision.atRisk.map((x) => ({ from: x.from, fromLabel: label(x.from), why: x.why, kind: x.kind, ...(x.model ? { model: x.model } : {}) })) });   // kosmos#8862: a model's own limit
    state.writeFailed = !written;   // review 10: the board says so (once) and stops saying it records
    if (!written) return { did: 'nothing', because: 'write-failed' };   // tried again next tick
    state.lastKey = key;
    state.last = { moves: decision.moves, held: decision.held, atRisk: decision.atRisk, unmeasured: decision.unmeasured };
    return { did: empty ? 'cleared' : 'recorded' };
  }

  return { tick, state };
}

/* kosmos#8083: the board log's word on a sweep that writes nothing. The record holds a line only when a decision
   changes, and a first tick with nothing at risk writes none, so on a quiet board "running" and "not running" left the
   same trace: none. This returns a line when the sweep's state changes, and once an hour while a running state holds
   (a not-running state comes from settings, so it is said when it changes, not hourly on every default install);
   `logged` says the board already printed a line for this tick, which then counts as said. `said` is the caller's own
   { at, key }. A broken state is keyed by its kind, not its words, so an error whose text changes every tick is
   still said at most hourly (the board's own "could not record" line says a new reason when it changes). */
const QUIET_SAY_MS = 60 * 60 * 1000;
function quietLine(said, { nowMs, offWhy = null, did = null, because = null, unmeasured = 0, logged = false } = {}) {
  if (!said || typeof said !== 'object' || !Number.isFinite(nowMs)) return null;
  const why = typeof because === 'string' && because ? because : 'unknown';
  let key;
  let line;
  if (offWhy) { key = 'off:' + offWhy; line = 'autobalance-sweep: not running: ' + offWhy; }
  else if (did === 'off' && because === 'setting-unreadable') { key = 'off:setting-unreadable'; line = 'autobalance-sweep: not running: its Settings switch could not be read'; }
  else if (did === 'off') { key = 'off:setting'; line = 'autobalance-sweep: not running: auto-balance is switched off in Settings'; }
  else if (did === 'unreadable') { key = 'unreadable'; line = 'autobalance-sweep: running, but it could not work out the decision (' + why + ')'; }
  else if (did === 'gap') { key = 'gap'; line = 'autobalance-sweep: running, but it could not measure what it needs (' + why + ')'; }
  else if (because === 'write-failed') { key = 'write-failed'; line = 'autobalance-sweep: running, but its record could not be written'; }
  else if (because === 'fewer-than-two') { key = 'fewer-than-two'; line = 'autobalance-sweep: running, but there are fewer than two Claude subscription accounts to balance'; }
  else {
    const n = Number.isInteger(unmeasured) && unmeasured > 0 ? unmeasured : 0;
    key = 'on';
    line = 'autobalance-sweep: running, nothing new to record' + (n ? ' (' + n + (n === 1 ? ' account' : ' accounts') + ' not measured now)' : '');
  }
  if (logged === true) { said.at = nowMs; said.key = key; return null; }
  const last = Number(said.at) || 0;
  if (key === said.key && (key.startsWith('off:') || (nowMs >= last && nowMs - last < QUIET_SAY_MS))) return null;
  said.at = nowMs;
  said.key = key;
  return line;
}

/* kosmos#8083: every board-log line one finished sweep tick earns, in order. `mem` is the board's own
   { unreadableSaid, writeSaid, quiet } kept between ticks (quiet is quietLine's { at, key }). A reason the board has
   said is not said again until it changes; a write failure is said once per run of failures; then quietLine adds its
   line unless this tick already printed one. A result that is not an object is said as the sweep giving no answer,
   never as a healthy quiet tick. */
function tickLines(mem, r, { nowMs, unmeasured = 0 } = {}) {
  const lines = [];
  if (!mem || typeof mem !== 'object') return lines;
  if (!mem.quiet || typeof mem.quiet !== 'object') mem.quiet = { at: 0, key: null };
  if (!r || typeof r !== 'object') {
    const q = quietLine(mem.quiet, { nowMs, did: 'unreadable', because: 'the sweep gave no answer' });
    return q ? [q] : lines;
  }
  if (r.did === 'recorded') lines.push('autobalance-sweep: recorded a changed decision');
  if (r.did === 'cleared') lines.push('autobalance-sweep: recorded a changed decision (a risk ended)');
  const why = r.did === 'unreadable' || r.did === 'gap' ? `${r.did}: ${r.because || 'unknown'}` : null;   // review 20 of #7152: a gap too
  if (why && why !== mem.unreadableSaid) lines.push(`autobalance-sweep: could not record the decision (${why})`);
  mem.unreadableSaid = why;
  const failed = r.because === 'write-failed';
  if (failed && mem.writeSaid !== true) lines.push('autobalance-sweep: its record could not be written; Settings says it is not recording');
  mem.writeSaid = failed;
  const q = quietLine(mem.quiet, { nowMs, did: r.did, because: r.because, unmeasured, logged: lines.length > 0 });
  if (q) lines.push(q);
  return lines;
}

module.exports = { SWEEP_MS, create, recent, append, appendAll, readLines, sweepOn, keyOf, quietLine, tickLines, FILE, KEEP_LINES, RECENT, CLOCK_SLACK_MS, GAP_TICKS, QUIET_SAY_MS };
