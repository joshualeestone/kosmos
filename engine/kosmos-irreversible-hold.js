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
const STRIPE_WRITES = new Set(['create', 'update', 'delete', 'post', 'pay', 'capture', 'confirm', 'refund', 'cancel', 'finalize', 'void']);
const DEFAULT_BRANCHES = new Set(['main', 'master']);
// The shell tools, as the allow hook beside it counts them (kosmos-permission-allow.js): PowerShell on Windows. The
// matching itself reads POSIX-shaped words, which the listed programs share in PowerShell.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

/* What the shell runs, as plain lines, one command per piece once split:
   - a backslash at the end of a line joins it to the next (a long `vercel deploy \` on two lines is one command);
   - heredoc bodies (from the line after <<WORD to the closing WORD, each in turn) are taken out: they are a file's or
     a message's text. A here-string (<<<), and << inside quotes, a comment or ((...)), is not a heredoc;
   - a script given to sh/bash/zsh -c, and the bodies of $(...), `...`, <(...) and >(...) outside single quotes, are
     added as commands of their own, since the shell runs them;
   - inside quoted text ('...' and "...") the quote marks and every separator go, so the quoted words stay in the piece
     they belong to (a commit message that mentions a listed command is part of the git commit, not a command);
   - redirects (2>&1, >&2, &>file, > file, < file) are taken out, so `git push 2>&1` is still a bare push.
   Text matching, not a parser: a command whose verb is built at run time (a variable, an alias, a script) is not seen. */
