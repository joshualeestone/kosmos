/**
 * #1903: create must not hand a new agent an account that cannot sign in.
 *
 * 🛑 THE INCIDENT. A real tester created a fresh Claude agent that reported
 * created, ran, received its first message, and 401'd on its first API call
 * ("OAuth access token has expired"), because create points an agent at the
 * chosen account's config dir and never checked the credential there was live.
 * `create.accountConnectable` is the create-time gate (the #1315 template): it
 * refuses ONLY a positively-confirmed dead sign-in and proceeds on connected,
 * unconfirmable, or unresolvable.
 *
 * The two external boundaries are faked with each module's OWN seam
 * (`create.setClaudeProbe` for Claude's real `claude -p` liveness call (#1916),
 * `openaiaccounts.setFetcher` for OpenAI's `/v1/models`) -- never the real
 * network, and no credential value is ever written or asserted.
 *
 * 🛑 Seals AGENT_WORKFORCE_HOME and the codex roots BEFORE requiring anything,
 * the suite rule: an unsealed home reads the operator's real accounts.
 */
'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'create-connectable-1903-'));
const HOME = nodePath.join(SANDBOX, 'home');
fs.mkdirSync(HOME, { recursive: true });
process.env.AGENT_WORKFORCE_HOME = HOME;
// kosmos#9082 review 2: a stub tmux whose global environment has nothing, never the host's server (a Mac whose tmux
// carries a leaked CLAUDE_CONFIG_DIR would otherwise pin the default's probe to it).
{
  const stub = require('node:path').join(HOME, 'tmux-stub-9082');
  require('node:fs').writeFileSync(stub, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  process.env.AGENT_WORKFORCE_TMUX_BIN = stub;
}
process.env.HOME = HOME;   // kosmos#9082: the sandbox's default is this HOME's .claude (create.claudeProbeDir keeps a folder that is not)
delete process.env.AGENT_WORKFORCE_GROK_HOME;   // #3391: the default Grok home must be HOME/.grok here, never an ambient override
delete process.env.AGENT_WORKFORCE_CODEX_HOME;
delete process.env.CODEX_HOME;

const create = require('./create');
create.setProbeRealHomeForTests(HOME);   // kosmos#9082 review 3: this sandbox's HOME stands for the real home
const openai = require('./openaiaccounts');

// Default Claude account (record BESIDE ~/.claude) + a labelled one.
fs.writeFileSync(nodePath.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'default@example.com' } }));
fs.mkdirSync(nodePath.join(HOME, '.claude', 'projects'), { recursive: true });
const DEAD_CLAUDE = nodePath.join(HOME, '.claude-dead');
fs.mkdirSync(nodePath.join(DEAD_CLAUDE, 'projects'), { recursive: true });
fs.writeFileSync(nodePath.join(DEAD_CLAUDE, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'dead@example.com' } }));

// An OpenAI account (codex apikey home).
const DEAD_OPENAI = nodePath.join(HOME, '.codex-dead');
fs.mkdirSync(DEAD_OPENAI, { recursive: true });
fs.writeFileSync(nodePath.join(DEAD_OPENAI, 'auth.json'), JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-proj-deadkeydeadkeyDEAD' }));

test.after(() => {
  openai.setFetcher(null); create.setClaudeProbe(null);
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

test('#1903 CONTROL: the fixture accounts are actually listed, or nothing below means anything', () => {
  const claudeDirs = require('./accounts').list().map((a) => a.dir);
  assert.ok(claudeDirs.some((d) => d.indexOf('.claude-dead') !== -1), 'dead Claude account not listed: ' + JSON.stringify(claudeDirs));
  assert.ok(openai.list().some((a) => a.dir.indexOf('.codex-dead') !== -1), 'dead OpenAI account not listed');
  for (const d of claudeDirs) assert.ok(d.startsWith(SANDBOX), 'a real account leaked in: ' + d);
});

/* #1916: the Claude liveness check is now a REAL `claude -p` call, not
   subscription.checkLive (which reads `claude auth status` = a stored login, and
   badged a fully-expired OAuth token as "Signed in" -- the field bug). The probe
   is stubbed via create.setClaudeProbe, returning {exitCode, out}. A dead sign-in
   is a genuine AUTH failure in the OUTPUT; capacity/rate/network all fail open. */
const DEAD_AUTH_OUT = 'Please run /login · API Error: 401 OAuth access token has expired.';

test('#1903/#1916: a Claude account whose sign-in is DEAD (real 401) is refused, naming the remedy', async () => {
  create.setClaudeProbe(async () => ({ exitCode: 1, out: DEAD_AUTH_OUT }));
  try {
    const r = await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE });
    assert.equal(r.ok, false, 'a dead Claude account was accepted at create');
    assert.match(r.because, /sign-in is not working/);
    assert.equal(r.code, 'sign_in', '#9701: the Claude dead sign-in names itself with the code the promote gate routes on');
    assert.match(r.because, /sign that account in again from Settings, AI Models/i);   // #5114: the place the screen names
  } finally { create.setClaudeProbe(null); }
});

test('#1903/#1916: a Claude account whose real call SUCCEEDS (exit 0) is accepted', async () => {
  create.setClaudeProbe(async () => ({ exitCode: 0, out: 'ok' }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE }), { ok: true });
  } finally { create.setClaudeProbe(null); }
});

