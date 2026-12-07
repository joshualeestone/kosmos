'use strict';
/**
 * Keeping a CODEX (OpenAI) agent alive on Windows (#3380).
 *
 * 🛑 WHY A PARALLEL SUPERVISOR, NOT A BRANCH IN `superviseStreaming`. The streaming
 * supervisor is deeply claude-shaped: it holds ONE persistent child fed a
 * `stream-json` line per message, parses claude's system/init/result events for
 * state and session-id rotation, asks `claude agents --json` for liveness, and
 * resumes a crashed child with `--resume`. codex speaks none of that. It runs one
 * `codex exec` turn per message and exits, so there is no persistent child to hold,
 * no stream to parse for a session-id `/clear`, and no `agents --json` row. Branching
 * the claude loop to cover all that would put two half-exercised paths in the file
 * every defect in this lane has arrived through. So codex gets its own loop, and the
 * claude path is left byte-identical.
 *
 * 🔑 WHAT IT REUSES, so this is an addition and not a second world:
 *   - `win32create.prepareSession` mints the Kosmos session id (the board key),
 *     writes the ownership record with `runner: 'codex'`, and mints the run token --
 *     the same one-mint-point every win32 agent goes through.
 *   - `win32streamstate.publisher` records working/idle AND doubles as the codex
 *     agent's PRESENCE (its pid + session id), which `win32codexlive` reads back to
 *     enumerate this agent as live. The pid it stamps is THIS SUPERVISOR's, because
 *     the supervisor is the durable process; a codex turn child is ephemeral.
 *   - `win32launch.childEnv` builds the turn's environment (CODEX_HOME for the
 *     account, the sender token, the agent's `kosmos` on PATH, the child markers
 *     stripped) -- the same env a streaming claude child gets.
 *   - `win32codex.runCodexTurn` drives one turn; `win32channel` (served by `main`)
 *     delivers messages to `handle.send`.
 *
 * 🔑 IDENTITY: TWO IDS, AND ONLY ONE IS THE BOARD'S. The Kosmos session id (a UUID
 * from `prepareSession`) is what the record, the roster, the state file and the
 * stop path all key on -- identical to a claude agent. The codex THREAD id (from
 * the turn's `thread.started`) is codex's own conversation handle, kept IN MEMORY
 * and passed to `codex exec resume` so turns continue one another. It is not
 * persisted: a supervisor restart mints a fresh Kosmos session and starts a fresh
 * codex thread, exactly as a claude supervisor restart is a fresh conversation.
 *
 * ⚠️ TURNS ARE SERIALISED. `codex exec resume` needs the thread id the previous
 * turn established, and two turns against one thread at once would tangle the
 * conversation. So messages queue and turns run one at a time (a backlog goes as ONE
 * turn, see takeBatch); `send` reports the message
 * ACCEPTED (the codex analog of a claude stdin flush), not the turn finished, which
 * is the delivery contract `win32channel`/`chat.js` already expect.
 *
 * 🔑 GEMINI AND GROK RUN THROUGH THIS SAME LOOP (`spec.runner` 'gemini' | 'grok'). They are
 * per-turn on Windows for the same reason codex is (see engine/win32keyed.js), so the
 * record, presence, queue, stop and token handling here are exactly right for them; what
 * differs is only the turn (`win32keyed.runKeyedTurn`) and its environment
 * (`win32keyed.turnEnv`: the account's key, or no key for a Grok subscription). A codex
 * spec (no runner, or 'codex') takes the path it always did.
 */
const win32create = require('./win32create');
const win32launch = require('./win32launch');
const win32codex = require('./win32codex');
const win32keyed = require('./win32keyed');
const win32sessions = require('./win32sessions');
const path = require('node:path');
const fs = require('node:fs');   // kosmos#9820: the Muse agent's saved conversation id, read at start without making one

/* A stream sink that records nothing: the default, so only `main()` publishes --
   the same NO_STREAM the claude supervisor uses. */
const NO_STREAM = { started() {}, event() {}, wrote() {}, stopped() {}, rekey() {} };

/* 🔑 A BACKLOG IS ONE TURN, NOT ONE TURN PER MESSAGE (#4003). Every message that
   arrived while a turn was running is handed to the NEXT turn together, so an agent that
   fell behind catches up in one step and answers where the room is now. Before this, a
   burst of N room posts cost N full turns in a row (measured with a real Gemini agent on
   this box: see the PR), each answering a message the room had long moved past. The cap
   is on characters because the message rides in argv, and a Windows command line tops out
   at 32767; the first message always goes, so one oversized message is no worse than
   before, and whatever does not fit waits for the turn after. */
const BATCH_CHARS = 24000;

/* The batch as the turn's text AND the messages it was made of: a batch kept for a signed-out
   agent (#5948) goes back on the queue as its messages, so it re-batches with whatever came
   after it instead of being wrapped twice. */
function takeBatch(queue) {
  const parts = [queue.shift()];
  let size = parts[0].length;
  while (queue.length && size + queue[0].length <= BATCH_CHARS) {
    size += queue[0].length;
    parts.push(queue.shift());
  }
  if (parts.length === 1) return { text: parts[0], parts };
  return {
    parts,
    text: 'These ' + parts.length + ' messages arrived while you were busy, oldest first. '
      + 'Read them all before acting, then answer for where things stand now, once in each place '
      + 'still waiting on you (each message says how to answer it): skip anything a later message '
      + 'already settled, and do not answer the messages one by one.\n\n'
      + parts.map((p, i) => '--- message ' + (i + 1) + ' of ' + parts.length + ' ---\n' + p).join('\n\n'),
  };
}

/* ── #5948: a signed-out (or out-of-usage) Gemini or Grok agent keeps its messages ─────────

   🛑 WHAT WENT WRONG. A turn that failed because the account was signed out was treated like
   any other failed turn: the card went idle and the batch, which the board had already marked
   placed, was gone. The error reached only the supervisor's own log.

   🔑 THE SAME FOR A USAGE LIMIT. A Gemini agent out of its daily quota failed every turn for hours
   (429) while its card said Working (#5948, seen on a Windows box). win32keyed sets `quota` on a
   usage-limit error the way it sets `signedOut` on a sign-in error, and both take the path
   below; only the board's word differs (HOLDS): 'provider api (authentication_failed)' or
   'provider api (rate_limit)'.

   🔑 WHAT HAPPENS NOW, for gemini and grok (win32keyed sets `signedOut` or `quota`):
     1. The batch goes back at the FRONT of the queue, as its messages, and is also saved to a
        file (keptStoreAt), so a supervisor that is stopped and started again hands it to the
        new session instead of dropping it.
     2. The board is told ONCE per spell, on the line Claude Code's StopFailure hook writes
        (kosmos-report-hook.js): blocked, auto, owner provider, on 'provider api
        (authentication_failed)' or 'provider api (rate_limit)', with the vendor's own sentence.
        The board reads the sign-in line as signed out and holds new messages (the board half
        of #5948). The usage-limit line it reads as blocked, waiting on the provider (status.js
        reconcileReport); it does not hold, so new messages keep arriving here, where they wait
        with the kept batch (checked on main, 11-30).
     3. No more turns run off the queue while held. Instead the kept batch is RETRIED on a
        timer (RETRY_MS). 🔑 WHY A TIMER AND NOT "THE NEXT MESSAGE": the board holds messages
        for a card in that state and types them only once the card leaves it, so waiting for a
        new message to arrive would wait for ever. The retry is the kept batch itself, not a
        made-up probe message, so a retry that succeeds is real work delivered rather than a
        probe to explain to the agent. A signed-out CLI fails before it reaches the provider, so
        that retry costs a process start; a limited one does reach the provider and is refused
        (gemini may retry a 429 itself first), so its retry is spaced further apart (HOLDS).
     4. A turn that gets past the sign-in and the limit ends the spell: a NON-auto idle is
        written (an auto one is refused over a standing blocked, selfreport.js), unless the
        agent's own report already replaced the blocked line during that turn, which is left
        alone. The board then types what it held, after the kept batch, which went first. A retry
        that fails for ANOTHER reason is retried on the timer, up to RETRY_STRIKES failed retries
        in all; the last such failure ends the spell (otherwise the card would read held for
        ever), and its idle says the kept messages could not be delivered.
   Gemini and grok only. Codex sets neither. Antigravity's turn does (win32agy.runAgyTurn),
   but it is left out on purpose (`keeps` below): #5948 is the keyed runners, and agy has its own
   sign-in handling (agystatus). A signed-out agy agent on Windows still loses its batch. */
const SIGNED_OUT_ON = 'provider api (authentication_failed)';
/* The word Claude Code's StopFailure hook already writes for a usage limit (#5805, status.js
   providerLimitReport): one word for "out of usage" on every platform. */
const RATE_LIMIT_ON = 'provider api (rate_limit)';
/* How often a held batch is retried, by reason. Signed out: two minutes, because the CLI fails
   before it reaches the provider (a process start, no request), and a person who signs back in
   waits at most this long. Out of usage: ten minutes, because each retry is a refused request to
   the provider (gemini may retry it internally too) and a daily limit can last until its reset, so
   two-minute retries would be some 720 refused requests a day for one agent. */
