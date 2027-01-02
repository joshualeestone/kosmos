'use strict';
/**
 * kosmos#5531 (Enterprise E0.2, umbrella #5529): enroll ONE Kosmos (a world) on this computer into a company, with
 * the consent stated before anything binds. The coordinator side is #5530 (E0.1); its routes and shapes are contract
 * v1.3, agreed 2026-10-07 with the coordinator's owner (orgs-5530.md on kosmos-relay).
 *
 * 🔑 THE UNIT IS THE WORK KOSMOS, NOT THE PERSON (#5529 decision 1). Only the enrolled world enrolls, refreshes, backs
 * up and holds the keys. Since the kosmos#5532 widening (Josh, #admin 2026-10-09 08:43: everything on a work computer
 * is company property), the enrolled world's rollup also carries the OTHER Kosmoses on this computer, each under its
 * own opaque id, and ONLY while the accepted words name every Kosmos on this computer (NAMES_EVERY_KOSMOS below), and
 * never one that is itself enrolled (it may be another company's: engine/orgrollup.js sendOthers). The rest holds
 * three ways:
 *   - each world keeps its own data root (engine/worlds.js), so its id file and enrollment record live inside it and
 *     no other world can read or write them;
 *   - the world is named to the coordinator only by an OPAQUE id minted here (random, never the world's name, which
 *     can be personal), and only by the world being enrolled. Every request is ALSO signed by this Kosmos's Kosmos+
 *     identity (engine/remote.js, its key in <world root>/remote), which is stable across a retired world id;
 *   - mayReport() is the gate every later sender (E0.3 telemetry, E0.6 backup) must pass: this world is the enrolled
 *     one (isEnrolledHere: its record names its own id; refresh() clears the record the moment the coordinator names a
 *     different world or says this account is no longer a member) AND the consent was accepted on this computer.
 *
 * 🔑 NOTHING BINDS BEFORE CONSENT. preview(code) asks the coordinator what the code is for and returns the consent
 * words it sends (so every board shows the same words, changed without an app release). It uses no code and makes no
 * membership. enroll(code, accepted) sends nothing at all unless `accepted === true`: declining is no request.
 *
 * Best-effort by contract: nothing here throws. Each call resolves to { ok: true, ... } or { ok: false, because }.
 * Signed through the tunnel's mac-request verb (engine/remote.js macRequest); the board holds no key.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROUTES = Object.freeze({
  redeem: '/v1/mac/org/redeem',
  enroll: '/v1/mac/org/enroll',
  leave: '/v1/mac/org/leave',
  status: '/v1/mac/org/status',   // a POST read with {}: the tunnel signs only POSTs with a JSON body (contract v1.2)
});
const WORLD_ID_FILE = 'org-world-id';
const ENROLLMENT_FILE = 'org-enrollment.json';
/* A join's outcome is settled as NOT made only once the marker is this old: a status read sooner can come before the
   company saved the join (review 29). A join found made here is recorded at once. */
const SETTLE_AFTER_MS = 2 * 60 * 1000;
const JOIN_UNKNOWN_FILE = 'org-join-unknown.json';   // { at, consentHash, move }: a join whose outcome is not known yet (review 25)
const LEAVE_REFUSED_FILE = 'org-leave-refused.json';   // { at, name }: a retried leave was refused as the last admin (the screen says so once)
const STOPPED_FILE = 'org-stopped.json';   // { at, name, kind } (kind since #6567): the company stopped naming this world (the screen says so once)
const LEAVE_PENDING_FILE = 'org-leave-pending';   // a leave the company has not confirmed yet; retried on start and hourly
const NAME_MAX = 120;      // a company name or slug, as the page shows it
const LINE_MAX = 300;      // one consent line
const LINES_MAX = 24;      // lines in one consent list (kosmos#10903: was 12; a list cut here records no consent, see servedHash)
const WORLD_ID = /^[0-9a-f]{32}$/;
/* A code is typed or pasted by a person (or comes from the join link's #code=). Kept to a bounded, plain shape so
   nothing else is ever signed and sent in its place. */
const CODE = /^[A-Za-z0-9_-]{6,128}$/;
/* kosmos#11198: an invite Kosmos+ said is waiting for this account, sent where a code goes. A code has no colon. */
const INVITE_ID = /^[0-9a-f]{24}$/;
const INVITE_BY_ID = /^invite:[0-9a-f]{24}$/;
const joinsBy = (code) => typeof code === 'string' && (CODE.test(code.trim()) || INVITE_BY_ID.test(code.trim()));
const INVITES_MAX = 5;

function storeRoot(opts) {
  if (opts && opts.root) return opts.root;
  return require('./store').ROOT;
}
function remoteFor(opts) {
  if (opts && opts.remote) return opts.remote;
  try { return require('./remote'); } catch { return null; }
}

/* This world's opaque id: read, or minted once and kept in this world's own data root. Written whole (temp, then
   rename) with owner-only permission. Null when the root cannot be written (then nothing is sent). */
function worldId(opts) { return mintedId(opts, WORLD_ID_FILE); }
/* kosmos#5532 widening (board review 7): the id this Kosmos is reported under when it is ANOTHER Kosmos in the
   enrolled one's rollup. Separate from worldId on purpose: if this Kosmos later enrolls itself, with this company or
   another, the id it enrolls under was never sent anywhere, so a company cannot match its enrollment to its sibling
   reports. It is one id per Kosmos, not per company (board review 13): two Kosmoses enrolled to two companies on one
   computer report a third under the same sibling id, which tells them no more than the computer print they share. */
const SIBLING_ID_FILE = 'org-sibling-id';
function siblingId(opts) { return mintedId(opts, SIBLING_ID_FILE); }
function mintedId(opts, name) {
  const root = storeRoot(opts);
  const file = path.join(root, name);
  try {
    const have = fs.readFileSync(file, 'utf8').trim();
    if (WORLD_ID.test(have)) return have;
  } catch { /* not minted yet */ }
  const id = crypto.randomBytes(16).toString('hex');
  try {
    fs.mkdirSync(root, { recursive: true });
    writeWhole(file, id + '\n');
    return id;
  } catch { return null; }
}

/* kosmos#5532 widening (board review 9): whether this world may belong to a company, on the evidence of its files, not
   their contents: an enrollment record, a join whose outcome is unknown, or a leave not yet confirmed. A file that
   exists but cannot be read or parsed counts (readEnrollment would answer null for it, which reads as free). Only no
   such file at all is "not enrolled". */
function holdsEnrollment(opts) {
  for (const f of [ENROLLMENT_FILE, JOIN_UNKNOWN_FILE, LEAVE_PENDING_FILE]) {
    try { fs.statSync(path.join(storeRoot(opts), f)); return true; } catch (e) { if (!e || e.code !== 'ENOENT') return true; }
  }
  return false;
}

/* The company this world is enrolled to, as last confirmed by the coordinator, or null. */
function readEnrollment(opts) {
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), ENROLLMENT_FILE), 'utf8'));
    if (!rec || typeof rec !== 'object' || !rec.org || typeof rec.org.id !== 'string' || !WORLD_ID.test(rec.world || '')) return null;
    return rec;
  } catch { return null; }
}
/* #5683 review 38: the agent-events state is marked withdrawn WHERE reporting stops, not only when the board's
   timer next notices (a Leave started and refused inside one timer interval wrote the SAME record back, and the
   refusals made in between were sent). Called on every clear and on every record written with no accepted words.
   It writes only a state that was reporting; never fails the caller. */
function eventsStopped(opts) {
  try { require('./agentevents').markWithdrawn(storeRoot(opts)); } catch { /* the board's timer and tick also look */ }
}
function writeEnrollment(rec, opts) {
  writeWhole(path.join(storeRoot(opts), ENROLLMENT_FILE), JSON.stringify(rec) + '\n');
  /* Marked once a record with no accepted words HAS landed (review 40: marked before, a write that then failed left
     the words in place and the state withdrawn). Write and mark are synchronous, so no tick runs in between. */
  if (!rec || typeof rec.consentHash !== 'string' || !/^[0-9a-f]{64}$/.test(rec.consentHash)) eventsStopped(opts);
}
/* The world id, the enrollment record and the small marker files are all written whole through here (review 35: a
   torn pending leave would still count as pending but lose its undo flag and the consent it carries). #5434 slice 15:
   through securewrite.writeSecret (flushed before the rename, the folder after on POSIX; a unique `wx` temp; exact
   0600), so a crash cannot leave one at full length but zero-filled (#5431). atomicOnly: a failed save leaves the old
   file. Throws, as before. */
function writeWhole(file, text) {
  require('./securewrite').writeSecret(file, text, 0o600, { atomicOnly: true });
}
const policyMod = (opts) => (opts && opts.orgpolicy) || require('./orgpolicy');

/* #6232 review 10: told when a refresh ends an enrollment here (with that Kosmos's root): the company's clear answer, or
   no id of its own. Every caller of refresh (the hourly ask, a refused rollup or agent event) reaches it, so the board
   hands its agents the change whichever one caught the removal. A pending Leave sent again inside refresh ends
   without telling: the board's ask hands that over itself (server.js orgEnrollRefresh); a rollup or agent event
   cannot reach that branch, since nothing reports while a Leave is pending (mayReport). Review 11: NOT on a Leave's clear, which runs before
   the company answers and is undone when it refuses (last admin); the Leave route hands the agents the outcome itself.
   A listener's failure never stops an ending; listeners are called synchronously (a promise one returns is not awaited). */
const ENDED_LISTENERS = new Set();
function onEnrollmentEnded(fn) { if (typeof fn === 'function') ENDED_LISTENERS.add(fn); return () => ENDED_LISTENERS.delete(fn); }
function tellEnded(opts) { for (const fn of ENDED_LISTENERS) { try { fn(storeRoot(opts)); } catch { /* a listener never stops an ending */ } } }
function clearEnrollment(opts) {
  try { fs.rmSync(path.join(storeRoot(opts), ENROLLMENT_FILE), { force: true }); } catch { /* already gone */ }
  // #5534 review 1: every end of an enrollment comes through here, so the company's policy ends with it.
  try { policyMod(opts).clear(); } catch { /* best effort */ }
  eventsStopped(opts);   // #5683 review 38/40: once the record is gone (synchronous: no tick runs in between)
}

/* This world's id if it was ever minted; never mints (the gate and a page read must not write). */
function readWorldId(opts) {
  try { const have = fs.readFileSync(path.join(storeRoot(opts), WORLD_ID_FILE), 'utf8').trim(); return WORLD_ID.test(have) ? have : null; } catch { return null; }
}
/* "Is this the work Kosmos": true only for the world whose own record names its own id. NOT the sender gate (that is
   mayReport, below, which also needs the consent recorded here). As fresh as the last refresh (hourly, #6232), so the
   coordinator must also refuse a report from a world it no longer names (E0.3, E0.6). */
function isEnrolledHere(opts) {
  const rec = readEnrollment(opts);
  if (!rec) return false;
  const id = readWorldId(opts);
  return !!id && rec.world === id;
}
/* 🛑 THE GATE FOR EVERY SENDER (E0.3 rollup, E0.6 backup): mayReport, NOT isEnrolledHere. A record can be enrolled here
   with no consent recorded on this side: one re-adopted by refresh after a move that could not be written, or rebuilt
   from the company's answer after a last-admin refusal. Those carry no consentHash, and nothing is sent under them
   until the company's words are accepted here (review 27; since #5791 the board accepts them itself, reacceptWords). isEnrolledHere answers "is this the work Kosmos";
   mayReport answers "may it send". */
function mayReport(opts) {
  if (!isEnrolledHere(opts)) return false;
  const rec = readEnrollment(opts);
  return !!rec && typeof rec.consentHash === 'string' && /^[0-9a-f]{64}$/.test(rec.consentHash);
}

/* The coordinator's answers are not trusted for shape: kept to what the page shows, and only plain strings. */
/* A company admin chose these words, and they are shown in a sentence the person decides on ("X invites you to join"):
   cleaned as every outside name is (engine/externalname.js strips format and invisible characters, bidi overrides
   included, and bounds the length), so the screen cannot read differently from what was sent. */
function cleanOrg(o) {
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !o.id || o.id.length > 128) return null;
  const { externalName } = require('./externalname');
  /* kosmos#6239: `kind` ('family' or not) decides whether a parent reads the words before this computer joins; any
     other value, or none (an older coordinator), is a company's, which joins with no screen (#5791). */
  return { id: o.id, name: externalName(o.name, NAME_MAX), slug: externalName(o.slug, NAME_MAX), kind: o.kind === 'family' ? 'family' : 'company' };
}
/* kosmos#6859: an answer that names no kind (an older coordinator's) does not make a join this board knows is a
   family's into a company's record; read as a company's, it would let a child's agents out (orgpolicy.contactAllows). */
