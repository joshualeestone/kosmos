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
  + 'Ask them in plain words what you want to do and why, with kosmos report needs_you, and quote the exact command. '
  + 'They can allow it once in Kosmos; then run exactly the same command again. Do not try another way to do it.';

const MAIL = new Set(['sendmail', 'mail', 'mailx', 'mutt', 'msmtp']);
// With no argument, or -f <mailbox>, these open a mailbox to read; sendmail and msmtp with none still send.
const MAIL_READERS = new Set(['mail', 'mailx', 'mutt']);
const STRIPE_WRITES = new Set(['create', 'update', 'delete', 'post', 'pay', 'capture', 'confirm', 'refund', 'cancel', 'finalize', 'void']);
const DEFAULT_BRANCHES = new Set(['main', 'master']);
// The shell tools, as the allow hook beside it counts them (kosmos-permission-allow.js): PowerShell on Windows. The
// matching itself reads POSIX-shaped words, which the listed programs share in PowerShell.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

/* What the shell runs, as plain lines, one command per piece once split:
   - a backslash at the end of a line joins it to the next (a long `vercel deploy \` on two lines is one command);
   - the lines are read once, left to right, with quotes tracked across lines (shellText): a # at the start of a word
     ends the line, the word after << names a heredoc, and a heredoc's body (each in turn, a nested one before the one
     around it) is taken out, unless the heredoc is fed to a shell (bash <<'EOF'), whose body is a script;
   - a script given to sh, bash, zsh or dash with -c, or to eval, outside quotes, and the bodies of $(...), `...`,
     <(...) and >(...) outside single quotes, are added as commands of their own, read the same way, up to MAX_DEPTH
     levels deep;
   - inside quoted text the quote marks and every separator go, so the quoted words stay in the piece they belong to
     (a commit message that mentions a listed command is part of the git commit, not a command);
   - redirects (2>&1, >&2, &>file, > file, < file) are taken out, so `git push 2>&1` is still a bare push.
   Text matching, not a parser: a command whose verb is built at run time (a variable, an alias, a script) is not seen. */

/* Four readings of the kept lines, built in one pass (text, masked and unquoted share offsets; own does not):
   text: the code as written (comments and heredoc text bodies taken out);
   masked: quote marks kept, quoted characters blanked to x (for finding heredocs and sh -c outside quotes);
   unquoted: single-quoted spans and backslash escapes blanked to spaces (the shell runs substitutions everywhere else);
   own: quote marks dropped and separators inside quotes (or escaped by a backslash) turned to spaces, and a line break
   inside a quote joined with a space, so a multi-line message stays one piece. */
