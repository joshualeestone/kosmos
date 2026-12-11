'use strict';
/**
 * kosmos#10783: the agents a restore brought into THIS Kosmos, as the Agents page lists and starts them.
 *
 * A restored Kosmos holds its agents' folders and no record of them, so the board drew "No agents yet". Nothing starts by
 * itself: restoreworld lists the folders (its contract is the comment above listRestoredAgents), and this starts ONE, when
 * the person presses Start on it and accepts what runs then.
 *
 *   list(opts)          { restored: false } in an ordinary Kosmos (nothing is read), else
 *                       { restored: true, agents: [{ key, label, runs, because, providers }], shared: [{ label, runs }],
 *                         more, because, unsure? }; unsure: a record here could not be read, so an agent may be missing from it
 *                       `key` is the agent's name when it can be started and null when it cannot. An agent that has a
 *                       record here already (started before, or made here since) is left out. Never a raw folder name
 *                       or a path: only a name create.js accepts is sent as it is.
 *   start(key, opts)    opts.accepted: the `sign` of what the person was shown. Listed again first, so what is accepted is
 *                       what is there now; a difference answers { ok: false, changed: true }.
 *                       { ok: true, name, displayName, started, unknownLastRun? } or { ok: false, because }
 *   waiting()           true when a page should ask for the list: a restored Kosmos with agents that may still be started
 *   sign(agent, shared) what was shown as one string: the words, the listing's own lines, and what is shared by all
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MORE = 'This restore holds more than could be checked, so none of its agents can be started here.';

/* The world this board serves, and the folder its registry is in. Null outside one, where nothing can have been restored:
   a restore always makes a Kosmos of its own. */
function here(deps = {}) {
  if (deps.here) return deps.here();
  const worldenv = require('./worldenv');
  const worlds = require('./worlds');
  const id = worldenv.bootedWorld();
  const base = worldenv.bootedBaseDir();
  if (!base || !id || id === worlds.DEFAULT_ID) return null;
  return { base, world: { id } };
}

function isHere(deps = {}) {
  try {
    const w = here(deps);
    return !!w && require('./restoreworld').isRestoredWorld(w.base, w.world) === true;
  } catch { return false; }
}

function sign(agent, shared) {
  return crypto.createHash('sha256').update(JSON.stringify([agent.runs || [], agent.raw || [], (shared || []).map((s) => [s.label, s.runs || []])])).digest('hex').slice(0, 32);
}

/* Which providers can run an agent with this instructions file. One file can be several providers' (AGENTS.md), and a
   backup does not say which it was, so the person picks; a provider this computer has switched off is not offered. */
function providersFor(brief, deps = {}) {
  const create = deps.create || require('./create');
  const out = [];
  for (const [id, name] of [['anthropic', 'Claude'], ['openai', 'OpenAI'], ['google', 'Gemini'], ['xai', 'Grok'], ['antigravity', 'Antigravity'], ['meta', 'Meta Muse']]) {
    const runner = create.providerRunner(id);
    if (create.briefFilename(runner) !== brief) continue;
    if (runner === 'antigravity' && !create.antigravityEnabled()) continue;
    if (runner === 'muse' && !(create.museEnabled() && require('./musestatus').installed().installed)) continue;
    /* Claude and OpenAI sign-ins are asked before a start (create.accountConnectable); these cannot always be. */
    out.push({ id, name, ...(id === 'anthropic' || id === 'openai' ? {} : { unchecked: true }) });
  }
  return out;
}

/* An agent Kosmos has a record of here is on the board already (or was removed from it by the person): true. False when it
   is still to be started, 'unsure' when a record could not be read: not offered, since a second start is the worse
   mistake, but asked again on the next list. A start that failed leaves a profile with its name fields emptied and
   other notes in it (discover.connect's put-back), so only the fields that make it an agent count. */
function known(name) {
  try {
    const job = require('./create').jobPresence(name);
    if (job === 'yes') return true;
    const p = require('./store').readProfile(name) || {};
    if (p.dir || p.displayName || p.connectedAs) return true;
    const gone = require('./remove').removedNames();
    if (gone.names.includes(name)) return true;
    return job === 'no' && gone.ok ? false : 'unsure';
  } catch { return 'unsure'; }
}

/* The other computer's setup guide came back as a folder too. This Kosmos makes its own, so it is not offered. Its marker
   is written only by the seed (setup-assistant.js GUIDE_MARKER); a backup that forges one only hides its own agent. */
function isGuide(a) {
  try { return fs.lstatSync(path.join(a.dir, require('./setup-assistant').GUIDE_MARKER)).isFile(); } catch { return false; }
}

