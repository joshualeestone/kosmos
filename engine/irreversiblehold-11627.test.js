'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11627 slice 1: a PreToolUse hook holds publishing, sending and paying commands for the person's yes, in the
 * settings file Kosmos passes its Claude agents, only while the switch is on (off when never configured).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SB = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-hold11627-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SB, 'data');
test.after(() => fs.rmSync(SB, { recursive: true, force: true }));

const ap = require('./agentpermission');
const hold = require('./kosmos-irreversible-hold');
const setting = require('./irreversiblehold-setting');

const onBranch = (b) => ({ exec: () => b + '\n' });

test('#11627 the listed acts are held', () => {
  const d = onBranch('feature-x');
  const held = [
    'git push origin main',
    'git push origin HEAD:main',
    'git push -f origin +master',
    'git push origin refs/heads/main',
    'git -C /tmp/x push origin main',
    'cd /tmp/x && git push origin main',
    'FOO=1 git push origin main',
    'sudo /usr/bin/git push origin main',
    'gh pr merge 12 --squash',
    'gh release create v2.0',
    'npm publish',
    'yarn publish --access public',
    'pnpm publish',
    'vercel deploy --prod',
    'vercel --prod',
    'echo hi | sendmail someone',
    'mutt -s x someone < body.txt',
    'stripe refunds create --charge ch_1',
    'ls; npm publish',
    'env GIT_SSH_COMMAND=x git push origin main',
    'env FOO=1 npm publish',
    'sudo -u bob git push origin main',
    'time git push origin main',
    '(git push origin main)',
    'git push origin "main"',
    'git push --all origin',
    'git push --mirror backup',
    'git --git-dir x push origin main',
    'vercel deploy --target production',
    'vercel --target=production',
    'vercel promote https://x.vercel.app',
    'vercel deploy \\\n  --prod',
    'git push origin \\\n  main',
    'x=$(npm publish)',
    'echo `gh pr merge 4`',
    'cat <(npm publish)',
    'if npm publish; then echo ok; fi',
    '! git push origin main',
    'timeout 30 git push origin main',
    'timeout -s KILL 30 npm publish',
    'echo 4 | xargs gh pr merge',
    'bash -c "npm publish"',
    'sudo -n git push origin main',
    'time -p git push origin main',
    'vercel --token abc promote https://x.vercel.app',
    'vercel rollback',
    'vercel alias set x.vercel.app example.com',
    'npm unpublish pkg@1.0.0',
    'yarn npm publish',
    'gh release upload v2 build.zip',
    'read x <<< foo\nnpm publish',
    "sh -c 'cd pkg && npm publish'",
    'bash -c "npm ci; npm publish"',
    'bash -lc "npm publish"',
    'zsh -ec "git push origin main"',
    'npm test >out.txt;npm publish',
    'echo done>log;git push origin main',
    'cat < f&&npm publish',
    'npx vercel --prod',
    'npx -y vercel deploy --prod',
    'pnpm dlx vercel --prod',
    'yarn dlx vercel --prod',
    'bunx vercel --prod',
    'pnpm --filter @scope/pkg publish',
    'npm -w pkg publish',
    'cat <<A <<B\nx\nA\ny\nB\nnpm publish',
    '\\git push origin main',
    '\\npm publish',
    "bash <<'EOF'\ncd pkg\nnpm publish\nEOF",
    'sh -s <<EOF\ngit push origin main\nEOF',
    "bash -c 'x=$(npm publish)'",
    `bash -c "bash -c 'npm publish'"`,
    'eval "git push origin main"',
    'eval npm publish',
    'npm --registry https://r.example publish',
    'npm --otp 123456 publish',
    `git commit -m "Fix the site's header" && URL=$(vercel --prod) && echo 'done'`,
    'npx vercel@latest --prod',
    'pnpm dlx vercel@latest deploy --prod',
    'vc --prod',
    'gh pr create --body "use\ncat <<EOF here\n" && npm publish',
    "cat <<'EOF' | bash\nnpm publish\nEOF",
    'gh pr -R owner/repo merge 5',
    'gh release -R o/r create v2',
    'sendmail < msg.txt',
    'bash --login -c "npm publish"',
    "cat <<'EOF' > notes.md\ndon't do this\nEOF\nnpm publish",
    'cat <<"EOF" > notes.md\nsay "hi"\nEOF\ngit push origin main',
    "# Don't forget\nnpm publish\necho 'done'",
    "git commit -F - <<'EOF'\nit's done\nEOF\ngit push origin main",
    "bash <<'EOF'\ncat <<X > f\nx\nX\nnpm publish\nEOF",
    "bash <<'EOF'\ncat <<X > f\nx\nX\nEOF\ngit push origin main",
    "echo It\\'s done; npm publish; echo 'ok'",
    'echo say \\"hi; npm publish; echo "ok"',
    'bash -o pipefail -c "npm publish"',
    'npm --loglevel verbose publish',
    'yarn workspace pkg npm publish',
    'npm exec vercel -- --prod',
    'sudo --user bob git push origin main',
    "cat <<'END MSG'\ntext\nEND MSG\nnpm publish",
  ];
  for (const c of held) assert.ok(hold.heldBecause(c, '/tmp', d), 'not held: ' + c);
});

