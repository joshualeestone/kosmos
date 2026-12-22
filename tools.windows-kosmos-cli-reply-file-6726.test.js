'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #6726: `kosmos reply --file <path>` on the Windows CLI (tools/windows/kosmos-cli.js), the parity half of
 * cli.reply-file-6726.test.js, arm for arm. The board decides which files may go (server.reply-file-6726.test.js);
 * these arms cover what the command adds. fetch is injected, so no board is needed; the harness is
 * tools.windows-kosmos-cli-reply-stdin-4582.test.js's.
 *
 *   node --test tools.windows-kosmos-cli-reply-file-6726.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cli = require('./tools/windows/kosmos-cli');

const AGENT = 'ab'.repeat(32);
const BOARD = 'cd'.repeat(32);
const hookStub = { resolveUrl: () => 'http://127.0.0.1:1', readBoardToken: () => BOARD, agentToken: (env) => (/^[0-9a-f]+$/.test(env.KOSMOS_AGENT_TOKEN || '') ? env.KOSMOS_AGENT_TOKEN : null) };

async function run(argv, answer, readStdin, extra) {
  const calls = [];
  const out = [];
  const err = [];
  const code = await cli.main(argv, {
    env: { KOSMOS_AGENT_TOKEN: AGENT },
    hook: hookStub,
    readStdin: readStdin || (async () => { throw new Error('stdin was read without --stdin'); }),
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    ...(extra || {}),
    fetch: async (url, init) => {
      const route = url.replace('http://127.0.0.1:1', '');
      calls.push({ route, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
      const a = answer(route, init);
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return { status: a.status || 200, text: async () => text };
    },
  });
  return { code, calls, out: out.join('\n'), err: err.join('\n') };
}
const kept = () => ({ body: { kept: true } });
const replies = (r) => r.calls.filter((c) => c.route === '/api/reply');
/* Literal absolute paths for the platform running this (never path.resolve: on a runner whose folder is a network
   path it would give \\host\share\..., which the CLI refuses on purpose). */
const ON_WINDOWS = process.platform === 'win32';
const abs = (...parts) => (ON_WINDOWS ? 'C:\\' + parts.join('\\') : '/' + parts.join('/'));
const ABS = abs('x', 'Files', 'cut.mp4');
/* The folder the command runs in, injected as a literal, so a relative path's expected result does not depend on
   where this suite runs (a network folder on Windows is refused on purpose; `/` on a Mac must not give `//`). */
const HERE = ON_WINDOWS ? 'C:\\work' : '/work';
const atHere = { cwd: () => HERE };

test('#6726: --file sends an absolute path with the words, and says what was attached', async () => {
  const r = await run(['reply', '--file', ABS, 'Here', 'it', 'is'], kept);
  assert.equal(r.code, 0, r.err);
  assert.equal(replies(r).length, 1);
  assert.deepEqual(replies(r)[0].body, { text: 'Here it is', from_pane: '', file: ABS });
  assert.equal(replies(r)[0].headers['x-kosmos-agent-token'], AGENT);
  assert.match(r.out, /Sent, with cut\.mp4 attached\. It is in their conversation with you\./);
});

test('#6726: a relative path is made absolute from where the command runs, joined as text', async () => {
  const r = await run(['reply', '--file=Files/notes.md', 'notes'], kept, undefined, atHere);
  assert.equal(r.code, 0, r.err);
  assert.equal(replies(r)[0].body.file, ON_WINDOWS ? HERE + '\\Files\\notes.md' : HERE + '/Files/notes.md');
  /* The root folder joins without a doubled separator. */
  if (!ON_WINDOWS) {
    const root = await run(['reply', '--file=Files/notes.md', 'notes'], kept, undefined, { cwd: () => '/' });
    assert.equal(replies(root)[0].body.file, '/Files/notes.md');
  }
});

test('#6726 review 1: a .. in the path reaches the board as given (the board refuses it there, as on a Mac)', async () => {
  const rel = await run(['reply', '--file', 'Files/sub/../x.txt', 'x'], kept, undefined, atHere);
  assert.equal(rel.code, 0, rel.err);
  assert.equal(replies(rel)[0].body.file, ON_WINDOWS ? HERE + '\\Files\\sub\\..\\x.txt' : HERE + '/Files/sub/../x.txt', 'the .. was rewritten before it was sent');
  const dotted = abs('a', 'Files', 'sub', '..', 'x.txt');
  const given = await run(['reply', '--file', dotted, 'x'], kept);
  assert.equal(given.code, 0, given.err);
  assert.equal(replies(given)[0].body.file, dotted, 'an absolute path was rewritten before it was sent');
});

test('#6726 review 1: the Windows path forms, with the Windows path rules on any machine', () => {
  const W = path.win32;
  const cwd = 'C:\\Users\\a\\';
  assert.equal(cli.replyFileAbsolute('C:\\a\\..\\x.txt', () => cwd, W), 'C:\\a\\..\\x.txt');
  assert.equal(cli.replyFileAbsolute('c:/a/x.txt', () => cwd, W), 'c:\\a\\x.txt', 'review 10: a drive path is sent with backslashes only');
  assert.equal(cli.replyFileAbsolute('Files/sub/x.txt', () => cwd, W), 'C:\\Users\\a\\Files\\sub\\x.txt', 'review 10: a joined path is sent with backslashes only');
  assert.equal(cli.replyFileAbsolute('C:/a/../x.txt', () => cwd, W), 'C:\\a\\..\\x.txt', 'the .. survives the swap');
  assert.equal(cli.replyFileAbsolute('C:\\x.txt', () => { throw new Error('the folder was read'); }, W), 'C:\\x.txt', 'review 10: an absolute path never reads the folder');
  assert.equal(cli.replyFileAbsolute('x.txt', () => '', W), null, 'review 12: no folder, refused');
  assert.equal(cli.replyFileAbsolute('x.txt', () => '', path.posix), null, 'review 12: no folder is never joined onto /');
  assert.equal(cli.replyFileAbsolute('\\\\srv\\share\\x.txt', () => cwd, W), null, 'a network path was sent (review 3)');
  assert.equal(cli.replyFileAbsolute('//srv/share/x.txt', () => cwd, W), null, 'a network path was sent (review 3)');
  assert.equal(cli.replyFileAbsolute('\\\\?\\C:\\x.txt', () => cwd, W), null, 'a device path was sent (review 3)');
  assert.equal(cli.replyFileAbsolute('x.txt', () => '\\\\srv\\share\\dir', W), null, 'a relative path from a network folder was sent');
  assert.equal(cli.replyFileAbsolute('Files\\x.txt', () => cwd, W), 'C:\\Users\\a\\Files\\x.txt');
  assert.equal(cli.replyFileAbsolute('C:foo.txt', () => cwd, W), null, 'a drive with no folder was sent');
  assert.equal(cli.replyFileAbsolute('\\foo.txt', () => cwd, W), null, 'a folder with no drive was sent');
  assert.equal(cli.replyFileAbsolute('/foo.txt', () => cwd, W), null, 'a folder with no drive was sent');
  /* CONTROL: the posix rules take /foo as absolute and join a relative one onto the folder. */
  assert.equal(cli.replyFileAbsolute('/foo.txt', () => '/w', path.posix), '/foo.txt');
  assert.equal(cli.replyFileAbsolute('a/../b', () => '/w', path.posix), '/w/a/../b');
});

test('#6726 review 3: under the Windows path rules, reply refuses a path with no drive and sends one on a drive', async () => {
  const win = { pathRules: path.win32 };
  for (const bad of ['C:foo.txt', '\\\\host\\share\\x.txt', '/foo.txt', '//c/x.txt', '\\foo.txt']) {
    const r = await run(['reply', '--file', bad, 'x'], kept, undefined, win);
    assert.equal(r.code, 2, bad + ': ' + r.err);
    assert.match(r.err, /Give the file's full path on this computer, starting with its drive/, bad);
    assert.equal(replies(r).length, 0, bad + ' reached the board');
  }
  /* kosmos#11199: a drive as Git Bash writes it is that drive. */
  const bash = await run(['reply', '--file', '/c/Users/a/Files/x.txt', 'x'], kept, undefined, win);
  assert.equal(bash.code, 0, bash.err);
  assert.equal(replies(bash)[0].body.file, 'C:\\Users\\a\\Files\\x.txt');
  /* Review 4: a relative path is joined onto the folder through verbReply too, by the Windows rules. */
  const rel = await run(['reply', '--file', 'Files\\notes.md', 'x'], kept, undefined, { ...win, cwd: () => 'C:\\Users\\a\\' });
  assert.equal(rel.code, 0, rel.err);
  assert.equal(replies(rel)[0].body.file, 'C:\\Users\\a\\Files\\notes.md');
  /* Review 7: a path the drive rules refuse but that carries an escape sequence is refused for the control character
     first, so the refusal never echoes it to the terminal. */
  const esc = await run(['reply', '--file', 'C:foo\u001b[2J.txt', 'x'], kept, undefined, win);
  assert.equal(esc.code, 2, esc.err);
  assert.match(esc.err, /control character in it, so it cannot be attached/);
  assert.ok(!esc.err.includes('\u001b'), 'the escape sequence reached the terminal');
  /* And a folder carrying one is shown with it replaced. */
  const escDir = await run(['reply', '--file', 'Files\\x.txt', 'x'], kept, undefined, { ...win, cwd: () => '\\\\host\\s\u001b[2J' });
  assert.equal(escDir.code, 2, escDir.err);
  assert.ok(!escDir.err.includes('\u001b'), 'the folder\'s escape sequence reached the terminal');
  /* Review 13: a /c/... path with a .. (left unconverted by the shim) is refused for the .., not for a missing drive. */
  const dd = await run(['reply', '--file', '/c/Users/a/Files/sub/../x.txt', 'x'], kept, undefined, win);
  assert.equal(dd.code, 2, dd.err);
  assert.match(dd.err, /A path with \.\. in it cannot be attached/);
  assert.equal(replies(dd).length, 0);
  /* Review 14: with the folder unreadable, a relative ../x is refused for the folder, the more useful reason. */
  const goneDd = await run(['reply', '--file', '../x.txt', 'x'], kept, undefined, { cwd: () => { throw Object.assign(new Error('uv_cwd'), { code: 'ENOENT' }); } });
  assert.equal(goneDd.code, 2, goneDd.err);
  assert.match(goneDd.err, /could not be read/);
  /* Review 12: a working folder deleted under the command is a refusal, not a crash. */
  const gone = await run(['reply', '--file', 'Files/x.txt', 'x'], kept, undefined, { cwd: () => { const e = new Error('uv_cwd'); e.code = 'ENOENT'; throw e; } });
  assert.equal(gone.code, 2, gone.err);
  assert.match(gone.err, /could not be read/);
  assert.equal(replies(gone).length, 0);
  /* Review 6: a relative path from a folder that is not on a drive is refused, and the refusal names that folder. */
  const share = await run(['reply', '--file', 'Files\\notes.md', 'x'], kept, undefined, { ...win, cwd: () => '\\\\host\\share\\w' });
  assert.equal(share.code, 2, share.err);
  assert.match(share.err, /is joined onto the folder this command runs in, and \\\\host\\share\\w is not on a drive/);
  assert.equal(replies(share).length, 0, 'a relative path from a network folder reached the board');
  /* CONTROL: a path on a drive is sent as given, and the file is named by the Windows rules (posix would name it whole). */
  const ok = await run(['reply', '--file', 'C:\\a\\Files\\cut.mp4', 'x'], kept, undefined, win);
  assert.equal(ok.code, 0, ok.err);
  assert.equal(replies(ok)[0].body.file, 'C:\\a\\Files\\cut.mp4');
  assert.match(ok.out, /Sent, with cut\.mp4 attached\./);
});

test('#6726 review 1: kosmos reply --help names --file, as install/kosmos\'s help does', async () => {
  const r = await run(['reply', '--help'], kept, undefined, { pathRules: path.posix });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.calls.length, 0, '--help sent something');
  assert.match(r.out, /Usage: kosmos reply \[--stdin\]/);
  assert.ok(r.out.includes(cli.USAGE_REPLY_FILE), 'reply --help does not show the --file line');
  // Review 14: the one exact pin on reply's help (the sibling help tests compare against helpFor itself).
  assert.equal(r.out.replace(/\n$/, '').split('\n').slice(0, -1).join('\n'), cli.USAGE.reply + '\n' + cli.USAGE_REPLY_FILE + '\n' + cli.USAGE_REPLY_OPTION + '\n' + cli.USAGE_REPLY_STATUS);   // and, last, kosmos#9512's PowerShell line (kosmos#9810: --status before it)
  assert.match(r.out, /\nPowerShell \(not Git Bash\) has no << heredoc[^\n]+\n?$/);
  /* Review 8, then 11-05: held back on Windows until #7221 and one real Windows run; taught there now, the same line. */
  const w = await run(['reply', '--help'], kept, undefined, { pathRules: path.win32 });
  assert.equal(w.code, 0, w.err);
  assert.equal(w.out.replace(/\n$/, '').split('\n').slice(0, -1).join('\n'), cli.USAGE.reply + '\n' + cli.USAGE_REPLY_FILE + '\n' + cli.USAGE_REPLY_OPTION + '\n' + cli.USAGE_REPLY_STATUS, 'the Windows help does not name --file');
  const bare = await run(['reply'], kept, undefined, { pathRules: path.win32 });
  assert.equal(bare.code, 2);
  assert.ok(bare.err.includes(cli.USAGE_REPLY_FILE), 'the Windows usage a bare reply prints does not name --file');
});

test('#6726: --file after the words is still the flag; past -- it is words', async () => {
  const late = await run(['reply', 'the cut', '--file', ABS], kept);
  assert.equal(late.code, 0, late.err);
  assert.equal(replies(late)[0].body.file, ABS);
  assert.equal(replies(late)[0].body.text, 'the cut');
  const words = await run(['reply', '--', 'use', '--file', 'to', 'attach'], kept);
  assert.equal(words.code, 0, words.err);
  assert.equal(replies(words)[0].body.file, undefined, 'a --file past -- was taken as the flag');
  assert.equal(replies(words)[0].body.text, 'use --file to attach');
});

test('#6726: --file needs no words (the board names the message after the file)', async () => {
  const r = await run(['reply', '--file', ABS], kept);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(replies(r)[0].body, { text: '', from_pane: '', file: ABS });
});

test('#6726: --file goes with --stdin, the words from the pipe', async () => {
  const r = await run(['reply', '--file', ABS, '--stdin'], kept, async () => ({ text: 'piped `words`', ended: true }));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(replies(r)[0].body, { text: 'piped `words`', from_pane: '', file: ABS });
});

test('#6726 CONTROL: with no file and no words it is still the usage, which now names --file', async () => {
  const r = await run(['reply'], kept, undefined, { pathRules: path.posix });
  assert.equal(r.code, 2);
  assert.equal(r.calls.length, 0);
  assert.match(r.err, /Usage: kosmos reply \[--stdin\]/);
  assert.match(r.err, /kosmos reply --file <path>/);
});

test('#6726: the --file usage line is word for word the one install/kosmos prints', () => {
  const src = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8');
  const m = src.match(/say "( {7}kosmos reply --file <path> .*)"\s+# #6726/);
  assert.ok(m, 'install/kosmos no longer prints the --file usage line this pins');
  assert.equal(m[1].replace(/\\"/g, '"'), cli.USAGE_REPLY_FILE);
});

test('#6726, kosmos#10699: refusals send nothing (the same file twice, over 10, no path, an option as the path)', async () => {
  const twice = await run(['reply', '--file', ABS, '--file', ABS, 'x'], kept);
  assert.equal(twice.code, 2);
  assert.match(twice.err, /--file named cut\.mp4 twice, so nothing was sent/);
  const many = [];
  for (let i = 0; i < 11; i++) many.push('--file', abs('x', 'f' + i));
  const over = await run(['reply', ...many, 'x'], kept);
  assert.equal(over.code, 2);
  assert.match(over.err, /More than 10 files, so nothing was sent/);
  assert.equal(replies(over).length, 0);
  for (const args of [['reply', '--file'], ['reply', '--file='], ['reply', '--file', '--stdin'], ['reply', '--file', '--']]) {
    const r = await run(args, kept);
    assert.equal(r.code, 2, args.join(' ') + ': ' + r.err);
    assert.match(r.err, /--file needs the path of the file to attach/, args.join(' '));
    assert.equal(replies(r).length, 0, args.join(' ') + ' reached the board');
  }
  assert.equal(replies(twice).length, 0, 'a refused --file reached the board');
});

test('#6726: the board\'s refusal is said, and the command fails', async () => {
  const r = await run(['reply', '--file', ABS, 'x'], () => ({ body: { kept: false, because: 'only a file directly in your Files folder, or inside the folder of a project you are on, can be attached' } }));
  assert.equal(r.code, 1);
  assert.match(r.err, /That was not kept: only a file directly in your Files folder/);
});

test('#6726: on a wrong-world board a reply with a file is not kept for later', async () => {
  const keptForLater = [];
  const outbox = { keepFromClient: (x) => { keptForLater.push(x); return { ok: true }; }, WRONG_WORLD_SENTENCES: { kept: 'Kept for later.' } };
  const wrongWorld = () => ({ status: 421, body: { wrongWorld: true, serving: 'default' } });
  const r = await run(['reply', '--file', ABS, 'x'], wrongWorld, undefined, { outbox });
  assert.equal(r.code, 1, r.err);
  assert.match(r.err, /a reply with a file is not kept for later/);
  assert.equal(keptForLater.length, 0, 'it was put in the outbox');
  /* CONTROL: the same board keeps a reply with no file, through the same injected outbox. */
  const plain = await run(['reply', 'x'], wrongWorld, undefined, { outbox });
  assert.equal(plain.code, 0, plain.err);
  assert.equal(keptForLater.length, 1, 'the control reply was not kept, so the arm above proves nothing');
});

test('#6726 r1-7: a path with a line break, a tab or another control character is refused, and nothing is sent', async () => {
  /* Each is absolute on the platform running this, so the control character is what is refused (review 3). */
  for (const bad of [abs('x', 'Files', 'two\nlines.txt'), abs('x', 'Files', 'tab\there.txt'), abs('x', 'Files', 'bell\u0007.txt'), abs('x', 'Files', 'nel\u0085.txt'), 'rel\u001fative.txt']) {
    const r = await run(['reply', '--file', bad, 'x'], kept, undefined, atHere);
    assert.equal(r.code, 2, JSON.stringify(bad) + ': ' + r.err);
    assert.match(r.err, /control character in it, so it cannot be attached/, JSON.stringify(bad));
    assert.equal(replies(r).length, 0, 'a path with a control character reached the board');
  }
  /* CONTROL: quotes, a backslash and non-ASCII letters arrive exactly as written. */
  const name = abs('x', 'Files', 'say "hi" \\ café.txt');
  const ok = await run(['reply', '--file', name, 'x'], kept);
  assert.equal(ok.code, 0, ok.err);
  assert.equal(replies(ok)[0].body.file, name);
});

test('#6726 r3-6: the command names the file as the board saved it (a link names the file it points at)', async () => {
  const r = await run(['reply', '--file', abs('x', 'Files', 'report-link.pdf'), 'here'], () => ({ body: { kept: true, because: null, attached: 'notes-real.txt' } }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Sent, with notes-real\.txt attached\./);
  assert.doesNotMatch(r.out, /report-link\.pdf attached/);
  /* Review 10: a saved name with a control character in it (C1 CSI here) is not written to the terminal; the given
     name stands in for it. */
  const c = await run(['reply', '--file', abs('x', 'Files', 'report-link.pdf'), 'here'], () => ({ body: { kept: true, because: null, attached: 'evil\u009b2J.txt' } }));
  assert.equal(c.code, 0, c.err);
  assert.ok(!c.out.includes('\u009b'), 'a control character from the saved name reached the terminal');
  assert.match(c.out, /Sent, with report-link\.pdf attached\./);
});

test('#6726 r4-5: a saved name with a double quote arrives whole (the JSON is parsed, never cut)', async () => {
  const r = await run(['reply', '--file', abs('x', 'Files', 'say "hi".txt'), 'here'], () => ({ body: '{"kept":true,"because":null,"attached":"say \\"hi\\".txt"}' }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Sent, with say "hi"\.txt attached\./);
});

/* #6726 review 3: the Git Bash shim (tools/windows/kosmos.sh) turns MSYS path conversion off for every argument, so
   it converts --file's value for reply itself, as it does --body-file's: /c/Users/... typed in Git Bash would
   otherwise reach Windows node unconverted and be refused. Run on any machine with a stand-in cygpath (marks what it
   converted) and a stand-in node (prints the arguments it got). */
/* A stand-in cygpath, so this is the shim's logic, not Windows coverage: the real cygpath -w output is checked in the
   one real Windows run (plan, "For the one real Windows run"). */
test('#6726 review 3: the Git Bash shim converts reply --file\'s value, and nothing else', { skip: ON_WINDOWS && 'needs /bin/sh and a shebang node stand-in' }, () => {
  const cp = require('node:child_process');
  const os = require('node:os');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-shim-6726-')));
  try {
    for (const d of ['bin', 'runtime', 'fakebin']) fs.mkdirSync(path.join(root, d));
    fs.writeFileSync(path.join(root, 'bin', 'kosmos'), fs.readFileSync(path.join(__dirname, 'tools', 'windows', 'kosmos.sh'), 'utf8').replace(/\r/g, ''));
    fs.writeFileSync(path.join(root, 'bin', 'kosmos-cli.js'), '');
    fs.writeFileSync(path.join(root, 'runtime', 'node.exe'), '#!/bin/sh\nshift\nfor a do printf "[%s]\\n" "$a"; done\n', { mode: 0o755 });
    fs.writeFileSync(path.join(root, 'fakebin', 'cygpath'), '#!/bin/sh\n[ "$1" = -w ] && shift\n[ "$1" = -- ] && shift\ncase $1 in */runtime/node.exe|*/kosmos-cli.js) printf "%s\\n" "$1" ;; *) printf "CONV:%s\\n" "$1" ;; esac\n', { mode: 0o755 });
    const sh = (args) => cp.execFileSync('/bin/sh', [path.join(root, 'bin', 'kosmos'), ...args], { env: { PATH: path.join(root, 'fakebin') + ':/usr/bin:/bin' }, encoding: 'utf8' });
    assert.equal(sh(['reply', '--file', '/c/Users/a/Files/x.txt', 'see /c/y']), '[reply]\n[--file]\n[CONV:/c/Users/a/Files/x.txt]\n[see /c/y]\n');
    assert.equal(sh(['reply', 'the cut', '--file=/tmp/a.mov']), '[reply]\n[the cut]\n[--file=CONV:/tmp/a.mov]\n');
    /* CONTROLS: past -- it is words; a relative path is left for the CLI; the --file of a verb that takes none is not touched; and
       --body-file is still converted for community. */
    assert.equal(sh(['reply', '--', '--file', '/c/z']), '[reply]\n[--]\n[--file]\n[/c/z]\n');
    assert.equal(sh(['reply', '--file', 'Files/x.txt']), '[reply]\n[--file]\n[Files/x.txt]\n');
    assert.equal(sh(['fingerprint', '/tmp/q', 'sha256:ab']), '[fingerprint]\n[CONV:/tmp/q]\n[sha256:ab]\n');
    assert.equal(sh(['project', 'who', '/c/q']), '[project]\n[who]\n[CONV:/c/q]\n');
    assert.equal(sh(['project', 'show', '/c/q']), '[project]\n[show]\n[/c/q]\n');
    assert.equal(sh(['msg', 'ada', '--file', '/c/q']), '[msg]\n[ada]\n[--file]\n[/c/q]\n');
    assert.equal(sh(['task', 'add', 'p1', '--file', '/c/q']), '[task]\n[add]\n[p1]\n[--file]\n[/c/q]\n');
    /* kosmos#11199: post and the task verbs that take a file have it converted too; words are still as typed. */
    assert.equal(sh(['post', 'p1', '--file', '/c/q', 'see /c/y']), '[post]\n[p1]\n[--file]\n[CONV:/c/q]\n[see /c/y]\n');
    for (const verb of ['built', 'check', 'review', 'ran', 'wake']) {
      assert.equal(sh(['task', verb, 'p1', '4', '/c/y', '--file', '/tmp/q', '--file', '/c/r']), '[task]\n[' + verb + ']\n[p1]\n[4]\n[/c/y]\n[--file]\n[CONV:/tmp/q]\n[--file]\n[CONV:/c/r]\n');
    }
    assert.equal(sh(['community', 'post', '--body-file', '/tmp/b']), '[community]\n[post]\n[--body-file]\n[CONV:/tmp/b]\n');
    assert.equal(sh(['reply', '--body-file', '/tmp/b', 'x']), '[reply]\n[--body-file]\n[/tmp/b]\n[x]\n');
    /* Review 12: a reply --file value with a .. is not converted (cygpath would shorten it), in either form; the same
       value without .. is (the control above). */
    assert.equal(sh(['reply', '--file', '/c/Users/a/Files/sub/../x.txt', 'x']), '[reply]\n[--file]\n[/c/Users/a/Files/sub/../x.txt]\n[x]\n');
    assert.equal(sh(['reply', '--file=/c/a/..', 'x']), '[reply]\n[--file=/c/a/..]\n[x]\n');
    assert.equal(sh(['reply', '--file', '/c/a/..b/x', 'x']), '[reply]\n[--file]\n[CONV:/c/a/..b/x]\n[x]\n', 'a name that only starts with .. is still converted');
    assert.equal(sh(['reply', '--file', '/c/a/sub\\..\\x.txt', 'x']), '[reply]\n[--file]\n[/c/a/sub\\..\\x.txt]\n[x]\n', 'review 14: a backslash .. is not converted either');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

/* kosmos#10699, as install/kosmos: several files in one reply. `file` is the first (an older board reads it), `files` the
   list; all went only when the board answers attachedAll. */
test('kosmos#10699: two --file send one reply with both, and say so when the board took both', async () => {
  const B = abs('x', 'Files', 'b.png');
  const r = await run(['reply', '--file', ABS, 'these two', '--file', B], () => ({ body: { kept: true, attached: 'cut.mp4', attachedAll: ['cut.mp4', 'b.png'] } }));
  assert.equal(r.code, 0, r.err);
  assert.equal(replies(r).length, 1);
  assert.deepEqual(replies(r)[0].body, { text: 'these two', from_pane: '', file: ABS, files: [ABS, B] });
  assert.match(r.out, /^Sent, with 2 files attached in one message\./);
});

test('kosmos#10699: an older board takes only the first, and the command names the rest', async () => {
  const r = await run(['reply', '--file', ABS, '--file', abs('x', 'b.png'), '--file', abs('x', 'c.pdf'), 'x'], () => ({ body: { kept: true, attached: 'cut.mp4' } }));
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^Sent, but with only cut\.mp4 attached: this Kosmos is older and takes one file per reply, so b\.png, c\.pdf did not go\./);
});

test('kosmos#10699 CONTROL: one --file sends no files list', async () => {
  const r = await run(['reply', '--file', ABS, 'x'], () => ({ body: { kept: true, attached: 'cut.mp4', attachedAll: ['cut.mp4'] } }));
  assert.equal('files' in replies(r)[0].body, false);
  assert.match(r.out, /^Sent, with cut\.mp4 attached\./);
});

/* kosmos#10699 part 2, as install/kosmos (cli.reply-options-10699.test.js). */
test('kosmos#10699: --option (both spellings, before --) sends the answers; a board that kept them is said', async () => {
  const r = await run(['reply', '--option', 'Yes', 'Ship it?', '--option=Not "yet"'], () => ({ body: { kept: true, optionsKept: 2 } }));
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(replies(r)[0].body, { text: 'Ship it?', from_pane: '', options: ['Yes', 'Not "yet"'] });
  assert.match(r.out, /Sent, with 2 answers to tap\. It is in their conversation with you\./);
});

test('kosmos#10699: an older board (no optionsKept) is said, and the reply still went', async () => {
  const r = await run(['reply', '--option', 'Yes', '--option', 'No', 'Q?'], kept);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /This Kosmos is older and shows no answer buttons/);
  assert.match(r.out, /Sent\. It is in their conversation with you\./);
});

test('kosmos#10699: --option with no words is refused before the network; past -- it is words; the usage line matches the Mac one', async () => {
  for (const args of [['reply', 'Q?', '--option'], ['reply', '--option=', 'Q?'], ['reply', '--option', '--stdin']]) {
    const r = await run(args, kept);
    assert.equal(r.code, 2, args.join(' '));
    assert.equal(r.calls.length, 0, args.join(' '));
    assert.match(r.err, /--option needs the answer's words/);
  }
  const words = await run(['reply', '--', 'use', '--option', 'Yes'], kept);
  assert.equal(words.code, 0, words.err);
  assert.equal(replies(words)[0].body.options, undefined);
  const src = fs.readFileSync(path.join(__dirname, 'install', 'kosmos'), 'utf8');
  const m = src.match(/say "( {7}kosmos reply --option <answer> .*)"\s+# kosmos#10699/);
  assert.ok(m, 'install/kosmos no longer prints the --option usage line this pins');
  assert.equal(m[1].replace(/\\"/g, '"'), cli.USAGE_REPLY_OPTION);
});

test('kosmos#10699: more than 6 --option is refused before the network (Windows, as the Mac)', async () => {
  const args = ['reply'];
  for (let i = 1; i <= 7; i++) args.push('--option', 'a' + i);
  const r = await run(args.concat('Q?'), kept);
  assert.equal(r.code, 2);
  assert.equal(r.calls.length, 0);
  assert.match(r.err, /More than 6 answers, so nothing was sent/);
});

test('kosmos#10699: an answer with a control character is refused before the network (Windows, as the Mac)', async () => {
  const r = await run(['reply', '--option', 'a\u0001b', 'Q?'], kept);
  assert.equal(r.code, 2);
  assert.equal(r.calls.length, 0);
  assert.match(r.err, /An answer has a control character in it/);
});

test('#11745: reply --file of a drive path Git Bash stripped of its backslashes names the cause; other refusals do not', async () => {
  const win = { pathRules: path.win32 };
  const r = await run(['reply', '--file', 'C:UsersmeFilesx.txt', 'x'], kept, undefined, win);
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /starting with its drive \(C:\/\.\.\.\), so .*: C:UsersmeFilesx\.txt is not one; the path has no folder separators: in Git Bash a backslash is removed before kosmos sees it/);
  assert.doesNotMatch(r.err, /C:\\\.\.\./, 'the hint must not also offer the backslash form Git Bash strips');
  assert.equal(replies(r).length, 0);
  // C:foo/bar.txt and C:foo\bar.txt are drive-relative with a separator: refused, but not that shape.
  for (const bad of ['\\\\host\\share\\x.txt', '/foo.txt', '\\foo.txt', 'C:foo/bar.txt', 'C:foo\\bar.txt']) {
    const c = await run(['reply', '--file', bad, 'x'], kept, undefined, win);
    assert.equal(c.code, 2, bad + ': ' + c.err);
    assert.match(c.err, /starting with its drive \(C:\/\.\.\. or C:\\\.\.\.\)|on a drive|full path/, bad);
    assert.doesNotMatch(c.err, /no folder separators/, bad);
  }
});

test('#11745: task check --file of a path Git Bash stripped of its backslashes names the cause and offers only C:/...; a drive-relative path with a separator does not', async () => {
  const win = { pathRules: path.win32 };
  const r = await run(['task', 'check', 'p1', '3', '1', 'met', 'opened it', '--file', 'C:UsersmeFilesshot.png'], kept, undefined, win);
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /Give the full path of the file for check 1 on this computer, starting with its drive \(C:\/\.\.\.\), so nothing was sent\. The path has no folder separators: in Git Bash a backslash is removed before kosmos sees it/);
  assert.doesNotMatch(r.err, /C:\\\.\.\./);
  assert.equal(r.calls ? r.calls.length : replies(r).length, 0);
  const c = await run(['task', 'check', 'p1', '3', '1', 'met', 'opened it', '--file', 'C:foo/shot.png'], kept, undefined, win);
  assert.equal(c.code, 2, c.err);
  assert.match(c.err, /starting with its drive \(C:\/\.\.\. or C:\\\.\.\.\), so nothing was sent\.$/m);
  assert.doesNotMatch(c.err, /no folder separators/);
});