function shellText(joined) {
  const out = { text: [], masked: [], unquoted: [], own: [] };
  const bodies = [];   // heredocs whose bodies are being read, innermost last: { word, script }
  let q = null;        // the quote mark open at the end of the previous line, if any
  for (const line of joined.split(/\r?\n/)) {
    const top = bodies[bodies.length - 1];
    if (top && q === null) {
      if (line.trim() === top.word) { bodies.pop(); continue; }
      if (!top.script) continue;
    }
    let text = ''; let masked = ''; let unquoted = ''; let own = '';
    const put = (c, m, u, o) => { text += c; masked += m; unquoted += u; own += o; };
    const sep = (c) => (/[;&|<>()`$]/.test(c) ? ' ' : c);
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i];
      if (q) {
        if (c === '\\' && q === '"' && i + 1 < line.length) {
          put(c + line[i + 1], 'xx', '  ', ' ' + sep(line[i + 1])); i += 1; continue;
        }
        if (c === q) { put(c, c, q === "'" ? ' ' : c, ''); q = null; continue; }
        put(c, 'x', q === "'" ? ' ' : c, sep(c));
        continue;
      }
      if (c === '#' && (i === 0 || /[\s;&|()]/.test(line[i - 1]))) break;
      if (c === '<' && line[i + 1] === '<' && line[i + 2] !== '<' && line[i - 1] !== '<') {
        const m = HEREDOC.exec(line.slice(i));
        if (m) { put(m[0], m[0], m[0], ' '.repeat(m[0].length)); i += m[0].length - 1; continue; }
      }
      if (c === '\\' && i + 1 < line.length) { put(c + line[i + 1], c + 'x', '  ', c + sep(line[i + 1])); i += 1; continue; }
      if (c === "'" || c === '"') { q = c; put(c, c, c === "'" ? ' ' : c, ''); continue; }
      put(c, c, c, c);
    }
    out.text.push(text); out.masked.push(masked); out.unquoted.push(unquoted);
    out.own.push(q ? own + ' ' : own + '\n');
    if (q === null) {
      const words = heredocWords(masked);
      const script = words.length > 0 && SHELL_HEREDOC.test(masked);
      for (let k = words.length - 1; k >= 0; k -= 1) bodies.push({ word: words[k], script });
    }
  }
  return { text: out.text.join('\n'), masked: out.masked.join('\n'), unquoted: out.unquoted.join('\n'), own: out.own.join('') };
}

// A heredoc start: << (or <<-), then its word, plain or quoted (a quoted word may hold spaces).
const HEREDOC = /^<<-?\s*\\?(?:'([^']*)'|"([^"]*)"|([^\s;&|<>()'"]+))/;
/* The heredoc words a line opens, in order, read from its masked form: not in ((...)) arithmetic. */
function heredocWords(maskedLine) {
  const visible = maskedLine.replace(/\$?\(\((?:[^()]|\([^()]*\))*\)\)/g, ' ');
  const words = [];
  for (const m of visible.matchAll(/(?<!<)<<(?!<)/g)) {
    const h = HEREDOC.exec(visible.slice(m.index));
    if (h) words.push(h[1] !== undefined ? h[1] : h[2] !== undefined ? h[2] : h[3]);
  }
  return words;
}

/* A shell given a script with -c (sh -c, bash -lc, bash -o pipefail -c, zsh -ec), or eval given a quoted string, read
   on the masked text so a mention inside a quoted message is not one. Group 1 is the quoted script. */
const SHELL_SCRIPT = /(?:^|[\s;&|(])(?:\S*\/)?(?:(?:sh|bash|zsh|dash)\s+(?:(?:-o|--rcfile|--init-file)\s+\S+\s+|--?[A-Za-z-]+\s+)*-[A-Za-z]*c[A-Za-z]*|eval)\s+('x*'|"x*")/dg;
// A line that feeds a heredoc to a shell (bash <<'EOF', sh -s <<EOF, cat <<'EOF' | bash): its body is a script.
const SHELL_HEREDOC = /(?:^|[\s;&|(])(?:\S*\/)?(?:sh|bash|zsh|dash)(?:\s+-[A-Za-z]+)*\s*<<(?!<)|<<.*\|\s*(?:\S*\/)?(?:sh|bash|zsh|dash)\b/;
const MAX_DEPTH = 4;   // scripts inside scripts are read this many levels deep

function commandText(command, depth = 0) {
  const s = shellText(String(command).replace(/\\\r?\n/g, ' '));
  const inner = [];
  for (const m of s.masked.matchAll(SHELL_SCRIPT)) {
    const [start, end] = m.indices[1];
    const body = s.text.slice(start + 1, end - 1);
    inner.push(s.text[start] === '"' ? body.replace(/\\(.)/g, '$1') : body);
  }
  for (const re of [/\$\(([^()]*)\)/g, /`([^`]*)`/g, /[<>]\(([^()]*)\)/g]) {
    for (const m of s.unquoted.matchAll(re)) inner.push(m[1]);
  }
  const own = s.own
    .replace(/(?:(?<![^\s])\d+)?(?:>&\d+|&>>?\s*[^\s;&|<>()]+|>>?(?!\()\s*[^\s;&|<>()]+|<(?![(<])\s*[^\s;&|<>()]+)/g, ' ');
  const nested = depth < MAX_DEPTH ? inner.map((x) => commandText(x, depth + 1)) : [];
  return [own, ...nested].join('\n');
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
  sudo: { value: ['-u', '-g', '-h', '-p', '-C', '-U', '-r', '-t', '-D', '-R', '--user', '--group', '--host', '--prompt'] },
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
    if (((w[0] === 'pnpm' || w[0] === 'yarn') && RUNNER_VERBS.has(w[1])) || (w[0] === 'npm' && (w[1] === 'exec' || w[1] === 'x'))) {
      w.splice(0, 2);
      while (w.length && w[0].startsWith('-')) { const o = w.shift(); if (o === '-p' || o === '--package') w.shift(); }
      continue;
    }
    if (w[0] === 'command' && (w[1] === '-v' || w[1] === '-V')) return [];   // a lookup, not a run
    if (w[0] === 'eval') { w.shift(); continue; }
    const wrap = WRAPPERS[w[0].replace(/^.*\//, '')];
    if (wrap) {
      w.shift();
      while (w.length && w[0].startsWith('-')) { const o = w.shift(); if (wrap.value.includes(o)) w.shift(); }
      for (let n = wrap.positional || 0; n > 0 && w.length; n -= 1) w.shift();
      continue;
    }
    break;
  }
  if (w.length) {
    w[0] = w[0].replace(/^\\/, '');                       // \git skips an alias and is still git
    w[0] = w[0].replace(/(?<=.)@[^/]*$/, '');               // vercel@latest is vercel (a leading @scope/ stays)
    w[0] = w[0].replace(/^.*\//, '');
    if (w[0] === 'vc') w[0] = 'vercel';                     // the vercel package's second name
  }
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
  const args = positional(rest, ['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
  const refspecs = args.slice(1);   // the first non-option argument is the remote
  const onDefault = () => DEFAULT_BRANCHES.has(currentBranch(dir, d));
  if (refspecs.length === 0) return onDefault();
  return refspecs.some((r) => {
    const ref = r.replace(/^\+/, '');
    const dest = ref.slice(ref.lastIndexOf(':') + 1).replace(/^refs\/heads\//, '');   // src:dst names dst
    if (dest === 'HEAD' || dest === '@') return onDefault();
    return DEFAULT_BRANCHES.has(dest);
  });
}

const VERCEL_VALUE_OPTS = ['--token', '-t', '--scope', '-S', '--cwd', '-A', '--local-config', '-Q', '--global-config', '--team', '-T'];
// vercel verbs that take --prod and publish nothing (build prepares output locally; the deploy after it is held).
const VERCEL_LOCAL = new Set(['build', 'ls', 'list', 'inspect', 'logs', 'env', 'pull', 'dev']);
function vercelHeld(args) {
  if (VERCEL_LOCAL.has(positional(args, VERCEL_VALUE_OPTS)[0])) return false;
  if (args.some((a, i) => a === '--prod' || a === '--prod=true' || a === '--target=production' || (a === '--target' && args[i + 1] === 'production'))) return true;
  const pos = positional(args, VERCEL_VALUE_OPTS);
  return pos[0] === 'promote' || pos[0] === 'rollback' || (pos[0] === 'alias' && pos[1] === 'set');
}

const PUBLISH_VERBS = new Set(['publish', 'unpublish']);
// Options npm, yarn and pnpm take with a value before the verb, so the value is not read as the verb.
const PACKAGE_VALUE_OPTS = ['-w', '--workspace', '--filter', '-F', '-C', '--dir', '--prefix', '--registry', '--otp',
  '--tag', '--access', '--cwd', '--userconfig', '--cache', '--loglevel'];
/* Held when the verb is publish or unpublish (yarn 2+: yarn npm publish), not for --dry-run. */
function packageHeld(p, args) {
  if (args.includes('--dry-run')) return false;
  let pos = positional(args, PACKAGE_VALUE_OPTS);
  if (p === 'yarn' && pos[0] === 'workspace') pos = pos.slice(2);   // yarn workspace <name> <command>
  if (p === 'yarn' && pos[0] === 'npm') return PUBLISH_VERBS.has(pos[1]);
  return PUBLISH_VERBS.has(pos[0]);
}

/* On Windows, where a command moves to (a cd folder, git -C, or the starting folder), or null when it cannot be known.
   Under Git Bash (the Bash tool on Windows) /c/Users/x is drive C; Node reads it as \c\Users\x on some other drive,
   git then finds no checkout, and a push to main there went through unheld (kosmos#11627; found by Mona Lisa's
   reviewer on #11708). Any other leading / under Git Bash may be one of its mounts (/tmp, /usr) and is not guessed at.
   Under PowerShell a leading / or \ is the root of the current drive. C: or C:repo is that drive's current folder:
   known only when it is the drive we are on. A network share (\\server\share or //server/share) is used as it is.
   A leading / or \ with no drive is the root of the drive or share we are on. A folder named by a variable ($X,
   ${X}, $(...)), or ~user, is not guessed at; the starting folder is always taken as written. */
function windowsFolder(here, to, gitBash, home, literal) {
  const path = require('node:path').win32;
  if (!literal && /\$(?![\\/]|$)/.test(to)) return null;   // a variable ($X, $1, ${X}, $(...)); a $ before \ or / or at the end is part of a name (\\srv\c$)
  let t = to.replace(/^~(?=$|[\\/])/, () => home());   // a function, so a $ in the home path is not a pattern
  if (t.startsWith('~')) return null;
  if (/^[\\/]{2}/.test(t)) return /^[\\/]{2}[^\\/]+[\\/][^\\/]/.test(t) ? path.resolve(t) : null;   // a network share (\\server\share), in either shell; a server with no share is unknown
  if (gitBash && t.startsWith('/')) {
    const m = /^\/([a-zA-Z])(?=\/|$)(.*)$/.exec(t);
    if (!m) return null;
    t = m[1].toUpperCase() + ':' + (m[2] || '/');
  }
  const drive = /^([A-Za-z]):/.exec(t);
  const hereDrive = here ? /^([A-Za-z]):/.exec(here) : null;
  if (drive && !/^[A-Za-z]:[\\/]/.test(t)) {
    return hereDrive && hereDrive[1].toUpperCase() === drive[1].toUpperCase() ? path.resolve(here, t) : null;
  }
  if (drive) return path.resolve(t);
  if (path.isAbsolute(t)) return here ? path.resolve(here, t) : null;   // the root of the drive or the share we are on
  return here === null ? null : path.resolve(here, t);
}

/** The listed act a command does, or null. cwd: the agent's folder (for a bare git push; a `cd <dir>` earlier in the
 * same line moves it). deps.shell: 'powershell' for the PowerShell tool, otherwise the command is read as Bash.
 * Never throws. */
function heldBecause(command, cwd, deps = {}) {
  const d = { exec: deps.exec || execFileSync };
  const win = (deps.platform || process.platform) === 'win32';
  const gitBash = win && deps.shell !== 'powershell';
  const path = require('node:path').posix;
  const home = deps.homedir || require('node:os').homedir;
  try {
    let here = !cwd ? null : win ? windowsFolder(null, cwd, gitBash, home, true) : cwd;   // no folder given: a bare push is not judged
    for (const piece of pieces(command)) {
      const w = words(piece);
      if (!w.length) continue;
      const p = w[0];
      if (p === 'cd') {
        // ~ and a bare cd are the home folder; a folder named by a variable, or `cd -`, is unknown, and a bare push
        // from an unknown folder is not guessed at. On Windows windowsFolder decides what a $ is.
        const to = w.slice(1).find((a) => a === '-' || !a.startsWith('-'));   // cd -P dir: the folder is dir
        if (!to || to === '-' || (!win && to.includes('$'))) here = to ? null : (win ? windowsFolder(null, home(), gitBash, home, true) : home());
        else if (win) here = windowsFolder(here, to, gitBash, home);
        else if (here !== null || to.startsWith('/') || to.startsWith('~')) here = path.resolve(here || '/', to.replace(/^~(?=$|\/)/, home()));
      } else if (p === 'git') {
        const g = gitVerb(w);
        let dir = here;
        if (g.dir && win) dir = windowsFolder(here, g.dir, gitBash, home);
        else if (g.dir) {
          const gdir = g.dir.replace(/^~(?=$|\/)/, home());
          dir = gdir.startsWith('/') ? gdir : (here === null || gdir.includes('$') ? null : path.resolve(here, gdir));
        }
        if (g.verb === 'push' && pushIsHeld(g.rest, dir, d)) return 'a push to a default branch';
      } else if (p === 'gh') {
        const gp = positional(w.slice(1), ['-R', '--repo']);
        if (gp[0] === 'pr' && gp[1] === 'merge') return 'merging a pull request';
        if (gp[0] === 'release' && (gp[1] === 'create' || gp[1] === 'upload' || gp[1] === 'edit')) return 'publishing a release';
      } else if ((p === 'npm' || p === 'yarn' || p === 'pnpm') && packageHeld(p, w.slice(1))) {
        return 'publishing a package';
      } else if (p === 'vercel' && vercelHeld(w.slice(1))) {
        return 'deploying a site to production';
      } else if (MAIL.has(p) && !(MAIL_READERS.has(p) && (w.length === 1 || w.includes('-f')))) {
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
  const shell = input.tool_name === 'PowerShell' ? 'powershell' : 'bash';
  const what = heldBecause(command, typeof input.cwd === 'string' ? input.cwd : null, { ...(deps || {}), shell });
  if (!what) return null;
  // kosmos#11627 slice 2: a grant the person made in Kosmos for exactly this command lets it through, once.
  // A throw in either step counts as no grant and nothing noted: a held command always ends in the refusal.
  let allowed = false;
  try { allowed = Boolean(deps && typeof deps.allowOnce === 'function' && deps.allowOnce(command)); } catch { allowed = false; }
  if (allowed) return null;
  try { if (deps && typeof deps.onHeld === 'function') deps.onHeld(command); } catch { /* the board shows no Allow once */ }
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON } };
}

/* The agent this hook runs for, from the token Kosmos launched it with (engine/sendertoken.js), or null when that
   cannot be said for sure (no token, no match, or a key two agents share). Loaded only when a command is held. */
function ownAgent(env) {
  try {
    const r = require('./sendertoken').resolveName(env && env.KOSMOS_AGENT_TOKEN);
    // The name the token carries, or for an older token minted without one its key (the same store key the board files under).
    const who = r && r.ok && !r.twins ? (r.name || r.key) : null;
    return typeof who === 'string' && who ? who : null;
  } catch {
    return null;
  }
}

/** The hook's grant lookup and held note for this agent (engine/irreversiblehold-grants.js): `allowOnce` uses up the
    person's grant for exactly this command; `onHeld` records the command so the board can offer Allow once. */
function grantDepsFor(env) {
  let agent;
  const who = () => (agent === undefined ? (agent = ownAgent(env)) : agent);
  return {
    allowOnce: (command) => (who() ? require('./irreversiblehold-grants').take(who(), command) : false),
    onHeld: (command) => { if (who()) require('./irreversiblehold-grants').noteHeld(who(), command); },
  };
}

module.exports = { heldBecause, answer, grantDepsFor, REASON, SHELL_TOOLS };

if (require.main === module) {
  let s = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { s += c; });
  process.stdin.on('error', () => { process.exitCode = 0; });
  process.stdin.on('end', () => {
    try {
      const a = answer(JSON.parse(s), grantDepsFor(process.env));
      if (a) process.stdout.write(JSON.stringify(a));
    } catch { /* unreadable input: no answer */ }
    process.exitCode = 0;
  });
}
