'use strict';
/**
 * Federation on the board (#3311): the three calls the Add Project screen makes
 * (#3312), and the record of which local project is linked to which connection.
 *
 * 🔑 THE BOARD HOLDS NO ACCOUNT SESSION (#874), so it reaches the coordinator's
 * federation control plane only through this Mac's signature: remote.macRequest,
 * which runs the connector's `mac-request` verb against /v1/mac/federation/*.
 * The Mac acts for its own account; the coordinator applies the Kosmos+ gate.
 *
 * The link record lives in federation.json beside projects.json, keyed by the
 * local project id, so the projects schema is untouched:
 *   owner:  { role: 'owner',  ref, selfShared?, sealedOwn?, sealed? }   ref = the project_ref invites were minted with;
 *           sealed = a sealing invite was made for it, as the seal file also records (#4658);
 *           selfShared = an own code was made, so the owner's room seats this account's other computers (#4649);
 *           sealedOwn = the first own code was made while the room was sealed, so every own computer in it
 *           joined by a sealed (version 2) code (#4658)
 *   member: { role: 'member', edge_id, owner_handle, project_name, project_desc }
 *   self:   { role: 'self',   ref, project_name, project_created, sealed? }   another computer of the same
 *           account, joined by own code; its seat is `fed-room --own-project <ref>` (#4649); sealed = it
 *           joined by a sealed (version 2) code (#4658)
 * The owner's ref is what lets the owner's board find the project's room later
 * (the coordinator derives the room from owner account + ref).
 */
const fs = require('fs');
const path = require('path');
const store = require('./store');
const fedseal = require('./fedseal');

const FILE = 'federation.json';
const MAC_INVITE = '/v1/mac/federation/invite';
const MAC_VERIFY = '/v1/mac/federation/verify';
// kosmos#4648's route, shared with the switcher's reader so a rename cannot split them (#4699).
const computers = require('./account-computers');
const MAC_ACCOUNT_COMPUTERS = computers.ROUTE;

function file() {
  return path.join(store.ROOT, FILE);
}

/* ENOENT alone means "no links yet"; any other failure is refused, never read as
   empty, so a damaged file is not silently replaced by the next write (the
   projects.json rule). */
let lastReadOk = true;
function readLinks() {
  let raw;
  try {
    raw = fs.readFileSync(file(), 'utf8');
  } catch (err) {
    lastReadOk = !!(err && err.code === 'ENOENT');
    if (lastReadOk) return {};
    const e = new Error('we cannot read the connected-projects record on this computer right now');
    e.code = 'UNREADABLE';
    throw e;
  }
  try {
    const parsed = JSON.parse(raw);
    lastReadOk = !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
    if (lastReadOk) return parsed;
  } catch {
    lastReadOk = false;
  }
  const e = new Error('the connected-projects record is there but we cannot make sense of it');
  e.code = 'UNREADABLE';
  throw e;
}

function writeLinks(links) {
  if (!lastReadOk && fs.existsSync(file())) {
    const e = new Error('we will not overwrite the connected-projects record while we cannot read it');
    e.code = 'UNREADABLE';
    throw e;
  }
  fs.mkdirSync(store.ROOT, { recursive: true });
  store.saveFlushed(file(), JSON.stringify(links, null, 2));   // #5434 slice 20: flushed before the rename (a unique temp; the folder after on POSIX)
}

/* The last good read, so `linkFor` costs a stat rather than a read and parse.
   Every room post asks it (fedseats.post: is this room federated?), and almost
   none are. The copy is used only while the file's mtime and size are what
   they were when it was read: any change on disk, a damaged file included, is
   read again, so a damaged record is still reported and never hidden behind
   the copy. A failed read is never cached. */
let cached = null;
let cachedKey = null;
function diskKey() {
  try {
    const st = fs.statSync(file());
    return st.mtimeMs + ':' + st.size;
  } catch (err) {
    return (err && err.code === 'ENOENT') ? 'absent' : null;
  }
}
function links() {
  const key = diskKey();
  if (cached && key !== null && key === cachedKey) return cached;
  const read = readLinks();
  cached = read;
  cachedKey = key;
  return read;
}

function linkFor(projectId) {
  const all = links();
  return Object.prototype.hasOwnProperty.call(all, projectId) ? all[projectId] : null;
}

function recordLink(projectId, link) {
  const next = Object.assign({}, readLinks(), { [projectId]: link });
  writeLinks(next);
  cached = null;
  return link;
}

/** Drop a removed project's link, so nothing keeps looking for its seat. */
function forgetLink(projectId) {
  const all = readLinks();
  if (!Object.prototype.hasOwnProperty.call(all, projectId)) return false;
  delete all[projectId];
  writeLinks(all);
  cached = null;
  return true;
}

/* The snapshot the coordinator returned on verify, per edge, so `join` names the
   joined project from what the coordinator said rather than from the page. Held
   in memory: a restart between verify and join means verifying again, which is
   refused (the code is single-use) -- see joinSnapshot's caller for the answer. */
