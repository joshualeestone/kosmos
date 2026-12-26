'use strict';
/**
 * kosmos#8710 slice 3: the leaving member's computer packs the agents a company hands over to a colleague.
 *
 * The coordinator (kosmos-relay, slice 2) records a hand-over: which member leaves, who takes the agents, and the
 * agents by name. Once the successor's computer has made a one-time key and sent its public half (seal_pub), this
 * computer's part reads `packing`. tick() then packs: each named agent's folder, its memory notes and its recent
 * transcripts (never its profile: below), sealed to seal_pub, signed with this computer's device key, uploaded under handover/<org>/<id>/ through
 * the hand-over grant and manifest routes (backupsnapshot input.handover). The manifest step moves the record to
 * `packed`; nothing here has to say so.
 *
 * What a pack carries, per agent (root names use backuptick.rootSegment of the agent's machine name):
 *   workers/<seg>       the agent's folder (create.workerDir): its instructions and its Files folder. Named under
 *                       `workers` because the receiving computer restores into a Kosmos made by the restore path, whose
 *                       finish moves only `workers` and `projects` into place (restoreworld MOVED). REQUIRED: an
 *                       agent whose folder cannot be read fails the pack, said with its name.
 *   NOT its profile file: that holds this install's own id and absolute paths under the member's home, which a
 *                       profile never takes off this computer (store.js, kosmos#5995). The receiver names an agent from
 *                       its folder and brief, as a restore does.
 *   sessions/<seg>/...  its transcripts, from backuptick.inputsHere().sessions (the backup's builder), trimmed to the
 *                       files up to SESSION_BYTES per agent: its memory notes first, whatever their age (one over the
 *                       whole cap loses to anything that fits), then the
 *                       newest sessions that fit, a Claude or Grok session kept or dropped whole (trimSessions). When
 *                       nothing fits, ONE file is taken alone over the cap (the snapshot's own MAX_FILE still applies).
 *   NOT carried: Antigravity conversations. The backup stages those live SQLite files into Kosmos's own data first
 *   (backuptick.startWorld, backupagy.stageAgy); a pack does not, so an Antigravity agent arrives without them.
 * Never the data root, credentials or provider sign-ins: an agent folder that holds or sits inside one of backuptick's
 * protected folders fails the pack. One kind of root is not put through that check, as in backuptick: the transcript
 * roots, inside provider homes, whose safety is backupsessions' file lists (session files only). Every file still passes the snapshot's own name and content scans.
 *
 * Names: the hand-over names agents as the company's rollup shows them (a running agent's name, a stopped one's shown
 * name). Each is matched against register.survey() rows with a profile and not removed, by name or shown name; one that
 * matches none, or two different agents, fails the pack with that name in the sentence ("ACT ON name, SPEAK shownAs").
 *
 * Only on a computer that may send to its company (orgenroll.mayReport: enrolled here AND the company's words accepted
 * here), the gate every sender uses.
 *
 * One pack at a time, never two ticks at once. Failures:
 *   final: decided by the part or the coordinator's answer (its names, its key, an agent folder missing, protected or
 *     holding other work, a pack larger than the hand-over allows, a hand-over no longer open), or MAX_ATTEMPTS failed
 *     attempts. Said in this module's own sentence on the screen; tried again only when the part changes.
 *   retryLater (a network refusal, a quota): not counted as an attempt; tried again after SOFT_RETRY_MS, and final after
 *     MAX_SOFT of them in a row. The key check's own waits (kosmos#8733: escrowd not reachable, an enrolment not
 *     finished) are counted apart (tieSoft, kept on disk), final after MAX_TIE_SOFT, and reset once the key checks out.
 *   any other (a coordinator error, a busy connector, a file that could not be read): tried again after RETRY_MS.
 * Neither of the last two is shown. The attempt count and a final reason are kept on disk (send-<id>.json) for the
 * part they were decided for, so a restart neither forgets nor resets them (the back-off wait itself is not kept: a
 * restart tries once at once). Never throws.
 *
 * KNOWN: every try packs and uploads the whole pack (a hand-over keeps no index), and the coordinator counts every
 * granted byte against the pack's 500 MB cap. So for a pack over about half the cap, a try interrupted after its
 * uploads leaves too little room for another: it ends with "an earlier try used up the room", and the company starts
 * the hand-over again.
 *
 * KNOWN, for slice 4: a pack's agent folders are named `workers/<seg>` (backuptick.rootSegment), which is the agent's
 * name unless that name is not a plain segment (then a cleaned form plus a hash); the receiver names the agent from its
 * brief, as a restore does, not from the folder.
 *
 * kosmos#8733: the colleague's one-time key (seal_pub) is packed to only when handoverseal.checkSeal holds: the
 * colleague's computer signed it (seal_sig) with a device key (seal_signer) that escrowd's signed history for the
 * colleague lists as theirs now, enrolled by two admins.
 * kosmos#8764: WHICH member the colleague is, and which agents move, come from escrowd's signed hand-over record
 * (handoverseal.checkRecord: an admin signed the start), never from seal_member; the record's `from` must be this
 * computer's own member, by escrowd's history for them (own_history).
 *
 * The coordinator moves the record to `packed` when it grants the manifest, before the upload. A manifest upload that
 * then fails leaves a `packed` record with no manifest, and a new pack cannot replace it (a new naming key gives a new
 * hash, and the re-grant is for the same hash only). kosmos#8738: so this computer keeps THAT sealed manifest (the
 * snapshot hands it back as `resend`) in <store.ROOT>/handover/send-<id>.manifest, with what it names in
 * send-<id>.resend.json, and sends the same bytes again (the same hash, which the coordinator re-grants in `packed` and,
 * since kosmos-relay's regrant-8738, in `receiving`, where the successor's first look moves it) at the next tick, then
 * every SOFT_RETRY_MS (kept on disk, so a restart does not send early), while Kosmos+ lists the part: until MAX_RESEND
 * failed sends, or MAX_SOFT retryLater ones in a row (a network refusal, a quota: six hours, as a pack's own), or a
 * refusal no retry changes. The receiving computer ends a hand-over whose manifest is still missing after its
 * MISSING_GRACE_MS (an hour from ITS first look, which this computer cannot see) as failed (done {ok:false}), so the
 * company can start again; then the part is no longer listed and nothing more is sent. A 412 on a send means the
 * earlier upload did land (the key is write-once and granted for this hash only): done.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MINE_ROUTE = '/v1/mac/org/handover/mine';
const DONE_ROUTE = '/v1/mac/org/handover/done';   // kosmos#8738: the leaving computer ends a part it gave up ({ok: false})
const SESSION_BYTES = 50 * 1024 * 1024;
const EVERY_MS = 5 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const SOFT_RETRY_MS = 15 * 60 * 1000;   // a retryLater (a network refusal, a quota) waits this long
const MAX_SOFT = 24;                     // ... and this many in a row (six hours) is final
const MAX_TIE_SOFT = 96;                 // kosmos#8733: the key check's waits (an enrolment two admins finish): a day
const MAX_PACK_BYTES = 500 * 1024 * 1024;   // kosmos-relay handover.rs MAX_PACK_BYTES
const MAX_RESEND = 6;                    // kosmos#8738: failed sends of a kept manifest that are not a retryLater (those have the
                                         // usual MAX_SOFT in a row); the receiver's hour also ends it (the part is then not listed)
/* What this computer decided about one part (attempts, the retryLater run, a final reason, and the part it was decided
   for), kept in
   <store.ROOT>/handover/send-<id>.json so a restart neither forgets a final decision nor resets the ceiling. */
