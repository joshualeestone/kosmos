'use strict';
require('./test-support/tmpscope');
/* kosmos#9977 slice 3: `kosmos agent list` says when an agent's Claude Code was updated on disk and the agent still runs
   the old version until it restarts. Measured 12-04 on this Mac: 13 agents ran 2.1.336 while 2.1.337 was installed, and
   only each agent's own process said so. Through the real route, with the per-pane reader stubbed: an agent the reader
   finds behind gets both versions and one line; a control agent that is current gets nothing; a stranger the reader
   would also find behind gets nothing (the producer keeps our own panes only). */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-clientupdate-9977-'));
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
const { agentLines } = require('./engine/clilists');

test('kosmos#9977 slice 3: the agent list names a Claude Code update waiting for the restart, for our own agent only', async () => {
  fleet.install([
    fleet.agent('ann', { state: 'idle', displayName: 'Annie' }),
    fleet.agent('bob', { state: 'idle' }),
    fleet.stranger('cy', { state: 'idle' }),
  ]);
  const asked = [];
  const pids = new Map();
  st.setClientUpdateSeamsForTests({
    platform: 'darwin',   // the reader is macOS only; the route is the same everywhere
    alive: () => true,
    pidOf: (target) => { asked.push(target); const n = /^(\w+)/.exec(target)[1]; if (!pids.has(n)) pids.set(n, String(100 + pids.size)); return pids.get(n); },
    read: async (pid) => (pid === pids.get('ann') || pid === pids.get('cy') ? { running: '2.1.336', installed: '2.1.337' } : null),   // bob: current
  });
  const server = await srv.start(0);
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/api/agents/list';
    const look = async () => (await (await fetch(url)).json()).agents || [];
    const rowOf = (rows, n) => rows.find((a) => a.name === n);

    let rows = await look();
    for (const n of ['Annie', 'bob', 'cy']) assert.ok(rowOf(rows, n), 'premise: ' + n + ' is listed: ' + JSON.stringify(rows.map((r) => r.name)));
    // The reads run off the snapshot; the next look carries what landed.
    for (let i = 0; i < 50 && !(rowOf(rows, 'Annie') || {}).clientRunning; i++) { await new Promise((r) => setTimeout(r, 20)); rows = await look(); }
    assert.ok(asked.some((t) => /^ann\b/.test(t)), 'premise: ann\'s pane was read: ' + JSON.stringify(asked));
    assert.equal(asked.some((t) => /^cy\b/.test(t)), false, 'a stranger\'s pane is never read');
    assert.equal(rowOf(rows, 'Annie').clientRunning, '2.1.336');
    assert.equal(rowOf(rows, 'Annie').clientInstalled, '2.1.337');
    assert.equal(rowOf(rows, 'bob').clientRunning, undefined, 'CONTROL: a current agent says nothing');
    assert.equal(rowOf(rows, 'cy').clientRunning, undefined, 'a session that is not ours says nothing');
    const text = agentLines(rows).lines.join('\n');
    assert.ok(text.includes('\n  it runs Claude Code 2.1.336; 2.1.337 is installed and takes over when the agent restarts'), text);
    assert.equal((text.match(/it runs Claude Code/g) || []).length, 1, 'only one agent has the line: ' + text);
  } finally {
    st.setClientUpdateSeamsForTests(null);
    await new Promise((r) => server.close(r));
  }
});
