'use strict';

/*
 * #3226: a one-time reminder to an agent that has not answered its FIRST message.
 *
 * THE DEFECT. About 1 in 10 brand-new agents read the person's first message, write the answer
 * (even the exact `kosmos reply "..."` command) as text, and never run it, so the person sees
 * nothing. The card's probe had turn 1 answering 7 of 8 and turn 2 answering 8 of 8 in the SAME
 * session, and 62 of 71 first turns across 2026-09-17: the fault is concentrated on first contact.
 * The forcing fix (auto-relay the turn, or fail an unsent turn) lives in Claude Code, out of reach.
 * The page's `dmOwesLine` ("Nothing back yet.") does NOT cover this case: it gates on
 * messages.owesReply, which a person's DM never touches (measured 2026-09-28, see the plan).
 *
 * WHAT IT DOES. One message typed into the agent's session through chat.deliver, the board's own
 * typing path (the same way engine/connlost-heal.js recovers a network-wedged agent), telling it
 * to answer with `kosmos reply`. It turns the lost first turn into a second turn, which the probe
 * says is answered.
 *
 * WHEN. Only when all hold (see plan):
 *  - the card reads idle, so nothing is typed over work in progress;
 *  - it is not a switched-off swarm (#4354: its pane refuses the text, and each refusal spends a try);
 *  - its Direct Message thread with the person (chat DIRECT, keyed by sessionName) holds NO row
 *    from the agent at all: a true first contact, never a later turn (Kosmos's daily-limit notice,
 *    written in its name, counts only while it stands: chat.noticeStands);
 *  - the thread's latest row is the PERSON's own message (no `from`), not a numbered-menu answer,
 *    and the board PLACED it in the pane (`delivery.state`), so the text "the person you work for
 *    sent you a message" is true of it;
 *  - that message is at least MIN_QUIET_MS old;
 *  - the book holds no earlier nudge for this session, and fewer than MAX_TRIES tries that
 *    reached nothing. ONE nudge per session per board run, ever;
 *  - the agent has not declared another channel it answers the person on (kosmos#5805 part 2,
 *    `kosmos reply-channel`): an answer there is out of Kosmos's sight.
 *
 * 🛑 WHY THE DIRECT THREAD AND NOT messages.owesReply. The first build keyed on owesReply, and
 * it could not see the case it was written for: the message log holds only agent-to-agent
 * `kosmos msg` rows and room posts. The person's DM is stored in the chat DIRECT thread
 * (server.js, the DM route's chat.appendMessage(chat.DIRECT, ...)), and the agent's
 * `kosmos reply` lands in the same thread (keepAgentReply). So owesReply read `clear` for a
 * person's unanswered first DM, and read `owes` with lastSentAt null for an agent that had
 * answered its person many times but not a colleague: it never fired when it should and would
 * have fired, with false words, when it should not.
 *
 * The planner is PURE and every side effect is injected (the thread reader defaults to the real
 * chat store), so tests drive it without touching a real agent. Nothing here runs by itself:
 * server.js calls it behind the live-execution gate.
 */

const MIN_QUIET_MS = 60 * 1000;
/* Tries that reached nothing (COULD_NOT, or a throw) before this session is left alone for the
   board run. connlost-heal caps its retries the same way; a pane that refuses three times in
   three minutes is not going to be helped by a fourth. */
const MAX_TRIES = 3;
/* #4784: this reminder carries no message text, so it names the verb that reads it back (kosmos inbox).
   Taught bare, like the operator envelope's own "to answer, run: kosmos reply"
   (messages.js operatorDirect), so the reminder names the command the agent was already shown. */
const NUDGE_TEXT = 'Kosmos here, a one-time reminder: the person you work for sent you a message and '
  + 'nothing has reached them yet. Writing an answer here does not send it. To answer them, run: '
  + 'kosmos reply "<your answer>". If their message did not reach you, read it with: kosmos inbox. '
  /* kosmos#5805 part 2: the agent in the report was told to answer elsewhere and had no way to learn the opt-out;
     this reminder is the moment it is needed, and it says what the command is not for. */
  + 'Only if your instructions say to answer them somewhere else: answer there, then run kosmos reply-channel "<where>" '
  + '(it stops this reminder for good, so never run it just to quiet it)';
/* kosmos#8864: the same reminder when the unanswered line was sent automatically for the person (chat row
   `automatic: true`): this module's rule is that its words are true of the row, and "the person sent you a message"
   is not true of a line they did not type. Only the first sentence differs. */
const NUDGE_TEXT_AUTOMATIC = NUDGE_TEXT.replace('the person you work for sent you a message and ',
  'a line was sent to you automatically for the person you work for, and ');

/* Has this session's one nudge been spent? A book entry with a nudge time, however it went. */
function nudged(entry) {
  return !!(entry && entry.nudgedAt != null);
}

/* Has this session run out of tries that reached nothing? */
function spent(entry) {
  return !!(entry && Number.isInteger(entry.tries) && entry.tries >= MAX_TRIES);
}

/* The real store: the agent's Direct Message thread with the person. Lazy, so requiring this
   module never loads chat.js. Throws what readThread throws (UNREADABLE, UNPARSEABLE, BAD_THREAD);
   the sweep reads a throw as unknown and does nothing. */
function directThread(session) {
  const chat = require('./chat');
  return chat.readThread(chat.DIRECT, session);
}

