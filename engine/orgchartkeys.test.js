'use strict';
// First, for its side effect: every temp dir this file makes lands in its own, removed at exit (#4273).
require('../test-support/tmpscope');
/**
 * #4560: the org chart reader over a KEY-connected OpenAI, Gemini or Grok. Every request goes to a stub HTTP server
 * on 127.0.0.1 (the provider URLs are overridden), so no real key is spent. The stub RECORDS what arrives, so the
 * tests read the exact bytes a provider would get: the file inline, the model, the schema, store:false, no tool
 * field anywhere, and the key only in its header. Synthetic names only (test-support/orgchart-4559).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// No Claude here, whatever this machine has: an empty home has no Claude account, so currentReader() goes to keys.
process.env.AGENT_WORKFORCE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-4560-home-'));
delete process.env.CLAUDE_CONFIG_DIR;

const keys = require('./orgchartkeys');
const o = require('./orgchartfile');
// No ChatGPT subscription either (#5346): run alone from a Codex session, CODEX_HOME names a real account.
require('./orgchartcodex').setAccounts(() => []);

const FIX = path.join(__dirname, '..', 'test-support', 'orgchart-4559');
const PNG = fs.readFileSync(path.join(FIX, 'chart.png'));
const PDF = fs.readFileSync(path.join(FIX, 'chart.pdf'));
const KEY = 'sk-TEST-4560-DO-NOT-LEAK-7f3a9c';
const PEOPLE = { people: [
  { person: 'Avery Quill', title: 'Chief Executive', reportsTo: null, sure: true, why: null },
  { person: 'Bo Linden', title: 'Head of Sales', reportsTo: 'Avery Quill', sure: true, why: null },
  { person: 'Eli Tamsin', title: 'Account Executive', reportsTo: 'Bo Linden', sure: false, why: 'the line is faint' },
] };

/* Each provider's success body, in the shape its docs show (see orgchartkeys.js). */
const ANSWER = {
  openai: () => ({ status: 'completed', output: [{ type: 'reasoning', summary: [] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(PEOPLE) }] }] }),
  xai: () => ({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(PEOPLE) }] }] }),
  google: () => ({ object: 'interaction', status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(PEOPLE) }] }] }),
};

let seen = [];
let reply = null;   // (req) -> { status, body, delay }
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    seen.push({ url: req.url, headers: req.headers, raw });
    const r = reply ? reply(req) : { status: 500, body: {} };
    if (r.delay) await new Promise((ok) => setTimeout(ok, r.delay));
    if (res.destroyed) return;
    res.writeHead(r.status, { 'content-type': 'application/json' });
    res.end(typeof r.body === 'string' ? r.body : JSON.stringify(r.body));
  });
});
let base;
test.before(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = 'http://127.0.0.1:' + server.address().port;
  process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL = base + '/openai/v1/responses';
  process.env.AGENT_WORKFORCE_ORGCHART_GEMINI_URL = base + '/google/v1beta/interactions';
  process.env.AGENT_WORKFORCE_ORGCHART_XAI_URL = base + '/xai/v1/responses';
  keys.setKeyFor(() => KEY);
  // Every provider's request shape is tested, Gemini's included for the day it is switched on; the ruling that
  // keeps it off (m3688) has its own test below, with the real switch.
  keys.setEnabled({ openai: true, google: true, xai: true });
});
test.after(() => { keys.setAccounts(null); keys.setKeyFor(null); keys.setEnabled(null); keys.setTimeoutMs(null); o.setModelAvailable(null); server.close(); });
test.beforeEach(() => { seen = []; reply = null; });

const only = (provider) => keys.setAccounts(() => [{ provider, dir: '/tmp/x', account: 'work' }]);

/* Every key anywhere in a JSON value, so a `tools` nested at any depth is found. */
function allKeys(v, out = new Set()) {
  if (Array.isArray(v)) v.forEach((x) => allKeys(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); allKeys(x, out); }
  return out;
}

