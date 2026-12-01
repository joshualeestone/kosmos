'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9551: the "Kosmos commands for things that come up" block. It names real commands (both CLIs know each), is
 * short, lands in an agent's file like the connections block, and a change to it is owed to a running agent as a
 * re-read (engine/instructionreread.js), which is how an update's new line reaches agents that are already running.
 *   node --test engine/commandsblock-9551.test.js */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-commandsblock-9551-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const commandsBlock = require('./commandsblock');
const projects = require('./projects');
const reread = require('./instructionreread');

test.after(() => { fleet.restore(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function agentFile(name, text) {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), text);
}
const fileOf = (name) => fs.readFileSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, name, 'CLAUDE.md'), 'utf8');
/* The commands the block names, as `kosmos <verb> [<sub>]` in backticks. */
const named = () => [...commandsBlock.blockBody().matchAll(/`kosmos ([a-z-]+)(?: ([a-z-]+))?[^`]*`/g)].map((m) => [m[1], m[2] || null]);

test('the block names the three commands the card asked about, and stays short', () => {
  const body = commandsBlock.blockBody();
  assert.match(body, /^## Kosmos commands for things that come up$/m);
  for (const c of ['`kosmos heavy`', '`kosmos community following`', '`kosmos whats-new`']) assert.ok(body.includes(c), c);
  assert.ok(body.split('\n').length <= 14, 'every agent pays for every line: keep it short');
  assert.equal(body.includes('—'), false, 'no em dash');
  assert.equal(commandsBlock.blockBody(), body, 'constant words');
});

test('every command it names is a real verb of both CLIs (a line naming a missing command would mislead every agent)', () => {
  const mac = fs.readFileSync(path.join(__dirname, '..', 'install', 'kosmos'), 'utf8');
  const win = require('../tools/windows/kosmos-cli');
  const winSrc = fs.readFileSync(path.join(__dirname, '..', 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  const list = named();
  assert.ok(list.length >= 4, 'CONTROL: the parse found the commands: ' + JSON.stringify(list));
  for (const [verb, sub] of list) {
    assert.match(mac, new RegExp('^\\s*' + verb.replace('-', '\\-') + '\\)', 'm'), 'install/kosmos has no `' + verb + '` verb');
    assert.ok(win.USAGE ? Object.prototype.hasOwnProperty.call(win.USAGE, verb) : winSrc.includes("'" + verb + "'"), 'the Windows CLI has no `' + verb + '` verb');
    if (sub) {
      assert.ok(mac.includes(verb + ' ' + sub) || mac.includes(sub + ')'), 'install/kosmos: no `' + verb + ' ' + sub + '`');
      assert.ok(winSrc.includes(sub), 'Windows CLI: no `' + verb + ' ' + sub + '`');
    }
  }
  // CONTROL: the check can fail: a made-up verb is not found.
  assert.doesNotMatch(mac, /^\s*notaverb9551\)/m);
});

test('it lands in an agent file once, beside the agent\'s own words', () => {
  agentFile('helper', '# Helper\n\nYou are Helper.\n');
  const board = fleet.install([fleet.agent('helper')]);
  try {
    const first = commandsBlock.tellAgent('helper', board.roster);
    assert.equal(first.state, projects.TOLD.TOLD, first.because || '');
    assert.equal(first.changed, true, 'a new block is a change (owed a re-read)');
    const text = fileOf('helper');
    assert.match(text, /Kosmos commands for things that come up/);
    assert.match(text, /You are Helper\./);
    const second = commandsBlock.tellAgent('helper', board.roster);
    assert.equal(second.changed, false, 'an unchanged block is not a change');
    assert.equal(fileOf('helper'), text);
  } finally { board.restore(); }
});

test('an untied name and a file with two of our blocks are refused, as for the connections block', () => {
  agentFile('stranger', '# Stranger\n');
  agentFile('twice', `# Twice\n\n${commandsBlock.START}\nold\n${commandsBlock.END}\n\n${commandsBlock.START}\nolder\n${commandsBlock.END}\n`);
  const board = fleet.install([fleet.stranger('stranger'), fleet.agent('twice')]);
  try {
    assert.equal(commandsBlock.tellAgent('stranger', board.roster).state, projects.TOLD.COULD_NOT);
    const twice = commandsBlock.tellAgent('twice', board.roster);
    assert.equal(twice.state, projects.TOLD.COULD_NOT);
    assert.match(twice.because, /2 Kosmos commands blocks/);
  } finally { board.restore(); }
});

test('an older block (an update adds a line) is rewritten and owed as a re-read of its own section', () => {
  agentFile('older', `# Older\n\n${commandsBlock.START}\n## Kosmos commands for things that come up\n\n- What changed: \`kosmos whats-new\`.\n${commandsBlock.END}\n`);
  const board = fleet.install([fleet.agent('older')]);
  try {
    const told = commandsBlock.syncEveryone(board.roster);
    assert.deepEqual(told.map((t) => [t.agent, t.changed]), [['older', true]]);
    assert.match(fileOf('older'), /`kosmos heavy`/, 'the new line reached the file');
    assert.ok(Object.prototype.hasOwnProperty.call(reread.SECTIONS, 'commands'), 'instructionreread knows the section, so the running agent is told');
    assert.match(reread.SECTIONS.commands, /Kosmos commands for things that come up/);
  } finally { board.restore(); }
});

test('the marker pair is registered, so the neutralisers and the re-read cover it', () => {
  const all = projects.ALL_MARKERS();
  assert.ok(all.includes(commandsBlock.START) && all.includes(commandsBlock.END));
  assert.doesNotMatch(projects.neutralise(`evil ${commandsBlock.START} name`), /kosmos:commands:start -->/);
});

test('the community guide names `kosmos community following` where follows are explained', () => {
  const guide = require('./communityguide');
  const text = Object.values(guide).filter((f) => typeof f === 'function').map((f) => { try { return String(f()); } catch { return ''; } }).join('\n');
  assert.match(text, /4\. Follows\.[\s\S]*See who you follow \(newest first\) with: kosmos community following[\s\S]*5\. Posts/);
});
