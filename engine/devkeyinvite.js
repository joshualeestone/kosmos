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
 * An invite pasted on another member's computer: join() refuses it first, by the invite's email against this computer's,
 * before Kosmos+ is asked. When the emails match but the account ids do not, the coordinator builds bytes for the
 * calling account and devkeyenrol.deviceSign refuses bytes naming another member (engine/devkeyinvite-7116.test.js).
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
  noneUsable: 'None of your company\'s members can be sent an invite from here.',
  notYet: 'Kosmos+ cannot add computers to your company\'s list yet.',
  noKey: 'This computer has no admin key for this company, so it cannot invite a computer.',
  notAdmin: 'Kosmos+ says you are no longer an admin of this company, so you cannot invite a computer.',
  gone: 'That person is no longer a member of your company, so no invite was made.',
  unclear: 'Kosmos+ lists that person\'s email for another account too, so no invite was made.',
  badEmail: 'This computer cannot read that person\'s email, so no invite was made.',   // 2a round 14
  notSaved: 'The invite could not be saved on this computer, so none was made. Try again in a moment.',
  made: 'Send this invite to them. They paste it in Kosmos on their own computer, in Settings, Kosmos+. It works for one computer for 30 days, and for an hour once you approve that computer. It replaces any invite for them made on this computer before.',
  badInvite: 'That is not a computer invite from Kosmos. Copy the whole invite and paste it again.',
  otherCompany: 'That invite is for another company, not the one this computer is in.',
  notMine: 'That invite was made for another member or another company. Ask your admin for one made for you.',
  unreadable: 'Kosmos+ could not read the request this invite makes. Ask your admin for a new one.',   // 2b round 19: a start 400
  // Round 40: an admin can change a member's email (kosmos#11812) while this computer is still signed in with the old one.
  emailChanged: (theirs, ours) => 'That invite is for ' + theirs + ', and this computer is signed in to Kosmos+ as ' + ours + '. Ask your admin for one made for you. If your email was just changed, this computer picks up the new one by itself within a few minutes while Kosmos+ remote access is on; paste the invite again then.',
  noDeviceKey: 'This computer has no device key yet. Turn on Kosmos+ remote access on this computer first.',
  keyUnread: 'This computer\'s device key could not be read just now. Try again in a moment.',
  otherEmail: 'This computer\'s admin key was made for another Kosmos+ email, so it cannot invite a computer.',
  added: 'Added. This computer\'s key is now in your company\'s list.',
  again: 'That request did not go through. Paste the invite again.',
  // 2b round 5: no sign-in to send them to; turning on remote access saves the account's email (remote.js saveAccountEmail).
  noEmail: 'This computer does not know its Kosmos+ email yet, so it cannot tell whom this invite is for. Turn on Kosmos+ remote access on this computer, then paste the invite again.',
  // 2b round 15: re-approving cannot fix every kept refusal (a moved roster needs a new start), so pasting again is offered too.
  stillOpen: 'Kosmos+ has this computer\'s key but has not added it yet. Ask your admins to compare the key shown here and approve it again, or paste the invite again if that does not work.',
  unsure: 'Kosmos+ did not answer, so this computer\'s key may or may not have arrived. Paste the invite again to be sure.',
  unpaid: 'Your company\'s Kosmos+ plan is not active, so computers cannot be added right now.',
  notInCompany: 'Kosmos+ says this computer\'s account is not in this company.',
  notAllowed: 'This computer is not allowed on your account yet. Allow it from your other computer, then paste the invite again.',
  notAllowedFinal: 'Kosmos+ will not allow this computer on your account. Retire it from your account page and set it up again, then paste the invite again.',
  // 2b round 9: a refusal of this kind in words this computer does not know (or none); true whichever it is, no instruction.
  notAllowedUnknown: 'Kosmos+ has not allowed this computer on your account yet, so it cannot join your company from here.',
  adminNotAllowed: 'This computer is not allowed on your account yet. Allow it from your other computer, then try again.',
  adminNotAllowedFinal: 'Kosmos+ will not allow this computer on your account, so it cannot make invites.',
  // 2a round 13: an id this computer cannot put in an invite (its company's, or its admin key's): true, and no false cause.
  cannotMake: 'This computer cannot make an invite for this company.',
  // 2a round 9: a refusal of this kind in words this computer does not know; true whichever it is, and no instruction.
  adminNotAllowedUnknown: 'Kosmos+ has not allowed this computer on your account, so it cannot make invites from here.',
  // 2a round 9: the members read shares the relay's per-admin read limit with the waiting list (rosterroutes read_limit).
  readLimit: 'Kosmos+ has been asked about your company many times in the last few minutes. Try again in a few minutes.',
  newKeySig: 'Kosmos+ did not take this computer\'s signature. Paste the invite again to send a new one.',
  sent: 'Sent. Your admins check this key against the one shown here, then approve it. It waits up to 30 minutes; if it is not approved by then, paste the invite again.',
  already: 'This computer\'s key is already in your company\'s list.',
  // 2b round 10: an ended entry can leave the invite good (an expired nonce, say), so pasting again comes first.
  ended: 'Kosmos+ ended this computer\'s request. Paste the invite again; if it is refused again, ask your admin for a new one.',
  // 2b round 8: this computer refused the bytes start sent back; the request start stored lapses unsigned (plan, round 13).
  cannotUse: 'This computer could not use that invite, and the request it started will lapse. Ask your admin for a new one.',
  busy: 'Kosmos+ has too many requests like this one waiting right now. Try again later; it can take up to half an hour.',   // round 29; 2b round 7 and 8: the relay allows 4 starts per account per 30 minutes, and 30 calls per 10 minutes (call_limit, also a codeless 429): 409 room, 429 nonce_wait or devkey_member_wait
  notSent: 'Kosmos+ did not take this computer\'s request. Try again in a moment.',
  // 2b round 6: start stores the entry before it answers (devkeyroutes.rs start), so an answer that cannot be read was taken.
  unreadStart: 'Kosmos+ took this computer\'s request, but this computer could not read its answer, so its key was not signed. Paste the invite again.',
});