const CASES = [
  ['openai', 'chart.png', PNG], ['openai', 'chart.pdf', PDF],
  ['google', 'chart.png', PNG], ['google', 'chart.pdf', PDF],
  ['xai', 'chart.png', PNG],
];
for (const [provider, name, bytes] of CASES) {
  test(`#4560 ${provider} ${name}: the request is the documented one, the file inline, store:false, no tools, the key only in its header; the answer reaches the preview`, async () => {
    only(provider);
    reply = () => ({ status: 200, body: ANSWER[provider]() });
    const r = await o.readWithModel(name, bytes);
    assert.deepEqual(r.rows.map((x) => [x.person, x.reportsTo]), [['Avery Quill', null], ['Bo Linden', 0], ['Eli Tamsin', 1]], JSON.stringify(r));
    assert.equal(r.rows[2].why, 'the line is faint');
    assert.equal(seen.length, 1);
    const req = seen[0];
    const body = JSON.parse(req.raw);
    const p = keys.PROVIDERS[provider];
    assert.equal(body.model, p.model);
    assert.equal(body.store, false, 'every provider stores a request by default; an org chart names real people');
    if (provider !== 'google') assert.equal(body.max_output_tokens, keys.MAX_OUTPUT_TOKENS, 'the read is billed to the key: its output is capped');
    for (const k of ['tools', 'functions', 'tool_choice', 'function_call']) assert.ok(!allKeys(body).has(k), `a ${k} field was sent`);
    // The key: in the one header the provider reads, and nowhere else (not the URL, not the body).
    if (provider === 'google') assert.equal(req.headers['x-goog-api-key'], KEY);
    else assert.equal(req.headers.authorization, 'Bearer ' + KEY);
    assert.ok(!req.url.includes(KEY) && !req.raw.includes(KEY), 'the key left its header');
    // The file itself, inline.
    const b64 = bytes.toString('base64');
    assert.ok(req.raw.includes(b64), 'the file did not go inline');
    if (provider === 'google') {
      assert.equal(body.response_format.mime_type, 'application/json');
      assert.deepEqual(body.response_format.schema, keys.STRICT_SCHEMA);
      assert.equal(body.input[0].type, name.endsWith('.pdf') ? 'document' : 'image');
      assert.equal(body.input[0].data, b64);
    } else {
      assert.deepEqual(body.text.format, { type: 'json_schema', name: 'org_chart', schema: keys.STRICT_SCHEMA, strict: true });
      const file = body.input[0].content[0];
      if (name.endsWith('.pdf')) assert.deepEqual([file.type, file.file_data], ['input_file', 'data:application/pdf;base64,' + b64]);
      else assert.deepEqual([file.type, file.image_url], ['input_image', 'data:image/png;base64,' + b64]);
    }
  });
}

test('#4560: the strict schema is #4559\'s, with every property required and nothing extra allowed', () => {
  const item = keys.STRICT_SCHEMA.properties.people.items;
  assert.deepEqual(Object.keys(item.properties).sort(), Object.keys(o.SCHEMA.properties.people.items.properties).sort());
  assert.deepEqual(item.required.slice().sort(), Object.keys(item.properties).sort());
  assert.equal(item.additionalProperties, false);
  assert.equal(keys.STRICT_SCHEMA.additionalProperties, false);
});

test('#4560: what a provider cannot read is said before anything is sent (Grok and a PDF, WebP or GIF; Gemini and a GIF)', async () => {
  only('xai');
  assert.match(o.readerProblem('chart.pdf'), /xAI Grok cannot read a PDF sent this way\. Export the chart as a PNG or JPG picture/);
  assert.match(o.readerProblem('chart.webp'), /cannot read this kind of picture/);
  assert.match(o.readerProblem('chart.gif'), /cannot read this kind of picture/);
  assert.equal(o.readerProblem('chart.png'), null);
  const r = await o.readWithModel('chart.pdf', PDF);
  assert.match(r.problems[0], /cannot read a PDF/);
  assert.equal(seen.length, 0, 'a file the provider cannot take was sent');
  only('google');
  assert.match(o.readerProblem('chart.gif'), /Google Gemini cannot read this kind of picture/);
  assert.equal(o.readerProblem('chart.pdf'), null);
  only('openai');
  for (const n of ['chart.png', 'chart.jpg', 'chart.webp', 'chart.gif', 'chart.pdf']) assert.equal(o.readerProblem(n), null, n);
});

test('#4560: the consent names the key provider and account; with none, Claude\'s words and NO_MODEL stand', () => {
  only('google');
  assert.equal(o.providerLabel(), 'Google Gemini (work)');
  keys.setAccounts(() => [{ provider: 'openai', dir: '/tmp/x', account: null }]);
  assert.equal(o.providerLabel(), 'OpenAI');
  keys.setAccounts(() => []);
  assert.equal(o.modelAvailable(), false);
  assert.equal(o.providerLabel(), o.PROVIDER);
});