/* #4354: the agent's pause from its real profile (swarm.pauseOf). Lazy like directThread. */
function pauseNow(session) {
  return require('./swarm').pauseOf(require('./store').readProfile(session));
}

/*
 * What a DIRECT thread says about first contact. thread is readThread's result ({ messages }) for
 * the agent's sessionName (the key the DM route and keepAgentReply both file under).
 * Returns { state: 'owes' | 'clear' | 'unknown', heardAt, because }.
 *
 * pause is swarm.pauseOf's answer for the agent ({ paused, pausedSince }); absent means running.
 *
 * Who a row is from: a non-empty string `from` is the agent (keepAgentReply writes from: who);
 * an absent or null `from` is the person (readThread's own contract, and chat.dmUnreadAll counts
 * the same way). ANY string `from` counts as the agent, not only its own sessionName: a row we
 * cannot place is never read as "the agent has said nothing", because that is the direction that
 * types false words into a pane. Kosmos's own rows (kind 'kosmos' or 'question') are derived per
 * poll and not stored, but are skipped here too in case one ever is.
 */
function firstContact(thread, pause) {
  if (!thread || !Array.isArray(thread.messages)) return { state: 'unknown', heardAt: null, because: 'the conversation could not be read' };
  /* #4354: Kosmos's daily-limit notice (`kosmos: true`, written in the agent's name) is not the agent answering.
     It counts only while it stands (chat.noticeStands, the rule dmOwes uses): paused now, and written in this
     pause. Once the agent runs again it is ignored, so an unanswered first message is nudged. (The sweep itself
     skips a paused swarm before calling this.) */
  const stands = (m) => require('./chat').noticeStands(m, pause);
  const rows = thread.messages.filter((m) => m && typeof m === 'object' && m.kind !== 'kosmos' && m.kind !== 'question'
    && !(m.kosmos === true && !stands(m)));
  if (rows.some((m) => typeof m.from === 'string' && m.from)) return { state: 'clear', heardAt: null, because: 'has answered the person before; first contact only' };
  const last = rows[rows.length - 1];
  if (!last) return { state: 'clear', heardAt: null, because: 'the person has not written to it' };
  /* A numbered-menu answer (the DM route stores the typed digit in `wire`) is the person answering
     the agent's own question, not a message the nudge's words can describe. */
  if (last.wire != null) return { state: 'clear', heardAt: null, because: 'the latest row is a menu answer, not a message' };
  if (!last.delivery || last.delivery.state !== 'placed') return { state: 'clear', heardAt: null, because: 'the person\'s latest message did not reach the pane' };
  // kosmos#8864: whether that row was sent automatically for the person (the wake hello, a script's line), so the
  // reminder's words stay true of it.
  return { state: 'owes', heardAt: typeof last.at === 'string' ? last.at : null, because: null, ...(last.automatic === true ? { automatic: true } : {}) };
}

/*
 * One agent's decision. card is its roster card, fc is firstContact of its DIRECT thread,
 * entry is its book entry (or undefined), now is epoch ms.
 * Returns { act: 'none' | 'wait' | 'nudge', because }.
 */
function plan(card, fc, entry, now) {
  if (nudged(entry)) return { act: 'none', because: 'already reminded once' };
  if (spent(entry)) return { act: 'none', gaveUp: true, because: 'gave up after ' + MAX_TRIES + ' tries that reached nothing' };   // #5154 slice B: gaveUp lets the sweep surface this on the board
  if (!card || card.state !== 'idle') return { act: 'none', because: 'not idle' };
  /* #5949: a remembered idle (held through a failed look) is not evidence it is idle now; typing into the pane waits a
     few seconds for a fresh look, as the Assigner and the limit release do. */
  if (require('./status').stateIsRemembered(card)) return { act: 'none', because: 'its idle is remembered, not a fresh look' };
  if (!fc || fc.state !== 'owes') return { act: 'none', because: (fc && fc.because) || 'owes no first reply' };
  const heard = typeof fc.heardAt === 'string' ? Date.parse(fc.heardAt) : NaN;
  if (!Number.isFinite(heard) || !Number.isFinite(now)) return { act: 'none', because: 'no readable time for the person\'s message' };
  if (now - heard < MIN_QUIET_MS) return { act: 'wait', because: 'the person\'s message is under a minute old' };
  return { act: 'nudge', because: 'idle, the person\'s first message reached it a minute ago, and it has never answered them' };
}

/*
 * One sweep. o = { roster, book (Map session -> entry), now, deliver: (session, text, roster) =>
 * result, DELIVERY, log, thread?, paused?, replyChannel? }. paused is (session) => swarm.pauseOf's answer and defaults to
 * the real profile (pauseNow); replyChannel is (session) => the declared channel or null (kosmos#5805 part 2) and
 * defaults to the real profile too (replychannel.forAgent). thread is (session) => readThread result and defaults to the
 * real DIRECT store (directThread); tests inject one only for the planner-shaped cases.
 * Returns { results }. Never throws.
 *
 * The book records a nudge when the delivery PLACED it, and also when it is UNCONFIRMED: by the
 * DELIVERY contract that means the text may have reached the pane, and sending it again may
 * duplicate it. COULD_NOT (nothing reached the pane) or a throw records only a try, and the next
 * sweep tries again, up to MAX_TRIES; then the session is left alone for the board run. Entries are
 * never pruned: one per session per board run is the whole budget.
 */
