'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#8451: the Windows arm of hookscripts-5774's command-splitter tests. Those are skipped on Windows because their
 * expected folders are POSIX paths (/A, /H, /opt), which Git Bash reads as drives and as Git's own folders. Here the
 * same shapes run with Windows folders (C:\A is the agent folder, C:\H the home).
 *
 * On Windows a relative word is named in its Git Bash forms as well (one name too many is harmless to a deny guard), so
 * each case asserts that the expected path is AMONG those named, and the empty and unsafe cases are asserted whole.
 * POSIX-rooted paths such as /opt depend on where Git is installed on the machine running the test, so only the drive
 * form (/c/x) is asserted here; startcommands.gitbash-8451.test.js covers the rest through its seams.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const sc = require('./startcommands');

const ONLY_WIN = process.platform !== 'win32' && 'the parser reads these as Windows paths only on Windows (process.platform)';
const v = { HOME: 'C:\\H', CLAUDE_PROJECT_DIR: 'C:\\A' };
const paths = (c, vars = v) => sc.pathsOfWords(sc.shellWords(c, vars), 'C:\\A', vars);
const has = (list, want) => list.some((p) => p.toLowerCase() === want.toLowerCase());
const named = (c, want, key = 'paths') => assert.ok(has(paths(c)[key], want), c + ': ' + want + ' not among ' + JSON.stringify(paths(c)[key]));

test('kosmos#8451 (#5774 on Windows): the command splitter names the script each line runs', { skip: ONLY_WIN }, () => {
  named('bash ~/.x/s.sh', 'C:\\H\\.x\\s.sh');
  named('"${HOME}/a b.sh" --flag', 'C:\\H\\a b.sh');
  for (const c of ['env X=1 bash run.sh', 'nohup bash run.sh', 'sudo -u bob bash run.sh', 'if true; then bash run.sh; fi', '{ bash run.sh; }', '2>/dev/null bash run.sh']) named(c, 'C:\\A\\run.sh');
  named('timeout -s KILL 5 node t.js', 'C:\\A\\t.js');
  named('deno run s.ts', 'C:\\A\\s.ts');
  named('FOO=1 ./run.sh', 'C:\\A\\run.sh');
  named('node --require=C:/r.js main.js', 'C:\\r.js');
  named('node --require=C:/r.js main.js', 'C:\\A\\main.js');
  named('bash /c/x/a.sh > /c/x/out.log', 'C:\\x\\a.sh');   // Git Bash's drive form
  assert.deepEqual(paths('uv pip install x').paths, []);
  assert.deepEqual(paths('jq . | grep x').paths, [], 'bare programs are PATH\'s');
  assert.equal(paths('$(dirname $0)/x.sh').unsafe.length, 1);
  assert.equal(paths('`pwd`/x.sh').unsafe.length, 1);
  assert.deepEqual(paths('echo $1 $UNKNOWN').unsafe, [], 'a variable with no slash names no path');
});

test('kosmos#8451 (#5774 review 4 on Windows): cd moves where a relative script is read', { skip: ONLY_WIN }, () => {
  named('cd C:/opt/hooks && bash x.sh', 'C:\\opt\\hooks\\x.sh', 'runPaths');
  named('cd ~/scripts && ./run.sh', 'C:\\H\\scripts\\run.sh', 'runPaths');
  named('cd; ./h.sh', 'C:\\H\\h.sh', 'runPaths');
  assert.equal(paths('cd "$D" && ./b.sh').unsafe.length, 1, 'a cd Kosmos cannot follow leaves a relative script unknowable');
  assert.deepEqual(paths('cd "$D" && C:/abs/c.sh').unsafe, [], 'control: an absolute script after it is still known');
  named('find . -exec bash x.sh {} \\;', 'C:\\A\\x.sh', 'runPaths');
  named('uv run --with requests script.py', 'C:\\A\\script.py', 'runPaths');
  assert.deepEqual(paths('python3 -m foo').paths, [], 'a module, not a script file');
  assert.deepEqual(paths('npx -y @modelcontextprotocol/server-filesystem C:/data').runPaths, [], 'a package name is not a path');
  named('node -r ./hook.js main.js', 'C:\\A\\hook.js', 'runPaths');
  named('node -r ./hook.js main.js', 'C:\\A\\main.js', 'runPaths');
});

