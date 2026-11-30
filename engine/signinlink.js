'use strict';
/**
 * kosmos#9481: the Claude sign-in link that finishes by itself, taken from Claude's own opener on Windows.
 *
 * Claude Code 2.1.332 prints a short link (it ends in a code to paste) and gives the program named in BROWSER the full
 * one, whose callback is its own localhost port (MEASURED on a hosted Windows runner, 2026-11-30). So the sign-in names
 * Kosmos's shipped `bin\kosmos.exe` there (a forwarder to kosmos-cli.js, kosmos#8770) and gives it the name of a one-use
 * pipe: the CLI writes the link to it, and the board opens it as it opens the page itself (engine/win32signin.js).
 *
 * 📌 THE LINK IS A LIVE SIGN-IN. It is never logged or returned in an error. Outside this process it is on kosmos.exe's
 * command line (Claude puts it there for any opener), in that program's argument file until the CLI deletes it, and in
 * the pipe, which takes one link and one connection at a time. Its name is 128 random bits, though any account here can
 * list pipe names; a place held by someone else ends in the printed link, not in a link of theirs (it is checked).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const PIPE_VAR = 'KOSMOS_SIGNIN_PIPE';
const MAX_LINK_CHARS = 8192;
const DELIVER_MS = 2000;

/* The address of a pipe name: a Windows named pipe, or (a test's host) a socket under `dir`. */
function addressFor(name, platform = process.platform, dir = null) {
  if (!/^kosmos-signin-[0-9a-f]{32}$/.test(String(name))) return null;
  return platform === 'win32' ? '\\\\.\\pipe\\' + name : path.join(dir || require('node:os').tmpdir(), name);
}

/** The program to name in BROWSER: the zip's signed kosmos.exe, or null (a source checkout, an older build). */
function openerProgram({ cliDir = require('./win32launch').agentCliDir(), exists = fs.existsSync } = {}) {
  if (!cliDir) return null;
  const exe = path.join(cliDir, 'kosmos.exe');
  return exists(exe) ? exe : null;
}

/** Listen for one link. Resolves { env, link, close } once listening, or null when it cannot. `link` resolves the text, or null when closed first. */
function listen({ program, dir = null } = {}) {
  return new Promise((resolve) => {
    if (!program) { resolve(null); return; }
    const name = 'kosmos-signin-' + crypto.randomBytes(16).toString('hex');
    let give;
    const link = new Promise((r) => { give = r; });
    const sockets = new Set();
    const server = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      let text = '';
      socket.setEncoding('utf8');
      socket.setTimeout(DELIVER_MS, () => socket.destroy());   // one that says nothing must not hold the only place
      socket.on('data', (d) => { text += d; if (text.length > MAX_LINK_CHARS) { text = ''; socket.destroy(); } });
      socket.on('end', () => { const got = text.trim(); socket.end(); if (got) { give(got); close(); } });
      socket.on('error', () => { /* a writer that went away: the printed link is the fallback */ });
    });
    server.maxConnections = 1;
    function close() {
      give(null);
      try { server.close(); } catch { /* not listening */ }
      for (const s of sockets) s.destroySoon ? s.destroySoon() : s.destroy();
    }
    server.on('error', () => { give(null); resolve(null); });
    server.listen(addressFor(name, process.platform, dir), () => resolve({ name, env: { BROWSER: program, [PIPE_VAR]: name }, link, close }));
    server.unref();
  });
}

/** The CLI's half: hand `link` to the board that is listening on `name`. Resolves whether it was sent. Never throws. */
function deliver(name, link, { dir = null } = {}) {
  return new Promise((resolve) => {
    const address = addressFor(name, process.platform, dir);
    if (!address || !/^https:\/\/\S+$/.test(String(link)) || String(link).length > MAX_LINK_CHARS) { resolve(false); return; }
    let done = false;
    const finish = (ok) => { if (!done) { done = true; clearTimeout(timer); socket.destroy(); resolve(ok); } };
    const socket = net.connect(address, () => socket.end(String(link)));
    const timer = setTimeout(() => finish(false), DELIVER_MS);
    socket.on('close', (failed) => finish(!failed));
    socket.on('error', () => finish(false));
    socket.resume();
  });
}

module.exports = { PIPE_VAR, openerProgram, listen, deliver };
