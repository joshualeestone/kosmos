'use strict';
/**
 * kosmos#7404 (personalswitch-7404): turning a personal backup on, and off, on this computer. Settings calls it through
 * server.js; the board starts its follow-up timer and its backup tick, both idle while nothing is here.
 *
 * A personal backup is an account's own org of one on Kosmos+ (kosmos-relay #691). Turning it on is three steps:
 *   1. preview(): POST /v1/mac/personal-backup makes the account's personal org and membership and answers the words to
 *      show, their hash and the computer salt. It binds nothing.
 *   2. switchOn(ticket, true): the existing codeless enroll binds THIS computer as the org's enrolled computer, through
 *      engine/orgenroll.js, then engine/personalbackupkey.js makes the backup key and the recovery code to show.
 *   3. the backup job: mayBackUp and runJob below, driven hourly by engine/backuptick.js startPersonal. Its keys and its
 *      state are files per (org, member) beside the company path's, under its own pointer.
 *
 * Kept apart from the company enrollment ON PURPOSE (the plan's option C). Every orgenroll call here runs under this
 * module's own data root but one: mayBackUp reads store.ROOT to ask whether a company is enrolled. So the company readers
 * (rollups, agent events, company policy, the hourly refresh), which read store.ROOT, never see a personal backup. The
 * conditions that make that hold (design review 1):
 *   - orgenroll's policy calls do not follow `root`, so every call passes INERT_POLICY (a personal backup applies no
 *     policy, and must never clear or replace a company's);
 *   - the words and their hash are this module's own: orgenroll's consent helpers refuse words that report nothing, and
 *     an enroll without the personal hash could move a company's binding here if the account joined one meanwhile;
 *   - its own follow-up for a lost join or leave (server.js follows up store.ROOT only), and its own ticket.
 *
 * Never throws: answers { ok: true, ... } or { ok: false, because, code? }, `because` a sentence for the person.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const store = require('./store');

const ROUTE = '/v1/mac/personal-backup';
const DIR = 'personal-backup';
const HASH = /^[0-9a-f]{64}$/;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const TICKET_MS = 10 * 60 * 1000;
const LINE_MAX = 300;
const LINES_MAX = 20;

/** This module's data root: never store.ROOT itself, so no company reader finds the personal record. */
function root(opts) { return (opts && opts.root) || path.join(store.ROOT, DIR); }

/* A personal backup applies no policy. orgenroll calls these on enroll, refresh and leave (orgenroll.js policyMod);
   each does nothing, and BUNDLE throws, so a policy on a personal status answer is refused before anything is written. */
const INERT_POLICY = Object.freeze({
  clear() {}, snapshot() { return null; }, restore() {}, appliedOrg() { return null; }, bundleOrg() { return null; },
  refresh() { return { applied: null, refused: 'a personal backup applies no policy' }; },
  BUNDLE() { throw new Error('a personal backup applies no policy'); },
});

function enrollOpts(opts, extra) {
  const o = { root: root(opts), orgpolicy: INERT_POLICY, orgKind: 'personal' };
  if (opts && opts.remote) o.remote = opts.remote;
  return Object.assign(o, extra);
}
function remoteOf(opts) {
  if (opts && opts.remote) return opts.remote;
  try { return require('./remote'); } catch { return null; }
}
function codeOf(r) {
  if (r && r.refusal && typeof r.refusal.code === 'string') return r.refusal.code;
  // A tunnel that prints no refusal object says it in the line: a JSON body, or "(HTTP 409 on /path, code name)".
  const m = r && typeof r.because === 'string' && (r.because.match(/"code":"([a-z0-9_]+)"/) || r.because.match(/\(HTTP \d{3} on [^,)]*, code ([a-z0-9_]+)\)/));
  return m ? m[1] : undefined;
}
/* kosmos#7827 item 7: the coordinator's HTTP status, from the refusal object or, from an older tunnel, its line. */
function statusOf(r) {
  if (r && r.refusal && Number.isSafeInteger(r.refusal.status)) return r.refusal.status;
  const m = r && typeof r.because === 'string' && r.because.match(/\(HTTP (\d{3}) on /);
  return m ? Number(m[1]) : undefined;
}

/* The words, kept to plain bounded lines; the hash is the coordinator's, echoed, never recomputed (orgenroll's rule). */
function lines(v) {
  if (!Array.isArray(v) || v.length > LINES_MAX) return null;
  const out = [];
  for (const l of v) { if (typeof l !== 'string' || !l.trim() || l.length > LINE_MAX) return null; out.push(l.trim()); }
  return out;
}
function cleanWords(c) {
  if (!c || typeof c !== 'object') return null;
  const w = { reports: lines(c.reports), backsUp: lines(c.backsUp), readers: lines(c.readers), never: lines(c.never) };
  if (!w.reports || !w.backsUp || !w.readers || !w.never || !w.readers.length) return null;
  // A personal backup reports to nobody: words that say otherwise are not a personal backup's, and are not shown.
  if (w.reports.length) return null;
  return w;
}
function cleanPreview(d) {
  const org = d && d.org;
  if (!org || !ID.test(String(org.id || '')) || org.kind !== 'personal') return null;
  const words = cleanWords(d.consent);
  if (!words || typeof d.consentHash !== 'string' || !HASH.test(d.consentHash)) return null;
  // orgenroll.js servedSalt's rule: hex, 16 to 64 whole bytes (engine/computerprint.js checks it again).
  if (typeof d.computerSalt !== 'string' || !/^(?:[0-9a-fA-F]{2}){16,64}$/.test(d.computerSalt)) return null;
  return { org: { id: org.id, kind: 'personal' }, words, consentHash: d.consentHash, computerSalt: d.computerSalt };
}

/* #7681 item 1: the price the screen shows must be the price Kosmos+ bills. The screen's comes from this board's
   setting (personalbackupoffer.js); Kosmos+'s own preview answer must carry the same figure (`price`, in the shape
   Stripe prices come in), or nothing goes past the preview. Kosmos+ bills no personal backup today and sends no price,
   so with a price set here nothing can be turned on: true, since nothing would charge it. The price itself is Josh's
   (#7404). A screen with no price is refused before this by the server (design review 1), so null meets null only on
   paths that never reach a person. */
function priceOf(d) {
  const { PRICE_SHAPE } = require('./remote');
  // #7404 plan screen: a Kosmos+ that sells plans confirms the smallest plan's price, the "from" figure the screen shows.
  const plans = cleanPlans(d && d.plans);
  if (plans && plans.length) return plans[0].price;
  const p = d && typeof d.price === 'string' ? d.price.trim() : '';
  return p && PRICE_SHAPE.test(p) ? p : null;
}
/* #7404 plan screen: the plans Kosmos+ sells (relay backup_plans.rs, `plans: [{ gb, price }]`), smallest first. [] when it
   sends none or an empty list (nothing on sale); null when a row is not a whole positive number of GB with a price in
   Stripe's shape, or a size repeats: a list read wrong would offer what is not sold. */
const PLANS_MAX = 20;
function cleanPlans(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > PLANS_MAX) return null;
  const { PRICE_SHAPE } = require('./remote');
  const out = [];
  for (const row of v) {
    const gb = row && row.gb;
    const price = row && typeof row.price === 'string' ? row.price.trim() : '';
    if (!Number.isSafeInteger(gb) || gb <= 0 || !PRICE_SHAPE.test(price)) return null;
    if (out.some((x) => x.gb === gb)) return null;
    out.push({ gb, price });
  }
  return out.sort((a, b) => a.gb - b.gb);
}
function shownPrice(opts) {
  if (Object.prototype.hasOwnProperty.call(opts, 'shownPrice')) return opts.shownPrice;
  try { return require('./personalbackupoffer').offer().price; } catch { return null; }
}
/* kosmos#7404 (Josh first): whether this board offers personal backup at no charge (personalbackupoffer.js). */
function shownComplimentary(opts) {
  if (Object.prototype.hasOwnProperty.call(opts, 'shownComplimentary')) return opts.shownComplimentary === true;
  try { return require('./personalbackupoffer').offer().complimentary === true; } catch { return false; }
}
// Review 2 and 5: no retry invitation. An account off the trial list is refused before this, by Kosmos+ itself
// (personal_backup_off); this one is reached only when Kosmos+ answers without complimentary, or with a price or plans
// beside it, which a retry does not change.
const COMPLIMENTARY_UNCONFIRMED = 'Kosmos+ did not confirm that personal backup is at no charge on this account, so nothing was turned on. The no-charge trial may not include this account.';
const PRICE_UNCONFIRMED = 'Kosmos+ did not confirm the price shown here, so nothing was turned on. Open personal backup again later.';