const es = (deps) => (deps && deps.enrolsign) || require('./enrolsign');

/** The one line a person sends. */
function encode({ org, member, inviter, code, email }) {
  if (typeof email !== 'string' || !EMAIL.test(email)) throw new Error('an invite names the member\'s email');   // decode refuses one without
  const body = JSON.stringify({ o: org, m: member, i: inviter, c: Buffer.from(code).toString('hex'), e: email });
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
  const { o, m, i, c, e } = v;
  if (typeof e !== 'string' || !EMAIL.test(e)) return null;   // every invite names its member's email (round 5)
  if (![o, m, i].every((x) => typeof x === 'string' && PLAIN.test(x))) return null;
  if (!ID.test(m)) return null;   // an account id, as enrolsign's idOk
  if (typeof c !== 'string' || !/^[0-9a-f]{32}$/.test(c)) return null;
  return { org: o, member: m, inviter: i, code: Buffer.from(c, 'hex'), email: e };
}

const MAX_MEMBERS = 500;   // a bound on what a coordinator can put in the page's list

/** The company's members an invite can be made for: `{ ok: true, list: [{ member, email }] }` or `{ ok: false, because }`. */
// 2a round 14: refusals that stay true however often the list is read again; only these take a shown invite away.
const FINAL_READ = new Set([SAY.otherEmail, SAY.noKey, SAY.notAdmin, SAY.unpaid, SAY.notInCompany, SAY.adminNotAllowedFinal]);
async function members(opts) {
  const r = await membersRead(opts);
  return r.ok === false && FINAL_READ.has(r.because) ? { ...r, final: true } : r;
}
async function membersRead({ signing, theirs, send, deps, all = false } = {}) {
  if (theirs) return { ok: false, because: SAY.otherEmail };
  if (!signing) return { ok: false, because: SAY.noKey };
  let rows;
  try { rows = await es(deps).members({ send }); }
  catch (err) {
    const c = err && err.code;
    // Round 30: a computer not yet allowed on its account (macs.rs held_refusal) is told so, never "try again".
    if (c === 'own_lineage') return { ok: false, because: err.lineageFinal === true ? SAY.adminNotAllowedFinal : err.lineageWaiting === true ? SAY.adminNotAllowed : SAY.adminNotAllowedUnknown };
    if (err && err.status === 429) return { ok: false, because: SAY.readLimit };
    return { ok: false, because: err && err.status === 404 ? SAY.notYet : c === 'org_not_admin' ? SAY.notAdmin : c === 'org_unpaid' ? SAY.unpaid : c === 'org_not_member' ? SAY.notInCompany : SAY.notRead };
  }
  // An email listed for two accounts is left out: the admin could not tell which one an invite is for.
  const emails = new Map();   // email -> the distinct accounts listed with it
  for (const r of rows) {
    if (!EMAIL.test(r.email)) continue;
    const k = r.email.toLowerCase();
    emails.set(k, (emails.get(k) || new Set()).add(r.accountId));
  }
  const seen = new Set();
  let list = [];
  const unclear = new Set();   // round 27: accounts left out only because their email is listed for another account too
  const badEmail = new Set();   // 2a round 11: accounts whose email this computer cannot read as one, said apart on the page
  for (const r of rows) {
    if (seen.has(r.accountId)) continue;
    if (!EMAIL.test(r.email)) { badEmail.add(r.accountId); continue; }
    if (emails.get(r.email.toLowerCase()).size !== 1) { unclear.add(r.accountId); continue; }
    seen.add(r.accountId);
    list.push({ member: r.accountId, email: r.email });
  }
  // 2a round 13: Kosmos+ lists the oldest members first (relay db.rs org_member_accounts, joined_at ascending), and the
  // newest are the ones an admin is likeliest to invite, so the page keeps the newest 500. invite() still looks in all.
  const capped = !all && list.length > MAX_MEMBERS;   // 2a round 17: said, so the page can tell a cut list from a whole one
  if (capped) list = list.slice(-MAX_MEMBERS);
  // Kosmos+ listed members, none usable here: trying again cannot help. Round 31: invite() reads unclear here too.
  if (rows.length && !list.length) return { ok: false, because: SAY.noneUsable, ...(all ? { unclear, unreadable: badEmail } : {}) };   // 2a round 15: unreadable too
  const left = new Set(rows.map((r) => r.accountId)).size - list.length;   // accounts past the page's 500, or not usable here
  // 2a round 11: why, by count. An account listed once with a bad email and once with a good one is listed, not counted.
  const twins = [...unclear].filter((id) => !seen.has(id)).length;
  const bad = [...badEmail].filter((id) => !seen.has(id) && !unclear.has(id)).length;
  return { ok: true, list, ...(left > 0 ? { leftOut: left } : {}), ...(twins > 0 ? { twins } : {}), ...(bad > 0 ? { badEmail: bad } : {}), ...(capped ? { capped: true } : {}), ...(all ? { unclear, unreadable: badEmail } : {}) };
}

