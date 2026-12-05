'use strict';
/*
 * kosmos#8598: restart a running managed Codex agent, at its next idle point, when the runner upgrade (kosmos#8593,
 * server.js runnerUpgradeTick) swapped the managed tree under it and the agent can no longer use code mode.
 *
 * WHY (measured on the card, darwin-arm64, 0.149.1 -> 0.169.0): Codex starts its code-mode host LAZILY, at the first
 * code-mode call, by path from its own install tree. A 0.149.1 process that starts its host AFTER the swap gets the
 * 0.169.0 host, and every code-mode call fails ("unknown field `result_buffered_for_ns`") until the agent restarts. A
 * process whose host was already running before the swap keeps working (its host stays mapped). A swap to the same
 * version works, so the failure is the version mismatch, not the swap. Live model catalogs carry
 * tool_mode code_mode_only on most models (Liu Kang m7607), so code mode is in real use.
 *
 * WHO IS RESTARTED, and only them, because a restart starts the conversation over (remove.restart does not resume):
 *   1. the card is a Codex card of ours, and its pane's Codex process runs from the MANAGED runner folder;
 *   2. the managed tree is in place, not stale, and an upgrade to a DIFFERENT version proved itself (runners.js
 *      upgradeStamp: a same-version repair or a first install leaves no record, so nothing fires; a put-back leaves the
 *      tree stale);
 *   3. that process STARTED BEFORE that upgrade's swap (the record's time), read off the process table, not
 *      remembered: a process started after it already runs the new version;
 *   4. it has NO code-mode host under it that started before the swap: such a host is the old tree's, the measured
 *      safe case, and restarting it would cost its context for nothing. A host started AFTER the swap is the new
 *      tree's, the measured failure, so that agent is restarted too;
 *   5. nothing else runs under it (a background shell job reads idle, and a restart would kill it);
 *   6. it read idle at this pass and the previous one, and again on a fresh roster just before the restart.
 * An agent that has made any tool call on a code-mode model already has its host, so in practice this restarts agents
 * that have done little since they started. The weak spot, named on the card: an agent mid-turn whose FIRST code-mode
 * call comes after the swap still fails until that turn ends; only a folder per version would close it.
 *
 * NOT COVERED: a host that exits and starts again later (an idle timeout, a crash) was not measured; nothing here can
 * predict it. Windows upgrades only while no agent runs from the managed folder (runners.install, kosmos#8593), so a
 * Windows agent is left on a swapped tree only if it started in the moment between that check and the swap, and this
 * sweep is Mac/Linux only (the caller gates it).
 *
 * Everything it reads or does is injected (passOnce), so it is tested without a board, a process table or tmux.
 */

const fs = require('node:fs');
const path = require('node:path');

/** Whether a roster has a Codex card of ours. One test for this sweep and the runner-upgrade sweep (kosmos#8593). */
function hasCodexAgent(roster) {
  return Array.isArray(roster) && roster.some((c) => c && c.runner === 'codex' && c.isNamedOurs === true);
}

const MAX_PER_PASS = 1;   // restarts are spread out: one per pass, a pass a minute
const MAX_TRIES = 3;      // per agent per pin per board run, so a restart that keeps failing is not repeated forever

/** ps etime ("[[dd-]hh:]mm:ss") -> seconds, or null when it is not that shape. */
function etimeSeconds(s) {
  const m = /^\s*(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s*$/.exec(String(s || ''));
  if (!m) return null;
  const [d, h, mi, se] = [m[1], m[2], m[3], m[4]].map((x) => (x === undefined ? 0 : Number(x)));
  if (mi > 59 || se > 59 || h > 23) return null;
  return ((d * 24 + h) * 60 + mi) * 60 + se;
}

/* The one pane listing this sweep reads, and its one parser (server.js passes PANE_FORMAT to `tmux list-panes -a -F`).
   A tab separates the fields because a session name can hold a space. */
const SEP = '\t';
const PANE_FORMAT = ['#{session_name}', '#{window_index}.#{pane_index}', '#{pane_pid}'].join(SEP);
/** PANE_FORMAT lines -> Map keyed by the pane target (`session:window.pane`, as a card's target) and by the session
    (its first pane listed), to the pane's pid. */
function parsePanes(text) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    const m = /^(.+)\t(\d+\.\d+)\t(\d+)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[3]);
    map.set(`${m[1]}:${m[2]}`, pid);
    if (!map.has(m[1])) map.set(m[1], pid);
  }
  return map;
}

/* The process table this sweep reads (server.js runs `ps` with these). -ww: some Linux ps cut a piped line to 80
   columns, which would cut the managed folder's prefix off a long path (review 5). */
const PS_ARGS = ['-ww', '-eo', 'pid=,ppid=,etime=,command='];

/** PS_ARGS output -> Map pid -> { ppid, ageSec, command }. */
function parseProcs(text) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const age = etimeSeconds(m[3]);
    if (age === null) continue;
    map.set(Number(m[1]), { ppid: Number(m[2]), ageSec: age, command: m[4] });
  }
  return map;
}