test('kosmos#8451 (#5774 review 5 on Windows): assignments, value flags, ${VAR:-x} and a joined line', { skip: ONLY_WIN }, () => {
  named('FOO="bar" bash scripts/h.sh', 'C:\\A\\scripts\\h.sh', 'runPaths');
  named("DEBUG='1' python3 run.py", 'C:\\A\\run.py', 'runPaths');
  assert.ok(!has(paths('"FOO"=bar ./x.txt').runPaths, 'C:\\A\\x.txt'), 'control: a quoted name is no assignment, so ./x.txt is its argument');
  named('bash -euo pipefail scripts/h.sh', 'C:\\A\\scripts\\h.sh', 'runPaths');
  named('ruby -I lib hook.rb', 'C:\\A\\hook.rb', 'runPaths');
  named('node "${CLAUDE_PROJECT_DIR:-.}/x.ts"', 'C:\\A\\x.ts', 'runPaths');
  assert.equal(paths('node "${NOPE:-.}/x.ts"').unsafe.length, 1, 'control: an unknown variable with a default is still unknown');
  named('ba\\\nsh x.sh', 'C:\\A\\x.sh', 'runPaths');
});

/* The other nine (review 6 onward), and what the three above left out. An absolute POSIX folder of the Mac tests (/opt,
 * /x) is a Windows drive folder here (C:/opt). */
const full = { ...v, PWD: 'C:\\A', PATH: '\u0000PATH' };
const run = (c, anchored) => sc.pathsOfWords(sc.shellWords(c, full), 'C:\\A', full, 0, null, anchored);
const runs = (c, want, key = 'runPaths', anchored) => { const got = run(c, anchored)[key]; assert.ok(has(got, want), c + ': ' + want + ' not among ' + JSON.stringify(got)); };
const unsafe = (c, anchored) => run(c, anchored).unsafe;
const EMPTY = { paths: [], runPaths: [], codePaths: [], unsafe: [] };

test('kosmos#8451 (#5774 review 6 on Windows): comments, here-documents, an unclosed quote, PATH=, unlisted wrappers and code the agent folder supplies', { skip: ONLY_WIN }, () => {
  for (const c of ["# don't run twice\nbash C:/h/x.sh", "echo hi # it's done\nbash C:/h/x.sh", "cat <<EOF\ndon't\nEOF\nbash C:/h/x.sh"]) runs(c, 'C:\\h\\x.sh');
  assert.deepEqual(unsafe('bash C:/h/x.sh # $UNK C:/h/c.sh'), [], 'a comment names nothing');
  assert.ok(!has(run('bash C:/h/x.sh # $UNK C:/h/c.sh').paths, 'C:\\h\\c.sh'), 'a comment names nothing');
  runs('bash <<EOF\n./run.sh\nEOF', 'C:\\A\\run.sh');
  assert.equal(unsafe('echo "unterminated\nbash C:/h/x.sh').length, 1, 'an unclosed quote: where the command ends is unknown');
  runs('PATH="$HOME/.bun/bin:$PATH" bun run x.ts', 'C:\\H\\.bun\\bin\\bun');
  runs('export PATH=tools:$PATH; lint', 'C:\\A\\tools\\lint');
  assert.equal(unsafe('PATH="$UNK:$PATH" lint').length, 1);
  for (const c of ['setsid bash x.sh', 'flock C:/tmp/l bash x.sh', 'script -q -c "bash x.sh" C:/null', 'some-runner x.sh']) runs(c, 'C:\\A\\x.sh');
  assert.equal(unsafe('npm run lint').length, 1, 'npm in the agent folder runs the agent\'s package.json');
  assert.equal(unsafe('python3 -m pytest').length, 1);
  assert.match(String(unsafe('cd C:/opt/p && npm test')), /npm run in C:\\opt\\p/);
  assert.deepEqual(run('echo $PATH').paths, []);
});

