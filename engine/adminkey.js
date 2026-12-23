'use strict';

/**
 * kosmos#7892 slice 1: this Mac's Secure Enclave admin key, made from the app with a person at the screen.
 *
 * What it does, and why each part is here:
 *   - make() asks this app's own kosmos-se (enrolsign.helperPath, never a path a page or the coordinator gives) for a
 *     PRESENCE key, so every later signature needs Touch ID or the Mac's password. It runs off the event loop
 *     (seadmin.createKey is async). Whether making the key shows a prompt is not measured (#7892 gate 6).
 *   - It returns a seed-roster entry in the shape of the console's firstAdminEntry (relay console-bundle
 *     roster-flow.js), with key type se-p256 and no credential id, and the code is seadmin.adminFingerprint in four
 *     groups of 8 hex. adminId and personId are the email the caller passes, trimmed and lowercased.
 *     The operator seeds the list from that entry after reading the code back with the person (#8194's ceremony).
 *   - It keeps a record of the key, owner-only, so a later approval on this Mac (a later slice) can sign with the right key
 *     file, as the right admin id, and refuse a key file that holds any other key (seadmin.sign's expectedKey).
 *
 * Each attempt writes its own key file name, so a failed attempt never blocks the next (kosmos-se refuses to overwrite
 * a key file).
 *
 * Errors are fixed sentences only: a helper error, a write error or a parse error never reaches the screen with a path
 * or argv in it (#7892's last gate).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const se = require('./seadmin');

/* Undefined on win32 (#1732 fs-const-platform-flag): captured here and ORed in undefined-safe. Where it is missing,
   read() asks lstat about a link before opening instead. */
const NOFOLLOW = fs.constants.O_NOFOLLOW;
const RECORD = 'admin-key.json';
const KEY_DIR = 'admin-key';
// kosmos#7892 slice 2: where setAside() moves a record and its key files. Moved, never deleted: a Secure Enclave key
// file cannot be made again, so removing one is not something this screen does; support can restore it from here.
const ASIDE_DIR = 'admin-key-set-aside';
// seed-roster's ids: 1 to 128 printable ASCII characters, no spaces (the console's SEED_ID, app.js), and no leading
// hyphen for the company, which seed-roster would read as an option.
const SEED_ID = /^[\x21-\x7e]{1,128}$/;