/* The program a command line runs is read against a KNOWN prefix, not as its first word: the managed folder can sit
   under a path with a space in it, which a split on whitespace would cut (review 2). */
function runsProgram(command, prefix, name) {
  const c = String(command || '').trim();
  if (!prefix || !c.startsWith(prefix)) return false;
  // Below the folder the path is Kosmos's own layout (codex, pkg/vendor/<triple>/bin/...), with no space in it.
  const prog = c.slice(prefix.length).split(/\s/)[0];
  return prog.split(/[\\/]/).pop() === name;
}

/**
 * Children of every pid, built once per table. A table read in one shot can hold a recycled pid whose parent link
 * points back into the walk, so the walk below is breadth-first and cycle-guarded.
 */
function childrenOf(procs) {
  const kids = new Map();
  for (const [pid, p] of procs) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(pid);
  }
  return kids;
}

function descendants(root, kids) {
  const out = [];
  const seen = new Set([root]);
  const queue = [root];
  while (queue.length) {
    const pid = queue.shift();
    out.push(pid);
    for (const c of kids.get(pid) || []) if (!seen.has(c)) { seen.add(c); queue.push(c); }
  }
  return out;
}

/* The folder as Kosmos names it and, when they differ, as the filesystem resolves it: Codex finds its vendored host
   through its own resolved path, so a symlink anywhere above the managed folder puts the real path on the host's
   command line (review 7). managedDir may be one path or a list of them. */
function prefixes(managedDir) {
  return (Array.isArray(managedDir) ? managedDir : [managedDir]).filter(Boolean)
    .map((d) => (d.endsWith(path.sep) ? d : d + path.sep));
}
/** True when this command runs a program from the managed Codex folder (the stable link or the tree behind it). */
function isManagedCodex(command, managedDir) {
  return prefixes(managedDir).some((dir) => runsProgram(command, dir, 'codex'));
}