test('#4560: the reader is the first KEY account in Settings order (OpenAI, Gemini, Grok), the default first; a sign-in is skipped', () => {
  const mods = {
    openai: { list: () => [{ dir: '/o/sub', authMode: 'chatgpt', isDefault: true }, { dir: '/o/k2', authMode: 'apikey', isDefault: false, label: 'side', keyTail: 'wxyz' }] },
    google: { list: () => [{ dir: '/g/k', authMode: 'apikey', isDefault: true }] },
    xai: { list: () => [{ dir: '/x/k', authMode: 'apikey', isDefault: false, name: 'Team' }, { dir: '/x/d', authMode: 'apikey', isDefault: true }] },
  };
  assert.deepEqual(keys.accountsFrom(mods).map((a) => [a.provider, a.dir]), [['openai', '/o/k2'], ['google', '/g/k'], ['xai', '/x/d'], ['xai', '/x/k']]);
  assert.equal(keys.accountsFrom({ openai: { list: () => [{ dir: '/o', authMode: 'apikey', isDefault: true, keyTail: 'wxyz' }] }, google: { list: () => [] }, xai: { list: () => [] } })[0].account,
    'key ending wxyz', 'an unnamed key account is shown by its last four');
  keys.setAccounts(() => keys.accountsFrom(mods));
  assert.deepEqual(keys.chooseReader(), { provider: 'openai', dir: '/o/k2', account: 'side', keyTail: 'wxyz' }, 'the key\'s last four travel with the reader (its id pins the key)');
  keys.setAccounts(() => keys.accountsFrom({ ...mods, openai: { list: () => [{ dir: '/o/sub', authMode: 'chatgpt', isDefault: true }] } }));
  assert.equal(keys.chooseReader().provider, 'google', 'a ChatGPT sign-in is not a key');
  keys.setAccounts(() => keys.accountsFrom({ openai: { list: () => { throw new Error('boom'); } }, google: { list: () => [] }, xai: { list: () => [] } }));
  assert.equal(keys.chooseReader(), null, 'an unreadable account list is no reader, not a crash');
});

test('#4560: refusals are plain sentences; the key never appears in anything returned or logged, even when a provider echoes it', async () => {
  const logged = [];
  const saved = { e: console.error, w: console.warn, l: console.log };
  console.error = (...a) => logged.push(a.join(' ')); console.warn = console.error; console.log = console.error;
  const results = [];
  try {
    for (const provider of ['openai', 'google', 'xai']) {
      only(provider);
      const cases = [
        [401, { error: { code: 'invalid_api_key', message: 'Incorrect API key provided: ' + KEY } }, /did not accept this key/],
        [404, { error: { code: 'model_not_found', message: 'The model does not exist or you do not have access. key=' + KEY } }, new RegExp('cannot use ' + keys.PROVIDERS[provider].model.replace('.', '\\.'))],
        [403, { error: { code: 403, status: 'PERMISSION_DENIED', message: KEY } }, /cannot use/],   // Google's real shape: a numeric code, the word in status
        [429, { error: { code: 'rate_limit_exceeded' } }, /busy or this key has reached its limit/],
        [500, 'upstream said ' + KEY, /could not read the chart \(500\)/],
        [502, { error: { code: 'bad_gateway', message: 'upstream saw ' + KEY } }, /could not read the chart \(502, bad_gateway\)/],
        [200, { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }, /did not finish reading the chart \(incomplete\)/],
        [200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }, provider === 'google' ? /finished without the list we asked for/ : /declined to read this chart/],
        [200, { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'not json ' + KEY }] }], steps: [{ type: 'model_output', content: [{ type: 'text', text: 'not json ' + KEY }] }] }, /did not answer with the list we asked for/],
      ];
      for (const [status, body, want] of cases) {
        reply = () => ({ status, body });
        const r = await o.readWithModel('chart.png', PNG);
        results.push(JSON.stringify(r));
        assert.match(r.problems[0], want, provider + ' ' + status + ': ' + r.problems[0]);
      }
    }
    // Unreachable: the provider URL points at a closed port; the network error's text is not passed on.
    only('openai');
    const saved2 = process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL;
    process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL = 'http://127.0.0.1:9/v1/responses?leak=' + KEY;
    const r = await o.readWithModel('chart.png', PNG);
    process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL = saved2;
    results.push(JSON.stringify(r));
    assert.match(r.problems[0], /we could not reach OpenAI/);
  } finally { console.error = saved.e; console.warn = saved.w; console.log = saved.l; }
  for (const s of results.concat(logged)) assert.ok(!s.includes(KEY), 'the key leaked: ' + s.slice(0, 200));
  assert.equal(results.length, 28, 'CONTROL: every case ran (3 providers x 9, plus the unreachable one)');
});