function sweepOnce(o) {
  const results = [];
  try {
    if (!o || !Array.isArray(o.roster)) return { results, skipped: 'roster unreadable' };
    const book = o.book instanceof Map ? o.book : new Map();
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const read = typeof o.thread === 'function' ? o.thread : directThread;
    const pauseFor = typeof o.paused === 'function' ? o.paused : pauseNow;
    const channelFor = typeof o.replyChannel === 'function' ? o.replyChannel : (s) => require('./replychannel').forAgent(s);
    const log = typeof o.log === 'function' ? o.log : null;
    const say = (r) => { if (log) { try { log(r); } catch { /* never breaks a sweep */ } } };
    // #5154 slice B: the give-up SIGNAL to the board (ownbounds), SEPARATE from `say`/`log`. Fires every sweep
    // the agent is given up (keeps the board's staleness clock fresh); writes no stdout. Optional: unset in tests.
    const bound = typeof o.bound === 'function' ? o.bound : null;
    // #5154 slice B: the RECOVERY signal. A spent book entry is NEVER deleted on its own, so if the agent
    // answers its first message by another route (a reply-channel, out of Kosmos's sight) the entry stays spent
    // forever. Without this, `bound` would fire every sweep on a healthy idle agent that no longer owes a reply.
    const cleared = typeof o.cleared === 'function' ? o.cleared : null;
    for (const card of o.roster) {
      const session = card && card.sessionName;
      if (!session) continue;
      const entry = book.get(session);
      // The cheap conjuncts first, so a thread file is read only for an idle agent still in budget. Split from
      // the original single `continue` so the give-up case can be surfaced -- the control flow is identical
      // (each arm still continues); only the #5154-B say is new.
      if (nudged(entry)) continue;                        // already reminded once: not a give-up
      if (spent(entry)) {
        // #5154 slice B: gave up reminding this agent. But the give-up is REAL only while the agent STILL owes
        // its first reply: the book entry is not deleted when the obligation resolves, so an agent that answered
        // by another route stays spent. So read firstContact here (the same owes-check the nudge path uses) and
        // raise via `bound` ONLY while it still owes. If it no longer owes, the give-up is resolved -- clear the
        // episode (`cleared`) and DROP the stale entry so the sweep stops re-raising it. Only while idle; a
        // non-idle agent's give-up is mooted on the board (isMoot). `bound` writes no stdout (unlike `say`).
        if (card.state === 'idle') {
          let pzS = null;
          try { pzS = pauseFor(session); } catch { pzS = null; }
          if (pzS && pzS.paused === true) {
            // #4354: a switched-off swarm -- the normal path leaves it alone. Neither raise nor clear: it may
            // come back owing, so do not drop the episode; the STALE_MS backstop covers a persistent pause.
          } else {
            let declaredS = null;
            try { declaredS = channelFor(session); } catch { declaredS = null; }
            if (declaredS) {
              // #5805: the agent answers its person on a declared reply-channel, out of Kosmos's sight -- the
              // normal path never nudges it, so a give-up is moot. Resolve it: clear and drop the stale entry.
              book.delete(session);
              if (cleared) { try { cleared(session); } catch { /* best-effort */ } }
            } else {
              let fcS = null;
              try { fcS = firstContact(read(session), pzS); } catch { fcS = null; }
              if (fcS && fcS.state === 'owes') {
                if (bound) { try { bound(session, 'gave up after ' + MAX_TRIES + ' tries that reached nothing'); } catch { /* best-effort */ } }
              } else if (fcS && fcS.state === 'clear') {
                // DEFINITELY no longer owes: resolved -- clear the episode and drop the stale spent entry. Only on
                // a definite 'clear': an INDETERMINATE read (fcS null = the thread read threw, or 'unknown' =
                // unreadable) must NEITHER raise nor clear -- clearing on uncertainty would drop a possibly-real
                // give-up AND re-arm the nudge (breaking "one nudge ever"). The indeterminate case leaves the
                // entry and relies on the STALE_MS backstop, matching isMoot's refusal to moot on 'unknown'.
                book.delete(session);
                if (cleared) { try { cleared(session); } catch { /* best-effort */ } }
              }
            }
          }
        }
        continue;
      }
      if (card.state !== 'idle' || require('./status').stateIsRemembered(card)) continue;   // #5949: a remembered idle is not a fresh look
      /* #4354: a switched-off swarm is left alone before anything is read or tried: its pane refuses the text, and
         each refusal would spend one of MAX_TRIES, leaving it never nudged once it runs again. */
      let pz = null;
      try { pz = pauseFor(session); } catch { pz = null; }
      if (pz && pz.paused === true) continue;
      let fc = null;
      try { fc = firstContact(read(session), pz); } catch { fc = null; }
      const p = plan(card, fc, entry, now);
      if (p.act !== 'nudge') continue;
      /* kosmos#9810 round 7: this book is in memory, the later reminder's is kept, so after a board restart a reminder
         already sent about these messages by the later one is not followed by this "one-time" one. */
      const lb = o.laterBook instanceof Map ? o.laterBook.get(session) : null;
      // Round 8: only an entry about these messages (its newest is at or after the person's message this one is about).
      if (lb && Number.isFinite(lb.lastAt) && fc && typeof fc.heardAt === 'string' && Date.parse(lb.forAt) >= Date.parse(fc.heardAt)) { book.set(session, { ...(entry || {}), nudgedAt: lb.lastAt, tries: 0 }); continue; }
      /* kosmos#5805 part 2: an agent that declared where it answers the person (kosmos reply-channel) may have answered
         there, out of Kosmos's sight, so "nothing has reached them yet" would be a guess. It is never nudged. Read only
         once a nudge is due, so a sweep does not read every profile. Only the channel last logged is booked (never a
         nudge or a try), so an agent that clears its channel is reminded of a first message still unanswered on the
         next sweep, as one that never declared is. The first skip per channel is logged, so a person asking why an
         agent was never reminded finds the answer in the log. */
      let declared = null;
      try { declared = channelFor(session); } catch { declared = null; }
      if (declared) {
        if (!entry || entry.declaredSaid !== declared) {
          book.set(session, { ...(entry || {}), declaredSaid: declared });
          say({ name: card.name || session, session, act: 'declared', delivered: false, delivery: null, because: 'it answers its person on ' + declared + ' (kosmos reply-channel), out of Kosmos\'s sight' });
        }
        continue;
      }
      const display = card.name || session;
      let state = null;
      let held = false;
      let heldBy = null;   // #4588 ask 3: which hold, so the log does not say "quota" for the Gemini limit
      try { const r = o.deliver(session, (fc && fc.automatic) ? NUDGE_TEXT_AUTOMATIC : NUDGE_TEXT, o.roster); state = r && r.state; held = Boolean(r && r.held === true); heldBy = r && (r.heldFor === 'signin' ? 'signin' : r.heldBy); }
      catch (err) { state = 'threw: ' + String((err && err.message) || err); }
      /* #4588 PR B: held (the shared Google quota, the Gemini cap, #5743 an answer awaited on its screen, or #5805 a usage limit), nothing typed: no try is spent, so the nudge still comes after the reset. */
      if (held) { results.push({ session, name: display, act: heldBy === 'input' ? 'input-held' : heldBy === 'menu' ? 'menu-held' : heldBy === 'signin' ? 'signin-held' : heldBy === 'limit' ? 'limit-held' : heldBy === 'busy' ? 'busy-held' : heldBy === 'unread' ? 'unread-held' : 'quota-held', delivered: false, delivery: state, because: p.because + (heldBy === 'input' ? '; held while its input box holds text not yet sent (#6249)' : heldBy === 'cap' ? '; held by a working-at-once limit you set' : heldBy === 'menu' ? '; held while it waits for an answer on its screen' : heldBy === 'signin' ? '; held while it is signed out (#5948)' : heldBy === 'limit' ? '; held while it is out of usage (#5805)' : heldBy === 'busy' ? '; held: it was no longer idle at the send (kosmos#9486)' : heldBy === 'unread' ? '; held: the board could not be read at the send (kosmos#9486)' : '; held on the shared Google quota') }); continue; }
      const D = o.DELIVERY || {};
      const delivered = D.PLACED != null && state === D.PLACED;
      const mayHaveReached = delivered || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
      const tries = ((entry && Number.isInteger(entry.tries)) ? entry.tries : 0) + 1;
      book.set(session, { nudgedAt: mayHaveReached ? now : null, tries, delivery: state });
      /* kosmos#9810 round 6: a first-contact reminder that may have reached the pane spends the later reminder's slot for
         the same messages (an agent that never replied, the person writing again), as the Prompter's nudge does. */
      if (mayHaveReached && o.laterBook instanceof Map) {
        try {
          const lo = laterOwed(read(session), pz, session);
          // Round 7: never for weeks-old messages, which the later reminder would then put back on its schedule.
          const g = lo && lo.state === 'owes' ? laterGate(o.laterBook, session, lo, now) : null;
          if (g && (g.entry || now - Date.parse(g.key) <= LATER_STALE_MS)) { laterSpend(o.laterBook, session, lo, now); if (typeof o.persist === 'function') o.persist(); }
        } catch { /* best-effort */ }
      }
      const because = (!mayHaveReached && tries >= MAX_TRIES) ? p.because + '; nothing reached the pane in ' + tries + ' tries, so this session is left alone' : p.because;
      results.push({ session, name: display, act: 'nudge', delivered, delivery: state, because });
      // A pane that refuses the text (say a paused swarm) is logged on the first try and when given up on.
      if (mayHaveReached || tries === 1 || tries >= MAX_TRIES) say({ name: display, session, act: 'nudge', delivered, delivery: state, because });
    }
  } catch { /* never throws: a sweep is best-effort */ }
  return { results };
}

