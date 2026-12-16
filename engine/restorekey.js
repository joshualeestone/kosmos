'use strict';
/**
 * kosmos#11288 slice 2: the key of the computer a company's restore goes to.
 *
 * A company restore gives a member's backup key to ONE computer, named in the request two admins sign by the sha256 of
 * that computer's public key. This module makes that key on the computer itself and keeps it, because the wait between
 * the signatures and the release is days: restorerun.newDestination's key lives only in memory and would be gone at the
 * first restart, with the release then opening nothing.
 *
 *   make({ org })        makes the key pair and keeps it BEFORE returning its code, so no admin can register a computer
 *                        whose key was lost. Asked again for the same company it returns the one kept, never a second.
 *   read()               what is kept, null when there is none; throws SAY.unreadable for damage, and SAY.notNow when the
 *                        file could not be looked at this time (it may be a good key, so nothing may remove it for that)
 *   view(kept)           what a screen may show: the company, the code, when it was made. Never the private half.
 *   destination(fp)      restorerun's destination object for the kept key, only when the release names exactly this key
 *   remove(fp)           deletes it: the restore is done, or the person called it off. Given a code, only that key.
 *
 * The code is all 64 hex digits, in groups: an admin registers and signs every digit of it, so it is never shortened.
 *
 * The private half is a file in the data root, readable by this login only (mode 600; on Windows, whoever can read the
 * data root), like the hand-over's one-time key (engine/handoverrecv.js). It is never backed up, never kept as a last
 * good copy (storecheck), and useless by itself: it opens nothing until escrowd releases a member's key to it, and escrowd does that once per signed request.
 * KNOWN: whatever can read this login's files during the wait can read it, as with the hand-over's.
 *
 * Every sentence a caller may show is in SAY; an error from the disk is never passed on.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const RECORD = 'restore-key.json';
// Undefined on win32 (as engine/adminkey.js): read() asks lstat about a link there instead.
const NOFOLLOW = fs.constants.O_NOFOLLOW;
const MAX_BYTES = 4096;
const ORG_RE = /^[A-Za-z0-9._:-]{1,128}$/;   // restorerequest's id alphabet: a company named otherwise can sign no request
const FINGERPRINT_RE = /^[0-9a-f]{64}$/;

const SAY = {
  badOrg: 'This computer\'s company cannot be named in a restore. Contact Kosmos support.',
  otherOrg: 'This computer is set up to receive a restore for another company. Remove that first.',
  left: 'This computer still keeps a code for receiving a restore from a company it is no longer in. You can remove it.',
  unreadable: 'What this computer keeps to receive a restore could not be read. Remove it and start again.',
  notNow: 'What this computer keeps to receive a restore could not be read just now. Try again. If it keeps happening, contact Kosmos support.',
  notSaved: 'This computer could not be set up to receive a restore, because its key could not be saved. Try again.',
  notRemoved: 'What this computer keeps to receive a restore could not be removed. Try again.',
};

function recordFile(dataRoot) { return path.join(dataRoot || require('./store').ROOT, RECORD); }
function fingerprintOf(pk) { return crypto.createHash('sha256').update(pk).digest('hex'); }

/** { org, sk, pk, fingerprint, createdAt }, null when there is none. Throws SAY.unreadable for a link or any damage, SAY.notNow when the disk would not say. */
function read({ dataRoot } = {}) {
  const file = recordFile(dataRoot);
  let fd = null;
  try {
    if (!NOFOLLOW && fs.lstatSync(file).isSymbolicLink()) throw new Error('a link');
    fd = fs.openSync(file, fs.constants.O_RDONLY | (NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > MAX_BYTES) throw new Error('damaged');
    const j = JSON.parse(fs.readFileSync(fd, 'utf8'));
    const sk = Buffer.from(String(j.sk), 'base64');
    if (j.v !== 1 || typeof j.org !== 'string' || !ORG_RE.test(j.org) || sk.length !== 32 || !Number.isSafeInteger(j.createdAt)) throw new Error('damaged');
    // The public half is worked out from the private one, so the code shown is always the key that will open the release.
    const pk = require('./backupkeys').publicKeyOf(sk);
    if (j.fingerprint !== fingerprintOf(pk)) throw new Error('damaged');
    return { org: j.org, sk, pk, fingerprint: j.fingerprint, createdAt: j.createdAt };
  } catch (err) {
    const code = err && err.code;
    if (fd === null && code === 'ENOENT') return null;
    // A coded error came from the disk (too many open files, refused, busy); a link (ELOOP) and a folder in its place do
    // not pass by themselves. Everything else was thrown above, or by JSON.parse, about what the file holds.
    throw new Error(typeof code === 'string' && code !== 'ELOOP' && code !== 'EISDIR' ? SAY.notNow : SAY.unreadable);
  } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* closed */ } }
}

