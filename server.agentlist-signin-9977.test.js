'use strict';
process.env.TZ = 'UTC';   // the list prints this computer's time; the fixture is UTC
require('./test-support/tmpscope');
/* kosmos#9977: `kosmos agent list` says when an agent's sign-in ends, from the same login notice the page shows (status
   loginAdvisories, #3532). Measured on the second fleet Mac 12-04: the page's notice said "expires today" while the list
   showed the agent idle with its model and nothing else. Through the real route: an agent the notice names gets the date
   and the account; a control agent on another sign-in gets nothing; a session that is not ours, sharing a name the
   notice holds, gets nothing. */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-signin-9977-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_CONFIG_ROOT = path.join(SANDBOX, 'config');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_RELEASE_BASE = 'http://127.0.0.1:9/dist';   // never the real update server

const fleet = require('./test-support/fleet');
const srv = require('./server');
const st = require('./engine/status');
const le = require('./engine/loginexpiry');
const { agentLines } = require('./engine/clilists');

const ENDS = Date.parse('2026-12-05T11:40:00.000Z');

test('kosmos#9977: the agent list names the sign-in end for an agent the login notice names, and only for it', async () => {
  fleet.install([
    fleet.agent('ann', { state: 'idle' }),
    fleet.agent('bob', { state: 'idle' }),
    fleet.stranger('cy', { state: 'idle' }),
  ]);
  const cache = st._loginAdvCacheForTests();
  const seed = () => {
    cache.at = Date.now();
    cache.gen = le.loginGeneration();
    cache.value = [{ ccd: null, account: null, agents: ['ann', 'cy'], service: 'Claude Code-credentials', expiresAt: ENDS,
      daysLeft: 0, expired: false, worksUntil: null, severity: 'urgent', provider: 'Claude', email: 'owner@example.com', names: ['ann', 'cy'], dir: null }];
  };
  seed();
  const server = await srv.start(0);
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/api/agents/list';
    const got = await (await fetch(url)).json();
    const row = (n) => (got.agents || []).find((a) => a.name === n);
    assert.ok(row('ann') && row('bob'), 'premise: both of our agents are listed: ' + JSON.stringify(got));
    assert.equal(row('ann').signinEndsAt, new Date(ENDS).toISOString());
    assert.equal(row('ann').signinAccount, 'owner@example.com');
    assert.equal(row('ann').signinEnded, undefined);
    assert.equal(row('bob').signinEndsAt, undefined, 'CONTROL: an agent the notice does not name says nothing');
    const cy = row('cy');
    assert.ok(!cy || cy.signinEndsAt === undefined, 'a session that is not ours gets no sign-in line');
    const lines = agentLines(got.agents).lines.join('\n');
    assert.match(lines, /^ann .*\n {2}its sign-in \(owner@example\.com\) ends at 2026-12-05 11:40: the person can renew it by signing in again in Settings, AI Models$/m);
    assert.doesNotMatch(lines, /^bob .*\n {2}its sign-in/m);

    // An ended sign-in says it ended, and that the agent stops when its access runs out.
    cache.value = cache.value.map((a) => ({ ...a, expired: true, daysLeft: -1 }));
    cache.at = Date.now();
    const ended = await (await fetch(url)).json();
    const annEnded = ended.agents.find((a) => a.name === 'ann');
    assert.equal(annEnded.signinEnded, true);
    assert.match(agentLines(ended.agents).lines.join('\n'), /its sign-in \(owner@example\.com\) ended at 2026-12-05 11:40: it stops when its current access runs out/);

    // No notice at all: nobody gets a line.
    cache.value = [];
    cache.at = Date.now();
    const none = await (await fetch(url)).json();
    assert.ok(none.agents.every((a) => a.signinEndsAt === undefined), JSON.stringify(none.agents));
  } finally {
    try { server.closeAllConnections(); server.close(); } catch { /* closed */ }
    fleet.restore && fleet.restore();
  }
});
