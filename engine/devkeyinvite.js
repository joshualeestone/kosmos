'use strict';

/**
 * kosmos#7116 step 2, slice 2a (Mona Lisa): making a computer's invite, on the admin's computer. Slice 1
 * (engine/devkeyapprove.js) is the admins' approval; the member's computer pasting an invite to start the request it
 * approves is slice 2b.
 *
 *   - On an admin's computer (one holding this company's admin key): the company's members, as Kosmos+ lists them
 *     (enrolsign.members), and making an invite for one of them. A new 16-byte join code is kept on this computer by
 *     company and member account id (enrolsign.keepJoinCode, owner-only), and the invite a person sends is that code,
 *     the company, the member and this admin's id, as one line of text. Kept here, the code is what lets this computer
 *     check the request that comes back (slice 1's "You invited this computer").
 *   - decode() reads an invite back, as the member's computer will (slice 2b). It is here so the one invite format has
 *     one owner, and so this slice's tests read back exactly what an invite carries.
 *
 * Which account id belongs to which email is Kosmos+'s word.
 *
 * Off unless KOSMOS_ORG_DEVKEY_ENROL=1 (devkeyapprove.on): escrowd's confirms are off and restore is dark.
 * The page never gets a code except inside the invite it is shown to send.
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
  otherEmail: 'This computer\'s admin key was made for another Kosmos+ email, so it cannot invite a computer.',
  unpaid: 'Your company\'s Kosmos+ plan is not active, so computers cannot be added right now.',
  notInCompany: 'Kosmos+ says this computer\'s account is not in this company.',
  adminNotAllowed: 'This computer is not allowed on your account yet. Allow it from your other computer, then try again.',
  adminNotAllowedFinal: 'Kosmos+ will not allow this computer on your account, so it cannot make invites.',
  // 2a round 13: an id this computer cannot put in an invite (its company's, or its admin key's): true, and no false cause.
  cannotMake: 'This computer cannot make an invite for this company.',
  // 2a round 9: a refusal of this kind in words this computer does not know; true whichever it is, and no instruction.
  adminNotAllowedUnknown: 'Kosmos+ has not allowed this computer on your account, so it cannot make invites from here.',
  // 2a round 9: the members read shares the relay's per-admin read limit with the waiting list (rosterroutes read_limit).
  readLimit: 'Kosmos+ has been asked about your company many times in the last few minutes. Try again in a few minutes.',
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

module.exports = { PREFIX, SAY, ID, encode, decode, members, invite };