function view(kept) {
  return { org: kept.org, code: kept.fingerprint.match(/.{4}/g).join(' '), createdAt: kept.createdAt };
}

function make({ org, dataRoot, now = Date.now() } = {}) {
  if (typeof org !== 'string' || !ORG_RE.test(org)) throw new Error(SAY.badOrg);
  const have = read({ dataRoot });
  if (have) {
    if (have.org !== org) throw new Error(SAY.otherOrg);
    return view(have);
  }
  const { sk, pk } = require('./backupkeys').newMemberKey();   // a fresh raw X25519 pair; nothing about it is a member's
  const record = { v: 1, org, sk: sk.toString('base64'), fingerprint: fingerprintOf(pk), createdAt: now };
  const there = create(recordFile(dataRoot), JSON.stringify(record) + '\n');
  // Read back, so the code given out is the one on disk: this one, or one another process made in between.
  const kept = read({ dataRoot });
  if (!kept || (!there && kept.fingerprint !== record.fingerprint)) throw new Error(SAY.notSaved);
  if (kept.org !== org) throw new Error(SAY.otherOrg);
  return view(kept);
}

/* Create-exclusive, not securewrite's rename: a rename puts this key over one another process has just given the code of
   (measured in review: two processes 2 ms apart). A crash in the middle leaves a file read() calls damaged, and no code
   was given out for it. True when a file was already there. */
function create(file, text) {
  let fd = null;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch { throw new Error(SAY.notSaved); }
  try {
    fd = fs.openSync(file, 'wx', 0o600);
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
    require('./securewrite').syncDir(path.dirname(file));   // or a power cut could take the name with the code already given out
    return false;
  } catch (err) {
    if (fd === null) { if (err && err.code === 'EEXIST') return true; throw new Error(SAY.notSaved); }
    try { fs.unlinkSync(file); } catch { /* left: read() calls it damaged, and remove() takes it */ }
    throw new Error(SAY.notSaved);
  } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* closed */ } }
}

function destination(fingerprint, { dataRoot } = {}) {
  const kept = read({ dataRoot });
  if (!kept || typeof fingerprint !== 'string' || kept.fingerprint !== fingerprint) return null;
  return require('./restorerun').destinationOf(kept.sk);
}

/* Deleted, not overwritten first: on a copy-on-write disk (APFS) an overwrite leaves the old blocks, so it would only
   look like an erase (as handoverrecv.deleteKey). A damaged record is removed too when no code is given: it is the way
   out of SAY.unreadable. Returns whether one was there. */
function remove(fingerprint, { dataRoot } = {}) {
  const file = recordFile(dataRoot);
  if (fingerprint === undefined) {
    // The caller has decided it goes: damage, or a key for a company this computer is not in. A read that failed only
    // this time throws SAY.notNow here, and the file stays.
    try { read({ dataRoot }); } catch (err) { if (err.message !== SAY.unreadable) throw err; }
  } else {
    if (typeof fingerprint !== 'string' || !FINGERPRINT_RE.test(fingerprint)) return false;
    const kept = read({ dataRoot });
    if (!kept || kept.fingerprint !== fingerprint) return false;
  }
  try { fs.unlinkSync(file); return true; } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw new Error(SAY.notRemoved);
  }
}

module.exports = { make, read, view, destination, remove, SAY, RECORD };
