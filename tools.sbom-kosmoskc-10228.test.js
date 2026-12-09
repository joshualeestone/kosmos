'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10228 slice 2c: the SBOM (tools/lib/sbom.js) accepts app/bin/kosmos-kc, the keychain lock check, as a
 * first-party binary, and checks its source (native-kc/main.swift at the app commit) as it checks kosmos-se's: Apple
 * frameworks only, no conditional. The import reader is stood in for, except in the last test, which reads the real
 * file when swiftc is here.
 *
 *   node --test tools.sbom-kosmoskc-10228.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const sbom = require('./tools/lib/sbom');

const REAL = fs.readFileSync(path.join(__dirname, 'native-kc', 'main.swift'), 'utf8');
const ships = { files: [{ path: 'app/bin/kosmos-kc', sha256: 'a'.repeat(64) }] };
const showing = (src) => (repo, commit, file) => { if (file !== 'native-kc/main.swift') throw new Error('unexpected ' + file); if (src === null) throw new Error('missing'); return src; };
const imports = (mods) => () => mods;

test('#10228: a release shipping kosmos-kc passes when its source imports Apple frameworks only (Foundation, Security)', () => {
  assert.doesNotThrow(() => sbom.checkKcHelper(ships, showing(REAL), 'r', 'c', 'arm64-apple-macos13.5', imports(['Foundation', 'Security'])));
});

test('#10228: a non-Apple import, a missing source, or a conditional refuses; a release without kosmos-kc is not checked', () => {
  assert.throws(() => sbom.checkKcHelper(ships, showing(REAL), 'r', 'c', 'arm64-apple-macos13.5', imports(['Foundation', 'SomePackage'])),
    /native-kc\/main\.swift imports SomePackage/);
  assert.throws(() => sbom.checkKcHelper(ships, showing(null), 'r', 'c', 'arm64-apple-macos13.5', imports([])), /native-kc\/main\.swift is not in the app commit/);
  assert.throws(() => sbom.checkKcHelper(ships, showing('import Foundation\n#if DEBUG\n#endif\n'), 'r', 'c', 'arm64-apple-macos13.5', imports(['Foundation'])),
    /native-kc\/main\.swift has a conditional/);
  // CONTROL: no kosmos-kc in the manifest, nothing read (the stand-in would throw on any read).
  assert.doesNotThrow(() => sbom.checkKcHelper({ files: [{ path: 'app/bin/kosmos-se', sha256: 'a'.repeat(64) }] }, () => { throw new Error('read'); }, 'r', 'c', 't', () => { throw new Error('read'); }));
  // And kosmos-se's check does not read kosmos-kc's source: each helper is held to its own.
  assert.doesNotThrow(() => sbom.checkSeHelper(ships, () => { throw new Error('read'); }, 'r', 'c', 't', () => { throw new Error('read'); }));
});

const swiftc = spawnSync('/usr/bin/xcrun', ['--find', 'swiftc'], { encoding: 'utf8' });
test('#10228: the real native-kc/main.swift, read by the Swift compiler, imports only frameworks the SBOM knows', { skip: swiftc.status !== 0 ? 'needs xcrun swiftc' : false }, () => {
  const mods = sbom.swiftcImports(REAL, 'arm64-apple-macos' + fs.readFileSync(path.join(__dirname, 'tools', 'macos-floor'), 'utf8').trim(), 'native-kc/main.swift');
  assert.ok(mods.includes('Security'), mods.join(','));
  assert.doesNotThrow(() => sbom.checkKcHelper(ships, showing(REAL), 'r', 'c', 'arm64-apple-macos13.5', () => mods));
});
