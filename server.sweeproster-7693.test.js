'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#7693: six sweeps that decide or only tell share one roster reading at most 20 s old, and every send they make reads a fresh one.
   kosmos#8952 slice (d) adds a seventh, permgrow: it sends nothing, and the windows it resizes are named by a fresh
   `tmux list-windows` each tick, the roster only matching a window to its agent.
   kosmos#8720 adds an eighth reader, the idle-retire Settings view (GET/PUT /api/idle-retire): it only shows, and the
   idle-retire sweep itself, which removes agents, reads a fresh safeRoster().
   kosmos#8048 adds a ninth, the outside-agents read before each timed usage poll (outsideAgents.pollAfter): it sends
   nothing, it only counts the agents Kosmos did not start, so the plan knows where they run.
   kosmos#9486: the reading is filled off the board's thread. The idle-retire view and the outside-agents read before
   each timed usage poll await it (sweepRosterWait), and so does every sweep that ticks each minute (delivery stalls,
   Gemini and Antigravity quota, account notices, the crashloop and stuck tick, the Assigner while on), so none keeps
   the poll running. The usage poll's plan (which accounts to ask, asking nothing of any agent) peeks it
   (sweepRosterPeek). Only permgrow asks lazily through sweepRoster(): one call site. Each is pinned below.
   Source-level, since these sweeps are wired inside server.js's start(). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('the shared reading: asked lazily by permgrow only, peeked by the usage poll\'s plan, awaited by every minute sweep, the outside-agents read and the idle-retire view', () => {
  const uses = [...src.matchAll(/sweepRoster\(\)/g)].length;
  assert.equal(uses, 1, 'sweepRoster() call sites: ' + uses);
  for (const [what, re] of [
    ['delivery stalls', /const r = await sweepRosterWait\(\);/],
    ['Gemini quota', /const roster = await sweepRosterWait\(\);[^\n]*\n\s*if \(!Array\.isArray\(roster\)\) return;/],
    ['account notices', /const cards = await sweepRosterWait\(\);/],
    ['crashloop and stuck tick', /try \{ roster = await sweepRosterWait\(\); \}/],
    ['Antigravity quota', /agyQuotaRoster = await sweepRosterWait\(\); agyQuotaTick\(\);/],
    ['the Assigner', /const assignerRoster = \(assignerSetting\.read\(\) \|\| \{\}\)\.on === true \? await sweepRosterWait\(\) : null;/],
    ['the narrow-window look (#10786)', /widenOnce\(\{ roster: \(\) => sweepRosterWait\(\),/],
  ]) assert.match(src, re, what + ' no longer awaits the shared reading');
  assert.match(src, /if \(!walk\) walk = autobalanceSweepDeps\(\{ readRoster: \(\) => sweepRosterPeek\(\) \}\);/, 'the usage poll plan does not peek the shared reading');
  // kosmos#8048: the ninth is the outside-agents read, which only reads; it must stay inside pollAfter, never a send.
  assert.match(src, /const outsideStep = \(next\) => outsideAgents\.pollAfter\(\{[\s\S]{0,400}?roster: \(\) => sweepRosterWait\(\),/, 'the outside-agents read lost its shared roster');
  assert.match(src, /const rows = fresh \? safeRoster\(\) : kept;/, 'the idle-retire rows lost their fresh/shared split');
  assert.equal([...src.matchAll(/idleRetireRows\(\{ fresh: false, kept: await sweepRosterWait\(\{ person: true \}\) \}\)/g)].length, 2, 'the idle-retire view (GET and PUT) does not read the shared reading');
  assert.match(src, /roster: \(\) => idleRetireRows\(\{ fresh: true \}\)/, 'the idle-retire sweep, which removes agents, does not read a fresh roster');
  assert.match(src, /const SWEEP_ROSTER_TTL_MS = 20 \* 1000;/);
});

test('their sends read a fresh roster, never the shared one', () => {
  assert.match(src, /deliver: \(session, text\) => chat\.deliver\(session, text, safeRoster\(\), undefined, undefined\)/);
  assert.match(src, /deliver: \(session, text\) => chat\.deliverAutomatic\(session, text, safeRoster\(\), undefined, undefined\)/);
  assert.match(src, /givePart\(projectId, n, partId, who, \{ assigner: true, roster: sendRoster\(\) \|\| roster, from, why \}\)/);   // kosmos#10949: why
  assert.match(src, /ask: \(session, text, roster\) => chat\.deliverAutomatic\(session, text, sendRoster\(\) \|\| roster\)/);
  assert.doesNotMatch(src, /deliver[A-Za-z]*\([^)]*sweepRoster\(\)/, 'CONTROL: no send takes the shared reading');
  // Review 2: the Assigner's sends share one fresh read per tick.
  assert.match(src, /const sendRoster = \(\) => \(freshAtSend === undefined \? \(freshAtSend = safeRoster\(\)\) : freshAtSend\);/);
});
