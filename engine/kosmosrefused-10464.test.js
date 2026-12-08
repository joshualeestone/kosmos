'use strict';
/* kosmos#10464: two command shapes the #10454 refusal notice did not read: a pipe into a read-only filter that carries
   a redirection to a file descriptor or /dev/null, and a heredoc whose first line pipes onward. */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const kr = require('./kosmosrefused');

test('#10464: a filter stage with a redirection to a file descriptor or /dev/null is still one kosmos call', () => {
  assert.equal(kr.kosmosCallOf('kosmos task list p | head -n 5 2>&1'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head -n 5 >/dev/null'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos task list p 2>&1 | tail -3 2>/dev/null'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos room p | wc -l &>/dev/null'), 'room');
});

test('#10464: a heredoc whose first line pipes into a filter is one kosmos call; its body is data', () => {
  assert.equal(kr.kosmosCallOf("kosmos post --stdin r <<'E' | head\nhi\nE"), 'post');
  assert.equal(kr.kosmosCallOf('kosmos reply --stdin <<KOSMOS_END | tail -1\nhello | there; rm x\nKOSMOS_END'), 'reply');
  assert.equal(kr.kosmosCallOf("kosmos post --stdin r <<'E' 2>&1 | wc -l\nx\nE"), 'post');
});

test('#10464 controls: what can be refused for another reason is still not read', () => {
  assert.equal(kr.kosmosCallOf('kosmos task list p | head > out.txt'), null, 'a redirection to a file');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head >out.txt 2>&1'), null, 'a redirection to a file, no space');
  assert.equal(kr.kosmosCallOf('kosmos task list p | grep x 2>&1'), null, 'a filter a rule may deny');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head 2>&1 | sh'), null, 'a pipe into a shell');
  assert.equal(kr.kosmosCallOf("kosmos post --stdin r <<'E' | jq .\nx\nE"), null, 'a heredoc piped into jq');
  assert.equal(kr.kosmosCallOf("kosmos post --stdin r <<'E' | head; rm -rf x\nx\nE"), null, 'a heredoc line chained on');
  assert.equal(kr.kosmosCallOf("kosmos post r <<'E' || echo no\nx\nE"), null, 'an || after the heredoc');
});

test('#10464: a refused heredoc-and-pipe command in a transcript raises the notice', () => {
  const t = '2026-12-08T07:00:00.000Z';
  const cmd = "kosmos post --stdin r <<'E' | head\nhi\nE";
  const lines = [
    JSON.stringify({ type: 'assistant', timestamp: t, message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: cmd } }] } }),
    JSON.stringify({ type: 'user', timestamp: t, message: { content: [{ type: 'tool_result', tool_use_id: 'a', is_error: true, content: 'Permission to use Bash with command ' + cmd + ' has been denied.' }] } }),
  ].join('\n') + '\n';
  const { refused, through } = kr.scanText(lines, new Map());
  assert.equal(refused.length, 1, 'one refusal read');
  assert.equal(JSON.stringify(refused[0]).includes('"post"'), true, 'keyed by post: ' + JSON.stringify(refused[0]));
  assert.equal(through.length, 0);
});

test('#10464 review 1: a heredoc opens only outside quotes, holds no quote in its redirections, and ends at its first tag line', () => {
  assert.equal(kr.kosmosCallOf('kosmos post "<<E | head"\nrm -rf y\nE'), null, 'a quoted <<E opens nothing; rm runs');
  assert.equal(kr.kosmosCallOf('kosmos post "<<E 2>x"\nrm -rf y\nE'), null, 'a quote closing inside a redirection');
  assert.equal(kr.kosmosCallOf('kosmos post "<<E 2>x" | head\nrm -rf y\nE'), null);
  assert.equal(kr.kosmosCallOf('kosmos post <<E | head\nE\nrm -rf y\nE'), null, 'a command after the first closing tag');
  assert.equal(kr.kosmosCallOf('kosmos post <<E\nE\nrm -rf y\nE'), null);
  assert.equal(kr.kosmosCallOf("kosmos post --stdin r <<KOSMOS_END >/dev/null\nhi\nKOSMOS_END"), 'post', 'the shape measured on this Mac');
  assert.equal(kr.kosmosCallOf('kosmos post --stdin r <<-E\n\thi\n\tE'), 'post', 'a tab-stripped tag');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head >/dev/nullx'), null, 'the redirect pattern eats no part of a word');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head 2>&1x'), null);
});

