'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9637: withAgentSortFields reads the room record ONCE per status poll, not once per agent. It walked every row
   for every agent, which was 3.8 million Date.parse calls per /api/status on a 45-agent board with a 70 MB log. These
   tests count the reads of each row's time, and check the answers against the old per-agent walk on a mixed record. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-agent-sort-9637-'));
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
const fleet = require('./test-support/fleet');
const { withAgentSortFields } = require('./server');

const NAMES = Array.from({ length: 12 }, (_, i) => `ag${i}`);
const board = fleet.install(NAMES.map((name) => fleet.agent(name, { displayName: name.toUpperCase(), state: 'idle' })));
test.after(() => {
  board.restore();
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

const card = (name) => Object.assign({}, board.card(name), { profile: {} });
const supplied = (roomRows) => ({ direct: {}, roomRows, births: [], workFor: () => ({ found: false }) });

/* A mixed record: posts by agents, the person's posts naming agents (some naming two, one naming nobody), direct
   messages, notes and refusals that count for nobody, a row with no time, a row with an unreadable time, and a null. */
function mixedRows(count) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const at = new Date(Date.UTC(2026, 10, 1) + ((i * 7919) % count) * 60000).toISOString();
    const who = NAMES[i % NAMES.length];
    const other = NAMES[(i * 5 + 3) % NAMES.length];
    switch (i % 9) {
      case 0: rows.push({ kind: 'post', operator: true, mentioned: [who, other], at }); break;
      case 1: rows.push({ kind: 'post', operator: false, from: who, at }); break;
      case 2: rows.push({ kind: 'message', from: who, to: other, at }); break;
      case 3: rows.push({ kind: 'note', from: who, at }); break;
      case 4: rows.push({ kind: 'refused', from: who, to: other, at }); break;
      case 5: rows.push({ kind: 'post', operator: true, mentioned: [], at }); break;
      case 6: rows.push({ kind: 'post', operator: false, from: who }); break;
      case 7: rows.push({ kind: 'message', from: who, at: 'not a time' }); break;
      default: rows.push(i % 2 ? null : { kind: 'post', operator: true, mentioned: [other], from: who, at });
    }
  }
  return rows;
}

/* The rule as it stood before #9637, kept here as the reference the new pass must agree with. */
function perAgentWalk(key, roomRows) {
  const at = (value) => { const n = Date.parse(value || ''); return Number.isFinite(n) ? n : null; };
  let mentionAt = null; let postAt = null;
  for (const row of roomRows) {
    const when = at(row && row.at);
    if (when === null) continue;
    if (row.kind === 'post' && row.operator === true && Array.isArray(row.mentioned) && row.mentioned.includes(key)) {
      if (mentionAt === null || when > mentionAt) mentionAt = when;
    }
    if ((row.kind === 'post' || row.kind === 'message') && row.operator !== true && row.from === key) {
      if (postAt === null || when > postAt) postAt = when;
    }
  }
  return {
    lastTalkedAt: mentionAt === null ? null : new Date(mentionAt).toISOString(),
    lastActiveAt: postAt === null ? null : new Date(postAt).toISOString(),
  };
}

test('#9637: every agent gets the same sort times as the old per-agent walk', () => {
  const rows = mixedRows(900);
  const out = withAgentSortFields(NAMES.map(card), supplied(rows));
  assert.equal(out.length, NAMES.length);
  let withTalk = 0; let withActive = 0;
  for (const row of out) {
    const want = perAgentWalk(row.sessionName || row.name, rows);
    assert.equal(row.lastTalkedAt, want.lastTalkedAt, `${row.name}: the person's latest mention`);
    assert.equal(row.lastActiveAt, want.lastActiveAt, `${row.name}: the agent's own latest post or message`);
    if (row.lastTalkedAt) withTalk += 1;
    if (row.lastActiveAt) withActive += 1;
  }
  // Control: the comparison is not between two columns of nulls.
  assert.ok(withTalk >= NAMES.length / 2 && withActive >= NAMES.length / 2, `talk ${withTalk}, active ${withActive}`);
});

test('#9637: each row time is read at most once, however many agents there are', () => {
  const plain = mixedRows(600);
  let reads = 0;
  const counted = plain.map((row) => {
    if (!row || !('at' in row)) return row;
    const copy = { ...row };
    const value = copy.at;
    delete copy.at;
    Object.defineProperty(copy, 'at', { enumerable: true, get() { reads += 1; return value; } });
    return copy;
  });
  const timed = counted.filter((row) => row && 'at' in row).length;
  withAgentSortFields(NAMES.map(card), supplied(counted));
  assert.ok(reads > 0, 'the counter sees the reads at all');
  assert.ok(reads <= timed, `${reads} reads of ${timed} row times for ${NAMES.length} agents: one pass, not one per agent`);
});
