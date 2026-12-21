'use strict';
/**
 * Phone notifications (#718). When the person has turned them on, the board
 * tells the Kosmos+ coordinator that an agent needs them or answered them, and
 * the coordinator pushes it to their phones through the Kosmos phone app (Josh,
 * 2026-09-24: apps only). Josh, 2026-09-24: "100% the main reason we want
 * mobile apps is for push notifications."
 *
 * ON BY DEFAULT ONCE THIS COMPUTER IS CONNECTED TO KOSMOS+ (#6488; Josh,
 * 2026-10-18 09:43: "Let's have notifications switched on by default"). A
 * computer whose person never touched the switch is turned on by
 * ensureDefaultOn; one whose person turned it off stays off (masterChoice says
 * how the two are told apart). Nothing is sent while off, and an unreadable
 * setting reads as off. This is not the "something happened" seam deleted in
 * #2623 (#2631): that sent to our own endpoint with the install id. This sends
 * only to the coordinator the Mac is already connected to, which the person
 * chose by connecting it, and with its own random id (`notifyId`), never
 * ping.installId() (kosmos#5995: this file does not send that one; engine/ping.js
 * lists the files that do).
 *
 * What leaves the Mac per event is exactly `payload()` below: the kind, the
 * agent's shown name, its session name, the project name when there is one, an
 * event id, the time, notifyId, and (kosmos#9773) the icon number when the board
 * counted one. Never a message's words. The coordinator
 * adds the Mac's own address, which is where a tap on the phone opens.
 *
 * The notify-only token is minted at the coordinator's
 * POST /v1/mac/notify-credential, which requires the Mac's request signature;
 * the board makes no signatures ("NO CRYPTO HERE", engine/remote.js), so it asks
 * the tunnel binary to (remote.macRequest, the mac-request verb). A TLS client
 * certificate alone is not that signature (#3626). The token is kept owner-only
 * in the tunnel's state dir and can send events and nothing else.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
const http = require('node:http');
const { URL } = require('node:url');
const remote = require('./remote');

// 🛑 THE SHIP GATE (Liu Kang, 2026-09-24). While this is false the Settings section is hidden, turning on is refused,
// and nothing is sent even if the switch file says on. A constant, not an env var or a setting, so only a release can
// change it. Tests use setAvailableForTests.
// #4194: OPEN. A phone app that receives now exists (the Android test build, vc3 #4165: a real push under the Kosmos
// icon #4172, the tap routes to the agent #4178), so Josh's phone can be tested end to end. Both apps are in
// their stores now, and the Settings section says where to get them (kosmos#11240). #6488: on by default once
// connected (ensureDefaultOn), unless the person turned it off; nothing reaches a phone
// until one is registered. The bundle refuses to ship this open with a connector that lacks
// `mac-request` (tools/lib/connector-verbs.sh).
const PHONE_APP_CAN_RECEIVE = true;
let available = PHONE_APP_CAN_RECEIVE;
function setAvailableForTests(on) { available = on === true; }

// What a phone hears about. #6254: `posted` (a room post that names the person,
// or any other room post when the person opts in) and `ready` (work waiting for
// their check, from `kosmos task built`) join the two originals. The coordinator
// accepts all of these; what the board sends is gated per kind below.
const KINDS = new Set(['needs_you', 'replied', 'posted', 'ready']);
// #6254: one switch per kind, under the master `on`. Each reads as ITS OWN
// default when the setting is missing or unreadable, never all-on (and the
// master gates them on top: on by default once connected, #6488). `postedRoom` (any other room post) is
// the only default-off one; a busy room is opt-in and coalesced (below).
const KIND_DEFAULTS = { needsYou: true, replied: true, postedMention: true, ready: true, postedRoom: false };
// The coordinator mints "knt1_" + random ids; anything else is not a token and
// is refused before it is stored or put in a header.
const TOKEN_SHAPE = /^knt1_[A-Za-z0-9_-]{8,200}$/;
const NOTIFY_ROUTE = '/v1/mac/notify';
const CREDENTIAL_ROUTE = '/v1/mac/notify-credential';
const ACK_ROUTE = '/v1/mac/notify-ack';   // kosmos#7794 (#3540): a needs_you that is dealt with is not emailed
const BADGE_ROUTE = '/v1/mac/badge';   // kosmos#9773: the icon number changed with no event to carry it
// A notification is fire and forget; after 4 s the socket is dropped, the same
// bound as engine/mac-standing.js.
const TIMEOUT_MS = 4000;
// The coordinator's caps in UTF-8 BYTES (coordinator/src/notify.rs `caps`, Rust
// String::len); it refuses anything over, so capping by characters would drop a
// non-ASCII name silently.
const CAPS = { id: 120, agent: 80, session: 80, project: 120 };
// At most one needs_you buzz per agent per this long: permission prompts file a
// needs_you each, and a busy session would otherwise buzz on every one.
const NEEDS_YOU_COOLDOWN_MS = 5 * 60 * 1000;
// #6254: per-agent cooldown for `ready` (a task built) and a names-you `posted`,
// the same shape as needs_you. `replied` has none here: its replies are gathered
// instead, never dropped (replyTurn). `postedRoom` is per-ROOM: at most one buzz per room per 10 minutes,
// so a busy opted-in room cannot flood the phone.
const READY_COOLDOWN_MS = 5 * 60 * 1000;
const POSTED_MENTION_COOLDOWN_MS = 5 * 60 * 1000;
const POSTED_ROOM_COOLDOWN_MS = 10 * 60 * 1000;
const COOLDOWN_PRUNE_MS = POSTED_ROOM_COOLDOWN_MS;   // the longest; an entry older than this has expired for every class

const file = () => path.join(remote.stateDir(), 'phone-notify.json');
/* #7448 (after #7446: a demo board signed in to a real account pushed its made-up agents to that person's phone): a
   computer can be marked never to send phone notices, for a demo or test install. Either the file below (made once by
   whoever sets the install up, kept across restarts, updates and Forget computer: it sits beside remote.json, outside
   the tunnel state dir that Forget empties, as the person's own off does) or KOSMOS_NO_PHONE_NOTICES=1 (a check run). While
   marked: nothing is sent, the switch never turns itself on, a press is refused with the reason, and Settings says
   why. The coordinator may still keep its own list (#7446); this is the board's half, so it holds wherever it runs. */
const noPushFile = () => path.join(path.dirname(remote.FILE), 'no-phone-notices');
function noPush() {
  if (process.env.KOSMOS_NO_PHONE_NOTICES === '1') return true;
  // Review 1: only "not there" is unmarked; any other failure to look (no permission, a broken path) counts as marked.
  try { fs.lstatSync(noPushFile()); return true; } catch (e) { return !(e && e.code === 'ENOENT'); }
}
const NO_PUSH_WHY = 'this computer was set up as a demo or test install, so it never sends phone notices';   // Mona Lisa's words (#7448)
// #6488: the person's off, kept beside remote.json and OUTSIDE the tunnel state dir, because removing this computer
// from Kosmos+ deletes that dir (remote.forget), and a reconnect must not turn back on what the person turned off.
// It holds only { off: true }: no token. Written by turnOff (and by ensureDefaultOn, copying an off from before
// #6488), removed by a turn-on. It belongs to this computer (this
// data folder), not to a Kosmos+ account: a different person connecting it later keeps the earlier off. If removing
// it after a turn-on fails, it is left behind: still 'on' now (on wins), and after a reconnect it reads as off, the
// safe direction.
const choiceFile = () => path.join(path.dirname(remote.FILE), 'phone-notify-choice.json');
function choiceSaysOff() {
  try { const c = JSON.parse(fs.readFileSync(choiceFile(), 'utf8')); return !!(c && c.off === true); } catch { return false; }
}
/** The kept copy is there but cannot be read: like phone-notify.json, it then reads as off for masterChoice (it may
    have been the person's off), but is never treated as positive evidence of one. */
function choiceUnreadable() {
  let text;
  try { text = fs.readFileSync(choiceFile(), 'utf8'); } catch (e) { return !(e && e.code === 'ENOENT'); }
  try { const c = JSON.parse(text); return !(c && typeof c === 'object' && !Array.isArray(c)); } catch { return true; }
}
/** phone-notify.json, read cleanly, records an off: the marker, or a token or notifyId with the switch not on. */
function stateSaysOff() {
  try {
    const p = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!p || typeof p !== 'object' || Array.isArray(p) || p.on === true) return false;
    return p.off === 'person' || (typeof p.token === 'string' && p.token !== '') || (typeof p.notifyId === 'string' && p.notifyId !== '');
  } catch { return false; }
}
function writeChoice(off) {
  try {
    fs.mkdirSync(path.dirname(choiceFile()), { recursive: true, mode: 0o700 });
    if (off) require('./securewrite').writeSecret(choiceFile(), JSON.stringify({ off: true }) + '\n', 0o600, { atomicOnly: true });
    else fs.rmSync(choiceFile(), { force: true });
  } catch { /* best effort: the off marker in phone-notify.json still holds while the computer stays connected */ }
}

/** A coordinator URL for `route`, keeping a self-hosted path prefix
    (https://h/kosmos -> https://h/kosmos/<route>). */
function coordinatorUrl(route) {
  const base = new URL(remote.coordinator());
  return new URL(base.pathname.replace(/\/+$/, '') + route, base).toString();
}

/** #6254: each per-kind switch, resolved to ITS OWN default when the stored
    `kinds` object is missing or the value is not a boolean. An unreadable file
    yields all defaults; the master `on` gates them on top, so a corrupt file is
    never all-on. */
function resolveKinds(raw) {
  const k = (raw && typeof raw === 'object' && raw.kinds && typeof raw.kinds === 'object' && !Array.isArray(raw.kinds)) ? raw.kinds : {};
  const out = {};
  for (const name of Object.keys(KIND_DEFAULTS)) {
    out[name] = KIND_DEFAULTS[name] ? k[name] !== false : k[name] === true;
  }
  return out;
}

