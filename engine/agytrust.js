'use strict';

/**
 * #3568: pre-answer Antigravity's folder-trust question for an agent's folder.
 *
 * Measured 2026-09-25 on Agent1s (agy 1.2.11, signed in): on every NEW folder agy stops at
 * "Do you trust the contents of this project?", even with --dangerously-skip-permissions, and it
 * has no launch flag to skip it (gemini has --skip-trust, grok --trust). It records the answer per
 * exact folder in ~/.gemini/antigravity-cli/settings.json as `trustedWorkspaces`; a subfolder of a
 * trusted folder is still asked. Without this, every new Antigravity agent sits on that question.
 *
 * The supervisor runs this before each launch (bin/agent-supervisor.sh, antigravity arm), the same
 * best-effort shape as ensure-launch-trust.js for Claude.
 *
 * It only ever ADDS the folder: every other setting is kept, and a settings file it cannot read
 * or that is not a JSON object is left alone (the prompt then shows, which is visible), never
 * rewritten.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

function settingsPath(home) {
  return path.join(home || os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');
}

function trustAgyFolder(dir, opts) {
  const home = opts && opts.home;
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return { ok: false, because: 'not an absolute folder' };
  // agy records the folder it runs in, which is the resolved path (a /tmp folder is /private/tmp).
  let real = dir;
  try { real = fs.realpathSync(dir); } catch { /* not created yet: record it as given */ }
  const file = settingsPath(home);
  let settings = {};
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return { ok: false, because: 'agy settings could not be read, so they were left alone' };
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return { ok: false, because: 'agy settings are not an object, so they were left alone' };
  }
  if (settings.trustedWorkspaces !== undefined && !Array.isArray(settings.trustedWorkspaces)) {
    return { ok: false, because: 'agy trustedWorkspaces is not a list, so it was left alone' };
  }
  const list = settings.trustedWorkspaces || [];
  if (list.includes(real)) return { ok: true, changed: false };
  const next = Object.assign({}, settings, { trustedWorkspaces: list.concat([real]) });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.kosmos-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return { ok: true, changed: true };
}

module.exports = { trustAgyFolder, settingsPath };

// The supervisor calls this as a script: node agytrust.js <folder>. Best-effort, always exit 0.
if (require.main === module) {
  try { trustAgyFolder(process.argv[2]); } catch { /* the prompt shows instead */ }
  process.exit(0);
}
