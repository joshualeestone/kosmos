'use strict';
/*
 * kosmos#11426: the agents of every OTHER Kosmos on this computer, and the account folder each one's launch file names.
 *
 * Account folders (`.claude-*`, `.codex-*`, `.gemini-*`, `.grok-*`) sit under AGENT_WORKFORCE_HOME, which a Kosmos (a
 * world) never changes: a world changes only its data roots (worlds.WORLD_ROOT_ENV_VARS). So every Kosmos on a computer
 * shares one set of account folders, and "does an agent use this folder?" has to ask the other Kosmoses too. This reads
 * them without loading their stores: the world registry, each other Kosmos's own profiles folder (its agent names) and
 * removed list, and each agent's launch file through create.readJobVerdict with that Kosmos's id.
 *
 * Fail-closed, like the walk it adds to (server.js agentsByAccountWalk): `complete` is false whenever something could
 * not be read, and a caller deciding something it cannot undo must then refuse. Two answers are NOT failures:
 *   - no registry file (only the default Kosmos has ever existed), and
 *   - a data folder that is none of the registry's Kosmoses (a sandbox, a folder given by hand), which cannot say which
 *     Kosmoses share its computer. orgrollup.otherWorlds answers that case the same way.
 *
 * `includeRemoved`: a removed agent keeps its launch file so it can be put back, and put back it starts on the folder
 * that file names. A caller choosing a folder to hand out counts it (true); Disconnect and Remove do not (false), as
 * for this Kosmos's own removed agents (server.js knownAgentNames).
 *
 * deps (tests): { base, registryRaw, myRoot, readJobVerdict, jobPresence, readdir, readFile, forgetTaskSpec }.
 */
const fs = require('fs');
const path = require('path');

/* The launch file, or whether it is proven absent. readJobVerdict sets `absent` on Linux and Windows only: on a Mac a
   missing plist and an unreadable one both come back as no job, so jobPresence (which separates them, for any Kosmos)
   is asked before calling it "cannot tell". Returns { job } | { absent: true } | { unknown: true }. */
function launchJob(name, worldId, readJobVerdict, jobPresence) {
  let v;
  try { v = readJobVerdict(name, worldId); } catch { return { unknown: true }; }
  if (v && v.job) return { job: v.job };
  if (v && v.absent) return { absent: true };
  let p = 'unknown';
  try { p = jobPresence(name, worldId); } catch { p = 'unknown'; }
  return p === 'no' ? { absent: true } : { unknown: true };
}