/** { on, notifyId, token, kinds }. Missing file: off. Unreadable, unparseable or
    not a plain object: off, with all per-kind switches at their defaults. Only an
    explicit `on: true` is on. */
function readState() {
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return { on: false, notifyId: null, token: null, kinds: resolveKinds(null) }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { on: false, notifyId: null, token: null, kinds: resolveKinds(null) };
  return {
    on: parsed.on === true,
    notifyId: typeof parsed.notifyId === 'string' ? parsed.notifyId : null,
    token: typeof parsed.token === 'string' && TOKEN_SHAPE.test(parsed.token) ? parsed.token : null,
    kinds: resolveKinds(parsed),
  };
}

/** #6488: what the person chose for the master switch: 'on', 'off', or 'unset' (never touched).
    - 'on': the file says on:true.
    - 'off': the file says off:'person' (turnOff writes it since #6488), or it holds a token without on:true. Only a
      turn-on ever saves a token and turnOff keeps it, so a token with the switch off means the person turned it on
      and then off, on any version (a notifyId alone counts the same). Also 'off' when choiceFile says so: that one survives removing this computer
      from Kosmos+ and connecting it again.
    - 'unset': no file at all, or a plain file with neither (only a sub-switch was set: setKind works before any
      turn-on, and choosing which kinds buzz is not choosing to have none).
    A file that is present but unreadable, unparseable or not a plain object reads as 'off': it may have been an
    explicit off, and an off we cannot read is never turned on for the person. */
function masterChoice() {
  let text;
  try { text = fs.readFileSync(file(), 'utf8'); } catch (e) { return e && e.code === 'ENOENT' && !choiceSaysOff() && !choiceUnreadable() ? 'unset' : 'off'; }
  let parsed;
  try { parsed = JSON.parse(text); } catch { return 'off'; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'off';
  if (parsed.on === true) return 'on';
  if (parsed.off === 'person' || choiceSaysOff() || choiceUnreadable()) return 'off';
  if (typeof parsed.token === 'string' && parsed.token !== '') return 'off';
  // A notifyId is also only saved by a turn-on (and kept by turnOff), so it is the same evidence as a token.
  if (typeof parsed.notifyId === 'string' && parsed.notifyId !== '') return 'off';
  return 'unset';
}

/** The per-kind switches exactly as stored (booleans only, not resolved to
    defaults), so a write preserves the ones the person set and leaves the rest
    implicit at their defaults. */
function storedKinds() {
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.kinds && typeof parsed.kinds === 'object' && !Array.isArray(parsed.kinds)) {
      const out = {};
      for (const name of Object.keys(KIND_DEFAULTS)) if (typeof parsed.kinds[name] === 'boolean') out[name] = parsed.kinds[name];
      return out;
    }
  } catch { /* none */ }
  return {};
}

function writeState(next) {
  try {
    const f = file();
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    // #5434 slice 15: through securewrite.writeSecret (flushed before the rename, the folder after on POSIX; a unique `wx` temp; exact 0600), so a crash cannot leave it at full length but zero-filled (#5431). atomicOnly: a failed save leaves the old file.
    require('./securewrite').writeSecret(f, JSON.stringify(next) + '\n', 0o600, { atomicOnly: true });
    // The old writer's fixed `<file>.tmp`, if a crash ever left one: it can hold a copy of the token, and no save
    // overwrites that name any more, so remove it after a good save (review 1). Best effort.
    try { fs.rmSync(f + '.tmp', { force: true }); } catch { /* not there, or not ours to remove */ }
    return { ok: true };
  } catch {
    return { ok: false, because: 'we could not save that setting' };
  }
}

/** What the Settings screen shows. Never the token. While the ship gate is
    closed it is off and unavailable, whatever the file says. */
function status() {
  if (!available) return { available: false, on: false, connected: plusLive(), kinds: readState().kinds, offByChoice: false, defaultBecause: null };
  const s = readState();
  // #6488: offByChoice: it stays off until a press (the person turned it off, or a settings file we cannot read), so
  // Settings does not promise it turns on by itself.
  const offByChoice = !s.on && masterChoice() === 'off';
  // defaultBecause: why it has not turned on by itself yet (Settings says it instead of promising), or null.
  // #6488: connected means Kosmos+ is live here (signed in AND switched on), the only state anything is sent in.
  // #7448: a computer marked never to send says so (noPush), and is shown off whatever an older file holds.
  if (noPush()) return { available: true, on: false, connected: plusLive(), kinds: s.kinds, offByChoice: false, defaultBecause: null, noPush: true, because: NO_PUSH_WHY };
  return { available: true, on: s.on, connected: plusLive(), kinds: s.kinds, offByChoice,
    defaultBecause: !s.on && !offByChoice ? defaultBecause : null };
}

/** Turn phone notifications on: mint a fresh notify token (minting replaces
    any earlier one at the coordinator, so a token it no longer knows is never
    reused), then save on. One turn-on at a time: two at once would each mint and
    could save the token the coordinator had already replaced. Refused, with
    nothing saved, when this computer is not connected to Kosmos+ or the mint
    fails. */
let turningOn = null;
function turnOn(opts) {
  if (!available) return Promise.resolve({ ok: false, because: 'phone notifications are not available yet' });
  if (noPush()) return Promise.resolve({ ok: false, notSent: true, because: NO_PUSH_WHY });   // #7448
  if (!turningOn) turningOn = doTurnOn(opts || {}).finally(() => { turningOn = null; });
  return turningOn;
}
/* `quiet` (the default turn-on, #6488): no log line here; startDefaultOn logs once per reason instead. A failure
   AFTER a mint succeeded whose retry would mint again at once carries `minted: true` (a bad answer, or a save that
   failed): the coordinator has already replaced this computer's token, so retrying soon would churn it. */
async function doTurnOn({ quiet } = {}) {
  // #6488: connected AND Kosmos+ switched on here (plusLive): a mint is a signed call to Kosmos+, and nothing goes there
  // while its switch is off, from a press or from the default.
  if (!plusLive()) {
    let signedIn = false;
    try { signedIn = remote.enrolled() === true; } catch { signedIn = false; }
    return { ok: false, notSent: true, because: signedIn
      ? 'switch Kosmos+ on for this computer first, then turn phone notifications on'
      : 'connect this computer to Kosmos+ first, then turn phone notifications on' };
  }
  const s = readState();
  const notifyId = s.notifyId || crypto.randomUUID();
  const minted = await remote.macRequest('POST', CREDENTIAL_ROUTE, { install_id: notifyId });
  if (!minted.ok) {
    if (/unrecognized subcommand|mac-request/.test(String(minted.because || ''))) {
      return { ok: false, because: 'Kosmos on this computer needs an update before phone notifications can be turned on' };
    }
    // The raw reason goes to the board's log; the person gets a sentence.
    if (!quiet) process.stderr.write('phonenotify: turning on failed: ' + String(minted.because || '') + '\n');
    // #6488: `detail` (the raw reason, for the default path's log, never shown to the person) and `notSent` (refused
    // on this computer before anything was sent, so the default path does not back off for it).
    return { ok: false, because: 'Kosmos+ could not be reached just now. Try again in a minute.',
      detail: String(minted.because || ''), notSent: minted.notSent === true };
  }
  // #6488: the state dir went while the mint was out (remote.forget itself waits for a mint in flight before it
  // deletes it, so this is the folder removed some other way): saving would bring back a token for an identity that
  // is gone. Not saved; a reconnect starts again from masterChoice.
  if (!remote.enrolled()) return { ok: false, because: 'This computer was removed from Kosmos+ while turning on.' };
  const token = minted.data && typeof minted.data.token === 'string' ? minted.data.token : '';
  if (!TOKEN_SHAPE.test(token)) return { ok: false, minted: true, because: 'Kosmos+ answered in a shape we could not use.' };
  // #7448 review 1: the mark appeared while this turn-on was out: nothing is saved on, and the press is told why.
  if (noPush()) return { ok: false, notSent: true, because: NO_PUSH_WHY };
  const saved = writeState({ on: true, notifyId, token, kinds: storedKinds() });
  if (!saved.ok) return { ok: false, minted: true, because: 'This setting could not be saved on this computer.' };
  writeChoice(false);   // #6488: turning on undoes the person's earlier off
  return saved;
}

/** Turn them off. Nothing is sent while off. The token is kept on disk (it can
    only send events), and turning on again mints a new one anyway. Waits for a
    turn-on in flight, so that turn-on cannot save `on` over this. */
async function turnOff() {
  if (turningOn) { try { await turningOn; } catch { /* its outcome does not matter here */ } }
  const s = readState();
  // #6488: `off: 'person'` records the choice, so the default turn-on never undoes it (masterChoice).
  const saved = writeState({ on: false, off: 'person', notifyId: s.notifyId, token: s.token, kinds: storedKinds() });
  if (saved.ok) writeChoice(true);   // only after a good save: an off the person was told failed is not kept
  return saved;
}

/** #6254: set one per-kind sub-switch (the Settings toggles under the master).
    An unknown kind name is refused. Preserves the master `on`, the token and
    notifyId, and the other kinds' stored values. */
