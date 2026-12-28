'use strict';
/**
 * kosmos#5793: android/tools/play-promote.js against a stub Play Developer API.
 *
 * A local http server scripts the token, edits and tracks endpoints and records every
 * call, so the flow runs offline. The stub keeps per-track state: a commit applies the
 * edit's PUT, so the read-back sees what was committed. The arms: a commit moves the
 * versionCode and reads it back; --dry-run validates, deletes and never commits; a
 * versionCode the --from track does not hold is refused and the edit deleted; a failed
 * validate deletes the edit; a read-back that does not show the versionCode fails; bad
 * notes are refused before any call; and the token never reaches a log line.
 *
 *   node --test android.play-promote-5793.test.js
 */
require('./test-support/tmpscope'); // first, so every temp dir this file makes is contained and removed on exit
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { run, NOTES_MAX } = require('./android/tools/play-promote');

const ACCESS_TOKEN = 'stub-access-token-do-not-log-def456';
const PKG = 'io.kosmos.app';
const EDITS = `/androidpublisher/v3/applications/${PKG}/edits`;

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

/* opts.tracks: committed state, { name: [versionCode strings] }. opts.failOn: a path
   suffix that answers 403. opts.failDelete: every DELETE answers 500 (opts.failDeleteOf: only that edit id). opts.status: { track: release status } for GETs. opts.ignoreCommit: a commit answers 200 but changes nothing. */
