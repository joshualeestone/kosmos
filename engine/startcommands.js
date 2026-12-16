'use strict';

/*
 * #5774 part 1: the scripts that Claude Code's start-time config RUNS, outside the sandbox, for a token-only agent.
 *
 * #5516 part 2 denies the config itself (settings, the global config, the server files, the config homes' code
 * folders). A command in that config can still name a script that sits anywhere else (a hook running
 * `bash ~/scripts/x.sh`, a status line, an auth helper, a server started as `node /path/server.js`), and that script runs
 * outside the sandbox each time the command does. If the agent's file tools can rewrite the script, the guard is open
 * through it. This module reads the commands Claude Code will run for the agent and names the script files they point
 * at, so the guard can deny them in both layers.
 *
 * What is read (Claude Code 2.1.296, read from its binary): every settings tier (each config home's settings files and
 * remote settings, the agent folder's and each folder above's .claude settings, the managed settings and their drop-in
 * folder, and on macOS the managed preferences, device-level and per-user), every server tier (each global config's own servers and its entries for the agent folder and the folders
 * above, the .mcp.json files, the managed server file), and each installed plugin's manifest and the hook, server,
 * language-server and monitor files it uses. Every config home is read, not only the agent's own: Kosmos can move an agent to
 * another account. A config file that exists but cannot be read is named, so the guard says it is not whole.
 *
 * What is a command: an object's `command`, and the helpers that run a script (apiKeyHelper, awsAuthRefresh,
 * awsCredentialExport, gcpAuthRefresh, otelHeadersHelper, proxyAuthHelper, headersHelper, and any later `...Helper`).
 * A server's command is a program started directly, with its args as literal words; any other command is a POSIX shell
 * line, split into words the way a shell would, enough to find paths (it is not a shell; the guard does not run on
 * Windows). The managed policyHelpers entries are read through their `command`; a script given inline in one is not
 * read. The settings `env` values are known variables when every tier that sets one agrees on it.
 *
 * Which words name a script. Where something RUNS: the program, every plain word after an interpreter (bash x.sh, deno run
 * x.ts, whether or not it exists yet, since the agent could create it), the script after a runner's flag (java -jar,
 * awk -f), input to a shell (bash < x.sh), a flag's path
 * value (--require=/x.js), a NAME=value before a program (BASH_ENV=/x.sh), the commands inside $(...), backticks, and
 * an interpreter's -c or -e, and a path inside a word (require('/x.js')). A program behind a wrapper (env, nohup,
 * timeout, if/then, { ... }) is the program. Anywhere else a path is an argument the program reads or writes, and it
 * counts only outside the agent folder: the agent's own files (jq . package.json) are its work, not code. An existing
 * FOLDER is never a script. A bare program is found on PATH, which #5516 part 1 covers. A word Kosmos cannot know is
 * named when it is where something runs, or an unquoted pattern in a path there (not the test command `[`), so the
 * guard says it is not whole.
 *
 * Not covered here (stated gaps, later parts of #5774): what a script or program runs or reads in turn (a script that
 * sources another, a program not in the folder-runner list reading the folder it runs in), the shell's own startup files,
 * environment settings that point a program at code, and hooks declared inside skills, agents and commands.
 */

const fs = require('fs');
const path = require('path');

/* #5516 part 2: the names Claude Code 2.1.296 gives its global config file, `.claude${suffix}.json` (the suffix comes
   from its OAuth environment; production's is empty). Read from the installed binary, so a new suffix in a later
   version is a gap until added here. One list, used here and by the guard (engine/setup-assistant.js). */
const CLAUDE_GLOBAL_CONFIG_SUFFIXES = ['', '-staging-oauth', '-local-oauth', '-custom-oauth'];
const runnerSay = (name, place) => `${name} run in ${place} (it runs code that folder supplies: its package.json, node_modules, Makefile, .git hooks, build or test config, which Kosmos cannot list); change the command to run a script by its full path`;
/* Where a command runs when a cd Kosmos cannot follow moved it. */
const UNKNOWN_RUN_CWD = '/\0unknown';
/* System folders macOS seals (SIP): nothing the agent runs can write there, so a path in them needs no deny rule. Not
   /usr/local, which is writable. */
const SEALED = /^\/(?:System|bin|sbin|usr\/(?:bin|sbin|lib|libexec|share))\//;
/* What $PATH reads as here: a marker, so `PATH="$HOME/bin:$PATH"` is read as one known folder and the rest. */
const PATH_MARK = '\u0000PATH';
// Review 9: processWrapper too (2.1.296's own list of command settings: a launcher prefix for background sessions).
const HELPER_KEYS = new Set(['apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh', 'otelHeadersHelper', 'proxyAuthHelper', 'headersHelper', 'processWrapper']);
/* The keys whose entries are servers, started directly rather than through a shell. */
const SERVER_KEYS = new Set(['mcpServers', 'lspServers', 'managedMcpServers']);
const OPERATORS = new Set([';', '&', '|', '(', ')', '<', '>', '\n']);
/* Programs whose first plain argument is a script they run. */
const INTERPRETER = /^(?:(?:ba|z|da|k|fi|c|tc)?sh|source|\.|node|nodejs|deno|bun|tsx|ts-node|ruby|perl|php|lua|Rscript|osascript|pwsh|python[0-9.]*)$/;
/* Runners whose script comes after a subcommand (deno run x.ts). */
const RUNNER_SUB = { deno: /^run$/, bun: /^(?:run|x)$/, uv: /^run$/, go: /^run$/ };
/* Review 8: a runner's word that is no file (bun start, bun test, deno task, uv run hook, uv sync) names a script or
   task in package.json, deno.json or pyproject.toml, which is the folder's own code. */
const PACKAGE_SCRIPT_RUNNER = /^(?:bun|deno|uv)$/;
/* Words before the real program: it is the next word that is not a flag, a NAME=value or (for timeout) a duration. */
const WRAPPER = /^(?:arch|env|exec|nohup|time|sudo|doas|g?timeout|nice|ionice|command|builtin|xargs|stdbuf|caffeinate|npx|pnpx|bunx|uvx|watch|parallel|setsid|chronic|flock|script|export|if|then|elif|else|while|until|do|!|\{)$/;
/* Review 6: a word with a script's file extension is code wherever it sits in the command, so an unlisted wrapper
   (some-runner hook.sh) cannot hide it. */
const SCRIPT_EXT = /\.(?:sh|bash|zsh|js|mjs|cjs|ts|mts|cts|py|rb|pl|php|lua|ps1|jar|awk|scpt|applescript|swift|kts)$/i;
/* Review 7: a runner's own change-folder flag, which moves where it runs (uv --directory /x run s.py, make -C /x). */
const CHDIR_FLAGS = { uv: /^--directory$/, make: /^-C$/, gmake: /^-C$/, npm: /^--prefix$/, pnpm: /^(?:-C|--dir)$/, yarn: /^--cwd$/, bun: /^--cwd$/, git: /^-C$/, go: /^-C$/ };
/* Review 6: programs that run code the folder they run in supplies (package.json scripts and node_modules, a Makefile,
   build scripts, test configs, git hooks). Run in the agent folder, that code is the agent's, so Kosmos names it. */
/* Review 17: and the formatters, linters and build tools that load config CODE from the folder (eslint.config.js,
   prettier.config.js, .envrc, Gemfile, Package.swift, mypy plugins...). The list is partial; see the plan's gaps. */
const FOLDER_RUNNER = /^(?:npm|pnpm|yarn|npx|pnpx|bunx|make|gmake|just|rake|cargo|mvn|gradle|git|pytest|tox|jest|vitest|eslint|prettier|stylelint|pre-commit|lint-staged|husky|direnv|bundle|rails|rspec|poetry|pdm|hatch|mypy|dotnet|tsc|swift|composer|phpunit|gulp|grunt|webpack|vite|next|nx|turbo|lerna)$/;
/* A wrapper's flags that take the next word as their value (sudo -u bob bash x.sh). */
const WRAPPER_VALUE_FLAGS = { sudo: /^-[ughpCDrtU]$/, doas: /^-[uC]$/, env: /^-[uCP]$/, timeout: /^-[sk]$/, gtimeout: /^-[sk]$/, nice: /^-n$/, ionice: /^-[cnp]$/, xargs: /^-[InPLdEs]$/, watch: /^-n$/, parallel: /^-[jS]$/, flock: /^-[wE]$/, exec: /^-a$/ };
/* A program's own flags that take the next word as a value, so it is not the script (review 4). */
const VALUE_FLAGS = {
  uv: /^(?:--with|--with-requirements|--python|-p|--from|--project|--env-file|--extra|--group|--index|--package)$/,
  deno: /^(?:--config|-c|--import-map|--env-file|--lock|--location|--cert)$/, bun: /^(?:--env-file|--config|-c)$/,
  // Review 19: a cluster ending in o takes the value too (bash -eo pipefail).
  bash: /^-[A-Za-z]*[oO]$/, sh: /^-[A-Za-z]*[oO]$/, zsh: /^-[A-Za-z]*[oO]$/, ruby: /^-[Ir]$/, perl: /^-[IM]$/, osascript: /^-l$/, tsx: /^--tsconfig$/,
  python: /^-[XWm]$/, python3: /^-[XWm]$/, node: /^(?:--env-file|--inspect-port|--title)$/,
};
/* Review 19: a program's table by its family too (python3.12 is python3's, zsh's and dash's are bash's). */
function valueFlags(prog) {
  return VALUE_FLAGS[prog] || (/^python[0-9.]*$/.test(prog) ? VALUE_FLAGS.python3 : /^(?:da|k|c|tc)?sh$/.test(prog) ? VALUE_FLAGS.bash : null);
}
/* python -m mod: a module, not a script file (a module in the agent folder is a stated gap). */
const MODULE_FLAG = /^python[0-9.]* -m$/;
/* A package name (npx @scope/pkg), not a path. */
const PACKAGE_NAME = /^@[\w.-]+\/[\w.-]+(?:@\S*)?$/;
/* An interpreter's flags after which the next word is a script given inline, by interpreter (review 3: bash -p is not). */
function inlineFlag(prog, word) {
  if (/^(?:(?:ba|z|da|k|fi|c|tc)?sh)$/.test(prog)) return /^-[A-Za-z]*c[A-Za-z]*$/.test(word);   // review 5: -ce too
  if (/^python[0-9.]*$/.test(prog)) return /^-[A-Za-z]*c$/.test(word);
  if (/^(?:node|nodejs|bun|deno)$/.test(prog)) return /^(?:-e|--eval|-p|--print)$/.test(word);
  if (/^(?:perl|ruby)$/.test(prog)) return /^-[A-Za-z]*[eE]$/.test(word);   // review 9: -pe, -ne, -lne
  if (/^(?:osascript|lua)$/.test(prog)) return word === '-e';
  if (prog === 'php') return word === '-r';
  if (prog === 'pwsh') return /^-(?:c|Command)$/i.test(word);
  return false;
}
/* Programs that run a script named after a flag (java -jar x.jar, awk -f x.awk), not given as their first argument. */
const SCRIPT_FLAG = { node: /^(?:-r|--require|--import|--loader|--experimental-loader)$/, bun: /^(?:-r|--preload)$/, java: /^(?:-jar|-cp|-classpath|--class-path)$/, awk: /^-f$/, gawk: /^-f$/, mawk: /^-f$/, sed: /^-f$/, gsed: /^-f$/, jq: /^(?:-f|--from-file)$/, make: /^-f$/, gmake: /^-f$/, gdb: /^-x$/, vim: /^-S$/, nvim: /^-S$/ };

/* Where Claude Code 2.1.296 reads managed settings, by platform (its own switch, read from the binary). */
function managedDir(platform = process.platform) {
  if (platform === 'darwin') return '/Library/Application Support/ClaudeCode';
  if (platform === 'win32') return 'C:\\Program Files\\ClaudeCode';
  return '/etc/claude-code';
}

/* { json } for a readable JSON file, { missing: true } when there is none, { error } when it is there and unreadable. */
function readJsonFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) return { missing: true };
    return { error: (e && e.code) || String(e) };
  }
  text = text.replace(/^\uFEFF/, '');
  if (!text.trim()) return { json: {} };   // review 4: an empty file holds nothing (Claude Code reads it as no settings)
  try { return { json: JSON.parse(text) }; } catch { /* once more: a file caught mid-write by its writer (review 10) */ }
  try { return { json: JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) }; } catch { return { error: 'not valid JSON' }; }
}

/* A property list as JSON (plutil), in the same shape as readJsonFile. */
function readPlistFile(file) {
  try { fs.statSync(file); } catch (e) { return e && (e.code === 'ENOENT' || e.code === 'ENOTDIR') ? { missing: true } : { error: (e && e.code) || String(e) }; }
  try {
    const out = require('child_process').execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    return { json: JSON.parse(out) };
  } catch { return { error: 'plutil could not convert it' }; }
}

/* #5870: the file reads, once per pass. The guard reads the same config homes, plugin records and plugin config files
   for every agent in a pass (route 5 widened the homes to other agents' job homes), and what is read for a home does
   not depend on the agent; only how its commands are interpreted does. So a pass's `cache` (the launchCache the guard
   refresh and the per-tick check already share) holds each file's read result, keyed by its path. A new pass is a new
   Map, so a change between passes is seen. What is cached is deep-frozen: a later reader that changed it would change
   it for every agent after, so that throws instead (strict mode). Where such a TypeError lands depends on where the
   write is: inside one config's commands (take, commandsIn) it names that config; anywhere else (installedPlugins,
   pluginConfigFiles, the loops here) it reaches the catch around this whole scan in setup-assistant.js, which loses
   EVERY script for that agent (the guard says it is not whole, with the error text). Look here first if either names
   a file that reads fine. */
// Review 3: iterative, not recursive. JSON.parse takes a file nested ~12,000 deep; a recursive freeze overflowed the
// stack there, outside every per-file try, and the agent's whole scan was lost (one file's gap became every script's).
function deepFreeze(x) {
  const stack = [x];
  while (stack.length) {
    const v = stack.pop();
    if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const c of Object.values(v)) stack.push(c); }
  }
  return x;
}
function cachedReaders(cache) {
  if (!(cache instanceof Map)) return { json: readJsonFile, plist: readPlistFile };
  const memo = (kind, fn) => (file) => {
    const key = `#5870 read ${kind} ${path.resolve(file)}`;
    if (cache.has(key)) return cache.get(key);
    const r = fn(file);
    // Review 1: a FAILED read (a torn write, EACCES, EMFILE) is not kept: the next agent reads again. Cached, one torn
    // read of a file Claude Code rewrites constantly (.claude.json) would make every agent in the pass not whole.
    if (r && r.error) return r;
    // Anything the freeze still cannot take (it should not happen) leaves this read fresh and uncached, never thrown.
    try { deepFreeze(r); } catch { return r; }
    cache.set(key, r);
    return r;
  };
  return { json: memo('json', readJsonFile), plist: memo('plist', readPlistFile) };
}