test('#11627 near misses are not held', () => {
  const d = onBranch('feature-x');
  const free = [
    'git push origin feature-x',
    'git push -u origin feature-x',
    'git push',
    'git pull origin main',
    'git log main',
    'gh pr view 12',
    'gh pr create --fill',
    'gh issue comment 5 --body-file x.md',
    'gh release view v2',
    'npm test',
    'npm run publish-docs-preview',
    'vercel deploy',
    'stripe customers list',
    'echo "mail is not sent here"',
    'grep -rn publish engine/',
    'git commit -m "a; npm publish later"',
    "git commit -F - <<'EOF'\nnpm publish is the next step\ngit push origin main\nEOF",
    'cat > README.md <<EOF\nRun: git push origin main\nEOF',
    'git push origin HEAD',
    'git push 2>&1 | tail -1',
    'npm publish --dry-run',
    'npm help publish',
    'npm run publish',
    'npm view pkg publish',
    'stripe trigger payment_intent.succeeded',
    'echo $((1 << 4))',
    'git push origin v2>log.txt',
    "gh pr comment 5 --body 'Next: run `npm publish` after merge'",
    "echo '$(git push origin main)'",
    'cat <<A <<B\nnpm publish\nA\ngit push origin main\nB',
    "sh -c 'npm test; npm run build'",
    'command -v mail',
    'command -V sendmail',
    'vercel build --prod',
    'vercel ls --prod',
    "cat <<'EOF' > notes.md\nnpm publish\nEOF",
    'npm ls publish',
    'npm install publish',
    'mail',
    'cat <<END-MSG\nnpm publish\nEND-MSG',
    'gh pr -R owner/repo view 5',
    'pnpm vitest run publish',
    'yarn jest publish',
    'npm test publish',
    'ls # then npm publish',
    "echo don\\'t; npm test",
    `gh pr comment 5 --body 'Run bash -c "npm publish" to release'`,
    `git commit -m "docs: explain sh -c 'npm publish'"`,
    'git commit -m "use eval \\"npm publish\\" carefully"',
    'mail -f ~/mbox',
    "cat <<'---'\nnpm publish\n---",
    'echo $(( (a+1) << n ))',
    'gh pr comment 5 --body "Run:\ngh pr merge 5\nnpm publish\n"',
    "git commit -m 'Release notes\n\ngit push origin main happens later'",
    'gh pr comment 5 --body "use \\`npm publish\\` later and \\`mail x\\`"',
  ];
  for (const c of free) assert.equal(hold.heldBecause(c, '/tmp', d), null, 'held: ' + c);
});

test('#11627 a bare push is held only when the checkout is on main or master', () => {
  assert.ok(hold.heldBecause('git push', '/tmp', onBranch('main')));
  assert.ok(hold.heldBecause('git push origin', '/tmp', onBranch('master')));
  assert.ok(hold.heldBecause('git push -o ci.skip origin', '/tmp', onBranch('main')), 'a push option value was read as a refspec');
  assert.equal(hold.heldBecause('git push', '/tmp', onBranch('feature-x')), null, 'CONTROL: a feature branch was held');
  assert.equal(hold.heldBecause('git push', '/tmp', { exec: () => { throw new Error('no git'); } }), null, 'an unreadable branch is not guessed');
  for (const c of ['git push origin HEAD', 'git push -u origin @', 'git push 2>&1', 'git push > log.txt']) {
    assert.ok(hold.heldBecause(c, '/tmp', onBranch('main')), 'not held on main: ' + c);
  }
  // kosmos#11708: `cd` folders go through path.resolve, which on Windows puts an absolute POSIX folder on the current
  // drive (D:\work\other on the runner). Git for Windows reads both spellings as the same folder, so the expected value
  // is resolved the same way: on a Mac it is exactly '/work/other'.
  const OTHER = path.resolve('/work/other');
  let seen = null;
  hold.heldBecause('cd /work/other && git push', '/tmp', { exec: (cmd, args) => { seen = args[1]; return 'feature'; } });
  assert.equal(seen, OTHER, 'a bare push after cd asked about the wrong folder');
  hold.heldBecause('cd ~/work/site && git push', '/tmp', { exec: (cmd, args) => { seen = args[1]; return 'main'; } });
  assert.equal(seen, path.join(os.homedir(), 'work/site'), 'cd ~ was not expanded');
  assert.ok(hold.heldBecause('cd ~/work/site && git push', '/tmp', onBranch('main')));
  seen = 'untouched';
  assert.equal(hold.heldBecause('cd $REPO && git push', '/tmp', { exec: (cmd, args) => { seen = args[1]; return 'main'; } }), null, 'a folder named by a variable was guessed at');
  assert.equal(seen, 'untouched', 'git was asked about an unknown folder');
  hold.heldBecause('git -C ~/site push', '/tmp', { exec: (cmd, args) => { seen = args[1]; return 'main'; } });
  assert.equal(seen, path.join(os.homedir(), 'site'), 'git -C ~ was not expanded');
  hold.heldBecause('cd -P /work/other && git push', '/tmp', { exec: (cmd, args) => { seen = args[1]; return 'main'; } });
  assert.equal(seen, OTHER, 'cd -P read the option as the folder');
  let dir = null;
  hold.heldBecause('git -C /work/site push', '/tmp', { exec: (cmd, args) => { dir = args[1]; return 'main'; } });
  assert.equal(dir, '/work/site', 'git -C was not the folder asked about');
});

