#!/usr/bin/env node
'use strict';
/*
 * kosmos#10565: print one Claude agent launch's chat settings for bin/agent-supervisor.sh, which runs this with Kosmos's
 * own node in place of agent-permission-config.js. Up to four lines, each only when it applies:
 *   settings=<path>   pass with --settings (the permission hook, and the chat plugin on or off for this agent)
 *   state=<path>      the chat state folder for DISCORD_STATE_DIR: the agent's own, or Kosmos's empty one
 *   channels=<value>  pass with --channels
 *   fallback=<why>    write or name: the shared permission file stands in, the plugin left as the account sets it
 * Always exits 0 and prints nothing on any failure, as agent-permission-config.js does.
 */
try {
  const r = require('./agentchat').launchFor({ session: process.argv[2], home: require('node:os').homedir(), node: process.execPath });
  let out = '';
  if (r.settings) out += 'settings=' + r.settings + '\n';
  if (r.paneState) out += 'state=' + r.paneState + '\n';
  if (r.channels) out += 'channels=' + require('./agentchat').CHANNELS + '\n';
  if (r.fallback) out += 'fallback=' + r.fallback + '\n';
  process.stdout.write(out);
} catch { /* this launch goes without it */ }
process.exitCode = 0;