const verified = new Map();
/* A verify that is never followed by a join (the person walked away, or typed
   the code again) must not stay forever: a snapshot lasts this long, and at
   most this many are held, oldest dropped first. */
const SNAPSHOT_TTL_MS = 30 * 60 * 1000;
const SNAPSHOT_MAX = 32;

/* The page (pjFedMessage) turns a fixed `reason` into its own sentence and shows a
   generic line for anything else, so the coordinator's refusals are mapped to those
   reasons here. The patterns are the coordinator's own sentences
   (kosmos-relay coordinator/src/fed.rs verify_for); federation.test.js pins each
   one, and an unrecognised sentence keeps the page's safe fallback. */
const REASONS = [
  [/code is not valid/i, 'not-found'],
  [/code has expired/i, 'expired'],
  [/code has already been used/i, 'already-used'],
  [/already joined that project/i, 'double-join'],
  [/your own project/i, 'self-join'],
];
function reasonFor(sentence) {
  if (typeof sentence !== 'string') return null;
  for (const [re, reason] of REASONS) if (re.test(sentence)) return reason;
  return null;
}
/* kosmos#6681 (kosmos-relay fedbind-6639, S-11-fed): refusals the coordinator names by CODE, read from the refusal the
   tunnel prints (remote.refusalOf). Keyed on the code, not the sentence: a newer coordinator's words cannot unmap them. */
// Keyed by route (review 1): each code means something only where the coordinator sends it.
const CODE_REASONS = {
  verify: { federation_wrong_invitee: [409, 'wrong-invitee'] },   // the code was made for another address
  invite: {
    federation_invite_email: [400, 'bad-email'],                  // the address typed is not one
    federation_invites_full: [409, 'invites-full'],               // too many unused invites
  },
};
function codeRefusal(route, r) {
  const table = CODE_REASONS[route] || {};
  const code = r && r.refusal && typeof r.refusal.code === 'string' ? r.refusal.code : null;
  const hit = code && Object.prototype.hasOwnProperty.call(table, code) ? table[code] : null;
  return hit ? { status: hit[0], body: { reason: hit[1], error: r.because } } : null;
}
// kosmos#6681: the longest address an invite may be bound to, in BYTES (UTF-8), as the coordinator's
// `util::looks_like_email` counts it (an email address is at most 254).
const INVITE_EMAIL_MAX = 254;

const { externalName, INVISIBLE, byCodePoint } = require('./externalname');
const DESC_MAX = 1000;
// A project name is bounded by nameOk (200), and an owner handle is a Kosmos+ name
// (3 to 32 characters at the coordinator), kept with room to spare.
const NAME_MAX = 200;
const HANDLE_MAX = 64;

/* The coordinator caps a project_ref at 128 BYTES (invite and own-room-ticket alike,
   kosmos#4649), so the same bound here: a ref this board would accept but the
   coordinator refuse would make a project nobody can join. */
function refOk(v) {
  return typeof v === 'string' && v.length > 0 && Buffer.byteLength(v, 'utf8') <= 128;
}
/* A project NAME keeps the bound it had before refs were capped in bytes: a legal
   project name of 43 CJK characters is over 128 bytes and must still be invitable. */
function nameOk(v) {
  return typeof v === 'string' && v.length > 0 && v.length <= NAME_MAX;
}

/* kosmos#4649: a code that lets ANOTHER computer of the same account join this project's
   shared room. It carries the project's ref and name and the name of the computer that made it
   (kosmos#4699), and needs no secret: a seat in
   an own room is only ever minted for the caller's OWN account, so this code pasted on
   someone else's computer opens that account's own (empty) room, never this one. */
const OWN_PREFIX = 'kosmos-own:';
const OWN_CODE_MAX = 1024;
/* An own code's ref reaches the connector's command line (`--own-project <ref>`), and a pasted
   code is written by whoever made it, so it must look like a ref this board mints (a UUID):
   letters, digits, _ and -, never starting with -. */
const OWN_REF_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
/* kosmos#4699: an own code names the computer that made it (`from`, its Kosmos+ name: the first
   label of its address), so the computer it is pasted on can check that name against the computers
   of ITS OWN account. Without it, a code pasted on another account's computer was accepted: that
   computer got a project sitting alone in its own account's room, under a note saying it was shared.
   A name, not a secret: a code gets pasted around, and the name is already that computer's public
   address. */
const OWN_FROM_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** The Kosmos+ name of the computer at `address` (its first label), or null. */
function ownFromOf(address) {
  const label = typeof address === 'string' ? address.trim().toLowerCase().split('.')[0] : '';
  return OWN_FROM_RE.test(label) ? label : null;
}
/* The key an own-account join is held under between verify and join (never an edge id,
   which the coordinator mints as 32 hex characters). */
