'use strict';
/**
 * #2096 / #2126 -- /api/status carries `dependsOnClaude` so an OpenAI-only machine
 * is not warned about a missing Claude subscription. #2126 (Josh's live OpenAI-only
 * test) narrowed the rule: it is true iff some AGENT is not positively a codex
 * runner ('' and 'claude' count, so a real Claude failure is never hidden). A
 * merely-CONFIGURED Claude account no longer forces it -- that reddened every page
 * on a machine that has a ~/.claude account but is being used OpenAI-only. This
 * pins the SERVER half (the frontend guard is in web.openai-only-banner-2096.test.js).
 *
 *   node --test server.depends-on-claude-2096.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = __dirname;

function statusWith({ claudeAccount }) {
  const sb = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'aw-doc-2096-'));
  const HOME = nodePath.join(sb, 'home');
  fs.mkdirSync(nodePath.join(HOME, '.claude', 'projects'), { recursive: true });
  // A default Claude account is a `.claude.json` beside ~/.claude. Absent = OpenAI-only.
  if (claudeAccount) {
    fs.writeFileSync(nodePath.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'her@example.com' } }));
  }
  fs.mkdirSync(nodePath.join(sb, 'workers'), { recursive: true });
  const bin = nodePath.join(sb, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(nodePath.join(bin, 'tmux'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

  const script = `
    const http = require('node:http');
    const app = require(${JSON.stringify(nodePath.join(REPO, 'server.js'))});
    const srv = app.server || app;
    srv.listen(0, '127.0.0.1', () => {
      http.get({ host: '127.0.0.1', port: srv.address().port, path: '/api/status' }, (res) => {
        let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => { process.stdout.write(s); srv.close(); process.exit(0); });
      });
    });
  `;
  const out = execFileSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME,
      PATH: `${bin}:${process.env.PATH}`,
      AGENT_WORKFORCE_DRY_RUN: '1',
      AGENT_WORKFORCE_TMUX_BIN: nodePath.join(bin, 'tmux'),
      AGENT_WORKFORCE_HOME: HOME,
      AGENT_WORKFORCE_DATA: nodePath.join(sb, 'data'),
      AGENT_WORKFORCE_WORKERS: nodePath.join(sb, 'workers'),
      AGENT_WORKFORCE_LAUNCH: nodePath.join(sb, 'launch'),
      AGENT_WORKFORCE_PROJECTS: nodePath.join(sb, 'projects'),
      AGENT_WORKFORCE_CLAUDE_CONFIG: nodePath.join(sb, 'claude-config.json'),
    },
  });
  fs.rmSync(sb, { recursive: true, force: true });
  return JSON.parse(out);
}

// #2126 (Josh, 2026-09-04, live OpenAI-only test): a configured Claude account no
// longer forces the warning. His dev machine has a real ~/.claude account, and the
// #2096 "a configured account warrants the warning" rule reddened every page during
// his OpenAI-only run. dependsOnClaude now keys on the AGENTS (some agent not
// positively codex), not on a merely-configured account file. With no agents (the
// fresh-install case these fixtures exercise), it is false whether or not a Claude
// account is present -- an OpenAI-only user is not warned about Claude.
test('#2126: a configured Claude account with no agents -> dependsOnClaude false (no spurious warning)', () => {
  assert.equal(statusWith({ claudeAccount: true }).dependsOnClaude, false);
});

test('OpenAI-only (no Claude account, no agents) -> dependsOnClaude false (no warning)', () => {
  assert.equal(statusWith({ claudeAccount: false }).dependsOnClaude, false);
});

// #2126: the predicate itself, unit-tested for all four cases (the /api/status
// harness above cannot seed live agents, so the AGENT term is exercised here).
const { someAgentNeedsClaude } = require('./server.js');

test('#2126 predicate: no agents -> false (fresh install / OpenAI-only)', () => {
  assert.equal(someAgentNeedsClaude([]), false);
  assert.equal(someAgentNeedsClaude(null), false);
});

test('#2126 predicate: every agent is codex -> false (OpenAI-only with agents running)', () => {
  assert.equal(someAgentNeedsClaude([{ runner: 'codex' }, { runner: 'codex' }]), false);
});

test('#2126 predicate: a claude agent -> true (a real Claude failure is still warned)', () => {
  assert.equal(someAgentNeedsClaude([{ runner: 'codex' }, { runner: 'claude' }]), true);
});

test('#2126 predicate: an UNKNOWN runner counts as Claude-dependent -> true (never hide a real failure)', () => {
  assert.equal(someAgentNeedsClaude([{ runner: '' }]), true);
  assert.equal(someAgentNeedsClaude([{ runner: undefined }]), true);
});