test('kosmos#8451 (#5774 review 7 on Windows): a runner\'s change-folder flag, patterns with a script extension, a runner after an unknown cd', { skip: ONLY_WIN }, () => {
  runs('uv --directory C:/ABS/weather run weather.py', 'C:\\ABS\\weather\\weather.py');
  assert.match(String(unsafe('make -C C:/opt/p')), /make run in C:\\opt\\p/);
  assert.match(String(unsafe('git -C C:/opt/r status')), /C:\\opt\\r/);
  assert.match(String(unsafe('npm --prefix=C:/opt/x run b')), /C:\\opt\\x/);
  assert.equal(unsafe('make').length, 1, 'control: make in the agent folder is named');
  assert.match(String(unsafe('make -C "$U"')), /cannot read/);
  assert.equal(unsafe('cd "$U" && npm test').length, 1, 'after a cd Kosmos cannot follow, the folder may be the agent\'s');
  assert.equal(unsafe('cd C:/tmp && cd - && npm test').length, 1);
  for (const c of ['case "$f" in *.py) black "$f";; esac', 'if [[ "$F" == *.ts ]]; then echo y; fi', "find . -name '*.py'", 'grep -r foo --include="*.ts" .']) {
    assert.deepEqual(unsafe(c), [], c);
    assert.deepEqual(run(c).runPaths, [], c);
  }
  runs('java -cp ~/lib Main', 'C:\\H\\lib', 'codePaths');
  runs('ruby -I lib hook.rb', 'C:\\A\\hook.rb', 'codePaths');
});

test('kosmos#8451 (#5774 review 8 on Windows): ~ in an assignment, package-script runners, jq filters, and nesting too deep to read', { skip: ONLY_WIN }, () => {
  runs('PATH=~/bin:$PATH myhook', 'C:\\H\\bin\\myhook');
  for (const want of ['C:\\x\\myhook', 'C:\\H\\bin\\myhook']) runs('export PATH=/c/x:~/bin:$PATH; myhook', want);
  for (const want of ['C:\\x\\myhook', 'C:\\H\\myhook']) runs('PATH=/c/x:~:$PATH myhook', want);
  assert.deepEqual(run('FOO=a~b x').runPaths, [], 'control: a ~ inside a value is literal');
  for (const c of ['bun run start', 'bun start', 'bun test', 'deno task start', 'uv run hook']) assert.match(String(unsafe(c)), /agent folder/, c);
  for (const c of ['bun run x.ts', 'bun x.ts', 'deno run main.ts', 'uv run x.py']) assert.deepEqual(unsafe(c), [], c);
  assert.match(String(unsafe('bun run --cwd C:/opt/p start')), /C:\\opt\\p/);
  assert.deepEqual(run("jq -r '.tool_input.command'").paths, [], 'a jq filter is not a script');
  assert.match(String(unsafe('bash -c "bash -c \\"bash -c \\\\\\"bash -c C:/x.sh\\\\\\"\\""')), /nested too deep/);
});

test('kosmos#8451 (#5774 review 10 on Windows): input to a program that only reads it, a here-string given to a shell, a message that ends like a script', { skip: ONLY_WIN }, () => {
  assert.deepEqual(run('jq .name < package.json').paths, [], 'jq reads it: the agent keeps its state file');
  runs('bash < in.sh', 'C:\\A\\in.sh');
  runs('sh <<< "bash $HOME/x.sh"', 'C:\\H\\x.sh');
  assert.equal(unsafe('bash <<< "$CMD"').length, 1);
  assert.deepEqual(run('cat <<< "x.sh"').paths, [], 'control: given to cat it is text');
  assert.deepEqual(run('echo "see README.md and a.ts"').paths, [], 'a sentence is not a script path');
});

