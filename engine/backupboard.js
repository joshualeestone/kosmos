'use strict';
/**
 * kosmos#10517 slice 1: the board's rooms and direct messages in a backup, and back on another computer.
 *
 * A backup took every agent's folder, the projects and the transcripts, and none of the board's data root, because that
 * root also holds its keys. So a restore brought the agents' work back with no rooms and no direct messages. This
 * module names the files of the data root that ARE the person's rooms and direct messages, by an ALLOWLIST: a file
 * added to the data root later is left out until it is named here, so a new secret can never ride along. (Rejected:
 * the whole root minus a list of secrets, which takes any secret nobody remembered to list. Design: #10517 comment
 * 7526444008.)
 *
 *   rootFor(dataRoot)            the backup root `board`: { name, path, optional, only, cut? } naming each allowed
 *                                file that is a plain file (never a link), or null when there is none; `cut` when
 *                                more were there than one backup takes
 *   allowed(rel)                 whether a '/'-separated path inside the root is one of them; the restore asks it of
 *                                every file again, because a snapshot's paths are chosen by whoever made it
 *   wordsName(backsUp)           whether accepted backup words name the rooms. The coordinator takes an upload only
 *                                under the exact words the person accepted, and they name what is sent, so the rooms
 *                                are sent only once the words say so (review 1)
 *   writeOrigin(dataRoot, dir)   records where this computer's projects folder is, in ORIGIN, so a restore can point
 *                                each room at its own restored folder exactly (review 1: matching by name alone could
 *                                hand one room another's folder)
 *   repointProjects(text, o)     projects.json with each room's folder pointed at its restored copy
 *
 * Slice 2: the person's settings and "About you" (SETTINGS_FILES, SETTINGS_FOLDERS), under their own words line
 * (wordsNameSettings). Not here: agent profiles (each names its folder and accounts on this computer). Never here: keys,
 * sign-ins, pairing, board.token, agent permissions (an old copy must not bring back one taken away), the community
 * switch (a restored "on" would post from a computer not signed in), the marketplace switch (it says how New Agent opens on this
 * computer, so a restored board starts at the default, on since kosmos#11111, and the person turns it off again there), the backup's own state, this
 * computer's own state (onboarding flags, keep-awake, updates), shared rooms' links (bound to this account and computer).
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT_NAME = 'board';
/* Each is the person's content, read in #10517 for a secret inside it (none holds one; projects.json holds each room's
   folder, a path of this computer, which repointProjects rewrites on restore). */
const FILES = Object.freeze([
  'projects.json',        // every room: its record, members and tasks (engine/projects.js)
  'messages.jsonl',       // every room post, reaction and agent-to-agent message (engine/messages.js LOG)
  'messages.ids.jsonl',   // the ids already used, so a restored board never reuses one
  'room-seen.json',       // which room posts the person has read
  'dm-seen.json',         // which direct messages the person has read
  'roomarchive.json',     // which stretch of each room the person archived (engine/roomarchive.js)
  'backup-origin.json',   // ORIGIN: where the projects folder was, written for the restore (writeOrigin)
]);
const ORIGIN = 'backup-origin.json';
/* The room logs, scanned a block of whole lines at a time when they outgrow the snapshot's whole-file scan (they are
   never rotated). Only these: each line is one JSON record with no raw newline, so nothing a scan looks for spans two
   blocks. A file a person posted (attachments/) is not one of them, whatever its name (review 2). A path, or a folder
   ending in '/'. */
const LINE_BLOCKS = Object.freeze(['messages.jsonl', 'messages.ids.jsonl', 'task-chats/']);
/* Whether a path belongs to no room (review 3): the direct messages with agents, and (slice 2) the person's settings.
   These alone come back when a backup holds no list of rooms, since a room's posts with no room to show them in are
   not a restore. */
function directOnly(rel) {
  return rel === 'dm-seen.json' || rel.startsWith('attachments/agent/') || /^chats\/direct\.\./.test(rel) || isSettings(rel);
}
/* Where a room whose folder did not come back is pointed: a folder in the new Kosmos's projects folder that a restore
   never makes, so the board shows the room as missing its folder. Never its old path: a restore onto the SAME computer
   would otherwise have the restored room work in the original Kosmos's live folder (review 1). */