const OWN_KEY_PREFIX = 'own:';
/* Why no own code can be made for this project, or null when one can: 'guest' for a project joined from someone else;
   'sealed-not-in' for a computer joined by own code that does not hold the room's key. kosmos-relay#998: every own code
   is for a sealed room now, so a room shared with own computers before that gets no more codes: 'before-sealing' on
   the computer that first shared it (it can share the project again, in a new room: ownCode's `again`), and
   'before-sealing-other' on one that joined it. 'guests-before-sealing': an owner room with people from outside,
   invited before invites were sealed (no seal anywhere: every invite since #3728 marks its ref sealed); sealing it
   would lock them out and sharing it again would leave them behind, so it is not shared with own computers.
   'sealed-waiting': a sealed room with guests seated whose key this computer does not hold.
   Throws when the room's record cannot be read. */
function ownCodeRefusal(projectId) {
  const link = linkFor(projectId);
  if (!link) return null;
  if (link.role !== 'owner' && link.role !== 'self') return 'guest';
  const sealed = ownCodeSealed(projectId, link);
  if (link.role === 'owner') {
    const st = fedseal.roomState(projectId);   // an unreadable record throws here: no key is ever made over one
    /* A sealed room whose guests are seated (peers) but whose key this computer lost: a new key made here would be
       one those guests do not hold, so nothing is made until a guest's hello brings the room's key back. */
    /* Only a room no guest was ever invited into may have its key made (or made again) here. A guest-sealed room
       (its ref stashed by an invite, a link marked by an invite, or seated peers) whose key this computer does not
       hold waits for a guest's hello, as before: the room record can be lost, so its peers are not the only sign. */
    const guests = (refOk(link.ref) && fedseal.isSealedRef(link.ref) === true) || link.guestsSealed === true
      || (link.sealed === true && link.sealedOwn !== true) || !!(st && st.peers && Object.keys(st.peers).length);
    if (sealed && guests && !roomKeyHeld(st)) return 'sealed-waiting';
    if (sealed) return null;
    return link.selfShared === true ? 'before-sealing' : 'guests-before-sealing';
  }
  if (roomKeyHeld(fedseal.roomState(projectId))) return null;
  return sealed ? 'sealed-not-in' : 'before-sealing-other';
}
/** kosmos-relay#998: the own rooms on this computer that were shared before sealing and whose room has not been told so
    yet, as [{ projectId, note }], the note being the line its room gets. A record that cannot be read gives none (the next start asks again). */
const BEFORE_SEALING_NOTE = {
  'before-sealing': 'This project was shared with your other computers before sealing, so our relay can read its messages. To seal it, open this project\'s settings and press Add your other computer, then Share it again.',
  'before-sealing-other': 'This project was shared with your other computers before sealing, so our relay can read its messages. To seal it, share it again from the computer that first shared it. The new code makes a new copy of the project here; remove this one once the new one is in.',
};
function beforeSealingUntold() {
  let all;
  try { all = readLinks(); } catch { return []; }
  const out = [];
  for (const [projectId, link] of Object.entries(all)) {
    if (!link || link.toldBeforeSealing === true || (link.role !== 'owner' && link.role !== 'self')) continue;
    let why = null;
    try { why = ownCodeRefusal(projectId); } catch { why = null; }
    if (why === 'before-sealing' || why === 'before-sealing-other') out.push({ projectId, note: BEFORE_SEALING_NOTE[why] });
  }
  return out;
}
/** Writes the once-only line in each such room. `here(id)`: the link is this project's own (fedseats.linkFor, the #3851
    stamp check), so a link left by an earlier project of the same id is never told. A line that was not written is
    not marked told: the next start tries again. */
function tellBeforeSealing({ note, here }) {
  for (const old of beforeSealingUntold()) {
    try {
      if (!here(old.projectId)) continue;
      if (note(old.projectId, old.note)) markToldBeforeSealing(old.projectId);
    } catch { /* told on the next start instead */ }
  }
}
function markToldBeforeSealing(projectId) {
  const link = linkFor(projectId);
  if (link) recordLink(projectId, Object.assign({}, link, { toldBeforeSealing: true }));
}
/** kosmos-relay#998: the room's key, made by its owner when the project is first shared with the person's other
    computers (a guest's hello makes it otherwise, fedseats ownerHello), or made again when this computer lost it. Its
    number is the time in seconds, so a key made again is newer than any the others hold: they see they are behind and
    ask again (fedseats ownRejoin), where a second key under an old number could never be told apart. That rests on
    this computer's clock not having gone back since the first key. Only a room with no guests gets here
    (ownCodeRefusal's sealed-waiting). */
function makeRoomKey(projectId) {
  const st = fedseal.roomState(projectId);
  if (roomKeyHeld(st)) return;
  const epoch = Math.floor(Date.now() / 1000);
  fedseal.setRoomState(projectId, Object.assign({ peers: {} }, st && st.role === 'owner' ? st : {}, { role: 'owner', epoch, keys: { [epoch]: fedseal.randomSecret() } }));
}
/** Mark every owner link for `ref` as sealed (`sealed: true`). Throws on an unreadable or unwritable links record. */
function markOwnerSealed(ref) {
  for (const [id, l] of Object.entries(links())) {
    // guestsSealed (kosmos-relay#998): a room an own code sealed may be sealed for guests too; then its key is theirs.
    if (l && l.role === 'owner' && l.ref === ref && (l.sealed !== true || l.guestsSealed !== true)) recordLink(id, Object.assign({}, l, { sealed: true, guestsSealed: true }));
  }
}
/** Whether a room's seal record holds the key for its current epoch. The same test as fedseats' hasKey (fedseats
    requires this module, so it cannot be imported from there); keep the two the same. */