function sendFile(id, root) { return path.join(root || require('./store').ROOT, 'handover', `send-${id}.json`); }
function readSend(id, root) { try { const j = JSON.parse(fs.readFileSync(sendFile(id, root), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
function writeSend(id, root, rec) {
  try {
    const f = sendFile(id, root);
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    require('./store').saveFlushed(f, Buffer.from(JSON.stringify(rec) + '\n'));   // whole, flushed, renamed (#8718)
  } catch { /* kept in memory for this run */ }
}
function dropSend(id, root) { try { fs.rmSync(sendFile(id, root), { force: true }); } catch { /* left */ } dropResend(id, root); dropIndex(id, root); }
/* kosmos#8738: the chunks earlier tries of a part stored before they failed, for the next try to name instead of
   uploading again (the coordinator counts every granted byte against the pack's cap): send-<id>.index.json, owner-only
   (mode 0600; on Windows the folder's own access rules, as for every other secret this board keeps),
   { key, org, memberKeyId, born, namingKey, bucket, entries: [[name, object key, sealed size], ...] } (key: the part,
   as tick() builds it; born: the tick time at the start of the first try that stored chunks, unchanged by later
   tries, even when a bucket change starts the entries afresh, so the day's bound starts no later than the oldest
   object it names). The naming key is kept because a chunk's name is that key's HMAC of its content: only
   the same key names the same content the same way. Each entry is read back as { key, lockedUntilMs: null, memberKeyId, size } of the part's
   seal_pub (a hand-over chunk is unlocked and sealed to it); the snapshot checks every entry again before it names one,
   and stillStored checks the store still holds it before a try uses the index. */
const MAX_INDEX = 200000;
/* An index is used for a day after its first try (born), then dropped: a store's lifecycle rule removes a hand-over's
   objects after some days, and an object near that age could pass the HEAD check and be gone before the successor
   reads it. Well under the shortest lifecycle in use (7 days, the drill bucket). A reused chunk can be up to this much
   older than a fresh one when the successor reads it, so a store's lifecycle must be longer than this plus the time a
   successor may take to read a pack. */
const INDEX_MAX_MS = 24 * 60 * 60 * 1000;
/* MAX_INDEX entries at well under 256 bytes each: a bigger file is not read (or parsed) at all. */
const MAX_INDEX_BYTES = MAX_INDEX * 256;
function indexFile(id, root) { return sendFile(id, root).replace(/\.json$/, '.index.json'); }
/* The part's index, or null. One that is not this part's, this company's or this member key's, too old, or malformed
   is removed as it is read: no later try can use it. */
function readIndex(id, root, key, org, memberKeyId, now) {
  let j;
  try {
    // Read only a plain file (off Windows a link is not followed), and (off Windows) one nobody but its owner can read, as
    // saveIndex writes it: checked and read through one open file, so what is checked is what is read.
    const fd = fs.openSync(indexFile(id, root), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.size > MAX_INDEX_BYTES || (process.platform !== 'win32' && (st.mode & 0o077) !== 0)) { dropIndex(id, root); return null; }
      j = JSON.parse(fs.readFileSync(fd, 'utf8'));
    } finally { fs.closeSync(fd); }
  } catch (e) { if (!(e && e.code === 'ENOENT')) dropIndex(id, root); return null; }
  const idx = (() => {
    if (!j || j.key !== key || j.org !== org || j.memberKeyId !== memberKeyId || typeof j.bucket !== 'string' || !j.bucket
      || typeof j.namingKey !== 'string' || !Number.isSafeInteger(j.born) || !(now - j.born >= 0 && now - j.born < INDEX_MAX_MS)
      || !Array.isArray(j.entries) || !j.entries.length || j.entries.length > MAX_INDEX) return null;
    const namingKey = Buffer.from(j.namingKey, 'base64');
    if (namingKey.length !== 32 || namingKey.toString('base64') !== j.namingKey) return null;
    const entries = new Map();
    for (const e of j.entries) {
      // A chunk name as the snapshot makes them, and an object key as the coordinator grants them for this hand-over
      // (its prefix, then a plain random tail): anything else would be refused at the HEAD check on every try.
      if (!Array.isArray(e) || e.length !== 3 || typeof e[0] !== 'string' || !/^[0-9a-f]{64}$/.test(e[0]) || typeof e[1] !== 'string'
        || !e[1].startsWith(`handover/${org}/${id}/`) || !/^[A-Za-z0-9_-]{1,64}$/.test(e[1].slice(`handover/${org}/${id}/`.length))
        || !Number.isSafeInteger(e[2]) || e[2] < 1) return null;
      entries.set(e[0], { key: e[1], lockedUntilMs: null, memberKeyId, size: e[2] });
    }
    return { namingKey, bucket: j.bucket, born: j.born, entries };
  })();
  if (!idx) dropIndex(id, root);
  return idx;
}
/* false when it could not be written: the index on disk is then the one before this try (a subset, under the same
   naming key), which is still right to use. */
function saveIndex(id, root, rec) {
  try {
    const f = indexFile(id, root);
    const body = Buffer.from(JSON.stringify(rec) + '\n');
    // One readIndex would refuse is not written: the one before (a subset under the same key) stays, as on a failed write.
    if (body.length > MAX_INDEX_BYTES) return false;
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    require('./securewrite').writeSecret(f, body, process.platform === 'win32' ? null : 0o600, { atomicOnly: true, umaskDefault: true });
    return true;
  } catch { return false; }
}
function dropIndex(id, root) { try { fs.rmSync(indexFile(id, root), { force: true }); } catch { /* left for the sweeps */ } }
/* After a failed try: the index for the next one, what it held plus what this try stored, under the bucket that holds
   them. Dropped when the snapshot could not use it (staleIndex), or when it hands back a manifest to send again
   (`resend`: a manifest grant answered or lost; that manifest is what is sent again, and no later try may add to a pack
   the coordinator may hold as packed). A manifest grant refused outright leaves the record packing, so the index stays
   for the next try. Kept as it was when nothing was packed (p failed before the snapshot). */
function keepIndex(id, root, key, org, p, r, now) {
  if (!p || !p.ok || !p.input || !r) return;
  // A try handed back a manifest to send again is finished from that manifest, never repacked: the index has no
  // further use, and a later try must never add chunks to a pack the coordinator may already hold as packed.
  if (r.staleIndex || r.resend) { dropIndex(id, root); return; }
  // The bucket the entries are under: this try's grants', else the input's, else the file's (a try whose HEAD check
  // confirmed nothing has no input bucket, and the file must still lose what was seen gone).
  const bucket = (typeof r.bucket === 'string' && r.bucket) || p.input.bucket || p.indexBucket;
  // Entries carried from the file are kept only under the bucket they were stored in: grants that named another bucket
  // start the index afresh with this try's own chunks.
  const carried = p.indexKeep instanceof Map ? p.indexKeep : p.input.index instanceof Map ? p.input.index : new Map();
  const entries = new Map(typeof r.bucket === 'string' && r.bucket && p.indexBucket && r.bucket !== p.indexBucket ? [] : carried);
  if (r.added instanceof Map) for (const [name, e] of r.added) if (e && typeof e.key === 'string' && Number.isSafeInteger(e.size) && e.size > 0) entries.set(name, e);
  // Nothing left to name under this try's bucket (every entry seen gone, or the old bucket's entries set aside):
  if (!entries.size) { if (p.indexKeep instanceof Map) dropIndex(id, root); return; }
  if (typeof bucket !== 'string' || !bucket) return;
  if (entries.size > MAX_INDEX) { dropIndex(id, root); return; }
  const memberKeyId = require('./backupsnapshot').memberKeyIdOf(p.input.memberPk);
  const born = Number.isSafeInteger(p.indexBorn) ? p.indexBorn : now;
  saveIndex(id, root, { key, org, memberKeyId, born, namingKey: p.input.namingKey.toString('base64'), bucket, entries: [...entries].map(([n, e]) => [n, e.key, e.size]) });
}
/* kosmos#8738: which of an index's objects the store still holds, before a try names them instead of uploading.
   The coordinator signs one HEAD per object (HAVE_ROUTE: this hand-over's own keys, while it packs, the sending side
   only); each is a whole HEAD request, read by its status and Content-Length, never a range request (a range answers
   206 for a name that does not exist). 200 with the sealed size: kept (an object of that size is under that key; keys
   are random per grant and written once, so it is that chunk). 404 or 403: gone, so dropped from the index and
   uploaded again. A 403 counts as gone because a store key that may not list its bucket (S3 without s3:ListBucket)
   answers 403, not 404, for a missing object; read as unclear, that object would never leave the index and would stop
   every later try's check. The cost: a 403 for another reason (an expired or revoked store credential, a policy that
   denies reads) also reads as gone, so those objects are uploaded again, and when every entry goes that way the index
   file is removed with them: a later try, after the fault has cleared, packs whole and the old objects count against
   the pack's cap once more (see below). Anything else packs this try whole, so a cleared store costs a re-upload, never a pack the successor
   cannot open: another length says the index is wrong ({ drop: true }: it is removed, the try packs whole); no route
   on an older Kosmos+, a refusal, a 5xx, no answer, or the check past HAVE_TOTAL_MS (checked before each request,
   so a slow coordinator call can run past it by its own timeout) stops the check ({ kept, partial }): the try uses only
   what was confirmed, the file stays, and the next try checks again. What it could not confirm is uploaded again under
   a new key while its old object may still be stored, so those bytes count against the pack's cap a second time:
   a check that keeps failing can still end a large pack as too big. The links' hosts are the coordinator's to name, as every grant's
   are: the pack's own uploads already go where it says. */
const HAVE_ROUTE = '/v1/mac/org/handover/have';
const HAVE_BATCH = 100;
const HAVE_AT_ONCE = 8;
const HAVE_TOTAL_MS = 2 * 60 * 1000;
function headUrlOk(u) {
  let url;
  try { url = new URL(u); } catch { return false; }
  return url.protocol === 'https:' && !url.username && !url.password;
}
async function stillStored(id, index, mac, fetchFn, clock) {
  const t = clock || Date.now;
  const until = t() + HAVE_TOTAL_MS;
  const kept = new Map();
  const gone = new Set();
  const all = [...index];
  // Stopping early keeps what was already confirmed, object by object: the rest is uploaded again under the same
  // naming key, so a pack too big to check in HAVE_TOTAL_MS still reuses what was seen.
  const unclear = () => ({ kept, gone, partial: true });
  for (let i = 0; i < all.length; i += HAVE_BATCH) {
    if (t() >= until) return unclear();
    const batch = all.slice(i, i + HAVE_BATCH);
    let r;
    try { r = await mac('POST', HAVE_ROUTE, { id, keys: batch.map(([, e]) => e.key) }); } catch { return unclear(); }
    const heads = r && r.ok && r.data && Array.isArray(r.data.heads) ? r.data.heads : null;
    if (!heads || heads.length !== batch.length) return unclear();
    for (let j = 0; j < batch.length; j++) {
      const h = heads[j];
      if (!h || h.key !== batch[j][1].key || typeof h.url !== 'string' || !headUrlOk(h.url)) return unclear();
    }
    // HAVE_AT_ONCE HEADs at a time; each answers 'kept', 'gone', 'drop' (another length) or 'unclear'.
    const one = async (j) => {
      const left = until - t();
      if (left <= 0) return 'unclear';
      const h = heads[j];
      const headers = h.headers && typeof h.headers === 'object' && !Array.isArray(h.headers) ? h.headers : {};
      let res;
      try { res = await fetchFn(h.url, { method: 'HEAD', headers, redirect: 'error', signal: AbortSignal.timeout(Math.min(30000, left)) }); } catch { return 'unclear'; }
      if (res.status === 404 || res.status === 403) return 'gone';   // gone: uploaded again (403: see above)
      if (res.status !== 200) return 'unclear';
      // A 200 with no length (a proxy that drops it) cannot say: unclear. Another number says the index is wrong.
      const len = res.headers.get('content-length');
      if (len === null || !/^[0-9]+$/.test(len)) return 'unclear';
      return Number(len) === batch[j][1].size ? 'kept' : 'drop';
    };
    for (let j = 0; j < batch.length; j += HAVE_AT_ONCE) {
      const got = await Promise.all(batch.slice(j, j + HAVE_AT_ONCE).map((_, k) => one(j + k)));
      if (got.includes('drop')) return { drop: true };
      got.forEach((g, k) => { if (g === 'kept') kept.set(batch[j + k][0], batch[j + k][1]); else if (g === 'gone') gone.add(batch[j + k][0]); });
      if (got.includes('unclear')) return unclear();
    }
  }
  return { kept, gone };
}
/* kosmos#8738: a sealed manifest whose grant was answered (the record is `packed`) and whose upload did not land, kept to
   be sent again: its bytes in send-<id>.manifest, and { key, bucket, chunks, tries } in send-<id>.resend.json (key: the
   part it was sealed for, as tick() builds it). Sealed to the successor's key, as it would be in the store. */
function resendFiles(id, root) { const f = sendFile(id, root); return { bytes: f.replace(/\.json$/, '.manifest'), meta: f.replace(/\.json$/, '.resend.json') }; }
function saveResend(id, root, rec, bytes) {
  if (!rec || typeof rec.key !== 'string' || typeof rec.bucket !== 'string' || !rec.bucket || !Array.isArray(rec.chunks) || !rec.chunks.length || !Number.isSafeInteger(rec.tries)) return false;
  try {
    const f = resendFiles(id, root);
    fs.mkdirSync(path.dirname(f.bytes), { recursive: true, mode: 0o700 });
    const st = require('./store');
    if (bytes) st.saveFlushed(f.bytes, bytes);   // the bytes first: a record with no bytes is read as none
    st.saveFlushed(f.meta, Buffer.from(JSON.stringify(rec) + '\n'));
    return true;
  } catch { return false; }
}
/* The kept manifest's record for a part, or null: anything missing or malformed is none (the receiver's hour then ends
   it). The bytes (up to 192 MiB) are read only when a send is due: readResendBytes. */
function readResend(id, root) {
  try {
    const rec = JSON.parse(fs.readFileSync(resendFiles(id, root).meta, 'utf8'));
    if (!rec || typeof rec.key !== 'string' || typeof rec.bucket !== 'string' || !rec.bucket || !Array.isArray(rec.chunks) || !rec.chunks.length || !Number.isSafeInteger(rec.tries)) return null;
    return rec;
  } catch { return null; }
}
/* The kept bytes; null when the file is gone, false when it is there but could not be read now (counted as a failed send). */
function readResendBytes(id, root) { try { return fs.readFileSync(resendFiles(id, root).bytes); } catch (e) { return e && e.code === 'ENOENT' ? null : false; } }
function dropResend(id, root) { const f = resendFiles(id, root); for (const x of [f.meta, f.bytes]) { try { fs.rmSync(x, { force: true }); } catch { /* left */ } } }
/* A decision file whose hand-over Kosmos+ no longer lists, a day after it was last written: removed. */
function sweepSends(open, now, root) {
  const dir = path.dirname(sendFile('x', root));
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    const m = /^send-([A-Za-z0-9_-]{1,64})\.(?:json|resend\.json|index\.json|manifest)$/.exec(n);
    if (!m || open.has(m[1])) continue;
    try { const st = fs.lstatSync(path.join(dir, n)); if (st.isFile() && now - st.mtimeMs >= 24 * 60 * 60 * 1000) fs.rmSync(path.join(dir, n), { force: true }); } catch { /* left */ }
  }
}
/* kosmos#8738: kept manifests (send-<id>.manifest and .resend.json) and pack indexes (.index.json) last written
   KEPT_MAX_MS ago or more: removed. */
const KEPT_MAX_MS = 7 * 24 * 60 * 60 * 1000;
function sweepKept(now, root) {
  const dir = path.dirname(sendFile('x', root));
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    if (!/^send-[A-Za-z0-9_-]{1,64}\.(?:resend\.json|index\.json|manifest)$/.test(n)) continue;
    try { const st = fs.lstatSync(path.join(dir, n)); if (st.isFile() && now - st.mtimeMs >= KEPT_MAX_MS) fs.rmSync(path.join(dir, n), { force: true }); } catch { /* left */ }
  }
}
/* Coordinator refusals that no retry can change, each said in this module's own words (never the coordinator's text).
   Read from a result's `code` only (kosmos#8738): a result that carries no code is never final, whatever its sentence. */
const FINAL_CODES = {
  handover_too_big: 'the agents are larger than one hand-over can carry',
  handover_wrong_state: 'the hand-over is no longer open',
  handover_not_open: 'the hand-over is no longer open',
  handover_not_yours: 'the hand-over is no longer open',
};

/* The agents for the hand-over's labels, [{ name, label }] (act on name, speak label), or a final sentence.
   rows: register.survey().agents. */
function resolveNames(labels, rows) {
  if (!Array.isArray(labels) || !labels.length || labels.some((x) => typeof x !== 'string' || !x)) return { ok: false, final: true, because: 'the hand-over names no agents' };
  const live = (rows || []).filter((r) => r && r.profile === true && !r.removed && typeof r.name === 'string');
  const names = [];
  for (const label of labels) {
    const hits = [...new Set(live.filter((r) => r.name === label || r.shownAs === label).map((r) => r.name))];
    if (!hits.length) return { ok: false, because: `there is no agent called ${label} on this computer` };   // may be mid-rename: an ordinary try
    if (hits.length > 1) return { ok: false, final: true, because: `more than one agent on this computer is called ${label}` };
    if (!names.some((n) => n.name === hits[0])) names.push({ name: hits[0], label });
  }
  return { ok: true, names };
}

/* Keep one agent's memory notes, then its newest sessions, across all its session roots, up to `cap` bytes. A file that
   cannot be read is dropped. Roots left with no files are dropped.
   kosmos#8738: a session's other files never travel without its conversation. A Claude session is its <session>.jsonl
   plus the files under <session>/ (backupsessions claudeOwned); a Grok session is the files of one <folder>/<session id>/
   in a Grok root (backupsessions grokRoot), its conversation chat_history.jsonl. Each is anchored by its conversation
   file being readable now: without it, the folder's files stand alone. A session is kept whole when it fits,
   else its conversation file alone when that fits (a readable conversation is worth more than none; subagent files or
   tool results alone are not), else skipped. Any other file (memory notes, Gemini, Codex and Muse transcripts) stands
   alone, as before. A unit over the room left is skipped while a smaller one may still fit, so a memory note over the
   whole cap is skipped too when anything else fits. When nothing fits at all, ONE file is kept, as before this
   grouping, so a hand-over is never larger for it: the first unit's conversation file, else its newest file. */
function trimSessions(roots, cap, deps) {
  const stat = (deps && deps.stat) || ((p) => fs.statSync(p));
  const units = [];
  for (const [ri, r] of roots.entries()) {
    const files = [];
    for (const rel of r.only || []) {
      try { const s = stat(path.join(r.path, rel)); if (s.isFile()) files.push({ rel, size: s.size, mtime: s.mtimeMs }); } catch { /* gone */ }
    }
    // A session is anchored by a transcript that is still there: a folder whose .jsonl is gone stands file by file.
    const tops = new Set(files.filter((f) => !f.rel.includes('/') && f.rel.endsWith('.jsonl')).map((f) => f.rel.slice(0, -'.jsonl'.length)));
    // A Grok root is named sessions/<id>/grok<tag> (backupsessions grokRoot); a rename there must change this too.
    const grok = /\/grok[^/]*$/.test(String(r.name || ''));
    const grokTops = new Set(grok ? files.map((f) => f.rel.split('/')).filter((q) => q.length === 3 && q[2] === 'chat_history.jsonl').map((q) => `${q[0]}/${q[1]}`) : []);
    const bySession = new Map();
    for (const f of files) {
      const rel = f.rel;
      const head = rel.includes('/') ? rel.slice(0, rel.indexOf('/')) : rel.endsWith('.jsonl') ? rel.slice(0, -'.jsonl'.length) : null;
      const parts = rel.split('/');
      // 'memory' is Claude's per-project memory folder (backupsessions claudeOwned), never a session: memory/... files,
      // and a top-level memory.jsonl, stand alone.
      const kind = head !== null && head !== 'memory' && tops.has(head) ? 'claude'
        : parts.length === 3 && grokTops.has(`${parts[0]}/${parts[1]}`) ? 'grok' : null;
      const session = kind === 'claude' ? head : kind === 'grok' ? `${parts[0]}/${parts[1]}` : null;
      let u = session !== null ? bySession.get(`${kind}:${session}`) : null;
      if (!u) {
        u = { r, ri, kind, files: [], size: 0, mtime: -Infinity, memory: rel === 'memory' || rel.startsWith('memory/'), first: rel, session };
        units.push(u);
        if (session !== null) bySession.set(`${kind}:${session}`, u);
      }
      u.files.push(f);
      if ((kind === 'claude' && rel === session + '.jsonl') || (kind === 'grok' && parts[2] === 'chat_history.jsonl')) u.core = f;
      u.size += f.size;
      u.mtime = Math.max(u.mtime, f.mtime);
      if (rel < u.first) u.first = rel;
    }
  }
  // The agent's memory notes (backupsessions lists them as memory/...) first, whatever their age: they are what the
  // colleague most needs, and they are usually older than the recent transcripts. Then the newest sessions, by the
  // newest file in each.
  units.sort((a, b) => (a.memory ? 0 : 1) - (b.memory ? 0 : 1) || b.mtime - a.mtime || a.ri - b.ri || (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  const keep = new Map();
  const take = (r, rels) => { if (!keep.has(r)) keep.set(r, []); keep.get(r).push(...rels); };
  let used = 0;
  for (const u of units) {
    if (used + u.size <= cap) { used += u.size; take(u.r, u.files.map((f) => f.rel)); continue; }
    // A session over the room left keeps its conversation alone when that fits; otherwise a smaller older one may.
    if (u.core && u.files.length > 1 && used + u.core.size <= cap) { used += u.core.size; take(u.r, [u.core.rel]); }
  }
  if (!keep.size && units.length) {
    const u = units[0];
    const one = u.core || u.files.slice().sort((a, b) => b.mtime - a.mtime || (a.rel < b.rel ? -1 : 1))[0];
    take(u.r, [one.rel]);
  }
  return roots.filter((r) => keep.has(r)).map((r) => Object.assign({}, r, { only: keep.get(r).sort() }));
}

function real(p) { try { return fs.realpathSync.native(p); } catch { return null; } }
/* Bytes of the files under a folder (links not followed), or null past MAX_WALK entries. It gives the event loop a
   turn every WALK_YIELD entries (kosmos#8738), so counting a large folder does not hold up the board. every: tests. */
const MAX_WALK = 200000;
const WALK_YIELD = 2000;
async function folderBytes(dir, every) {
  const step = Number.isSafeInteger(every) && every > 0 ? every : WALK_YIELD;
  let n = 0, bytes = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (++n > MAX_WALK) return null;
      if (n % step === 0) await new Promise((r) => setImmediate(r));
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) { try { bytes += fs.lstatSync(p).size; } catch { /* gone */ } }
    }
  }
  return bytes;
}
function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/* The roots of one pack, or a sentence (`final` when the agent itself decides it). names: resolveNames' [{ name, label }].
   inputs: backuptick.inputsHere() (sessions, protect, protectIncomplete). deps (tests): workerDir(name), stat. */