async function setKind(name, on) {
  if (!Object.prototype.hasOwnProperty.call(KIND_DEFAULTS, name)) return { ok: false, because: 'unknown notification kind' };
  // Wait for a turn-on in flight, as turnOff does: its write saves `kinds: storedKinds()`
  // read after its await, so an un-awaited setKind here could be lost under it, or could
  // save `on: s.on` (stale) over the turn-on's `on: true`.
  if (turningOn) { try { await turningOn; } catch { /* its outcome does not matter here */ } }
  // #6488: a settings file we cannot read may hold the person's off; writing the sub-switch would replace it with a
  // never-touched file the default then turns on. Refuse instead, and leave the file as it is.
  if (masterChoice() === 'off' && !choiceSaysOff() && !stateSaysOff()) {   // unreadable (either file): leave it be
    return { ok: false, because: 'this setting could not be read, so it was not changed' };
  }
  const s = readState();
  const k = storedKinds();
  k[name] = on === true;
  // #6488: keep a person's off. A sub-switch write must not turn an explicit off back into 'unset'.
  // Positive evidence only: an unreadable file reads as off but was never the person's choice.
  const off = !s.on && (choiceSaysOff() || stateSaysOff()) ? 'person' : undefined;
  return writeState({ on: s.on, off, notifyId: s.notifyId, token: s.token, kinds: k });
}

/** #6488: connected to Kosmos+ AND its switch on. Signing in leaves files on disk after the person switches Kosmos+
    off; that is not a computer anything about agents may be sent from. A read that fails reads as off. */
function plusLive() {
  try { return remote.enrolled() === true && remote.read().on === true; } catch { return false; }
}

/* #7448 (with #7458, Ice Cream Kitty's coordinator half): the board tells the coordinator whether this computer sends phone
   notices (signed POST /v1/mac/phone-notices { send }), so it drops a muted computer's events too and the account's
   computer list can show it. Reported on the default-on schedule (at start, after a sign-in, then every few minutes)
   whenever the mark differs from what the coordinator last answered 2xx for, per computer id (a Forget plus a new
   sign-in is a new id, so it is reported again). Any failure, a 404 before the coordinator has the route included, is
   only retried on that schedule: never read as "notices off", never blocking the board. Nothing goes to Kosmos+ while
   it is switched off here (plusLive). */
const PHONE_NOTICES_ROUTE = '/v1/mac/phone-notices';
let noticesReported = null;   // { mac, send } the coordinator last confirmed
let noticesInFlight = null;   // review 1: one report at a time; a tick during one waits for nothing
async function reportPhoneNotices() {
  if (noticesInFlight) return null;
  try {
    if (!remote.enrolled() || !plusLive()) return null;
    const mac = remote.macIdHere();
    const send = !noPush();
    if (noticesReported && noticesReported.mac === mac && noticesReported.send === send) return null;
    noticesInFlight = remote.macRequest('POST', PHONE_NOTICES_ROUTE, { send });
    const r = await noticesInFlight;
    // Review 1: confirmed only by the coordinator's own echo (#7458 answers { ok, send }): an old coordinator or any
    // answer without it is a failure to retry, never a confirmation.
    if (r && r.ok === true && r.data && r.data.send === send) { noticesReported = { mac, send }; return { ok: true, send }; }
    return { ok: false };
  } catch { return null; } finally { noticesInFlight = null; }
}

let defaultBecause = null;   // #6488: why the default could not turn it on, last time (the person's sentence), or null

/** #6488: turn phone notifications on for a computer whose person never touched the switch, once it is connected to
    Kosmos+ (minting needs the connection). Does nothing while the ship gate is closed, while not connected, or when
    the person chose either way. Through turnOn, so it mints exactly as the Settings button does and shares its
    one-at-a-time guard. Resolves to turnOn's answer, or null when it did nothing. Never throws. */
async function ensureDefaultOn() {
  try {
    // #7448: started first, whatever the switch does, and not awaited (review 1): a slow coordinator never holds up the
    // default turn-on. It never throws.
    reportPhoneNotices().catch(() => {});
    if (!available) return null;
    const choice = masterChoice();
    // An off that lives only in phone-notify.json (one from before #6488: a token or notifyId held with the switch
    // off) goes with that file when this computer is removed. Copy it to choiceFile while it is still here: no
    // network, no connection needed, and tried again on every run if a write failed. Only positive evidence is
    // copied: a file we cannot read still keeps the default from turning it on (masterChoice), but one bad read
    // (a crash-damaged file, a passing read error) must not become a permanent off for someone who never chose.
    if (choice === 'off' && !choiceSaysOff() && stateSaysOff()) writeChoice(true);
    if (!remote.enrolled()) { defaultBecause = null; return null; }
    if (choice !== 'unset') { defaultBecause = null; return null; }
    if (noPush()) { defaultBecause = null; return null; }   // #7448: a demo or test install never turns itself on
    // Signed in but Kosmos+ switched off on this computer: the person took it off Kosmos+, so nothing is minted
    // and nothing about agents goes there until they switch it back on (Settings reads it as not connected).
    if (!plusLive()) { defaultBecause = null; return null; }
    const r = await turnOn({ quiet: true });
    // A refusal made here before anything was sent (busy signing in) is not a reason worth showing; it retries soon.
    defaultBecause = r && r.ok === false && r.notSent !== true ? String(r.because || '') || null : null;
    return r;
  } catch { return null; }
}

const DEFAULT_ON_EVERY_MS = 5 * 60 * 1000;
const DEFAULT_ON_MAX_MS = 60 * 60 * 1000;   // after a mint we could not use (each retry replaces the token)
const DEFAULT_ON_FAIL_MAX_MS = 15 * 60 * 1000;   // any other failure: nothing was replaced, so retry within 15 minutes
let defaultOn = null;   // the running schedule (startDefaultOn), so sign-in can poke it

/** #6488: run ensureDefaultOn now, then again after DEFAULT_ON_EVERY_MS, so a computer connected later is turned on
    without a restart. A failed turn-on waits twice as long each time, up to DEFAULT_ON_FAIL_MAX_MS, and back to the
    short wait once there is nothing to do, or when this computer's connection changes; a refusal made on this
    computer before anything was sent (`notSent`: busy signing in or being removed) does not lengthen the wait. One
    that failed after its mint succeeded (`minted`) waits the longest, because each retry replaces the token at the
    coordinator. A failure is logged once per reason, with the raw reason (`detail`). Only one timer is ever
    pending, and runs never overlap (a poke while one is out runs after it).
    Started by server.js at real startup (not under the test runner). Returns { stop, poke, whenIdle, waitMs,
    stopped } (poke and the rest for tests). */
function startDefaultOn({ schedule = setTimeout, ensure = ensureDefaultOn } = {}) {   // both injectable for tests
  let lastBecause = null;
  let wait = DEFAULT_ON_EVERY_MS;
  let stopped = false;
  let timer = null;
  let inFlight = Promise.resolve();
  let wasConnected = null;
  const next = () => {
    if (stopped) return;
    if (timer) { try { clearTimeout(timer); } catch { /* a test's timer */ } }
    timer = schedule(tick, wait);
    if (timer && typeof timer.unref === 'function') timer.unref();
  };
  function handle(r) {
    const connected = plusLive();   // signed in and switched on; switching Kosmos+ back on counts as connecting
    // Startup counts as a change too: a failure on the first run (the network not up yet) retries soon.
    const changed = wasConnected === null || connected !== wasConnected;
    if (changed) wait = DEFAULT_ON_EVERY_MS;   // a first failure right after connecting retries soon
    wasConnected = connected;
    if (r && r.ok === true) {
      process.stdout.write('phonenotify: phone notifications turned on by default (#6488)\n');
      wait = DEFAULT_ON_EVERY_MS; lastBecause = null;
    } else if (r && r.ok === false) {
      const why = String(r.detail || r.because);
      if (why !== lastBecause) {
        lastBecause = why;
        process.stderr.write('phonenotify: could not turn phone notifications on by default: ' + why + '\n');
      }
      if (r.minted === true) wait = DEFAULT_ON_MAX_MS;
      else if (r.notSent !== true && !changed) wait = Math.min(wait * 2, DEFAULT_ON_FAIL_MAX_MS);
    } else {
      wait = DEFAULT_ON_EVERY_MS;
    }
  }
  function tick() {
    // One handler for every outcome, and a failure inside it never ends the schedule. Runs one at a time.
    inFlight = inFlight.then(() => ensure()).then((r) => { try { handle(r); } catch { /* next() still runs */ } }, () => {})
      .then(() => { try { next(); } catch { /* a schedule that cannot be set ends here */ } });
    return inFlight;
  }
  tick();
  const ctl = {
    stop: () => {
      stopped = true;
      if (timer) { try { clearTimeout(timer); } catch { /* a test's timer */ } }
      if (defaultOn === ctl) defaultOn = null;   // a later sign-in poke falls back to ensureDefaultOn
    },
    // Sign-in: start over from the short wait and try now.
    poke: () => { if (stopped) return inFlight; wait = DEFAULT_ON_EVERY_MS; lastBecause = null; return tick(); },
    whenIdle: () => inFlight,   // the tick in flight (tests)
    waitMs: () => wait,
    stopped: () => stopped,
  };
  defaultOn = ctl;
  return ctl;
}

/** #6488: sign-in just connected this computer: run the default now, through the schedule when it is running, so a
    long wait left from before is reset. Never throws. */
function pokeDefaultOn() {
  try {
    if (defaultOn) return defaultOn.poke();
    // Under the test runner nothing starts the real schedule (server.js), and a route test's sign-in must not mint
    // through its fake tunnel; a test that wants the default runs it itself.
    if (process.env.NODE_TEST_CONTEXT) return Promise.resolve(null);
    return ensureDefaultOn();
  } catch { return Promise.resolve(null); }
}

/** `v` cut to at most `n` UTF-8 bytes, never inside a character. */
function capBytes(v, n) {
  let out = '';
  let used = 0;
  for (const ch of String(v)) {
    const size = Buffer.byteLength(ch);
    if (used + size > n) break;
    out += ch;
    used += size;
  }
  return out;
}
const cap = (v, n) => (v === null || v === undefined || v === '' ? null : capBytes(v, n));

/* kosmos#7794: every body this file sends starts with the coordinator's field for its own notify id, from this one line
   (installid-senders-5995 holds it to exactly one). */