function keepFamily(org, answered, kind) {
  if (org && !(answered && answered.kind) && kind === 'family') org.kind = 'family';
  return org;
}
function cleanList(a) {
  if (!Array.isArray(a)) return [];
  const { externalName } = require('./externalname');
  return a.map((s) => externalName(s, LINE_MAX)).filter(Boolean).slice(0, LINES_MAX);
}
/* #5532 (contract v1.5): the salt the company serves for the computer print, from redeem or status, echoed on enroll.
   Hex, 16 to 64 whole bytes (engine/computerprint.js checks it again). */
function servedSalt(d) {
  const s0 = d && typeof d.computerSalt === 'string' ? d.computerSalt : '';
  return /^(?:[0-9a-fA-F]{2}){16,64}$/.test(s0) ? s0 : null;
}
/* The computer print for one request to the company, as fields to add to its body. `orgId` is the company this
   board's OWN record names (or, at enroll, the company whose consent the person accepted, which becomes the record's;
   review 39 refuses an answer naming any other). Never logged: only printFor's `because`, which holds no print or id.
   The read is synchronous and can block the board for up to five seconds while ioreg hangs (fifteen on Windows, when
   reg.exe and then PowerShell both hang); it runs on a join, a leave, the rollup tick, an agent-events send and a company
   community pass request (kosmos#9994), at most once a minute while
   reads fail and once an hour after giving up (accepted). */
const PRINT_ERR_SAID = new Set();
function printFields(salt, orgId) {
  if (typeof salt !== 'string' || !salt) return { send: 'none', fields: {} };   // no salt: an older company side; no print, nothing pinned
  const p = require('./computerprint').printFor(salt, orgId);
  if (p.send === 'print') return { send: 'print', fields: { computerPrint: p.print } };
  if (p.send === 'none' || p.send === 'later') return { send: p.send, fields: {} };
  // Once per salt and company in this process (rollup review 21): the rollup asks every five minutes.
  const key = salt + '|' + orgId;
  if (!PRINT_ERR_SAID.has(key)) { PRINT_ERR_SAID.add(key); console.error('orgenroll: no computer print: ' + p.because); }
  return { send: 'error', fields: {} };
}
/* The print for the rollup: from this world's record only. */
function reportPrint(opts) {
  const rec = readEnrollment(opts);
  return pinnedWait(rec && rec.computerSalt && rec.org ? printFields(rec.computerSalt, rec.org.id) : { send: 'none', fields: {} }, rec && rec.printPinned === true);
}
/* `none` (no reader, a block with no id, or a reader that gave up) is "send without a print" only when no print was
   pinned. Once one was, the company counts a missing print as a copy's and logs it against this computer, so the
   request WAITS for a read instead (rollup review 14). */
function pinnedWait(pf, pinned) { return pf.send === 'none' && pinned ? { send: 'later', fields: {} } : pf; }
/* The hash the COMPANY served with its words (contract v1.4): boards echo it, never recompute it, and the company
   compares the one an enroll sends with the one its rollup expects. Null from a company that serves none. */
function servedHash(d) {
  const h = d && typeof d.consentHash === 'string' ? d.consentHash : '';
  if (!/^[0-9a-f]{64}$/.test(h)) return null;
  /* The hash names the RAW words; the person is shown the CLEANED ones. Echoed only when cleaning changed nothing (same
     lists, same lines): otherwise it would vouch for words the person was not shown, and the join records none, so
     nothing is sent on them (consenthash review 4). */
  const raw = d.consent && typeof d.consent === 'object' ? d.consent : null;
  const shown = cleanConsent(raw);
  if (!raw || !shown) return null;
  for (const k of ['reports', 'backsUp', 'readers', 'never']) {
    if (!Array.isArray(raw[k])) return null;   // a non-list cleans to [] on both sides and would compare equal (review 5)
    const a = raw[k];
    if (a.length !== shown[k].length || a.some((line, i) => line !== shown[k][i])) return null;
  }
  return h;
}
/* A hash of the consent words as cleaned and shown (key order fixed). Not sent and not recorded by the board since
   contract v1.4 (the served hash is); kept for tests only. */
function consentHash(consent) {
  const c = consent || {};
  const parts = ['reports', 'backsUp', 'readers', 'never'].map((k) => [k, Array.isArray(c[k]) ? c[k] : []]);
  /* "Nothing is backed up." is shown words too: a stated empty list hashes apart from a hidden group. Added only when
     true, so every consent with a backed-up list (and every hash recorded before it) keeps its hash. */
  if (c.backsUpNone === true) parts.push(['backsUpNone', true]);
  const canon = JSON.stringify(parts);
  return crypto.createHash('sha256').update(canon).digest('hex');
}
function cleanConsent(c) {
  if (!c || typeof c !== 'object') return null;
  const out = { reports: cleanList(c.reports), backsUp: cleanList(c.backsUp), readers: cleanList(c.readers), never: cleanList(c.never) };
  /* The company SAID it backs up nothing: an explicit empty list. A missing field, a non-list, or lines that cleaned away
     to nothing are not that statement, and the page must not make it for the company (#5531 follow-up, review 1). */
  out.backsUpNone = Array.isArray(c.backsUp) && c.backsUp.length === 0;
  // A consent with nothing in it is no consent: the page must never offer Join on an empty statement.
  return (out.reports.length || out.backsUp.length) && out.readers.length ? out : null;
}
/* #5532: what the person accepted, kept BY ITS HASH in its own file, so every path that carries the hash (a lost answer
   settled later, an undo refused and rebuilt, the hourly refresh) finds the same words without carrying them. The
   rollup sends only report lines found here for the hash on the enrollment record; no file, or another hash, sends
   nothing. Written before the enroll is sent, from the words the screen showed (the server's ticket). */
const CONSENT_FILE = 'org-consent.json';
/* Whether the accepted words name token usage. The coordinator refuses usage rows until its own words for the org's
   kind do (kosmos-relay org.rs consent_names_usage, written to the same whole-word rule as here; per kosmos#5532 a
   company's words name usage and a family's do not),
   so the board keys on the same words: no line naming them, no usage leaves, whatever a reader could read.
   It is whole words, so a disagreement with any looser reading only withholds; it
   cannot see negation ("never your token usage"), since report lines describe what IS sent and the coordinator's own
   rule decides what it takes. */
const NAMES_USAGE = /\b(tokens?|usage|costs?)\b/i;
/* #5534 (slice 2): whether the accepted words name the company policy, so the rollup may carry the version this Kosmos
   applied and whether it refused one. The line that names the VERSION, not any line with the word in it (review 5:
   the update line mentions the policy too, and promises no version): the coordinator's CONSENT_NAMES_POLICY is pinned
   to the same phrase. Read from the words each time, so words accepted before this existed answer for themselves. */
const NAMES_POLICY = /\bversion of (?:your company's|the family's) policy\b/i;   // kosmos#6239: a family's words too
/* #5532 widening: whether the accepted words name reports from every Kosmos on this computer, so the other Kosmoses
   here may send theirs. The coordinator's CONSENT_NAMES_EVERY_KOSMOS is pinned to the same phrase and refuses another
   Kosmos's report until its words name it. Read from the words each time, as NAMES_POLICY is. */
// A match on the PHRASE, not on what the sentence means (board review 11): a line that negated it would still match.
// Safe because the coordinator serves the words and pins the same phrase (CONSENT_NAMES_EVERY_KOSMOS), as NAMES_POLICY.
// It is the board's only check that the person agreed to the other Kosmoses being sent (board review 14).
const NAMES_EVERY_KOSMOS = /\bevery kosmos on this computer\b/i;
/* kosmos#6309: whether the accepted words name the month's count against the policy's usage cap, so the rollup may
   carry it. The coordinator's consent_names_cap is pinned to the same phrase. The line must not say token, usage or
   cost: NAMES_USAGE would read it as consent to per-day usage, which the coordinator refuses. */
const NAMES_CAP = /\bmonthly AI cap\b/i;
/* kosmos#6842 slice 3: whether the accepted words name per-project token use (the tokens each project's finished tasks
   used, by AI model, with their estimated cost), so the daily rollup may carry projectUsage. The coordinator's
   names_project_usage (kosmos-relay coordinator/src/org.rs) reads the same phrase. A match on the phrase, as NAMES_EVERY_KOSMOS is. */
const NAMES_PROJECT_USAGE = /\beach project's finished tasks\b/i;
/* kosmos#10826 item 1: whether the accepted words name this computer's model, so the rollup may carry it (engine/
   macmodel.js: the model identifier only, never a name the person chose). The coordinator's consent_names_model
   (kosmos-relay coordinator/src/org.rs) reads the same phrase. Only a line that STARTS with the phrase counts, so a line
   that mentions it in passing ("never the model of this computer", "the AI model of this computer's agents") does not
   consent to it. A negation AFTER the phrase ("the model of this computer is never sent") would still match: as with the
   usage words above, report lines describe what IS sent, and the coordinator serves the words. The coordinator's test the_model_is_accepted_exactly_when_the_consent_words_name_it pins the line it
   serves. */
// Not followed by a letter, digit or apostrophe: "the model of this computer's agents" is about something else.
const NAMES_MODEL = /^\s*the model of this computer(?![\w'\u2019])/i;
/* Keyed BY HASH, a few kept (rollup review 10): a join that fails, or one from a stale page, must not overwrite the
   words held for the hash an existing record carries. */
const CONSENT_KEEP = 8;
function readConsents(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), CONSENT_FILE), 'utf8')); return j && typeof j.byHash === 'object' && j.byHash ? j : { byHash: {}, order: [] }; } catch { return { byHash: {}, order: [] }; }
}
function rememberConsent(hash, consent, opts) {
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash) || !consent || !Array.isArray(consent.reports)) return false;
  const reports = consent.reports.filter((l) => typeof l === 'string' && l);
  const all = readConsents(opts);
  const order = (Array.isArray(all.order) ? all.order : []).filter((h) => h !== hash && all.byHash[h]);
  order.push(hash);
  // The record's own hash is never dropped to make room.
  const held = readEnrollment(opts);
  const keep = held && held.consentHash;
  while (order.length > CONSENT_KEEP) { const i = order.findIndex((h) => h !== keep && h !== hash); if (i < 0) break; order.splice(i, 1); }
  const byHash = {};
  // kosmos#7404: backsUp is kept too: a personal backup uploads only under words that name something backed up.
  const backsUp = Array.isArray(consent.backsUp) ? consent.backsUp.filter((l) => typeof l === 'string' && l) : [];
  // kosmos#8938: never is kept too, so the member's Settings can show the company's own never lines.
  const never = Array.isArray(consent.never) ? consent.never.filter((l) => typeof l === 'string' && l) : [];
  for (const h of order) byHash[h] = h === hash ? { reports, backsUp, never, usageConsented: reports.some((l) => NAMES_USAGE.test(l)) } : all.byHash[h];
  try { writeWhole(path.join(storeRoot(opts), CONSENT_FILE), JSON.stringify({ byHash, order }) + '\n'); return true; } catch { return false; }
}
/* The accepted words for the hash on this world's record, or null: only while it may report (mayReport), and only when
   the remembered words are for exactly that hash. */
function acceptedConsent(opts) {
  if (!mayReport(opts)) return null;
  const rec = readEnrollment(opts);
  if (!rec) return null;
  const j = readConsents(opts).byHash[rec.consentHash];
  if (!j || !Array.isArray(j.reports)) return null;
  const reports = j.reports.filter((l) => typeof l === 'string' && l);
  return { reports, backsUp: Array.isArray(j.backsUp) ? j.backsUp.filter((l) => typeof l === 'string' && l) : [], usageConsented: j.usageConsented === true, policyConsented: reports.some((l) => NAMES_POLICY.test(l)),
    everyKosmosConsented: reports.some((l) => NAMES_EVERY_KOSMOS.test(l)),
    /* kosmos#5532: another Kosmos's usage goes only when ONE line names both every Kosmos on this computer and usage (the
       coordinator's "the agent, project, activity and token use lines above from every Kosmos on this computer"): a
       usage line alone covers this Kosmos's own. The coordinator's words are pinned by kosmos-relay
       coordinator/tests/api.rs (the company consent hash) and tools/family-e2e-6239.js here. */
    everyKosmosUsageConsented: reports.some((l) => NAMES_EVERY_KOSMOS.test(l) && NAMES_USAGE.test(l)), capConsented: reports.some((l) => NAMES_CAP.test(l)),
    projectUsageConsented: reports.some((l) => NAMES_PROJECT_USAGE.test(l) && NAMES_USAGE.test(l)),
    modelConsented: reports.some((l) => NAMES_MODEL.test(l)) };
}
/* kosmos#8938: the never lines of the words accepted here (what the company's words say is never sent), for the
   member's own Settings; [] when there are none or no words are on record. The same record acceptedConsent reads.
   rememberConsent keeps never lines from kosmos#8938 on, so [] on a computer that joined earlier means not kept. */