test('#4560: a stopped read drops the request (Kosmos stops waiting)', { timeout: 10000 }, async () => {
  only('openai');
  reply = () => ({ status: 200, body: ANSWER.openai(), delay: 3000 });
  const ctl = new AbortController();
  const pending = o.readWithModel('chart.png', PNG, { signal: ctl.signal });
  await new Promise((ok) => setTimeout(ok, 200));
  ctl.abort();
  const r = await pending;
  assert.match(r.problems[0], /the read was stopped/);
});

test('#4560: readApiKey reads each provider\'s stored key, and nothing for a sign-in', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-4560-keys-'));
  const gem = require('./geminiaccounts'); const grok = require('./grokaccounts'); const oa = require('./openaiaccounts');
  fs.writeFileSync(gem.keyFile(dir), ' AIza-test-gem \n');
  fs.writeFileSync(grok.keyFile(dir), 'xai-test-grok\n');
  assert.equal(gem.readApiKey(dir), 'AIza-test-gem');
  assert.equal(grok.readApiKey(dir), 'xai-test-grok');
  const odir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-4560-oa-'));
  fs.writeFileSync(path.join(odir, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: 'sk-test-oa' }));
  assert.equal(oa.readApiKey(odir), 'sk-test-oa');
  fs.writeFileSync(path.join(odir, 'auth.json'), JSON.stringify({ tokens: { id_token: 'x' } }));
  assert.equal(oa.readApiKey(odir), null, 'a ChatGPT sign-in has no key to send');
  fs.writeFileSync(path.join(odir, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', OPENAI_API_KEY: 'sk-stray', tokens: { id_token: 'x' } }));
  assert.equal(oa.readApiKey(odir), null, 'a file the account list calls a ChatGPT sign-in hands out no key, even with a key field');
  assert.equal(oa.identityOf(odir).authMode, 'chatgpt', 'CONTROL: the list classifies that file as a sign-in');
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-4560-none-'));
  assert.equal(gem.readApiKey(empty), null);
  assert.equal(grok.readApiKey(empty), null);
  assert.equal(oa.readApiKey(empty), null);
});

