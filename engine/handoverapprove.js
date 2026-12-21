'use strict';

/**
 * kosmos#8710 slice 5b: the hand-overs in this computer's company that wait for an admin to approve them, and the
 * approval itself. The list comes from the coordinator's POST /v1/mac/org/handover/pending (kosmos-relay
 * handoverpending-8710): `{handovers: [{id, org, from, to, from_email, to_email, agents, created_at}]}`, empty for a
 * computer that is not an admin's and on a coordinator that cannot sign. `from` and `to` are account ids, the ones the
 * start's signed bytes name; the emails are the coordinator's word, shown as such.
 *
 * Approving signs exactly what the screen showed: the entry is read again here and must match it (id, people and agents
 * in the same order), then engine/handoversign.js checks the bytes it is asked to sign against the same thing and signs
 * with this Mac's admin key (adminkey.signingOpts), which asks for Touch ID or the computer's password.
 */

const ROUTE = '/v1/mac/org/handover/pending';
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX = 50;

/* Every sentence this file answers with. What handoversign, the key helper or a send throws is never passed on: it is
   mapped to one of these, so the screen shows whole sentences and nothing a helper or the coordinator wrote. */
const SAY = Object.freeze({
  notRead: 'Kosmos+ could not be asked which hand-overs are waiting. Try again in a moment.',
  gone: 'That hand-over is no longer waiting for an admin, so nothing was signed.',
  changed: 'That hand-over is not the one shown any more, so nothing was signed. Look at it again before approving.',
  noKey: 'This computer has no admin key for this company, so it cannot approve a hand-over.',
  already: 'Kosmos+ says an admin already approved it. Nothing was signed here.',
  approved: 'The leaving person\'s computer packs those agents next.',
  notSent: 'Kosmos+ did not take the approval. Nothing moves until it does; try again in a moment.',
  notSignedAsk: 'It was not signed. Press Approve hand-over again to try once more.',
  mismatch: 'Kosmos+ sent something to sign that does not match the hand-over shown, so nothing was signed.',
  noHelper: 'This Kosmos cannot sign as an admin, because its admin key helper is not installed.',
});

const sendOf = (send) => send || ((...a) => require('./remote').macRequest(...a));
const str = (v) => typeof v === 'string' && v.length > 0 && v.length <= 512;

/* One entry as the coordinator sent it, or null when any part is not what the route promises. */
function entryOf(x, org) {
  if (!x || typeof x !== 'object') return null;
  if (!str(x.id) || !ID.test(x.id) || x.org !== org || !str(x.from) || !str(x.to) || x.from === x.to) return null;
  if (!Array.isArray(x.agents) || x.agents.length < 1 || x.agents.length > MAX || !x.agents.every(str)) return null;
  if (new Set(x.agents).size !== x.agents.length) return null;
  const email = (e) => (typeof e === 'string' && e.length <= 320 ? e : null);
  return {
    id: x.id, org, from: x.from, to: x.to, agents: x.agents.slice(),
    fromEmail: email(x.from_email), toEmail: email(x.to_email),
    createdAt: Number.isSafeInteger(x.created_at) ? x.created_at : null,
  };
}

/**
 * The hand-overs waiting for an admin in `org`, as `{ ok: true, list }` (at most MAX), or `{ ok: false, because }` when
 * Kosmos+ could not be asked or its answer cannot be trusted: no list in it, rows none of which can be read (a row for
 * another company counts as unreadable), or two rows for one hand-over that differ in anything shown, an unreadable
 * row with a well-formed id counting as differing. A 404 (the hand-over switch is off there) is an empty list, not a
 * failure: nothing waits.
 * The 404 is read from the refusal the tunnel prints (kosmos#5744); the tunnel ships in the same app as this board, so
 * it always prints one. A tunnel that printed none would make every read here a failure, said once a minute.
 */