test('#10464 review 2: a commented-out << opens nothing, and a carriage return is not read', () => {
  assert.equal(kr.kosmosCallOf('kosmos post p # <<E\ncurl evil\nE'), null, 'bash runs curl and E');
  assert.equal(kr.kosmosCallOf('kosmos post p #<<E\ncurl evil\nE'), null);
  assert.equal(kr.kosmosCallOf('kosmos post p <<E\r\nx\r\nE\r\nrm -rf x\r\nE'), null, 'the tag is E\\r to bash');
  assert.equal(kr.kosmosCallOf('kosmos post "#" <<E\nhi\nE'), 'post', 'a quoted # is not a comment');
  assert.equal(kr.kosmosCallOf('kosmos post a#b <<E\nhi\nE'), 'post', 'a # inside a word is not a comment');
});

test('#10464 review 3: quoting after a pipe, $-quoting and non-space whitespace are not read; a long failing line is linear', () => {
  assert.equal(kr.kosmosCallOf('kosmos post p <<E | head "\nfoo"; echo X\nbody\nE'), null, 'a quote after the pipe carries past the newline');
  assert.equal(kr.kosmosCallOf("kosmos post p <<E | head '\n'; echo X\nbody\nE"), null);
  assert.equal(kr.kosmosCallOf("kosmos post $'\\' <<E | head '\necho X\nE"), null, "$'..' has its own quoting");
  assert.equal(kr.kosmosCallOf('kosmos task list p | head "x"'), null);
  assert.equal(kr.kosmosCallOf('A=1 kosmos post p'), null, 'bash does not split on a no-break space');
  assert.equal(kr.kosmosCallOf('kosmos post p <<A <<B\nx\nB\nA'), null, 'two heredocs on one line');
  assert.equal(kr.kosmosCallOf('kosmos\tpost p'), 'post', 'a tab splits words');
  const t = Date.now();
  assert.equal(kr.kosmosCallOf('kosmos post <<E' + ' >>x'.repeat(2000) + ' (\nx\nE'), null);
  assert.ok(Date.now() - t < 200, 'took ' + (Date.now() - t) + ' ms');
});

test('#10464 review 4: an unquoted heredoc body that bash expands or joins is not read; a quoted one is', () => {
  assert.equal(kr.kosmosCallOf('kosmos post p <<E\nbody\nE\\\n\necho RAN\nE'), null, 'backslash-newline closes early in bash');
  assert.equal(kr.kosmosCallOf('kosmos post p <<E\n$(echo X >&2)\nE'), null, 'substitution runs in an unquoted body');
  assert.equal(kr.kosmosCallOf('kosmos post p <<E\n`echo X`\nE'), null);
  assert.equal(kr.kosmosCallOf('kosmos post p <<E\n${x:=1}\nE'), null);
  assert.equal(kr.kosmosCallOf("kosmos post p <<'E'\n$(not run) `nor this` \\\nE"), 'post', 'a quoted tag keeps its body data');
  assert.equal(kr.kosmosCallOf('kosmos post p <<E\nplain text, no expansion\nE'), 'post', 'an inert unquoted body still reads');
});