/* kosmos#8451: a known folder as a shell line holds it. On Windows Kosmos has C:\x, and its backslashes are lost when the
   word is read again (bash -c, a here-string, trap, eval) and hide it from every check for a slash; Git Bash holds
   /c/x. Forward slashes name the same file and survive both. A variable Git Bash does not convert does lose them there
   (C:Workada/x.sh): pathsOfWords reads such a line that way too (`more`). A network folder (\\server\share) as well. */
function shellValue(v) {
  return process.platform === 'win32' && typeof v === 'string' && /^(?:[A-Za-z]:[\\/]|\\\\[^\\])/.test(v) ? v.replace(/\\/g, '/').replace(/(?!^)\/{2,}/g, '/') : v;
}

/*
 * Split a command line into words, as a shell would, for finding paths. Quotes and backslashes are honoured; the
 * operators ; & | ( ) < > and newlines end a word. A variable is replaced when `vars` names it, otherwise the word is
 * marked dynamic. Each word records `head` (the first word of its simple command), `assign` (a NAME=value before it),
 * `written` (a redirection's target), `input` (a file given on standard input), `heredoc` (a here-document's delimiter
 * or a here-string), `globbed` (an unquoted * ? or [) and `subs` (the commands inside its $(...) and backticks).
 */
function shellWords(cmd, vars = {}) {
  const driveRoots = process.platform === 'win32' ? [...new Set(Object.values(vars).map((v) => /^([A-Za-z]):[\\/]+$/.exec(v)).filter(Boolean).map((m) => m[1]))] : [];
  const words = [];
  let cur = null;
  let head = true;
  let written = false;
  let input = false;
  let heredoc = false;
  let heredocMode = null;   // 'body' (<<), 'dash' (<<-) or 'string' (<<<)
  const bodies = [];        // here-document delimiters waiting for their body, which starts at the next newline
  const start = () => {
    if (cur) return;
    cur = { text: '', dynamic: false, quoted: false, globbed: false, assignable: false, head, written, input, heredoc, heredocMode, assign: false, subs: [] };
    written = false; input = false; heredoc = false; heredocMode = null;
  };
  const end = () => {
    if (!cur) return;
    /* kosmos#8451 review 3: a known folder that is a drive's root (H:\) with a path after it is H://x.sh, which reads as
       a web address. Only for such a folder: in /x://server/h, a PATH list, the // is a network folder's. */
    for (const d of driveRoots) cur.text = cur.text.replace(new RegExp(`(^-[A-Za-z]{1,2}?|^|[^A-Za-z0-9+./-])${d}:/{2,}`, 'gi'), `$1${d}:/`);
    // Review 5: an assignment is NAME= with the name unquoted; its value may be quoted (FOO="1" bash x.sh).
    const assign = cur.head && cur.assignable;
    if (assign) { cur.head = false; cur.assign = true; }
    words.push(cur);
    if (cur.heredoc && cur.heredocMode !== 'string') bodies.push(cur);
    if (cur.written || cur.input || cur.heredoc) cur.head = false;   // review 13: < state.json jq: the program comes after
    if (!assign && !cur.written && !cur.input && !cur.heredoc) head = false;
    cur = null;
  };
  const known = (name) => Object.prototype.hasOwnProperty.call(vars, name);
  const readVar = (i) => {
    // At cmd[i] === '$'. Returns [replacement or null, next index, inner command or null].
    const c = cmd[i + 1];
    if (c === '{') {
      const close = cmd.indexOf('}', i + 2);
      if (close < 0) return [null, cmd.length, null];
      const inner = cmd.slice(i + 2, close);
      const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(inner);
      // ${VAR} and, review 5, ${VAR:-default} / ${VAR-default}: the value when Kosmos knows it (set, so no default).
      const plain = name && (name[0] === inner || /^:?-/.test(inner.slice(name[0].length)));
      return [plain && known(name[0]) ? shellValue(vars[name[0]]) : null, close + 1, null];
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(cmd.slice(i + 1));
    if (name) return [known(name[0]) ? shellValue(vars[name[0]]) : null, i + 1 + name[0].length, null];
    if (c === '(') {   // $( ... ): to its matching close, so it stays inside this word; its command is read too
      let depth = 0;
      for (let j = i + 1; j < cmd.length; j++) {
        if (cmd[j] === '(') depth++;
        else if (cmd[j] === ')' && --depth === 0) return [null, j + 1, cmd.slice(i + 2, j)];
      }
      return [null, cmd.length, cmd.slice(i + 2)];
    }
    return [null, i + 2, null];   // $1 $? and the like
  };
  const dollar = (i) => {
    const [v, n, sub] = readVar(i);
    if (v === null) cur.dynamic = true; else cur.text += v;
    if (sub !== null) cur.subs.push(sub);
    return n;
  };
  const tick = (i) => {
    const close = cmd.indexOf('`', i + 1);
    cur.dynamic = true;
    cur.subs.push(cmd.slice(i + 1, close < 0 ? cmd.length : close));
    return close < 0 ? cmd.length : close + 1;
  };
  let i = 0;
  let quote = null;
  while (i < cmd.length) {
    const c = cmd[i];
    if (quote === "'") {
      if (c === "'") quote = null; else cur.text += c;
      i++; continue;
    }
    if (quote === '"') {
      if (c === '"') { quote = null; i++; continue; }
      if (c === '\\' && i + 1 < cmd.length && '"\\$`'.includes(cmd[i + 1])) { cur.text += cmd[i + 1]; i += 2; continue; }
      if (c === '\\' && cmd[i + 1] === '\n') { i += 2; continue; }
      if (c === '$') { i = dollar(i); continue; }
      if (c === '`') { i = tick(i); continue; }
      cur.text += c; i++; continue;
    }
    if (c === '\\' && cmd[i + 1] === '\n') { i += 2; continue; }   // a line continuation is deleted (ba\<newline>sh is bash)
    if (c === "'" || c === '"') { start(); cur.quoted = true; quote = c; i++; continue; }
    if (c === '\\' && i + 1 < cmd.length) { start(); cur.text += cmd[i + 1]; i += 2; continue; }
    if (c === ' ' || c === '\t') { end(); i++; continue; }
    if (OPERATORS.has(c)) {
      if ((c === '>' || c === '<') && cur && !cur.quoted && !cur.dynamic && /^[0-9]+$/.test(cur.text)) cur = null;   // 2>: a descriptor, not a word
      end();
      const prevC = cmd[i - 1] || '';
      const nextC = cmd[i + 1] || '';
      if (c === '>') { written = true; input = false; }
      else if (c === '<' && nextC === '<') {   // <<EOF, <<-EOF, <<<word: the next word is not a file
        i += 2;
        heredocMode = cmd[i] === '<' ? 'string' : cmd[i] === '-' ? 'dash' : 'body';
        if (cmd[i] === '<' || cmd[i] === '-') i++;
        heredoc = true;
        continue;
      } else if (c === '<') { input = true; written = false; }
      // >&file writes it; 2>&1 and <&0 name a descriptor, not a file (review 18): either way the word after is no script.
      else if (c === '&' && (prevC === '>' || prevC === '<')) { written = true; input = false; }
      else if (c === '&' && nextC === '>') { /* &> and &>>: the redirection follows */ }
      else if (c === '|' && prevC === '>') written = true;   // >| writes, ignoring noclobber
      else {
        written = false; input = false; head = true;
        // Review 23: a subshell's bounds and a lone & (a background command) are kept as markers, so a cd inside them is undone.
        if (c === '(' || c === ')' || (c === '&' && prevC !== '&' && nextC !== '&')) words.push({ marker: c, text: '', subs: [] });
        /* Review 25: which separator ends a command, so a cd anchors only when the next command runs only if it worked
           (&&), and a pipeline stage's cd (its own subshell) moves nothing. */
        else if (c === '&' && nextC === '&') words.push({ marker: '&&', text: '', subs: [] });
        else if (c === '|' && nextC === '|') words.push({ marker: '||', text: '', subs: [] });
        else if (c === '|' && prevC !== '|') words.push({ marker: '|', text: '', subs: [] });
        else if (c === ';' || c === '\n') words.push({ marker: ';', text: '', subs: [] });
      }
      if (c === '\n' && bodies.length) {
        // Review 6: a here-document's body runs to its delimiter line; it is the delimiter word's body, not commands.
        let j = i + 1;
        for (const w of bodies) {
          const lines = [];
          while (j < cmd.length) {
            let nl = cmd.indexOf('\n', j);
            if (nl < 0) nl = cmd.length;
            const line = cmd.slice(j, nl);
            j = nl + 1;
            if ((w.heredocMode === 'dash' ? line.replace(/^\t+/, '') : line) === w.text) break;
            lines.push(line);
          }
          w.body = lines.join('\n');
        }
        bodies.length = 0;
        i = j;
        continue;
      }
      i++; continue;
    }
    if (c === '#' && !cur) {   // review 6: a comment runs to the end of the line (an apostrophe in it opens no quote)
      const nl = cmd.indexOf('\n', i);
      i = nl < 0 ? cmd.length : nl;
      continue;
    }
    // Review 9: $'...' (ANSI-C, backslash escapes) and $"..." (a double-quoted string) are quotes, not variables.
    if (c === '$' && cmd[i + 1] === "'") {
      start(); cur.quoted = true;
      let j = i + 2;
      while (j < cmd.length && cmd[j] !== "'") { if (cmd[j] === '\\' && j + 1 < cmd.length) { cur.text += cmd[j + 1]; j += 2; } else { cur.text += cmd[j]; j++; } }
      if (j >= cmd.length) quote = "'";   // never closed
      i = j + 1; continue;
    }
    if (c === '$' && cmd[i + 1] === '"') { start(); cur.quoted = true; quote = '"'; i += 2; continue; }
    start();
    if (c === '$') { i = dollar(i); continue; }
    if (c === '`') { i = tick(i); continue; }
    // ~ at a word's start, and (review 8) after the = or a : of an assignment (PATH=~/bin:~/x), is the home.
    if (c === '~' && (cur.text === '' || (cur.assignable && /[=:]$/.test(cur.text))) && !cur.quoted && (i + 1 === cmd.length || /[/:]/.test(cmd[i + 1])) && vars.HOME) { cur.text += shellValue(vars.HOME); i++; continue; }
    if (c === '*' || c === '?' || c === '[') cur.globbed = true;
    if (c === '=' && !cur.quoted && !cur.assignable && /^[A-Za-z_][A-Za-z0-9_]*$/.test(cur.text)) cur.assignable = true;
    cur.text += c; i++;
  }
  end();
  if (quote) words.unterminated = true;   // review 6: where the command ends is unknown
  return words;
}

/* kosmos#8451 item 3: where Git Bash puts a POSIX absolute path, on Windows (hook lines run in Git Bash there). Measured
   with cygpath -w on the Windows box (Git for Windows, 12-05): / is Git's install folder (C:\Program Files\Git), so /opt,
   /etc, /home and /mingw64 are under it; /bin is its usr\bin; /tmp is the user's Temp folder (the usertemp mount: TMP,
   else TEMP, else USERPROFILE itself, in that order, measured with a fresh mount table; review 7, a STATED LIMIT: the
   mount is set by whichever Git Bash process of that install started first and is still running, so a /tmp path is
   named from the TMP values Kosmos knows (the board's and every settings tier's), not one another process started
   with); /c/x is C:\x;
   `..` is resolved first (/tmp/../opt/x is <git>\opt\x). Before this, /opt/x.sh was resolved against whatever drive the
   board ran on, a file bash never runs.
   Git's folder is found in Claude Code's own order (read from its binary, review 1): CLAUDE_CODE_GIT_BASH_PATH when it is
   an absolute path to bash.exe, sh.exe, bash or sh that exists (<git>\bin or <git>\usr\bin); else C:\Program Files\Git,
   then C:\Program Files (x86)\Git, when bin\bash.exe is there; else the first git on PATH (<git>\cmd; which programs count
   is gitBashRoots's), whose <git>\bin\bash.exe exists. Claude Code applies its settings env before it looks, so a value
   the settings env gives (`vars`) is used too, and the folders BOTH ways find are named (a deny guard: one too many is
   harmless). Returns the Windows paths, or null when no Git folder can be found or the two PATH rules disagree in any
   env (the caller reports the word, fail closed). Off Windows, or for a path that is not POSIX-rooted, the path as
   before. `env`, `vars` and `exists` are seams.
   Which programs on PATH count (kosmos#8451): not verified. The binary holds "only git.exe counts" and, read for
   #10023 below, a finder taking git.com, .exe, .bat or .cmd; which one the Git Bash lookup uses is not known, so
   gitBashRoots names the folder each rule finds (`programs` here). Not read: a lookup in the start folder first.
   Stated limit (review 4, carried on #8451): `..` from a drive root steps into Git's folder in Git Bash
   (cd C:/ && cd .. is /), which is followed only after a POSIX cd; it matters only where Git is installed per user,
   inside a folder the agent can write (a Program Files Git is not writable by it). */
const BASH_NAMES = /^(?:bash|sh)(?:\.exe)?$/i;
function gitBashRoot(env = process.env, exists = fs.existsSync, programs = ['git.exe']) {
  const w = path.win32;
  const bash = envGet(env, 'CLAUDE_CODE_GIT_BASH_PATH');
  if (bash && w.isAbsolute(bash) && BASH_NAMES.test(w.basename(bash)) && exists(bash)) {
    const dir = w.dirname(w.normalize(bash));
    return /[\\/]usr[\\/]bin$/i.test(dir) ? w.dirname(w.dirname(dir)) : w.dirname(dir);
  }
  for (const root of ['C:\\Program Files\\Git', 'C:\\Program Files (x86)\\Git']) {
    if (exists(w.join(root, 'bin', 'bash.exe'))) return root;
  }
  for (const dir of String(envGet(env, 'PATH') || '').split(';')) {
    const d = dir.trim().replace(/[\\/]+$/, '');
    if (!d || !programs.some((n) => exists(w.join(d, n)))) continue;
    const root = w.dirname(w.normalize(d));   // <git>\cmd\git.exe: <git>\cmd\..\..\bin\bash.exe is <git>\bin\bash.exe
    return exists(w.join(root, 'bin', 'bash.exe')) ? root : null;   // Claude Code takes the FIRST one only
  }
  return null;
}
/* The Git folders both rules find: git.exe only, and any of git.com, git.exe, git.bat or git.cmd (see above). Empty when
   neither finds one (no Git Bash in this env); null when only one does: what Claude Code runs then is not known, so the
   caller reports the word rather than naming a folder (reviews 5 and 7). */
const GIT_PROGRAMS_ANY = ['git.com', 'git.exe', 'git.bat', 'git.cmd'];
function gitBashRoots(env = process.env, exists = fs.existsSync) {
  const roots = [gitBashRoot(env, exists), gitBashRoot(env, exists, GIT_PROGRAMS_ANY)];
  if (roots[0] === null && roots[1] === null) return [];
  if (roots.includes(null)) return null;
  return roots[0] === roots[1] ? [roots[0]] : roots;
}
/* kosmos#10020: can the guard protect the bash a CLAUDE_CODE_GIT_BASH_PATH value names, on Windows? A bash install runs
   far more than its own file at every hook and every start, all from inside its own folder (measured on the Windows box,
   review 1): Git's bin\bash.exe launcher starts usr\bin\bash.exe, which loads msys-2.0.dll beside it and even a Windows
   DLL that is not a KnownDLL (CRYPTBASE.DLL) from that folder first; the login shell Claude Code runs at each start reads
   <root>\etc\profile, etc\profile.d\*.sh and etc\bash.bashrc; the launcher puts <root>\mingw64\bin and usr\bin first on
   PATH; Cygwin loads cyg*.dll from its own bin. None of that can be named file by file. So an install the agent cannot
   write (under the system drive's Program Files or Program Files (x86), where a standard non-admin account cannot write)
   needs no names, and any other is reported as one the guard cannot cover: the caller says it is not whole (fail closed).
   Returns null when protected (or a relative value, which Claude Code ignores), else the sentence's folder. `env` and
   `real` are seams. */
/* Review 2: protected only when the path AS WRITTEN and the path it resolves to are both under a protected folder (a
   junction in a writable folder that points into Program Files can be swapped for a real folder); nothing under Windows
   counts (Windows\tracing and Windows\Tasks are user-writable, measured with icacls); the value needs a
   drive letter (a driveless \Program Files\... is read on whatever drive the agent's Claude Code runs on); a protected
   folder that is a whole drive (a ProgramFiles of C:\) counts as none; and only a value Claude Code would use (bash.exe,
   sh.exe, bash or sh by name) is judged. */
const BASH_FILE = /^(?:bash|sh)(?:\.exe)?$/i;
/* kosmos#10020 review 4/5: CLAUDE_CODE_GIT_BASH_PATH as a scheduled-task agent gets it, read at each scan (a cached logon
   environment is cold most of the time). On Windows a scan runs at board start and when an agent is made, so a value an
   agent sets in between is seen at the next of those (review 6: the Windows guard already names the agent's shell as not
   sandboxed, so this is no new gap). Under Constrained Language Mode the read fails and is reported (fail closed, as
   childenv.js's read does there). The values read: the registry's system value
   (Session Manager\Environment), user value (HKCU\Environment) and per-logon values (HKCU\Volatile Environment and its
   session subkeys, the last and winning layer), each RAW (not expanded). Read through PowerShell as UTF-8 JSON, as
   childenv.js reads the person's environment, because reg.exe prints in the console code page (a non-ASCII path comes
   back garbled, measured). The same read gives the Program Files folders from Windows' known folders, which come from
   the machine's own settings, never a variable the person (or an agent) can set. Returns { values, programFiles, failed };
   a read that fails sets `failed`, and the caller reports it (fail closed). A seam: setGitBashRegistryReaderForTests. */
const GIT_BASH_REG_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  "$name = 'CLAUDE_CODE_GIT_BASH_PATH'",
  'function vals($k) {',
  '  $out = @()',
  '  $key = Get-Item -LiteralPath $k -ErrorAction SilentlyContinue',
  '  if ($null -eq $key) { return ,$out }',
  '  foreach ($n in $key.GetValueNames()) { if ($n -ieq $name) { $out += [string]$key.GetValue($n, $null, \'DoNotExpandEnvironmentNames\') } }',
  '  return ,$out',
  '}',
  '$v = @()',
  "$v += vals 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'",
  "$v += vals 'HKCU:\\Environment'",
  "$v += vals 'HKCU:\\Volatile Environment'",
  "foreach ($s in @(Get-ChildItem -LiteralPath 'HKCU:\\Volatile Environment' -ErrorAction SilentlyContinue)) { $v += vals $s.PSPath }",
  "$pf = @([Environment]::GetFolderPath('ProgramFiles'), [Environment]::GetFolderPath('ProgramFilesX86'))",
  "[pscustomobject]@{ v = @($v); pf = @($pf) } | ConvertTo-Json -Compress",
].join('\n');
let gitBashRegistryReader = null;
function setGitBashRegistryReaderForTests(fn) { gitBashRegistryReader = typeof fn === 'function' ? fn : null; }
function gitBashRegistryValues() {
  if (gitBashRegistryReader) return gitBashRegistryReader();
  const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);   // ConvertTo-Json gives one item as itself
  try {
    const ps = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const txt = require('child_process').execFileSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-EncodedCommand', Buffer.from(GIT_BASH_REG_SCRIPT, 'utf16le').toString('base64')],
    { encoding: 'utf8', timeout: 20000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const j = JSON.parse(String(txt).trim());
    const values = list(j && j.v).filter((x) => typeof x === 'string');
    const programFiles = list(j && j.pf).filter((x) => typeof x === 'string' && /^[A-Za-z]:\\/.test(x));
    return { values, programFiles, failed: false };
  } catch { return { values: [], programFiles: [], failed: true }; }
}
function gitBashUnprotected(v, env = process.env, real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } }, programFiles = null) {
  const w = path.win32;
  if (typeof v !== 'string' || !v || !BASH_FILE.test(w.basename(v.replace(/[\\/]+$/, '')))) return null;   // Claude Code ignores it
  if (!/^[A-Za-z]:[\\/]/.test(v) && !/^(?:\\\\|\/\/)/.test(v)) return v.startsWith('\\') || v.startsWith('/') ? w.dirname(w.dirname(v)) : null;
  const dir = w.dirname(w.normalize(v));
  // <root>\usr\bin\bash.exe or <root>\bin\bash.exe is an install's root; a bash elsewhere (System32's) is its own folder.
  const root = /[\\/]usr[\\/]bin$/i.test(dir) ? w.dirname(w.dirname(dir)) : /[\\/]bin$/i.test(dir) ? w.dirname(dir) : dir;
  const clean = (p) => w.normalize(p).replace(/[\\/]+$/, '').toLowerCase();
  /* Review 3: only the Program Files folders. System32 and SysWOW64 have user-writable subfolders (Tasks, spool\drivers
     \color, measured with icacls), and System32\bash.exe is WSL's, whose start files the person can edit; both are
     reported. Review 4: only <SystemDrive>\Program Files and <SystemDrive>\Program Files (x86), never an env
     ProgramFiles value (C:\Users\x\Program Files and a user-made D:\Program Files are named the same and are writable). A
     Git in another drive's Program Files is reported (fail closed). */
  /* Review 5: the Program Files folders Windows' known folders name (the machine's own settings, read by
     gitBashRegistryValues), when the caller has them; a SystemDrive variable the person can override is only the
     fallback. Either way, only a folder named Program Files or Program Files (x86). */
  const sd = /^[A-Za-z]:$/.test(String(envGet(env, 'SystemDrive') || '')) ? envGet(env, 'SystemDrive') : 'C:';
  const known = Array.isArray(programFiles) && programFiles.length ? programFiles : [sd + '\\Program Files', sd + '\\Program Files (x86)'];
  const safe = known.filter((s) => typeof s === 'string' && /^[A-Za-z]:\\/.test(s) && /^program files(?: \(x86\))?$/i.test(w.basename(s.replace(/[\\/]+$/, ''))))
    .flatMap((s) => [clean(s), clean(real(w.normalize(s)))]);
  const under = (p) => safe.some((s) => p === s || p.startsWith(s + '\\'));
  return under(clean(root)) && under(clean(real(w.normalize(root)))) ? null : root;
}

