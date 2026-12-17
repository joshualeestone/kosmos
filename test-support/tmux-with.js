'use strict';
/**
 * A stand-in tmux that carries its own settings (kosmos#11387).
 *
 * The supervisor gives `tmux new-session` only the variables a tmux server may keep, so a stand-in can no longer be
 * told where to record through the supervisor's environment. This writes a small script that sets `vars` and runs the
 * stand-in, and returns its path: pass that as the supervisor's tmux. What the stand-in starts gets them too.
 *
 * A value of undefined is left out. Each call makes its own script, so two runs never share one.
 */
const fs = require('node:fs');
const path = require('node:path');

const quoted = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

function tmuxWith(standIn, vars) {
  const file = path.join(fs.mkdtempSync(`${standIn}.run-`), 'tmux');
  const lines = Object.entries(vars).filter(([, v]) => v !== undefined).map(([k, v]) => `export ${k}=${quoted(v)}`);
  fs.writeFileSync(file, ['#!/bin/bash', ...lines, `exec ${quoted(standIn)} "$@"`].join('\n') + '\n', { mode: 0o755 });
  return file;
}

module.exports = { tmuxWith };