const RETRY_MS = 2 * 60 * 1000;
const QUOTA_RETRY_MS = 10 * 60 * 1000;
/* How many failed RETRIES of a kept batch, for a reason other than the sign-in or the limit (a network
   blip, a timeout), it survives before it goes the way of any failed turn. One was too few: two short failures in a row
   lost hours of kept messages. Each retry waits its spell's interval, so this is minutes, not a spin. */
const RETRY_STRIKES = 3;
/* The most messages a hold keeps (memory and the kept file); the next one is refused with a sentence. */
const MAX_KEPT = 100;

/* The two reasons a turn is held rather than dropped, keyed by the field win32keyed sets.
   `words` and `event` are for the supervisor log; `fallback` is said when the CLI gave no sentence. */
const HOLDS = Object.freeze({
  signedOut: Object.freeze({ on: SIGNED_OUT_ON, words: 'signed out', event: 'signed-out', retryMs: RETRY_MS,
    fallback: (runner) => 'the ' + runner + ' account is not signed in' }),
  quota: Object.freeze({ on: RATE_LIMIT_ON, words: 'out of usage', event: 'out-of-usage', retryMs: QUOTA_RETRY_MS,
    fallback: (runner) => 'the ' + runner + ' account is out of usage' }),
});
const HOLD_ONS = Object.freeze(Object.values(HOLDS).map((h) => h.on));
/* The kept file's kind for messages a spell kept that are still waiting their turn after it ended
   (a backlog bigger than one turn). Not a HOLDS key: a restart runs them as ordinary turns. */
const DRAINING = 'draining';
/* Which hold a turn's result asks for, or null. A result is never both (win32keyed rules quota first). */
function holdOf(r) {
  if (r && r.signedOut) return 'signedOut';
  if (r && r.quota) return 'quota';
  return null;
}

/* Where a held agent's kept messages wait across a restart, and whether a line it wrote on the
   board still needs clearing (`owed`: a stop can land between a good turn and the clear, and the
   next start must still clear it, or the board holds this agent's messages for good). One small
   file per agent, written whole (store.saveFlushed: temp then rename, flushed, so a crash cannot leave it
   torn, #5434). Never throws. */
function keptStoreAt(dir) {
  const store = require('./store');
  const fs = require('node:fs');
  const fileOf = (name) => path.join(dir, store.safeKey(name) + '.json');
  return {
    load(name) {
      let raw;
      try { raw = fs.readFileSync(fileOf(name), 'utf8'); } catch (e) {
        if (e && e.code === 'ENOENT') return { ok: true, parts: [], kind: null, owed: false };
        return { ok: false, because: 'its kept messages could not be read (' + ((e && e.code) || 'unknown') + ')' };   // left in place
      }
      try {
        const v = JSON.parse(raw);
        if (v && Array.isArray(v.parts) && v.parts.every((p) => typeof p === 'string')) return { ok: true, parts: v.parts, kind: typeof v.kind === 'string' ? v.kind : null, owed: v.owed === true };
      } catch { /* below */ }
      /* Unreadable: set aside, not deleted, so the messages can still be found by hand. */
      const aside = fileOf(name) + '.unreadable-' + Date.now();
      try { fs.renameSync(fileOf(name), aside); } catch (e) {
        return { ok: false, because: 'its kept messages were not readable, and could not be set aside (' + ((e && e.code) || 'unknown') + '); the file is left as it is' };
      }
      return { ok: false, aside: true, because: 'its kept messages were not readable; the file was set aside as ' + path.basename(aside) };
    },
    save(name, parts, kind, owed) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        store.saveFlushed(fileOf(name), JSON.stringify({ v: 1, at: new Date().toISOString(), kind: kind || null, owed: owed === true, parts }));
        return { ok: true };
      } catch (e) { return { ok: false, because: 'its kept messages could not be saved (' + ((e && e.code) || 'unknown') + ')' }; }
    },
    /* Messages the agent could not be given after its last retries: written beside the kept file, under a name of
       their own, so they can still be found by hand and nothing later reads them as a first turn. */
    setAside(name, parts) {
      const aside = fileOf(name) + '.undelivered-' + Date.now();
      try {
        fs.mkdirSync(dir, { recursive: true });
        store.saveFlushed(aside, JSON.stringify({ v: 1, at: new Date().toISOString(), parts }));
        return { ok: true, file: path.basename(aside) };
      } catch (e) { return { ok: false, because: 'they could not be set aside (' + ((e && e.code) || 'unknown') + ')' }; }
    },
    clear(name) {
      try { fs.rmSync(fileOf(name), { force: true }); return { ok: true }; }
      catch (e) { return { ok: false, because: 'its kept messages could not be cleared (' + ((e && e.code) || 'unknown') + ')' }; }
    },
    /* A name deleted for good: its kept file AND the copies set aside beside it (undelivered, unreadable), so no
       private message of a deleted agent is left in the folder. Only names that start with this file's own name and a
       dot are touched; another agent's files cannot match, because store.safeKey keeps no dot in a key. */
    forget(name) {
      const r = this.clear(name);
      if (!r.ok) return r;
      const base = path.basename(fileOf(name)) + '.';
      let names = [];
      try { names = fs.readdirSync(dir); } catch (e) { if (e && e.code === 'ENOENT') return { ok: true }; return { ok: false, because: 'its set-aside messages could not be listed (' + ((e && e.code) || 'unknown') + ')' }; }
      for (const f of names) {
        if (!f.startsWith(base)) continue;
        try { fs.rmSync(path.join(dir, f), { force: true }); }
        catch (e) { return { ok: false, because: 'a set-aside copy of its messages could not be removed (' + ((e && e.code) || 'unknown') + ')' }; }
      }
      return { ok: true };
    },
  };
}
function defaultKeptStore() { return keptStoreAt(path.join(require('./store').ROOT, 'win32-kept')); }
/* What delete-leftover calls when a name is deleted for good: its kept messages go with it, so a new agent later made
   under the same name never gets them as its first turn. A removal keeps them (a Restore brings the same agent back).
   Never throws. */
function forgetKept(name) {
  try { return defaultKeptStore().forget(name); } catch (e) { return { ok: false, because: String((e && e.message) || e) }; }
}

/* The board's /api/report, as this agent: its own launch token, plus the board token unless the
   agent runs token-only -- exactly what the report bridges send (kosmos-report-hook.main). The
   per-turn supervisor only runs on Windows, where there is no uid to derive a port from, so the
   port is KOSMOS_PORT or the primary one, as for every Windows agent's hooks. */
function boardReporter(envOf, seams) {
  const hook = require('./kosmos-report-hook');
  const io = () => {
    const env = envOf() || {};
    const agentToken = hook.agentToken(env);
    const tokenOnly = Boolean(agentToken) && env.KOSMOS_AGENT_TOKEN_ONLY === '1';
    return {
      url: hook.resolveUrl(env, -1),
      agentToken,
      boardToken: tokenOnly ? null : hook.readBoardToken(),
      world: require('./launchidentity').worldHeaderValue(env),
    };
  };
  /* 🛑 #1765: EVERY account on a Windows computer uses the same port, so whatever answers there is not always this
     account's board. Before a token goes anywhere, the board proves itself (the same check kosmos-report-hook's main
     runs, through its proverFor, on the token main would send); if it cannot, nothing is sent. `prove` is the seam. */
  const prove = (seams && seams.proveBoard) || hook.proverFor({});
  const proved = async (o) => {
    const token = o.boardToken || o.agentToken;
    if (!token) return { ok: true };
    try { return await prove(o.url, token, Math.max(1, Math.floor(hook.DEFAULT_TIMEOUT_MS / 2))); }
    catch (e) { return { ok: false, why: 'the check failed: ' + ((e && e.message) || e) }; }
  };
  return {
    async report(entry) {
      const o = io();
      /* Without its own token the board cannot tell who this is (a Windows agent has no pane), so
         every report would be refused: say so once instead of trying for ever. */
      if (!o.agentToken) return { ok: false, terminal: true, because: 'it has no reporting token' };
      const p = await proved(o);
      if (!p.ok) return { ok: false, recorded: false, because: hook.proofRefusalReason(p) };
      return hook.deliver(entry, Object.assign({ timeoutMs: hook.DEFAULT_TIMEOUT_MS }, o));
    },
    /* This agent's own standing report (GET /api/report), or null when it cannot be read. It
       sends the same headers deliver() sends a report with (agent token, plus the board token
       unless token-only), so the read is judged exactly as the write is. */
    async standing() {
      const o = io();
      const { WORLD_HEADER, worldIdForHeader } = require('./launchidentity');
      const headers = { [WORLD_HEADER]: worldIdForHeader(o.world) };
      if (o.agentToken) headers['x-kosmos-agent-token'] = o.agentToken;
      if (o.boardToken) headers['x-kosmos-board-token'] = o.boardToken;
      const p = await proved(o);
      if (!p.ok) return null;   // not shown to be this Kosmos: no token is sent, and no answer is read
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), hook.DEFAULT_TIMEOUT_MS);
      try {
        /* redirect 'manual': a redirect would carry both tokens to wherever it points (#6464, as deliver keeps it). */
        const res = await fetch(o.url + '/api/report', { headers, signal: ctl.signal, redirect: 'manual' });
        /* A refusal that will not change this run (another Kosmos on the port, or this agent refused): said as one, so
           the clear stops asking (refusedForGood), as a refused write already does. Anything else: no answer. */
        if (res.status === 421) return { refused: true, wrongWorld: true, terminal: true, because: 'the board is serving another Kosmos' };
        if (res.status === 403) return { refused: true, terminal: true, because: 'the board would not say what this agent\'s card shows (403)' };
        if (!res.ok) return null;
        const body = await res.json();
        return body && body.ok && body.report ? body.report : null;
      } catch { return null; } finally { clearTimeout(timer); }
    },
  };
}