/** The host is started by absolute path from the same folder; matched by its name after the folder (managedDir). */
function isCodeModeHost(command, managedDir) {
  return prefixes(managedDir).some((dir) => runsProgram(command, dir, 'codex-code-mode-host'));
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh', 'tcsh', 'csh']);
/** A shell, by the name of the program its command line starts with (a login shell's leading '-' dropped). */
function isShell(command) {
  const first = String(command || '').trim().split(/\s/)[0] || '';
  return SHELLS.has(first.split(/[\\/]/).pop().replace(/^-/, ''));
}

/**
 * What one agent's pane holds, from one process table: the managed Codex process under the pane (the first found,
 * breadth-first, so the pane's own leader wins over anything it started), when it started, and whether a code-mode
 * host runs under it. null when the pane runs no managed Codex.
 */
function codexUnderPane(panePid, procs, kids, managedDir, nowMs) {
  if (!Number.isInteger(panePid) || !procs.has(panePid)) return null;
  for (const pid of descendants(panePid, kids)) {
    const p = procs.get(pid);
    if (!p || !isManagedCodex(p.command, managedDir)) continue;
    const under = descendants(pid, kids).filter((d) => d !== pid && procs.has(d));
    const hosts = under.filter((d) => isCodeModeHost(procs.get(d).command, managedDir));
    /* A command the agent runs is a SHELL Codex starts (its shell tools run through one); a background one reads idle on
       the card, and a restart would kill it (the hazard engine/automove.js names), so it waits for a pass where none
       runs. Only Codex's own shell children count: a long-lived child that is not a shell (a tool server it keeps for
       the session) would otherwise hold the restart for good (review 3). */
    const job = (kids.get(pid) || []).some((d) => procs.has(d) && isShell(procs.get(d).command));
    // The newest host's start time: one started after the swap is the NEW tree's host, the measured failure.
    const hostStartedAt = hosts.length ? Math.max(...hosts.map((d) => nowMs - procs.get(d).ageSec * 1000)) : null;
    return { pid, startedAt: nowMs - p.ageSec * 1000, host: hosts.length > 0, hostStartedAt, job };
  }
  return null;
}

/*
 * One pass. Never throws. Injected:
 *   roster()            the board's cards; may return a promise (kosmos#9486 slice 4: the sweeps' shared reading)
 *   fresh()             optional; the cards read NOW, for the check just before a restart (a promise is fine); absent,
 *                       roster() is asked again
 *   isIdle(card)        agentnudge.nudgeableCard
 *   seenIdle            a Set kept by the caller: the sessions idle at the previous pass (refilled here)
 *   allowed()           live execution and the brake
 *   managed()           managedState() below: { dir, ready, swappedAt, pin }; null or not ready skips the pass
 *   heldByMove(s)       remove.heldByMove: true leaves the agent to the account move holding it
 *   panes()             Map -> pane pid, keyed by pane target (`session:window.pane`) and by tmux session name
 *   procs()             Map pid -> { ppid, ageSec, command } (parseProcs)
 *   restart(session)    async; resolves { outcome, because } (remove.restartAsync; the card shows it as a plain restart)
 *   reread()            async; { panes, procs, now } read again just before a restart (optional); a changed answer holds it
 *   RESTARTED           remove.OUTCOME.RESTARTED
 *   tried               a Map kept by the caller: `${pin}\t${session}` -> tries. A restart that worked spends them all
 *                       (one per agent per pin per board run); a refused one is tried again, up to MAX_TRIES. A board
 *                       restart empties it; a restarted agent then reads 'already-new', so it is not restarted again
 *   now                 ms (tests)
 * Returns [{ session, act }]: 'restarted' | 'refused' | 'not-idle' | 'has-host' | 'has-job' | 'held-by-move' | 'no-managed-codex' | 'changed' | 'already-new' | 'tried'.
 * A Codex card with no managed Codex under its pane is listed as 'no-managed-codex'.
 */
async function passOnce(o) {
  const out = [];
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    let roster = null;
    try { roster = await o.roster(); } catch { roster = null; }   // kosmos#9486 slice 4: may be the sweeps' awaited reading
    const seen = o.seenIdle instanceof Set ? new Set(o.seenIdle) : new Set();
    if (!Array.isArray(roster) || !roster.length) { if (o.seenIdle instanceof Set) o.seenIdle.clear(); return out; }
    const isIdle = (c) => { try { return o.isIdle(c) === true; } catch { return false; } };
    const idleNow = new Set();
    for (const c of roster) if (c && c.sessionName && isIdle(c)) idleNow.add(String(c.sessionName));
    if (o.seenIdle instanceof Set) { o.seenIdle.clear(); for (const s of idleNow) o.seenIdle.add(s); }

    let m = null;
    try { m = o.managed(); } catch { m = null; }
    if (!m || m.ready !== true || !m.dir || (Array.isArray(m.dir) && !m.dir.length) || !Number.isFinite(m.swappedAt)) return out;

    const codexCards = roster.filter((c) => c && c.sessionName && c.isNamedOurs === true && c.runner === 'codex');
    if (!codexCards.length) return out;
    let panes = null; let procs = null;
    try { panes = o.panes(); } catch { panes = null; }
    try { procs = o.procs(); } catch { procs = null; }
    if (!(panes instanceof Map) || !(procs instanceof Map) || !procs.size) return out;
    const kids = childrenOf(procs);
    const tried = o.tried instanceof Map ? o.tried : new Map();
    let used = 0;

    for (const card of codexCards) {
      const session = String(card.sessionName);
      /* The pane the card describes, by its target (the real tmux session and pane), then the real session: the board
         name (sessionName) differs from the tmux session for a legacy agent and on a named-world board (review 3), and
         a tmux session that merely shares the board name is somebody else's (review 5). */
      const panePid = [card.target, card.session].map((k) => (k ? panes.get(String(k)) : undefined)).find((v) => v !== undefined);
      const found = codexUnderPane(panePid, procs, kids, m.dir, now);
      // Not the managed Codex (a person's own codex, or no process): not ours to restart. Said, so a match that never
      // fires (a launch path the prefix does not see) is told from a fleet with nobody on the old version (review 5).
      if (!found) { out.push({ session, act: 'no-managed-codex' }); continue; }
      /* Started after the swap: it runs the new version already. The 1 s slack is ps's etime resolution: a process a
         second either side of the swap is called old, which costs at most one restart, never a missed one. */
      if (found.startedAt > m.swappedAt + 1000) { out.push({ session, act: 'already-new' }); continue; }
      /* A host from before the swap is the old tree's (the safe case); one started after it is the new tree's. Within a
         second of the swap (ps etime's resolution) it cannot be told, so it counts as the new tree's: a restart, never a
         missed one (review 2). */
      if (found.host && found.hostStartedAt < m.swappedAt - 1000) { out.push({ session, act: 'has-host' }); continue; }
      if (found.job) { out.push({ session, act: 'has-job' }); continue; }
      const key = `${m.pin || ''}\t${session}`;
      let held = false;
      if (typeof o.heldByMove === 'function') { try { held = o.heldByMove(session) === true; } catch { held = true; } }
      // An account move holding it restarts it itself; remove.restartAsync does not refuse a held agent (it is the move's path).
      if (held) { out.push({ session, act: 'held-by-move' }); continue; }
      if ((tried.get(key) || 0) >= MAX_TRIES) { out.push({ session, act: 'tried' }); continue; }
      if (!idleNow.has(session) || !seen.has(session)) { out.push({ session, act: 'not-idle' }); continue; }
      if (used >= (Number.isInteger(o.max) ? o.max : MAX_PER_PASS)) break;
      let ok = false;
      try { ok = o.allowed() === true; } catch { ok = false; }
      if (!ok) break;
      // The checks above can be a second old: read the roster again and check THIS card is still idle just before.
      let fresh = null;
      /* kosmos#9486 slice 4: FRESH, never the shared reading (which may be up to its TTL old): this is the just-before
         check. `fresh` reads it off the board's thread; without it, roster() as before. */
      try { fresh = await (typeof o.fresh === 'function' ? o.fresh : o.roster)(); } catch { fresh = null; }
      const now2 = Array.isArray(fresh) ? fresh.find((c) => c && String(c.sessionName) === session) : null;
      if (!now2 || !isIdle(now2)) { out.push({ session, act: 'not-idle' }); continue; }
      /* Review 6: the tables are a few seconds old by now. Read them again for this one agent and act only if the same
         Codex process is still there, still from before the swap, with no shell job and no pre-swap host. */
      if (typeof o.reread === 'function') {
        let again = null;
        try { again = await o.reread(); } catch { again = null; }
        const ap = again && again.panes instanceof Map && again.procs instanceof Map ? again : null;
        const pid2 = ap ? [card.target, card.session].map((k) => (k ? ap.panes.get(String(k)) : undefined)).find((v) => v !== undefined) : undefined;
        const f2 = ap ? codexUnderPane(pid2, ap.procs, childrenOf(ap.procs), m.dir, Number.isFinite(ap.now) ? ap.now : now) : null;
        const same = f2 && f2.pid === found.pid && f2.startedAt <= m.swappedAt + 1000 && !f2.job && !(f2.host && f2.hostStartedAt < m.swappedAt - 1000);
        if (!same) { out.push({ session, act: 'changed' }); continue; }
      }
      /* kosmos#9486 slice 4 review 1: the fresh read and the reread above are awaited (seconds under load), so the gate
         is asked again here, last, before a try is spent: live execution or the brake can change meanwhile. */
      let stillOk = false;
      try { stillOk = o.allowed() === true; } catch { stillOk = false; }
      if (!stillOk) break;
      /* Review 2: an account move can start holding it during those waits too, and restartAsync does not refuse a held
         agent (the move restarts it itself), so the hold is asked again here, as the gate is. */
      let heldLate = false;
      if (typeof o.heldByMove === 'function') { try { heldLate = o.heldByMove(session) === true; } catch { heldLate = true; } }
      if (heldLate) { out.push({ session, act: 'held-by-move' }); continue; }
      tried.set(key, (tried.get(key) || 0) + 1);
      used += 1;
      let r = null;
      try { r = await o.restart(session); } catch (err) { r = { outcome: 'partial', because: String((err && err.message) || err) }; }
      const restarted = r && o.RESTARTED !== undefined && r.outcome === o.RESTARTED;
      if (restarted) tried.set(key, MAX_TRIES);
      out.push({ session, act: restarted ? 'restarted' : 'refused', because: (r && r.because) || null });
    }
  } catch { /* the next pass tries again */ }
  return out;
}