test('kosmos#8451 (#5774 review 16 on Windows): .command scripts, awk program text, runner specifiers, a config too deep', { skip: ONLY_WIN }, () => {
  runs('open ./x.command', 'C:\\A\\x.command');
  runs('awk \'BEGIN{system("C:/opt/x.sh")}\'', 'C:\\opt\\x.sh');
  runs('awk -f ~/p.awk f', 'C:\\H\\p.awk');
  for (const c of ['deno run -A npm:foo', 'deno run jsr:@std/http/file-server']) assert.deepEqual(run(c), EMPTY, c);
  let deep = { command: 'C:/x.sh' };
  for (let i = 0; i < 40; i++) deep = { a: deep };
  assert.ok(sc.commandsIn(deep).some((c) => c.tooDeep), 'a config nested past the limit is marked, so the scan names it');
});

test('kosmos#8451 (#5774 review 17 on Windows): a program from a package folder, inline python or node in the agent folder, formatters and linters', { skip: ONLY_WIN }, () => {
  for (const c of ['"$CLAUDE_PROJECT_DIR"/node_modules/.bin/prettier --write x', '"$CLAUDE_PROJECT_DIR"/.venv/bin/python ~/hooks/x.py', 'python3 -c "import foo"', 'node -e "require(\'./x\')"', 'eslint .', 'cd C:/opt/p && prettier --write .', 'swift build']) {
    assert.ok(unsafe(c).length > 0, c);
  }
  for (const c of ['python3 ~/x.py', 'bash -c "echo hi"', 'perl -e "print 1"']) assert.deepEqual(unsafe(c), [], `control: ${c}`);
  runs('exec -a name "$CLAUDE_PROJECT_DIR"/bin/hook', 'C:\\A\\bin\\hook');
});

test('kosmos#8451 (#5774 review 19 on Windows): an assignment value is not a command; -eo pipefail; package-folder wording', { skip: ONLY_WIN }, () => {
  assert.deepEqual(run('TZ=America/Chicago date +%H:%M', false), EMPTY, 'a time zone is no script');
  runs('PYTHONPATH=C:/opt/lib python3 ~/h.py', 'C:\\H\\h.py', 'codePaths', false);
  assert.ok(!has(run('PYTHONPATH=C:/opt/lib python3 ~/h.py', false).codePaths, 'C:\\opt\\lib'), 'a folder value is not the program');
  runs('BASH_ENV=C:/x/env.sh bash -c true', 'C:\\x\\env.sh', 'runPaths', false);
  for (const want of ['C:\\x\\pre.js', 'C:\\H\\s.js']) runs('NODE_OPTIONS=--require=C:/x/pre.js node ~/s.js', want, 'runPaths', false);
  for (const c of ['bash -eo pipefail ~/h/x.sh', 'bash -euo pipefail ~/h/x.sh']) { runs(c, 'C:\\H\\h\\x.sh', 'codePaths', false); assert.deepEqual(unsafe(c, false), [], c); }
  assert.deepEqual(unsafe('python3.12 -X utf8 ~/s.py', false), [], 'python3.12 uses python\'s table');
  assert.match(String(unsafe('node C:/tools/node_modules/srv/dist/index.js', false)), /package folder/);
});

