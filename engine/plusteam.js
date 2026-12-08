'use strict';
/* kosmos#10414: which prebuilt teams come with Kosmos+, and whether this computer may add one.

   The line (Splinter's call on the card, Josh can move it in a sentence): a team the catalogue gives a `workflow`
   comes with Kosmos+; every other team is free. It reads the RAW catalogue team, not teamseed's checked copy, so a
   workflow block the board cannot read still locks its team rather than letting it through as free.

   Who has Kosmos+ is the board's one existing answer, remote.kosmosPlus() (the account's cached coordinator standing
   is exactly "good"), the same check that locks sharing a project with your other computers. No new way to know it,
   and no payment code.

   The lock is read where a team is MADE (POST /api/teams/seeded/<key>/specs, server.js), before any member is built
   or any file written, and only there and on the team's detail read: a team already made is never read against it,
   so someone who stops subscribing keeps every team they made. */

const NOT_PLUS = 'This team comes with Kosmos+. The other teams here are free to add.';
const SIGNED_OUT = 'This team comes with Kosmos+. To add it, sign in to Kosmos+ in Kosmos Settings on your computer, under Kosmos+.';
const CANNOT_TELL = 'Kosmos could not check your Kosmos+ membership, so this team cannot be added right now. Check that Kosmos+ is on in Kosmos Settings on your computer, under Kosmos+, then try again.';

/** True when the catalogue team comes with Kosmos+: it carries a workflow block, read or not. */
function requires(team) {
  return !!team && typeof team === 'object' && team.workflow !== undefined && team.workflow !== null;
}

/**
 * Whether this computer has Kosmos+ now. Never throws, and never answers yes on doubt.
 * @param {{remote?:object}} [deps] tests hand in a stand-in for engine/remote.js
 * @returns {{have:true}|{have:false, reason:('signed-out'|'cannot-tell'|'not-plus'), because:string}}
 */
function access(deps) {
  const remote = (deps && deps.remote) || require('./remote');
  let enrolled = false;
  try { enrolled = remote.enrolled() === true; } catch { enrolled = false; }
  if (!enrolled) return { have: false, reason: 'signed-out', because: SIGNED_OUT };
  let plus = false;
  try { plus = remote.kosmosPlus() === true; } catch { plus = false; }
  if (plus) return { have: true };
  let standing = '';
  try { const s = remote.read(); standing = s && s.ok === true && typeof s.standing === 'string' ? s.standing : ''; } catch { standing = ''; }
  if (!standing) {
    // Never read yet: ask the coordinator now, so the person's next try can tell. Not awaited, never throws.
    try { Promise.resolve(remote.refreshStandingIfStale({ ttlMs: 0 })).catch(() => {}); } catch { /* best-effort */ }
    return { have: false, reason: 'cannot-tell', because: CANNOT_TELL };
  }
  return { have: false, reason: 'not-plus', because: NOT_PLUS };
}

/**
 * For one prebuilt team: null when it is free (or there is no such team, which the caller refuses on its own),
 * else { required: true } plus access(). A catalogue read that throws is THROWN, never read as free: the caller
 * answers it as an unreadable catalogue (503), so the lock never rests on a later step refusing too.
 * The sentences name the computer's Kosmos Settings, because the iPhone app shows them too.
 * @param {string} key
 * @param {{team:function(string):object}} cat the catalogue teamseed reads (teamseed.catalogue())
 * @param {{remote?:object}} [deps]
 */
function forTeam(key, cat, deps) {
  const k = String(key || '');
  const team = cat && typeof cat.team === 'function' ? cat.team(k) : null;
  if (team) return requires(team) ? { required: true, ...access(deps) } : null;
  /* kosmos#10432: a module (the marketplace's single agent) is locked by the same rule, read from the RAW catalogue
     list (cat.modules().find would skip a malformed one; this reads what the catalogue published) and worded for an
     agent added on its own. A key that is a team's is the team's (teamseed reads it the same way). */
  const raw = cat && typeof cat.rawModule === 'function' ? cat.rawModule(k) : null;
  if (!requires(raw)) return null;
  const a = access(deps);
  return { required: true, ...a, ...(a.because ? { because: forModule(a.because) } : {}) };
}

/** The lock's sentences, worded for a module. */
function forModule(t) {
  return t.split('The other teams here are free to add.').join('Many other modules and teams here are free to add.')
    .split('This team').join('This module').split('this team').join('this module');
}

module.exports = { requires, access, forTeam, forModule, NOT_PLUS, SIGNED_OUT, CANNOT_TELL };