async function rootsFor(names, inputs, deps) {
  const d = deps || {};
  const bt = require('./backuptick');
  if (inputs.protectIncomplete) return { ok: false, because: 'a folder that must never be handed over could not be checked' };
  const protect = [];
  for (const x of inputs.protect || []) {
    if (typeof x !== 'string' || !path.isAbsolute(x)) return { ok: false, because: 'a folder that must never be handed over was not given as a full path' };
    try { protect.push(fs.realpathSync.native(x)); } catch (err) {
      if (!err || err.code !== 'ENOENT') return { ok: false, because: 'a folder that must never be handed over could not be checked' };
    }
  }
  const workerDir = d.workerDir || ((n) => require('./create').workerDir(n));
  const roots = [];
  let total = 0;
  for (const { name, label } of names) {
    const seg = bt.rootSegment(name);
    if (!seg) return { ok: false, final: true, because: `the agent ${label} has a name a pack cannot carry` };
    let dir = null;
    try { dir = workerDir(name); } catch { dir = null; }
    const rd = dir && path.isAbsolute(dir) ? real(dir) : null;
    if (!rd) return { ok: false, because: `the folder of ${label} could not be found` };   // an unmounted disk, a denied folder: an ordinary try
    if (protect.some((q) => inside(rd, q) || inside(q, rd))) return { ok: false, final: true, because: `the folder of ${label} holds, or is inside, Kosmos's own data or a sign-in folder` };
    // Only this agent's own folder (as the backup refuses a root that would hold the workers folder): never one that is
    // or holds the workers or projects folder or a project, nor one that holds, or sits inside, another agent's.
    const roots0 = [inputs.workersDir, inputs.projectsDir, ...(inputs.projects || []).map((p) => p && p.folder)].map((x) => (typeof x === 'string' && path.isAbsolute(x) ? real(x) : null)).filter(Boolean);
    // Another agent's folder is any listed folder that is not THIS one, by path: inputsHere lists an agent both by its
    // profile key (lowercased, safeKey) and by its folder's own name, so an id comparison counted a mixed-case agent's
    // own folder as another's and refused it for good (kosmos#8738 review).
    const others = (inputs.agents || []).filter((a) => a && typeof a.dir === 'string' && path.isAbsolute(a.dir)).map((a) => real(a.dir)).filter((q) => q && q !== rd);
    if (roots0.some((q) => inside(q, rd)) || others.some((q) => inside(q, rd) || inside(rd, q))) {
      return { ok: false, final: true, because: `the folder of ${label} holds other work (the workers or projects folder, or another agent's), so it is not handed over` };
    }
    const size = await folderBytes(rd);
    if (size === null) return { ok: false, final: true, because: `the folder of ${label} holds more files than one hand-over can carry` };
    total += size;
    roots.push({ name: `workers/${seg}`, path: rd });
    let s = [];
    try { s = inputs.sessions ? inputs.sessions(dir, seg, name) : []; } catch { s = []; }
    // A transcript root inside the agent's own folder is already carried there.
    s = (s || []).filter((r) => r && r.only && !(real(r.path) && inside(real(r.path), rd)));
    for (const r of trimSessions(s, SESSION_BYTES, d)) {
      for (const rel of r.only || []) { try { total += fs.statSync(path.join(r.path, rel)).size; } catch { /* gone */ } }
      roots.push(r);
    }
  }
  // Raw sizes: nothing is compressed, so a pack larger than this is larger once sealed (only duplicate files shrink it).
  if (total > (Number.isSafeInteger(d.maxPackBytes) ? d.maxPackBytes : MAX_PACK_BYTES)) return { ok: false, final: true, because: 'the agents are larger than one hand-over can carry' };
  return { ok: true, roots };
}

