'use strict';

/**
 * kosmos#7116 step 2, slice 1 (Mona Lisa): the screen's half of a two-admin device-key enrolment. The computers in this
 * computer's company that wait for an admin to add their key to the company's device-key history, and one admin's
 * approval of one of them. Everything that checks the bytes and signs is engine/enrolsign.js (adminQueue, approveAndSend);
 * this file only decides what a page may see and what it may ask for.
 *
 *   - The page never gets `prepared` or any bytes: only the fields shown, as `view()` builds them, and `challenge`,
 *     seadmin's SHA-256 of the exact bytes (no secret in it). Approving sends back the entry's id and that challenge;
 *     the queue is read again here, and the entry is signed only when it is still listed, not refused, for this
 *     computer's company, and its bytes hash to that same challenge, with "you invited it" read the same as when shown
 *     (review 1: the fingerprint alone covers the company, member and key, not the inviter, code hash or nonce). So a
 *     page, a stale list or a coordinator that swaps the bytes between the list and the approval cannot get a
 *     signature over an enrolment a person did not see.
 *   - Off unless KOSMOS_ORG_DEVKEY_ENROL=1 in the board's environment (`on()`): escrowd's confirms are off and restore is
 *     dark until Josh switches them on, so this stays dark with them. Off, the route asks Kosmos+ nothing.
 *   - The emails are Kosmos+'s word (`email`, when the coordinator sends one), and the screen says so; the key's
 *     fingerprint is the part a person can check, against the one the member's own computer shows (slice 2).
 *
 * Not here: making a computer's invite code and the member's computer starting with it (slice 2).
 */

const SAY = Object.freeze({
  notRead: 'Kosmos+ could not be asked which computers are waiting. Try again in a moment.',
  // Review 1 W7: also what this admin sees after approving it already (the list leaves out what they signed).
  gone: 'That computer is no longer waiting for your approval, so nothing was signed.',
  // Round 6 nit 2: the same, after Touch ID, when Kosmos+ no longer had the request.
  goneAfter: 'That computer was no longer waiting when your approval reached Kosmos+, so it was not added.',
  changed: 'That computer\'s key is not the one shown any more, so nothing was signed. Look at it again before approving.',
  refused: 'Kosmos cannot approve that computer from here, so nothing was signed.',
  noKey: 'This computer has no admin key for this company, so it cannot approve a computer.',
  // Round 2 nit: the wait can be for the member's computer as well as a second admin.
  waiting: 'Approved here. Kosmos+ adds it once the other approvals are in.',
  added: 'Approved. That computer\'s key is now in your company\'s list.',
  notSent: 'Kosmos+ did not take the approval. Try again in a moment.',
  // Round 4 W2: Kosmos+ answered with a refusal that names no code (another admin signed as you, too many signed, ...).
  refusedNow: 'Kosmos+ refused that approval, so nothing changed. Look at the list again.',
  // Round 4 W3: refused, but Kosmos+ kept this admin's signature, so the row leaves this admin's list.
  // Round 5 nit 2: neutral, since the list cannot show whether Kosmos+ kept this admin's signature or the entry went.
  keptMine: 'That computer is not added yet, and it no longer waits for your approval. Its own Kosmos or the other admin may have to approve again.',
  // Round 2 W3: no answer, or none Kosmos+ explained: the signature may have arrived.
  unknown: 'Kosmos+ did not answer, so the approval may have arrived or not. Look at the list again before trying.',
  // Round 7 W2: the same, when the computer no longer waits for this admin (added, kept, or ended at Kosmos+).
  // Round 8 W1: usually the approval arrived and the computer waits only for the others, so restarting is not the advice.
  unknownGone: 'Kosmos+ did not answer, and that computer no longer waits for your approval. It may still need the other approvals. If it is never added, it has to start again from its own Kosmos.',
  // Round 7 W1: the device-key service named this admin's own signature as the one it refused.
  yourKey: 'Kosmos+ did not accept your admin key for this approval. Ask another admin to approve it.',
  ended: 'Kosmos+ refused it, so that computer has to start again from its own Kosmos.',
  already: 'That computer\'s key is already in your company\'s list.',
  codes: 'The invites saved on this computer could not be read, so nothing was signed.',
  usedElsewhere: 'Your invite was already used for another computer, so nothing was signed. Send a new invite.',
  codeGone: 'Your invite for that computer is no longer on this computer, so nothing was signed. Send a new invite.',
  // Round 3 nit 3: a re-invite since the list was read; the key itself may be the same.
  reinvited: 'You sent a new invite for that computer since it was listed, so nothing was signed. Look at it again.',
  notSignedAsk: 'It was not signed. Press Approve again to try once more.',
  noHelper: 'This Kosmos cannot sign as an admin, because its admin key helper is not installed.',
  notSignedYet: 'That computer has not sent its own key yet, so nothing was signed. Try again once it has.',
});

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX = 16;   // the coordinator keeps at most 16 entries per company (devkeyroutes.rs PER_ORG)

