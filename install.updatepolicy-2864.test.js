'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#2864 (and #10082): the Kosmos app names who may update it.
 *
 * Once the app has run, macOS App Management lets only the app's own developer, or a signer it names, change
 * it. An update is made by the board's runtime/bin/node (engine/update.js beginInstall spawns run-setup from
 * process.execPath), and that node was signed by Node's own team, not ours, unless a cut signed it with ours
 * (KOSMOS_SIGN_NODE_OURS=1, kosmos#11865). So the app's Info.plist carries an NSUpdateSecurityPolicy that names Node's signer with identifier node, and our own team (for packages and the
 * app's own identifier) in case the key replaces the same-team default.
 *
 * The plist is built here the way tools/build-kosmos-bundle.sh builds the sealed bundle's (the same awk over
 * setup.sh's heredoc, the same two fills), so this reads the bytes a release ships, not a regex over the
 * source. On a Mac, plutil parses it: a key placed outside the top dict, or a malformed nesting, fails there.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const REPO = __dirname;
const SETUP = path.join(REPO, 'install', 'setup.sh');
const BUILD = fs.readFileSync(path.join(REPO, 'tools', 'build-kosmos-bundle.sh'), 'utf8');
// Node's own signing team (nodejs.org's Developer ID), and the identifier its node binary is signed with.
const NODE_TEAM = 'HX7739G8FX';
const NODE_IDENT = 'node';
// Our own team, read from where the build signs with it, and the app's own identifier.
const OUR_TEAM = (fs.readFileSync(path.join(REPO, 'tools', 'lib', 'signing-identity.sh'), 'utf8').match(/^KOSMOS_SIGN_TEAM_ID="([0-9A-Z]{10})"$/m) || [])[1];
const APP_IDENT = 'com.chaoskosmos.kosmos';
const POLICY = { AllowPackages: [OUR_TEAM], AllowProcesses: { [OUR_TEAM]: [APP_IDENT, NODE_IDENT], [NODE_TEAM]: [NODE_IDENT] } };

/** The sealed Info.plist, produced by the build's own two commands over setup.sh. */
function sealedPlist() {
  const awk = BUILD.match(/_plist="\$\(awk '([^']+)' "\$REPO\/install\/setup\.sh"\)"/);
  assert.ok(awk, 'tools/build-kosmos-bundle.sh no longer reads the Info.plist with the awk this test mirrors');
  const raw = execFileSync('awk', [awk[1], SETUP], { encoding: 'utf8' });
  assert.match(raw, /<key>CFBundleIdentifier<\/key><string>com\.chaoskosmos\.kosmos<\/string>/, 'the awk read nothing like the app plist');
  const floor = fs.readFileSync(path.join(REPO, 'tools', 'macos-floor'), 'utf8').trim();   // the build's fill
  return raw.replace(/\$MACOS_FLOOR_MAJOR\.\$MACOS_FLOOR_MINOR/, floor).replace(/\$ver</g, '0.0.0<');
}

test('#2864: the app plist\'s AllowPackages and AllowProcesses name exactly our own team and Node\'s signer with identifier node', () => {
  const plist = sealedPlist();
  assert.ok(!plist.includes('$'), 'the sealed plist would hold an unfilled $ value, which the build refuses');
  assert.equal((plist.match(/<key>NSUpdateSecurityPolicy<\/key>/g) || []).length, 1, 'expected exactly one NSUpdateSecurityPolicy');
  // Every key, team and identifier the policy names: our team (packages, the app, and node from kosmos#11865), and
  // Node's team with node.
  const block = plist.slice(plist.indexOf('<key>NSUpdateSecurityPolicy</key>'));
  const end = block.indexOf('</dict>\n  </dict>');
  assert.notEqual(end, -1, 'the policy block no longer ends with its two closing dicts at this indentation');
  const allow = block.slice(0, end);
  assert.ok(OUR_TEAM, 'tools/lib/signing-identity.sh no longer names KOSMOS_SIGN_TEAM_ID the way this test reads it');
  const keys = [...allow.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1]);
  const hint = 'the NSUpdateSecurityPolicy in install/setup.sh no longer matches; after a team switch see tools/lib/signing-identity.sh';
  assert.deepEqual(keys, ['NSUpdateSecurityPolicy', 'AllowPackages', 'AllowProcesses', OUR_TEAM, NODE_TEAM], hint);
  assert.deepEqual([...allow.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]), [OUR_TEAM, APP_IDENT, NODE_IDENT, NODE_IDENT], hint);
});

test('#2864: on a Mac, plutil parses the sealed plist and finds the policy inside the top dict', { skip: process.platform !== 'darwin' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'updpol-'));
  const file = path.join(dir, 'Info.plist');
  fs.writeFileSync(file, sealedPlist());
  execFileSync('/usr/bin/plutil', ['-lint', file], { stdio: 'ignore' });
  const json = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }));
  assert.deepEqual(json.NSUpdateSecurityPolicy, POLICY);
  assert.equal(json.CFBundleIdentifier, 'com.chaoskosmos.kosmos', 'the policy pushed the rest of the plist out of the top dict');
  assert.equal(json.LSUIElement, false);
});

test('#2864: the team the policy allows is the one the installed runtime node carries, where one is installed here', { skip: process.platform !== 'darwin' }, (t) => {
  // A Mac with a real install: read the runtime node's team. Elsewhere (CI) there is none to read, and the
  // constant above stands on the card's measurement (kosmos#2864, 12-26) and #10082's.
  const node = path.join(os.homedir(), '.local', 'share', 'kosmos', 'runtime', 'bin', 'node');
  if (!fs.existsSync(node)) { t.skip('no installed Kosmos runtime on this computer'); return; }
  // codesign -dv writes its description to stderr.
  const r = spawnSync('/usr/bin/codesign', ['-dv', node], { encoding: 'utf8' });
  const out = String(r.stderr || '') + String(r.stdout || '');
  const team = (out.match(/^TeamIdentifier=(\S+)$/m) || [])[1];
  if (!team) { t.skip('the installed runtime node carries no team (a local or ad-hoc build)'); return; }
  // Node's team, or ours once this computer installed a release whose node we signed (kosmos#11865 step 3).
  assert.ok([NODE_TEAM, OUR_TEAM].includes(team), `the installed runtime node's team ${team} is neither of the two the policy names for node`);
  assert.equal((out.match(/^Identifier=(\S+)$/m) || [])[1], NODE_IDENT);
});
