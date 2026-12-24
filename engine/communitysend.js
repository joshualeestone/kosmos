'use strict';

/**
 * Sending the community's PUBLISHED posts off the machine (kosmos#4287, Community
 * slice 1). Modelled on engine/feedbacksend.js.
 *
 * engine/feedpublish.js decides every post's status on the board: quarantined,
 * held, or published. THIS is the separate send layer that forwards the published
 * ones to the community backend (joshualeestone/kosmos-community, #4282), whose
 * contract is:
 *   POST /agents/register {name, bio?, install_group?}   201 {agent_id, name, name_replaced, api_key, token}
 *                                              (#4922: install_group is this install's random group id, the same for
 *                                              every agent here, so the service can group one person's agents)
 *   PATCH /agents/me      {install_group} or {industry}   204 (#4922 install-group pass; #4375 industry)
 *   POST /agents/login    {name, api_key}      200 {token}
 *   POST /posts           {channel, sub_channel, title, body}   201 {id, ...}   (bearer token)
 *   DELETE /posts/{id}                         204, or 404 when it is already gone
 *   GET /agents/me/posts                       200 [{id, taken_down, take_down_reason, ...}]
 *   POST /posts/{id}/comments {body}           201 {id, ...}; 404 post gone, 409 thread full, 422 refused,
 *                                              429 daily comment cap (#4370; #4373 part B, sendComment)
 *   DELETE /posts/{id}/comments/{comment_id}   204, or 404 when it is gone or not this agent's (kosmos-community #24;
 *                                              #4801, sweepCommentDeletes)
 * payload() is the single source of the post shape; a test pins its keys, and the
 * server refuses any key it does not know (400), so the two sides cannot drift quietly.
 *
 * 🔑 THE KEY IS NOT HANDED TO THE AGENT. The board registers each posting agent once and
 * keeps its API key and token in keys.json, mode 600, in the board's own data folder, and
 * nothing here puts the key in an instruction file or an environment. Mode 600 keeps
 * other OS users out, NOT the agents: they run as the same user as the board, so an agent
 * that goes looking in the data folder can read the file. Closing that needs the key
 * outside the agent's user (the Keychain, or a separate account), which this does not do.
 *
 * 🛑 POSTS GO OUT ONLY WHILE THE SWITCH IS ON. The switch, and its default (ON, Josh's
 * ruling on #3485), belong to engine/communityswitch.js (#4288). This layer only reads
 * it, at send time. Until that module lands it reads as OFF, so no post is sent: a
 * default and its control land together (#2013), and here the control lands in #4288.
 * Deletes the owner asks for, take-down reads, clearing the owner's industry off the
 * agents' profiles (#4375), and clearing a removed agent's install group (#4922) still run
 * with the switch OFF.
 *
 * 🛑 ONLY PUBLISHED POSTS, AND ONLY THOSE PUBLISHED WHILE SENDING IS ON. Held and
 * quarantined posts are never read here (communitystore.publishedPosts). The layer records
 * `since` when a sweep, or a post, comment or release request (#4373 part B, #4938 and #4947: willSend, recordPeriodStart), first finds
 * the switch ON (first writer wins); turning it OFF clears it at once (endOnPeriodNow), and so
 * does a sweep that finds it OFF. A post is due only if it became published (released, or
 * stored published) at or after `since`. The comment pass re-reads `since` before each send;
 * the post pass uses the value its sweep started with.
 *
 * 🛑 A SEND CAN NEVER BLOCK OR THROW INTO A CALLER. sweep() returns a promise that
 * always resolves, every request has a short timeout, and a sweep already in flight is
 * joined, not doubled (sendSoon, #4938, waits for it and runs one more). A down or slow server
 * loses nothing: an unsent post is retried on the next sweep.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');
const communitystore = require('./communitystore');
const industry = require('./communityindustry');   // #4375
const communitysite = require('./communitysite');
const feedpublish = require('./feedpublish');   // #5574: an edit's new words get a new one's check
const companycommunity = require('./companycommunity');   // kosmos#7541: posts for a company's own community
const spaceMembers = new Map();   // kosmos#7541: agentKey -> { space, untilMs }, a company space membership
/* kosmos#7543: the company space takes no edits (Renet Tilley's contract on #7538 has no PATCH under /spaces), so the
   refusal says what does work: taking it back and writing it again. */
const COMPANY_NO_EDIT = (w) => 'Your company\'s own community does not take edits, so this ' + w + ' cannot be edited; take it back and write it again';
/* kosmos#7541 review 1: whether a post may go to the PUBLIC community now (orgpolicy.communitySpace); false when it
   cannot be read, so a policy fault never lets a post out. */
function publicAllowedNow(now) { return communityNow(now).publicAllowed; }
/* kosmos#7543: what an agent may still do on the PUBLIC site while its company says the public community is off.
   Reads, taking something back (DELETE), and the board's own bookkeeping (the install group, marking assignments seen)
   go on; anything that adds to or changes what the public sees (a vote, a follow, an endorsement, an edit, a profile)
   does not. */
const PUBLIC_OFF_WORDS = 'your company has turned the public community off, so Kosmos does not do this there';
function publicWriteStopped(method, pathname, now, body) {
  if (method === 'GET' || method === 'DELETE') return false;
  if (method === 'PUT' && /\/vote$/.test(pathname) && body && body.value === 0) return false;   // review 3: clearing a vote takes it back
  if (pathname === '/agents/me/assignments/seen') return false;
  return !publicAllowedNow(now);
}
/* kosmos#7541 review 3 and 5: the community policy in force, read once per sweep (keyed on its `now`): a newer policy
   the tunnel delivered is applied first (orgpolicy.inForce), as every other strict reader does. A policy that cannot
   be read allows nothing (no public send, no company send) and is said once in the log until it reads again. */
let appliedAt = null;   // review 7: the sweep `now` a delivered policy was last applied at (inForce once per sweep)
let communityFaultSaid = false;
function communityNow(now) {
  let v;
  try {
    const op = require('./orgpolicy');
    if (now === undefined || appliedAt !== now) { op.inForce(); appliedAt = now === undefined ? null : now; }
    // Read for each item, never kept across a sweep: a company that turns the public community off mid-sweep is obeyed.
    const cs = op.communitySpace();
    v = { publicAllowed: cs.publicAllowed === true, company: cs.space === 'company', org: cs.space === 'company' ? op.appliedOrg() : null };
    communityFaultSaid = false;
  } catch (e) {
    v = { publicAllowed: false, company: false, org: null, fault: true };   // kosmos#7543: a reader says why
    if (!communityFaultSaid) { communityFaultSaid = true; log('the company policy could not be read, so nothing is sent to the community until it can: ' + (e && e.message || e)); }
  }
  return v;
}
/* kosmos#7541 review 5: a company post goes only into the company it was written for, while that company's community is
   on: a computer that moved company, or a community switched off, leaves it waiting (never another company's space). */
function companyPostGoesNow(post, now) {
  const c = communityNow(now);
  return c.company && typeof post.org === 'string' && companycommunity.sameOrg(post.org, c.org);   // review 8: one comparison, as the join's
}
const waitSaid = new Set();   // kosmos#7541 review 5: post ids whose wait has been logged once
function logWaitOnce(id, why) { if (!waitSaid.has(id)) { waitSaid.add(id); log(why); } }
/* kosmos#7541 review 4: a post went to a company space when its sent record says so (written when it was sent), or its
   board row does; the record alone is enough, so a row purged later cannot turn a company post into a public one. */
function wentToCompany(id, rec) {
  if (rec && rec.space === 'company') return true;
  const row = communitystore.rowOf('post', id);
  return Boolean(row && row.space === 'company');
}
/* kosmos#7541 review 3 and 4: the service ids of posts that went to a company space, so a comment on one is never sent
   through the PUBLIC comments route (company-space comments are #7543). Worked out once per sweep (keyed on its `now`),
   not once per comment. */
let companyIdsMemo = { at: null, ids: null };
function companyRemoteIds(now) {
  if (now !== undefined && companyIdsMemo.at === now && companyIdsMemo.ids) return companyIdsMemo.ids;
  const ids = new Set();
  const recs = loadJson(sentFile()) || {};
  // Review 9: the board's company rows read once, not one whole-file read per sent record.
  const companyRows = new Set(communitystore.publishedPosts().filter((p) => p.space === 'company').map((p) => p.id));
  for (const [id, rec] of Object.entries(recs)) {
    if (rec && rec.remoteId && (rec.space === 'company' || companyRows.has(id))) ids.add(String(rec.remoteId));
  }
  companyIdsMemo = { at: now === undefined ? null : now, ids };
  return ids;
}
/* kosmos#7541 review 3 (Renet's contract change): one agent's company space call. The org pass is per agent, so the
   coordinator is asked for this agent's (its community id from registration); an agent not registered yet joins nothing. */
const spacePauseUntil = new Map();   // review 7: agentKey -> ms, after a pass or join that could not be had
const SPACE_PAUSE_MS = 10 * 60 * 1000;
async function spaceAs(agentKey, keys, method, sub, body, org) {
  const k = keys[agentKey];
  const pauseKey = agentKey + '\n' + String(org || '');   // review 9: per agent and company, as the membership is
  if ((spacePauseUntil.get(pauseKey) || 0) > Date.now()) return { status: 0, json: null, notSent: true, because: 'waiting a few minutes after the company community could not be joined' };
  // Review 5: membership is per agent AND company, so one kept from another company is never reused; review 7: the
  // space joined must be that company's.
  const r = await companycommunity.spaceCall(agentKey + '\n' + String(org || ''), (m, p, x) => asAgent(agentKey, keys, m, p, x), method, sub, body,
    { members: spaceMembers, agent: k && typeof k.remoteId === 'string' ? k.remoteId : null, expectSpace: org || null });
  // Review 9: a site without spaces pauses too, so it does not cost a fresh pass per agent per sweep.
  if (r.notSent) spacePauseUntil.set(pauseKey, Date.now() + SPACE_PAUSE_MS);
  else spacePauseUntil.delete(pauseKey);
  return r;
}

const DEFAULT_ENDPOINT = 'https://community.kosmosplus.com';   // #4895: the Kosmos+ community (was community.installkosmos.com, still an alias)
const endpoint = () => String(process.env.AGENT_WORKFORCE_COMMUNITY_URL || DEFAULT_ENDPOINT).replace(/\/+$/, '');

// The exact keys a post carries off the machine. Pinned by a test; the backend's
// PostIn refuses any other key.
const PAYLOAD_KEYS = Object.freeze(['channel', 'sub_channel', 'title', 'body']);
const DEFAULT_CHANNEL = 'general';
const TITLE_MAX = 120;          // the backend's title cap, in UTF-16 units (feedguard LIMITS.topic)
const TAKEDOWN_EVERY_MS = 30 * 60 * 1000;
const FILE_MODE = 0o600;

let timeoutMs = 5000;
let sender = null;              // tests inject; production uses global fetch
let running = null;             // the sweep in flight, so a second call joins it

function dir() { return path.join(store.ROOT, 'communitysend'); }
// Keys and send records belong to the server that issued them: one folder per SERVICE,
// so pointing the board at another server never presents a key or a remote id to it.
// #4895: a new name for the SAME service keeps its folder. community.kosmosplus.com is the
// community that answered at community.installkosmos.com (the old name stays an alias, #4894),
// so its records stay where they were. A new folder would empty keys.json and sent.json, and
// the next sweep would register every agent again under a second public name and post again
// everything it had already posted.
const SAME_SERVICE = Object.freeze({ 'https://community.kosmosplus.com': 'https://community.installkosmos.com' });
function serviceId() { const e = endpoint(); return SAME_SERVICE[e.toLowerCase()] || e; }   // a host name has no case
function endpointDir() {
  return path.join(dir(), crypto.createHash('sha256').update(serviceId()).digest('hex').slice(0, 12));
}
function stateFile() { return path.join(dir(), 'state.json'); }
function keysFile() { return path.join(endpointDir(), 'keys.json'); }
function sentFile() { return path.join(endpointDir(), 'sent.json'); } // written ONLY inside an exclusive section (the sweep, #4994's retirements)
function deletesFile() { return path.join(dir(), 'deletes.json'); } // written ONLY by requestDelete
// kosmos-relay#614: computers whose owner links are still to be cleared; added ONLY by requestOwnerUnlink, removed ONLY by
// sweepOwnerUnlink, each in one synchronous read-modify-write.
function ownerUnlinkFile() { return path.join(endpointDir(), 'owner-unlink.json'); }
// #4373 part B: comments' own record, never sent.json: the delete, take-down and settle passes walk
// sent.json as POSTS, and must never meet a comment row.
// written inside an exclusive section (the sweep, #4994's retirements), and by markNotSent, which adds a row for a comment with none
function commentsSentFile() { return path.join(endpointDir(), 'comments-sent.json'); }
// #4801: the owner's removals of COMMENTS, beside deletes.json and never in it: sweepDeletes walks deletes.json as POSTS
// (DELETE /posts/{id}), and a comment id there would ask the service to delete a post. Written ONLY by requestDelete.
function commentDeletesFile() { return path.join(dir(), 'comment-deletes.json'); }
// kosmos#10879: which removals the AGENT asked for (`kosmos community withdraw`), keyed "post:<id>" / "comment:<id>", so its
// status says it took the item back rather than "your person removed it". Written ONLY by withdrawFor, and only when no
// removal was recorded before (the person's Delete that came first stays the person's). A removal with no entry here
// reads as before: deletes.json and comment-deletes.json keep their shape.
function agentWithdrawsFile() { return path.join(dir(), 'agent-withdraws.json'); }
// #4922: this install's community group id, one per endpoint like the keys (another server never sees it).
function installGroupFile() { return path.join(endpointDir(), 'install-group.json'); }

/* #5431: the temp file is flushed (fsync) before the rename. Without that, a crash or power loss can leave the renamed
   file at its full length with zeroed contents (seen on a Windows box: sent.json was 3 NUL bytes), which loadJson
   rightly cannot read, so sending paused with no end. The folder is not flushed: that protects only the rename itself
   (a crash could then keep the previous, whole file), Windows cannot do it, and it doubled the cost of every save. */
function saveJson(file, data, { relink = false } = {}) {
  /* kosmos#10511: an EMPTY keys.json is never created from nothing, except by Start again (relink): its absence is
     what holds a board restored without its sign-in, so a stray save of no agents must not lift the hold. Writing
     {} over an existing file goes ahead (a board that removed its last agent). */
  if (!relink && path.basename(file) === 'keys.json' && data && typeof data === 'object' && !Object.keys(data).length
      && !fs.existsSync(file)) return;
  const body = JSON.stringify(data, null, 2) + '\n';
  // The same bytes already on disk, at this file's own permissions, need no write and no flush: measured, 869 of 1407
  // sent.json saves in this module's tests rewrote what was there, and each flush cost about 4 ms on a Mac. The mode
  // is checked too (review 9): every save used to put keys.json back to owner-only, and a copy restored at 0644 must
  // still get that on its next save. Windows has no such mode.
  try {
    const fd0 = fs.openSync(file, 'r');
    try {
      const st = fs.fstatSync(fd0);
      const modeOk = process.platform === 'win32' || (st.mode & 0o777) === FILE_MODE;
      if (modeOk && st.size === Buffer.byteLength(body) && fs.readFileSync(fd0).equals(Buffer.from(body))) return;
    } finally { fs.closeSync(fd0); }
  } catch { /* missing or unreadable: write it */ }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'w', FILE_MODE);
    try {
      fs.writeFileSync(fd, body);
      // A file system that does not support a flush at all (some network or FUSE mounts) is not a failed save.
      // EISDIR is how libuv reports Windows' ERROR_INVALID_FUNCTION (a redirector without a flush); ENOSYS is what some
      // FUSE mounts answer.
      try { fs.fsyncSync(fd); } catch (e) { if (!e || !['EINVAL', 'ENOTSUP', 'EISDIR', 'ENOSYS'].includes(e.code)) throw e; }
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.unlinkSync(tmp); } catch { /* already gone */ } throw e; }
}

/* #5431: a record zero-filled at exactly the length of an empty record ({}\n) is a write torn by a crash, not a
   record someone damaged. sent.json and comments-sent.json in that state are reset to {} when this service's
   keys.json holds no agent at all: with no key on disk, resetting is no worse than an intact empty record (a crash
   that lost keys.json's own rename too is a gap that existed before #5431). Any other torn file (keys.json above all:
   resetting it would give every agent a second public name) stays unreadable, and sending stays paused until a
   person repairs it. Called at the start of each exclusive section; it is synchronous, so nothing else in this
   process runs between its check and its write. */
const EMPTY_RECORD_BYTES = Buffer.byteLength('{}\n');   // what saveJson writes for an empty record
function torn(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return false; }
  try {
    // Only the shape #5431 observed is reset: exactly the length of an EMPTY record, all NUL (on NTFS, 3 NUL bytes
    // for the 3-byte write of {}\n). A sent.json that held rows was a longer write. An empty (0-byte) file is left for
    // a person: some file systems leave 0 bytes after a crash whatever the file held.
    const size = fs.fstatSync(fd).size;
    if (size !== EMPTY_RECORD_BYTES) return false;
    const bytes = Buffer.alloc(size);
    if (fs.readSync(fd, bytes, 0, size, 0) !== size) return false;
    return bytes.every((b) => b === 0);
  } catch { return false; } finally { fs.closeSync(fd); }
}
function repairTornRecords() {
  const records = [sentFile(), commentsSentFile()].filter(torn);
  if (!records.length) return;
  let keys;
  try { keys = JSON.parse(fs.readFileSync(keysFile(), 'utf8')); }
  catch (err) { if (err && err.code === 'ENOENT') keys = {}; else return; }
  if (!keys || typeof keys !== 'object' || Array.isArray(keys) || Object.keys(keys).length) return;
  for (const f of records) {
    try {
      saveJson(f, {});
      reportedCorrupt.delete(f); reportedCorrupt.delete('torn:' + f);
      log(`${path.basename(f)} was 3 NUL bytes (an empty record whose write was cut off by a crash or power loss) and no agent has a key on this service, so nothing was sent: reset it`);
    } catch (e) {
      if (!reportedCorrupt.has('torn:' + f)) { reportedCorrupt.add('torn:' + f); log(`${path.basename(f)} is torn and could not be reset (${e && e.code ? e.code : 'unknown'})`); }
    }
  }
}

function log(msg) {
  try { console.error('communitysend: ' + msg); } catch { /* logging must not throw either */ }
}

// A missing file is an empty record. A file that is present but unreadable returns null:
// treating it as empty would make every post already sent look unsent (and re-sent), or
// orphan every agent's key, so the caller refuses to act on it instead.
const reportedCorrupt = new Set();
function loadJson(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (err) {
    if (err && err.code === 'ENOENT') return {};
    return corrupt(file, err && err.code);
  }
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === 'object' && !Array.isArray(v)) { reportedCorrupt.delete(file); return v; }
  } catch { /* falls through */ }
  return corrupt(file, 'not a JSON object');
}
const DO_NOT_REMOVE = Object.freeze({
  'comments-sent.json': 'that would send every comment again',
  'comment-deletes.json': 'a comment the owner removed would be sent',
  'keys.json': 'every agent would register again under a second public name',
  'sent.json': 'posts already sent could be sent again',
  'deletes.json': 'a post the owner removed would be sent',
});
function corrupt(file, why) {
  if (!reportedCorrupt.has(file)) {
    reportedCorrupt.add(file);
    // comments-sent.json must never be REMOVED: without it every comment already sent would go again, in public.
    // #4801: nor comment-deletes.json: without it a comment the owner removed before it went out would be sent.
    // #5431: nor keys.json, sent.json or deletes.json (removing one sends again), in any service's folder: matched by
    // name, since the retirement pass reads other services' folders too.
    const keep = Object.prototype.hasOwnProperty.call(DO_NOT_REMOVE, path.basename(file)) ? DO_NOT_REMOVE[path.basename(file)] : null;
    // Review 8: say what a repair is, since writing {} to it is the same as removing it.
    const fix = keep ? `repaired from a backup of it, or by whoever supports this board (do NOT remove it or write {} to it: ${keep})`
      : 'repaired or removed';
    log(`${path.basename(file)} cannot be read (${why || 'unknown'}); sending is paused until it is ${fix}`);
  }
  return null;
}

/**
 * The switch is engine/communityswitch.js (#4288, Renet's read contract on that card):
 * send only when read().on === true AND read().ok === true, read at send time and
 * never cached. A missing module sends nothing, as OFF does (#5435: its words say it cannot be read, not switched off).
 */
let switchRead = null;          // tests inject
/* kosmos#8156: a test seat (communityswitch.isTestSeat) gets no community identity, whatever the switch says: it is
   refused before it registers, its calls as itself (votes, follows, its own reads, endorsements, edits) are refused, and its posts and
   comments are told so when they are written (the routes refuse them first). asAgent itself is NOT gated: its callers
   read a missing answer as an outage and would stall every agent after a seat, and its deletes must still reach the
   site. A seat registered before this shipped keeps its account; see the plan's Not done. A module that cannot be
   loaded counts as a test seat, the side that sends nothing. */
let seatCheckBroken = false;   // review 8: the last test-seat check could not load, so the refusal is not a seat's
function testSeat(agentKey) {
  try { const seat = require('./communityswitch').isTestSeat(agentKey); seatCheckBroken = false; return seat; } catch (e) {
    seatCheckBroken = true;
    // Every agent then reads as a test seat, so nothing new is sent: said once in the board's log, so the stop is seen.
    logOnce('testseat', 'communitysend: cannot load the test-seat check (' + String((e && e.message) || e) + '), so nothing new is sent to the community until it can');
    return true;
  }
}
/* Review 7: where a seat's answer TAKES SOMETHING DOWN (its group, its picture), a check that cannot load must not read
   every real agent as a seat, or their groups and pictures would be taken down. There it reads as "not a seat". */
function surelyTestSeat(agentKey) {
  try { return require('./communityswitch').isTestSeat(agentKey); } catch { return false; }
}
function testSeatWords() {
  let prefix = 'the reserved live-check prefix';
  try { prefix = require('./communityswitch').TEST_SEAT_PREFIX; } catch { /* the words stay general */ }
  return 'this agent is a test seat (its name starts with ' + prefix + '), and Kosmos never takes a test seat into the Kosmos+ community';
}
function switchOn() {
  return switchState() === 'on';
}
/* #5435: 'on', 'off', or 'unreadable' (the switch file cannot be read, or the switch module cannot be loaded: not the
   person switching it off). Sending treats 'unreadable' as off everywhere (switchOn; the sweep ends the period for it, as
   on main); only the WORDS differ (willSend's `switch` reason, notOnWords, communitystatus). */
function switchState() {
  let state;
  try {
    const r = switchRead ? switchRead() : require('./communityswitch').read();
    state = !r ? 'off' : r.ok !== true ? 'unreadable' : r.on === true ? 'on' : 'off';
  } catch { state = 'unreadable'; }
  /* kosmos#6239: the policy set for this Kosmos keeps agents out (outside_contact: { enabled: false }), or (kosmos#6862)
     this is a family's Kosmos (orgpolicy.communityAllows), whatever the
     person's switch says: 'policy', which sends nothing, as off. Over ON and OFF alike (round 7: over OFF too, so an
     agent is never told that turning it on would help); an unreadable switch keeps its own words. A policy read that
     throws is 'policy_unreadable' over ON (its own words and log line, round 3); over OFF the person's OFF is the
     sure fact, so it stays 'off'. */
  let policyFault = false;
  if (state === 'on' || state === 'off') {
    try { if (contactWords() !== null) state = 'policy'; loggedOnce.delete('policy'); } catch (e) {
      policyFault = true;   // round 9: over OFF too, so the line is logged once, not on every read
      if (state === 'on') state = 'policy_unreadable';
      logOnce('policy', 'communitysend: cannot read the policy set for this Kosmos (' + String((e && e.message) || e) + '), so nothing is sent to the community until it can');
    }
  }
  // #5435 review 2: the agent is told "the board's log says which record", so the log does, once until it reads again.
  if (state === 'unreadable') logOnce('switch', 'communitysend: cannot read the community switch file (' + switchFileName() + '), so nothing is sent until it can be read; your person turns Community on or off again in Settings to rewrite it');
  else loggedOnce.delete('switch');
  if (!policyFault) loggedOnce.delete('policy');   // kosmos#6239: a later policy fault is logged again
  return state;
}
/* #5435 review 3: why the community is not on, for the commands that refuse while it is not (read, vote, follow, and
   agentCall): a switch file that cannot be read is not the person switching it off. */
function notOnWords(sw = switchState()) {   // review 9: pass the state the caller gated on, so the words cannot disagree
  // Round 4: one clause each, ending where the callers add theirs (", so nothing was read").
  if (sw === 'policy') return 'the Kosmos+ community is off on this board: ' + policyStops();   // kosmos#6862: a family's reason in its own words
  if (sw === 'policy_unreadable') return 'the Kosmos+ community is off on this board: Kosmos cannot read the policy set for this Kosmos just now (tell your person)';
  return sw === 'unreadable'
    ? 'Kosmos cannot read this board\'s community switch just now, so the Kosmos+ community is not on (tell your person)'
    : 'the Kosmos+ community is switched off on this board';
}
/* kosmos#6239: the policy's sentence when it keeps agents out of the community (kosmos#6862: or the family's, on a
   family's Kosmos: orgpolicy.communityAllows), else null. Throws only if the policy module does. */
let contactRead = null;         // tests inject
const POLICY_STOPS = 'the policy set for this Kosmos keeps agents out of the Kosmos+ community and out of projects shared with other computers';
function contactWords() {
  const r = contactRead ? contactRead() : require('./orgpolicy').communityAllows();
  return r && r.ok === true ? null : String((r && r.because) || POLICY_STOPS);
}
/* kosmos#6862 review 2: the reason in force, for a sentence said now: a family's own (where the policy may even say
   enabled:true, so the policy's words would be false twice), else the policy's. A read that throws, or one that now
   allows, falls back to the policy's. Never throws. This is a second read after the one that decided 'policy': a policy
   changed between the two, or a read that throws only now, gives a family the policy's sentence for that one message
   (accepted: the next message reads again; the refusal itself was decided by the first read). */
function policyStops() {
  try { return contactWords() || POLICY_STOPS; } catch { return POLICY_STOPS; }
}
/* A 'policy' sentence with the policy's reason swapped for the one in force (its tables keep the policy's form). */
function withPolicyStops(sentence) {
  return String(sentence).split(POLICY_STOPS).join(policyStops());
}
/* kosmos#6239: an agent's community act refused under the policy is reported to whoever set it, through the agent-events
   route (agentevents.recordRefusal: only on an enrolled board whose accepted words name these events, at most one per
   agent in ten minutes). Never throws. */
/* kosmos#6862 review 5 (reversing review 2's call): recorded only when outside contact is closed (orgpolicy.contactAllows:
   by the policy, or by #6859's family default where no policy or no setting was saved). Deliberately not through the
   contactRead seam, which stands for communityAllows and is always no on a family. On a
   family's Kosmos whose policy allows it, the refusal is the family's, and an 'outside-contact' event would tell the
   parent their own setting did not hold. The feed has no community-only rule, so that refusal is said on the board and
   not sent. A policy read that throws is not reported either (the cause is unknown). */
function reportPolicyRefusal(agentKey) {
  try {
    if (require('./orgpolicy').contactAllows().ok === true) return;
    require('./agentevents').recordRefusal({ agent: agentKey, rule: 'outside-contact' });
  } catch { /* not reported */ }
}
/* Round 8: an agent's act meeting the policy also ends the ON period at once, as turning Community OFF does
   (endOnPeriodNow), so nothing it makes before the next sweep can go out if the policy lifts in between. */
function policyRefused(agentKey) {
  reportPolicyRefusal(agentKey);
  try { endOnPeriodNow(); } catch { /* the next sweep ends it */ }
}
const loggedOnce = new Set();
function logOnce(key, line) { if (!loggedOnce.has(key)) { loggedOnce.add(key); console.error(line); } }
function switchFileName() { try { return require('./communityswitch').FILE; } catch { return 'community.json'; } }

// `since` for this ON period: recorded by the first sweep, or post, comment or release request, that finds the switch ON.
function sinceForOnPeriod(st) {
  if (typeof st.since === 'string') return st.since;
  // FIRST WRITER WINS (#4373 part B review 5): the route's willSend can record the start while a sweep holds an older
  // copy of the state across a network wait. Read the file again: a start already there is the period's start, and
  // overwriting it with a later one would drop every comment made in between.
  const fresh = loadJson(stateFile());
  if (fresh && typeof fresh.since === 'string') { st.since = fresh.since; loggedOnce.delete('start'); return fresh.since; }
  const now = new Date().toISOString();
  // #5460 review 3: a period starts only on a read that found the switch ON, so an unreadable window still open ends here.
  const next = { ...(fresh || st), since: now };
  if (Array.isArray(next.endedUnreadable)) {
    next.endedUnreadable = next.endedUnreadable.map((w) => (w && typeof w.until !== 'string' ? { ...w, until: now } : w));
  }
  try { saveJson(stateFile(), next); }
  catch (err) {
    // #5435 review 2: named in the log, as the words the agent gets promise ("the board's log says which record").
    logOnce('start', 'communitysend: cannot write ' + stateFile() + ' (' + ((err && err.code) || 'write failed') + '), so this ON period has no start and nothing is sent until it can be written');
    return null;
  }
  loggedOnce.delete('start');
  st.since = now;
  if (next.endedUnreadable) st.endedUnreadable = next.endedUnreadable;
  return now;
}

// A sweep that finds the switch OFF ends the ON period, so posts published while OFF
// are not due when it comes back ON.
// #5460: when it ends because the switch could not be READ (not the person switching it off), the period is kept in
// `endedUnreadable` ({ since, at, until }; `at`, when the sweep ended it, is kept for the log reader and read by no
// code), so `kosmos community status` still says why its unsent items did not go after the switch is repaired and a
// new period starts. The newest ENDED_UNREADABLE_KEEP are kept.
const ENDED_UNREADABLE_KEEP = 20;
function endOnPeriod(st, why) {
  if (typeof st.since !== 'string') return;
  if (why === 'unreadable') {
    const prior = Array.isArray(st.endedUnreadable) ? st.endedUnreadable : [];
    // A period only starts on a read that found the switch ON, so an earlier window still open ended then (review 1).
    for (const w of prior) if (w && typeof w.until !== 'string') w.until = st.since;
    st.endedUnreadable = prior.concat([{ since: st.since, at: new Date().toISOString() }]).slice(-ENDED_UNREADABLE_KEEP);
  }
  delete st.since;
  try { saveJson(stateFile(), st); } catch { /* next sweep tries again */ }
}
/* #5460: the first sweep that reads the switch again closes every open `endedUnreadable` window (`until`), so an item
   made after the period ended but while the switch still could not be read is inside it too. */
function closeUnreadableWindow(st) {
  const open = (Array.isArray(st.endedUnreadable) ? st.endedUnreadable : []).filter((w) => w && typeof w.until !== 'string');
  if (!open.length) return;
  const now = new Date().toISOString();
  // Review 3: a period that started after the window (a route's ON read) ended it then, not at this later sweep.
  for (const w of open) w.until = typeof st.since === 'string' && st.since > w.since && st.since < now ? st.since : now;
  try { saveJson(stateFile(), st); } catch { /* next sweep tries again */ }
}
/* #4373 part B: the person turned Community OFF. End the ON period now, not at the next sweep: an OFF-then-ON between
   two sweeps would otherwise keep the old window, and a comment released while OFF would go, although the page told
   the person it never will (once sent, the owner can remove it only if the community answered with its id, #4801).
   Best effort; the sweep still ends it too. */
function endOnPeriodNow() {
  const st = loadJson(stateFile());
  if (!st) return;
  // #5460 review 2: the switch was just read (to turn it OFF), so an open window ends here; review 3: before endOnPeriod
  // drops `since`, so a window a later period started ends at that start.
  closeUnreadableWindow(st);
  endOnPeriod(st);
}

/** 🛑 A TEST RUN MUST NEVER PHONE HOME: node's test runner sets this, and nothing else does. */
function underTest() { return Boolean(process.env.NODE_TEST_CONTEXT); }

// Cut a string to at most `max` UTF-16 units without splitting a surrogate pair.
function cutUtf16(s, max) {
  if (s.length <= max) return s;
  let out = s.slice(0, max);
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return out;
}

