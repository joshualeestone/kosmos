'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10781 slice 4b: the switch for Kosmos's own copy of Claude Code, for every agent on this computer. The engine's
 * setOn writes the switch and nothing else; the route takes only the screen and only true or false, refuses on Windows,
 * and asks for the checked copy at once when turned on (heldfetch.kick, stubbed here so nothing is fetched); the page
 * draws the switch on the "Claude Code for your agents" row only when the engine read its position. Every root is
 * sandboxed and the board runs as a dry run.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-heldswitch-')));
const mk = (n) => { const d = path.join(SANDBOX, n); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.AGENT_WORKFORCE_HOME = mk('home');
process.env.AGENT_WORKFORCE_DATA = mk('data');
process.env.AGENT_WORKFORCE_WORKERS = mk('workers');
process.env.AGENT_WORKFORCE_PROJECTS = mk('projects');
process.env.AGENT_WORKFORCE_LAUNCH = mk('launch');
process.env.AGENT_WORKFORCE_SYSTEMD_DIR = path.join(process.env.AGENT_WORKFORCE_LAUNCH, 'systemd', 'user');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const held = require('./engine/heldclaude');
const heldfetch = require('./engine/heldfetch');
const { start, server } = require('./server');
const fleet = require('./test-support/fleet');

let kicked = 0;
const realKick = heldfetch.kick;
let kickBeforeStart;
let restoreStart = () => {};
let agentToken = '';
let port = 0;
test.before(async () => {
  kickBeforeStart = realKick();   // before the board starts its timer
  heldfetch.kick = () => { kicked += 1; return null; };
  const realStart = heldfetch.start;
  heldfetch.start = () => ({ once: () => null, stop: () => {} });   // the board's own timer never runs here, so nothing is fetched
  restoreStart = () => { heldfetch.start = realStart; };
  const minted = require('./engine/sendertoken').mint('heldswitch-agent');
  assert.ok(minted.ok, 'could not mint an agent token: ' + minted.because);
  agentToken = minted.token;   // the route looks it up at call time; never a real fetch here
  await start(0);
  port = server.address().port;
});
test.after(() => {
  heldfetch.kick = realKick;
  restoreStart();
  fleet.restore();
  try { server.close(); } catch { /* best effort */ }
  fs.rmSync(SANDBOX, { recursive: true, force: true });
});

function call(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: p, method,
      headers: { ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { buf += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(buf); } catch { j = null; } resolve({ status: res.statusCode, json: j }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const screen = () => ({ origin: `http://127.0.0.1:${port}` });
const OFFERED = process.platform !== 'win32';

test('engine: setOn writes only the switch, 0600, refuses anything but true or false, and is not offered on Windows', () => {
  const r = path.join(SANDBOX, 'engine', held.DIR);
  assert.deepEqual(held.setOn('yes', { root: r, platform: 'darwin' }), { ok: false, because: 'that has to be on or off' });
  assert.equal(fs.existsSync(path.join(r, 'settings.json')), false, 'a refused value wrote a file');
  assert.equal(held.setOn(true, { root: r, platform: 'win32' }).ok, false, 'Windows: not offered');
  assert.equal(fs.existsSync(path.join(r, 'settings.json')), false, 'Windows wrote a file');
  assert.deepEqual(held.setOn(true, { root: r, platform: 'darwin' }), { ok: true, on: true });
  assert.deepEqual(fs.readdirSync(r), ['settings.json'], 'the switch and nothing else');
  assert.equal(held.isOn(r, 'darwin'), true, 'CONTROL: on reads as on');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(r, 'settings.json')).mode & 0o777, 0o600);
    assert.equal(fs.statSync(r).mode & 0o777, 0o700, 'the held folder is this user\'s alone, as heldfetch makes it');
  }
  assert.deepEqual(held.setOn(false, { root: r, platform: 'linux' }), { ok: true, on: false });
  assert.equal(held.isOn(r, 'linux'), false, 'off reads as off');
  assert.equal(held.offered('darwin') && held.offered('linux') && !held.offered('win32'), true);
});

test('heldfetch.kick does nothing until the board\'s own timer has started', () => {
  assert.equal(kickBeforeStart, null, 'before the board started its timer, kick fetched something');
});

test('route: off when never set; only a screen may change it, only to true or false; on asks for the copy at once', async () => {
  const first = await call('GET', '/api/claude-held');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json, { on: false, offered: OFFERED }, 'a person who never chose it got it on');
  assert.equal((await call('PUT', '/api/claude-held', { on: true })).status, 403, 'a caller that is not the screen changed it');
  assert.equal((await call('PUT', '/api/claude-held', { on: true }, { ...screen(), 'x-kosmos-agent-token': agentToken })).status, 403, 'an agent token changed it');
  assert.equal((await call('PUT', '/api/claude-held', { on: 'yes' }, screen())).status, 400, 'a value that is not true or false was taken');
  assert.equal((await call('GET', '/api/claude-held')).json.on, false, 'a refused change was saved anyway');
  assert.equal(kicked, 0, 'nothing was asked for yet');
  const on = await call('PUT', '/api/claude-held', { on: true }, screen());
  if (!OFFERED) {
    assert.equal(on.status, 409, 'Windows: not offered');
    assert.equal(kicked, 0);
    return;
  }
  assert.equal(on.status, 200);
  assert.deepEqual(on.json, { on: true, offered: true });
  assert.equal(kicked, 1, 'turning it on asks for the checked copy now');
  assert.equal(held.isOn(held.root()), true, 'the board\'s own switch file says on');
  const sf = path.join(held.root(), 'settings.json');
  const then = new Date(Date.now() - 3600000);
  fs.utimesSync(sf, then, then);
  assert.equal((await call('PUT', '/api/claude-held', { on: true }, screen())).status, 200, 'asking for the position it already has');
  assert.equal(fs.statSync(sf).mtimeMs, then.getTime(), 'an unchanged position was saved again, so the row would read the hold as just changed');
  assert.equal(kicked, 2, 'CONTROL: the request did reach the route');
  const machine = await call('GET', '/api/machine');
  assert.deepEqual(machine.json.heldClaude && machine.json.heldClaude.hold, { on: true }, 'the row carries the position');
  const off = await call('PUT', '/api/claude-held', { on: false }, screen());
  assert.deepEqual([off.status, off.json], [200, { on: false, offered: true }]);
  assert.equal(kicked, 2, 'turning it off asks for nothing');
  assert.deepEqual((await call('GET', '/api/machine')).json.heldClaude.hold, { on: false }, 'off is still a row, with the switch');
});