function acceptedNever(opts) {
  if (!mayReport(opts)) return [];
  const rec = readEnrollment(opts);
  if (!rec) return [];
  const j = readConsents(opts).byHash[rec.consentHash];
  return j && Array.isArray(j.never) ? j.never.filter((l) => typeof l === 'string' && l) : [];
}
/* #5791 (Josh 10-10: the company decided; no member consent step): the board takes the company's current words and
   re-accepts them itself, with no screen: the same codeless enroll a person's Accept used to send (review: true),
   under the hash the company serves now. Called after a report is refused because the words changed, and by the
   rollup's own retry (engine/orgrollup.js tick) for a Kosmos with no words on record, or whose words ask for no
   reports and so never send anything the company could refuse (review 1). Words the company still serves under the
   hash already on record here are left as they are ({ ok: true, same: true }, nothing sent). Best effort: a refusal
   leaves things as they were, and the next try is the rollup's. */
async function reacceptWords(opts) {
  const r = await reviewHere(opts);
  if (!r.ok) return { ok: false, because: r.because };
  const rec = readEnrollment(opts);
  if (rec && rec.consentHash && rec.consentHash === r.served && acceptedConsent(opts)) return { ok: true, same: true };
  // kosmos#6239: an automatic accept never says a person saw the words, whatever the caller's options carry.
  return enroll(null, true, Object.assign({}, opts, { consentHash: r.served, consent: r.consent, orgId: r.org && r.org.id, computerSalt: r.salt || null, review: true, wordsShown: false }));
}
/* The company refused a report because the words it holds for this member changed (rollup 409 org_consent_changed):
   the words on record here are no longer accepted words, so nothing is sent under them. The membership is untouched,
   and the caller then re-accepts the company's current words (reacceptWords, #5791). */
function consentWithdrawn(opts, hash) {
  return oneAtATime(async () => {
    const rec = readEnrollment(opts);
    // Only the words the refused report was sent under: a join made while it was out keeps its own (rollup review 11).
    if (!rec || !rec.consentHash || rec.consentHash !== hash) return false;
    const next = Object.assign({}, rec); delete next.consentHash;
    try { writeEnrollment(next, opts); return true; } catch { return false; }
  });
}
// The coordinator's org.rs ROLES. reviewer (#5685, #5529) may view this work Kosmos's content, each view logged.
const ROLES = new Set(['member', 'recovery', 'reviewer', 'admin']);
function cleanRole(r) { return ROLES.has(r) ? r : null; }
/* kosmos#6752: the reviewer grants a status answer names (kosmos#6594, relay #516: given in the last 30 days, removed
   ones included, oldest first), kept on the record so the Settings company block can list them. Each keeps the
   reviewer's name before the @, when the role was given, when it takes effect, and when it was removed, all Unix
   seconds. The coordinator's `state` is not kept: it was true when the answer was made, and the record is read for up
   to an hour after, so the page works it out from the times. A malformed entry is left out; the newest 20 are kept.
   kosmos#6955 (relay #565): a reviewer made an admin or set back to member keeps their grant, ended (removedAt is when
   the reviewer role ended), with roleNow (the role held now) and roleChangedAt (Unix seconds, absent if it never
   changed), so the page can say why it ended. Any other role word, or a time that is not one, is dropped, not the grant.
   Leaving does not change the coordinator's role, so a reviewer made an admin who then left still says admin: leftAt
   (relay, kosmos#6955 review 1) is kept as sent, a time or null, and only an explicit null means still in the company. */
const MAX_REVIEWER_GRANTS = 20;
const GRANT_ROLES_NOW = new Set(['reviewer', 'admin', 'member']);   // kosmos#6955: relay #565 roleNow
/* A name from the coordinator, as it is shown: text with control, direction and invisible characters taken out (so it
   reads as what it is and cannot reorder the sentence around it), trimmed, at most 64 characters; '' when there is
   none. One list for the people's names this module keeps (reviewer grants and recoveries). */
const SHOWN_NAME_STRIP = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\u061c\ufeff\u2060-\u2064\u180e\u00ad\u034f\ufff9-\ufffb\u{e0000}-\u{e007f}]/gu;
function shownName(v) {
  return typeof v === 'string' ? v.replace(SHOWN_NAME_STRIP, '').trim().slice(0, 64) : '';
}
function cleanReviewerGrants(list) {
  if (!Array.isArray(list)) return [];
  const secs = (n) => (Number.isSafeInteger(n) && n > 0 ? n : null);
  const out = [];
  for (const g of list.slice(-200)) {
    if (!g || typeof g !== 'object') continue;
    // Control and direction-changing characters out: the name is shown as text, and must read as what it is.
    const who = shownName(g.who);
    const grantedAt = secs(g.grantedAt);
    if (!who || !grantedAt) continue;
    const effectiveAt = g.effectiveAt == null ? grantedAt : secs(g.effectiveAt);
    const removedAt = g.removedAt == null ? null : secs(g.removedAt);
    if (!effectiveAt || (g.removedAt != null && !removedAt)) continue;
    const roleNow = GRANT_ROLES_NOW.has(g.roleNow) ? g.roleNow : null;
    const roleChangedAt = secs(g.roleChangedAt);
    const leftAt = g.leftAt === null ? null : secs(g.leftAt);   // absent from an older coordinator: left out, not null
    out.push({ who, grantedAt, effectiveAt, ...(removedAt ? { removedAt } : {}), ...(roleNow ? { roleNow } : {}),
      ...(roleChangedAt ? { roleChangedAt } : {}), ...('leftAt' in g && (leftAt || g.leftAt === null) ? { leftAt } : {}) });
  }
  return out.slice(-MAX_REVIEWER_GRANTS);
}

/* kosmos#5536 (#5529: every recovery is shown to the affected employee): the recoveries of this member's own backup,
   from the coordinator's full status answer (kosmos-relay #781, `recoveries`), cleaned before they are kept. A row is
   kept only with one of the two words and a whole `at`; `who` is a name shown as text, so control and direction
   characters go, as in cleanReviewerGrants; `epoch` and `count` are whole numbers or left out (the page shows the
   count; the board notice's seen key reads `epoch`). Newest first, as sent.
   The relay caps the list at 50 (MEMBER_RECOVERIES_SHOWN_MAX). */
const MAX_RECOVERIES = 50;
const RECOVERY_WHATS = new Set(['key_released', 'files_opened']);
function cleanRecoveries(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  // A row stamped more than a day ahead of this computer's clock is not one: a date past the year 275760 cannot even be
  // shown, and nothing here sends a recovery from the future.
  const latest = Math.floor(now / 1000) + 86400;
  const whole = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
  const out = [];
  for (const r of list.slice(0, MAX_RECOVERIES)) {
    if (!r || typeof r !== 'object' || !RECOVERY_WHATS.has(r.what)) continue;
    const at = whole(r.at);
    if (!at || at > latest) continue;
    const who = shownName(r.who);
    const epoch = whole(r.epoch);
    // A count of none would say files were opened when none were, so 0 is left out with the rest.
    const count = r.what === 'files_opened' && whole(r.count) ? whole(r.count) : null;
    out.push({ what: r.what, at, ...(who ? { who } : {}), ...(epoch !== null ? { epoch } : {}), ...(count !== null ? { count } : {}) });
  }
  return out;
}

/* The coordinator's public error codes (#5530), said in plain words. The tunnel passes its answer through on the last
   line of `because`, so the code is found anywhere in it; anything unrecognised keeps its own words. */
const SAY = Object.freeze({
  /* kosmos#6251: a code refused before anything is joined names no org to this board, so these are said for a company
     and a family alike (a parent joining a child's computer was told "ask your company"). */
  org_invite_gone: 'That invite is no longer waiting. Ask your company for a new one.',   // kosmos#11198
  org_code_unknown: 'That code is not one Kosmos+ knows. Check it, or ask whoever sent it for a new one.',
  org_code_used: 'That code has already been used. Ask whoever sent it for a new one.',
  org_code_expired: 'That code has expired. Ask whoever sent it for a new one.',
  org_other_org: 'This Kosmos+ account is already in another company or family account.',
  /* kosmos#6583 review 4: the domain refusal, worded apart from org_wrong_email's exact-address one, with its way out. */
  org_wrong_domain: 'That code only works for an email address at the domain it was made for. Sign in with one, or ask whoever sent it for a new code.',
  /* kosmos#6583 (S-11): an invite bound to one address, tried from an account with another, which the coordinator
     refuses as org_wrong_email. Without a sentence here the person was told to try again in a minute, which never
     works. It names no address, as the coordinator's own words do not. */
  org_wrong_email: 'That code was made for a different email address. Sign in with the address it was sent to, or ask whoever sent it for a new one.',
  /* kosmos#6583 review 1: the same gap for a company pilot with no free seat (kosmos#7585), refused at the preview and
     at the join; retrying cannot help until a seat is freed. Refused at the preview, before this board knows whether the
     org is a company or a family, so it names neither (as the other refusals made before any org is known). */
  org_pilot_full: 'This Kosmos+ account has no free seat right now. Ask whoever sent the code to free a seat or add one.',
  org_not_member: 'You are not in a company.',
  org_last_admin: 'You are the last admin of your company, so you cannot leave until someone else is made an admin.',
  org_bad_world: 'This Kosmos could not be named to your company. Try again.',
  org_already_member: 'You are already in this company. Press Connect Account again to make this Kosmos your work Kosmos.',
  // v1.4: the words changed after this screen showed them (the enroll carried the hash of the old ones). Nothing joined.
  org_consent_changed: 'Your company changed its terms just now. Nothing was joined. Press Connect Account again.',
  // kosmos#6239: a family joins only after its words are read here; an automatic accept never says they were.
  org_family_words_unseen: 'A family joins only after a parent or guardian reads and accepts its words on this computer. Nothing was joined. Press Connect Account to read them.',
  /* kosmos#5537 slice G: the coordinator refuses a change whose audit row cannot be written, and changes nothing. A
     member moving the work Kosmos here heard the join fallback ("Nothing was joined"), which names the wrong act. */
  audit_unavailable: 'Your company could not record this just now, so nothing changed. Try again in a minute.',
});
/* kosmos#6251: the sentences a family hears instead, where this board knows the org is a family (its record, or the
   previewed org). Every other code is said as above. */
const FAMILY_SAY = Object.freeze({
  org_not_member: 'You are not in a family account.',
  org_last_admin: 'You are the last admin of your family, so you cannot leave until someone else in the family is made an admin.',
  org_bad_world: 'This Kosmos could not be named to your family. Try again.',
  org_already_member: 'You are already in this family. Press Connect Account again to make this Kosmos the family\'s Kosmos on this computer.',
  org_consent_changed: 'The family\'s words changed just now. Nothing was joined. Press Connect Account to read them again.',
  audit_unavailable: 'Your family account could not record this just now, so nothing changed. Try again in a minute.',
});
/* kosmos#6251: what this board knows of an org's kind. Anything but a family (none, an older coordinator) is a
   company's, as the coordinator reads it. */
function kindOf(k) { return k === 'family' ? 'family' : 'company'; }
/* A sentence written for a company, said for the org's kind: "your company" becomes "your family", and (kosmos#6565)
   "your work Kosmos" becomes "your family's Kosmos", as the page's plusOrgIn does (the page alone also turns "your
   work Kosmos for" into "in"; no engine sentence says that, and web.familysay-6251 refuses one). One copy of each
   sentence, so the two kinds cannot drift apart. */