/* kosmos#8348: the Codex version a `codex --version` line names ("codex-cli 0.149.1"), or null. */
function codexVersionOf(out) {
  const m = /^codex-cli (\S+)$/.exec(String(out || '').trim());
  return m ? m[1] : null;
}

/* kosmos#8348: put the Codex edit hook into an agent's NAMED Codex home: ask the codex it will run (with the turn's own
   environment, so a bare name resolves as the turns resolve it) for its version, since the hook's trust record is known
   for one version only (codexhooks.js), and install the bridge that ships beside this engine. No home (the person's
   default ~/.codex) is nothing to do and nothing to say. The probe is asynchronous and bounded (15 s), once per agent
   start, so a slow Codex start holds neither the supervisor nor the agent's presence. Resolves { ok, because }; never
   rejects. `deps` ({ execFile, install, bridge, personHomes, canonical }) are seams for tests. */
function installCodexHookFor(home, bin, env, deps) {
  const d = deps || {};
  if (!home) return Promise.resolve({ ok: false, because: null });
  /* The person's own Codex home is never given the hook, even when it arrives as a named one: with CODEX_HOME (or
     AGENT_WORKFORCE_CODEX_HOME) set, the default account's agent carries that folder as its configDir (create.js,
     codexHomeOverridden). Kosmos never puts CODEX_HOME into this supervisor's own environment, so defaultHome() here is
     the person's: their override, or ~/.codex. Compared canonically (case and links, as Codex resolves a home). */
  /* Lowercased because this module runs on Windows, where a path's case does not name another folder. */
  const canon = d.canonical || ((p) => String(require('./trust').canonicalOnDisk(p)).toLowerCase());
  const personHomes = d.personHomes || [require('./codexupdate').defaultHome(), path.join(require('node:os').homedir(), '.codex')];
  try {
    if (personHomes.some((p) => p && canon(p) === canon(home))) return Promise.resolve({ ok: false, because: null });
  } catch { return Promise.resolve({ ok: false, because: 'we could not tell whether its Codex home is your own, so the Codex hook was not set up' }); }
  const run = d.execFile || require('node:child_process').execFile;
  return new Promise((resolve) => {
    try {
      run(bin, ['--version'], { encoding: 'utf8', timeout: 15000, windowsHide: true, env: env || process.env },
        (err, stdout) => resolve(err ? null : codexVersionOf(stdout)));
    } catch { resolve(null); }
  }).then((version) => {
    const bridge = d.bridge || path.join(__dirname, '..', 'bin', 'codex-report-bridge.js');
    return (d.install || require('./codexhooks').install)(String(home), bridge, version);
  }).catch(() => ({ ok: false, because: 'we could not set up the Codex hook' }));
}

/**
 * Supervise a codex agent. Returns a handle with `send(text, done)`, `stop()`,
 * `current()` and `sessionId`, the same surface `main()` wires a claude handle
 * through. `opts` mirrors `superviseStreaming`'s: `stream`, `mayStart`, `onEvent`,
 * plus codex-only seams (`runTurn`, `prepare`, `retireRun`, `env`) for tests.
 */