const SAY = {
  noHelper: 'This Kosmos cannot make an admin key: its admin key helper is not installed. Update Kosmos and try again.',
  badOrg: 'This computer\'s company cannot be named on an admin list, so no key was made. Contact Kosmos support.',
  badEmail: 'This computer\'s sign-in email cannot be used for an admin, so no key was made. Contact Kosmos support.',
  signIn: 'Finish signing in to Kosmos+ on this computer first, then make your admin key.',
  already: 'This computer already has an admin key for your company.',
  otherOrg: 'This computer already has an admin key for another company. Setting it aside takes it out of use here (it is kept, not deleted) so you can make one for your company.',
  busy: 'An admin key is already being made on this computer. Finish that one first.',
  unreadable: 'The admin key saved on this computer could not be read. Set it aside to make a new one.',
  notSaved: 'A key was made, but it could not be saved on this computer, so it will not be used. Try again.',
  keyGone: 'The file of this computer\'s admin key is gone, so it cannot approve anything. Do not send its entry. Set it aside to make a new one.',
  // kosmos#11786: kept under an email that is not the Kosmos+ account this computer is signed in to.
  otherAccount: 'This computer\'s admin key was made for another Kosmos+ email, not the account this computer is signed in to. Do not send its entry. Setting it aside takes it out of use here (it is kept, not deleted) so you can make one for your account.',
  // Slice 2: setAside() moves, never deletes, so a failure leaves whatever did not move where it was.
  asideFailed: 'The admin key could not be set aside. Nothing was deleted. Try again.',
  aside: 'The admin key is set aside. You can make a new one.',
  // Slice 3 (round 8 of slice 2): a build with no kosmos-se cannot make a key, so its lines promise no new one.
  asideNoMake: 'The admin key is set aside. This Kosmos cannot make admin keys.',
  otherOrgNoMake: 'This computer already has an admin key for another company. Setting it aside takes it out of use here (it is kept, not deleted). This Kosmos cannot make admin keys.',
  unreadableNoMake: 'The admin key saved on this computer could not be read. Setting it aside takes it out of use here (it is kept, not deleted). This Kosmos cannot make admin keys.',
  keyGoneNoMake: 'The file of this computer\'s admin key is gone, so it cannot approve anything. Do not send its entry. Setting it aside takes it out of use here. This Kosmos cannot make admin keys.',
  otherAccountNoMake: 'This computer\'s admin key was made for another Kosmos+ email, not the account this computer is signed in to. Do not send its entry. Setting it aside takes it out of use here (it is kept, not deleted). This Kosmos cannot make admin keys.',
  // kosmos#10826 item 3: on a computer that is not an admin's, the same lines promise no new key either.
  asideMember: 'The admin key is set aside. Only your company\'s admins make admin keys.',
  otherOrgMember: 'This computer already has an admin key for another company. Setting it aside takes it out of use here (it is kept, not deleted). Only your company\'s admins make admin keys.',
  unreadableMember: 'The admin key saved on this computer could not be read. Setting it aside takes it out of use here (it is kept, not deleted). Only your company\'s admins make admin keys.',
  keyGoneMember: 'The file of this computer\'s admin key is gone, so it cannot approve anything. Do not send its entry. Setting it aside takes it out of use here. Only your company\'s admins make admin keys.',
  otherAccountMember: 'This computer\'s admin key was made for another Kosmos+ email, not the account this computer is signed in to. Do not send its entry. Setting it aside takes it out of use here (it is kept, not deleted). Only your company\'s admins make admin keys.',
};

/* Slice 3: the same stuck-state line, said without the promise of a new key when this build cannot make one. Only the
   screen's copy changes: server.js still decides what is stuck (and what may be set aside) from the plain SAY line. */
function withoutMake(line, canMake, admin = true) {
  // kosmos#10826 item 3: a computer that is not an admin's is offered no key, so its lines promise none.
  if (canMake && !admin) {
    return line === SAY.otherOrg ? SAY.otherOrgMember : line === SAY.unreadable ? SAY.unreadableMember
      : line === SAY.keyGone ? SAY.keyGoneMember : line === SAY.otherAccount ? SAY.otherAccountMember
        : line === SAY.aside ? SAY.asideMember : line;
  }
  if (canMake) return line;
  return line === SAY.otherOrg ? SAY.otherOrgNoMake : line === SAY.unreadable ? SAY.unreadableNoMake
    : line === SAY.keyGone ? SAY.keyGoneNoMake : line === SAY.otherAccount ? SAY.otherAccountNoMake
      : line === SAY.aside ? SAY.asideNoMake : line;
}

/* The admin id an email makes, as kosmos-relay coordinator/src/util.rs normalize_email does: trim, then ASCII lowercase
   only. make() names a key with it, and kosmos#11786 compares a kept key's adminId with it. */