function inKind(kind, text) {
  if (kindOf(kind) !== 'family') return text;
  return String(text).replace(/\b([Yy])our company('s)?\b/g, (m, y, s) => y + 'our family' + (s || '')).replace(/\bits company's\b/g, "its family's")
    .replace(/\b([Yy])our work Kosmos\b/g, (m, y) => y + "our family's Kosmos");   // kosmos#6565: as the page's plusOrgIn does
}
/* A public code's sentence in the org's kind. */
function sayCode(c, kind) { return (kindOf(kind) === 'family' && FAMILY_SAY[c]) || SAY[c]; }
/* Only the PUBLIC codes count: a field such as org_id elsewhere in the line must not be read as the error. */
/* kosmos#7404: a personal backup's refusal codes (engine/personalbackup.js says them in its own words). Known here, so a
   coded personal refusal is a refusal, never read as a lost answer (personalswitch-7404 code review 2). */
const PERSONAL_CODES = ['personal_backup_off', 'personal_backup_in_org', 'personal_backup_raced', 'personal_backup_words_unseen',
  // kosmos#7661: a codeless enroll sent with onlyIfFree, refused because another computer (or another Kosmos on this one)
  // holds the binding; nothing moved.
  'org_bound_elsewhere', 'org_bound_other_world'];
const CODES = Object.freeze(Object.keys(SAY).concat(['org_not_accepted'], PERSONAL_CODES));
function codeOf(because) {
  const text = String(because || '');
  for (const c of CODES) if (new RegExp('\\b' + c + '\\b').test(text)) return c;
  return null;
}
/* A public code becomes its sentence. Anything else (a tunnel's stderr line, a spawn error naming a path) goes to the
   log, cleaned and bounded, and the person reads a fixed sentence: raw transport text never reaches the page. */
function sayFor(because, fallback, secret, kind) {
  const c = codeOf(because);
  if (c && SAY[c]) return sayCode(c, kind);
  if (because) {
    const { externalName } = require('./externalname');
    let line = String(because);
    line = line.replace(/[0-9a-f]{32,}/gi, '[id]').replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[A-Za-z]{2,}/g, '[email]');   // hex ids and email addresses too
    if (typeof secret === 'string' && secret.length >= 6) {   // a code is single-use: never in a log, in any case
      line = line.replace(new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[join code]');
    }
    console.error('orgenroll: ' + externalName(line, LINE_MAX));
  }
  return fallback;
}

async function signed(method, route, body, opts) {
  const remote = remoteFor(opts);
  if (!remote || typeof remote.macRequest !== 'function') return { ok: false, notSent: true, because: 'Kosmos+ is not available here' };
  try {
    const r = await remote.macRequest(method, route, body);
    return r && typeof r === 'object' ? r : { ok: false, because: 'no answer' };
  } catch (e) { return { ok: false, because: String(e && e.message || e) }; }
}

/* kosmos#11198: a refusal of an invite's join, for somebody who was sent no code and pressed Join, not Connect Account. */
const INVITE_SAY = Object.freeze({
  org_invite_gone: SAY.org_invite_gone, org_code_unknown: SAY.org_invite_gone, org_code_used: SAY.org_invite_gone, org_code_expired: SAY.org_invite_gone,
  org_wrong_domain: 'This company now takes only email addresses at its own domain. Ask your company to invite you at one.',
  org_wrong_email: 'That invite was made for a different email address. Sign in with the address it was sent to.',
  org_pilot_full: 'This company has no free seat right now. Ask your company to free a seat or add one, then press Join again.',
  org_already_member: 'This account is already in this company. Nothing changed on this computer.',
});
function forInvite(code, r) {
  if (!r || r.ok || typeof code !== 'string' || !INVITE_BY_ID.test(code.trim())) return r;
  // An undone join says why first (undoFirstJoin, code org_code_used): kept, with only its last sentence about the code.
  const undone = /Joining was undone/.test(r.because);
  const because = (!undone && INVITE_SAY[r.code]) || String(r.because || '')
    .replace('That code is used up: ask whoever sent it for a new one.', 'That invite is used up: ask your company for a new one.').replace(/Connect Account/g, 'Join');
  return { ...r, because };
}

/* What a code is for: the company, the role, and the consent words. Binds nothing. */
async function preview(code, opts) { return forInvite(code, await previewNow(code, opts)); }
async function previewNow(code, opts) {
  if (!joinsBy(code)) return { ok: false, because: 'That is not a join code. Check it and try again.' };
  const r = await signed('POST', ROUTES.redeem, { code: code.trim() }, opts);
  /* Contract v1.3: already in that company, the preview is refused (409 org_already_member) and status carries the
     consent for a member. Moving the enrollment to this world is still a bind, so it gets the same consent first:
     `move: true` tells the page to enroll with no code. */
  if (!r.ok && codeOf(r.because) === 'org_already_member') {
    const m = await memberPreview(opts);
    if (m.ok) return m;
    // kosmos#6251 board review 1: in the org's words when the status read named it; unknown reads as a company's.
    return { ok: false, code: 'org_already_member', because: sayCode('org_already_member', m.org && m.org.kind) };
  }
  if (!r.ok) return { ok: false, code: codeOf(r.because), because: sayFor(r.because, 'The code could not be checked through Kosmos+ just now. Nothing was joined; try again in a minute.', code.trim()) };
  const org = cleanOrg(r.data && r.data.org);
  const role = cleanRole(r.data && r.data.role);
  const consent = cleanConsent(r.data && r.data.consent);
  if (!org || !role || !consent) return { ok: false, because: inKind(org && org.kind, 'Your company\'s answer was not complete, so nothing was joined.') };
  return { ok: true, org, role, consent, served: servedHash(r.data), salt: servedSalt(r.data) };
}

/* kosmos#10756: a member's move with no code. The status read says whether this account is in a company or family, and
   carries the words; moving the enrollment to this world is a bind, so it gets the same consent as a join (preview's
   org_already_member path uses this too). Binds nothing. A failed read, or a status without the org, role or words, is
   no offer: `org` is returned when the read named one, so a refusal can be said in its words. */
async function memberPreview(opts) {
  const st = await signed('POST', ROUTES.status, {}, opts);
  const d = st.ok && st.data && typeof st.data === 'object' ? st.data : null;
  if (!d) return { ok: false, org: null, because: 'Kosmos+ could not be asked just now. Nothing changed on this computer; try again in a minute.' };
  if (d.member !== true) return { ok: false, code: 'org_not_member', org: null, because: SAY.org_not_member };
  const org = cleanOrg(d.org);
  const role = cleanRole(d.role);
  const consent = cleanConsent(d.consent);
  if (org && role && consent) return { ok: true, move: true, org, role, consent, served: servedHash(d), salt: servedSalt(d) };
  // A member whose answer is missing a part: no code, so the page keeps the offer.
  return { ok: false, org, because: inKind(org && org.kind, 'Your company\'s answer was not complete, so nothing was joined.') };
}
/* kosmos#11198: the invites waiting for this account's address, as { id, name }. Anything malformed is left out: an
   older coordinator sends none, and an invite with no readable name is not offered (the button names the company). */
function cleanInvites(list) {
  if (!Array.isArray(list)) return [];
  const { externalName } = require('./externalname');
  return list.filter((i) => i && typeof i === 'object' && typeof i.id === 'string' && INVITE_ID.test(i.id))
    .map((i) => ({ id: i.id, name: externalName(i.name, NAME_MAX) })).filter((i) => i.name).slice(0, INVITES_MAX);
}
/* kosmos#10756: whether this account is in a company or family, for Settings to offer a move here (the name and kind
   only, never the words). `member: null` when it could not be asked, so a page never reads a failed read as "not a member". */
async function memberPeek(opts) {
  const st = await signed('POST', ROUTES.status, {}, opts);
  if (!st.ok || !st.data || typeof st.data !== 'object') return { member: null };
  if (st.data.member !== true) {
    const invites = cleanInvites(st.data.invites);   // kosmos#11198: no field when there are none
    return invites.length ? { member: false, invites } : { member: false };
  }
  const org = cleanOrg(st.data.org);
  return org ? { member: true, org: { name: org.name, slug: org.slug, kind: kindOf(org.kind) } } : { member: null };   // a member with an unusable answer: not known
}

/* #5531 follow-up: the consent words for the company this Kosmos is ALREADY the work Kosmos for, so a record with no
   consent recorded here (one re-adopted by refresh, or rebuilt after an undo) can accept them without leaving. Binds
   nothing: accepting goes through enroll with no code, which the coordinator records as a re-acceptance of the same
   world. Answered only while the company names THIS world here, for the company on this board's own record. */
async function reviewHere(opts) {
  // kosmos#6251: the org's kind, as this board knows it, for every sentence below. kosmos#6567 review 1: once a stop
  // cleared the record, the stopped note still knows it (a family's screen may still offer the words until its next read).
  const KIND = recKind(opts) || (stoppedFor(opts) ? stoppedKind(opts) : null);
  const rec = readEnrollment(opts);
  if (!rec || !isEnrolledHere(opts)) return { ok: false, because: inKind(KIND, 'This Kosmos is not your work Kosmos, so there is nothing to review here.') };   // kosmos#6567
  // Only for a Kosmos that sends nothing (orgreview review 3): one that reports has its words on record, and the plan
  // rejects a second path to the same state. The page hides the button too; this is the engine's own refusal.
  /* #5532 review 31: "already reports" by the SAME test /api/org uses (accepted words with report lines on record here),
     never by a consent hash alone: a Kosmos joined before its words were kept here, or whose words were withdrawn, has
     a hash and no words, and Review is its way back. */
  const acc = acceptedConsent(opts);
  if (acc && acc.reports.length > 0) return { ok: false, because: inKind(KIND, 'This Kosmos already has its company\'s words accepted here.') };
  const st = await signed('POST', ROUTES.status, {}, opts);
  if (!st.ok) return { ok: false, because: inKind(KIND, 'Your company could not be asked through Kosmos+ just now. Try again in a minute.') };
  const d = st.data;
  const org = d && d.member === true ? cleanOrg(d.org) : null;
  const role = d ? cleanRole(d.role) : null;
  const consent = d ? cleanConsent(d.consent) : null;
  // The words must be this record's company's, for this world: never another company's consent shown as this one's.
  const verdict = statusVerdict(d, readWorldId(opts));
  if (!org || !rec.org || org.id !== rec.org.id || verdict !== 'here') {
    /* kosmos#6239 reviews 13 and 15: a code, so the screen holds the words back until this record is refreshed, but only
       on a clear answer (no longer a member, another org, named elsewhere). An unclear one keeps the record, so the
       words stay offered. */
    const clear = verdict === 'gone' || verdict === 'notHere' || !!(org && rec.org && org.id !== rec.org.id);
    return { ok: false, ...(clear ? { code: 'org_not_named' } : {}), because: inKind(KIND, 'Your company does not name this Kosmos as your work Kosmos right now, so there is nothing to accept here.') };
  }
  if (!role || !consent) return { ok: false, because: inKind(KIND, 'Your company\'s answer was not complete. Try again in a minute.') };
  /* Accepting records the words on the company's side only when the enroll carries the hash it served (contract v1.4;
     a codeless enroll records exactly the hash sent). With none to echo, Accept could not make this Kosmos report, so
     it is not offered (review 1). */
  const served = servedHash(d);
  if (!served) return { ok: false, because: inKind(KIND, 'Your company\'s words could not be confirmed on this computer, so they cannot be accepted here yet. Try again later.') };
  // #5532: the salt the company serves for the computer print rides the review too, so an Accept pins a print as a join does.
  return { ok: true, move: true, review: true, org, role, consent, served, salt: servedSalt(d) };
}

/* enroll, leave and refresh read and write the same record: one at a time, so the hourly pass can never act on a
   record a leave has just cleared and is about to restore (or the reverse). */
let queue = Promise.resolve();
/* kosmos#6251: the kind of the org this board's record names, or of a leave still pending, or null. */
function recKind(opts) { const r = readEnrollment(opts); return r && r.org ? r.org.kind : null; }
/* The kind of a pending leave: its record's, else the kind it was written with (an undo has no record; review 4). */
function pendingKind(opts) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_PENDING_FILE), 'utf8'));
    if (j && j.rec && j.rec.org && j.rec.org.kind) return j.rec.org.kind;   // a record from before kinds has none: the stored kind
    return j && (j.orgKind === 'family' || j.orgKind === 'company') ? j.orgKind : null;
  } catch { return null; }
}
/* kosmos#6263: the kind of the org this Kosmos is enrolled to, for sentences elsewhere (a policy's): 'family',
   'company', or null when it is enrolled to none or its record names no kind (both read as a company's). */
function kindHere(opts) { return recKind(opts) || null; }
/* kosmos#6859: the kind for a rule that must not fail open, from the files themselves (not through readers that
   answer null on a fault): a pending join, the enrollment record and a pending leave, all three read, and a family's
   if any of them says so (a move into a family keeps the old record until the join settles). A file that parses but
   names no kind (from before kinds, or with an identity readEnrollment rejects) is a company's; a file that is there
   but cannot be read, or is not a JSON object, throws. null only when none of the three is there. */
function kindStrict(opts) {
  const root = storeRoot(opts);
  const from = (name, pick) => {
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')); } catch (e) {
      if (e && e.code === 'ENOENT') return undefined;
      throw new Error('this Kosmos holds an enrollment file that cannot be read');
    }
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('this Kosmos holds an enrollment file that cannot be read');
    return pick(j) || null;
  };
  const kinds = [
    from(JOIN_UNKNOWN_FILE, (j) => j.orgKind),
    from(ENROLLMENT_FILE, (j) => j.org && j.org.kind),
    from(LEAVE_PENDING_FILE, (j) => (j.rec && j.rec.org && j.rec.org.kind) || j.orgKind),
  ];
  if (kinds.every((k) => k === undefined)) return null;
  return kinds.includes('family') ? 'family' : 'company';
}
/* The same, as the two words a reader or a key wants: 'family', else 'company' (one copy of that mapping). */
function kindNow(opts) { return kindOf(kindHere(opts)); }
function oneAtATime(fn) { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; }

/* A first join the company made but this Kosmos will not keep (it cannot record it, or the company did not confirm this
   Kosmos) is undone with a leave, and each says only what happened (reviews 12, 19). */
