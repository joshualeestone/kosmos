'use strict';
/* #5805 slice 2b: only the DM thread composer may be held; the terminal composer and the assistant bar post with
 * anyway: true, typed straight in as before, since they have no held state. (kosmos#11466: a held row shows nothing,
 * web.heldquiet-11466.test.js.)
 *   node --test web.limitdm-5805.test.js */
require('./test-support/tmpscope');   // #4273: this file's temp dirs are removed when it exits
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');

test('#5805 2b review 2: every non-automatic POST to a thread route says whether it may be held', () => {
  const posts = [...PAGE.matchAll(/encodeURIComponent\(([A-Za-z.]+)\) \+ '\/thread', \{[\s\S]{0,400}?body: JSON\.stringify\(([^)]*)\)/g)].map((m) => m[2]);
  assert.ok(posts.length >= 3, 'CONTROL: the thread POSTs were not found: ' + posts.length);
  const anyway = posts.filter((b) => /anyway: true/.test(b));
  assert.equal(anyway.length, 2, 'the terminal composer and the assistant bar must send anyway: true: ' + JSON.stringify(posts));
});

/* The page's own function, lifted out of index.html and run (not a copy of it). */
function lift(name, scope) {
  const m = PAGE.match(new RegExp('\\n(async )?function ' + name + '\\([\\s\\S]*?\\n\\}\\n'));
  assert.ok(m, 'CONTROL: ' + name + ' was not found in the page');
  const keys = Object.keys(scope);
  return new Function(...keys, m[0] + '\nreturn ' + name + ';')(...keys.map((k) => scope[k]));
}

test('#5948 review 1: a wake or handoff hello held because the agent is signed out says so, not that its usage reset', () => {
  const line = lift('wakeHeldLine', { quotaResetWords: () => 'later today' });
  const now = new Date().toISOString();
  const signin = line('Say hello yourself.', { held: true, heldBy: 'limit', heldFor: 'signin', limitReset: now, heldUntil: now });
  assert.equal(signin, 'Say hello yourself. It is signed out, so Kosmos sent nothing. Sign it in again first.');   // a held hello is not kept: no promise to send it later
  // CONTROL: the same hold without heldFor is the usage-limit sentence (limitReset now reads as passed).
  assert.match(line('Say hello yourself.', { held: true, heldBy: 'limit', limitReset: now, heldUntil: now }), /usage has reset/);
});
