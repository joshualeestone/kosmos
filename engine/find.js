'use strict';
/**
 * kosmos#9488: `kosmos find "<words>"`, so an agent asked about earlier work can say where it is instead of "I don't have
 * that". NAMES AND PLACES ONLY: a file's name, whose folder it is in, the folder inside that, and its date. Never a
 * file's contents, never a path outside the project's folder or an agent's Files.
 *
 * What is looked through is decided by the CALLER (the route), as two lists: projects and agents. This module only keeps
 * out, of what it is given, every folder that must not be searched (replyfile.searchFolders) and every file that belongs to a
 * project folder nested inside, whoever may see that one.
 */
const path = require('node:path');

const LIMIT = 50;
const MAX_FOLDERS = 400;
const MAX_MS = 4000;          // the walks are synchronous; between folders the board gets a turn, and past this the rest is said
const MAX_ROWS = 1000000;     // listFiles' own caps bound the walk; this only lifts its ten-row default

/** The words asked for, as they are matched: lower case, composed, no empties. */
function wordsOf(query) {
  return String(query == null ? '' : query).normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
}

/** Every word is somewhere in the name or the place. */
function matches(words, name, place) {
  const hay = (String(name) + ' ' + String(place)).normalize('NFC').toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** `rel` (with `/`) is inside one of `nested` (relative folders, with `/`). */
function inside(rel, nested) { return nested.some((n) => rel.startsWith(n + '/')); }

/**
 * { ok, matches: [{ name, folder, kind: 'project'|'agent', place, modified, archived }], total, partial: [sentences] }.
 * `projects`: the records to look through; `allProjects`: every record, for nesting; `agents`: [{ name, files }], `files`
 * the Files folder or null. Deps are seams for a test.
 */
async function find(query, { projects, allProjects, agents }, deps = {}) {
  const words = wordsOf(query);
  if (!words.length) return { ok: false, because: 'say what to look for, like: kosmos find "job search resume"' };
  const d = {
    listFiles: require('./projects').listFiles,
    searchFolders: require('./replyfile').searchFolders,
    now: Date.now,
    turn: () => new Promise((r) => setImmediate(r)),
    ...deps,
  };
  const partial = [];
  const skipped = { unread: [], refused: 0, left: 0 };
  const until = d.now() + MAX_MS;
  const found = [];
  let folders = 0;

  /* Where every project's folder really is, so a file is its deepest project's alone. */
  const may = d.searchFolders();
  const seen = new Map();   // folder -> { why, real, keep }, once per search
  const at = (folder) => { if (!seen.has(folder)) seen.set(folder, may(folder)); return seen.get(folder); };
  const reals = [];
  for (const p of allProjects) {
    if (!p || typeof p.folder !== 'string' || !p.folder) continue;
    const s = at(p.folder);
    if (s.real) reals.push(s.real);
  }
  const look = async (folder, opts, where, label) => {
    if (folders >= MAX_FOLDERS || d.now() > until) { skipped.left += 1; return; }
    folders += 1;
    await d.turn();
    let list;
    try { list = d.listFiles(folder, MAX_ROWS, opts); } catch { list = null; }
    if (!list || !list.ok) { skipped.unread.push(label); return; }
    if (list.truncated) partial.push('not every file in ' + label + ' was looked at: it holds too many.');
    for (const f of list.files) {
      if (where.nested && inside(f.name, where.nested)) continue;
      const cut = f.name.lastIndexOf('/');
      const name = f.name.slice(cut + 1);
      const sub = cut < 0 ? '' : f.name.slice(0, cut);
      if (matches(words, f.name, where.place)) found.push({ name, folder: sub, kind: where.kind, place: where.place, modified: f.modified, archived: !!where.archived });
    }
  };
  for (const p of projects) {
    if (!p || p.testOnly) continue;
    const label = 'the project ' + (p.name || p.id);
    if (typeof p.folder !== 'string' || !p.folder) continue;
    const s = at(p.folder);
    if (s.why === 'unread') { skipped.unread.push(label); continue; }
    if (s.why) { skipped.refused += 1; continue; }
    const nested = reals.concat(s.keep).filter((r) => r.startsWith(s.real + path.sep))
      .map((r) => path.relative(s.real, r).split(path.sep).join('/'));
    await look(p.folder, undefined, { kind: 'project', place: p.name || p.id, archived: p.archived, nested }, label);
  }
  for (const a of agents) {
    if (!a || !a.files) continue;
    await look(a.files, { maxDepth: 0 }, { kind: 'agent', place: a.name }, a.name + '’s Files');
  }
  found.sort((x, y) => (x.modified < y.modified ? 1 : x.modified > y.modified ? -1 : 0));
  if (skipped.unread.length) partial.push('could not be read just now: ' + skipped.unread.join(', ') + '.');
  if (skipped.refused) partial.push(skipped.refused + (skipped.refused === 1 ? ' project folder was' : ' project folders were') + ' not looked in: too wide, kept by Kosmos, or on another computer.');
  if (skipped.left) partial.push('it took too long, so ' + skipped.left + (skipped.left === 1 ? ' folder was' : ' folders were') + ' not looked in.');
  return { ok: true, matches: found.slice(0, LIMIT), total: found.length, partial };
}

/* A name is somebody's text: control characters and line breaks never reach a terminal or split a row. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;
const one = (s) => String(s == null ? '' : s).replace(CONTROL, ' ');

/** The answer as both CLIs print it. `narrow`: the caller is held to its own projects. */
function textOf(query, r, { narrow = false } = {}) {
  const lines = [];
  const asked = '“' + one(query).trim() + '”';
  if (!r.total) lines.push('No file name on this board matches ' + asked + '.');
  else {
    lines.push((r.total === 1 ? '1 file matches ' : r.total + ' files match ') + asked + (r.total > r.matches.length ? ' (the newest ' + r.matches.length + '):' : ':'));
    for (const m of r.matches) {
      const where = m.kind === 'agent' ? 'in ' + one(m.place) + '’s Files' : 'in the project ' + one(m.place) + (m.archived ? ' (archived)' : '') + (m.folder ? ', folder ' + one(m.folder) : '');
      lines.push('  ' + one(m.name) + '  ' + where + ', changed ' + String(m.modified).slice(0, 10));
    }
  }
  for (const p of r.partial) lines.push('Not everything was looked at: ' + one(p));
  lines.push(narrow ? 'Looked in: your own Files and the projects you are on. There may be more on this board that only the person can see.'
    : 'Names and places only. To use one, ask the agent or the person it belongs to.');
  if (!r.total) lines.push('It may be under another name, in a conversation, or in another tool. Say that you looked, and ask.');
  return lines.join('\n') + '\n';
}

module.exports = { find, textOf };