/*
 * kosmos#9810: an agent that HAS answered its person before, and whose person wrote again since. The first-contact
 * reminder above clears for good once the agent has any row in the thread (firstContact: "first contact only"), so an
 * agent with weeks of history whose answers to later messages were written in its session and never sent was reminded
 * of nothing, on any version (the feedback report on #9810). This is the same reminder for a later message, with what
 * the first one lacks: the waiting message's first line and its age, and repeats on a widening schedule until a
 * `kosmos reply` is newer than it (then the thread no longer owes, and it stops by itself).
 *
 * The person's own words are typed back to their own agent: one line, cut to LATER_WORDS_CAP, through agentnudge's
 * plainWords (no quote, no control character), and marked as theirs. kosmos inbox prints the same words to the agent.
 */
const LATER_WORDS_CAP = 160;
/* When the next reminder about one waiting message is due: the first LATER_SCHEDULE_MS[0] after the message, then each
   later step after the previous reminder; past the end, every last step (once a day). */
const LATER_SCHEDULE_MS = [10 * 60 * 1000, 60 * 60 * 1000, 4 * 60 * 60 * 1000, 24 * 60 * 60 * 1000];
/* A try that reached nothing is tried again this much later; after MAX_TRIES in a row the slot is counted as spent. */
const LATER_RETRY_MS = 5 * 60 * 1000;
/* Round 1: at most this many reminders about one waiting message: the first 10 minutes after it, then each 1 hour, 4 hours
   and a day after the reminder before (so about 10 minutes, 1 h 10, 5 h 10 and 29 h after the message). A new
   message from the person starts the count again. Without a cap a person's "thanks" was a reminder a day for ever. */