test('kosmos#8451 (#5774 review 23 on Windows): a cd that does not last (subshell, background, popd, conditional) anchors nothing; PATH= reaches bash -c', { skip: ONLY_WIN }, () => {
  for (const c of ['(cd C:/opt && true); ./x.sh', 'cd C:/opt & bash scripts/y.sh', 'pushd C:/opt; popd; bash scripts/x.sh', 'case "$x" in a) cd C:/opt;; esac; ./z.sh', '[ -d C:/opt ] && cd C:/opt; ./x.sh']) {
    assert.equal(unsafe(c, false).length, 1, `${c}: the session's folder may still be one the agent chose`);
  }
  for (const c of ['cd C:/opt && ./x.sh', 'cd "$CLAUDE_PROJECT_DIR" && ./x.sh', 'cd; ./h.sh', 'bash -c "cd C:/opt && ./a.sh"']) assert.deepEqual(unsafe(c, false), [], `control: ${c}`);
  runs('PATH="$HOME/bin:$PATH" bash -c "myhook"', 'C:\\H\\bin\\myhook', 'runPaths', false);
  assert.match(String(unsafe('cd C:/opt && (cd C:/tmp && true) && make', false)), /make run in C:\\opt /, 'after the subshell the line is back in C:/opt');
  assert.deepEqual(unsafe('bash -s -- arg < "$CLAUDE_PROJECT_DIR/bin/hook"', false), [], 'bash -s: arg is an argument, the script is the input');
});

test('kosmos#8451 (#5774 review 25 on Windows): a nested line starts where its command runs; a cd anchors only before &&; a pipeline cd moves nothing', { skip: ONLY_WIN }, () => {
  for (const [c, a] of [['cd C:/abs && cd "$UNK" && bash -c ./x.sh', false], ['cd "$UNK" && bash -c ./x.sh', true], ['cd C:/abs && cd "$UNK" && ./x.sh', false]]) {
    assert.ok(unsafe(c, a).length > 0, `${c}: the script runs in a folder Kosmos cannot read`);
  }
  assert.match(String(unsafe('cd C:/opt && (cd C:/plug) && bash -c make', false)), /make run in C:\\opt /, 'bash -c read the subshell\'s folder');
  for (const c of ['cd "$CLAUDE_PROJECT_DIR/tools"; ./x.sh', 'cd C:/opt; ./x.sh', 'cd C:/opt || ./x.sh']) {
    assert.equal(unsafe(c, false).length, 1, `${c}: a failed cd leaves the session where the agent put it`);
  }
  for (const c of ['cd "$CLAUDE_PROJECT_DIR/tools" && ./x.sh', 'cd C:/opt && ./x.sh']) assert.deepEqual(unsafe(c, false), [], `control: ${c}`);
  assert.equal(unsafe('cd C:/opt | ./x.sh', false).length, 1, 'a cd in a pipeline anchored the line');
  assert.match(String(unsafe('cd C:/opt && cd C:/plug | make', false)), /make run in C:\\opt /, 'a pipeline stage\'s cd moved the next stage');
});

test('kosmos#8451 (#5774 on Windows): what the first three tests above left out', { skip: ONLY_WIN }, () => {
  runs('bash \\\n run.sh', 'C:\\A\\run.sh');
  assert.equal(unsafe('bash C:/h/*.sh').length, 1, 'a pattern where a script is named');
  assert.deepEqual(unsafe('rm C:/tmp/*.log'), [], 'a pattern an argument names is not run');
  assert.deepEqual(run('echo hi &> C:/o.log; echo >| C:/c.sh; bash <<EOF').paths, [], 'written targets, and a delimiter is not bash\'s script');
  runs('bash < C:/in.sh', 'C:\\in.sh', 'paths');
  runs('bash -c "cd C:/opt && ./a.sh"', 'C:\\opt\\a.sh');
  runs('cd C:/opt && bash -c "./a.sh"', 'C:\\opt\\a.sh');
  runs('env -S "bash C:/opt/x.sh"', 'C:\\opt\\x.sh');
  runs('node --max-old-space-size=4096 C:/opt/x.js', 'C:\\opt\\x.js', 'paths');
  assert.ok(!run('node --max-old-space-size=4096 C:/opt/x.js').paths.some((p) => /4096/.test(p)), 'a flag value that is no path is not denied');
  runs('bash -ce "python3 C:/x.py"', 'C:\\x.py');
  const cmds = sc.commandsIn({ mcpServers: { a: { command: 'C:/srv/a', args: ['--x', 'C:/srv/b c.js'] }, b: { command: 'C:/My Dir/srv' } }, apiKeyHelper: 'C:/k.sh', foo: { command: 'x' } });
  assert.equal(cmds.length, 4);
  assert.deepEqual(cmds[1], { program: 'C:/My Dir/srv', args: [], server: true }, 'a server is started directly, so its command is one word even with no args');
});