/* Its own ticket (never server.js ORG_TICKET): the exact words, hash, org and salt served to THIS screen, one use, ten
   minutes. switchOn takes only a ticket, so a page cannot send a hash it was not shown. */
const TICKETS = new Map();
function issue(served, now) {
  for (const [k, v] of TICKETS) if (now - v.at > TICKET_MS) TICKETS.delete(k);
  const id = crypto.randomBytes(16).toString('hex');
  TICKETS.set(id, Object.assign({ at: now }, served));
  return id;
}
function peek(id, now) {
  const t = typeof id === 'string' ? TICKETS.get(id) : undefined;
  if (t && now - t.at > TICKET_MS) { TICKETS.delete(id); return null; }
  return t || null;
}

const ELSEWHERE = 'Personal backup is on for another of your computers. Turn it off there first (if you just did, try again in a few minutes), or remove that computer from your Kosmos+ account if it is lost; nothing changed here.';
const SAY = {
  personal_backup_off: 'Personal backup is not available on Kosmos+ yet. Nothing was turned on.',
  personal_backup_in_org: 'This account is in a company or a family on Kosmos+, so a personal backup cannot be turned on. Nothing changed.',
  personal_backup_raced: 'Something else changed this account on Kosmos+ at the same moment. Nothing was turned on; try again.',
  org_other_org: 'This account joined a company or a family on Kosmos+ meanwhile, so a personal backup was not turned on. Nothing changed here.',
  org_consent_changed: 'What a personal backup does changed on Kosmos+ just now. Nothing was turned on; open it again to read the new words.',
  personal_backup_words_unseen: 'Kosmos+ did not take the words as shown. Nothing was turned on; open it again.',
  // The membership the preview made was ended meanwhile (turned off elsewhere, or ended at a company or family join).
  org_not_member: 'Personal backup was closed on Kosmos+ while it was open here. Nothing was turned on; open it again.',
  personal_on_elsewhere: ELSEWHERE,
  // kosmos#7661: Kosmos+ refused the bind itself (onlyIfFree): the status read before it cannot see a bind made after it,
  // and Kosmos+ refuses that one in the move's own transaction.
  org_bound_elsewhere: ELSEWHERE,
  org_bound_other_world: 'Personal backup is on for another Kosmos on this computer. Turn it off there first; nothing changed here.',
};
const UNREACHED = 'Kosmos+ could not be reached just now. Nothing was turned on; try again in a minute.';

/* Code review 2, blocker 1, as finally decided (code review 5): preview MAKES the membership (org.rs
   mac_personal_backup), and a decline, an expired ticket or an off with no record leaves it, bound to no computer. The
   board does NOT end it. kosmos#7658 (relay) ends an unbound personal membership inside a company or family join, the
   one moment it would get in the way, in the join's own transaction. Rounds 3 to 5 showed that ending it from here
   cannot be made safe: the status read and the leave are two requests, the personal org is REUSED across the account's
   computers (so neither an org id nor "unbound" read a moment earlier says the membership is still this preview's), and
   an older relay ignores any guard field the leave carries. Rejected: a board-side leave behind a relay capability flag
   (all of that machinery, for nothing #7658 does not already do). Weakest premise: the personal backup switch
   (KOSMOS_PERSONAL_BACKUP) goes on before #7658 is deployed; then an abandoned preview blocks a company join until the
   person turns personal backup on and off. Recorded on #7404. */
/* Code review 3, blocker 1: a personal backup another computer of this account runs. A codeless enroll here is a MOVE
   to orgenroll and would take its binding: that computer would stop and this one could only restore. Refused, at the
   preview and again just before the enroll; turning it off there (or a retired computer, which reads as none) frees it.
   Status is read every time, even with a record here (code review 5: a stale record, another computer having taken the
   binding since the last refresh, must not let this one move it back), and no answer means nothing is sent (code review
   5, warning 1: a preview made with no status read could not be checked). */
/* Code review 8, warning 2: `thisComputer` means this MAC (org.rs enrolled_json), not this Kosmos; two Kosmoses can run
   on one computer (orgenroll.js), so a binding is this one's only when its world is this root's world id too. */
function localWorld(opts) {
  const oe = opts.orgenroll || require('./orgenroll');
  try { const w = fs.readFileSync(path.join(root(opts), oe.WORLD_ID_FILE), 'utf8').trim(); return /^[0-9a-f]{32}$/.test(w) ? w : null; } catch { return null; }
}
function boundHere(d, opts) {
  return !!(d && d.enrolled && d.enrolled.thisComputer === true && localWorld(opts) && d.enrolled.world === localWorld(opts));
}
function elsewhere(st, opts) {
  const d = st && st.ok && st.data;
  return !!(d && d.member === true && d.org && d.org.kind === 'personal' && d.enrolled && !boundHere(d, opts));
}
/* kosmos#7661 review NIT 3: the refusal for a binding held elsewhere, said as Kosmos+ says it after the move (another
   Kosmos on this computer has its own sentence), so the read before and the refusal at the move never disagree. */
function elsewhereRefusal(st) {
  const sameMac = !!(st && st.data && st.data.enrolled && st.data.enrolled.thisComputer === true);
  return sameMac ? { ok: false, code: 'org_bound_other_world', because: SAY.org_bound_other_world }
    : { ok: false, code: 'personal_on_elsewhere', because: ELSEWHERE };
}
const STATUS = '/v1/mac/org/status';
async function readStatus(remote) {
  let st = null;
  try { st = await remote.macRequest('POST', STATUS, {}); } catch { /* unanswered */ }
  return st && st.ok && st.data && typeof st.data === 'object' ? st : null;
}

/** Step 1: the words to show. { ok, ticket, words, price, complimentary, plans } (words: reports, backsUp, readers, never),
    or { ok: false, code?, because }. price and complimentary are what Kosmos+ confirmed for this ticket. */
async function preview(opts = {}) {
  const remote = remoteOf(opts);
  if (!remote || typeof remote.macRequest !== 'function') return { ok: false, because: UNREACHED };
  const st = await readStatus(remote);
  if (!st) return { ok: false, because: UNREACHED };
  if (elsewhere(st, opts)) return elsewhereRefusal(st);
  let r;
  try { r = await remote.macRequest('POST', ROUTE, {}); } catch { return { ok: false, because: UNREACHED }; }
  if (!r || !r.ok) {
    const c = codeOf(r);
    if (c && Object.hasOwn(SAY, c)) return { ok: false, code: c, because: SAY[c] };
    // Code review 7, NIT 5: an answer with no code is a refusal, not an unreachable Kosmos+.
    return { ok: false, because: r && r.refusal ? 'Kosmos+ refused this just now. Nothing was turned on; try again in a minute.' : UNREACHED };
  }
  const served = cleanPreview(r.data);
  const plans = cleanPlans(r.data && r.data.plans);
  if (!served || !plans) return { ok: false, because: 'Kosmos+ answered in a form this Kosmos does not read. Nothing was turned on.' };
  // #7681 item 1: the ticket carries the price Kosmos+ confirmed, so switchOn can refuse one the screen no longer shows.
  // Review: the request above already made the (unbound) membership, so a price_unconfirmed press leaves one, as a
  // decline does; #7658 ends it at a later join. The same is true of every price_unconfirmed press: on a priced board
  // while Kosmos+ sends no price, and on a no-charge board when Kosmos+ does not answer complimentary.
  const shown = shownPrice(opts);
  /* kosmos#7404 (Josh first): a no-charge screen goes on only when Kosmos+ says this account is complimentary and offers
     no plan; a priced screen never goes on under a complimentary answer (the screen would have shown a charge). */
  const comp = shownComplimentary(opts);
  const saidComp = !!(r.data && r.data.complimentary === true);
  if (comp) {
    if (!saidComp || plans.length || (r.data.price !== undefined && r.data.price !== null) || shown !== null) return { ok: false, code: 'price_unconfirmed', because: COMPLIMENTARY_UNCONFIRMED };
  } else if (saidComp || priceOf(r.data) !== shown) return { ok: false, code: 'price_unconfirmed', because: PRICE_UNCONFIRMED };
  served.price = shown;
  served.complimentary = comp;
  const now = (opts.now || Date.now)();
  // Review: the confirmed price goes to the screen too, so the words screen shows what the ticket holds, never an
  // earlier read of this board's setting (a tab left open across a restart that changed it).
  return { ok: true, ticket: issue(served, now), words: served.words, price: shown, complimentary: comp, plans };
}