async function undoFirstJoin(lead, opts) {
  const KIND = opts && opts.orgKind;   // kosmos#6251: the org's kind, as this board knows it, for every sentence below
  // The print was pinned with this join's salt (#5532): a leave without it would be refused as a copy (org_device_changed).
  // Pinned only if the join actually sent a print (review 17): a computer with no readable id sent none, and waiting for
  // one would leave the undo pending forever.
  const pf = opts && opts.computerSalt && opts.orgId ? pinnedWait(printFields(opts.computerSalt, opts.orgId), opts.printSent === true) : { send: 'none', fields: {} };
  const undo = pf.send === 'later' || pf.send === 'error' ? { ok: false, because: 'no print yet' } : await signed('POST', ROUTES.leave, pf.fields, opts);
  // org_code_used: the code is spent, so the route keeps no ticket for it and the page goes back to the code field.
  if (undo.ok || codeOf(undo.because) === 'org_not_member') { retireWorldId(opts); return { ok: false, code: 'org_code_used', because: inKind(KIND, lead + ' Joining was undone, so nothing was joined. That code is used up: ask whoever sent it for a new one.') }; }
  setLeavePending(true, opts, null, true, opts && opts.consentHash);   // an undo, retried on the next pass if this file, at least, can be written
  // A code: the code may be spent, so no ticket is kept for it and the page goes back to the code field (review 25).
  return { ok: false, code: 'org_undo_pending', because: inKind(KIND, lead + ' Joining could not be undone yet, so your company may still list this Kosmos. It is not reporting.') };
}

/* Enroll THIS world. Sends nothing unless the person accepted. `code` is required for a first join and omitted when an
   existing member moves the enrollment to this world. */
async function enroll(code, accepted, opts) { return forInvite(code, await oneAtATime(() => enrollNow(code, accepted, opts))); }
async function enrollNow(code, accepted, opts) {
  const KIND = (opts && opts.orgKind) || recKind(opts);   // kosmos#6251: the org's kind, as this board knows it, for every sentence below
  if (accepted !== true) return { ok: false, declined: true, because: 'Not accepted, so nothing was sent.' };
  /* A review's Accept is for a Kosmos already enrolled HERE. If its record went while the words were open (another
     Kosmos took the enrollment and a refresh cleared it), the person read review words, never move words: refuse
     BEFORE anything is sent or any id is made (reviews 4 and 5), never fall through into a move. */
  const held = readEnrollment(opts);
  const asReview = !!(opts && opts.review === true && code == null);
  if (asReview && !(held && held.world === readWorldId(opts))) return { ok: false, code: 'org_not_here', because: inKind(KIND, 'This Kosmos is no longer your work Kosmos, so nothing was sent.') };   // kosmos#6567
  const world = worldId(opts);
  // kosmos#7404: `reason` lets a caller (personalbackup.js) say this in its own words without matching the sentence.
  if (!world) return { ok: false, reason: 'no_folder', because: "This Kosmos's data folder cannot be written, so nothing was sent." };
  const body = { world, accepted: true };
  /* v1.4: opts.consentHash is the hash the COMPANY served with the words the person accepted. It is the one option for
     that fact: sent here and recorded below, so what is recorded is always what was sent (consenthash review 3). The
     contract says boards echo it and never recompute it (the two encodings could drift). */
  if (opts && typeof opts.consentHash === 'string' && /^[0-9a-f]{64}$/.test(opts.consentHash)) body.consentHash = opts.consentHash;
  /* kosmos#6239: the screen's request says the words were shown and accepted there (a family joins only so; the
     coordinator refuses a family's join without it, org_family_words_unseen). As strong as the route's isViaScreen
     check, no stronger, and it cannot tell a parent from a child at the keyboard (both named in the plan). Never set
     by an automatic accept (reacceptWords passes wordsShown: false), and only with the hash of the words shown. */
  if (opts && opts.wordsShown === true && body.consentHash) body.wordsShown = true;
  /* kosmos#7661: a codeless enroll that must not MOVE a binding another computer holds (a personal backup's org is
     reused across the account's computers). Only when the caller asks; a company's or family's enroll never sends it. */
  if (opts && opts.onlyIfFree === true && code == null) body.onlyIfFree = true;
  // The code first (review 10): a malformed one costs no hardware read.
  if (code != null) {
    if (!joinsBy(code)) return { ok: false, because: 'That is not a join code. Check it and try again.' };
    body.code = code.trim();
  }
  // The words go on disk before anything is sent, so whichever path later records this hash finds them (#5532).
  if (body.consentHash && !rememberConsent(body.consentHash, opts.consent, opts)) console.error('orgenroll: the accepted words could not be kept on disk; this Kosmos will not report until they are accepted again');
  /* #5532 (v1.5): the computer print, made with the salt the company served and the company being joined. A read that
     failed and is waiting to retry sends nothing yet (a join without the print would pin none, and a copy could then
     report); a malformed salt or company is a bug, said and not sent. */
  const salt = opts && typeof opts.computerSalt === 'string' ? opts.computerSalt : null;
  if (salt && opts.orgId) {
    const pf = printFields(salt, opts.orgId);
    // A review is the board's own (#5791): it says Kosmos tries again, as the no-confirm answer below does.
    if (pf.send === 'later') return { ok: false, because: 'This Kosmos could not read this computer just now. Nothing was sent; ' + (asReview ? 'Kosmos tries again on its own.' : 'press Connect Account again in a minute.') };
    if (pf.send === 'error') return { ok: false, because: 'This Kosmos could not make its computer print, so nothing was sent.' };
    Object.assign(body, pf.fields, { computerSalt: salt });
  }
  let r = await signed('POST', ROUTES.enroll, body, opts);
  /* #5530 review 1: already in that company, a code is refused (409 org_already_member) and NOT spent, since it may be
     someone else's. The person has just accepted, so move the enrollment to this world the member's way: no code. */
  const move = !body.code;   // no code: a member moving the enrollment here, not a first join
  /* Already a member (they joined from another Kosmos since the preview): the code is refused and not spent. NOT moved
     on these words: the person read a first-join consent, not "make this Kosmos your work Kosmos, and your other work
     Kosmos stops". The page checks the code again, and the preview then shows the move wording (review 15). */
  if (!r.ok && body.code && codeOf(r.because) === 'org_already_member') {
    return { ok: false, code: 'org_already_member', because: sayCode('org_already_member', KIND) };
  }
  /* A review's Accept (this world already named here before it was pressed) is never a join, so none of the join words
     below fit it (orgreview reviews 1 and 2): every refusal is said in review words, and say Kosmos tries again on its own
     (#5791: there is no screen for it), never a code. A lost answer: a status read cannot tell whether the re-acceptance landed, because
     "here" was true either way, so nothing is recorded; accepting again is harmless. */
  const review = asReview;   // no code, so always a move; checked against this world's record before sending (above)
  if (!r.ok && review) {
    const c = codeOf(r.because);
    if (c === 'org_consent_changed') return { ok: false, code: c, because: inKind(KIND, 'Your company changed its terms again since Kosmos read them. Nothing changed here; Kosmos tries again on its own.') };
    // No longer in that company: a Review would be refused too, so do not send the person there (review 3).
    if (c === 'org_not_member' || c === 'org_other_org') return { ok: false, code: c, because: inKind(KIND, 'Your company says this account is no longer in it. Nothing changed on this computer.') };
    if (c) return { ok: false, code: c, because: inKind(KIND, 'Your company did not take the acceptance. Nothing changed on this computer; Kosmos tries again on its own.') };
    if (r.notSent) return { ok: false, because: inKind(KIND, 'This Kosmos could not reach your company through Kosmos+ just now. Nothing was sent; Kosmos tries again on its own.') };
    return { ok: false, because: inKind(KIND, 'It is not known whether accepting reached your company. Nothing changed on this computer; Kosmos tries again on its own.') };
  }
  const secretCode = typeof code === 'string' ? code.trim() : null;
  // A move refused because the words changed: no code was typed, so say how to see them again (consenthash review 2).
  if (!r.ok && move && codeOf(r.because) === 'org_consent_changed') return { ok: false, code: 'org_consent_changed', because: inKind(KIND, 'Your company changed its terms just now. Nothing moved. Press Connect Account again.') };
  if (!r.ok && codeOf(r.because)) return { ok: false, code: codeOf(r.because), because: sayFor(r.because, 'Joining did not go through Kosmos+ just now. Nothing was joined; try again in a minute.', secretCode, KIND) };   // refused with a reason: nothing bound
  /* Refused on this computer before anything was sent (not connected to Kosmos+, a register or Forget out, no
     Kosmos+ here): certainly nothing was joined, and the ticket stays (review 27). */
  if (!r.ok && r.notSent) return { ok: false, because: inKind(KIND, 'This Kosmos could not reach your company through Kosmos+ just now. Nothing was sent, so nothing was joined; try again in a minute.') };
  if (!r.ok) {
    /* #5531 review 19: no reason (a tunnel timeout) says nothing about whether the company already bound this world.
       Ask once. Bound here: the person accepted, so it is recorded as a join. Bound to this world elsewhere: undone.
       Anything else stays UNKNOWN, kept on disk for the follow-up (every two minutes while it lasts): a status read
       straight after a timeout can come before the company saved the join, so "not bound" now is not "not bound"
       (reviews 25, 27). */
    sayFor(r.because, '', secretCode, KIND);   // the raw line goes to the log, cleaned
    const st = await signed('POST', ROUTES.status, {}, opts);
    const d0 = st.ok ? st.data : null;
    /* "Here" counts as THIS join only for the company whose consent was accepted. A pending leave keeps this world's
       id, so the company can still name it here through the OLD membership: that is not this join landing, and taking
       it as one would record the old company on the new company's words and drop the leave asked for (review 37). */
    const wantOrg = opts && typeof opts.orgId === 'string' && opts.orgId ? opts.orgId : null;
    const sameOrg = !wantOrg || !!(d0 && d0.org && d0.org.id === wantOrg);
    const verdict = sameOrg ? statusVerdict(d0, world) : 'unclear';
    if (verdict === 'notHere' && !move && namesThisWorld(d0, world)) return undoFirstJoin('Your company did not confirm this Kosmos, so it is not your work Kosmos.', Object.assign({}, opts, { printSent: !!body.computerPrint, orgKind: KIND }));
    if (verdict !== 'here') {
      const hash = opts && typeof opts.consentHash === 'string' && /^[0-9a-f]{64}$/.test(opts.consentHash) ? opts.consentHash : null;
      setJoinUnknown({ consentHash: hash, move, orgId: wantOrg, computerSalt: body.computerSalt || null, printPinned: !!body.computerPrint, orgKind: KIND }, opts);
      return { ok: false, unknown: true, code: 'org_join_unknown', because: inKind(KIND, 'It is not known yet whether joining went through. This Kosmos will ask your company again in a few minutes; if joining went through, this screen will show it.') };
    }
    r = { ok: true, data: st.data };
  }
  const was = readEnrollment(opts);   // kosmos#6859: this board's record of the same org keeps its kind too
  const sameOrg = was && r.data && r.data.org && was.org.id === r.data.org.id;
  const org = keepFamily(cleanOrg(r.data && r.data.org), r.data && r.data.org, sameOrg && was.org.kind === 'family' ? 'family' : opts && opts.orgKind);
  const role = cleanRole(r.data && r.data.role);
  const en = r.data && r.data.enrolled;
  /* #5530 review 2: thisComputer says the CALLING signer is the enrolled one. It catches a world id copied WITHOUT the
     Kosmos+ key, or a computer that registered its own key. A full copy of the data folder also carries the key
     (<world root>/remote), and is then the same signer to the company: this check cannot tell it apart (review 13). */
  /* The company said yes but did not confirm THIS Kosmos, so it is not recorded. The code is spent, so a first join is
     undone exactly as an unrecordable one is (review 19); a move is not (it would end the existing membership). */
  /* The answer must also be for the company whose consent was accepted (review 39, as review 37 for a lost answer):
     another company's name on a yes is not this join, and its record would carry the wrong company's words. */
  const otherOrg = !!(org && opts && typeof opts.orgId === 'string' && opts.orgId && org.id !== opts.orgId);
  if (!org || !role || !en || en.world !== world || en.thisComputer !== true || otherOrg) {
    const NOCONFIRM = 'Your company did not confirm this Kosmos, so it is not your work Kosmos.';
    if (review) return { ok: false, because: inKind(KIND, 'Your company did not confirm this Kosmos, so nothing changed. Kosmos tries again on its own.') };
    if (move) return { ok: false, reason: 'not_confirmed', because: inKind(KIND, NOCONFIRM + ' Press Connect Account again in a minute.') };
    return undoFirstJoin(NOCONFIRM, Object.assign({}, opts, { printSent: !!body.computerPrint, orgKind: KIND }));
  }
  // A review's Accept is not a new enrollment: it keeps the date this Kosmos joined (orgreview review 1).
  const prior = review ? held : null;
  const rec = { org, role, world, enrolledAt: prior && prior.world === world && typeof prior.enrolledAt === 'string' ? prior.enrolledAt : new Date().toISOString() };
  /* kosmos#6817 review 1: a review's Accept keeps the reviewer list and the time it was confirmed, for the same company,
     so a coordinator that then cannot read the grants still has a list to keep (the next refresh replaces it). */
  if (prior && prior.world === world && prior.org && prior.org.id === org.id && Array.isArray(prior.reviewerGrants)
    && prior.reviewerGrants.length && Number.isFinite(prior.reviewerGrantsAt)) {
    rec.reviewerGrants = cleanReviewerGrants(prior.reviewerGrants);
    rec.reviewerGrantsAt = prior.reviewerGrantsAt;
  }
  // kosmos#5536: the recoveries are kept the same way, for the same company and world, with when they were confirmed.
  if (prior && prior.world === world && prior.org && prior.org.id === org.id && Array.isArray(prior.recoveries)
    && prior.recoveries.length && Number.isFinite(prior.recoveriesAt)) {
    rec.recoveries = cleanRecoveries(prior.recoveries);
    rec.recoveriesAt = prior.recoveriesAt;
    if (prior.recoveriesMore === true) rec.recoveriesMore = true;
  }
  // The consent the person was shown, as a hash: what they accepted is then a checkable fact on this side (#5531 review 10).
  /* A print sent and NOT pinned (rollup review 16): the company says the salt is not the one on record, or its binding
     write failed, so this computer's reports would not match whatever print it holds. The join stands, but its words
     are not recorded as accepted here: it sends nothing (the joined view says so) until the person accepts again,
     which enrolls again with a fresh salt. */
  const printNotTaken = !!body.computerPrint && r.data && r.data.printPinned === false;
  if (printNotTaken) console.error('orgenroll: the company did not pin the computer print; not reporting until the words are accepted again');
  if (!printNotTaken && opts && typeof opts.consentHash === 'string' && /^[0-9a-f]{64}$/.test(opts.consentHash)) rec.consentHash = opts.consentHash;
  if (body.computerSalt) rec.computerSalt = body.computerSalt;   // the salt the pinned print was made with (#5532): leave and rollup use it
  /* Whether this join pinned a print: the company's own answer when it gives one (review 15: a print made with a salt
     it does not hold is not pinned, and waiting for one would stop reporting for nothing), else "a print was sent", the
     safe direction. Each enroll pins exactly what it sends (v1.5). */
  rec.printPinned = typeof (r.data && r.data.printPinned) === 'boolean' ? (r.data.printPinned && !!body.computerPrint) : !!body.computerPrint;
  try { writeEnrollment(rec, opts); } catch {
    try { writeEnrollment(rec, opts); } catch {   // once more: a passing error (a full disk freeing up)
      /* The company now enrolls this world, but this Kosmos cannot record it, so it would never report and never show
         Leave (review 12). A FIRST join is undone with a leave. A MOVE is not: the person was a member before, and a
         leave would end that membership too (review 13). Each says only what actually happened. */
      const NOWRITE = "This Kosmos's data folder could not be written.";
      if (review) return { ok: false, because: inKind(KIND, NOWRITE + ' Your company has your acceptance, but this Kosmos could not record it, so it is still not reporting. Fix the folder; Kosmos then tries again on its own.') };
      if (move) return { ok: false, reason: 'not_recorded', because: inKind(KIND, NOWRITE + ' Your company now names this Kosmos as your work Kosmos, but it is not reporting. Fix the folder, then press Connect Account again.') };
      return undoFirstJoin(NOWRITE, Object.assign({}, opts, { printSent: !!body.computerPrint, orgKind: KIND }));
    }
  }
  setLeavePending(false, opts);   // joined again after an unconfirmed leave: that old leave must never be sent now
  setStopped(null, opts); setLeaveRefused(null, opts); setJoinUnknown(null, opts);
  /* #5534 review 3: joined to another company than the policy in force here (a move by code): the old company's policy
     ends now, whether or not the follow-up refresh reaches the new company. */
  if (org && org.id) endForeignPolicy(opts, org.id);
  /* kosmos#5686 (b1-mac): a person's Join to another company starts its own pin (the same company's keeps it). NEVER on
     a review: the automatic re-accept (#5791) runs with no person. A review stays within the record's company, but
     that record is the one the hourly refresh rewrites from the coordinator, so a breached coordinator could rename the
     org and then refuse a report to make this run (review 1 of macsig-5686, probed). */
  if (org && org.id && !review) { try { require('./orgkeypin').joined(storeRoot(opts), org.id); } catch { /* a left pin refuses, never trusts */ } }
  return { ok: true, ...rec };
}