function addressed(notifyId, fields) {
  return {
    installId: notifyId,
    ...fields,
  };
}

function payload(notifyId, { kind, id, agent, session, project, projectId }, badge = null, at = null) {
  const fields = {
    id: cap(id, CAPS.id),
    kind,
    agent: capBytes(agent || 'An agent', CAPS.agent),
    session: cap(session, CAPS.session),
    project: cap(project, CAPS.project),
    // #6254: the project id (not the display name) so a `posted` tap can open the
    // room on her board (coordinator sw.js ?tab=projects&project=<id>). Always
    // present like project/session, null off a posted event or on an older board.
    projectId: cap(projectId, CAPS.project),
    at: at || new Date().toISOString(),   // kosmos#9773: a push sent after its count keeps the event's own time
  };
  // kosmos#9773: the icon number, as this board counted it after the event; absent when there is none to give.
  if (Number.isInteger(badge) && badge >= 0 && badge <= BADGE_MAX) fields.badge = badge;
  return addressed(notifyId, fields);
}

/* kosmos#9773: the iPhone icon's number (#9745's phonenotice.badgeOf(counts.waiting), the Dock's number) rides each push,
   and a change with no event to carry it (a read on another device) goes as a badge-only push. `badgeSource(eventAt)`
   is server.js's: a Promise of the number counted after eventAt, or null. Unset (a test, a board that has not wired it)
   means no number and a push sent at once, exactly as before. */
const BADGE_MAX = 99999;   // the coordinator's cap; a real count is far below it
const BADGE_WAIT_MS = 3000;   // as #9745's notice route: past this, the push goes without a number
const BADGE_EVERY_MS = 10 * 1000;   // at most one badge-only push per this; the coordinator refuses one sooner than 5 s, so 10 keeps clear of it
let badgeSource = null;
function setBadgeSource(fn) { badgeSource = typeof fn === 'function' ? fn : null; }
let lastBadge = null;   // the number the phones were last sent (on an event or alone); null before any
let badgeOnlyAt = null;   // when the last badge-only push went (clock())
let badgeTimer = null;
let badgePending = null;
let recountTimer = null;   // a number a guard dropped is counted again once the event has settled
/* A number that did not reach the phones (an untaken send, an event count that came back empty) is counted
   again this many times in a row at most, so a coordinator that keeps failing is not asked forever; a taken send resets it.
   It bounds only these retries of the board's own: while a window polls, each status build may still send, once per
   BADGE_EVERY_MS. */
const BADGE_RETRIES = 3;
let badgeRetries = 0;
/* An event owns its number. While an event's count is in flight, and for BADGE_SETTLE_MS after an event, a
   status build's number is not sent alone: the event's own build would otherwise send it first (two pushes), and a
   build that began before the event (or joined a capture that did) would send a number from before it. */
const BADGE_SETTLE_MS = 2000;
let eventsCounting = 0;
const seenWhileCounting = new Set();   // numbers builds begun after the latest event saw while it counted; one unlike its own is counted again
let lastEventAt = -Infinity;
const eventsSending = new Set();   // the sends still waiting on their count, so an ack never overtakes its event
/* A board whose gates refuse every push (notices off, Kosmos+ off) does not read its state files on every
   status build: a refusal is remembered this long. */
const BADGE_BLOCKED_MS = 5000;
let badgeBlockedUntil = -Infinity;
/** The number counted after an event, or null: never waits past BADGE_WAIT_MS, never throws. */
function countAfter(eventAt) {
  if (!badgeSource) return Promise.resolve(null);
  let timer = null;
  let asked;
  try { asked = Promise.resolve(badgeSource(eventAt)); } catch { return Promise.resolve(null); }
  return Promise.race([asked, new Promise((r) => { timer = setTimeout(() => r(null), BADGE_WAIT_MS); if (timer.unref) timer.unref(); })])
    .then((n) => (Number.isInteger(n) && n >= 0 && n <= BADGE_MAX ? n : null), () => null)
    .finally(() => clearTimeout(timer));
}
/** Whether a push may go to the phones at all now: the gates happened() and acked() share, without a kind. Returns
    the state when it may, else null. */
function pushableState() {
  if (!available) return null;
  if (noPush()) return null;
  if (!sender && process.env.NODE_TEST_CONTEXT) return null;
  const s = readState();
  if (!s.on || !s.token || !s.notifyId) return null;
  if (!plusLive()) return null;
  return s;
}
function sendBadgeNow() {
  badgeTimer = null;
  const n = badgePending;
  badgePending = null;
  // No event rule is asked again here: an event that begins while this waits clears badgePending (happened).
  if (n === null || n === lastBadge) return;
  try {
    const s = pushableState();
    if (!s) { badgeBlockedUntil = clock() + BADGE_BLOCKED_MS; return; }
    badgeOnlyAt = clock();
    lastBadge = n;
    // A send a retry could land (no answer, 5xx, 429) does not count as had: the next build sends it again.
    const done = (ok) => {
      // Unknown, not the number before: two sends failing in turn could otherwise restore one the phones never got.
      if (ok === false) { if (lastBadge === n) lastBadge = null; retryLater(); } else badgeRetries = 0;
    };
    (sender || defaultSend)(coordinatorUrl(BADGE_ROUTE), { 'content-type': 'application/json', 'x-kosmos-notify-token': s.token },
      JSON.stringify(addressed(s.notifyId, { badge: n })), done, 'an icon number');
    process.stderr.write('phonenotify: sent the icon number ' + n + ' on its own\n');
  } catch { if (lastBadge === n) { lastBadge = null; retryLater(); } }   // a send that threw did not reach the phones; never fails the read
}
/** A number dropped because an event was counting or had just happened is not thrown away for good: once
    the event has settled, the board counts again (a fresh build, begun after it) and that number goes through badgeNow. */
function recountLater() {
  if (recountTimer !== null || !badgeSource) return;
  if (lastEventAt > clock() + BADGE_SETTLE_MS) lastEventAt = clock();   // a clock stepped back, as in badgeNow
  const wait = Math.max(0, lastEventAt + BADGE_SETTLE_MS - clock()) + 1;
  recountTimer = setTimeout(() => {
    recountTimer = null;
    if (eventsCounting > 0) return;   // that event's push carries a fresh number; an empty one retries itself
    const began = clock();
    // On the board the build itself calls badgeNow; this call is for a source that does not (and repeats it otherwise,
    // which changes nothing: the same number, the same rules).
    countAfter(began).then((n) => { if (n !== null) badgeNow(n, began); });
  }, wait);
  if (recountTimer.unref) recountTimer.unref();
}
/** A number that did not reach the phones is counted again once any event has settled (its send then waits for the
    10 s window, newest wins), BADGE_RETRIES times in a row at most. */
function retryLater() {
  if (badgeRetries >= BADGE_RETRIES) return;
  badgeRetries += 1;
  recountLater();
}

/** kosmos#9773: the board just counted `n` (a status build that began at `began`, clock ms). Only on a board that counts
    for pushes (a badge source set). When it differs from what the phones last got, send it
    alone: at once, or when BADGE_EVERY_MS has passed since the last one, with the newest number winning. Never throws. */
function badgeNow(n, began = null) {
  try {
    if (!badgeSource) return;   // a board that does not count for pushes sends no number alone either
    if (!Number.isInteger(n) || n < 0 || n > BADGE_MAX) return;
    const now0 = clock();
    // A clock stepped back must not hold these for the size of the step.
    if (lastEventAt > now0 + BADGE_SETTLE_MS) lastEventAt = now0;
    if (badgeBlockedUntil > now0 + BADGE_BLOCKED_MS) badgeBlockedUntil = -Infinity;
    // An event is counting; its push carries a number counted after it, so a recount would only repeat a build (an
    // event whose count comes back empty retries itself).
    if (eventsCounting > 0) { if (!Number.isFinite(began) || began >= lastEventAt) seenWhileCounting.add(n); return; }
    // A build begun before the event, or just after it, may carry an older number. One that differs
    // from what the phones have is counted again once the event has settled.
    if (Number.isFinite(began) && began < lastEventAt + BADGE_SETTLE_MS) { if (n !== lastBadge) recountLater(); return; }
    if (now0 < badgeBlockedUntil) return;   // the gates refused a moment ago
    if (n === lastBadge && badgeTimer === null) return;
    badgePending = n;
    if (badgeTimer !== null) return;
    const wait = badgeOnlyAt === null || badgeOnlyAt > now0 ? 0 : Math.max(0, BADGE_EVERY_MS - (now0 - badgeOnlyAt));
    if (wait === 0) { sendBadgeNow(); return; }
    badgeTimer = setTimeout(sendBadgeNow, wait);
    if (badgeTimer.unref) badgeTimer.unref();
  } catch { /* never the read's problem */ }
}

// Test seams: (url, headers, body) => void, and a clock. Without an injected
// sender, node --test never dials.
let sender = null;
function setSender(fn) { sender = typeof fn === 'function' ? fn : null; }
let clock = () => Date.now();
function setClock(fn) { clock = typeof fn === 'function' ? fn : () => Date.now(); }
const lastSent = new Map();   // "<cooldownClass>:<key>" -> when it last buzzed

/** #6254: which master-kind sub-switch gates an event, and its cooldown (a
    class + key + window, or no cooldown). `posted` splits by `namesPerson`, a
    board-side flag the room-post send site sets (it is NOT part of the payload
    the coordinator sees); a names-you post is per-agent, any other room post is
    per-ROOM so a busy opted-in room buzzes at most once per window. `replied`
    has no cooldown here: replyTurn gathers those that follow a buzz. */