/**
 * The managed Codex as the sweep needs it, from engine/runners.js: { dir, ready, swappedAt, pin } (dir is the folder, or
 * the folder and its resolved path when a symlink makes them differ). ready only when the
 * tree in place is not stale, nothing is installing, and the last proved upgrade replaced a DIFFERENT version with the
 * one now installed. Never throws: anything unreadable is not ready.
 */
function managedState(runners) {
  try {
    const r = runners.resolveBin('openai');
    const stamp = runners.upgradeStamp('openai');
    const installed = runners.installedVersion('openai');
    const named = path.join(runners.managedRoot(), 'openai');
    let real = named;
    try { real = require('node:fs').realpathSync(named); } catch { real = named; }
    const dir = real === named ? named : [named, real];
    const ready = Boolean(r && r.managed === true && r.present === true && r.stale !== true && !runners.installing('openai')
      && stamp && stamp.from && stamp.from !== stamp.to && installed === stamp.to);
    return { dir, ready, swappedAt: stamp ? stamp.at : NaN, pin: stamp ? stamp.to : null };
  } catch { return null; }
}

/*
 * kosmos#9374: the second route to a refused agent. A Mac whose own Codex (Homebrew or npm) is older than the pin gets
 * Kosmos's pinned Codex installed BESIDE it (kosmos#8593), which writes no upgrade stamp, so passOnce above never fires.
 * An agent started on the person's Codex before that install keeps running it, and when its model is one that Codex
 * refuses (gpt-6-astra on 0.149.1, measured) every turn fails until it restarts. legacyPassOnce restarts exactly those,
 * at their next idle point, onto the pinned Codex. A restart alone would not do it: the agent's launch job names the
 * Codex program it runs (bin/agent-supervisor.sh runs its third argument) and a restart reloads the job as written, so
 * the job is first pointed at the pinned Codex (repoint, create.setRunnerBin) and the restart is skipped if that fails.
 *
 * WHO, and only them, because a restart starts the conversation over:
 *   1. a Codex card of ours whose pane runs a Codex that is NOT the managed one (otherCodexUnderPane);
 *   2. the managed Codex is in place, not stale, not installing, and its version runs the agent's model;
 *   3. the agent's model (its job's, create.plannedModelOf: what it runs and what it will start on) is one the running
 *      Codex's version is KNOWN too old for (runners.codexCanRun). An unreadable version, an unlisted model or the
 *      job with no model (Codex picks its own) answers "can run", so the agent is left alone: that is the control, gpt-5.6-sol on 0.149.1;
 *   4. the same holds as passOnce: no shell job under it, not held by an account move, idle at this pass and the
 *      previous one and on a fresh roster, the same process on a fresh process table, a try budget per agent per pin.
 * NOT COVERED: a model that needs a newer Codex than the pin and is not in CODEX_MODEL_MIN is not seen; the table has to
 * grow with the pin. A model chosen outside the job (the agent's own config.toml, or /model in its pane) is not read,
 * so such an agent stays refused. A launcher run with a flag before the Codex path (`node --x .../codex`) reads as the
 * native child, whose version reads null, so it is left alone. Windows: the tick does not run there (no tmux).
 */

