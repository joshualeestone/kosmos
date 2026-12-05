#!/usr/bin/env node
'use strict';
/* kosmos#9977 / #10086: the sign-in end dates of every Claude account on this machine. The reader is
 * engine/signindates.js (so it ships in the installed app, which has no tools/); this is the same command from a
 * checkout. Usage and output: see that file. */
process.exitCode = require('../engine/signindates').main(process.argv.slice(2));