const GIT_BASH_ENV_KEYS = ['CLAUDE_CODE_GIT_BASH_PATH', 'TMP', 'TEMP', 'PATH', 'Path'];
const MAX_POSIX_CWDS = 16;   // review 3: the POSIX folders one line may cd through before Kosmos stops following them
/* Review 3: Windows environment names are case-blind (Path and PATH are one variable), and Claude Code applies its
   settings env that way. So a read finds a key in any case, and a layer replaces every spelling of a key it sets. */
function envGet(e, k) {
  if (e[k] !== undefined) return e[k];
  const lk = k.toLowerCase();
  for (const key of Object.keys(e)) if (key.toLowerCase() === lk) return e[key];
  return undefined;
}
function envLayer(base, over) {
  const out = { ...base };
  for (const k of Object.keys(over)) {
    for (const key of Object.keys(out)) if (key.toLowerCase() === k.toLowerCase()) delete out[key];
    out[k] = over[k];
  }
  return out;
}
/* Review 2: the key under which startCommandScripts hands every settings tier's values for those keys to the parser. A
   NUL can never be a shell variable's name, so no $NAME in a line can read or set it. */
const GIT_BASH_TIERS = '\0gitBashTiers';
function gitBashPaths(p, { platform = process.platform, env = process.env, exists = fs.existsSync, vars = null } = {}) {
  if (platform !== 'win32' || !/^\/(?!\/)/.test(p)) return [path.normalize(p)];
  const w = path.win32;
  const q = path.posix.normalize(p);   // review 1: `..` first, as cygpath resolves it
  const drive = /^\/([A-Za-z])(?:\/(.*))?$/.exec(q);
  if (drive) return [w.normalize(drive[1].toUpperCase() + ':\\' + (drive[2] || ''))];
  // The settings env's own values (Claude Code applies them before running a hook), and the board's. Review 2: every
  // value ANY settings tier gives each key (GIT_BASH_TIERS, set by startCommandScripts), not only one they agree on, and
  // the settings PATH itself (vars.PATH is the PATH marker): naming a folder too many is harmless, missing one is a hole.
  const given = {};
  for (const k of Object.keys(vars || {})) if (GIT_BASH_ENV_KEYS.some((g) => g.toLowerCase() === k.toLowerCase()) && typeof vars[k] === 'string' && vars[k] && !vars[k].includes(PATH_MARK)) given[k] = vars[k];
  const envs = [env];
  if (Object.keys(given).length) envs.unshift(envLayer(env, given));
  for (const o of (vars && Array.isArray(vars[GIT_BASH_TIERS]) ? vars[GIT_BASH_TIERS] : [])) envs.push(envLayer(env, o));
  const out = [];
  const add = (x) => { const n = w.normalize(x); if (!out.includes(n)) out.push(n); };
  const tmp = /^\/tmp(?:\/(.*))?$/i.exec(q);   // review 5: the /tmp mount is posix=0, so /TMP is it too (measured); / itself is case-sensitive
  if (tmp) {
    for (const e of envs) {
      // Review 2, measured with a fresh mount table: neither set, /tmp is the profile folder itself (GetTempPath's order).
      // While another process of the same Git is running, /tmp is that process's mount, so the board's env counts too.
      const temp = envGet(e, 'TMP') || envGet(e, 'TEMP') || envGet(e, 'USERPROFILE') || require('os').homedir();
      add(w.join(temp, tmp[1] || ''));
    }
    return out;
  }
  const bin = /^\/bin(?:\/(.*))?$/.exec(q);
  for (const e of envs) {
    const roots = gitBashRoots(e, exists);
    if (roots === null) return null;
    for (const root of roots) add(bin ? w.join(root, 'usr', 'bin', bin[1] || '') : w.join(root, q.slice(1)));
  }
  return out.length ? out : null;
}

