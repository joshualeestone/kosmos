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

const MIN = 60 * 1000;
const at = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');   // the list's own form, in UTC here

test('kosmos#9977: the agent list names the sign-in end for an agent the login notice names, and only for it', async () => {
  /* ann's card name is its display name, Annie; the notice names panes, so the match is by sessionName. zed's display
     name is "ann", the same string as ann's pane name: a lookup by card name would give zed ann's sign-in. */
  fleet.install([
    fleet.agent('ann', { state: 'idle', displayName: 'Annie' }),
    fleet.agent('bob', { state: 'idle' }),
    fleet.agent('zed', { state: 'idle', displayName: 'ann' }),
    fleet.stranger('cy', { state: 'idle' }),
  ]);
  /* The notice below also names cy, which the real producer never does (it keeps our own panes only): forced here, so
     the list's own ours-check is what keeps a stranger's row clean. */
  const cache = st._loginAdvCacheForTests();
  const ENDS = Date.now() + 2 * 24 * 60 * MIN;
  const adv = (o) => ({ ccd: null, account: null, agents: ['ann', 'cy'], service: 'Claude Code-credentials', expiresAt: ENDS,
    daysLeft: 1, expired: false, worksUntil: null, severity: 'urgent', provider: 'Claude', email: 'owner@example.com', names: ['Annie', 'cy'], dir: null, ...o });
  const seed = (list) => { cache.at = Date.now(); cache.gen = le.loginGeneration(); cache.value = list; };
  seed([adv({})]);
  const server = await srv.start(0);
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/api/agents/list';
    const look = async () => (await (await fetch(url)).json()).agents || [];
    const rowOf = (rows, n) => rows.find((a) => a.name === n);
    const textOf = (rows) => agentLines(rows).lines.join('\n');

    let rows = await look();
    for (const n of ['Annie', 'bob', 'ann', 'cy']) assert.ok(rowOf(rows, n), 'premise: ' + n + ' is listed: ' + JSON.stringify(rows.map((r) => r.name)));
    assert.equal(rowOf(rows, 'Annie').signinEndsAt, new Date(ENDS).toISOString());
    assert.equal(rowOf(rows, 'Annie').signinAccount, 'owner@example.com');
    assert.equal(rowOf(rows, 'Annie').signinEnded, undefined);
    assert.equal(rowOf(rows, 'bob').signinEndsAt, undefined, 'CONTROL: an agent the notice does not name says nothing');
    assert.equal(rowOf(rows, 'ann').signinEndsAt, undefined, 'an agent whose DISPLAY name is another agent\'s pane name gets nothing');
    assert.equal(rowOf(rows, 'cy').signinEndsAt, undefined, 'a session that is not ours gets nothing, though the notice names it');
    let text = textOf(rows);
    assert.ok(text.includes('Annie  ') && text.includes('\n  its sign-in (owner@example.com) ends at ' + at(ENDS) + '; after that it stops when its current access runs out, unless the person signs in again in Settings, AI Models'), text);
    assert.equal((text.match(/its sign-in/g) || []).length, 1, 'only one agent has a sign-in line: ' + text);

    // Ended, with its access still running: when it stops.
    const STOPS = Date.now() + 90 * MIN;
    seed([adv({ expiresAt: Date.now() - 10 * MIN, expired: true, daysLeft: -1, worksUntil: STOPS })]);
    rows = await look();
    assert.equal(rowOf(rows, 'Annie').signinEnded, true);
    assert.equal(rowOf(rows, 'Annie').signinWorksUntil, new Date(STOPS).toISOString());
    assert.match(textOf(rows), new RegExp('ended at .*; it stops at ' + at(STOPS) + ' unless the person signs in again in Settings, AI Models'));

    // Ended, its access gone too: it cannot work.
    seed([adv({ expiresAt: Date.now() - 10 * MIN, expired: true, daysLeft: -1, worksUntil: null })]);
    rows = await look();
    assert.equal(rowOf(rows, 'Annie').signinWorksUntil, undefined);
    assert.match(textOf(rows), /ended at .*; it cannot work until the person signs in again/);

    // The cached notice still says not expired, but its end has passed by the clock: the list says ended.
    seed([adv({ expiresAt: Date.now() - MIN, expired: false, daysLeft: 0 })]);
    rows = await look();
    assert.equal(rowOf(rows, 'Annie').signinEnded, true, 'an end already past is said as ended, whatever the cached flag says');
    assert.equal(rowOf(rows, 'Annie').signinStopUnknown, true);
    text = textOf(rows);
    assert.match(text, /ended at .*; it stops when its current access runs out, unless the person signs in again/);
    assert.doesNotMatch(text, /cannot work/, 'a notice not yet re-read does not know the agent has stopped: ' + text);

    // No notice at all: nobody gets a line.
    seed([]);
    rows = await look();
    assert.ok(rows.every((a) => a.signinEndsAt === undefined), JSON.stringify(rows));
  } finally {
    try { server.closeAllConnections(); server.close(); } catch { /* closed */ }
    fleet.restore && fleet.restore();
  }
});