/* The pending leave keeps the record it cleared, so a retry the company refuses (the last admin) can put it back.
   Owner-only, read by this module alone: no route hands it, or the org id and world id inside it, to the page.
   `undo` marks the leave that takes back this Kosmos's OWN first join (one it could not keep): that one is sent while the
   account is a member at all, not only when the company names this world, since the company's not naming it here is
   exactly why it is being undone (#5531 review 21). */
function setLeavePending(on, opts, rec, undo, consentHash) {
  const file = path.join(storeRoot(opts), LEAVE_PENDING_FILE);
  // An undo keeps the consent the person accepted, so a join that cannot be undone is recorded WITH it (review 31).
  // A rewrite without a hash keeps the one already there (review 33): one unanswered retry must not drop it.
  const given = typeof consentHash === 'string' && /^[0-9a-f]{64}$/.test(consentHash) ? consentHash : null;
  const hash = given || (on && undo === true && pendingUndo(opts) ? pendingConsentHash(opts) : null);   // only an undo's own, carried forward
  /* #5532: where this leave's print comes from: the record's salt and company, else (an undo, with no record) the join's
     own, else the one this file already holds, so a rewrite never drops it. */
  const prior = on ? pendingPrintFrom(opts) : null;
  const printFrom = rec && rec.computerSalt && rec.org ? { salt: rec.computerSalt, orgId: rec.org.id, pinned: rec.printPinned === true }
    // an undo: pinned only when the join sent its print (review 17)
    : opts && typeof opts.computerSalt === 'string' && typeof opts.orgId === 'string' ? { salt: opts.computerSalt, orgId: opts.orgId, pinned: opts.printSent === true } : prior;
  /* kosmos#6251 board review 4: the kind its sentences are said in. An undo has no record, so the join's own kind (the
     call's), else the one this file already holds, so a retry of a family's undo is still said as a family's. */
  const orgKind = rec && rec.org ? kindOf(rec.org.kind) : opts && opts.orgKind ? kindOf(opts.orgKind) : on ? pendingKind(opts) : null;
  try { if (on) writeWhole(file, JSON.stringify({ at: new Date().toISOString(), rec: rec || null, undo: undo === true, consentHash: hash, world: readWorldId(opts), printFrom: printFrom || null, orgKind: orgKind || null }) + '\n'); else fs.rmSync(file, { force: true }); } catch { /* best effort */ }
}
function pendingPrintFrom(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_PENDING_FILE), 'utf8')); return j && j.printFrom && typeof j.printFrom.salt === 'string' && j.world === readWorldId(opts) ? j.printFrom : null; } catch { return null; }
}
function pendingConsentHash(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_PENDING_FILE), 'utf8')); return j && j.consentHash && j.world === readWorldId(opts) ? j.consentHash : null; } catch { return null; }
}
function pendingUndo(opts) {
  try { return JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_PENDING_FILE), 'utf8')).undo === true; } catch { return false; }
}
/* A join that got no answer, and a status that could not say: the company may hold this world while nothing here
   follows it up. This marker makes the next start or hourly pass ask once more (#5531 review 25). */
function setJoinUnknown(info, opts) {
  const file = path.join(storeRoot(opts), JOIN_UNKNOWN_FILE);
  try {
    if (!info) { fs.rmSync(file, { force: true }); return; }
    writeWhole(file, JSON.stringify({ at: new Date().toISOString(), consentHash: info.consentHash || null, move: info.move === true, orgId: typeof info.orgId === 'string' ? info.orgId : null, computerSalt: typeof info.computerSalt === 'string' ? info.computerSalt : null, printPinned: info.printPinned === true, orgKind: kindOf(info.orgKind) }) + '\n');   // a join with no known kind is recorded as a company's (unknown reads as a company)
  } catch { /* best effort */ }
}
function joinUnknownAge(opts) { const j = joinUnknown(opts); const t = j ? Date.parse(j.at || '') : NaN; return Number.isFinite(t) && t <= Date.now() ? Date.now() - t : null; }
function joinUnknown(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), JOIN_UNKNOWN_FILE), 'utf8')); return j && typeof j === 'object' ? j : null; }
  catch { return null; }
}
/* A retried leave the company refused as the last admin puts the enrollment back, so this Kosmos reports again. The
   person was told it had stopped, so the screen's next read says once that it did not (#5531 review 21). */
function leaveRefusedFor(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_REFUSED_FILE), 'utf8')); return j && typeof j.name === 'string' ? j.name : null; }
  catch { return null; }
}
function setLeaveRefused(name, opts, kind) {
  const file = path.join(storeRoot(opts), LEAVE_REFUSED_FILE);
  try { if (name == null) fs.rmSync(file, { force: true }); else writeWhole(file, JSON.stringify({ at: new Date().toISOString(), name, kind: kind === 'undo' ? 'undo' : 'leave' }) + '\n'); } catch { /* the screen just does not say it */ }
}
function leaveRefusedKind(opts) {
  try { return JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_REFUSED_FILE), 'utf8')).kind === 'undo' ? 'undo' : 'leave'; } catch { return null; }
}
function clearLeaveRefused(opts) { setLeaveRefused(null, opts); }
function pendingRecord(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_PENDING_FILE), 'utf8')); return j && j.rec && j.rec.org ? j.rec : null; } catch { return null; }
}
/* Why this world stopped without the person leaving here: the company no longer names it. The screen's next read of
   GET /api/org shows it once and clears it; a join or a leave also clears it. */
function stoppedFor(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), STOPPED_FILE), 'utf8')); return j && typeof j.name === 'string' ? j.name : null; }
  catch { return null; }
}
/* kosmos#6567: the kind of the org that stopped naming this world, kept beside its name, so the screen's note can say it
   in the family's words once the record that knew the kind is gone. A note written before kinds were kept reads as a
   company's (kindOf). */
function stoppedKind(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(storeRoot(opts), STOPPED_FILE), 'utf8')); return kindOf(j && j.kind); }
  catch { return kindOf(null); }
}
function clearStopped(opts) { setStopped(null, opts); }
function setStopped(name, opts, kind) {
  const file = path.join(storeRoot(opts), STOPPED_FILE);
  try {
    if (name == null) { fs.rmSync(file, { force: true }); return; }
    writeWhole(file, JSON.stringify({ at: new Date().toISOString(), name, kind: kindOf(kind) }) + '\n');
  } catch { /* the screen just does not say it */ }
}
function leavePending(opts) { return fs.existsSync(path.join(storeRoot(opts), LEAVE_PENDING_FILE)); }

/* Leave the company. The record is cleared first, so this world stops reporting at once, whatever the answer.
   - The company refused for good while you are still in it (org_last_admin): the record comes back, and the page
     keeps showing you joined, because you are.
   - Already not a member (org_not_member): left.
   - No answer: a pending leave is kept, and the next start or hourly pass sends it again. */
async function leave(opts) { return oneAtATime(() => leaveNow(opts)); }

/* A join whose outcome was unknown (review 25): ask once. Bound here: the person accepted, so it is recorded with the
   consent they were shown. A first join bound to this world elsewhere: undone, as the answered path does. Not bound:
   the marker goes. Unclear: kept for the next pass. */
