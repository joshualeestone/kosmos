'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * #1078 (the live part): an agent Kosmos CREATED but has never RUN has a launchd
 * job, a profile and a worker dir, but no `~/.claude/projects` transcript -- so
 * `found()` (which reaches folders only through Claude's records) could not see it,
 * and a person holding two unrun agents was told to "create your first".
 * `foundCreated()` adds a Kosmos-owned source (the plists WE wrote) keyed on the
 * worker dir, the Mac analog of the win32 ownership record (#2174). These tests
 * drive it through the REAL create.js job/profile/dir helpers and the REAL found().
 *
 *   node --test engine/discover.neverrun-1078.test.js
 */

// A sandbox that redirects HOME, the launchd dir, the data root, and Claude's
// projects root, set BEFORE requiring anything that reads them.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'pete-neverrun-'));
// HOME too, so os.homedir() is under tmp: status.sandboxIsInconsistent() is
// `under(DATA) && !under(os.homedir())`, and foundCreated (like foundCodex) refuses
// an inconsistent sandbox. Sandboxing DATA but leaving the real home would trip it.
process.env.HOME = SANDBOX;
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'claude');
fs.mkdirSync(process.env.AGENT_WORKFORCE_LAUNCH, { recursive: true });
fs.mkdirSync(path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects'), { recursive: true });

const create = require('./create');
const store = require('./store');
const discover = require('./discover');

// Give a name a valid Kosmos launch job (readJob-parseable via plistFor) and,
// optionally, an existing worker dir. Returns the worker dir path.
function createAgentOnDisk(name, { makeDir = true, runner = 'claude' } = {}) {
  fs.writeFileSync(create.plistPath(name), create.plistFor(name, '/bin/echo', '/bin/echo', null, null, runner));
  const dir = create.workerDir(name);
  if (makeDir) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

test('#1078 a created-but-never-run agent (job + worker dir, NO transcript) is found', () => {
  const dir = createAgentOnDisk('neverran');
  const r = discover.foundCreated(undefined);
  const hit = r.agents.find((a) => a.dir === dir);
  assert.ok(hit, 'a Kosmos agent with a job + worker dir but no transcript was not found');
  assert.equal(hit.name, 'neverran', 'the slug names it when no profile displayName differs');
  assert.equal(hit.runner, 'claude', 'runner rides the plist (#245), absent means claude');
});

test('#1078 the profile displayName is spoken when it differs from the slug', () => {
  const dir = createAgentOnDisk('casey');
  store.writeProfile('casey', { displayName: 'Casey', role: 'pm' });
  const r = discover.foundCreated(undefined);
  const hit = r.agents.find((a) => a.dir === dir);
  assert.ok(hit);
  assert.equal(hit.name, 'Casey', 'act on the machine name, speak the display name');
  assert.equal(hit.role, 'pm');
});

test('#1078 a job whose worker dir is GONE is a stale leftover, not offered', () => {
  createAgentOnDisk('stalejob', { makeDir: false });   // plist exists, worker dir does not
  const r = discover.foundCreated(undefined);
  assert.equal(r.agents.some((a) => /stalejob$/.test(a.dir)), false,
    'a job whose folder is gone was offered as an agent');
});

test('#1078 a foreign / malformed plist under the prefix is NOT one of ours', () => {
  // A plist with our prefix but not a valid Kosmos job (no ProgramArguments shape).
  fs.writeFileSync(path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'com.kosmos.agent.foreign.plist'),
    '<?xml version="1.0"?><plist><dict><key>Label</key><string>x</string></dict></plist>');
  // And a plist that is not ours at all (wrong prefix) must be ignored outright.
  fs.writeFileSync(path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'com.apple.something.plist'), '<plist/>');
  const r = discover.foundCreated(undefined);
  assert.equal(r.agents.some((a) => /foreign$/.test(a.dir)), false, 'a malformed Kosmos-prefixed plist was accepted');
  assert.equal(r.agents.some((a) => /something/.test(a.dir)), false, 'a non-Kosmos plist was read');
});

test('#1078 END TO END: a never-run agent appears in found().agents, so the screen is not empty', () => {
  // The whole point: found() lists the created agent even with no transcript, so a
  // person holding it is NOT told to "create your first agent".
  const dir = createAgentOnDisk('e2e-agent');
  const r = discover.found();
  assert.equal(r.ok, true);
  const hit = r.agents.find((a) => a.dir === dir);
  assert.ok(hit, 'found() did not list a created-but-never-run agent');
  assert.equal(hit.name, 'e2e-agent');
});

test('#1078 BLOCKER: an agent CREATED, never run, then REMOVED is NOT resurrected', () => {
  // remove() leaves the plist + worker dir on disk (its Restore button depends on
  // that), so a removed never-run agent has exactly foundCreated's shape. It must
  // NOT come back on the next board load.
  const dir = createAgentOnDisk('removedone');
  const removedFile = path.join(store.ROOT, 'removed.json');
  fs.mkdirSync(path.dirname(removedFile), { recursive: true });
  fs.writeFileSync(removedFile, JSON.stringify([{ name: 'removedone', removedAt: '2026-09-04T00:00:00Z' }]));
  try {
    assert.equal(discover.foundCreated(undefined).agents.some((a) => a.dir === dir), false,
      'a removed agent was resurrected as a discovery');
    assert.equal(discover.found().agents.some((a) => a.dir === dir), false,
      'found() resurrected a removed agent');
  } finally {
    fs.rmSync(removedFile, { force: true });
  }
});

test('#1078 fail-CLOSED: a corrupt/unreadable removed.json surfaces NOTHING, never resurrects', () => {
  // isRemoved reads through the fail-OPEN readRemoved; foundCreated uses the
  // fail-CLOSED removedNames() because it is a caller about to ACT (put an agent on
  // the board). A removed list it cannot read must refuse, not show everyone.
  createAgentOnDisk('wouldshow');
  const removedFile = path.join(store.ROOT, 'removed.json');
  fs.mkdirSync(path.dirname(removedFile), { recursive: true });
  fs.writeFileSync(removedFile, 'not json at all {');   // corrupt -> removedNames().ok === false
  try {
    assert.equal(discover.foundCreated(undefined).agents.length, 0,
      'an unreadable removed.json failed OPEN and risked resurrecting a removed agent');
  } finally {
    fs.rmSync(removedFile, { force: true });
  }
});

test('#1078 a codex-runner created agent carries runner:codex (never offered as claude)', () => {
  const dir = createAgentOnDisk('codexguy', { runner: 'codex' });
  const hit = discover.foundCreated(undefined).agents.find((a) => a.dir === dir);
  assert.ok(hit);
  assert.equal(hit.runner, 'codex', 'the runner did not ride the plist (#245)');
});

test('#1078 a RUN agent that ALSO has a Kosmos plist is ONE row, and the RUN row wins', () => {
  // Locks the merge's `!byDir.has(a.dir)` guard: once an agent has run, found()'s
  // transcript walk sets byDir[cwd] with the transcript-derived identity, and
  // foundCreated must NOT overwrite it. Count alone is vacuous here (byDir is a Map
  // keyed on dir, so same dir is one entry regardless), so this asserts WHICH entry
  // wins by making the two sources disagree: the CLAUDE.md/transcript identity says
  // "Ranagent", the profile says "ProfileName". The transcript row must win.
  const dir = createAgentOnDisk('ranagent');   // plist + worker dir
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# You are Ranagent\n\nA test agent.\n');
  store.writeProfile('ranagent', { displayName: 'ProfileName' });   // deliberately different
  const proj = path.join(process.env.AGENT_WORKFORCE_CONFIG_ROOT, 'projects', 'ranagent-proj');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, 'session.jsonl'), JSON.stringify({ cwd: dir, type: 'user' }) + '\n');
  const rows = discover.found().agents.filter((a) => a.dir === dir);
  assert.equal(rows.length, 1, 'a run agent with a matching plist was double-listed');
  assert.equal(rows[0].name, 'Ranagent',
    'foundCreated overwrote the run agent\'s transcript identity (the !byDir.has guard failed)');
});

test('#1078 CONTROL: no created agents -> foundCreated finds nothing, does not throw', () => {
  // Prove the walk can return zero, so a non-zero result above means it looked.
  // A fresh launch dir with no Kosmos plists.
  const priorLaunch = process.env.AGENT_WORKFORCE_LAUNCH;
  const empty = path.join(SANDBOX, 'LaunchAgents-empty');
  fs.mkdirSync(empty, { recursive: true });
  process.env.AGENT_WORKFORCE_LAUNCH = empty;
  try {
    const r = discover.foundCreated(undefined);
    assert.equal(r.agents.length, 0, 'an empty launch dir produced agents');
  } finally {
    process.env.AGENT_WORKFORCE_LAUNCH = priorLaunch;
  }
});
