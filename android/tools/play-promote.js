'use strict';
/**
 * kosmos#5793: move a versionCode that is ALREADY on one Google Play track (usually
 * internal) to another (usually production), with release notes, and build nothing.
 * play-upload.js always uploads a new bundle, so it cannot do this.
 *
 * It opens an edit, refuses unless the --from track holds the versionCode, points the
 * --track release at it, validates, and then either COMMITS or, under --dry-run,
 * DELETES the edit so nothing is published. Any failure deletes the edit. After a
 * commit it reads the track back through a fresh edit (deleted afterwards) and fails
 * unless the track names the versionCode.
 *
 * The service-account key is read only through `secrets-map.sh path <target>`, as
 * play-upload.js does, and the token and key are never handed to `log`.
 *
 * Run:
 *   node android/tools/play-promote.js --version-code <n> --notes-file <path>
 *        [--from internal] [--track production] [--name <release name>]
 *        [--language en-US] [--dry-run] [--package io.kosmos.app]
 *        [--key-target play-upload-service-account]
 */

const fs = require('node:fs');
const { mintToken, api, defaultResolveKeyPath, DEFAULTS } = require('./play-upload');

const NOTES_MAX = 500; // Play's limit for one language's release notes

function parseArgs(argv) {
  const o = {
    versionCode: null, notesFile: null, from: 'internal', track: 'production', name: null,
    language: 'en-US', dryRun: false, pkg: DEFAULTS.pkg, keyTarget: DEFAULTS.keyTarget,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    switch (a) {
      case '--version-code': o.versionCode = next(); break;
      case '--notes-file': o.notesFile = next(); break;
      case '--from': o.from = next(); break;
      case '--track': o.track = next(); break;
      case '--name': o.name = next(); break;
      case '--language': o.language = next(); break;
      case '--package': o.pkg = next(); break;
      case '--key-target': o.keyTarget = next(); break;
      case '--dry-run': o.dryRun = true; break;
      default: throw new Error(`unknown argument: ${a}`);
    }
  }
  if (!/^[0-9]+$/.test(o.versionCode || '')) throw new Error('--version-code <digits> is required');
  if (!o.notesFile) throw new Error('--notes-file <path> is required');
  if (o.from === o.track) throw new Error(`--from and --track are both ${o.track}`);
  return o;
}

function readNotes(file) {
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) throw new Error(`release notes in ${file} are empty`);
  if (text.length > NOTES_MAX) throw new Error(`release notes are ${text.length} characters; Play allows ${NOTES_MAX}`);
  return text;
}

/* Every versionCode named by any release on a track (a track GET's body). */
function codesOn(track) {
  return (track.releases || []).flatMap((r) => (r.versionCodes || []).map(String));
}

async function run(opts = {}) {
  const {
    argv = process.argv.slice(2),
    fetchImpl = globalThis.fetch,
    resolveKeyPath = defaultResolveKeyPath,
    now = Date.now,
    log = (m) => process.stdout.write(`${m}\n`),
    apiBase = DEFAULTS.apiBase,
  } = opts;

  const o = parseArgs(argv);
  const notes = readNotes(o.notesFile);
  const keyText = fs.readFileSync(resolveKeyPath(o.keyTarget), 'utf8');
  let key;
  try { key = JSON.parse(keyText); }
  catch { throw new Error(`service-account key for target ${o.keyTarget} is not valid JSON`); }
  if (!key.client_email || !key.private_key || !key.token_uri) {
    throw new Error('service-account key is missing client_email, private_key or token_uri');
  }

  const token = await mintToken({ key, fetchImpl, now });
  log(`authenticated as ${key.client_email}`);

  const editsUrl = `${apiBase}/androidpublisher/v3/applications/${encodeURIComponent(o.pkg)}/edits`;
  const trackUrl = (id, t) => `${editsUrl}/${encodeURIComponent(id)}/tracks/${encodeURIComponent(t)}`;
  const openEdit = async () => {
    const e = await api(fetchImpl, token, 'POST', editsUrl);
    if (!e.id) throw new Error('edits.insert returned no edit id');
    return e.id;
  };
  const deleteEdit = (id) => api(fetchImpl, token, 'DELETE', `${editsUrl}/${encodeURIComponent(id)}`);

  const editId = await openEdit();
  log(`opened edit ${editId}`);
  let committed = false;
  let failed = false;
  try {
    const from = await api(fetchImpl, token, 'GET', trackUrl(editId, o.from));
    if (!codesOn(from).includes(o.versionCode)) {
      throw new Error(`track ${o.from} does not hold versionCode ${o.versionCode} (it holds ${codesOn(from).join(', ') || 'none'})`);
    }
    const release = { status: 'completed', versionCodes: [o.versionCode], releaseNotes: [{ language: o.language, text: notes }] };
    if (o.name) release.name = o.name;
    await api(fetchImpl, token, 'PUT', trackUrl(editId, o.track), { body: { track: o.track, releases: [release] } });
    log(`set track ${o.track} to versionCode ${o.versionCode}, completed`);
    await api(fetchImpl, token, 'POST', `${editsUrl}/${encodeURIComponent(editId)}:validate`);
    log('edit validated');
    if (o.dryRun) return { editId, committed: false };
    await api(fetchImpl, token, 'POST', `${editsUrl}/${encodeURIComponent(editId)}:commit`);
    committed = true;
    log(`committed edit ${editId}`);
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    if (!committed) {
      try {
        await deleteEdit(editId);
        log(o.dryRun ? 'dry-run: edit deleted, nothing was published' : 'edit deleted, nothing was published');
      } catch (e) {
        // With an earlier error in flight, that error is the one to report; this only adds a line.
        if (!failed) throw e;
        log(`also could not delete edit ${editId}: ${e.message}`);
      }
    }
  }

  const readId = await openEdit();
  let shown;
  try { shown = codesOn(await api(fetchImpl, token, 'GET', trackUrl(readId, o.track))); }
  finally { await deleteEdit(readId); }
  if (!shown.includes(o.versionCode)) {
    throw new Error(`committed, but track ${o.track} reads back ${shown.join(', ') || 'none'}, not ${o.versionCode}`);
  }
  log(`read back: track ${o.track} holds versionCode ${o.versionCode}`);
  return { editId, committed: true, readBack: shown };
}

module.exports = { run, parseArgs, readNotes, codesOn, NOTES_MAX };

if (require.main === module) {
  run().then(
    () => { process.exit(0); },
    (e) => { process.stderr.write(`play-promote: ${e.message}\n`); process.exit(1); },
  );
}
