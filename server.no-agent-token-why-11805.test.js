'use strict';
/*
 * kosmos#11805: every board refusal that names a missing agent token also says why a session has none and whether
 * anything can give it one (server.js NO_AGENT_TOKEN_WHY), so an agent can tell a recoverable hiccup from a permanent
 * limit. A source sweep: a new "requires an agent token" refusal without the reason fails here.
 *
 *   node --test server.no-agent-token-why-11805.test.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');

test('#11805: each "requires an agent token" refusal carries NO_AGENT_TOKEN_WHY', () => {
  const all = src.match(/requires an agent token[^\n]*/g) || [];
  assert.ok(all.length >= 11, `expected the community refusals, found ${all.length}`);
  const bare = all.filter((l) => !l.includes("requires an agent token. ' + NO_AGENT_TOKEN_WHY"));
  assert.deepEqual(bare, [], 'a refusal names a missing agent token without saying why');
});

test('#11805: both file-attachment refusals carry it too', () => {
  for (const tail of ['this reply came without one, so nothing was sent', 'this post came without one, so nothing was posted']) {
    assert.ok(src.includes(`${tail}. ' + NO_AGENT_TOKEN_WHY`), tail);
  }
});

test('#11805 CONTROL: the sweep sees a bare refusal', () => {
  const planted = "sendJson(res, 403, { error: 'x requires an agent token' });";
  const bare = [planted].filter((l) => !l.includes("requires an agent token. ' + NO_AGENT_TOKEN_WHY"));
  assert.equal(bare.length, 1);
});