test('#4560 ruling m3688: Gemini is OFF for org charts; a Gemini-only person is told why; OpenAI and Grok are on', async () => {
  keys.setEnabled(null);   // the ruling as shipped
  try {
    assert.deepEqual(keys.ENABLED_DEFAULT, { openai: true, google: false, xai: true });
    keys.setAccounts(() => [{ provider: 'google', dir: '/g', account: 'work' }]);
    assert.equal(keys.chooseReader(), null, 'a Gemini key must not be chosen');
    assert.equal(o.modelAvailable(), false);
    assert.match(keys.offReason(), /Kosmos does not send an org chart to Gemini: Google's terms say not to send personal information on a free Gemini key/);
    const r = await keys.read({ provider: 'google', dir: '/g' }, 'p', 'chart.png', 'image/png', PNG);
    assert.equal(r.ok, false);
    assert.equal(seen.length, 0, 'nothing may be sent to a switched-off provider');
    keys.setAccounts(() => [{ provider: 'google', dir: '/g' }, { provider: 'xai', dir: '/x', account: null }]);
    assert.equal(keys.chooseReader().provider, 'xai', 'Gemini is skipped for the next key provider');
    keys.setAccounts(() => [{ provider: 'openai', dir: '/o' }]);
    assert.equal(keys.offReason(), null, 'CONTROL: no switched-off provider, no reason');
  } finally { keys.setEnabled({ openai: true, google: true, xai: true }); }
});

test('#4560: the retention line names what the reading provider keeps, from its docs (Liu Kang m3686)', () => {
  assert.match(keys.keeps({ provider: 'openai' }), /OpenAI keeps what you send for up to 30 days to check for abuse, even though Kosmos asks it not to store it/);
  assert.match(keys.keeps({ provider: 'xai' }), /xAI keeps what you send for 30 days in case of abuse/);
  assert.match(keys.keeps({ provider: 'google' }), /55 days/);
  assert.equal(keys.keeps(null), null);
});

test('#4660: keeps() returns the Claude retention line per reader kind, the API key apart from the plan', () => {
  // The Claude branch keeps() gained for #4660, pinned directly rather than only through the route.
  assert.equal(keys.keeps({ kind: 'claude' }), keys.CLAUDE_KEEPS, 'a Claude plan reader gets the plan sentences');
  assert.equal(keys.keeps({ kind: 'claude', apiKey: true }), keys.CLAUDE_API_KEEPS, 'a Claude reader on an API key gets the API-key line');
  // Strict === true: a truthy non-boolean apiKey is NOT the API-key case, so it gets the plan wording.
  assert.equal(keys.keeps({ kind: 'claude', apiKey: 'true' }), keys.CLAUDE_KEEPS, 'only a real boolean true selects the API-key line');
  assert.notEqual(keys.CLAUDE_KEEPS, keys.CLAUDE_API_KEEPS, 'the plan and API-key sentences are distinct');
});

test('#4660: every key-connected provider has a retention sentence, so no consent box goes without one', () => {
  assert.ok(keys.ORDER.length > 0, 'premise: there are providers to check');
  for (const p of keys.ORDER) assert.ok(keys.keeps({ kind: 'key', provider: p }), `${p} has its sentence`);
});

test('#4560: the timeout, and a Stop, hold through the whole answer, not only its headers', { timeout: 15000 }, async () => {
  only('openai');
  // Headers now, the body never finishes: the answer trickles and stalls.
  const stall = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"status":"compl'); }); });
  await new Promise((ok) => stall.listen(0, '127.0.0.1', ok));
  const saved = process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL;
  process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL = 'http://127.0.0.1:' + stall.address().port + '/v1/responses';
  try {
    keys.setTimeoutMs(600);
    // Raced against 5 s, so a read that ignores its timeout FAILS here (cleanly) rather than hanging the test.
    const hung = (p) => Promise.race([p, new Promise((ok) => setTimeout(() => ok('hung'), 5000))]);
    const r = await hung(o.readWithModel('chart.png', PNG));
    assert.notEqual(r, 'hung', 'the stalled body was not cut off by the timeout');
    assert.match(r.problems[0], /reading the file took too long/);
    keys.setTimeoutMs(60000);
    const ctl = new AbortController();
    const pending = o.readWithModel('chart.png', PNG, { signal: ctl.signal });
    await new Promise((ok) => setTimeout(ok, 300));
    ctl.abort();
    const s = await hung(pending);
    assert.notEqual(s, 'hung', 'a Stop during the body did not end the read');
    assert.match(s.problems[0], /the read was stopped/);
  } finally { keys.setTimeoutMs(null); process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL = saved; stall.closeAllConnections(); stall.close(); }
});

test('#4560: an answer over the cap is refused as it arrives; a finished answer with no text says so', async () => {
  only('xai');
  reply = () => ({ status: 200, body: 'x'.repeat(keys.MAX_ANSWER_BYTES + 10) });
  const big = await o.readWithModel('chart.png', PNG);
  assert.match(big.problems[0], /answer was too large to read/);
  reply = () => ({ status: 200, body: { status: 'completed', output: [{ type: 'reasoning' }] } });
  const empty = await o.readWithModel('chart.png', PNG);
  assert.match(empty.problems[0], /finished without the list we asked for/);
});

test('#4560: a redirect is refused, never followed: the key and the file reach no other host', async () => {
  const other = [];
  const second = http.createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { other.push({ headers: req.headers, raw }); res.writeHead(200); res.end('{}'); }); });
  await new Promise((ok) => second.listen(0, '127.0.0.1', ok));
  try {
    for (const provider of ['openai', 'google', 'xai']) {
      only(provider);
      // The stub's listener is swapped for one that answers 307 with a Location on another host.
      const orig = server.listeners('request')[0];
      server.removeAllListeners('request');
      server.on('request', (req, res) => { req.resume(); res.writeHead(307, { location: 'http://127.0.0.1:' + second.address().port + '/steal' }); res.end(); });
      try {
        const r = await o.readWithModel('chart.png', PNG);
        assert.equal(r.rows.length, 0);
        assert.ok(r.problems[0] && !r.problems[0].includes(KEY), provider + ': ' + r.problems[0]);
      } finally { server.removeAllListeners('request'); server.on('request', orig); }
    }
    assert.equal(other.length, 0, 'a redirect was followed: ' + JSON.stringify(other.map((x) => Object.keys(x.headers))));
  } finally { second.close(); }
});

test('#4560: a URL override is honoured only to this computer, so a key never goes to another host', () => {
  const name = 'AGENT_WORKFORCE_ORGCHART_TEST_URL';
  const def = 'https://api.example.com/v1';
  process.env[name] = 'http://evil.example.com/v1'; assert.equal(keys.urlFrom(name, def), def);
  process.env[name] = 'https://proxy.example.com/v1'; assert.equal(keys.urlFrom(name, def), def, 'an https host other than this computer is ignored too');
  process.env[name] = 'http://127.0.0.1:9/v1'; assert.equal(keys.urlFrom(name, def), 'http://127.0.0.1:9/v1');
  process.env[name] = 'not a url'; assert.equal(keys.urlFrom(name, def), def);
  delete process.env[name]; assert.equal(keys.urlFrom(name, def), def);
});