/* What the listing found, in words for the person. Two of its lines are not for them as they stand:
   - "CLAUDE.md imports" is said of any @word in the instructions, and the ones Kosmos writes itself say "@-name them" and
     "@all", so every agent would carry a warning that means nothing. An @word loads a file only when that file is there,
     so it is looked up: with none there the line goes. Whatever cannot be told for certain keeps a warning, never none.
   - a bare folder or file name says nothing of what it does. */
const MEANS = { '.claude': 'its Claude settings, which can hold commands that run by themselves', '.mcp.json': 'tools it connects to when it starts',
  '.codex': 'its Codex settings, which can hold commands that run by themselves', '.gemini': 'its Gemini settings, which can hold commands that run by themselves',
  '.grok': 'its Grok settings, which can hold commands that run by themselves', '.opencode': 'its OpenCode settings, which can hold commands that run by themselves',
  '.envrc': 'commands a shell tool such as direnv may run in its folder', 'claude.local.md': 'more instructions it reads', 'node_modules': 'code its tools may run' };
const meansOf = (line) => (Object.hasOwn(MEANS, line.toLowerCase()) ? MEANS[line.toLowerCase()] : null);
const importsOf = (line) => require('./restoreworld').BRIEFS.find((b) => line === b + ' imports') || null;
const FILES_SHOWN = 5;
const LOOKUPS = 4000;                  // for one list, all agents together, so files made of @words cannot hold the board
const READS = 8 * 1024 * 1024;         // and the bytes read for it
/* The files its @words name that are there (a path outside its folder is named without a look: it may be on a disk that
   does not answer), or null when that could not be told. Every @ starts a word, so a name with an @ in it is found too. */
function loaded(dir, brief, left) {
  let text;
  try {
    const file = path.join(dir, brief);
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > 256 * 1024 || (left.bytes -= st.size) < 0) return null;
    text = fs.readFileSync(file, 'utf8');
  } catch { return null; }
  const words = new Set();
  /* Cut at the four characters every provider ends a name at. Any other blank inside a word (a non-breaking space), or
     an escaped one, may or may not be part of the name, so that word cannot be told. */
  for (const run of new Set(text.split(/[ \t\r\n]/))) {
    if (!run.includes('@')) continue;
    if (run.length > 1024 || run.includes('\\') || /\s/u.test(run)) return null;
    for (let at = run.indexOf('@'); at !== -1; at = run.indexOf('@', at + 1)) words.add(run.slice(at + 1));
    if (words.size > left.looks) return null;
  }
  const found = new Set();
  for (const whole of words) {
    const tried = new Set();
    /* The word as written, then without what may only be the sentence's ("(@notes.md),"), and the same for what comes
       before a "#part". */
    for (let word of [whole, whole.split('#')[0]]) {
      while (word && !tried.has(word)) {
        tried.add(word);
        if ((left.looks -= 1) < 0) return null;
        const at = path.resolve(dir, word);
        if (/^[~/\\]|^[A-Za-z]:/.test(word) || !(at + path.sep).startsWith(dir + path.sep)) { if (!/^[.~/\\]*$/.test(word)) found.add(word); break; }   // dots and slashes alone are a folder
        /* Through a link it made, a name leads outside too: said without a look. */
        const parts = path.relative(dir, at).split(path.sep);
        let linked = false;
        for (let i = 1; i < parts.length && !linked; i++) {
          if ((left.looks -= 1) < 0) return null;
          try { linked = fs.lstatSync(path.join(dir, ...parts.slice(0, i))).isSymbolicLink(); } catch { break; }
        }
        if (linked) { found.add(word); break; }
        let there = false;
        try { fs.lstatSync(at); there = at !== dir; } catch (e) { there = !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR' || e.code === 'ENAMETOOLONG')); }
        if (there) { found.add(word); break; }
        word = word.replace(/[^\p{L}\p{N}]$/u, '');
      }
    }
  }
  return [...found];
}
/* `exact` collects what the words stand for in full, for sign(): a change the window would cut short counts too. */
function wordsFor(runs, dir, left, exact = []) {
  const clean = (t) => { const c = Array.from(t.replace(/[\p{C}\p{Z}]+/gu, ' ')); return c.slice(0, 80).join('') + (c.length > 80 ? '\u2026' : ''); };
  const out = [];
  for (const line of runs || []) {
    const brief = importsOf(line);
    if (brief) {
      const files = dir ? loaded(dir, brief, left) : null;
      if (files && !files.length) continue;
      exact.push([line, files]);
      out.push(files ? `its instructions (${brief}) load ${files.slice(0, FILES_SHOWN).map((f) => `"${clean(f)}"`).join(', ')}${files.length > FILES_SHOWN ? ` and ${files.length - FILES_SHOWN} more` : ''}` : `its instructions (${brief}) may load other files`);
    } else exact.push(line) && out.push(meansOf(line) ? `${line}: ${meansOf(line)}` : line);
  }
  return out;
}

