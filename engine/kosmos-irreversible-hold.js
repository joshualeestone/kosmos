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
 * It judges a shell command's TEXT against a named list (heldBecause below). A script that does the same thing, or a
 * command spelled to hide its verb, is not seen: the list catches an agent doing the thing directly.
 * Always exits 0, and answers nothing for input it cannot read: a broken hook must never block more than no hook.
 */
const { execFileSync } = require('node:child_process');

const REASON = 'Kosmos holds this for your person\'s yes: it publishes, sends or pays, and cannot be taken back. '
  + 'Ask them in plain words what you want to do and why, and wait for their answer. Do not try another way to do it.';

const MAIL = new Set(['sendmail', 'mail', 'mailx', 'mutt', 'msmtp']);
const STRIPE_WRITES = new Set(['create', 'update', 'delete', 'post', 'pay', 'capture', 'confirm', 'refund', 'cancel', 'finalize', 'void', 'trigger']);
const DEFAULT_BRANCHES = new Set(['main', 'master']);
// The shell tools, as the allow hook beside it counts them (kosmos-permission-allow.js): PowerShell on Windows. The
// matching itself reads POSIX-shaped words, which the listed programs share in PowerShell.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

/* What is not a command, taken out before the line is split: heredoc bodies (from the line after <<WORD to the closing
   WORD) and redirects (2>&1, >&2, &>file, > file); and inside quoted text ('...' and "...") the quote marks and every
   separator, so the quoted words stay in the piece they belong to. So a commit message or a file being written that
   mentions a listed command is not held, `git push origin "main"` is still a push to main, and `git push 2>&1` is still
   a bare push. A command run INSIDE quotes (sh -c "npm publish") is therefore not seen: the same kind of hidden spelling
   as a script. */
function commandText(command) {
  const lines = String(command).split('\n');
  const out = [];
  let until = null;
  for (const line of lines) {
    if (until !== null) { if (line.trim() === until) until = null; continue; }
    out.push(line);
    const m = line.match(/<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/);
    if (m) until = m[1];
  }
  return out.join('\n')
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (q) => q.slice(1, -1).replace(/[;&|<>\n()]/g, ' '))
    .replace(/\d*>&\d+|&>>?\s*\S+|\d*>>?\s*\S+|\d*<\s*\S+/g, ' ');
}

/* The commands in one shell line: split on && || ; | & and newlines, after commandText. */
function pieces(command) {
  return commandText(command).split(/&&|\|\||[;|&\n]/).map((s) => s.trim()).filter(Boolean);
}

/* Wrappers that run the command after them, and the options each takes before it. */
const WRAPPERS = new Set(['sudo', 'env', 'time', 'command', 'exec', 'nohup', 'nice']);
const WRAPPER_VALUE_OPTS = new Set(['-u', '-g', '-h', '-p', '-C', '-n', '-S', '-U']);

/* A piece's words, without the subshell or group marks around it, NAME=value assignments, wrappers and their options, or a
   leading path on the program (/usr/bin/git is git). */
function words(piece) {
  const w = piece.replace(/^[({\s]+/, '').replace(/[)}\s]+$/, '').split(/\s+/).filter(Boolean);
  for (;;) {
    if (!w.length) break;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) { w.shift(); continue; }
    if (WRAPPERS.has(w[0].replace(/^.*\//, ''))) {
      w.shift();
      while (w.length && w[0].startsWith('-')) { const o = w.shift(); if (WRAPPER_VALUE_OPTS.has(o)) w.shift(); }
      continue;
    }
    break;
  }
  if (w.length) w[0] = w[0].replace(/^.*\//, '');
  return w;
}

/* git's own options before the verb, so `git -C x push` and `git --git-dir x push` are pushes. */
const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);
function gitVerb(w) {
  let i = 1;
  let dir = null;
  while (i < w.length && w[i].startsWith('-')) {
    if (w[i] === '-C') dir = w[i + 1] || null;
    i += GIT_VALUE_OPTS.has(w[i]) ? 2 : 1;
  }
  return { verb: w[i], rest: w.slice(i + 1), dir };
}

function currentBranch(dir, d) {
  try { return String(d.exec('git', ['-C', dir, 'branch', '--show-current'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })).trim(); } catch { return ''; }
}

/* A push is held when it reaches a default branch: a refspec whose destination is main or master (main, HEAD:main,
   +main, refs/heads/main); HEAD or @ while the checkout is on main or master; no refspec at all while it is (a bare push
   sends the current branch); or --all / --mirror. */
function pushIsHeld(rest, dir, d) {
  if (rest.includes('--all') || rest.includes('--mirror')) return true;
  const args = rest.filter((a) => !a.startsWith('-'));
  const refspecs = args.slice(1);   // the first non-option argument is the remote
  const onDefault = () => DEFAULT_BRANCHES.has(currentBranch(dir, d));
  if (refspecs.length === 0) return onDefault();
  return refspecs.some((r) => {
    const dest = r.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, '');
    if (dest === 'HEAD' || dest === '@') return onDefault();
    return DEFAULT_BRANCHES.has(dest);
  });
}

const VERCEL_PROD = (args) => args.some((a, i) => a === '--prod' || a === '--prod=true' || a === '--target=production' || (a === '--target' && args[i + 1] === 'production'))
  || args[0] === 'promote';

/** The listed act a command does, or null. cwd: the agent's folder (for a bare git push; a `cd <dir>` earlier in the
 * same line moves it). Never throws. */
function heldBecause(command, cwd, deps = {}) {
  const d = { exec: deps.exec || execFileSync };
  try {
    let here = cwd || '.';
    for (const piece of pieces(command)) {
      const w = words(piece);
      if (!w.length) continue;
      const p = w[0];
      if (p === 'cd' && w[1]) {
        here = w[1].startsWith('/') ? w[1] : require('node:path').join(here, w[1]);
      } else if (p === 'git') {
        const g = gitVerb(w);
        if (g.verb === 'push' && pushIsHeld(g.rest, g.dir || here, d)) return 'a push to a default branch';
      } else if (p === 'gh') {
        if (w[1] === 'pr' && w[2] === 'merge') return 'merging a pull request';
        if (w[1] === 'release' && w[2] === 'create') return 'publishing a release';
      } else if ((p === 'npm' || p === 'yarn' || p === 'pnpm') && w.slice(1).includes('publish')) {
        return 'publishing a package';
      } else if (p === 'vercel' && VERCEL_PROD(w.slice(1))) {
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
  if (!input || typeof input !== 'object' || !SHELL_TOOLS.has(input.tool_name)) return null;
  const command = input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || !command) return null;
  const what = heldBecause(command, typeof input.cwd === 'string' ? input.cwd : null, deps);
  if (!what) return null;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON } };
}

module.exports = { heldBecause, answer, REASON, SHELL_TOOLS };

if (require.main === module) {
  let s = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { s += c; });
  process.stdin.on('error', () => { process.exitCode = 0; });
  process.stdin.on('end', () => {
    try {
      const a = answer(JSON.parse(s));
      if (a) process.stdout.write(JSON.stringify(a));
    } catch { /* unreadable input: no answer */ }
    process.exitCode = 0;
  });
}