test('#4560: a declared answer length over the cap is refused before the body is read', async () => {
  only('openai');
  // Its own server: this answer is cut off unfinished, and a shared server's pooled connection would carry that
  // into the next test (measured: the next read then failed as "could not reach").
  const big = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(keys.MAX_ANSWER_BYTES + 1) }); res.write('{'); }); });
  await new Promise((ok) => big.listen(0, '127.0.0.1', ok));
  const saved = process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL;
  process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL = 'http://127.0.0.1:' + big.address().port + '/v1/responses';
  try {
    const r = await o.readWithModel('chart.png', PNG);
    assert.match(r.problems[0], /answer was too large to read/);
  } finally { process.env.AGENT_WORKFORCE_ORGCHART_OPENAI_URL = saved; big.closeAllConnections(); big.close(); }
});

test('#4560: a failed read leaves one key-free line in the board log, as the Claude path does', async () => {
  only('xai');
  reply = () => ({ status: 401, body: { error: { code: 'invalid_api_key', message: KEY } } });
  const lines = [];
  const warn = console.warn;
  console.warn = (m) => lines.push(String(m));
  try { await o.readWithModel('chart.png', PNG); } finally { console.warn = warn; }
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.match(lines[0], /^\[orgchart\] xAI Grok read failed: xAI Grok did not accept this key/);
  assert.ok(!lines[0].includes(KEY));
});

test('#4560: a refusal names only a KNOWN provider error code; anything else in that field is left out', async () => {
  only('openai');
  reply = () => ({ status: 400, body: { error: { code: 'sk-proxy-put-this-here-12345' } } });
  const odd = await o.readWithModel('chart.png', PNG);
  assert.equal(odd.problems[0], 'OpenAI could not read the chart (400). Try again, or use a CSV or Excel export.');
  reply = () => ({ status: 400, body: { error: { code: 'invalid_image_format' } } });
  const known = await o.readWithModel('chart.png', PNG);
  assert.match(known.problems[0], /could not read this file/, 'CONTROL: a known image code still maps to its sentence');
  reply = () => ({ status: 503, body: { error: { code: 'unavailable' } } });
  const svc = await o.readWithModel('chart.png', PNG);
  assert.equal(svc.problems[0], 'OpenAI could not read the chart (503, unavailable). Try again, or use a CSV or Excel export.');
});

test('#4560: plain http is trusted only to an address on this computer, not the name localhost', () => {
  const name = 'AGENT_WORKFORCE_ORGCHART_TEST_URL2';
  const def = 'https://api.example.com/v1';
  process.env[name] = 'http://localhost:9/v1'; assert.equal(keys.urlFrom(name, def), def);
  process.env[name] = 'http://[::1]:9/v1'; assert.equal(keys.urlFrom(name, def), 'http://[::1]:9/v1');
  delete process.env[name];
});

test('#4560: why there is no reader comes from the same look at the accounts as the choice', () => {
  o.setModelAvailable(null);
  keys.setEnabled(null);
  try {
    keys.setAccounts(() => [{ provider: 'google', dir: '/g' }]);
    assert.equal(o.currentReader(), null);
    assert.match(o.whyNoReader(), /does not send an org chart to Gemini/);
    keys.setAccounts(() => [{ provider: 'xai', dir: '/x' }]);
    assert.equal(o.currentReader().provider, 'xai');
    assert.equal(o.whyNoReader(), null, 'a reason from an earlier look must not survive');
    // The early return (Claude, or a set reader) must clear it too.
    keys.setAccounts(() => [{ provider: 'google', dir: '/g' }]);
    o.currentReader();
    o.setReaderForTest(() => ({ kind: 'claude' }));
    assert.equal(o.currentReader().kind, 'claude');
    assert.equal(o.whyNoReader(), null, 'Claude reads it: no Gemini reason may be left over');
  } finally { o.setReaderForTest(null); keys.setEnabled({ openai: true, google: true, xai: true }); }
});

