'use strict';
/**
 * kosmos#11288 slice 6: a company's restore of one member's work, on the computer whose code the admins signed
 * (engine/restorekey.js). Its four routes are kosmos-relay docs/coordinator-api.md's, signed by this computer.
 *
 *   look()          is a restore here yet? Proves this computer holds the key when Kosmos+ asks, which is also what lets an
 *                   admin release to it. { state: 'none' | 'waiting' | 'released' | 'finished' | 'unreachable', ... }
 *   listBackups()   the released member's snapshots, newest first
 *   restoreFiles()  one of them, into a new Kosmos of its own, as engine/personalrestore.js does it (its `shared` half)
 *
 * What is trusted. The member keys come sealed to this computer's key, and a seal says nothing of who made it, so each
 * must be the member key escrowd SIGNED in its answer (engine/releasereply.js), and their number is inside what is
 * signed, so none can be left out. A snapshot is then opened only under a device key escrowd's signed history gives
 * that member: `trust: 'member-proof'`, the personal restore's, is never set here. What Kosmos+ alone says (the email the
 * new Kosmos is named after, the dates, which snapshots are listed) is shown, and decides nothing.
 *
 * The key is deleted when the files are in their Kosmos with none failed, and when Kosmos+ says its restore is over.
 * Never by this computer's clock: a wrong one would lose a restore that is still waiting.
 */
const crypto = require('node:crypto');
const hpke = require('./hpke');
const releasereply = require('./releasereply');
const restorekey = require('./restorekey');
const { shared } = require('./personalrestore');

const route = (name) => '/v1/mac/org/restore/' + name;
const CHECK_INFO = Buffer.from('kosmos-backup v1 restore-check');
const CHECK_MAGIC = Buffer.from('KRC1');
const ID_RE = /^[0-9a-f]{64}$/;
const EPOCH_RE = /^[1-9][0-9]{0,9}$/;
const MAX_KEYS = 64;   // a request names at most this many epochs (restorerequest.js)
const DONE_TRIES = 3;
const OPENED = 'company restore: the manifest opened';   // how the look before a Kosmos is made ends, never shown
const { refused } = shared;

const unb64 = (s) => {   // canonical base64url only, as devkeyhist.js
  const b = typeof s === 'string' ? Buffer.from(s, 'base64url') : null;
  return b && b.toString('base64url') === s ? b : null;
};
const codeOf = (got) => (got && got.refusal && got.refusal.code) || null;

/* A refusal in this module's own words: remote's `because` can be a raw line from the tunnel. */
function wordsFor(got) {
  const r = got && got.refusal;
  if (/does not sign/.test(String((got && got.because) || ''))) return 'Update Kosmos on this computer first: its Kosmos+ connector cannot receive a company restore yet.';
  if (!r) return 'Kosmos+ could not be reached.';
  if (r.status === 429) return 'Kosmos+ has handed over as much as an hour allows, so this restore stopped here.';
  if (r.code === 'read_own_bucket_unsupported') return 'These backups are in your company\'s own storage, which Kosmos cannot read from yet.';
  if (r.code === 'restore_code_used') return 'This restore is over. Make a new code if there is another one to receive.';
  if (r.code === 'restore_code_waits') return 'A restore for this computer\'s last code was still open, so Kosmos+ takes the new code two to three hours after the old one was removed. Keep Kosmos running.';
  if (r.code === 'restore_not_yours') return 'Kosmos+ says there is no restore for this computer. It may be over, or this computer may have left the company.';
  return 'Kosmos+ refused to hand over this restore.';
}

/* The 32 bytes Kosmos+ sealed to this computer's key, or null. The opening binds the company, the computer and the code. */
function openCheck(kept, data) {
  const c = unb64(data.check);
  if (data.org !== kept.org || data.destination !== kept.fingerprint || typeof data.mac !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(data.mac)) return null;
  if (!c || c.length !== 84 || !c.subarray(0, 4).equals(CHECK_MAGIC)) return null;
  const aad = Buffer.from(`kosmos-backup v1 restore-check\norg=${kept.org}\nmac=${data.mac}\ndestination=${kept.fingerprint}`);
  const nonce = hpke.hpkeOpen(kept.sk, c.subarray(4, 36), CHECK_INFO, aad, c.subarray(36));
  return nonce && nonce.length === 32 ? nonce : null;
}

