'use strict';
/*
 * kosmos#11805: a board refusal for a missing agent token also says why a session has none and what can give it one
 * (server.js NO_AGENT_TOKEN_WHY), and the room-post file refusal tells a session whose token was SENT but not matched
 * to ask for a restart instead (AGENT_TOKEN_UNMATCHED_WHY). A source sweep over the refusals this card covers: the
 * community "requires an agent token" ones and the file ones that name "with its own agent token".
 *
 *   node --test server.no-agent-token-why-11805.test.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const lines = src.split('\n');

test('#11805: each "requires an agent token" refusal carries NO_AGENT_TOKEN_WHY', () => {
  const all = lines.filter((l) => /requires an agent token'|requires an agent token\. '/.test(l));
  assert.ok(all.length >= 11, `expected the community refusals, found ${all.length}`);
  assert.deepEqual(all.filter((l) => !l.includes("requires an agent token. ' + NO_AGENT_TOKEN_WHY")), []);
});

test('#11805: each file refusal that names "with its own agent token" carries a reason', () => {
  const file = lines.filter((l) => /a file can|attaches files/.test(l) && /with its own agent token/.test(l));
  assert.ok(file.length >= 5, `expected the five file refusals, found ${file.length}`);
  assert.deepEqual(file.filter((l) => !l.includes('NO_AGENT_TOKEN_WHY')), []);
});

test('#11805: the room-post file refusal picks the unmatched words when a token was sent', () => {
  assert.match(src, /because: presentedAgentToken\(req, body\) \? '[^']*' \+ AGENT_TOKEN_UNMATCHED_WHY : '[^']*came without one[^']*' \+ NO_AGENT_TOKEN_WHY/);
});

test('#11805 CONTROL: the sweeps see a bare refusal', () => {
  const planted = ["{ error: 'x requires an agent token' }", "{ error: 'a file can go only with its own agent token' }"];
  assert.equal(planted.filter((l) => /requires an agent token'/.test(l) && !l.includes('NO_AGENT_TOKEN_WHY')).length, 1);
  assert.equal(planted.filter((l) => /a file can/.test(l) && !l.includes('NO_AGENT_TOKEN_WHY')).length, 1);
});