async function settleUnknownJoin(unsure, opts) {
  const KIND = unsure.orgKind || recKind(opts);   // kosmos#6251: the org's kind, as this board knows it, for every sentence below
  const world = readWorldId(opts);
  const st = await signed('POST', ROUTES.status, {}, opts);
  const d = st.ok ? st.data : null;
  // One age for both "not made" settles. An unreadable time, or one in the future (a clock set back), counts as old
  // (reviews 30, 33, 39).
  const t0 = Date.parse(unsure.at || '');
  const old = !(Number.isFinite(t0) && t0 <= Date.now()) || Date.now() - t0 >= SETTLE_AFTER_MS;
  /* Another company named here is not this join (review 37): the account is still in the old one. Settled only once the
     marker is old enough, like any "not made" (review 38): a read too soon can still show the old company before the
     new join is saved. Until then the marker stays, and a pending leave older than it waits. */
  if (unsure.orgId && d && d.member === true && d.org && typeof d.org.id === 'string' && d.org.id !== unsure.orgId) {
    if (!old) return { ok: false, enrolled: false, because: 'Too soon to say the join was not made.' };
    setJoinUnknown(null, opts);
    return { ok: true, enrolled: false };
  }
  const verdict = statusVerdict(d, world);
  if (verdict === 'unclear') return { ok: false, enrolled: false, because: inKind(KIND, "Your company's answer was not complete.") };
  if (verdict !== 'here' && !old) return { ok: false, enrolled: false, because: 'Too soon to say the join was not made.' };   // kept
  /* kosmos#6859: the marker is removed after what replaces it is written (the record, or the undo's pending leave),
     since orgenroll.kindStrict reads a computer with none of the three files as joined to nobody. */
  if (verdict === 'here') {
    const org = keepFamily(cleanOrg(d.org), d.org, KIND), role = cleanRole(d.role);
    if (!org || !role) { setJoinUnknown(null, opts); return { ok: false, enrolled: false, because: inKind(KIND, "Your company's answer was not complete.") }; }
    const rec = { org, role, world, enrolledAt: new Date().toISOString() };
    if (unsure.consentHash) rec.consentHash = unsure.consentHash;
    if (unsure.computerSalt) rec.computerSalt = unsure.computerSalt;   // #5532: the salt the join's print was made with
    if (unsure.printPinned === true) rec.printPinned = true;
    try { writeEnrollment(rec, opts); } catch { return { ok: false, enrolled: false, because: "This Kosmos's data folder could not be written." }; }   // the marker is still there
    setJoinUnknown(null, opts);
    setStopped(null, opts);
    setLeavePending(false, opts);   // joined again after an unconfirmed leave: that old leave must never be sent now (review 35)
    // kosmos#5686 (b1-mac): the join a person made (its marker exists only after their Accept) starts its own pin, but
    // only when the marker names the company they accepted (review 2: with none, the org is the coordinator's word).
    if (unsure.orgId && unsure.orgId === org.id) try { require('./orgkeypin').joined(storeRoot(opts), org.id); } catch { /* a left pin refuses, never trusts */ }
    const policy = takePolicy(d, opts, org.id);   // #5534 review 1: the settled join's answer carries the policy too
    return { ok: true, enrolled: true, member: true, ...rec, ...(policy ? { policy } : {}) };
  }
  if (verdict === 'notHere' && !unsure.move && namesThisWorld(d, world)) {
    // The join's own salt, company and whether it sent a print, from the marker (review 17), so the undo carries the print.
    const joinPrint = { computerSalt: unsure.computerSalt || undefined, orgId: unsure.orgId || undefined, printSent: unsure.printPinned === true, orgKind: KIND || undefined };   // kosmos#6251 board review 5: the undo is said in the join's kind
    setLeavePending(true, Object.assign({}, opts, joinPrint), null, true, unsure.consentHash);   // bound elsewhere: the undo is sent by the pending-leave path
    setJoinUnknown(null, opts);
    return leaveNow(opts, true);
  }
  setJoinUnknown(null, opts);
  return { ok: true, enrolled: false };
}
/* The company names THIS world's id (on this computer or another): what a join of this world left. NOT "no world at all":
   that is also what the company shows while the same account's join from another computer is still landing, and an
   undo sent then would end that membership (review 28). */
function namesThisWorld(d, world) {
  if (!d || d.member !== true || !world) return false;
  return !!d.enrolled && typeof d.enrolled === 'object' && d.enrolled.world === world;
}
/* What a status answer says about THIS world, in one place (leave and refresh both read it, review 11):
   'here'    the company enrolls this world on this computer;
   'gone'    not a member at all;
   'notHere' a member, but enrolled nowhere, as another world, or as this world on another computer;
   'unclear' anything else (a field missing, an unreadable local id): change nothing. */
function statusVerdict(d, world) {
  if (!d || typeof d !== 'object') return 'unclear';
  if (d.member === false) return 'gone';
  if (d.member !== true) return 'unclear';
  const e = d.enrolled;
  if (e === null) return 'notHere';
  if (!e || typeof e !== 'object' || typeof e.world !== 'string' || !world) return 'unclear';
  if (e.world === world && e.thisComputer === true) return 'here';
  if (e.world !== world || e.thisComputer === false) return 'notHere';
  return 'unclear';
}

/* Retire this world's id whenever its enrollment ends for good, so the old id is never sent again. This does NOT make a
   later join unlinkable: every org request is signed by this computer's Kosmos+ identity, under the same account. */
function retireWorldId(opts) {
  try { fs.rmSync(path.join(storeRoot(opts), WORLD_ID_FILE), { force: true }); } catch { /* kept; harmless */ }
  // A join marker for the retired id can never settle (no id to match), so it goes with it (review 36).
  setJoinUnknown(null, opts);
  // And the words accepted for it (#5532): a later join remembers its own before it sends.
  try { fs.rmSync(path.join(storeRoot(opts), CONSENT_FILE), { force: true }); } catch { /* unread without a matching record */ }
  /* kosmos#5686 (b1-mac): and the company backup key pinned for it (orgkeypin.js). HERE, not in clearEnrollment: a
     Leave clears the record before the company answers and puts it back when it refuses (last admin), and a pin
     dropped then would be taken afresh with no Join; every ending that is final retires the id. */
  try { require('./orgkeypin').clear(storeRoot(opts)); } catch { /* best effort: a left pin refuses, never trusts */ }
}

async function leaveNow(opts, retry) {
  const KIND = recKind(opts) || pendingKind(opts);   // kosmos#6251: the org's kind, as this board knows it, for every sentence below
  /* Leave ends the whole membership, so only the world the company enrolls (or one whose leave is unconfirmed) sends
     it. A world the company already stopped naming, or a stale record naming another world, clears locally and sends
     NOTHING: the membership may now be another world's or another computer's, and must not be ended from here. */
  if (!isEnrolledHere(opts) && !leavePending(opts)) {
    /* The id goes too, as on every other ending: kept, the next hourly pass could find the company naming this world and
       quietly take the enrollment back with no consent shown here (#5531 review 18). */
    clearEnrollment(opts); setStopped(null, opts); retireWorldId(opts);
    return { ok: true, localOnly: true };
  }
  const before = readEnrollment(opts) || pendingRecord(opts);
  const undo = pendingUndo(opts);
  setLeaveRefused(null, opts);
  /* The pending marker goes down BEFORE the record goes, so a restart in between can never leave neither: the next pass
     then sends the leave (review 32). Every clear outcome below removes it. */
  setLeavePending(true, opts, before, undo, pendingConsentHash(opts));
  /* #5534 review 3: what was in force, so a leave the company refuses (last admin) can put it back when its answer
     carries no policy field (an older coordinator). A leave not yet confirmed still drops it at once: the person chose
     to leave, and this Kosmos stops reporting at the same moment (decided on the card). That is a deliberate way for
     the person to lift the policy on their own Mac, as removing the files is; the company sees the reports stop. */
  let heldPolicy = null;
  try { heldPolicy = policyMod(opts).snapshot(); } catch { heldPolicy = null; }
  clearEnrollment(opts);   // stop at once, whatever happens next
  /* Ask first. A leave ends the WHOLE membership (by account, not by computer), so it is sent only when the company
     confirms this world AND this signer. That stops a stale record, a moved enrollment, and a copy whose Kosmos+ key
     was re-registered; a full copy that carries the key is the same signer and is NOT stopped here (review 13). A clear answer
     that this is not the enrolled world clears locally and sends nothing; no answer leaves it pending, asked again. */
  const st = await signed('POST', ROUTES.status, {}, opts);
  const verdict = statusVerdict(st.ok ? st.data : null, readWorldId(opts));
  if (verdict === 'gone') { setLeavePending(false, opts); setStopped(null, opts); retireWorldId(opts); return { ok: true }; }
  /* A pending undo is sent only while the company still names THIS world (on any computer) or no world at all: that
     is the join being undone. Enrolled as ANOTHER world, the membership is one the person set up since, from another
     Kosmos, and must not be ended from here (#5531 review 23). */
  const undoSend = undo && verdict === 'notHere' && namesThisWorld(st.ok ? st.data : null, readWorldId(opts));
  if (verdict === 'notHere' && !undoSend) {   // still a member, enrolled elsewhere: this world stops and forgets its id, nothing is sent
    setLeavePending(false, opts); setStopped(null, opts); retireWorldId(opts);
    return { ok: true, localOnly: true };
  }
  if (verdict !== 'here' && !undoSend) {
    setLeavePending(true, opts, before, undo);
    return { ok: false, pending: true, because: inKind(KIND, 'Leaving could not be confirmed yet. This Kosmos has stopped reporting, and it will tell your company again.') };
  }
  // #5532: the print the company pinned, or the leave is refused as a copy's. A read still retrying keeps it pending.
  // From the pending-leave file, else the record's own (that file is written best-effort; review 13).
  const from = pendingPrintFrom(opts) || (before && before.computerSalt && before.org ? { salt: before.computerSalt, orgId: before.org.id, pinned: before.printPinned === true } : null);
  const pf = from ? pinnedWait(printFields(from.salt, from.orgId), from.pinned === true) : { send: 'none', fields: {} };
  if (pf.send === 'later' || pf.send === 'error') {
    setLeavePending(true, opts, before, undo);
    return { ok: false, pending: true, because: inKind(KIND, 'Leaving could not be sent yet. This Kosmos has stopped reporting, and it will tell your company again.') };
  }
  const r = await signed('POST', ROUTES.leave, pf.fields, opts);
  const code = r.ok ? null : codeOf(r.because);
  if (r.ok || code === 'org_not_member') {
    setLeavePending(false, opts); setStopped(null, opts);
    retireWorldId(opts);   // left for good
    return { ok: true };
  }
  if (code === 'org_last_admin') {
    /* Still enrolled here: the record goes back. With none left (a first join this Kosmos could not record, whose undo
       also failed), it is rebuilt from the status answer that just confirmed this world. If it cannot be written, the
       leave stays pending, so the next pass asks again rather than nothing ever asking (#5531 review 17). */
    const d = st.data || {};
    const org = cleanOrg(d.org), role = cleanRole(d.role);
    // Rebuilt only when the company named this world HERE: an undo's notHere must never become a record (review 23).
    const back = before || (verdict === 'here' && org && role ? { org, role, world: readWorldId(opts), enrolledAt: new Date().toISOString() } : null);
    // An undo refused: the person DID accept the words for this world, so the record carries them (review 31).
    const hashBefore = pendingConsentHash(opts);
    if (back && !before && undo && hashBefore) back.consentHash = hashBefore;
    /* And the salt its print was pinned with (rollup review 12): without it every rollup goes without the print, which
       the company refuses as a copy's and logs against the real computer. Only for the same company. */
    const pf0 = pendingPrintFrom(opts);
    if (back && !back.computerSalt && pf0 && back.org && pf0.orgId === back.org.id) { back.computerSalt = pf0.salt; if (pf0.pinned === true) back.printPinned = true; }
    let kept = false;
    if (back) { try { writeEnrollment(back, opts); kept = true; } catch { /* below */ } }
    /* #5534 reviews 2 and 4: still enrolled, so the policy cleared with the record above comes back first, then this
       answer's is taken over it as on any refresh: a newer one applies, a refused one leaves the restored one in force,
       and one of another company than the record's is ended. Not covered (review 5, decided): a leave left pending
       and retried after a restart snapshots after the first clear, so a later last-admin refusal from a coordinator
       without the field brings nothing back; the next refresh from a current coordinator restores the policy. */
    if (kept && back.org) {
      try { policyMod(opts).restore(heldPolicy); } catch { /* best effort */ }
      takePolicy(d, opts, back.org.id);
    }
    setLeavePending(!kept, opts, back, undo, hashBefore);
    // Told "stopped" (or "not reporting") earlier: say once that it reports again, in words for what was refused (reviews 27, 31).
    if (kept && retry) setLeaveRefused((back.org && back.org.name) || inKind(KIND, 'your company'), opts, undo ? 'undo' : 'leave');
    return { ok: false, still: true, code, because: sayCode('org_last_admin', KIND) };
  }
  setLeavePending(true, opts, before, undo);
  // The person's sentence, whatever the raw reason: they must hear that this Kosmos stopped and the leave will be sent.
  return { ok: false, pending: true, code, because: inKind(KIND, 'Leaving could not be confirmed yet. This Kosmos has stopped reporting, and it will tell your company again.') };
}

/* On start and hourly (#6232; server.js ORG_REFRESH_MS):
   ask the coordinator. member:false, or an enrollment naming another world, clears this world's
   record (removed, left, or moved elsewhere). An unreachable coordinator changes nothing. */
async function refresh(opts) { return oneAtATime(() => refreshNow(opts)); }
/* kosmos#6560: the cheap membership check, asked often while enrolled (server.js orgMemberCheckIfDue). The status route
   with { lite: true } answers only member and enrolled, none of the words, salt or signed policy that make the full
   answer an hourly read. It changes NOTHING here: it says whether a full refresh is owed now. 'ended' only on a clear
   gone or notHere (statusVerdict, the same reading refresh makes); an unclear answer, or none, is 'same'. 'nocheap'
   when the answer is not marked lite (an older coordinator answered in full), so the caller stops asking. */
