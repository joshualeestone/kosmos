'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #1903, driven through the real POST /api/agents route.
 *
 * 🛑 A real tester created a fresh Claude agent that reported created, ran, and
 * 401'd on its first turn, because create points the agent at the chosen
 * account's config dir and never checked the credential there was live. The
 * route now live-checks the account first (create.accountConnectable) and
 * REFUSES a positively-dead sign-in before writing anything. This proves the
 * WIRING end-to-end: a dead account is refused with the remedy AND no agent is
 * made; a live account still creates. The one faked boundary is Claude's real
 * `claude -p` liveness call via create.setClaudeProbe (the module's own seam, #1916).
 *
 * 🛑 Sandboxes every root the create route writes to (the fixture-discipline
 * rule), and DRY_RUN + fake bins so no launchd job or tmux write escapes.
 */
const SKIP_FAKE_RUNNER = require('./test-support/skip-on-win32').skipOnWin32('it stands in the agent runner with a shell script named as the real program, which Windows cannot run by name, so the board finds no runner there; the route exists on Windows, so its coverage there is owed on kosmos#9262');   // kosmos#8378
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-create-live-1903-'));
const HOME = path.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.HOME = HOME;
process.env.AGENT_WORKFORCE_HOME = HOME;
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'kosmos-projects');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(os.tmpdir(), 'aw-cl1903-claude-' + process.pid + '.json');
delete process.env.AGENT_WORKFORCE_CODEX_HOME;
delete process.env.CODEX_HOME;