function adminIdOf(email) {
  return String(email).trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/* kosmos#11786: a kept key (or signingOpts' answer) named for another email than `email`, the signed-in account's.
   No email (signed out, or blank) is nothing to compare, so false, as make() treats it as not signed in. */
function otherAccount(kept, email) {
  const id = adminIdOf(email || '');
  return !!id && !!kept && id !== kept.adminId;
}

function root(dataRoot) { return dataRoot || require('./store').ROOT; }   // store exposes ROOT, a string; there is no root()
function recordFile(dataRoot) { return path.join(root(dataRoot), RECORD); }

/** The record, or null when there is none. A record that is a link, not JSON, or the wrong shape is damage: refused. */
function read({ dataRoot } = {}) {
  const file = recordFile(dataRoot);
  let raw, fd = null;
  try {
    // Review 5: one open that refuses a link (O_NOFOLLOW), then the checks on what was opened, so nothing can be swapped
    // in between a check and the read.
    if (!NOFOLLOW && fs.lstatSync(file).isSymbolicLink()) throw new Error('a link');   // no kernel flag here: ask first
    fd = fs.openSync(file, fs.constants.O_RDONLY | (NOFOLLOW || 0));
    if (!fs.fstatSync(fd).isFile()) throw new Error('damaged');
    raw = fs.readFileSync(fd, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw new Error(SAY.unreadable);
  } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* closed */ } }
  let r;
  try { r = JSON.parse(raw); } catch { throw new Error(SAY.unreadable); }
  const ok = r && typeof r === 'object' && r.v === 1 && SEED_ID.test(r.org || '') && SEED_ID.test(r.adminId || '')
    && r.personId === r.adminId && r.keyType === 'se-p256' && /^04[0-9a-f]{128}$/.test(r.key || '')
    && /^admin-[0-9a-f]{16}\.key$/.test(r.keyFile || '') && Number.isFinite(r.createdAt);
  // Review 4: the same company rule make() applies, so a hand-edited record cannot hand a later approval an id it would refuse.
  if (!ok || r.org.startsWith('-')) throw new Error(SAY.unreadable);
  return r;
}

function adminOf(r) {
  return { adminId: r.adminId, personId: r.personId, keyType: r.keyType, key: Buffer.from(r.key, 'hex'), credentialId: Buffer.alloc(0) };
}

/** What the screen shows: the company, the admin id, the code to read aloud, and the entry the operator seeds. */
function view(r) {
  const a = adminOf(r);
  return {
    org: r.org,
    adminId: r.adminId,
    code: se.fingerprintDisplay(se.adminFingerprint(r.org, a)),
    createdAt: r.createdAt,
    // The console's firstAdminEntry shape, byte for byte: base64url key, empty credential id, empty fingerprint.
    entry: { adminId: a.adminId, personId: a.personId, keyType: a.keyType, key: a.key.toString('base64url'), credentialId: '', fingerprint: '' },
  };
}

/* Review 1: only a phrase seadmin is known to write reaches the screen; anything else (an fs or type error, whose
   message can carry a path) becomes the generic sentence. The Enclave's own description after a known start is cut. */
const HELPER_KNOWN = new Set([...se.HELPER_SAYS, 'the admin key helper failed', 'the admin key helper is not installed',
  'the admin key helper cannot be run', 'kosmos-se did not finish in time (a presence key waits for the person)']);
function helperSaid(err) {
  const m = String(err && err.message || '');
  const known = HELPER_KNOWN.has(m) ? m : se.HELPER_SAYS_PREFIX.find((p) => m === p || m.startsWith(p + ' (')) || 'the admin key helper failed';
  return 'No admin key was made: ' + known + '.';
}

let making = null;

/**
 * Make this Mac's admin key for `org` as `email`. `presence: false` exists for tests only (nobody can answer a prompt
 * there); the board never passes it.
 */
async function make({ org, email, appDir, dataRoot, presence = true, now = Date.now() } = {}) {
  if (typeof org !== 'string' || !SEED_ID.test(org) || org.startsWith('-')) throw new Error(SAY.badOrg);
  if (typeof email !== 'string' || !email.trim()) throw new Error(SAY.signIn);
  email = adminIdOf(email);
  if (!SEED_ID.test(email)) throw new Error(SAY.badEmail);
  if (making) throw new Error(SAY.busy);
  const have = read({ dataRoot });
  if (have) throw new Error(have.org === org ? SAY.already : SAY.otherOrg);
  const helper = require('./enrolsign').helperPath(appDir);
  if (!helper) throw new Error(SAY.noHelper);
  const dir = path.join(root(dataRoot), KEY_DIR);
  const name = 'admin-' + crypto.randomBytes(8).toString('hex') + '.key';
  making = (async () => {
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { throw new Error(SAY.notSaved); }
    let pub;
    try { pub = await se.createKey({ helper, keyFile: path.join(dir, name), presence }); }
    catch (err) { throw new Error(helperSaid(err)); }
    const r = { v: 1, org, adminId: email, personId: email, keyType: 'se-p256', key: Buffer.from(pub).toString('hex'), keyFile: name, createdAt: now };
    try { require('./securewrite').writeSecret(recordFile(dataRoot), JSON.stringify(r), 0o600, { atomicOnly: true }); }
    catch {
      // Slice 2: the key just made will never be used (no record names it), so it goes aside at once, best effort:
      // left in place it would only sit beside the next attempt's file.
      try { moveAside(root(dataRoot), [[path.join(dir, name), name]], now); } catch { /* the sentence below still holds */ }
      throw new Error(SAY.notSaved);
    }
    return view(r);
  })();
  try { return await making; } finally { making = null; }
}