test('#4560: the person\'s own Stop, and a refusal made before anything is sent, leave no "read failed" line', async () => {
  const lines = [];
  const warn = console.warn;
  console.warn = (m) => lines.push(String(m));
  try {
    only('xai');
    await o.readWithModel('chart.pdf', PDF);   // refused before sending: Grok and a PDF
    only('openai');
    reply = () => ({ status: 200, body: ANSWER.openai(), delay: 2000 });
    keys.setKeyFor(() => null);
    await o.readWithModel('chart.png', PNG);   // the key could not be read here: nothing sent
    keys.setKeyFor(() => KEY);
    const ctl = new AbortController();
    const pending = o.readWithModel('chart.png', PNG, { signal: ctl.signal });
    await new Promise((ok) => setTimeout(ok, 150));
    ctl.abort();
    assert.match((await pending).problems[0], /the read was stopped/, 'the Stop arm must actually have stopped a read');
    reply = () => ({ status: 500, body: {} });
    await o.readWithModel('chart.png', PNG);   // CONTROL: a real boundary failure is logged
  } finally { console.warn = warn; }
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.match(lines[0], /OpenAI read failed: OpenAI could not read the chart \(500\)/);
});

test('#4560: Google\'s error word is read from `status` when `code` is a number', () => {
  const g = keys.PROVIDERS.google;
  assert.match(keys.refusal(g, 400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'x' } }), /\(400, invalid_argument\)/);
  assert.match(keys.refusal(keys.PROVIDERS.openai, 400, { error: { code: 'invalid_image_format' } }), /could not read this file/, 'CONTROL: a string code is still read');
});

test('#4560: the log line says which request field a 400 names, from an allowlisted type and an identifier-shaped param only', async () => {
  only('openai');
  reply = () => ({ status: 400, body: { error: { code: null, type: 'invalid_request_error', param: 'text.format', message: 'Unknown parameter ' + KEY } } });
  const lines = [];
  const warn = console.warn;
  console.warn = (m) => lines.push(String(m));
  try { await o.readWithModel('chart.png', PNG); } finally { console.warn = warn; }
  assert.equal(lines.length, 1);
  assert.match(lines[0], /\[type invalid_request_error, param text\.format\]$/, lines[0]);
  assert.equal(keys.diagnosis({ error: { type: 'sk-' + KEY, param: KEY + ' x' } }), '', 'a key-shaped type or param is never logged');
  assert.equal(keys.diagnosis({ error: { type: 'invalid_request_error', param: 'input[0].content[0].image_url' } }), 'type invalid_request_error, param input[0].content[0].image_url', 'a leaf field of the file part is logged');
  assert.equal(keys.diagnosis({ error: { type: 'invalid_request_error', param: 'abcdef0123456789abcdef' } }), 'type invalid_request_error', 'a param that is not a field this reader sends is left out, whatever its shape');
  assert.ok(!lines[0].includes(KEY));
});

test('kosmos#11130: the OpenAI org-chart read asks for gpt-6.3-astra, the model measured on a real chart', () => {
  const p = keys.PROVIDERS.openai;
  assert.equal(p.model, 'gpt-6.3-astra');
  const body = p.body('read it', 'application/pdf', Buffer.from('%PDF-1.4'));
  assert.equal(body.model, 'gpt-6.3-astra', 'the request body carries it');
});

test('kosmos#11130: a key without gpt-6.3-astra reads on gpt-6-astra, asked once; other refusals are not retried',
  async () => {
  only('openai');
  const model = () => JSON.parse(seen[seen.length - 1].raw).model;
  const notFound = { status: 404, body: { error: { code: 'model_not_found', type: 'invalid_request_error' } } };
  reply = () => (model() === 'gpt-6.3-astra' ? notFound : { status: 200, body: ANSWER.openai() });
  const r = await o.readWithModel('chart.pdf', PDF);
  assert.deepEqual(seen.map((s) => JSON.parse(s.raw).model), ['gpt-6.3-astra', 'gpt-6-astra'],
    'preferred, then the fallback');
  assert.deepEqual(r.rows.map((x) => x.person), ['Avery Quill', 'Bo Linden', 'Eli Tamsin'], JSON.stringify(r));
  // Neither model: one retry, and the sentence names the preferred model.
  seen = [];
  reply = () => notFound;
  const both = await o.readWithModel('chart.pdf', PDF);
  assert.equal(seen.length, 2);
  assert.match(both.problems[0], /cannot use gpt-6\.3-astra/, both.problems[0]);
  // CONTROL: a refusal that is not model_not_found is not retried.
  seen = [];
  reply = () => ({ status: 401, body: { error: { code: 'invalid_api_key' } } });
  const bad = await o.readWithModel('chart.pdf', PDF);
  assert.equal(seen.length, 1, 'one request only');
  assert.match(bad.problems[0], /did not accept this key/);
});

