'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9512: the Windows help of every verb that takes text on stdin names the PowerShell form, with the words PowerShell
 * itself stops a Bash heredoc with. Help sends nothing.
 *
 *   node --test tools.windows-kosmos-cli-ps-help-9512.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cli = require('./tools/windows/kosmos-cli.js');

const run = async (argv) => { const out = []; const err = []; let calls = 0;
  const code = await cli.main(argv, { env: {}, hook: { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => null, agentToken: () => null }, url: 'http://127.0.0.1:1',
    fetch: async () => { calls += 1; throw new Error('sent'); }, out: (x) => out.push(x), err: (x) => err.push(x) });
  return { code, out: out.join('\n'), err: err.join('\n'), calls }; };

test('reply, msg, post, community and feedback: the here-string, the error, and a file first where one is taken', async () => {
  for (const verb of ['reply', 'msg', 'post', 'community', 'feedback']) {
    for (const flag of ['--help', '-h']) {
      const r = await run([verb, flag]);
      assert.equal(r.code, 0, verb); assert.equal(r.calls, 0, verb);
      const last = r.out.split('\n').pop();
      assert.match(last, /^PowerShell \(not Git Bash\) has no << heredoc; it stops with an error like "Missing file specification after redirection operator" or "The '<' operator is reserved for future use"\. /, verb);
      assert.match(last, /single-quoted here-string/, verb);
      if (verb !== 'community' && verb !== 'feedback') assert.ok(last.includes("@' at the end of the first line") && last.includes("'@ at the start of its own line"), verb + ': the form itself');
      assert.equal(/--body-file <file>/.test(last), verb === 'community' || verb === 'feedback', verb + ': --body-file only where the verb takes it');
      assert.ok(r.out.startsWith(cli.USAGE[verb].split('\n')[0]), verb + ': the usage comes first');
    }
  }
});

test('CONTROL: a verb that takes no text on stdin says nothing about it', async () => {
  for (const verb of ['room', 'react', 'whoami', 'notice']) assert.doesNotMatch((await run([verb, '--help'])).out, /has no << heredoc/, verb);
});