test('#1916: a dead token that RETRIES then times out is still read dead from its captured 401', async () => {
  /* The retry-timeout case: exitCode null-ish (killed), but the 401 was printed
     before the kill. Classified by CONTENT, so it still refuses. And "Retrying"
     must NOT be treated as capacity, or a dead token would fail open. */
  create.setClaudeProbe(async () => ({ exitCode: 1, out: DEAD_AUTH_OUT + '\nRetrying in 30 seconds… (attempt 7/10)' }));
  try {
    const r = await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE });
    assert.equal(r.ok, false, 'a retrying dead token failed open instead of being refused');
  } finally { create.setClaudeProbe(null); }
});

test('#1916: a USAGE/RATE-LIMITED account is ACCEPTED (live+paid, must not be blocked)', async () => {
  for (const out of ['You have reached your usage limit for this week.', 'rate limit exceeded', 'Run /usage-credits to continue', 'overloaded_error']) {
    create.setClaudeProbe(async () => ({ exitCode: 1, out }));
    try {
      assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE }), { ok: true },
        'a capacity/rate failure was treated as dead: ' + JSON.stringify(out));
    } finally { create.setClaudeProbe(null); }
  }
});

test('#1916: CAPACITY wins over DEAD_AUTH when BOTH markers appear (precedence, not just presence)', async () => {
  /* The load-bearing ordering: capacity is checked before dead-auth, so an
     account whose output carries a usage-limit AND an auth-ish string fails OPEN
     rather than being refused. Without this fixture the ordering is asserted only
     in prose (a capacity string alone would fall through to UNKNOWN anyway). */
  create.setClaudeProbe(async () => ({ exitCode: 1, out: 'You have reached your usage limit. OAuth access token has expired.' }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE }), { ok: true },
      'a capacity+auth co-occurrence was refused instead of failing open (capacity must win)');
  } finally { create.setClaudeProbe(null); }
});

test('#1916: a bare "Please run /login" with NO specific auth failure does NOT refuse (false-refusal guard)', async () => {
  /* The remedy phrase alone is not a dead sign-in: a live call could print a
     /login notice. On a clean exit 0 with only that phrase, the account is
     CONNECTED, not refused. Guards the removal of the bare /login marker. */
  create.setClaudeProbe(async () => ({ exitCode: 0, out: 'ok\n(tip: you can Please run /login to switch accounts)' }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE }), { ok: true },
      'a live account that merely mentioned /login was refused');
  } finally { create.setClaudeProbe(null); }
});

test('#1916: a 401 that renders authentication_error in NON-JSON text is still dead', async () => {
  // The marker is the bare `authentication_error`, so both the JSON envelope
  // (`"type": "authentication_error"`) and a plain `API Error: 401 authentication_error`
  // are caught -- neither string appears in a successful "reply ok" response.
  for (const out of ['API Error: 401 authentication_error', '{"type":"error","error":{"type":"authentication_error"}}']) {
    create.setClaudeProbe(async () => ({ exitCode: 1, out }));
    try {
      const r = await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE });
      assert.equal(r.ok, false, 'a non-JSON authentication_error slipped the gate: ' + JSON.stringify(out));
    } finally { create.setClaudeProbe(null); }
  }
});