/* The snapshot input for one part, or a sentence. part: a /mine row. org: the enrolled company's id. */
async function packInput(part, org, deps, key, useIndex) {
  const d = deps || {};
  const pk = typeof part.seal_pub === 'string' ? Buffer.from(part.seal_pub, 'base64') : null;
  const sealable = (k) => { try { require('./hpke').hpkeSeal(k, Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0)); return true; } catch { return false; } };
  // A trial seal (hpke's own rule: 32 bytes, a canonical X25519 point): one that is not would otherwise fail inside the
  // snapshot as "failed unexpectedly".
  if (!pk || pk.length !== 32 || pk.toString('base64') !== part.seal_pub || !sealable(pk)) return { ok: false, final: true, because: 'the key for this hand-over is not one this computer can seal to' };
  // kosmos#8733: never seal to a key only Kosmos+ vouches for. The successor's computer signed it with its device key,
  // and that key must be one escrowd's signed history lists for the successor, enrolled by two admins. No history
  // (escrowd could not be asked), a stale history or an enrolment not finished yet (checkSeal's wait) is tried again as
  // a retryLater, bounded by MAX_TIE_SOFT; any other refusal is final. Nothing is packed either way. Every answer after
  // the check carries tieOk, so the tick ends a run of the check's waits even when a later step then fails (review 4).
  const nowSec = Math.floor(((d.now || Date.now)()) / 1000);
  // kosmos#8764: WHO the colleague is comes from escrowd's signed hand-over record (an admin signed the start), never
  // from part.seal_member alone, and the record must name these agents and this computer's own member as `from`.
  const hs = require('./handoverseal');
  const own = (d.deviceKey || (() => require('./backupdevicekey').deviceKey()))();
  if (!own || !own.ok) return { ok: false, retryLater: !!(own && own.retry), because: (own && own.because) || 'the device key could not be read' };
  let ownKeyHex = null;
  try { ownKeyHex = hs.keyHex(crypto.createPublicKey(own.privateKey)); } catch { ownKeyHex = null; }
  const rec = hs.checkRecord({ org, id: part.id, agents: part.agents, record: part.record, ownHistory: part.own_history, ownKeyHex, now: nowSec });
  if (!rec.ok) return rec.wait ? { ok: false, retryLater: true, tieWait: true, because: rec.because } : { ok: false, final: true, because: rec.because };
  const tie = hs.checkSeal({ org, member: rec.to, id: part.id, sealPub: part.seal_pub, sig: part.seal_sig, signer: part.seal_signer, history: part.seal_history, now: nowSec });
  if (!tie.ok) return tie.wait ? { ok: false, retryLater: true, tieWait: true, because: tie.because } : { ok: false, final: true, because: tie.because };
  return Object.assign(await packAfterTie(part, org, d, pk, useIndex === false ? null : key), { tieOk: true });
}
/* packInput past the key check: the agents, their folders and the device key. */
async function packAfterTie(part, org, d, pk, key) {
  let rows;
  try { const sv = (d.survey || (() => require('./register').survey()))(); if (!sv || !sv.ok) return { ok: false, retryLater: true, because: (sv && sv.because) || 'the agents on this computer could not be read' }; rows = sv.agents; } catch { return { ok: false, retryLater: true, because: 'the agents on this computer could not be read' }; }
  const names = resolveNames(part.agents, rows);
  if (!names.ok) return names;
  let inputs;
  try { inputs = (d.inputsHere || (() => require('./backuptick').inputsHere()))(); } catch { return { ok: false, retryLater: true, because: 'this computer could not list what to pack' }; }
  const roots = await rootsFor(names.names, inputs, d);
  if (!roots.ok) return roots;
  const dk = (d.deviceKey || (() => require('./backupdevicekey').deviceKey()))();
  if (!dk || !dk.ok) return { ok: false, retryLater: !!(dk && dk.retry), because: (dk && dk.because) || 'the device key could not be read' };
  const keys = require('./backupkeys');
  const snap = require('./backupsnapshot');
  // kosmos#8738: an earlier try's index (same part, same company) gives its naming key, its bucket and what it stored.
  const idx = typeof key === 'string' ? readIndex(part.id, d.root, key, org, snap.memberKeyIdOf(pk), (d.now || Date.now)()) : null;
  const namingKey = idx ? idx.namingKey : keys.newNamingKey();
  return { ok: true, names: names.names.map((n) => n.name), indexBorn: idx ? idx.born : undefined, indexBucket: idx ? idx.bucket : undefined, input: Object.assign({
    roots: roots.roots, memberPk: pk, namingKey, namingKeyId: keys.namingKeyId(namingKey), deviceKey: dk.privateKey,
    ctx: snap.handoverContext(org, part.id), handover: { id: part.id, prefix: `handover/${org}/${part.id}/` },
  }, idx ? { index: idx.entries, bucket: idx.bucket } : {}) };
}