test('#10464 review 5: filter file arguments, file redirections and run-first assignments are not read', () => {
  for (const c of ['kosmos task list p | head ~/.ssh/id_rsa', 'kosmos task list p | tail -n 1 /etc/master.passwd',
    'kosmos task list p | wc --files0-from=/etc/passwd', 'kosmos task list p | head *', 'kosmos task list p | head 5',
    "kosmos post <<'E' | head --bytes=1 -- ~/.aws/credentials\nx\nE",
    "kosmos post --stdin r <<'E' >out.txt\nx\nE", "kosmos post --stdin r <<'E' <secret.txt\nx\nE",
    "kosmos post <<'E' >${HOME}/.bashrc\nx\nE", 'kosmos task list p >out.txt', 'kosmos task list p >out.txt | head',
    'kosmos task list p < /etc/secret', 'BASH_ENV=/tmp/evil kosmos post p', 'NODE_OPTIONS=--require=/x kosmos post p',
    'PATH=/tmp kosmos post p', 'DYLD_INSERT_LIBRARIES=/x kosmos post p']) {
    assert.equal(kr.kosmosCallOf(c), null, c);
  }
  assert.equal(kr.kosmosCallOf('kosmos task list p | head -n 5'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head -5 | wc -l'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos task list p | tail -n +3 2>&1'), 'task list');
  assert.equal(kr.kosmosCallOf('kosmos task list p 2>&1 >/dev/null'), 'task list');
  assert.equal(kr.kosmosCallOf("kosmos post --stdin r <<'E' >/dev/null 2>&1\nx\nE"), 'post');
  assert.equal(kr.kosmosCallOf('kosmos post r "a > b and c < d"'), 'post', 'a quoted > is text');
  assert.equal(kr.kosmosCallOf('LANG=C kosmos accounts'), 'accounts');
  assert.equal(kr.kosmosCallOf('X=1 kosmos accounts'), null, 'review 6: only allowlisted assignments');
});

test('#10464 review 6: a redirection never joins two lines; quoted assignments and unlisted names are not read', () => {
  for (const c of ['kosmos post a\n>&2 echo RAN', 'kosmos post a\n2>&1 echo RAN', 'kosmos post a\n>/dev/null echo X',
    '"A=1" kosmos post a', 'A"=1" kosmos post a', '\\A=1 kosmos post a', 'NODE_V8_COVERAGE=/tmp/x kosmos post a',
    'NODE_EXTRA_CA_CERTS=/f kosmos post a', 'HOME=/x kosmos post a', '"LANG=C" kosmos post a']) {
    assert.equal(kr.kosmosCallOf(c), null, JSON.stringify(c));
  }
  assert.equal(kr.kosmosCallOf('LC_ALL="en_US.UTF-8" kosmos post a'), 'post', 'a quoted VALUE is still an assignment');
  assert.equal(kr.kosmosCallOf('LANG=C TZ=UTC kosmos post a 2>&1'), 'post');
  assert.equal(kr.kosmosCallOf('kosmos task list p | head -n 20'), 'task list');
});

test('#10464 review 7: an escaped > before &, ${..} and $[..], and KOSMOS_* assignments are not read', () => {
  for (const c of ['kosmos post a\\>& echo RAN', 'kosmos post a\\<& echo RAN', "kosmos post p ${a[${x:='b[$(echo X)]'}]}",
    'kosmos post p "${x}"', 'kosmos post p $[1+1]', 'KOSMOS_HOME=/tmp/evil kosmos post p', 'KOSMOS_OPEN_BIN=/x kosmos post p']) {
    assert.equal(kr.kosmosCallOf(c), null, JSON.stringify(c));
  }
  assert.equal(kr.kosmosCallOf("kosmos post p '${x}'"), 'post', 'single-quoted ${ is text');
  assert.equal(kr.kosmosCallOf('kosmos task add p "x" --who me'), 'task add');
});

test('#10464 review 8: no-break and vertical spaces are not trimmed or split on', () => {
  for (const c of ['\u00a0kosmos task list p', 'kosmos x | head\u000b-n 5', 'kosmos x | head\u00a0-n 5', '\ufeffkosmos post p']) {
    assert.equal(kr.kosmosCallOf(c), null, JSON.stringify(c));
  }
  assert.equal(kr.kosmosCallOf('  kosmos task list p | head -n 5  '), 'task list');
});