/**
 * Make an invite for `member` (an account id the page was shown): read the members again, make and keep a new code
 * (replacing an earlier one for that member), and answer `{ ok: true, invite, email, because }` or `{ ok: false, because }`.
 */
// 2a round 18: invite()'s own lasting refusals say final too, as members() does.
async function invite(member, { org, signing, theirs, send, dataRoot, deps } = {}) {
  if (theirs) return { ok: false, because: SAY.otherEmail, final: true };
  if (!signing) return { ok: false, because: SAY.noKey, final: true };
  if (typeof org !== 'string' || !org) return { ok: false, because: SAY.cannotMake, final: true };   // 2a round 19: no false cause
  if (typeof member !== 'string' || !ID.test(member)) return { ok: false, because: SAY.gone };
  if (typeof signing.adminId !== 'string' || !PLAIN.test(signing.adminId)) return { ok: false, because: SAY.cannotMake, final: true };   // decode's own bound
  if (!PLAIN.test(org)) return { ok: false, because: SAY.cannotMake, final: true };
  const now = await members({ signing, send, deps, all: true });
  if (!now.ok) return { ok: false, because: now.unclear && now.unclear.has(member) ? SAY.unclear : now.unreadable && now.unreadable.has(member) ? SAY.badEmail : now.because, ...(now.final ? { final: true } : {}) };   // 2a round 16
  const row = now.list.find((r) => r.member === member);
  if (!row) return { ok: false, because: now.unclear && now.unclear.has(member) ? SAY.unclear : now.unreadable && now.unreadable.has(member) ? SAY.badEmail : SAY.gone };   // 2a round 14
  // Round 33: keepJoinCode is a synchronous read-modify-write, so two invites for two members never drop each
  // other's code; an async write there would need a lock.
  const code = require('./devkeyenrol').newJoinCode();
  try { es(deps).keepJoinCode(org, member, code, { dataRoot }); }
  catch { return { ok: false, because: SAY.notSaved }; }
  return { ok: true, invite: encode({ org, member, inviter: signing.adminId, code, email: row.email }), email: row.email, because: SAY.made };
}