/* What Kosmos+ says was released, read once into a plain copy, or null when it is not one. */
function releaseOf(r) {
  if (!r || typeof r !== 'object' || !ID_RE.test(r.id) || typeof r.member !== 'string' || !r.member) return null;
  const epochs = Array.isArray(r.epochs) ? r.epochs.slice(0, MAX_KEYS + 1) : [];
  if (!epochs.length || epochs.length > MAX_KEYS || new Set(epochs).size !== epochs.length || !epochs.every((e) => typeof e === 'string' && EPOCH_RE.test(e))) return null;
  const at = (n) => (Number.isSafeInteger(n) && n > 0 ? n : null);
  return { id: r.id, member: r.member, email: typeof r.email === 'string' && r.email ? r.email : null, epochs, releasedAt: at(r.releasedAt), until: at(r.until) };
}

/** Where this computer's restore is. Never throws. `busy`: a company restore is running here, so the key stays whatever
    Kosmos+ says (the run ends it itself).
    unreachable carries `because`; finished means the key was deleted here, now. */
async function look(opts = {}) {
  const key = opts.restorekey || restorekey;
  const ask = opts.macRequest || ((m, r, b) => require('./remote').macRequest(m, r, b));
  const where = { dataRoot: opts.dataRoot };
  let kept = null;
  try { kept = key.read(where); } catch (err) { return { state: 'unreachable', because: Object.values(restorekey.SAY).includes(err.message) ? err.message : restorekey.SAY.notNow }; }
  if (!kept) return { state: 'none' };
  try {
    const readerPublic = kept.pk.toString('base64url');
    let got = await ask('POST', route('mine'), { readerPublic });
    if (got && got.ok && got.data && got.data.bound === false) {
      const nonce = openCheck(kept, got.data);
      if (!nonce) return { state: 'unreachable', because: 'Kosmos+ asked this computer to prove its code in a way it could not answer. Try again.' };
      got = await ask('POST', route('mine'), { readerPublic, proof: nonce.toString('base64url') });
    }
    if (!got || !got.ok) {
      if (codeOf(got) === 'restore_code_used' && !opts.busy) {
        key.remove(kept.fingerprint, where);
        return { state: 'finished' };
      }
      return { state: 'unreachable', because: wordsFor(got), ...(codeOf(got) ? { code: codeOf(got) } : {}) };
    }
    const d = got.data;
    if (!d || d.bound !== true || d.org !== kept.org || d.destination !== kept.fingerprint) return { state: 'unreachable', because: 'Kosmos+ answered for another restore. Try again.' };
    if (d.restore === null) return { state: 'waiting' };
    const restore = releaseOf(d.restore);
    return restore ? { state: 'released', org: kept.org, restore } : { state: 'unreachable', because: 'This Kosmos could not read the restore Kosmos+ has for it. Update Kosmos, then try again.' };
  } catch (err) {
    return { state: 'unreachable', because: Object.values(restorekey.SAY).includes(err && err.message) ? err.message : 'Kosmos+ could not be reached.' };
  } finally { kept.sk.fill(0); }
}

/* The member keys of the released restore: each opened with this computer's key, and only if it is the one escrowd signed.
   Answers { ok: true, org, member, missing: [], epochs: [{ epoch, sk }], history, code } or a refusal. */
async function openKeys(d, opts, found) {
  const { org, restore } = found;
  const got = await d.macRequest('POST', route('keys'), { id: restore.id });
  if (!got || !got.ok) return refused(wordsFor(got), codeOf(got));
  const a = got.data && got.data.answer;
  const list = a && Array.isArray(a.keys) ? a.keys : [];
  if (!a || a.id !== restore.id || list.length !== restore.epochs.length) return refused('Kosmos+ answered for another restore.');
  if (!got.data.history) return refused('Kosmos+ could not say which computers made these backups just now. Nothing was restored. Try again in a few minutes.');
  const key = opts.restorekey || restorekey;
  let dest = null;
  const epochs = [];
  let whole = false;
  try {
    const kept = key.read({ dataRoot: opts.dataRoot });
    dest = kept && kept.org === org ? key.destination(kept.fingerprint, { dataRoot: opts.dataRoot }) : null;
    if (kept) kept.sk.fill(0);
    if (!dest) return refused('This computer is not set up with that code any more.');
    for (let i = 0; i < list.length; i++) {
      const k = list[i] || {};
      const sealed = unb64(k.sealed), memberPublic = unb64(k.memberPublic), signature = unb64(k.signature);
      const signed = String(k.memberEpoch) === restore.epochs[i]
        && releasereply.verifyKey({ id: restore.id, count: list.length, epoch: k.memberEpoch, sealed, memberPublic, time: a.time, signature });
      if (!signed) return refused('This computer could not check that Kosmos+ released these keys, so nothing was restored.', 'not_signed');
      const sk = dest.open(sealed, { org, member: restore.member, epoch: restore.epochs[i] }, memberPublic);
      if (!sk) return refused('The keys Kosmos+ released do not open with this computer\'s code, so nothing was restored.', 'not_opened');
      epochs.push({ epoch: k.memberEpoch, sk });
    }
    whole = true;
    return { ok: true, org, member: restore.member, missing: [], epochs, history: got.data.history, code: dest.fingerprint };
  } finally {
    if (dest) dest.forget();
    if (!whole) for (const e of epochs) e.sk.fill(0);
  }
}