function roomKeyHeld(st) {
  return !!st && !!st.keys && Number.isInteger(st.epoch) && typeof st.keys[st.epoch] === 'string';
}
/** Whether an own code made here now is for a sealed room: the owner's room has handed out a
    sealing invite, or this computer (joined by own code) holds the room's sealed record. The link
    remembers it too (sealedOwn on the owner, sealed on a self link joined by a sealed code), so a
    lost seal file still reads as sealed (review 5). Throws when a record cannot be read, so no code
    is made rather than one that might be wrong. */
function ownCodeSealed(projectId, link) {
  if (!link) return false;
  if (link.role === 'owner') return link.sealed === true || link.sealedOwn === true || (refOk(link.ref) && fedseal.isSealedRef(link.ref) === true);
  if (link.role === 'self') {
    if (link.sealed === true) return true;
    // A record waiting for an unsealed room's answer (pendingClear, from a version 3 join) is not a sealed room.
    const st = fedseal.roomState(projectId);
    return !!(st && st.role === 'member' && st.ownComputer === true && st.pendingClear !== true && link.pendingClear !== true);
  }
  return false;
}
/** The code that lets another computer of this account join this project's room, or null when none can be made. The
    first one seals the room: the key is written before the link, so no moment has a shared room without one.
    `again`: a project shared before own rooms were sealed is shared in a NEW room (a new ref, its key from the start).
    Nothing that sits in the old room can follow into it without a new code and an Allow. */
function ownCode(projectId, projectName, from, { again = false } = {}) {
  // Before anything is recorded: a code that cannot name its maker is never made.
  if (typeof from !== 'string' || !OWN_FROM_RE.test(from)) return null;
  const refusal = ownCodeRefusal(projectId);
  const anew = refusal === 'before-sealing' && again === true;
  if (refusal && !anew) return null;
  const link = linkFor(projectId);
  let ref = link && !anew && OWN_REF_RE.test(String(link.ref)) ? link.ref : null;
  if (!ref && link && !anew) return null;   // a link whose room cannot be named
  if (!ref) ref = require('crypto').randomUUID();
  if (!link || link.role === 'owner') {
    const roomBefore = fedseal.roomState(projectId);
    try {
      // No link: any room state here was left by an earlier project of this id, and its key is not this project's.
      if (!link || anew) fedseal.forgetRoom(projectId);
      makeRoomKey(projectId);
      if (!link || anew) {
        recordLink(projectId, Object.assign({ role: 'owner', ref, selfShared: true, sealedOwn: true, sealed: true },
          link && link.project_created ? { project_created: link.project_created } : {}));
      } else if (link.selfShared !== true) {
        // Shared with the person's other computers from now on: the owner seats its own room even before a guest joins
        // (fedseats.ensure). sealedOwn: every own computer in it came in by a sealed code, so guests may be invited too.
        recordLink(projectId, Object.assign({}, link, { selfShared: true, sealedOwn: true, sealed: true }));
      }
    } catch (err) {
      /* The link was not written, so the room's state goes back to what it was: a new key left beside an old,
         unsealed link would read as sealed (ownCodeSealed) and let the next press hand out a code into the old room. */
      try { if (roomBefore) fedseal.setRoomState(projectId, roomBefore); else fedseal.forgetRoom(projectId); } catch { /* the throw below says it failed */ }
      throw err;
    }
  }
  // parseOwnCode refuses a code over OWN_CODE_MAX; the name is cut, by whole characters, to fit.
  let chars = Array.from(String(projectName || '').slice(0, NAME_MAX));
  // Version 2: a Kosmos older than #4658's sealed own join does not read it as an own code (parseOwnCode there takes
  // v 1 only), so it never joins by it. Versions 1 and 3 (unsealed rooms) are no longer made.
  const make = () => OWN_PREFIX + Buffer.from(JSON.stringify({ v: 2, ref, from, name: chars.join(''), sealed: true }), 'utf8').toString('base64url');
  let code = make();
  while (code.length > OWN_CODE_MAX && chars.length > 1) { chars = chars.slice(0, Math.floor(chars.length / 2)); code = make(); }
  return code;
}
// 🛑 kosmos#4658 slice 2 rests on this refusal: a computer let into an own room by an owner's clear (letIn) treats every
// unopenable envelope as noise afterwards, which is safe only while no sealing invite can reach a room shared this way.
// Lifting it for v1/v3-shared rooms must first re-decide letIn (engine/fedseats.js noteOwnSealed, adoptOwnClear).
/** Whether `ref` is a room this account's other computers sit in without knowing it may be sealed:
    an owner shared by an unsealed (version 1) code, or a project joined by one. A room whose own
    computers all came in by a sealed code (sealedOwn) is not, so guests may be invited to it.
    Throws on an unreadable links record. */
