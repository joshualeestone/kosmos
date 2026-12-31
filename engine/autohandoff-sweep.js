'use strict';
const path = require('path');
/* #1724 (the integration / consume half): the periodic sweep that turns the
 * auto-handoff SETTING into ACTION. Mona Lisa built the capture + decision core
 * (engine/autohandoff.js: shouldPrompt, handoffPrompt, fillBand, settingFrom),
 * the store/route and the UI; this sweep CONSUMES them. It is what makes
 * autohandoff.shouldPrompt reachable (engine.reachable.test.js was telling the
 * truth: an exported, tested decision that nothing called). It is ADD ONLY --
 * it composes her committed autohandoff.js (#5307 added the community post to its prompt, through communityAsk).
 *
 * WHAT IT DOES. On each pass, if the setting is enabled, it reads every agent's
 * live context-window fill (the board already computes it per agent as
 * `agent.context.percent`, status.js readContext) and asks
 * autohandoff.shouldPrompt whether this agent has crossed into a new fill band.
 * If so it injects the handoff prompt into the agent's pane (chat.deliver), so a
 * long piece of work is captured before the window fills -- the card's whole
 * point.
 *
 * 🛑 AN UNCONFIRMED INJECT MUST NOT ADVANCE THE BAND (Splinter, measured 08-31,
 * and the single decision that keeps this from being a false-green monitor).
 * Injected sends do not reliably land: 11% pasted into a composer and were never
 * submitted, with no signal. chat.deliver returns a three-state verdict
 * (PLACED / UNCONFIRMED / COULD_NOT). The band advances ONLY on PLACED. On
 * UNCONFIRMED or COULD_NOT the band is left untouched, so the NEXT sweep retries
 * -- an unconfirmed inject that burned the band would silence the next prompt and
 * leave an agent filling its window while the monitor reported it handled. This
 * is exactly the "advance the band only on PROOF" rule, and it is the same rule
 * the #1722 heartbeat uses for its own check_in ("asked" advances only on
 * confirmed delivery); the two features share the finding, not the code.
 *
 * BAND HYGIENE. When an agent's fill drops below the threshold (a reset, a fresh
 * session), its band is cleared, so a later climb re-prompts rather than being
 * suppressed by a stale high-water band. shouldPrompt fires per-iteration while
 * climbing but only once per 5-point band, so a steady 86% is prompted once.
 *
 * PURE. No timer, no tmux, no disk, no network: every effect is an injected dep
 * (the roster, the deliver function, the path builder), so one pass is
 * unit-testable with a stubbed roster and a scripted deliver -- the demonstration
 * the card asks for. The server wires the real deps and the interval.
 */

/**
 * One auto-handoff sweep pass. Pure over injected deps.
 *
 * @param {object} o
 * @param {{enabled:boolean,threshold:number}} o.setting  from autohandoff.settingFrom
 * @param {Array<{sessionName:string,context?:{percent:?number}}>} o.roster  the board's agents
 * @param {Map<string,number>} o.lastBand  per-agent last-prompted band (mutated + returned)
 * @param {(session:string,text:string)=>{state:string}} o.deliver  injects the prompt; returns a verdict
 * @param {(session:string)=>string} o.pathFor  the handoff path for an agent
 * @param {object} o.autohandoff  Mona's engine/autohandoff (shouldPrompt, handoffPrompt, fillBand)
 * @param {object} o.DELIVERY  chat.DELIVERY ({PLACED, UNCONFIRMED, COULD_NOT})
 * @param {(session:string)=>?{participating:boolean,posts:?number,max:number}} [o.community]  #5307: whether this agent
 *   is asked for one community post with its handoff (autohandoff.communityAsk); absent, or a throw, asks for none
 * @param {Map<string,boolean>} [o.postAsked]  #5307: agents already asked for the post on this climb (mutated). Asked
 *   ONCE per climb: not again on the next 5-point band or on a retry, and cleared with the band when fill drops
 * @param {Map<string,boolean>} [o.told]  kosmos#11532: agents whose rooms were already told on this climb (mutated). Set
 *   here on the climb's first prompt whatever its delivery and cleared here with the band when fill drops. The server's
 *   tick decides each such climb once (kosmos#12016: a promised restart posts nothing and stays decided) and clears it
 *   when it must decide again (a held promise, a note that did not go out, a fresh row that finds nothing in the way of a
 *   restart the prompt did not promise). Absent, nobody is told
 * @param {boolean} [o.restarts]  kosmos#11999: Kosmos restarts an agent once its handoff is written (engine/autorestart.js),
 *   so a Claude agent's prompt says so (autohandoff.handoffPrompt's `restarts`). Other runners keep the old closing
 *   line, except one Kosmos has no launch of its own for (kosmos#12048: told it cannot be restarted).
 * @param {Function} [o.hasJob]  kosmos#11999: restartsAgent's launch-job check (tests inject it; default create.hasJob).
 * @param {Map} [o.gaveUp]  kosmos#11999 review 3: agents whose restart was given up on this climb. They are not promised a
 *   restart again until the climb ends (cleared here with the band); each prompt says in `restarts` whether it promised one.
 * @returns {{prompted: Array<{session:string,fill:number,verdict:?string,advanced:boolean,tell:boolean,unsubmitted:boolean,
 *   remembered:boolean,confirm:?string,heldByInput:boolean,heldBy:?string,because:?string}>, lastBand: Map}}  (the last six:
 *   kosmos#8021, for promptLogLine; tell: kosmos#11532, this is the climb's first prompt, for the server to decide whether the
 *   rooms hear of it)
 */