async function stub(opts = {}) {
  const calls = [];
  const committed = { internal: ['7'], production: ['4'], ...(opts.tracks || {}) };
  const pending = {};
  let n = 0;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyBuf = Buffer.concat(chunks);
      const p = req.url.replace(/\?.*$/, '');
      calls.push({ method: req.method, path: p, bodyBuf, auth: req.headers.authorization || '' });
      const send = (obj, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (opts.failOn && p.endsWith(opts.failOn)) return send({ error: { message: 'stub denied' } }, 403);
      if (req.method === 'DELETE' && (opts.failDelete || (opts.failDeleteOf && p.endsWith(`/edits/${opts.failDeleteOf}`)))) return send({ error: { message: 'stub delete denied' } }, 500);
      if (p === '/token') return send({ access_token: ACCESS_TOKEN, expires_in: 3600 });
      if (req.method === 'POST' && p === EDITS) { n += 1; const id = `edit-${n}`; pending[id] = {}; return send({ id }); }
      let m = p.match(/\/edits\/([^/:]+)\/tracks\/([^/]+)$/);
      if (m && req.method === 'GET') {
        if (opts.readStatus && m[1] === 'edit-2') return send({ track: m[2], releases: [{ status: opts.readStatus, versionCodes: committed[m[2]] }] });
        const codes = (pending[m[1]] && pending[m[1]][m[2]]) || committed[m[2]] || [];
        const status = (opts.status && opts.status[m[2]]) || 'completed';
        return send({ track: m[2], releases: codes.length ? [{ status, versionCodes: codes }] : [] });
      }
      if (m && req.method === 'PUT') {
        const body = JSON.parse(bodyBuf.toString());
        pending[m[1]][m[2]] = body.releases.flatMap((r) => r.versionCodes);
        if (opts.status) delete opts.status[m[2]];
        return send(body);
      }
      m = p.match(/\/edits\/([^/:]+):(validate|commit)$/);
      if (m && req.method === 'POST') {
        if (m[2] === 'commit' && !opts.ignoreCommit) Object.assign(committed, pending[m[1]]);
        return send({});
      }
      m = p.match(/\/edits\/([^/:]+)$/);
      if (m && req.method === 'DELETE') { delete pending[m[1]]; return send({}); }
      res.writeHead(404); res.end('{}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'play-promote-test-'));
  const keyPath = path.join(dir, 'sa.json');
  fs.writeFileSync(keyPath, JSON.stringify({ client_email: 'kosmos-play@example.iam.gserviceaccount.com', private_key: privateKey, token_uri: `${base}/token` }));
  const notesPath = path.join(dir, 'notes.txt');
  fs.writeFileSync(notesPath, 'Notifications: Kosmos now tells you.\nPlus fixes.\n');
  return { base, calls, committed, keyPath, notesPath, dir, close: () => new Promise((r) => server.close(r)) };
}

function runTool(s, args, logs) {
  return run({
    argv: ['--notes-file', s.notesPath, ...args],
    resolveKeyPath: () => s.keyPath,
    apiBase: s.base,
    now: () => 1_700_000_000_000,
    log: (m) => logs.push(m),
  });
}
const seqOf = (s) => s.calls.map((c) => `${c.method} ${c.path.replace(EDITS, 'EDITS')}`);

test('commit: checks the from track, sets production with notes, commits, reads back', async () => {
  const s = await stub();
  const logs = [];
  try {
    const r = await runTool(s, ['--version-code', '7', '--name', '0.2.1'], logs);
    assert.deepEqual(seqOf(s), [
      'POST /token',
      'POST EDITS',
      'GET EDITS/edit-1/tracks/internal',
      'GET EDITS/edit-1/tracks/production',
      'PUT EDITS/edit-1/tracks/production',
      'POST EDITS/edit-1:validate',
      'POST EDITS/edit-1:commit',
      'POST EDITS',
      'GET EDITS/edit-2/tracks/production',
      'DELETE EDITS/edit-2',
    ]);
    const put = s.calls.find((c) => c.method === 'PUT');
    assert.deepEqual(JSON.parse(put.bodyBuf.toString()), {
      track: 'production',
      releases: [{ status: 'completed', versionCodes: ['7'], releaseNotes: [{ language: 'en-US', text: 'Notifications: Kosmos now tells you.\nPlus fixes.' }], name: '0.2.1' }],
    });
    assert.deepEqual(s.committed.production, ['7']);
    assert.deepEqual(r, { editId: 'edit-1', committed: true, readBack: ['7'] });
    const joined = logs.join('\n');
    assert.ok(!joined.includes(ACCESS_TOKEN), 'a log line leaked the access token');
    assert.ok(!joined.includes('PRIVATE KEY'), 'a log line leaked key material');
  } finally { await s.close(); }
});

test('--dry-run: validates, deletes the edit, never commits, production unchanged', async () => {
  const s = await stub();
  try {
    const r = await runTool(s, ['--version-code', '7', '--dry-run'], []);
    const seq = seqOf(s);
    assert.ok(!seq.some((x) => x.endsWith(':commit')), `a dry run committed: ${JSON.stringify(seq)}`);
    assert.deepEqual(seq.slice(-2), ['POST EDITS/edit-1:validate', 'DELETE EDITS/edit-1']);
    assert.deepEqual(s.committed.production, ['4']);
    assert.deepEqual(r, { editId: 'edit-1', committed: false });
  } finally { await s.close(); }
});

test('a versionCode the from track does not hold is refused, nothing is PUT, the edit is deleted', async () => {
  const s = await stub();
  try {
    await assert.rejects(runTool(s, ['--version-code', '8'], []), /track internal has no completed release of versionCode 8 \(it holds completed \[7\]\)/);
    const seq = seqOf(s);
    assert.ok(!seq.some((x) => x.startsWith('PUT')), 'it set a track for a versionCode it had refused');
    assert.equal(seq[seq.length - 1], 'DELETE EDITS/edit-1');
    assert.deepEqual(s.committed.production, ['4']);
  } finally { await s.close(); }
});

test('control for the refusal: the same run with a held versionCode does PUT', async () => {
  const s = await stub({ tracks: { internal: ['8'] } });
  try {
    await runTool(s, ['--version-code', '8'], []);
    assert.ok(seqOf(s).includes('PUT EDITS/edit-1/tracks/production'));
  } finally { await s.close(); }
});

test('a failed validate deletes the edit and commits nothing', async () => {
  const s = await stub({ failOn: ':validate' });
  try {
    await assert.rejects(runTool(s, ['--version-code', '7'], []), /returned 403/);
    const seq = seqOf(s);
    assert.ok(!seq.some((x) => x.endsWith(':commit')));
    assert.equal(seq[seq.length - 1], 'DELETE EDITS/edit-1');
  } finally { await s.close(); }
});

test('a commit that does not show on read-back fails', async () => {
  const s = await stub({ ignoreCommit: true });
  try {
    await assert.rejects(runTool(s, ['--version-code', '7'], []), /reads back 4 completed, not 7/);
    assert.equal(seqOf(s).slice(-1)[0], 'DELETE EDITS/edit-2', 'the read-back edit was left open');
  } finally { await s.close(); }
});

test('notes are refused before any call: empty, and one character over the limit', async () => {
  const s = await stub();
  try {
    fs.writeFileSync(s.notesPath, '  \n');
    await assert.rejects(runTool(s, ['--version-code', '7'], []), /are empty/);
    fs.writeFileSync(s.notesPath, 'x'.repeat(NOTES_MAX + 1));
    await assert.rejects(runTool(s, ['--version-code', '7'], []), new RegExp(`${NOTES_MAX + 1} characters`));
    assert.equal(s.calls.length, 0, 'a call was made before the notes were checked');
    fs.writeFileSync(s.notesPath, 'x'.repeat(NOTES_MAX));
    await runTool(s, ['--version-code', '7', '--dry-run'], []);
    assert.ok(s.calls.length > 0, 'notes at exactly the limit were refused');
  } finally { await s.close(); }
});

test('arguments: a non-digit versionCode, a missing notes file flag, and from equal to track are refused', async () => {
  const s = await stub();
  try {
    await assert.rejects(runTool(s, ['--version-code', '7a'], []), /--version-code <digits> is required/);
    await assert.rejects(run({ argv: ['--version-code', '7'], resolveKeyPath: () => s.keyPath, apiBase: s.base }), /--notes-file <path> is required/);
    await assert.rejects(runTool(s, ['--version-code', '7', '--from', 'production'], []), /--from and --track are both production/);
    assert.equal(s.calls.length, 0);
  } finally { await s.close(); }
});

test('a failed validate whose delete also fails reports the validate error, not the delete', async () => {
  const s = await stub({ failOn: ':validate', failDelete: true });
  const logs = [];
  try {
    await assert.rejects(runTool(s, ['--version-code', '7'], logs), /:validate returned 403/);
    assert.ok(logs.some((l) => l.startsWith('also could not delete edit edit-1')), `no line about the failed delete: ${JSON.stringify(logs)}`);
  } finally { await s.close(); }
});

test('control: a dry run whose delete fails is an error (nothing earlier to report)', async () => {
  const s = await stub({ failDelete: true });
  try {
    await assert.rejects(runTool(s, ['--version-code', '7', '--dry-run'], []), /DELETE .* returned 500/);
  } finally { await s.close(); }
});

test('a flag never takes the next flag as its value (an empty --name must not swallow --dry-run)', async () => {
  const s = await stub();
  try {
    await assert.rejects(runTool(s, ['--version-code', '7', '--name', '--dry-run'], []), /--name needs a value/);
    assert.equal(s.calls.length, 0);
    assert.deepEqual(s.committed.production, ['4']);
  } finally { await s.close(); }
});

test('a halted or draft release on the from track is not promoted', async () => {
  for (const status of ['halted', 'draft']) {
    const s = await stub({ status: { internal: status } });
    try {
      await assert.rejects(runTool(s, ['--version-code', '7'], []), new RegExp(`no completed release of versionCode 7 \\(it holds ${status}`));
      assert.ok(!seqOf(s).some((x) => x.startsWith('PUT')));
    } finally { await s.close(); }
  }
});

test('a staged or halted rollout on the target track is refused, and the run says what is there', async () => {
  for (const status of ['inProgress', 'halted', 'draft']) {
    const s = await stub({ status: { production: status } });
    const logs = [];
    try {
      await assert.rejects(runTool(s, ['--version-code', '7'], logs), /has a staged, halted or draft release/);
      assert.ok(logs.includes(`track production now: ${status} [4]`), JSON.stringify(logs));
      assert.ok(!seqOf(s).some((x) => x.startsWith('PUT')));
    } finally { await s.close(); }
  }
});

test('after a commit, a failed read-back delete is only a line: the run still succeeds', async () => {
  const s = await stub({ failDeleteOf: 'edit-2' });
  const logs = [];
  try {
    const r = await runTool(s, ['--version-code', '7'], logs);
    assert.deepEqual(r.readBack, ['7']);
    assert.ok(logs.some((l) => l.startsWith('could not delete read-back edit edit-2')));
  } finally { await s.close(); }
});

test('a failed read-back GET after a commit says committed', async () => {
  const s = await stub({ failOn: '/edit-2/tracks/production' });
  try {
    await assert.rejects(runTool(s, ['--version-code', '7'], []), /^Error: committed, but the read-back failed/);
  } finally { await s.close(); }
});

test('a failed commit says the outcome is unknown, never that nothing was published', async () => {
  const s = await stub({ failOn: ':commit' });
  const logs = [];
  try {
    await assert.rejects(runTool(s, ['--version-code', '7'], logs), /whether Google applied it is unknown/);
    assert.ok(!logs.some((l) => l.includes('nothing was published')), JSON.stringify(logs));
  } finally { await s.close(); }
});

test('the read-back counts only a completed release: a draft showing the versionCode fails', async () => {
  const s = await stub({ readStatus: 'draft' });
  try {
    await assert.rejects(runTool(s, ['--version-code', '7'], []), /reads back none completed, not 7/);
  } finally { await s.close(); }
});

test('the default key target is play-uploader, the name the fleet Mac secrets map uses', () => {
  const { DEFAULTS } = require('./android/tools/play-upload');
  assert.equal(DEFAULTS.keyTarget, 'play-uploader');
  const { parseArgs } = require('./android/tools/play-promote');
  assert.equal(parseArgs(['--version-code', '7', '--notes-file', 'n.txt']).keyTarget, 'play-uploader');
});

test('a halted release on the target is never told to be finished: the message says leave it halted', async () => {
  const s = await stub({ status: { production: 'halted' } });
  try {
    await assert.rejects(runTool(s, ['--version-code', '7'], []), (e) => /leave a halted one halted/.test(e.message) && !/finish or stop it/.test(e.message));
  } finally { await s.close(); }
});