/* A JS launcher the npm Codex runs under: `node /opt/homebrew/bin/codex ...` (its shebang), which starts the vendored
   native codex as its child. */
const LAUNCHERS = new Set(['node', 'nodejs', 'bun']);
/** The Codex program a command line runs, as written: `codex` itself, or a JS launcher running a file named codex or
    codex.js. null for anything else. Split on whitespace, so a path with a space in it reads null (left alone). */
function codexProgram(command) {
  const words = String(command || '').trim().split(/\s+/);
  const base = (w) => String(w || '').split(/[\\/]/).pop();
  if (base(words[0]) === 'codex') return words[0];
  if (LAUNCHERS.has(base(words[0])) && /^codex(\.js)?$/.test(base(words[1]))) return words[1];
  return null;
}

/**
 * The Codex under an agent's pane when it is NOT the managed one: { pid, bin, job }, the first found breadth-first (the
 * npm launcher wins over the native codex it starts). null when the pane runs the managed Codex (passOnce's case) or
 * no Codex. job: a shell runs directly under any Codex process in that tree (the native child runs the agent's tools).
 */
function otherCodexUnderPane(panePid, procs, kids, managedDir) {
  if (!Number.isInteger(panePid) || !procs.has(panePid)) return null;
  const tree = descendants(panePid, kids).filter((d) => procs.has(d));
  if (tree.some((d) => isManagedCodex(procs.get(d).command, managedDir))) return null;
  const pid = tree.find((d) => codexProgram(procs.get(d).command));
  if (pid === undefined) return null;
  const codexes = new Set(descendants(pid, kids).filter((d) => procs.has(d) && codexProgram(procs.get(d).command)));
  const job = descendants(pid, kids).some((d) => d !== pid && procs.has(d) && codexes.has(procs.get(d).ppid) && isShell(procs.get(d).command));
  return { pid, bin: codexProgram(procs.get(pid).command), job };
}

/*
 * One pass. Never throws. Injected as passOnce's (roster, isIdle, seenIdle: a Set of its own, allowed, heldByMove,
 * panes, procs, reread, restart, RESTARTED, tried, max), and:
 *   pinned()            pinnedState() below: { dir, version, bin }, or null to skip the pass
 *   repoint(s, bin)     { ok, because }: points the agent's launch job at bin (create.setRunnerBin); no restart unless ok
 *   restart(s, opts)    remove.restartAsync, given { beforeSteps }, which runs repoint after the restart's own checks
 *   modelOf(session)    the agent's model id, or null (create.plannedModelOf's id)
 *   versionOf(bin)      the version of the Codex at that path, or null (runners.legacyCodexVersion)
 *   canRun(v, model)    runners.codexCanRun
 * Returns [{ session, act }]: 'restarted' | 'refused' | 'not-idle' | 'has-job' | 'held-by-move' | 'no-other-codex' |
 * 'unreadable' | 'runs-model' | 'pin-too-old' | 'changed' | 'tried'.
 */