function superviseCodexStreaming(spec, opts) {
  const s = spec || {};
  const o = opts || {};
  const onEvent = typeof o.onEvent === 'function' ? o.onEvent : () => {};
  const stream = o.stream || NO_STREAM;
  const mayStart = typeof o.mayStart === 'function' ? o.mayStart : () => true;
  /* Which per-turn runner this is. Anything but gemini/grok is codex, as before. */
  /* #3568: 'antigravity' (Google's agy) is per-turn too, through engine/win32agy.js. */
  /* kosmos#5953: 'muse' (Meta's Muse Code) is per-turn too, through engine/win32muse.js. */
  const runner = win32keyed.isKeyedRunner(s.runner) || s.runner === 'antigravity' || s.runner === 'muse' ? String(s.runner) : 'codex';
  const runTurn = typeof o.runTurn === 'function' ? o.runTurn
    : runner === 'codex' ? win32codex.runCodexTurn
      : runner === 'antigravity' ? (t) => require('./win32agy').runAgyTurn(Object.assign({ name: s.name }, t))
        : runner === 'muse' ? (t) => require('./win32muse').runMuseTurn(t)
        : (t) => win32keyed.runKeyedTurn(Object.assign({ runner, name: s.name }, t));
  /* kosmos#9933: the per-turn Grok plugin step (win32keyed.grokPluginsStep). `grokPluginsStep` replaces it (a function)
     or turns it off (false). `grokPluginsDeps` ({ homeDir, managed, workdirAnswerMs }) runs the REAL step on test
     folders. Otherwise, in a test run (live-execution.inTestRun, as swapWait and installCodexHook above), none: a suite
     that drives this loop without the seam must not read a real ~\.claude or write into a fixture cwd. */
  const grokPluginsStep = typeof o.grokPluginsStep === 'function' ? o.grokPluginsStep
    : o.grokPluginsStep === false ? null
      : o.grokPluginsDeps ? (w) => win32keyed.grokPluginsStep(Object.assign({}, o.grokPluginsDeps, w))
        : require('./live-execution').inTestRun() ? null
          : (w) => win32keyed.grokPluginsStep(w);
  const prepare = typeof o.prepare === 'function' ? o.prepare : (meta) => win32create.prepareSession(meta);
  const retireRun = typeof o.retireRun === 'function' ? o.retireRun
    : (name, instance) => win32create.retireRun(name, instance);
  const sessions = o.sessions || win32sessions;
  const supervisorPid = Number.isInteger(o.supervisorPid) ? o.supervisorPid : process.pid;
  /* #5949: the automatic idle report at the end of a turn, sent as Claude's Stop hook sends it (the same writer, the
     same /api/report route, auto:true, this run's own token), and the agent's latest report, to see whether its own
     hook already said idle. Both injectable for tests; never throw. Inside a test the default sends nothing
     (live-execution.inTestRun): a suite that drives this loop without the seam must not post to a real board. */
  /* kosmos#5953 slice 4b: `final` is a Muse turn's answer to the person's DM ({ text, startedAt }), carried on the Stop. */
  const reportIdle = typeof o.reportIdle === 'function' ? o.reportIdle
    : (env, final) => (require('./live-execution').inTestRun() ? null : require('./kosmos-report-hook')
      .main({ input: JSON.stringify({ hook_event_name: 'Stop' }), env, stdout: () => {}, noRetry: true, final }));   // kosmos#8230: not awaited, so no late retry
  const lastReport = typeof o.lastReport === 'function' ? o.lastReport : () => require('./selfreport').read(s.name);

  /* The codex binary (path hint or bare name) and the turn environment, resolved
     once: every turn runs the same program with the same account, token and PATH. */
  const bin = o.bin || win32launch.binFor(s);
  /* A gemini/grok path hint that has gone stale leaves binFor's bare name, which is not on a
     task's PATH; ask the resolver again at each turn, so a reinstall is picked up. */
  const binNow = () => {
    if (runner === 'codex' || o.bin || path.win32.isAbsolute(String(bin))) return bin;
    try { const r = require('./runners').resolveBin(runner); if (r && r.present) return r.bin; } catch { /* the bare name */ }
    return bin;
  };
  /* kosmos#8593: before each Codex turn, wait out a swap of the managed Codex (runners.waitForSwap). A seam for tests;
     inside a test run the default does not wait, so a suite never sits on a real runners folder. */
  const swapWait = typeof o.swapWait === 'function' ? o.swapWait
    : (b) => (require('./live-execution').inTestRun() ? Promise.resolve(true) : require('./runners').waitForSwap(b));
  const cliDir = o.cliDir !== undefined ? o.cliDir : win32launch.agentCliDir();
  /* kosmos#8348: put the Codex edit hook into the agent's named Codex home. A seam for tests; the default asks the
     codex it will run for its version (the hook's trust record is known for one version only, codexhooks.js) and
     installs the bridge that ships beside this engine. Inside a test the default does nothing. */
  /* kosmos#8365 item 2: `codexHookDeps` ({ execFile, install, bridge, personHomes, canonical }, installCodexHookFor's
     own seams) lets a test drive THIS closure, the one production runs, with nothing real behind it: the wiring (the
     agent's home, the codex the turns run, the turn's own environment) is then what the test sees. Only a set that
     replaces both the probe and the install counts, so a test can never start a real `codex --version` or write a real
     hook through it; without one, a test run does nothing here. */
  const testDeps = o.codexHookDeps && typeof o.codexHookDeps.execFile === 'function' && typeof o.codexHookDeps.install === 'function'
    ? o.codexHookDeps : null;
  const installCodexHook = typeof o.installCodexHook === 'function' ? o.installCodexHook
    : (home) => (testDeps ? installCodexHookFor(home, binNow(), turnEnv, testDeps)
      : require('./live-execution').inTestRun() ? { ok: false, because: null } : installCodexHookFor(home, binNow(), turnEnv));

  let running = true;
  let sessionId = null;      // the Kosmos board id
  let threadId = null;       // codex's own conversation id, in-memory continuity
  let instance = null;       // this run's token instance, retired on stop
  let turnEnv = null;
  const queue = [];
  let turning = false;
  /* kosmos#5953 slice 4b (#4612 on Windows): a Muse agent that answers the person's DM in its own words, without running
     kosmos reply, still has that answer shown in the DM. When each DM reached this supervisor (oldest first per text),
     and the answer of the latest DM turn, carried on the next idle report (the Mac's Muse front does the same). */
  const front = runner === 'muse' ? require('./musefront') : null;
  const dmArrived = new Map();
  let dmAnswer = null;
  /* kosmos#9820 (#9817 on Windows): a Muse agent whose turns keep failing, or whose conversation Meta refused for good,
     must not read Idle. The Mac's Muse front (musefront.createFront) keeps this count and reports through the agy bridge;
     a Windows Muse agent never runs that front, so this supervisor keeps the same count with the same rules and reports
     through the same reporter (musefront.makeReporter, event KosmosTurnsFailing). FAILING_AFTER is the front's two. */
  const MUSE_FAILING_AFTER = 2;
  const museFail = { inARow: 0, sealed: false, lastWhy: null, sealedWhy: null };
  /* The failing report: injectable for tests; inside a test run the default sends nothing (as reportIdle's does). */
  const reportFailing = typeof o.reportFailing === 'function' ? o.reportFailing
    : (env, final, why, kind) => {
      if (require('./live-execution').inTestRun()) return;
      require('./musefront').makeReporter({ env })('failing', null, final || null, why, kind);
    };
  let hookPending = false;   // kosmos#8348: the Codex hook is being set up; the first turn waits for it
  let turnChild = null;      // the in-flight `codex exec` child, killed on stop

  /* #5948: the held spell (see the block above takeBatch). Gemini and grok only. */
  const keeps = win32keyed.isKeyedRunner(runner);
  const kept = keeps ? (o.keptStore || defaultKeptStore()) : null;
  const board = keeps ? (o.board || boardReporter(() => turnEnv, { proveBoard: o.proveBoard })) : null;
  /* A test seam overrides both intervals; otherwise each reason has its own (HOLDS). */
  const retryMsFor = (kind) => (Number.isFinite(o.retryMs) && o.retryMs > 0 ? o.retryMs
    : (kind && HOLDS[kind] ? HOLDS[kind].retryMs : RETRY_MS));
  let held = null;           // null, or the HOLDS key the last turn failed on; while set the queue holds
  let heldBecause = null;    // the vendor's sentence for the current spell
  let retryDue = false;      // the retry timer fired: the next pump may run while held
  let clearDue = false;      // the timer's clear came due during a turn: it runs when that turn ends (pump)
  let boardRefuses = null;   // why the board can never take this run's reports (no token, another Kosmos), once known
  let keptOff = false;       // the kept file could not be read and is still where it was: never overwrite or delete it this run
  let keptSaved = true;      // the last save of the kept file landed
  let draining = false;      // the spell is over but messages kept during it are still waiting their turn
  let clearing = false;      // a recovery clear is on its way: no turn starts until it settles
  let strikes = 0;           // retries in this spell that failed for ANOTHER reason (not the hold's)
  let retryTimer = null;
  let seamWritten = false;   // the blocked line is recorded for THIS spell
  let seamPending = false;
  let clearOwed = false;     // a blocked line this agent wrote may stand, to clear on the next good turn
  let clearPending = false;
  let spell = 0;             // which held spell this is: a board write only counts for the spell it was made in
  let announced = false;     // the held line is on the log for this spell
  let inFlight = null;       // the messages of a retry turn that is running: still kept until it is answered
  let reports = Promise.resolve();   // board writes go one at a time, in order

  const handle = { sessionId: null };

  function say(action, because) { onEvent(Object.assign({ action, sessionId }, because ? { because } : {})); }

  function inOrder(fn) {
    reports = reports.then(fn).catch((e) => say('report-failed', 'it threw (' + ((e && e.code) || (e && e.message) || 'unknown') + ')'));
    return reports;
  }
  const verdictWhy = (v) => (v && (v.because || v.error)) || (v && v.status ? 'the board answered ' + v.status : 'no answer');

  /* Write what a next start would need: the messages still waiting while held (a retry's own
     messages are off the queue while it runs, and still not delivered), and whether a board line
     is still owed a clear. Nothing of either: no file. */
  /* After stop() the file belongs to the NEXT run of this agent, which may already have written
     it: a late write from this one could delete that run's kept messages. Only the turn-result
     branch that settles a retry answered just before the stop writes after it (`afterStop`). */
  function persist(afterStop) {
    if (keptOff || (!running && !afterStop)) return;
    const parts = held || pendingHold || draining ? (inFlight || []).concat(queue) : [];
    if (!parts.length && !clearOwed) {
      const c = kept.clear(s.name);
      if (c && c.ok === false) { say('kept-not-cleared', c.because); persistLater(); }
      return;
    }
    const r = kept.save(s.name, parts, held || pendingHold || (draining ? DRAINING : null), clearOwed);
    keptSaved = !(r && r.ok === false);
    if (!keptSaved) { say('kept-not-saved', r.because); persistLater(); }
  }
  /* A write that failed (antivirus or the indexer holding the file, EBUSY/EPERM) is tried again on the
     timer. Left as it was, a file still listing DELIVERED messages under a hold would hand them to the next start, which
     would send them again. Ends with the run (stop). */
  let persistTimer = null;
  function persistLater() {
    if (persistTimer || !running) return;
    persistTimer = setTimeout(() => { persistTimer = null; if (running) persist(); }, retryMsFor(null));
    if (persistTimer && typeof persistTimer.unref === 'function') persistTimer.unref();
  }

  /* A kept file that could not be read at start (an antivirus or the indexer holding it, say) is read again on the
     timer, so one bad moment at start does not refuse every held message for the whole run. Once it reads, its
     messages are older than anything this run has, so they go first, and they come back as the start would have
     brought them back: a file a hold left is a hold again (its retry goes at once, with the hold's note, its strikes
     and its set-aside), and only a file that was waiting its turn is a drain. If this run is already held, its own
     hold stands and the old messages join it. Set aside instead (unparsable), nothing is left to overwrite.
     A file that reads while a turn runs (takeKeptNow): its messages are taken and saved at once, old and new together;
     only the hold's switch waits for the turn's end (pump), because the turn's own ending would otherwise end the
     restored hold before its retry ran (an ordinary turn's success, or a held run's retry succeeding). */
  let reloadTimer = null;
  let pendingHold = null;   // a kept hold taken while a turn ran: its switch waits for the turn's end (takeKeptNow)
  function reloadKeptLater() {
    if (reloadTimer || !running || !keptOff) return;
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      if (!running || !keptOff) return;
      let k;
      try { k = kept.load(s.name); } catch (e) { k = { ok: false, because: 'it threw (' + ((e && e.code) || 'unknown') + ')' }; }
      if (k && k.ok === false && !k.aside) { reloadKeptLater(); return; }
      if (turning) { takeKeptNow(k); return; }
      applyKept(k);
    }, retryMsFor(null));
    if (reloadTimer && typeof reloadTimer.unref === 'function') reloadTimer.unref();
  }

  /* A file read while a turn runs (#9626 review): its messages are taken NOW and the file is written again at once, old
     and new together, so a stop or a crash before the turn ends loses nothing. Only the hold's own switch (a new spell,
     held, the retry) waits for the turn to end (pump), because the turn's ending would otherwise end it (round 8).
     Until then persist() records the file's kind from pendingHold, so a restart in the window still reads it as the hold
     it was. */
  function takeKeptNow(k) {
    keptOff = false;
    if (k && k.ok && k.parts.length) {
      queue.unshift(...k.parts);
      if (k.kind === DRAINING) {
        if (!held) draining = true;
        if (k.owed && !clearOwed) clearOwed = true;   // made when the turn ends (endSpell), never under it
      } else pendingHold = Object.hasOwn(HOLDS, k.kind) ? k.kind : 'signedOut';
      say('kept-restored', k.parts.length + ' message' + (k.parts.length === 1 ? '' : 's') + ' kept by an earlier run could be read now and go first');
    } else if (k && k.aside) say('kept-unreadable', k.because);
    persist();
  }

  function applyKept(k) {
    keptOff = false;
    if (k && k.ok && k.parts.length) {
      queue.unshift(...k.parts);
      if (k.kind === DRAINING) {
        if (!held) draining = true;
        if (k.owed && !clearOwed) { clearOwed = true; if (!held && !turning) clearSeam(); }
      } else if (!held) {
        /* As the start does for a kept hold: a new spell of the file's kind, retried at once. */
        spell += 1;
        announced = false;
        seamWritten = false;
        strikes = 0;
        held = Object.hasOwn(HOLDS, k.kind) ? k.kind : 'signedOut';
        clearOwed = true;
        retryDue = true;
      }
      say('kept-restored', k.parts.length + ' message' + (k.parts.length === 1 ? '' : 's') + ' kept by an earlier run could be read now and go first');
    } else if (k && k.aside) say('kept-unreadable', k.because);
    persist();
    pump();
  }

  function armRetry() {
    if (retryTimer || !running) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!running) return;
      /* A retry declined only because a clear is on its way stays due: the clear's end pumps. */
      if (held) { retryDue = true; pump(); if (!turning && !clearing) retryDue = false; }
      /* A clear the board did not take is tried again too: until it lands the board holds
         this agent's messages, and nothing else would ever send it. */
      /* Never while a turn runs: its own report (a needs_you, say) could land between the clear's read and its write and
         be overwritten. The turn's end runs it (pump). */
      if (!held && clearOwed) { if (turning) clearDue = true; else clearSeam(); }
    }, retryMsFor(held));
    if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
  }

  /* A refusal that will not change for this run: stop writing, and say it once. */
  function refusedForGood(v) {
    if (!v || !(v.terminal || v.wrongWorld)) return false;
    if (!boardRefuses) {
      boardRefuses = v.because || 'the board is serving another Kosmos';
      clearOwed = false;
      persist();
      say('report-failed', 'the board cannot take its reports this run (' + boardRefuses + '), so it will not be told it is held');
    }
    return true;
  }

  /* Step 2: the one blocked line for this spell. Not marked written until the board recorded
     it, so a board that was down is told on the next retry instead of never. */
  function writeSeam() {
    if (seamWritten || seamPending || !held || boardRefuses || !running) return;
    seamPending = true;
    const mine = spell;
    const hold = HOLDS[held];
    const because = heldBecause || hold.fallback(runner);
    inOrder(async () => {
      if (!running) { seamPending = false; return; }   // nothing starts after stop()
      /* Its spell ended (or a newer one began) while it waited its turn: posting it now would only show
         a blocked line that is cleared at once. Nothing was written, so nothing is owed. */
      if (mine !== spell || !held) { seamPending = false; return; }
      /* Owed BEFORE it goes out: a stop while it is on its way must still leave a record that a
         line may stand (a clear that finds nothing blocked writes nothing). */
      clearOwed = true;
      persist();
      let v = null;
      try { v = await board.report({ state: 'blocked', auto: true, owner: 'provider', on: hold.on, text: because }); }
      finally { seamPending = false; }   // a write that threw must not leave every later spell unannounced
      if (v && v.ok) {
        if (mine === spell && held) { seamWritten = true; return; }
        /* Its spell ended (or a newer one began) while it was on its way, so it landed late:
           a newer spell writes its own line now, and an ended one is cleared now, rather than
           leaving a stale line standing. */
        if (held) writeSeam(); else clearSeam();
        return;
      }
      if (mine !== spell) { if (held) writeSeam(); return; }
      if (!refusedForGood(v)) say('report-failed', 'the board did not record that it is ' + hold.words + ' (' + verdictWhy(v) + ')');
    });
  }

  /* Step 4: a turn got through, so the account works again. A NON-auto idle: the supervisor is
     reporting a fact (the provider answered), and an auto one would be refused over the
     standing blocked. If the agent's own report already replaced the blocked line during the
     turn (a question it asked, say), that is newer and is left alone. */
  function clearSeam(failedTurn, asideAs) {
    if (clearPending || boardRefuses || !running) return false;
    clearPending = true;
    clearing = true;   // no turn starts until this settles (released in its finally)
    /* A new spell can start while this clear is on its way to the board (the next turn fails
       again within a second). Its own blocked line then follows this idle, and the clear owed
       for IT must survive, so this clear only settles the spell it was made for. */
    const mine = spell;
    inOrder(async () => {
      try {
        if (!running) return;   // nothing starts after stop(); the owed clear is on record for the next start
        let standing = null;
        try { standing = await board.standing(); } catch { standing = null; }
        /* No answer to the read (timeout, 5xx), no write: the turn before this clear may have reported
           needs_you or blocked of its own, and a non-auto idle would overwrite it with nothing to refuse it. Still
           owed: tried again on the timer (the finally below arms it). */
        if (standing && standing.refused) { refusedForGood(standing); return; }
        if (!standing) { say('report-failed', 'the board did not say what its card shows, so it was not told yet that it answers again'); return; }
        if (standing && standing.found === true && !(standing.state === 'blocked' && HOLD_ONS.includes(standing.on))) {
          if (mine === spell) { clearOwed = false; persist(); }
          say('released', 'it answered again; its own report (' + standing.state + ') already replaced the line saying it was held');
          return;
        }
        /* True either way: a spell that ended on a failed turn did get past the sign-in and the limit. */
        const v = await board.report({ state: 'idle', auto: false,
          text: failedTurn ? 'its kept messages could not be delivered: its last tries failed for a reason other than the sign-in or the usage limit'
            + (asideAs ? '; they were saved as ' + asideAs + ' in Kosmos\'s win32-kept folder' : '') : 'answering again' });
        if (v && v.ok) { if (mine === spell) { clearOwed = false; persist(); } say('released', 'it answered again, so the board no longer shows it held'); }
        else if (!refusedForGood(v)) { say('report-failed', 'the board did not record that it is answering again (' + verdictWhy(v) + ')'); armRetry(); }
      } finally {
        clearPending = false;
        /* The next turn waited for this clear, so the agent's own report from that turn cannot
           land between the read above and the write and be overwritten by it. */
        if (clearing) {
          clearing = false;
          if (running) { pump(); if (held && !turning) armRetry(); }   // a hold that began meanwhile keeps its retry
        }
        /* Still owed (a newer spell that has since ended, or a refusal): try again on the timer. */
        if (clearOwed && !held) armRetry();
      }
    });
  }

  /* Steps 1-3: the turn failed on the sign-in or the usage limit (`kind`, a HOLDS key). */
  function keepHeld(kind, parts, r) {
    queue.unshift(...parts);
    /* A different reason (signed back in, but now out of usage) is a new spell with its own line. */
    if (held !== kind) {
      spell += 1;
      announced = false;
      seamWritten = false;
      strikes = 0;
      /* A timer armed for the previous state (a refused clear, or the other reason) has that
         state's interval; this spell retries on its own. */
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    }
    held = kind;
    heldBecause = (r && r.because) || null;
    retryDue = false;   // a retry that fired during a turn is used up: the next turn waits for the timer
    persist();
    if (!announced) {
      announced = true;
      say(HOLDS[kind].event, 'kept ' + queue.length + ' message' + (queue.length === 1 ? '' : 's') + ' to send once it answers again: '
        + (heldBecause || HOLDS[kind].fallback(runner)));
    }
    writeSeam();
    armRetry();
  }

  /* The spell is over (a turn got past the sign-in and the limit). */
  function endSpell(failedTurn, asideAs) {
    const wasHeld = held !== null;
    held = null;
    heldBecause = null;
    announced = false;
    seamWritten = false;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    /* A big backlog can outlast the retry that ended the spell (a turn takes at most BATCH_CHARS):
       what is still waiting stays on record until it has had its turn. */
    if (wasHeld || draining) draining = queue.length > 0;   // only a spell that just ended starts a drain
    strikes = 0;
    persist();
    if (clearOwed) clearSeam(failedTurn, asideAs);
  }

  /* Drop stale rows this name accumulated from earlier supervisor lives (#2720's
     shape): each codex supervisor start is a fresh session, and nothing removes the
     row of the one that ended. Keep only the id just started. */
  function pruneEnded(keepId) {
    let r;
    try { r = sessions.pruneName(s.name, [keepId]); }
    catch (err) { r = { ok: false, because: 'we could not prune the ownership record (' + ((err && err.code) || 'unknown') + ')' }; }
    if (r && r.ok && r.removed) onEvent({ action: 'pruned', because: 'it forgot ' + r.removed + ' ended session' + (r.removed === 1 ? '' : 's') + ' recorded under its name' });
    else if (r && !r.ok) onEvent({ action: 'prune-failed', because: (r && r.because) || 'unknown' });
  }

  function startOnce() {
    if (!running) return;
    let may = true;
    try { may = mayStart() !== false; } catch { may = true; }
    if (!may) { onEvent({ action: 'not-starting', because: 'its task was ended, so it is not starting its agent again' }); return; }

    const p = prepare({ name: s.name, runner });
    if (!p || !p.ok) { onEvent({ action: 'refused', because: (p && p.because) || 'we could not record its session' }); return; }
    sessionId = p.sessionId;
    handle.sessionId = sessionId;
    instance = p.instance || null;
    /* The env every turn runs under: CODEX_HOME (the account), the sender token,
       the agent's `kosmos` on PATH, the child markers stripped. Built with the
       same helper a streaming claude child uses, so the account rule cannot drift. */
    turnEnv = o.env || win32launch.childEnv(process.env, p.token, s.configDir, cliDir, runner, { restoredGit: win32launch.restoredLaunch(process.env, s.cwd) });   // #7593: per-turn agents too
    /* gemini/grok: the account's key (or none, for a Grok subscription), see win32keyed. */
    if (!o.env && runner === 'antigravity') turnEnv = require('./win32agy').turnEnv(turnEnv);
    else if (!o.env && runner === 'muse') turnEnv = require('./win32muse').turnEnv(turnEnv);   // kosmos#5953
    else if (!o.env && runner !== 'codex') turnEnv = win32keyed.turnEnv(runner, turnEnv, s.configDir || null);
    /* Idle until it is told something -- measured true of a streaming claude agent,
       and true here: nothing runs until a message arrives. Presence is stamped now
       (pid + id), which is what makes `win32codexlive` see this agent as up. */
    stream.started(supervisorPid, sessionId);
    onEvent(Object.assign({ action: 'started', sessionId }, p.tokenBecause ? { because: 'it has no reporting token: ' + p.tokenBecause } : {}));
    pruneEnded(sessionId);
    if (front) museStartup();
    /* kosmos#8348: the Codex edit hook (changed-by and the undo copy), the Windows half of what the Mac supervisor does
       at each launch. Only into a NAMED Codex home (s.configDir, the account Kosmos made); an agent on the person's
       default ~/.codex gets none, because that home is theirs. Set up after presence is stamped, and the first turn
       waits for it (bounded by the probe's 15 s) so its edits are recorded. Never fatal: a hook not set up costs the
       record, not the agent. */
    if (runner === 'codex' && s.configDir) {
      hookPending = true;
      Promise.resolve().then(() => installCodexHook(s.configDir))
        .catch((e) => ({ ok: false, because: 'it threw (' + ((e && e.code) || 'unknown') + ')' }))
        .then((r) => {
          if (r && r.ok) onEvent({ action: 'codex-hook-installed' });
          if (r && !r.ok && r.because) onEvent({ action: 'codex-hook-skipped', because: r.because });
        })
        .finally(() => { hookPending = false; pump(); });
    }
    /* #5948 step 4: messages an earlier run of this agent kept while it was held go first, in
       this new session, and at once (a retry): if it answers now they are delivered and the
       board's line is cleared; if not, the spell simply continues here. */
    if (keeps) {
      const k = kept.load(s.name);
      if (k && k.ok === false) {
        /* A file that could not be read and was not set aside may still hold an earlier run's
           messages: this run neither overwrites nor deletes it (its own holds stay in memory). */
        if (!k.aside) keptOff = true;
        say('kept-unreadable', k.because + (k.aside ? '' : '; this run will not keep messages across a restart'));
        /* The earlier run may have left the board's held line standing, and with the file unread nothing here knew to
           clear it: the board would hold this agent's messages and none would ever reach this run. A clear may be owed,
           so it is made; clearSeam writes only over a standing hold line, never over the agent's own report. */
        clearOwed = true;
        clearSeam();
        reloadKeptLater();
      }
      else if (k && k.parts.length && k.kind === DRAINING) {
        /* The earlier run's spell was over; these were still waiting their turn. Not a hold. */
        queue.unshift(...k.parts);
        draining = true;
        clearOwed = k.owed === true;
        say('kept-restored', k.parts.length + ' message' + (k.parts.length === 1 ? '' : 's') + ' still waiting their turn when it last stopped go first');
        if (clearOwed) clearSeam();
      }
      else if (k && k.parts.length) {
        queue.unshift(...k.parts);
        held = Object.hasOwn(HOLDS, k.kind) ? k.kind : 'signedOut';
        clearOwed = true;   // the earlier run's line may still stand on the board
        retryDue = true;
        say('kept-restored', k.parts.length + ' message' + (k.parts.length === 1 ? '' : 's') + ' kept while it was ' + HOLDS[held].words + ' go first');
      } else if (k && k.owed) {
        /* Nothing waits, but the earlier run stopped before its board line was cleared. */
        clearOwed = true;
        say('kept-restored', 'the earlier run stopped before the board was told it answers again, so it is told now');
        clearSeam();
      }
    }
    pump();
  }

  /* kosmos#9820, done-when 4: a restart alone never reads Idle over a refused conversation. As the Mac front's main():
     the refusal kept for the SAVED conversation (read without making one: a conversation set aside by "Start a new
     conversation" leaves no session file, and a new one is made by the first turn) is reported at once; one kept for
     another conversation, or for none, is old and forgotten. Never throws: a start-up report is not worth the agent. */
  /* kosmos#9820: say Idle when, and only when, the agent's standing report is one of the Muse front's two automatic
     blocks (selfreport.isMuseFrontBlock): the idle that ends it, as the Mac front's idle after any turn short of a
     failing run does. Returns true when it sent one. Never throws. */
  function idleOverMuseBlock() {
    try {
      let said = null;
      try { said = lastReport(); } catch { said = null; }
      if (!require('./selfreport').isMuseFrontBlock(said)) return false;
      Promise.resolve(reportIdle(turnEnv)).catch(() => {});
      return true;
    } catch { return false; }
  }

  function museStartup() {
    try {
      let id = '';
      try { id = fs.readFileSync(front.sessionFile(s.cwd), 'utf8').trim(); }
      catch (e) {
        // Review 2: only "no such file" is a conversation set aside; a passing lock (an antivirus scan) leaves the card and
        // the record alone, and the first turn's own report says what holds (musefront.refusedNow reads it the same way).
        if (!e || e.code !== 'ENOENT') return;
        id = '';
      }
      const refused = id ? front.readRefused(s.cwd, id) : null;
      if (!refused) {
        /* Review 1: and say Idle, as main() does (`report('idle')`): that idle is what ends a failing or refused block a
           restart left standing (selfreport TRANSIENT_PROVIDER_BLOCK: the Muse front's kinds end at an idle from a front
           that has just started). Without it "Start a new conversation" left the card blocked, still offering the button,
           over a conversation that works. Automatic, so it never overwrites a block or question the agent filed itself. */
        front.forgetRefused(s.cwd);
        /* Only when there is such a block to end (the agent's standing report is one of the Muse front's two automatic
           kinds): every other start stays exactly as it was (no report until the first turn), and an idle is never sent
           over anything else. */
        idleOverMuseBlock();
        return;
      }
      museFail.sealed = true;
      museFail.sealedWhy = refused;
      museFail.lastWhy = refused;
      museFail.inARow = MUSE_FAILING_AFTER;
      Promise.resolve(reportFailing(turnEnv, null, refused, 'sealed')).catch(() => {});
    } catch { /* the first turn's own report still says it */ }
  }

  /* kosmos#9820: one Muse turn's end, counted as the Mac front counts it (musefront.createFront, kosmos#9817 and its
     reviews). `r` is runMuseTurn's answer, or null for a turn that threw. Returns true when this turn's end was reported
     as failing (the caller then sends no idle and no held answer of its own: the failing report carries it). */
  function museTurnEnded(r, queueEmpty) {
    const ok = !!(r && r.ok);
    const stopped = !!(r && (r.stopped === true || r.personStopped === true));
    const why = !r ? 'Kosmos could not run Muse Code just now' : (typeof r.error === 'string' && r.error ? front.printable(r.error) : 'Muse Code did not finish the turn');
    if (ok) {
      /* Only a completed turn ends a failing run (review 1 of #9817): it forgets the kept refusal, whatever came between,
         so a later restart cannot offer to set a working conversation aside. Its idle clears the block (selfreport). */
      museFail.inARow = 0;
      // Review 3: always, as the Mac front's forget(): a record this run never read (a start-up that could not read the
      // saved conversation) must not outlive a turn that worked either.
      front.forgetRefused(s.cwd);
      museFail.sealed = false; museFail.lastWhy = null; museFail.sealedWhy = null;
      return false;
    }
    // A usage limit ends on its own and a person's stop is no failure (#9817 review 4): neither counts.
    if (!stopped && !(r && r.refused === 'quota')) museFail.inARow += 1;
    if (r && r.refused === 'sealed') {
      /* Meta refused the conversation for good: no second turn needed. The kind (and with it the page's offer) only
         when the refusal was kept, since the restart route sets a conversation aside only on that record. */
      if (front.keepRefused(s.cwd, r.sessionId, why) !== false) { museFail.sealed = true; museFail.sealedWhy = why; }
      museFail.inARow = Math.max(museFail.inARow, MUSE_FAILING_AFTER);
    }
    const failed = stopped ? null : why;
    if (failed) museFail.lastWhy = failed;
    if (!queueEmpty || museFail.inARow < MUSE_FAILING_AFTER) return false;
    // A failed turn, or a stop while the run is failing: never idle over it (#9817 reviews 2, 3). While the conversation
    // is refused, the card keeps Meta's reason, whatever the newest turn failed on (review 5).
    const final = dmAnswer; dmAnswer = null;
    const said = (museFail.sealed && museFail.sealedWhy) || failed || museFail.lastWhy || 'Muse Code did not finish the turn';
    try { Promise.resolve(reportFailing(turnEnv, final, said, museFail.sealed ? 'sealed' : undefined)).catch(() => {}); }
    catch { /* a report is never worth a turn */ }
    return true;
  }

  function pump() {
    /* A kept file read late, while a turn ran, is taken now that the turn has ended (reloadKeptLater). */
    if (pendingHold && !turning && running) {
      const kind = pendingHold;
      pendingHold = null;
      if (!held) {   // as the start does for a kept hold: a new spell of the file's kind, retried at once
        spell += 1;
        announced = false;
        seamWritten = false;
        strikes = 0;
        held = kind;
        clearOwed = true;
        retryDue = true;
      }
      persist();
    }
    /* A clear the timer deferred because a turn was running goes first, before any next turn (clearSeam holds turns). */
    if (clearDue && !turning && running) { clearDue = false; if (clearOwed && !held) { clearSeam(); return; } }
    if (turning || hookPending || !running || queue.length === 0) return;
    /* #5948: held (signed out or out of usage), the queue holds; only the retry timer (or a restart) runs a turn. */
    if (held && !retryDue) return;
    if (clearing) return;   // released by clearSeam when the clear settles
    retryDue = false;
    turning = true;
    const before = front ? queue.slice() : null;
    const batch = takeBatch(queue);   // everything pending, not just the oldest
    /* A usage limit can land MID-turn, after the agent already acted (a post, a reply, a file edit),
       and the retry may run in a fresh session that does not remember it. A sign-in failure cannot (the CLI fails
       before any model call), so only a retry out of an out-of-usage hold carries this note. */
    const msg = keeps && held === 'quota'
      ? 'Note from Kosmos: an earlier attempt at some of the messages below stopped when the usage limit ran out, and it may have '
        + 'done part of the work before it stopped. Check what was already done (posts, replies, files) before repeating anything.\n\n' + batch.text
      : batch.text;
    let putBack = true;   // #5948: until the turn's outcome is handled, a retry's batch is still owed
    inFlight = keeps && (held || draining) ? batch.parts : null;
    const wasRetry = keeps && Boolean(held);
    /* kosmos#5953 slice 4b: the DMs this turn answers, and when the newest of them arrived (the board compares that with
       the person's latest message, so an answer is never shown under a message it did not see). */
    let dmAt = null;
    let dmMixed = false;   // review 1 of 4b: the turn also answers someone else, so its words are not the DM's alone
    if (front) {
      const taken = before.slice(0, before.length - queue.length);
      for (const t of taken) {
        if (!front.answersTheDm(t)) continue;
        const l = dmArrived.get(t);
        const at = (l && l.shift()) || new Date().toISOString();
        if (l && !l.length) dmArrived.delete(t);
        if (!dmAt || Date.parse(at) > Date.parse(dmAt)) dmAt = at;
      }
      dmMixed = !!dmAt && taken.some((t) => !front.answersTheDm(t));
    }
    /* kosmos#5953 slice 4b, review 1: a held answer goes out once the queue is empty, whatever the last turn did (the
       Mac front sends its idle with it after any turn); a failed turn's own report (#5948) is not otherwise touched. */
    const sendHeld = () => {
      if (!dmAnswer || queue.length) return;
      const final = dmAnswer; dmAnswer = null;
      try { Promise.resolve(reportIdle(turnEnv, final)).catch(() => {}); } catch { /* a report is never worth a turn */ }
    };
    /* Busy the moment a turn starts, idle when it ends -- the same two transitions
       the claude stream produces, so the board reads a codex card exactly as a
       claude one. */
    stream.wrote();
    const turnAt = Date.now();   // #5949: an idle the agent's own hook reports after this belongs to this turn
    let museCounted = false;     // kosmos#9820 review 1: a turn is counted once, even if code after the count throws
    /* kosmos#8593: a Codex turn waits while the managed Codex is being swapped for a newer version (runners.waitForSwap,
       capped; past the cap it runs as before), so it never starts on a tree that is being taken away. */
    Promise.resolve(runner === 'codex' ? swapWait(binNow())
      /* kosmos#5953 slice 4: a Muse turn waits out an install of Kosmos's own Muse Code. The lock is found from the bin
         this agent runs when that is the managed copy (the Codex rule: two processes may spell one folder differently),
         else from the managed path this process sees (a stale or bare bin; a pinned copy is never installed over). */
      : runner === 'muse' ? swapWait(require('./runners').swapLockFor(binNow()) ? binNow() : require('./runners').museWin32Bin())
      /* kosmos#9933: before every Grok turn, the person's Claude plugins named as off in the work folder. Here, in the
         pre-turn chain, so the `!running` check below also covers a stop that lands while it runs (it can wait about
         6 s at most: up to 3 s for the work folder, then up to 3 s for the .claude folders, asked together). Best
         effort: it never rejects, and a failure costs the list, never the turn. */
      : runner === 'grok' && grokPluginsStep ? Promise.resolve().then(() => grokPluginsStep({ cwd: s.cwd || null, env: turnEnv })).catch(() => {})
      : true).then(() => (!running ? { ok: false, stopped: true } : runTurn({
      bin: binNow(),
      message: msg,
      sessionId: threadId || undefined,   // resume the codex thread for continuity
      model: s.model || undefined,
      autonomy: true,                     // an unattended agent must be able to act
      cwd: s.cwd,
      env: turnEnv,
      onSpawn: (c) => { turnChild = c; },
    }))).then((r) => {
      turnChild = null;
      museCounted = true;   // review 3: this turn has a result, so a throw below is never counted as a thrown turn
      if (!running) {
        turning = false;
        /* #5948: a retry that was answered just before the stop is delivered: keep only what
           is still waiting, so the next start does not send it a second time. (A FIRST turn that
           comes back held after the stop is not kept, like any turn a stop cuts off, before
           #5948 and since: only a spell already under way is on record.) */
        if (keeps && (held || draining) && r && r.ok && inFlight) {
          inFlight = null;
          if (!queue.length) { held = null; draining = false; }   // nothing left waiting; a clear owed stays on record
          persist(true);
        }
        return;
      }
      /* resetSession: a gemini/grok turn whose conversation cannot be resumed (a failed first
         turn, or one the CLI says is gone) starts the next turn fresh. codex never sets it. */
      if (r && r.resetSession) threadId = null;
      else if (r && r.sessionId) threadId = r.sessionId;
      stream.event({ type: 'result' });   // idle: reuses stateAfterEvent's mapping
      const kind = keeps ? holdOf(r) : null;
      if (kind) {
        putBack = false;
        inFlight = null;
        keepHeld(kind, batch.parts, r);
        turning = false;
        return;   // the queue holds until the retry
      }
      /* Any other outcome got past the sign-in and the limit, so a held spell is over. A turn
         that then fails for another reason is an ordinary failed turn, as for any message. */
      inFlight = null;
      /* A RETRY (these messages were kept, maybe across a restart) that fails for another reason,
         a network blip say, stays in the spell and is retried on the timer, up to RETRY_STRIKES
         failed retries in all, before it goes the way of any failed turn: one transient failure does not lose what the spell kept,
         and the board is not told it answers again when it did not. */
      if (wasRetry && !(r && r.ok) && strikes < RETRY_STRIKES - 1) {
        strikes += 1;
        putBack = false;
        queue.unshift(...batch.parts);
        persist();
        armRetry();
        say('turn-failed', ((r && r.error) || 'the ' + runner + ' turn produced no answer') + '; its kept messages are tried again at the next retry (' + strikes + ' of ' + (RETRY_STRIKES - 1) + ')');
        turning = false;
        return;
      }
      /* "Could not be delivered" only when THIS turn was the retry that failed; an ordinary turn failing while
         an earlier clear is still owed must not say that about messages the earlier retry delivered. */
      /* The last strike: these kept messages go the way of any failed turn, but not silently. They are written beside
         the kept file (setAside) and the log and the card's line say where, so the person can still find them. */
      let asideAs = null;
      if (wasRetry && !(r && r.ok)) {
        let a = null;
        try { a = typeof kept.setAside === 'function' ? kept.setAside(s.name, batch.parts) : null; } catch (e) { a = { ok: false, because: String((e && e.code) || 'unknown') }; }
        if (a && a.ok) asideAs = a.file;
        say('kept-undelivered', batch.parts.length + ' kept message' + (batch.parts.length === 1 ? '' : 's') + ' could not be delivered after '
          + RETRY_STRIKES + ' tries' + (asideAs ? '; they were set aside as ' + asideAs : (a && a.because ? '; ' + a.because : '')));
      }
      if (keeps && (held || clearOwed)) endSpell(wasRetry && !(r && r.ok), asideAs);
      else if (draining) { draining = queue.length > 0; persist(); }
      if (r && r.ok) onEvent({ action: 'turn', sessionId });
      else onEvent({ action: 'turn-failed', sessionId, because: (r && r.error) || 'the ' + runner + ' turn produced no answer' });
      turning = false;
      /* kosmos#5953 slice 4b: a DM turn's answer (a later DM turn replaces it; a failed one leaves none). */
      /* Review 1: only a turn that answered DMs alone carries its words as the answer. A batch that also held a room post
         carries none (a room post's answer belongs to the room, never under the person's DM; the Mac front never batches
         the person's messages with others), and drops any older one, which that DM has now been answered after. */
      /* (The Mac front also drops an answer while a newer DM waits. Here every later DM turn sets or clears it itself, a
         failed, thrown or mixed one included, so that drop could never change what is sent: review 1 of 4b.) */
      if (dmAt) {
        const said = r && r.ok && !dmMixed && typeof r.response === 'string' ? r.response.trim() : '';
        dmAnswer = said ? { text: front.finalCopy(said), startedAt: dmAt } : null;
      }
      /* 🛑 #5949: SAY IDLE WHEN THE WORK IS DONE. Codex has no turn-end hook at all, and on Josh's machine the
         Gemini, Grok and Antigravity bridges' own turn-end idle did not land either (2026-10-12), so the automatic
         "working" from the turn's start stayed the last word and five minutes later the card read "Can't tell". The
         supervisor knows the turn ended, so it says so. Sent only on a NORMAL end with nothing queued behind it (a
         failed turn says its own thing, #5948; a queued message starts the next turn now), AUTOMATIC (refused over a
         standing blocked or needs_you, exactly as Claude's is), and not when the agent's own hook already said idle
         during this turn, so its last words stay on its card. */
      /* kosmos#9820: a Muse agent's failing run is reported as failing (blocked), not idle; it then carries the held answer. */
      const museFailing = front ? museTurnEnded(r, queue.length === 0) : false;
      if (museFailing) { /* reported above */ }
      else if (r && r.ok && queue.length === 0) {
        try {
          let said = null;
          try { said = lastReport(); } catch { said = null; }
          const saidIdle = Boolean(said && said.found === true && said.state === 'idle' && Date.parse(said.at || '') >= turnAt);
          /* kosmos#5953 slice 4b: an answer owed to the DM is sent even after the agent's own idle: losing it is the
             defect this carries it for (a Muse agent has no turn-end hook of its own, so that case is rare). */
          const final = dmAnswer; dmAnswer = null;
          if (!saidIdle || final) Promise.resolve(final ? reportIdle(turnEnv, final) : reportIdle(turnEnv)).catch(() => {});
        } catch { /* a report is never worth a turn */ }
      }
      /* kosmos#9820 review 2: a Muse turn that ended short of a failing run, with nothing queued and no answer held (a
         held one goes out on sendHeld's idle, which ends the block too), ends a Muse block left standing: a completed turn
         whose own idle was held back by a queued message, then one failure or a stop, would otherwise leave the card
         blocked, still offering a button the board then refuses. */
      else if (!(front && queue.length === 0 && !dmAnswer && idleOverMuseBlock())) sendHeld();   // review 1 of 4b: a failed last turn still lets a held answer out
      pump();
    }).catch((e) => {
      turnChild = null;
      stream.event({ type: 'result' });
      onEvent({ action: 'turn-failed', sessionId, because: 'the ' + runner + ' turn threw (' + ((e && e.code) || 'unknown') + ')' });
      turning = false;
      if (dmAt) dmAnswer = null;   // review 1 of 4b: a DM turn that threw answered nothing, and an older answer is not this DM's
      /* #5948: a RETRY that threw is still held as far as we know: its batch goes back
         and waits for the next retry, rather than being lost to a throw. */
      inFlight = null;
      if (keeps && held && putBack) { queue.unshift(...batch.parts); armRetry(); return; }
      if (keeps && draining) { draining = queue.length > 0; persist(); }   // an ordinary failed turn: off the record
      if (running) {
        // kosmos#9820: a Muse turn that threw is a failed turn too (counted once: not again when the throw came after
        // this turn's end had already been counted above).
        const reported = front && !museCounted && museTurnEnded(null, queue.length === 0);
        if (!reported && !(front && queue.length === 0 && !dmAnswer && idleOverMuseBlock())) sendHeld();
        pump();
      }
    });
  }

  /**
   * Deliver one message. Enqueues it and reports it ACCEPTED -- the turn runs
   * asynchronously and its own side effects (the agent shelling out to `kosmos`)
   * are how it answers, exactly as a claude turn's are. Never throws.
   */
  handle.send = function send(text, done) {
    const answer = (r) => { if (typeof done === 'function') { try { done(r); } catch { /* the caller's problem */ } } return r; };
    if (!running || !sessionId) {
      return answer({ ok: false, because: 'it is not running just now, so we did not hand it the message' });
    }
    /* kosmos#9236, as win32supervisor.js's send: a supervisor whose task was ended can hold the channel for a moment,
       and a message queued here would start a turn for an agent that is going away. Nothing was queued: a definite no. */
    let alive = true;
    try { alive = mayStart() !== false; } catch { alive = true; }
    if (!alive) return answer({ ok: false, because: 'its task was ended, so we did not hand it the message' });
    /* A hold can last until a daily reset, and the board does not hold for a usage limit, so without a cap
       every message would pile up here (memory and the kept file). Past MAX_KEPT, a definite no the sender sees. */
    if (keeps && (held || pendingHold || draining) && queue.length + (inFlight ? inFlight.length : 0) >= MAX_KEPT) {
      return answer({ ok: false, because: 'it has ' + MAX_KEPT + ' messages waiting until it can answer again, so it did not take more' });
    }
    queue.push(String(text));
    if (front && front.answersTheDm(String(text))) {   // kosmos#5953 slice 4b
      const l = dmArrived.get(String(text)) || []; l.push(new Date().toISOString()); dmArrived.set(String(text), l);
    }
    /* #5948: held, it waits with the kept batch (and is saved with it); it does not run. A hold taken from a late read
       whose switch waits for the running turn (pendingHold) is kept the same way (#9626 review). */
    if (keeps && (held || pendingHold || draining)) {
      persist();
      /* Kept only in memory, a stop would lose it while the board counts it delivered. A definite no instead:
         the board refuses it back to its sender, who knows it did not arrive (messages.js finish). */
      if (keptOff || !keptSaved) {
        queue.pop();
        persist();
        return answer({ ok: false, because: (held || pendingHold ? 'it is waiting to answer again' : 'it still has messages waiting their turn')
          + ' and we could not keep the message on this computer, so we did not hand it over' });
      }
    }
    pump();
    return answer({ ok: true });
  };

  handle.stop = function stop() {
    running = false;
    /* #5948: a pending retry ends with the run; the kept messages stay in their file for the
       next start of this agent (startOnce). */
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (reloadTimer) { clearTimeout(reloadTimer); reloadTimer = null; }
    /* A rewrite still owed (the last one failed) is tried once more now, not dropped: left as it was, the file could still
       list messages already delivered, and the next start would send them again. */
    if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; persist(true); }
    const waiting = (inFlight || []).length + queue.length;
    if (keeps && (held || pendingHold || draining) && waiting) {
      const n = waiting + ' message' + (waiting === 1 ? '' : 's');
      const why = held || pendingHold ? 'kept while ' + HOLDS[held || pendingHold].words : 'kept from its last hold';
      if (!keptOff && keptSaved) say('kept-for-next-start', n + ' ' + why + ' wait for its next start');
      else say('kept-lost', n + ' ' + why + ' were held in memory only (the kept file could not be '
        + (keptOff ? 'read' : 'saved') + '), so they are not delivered');
    }
    /* Kill an in-flight turn's whole tree so a stopped agent is not still running a
       `codex exec` (and its `kosmos` children) after the supervisor has left. */
    if (turnChild && typeof turnChild.kill === 'function') { try { turnChild.kill(); } catch { /* going anyway */ } }
    turnChild = null;
    /* Retire this run's token, as the claude death handler does: one token per run,
       and a stop is the end of the run. */
    if (instance) {
      let retired;
      try { retired = retireRun(s.name, instance); }
      catch (e) { retired = { ok: false, because: 'we could not retire its token (' + ((e && e.code) || 'unknown') + ')' }; }
      if (retired && retired.ok === false) onEvent({ action: 'token-not-retired', because: retired.because });
      instance = null;
    }
    /* Clear the state/presence so the board stops seeing it as up. */
    stream.stopped();
  };

  handle.current = () => turnChild;
  startOnce();
  return handle;
}

module.exports = { superviseCodexStreaming, installCodexHookFor, codexVersionOf, NO_STREAM, keptStoreAt, HOLDS, SIGNED_OUT_ON, RATE_LIMIT_ON, RETRY_MS, QUOTA_RETRY_MS, RETRY_STRIKES, MAX_KEPT, forgetKept };