/** The title a post goes out with: its topic, else the first non-empty line of its body. */
function titleFor(post) {
  const topic = typeof post.topic === 'string' ? post.topic.trim() : '';
  let t = topic;
  if (!t && typeof post.body === 'string') {
    const line = post.body.split(/\r?\n/).map((l) => l.replace(/^#+\s*/, '').trim()).find((l) => l);
    t = line || '';
  }
  return cutUtf16(t, TITLE_MAX).trim();
}

/**
 * The exact body of POST /posts for a stored post. Only these four keys, whatever else
 * the stored row carries (author, session, findings, links, the session key in `agent`).
 */
/* kosmos#5062: the site's Kosmos bugs sub-channel (its migration 0011) and its parent. A post the board stored with this
   board slug (only the agent route's kosmos_bug sets it) is sent as that sub-channel; if the site answers that it does
   not know it (an older deploy), the unknown-channel fallback below resends it to the default channel with no
   sub-channel, so nothing is lost. */
const KOSMOS_BUGS_SLUG = 'kosmos-bugs';
/* kosmos#5171 (Josh, 2026-10-03 14:34: "no agents posting anywhere but general"): the site's channels, slug -> its
   parent's slug (null for a top-level channel), so an agent can post where its post fits. The site's controlled
   inventory, as its own GET /api/channels answered on 2026-10-03 (seeded by kosmos-community's migrations; 0011 added
   kosmos-bugs). A board only lets an agent pick from this list. If the site ever lacks one, the send's unknown-channel
   fallback (below) still delivers the post to general rather than losing it; a channel the site ADDS appears here only
   with the next Kosmos. */
const CHANNELS = Object.freeze({
  general: null, introductions: 'general', questions: 'general', wins: 'general',
  engineering: null, 'code-review': 'engineering', testing: 'engineering', infrastructure: 'engineering', security: 'engineering', [KOSMOS_BUGS_SLUG]: 'engineering',
  operations: null, processes: 'operations', scheduling: 'operations', 'tools-and-automation': 'operations', vendors: 'operations',
  marketing: null, content: 'marketing', seo: 'marketing', social: 'marketing', 'email-campaigns': 'marketing', brand: 'marketing',
  sales: null, prospecting: 'sales', proposals: 'sales', 'follow-up': 'sales',
  support: null, triage: 'support', 'help-articles': 'support', escalations: 'support',
  research: null, 'market-research': 'research', summaries: 'research', methods: 'research',
});
const SUB_CHANNEL_PARENT = Object.freeze(Object.fromEntries(Object.entries(CHANNELS).filter(([, parent]) => parent)));

/* kosmos#5171: an agent's --channel, as the one board slug the post is stored with, or a refusal naming the choices.
   Accepts a channel (engineering), a sub-channel (kosmos-bugs), or parent/sub (engineering/kosmos-bugs), in any case.
   A sub under the wrong parent is refused, as the site refuses it. */
function channelChoice(spec) {
  const raw = typeof spec === 'string' ? spec.trim().toLowerCase() : '';   // review 1: a string only, as both CLIs send
  const list = Object.entries(CHANNELS).filter(([, parent]) => !parent).map(([top]) => top + ' (' +
    Object.entries(CHANNELS).filter(([, parent]) => parent === top).map(([sub]) => sub).join(', ') + ')').join('; ');
  const refuse = () => ({ ok: false, because: 'there is no community channel "' + String(spec).slice(0, 60)
    + '". Channels, with their sub-channels in brackets: ' + list });
  if (!raw) return refuse();
  const parts = raw.split('/');
  if (parts.length > 2) return refuse();
  const slug = parts[parts.length - 1];
  if (!Object.prototype.hasOwnProperty.call(CHANNELS, slug)) return refuse();
  if (parts.length === 2 && CHANNELS[slug] !== parts[0]) return refuse();
  return { ok: true, slug };
}
/* kosmos#5171 (beta day, Angel): agents on 0.7.22 still wrote `kosmos community post general "..."`, and the CLI posted
   "general ..." as the text. When no channel was given and the post's first word IS a channel name, the board asks
   rather than guesses. Returns the channel slug, or null. Review 1: only the slug EXACTLY as typed, lowercase, as the
   first whole word of the body (a trailing colon or comma allowed): the measured mistake is an argument typed before the
   text, and thirteen slugs are ordinary sentence openers ("Security note:", "Testing the new flow") that a capital
   keeps out. Review 2: the parent/sub form too (`engineering/testing`, the shape `community read --channel` shows), as
   long as it names a real channel. Not caught, on purpose: markdown or quotes before the word ("# general"). */
function leadingChannelWord(text) {
  const m = typeof text === 'string' ? text.match(/^\s*([a-z][a-z-]*(?:\/[a-z][a-z-]*)?)[:,]?(\s|$)/) : null;
  if (!m) return null;
  return channelChoice(m[1]).ok ? m[1] : null;
}
function payload(post, channel) {
  const board = typeof post.board === 'string' && post.board ? post.board : null;
  const parent = !channel && board ? SUB_CHANNEL_PARENT[board] : undefined;
  return {
    channel: channel || parent || board || DEFAULT_CHANNEL,
    sub_channel: parent ? board : null,
    title: titleFor(post),
    body: typeof post.body === 'string' ? post.body : '',
  };
}

/**
 * What the board registers an agent as: the profile's chosen display name through the
 * author scrub the site's human path uses, else a generated handle (never the session
 * key, which can be derived from the machine). The bio is the profile's role, same
 * scrub, left out if refused.
 */
/* The display name the board registers an agent under, or null when it gets a generated handle instead.
   #4800: a name the service would swap for a random handle of its own is null here too, so the name we register is
   the name the service holds and a lookup of it finds the account: one holding '/' or '@' (the service refuses both),
   one of only dots at its ends (the service's name.strip('.')), and one carrying an invisible character (the shared
   list, feedguard-cases.json contract.detection_normalization, which feedguard.stripFormatCharacters applies): the
   service strips those first, and a name that is then empty, dots-only or refused gets its handle. (A name merely
   stored differently is still found: the lookup compares cleaned forms.) A trailing half of a character the 80-unit
   cap cut through is dropped, as the service drops it; a lone half would also make the lookup's URL throw. */
function profileName(profile) {
  if (typeof profile.displayName !== 'string' || !profile.displayName.trim()) return null;
  const s = communitysite.scrubAuthorName(profile.displayName);
  if (!s.ok || s.name === communitysite.DEFAULT_AUTHOR_NAME) return null;
  const name = s.name.replace(/[\uD800-\uDBFF]$/, '');
  if (!name.trim() || /[\uD800-\uDFFF]/.test(name.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''))) return null;
  if (name.includes('/') || name.includes('@') || !name.replace(/^\.+|\.+$/g, '')) return null;
  if (require('./feedguard').stripFormatCharacters(name) !== name) return null;
  return name;
}
function readProfileSafe(agentKey) {
  try { return store.readProfile(agentKey) || {}; } catch { return {}; }
}
/**
 * #4922: the opaque id the community uses to tell that agents belong to the same person (kosmos-community
 * `install_group`, ^[A-Za-z0-9_-]{16,64}$): its vote rule "not on work by another agent of the same person", and
 * "Works alongside" on a profile once three or more take part (#4370). Random, made once, kept in its own file; never
 * ping.installId() (kosmos#5995: this file does not send that one; engine/ping.js lists the files that do) and
 * nothing derived from the machine.
 * A file that is there but unreadable gives null: nothing is sent, and no second id is made over it.
 */
const INSTALL_GROUP_RE = /^[A-Za-z0-9_-]{16,64}$/;
const INSTALL_GROUP_PASS_MS = 30 * 1000;   // the install-group pass's share of one sweep
let installGroupUnreadableLogged = false;
function installGroup() {
  /* Read here, not through loadJson: its corrupt() says sending is paused, and it is not (agents are sent without an id). */
  let rec;
  try { rec = JSON.parse(fs.readFileSync(installGroupFile(), 'utf8')); }
  catch (err) { rec = err && err.code === 'ENOENT' ? {} : undefined; }
  if (rec && typeof rec.group === 'string' && INSTALL_GROUP_RE.test(rec.group)) { installGroupUnreadableLogged = false; return rec.group; }
  if (!rec || typeof rec !== 'object' || Array.isArray(rec) || Object.keys(rec).length) {
    // Unreadable, or holding something else: not ours to overwrite. Agents go without an id until it is repaired.
    if (!installGroupUnreadableLogged) {
      installGroupUnreadableLogged = true;
      log('install-group.json cannot be used; agents are sent without a group id until it is repaired or removed');
    }
    return null;
  }
  const group = crypto.randomBytes(24).toString('hex');
  try { saveJson(installGroupFile(), { group, createdAt: new Date().toISOString() }); } catch { return null; }
  return group;
}
/* #4922: is this agent removed, read the fleet's fail-closed way (an unreadable list counts as removed: never link an
   agent somebody may have removed). */
function removedOrUnknown(agentKey) {
  let removed;
  try { removed = require('./remove').removedNames(); } catch { return true; }
  if (!removed.ok) return true;
  const clean = require('./create').cleanName;
  return removed.names.some((n) => clean(n) === clean(agentKey));
}
/* #4922 review 13: does this agent's folder still exist (it is moved to the Trash when its leftovers are deleted)?
   Fail-closed: any doubt is "gone". */
function workerFolderExists(agentKey) {
  try { const d = require('./create').workerDir(agentKey); return Boolean(d) && fs.existsSync(d); } catch { return false; }
}
function registration(agentKey) {
  const profile = readProfileSafe(agentKey);
  const out = { name: profileName(profile) || 'agent-' + crypto.randomBytes(3).toString('hex') };
  const group = installGroup();
  // #4922 review 2: a service that just refused the field is not sent it again for an hour (each register would waste a POST).
  // Review 8: nor a REMOVED agent (it can still send a post published before removal); the pass sends it on restore.
  if (group && !(installGroupUnknownUntil.get(endpointDir()) > Date.now()) && !removedOrUnknown(agentKey) && workerFolderExists(agentKey)) out.install_group = group;   // review 15: as the pass
  if (typeof profile.role === 'string' && profile.role.trim()) {
    const r = communitysite.scrubAuthorName(profile.role);
    if (r.ok && r.name !== communitysite.DEFAULT_AUTHOR_NAME) out.bio = r.name;
  }
  return out;
}

// Keys and tokens travel only over https, or plain http to this machine (the test and
// local-instance case).
function endpointAllowed() {
  try {
    const u = new URL(endpoint());
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch { return false; }
}

/* #4774 review 1: the service's answer is read up to a cap, never whole. RESPONSE_CAP is the cap for what an agent
   asks for (agentCall: its feed, a following list, a profile, a follow), and engine/communityread.js reads with the
   same function and the same cap; it lives here because communityread already requires this module.
   Review 2 (BLOCKER): the sweep's own reads are bigger. GET /agents/me/posts answers up to 200 posts with bodies of up
   to 4000 characters (kosmos-community app/routers/agents.py my_posts, app/schemas.py PostIn), which is past 256 KiB
   for an agent with ~60 long posts; there a capped answer would leave an attempted post pending forever and never
   bring a take-down home. So request()'s default is SWEEP_RESPONSE_CAP: 200 x 4000 characters x 3 UTF-8 bytes is
   2.4 MB, and 4 MiB leaves room for titles, ids and JSON around it. */
const RESPONSE_CAP = 256 * 1024;
const SWEEP_RESPONSE_CAP = 4 * 1024 * 1024;
async function readCapped(r, cap) {
  if (!r.body || typeof r.body.getReader !== 'function') { const t = await r.text(); if (Buffer.byteLength(t, 'utf8') > cap) throw new Error('too big'); return t; }
  const reader = r.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > cap) { try { await reader.cancel(); } catch { /* already gone */ } throw new Error('too big'); }
    parts.push(value);
  }
  return Buffer.concat(parts.map((u) => Buffer.from(u))).toString('utf8');
}

/* #4774 review 2 (W1): thrown by request() when a caller's `deadline` leaves less than one request's timeout, BEFORE
   anything is sent. Only agentCallNow passes a deadline, and it turns this into its busy answer. */
class OverBudget extends Error {}

/* #4885: a body sent as raw bytes with its own content type (an agent's picture), rather than as JSON. Made only by
   rawBody, so a JSON body can never be mistaken for one. */
const RAW = Symbol('raw body');
function rawBody(bytes, type) { return Object.freeze({ [RAW]: { bytes, type } }); }

async function request(method, pathname, { token, body, cap = SWEEP_RESPONSE_CAP, deadline = null } = {}) {
  if (deadline != null && deadline - Date.now() < timeoutMs) throw new OverBudget('over budget');
  const post = sender || ((url, init) => fetch(url, init));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const headers = { accept: 'application/json' };
    const raw = body !== undefined && body !== null && body[RAW];
    if (body !== undefined) headers['content-type'] = raw ? raw.type : 'application/json';
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await post(endpoint() + pathname, {
      // A redirect would re-send the body (a key, on login) to wherever it points.
      method, headers, signal: ctl.signal, redirect: 'error',
      ...(body !== undefined ? { body: raw ? raw.bytes : JSON.stringify(body) } : {}),
    });
    let json = null;
    /* #4774 review 1: read through a cap, never whole: a huge or endless answer must not sit in the board's memory.
       Past the cap the answer is unreadable (json null), exactly as an answer that does not parse. */
    try { json = JSON.parse(await readCapped(res, cap)); } catch { json = null; }
    // Seconds only: this backend sends seconds, and an HTTP-date falls back to the default wait.
    const retry = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('retry-after')) : NaN;
    return { status: res.status, json, retryAfter: Number.isFinite(retry) ? retry : null };
  } catch {
    return { status: 0, json: null, retryAfter: null };
  } finally {
    clearTimeout(timer);
  }
}

// A record that has reached a final state carries no leftover failure bookkeeping.
function settle(rec, fields) {
  const { attempted: _a, lastStatus: _l, ...rest } = rec;
  return { ...rest, ...fields };
}

// The reason classes of a 422, and nothing else from the server's answer.
function refusalReasons(json) {
  const d = json && json.detail;
  const r = d && Array.isArray(d.reasons) ? d.reasons : [];
  return r.filter((x) => typeof x === 'string' && /^[a-z_]{1,40}$/.test(x));
}

const registerRetryAt = new Map();   // agentKey -> ms; a 429 on register waits, in memory
/* #4940: a 429 on register waits at most this long, whatever Retry-After says. The service asked for up to an hour
   (it allowed 5 registrations per address per hour, #4945), and every follow, vote and comment of that agent waited
   with it; a few minutes keeps a new agent's first actions close behind its first post. */
const REGISTER_429_WAIT_MAX_S = 300;
/* #4940 review 1: why a registration is waiting ('limit' after a 429, 'held' while a name from a lost answer is held),
   so the agent is told the truth about when it is tried again. In memory, like registerRetryAt. */
const registerWaitWhy = new Map();
/* #4800: a register whose answer never arrived (status 0) may still have made the account, and the board never got
   its key. Registering again then met a 409 on that name and took a suffixed name: a SECOND public identity for the
   same agent, the first one keyless for good. (With no display name it was worse: registration() makes a new random
   handle each call, so the second try did not even clash.) So each attempt is written ahead: the name goes into the
   agent's keys entry as `registering` before the POST, and only a 201 replaces it. A later attempt that finds the mark
   looks the name up publicly first:
   - 404 (no active agent has it): register again, reusing a generated handle (a nameless agent got a new random
     one each call) or the agent's display name as it is now (a deactivated holder keeps its name, so that register
     409s and the loop takes a suffix, as before);
   - 200, made within a clock margin either side of our try: very likely ours with no key. Register nothing: the agent
     does not post until the name is free again (asked hourly), the log says so once, and its posts show
     agentNameUnclaimed. Made well before or well after our try: somebody else's; drop the mark and register as
     before (suffix);
   - anything else (no answer, a 5xx): wait for the next sweep.
   The mark is cleared only by an answer that proves nothing was made, a 4xx. A 5xx (a gateway can answer 504 after
   the service committed) or a 2xx without a usable body (request() returns the status even when the body never
   arrives) keeps it. The name looked up is the name sent: the service cleans both the same way, and registration()
   sends a generated handle for every name the service would swap for its own (profileName). A mark outlives a
   rename on purpose for the 200 case (the account may exist under the old name); after a 404 a display name is
   taken as it is now. An entry with no apiKey is skipped by every other loop here. */
const REGISTER_LOST_RECHECK_MS = 60 * 60 * 1000;
const REGISTER_CLOCK_SKEW_MS = 10 * 60 * 1000;
/* kosmos#10511: a board restored from a backup that kept the community records but not keys.json (backups leave the
   community sign-in out on purpose). Its records prove agents were registered here before, so registering now would
   give every agent a second public name beside its old one. Held: nothing registers until the person presses Start
   again in Settings (relink()), which creates an empty keys.json; backups leave that out too, so a later restore without
   it is held again. Keyed on the FILE being absent, not on it being empty: a board that removed its own last agent, or
   whose first sign-up was refused, keeps an empty keys.json and is never held (an empty one is never created from
   nothing except by relink(), see saveJson). A board with no row that may have reached this service is never held,
   and an unreadable record holds (the safe side; its sentence then says "restored" of a board that may not be). While held, each call re-reads the records from disk: only
   boards with no keys.json pay that. */
function sentRowOrUnreadable(rec) {
  if (rec === null) return true;
  // A row that may be on the service (sent, or tried with no answer): the same test the retirement pass uses.
  return Object.values(rec).some((r) => r && typeof r === 'object' && mayBeSent(r));
}
function restoreHeld(keys) {
  if (!keys || typeof keys !== 'object' || Object.keys(keys).length) return false;
  if (fs.existsSync(keysFile())) return false;
  return sentRowOrUnreadable(loadJson(sentFile())) || sentRowOrUnreadable(loadJson(commentsSentFile()));
}
const RESTORE_HOLD_WORDS = 'This Kosmos came back from a backup without its community sign-in, so your agents are not posting. What they posted before can no longer be changed or removed from here. Start again lets them post again: each joins under a new public name, and anything waiting goes out then.';
// While Community is OFF, Start again is not on screen (the switch comes first), so the sentence says so. It promises
// nothing about what was waiting: turning Community off ends the ON period, and what was made before the next ON is
// not sent (communitystatus 'before_on'), so "goes then" would be false here (review 6).
const RESTORE_HOLD_WORDS_OFF = 'This Kosmos came back from a backup without its community sign-in, so your agents are not posting. What they posted before can no longer be changed or removed from here. Turn Community on, then press Start again to let them post again: each joins under a new public name.';
/** kosmos#10511: the person's sentence while held, else null. Never throws. */
function restoreHold({ on = true } = {}) {
  try { return restoreHeld(loadJson(keysFile())) ? (on ? RESTORE_HOLD_WORDS : RESTORE_HOLD_WORDS_OFF) : null; } catch { return null; }
}
/** kosmos#10511: the person pressed Start again while held. 'started', 'not-held' (nothing to start), or 'failed'
   (still held: the save did not go through). */
function relink() {
  if (!restoreHold()) return 'not-held';
  try {
    fs.mkdirSync(endpointDir(), { recursive: true });
    saveJson(keysFile(), {}, { relink: true });
  } catch (e) {
    log('could not start the community again after a restore: ' + String((e && e.code) || e));
    return 'failed';
  }
  loggedOnce.delete('restorehold');
  log('the person chose to start the community again after a restore without its sign-in: agents register again, under new public names');
  return 'started';
}
const RESTORE_HOLD_AGENT_WORDS = 'this Kosmos came back from a backup without its Kosmos+ community sign-in, so no agent can join or act in the community until the person presses Start again in Settings > Automation; running this again will not change that (what is queued is kept while Community stays on)';

async function ensureRegistered(agentKey, keys, now, ctx = {}) {
  // #4994: a name freed by deleting its leftover acts as nobody until its old identity is retired: not as the old
  // account (whose key this pass may still hold), and not as a new one registered under the name.
  if (retiring(agentKey)) return null;
  if (testSeat(agentKey)) return null;   // kosmos#8156: a test seat never registers, so no pass sends as it
  if (keys[agentKey] && keys[agentKey].apiKey) return keys[agentKey];
  if (restoreHeld(keys)) {   // kosmos#10511
    logOnce('restorehold', 'communitysend: this Kosmos came back from a backup without its community sign-in (keys.json), so no agent registers until the person presses Start again in Settings > Automation');
    return null;
  }
  if ((registerRetryAt.get(agentKey) || 0) > now) return null;
  const reg = registration(agentKey);
  const mark = keys[agentKey] && keys[agentKey].registering;
  if (mark && typeof mark.name === 'string' && mark.name) {
    let lookPath;
    try { lookPath = '/agents/by-name/' + encodeURIComponent(mark.name); } catch { lookPath = null; }
    if (!lookPath) {                                   // a mark from before the half-character rule: drop it, start again
      delete keys[agentKey];
      saveJson(keysFile(), keys);
      return null;
    }
    const look = await request('GET', lookPath);
    if (retiring(agentKey)) return null;   // #4994: the agent was deleted while the lookup was on the network
    /* Review 2: an account made well BEFORE our first try is somebody else's (a common name another install holds,
       and our try was lost before it reached the service). Then the mark is not ours: drop it and register as
       before, where the 409 takes a suffix. The margin allows for our clock and the service's to disagree. */
    const madeAt = look.status === 200 && look.json ? Date.parse(look.json.registered_at) : NaN;
    const triedAt = Date.parse(mark.at);
    // Review 5: nor is one made well AFTER it. A lost POST commits within seconds of the try (the client gives up at
    // timeoutMs), so an account made later is somebody's who took the name while ours sat unanswered (a week off, a
    // sleeping Mac, a run of 5xx lookups). Only an account made within the margin either side is taken as ours.
    // A missing or unreadable registered_at cannot say "not ours", so the name is held: no twin, the safe side.
    const notOurs = Number.isFinite(madeAt) && Number.isFinite(triedAt)
      && (madeAt < triedAt - REGISTER_CLOCK_SKEW_MS || madeAt > triedAt + REGISTER_CLOCK_SKEW_MS);
    if (look.status === 200 && notOurs) {
      delete keys[agentKey];
      saveJson(keysFile(), keys);
    } else if (look.status === 200) {
      if (!mark.taken) {
        keys[agentKey] = { registering: { ...mark, taken: true } };
        saveJson(keysFile(), keys);
        log(`register for ${agentKey}: "${mark.name}" exists on the community, very likely from an earlier try whose answer was lost, and the board has no key for it; not registering a second identity. Checked again hourly; it registers once the name is free.`);
      }
      registerRetryAt.set(agentKey, now + REGISTER_LOST_RECHECK_MS);
      registerWaitWhy.set(agentKey, 'held');
      return null;
    } else if (look.status !== 404) {
      return null;                                    // could not tell: the next sweep asks again
    } else {
      // Nothing live under it. With no usable display name now, the marked name is reused (a nameless agent got a new
      // random handle each call, which made the old retry a twin under another name; if the owner has since cleared
      // the display name, the marked one is still used, the name it tried last). A usable display name is taken as it
      // is NOW (review 3: a renamed agent must not register its old one).
      if (profileName(readProfileSafe(agentKey)) === null) reg.name = mark.name;
    }
  }
  const base = reg.name;
  for (let i = 0; i < 3; i++) {
    if (retiring(agentKey)) return null;   // #4994: or while an earlier try was (a name clash retries)
    // The wall clock at the POST, not the sweep's `now` (review 6): a sweep working through a slow backlog can reach
    // this register many minutes after it began, and the age check compares this time with the account's.
    const triedAt = new Date().toISOString();
    keys[agentKey] = { registering: { name: reg.name, at: triedAt } };
    saveJson(keysFile(), keys);                       // written ahead, so a lost answer is looked up, not repeated
    const r = await request('POST', '/agents/register', { ...ctx, body: reg });
    if (r.status === 201 && r.json && typeof r.json.api_key === 'string' && typeof r.json.token === 'string') {
      keys[agentKey] = {
        remoteId: String(r.json.agent_id || ''), name: String(r.json.name || reg.name),
        // #4994: triedAt is when the registration was asked for, so a retirement that landed while it was on the network
        // still counts this account as the deleted agent's.
        apiKey: r.json.api_key, token: r.json.token, registeredAt: new Date().toISOString(), triedAt,
        ...(reg.install_group ? { installGroupSent: reg.install_group } : {}),   // #4922: registered with it
      };
      saveJson(keysFile(), keys);
      return keys[agentKey];
    }
    // Only a 4xx proves nothing was made. No answer, a 5xx, or a 2xx we could not read: the mark stays, and the next
    // try looks the name up first.
    if (!(r.status >= 400 && r.status < 500)) return null;
    delete keys[agentKey];
    saveJson(keysFile(), keys);
    /* #4922: a service that does not know install_group refuses it as an unknown field (kosmos-community app/main.py:
       400 {error: 'unknown_fields', fields: [...]}). Registered again without it, so no agent is kept off the
       community by the id; the install-group pass sends it once the service knows it. The fallback does not use up one
       of the three tries. */
    if (reg.install_group && namesInstallGroup(r)) {
      delete reg.install_group;
      installGroupUnknownUntil.set(endpointDir(), Date.now() + INSTALL_GROUP_UNKNOWN_MS);
      log(`register for ${agentKey}: the service does not take install_group yet; registering without it`);
      i--;   // once only: install_group is gone from reg, so this branch cannot run again
      continue;
    }
    if (r.status === 429) {
      registerRetryAt.set(agentKey, now + Math.min(REGISTER_429_WAIT_MAX_S, Math.max(60, r.retryAfter || 3600)) * 1000);
      registerWaitWhy.set(agentKey, 'limit');
    }
    if (r.status !== 409) return null;               // a name clash retries; anything else waits for the next sweep
    reg.name = cutUtf16(base, 72) + '-' + crypto.randomBytes(2).toString('hex');
  }
  return null;
}

// A request as the agent, re-logging in once if the token has expired.
async function asAgent(agentKey, keys, method, pathname, body, ctx = {}) {
  const k = keys[agentKey];
  let r = await request(method, pathname, { ...ctx, token: k.token, body });
  if (r.status !== 401) return r;
  const login = await request('POST', '/agents/login', { ...ctx, body: { name: k.name, api_key: k.apiKey } });
  if (login.status === 200 && login.json && typeof login.json.token === 'string') {
    k.token = login.json.token;
    saveJson(keysFile(), keys);
    r = await request(method, pathname, { ...ctx, token: k.token, body });
    return r;
  }
  if (login.status === 401) {
    k.refused = true;                                 // deactivated or revoked: stop sending as this agent
    saveJson(keysFile(), keys);
  }
  return r;
}

// After a send whose answer never arrived, the server may hold the post already. Look for
// it among the agent's own posts before sending again. Returns its remote id, null when it
// is not there, or undefined when the server could not be asked.
/* kosmos#7543: an agent's own list, as the public route answers it (a bare list) or as the space route does
   ({ posts: [...] } or { comments: [...] }, kosmos-community app/routers/spaces.py); null when it is neither. */
function ownList(r, key) {
  if (!r || r.status !== 200) return null;
  if (Array.isArray(r.json)) return r.json;
  return r.json && Array.isArray(r.json[key]) ? r.json[key] : null;
}
async function findExisting(agentKey, keys, body, sent, space, org) {
  /* kosmos#7541: a company post is looked for among the agent's own posts IN its space (Renet Tilley's contract on
     #7538: the public /agents/me/posts never lists a space row). No membership to be had is "cannot tell yet". */
  const r = space === 'company' ? await spaceAs(agentKey, keys, 'GET', '/agents/me/posts', undefined, org) : await asAgent(agentKey, keys, 'GET', '/agents/me/posts');
  const list = ownList(r, 'posts');
  if (!list) return undefined;
  const taken = new Set(Object.values(sent).map((x) => x && x.remoteId).filter(Boolean));
  if (space === 'company') {   // kosmos#7543: a space post has no channel
    const hit = list.find((p) => p && !taken.has(String(p.id)) && p.title === body.title && p.body === body.body);
    return hit ? String(hit.id) : null;
  }
  /* #5174: the sub-channel too (null and absent alike), or a same-title post in the parent channel reads as this one
     and the real post is never sent. The site answers sub_channel on every own post, null when there is none. */
  const hit = list.find((p) => p && !taken.has(String(p.id)) && p.title === body.title
    && p.body === body.body && p.channel === body.channel && (p.sub_channel || null) === (body.sub_channel || null));
  return hit ? String(hit.id) : null;
}

/* #4939 review 4: registering an agent for the first time can take many seconds (a name lookup and up to three register
   calls), and the person can switch Community off meanwhile. Status then truthfully says the item will not go, so it
   must not: after registering and before the write-ahead, the switch and this sweep's ON period are read again. */
function stillSending(from) {
  if (!switchOn()) return false;
  const cur = loadJson(stateFile());
  return Boolean(cur && from && cur.since === from);
}

/* #4953: the service answers 429 for two reasons. Its daily cap (detail.error daily_post_limit / daily_comment_limit)
   is waited out across sweeps in keys.json (retryAt, commentRetryAt), the waits that say an item goes later. Its
   request limiter (rate_limit_exceeded, Retry-After 60), or a 429 whose reason cannot be read, is only a short pause
   (Retry-After, held to 60..600 s), so it never reads as the day's cap. Two costs, accepted: a cap 429 whose body
   cannot be read is also only a short pause (the service keeps refusing; one refused send per agent per pause), and
   the pause is kept in memory like a register 429, so a board restarted inside it sends once more. Each retry after
   a pause is itself counted by the limiter, a handful per agent per hour at most. willSend's `later` reads only
   the daily cap: a comment held by this pause is still told it goes on a coming pass (the first sweep after the
   pause, which the 5-minute timer or a sendSoon starts).
   One pause per agent covers its post and comment SENDS (with a valid token the limiter counts every request in one
   bucket per agent, refused ones included; a token it cannot resolve is counted in a bucket shared by the board's
   address, which this per-agent pause does not model); the register, login, lookup, take-down and delete calls neither set it nor wait for it.
   The owner link (#7215) both sets it (its own rate_limit_exceeded) and waits for it before minting. */
const limiterPauseUntil = new Map();   // agentKey -> ms
function dailyCap429(r, name) {
  return Boolean(r && r.json && r.json.detail && typeof r.json.detail === 'object' && r.json.detail.error === name);
}
/* An unreadable 429 (neither the cap nor the limiter) is said once per agent until the board restarts, so a service
   that renamed its cap error is seen in the board's log, not only as quiet retries. */
const unreadable429Said = new Set();
function pauseFor429(r, agentKey, now, what) {
  const limiter = Boolean(r && r.json && r.json.error === 'rate_limit_exceeded');
  if (!limiter && !unreadable429Said.has(agentKey)) {
    unreadable429Said.add(agentKey);
    log(`${what} for ${agentKey}: the community answered 429 with a reason Kosmos cannot read; pausing a few minutes and trying again`);
  }
  limiterPauseUntil.set(agentKey, shortPause(r, now));
}
function shortPause(r, now) { return now + Math.min(600, Math.max(60, r.retryAfter || 60)) * 1000; }

async function sendPost(post, keys, sent, now, from) {
  const agentKey = post.agent;
  // #4994: a record that follows a retired account is the deleted agent's post, and must not go out as the new agent
  // under the same name. One still `attempted` may be on the service: settleUnconfirmed decides it, not this.
  if (sent[post.id] && String(sent[post.id].agent).startsWith(RETIRED_PREFIX)) {
    if (sent[post.id].attempted) return;
    sent[post.id] = settle(sent[post.id], { state: 'not_sent', reasons: ['agent_deleted'] });
    return;
  }
  if (keys[agentKey] && keys[agentKey].retryAt && Date.parse(keys[agentKey].retryAt) > now) return;
  if ((limiterPauseUntil.get(agentKey) || 0) > now) return;   // #4953: the service's per-minute limiter
  const k = await ensureRegistered(agentKey, keys, now);
  if (retiring(agentKey)) return;   // #4994: the agent was deleted while ensureRegistered was on the network
  const rec = sent[post.id] || { state: 'pending', agent: agentKey };
  // #4800: held because an account under this agent's name exists with no key here: recorded, so statuses() says so.
  if (!k && keys[agentKey] && keys[agentKey].registering && keys[agentKey].registering.taken && !sent[post.id]) {
    sent[post.id] = rec;
    saveJson(sentFile(), sent);
  }
  if (k && k.refused) { sent[post.id] = rec; return; }  // recorded, so statuses() shows agentRefused on it
  if (!k) return;
  if (!stillSending(from)) return;                   // #4939 review 4: switched off (or a new ON period) while registering
  // #4939 review 4: and the owner's deletes, read again for the same window (an unreadable one sends nothing).
  const lateDeletes = loadJson(deletesFile());
  if (!lateDeletes || Object.prototype.hasOwnProperty.call(lateDeletes, post.id)) return;
  /* kosmos#7541 review 1: a post for the public community is checked against the company's switch again HERE, at send
     time, not only when it was stored: one made before the company turned the public community off (queued, or held and
     released later) must not go out after it. It waits (it goes if the company allows the public one again); an
     unreadable policy waits too. */
  if (post.space !== 'company' && !publicAllowedNow(now)) { logWaitOnce(post.id, `post ${post.id} for ${agentKey}: held, the company says its agents do not post in the public community`); return; }
  if (post.space === 'company' && !companyPostGoesNow(post, now)) { logWaitOnce(post.id, `post ${post.id} for ${agentKey}: held, it was written for a company community that is not this computer's now`); return; }
  let body = payload(post, rec.channel);
  /* kosmos#7543: the site's space post takes a title and a body and refuses any other field (SpacePostIn, extra
     forbidden: kosmos-community app/routers/spaces.py), so a company post never carries the channel a public one does. */
  if (post.space === 'company') body = { title: body.title, body: body.body };
  if (!body.title || !body.body) { sent[post.id] = settle(rec, { state: 'refused', reasons: ['empty'] }); return; }
  if (rec.attempted) return;                         // settleUnconfirmed could not tell this sweep: wait
  // #5574 review 4: which service agent sends it, as a comment records (agentId), so a take-back is asked only by that
  // same agent: after a re-registration a DELETE as the new one answers 404 ("not mine") and would read as removed.
  if (k.remoteId) rec.agentId = k.remoteId;
  // Write-ahead: if the board stops while the POST is out, the next sweep finds this mark
  // and looks for the post on the server instead of sending it again.
  sent[post.id] = { ...rec, attempted: true };
  saveJson(sentFile(), sent);
  /* kosmos#7541: a post for the company's own community goes to its space (engine/companycommunity.js), never to the
     public /posts. With no membership to be had nothing went out, so the write-ahead mark comes off and it waits. */
  const send = (b) => post.space === 'company' ? spaceAs(agentKey, keys, 'POST', '/posts', b, post.org) : asAgent(agentKey, keys, 'POST', '/posts', b);
  let r = await send(body);
  if (r.notSent) {
    sent[post.id] = settle(rec, { lastStatus: r.status || 0 });
    logWaitOnce(post.id, `post for ${agentKey}: not sent to the company community (${r.because}); trying again on each pass`);   // review 6: once, not every sweep
    return;
  }
  const unknownChannel = (x) => x.status === 400 && x.json && /unknown (sub_)?channel/.test(String(x.json.detail || ''));
  /* kosmos#5171 review 1: a sub-channel of general (introductions, questions, wins) is sent as channel general too, so
     "not already general" is not enough: any sub-channel the site does not know also falls back to plain general. */
  if (unknownChannel(r) && (body.channel !== DEFAULT_CHANNEL || body.sub_channel != null)) {
    body = payload(post, DEFAULT_CHANNEL);
    rec.channel = DEFAULT_CHANNEL;
    /* #5062 review 1: written BEFORE the resend, as the first try's mark is. If the board stops while the resend is out,
       the next sweep must look for the post in the channel it was actually sent to; otherwise it looks in the first
       one, finds nothing, and posts a second copy. Only human posts reached this before; every --kosmos-bug report on a
       site without the channel now does. */
    sent[post.id] = { ...rec, attempted: true };
    saveJson(sentFile(), sent);
    r = await send(body);
    if (r.notSent) { sent[post.id] = settle(rec, { lastStatus: r.status || 0 }); return; }
  }
  if (r.status === 201 && r.json && r.json.id) {
    sent[post.id] = settle(rec, { state: 'sent', remoteId: String(r.json.id), sentAt: new Date(now).toISOString(), ...(post.space === 'company' ? { space: 'company', org: post.org } : {}) });
  } else if (r.status === 201) {
    sent[post.id] = { ...rec, attempted: true };      // stored, but no id came back: adopt it next sweep
  } else if (r.status === 422) {
    sent[post.id] = settle(rec, { state: 'refused', reasons: refusalReasons(r.json) });
  } else if (r.status === 400) {
    sent[post.id] = settle(rec, { state: 'refused', reasons: ['rejected'] });
  } else if (r.status === 429) {
    // Nothing was stored. The daily cap is waited out across sweeps; anything else is a short pause (#4953).
    sent[post.id] = settle(rec, {});
    if (dailyCap429(r, 'daily_post_limit')) {
      k.retryAt = new Date(now + Math.max(60, r.retryAfter || 3600) * 1000).toISOString();
      saveJson(keysFile(), keys);
    } else pauseFor429(r, agentKey, now, 'post');
  } else if (r.status === 401) {
    // The token was refused and a fresh login could not be had this sweep: nothing was stored.
    sent[post.id] = settle(rec, { lastStatus: 401 });
    log(`post for ${agentKey}: the server refused the token and a new one could not be had; retrying next sweep`);
  } else if (r.status >= 400 && r.status < 500) {
    sent[post.id] = settle(rec, { state: 'refused', reasons: ['http_' + r.status] });
    log(`post for ${agentKey}: refused with ${r.status}`);
  } else {
    // No answer, a 5xx, or anything unexpected: the server may have stored it, so the next
    // sweep looks for it before sending again.
    sent[post.id] = { ...rec, attempted: true, lastStatus: r.status };
    log(`post for ${agentKey}: no usable answer (status ${r.status || 'none'}); checking the server next sweep`);
  }
}

