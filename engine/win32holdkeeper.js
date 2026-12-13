'use strict';
/**
 * The hold keeper for a Windows per-turn agent (kosmos#9561): what a Gemini or Grok agent does with its messages while
 * its account is signed out or out of usage (#5948). It lived as about fifteen flags in `win32codexsup.js`'s closure,
 * touched from pump, send, stop, two timers and the board-write queue; here it is one object the supervisor calls into.
 *
 * STATES (`state()`):
 *   held      a spell is under way (the last turn failed on the sign-in or the limit): the queue holds and only the
 *             retry runs a turn. Also a kept hold read late, waiting for the running turn to end (pendingHold); it
 *             holds the queue from that turn's end (beforePump), and a turn is always running while it waits.
 *   clearing  a recovery clear is on its way to the board. No turn starts until it settles.
 *   draining  the spell is over, and messages it kept are still waiting their turn (still on record in the kept file).
 *   released  none of these.
 * A clear can still be on its way when a new spell begins, so `clearing` and `held` can both hold; `state()` says
 * `held` first.
 *
 * TRANSITIONS: the supervisor's call sites, one each.
 *   restore()                  at start: the kept file an earlier run left
 *   beforePump()               a late hold's switch, or a deferred clear; true when it started a clear (pump returns)
 *   mayRun()                   whether the next turn may start (consumes a due retry)
 *   beginTurn(parts)           a turn is starting with these messages
 *   turnHeld(kind, parts, r)   it failed on the sign-in or the limit
 *   landed()                   the turn has a result: its messages are no longer in flight
 *   retryFailed(parts, r, wasRetry, before)
 *                              a retry failed for another reason, with strikes left (true when it was kept)
 *   setAsideLast(parts)        the last strike: the messages are written beside the kept file
 *   turnPassed(failed, aside)  any other outcome (ends a spell, or moves a drain on)
 *   turnThrew(parts, putBack)  the turn threw (true when a held batch went back)
 *   answeredAfterStop(r)       a retry answered just before the stop
 *   full() / keepSent()        send's cap, and keeping a message sent while held
 *   stop()                     the run is over
 */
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
        file (keptStoreAt, in win32codexsup.js), so a supervisor that is stopped and started again hands it to the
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
   but it is left out on purpose (`keeps`, set by win32codexsup.js): #5948 is the keyed runners, and agy has its own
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
/* The kept file's kind for messages a spell kept that are still waiting their turn after it ended
   (a backlog bigger than one turn). Not a HOLDS key: a restart runs them as ordinary turns. */
const DRAINING = 'draining';
/* Which hold a turn's result asks for, or null. A result is never both (win32keyed rules quota first). */
function holdOf(r) {
  if (r && r.signedOut) return 'signedOut';
  if (r && r.quota) return 'quota';
  return null;
}

/* The board's held lines, either reason. */
const HOLD_ONS = Object.freeze(Object.values(HOLDS).map((h) => h.on));
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

/**
 * deps: name, runner, keeps (gemini/grok; false: nothing is ever held, kept or reported), kept (the store), board (the reporter),
 * queue (the supervisor's own array: the keeper puts messages back on it and takes them off it), say(action, because),
 * isRunning(), isTurning(), pump(); and for tests retryMs (one interval for both reasons), setTimeout/clearTimeout.
 */
