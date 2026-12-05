'use strict';

/* #3959: the one runaway breaker for agent-made work. Josh ruled (09-26) that agents are not
   limited in how many tasks and projects they make; Splinter's follow-up applied the same to part
   changes and task messages. Only a loop is stopped. A limit counts all agents together unless it says
   `perAgent` (kosmos#9936: task messages, where one busy afternoon of many agents spent the shared hour and
   refused everyone's replies, though a loop is one agent). Its refusal must say the limit, whether it is shared
   or each agent's own, and when it lifts: both CLIs print only the error text (Homer checked), so the
   sentence is the whole answer an agent gets. */
const AGENT_RUNAWAY_PER_HOUR = 500;
const AGENT_RUNAWAY_WINDOW_MS = 3600000;

/* `times`: when each counted write happened (ms), all agents together, or with `perAgent` one sender's.
   `what` names the work:
     noun     'tasks', 'part changes', 'task messages'
     did      'made' or 'sent'                      (agents have <did> N <noun>)
     pausing  'agent-made tasks', 'task messages'
     again    'make tasks', 'send task messages'    (Agents can <again> again in about M minutes)
   `perAgent`: false (shared by all agents), true (this one agent's: "this agent has ... It can"), or 'unnamed'
   (kosmos#9936 review 2: the senders Kosmos could not name, who share one count: "senders Kosmos could not name have
   ... They can"). Named agents are not paused in either per-agent form.
     screen   'make them', 'send them'              (the person can still <screen> from the screen)
   Returns null to allow, or { because, retryAfterSecs, count }. The wait is when enough of the
   OLDEST writes leave the hour to bring the count under the limit, capped at the window so a
   record dated in the future never quotes a longer wait. A limit of 0 always refuses and quotes
   the full hour (callers that mean "switched off" say so themselves, as taskMessageRefusal in
   server.js does). */
function runawayRefusal(times, what, { now = Date.now(), limit: rawLimit = AGENT_RUNAWAY_PER_HOUR, perAgent = false } = {}) {
  // A whole number of writes: a fractional limit would index between two writes and give NaN.
  const limit = Number.isFinite(rawLimit) && rawLimit >= 0 ? Math.floor(rawLimit) : AGENT_RUNAWAY_PER_HOUR;
  const hourAgo = now - AGENT_RUNAWAY_WINDOW_MS;
  const recent = times.filter((t) => Number.isFinite(t) && t >= hourAgo).sort((a, b) => a - b);
  if (recent.length < limit) return null;
  const freesAt = limit > 0 ? recent[recent.length - limit] + AGENT_RUNAWAY_WINDOW_MS : now + AGENT_RUNAWAY_WINDOW_MS;
  const retryAfterSecs = Math.min(AGENT_RUNAWAY_WINDOW_MS / 1000, Math.max(1, Math.ceil((freesAt - now) / 1000)));
  const mins = Math.max(1, Math.ceil(retryAfterSecs / 60));
  /* perAgent (kosmos#9936): `times` are this one agent's, and the words say so; other agents go on. 'unnamed' (review 2):
     the senders Kosmos could not name share one count, and the words say that instead of "this agent". */
  const unnamed = perAgent === 'unnamed';
  const because = (unnamed ? 'senders Kosmos could not name (a person at a terminal, or an agent without its token) have '
    : perAgent ? 'this agent has ' : 'agents have ') + what.did + ' ' + recent.length + ' ' + what.noun + ' in the last hour, which is at or over the limit of '
    + limit + (unnamed ? ' an hour that they share (a safety stop for an agent stuck in a loop; named agents are not paused), so Kosmos is pausing '
      + what.pausing + ' from senders it cannot name'
      : perAgent ? ' an hour for each agent (a safety stop for an agent stuck in a loop; other agents are not paused), so Kosmos is pausing this agent\'s ' + what.pausing
      : ' an hour shared by all agents together (a safety stop for an agent stuck in a loop), so Kosmos is pausing ' + what.pausing)
    + '. ' + (unnamed ? 'They' : perAgent ? 'It' : 'Agents') + ' can ' + what.again + ' again in about ' + mins + ' minute' + (mins === 1 ? '' : 's')
    // server.js's built mark (#6330) strips this '; the person can still ... from the screen' tail by its words.
    + '; the person can still ' + what.screen + ' from the screen';
  return { because, retryAfterSecs, count: recent.length };
}

module.exports = { AGENT_RUNAWAY_PER_HOUR, AGENT_RUNAWAY_WINDOW_MS, runawayRefusal };