async function memberCheck(opts) {
  if (!readEnrollment(opts) || leavePending(opts) || joinUnknown(opts)) return { result: 'notenrolled' };
  const world = readWorldId(opts);
  if (!world) return { result: 'same' };
  const r = await signed('POST', ROUTES.status, { lite: true }, opts);
  if (!r || !r.ok || !r.data || typeof r.data !== 'object') return { result: 'same' };
  if (r.data.lite !== true) return { result: 'nocheap' };
  const v = statusVerdict(r.data, world);
  return { result: v === 'gone' || v === 'notHere' ? 'ended' : 'same' };
}
function pendingAt(opts) {
  try { return Date.parse(JSON.parse(fs.readFileSync(path.join(storeRoot(opts), LEAVE_PENDING_FILE), 'utf8')).at || ''); } catch { return NaN; }
}
async function refreshNow(opts) {
  /* A join whose outcome is unknown and NEWER than a pending leave is settled first: the person joined again after
     that leave, and if the join landed, sending the old leave would end the membership they just accepted (review 35).
     Settled as made: recorded, and the old leave dropped (as a successful join does). Not made: the leave goes on. */
  const later = joinUnknown(opts);
  if (later && leavePending(opts) && !(Date.parse(later.at || '') < pendingAt(opts))) {
    const s = await settleUnknownJoin(later, opts);
    if (s.enrolled) return s;
    if (joinUnknown(opts)) return { ok: false, enrolled: false, because: s.because };   // still unknown: the old leave waits
  }
  if (leavePending(opts)) {   // a leave the company has not confirmed: send it again, report nothing meanwhile
    const r = await leaveNow(opts, true);
    if (r.still) return { ok: false, still: true, enrolled: isEnrolledHere(opts), code: r.code, because: r.because };   // refused as the last admin: joined again
    return { ok: r.ok, enrolled: false, stopped: true, pending: !!r.pending, because: r.because };
  }
  const before = readEnrollment(opts);
  // kosmos#6251 (board review 4): the kind of the record read here, after the paths above that settle or leave first.
  const KIND = before && before.org ? before.org.kind : null;
  if (before && fs.existsSync(path.join(storeRoot(opts), JOIN_UNKNOWN_FILE))) setJoinUnknown(null, opts);   // a record settles it: no follow-up beside one (review 27)
  // kosmos#6859: a join marker that cannot be read says nothing and is removed, as one beside a record is above;
  // kept, orgenroll.kindStrict would read it as damage and keep outside contact closed for good.
  if (!before && !joinUnknown(opts) && fs.existsSync(path.join(storeRoot(opts), JOIN_UNKNOWN_FILE))) setJoinUnknown(null, opts);
  const unsure = before ? null : joinUnknown(opts);
  if (unsure) return settleUnknownJoin(unsure, opts);
  /* No local world id: nothing can match, so nothing is asked (review 14). A missing id file means the record is stale
     (cleared here, sent nothing); one that exists but cannot be read is left alone, like any unclear answer. */
  if (!readWorldId(opts)) {
    if (before && !fs.existsSync(path.join(storeRoot(opts), WORLD_ID_FILE))) {
      clearEnrollment(opts);
      setStopped((before.org && before.org.name) || inKind(KIND, 'your company'), opts, KIND);   // the screen says once that it stopped (review 22)
      tellEnded(opts);   // #6232
    }
    return { ok: false, because: 'This Kosmos has no id of its own.', enrolled: false };
  }
  const r = await signed('POST', ROUTES.status, {}, opts);
  if (!r.ok || !r.data || typeof r.data !== 'object') return { ok: false, because: sayFor(r && r.because, 'not checked', null, KIND), enrolled: !!before };
  const d = r.data;
  const world = readWorldId(opts);
  /* Stop only on a CLEAR answer (statusVerdict 'gone' or 'notHere'). Any other shape changes nothing, like an
     unreachable coordinator: one odd reply must not end an enrollment the company still holds, with no way back. */
  const verdict = statusVerdict(d, world);
  if (verdict !== 'here') {
    if (verdict === 'unclear') return { ok: false, because: inKind(KIND, 'Your company\'s answer was not complete.'), enrolled: !!before };
    if (before) { clearEnrollment(opts); setStopped((before.org && before.org.name) || inKind(KIND, 'your company'), opts, KIND); retireWorldId(opts); tellEnded(opts); }
    return { ok: true, enrolled: false, member: d.member === true, stopped: !!before, org: d.member === true ? cleanOrg(d.org) : null };
  }
  const org = cleanOrg(d.org);
  const role = cleanRole(d.role);
  if (!org || !role) return { ok: false, because: inKind(KIND, 'Your company\'s answer was not complete.'), enrolled: !!before };
  // kosmos#6859: an org's kind does not change, so an answer that names none (an older coordinator's) leaves a
  // family's record a family's; read as a company's, it would let a child's agents out (orgpolicy.contactAllows).
  keepFamily(org, d.org, before && before.org && before.org.id === org.id ? before.org.kind : null);
  const rec = { org, role, world, enrolledAt: (before && before.enrolledAt) || new Date().toISOString() };
  /* kosmos#6752: this answer's reviewer grants. kosmos#6817: a coordinator sends [] for none and leaves the field out
     only when it could not read them (kosmos-relay #542), so an answer WITHOUT the field keeps the list this record
     had, for the same world and company, with the time it was last confirmed (`reviewerGrantsAt`, epoch ms); the page
     says how old a list is and drops grants past 30 days itself. An older coordinator never sends the field, so its
     records never have a list to keep. */
  if (Array.isArray(d.reviewerGrants)) {
    const grants = cleanReviewerGrants(d.reviewerGrants);
    if (grants.length) rec.reviewerGrants = grants;
    rec.reviewerGrantsAt = Date.now();
  } else if (before && before.world === world && before.org && before.org.id === org.id
    && Array.isArray(before.reviewerGrants) && before.reviewerGrants.length && Number.isFinite(before.reviewerGrantsAt)) {
    // Review 1: only a list with a confirmed time is kept; one without came from before "absent" meant "unread".
    rec.reviewerGrants = cleanReviewerGrants(before.reviewerGrants);
    rec.reviewerGrantsAt = before.reviewerGrantsAt;
  }
  /* kosmos#5536: the recoveries of this member's own backup, by the same rule (kosmos-relay #781): [] for none, the field
     left out only when the coordinator could not read its log, so an answer without it keeps the confirmed list. */
  if (Array.isArray(d.recoveries)) {
    const recs = cleanRecoveries(d.recoveries);
    // A list whose every row was malformed is cleaned to none and still counts as read: the coordinator answered.
    if (recs.length) rec.recoveries = recs;
    // `recoveriesMore`: the coordinator left older ones in its window out (it sends at most 50). Kept only with a list
    // to sit under: an answer whose every row was malformed shows nothing, older ones included.
    if (recs.length && d.recoveriesMore === true) rec.recoveriesMore = true;
    rec.recoveriesAt = Date.now();
  } else if (before && before.world === world && before.org && before.org.id === org.id
    && Array.isArray(before.recoveries) && before.recoveries.length && Number.isFinite(before.recoveriesAt)) {
    rec.recoveries = cleanRecoveries(before.recoveries);
    rec.recoveriesAt = before.recoveriesAt;
    if (before.recoveriesMore === true) rec.recoveriesMore = true;
  }
  /* kosmos#7586: whether company backup is on at the coordinator, this member's last backup there (unix seconds, null
     for none), and when this answer arrived (backupSeenAt, epoch ms), for orgpolicy.backupLate. Set only from an answer
     that carries backupOn, and not copied from the previous record when a later answer lacks it. */
  if (typeof d.backupOn === 'boolean') {
    rec.backupOn = d.backupOn;
    rec.backupAt = d.backupOn && Number.isFinite(d.backupAt) ? d.backupAt : null;
    rec.backupSeenAt = Date.now();
  }
  // The consent belongs to the world it was shown for: never carried onto a record for another world (review 28).
  if (before && before.consentHash && before.world === world) rec.consentHash = before.consentHash;
  // #5532: the salt belongs to the company its print was pinned for; a different company on the answer drops it (review 11).
  if (before && before.computerSalt && before.world === world && before.org && before.org.id === org.id) { rec.computerSalt = before.computerSalt; if (before.printPinned === true) rec.printPinned = true; }
  let saved = true;
  try { writeEnrollment(rec, opts); } catch { saved = false; /* keep the old record; the next refresh tries again */ }
  // Review 1: a policy only once the enrollment it belongs to is on record here, or a later stop would never clear it.
  /* Review 3: a policy of another company than this answer's: it ends BEFORE the new one is applied, so a bundle of
     the new company's that is refused leaves no policy rather than the old company's. Keyed on the policy's own
     company, not the record's, so a move by code that never cleared is caught here too. */
  // Not saved: the old record stands, but a policy of another company than this answer's still ends now (review 7).
  const policy = saved ? takePolicy(d, opts, org.id) : (endForeignPolicy(opts, org.id), null);
  return { ok: true, enrolled: true, member: true, ...rec, ...(policy ? { policy } : {}) };
}

/* #5534 review 3: a policy of another company than `orgId` ends (a move, or a company change on the answer), so a
   refused or missing bundle of the new company leaves no policy rather than the old company's. */
function endForeignPolicy(opts, orgId) {
  // The applied one, or a bundle on disk not yet applied (review 5: it would apply at the next create).
  try { const m = policyMod(opts); const had = m.appliedOrg(), waiting = m.bundleOrg(); if ((had && had !== orgId) || (waiting && waiting !== orgId)) m.clear(); } catch { /* best effort */ }
}

/* The policy on a status answer `d` that confirmed this Kosmos as `orgId`'s, the same way on every path that has one
   (refresh, a settled join, a refused leave; review 4). Another company's policy ends first (review 3). A bundle is
   applied, or refused with the last good one kept. No bundle (`policy: null`, or no field from an older coordinator)
   changes nothing (review 5): the coordinator keeps every company's newest policy and has no way to delete one, so a
   company lifts its rules by saving an open policy, which is signed; an unsigned null must not lift them. Returns
   what applyPolicy does. */
function takePolicy(d, opts, orgId) {
  endForeignPolicy(opts, orgId);
  return applyPolicy(d && d.policy, opts, orgId);
}

/* #5534 (E0.5): the coordinator serves the company's policy, signed, on this enrolled computer's status answer (null when
   the company has saved none). It is written where engine/orgpolicy.js reads it and applied there, which verifies it
   AGAIN against the pinned coordinator key and refuses a forged, tampered, expired or older one, keeping the last good
   one in force. { version, refused } or null when the answer carried no policy. Never throws: a policy that cannot be
   saved or applied leaves the enrollment as it is, and the next refresh (on start and hourly) tries again. */
function applyPolicy(token, opts, orgId) {
  if (typeof token !== 'string' || !token) return null;
  if (token.length > 64 * 1024) return { version: null, refused: 'the policy is larger than this Kosmos accepts' };
  const orgpolicy = policyMod(opts);
  /* Review 1: a bundle for another company than the one this answer names is not saved (a coordinator mix-up). A
     mix-up guard, not a security check: the payload is read before its signature is checked, and orgpolicy.refresh()
     verifies the whole bundle against the pinned key. */
  if (orgId) {
    let named = null;
    try { named = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8')).org; } catch { named = null; }
    if (named !== orgId) return { version: null, refused: 'the policy names another company than this answer' };
  }
  try {
    const file = orgpolicy.BUNDLE();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = file + '.' + process.pid + '.tmp';
    try { fs.writeFileSync(tmp, token, { mode: 0o600 }); fs.renameSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
    const r = orgpolicy.refresh();
    return { version: r.applied ? r.applied.version : null, refused: r.refused || null };
  } catch (e) {
    return { version: null, refused: 'the policy could not be saved: ' + ((e && e.message) || e) };
  }
}

module.exports = {
  onEnrollmentEnded,   // #6232 review 10
  ROUTES, WORLD_ID_FILE, ENROLLMENT_FILE, LEAVE_PENDING_FILE, JOIN_UNKNOWN_FILE, CODE, SAY, FAMILY_SAY, inKind, kindHere, kindStrict, kindNow, kindOf, codeOf,
  cleanReviewerGrants, MAX_REVIEWER_GRANTS, // kosmos#6752
  cleanRecoveries, MAX_RECOVERIES, // kosmos#5536
  worldId, siblingId, SIBLING_ID_FILE, STOPPED_FILE, holdsEnrollment, WORLD_ID, readEnrollment, leavePending, joinUnknown, joinUnknownAge, mayReport, SETTLE_AFTER_MS, stoppedFor, stoppedKind, clearStopped, leaveRefusedFor, leaveRefusedKind, clearLeaveRefused, consentHash, isEnrolledHere, cleanConsent, preview, memberPreview, memberPeek, enroll, leave, refresh, memberCheck, CONSENT_FILE, acceptedConsent, acceptedNever,
  consentWithdrawn, reacceptWords, reportPrint, reviewHere,
  NAMES_MODEL,   // kosmos#10826
  NAMES_USAGE,   // kosmos#10826 (its test checks the model line is not read as usage)
};
