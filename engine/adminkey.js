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
 *   - It keeps a record of the key, owner-only, so a later approval on this Mac (slice 2) can sign with the right key
 *     file, as the right admin id, and refuse a key file that holds any other key (seadmin.sign's expectedKey).
 *
 * Each attempt writes its own key file name, so a key made when the record could not be written is left unused and
 * never blocks the next attempt (kosmos-se refuses to overwrite a key file).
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
// seed-roster's ids: 1 to 128 printable ASCII characters, no spaces (the console's SEED_ID, app.js), and no leading
// hyphen for the company, which seed-roster would read as an option.
const SEED_ID = /^[\x21-\x7e]{1,128}$/;

const SAY = {
  noHelper: 'This Kosmos cannot make an admin key: its admin key helper is not installed. Update Kosmos and try again.',
  badOrg: 'This computer\'s company cannot be named on an admin list, so no key was made. Contact Kosmos support.',
  badEmail: 'This computer\'s sign-in email cannot be used for an admin, so no key was made. Contact Kosmos support.',
  signIn: 'Finish signing in to Kosmos+ on this computer first, then make your admin key.',
  already: 'This computer already has an admin key for your company.',
  otherOrg: 'This computer already has an admin key for another company. Contact Kosmos support to set it aside.',
  busy: 'An admin key is already being made on this computer. Finish that one first.',
  unreadable: 'The admin key saved on this computer could not be read. Contact Kosmos support to set it aside.',
  notSaved: 'A key was made, but it could not be saved on this computer, so it will not be used. Try again.',
  keyGone: 'The file of this computer\'s admin key is gone, so it cannot approve anything. Do not send its entry. Contact Kosmos support to set it aside.',
};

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
  // Review 4: the same company rule make() applies, so a hand-edited record cannot hand slice 2 an id it would refuse.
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
  // As kosmos-relay coordinator/src/util.rs normalize_email does: trim, then ASCII lowercase only.
  email = email.trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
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
    catch { throw new Error(SAY.notSaved); }
    return view(r);
  })();
  try { return await making; } finally { making = null; }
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

module.exports = { SAY, SEED_ID, helperSaid, read, view, make, signingOpts, keyFilePresent };
