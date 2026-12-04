'use strict';

/*
 * kosmos#9837: what a project's members can reach, for `kosmos project show` and the project's page.
 *
 * A person asked in a room for work in an outside tool that no member was connected to. Nobody could take it, and
 * nothing in the room said so, because no member could see what the others reach.
 *
 * What Kosmos knows, and what this module is careful not to claim:
 *   - Kosmos's own connections (GitHub, Vercel, the token services) are stored once for the whole computer. Nothing
 *     records which agent may use which, so they are listed ONCE for the room, not per member.
 *   - "Connected" means a sign-in or a key is stored. Whether the service still accepts it takes a live check, and
 *     the search services bill the person for each one, so nothing here makes one. The words never say "working".
 *   - A sign-in service whose own tool shows no sign-in is NOT known to be unconnected (the tool can keep its sign-in
 *     somewhere else, engine/signedin.js). Those are named apart, as "cannot tell", never as absent.
 *   - Three things differ by member: whether the plugins and connectors the person added in their own Claude or Codex
 *     app reach that agent (engine/pluginreach.js); the plugins and MCP servers that agent's own Claude folder
 *     loads, by name, where Kosmos can read them (`loads`); and which services that agent has itself found working
 *     (engine/connfound.js). A connector added only in the person's claude.ai account is in none of the files
 *     Kosmos reads, so it is not listed, and the words say so.
 *
 * NAMES ONLY. A reach answer carries an account folder, a live connection answer carries who is signed in: none of
 * that is read here, and none of it can leave through what this returns.
 *
 * Every input is handed in, and nothing is written. The one thing read from this computer is what the diagnostics
 * redactor knows (the home folder, the user and computer names), to refuse a name that holds them. Never throws.
 */

const MAX_NAME = 60;
const MAX_FOUND_NAME = 100;   // connfound keeps a service name up to 80; the " (outside Kosmos)" mark must fit after it
const MAX_NAMES = 40;

/* One connection's name as a single safe line: no control characters, no newline, capped. */
function nameOf(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

/*
 * Review 2: what a Claude folder calls a plugin or an MCP server is a key a person typed, and a key can be a path, a
 * URL with a password in it, or a token. Only a plain name is shown: it starts with a letter or a digit and holds
 * nothing but letters, digits, space, dot, underscore, hyphen, plus and @ (a plugin id is name@marketplace), up to
 * MAX_NAME. Anything else is counted, never shown. `{ names, more }`: the names in order, at most MAX_NAMES, and how
 * many entries are not shown (not a plain name, or past the cap).
 *
 * Review 3: a token can be made of those characters alone (`ghp_...`, `AKIA...`), and so can an email address. The bar
 * this codebase already sets for a name shown to every agent is engine/connfound.js's: a name the diagnostics redactor
 * would change is refused. The same test runs here, and a redactor that cannot be built shows no name at all.
 */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._@+-]*$/;
let REDACTOR;   // undefined: not built yet; null: it could not be built
function looksPrivate(name, redactor) {
  let r = redactor;
  if (r === undefined) {
    if (REDACTOR === undefined) { try { REDACTOR = require('./diagredact').makeRedactor(); } catch { REDACTOR = null; } }
    r = REDACTOR;
  }
  if (!r || typeof r.redactText !== 'function') return true;
  try { return r.redactText(name) !== name; } catch { return true; }
}
function plainNames(list, redactor) {
  const seen = new Set(); const names = []; let more = 0;
  for (const v of (Array.isArray(list) ? list : [])) {
    const n = typeof v === 'string' ? v.trim() : '';
    if (!n || n.length > MAX_NAME || !PLAIN_NAME.test(n) || looksPrivate(n, redactor)) { more += 1; continue; }
    const k = n.toLowerCase();
    if (seen.has(k)) { if (!names.includes(n)) more += 1; continue; }   // a second spelling of one name is one more, an exact repeat is not
    seen.add(k); names.push(n);
  }
  names.sort((a, b) => a.localeCompare(b));
  if (names.length > MAX_NAMES) { more += names.length - MAX_NAMES; names.length = MAX_NAMES; }
  return { names, more };
}

function uniq(list) {
  const seen = new Set(); const out = [];
  for (const n of list) {
    const k = n.toLowerCase();
    if (!n || seen.has(k)) continue;
    seen.add(k); out.push(n);
    if (out.length >= MAX_NAMES) break;
  }
  return out;
}

/* The connections of this computer, in two lists of names: `connected` (the rows whose `held` is exactly true) and
   `unsure` (held null: only asking the service could say, so it is neither connected nor absent). null when the
   list could not be read. */
function computerConnections(heldRows) {
  if (!Array.isArray(heldRows)) return null;
  return {
    connected: uniq(heldRows.filter((r) => r && r.held === true).map((r) => nameOf(r.name))),
    unsure: uniq(heldRows.filter((r) => r && r.held === null).map((r) => nameOf(r.name))),
  };
}

/*
 * Whether the person's own app plugins and connectors reach an agent, as one of five words:
 *   'yes'      they reach it
 *   'no'       they do not; `why` is 'account' (it runs on a separate account) or 'codex' (Codex keeps them out)
 *   'same'     nothing the person's app has is missing for it (a separate account that has them all, or a Codex
 *              agent when the person's Codex app has none: the reach does not say which, so the words do not either)
 *   'na'       another AI, which never loads them
 *   'unknown'  not known (the reach could not be read, or none was handed in)
 * Only the answer and the fixed reason are read from `reach`; its folder and its list of plugin ids are not.
 */