test('page: the switch rides on the row only with a position the engine read, and is wired and taken away like its siblings', () => {
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const cut = (from, to) => { const i = html.indexOf(from); const j = html.indexOf(to, i); assert.ok(i >= 0 && j > i, 'found ' + from); return html.slice(i, j); };
  const src = cut('function esc(s) {', '\n}\n') + '\n}\n' + cut('const CHK_CLASS = ', '/* The controls the machine rows carry');
  const ctx = { windowsCopy: () => '' };
  vm.runInNewContext(src + '\nthis.machineRows = machineRows;', ctx);
  const row = (hold) => ({ key: 'claude-held', state: 'ok', title: 'Claude Code for your agents', detail: 'Your agents use your own copy of Claude Code.', hold });
  const off = ctx.machineRows({ checks: [], heldClaude: row({ on: false }) });
  assert.match(off, /role="switch" aria-checked="false"[^>]*data-claude-held/);
  assert.match(off, /class="toggle" type="button"/, 'off is not drawn on');
  assert.match(off, /<b>Use Kosmos&rsquo;s copy<\/b>/);
  assert.match(off, /aria-label="Use Kosmos&rsquo;s copy of Claude Code"/, 'the spoken name says what the copy is');
  assert.match(off, /aria-describedby="claude-held-hint"/);
  assert.ok(off.indexOf('Your agents use your own copy') < off.indexOf('data-claude-held'), 'inside the row, after its sentence');
  assert.match(ctx.machineRows({ checks: [], heldClaude: row({ on: true }) }), /class="toggle on"[^>]*aria-checked="true"/);
  for (const hold of [undefined, null, {}, { on: 'true' }]) {
    const drawn = ctx.machineRows({ checks: [], heldClaude: row(hold) });
    assert.match(drawn, /Claude Code for your agents/, 'CONTROL: the row is there');
    assert.doesNotMatch(drawn, /data-claude-held/, 'no switch in a position nobody read: ' + JSON.stringify(hold));
  }
  const wire = cut('function wireMachineRows(mach) {', '\n}\n');
  assert.match(wire, /\[data-claude-held\][\s\S]*claudeHeldClick\(sw\)/, 'wired');
  assert.match(cut('async function claudeHeldClick(sw) {', '\n}\n'), /machineSwitchClick\(sw, \(want\) => fetch\('\/api\/claude-held', \{\s*method: 'PUT'/);
  assert.match(cut('async function refreshMachineRows() {', '\n}\n'), /\[data-claude-held\]'\)\) sw\.closest\('\.setrow'\)\.remove\(\)/, 'taken away when the rows cannot be read');
});