/** Step 2: the person accepted the words on `ticket`. Binds this computer, then makes the key and the recovery code.
    { ok: true, code, epoch } with the recovery code to show once, or { ok: false, because, code?, unknown? }. */
async function switchOn(ticket, accepted, opts = {}) {
  const now = (opts.now || Date.now)();
  if (accepted !== true) {
    // Code review 6, NIT 1: an accept on this ticket is already under way, so "nothing was turned on" may be false.
    if (typeof ticket === 'string' && CLAIMED.has(ticket)) return { ok: false, code: 'busy', because: 'Personal backup is already being turned on. Wait a moment.' };
    // Declined: the ticket is spent. The membership the preview made is left for #7658 to end at a join (see above).
    if (typeof ticket === 'string') TICKETS.delete(ticket);
    return { ok: false, declined: true, because: 'Not accepted, so nothing was turned on.' };
  }
  /* Code review 2 NIT: claimed synchronously, so two switchOn calls on one ticket (a double press) cannot both enroll;
     the second is told it is under way. Released in every outcome below. */
  if (typeof ticket === 'string' && CLAIMED.has(ticket)) return { ok: false, code: 'busy', because: 'Personal backup is already being turned on. Wait a moment.' };
  const t = peek(ticket, now);
  if (!t) {
    // Code review 6, NIT 3: expired, used, or from before a restart; the sentence must be true of all three.
    return { ok: false, code: 'ticket', because: 'These words are no longer open here. Open personal backup again to read them.' };
  }
  CLAIMED.add(ticket);
  try { return await bindAndKey(ticket, t, opts); } finally { CLAIMED.delete(ticket); }
}
const CLAIMED = new Set();
async function bindAndKey(ticket, t, opts) {
  const oe = opts.orgenroll || require('./orgenroll');
  // #7681 item 1: the price on this board changed since Kosmos+ confirmed it at the preview: read the words again.
  if (t.price !== shownPrice(opts)) { TICKETS.delete(ticket); return { ok: false, code: 'price_unconfirmed', because: PRICE_UNCONFIRMED }; }
  // kosmos#7404: so is a no-charge offer that this board no longer makes (or now makes) since the preview.
  if ((t.complimentary === true) !== shownComplimentary(opts)) { TICKETS.delete(ticket); return { ok: false, code: 'price_unconfirmed', because: COMPLIMENTARY_UNCONFIRMED }; }
  // Bound elsewhere since the preview: refused before anything is sent (blocker 1). Unanswered: nothing sent, ticket kept.
  const remote = remoteOf(opts);
  const st = remote && typeof remote.macRequest === 'function' ? await readStatus(remote) : null;
  if (!st) return { ok: false, because: UNREACHED };
  if (elsewhere(st, opts)) { TICKETS.delete(ticket); return elsewhereRefusal(st); }
  /* Code review 6, warning 3: the account is in another org now (a company or family joined since the preview). An
     enroll would be refused as org_consent_changed against that org's words, a false sentence; nothing is sent. */
  if (st.data.member === true && st.data.org && st.data.org.id !== t.org.id) { TICKETS.delete(ticket); return { ok: false, code: 'org_other_org', because: SAY.org_other_org }; }
  // The hash was checked when the ticket was made (cleanPreview); it is what stops a hashless enroll moving a company's
  // binding here (design review 1, blocker 2).
  /* Code review 7, warning 1: orgenroll writes its lost-join marker only after a failed answer, so a restart between
     Kosmos+ binding this computer and the record being written left nothing on disk: 'off' here, "on for another of
     your computers" everywhere else. This marker is down for the whole enroll and goes once an answer is in. */
  noteEnrolling(t.org.id, opts);
  let r;
  try {
    r = await oe.enroll(null, true, enrollOpts(opts, {
      orgId: t.org.id, consentHash: t.consentHash, wordsShown: true, consent: t.words, computerSalt: t.computerSalt,
      // kosmos#7661: a coordinator that reads onlyIfFree moves nothing another computer holds (an older one ignores it
      // and moves, as before); the status read above cannot close that race alone.
      onlyIfFree: true,
    }));
  } catch { r = null; }
  forgetEnrolling(opts);
  if (!r) return { ok: false, because: UNREACHED };
  /* The ticket is spent once the enroll may have reached Kosmos+: an answer, a refusal with a code, or an unknown. A
     refusal before anything was sent (no connection, a print read to retry) keeps it, so "try again" works (code
     review 1; orgenroll keeps its own ticket the same way, its review 27). */
  // Warning 5: Kosmos+ also answered when it did not confirm this computer, or confirmed one this Kosmos could not record.
  if (r.ok || r.code || r.unknown || codeOf(r) || r.reason === 'not_confirmed' || r.reason === 'not_recorded') TICKETS.delete(ticket);
  if (!r.ok) {
    if (r.declined) return { ok: false, declined: true, because: 'Not accepted, so nothing was sent.' };
    if (r.unknown) return { ok: false, unknown: true, because: 'It is not known yet whether this computer was bound. Kosmos asks Kosmos+ again in a few minutes.' };
    const c = r.code || codeOf(r);
    if (c && Object.hasOwn(SAY, c)) return { ok: false, code: c, because: SAY[c] };
    /* Code review 2, warning 5: orgenroll's own refusals in this module's words, never the generic one. A personal enroll
       sends no code, so orgenroll reads it as a move: nothing is undone (a leave would end the membership). */
    if (r.reason === 'not_confirmed') return { ok: false, because: 'Kosmos+ did not confirm this computer, so nothing was turned on. Open personal backup again.' };
    if (r.reason === 'not_recorded') return { ok: false, because: 'Kosmos+ took this computer, but this Kosmos could not record it, so nothing is backed up. Check that its data folder can be written, then open personal backup again.' };
    if (r.reason === 'no_folder') return { ok: false, because: 'This Kosmos\'s data folder cannot be written, so nothing was turned on. Fix the folder, then try again.' };
    return { ok: false, code: c, because: 'Kosmos+ did not bind this computer just now. Nothing was turned on; try again in a minute.' };
  }
  // A second line only (code review 7, NIT 3): orgenroll already refuses an answer naming another org (opts.orgId) as
  // not_confirmed and writes no record, so this is unreachable with the real orgenroll.
  if (!r.org || r.org.id !== t.org.id) return { ok: false, because: 'Kosmos+ answered for a different backup than the one shown, so its key was not set up here. Turn personal backup off on this computer and open it again.' };
  /* The key-ready marker is NOT removed here (code review 6, NIT 4): state() compares its org and world with the record,
     so a marker from another membership already reads needs-key, and one for this same binding stays true even when
     the key step below fails on a passing error. switchOff removes it. */
  forgetNote(opts);   // a new binding: an ending this module did not see may have left one
  return setUpKey(opts);
}

/* Whether Kosmos+ still names `rec`'s personal org, bound to this computer and this world: null when it does, else the
   refusal to answer. personalbackupkey reads the ACCOUNT's current membership, whatever org that is, so both the key step
   and a restore ask this first (code review 6, warning 4; backupscreens-7404 challenge round 5 for restore). */