function routeFor(event) {
  const agentKey = String(event.session || event.agent || '');
  switch (event.kind) {
    /* kosmos#7212: a delivery stall (board-side flag `stall`, never in the payload) keeps its own window, so a permission
       prompt's buzz and a stall's do not swallow each other. How often a stall is told is deliverystreak.pushDue's. */
    /* kosmos#9705: an agent's supervisor that stopped (board-side flag `stopped`, never in the payload) keeps its own window
       too, so a stop notice and the agent's own needs-you buzz do not swallow each other. */
    /* kosmos#10251: a sign-in about to end (board-side flag `signin`, never in the payload) keeps its own window too. */
    /* kosmos#10152: a missed repeating run (board-side flag `missed`, never in the payload) keeps its own window as well. */
    case 'needs_you': return { sw: 'needsYou', cls: event.stall === true ? 'needs_you_stall' : event.stopped === true ? 'needs_you_stopped' : event.signin === true ? 'needs_you_signin' : event.missed === true ? 'needs_you_missed' : 'needs_you', key: agentKey, ms: NEEDS_YOU_COOLDOWN_MS };
    case 'replied': return { sw: 'replied', cls: null };
    case 'ready': return { sw: 'ready', cls: 'ready', key: agentKey, ms: READY_COOLDOWN_MS };
    case 'posted': return event.namesPerson
      ? { sw: 'postedMention', cls: 'posted_mention', key: agentKey, ms: POSTED_MENTION_COOLDOWN_MS }
      // Key per-room on the project id (unique) and fall back to the name only when
      // there is no id, so two rooms that share a display name keep separate windows
      // and a null-project post does not collapse every nameless room into one.
      : { sw: 'postedRoom', cls: 'posted_room', key: String(event.projectId || event.project || ''), ms: POSTED_ROOM_COOLDOWN_MS };
    default: return null;
  }
}

/* kosmos#7212 review 6: `done(ok)`, when given, is told once whether the push is settled, so a caller that counts a push
   can take it back when a retry could still land it. Review 7: ok is false only for what a retry can fix (no answer, a
   network error, a timeout, a 5xx or a 429); a 2xx, or a 4xx that will refuse again (a revoked token), is settled. */
function defaultSend(url, headers, body, done = null, what = 'a notification') {   // kosmos#7802: `what` names the request in the log
  let said = false;
  const tell = (ok) => { if (said || typeof done !== 'function') return; said = true; try { done(ok); } catch { /* the caller's */ } };
  const u = new URL(url);
  const req = (u.protocol === 'http:' ? http : https).request(
    { method: 'POST', hostname: u.hostname, port: u.port || undefined, path: u.pathname,
      headers: { ...headers, 'content-length': Buffer.byteLength(body) }, timeout: TIMEOUT_MS, agent: false },
    (res) => {
      // A refused send stops notifications with no other symptom, so say so in
      // the board's log (never the token or the payload).
      if (res.statusCode < 200 || res.statusCode >= 300) {
        process.stderr.write('phonenotify: Kosmos+ answered ' + res.statusCode + ' to ' + what + '\n');
      }
      tell(res.statusCode < 500 && res.statusCode !== 429);
      res.resume();
    },
  );
  req.on('error', (err) => {
    process.stderr.write('phonenotify: could not reach Kosmos+' + (what === 'a notification' ? '' : ' for ' + what) + ': ' + ((err && err.code) || 'error') + '\n');
    tell(false);
  });
  req.on('timeout', () => { try { req.destroy(); } catch { /* gone */ } });
  req.end(body);
}

/* #7210: a project's notification level, asked of the board's project store (server.js sets it; engine/projects.js
   notifyLevel). Never set (a test, a board that has not wired it): every project reads as 'all'. */
let projectLevel = null;
function setProjectLevel(fn) { projectLevel = typeof fn === 'function' ? fn : null; }
/* kosmos#11485: one agent's level, asked of engine/agentnotify.js (server.js sets it). Never set: every agent is 'all'. */
let agentLevel = null;
function setAgentLevel(fn) { agentLevel = typeof fn === 'function' ? fn : null; }
/** Whether a project's level lets this route through. 'muted' sends nothing from the project; 'mentions' keeps what is
    addressed to the person (an agent that needs them, a post naming them, work waiting for their check) and drops any
    other room post. An event with no project (a crash loop, an answer) belongs to an agent, never to a project. */
function levelAllows(event, route) {
  const pid = event.levelProjectId || event.projectId;
  /* kosmos#11485: an agent the person muted sends no push for its direct-message answers. Only those: its "needs you"
     and crash alerts still go, and anything in a project follows that project's level below. */
  if (!pid && event.kind === 'replied' && agentLevel && typeof event.session === 'string' && event.session) {
    let lvl = 'all';
    try { lvl = agentLevel(event.session); } catch { lvl = 'all'; }
    if (lvl === 'muted') return false;
  }
  if (!pid || !projectLevel) return true;
  let level = 'all';
  try { level = projectLevel(String(pid)); } catch { level = 'all'; }
  if (level === 'muted') return false;
  if (level === 'mentions') return route.sw !== 'postedRoom';
  return true;
}

/* kosmos#9827 slice 2 (Josh 12-05 12:39: "All of the notifications I get on my Mac still open up the iPhone mirroring
   thing"; Splinter's ruling 12:41, overriding slice 1's "leave both"): while a Mac showing this board is IN USE and CAN
   SHOW Kosmos's own notice, a `replied` push waits up to MAC_HOLD_MS for that Mac to say it showed the message (or that
   the person has that conversation in front of them). If it does, the push is not sent, so no copy reaches the phone
   for macOS to mirror back onto the Mac; the icon number still goes alone. If it does not, the push goes as before,
   only later. The Mac tells the board both facts through its page: "in use and can show" on the status poll
   (macInUse), "shown" on POST /api/mac-notice/shown (macShown). Nothing here can see the Mac itself.
   In use (the app's rule, native-app/main.swift macInUse): keyboard, mouse or trackpad touched in the last 2 minutes
   and the screen not locked. Can show: Kosmos's switch on and macOS allowing its alerts. A Mac asleep, locked, idle, with
   notices off or not allowed, or with Kosmos closed never says "in use", so the push goes at once, as today. */
const MAC_IN_USE_FRESH_MS = 20 * 1000;   // a poll every 5 s: four missed polls and the Mac no longer counts
let MAC_HOLD_MS = 12 * 1000;   // the Mac's page sees a message on its next poll (5 s), then posts; 12 s leaves room for Kosmos+
let macInUseAt = -Infinity;
const macHolds = new Map();   // session -> [timer], the replied pushes waiting on a Mac

/* kosmos#11233 slice 2: the person's quiet hours (engine/quiethours.js). A replied push made during them waits until they
   end, and then only one goes, for the newest answer still waiting: one buzz, not one per answer. Each agent's answer
   waits on its own: a Mac showing it takes that agent's out at once; the person having written to that agent since takes
   it out when quiet hours end. The others stay. The icon number is counted again whenever one starts or stops
   waiting. Kept in memory only, so a restart during quiet hours drops the waiting push, never a message.
   kosmos#11242: a push already waiting when quiet hours start (gathered, below, or for a Mac in use) joins them when its
   own wait ends, with the time its answer was made, so it never goes before, nor replaces, a newer one.
   The push at the end goes through replyTurn like any other: when the same agent's last push went less than
   REPLY_WINDOW_MS before (quiet hours switched on and off again within it), it is gathered until that window ends. */
let quietHeld = null;   // { timer, waiting: Map session -> { event, madeAt, count }, oldest first, send }
/* A timer's clock stops while the computer sleeps, so a wait of hours could end hours late. The hold wakes at least this
   often and asks the quiet hours again, as they are then: ended, moved, or switched off. */
