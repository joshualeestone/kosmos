'use strict';
/* kosmos#10358: sign a Kosmos+ SERVICE KEY SET with the recovery key (engine/manifest-verify.js RECOVERY_KEYS), the
 * sibling of tools/lib/release-keys-sign.js (#6609). The set is the one engine/servicekeys.js checks and the
 * coordinator publishes (kosmos#6587, kosmos#6596; format in kosmos-relay docs/token-format.md, "Service key set").
 *
 *   pbpaste | node tools/lib/service-keys-sign.js <seq> <out-dir> <role>=<service-key> [<role>=<service-key> ...] [--issued YYYY-MM-DD]
 *   pbcopy < /dev/null      (then clear the clipboard: the private key was on it; a clipboard-history app or
 *                             Universal Clipboard can keep a copy, so turn those off first or read the key from a file)
 *
 * <role> is current, next or retiring (exactly one current, at most 3 keys); <service-key> is a coordinator signing
 * key's public half as SubjectPublicKeyInfo base64 (what key-status prints). Each key's kid is computed here, never
 * typed. --issued is for reproducing a set (the test vectors); without it the set carries today's UTC date
 * (after 6 or 7 in the evening in Texas that is tomorrow's date; the verifier only asks that it is a real date, and
 * this tool also refuses a date after tomorrow, UTC, as a typo).
 * The recovery private key (PKCS#8 PEM) arrives on stdin only, from the password manager it lives in, and is never
 * written anywhere. Writes <out-dir>/service-keys.json FIRST, then signs the bytes READ BACK from that file (what every
 * verifier reads; never a re-serialised copy), writes <out-dir>/service-keys.json.sig, checks the pair with the same
 * verifyServiceKeySet the board runs, and only then moves both into place. Prints the recovery key's public half so the
 * person can see which key signed. While RECOVERY_KEYS is still empty (before activation) any Ed25519 key would sign:
 * compare the printed public half with the one being built in before publishing the first set.
 * <out-dir>: for the set the app ships (#6587) use the repo's engine/, where tools/lib/stage-service-keys.sh reads it,
 * so the sequence guard below compares against the set that ships. The guard only sees <out-dir>: the coordinator's
 * live set is NOT checked here (key-status on the coordinator shows its seq; a new set needs a higher one).
 * The pair is checked twice: under temporary names before they move, and again from their final names after.
 * Exit 0 written and checked; 1 refused or not written (a bad seq or date, a key or role that is not one, no current or
 * two, a duplicate, too many keys, a built-in recovery key or a shipped release key named as a service key, an
 * --issued after tomorrow, a folder that already holds a set as
 * new or holds one that cannot be read, a .tmp from an earlier run in the folder, --issued twice, a write that failed,
 * the bytes read back not the bytes written, a set that did not check out); every refusal before the write leaves the
 * folder untouched, and a failure before the pair is moved into place removes only files this run made. A failure of
 * the check AFTER the move leaves the new pair in place and says not to publish it. 2 stdin is a terminal or cannot be
 * read, or the private
 * key on stdin is not usable here (not an Ed25519 key, passphrase-protected, the private half of one of the listed
 * service keys, a shipped release key, or not the built-in recovery key). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { RECOVERY_KEYS: BUILT_IN, KEYS: RELEASE_KEYS } = require('../../engine/manifest-verify');
const { SERVICE_KEYS_TYPE, MAX_SEQ, MAX_SERVICE_KEYS, verifyServiceKeySet, kidOf, rawKey, realDate } = require('../../engine/servicekeys');

const ROLES = ['current', 'next', 'retiring'];
const SET = 'service-keys.json';

/* `seams` is for the test only: the verifier, the built-in recovery keys, the shipped release keys and the clock, so
   the branches that need a built-in key, a release key, a given day or a failed check can be reached. The command line
   never passes it. */