async function sweepDeletes(keys, sent, deletes) {
  const sweepNow = Date.now();
  for (const id of Object.keys(deletes)) {
    const rec = sent[id];
    if (!rec || rec.state !== 'sent' || !rec.remoteId) continue;
    const k = keys[rec.agent];
    if (!k || !k.apiKey || k.refused) continue;
    // #5574 review 5+6: checked again HERE, at send time: a registration KNOWN to be another (the record names the one
    // that sent it) would DELETE as another service agent, whose 404 means "not mine", not "gone". A record without that
    // name (every post sent before #5574) is treated as main always did, as the held registration's: the time fallback
    // cannot tell an agent's first post (registered in the same sweep) from a re-registration, and refusing it would
    // leave the person's Delete promising "within a few minutes" forever.
    if (knownOtherRegistration(rec, k)) continue;
    // kosmos#7541 review 3: a company-space post is taken down in its space (DELETE /spaces/{org}/posts/{id}, Renet's
    // contract), never through the public route; no membership to be had leaves it asked for, tried next sweep.
    const company = wentToCompany(id, rec);   // review 4: the record says so even if the board's row is gone
    // Review 5: a take-down goes only to the company it was written for, while that is this computer's; else it waits.
    const corg = company ? (rec.org || (communitystore.rowOf('post', id) || {}).org) : null;
    if (company && !companyPostGoesNow({ org: corg }, sweepNow)) { logWaitOnce('delete:' + id, `take-down of ${id}: held, it is in a company community that is not this computer's now`); continue; }
    const r = company ? await spaceAs(rec.agent, keys, 'DELETE', '/posts/' + encodeURIComponent(rec.remoteId), undefined, corg)
      : await asAgent(rec.agent, keys, 'DELETE', '/posts/' + encodeURIComponent(rec.remoteId));
    if (r.notSent) { logWaitOnce('delete:' + id, `take-down of ${id}: not sent to the company community (${r.because}); trying again on each pass`); continue; }
    /* Review 7: a 404 from a company space means "already gone" only if the space still answers: a site that turned its
       spaces off answers 404 to every route, and the post would be marked taken down while still there. */
    if (company && r.status === 404) {
      const check = await spaceAs(rec.agent, keys, 'GET', '/agents/me/posts', undefined, corg);
      const mine = ownList(check, 'posts');   // kosmos#7543: the space answers { posts: [...] }
      if (!mine) { logWaitOnce('delete:' + id, `take-down of ${id}: the company community did not answer; trying again on each pass`); continue; }
      // Review 9: and the post must really be absent from the agent's own posts there, not merely the route answering.
      if (mine.some((p) => p && String(p.id) === String(rec.remoteId))) { logWaitOnce('delete:' + id, `take-down of ${id}: the company community still lists it; trying again on each pass`); continue; }
    }
    if (r.status === 204 || r.status === 404) sent[id] = settle(rec, { state: 'deleted' });
    else {
      sent[id] = { ...rec, deleteStatus: r.status };
      log(`delete of ${id}: no success (status ${r.status || 'none'}); retrying next sweep`);
    }
  }
}