async function legacyPassOnce(o) {
  const out = [];
  try {
    let roster = null;
    try { roster = await o.roster(); } catch { roster = null; }   // kosmos#9486 slice 4: may be the sweeps' awaited reading
    const seen = o.seenIdle instanceof Set ? new Set(o.seenIdle) : new Set();
    if (!Array.isArray(roster) || !roster.length) { if (o.seenIdle instanceof Set) o.seenIdle.clear(); return out; }
    const isIdle = (c) => { try { return o.isIdle(c) === true; } catch { return false; } };
    const idleNow = new Set();
    for (const c of roster) if (c && c.sessionName && isIdle(c)) idleNow.add(String(c.sessionName));
    if (o.seenIdle instanceof Set) { o.seenIdle.clear(); for (const s of idleNow) o.seenIdle.add(s); }

    let pin = null;
    try { pin = o.pinned(); } catch { pin = null; }
    if (!pin || !pin.dir || (Array.isArray(pin.dir) && !pin.dir.length) || !pin.version || !pin.bin) return out;
    const canRun = (v, model) => { try { return o.canRun(v, model) !== false; } catch { return true; } };

    const codexCards = roster.filter((c) => c && c.sessionName && c.isNamedOurs === true && c.runner === 'codex');
    if (!codexCards.length) return out;
    let panes = null; let procs = null;
    try { panes = o.panes(); } catch { panes = null; }
    try { procs = o.procs(); } catch { procs = null; }
    if (!(panes instanceof Map) || !(procs instanceof Map) || !procs.size) return out;
    const kids = childrenOf(procs);
    const tried = o.tried instanceof Map ? o.tried : new Map();
    const paneOf = (p, card) => [card.target, card.session].map((k) => (k ? p.get(String(k)) : undefined)).find((v) => v !== undefined);
    let used = 0;

    for (const card of codexCards) {
      const session = String(card.sessionName);
      // The process tables first: most Codex cards run the managed Codex, and the model is a read of the job.
      const found = otherCodexUnderPane(paneOf(panes, card), procs, kids, pin.dir);
      if (!found) { out.push({ session, act: 'no-other-codex' }); continue; }
      let model = null;
      try { model = o.modelOf(session); } catch { model = null; }
      // A model no Codex version is too old for (unlisted, or none on the job) needs no version read at all.
      if (canRun('0.0.0', model)) { out.push({ session, act: 'runs-model' }); continue; }
      let v = null;
      // Only an absolute path is read: a bare `codex` would resolve against the board's own folder, not the agent's PATH.
      try { v = path.isAbsolute(found.bin) ? o.versionOf(found.bin) : null; } catch { v = null; }
      // Unreadable is not "too old": said, so a launch shape this cannot read is told from a fleet with nobody stuck.
      if (!v) { out.push({ session, act: 'unreadable' }); continue; }
      if (canRun(v, model)) { out.push({ session, act: 'runs-model' }); continue; }
      // The pin must run it too, or a restart only moves the refusal (a model newer than the pin, listed later).
      if (!canRun(pin.version, model)) { out.push({ session, act: 'pin-too-old' }); continue; }
      if (found.job) { out.push({ session, act: 'has-job' }); continue; }
      let held = false;
      if (typeof o.heldByMove === 'function') { try { held = o.heldByMove(session) === true; } catch { held = true; } }
      if (held) { out.push({ session, act: 'held-by-move' }); continue; }
      // Its own key: passOnce's is `${pin}\t${session}` too, and one sweep's tries are not the other's.
      const key = `old-codex\t${pin.version}\t${session}`;
      if ((tried.get(key) || 0) >= MAX_TRIES) { out.push({ session, act: 'tried' }); continue; }
      if (!idleNow.has(session) || !seen.has(session)) { out.push({ session, act: 'not-idle' }); continue; }
      if (used >= (Number.isInteger(o.max) ? o.max : MAX_PER_PASS)) break;
      let ok = false;
      try { ok = o.allowed() === true; } catch { ok = false; }
      if (!ok) break;
      let fresh = null;
      /* kosmos#9486 slice 4: FRESH, never the shared reading (which may be up to its TTL old): this is the just-before
         check. `fresh` reads it off the board's thread; without it, roster() as before. */
      try { fresh = await (typeof o.fresh === 'function' ? o.fresh : o.roster)(); } catch { fresh = null; }
      const now2 = Array.isArray(fresh) ? fresh.find((c) => c && String(c.sessionName) === session) : null;
      if (!now2 || !isIdle(now2)) { out.push({ session, act: 'not-idle' }); continue; }
      if (typeof o.reread === 'function') {
        let again = null;
        try { again = await o.reread(); } catch { again = null; }
        const ap = again && again.panes instanceof Map && again.procs instanceof Map ? again : null;
        const f2 = ap ? otherCodexUnderPane(paneOf(ap.panes, card), ap.procs, childrenOf(ap.procs), pin.dir) : null;
        if (!(f2 && f2.pid === found.pid && !f2.job)) { out.push({ session, act: 'changed' }); continue; }
      }
      /* kosmos#9486 slice 4 review 1: the fresh read and the reread above are awaited (seconds under load), so the gate
         is asked again here, last, before a try is spent: live execution or the brake can change meanwhile. */
      let stillOk = false;
      try { stillOk = o.allowed() === true; } catch { stillOk = false; }
      if (!stillOk) break;
      tried.set(key, (tried.get(key) || 0) + 1);
      used += 1;
      /* The job first: without it the restart brings the agent back on the same Codex (see the header). Run by the
         restart itself (remove.restartAsync beforeSteps), after its own checks, so an agent being deleted or held is
         never given a rewritten job. */
      let pointed = null;
      const beforeSteps = () => {
        // restartAsync does not refuse an agent a move holds (the move restarts it through restartAsync itself), and the
        // hold may have started during the reread above, so it is asked again here, at the write.
        let heldNow = false;
        if (typeof o.heldByMove === 'function') { try { heldNow = o.heldByMove(session) === true; } catch { heldNow = true; } }
        if (heldNow) return { outcome: 'refused', steps: [], because: 'an account move holds it now' };
        try { pointed = typeof o.repoint === 'function' ? o.repoint(session, pin.bin) : null; } catch (err) { pointed = { ok: false, because: String((err && err.message) || err) }; }
        if (pointed && pointed.ok === true) return null;
        return { outcome: 'refused', steps: [], because: (pointed && pointed.because) || 'its launch job could not be pointed at the pinned Codex' };
      };
      let r = null;
      try { r = await o.restart(session, { beforeSteps }); } catch (err) { r = { outcome: 'partial', because: String((err && err.message) || err) }; }
      // A restart that never ran beforeSteps could only have brought back the old Codex.
      const restarted = Boolean(r && o.RESTARTED !== undefined && r.outcome === o.RESTARTED && pointed && pointed.ok === true);
      // Refused before beforeSteps ran (busy, being deleted): nothing was tried, so no try is spent.
      if (pointed === null && !restarted) tried.set(key, Math.max(0, (tried.get(key) || 1) - 1));
      if (restarted) tried.set(key, MAX_TRIES);
      let because = (r && r.because) || null;
      // Said, so a reader of the board log knows the job was changed although the agent was not restarted.
      if (!restarted && pointed && pointed.ok === true) because = `${because ? because + '; ' : ''}its launch job now names the pinned Codex`;
      out.push({ session, act: restarted ? 'restarted' : 'refused', because });
    }
  } catch { /* the next pass tries again */ }
  return out;
}