const NOT_RESTORED = '.not-restored';
const FOLDERS = Object.freeze([
  'chats',                // the person's thread with each agent, and per-room ones (engine/chat.js DIR)
  'task-chats',           // each task's conversation
  'task-seen',            // which task messages the person has read
  'attachments/project',  // files posted in rooms
  'attachments/agent',    // files sent in direct messages
]);
/* kosmos#10517 slice 2: the person's settings. Each file was checked for secrets: Kosmos stores none in them, and
   you.json and policy.json hold text the person typed, which the snapshot scans like any file. settings.json is
   stored and restored with SETTINGS_KEYS only. Each is put back only into a Kosmos that does not have it yet. Considered and kept: limits.json
   with the brake off comes back off, the person's own choice; restored agents stay stopped until they are turned on.
   Left out (review 1): instruction-adds.json, which is not a setting: it holds proposals one agent wrote for another
   and an Undo copy of an agent's earlier instructions, keyed by agent name, so a new agent of the same name would
   inherit them (instructionadds.forget exists to stop exactly that). */
const SETTINGS_FILES = Object.freeze([
  'settings.json',          // time zone, text size, hand-off, the waiting badge and similar (engine/store.js settingsPath)
  'you.json',               // "About you": the person's answers (engine/you.js)
  'agent-stars.json',       // starred agents (engine/stars.js)
  'agent-notify.json',      // agents whose notifications are muted (engine/agentnotify.js, kosmos#11485)
  'agent-language.json',    // the language agents write in (engine/personlanguage.js)
  'styles.json',            // the chosen style (engine/styles.js)
  'policy.json',            // AI policies (engine/policy.js)
  'limits.json',            // usage limits (engine/limits.js)
]);
const SETTINGS_FOLDERS = Object.freeze(['you-avatar']);   // the person's picture (engine/you.js AVATAR_DIR)
/* settings.json is stored with only these keys (backuptick's keepKeys; the rest never leaves this computer), and
   restore takes only these again (review 2: an allowlist, so a key added later for this computer's own state never
   rides along): the person's choices POST /api/settings takes. Not showDiagnostics, which server.js keeps
   as this computer's, nor tasksTabShown(At), the onboarding flag engine/tasks.js writes, nor updatedAt. */
const SETTINGS_KEYS = Object.freeze(['timezone', 'autohandoff', 'setupAssistant', 'waitingBadge', 'yourDay', 'textSize']);
function isSettings(rel) {
  return SETTINGS_FILES.includes(rel) || SETTINGS_FOLDERS.some((f) => rel.startsWith(f + '/') && rel.length > f.length + 1);
}
// Bounds on the walk: a data root is the person's, and a folder of millions of files must not stall the hourly backup.
const MAX_FILES = 200000;
const MAX_DEPTH = 12;

function allowed(rel) {
  if (typeof rel !== 'string' || !rel || rel.startsWith('/') || rel.includes('\\')) return false;
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return false;
  if (FILES.includes(rel)) return true;
  if (isSettings(rel)) return true;
  return FOLDERS.some((f) => rel.startsWith(f + '/') && rel.length > f.length + 1);
}

/* Plain files only: a link is never followed (it could name anything on the computer), and a folder that is a link is
   not walked. */
function walk(dir, rel, depth, out) {
  if (depth > MAX_DEPTH) return;
  if (out.length >= MAX_FILES) { out.cut = true; return; }
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of names) {
    if (out.length >= MAX_FILES) { out.cut = true; return; }
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) walk(path.join(dir, e.name), r, depth + 1, out);
    else if (e.isFile() && allowed(r)) out.push(r);
  }
}

/* groups: { rooms, settings }, which of the two the accepted words name (slice 1 took rooms only, its default). */
function rootFor(dataRoot, groups = { rooms: true, settings: false }) {
  if (typeof dataRoot !== 'string' || !path.isAbsolute(dataRoot)) return null;
  const g = groups && typeof groups === 'object' ? groups : {};
  let real;
  // The snapshot requires an `only` root's path to be its plain real path.
  try { real = fs.realpathSync(dataRoot); } catch { return null; }
  const only = [];
  const files = [...(g.rooms === true ? FILES : []), ...(g.settings === true ? SETTINGS_FILES : [])];
  const folders = [...(g.rooms === true ? FOLDERS : []), ...(g.settings === true ? SETTINGS_FOLDERS : [])];
  for (const f of files) {
    try { if (fs.lstatSync(path.join(real, f)).isFile()) only.push(f); } catch { /* not there */ }
  }
  for (const f of folders) {
    const p = path.join(real, ...f.split('/'));
    let st;
    try { st = fs.lstatSync(p); } catch { continue; }
    // The parent too (attachments/): a link there would take the walk outside the data root.
    let parentOk = true;
    if (f.includes('/')) { try { parentOk = fs.lstatSync(path.dirname(p)).isDirectory(); } catch { parentOk = false; } }
    if (st.isDirectory() && parentOk) walk(p, f, 1, only);
  }
  if (!only.length) return null;
  return Object.assign({ name: ROOT_NAME, path: real, optional: true, only: [...only].sort() }, only.cut ? { cut: true } : {});
}

