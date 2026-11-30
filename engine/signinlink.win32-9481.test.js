'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#9481: the one-use pipe the Claude sign-in's link comes back through (a real named pipe on Windows), and the CLI's
   half of it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const signinlink = require('./signinlink');
const cli = require('../tools/windows/kosmos-cli.js');

const LINK = 'https://claude.com/cai/oauth/authorize?code=true&redirect_uri=http%3A%2F%2Flocalhost%3A50531%2Fcallback&state=ST';
/* Short: a unix socket path has about 100 characters. */
const DIR = fs.mkdtempSync(path.join(process.platform !== 'win32' && fs.realpathSync(os.tmpdir()).length > 60 ? '/tmp' : os.tmpdir(), 'sl-'));
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const soon = (p, ms = 300) => Promise.race([p, new Promise((r) => setTimeout(() => r('WAITING'), ms))]);

test('#9481: the link given to one end comes out of the other, once, and then nobody is listening', async () => {
  const c = await signinlink.listen({ program: 'C:\\Kosmos\\bin\\kosmos.exe', dir: DIR });
  assert.match(c.name, /^kosmos-signin-[0-9a-f]{32}$/);
  assert.deepEqual(c.env, { BROWSER: 'C:\\Kosmos\\bin\\kosmos.exe', KOSMOS_SIGNIN_PIPE: c.name });
  assert.equal(await soon(c.link, 50), 'WAITING');
  assert.equal(await signinlink.deliver(c.name, LINK, { dir: DIR }), true);
  assert.equal(await c.link, LINK);
  assert.equal(await signinlink.deliver(c.name, LINK, { dir: DIR }), false, 'a second link was taken');
});

test('#9481: a connection that says nothing does not keep the link out', async () => {
  const c = await signinlink.listen({ program: 'x', dir: DIR });
  const address = process.platform === 'win32' ? '\\\\.\\pipe\\' + c.name : path.join(DIR, c.name);
  const idle = require('node:net').connect(address);
  idle.on('error', () => {});
  await new Promise((r) => idle.once('connect', r));
  const gone = new Promise((r) => idle.once('close', r));
  idle.resume();
  await gone;
  assert.equal(await signinlink.deliver(c.name, LINK, { dir: DIR }), true);
  assert.equal(await c.link, LINK);
});

test('#9481: two sign-ins never share a pipe; a closed one answers null and takes nothing', async () => {
  const a = await signinlink.listen({ program: 'x', dir: DIR });
  const b = await signinlink.listen({ program: 'x', dir: DIR });
  assert.notEqual(a.name, b.name);
  a.close();
  assert.equal(await a.link, null);
  assert.equal(await signinlink.deliver(a.name, LINK, { dir: DIR }), false);
  assert.equal(await soon(b.link, 50), 'WAITING', 'closing one closed the other');
  b.close();
});

test('#9481: only an https link of a sane length goes, only to a name of this shape, and a program is needed to listen', async () => {
  const c = await signinlink.listen({ program: 'x', dir: DIR });
  for (const bad of ['http://claude.com/x', 'calc.exe', '', 'https://claude.com/a b', 'https://claude.com/' + 'a'.repeat(9000)]) assert.equal(await signinlink.deliver(c.name, bad, { dir: DIR }), false, bad.slice(0, 30));
  for (const name of ['', 'kosmos-signin-xyz', '..\\..\\pipe\\other', null]) assert.equal(await signinlink.deliver(name, LINK, { dir: DIR }), false, String(name));
  assert.equal(await soon(c.link, 50), 'WAITING');
  c.close();
  assert.equal(await signinlink.listen({ program: null }), null);
});

test('#9481: the opener is the zip\'s kosmos.exe, and nothing where it is not there', () => {
  const at = path.join('C:', 'Kosmos', 'bin');
  assert.equal(signinlink.openerProgram({ cliDir: at, exists: () => true }), path.join(at, 'kosmos.exe'));
  assert.equal(signinlink.openerProgram({ cliDir: at, exists: () => false }), null);
  assert.equal(signinlink.openerProgram({ cliDir: null, exists: () => true }), null);
  assert.equal(signinlink.openerProgram(), null, 'a source checkout has none');
});

test('#9481: the CLI hands the link on only when it was started as that opener, and prints nothing', async () => {
  const run = async (argv, env, taken = true) => {
    const lines = []; const asked = [];
    const code = await cli.main(argv, { env, out: (s) => lines.push(s), err: (s) => lines.push(s), engine: { signinlink: { deliver: async (n, l) => { asked.push([n, l]); return taken; } } } });
    return { code, lines, asked };
  };
  const env = { KOSMOS_SIGNIN_PIPE: 'kosmos-signin-n' };
  assert.deepEqual(await run([LINK], env), { code: 0, lines: [], asked: [['kosmos-signin-n', LINK]] });
  assert.deepEqual(await run([LINK], env, false), { code: 1, lines: [], asked: [['kosmos-signin-n', LINK]] });
  assert.deepEqual((await run(['"' + LINK + '"'], env)).asked, [['kosmos-signin-n', LINK]], 'a quoted one');
  for (const argv of [[LINK, 'x'], ['open', LINK], ['http://x']]) assert.deepEqual(await run(argv, env), { code: 1, lines: [], asked: [] }, 'anything else is said nowhere: it may hold the live link');
  assert.ok((await run(['version-nope'], env)).lines.length > 0, 'an ordinary command is answered as ever');
  const broken = await cli.main([LINK], { env, out: () => assert.fail('printed'), err: () => assert.fail('printed'), engine: { signinlink: { deliver: async () => { throw new Error(LINK); } } } });
  assert.equal(broken, 1, 'a failure is quiet: its message may hold the link');
  const plain = await run([LINK], {});
  assert.deepEqual(plain.asked, []);
  assert.ok(plain.lines.length > 0, 'CONTROL: the ordinary answer without the variable');
});