test('kosmos#8451: a script named through a known folder in a line read twice is named on Windows too', { skip: ONLY_WIN }, () => {
  // The value is C:\H by then, and the second read took its backslashes as quoting: no name and no report.
  for (const c of ['bash -c "bash $HOME/x.sh"', 'bash -c "$HOME/x.sh"', 'sh <<< "bash $HOME/x.sh"', 'trap "bash $HOME/x.sh" EXIT', 'eval "bash $HOME/x.sh"', 'BASH_ENV=$HOME/x.sh bash -c true', 'NODE_OPTIONS="--require=$HOME/x.sh" node C:/m.js', 'bash -c "bash -c \\"bash $HOME/x.sh\\""']) runs(c, 'C:\\H\\x.sh');
  runs('bash -c "bash $CLAUDE_PROJECT_DIR/x.sh"', 'C:\\A\\x.sh');
  // An agent folder under the home: the home's text is part of it, and it is still written whole.
  const under = { ...full, HOME: 'C:\\H', CLAUDE_PROJECT_DIR: 'C:\\H\\w\\a' };
  const got = sc.pathsOfWords(sc.shellWords('bash -c "bash $CLAUDE_PROJECT_DIR/x.sh"', under), 'C:\\H\\w\\a', under).runPaths;
  assert.ok(has(got, 'C:\\H\\w\\a\\x.sh'), JSON.stringify(got));
  assert.deepEqual(unsafe('bash -c "cd $HOME && ./x.sh"', false), [], 'a cd through it anchors the line, as on a Mac');
  // Review 1: a backslash typed in an assignment's value, code handed to a program, a glued flag, a flag's =value.
  for (const c of ["BASH_ENV='C:\\H\\x.sh' bash -c true", 'BASH_ENV="$HOME\\x.sh" bash -c true', 'NODE_OPTIONS="--require=$HOME\\x.sh" node C:/m.js', 'awk "BEGIN{system(\\"$HOME/x.sh\\")}"', 'perl -e "do \'$HOME/x.sh\'"', 'ruby -e "load \'$HOME/x.sh\'"', 'ruby -r$HOME/x.sh C:/m.rb', 'uvx --from=$HOME/x.sh tool']) runs(c, 'C:\\H\\x.sh');
  // The drive is kept: a home on D: is not read on the agent folder's C:.
  const onD = { ...full, HOME: 'D:\\H' };
  const d = sc.pathsOfWords(sc.shellWords('awk "BEGIN{system(\\"$HOME/x.sh\\")}"', onD), 'C:\\A', onD).runPaths;
  assert.deepEqual(d, ['D:\\H\\x.sh']);
  // Review 2: a folder put on PATH through a variable Git Bash does not convert, on any drive, alone or in a list.
  const dirs = { ...full, TOOLS: 'D:\\w' };
  for (const [c, want] of [['PATH="$CLAUDE_PROJECT_DIR/bin" foo', 'C:\\A\\bin\\foo'], ['PATH=/usr/bin:$CLAUDE_PROJECT_DIR/bin:$PATH foo', 'C:\\A\\bin\\foo'],
    ['PATH=$TOOLS/b2:$CLAUDE_PROJECT_DIR/bin foo', 'D:\\w\\b2\\foo'], ['PATH=$TOOLS/b2:$CLAUDE_PROJECT_DIR/bin foo', 'C:\\A\\bin\\foo'], ['PATH="$HOME/bin:$PATH" foo', 'C:\\H\\bin\\foo'],
    ['PATH=x$HOME/bin:$PATH foo', 'C:\\H\\bin\\foo']]) {
    const r = sc.pathsOfWords(sc.shellWords(c, dirs), 'C:\\A', dirs).runPaths;
    assert.ok(has(r, want), c + ': ' + want + ' not among ' + JSON.stringify(r));
  }
  // Review 5: a variable that is itself a list, and the folder an inner shell looks in once it has dropped the backslashes.
  const list = { ...full, LD_LIBRARY_PATH: 'D:\\a;E:\\b' };
  for (const want of ['D:\\a\\foo', 'E:\\b\\foo']) {
    const r = sc.pathsOfWords(sc.shellWords('PATH="$LD_LIBRARY_PATH:$PATH" foo', list), 'C:\\A', list).runPaths;
    assert.ok(has(r, want), want + ' not among ' + JSON.stringify(r));
  }
  const deep = { ...full, CLAUDE_PROJECT_DIR: 'C:\\W\\ada' };
  for (const c of ['bash -c "PATH=$CLAUDE_PROJECT_DIR/bin:$PATH foo"', 'eval "PATH=$CLAUDE_PROJECT_DIR/bin:$PATH foo"']) {
    const r = sc.pathsOfWords(sc.shellWords(c, deep), 'C:\\W\\ada', deep).runPaths;
    for (const want of ['C:\\W\\ada\\bin\\foo', 'C:\\W\\ada\\Wada\\bin\\foo']) assert.ok(has(r, want), c + ': ' + want + ' not among ' + JSON.stringify(r));
  }
  // Review 3: a folder that is a drive's root, or that has a doubled backslash, and a typed folder a variable also names.
  for (const T of ['H:\\', 'H:\\\\w', 'h:/']) {
    const at = { ...full, HOME: T };
    const want = T.length > 3 ? 'H:\\w\\x.sh' : 'H:\\x.sh';
    for (const c of ['bash $HOME/x.sh', 'bash "$HOME"/x.sh', '~/x.sh', 'bash -c "bash $HOME/x.sh"', 'node --require=$HOME/x.sh C:/m.js', 'awk "BEGIN{system(\\"$HOME/x.sh\\")}"', 'BASH_ENV=$HOME/x.sh bash -c true', 'ruby -r$HOME/x.sh C:/m.rb']) {
      const r = sc.pathsOfWords(sc.shellWords(c, at), 'C:\\A', at).runPaths;
      assert.ok(has(r, want), T + ' ' + c + ': ' + JSON.stringify(r));
    }
  }
  assert.deepEqual(run('curl https://x.example/a.sh').paths, [], 'control: a web address is still no file');
  runs('PATH=C:/H/bin foo', 'H:\\bin\\foo');   // bash splits a typed C:/H at its colon
  assert.deepEqual(run('/c/t/run out=$CLAUDE_PROJECT_DIR/out.json').paths.filter((p) => /out\.json/.test(p)), [], 'the agent\'s own work file stays its own');
  // A home on a network share.
  const share = { ...full, HOME: '\\\\srv\\h' };
  for (const c of ['bash $HOME/x.sh', 'bash -c "bash $HOME/x.sh"', 'eval "bash $HOME/x.sh"', 'BASH_ENV=$HOME/x.sh bash -c true', 'PATH=/x:$HOME:$PATH x.sh', 'PATH=/x:~:$PATH x.sh']) {
    const r = sc.pathsOfWords(sc.shellWords(c, share), 'C:\\A', share).runPaths;
    assert.ok(has(r, '\\\\srv\\h\\x.sh'), c + ': ' + JSON.stringify(r));
  }
  // CONTROL: a line with no such folder in it reads as it did.
  assert.deepEqual(run('bash -c "echo hi"'), EMPTY);
});
