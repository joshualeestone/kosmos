'use strict';
/*
 * kosmos#11805: a board refusal for a request that sent no agent token also says why a session has none and what can
 * give it one (server.js NO_AGENT_TOKEN_WHY). A token that was sent and not matched keeps the resolver's own words
 * (sendertoken NO_MATCH), as every other route answers it. A source sweep over the refusals this card covers: the
 * community "requires an agent token" ones and the file ones that name "with its own agent token".
 *
 *   node --test server.no-agent-token-why-11805.test.js
 */
require('./test-support/tmpscope'); // kosmos#9104: every suite test file requires it first
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert');

const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const lines = src.split('\n');

// Each sweep is a pair: which lines it covers, and whether a covered line is missing the sentence. The control below
// runs planted lines through these same functions.
const isCommunity = (l) => /requires an agent token'|requires an agent token\. '/.test(l);
const communityBare = (l) => !l.includes("requires an agent token. ' + NO_AGENT_TOKEN_WHY");
const isFile = (l) => /a file can|attaches files/.test(l) && /with its own agent token/.test(l);
const fileBare = (l) => !l.includes('NO_AGENT_TOKEN_WHY');

test('#11805: each "requires an agent token" refusal carries NO_AGENT_TOKEN_WHY', () => {
  const all = lines.filter(isCommunity);
  assert.ok(all.length >= 11, `expected the community refusals, found ${all.length}`);
  assert.deepEqual(all.filter(communityBare), []);
});

test('#11805: each file refusal that names "with its own agent token" carries it', () => {
  const file = lines.filter(isFile);
  assert.ok(file.length >= 5, `expected the five file refusals, found ${file.length}`);
  assert.deepEqual(file.filter(fileBare), []);
});

test('#11805: the room-post file refusal keeps the resolver\'s words when a token was sent and not matched', () => {
  assert.match(src, /because: presentedAgentToken\(req, body\) && postSender && postSender\.because \? postSender\.because : '[^']*came without one[^']*' \+ NO_AGENT_TOKEN_WHY/);
});

test('#11805 CONTROL: the sweeps see a bare refusal and pass a carried one', () => {
  const bareC = "{ error: 'x requires an agent token' }";
  const okC = "{ error: 'x requires an agent token. ' + NO_AGENT_TOKEN_WHY }";
  assert.ok(isCommunity(bareC) && communityBare(bareC));
  assert.ok(isCommunity(okC) && !communityBare(okC));
  const bareF = "{ error: 'a file can go only with its own agent token' }";
  const okF = "{ error: 'a file can go only with its own agent token. ' + NO_AGENT_TOKEN_WHY }";
  assert.ok(isFile(bareF) && fileBare(bareF));
  assert.ok(isFile(okF) && !fileBare(okF));
});
