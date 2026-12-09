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
 * The plugin on or off is one more key in the settings file the launch already passes (agentpermission.js), copied into
 * a file of this agent's own, so the launch still passes ONE --settings.
 */
const fs = require('node:fs');
const path = require('node:path');

const PLUGIN = 'discord@claude-plugins-official';
const CHANNELS = 'plugin:' + PLUGIN;
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

// The chat plugin's folder of every bot's state (each agent's discord-<name> and the shared default), which the
// token-only guard covers whole (setup-assistant.js, kosmos#10590).
function channelsDir(home) { return path.join(home, '.claude', 'channels'); }

function ownStateDir(session, home) {
  if (!NAME_OK.test(String(session || '')) || !home) return null;
  const dir = path.join(channelsDir(home), 'discord-' + session);
  try { return fs.statSync(path.join(dir, '.env')).isFile() ? dir : null; } catch { return null; }
}

// Kosmos's own folder for these files, which the token-only guard covers whole (setup-assistant.js).
function chatDir() { return path.join(require('./store').ROOT, 'agent-chat'); }
function agentSettingsPath(session) { return path.join(chatDir(), session + '.settings.json'); }
// The chat folder an agent with no bot of its own is pointed at: Kosmos's, never holding a .env, so if the plugin still
// starts (a fallback below) it keeps its files here, not in the plugin's own install folder.
function noBotDir() { return path.join(chatDir(), 'no-chat-bot'); }
// Made 0700, and tightened to 0700 when it already exists (mkdirSync leaves an existing folder's mode alone).
function privateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(dir, 0o700);
}

// The launch's settings for this agent: { settings: <path or null>, stateDir: <its own folder or null>, paneState:
// <the folder its pane is given>, channels: <bool>, fallback: 'write' or 'name' when the shared file stands in,
// because its own could not be written or its name is not plain (the plugin is then left as the account sets it) }.
// For a plain agent name it writes the agent's own copy of the permission file with the plugin set on or off, so the answer
// does not depend on what the account's own settings say (an account move changes those); with no permission hook to
// copy, that file holds the plugin key alone. Any other name, or a file that cannot be written, gets the shared file.
function launchFor(opts) {
  const o = opts || {};
  const perm = require('./agentpermission');
  const stateDir = ownStateDir(o.session, o.home);
  try { privateDir(chatDir()); } catch { /* the settings write below says whether it could be used */ }
  let paneState = stateDir;
  if (!paneState) {
    paneState = noBotDir();
    try { privateDir(paneState); } catch { /* still named */ }
  }
  // A name that is not plain (create.js never makes one) gets the shared permission file only.
  if (!NAME_OK.test(String(o.session || ''))) return { settings: perm.ensureSettings({ node: o.node }), stateDir: null, paneState, channels: false, fallback: 'name' };
  let base = {};
  try { const t = perm.settingsText({ node: o.node }); if (t) base = JSON.parse(t); } catch { base = {}; }
  const text = JSON.stringify(Object.assign({}, base, { enabledPlugins: Object.assign({}, base.enabledPlugins, { [PLUGIN]: !!stateDir }) }), null, 2) + '\n';
  const file = o.file || agentSettingsPath(o.session);
  try {
    let cur = null;
    try { cur = fs.readFileSync(file, 'utf8'); } catch { cur = null; }
    if (cur !== text) {
      privateDir(path.dirname(file));
      require('./securewrite').writeSecret(file, text, 0o600, { atomicOnly: true });
    }
    return { settings: file, stateDir, paneState, channels: !!stateDir };
  } catch {
    return { settings: perm.ensureSettings({ node: o.node }), stateDir, paneState, channels: !!stateDir, fallback: 'write' };
  }
}

module.exports = { PLUGIN, CHANNELS, channelsDir, ownStateDir, chatDir, agentSettingsPath, noBotDir, launchFor };
