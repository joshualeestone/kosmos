'use strict';

/**
 * kosmos#7116 step 2, slice 1 (Mona Lisa): the screen's half of a two-admin device-key enrolment. The computers in this
 * computer's company that wait for an admin to add their key to the company's device-key history, and one admin's
 * approval of one of them. Everything that checks the bytes and signs is engine/enrolsign.js (adminQueue, approveAndSend);
 * this file only decides what a page may see and what it may ask for.
 *
 *   - The page never gets `prepared` or any bytes: only the fields shown, as `view()` builds them. Approving sends back
 *     the entry's id and the fingerprint the page showed; the queue is read again here, and the entry is signed only
 *     when it is still listed, not refused, and shows that same fingerprint. So a page (or a stale list) cannot get a
 *     signature over an enrolment a person did not see.
 *   - Off unless KOSMOS_ORG_DEVKEY_ENROL=1 in the board's environment (`on()`): escrowd's confirms are off and restore is
 *     dark until Josh switches them on, so this stays dark with them. Off, the route asks Kosmos+ nothing.
 *   - The emails are Kosmos+'s word (`email`, when the coordinator sends one), shown as such; the fingerprint is the part
 *     a person can check, against the one the member's own computer shows.
 *
 * Not here: making a computer's invite code and the member's computer starting with it (slice 2).
 */

const SAY = Object.freeze({
  notRead: 'Kosmos+ could not be asked which computers are waiting. Try again in a moment.',
  gone: 'That computer is no longer waiting for an admin, so nothing was signed.',
  changed: 'That computer\'s key is not the one shown any more, so nothing was signed. Look at it again before approving.',
  refused: 'Kosmos cannot approve that computer from here, so nothing was signed.',
  noKey: 'This computer has no admin key for this company, so it cannot approve a computer.',
  waiting: 'Approved here. It is added once a second admin approves it too.',
  added: 'Approved. That computer\'s key is now in your company\'s list.',
  notSent: 'Kosmos+ did not take the approval. Try again in a moment.',
  ended: 'Kosmos+ refused it, so that computer has to start again from its own Kosmos.',
  notSignedAsk: 'It was not signed. Press Approve again to try once more.',
  noHelper: 'This Kosmos cannot sign as an admin, because its admin key helper is not installed.',
});

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX = 16;   // the coordinator keeps at most 16 entries per company (devkeyroutes.rs PER_ORG)

const on = () => String(process.env.KOSMOS_ORG_DEVKEY_ENROL || '').trim() === '1';
const es = (deps) => (deps && deps.enrolsign) || require('./enrolsign');

/* What a page may see of one adminQueue row. `refused` is enrolsign's fixed sentence; such a row offers no Approve. */
function view(row) {
  const email = typeof row.email === 'string' && row.email.length <= 320 ? row.email : null;
  return {
    id: row.id, email, fingerprint: typeof row.fingerprint === 'string' ? row.fingerprint : null,
    inviterChecked: row.inviterChecked === true, unusual: row.unusual === true,
    approvals: Array.isArray(row.signedBy) ? row.signedBy.length : 0, keySigned: row.keySigned === true,
    expiresAt: Number.isSafeInteger(row.expiresAt) ? row.expiresAt : null,
    refused: typeof row.refused === 'string' && row.refused ? row.refused : null,
  };
}

/** The computers waiting, as `{ ok: true, list }` (page-safe rows) or `{ ok: false, because }`. */
async function pending({ signing, send, dataRoot, deps } = {}) {
  if (!signing) return { ok: true, list: [] };
  let rows;
  try { rows = await es(deps).adminQueue({ adminId: signing.adminId, send, dataRoot }); }
  catch { return { ok: false, because: SAY.notRead }; }
  return { ok: true, list: rows.slice(0, MAX).map(view), rows: rows.slice(0, MAX) };
}

/**
 * Approve `shown` ({ id, fingerprint } as the page showed it). `signing` is adminkey.signingOpts(org).
 * Answers `{ ok, because, askAgain? }`, `because` always one of SAY's sentences.
 */
async function approve(shown, { signing, send, dataRoot, appDir, deps } = {}) {
  if (!signing) return { ok: false, because: SAY.noKey };
  if (!shown || typeof shown.id !== 'string' || !ID.test(shown.id) || typeof shown.fingerprint !== 'string') return { ok: false, because: SAY.changed };
  const now = await pending({ signing, send, dataRoot, deps });
  if (!now.ok) return { ok: false, because: now.because };
  const row = now.rows.find((r) => r.id === shown.id);
  if (!row) return { ok: false, because: SAY.gone };
  if (!row.prepared || row.refused) return { ok: false, because: SAY.refused };
  if (row.fingerprint !== shown.fingerprint) return { ok: false, because: SAY.changed };
  let answer;
  try {
    answer = await es(deps).approveAndSend(row.id, row.prepared, { ...signing, ...(appDir ? { appDir } : {}), send, dataRoot });
  } catch (err) {
    const m = String(err && err.message);
    if (/admin key helper is not installed/.test(m)) return { ok: false, because: SAY.noHelper };
    if (/^could not send the approval/.test(m)) return { ok: false, because: err.ended === true ? SAY.ended : SAY.notSent };
    // enrolsign.approve's own refusals about this computer's invite: the entry is not what was listed any more.
    if (/invite|you sent/.test(m)) return { ok: false, because: SAY.changed };
    // Anything else threw before or while signing (a cancelled Touch ID among them): nothing left this computer.
    return { ok: false, because: SAY.notSignedAsk, askAgain: true };
  }
  if (answer && answer.ok === true && answer.waiting === true) return { ok: true, because: SAY.waiting };
  if (answer && answer.ok === true) return { ok: true, because: SAY.added };
  return { ok: false, because: answer && answer.ended === true ? SAY.ended : SAY.notSent };
}

module.exports = { SAY, ID, on, view, pending, approve };