function sweepOnce({ setting, roster, lastBand, deliver, pathFor, autohandoff, DELIVERY, community, postAsked, told, restarts, hasJob, gaveUp }) {
  const bands = lastBand instanceof Map ? lastBand : new Map();
  const asked = postAsked instanceof Map ? postAsked : new Map();
  const toldOn = told instanceof Map ? told : null;
  const prompted = [];
  if (!setting || setting.enabled !== true) return { prompted, lastBand: bands };
  const rows = Array.isArray(roster) ? roster : [];
  for (const a of rows) {
    const key = a && a.sessionName;
    if (!key) continue;
    const fill = a.context && typeof a.context.percent === 'number' ? a.context.percent : null;
    if (fill === null) continue; // unreadable / not-yet: no basis to prompt on
    if (fill < setting.threshold) {
      // Below the trigger: clear any stale band so a fresh climb re-prompts.
      bands.delete(key);
      if (gaveUp) gaveUp.delete(key);   // kosmos#11999 review 3: a new climb may be restarted again
      asked.delete(key);   // #5307: a fresh climb may ask for its post again
      if (toldOn) toldOn.delete(key);   // kosmos#11532: and its rooms are told again
      continue;
    }
    const was = bands.has(key) ? bands.get(key) : null;
    if (!autohandoff.shouldPrompt(setting.enabled, setting.threshold, fill, was)) continue;
    // #5307: the community post is optional: a lookup that throws asks for none, and never costs the handoff.
    // Once per climb: an agent already asked on this climb gets the plain handoff.
    let c = null;
    if (typeof community === 'function' && !asked.has(key)) { try { c = community(key); } catch { c = null; } }
    /* kosmos#11999: one answer for this prompt's wording, the ask the restart waits on and the room note (the caller reads
       `restarts` off the prompt). Not after a give-up on this climb: the agent was just told to carry on. */
    const blocker = restartBlocker(restarts, a, hasJob);
    const promise = blocker === '' && !(gaveUp && typeof gaveUp.has === 'function' && gaveUp.has(key));
    // kosmos#12048: an agent Kosmos has no launch of its own for is told in its own session (the person is told only for a
    // window linked by hand, which the server's tick turns into a set-up reason with linkedBlocker; this prompt does not).
    const text = autohandoff.handoffPrompt(fill, pathFor(key), c, promise, silentReason(blocker));
    const verdict = deliver(key, text);
    const state = verdict && verdict.state;
    /* The ask counts as made on anything that may have landed (PLACED, and UNCONFIRMED, which can have arrived), so a
       retry never asks for a second post; only COULD_NOT, which reached nothing, leaves it to ask again. */
    if (c && autohandoff.communityAsk(c) && state && state !== DELIVERY.COULD_NOT) asked.set(key, true);
    // Advance the band ONLY on confirmed delivery. See the docblock.
    const advanced = state === DELIVERY.PLACED;
    if (advanced) bands.set(key, autohandoff.fillBand(fill));
    /* kosmos#11532: a climb is decided once, on its first prompt whatever the delivery said; the server's tick says what
       the rooms hear (kosmos#12016: only a restart Kosmos cannot make). */
    const tell = toldOn !== null && !toldOn.has(key);
    if (tell) toldOn.set(key, true);
    /* kosmos#8021: what the delivery said beyond its state, so the board log can say it (promptLogLine). `unsubmitted`:
       the line was pasted and its Enter did not take; `remembered`: chat kept it as an unsent line of its own (its
       unsentSeq), which is what lets a retry, the next delivery or the stuck-input sweep press it later; `keptMixed`:
       it was kept beside other text in the box, so it is pressed only once the whole line shows alone (#6249). */
    prompted.push({ session: key, fill, verdict: state || null, advanced, tell, restarts: promise,
      unsubmitted: !!(verdict && verdict.unsubmitted === true),
      remembered: !!(verdict && Number.isInteger(verdict.unsentSeq)),
      keptMixed: !!(verdict && verdict.keptMixed === true),
      confirm: verdict && typeof verdict.confirm === 'string' ? verdict.confirm : null,   // chat.js confirmedVerdict
      heldByInput: !!(verdict && (verdict.inputHeld === true || verdict.heldBy === 'input')),
      heldBy: verdict && typeof verdict.heldBy === 'string' ? verdict.heldBy : null,
      /* kosmos#12016: a hold by design (quiet hours, a cap, a paused swarm, a limit or menu on its screen), which the
         server never tells; any other COULD_NOT is a failure it tells after a while. */
      boardRefused: !!(verdict && verdict.boardRefused === true),   // kosmos#12016: the server's own wrapper refused, the agent was not reached
      designedHold: !!(verdict && (verdict.quiet === true || verdict.capped === true || verdict.pausedSwarm === true
        || ['limit', 'menu', 'cap', 'quota'].includes(verdict.heldBy))),
      because: verdict && typeof verdict.because === 'string' ? verdict.because : null });
  }
  return { prompted, lastBand: bands };
}