function pluginsWord(reach) {
  if (!reach || typeof reach !== 'object') return { plugins: 'unknown' };
  if (reach.reaches === true) return { plugins: 'yes' };
  if (reach.reaches === false) {
    if (reach.reason === 'separate-account-folder') return { plugins: 'no', why: 'account' };
    if (reach.reason === 'codex-isolated-runtime') return { plugins: 'no', why: 'codex' };
    return { plugins: 'unknown' };
  }
  if (reach.reason === 'not-applicable') return { plugins: 'na' };
  if (reach.reason === 'no-evidence') return { plugins: 'same' };
  return { plugins: 'unknown' };
}

/* The services one member has itself recorded as working: it recorded at least one action on the service, and every
   action it recorded there works (one that it found not working since takes the service off its list). What other
   members found does not count for it. A service outside Kosmos says so, so Kosmos's own GitHub and a GitHub plugin
   stay two names. `found` is engine/connfound.js list(). */
function foundBy(sessionName, found) {
  if (typeof sessionName !== 'string' || !sessionName || !Array.isArray(found)) return [];
  return uniq(found
    .filter((s) => {
      const mine = s && Array.isArray(s.actions) ? s.actions.filter((a) => a && a.by === sessionName) : [];
      return mine.length > 0 && mine.every((a) => a.outcome === 'works');
    })
    .map((s) => { const n = foundName(s.name); return n && s.kind !== 'kosmos' ? n + ' (outside Kosmos)' : n; }));
}
/* A found service's name: one safe line, with room left for the " (outside Kosmos)" mark after the longest name
   connfound keeps (review 2: the 60-character cap cut the mark, and a cut mark read as Kosmos's own service). */
function foundName(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_FOUND_NAME);
}

/* The names a member's own Claude folder loads (reach.loads, set by the board's memberPluginReach), or null when
   Kosmos cannot read them (another AI, Codex, an unreadable folder). Plain names only (plainNames). */
function loadsOf(reach) {
  if (!reach || typeof reach !== 'object' || !Array.isArray(reach.loads)) return null;
  return plainNames(reach.loads).names;
}

/* One member's part of the list. `loadsMore` counts what its folder loads that is not shown (not a plain name, or
   past the cap), so a member is never read as lacking a tool only because its name could not be shown. */
function memberConnections(sessionName, reach, found) {
  const loads = reach && typeof reach === 'object' && Array.isArray(reach.loads) ? plainNames(reach.loads) : null;
  return { ...pluginsWord(reach), ...(loads ? { loads: loads.names, ...(loads.more ? { loadsMore: loads.more } : {}) } : {}), found: foundBy(sessionName, found) };
}

const PLUGIN_WORDS = {
  yes: () => 'the plugins and connectors the person added in their own Claude or Codex app reach it',
  no: (m) => 'the person\'s own app plugins and connectors do NOT reach it'
    + (m.why === 'codex' ? ' (Codex keeps them out)' : m.why === 'account' ? ' (it runs on a separate account)' : ''),
  same: () => 'nothing the person\'s own app has is missing for it',
  na: () => 'it runs on another AI, which does not load the person\'s Claude or Codex plugins',
  unknown: () => 'whether the person\'s own app plugins reach it is not known',
};

/*
 * The lines `kosmos project show` prints, on both command lines. `project` is the overview payload's project. An
 * older board sends no `connections`, and then this prints nothing.
 */
function renderLines(project) {
  const p = project && typeof project === 'object' ? project : null;
  const c = p && p.connections && typeof p.connections === 'object' ? p.connections : null;
  if (!c) return [];
  const out = [];
  const computer = Array.isArray(c.computer) ? uniq(c.computer.map(nameOf)) : null;
  const unsure = Array.isArray(c.unsure) ? uniq(c.unsure.map(nameOf)) : [];
  out.push('Connections (names only; "connected" means a sign-in or key is stored, not that Kosmos checked it still works):');
  out.push('  On this computer, for every member: '
    + (computer === null ? 'Kosmos could not read them just now' : computer.length ? computer.join(', ') : 'none connected')
    + (computer !== null && unsure.length ? '; Kosmos cannot tell without asking the service: ' + unsure.join(', ') : ''));
  const members = Array.isArray(p.members) ? p.members : [];
  for (const m of members) {
    const mc = m && m.connections && typeof m.connections === 'object' ? m.connections : null;
    if (!mc) continue;
    const word = (Object.prototype.hasOwnProperty.call(PLUGIN_WORDS, mc.plugins) ? PLUGIN_WORDS[mc.plugins] : PLUGIN_WORDS.unknown)(mc);
    const loads = Array.isArray(mc.loads) ? plainNames(mc.loads).names : null;
    const more = loads !== null && Number.isSafeInteger(mc.loadsMore) && mc.loadsMore > 0 ? mc.loadsMore : 0;
    const found = Array.isArray(mc.found) ? uniq(mc.found.map(foundName)) : [];
    out.push('  ' + nameOf(String(m.name || '')) + ': ' + word
      + (loads === null ? '' : (loads.length ? '; its Claude folder loads: ' + loads.join(', ') + (more ? ', and ' + more + ' more Kosmos does not name here' : '')
        : more ? '; its Claude folder loads ' + more + ' that Kosmos does not name here' : '; its Claude folder loads no plugin or MCP server'))
      + (found.length ? '; it has found working: ' + found.join(', ') : ''));
  }
  out.push('  Not listed: a connector added only in the person\'s claude.ai account (Kosmos cannot read those). If the tool a');
  out.push('  request needs is named for no member, ask in the room who has it before saying nobody does. Kosmos\'s own');
  out.push('  connections are added under Settings, Connections; a plugin or connector, in the person\'s own Claude or Codex app.');
  return out;
}

module.exports = { computerConnections, pluginsWord, foundBy, loadsOf, plainNames, memberConnections, renderLines, nameOf, MAX_NAME, MAX_NAMES };