function main(argv, stdin, { verify = verifyServiceKeySet, RECOVERY_KEYS = BUILT_IN, KEYS = RELEASE_KEYS, today = () => new Date() } = {}) {
  const args = [];
  let issued = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--issued') {
      if (issued !== null) { console.error('--issued is given twice'); return 1; }
      issued = argv[i + 1];
      // The verifier's own date rule (engine/servicekeys.js realDate), so a date it would refuse is refused here first.
      if (typeof issued !== 'string' || !realDate(issued)) { console.error('--issued needs a real date as YYYY-MM-DD'); return 1; }
      // Angel's second read of #10370: a date after tomorrow (UTC) is a typo, not a set being reproduced.
      const tomorrow = new Date(today().getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      if (issued > tomorrow) { console.error('--issued is after tomorrow (' + tomorrow + ' UTC); a set carries the day it was signed'); return 1; }
      i++;
    } else args.push(argv[i]);
  }
  if (issued === null) issued = today().toISOString().slice(0, 10);
  const [seqArg, outDir, ...pairs] = args;
  const seq = Number(seqArg);
  if (!/^[1-9]\d*$/.test(String(seqArg || '')) || !Number.isInteger(seq) || seq > MAX_SEQ) { console.error(`the sequence number must be a whole number from 1 to ${MAX_SEQ}`); return 1; }
  let isDir = false;
  try { isDir = fs.statSync(outDir).isDirectory(); } catch { isDir = false; }
  if (!outDir || !isDir) { console.error('the folder to write to does not exist'); return 1; }
  if (!pairs.length) { console.error('name at least one key, as current=<key>'); return 1; }
  if (pairs.length > MAX_SERVICE_KEYS) { console.error(`a service key set names at most ${MAX_SERVICE_KEYS} keys`); return 1; }
  const entries = [];
  for (const p of pairs) {
    const at = String(p).indexOf('=');
    const role = at > 0 ? p.slice(0, at) : '';
    const pub = at > 0 ? p.slice(at + 1) : '';
    // Argument text is never echoed: if a private key were pasted as an argument by mistake, none of it is printed.
    if (!ROLES.includes(role)) { console.error(`each key is named as <role>=<key>, the role one of ${ROLES.join(', ')} (key ${entries.length + 1} is not)`); return 1; }
    const raw = rawKey(pub);
    if (!raw) { console.error(`key ${entries.length + 1} is not an Ed25519 public key in the canonical form (SubjectPublicKeyInfo, standard base64, 60 characters)`); return 1; }
    if (entries.some((e) => e.pub === pub)) { console.error('a service key is named twice'); return 1; }
    entries.push({ kid: kidOf(raw), pub, role });
  }
  if (entries.filter((e) => e.role === 'current').length !== 1) { console.error('a service key set names exactly one current key'); return 1; }
  // A set already in the folder with this seq or a higher one is not replaced: publishing it would roll verifiers back
  // (a coordinator and every board refuse an older set than the one they hold). An unreadable one is not replaced either.
  // Only "no such file" means no set there yet. A set that is there and cannot be read (no permission, a folder of
  // that name) is refused: its number cannot be compared, so replacing it could roll every verifier back. Asked here
  // and again just before the pair is moved into place, because the folder can be shared.
  const heldBack = () => {
    let prevRaw = null;
    try { prevRaw = fs.readFileSync(path.join(outDir, SET), 'utf8'); } catch (e) {
      if (!e || e.code !== 'ENOENT') return `the folder holds a ${SET} that cannot be read (${e && e.code || 'error'}); look at it, then move it aside`;
    }
    if (prevRaw === null) return null;
    let prev;
    try { prev = JSON.parse(prevRaw); } catch { return `the folder holds a ${SET} that cannot be read; move it aside first`; }
    if (!prev || typeof prev !== 'object' || !Number.isInteger(prev.seq)) return `the folder holds a ${SET} with no sequence number; look at it, then move it aside`;
    if (prev.seq >= seq) return `the folder already holds set ${prev.seq}; a new set needs a higher number`;
    return null;
  };
  const held = heldBack();
  if (held) { console.error(held); return 1; }
  let priv;
  try { priv = crypto.createPrivateKey(stdin); } catch {
    console.error(/ENCRYPTED/.test(stdin) ? 'the private key is passphrase-protected; export it without a passphrase into the pipe' : (/OPENSSH PRIVATE KEY/.test(stdin) ? 'that is an OpenSSH private key; this needs a PKCS#8 PEM (BEGIN PRIVATE KEY)' : 'stdin does not hold a PKCS#8 private key, BEGIN PRIVATE KEY to END PRIVATE KEY (copy the whole note)'));
    return 2;
  }
  if (priv.asymmetricKeyType !== 'ed25519') { console.error('the private key is not an Ed25519 key'); return 2; }
  const recoveryPub = crypto.createPublicKey(priv).export({ format: 'der', type: 'spki' }).toString('base64');
  // The recovery key is never also a service key: whoever held that service key would hold the root.
  if (entries.some((e) => RECOVERY_KEYS.includes(e.pub))) { console.error('a key in the set is a built-in recovery key; recovery keys are never service keys'); return 1; }
  // Review of the follow-up: a shipped release key named as a service key would put the release private key on the
  // coordinator, the reuse the signing-key check below stops from the other side.
  if (entries.some((e) => KEYS.includes(e.pub))) { console.error('a key in the set is a shipped release key; release keys are never service keys'); return 1; }
  if (entries.some((e) => e.pub === recoveryPub)) { console.error('that private key is one of the service keys named; the recovery key must be a different key'); return 2; }
  // Angel's second read of #10370, as tools/lib/release-keys-sign.js does: a release signing key is never the recovery
  // key. Before a recovery key is built in, nothing else here would stop one pasted by mistake.
  if (KEYS.includes(recoveryPub)) { console.error('that private key is a release key; the recovery key must be a different key'); return 2; }
  // Once a recovery key is built in, a set signed by any other key would be refused by every copy: say so now.
  if (RECOVERY_KEYS.length && !RECOVERY_KEYS.includes(recoveryPub)) { console.error('that private key is not the Kosmos recovery key (its public half is ' + recoveryPub + ')'); return 2; }
  const text = JSON.stringify({ type: SERVICE_KEYS_TYPE, service_keys: entries, seq, issued }, null, 2) + '\n';
  // The set first, then the signature over the bytes READ BACK from it, both under temporary names; checked as a pair
  // with the board's own verifier before either is moved into place. Before the two moves the previous signature gets a
  // second name, service-keys.json.sig.old (a hard link, so no copy), and a failed second move renames it back: the
  // previous pair is then as it was. A run KILLED between the two moves leaves the new signature beside the old set (a
  // pair that does not verify, so nothing takes it) and the .old file, which the next run refuses to start beside; the
  // old signature is in it, to put back by hand.
  const j = path.join(outDir, SET), g = j + '.sig';
  // A .tmp left by an earlier run (killed between its writes) is not this run's to delete: refuse and say so.
  // .sig.old is different: a run killed between its two moves leaves the PREVIOUS signature there, perhaps its only copy.
  if (fs.existsSync(g + '.old')) { console.error(`${SET}.sig.old is in ${outDir}: it is the previous signature, kept aside by an earlier run that did not finish. Do not delete it. If ${SET} is still the previous set, put it back as ${SET}.sig; then run this again`); return 1; }
  const stale = [j + '.tmp', g + '.tmp'].filter((t) => fs.existsSync(t));
  if (stale.length) { console.error(`a .tmp from an earlier run is in ${outDir} (${stale.map((t) => path.basename(t)).join(', ')}); look at it, then move it aside`); return 1; }
  // Only what this run created is ever removed.
  const made = [];
  const cleanup = () => { for (const t of made) { try { fs.rmSync(t, { force: true }); } catch { /* best effort */ } } };
  const want = Buffer.from(text);
  // What is signed and printed must be what this run built: the folder can be shared, so the bytes read back are
  // compared with the bytes written before the key signs them, and the keys printed are the ones the check read.
  const same = (a, b) => a.length === b.length && a.every((k, i) => k.kid === b[i].kid && k.pub === b[i].pub && k.role === b[i].role);
  let check;
  try {
    fs.writeFileSync(j + '.tmp', want, { flag: 'wx' }); made.push(j + '.tmp');
    const bytes = fs.readFileSync(j + '.tmp');
    if (!bytes.equals(want)) { cleanup(); console.error(`the set changed in ${outDir} between writing and signing; nothing was signed. Look at the folder`); return 1; }
    const sig = crypto.sign(null, bytes, priv).toString('base64');
    fs.writeFileSync(g + '.tmp', sig + '\n', { flag: 'wx' }); made.push(g + '.tmp');
    check = verify({ bytes: fs.readFileSync(j + '.tmp'), sig: fs.readFileSync(g + '.tmp', 'utf8'), recoveryKeys: [recoveryPub] });
  } catch (e) {
    cleanup();
    console.error('the set could not be written (' + (e && e.code || 'error') + ')');
    return 1;
  }
  if (!check.ok || typeof check.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(check.sha256)) { cleanup(); console.error('the signed set did not check out: ' + (check.why || 'no digest')); return 1; }
  if (!same(check.keys, entries)) { cleanup(); console.error('the signed set does not name the keys given; nothing was moved into place'); return 1; }
  const heldNow = heldBack();
  if (heldNow) { cleanup(); console.error(heldNow + ' (it appeared while this run was signing; nothing was moved)'); return 1; }
  // The previous signature, if any, gets a second name before anything moves. A link is refused for it: renaming over a
  // link replaces the link, not what it points at, so "as it was" could not be kept.
  let hadSig = false;
  try { const st = fs.lstatSync(g); hadSig = true; if (!st.isFile()) { cleanup(); console.error(`the folder's ${SET}.sig is not a plain file; look at it, then move it aside`); return 1; } } catch (e) {
    if (!e || e.code !== 'ENOENT') { cleanup(); console.error(`the folder's ${SET}.sig cannot be read (${e && e.code || 'error'}); nothing was moved`); return 1; }
  }
  if (hadSig) {
    // A hard link where the disk has them; a copy where it does not (exFAT, some network shares). Either never overwrites.
    try { fs.linkSync(g, g + '.old'); } catch (e) {
      try { fs.copyFileSync(g, g + '.old', fs.constants.COPYFILE_EXCL); } catch (e2) { cleanup(); console.error(`the previous signature could not be kept aside (${e2 && e2.code || 'error'}); nothing was moved`); return 1; }
    }
  }
  let sigMoved = false;
  try {
    fs.renameSync(g + '.tmp', g); sigMoved = true;
    fs.renameSync(j + '.tmp', j);
  } catch (e) {
    let restored = !sigMoved;
    if (sigMoved) {
      try { if (hadSig) fs.renameSync(g + '.old', g); else fs.rmSync(g, { force: true }); restored = true; } catch { /* said below */ }
    } else if (hadSig) {
      try { fs.rmSync(g + '.old', { force: true }); } catch { /* the next run names it, and says what it is */ }
    }
    cleanup();
    const how = restored ? 'the folder\'s previous pair is as it was'
      : hadSig ? 'the previous signature could NOT be put back, so the folder\'s set no longer verifies; it is kept in ' + SET + '.sig.old in ' + outDir + ': put it back as ' + SET + '.sig before anything is published'
        : 'the NEW signature could not be removed, so ' + SET + '.sig in ' + outDir + ' does not match the set beside it: remove it before anything is published';
    console.error('the set could not be moved into place (' + (e && e.code || 'error') + '); ' + how);
    return 1;
  }
  let oldLeft = false;
  if (hadSig) { try { fs.rmSync(g + '.old', { force: true }); } catch { oldLeft = true; } }
  // Once more, from the final names: the pair as a reader will find it.
  // The pair is now in place; a failure here leaves it there (moving it back could lose the previous pair too) and
  // says so, so nobody publishes it unread.
  let final;
  try { final = verify({ bytes: fs.readFileSync(j), sig: fs.readFileSync(g, 'utf8'), recoveryKeys: [recoveryPub] }); } catch (e) { final = { ok: false, why: e && e.code || 'unreadable' }; }
  if (!final.ok || typeof final.sha256 !== 'string' || final.sha256 !== check.sha256) { console.error('the set in place did not check out (' + (final.why || 'its bytes changed') + '); it is still in place as ' + j + ' and ' + g + ': do not publish it, look first'); return 1; }
  // Before activation nothing here can say whether that is the Kosmos recovery key: say so FIRST on the screen, not only
  // in this file, because the wrong note from the password manager signs just as well.
  if (!RECOVERY_KEYS.length) console.log('CHECK BY HAND: no recovery key is built into this copy of Kosmos yet, so nothing checked that the signing key is the right one. Compare the public half below with the one being built in before publishing.');
  console.log(`service key set ${seq} written to ${outDir}, ${check.keys.length} key(s) (${check.keys.map((e) => e.role + ' ' + e.kid).join(', ')}), sha256 ${check.sha256}, signed by the key whose public half is ${recoveryPub}`);
  if (RECOVERY_KEYS.length) console.log('That is the recovery key built into this copy of Kosmos.');
  if (oldLeft) console.error(`note: ${SET}.sig.old (the previous signature) could not be removed from ${outDir}; the new pair is fine, delete that file by hand`);
  return 0;
}

// A terminal on stdin means the key was not piped in, and the next natural move is pasting it on the screen.
const ttyRefusal = (stdin) => (stdin && stdin.isTTY ? 'pipe the recovery key in (for example: pbpaste | node tools/lib/service-keys-sign.js ...); do not type or paste it here' : null);

module.exports = { main, ttyRefusal };
if (require.main === module) {
  const tty = ttyRefusal(process.stdin);
  if (tty) { console.error(tty); process.exit(2); }
  const chunks = [];
  process.stdin.on('error', (e) => { console.error('stdin could not be read (' + (e && e.code || 'error') + ')'); process.exit(2); });
  process.stdin.on('data', (d) => chunks.push(d)).on('end', () => process.exit(main(process.argv.slice(2), Buffer.concat(chunks).toString('utf8'))));
}
