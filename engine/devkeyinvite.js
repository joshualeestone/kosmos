'use strict';

/**
 * kosmos#7116 step 2, slice 2 (Mona Lisa): a computer's invite, both ends of it. Slice 1 (engine/devkeyapprove.js) is
 * the admins' approval; this is what starts a request for it to approve.
 *
 *   - On an admin's computer (one holding this company's admin key): the company's members, as Kosmos+ lists them
 *     (enrolsign.members), and making an invite for one of them. A new 16-byte join code is kept on this computer by
 *     company and member account id (enrolsign.keepJoinCode, owner-only), and the invite a person sends is that code,
 *     the company, the member and this admin's id, as one line of text. Kept here, the code is what lets this computer
 *     check the request that comes back (slice 1's "You invited this computer").
 *   - On the member's computer: the invite pasted in. It must be for this computer's own company; then this computer
 *     starts and signs its request with its own device key (enrolsign.startAndSign) and shows its key's fingerprint,
 *     the one the admins compare before approving.
 *
 * An invite pasted on another member's computer: the coordinator builds bytes for the calling account, and
 * devkeyenrol.deviceSign refuses bytes naming a member other than the invite's (engine/devkeyinvite-7116.test.js).
 * Which account id belongs to which email is Kosmos+'s word, as the member in the bytes is.
 *
 * Off unless KOSMOS_ORG_DEVKEY_ENROL=1 (devkeyapprove.on): escrowd's confirms are off and restore is dark.
 * The page never gets a code except inside the invite it is shown to send, and never any device key material.
 */

const PREFIX = 'kosmos-computer-invite-1.';
const MAX_TEXT = 2048;
const PLAIN = /^[\x21-\x7e]{1,128}$/;   // the coordinator's plain_id: printable ASCII, no spaces, bounded
const EMAIL = /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;   // as devkeyapprove's
const ID = /^[A-Za-z0-9_-]{1,128}$/;

const SAY = Object.freeze({
  notRead: 'Kosmos+ could not be asked for your company\'s members. Try again in a moment.',
  notYet: 'Kosmos+ cannot add computers to your company\'s list yet.',
  noKey: 'This computer has no admin key for this company, so it cannot invite a computer.',
  notAdmin: 'Kosmos+ says you are no longer an admin of this company, so you cannot invite a computer.',
  gone: 'That person is no longer a member of your company, so no invite was made.',
  notSaved: 'The invite could not be saved on this computer, so none was made. Try again in a moment.',
  made: 'Send this invite to them. They paste it in Kosmos on their own computer, in Settings, Kosmos+. It works for one computer.',
  badInvite: 'That is not a computer invite from Kosmos. Copy the whole invite and paste it again.',
  otherCompany: 'That invite is for another company, not the one this computer is in.',
  notMine: 'That invite was made for another member. Ask your admin for one made for you.',
  noDeviceKey: 'This computer has no device key yet. Turn on Kosmos+ remote access on this computer first.',
  keyUnread: 'This computer\'s device key could not be read just now. Try again in a moment.',
  otherEmail: 'This computer\'s admin key was made for another Kosmos+ email, so it cannot invite a computer.',
  added: 'Added. This computer\'s key is now in your company\'s list.',
  sent: 'Sent. Your admins check this key against the one shown here, then approve it.',
  already: 'This computer\'s key is already in your company\'s list.',
  ended: 'Kosmos+ refused that invite. Ask your admin for a new one.',
  busy: 'Too many computers are waiting to be added right now. Try again later.',
  notSent: 'Kosmos+ did not take this computer\'s request. Try again in a moment.',
});

const es = (deps) => (deps && deps.enrolsign) || require('./enrolsign');

/** The one line a person sends. */
function encode({ org, member, inviter, code }) {
  const body = JSON.stringify({ o: org, m: member, i: inviter, c: Buffer.from(code).toString('hex') });
  return PREFIX + Buffer.from(body, 'utf8').toString('base64url');
}

/** A pasted invite, or null. Spaces and line breaks a mail program adds are ignored. */
function decode(text) {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
  const t = text.replace(/\s+/g, '');
  if (!t.startsWith(PREFIX)) return null;
  const rest = t.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(rest)) return null;
  let v;
  try { v = JSON.parse(Buffer.from(rest, 'base64url').toString('utf8')); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { o, m, i, c } = v;
  if (![o, m, i].every((x) => typeof x === 'string' && PLAIN.test(x))) return null;
  if (!ID.test(m)) return null;   // an account id, as enrolsign's idOk
  if (typeof c !== 'string' || !/^[0-9a-f]{32}$/.test(c)) return null;
  return { org: o, member: m, inviter: i, code: Buffer.from(c, 'hex') };
}

