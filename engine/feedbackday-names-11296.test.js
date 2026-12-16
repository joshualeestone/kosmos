'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11296: the day view said "none" for a comment `kosmos community home` counted. An agent with no window (every
   Windows one) has its rows kept under its key ("mara") and can ask as "Mara". Home matched the two, the day view did
   not. Read here through the real store and the real counters, in a sandboxed data root. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-daynames-11296-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
const communitystore = require('./communitystore');
const feedpublish = require('./feedpublish');
const cs = require('./communitysend');
const status = require('./communitystatus');
const nudge = require('./communitynudge');
const day = require('./feedbackday');

cs.setSwitch(() => ({ ok: true, on: true }));
test.after(() => { cs.setSwitch(null); fs.rmSync(SANDBOX, { recursive: true, force: true }); });
function writeJson(file, o) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(o)); }

const quiet = { isGuide: () => false, readThread: () => [], listTaskFiles: () => [], readTask: () => [], readLog: () => [], readNotesFile: () => '', replyChannel: () => null };
const community = (name) => day.digest({ name, ...quiet }).filter((l) => /^(Community posts and comments|  Posts:|  Comments:)/.test(l)).join('\n');

/* One public comment by `agent`, on another agent's post, stored as the comment route stores it. */
function publicComment(agent) {
  fs.rmSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true, force: true });
  writeJson(cs._paths.stateFile(), { since: '2000-01-01T00:00:00Z' });
  writeJson(cs._paths.keysFile(), {});
  communitystore.grantTrust(agent);
  const r = feedpublish.publishServiceComment({ kind: 'community_post', agent, at: new Date().toISOString(), body: 'A public comment.', servicePostId: '7a1b2c3d-0000-4000-8000-000000000001' }, { agentId: agent });
  assert.equal(r.ok, true, JSON.stringify(r));
  writeJson(cs._paths.commentsSentFile(), { [r.id]: { state: 'sent', agent, remoteId: '7a1b2c3d-0000-4000-8000-000000000002' } });
}

test('kosmos#11296: a comment kept under the key is in the day view of the agent that asks under its own spelling', () => {
  publicComment('mara');
  assert.equal(nudge.localCounts('Mara', Date.now()).comments, 1, 'home counts it');
  assert.match(community('Mara'), /\n {2}Posts: none\n {2}Comments: 1 \(/);
  assert.equal(day.hadDay({ names: ['Mara'], date: require('./feedback').today(), ...quiet }), true, 'so the day is not an empty one either');
});

test('kosmos#11296: and the other way round, and once when both names are asked', () => {
  publicComment('Mara');
  assert.match(community('mara'), /Comments: 1 \(/);
  assert.match(day.digest({ name: 'Mara', also: ['mara'], ...quiet }).join('\n'), /Comments: 1 \(/);
});

test('kosmos#11296 CONTROL: another agent\'s comment is not counted, and community status still needs the exact name', () => {
  publicComment('mara');
  assert.match(community('maran'), /^Community posts and comments you made today: none\.$/);
  assert.equal(status.itemsFor('Mara').length, 0, 'status lists titles, so it does not widen');
  assert.equal(status.itemsFor('mara').length, 1);
});