// Review 1 N3: enrolsign's fixed refusals say "enrolment"; a person reads "request".
// Round 4 nit 3: the inviter's missing code, said plainly.
const plain = (t) => (t === 'you sent this invite, but its join code is not on this computer'
  ? 'you sent this invite from another computer, or it is no longer saved here: send a new invite'
  : t.replace(/enrolment/g, 'request').replace(/its join code/g, 'that invite'));

const on = () => String(process.env.KOSMOS_ORG_DEVKEY_ENROL || '').trim() === '1';
const es = (deps) => (deps && deps.enrolsign) || require('./enrolsign');

/* Review 1 W2: an entry for another company than this computer's is refused here (the coordinator answers with the
   caller's own company, so only a breached one sends another), as handoverapprove's entryOf refuses one. */
function forOrg(row, org) {
  if (!row.prepared || row.refused) return row;
  if (typeof org === 'string' && org && row.prepared.decoded.org === org) return row;
  return { ...row, prepared: null, refused: 'this enrolment is for another company' };
}
/* What a page may see of one adminQueue row. `refused` is enrolsign's fixed sentence; such a row offers no Approve. */
/* Round 2 W1: the email is not in the signed bytes, so a breached coordinator could send any text there. Only a plain
   address is shown; anything else (look-alike or direction characters, a sentence) and the row says "A member's
   computer". */
const EMAIL = /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;   // round 5 nit 1: o'brien@ is an address
function view(row) {
  const email = typeof row.email === 'string' && EMAIL.test(row.email) ? row.email : null;
  return {
    id: row.id, email, fingerprint: typeof row.fingerprint === 'string' ? row.fingerprint : null,
    challenge: row.prepared && typeof row.prepared.challenge === 'string' ? row.prepared.challenge : null,
    // Round 3 W2: who sent the invite, from the signed bytes (an admin id is that admin's email), escaped by seadmin's
    // shownFields. Not shown when it is this computer's own invite (the row says so instead).
    // Round 4 W1: a breached coordinator builds these bytes too, so only a plain address is named (as the email).
    invitedBy: row.prepared && row.inviterChecked !== true && row.prepared.shown && typeof row.prepared.shown.inviterAdminId === 'string'
      && EMAIL.test(row.prepared.shown.inviterAdminId) ? row.prepared.shown.inviterAdminId : null,
    inviterChecked: row.inviterChecked === true,
    unusual: row.unusual === true || !!(row.prepared && row.prepared.shown && typeof row.prepared.shown.inviterAdminId === 'string'
      && !EMAIL.test(row.prepared.shown.inviterAdminId)),
    approvals: Array.isArray(row.signedBy) ? row.signedBy.length : 0,
    // kosmos#7116 slice 2: the member's computer has not signed its own request yet (the coordinator's word), so the
    // page offers no Approve and says it waits for that computer.
    waitingForComputer: row.keySigned !== true,
    refused: typeof row.refused === 'string' && row.refused ? plain(row.refused) : null,
  };
}

/** The computers waiting, as `{ ok: true, list }` (page-safe rows) or `{ ok: false, because }`. */
async function pending({ org, signing, send, dataRoot, deps } = {}) {
  if (!signing) return { ok: true, list: [] };
  let rows;
  try { rows = await es(deps).adminQueue({ adminId: signing.adminId, send, dataRoot }); }
  catch (err) {
    // Round 3 W1: a 404 is the routes switched off on that coordinator, and org_not_admin an admin key kept by someone
    // who is no longer an admin: nothing waits for this computer in either case, so nothing is said every minute.
    // Round 4 nit 1: and org_not_member / org_unpaid, which also last until something outside this screen changes.
    if (err && (err.status === 404 || ['org_not_admin', 'org_not_member', 'org_unpaid'].includes(err.code))) return { ok: true, list: [], rows: [] };
    return { ok: false, because: SAY.notRead };
  }
  // Round 2 nit: two rows for one id is Kosmos+ contradicting itself, so nothing it listed is shown (as handoverapprove).
  if (new Set(rows.map((r) => r.id)).size !== rows.length) return { ok: false, because: SAY.notRead };
  const kept = rows.slice(0, MAX).map((r) => forOrg(r, org));
  return { ok: true, list: kept.map(view), rows: kept };
}

/**
 * Approve `shown` ({ id, challenge, inviterChecked } as the page showed it) in `org`. `signing` is
 * adminkey.signingOpts(org).
 * Answers `{ ok, because, askAgain? }`, `because` always one of SAY's sentences.
 */