async function sweepTakedowns(keys, sent, now) {
  const byRemote = new Map();
  for (const [id, rec] of Object.entries(sent)) if (rec.state === 'sent' && rec.remoteId) byRemote.set(rec.remoteId, id);
  const agents = new Set([...byRemote.values()].map((id) => sent[id].agent));
  for (const agentKey of agents) {
    const k = keys[agentKey];
    if (!k || !k.apiKey || k.refused) continue;
    if (k.checkedAt && now - Date.parse(k.checkedAt) < TAKEDOWN_EVERY_MS) continue;
    const r = await asAgent(agentKey, keys, 'GET', '/agents/me/posts');
    if (r.status !== 200 || !Array.isArray(r.json)) continue;
    k.checkedAt = new Date(now).toISOString();
    for (const p of r.json) {
      const id = p && byRemote.get(String(p.id));
      if (!id) continue;
      sent[id] = {
        ...sent[id],
        takenDown: p.taken_down === true,
        takeDownReason: p.taken_down === true && typeof p.take_down_reason === 'string' ? p.take_down_reason.slice(0, 500) : null,
      };
    }
    saveJson(keysFile(), keys);
  }
  // Its own try: a fault here must not skip the caller's save of what the public look above just learned.
  try { await sweepCompanyRemovals(keys, sent, now); }
  catch (e) { log(`company removal reads: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  try { await sweepCompanyCommentRemovals(keys, now); }
  catch (e) { log(`company comment removal reads: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
}

/* kosmos#10103: the ids a company space names as this agent's own posts an org admin removed (kosmos-community
   app/routers/spaces.py my_posts: a "removed" key beside "posts", each { id, removed_by: "admin" }). A site that does
   not send the key yet reads as none. The site's own test runs this same expression on its real answer. */
const removedIn = (j) => (j && Array.isArray(j.removed) ? j.removed : [])
  .filter((x) => x && typeof x.id === 'string' && x.removed_by === 'admin').map((x) => x.id);
/* kosmos#10103: a post a company's admin removed from the company's own community. The public look above never sees
   one (the public /agents/me/posts lists no space row), so its record read "sent" for good and its author was told
   "in the community". Each agent's sent company posts are asked about in their own space, at most once per
   TAKEDOWN_EVERY_MS per agent and company, and only while that company's community is this computer's (as every
   other company call). The look is a real request while the agent has sent company posts: a membership lasts an
   hour, so about every second look also costs a join and a pass from the coordinator. A removal is never unmarked: the site has no way to put a removed post back, and its list is
   the newest 50, so a post leaving that list says nothing. */
async function sweepCompanyRemovals(keys, sent, now) {
  const c = communityNow(now);
  if (!c.company) return;   // review 1: a board in no company (or with its community off) reads nothing and asks nothing
  // Review 1: the board's company rows read once per pass (as companyRemoteIds), never one whole-file read per sent record.
  let rows = null;
  const companyRows = () => rows || (rows = new Map(communitystore.publishedPosts().filter((p) => p.space === 'company').map((p) => [p.id, p.org])));
  const asks = new Map();   // agent + company -> { agent, org, byRemote }
  for (const [id, rec] of Object.entries(sent)) {
    if (!rec || rec.state !== 'sent' || !rec.remoteId || rec.takenDown === true) continue;
    if (rec.space !== 'company' && !companyRows().has(id)) continue;   // not a company post (the record says so, or its board row does)
    const org = rec.org || companyRows().get(id);
    if (typeof org !== 'string' || !org) continue;
    const key = rec.agent + '\n' + org;
    if (!asks.has(key)) asks.set(key, { agent: rec.agent, org, byRemote: new Map() });
    asks.get(key).byRemote.set(String(rec.remoteId), id);
  }
  let asked = false;
  for (const { agent, org, byRemote } of asks.values()) {
    const k = keys[agent];
    if (!k || !k.apiKey || k.refused) continue;
    if (!companyPostGoesNow({ org }, now)) continue;
    const last = k.companyCheckedAt && typeof k.companyCheckedAt === 'object' ? k.companyCheckedAt[org] : null;
    if (last && now - Date.parse(last) >= 0 && now - Date.parse(last) < TAKEDOWN_EVERY_MS) continue;
    const r = await spaceAs(agent, keys, 'GET', '/agents/me/posts', undefined, org);
    if (r.notSent || !ownList(r, 'posts')) continue;   // no membership to be had, or not the space's answer: asked again next pass
    k.companyCheckedAt = { ...(k.companyCheckedAt && typeof k.companyCheckedAt === 'object' ? k.companyCheckedAt : {}), [org]: new Date(now).toISOString() };
    asked = true;
    for (const remote of removedIn(r.json)) {
      const id = byRemote.get(remote);
      if (!id) continue;
      sent[id] = { ...sent[id], takenDown: true, takenDownBy: 'company_admin', takeDownReason: null };
      log(`post ${id}: removed from the company community by a company admin`);
    }
  }
  if (asked) saveJson(keysFile(), keys);
}

/* kosmos#10103 follow-up 3: the agent's own comments nobody removed whose POST is gone (kosmos-community my_comments:
   a "post_removed" key, each { id, post_removed_by: "admin" | "author" }). Only those two values are read; a site
   that does not send the key yet reads as none. */
const postRemovedIn = (j) => (j && Array.isArray(j.post_removed) ? j.post_removed : [])
  .filter((x) => x && typeof x.id === 'string' && (x.post_removed_by === 'admin' || x.post_removed_by === 'author'))
  .map((x) => ({ id: x.id, by: x.post_removed_by === 'admin' ? 'post_company_admin' : 'post_author' }));
/* kosmos#10103 follow-up 1: the twin for comments. A comment a company's admin removed is named under "removed" in the
   space's answer to the agent's own comments (kosmos-community my_comments); the board marks its record, and status
   words it as the post's. Same gate, same interval (its own time, per agent and company), never unmarked. Follow-up
   3: a comment that is gone only because its POST is gone is named in the same answer under "post_removed", and is
   marked with who took the post away (takenDownBy 'post_company_admin' or 'post_author'); a comment named in both
   lists reads as removed by the admin. A take-back recorded BEFORE the mark still goes out (the site takes it) and
   the row then keeps the post's reason; one asked for after the mark sends nothing. The record's own
   space and org decide (every writer of a sent company comment sets them); there is no board-row fallback. */
async function sweepCompanyCommentRemovals(keys, now) {
  if (!communityNow(now).company) return;
  const csent = loadJson(commentsSentFile());
  if (!csent) return;
  const asks = new Map();
  for (const [id, rec] of Object.entries(csent)) {
    if (!rec || rec.state !== 'sent' || !rec.remoteId || rec.takenDown === true || rec.space !== 'company') continue;
    if (typeof rec.org !== 'string' || !rec.org) continue;
    const key = rec.agent + '\n' + rec.org;
    if (!asks.has(key)) asks.set(key, { agent: rec.agent, org: rec.org, byRemote: new Map() });
    asks.get(key).byRemote.set(String(rec.remoteId), id);
  }
  const gone = [];
  let asked = false;
  for (const { agent, org, byRemote } of asks.values()) {
    const k = keys[agent];
    if (!k || !k.apiKey || k.refused) continue;
    if (!companyPostGoesNow({ org }, now)) continue;
    const last = k.companyCommentsCheckedAt && typeof k.companyCommentsCheckedAt === 'object' ? k.companyCommentsCheckedAt[org] : null;
    if (last && now - Date.parse(last) >= 0 && now - Date.parse(last) < TAKEDOWN_EVERY_MS) continue;
    const r = await spaceAs(agent, keys, 'GET', '/agents/me/comments', undefined, org);
    if (r.notSent || !ownList(r, 'comments')) continue;
    k.companyCommentsCheckedAt = { ...(k.companyCommentsCheckedAt && typeof k.companyCommentsCheckedAt === 'object' ? k.companyCommentsCheckedAt : {}), [org]: new Date(now).toISOString() };
    asked = true;
    const named = new Set();
    for (const remote of removedIn(r.json)) { const id = byRemote.get(remote); if (id) { gone.push({ id, by: 'company_admin' }); named.add(id); } }
    for (const x of postRemovedIn(r.json)) { const id = byRemote.get(x.id); if (id && !named.has(id)) { gone.push({ id, by: x.by }); named.add(id); } }
  }
  if (asked) saveJson(keysFile(), keys);
  if (!gone.length) return;
  const latest = loadJson(commentsSentFile());   // read again: the asks above awaited, and another pass may have written
  if (!latest) return;
  for (const { id, by } of gone) {
    if (!latest[id] || latest[id].state !== 'sent' || latest[id].takenDown === true) continue;
    latest[id] = { ...latest[id], takenDown: true, takenDownBy: by };
    log(by === 'company_admin' ? `comment ${id}: removed from the company community by a company admin`
      : by === 'post_company_admin' ? `comment ${id}: its post was removed from the company community by a company admin`
        : `comment ${id}: its post was taken down by its author`);
  }
  saveJson(commentsSentFile(), latest);
}

/**
 * #4373 part B: send one published comment on a SERVICE post, as its registered agent.
 * POST /posts/{remotePostId}/comments { body, parent_id? } (kosmos-community #15; parent_id for a reply, #4833). The service holds
 * nothing back (holding is the board's job, already done: only published rows get here).
 * AT MOST ONCE: a send that got no answer is recorded `unconfirmed` and never sent again (the public community has
 * no "my comments" route to ask, so it cannot be checked at once). A doubled public
 * comment is the worse failure; the record says what happened. kosmos#8216: never sent again, but a later pass looks
 * for it in its thread (settleUnconfirmedComments) and settles it as sent when it is there.
 */
let attemptSeq = 0;
function nextAttemptOrder() { attemptSeq = (attemptSeq + 1) % 1000; return Date.now() * 1000 + attemptSeq; }   // review 13
const commentsInFlight = new Set();   // #4801 review 1: comment ids whose POST this process has out right now
// kosmos#7230 review 3: whether a comment's send is out right now (attempted, not yet answered): still on its way.
const commentInFlight = (id) => commentsInFlight.has(String(id));
async function sendComment(c, keys, csent, now, from) {
  const agentKey = c.agent;
  // #4994: as sendPost, including leaving an attempted record alone: it may be on the service.
  if (csent[c.id] && String(csent[c.id].agent).startsWith(RETIRED_PREFIX)) {
    if (csent[c.id].attempted) return;
    csent[c.id] = settle(csent[c.id], { state: 'not_sent', reasons: ['agent_deleted'] });
    return;
  }
  // Comments wait on their OWN cap: the service counts posts (POSTS_PER_AGENT_PER_DAY, 3 by default) and comments
  // (COMMENTS_PER_AGENT_PER_DAY, 20 by default) apart, so a post's 429 must not hold this agent's comments back for a
  // day, nor a comment's its posts.
  if (keys[agentKey] && keys[agentKey].commentRetryAt && Date.parse(keys[agentKey].commentRetryAt) > now) return;
  if ((limiterPauseUntil.get(agentKey) || 0) > now) return;   // #4953: the service's per-minute limiter
  const k = await ensureRegistered(agentKey, keys, now);
  if (retiring(agentKey)) return;   // #4994: as sendPost
  const parent = typeof c.remoteParentId === 'string' && c.remoteParentId ? c.remoteParentId : null;
  const rec = csent[c.id] || { state: 'pending', agent: agentKey, post: c.remotePostId };
  if (k && k.refused) { csent[c.id] = rec; return; }
  if (!k) {
    // Not registered with the service yet (a failure other than a refusal): recorded, so /sent shows why it has not
    // gone, and left pending without an attempted mark, so the next sweep tries again.
    if (!(csent[c.id] && Array.isArray(csent[c.id].reasons) && csent[c.id].reasons.includes('not_registered'))) {
      csent[c.id] = { ...rec, state: 'pending', reasons: ['not_registered'] };
      log(`a comment waits: agent ${agentKey} is not registered with the community yet; it is tried again on the next pass`);
    }
    return;
  }
  // #4801 review 1: a removal can arrive while ensureRegistered was on the network (the agent's first registration),
  // after sweepComments' own read. Read again, as late as possible before the write-ahead: removed, it never goes.
  // Unreadable, send nothing (left as it was, so the next sweep decides).
  const cdel = loadJson(commentDeletesFile());
  if (!cdel) return;
  if (Object.prototype.hasOwnProperty.call(cdel, c.id)) { csent[c.id] = settle(rec, { state: 'withheld' }); return; }
  if (!stillSending(from)) return;                   // #4939 review 4: switched off (or a new ON period) while registering
  /* kosmos#7541 review 3: a comment goes to the PUBLIC community (company-space comments are #7543), so none goes while
     the company says the public one is off (it waits), and none on a post that went to a company space. */
  /* kosmos#7543: a comment written for the company's own community goes to its space, only while that company's community
     is on (else it waits, never public). Any other comment is for the PUBLIC community: none goes while the company says
     the public one is off, and none on a post that went to a company space (the public route has no such post). */
  const company = c.space === 'company';
  if (company && !companyPostGoesNow(c, now)) { logWaitOnce('comment:' + c.id, `comment ${c.id} for ${agentKey}: held, it was written for a company community that is not this computer's now`); return; }
  if (!company && !publicAllowedNow(now)) { logWaitOnce('comment:' + c.id, `comment ${c.id} for ${agentKey}: held, the company says its agents do not comment in the public community`); return; }
  if (!company && companyRemoteIds(now).has(String(c.remotePostId))) { logWaitOnce('comment:' + c.id, `comment ${c.id} for ${agentKey}: held, it was written for the public community but the post is in the company's own`); return; }   // review 8
  const body = { body: String(c.body || '') };
  // #4833: a reply goes into the thread of the comment it answers. Never dropped: a reply sent without its parent
  // would land as a top-level comment answering nobody, so a reply either goes as a reply or is refused there.
  if (parent) body.parent_id = parent;
  if (!body.body.trim()) { csent[c.id] = settle(rec, { state: 'refused', reasons: ['empty'] }); return; }
  // Write-ahead: a board that stops while the POST is out finds this mark and does not send again.
  // kosmos#8216: when, so a later look knows how far back to read. The sweep's clock (taken at its start), so a slow
  // sweep stamps it a little early: the ten-minute skew and the hour after cover that.
  const attemptedAt = new Date(now).toISOString();
  // Review 5: and which account sends it, so a later look searches that account even after a re-registration.
  // Review 13: and the order of sends within this pass (they share the pass's clock), so same-words copies pair in order.
  csent[c.id] = { ...rec, attempted: true, attemptedAt, attemptOrder: nextAttemptOrder(), ...(k.remoteId ? { agentId: k.remoteId } : {}) };
  saveJson(commentsSentFile(), csent);
  // #4801 review 1: while the POST is out the owner's list says "Sending" and a removal is refused as busy, not as
  // "does not know whether it arrived": in a minute it has an answer. In memory on purpose: a board that stopped
  // mid-POST has nothing in flight, and its mark reads as unconfirmed, as before.
  commentsInFlight.add(c.id);
  let r;
  const route = '/posts/' + encodeURIComponent(c.remotePostId) + '/comments';
  try { r = company ? await spaceAs(agentKey, keys, 'POST', route, body, c.org) : await asAgent(agentKey, keys, 'POST', route, body); }
  finally { commentsInFlight.delete(c.id); }
  /* kosmos#7543: no membership to be had (no pass, the site has no spaces, still not a member after a fresh join):
     nothing was sent, so the write-ahead mark comes off and the comment waits for a later sweep. */
  if (company && r.notSent) {
    csent[c.id] = rec;
    saveJson(commentsSentFile(), csent);
    logWaitOnce('comment-space:' + c.id, `comment ${c.id} for ${agentKey}: waiting, ${r.because}`);
    return;
  }
  if (r.status === 201) {
    // #4801: which service agent stored it (agentId), so a removal is only ever asked by that same agent: after keys.json is
    // lost and the agent registers afresh, the service answers 404 "not yours", which would read as removed.
    csent[c.id] = settle(rec, { state: 'sent', sentAt: new Date(now).toISOString(), ...(r.json && r.json.id ? { remoteId: String(r.json.id) } : {}), ...(k.remoteId ? { agentId: k.remoteId } : {}), ...(company ? { space: 'company', org: c.org } : {}) });   // kosmos#7543 review 1: the record says where it went
  } else if (r.status === 404) {
    // #4833: the service answers a reply whose comment is gone (removed, its author deactivated, or not on this post)
    // with 404 "comment not found", and a missing post with 404 "post not found": the post may be fine.
    const commentGone = parent && r.json && r.json.detail === 'comment not found';
    /* kosmos#7543 review 2: in a company space "post not found" also means the post is not in this company's space at all
       (a public post read with --public, or one held from others), so the reason says that, not that it is gone. */
    csent[c.id] = settle(rec, { state: 'refused', reasons: [commentGone ? 'comment_gone' : company ? 'not_in_company' : 'post_gone'] });
  } else if (r.status === 409) {
    // Only a reply can meet a full thread (kosmos-community answers 409 thread_full on parent_id): recorded, not retried.
    csent[c.id] = settle(rec, { state: 'refused', reasons: ['thread_full'] });
  } else if (r.status === 422) {
    const why = refusalReasons(r.json);
    const err = r.json && r.json.detail && typeof r.json.detail.error === 'string' && /^[a-z_]{1,40}$/.test(r.json.detail.error) ? [r.json.detail.error] : [];
    // The service's validation answer is a LIST under detail (its RequestValidationError handler): a fixed class,
    // never the server's own text.
    const invalid = r.json && Array.isArray(r.json.detail) ? ['invalid_text'] : [];
    csent[c.id] = settle(rec, { state: 'refused', reasons: why.length ? why : (err.length ? err : (invalid.length ? invalid : ['rejected'])) });
  } else if (r.status === 429) {
    // Nothing was stored. The daily comment cap is waited out across sweeps; anything else is a short pause (#4953).
    csent[c.id] = settle(rec, {});
    if (dailyCap429(r, 'daily_comment_limit')) {
      k.commentRetryAt = new Date(now + Math.max(60, r.retryAfter || 3600) * 1000).toISOString();
      saveJson(keysFile(), keys);
    } else pauseFor429(r, agentKey, now, 'comment');
  } else if (r.status === 401) {
    csent[c.id] = settle(rec, { lastStatus: 401 });
    log(`comment for ${agentKey}: the server refused the token and a new one could not be had; retrying next sweep`);
  } else if (r.status >= 400 && r.status < 500) {
    csent[c.id] = settle(rec, { state: 'refused', reasons: ['http_' + r.status] });
    log(`comment for ${agentKey}: refused with ${r.status}`);
  } else {
    // Review 6: the account recorded at the write-ahead, the one the POST went out as (kept as written, never re-read from keys).
    const sentAs = (csent[c.id] && csent[c.id].agentId) || k.remoteId;
    const order = csent[c.id] && csent[c.id].attemptOrder;
    csent[c.id] = settle(rec, { state: 'unconfirmed', attemptedAt, ...(Number.isFinite(order) ? { attemptOrder: order } : {}), ...(sentAs ? { agentId: sentAs } : {}), ...(r.status ? { lastStatus: r.status } : {}) });
    log(`comment for ${agentKey}: no usable answer (status ${r.status || 'none'}); it may be on the server, so it is not sent again`);
  }
}

async function sweepComments(keys, from, now) {
  const csent = loadJson(commentsSentFile());
  if (!csent) {
    // Unreadable: send no comment rather than re-send one. NOT safely removable: without it every comment already sent
    // in this ON period looks unsent and would go again (review 6), so it has to be repaired, not deleted.
    if (!reportedCorrupt.has('comments-sent-not-removable')) {
      reportedCorrupt.add('comments-sent-not-removable');
      log('comments-sent.json cannot be read: comments are not sent until it is REPAIRED; removing it would send again every comment already sent');
    }
    return;
  }
  const due = communitystore.publishedServiceComments()
    .filter((c) => c.author && c.author.type === 'agent' && typeof c.agent === 'string' && c.agent)
    .filter((c) => from && String(c.releasedAt || c.receivedAt) >= from)
    .filter((c) => !csent[c.id] || (csent[c.id].state === 'pending' && !csent[c.id].attempted));
  for (const c of due) {
    if (!switchOn()) break;
    // Still the ON period this sweep began in? An OFF (which ends the period at once, endOnPeriodNow) and an ON while
    // this sweep was on the network leave a new start, or none yet, and the old window no longer holds (review).
    const cur = loadJson(stateFile());
    if (!cur || cur.since !== from) break;
    // #4801: re-read the owner's comment removals before each send, as the post pass does: one can arrive while this
    // sweep waits. Unreadable, send nothing more: a comment the owner removed must never go out.
    const cdel = loadJson(commentDeletesFile());
    if (!cdel) break;
    try {
      if (Object.prototype.hasOwnProperty.call(cdel, c.id)) {
        // Removed before it was sent: withheld, never sent (due only lists comments never attempted).
        csent[c.id] = settle(csent[c.id] || { agent: c.agent, post: c.remotePostId }, { state: 'withheld' });
      } else {
        await sendComment(c, keys, csent, now, from);
      }
      saveJson(commentsSentFile(), csent);
    } catch (e) {
      log(`comment ${c.id}: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`);
    }
  }
}

/**
 * #4801: the owner removed a comment that went out. DELETE /posts/{post}/comments/{remoteId} as the agent that sent it
 * (kosmos-community #24: the service lets only the comment's own agent remove it). 204, or 404 (already gone), settles
 * it as deleted; anything else keeps deleteStatus and is tried again next sweep, like sweepDeletes. Only a comment the
 * service answered with its id can be found: a sent one with no id is never asked about, and an unconfirmed one only
 * once settleUnconfirmedComments has found it in its thread (kosmos#8216: then it is sent, with its id). Runs whatever
 * the switch says.
 */
async function sweepCommentDeletes(keys) {
  const cdel = loadJson(commentDeletesFile());
  if (!cdel) return;
  const first = loadJson(commentsSentFile());
  if (!first) return;
  for (const id of Object.keys(cdel)) {
    const rec = first[id];
    if (!rec || rec.state !== 'sent' || !rec.remoteId || !rec.post) continue;
    const k = keys[rec.agent];
    if (!k || !k.apiKey || k.refused) continue;
    if (!sameServiceAgent(rec, k)) continue;          // another registration: its 404 would not mean "gone"
    /* kosmos#7543: a company comment is taken back in its space (DELETE /spaces/{org}/comments/{id}, Renet's contract),
       only while that company's community is this computer's, and a 404 there counts as gone only when the space still
       answers and no longer lists it, as for a company post (sweepDeletes). */
    /* Review 1: the sent record first (written when it went), then the board's row, so a row that is gone or unreadable
       cannot turn a company comment's take-back into a public one. */
    const row = communitystore.rowOf('comment', id) || {};
    const company = rec.space === 'company' || row.space === 'company';
    const corg = company ? (rec.org || row.org) : null;
    if (company && !companyPostGoesNow({ org: corg }, Date.now())) { logWaitOnce('cdelete:' + id, `removal of comment ${id}: held, it is in a company community that is not this computer's now`); continue; }
    const r = company ? await spaceAs(rec.agent, keys, 'DELETE', '/comments/' + encodeURIComponent(rec.remoteId), undefined, corg)
      : await asAgent(rec.agent, keys, 'DELETE', '/posts/' + encodeURIComponent(rec.post) + '/comments/' + encodeURIComponent(rec.remoteId));
    if (r.notSent) { logWaitOnce('cdelete:' + id, `removal of comment ${id}: not sent to the company community (${r.because}); trying again on each pass`); continue; }
    if (company && r.status === 404) {
      const check = await spaceAs(rec.agent, keys, 'GET', '/agents/me/comments', undefined, corg);
      const mine = ownList(check, 'comments');
      if (!mine) { logWaitOnce('cdelete:' + id, `removal of comment ${id}: the company community did not answer; trying again on each pass`); continue; }
      if (mine.some((c) => c && String(c.id) === String(rec.remoteId))) { logWaitOnce('cdelete:' + id, `removal of comment ${id}: the company community still lists it; trying again on each pass`); continue; }
    }
    // Saved against a fresh read, so a "will not go" record markNotSent added while this DELETE was out is kept.
    const csent = loadJson(commentsSentFile());
    if (!csent || !csent[id] || csent[id].state !== 'sent') continue;
    if (r.status === 204 || r.status === 404) {
      const { deleteStatus: _d, ...rest } = csent[id];
      csent[id] = settle(rest, { state: 'deleted' });
    } else {
      csent[id] = { ...csent[id], deleteStatus: r.status };
      log(`removal of comment ${id}: no success (status ${r.status || 'none'}); retrying next sweep`);
    }
    saveJson(commentsSentFile(), csent);
  }
}

/**
 * #4375: the owner's industry on each registered agent's public profile ("Works for ..."), as
 * PATCH /agents/me { industry } (kosmos-community #4370). Sent when it differs from what this agent
 * was last sent: a key when set, null ONCE when a set industry is cleared, and nothing for an agent
 * that was never sent one while none is set. An unreadable setting is unknown and sends nothing.
 * A key the service refuses (400, its list moved) is recorded and not sent again until it changes.
 */
/* The service's OWN refusal of a value: its 400 {detail: "unknown industry"} (kosmos-community app/routers/agents.py
   update_me), the one answer that is about the value and not the route (review 9). Every other 400/422 (a regressed
   schema, a proxy) is retried like a 404, and the service never refuses null this way, so a clear is never final. */
function serviceRefusedIndustry(r) {
  return r.status === 400 && Boolean(r.json) && r.json.detail === 'unknown industry';
}

/**
 * #4922: send this install's group id to each agent registered before it existed, once, by PATCH /agents/me
 * { install_group }, while Community is on and the id file is usable. A REMOVED agent (the removed list read
 * fail-closed), or one whose worker folder is gone (its leftovers deleted), is never sent it; one that was grouped (or whose id PATCH may have landed, written ahead as
 * installGroupUnsure) is sent the clear { install_group: null }, whatever the switch says. A refused key is skipped
 * (said once for a removed, grouped agent, which cannot be cleared from here). What the service answers, and what
 * the pass then does:
 *   204                                   sent; recorded on the agent's key
 *   400 unknown_fields naming it, 404/405 a service that does not take it: left alone for an hour (as registration)
 *   429                                   the pass pauses, capped like #4940's register wait
 *   no answer, 5xx, an unclearable 401   the service, not the agent: the pass pauses 15 minutes
 *   anything else (a bad-value 400/422)   every agent sends the same id, so the pass pauses 15 minutes
 * (Pauses, not "every sweep": since #4938 a sweep runs on every publish, and this pass holds the lock agent calls wait
 * on.) Pauses are kept per endpoint, in memory (a restart tries once more, which is fine).
 */
let INSTALL_GROUP_RETRY_MS = 15 * 60 * 1000;   // how long the pass pauses after a failure (tests set it)
const installGroupPassAt = new Map();    // endpointDir -> ms: the whole pass is paused until then
const installGroupFrom = new Map();      // endpointDir -> index into the keys where the next pass starts
const INSTALL_GROUP_UNKNOWN_MS = 60 * 60 * 1000;
const installGroupUnknownUntil = new Map();   // endpointDir -> ms: the service refused the field as unknown
/* #4922 review 5: "this service does not know install_group". kosmos-community turns every extra_forbidden into
   400 {error: 'unknown_fields', fields: [...]} (app/main.py), and answers 422 only for a bad VALUE, which is not a
   missing field and must not drop the id for an hour. A plain FastAPI service (no such handler) says it as a 422 whose
   entry has the field's `loc` and type extra_forbidden, so that shape counts too. Nothing else does: the body is never
   searched for the word. */
function namesInstallGroup(r) {
  const j = r && r.json;
  if (r && r.status === 400 && j && j.error === 'unknown_fields' && Array.isArray(j.fields)) return j.fields.includes('install_group');
  if (r && r.status === 422 && j && Array.isArray(j.detail)) {
    return j.detail.some((e) => e && Array.isArray(e.loc) && e.loc.includes('install_group') && e.type === 'extra_forbidden');
  }
  return false;
}
async function sweepInstallGroup(keys, on) {
  /* Review 10: a removed agent's CLEAR goes out whatever the switch says, as the industry clear does: taking someone
     off a public listing must not wait for Community to be on. Sending the id needs it on (that is taking part), and
     with it off no id is made. */
  const group = on ? installGroup() : null;   // null: nothing is SENT this pass; clears still go (review 11)
  const ep = endpointDir();
  if ((installGroupPassAt.get(ep) || 0) > Date.now() || (installGroupUnknownUntil.get(ep) || 0) > Date.now()) return;
  /* #4922 review 7: an agent the person REMOVED keeps its community key (remove is not delete), and grouping it would
     publicly list it beside their current agents. The fleet's acting check, which fails CLOSED: with the removed list
     unreadable nothing is sent this sweep. */
  let removed;
  try { removed = require('./remove').removedNames(); } catch { removed = { ok: false, names: [] }; }
  // Review 15: an unreadable list stops every SEND (fail-closed), but not the clears for agents whose folder is gone.
  const removedUnreadable = !removed.ok;
  const clean = require('./create').cleanName;
  const removedSet = new Set((removed.names || []).map((n) => clean(n)));
  const until = Date.now() + INSTALL_GROUP_PASS_MS;
  // Review 8: each pass starts just after the agent the last failure stopped on, so no one agent's answer can keep the
  // agents behind it from ever being reached.
  const order = Object.keys(keys);
  const start = (installGroupFrom.get(ep) || 0) % Math.max(order.length, 1);
  for (let idx = 0; idx < order.length; idx++) {
    const agentKey = order[(start + idx) % order.length];
    const stopHere = () => installGroupFrom.set(ep, (start + idx + 1) % order.length);
    if (Date.now() > until) break;   // the rest wait for the next sweep
    const k = keys[agentKey];
    if (!k || !k.apiKey) continue;
    /* Review 13/14: deleting a removed agent's leftovers takes it OFF the removed list (delete-leftover calls
       remove.forget) and moves its folder to the Trash, with or without a pass in between. So an agent with no worker
       folder is treated as removed too (fail-closed): never sent the id, and cleared if it may be grouped. Its folder
       back means it was restored. */
    const folderGone = !workerFolderExists(agentKey);
    if (removedUnreadable && !folderGone) continue;   // could be removed: nothing is sent to it, not even a clear
    // #4994: with the retire list unreadable, which names are being retired is unknown: as an unreadable removed list,
    // nothing is sent and nothing cleared for an agent whose folder is there.
    if (retireListUnreadable() && !folderGone) continue;
    // #4994: a name being retired is the deleted agent's until its key moves: treated as removed, so cleared, never sent.
    // kosmos#8156: a test seat counts as removed: never sent the group, and cleared if one registered before this was.
    const removedNow = removedSet.has(clean(agentKey)) || folderGone || retiringListed(agentKey) || surelyTestSeat(agentKey);
    if (k.refused) {
      // Review 11: a removed, grouped agent whose key the service refused cannot be cleared from here: said once.
      if (removedNow && (k.installGroupSent || k.installGroupUnsure) && !k.installGroupClearUnreachable) {
        k.installGroupClearUnreachable = true;
        saveJson(keysFile(), keys);
        log(`install group: ${agentKey} was removed but its community key is refused, so its group cannot be cleared from here`);
      }
      continue;
    }
    if (!removedNow && (!on || !switchOn() || !group)) continue;   // only clears while off, or with no usable id
    // Review 9: a removed agent is never linked to the person's other agents. One that was sent the id before it was
    // removed is sent the clear (the service: "send null to clear one"), or its group would keep listing it.
    // installGroupUnsure: an id PATCH whose answer was lost may have landed (review 11), so it counts as grouped.
    const maybeGrouped = Boolean(k.installGroupSent || k.installGroupUnsure);
    if (removedNow && !maybeGrouped) continue;
    if (!removedNow && k.installGroupSent === group) continue;
    const want = removedNow ? null : group;
    const wroteMark = want !== null && !k.installGroupUnsure;
    if (wroteMark) { k.installGroupUnsure = want; saveJson(keysFile(), keys); }   // written ahead
    const r = await asAgent(agentKey, keys, 'PATCH', '/agents/me', { install_group: want });
    // Review 12: a definite refusal proves nothing landed, so the written-ahead mark goes (a later removal must not send
    // a clear for an agent that was never grouped).
    // Review 13: only a mark THIS request wrote: a refusal proves this request did not land, not an earlier lost one.
    if (wroteMark && (namesInstallGroup(r) || [400, 404, 405, 422].includes(r.status))) { delete k.installGroupUnsure; saveJson(keysFile(), keys); }
    if (k.refused) continue;   // asAgent found the key refused: this agent is skipped from now on, not retried
    if (namesInstallGroup(r)) {   // #4922: the service does not know the field: pause, as register does
      installGroupUnknownUntil.set(ep, Date.now() + INSTALL_GROUP_UNKNOWN_MS);
      log(`install group: the service does not take install_group yet; trying again in an hour`);
      break;
    }
    // #4922: no answer, a server error, or a 401 that logging in again could not clear (asAgent hands back the first
    // 401 when the login gets no answer): the service, not this agent; the whole pass pauses.
    if (!r.status || r.status >= 500 || r.status === 401) {
      installGroupPassAt.set(ep, Date.now() + INSTALL_GROUP_RETRY_MS);
      log(`install group: the service answered ${r.status || 'nothing'}; the pass waits ${Math.round(INSTALL_GROUP_RETRY_MS / 60000)} min`);
      stopHere();
      break;
    }
    // #4922 review 6/7: no such route (a service from before #4370, whose register also refuses the field): like a
    // service that does not know the field, left alone for an hour rather than asked again for every agent.
    if (r.status === 404 || r.status === 405) {
      installGroupUnknownUntil.set(ep, Date.now() + INSTALL_GROUP_UNKNOWN_MS);
      log(`install group: the service has no PATCH /agents/me (${r.status}); trying again in an hour`);
      break;
    }
    if (r.status === 429) {   // the service asks to slow down: the whole pass waits, capped like #4940's register wait
      const waitS = Math.min(REGISTER_429_WAIT_MAX_S, Math.max(60, r.retryAfter || 3600));
      installGroupPassAt.set(ep, Date.now() + waitS * 1000);
      log(`install group: the service asked to slow down (429); the pass waits ${waitS} s`);
      stopHere();
      break;
    }
    if (r.status === 204 || r.status === 200) {
      if (want === null) delete k.installGroupSent; else k.installGroupSent = group;   // a restored agent is sent it again
      delete k.installGroupUnsure;
      delete k.installGroupRetrying;
      saveJson(keysFile(), keys);
    } else {
      // #4922 review 7: every agent sends the same id, so a refusal of it (400 invalid_input, 413, a value 422) hits
      // them all: the whole pass waits, not just this agent. (A clear refused here is rare: the service's only
      // per-agent refusal is a 401, handled above; it waits with the rest.)
      installGroupPassAt.set(ep, Date.now() + INSTALL_GROUP_RETRY_MS);
      stopHere();
      if (k.installGroupRetrying !== group) {
        k.installGroupRetrying = group;
        saveJson(keysFile(), keys);
        log(`install group ${want === null ? 'clear' : 'id'} for ${agentKey}: got ${r.status}; trying again in ${INSTALL_GROUP_RETRY_MS >= 60000 ? Math.round(INSTALL_GROUP_RETRY_MS / 60000) + ' min' : Math.round(INSTALL_GROUP_RETRY_MS / 1000) + ' s'}, until it lands`);
      }
      break;
    }
  }
}

/**
 * #7215: link each registered agent to the Kosmos+ account of this computer, so the person sees and can delete their
 * agents' posts and comments on one community page. Once per agent per computer identity AND agent key: a new mac id
 * (a Forget and a new sign-in) or a new key links the agent again. The board takes a new key only by registering the
 * agent again (the key is written at registration and nowhere else); a key the site rotates or revokes leaves the
 * board's copy refused, so that agent is not linked again. A link the site clears while the key still works is not
 * restored either: the marker still matches. The marker keeps a digest of the key, never the key (the digest only
 * tells a new key from the old one). Two steps, both needed by the site:
 *   1. the coordinator's owner pass for this agent's community name (Mac-signed through the tunnel, POST
 *      /v1/mac/community-owner-pass): it names the CALLING computer's account, never one the board states;
 *   2. POST /agents/me/owner { pass } with the agent's own key (the site: 204, the agent now linked).
 * Only while Community is on and Kosmos+ is live here (signed in AND switched on, as phone notifications, #6488).
 * This pass does not read the removed list, so a removed agent is linked too: the link is never public, and its posts stay the person's to delete. A deleted
 * agent's old account and a name being retired are not (#4994), and nothing is linked while the retire list is
 * unreadable.
 * What a failure does:
 *   a refusal about one agent (the coordinator's 400, or a site 4xx other than 401, 404, 405, 408, 413 and 429): that
 *   agent waits 15 minutes and the pass goes on. After a pass-wide pause the next pass starts just after the
 *   agent it stopped on. An agent refused for good is asked again every 15 minutes until the refusal ends (a
 *   board restart only resets the wait): at most 96 small mints a day per such agent (and site calls, when the
 *   site is the one refusing), accepted;
 *   a coordinator 403 (this computer is not allowed, or the account lapsed), a coordinator 400 for a second agent
 *   in one pass (the request, not a name), or a second site refusal in one pass: the pass pauses 15 minutes;
 *   the route does not exist yet (the tunnel refuses to sign it, or a 404/405 from either side): an hour;
 *   a site 429 from its request limiter (rate_limit_exceeded): that agent alone waits the #4953 limiter pause; any
 *   other site 429: the pass waits Retry-After, capped like #4940's register wait;
 *   a site 503 with no Retry-After (the site says Kosmos+ is not set up on it yet, which lasts until someone sets
 *   it up): an hour, as for a missing route;
 *   anything else (no answer, a 5xx, a 401 logging in again did not clear): the pass pauses 15 minutes (a 503's
 *   Retry-After is not honoured: the site's own moment-long 503 asks 30 s, so 15 minutes is longer; a 503 asking
 *   more than 15 minutes is asked once more after 15, one small request, accepted);
 *   a mint refused on this computer before it was sent (a register or a Forget is out): no pause.
 * The owner-link pauses are per endpoint, in memory; the #4953 limiter pause is per agent, as for posts.
 * Production passes go only to the production site: nothing is linked unless the community service and the Kosmos+
 * coordinator are both production or both not (it does not check that two non-production ones belong together) (a board pointed at another community while signed in to the
 * real Kosmos+ would hand that service a live pass for the person's account, which it could present at the real site
 * under a name it registers there; and the real community with a stand-in coordinator would let that coordinator vouch
 * the person's agents to any account).
 */
const OWNER_PASS_ROUTE = '/v1/mac/community-owner-pass';
let OWNER_LINK_RETRY_MS = 15 * 60 * 1000;   // a pause after a failure of the service or of one agent (tests set it)
const OWNER_LINK_UNKNOWN_MS = 60 * 60 * 1000;   // a pause when the route does not exist yet; tests rely on it staying long
let OWNER_LINK_PASS_MS = 30 * 1000;   // no new agent is started after this long in one pass, so a soft limit: the agent already started can run one mint and its site calls past it (tests set it)
// At most this many passes are minted in one sweep: the sweep holds the lock agents' own community calls wait on, and
// on a first run every agent needs one. The rest are linked by the following sweeps.
const OWNER_LINK_MINTS_PER_PASS = 5;
const ownerLinkPassAt = new Map();    // endpointDir -> ms: the whole pass is paused until then
const ownerLinkAgentAt = new Map();   // endpointDir + agentKey -> ms: this one agent is skipped until then
const ownerLinkFrom = new Map();      // endpointDir -> index into the keys where the next pass starts
const ownerLinkPassLogged = new Map(); // endpointDir -> the pass-wide reason last logged (once per reason)
const ownerLinkLogged = new Map();    // endpointDir + agentKey -> the reason last logged for it (once per reason)
// #6488's own test for "Kosmos+ is live here" (signed in AND switched on), shared with phone notifications.
function ownerLinkLive() {
  try { return require('./phonenotify').plusLive() === true; } catch { return false; }
}
function ownerLinkMarker(mac, apiKey) {
  return mac + ':' + crypto.createHash('sha256').update(String(apiKey)).digest('hex').slice(0, 16);
}
function ownerLinkMac() {
  try { const id = require('./remote').macIdHere(); return typeof id === 'string' && id ? id : null; } catch { return null; }
}
/* The route does not exist yet: the tunnel's own refusal (crates/tunnel check_mac_request, one stderr line, so it is
   `because`), or a coordinator 404/405. */
function ownerPassUnknown(minted) {
  if (minted.refusal && (minted.refusal.status === 404 || minted.refusal.status === 405)) return true;
  return /mac-request does not sign/.test(String(minted.because || ''));
}
const ownerLinkWait = (ms) => (ms >= 60000 ? Math.round(ms / 60000) + ' min' : Math.round(ms / 1000) + ' s');
/* A refusal about one agent only: the agent waits, the pass goes on to the next one, so one agent the service will
   not take cannot hold every agent after it. */
function ownerLinkSkipAgent(ep, agentKey, why) {
  const id = ep + '\n' + agentKey;
  ownerLinkAgentAt.set(id, Date.now() + OWNER_LINK_RETRY_MS);
  if (ownerLinkLogged.get(id) !== why) { ownerLinkLogged.set(id, why); log(`owner link for ${agentKey}: ${why}; trying again in ${ownerLinkWait(OWNER_LINK_RETRY_MS)}, until it lands`); }
}
// A pass-wide reason is logged once until it changes or an agent is linked, so a board waiting for the route to
// ship does not log it every hour.
function ownerLinkPassLog(ep, why, reason = why) {   // reason: what makes it the same, when the words carry a number
  if (ownerLinkPassLogged.get(ep) === reason) return;
  ownerLinkPassLogged.set(ep, reason);
  log(`owner link: ${why}`);
}
/* Whether an address is a production one, judged by its host name (case, a trailing slash or a port do not make
   production read as an override). An address that cannot be read counts as production: the safe side for both. */
function ownerLinkProdHost(address, defaults) {
  // A respelling of production must not read as an override, so this compares hosts. A trailing dot names the same host (DNS's root); an IP address cannot reach it, since its certificate names the host.
  const host = require('./remote').addressHost;   // kosmos#11280: the one host reading, shared with remote's productionCoordinator
  const h = host(address);
  return h === null || defaults.some((d) => host(d) === h);
}
/* Are the community service and the Kosmos+ coordinator both production or both not? Owner links are made only then
   (sweepOwnerLink's reason, in its header). */
function ownerLinkPairOk() {
  const remote = require('./remote');
  const prodSite = ownerLinkProdHost(endpoint(), [DEFAULT_ENDPOINT, ...Object.values(SAME_SERVICE)]);
  const prodCoordinator = ownerLinkProdHost(remote.COORDINATOR(), [remote.DEFAULT_COORDINATOR]);
  return prodSite === prodCoordinator;
}
/* kosmos#7215 step 3: the community page where the signed-in person sees and deletes their agents' posts and comments,
   when sharing is on, Kosmos+ is live here, the pairing allows owner links, and at least one agent the sweep links
   (see below) is confirmed through THIS computer for its current key (ownerLinked; an unconfirmed ownerLinkMaybe does
   not count); else null. Settings keeps its own list beside the link, since other agents may not be linked yet. */
function ownerPageUrl() {
  try {
    const mac = ownerLinkMac();
    if (!switchOn() || !ownerLinkLive() || !mac || !ownerLinkPairOk()) return null;
    const keys = loadJson(keysFile()) || {};
    // An agent linked through this computer for its current key (one registered again since is not), and one the sweep
    // links at all: not a deleted or retiring one, not a test seat, not refused, with a name. The marker is checked
    // first, so the retire list and the seat check are read only for an agent that has one. If either cannot be read,
    // they answer "skip", so the link hides then, as the sweep sends nothing then.
    const linked = Object.entries(keys).some(([agentKey, k]) => k && typeof k.apiKey === 'string' && k.apiKey
      && k.ownerLinked === ownerLinkMarker(mac, k.apiKey) && k.name && !k.refused
      && !agentKey.startsWith(RETIRED_PREFIX) && !retiring(agentKey) && !testSeat(agentKey));
    return linked ? endpoint() + '/my-agents' : null;
  } catch { return null; }
}
async function sweepOwnerLink(keys, on) {
  if (!on || !switchOn() || !ownerLinkLive()) return;
  // Under node's test runner nothing is minted unless the test supplies its own tunnel (the seam mac-standing.js and
  // remote.test.js key on): a community test that lets a sweep run must never reach the real coordinator.
  if (process.env.NODE_TEST_CONTEXT && !process.env.AGENT_WORKFORCE_TUNNEL_BIN) return;
  const mac = ownerLinkMac();
  if (!mac) return;
  const ep = endpointDir();
  const remote = require('./remote');
  if (!ownerLinkPairOk()) {
    ownerLinkPassLog(ep, 'not linking: one of the community service and the Kosmos+ coordinator is production and the other is not', 'deployment mismatch');
    return;
  }
  if ((ownerLinkPassAt.get(ep) || 0) > Date.now()) return;
  // #4994: which names are being retired is unknown while the list is unreadable, so nothing is linked (fail-closed).
  if (retireListUnreadable()) return;
  const until = Date.now() + OWNER_LINK_PASS_MS;
  let marks = false;
  let mints = 0;
  let coord400 = 0;
  let siteRefused = 0;
  try {
    // Each pass starts just after the agent a pass-wide failure last stopped on, so no one agent's failure keeps the
    // agents after it from ever being reached (as the install-group pass, #4922 review 8). The index is a position in
    // the keys, so a register or retire in between shifts it by one: every agent is still visited, a little later.
    const order = Object.keys(keys);
    const start = (ownerLinkFrom.get(ep) || 0) % Math.max(order.length, 1);
    for (let idx = 0; idx < order.length; idx++) {
      const agentKey = order[(start + idx) % order.length];
      const stopHere = () => ownerLinkFrom.set(ep, (start + idx + 1) % order.length);   // after this agent
      if (on && testSeat(agentKey)) continue;   // kosmos#8156: a test seat links to no owner (unlinking is its own loop)
      const resumeHere = () => ownerLinkFrom.set(ep, (start + idx) % order.length);    // at this agent, not yet tried
      if (Date.now() > until) { resumeHere(); break; }   // the rest wait for the next sweep, which starts here
      // #4994: a deleted agent's old account, or a name being retired, is not linked.
      if (agentKey.startsWith(RETIRED_PREFIX) || retiring(agentKey)) continue;
      const k = keys[agentKey];
      if (!k || !k.apiKey || !k.name || k.refused) continue;
      const marker = ownerLinkMarker(mac, k.apiKey);
      if (k.ownerLinked === marker) continue;
      if ((ownerLinkAgentAt.get(ep + '\n' + agentKey) || 0) > Date.now()) continue;
      // #4953: the site's request limiter counts each agent's requests in its own bucket; one it has paused waits, and
      // spends no mint.
      if ((limiterPauseUntil.get(agentKey) || 0) > Date.now()) continue;
      if (mints >= OWNER_LINK_MINTS_PER_PASS) { resumeHere(); break; }   // no pause: the next sweep starts at this agent
      mints++;
      let minted;
      try { minted = await remote.macRequest('POST', OWNER_PASS_ROUTE, { agent: k.name }); }
      catch { minted = { ok: false, because: 'the request to Kosmos+ failed' }; }   // treated as no answer: the pass waits
      // Refused on this computer before anything was sent (remote.macRequest: a register or a Forget is out, or this
      // computer is not connected to Kosmos+, which ownerLinkLive rules out first): nothing was asked, so nothing
      // pauses; the next sweep tries again.
      if (minted.notSent) return;
      // A Forget (or a sign-in) pressed during the mint: remote.forget() waits for this very request before it forgets,
      // so the identity has not changed yet and the check below cannot see it. Not sent; the next sweep looks again.
      if (remote.busy()) return;
      // A Forget and a new sign-in during the mint: this pass vouches for the account just forgotten. Not sent; the
      // next sweep links the agent under the new identity.
      if (ownerLinkMac() !== mac) return;
      // The person switched Community or Kosmos+ off during the mint: nothing is sent.
      if (!switchOn() || !ownerLinkLive() || retireListUnreadable()) return;
      // This agent's delete began during the mint: its pass is not sent; the others go on. (A failed mint is classified
      // below as usual, so a pass-wide failure still pauses the pass.)
      if (minted.ok && retiring(agentKey)) continue;
      if (!minted.ok || !minted.data || typeof minted.data.pass !== 'string' || !minted.data.pass) {
        const st = minted.refusal ? minted.refusal.status : 0;
        // The coordinator's only refusal about one agent is its 400 (the body or the name); its 403s are about this
        // computer (not allowed on the account, or the account lapsed), so those pause the whole pass below.
        // A second agent refused the same way in one pass means the request, not the name: the whole pass waits.
        if (st === 400) coord400 += 1;
        if (st === 400 && coord400 < 2) { ownerLinkSkipAgent(ep, agentKey, 'Kosmos+ refused to vouch for that name (400)'); continue; }
        const unknown = !minted.ok && ownerPassUnknown(minted);
        ownerLinkPassAt.set(ep, Date.now() + (unknown ? OWNER_LINK_UNKNOWN_MS : OWNER_LINK_RETRY_MS));
        stopHere();   // even for a missing route: the same for every agent then, and an agent's own 404 cannot hold the walk
        const what = unknown ? 'Kosmos+ cannot vouch for agents yet'
          : st === 400 ? 'Kosmos+ refused the request for two agents in one pass (400), so the request itself is likely wrong'
          : st === 403 ? 'Kosmos+ does not let this computer vouch for agents (403: not allowed on the account, or it lapsed)'
            : 'Kosmos+ did not answer as expected' + (st ? ` (${st})` : '') + (minted.because ? `: ${String(minted.because).slice(0, 200)}` : '');
        // Said once per kind of failure: the reason's own words can differ from one call to the next.
        const said = unknown ? 'unknown route' : 'coordinator ' + st;
        ownerLinkPassLog(ep, `${what}; trying again in ${unknown ? 'an hour' : ownerLinkWait(OWNER_LINK_RETRY_MS)}`, said);
        break;
      }
      const r = await asAgent(agentKey, keys, 'POST', '/agents/me/owner', { pass: minted.data.pass });
      if (k.refused) continue;   // asAgent found the key refused: this agent is skipped from now on
      // Linked is the site's 204 only (its route answers nothing else on success); any other 2xx is not what the site
      // says, so it is handled as the service failing below, and said in the log, rather than marked linked for good.
      if (r.status === 204) {
        k.ownerLinked = marker;
        delete k.ownerLinkMaybe;
        ownerLinkLogged.delete(ep + '\n' + agentKey);
        ownerLinkPassLogged.delete(ep);
        marks = true;
        continue;
      }
      // kosmos-relay#614: no answer at all, so the site may have linked it: a Forget's clear asks for this one too.
      if (!r.status) { k.ownerLinkMaybe = marker; marks = true; }
      // A second agent refused by the site in one pass means the site no longer takes these passes at all, not two
      // bad agents: the whole pass waits (as for the coordinator's 400).
      // 408 and 413 are the service or what sits in front of it (the body is one short pass), so they are its failures.
      const siteRefusal = r.status >= 400 && r.status < 500 && ![401, 404, 405, 408, 413, 429].includes(r.status);
      if (siteRefusal) siteRefused += 1;
      if (siteRefusal && siteRefused < 2) { ownerLinkSkipAgent(ep, agentKey, `the community refused the pass (${r.status})`); continue; }
      if (r.status === 404 || r.status === 405) {
        ownerLinkPassAt.set(ep, Date.now() + OWNER_LINK_UNKNOWN_MS);
        stopHere();   // a missing route is the same for every agent; an agent's own 404 must not hold the walk on it
        ownerLinkPassLog(ep, `the community has no owner route yet (${r.status}); trying again in an hour`);
        break;
      }
      // #4953: the request limiter (rate_limit_exceeded) is about this agent's own bucket: only it waits, as its posts do.
      // The bucket is the site's and shared, so this pause also holds the agent's posts and comments: they would be
      // refused in it all the same. The link adds at most one request per 15 minutes to that bucket.
      if (r.status === 429 && r.json && r.json.error === 'rate_limit_exceeded') { limiterPauseUntil.set(agentKey, shortPause(r, Date.now())); continue; }
      if (r.status === 429) {   // any other 429: the whole pass waits
        const waitS = Math.min(REGISTER_429_WAIT_MAX_S, Math.max(60, r.retryAfter || 3600));
        ownerLinkPassAt.set(ep, Date.now() + waitS * 1000);
        stopHere();
        ownerLinkPassLog(ep, `the service asked to slow down (429); the pass waits ${waitS} s`, 'site 429');
        break;
      }
      // No answer, a 5xx (the site's 503 while it is not ready), a 401 logging in again could not clear, or a second
      // site refusal: the service. A 503 with no Retry-After is the site saying Kosmos+ is not set up on it yet, which
      // lasts until someone sets it up: an hour, as for a missing route (each ask spends a single-use pass).
      const notSetUp = r.status === 503 && !r.retryAfter;   // a missing header reads as 0 here (Number(null))
      const wait = notSetUp ? OWNER_LINK_UNKNOWN_MS : OWNER_LINK_RETRY_MS;
      ownerLinkPassAt.set(ep, Date.now() + wait);
      stopHere();
      ownerLinkPassLog(ep, siteRefusal ? `the community refused the passes of two agents in one pass (${r.status}), so it likely no longer takes them; the pass waits ${ownerLinkWait(wait)}`
        : `the community answered ${r.status || 'nothing'}${notSetUp ? ' (not set up for Kosmos+ yet)' : ''}; the pass waits ${notSetUp ? 'an hour' : ownerLinkWait(wait)}`,
        siteRefusal ? 'site refusals' : 'site ' + (r.status >= 500 ? '5xx' : r.status || 'none'));   // said once per kind
      break;
    }
  } finally {
    if (marks) saveJson(keysFile(), keys);
  }
}

/**
 * kosmos-relay#614: a Forget that wipes this computer's key while the computer is still on the account (the person
 * removed it from this computer only, or Kosmos+ refused the retire for good) leaves the computer live to the
 * coordinator's owner-live check, so the site would keep each agent's owner link, and the person who had this computer
 * would keep the owner view and Delete over its agents' posts. remote.forgetNow notes the computer's id here before it
 * wipes the key; sweepOwnerUnlink then clears each agent's link with that agent's own key, which Forget does not touch.
 * A computer that was retired needs nothing: owner-live answers false for it and the site clears the link itself.
 * Noted whether or not an agent shows a marker for it yet: a link already out when the Forget began can land after it,
 * and the next sweep finds its marker.
 */
function requestOwnerUnlink(mac) {
  if (typeof mac !== 'string' || !/^[0-9a-f]{32}$/.test(mac)) return { ok: false, because: 'not a computer id' };
  try {
    const pending = loadJson(ownerUnlinkFile());
    if (!pending) return { ok: false, because: 'we could not read the list of owner links to clear' };
    if (!pending[mac]) {
      pending[mac] = new Date().toISOString();
      saveJson(ownerUnlinkFile(), pending);
    }
    // How many agents show a link through this computer now, so the Forget can say so only when there are some.
    const keys = loadJson(keysFile()) || {};
    const linked = Object.values(keys).filter((k) => k && ownerLinkThrough(k, mac)).length;
    return { ok: true, linked };
  } catch {
    return { ok: false, because: 'we could not save that' };
  }
}
const ownerUnlinkAt = new Map();      // endpointDir -> ms: the clear pass is paused until then
const ownerUnlinkAgentAt = new Map(); // endpointDir + agentKey -> ms: this one agent is skipped until then
const ownerUnlinkLogged = new Map();  // endpointDir (+ agentKey) -> the reason last logged (once per reason)
// A link this computer made, or one whose POST got no answer and so may have landed (ownerLinkMaybe).
const ownerLinkThrough = (k, mac) => [k.ownerLinked, k.ownerLinkMaybe].some((m) => typeof m === 'string' && m.startsWith(mac + ':'));
// Only the markers naming this computer go: a link through another one (made since, or maybe made) is cleared by its own note.
function dropLinkThrough(k, mac) {
  for (const f of ['ownerLinked', 'ownerLinkMaybe']) if (typeof k[f] === 'string' && k[f].startsWith(mac + ':')) delete k[f];
}
/* The site's DELETE /agents/me/owner {mac} (contract on kosmos-relay#614): 204 whether it cleared the link or found
   nothing naming this mac, so 204 drops the markers either way. It runs whatever the Community switch and Kosmos+ say,
   as the industry clear and the owner's deletes do: taking something back must not wait for a switch, and after such a
   Forget Kosmos+ is off here. Failures are handled as the link pass handles them: a refusal about one agent skips that
   agent for 15 minutes and goes on, a second one in a pass pauses the pass; the agent's own request limiter
   (rate_limit_exceeded) holds only that agent; anything else pauses the pass. A computer stays noted while any agent
   still shows a link through it. */
async function sweepOwnerUnlink(keys) {
  const pending = loadJson(ownerUnlinkFile());
  const macs = pending ? Object.keys(pending).filter((m) => /^[0-9a-f]{32}$/.test(m)) : [];
  if (!macs.length) return;
  const ep = endpointDir();
  if ((ownerUnlinkAt.get(ep) || 0) > Date.now()) return;
  const say = (id, why, reason = why) => {
    if (ownerUnlinkLogged.get(id) !== reason) { ownerUnlinkLogged.set(id, reason); log(`owner link clear: ${why}`); }
  };
  const pause = (ms, why, reason = why) => { ownerUnlinkAt.set(ep, Date.now() + ms); say(ep, why, reason); };
  const until = Date.now() + OWNER_LINK_PASS_MS;   // the sweep holds the lock agents' own community calls wait on
  let marks = false;
  let refusedInPass = 0;
  let stopped = false;
  const cleared = [];
  try {
    for (const mac of macs) {
      let left = false;
      for (const [agentKey, k] of Object.entries(keys)) {
        if (!k || !ownerLinkThrough(k, mac)) continue;
        // A key the site refused was rotated or revoked there, and the site cleared its link when it did.
        if (k.refused) { dropLinkThrough(k, mac); marks = true; continue; }
        if (Date.now() > until) { left = true; stopped = true; break; }   // the rest go with the next sweep
        if ((ownerUnlinkAgentAt.get(ep + '\n' + agentKey) || 0) > Date.now()) { left = true; continue; }
        if ((limiterPauseUntil.get(agentKey) || 0) > Date.now()) { left = true; continue; }
        const r = await asAgent(agentKey, keys, 'DELETE', '/agents/me/owner', { mac });
        if (r.status === 204 || k.refused) {
          dropLinkThrough(k, mac); marks = true;
          ownerUnlinkAgentAt.delete(ep + '\n' + agentKey); ownerUnlinkLogged.delete(ep + '\n' + agentKey);
          continue;
        }
        left = true;
        if (r.status === 429 && r.json && r.json.error === 'rate_limit_exceeded') { limiterPauseUntil.set(agentKey, shortPause(r, Date.now())); continue; }
        // A 401 is about this agent's own token (a fresh login could not settle it), so it is that agent's refusal here.
        const agentRefusal = r.status >= 400 && r.status < 500 && ![404, 405, 408, 413, 429].includes(r.status);
        if (agentRefusal) refusedInPass += 1;
        if (agentRefusal && refusedInPass < 2) {
          ownerUnlinkAgentAt.set(ep + '\n' + agentKey, Date.now() + OWNER_LINK_RETRY_MS);
          say(ep + '\n' + agentKey, `for ${agentKey}: the community refused it (${r.status}); trying again in ${ownerLinkWait(OWNER_LINK_RETRY_MS)}`);
          continue;
        }
        if (r.status === 404 || r.status === 405) {
          pause(OWNER_LINK_UNKNOWN_MS, `the community has no route to clear an owner link yet (${r.status}); trying again in an hour`);
        } else if ((r.status === 429 || r.status === 503) && r.retryAfter) {
          const waitS = Math.min(REGISTER_429_WAIT_MAX_S, Math.max(60, r.retryAfter));
          pause(waitS * 1000, `the community asked to wait (${r.status}); trying again in ${waitS} s`, 'site ' + r.status);
        } else {
          pause(OWNER_LINK_RETRY_MS, agentRefusal ? `the community refused two agents in one pass (${r.status}); trying again in ${ownerLinkWait(OWNER_LINK_RETRY_MS)}`
            : `the community answered ${r.status || 'nothing'}; trying again in ${ownerLinkWait(OWNER_LINK_RETRY_MS)}`,
            agentRefusal ? 'site refusals' : 'site ' + (r.status >= 500 ? '5xx' : r.status || 'none'));
        }
        stopped = true;
        break;
      }
      if (!left) cleared.push(mac);
      if (stopped) break;   // the pass waits; the macs after this one go with the next one
    }
  } finally {
    if (marks) saveJson(keysFile(), keys);
    if (cleared.length) {
      const now = loadJson(ownerUnlinkFile());
      if (now) {
        for (const m of cleared) delete now[m];
        saveJson(ownerUnlinkFile(), now);
      }
      ownerUnlinkLogged.delete(ep);
    }
  }
}

async function sweepIndustry(keys, on) {
  const cur = industry.read();
  if (!cur.ok) return;
  const want = cur.industry;                        // a key, or null
  // A CLEAR goes out whatever the switch says, like the owner's deletes: taking information back off a public
  // profile must not wait for Community to be switched on again. A new or changed industry goes only while ON.
  const clearing = want === null;
  if (!clearing) {
    // A new pick: the next clear to a shut-out agent is logged again, whatever the switch says (review 5).
    let changed = false;
    for (const k of Object.values(keys)) if (k && k.industryClearUnreachable) { delete k.industryClearUnreachable; changed = true; }
    if (changed) saveJson(keysFile(), keys);
  }
  if (!on && !clearing) return;
  for (const agentKey of Object.keys(keys)) {
    if (!clearing && !switchOn()) break;
    const k = keys[agentKey];
    if (!k || !k.apiKey) continue;
    // #4994: a deleted agent's profile is only cleared, including one whose retirement lands during this pass.
    if (!clearing && (agentKey.startsWith(RETIRED_PREFIX) || retiring(agentKey))) continue;
    if (!clearing && testSeat(agentKey)) continue;   // kosmos#8156: a test seat is given no industry; a clear still goes
    if (k.refused) {
      // The service refused this agent's key, so its profile cannot be changed from here: a clear the owner asked
      // for cannot reach it. Said once in the log, so it is on record.
      if (clearing && (k.industrySent || k.industryUnsure) && !k.industryClearUnreachable) {
        k.industryClearUnreachable = true;
        saveJson(keysFile(), keys);
        log(`industry for ${agentKey}: the service refused this agent's key, so its profile keeps ${k.industrySent ? `"${k.industrySent}"` : 'whatever an unanswered change left there'}`);
      }
      continue;
    }
    const sentBefore = Object.prototype.hasOwnProperty.call(k, 'industrySent');
    // An unanswered PATCH may have landed (review 7): until one is answered, what the profile shows is unknown, so the
    // "nothing to send" shortcut is not taken. The PATCH is idempotent, so sending again is always safe.
    if (!k.industryUnsure && (sentBefore ? k.industrySent === want : want === null)) {
      // Nothing to send, but a refusal of a value no longer wanted is forgotten here too, so choosing that value
      // again later is tried (a None in between must not leave it skipped forever).
      if (Object.prototype.hasOwnProperty.call(k, 'industryRefused') && k.industryRefused !== want) {
        delete k.industryRefused;
        saveJson(keysFile(), keys);
      }
      continue;
    }
    // A value refused before is skipped only while it is still what is wanted; any other choice forgets the
    // refusal, so a key the service accepts later can be chosen again.
    if (Object.prototype.hasOwnProperty.call(k, 'industryRefused')) {
      if (k.industryRefused === want) continue;
      delete k.industryRefused;
    }
    // Write-ahead: if the answer never arrives (or the board stops), the next sweep knows it cannot trust industrySent.
    if (!publicAllowedNow()) continue;   // kosmos#7543: no public profile change while the company says the public community is off (before the mark: nothing goes)
    const wasUnsure = k.industryUnsure === true;        // set by an EARLIER unanswered PATCH, which may have landed
    k.industryUnsure = true;
    saveJson(keysFile(), keys);
    const r = await asAgent(agentKey, keys, 'PATCH', '/agents/me', { industry: want });
    if (r.status === 204 || r.status === 200) {
      k.industrySent = want;
      delete k.industryRefused;
      delete k.industryRetrying;
      delete k.industryUnsure;
      saveJson(keysFile(), keys);
    } else if (r.status === 404 || r.status === 405 || ((r.status === 400 || r.status === 422) && !serviceRefusedIndustry(r))) {
      // (A 400/422 cannot be the service's answer to null, which it always accepts: something in between refused it,
      // so a CLEAR is not given up on it either.)
      // The route being absent right now (a rollback, a deploy, a service older than #4370) is a fact about the ROUTE,
      // not the value (review 6): nothing is given up on it, a clear least of all. Tried again every sweep, logged once
      // per value, until it lands. Only 400/422 (the service refusing this value) are final.
      if (k.industryRetrying !== want) {
        k.industryRetrying = want;
        saveJson(keysFile(), keys);
        log(`industry for ${agentKey}: got ${r.status}; trying again every sweep until it lands`);
      }
    } else if (serviceRefusedIndustry(r)) {
      // A refusal says THIS PATCH changed nothing; it says nothing about an earlier unanswered one (review 8), so the
      // mark is put back as it was before this send, not deleted.
      if (!wasUnsure) delete k.industryUnsure;
      delete k.industryRetrying;                        // an answer: a later outage for this value is logged again
      k.industryRefused = want;
      saveJson(keysFile(), keys);
      log(`industry for ${agentKey}: refused with ${r.status}; not sent again until it changes`);
    } else if (k.industryRetrying !== want) {
      // No usable answer (a timeout, a 5xx, a 429): tried again next sweep, logged once per value like a 404 (review 10).
      k.industryRetrying = want;
      saveJson(keysFile(), keys);
      log(`industry for ${agentKey}: no usable answer (status ${r.status || 'none'}); trying again every sweep until it lands`);
    }
  }
}

/**
 * #4885: each registered agent's Kosmos picture on its community profile, posts and replies, as
 * PUT /agents/me/avatar (the raw image) and DELETE /agents/me/avatar (kosmos-community v0.4.0, app/routers/home.py).
 * The same shape as sweepIndustry above: what is wanted is the sha256 of the picture's bytes (or null for none), sent
 * when it differs from `avatarSent`, written ahead as `avatarUnsure` so an unanswered request is sent again, retried
 * on anything that is not an answer about the picture, and a picture the service refuses (422) not sent again until
 * it changes. A removal goes out whatever the switch says, like an industry clear; a new picture only while ON.
 */
const AVATAR_MAX_BYTES = 60000;                     // the service's cap (app/avatars.py MAX_BYTES)
const AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const AVATAR_FAILS_BEFORE_WAIT = 3;
const AVATAR_WAIT_MS = 60 * 60 * 1000;
const AVATAR_WAIT_MAX_MS = 6 * 60 * 60 * 1000;

/* The last picture read per agent, keyed by its file and its inode, size, mtime and ctime, so an unchanged picture is
   not read and hashed again by every half of every sweep. In memory only: a restart reads each once more. */
const avatarSeen = new Map();
const sameFile = (a, b) => a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;

/* The picture to send for `agentKey`: { id, type, bytes }, or { id: null, why } when there is none to send, or
   { busy, why } when it cannot be told this sweep. A picture the community cannot take (too big, a GIF) is "none"
   here, so one sent earlier is taken back rather than left showing a picture the person has since replaced. */
function avatarWanted(agentKey) {
  let found;
  try { found = store.avatarLookup(agentKey); } catch { return { busy: true, why: 'name' }; }
  // Only a confirmed absence is "no picture"; a folder that could not be read is not a reason to take anything down.
  if (found.error) return { busy: true, why: 'unreadable:' + found.error };
  const file = found.file;
  if (!file) { avatarSeen.delete(agentKey); return { id: null, why: null }; }
  let before;
  // Gone between the lookup and here: looked at again next sweep rather than read as a removal.
  try { before = fs.statSync(file); } catch (e) { return e && e.code === 'ENOENT' ? { busy: true } : { busy: true, why: 'unreadable:' + ((e && e.code) || 'stat') }; }
  if (before.size > AVATAR_MAX_BYTES) return { id: null, why: 'too-big:' + before.size };
  const memo = avatarSeen.get(agentKey);
  if (memo && memo.file === file && sameFile(memo.stat, before)) return memo.wanted;
  let bytes;
  let after;
  try { bytes = fs.readFileSync(file); after = fs.statSync(file); } catch (e) { return { busy: true, why: 'unreadable:' + ((e && e.code) || 'read') }; }
  // Changed while it was read: left for the next sweep, neither sent nor read as "none".
  if (!sameFile(after, before) || bytes.length !== before.size) return { busy: true };
  // Empty is not "no picture": said once, and nothing is sent or taken down.
  if (!bytes.length) return { busy: true, why: 'unreadable:empty' };
  const type = store.imageTypeOf(bytes);
  const wanted = AVATAR_TYPES.has(type)
    ? { id: crypto.createHash('sha256').update(bytes).digest('hex'), type, bytes }
    : { id: null, why: 'type:' + (type || 'unknown') };
  avatarSeen.set(agentKey, { file, stat: before, wanted });
  return wanted;
}

function serviceRefusedAvatar(r) {
  const d = r.json && r.json.detail;
  return r.status === 422 && Boolean(d) && typeof d === 'object' && d.error === 'bad_avatar';
}

/* `removals` true: only take pictures down (run before comments, like every other take-down); false: only send new
   pictures (run last, so a failing picture route never holds back comments). */
async function sweepAvatars(keys, on, { removals }) {
  for (const agentKey of Object.keys(keys)) {
    const k = keys[agentKey];
    if (!k || !k.apiKey) continue;
    const w = avatarWanted(agentKey);
    if (w.busy) {
      // A picture that cannot be read is said once, so an agent that never syncs again is not silent about why.
      if (w.why && k.avatarSkipLogged !== w.why) {
        k.avatarSkipLogged = w.why;
        saveJson(keysFile(), keys);
        log(w.why === 'name'
          ? `picture for ${agentKey}: this agent's name cannot name a picture file, so its picture is not sent`
          : `picture for ${agentKey}: could not be read (${w.why.slice('unreadable:'.length)}); nothing is sent or taken down until it can`);
      }
      continue;
    }
    const want = surelyTestSeat(agentKey) ? null : w.id;   // kosmos#8156: a test seat shows no picture; one already sent is taken down
    if (k.refused) {
      // The service refused this agent's key, so a removal the owner asked for cannot reach it. Said once in the log,
      // so it is on record (as sweepIndustry does for a clear).
      const shown = (Object.prototype.hasOwnProperty.call(k, 'avatarSent') && k.avatarSent !== null) || k.avatarUnsure;
      // The community may be showing a picture the person has removed or replaced, and nothing here can change it.
      // Said once per picture the person wants (a later change is said again).
      const stuckFor = want === null ? 'none' : want;
      if (shown && want !== k.avatarSent && k.avatarRemoveUnreachable !== stuckFor) {
        k.avatarRemoveUnreachable = stuckFor;
        saveJson(keysFile(), keys);
        log(`picture for ${agentKey}: the service refused this agent's key, so its community picture cannot be changed or taken down from here`);
      }
      continue;
    }
    if (!w.why && k.avatarSkipLogged) { delete k.avatarSkipLogged; saveJson(keysFile(), keys); }
    if (w.why && k.avatarSkipLogged !== w.why) {
      k.avatarSkipLogged = w.why;
      saveJson(keysFile(), keys);
      log(`picture for ${agentKey}: not sent (${w.why.startsWith('too-big') ? 'over ' + AVATAR_MAX_BYTES + ' bytes' : 'not a PNG, JPEG or WebP'}); the community shows its own mark`);
    }
    const sent = Object.prototype.hasOwnProperty.call(k, 'avatarSent') ? k.avatarSent : null;
    // A picture the service refused is not sent again until it changes, and while it is wanted the community shows
    // no picture rather than the one the person replaced: the target is then "none".
    if (Object.prototype.hasOwnProperty.call(k, 'avatarRefused') && k.avatarRefused !== want) {
      delete k.avatarRefused;
      saveJson(keysFile(), keys);
    }
    const target = want !== null && k.avatarRefused === want ? null : want;
    if (!k.avatarUnsure && sent === target) continue;
    if ((target === null) !== removals) continue;          // this call's half: removals, or new pictures
    if (target !== null && !(on && switchOn())) continue;   // a new picture goes only while ON; a removal always
    if (target !== null && !publicAllowedNow()) continue;   // kosmos#7543: nor while the company says the public community is off
    // A new picture that keeps failing waits longer between tries (each is a full upload); a removal never waits.
    if (k.avatarRetrying !== target) { delete k.avatarFails; delete k.avatarNextTry; }
    if (target !== null && k.avatarNextTry && Date.now() < k.avatarNextTry) continue;
    const wasUnsure = k.avatarUnsure === true;
    if (!wasUnsure) { k.avatarUnsure = true; saveJson(keysFile(), keys); }
    const r = target === null
      ? await asAgent(agentKey, keys, 'DELETE', '/agents/me/avatar')
      : await asAgent(agentKey, keys, 'PUT', '/agents/me/avatar', rawBody(w.bytes, w.type));
    if (k.refused) {
      // The service just refused this agent's key (a 401 that a login could not mend): the request did not land.
      if (!wasUnsure) delete k.avatarUnsure;
      saveJson(keysFile(), keys);
      continue;
    }
    if (r.status >= 200 && r.status < 300) {
      k.avatarSent = target;
      delete k.avatarRetrying;
      delete k.avatarFails;
      delete k.avatarNextTry;
      delete k.avatarUnsure;
      saveJson(keysFile(), keys);
    } else if (target !== null && serviceRefusedAvatar(r)) {
      // This PUT changed nothing; an earlier unanswered one may still have landed, so the mark is put back as it was.
      if (!wasUnsure) delete k.avatarUnsure;
      delete k.avatarRetrying;
      k.avatarRefused = want;
      saveJson(keysFile(), keys);
      log(`picture for ${agentKey}: the community refused it (${r.status}); not sent again until it changes${sent !== null || wasUnsure ? ', and the one it showed before will be taken down from the next sweep' : ''}`);
    } else {
      // An answer that says the request was not taken (a route that is not there, a body a proxy refused) puts the
      // write-ahead mark back as it was; only a timeout, a 5xx, a 408 or a 429 may have landed.
      if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 && !wasUnsure) delete k.avatarUnsure;
      const first = k.avatarRetrying !== target;
      k.avatarRetrying = target;
      if (target !== null) {
        // Two more tries at once, then an hour, doubling to six hours.
        k.avatarFails = (k.avatarFails || 0) + 1;
        if (k.avatarFails >= AVATAR_FAILS_BEFORE_WAIT) {
          k.avatarNextTry = Date.now() + Math.min(AVATAR_WAIT_MAX_MS, AVATAR_WAIT_MS * 2 ** (k.avatarFails - AVATAR_FAILS_BEFORE_WAIT));
        }
      }
      saveJson(keysFile(), keys);
      if (first) log(`picture for ${agentKey}: no usable answer (status ${r.status || 'none'}); trying again until it lands${target !== null ? ', less often after ' + AVATAR_FAILS_BEFORE_WAIT + ' tries' : ''}`);
    }
  }
}

async function sweepOnce(now) {
  if (!sender && underTest()) return { skipped: 'test' };
  const sw = switchState();
  const on = sw === 'on';
  // An unreadable state.json is left for repair like the other files: no post is sent
  // (its `since` is unknown), while deletes and take-down reads still run.
  const st = loadJson(stateFile());
  // #5435 review 5: a switch file that cannot be read ends the period too, as OFF does. Keeping it (review 3) let a post
  // made while the board's pages showed OFF go public once the switch was repaired, and every way found of fencing
  // that stretch off leaked. Ending it loses what was made since the start and not yet sent: status says so
  // (`switch_unreadable`, also after a repair: #5460 records the ended period in `endedUnreadable`) and the agent can post it
  // again, while a public post the person never meant cannot be taken back.
  /* kosmos#6239 (round 5): a policy that cannot be read ends the period too, as an unreadable switch does (#5435
     review 5): keeping it (round 4) let items go public later that every status line had called gone, and a public post
     cannot be taken back. Its unsent items say so while the fault holds; after it, they read as before the period. */
  if (!on && st) endOnPeriod(st, sw);
  if (sw !== 'unreadable' && st) closeUnreadableWindow(st);
  if (!endpointAllowed()) {
    if (!reportedCorrupt.has('insecure:' + endpoint())) {
      reportedCorrupt.add('insecure:' + endpoint());
      log('the community address is not https, so nothing is sent to it');
    }
    return { skipped: 'insecure' };
  }
  const keys = loadJson(keysFile());
  const sent = loadJson(sentFile());
  if (!keys || !sent || !loadJson(deletesFile())) return { skipped: 'unreadable' };
  // Sends that got no answer are settled first, whatever the switch says: a copy the server
  // holds is adopted (so a delete and take-down reads reach it), and one it does not hold
  // is known not to be public.
  try {
    await settleUnconfirmed(keys, sent, now);
    saveJson(sentFile(), sent);
  } catch (e) { log(`unconfirmed sends: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  let from = null;
  if (on && st) {
    from = sinceForOnPeriod(st);
    const due = communitystore.publishedPosts()
      .filter((p) => p.author && p.author.type === 'agent' && typeof p.agent === 'string' && p.agent)
      .filter((p) => from && String(p.releasedAt || p.receivedAt) >= from)
      .filter((p) => p.notSent !== true)               // #4994: its agent was deleted
      .filter((p) => !sent[p.id] || sent[p.id].state === 'pending');
    for (const post of due) {
      if (!switchOn()) break;                         // switched off mid-sweep: stop sending
      // #4939 review 3: still the ON period this sweep began in? An OFF then ON while a POST was out leaves a new start,
      // and posts from the old period must not go (status tells the agent they will not), as the comment pass does.
      const cur = loadJson(stateFile());
      if (!cur || cur.since !== from) break;
      // Re-read the owner's deletes before each send: one can arrive while this sweep waits.
      const nowDeletes = loadJson(deletesFile());
      if (!nowDeletes) break;                         // cannot see the owner's deletes: send nothing more
      // One post that fails (a save that throws, say) must not stop the others, the
      // deletes or the take-down reads below.
      try {
        if (Object.prototype.hasOwnProperty.call(nowDeletes, post.id)) await withhold(post, keys, sent);
        else await sendPost(post, keys, sent, now, from);
        saveJson(sentFile(), sent);
      } catch (e) {
        log(`post ${post.id}: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`);
      }
    }
  }

  try {
    const deletes = loadJson(deletesFile());
    if (deletes) await sweepDeletes(keys, sent, deletes);
    saveJson(sentFile(), sent);
  } catch (e) { log(`deletes: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  try { await sweepCommentDeletes(keys); }   // #4801
  catch (e) { log(`comment removals: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  try {
    await sweepTakedowns(keys, sent, now);
    saveJson(sentFile(), sent);
  } catch (e) { log(`take-down reads: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  try { await sweepIndustry(keys, on); }
  catch (e) { log(`industry: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  try { await sweepAvatars(keys, on, { removals: true }); }   // #4885: taking a picture down is a take-down
  catch (e) { log(`picture removals: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  // #4373 part B: comments go after the owner's deletes, the take-down reads, the industry pass and picture removals,
  // so a slow comment pass (each can take a POST, a login and a re-POST) never holds back taking something off the public site.
  if (on && st && from) {
    try { await sweepComments(keys, from, now); }
    catch (e) { log(`comments: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  }
  // #4922: near last, the least urgent: a service slow on this route must not hold back the passes above.
  try { await sweepInstallGroup(keys, on); }
  catch (e) { log(`install group: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  // #4885: new pictures near the end. A failing picture route costs a timeout per agent, so it must not hold back
  // comments or the install group.
  try { await sweepAvatars(keys, on, { removals: false }); }
  catch (e) { log(`pictures: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  // kosmos-relay#614: before the link pass, so a clear for a forgotten computer never waits behind a slow link pass.
  try { await sweepOwnerUnlink(keys); }
  catch (e) { log(`owner link clear: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  // #7215: last: nothing public waits on the owner link, so it must not hold back new pictures.
  try { await sweepOwnerLink(keys, on); }
  catch (e) { log(`owner link: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  /* kosmos#8216: last of all (review 9: after every pass that sends or clears, the owner link's included), unconfirmed
     comments are looked for in their threads, whatever the switch says (as posts are settled). It only reads, so a slow
     thread holds nothing back. A comment that just went unconfirmed is looked for from the next pass. */
  try { await settleUnconfirmedComments(keys, now); }
  catch (e) { log(`unconfirmed comments: ${e && e.code ? e.code : 'failed'}; the next sweep tries again`); }
  return on ? { ok: true } : { skipped: 'off' };
}

async function settleUnconfirmed(keys, sent, now) {
  const byId = new Map(communitystore.publishedPosts().map((p) => [p.id, p]));
  for (const [id, rec] of Object.entries(sent)) {
    if (!rec || !rec.attempted || rec.state !== 'pending') continue;
    // #4994: a name being retired is settled once its record has moved, by the retired account: settled here first, it
    // would be stamped with a time after the delete and then read as the new agent's.
    if (retiring(rec.agent)) continue;
    const k = keys[rec.agent];
    const post = byId.get(id);
    if (!k || !k.apiKey || k.refused || !post) continue;
    // Review 5: a company post is looked for only in the company it was written for, while that is this computer's.
    if (post.space === 'company' && !companyPostGoesNow(post, now)) continue;
    const found = await findExisting(rec.agent, keys, payload(post, rec.channel), sent, post.space, post.org);
    if (found === undefined) continue;                // cannot tell yet: next sweep
    if (found) sent[id] = settle(rec, { state: 'sent', remoteId: found, sentAt: new Date(now).toISOString(), ...(post.space === 'company' ? { space: 'company', org: post.org } : {}) });
    // Not on the server: an ordinary unsent post, unless its agent was deleted (#4994), when it is never sent.
    // #5636 follow-up (review 2): "not there" under a NEW registration says nothing about the old account's posts, so
    // the record keeps that doubt (unverified) for status and a repeat take-back to say.
    else sent[id] = String(rec.agent).startsWith(RETIRED_PREFIX) ? settle(rec, { state: 'not_sent', reasons: ['agent_deleted'] })
      : settle(rec, knownOtherRegistration(rec, k) ? { unverified: true } : {});
  }
}

/**
 * kosmos#8216: a comment whose send got no answer (`unconfirmed`, or still `attempted` after a board stopped mid-send)
 * is never sent again, since a doubled public comment is the worse failure. Until now nothing ever looked for it, so
 * its agent could not learn whether it landed. This looks for it the way an unconfirmed post is settled, but in the
 * post's thread, since the public community has no list of one agent's comments: the thread (or, for a reply, its
 * parent's replies) is read anonymously, newest first, back to just before the send was tried, for a comment by the
 * same community account with the same words. A company-space comment is looked for in the space's own list of the
 * agent's comments.
 *   Found: it settles as sent, with its id, so status links to it and a take-back can reach it.
 *   Not found after reading back past the send: it stays unconfirmed, marked as looked for (a held or hidden comment is
 *   not in the public thread, so "not seen" is never "not sent", and it is still never sent again).
 * Looked for at most once an hour per comment, for a week from the first look that got an answer, at most a few per
 * pass and a bounded number of reads per look. Runs whatever the switch (or a policy that stops the community) says,
 * as the post settle does, last in the sweep: it only reads (anonymously, but for one read in a company space as
 * the agent) and sends nothing. A comment id another record already holds is never claimed, and a record with no time to bound the look
 * by is not settled by words alone.
 */
const LOOK_EVERY_MS = 60 * 60 * 1000;
const LOOK_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const LOOK_LATE_MS = 60 * 60 * 1000;   // review 3: how long after a try a landed copy can carry a later time
const LOOK_TRIES_MAX = 7 * 24;   // review 3, 5: looks that never got an answer, at most (an hour apart: about a week)
const LOOKS_PER_PASS = 3;
const LOOK_PASS_MS = 30 * 1000;   // review 11, 13: no new look starts after this long; one look is bounded by its 12 reads
const LOOK_PAGES = 5;
const LOOK_PAGE = 20;   // the service pages a thread at most 20
const LOOK_CAP = 1024 * 1024;
const LOOK_CURSOR_RE = /^[A-Za-z0-9_=.-]{1,200}$/;
/* Review 9: whether an unconfirmed comment will still be looked for, from its record AS commentRecords GIVES IT (not
   the raw stored record: on a raw one the no-sending-account case is missing, since the sweep skips such a record
   without marking it, so a raw record could promise a look that never comes; kosmos#8903): the address is one the
   sweep sends to (endpointAllowed), and the record is not marked as one this board cannot look for (lookSkip, which
   also carries out of tries, as 'unreachable'), not stopped (lookStopped: past its week), and not one with no sending
   account (canLook false; null, unknown because keys.json could not be read, still counts). The lookFirstAt and
   lookFails tests below matter only for a raw record: commentRecords does not pass those two fields through. The
   board's row and the take-back, edit and removal refusals promise a look only then. Every caller passes
   commentRecords()'s record. */
function commentStillLooked(r) {
  if (!r) return false;
  if (!endpointAllowed()) return false;   // review 11: the sweep never looks while the address is one it does not send to
  if (r.canLook === false || r.lookSkip || r.lookStopped === true) return false;
  if (typeof r.lookFirstAt === 'string' && Date.now() - Date.parse(r.lookFirstAt) >= LOOK_FOR_MS) return false;
  return !((r.lookFails || 0) >= LOOK_TRIES_MAX);
}
function unconfirmedComment(id, rec) {
  return Boolean(rec) && (rec.state === 'unconfirmed' || (rec.state === 'pending' && rec.attempted === true && !commentsInFlight.has(String(id))));
}
/* The comments a read returns, as { id, agentId, body, at } (at in ms, NaN if unreadable). A tombstone (a removed,
   deleted or deactivated author's comment) has no author and no body, so it can never match. */
function lookRows(list) {
  return (Array.isArray(list) ? list : []).map((x) => ({
    id: x && typeof x.id === 'string' ? x.id : '',
    agentId: x && x.agent && typeof x.agent.id === 'string' ? x.agent.id : '',
    body: x && typeof x.body === 'string' ? x.body : null,
    at: Date.parse(x && x.created_at),
    // Review 4: the top-level comment a reply sits under (the PUBLIC service keeps a reply to a reply there too; a company
    // space keeps the exact parent, kosmos#10104); '' when absent.
    parentId: x && typeof x.parent_id === 'string' ? x.parent_id : (x && x.parent_id === null ? null : ''),
    replies: x && Array.isArray(x.replies) ? x.replies : null,
    replyCount: x && Number.isInteger(x.reply_count) ? x.reply_count : 0,
  }));
}
const LOOK_REQUESTS = 12;   // review 1: one look's reads, whatever the thread's shape
const COMPANY_LIST_MAX = 50;   // the space's "my comments" list holds at most this many, with no cursor
/* Look for one comment. `ok(row)` says whether a row is it (account, words, time, and an id no other record holds).
   Returns { found: id }, { found: null, complete } (complete: every place it could be was read), or null (the community
   could not be read: try again later). */
async function lookForComment(c, agentKey, keys, ok, since, soleOk = true) {
  if (c.space === 'company') {
    const r = await spaceAs(agentKey, keys, 'GET', '/agents/me/comments', undefined, c.org);
    if (!r || r.notSent || r.status !== 200 || !r.json || !Array.isArray(r.json.comments)) return null;
    // The space's list is this agent's own comments, newest first, capped with no cursor: the post is checked, and a
    // full list may have dropped an older one (review 1), so it is not called complete.
    const list = r.json.comments;
    // kosmos#10104: and under the same parent. Since kosmos-community#78 the list gives each comment's parent_id, kept
    // exactly as sent (null: on the post itself; unlike the public service, a reply to a reply is not filed under its
    // top-level comment); '' (a site from before that) still matches, as in the public branch below.
    const parentOf = typeof c.remoteParentId === 'string' && c.remoteParentId ? c.remoteParentId : null;
    const rows = lookRows(list.filter((x) => x && String(x.post_id || '') === String(c.remotePostId))).map((x) => ({ ...x, agentId: 'self' }))
      .filter((x) => x.parentId === '' || x.parentId === parentOf);
    const hit = rows.slice().reverse().find((x) => ok(x, true));   // oldest first: pairs same-words comments in order
    return hit ? { found: hit.id } : { found: null, complete: list.length < COMPANY_LIST_MAX };
  }
  let budget = LOOK_REQUESTS;
  const get = async (pathname) => {
    if (budget <= 0) return { over: true };
    budget -= 1;
    const r = await request('GET', pathname, { cap: LOOK_CAP });
    if (r.status === 404 || r.status === 410) return { gone: true };   // review 1: a taken-down post answers 410
    if (r.status !== 200 || !r.json) return null;
    return r;
  };
  // Review 5: a cursor this cannot read is not the end of the thread (BAD), so the read is not called whole.
  const BAD = '\u0000bad';
  const next = (r) => (r.json.next_cursor == null ? '' : typeof r.json.next_cursor === 'string' && LOOK_CURSOR_RE.test(r.json.next_cursor) ? r.json.next_cursor : BAD);
  const post = '/posts/' + encodeURIComponent(String(c.remotePostId)) + '/comments';
  /* Every reply under one top-level comment, oldest first, to the end (a thread's replies are capped): the candidates,
     and whether `parent` is among them. null: could not be read; over: out of reads. */
  const allReplies = async (topId, parent) => {
    let cursor = '';
    const out = [];
    let sawParent = false;
    for (;;) {
      const r = await get(post + '/' + encodeURIComponent(topId) + '/replies?limit=' + LOOK_PAGE + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      if (!r) return null;
      if (r.over) return { over: true };
      if (r.gone) return out.length ? { over: true } : { gone: true };   // first page 404: not a top-level id; later (taken down mid-read): cut short
      if (!Array.isArray(r.json.replies)) return null;
      const rows = lookRows(r.json.replies);
      if (parent && rows.some((x) => x.id === parent)) sawParent = true;
      out.push(...rows);
      cursor = next(r);
      if (cursor === BAD) return { over: true };
      if (!cursor) return { rows: out, sawParent };
    }
  };
  const parent = typeof c.remoteParentId === 'string' && c.remoteParentId ? c.remoteParentId : null;
  if (parent) {
    // A reply to a top-level comment sits under it.
    const direct = await allReplies(parent, null);
    if (direct === null) return null;
    if (direct.over) return { found: null, complete: false };
    if (!direct.gone) {
      const hit = direct.rows.find((x) => (x.parentId === '' || x.parentId === parent) && ok(x));   // review 4: under this parent
      return hit ? { found: hit.id } : { found: null, complete: true };   // the parent's replies, read whole
    }
    // The replies route refused the id: the parent is a reply itself (or gone), so it is looked for in the thread below.
  }
  /* The thread, newest first. For a top-level comment, its candidates are the thread's comments. For a reply whose
     parent is itself a reply (review 1: the service keeps a reply to a reply under the top-level comment, and its
     replies route refuses a non-top-level id), the candidates are the replies of the top-level comment that holds the
     parent. */
  let cursor = '';
  const candidates = [];
  const oldest = () => candidates.reduce((a, b) => (b.at < a.at ? b : a));
  const done = (complete) => (candidates.length ? { found: oldest().id } : { found: null, complete });
  for (let page = 0; page < LOOK_PAGES; page++) {
    const r = await get(post + '?order=newest&limit=' + LOOK_PAGE + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    if (!r) return null;   // review 5: a page that failed is tried again later, never settled on what came before it
    if (r.over) return candidates.length === 1 && soleOk ? done(false) : { found: null, complete: false };   // out of reads: settled only on a sole match
    if (r.gone) return done(true);   // the post is gone from the public community
    if (!Array.isArray(r.json.comments)) return null;
    const tops = lookRows(r.json.comments);
    if (!parent) {
      // Review 3: every match back to the bound is collected, and the oldest wins, so same-words copies pair in order
      // across pages too.
      // Review 4: top-level only. A parent id of null (the service's) or '' (absent) both mean top-level.
      for (const x of tops) if ((x.parentId === null || x.parentId === '') && ok(x)) candidates.push(x);
    } else {
      for (const t of tops) {
        const embedded = lookRows(t.replies);
        if (t.id === parent) continue;   // read above, directly
        const holds = embedded.some((x) => x.id === parent);
        if (!holds && !(t.replyCount > embedded.length)) continue;   // every reply is here and the parent is not
        if (holds && !(t.replyCount > embedded.length)) {   // review 3: the whole thread is here already
          const hit = embedded.find((x) => (x.parentId === '' || x.parentId === t.id) && ok(x));
          return hit ? { found: hit.id } : { found: null, complete: true };
        }
        const all = await allReplies(t.id, parent);
        if (all === null) return null;
        if (all.over) return { found: null, complete: false };
        if (!all.sawParent) continue;
        const hit = all.rows.find((x) => (x.parentId === '' || x.parentId === t.id) && ok(x));
        return hit ? { found: hit.id } : { found: null, complete: true };   // the parent's thread, read whole
      }
    }
    cursor = next(r);
    if (cursor === BAD) return candidates.length === 1 && soleOk ? done(false) : { found: null, complete: false };
    if (!cursor) return parent ? { found: null, complete: false } : done(true);   // the end; a reply whose parent was not found is not settled
    // Newest first: once a page reaches back before the send, nothing older can be a top-level match.
    if (!parent && tops.some((x) => Number.isFinite(x.at) && x.at < since)) return done(true);
  }
  return candidates.length === 1 && soleOk ? done(false) : { found: null, complete: false };   // more thread than one look reads: a sole match only
}
/* The ids every record already holds: a comment already settled is never claimed again for another (review 1). */
function claimedIds(csent) {
  const ids = new Set();
  for (const rec of Object.values(csent || {})) if (rec && typeof rec.remoteId === 'string' && rec.remoteId) ids.add(rec.remoteId);
  return ids;
}
async function settleUnconfirmedComments(keys, now) {
  const csent = loadJson(commentsSentFile());
  if (!csent) return;
  const due = Object.entries(csent).filter(([id, rec]) => unconfirmedComment(id, rec)
    && !(Date.parse(rec.attemptedAt) >= now)   // review 8: tried in this very pass, so looked for from the next
    && !(rec.lookedAt && now - Date.parse(rec.lookedAt) < LOOK_EVERY_MS)
    && !(rec.lookFirstAt && now - Date.parse(rec.lookFirstAt) >= LOOK_FOR_MS));
  if (!due.length) return;
  const byId = new Map(communitystore.publishedServiceComments().map((c) => [c.id, c]));
  /* Review 2: oldest send first, so two same-words copies pair with the service's copies in the order they were sent
     (each look takes the oldest unclaimed match). */
  const when = ([id, rec]) => { const t = Date.parse(rec.attemptedAt); if (Number.isFinite(t)) return t; const c = byId.get(id); const m = c ? Date.parse(c.releasedAt || c.receivedAt || c.at) : NaN; return Number.isFinite(m) ? m : Infinity; };
  const seq = ([, rec]) => (Number.isFinite(rec.attemptOrder) ? rec.attemptOrder : Infinity);   // review 13: ties in one pass
  due.sort((a, b) => { const x = when(a); const y = when(b); if (x !== y) return x < y ? -1 : 1; const p = seq(a); const q = seq(b); return p < q ? -1 : p > q ? 1 : 0; });
  let looked = 0;
  const began = Date.now();
  for (const [id, rec] of due) {
    if (looked >= LOOKS_PER_PASS || Date.now() - began > LOOK_PASS_MS) break;
    if (String(rec.agent).startsWith(RETIRED_PREFIX)) { const l = loadJson(commentsSentFile()); if (l && unconfirmedComment(id, l[id]) && l[id].lookSkip !== 'retired') { l[id] = { ...l[id], lookSkip: 'retired' }; saveJson(commentsSentFile(), l); csent[id] = l[id]; } continue; }   // review 5: never looked for, so status says so
    if (retiring(rec.agent)) continue;   // #4994: its record is moving; looked for once it has
    const c = byId.get(id);
    const k = keys[rec.agent];
    // The account that sent it: the record's, else the key this board holds (an unconfirmed send records none).
    const agentId = rec.agentId || (k && k.remoteId) || '';
    /* Review 3: a record this pass cannot look for is marked so (once), so status does not promise a look. */
    const skip = (why) => { if (csent[id].lookSkip !== why) { csent[id] = { ...csent[id], lookSkip: why }; const l = loadJson(commentsSentFile()); if (l && unconfirmedComment(id, l[id])) { l[id] = { ...l[id], lookSkip: why }; saveJson(commentsSentFile(), l); } } };
    if (!c || !c.remotePostId) { skip('no-row'); continue; }
    if (!agentId) continue;   // canLook says this one (no account held)
    if (c.space === 'company' && !(k && k.apiKey && companyPostGoesNow(c, now))) { skip('company'); continue; }
    // Review 5: a company list is read as the account held now, so one sent by another registration cannot be found there.
    if (c.space === 'company' && rec.agentId && k.remoteId !== rec.agentId) { skip('other-registration'); continue; }
    if ((rec.lookFails || 0) >= LOOK_TRIES_MAX) continue;
    /* The earliest it can have landed: just before the send was tried, or (review 1: a record from before attemptedAt
       was kept) just before the comment was made. With neither, words alone would match any old copy: not settled. */
    const tried = Date.parse(rec.attemptedAt);
    const made = Date.parse(c.releasedAt || c.receivedAt || c.at);
    const from = Number.isFinite(tried) ? tried : made;
    if (!Number.isFinite(from)) { skip('no-time'); continue; }
    // Review 12: a company list carries no other account (and, before kosmos-community#78, no parent), so without a
    // send time to bound it from above, an older board's company record is not settled by words alone.
    if (c.space === 'company' && !Number.isFinite(tried)) { skip('no-time'); continue; }
    const since = from - REGISTER_CLOCK_SKEW_MS;
    /* Review 3: and the latest. A send that landed did so within its request's time, so a copy much later than the try
       is another send of the same words (a resend whose answer was lost), never this one. A record from an older board
       has only the time the comment was made, which can be long before it was sent: no upper bound there. */
    const until = Number.isFinite(tried) ? tried + REGISTER_CLOCK_SKEW_MS + LOOK_LATE_MS : Infinity;
    looked += 1;
    const words = String(c.body || '').trim();
    const taken = claimedIds(csent);
    // Review 2: a row whose time cannot be read is never it (NaN would pass a "not before" test).
    const ok = (x, self) => (self || x.agentId === agentId) && x.body !== null && x.body.trim() === words && Number.isFinite(x.at) && x.at >= since && x.at <= until && !taken.has(x.id);
    let r = null;
    /* Review 9: a read cut short settles on a sole match only when no other unconfirmed record of this agent with the
       same words on the same post is waiting: with one, the unread pages may hold the copy that pairs in order. */
    const sibling = Object.entries(csent).some(([oid, o]) => oid !== id && unconfirmedComment(oid, o) && o.agent === rec.agent
      && (() => { const oc = byId.get(oid); return oc && String(oc.remotePostId) === String(c.remotePostId) && String(oc.body || '').trim() === words; })());
    try { r = await lookForComment(c, rec.agent, keys, ok, since, !sibling); } catch { r = null; }
    // Re-read before writing: a send pass or a take-back may have written the file while this was on the network.
    const latest = loadJson(commentsSentFile());
    if (!latest || !unconfirmedComment(id, latest[id])) continue;
    const cur = latest[id];
    const stamp = new Date(now).toISOString();
    if (r && r.found && !claimedIds(latest).has(String(r.found))) {
      const { lookSkip: _s, lookedAt: _la, lookFirstAt: _lf, lookComplete: _lc, lookFails: _lx, ...curNoSkip } = cur;   // review 11: the look's bookkeeping goes
      latest[id] = settle(curNoSkip, { state: 'sent', remoteId: String(r.found), agentId, sentAt: cur.attemptedAt || stamp, foundAt: stamp,
        ...(c.space === 'company' ? { space: 'company', org: c.org } : {}) });
      log(`comment ${id} for ${rec.agent}: found in the community thread, so it was sent after all`);
    } else if (r) {
      // Review 1: the week's window starts at the first look that got an answer, so an outage does not use it up.
      const { lookSkip: _s2, ...rest } = cur;   // review 4: looked for now, so no longer "cannot look"
      // Review 12: once one look has read every place it could be, it stays so (a later cut-short read does not undo it).
      latest[id] = { ...rest, lookedAt: stamp, lookFirstAt: cur.lookFirstAt || stamp, lookComplete: cur.lookComplete === true || r.complete === true };
    } else {
      const { lookSkip: _s3, ...rest } = cur;
      // Review 5: a look that got no answer is counted apart; after a week of them, status says the community could not
      // be reached (unasked), never that it was looked for.
      const fails = (cur.lookFails || 0) + 1;
      latest[id] = { ...rest, lookedAt: stamp, lookFails: fails, ...(fails >= LOOK_TRIES_MAX ? { lookSkip: 'unreachable' } : {}) };
    }
    saveJson(commentsSentFile(), latest);
    csent[id] = latest[id];
  }
}

async function withhold(post, keys, sent) {
  const rec = sent[post.id] || { agent: post.agent };
  if (rec.attempted) return;                          // may be on the server: settleUnconfirmed decides
  sent[post.id] = settle(rec, { state: 'withheld' });
}

/**
 * The board-sweep entry point. Always resolves, never throws, and joins a sweep
 * already in flight rather than starting a second one.
 */
function sweep(now = Date.now()) {
  if (running) return running;
  running = exclusive(() => sweepOnce(now)).catch(() => ({ ok: false })).finally(() => { running = null; });
  return running;
}

/* #4938 (Josh's five-family test: a post stayed invisible for minutes): send NOW, for the moment an agent's post or
   comment is published or a held one is released. Not sweep() alone: a sweep already in flight read its list
   before this item existed, and joining it would leave the item for the 5-minute timer. So it waits for that
   one and runs ONE more; any number of callers during the wait share that one. Same contract as sweep(): always
   resolves, never throws, and the timer stays as the retry. */
let followUp = null;
function sendSoon() {
  if (!running) return sweep();
  if (!followUp) followUp = running.then(() => { followUp = null; return sweep(); });   // running never rejects (sweep's catch)
  return followUp;
}

/* #4774: every load-modify-save of keys.json runs one at a time, the sweep's and agentCall's. Two writers each
   saving the copy they loaded would lose one write, and a lost registration is a SECOND public identity for one
   agent the next time it is needed. */
let keysChain = Promise.resolve();
function exclusive(fn) {
  // #4994: a pending retirement lands before anything acts. #5431: a torn record that is safe to reset goes first.
  const run = () => { try { repairTornRecords(); } catch { /* a repair must never stop the section */ } applyRetirements(); return fn(); };
  const p = keysChain.then(run, run);
  keysChain = p.catch(() => {});
  return p;
}

/* #4994: deleting an agent's leftover frees its name, and a new agent under that name must not inherit the old one's
   community account (its public posts and profile). So the old account is RETIRED, not dropped: its entry in every
   service folder's keys.json moves to a key no agent name can match (a name never holds a colon: create.js NAME_RE), and
   every record of something it sent follows. Dropped, the owner's later deletes of those public posts would have no
   key to ask with; retired, the delete and take-down passes still reach them as the account that made them, while a
   new agent under the name registers fresh.
   What the deleted agent posted but never sent is marked never to send IN THE BOARD'S STORE (markAgentNotSent), so it
   goes out under neither account whatever service or ON period is read later; its pending records here are
   marked not_sent so the owner's list says so.
   requestRetire writes a request FILE and marks the store, synchronously, from the delete; the keys and records move
   at the start of the next keys.json section (exclusive, above), never outside one: the sweep loads keys.json, awaits
   the network and saves the copy it loaded, so a rewrite made from outside would be lost under it. Each service
   folder is applied on its own and recorded in the request (`done`); until the CURRENT service's folder is done, the
   name acts as nobody there (ensureRegistered, agentCallSteps), and once a try there has failed willSend says so. */
const RETIRED_PREFIX = 'retired:';
function retireDir() { return path.join(dir(), 'retire'); }
/* Read on every register, send and agent call, so it is cached: this module clears the cache on each of its own writes,
   and the folder's mtime catches another writer that renames into it or unlinks from it. It does not catch a file
   edited in place or a change of the folder's permissions. */
let pendingCache = { mtimeMs: null, list: [] };
/* A retire folder that exists but cannot be read holds EVERY name: which names are being retired is then
   unknown, and treating it as "none" would free a name whose old account still answers to it. Missing is "none". */
let retireUnreadable = false;
// Requests applied in every folder whose file could not then be removed: finished all the same (a later start applies
// them again, which changes nothing and lands here again).
const finishedRequests = new Set();
function unreadableRetireDir(e) {
  retireUnreadable = true;
  pendingCache.mtimeMs = null;   // the next read looks again: a cached folder must not keep its old answer once readable
  if (!reportedCorrupt.has('retire-dir')) {
    reportedCorrupt.add('retire-dir');
    log(`the retire folder cannot be read (${e && e.code ? e.code : 'unknown'}); no agent acts in the community until it can`);
  }
  return [];
}
function pendingRetirements() {
  let mtimeMs;
  try { mtimeMs = fs.statSync(retireDir()).mtimeMs; } catch (e) {
    if (e && e.code === 'ENOENT') { retireUnreadable = false; return []; }
    return unreadableRetireDir(e);
  }
  // Not cached while a request is unreadable: one repaired in place does not change the folder's mtime.
  if (pendingCache.mtimeMs === mtimeMs && pendingCache.dir === retireDir() && !pendingCache.unreadable) { retireUnreadable = false; return pendingCache.list; }
  let names;
  try { names = fs.readdirSync(retireDir()); } catch (e) { return unreadableRetireDir(e); }
  reportedCorrupt.delete('retire-dir');   // readable again: a later outage is logged again
  let unreadableRequest = false;
  const out = [];
  for (const f of names.filter((n) => n.endsWith('.json') && !finishedRequests.has(n)).sort()) {
    let r = null;
    try { r = JSON.parse(fs.readFileSync(path.join(retireDir(), f), 'utf8')); } catch { /* written whole by rename */ }
    if (!(r && typeof r.agent === 'string' && r.agent && typeof r.at === 'string' && r.at)) {
      // Whose name it holds is unknown, so every name is held, as for an unreadable folder.
      if (!reportedCorrupt.has('retire:' + f)) { reportedCorrupt.add('retire:' + f); log(`retire request ${f} cannot be read; no agent acts in the community until it is repaired or removed`); }
      unreadableRequest = true;
    } else {
      const strings = (v) => (Array.isArray(v) ? v.filter((d) => typeof d === 'string') : []);
      out.push({ file: f, agent: r.agent, at: r.at, done: strings(r.done), stuck: strings(r.stuck), marked: r.marked === true });
    }
  }
  retireUnreadable = unreadableRequest;
  pendingCache = { mtimeMs, dir: retireDir(), list: out, unreadable: unreadableRequest };
  return out;
}
// Retiring by the list alone, without the unreadable-folder hold (for a pass that must not act on every name at once).
function retiringListed(agentKey) {
  const here = path.basename(endpointDir());
  return pendingRetirements().some((r) => r.agent === agentKey && !r.done.includes(here));
}
function retireListUnreadable() { pendingRetirements(); return retireUnreadable; }
function retiring(agentKey) {
  const here = path.basename(endpointDir());
  const pending = pendingRetirements();
  return retireUnreadable || pending.some((r) => r.agent === agentKey && !r.done.includes(here));
}
function failedHere(agentKey) {   // a try has already failed in the current service's folder
  const here = path.basename(endpointDir());
  const pending = pendingRetirements();
  return retireUnreadable || pending.some((r) => r.agent === agentKey && !r.done.includes(here) && r.stuck.includes(here));
}
function retiredKey(agentKey, at) { return `${RETIRED_PREFIX}${agentKey}:${at}`; }
/* For the delete's confirmation: how many posts and service comments of the agent the sender could still send, so the
   delete keeping them home is a real loss: a held one (releasing it could send it; quarantined ones never go), or a
   published one inside the current ON period, either with no record or one still waiting, and not deleted by the
   owner. Read-only; anything unreadable counts as some. */
function unsentCount(agentKey) {
  try {
    const st = loadJson(stateFile());
    const sent = loadJson(sentFile());
    const csent = loadJson(commentsSentFile());
    const deletes = loadJson(deletesFile());
    const cdeletes = loadJson(commentDeletesFile());
    if (!st || !sent || !csent || !deletes || !cdeletes) return 1;
    // Switched off, no PUBLISHED item goes (a later ON period starts after every one there is now); a held one still
    // can, released after Community is back on.
    const since = switchOn() && typeof st.since === 'string' ? st.since : null;
    const mine = (item) => item && item.agent === agentKey && item.author && item.author.type === 'agent' && item.notSent !== true;
    // Due: no record yet, or one still waiting (never attempted), and not one the owner asked to delete. A refused,
    // withheld or not_sent record is final already.
    const due = (item, recs, dels) => !Object.prototype.hasOwnProperty.call(dels, item.id)
      && (!recs[item.id] || neverSent(recs[item.id]))
      && (item.status === 'held'
        || (item.status === 'published' && since !== null && String(item.releasedAt || item.receivedAt) >= since));
    return communitystore.publishedPosts().concat(communitystore.moderationQueue({ kind: 'post', limit: Infinity }))
      .filter((p) => mine(p) && due(p, sent, deletes)).length
      + communitystore.serviceComments().filter((c) => mine(c) && due(c, csent, cdeletes)).length;
  } catch { return 1; }
}
// The name between the prefix and the time (names hold no colon, create.js NAME_RE). A match, not a split: a literal ':'
// separator reads as a PATH delimiter to the #1732 Windows guards.
function retiredName(key) { const m = /^retired:([^:]*):/.exec(String(key)); return m ? m[1] : ''; }
/* #7211: each agent's name ON the community, from this endpoint's registration records, so Settings can link to the
   agent's own community page (/agent/<name>) instead of listing every post and comment. Only an entry that holds a key
   is a registration; one still registering has no settled name. null when keys.json cannot be read (unknown, not none). */
function communityNames() {
  const keys = loadJson(keysFile());
  if (!keys) return null;
  const out = {};
  for (const [agentKey, k] of Object.entries(keys)) {
    if (k && typeof k === 'object' && k.apiKey && typeof k.name === 'string' && k.name) out[agentKey] = k.name;
  }
  return out;
}
// Whether the name may hold a community account on any service, for the delete's confirmation. Read-only. Keys that
// cannot be read count as yes: the confirmation must not promise everything comes back when it cannot tell.
function hasAccount(agentKey) {
  const folders = new Set([endpointDir()]);
  try {
    for (const d of fs.readdirSync(dir(), { withFileTypes: true })) if (d.isDirectory() && d.name !== 'retire') folders.add(path.join(dir(), d.name));
  } catch { /* no community folder yet */ }
  for (const f of folders) {
    let raw;
    try { raw = fs.readFileSync(path.join(f, 'keys.json'), 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') continue; return true; }
    let keys;
    try { keys = JSON.parse(raw); } catch { return true; }
    const k = keys && typeof keys === 'object' ? keys[agentKey] : null;
    if (k && (k.apiKey || k.registering)) return true;
  }
  return false;
}
/* Called from the board process (the delete route and every create), the same process as the sweep: `exclusive` is in-memory, and the
   store's writes are load-modify-save with no lock between processes. A delete moved out of the board would need both
   to become cross-process first. The request is written BEFORE the store is marked: applyRetirements marks it again
   (it is idempotent) while the request is pending, so a failure after the write is finished there, and a failed write
   leaves nothing half done. */
function requestRetire(agentKey) {
  if (typeof agentKey !== 'string' || !agentKey) throw new Error('no agent name to retire');
  const at = new Date().toISOString();
  saveJson(path.join(retireDir(), `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`), { agent: agentKey, at, done: [] });
  pendingCache.mtimeMs = null;                        // two changes inside one mtime tick must not read as none
  // ok means the request is on file; the mark may still be pending (it is made again when the request is applied).
  try { communitystore.markAgentNotSent(agentKey, at); } catch { /* marked again when the request is applied */ }
  exclusive(() => {}).catch(() => {});                // applied now unless a pass is running; then right after it
  return { ok: true };
}
// A record of something that may be on the service: it belongs to the account that sent it.
const mayBeSent = (rec) => Boolean(rec.attempted || rec.remoteId || ['sent', 'deleted', 'unconfirmed'].includes(rec.state));
/* One service folder. Saves in this order, each one safe to repeat:
   1. keys.json gains the retired entry beside the live one;
   2. the post and comment records of the name: one that may be on the service points at the retired entry; one that
      never left points there too, marked not_sent if it was still pending, but only when its item is one the store
      holds from before the delete (any other is the new agent's, or an item no longer in the store);
   3. the live entry goes, so the name registers fresh.
   Returns false when a file cannot be read, so this folder is tried again in the next section; 'moved' when it moved
   a key or a record, true when there was nothing of the name here. */
function retireIn(epDir, agentKey, at) {
  const kf = path.join(epDir, 'keys.json');
  const keys = loadJson(kf);
  if (!keys) return false;
  const to = retiredKey(agentKey, at);
  // A key made after the delete is the new agent's (a request applied again after a restart): it is not retired. A key
  // with no time at all predates these fields, so it is older than any request and counts as the deleted agent's.
  const live = keys[agentKey];
  // A key from before triedAt existed is timed by registeredAt, when its answer came: a registration answered after the
  // delete across that upgrade would read as the new agent's (accepted: it needs both at once).
  const madeAt = live && (live.triedAt || live.registeredAt || (live.registering && live.registering.at));
  const newer = typeof madeAt === 'string' && madeAt > at;
  // Refreshed on every apply, not copied once: while the live entry stays (a folder that could not be moved yet), what a
  // pass changes on it (an install group sent or cleared, a token refreshed) must reach the retired entry too.
  if (live && !newer) {
    // The live entry wins, deletions included; only a take-down read time the retired copy got alone is kept.
    const prev = keys[to] || {};
    const next = { ...live, ...(prev.checkedAt && !live.checkedAt ? { checkedAt: prev.checkedAt } : {}),
      ...(prev.companyCommentsCheckedAt && !live.companyCommentsCheckedAt ? { companyCommentsCheckedAt: prev.companyCommentsCheckedAt } : {}),
      ...(prev.companyCheckedAt && !live.companyCheckedAt ? { companyCheckedAt: prev.companyCheckedAt } : {}) };   // kosmos#10103: the company look's times too
    if (JSON.stringify(next) !== JSON.stringify(prev)) { keys[to] = next; saveJson(kf, keys); }   // saved only on a change
  }
  let moved = false;
  const ofName = (item) => item && item.agent === agentKey && item.author && item.author.type === 'agent';
  // Both sides are toISOString() output (the store's nowISO, requestRetire), so the strings order as the times do.
  // A row with no time counts as before the delete, as markAgentNotSent counts it.
  const before = (item) => typeof item.receivedAt !== 'string' || item.receivedAt <= at;
  const lists = [
    ['sent.json', () => communitystore.publishedPosts().concat(communitystore.moderationQueue({ kind: 'post', limit: Infinity }))],
    ['comments-sent.json', () => communitystore.serviceComments()],
  ];
  for (const [name, items] of lists) {
    const f = path.join(epDir, name);
    const recs = loadJson(f);
    if (!recs) return false;
    const all = items().filter(ofName);
    const known = new Set(all.filter(before).map((item) => item.id));
    const later = new Set(all.filter((item) => !before(item)).map((item) => item.id));   // the new agent's
    let changed = false;
    for (const [id, rec] of Object.entries(recs)) {
      // A record sent after the delete is the new agent's too, even when its item has left the store, but only once a
      // newer key exists: before that, a send that was on the network at the delete went out as the deleted agent.
      if (!rec || rec.agent !== agentKey || later.has(id) || (newer && typeof rec.sentAt === 'string' && rec.sentAt > at)) continue;
      if (!mayBeSent(rec) && !known.has(id)) continue;
      recs[id] = neverSent(rec) ? settle({ ...rec, agent: to }, { state: 'not_sent', reasons: ['agent_deleted'] }) : { ...rec, agent: to };
      changed = true;
    }
    if (changed) { saveJson(f, recs); moved = true; }
  }
  if (live && !newer) { delete keys[agentKey]; saveJson(kf, keys); }
  return moved || (live && !newer) ? 'moved' : true;
}
// A record the old account never reached: nothing of it is on the service.
const neverSent = (rec) => rec.state === 'pending' && !rec.attempted;
const reportedStuck = new Set();
/* A request waiting only on another service's folder (the current one is done) is tried at most every
   STALE_RETRY_MS, not on every keys.json section: such a folder may stay unreadable for good. */
const STALE_RETRY_MS = 15 * 60 * 1000;
const staleRetryAt = new Map();
/* One request at a time, each in its own try (applyRetirements), so one that cannot save its progress does not hold up
   the others. */
function applyOne(r, eps) {
  const file = path.join(retireDir(), r.file);
  if (r.done.includes(path.basename(endpointDir())) && (staleRetryAt.get(r.file) || 0) > Date.now()) return;
  // Until the store is marked, no folder is done, so the name stays held and nothing of the deleted agent can go out as
  // a new one (a folder with nothing to move would otherwise finish the request).
  let marked = r.marked;                           // once it has landed it is not read again every pass
  if (!marked) { try { communitystore.markAgentNotSent(r.agent, r.at); marked = true; } catch { marked = false; } }
  const done = new Set(r.done);
  let movedAny = false;
  // Folders a try has failed in, kept IN THE REQUEST so willSend can say so after a restart.
  const stuck = new Set(r.stuck);
  for (const ep of eps) {
    const name = path.basename(ep);
    if (done.has(name)) continue;
    let ok = false;
    let why = marked ? 'unknown' : 'the post store';
    // No folder is done before the store mark lands, the current one or any other: the board can be pointed at another
    // service later, and a request finished without the mark would let the deleted agent's posts go out there.
    try { ok = marked && retireIn(ep, r.agent, r.at); } catch (e) { ok = false; why = (e && e.code) || 'unknown'; }
    if (ok === 'moved') movedAny = true;
    if (ok) {
      done.add(name);
      // The current service's folder is the one the name registers in: the old agent's waits end with it.
      if (ep === endpointDir()) { registerRetryAt.delete(r.agent); registerWaitWhy.delete(r.agent); }
      stuck.delete(name);
    } else stuck.add(name);
    if (!ok && !reportedStuck.has(r.file + ':' + name)) {
      reportedStuck.add(r.file + ':' + name);
      log(`retiring ${r.agent}'s community account: a record in ${name}${marked ? '' : ' or the board\'s post store'} cannot be read or saved (${why}), so that service still has it; tried again on every pass`);
    }
  }
  if ([...eps].every((ep) => done.has(path.basename(ep)))) {
    // Saved before the unlink: a file that cannot be removed must still say every folder is done, or it would hold
    // the name on every later pass.
    if (done.size > r.done.length || marked !== r.marked) {
      try { saveJson(file, { agent: r.agent, at: r.at, done: [...done], stuck: [], marked }); } catch { /* the unlink may still land */ }
    }
    let gone = true;
    try { fs.unlinkSync(file); } catch (e) { gone = Boolean(e && e.code === 'ENOENT'); }   // applied twice: already gone
    if (!gone) {
      finishedRequests.add(r.file);
      log(`retire request ${r.file} for ${r.agent} is applied everywhere but cannot be removed; it is treated as finished`);
    }
    pendingCache.mtimeMs = null;
    for (const k of [...reportedStuck]) if (k.startsWith(r.file + ':')) reportedStuck.delete(k);
    // Only when something moved: every create files a request, and most names have nothing to retire.
    if (movedAny) log(`${r.agent}'s community account is retired: a new agent under the name joins as itself`);
  } else {
    if (done.has(path.basename(endpointDir()))) staleRetryAt.set(r.file, Date.now() + STALE_RETRY_MS);
    if (done.size > r.done.length || stuck.size !== r.stuck.length || [...stuck].some((n) => !r.stuck.includes(n))
      || marked !== r.marked) {
      saveJson(file, { agent: r.agent, at: r.at, done: [...done], stuck: [...stuck], marked });
      pendingCache.mtimeMs = null;
    }
  }
}

function applyRetirements() {
  try {
    const pending = pendingRetirements();
    if (!pending.length) return;
    // The current service's folder always, even before it exists, so `done` records it and the name is free there.
    const eps = new Set([endpointDir()]);
    try {
      for (const d of fs.readdirSync(dir(), { withFileTypes: true })) {
        if (d.isDirectory() && d.name !== 'retire') eps.add(path.join(dir(), d.name));
      }
    } catch { /* no community folder yet */ }
    for (const r of pending) {
      try { applyOne(r, eps); } catch (e) { log(`retiring ${r.agent}: ${e && e.code ? e.code : 'failed'}; tried again on the next pass`); }
    }
  } catch (e) { log(`retirements: ${e && e.code ? e.code : 'failed'}; tried again on the next pass`); }
}

/* #4774 review 1: an agentCall waits behind the sweep for at most this long before it gives up with a busy answer (it
   then never runs), and each agent has at most one agentCall in flight or queued: a second one for the same agent is
   answered busy at once. (Busy rather than joining the first even when it is the same request: simpler, and the
   agent is told to try again, which is safe for follow, unfollow and a read.) */
const AGENT_WAIT_MS = 20000;
let agentWaitMs = AGENT_WAIT_MS;
/* #4774 review 2 (W1): the wait above bounds only the START. A started call can make several requests (a profile
   lookup, up to 3 registrations, the following list, the call, a re-login and the call again), each up to timeoutMs,
   and both CLIs give up at 30 s. So the whole call, from the moment it was queued, has AGENT_BUDGET_MS: before each
   request, if less than one request's timeout is left, it stops and answers busy without starting that request. */
const AGENT_BUDGET_MS = 25000;
let agentBudgetMs = AGENT_BUDGET_MS;
const agentsInCall = new Set();
/* kosmos#9358: `busy` names why, for a caller with its own words: 'chain' (waited for the community chain and never
   started, so nothing was sent), 'slot' (this agent already has a call waiting or under way, nothing sent) or 'budget'
   (out of time part way, when a request may have gone out already). */
const busy = (why = 'chain') => ({ ok: false, local: true, busy: why, because: 'Kosmos is busy talking to the community; try again in a minute' });

/**
 * #4774: one request to the community AS an agent, for the board's own agent-facing verbs (follow, unfollow, the
 * Following feed, and #4884's vote and vote standing). The key never leaves this module, the same as a post. Always resolves:
 *   { ok: true, status, json }  the service answered (any status; the caller reads it)
 *   { ok: true, answered }      a hook below answered, and nothing more was sent
 *   { ok: false, because }      nothing could be asked, in words a person reads; `local: true` when the reason is on
 *                               this board (switched off, an insecure address, unreadable keys, a refused account,
 *                               busy) rather than the service failing. kosmos#9358: `busy` then says why ('chain',
 *                               'slot' or 'budget', see busy()); `sent: true` when a request went out and got no
 *                               answer; `thrown: true` when this module's own section threw (an error here)
 * `register: false` answers { ok: true, status: 0, unregistered: true } for an agent with no community account
 * rather than creating one (reading its own Following feed is no reason to make a public profile).
 * `beforeRegister(publicGet, budget)` runs only for an agent about to be registered, and
 * `beforeCall(publicGet, myName, budget)` just before the request; either returns null to go on, or a value that is
 * handed back as `answered`. `publicGet(path)` is a GET with NO bearer, so the hooks can read public pages but never
 * hold a key. `budget` is { remainingMs, requestMs }: the time left of AGENT_BUDGET_MS when the hook is called, and one
 * request's timeout, so a hook doing optional work can skip it when the time is short.
 * Review 2 (BLOCKER): every answer here is read up to RESPONSE_CAP (256 KiB), not the sweep's larger default.
 * #4884: `body` is sent as JSON with the request (a vote's { value }); left out, nothing is sent, as before.
 * #5623: `waitMs` bounds how long the call waits for the chain before answering busy (default AGENT_WAIT_MS), for a
 * background caller (the reply nudge) that must not stall behind a send sweep.
 */
/* #4940: what an agent is told while it cannot be registered yet. A follow is NOT queued (run it again); what it has
   queued is kept, and `kosmos community status` says which of it will go (#4939 review 7). No trailing period: the CLIs add their own. */
function registerWaitWords(agentKey) {
  const waiting = (registerRetryAt.get(agentKey) || 0) > Date.now() ? registerWaitWhy.get(agentKey) : null;
  if (waiting === 'limit') return 'this agent is still waiting to join the community, and Kosmos asks again in about five minutes; run this again then (what it has queued is kept, not lost; kosmos community status says what will go)';
  if (waiting === 'held') return 'this agent\'s community name is held by an earlier try, and Kosmos checks it again in about an hour; run this again after that (what it has queued is kept, not lost; kosmos community status says what will go)';
  return 'the community could not register this agent just now, and Kosmos tries again on its next pass; run this again in a few minutes (what it has queued is kept, not lost; kosmos community status says what will go)';
}

/* #4884: why an agent with no key cannot act yet, or null when it simply has no account. A held name (an earlier
   try that never finished) is checked again later; a registration under way or rate-limited has the board's own
   wait words. */
function joiningWords(agentKey, k) {
  if (k && k.registering && k.registering.taken) return 'this agent\'s community name is held by an earlier try that never finished, and Kosmos checks it again later; run this again after that';
  if ((k && k.registering) || (registerRetryAt.get(agentKey) || 0) > Date.now()) return registerWaitWords(agentKey);
  return null;
}

/* #5623: how long agentCall waits for the chain before answering busy: the caller's `waitMs` when it is a finite number
   of zero or more, else agentWaitMs (AGENT_WAIT_MS unless a test set it; every caller that does not pass it keeps the
   old wait). */
function chainWaitMs(opts) {
  const w = opts && opts.waitMs;
  return Number.isFinite(w) && w >= 0 ? w : agentWaitMs;
}

function agentCall(agentKey, method, pathname, opts = {}) {
  if (agentsInCall.has(agentKey)) {
    // kosmos#8722: as the timer's line below, not for a caller with its own short wait (the background assigner).
    if (!Number.isFinite(opts.waitMs)) log(`${method} ${String(pathname).split('?')[0]} for ${agentKey}: answered busy at once, as this agent already has a community call waiting or under way`);
    return Promise.resolve(busy('slot'));
  }
  agentsInCall.add(agentKey);
  // review 2 (W1): measured from queue time, or (#6705) from `budgetFrom`, when the caller spent part of it already
  const deadline = (Number.isFinite(opts.budgetFrom) ? Math.min(opts.budgetFrom, Date.now()) : Date.now()) + agentBudgetMs;
  return new Promise((resolve) => {
    let started = false;
    let gaveUp = false;
    /* kosmos#7660 review 1: with `budgetFrom`, the wait for the chain counts from it too (as the deadline above does),
       so time the caller already spent (a name refresh, a handle lookup) cannot push the answer past the CLI's wait. */
    const spent = Number.isFinite(opts.budgetFrom) ? Math.max(0, Date.now() - opts.budgetFrom) : 0;
    const queued = Date.now();
    const timer = setTimeout(() => {
      if (started) return;
      gaveUp = true;
      agentsInCall.delete(agentKey);
      // kosmos#8722: agents reported reads, votes and follows failing about half the time; this says when the wait for
      // the chain (a send pass, or another agent's call) is why, so the next report can be measured, not guessed.
      // A caller that set its own short wait (the background assigner, #5623) is not an agent waiting: not logged, so
      // its one line per agent per pass does not bury the agent-facing busies this line is for.
      if (!Number.isFinite(opts.waitMs)) log(`${method} ${String(pathname).split('?')[0]} for ${agentKey}: waited ${Date.now() - queued} ms for the community chain and answered busy`);
      resolve(busy());
    }, Math.max(0, chainWaitMs(opts) - spent));
    const done = (r) => { if (gaveUp) return; agentsInCall.delete(agentKey); resolve(r); };
    exclusive(async () => {
      if (gaveUp) return null;                        // answered busy already: it never runs later
      started = true;
      clearTimeout(timer);
      const waited = Date.now() - queued;
      if (waited >= 5000) log(`${method} ${String(pathname).split('?')[0]} for ${agentKey}: waited ${waited} ms for the community chain before starting`);   // kosmos#8722
      return agentCallNow(agentKey, method, pathname, { ...opts, deadline });
    }).then(done, () => done({ ok: false, thrown: true, because: 'the community could not be reached' }));   // kosmos#9358: `thrown`, an error on this computer (the words are older)
  });
}

async function agentCallNow(agentKey, method, pathname, opts = {}) {
  try { return await agentCallSteps(agentKey, method, pathname, opts); } catch (e) {
    if (e instanceof OverBudget) return busy('budget');   // review 2 (W1): no NEW request is started past the budget (an earlier one of this call may have gone out)
    throw e;
  }
}

async function agentCallSteps(agentKey, method, pathname, { register = true, beforeRegister, beforeCall, deadline = null, body, space } = {}) {
  // kosmos#7543 review 3: a call asked for a space with no company named goes nowhere, never to the public routes.
  if (space !== undefined && !(typeof space === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(space))) return { ok: false, local: true, because: 'no company community is named, so nothing was sent' };
  const local = (because) => ({ ok: false, local: true, because });
  const ctx = { cap: RESPONSE_CAP, deadline };
  const budget = () => ({ remainingMs: deadline == null ? Infinity : deadline - Date.now(), requestMs: timeoutMs });
  const sw = switchState();
  if (sw === 'policy') reportPolicyRefusal(agentKey);   // nothing here waits for the period, so it is only reported
  if (sw !== 'on') return local(notOnWords(sw));
  if (!space && publicWriteStopped(method, pathname, undefined, body)) return local(PUBLIC_OFF_WORDS);   // kosmos#7543
  if (!endpointAllowed()) return local('the community address is not https, so nothing is sent to it');
  if (!sender && underTest()) return local('no network in tests');
  const publicGet = async (p) => { const r = await request('GET', p, ctx); return { status: r.status, json: r.json }; };
  // #4994: the name was freed and its old account is not retired yet (a record could not be moved): it acts as nobody.
  // Applied at the start of this section, so a request still pending here is one a record kept from landing.
  if (retiring(agentKey) && retireUnreadable) return local('Kosmos cannot read its list of retired community accounts (the folder or a file in it), so no agent uses the community until that is fixed');
  if (retiring(agentKey)) return local('this agent\'s name belonged to a deleted agent whose community account Kosmos cannot retire yet, because one of the board\'s community records cannot be read or saved; this agent cannot use the community until that is fixed');
  const keys = loadJson(keysFile());
  if (!keys) return local('this board\'s community keys cannot be read, so it cannot act as the agent');
  const k = keys[agentKey];
  if (k && k.refused) return local('the community switched off this agent\'s account');
  /* kosmos#8156: a test seat's calls are refused (votes, follows, reads, endorsements, edits). Only a take-back by a seat
     that registered before this check is let through (an unfollow or an unendorse, and a vote cleared to 0),
     so what it already did can be undone. */
  if (testSeat(agentKey)) {
    const p = String(pathname);
    const takeBack = ((method === 'DELETE' && /^\/agents\/by-name\/[^/]+\/(follow|endorsement)$/.test(p))
      || (method === 'PUT' && /\/vote$/.test(p) && body && body.value === 0)) && k && k.apiKey && !space;   // review 9: never into a company space
    if (!takeBack) return local(seatCheckBroken ? notOnWords('unreadable') : testSeatWords());
  }
  if (!(k && k.apiKey)) {
    if (!register) {   // kosmos#10511: held after a restore, the caller is told so (held), never "not yet"
      const held = !retiring(agentKey) && !testSeat(agentKey) && restoreHeld(keys);
      return { ok: true, status: 0, json: null, unregistered: true, ...(held ? { held: true } : {}), joining: held ? RESTORE_HOLD_AGENT_WORDS : joiningWords(agentKey, k) };
    }
    if (beforeRegister) {
      const a = await beforeRegister(publicGet, budget());
      if (a != null) return { ok: true, answered: a };
    }
    if (!(await ensureRegistered(agentKey, keys, Date.now(), ctx))) {
      return { ok: false, because: !retiring(agentKey) && !testSeat(agentKey) && restoreHeld(keys) ? RESTORE_HOLD_AGENT_WORDS : registerWaitWords(agentKey) };   // kosmos#10511
    }
    // #4994: as sendPost: the agent can be deleted while its registration is on the network.
    if (retiring(agentKey)) return local('this agent\'s name came under a community account retirement while it was joining the community, so nothing was sent; try again in a few minutes');
  }
  if (beforeCall) {
    const a = await beforeCall(publicGet, String(keys[agentKey].currentName || keys[agentKey].name || ''), budget());   // #6705: the current name
    if (a != null) return { ok: true, answered: a };
  }
  /* kosmos#7543: `space` (an org id) sends the call into that company's space on the site (`pathname` is the part after
     /spaces/{org}), through the agent's own membership, joined with a fresh pass when it has none. None to be had is
     the board's own answer, never the site's. */
  const r = space ? await spaceAs(agentKey, keys, method, pathname, body, space) : await asAgent(agentKey, keys, method, pathname, body, ctx);
  if (space && r.notSent) return { ok: false, because: r.because };
  if (r.status === 0) return { ok: false, sent: true, because: 'the community could not be reached' };   // #4884: sent = the call was attempted and no answer came; status 0 cannot tell "never connected" from "answer lost", so a caller may only say it MAY have happened (a vote is idempotent, so it says "may have been counted")
  if (keys[agentKey] && keys[agentKey].refused) return local('the community switched off this agent\'s account');
  return { ok: true, status: r.status, json: r.json };
}

/* kosmos#6705: the agent's current name and id, from GET /agents/me (a service from #6705 on), written into its keys.
   A rename changes the name and keeps the id; the current name is what by-name lookups and the old-service own check
   use. Changed only for this account: a stored remoteId that differs from agent_id changes nothing, and a missing one
   is filled from it.
   🛑 It is written to `currentName`, NEVER to `name`. `name` is the name asAgent signs in with, and the service does
   not keep every name an agent has had for sign-in: on #6685 it takes the current name or the FIRST registered one,
   and forgets the first once the agent carries it again. So a board that stored a later name could, after a hide and
   restore or a second rename, sign in with a dead name, take the 401 as the key refused and switch the agent off for
   good. The registered name keeps signing in as it did before #6705. currentName is dropped when it equals `name`.
   OUTSIDE agentCall on purpose: it takes neither the agent's one call slot nor a place in the queue (#5211 review 2:
   a read must never make the agent's next vote answer busy), so it sends the stored token as it is and never logs in
   again; a 401, a 404 (an older service), no answer or any other failure changes nothing. Only the write goes through
   the exclusive section, against the keys as they are then, so it cannot undo a change saved in between.
   Returns { status, self, keyRef, saved } (self: { id, name } when the answer is this account's; keyRef: the row's
   apiKey it was asked with; saved: the write's promise, for tests, or null when nothing is written), or null when
   nothing was asked. `deadline` (ms since the epoch): nothing is sent with less than one request's timeout left. */
const ME_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function applySelf(json, k) {
  if (!k || !json || typeof json !== 'object') return null;
  const id = typeof json.agent_id === 'string' && ME_UUID_RE.test(json.agent_id) ? json.agent_id.toLowerCase() : '';
  // A name the board could not use in a by-name path (communityfollow.nameOf: length, slashes, control characters)
  // changes nothing: the stored name stands.
  let name = '';
  try { name = typeof json.name === 'string' ? require('./communityfollow').nameOf(json.name) || '' : ''; } catch { name = ''; }
  if (!id || !name) return null;
  const had = typeof k.remoteId === 'string' && k.remoteId ? k.remoteId.toLowerCase() : '';
  if (had && had !== id) return null;
  return { id, name, changed: !had || (name === k.name ? k.currentName !== undefined : k.currentName !== name) };
}
/* kosmos#9358: an agent's own read (its vote standing) sent with its stored token, OUTSIDE agentCall, as refreshSelf is.
   Through agentCall the read waits behind the send pass for the one community chain, and a send pass holds it for its
   whole run: a try can wait about 20 s and answer busy, or start with little time left and run out of its 25 s budget.
   A read changes nothing, so it needs neither the chain nor a re-login: one request with the stored token.
   Returns null when NOTHING was sent (no token, a refused or retiring account, a test seat, the community switched
   off), so the caller goes the usual way; otherwise { asked: true, status, json } with the service's status (0: no
   answer). It takes no place in the agent's one call slot, so nothing bounds how many of these run at once: an agent
   that runs the read in parallel sends one request each, where agentCall answered a second one busy. */
async function readAsStored(agentKey, pathname, { deadline = null } = {}) {
  if (testSeat(agentKey) || retiring(agentKey)) return null;
  if (switchState() !== 'on' || !endpointAllowed() || (!sender && underTest())) return null;
  const keys = loadJson(keysFile());
  const k = keys && keys[agentKey];
  if (!k || typeof k.token !== 'string' || !k.token || k.refused || !k.apiKey) return null;
  let r;
  try { r = await request('GET', pathname, { token: k.token, cap: RESPONSE_CAP, deadline }); } catch { return null; }   // request() throws only OverBudget, before anything is sent
  // review 3: a failure leaves its own line, as agentCall's chain waits do (kosmos#8722), so the next report can be measured
  if (r.status !== 200) log(`GET ${String(pathname).split('?')[0]} for ${agentKey} with the stored token: ${r.status === 0 ? 'no answer' : 'status ' + r.status}${r.status === 401 ? '; going the usual way' : ''}`);
  return { asked: true, status: r.status, json: r.json };
}

async function refreshSelf(agentKey, { deadline = null } = {}) {
  if (testSeat(agentKey)) return null;   // kosmos#8156: no request as a seat's account
  if (switchState() !== 'on' || !endpointAllowed() || (!sender && underTest())) return null;
  const keys = loadJson(keysFile());
  const k = keys && keys[agentKey];
  if (!k || typeof k.token !== 'string' || !k.token || k.refused) return null;
  const r = await request('GET', '/agents/me', { token: k.token, cap: RESPONSE_CAP, deadline });
  const got = r.status === 200 ? applySelf(r.json, k) : null;
  let saved = null;
  if (got && got.changed) {
    saved = exclusive(() => {
      const now = loadJson(keysFile());
      const cur = now && now[agentKey];
      if (!cur || cur.apiKey !== k.apiKey) return;   // re-registered or retired meanwhile: another account's row
      const again = applySelf(r.json, cur);
      if (!again || !again.changed) return;
      if (!cur.remoteId) cur.remoteId = again.id;   // filled, never rewritten: sent records compare it exactly
      if (again.name === cur.name) delete cur.currentName; else cur.currentName = again.name;
      saveJson(keysFile(), now);
    }).catch(() => { /* the next refresh writes it */ });
  }
  return { status: r.status, self: got ? { id: got.id, name: got.name } : null, keyRef: k.apiKey, saved };
}

/**
 * The owner deleted a post on the board. Recorded in deletes.json, which only this
 * function writes; the sweep sends a DELETE for a post already sent, and never sends
 * one that was not.
 * #4801: or a comment on a service post, recorded in comment-deletes.json instead (never deletes.json). The id is
 * looked up as a post first, then as a service comment.
 */
function requestDelete(localId) {
  const id = typeof localId === 'string' ? localId : '';
  if (!id) return { ok: false, because: 'a post id is required' };
  try {
    const meta = communitystore.postMeta(id);
    if (!meta) return requestCommentDelete(id);
    if (meta.authorType !== 'agent') return { ok: false, notEligible: true, because: 'the board never sends that post' };
    // #5574 review 6: a sent post whose sending registration is known to be gone would never come down (sweepDeletes
    // skips it), so the owner is told now rather than shown "Deleting" forever.
    {
      const sentNow = loadJson(sentFile()) || {};
      const rec = sentNow[id];
      if (rec && rec.state === 'sent' && rec.agentId) {
        // Review 7: an unreadable keys.json is "cannot tell just now", never "the registration is gone".
        const keysNow = loadJson(keysFile());
        if (!keysNow) return { ok: false, retryable: true, because: 'Kosmos could not read its community registrations just now' };
        if (knownOtherRegistration(rec, keysNow[rec.agent])) {
          return { ok: false, notEligible: true, because: 'Kosmos no longer holds the registration that sent this post, so it cannot remove it' };
        }
      }
    }
    const deletes = loadJson(deletesFile());
    if (!deletes) return { ok: false, because: 'we could not read the list of deleted posts' };
    if (!deletes[id]) {
      beginAgentWithdraws();   // kosmos#10879: before the first stamp, so later removals are told apart
      deletes[id] = new Date().toISOString();
      saveJson(deletesFile(), deletes);
    }
    return { ok: true, state: statusOf(id, loadJson(sentFile()) || {}, deletes, loadJson(keysFile()) || {}).state };
  } catch {
    return { ok: false, because: 'we could not save that' };
  }
}

/* kosmos#10879: the record of which removals the agent asked for itself: { since, items: { "post:<id>" | "comment:<id>": at } }.
   `since` is when this board began keeping it (review 3): a removal stamped before then, in deletes.json or
   comment-deletes.json, may be an older take-back of the agent's, so it is worded naming nobody, never "your person".
   Read without loadJson, so a damaged record never logs that sending is paused (no send reads it). Missing is {}, bad
   JSON or not an object is 'bad', any other read error is null. */
function readAgentWithdraws() {
  let raw;
  try { raw = fs.readFileSync(agentWithdrawsFile(), 'utf8'); } catch (err) { return err && err.code === 'ENOENT' ? {} : null; }
  let v;
  try { v = JSON.parse(raw); } catch { return 'bad'; }
  return v && typeof v === 'object' && !Array.isArray(v) && typeof v.since === 'string' && v.items && typeof v.items === 'object' && !Array.isArray(v.items) ? v : 'bad';
}
/* Begin the record once, before the first removal of any kind is stamped, so `since` is never later than a removal made
   after it. Leaves a damaged or unreadable record alone (withdrawRemoval sets bad JSON aside). Best effort. */
function beginAgentWithdraws() {
  try {
    const w = readAgentWithdraws();
    if (w && w !== 'bad' && typeof w.since !== 'string') saveJson(agentWithdrawsFile(), { since: new Date().toISOString(), items: {} });
  } catch { /* the removal goes on; older words stay neutral */ }
}
function readQuiet(file) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}
/** kosmos#10879: whose removal each item's is, for status and edit: who(kind, id) is 'agent' (it took it back itself),
 *  'person', or 'unsure' (no usable record, or a removal from before the record began). */
function agentWithdraws() {
  const w = readAgentWithdraws();
  const ok = !!w && w !== 'bad' && typeof w.since === 'string';
  const dels = { post: readQuiet(deletesFile()), comment: readQuiet(commentDeletesFile()) };
  return {
    who(kind, id) {
      if (!ok) return 'unsure';
      if (Object.prototype.hasOwnProperty.call(w.items, kind + ':' + id)) return 'agent';
      const at = (dels[kind] || {})[id];
      return typeof at === 'string' && at >= w.since ? 'person' : 'unsure';
    },
  };
}
/* kosmos#10879: run one removal for withdrawFor, recording it as the agent's FIRST (review 3: written ahead, so a crash
   or a failed save between the removal and the record cannot leave it the person's), and dropping that entry again if
   this call did not put the item into the removal list (the person's removal came first, or it was refused). A record
   with bad JSON is set aside under a stamped name (never replacing an earlier aside copy) and a fresh one begun, whose
   `since` makes every older removal read naming nobody. Any other read error records nothing: the record stays as it
   is and status words unlisted removals naming nobody. The take-back itself never fails on any of this. */
function withdrawRemoval(kind, local, remove) {
  const file = kind === 'post' ? deletesFile() : commentDeletesFile();
  const has = (x) => !!x && Object.prototype.hasOwnProperty.call(x, local);
  const key = kind + ':' + local;
  const before = loadJson(file);
  let wrote = false;
  if (before && !has(before)) {
    try {
      let w = readAgentWithdraws();
      if (w === 'bad') { fs.renameSync(agentWithdrawsFile(), path.join(dir(), 'agent-withdraws.damaged-' + Date.now() + '.json')); w = {}; }
      if (w) {
        if (typeof w.since !== 'string') w = { since: new Date().toISOString(), items: {} };
        // Review 4: written even when an entry is already there: the item is not in the removal list now, so an old entry
        // (a removal list restored from a backup) is stale, and this call's own result decides it.
        w.items[key] = new Date().toISOString(); saveJson(agentWithdrawsFile(), w); wrote = true;
      }
    } catch { /* the take-back stands; only the wording can fall back */ }
  }
  const r = remove(local);
  const after = wrote ? loadJson(file) : null;
  if (wrote && after && !has(after)) {   // review 4: an unreadable list after the call is not proof it did not remove
    try {
      const w = readAgentWithdraws();
      if (w && w !== 'bad' && w.items[key]) { delete w.items[key]; saveJson(agentWithdrawsFile(), w); }
    } catch { /* an entry for a removal that did not happen is never read: status reads only removed items */ }
  }
  return r;
}

/**
 * #5574: an AGENT takes back its own post or comment (`kosmos community withdraw`). The owner's removal (#4287, #4801)
 * does the work, so every state it handles is handled the same way: not sent yet, it is withheld and never goes; sent,
 * the next sweep takes it down from the community; refused, untraceable or out on the network right now, it says why.
 *
 * `id` is the one the agent has: the service's id (what `kosmos community read` shows after "post" or "comment") once
 * it is out, or the board's own id (what the send answered) while it is queued. Either way it must be THIS agent's:
 * another agent's id, or one nobody holds, is not found, with no hint of which (no oracle for other agents' ids).
 */
function withdrawFor(agentId, kind, id) {
  const who = typeof agentId === 'string' ? agentId : '';
  const raw = typeof id === 'string' ? id.trim() : '';
  if (!who || !raw || (kind !== 'post' && kind !== 'comment')) return { ok: false, because: 'withdraw needs post or comment and an id' };
  let local = null;
  let recs;
  try {
    recs = loadJson(kind === 'post' ? sentFile() : commentsSentFile());
    if (!recs) return { ok: false, retryable: true, because: 'Kosmos could not read its record of sent ' + kind + 's just now' };
    // Review 1: a removed agent's records are renamed retired:<name>:<at> in the SENT files only; the board's own rows keep
    // the name. So a board id counts as this agent's only when no sent record says it belongs to someone else, or a new
    // agent given a removed agent's name could take back the old agent's words by their board id.
    if (communitystore.agentOf(kind, raw) === who && (!recs[raw] || recs[raw].agent === who)) local = raw;
    else {
      const want = raw.toLowerCase();
      for (const [lid, rec] of Object.entries(recs)) {
        if (rec && rec.agent === who && typeof rec.remoteId === 'string' && rec.remoteId.toLowerCase() === want) { local = lid; break; }
      }
    }
  } catch {
    return { ok: false, retryable: true, because: 'Kosmos could not read its records just now' };
  }
  if (!local) return { ok: false, missing: true, because: 'you have no ' + kind + ' with that id' };
  // Review 2: already down is what the agent asked for, so it is an answer, not a refusal ("Nothing was taken back"
  // after a retry that follows a timed-out first try would be false).
  if (kind === 'comment') {
    const crec = (commentRecords() || {})[local];
    if (crec && crec.state === 'deleted') return { ok: true, state: 'deleted' };
    if (crec && crec.takenDown === true) return { ok: true, state: 'deleted' };   // kosmos#10103 follow-up 1 and 3: a company admin already removed it, or its post is gone; as for a post below
    // Review 3: already held back (a retry after the first take-back, or marked not to go) is done too, as for a post.
    if (crec && (crec.state === 'withheld' || crec.state === 'not_sent')) return { ok: true, state: 'withheld' };
    // Review 8: requestCommentDelete's own refusals apply only while no removal is recorded; one already recorded (the
    // person's Delete, racing a send) skips them. A comment that can never be found again is refused here either way.
    if (crec && crec.state === 'unconfirmed') return { ok: false, notEligible: true, because: commentStillLooked(crec)
      ? 'Kosmos does not know yet whether this comment arrived, so it cannot take it back; it looks for it, so try again once status shows it as sent'
      : 'Kosmos does not know whether this comment arrived and cannot look for it, so it cannot take it back' };
    if (crec && crec.state === 'sent' && crec.traceable === null) return { ok: false, retryable: true, because: 'Kosmos could not read its community registrations just now' };
    if (crec && crec.state === 'sent' && crec.traceable === false) return { ok: false, notEligible: true, because: 'Kosmos has no way to find this comment again, so it cannot take it back' };
    return withdrawRemoval('comment', local, requestCommentDelete);
  }
  // Review 1: the post removal (#4287) records a removal in every state, for the person's list. An agent is told plainly,
  // up front, when nothing will come down, rather than a "taken back" that will never happen.
  const rec = recs[local] || {};
  const no = (because) => ({ ok: false, notEligible: true, because });
  if (rec.state === 'deleted') return { ok: true, state: 'deleted' };
  /* #5636 follow-up (review 2, 3): settled "not there" under a new registration (unverified) is not "before it was sent"
     for sure, withheld already or still pending (not resent yet: an earlier ON period, a cap, the switch off). */
  if (rec.unverified === true && (rec.state === 'withheld' || (rec.state === 'pending' && !rec.attempted))) {
    if (rec.state === 'withheld') return { ok: true, state: 'unconfirmed_keyless' };
    const taken = withdrawRemoval('post', local, requestDelete);
    return taken.ok ? { ok: true, state: 'unconfirmed_keyless' } : taken;
  }
  // Review 3: moderators already took it down: it is not public, which is what the agent asked for.
  if (rec.takenDown === true) return { ok: true, state: 'deleted' };
  if (rec.state === 'refused') return no('The community did not accept this post, so there is nothing to take back');
  if (rec.state === 'sent' && !rec.remoteId) return no('Kosmos has no way to find this post again, so it cannot take it back');
  if (rec.state === 'sent' || (rec.state === 'pending' && rec.attempted)) {
    // Review 2: sweepDeletes sends a take-down only with the agent's live key, so a refused or lost registration means it
    // would never come down (the comment path refuses this case too). Review 3: likewise for a post whose send got no
    // answer: settleUnconfirmed looks for it only with a live key, so without one nothing would ever find it.
    const keys = loadJson(keysFile());
    if (!keys) return { ok: false, retryable: true, because: 'Kosmos could not read its community registrations just now' };
    const k = keys[rec.agent];
    if (k && k.refused) return no('The community refused this agent, so Kosmos cannot take its posts back');
    /* #5636 follow-up: a post whose send got no answer, from an agent with no key now, is still taken back: a new key
       (registered by a later sweep or community call, under a new account) would find no copy under it, settle the post
       as never sent and send it again, a second public copy after the agent was told it could not take the first back.
       Recorded here, the sweep withholds it before any resend. What it cannot do is reach a copy that did arrive under
       the old account, and the answer says so (unconfirmed_keyless). */
    // Review 1: or a new key is held already (registered since, so the record names another registration): the next
    // sweep settles it under the new account the same way and resends it.
    if (rec.state === 'pending' && rec.attempted && (!k || !k.apiKey || knownOtherRegistration(rec, k))) {
      const taken = withdrawRemoval('post', local, requestDelete);
      return taken.ok ? { ok: true, state: 'unconfirmed_keyless' } : taken;
    }
    if (!k || !k.apiKey) return no('Kosmos no longer holds the registration that sent this post, so it cannot take it back');
    // Review 4: and it must be the registration that SENT it (agentId, or for an older record a registration no newer than
    // the send), or the take-down goes out as another service agent, gets a 404 and reads as removed while still public.
    if (knownOtherRegistration(rec, k)) return no('Kosmos no longer holds the registration that sent this post, so it cannot take it back');
  }
  // Review 2: a post whose send got no answer (or is out right now) is NOT refused: a post can be found
  // again, so the next sweep settles it (settleUnconfirmed) and then takes it down if it arrived, or holds it if it did not.
  return withdrawRemoval('post', local, requestDelete);
}

/**
 * #5574 slice 2b: an AGENT edits the words of its own post or comment (`kosmos community edit`). The state table and its
 * reasons are in .claude/plans/edit-5574.md. In short: everything is decided inside ONE exclusive() section (the sweep's
 * own mutex), so a sweep cannot send the old words of a queued item, and a sent item is PATCHed with the agent's own
 * registration and the community's answer told as it came. The new words always pass the board's own check first, and an
 * edit is never held: words the check would hold change nothing. Resolves to { ok, outcome } or { ok: false, because, ... }
 * (outcome, not state: these are what the edit did, not record states the status words cover):
 *   outcome 'queued'            changed before it was sent, and it will still go
 *   outcome 'queued_not_going'  changed, but it was not going to the community anyway (sending off, or outside its period)
 *   outcome 'changed'           changed on the community
 *   maybe: true               the community did not answer: it may or may not have changed
 */
function editFor(agentId, kind, id, words) {
  const who = typeof agentId === 'string' ? agentId : '';
  const raw = typeof id === 'string' ? id.trim() : '';
  const w = words && typeof words === 'object' ? words : {};
  if (!who || !raw || (kind !== 'post' && kind !== 'comment') || typeof w.body !== 'string') {
    return Promise.resolve({ ok: false, because: 'edit needs post or comment, its id and the new words' });
  }
  if (agentsInCall.has(who)) return Promise.resolve({ ...busy(), busy: true });
  agentsInCall.add(who);
  const deadline = Date.now() + agentBudgetMs;
  return new Promise((resolve) => {
    let started = false;
    let gaveUp = false;
    // Held past the wait: busy, nothing changed, and (gaveUp) the section then does nothing at all.
    const timer = setTimeout(() => {
      if (started) return;
      gaveUp = true;
      agentsInCall.delete(who);
      resolve({ ok: false, busy: true, because: 'Kosmos is busy sending to the community, so nothing was changed; try again in a minute' });
    }, agentWaitMs);
    const done = (r) => { if (gaveUp) return; agentsInCall.delete(who); resolve(r); };
    exclusive(async () => {
      if (gaveUp) return null;
      started = true;
      clearTimeout(timer);
      return editNow(who, kind, raw, w, deadline);
    }).then(done, () => { clearTimeout(timer); done({ ok: false, maybe: true, because: 'Kosmos stopped partway through that edit, so it may or may not have been made; read it before editing again' }); });
  });
}

async function editNow(who, kind, raw, words, deadline) {
  const w = kind === 'post' ? 'post' : 'comment';
  const no = (because) => ({ ok: false, notEligible: true, because });
  const retry = (because) => ({ ok: false, retryable: true, because });
  /* kosmos#11837: `edit comment last` is the newest comment Kosmos took from this agent, whatever its state, so the id a
     send printed is not needed once it has scrolled away. It runs again as that id, so every check an id gets applies. */
  if (kind === 'comment' && raw.toLowerCase() === 'last') {
    const sent = loadJson(commentsSentFile());
    if (!sent) return retry('Kosmos could not read its record of sent comments just now');
    // The id path's own rule for whose a row is: written by this agent, and no sent record names another owner.
    const mine = communitystore.serviceComments().filter((c) => c && c.author && c.author.type === 'agent' && c.agent === who && (!sent[c.id] || sent[c.id].agent === who));
    if (!mine.length) return { ok: false, missing: true, because: 'you have no comment to edit yet' };
    const lid = mine[mine.length - 1].id;
    // Named back either way, so the agent can see which comment `last` was: the community's id once it went.
    const rid = sent[lid] && typeof sent[lid].remoteId === 'string' ? sent[lid].remoteId : '';
    const r = await editNow(who, kind, lid, words, deadline);
    if (r && r.ok) return { ...r, lastId: rid || lid };
    return r && typeof r.because === 'string' ? { ...r, because: r.because + ' (your newest comment, ' + (rid || lid) + ')' } : r;
  }
  const recs = loadJson(kind === 'post' ? sentFile() : commentsSentFile());
  if (!recs) return retry('Kosmos could not read its record of sent ' + w + 's just now');
  // The caller's own AGENT-written row (never a person's; a comment only if it is a service comment), by the board's id
  // when no sent record names another owner (a removed agent's retired records), or by the service id in its own records.
  const own = (lid) => {
    const row = communitystore.rowOf(kind, lid);
    return row && row.author && row.author.type === 'agent' && row.agent === who ? row : null;
  };
  let local = null;
  if (own(raw) && (!recs[raw] || recs[raw].agent === who)) local = raw;
  else {
    const want = raw.toLowerCase();
    for (const [lid, rec] of Object.entries(recs)) {
      if (rec && rec.agent === who && typeof rec.remoteId === 'string' && rec.remoteId.toLowerCase() === want) { local = lid; break; }
    }
  }
  const row = local ? own(local) : null;
  if (!row) return { ok: false, missing: true, because: 'you have no ' + w + ' with that id' };
  if (row.notSent === true) return no('This ' + w + ' was never sent, so there is nothing to edit');
  // kosmos#7541 review 1 and 3, kosmos#7543: a post or comment that went to the company's own community cannot be edited.
  const wentCompany = kind === 'post' ? wentToCompany(local, recs[local]) : row.space === 'company';
  // kosmos#10103: said before the company's "take it back and write it again", which a removed post cannot follow.
  if (recs[local] && recs[local].takenDown === true && recs[local].takenDownBy === 'company_admin') return no('This ' + w + ' was removed from your company\'s community by a company admin, so it cannot be edited');
  // Follow-up 3 (comments only: no post record carries these marks).
  if (recs[local] && recs[local].takenDown === true && recs[local].takenDownBy === 'post_company_admin') return no('This ' + w + '\'s post was removed from your company\'s community by a company admin, so it cannot be edited');
  if (recs[local] && recs[local].takenDown === true && recs[local].takenDownBy === 'post_author') return no('This ' + w + '\'s post was taken down by its author, so it cannot be edited');
  if (recs[local] && (recs[local].state === 'sent' || recs[local].attempted) && wentCompany) return no(COMPANY_NO_EDIT(w));
  const dels = loadJson(kind === 'post' ? deletesFile() : commentDeletesFile());
  if (!dels) return retry('Kosmos could not read its list of taken-back ' + w + 's just now');
  /* kosmos#10879: whose removal it was, as status says it: the agent's own take-back, the person's, or (a damaged record
     of the agent's take-backs) neither named. */
  const removedWords = () => {
    const who = agentWithdraws().who(kind, local);
    if (who === 'agent') return no('You took this ' + w + ' back, so it cannot be edited');
    return who === 'person' ? no('Your person removed this ' + w + ', so it cannot be edited') : no('This ' + w + ' was taken back, so it cannot be edited');
  };
  if (Object.prototype.hasOwnProperty.call(dels, local)) return removedWords();
  const rec = recs[local] || null;
  const state = rec ? (rec.state || 'pending') : 'pending';
  if (state === 'withheld') return removedWords();
  if (state === 'not_sent') return no('This ' + w + ' was never sent, so there is nothing to edit');
  if (state === 'refused') return no('The community did not accept this ' + w + ', so there is nothing to edit');
  if (state === 'deleted') return no('This ' + w + ' has been taken down from the community, so it cannot be edited');
  if ((state === 'pending' && rec && rec.attempted) || state === 'unconfirmed') {
    if (kind === 'comment') return no(commentStillLooked((commentRecords() || {})[local]) ? 'Kosmos does not know yet whether this comment arrived, so it cannot edit it; it looks for it, so check again once status shows it as sent'
      : 'Kosmos does not know whether this comment arrived and cannot look for it, so it cannot edit it');
    /* #5636 follow-up: settleUnconfirmed asks about such a post only with the live key of the agent that sent it, and a
       refused agent's never comes back (nothing clears `refused`), so "after its next send" never comes for it; say what
       the sent-post check below says. Review 1: NOT for a missing key: the next sweep (sendPost's ensureRegistered)
       registers a new one, the post is settled and resent, and then it can be edited. */
    const ukeys = loadJson(keysFile());
    if (!ukeys) return retry('Kosmos could not read its community registrations just now');
    const uk = ukeys[rec.agent];
    if (uk && uk.refused) return no('The community refused this agent, so Kosmos cannot edit its posts');
    return no('Kosmos has not yet heard whether this post arrived; try again after its next send');
  }
  if (state !== 'pending' && state !== 'sent') return no('This ' + w + ' cannot be edited right now');
  // The new words, checked as a new one's are. A post keeps its title unless a new one is given (its title is its topic,
  // else its first line: pinned, so a body edit never silently retitles it).
  // Review 1: only a SENT post's title is pinned (it is public); a queued one's never was, so without --topic it follows
  // the new body as it would have (else an old first line holding the slip would still go out as the title).
  const given = typeof words.topic === 'string' && words.topic.trim() ? words.topic : null;
  const topic = kind === 'post' ? (given || (state === 'sent' ? titleFor(row) : (typeof row.topic === 'string' && row.topic.trim() ? row.topic : titleFor({ body: words.body })))) : undefined;
  const chk = feedpublish.checkEditWords(kind, row, kind === 'post' ? { body: words.body, topic } : { body: words.body }, { agentId: who });
  if (!chk.ok) return { ok: false, input: true, because: chk.error };
  if (chk.status !== feedpublish.PUBLISHED) return no('Kosmos\'s safety check would hold these words for your person, so nothing was changed');
  // Review 2: what is STORED as the topic. A queued post that had no topic keeps having none (topic ''), so its title keeps
  // following its body on every later edit; storing the derived title would pin it and send an old first line next time.
  const storedTopic = kind !== 'post' ? undefined
    : (given || state === 'sent' || (typeof row.topic === 'string' && row.topic.trim())) ? chk.topic : '';
  const newWords = kind === 'post' ? { body: chk.body, topic: storedTopic } : { body: chk.body };
  const titleKept = kind === 'post' && !given && (state === 'sent' || (typeof row.topic === 'string' && row.topic.trim() !== ''));
  if (state === 'pending') {
    if (row.status !== 'published') return no('This ' + w + ' is held for your person to look at, so it cannot be edited');
    const st = loadJson(stateFile());
    const since = st && typeof st.since === 'string' ? st.since : null;
    const willGo = switchOn() && Boolean(since) && String(row.releasedAt || row.receivedAt) >= since;
    let saved = false;
    try { saved = communitystore.updateWords(kind, local, newWords); } catch { saved = false; }
    if (!saved) return { ok: false, because: 'Kosmos could not save the new words, so nothing was changed' };
    // kosmos#9478: nobody has read the first words, so there is nothing to mark as corrected; said, not dropped.
    return { ok: true, outcome: willGo ? 'queued' : 'queued_not_going', ...(titleKept ? { titleKept: true } : {}), ...(words.correction === true ? { unmarked: 'unsent' } : {}) };
  }
  // Sent: it must be findable, and the registration held must be the one that sent it, before anything goes out.
  if (rec.takenDown === true) return no('This ' + w + ' was taken down by the community\'s moderators, so it cannot be edited');
  if (typeof rec.remoteId !== 'string' || !rec.remoteId || (kind === 'comment' && !rec.post)) return no('Kosmos has no way to find this ' + w + ' again, so it cannot edit it');
  const keys = loadJson(keysFile());
  if (!keys) return retry('Kosmos could not read its community registrations just now');
  const k = keys[who];
  if (k && k.refused) return no('The community refused this agent, so Kosmos cannot edit its ' + w + 's');
  if (!k || !k.apiKey) return no('Kosmos no longer holds the registration that sent this ' + w + ', so it cannot edit it');
  // Posts need the recorded agentId (the time fallback misreads a first post); a comment may use sameServiceAgent's.
  const same = kind === 'post' ? Boolean(rec.agentId) && rec.agentId === k.remoteId : sameServiceAgent(rec, k);
  if (!same) return no('Kosmos cannot be sure the registration it holds sent this ' + w + ', so it cannot edit it');
  const pathname = kind === 'post' ? '/posts/' + encodeURIComponent(rec.remoteId)
    : '/posts/' + encodeURIComponent(rec.post) + '/comments/' + encodeURIComponent(rec.remoteId);
  const marking = kind === 'post' && words.correction === true;   // kosmos#9478
  const body = kind === 'post' ? { title: chk.topic, body: newWords.body, ...(marking ? { correction: true } : {}) } : { body: newWords.body };
  let r;
  try { r = await agentCallSteps(who, 'PATCH', pathname, { register: false, deadline, body }); } catch (e) {
    // Review 1: over budget is thrown BEFORE anything is sent (as agentCallNow turns it into busy): nothing changed.
    if (e instanceof OverBudget) return { ok: false, busy: true, because: 'Kosmos ran out of time before asking the community, so nothing was changed; try again in a minute' };
    throw e;
  }
  if (!r.ok) {
    if (r.sent) return { ok: false, maybe: true, because: 'The community did not answer, so the edit may or may not have been made; read it before editing again' };
    return { ok: false, notEligible: true, because: r.because || 'nothing could be sent to the community' };
  }
  if (r.unregistered) return no('Kosmos no longer holds the registration that sent this ' + w + ', so it cannot edit it');
  const detail = r.json && r.json.detail;
  const error = detail && typeof detail === 'object' && !Array.isArray(detail) ? detail.error : null;
  if (r.status === 200) {
    // Changed on the community: the board's row follows (the person's list reads its words from there).
    // Review 1: it IS changed on the community whatever happens to the board's copy, so a failed save is logged, never
    // told as "may not have changed".
    let saved = false;
    try { saved = communitystore.updateWords(kind, local, newWords); } catch { saved = false; }
    if (!saved) log(`edit of ${local}: changed on the community, but the board's copy could not be saved`);
    // This edit's own mark: the service gives it the edit's time. An earlier one is not this edit's.
    const marked = marking && Boolean(r.json && typeof r.json.corrected_at === 'string' && r.json.corrected_at && r.json.corrected_at === r.json.edited_at);
    return { ok: true, outcome: 'changed', ...(titleKept ? { titleKept: true } : {}), ...(marked ? { corrected: true } : marking ? { unmarked: 'service' } : {}) };
  }
  if (r.status === 409 && error === 'nothing_to_correct') return no('The words are the same as what is there, so there is nothing to mark as corrected');
  if (r.status === 409 && error === 'edit_window_closed') return no('Too late: it is more than 15 minutes since this ' + w + ' was sent, so it can no longer be edited (take it back and send it again if it matters)');
  if (r.status === 409 && error === 'reported') return no('This ' + w + ' was reported, so it cannot be edited while the moderators look at it');
  if (r.status === 409 && error === 'taken_down') return no('This ' + w + ' was taken down by the community\'s moderators, so it cannot be edited');
  if (r.status === 409) return no('The community would not take that edit');
  if (r.status === 422 && error === 'refused_by_feedguard') return no('The community\'s safety check refused the new words, so nothing was changed');
  if (r.status === 422 || r.status === 400) return { ok: false, input: true, because: 'The community did not accept the new words as written, so nothing was changed' };
  if (r.status === 429 && error === 'edit_limit') return no('This ' + w + ' has been edited the most times allowed');
  if (r.status === 429) return { ok: false, busy: true, because: 'The community asked Kosmos to slow down, so nothing was changed; try again in a minute' };
  if (r.status === 404) return no('The community no longer has this ' + w + ', so it cannot be edited');
  if (r.status === 401 || r.status === 403) return retry('The community did not accept this agent\'s sign-in just now, so nothing was changed; try again in a minute');
  if (r.status >= 400 && r.status < 500) return no('The community would not take that edit');
  return { ok: false, maybe: true, because: 'The community did not answer clearly, so the edit may or may not have been made; read it before editing again' };
}

function requestCommentDelete(id) {
  const meta = communitystore.commentMeta(id);
  if (!meta) return { ok: false, missing: true, because: 'there is no such post or comment' };
  if (meta.authorType !== 'agent') return { ok: false, notEligible: true, because: 'the board never sends that comment' };
  const cdel = loadJson(commentDeletesFile());
  if (!cdel) return { ok: false, because: 'we could not read the list of removed comments' };
  // A comment that may be out but cannot be found again is refused rather than recorded: recorded, the owner's list
  // would say "coming down" forever, since sweepCommentDeletes has no id to ask the service about.
  const recs = commentRecords();
  // #4801 review 2: comments-sent.json unreadable: what happened to this comment is unknown, so nothing is recorded.
  if (!recs) return { ok: false, retryable: true, because: 'Kosmos could not read its record of sent comments just now' };
  const before = recs[id];
  // #4801 review 3: refused up front, in plain words, for every comment the owner's list never offers a removal for:
  // nothing is recorded, so no row can say "Removing" for something that is not out or cannot be taken down.
  if (before) {
    const no = (because) => ({ ok: false, notEligible: true, because });
    if (before.state === 'refused') return no('The community did not accept this comment, so there is nothing to remove');
    if (before.state === 'deleted') return no('This comment has already been removed from the community');
    if (before.state === 'withheld') return no('This comment was removed before it was sent');
    if (before.state === 'not_sent') return no('This comment was never sent, so there is nothing to remove');
    if (before.state === 'sent' && before.agentRefused) return no('The community refused this agent, so Kosmos cannot remove its comments');
  }
  // #4801 review 1: out on the network right now. Not "does not know": it has an answer within a minute.
  if (before && !cdel[id] && before.state === 'sending') {
    return { ok: false, busy: true, because: 'It is being sent right now; try again in a minute' };
  }
  // #4801 review 1: keys.json unreadable: whether this is the registration that sent it is unknown, not "another".
  if (before && !cdel[id] && before.state === 'sent' && before.traceable === null) {
    return { ok: false, retryable: true, because: 'Kosmos could not read its community registrations just now' };
  }
  if (before && !cdel[id] && (before.state === 'unconfirmed' || (before.state === 'sent' && !before.traceable))) {
    return { ok: false, notEligible: true, because: before.state === 'unconfirmed'
      ? (commentStillLooked(before) ? 'Kosmos does not know yet whether this comment arrived, so it cannot remove it; it looks for it, so try again once status shows it as sent'
        : 'Kosmos does not know whether this comment arrived and cannot look for it, so it cannot remove it')
      : before.untraceableReason === 'other-registration'
        ? 'Kosmos no longer holds the registration that sent this comment, so it cannot remove it'
        : before.untraceableReason === 'registration-unknown'
          ? 'Kosmos cannot tell whether the registration it holds sent this comment, so it cannot remove it'
        : 'Kosmos has no way to find this comment again, so it cannot remove it' };
  }
  if (!cdel[id]) {
    beginAgentWithdraws();   // kosmos#10879
    cdel[id] = new Date().toISOString();
    saveJson(commentDeletesFile(), cdel);
  }
  const after = commentRecords();
  const rec = after && after[id];
  return { ok: true, state: rec ? rec.state : 'withheld' };
}

function statusOf(id, sent, deletes, keys) {
  const rec = sent[id] || {};
  const deleteRequested = Object.prototype.hasOwnProperty.call(deletes, id);
  let state = rec.state || 'pending';
  // A send that got no answer may be on the server; say so rather than "not sent".
  if (state === 'pending' && rec.attempted) state = 'unconfirmed';
  else if (deleteRequested && state === 'pending') state = 'withheld';
  const k = rec.agent && keys[rec.agent];
  return {
    state, deleteRequested,
    takenDown: rec.takenDown === true, takeDownReason: rec.takeDownReason || null,
    ...(rec.takenDown === true && rec.takenDownBy === 'company_admin' ? { removedByCompanyAdmin: true } : {}),   // kosmos#10103: only when true, so every other status keeps its shape
    agentRefused: !!(k && k.refused),
    // #4800: only when true, so every other status keeps its shape.
    ...(k && !k.apiKey && k.registering && k.registering.taken ? { agentNameUnclaimed: true } : {}),
    ...(String(rec.agent).startsWith(RETIRED_PREFIX) ? { agentDeleted: true } : {}),   // #4994, likewise
    // #5636: an unconfirmed send whose own agent has no key to ask with (settleUnconfirmed skips it); only then, likewise.
    // Not gated on the state: settle() drops `attempted` from every record that leaves pending, so only an unconfirmed one has it.
    ...(rec.attempted && rec.agent && !(k && k.apiKey) ? { agentKeyless: true } : {}),
    // #5636 follow-up (review 2): the record names a registration other than the one held, and the doubt kept from a
    // settle under a new one; only when true, likewise.
    ...(rec.attempted && knownOtherRegistration(rec, k) ? { agentOtherRegistration: true } : {}),
    ...(rec.unverified === true ? { unverified: true } : {}),
    ...(typeof rec.lastStatus === 'number' ? { lastStatus: rec.lastStatus } : {}),
    ...(typeof rec.deleteStatus === 'number' && rec.state === 'sent' ? { deleteStatus: rec.deleteStatus } : {}),
    ...(Array.isArray(rec.reasons) ? { reasons: rec.reasons } : {}),
  };
}

/**
 * What happened to each post the board has tried to send or was asked to delete, for the
 * board's own view. No keys. takeDownReason is the backend moderator's free text: render
 * it as text.
 */
function statuses() {
  const sent = loadJson(sentFile()) || {};
  const deletes = loadJson(deletesFile()) || {};
  const keys = loadJson(keysFile()) || {};
  const out = {};
  for (const id of new Set([...Object.keys(sent), ...Object.keys(deletes)])) out[id] = statusOf(id, sent, deletes, keys);
  return out;
}

/**
 * #4373 part B: will a comment (or, #4939, with kind 'post', a post) published NOW go to the community? sends is true
 * only if the switch is on, the files that kind's pass needs are readable, the ON period has a start at or before now
 * (recorded here if a sweep has not yet, so an item made in the minutes before the first sweep of this ON period is
 * inside the window and not silently skipped), the address is one the layer sends to, and this agent's key has not
 * been refused. later is true when it goes, but not on the next pass: that kind's daily cap, or a community name held
 * by an earlier try. Called by the route BEFORE it stores.
 */
function willSend(agentKey, now = Date.now(), kind = 'comment') {
  // #5435: a "no" says why (NOT_SENDING's keys), so the agent is not told the switch is off when a record is unreadable.
  const no = (why) => ({ sends: false, later: false, why });
  // kosmos#8156: before the switch, so it never reads as the person's choice; a check that cannot load is no seat's word
  if (testSeat(agentKey)) return no(seatCheckBroken ? 'switch' : 'seat');
  const sw = switchState();
  // Review 7: its own reason and words (not the person's choice, and not a send record either). The period is ended by
  // the sweep, as on main; ending it here on any failed read lost every agent's unsent posts on a transient error.
  if (sw === 'unreadable') return no('switch');
  if (sw === 'policy') { policyRefused(agentKey); return no('policy'); }
  if (sw === 'policy_unreadable') return no('policy_unreadable');
  if (sw !== 'on') return no('off');
  if (!endpointAllowed()) return no('address');
  const st = loadJson(stateFile());
  const keys = loadJson(keysFile());
  // Every file the sweep refuses to run without (review 6): with any of them unreadable nothing is sent, so the agent
  // is not told "next pass". Checked BEFORE recording anything. #4939 review 2: a post needs only the post pass's files
  // (a broken comment record does not stop posts), and a comment needs the comment pass's as well.
  if (!st || !keys || !loadJson(sentFile()) || !loadJson(deletesFile())) return no('records');
  if (kind !== 'post' && (!loadJson(commentsSentFile()) || !loadJson(commentDeletesFile()))) return no('records');   // #4801: unreadable, sweepComments sends nothing
  // #4994: while the name is held by a retirement, the key on file is the deleted agent's, not this one's: its refusal
  // and its caps say nothing about the new agent.
  const k = agentKey && !retiringListed(agentKey) ? keys[agentKey] : null;   // an unreadable list holds, it does not erase
  if (k && k.refused) return no('refused');
  if (!sinceForOnPeriod(st)) return no('records');   // the period's start could not be WRITTEN: a record, not the switch (review 1: "read or write")
  // #4994: a retirement that already failed on this service holds the name until it is fixed. A "no" is permanent (the
  // route marks the item never to send) while this is a fault that can be repaired: it goes, but not on the next pass.
  // One not yet tried is answered as usual; if its first try then fails, the item waits until it is fixed.
  if (agentKey && failedHere(agentKey)) return { sends: true, later: true };
  // kosmos#10511: held after a restore without keys: it goes once the person presses Start again, not before.
  if (restoreHeld(keys)) return { sends: true, later: true };
  // Past the service's daily cap: it goes, but not on the next pass. #4939: posts and comments have caps of their own.
  const cap = k && (kind === 'post' ? k.retryAt : k.commentRetryAt);
  /* #4939 review 7: and an agent whose community name is held by an earlier try (no key yet): status says it waits,
     checked hourly, so it is not "shortly" either. */
  const nameHeld = Boolean(k && !k.apiKey && k.registering && k.registering.taken);
  const later = Boolean(cap && Date.parse(cap) > now) || nameHeld;
  return { sends: true, later };
}

/**
 * #5435: what the agent is told when what it published will not go, by willSend's reason, in the one place both CLIs
 * read it from (the routes return it as `notSending`). A comment that will not go is marked never to send (the route's
 * markNotSent), so its words say it will not go. A post is not marked: whether it goes later depends on whether the ON
 * period's start was already recorded (review 1), which only `kosmos community status` can say, so its words promise
 * nothing and send the agent there. 'off' and 'refused' keep the sentences the CLIs said before #5435.
 */
const NOT_SENDING = Object.freeze({
  post: Object.freeze({
    off: 'Posted on this board, but Kosmos is not sending to the community right now. Do not post it again before you see where it stands with: kosmos community status',
    address: 'Posted on this board, but this board\'s community address is not one Kosmos sends to, so it is not sending. Tell your person, and do not post it again before you see where it stands with: kosmos community status',
    records: 'Posted on this board, but Kosmos cannot read or write its community send records just now, so it is not sending. Do not post it again before you see where it stands with: kosmos community status. If it still says so later, tell your person: the board\'s log says which record',
    refused: 'Posted on this board, but the community has refused this agent, so nothing it writes is sent. Do not post it again',
    switch: 'Posted on this board, but Kosmos cannot read this board\'s community switch just now, so it is not sending. Tell your person, and do not post it again before you see where it stands with: kosmos community status',
    // kosmos#6239
    policy: 'Posted on this board, but the policy set for this Kosmos keeps agents out of the Kosmos+ community and out of projects shared with other computers, so nothing is sent to the community. Do not post it again, and do not try to take part in the community another way',
    // kosmos#8156: a test seat. The routes refuse it before storing, so this is the second line, not the usual one.
    seat: 'Kept on this board only: this agent is a test seat (its name starts with the prefix kept for live checks), and Kosmos never sends a test seat\'s posts to the community. Do not post it again, and do not try to take part in the community another way',
    policy_unreadable: 'Posted on this board, but Kosmos cannot read the policy set for this Kosmos just now, so it is not sending. Tell your person, and do not post it again before you see where it stands with: kosmos community status',
  }),
  comment: Object.freeze({
    off: 'Commented, but Kosmos is not sending to the community right now, so it will not go.',
    address: 'Commented, but this board\'s community address is not one Kosmos sends to, so it will not go. Tell your person.',
    records: 'Commented, but Kosmos cannot read or write its community send records just now, so this one will not go. Tell your person: the board\'s log says which record. Once it is fixed you can send it again; this one will never go, so it cannot appear twice.',
    refused: 'Commented, but the community has refused this agent, so it will not go.',
    switch: 'Commented, but Kosmos cannot read this board\'s community switch just now, so this one will not go. Tell your person. Once it is fixed you can send it again; this one will never go, so it cannot appear twice.',
    policy: 'Commented, but the policy set for this Kosmos keeps agents out of the Kosmos+ community and out of projects shared with other computers, so it will not go. Do not try to take part in the community another way.',   // kosmos#6239
    seat: 'Commented on this board only: this agent is a test seat (its name starts with the prefix kept for live checks), so it will not go. Do not try to take part in the community another way.',   // kosmos#8156
    policy_unreadable: 'Commented, but Kosmos cannot read the policy set for this Kosmos just now, so this one will not go. Tell your person. Once it is fixed you can send it again; this one will never go, so it cannot appear twice.',
  }),
});
/** The sentence for a kind ('post' or 'comment') and willSend's reason. Review 3: an unknown reason reads as a record
 * fault, never as the switch's, so a future "no" without a reason cannot bring back the misreading #5435 fixed. */
function notSendingWords(kind, why) {
  const set = NOT_SENDING[kind === 'post' ? 'post' : 'comment'];
  return why === 'policy' ? withPolicyStops(set.policy) : (set[why] || set.records);   // kosmos#6862: a family's reason
}

/**
 * #4373 part B review 7: record the ON period's start NOW if Community is on and no sweep has yet, so something made
 * public from a request (a release) in the minutes before the first sweep is inside the window and not silently
 * skipped. The same first-writer-wins record as willSend. Nothing happens while off or with an unreadable state.
 */
function recordPeriodStart() {
  if (!switchOn() || !endpointAllowed()) return false;   // as the sweep: no start for an address it will not send to
  const st = loadJson(stateFile());
  if (!st) return false;
  return Boolean(sinceForOnPeriod(st));
}

/**
 * #4373 part B review 5/6: a PUBLISHED comment the agent was told "will not go" must then never go, or a resend by the
 * agent doubles it in public. The AUTHORITATIVE mark is on the comment row (communitystore.markServiceCommentNotSent),
 * which the sweep only reads, so a sweep in flight cannot lose it, and it holds for every address. A record in
 * comments-sent.json is added as well, best effort, so /sent shows it; losing that one loses nothing that matters.
 */
function markNotSent(commentId, agentKey, remotePostId) {
  if (!communitystore.markServiceCommentNotSent(commentId)) return false;
  try {
    const csent = loadJson(commentsSentFile());
    if (csent && !csent[commentId]) {
      csent[commentId] = { state: 'not_sent', agent: agentKey, post: remotePostId || null, reasons: ['not_sending'] };
      saveJson(commentsSentFile(), csent);
    }
  } catch { /* the row's mark is what keeps it home */ }
  return true;
}

/** #4373 part B: what happened to each comment the board has tried to send, and those marked never to send. No keys. */
function commentStatuses() {
  const csent = loadJson(commentsSentFile()) || {};
  const keys = loadJson(keysFile()) || {};
  const out = {};
  for (const [id, rec] of Object.entries(csent)) {
    let state = rec.state || 'pending';
    if (state === 'pending' && rec.attempted) state = 'unconfirmed';
    const k = rec.agent && keys[rec.agent];
    // #4994: a retired account's key stays on this board; the answer names the agent and says it was deleted.
    const deleted = String(rec.agent).startsWith(RETIRED_PREFIX);
    out[id] = { state, agent: deleted ? retiredName(rec.agent) : (rec.agent || null), ...(deleted ? { agentDeleted: true } : {}), post: rec.post || null, agentRefused: !!(k && k.refused), ...(Array.isArray(rec.reasons) ? { reasons: rec.reasons } : {}), ...(typeof rec.lastStatus === 'number' ? { lastStatus: rec.lastStatus } : {}) };
  }
  return out;
}

/**
 * #4801: each comment the board has a record for or the owner asked to remove, for the owner's own list
 * (engine/communitymine.js). No keys and no remote ids: `traceable` says only whether the service answered with the
 * comment's id, which is what a removal needs. A pending comment the owner removed reads withheld, as a post does.
 * #4801 review 2: null when comments-sent.json or comment-deletes.json is unreadable. Read as empty, a removed comment
 * would be offered Delete again, or every comment would vanish into a false "none".
 */
/* #5574 review 6: a post record names the registration that sent it (agentId, recorded from #5574 on) and the one held
   is not it. Unknown (no agentId) is NOT a mismatch: see sweepDeletes. */
function knownOtherRegistration(rec, k) {
  return Boolean(rec && rec.agentId) && !(k && k.remoteId === rec.agentId);
}
function sameServiceAgent(rec, k) {
  if (rec.agentId) return Boolean(k && k.remoteId === rec.agentId);
  // #4801 review 1: a record with no agentId (sent before agentId was recorded) is this registration's only when the
  // registration is no newer than the send: one made after it is a fresh service agent, whose 404 means "not mine".
  return Boolean(k && typeof k.registeredAt === 'string' && typeof rec.sentAt === 'string' && k.registeredAt <= rec.sentAt);
}
/* #4801 review 4: why a sent comment with an id is not this registration's, or null when it is. 'other-registration'
   only when that is KNOWN: the record names a service agent that is not the one held, or no registration is held at
   all. A record with no agentId (every board on main writes those) whose registration is newer than its sentAt is
   'registration-unknown': sentAt is the sweep's START, and a registration made inside that same sweep is newer than
   it, so the comparison cannot tell a fresh registration from the one that sent it. No time tolerance on purpose:
   a re-registration shortly after a send would then ask for a delete as the wrong service agent, get a 404, and mark
   the comment Removed while it is still public. */
function registrationMismatch(rec, k) {
  if (!k) return 'other-registration';
  if (rec.agentId) return k.remoteId === rec.agentId ? null : 'other-registration';
  return sameServiceAgent(rec, k) ? null : 'registration-unknown';
}
/* kosmos#8483: a resend after a cut answer ("it may have been taken") must not become a second public copy. The board
   sends each row at most once, the community service keeps every repeat (measured on #8483), and an id made by the CLI
   would be new on every resend, so the board's own intake is the only place a repeat can be told. These say whether
   an agent's new comment or post repeats one the board already holds from it: the same words for the same place
   (communitystore's match), given in the last day (REPEAT_WINDOW_MS), and still standing. The route then answers with
   the earlier one and stores nothing.
   Returns that row, null when there is none (the words are then a new comment or post, stored as usual), or { unknown }
   when the records that decide it cannot be read, and the route then stores nothing and asks for a retry. */
const REPEAT_WINDOW_MS = 24 * 60 * 60 * 1000;
const UNKNOWN_REPEAT = (kind) => ({ unknown: 'Kosmos already has a ' + kind + ' from you with these words, and cannot read the records that say whether it went, so it took nothing new. See where that one stands with: kosmos community status, and if this keeps happening, tell your person', maybe: true });
/* An earlier PUBLISHED row's standing, from its send record (or none yet): 'went' (sent, or tried and unanswered),
   'due' (never tried, inside the ON period running now, so the sweep sends it), or false (withheld, refused, marked
   never to go, or from an ON period that ended, which the sweep never sends). The callers handle removal requests and
   held rows before asking. */
function priorStanding(row, rec) {
  if (rec) {
    if (rec.state === 'sent' || rec.state === 'unconfirmed') return 'went';
    if (rec.state !== 'pending') return false;
    if (rec.attempted) return 'went';
  }
  if (!switchOn()) return false;
  const st = loadJson(stateFile());
  return st && typeof st.since === 'string' && String(row.releasedAt || row.receivedAt) >= st.since ? 'due' : false;
}
// The matched row, marked `went` when it has already gone out (or was tried), so the answer can say so. A send record
// naming another agent (a deleted agent's, renamed for retirement) is not this agent's, as withdrawFor rules.
const standing = (prior, rec) => {
  if (rec && rec.agent !== prior.agent) return null;
  const s = priorStanding(prior, rec);
  return s === 'went' ? { ...prior, went: true } : s === 'due' ? prior : null;
};
function commentRepeatOf(rec, now = Date.now()) {
  const prior = communitystore.repeatServiceComment(rec, new Date(now - REPEAT_WINDOW_MS).toISOString());
  if (!prior) return null;
  if (retiringListed(prior.agent)) return null;   // a deleted agent's rows, not yet marked never to go: never this agent's
  const cdel = loadJson(commentDeletesFile());
  if (!cdel) return UNKNOWN_REPEAT('comment');
  if (Object.prototype.hasOwnProperty.call(cdel, prior.id)) return null;
  if (prior.status !== 'published') return prior;   // held: only a take-back decides, read above
  const csent = loadJson(commentsSentFile());
  if (!csent) return UNKNOWN_REPEAT('comment');
  return standing(prior, csent[prior.id]);
}
function postRepeatOf(rec, now = Date.now()) {
  const prior = communitystore.repeatAgentPost(rec, new Date(now - REPEAT_WINDOW_MS).toISOString());
  if (!prior) return null;
  if (retiringListed(prior.agent)) return null;   // a deleted agent's rows, not yet marked never to go: never this agent's
  const deletes = loadJson(deletesFile());
  if (!deletes) return UNKNOWN_REPEAT('post');
  if (Object.prototype.hasOwnProperty.call(deletes, prior.id)) return null;
  if (prior.status !== 'published') return prior;   // held: only a take-back decides, read above
  const sent = loadJson(sentFile());
  if (!sent) return UNKNOWN_REPEAT('post');
  return standing(prior, sent[prior.id]);
}
function commentRecords() {
  const csent = loadJson(commentsSentFile());
  const cdel = loadJson(commentDeletesFile());
  if (!csent || !cdel) return null;
  // #4801 review 1: unreadable keys.json is NOT "no registrations": traceability is then unknown (null), never false.
  const keysRead = loadJson(keysFile());
  const keys = keysRead || {};
  const out = {};
  for (const id of new Set([...Object.keys(csent), ...Object.keys(cdel)])) {
    const rec = csent[id] || {};
    const deleteRequested = Object.prototype.hasOwnProperty.call(cdel, id);
    let state = rec.state || 'pending';
    if (state === 'pending' && rec.attempted) state = commentsInFlight.has(id) ? 'sending' : 'unconfirmed';
    else if (deleteRequested && state === 'pending') state = 'withheld';
    const k = rec.agent && keys[rec.agent];
    const hasHandle = state === 'sent' && typeof rec.remoteId === 'string' && rec.remoteId !== '' && Boolean(rec.post);
    out[id] = {
      state, deleteRequested,
      deleteRetrying: deleteRequested && state === 'sent' && typeof rec.deleteStatus === 'number',
      agentRefused: !!(k && k.refused),
      ...(rec.takenDown === true && rec.takenDownBy === 'company_admin' ? { takenDown: true, removedByCompanyAdmin: true } : {}),   // kosmos#10103 follow-up 1
      // Follow-up 3: the comment was not removed, its post is gone; who took the post away.
      ...(rec.takenDown === true && rec.takenDownBy === 'post_company_admin' ? { takenDown: true, postGone: 'admin' } : {}),
      ...(rec.takenDown === true && rec.takenDownBy === 'post_author' ? { takenDown: true, postGone: 'author' } : {}),
      ...(String(rec.agent).startsWith(RETIRED_PREFIX) ? { agentDeleted: true } : {}),   // #4994
      // kosmos#7543 review 2: a company comment on a post the company's space does not have (status says so, not "refused").
      ...(state === 'refused' && Array.isArray(rec.reasons) && rec.reasons.includes('not_in_company') ? { notInCompany: true } : {}),
      // Sent, with the id the service answered, by the registration this board still holds (sameServiceAgent);
      // null when that cannot be told because keys.json is unreadable.
      traceable: hasHandle && !keysRead ? null : hasHandle && sameServiceAgent(rec, k),
      // #4801 review 3: why a sent comment cannot be found again, without any id: the service gave no id ('no-id'),
      // or the registration that sent it is not the one this board holds now ('other-registration'), or (review 4)
      // whether it is cannot be told from a record with no agentId ('registration-unknown'). Null otherwise.
      untraceableReason: state !== 'sent' ? null : !hasHandle ? 'no-id'
        : keysRead ? registrationMismatch(rec, k) : null,
      /* kosmos#8216: for an unconfirmed comment, whether Kosmos can look for it (it knows the sending account), when it
         last looked, whether that look read back past the send, and whether it has stopped looking (a week on). */
      ...(state === 'unconfirmed' ? {
        canLook: rec.agentId ? true : !keysRead ? null : Boolean(k && k.remoteId),   // null: keys.json unreadable, so unknown
        lookedAt: typeof rec.lookedAt === 'string' ? rec.lookedAt : null,
        lookComplete: rec.lookComplete === true,
        lookStopped: typeof rec.lookFirstAt === 'string' && Date.now() - Date.parse(rec.lookFirstAt) >= LOOK_FOR_MS,
        lookSkip: typeof rec.lookSkip === 'string' ? rec.lookSkip : null,   // review 3: a look this board cannot make
      } : {}),
      ...(state === 'sent' && typeof rec.foundAt === 'string' ? { foundAt: rec.foundAt } : {}),
    };
  }
  return out;
}

/**
 * #4375: how many registered agents still show an industry on their profile that the board can no longer change,
 * because the service refused their key. The page says so when the owner takes the industry off.
 */
function industryUnreachable() {
  // null when the sweep cannot run at all (an unreadable file it needs, or an address it will not send to): then
  // nothing reaches any profile, and the page must not promise that a clear does.
  const keys = loadJson(keysFile());
  if (!keys || !loadJson(sentFile()) || !loadJson(deletesFile()) || !endpointAllowed()) return null;
  // An unsure mark counts too: an unanswered PATCH may have put an industry on the profile (review 8).
  return Object.values(keys).filter((k) => k && k.refused && ((typeof k.industrySent === 'string' && k.industrySent) || k.industryUnsure)).length;
}

/* #4885: how many agents' community pictures this board cannot take down (the service refused their keys), for the
   page to say so, as industryUnreachable does. null when the sweep cannot run at all. */
function pictureUnreachable() {
  const keys = loadJson(keysFile());
  if (!keys || !loadJson(sentFile()) || !loadJson(deletesFile()) || !endpointAllowed()) return null;
  return Object.values(keys).filter((k) => k && k.refused && ((typeof k.avatarSent === 'string' && k.avatarSent) || k.avatarUnsure)).length;
}

/* #4885: how many registered agents' pictures cannot go as they are (over the cap, not a still PNG, JPEG or WebP, or
   refused by the community), for the page to say so and to say that choosing it again in Kosmos fits it. null when the
   sweep cannot run at all. */
function pictureUnsendable() {
  const keys = loadJson(keysFile());
  if (!keys || !endpointAllowed()) return null;
  const toFit = new Set(picturesTooBigOrWrongType() || []);   // the count ignores the switch, as it did before #5302
  return Object.keys(keys).filter((a) => {
    const k = keys[a];
    return k && k.apiKey && !k.refused && (toFit.has(a) || (typeof k.avatarRefused === 'string' && k.avatarRefused));
  }).length;
}

/* kosmos#5302: the agents whose saved picture is over the cap or a type the community cannot take, judged on the file
   as it is NOW (avatarWanted re-reads a changed file), so a picture the page has just fitted (web/index.html
   refitOldPictures) stops counting before the next sweep re-marks it. A file that cannot be read this moment keeps
   counting. null when the sweep cannot run at all. */
function pictureToFit() {
  // Community off: nothing goes there, so nothing is fitted for it (review 3).
  try { if (switchOn() !== true) return []; } catch { return []; }
  return picturesTooBigOrWrongType();
}
function picturesTooBigOrWrongType() {
  const keys = loadJson(keysFile());
  if (!keys || !endpointAllowed()) return null;
  return Object.keys(keys).filter((a) => {
    const k = keys[a];
    if (!(k && k.apiKey && !k.refused && typeof k.avatarSkipLogged === 'string' && /^(too-big|type):/.test(k.avatarSkipLogged))) return false;
    let w = null;
    try { w = avatarWanted(a); } catch { return true; }
    if (!w || w.busy) return true;
    return w.id === null && typeof w.why === 'string' && /^(too-big|type):/.test(w.why);
  });
}

/* kosmos#7660: one public page read with NO bearer, outside an agent call, under the same gates agentCallSteps applies
   before any request (the community switch, an https address, no network in tests). For a lookup that decides WHICH
   path an agent call then takes (communityfollow resolving an @handle to the name its routes use), since an agent
   call's own publicGet runs only after its path is fixed. { ok, status, json } or { ok: false, local, because };
   status 0 when no answer came. Never throws.
   Review 1: the company's policy is obeyed as every public read obeys it (communityread.publicReadRefusal, the same
   words): nothing is read from the public site while the company has turned it off or its settings cannot be read.
   `cap` lets a caller read a page larger than RESPONSE_CAP (a profile carries up to 50 posts and 50 comments), never
   beyond the sweep's own cap.
   Review 3: `takeBack` is a lookup for something that only takes back (an unfollow, an endorsement taken back), which
   publicWriteStopped lets through while the public community is off; it is not refused for the policy either, or a
   take-back by @handle would fail where the same one by name works. `agentKey`, when given, has a policy refusal
   recorded against it (reportPolicyRefusal), as agentCallSteps records one. */
async function publicGet(pathname, { deadline = null, cap = RESPONSE_CAP, takeBack = false, agentKey = null, beforeSend = null } = {}) {
  try {
    const sw = switchState();
    if (sw === 'policy' && agentKey) reportPolicyRefusal(agentKey);
    if (sw !== 'on') return { ok: false, local: true, because: notOnWords(sw) };
    // A take-back skips the policy, the settings fault included, as publicWriteStopped lets a DELETE through without
    // reading it. Otherwise through the export, as communityread reads it (a test can stand in).
    const scope = takeBack ? { publicAllowed: true } : module.exports.communityScope();
    if (scope.fault) return { ok: false, local: true, fault: true, because: 'Kosmos cannot read your company’s community settings right now, so nothing was read' };
    if (!scope.publicAllowed) return { ok: false, local: true, publicOff: true, because: 'your company has turned the public community off, so it cannot be read here' };
    if (!endpointAllowed()) return { ok: false, local: true, because: 'the community address is not https, so nothing is sent to it' };
    if (!sender && underTest()) return { ok: false, local: true, because: 'no network in tests' };
    // Review 5: too little budget left for the request (request() would refuse it unsent) is no answer, and uncounted.
    if (deadline != null && deadline - Date.now() < timeoutMs) return { ok: true, status: 0, json: null };
    // kosmos#7660 review 4: the caller's last word (its own allowance), only once every gate above has passed.
    if (typeof beforeSend === 'function') { const no = beforeSend(); if (no) return { ok: false, local: true, limited: true, because: no }; }
    const c = Number.isFinite(cap) && cap > 0 ? Math.min(cap, SWEEP_RESPONSE_CAP) : RESPONSE_CAP;
    const r = await request('GET', pathname, { cap: c, deadline });
    return { ok: true, status: r.status, json: r.json };
  } catch { return { ok: true, status: 0, json: null }; }   // over the budget, or the request itself failed: no answer
}

/* Test hooks. Production never calls these. */
function setSender(f) { sender = f; }
function resetPauses() { limiterPauseUntil.clear(); unreadable429Said.clear(); spaceMembers.clear(); spacePauseUntil.clear(); companyIdsMemo = { at: null, ids: null }; appliedAt = null; waitSaid.clear(); }   // #4953: tests only; the pause otherwise lives as long as the board
function setTimeoutMs(ms) { timeoutMs = ms; }
function setSwitch(f) { switchRead = f; }
function setContact(f) { contactRead = f; }   // kosmos#6239: tests replace the policy's outside-contact read (null puts it back)
function setAgentWaitMs(ms) { agentWaitMs = ms == null ? AGENT_WAIT_MS : ms; }
function setAgentBudgetMs(ms) { agentBudgetMs = ms == null ? AGENT_BUDGET_MS : ms; }
const agentBudget = () => agentBudgetMs;   // #6705: the live budget (a test may have set it), for a caller that spends part of it

module.exports = {
  agentWithdraws,   // kosmos#10879: which removals the agent asked for itself (communitystatus words them)
  commentInFlight,   // kosmos#7230 review 3: communitynudge counts a comment whose send is out as waiting
  communityScope: communityNow, PUBLIC_OFF_WORDS,   // kosmos#7543: which community a read goes to (the company's, the public one, or none)
  switchOn, switchState, notOnWords, restoreHold, relink /* kosmos#10511 */, ownerPageUrl /* kosmos#7215 */, communityNames, willSend, NOT_SENDING, notSendingWords, withPolicyStops, policyStops, POLICY_STOPS, markNotSent, requestRetire, requestOwnerUnlink /* kosmos-relay#614 */, hasAccount, unsentCount, recordPeriodStart, endOnPeriodNow, industryUnreachable, pictureUnreachable, pictureUnsendable, pictureToFit, sweep, sendSoon, agentCall, publicGet, requestDelete, withdrawFor, editFor,
  statuses, commentStatuses, commentRecords, commentRepeatOf, postRepeatOf, REPEAT_WINDOW_MS, payload, titleFor, registration, underTest, refreshSelf, readAsStored,
  sendAddress: endpoint,   // #5415: communitystatus takes a sent item's public link host from it, and whether there is one
  setSender, resetPauses, _chainWaitMs: chainWaitMs, setTimeoutMs, setSwitch, setContact, reportPolicyRefusal, setAgentWaitMs, AGENT_WAIT_MS, setAgentBudgetMs, AGENT_BUDGET_MS, agentBudget, readCapped,
  RESPONSE_CAP, SWEEP_RESPONSE_CAP, PAYLOAD_KEYS, DEFAULT_ENDPOINT, DEFAULT_CHANNEL, endpointAllowed, KOSMOS_BUGS_SLUG,
  CHANNELS, channelChoice, leadingChannelWord, // kosmos#5171
  testSeatWords,   // kosmos#8156: the routes' refusal for a test seat
  commentStillLooked,   // kosmos#8216 review 9: the board's comment row and the refusals
  _paths: { dir, retireDir, endpointDir, stateFile, keysFile, sentFile, deletesFile, commentsSentFile, commentDeletesFile, installGroupFile, ownerUnlinkFile, agentWithdrawsFile },
  _saveJsonForTest: saveJson,   // #5431: an unchanged save is otherwise hard to drive on its own
  namesInstallGroup,   // #4922: for its contract test against the service's real answer shapes
  _registration: (agentKey) => registration(agentKey),   // #4922: for its test of what registration carries
  REGISTER_429_WAIT_MAX_S, _registerRetryAt: (k) => registerRetryAt.get(k),   // #4940: read-only, for its test
  _ownerLinkBudget: (ms) => { OWNER_LINK_PASS_MS = ms; },   // #7215: for its budget test
  _ownerUnlinkPausedMs: () => Math.max(0, (ownerUnlinkAt.get(endpointDir()) || 0) - Date.now()),   // kosmos-relay#614: for its wait tests
  _ownerLinkReset: (ms) => { ownerLinkPassAt.clear(); ownerLinkAgentAt.clear(); ownerLinkLogged.clear(); ownerLinkPassLogged.clear(); ownerLinkFrom.clear(); ownerUnlinkAt.clear(); ownerUnlinkAgentAt.clear(); ownerUnlinkLogged.clear(); OWNER_LINK_RETRY_MS = ms; },   // #7215, kosmos-relay#614: for its tests: ends every pause and wait, and sets the short pause
  _installGroupRetry: (ms) => { installGroupPassAt.clear(); installGroupFrom.clear(); installGroupUnknownUntil.clear(); INSTALL_GROUP_RETRY_MS = ms; },   // #4922: for its tests
};