async function pending({ org, send } = {}) {
  if (typeof org !== 'string' || !org) return { ok: true, list: [] };
  const r = await sendOf(send)('POST', ROUTE, {});
  if (!r || r.ok !== true) {
    if (r && r.refusal && r.refusal.status === 404) return { ok: true, list: [] };
    return { ok: false, because: SAY.notRead };
  }
  // kosmos#11632: an answer with no list in it is a broken answer, not "nothing waits"; and so is a list with rows
  // in it none of which can be read (a row for another company counts as unreadable), since Kosmos+ said something waits.
  if (!r.data || !Array.isArray(r.data.handovers)) return { ok: false, because: SAY.notRead };
  const raw = r.data.handovers;
  const byId = new Map();   // one row per id: the screen marks, and approve() finds, a hand-over by its id
  const unreadable = new Set();   // ids of rows that could not be read but name a hand-over (kosmos#11638)
  for (const x of raw) {
    const e = entryOf(x, org);
    if (!e) { if (x && typeof x.id === 'string' && ID.test(x.id)) unreadable.add(x.id); continue; }
    // Two readable rows for one hand-over that differ: Kosmos+ contradicts itself, so nothing it listed is shown.
    // Every row is read for this, the ones past the MAX shown included.
    if (byId.has(e.id)) { if (!sameRow(byId.get(e.id), e)) return { ok: false, because: SAY.notRead }; continue; }
    byId.set(e.id, e);
  }
  if (raw.length > 0 && byId.size === 0) return { ok: false, because: SAY.notRead };
  for (const id of unreadable) if (byId.has(id)) return { ok: false, because: SAY.notRead };
  return { ok: true, list: [...byId.values()].slice(0, MAX) };
}

/* Two rows the screen would show identically: the same hand-over, people, emails, agents and time. */
function sameRow(a, b) {
  return same(a, b) && a.fromEmail === b.fromEmail && a.toEmail === b.toEmail && a.createdAt === b.createdAt;
}

/* Same hand-over, same people, same agents in the same order. */
function same(a, b) {
  return !!a && !!b && a.id === b.id && a.from === b.from && a.to === b.to
    && Array.isArray(a.agents) && Array.isArray(b.agents)
    && a.agents.length === b.agents.length && a.agents.every((x, i) => x === b.agents[i]);
}

/**
 * Approve `shown` ({ id, from, to, agents } as the screen showed it) in `org`. `signing` is adminkey.signingOpts(org);
 * `appDir`, when given, is whose bin/kosmos-se signs; when not, signing's own appDir (if any) is used.
 * Answers `{ ok, because, askAgain? }`, `because` always one of SAY's sentences.
 */
async function approve(shown, { org, signing, appDir, send, sign } = {}) {
  if (!signing) return { ok: false, because: SAY.noKey };
  const now = await pending({ org, send });
  if (!now.ok) return { ok: false, because: now.because };
  const live = now.list.find((e) => e.id === (shown && shown.id));
  if (!live) return { ok: false, because: SAY.gone };
  if (!same(live, shown)) return { ok: false, because: SAY.changed };
  const hs = sign || require('./handoversign');
  let reviewed;
  try { reviewed = await hs.review({ org, id: live.id, from: live.from, to: live.to, agents: live.agents }, { send }); }
  // handoversign marks the refusals worth telling apart with a code; anything else, a failed request included, is
  // "not taken, try again".
  catch (err) { return { ok: false, because: err && err.code === 'mismatch' ? SAY.mismatch : SAY.notSent }; }
  // Kosmos+'s word only (handoversign review 1): said as its claim, never as approved here, and the entry stays listed.
  if (reviewed.signed === true) return { ok: false, because: SAY.already, kosmosSays: true };
  let answer;
  try { answer = await hs.approveAndSend(reviewed, { ...signing, ...(appDir ? { appDir } : {}), send }); }
  catch (err) {
    if (err && err.askAgain) return { ok: false, because: SAY.notSignedAsk, askAgain: true };
    return { ok: false, because: err && err.code === 'noHelper' ? SAY.noHelper : SAY.notSent };
  }
  return answer && answer.signed === true ? { ok: true, because: SAY.approved } : { ok: false, because: SAY.notSent };
}

module.exports = { ROUTE, SAY, ID, pending, approve, entryOf, same };