/* How a company's backup is asked for and trusted (personalrestore.js `shared`). */
const howFor = (restore) => ({
  manifests: (epoch) => [route('manifests'), { id: restore.id, epoch }],
  read: ({ epoch, manifest, keys }) => [route('read'), { id: restore.id, epoch, manifest, keys }],
  otherBytes: 160,   // the body's other fields, with the restore's 64-character id
  words: wordsFor,
  run: (keys) => ({ history: keys.history }),
  prove: opens,
  named: () => restore.email || 'Company restore',
});

/* Why this snapshot cannot be restored, or null: the real run, stopped where its files would begin, so the history, the
   manifest's signature and its opening are judged by the one place that judges them. */
async function opens(d, keys, row, opts, how) {
  const fetcher = shared.fetcherOf(d, keys, row, opts, how);
  const r = await d.restorerun.runRestore({ ...how.run(keys), org: keys.org, member: keys.member, epoch: row.epoch, manifest: row.record,
    memberSk: keys.epochs.find((e) => e.epoch === row.epoch).sk, manifestTimeoutMs: shared.MANIFEST_GET_MS + 60000,
    fetchObject: fetcher.fetchObject, planned: fetcher.planned, plan: () => ({ ok: false, because: OPENED }) });
  if (r.ok === false && r.because === OPENED) return null;
  return r.because || 'this backup could not be opened';
}

/* The released restore, and only the one the person was shown. */
async function released(opts) {
  const found = await look({ ...opts, busy: true });
  if (found.state !== 'released') return refused(found.state === 'waiting' ? 'Your company\'s admins have not released this restore yet.' : found.because || wordsFor({ refusal: { code: 'restore_not_yours' } }));
  if (found.restore.id !== opts.id) return refused('Your company has released another restore to this computer. Open Settings again to see it.', 'another_restore');
  return Object.assign({ ok: true }, found);
}

async function listBackups(opts = {}) {
  try {
    const found = await released(opts);
    if (!found.ok) return found;
    const { org, restore } = found;
    const keys = { org, member: restore.member, missing: [], epochs: restore.epochs.map((e) => ({ epoch: Number(e) })) };
    return await shared.listed(shared.deps(opts), keys, howFor(restore));
  } catch { return refused('the backups could not be listed on this computer'); }
}

async function restoreFiles(pick, opts = {}) {
  return shared.oneAtATime(pick, async () => {
    const d = shared.deps(opts);
    const found = await released(opts);
    if (!found.ok) return found;
    const keys = await openKeys(d, opts, found);
    if (!keys.ok) return keys;
    const out = await shared.withKeys(d, keys, pick, opts, howFor(found.restore));
    // With files that failed, the restore is kept, so the person can try it again or pick an older backup.
    if (out.ok !== true || out.failed) return out;
    if (typeof opts.onArrived === 'function') opts.onArrived(out);
    return Object.assign(out, { finished: await finish(d, opts, found.restore.id, keys.code) });
  });
}

/* Kosmos+ is told first, so it stops handing the keys out. If it cannot be, its 7 days end the restore. The key here
   goes either way: what it was for has arrived. */
async function finish(d, opts, id, code) {
  for (let n = 1; n <= DONE_TRIES; n++) {
    let got = null;
    try { got = await d.macRequest('POST', route('done'), { id }); } catch { /* as not reached */ }
    if (got && (got.ok || (got.refusal && got.refusal.status < 500 && got.refusal.status !== 429))) break;
    if (n < DONE_TRIES) await new Promise((r) => setTimeout(r, Number.isSafeInteger(opts.retryMs) ? opts.retryMs : 2000));
  }
  try { (opts.restorekey || restorekey).remove(code, { dataRoot: opts.dataRoot }); return true; } catch { return false; }
}

module.exports = { look, listBackups, restoreFiles };