const quiet = (err) => err && (err.status === 404);
const MAX_MEMBERS = 500;   // a bound on what a coordinator can put in the page's list

/** The company's members an invite can be made for: `{ ok: true, list: [{ member, email }] }` or `{ ok: false, because }`. */
async function members({ signing, theirs, send, deps } = {}) {
  if (theirs) return { ok: false, because: SAY.otherEmail };
  if (!signing) return { ok: false, because: SAY.noKey };
  let rows;
  try { rows = await es(deps).members({ send }); }
  catch (err) { return { ok: false, because: quiet(err) ? SAY.notYet : err && err.code === 'org_not_admin' ? SAY.notAdmin : SAY.notRead }; }
  const seen = new Set();
  const list = [];
  for (const r of rows) {
    if (list.length >= MAX_MEMBERS) break;
    if (seen.has(r.accountId) || !EMAIL.test(r.email)) continue;
    seen.add(r.accountId);
    list.push({ member: r.accountId, email: r.email });
  }
  return { ok: true, list };
}

/**
 * Make an invite for `member` (an account id the page was shown): read the members again, make and keep a new code
 * (replacing an earlier one for that member), and answer `{ ok: true, invite, email, because }` or `{ ok: false, because }`.
 */
async function invite(member, { org, signing, theirs, send, dataRoot, deps } = {}) {
  if (theirs) return { ok: false, because: SAY.otherEmail };
  if (!signing) return { ok: false, because: SAY.noKey };
  if (typeof org !== 'string' || !org || typeof member !== 'string' || !ID.test(member)) return { ok: false, because: SAY.gone };
  const now = await members({ signing, send, deps });
  if (!now.ok) return { ok: false, because: now.because };
  const row = now.list.find((r) => r.member === member);
  if (!row) return { ok: false, because: SAY.gone };
  const code = require('./devkeyenrol').newJoinCode();
  try { es(deps).keepJoinCode(org, member, code, { dataRoot }); }
  catch { return { ok: false, because: SAY.notSaved }; }
  return { ok: true, invite: encode({ org, member, inviter: signing.adminId, code }), email: row.email, because: SAY.made };
}

/**
 * The member's computer: start this computer's request from a pasted invite. `org` is this computer's own company.
 * Answers `{ ok: true, fingerprint, because }` (the request waits for the admins) or `{ ok: false, because }`.
 */
async function join(text, { org, send, deviceKey, deps } = {}) {
  const inv = decode(text);
  if (!inv) return { ok: false, because: SAY.badInvite };
  if (typeof org !== 'string' || !org || inv.org !== org) return { ok: false, because: SAY.otherCompany };
  let r;
  try {
    r = await es(deps).startAndSign({ org, member: inv.member, joinCode: inv.code, inviterAdminId: inv.inviter, send, ...(deviceKey ? { deviceKey } : {}) });
  } catch (err) {
    const m = String(err && err.message);
    if (m === 'this computer\'s device key could not be read') return { ok: false, because: err.missing === true ? SAY.noDeviceKey : SAY.keyUnread };
    if (m === 'these bytes enrol a key for a different company or member') return { ok: false, because: SAY.notMine };
    if (err && err.code === 'devkey_already_enrolled') return { ok: false, because: SAY.already };
    if (err && err.status === 404) return { ok: false, because: SAY.notYet };
    if (err && (err.status === 409 || err.status === 429)) return { ok: false, because: SAY.busy };
    if (err && err.ended === true) return { ok: false, because: SAY.ended };
    // A start refused with a code (a 4xx other than the ones above): trying the same invite again cannot help.
    if (err && typeof err.code === 'string' && Number.isSafeInteger(err.status) && err.status >= 400 && err.status < 500) return { ok: false, because: SAY.ended };
    return { ok: false, because: SAY.notSent };
  }
  const se = require('./seadmin');
  const fingerprint = se.fingerprintDisplay(se.devkeyFingerprint(r.decoded.org, r.decoded.member, r.decoded.key));
  // The coordinator's sign answer: { ok: true, waiting: true } while signatures are missing; escrowd's own answer once
  // it relayed the set ({ ok: true } accepted, or ok: false with a code), with `ended` saying whether the entry is gone.
  const a = r.answer && typeof r.answer === 'object' ? r.answer : {};
  if (a.ok === true && a.waiting === true) return { ok: true, fingerprint, because: SAY.sent };
  if (a.ok === true) return { ok: true, fingerprint, because: SAY.added };
  if (a.code === 'devkey_already_enrolled') return { ok: false, because: SAY.already };
  if (r.ended === true) return { ok: false, because: SAY.ended };
  return { ok: false, because: SAY.notSent };
}

module.exports = { PREFIX, SAY, ID, encode, decode, members, invite, join };