async function boundHereNow(rec, opts, notDone) {
  const remote = remoteOf(opts);
  const st = remote && typeof remote.macRequest === 'function' ? await readStatus(remote) : null;
  if (!st) return { ok: false, code: 'unreached', because: 'Kosmos+ could not be reached just now, so ' + notDone + '. Try again in a minute.' };
  const d = st.data;
  // Code review 7, NIT 1: and this record's world, so another board on this same computer is never set up from here.
  if (!(d.member === true && d.org && d.org.kind === 'personal' && d.org.id === rec.org.id && d.enrolled && d.enrolled.thisComputer === true && d.enrolled.world === rec.world)) {
    return { ok: false, code: 'not_on', because: 'Personal backup is no longer on for this computer on Kosmos+. Open personal backup again.' };
  }
  return null;
}

/* The key step: the backup key and the recovery code to show once. Also what the screen calls when state() says
   'needs-key' (a join settled later by the follow-up, or a key step that failed), so no fresh preview is needed.
   { ok: true, code, epoch } (code null when this computer already holds the keys: turned off and on again here), or
   { ok: false, code, because }. */
const KEY_READY = 'personal-key-ready';
async function setUpKey(opts = {}) {
  const rec = record(opts);
  if (!rec) return { ok: false, code: 'not_on', because: 'Personal backup is not on for this computer yet.' };
  /* Code review 6, warning 4: personalbackupkey reads the ACCOUNT's current membership, whatever org that is, so a stale
     record here (ended elsewhere, a company joined, before the next refresh) would set up or report keys for another
     org. Kosmos+ must still name this record's personal org, bound to this computer. */
  const held = await boundHereNow(rec, opts, 'the backup key was not set up yet');
  if (held) return held;
  const pk = opts.personalbackupkey || require('./personalbackupkey');
  let k;
  try { k = await pk.setUpPersonalKey({ macRequest: opts.macRequest || ((m, rt, b) => remoteOf(opts).macRequest(m, rt, b)) }); } catch { k = null; }
  if (k && (k.ok || k.code === 'already_here')) {
    // Code review 2, warning 4: the marker names the org and world it was made for, so an ending this module did not see
    // (a refresh that finds the membership gone, then a new join) never reads as 'on' for the new one.
    /* Code review 5, warning 2: and the key's own org and member, so state() can see a recovery code still waiting to be
       shown and confirmed (a restart or a closed tab before the screen showed it) and say needs-key; this then runs
       again and personalbackupkey answers the same code (its resume path). org and member are returned for the
       screen's confirmRecoveryCodeSaved. */
    const who = k.ok && typeof k.org === 'string' && typeof k.member === 'string' ? { keyOrg: k.org, member: k.member } : {};
    try { fs.writeFileSync(path.join(root(opts), KEY_READY), JSON.stringify(Object.assign({ at: new Date().toISOString(), org: rec && rec.org.id, world: rec && rec.world }, who)) + '\n', { mode: 0o600 }); } catch { /* state() then says needs-key, and this runs again harmlessly */ }
    return k.ok ? { ok: true, code: k.code, epoch: k.epoch, org: k.org, member: k.member } : { ok: true, code: null, already: true };
  }
  if (k && k.code === 'already_set_up') return { ok: false, code: 'restore', because: 'This backup already has a recovery code from another computer. Restore it here with that code.' };
  return { ok: false, code: k && k.code, because: 'Personal backup is on for this computer, but its backup key could not be made yet: ' + ((k && k.because) || 'try again') + '.' };
}

/* Whether this computer made the key for `rec` and its recovery code is still pending here (a restore would drop it). */
function codeWaitingHere(rec, pk, opts) {
  try {
    const k = JSON.parse(fs.readFileSync(path.join(root(opts), KEY_READY), 'utf8'));
    return !!(k && k.org === rec.org.id && k.world === rec.world && k.keyOrg && k.member && pk.hasPendingCode(k.keyOrg, k.member));
  } catch { return false; }
}
/* Whether the record read before an await is still this computer's record after it: the same org and world. A turn-off
   (or a turn-off and a new turn-on) in that window would otherwise let a restore act on, and mark key-ready, a binding
   that is no longer this one (#7681 item 3). */
function sameRecord(rec, opts) {
  const now = record(opts);
  return !!(now && now.org.id === rec.org.id && now.world === rec.world);
}
const CHANGED = { ok: false, code: 'not_on', because: 'Personal backup changed on this computer while restoring, so nothing was restored here. Open personal backup again.' };

/* backupscreens-7404 (challenge round 5): restore this backup's keys here with the person's recovery code. Only for a
   computer personal backup is on for (the move to a new computer: turn on, then setUpKey answers code 'restore'), and
   only while Kosmos+ still names that binding, so a restore never acts on another org's keys. A restore that worked
   writes the key-ready marker, so state() reads 'on' rather than asking for a code it will never show.
   #7681 item 3: the record is read again after each await (Kosmos+'s check, then the restore itself), and a restore whose
   record changed meanwhile stops there: no keys restored after the check, no marker written after the restore.
   { ok: true, epochs } or { ok: false, code, because }. */
async function restore(code, opts = {}) {
  const rec = record(opts);
  if (!rec) return { ok: false, code: 'not_on', because: 'Turn on personal backup on this computer first, then restore with your recovery code.' };
  if (state(opts) !== 'needs-key') return { ok: false, code: 'not_needed', because: 'This computer already has its backup key, so there is nothing to restore.' };
  const pk = opts.personalbackupkey || require('./personalbackupkey');
  if (codeWaitingHere(rec, pk, opts)) return { ok: false, code: 'code_waiting', because: 'A recovery code made on this computer is still waiting to be saved. Press Finish setting up to see it.' };
  const held = await boundHereNow(rec, opts, 'nothing was restored');
  if (held) return held;
  if (!sameRecord(rec, opts)) return CHANGED;
  let r;
  /* Review: the restore re-checks too, from inside personalbackupkey: its own membership read must name this record's
     org (expectOrg), and stillOurs is asked with no await before the keys are written, so no keys land for a binding
     that is gone. */
  try {
    r = await pk.restorePersonalKey(code, { macRequest: opts.macRequest || ((m, rt, b) => remoteOf(opts).macRequest(m, rt, b)),
      expectOrg: rec.org.id, stillOurs: () => sameRecord(rec, opts) });
  } catch { r = null; }
  if (!(r && r.ok)) return r && typeof r === 'object' ? r : { ok: false, because: 'restoring the backup keys failed on this computer' };
  // A turn-off after the keys were written: they were restored (true), but no key-ready marker is written for a
  // binding that is gone (review: the CHANGED sentence, "nothing was restored", would be false here).
  if (!sameRecord(rec, opts)) return { ok: false, code: 'not_on', because: 'The backup keys were restored here, but personal backup changed on this computer meanwhile. Open personal backup again.' };
  try { fs.writeFileSync(path.join(root(opts), KEY_READY), JSON.stringify({ at: new Date().toISOString(), org: rec.org.id, world: rec.world }) + '\n', { mode: 0o600 }); } catch { /* state() then says needs-key, and the key step settles it (already_here): the screen says so (#7681 item 4) */ }
  return { ok: true, epochs: r.epochs };
}

/** 'off', 'pending' (a join's answer was lost; the follow-up settles it), 'needs-key' (on, the key step not finished
    here, or its recovery code not yet confirmed), or 'on'; from this computer's own files only. */
function joinUnsettled(opts) {
  const oe = opts.orgenroll || require('./orgenroll');
  try { if (fs.existsSync(path.join(root(opts), oe.JOIN_UNKNOWN_FILE))) return true; } catch { return true; }
  return !!readEnrolling(opts);
}
const ENROLLING = 'personal-enrolling.json';
function noteEnrolling(orgId, opts) {
  try { fs.mkdirSync(root(opts), { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(root(opts), ENROLLING), JSON.stringify({ org: orgId, at: Date.now() }) + '\n', { mode: 0o600 }); } catch { /* best effort */ }
}
function readEnrolling(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(root(opts), ENROLLING), 'utf8')); return j && ID.test(String(j.org || '')) ? j : { org: null }; } catch (e) { return e && e.code === 'ENOENT' ? null : { org: null }; }
}
function forgetEnrolling(opts) { try { fs.rmSync(path.join(root(opts), ENROLLING), { force: true }); } catch { /* read as pending until it goes */ } }
/* An in-flight marker left by a restart: once no switch-on here is running, status says whether Kosmos+ bound this
   computer. Not bound: it goes ('off'). Bound with no record here: it stays ('pending'), and switchOff says how out. */