let QUIET_TICK_MS = 5 * 60 * 1000;
function quietEndsAt() { try { return require('./quiethours').endsAt(clock()); } catch { return null; } }
function quietNewest(held = quietHeld) { let last = null; if (held) for (const w of held.waiting.values()) last = w; return last; }
function quietArm() {
  if (!quietHeld) return;
  clearTimeout(quietHeld.timer);
  const end = quietEndsAt();
  if (end !== null) {
    const timer = setTimeout(() => { try { quietArm(); } catch { /* as every timer here */ } }, Math.max(0, Math.min(end - clock(), QUIET_TICK_MS)));
    if (timer && typeof timer.unref === 'function') timer.unref();
    quietHeld.timer = timer;
    return;
  }
  const held = quietHeld;
  quietHeld = null;
  const waited = held.waiting.size;
  for (const [session, w] of [...held.waiting]) {
    if (wroteAfter(session, w.madeAt)) { held.waiting.delete(session); sayReply(session, 'dropping the quiet-hours', 'the person wrote to it since'); }
    /* kosmos#11485: muted (or its project muted) while it waited. Taken out here, not by held.send's own check, so the
       push that goes stands only for answers that may still buzz. */
    else if (!levelAllows(w.event, { sw: 'replied' })) { held.waiting.delete(session); sayReply(session, 'dropping the quiet-hours', 'its notifications were muted since'); }
  }
  const last = quietNewest(held);
  if (held.waiting.size < waited) recountAfterEvents();   // some stopped waiting; the push below may yet wait, or be dropped
  if (!last) return;
  let others = 0;
  for (const w of held.waiting.values()) if (w !== last) others += w.count;
  if (last.count - 1 + others > 0) sayReply(last.event.session, 'sending the newest quiet-hours', (last.count - 1 + others) + ' more answered meanwhile');
  try { held.send(last.event, last.madeAt); } catch { /* as every send here */ }
}
/** Keep this push until quiet hours end. `madeAt`: when its answer was made; `count`: how many answers it stands for. */
function holdForQuiet(ev, send, madeAt = clock(), count = 1) {
  if (!quietHeld) quietHeld = { timer: null, waiting: new Map(), send };
  quietHeld.send = send;
  const waiting = quietHeld.waiting;
  const now = clock();
  const newer = (w) => w.madeAt > madeAt && w.madeAt <= now;   // not a time from the future, as replyTurn
  const before = waiting.get(ev.session);
  if (before && newer(before)) before.count += count;   // its newer answer already waits, and stays the one that goes
  else {
    const after = [...waiting].filter(([session, w]) => session !== ev.session && newer(w));
    waiting.delete(ev.session);
    waiting.set(ev.session, { event: ev, madeAt, count: (before ? before.count : 0) + count });
    for (const [session, w] of after) { waiting.delete(session); waiting.set(session, w); }   // the newest stays last
  }
  quietArm();
  recountAfterEvents();   // the icon number still reaches the phone, alone
  if (!quietHeld) return;   // quiet hours ended this moment, and quietArm sent it
  const who = require('./phonenotice').logName(ev.session);
  process.stderr.write('phonenotify: holding replied' + (who ? ' for ' + who : '') + ' until quiet hours end ('
    + quietHeldCount() + ' waiting, the newest goes)\n');
}
/** Take one agent's answers out of the quiet-hours wait. Returns how many pushes they stood for. */
function quietDrop(session, why) {
  const w = quietHeld && quietHeld.waiting.get(session);
  if (!w) return 0;
  quietHeld.waiting.delete(session);
  if (quietHeld.waiting.size === 0) { clearTimeout(quietHeld.timer); quietHeld = null; }
  sayReply(session, 'dropping the quiet-hours', why);
  recountAfterEvents();
  return w.count;
}
/** The quiet-hours setting changed (POST /api/settings): look at the held push now, not at its next wake. Never throws. */
function quietRecheck() { try { quietArm(); } catch { /* best-effort */ } }
/** Whether the push of the event with this id is the one that goes when quiet hours end (server.js says so to the agent). */
function quietHolding(id) { const w = quietNewest(); return !!w && w.event.id === id; }
/** How many answers wait for quiet hours to end. */
function quietHeldCount() { let n = 0; if (quietHeld) for (const w of quietHeld.waiting.values()) n += w.count; return n; }
function resetQuietForTests() { if (quietHeld) clearTimeout(quietHeld.timer); quietHeld = null; QUIET_TICK_MS = 5 * 60 * 1000; }
function setQuietTickForTests(ms) { QUIET_TICK_MS = ms; }
function setMacHoldForTests(ms) { MAC_HOLD_MS = ms; }
function resetMacForTests() { macInUseAt = -Infinity; for (const ts of macHolds.values()) for (const t of ts) clearTimeout(t); macHolds.clear(); }
/* kosmos#9827 (Josh 12-05 12:53: never asked to allow notifications on his laptop, which views his mini): which state a
   Kosmos app viewing this board says its own notices are in, logged on each change, so the next "I never got one" can
   be read from this board's log without touching that person's Mac. old: an app too old to show notices (a restart
   would bring them); off: the switch in Settings; ask: macOS has never asked; denied: macOS said no; quiet: allowed but
   alerts set to None or off; allowed: they show; unknown: an app from before this said only on or refused. */
const MAC_NOTICE_STATES = new Set(['old', 'off', 'ask', 'denied', 'quiet', 'allowed', 'unknown']);
const MAC_NOTICE_WORDS = { old: 'too old to show notices (a restart of Kosmos there would bring them)', off: 'switched off in its Settings',
  ask: 'never asked by macOS yet', denied: 'not allowed by macOS', quiet: 'allowed by macOS but with alerts off or set to None',
  allowed: 'allowed and showing', unknown: 'on an app that does not say which state it is in' };
const macNoticeLastSaid = new Map();   // 'this Mac' | 'through Kosmos+' -> the state last logged
/* Review: two Macs on one board in different states alternate on every poll, so a change alone would log a line every
   5 s. Each place logs at most 6 changes in any 10 minutes (review 2: a cap, not a per-state filter, so one Mac that
   changes and changes back is still logged and the last line stays true). */
const MAC_NOTICE_RELOG_MS = 10 * 60 * 1000;
const MAC_NOTICE_LINES = 6;
const macNoticeLoggedAt = new Map();   // place -> when its recent lines were logged
/** A Kosmos app's page said its notice state on the status poll. Logs a line when it changes. Returns whether it logged. */
function macNoticeSaid(state, viaPlus) {
  try {
    if (!MAC_NOTICE_STATES.has(state)) return false;
    const where = viaPlus === true ? 'through Kosmos+' : 'on this Mac';
    if (macNoticeLastSaid.get(where) === state) return false;
    const t = clock();
    const recent = (macNoticeLoggedAt.get(where) || []).filter((at) => t - at >= 0 && t - at < MAC_NOTICE_RELOG_MS);
    macNoticeLoggedAt.set(where, recent);
    // Review 3: remembered only once written, so a change over the cap is written when there is room, not lost.
    if (recent.length >= MAC_NOTICE_LINES) return false;
    macNoticeLastSaid.set(where, state);
    recent.push(t);
    process.stderr.write('phonenotify: a Kosmos app viewing this board ' + where + ' says its own notices are ' + MAC_NOTICE_WORDS[state] + ' (' + state + ')\n');
    return true;
  } catch { return false; }
}
/* Review 4: the Mac app never shows the Guide's messages (web/index.html macNoticeRises skips it), so no "shown" can come
   and a hold would only delay its push. Unreadable reads as not the Guide: held, as before, at worst 12 s late. */
let guideCheck = (session) => { try { return require('./setup-assistant').isGuideFolder(session); } catch { return false; } };
function macCannotShow(session) { try { return guideCheck(session) === true; } catch { return false; } }
function setGuideCheckForTests(fn) { guideCheck = typeof fn === 'function' ? fn : ((session) => { try { return require('./setup-assistant').isGuideFolder(session); } catch { return false; } }); }
function resetMacNoticeSaidForTests() { macNoticeLastSaid.clear(); macNoticeLoggedAt.clear(); }
/** A Mac's page polled with "in use and can show" (kosmos#9827 slice 2). */
function macInUse() { macInUseAt = clock(); }
function macInUseNow() {
  const t = clock();
  if (macInUseAt > t) macInUseAt = t;   // a clock stepped back must not keep a Mac in use for the size of the step
  return t - macInUseAt <= MAC_IN_USE_FRESH_MS;
}
/* kosmos#10611 (Josh 12-09 15:07: a click on his Mac should land where he talks to an agent OR a project): the pushes
   happened() committed to for a project post, a needs-you item or ready work, kept a short while so the Mac app's page
   can post its own notice for each (web/index.html macNoticeTell). A replied push is not kept: the page sees a direct
   message as its agent's unread count rising. Names and ids only, never a message's words, as in the phone's push. */
const MAC_LIST_KINDS = new Set(['posted', 'needs_you', 'ready']);
const MAC_LIST_MS = 10 * 60 * 1000;
const MAC_LIST_MAX = 50;
let macList = [];
const shortStr = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
/* kosmos#10618 slice 2: the Mac's own cooldown, as the phone's (route.cls, route.ms), now that the Mac's list no longer
   waits for the phone's: a busy room still rings the Mac at most once per room in that window. */
const macLastSent = new Map();
function macListAdd(event, route) {
  try {
    if (!event || !MAC_LIST_KINDS.has(event.kind)) return;
    const id = shortStr(event.id, 200);
    if (!id) return;
    /* Review 3: a caller that retries each minute while happened() is false (a stall, a sign-in warning) sends the same id
       again; with the phone off that is every time. An id already listed is refreshed and moved to the end, never added
       twice, so repeats cannot fill MAC_LIST_MAX and push a new notice out before the page reads it. */
    const t0 = clock();
    const had = macList.findIndex((n) => n.id === id && n.at <= t0 && t0 - n.at < MAC_LIST_MS);
    if (had !== -1) { const [n] = macList.splice(had, 1); n.at = t0; macList.push(n); return; }
    if (route && route.cls) {
      const ckey = route.cls + ':' + route.key;
      const now = clock();
      const last = macLastSent.get(ckey);
      if (last !== undefined && last <= now && now - last < route.ms) return;
      if (macLastSent.size > 500) { for (const [k, t] of macLastSent) if (now - t >= COOLDOWN_PRUNE_MS) macLastSent.delete(k); }
      macLastSent.set(ckey, now);
    }
    macList.push({ id, kind: event.kind, agent: shortStr(event.agent, 80), session: shortStr(event.session, 190),
      projectId: shortStr(event.projectId || event.levelProjectId, 190), at: clock() });
    if (macList.length > MAC_LIST_MAX) macList = macList.slice(-MAC_LIST_MAX);
  } catch { /* a Mac notice is never a reason to fail the push */ }
}
/** The kept pushes still inside MAC_LIST_MS, oldest first (copies). */
function macNotices() {
  const t = clock();
  macList = macList.filter((n) => n.at <= t && t - n.at < MAC_LIST_MS);
  return macList.map((n) => ({ ...n }));
}
function resetMacListForTests() { macList = []; macLastSent.clear(); }
/** kosmos#10618 slice 2: whether "When an agent answers me" is on, for the Mac app's own message notice (the page skips it
    when off). A read that fails reads as on, the switch's default. */
function macRepliedOn() { try { return readState().kinds.replied !== false; } catch { return true; } }

/** A Mac showed this agent's message (or has it in front): the replied pushes waiting for it are not sent. Returns how
    many were held back. Never throws. */
function macShown(session) {
  try {
    if (typeof session !== 'string' || !session) return 0;
    const gathered = replyBuzz.get(session);
    if (gathered && gathered.held) {   // kosmos#10847
      sayReply(session, 'dropping ' + gathered.held.count + ' gathered', 'a Mac in use showed one');
      gathered.held = null;
      recountAfterEvents();
    }
    const dropped = quietDrop(session, 'a Mac in use showed one');   // kosmos#11233
    const held = macHolds.get(session);
    if (!held) return dropped;
    macHolds.delete(session);
    for (const t of held) clearTimeout(t);
    const who = require('./phonenotice').logName(session);
    process.stderr.write('phonenotify: held back ' + held.length + ' replied' + (who ? ' for ' + who : '') + ': a Mac in use showed it\n');
    recountLater();   // the icon number still reaches the phone, alone
    return held.length + dropped;
  } catch { return 0; }
}

