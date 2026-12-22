'use strict';
/**
 * Asks App Store Connect whether it would take a build with this version and build number, so a
 * refusal comes early (kosmos#11262). Apple refuses a version it has already approved (1.0 since 2026-12-10) and a
 * build number it has seen, and says so only at the upload, after a whole archive. Reads only; archive.sh --upload runs it.
 *
 *   node ios/tools/asc-open.js <key.p8> <key id> <issuer id> <bundle id> <version> <build>
 *
 * Exit 0: open. Exit 1: Apple would refuse it, with the reason. Exit 2: it could not be asked.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');

const API = 'https://api.appstoreconnect.apple.com';
/** Apple's states for a version that has not been approved, so it still takes builds. Any other state counts as approved. */
const NOT_APPROVED = new Set(['PREPARE_FOR_SUBMISSION', 'READY_FOR_REVIEW', 'WAITING_FOR_REVIEW', 'IN_REVIEW', 'REJECTED',
  'METADATA_REJECTED', 'DEVELOPER_REJECTED', 'INVALID_BINARY', 'WAITING_FOR_EXPORT_COMPLIANCE']);

/** Compares dotted versions by number: 1.10 is above 1.9, and 1.1 equals 1.1.0. */
function compareVersions(a, b) {
  const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** Why Apple would refuse this build, or null. `versions`: [{version, state}]; `builds`: the build numbers it has. */
function refusal({ version, build, versions, builds }) {
  const approved = versions.filter((v) => !NOT_APPROVED.has(v.state)).map((v) => v.version).sort(compareVersions).pop();
  if (approved !== undefined && compareVersions(version, approved) <= 0) {
    return `version ${version} is not above ${approved}, which Apple has already approved: raise MARKETING_VERSION in ios/Kosmos.xcodeproj/project.pbxproj, on every line that sets it`;
  }
  const newest = builds.map(Number).filter(Number.isFinite).reduce((m, n) => Math.max(m, n), 0);
  if (Number(build) <= newest) return `build ${build} is not above ${newest}, the newest build App Store Connect has: use ${newest + 1} or higher`;
  return null;
}

/** Reads the app's versions and its newest builds through `get(path)`, which returns the parsed JSON. */
async function read(get, bundle) {
  const apps = await get('/v1/apps?fields[apps]=bundleId&filter[bundleId]=' + encodeURIComponent(bundle));
  const app = (apps.data || []).find((a) => a.attributes.bundleId === bundle);
  if (!app) throw new Error(`this key sees no app with the bundle id ${bundle}`);
  const vs = await get(`/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=200&fields[appStoreVersions]=versionString,appVersionState`);
  const bs = await get(`/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=200&fields[builds]=version`);
  return { versions: vs.data.map((v) => ({ version: v.attributes.versionString, state: v.attributes.appVersionState })), builds: bs.data.map((b) => b.attributes.version) };
}

/** The short-lived signed token Apple's API takes, made from the team's key. */
function token(key, keyId, issuer) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = part({ alg: 'ES256', kid: keyId, typ: 'JWT' }) + '.' + part({ iss: issuer, iat: now, exp: now + 300, aud: 'appstoreconnect-v1' });
  return head + '.' + crypto.sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}

async function main([keyPath, keyId, issuer, bundle, version, build]) {
  if (!build) { console.error('usage: asc-open.js <key.p8> <key id> <issuer id> <bundle id> <version> <build>'); return 2; }
  if (!/^\d+(\.\d+)*$/.test(version) || !/^\d+$/.test(build)) { console.error(`asc-open: not one plain version and build number: ${JSON.stringify(version)} (${build})`); return 2; }
  let auth;
  // The error's own text is never printed: it can quote the key file.
  try { auth = 'Bearer ' + token(fs.readFileSync(keyPath), keyId, issuer); } catch { console.error('asc-open: the key file could not be read as a private key'); return 2; }
  try {
    const get = async (p) => {
      const r = await fetch(API + p, { headers: { authorization: auth }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`it answered ${r.status} for ${p}`);
      return r.json();
    };
    const why = refusal({ version, build, ...(await read(get, bundle)) });
    if (why) { console.error('asc-open: Apple would refuse this upload: ' + why); return 1; }
    console.log(`asc-open: App Store Connect is open for ${version} (${build})`);
    return 0;
  } catch (e) { console.error('asc-open: could not ask App Store Connect: ' + e.message + (e.cause && e.cause.code ? ` (${e.cause.code})` : '')); return 2; }
}

module.exports = { compareVersions, refusal, read, main };
if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