/* 'bound' (Kosmos+ binds this Kosmos's world: the marker stays), 'unbound' (it goes), or 'unknown' (no answer, or a
   switch-on running: it stays, and nothing is claimed either way; code review 8, warning 1). */
async function settleEnrolling(opts) {
  const e = readEnrolling(opts);
  if (!e) return 'unbound';
  if (isOn(opts)) { forgetEnrolling(opts); return 'unbound'; }
  if (CLAIMED.size) return 'unknown';
  const remote = remoteOf(opts);
  const st = remote && typeof remote.macRequest === 'function' ? await readStatus(remote) : null;
  if (!st) return 'unknown';
  const d = st.data;
  if (d.member === true && d.org && d.org.kind === 'personal' && boundHere(d, opts)) return 'bound';
  // Code review 8, NIT 1: a switch-on that started during the read wrote its own marker; that one is not this read's.
  const now = readEnrolling(opts);
  if (CLAIMED.size || !now || now.at !== e.at) return 'unknown';
  forgetEnrolling(opts);
  return 'unbound';
}
function state(opts = {}) {
  const rec = record(opts);
  // Code review 6, warning 2: a join whose answer was lost may have bound this computer; it is not 'off' until settled.
  if (!rec) return joinUnsettled(opts) ? 'pending' : 'off';
  try {
    const k = JSON.parse(fs.readFileSync(path.join(root(opts), KEY_READY), 'utf8'));
    if (!(k && k.org === rec.org.id && k.world === rec.world)) return 'needs-key';
    const pk = opts.personalbackupkey || require('./personalbackupkey');
    return k.keyOrg && k.member && pk.hasPendingCode(k.keyOrg, k.member) ? 'needs-key' : 'on';
  } catch { return 'needs-key'; }
}

/* pbjob-7404: may the backup job upload now? All of: the board offers it; on, with its key here and its code confirmed;
   the words accepted here, and they name something backed up; and no company enrollment on this world's store.ROOT,
   joined, joining or leaving. Asked when a run starts, as the company's mayBackUp is. */
function mayBackUp(opts = {}) {
  try {
    if (!(opts.offer || require('./personalbackupoffer').offer)().shown) return false;
    if (state(opts) !== 'on') return false;
    const oe = opts.orgenroll || require('./orgenroll');
    const eo = enrollOpts(opts);
    if (oe.mayReport(eo) !== true) return false;
    const words = oe.acceptedConsent(eo);
    if (!words || !Array.isArray(words.backsUp) || !words.backsUp.length) return false;
    return oe.holdsEnrollment() !== true;
  } catch { return false; }
}
/* kosmos#10517: whether the words this person accepted name the rooms (engine/backupboard.js wordsName). The coordinator
   takes an upload only under the exact accepted words, and they say what is sent, so rooms and direct messages go only
   once they are named there. False on anything unreadable. */
function wordsNameRooms(opts = {}) {
  try {
    const oe = opts.orgenroll || require('./orgenroll');
    const words = oe.acceptedConsent(enrollOpts(opts));
    return !!words && require('./backupboard').wordsName(words.backsUp);
  } catch { return false; }
}
/* kosmos#10517 slice 2: the same for the person's settings, under a words line naming them. */
function wordsNameSettings(opts = {}) {
  try {
    const oe = opts.orgenroll || require('./orgenroll');
    const words = oe.acceptedConsent(enrollOpts(opts));
    return !!words && require('./backupboard').wordsNameSettings(words.backsUp);
  } catch { return false; }
}
/* backuprun's ensureMemberKey for this backup: the key step reads, for this record's org only. */
function jobKey(opts = {}) {
  return (o = {}) => {
    const rec = record(opts);
    if (!rec) return Promise.resolve({ ok: false, because: 'Personal backup is not on for this computer.' });
    const pk = opts.personalbackupkey || require('./personalbackupkey');
    return pk.personalKeyForJob(rec.org.id, { lostEpoch: o.lostEpoch, lostFor: o.lostFor, macRequest: opts.macRequest });
  };
}
const JOB_POINTER = 'current-personal.json';
const NO_PLAN = 'there is no backup plan on this account, so nothing new is backed up. What is already backed up stays yours to restore';
/* The plan in GB of files, null with none, undefined from a Kosmos+ that does not send it yet, 'unread' when Kosmos+ did
   not answer: that run waits, because the company bound would pause a person's backup to Monday over one failed read.
   'malformed' (kosmos#7746) when it sent the field but not as null or a positive whole number of GB: that run waits too,
   rather than running under the company bound as though no plan had been sent. */
async function planOf(opts, seen = {}) {
  const remote = remoteOf(opts);
  if (!remote || typeof remote.macRequest !== 'function') return 'unread';
  let raw = null;
  try { raw = await remote.macRequest('POST', STATUS, {}); } catch { /* unanswered */ }
  // Never sent (remote access not set up, or busy): the run itself says so, with its own stop and no backoff.
  if (raw && raw.notSent) { seen.notSent = true; return undefined; }
  const st = raw && raw.ok && raw.data && typeof raw.data === 'object' ? raw : null;
  if (!st) return 'unread';
  // Status answers for the account's current membership: a plan is only this personal backup's if the org is its own.
  const rec = record(opts);
  if (!rec || !st.data.org || st.data.org.id !== rec.org.id) return undefined;
  if (!Object.prototype.hasOwnProperty.call(st.data, 'backupWeeklyGb') || st.data.backupWeeklyGb === undefined) return undefined;
  const gb = st.data.backupWeeklyGb;
  return gb === null || (Number.isSafeInteger(gb) && gb > 0) ? gb : 'malformed';
}
/* One run under this backup's key. Kosmos+ refusing the words: the hash the run started under goes (read before the run,
   so words accepted during it stay), mayBackUp turns false, and no later run walks every file to be refused the same way. */
async function runJob(input, opts = {}) {
  const run = opts.runBackup || require('./backuprun').runBackup;
  const before = record(opts);
  const hash = before && before.consentHash;
  const planGb = await planOf(opts);
  // Before anything is listed, and not a pause to Monday: paying takes effect on the next hourly run.
  if (planGb === null) { const out = { ok: false, personActs: true, noPlan: true, because: NO_PLAN }; noteRun(out, opts, before); return out; }
  if (planGb === 'unread') { const out = { ok: false, because: 'Kosmos+ could not be reached just now, so this backup waits for the next try' }; noteRun(out, opts, before); return out; }
  if (planGb === 'malformed') { const out = { ok: false, planUnreadable: true, because: 'Kosmos+ sent a backup plan this computer could not read, so this backup waits for the next try' }; noteRun(out, opts, before); return out; }
  const r = await run(input, Object.assign({ ensureMemberKey: jobKey(opts), pointerName: JOB_POINTER, requireProof: true }, planGb ? { planGb } : {}));
  if (!(r && !r.ok && typeof r.because === 'string' && /\bcode org_consent_changed\b/.test(r.because))) { noteRun(r, opts, before); return r; }
  const oe = opts.orgenroll || require('./orgenroll');
  try { if (hash) await oe.consentWithdrawn(enrollOpts(opts), hash); } catch { /* asked again next run */ }
  const out = Object.assign({}, r, { personActs: true, because: 'what a personal backup does has changed, so it needs your OK. Turn it off, then turn it on again to read the new words' });
  noteRun(out, opts, before);
  return out;
}

/* pbjob-7404 slice C: what the panel says about the job. The note holds the last good run, the last try, what that good
   run left out (paths, masked by the walk, and short reasons, so it is the one part with a person's file
   names, kept unencrypted at mode 600), and a stop as
   this module's own sentence: a run's `because` is passed on only for personActs, which the key step, runJob and a
   plan's stops in backupsnapshot write, all fixed sentences.
   Other reasons carry a server's or a file's text, so a flag picks a fixed sentence here. The note names its org and world,
   so a note from another enrollment is never shown, and a run that outlived its enrollment leaves none. */