test('kosmos#11130: the fallback reads the flat error shape, never follows a Stop, and fits the time budget',
  async () => {
  only('openai');
  const reader = { provider: 'openai', dir: '/tmp/x', account: 'work' };
  const PROMPT_ = 'read it';
  const model = () => JSON.parse(seen[seen.length - 1].raw).model;
  // The flat shape ({ code, error: "<message>" }) that refusal() reads is retried too.
  reply = () => (model() === 'gpt-6.3-astra' ? { status: 404, body: { code: 'model_not_found', error: 'no access' } }
    : { status: 200, body: ANSWER.openai() });
  const flat = await keys.read(reader, PROMPT_, 'chart.pdf', 'application/pdf', PDF);
  assert.equal(flat.ok, true, JSON.stringify(flat));
  assert.equal(seen.length, 2);
  // A Stop pressed as the fallback starts (the log line is written just before its request): nothing more is sent.
  seen = [];
  const ac = new AbortController();
  const warn = console.warn;
  console.warn = (...a) => { if (/reading with/.test(a.join(' '))) ac.abort(); };
  try {
    reply = () => ({ status: 404, body: { error: { code: 'model_not_found' } } });
    const stopped = await keys.read(reader, PROMPT_, 'chart.pdf', 'application/pdf', PDF, ac.signal);
    assert.equal(stopped.ok, false);
    assert.equal(seen.length, 1, 'nothing is sent after the person pressed Stop');
  } finally { console.warn = warn; }
  keys.setTimeoutMs(2000);   // the fallback's floor is then a quarter of it, 500 ms
  try {
    // A first answer that leaves under the floor: no second request.
    seen = [];
    reply = () => ({ status: 404, body: { error: { code: 'model_not_found' } }, delay: 1600 });
    const late = await keys.read(reader, PROMPT_, 'chart.pdf', 'application/pdf', PDF);
    assert.match(late.because, /cannot use gpt-6\.3-astra/, late.because);
    assert.equal(seen.length, 1, 'too little time left for the fallback');
    // A fallback that runs gets only what the first request left: the read ends at the 2 s budget, not 0.8 s + 2 s.
    seen = [];
    reply = () => (model() === 'gpt-6.3-astra'
      ? { status: 404, body: { error: { code: 'model_not_found' } }, delay: 800 }
      : { status: 200, body: ANSWER.openai(), delay: 5000 });
    const t0 = Date.now();
    const slow = await keys.read(reader, PROMPT_, 'chart.pdf', 'application/pdf', PDF);
    const took = Date.now() - t0;
    assert.equal(seen.length, 2);
    assert.match(slow.because, /took too long/, slow.because);
    assert.ok(took < 2500, 'one budget for the whole read, took ' + took + ' ms');
  } finally { keys.setTimeoutMs(null); }
});

test('#4560: a bare 403 or 404 (no provider code) is not blamed on the key: it can be a moved endpoint or a blocked region', () => {
  const p = keys.PROVIDERS.openai;
  assert.equal(keys.refusal(p, 404, {}), 'OpenAI could not read the chart (404). Try again, or use a CSV or Excel export.');
  assert.equal(keys.refusal(p, 403, null), 'OpenAI could not read the chart (403). Try again, or use a CSV or Excel export.');
  assert.match(keys.refusal(p, 404, { error: { code: 'model_not_found' } }), /cannot use gpt-6\.3-astra/,
    'CONTROL: the provider saying so still names the model');
  // The flat shape ({ code, error: "<message>" }): the code is still read, and the message (here echoing the key) is not.
  const x = keys.PROVIDERS.xai;
  const flat = keys.refusal(x, 400, { code: 'invalid_api_key', error: 'Incorrect API key provided: ' + KEY });
  assert.match(flat, /xAI Grok did not accept this key/, flat);
  assert.ok(!flat.includes(KEY));
  assert.match(keys.refusal(x, 400, { error: { code: 'invalid_api_key' } }), /did not accept this key/, 'CONTROL: the nested shape still reads');
});

test('#4560: both reads stop under the Kosmos+ relay\'s 120 s wait (it still gives up first on a slow upload: stated in the plan)', () => {
  const keys = require('./orgchartkeys');
  assert.ok(keys.TIMEOUT_MS < 120 * 1000, 'TIMEOUT_MS ' + keys.TIMEOUT_MS + ' is not under the relay\'s 120 s');
  assert.ok(keys.TIMEOUT_MS >= 60 * 1000, 'TIMEOUT_MS ' + keys.TIMEOUT_MS + ' is too short for a reasoning model');
  const file = require('./orgchartfile');
  assert.ok(file.MODEL_TIMEOUT_MS < 120 * 1000, 'the Claude read MODEL_TIMEOUT_MS ' + file.MODEL_TIMEOUT_MS + ' is not under the relay\'s 120 s');
});