async function approve(shown, { org, signing, send, dataRoot, appDir, deps } = {}) {
  if (!signing) return { ok: false, because: SAY.noKey };
  if (!shown || typeof shown.id !== 'string' || !ID.test(shown.id) || typeof shown.challenge !== 'string' || typeof shown.inviterChecked !== 'boolean') {
    return { ok: false, because: SAY.changed };
  }
  const now = await pending({ org, signing, send, dataRoot, deps });
  if (!now.ok) return { ok: false, because: now.because };
  const row = now.rows.find((r) => r.id === shown.id);
  if (!row) return { ok: false, because: SAY.gone };
  if (!row.prepared || row.refused) return { ok: false, because: SAY.refused };
  if (row.keySigned !== true) return { ok: false, because: SAY.notSignedYet };
  if (row.prepared.challenge !== shown.challenge || row.prepared.inviterChecked !== shown.inviterChecked) return { ok: false, because: SAY.changed };
  let answer;
  try {
    answer = await es(deps).approveAndSend(row.id, row.prepared, { ...signing, ...(appDir ? { appDir } : {}), send, dataRoot });
  } catch (err) {
    const m = String(err && err.message);
    // Review 1 W5: each of enrolsign's own refusals by its exact fixed sentence, never by a word in it.
    if (m === 'this Kosmos cannot sign as an admin: its admin key helper is not installed') return { ok: false, because: SAY.noHelper };
    // Posting failed after signing: say what Kosmos+ said (W4: a key already enrolled is not "start again").
    if (m.startsWith('could not send the approval: ')) {
      if (err.code === 'devkey_already_enrolled') return { ok: false, because: SAY.already };
      /* Round 5 W1: a refusal of the call itself (signing the request, org_not_admin, org_unpaid) carries a code that
         enrolsign reads as "ended", but the entry is untouched: the coordinator answers a refusal that ends or keeps an
         entry with a 2xx { ok: false, code, ended } (below). So on this path the status decides, not `ended`. */
      if (err.status === 404) return { ok: false, because: SAY.goneAfter };
      if (err.status === 401 || err.status === 403) return { ok: false, because: SAY.refusedNow };
      if (err.status === 429) return { ok: false, because: SAY.notSent };
      if (Number.isSafeInteger(err.status) && err.status >= 400 && err.status < 500) return { ok: false, because: SAY.refusedNow };
      // No status at all (an older tunnel that printed none): fall back to what enrolsign worked out from the code.
      if (!Number.isSafeInteger(err.status) && err.ended === true) return { ok: false, because: SAY.ended };
      if (!Number.isSafeInteger(err.status) && err.ended === false) return kept(row.id);
      return unknownFor(row.id);
    }
    if (m === 'this invite was already used for another computer') return { ok: false, because: SAY.usedElsewhere };
    if (m === 'you sent this invite, but its join code is no longer on this computer' || m === 'this invite has expired: send a new one') return { ok: false, because: SAY.codeGone };
    if (m === 'you sent a new invite since this one: review it again') return { ok: false, because: SAY.reinvited };
    if (m === 'you sent this invite: review it again') return { ok: false, because: SAY.changed };
    if (m === 'you sent this invite, but the enrolment names another admin as the one who sent it') return { ok: false, because: SAY.refused };
    if (m === 'the saved invite codes are not readable' || m === 'the saved invite codes could not be read' || m === 'the invite code could not be saved on this computer') {
      return { ok: false, because: SAY.codes };
    }
    // What is left threw in the signing itself (seadmin.sign: a cancelled Touch ID among them), before anything was
    // posted, so pressing again can work.
    return { ok: false, because: SAY.notSignedAsk, askAgain: true };
  }
  if (answer && answer.ok === true && answer.waiting === true) return { ok: true, because: SAY.waiting };
  if (answer && answer.ok === true) return { ok: true, because: SAY.added };
  if (answer && answer.code === 'devkey_already_enrolled') return { ok: false, because: SAY.already };
  if (answer && answer.ended === true) return { ok: false, because: SAY.ended };
  if (answer && answer.ended === false) {
    // Round 7 W1: escrowd names the admin whose signature it refused (devkeyroutes clear_for reads `admin`); when it is
    // this one, that entry comes back to this admin's list and pressing again fails the same way.
    const named = typeof answer.admin === 'string' ? answer.admin : answer.answer && typeof answer.answer.admin === 'string' ? answer.answer.admin : null;
    if (named && named === signing.adminId) return { ok: false, because: SAY.yourKey };
    return kept(row.id);
  }
  return unknownFor(row.id);

  /* Round 4 W3: a refusal that leaves the entry open. If Kosmos+ kept this admin's signature, the entry no longer waits
     for them (adminQueue leaves out what they signed), so "try again" would point at nothing. */
  async function gone(id) {
    let again;
    try { again = await pending({ org, signing, send, dataRoot, deps }); } catch { again = null; }
    return !!(again && again.ok && !again.rows.some((r) => r.id === id));
  }
  async function kept(id) { return { ok: false, because: (await gone(id)) ? SAY.keptMine : SAY.notSent }; }
  async function unknownFor(id) { return { ok: false, because: (await gone(id)) ? SAY.unknownGone : SAY.unknown }; }
}

module.exports = { SAY, ID, on, view, pending, approve };