/* Move each [from, as] that exists into a new folder of its own under ASIDE_DIR. When a rename fails, it tries to put
   back the ones before it, then throws. Rename only, so a source that is a link moves as the link. Returns how many moved. */
function moveAside(base, entries, now) {
  const exists = (p) => {
    try { fs.lstatSync(p); return true; } catch (err) { if (err && err.code === 'ENOENT') return false; throw err; }
  };
  const moving = entries.filter(([from]) => exists(from));
  if (!moving.length) return 0;
  const top = path.join(base, ASIDE_DIR);
  // Review 2: mkdir follows a link, so a link here would send the files wherever it points.
  if (!exists(top)) fs.mkdirSync(top, { mode: 0o700 });
  else if (!fs.lstatSync(top).isDirectory()) throw new Error('the set-aside folder is not a folder');
  const dest = path.join(top, new Date(now).toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(4).toString('hex'));
  fs.mkdirSync(dest, { mode: 0o700 });
  const done = [];
  try {
    for (const [from, as] of moving) { fs.renameSync(from, path.join(dest, as)); done.push([from, as]); }
  } catch (err) {
    for (const [from, as] of done.reverse()) { try { fs.renameSync(path.join(dest, as), from); } catch { /* left in dest */ } }
    try { fs.rmdirSync(dest); } catch { /* not empty: something stayed in it */ }   // review 3: rmdir refuses a folder with anything in it
    throw err;
  }
  return moving.length;
}

/**
 * kosmos#7892 slice 2: set this computer's admin key aside, so a new one can be made: the record (readable or not) and
 * every key file, moved into a folder of their own under admin-key-set-aside (moveAside). Refused while a key is being
 * made. Returns { moved }, 0 when there was nothing to move.
 */
function setAside({ dataRoot, now = Date.now() } = {}) {
  if (making) throw new Error(SAY.busy);
  const base = root(dataRoot);
  try { return { moved: moveAside(base, [[recordFile(dataRoot), RECORD], [path.join(base, KEY_DIR), KEY_DIR]], now) }; }
  catch { throw new Error(SAY.asideFailed); }
}

/** Whether the key file a record names is still there as a plain file (review 3). It says nothing about which key it
    holds: seadmin.sign checks that against expectedKey when it signs. */
function keyFilePresent(r, { dataRoot } = {}) {
  try { return fs.lstatSync(path.join(root(dataRoot), KEY_DIR, r.keyFile)).isFile(); } catch { return false; }
}

/** What seadmin.sign / enrolsign.approve take, for `org` only; null when this Mac holds no admin key for it. */
function signingOpts(org, { dataRoot } = {}) {
  const r = read({ dataRoot });
  if (!r || r.org !== org) return null;
  return { adminId: r.adminId, expectedKey: Buffer.from(r.key, 'hex'), keyFile: path.join(root(dataRoot), KEY_DIR, r.keyFile) };
}

module.exports = { SAY, SEED_ID, ASIDE_DIR, helperSaid, read, view, make, setAside, signingOpts, keyFilePresent, withoutMake, adminIdOf, otherAccount };
