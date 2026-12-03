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
 *   - Two things differ by member: whether the plugins and connectors the person added in their own Claude or Codex
 *     app reach that agent (engine/pluginreach.js), and which services that agent has itself found working
 *     (engine/connfound.js).
 *
 * NAMES ONLY. A reach answer carries an account folder and plugin ids, a live connection answer carries who is
 * signed in: none of that is read here, and none of it can leave through what this returns.
 *
 * Pure: every input is handed in. Never throws.
 */

const MAX_NAME = 60;
const MAX_NAMES = 40;

/* One connection's name as a single safe line: no control characters, no newline, capped. */
function nameOf(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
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

/* The connections stored on this computer: the names of the rows whose `held` is exactly true. A row that only a
   live check could answer (held null) is not listed: it is not known to be connected. */
function computerConnections(heldRows) {
  if (!Array.isArray(heldRows)) return null;
  return uniq(heldRows.filter((r) => r && r.held === true).map((r) => nameOf(r.name)));
}

/*
 * Whether the person's own app plugins and connectors reach an agent, as one of five words:
 *   'yes'      they reach it
 *   'no'       they do not; `why` is 'account' (its own Claude account) or 'codex' (Codex keeps them out)
 *   'same'     it is on its own account, and nothing the person's app has is missing for it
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

/* The services one member has itself recorded as working (its newest finding for at least one action is 'works',
   and it was this member that found it). `found` is engine/connfound.js list(). */
function foundBy(sessionName, found) {
  if (typeof sessionName !== 'string' || !sessionName || !Array.isArray(found)) return [];
  return uniq(found
    .filter((s) => s && Array.isArray(s.actions) && s.actions.some((a) => a && a.outcome === 'works' && a.by === sessionName))
    .map((s) => nameOf(s.name)));
}

/* One member's part of the list. */
function memberConnections(sessionName, reach, found) {
  return { ...pluginsWord(reach), found: foundBy(sessionName, found) };
}

const PLUGIN_WORDS = {
  yes: () => 'the plugins and connectors the person added in their own Claude or Codex app reach it',
  no: (m) => 'the person\'s own app plugins and connectors do NOT reach it'
    + (m.why === 'codex' ? ' (Codex keeps them out)' : m.why === 'account' ? ' (it runs on its own Claude account)' : ''),
  same: () => 'it runs on its own Claude account, and nothing the person\'s own app has is missing for it',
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
  out.push('Connections (names only; "connected" means a sign-in or key is stored, not that Kosmos checked it still works):');
  out.push('  On this computer, for every member: '
    + (computer === null ? 'Kosmos could not read them just now' : computer.length ? computer.join(', ') : 'none connected'));
  const members = Array.isArray(p.members) ? p.members : [];
  for (const m of members) {
    const mc = m && m.connections && typeof m.connections === 'object' ? m.connections : null;
    if (!mc) continue;
    const word = (PLUGIN_WORDS[mc.plugins] || PLUGIN_WORDS.unknown)(mc);
    const found = Array.isArray(mc.found) ? uniq(mc.found.map(nameOf)) : [];
    out.push('  ' + nameOf(String(m.name || '')) + ': ' + word + (found.length ? '; it has found working: ' + found.join(', ') : ''));
  }
  out.push('  A request that needs a tool nobody here reaches: say so in the room, and that it is added under Settings, Connections.');
  return out;
}

module.exports = { computerConnections, pluginsWord, foundBy, memberConnections, renderLines, nameOf, MAX_NAME, MAX_NAMES };