const PLAIN = /^[A-Za-z0-9_-]{1,64}$/;
/* The parts this computer packs now: side send, state packing, a key to seal to. */
function sendable(data) {
  const rows = data && Array.isArray(data.handovers) ? data.handovers : [];
  return rows.filter((h) => h && h.side === 'send' && h.state === 'packing' && typeof h.seal_pub === 'string' && typeof h.id === 'string' && PLAIN.test(h.id));
}

/* One tick. state: { running, failed: Map id -> { because, key }, retryAt: Map id -> ms, attempts: Map id -> n,
   packed: Set, open }. deps
   (tests): macRequest, org(), now(), takeSnapshot, and packInput's. */
async function tick(state, deps) {
  const d = deps || {};
  if (state.running) return { skipped: true };
  // kosmos#8738: a tick that threw (a step documented never to) waits SOFT_RETRY_MS before the next, never every tick.
  // A wait further off than one wait (the clock was set back) is dropped, never held for however long it went back.
  { const t = (d.now || Date.now)(); if (typeof state.thrownUntil === 'number' && state.thrownUntil > t + SOFT_RETRY_MS) state.thrownUntil = undefined; if (typeof state.thrownUntil === 'number' && state.thrownUntil > t) return { ok: false, because: 'the hand-over could not be checked' }; }
  state.running = true;
  try {
    const org = (d.org || (() => { const oe = require('./orgenroll'); const r = oe.mayReport() ? oe.readEnrollment() : null; return r && r.org ? r.org.id : null; }))();
    const now = (d.now || Date.now)();
    // kosmos#8738: no company readable here (left, removed, or its words not accepted for now): a kept manifest (up to
    // 192 MiB) a week old goes; no send of it could still help by then. Decision files are left for when it reads again.
    if (typeof org !== 'string' || !PLAIN.test(org)) { state.open = []; sweepKept(now, d.root); return { ok: true, none: true }; }
    const mac = d.macRequest || ((m, r, b) => require('./remote').macRequest(m, r, b));
    const mine = await mac('POST', MINE_ROUTE, {});
    if (!mine || !mine.ok) { state.open = []; return { ok: false, because: (mine && mine.because) || 'Kosmos+ did not answer' }; }   // nothing known: say nothing rather than an old line
    sweepSends(new Set((mine.data && Array.isArray(mine.data.handovers) ? mine.data.handovers : []).map((h) => h && h.id)), now, d.root);
    // What the leaving member is told (notice): every open part this computer sends, as the company named its agents.
    const rows = mine.data && Array.isArray(mine.data.handovers) ? mine.data.handovers : [];
    state.open = rows.filter((h) => h && h.side === 'send' && typeof h.id === 'string' && PLAIN.test(h.id) && Array.isArray(h.agents))
      .map((h) => ({ id: h.id, agents: h.agents.filter((x) => typeof x === 'string' && x) }));
    // kosmos#8738: a part whose manifest grant was answered but whose upload did not land: the same sealed manifest again.
    for (const part of rows) {
      if (!part || part.side !== 'send' || (part.state !== 'packed' && part.state !== 'receiving') || typeof part.id !== 'string' || !PLAIN.test(part.id) || state.packed.has(part.id)) continue;
      const key = `${part.seal_pub}|${(Array.isArray(part.agents) ? part.agents : []).join('\n')}`;
      // Given up on sending it again (even if its files could not be removed). A pack's own final does not stop this: a
      // manifest kept from that last try may still finish a `packed` hand-over.
      { const f = state.failed.get(part.id); if (f && f.key === key && f.resend === true) continue; }
      const kept = readResend(part.id, d.root);
      if (!kept) {
        // A give-up decided before a restart: its sentence again, for the notice (no files are left to send).
        if (!state.failed.has(part.id)) { const rec = readSend(part.id, d.root); if (rec.key === key && typeof rec.final === 'string') state.failed.set(part.id, { key, because: rec.final, stopped: true, resend: rec.resendFinal === true }); }
        continue;
      }
      if (kept.key !== key || kept.org !== org) { dropResend(part.id, d.root); continue; }   // another part, or company: never its manifest
      // Given up before a restart, its files left (their removal failed): never sent again.
      { const rec = readSend(part.id, d.root); if (rec.key === key && rec.resendFinal === true && typeof rec.final === 'string') { state.failed.set(part.id, { key, because: rec.final, stopped: true, resend: true }); dropResend(part.id, d.root); continue; } }
      if ((state.retryAt.get(part.id) || 0) > now) continue;
      // The last send's time, kept on disk: a restart waits out the rest of SOFT_RETRY_MS rather than spend a send.
      if (Number.isSafeInteger(kept.at) && kept.at <= now && now - kept.at < SOFT_RETRY_MS) { state.retryAt.set(part.id, kept.at + SOFT_RETRY_MS); continue; }
      const bytes = readResendBytes(part.id, d.root);
      if (bytes === null) { dropResend(part.id, d.root); continue; }
      const put = d.uploadManifest || require('./backupupload').uploadManifest;
      let r = bytes === false ? { ok: false, because: 'the kept manifest could not be read on this computer' } : null;
      if (bytes !== false) try { r = await put({ macRequest: mac }, bytes, { bucket: kept.bucket, chunks: kept.chunks, handover: { id: part.id, prefix: `handover/${org}/${part.id}/` } }); } catch { r = null; }
      // A 412: the manifest key (write-once, granted for this hash only) already holds it, so the earlier upload landed.
      if (r && (r.ok || r.httpStatus === 412)) {
        dropResend(part.id, d.root); dropSend(part.id, d.root);
        state.packed.add(part.id); state.failed.delete(part.id); state.retryAt.delete(part.id);
        return { ok: true, id: part.id };
      }
      const later = Boolean(r && r.retryLater);
      const tries = kept.tries + (later ? 0 : 1);
      const soft = later ? (Number.isSafeInteger(kept.soft) ? kept.soft : 0) + 1 : 0;
      const code = r && r.code;
      // A record that cannot be written cannot count its sends: given up rather than sent without a ceiling.
      const saved = !(tries >= MAX_RESEND || soft >= MAX_SOFT || FINAL_CODES[code]) && saveResend(part.id, d.root, { key, org, bucket: kept.bucket, chunks: kept.chunks, tries, soft, at: now });
      if (!saved) {
        // Given up: the receiving computer ends the hand-over as failed once its hour runs out (a `packed` part cannot be
        // ended from here: /done from this side is for a part still packing).
        dropResend(part.id, d.root);
        const because = 'the last part of the pack could not be sent; your company can cancel this hand-over and start a new one';
        state.failed.set(part.id, { key, because, stopped: true, resend: true });
        writeSend(part.id, d.root, Object.assign({}, readSend(part.id, d.root), { key, final: because, stopped: true, resendFinal: true }));
      } else state.retryAt.set(part.id, now + SOFT_RETRY_MS);
      return { ok: false, id: part.id, because: (r && r.because) || 'the manifest could not be sent again' };   // one send per tick
    }
    for (const part of sendable(mine.data)) {
      const key = `${part.seal_pub}|${(part.agents || []).join('\n')}`;
      // What an earlier run decided, kept on disk; a changed part (a new key, other agents) starts again.
      if (!state.loaded.has(part.id)) {
        state.loaded.add(part.id);
        const rec = readSend(part.id, d.root);
        if (rec.key === key) {
          if (Number.isSafeInteger(rec.attempts)) state.attempts.set(part.id, rec.attempts);
          if (Number.isSafeInteger(rec.soft)) state.soft.set(part.id, rec.soft);
          if (Number.isSafeInteger(rec.tieSoft)) state.tieSoft.set(part.id, rec.tieSoft);
          if (rec.spent === true) state.spent.add(part.id);
          if (rec.inflight === true) {   // the board stopped during a try: count it, and its bytes may be on the coordinator
            state.attempts.set(part.id, (state.attempts.get(part.id) || 0) + 1);
            state.spent.add(part.id);
          }
          if (typeof rec.final === 'string') state.failed.set(part.id, { key, because: rec.final, stopped: rec.stopped === true });
        }
      }
      const f = state.failed.get(part.id);
      if (f && f.key === key) {
        // kosmos#8738: decided already. Tell Kosmos+ once that this computer gave up, so the record ends `failed` and the
        // company can start a new hand-over (it stayed `packing` before). Answered only by an accept, or by the refusal
        // that says the part is already past this (handover_wrong_state). Anything else is asked again next tick:
        // no answer, a 5xx, a rate limit or clock refusal, and not_yours too (an older Kosmos+ without the step answers
        // that, and must still get the stop once it has it). The part stays listed only while it is open, so this ends.
        // Once it ends, /mine no longer lists it and the leaving member's notice goes with it: nothing is moving any
        // more, and the company's audit list keeps the record (review 2: decided, not an omission).
        if (!f.stopped) {
          let r = null;
          try { r = await mac('POST', DONE_ROUTE, { id: part.id, ok: false }); } catch { r = null; }
          const code = r && !r.ok ? require('./backupupload').refusalOfAnswer(r).code : null;
          const answered = Boolean(r && (r.ok || code === 'handover_wrong_state'));
          if (answered) {
            f.stopped = true;
            const rec = readSend(part.id, d.root);
            writeSend(part.id, d.root, Object.assign({}, rec, { key, final: f.because, stopped: true }));
          }
        }
        continue;   // a changed part is tried again
      }
      if (f) { state.failed.delete(part.id); state.staleIndex.delete(part.id); state.attempts.delete(part.id); state.soft.delete(part.id); state.tieSoft.delete(part.id); state.spent.delete(part.id); dropSend(part.id, d.root); }
      if (state.packed.has(part.id)) continue;   // packed in this run; the record moves on its own
      if ((state.retryAt.get(part.id) || 0) > now) continue;
      // After the snapshot found an index stale, none is offered to this part again in this run (even a newer one, or
      // a file that could not be removed); a restart clears it. Each later try packs whole under a new naming key, so
      // what earlier tries stored counts against the pack's cap again: a stale index can still end a large pack as
      // too big.
      const p = await packInput(part, org, d, key, !state.staleIndex.has(part.id));
      // The key checked out (checkSeal), so the run of its waits (an enrolment, escrowd) is over, whatever the steps
      // after it then say. Those waits have their own count (tieSoft, kept on disk): the network or quota run (soft) is
      // never reset by them, nor they by it.
      if (p.tieOk) state.tieSoft.delete(part.id);
      let r = p;
      if (p.ok) {
        const take = d.takeSnapshot || require('./backupsnapshot').takeSnapshot;
        // The real snapshot never throws (it answers a failure, with what it stored). A throw from elsewhere keeps no
        // index of this try (keepIndex runs only on an answer): its chunks are uploaded again, never named wrongly.
        // kosmos#8738: an index is used only for objects the store is seen to hold; one it cannot check is not used.
        if (p.input.index instanceof Map) {
          const seen = await stillStored(part.id, p.input.index, mac, d.fetch || fetch, d.haveClock);
          // What the file keeps after this try: every entry but those seen gone (one not yet checked stays for the
          // next check); this try's own uploads are added over it in keepIndex.
          if (seen.gone) p.indexKeep = new Map([...p.input.index].filter(([n]) => !seen.gone.has(n)));
          if (seen.kept && seen.kept.size) p.input.index = seen.kept;
          else {
            delete p.input.index; delete p.input.bucket;
            // Kept when the check may pass later: keepIndex rewrites it after this try, less what was seen gone, plus
            // whatever this try stored (under the same naming key); it is left as it was only if nothing was gone.
            // Shown wrong: removed, and this try's own index starts afresh (its own first try, no bucket to match). The
            // naming key carries on: it names content only, and none of the old entries is kept.
            if (seen.drop) { dropIndex(part.id, d.root); p.indexBorn = undefined; p.indexBucket = undefined; }
          }
        }
        // Noted before the upload: a board that quits part way leaves `inflight`, which the next run reads as a try that
        // counted and may have been granted bytes (it cannot know it was not).
        writeSend(part.id, d.root, { key, attempts: state.attempts.get(part.id) || 0, soft: state.soft.get(part.id) || 0, tieSoft: 0, spent: state.spent.has(part.id), inflight: true });
        // kosmos#8738: a new try makes a new manifest, so one kept from an earlier try (its grant's answer lost, the record
        // still packing) is never the one to send any more.
        dropResend(part.id, d.root);
        r = await take(p.input, { macRequest: mac });
        if (!r || typeof r !== 'object') r = { ok: false, because: 'the pack failed unexpectedly' };
      }
      state.retryAt.delete(part.id);
      if (r.ok) { state.packed.add(part.id); state.staleIndex.delete(part.id); state.failed.delete(part.id); state.attempts.delete(part.id); state.soft.delete(part.id); state.tieSoft.delete(part.id); dropSend(part.id, d.root); }
      else {
        const grantedNow = !!(r.added && r.added.size) || r.grantSpent === true;
        keepIndex(part.id, d.root, key, org, p, r, now);
        if (r.staleIndex) state.staleIndex.add(part.id);
        // A network refusal or a quota (retryLater) is not the pack's: tried next tick, not counted.
        const tries = (state.attempts.get(part.id) || 0) + (r.retryLater ? 0 : 1);
        if (!r.retryLater) state.soft.delete(part.id);   // the retryLater run is IN A ROW: a counted failure ends it
        state.attempts.set(part.id, tries);
        const code = r.code;
        // Every grant counts against the pack's cap on the coordinator and a new try uploads again, so "too big" after a
        // try that uploaded is the earlier try's bytes, not the agents' size.
        let said = FINAL_CODES[code];
        // `spent`: an earlier try was granted bytes (kept on disk), counted or not, so the cap may hold its uploads.
        // "No longer open" after an earlier try was granted bytes is most likely that try's manifest grant having moved the
        // record to packed before its upload landed (the KNOWN note in the header): say so, not that the hand-over closed.
        if (code === 'handover_wrong_state' && state.spent.has(part.id)) said = 'an earlier try may have left the pack half sent; your company can cancel this hand-over and start a new one';
        if (code === 'handover_too_big' && state.spent.has(part.id)) said = 'an earlier try used up the room Kosmos+ keeps for this hand-over; your company can cancel this hand-over and start a new one';
        let final = null;
        // kosmos#8738: the manifest grant was answered (the record is `packed` now) but its upload did not land: keep the
        // sealed manifest and send it again (the loop above), rather than a new try that the coordinator would refuse.
        // Only when the grant was certainly answered does this skip the decisions below. A grant whose answer was lost keeps
        // the manifest too (it may be `packed` now), but goes through the usual retryLater wait and MAX_SOFT ceiling.
        // A lost answer goes through the retryLater wait below, so its time is kept (a restart then waits too); a certain
        // grant is sent at the next tick.
        const kept = r.resend && Buffer.isBuffer(r.resend.bytes) && saveResend(part.id, d.root, Object.assign({ key, org, bucket: r.resend.bucket, chunks: r.resend.chunks, tries: 0 }, r.grantSpent === true ? {} : { at: now }), r.resend.bytes);
        if (kept && r.grantSpent === true) {
          state.retryAt.delete(part.id);   // the first send at the next tick: the receiver's hour is already running
          if (grantedNow) state.spent.add(part.id);
          writeSend(part.id, d.root, { key, attempts: tries, soft: state.soft.get(part.id) || 0, tieSoft: state.tieSoft.get(part.id) || 0, spent: state.spent.has(part.id) });
          return { ok: false, id: part.id, because: r.because };
        }
        if (r.final || said) final = said || r.because || 'the pack did not finish';
        else if (tries >= MAX_ATTEMPTS) final = `Kosmos tried ${tries} times and could not finish the pack; your company can cancel this hand-over and start a new one`;
        else if (r.retryLater && r.tieWait) {
          // kosmos#8733: the key could not be checked yet. Its own count, MAX_TIE_SOFT in a row (a day, as the receiver's
          // wait for the same cause), reset only when the key checks out; it leaves the network run alone.
          const ts = (state.tieSoft.get(part.id) || 0) + 1;
          state.tieSoft.set(part.id, ts);
          if (ts >= MAX_TIE_SOFT) final = `${r.because}, and that did not change for a day; your company can cancel this hand-over and start a new one`;
          else state.retryAt.set(part.id, now + SOFT_RETRY_MS);
        } else if (r.retryLater) {
          // Not counted as an attempt, but not every tick for ever: backed off, and final past MAX_SOFT in a row.
          const soft = (state.soft.get(part.id) || 0) + 1;
          state.soft.set(part.id, soft);
          if (soft >= MAX_SOFT) final = 'Kosmos+ kept asking this computer to wait, so the pack did not finish; your company can cancel this hand-over and start a new one';
          else state.retryAt.set(part.id, now + SOFT_RETRY_MS);
        } else state.retryAt.set(part.id, now + RETRY_MS);
        if (final) { state.failed.set(part.id, { key, because: final }); dropIndex(part.id, d.root); }
        // A kept manifest (a lost answer: it may be `packed` now) is sent SOFT_RETRY_MS on at the latest, whatever the
        // pack's own wait: the receiver's hour may already be running.
        if (kept && !final) state.retryAt.set(part.id, Math.min(state.retryAt.get(part.id) || Infinity, now + SOFT_RETRY_MS));
        if (grantedNow) state.spent.add(part.id);
        writeSend(part.id, d.root, Object.assign({ key, attempts: tries, soft: state.soft.get(part.id) || 0, tieSoft: state.tieSoft.get(part.id) || 0, spent: state.spent.has(part.id) }, final ? { final } : {}));
      }
      return { ok: r.ok === true, id: part.id, because: r.ok ? undefined : r.because };   // one pack per tick
    }
    return { ok: true, none: true };
  } catch {
    state.open = [];   // nothing known: say nothing rather than an old line
    state.thrownUntil = (d.now || Date.now)() + SOFT_RETRY_MS;
    return { ok: false, because: 'the hand-over could not be checked' };
  } finally { state.running = false; }
}