const JOB_NOTE = 'personal-job.json';
const WAITING_WEEK = 'This week\'s backup allowance is used up. Backups carry on next week.';
const STOP_SAY = [
  ['tooLarge', 'Your files are too large for one backup, so nothing was backed up. Move some out of your agents\' folders and projects to back up the rest'],
  ['missing', 'Remote access is not set up on this computer, so nothing was backed up'],
  ['refusedState', 'This computer could not use what it keeps for its backups, so nothing was backed up'],
  // kosmos#7746 item 4: a plan value this version cannot read waits every hour; say so, since updating Kosmos may fix it.
  ['planUnreadable', 'Kosmos+ sent a backup plan this computer could not read, so nothing new is backed up. Updating Kosmos may fix it'],
];
function stopOf(r) {
  if (r.personActs && typeof r.because === 'string') return r.because;
  // backuprun adds refusedState onto a run that failed for its own reason when it cannot keep the state.
  const hit = STOP_SAY.find(([flag]) => r[flag] && !(flag === 'refusedState' && r.stateNotKept));
  if (!hit) return null;
  return hit[0] === 'tooLarge' && r.overAllowance ? hit[1] + '. The next try is next week' : hit[1];
}
/* kosmos#7775: what the last run did that a person may want to know, though it backed up. Each is a fixed sentence
   picked by a flag the run carried: checkpointsLost (backuprun, a progress write that failed) and sealedInProcess
   (backupsnapshot, the seal worker could not be used, so the board waited for the seal). unsignedBecause is not here:
   backupjob.fromAnswer builds the run's key without it. */