/* kosmos#10847: an agent that answers in four messages buzzed the phone four times. The first reply buzzes at once, as the
   person is waiting for it. Those that follow from the same agent within REPLY_WINDOW_MS are gathered into one push at the
   window's end, which carries the latest of them (its words, and what the Reply action answers); the icon number does
   not wait for it. After the window the next reply buzzes at once again.
   The window is two minutes, not the five of the other kinds: those drop what falls inside it, this one only delays it,
   and an agent often says "on it" first and the answer after.
   The person writing to the agent after the reply that buzzed (personWroteAt, server.js) ends it: the next reply answers
   them and buzzes at once, and gathered ones older than their message are not sent. A conversation that cannot be read
   changes nothing. Being marked read is NOT enough to drop a push: a page left open on a computer nobody sits at marks
   every reply read (web/index.html paintTalk), and that reply would never reach the phone.
   Replies can come here out of order: one made while a Mac was in use waits for it (MAC_HOLD_MS), one made just after
   the person left does not. An older one never replaces a newer one, nor buzzes after it.
   A push a Mac in use showed opens no window. After one that failed in a way a retry could fix, the next reply goes at
   once; one already gathered behind it keeps its time, which makes it the second try. A board that restarts inside a
   window loses the gathered push, not the replies. */
let REPLY_WINDOW_MS = 2 * 60 * 1000;
// session -> { at: when its last push went, madeAt: when the reply in its newest push was made, failed, held: { fire, allowed, quiet, madeAt, count } | null, timer }
const replyBuzz = new Map();
let personWroteAt = null;   // (session) => ms | null
function setPersonWroteAt(fn) { personWroteAt = typeof fn === 'function' ? fn : null; }
function setReplyWindowForTests(ms) { REPLY_WINDOW_MS = ms; }
function forgetRepliesForTests() { for (const r of replyBuzz.values()) clearTimeout(r.timer); replyBuzz.clear(); }
function wroteAfter(session, at) { try { const t = personWroteAt ? personWroteAt(session) : null; return Number.isFinite(t) && t > at; } catch { return false; } }
/** Count again for the icon, after any event still counting: its own count may have begun before this reply. */
function recountAfterEvents() {
  if (eventsSending.size > 0) Promise.allSettled([...eventsSending]).then(recountLater);
  else recountLater();
}
function sayReply(session, what, why) {
  const who = require('./phonenotice').logName(session);
  process.stderr.write('phonenotify: ' + what + ' replied' + (who ? ' for ' + who : '') + ': ' + why + '\n');
}
/** Whether a newer reply of this agent already went or is gathered, so this one is dropped (said, and the icon counted). */
function replyPassed(session, madeAt) {
  const now = clock();
  const r = replyBuzz.get(session);
  const newer = (t) => t > madeAt && t <= now;   // not a time from the future
  if (!r || !((!r.failed && newer(r.madeAt)) || (r.held && newer(r.held.madeAt)))) return false;
  if (r.held) r.held.count += 1;
  sayReply(session, 'dropping', 'a newer reply ' + (r.held ? 'is gathered' : 'already went'));
  recountAfterEvents();
  return true;
}
/** One replied push that may go now: send it (`fire(state, onResult)`), keep it for the window's end, or drop it when a newer one went or is kept. `madeAt` is when
    the reply was made, which a Mac's hold puts before now. `allowed` asks the kind's switch and the level again, as they
    are when the gathered push goes. `quiet(count)` keeps a gathered push for the end of quiet hours that began meanwhile, and
    returns whether it did. */
function replyTurn(session, madeAt, s, fire, allowed, quiet) {
  if (typeof session !== 'string' || !session) { fire(s, null); return; }
  if (replyPassed(session, madeAt)) return;
  const now = clock();
  const r = replyBuzz.get(session);
  // A time from the future (a clock that went back) holds nothing.
  if (r && !r.failed && r.at <= now && now - r.at < REPLY_WINDOW_MS && !wroteAfter(session, r.madeAt)) {
    r.held = { fire, allowed, quiet, madeAt, count: (r.held ? r.held.count : 0) + 1 };
    if (!r.timer) {
      r.timer = setTimeout(() => {
        r.timer = null;
        const held = r.held;
        r.held = null;
        if (!held) return;
        try {
          const at = pushableState();
          if (!at || !held.allowed(at)) return;
          if (wroteAfter(session, held.madeAt)) { sayReply(session, 'dropping ' + held.count + ' gathered', 'the person wrote after it'); return; }
          if (held.quiet(held.count)) return;   // kosmos#11242
          held.fire(at, (ok) => { if (ok === false) r.failed = true; });
          r.madeAt = held.madeAt;
        } catch { /* a notification is never a reason to fail */ }
      }, Math.max(1, r.at + REPLY_WINDOW_MS - now));
      if (r.timer && typeof r.timer.unref === 'function') r.timer.unref();   // as every timer here
    }
    recountAfterEvents();
    sayReply(session, 'gathering', r.held.count + ' so far');
    return;
  }
  // Nothing gathered is newer than this push (above), so that goes with it.
  if (r) clearTimeout(r.timer);
  if (replyBuzz.size > 500) for (const [k, v] of replyBuzz) if (!v.timer && now - v.at >= REPLY_WINDOW_MS) replyBuzz.delete(k);
  if (r) replyBuzz.delete(session);
  const mine = { at: now, madeAt, failed: false, held: null, timer: null };
  fire(s, (ok) => { if (ok === false) mine.failed = true; });
  replyBuzz.set(session, mine);   // after it: a send that threw opens no window
}

/** Tell the coordinator something happened. Never throws, never awaited. Sends
    only when on, connected, holding a token, and the kind is one we send. kosmos#7212 review 2: returns true when it
    handed a notification to the coordinator (whether the coordinator got it is not known here), false otherwise. */