function heredocWords(line) {
  // Quoted text, comments and arithmetic are not looked in, except a quoted word right after << (<<'EOF' is a heredoc).
  const visible = line
    .replace(/(?<!<<-?\s*)(?:'[^']*'|"(?:[^"\\]|\\.)*")/g, ' ')
    .replace(/\$?\(\([^)]*\)\)/g, ' ')
    .replace(/(^|\s)#.*$/, ' ');
  return [...visible.matchAll(/(?<!<)<<(?!<)-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/g)].map((m) => m[1]);
}

/* A shell given a script with -c (sh -c, bash -lc, zsh -ec): the script's own text, separators and all, so it is split
   into commands as the shell will split it. */
const SHELL_SCRIPT = /(?:^|[\s;&|(])(?:\S*\/)?(?:sh|bash|zsh|dash)\s+(?:-[A-Za-z]+\s+)*-[A-Za-z]*c[A-Za-z]*\s+('([^']*)'|"((?:[^"\\]|\\.)*)")/g;

function commandText(command) {
  const lines = String(command).replace(/\\\r?\n/g, ' ').split(/\r?\n/);
  const kept = [];
  const until = [];
  for (const line of lines) {
    if (until.length) { if (line.trim() === until[0]) until.shift(); continue; }
    kept.push(line);
    until.push(...heredocWords(line));
  }
  let text = kept.join('\n');
  const inner = [];
  for (const m of text.matchAll(SHELL_SCRIPT)) inner.push(m[2] !== undefined ? m[2] : m[3].replace(/\\(.)/g, '$1'));
  // The shell runs $(...), `...`, <(...) and >(...) everywhere but inside single quotes.
  const unquoted = text.replace(/'[^']*'/g, ' ');
  for (const re of [/\$\(([^()]*)\)/g, /`([^`]*)`/g, /[<>]\(([^()]*)\)/g]) {
    for (const m of unquoted.matchAll(re)) inner.push(m[1]);
  }
  text = text + (inner.length ? '\n' + inner.join('\n') : '');
  return text
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (q) => q.slice(1, -1).replace(/[;&|<>\n()`$]/g, ' '))
    .replace(/(?:(?<![^\s])\d+)?(?:>&\d+|&>>?\s*[^\s;&|<>()]+|>>?(?!\()\s*[^\s;&|<>()]+|<(?![(<])\s*[^\s;&|<>()]+)/g, ' ');
}

/* The commands in one shell line: split on && || ; | & and newlines, after commandText. */
function pieces(command) {
  return commandText(command).split(/&&|\|\||[;|&\n]/).map((s) => s.trim()).filter(Boolean);
}

/* Words that start a piece without being its command: shell keywords, and wrappers that run the command after them.
   For each wrapper, the options that take a value (so the value is not read as the command), and how many plain
   arguments come before the command (timeout's duration). */
const KEYWORDS = new Set(['if', 'then', 'elif', 'else', 'do', 'while', 'until', '!', '{', '(']);
const WRAPPERS = {
  sudo: { value: ['-u', '-g', '-h', '-p', '-C', '-U', '-r', '-t', '-D', '-R'] },
  env: { value: ['-u', '-C', '-P', '-S'] },
  time: { value: ['-f', '-o'] },
  nice: { value: ['-n'] },
  nohup: { value: [] },
  command: { value: [] },
  exec: { value: ['-a'] },
  timeout: { value: ['-s', '-k', '--signal', '--kill-after'], positional: 1 },
  xargs: { value: ['-n', '-I', '-L', '-P', '-s', '-d', '-E', '-a'] },
  caffeinate: { value: ['-t', '-w'] },
  npx: { value: ['-p', '--package', '-c', '--call'] },
  bunx: { value: ['-p', '--package'] },
};
// Package runners spelled as two words: pnpm dlx, yarn dlx, pnpm exec, yarn exec.
const RUNNER_VERBS = new Set(['dlx', 'exec']);

/* A piece's words, without the subshell or group marks around it, keywords, NAME=value assignments, wrappers and their
   options, or a leading path on the program (/usr/bin/git is git). */
function words(piece) {
  const w = piece.replace(/^[({\s]+/, '').replace(/[)}\s]+$/, '').split(/\s+/).filter(Boolean);
  for (;;) {
    if (!w.length) break;
    if (KEYWORDS.has(w[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) { w.shift(); continue; }
    if ((w[0] === 'pnpm' || w[0] === 'yarn') && RUNNER_VERBS.has(w[1])) {
      w.splice(0, 2);
      while (w.length && w[0].startsWith('-')) { const o = w.shift(); if (o === '-p' || o === '--package') w.shift(); }
      continue;
    }
    const wrap = WRAPPERS[w[0].replace(/^.*\//, '')];
    if (wrap) {
      w.shift();
      while (w.length && w[0].startsWith('-')) { const o = w.shift(); if (wrap.value.includes(o)) w.shift(); }
      for (let n = wrap.positional || 0; n > 0 && w.length; n -= 1) w.shift();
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

/* A command's plain arguments, in order, skipping options and the values of the options listed. */
function positional(args, valueOpts = []) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith('-')) { if (valueOpts.includes(args[i])) i += 1; continue; }
    out.push(args[i]);
  }
  return out;
}

function currentBranch(dir, d) {
  if (dir === null) return '';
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

const VERCEL_VALUE_OPTS = ['--token', '-t', '--scope', '-S', '--cwd', '-A', '--local-config', '-Q', '--global-config', '--team', '-T'];
function vercelHeld(args) {
  if (args.some((a, i) => a === '--prod' || a === '--prod=true' || a === '--target=production' || (a === '--target' && args[i + 1] === 'production'))) return true;
  const pos = positional(args, VERCEL_VALUE_OPTS);
  return pos[0] === 'promote' || pos[0] === 'rollback' || (pos[0] === 'alias' && pos[1] === 'set');
}

const PUBLISH_VERBS = new Set(['publish', 'unpublish']);
function packageHeld(p, args) {
  if (args.includes('--dry-run')) return false;
  const pos = positional(args, ['-w', '--workspace', '--filter', '-F', '-C', '--dir', '--prefix']);
  if (p === 'yarn' && pos[0] === 'npm') return PUBLISH_VERBS.has(pos[1]);   // yarn 2+: yarn npm publish
  return PUBLISH_VERBS.has(pos[0]);
}

/** The listed act a command does, or null. cwd: the agent's folder (for a bare git push; a `cd <dir>` earlier in the
 * same line moves it). Never throws. */
function heldBecause(command, cwd, deps = {}) {
  const d = { exec: deps.exec || execFileSync };
  const path = require('node:path');
  try {
    let here = cwd || '.';
    for (const piece of pieces(command)) {
      const w = words(piece);
      if (!w.length) continue;
      const p = w[0];
      if (p === 'cd') {
        // ~ is the home folder; a folder named by a variable, `cd -` or a bare cd (home) is unknown, and a bare push
        // from an unknown folder is not guessed at.
        const to = w[1];
        if (!to || to === '-' || to.includes('$')) here = to ? null : require('node:os').homedir();
        else if (here !== null || to.startsWith('/') || to.startsWith('~')) here = path.resolve(here || '/', to.replace(/^~(?=$|\/)/, require('node:os').homedir()));
      } else if (p === 'git') {
        const g = gitVerb(w);
        const dir = g.dir ? (g.dir.startsWith('/') ? g.dir : (here === null ? null : path.resolve(here, g.dir))) : here;
        if (g.verb === 'push' && pushIsHeld(g.rest, dir, d)) return 'a push to a default branch';
      } else if (p === 'gh') {
        if (w[1] === 'pr' && w[2] === 'merge') return 'merging a pull request';
        if (w[1] === 'release' && (w[2] === 'create' || w[2] === 'upload' || w[2] === 'edit')) return 'publishing a release';
      } else if ((p === 'npm' || p === 'yarn' || p === 'pnpm') && packageHeld(p, w.slice(1))) {
        return 'publishing a package';
      } else if (p === 'vercel' && vercelHeld(w.slice(1))) {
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