const LATER_MAX = 4;
/* Round 2: a waiting set whose newest message is older than this starts no reminders (one already started runs on). Without
   it, the first sweep after this shipped reminded every agent of weeks-old chatter, four times each. */
const LATER_STALE_MS = 2 * 24 * 60 * 60 * 1000;
/* Book entries untouched this long are dropped when the book is read (an agent removed, or one that answers elsewhere). */
const LATER_BOOK_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/* What the DIRECT thread owes: { state: 'owes' | 'clear' | 'unknown', heardAt (the oldest waiting message, quoted),
   keyAt (the newest, which the schedule runs from, so a new message starts it again), words, count, because }.
   Round 1 of the review: "owes" is chat.dmOwes, the rule `kosmos reply --status` and the page's "Nothing back yet." use
   (by time, and only this agent's own rows count as its reply), so the reminder and the status can never disagree.
   An agent that has never replied is the first-contact reminder's. Lines Kosmos sent automatically for the person (a
   restart's hello, #8864) are not waited on here: this reminder repeats, and it must not teach an agent to answer them. */
/* Round 2: the ONE owes rule for this reminder and `kosmos reply --status`: chat.dmOwes over the thread with the rows that
   are not the person's own words left out (a line Kosmos sent automatically for them, a Kosmos notice, a question card),
   so the status never says "Not sent" about a line the person never wrote, and the two cannot disagree. */
function personOwes(rows, agent, pause) {
  if (!Array.isArray(rows)) return require('./chat').dmOwes(null, agent, pause);
  // Round 6: and Kosmos's own notice written in the agent's name (kosmos: true, a daily limit) is never its reply.
  const theirs = rows.filter((m) => !(m && typeof m === 'object' && (m.kosmos === true || ((m.from === undefined || m.from === null)
    && (m.automatic === true || m.kind === 'kosmos' || m.kind === 'question')))));
  return require('./chat').dmOwes(theirs, agent, pause);
}

/* kosmos#11036: whether the person answered the answer buttons (`kosmos reply --option`) on this agent's newest reply that
   carried them, and with which. That is the reply the page and the phone draw the buttons on (dmOpenOptionsAt), and they
   go once the person writes after it. A tap is sent as the person's own message in the button's words, with no mark of
   its own, so the person's first message after that reply is the answer: its words equal to one button's (spaces at the
   ends aside) is that button, any other words are an answer in their own words. A typed copy of a button's words reads
   as that button; it is the same answer. null when no reply of the agent's carried buttons (the status reads as before
   then), and also when the conversation cannot be read. The person's rows: their own words with a readable time, never an
   automatic line, a Kosmos notice or any row with a kind (the page's rule), in any delivery state. */
function optionAnswer(rows, agent) {
  if (!Array.isArray(rows) || typeof agent !== 'string' || !agent) return null;
  const ms = (m) => (m && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)) ? Date.parse(m.at) : null);
  let ask = null;
  for (const [i, m] of rows.entries()) {
    if (!m || typeof m !== 'object' || m.from !== agent || m.kosmos === true || m.kind || !Array.isArray(m.options)) continue;
    const offered = m.options.filter((o) => typeof o === 'string' && o.trim());
    if (!offered.length || ms(m) === null) continue;
    if (!ask || ms(m) >= ask.t) ask = { t: ms(m), i, at: m.at, offered };
  }
  if (!ask) return null;
  // Review 1: any row with a kind is not the person's (the page's rule), and a row stored after the reply in the same
  // millisecond is after it, as the page reads it.
  const person = rows.map((m, i) => ({ m, i })).filter(({ m, i }) => m && typeof m === 'object' && (m.from === undefined || m.from === null)
    && m.kosmos !== true && m.automatic !== true && !m.kind && typeof m.text === 'string' && ms(m) !== null && (ms(m) > ask.t || (ms(m) === ask.t && i > ask.i)))
    .sort((x, y) => ms(x.m) - ms(y.m) || x.i - y.i).map((x) => x.m);
  if (!person.length) return { askedAt: ask.at, offered: ask.offered, state: 'waiting', chose: null, answeredAt: null, reached: null };
  const first = person[0];
  /* Review 1: a tap of a button like "1" while a question menu is open in the agent's pane answers that menu, and the row
     keeps the menu item's words as its text and the tap in `wire`, so `wire` is matched too. */
  const hit = ask.offered.find((o) => o.trim() === first.text.trim() || (typeof first.wire === 'string' && o.trim() === first.wire.trim()));
  /* Review 1: an answer that did not reach the agent's session is still their answer, and is said so, since the rest of
     the status counts only what reached it. Review 2: true only when placed, false only when it could not be placed,
     null (Kosmos cannot tell) for anything else, such as unconfirmed. */
  const D = require('./chat').DELIVERY;
  const dst = first.delivery && typeof first.delivery === 'object' ? first.delivery.state : null;
  const reached = dst === D.PLACED ? true : dst === D.COULD_NOT ? false : null;
  return { askedAt: ask.at, offered: ask.offered, state: hit !== undefined ? 'chose' : 'own_words', chose: hit !== undefined ? hit : null, answeredAt: first.at, reached };
}