/* An absolute path inside a word that is not itself a path (require('/x.js'), --config=/x). */
const INNER_ABS = process.platform === 'win32'   // kosmos#8451: with its drive, or it would be read on the agent folder's
  ? /(?:^|[^A-Za-z0-9_.~/$-])((?:[A-Za-z]:)?\/[^\s'"`()<>;|&,/][^\s'"`()<>;|&,]*)/g
  : /(?:^|[^A-Za-z0-9_.~/$-])(\/[^\s'"`()<>;|&,/][^\s'"`()<>;|&,]*)/g;   // review 21: jq's // is no path
// A short flag's letters with a path glued on (-r/h/pre.rb); on Windows the path may start with its drive (-rC:/h/pre.rb).
const GLUED = process.platform === 'win32' ? /^-[A-Za-z]{1,2}?(?=\/|~\/|\.{1,2}\/|[A-Za-z]:\/)/ : /^-[A-Za-z]{1,2}(?=\/|~\/|\.{1,2}\/)/;

/* kosmos#8451: the folders a PATH= value may put in front, for a guard that denies writes to what the next start runs:
   naming a folder too many is harmless, missing one is a hole. A hook line runs in a POSIX shell on every platform (on
   Windows, Claude Code runs hooks in Git Bash, measured: BASH_VERSION set, SHELL /bin/bash.exe, PATH ':'-separated in
   /c/ form), so ':' is the separator, never path.delimiter. Measured in Git Bash on Windows:
   - a drive path in the value (C:/x, "C:\x", or a variable holding one, such as CLAUDE_PROJECT_DIR) is split on its
     colon by bash too: it searches a folder named C where the command runs, then /x. So every plain piece is kept;
   - Git Bash converts the variables GIT_BASH_CONVERTS names to /c/... form when a Windows process starts it (measured:
     set to D:\..., bash printed /d/... for those, while USERPROFILE, APPDATA, CLAUDE_PROJECT_DIR and others stayed
     D:\...). So ~ and
     those variables are /c/ folders to bash wherever they sit in the value (x$HOME/bin is the folder x/c/H/bin where
     the command runs). Kosmos has already expanded them to their Windows values by now and cannot tell them from a
     variable or literal with the same text (CLAUDE_PROJECT_DIR under the home holds the home's text too, and is NOT
     converted). So each occurrence of those values may be either form to bash, and the value is split once for every
     choice of rewritten occurrences, naming the folders of all of them. Any occurrence, not only a whole folder name:
     bash holds ${HOME}.local/bin as /c/H.local/bin, and rewriting C:\Homer as /c/Homer names the same folder, so a
     match that is not the variable costs only a duplicate name. Past MAX_CONVERTED occurrences the choices are too
     many to list, and `unsure` is set so the caller reports the PATH as unreadable (fail closed);
   - a one-letter first folder is that drive (cygpath -w: /c/x is C:\x, /x is X:\, the drive's root).
   Off Windows the value splits on every ':' exactly as before. `converted` is the Windows values of those variables
   that Kosmos knows: a $TMP with no value in the settings env is not expanded at all, and the PATH arm already reports
   a value it cannot expand as made when the command runs. Returns the pieces; `.unsure` is true past the cap. */
/* #8908 review 8 (re-measured 12-05 for #8451, each set to D:\foo\bar and printed by Git Bash): LD_LIBRARY_PATH,
   ORIGINAL_PATH and SHELL are converted too (to /d/foo/bar); PKG_CONFIG_PATH, MANPATH, USERPROFILE, APPDATA and
   CLAUDE_PROJECT_DIR are not. LD_LIBRARY_PATH and ORIGINAL_PATH are converted as lists (';' becomes ':'), so each of
   their ';'-separated folders is a converted value of its own (splitPathValue splits them). Pinned whole by
   startcommands.gitbash-8451.test.js, so the next Git for Windows that changes the set shows up as a red test. */
const GIT_BASH_CONVERTS = ['HOME', 'TMP', 'TEMP', 'TMPDIR', 'LD_LIBRARY_PATH', 'ORIGINAL_PATH', 'SHELL'];
const MAX_CONVERTED = 8;   // 2^8 splits of one value at most
function splitPathValue(value, win, converted = []) {
  if (!win) return value.split(':');
  // Git Bash /c/x -> C:/x, and a bare /d -> D:/ (the drive's root; a bare D: would be the current folder on D:).
  const drive = (p) => p.replace(/^\/([A-Za-z])(?:\/|$)/, (m, d) => d.toUpperCase() + ':/');
  const out = value.split(':').map(drive);
  // Longest first, so at any spot a TMP inside the home is matched as itself, not as the home with a tail.
  // A list variable (LD_LIBRARY_PATH, ORIGINAL_PATH) holds several folders, each converted on its own.
  const dirs = [...new Set([].concat(converted).flatMap((d) => String(d || '').split(';')).filter((d) => /^[A-Za-z]:[\\/]/.test(d)).map((d) => d.replace(/[\\/]+$/, '')))]
    .sort((a, b) => b.length - a.length);
  if (!dirs.length) return out;
  // Either slash in the value matches either slash in the variable's value (C:\H and C:/H are one folder).
  const pattern = (d) => '(' + d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\\|\//g, '[\\\\/]') + ')';
  // C:\H -> /c/H, as Git Bash gives it; a bare drive root (D:\, stripped to D:) -> /d/, so drive() reads it as D:/.
  const asBash = (d) => '/' + d[0].toLowerCase() + (d.length === 2 ? '/' : d.slice(2).replace(/\\/g, '/'));
  const hits = [...value.matchAll(new RegExp(dirs.map(pattern).join('|'), 'gi'))]
    .map((m) => ({ at: m.index, len: m[0].length, to: asBash(dirs[m.slice(1).findIndex((g) => g !== undefined)]) }));
  if (hits.length > MAX_CONVERTED) { out.unsure = true; return out; }
  for (let mask = 1; mask < 2 ** hits.length; mask++) {   // mask 0 is the plain split, already in out
    let form = '';
    let from = 0;
    hits.forEach((h, i) => { form += value.slice(from, h.at) + (mask & (1 << i) ? h.to : value.slice(h.at, h.at + h.len)); from = h.at + h.len; });
    form += value.slice(from);
    for (const p of form.split(':').map(drive)) if (!out.includes(p)) out.push(p);
  }
  return out;
}

/*
 * The file paths a list of words names. `cwd` is where the command runs (the agent folder); `vars` are the variables
 * Kosmos knows. Returns { paths, unsafe }: candidate script paths (folders are filtered by startCommandScripts) and the
 * words whose value cannot be known.
 */
function pathsOfWords(words, cwd, vars = {}, depth = 0, cwdsIn = null, anchoredIn = true, deferRunners = false, pathDirsIn = null, whereIn = null) {
  const paths = [];
  const runPaths = [];   // the subset named where something runs
  const runners = [];    // folder runners: { name, where, place }
  const unsafe = [];
  /* kosmos#8451 item 3: an absolute path as Git Bash reads it on Windows (gitBashPaths), or as before; a POSIX path
     whose Git folder cannot be found is reported, never guessed. macOS's sealed system folders are sealed only there:
     on Windows /bin and /usr/bin are Git's own, which a per-user Git install leaves writable. */
  /* Review 3: Git Bash's form AND the drive-relative one (main's), always. A program Claude Code starts without Git
     Bash (an MCP server, an exec-form hook) or a line with MSYS_NO_PATHCONV=1 / MSYS2_ARG_CONV_EXCL gets /opt/x.js as
     written and reads it on its own drive (C:\opt\x.js, measured), and one name too many is harmless. A POSIX path whose
     Git folder cannot be found is still reported: what bash runs there is unknown. */
  /* Review 5: the drive-relative form with its drive: a program started without Git Bash reads /opt/x.js on the drive of
     the folder it runs in (C:\opt\x.js), and a rule for a driveless \opt\x.js covers nothing. So /opt/x.js resolved
     against each folder this line may be in (their drives; off Windows that is /opt/x.js itself, as before). */
  const driveForms = (p) => {
    const out = [];
    const roots = new Set();
    for (const d of (cwds.length ? cwds : [cwd])) if (typeof d === 'string' && !d.includes('\0') && path.isAbsolute(d)) roots.add(path.parse(d).root);
    for (const root of roots) { const r = path.resolve(root, p); if (!out.includes(r)) out.push(r); }
    return out.length ? out : [path.normalize(p)];
  };
  const absOf = (p) => {
    const out = driveForms(p);
    const r = gitBashPaths(p, { vars });
    if (r) { for (const a of r) if (!out.includes(a)) out.push(a); }
    else unsafe.push(`a path in Git Bash's own folders (${p}), and Kosmos could not find where Git is installed`);
    return out;
  };
  /* Review 1: code a Windows program reads (node -e, python -c, a heredoc given to one) is not read through Git Bash's
     mounts: node resolves /opt/x.js against its own drive (C:\opt\x.js, measured). So the drive-relative form, as
     before, and Git Bash's form too (one too many names is harmless; a Windows path is unchanged by either). */
  const codeAbsOf = (p) => { const out = driveForms(p); for (const a of (gitBashPaths(p, { vars }) || [])) if (!out.includes(a)) out.push(a); return out; };
  const posixHere = (p) => process.platform === 'win32' && /^\/(?!\/)/.test(p);
  const sealedHere = (p) => process.platform !== 'win32' && SEALED.test(p);
  /* Review 4: the folders this line may be in. `cd` (pushd) moves it, and a relative path is read from every folder
     seen so far (a subshell's cd is not undone, so this over-counts rather than misses); a cd Kosmos cannot follow
     makes a relative script unknowable. */
  const cwds = cwdsIn ? [...cwdsIn] : [cwd];
  // Review 25: a nested line (bash -c, $(...)) starts where its command runs, known or not, never at the list's tail.
  let cwdUnknown = !!(whereIn && whereIn.cwdUnknown);
  /* Review 11: a hook or status line runs in the session's CURRENT folder (2.1.296 passes the session's cwd), which the
     agent moves with cd into any folder inside its own. So until the line cd's somewhere absolute, a relative script
     could be one the agent made in any subfolder: it is named. A server runs in the project folder (anchored). */
  let anchored = anchoredIn;
  let lastCwd = whereIn && whereIn.lastCwd ? whereIn.lastCwd : cwds[cwds.length - 1];   // where the line most recently cd'd to
  /* kosmos#8451 review 2: the POSIX folders a cd moved to on Windows (cd /tmp), kept as Git Bash holds them, because bash
     resolves a relative path from there in POSIX terms: `..` from a mount steps to / (Git's folder), not up the Windows
     tree (measured: cd /tmp && cd .. is /). A relative word or cd after one is also joined to each of these and mapped. */
  const posixCwds = whereIn && whereIn.posixCwds ? [...whereIn.posixCwds] : [];
  const posixRel = (t) => {   // the Windows paths a relative word names from each POSIX folder (none off Windows)
    const out = [];
    for (const pc of posixCwds) for (const a of absOf(path.posix.join(pc, String(t).replace(/\\/g, '/')))) if (!out.includes(a)) out.push(a);
    return out;
  };
  const posixCd = (t) => {   // a relative cd while POSIX folders are known: they move too, and their mapped folders join cwds
    if (!posixCwds.length || path.isAbsolute(t)) return;
    const next = posixCwds.map((pc) => path.posix.join(pc, String(t).replace(/\\/g, '/')));
    for (const n of next) {
      if (posixCwds.includes(n)) continue;
      /* Review 3: each relative cd can double this list (and every entry is a Git lookup), so past MAX_POSIX_CWDS the
         line's folder is one Kosmos cannot follow: said, and a relative script after it is named as unknowable. */
      if (posixCwds.length >= MAX_POSIX_CWDS) {
        if (!cwdUnknown) unsafe.push('a line that changes folder in more ways than Kosmos follows');
        cwdUnknown = true;
        return;
      }
      posixCwds.push(n);
      for (const a of absOf(n)) if (!cwds.includes(a)) cwds.push(a);
    }
  };
  const pathDirs = pathDirsIn ? [...pathDirsIn] : [];   // review 6: folders a PATH= assignment put in front (review 23: carried into bash -c)
  const codePaths = [];  // review 7: the paths in an interpreter's code position, where a folder is code too
  const UNKNOWN_CWD = UNKNOWN_RUN_CWD;
  /* kosmos#8451 review 5: a folder from a variable Git Bash does not convert (CLAUDE_PROJECT_DIR) is C:\x in the line the
     inner shell reads, which drops its backslashes and may look in the agent's own folder (C:x/y.sh). That reading is
     named as well as the folder the line meant. */
  const asHeld = (text, names) => names.map((n) => vars[n]).filter((v) => shellValue(v) !== v).sort((a, b) => b.length - a.length).reduce((t, v) => t.split(shellValue(v)).join(v), text);
  const more = (line, end = null) => {   // end: filled with where the line left the shell (eval)
    if (depth >= 3) { unsafe.push('commands nested too deep for Kosmos to read'); return; }   // review 8: named, not dropped
    const here = cmdCwd || lastCwd;
    const read = (text, into) => {
      const r = pathsOfWords(shellWords(text, vars), cwd, vars, depth + 1, cwds, anchored, deferRunners, pathDirs,
        { lastCwd: here === UNKNOWN_CWD ? UNKNOWN_CWD : here, cwdUnknown: cwdUnknown || here === UNKNOWN_CWD, posixCwds, end: into });
      paths.push(...r.paths); runPaths.push(...r.runPaths); codePaths.push(...r.codePaths); runners.push(...(r.runners || [])); unsafe.push(...r.unsafe);
    };
    read(line, end);
    const held = asHeld(line, Object.keys(vars).filter((n) => !GIT_BASH_CONVERTS.includes(n)));
    if (held !== line) read(held, null);
  };
  let cwdReal = cwd;
  try { cwdReal = fs.realpathSync.native(cwd); } catch { /* as given */ }
  const inAgentFolder = (p) => [cwd, cwdReal].some((d) => p === d || p.startsWith(d + path.sep));
  if (words.unterminated) unsafe.push('a quote that is never closed, so where the command ends is unknown');
  const assignment = (w, t) => {
    const name = t.slice(0, t.indexOf('='));
    const value = t.slice(t.indexOf('=') + 1);
    if (name !== 'PATH') {
      /* Review 19: a value is not a command line (TZ=America/Chicago, PYTHONPATH=dir): only an absolute file in it is
         code a program may load (BASH_ENV=/x.sh, NODE_OPTIONS=--require=/x.js), never the program position. */
      // kosmos#8451: bash does not read a value twice, so a backslash still in it is real: on Windows, a path's.
      for (const v of shellWords(process.platform === 'win32' ? value.replace(/\\/g, '/') : value, vars)) {
        if (v.dynamic) continue;
        let t = v.text;
        if (t.startsWith('-') && t.includes('=')) t = t.slice(t.indexOf('=') + 1);
        if (path.isAbsolute(t) && !sealedHere(t)) for (const a of absOf(t)) { paths.push(a); runPaths.push(a); }
      }
      return;
    }
    if (w.dynamic) { unsafe.push('a PATH made when the command runs'); return; }
    // The host platform, not startCommandScripts' platform option: path.resolve below is the host's too, and the two
    // must agree (a Windows split resolved by POSIX rules, or the reverse, names folders nobody searches).
    const split = (t) => splitPathValue(t, process.platform === 'win32', GIT_BASH_CONVERTS.map((n) => vars[n]));
    const pieces = split(value);
    /* kosmos#8451: split again with each known folder as Kosmos holds it (C:\x): its \x piece is on this drive, where /x
       is drive X. Both are kept: a typed C:/x has the same text as a variable's (review 3). */
    const held = asHeld(value, Object.keys(vars));
    if (held !== value) { const more2 = split(held); for (const p of more2) if (!pieces.includes(p)) pieces.push(p); if (more2.unsure) pieces.unsure = true; }
    /* kosmos#8451: and a folder in it that a known one starts (C:\x, C:\x/bin), whole. Bash splits it at its colon, but a
       program it starts may get it as meant, and the split alone puts a D: folder on the agent folder's drive (review 2).
       A typed C:/t that no variable names is only split, as Git Bash does. */
    const known = process.platform === 'win32' ? Object.values(vars).flatMap((v) => (shellValue(v) !== v || /^[A-Za-z]:\//.test(v) ? shellValue(v).split(/;|:(?![\\/])/) : [])).filter((v) => /^[A-Za-z]:\//.test(v)).map((v) => v.toLowerCase()) : [];   // a list variable: each folder in it
    if (known.length) for (const m of value.matchAll(/(?:^|[:;])([A-Za-z]:[\\/][^:;]*)/g)) if (known.some((v) => shellValue(m[1]).toLowerCase().startsWith(v)) && !pieces.includes(m[1])) pieces.push(m[1]);
    if (pieces.unsure) unsafe.push('a PATH with too many home or temp folders in it to read every way the shell may');
    for (const c of pieces) {
      if (!c || c === PATH_MARK) continue;
      // Review 1: a POSIX folder in it is where Git Bash puts it (PATH=/tmp/bin is %TMP%\bin), not this drive's /tmp.
      const rs = posixHere(c) ? absOf(c) : cwds.map((d) => path.resolve(d, c));
      if (!posixHere(c) && !path.isAbsolute(c)) for (const a of posixRel(c)) if (!rs.includes(a)) rs.push(a);   // review 6: from a POSIX cd too
      for (const r of rs) if (!pathDirs.includes(r)) pathDirs.push(r);
    }
  };
  /* Review 7: decided at the end of the command, so a change-folder flag on it counts; a folder Kosmos cannot follow
     may be the agent's. */
  let runnerPending = null;
  let cmdCwd = null;   // where this one command runs, when a change-folder flag moved it
  const flushRunner = () => {
    /* Review 15: wherever it runs. In another folder it runs THAT folder's package.json, Makefile, .git hooks or test
       config, which the agent's tools can rewrite there just as well, so it is named everywhere, not only in the agent
       folder; Kosmos cannot list every file such a program may read. */
    const where = cmdCwd || lastCwd;
    const place = where === UNKNOWN_CWD ? 'a folder Kosmos cannot read' : inAgentFolder(where) ? 'the agent folder' : where;
    // Decided by startCommandScripts, which knows the folders the guard denies whole (a plugin's own folder is covered).
    if (runnerPending && deferRunners) runners.push({ name: runnerPending, where, place });
    else if (runnerPending) unsafe.push(runnerSay(runnerPending, place));
    runnerPending = null;
  };
  const folderRunner = (name) => { if (!runnerPending) runnerPending = name; };
  const chdir = (w, t) => {
    if (w.dynamic) { cwdUnknown = true; cmdCwd = UNKNOWN_CWD; return; }
    if (posixHere(t)) {   // review 1: cd /tmp is Git Bash's /tmp; a Git folder that cannot be found is a folder Kosmos cannot read
      const to = absOf(t);
      for (const r of to) if (!cwds.includes(r)) cwds.push(r);
      const pt = path.posix.normalize(t);
      if (!posixCwds.includes(pt)) posixCwds.push(pt);   // review 2
      cmdCwd = to[to.length > 1 ? 1 : 0];   // review 3: Git Bash's folder (absOf lists the drive-relative form first)
      return;
    }
    posixCd(t);   // review 2
    for (const d of [...cwds]) { const r = path.resolve(d, t); if (!cwds.includes(r)) cwds.push(r); }
    cmdCwd = path.resolve(cmdCwd && cmdCwd !== UNKNOWN_CWD ? cmdCwd : lastCwd, t);
  };
  let chdirNext = false;
  let trapDone = false;   // trap's command line has been read
  let inlineProgDone = false;   // awk's or sed's program text has been read
  let pyIsolated = false;   // python -I or -P: the folder it runs in is not on its import path
  let uvTool = false;   // uv tool: the next run makes it uvx
  let inputRunnerDone = false;   // python's stdin program already named
  let packageScriptNext = false;   // bun run <name>: a package.json script when <name> is no file
  let slotTaken = false;   // the first plain word after an interpreter is its script (or the folder it runs)
  let prog = '';
  let scriptSlot = false;   // the next plain word is the script the program (an interpreter) runs
  let runnerSub = null;     // deno run x.ts: the subcommand that keeps the script slot open
  let pendingHead = false;  // a wrapper came first; the program is still to come
  let durationNext = false; // timeout 5 node x.js
  let wrapper = '';         // the wrapper whose flags are being read
  let valueNext = false;    // the word after a wrapper's value flag is that flag's value
  let splitNext = false;    // env -S "bash x.sh": the next word is a command line
  let flagScriptNext = false;   // java -jar x.jar: the next word is the script
  let skipNext = false;     // a program's flag that takes a value (uv run --with x, python -X utf8)
  let cdNext = false;       // the word after cd is the folder it moves to
  const scopes = [];        // review 23: where the line was when each ( opened
  let cmdStart = null;      // where it was when this command started (a lone & undoes a cd in it)
  let headsSeen = 0;        // review 23: only the line's FIRST command's cd anchors it (a later one may be conditional)
  let anchorPending = false;   // review 25: that cd, waiting to see an && after it (a ; would run on after a failed cd)
  let inExec = false;       // find ... -exec cmd ... ;
  let prev = '';
  for (const w of words) {
    const before = prev;
    prev = w.dynamic ? '' : w.text;
    /* Review 23: a cd inside ( ... ) or in a backgrounded command does not move the rest of the line, so where a relative
       script is read from goes back to what it was; a case pattern's lone ) pops nothing. */
    if (w.marker) {
      if (w.marker === '(') scopes.push({ anchored, lastCwd, cwdUnknown });
      else if (w.marker === ')' && scopes.length) ({ anchored, lastCwd, cwdUnknown } = scopes.pop());
      else if ((w.marker === '&' || w.marker === '|') && cmdStart) ({ anchored, lastCwd, cwdUnknown } = cmdStart);   // review 25: a pipeline stage too
      // Review 25: an absolute cd anchors the line only when what follows runs only if it worked.
      if (anchorPending && w.marker === '&&') anchored = true;
      if (w.marker !== '(' && w.marker !== ')') anchorPending = false;
      prev = '';
      continue;
    }
    for (const s of w.subs || []) more(s);   // the command inside $(...) or backticks runs too
    if (w.written) continue;     // a redirection's target is written, not run
    if (w.heredoc) {   // a delimiter is no file; a here-document given to a shell IS its script (review 6)
      if (w.heredocMode === 'string' && !w.dynamic && /^(?:(?:ba|z|da|k|fi|c|tc)?sh)$/.test(prog)) more(w.text);   // bash <<< "cmd" (review 10)
      else if (w.heredocMode === 'string' && w.dynamic && /^(?:(?:ba|z|da|k|fi|c|tc)?sh)$/.test(prog)) unsafe.push('a here-string given to a shell, made when the command runs');
      if (typeof w.body === 'string' && /^(?:(?:ba|z|da|k|fi|c|tc)?sh)$/.test(prog)) more(w.body);
      else if (typeof w.body === 'string' && INTERPRETER.test(prog)) {
        for (const m of w.body.matchAll(INNER_ABS)) for (const a of codeAbsOf(m[1])) { paths.push(a); runPaths.push(a); }
        // Review 21: a program given on standard input imports from the folder it runs in, as -c does (review 18).
        if ((/^python[0-9.]*$/.test(prog) && !pyIsolated) || (/^(?:node|nodejs|deno|bun)$/.test(prog) && /\brequire\s*\(|\bimport\b/.test(w.body))) folderRunner(`${prog} <<`);
      }
      continue;
    }
    if (w.assign) { assignment(w, w.text); continue; }   // BASH_ENV=/x.sh, NODE_OPTIONS=..., PATH=...
    if (w.head) { headsSeen++; cmdStart = { anchored, lastCwd, cwdUnknown }; flushRunner(); cmdCwd = null; chdirNext = false; trapDone = false; inlineProgDone = false; pyIsolated = false; uvTool = false; inputRunnerDone = false; packageScriptNext = false; slotTaken = false; pendingHead = false; durationNext = false; flagScriptNext = false; skipNext = false; splitNext = false; inExec = false; }
    if (cdNext) {
      cdNext = false;
      if (w.head) { if (vars.HOME) { cwds.push(vars.HOME); lastCwd = vars.HOME; if (headsSeen <= 2 && !scopes.length) anchored = true; } }   // a bare cd goes home
      else if (w.dynamic || w.text === '-') { cwdUnknown = true; lastCwd = UNKNOWN_CWD; continue; }
      else if (posixHere(w.text)) {   // kosmos#8451 review 1: cd /tmp or cd /c/work is where Git Bash puts it
        const to = absOf(w.text);
        for (const r of to) if (!cwds.includes(r)) cwds.push(r);
        const pt = path.posix.normalize(w.text);
        if (!posixCwds.includes(pt)) posixCwds.push(pt);   // review 2
        lastCwd = to[to.length > 1 ? 1 : 0];   // review 3: Git Bash's folder (absOf lists the drive-relative form first)
        if (headsSeen === 1 && !scopes.length) anchorPending = true;
        continue;
      }
      // kosmos#8451 review 2: a relative cd moves the POSIX folders too (posixCd).
      else if (!w.text.startsWith('-') && (posixCd(w.text), true)) { for (const d of [...cwds]) { const t = path.resolve(d, w.text); if (!cwds.includes(t)) cwds.push(t); } lastCwd = path.resolve(lastCwd, w.text); if (path.isAbsolute(w.text) && headsSeen === 1 && !scopes.length) anchorPending = true; continue; }
      else { cdNext = true; continue; }   // cd -P dir
    }
    let isHead = w.head;
    if (pendingHead && !w.input) {
      if (splitNext) { splitNext = false; pendingHead = false; more(w.text); continue; }
      if (valueNext) { valueNext = false; continue; }
      if (!w.dynamic && wrapper === 'env' && /^(?:-S|--split-string)$/.test(w.text)) { splitNext = true; continue; }
      if (!w.dynamic && wrapper === 'env' && w.text.startsWith('--split-string=')) { pendingHead = false; more(w.text.slice(w.text.indexOf('=') + 1)); continue; }
      if (!w.dynamic && w.text.startsWith('-')) {   // a wrapper's own flag
        // Review 15: a wrapper flag's =value that is a path (uvx --from=/src tool) is code the program comes from.
        const eq = w.text.indexOf('=');
        if (eq > 0 && /\//.test(w.text.slice(eq + 1))) {
          const v = w.text.slice(eq + 1);
          // kosmos#8451 review 3: Git Bash converts a POSIX path after `=` too (--from=/src is <git>\src).
          const ps2 = posixHere(v) ? absOf(v) : [path.resolve(cwds[0], v), ...(path.isAbsolute(v) ? [] : posixRel(v))];   // review 6: a relative one from a POSIX cd too
          for (const p of ps2) { paths.push(p); runPaths.push(p); codePaths.push(p); }
        }
        valueNext = !!(WRAPPER_VALUE_FLAGS[wrapper] && WRAPPER_VALUE_FLAGS[wrapper].test(w.text));
        continue;
      }
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w.text)) { assignment(w, w.text); continue; }   // env X=/y, export PATH=...
      if (wrapper === 'flock' && !w.dynamic && durationNext) { durationNext = false; continue; }   // flock's lock file
      if (wrapper === 'script' && !w.dynamic && before === '-c') { pendingHead = false; more(w.text); continue; }
      if (durationNext && /^[0-9.]+[smhd]?$/.test(w.text)) { durationNext = false; continue; }
      pendingHead = false; isHead = true;
    }
    if (inExec && !w.dynamic && (w.text === ';' || w.text === '+')) { inExec = false; prog = 'find'; scriptSlot = false; runnerSub = null; continue; }
    if (isHead) {
      prog = w.dynamic ? '' : path.basename(w.text);
      if (!w.dynamic && (prog === 'cd' || prog === 'pushd')) { cdNext = true; continue; }
      if (!w.dynamic && prog === 'popd') { anchored = anchoredIn; lastCwd = cwds[0]; continue; }   // review 23: back to an unknown folder
      if (!w.dynamic && WRAPPER.test(prog)) { if (FOLDER_RUNNER.test(prog)) folderRunner(prog); pendingHead = true; durationNext = /timeout$|^flock$/.test(prog); wrapper = prog; valueNext = false; continue; }
      if (!w.dynamic && FOLDER_RUNNER.test(prog)) folderRunner(prog);
      // A bare program after PATH=dir: found in that folder first.
      if (!w.dynamic && !w.text.includes('/')) for (const d of pathDirs) { const p = path.join(d, w.text); paths.push(p); runPaths.push(p); }
      scriptSlot = INTERPRETER.test(prog);
      runnerSub = RUNNER_SUB[prog] || null;
    }
    /* kosmos#8451: eval's arguments, joined, are a command line run here, with eval's own input. A part made when the
       command runs is reported, and what Kosmos does know is still read ("$_" stands for the rest: never known). */
    if (isHead && prog === 'eval') {
      const at = words.indexOf(w);
      let from = at;
      while (from > 0 && !words[from - 1].marker) from--;   // < file eval bash
      const q = (x) => (x.dynamic ? '"$_"' : `'${x.text.replace(/'/g, "'\\''")}'`);
      const args = [];
      let fed = '';
      let body = '';
      let unknown = false;
      for (let k = from; k < words.length && !words[k].marker && !(k > at && words[k].head); k++) {
        const x = words[k];
        if (k === at || x.written) continue;
        const isBody = x.heredoc && x.heredocMode !== 'string';
        if (isBody) { if (typeof x.body === 'string') body = ` <<'KOSMOS_EVAL'\n${x.body}\nKOSMOS_EVAL`; }
        else if (x.heredoc) fed += ` <<< ${q(x)}`;
        else if (x.input) fed += ` < ${q(x)}`;
        else if (k > at) args.push(x);
        else continue;
        if (x.dynamic && !isBody) unknown = true;
      }
      if (args.length && args[0].text === '--') args.shift();
      const text = args.map((x) => x.text + (x.dynamic ? ' "$_"' : '')).join(' ');
      if (unknown) unsafe.push('a command given to eval, made when the command runs');
      if (!args.some((x) => x.text) && !fed && !body) continue;   // eval "$(tool init)": nothing in it is known, and that is said
      const end = {};
      /* Which command in a longer text gets eval's input is not worked out (a comment would swallow it too): when one of
         them is a shell or an interpreter, the input is read as that one's. Otherwise it is only data. */
      const several = /[;&|\n#]/.test(text);
      more(several ? text : text + fed + body, end);
      if (several && (fed || body)) for (const t of new Set(text.split(/[^A-Za-z0-9_.-]+/))) if (INTERPRETER.test(t) && t !== '.' && t !== 'source') more(t + fed + body);
      /* It runs in this shell: a folder it moved to is one Kosmos does not follow from here, and a folder it put on PATH
         is searched by what comes after. */
      if (end.pathDirs) for (const d of end.pathDirs) if (!pathDirs.includes(d)) pathDirs.push(d);
      if (!end.pathDirs || end.cwdUnknown !== cwdUnknown || end.lastCwd !== (cmdCwd || lastCwd)) { cwdUnknown = true; lastCwd = UNKNOWN_CWD; }
      continue;
    }
    if (prog === 'eval') continue;   // its words were read above
    // Review 14: trap's first argument is a command line run later (trap '~/h/clean.sh' EXIT).
    if (!isHead && prog === 'trap' && !w.dynamic && !trapDone) { trapDone = true; if (!w.text.startsWith('-')) more(w.text); continue; }
    if (!isHead && prog === 'find' && !w.dynamic && /^-(?:exec|execdir|ok|okdir)$/.test(w.text)) { inExec = true; pendingHead = true; wrapper = ''; continue; }
    // Review 13: a value flag's value that looks like a file (node --env-file ~/.env, ruby -r /h/pre.rb) is code the
    // program loads, as the --flag=value spelling already counts; any other value (python -X utf8) is skipped.
    let valueCode = false;
    if (skipNext) {
      skipNext = false;
      if (w.dynamic || !(w.text.includes('/') || /\.[A-Za-z0-9]{1,5}$/.test(w.text))) continue;
      valueCode = true;
    }
    if (chdirNext) { chdirNext = false; chdir(w, w.text); continue; }
    if (!isHead && !w.input && w.text.startsWith('-') && CHDIR_FLAGS[prog]) {
      const eq = w.text.indexOf('=');
      if (eq < 0 && CHDIR_FLAGS[prog].test(w.text)) { chdirNext = true; continue; }
      if (eq > 0 && CHDIR_FLAGS[prog].test(w.text.slice(0, eq))) { chdir(w, w.text.slice(eq + 1)); continue; }
    }
    let text = w.text;
    if (!w.dynamic && PACKAGE_NAME.test(text)) continue;   // @scope/pkg (npx's program too) is a package, not a path (review 4)
    // Review 16: a runner's specifier (npm:foo, jsr:@std/x, node:fs) is not a file either.
    if (!w.dynamic && /^[a-z][a-z0-9+.-]*:[^/\\]/i.test(text) && !text.includes('://')) continue;
    // Review 16: the program text of awk, sed and jq is code too; the absolute paths in it count (awk 'BEGIN{system("/x.sh")}').
    if (!isHead && !w.dynamic && /^(?:g|m)?awk$|^g?sed$|^jq$/.test(prog) && !inlineProgDone && !flagScriptNext && !text.startsWith('-')) {
      inlineProgDone = true;
      for (const m of text.matchAll(INNER_ABS)) for (const a of absOf(m[1])) { paths.push(a); runPaths.push(a); }
      if (!/^\.?\.?\//.test(text) && !path.isAbsolute(text)) continue;
    }
    const inline = !isHead && inlineFlag(prog, before);   // only an interpreter's -c or -e (mkdir -p is not)
    const isFlag = !isHead && !w.input && !valueCode && (text.startsWith('-') || (/^\+[A-Za-z]+$/.test(text) && INTERPRETER.test(prog)));   // bash +x
    // Review 13: a short flag with its path glued on (ruby -r/h/pre.rb, gcc -I./x): the path is the flag's value.
    if (isFlag && !w.dynamic && /^python[0-9.]*$/.test(prog) && /^-[A-Za-z]*[IP][A-Za-z]*$/.test(text)) pyIsolated = true;
    // Review 23: a shell's -s reads its script from standard input, so later words are arguments, not the script.
    if (isFlag && !w.dynamic && /^(?:(?:ba|z|da|k)?sh)$/.test(prog) && /^-[A-Za-z]*s[A-Za-z]*$/.test(text)) scriptSlot = false;
    const glued = isFlag && !text.includes('=') && GLUED.test(text);
    const flagScript = (flagScriptNext && !isHead && !isFlag) || valueCode;
    flagScriptNext = !isHead && !w.dynamic && !!(SCRIPT_FLAG[prog] && SCRIPT_FLAG[prog].test(text));
    if (isFlag && !w.dynamic && !flagScriptNext && valueFlags(prog) && valueFlags(prog).test(text)) { skipNext = true; if (MODULE_FLAG.test(prog + ' ' + text)) { scriptSlot = false; folderRunner(`${prog} -m`); } continue; }
    // A flag that carries a path (--require=/x.js): the part after the first '=', when it looks like a path (review 4:
    // --max-old-space-size=4096 names no file).
    const flagValue = isFlag && (text.includes('=') || glued);
    if (glued) text = text.replace(GLUED, '');
    else if (flagValue) {
      text = text.slice(text.indexOf('=') + 1);
      if (!w.dynamic && !text.includes('/') && !/\.[A-Za-z0-9]{1,5}$/.test(text)) continue;
      if (!w.dynamic && /[*?]/.test(text)) continue;   // --include="*.ts" is a pattern, not a file (review 7)
    }
    // Review 21: `uv tool run X` is uvx X (a wrapper), not a package script named "tool".
    if (!isHead && !w.dynamic && prog === 'uv' && runnerSub && text === 'tool') { runnerSub = null; uvTool = true; continue; }
    if (uvTool && !w.dynamic && text === 'run') { uvTool = false; pendingHead = true; wrapper = 'uvx'; continue; }
    // Review 21: python reading its program from standard input (python3 -, python3 < x) imports from where it runs.
    if (!isHead && !w.dynamic && /^python[0-9.]*$/.test(prog) && !pyIsolated && ((text === '-' && scriptSlot) || (w.input && !inputRunnerDone))) {
      inputRunnerDone = true; folderRunner(`${prog} reading standard input`);
      if (text === '-') { scriptSlot = false; continue; }
    }
    if (!isHead && !isFlag && !inline && !w.dynamic && !flagScript && runnerSub) {
      const sub = runnerSub; runnerSub = null;
      if (sub.test(text)) { scriptSlot = true; packageScriptNext = PACKAGE_SCRIPT_RUNNER.test(prog); continue; }
      packageScriptNext = PACKAGE_SCRIPT_RUNNER.test(prog);   // bun start: the word itself
      if (!INTERPRETER.test(prog)) scriptSlot = false;
    }
    if (packageScriptNext && !isHead && !isFlag && !inline && !w.dynamic) {
      packageScriptNext = false;
      if (!text.includes('/') && !/\.[A-Za-z0-9]{1,5}$/.test(text)) folderRunner(`${prog} ${text}`);   // a package script, not a file
    }
    const inScriptSlot = scriptSlot && !isHead && !isFlag && !inline && !w.input && !flagScript;
    /* Review 5: every plain word after an interpreter counts, not only the first: a flag that takes a value
       (bash -o pipefail x.sh, ruby -I lib x.rb) would otherwise take the slot and leave the real script as an argument.
       A list of such flags is always partial; counting them all costs a data argument of the hook being denied too. */
    const codeSlot = (inScriptSlot && !slotTaken) || flagScript;
    if (inScriptSlot) slotTaken = true;
    // A script extension counts anywhere, except on a pattern (case *.py), find -name '*.py': review 7).
    // Review 10: input is what runs only for a shell or interpreter (bash < x.sh); jq . < state.json reads a file.
    // Review 18: one test for a word that IS a script (the program, the code position, input to a shell, a flag's path,
    // a script extension; .command only as a path, review 16), shared by `runs` and the relative-script checks below.
    const extScript = !w.dynamic && !w.globbed && !/[*?\s]/.test(text) && (SCRIPT_EXT.test(text) || (/\.command$/i.test(text) && /^[~./]|\//.test(text)));
    // Review 21: a flag's value names a SCRIPT only with a script's extension (--config=ruff.toml is data), though any
    // path value still counts where something runs.
    const scriptWord = isHead || codeSlot || (w.input && INTERPRETER.test(prog)) || flagScript || extScript;
    const runs = scriptWord || inScriptSlot || inline || flagValue;   // where something RUNS
    if (w.dynamic) {
      // A flag's unknown value names a path only when it has a slash (--header="$H" names nothing).
      // Review 12: only where the script itself sits; a later argument the hook passes ("$FOO", "$@") names no script.
      if ((isHead || codeSlot || (w.input && INTERPRETER.test(prog)) || inline || flagScript || (flagValue && text.includes('/'))) && runs) unsafe.push(`a ${isHead ? 'program' : 'path'} made when the command runs${text.includes('/') ? ', ending ' + text.slice(text.lastIndexOf('/')) : ''}`);
      continue;
    }
    if (inline) {
      // A shell's inline script is shell; another interpreter's (perl -pe, node -e) is not, so only the absolute
      // paths in it are taken (review 9: its code read as shell named nonsense files).
      scriptSlot = false;
      if (/^(?:(?:ba|z|da|k|fi|c|tc)?sh)$/.test(prog)) more(text);
      else {
        for (const m of text.matchAll(INNER_ABS)) for (const a of codeAbsOf(m[1])) { paths.push(a); runPaths.push(a); }
        // Review 17: python -c and node -e import from the folder they run in (sys.path '', ./node_modules).
        /* Review 18 narrowed it: python imports from there unless isolated (-I, -P); node, deno and bun only when the
           code loads a module (their own built-ins cannot be shadowed from the folder). */
        if ((/^python[0-9.]*$/.test(prog) && !pyIsolated) || (/^(?:node|nodejs|deno|bun)$/.test(prog) && /\brequire\s*\(|\bimport\b/.test(text))) folderRunner(`${prog} ${before}`);
      }
      continue;
    }
    if (!text || text === '{}' || text.includes(PATH_MARK) || /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(text)) continue;   // a URL, find's {} placeholder or $PATH is not a file
    // A pattern counts where it names a path or a script; `[` and `[[` as the program are the test command (review 3).
    if (w.globbed && runs && (text.includes('/') || !isHead)) { unsafe.push(`a pattern where a script is named (${text}), which Kosmos does not expand`); continue; }
    let ps = [];
    let relative = false;
    if (path.isAbsolute(text)) ps = /^\/dev(\/|$)/.test(text) ? [] : absOf(text);
    else if (/^\.{0,2}\//.test(text) || (text.includes('/') && (runs || w.quoted || !/['"()=,:]/.test(text)))) { relative = true; ps = cwds.map((d) => path.resolve(d, text)); for (const a of posixRel(text)) if (!ps.includes(a)) ps.push(a); }   // a quoted or run-position word is the path itself (#8451 review 2: and from a POSIX cd, as bash resolves it)
    // kosmos#8451 review 3: on Windows a path here has its drive now, so the agent's own work file (out=$CLAUDE_PROJECT_DIR/o) is seen, and left.
    else if (text.includes('/')) { for (const m of text.matchAll(INNER_ABS)) paths.push(...absOf(m[1]).filter((a) => process.platform !== 'win32' || !inAgentFolder(a))); continue; }
    else if (runs && !isHead) { relative = true; ps = cwds.map((d) => path.join(d, text)); for (const a of posixRel(text)) if (!ps.includes(a)) ps.push(a); }   // bash check.sh: the agent could create it
    if (relative && scriptWord && cwdUnknown) unsafe.push(`a script named from a folder a cd moved to that Kosmos cannot read (${text})`);
    // Review 11: where the script itself sits (not a later argument of an interpreter, such as a hook's mode word).
    if (relative && runs && !anchored && !cwdUnknown && scriptWord) unsafe.push(`a script named relative to the folder the session is in, which the agent can move into any of its own subfolders (${text}); name it by a full path or from $CLAUDE_PROJECT_DIR`);
    for (const p of ps) {
      if (SEALED.test(p)) continue;   // review 16: a system path the agent can never write (SIP) needs no rule
      if (!runs && inAgentFolder(p)) continue;   // an argument in the agent's own folder is its work, not code
      paths.push(p);
      if (runs) runPaths.push(p);
      if (codeSlot || isHead) codePaths.push(p);   // review 15: a folder as the program means the parse went wrong: named
      /* Review 17: a program in a package folder (node_modules/.bin/x, .venv/bin/python) loads the rest of that folder's
         code, which one file's rule does not cover: named like a folder runner, at the package's root. */
      // kosmos#8451 item 2: on Windows the path is in backslashes by now (path.normalize), so either slash counts there.
      const pkg = (isHead || codeSlot) ? (process.platform === 'win32' ? /^(.*?)[\\/](?:node_modules|\.?venv|vendor)[\\/]/i : /^(.*?)\/(?:node_modules|\.?venv|vendor)\//).exec(p) : null;
      if (pkg) {
        const place = inAgentFolder(pkg[1]) ? 'the agent folder' : pkg[1];
        // Review 19: its own wording: the command already names a full path, and the fix is where the package lives.
        const say = `${path.basename(p)} runs from a package folder (${place}) and loads the rest of its code from there; install it where the agent cannot write, or run a script that loads nothing from a folder the agent can write`;
        if (deferRunners) runners.push({ name: path.basename(p), where: pkg[1], place, say }); else unsafe.push(say);
      }
    }
  }
  flushRunner();
  if (whereIn && whereIn.end) Object.assign(whereIn.end, { lastCwd: cdNext ? UNKNOWN_CWD : lastCwd, cwdUnknown, pathDirs });   // a last bare cd went home
  return { paths, runPaths, codePaths, unsafe, ...(deferRunners ? { runners } : {}) };
}

/* Every command in a parsed config: { line } for a shell line, { program, args } for a server (started directly). */
function commandsIn(node, out = [], depth = 0, server = false, helper = false) {
  if (depth > 32) { out.push({ tooDeep: true }); return out; }   // review 16: named, as every other limit here
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { for (const x of node) commandsIn(x, out, depth + 1, server, helper); return out; }
  for (const [k, v] of Object.entries(node)) {
    // Review 9: inside a helper object (the managed policyHelper / policyHelpers), a path or executable is a program.
    if (helper && (k === 'path' || k === 'executable') && typeof v === 'string') { out.push({ program: v, args: [], exec: true }); continue; }
    if (k === 'command' && typeof v === 'string') {
      const args = Array.isArray(node.args) ? node.args.filter((a) => typeof a === 'string') : null;
      // A server starts in the project folder. Review 13: an exec-form HOOK (command and args) runs, like a shell
      // line, in the session's current folder, and only ${CLAUDE_PROJECT_DIR} and the plugin variables are expanded.
      if (server) out.push({ program: v, args: args || [], server: true });
      else if (args) out.push({ program: v, args, exec: true });
      else out.push({ line: v });
    } else if (typeof v === 'string' && (HELPER_KEYS.has(k) || /Helper$/.test(k))) {
      out.push({ line: v });
    } else if (v && typeof v === 'object') {
      commandsIn(v, out, depth + 1, server || SERVER_KEYS.has(k), helper || /Helpers?$/.test(k));
    }
  }
  return out;
}

/* The words of one command. A server's command and args are literal words (no shell), with ${VAR} expanded. */
function wordsOf(cmd, vars) {
  if (cmd.line !== undefined) return shellWords(cmd.line, vars);
  if (cmd.exec || cmd.server) {
    // A hook's exec form expands only Claude Code's own variables; a server's, any ${VAR} or ${VAR:-default} (review
    // 21: never a bare $VAR, which it leaves as text).
    const one = (s, head) => {
      let dynamic = false;
      const has = (n) => Object.prototype.hasOwnProperty.call(vars, n);
      const text = (cmd.server
        ? s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (m, n, def) => (has(n) ? vars[n] : def !== undefined ? def : (dynamic = true, '')))
        : s.replace(/\$\{(CLAUDE_PROJECT_DIR|CLAUDE_PLUGIN_ROOT|CLAUDE_PLUGIN_DATA)\}/g, (m, n) => (has(n) ? vars[n] : (dynamic = true, ''))))
        .replace(/\$\{user_config\.[^}]*\}/g, () => { dynamic = true; return ''; });
      return { text, dynamic, quoted: true, globbed: false, head, assign: false, written: false, input: false, heredoc: false, subs: [] };
    };
    return [one(cmd.program, true), ...cmd.args.map((a) => one(a, false))];
  }
  const one = (s, head) => {
    const ws = shellWords(`"${s.replace(/(["\\`])/g, '\\$1')}"`, vars);
    const w = ws[0] || { text: '', dynamic: false, subs: [] };
    return { ...w, head, assign: false, written: false, input: false, heredoc: false, globbed: false };
  };
  return [one(cmd.program, true), ...cmd.args.map((a) => one(a, false))];
}

/* The agent folder and every folder above it, by given and resolved path. */
function foldersFrom(dir) {
  const folders = [];
  for (const start of [path.resolve(dir), (() => { try { return fs.realpathSync.native(dir); } catch { return null; } })()]) {
    if (!start) continue;
    for (let d = start; ; d = path.dirname(d)) { if (!folders.includes(d)) folders.push(d); if (path.dirname(d) === d) break; }
  }
  return folders;
}

/*
 * The config files to read for an agent folder `dir`, given the config homes `homes` and the user home `home`.
 * Returns [{ file, pick, settings }] where pick(json) returns the part Claude Code reads for this agent, and settings
 * marks a settings tier (whose `env` hooks see).
 */
function configSources(dir, homes, home, deps = {}) {
  const platform = deps.platform || process.platform;
  const whole = (j) => j;
  const out = [];
  const folders = foldersFrom(dir);
  let own = [path.resolve(dir)];
  try { own = [...own, fs.realpathSync.native(dir)]; } catch { /* as given */ }
  for (const h of homes) {
    for (const f of ['settings.json', 'settings.local.json', 'remote-settings.json']) out.push({ file: path.join(h, f), pick: whole, settings: true, home: h });
  }
  // #5774 route 5 review 5: each home's real path once (either spelling, a linked /var), not per folder above.
  const realOfDir = (x) => { try { return fs.realpathSync.native(x); } catch { return path.resolve(x); } };
  const homeSpellings = homes.map((h) => [path.resolve(h), realOfDir(h)]);
  for (const d of folders) {
    // The agent folder's own two settings files (by either path) are rewritten by the guard itself (an unreadable one
    // is kept as a dated copy and replaced, #4491 review 18), so their old text never loads: unreadable there is not a gap.
    // Review 12 asked to skip the agent's own two: not done, since the guard keeps every key outside the sandbox block
    // in both (settings.json is merged; cleanLocalSettings leaves process-starting keys), so their commands still run.
    // #5774 route 5 review 3: a folder above the agent whose .claude IS a config home (the home folder's ~/.claude) is that
    // home's tier, tagged so its env is not read as this agent's when the agent runs on another account.
    const dc = path.resolve(d, '.claude');
    const dcReal = realOfDir(dc);
    const asHome = homeSpellings.find(([h, hr]) => h === dc || hr === dcReal);
    for (const f of ['settings.json', 'settings.local.json']) out.push({ file: path.join(d, '.claude', f), pick: whole, settings: true, rewritten: own.includes(d), ...(asHome ? { home: asHome[0] } : {}) });
    out.push({ file: path.join(d, '.mcp.json'), pick: whole });
  }
  /* The global config: its own servers, and its project entries for the agent folder and the folders above (never
     the whole file: it holds every project on the computer). */
  // Review 5: by every name Claude Code gives it (an OAuth environment suffix), as the guard denies it.
  const globals = [...CLAUDE_GLOBAL_CONFIG_SUFFIXES.flatMap((sfx) => [...(home ? [path.join(home, `.claude${sfx}.json`)] : []), ...homes.map((h) => path.join(h, `.claude${sfx}.json`))]), ...homes.map((h) => path.join(h, '.config.json'))];
  const pickGlobal = (j) => {
    if (!j || typeof j !== 'object') return null;
    // Only its servers and helpers (review 3): the rest of the file is runtime state, cached feature config included.
    const own = { mcpServers: j.mcpServers };
    for (const [k, v] of Object.entries(j)) if (typeof v === 'string' && (HELPER_KEYS.has(k) || /Helper$/.test(k))) own[k] = v;
    const projects = j.projects;
    // Review 15: the project entries the same way, servers and helpers only (the most-churned part of the file).
    const pick = (e) => { const o = { mcpServers: e.mcpServers }; for (const [k, v] of Object.entries(e)) if (typeof v === 'string' && (HELPER_KEYS.has(k) || /Helper$/.test(k))) o[k] = v; return o; };
    const mine = projects && typeof projects === 'object' ? folders.map((d) => projects[d]).filter((e) => e && typeof e === 'object').map(pick) : [];
    return [own, ...mine];
  };
  for (const g of [...new Set(globals)]) out.push({ file: g, pick: pickGlobal });
  const md = deps.managedDir !== undefined ? deps.managedDir : managedDir(platform);
  if (md) {
    out.push({ file: path.join(md, 'managed-settings.json'), pick: whole, settings: true }, { file: path.join(md, 'managed-mcp.json'), pick: whole });
    const dropIns = path.join(md, 'managed-settings.d');
    try { for (const f of fs.readdirSync(dropIns).filter((x) => x.endsWith('.json')).sort()) out.push({ file: path.join(dropIns, f), pick: whole, settings: true }); } catch (e) {
      // Review 9: none there is fine; one that cannot be listed is named, as an unreadable file is.
      if (!(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'))) out.push({ file: dropIns, pick: whole, settings: true, failed: (e && e.code) || String(e) });
    }
  }
  /* Review 3: on macOS, managed preferences (MDM), device-level and per-user, which 2.1.296 reads through plutil. */
  const prefs = deps.managedPrefsDir !== undefined ? deps.managedPrefsDir : (platform === 'darwin' ? '/Library/Managed Preferences' : null);
  if (prefs) {
    let user = null;
    try { user = require('os').userInfo().username; } catch { user = null; }
    for (const f of [path.join(prefs, 'com.anthropic.claudecode.plist'), ...(user ? [path.join(prefs, user, 'com.anthropic.claudecode.plist')] : [])]) out.push({ file: f, pick: whole, settings: true, plist: true });
  }
  return out;
}

/* Each installed plugin, from each config home's record of installed plugins: { dir, home, id }. A record that cannot
   be read, or an install path that is not absolute, is named in `unsafe`. */
// #5774 route 5 review 7: `folders` are plugin folders ({ folder, home }): each home's plugins/, and a plugin cache or
// seed folder a variable names (which takes the place of <home>/plugins).
function installedPlugins(homes, unsafe, folders = homes.map((h) => ({ folder: path.join(h, 'plugins'), home: h })), readJson = readJsonFile) {
  const out = [];
  out.sourceCommands = [];
  const seen = new Set();
  for (const { folder, home: h } of folders) {
    for (const f of ['installed_plugins.json', 'installed_plugins_v2.json']) {
      const file = path.join(folder, f);
      const r = readJson(file);
      if (r.error) { unsafe.push(`${file} (could not be read: ${r.error}), so its plugins are unknown`); continue; }
      const plugins = r.json && r.json.plugins && typeof r.json.plugins === 'object' ? r.json.plugins : null;
      if (!plugins) continue;
      for (const [id, entries] of Object.entries(plugins)) {
        for (const e of Array.isArray(entries) ? entries : [entries]) {
          if (!e || typeof e.installPath !== 'string') continue;
          if (!path.isAbsolute(e.installPath)) { unsafe.push(`the plugin ${id} (its folder is not a full path: ${JSON.stringify(e.installPath)})`); continue; }
          // Review 21: a plugin served in place from a producer folder is that folder's code too, denied whole the same way.
          for (const d of [e.installPath, e.sourceProducerPath, ...(Array.isArray(e.previousProducerPaths) ? e.previousProducerPaths : [])]) {
            if (typeof d !== 'string' || !d) continue;
            if (!path.isAbsolute(d)) { unsafe.push(`the plugin ${id} (its folder is not a full path: ${JSON.stringify(d)})`); continue; }
            const dir = path.normalize(d);
            if (seen.has(h + '\0' + dir)) continue;
            seen.add(h + '\0' + dir);
            out.push({ dir, home: h, id });
          }
          // Review 21: a command-sourced plugin's command, which Claude Code re-runs once per session.
          if (typeof e.sourceCommand === 'string') out.sourceCommands.push({ line: e.sourceCommand, from: file });
        }
      }
    }
  }
  return out;
}

/* A plugin's config files: its manifest, the default hook, server and language-server files, and any the manifest
   points at by path. */
function pluginConfigFiles(dir, readJson = readJsonFile) {
  // Review 14: and its monitors (background scripts, unsandboxed like hooks): monitors/monitors.json by default.
  const files = [path.join(dir, '.claude-plugin', 'plugin.json'), path.join(dir, 'hooks', 'hooks.json'), path.join(dir, '.mcp.json'), path.join(dir, '.lsp.json'), path.join(dir, 'monitors', 'monitors.json')];
  const manifest = readJson(files[0]).json;
  if (manifest && typeof manifest === 'object') {
    const experimental = manifest.experimental && typeof manifest.experimental === 'object' ? manifest.experimental : {};
    for (const k of ['hooks', 'mcpServers', 'lspServers', 'monitors']) {
      for (const p of [].concat(manifest[k] || [], k === 'monitors' ? experimental.monitors || [] : [])) {
        if (typeof p === 'string') files.push(path.resolve(dir, p.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, dir)));
      }
    }
  }
  return [...new Set(files)];
}

/* #5774 route 5: the three variables that name plugin folders, and the folders their values name, parsed as Claude Code
   2.1.296 does (measured in its bundle): CLAUDE_CODE_PLUGIN_DIRS split on the path delimiter, each part trimmed with a
   leading ~ expanded, absolute parts only; CLAUDE_CODE_PLUGIN_CACHE_DIR one path, ~ expanded; CLAUDE_CODE_PLUGIN_SEED_DIR
   split on the delimiter, empty parts dropped, ~ expanded. A relative cache or seed folder is read from the folder
   Claude Code runs in (the agent's), so `relativeOk` is false for values from another account's home, whose agent
   folder is not known here: only their absolute folders count. */
const PLUGIN_VARS = ['CLAUDE_CODE_PLUGIN_DIRS', 'CLAUDE_CODE_PLUGIN_CACHE_DIR', 'CLAUDE_CODE_PLUGIN_SEED_DIR'];
function pluginVarDirs(values, agentDir, home, relativeOk, skipped = [], kinds = null) {
  const sep = path.sep;
  const tilde = (v) => (v === '~' || v.startsWith('~/') || (sep === '\\' && v.startsWith('~\\')) ? path.join(home, v.slice(1)) : v);   // ~\ on Windows: not measured
  const out = [];
  // Review 7: `kinds`, when given, records each folder as a plugin root ('root', CLAUDE_CODE_PLUGIN_DIRS) or a plugin
  // folder like <home>/plugins ('folder', the cache and the seeds), so its plugins are read as installed ones are.
  const add = (d, kind) => { out.push(d); if (kinds) kinds.push({ dir: d, kind }); };
  for (const v of values.CLAUDE_CODE_PLUGIN_DIRS || []) for (const part of v.split(path.delimiter)) { const t = tilde(part.trim()); if (t && path.isAbsolute(t)) add(path.resolve(t), 'root'); }
  // Review 6: a relative value that cannot be placed (another account's, read from ITS agent's folder) is reported, not dropped.
  const cacheOrSeed = (t) => { if (!t) return; if (relativeOk || path.isAbsolute(t)) add(path.resolve(agentDir, t), 'folder'); else skipped.push(t); };
  for (const v of values.CLAUDE_CODE_PLUGIN_CACHE_DIR || []) cacheOrSeed(tilde(v));   // not trimmed: 2.1.296 does not trim it (measured)
  for (const v of values.CLAUDE_CODE_PLUGIN_SEED_DIR || []) for (const part of v.split(path.delimiter)) if (part) cacheOrSeed(tilde(part));
  return out;
}
/*
 * The scripts Claude Code's start-time commands run for the agent in `dir`.
 * Returns { files, runFiles, pluginDirs, envPluginDirs, unsafe } (envPluginDirs: the plugin folders the variables name, #5774 route 5): the script files (absolute, not yet resolved through links; never an existing
 * folder; runFiles are those named where something runs), the installed plugin folders (whose own code runs, wherever they sit; never the agent folder, a folder above
 * it or the home), and what could not be worked out.
 */
function startCommandScripts(dir, { homes = [], home, ownHome = null, platform, managedDir: md, managedPrefsDir, covered = [], pluginVars = {}, readCache = null } = {}) {
  const read = cachedReaders(readCache);   // #5870: once per pass
  const runnerSeen = [];   // folder runners, decided once the plugin folders are known
  const agentDir = path.resolve(dir);
  const raw = [];
  const runRaw = new Set();
  const codeRaw = new Set();
  const unsafe = [];
  const sources = [];
  for (const s of configSources(agentDir, homes, home, { platform, managedDir: md, managedPrefsDir })) {
    // Review 2: a tier the guard itself rewrites during the pass (an agent folder's own settings) is never cached, so no
    // later scan in the pass could see it from before the rewrite.
    const r = s.failed ? { error: s.failed } : s.rewritten ? readJsonFile(s.file) : s.plist ? read.plist(s.file) : read.json(s.file);
    if (r.error) { if (!s.rewritten) unsafe.push(`${s.file} (could not be read: ${r.error}), so the commands in it are unknown`); }
    else if (!r.missing) sources.push({ ...s, json: r.json });
  }
  /* The settings env, which hooks see: a variable every tier that sets it agrees on is known; one set two ways, or to
     something other than a string, is not. (Every tier, other accounts' homes included: a hook defined in a home expands
     with THAT home's env, so a value only this agent's tiers agree on could be the wrong one. Disagreeing tiers fail
     closed: the hook is named.) #5774 route 5: another account's home's values are also kept apart (envOther), for a
     caller that must not read them as this agent's. */
  const agentHome = path.resolve(ownHome || path.join(home || require('os').homedir(), '.claude'));
  const realOfH = (x) => { try { return fs.realpathSync.native(x); } catch { return path.resolve(x); } };
  const envValues = new Map();
  const envOther = new Map();
  const envOwn = new Map();
  for (const s of sources.filter((x) => x.settings)) {
    const env = s.json && typeof s.json.env === 'object' && s.json.env ? s.json.env : {};
    // Review 4: by either spelling (a linked /var), as the folder-above tag is.
    const other = !!(s.home && path.resolve(s.home) !== agentHome && realOfH(s.home) !== realOfH(agentHome));
    for (const [k, v] of Object.entries(env)) {
      for (const target of other ? [envValues, envOther] : [envValues, envOwn]) {
        if (!target.has(k)) target.set(k, new Set());
        target.get(k).add(typeof v === 'string' ? v : '\0not a string');
      }
    }
  }
  const settingsEnv = {};
  for (const [k, vs] of envValues) if (vs.size === 1 && !vs.has('\0not a string')) settingsEnv[k] = [...vs][0];
  // #5774 route 5: every string value a tier gives a variable (the plugin folder variables below must cover each one,
  // not only the value the tiers agree on): this agent's tiers, and other accounts' homes apart.
  const strings = (m) => { const o = {}; for (const [k, vs] of m) o[k] = [...vs].filter((v) => v !== '\0not a string'); return o; };
  const settingsEnvOther = strings(envOther);
  const settingsEnvOwn = strings(envOwn);
  /* #5774 route 5: the plugin folders the three variables name: this agent's values (the caller's environment and shell
     files, and its own tiers) with relative cache and seed folders read from its folder, and other accounts' homes'
     absolute ones. Counted as covered below (review 2: a folder runner inside one is covered by its whole-folder deny). */
  const homeDir = home || require('os').homedir();
  const ownVals = {}, otherVals = {};
  for (const k of PLUGIN_VARS) {
    ownVals[k] = [...new Set([...(pluginVars[k] || []), ...(settingsEnvOwn[k] || [])])];
    // Review 21: only an ABSOLUTE value is the same folder in both; a relative one names a different folder per account, so it is kept (and named).
    otherVals[k] = (settingsEnvOther[k] || []).filter((v) => !(path.isAbsolute(v) && ownVals[k].includes(v)));
  }
  const otherRelative = [];
  const envKinds = [];
  const envPluginDirs = [...new Set([...pluginVarDirs(ownVals, agentDir, homeDir, true, [], envKinds), ...pluginVarDirs(otherVals, agentDir, homeDir, false, otherRelative, envKinds)])];
  // Review 12: each folder once (the same value in this agent's tiers and another account's), so no plugin is read twice.
  { const seenK = new Set(); for (let i = envKinds.length - 1; i >= 0; i--) { const k = envKinds[i].kind + '\0' + envKinds[i].dir; if (seenK.has(k)) envKinds.splice(i, 1); else seenK.add(k); } }
  for (const t of new Set(otherRelative)) unsafe.push(`${t} (a relative plugin folder another account's settings name, read from that account's agent folder, which Kosmos does not know)`);
  // Shell variables for reading the commands, not an environment for a child (so not engine/win32env.js's business).
  // Review 11: no PWD: a hook runs in the session's current folder, which the agent moves.
  // Review 9: the login's own name and temp folder, which hooks see unchanged.
  let login = {};
  try { const u = require('os').userInfo().username; login = { USER: u, LOGNAME: u }; } catch { login = {}; }
  const tmp = process.env.TMPDIR || require('os').tmpdir();
  /* kosmos#8451 review 2: every value any settings tier gives the keys that decide where Git Bash puts a POSIX path
     (CLAUDE_CODE_GIT_BASH_PATH, TMP, TEMP, PATH), each tried on its own by gitBashPaths: tiers that disagree still name
     every folder one of them would mean. */
  const gitBashTiers = [];
  // Review 3: any spelling of those keys (tmp, Path): Windows environment names are case-blind.
  for (const [k, vs] of envValues) if (GIT_BASH_ENV_KEYS.some((g) => g.toLowerCase() === k.toLowerCase())) for (const v of vs) if (v && v !== '\0not a string') gitBashTiers.push({ [k]: v });
  const baseVars = { ...settingsEnv, ...login, PATH: PATH_MARK, ...(home ? { HOME: home } : {}), CLAUDE_PROJECT_DIR: agentDir, ...(ownHome ? { CLAUDE_CONFIG_DIR: ownHome } : {}), [GIT_BASH_TIERS]: gitBashTiers };
  const take = (cmds, vars, where) => {
    for (const c of cmds) {
      if (c.tooDeep) { unsafe.push(`a config nested too deep for Kosmos to read (in ${where})`); continue; }
      // A server (program and args) starts in the project folder; a shell line in the session's current one.
      const r = pathsOfWords(wordsOf(c, vars), agentDir, vars, 0, null, !!c.server, true);
      raw.push(...r.paths);
      for (const p of r.runPaths) runRaw.add(p);
      for (const p of r.codePaths) codeRaw.add(p);
      for (const u of r.unsafe) unsafe.push(`${u} (in ${where}: a command whose script Kosmos cannot read)`);
      for (const x of r.runners) runnerSeen.push({ ...x, from: where });
    }
  };
  for (const s of sources) {
    // Review 18: one config that the reader chokes on is named, and every other config's scripts are still denied.
    try { const part = s.pick(s.json); if (part) take(commandsIn(part), baseVars, s.file); } catch (e) { unsafe.push(`${s.file} (its commands could not be read: ${(e && e.message) || e})`); }
  }
  /* Review 11: CLAUDE_CODE_SHELL_PREFIX in a settings env is a command Claude Code puts in front of every hook. */
  if (settingsEnv.CLAUDE_CODE_SHELL_PREFIX !== undefined) take([{ line: settingsEnv.CLAUDE_CODE_SHELL_PREFIX }], baseVars, 'the settings env (CLAUDE_CODE_SHELL_PREFIX)');
  else if (envValues.has('CLAUDE_CODE_SHELL_PREFIX')) unsafe.push('CLAUDE_CODE_SHELL_PREFIX (set two ways in the settings env, so the program every hook runs through is unknown)');
  /* kosmos#10020: on Windows, CLAUDE_CODE_GIT_BASH_PATH in a settings env is the bash every hook (and the start's login
     shell) runs IN. Each value any tier gives the key, in any spelling (Windows environment names are case-blind, and
     Claude Code applies its settings env that way), is checked with gitBashUnprotected; one the guard cannot protect is
     reported, whether or not it exists yet. A value that is not a string is reported too (Claude Code may still read
     one), as CLAUDE_CODE_SHELL_PREFIX's is. */
  if ((platform || process.platform) === 'win32') {
    /* Review 2/3: the same variable set in the Windows environment (what Claude Code's docs suggest for a Git that is not
       in the default place) reaches every agent too. An agent runs as a scheduled task, which gets the logon environment
       Windows builds from the registry, not the board's: so both the board's and the registry's values (gitBashRegistryValues,
       read now; a failed read is reported) are checked. Review 5: read only on a real Windows host (no PowerShell elsewhere:
       a test that passes platform win32 off Windows), and first, because it also names the Program Files folders. */
    let reg = { values: [], programFiles: [], failed: false };
    if (process.platform === 'win32') {
      try { reg = gitBashRegistryValues() || { values: [], programFiles: [], failed: true }; } catch { reg = { values: [], programFiles: [], failed: true }; }
    }
    for (const [k, vs] of envValues) {
      if (k.toLowerCase() !== 'claude_code_git_bash_path') continue;
      for (const v of vs) {
        if (v === '\0not a string') { unsafe.push(`${k} (not a plain path in the settings env, so the bash every hook runs in is unknown)`); continue; }
        const root = gitBashUnprotected(v, process.env, undefined, reg.programFiles);
        if (root) unsafe.push(`the bash every hook runs in (${k} ${v}) is installed in ${root}, which Kosmos cannot protect: its programs, libraries and start files there cannot all be named; use a Git installed under Program Files, or remove the setting`);
      }
    }
    if (reg.failed) unsafe.push('CLAUDE_CODE_GIT_BASH_PATH in this computer\'s environment (Kosmos could not read it, so the bash every hook runs in is unknown)');
    /* Review 5: a raw registry value holding %NAME% is expanded by Windows from the registry's own layers when the agent's
       logon environment is built (an agent can set the NAME too), never from the board's: reported as it stands. */
    for (const v of (reg.values || [])) if (typeof v === 'string' && v.includes('%')) unsafe.push(`the bash every hook runs in (CLAUDE_CODE_GIT_BASH_PATH ${v}, from this computer's environment) is built from other variables when an agent starts, so Kosmos cannot tell where it is`);
    for (const fromEnv of new Set([envGet(process.env, 'CLAUDE_CODE_GIT_BASH_PATH'), ...(reg.values || []).filter((v) => typeof v === 'string' && !v.includes('%'))])) {
      const envRoot = gitBashUnprotected(fromEnv, process.env, undefined, reg.programFiles);
      if (envRoot) unsafe.push(`the bash every hook runs in (CLAUDE_CODE_GIT_BASH_PATH ${fromEnv}, from this computer's environment) is installed in ${envRoot}, which Kosmos cannot protect: use a Git installed under Program Files, or remove the setting`);
    }
    /* kosmos#10023: when Claude Code does not USE a CLAUDE_CODE_GIT_BASH_PATH (none set, or every value it would get is one
       it ignores: empty, not a string, relative, not named bash or sh, or a file that does not exist; read from its binary,
       review 1. It does use a driveless or UNC value; this check counts those as not used, which only adds a report, and
       #10020's block above reports them anyway), it finds the bash itself: C:\Program Files\Git\bin\bash.exe, then C:\Program Files (x86)\Git\
       bin\bash.exe, then the first git (git.com, .exe, .bat or .cmd) on the agent's PATH. A Program Files one is judged as
       #10020 judges a set value. With neither present, the bash comes from the agent's PATH, which takes in folders the agent
       can write (a per-user Git, ~\.local\bin, WindowsApps) and which it can change before its next start: reported,
       whatever it is called and wherever it is now (fail closed). The value the agent gets is its settings env's when any
       tier sets the key (Claude Code applies that over its environment), else the registry's (its logon environment).
       Stated limit (review 3): the legacy env block in ~/.claude.json, which Claude Code also applies, is not read here
       (this file reads only its servers and helpers; the guard denies the agent that file). */
    const usable = (v) => typeof v === 'string' && /^[A-Za-z]:[\\/]/.test(v) && BASH_FILE.test(path.win32.basename(v.replace(/[\\/]+$/, '')))
      && (() => { try { return fs.statSync(v).isFile(); } catch { return false; } })();
    // Review 2: this agent's own settings tiers only; another account's home is not what this agent starts with.
    const settingsVals = [...envOwn].filter(([k]) => k.toLowerCase() === 'claude_code_git_bash_path').flatMap(([, vs]) => [...vs]);
    const candidates = settingsVals.length ? settingsVals : (reg.values || []);
    const used = candidates.length > 0 && candidates.every(usable);
    if (!used) {
      const pfBash = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'].find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
      if (pfBash) {
        const bad = gitBashUnprotected(pfBash, process.env, undefined, reg.programFiles);
        if (bad) unsafe.push(`the bash Claude Code finds by itself for every hook (${pfBash}) is installed in ${bad}, which Kosmos cannot protect: install Git for all users in the Program Files folder Windows protects on this computer, or set CLAUDE_CODE_GIT_BASH_PATH to a Git there`);
      } else {
        unsafe.push('the bash Claude Code finds by itself for every hook comes from the first git on the agent\'s PATH (no Git is installed for all users under Program Files). Your PATH decides which Git that is, and an agent can change your PATH before its next start, so Kosmos cannot protect it wherever that Git sits: install Git for all users, or set CLAUDE_CODE_GIT_BASH_PATH to a Git under Program Files');
      }
    }
  }
  /* A plugin folder is denied whole, so one that is the agent folder, a folder above it, the home or a config home would
     take the agent's own work away: named instead. */
  const never = new Set([...foldersFrom(agentDir), ...(home ? [path.resolve(home)] : []), ...homes.map((h) => path.resolve(h))]);
  const realOf = (d) => { try { return fs.realpathSync.native(d); } catch { return d; } };
  for (const d of [...never]) never.add(realOf(d));
  /* Review 7: the plugins inside the folders the variables name are read too: a CLAUDE_CODE_PLUGIN_DIRS entry is a plugin
     root (its hooks, servers and manifest, as an installed plugin's), and a cache or seed folder holds installed plugins
     and marketplaces as <home>/plugins does. Otherwise a hook there running a script outside the folder was missed. */
  // Review 10: once each (a cache folder set to <home>/plugins is that home's plugins folder, read once).
  const pluginFolders = [];
  const seenFolders = new Set();
  for (const pf of [...homes.map((h) => ({ folder: path.join(h, 'plugins'), home: h })),
    ...envKinds.filter((x) => x.kind === 'folder').map((x) => ({ folder: x.dir, home: agentHome }))]) {
    const k = realOf(pf.folder);
    if (seenFolders.has(k)) continue;
    seenFolders.add(k);
    pluginFolders.push(pf);
  }
  const installed = installedPlugins(homes, unsafe, pluginFolders, read.json);
  // A root is parsed for its commands here but denied (or named: too wide, the data folder, inside the agent's own, past
  // the cap) by the caller's own checks, so it is tagged and kept out of the installed plugins' list and filter.
  for (const x of envKinds.filter((k) => k.kind === 'root')) installed.push({ dir: x.dir, home: agentHome, id: path.basename(x.dir), envRoot: true });
  const plugins = installed.filter((p) => {
    if (p.envRoot) return true;
    const inside = [agentDir, realOf(agentDir)].some((d) => [p.dir, realOf(p.dir)].some((x) => x.startsWith(d + path.sep)));   // review 4: inside the agent folder
    if (!inside && !never.has(p.dir) && !never.has(realOf(p.dir))) return true;   // review 3: by its resolved path too, and never a config home
    unsafe.push(`the plugin ${p.id} (its folder ${p.dir} holds the agent's own work or a config home, so Kosmos does not deny it whole)`);
    return false;
  });
  /* Review 21: a command-sourced plugin's command (re-run once per session), and the commands of the marketplaces the
     plugins come from (known_marketplaces.json and each marketplace's own marketplace.json). */
  take(installed.sourceCommands, baseVars, 'the installed plugins record (sourceCommand)');
  for (const { folder } of pluginFolders) {
    const km = path.join(folder, 'known_marketplaces.json');
    const r = read.json(km);
    if (r.error) { unsafe.push(`${km} (could not be read: ${r.error}), so its marketplaces' commands are unknown`); continue; }
    if (r.missing || !r.json || typeof r.json !== 'object') continue;
    try { take(commandsIn(r.json), baseVars, km); } catch (e) { unsafe.push(`${km} (its commands could not be read: ${(e && e.message) || e})`); }
    for (const m of Object.values(r.json)) {
      if (!m || typeof m.installLocation !== 'string' || !path.isAbsolute(m.installLocation)) continue;
      const mf = path.join(m.installLocation, '.claude-plugin', 'marketplace.json');
      const mr = read.json(mf);
      if (mr.error) unsafe.push(`${mf} (could not be read: ${mr.error}), so its commands are unknown`);
      else if (!mr.missing) { try { take(commandsIn(mr.json), baseVars, mf); } catch (e) { unsafe.push(`${mf} (its commands could not be read: ${(e && e.message) || e})`); } }
    }
  }
  for (const p of plugins) {
    const vars = { ...baseVars, CLAUDE_PLUGIN_ROOT: p.dir, CLAUDE_PLUGIN_DATA: path.join(p.home, 'plugins', 'data', p.id.replace(/[^a-zA-Z0-9\-_]/g, '-')) };
    for (const f of pluginConfigFiles(p.dir, read.json)) {
      const r = read.json(f);
      if (r.error) unsafe.push(`${f} (could not be read: ${r.error}), so the commands in it are unknown`);
      // Review 15: a plugin's .mcp.json and .lsp.json hold servers (started in the project folder), with or without an
      // mcpServers key.
      else if (!r.missing) { try { take(commandsIn(r.json, [], 0, /\.(?:mcp|lsp)\.json$/.test(f)), vars, f); } catch (e) { unsafe.push(`${f} (its commands could not be read: ${(e && e.message) || e})`); } }
    }
  }
  /* Never a folder: `cd "$CLAUDE_PROJECT_DIR"` or `rg x ~/work` names one, and denying it would take the agent's own
     work away. A script is a file, or a path with nothing there yet (which the agent could create). */
  const files = [];
  for (const p of new Set(raw)) {
    let st = null;
    try { st = fs.statSync(p); } catch { st = null; }
    // Review 7: a folder an interpreter runs (node /srv, python3 ~/app, java -cp ~/lib) IS code; Kosmos does not deny a
    // folder whole, so it is named.
    if (st && st.isDirectory()) { if (codeRaw.has(p)) unsafe.push(`${p} (a folder a start-time command runs as code, which Kosmos does not deny whole)`); continue; }
    files.push(p);
  }
  /* Review 15: a folder runner is named wherever it runs, unless that folder is one the guard denies whole anyway (a
     plugin's own folder, a config home's code folders): then the code it reads there is covered. */
  // Each as written and where it really is (review 27: the real path of a runner's folder is compared below).
  const realDir = (d) => { try { return fs.realpathSync.native(d); } catch { return d; } };
  // envPluginDirs: every one is denied whole by the caller, already inside a folder denied whole, or NAMED there (too
  // wide, temp, inside the agent, uncarriable, past the cap): "covered or named", never a deny list (reviews 6 and 10).
  const coveredDirs = [...new Set([...covered, ...plugins.map((p) => p.dir), ...envPluginDirs].map((d) => path.resolve(d)).flatMap((d) => [d, realDir(d)]))];
  const inCovered = (w) => coveredDirs.some((d) => w === d || w.startsWith(d + path.sep));
  // Review 27: and where it really is, so a linked folder inside a covered one that points out is not covered by it.
  const isCovered = (w) => {
    if (w === UNKNOWN_RUN_CWD || !inCovered(w)) return false;
    let real = w;
    try { real = fs.realpathSync.native(w); } catch { /* absent: as written */ }
    return inCovered(real);
  };
  for (const x of runnerSeen) {
    if (isCovered(x.where)) continue;
    unsafe.push(`${x.say || runnerSay(x.name, x.place)} (in ${x.from})`);
  }
  return { files, runFiles: files.filter((f) => runRaw.has(f)), pluginDirs: [...new Set(plugins.filter((p) => !p.envRoot).map((p) => p.dir))], envPluginDirs, unsafe: [...new Set(unsafe)] };
}

module.exports = { startCommandScripts, shellWords, pathsOfWords, splitPathValue, gitBashPaths, gitBashRoot, gitBashRoots, gitBashUnprotected, gitBashRegistryValues, setGitBashRegistryReaderForTests, GIT_BASH_CONVERTS, GIT_BASH_TIERS, commandsIn, managedDir, HELPER_KEYS, CLAUDE_GLOBAL_CONFIG_SUFFIXES, PLUGIN_VARS, cachedReaders };