/** The managed Codex as legacyPassOnce and create.setModel's switch (kosmos#9421) need it, the one test of "the pin
    is ready": { dir, version, bin } (bin: the program a launch job names) when it is in place, not stale and not installing
    (a first install beside a person's Codex counts; no upgrade stamp is needed). null otherwise. Never throws. */
function pinnedState(runners) {
  try {
    const r = runners.resolveBin('openai');
    if (!r || r.managed !== true || r.present !== true || r.stale === true || runners.installing('openai')) return null;
    // An absolute path only (kosmos#9421): a job is pointed at it, and the supervisor runs it from the agent's folder.
    if (typeof r.bin !== 'string' || !path.isAbsolute(r.bin)) return null;
    const version = runners.installedVersion('openai');
    if (!version) return null;
    const named = path.join(runners.managedRoot(), 'openai');
    let real = named;
    try { real = fs.realpathSync(named); } catch { real = named; }
    return { dir: real === named ? named : [named, real], version, bin: r.bin };
  } catch { return null; }
}

/**
 * The board's once-a-minute tick (server.js calls makeTick once and runs what it returns). Everything it touches is
 * passed in, so it is tested without a board:
 *   run(cmd, args)  async; stdout, or null when the command failed
 *   roster()        the cards (may be a promise)        isIdle(card)  agentnudge.nudgeableCard
 *   fresh()         the cards read now, for the check just before a restart (kosmos#9486 slice 4). Pass it: without
 *                   it that check reuses the tick's own reading (review 4), so it cannot see a change since
 *   modelOf(session)  create.plannedModelOf: { id, isDefault } or null (kosmos#9374)
 *   setRunnerBin(session, bin)  create.setRunnerBin: { outcome: 'created' | 'refused', because } (kosmos#9374)
 *   runners         engine/runners    removal       engine/remove (restartAsync, heldByMove, OUTCOME)
 *   allowed()       live execution and the brake, read at the start and again just before a restart
 *   platform        process.platform  tmuxBin       the tmux to run
 *   write(line)     the board log     warn(line)    the board's warnings
 * Returns the pass's acts (for tests); never throws.
 */
