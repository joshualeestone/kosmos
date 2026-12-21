#!/usr/bin/env node
'use strict';
/*
 * kosmos#11627 slice 1: the PreToolUse hook that holds publishing, sending and paying commands for the person's yes.
 * engine/agentpermission.js puts it in the settings file Kosmos passes to its own Claude agents, only while the switch
 * (engine/irreversiblehold-setting.js) reads on.
 *
 * Measured (Claude Code 2.1.353, launched as Kosmos launches, --dangerously-skip-permissions): a PreToolUse answer of
 * permissionDecision "deny" stops the command before it runs, and the agent reads the reason. The plan has both arms.
 *
 * It judges a Bash command's TEXT against a named list (heldBecause below). A script that does the same thing, or a
 * command spelled to hide its verb, is not seen: the list catches an agent doing the thing directly.
 * Always exits 0, and answers nothing for input it cannot read: a broken hook must never block more than no hook.
 */
const { execFileSync } = require('node:child_process');

const REASON = 'Kosmos holds this for your person\'s yes: it publishes, sends or pays, and cannot be taken back. '
  + 'Ask them in plain words what you want to do and why, and wait for their answer. Do not try another way to do it.';

const MAIL = new Set(['sendmail', 'mail', 'mailx', 'mutt', 'msmtp']);
const STRIPE_WRITES = new Set(['create', 'update', 'delete', 'post', 'pay', 'capture', 'confirm', 'refund', 'cancel', 'finalize', 'void', 'trigger']);
const DEFAULT_BRANCHES = new Set(['main', 'master']);

/* The commands in one shell line: split on && || ; | & and newlines. Quotes are not parsed: a separator inside quotes
   only makes an extra piece, which can only add a check, never hide a command at the start of a piece. */
function pieces(command) {
  return String(command).split(/&&|\|\||[;|&\n]/).map((s) => s.trim()).filter(Boolean);
}

/* A piece's words, without leading NAME=value assignments, sudo, env-style wrappers that only run the rest, or a
   leading path on the program (/usr/bin/git is git). Quote marks are dropped from each word. */
function words(piece) {
  const w = piece.split(/\s+/).map((x) => x.replace(/^['"]+|['"]+$/g, '')).filter(Boolean);
  while (w.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]) || w[0] === 'sudo' || w[0] === 'command' || w[0] === 'exec' || w[0] === 'nohup')) w.shift();
  if (w.length) w[0] = w[0].replace(/^.*\//, '');
  return w;
}

/* git's own options before the verb (-C <dir>, -c <k=v>, --git-dir=..., and the like), so `git -C x push` is a push. */
function gitVerb(w) {
  let i = 1;
  while (i < w.length && w[i].startsWith('-')) { i += (w[i] === '-C' || w[i] === '-c') ? 2 : 1; }
  return { verb: w[i], rest: w.slice(i + 1), dir: (() => { const k = w.indexOf('-C'); return k > 0 && k < i ? w[k + 1] : null; })() };
}

function currentBranch(dir, d) {
  try { return String(d.exec('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })).trim(); } catch { return ''; }
}

/* A push names a default branch when a refspec's destination is main or master (main, HEAD:main, +main,
   refs/heads/main). With no refspec at all it pushes the current branch, so it is held when that branch is main or
   master. */
function pushIsHeld(rest, dir, d) {
  const args = rest.filter((a) => !a.startsWith('-'));
  const refspecs = args.slice(1);   // the first non-option argument is the remote
  if (refspecs.length === 0) return DEFAULT_BRANCHES.has(currentBranch(dir, d));
  return refspecs.some((r) => {
    const dest = r.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, '');
    return DEFAULT_BRANCHES.has(dest);
  });
}

/** The listed act a command does, or null. cwd: the agent's folder (for a bare git push). Never throws. */
function heldBecause(command, cwd, deps = {}) {
  const d = { exec: deps.exec || execFileSync };
  try {
    for (const piece of pieces(command)) {
      const w = words(piece);
      if (!w.length) continue;
      const p = w[0];
      if (p === 'git') {
        const g = gitVerb(w);
        if (g.verb === 'push' && pushIsHeld(g.rest, g.dir || cwd || '.', d)) return 'a push to a default branch';
      } else if (p === 'gh') {
        if (w[1] === 'pr' && w[2] === 'merge') return 'merging a pull request';
        if (w[1] === 'release' && w[2] === 'create') return 'publishing a release';
      } else if ((p === 'npm' || p === 'yarn' || p === 'pnpm') && w.slice(1).includes('publish')) {
        return 'publishing a package';
      } else if (p === 'vercel' && w.slice(1).some((a) => a === '--prod' || a === '--prod=true')) {
        return 'deploying a site to production';
      } else if (MAIL.has(p)) {
        return 'sending mail';
      } else if (p === 'stripe' && w.slice(1).some((a) => STRIPE_WRITES.has(a))) {
        return 'a payment action';
      }
    }
  } catch { return null; }
  return null;
}

/** The hook's answer for one PreToolUse input, as an object to print, or null for none. */
function answer(input, deps) {
  if (!input || typeof input !== 'object' || input.tool_name !== 'Bash') return null;
  const command = input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || !command) return null;
  const what = heldBecause(command, typeof input.cwd === 'string' ? input.cwd : null, deps);
  if (!what) return null;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON } };
}

module.exports = { heldBecause, answer, REASON };

if (require.main === module) {
  let s = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { s += c; });
  process.stdin.on('end', () => {
    try {
      const a = answer(JSON.parse(s));
      if (a) process.stdout.write(JSON.stringify(a));
    } catch { /* unreadable input: no answer */ }
    process.exit(0);
  });
}