// The key's fingerprint as both screens show it.
function fingerprintOf(d) {
  const se = require('./seadmin');
  return se.fingerprintDisplay(se.devkeyFingerprint(d.org, d.member, d.key));
}

/**
 * The member's computer: start this computer's request from a pasted invite. `org` is this computer's own company.
 * Answers `{ ok: true, fingerprint, because }` (the request waits for the admins) or `{ ok: false, because }`, with
 * `fingerprint` too when a refusal leaves the request open with this computer's key in it.
 */
async function join(text, { org, email, send, deviceKey, deps } = {}) {
  const inv = decode(text);
  if (!inv) return { ok: false, because: SAY.badInvite };
  if (typeof org !== 'string' || !org || inv.org !== org) return { ok: false, because: SAY.otherCompany };
  // A start replaces this account's own request waiting at Kosmos+, so an invite naming another email is refused before
  // asking. Nothing signs an invite: this catches one sent to the wrong person, not one made up.
  if (typeof email !== 'string' || !email.trim()) return { ok: false, because: SAY.noEmail };
  // Round 40: the refusal says both emails and the way out, since an admin may have changed this member's email.
  if (inv.email.toLowerCase() !== email.trim().toLowerCase()) return { ok: false, because: SAY.emailChanged(inv.email, email.trim()) };
  let r;
  try {
    r = await es(deps).startAndSign({ org, member: inv.member, joinCode: inv.code, inviterAdminId: inv.inviter, send, ...(deviceKey ? { deviceKey } : {}) });
  } catch (err) {
    const m = String(err && err.message);
    if (m === 'this computer\'s device key could not be read') return { ok: false, because: err.missing === true ? SAY.noDeviceKey : SAY.keyUnread };
    // 2b round 13: either half can happen. The company was checked against this computer's own record, but Kosmos+ builds
    // the bytes from the account's company now (devkeyroutes.rs start), which a stale record here can differ from.
    if (m === 'these bytes enrol a key for a different company or member') return { ok: false, because: SAY.notMine };
    // Bytes that can never be right for this invite: the same invite fails the same way every time.
    if (m === 'the enrolment names a different inviting admin from the one asked' || m === 'these bytes are not for the invite this computer joined with'
      || m === 'these bytes enrol a different key from this computer\'s' || m.startsWith('these bytes carry a nonce escrowd did not issue')) return { ok: false, because: SAY.cannotUse };   // 2b round 8: refused here, not by Kosmos+
    if (err && err.code === 'devkey_already_enrolled') return { ok: false, because: SAY.already };
    if (err && err.code === 'org_unpaid') return { ok: false, because: SAY.unpaid };
    if (err && err.code === 'org_not_member') return { ok: false, because: SAY.notInCompany };
    const st = err && Number.isSafeInteger(err.status) ? err.status : null;
    // enrolsign's sign refusals carry the entry's id (answerOf); a start refusal does not. The two routes give the same
    // status different meanings, so each is read on its own.
    if (err && err.id !== undefined) {
      if (err.notSent === true) return { ok: false, because: SAY.again };   // the signature never left this computer
      if (st === 404 || st === 409) return { ok: false, because: SAY.again };
      // Round 22, measured in the relay (devkeyroutes.rs sign): escrowd's verdict on the entry comes back in a 2xx with
      // `ended` (read below the catch). Every non-2xx is the coordinator refusing the call (a 429, a 403 org_not_admin), so
      // only a code with no status is read as the entry's. No tunnel sends that today (remote.js reads a refusal only
      // with a status; the relay always sends one): these branches are kept so a changed tunnel fails closed.
      const aboutEntry = st === null;
      if (aboutEntry && err.ended === true) return { ok: false, because: SAY.ended };
      if (aboutEntry && err.code === 'roster_new_key_signature') return { ok: false, because: SAY.newKeySig };   // round 25
      if (aboutEntry && err.ended === false && err.decoded) return { ok: false, fingerprint: fingerprintOf(err.decoded), because: SAY.stillOpen };
      // 2b round 7: a 5xx on sign can follow escrowd acting (devkeyroutes.rs sign drops the entry and answers 503), so it may have arrived.
      if (st !== null && st >= 500) return { ok: false, because: SAY.unsure };
      if (st === 429) return { ok: false, because: SAY.busy };   // 2b round 9: sign's call_limit, up to 10 minutes
      if (st !== null) return { ok: false, because: SAY.notSent };
      return { ok: false, because: err.code ? SAY.notSent : SAY.unsure };   // no answer at all: it may have arrived
    }
    if (st === 404) return { ok: false, because: SAY.notYet };
    if (st === 409 || st === 429) return { ok: false, because: SAY.busy };
    // Round 24, measured in the relay: start's own refusals carry no code, and a coded 4xx comes from the checks on the
    // calling computer and account (org.rs mac_caller, devkeyroutes.rs member_of), never from the invite. So none says
    // ask for a new invite. A computer not yet allowed on its account (macs.rs held_refusal) is told what to do.
    if (err && err.code === 'own_lineage') return { ok: false, because: err.lineageFinal === true ? SAY.notAllowedFinal : err.lineageWaiting === true ? SAY.notAllowed : SAY.notAllowedUnknown };   // 2a/2b round 9
    // 2b round 6: Kosmos+ answered the start, and what it sent could not be read or used.
    if (err && err.started === true) return { ok: false, because: SAY.unreadStart };
    // 2b round 1: a start that never left this computer (not connected, or signing in) says paste again, as sign's does.
    if (err && err.notSent === true) return { ok: false, because: SAY.again };
    // Round 30: a start that got no answer at all may have arrived (unsigned), as the sign path's unsure says.
    if (st === null && !(err && err.code) && !(err && err.notSent) && /: Kosmos\+ did not answer$/.test(m)) return { ok: false, because: SAY.unsure };
    // 2b round 16: a start 400 is the relay unable to read this enrolment (devkeyroutes.rs start), which fails the same way
    // every time: ask for a new invite, never try again.
    if (st === 400) return { ok: false, because: SAY.unreadable };   // 2b round 19: nothing was started, so no lapse to mention
    // A start with ended: true means escrowd issued no nonce, which turns on nothing in the invite: it falls here too.
    return { ok: false, because: SAY.notSent };
  }
  const fingerprint = fingerprintOf(r.decoded);
  // Round 31: since slice 1 refuses Approve until keySigned, this computer's signature is normally the first, so the
  // escrowd-verdict branches below (added, ended, stillOpen, newKeySig) fire only after an older admin signed early.
  // The coordinator's sign answer: { ok: true, waiting: true } while signatures are missing; escrowd's own answer once
  // it relayed the set ({ ok: true } accepted, or ok: false with a code), with `ended` saying whether the entry is gone.
  const a = r.answer && typeof r.answer === 'object' ? r.answer : {};
  if (a.ok === true && a.waiting === true) return { ok: true, fingerprint, because: SAY.sent };
  if (a.ok === true) return { ok: true, fingerprint, because: SAY.added };
  if (a.code === 'devkey_already_enrolled') return { ok: false, because: SAY.already };
  if (r.ended === true) return { ok: false, because: SAY.ended };
  // Refused, and the entry stays open at Kosmos+ with this computer's key in it: the admins can still see it, so the
  // key they compare is shown here too.
  // Round 25: the coordinator clears this computer's signature on this code (devkeyroutes.rs clear_for), so the admins
  // see the request waiting for this computer: a fresh paste, not the admins, moves it.
  if (a.code === 'roster_new_key_signature') return { ok: false, because: SAY.newKeySig };
  if (r.ended === false && typeof a.code === 'string') return { ok: false, fingerprint, because: SAY.stillOpen };
  return { ok: false, because: SAY.notSent };
}

module.exports = { PREFIX, SAY, ID, encode, decode, members, invite, join };