function selfSharedRef(ref) {
  return Object.values(links()).some((l) => l && ((l.role === 'owner' && l.selfShared === true && l.sealedOwn !== true) || l.role === 'self') && l.ref === ref);
}
/** Whether a project on this computer already sits in the own room `ref` (as owner or self). Throws on an unreadable links record. */
function ownRefHere(ref) {
  return Object.values(links()).some((l) => l && (l.role === 'self' || l.role === 'owner') && l.ref === ref);
}
/** kosmos#10502: whether a project on this computer is already the member end of edge `edgeId`. `projectHere(id)`, when
    given, says whether that project still exists: a link left behind by a project removed while the record could not be
    written must not refuse the join that brings it back. Throws on an unreadable links record. */
function memberEdgeHere(edgeId, projectHere) {
  return Object.entries(links()).some(([id, l]) => l && l.role === 'member' && l.edge_id === edgeId
    && (typeof projectHere !== 'function' || projectHere(id)));
}
/** The {ref, name, from} an own-account code carries, or null for anything else. `from` is null for a
    code made before #4699, which named no computer; verify refuses those. The format number did not
    change when `from` was added: a Kosmos that predates it reads a newer code as it always read codes
    (it ignores `from`), where a new number would have made it answer "that code was not recognised". */
function parseOwnCode(text) {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!t.startsWith(OWN_PREFIX) || t.length > OWN_CODE_MAX) return null;
  let o;
  try { o = JSON.parse(Buffer.from(t.slice(OWN_PREFIX.length), 'base64url').toString('utf8')); } catch { return null; }
  // Version 2 is a sealed room's code (#4658) and always says so; version 3 an unsealed room's (slice 2); version 1 an
  // older Kosmos's, parsed only so verify can say why it is refused. Anything else is not a code.
  const sealed = o && o.v === 2 && o.sealed === true;
  const v3 = o && o.v === 3 && o.sealed === undefined;
  if (!o || (o.v !== 1 && !sealed && !v3) || typeof o.ref !== 'string' || !OWN_REF_RE.test(o.ref) || typeof o.name !== 'string') return null;
  // A maker that is there but is not a name is a broken code; one that is absent is an older code (never a version 2 or 3 one).
  if (o.from !== undefined && (typeof o.from !== 'string' || !OWN_FROM_RE.test(o.from))) return null;
  if ((sealed || v3) && o.from === undefined) return null;
  const name = o.name.trim().slice(0, NAME_MAX);
  return name ? { ref: o.ref, name, from: o.from === undefined ? null : o.from, sealed, v: o.v } : null;
}

/* Why ownAccountNames could not answer when the Kosmos+ this computer is signed in to has an address
   computers cannot sit under (a localhost, an IP, a two-label host: a developer's or a test service).
   Asking again cannot change that, so uncheckedRefusal gives it its own sentence. */
const NO_COMPUTER_DOMAIN = 'the Kosmos+ address is not one computers can live under';

/** The Kosmos+ names of the computers on THIS computer's account, asked of the coordinator through
    the tunnel (signed with this computer's key, so it can only be this account's list). Never throws. */
async function ownAccountNames(remote) {
  let r;
  try { r = await remote.macRequest('POST', MAC_ACCOUNT_COMPUTERS, {}); } catch (err) { return { ok: false, because: String((err && err.message) || 'Kosmos+ did not answer') }; }
  if (!r || !r.ok) return { ok: false, because: (r && r.because) || 'Kosmos+ did not answer' };
  const rows = r.data && Array.isArray(r.data.computers) ? r.data.computers : null;
  if (!rows) return { ok: false, because: 'the Kosmos+ answer carried no computers' };
  /* Which rows count as this account's computers is account-computers.js's rule (one label under the
     computers' domain), the rule the "Your computers" menu uses: a row that menu would drop must not
     make a code pass here. The name compared is the first label of that address, the same derivation
     the maker used for `from` (a row's `name` is a separate field and need not be spelled alike). */
  let domain = null;
  try { domain = computers.computerDomain(remote.COORDINATOR()); } catch { domain = null; }
  if (!domain) return { ok: false, because: NO_COMPUTER_DOMAIN };
  const names = rows.filter((c) => c && computers.validAddress(c.address, domain)).map((c) => ownFromOf(c.address)).filter(Boolean);
  // This computer's own row is always in a real answer, so a list with no readable name is a list that
  // could not be read, not an account with no computers: "could not check", never "another account".
  if (!names.length) return { ok: false, because: 'the Kosmos+ answer named no computer' };
  return { ok: true, names };
}

/* kosmos#4699: why an own code could not be checked, in words the person can act on. Every sentence
   returned is written here: the raw cause (a path from a spawn failure, the tunnel's route and status,
   the coordinator's own words) goes to the log and never to the screen. */