/* The states are a description for logs and tests; pump and send decide through mayRun, full and keepSent. */
function createHoldKeeper(deps) {
  const d = deps || {};
  const name = d.name;
  const runner = d.runner;
  const keeps = Boolean(d.keeps);
  const kept = d.kept;
  const board = d.board;
  const queue = d.queue;
  const say = d.say;
  const running = () => d.isRunning();
  const turning = () => d.isTurning();
  const pump = () => d.pump();
  const setT = d.setTimeout || setTimeout;
  const clearT = d.clearTimeout || clearTimeout;
  /* `tag` names the timer for a test's fake setTimeout; a real setTimeout is never given it. */
  const later = (fn, ms, tag) => { const t = d.setTimeout ? setT(fn, ms, tag) : setT(fn, ms); if (t && typeof t.unref === 'function') t.unref(); return t; };
  /* A test seam overrides both intervals; otherwise each reason has its own (HOLDS). */
  const retryMsFor = (kind) => (Number.isFinite(d.retryMs) && d.retryMs > 0 ? d.retryMs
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
  let persistTimer = null;
  let reloadTimer = null;
  let pendingHold = null;    // a kept hold taken while a turn ran: its switch waits for the turn's end (takeKeptNow)
  /* kosmos#9561 (round 8 of #5948, item 2): how many messages a late read put at the FRONT of the queue while the
     running turn ran. They are older than that turn's batch, so a batch that goes back (held, a strike, a retry that
     threw) goes in AFTER them, never ahead. Reset when the turn ends. */
  let olderAhead = 0;

  function inOrder(fn) {
    reports = reports.then(fn).catch((e) => say('report-failed', 'it threw (' + ((e && e.code) || (e && e.message) || 'unknown') + ')'));
    return reports;
  }
  const verdictWhy = (v) => (v && (v.because || v.error)) || (v && v.status ? 'the board answered ' + v.status : 'no answer');

  /* A batch going back on the queue: after any older messages a late read put in front during this turn. */
  function putBack(parts) {
    queue.splice(Math.min(olderAhead, queue.length), 0, ...parts);
    olderAhead = 0;
  }

  /* A new held spell of `kind`, as the start does for a kept hold, retried at once. kosmos#9561 (round 8, item 1): a
     retry timer still armed from before (a failed start-up clear, say) is cancelled, as a new spell in keepHeld does:
     the spell's own retry is due now, and a turn that comes back held arms its own at the spell's interval. */
  function beginKeptSpell(kind) {
    spell += 1;
    announced = false;
    seamWritten = false;
    strikes = 0;
    held = kind;
    clearOwed = true;
    retryDue = true;
    if (retryTimer) { clearT(retryTimer); retryTimer = null; }
  }
  const keptKind = (k) => (Object.hasOwn(HOLDS, k) ? k : 'signedOut');

  /* Write what a next start would need: the messages still waiting while held (a retry's own
     messages are off the queue while it runs, and still not delivered), and whether a board line
     is still owed a clear. Nothing of either: no file.
     After stop() the file belongs to the NEXT run of this agent, which may already have written
     it: a late write from this one could delete that run's kept messages. Only the turn-result
     branch that settles a retry answered just before the stop writes after it (`afterStop`). */
  function persist(afterStop) {
    if (keptOff || (!running() && !afterStop)) return;
    /* Oldest first: what a late read put at the front during this turn, then the turn's own messages, then the rest
       (kosmos#9561 item 2; with nothing read late this is the in-flight batch then the queue, as before). */
    const parts = held || pendingHold || draining ? queue.slice(0, olderAhead).concat(inFlight || [], queue.slice(olderAhead)) : [];
    if (!parts.length && !clearOwed) {
      const c = kept.clear(name);
      if (c && c.ok === false) { say('kept-not-cleared', c.because); persistLater(); }
      return;
    }
    const r = kept.save(name, parts, held || pendingHold || (draining ? DRAINING : null), clearOwed);
    keptSaved = !(r && r.ok === false);
    if (!keptSaved) { say('kept-not-saved', r.because); persistLater(); }
  }
  /* A write that failed (antivirus or the indexer holding the file, EBUSY/EPERM) is tried again on the
     timer. Left as it was, a file still listing DELIVERED messages under a hold would hand them to the next start, which
     would send them again. Ends with the run (stop). */
  function persistLater() {
    if (persistTimer || !running()) return;
    persistTimer = later(() => { persistTimer = null; if (running()) persist(); }, retryMsFor(null), 'persist');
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
  function reloadKeptLater() {
    if (reloadTimer || !running() || !keptOff) return;
    reloadTimer = later(() => {
      reloadTimer = null;
      if (!running() || !keptOff) return;
      let k;
      try { k = kept.load(name); } catch (e) { k = { ok: false, because: 'it threw (' + ((e && e.code) || 'unknown') + ')' }; }
      if (k && k.ok === false && !k.aside) { reloadKeptLater(); return; }
      if (turning()) { takeKeptNow(k); return; }
      applyKept(k);
    }, retryMsFor(null), 'reload');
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
      olderAhead += k.parts.length;
      if (k.kind === DRAINING) {
        if (!held) draining = true;
        if (k.owed && !clearOwed) clearOwed = true;   // made when the turn ends (endSpell), never under it
      } else pendingHold = keptKind(k.kind);
      say('kept-restored', plural(k.parts.length, 'message') + ' kept by an earlier run could be read now and go first');
    } else if (k && k.aside) say('kept-unreadable', k.because);
    persist();
  }

  function applyKept(k) {
    keptOff = false;
    if (k && k.ok && k.parts.length) {
      queue.unshift(...k.parts);
      if (k.kind === DRAINING) {
        if (!held) draining = true;
        if (k.owed && !clearOwed) { clearOwed = true; if (!held && !turning()) clearSeam(); }
      } else if (!held) beginKeptSpell(keptKind(k.kind));
      say('kept-restored', plural(k.parts.length, 'message') + ' kept by an earlier run could be read now and go first');
    } else if (k && k.aside) say('kept-unreadable', k.because);
    persist();
    pump();
  }

  function armRetry() {
    if (retryTimer || !running()) return;
    retryTimer = later(() => {
      retryTimer = null;
      if (!running()) return;
      /* A retry declined only because a clear is on its way stays due: the clear's end pumps. */
      if (held) { retryDue = true; pump(); if (!turning() && !clearing) retryDue = false; }
      /* A clear the board did not take is tried again too: until it lands the board holds
         this agent's messages, and nothing else would ever send it. */
      /* Never while a turn runs: its own report (a needs_you, say) could land between the clear's read and its write and
         be overwritten. The turn's end runs it (pump). */
      if (!held && clearOwed) { if (turning()) clearDue = true; else clearSeam(); }
    }, retryMsFor(held), 'retry');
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
    if (seamWritten || seamPending || !held || boardRefuses || !running()) return;
    seamPending = true;
    const mine = spell;
    const hold = HOLDS[held];
    const because = heldBecause || hold.fallback(runner);
    inOrder(async () => {
      if (!running()) { seamPending = false; return; }   // nothing starts after stop()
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
    if (clearPending || boardRefuses || !running()) return false;
    clearPending = true;
    clearing = true;   // no turn starts until this settles (released in its finally)
    /* A new spell can start while this clear is on its way to the board (the next turn fails
       again within a second). Its own blocked line then follows this idle, and the clear owed
       for IT must survive, so this clear only settles the spell it was made for. */
    const mine = spell;
    inOrder(async () => {
      try {
        if (!running()) return;   // nothing starts after stop(); the owed clear is on record for the next start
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
          if (running()) { pump(); if (held && !turning()) armRetry(); }   // a hold that began meanwhile keeps its retry
        }
        /* Still owed (a newer spell that has since ended, or a refusal): try again on the timer. */
        if (clearOwed && !held) armRetry();
      }
    });
  }

  /* Steps 1-3: the turn failed on the sign-in or the usage limit (`kind`, a HOLDS key). */
  function keepHeld(kind, parts, r) {
    putBack(parts);
    /* A different reason (signed back in, but now out of usage) is a new spell with its own line. */
    if (held !== kind) {
      spell += 1;
      announced = false;
      seamWritten = false;
      strikes = 0;
      /* A timer armed for the previous state (a refused clear, or the other reason) has that
         state's interval; this spell retries on its own. */
      if (retryTimer) { clearT(retryTimer); retryTimer = null; }
    }
    held = kind;
    heldBecause = (r && r.because) || null;
    retryDue = false;   // a retry that fired during a turn is used up: the next turn waits for the timer
    persist();
    if (!announced) {
      announced = true;
      say(HOLDS[kind].event, 'kept ' + plural(queue.length, 'message') + ' to send once it answers again: '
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
    if (retryTimer) { clearT(retryTimer); retryTimer = null; }
    /* A big backlog can outlast the retry that ended the spell (a turn takes at most win32codexsup.js's BATCH_CHARS):
       what is still waiting stays on record until it has had its turn. */
    if (wasHeld || draining) draining = queue.length > 0;   // only a spell that just ended starts a drain
    strikes = 0;
    persist();
    if (clearOwed) clearSeam(failedTurn, asideAs);
  }

  /* ── The transitions the supervisor calls ── */

  /* #5948 step 4: messages an earlier run of this agent kept while it was held go first, in
     this new session, and at once (a retry): if it answers now they are delivered and the
     board's line is cleared; if not, the spell simply continues here. */
  function restore() {
    if (!keeps) return;
    const k = kept.load(name);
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
    } else if (k && k.parts.length && k.kind === DRAINING) {
      /* The earlier run's spell was over; these were still waiting their turn. Not a hold. */
      queue.unshift(...k.parts);
      draining = true;
      clearOwed = k.owed === true;
      say('kept-restored', plural(k.parts.length, 'message') + ' still waiting their turn when it last stopped go first');
      if (clearOwed) clearSeam();
    } else if (k && k.parts.length) {
      queue.unshift(...k.parts);
      held = keptKind(k.kind);
      clearOwed = true;   // the earlier run's line may still stand on the board
      retryDue = true;
      say('kept-restored', plural(k.parts.length, 'message') + ' kept while it was ' + HOLDS[held].words + ' go first');
    } else if (k && k.owed) {
      /* Nothing waits, but the earlier run stopped before its board line was cleared. */
      clearOwed = true;
      say('kept-restored', 'the earlier run stopped before the board was told it answers again, so it is told now');
      clearSeam();
    }
  }

  /* The start of pump. A kept file read late, while a turn ran, is switched on now that the turn has ended
     (reloadKeptLater). A clear the timer deferred because a turn was running goes before any next turn (clearSeam
     holds turns): true when it started one, and pump goes no further. */
  function beforePump() {
    if (pendingHold && !turning() && running()) {
      const kind = pendingHold;
      pendingHold = null;
      if (!held) beginKeptSpell(kind);
      persist();
    }
    if (clearDue && !turning() && running()) { clearDue = false; if (clearOwed && !held) { clearSeam(); return true; } }
    return false;
  }

  /* Held (signed out or out of usage), the queue holds; only the retry timer (or a restart) runs a turn. While a
     recovery clear is on its way no turn starts (clearSeam pumps when it settles). True uses up a due retry. */
  function mayRun() {
    if (held && !retryDue) return false;
    if (clearing) return false;
    retryDue = false;
    return true;
  }

  /* A turn is starting with these messages. A retry's (or a drain's) are still kept until it is answered.
     `quota`: a usage limit can land mid-turn after the agent already acted, so the supervisor adds a note to a retry
     out of an out-of-usage hold. */
  function beginTurn(parts) {
    olderAhead = 0;
    const quota = keeps && held === 'quota';
    inFlight = keeps && (held || draining) ? parts : null;
    return { wasRetry: keeps && Boolean(held), quota };
  }

  /* The turn has a result: its messages are no longer in flight (they are put back, set aside or delivered next). */
  function landed() { inFlight = null; }

  function turnHeld(kind, parts, r) {
    inFlight = null;
    keepHeld(kind, parts, r);
  }

  /* A RETRY (these messages were kept, maybe across a restart) that fails for another reason,
     a network blip say, stays in the spell and is retried on the timer, up to RETRY_STRIKES
     failed retries in all, before it goes the way of any failed turn: one transient failure does not lose what the spell kept,
     and the board is not told it answers again when it did not. True when it was kept for the next retry.
     `before` runs first, before anything is put back or said: the supervisor marks the batch as no longer its own to
     put back, so a throw from `say` below cannot make its catch put the batch back a second time (review 1). */
  function retryFailed(parts, r, wasRetry, before) {
    if (!(wasRetry && !(r && r.ok) && strikes < RETRY_STRIKES - 1)) return false;
    if (typeof before === 'function') before();
    strikes += 1;
    putBack(parts);
    persist();
    armRetry();
    say('turn-failed', ((r && r.error) || 'the ' + runner + ' turn produced no answer') + '; its kept messages are tried again at the next retry (' + strikes + ' of ' + (RETRY_STRIKES - 1) + ')');
    return true;
  }

  /* The last strike: these kept messages go the way of any failed turn, but not silently. They are written beside
     the kept file (setAside) and the log and the card's line say where, so the person can still find them. */
  function setAsideLast(parts) {
    let a = null;
    try { a = typeof kept.setAside === 'function' ? kept.setAside(name, parts) : null; } catch (e) { a = { ok: false, because: String((e && e.code) || 'unknown') }; }
    const asideAs = a && a.ok ? a.file : null;
    say('kept-undelivered', plural(parts.length, 'kept message') + ' could not be delivered after '
      + RETRY_STRIKES + ' tries' + (asideAs ? '; they were set aside as ' + asideAs : (a && a.because ? '; ' + a.because : '')));
    return asideAs;
  }

  /* Any other outcome got past the sign-in and the limit, so a held spell is over. "Could not be delivered" only when
     THIS turn was the retry that failed (failedRetry); an ordinary turn failing while an earlier clear is still owed
     must not say that about messages the earlier retry delivered. */
  function turnPassed(failedRetry, asideAs) {
    olderAhead = 0;
    if (keeps && (held || clearOwed)) endSpell(failedRetry, asideAs);
    else if (draining) { draining = queue.length > 0; persist(); }
  }

  /* #5948: a RETRY that threw is still held as far as we know: its batch goes back and waits for the next retry,
     rather than being lost to a throw. True when it went back. */
  function turnThrew(parts, mayPutBack) {
    inFlight = null;
    if (keeps && held && mayPutBack) { putBack(parts); armRetry(); return true; }
    olderAhead = 0;
    if (keeps && draining) { draining = queue.length > 0; persist(); }   // an ordinary failed turn: off the record
    return false;
  }

  /* A retry that was answered just before the stop is delivered: keep only what is still waiting, so the next start
     does not send it a second time. (A FIRST turn that comes back held after the stop is not kept, like any turn a
     stop cuts off, before #5948 and since: only a spell already under way is on record.) */
  function answeredAfterStop(r) {
    if (keeps && (held || draining) && r && r.ok && inFlight) {
      inFlight = null;
      olderAhead = 0;
      if (!queue.length) { held = null; draining = false; }   // nothing left waiting; a clear owed stays on record
      persist(true);
    }
  }

  /* A hold can last until a daily reset, and the board does not hold for a usage limit, so without a cap
     every message would pile up here (memory and the kept file). Past MAX_KEPT, a definite no the sender sees.
     kosmos#9561 (round 8, item 3), kept on purpose: the cap refuses NEW sends only. Messages a late read brings back
     were accepted by an earlier run and nobody would see them refused, so a joined read may go past the cap. */
  function full() {
    if (keeps && (held || pendingHold || draining) && queue.length + (inFlight ? inFlight.length : 0) >= MAX_KEPT) {
      return 'it has ' + MAX_KEPT + ' messages waiting until it can answer again, so it did not take more';
    }
    return null;
  }

  /* #5948: held, a message just queued waits with the kept batch (and is saved with it); it does not run. A hold taken
     from a late read whose switch waits for the running turn (pendingHold) is kept the same way (#9626 review).
     Kept only in memory, a stop would lose it while the board counts it delivered. A definite no instead: the board
     refuses it back to its sender, who knows it did not arrive (messages.js finish). The refusal, or null. */
  function keepSent() {
    if (!(keeps && (held || pendingHold || draining))) return null;
    persist();
    if (keptOff || !keptSaved) {
      queue.pop();
      persist();
      return (held || pendingHold ? 'it is waiting to answer again' : 'it still has messages waiting their turn')
        + ' and we could not keep the message on this computer, so we did not hand it over';
    }
    return null;
  }

  /* The run is over (the supervisor has already stopped running). A pending retry ends with the run; the kept
     messages stay in their file for the next start of this agent. A rewrite still owed (the last one failed) is tried
     once more now, not dropped: left as it was, the file could still list messages already delivered, and the next
     start would send them again. */
  function stop() {
    if (retryTimer) { clearT(retryTimer); retryTimer = null; }
    if (reloadTimer) { clearT(reloadTimer); reloadTimer = null; }
    if (persistTimer) { clearT(persistTimer); persistTimer = null; persist(true); }
    const waiting = (inFlight || []).length + queue.length;
    if (keeps && (held || pendingHold || draining) && waiting) {
      const n = plural(waiting, 'message');
      const why = held || pendingHold ? 'kept while ' + HOLDS[held || pendingHold].words : 'kept from its last hold';
      if (!keptOff && keptSaved) say('kept-for-next-start', n + ' ' + why + ' wait for its next start');
      else say('kept-lost', n + ' ' + why + ' were held in memory only (the kept file could not be '
        + (keptOff ? 'read' : 'saved') + '), so they are not delivered');
    }
  }

  function state() {
    if (held || pendingHold) return 'held';
    if (clearing) return 'clearing';
    if (draining) return 'draining';
    return 'released';
  }

  /* A test seam: the keeper's state as plain values (nothing in the supervisor reads it). */
  function snapshot() {
    return { state: state(), held, pendingHold, draining, clearing, clearOwed, strikes, spell, olderAhead,
      inFlight: inFlight ? inFlight.slice() : null, retryArmed: Boolean(retryTimer), keptOff, keptSaved };
  }

  return { restore, beforePump, mayRun, beginTurn, landed, turnHeld, retryFailed, setAsideLast, turnPassed, turnThrew,
    answeredAfterStop, full, keepSent, stop, state, snapshot };
}

module.exports = { createHoldKeeper, holdOf, HOLDS, HOLD_ONS, SIGNED_OUT_ON, RATE_LIMIT_ON, RETRY_MS, QUOTA_RETRY_MS,
  RETRY_STRIKES, MAX_KEPT, DRAINING };