/* The words must name the rooms as something SENT: this match cannot tell "your rooms" from "not your rooms", so a
   change to the words is read for that by a person (Splinter's ruling, 12-08), not by this. */
function wordsName(backsUp) {
  return Array.isArray(backsUp) && backsUp.some((l) => typeof l === 'string' && /\brooms?\b/i.test(l));
}
/* Slice 2, the same rule for the settings line ("your Kosmos settings, ..."). */
function wordsNameSettings(backsUp) {
  return Array.isArray(backsUp) && backsUp.some((l) => typeof l === 'string' && /\bsettings\b/i.test(l));
}

/* ORIGIN, rewritten only when it changes (the hourly backup must not touch the data root for nothing). The projects
   folder as Kosmos records it and as the disk spells it: a room's folder is recorded either way. Never throws. */
function writeOrigin(dataRoot, projectsDir) {
  try {
    if (typeof projectsDir !== 'string' || !path.isAbsolute(projectsDir)) return;
    let real = projectsDir;
    try { real = fs.realpathSync.native(projectsDir); } catch { /* as given */ }
    const text = JSON.stringify({ projectsDir, projectsReal: real });
    const file = path.join(dataRoot, ORIGIN);
    let was = null;
    try { was = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
    if (was === text) return;
    require('./store').saveFlushed(file, text);   // flushed temp, then rename (engine/rawwrites-8718.test.js)
  } catch { /* the restore then points rooms at their restored copies only when they were kept elsewhere */ }
}

/* Inside, by path parts (a recorded folder may use either separator: it came from another computer). */
function under(folder, root) {
  if (typeof folder !== 'string' || typeof root !== 'string' || !root) return null;
  const f = folder.split(/[\\/]+/).filter(Boolean), r = root.split(/[\\/]+/).filter(Boolean);
  if (f.length <= r.length || r.some((x, i) => x !== f[i])) return null;
  const rest = f.slice(r.length);
  return rest.some((x) => x === '.' || x === '..') ? null : rest;
}

/* projects.json as restored, each room's folder pointed at its restored copy (review 1: exact, never by name alone):
   - under the old projects folder (ORIGIN): the same place under the new projects folder;
   - anything else, and a folder a room earlier in the list already has: NOT_RESTORED, so the board shows it as
     missing its folder. A room kept outside the projects folder too (review 3): its kept copy sits in the restore
     folder, which a restore lists for the person to look over and never loads from (as an agent kept elsewhere is
     not started), so a live room is never pointed into it.
   o: { projectsDir, origin ({ projectsDir, projectsReal } or null) }.
   Returns { text, moved, missing } or null when the text is not a projects list (it is then restored as it was). */
function repointProjects(text, o) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(data)) return null;   // projects.writeAll writes the list itself
  const isDir = (p) => { try { return fs.lstatSync(p).isDirectory(); } catch { return false; } };
  const origin = o.origin && typeof o.origin === 'object' ? o.origin : {};
  const taken = new Set();
  let moved = 0, missing = 0;
  for (const p of data) {
    if (!p || typeof p.folder !== 'string' || !p.folder) continue;
    let to = null;
    const rest = under(p.folder, origin.projectsDir) || under(p.folder, origin.projectsReal);
    if (rest && o.projectsDir) to = path.join(o.projectsDir, ...rest);
    if (!to || !isDir(to) || taken.has(to)) {
      to = path.join(o.projectsDir || '', NOT_RESTORED, String(p.id || 'room').replace(/[^A-Za-z0-9._-]+/g, '-'));
      missing++;
    } else { taken.add(to); moved++; }
    p.folder = to;
  }
  return { text: JSON.stringify(data, null, 2), moved, missing };   // as projects.writeAll writes it
}

module.exports = { ROOT_NAME, ORIGIN, NOT_RESTORED, LINE_BLOCKS, FILES, FOLDERS, SETTINGS_FILES, SETTINGS_FOLDERS, SETTINGS_KEYS, isSettings, wordsNameSettings, allowed, directOnly, rootFor, wordsName, writeOrigin, repointProjects };