function happened(event) {
  let sent = false;   // kosmos#7212 review 2: whether this call handed a notification to the coordinator
  try {
    if (!available) return false;
    if (!event || !KINDS.has(event.kind)) return false;
    const route = routeFor(event);
    if (!route) return false;
    if (!levelAllows(event, route)) return false;   // #7210, before the cooldown so a muted event spends no window
    const s = readState();
    if (!s.kinds[route.sw]) return false;   // #6254: this kind's sub-switch is off
    /* kosmos#10618 slice 2 (Josh 12-09: one place for every notification choice): the kind switches are Kosmos's own
       choices, for this computer and the phone alike, so the Mac app's list is filled here, past the kind, its project's
       level and its switch, and before the gates that are about the phone (on, signed in, Kosmos+ live, its cooldown).
       Before this the Mac showed a project post only while the phone was getting notifications. */
    macListAdd(event, route);
    /* #7448: a demo or test install never reaches a phone. Review 1 (kosmos#10618 slice 2): checked after the Mac's list,
       which is this computer's own and never leaves it, so the switches the Mac app shows on such an install work. */
    if (noPush()) return false;
    if (!sender && process.env.NODE_TEST_CONTEXT) return false;
    if (!s.on || !s.token || !s.notifyId) return false;
    if (!plusLive()) return false;   // #6488: signed in is not enough; Kosmos+ switched off here sends nothing
    if (route.cls) {
      const ckey = route.cls + ':' + route.key;
      const now = clock();
      const last = lastSent.get(ckey);
      if (last !== undefined && last <= now && now - last < route.ms) return false;   // kosmos#7212 review 6: a time from the future (a clock that went back) holds nothing
      if (lastSent.size > 500) {
        for (const [k, t] of lastSent) if (now - t >= COOLDOWN_PRUNE_MS) lastSent.delete(k);
      }
      lastSent.set(ckey, now);
    }
    // The send, now or (kosmos#9827 slice 2) after a Mac in use has had its chance to show the message. `s` is the state
    // read at send time.
    const go = (s) => {
    const url = coordinatorUrl(NOTIFY_ROUTE);
    const headers = { 'content-type': 'application/json', 'x-kosmos-notify-token': s.token };
    // kosmos#7212 review 6: an event's onResult (board-side, never in the payload) hears whether Kosmos+ took it.
    const onResult = typeof event.onResult === 'function' ? event.onResult : null;
    if (!badgeSource) {
      (sender || defaultSend)(url, headers, JSON.stringify(payload(s.notifyId, event)), onResult);
    } else {
      /* kosmos#9773: the push waits for the icon number counted after this event (at most BADGE_WAIT_MS), then goes;
         this call still returns at once. The event's fields and its time are taken now (a copy, so a caller that changes
         its event meanwhile changes nothing sent); the number and the credential, read again, are added when the count is in. */
      const shown = { ...event };
      const atThen = new Date().toISOString();
      const eventAt = clock();
      eventsCounting += 1;
      if (eventAt > lastEventAt) lastEventAt = eventAt;
      // onResult is told once, even when a sender answers and an onResult then throws.
      let told = false;
      const tell = (ok) => { if (told || !onResult) return; told = true; try { onResult(ok); } catch { /* the caller's */ } };
      badgePending = null;   // a number waiting to go alone is from before this event
      const sending = countAfter(eventAt).then((n) => {
        eventsCounting = Math.max(0, eventsCounting - 1);
        if (eventAt > lastEventAt) lastEventAt = eventAt;
        try {
          // A build begun after the event that saw a number unlike this event's own is counted again.
          const seen = [...seenWhileCounting];
          if (eventsCounting === 0) seenWhileCounting.clear();
          if (seen.some((m) => m !== n)) recountLater();   // with no number of its own, any seen is counted again too
          // The gates again, as they are now: the person may have switched notices off, this kind's switch, or the
          // project's level while it counted.
          const now = pushableState();
          // Its number is not lost with it: with the master gates still open, it goes alone once the event settles.
          if (!now || !now.kinds[route.sw] || !levelAllows(event, route)) { if (now && n !== null && n !== lastBadge) recountLater(); tell(true); return; }
          if (n === null) retryLater();   // no number came: count again once this event has settled
          let result = tell;
          if (n !== null) {
            lastBadge = n;
            badgePending = null;   // a number waiting to go alone is older than this one
            result = (ok) => {
              if (ok === false) { if (lastBadge === n) lastBadge = null; retryLater(); } else badgeRetries = 0;   // unknown
              tell(ok);
            };
          }
          (sender || defaultSend)(url, { ...headers, 'x-kosmos-notify-token': now.token },
            JSON.stringify(payload(now.notifyId, shown, n, atThen)), result);
        } catch { if (n !== null && lastBadge === n) { lastBadge = null; retryLater(); } tell(false); }   // never silent; not had
      }).finally(() => { eventsSending.delete(sending); });
      eventsSending.add(sending);
    }
    // kosmos#6487: a plain lock-screen notice is explained by this line and the phonenotice line after it. The id's
    // kind and the session only, never the words. Written after the send, so a send that throws logs nothing. The
    // phone asks with the id AS SENT (cut to CAPS.id), so judge that one.
    const notice = require('./phonenotice');
    const sentId = cap(event.id, CAPS.id);
    const can = notice.parseId(sentId) === null ? '; the phone cannot ask for its words, so it shows plain'
      : sentId !== event.id ? '; its id was cut to fit, so the phone\'s ask finds no words and it shows plain'
        : '; the phone can ask for its words';
    const who = notice.logName(event.session);
    process.stderr.write('phonenotify: sent ' + event.kind + ' (' + notice.idKind(event.id) + ') ref ' + notice.idRef(sentId) + (who ? ' for ' + who : '') + can + '\n');
    };
    // kosmos#10847: every replied push passes here, so a burst is one buzz and then one more.
    const madeAt = clock();
    const inTurn = (ev, s, made = madeAt) => replyTurn(ev.session, made, s, (at, done) => {
      const own = ev.onResult;
      event = done ? { ...ev, onResult: (ok) => { done(ok); if (typeof own === 'function') own(ok); } } : ev;
      go(at);
    }, (at) => !!at.kinds[route.sw] && levelAllows(ev, route), (count) => quietHold(ev, made, count));
    /* kosmos#11233 slice 2: during quiet hours, keep this push until they end, and return true. kosmos#11242: one a newer
       reply already passed is dropped here: held, it could be the one chosen at the end, and take another agent's place. */
    const quietHold = (ev, made, count = 1) => {
      if (quietEndsAt() === null) return false;
      if (replyPassed(ev.session, made)) return true;
      holdForQuiet(ev, (held, heldMadeAt) => {   // heldMadeAt: when that answer was made, not this call
        // The gates again, as they are when quiet hours end: the person may have switched notices off meanwhile.
        const now = pushableState();
        if (!now || !now.kinds[route.sw] || !levelAllows(held, route)) { sayReply(held.session, 'dropping the quiet-hours', 'phone notices for it were switched off meanwhile'); recountAfterEvents(); return; }
        if (macCanShow(held)) macWait({ ...held }, heldMadeAt); else inTurn(held, now, heldMadeAt);
      }, made, count);
      return true;
    };
    const macCanShow = (ev) => typeof ev.session === 'string' && !!ev.session && macInUseNow() && !macCannotShow(ev.session);
    /* kosmos#9827 slice 2: a Mac is in use. Wait for it to show this message; if it does, macShown drops this push. */
    const macWait = (shown, made = madeAt) => {
      const timer = setTimeout(() => {
        try {
          const list = macHolds.get(shown.session);
          if (list) { const i = list.indexOf(timer); if (i >= 0) list.splice(i, 1); if (list.length === 0) macHolds.delete(shown.session); }
          // The gates again, as they are now: the person may have switched notices off while it waited.
          const now = pushableState();
          if (!now || !now.kinds[route.sw] || !levelAllows(shown, route)) return;
          if (!quietHold(shown, made)) inTurn(shown, now, made);   // kosmos#11242: quiet hours may have begun while it waited
        } catch { /* as below */ }
      }, MAC_HOLD_MS);
      if (timer && typeof timer.unref === 'function') timer.unref();   // as every timer here: never holds the board's exit
      if (!macHolds.has(shown.session)) macHolds.set(shown.session, []);
      macHolds.get(shown.session).push(timer);
      const who = require('./phonenotice').logName(shown.session);
      process.stderr.write('phonenotify: holding replied' + (who ? ' for ' + who : '') + ' up to ' + Math.round(MAC_HOLD_MS / 1000) + ' s: a Mac is in use\n');
    };
    if (event.kind === 'replied' && quietHold({ ...event }, madeAt)) {
      // kept for the end of quiet hours
    } else if (event.kind === 'replied' && macCanShow(event)) {
      macWait({ ...event });   // a caller that changes its event meanwhile changes nothing sent
    } else if (event.kind === 'replied') {
      inTurn({ ...event }, s);
    } else {
      go(s);
    }
    sent = true;
  } catch { /* a notification is never a reason to fail the report it rides on */ }
  return sent;
}

/** kosmos#7794: tell the coordinator a needs_you push it holds is dealt with (POST /v1/mac/notify-ack, #3540), so its
    deferred email never goes. `eventId` is the id happened() was given; it is cut exactly as happened() cut it, so the
    coordinator matches the row it stored. It does not ask the phone switch (a person who turned phone notices off after
    the push still should not be emailed about something that is over), but it does ask Kosmos+'s. kosmos#7802: `late`
    true when the ack goes after the coordinator decided the email, which the log line says. Returns true when it
    handed the ack to the coordinator. Never throws. */
function acked(eventId, { late = false } = {}) {
  try {
    if (!available) return false;
    if (typeof eventId !== 'string' || !eventId) return false;
    if (noPush()) return false;
    if (!sender && process.env.NODE_TEST_CONTEXT) return false;
    const s = readState();
    if (!s.token || !s.notifyId) return false;
    if (!plusLive()) return false;   // #6488: Kosmos+ switched off here sends nothing about agents, an ack included
    const sentId = cap(eventId, CAPS.id);
    const body = JSON.stringify(addressed(s.notifyId, { eventId: sentId }));
    // The token is read when the ack goes: notices switched off and on while an event counted mint a new one.
    const ack = () => { const t = readState().token || s.token; (sender || defaultSend)(coordinatorUrl(ACK_ROUTE), { 'content-type': 'application/json', 'x-kosmos-notify-token': t }, body, null, 'an ack'); };
    // kosmos#9773: an event may still be waiting on its count (BADGE_WAIT_MS at most); its ack is sent after that event's
    // send has started (as before, two sends started in turn), or the coordinator finds no row to ack and the email it
    // holds is not called off.
    if (eventsSending.size > 0) Promise.allSettled([...eventsSending]).then(() => { try { ack(); } catch { /* as above */ } });
    else ack();
    const notice = require('./phonenotice');
    process.stderr.write('phonenotify: acked ' + notice.idKind(eventId) + ' ref ' + notice.idRef(sentId)
      + (late === true ? ', after its email was decided (it may have gone)' : '') + '\n');
    return true;
  } catch { return false; }
}

function resetBadgeForTests() {
  if (badgeTimer !== null) clearTimeout(badgeTimer);
  badgeTimer = null; badgePending = null; lastBadge = null; badgeOnlyAt = null; badgeSource = null;
  eventsCounting = 0; seenWhileCounting.clear(); lastEventAt = -Infinity; eventsSending.clear(); badgeBlockedUntil = -Infinity;
  if (recountTimer !== null) clearTimeout(recountTimer);
  recountTimer = null;
  badgeRetries = 0;
}
/** The clock this module judges times by (server.js stamps a build's start with it, so the two compare). */
function now() { return clock(); }

module.exports = { now, quietRecheck, quietHolding, quietHeldForTests: quietHeldCount, resetQuietForTests, setQuietTickForTests, setPersonWroteAt, setReplyWindowForTests, macInUse, macShown, macNoticeSaid, macNotices, macRepliedOn, resetMacListForTests, resetMacNoticeSaidForTests, setGuideCheckForTests, setMacHoldForTests, resetMacForTests, MAC_IN_USE_FRESH_MS, setBadgeSource, badgeNow, resetBadgeForTests, spendRetriesForTests: () => { badgeRetries = BADGE_RETRIES; }, BADGE_WAIT_MS, BADGE_EVERY_MS, BADGE_SETTLE_MS, BADGE_BLOCKED_MS, BADGE_ROUTE, noPush, acked, NO_PUSH_WHY, reportPhoneNotices, PHONE_NOTICES_ROUTE, resetNoticesReportedForTests: () => { noticesReported = null; }, whenNoticesIdle: () => (noticesInFlight || Promise.resolve()).catch(() => {}), setProjectLevel, setAgentLevel, PHONE_APP_CAN_RECEIVE, setAvailableForTests, plusLive, KINDS, KIND_DEFAULTS, NEEDS_YOU_COOLDOWN_MS, READY_COOLDOWN_MS, POSTED_MENTION_COOLDOWN_MS, POSTED_ROOM_COOLDOWN_MS, status, turnOn, turnOff, setKind, masterChoice, ensureDefaultOn, startDefaultOn, pokeDefaultOn, DEFAULT_ON_EVERY_MS, DEFAULT_ON_MAX_MS, DEFAULT_ON_FAIL_MAX_MS, happened, payload, setSender, setClock, readState, resetCooldownForTests: () => { lastSent.clear(); forgetRepliesForTests(); }, routeFor };