/* kosmos#11999: whether Kosmos restarts this agent once its handoff is written: the pass is on (`restarts`), it is a
   Claude agent, and it is one the restart's idle test can ever pass (assigner.idleCard: a card of ours, not switched
   off), and one Kosmos has a launch job for (create.hasJob: the restart refuses an agent "not started by Kosmos", so
   one without a job is never promised one; a job that could not be read counts as none). One test for the prompt, the
   room note and the ask the restart waits on, so none promises a restart that engine/autorestart.js could never make.
   `hasJob` is injectable for tests; it defaults to the real job check. */
function restartsAgent(restarts, card, hasJob) {
  return restartBlocker(restarts, card, hasJob) === '';
}
/* kosmos#12016: why Kosmos cannot restart this agent itself, as a clause for the person ("Auto-save cannot restart Ada by
   itself: <clause>."), or '' when it can. restartsAgent is this returning ''. `offWhy`: the caller's clause for a board that
   restarts nobody (autorestartOn false), since only the server knows which of its reasons applies. */
function restartBlocker(restarts, card, hasJob, offWhy) {
  /* kosmos#12048: the reasons with no launch of Kosmos's own to repeat (NO_DIALOG, silent) come first, then the agent's
     other reasons, then the board's. So an agent Kosmos did not start, or has no launch job for, is told to nobody
     whatever its runner or swarm, and whether or not this board restarts agents: the dialog's "Write a handoff, then
     restart" needs that job. On a board that restarts nobody this reads the job it used to skip; on Windows that is the
     question the status snapshot already asks of every agent, memoised (the plan weighs it). */
  if (!card) return 'Kosmos cannot read it';
  if (card.isNamedOurs !== true) return 'Kosmos did not start it';
  /* Synchronous: a stat on Mac and Linux; on Windows the memoised task listing, or a per-name schtasks query for an agent
     the listing lacks. Called per prompt, per room tell, and on each read of an over-threshold agent's direct
     conversation (kosmos#12016). */
  const has = typeof hasJob === 'function' ? hasJob : (session) => require('./create').hasJob(session);
  let ok = false;
  try { ok = has(card.sessionName) === true; } catch { ok = false; }
  if (!ok) return NO_JOB;   // also when the job could not be read: it says it cannot find it, not that there is none
  if (!(card.runner == null || String(card.runner) === 'claude')) return 'it is not a Claude agent';
  if (card.swarm && card.swarm.active === false) return SWARM_PAUSED;
  if (restarts !== true) return String(offWhy || '').trim() || 'automatic restarts are off on this computer';
  return '';
}
const NO_JOB = 'Kosmos cannot find how it was started';
/* kosmos#12048 review 1: a window linked by hand (kosmos#8724) has no launch job either, but the restart dialog can set
   one up ("Set up and restart"), so the person CAN act on it and is told, with those steps. `linked(card)` is the
   server's register check, asked only on NO_JOB and only for a card whose own fields can be a linked window (ours, and
   its window named as its session), so a launchd agent never pays for the register read; injectable for tests. */
