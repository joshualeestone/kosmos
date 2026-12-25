'use strict';
/*
 * kosmos#11838: a project's quiet windows. A builder who announces that nothing should change a shared site for a while
 * (a cut, a promote, a deploy) sets one here, and a merge or push helper asks the board before it acts
 * (`kosmos project quiet <id> --check <site>`), instead of the window living only in a room message.
 *
 * A window is { site, from, until, by, owner, because } on the project record's `quietWindows` array, times as ISO
 * strings. `by` is the name people read (an agent's display name); `owner` is what ownership is compared on (the agent's
 * session name, which a display rename does not change), and is never listed.
 * `site` is a name the project agrees on (staging, kosmos-relay, main). One window per site. A window ends no later than
 * MAX_HOURS after it is set, so a forgotten one clears itself; a window past its end is never listed and is dropped on
 * the next quiet-window write. The helpers here are pure: the caller reads and writes the project (projects.mutate).
 */

const SITE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const BECAUSE_MAX = 200;
const MAX_HOURS = 24;

/* The site as stored (lower case, so Staging and staging are one site), or null when it is not one: 1 to 40 of
   letters, digits, dot, underscore and dash, starting with a letter or digit (so a mistyped option is never a site). */
function siteOf(raw) {
  return typeof raw === 'string' && SITE_RE.test(raw) ? raw.toLowerCase() : null;
}
/* Characters a reason may not hold: control characters (terminal escapes included), the Unicode line breaks, and the
   invisible ones that reorder or hide text (bidi marks, overrides and isolates, zero-width characters). */
const UNPRINTABLE_RE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]|\udb40[\udc00-\udc7f]/;
const UNPRINTABLE_ALL = new RegExp(UNPRINTABLE_RE.source, 'g');

/* The end of a window asked for at `now` (a Date), as a Date, or an Error naming what is wrong. Two forms: a length
   from now ("90m", "3h") or an ISO time with a zone ("2026-12-24T23:00Z", "...+01:00"). A time without a zone is
   refused: the board and the caller may sit in different zones, and a guess would move the window by hours. */