function newSendState() { return { running: false, staleIndex: new Set(), failed: new Map(), retryAt: new Map(), attempts: new Map(), soft: new Map(), tieSoft: new Map(), spent: new Set(), packed: new Set(), loaded: new Set(), open: [] }; }

/* The board's own timer. Never throws. */
function startTick(deps) {
  const d = deps || {};
  const state = newSendState();
  const run = () => { tick(state, d).catch(() => {}); };
  const t = (d.setInterval || setInterval)(run, d.everyMs || EVERY_MS);
  if (t && typeof t.unref === 'function') t.unref();
  return Object.assign(() => (d.clearInterval || clearInterval)(t), { tick: () => tick(state, d), state });
}

/* Off unless KOSMOS_ORG_HANDOVER=1 is in the BOARD's environment. The coordinator has its own switch of the same name in
   its own environment; the two are set separately, and until this one is set no company computer asks /mine every few
   minutes. */
function enabled(env) { return String(((env || process.env).KOSMOS_ORG_HANDOVER) || '').trim() === '1'; }
let here = null;
function startHere(env) { if (!enabled(env)) return null; if (!here) here = startTick({}); return here; }

/* For the leaving member's screen: the agents moving, and why a pack stopped if one did (a `final` failure only: its
   sentence is this module's own, never a coordinator's text), or null. Read from the last /mine answer, so it is at most
   one tick old. A notice, not a consent ask: the company decided. */
function notice(state) {
  const st = state || (here && here.state);
  if (!st || !Array.isArray(st.open) || !st.open.length) return null;
  const agents = [...new Set(st.open.flatMap((h) => h.agents))];
  if (!agents.length) return null;
  const failed = st.open.map((h) => st.failed.get(h.id)).find(Boolean);
  return failed ? { agents, stopped: failed.because } : { agents };
}

module.exports = { MAX_RESEND, KEPT_MAX_MS, sweepSends, sweepKept, newSendState, MAX_SOFT, MAX_TIE_SOFT, SOFT_RETRY_MS, MINE_ROUTE, SESSION_BYTES, RETRY_MS, MAX_ATTEMPTS, resolveNames, trimSessions, folderBytes, rootsFor, packInput, HAVE_ROUTE, sendable, tick, startTick, enabled, startHere, notice };