test('#11627 the answer: deny with the plain reason for a held Bash command, nothing otherwise', () => {
  const a = hold.answer({ tool_name: 'Bash', tool_input: { command: 'gh pr merge 3' }, cwd: '/tmp' });
  assert.deepEqual(a, { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: hold.REASON } });
  assert.ok(/yes/.test(hold.REASON) && /plain words/.test(hold.REASON));
  assert.equal(hold.answer({ tool_name: 'Bash', tool_input: { command: 'gh pr view 3' } }), null);
  assert.equal(hold.answer({ tool_name: 'Write', tool_input: { command: 'gh pr merge 3' } }), null, 'another tool was judged');
  assert.equal(hold.answer({ tool_name: 'PowerShell', tool_input: { command: 'gh pr merge 3' } }).hookSpecificOutput.permissionDecision, 'deny', 'the PowerShell tool was not judged');
  assert.equal(hold.answer(null), null);
  assert.equal(hold.answer({ tool_name: 'Bash', tool_input: {} }), null);
});

test('#11627 the real script, as Claude Code runs it: deny JSON for a held command, silent otherwise, always exit 0', () => {
  const run = (stdin) => spawnSync(process.execPath, [path.join(__dirname, 'kosmos-irreversible-hold.js')], { input: stdin, encoding: 'utf8' });
  const h = run(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm publish' }, cwd: SB }));
  assert.equal(h.status, 0);
  assert.equal(JSON.parse(h.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const f = run(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, cwd: SB }));
  assert.equal(f.status, 0);
  assert.equal(f.stdout, '', 'CONTROL: a free command got an answer');
  const g = run('not json');
  assert.equal(g.status, 0);
  assert.equal(g.stdout, '');
});

// kosmos#11708: the darwin calls give Mac-style script paths. Left to their defaults they are this machine's own paths,
// and on the Windows runner those are D:\... paths, which the darwin command form refuses, so the text came back null.
const MAC = { node: '/usr/bin/node', platform: 'darwin', script: '/opt/kosmos/engine/kosmos-permission-allow.js', holdScript: '/opt/kosmos/engine/kosmos-irreversible-hold.js' };

test('#11627 the settings file carries the hold only while it is on', () => {
  const on = JSON.parse(ap.settingsText({ ...MAC, hold: true }));
  assert.equal(on.hooks.PreToolUse.length, 1);
  assert.equal(on.hooks.PreToolUse[0].matcher, '^(Bash|PowerShell)$');
  assert.ok(on.hooks.PreToolUse[0].hooks[0].command.includes(MAC.holdScript), on.hooks.PreToolUse[0].hooks[0].command);
  assert.equal(on.hooks.PermissionRequest.length, 1, 'the allow hook went missing');
  const off = JSON.parse(ap.settingsText({ ...MAC, hold: false }));
  assert.equal(off.hooks.PreToolUse, undefined, 'CONTROL: the hold was there with the switch off');
  const win = JSON.parse(ap.settingsText({ node: 'C:\\node.exe', platform: 'win32', hold: true }));
  assert.deepEqual(win.hooks.PreToolUse[0].hooks[0].args, [ap.HOLD_SCRIPT]);
});

test('#11627 the switch: off when never set, read from its file, ON when the file cannot be read', () => {
  assert.equal(setting.read().on, false, 'never configured should read off');
  assert.equal(JSON.parse(ap.settingsText(MAC)).hooks.PreToolUse, undefined, 'the default carried the hold');
  assert.deepEqual(setting.write({ on: true }), { ok: true });
  assert.deepEqual(setting.read(), { on: true, ok: true });
  assert.equal(JSON.parse(ap.settingsText(MAC)).hooks.PreToolUse[0].matcher, '^(Bash|PowerShell)$', 'the switch did not reach the settings file');
  fs.writeFileSync(setting.FILE, '{not json');
  assert.deepEqual(setting.read(), { on: true, ok: false }, 'an unreadable switch lifted the hold');
  fs.writeFileSync(setting.FILE, JSON.stringify({ on: 'yes' }));
  assert.equal(setting.read().on, true);
  assert.deepEqual(setting.write({ on: false }), { ok: true });
  assert.equal(setting.read().on, false);
  assert.equal(setting.write({}).ok, false);
});