function laterOwed(thread, pause, agent) {
  if (!thread || !Array.isArray(thread.messages)) return { state: 'unknown', heardAt: null, because: 'the conversation could not be read' };
  const chat = require('./chat');
  const d = personOwes(thread.messages, agent, pause);
  if (d.state === 'unknown') return { state: 'unknown', heardAt: null, because: d.because };
  if (d.state !== 'owes') return { state: 'clear', heardAt: null, because: 'nothing from the person is newer than its last reply' };
  /* Round 5: an agent that has never replied is reminded of its FIRST message by the first-contact reminder (once a board
     run); the messages after that first one are this reminder's, so an agent that never manages to reply is not left
     with one reminder in all. */
  let after;
  if (d.lastSentAt) after = Date.parse(d.lastSentAt);
  else {
    const firstAt = thread.messages
      .filter((m) => m && typeof m === 'object' && (m.from === undefined || m.from === null) && m.automatic !== true
        && m.kind !== 'kosmos' && m.kind !== 'question' && !(typeof m.wire === 'string' && m.wire)
        && m.delivery && m.delivery.state === chat.DELIVERY.PLACED && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)))
      .map((m) => Date.parse(m.at)).sort((x, y) => x - y)[0];
    if (!Number.isFinite(firstAt)) return { state: 'clear', heardAt: null, because: 'nothing from the person to remind of' };
    after = firstAt;   // the first message itself is the first-contact reminder's
  }
  const t = (m) => Date.parse(m.at);
  const waiting = thread.messages
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m && typeof m === 'object' && (m.from === undefined || m.from === null) && m.kind !== 'kosmos' && m.kind !== 'question'
      && !(typeof m.wire === 'string' && m.wire) && m.automatic !== true && m.delivery && m.delivery.state === chat.DELIVERY.PLACED
      && typeof m.at === 'string' && Number.isFinite(t(m)) && t(m) > after)
    .sort((x, y) => t(x.m) - t(y.m) || x.i - y.i)
    .map((x) => x.m);
  if (!waiting.length) return { state: 'clear', heardAt: null, because: 'only lines Kosmos sent automatically are newer than its last reply' };
  const first = waiting[0];
  return { state: 'owes', heardAt: first.at, keyAt: waiting[waiting.length - 1].at, words: require('./agentnudge').plainWords(first.text, LATER_WORDS_CAP),
    count: waiting.length, because: null, ...(d.lastSentAt ? {} : { neverReplied: true }) };
}

/* The one "does this agent owe a reply we may remind it of" read, for both the later reminder and the Prompter's nudge
   (round 1: the nudge missed the reply-channel skip and the first-reply brake). null when it must not be said. */
function owedNow(session, o = {}) {
  const env = o.env || process.env;
  if (env.AGENT_WORKFORCE_FIRSTREPLY_NUDGE_OFF === '1' || env.AGENT_WORKFORCE_OWED_REPLY_NUDGE_OFF === '1') return null;
  let declared = null;
  try { declared = (typeof o.replyChannel === 'function' ? o.replyChannel : (x) => require('./replychannel').forAgent(x))(session); }
  catch { return null; }   // unknown where it answers: say nothing rather than something false
  if (declared) return null;
  let pz = null;
  try { pz = (typeof o.paused === 'function' ? o.paused : pauseNow)(session); } catch { pz = null; }
  if (pz && pz.paused === true) return null;
  try { return laterOwed((typeof o.thread === 'function' ? o.thread : directThread)(session), pz, session); } catch { return null; }
}

/* The reminder book survives a board restart (every update), as replynudge.js's record does; in memory only, every
   waiting message was reminded again on the first sweep after each update (round 1). An unreadable file starts empty. */
function laterBookFile() { return require('path').join(require('./store').ROOT, 'owed-reply-book.json'); }
function loadLaterBook(file = laterBookFile()) {
  const book = new Map();
  try {
    const j = JSON.parse(require('fs').readFileSync(file, 'utf8'));
    if (j && typeof j.book === 'object' && j.book && !Array.isArray(j.book)) {
      const cut = Date.now() - LATER_BOOK_KEEP_MS;
      for (const [k, v] of Object.entries(j.book)) {
        if (!(v && typeof v === 'object' && typeof v.forAt === 'string')) continue;
        const latest = Math.max(...[v.lastAt, v.retryAt, Date.parse(v.forAt)].filter(Number.isFinite));
        if (!Number.isFinite(latest) || latest < cut) continue;   // round 3: a retry-only entry carries no lastAt; round 8: no readable time at all
        book.set(k, v);
      }
    }
  } catch { /* none yet, or unreadable: start empty */ }
  return book;
}
function saveLaterBook(book, file = laterBookFile()) {
  try {
    require('fs').mkdirSync(require('path').dirname(file), { recursive: true });
    require('./store').saveFlushed(file, JSON.stringify({ book: Object.fromEntries(book) }));
    return true;
  } catch { return false; }
}

/* "12 minutes", "3 hours", "2 days": how long a message has waited, rounded down, never under a minute. */
function ageWords(ms) {
  const m = Math.max(1, Math.floor(ms / 60000));
  if (m < 120) return m + (m === 1 ? ' minute' : ' minutes');
  const h = Math.floor(m / 60);
  if (h < 48) return h + ' hours';
  return Math.floor(h / 24) + ' days';
}