// A known DEFAULT Claude account (record beside ~/.claude), so accountConnectable
// resolves it and the only variable is what its live check answers.
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'default@example.com' } }));
fs.mkdirSync(path.join(HOME, '.claude', 'projects'), { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, server } = require('./server');
const create = require('./engine/create');
create.setProbeRealHomeForTests(HOME);   // kosmos#9082 review 3: this sandbox's HOME stands for the real home

let base;
test.before(async () => { await start(0); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => {
  try { server.closeAllConnections(); server.close(); } catch { /* going away */ }
  create.setClaudeProbe(null);
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

async function post(body) {
  const res = await fetch(base + '/api/agents', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  let json = null; try { json = await res.json(); } catch { json = null; }
  return { status: res.status, json };
}

test('#1903: POST /api/agents REFUSES a create on a dead-sign-in account, names the remedy, and makes no agent', async () => {
  create.setClaudeProbe(async () => ({ exitCode: 1, out: 'Please run /login · API Error: 401 OAuth access token has expired.' }));
  try {
    const r = await post({ name: 'deadborn', role: 'pm' });
    assert.equal(r.status, 400, 'a create on a dead account was not refused: ' + JSON.stringify(r.json));
    assert.match(r.json.error || '', /sign-in is not working/);
    assert.match(r.json.error || '', /sign that account in again from Settings, AI Models/i);   // #5114
    // #9701: the refusal names itself with a code, so the promote gate routes on it rather than on the words above.
    assert.equal(r.json.code, 'sign_in');
    /* 🔑 AND createAgent WAS NEVER REACHED. `create.plistPath` existence is
       vacuous here (DRY_RUN writes no plist either way), so this keys on the
       birth log instead: createAgent records a birth for EVERY create it runs
       (success or its own refusal), even under DRY_RUN, so the absence of a
       'deadborn' birth proves the route returned before createAgent. If the gate
       were removed, the create would proceed, recordBirth would fire, and this
       assertion would fail. */
    assert.ok(!create.createdLog().some((e) => e.name === 'deadborn'),
      'the refused create still reached createAgent (a birth was recorded for it)');
  } finally { create.setClaudeProbe(null); }
});

test('#1903 CONTROL: a create on a CONNECTED account is not blocked by the gate', async () => {
  create.setClaudeProbe(async () => ({ exitCode: 0, out: 'ok' }));
  try {
    const r = await post({ name: 'liveborn', role: 'pm' });
    // The create may still succeed or fail downstream for other reasons, but it
    // must NOT be the liveness refusal -- the gate let a live account through.
    assert.doesNotMatch((r.json && r.json.error) || '', /sign-in is not working/,
      'a CONNECTED account was refused by the liveness gate: ' + JSON.stringify(r.json));
    /* And it actually reached createAgent -- a birth was recorded for 'liveborn'.
       This is the positive control for the refuse test's absence assertion: it
       proves recordBirth fires for a passed gate, so the missing 'deadborn' birth
       there means something. */
    assert.ok(create.createdLog().some((e) => e.name === 'liveborn'),
      'a connected-account create did not reach createAgent: ' + JSON.stringify(r.json));
  } finally { create.setClaudeProbe(null); }
});

/* kosmos#9031, caught by 0.8.23's promote gate: the gate's probe named the default account's folder (CLAUDE_CONFIG_DIR), and
   Claude Code then read another Keychain entry than the one the plain login is in. kosmos#9082 probes the default as its
   agents run (unset, or the tmux server's pinned folder), so the test below holds the probe to that. */
test('kosmos#9082: a signed-in DEFAULT account is probed UNSET, the login its agents use, and is not refused', { skip: SKIP_FAKE_RUNNER }, async () => {
  /* The fake claude answers as Claude Code does: with CLAUDE_CONFIG_DIR set it reads another Keychain entry and says
     "Not logged in" (0.8.23's promote gate, #9031's words now back in the dead list); unset, it answers ok. It records
     the variable and the USER it was given. The second arm takes USER and LOGNAME out of the board's environment (#3136's
     likely cause) and the probe must fill them from the operating system (create.fillLoginIdentity). */
  create.setClaudeProbe(null);
  const bin = path.join(SANDBOX, 'claude-no-entry');
  const seen = path.join(SANDBOX, 'claude-no-entry.seen');
  fs.writeFileSync(bin, '#!/bin/sh\nprintf "%s %s\\n" "${CLAUDE_CONFIG_DIR-unset}" "${USER-nouser}" >> "' + seen + '"\n'
    + 'if [ -n "${CLAUDE_CONFIG_DIR:-}" ]; then echo "Not logged in · Please run /' + 'login"; exit 1; fi\n'
    + 'if [ -z "${USER:-}" ]; then echo "Not logged in · Please run /' + 'login"; exit 1; fi\necho ok\n', { mode: 0o755 });
  const was = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  const wasUser = process.env.USER; const wasLog = process.env.LOGNAME;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = bin;
  try {
    const r = await post({ name: 'plainlogin', role: 'pm' });
    assert.doesNotMatch((r.json && r.json.error) || '', /sign-in is not working/, 'an ordinary default login was refused: ' + JSON.stringify(r.json));
    let asked = fs.readFileSync(seen, 'utf8').trim().split('\n');
    assert.deepEqual(asked.map((l) => l.split(' ')[0]), ['unset'], 'CONTROL: the real probe did not run, or named the default folder again: ' + asked);
    // Second arm: no USER or LOGNAME in the board's environment.
    fs.writeFileSync(seen, '');
    delete process.env.USER; delete process.env.LOGNAME;
    const r2 = await post({ name: 'plainlogin2', role: 'pm' });
    assert.doesNotMatch((r2.json && r2.json.error) || '', /sign-in is not working/, 'a default login was refused when the board had no USER: ' + JSON.stringify(r2.json));
    asked = fs.readFileSync(seen, 'utf8').trim().split('\n');
    assert.deepEqual(asked, ['unset ' + require('node:os').userInfo().username], 'the probe did not fill USER from the operating system: ' + asked);
  } finally {
    process.env.AGENT_WORKFORCE_CLAUDE_BIN = was;
    if (wasUser === undefined) delete process.env.USER; else process.env.USER = wasUser;
    if (wasLog === undefined) delete process.env.LOGNAME; else process.env.LOGNAME = wasLog;
  }
});