const LOST_SAY = 'On the last try, this computer could not save its progress, so the next backup may have to redo some work.';
const FINISHED_SAY = {
  troubleSaving: 'The last finished backup had trouble saving its progress along the way.',
  sealedHere: 'The last finished backup ran without its background helper, so Kosmos may have been slow for a moment.',
  both: 'The last finished backup had trouble saving its progress along the way, and ran without its background helper, so Kosmos may have been slow for a moment.',
};
const SEALED_HOW = ['not-sent', 'no-worker', 'worker-ended', 'no-answer'];
function runFlags(r) {
  return Object.assign({}, Number.isInteger(r.checkpointsLost) && r.checkpointsLost > 0 ? { [r.ok ? 'troubleSaving' : 'lostCheckpoints']: true } : {},
    r.ok && SEALED_HOW.includes(r.sealedInProcess) ? { sealedHere: true } : {});
}
/* A failed try's lost checkpoints replace the finished backup's trouble saving: one line about saving progress. */
function runSay(j) {
  const lost = j.lostCheckpoints === true;
  const trouble = !lost && j.troubleSaving === true;
  const sealed = j.sealedHere === true;
  const finished = trouble && sealed ? FINISHED_SAY.both : trouble ? FINISHED_SAY.troubleSaving : sealed ? FINISHED_SAY.sealedHere : null;
  return [lost ? LOST_SAY : null, finished].filter(Boolean);
}
function readNote(opts) {
  try { const j = JSON.parse(fs.readFileSync(path.join(root(opts), JOB_NOTE), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}
function forgetNote(opts) { try { fs.rmSync(path.join(root(opts), JOB_NOTE), { force: true }); } catch { /* report() checks its org and world */ } }
function noteRun(r, opts, before) {
  if (!r || typeof r !== 'object' || !before) return;
  if (r.paced === true) return;   // kosmos#12032: a paced hour took no backup and tried nothing: the last real run's note stands
  const rec = record(opts);
  // Words accepted during the run are a new turn-on: its result is not theirs. No hash is this run's own withdraw.
  if (!rec || rec.org.id !== before.org.id || rec.world !== before.world || (rec.consentHash && rec.consentHash !== before.consentHash)) return;
  const was = readNote(opts);
  const same = was.org === rec.org.id && was.world === rec.world;
  const now = new Date((opts.now || Date.now)()).toISOString();
  const next = { org: rec.org.id, world: rec.world, lastTry: now, lastOk: r.ok ? now : (same && was.lastOk) || null, ...runFlags(r) };
  // troubleSaving and sealedHere describe the last finished run, so a failed try keeps them (next.lastOk is that run's).
  if (!r.ok && same && next.lastOk) for (const k of ['troubleSaving', 'sealedHere']) if (was[k] === true) next[k] = true;
  // What the last good backup left out, so the panel can name it. A failed run says nothing about that.
  if (r.ok && Array.isArray(r.skippedList)) next.skippedFiles = { count: Number.isSafeInteger(r.skipped) ? r.skipped : r.skippedList.length, files: r.skippedList.map((x) => ({ path: String(x.path), why: String(x.why) })) };
  else if (!r.ok && same && was.skippedFiles) next.skippedFiles = was.skippedFiles;
  if (!r.ok) {
    const stopped = stopOf(r);
    if (stopped) { next.stopped = stopped; if (r.noPlan === true) next.noPlan = true; }   // #7404: the plan screen offers the plans
    else if (r.overAllowance) next.waiting = true;
    else if (same && was.stopped) { next.stopped = was.stopped; if (was.noPlan === true) next.noPlan = true; }   // a passing failure says nothing about a stop
  }
  try { fs.mkdirSync(root(opts), { recursive: true, mode: 0o700 }); require('./securewrite').writeSecret(path.join(root(opts), JOB_NOTE), JSON.stringify(next), 0o600, { atomicOnly: true }); } catch { /* the panel shows the last note */ }
}
const sentence = (t) => { const s = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?]$/.test(s) ? s : s + '.'; };
const WORDS_UNCOVERED = 'The words you accepted do not cover backups yet, so it needs your OK. Turn it off, then turn it on again to read the current words.';
const companyHere = (opts) => { try { return (opts.orgenroll || require('./orgenroll')).holdsEnrollment() === true; } catch { return false; } };
/* The one failed condition of mayBackUp that a person can fix by reading the words. */
function wordsUncovered(opts) {
  try {
    const oe = opts.orgenroll || require('./orgenroll');
    const eo = enrollOpts(opts);
    const rec = record(opts);
    if (rec && !rec.consentHash) return true;
    if (oe.mayReport(eo) !== true) return false;
    const words = oe.acceptedConsent(eo);
    return !(words && Array.isArray(words.backsUp) && words.backsUp.length);
  } catch { return false; }
}
/** For the panel, while state() is 'on': { lastOk, stopped, note }. stopped: why backups stopped, for a person to act on.
    note: a plain line beside it. Each is a fixed sentence, or null when nothing is established. On the plain good state
    only, skippedFiles { count, files: [{ path, why }] }: the one field that carries paths. */
function report(opts = {}) {
  try { return reportNow(opts); } catch { return { lastOk: null, stopped: null, note: null }; }   // never costs the panel its Turn off
}
function reportNow(opts) {
  const none = { lastOk: null, stopped: null, note: null };
  const rec = record(opts);
  if (!rec || state(opts) !== 'on') return none;
  const raw = readNote(opts);
  const j = raw.org === rec.org.id && raw.world === rec.world ? raw : {};
  const lastOk = typeof j.lastOk === 'string' ? j.lastOk : null;
  const stopped = typeof j.stopped === 'string' ? sentence(j.stopped) : null;
  if (!mayBackUp(opts)) {
    // A company here: turning this off could not be turned back on (personal_backup_in_org), so no step is offered.
    if (companyHere(opts)) return { lastOk, stopped: null, note: 'Backups are paused while this computer belongs to a company or family account.' };
    if (stopped) return { lastOk, stopped, note: null, ...(j.noPlan === true ? { noPlan: true } : {}) };
    return wordsUncovered(opts) ? { lastOk, stopped: WORDS_UNCOVERED, note: null } : { lastOk, stopped: null, note: 'Backups are not running on this computer just now.' };
  }
  if (stopped) return { lastOk, stopped, note: null, ...(j.noPlan === true ? { noPlan: true } : {}) };
  // kosmos#7775: the last run's own lines follow whatever else the note says; a stop above outranks them.
  const also = (say) => { const all = [say, ...runSay(j)].filter(Boolean); return all.length ? all.join(' ') : null; };
  if (j.waiting === true) return { lastOk, stopped: null, note: also(WAITING_WEEK) };
  if (!lastOk) return { lastOk, stopped: null, note: also(typeof j.lastTry === 'string' ? 'A backup has not finished yet.' : 'A backup runs soon.') };
  const sk = j.skippedFiles;
  const skippedFiles = sk && Array.isArray(sk.files) && Number.isSafeInteger(sk.count)
    ? { count: sk.count, files: sk.files.filter((x) => x && typeof x.path === 'string' && typeof x.why === 'string').map((x) => ({ path: x.path, why: x.why })) } : null;
  return { lastOk, stopped: null, note: also(null), ...(skippedFiles ? { skippedFiles } : {}) };
}

/** kosmos#7404 slice D: what a files restore needs to know: { state, rec, codeWaiting }. state is state()'s, and
    codeWaiting says its 'needs-key' is a code made here and not yet saved, not a key to bring back. */
function restoreRecord(opts = {}) {
  const rec = record(opts);
  const pk = opts.personalbackupkey || require('./personalbackupkey');
  return { state: state(opts), rec, codeWaiting: !!rec && codeWaitingHere(rec, pk, opts) };
}

/** Whether this computer holds a personal backup's enrollment, from this module's own record only. */
function isOn(opts = {}) { return !!record(opts); }

/* #7404 plan screen (design on #7404, Mona Lisa and Ice Cream Kitty, 11-02). Only once personal backup is on here: the
   preview route is then safe to call again ("the same answer, nothing new made", relay org.rs mac_personal_backup),
   while before it MAKES a membership, so it is never called just to read prices. Its org must be this board's own.
   The status read comes first, so the preview route is called only for a membership Kosmos+ says is this backup's own.
   { ok: true, plans, planGb } (planGb: GB, or null with no plan) or { ok: false, because }. */
const PLANS_UNREAD = 'Kosmos+ could not be reached just now, so the plans cannot be shown. Try again in a minute.';
const PLANS_SAY = { personal_backup_off: 'Personal backup is not available on Kosmos+ yet.' };
// Kosmos+ answered, but not with this backup's plan (another membership, or an older Kosmos+). `final`: the page reads
// again only hourly for it.
const PLANS_UNSAID = 'Kosmos+ did not send the plans for this backup, so they cannot be shown here. Nothing on your account has changed. View account shows your Kosmos+ plan.';   // Mona Lisa m2561
async function plansNow(opts = {}) {
  const rec = record(opts);
  if (!rec) return { ok: false, code: 'not_on', because: 'Personal backup is not on for this computer.' };
  const remote = remoteOf(opts);
  if (!remote || typeof remote.macRequest !== 'function') return { ok: false, because: PLANS_UNREAD };
  const seen = {};
  const gb = await planOf(opts, seen);
  if (seen.notSent) return { ok: false, because: PLANS_UNREAD };   // never asked: remote access busy or not set up
  if (gb === 'malformed') return { ok: false, because: STOP_SAY.find(([f]) => f === 'planUnreadable')[1] + '.' };
  if (gb === 'unread') return { ok: false, because: PLANS_UNREAD };
  if (gb !== null && !Number.isSafeInteger(gb)) return { ok: false, final: true, because: PLANS_UNSAID };
  let r;
  try { r = await remote.macRequest('POST', ROUTE, {}); } catch { return { ok: false, because: PLANS_UNREAD }; }
  if (!r || !r.ok) {
    const c = codeOf(r);
    // Final only for a code known not to clear; any other (a rate limit, a busy relay) is tried again in a minute.
    return c && Object.hasOwn(PLANS_SAY, c) ? { ok: false, final: true, because: PLANS_SAY[c] } : { ok: false, because: PLANS_UNREAD };
  }
  const d = r.data;
  if (!d || !d.org || d.org.id !== rec.org.id) return { ok: false, because: 'Kosmos+ answered about another backup, so the plans cannot be shown here.' };
  const plans = cleanPlans(d.plans);
  if (!plans) return { ok: false, because: 'Kosmos+ sent plans this Kosmos cannot read. Updating Kosmos may fix it.' };
  return { ok: true, plans, planGb: gb };
}

/* #7404 plan screen: open Stripe's page for one size (relay backup_plans.rs checkout). The client names a size, never a
   price. The answer's url is used only when it is Stripe's own hosted checkout over https: this board never sends a
   person to a page Kosmos+ names anywhere else. */
const CHECKOUT_ROUTE = '/v1/mac/personal-backup/checkout';
const CHECKOUT_SAY = {
  personal_backup_off: 'Personal backup is not available on Kosmos+ yet.',
  backup_plan_unknown: 'That plan is not on sale any more. Open personal backup again to see the plans.',
  personal_backup_not_on: 'Personal backup is not on for this account on Kosmos+. Turn it on here first.',
  not_subscribed: 'Backup needs a Kosmos+ subscription first.',
  backup_plan_exists: 'This account already has a backup plan.',
  // #7827: the relay's two conflicts, once it names them (coordinator backup_plans.rs checkout).
  backup_checkout_opening: 'Kosmos+ is opening a payment page for this already. Try again in a moment.',
  backup_checkout_finished: 'The payment page has just finished. If you paid, your plan shows here in a moment.',
  // #7827 item 6: the earlier page could be neither closed nor read (relay checkout Open|Err, a 503): it may be paid.
  backup_checkout_unclosed: 'An earlier payment for this backup may still be going through. If you paid, your plan shows here shortly; if not, try again in a minute.',   // Mona Lisa m2591
};
// An answer that may have come mid-way (a timeout, a 5xx, a line this board cannot read): it claims nothing about payment.
const CHECKOUT_UNSURE = 'Kosmos+ could not finish that just now. If you already paid, your plan shows here shortly; if not, choose your plan again in a minute.';   // Mona Lisa m2596
// A relay that does not name its conflict yet sends a 409 with no code: a sentence true of every conflict.
const CHECKOUT_CONFLICT = 'A payment for this backup is already in progress. If you just paid, your plan shows here shortly; if not, try again in a minute.';   // Mona Lisa m2568
/* Mona Lisa's review (#7404 comment 6593277093): a refusal that may pass says what to do next. Used for every one that
   is not the person's own account (unreached, or a page this Kosmos does not open), so the words are hers verbatim. */
const CHECKOUT_RETRY = 'The payment page could not be opened just now, and nothing was charged. Choose your plan again to try once more.';
function stripeCheckoutUrl(u) {
  let url;
  try { url = new URL(String(u)); } catch { return null; }
  return url.protocol === 'https:' && url.hostname === 'checkout.stripe.com' && !url.username && !url.password && !url.port ? url.href : null;
}
async function checkout(gb, opts = {}) {
  if (!Number.isSafeInteger(gb) || gb <= 0) return { ok: false, code: 'backup_plan_unknown', because: CHECKOUT_SAY.backup_plan_unknown };
  if (!record(opts)) return { ok: false, code: 'not_on', because: 'Personal backup is not on for this computer.' };
  const remote = remoteOf(opts);
  if (!remote || typeof remote.macRequest !== 'function') return { ok: false, because: CHECKOUT_RETRY };
  let r;
  try { r = await remote.macRequest('POST', CHECKOUT_ROUTE, { gb }); } catch { r = null; }
  if (!r || !r.ok) {
    const c = codeOf(r);
    if (c && Object.hasOwn(CHECKOUT_SAY, c)) return { ok: false, code: c, because: CHECKOUT_SAY[c] };   // a wire code like 'constructor' is not a sentence
    // A 409 with no code, from a relay that does not name its conflicts yet: an earlier page being opened, or one just
    // paid (backup_plans.rs Opening and Complete), so CHECKOUT_CONFLICT is written to be true of both.
    // Any other 409 (unnamed, or a code this board has no sentence for) may be a page just paid: never say nothing was charged.
    // The status from either kind of tunnel (item 7): an older one prints no refusal object, only the line.
    const st = statusOf(r);
    if (st === 409) return { ok: false, code: 'backup_checkout_conflict', because: CHECKOUT_CONFLICT };
    // "Nothing was charged" only when that is known: the request never left this computer. Any other refusal with no code
    // claims nothing about payment and the page watches for the plan: a timeout, a 5xx or an unreadable answer may have
    // come mid-way through closing an earlier page that was paid, and even an uncoded 4xx (a lapsed sign-in, a bad body;
    // kosmos-relay backup_plans.rs `checkout` raises those before it looks at the earlier page) can arrive while a page
    // paid in another tab waits for its plan (review 4). Coded refusals keep their own sentences above.
    // Accepted, both the safe side: a tunnel that could not start (setupRun, no notSent) and an uncoded 400 or 401 land on
    // the uncertain sentence and the watch, so a person who was not charged can read "If you already paid".
    if (r && r.notSent) return { ok: false, because: CHECKOUT_RETRY };
    return { ok: false, code: 'backup_checkout_unsure', because: CHECKOUT_UNSURE };
  }
  const url = stripeCheckoutUrl(r.data && r.data.url);
  if (!url) return { ok: false, because: CHECKOUT_RETRY };
  return { ok: true, url };
}
function record(opts) {
  try { const oe = opts.orgenroll || require('./orgenroll'); const rec = oe.readEnrollment(enrollOpts(opts)); return rec && rec.org && rec.world ? rec : null; } catch { return null; }
}

/** A lost join or a pending leave under this root, settled the way orgenroll settles the company's: one refresh. */
/* The age of the oldest pending step (a lost join or leave), or null. Code review 2, warning 3: never a file's mtime,
   because leaveNow rewrites the pending-leave file on every try, so its mtime never aged and a leave Kosmos+ never
   answered was followed up every two minutes forever. A lost join's age is its own `at` (as server.js reads it; an
   unreadable time counts as a day old, so the hourly pass); a pending leave's is when THIS module first saw it,
   kept in its own file and dropped once no leave is pending. */
const LEAVE_SEEN = 'personal-leave-seen';
function pendingAge(opts, now) {
  const oe = opts.orgenroll || require('./orgenroll');
  const r = root(opts);
  let age = null;
  const take = (a) => { age = age === null ? a : Math.max(age, a); };
  try {
    const j = JSON.parse(fs.readFileSync(path.join(r, oe.JOIN_UNKNOWN_FILE), 'utf8'));
    const t = Date.parse((j && j.at) || '');
    take(Number.isFinite(t) && t <= now ? now - t : 24 * HOUR);
  } catch (e) { if (!e || e.code !== 'ENOENT') take(24 * HOUR); }
  const seen = path.join(r, LEAVE_SEEN);
  let leaving = false;
  try { leaving = fs.existsSync(path.join(r, oe.LEAVE_PENDING_FILE)); } catch { /* read as none */ }
  if (leaving) {
    let t = NaN;
    try { t = Number(fs.readFileSync(seen, 'utf8').trim()); } catch { /* first sight */ }
    if (!Number.isFinite(t) || t > now) { t = now; try { fs.writeFileSync(seen, String(now) + '\n', { mode: 0o600 }); } catch { /* unwritten: fast again next pass (accepted) */ } }
    take(now - t);
  } else {
    try { fs.rmSync(seen, { force: true }); } catch { /* harmless */ }
  }
  return age;
}
/* As the company's (code review 1): every two minutes while a step is pending and under a day old, else hourly while a
   record or a pending step is here; nothing at all otherwise. */
const HOUR = 60 * 60 * 1000;
let LAST_REFRESH = 0;
let LAST_SETTLE = 0;
async function followUp(opts = {}) {
  const now = (opts.now || Date.now)();
  // Code review 8, NIT 2: as a pending step, every pass for a day after the marker went down, then hourly.
  const e = readEnrolling(opts);
  if (e) {
    const age = Number.isFinite(e.at) && e.at <= now ? now - e.at : 24 * HOUR;
    if (age < 24 * HOUR || now - LAST_SETTLE >= HOUR) { LAST_SETTLE = now; await settleEnrolling(opts); }
  }
  const age = pendingAge(opts, now);
  const on = isOn(opts);
  if (age === null && !on) return { ok: true, idle: true };
  if (!(age !== null && age < 24 * HOUR) && now - LAST_REFRESH < HOUR) return { ok: true, idle: true };
  LAST_REFRESH = now;
  const oe = opts.orgenroll || require('./orgenroll');
  try { return await oe.refresh(enrollOpts(opts)); } catch { return { ok: false }; }
}
let TIMER = null;
/** Started once by the board: on start, then every two minutes, only while this root holds a record or a pending step. */
function startFollowUp(opts = {}) {
  if (TIMER) return;
  /* Code review 2 NITs: it sends to Kosmos+, so it waits for live execution as orgEnrollRefresh does (#5670), and one
     pass at a time (a slow Kosmos+ must not stack passes every two minutes). */
  let running = false;
  const run = () => {
    if (running) return;
    try { if (!require('./live-execution').liveExecutionAllowed()) return; } catch { return; }
    running = true;
    followUp(opts).catch(() => {}).finally(() => { running = false; });
  };
  setTimeout(run, 5000).unref();
  TIMER = setInterval(run, 2 * 60 * 1000); TIMER.unref();
}

/** Turn a personal backup off on this computer: the membership ends on Kosmos+ (orgenroll's leave, this root). */
async function switchOff(opts = {}) {
  const oe = opts.orgenroll || require('./orgenroll');
  /* Code review 6, warning 2: with a lost join and no record, orgenroll's leave clears locally and sends nothing, which
     would strand a binding the join may have made. Settled first (one refresh); still unsettled, nothing is done. */
  if (!isOn(opts) && joinUnsettled(opts)) {
    const v = await settleEnrolling(opts);
    if (v === 'bound') return { ok: false, pending: true, because: 'Kosmos+ has this computer down for personal backup, but this Kosmos lost its record of it. Turn personal backup on again here (it binds again without a new code), then turn it off.' };
    if (v === 'unknown') return { ok: false, pending: true, because: 'It is not known yet whether this computer was bound. Kosmos asks Kosmos+ again in a few minutes; turn it off after that.' };
    try { await oe.refresh(enrollOpts(opts)); } catch { /* still unsettled below */ }
    if (!isOn(opts) && joinUnsettled(opts)) return { ok: false, pending: true, because: 'It is not known yet whether this computer was bound. Kosmos asks Kosmos+ again in a few minutes; turn it off after that.' };
  }
  let r;
  try { r = await oe.leave(enrollOpts(opts)); } catch { r = null; }
  // Stopped here (left, or a leave pending): the key marker goes too, so turning it on again runs the key step again.
  if (r && (r.ok || r.pending)) { try { fs.rmSync(path.join(root(opts), KEY_READY), { force: true }); } catch { /* best effort */ } forgetNote(opts); }
  if (r && r.ok) return { ok: true };
  if (r && r.pending) return { ok: false, pending: true, because: 'Personal backup has stopped on this computer. Kosmos tells Kosmos+ again until it answers.' };
  // Code review 4, NIT 6: a leave that threw after the record was cleared has stopped it here; do not say "still on".
  if (!isOn(opts)) return { ok: false, pending: true, because: 'Personal backup has stopped on this computer. Kosmos tells Kosmos+ again until it answers.' };
  return { ok: false, because: 'Kosmos+ could not be reached just now. Personal backup is still on; try again in a minute.' };
}

module.exports = { wordsNameRooms, wordsNameSettings, plansNow, checkout /* #7404 plan screen */, ROUTE, INERT_POLICY, root, cleanPreview, preview, switchOn, setUpKey, restore, restoreRecord, state, isOn, mayBackUp, runJob, report, followUp, startFollowUp, switchOff, _TICKETS: TICKETS, _resetFollowUpForTests: () => { LAST_REFRESH = 0; LAST_SETTLE = 0; } };
