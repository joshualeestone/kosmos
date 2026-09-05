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
