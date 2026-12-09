'use strict';
/*
 * kosmos#10565: the chat bot of an agent moved from its own launcher to a Kosmos job.
 *
 * An agent that had its own launcher had its own chat bot: a state folder at ~/.claude/channels/discord-<name> (its
 * token in .env, its allowlist in access.json) and the launch flag that delivers chat messages as turns. A Kosmos job
 * carried neither, so the chat plugin (turned on in the account's own settings) fell back to the default folder, which
 * is another bot's.
 *
 * This decides it at every launch, from that folder alone, never from the launchd job: so no writer of the job
 * (register, a model change, an account move, a restart, an update's rewrite) can drop it.
 *   - the agent's own folder holds a .env: that folder, and the launch flag;
 *   - otherwise: the chat plugin off for this agent, so it never runs on another bot's folder.
 * The plugin off is one more key in the settings file the launch already passes (agentpermission.js), copied into a
 * file of this agent's own, so the launch still passes ONE --settings.
 */
const fs = require('node:fs');
const path = require('node:path');

const PLUGIN = 'discord@claude-plugins-official';
const CHANNELS = 'plugin:' + PLUGIN;
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function ownStateDir(session, home) {
  if (!NAME_OK.test(String(session || '')) || !home) return null;
  const dir = path.join(home, '.claude', 'channels', 'discord-' + session);
  try { return fs.statSync(path.join(dir, '.env')).isFile() ? dir : null; } catch { return null; }
}

function offSettingsPath(session) {
  return path.join(require('./store').ROOT, 'agent-chat', session + '.settings.json');
}

// The launch's settings for this agent: { settings: <path or null>, stateDir: <path or null>, channels: <bool> }.
function launchFor(opts) {
  const o = opts || {};
  const perm = require('./agentpermission');
  const stateDir = ownStateDir(o.session, o.home);
  if (stateDir) return { settings: perm.ensureSettings({ node: o.node }), stateDir, channels: true };
  if (!NAME_OK.test(String(o.session || ''))) return { settings: perm.ensureSettings({ node: o.node }), stateDir: null, channels: false };
  let base = {};
  try { const t = perm.settingsText({ node: o.node }); if (t) base = JSON.parse(t); } catch { base = {}; }
  const text = JSON.stringify(Object.assign({}, base, { enabledPlugins: Object.assign({}, base.enabledPlugins, { [PLUGIN]: false }) }), null, 2) + '\n';
  const file = o.file || offSettingsPath(o.session);
  try {
    let cur = null;
    try { cur = fs.readFileSync(file, 'utf8'); } catch { cur = null; }
    if (cur !== text) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      require('./securewrite').writeSecret(file, text, 0o600, { atomicOnly: true });
    }
    return { settings: file, stateDir: null, channels: false };
  } catch {
    return { settings: perm.ensureSettings({ node: o.node }), stateDir: null, channels: false };
  }
}

module.exports = { PLUGIN, CHANNELS, ownStateDir, offSettingsPath, launchFor };
