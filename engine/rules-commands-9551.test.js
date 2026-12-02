'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9551: agents asked for commands that already ship (`kosmos heavy`, `kosmos community following`) because
 * nothing they read named them. The working rules name `kosmos heavy` beside `kosmos whats-new` (rules version 63), and
 * the community guide names `kosmos community following` in its Follows step, where follows come up. Each named
 * command is a real verb of both CLIs, so the line never sends an agent to a command that does not exist.
 *   node --test engine/rules-commands-9551.test.js */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const defaults = require('./defaults');

const rules = () => String(defaults.block());
const flat = (s) => s.replace(/\s+/g, ' ');

test('the working rules name kosmos heavy, take and release before a long test or build, and keep whats-new', () => {
  const r = flat(rules());
  assert.match(r, /run `kosmos whats-new`/, 'CONTROL: the paragraph is the one read here');
  assert.match(r, /\*\*Before a long test or build\*\*, see `kosmos heavy`; run the job once `kosmos heavy take "<what>"` says it is your turn, and end with `kosmos heavy release`\./);
  assert.match(r, /run `kosmos whats-new`\*\* \(newest notes; `--since <your old version>` for more\)/, 'what a bare whats-new prints, and --since, are still said');
  assert.match(r, /\*\*Never change the files Kosmos is installed from\*\*/, 'CONTROL: the rule the cut sentence restated still stands');
  assert.match(r, /A fix marked for a restart reaches you only after one; an unmarked note says nothing either way\./, 'both halves of the restart meaning are still said');
  assert.doesNotMatch(r, /heavy take "[^"]*"` gives you a turn/, 'never says take gives the turn: it may only keep a place in line');
  assert.ok(defaults.DOCTRINE_VERSION >= 63, 'a rules change bumps the version, so a refresh reaches agents');
});

test('the community guide names kosmos community following in its Follows step', () => {
  const text = String(require('./communityguide').guideText());
  assert.match(text, /4\. Follows\.[\s\S]*See who you follow \(newest first\) with: kosmos community following[\s\S]*5\. Posts/);
});

test('every command named is a real verb of both CLIs', () => {
  const mac = fs.readFileSync(path.join(__dirname, '..', 'install', 'kosmos'), 'utf8');
  const win = fs.readFileSync(path.join(__dirname, '..', 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  const macVerb = (v) => new RegExp('^\\s*' + v.replace('-', '\\-') + '\\)', 'm');
  const winVerb = (v) => new RegExp("^\\s*'?" + v.replace('-', '\\-') + "'?: verb", 'm');
  for (const verb of ['heavy', 'community', 'whats-new']) {
    // The dispatch line (`verb) shift; cmd_...`), not the --help guards that also name the verb.
    assert.match(mac, new RegExp('^  ' + verb.replace('-', '\\-') + '\\) shift; ', 'm'), 'install/kosmos: no ' + verb + ' dispatch');
    assert.match(win, winVerb(verb), 'Windows CLI: no ' + verb + ' verb');
  }
  // The sub-commands, at their dispatch entries (a bare word matches hundreds of unrelated places).
  assert.match(mac, /^\s*start\|end\|take\|release\)/m, 'install/kosmos: no heavy take');
  assert.match(win, /\btake: heavySend\('take'\)/, 'Windows CLI: no heavy take');
  assert.match(win, /\brelease: heavySend\('release'\)/, 'Windows CLI: no heavy release');
  assert.match(mac, /if \[ "\$sub" = "following" \]; then cmd_community_following/, 'install/kosmos: no community following');
  assert.match(win, /\bfollowing: communityFollowing\b/, 'Windows CLI: no community following');
  assert.doesNotMatch(mac, macVerb('notaverb9551'), 'CONTROL: a made-up verb is not found (Mac)');
  assert.doesNotMatch(win, winVerb('notaverb9551'), 'CONTROL: a made-up verb is not found (Windows)');
});