const NOT_SET_UP = 'Kosmos has not set it up to start on its own yet';
function linkedBlocker(why, card, linked) {
  if (why !== NO_JOB || !card || typeof linked !== 'function') return why;
  if (card.isNamedOurs !== true || !card.sessionName || card.session !== card.sessionName) return why;
  if (card.swarm && card.swarm.active === false) return why;   // a paused swarm stays silent, as without a job check
  let yes = false;
  try { yes = linked(card) === true; } catch { yes = false; }
  return yes ? NOT_SET_UP : why;
}
/* A paused swarm (stopped by the person, or at its day's limit) is a wait by design, not a failed restart: Kosmos does not
   restart it, and cannotRestartNote says nothing for it (its own swarm notices say how it resumes). */
const SWARM_PAUSED = 'its swarm is paused';
/* The reasons where Kosmos has no launch of its own to repeat (the restart dialog's "Write a handoff, then restart" needs
   a window Kosmos started and its launch job). kosmos#12048 (Josh 12-31: "messages in here that I shouldn't see"): the
   person can do nothing about these from Kosmos, so cannotRestartNote says nothing for them; the agent's own handoff
   prompt says it instead (autohandoff.handoffPrompt's `noLaunch`). */
const NO_DIALOG = new Set(['Kosmos cannot read it', 'Kosmos did not start it', NO_JOB]);

/* kosmos#12048: whether `why` is one of the reasons Kosmos tells nobody (no launch of its own to repeat). Not a paused swarm:
   that is temporary, so the tick lets a later prompt decide again. */
function silentReason(why) {
  return NO_DIALOG.has(String(why || '').replace(/\s+/g, ' ').trim().replace(/[.]$/, ''));
}
/* kosmos#11532, changed by kosmos#12016 (Josh 12-30: a person never sees "memory is nearly full"; it all happens in the
   background). The line Kosmos posts in each room the agent is on, once per climb, on its first handoff prompt, now ONLY
   when Kosmos cannot restart the agent itself and the person can do something about it from Kosmos (kosmos#12048: not
   for the NO_DIALOG reasons), so the person learns what failed and how to restart it by hand. It claims
   no ask: the room gets it whatever the prompt's delivery, and the direct conversation shows it on a read, ask or not. `why` is
   restartBlocker's clause; '' (Kosmos restarts it) gives '' and nothing is posted. Kosmos's own words, never the
   agent's (messages.roomNote writes it as Kosmos). The manual steps are Mona Lisa's words from PR 11538: "Kosmos on
   your computer" covers the board and the desktop app; rst-handoff-go reads "Write a handoff, then restart". */
function cannotRestartNote(name, why) {
  const said = String(why || '').replace(/\s+/g, ' ').trim().replace(/[.]$/, '');
  if (!said || said === SWARM_PAUSED || NO_DIALOG.has(said)) return '';
  const named = String(name || '').trim();
  const head = 'Auto-save cannot restart ' + (named || 'this agent') + ' by itself: ' + said.slice(0, 200) + '.';
  /* The dialog offers "Set up and restart" only once its plain Restart is refused for want of a job (web/index.html,
     canWriteJob), so the steps go through that press. */
  if (said === NOT_SET_UP) return head + ' To start it fresh, open ' + (named ? named + '\u2019s' : 'its')
    + ' AI Settings in Kosmos on your computer, press Restart under Fresh start, then ' + (named ? 'Restart ' + named : 'the Restart button')
    + ', then \u201cSet up and restart\u201d when Kosmos offers it.';
  return head + ' To start it fresh without losing its place, open ' + (named ? named + '\u2019s' : 'its')
    + ' AI Settings in Kosmos on your computer, press Restart under Fresh start, then choose'
    + ' \u201cWrite a handoff, then restart\u201d.';
}

/* The on-disk path a per-agent handoff is written to. Exported so the server
 * wiring calls a TESTED unit rather than an inline lambda: the first inline
 * version called store.root() (which does not exist -- store exposes ROOT, a
 * string), so it threw on every sweep and the interval's best-effort catch
 * swallowed it, leaving the whole consume half dead on arrival. store is passed
 * in so this module keeps no hard dependency on it. */
function handoffPathFor(store, session) {
  return path.join(store.ROOT, 'handoffs', store.safeKey(session) + '.md');
}