function otherKosmosAgents(runner, opts) {
  const o = opts || {};
  const d = o.deps || {};
  const worlds = require('./worlds');
  const store = require('./store');
  const create = require('./create');
  const readdir = d.readdir || ((p) => fs.readdirSync(p));
  const readFile = d.readFile || ((p) => fs.readFileSync(p, 'utf8'));
  /* Windows: this board's task cache is busted only by its own install/remove/enable/disable, and another Kosmos is
     another board process, so a remembered answer about ITS task (absent, or on an old account) would never go stale
     here. Forgotten before each read, so every answer about another Kosmos is a fresh schtasks read. */
  const forget = d.forgetTaskSpec || ((name, id) => { if (process.platform === 'win32') require('./win32job').forgetTaskSpec(name, id); });
  const readJobVerdict = d.readJobVerdict || ((name, id) => { forget(name, id); return create.readJobVerdict(name, id); });
  const jobPresence = d.jobPresence || ((name, id) => create.jobPresence(name, undefined, id));
  const remove = require('./remove');
  const entries = [];   // { sessionName, spoken, home, worldId, worldName }

  let base;
  try { base = d.base || require('./worldenv').bootedBaseDir() || worlds.baseRoot(worlds.preWorldEnv(process.env)); }
  catch { return { entries, complete: false }; }
  if (!base) return { entries, complete: false };

  // The registry is read here, not through worlds.readRegistry: that one answers an unreadable or corrupt file with
  // the default Kosmos alone, which would read as "no other Kosmos" when we could not look.
  let raw;
  try { raw = d.registryRaw !== undefined ? d.registryRaw : readFile(worlds.registryPath(base)); }
  catch (e) { return { entries, complete: !!(e && e.code === 'ENOENT') }; }
  if (raw === null) return { entries, complete: true };   // the tests' seam for "no registry file" (deps.registryRaw)
  let obj;
  try { obj = JSON.parse(raw); } catch { return { entries, complete: false }; }
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.worlds)) return { entries, complete: false };
  /* The list from this one read (a second read through readRegistry could see another file). The default Kosmos is
     always there, as readRegistry adds it; an unsafe id is skipped by worldStoreRoot's own guard (it throws). */
  const list = obj.worlds.filter((w) => w && typeof w.id === 'string')
    .map((w) => (w.id === worlds.DEFAULT_ID ? Object.assign({}, w, { name: worlds.defaultWorld().name }) : w));   // its name is fixed
  if (!list.some((w) => w.id === worlds.DEFAULT_ID)) list.unshift(worlds.defaultWorld());

  /* Which entry is THIS Kosmos is decided on canonical paths: a symlinked home, /var against /private/var, or a
     drive letter's case must not make this Kosmos look like none of them (that answer reads no others). */
  const canon = (p) => {
    let r = path.resolve(p);
    try { r = (fs.realpathSync.native || fs.realpathSync)(r); } catch { /* not there yet: as given */ }
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  let me;
  try { me = canon(d.myRoot || store.ROOT); } catch { return { entries, complete: false }; }
  const all = [];
  for (const w of list) {
    try { all.push({ w, root: worlds.worldStoreRoot(base, w) }); } catch { /* an unsafe id: not a Kosmos to read */ }
  }
  if (!all.some((x) => canon(x.root) === me)) return { entries, complete: true };

  let complete = true;
  const unreadable = new Set();   // the names of the Kosmoses something could not be read in, for the refusal
  for (const { w, root } of all) {
    const fail = () => { complete = false; unreadable.add(String(w.name || w.id)); };
    if (canon(root) === me) continue;
    let files;
    try { files = readdir(path.join(root, store.PROFILES_DIRNAME)); }
    catch (e) { if (!(e && e.code === 'ENOENT')) fail(); continue; }
    const names = files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length))
      .filter((n) => create.NAME_RE.test(n));
    let gone = new Set();
    if (!o.includeRemoved) {
      try {
        const parsed = JSON.parse(readFile(path.join(root, path.basename(remove.REMOVED_FILE))));
        if (!Array.isArray(parsed)) { fail(); continue; }
        /* Matched exactly, as this Kosmos's own walk does (knownAgentNames): a removed entry spelled otherwise than the
           profile leaves the agent counted, which can only refuse more, never take an account from under one. */
        gone = new Set(parsed.filter((r) => r && typeof r.name === 'string' && remove.hidesCard(r)).map((r) => r.name));
      } catch (e) {
        if (!(e && e.code === 'ENOENT')) { fail(); continue; }
      }
    }
    for (const name of names) {
      if (gone.has(name)) continue;
      const v = launchJob(name, w.id, readJobVerdict, jobPresence);
      if (v.unknown) { fail(); continue; }
      if (v.absent) continue;
      if (v.job.runner !== runner) continue;
      // The name to speak (#1367): the profile's display name where it has one, else the machine name.
      let spoken = name;
      try { const prof = JSON.parse(readFile(path.join(root, store.PROFILES_DIRNAME, name + '.json'))); if (prof && typeof prof.displayName === 'string' && prof.displayName.trim()) spoken = prof.displayName.trim(); }
      catch { /* the machine name */ }
      entries.push({ sessionName: name, spoken, home: v.job.configDir || null, worldId: w.id, worldName: String(w.name || w.id) });
    }
  }
  return { entries, complete, unreadable: [...unreadable] };
}

/*
 * kosmos#11426 case 2: THIS Kosmos's removed agents, with the folder each one's launch file names. A removed agent is
 * left out of the account walk on purpose (a removal is never refused for it), but put back it starts on that folder,
 * so a caller handing out a folder counts it. The removed list is read here rather than through
 * remove.removedAgents(), which answers an unreadable list with none. Same `{ entries, complete }` shape.
 * deps (tests): { readFile, readJobVerdict, jobPresence }.
 */
function removedAgentsHere(runner, opts) {
  const d = (opts && opts.deps) || {};
  const create = require('./create');
  const readFile = d.readFile || ((p) => fs.readFileSync(p, 'utf8'));
  const readJobVerdict = d.readJobVerdict || ((name) => create.readJobVerdict(name));
  const jobPresence = d.jobPresence || ((name) => create.jobPresence(name));
  const entries = [];
  let parsed;
  try { parsed = JSON.parse(readFile(require('./remove').REMOVED_FILE)); }
  catch (e) { return { entries, complete: !!(e && e.code === 'ENOENT') }; }
  if (!Array.isArray(parsed)) return { entries, complete: false };
  let complete = true;
  // Every entry, hidesCard or not: a partly stopped one is also in the walk, and counting it twice only refuses more.
  for (const r of parsed) {
    if (!r || typeof r.name !== 'string') continue;
    /* A removed entry keeps the person's spelling ("Cai", kosmos#8112) while its launch file is under the machine
       name (cai). Asked under the spelling the launch file can have; a name with no such form is "cannot tell". */
    let key = r.name;
    if (!create.NAME_RE.test(key)) {
      try { key = require('./store').safeKey(r.name); } catch { key = null; }
      if (!key || !create.NAME_RE.test(key)) { complete = false; continue; }
    }
    const v = launchJob(key, undefined, readJobVerdict, jobPresence);
    if (v.unknown) { complete = false; continue; }
    if (v.absent) continue;
    if (v.job.runner !== runner) continue;
    entries.push({ sessionName: r.name, home: v.job.configDir || null });
  }
  return { entries, complete };
}

module.exports = { otherKosmosAgents, removedAgentsHere };