function makeTick(d) {
  const seenIdle = new Set();
  const seenLegacy = new Set();   // kosmos#9374: legacyPassOnce's own two-pass memory (passOnce refills seenIdle)
  const tried = new Map();
  const said = new Map();   // one key per agent per pin per act, for the board run
  const warned = { tmux: false, ps: false };   // review 7: one per source, so an early tmux miss cannot hide a ps one
  let running = false;
  return async function tick() {
    if (running || d.platform === 'win32') return [];
    let ok = false;
    try { ok = d.allowed() === true; } catch { ok = false; }
    if (!ok) return [];
    running = true;
    try {
      // No Codex card of ours, or neither a proved upgrade nor a managed Codex in place: nothing to read the tables for.
      let cards = null;
      try { cards = await d.roster(); } catch { cards = null; }   // kosmos#9486 slice 4: awaited, so it can be the shared reading
      if (!hasCodexAgent(cards)) { seenIdle.clear(); seenLegacy.clear(); return []; }
      // Review 2: both passes below take THIS reading; asking roster() again could start a new round mid-tick.
      const ms = managedState(d.runners);
      const msReady = Boolean(ms && ms.ready === true);
      if (!msReady) seenIdle.clear();
      // kosmos#9374: a managed Codex in place (no upgrade needed) is enough for the second pass.
      const pin = d.runners && typeof d.runners.codexCanRun === 'function' ? pinnedState(d.runners) : null;
      if (!pin) seenLegacy.clear();
      if (!msReady && !pin) return [];
      const readTables = async () => {
        const now = Date.now();   // before ps, so a process's start time (now minus its age) is never read late
        const pt = await d.run(d.tmuxBin, ['list-panes', '-a', '-F', PANE_FORMAT]);
        const ps = pt === null ? null : await d.run('ps', PS_ARGS);
        return { pt, ps, panes: parsePanes(pt), procs: parseProcs(ps), now };
      };
      const first = await readTables();
      if (first.pt === null && !warned.tmux) { warned.tmux = true; d.warn('[runner-restart] tmux list-panes failed, so no Codex agent can be checked'); }
      if (first.pt !== null && first.ps === null && !warned.ps) { warned.ps = true; d.warn('[runner-restart] ps failed, so no Codex agent can be checked'); }
      const done = !msReady ? [] : await passOnce({
        roster: () => cards, fresh: d.fresh, isIdle: d.isIdle, seenIdle, tried,
        allowed: d.allowed,
        managed: () => managedState(d.runners),
        heldByMove: (session) => d.removal.heldByMove(session),
        panes: () => first.panes, procs: () => first.procs, now: first.now,
        reread: readTables,
        // 'restart': the card's word for a plain restart (engine/disruption.js CAUSES); the board line below says why.
        restart: (session) => d.removal.restartAsync(session, 'restart'),
        RESTARTED: d.removal.OUTCOME.RESTARTED,
      });
      if (pin) {
        // One restart per tick across both passes: the second still runs (its idle memory must be refilled) with none to spend.
        const spent = done.some((a) => a.act === 'restarted' || a.act === 'refused');
        const more = await legacyPassOnce({
          roster: () => cards, fresh: d.fresh, isIdle: d.isIdle, seenIdle: seenLegacy, tried,
          allowed: d.allowed,
          pinned: () => pinnedState(d.runners),
          // A pinned default counts: it is what the agent runs (Codex has none today, so a job without a model reads null).
          modelOf: (session) => { const p = d.modelOf ? d.modelOf(session) : null; return p && typeof p.id === 'string' ? p.id : null; },
          versionOf: (bin) => d.runners.legacyCodexVersion(bin),
          canRun: (v, model) => d.runners.codexCanRun(v, model),
          heldByMove: (session) => d.removal.heldByMove(session),
          panes: () => first.panes, procs: () => first.procs,
          reread: readTables,
          repoint: (session, bin) => {
            const w = typeof d.setRunnerBin === 'function' ? d.setRunnerBin(session, bin) : null;
            return { ok: Boolean(w && w.outcome === 'created'), because: (w && w.because) || null };
          },
          restart: (session, ro) => d.removal.restartAsync(session, 'restart', ro),
          RESTARTED: d.removal.OUTCOME.RESTARTED,
          max: spent ? 0 : MAX_PER_PASS,
        });
        for (const a of more) done.push(Object.assign({}, a, { sweep: 'old-codex' }));
      }
      for (const a of done) {
        /* A restart or refusal is said each time. The acts in the condition below are said the first time and then once
           an hour while they last (60 passes), so a sweep that never acts is told from one with nobody to restart
           (reviews 3 and 5); an old-Codex act (kosmos#9374) is keyed by its sweep too. */
        if (a.act === 'has-job' || a.act === 'no-managed-codex' || a.act === 'unreadable' || a.act === 'pin-too-old') {
          // An 'old-codex' act only comes from the pass that ran because pin was set.
          const key = a.sweep ? `${a.sweep}\t${pin.version}\t${a.session}\t${a.act}` : `${ms.pin}\t${a.session}\t${a.act}`;
          const n = (said.get(key) || 0) + 1;
          said.set(key, n);
          if (n % 60 !== 1) continue;
        } else if (a.act !== 'restarted' && a.act !== 'refused') continue;
        d.write(`runner-restart: ${a.session} ${a.sweep ? a.sweep + ' ' : ''}${a.act}${a.because ? ' (' + a.because + ')' : ''}\n`);
      }
      return done;
    } catch (err) {
      try { d.warn(`[runner-restart] ${String((err && err.message) || err)}`); } catch { /* never fatal */ }
      return [];
    } finally { running = false; }
  };
}

module.exports = { makeTick, hasCodexAgent, legacyPassOnce, otherCodexUnderPane, codexProgram, pinnedState, PANE_FORMAT, PS_ARGS, managedState, passOnce, parsePanes, parseProcs, etimeSeconds, codexUnderPane, childrenOf, isManagedCodex, isCodeModeHost, isShell, MAX_PER_PASS, MAX_TRIES };
