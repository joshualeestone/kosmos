'use strict';
/**
 * #570: /api/msg names its sender from a presented AGENT TOKEN, not only a pane.
 *
 * 🛑 A Windows agent has no tmux pane, and the msg/post/react routes were
 * pane-only, so `kosmos msg` from a Windows agent could never say who it was --
 * even carrying the per-run token its supervisor puts in its environment. Driven
 * through the real server and the real sendertoken store.
 *
 *   node --test server.agent-token-sender-570.test.js
 */
require('./test-support/tmpscope'); // kosmos#5334: this process's temp folders, removed when it exits
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agent-token-570-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agent-token-570-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agent-token-570-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agent-token-570-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-agent-token-570-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
/* kosmos#1651: DRY_RUN stops tmux WRITES; the roster is a READ and only TMUX_BIN
   redirects one, so the whole-sandbox guard requires it. */
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const messagesEngine = require('./engine/messages');
const chatEngine = require('./engine/chat');

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } }
});

async function postMsg(body, headers) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/msg`, {
    method: 'POST',
    headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

/* A board with leo and mara, and a chat runner that records what would be typed
   into mara's pane instead of reaching tmux. */
function boardWithTwo(t) {
  const board = fleet.install([fleet.agent('leo', { state: 'idle' }), fleet.agent('mara', { state: 'idle' })]);
  const sends = [];
  chatEngine.setRunner((args) => {
    sends.push(args);
    if (args[0] === 'display-message') return { ran: true, spawnFailed: false, status: 0, out: '2.1.212\t\t0\n', err: '' };
    return { ran: true, spawnFailed: false, status: 0, out: '', err: '' };
  });
  chatEngine.setDryRun(false);
  t.after(() => { messagesEngine.resetForTests(); chatEngine.setRunner(null); chatEngine.setDryRun(true); board.restore(); });
  return sends;
}

test('an agent with NO pane but a valid agent token is named as the sender', async (t) => {
  const sends = boardWithTwo(t);
  const tok = sendertoken.mint('leo').token;
  const r = await postMsg({ to: 'mara', text: 'from a windows agent', from_pane: '' }, { 'x-kosmos-agent-token': tok });
  assert.equal(r.status, 200);
  assert.equal(r.json.delivery.state, 'placed', 'the token-carrying send was not delivered: ' + (r.json.delivery.because || ''));
  // #3419: the body is PASTED (set-buffer -- <chunk>), not typed with send-keys;
  // the envelope rides in the pasted chunk(s).
  const pasted = sends.filter((a) => a[0] === 'set-buffer').map((a) => a[a.length - 1]).join('');
  assert.match(pasted, /colleague leo/, 'the envelope does not name the token\'s agent');
});

test('no token and no pane: the same refusal as before, untouched', async (t) => {
  boardWithTwo(t);
  const r = await postMsg({ to: 'mara', text: 'who am I', from_pane: '' });
  assert.equal(r.json.delivery.state, 'could_not');
  assert.match(r.json.delivery.because, /cannot tell which agent is sending this/);
});

test('a presented token that does not resolve is REFUSED, never swapped for the pane it came with', async (t) => {
  boardWithTwo(t);
  const r = await postMsg({ to: 'mara', text: 'spoof', from_pane: '%3' }, { 'x-kosmos-agent-token': '0'.repeat(64) });
  assert.equal(r.json.delivery.state, 'could_not', 'a bad credential fell back to the weaker pane path');
});

test('the post and react routes resolve a token sender through the same helper', () => {
  /* Their full path needs a project fixture; what matters here is that both
     routes consult the token BEFORE the pane, through senderFromAgentToken. The
     engine half (sendPost honouring a resolved sender) is tested directly below. */
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const post = src.slice(src.indexOf("pathname === '/api/post'"), src.indexOf("pathname === '/api/react'"));
  /* #1704 PR2: the route hands the token sender to sendRoomPostAsAgent (shared
     with the outbox drain), which refuses a token that did not resolve after the
     project check and otherwise passes it to sendPost. Pin both halves. */
  /* #6254 hoisted the token sender to `const postSender` (so the posted-notification seam can name the same
     poster) and hands it to sendRoomPostAsAgent as `sender`. Same call, same token-before-pane invariant; both
     halves pinned so a future change cannot quietly drop the token path. */
  assert.match(post, /const postSender = senderFromAgentToken\(req, body, roster\);/);
  assert.match(post, /sendRoomPostAsAgent\(\{[^}]*sender: postSender\b/);
  const shared = src.slice(src.indexOf('function sendRoomPostAsAgent('), src.indexOf('function agentBelongsToThisKosmos('));
  assert.match(shared, /if \(sender && !sender\.ok\) return \{ state: 'could_not', because: sender\.because \}/);
  assert.match(shared, /\(asynchronousDelivery \? messages\.sendPostAsync : messages\.sendPost\)\(\{[^}]*\bsender,/);
  const react = src.slice(src.indexOf("pathname === '/api/react'"), src.indexOf('/api/agent/:name/conversation'));
  assert.match(react, /senderFromAgentToken\(req, body, roster\) \|\| messages\.resolveSender/);
});

test('#2908: reply_expected threads route -> sendRoomPostAsAgent -> sendPost, AND the outbox drain forwards it', () => {
  /* Same wiring-assertion approach as the test above (a full room fixture is heavy; the behavior
     of replyExpected:false -> no-reply note is proven directly against sendPost in
     engine/messages.test.js). What this pins is the THREADING, including the outbox drain, which a
     blind review found dropping the field (a kept `kosmos post --no-reply` replayed on drain would
     otherwise be reply-required again and reopen the ack loop for the kept-agent case). */
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const post = src.slice(src.indexOf("pathname === '/api/post'"), src.indexOf("pathname === '/api/react'"));
  // The route validates reply_expected as a strict boolean (refuse non-boolean) and passes it through.
  assert.match(post, /^\s*if \('reply_expected' in body && typeof body\.reply_expected !== 'boolean'/m);
  assert.match(post, /^\s*replyExpected: body\.reply_expected/m);
  // The shared helper forwards it to sendPost.
  const shared = src.slice(src.indexOf('function sendRoomPostAsAgent('), src.indexOf('function agentBelongsToThisKosmos('));
  assert.match(shared, /\(asynchronousDelivery \? messages\.sendPostAsync : messages\.sendPost\)\(\{[^}]*\breplyExpected,/);
  // THE DRAIN forwards it too: this arm reds if deliverPost drops entry.body.reply_expected.
  const drain = src.slice(src.indexOf('deliverPost: (entry) =>'), src.indexOf('onExpired:'));
  assert.match(drain, /^\s*replyExpected: entry\.body\.reply_expected/m, 'the outbox drain must forward reply_expected, or a kept --no-reply post replays reply-required');
});

/* #7893 round 7: every wiring regex here is anchored to the start of a line (^\s*, /m), so a commented-out line
   no longer matches; unanchored, all of them passed with the wired lines prefixed by //. The #2908 arms above got
   the same anchor. */
test('#7893: reply_expected threads /api/msg -> messages.send, AND the outbox drain forwards it', () => {
  /* The same wiring-assertion approach as #2908 above; the envelope for replyExpected:false is proven against
     messages.send in engine/messages.test.js. This pins the threading, the drain included: a kept
     `kosmos msg --no-reply` that drains without the field reaches its recipient as an answer-me message. */
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const route = src.slice(src.indexOf("pathname === '/api/msg'"), src.indexOf("pathname === '/api/post'"));
  assert.ok(route.length > 0, 'the /api/msg route slice is empty: the anchors moved');
  assert.match(route, /^\s*if \('reply_expected' in body && typeof body\.reply_expected !== 'boolean'/m);
  assert.match(route, /^\s*replyExpected: body\.reply_expected/m);
  const drain = src.slice(src.indexOf('deliverMsg: (entry) =>'), src.indexOf('deliverPost: (entry) =>'));
  assert.ok(drain.length > 0, 'the deliverMsg slice is empty: the anchors moved');
  assert.match(drain, /^\s*replyExpected: entry\.body\.reply_expected/m, 'the outbox drain must forward reply_expected for a kept msg');
});

test('sendPost and send use a sender the route already resolved, and resolve from the pane otherwise', (t) => {
  /* The card comes from test-support/fleet, never typed by hand (fixture-discipline). */
  const board = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => board.restore());
  const card = board.roster.find((c) => c.sessionName === 'leo');
  const sent = messagesEngine.send({ sender: { ok: true, card }, to: 'nobody-by-this-name', text: 'x' }, []);
  assert.doesNotMatch(String(sent.because), /cannot tell which agent/, 'send ignored the resolved sender');
  const posted = messagesEngine.sendPost({ sender: { ok: true, card }, project: 'no-such', projectName: 'x', text: 'x' }, [], []);
  assert.doesNotMatch(String(posted.because), /cannot tell which agent/, 'sendPost ignored the resolved sender');
  const bare = messagesEngine.send({ to: 'x', text: 'x' }, []);
  assert.match(bare.because, /cannot tell which agent/, 'control: with no sender and no pane the old refusal stands');
});

test('msg, post and react: never exempt for a network peer or with NO credential; only with a valid header agent token (#4491)', () => {
  /* #4491 changed this invariant on purpose. msg and post pass the board-token gate ONLY with
     a valid agent token in the header (AGENT_TOKEN_ROUTES, checked at the gate), so an agent
     need not hold the person's credential. They must never join REMOTE_AGENT_ROUTES (a network
     peer) or LOOPBACK_AGENT_ROUTES (exempt before any token is checked). #4491 slice 2 added react,
     whose handler identifies the caller from the token. Community post stays out: it writes the public feed. AGENT_TOKEN_ROUTES is pinned exactly, so widening it is a deliberate
     edit here, never a silent one. */
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const lineOf = (set) => (src.match(new RegExp('const ' + set + ' = new Set\\(\\[[^\\]]*\\]\\)')) || [''])[0];
  for (const set of ['REMOTE_AGENT_ROUTES', 'LOOPBACK_AGENT_ROUTES']) {
    const line = lineOf(set);
    assert.ok(line, set + ' moved; this pin reads nothing');
    for (const route of ['/api/msg', '/api/post', '/api/react', '/api/whoami', '/api/community/post']) {
      assert.ok(!line.includes(route), route + ' is now exempt from the board token via ' + set);
    }
  }
  const agentOnly = lineOf('AGENT_TOKEN_ROUTES');
  assert.ok(agentOnly, 'AGENT_TOKEN_ROUTES moved; this pin reads nothing');
  const routes = (agentOnly.match(/'[^']+'/g) || []).map((q) => q.slice(1, -1)).sort();
  /* #4581 added the one READ, GET /api/projects/overview (`kosmos project list`): it writes nothing and answers
     every caller the same, so it has no caller to identify; every WRITE here still must. */
  /* #4491 slice 4 added two more READS (`kosmos agent roles`, `kosmos task list`). The task list is narrowed in its
     handler for a caller on its agent token alone (agentTokenOnlyCaller), as the room read in the patterns is. */
  /* #4491 slice 6 added `kosmos community read`: public writing, framed; its handler needs a token the board issued. */
  /* #5153 (Baron's review) added POST /api/undo/keep, a WRITE: its handler names a token-only caller
     (agentTokenOnlyCaller) and keeps copies for that agent's own sessions only (engine/undo.js keep onlyFor). */
  /* kosmos#5805 part 2 added POST /api/agent/reply-channel, a WRITE: its handler names the caller with processCaller and
     sets only that agent's own channel; no name in the body is read.
     Measured in server.reply-channel-5805.test.js. */
  /* #6071 added POST /api/toolfail, a WRITE (the report hook's digest of a failed tool call): its handler resolves the
     caller with resolveAgentSender, token first, exactly as POST /api/report does, and counts only for that agent. */
  /* kosmos#6506 ruling 3 added GET /api/tasks/mine, a READ: its handler identifies the caller from the header
     token (sendertoken.resolveName) and returns ONLY that agent's own open tasks across its projects, refusing a
     missing/unknown/ambiguous token and never reading a name from the request; measured in
     server.tasks-mine-6506.test.js. */
  /* kosmos#7748 added GET /api/agents/list, a READ of each agent's name, role, card word and any stuck-state times (kosmos#8288), never their content, measured in
     server.guide-hidden-3739.test.js and server.agent-token-gate-4491.test.js. */
  /* kosmos#7989 slice 2 added GET /api/project-file/who, a READ of one project file's record (existence, modification
     time, the agents last seen and owning it), nothing outside every project folder; measured in server.filewho-7989.test.js. */
  /* kosmos#8519 added GET /api/connections/found, a READ of what agents found about a connection's actions (the disk
     only, never a live check), and POST /api/connections/found, a WRITE whose handler resolves the caller with
     resolveAgentSender, token first, exactly as POST /api/toolfail does, and never reads a name from the body;
     measured in server.connfound-8519.test.js. */
  /* kosmos#8961 added POST /api/msg/status, a READ (POST only to carry the id and the pane as /api/msg does): its handler
     resolves the caller with resolveAgentSender, token first, answers only the message's sender, and
     returns times and ids, never the message text; measured in server.msg-status-8961.test.js. */
  /* kosmos#9217 added GET /api/heavy, a READ of the heavy jobs agents said are running (agent, label, pid, since), and
     POST /api/heavy, a WRITE whose handler names the caller with processCaller, as POST /api/agent/reply-channel does:
     a token exactly, else the pane the body gives (as given), so a local caller that can name an agent's pane can
     record or end a job as that agent, as it can set that agent's reply channel. server.heavy-9217.test.js has the arms. */
  /* kosmos#9488 added GET /api/find, a READ of file names and places: its handler names a token-only caller
     (agentTokenOnlyCaller) and gives it only its own Files and the projects it is on (tokenOnlyOnProject), refuses one
     it cannot name, and is closed to remote sessions and other sites; measured in server.find-9488.test.js. */
  /* kosmos#9496 added POST /api/agents/check, a WRITE that sends each other running agent one FYI in the caller's own name,
     and POST /api/agents/check/status, a READ for that caller only: the handler resolves the caller with resolveAgentSender,
     token first; measured in server.agent-check-9496.test.js. */
  /* kosmos#9761 added GET /api/projects/find, a READ of folder names on this computer and a few files in each (.git/config,
     lockfiles, whether a CLAUDE.md is there), never contents, never Desktop, Documents or Downloads: its handler names a
     token-only caller (agentTokenOnlyCaller), refuses one it cannot name, tells it only the Kosmos projects it is on
     (tokenOnlyOnProject), and is closed to remote sessions and other sites; measured in server.project-find-9761.test.js. */
  /* kosmos#9836 added GET /api/attachments/allowance, a READ of the caller's own attachment total: its handler names the
     caller only from its own header token (agentTokenCaller, as GET /api/tasks/mine), refuses a call with none or one it
     cannot name, reads no name from the request, and is closed to remote sessions and other sites; measured in
     server.attachallow-9836.test.js. */
  /* kosmos#10272 added POST /api/feedback/run, a WRITE and a READ of the caller's OWN feedback report and day (the
     `kosmos feedback` verbs write, note, show and day, for a session whose sandbox cannot run them): its handler takes
     the caller only from its own header token (resolveAgentSender with no body, so no pane and no name is read),
     refuses a call with none or one it cannot name, runs the verbs with that token alone, and is closed to remote
     sessions and other sites; measured in server.feedback-run-10272.test.js. */
  /* kosmos#11022 added GET /api/teams/seeded, a READ of the ready-made teams and modules as the signature-checked
     catalogue gives them (`kosmos agent teams`): the product's own text, as GET /api/roles is, with no caller named and
     nothing of a person's in it; the one team's detail and the POST that makes a team stay behind the board token.
     Measured in server.agent-teams-11022.test.js. */
  /* kosmos#11037 added GET /api/remind, a READ of the caller's OWN reminders, and POST /api/remind and
     /api/remind/cancel, WRITES to them only: the handler takes the caller only from its own header token
     (resolveAgentSender with no body, so no pane and no name is read), refuses a call with none or one it cannot name,
     and is closed to remote sessions and other sites; measured in server.remind-11037.test.js. */
  assert.deepEqual(routes, ['GET /api/agents/list', 'GET /api/attachments/allowance', 'GET /api/community/read', 'GET /api/connections/found', 'GET /api/find', 'GET /api/heavy', 'GET /api/project-file/who', 'GET /api/projects/find', 'GET /api/projects/overview', 'GET /api/remind', 'GET /api/roles', 'GET /api/tasks', 'GET /api/tasks/mine', 'GET /api/teams/seeded', 'POST /api/agent/reply-channel', 'POST /api/agents/check', 'POST /api/agents/check/status', 'POST /api/connections/found', 'POST /api/feedback/run', 'POST /api/heavy', 'POST /api/msg', 'POST /api/msg/status', 'POST /api/post', 'POST /api/react', 'POST /api/remind', 'POST /api/remind/cancel', 'POST /api/toolfail', 'POST /api/undo/keep', 'POST /api/whoami'],
    'AGENT_TOKEN_ROUTES changed: every write added here must be checked to identify its caller from the header token');
  /* #4491 slice 3: the parameterized routes, pinned exactly like the set. */
  const patterns = (src.match(/const AGENT_TOKEN_ROUTE_PATTERNS = \[[^\n]*\];/) || [''])[0];
  /* #4914 added `assign` to the task verbs: its handler identifies the caller from the token (processCaller) and refuses
     an agent not on the project (notOnProjectRefusal), measured in server.task-assign-4914.test.js. */
  /* #5300 added `role`, a WRITE: its handler identifies the caller with processCaller (token, else pane), sets only that
     agent's own role, and refuses an agent not on the project (projects.setRoleHere), measured in
     server.project-role-5300.test.js. */
  /* kosmos#4787 added `repeat` and `ran`, both WRITES: the handler identifies the caller from the header token first
     (senderFromAgentToken, else the pane), refuses an agent not on the project (projectHasAgent) and refuses a caller it
     cannot name (403), measured in server.task-repeat-4787.test.js. */
  /* #5293 review 1 added POST /api/agent/<name>/instruction-add, a WRITE that only HOLDS a proposal (the person applies
     it on the page, a person-only route): its handler names the caller with resolveAgentSender, header token first, and a
     token that resolves wins over any pane in the body (server.instradd-5293.test.js, the enforcing-board arm). */
  /* #5152 added `done-when`, a WRITE: its handler identifies the caller with processCaller (header token first, a token
     that does not resolve is refused) and refuses an agent not on the project (notOnProjectRefusal), measured in
     server.task-donewhen-5152.test.js (the member and non-member arms, enforcement on). */
  /* #4475 step 3 added DELETE .../removal: its handler identifies the caller from the token (agentTokenOnlyCaller) and
     refuses any target the caller did not create, and any `?force`, measured in server.agent-remove-4475.test.js. */
  /* #5874 added GET .../task/<n>/activity (`kosmos task activity`), a READ of one task's conversation: its handler names
     a token-only caller (agentTokenOnlyCaller) and refuses one that is not on the project (tokenOnlyOnProject), measured
     in server.task-activity-5874.test.js. */
  /* kosmos#10592 added `review`, a WRITE that records one review row: its handler identifies the caller with processCaller
     (header token first, a token that does not resolve is refused), refuses one it cannot name (403), and refuses an agent
     not on the project (notOnProjectRefusal). Measured in server.task-review-10592.test.js. */
  /* #6994 added the records: the READ (GET .../records, `kosmos records`) names a token-only caller
     (agentTokenOnlyCaller) and refuses one that is not on the project (tokenOnlyOnProject), as task activity does; the
     WRITES (POST .../records, .../remove, .../label) identify the caller with processCaller (header token first) and
     refuse an agent not on the project (notOnProjectRefusal). Measured in server.records-6994.test.js. */
  /* kosmos#11035 added room `pin` and `unpin`, WRITES: the handler identifies the caller with processCaller (header token
     first, a token that does not resolve is refused) and refuses an agent not on the project (notOnProjectRefusal),
     measured in server.room-pins-11035.test.js. */
  /* kosmos#11115 added a direct conversation's `pin` and `unpin`, WRITES: the handler identifies the caller with
     processCaller (header token first, a token that does not resolve is refused) and refuses an agent that is not the
     conversation's own agent, measured in server.chat-pins-11115.test.js. */
  /* kosmos#11838 added a project's quiet windows, GET and POST .../quiet: the READ (a merge or push helper's check)
     names a token-only caller (agentTokenOnlyCaller) and refuses one that is not on the project (tokenOnlyOnProject); the
     WRITE (set or end a window) identifies the caller with processCaller (header token first, a token that does not
     resolve is refused) and refuses an agent not on the project (notOnProjectRefusal). Measured in
     server.quietwindow-11838.test.js. */
  assert.equal(patterns, 'const AGENT_TOKEN_ROUTE_PATTERNS = [/^GET \\/api\\/project\\/[^/]+\\/records$/, /^POST \\/api\\/project\\/[^/]+\\/records(?:\\/(?:remove|label))?$/, /^GET \\/api\\/project\\/[^/]+\\/task\\/\\d+\\/activity$/, /^POST \\/api\\/agent\\/[^/]+\\/instruction-add$/, /^POST \\/api\\/project\\/[^/]+\\/role$/, /^POST \\/api\\/project\\/[^/]+\\/room\\/(?:pin|unpin)$/, /^POST \\/api\\/agent\\/[^/]+\\/thread\\/(?:pin|unpin)$/, /^POST \\/api\\/project\\/[^/]+\\/task\\/\\d+\\/(?:message|built|close|assign|repeat|ran|told|done-when|check|text|review)$/, /^POST \\/api\\/project\\/[^/]+\\/tasks$/, /^GET \\/api\\/project\\/[^/]+\\/overview$/, /^GET \\/api\\/project\\/[^/]+\\/room$/, /^DELETE \\/api\\/agent\\/[^/]+\\/removal$/, /^(?:GET|POST) \\/api\\/project\\/[^/]+\\/quiet$/];',
    'AGENT_TOKEN_ROUTE_PATTERNS changed: every WRITE a pattern admits must identify its caller from the header token, and every read of people\'s work must be narrowed to the caller\'s own projects (agentTokenOnlyCaller)');
  assert.match(src, /const agentTokenRoute = \(key\) => AGENT_TOKEN_ROUTES\.has\(key\) \|\| AGENT_TOKEN_ROUTE_PATTERNS\.some\(/, 'the route check no longer reads the set and the patterns');
  assert.match(src, /agentTokenRoute\([^)]*\) && agentTokenOk\(req\)/, 'the agent-token exemption no longer requires a valid token');
  /* Slice 4: both narrowed reads ask who came through on a token alone; #4475 added the removal route as a third, and
     #5874 the task activity read as a fourth, #6994 the records read as a fifth, #9488 the find read as a sixth, kosmos#9761 the project-find read as a seventh, kosmos#9843 the overview's list of files (names and first lines) as an eighth, kosmos#11838 the quiet windows read as a ninth. Nine call sites, so dropping one is
     an edit here. */
  assert.equal((src.match(/const tokenOnly = agentTokenOnlyCaller\(req\);/g) || []).length, 9, 'the room, task list, task activity, records, find, project-find, overview-files and quiet-window reads and the removal no longer all narrow a token-only caller');
  /* #4491 slice 3: a network peer stays refused on the pattern routes too: remoteWriteGuard reads only the exact
     REMOTE_AGENT_ROUTES set, never the agent-token set or its patterns, and that set names no task route. */
  const guard = (src.match(/function remoteWriteGuard\([^)]*\) \{[\s\S]*?\n\}/) || [''])[0];
  assert.ok(guard, 'remoteWriteGuard moved; this pin reads nothing');
  assert.match(guard, /REMOTE_AGENT_ROUTES\.has\(/, 'remoteWriteGuard no longer reads REMOTE_AGENT_ROUTES');
  assert.doesNotMatch(guard, /agentTokenRoute|AGENT_TOKEN_ROUTE/, 'remoteWriteGuard now admits agent-token routes to network peers');
  assert.doesNotMatch(lineOf('REMOTE_AGENT_ROUTES'), /\/task\//, 'a task route is now open to network peers');
});
