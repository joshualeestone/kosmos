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
 *   rootFor(dataRoot)            the backup root `board`: { name, path, optional, only } naming each allowed file
 *                                that is a plain file (never a link), or null when there is none
 *   allowed(rel)                 whether a '/'-separated path inside the root is one of them; the restore asks it of
 *                                every file again, because a snapshot's paths are chosen by whoever made it
 *   repointProjects(text, dir)   projects.json with each room's folder pointed at its restored copy in `dir`
 *
 * Not here yet (slice 2): settings, the person's own record, agent profiles. Never here: keys, sign-ins, pairing,
 * board.token, the backup's own state, shared rooms' links (bound to this account and computer).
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
]);
const FOLDERS = Object.freeze([
  'chats',                // the person's thread with each agent, and per-room ones (engine/chat.js DIR)
  'task-chats',           // each task's conversation
  'task-seen',            // which task messages the person has read
  'attachments/project',  // files posted in rooms
  'attachments/agent',    // files sent in direct messages
]);
// Bounds on the walk: a data root is the person's, and a folder of millions of files must not stall the hourly backup.
const MAX_FILES = 200000;
const MAX_DEPTH = 12;

function allowed(rel) {
  if (typeof rel !== 'string' || !rel || rel.startsWith('/') || rel.includes('\\')) return false;
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return false;
  if (FILES.includes(rel)) return true;
  return FOLDERS.some((f) => rel.startsWith(f + '/') && rel.length > f.length + 1);
}

/* Plain files only: a link is never followed (it could name anything on the computer), and a folder that is a link is
   not walked. */
function walk(dir, rel, depth, out) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of names) {
    if (out.length >= MAX_FILES) return;
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) walk(path.join(dir, e.name), r, depth + 1, out);
    else if (e.isFile() && allowed(r)) out.push(r);
  }
}

function rootFor(dataRoot) {
  if (typeof dataRoot !== 'string' || !path.isAbsolute(dataRoot)) return null;
  let real;
  // The snapshot requires an `only` root's path to be its plain real path.
  try { real = fs.realpathSync(dataRoot); } catch { return null; }
  const only = [];
  for (const f of FILES) {
    try { if (fs.lstatSync(path.join(real, f)).isFile()) only.push(f); } catch { /* not there */ }
  }
  for (const f of FOLDERS) {
    const p = path.join(real, ...f.split('/'));
    let st;
    try { st = fs.lstatSync(p); } catch { continue; }
    // The parent too (attachments/): a link there would take the walk outside the data root.
    let parentOk = true;
    if (f.includes('/')) { try { parentOk = fs.lstatSync(path.dirname(p)).isDirectory(); } catch { parentOk = false; } }
    if (st.isDirectory() && parentOk) walk(p, f, 1, only);
  }
  return only.length ? { name: ROOT_NAME, path: real, optional: true, only: only.sort() } : null;
}

/* projects.json as restored, with each room's folder pointed at its copy in the new Kosmos's projects folder. A room's
   folder is matched by the longest ending of its old path that names a folder there ("Fleet Builders", or
   "clients/Acme"), so a projects folder anywhere on the old computer is found without knowing where it was. A room
   whose folder was not restored keeps its old path; the board shows it as missing its folder. Returns { text, moved }
   or null when the text is not a projects file this can read (it is then restored as it was). */
function repointProjects(text, projectsDir) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(data)) return null;   // projects.writeAll writes the list itself
  const list = data;
  let moved = 0;
  for (const p of list) {
    if (!p || typeof p.folder !== 'string' || !p.folder) continue;
    const parts = p.folder.split(/[\\/]+/).filter(Boolean);
    let best = null;
    for (let k = 1; k <= parts.length; k++) {
      const tail = parts.slice(parts.length - k);
      if (tail.some((x) => x === '.' || x === '..')) break;
      const cand = path.join(projectsDir, ...tail);
      try { if (fs.lstatSync(cand).isDirectory()) best = cand; } catch { /* not this one */ }
    }
    if (best && best !== p.folder) { p.folder = best; moved++; }
  }
  return { text: JSON.stringify(data, null, 2), moved };   // as projects.writeAll writes it
}

module.exports = { ROOT_NAME, FILES, FOLDERS, allowed, rootFor, repointProjects };