function laterText(lo, now) {
  const age = ageWords(now - Date.parse(lo.heardAt));
  const more = lo.count > 1 ? ' (and ' + (lo.count - 1) + (lo.count === 2 ? ' more message' : ' more messages') + ' after it)' : '';
  const opening = 'Kosmos here, a reminder: the person you work for wrote to you ' + age + ' ago, and nothing you have sent since has reached them. Their message begins: "';
  return opening + (lo.words || '(no text)') + '"' + more + '. Writing an answer here does not send it. To answer them, run: '
    + 'kosmos reply "<your answer>". To read what is waiting: kosmos inbox --unanswered. To see whether a reply reached them: kosmos reply --status. '
    + 'If you cannot do what they ask yet, answer them saying so. '
    + 'Only if your instructions say to answer them somewhere else: answer there, then run kosmos reply-channel "<where>" '
    + '(it stops these reminders for good, so never run it just to quiet them)';
}

/* When the next reminder about the waiting message is due, from its book entry (or none yet). */
function laterDue(lo, entry) {
  const heard = Date.parse(lo.keyAt || lo.heardAt);
  const k = entry && Number.isInteger(entry.count) ? entry.count : 0;
  if (k >= LATER_MAX) return Infinity;   // round 1: the cap; a new message (a new keyAt) starts a fresh entry
  if (entry && Number.isFinite(entry.retryAt)) return entry.retryAt;
  if (k === 0 || !entry || !Number.isFinite(entry.lastAt)) return heard + LATER_SCHEDULE_MS[0];
  return entry.lastAt + LATER_SCHEDULE_MS[Math.min(k, LATER_SCHEDULE_MS.length - 1)];
}

/* Round 3: THE one "is a reminder about this waiting set due now" gate, for this sweep and the Prompter's owed line alike,
   so the nudge obeys the staleness bound, the cap and the schedule (it used to carry the line for any owed reply, and its
   spend put weeks-old chatter back on the schedule). Returns { due, entry, key }. */
function laterGate(book, session, lo, now) {
  const key = lo.keyAt || lo.heardAt;
  const prior = book instanceof Map ? book.get(session) : null;
  const entry = prior && prior.forAt === key ? prior : null;   // a newer message from the person starts afresh
  if (!entry && now - Date.parse(key) > LATER_STALE_MS) return { due: false, entry, key };   // old chatter starts nothing
  return { due: now >= laterDue(lo, entry), entry, key };
}

/* kosmos#9810 piece 3: the line the Prompter's idle nudge carries when the same agent also owes its person a reply, so
   a stalled agent with open work gets one message rather than the nudge and this reminder side by side. Sending it
   spends this reminder's slot (laterSpend), as a delivered reminder does. */
function laterLine(lo, now) {
  const age = ageWords(now - Date.parse(lo.heardAt));
  // Round 4: it counts as one of the reminders, so it quotes the message as they do.
  return '. Also, the person you work for wrote to you ' + age + ' ago ("' + (lo.words || '(no text)') + '") and nothing you have sent since has reached them: writing an answer here does not send it, so run kosmos reply "<your answer>" (what is waiting: kosmos inbox --unanswered).';
}
function laterSpend(book, session, lo, now) {
  if (!(book instanceof Map) || !session || !lo || lo.state !== 'owes') return;
  const prior = book.get(session);
  const key = lo.keyAt || lo.heardAt;
  const count = prior && prior.forAt === key && Number.isInteger(prior.count) ? prior.count : 0;
  book.set(session, { forAt: key, count: count + 1, lastAt: now, tries: 0 });
}

/*
 * One sweep of the later-message reminder. o is sweepOnce's, with laterBook (Map session -> { forAt, count, lastAt,
 * tries, retryAt }) in place of book. Returns { results }. Never throws.
 */