/* #5307: what the sweep asks the community about one agent, for autohandoff.communityAsk. A named, tested unit (the
 * lesson of handoffPathFor above: an inline lambda in server.js broke silently behind the sweep's catch). The switch is
 * read first, so with the community off nothing else is read. Modules are required lazily: this file stays light. */
function communityFor(session, now = Date.now()) {
  // kosmos#8156: a test seat is never asked for a community post (a live-check seat wrote one at 85%, Renet 11-07).
  if (require('./communityswitch').isTestSeat(session)) return { participating: false, posts: null, max: null };
  if (!require('./communityswitch').participating()) return { participating: false, posts: null, max: null };
  const nudge = require('./communitynudge');
  if (nudge.accountRefused(session)) return { participating: false, posts: null, max: null };
  /* The ask points at "the community rules in your instructions", so only an agent whose instructions carry the
     community section is asked (tellAgent can fail to write it: no instructions file yet, two blocks, the size limit). */
  const block = require('./communityblock');
  let hasRules = false;
  try {
    const cur = require('./instructions').read(session);
    const found = cur && cur.exists ? require('./projects').findBlock(cur.text || '', block.START, block.END) : null;
    hasRules = !!found && !found.ambiguous && !block.isStoppedSection(cur.text || '');   // kosmos#6239: the stopped lines are not rules
  } catch { hasRules = false; }
  if (!hasRules) return { participating: false, posts: null, max: null };
  const counts = nudge.localCounts(session, now);
  return { participating: true, posts: counts && Number.isInteger(counts.posts) ? counts.posts : null, max: block.POSTS_PER_DAY_MAX };
}

/* kosmos#8021 (a real seat's 85% prompt sat unsent and nothing said what the board thought had happened): one board-log
   line per prompt delivered, saying what the delivery read, so the next stuck box can be read against it. The words
   come from chat.js's own verdict: `confirm` (what the check after the Enter read), `unsubmitted`, an unsentSeq (kept
   as a numbered unsent line, pressed later; one kept beside other text, `keptMixed`, only once it shows whole), and a hold by text already in the box. */
const CONFIRM_WORDS = {
  sent: 'sent (its box no longer held the prompt after the Enter)',
  unread: 'probably sent, but its box could not be read after the Enter, so this is not confirmed',
  // Review 3: what was seen, not why: a slow submit under load reads the same as an Enter that was swallowed.
  unsent: 'left in its box: it still held the prompt when checked after the Enter',
  other: 'not confirmed: Enter was pressed and its box then held something besides the prompt (other text, or a folded paste)',
  'not-pressed': 'left in its box: the box already held other text, so Enter was not pressed',
  question: 'not sent: a question on its screen opened or changed while the prompt was being typed, so Enter was not pressed',   // kosmos#10797
};
function promptLogLine(p) {
  if (!p || !p.session) return '';
  let said;
  const why = p.because ? ' (' + String(p.because).replace(/\s+/g, ' ').slice(0, 160) + ')' : '';
  if (p.confirm && Object.prototype.hasOwnProperty.call(CONFIRM_WORDS, p.confirm)) said = CONFIRM_WORDS[p.confirm];
  else if (p.verdict === 'could_not') {
    // Review 2: which hold (a menu, the account, the quota, text in the box) and why, as the delivery said it.
    // Review 3: chat.js's own hold reasons start 'held: ', so they are said once, not after a second "held by".
    const own = p.because ? String(p.because).replace(/\s+/g, ' ').replace(/^held: /, '').slice(0, 160) : '';
    said = p.heldByInput ? 'not typed: its box already holds unsent text'
      : 'could not be typed' + (own ? ' (' + own + ')' : p.heldBy ? ' (held: ' + p.heldBy + ')' : '');
  }
  else if (p.verdict === 'placed') said = 'placed, with no check after the Enter';
  else if (p.verdict === 'unconfirmed') said = 'not confirmed as sent' + why;
  else said = 'verdict ' + (p.verdict || 'none');
  return 'autohandoff: ' + p.session + ' at ' + Math.round(Number(p.fill)) + '%: handoff prompt ' + said
    + (p.remembered ? (p.keptMixed ? '; kept as a numbered unsent line, pressed later only if the other text goes and the whole line shows' : '; kept as a numbered unsent line, to be pressed later') : '')
    + (p.advanced ? '' : '; asked again on the next sweep while it stays over the threshold') + '\n';
}

module.exports = { sweepOnce, handoffPathFor, communityFor, promptLogLine, cannotRestartNote, restartsAgent, restartBlocker, linkedBlocker, silentReason };