function uncheckedRefusal(because) {
  // The tunnel prints its failure as `Error: ...`, and macRequest hands that line on as it came: strip
  // it, or the anchored match below never sees a real refusal (only a hand-written one in a test).
  const b = (typeof because === 'string' ? because : '').trim().replace(/^Error:\s*/, '');
  if (/not connected to Kosmos\+/.test(b)) {
    // "Not connected" is not signed in to Kosmos+ here (the same state fedseats' note names).
    return { status: 409, body: { reason: 'no-remote', error: 'Sign in to Kosmos+ again in Settings on this computer, then paste the code again.' } };
  }
  /* The one refusal with a way forward is recognised by the coordinator's CODE, which the tunnel prints
     inside the brackets, never by its sentence: this computer is itself still waiting to be allowed on
     the account (kosmos#4681). Any other refusal ("unknown mac", a clock skew) is not something the
     person can act on, so it gets the general sentence and the detail stays in the log. */
  // "Mac" or "computer": the connector's prefix is per platform (fedseats' MAC_LEVEL_REFUSAL, #4645).
  if (/^Kosmos\+ refused this (?:Mac|computer): .*\(HTTP \d+ on [^)]*, code own_lineage\)$/.test(b)) {
    return { status: 409, body: { reason: 'unchecked', error: 'This computer has not been allowed on your Kosmos+ account yet, so Kosmos cannot check this code. Kosmos on one of your other computers shows that this computer is asking: press Allow there, then paste the code again.' } };
  }
  // No computer of this Kosmos+ has an address to be named by, so no own code can ever be checked here.
  if (b === NO_COMPUTER_DOMAIN) {
    return { status: 409, body: { reason: 'unchecked', error: 'This computer is signed in to a Kosmos+ service that gives computers no address, so Kosmos cannot check that this code is from one of your computers. The project cannot be added here.' } };
  }
  // A connector older than the route can never sign it: trying again cannot help, updating can.
  if (/does not sign/.test(b)) {
    return { status: 409, body: { reason: 'unchecked', error: 'Kosmos on this computer is too old to check this code. Update Kosmos on this computer, then paste the code again.' } };
  }
  if (b) console.error('#4699: an own code could not be checked: ' + b.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300));
  return { status: 502, body: { reason: 'unchecked', error: 'Kosmos could not check that this code is from one of your computers. Try again in a moment.' } };
}

/** Mint an invite for a project the person is creating or owns. */
async function invite(remote, body) {
  const kind = body && body.invited_kind;
  if (!refOk(body && body.project_ref) || !nameOk(body && body.project_name) || (kind !== 'person' && kind !== 'agent')) {
    return { status: 400, body: { error: 'we could not read that request' } };
  }
  // The same bound a project's own description has here (projects.js), so nothing
  // longer than this Mac would keep leaves it.
  if (typeof body.project_desc === 'string' && body.project_desc.length > DESC_MAX) {
    return { status: 400, body: { error: 'that description is longer than ' + DESC_MAX + ' characters' } };
  }
  /* A sealing invite seals the room. This account's other computers that joined by an unsealed (version 1)
     own code hold no seal state and would keep posting in the clear, so a room shared that way is refused;
     one whose own computers all came in by a sealed code is not (selfSharedRef, #4658). An unreadable
     links record does not block an invite; the paths that read links report it. */
  let selfShared = false;
  try { selfShared = selfSharedRef(body.project_ref); } catch { selfShared = false; }
  if (selfShared) {
    return { status: 409, body: { reason: 'self-shared', error: 'This project is shared with your other computers, so it cannot be shared with other people yet.' } };
  }
  /* kosmos#6681 (S-11-fed): an optional address the code is bound to; only that account can redeem it. The coordinator
     checks it is an address by sign-in's rule; here only its type and length, so nothing unbounded is signed. */
  if (body.email !== undefined && body.email !== null && (typeof body.email !== 'string' || Buffer.byteLength(body.email.trim(), 'utf8') > INVITE_EMAIL_MAX)) {
    return { status: 400, body: { reason: 'bad-email', error: 'that is not an email address' } };
  }
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const req = { project_ref: body.project_ref, project_name: body.project_name, invited_kind: kind };
  if (typeof body.project_desc === 'string' && body.project_desc.trim()) req.project_desc = body.project_desc;
  if (email) req.email = email;
  const r = await remote.macRequest('POST', MAC_INVITE, req);
  if (!r.ok) return codeRefusal('invite', r) || { status: 502, body: { error: r.because } };
  if (!r.data || typeof r.data.code !== 'string') return { status: 502, body: { error: 'the connection service answered in a shape we could not read' } };
  /* #3728: the code's second half. The coordinator minted (and so has seen) the first
     half; `s` is made here, kept here, and travels only person to person. It is what
     lets the two boards pin each other's sealing keys without trusting us. An invite
     whose half cannot be kept is not handed out: it could never seal. */
  /* The invite's id ties a member's sealing key to the edge that member redeemed, so
     a revoke rotates exactly that member out. A coordinator that does not name it is
     older than this board: no sealing code is handed out rather than one whose
     member could never be revoked. */
  if (typeof r.data.invite_id !== 'string' || !r.data.invite_id) {
    return { status: 502, body: { error: 'The connection service is older than this Kosmos, so a sealed invite cannot be made yet. Try again later.' } };
  }
  // Checked again after the coordinator answered: an own code made meanwhile must not be sealed out.
  let sharedNow = false;
  try { sharedNow = selfSharedRef(body.project_ref); } catch { sharedNow = false; }
  if (sharedNow) {
    return { status: 409, body: { reason: 'self-shared', error: 'This project is shared with your other computers, so it cannot be shared with other people yet.' } };
  }
  const s = fedseal.randomSecret();
  try { fedseal.stashInvite(body.project_ref, { s, code: r.data.code, invite: r.data.invite_id }); } catch (err) {
    return { status: 500, body: { error: 'We could not keep this invite\'s key on this computer, so no code was made. Try again. (' + String((err && err.message) || 'unknown') + ')' } };
  }
  // #4658 (review 7): the owner link remembers the room is sealed too, so a lost seal file never makes it read as
  // unsealed (an own code, or the owner's own posts). Best effort: the seal file is the record of the seal.
  try { markOwnerSealed(body.project_ref); } catch { /* the seal file still holds it */ }
  // #4649: invite_id lets the owner's Members list tie this code to the connection redeemed from it.
  // kosmos#6708 review 1: the address the COORDINATOR bound the code to, when it says one (an older coordinator ignores
  // `email` and echoes none, and then the page must not promise a restriction that does not exist).
  // Review 2: and only one shaped like an address (no spaces), so a hostile echo cannot carry words into the text.
  // Review 3: no control or format character either (\p{C}: bidi, zero-width, tags), which \S lets through and which
  // would reorder the done step on screen; and no longer than an address can be. Both screens then show one string.
  const echo = r.data.email;
  const bound = typeof echo === 'string' && Buffer.byteLength(echo, 'utf8') <= INVITE_EMAIL_MAX
    && /^[^\s\p{C}]+@[^\s\p{C}]+$/u.test(echo) ? { email: echo } : {};
  return { status: 200, body: { code: r.data.code + '.' + s, expires_at: r.data.expires_at, invite_id: r.data.invite_id, ...bound } };
}