function sweepLater(o) {
  const results = [];
  let changed = false;   // the book changed, so it is saved once after the sweep
  try {
    if (!o || !Array.isArray(o.roster)) return { results, skipped: 'roster unreadable' };
    const book = o.laterBook instanceof Map ? o.laterBook : new Map();
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const read = typeof o.thread === 'function' ? o.thread : directThread;
    const pauseFor = typeof o.paused === 'function' ? o.paused : pauseNow;
    const channelFor = typeof o.replyChannel === 'function' ? o.replyChannel : (s) => require('./replychannel').forAgent(s);
    const say = (r) => { if (typeof o.log === 'function') { try { o.log(r); } catch { /* never breaks a sweep */ } } };
    for (const card of o.roster) {
      try {   // round 8: one card that throws never stops the sweep for the cards after it (sweepOnce's shape)
      const session = card && card.sessionName;
      if (!session) continue;
      if (card.state !== 'idle' || require('./status').stateIsRemembered(card)) continue;
      // One read for this and the Prompter's nudge (owedNow): paused, a declared reply channel (kosmos#5805, it answers
      // elsewhere, out of Kosmos's sight) or an unknown one give null, and nothing is said.
      const lo = owedNow(session, { env: o.env || process.env, paused: pauseFor, replyChannel: channelFor, thread: read });
      if (!lo || lo.state !== 'owes') { if (lo && lo.state === 'clear' && book.delete(session)) changed = true; continue; }
      const { due, entry, key } = laterGate(book, session, lo, now);
      if (!due) continue;
      /* Round 6: while the first-contact reminder is still to come for this agent, it goes first (its delivery spends this
         slot), so the two are never typed for the same messages in one tick. */
      const fb = o.book instanceof Map ? o.book.get(session) : null;
      {
        let fc = null;
        try { fc = firstContact(read(session), null); } catch { fc = null; }
        const fp = plan(card, fc, fb, now).act;   // round 7: the first-contact sweep's own decision, so a case it never sends is not waited on
        if (fp === 'nudge' || fp === 'wait') continue;
      }
      const display = card.name || session;
      let state = null; let held = false; let heldBy = null;
      try { const r = o.deliver(session, laterText(lo, now), o.roster); state = r && r.state; held = Boolean(r && r.held === true); heldBy = r && r.heldBy; }
      catch (err) { state = 'threw: ' + String((err && err.message) || err); }
      if (held) { results.push({ session, name: display, act: 'remind-held', delivered: false, delivery: state, because: heldBy === 'busy' ? 'held: it was no longer idle at the send (kosmos#9486), nothing typed' : heldBy === 'unread' ? 'held: the board could not be read at the send (kosmos#9486), nothing typed' : 'held, nothing typed' }); continue; }
      const D = o.DELIVERY || {};
      const delivered = D.PLACED != null && state === D.PLACED;
      const mayHaveReached = delivered || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
      const base = { forAt: key, count: entry ? entry.count || 0 : 0, lastAt: entry ? entry.lastAt : undefined };
      const firstTry = !(entry && Number.isInteger(entry.tries) && entry.tries > 0);
      let next;
      if (mayHaveReached) next = { forAt: key, count: base.count + 1, lastAt: now, tries: 0 };
      else {
        const tries = (entry && Number.isInteger(entry.tries) ? entry.tries : 0) + 1;
        next = tries >= MAX_TRIES ? { forAt: key, count: base.count + 1, lastAt: now, tries: 0 }   // the slot is spent; the next one comes on schedule
          : { ...base, tries, retryAt: now + LATER_RETRY_MS };
      }
      book.set(session, next);
      changed = true;
      const because = 'its person wrote ' + ageWords(now - Date.parse(lo.heardAt)) + ' ago and nothing it sent since has reached them (reminder ' + next.count + ')';
      results.push({ session, name: display, act: 'remind', delivered, delivery: state, because });
      // Logged as sweepOnce logs (round 1): when it may have reached the pane, on a slot's first try, and when a slot is given up.
      if (mayHaveReached || firstTry || next.tries === 0) say({ name: display, session, act: 'remind', delivered, delivery: state, because });
      } catch (err) {
        let session = null;
        try { session = card && card.sessionName; } catch { session = null; }
        results.push({ session, act: 'error', because: String((err && err.message) || err) });   // reads nothing else off the card that threw
      }
    }
  } catch { /* never throws: a sweep is best-effort */ }
  if (changed && typeof o.persist === 'function') { try { o.persist(); } catch { /* best-effort */ } }
  return { results };
}

/* THE one "does the nudge run" rule: live execution allowed and the operator brake off. */
function nudgeEnabled(allowed, env) {
  return allowed === true && (env || process.env).AGENT_WORKFORCE_FIRSTREPLY_NUDGE_OFF !== '1';
}

/* The server's per-tick wrapper, separate so its gating is testable. deps = { allowed, env, paused?,
   roster, deliver, DELIVERY, log, book, now, thread?, replyChannel? }. Each call resolves to the sweep's result, or
   null when it did not run. Never rejects. kosmos#9486: `roster` may answer a promise (the board's shared reading,
   awaited off its thread); a tick still waiting on one is not joined by the next minute's. */
function makeTick(deps) {
  let running = false;
  return async function tick() {
    if (running) return null;
    running = true;
    try {
      if (!nudgeEnabled(deps.allowed() === true, deps.env)) return null; // inert under test / before opt-in, or the brake
      const roster = await deps.roster();
      if (!Array.isArray(roster)) return null;
      const o = {
        roster, book: deps.book, now: deps.now ? deps.now() : Date.now(),
        thread: deps.thread, paused: deps.paused, replyChannel: deps.replyChannel, deliver: deps.deliver, DELIVERY: deps.DELIVERY, log: deps.log, bound: deps.bound, cleared: deps.cleared,   // #5154 slice B: give-up + recovery -> board
      };
      /* kosmos#9810: the later-message reminder, after the first-contact one, with its own book and its own brake. The
         first-contact sweep is handed the later book too, so its delivery spends the later slot (round 6). */
      const later = deps.laterBook instanceof Map && (deps.env || process.env).AGENT_WORKFORCE_OWED_REPLY_NUDGE_OFF !== '1';
      const out = sweepOnce(later ? { ...o, laterBook: deps.laterBook, persist: deps.persistLater } : o);
      if (later) out.later = sweepLater({ ...o, laterBook: deps.laterBook, persist: deps.persistLater }).results;   // o.book: first contact's
      return out;
    } catch { return null; } finally { running = false; }
  };
}

module.exports = { plan, firstContact, directThread, sweepOnce, makeTick, nudgeEnabled, MIN_QUIET_MS, MAX_TRIES, NUDGE_TEXT, NUDGE_TEXT_AUTOMATIC,
  laterOwed, laterText, laterDue, sweepLater, laterLine, laterSpend, laterGate, owedNow, loadLaterBook, saveLaterBook, personOwes, optionAnswer, LATER_MAX, LATER_STALE_MS, ageWords, LATER_SCHEDULE_MS, LATER_WORDS_CAP, LATER_RETRY_MS };
