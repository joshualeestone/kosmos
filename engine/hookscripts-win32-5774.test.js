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