/** Redeem a code into a connection and show the owner's read-only snapshot. */
async function verify(remote, body, { projectHere } = {}) {   // projectHere: kosmos#10502, see memberEdgeHere
  const pasted = body && typeof body.code === 'string' ? body.code.trim() : '';
  /* kosmos#4649: a code from ANOTHER computer of this account ("add your other computer")
     is not an invite: nothing is redeemed with the coordinator. It becomes a `self` link
     at join, whose seat is this account's own room. Checked before the invite length
     bound, since it carries the project's name. */
  const own = parseOwnCode(pasted);
  if (own) {
    // The coordinator seats an own room only for a Kosmos Plus account.
    let plus = false;
    try { plus = remote.kosmosPlus() === true; } catch { plus = false; }
    if (!plus) {
      return { status: 403, body: { reason: 'not-plus', error: 'Joining your other computer\'s project needs Kosmos Plus on this computer. Sign in to Kosmos+ in Settings, under Kosmos+, then paste the code again.' } };
    }
    let here;
    try { here = ownRefHere(own.ref); } catch { return { status: 500, body: { error: 'Kosmos could not read which projects are shared on this computer. Try again in a moment.' } }; }
    if (here) return { status: 409, body: { reason: 'already_joined', error: 'This project is already on this computer.' } };
    /* kosmos#4699: only a code made on one of THIS account's computers. The own room a seat opens is
       always the caller's own account's, so another account's code leaked nothing, but it made a
       project that sat alone under a note saying it was shared. */
    // kosmos-relay#998: only a sealed room's code is joined by. Versions 1 and 3 come from an older Kosmos, whose room is
    // not sealed, so this computer would read and post in the clear there.
    if (!own.from || own.sealed !== true) {
      return { status: 409, body: { reason: 'old-code', error: 'This code was made by an older Kosmos. Update Kosmos on the computer that has the project, then press Add your other computer there for a new code.' } };
    }
    const key = OWN_KEY_PREFIX + own.ref;
    const mine = await ownAccountNames(remote);
    /* A check that could not be made says nothing about the code, so it leaves an earlier accepted
       check of the same room alone (another tab's join may be waiting on it; it expires by itself). */
    if (!mine.ok) return uncheckedRefusal(mine.because);
    if (!mine.names.includes(own.from)) {
      // The account said no: an earlier accepted check of the same room is forgotten, nothing is left to join with.
      verified.delete(key);
      return { status: 409, body: { reason: 'other-account', error: 'This code is from a computer that is not on this Kosmos+ account, so the project cannot be added here. Check that both computers are signed in to the same Kosmos+ account, then make a new code on the computer that has the project.' } };
    }
    const snap = { edge_id: key, own: true, project_name: externalName(own.name, NAME_MAX), project_desc: null, owner_handle: 'your other computer', sealed: true };
    verified.delete(key);
    verified.set(key, Object.assign({ at: Date.now(), ref: own.ref }, snap));
    while (verified.size > SNAPSHOT_MAX) verified.delete(verified.keys().next().value);
    return { status: 200, body: snap };
  }
  if (!pasted || pasted.length > 200) return { status: 400, body: { error: 'Paste the code you were given first.' } };
  // #3728: only the coordinator's half goes to the coordinator; `s` stays on this board.
  const { code, s: sealS } = fedseal.splitInviteCode(pasted);
  const r = await remote.macRequest('POST', MAC_VERIFY, { code });
  if (!r.ok) {
    const byCode = codeRefusal('verify', r);
    if (byCode) return byCode;
    const reason = reasonFor(r.because);
    return { status: reason ? 409 : 502, body: reason ? { reason, error: r.because } : { error: r.because } };
  }
  const d = r.data || {};
  if (typeof d.edge_id !== 'string' || typeof d.project_name !== 'string') {
    return { status: 502, body: { error: 'the connection service answered in a shape we could not read' } };
  }
  /* kosmos#10502: the coordinator gives a code back to the account that already spent it (its own edge), so a guest
     whose verify was lost (30 minutes, a restart, another window) can still join. A project on this computer already on
     that edge is the one they have: a second Join would make a second copy of the same room.
     Open on an unreadable record: it says nothing either way, the code is already spent by now, and the join reads and
     writes that record itself. */
  let joinedHere = false;
  try { joinedHere = memberEdgeHere(d.edge_id, projectHere); } catch { joinedHere = false; }
  if (joinedHere) return { status: 409, body: { reason: 'already_joined', error: 'This project is already on this computer.' } };
  // Bounded like everything else that arrives from outside: the name as a ref,
  // the description as a project's own (DESC_MAX), the handle as a name.
  // By code point, like every outside name and body (never half a character).
  const bound = (v, max) => (typeof v === 'string' && v ? byCodePoint(v, max) : null);
  const snap = {
    edge_id: d.edge_id,
    // Shown on the join screen and made this project's name: cleaned as every
    // outside name is, so it cannot display reversed or pass for a local one.
    project_name: externalName(d.project_name, NAME_MAX),
    // Paragraphs are kept (newlines), but format characters and other controls go,
    // as they do from every outside name: bidi overrides and zero-widths could make
    // the join screen show something other than what was sent.
    project_desc: bound(typeof d.project_desc === 'string'
      ? d.project_desc.replace(/\p{Cf}/gu, '').replace(INVISIBLE, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
      : d.project_desc, DESC_MAX),
    // Shown as the trusted "Shared by": cleaned like every outside name, not
    // only bounded, so it does not rest on the coordinator's handle rules alone.
    owner_handle: typeof d.owner_handle === 'string' && d.owner_handle ? externalName(d.owner_handle, HANDLE_MAX) || null : null,
  };
  verified.delete(d.edge_id);
  // seal_s is held for the join and never returned to the page.
  verified.set(d.edge_id, Object.assign({ at: Date.now(), seal_s: sealS, seal_code: sealS ? code : null }, snap));
  while (verified.size > SNAPSHOT_MAX) verified.delete(verified.keys().next().value);
  return { status: 200, body: snap };
}

/** The verified snapshot for an edge, or null if this board did not verify it. */
function joinSnapshot(edgeId) {
  if (typeof edgeId !== 'string' || !verified.has(edgeId)) return null;
  const held = verified.get(edgeId);
  if (Date.now() - held.at > SNAPSHOT_TTL_MS) { verified.delete(edgeId); return null; }
  const { at, ...snap } = held;
  return snap;   // includes seal_s and seal_code (#3728): the join route keeps them, and sends them nowhere
}

function forgetSnapshot(edgeId) {
  verified.delete(edgeId);
}

/* #4649 pilot walk: is this project's room shared across computers? A join from this account's other computer
   ('self'), a join from another account ('member'), or an owner who made an own code (selfShared). The room's empty
   line reads it: posting works there even with no agents on this computer. Pure, from the link alone. */
function sharedRoomOf(link) {
  if (!link || typeof link !== 'object') return false;
  return link.role === 'self' || link.role === 'member' || (link.role === 'owner' && link.selfShared === true);
}

module.exports = {
  memberEdgeHere, // kosmos#10502: the join's own check
  sharedRoomOf,
  beforeSealingUntold, markToldBeforeSealing, tellBeforeSealing,   // kosmos-relay#998
  ownCode, ownCodeRefusal, ownCodeSealed, ownRefHere, parseOwnCode, ownFromOf, OWN_PREFIX,
  FILE, MAC_INVITE, MAC_VERIFY,
  invite, verify, joinSnapshot, forgetSnapshot, linkFor, recordLink, forgetLink, readLinks, reasonFor, refOk,
  SNAPSHOT_TTL_MS, SNAPSHOT_MAX, NAME_MAX, DESC_MAX, HANDLE_MAX,
  codeRefusal, INVITE_EMAIL_MAX,   // kosmos#6681
};
