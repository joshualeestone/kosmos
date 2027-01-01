'use strict';
/**
 * kosmos#10544 poolup slice c2b (plan section 1, SCAN RULES HASH): each module that decides what a backup stores
 * records the sha256 of its OWN source as it loads, so the scan rules hash describes the code actually running.
 * secretmask loads at board start, backupsnapshot at the first backup and backuppdf on first use: one read of every
 * file at one moment could describe files an update replaced under a process still running the old ones.
 *
 * record(filename)       called once at the top of a listed module with its __filename; reads the file then, inside a
 *                        try. A read that fails records null. Never throws.
 * scanRulesHash()        sha256 over the Node version and the recorded (name, hash) of every module in SCAN_RULES_MODULES, requiring any not
 *                        loaded yet first (so its hash exists); null if any is null or cannot be loaded. Never throws.
 * SCAN_RULES_MODULES     the explicit list (plan review 3 B1, B2: an explicit list, not a require closure).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCAN_RULES_MODULES = Object.freeze(['backupscan', 'backuppdf', 'backupoffice', 'backupformat', 'secretmask', 'knownsecrets', 'backupsnapshot']);
const recorded = new Map();   // resolved path -> hex or null (by path, so a file elsewhere with a listed name never
                              // stands in for the real module; plan review c2b 13 N2)
const pathOf = (name) => path.join(__dirname, `${name}.js`);

function hashFile(filename) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); } catch { return null; }
}
function record(filename) {
  try {
    const key = path.resolve(String(filename));
    if (!recorded.has(key)) recorded.set(key, hashFile(key));
  } catch { /* records nothing; scanRulesHash then reads null for it */ }
}
function scanRulesHash() {
  try {
    const h = crypto.createHash('sha256');
    // The scanners rely on V8 regex and zlib behaviour, so the Node version is part of the rules (plan review c2b 15 N3).
    h.update(`node\u0000${process.versions.node}\u0000`);
    for (const name of SCAN_RULES_MODULES) {
      if (!recorded.has(pathOf(name))) require(`./${name}`);
      const v = recorded.get(pathOf(name));
      if (typeof v !== 'string') return null;
      h.update(`${name}\u0000${v}\u0000`);
    }
    return h.digest('hex');
  } catch { return null; }
}
module.exports = { record, scanRulesHash, SCAN_RULES_MODULES, _recorded: recorded, _pathOf: pathOf };