let ending = false;
async function read(deps) {
  const w = here(deps);
  const rw = require('./restoreworld');
  if (!ending) { ending = true; process.once('exit', rw.stopListings); }   // no listing child outlives the board
  const restoreDir = path.join(require('./worlds').worldBaseDir(w.base, w.world), rw.RESTORE_DIR);
  let dir = null;
  try { if (fs.lstatSync(restoreDir).isDirectory()) dir = restoreDir; } catch { dir = null; }
  return (deps.listing || rw.listRestoredAgentsInChild)({ base: w.base, world: w.world, ...(dir ? { restoreDir: dir } : {}) });
}

async function list(deps = {}) {
  if (!isHere(deps)) return { restored: false };
  const got = await read(deps);
  if (got.because) return { restored: true, agents: [], shared: [], more: true, because: got.because };
  const isKnown = deps.known || known;
  const shared = got.shared.map((s) => ({ label: s.label, runs: wordsFor(s.runs) }));
  const agents = [];
  const left = { looks: LOOKUPS, bytes: READS };
  let unsure = false;
  for (const a of got.agents) {
    const had = a.name ? isKnown(a.name) : false;
    if (had) { if (had !== true) unsure = true; continue; }
    if (isGuide(a)) continue;
    const providers = a.because ? [] : providersFor(a.brief, deps);
    const because = a.because || (got.more ? MORE : null) || (providers.length ? null : 'no provider on this computer can run it');
    const exact = [];
    const mine = { key: because ? null : a.name, label: a.label, runs: wordsFor(a.runs, a.dir, left, exact), because, providers: because ? [] : providers };
    agents.push(because ? mine : { ...mine, sign: sign({ ...mine, raw: exact }, shared) });
  }
  allStarted = !agents.length && !got.more && !unsure;
  return { restored: true, agents, shared, more: got.more === true, because: got.more ? MORE : null, ...(unsure ? { unsure: true } : {}) };
}

/* What a page asks as it loads: was this Kosmos made by a restore, and is any of its agents still to be listed. Once
   this board's list came back empty for certain, no later page load looks through the folders again; one that cannot
   be started here stays listed with its reason, so that Kosmos keeps looking. */
let allStarted = false;
function waiting(deps = {}) { return !allStarted && isHere(deps); }

/* Its earlier rooms: the restored list of rooms names its members, so it is told at birth which it is in. */
function roomsOf(name) {
  try {
    return require('./projects').readAll().filter((p) => (p.agents || []).includes(name)).map((p) => p.id);
  } catch { return []; }
}

const starting = new Set();
async function start(key, opts = {}, deps = {}) {
  const refuse = (because, more) => ({ ok: false, because, ...(more || {}) });
  if (!isHere(deps)) return refuse('This Kosmos was not made by a restore.');
  if (typeof key !== 'string' || !key) return refuse('That is not an agent on this list.');
  if (starting.has(key)) return refuse('It is already being started.');
  starting.add(key);
  try {
    let now = await list(deps);
    if (now.because) return refuse(now.because);
    let a = now.agents.find((r) => r.key === key);
    if (!a) return refuse('It is not on the list any more. It may have been started already.', { changed: true });
    if (opts.accepted !== a.sign) return refuse('What runs when it starts has changed since you looked. Look again, then start it.', { changed: true });
    const provider = opts.provider ? String(opts.provider) : a.providers.length === 1 ? a.providers[0].id : '';
    if (!a.providers.some((p) => p.id === provider)) return refuse('Choose what it runs on first.');
    /* Asked before anything is written, as making an agent does (#1903): an agent started on a dead sign-in would sit
       on the board unable to answer. */
    try {
      const live = await (deps.connectable || require('./create').accountConnectable)({ provider });
      if (live && live.ok === false) return refuse(live.because, { signin: true });
    } catch { /* a check that fails is no reason to refuse */ }
    /* That check can take seconds, so what runs is compared once more, right before the start. */
    now = await list(deps);
    a = now.because ? null : now.agents.find((r) => r.key === key);
    if (!a || opts.accepted !== a.sign) return refuse(now.because || 'What runs when it starts has changed since you looked. Look again, then start it.', { changed: true });
    const dir = (deps.workerDir || require('./create').workerDir)(key);
    const out = (deps.connect || require('./discover').connect)(dir, { name: key, provider, projects: roomsOf(key), ...(opts.anyway === true ? { anyway: true } : {}) });
    if (!out.ok) return refuse(String(out.because || '').replace('then add it again', 'then start it again').replace('press Add again', 'press Start anyway'), out.otherJob ? { otherJob: true } : {});
    return { ok: true, name: out.name, displayName: out.displayName, started: out.started === true, ...(out.unknownLastRun ? { unknownLastRun: out.unknownLastRun } : {}) };
  } finally { starting.delete(key); }
}

module.exports = { list, start, sign, waiting, known, isHere, providersFor, MORE };