test('#1916 KNOWN GAP: a dead sign-in that prints ONLY a bare /login (no 401/auth string) fails OPEN', async () => {
  /* Deliberate, per Splinter: only a genuine auth-failure string is dead; a bare
     remedy phrase is not, because a LIVE call could print it, and false-refusing
     a live/heavy user is the worse failure. So this rare dead form slips the
     create gate and is caught later by #1884's board surfacing, not prevented at
     create. If a real dead account is ever observed printing ONLY /login with no
     auth string, revisit -- but not by reintroducing the bare marker (it
     false-refuses live accounts, see the guard above). */
  create.setClaudeProbe(async () => ({ exitCode: 1, out: 'Please run /login' }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE }), { ok: true },
      'this is now covered -- flip to ok:false and drop the KNOWN GAP note');
  } finally { create.setClaudeProbe(null); }
});

test('#1903/#1916: a Claude account we CANNOT CONFIRM dead is accepted (fail-open, never a false block)', async () => {
  // A network error with no auth marker -> UNKNOWN -> proceed.
  create.setClaudeProbe(async () => ({ exitCode: 1, out: 'getaddrinfo ENOTFOUND api.anthropic.com' }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE }), { ok: true });
  } finally { create.setClaudeProbe(null); }
  // An unrunnable claude (probe can't even start) -> UNKNOWN -> proceed.
  create.setClaudeProbe(async () => ({ exitCode: null, out: '' }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: DEAD_CLAUDE }), { ok: true });
  } finally { create.setClaudeProbe(null); }
});

test('#1903: an UNKNOWN account is accepted here (createAgentInner owns that refusal), and the probe never runs', async () => {
  let asked = false;
  create.setClaudeProbe(async () => { asked = true; return { exitCode: 1, out: DEAD_AUTH_OUT }; });
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'anthropic', accountDir: nodePath.join(HOME, '.claude-nope') }), { ok: true });
    assert.equal(asked, false, 'the live probe ran on an account that is not even known');
  } finally { create.setClaudeProbe(null); }
});

test('#1903/#1916/kosmos#9082: the DEFAULT account is checked with CLAUDE_CONFIG_DIR UNSET (null), and a dead default is refused', async () => {
  /* kosmos#9082 (replacing #3189 instance #4): the default is probed with null, so claude -p reads the plain Keychain
     entry its agents use; set to <HOME>/.claude it reads a hashed entry those agents never use (#2129), measured 11-25.
     The stub is dead ONLY when it receives null, so a refusal proves the default was checked unset. NEGATIVE CONTROL: a
     regression back to the resolved dir is probed with DEFAULT_DIR, the stub answers ALIVE, and r.ok reds first. */
  const DEFAULT_DIR = nodePath.join(HOME, '.claude');
  let sawConfigDir = 'unset';
  create.setClaudeProbe(async (configDir) => {
    sawConfigDir = configDir;
    return configDir == null
      ? { exitCode: 1, out: DEAD_AUTH_OUT }   // dead ONLY when probed unset, as the default's agents run
      : { exitCode: 0, out: 'ok' };
  });
  try {
    const r = await create.accountConnectable({ provider: 'anthropic', accountDir: '' });
    assert.equal(r.ok, false, 'a dead DEFAULT account was accepted, or it was checked with its folder instead of unset');
    assert.match(r.because, /sign-in is not working/);
    assert.equal(r.code, 'sign_in', '#9701: the default Claude dead sign-in names itself with the code the promote gate routes on');
    assert.equal(sawConfigDir, null, 'the create gate must probe the default UNSET (kosmos#9082), not with ' + DEFAULT_DIR);
  } finally { create.setClaudeProbe(null); }
});

test('#1903: an OpenAI account whose key OpenAI rejects is refused', async () => {
  openai.setFetcher(async () => ({ status: 401, body: { error: { code: 'invalid_api_key' } } }));
  try {
    const r = await create.accountConnectable({ provider: 'openai', accountDir: DEAD_OPENAI });
    assert.equal(r.ok, false, 'a dead OpenAI account was accepted at create');
    assert.match(r.because, /sign-in is not working/);
    assert.equal(r.code, 'sign_in', '#9701: the OpenAI dead sign-in names itself with the code the promote gate routes on');
  } finally { openai.setFetcher(null); }
});

