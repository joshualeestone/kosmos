#!/usr/bin/env node
'use strict';
/*
 * kosmos#10565: print one Claude agent launch's chat settings for bin/agent-supervisor.sh, which runs this with Kosmos's
 * own node in place of agent-permission-config.js. Up to three lines, each only when it applies:
 *   settings=<path>   pass with --settings (it carries the permission hook, and the chat plugin off when the agent has
 *                     no chat folder of its own)
 *   state=<path>      the agent's own chat state folder, for DISCORD_STATE_DIR
 *   channels=<value>  pass with --channels
 * Always exits 0 and prints nothing on any failure, as agent-permission-config.js does.
 */
try {
  const r = require('./agentchat').launchFor({ session: process.argv[2], home: process.env.HOME, node: process.execPath });
  let out = '';
  if (r.settings) out += 'settings=' + r.settings + '\n';
  if (r.stateDir) out += 'state=' + r.stateDir + '\n';
  if (r.channels) out += 'channels=' + require('./agentchat').CHANNELS + '\n';
  process.stdout.write(out);
} catch { /* this launch goes without it */ }
process.exitCode = 0;