function untilOf(raw, now) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return new Error('say when the window ends: a length such as 90m or 3h, or a time such as 2026-12-24T23:00Z');
  let at = null;
  const len = /^(\d{1,4})([mh])$/.exec(s);
  if (len) {
    const n = Number(len[1]);
    if (n < 1) return new Error('a quiet window lasts at least one minute');
    at = new Date(now.getTime() + n * (len[2] === 'h' ? 3600000 : 60000));
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) {
    at = new Date(s);
    // Date rolls an impossible day or hour over (February 30 to March 2, 24:00 to the next day): the fields typed must
    // be the fields of a real time, read back before the zone is applied.
    const [y, mo, d, h, mi] = s.match(/\d+/g).slice(0, 5).map(Number);
    const typed = new Date(Date.UTC(y, mo - 1, d, h, mi));
    const real = typed.getUTCFullYear() === y && typed.getUTCMonth() === mo - 1 && typed.getUTCDate() === d
      && typed.getUTCHours() === h && typed.getUTCMinutes() === mi;
    if (!real || Number.isNaN(at.getTime())) return new Error('that end time is not a real time: ' + s);
  } else {
    return new Error('read the end as a length (90m, 3h) or a time with its zone (2026-12-24T23:00Z), not: ' + s.slice(0, 40).replace(/[^\x20-\x7e]/g, '?').replace(/"/g, "'"));
  }
  if (at.getTime() <= now.getTime()) return new Error('that end time has already passed');
  if (at.getTime() - now.getTime() > MAX_HOURS * 3600000) {
    return new Error('a quiet window lasts at most ' + MAX_HOURS + ' hours; set another when it ends');
  }
  return at;
}

/* The stored entries on `project` still open at `now` (owner included), oldest first. A malformed entry (a hand-edited
   file) is left out, so the next write drops it. */
function openEntries(project, now) {
  const list = project && Array.isArray(project.quietWindows) ? project.quietWindows : [];
  const t = now.getTime();
  return list.filter((w) => w && typeof w === 'object' && siteOf(w.site) && typeof w.until === 'string' && Date.parse(w.until) > t)
    .map((w) => {
      const by = typeof w.by === 'string' && w.by ? w.by : 'Someone';
      return { site: siteOf(w.site), from: String(w.from || ''), until: w.until, by,
        owner: typeof w.owner === 'string' && w.owner ? w.owner : by, because: typeof w.because === 'string' ? w.because : '' };
    })
    .sort((a, b) => (Date.parse(a.from) || 0) - (Date.parse(b.from) || 0));
}

/* What a reader is shown of a window: everything but `owner`. */
const shown = (w) => ({ site: w.site, from: w.from, until: w.until, by: w.by, because: w.because });

/* The windows on `project` still open at `now`, oldest first, as a reader is shown them; only the one for `site` when a
   site is given. A malformed entry is never listed. */
function openWindows(project, now, site) {
  const want = site === undefined || site === null ? null : siteOf(site);
  return openEntries(project, now).filter((w) => want === null || w.site === want).map(shown);
}

function refused(message, status) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/* Set a window on `project` (a copy the caller writes back). `by` is the caller's shown name and `owner` what it is
   compared on (defaults to `by`). The same owner setting a site again moves its end and reason; another owner's open
   window on that site is refused, named, with status 409 (the screen too: it ends the window, then sets its own). Returns { project, window } (the window as shown). Throws with
   status 400 on a bad site, end or reason. */
function setWindow(project, { site, until, because, by, owner }, now) {
  const s = siteOf(site);
  if (!s) throw refused('a site is 1 to 40 letters, digits, dots, underscores or dashes (staging, kosmos-relay, main)', 400);
  const end = untilOf(until, now);
  if (end instanceof Error) throw refused(end.message, 400);
  if (because !== undefined && because !== null && typeof because !== 'string') throw refused('the reason is text', 400);
  const why = typeof because === 'string' ? because.trim() : '';
  const whyLen = Array.from(why).length;   // kosmos#11843: characters (code points), as both CLIs count them
  if (whyLen > BECAUSE_MAX) throw refused('the reason is ' + whyLen + ' characters; up to ' + BECAUSE_MAX, 400);
  if (UNPRINTABLE_RE.test(why)) throw refused('the reason is one line of printable text', 400);
  // Square brackets are kept as round ones (every Kosmos marker starts with `[`, and a reason or a name is printed in
  // lines agents read as Kosmos's own: --check, this refusal), and double quotes as single ones (the reason is quoted
  // there, and the Mac CLI reads a refusal's text up to its first double quote).
  const plain = (x) => x.replace(UNPRINTABLE_ALL, '').replace(/\[/g, '(').replace(/\]/g, ')').replace(/"/g, "'");
  const who = plain(typeof by === 'string' && by.trim() ? by.trim() : 'Someone');
  const ownerKey = typeof owner === 'string' && owner.trim() ? owner.trim() : who;
  const open = openEntries(project, now);
  const held = open.find((w) => w.site === s);
  if (held && held.owner !== ownerKey) {
    throw refused(held.by + ' already holds a quiet window on ' + s + ' until ' + held.until
      + (held.because ? ' (' + held.because + ')' : '') + '; only they can change it, and it ends by itself then', 409);
  }
  const entry = { site: s, from: held ? held.from : now.toISOString(), until: end.toISOString(), by: who, owner: ownerKey, because: plain(why) };
  const next = { ...project, quietWindows: [...open.filter((w) => w.site !== s), entry] };
  return { project: next, window: shown(entry) };
}

/* End the open window on `site` early. Only its owner (`owner`, defaulting to `by`), or the screen (viaScreen), may;
   anyone else gets 403 naming who set it. No open window there is a 404. Returns { project, window } with the window as
   it was (as shown). */
function endWindow(project, { site, by, owner, viaScreen }, now) {
  const s = siteOf(site);
  if (!s) throw refused('a site is 1 to 40 letters, digits, dots, underscores or dashes (staging, kosmos-relay, main)', 400);
  const open = openEntries(project, now);
  const held = open.find((w) => w.site === s);
  if (!held) throw refused('there is no open quiet window on ' + s, 404);
  const who = typeof by === 'string' && by.trim() ? by.trim() : 'Someone';
  const ownerKey = typeof owner === 'string' && owner.trim() ? owner.trim() : who;
  if (viaScreen !== true && held.owner !== ownerKey) {
    throw refused(held.by + ' set the quiet window on ' + s + '; only they can end it early (it ends by itself at ' + held.until + ')', 403);
  }
  return { project: { ...project, quietWindows: open.filter((w) => w.site !== s) }, window: shown(held) };
}

module.exports = { SITE_RE, BECAUSE_MAX, MAX_HOURS, siteOf, untilOf, openWindows, setWindow, endWindow };