test('#1903: an OpenAI account OpenAI accepts (200) is accepted, and a scope-restricted 401 is not blocked', async () => {
  openai.setFetcher(async () => ({ status: 200, body: { data: [{ id: 'gpt-4o' }] } }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'openai', accountDir: DEAD_OPENAI }), { ok: true });
  } finally { openai.setFetcher(null); }
  openai.setFetcher(async () => ({ status: 403, body: { error: { code: 'insufficient_permissions' } } }));
  try {
    assert.deepEqual(await create.accountConnectable({ provider: 'openai', accountDir: DEAD_OPENAI }), { ok: true });
  } finally { openai.setFetcher(null); }
});

/* #3566: Gemini/Grok named accounts are checked live at create, like Claude and OpenAI. */
test('#3566: a named Grok account whose key xAI REJECTS is refused at create; an accepted one passes', async () => {
  const grok = require('./grokaccounts');
  const dir = nodePath.join(HOME, '.grok-conntest');
  grok.storeKey(dir, 'xai-conntest-key-12345678');
  try {
    grok.setFetcher(async () => ({ status: 401, body: { error: { code: 'invalid_api_key' } } }));
    const bad = await create.accountConnectable({ provider: 'xai', accountDir: dir });
    assert.equal(bad.ok, false, 'a rejected Grok key was accepted for a create');
    assert.match(bad.because, /xAI rejected that Grok account's key/);
    assert.equal(bad.code, 'account_unusable', '#9701: a rejected key is not a sign-in, and says so with its own code');
    grok.setFetcher(async () => ({ status: 200, body: {} }));
    const good = await create.accountConnectable({ provider: 'xai', accountDir: dir });
    assert.equal(good.ok, true, 'CONTROL: an accepted key must pass');
    const def = await create.accountConnectable({ provider: 'google' });
    assert.equal(def.ok, true, 'the default env-key door is not the board\'s to check');
  } finally {
    grok.setFetcher(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* #3391: a Grok SUBSCRIPTION account has no key, so a lapsed one is refused with sign-in
   words, never "xAI rejected that account's key". A live one passes. */
test('#3391: a lapsed Grok subscription is refused as an expired sign-in; a renewable one passes', async () => {
  const dir = nodePath.join(HOME, '.grok-subconn');
  fs.mkdirSync(dir, { recursive: true });
  const write = (entry) => fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ 'https://auth.x.ai::u': { email: 's@example.com', ...entry } }), { mode: 0o600 });
  try {
    write({ expires_at: '2000-01-01T00:00:00.000000Z' });
    const bad = await create.accountConnectable({ provider: 'xai', accountDir: dir });
    assert.equal(bad.ok, false, 'a lapsed sign-in was accepted for a create');
    assert.match(bad.because, /That Grok sign-in has expired/);
    assert.equal(bad.code, 'sign_in', '#9701: the code a reader routes on, beside the sentence');
    assert.doesNotMatch(bad.because, /rejected/, 'a subscription has no key to blame');
    /* #3391 part 2: the row's Sign in again now exists (the reauthDir sign-in), so the
       sentence names it, and no longer says Kosmos cannot. */
    assert.match(bad.because, /Sign in again on that account in Settings, AI Models/, 'it names the remedy that now exists');
    assert.doesNotMatch(bad.because, /cannot sign in/, 'the old "not yet" claim is gone');
    assert.match(bad.because, /or choose another Grok account for this agent/, 'and the other way out stays');
    /* Without a readable email the row has no Sign in again, so the sentence must not name it. */
    fs.writeFileSync(nodePath.join(dir, 'auth.json'), JSON.stringify({ 'https://auth.x.ai::u': { expires_at: '2000-01-01T00:00:00.000000Z' } }), { mode: 0o600 });
    const noEmail = await create.accountConnectable({ provider: 'xai', accountDir: dir });
    assert.equal(noEmail.ok, false);
    assert.doesNotMatch(noEmail.because, /Sign in again/, 'a button that row does not have');
    assert.match(noEmail.because, /Sign in with Add a provider in Settings, AI Models, then choose the Grok account you signed in to for this agent/);
    assert.doesNotMatch(noEmail.because, /Disconnect/, 'a step that changes nothing and can refuse while agents run');
    write({ refresh_token: 'r' });
    const good = await create.accountConnectable({ provider: 'xai', accountDir: dir });
    assert.equal(good.ok, true, 'CONTROL: a renewable sign-in must pass');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#3391: a lapsed DEFAULT Grok subscription is refused at create too (the default is listed, so it is checked)', async () => {
  const def = nodePath.join(HOME, '.grok');
  const had = fs.existsSync(def);
  fs.mkdirSync(def, { recursive: true });
  const f = nodePath.join(def, 'auth.json');
  try {
    fs.writeFileSync(f, JSON.stringify({ 'https://auth.x.ai::d': { email: 'd@example.com', expires_at: '2000-01-01T00:00:00.000000Z' } }), { mode: 0o600 });
    const bad = await create.accountConnectable({ provider: 'xai' });
    assert.equal(bad.ok, false, 'a lapsed default sign-in was accepted');
    assert.match(bad.because, /sign-in has expired/);
    assert.equal(bad.code, 'sign_in', '#9701: the default Grok lapsed sign-in carries the code too');
    // Review pass 5: with an email, the default row HAS Sign in again, so that is what is named.
    assert.match(bad.because, /Sign in again on that account in Settings, AI Models/);
    /* Review pass 4: a default row has no Disconnect and, without an email, no Sign in again,
       so the sentence must name only what that row can do: a new sign-in beside it. */
    fs.writeFileSync(f, JSON.stringify({ 'https://auth.x.ai::d': { expires_at: '2000-01-01T00:00:00.000000Z' } }), { mode: 0o600 });
    const noEmail = await create.accountConnectable({ provider: 'xai' });
    assert.equal(noEmail.ok, false);
    assert.doesNotMatch(noEmail.because, /Disconnect|Sign in again/, 'a control the default row does not have');
    assert.match(noEmail.because, /Sign in with Add a provider in Settings, AI Models, then choose the Grok account you signed in to for this agent/);
    fs.writeFileSync(f, JSON.stringify({ 'https://auth.x.ai::d': { email: 'd@example.com', refresh_token: 'r' } }), { mode: 0o600 });
    assert.equal((await create.accountConnectable({ provider: 'xai' })).ok, true, 'CONTROL: a renewable default passes');
    fs.rmSync(f, { force: true });
    assert.equal((await create.accountConnectable({ provider: 'xai' })).ok, true, 'CONTROL: a default with no sign-in is the door, not checked');
  } finally {
    if (had) fs.rmSync(f, { force: true }); else fs.rmSync(def, { recursive: true, force: true });
  }
});

/* #9701: the code set is closed. Every refusal accountConnectable returns names itself 'sign_in' or 'account_unusable',
   because the promote gate refuses on 'sign_in' and holds on any other code: a refusal given a third code (or none)
   would be routed differently with no test going red. Read from the source, since most refusal paths need a live
   vendor to reach. */
test('#9701: every refusal in accountConnectable carries code sign_in or account_unusable', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'create.js'), 'utf8');
  const start = src.indexOf('async function accountConnectable(');
  assert.ok(start > 0, 'accountConnectable was not found in create.js');
  // The nearest following top-level function ends it, whichever keyword it starts with.
  const ends = [src.indexOf('\nasync function ', start + 10), src.indexOf('\nfunction ', start + 10)].filter((i) => i > start);
  assert.ok(ends.length, 'no function follows accountConnectable: the slice would run to the end of the file');
  const body = src.slice(start, Math.min(...ends));
  // Counted, not paired by position, so field order inside a refusal does not matter: as many codes as refusals,
  // and no code outside the set.
  const refusals = (body.match(/ok:\s*false\b/g) || []).length;
  const codes = [...body.matchAll(/\bcode:\s*'([^']*)'/g)].map((m) => m[1]);
  assert.ok(refusals >= 9, `expected at least 9 refusals, read ${refusals}: the slice is wrong`);
  assert.equal(codes.length, refusals, `${refusals} refusals but ${codes.length} codes: a refusal has no code`);
  for (const c of codes) assert.ok(['sign_in', 'account_unusable'].includes(c), 'a refusal with a code outside the set: ' + c);
});

