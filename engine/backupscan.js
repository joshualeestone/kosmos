/**
 * kosmos#5535 (E0.6, Enterprise backup) slice 3, its first pure part: what may leave the Mac in a backup.
 * Design v2 / v2.1 on #5535: "never credentials", enforced twice, and REDACT IN PLACE rather than drop, so a
 * transcript with one pasted token keeps its content. FAIL CLOSED: a file that cannot be checked is skipped and
 * recorded by name, never stored unchecked.
 *
 *  1. By path: a deny-list of credential-shaped paths (env files, keys and keystores, provider and tool auth
 *     files, cloud and package-manager credentials, Terraform state, Kosmos's own secrets folder and key and token
 *     stores, git internals, browser profile stores), and compressed containers, whose contents cannot be scanned.
 *  2. By content: the scan, reusing engine/secretmask.js (the hardened detector the setup guide relies on),
 *     never a second set of patterns.
 *     - Compressed bytes (zip, gzip, zlib, bzip2, xz, zstd, 7z, a git pack, a PDF with Flate streams) are skipped
 *       by their magic, whatever the file is called: a scan cannot read deflated bytes. A PNG's deflated text
 *       (zTXt, and iTXt with its compression flag) is the exception: it is inflated and read (kosmos#10784).
 *     - UTF-16 text (a BOM, or every other byte NUL) is decoded and scanned as text, and written back in the
 *       same encoding when something is removed.
 *     - Other text: PEM and PGP private-key blocks are cut whole first (they span lines), then the whole text
 *       is masked. When secretmask withholds it (its known-secret search could not finish), the file is skipped:
 *       no fallback, because every partial pass loses detection secretmask has across lines.
 *     - Binary: stored only if scans of its bytes as Latin-1, and with NULs removed, find nothing.
 *  3. FINAL CHECK, whatever path decided the file: the bytes about to be stored are scanned again RAW (as Latin-1,
 *     and with NULs removed). Anything key-shaped left, or a scan that cannot finish, skips the file. Every view a
 *     decode can get wrong (a UTF-32 BOM read as UTF-16, a false BOM in front of ASCII, NUL-interleaved text after
 *     the first 8 KiB) leaves the raw bytes readable here, so "nothing key-shaped is stored" holds by construction.
 *  4. By real path: the walker's check that a file's real path (symlinks resolved) stays inside the work
 *     Kosmos, so a link cannot sweep ~/.ssh in.
 *
 * KNOWN, TESTED LOSS when something is removed: secretmask rewrites the text it masks, so a redacted file also
 * loses invisible format characters (a UTF-8 BOM, zero-width joiners, soft hyphens), and its split-key logic can
 * take the word and line break after a masked key with it, and its long_token pattern rewrites long path-like runs in
 * ordinary text (review round 9: 228 of 6,833 repo files changed, e.g. a long plan-file name became a mark). Over-
 * redaction is the safe direction; exempting paths could leak a token in a path segment. A file where nothing
 * fires is stored byte for byte.
 *
 * What is recorded: per file, the action, and for a redaction the kinds and counts of what was removed. Never a
 * value, and never where in the file it sat (a position plus the file is a hint at the value).
 */
require('./sourcehash').record(__filename);   // kosmos#10544 c2b: this file decides stored bytes (scan rules hash)
const path = require('path');
const zlib = require('zlib');
const { mask, maskUncached, WITHHELD, UNCHECKED, MASK_TEXT_MAX } = require('./secretmask');
/* kosmos#10787: the backup leaves a whole file out on a false alarm, so it reads plain URL paths, slugs and commit ids as
   text, not keys (secretmask plainShape); every named key rule still applies. */
const PLAIN = { plain: true };
const { officeScan, OFFICE_EXTS } = require('./backupoffice');
const OFFICE_ENDING = new RegExp(`\\.(${OFFICE_EXTS.join('|')})$`, 'i');

const CONFIGISH = '(json|ya?ml|toml|ini|txt|conf|cfg|xml|properties|csv)';
// Credential-shaped paths, matched case-insensitively on a forward-slash relative path.
// Templates hold placeholders, not secrets: kept (the final content check still runs on them).
const TEMPLATE = /\.(example|sample|template|dist)$/i;
// #5686 (measured on a real data root): Kosmos's own credential stores outside its secrets folder. The data root is
// inside a named world, so a world snapshot walks past these: per-agent board tokens (engine/sendertoken.js), the
// supervisor's launch secrets (bin/agent-supervisor.sh), each agent's Kosmos+ community key (engine/communitysend.js
// keysFile), this board's sealing key and room keys (engine/fedseal.js), the Mac's tunnel signing keys (mac_key, and
// mac_identity, which holds mac_key beside mac_id: kosmos-relay crates/tunnel/src/setup.rs IDENTITY_FILE, #5871;
// engine/remote.js; install_key, the connector: kosmos-relay crates/tunnel/src/assistant.rs), the phone notify-only
// token (engine/phonenotify.js) and a provider account's API key file (claudeaccounts, geminiaccounts, grokaccounts).
// 🔑 The content scan stores several of these as they are (measured: mac_key, phone-notify.json), so the NAME is the
// only defence, and a copy under a name a writer, editor or Finder gives it must be denied too. So each store name
// is matched as a TOKEN anywhere in a file name, in ANY folder: bounded on both sides by the start or end of the
// name or by a character that is not an ASCII letter or digit (STORE_NAME; a non-ASCII letter counts as a boundary,
// which only over-skips). That denies `.mac_key.tmp-9`, `mac_key copy`,
// `#board.token#` and `remote copy/mac_key`, while `keyboard.tokens.csv` or `imac_keyboard.md` are ordinary. A store
// FOLDER is matched the same way, as a token in a folder name (`sendertokens.bak/`, `old sendertokens/`,
// `communitysend copy/`), and in a community folder any file named with the token `keys` is a key file
// (`keys.json`, `keys.bak.json`). Cost, on the safe side: a person's own file or folder whose name holds one of these
// store names as a whole token (`mac_key-notes.md`, `chats/mac_key-chat.jsonl`, a project's own `communitysend/keys.json`,
// a keys file under any folder named with the token such as `projects/communitysend-notes/keys.json`, a person's
// `projects/undo/blobs/README.md` or `src/undo-stack/blobs/a.js`, any `phone-notify.*` file such as `src/phone-notify.js`,
// a `restore-key.*` file such as `docs/restore-key.md`, a `*.key.json` file in a folder named with the token `handover`,
// and a `pairing.*` file directly in a folder named with the token `remote`, such as `src/remote/pairing.ts`). A digit
// run glued onto the FRONT of a store name (`2mac_key`) is not a copy shape any writer makes, and is not covered.
// A run of digits glued onto the name counts as a copy too (`mac_key2`, `undo2/`).
const TOKEN = (name) => `([^/]*[^a-z0-9/])?${name}\\d*([^a-z0-9/][^/]*)?`;
const STORE_NAME = (name) => new RegExp(`(^|\\/)${TOKEN(name)}$`, 'i');
const STORE_FOLDER = (name) => new RegExp(`(^|\\/)${TOKEN(name)}\\/`, 'i');
/* Two tests rather than one pattern with `(.*\/)?` in it, which is quadratic on a path repeating the folder. (Each
   TOKEN pattern is quadratic within one long segment; pathDecision refuses a segment over MAX_SEGMENT first.) */
const COMMUNITY_DIR = STORE_FOLDER('communitysend');
const KEYS_FILE = STORE_NAME('keys');
const HANDOVER_DIR = STORE_FOLDER('handover');
const PAIRING_FILE = STORE_NAME('pairing');
const REMOTE_DIR = new RegExp(`(^|\\/)${TOKEN('remote')}\\/$`, 'i');
const KOSMOS_STORES = [
  [STORE_FOLDER('sendertokens'), 'Kosmos agent tokens'],
  [STORE_FOLDER('launch-secrets'), 'Kosmos launch secrets'],
  [{ test: (p) => COMMUNITY_DIR.test(p) && KEYS_FILE.test(p) }, 'Kosmos+ community agent keys'],
  [STORE_NAME('fed-seal-(key|rooms)'), 'Kosmos room sealing keys'],
  // kosmos#11288: the keys a restore or a hand-over is received with (engine/restorekey.js, engine/handoverrecv.js). The
  // data root goes through an allowlist that names neither (backupboard.js); this is the second lock.
  // .tmp: handoverrecv writes a key under a temporary name first, and a crash there would leave it.
  [STORE_NAME('restore-key'), 'Kosmos restore key'],
  [{ test: (p) => HANDOVER_DIR.test(p) && /\.key\.json|(^|\/)\.[^/]+\.[0-9a-f]+\.tmp$/i.test(p) }, 'Kosmos hand-over keys'],
  [STORE_NAME('board\\.token'), 'Kosmos board token'],
  [STORE_NAME('(mac_key|mac_identity|install_key)'), 'Kosmos Mac signing key'],   // #5871: mac_identity holds mac_key too
  [STORE_NAME('phone-notify'), 'Kosmos phone notify token'],
  // kosmos#9852: the browsers trusted to skip the second step on this computer (engine/stepup.js). Hashes, not cookies,
  // but a restore onto another computer must not carry them: there it would only ask once more.
  [STORE_NAME('remote-stepup-trusted'), 'Kosmos trusted-browser sign-in state'],
  [STORE_NAME('\\.?kosmos-[a-z0-9]+-apikey'), 'provider API key'],
  // engine/undo.js keeps a copy of every file an agent edits, under a hash (undo/blobs/<sha256>) or behind a hash prefix
  // (undo-saved/<stamp>/<sha16>-<name>), so no name rule can see a key or .env inside. The files themselves are backed
  // up at their own paths; the cost is that a version the person undid is not in the backup.
  [new RegExp(`(^|\\/)${TOKEN('undo')}\\/blobs\\/`, 'i'), 'Kosmos undo copies (the files are backed up at their own paths)'],
  // undo's in-place temp beside the file it restores (engine/undo.js), which briefly holds the old version.
  [STORE_NAME('\\.kosmos-undo-[0-9a-z]+'), 'Kosmos undo copies (the files are backed up at their own paths)'],
  // Kosmos's other key files, so they too are judged before the template exemption: the tunnel's TLS key and its
  // device key (DER binary, which the content scan cannot read), and the Windows channel's key folder (engine/win32channel.js).
  // The generic .key rule already denies them under their own names; this adds `tls.key.example` and the like.
  [STORE_NAME('signin-device\\.key'), 'Kosmos Mac signing key'],
  [STORE_NAME('tls\\.key'), 'Kosmos tunnel TLS key'],
  // The connector's pairing state (kosmos-relay crates/tunnel/src/pairing.rs, pairing.json): during a pairing round it
  // holds this computer's own nonce before it is revealed, which is what keeps the comparison honest. (pending.json
  // is kept: its match codes are shown on both screens, are only meaningful during that round, and authorise nothing.)
  // Narrower than the other stores: only directly inside a folder
  // named with the token `remote` (the connector's state folder; one moved by AGENT_WORKFORCE_TUNNEL_STATE under another
  // name is not covered). Two linear tests, as for the community keys. The connector's other files are kept: account
  // (the verified account name, not the signed token), peers.json (public keys), devices.json, mac_id.
  [{ test: (p) => PAIRING_FILE.test(p) && REMOTE_DIR.test(p.slice(0, p.lastIndexOf('/') + 1)) }, 'Kosmos pairing state'],
  // Kosmos's secrets folder (tokendoor's env/, githubdevice's and cloudflare's tokens), copied or renamed like any other
  // store. Keyed on what is inside it too, so a person's own trade-secrets/ folder of notes is kept, except an env/
  // subfolder in it or a github or cloudflare token file directly in it.
  [new RegExp(`(^|\\/)${TOKEN('secrets')}\\/(env\\/|(github|cloudflare)\\.token)`, 'i'), 'Kosmos secrets folder'],
  [STORE_FOLDER('win32-channel'), 'Kosmos Windows channel keys'],
  [STORE_FOLDER('undo-saved'), 'Kosmos undo copies (the files are backed up at their own paths)'],
];

/* kosmos#10780: Word, Excel, PowerPoint and OpenDocument endings are not in this rule. scanFile opens such a file with
   engine/backupoffice.js, which takes it byte for byte or refuses it with a reason; every other zip is still refused. */
/* The one name rule about what a file IS rather than what it holds. kosmos#10157: "Download my Kosmos" waives it (and
   only it, by identity) for files the board's Files pages already hand out unscanned; see pathDecision's opts. */
const COMPRESSED_NAME = [/\.(zip|gz|tgz|bz2|xz|7z|rar|zst|lz4|dmg|jar|war|whl|apk|ipa|epub|pages|numbers)$/i, 'compressed container (contents cannot be scanned)'];

const DENY = [
  [/(^|\/)\.env(\.[^/]*)?$/i, 'environment file'],
  [/(^|\/)\.envrc$/i, 'environment file'],
  [/(^|\/)[^/]+\.env$/i, 'environment file'],
  [/\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|keychain|keychain-db|ppk|gpg|asc|ovpn|tfstate|tfstate\.backup|tfvars|secret|token)$/i, 'key, keystore, state or secret file'],
  [/(^|\/)(authorized_keys|\.terraformrc|\.dockercfg|\.my\.cnf|logins\.json|key4\.db|cookies\.sqlite|\.(bash|zsh|sh|python|node_repl|psql|mysql)_history|\.histfile)$/i, 'credential or history file'],
  [/(^|\/)service[-_]?account[^/]*\.json$/i, 'service account key'],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i, 'ssh key'],
  [/(^|\/)\.(ssh|gnupg|aws|azure|kube|docker|m2|terraform\.d)\//i, 'credential folder'],
  [/(^|\/)(\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.pgpass|\.htpasswd|\.vault-token|\.boto|\.s3cfg|\.yarnrc\.yml|pip\.conf|rclone\.conf|kubeconfig)$/i, 'credential file'],
  [/(^|\/)\.git\//i, 'git internals (objects and packs carry every committed secret; config carries remote tokens)'],
  [/(^|\/)\.git$/i, 'git internals'],
  [/(^|\/)\.config\/(gh|gcloud|hub|rclone|op|doctl)\//i, 'tool auth folder'],
  // An extra account's ~/.claude-<label>, and a forgotten one renamed .removed-claude-<label> (engine/accounts.js), which
  // keeps its sign-in file.
  [/(^|\/)\.(removed-)?claude(-[^/]*)?\/\.credentials\.json$/i, 'provider sign-in'],
  [/(^|\/)\.(removed-)?(codex|gemini|grok)(-[^/]*)?\/(auth|oauth_creds|credentials)[^/]*$/i, 'provider sign-in'],
  // Codex keeps MCP OAuth refresh tokens in $CODEX_HOME/.credentials.json where no keyring is available, and Kosmos
  // puts each Codex agent's home in its data root (engine/codexruntime.js, codex-homes/<session>); Gemini keeps MCP
  // tokens in mcp-oauth-tokens.json. A dotted .credentials.json is a credential wherever it sits.
  [/(^|\/)\.credentials\.json$/i, 'provider sign-in'],
  [/(^|\/)mcp-oauth-tokens[^/]*\.json$/i, 'provider sign-in'],
  [new RegExp(`(^|\\/)(credentials?|secrets?|tokens?|auth)(\\.[a-z0-9]+)*\\.${CONFIGISH}$`, 'i'), 'credential-named config file'],
  [/(^|\/)(credentials?|secrets?)$/i, 'credential-named file'],
  [/(^|\/)client_secret[^/]*\.json$/i, 'OAuth client secret'],
  [/(^|\/)secrets\//i, 'secrets folder'],
  [/(^|\/)(cookies|login data|web data|local state)(-journal)?$/i, 'browser profile store'],
  COMPRESSED_NAME,
];

/** Decide by path alone. Returns { include: true } or { include: false, why }. rel uses '/' or the OS separator.
 *  opts.compressedOk (kosmos#10157): the compressed-container NAME rule is not applied, here or to a temp copy's
 *  origins; every other rule is. The caller then owes its own check that the bytes are compressed (see compressed). */
function pathDecision(rel, opts) {
  const deny = opts && opts.compressedOk ? DENY.filter((r) => r !== COMPRESSED_NAME) : DENY;
  if (typeof rel !== 'string' || !rel || rel.includes('\0')) return { include: false, why: 'unusable path' };
  const p = rel.split(path.sep).join('/');
  if (p.startsWith('/') || p.split('/').includes('..')) return { include: false, why: 'path outside the work Kosmos' };
  // A deliberately loose cap, far above any real file name (filesystems stop at 255 characters or bytes), so it never
  // refuses a legal name in any script. Refused before any pattern runs, so a hostile segment cannot make the token
  // patterns below take more than bounded time.
  if (p.split('/').some((seg) => seg.length > MAX_SEGMENT)) return { include: false, why: 'a name too long to check' };
  // Kosmos's own stores are judged BEFORE the template exemption (so are Kosmos's secrets/env/ and its github and
  // cloudflare token files, by the secrets-folder store rule; a template of any other file in a secrets/ folder is
  // still kept by the exemption): `mac_key.example` or `board.token.sample` is a copy
  // of a key the content scan cannot see, never a template.
  for (const [re, why] of KOSMOS_STORES) if (re.test(p)) return { include: false, why };
  if (TEMPLATE.test(p)) return { include: true };
  for (const [re, why] of deny) if (re.test(p)) return { include: false, why };
  const origins = tempOrigins(p);
  if (origins === null) return { include: false, why: 'a temp or backup copy with a name too long to check' };
  for (const origin of origins) {
    for (const [re, why] of deny) if (re.test(origin)) return { include: false, why: `${why} (a temp copy being written)` };
  }
  return { include: true };
}

/* #5686 review 3: a writer's temp copy is named AROUND the file it replaces, so a rule anchored on the end of the
   name never sees it: `.tls.key.tmp` (the connector's atomic writes), `auth.json.kosmos-<pid>-t<n>-...tmp`
   (engine/securewrite.js), `signin-device.key.new-<pid>-<hex>`, an editor's `.id_rsa.swp` or `id_rsa~`, a download's
   `id_rsa (1)`. So a COPY-SHAPED name (see COPY_SHAPED) is also judged as every name it could be a copy of: each
   leading run of it up to a '.', '-', '_', '~' or space, with and without a leading dot. A tail after the ending (a pid,
   a random suffix, glued on or after a separator: `.tmp-k3j9z`, `.tmpk3j9z`, `.bak2`) is accepted when it carries a
   digit anywhere, so `secrets.new-approach.md` is ordinary.
   What this does NOT cover, said so nobody reads it as complete: a copy whose ending is not in COPY_SHAPED, and a copy
   named IN FRONT of its origin (emacs `#id_rsa#` and `.#id_rsa`, `tmp-id_rsa`), and a tail with no digit in it
   (`.tmp-abcxyz`; a digit anywhere in the tail is enough, so `.new-4711-abcdef` counts). For Kosmos's own stores the token and
   folder rules above (STORE_NAME, STORE_FOLDER) need none of this; for other credentials the content scan and the final raw check
   stand behind it (a PEM key, for one, is found by its content whatever the file is called).
   Over-skip, on the safe side: an origin is judged by EVERY deny rule, so a copy of ordinary work whose name starts
   like a denied one is skipped too, even when the uncopied name would be kept (secrets_plan.tmp,
   cookies-recipe.md.tmp, .git-blame.bak, server.key.md.bak although server.key.md is kept).
   Bounded (review 4, review 7): the tail repeats only after a separator, so COPY_SHAPED cannot backtrack
   exponentially, and pathDecision refuses a segment over MAX_SEGMENT (a loose cap, above any real name) first.
   A copy-shaped name over 255 characters is skipped outright, so at most 510 leading runs are
   tried and a hostile name cannot make the scan quadratic. (Filesystems cap a name in bytes, not characters; this caps
   the work, and a real name over it is rare and skipped on the safe side.) */
const COPY_SHAPED = /(\.(tmp|temp|part|swp|swo|swx|bak|backup|old|orig|save|prev|new)(?:(?=[-._0-9a-z]*\d)[0-9a-z]*([-._][0-9a-z]+)*)?|~|\.\d+| \d+| copy( \d+)?| \(\d+\))$/i;
const MAX_COPY_NAME = 255;
const MAX_SEGMENT = 1020;
function tempOrigins(p) {
  const cut = p.lastIndexOf('/') + 1;
  const dir = p.slice(0, cut);
  const base = p.slice(cut);
  if (!COPY_SHAPED.test(base)) return [];
  if ([...base].length > MAX_COPY_NAME) return null;
  const out = new Set();
  for (const b of base.startsWith('.') ? [base, base.slice(1)] : [base]) {
    for (let i = 1; i < b.length; i++) if ('.-_~ '.includes(b[i])) out.add(dir + b.slice(0, i));
  }
  return [...out];
}

/** True when realPath (symlinks already resolved) is root itself or inside it. Both absolute. */
function insideWorkKosmos(realPath, rootReal) {
  if (!path.isAbsolute(realPath) || !path.isAbsolute(rootReal)) return false;
  const rel = path.relative(rootReal, realPath);
  return rel === '' || (!path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..');
}

const KEY_BLOCK = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY( BLOCK)?-----[\s\S]{0,20000}?-----END [A-Z0-9 ]{0,40}PRIVATE KEY( BLOCK)?-----/g;
const KEY_OPEN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY( BLOCK)?-----|PuTTY-User-Key-File-/;
const REDACTED_KEY = '-----KOSMOS BACKUP REMOVED A PRIVATE KEY-----';

const withheld = (t) => t === WITHHELD || t === UNCHECKED;
function addFired(into, fired) { for (const f of fired || []) into.set(f.kind, (into.get(f.kind) || 0) + (f.count || 1)); }

function compressed(b) {
  const at = (i, hex) => b.length >= i + hex.length / 2 && b.subarray(i, i + hex.length / 2).equals(Buffer.from(hex, 'hex'));
  if (at(0, '504b0304') || at(0, '504b0506') || at(0, '504b0708') || at(0, '504b0102')) return true;  // zip family
  if (at(0, '1f8b') || at(0, '1f9d')) return true;                                                    // gzip, compress (.Z)
  if (/^BZh[1-9]/.test(b.subarray(0, 4).toString('latin1')) && at(4, '314159265359')) return true;    // bzip2
  if (at(0, 'fd377a585a00')) return true;                                                             // xz
  if (at(0, '28b52ffd')) return true;                                                                 // zstd
  if (at(0, '377abcaf271c')) return true;                                                             // 7z
  if (at(0, '04224d18')) return true;                                                                 // lz4 frame
  if (at(0, '526172211a07')) return true;                                                             // rar
  if (at(0, '5041434b') && (at(4, '00000002') || at(4, '00000003'))) return true;                     // git pack
  /* Byte 0 only, on purpose (kosmos#10795 review 1): a file with a header further in is a PDF only when the reader walks
     it; text that mentions a header and /FlateDecode is text, masked as text, never copied as unscannable. */
  if (b.subarray(0, 5).toString('latin1') === '%PDF-' && b.includes('/FlateDecode')) return true;     // PDF with deflated streams
  if (isBinary(b)) {
    // zlib (git loose objects) and lzma have weak magic: trusted only on a file that is binary anyway.
    if (b.length >= 2 && (b[0] & 0x0f) === 8 && ((b[0] << 8) | b[1]) % 31 === 0) return true;
    if (at(0, '5d0000')) return true;
    if (!mediaKind(b) && appendedZip(b)) return true;  // a zip after a stub (a self-extractor, a jar)
  }
  return false;
}

/* A zip appended after a stub is recognized by a WELL-FORMED end-of-central-directory record that closes the file
   (its comment length reaches the end), not by four signature bytes anywhere: in a large compressed media file
   those occur by chance (a real screenshot in this repo had PK\x05\x06 at offset 124094). */
function appendedZip(b) {
  const sig = Buffer.from('504b0506', 'hex');
  const from = Math.max(0, b.length - 65557);
  for (let pos = b.lastIndexOf(sig); pos >= from; pos = pos > 0 ? b.lastIndexOf(sig, pos - 1) : -1) {
    if (pos + 22 <= b.length && pos + 22 + b.readUInt16LE(pos + 20) === b.length) return true;
  }
  return false;
}

/** 'le' | 'be' | null: a BOM, or (no BOM) a text whose odd or even bytes are almost all NUL. */
function utf16(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return 'le';
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return 'be';
  const n = Math.min(buf.length, 8192) & ~1;
  if (n < 16) return null;
  let oddNul = 0, evenNul = 0;
  for (let i = 0; i < n; i += 2) { if (buf[i] === 0) evenNul++; if (buf[i + 1] === 0) oddNul++; }
  const half = n / 2;
  if (oddNul > 0.9 * half && evenNul < 0.1 * half) return 'le';
  if (evenNul > 0.9 * half && oddNul < 0.1 * half) return 'be';
  return null;
}
const swap16 = (b) => { if (b.length % 2) return null; const c = Buffer.from(b); c.swap16(); return c; };

/* Latin-1 / Windows-1252 TEXT: no NUL at all, and almost no control bytes (other than tab, newline, carriage return
   and form feed). A binary with no NUL (a contrived PNG, say) has control bytes and stays binary, so it is never
   redacted in place, which would corrupt it. */
function latin1Text(buf) {
  if (buf.includes(0)) return false;
  let ctl = 0;
  for (const c of buf) if (c < 0x20 && c !== 9 && c !== 10 && c !== 13 && c !== 12) ctl++;
  return ctl <= buf.length * 0.001;
}

function isBinary(buf) {
  if (buf.subarray(0, 8192).includes(0)) return true;
  return !Buffer.from(buf.toString('utf8'), 'utf8').equals(buf);  // not valid UTF-8 (a lossy decode changes it)
}

function maskText(text, kinds) {
  // Private keys first, whole, wherever they are: they span lines.
  let keys = 0;
  const t = text.replace(KEY_BLOCK, () => { keys++; return REDACTED_KEY; });
  if (KEY_OPEN.test(t)) return null;  // an opening with no end (or a PuTTY key): cannot bound it, so skip the file
  if (keys) kinds.set('private_key', (kinds.get('private_key') || 0) + keys);
  const whole = mask(t, PLAIN);
  /* WITHHELD or UNCHECKED: secretmask could not finish its search for the board's known secrets. No fallback:
     a line-by-line pass loses its multi-line detection of a held value split across lines (review round 1
     measured it), and an overlapping-window pass was slow (seconds per file) and failed on the same inputs anyway.
     This only happens with held secrets plus text dense with near-matches; plain text up to 2 MB never withholds
     (measured), so real transcripts rarely reach it. When one does, it is skipped by name, never stored unchecked. */
  if (withheld(whole.text)) return null;
  addFired(kinds, whole.fired);
  return whole.text;
}

/* The FINAL check on bytes about to be stored, whatever path produced them: raw Latin-1, and with NULs removed.
   ownPlaceholders: true only for text WE masked. secretmask's placeholder (U+2022) reads as three Latin-1
   characters in the raw view and would itself look like a password (in a URL, say), so it is mapped back. That is
   safe only because a text that ALREADY held the placeholder is skipped before masking (secretmask trusts a value
   starting with it, so content could use it to hide a password). A binary is never mapped. */
function rawClean(bytes, ownPlaceholders) {
  let latin = bytes.toString('latin1');
  if (ownPlaceholders) latin = latin.replace(/\u00e2\u0080\u00a2/g, '\u2022');
  for (const s of [latin, latin.replace(/\0/g, '')]) {
    const m = mask(s, PLAIN);
    if (m.fired.length || withheld(m.text) || KEY_OPEN.test(s)) return false;
  }
  return true;
}
/* A binary is scanned on its printable runs only (8 or more printable ASCII bytes, as strings(1) does): a key is
   always such a run, while structured image data (HEIC, ICNS, Mach-O) made the shape patterns fire on noise and
   dropped ordinary screenshots and icons from backups (review round 3 measured 11 of 151 real files). Runs are
   taken from the raw bytes and from the bytes with NULs removed (UTF-16/32 text inside a binary). */
const PLACEHOLDER_BYTES = Buffer.from('••••', 'utf8');
/* Media and font formats, by magic, each with the GENERIC kinds it may ignore. Structured image, glyph and code
   data makes generic kinds fire on noise: long_token on base64 metadata (images) and on 39% of Mach-O files,
   url_credential on glyph names (fonts; it fires on only 3 of 1,377 Mach-O files, so code keeps it). Every
   SPECIFIC detector still counts everywhere. Any other binary (SQLite, LevelDB, plist stores) counts both,
   since Azure and SendGrid keys fire only as long_token. Magics are checked strictly (PNG needs IHDR, a font a
   sane table count, ISO media a known image brand), so a store cannot pass as media by a short prefix by chance.
   Residual, stated: a long_token-only key compiled into a Mach-O (or a Java .class, which shares cafebabe), a
   url_credential inside a font, a store crafted with real media headers, or a zip appended to a real image
   (a polyglot), passes; the threat model is accidental secrets in ordinary work, not a user hiding them from their employer. */
const ISO_IMAGE_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis']);
const ISO_AV_BRANDS = new Set(['M4A ', 'M4V ', 'mp41', 'mp42', 'isom', 'qt  ']);
function mediaKind(b) {
  const at = (i, hex) => b.length >= i + hex.length / 2 && b.subarray(i, i + hex.length / 2).equals(Buffer.from(hex, 'hex'));
  const ascii = (i, s) => b.length >= i + s.length && b.subarray(i, i + s.length).toString('latin1') === s;
  const tables = () => b.length >= 6 && b.readUInt16BE(4) >= 4 && b.readUInt16BE(4) <= 64;
  if (at(0, '89504e470d0a1a0a') && ascii(12, 'IHDR')) return 'image';
  if (at(0, 'ffd8ff') || ascii(0, 'GIF87a') || ascii(0, 'GIF89a') || (ascii(0, 'RIFF') && ascii(8, 'WEBP'))) return 'image';
  if (at(0, '49492a00') || at(0, '4d4d002a') || ascii(0, 'icns')) return 'image';
  if (ascii(0, 'BM') && b.length >= 18 && [12, 40, 52, 56, 64, 108, 124].includes(b.readUInt32LE(14))) return 'image';   // BMP: its DIB header size
  if (at(0, '00000100') && b.length >= 6 && b.readUInt16LE(4) >= 1 && b.readUInt16LE(4) <= 64) return 'image';         // ICO: a sane image count
  if (ascii(4, 'ftyp') && ISO_IMAGE_BRANDS.has(b.subarray(8, 12).toString('latin1'))) return 'image';
  // Audio and video: sample data fires long_token like image data (review round 6 measured 10 of 17 real system
  // sounds skipped). Strict magics: the container AND its form or brand.
  if ((ascii(0, 'FORM') && (ascii(8, 'AIFF') || ascii(8, 'AIFC'))) || (ascii(0, 'RIFF') && ascii(8, 'WAVE')) || ascii(0, 'caff')
    || (ascii(0, 'ID3') && b.length > 3 && b[3] >= 2 && b[3] <= 4) || (ascii(4, 'ftyp') && ISO_AV_BRANDS.has(b.subarray(8, 12).toString('latin1')))
    || (ascii(0, 'OggS') && b.length > 4 && b[4] === 0) || ascii(0, 'fLaC')) return 'audio';
  if (at(0, 'feedfacf') || at(0, 'cffaedfe') || at(0, 'feedface') || at(0, 'cefaedfe') || at(0, 'cafebabe')) return 'code';
  if (at(0, '0061736d01000000')) return 'code';   // WebAssembly, version 1
  if (((at(0, '00010000') || ascii(0, 'OTTO') || ascii(0, 'true')) && tables()) || ascii(0, 'ttcf') || ascii(0, 'wOFF') || ascii(0, 'wOF2')) return 'font';
  return null;
}
const IGNORED_KINDS = { image: new Set(['long_token']), audio: new Set(['long_token']), code: new Set(['long_token']), font: new Set(['long_token', 'url_credential']) };
/* kosmos#10784: a PNG's zTXt chunks, and iTXt chunks with the compression flag set, hold deflated text that the byte
   runs below never see, and so does its iCCP colour profile. Returns null for a file that is not a PNG; false for one
   that cannot be fully read (see the refusals below); else { text, profile }: the inflated text, one chunk per line,
   and the inflated profile. Plain tEXt and uncompressed iTXt join the text too (they are also in the byte runs); a
   "Raw profile type" body in any of them is also hex-decoded into the profile. */
const PNG_SIG = Buffer.from('89504e470d0a1a0a', 'hex');
const PNG_TEXT_MAX = 4 * 1024 * 1024;
const PNG_TEXT_FLOOR = 1024 * 1024;
const isPng = (b) => b.length >= 8 && b.subarray(0, 8).equals(PNG_SIG);
function pngTexts(bytes) {
  if (!isPng(bytes)) return null;
  // The text budget scales with the file (100 times its size, at least 1 MB, at most 4 MB), so a small file cannot
  // make the scan do far more work than its size (review 5), as the PDF reader's decode budget does.
  const cap = Math.min(PNG_TEXT_MAX, Math.max(PNG_TEXT_FLOOR, 100 * bytes.length));
  const out = [];
  let total = 0;
  const profile = [];
  /* ImageMagick and exiftool write EXIF, XMP and IPTC as text keyed "Raw profile type <x>", its body hex digits after a
     name line and a length line (review 7): the decoded bytes are read as the profile is. */
  const rawProfile = (keyword, text) => {
    if (!/^Raw profile type /.test(keyword)) return;
    // split by hand, every step linear: a regex here backtracked quadratically on a body of spaces (review 8)
    const lines = text.trimStart().split('\n');
    if (lines.length < 3) return;
    // after the name and length lines; Buffer.from stops at the first byte that is not hex, so a malformed body is
    // decoded only as far as it goes, and the text itself is still read as it is
    profile.push(Buffer.from(lines.slice(2).join('').replace(/[ \t\r]/g, ''), 'hex').toString('latin1'));
  };
  const inflate = (data, into = out, keyword = '') => {
    let r;
    const opts = { info: true, maxOutputLength: cap - total + 1 };
    // Apple writes some profiles as raw deflate, with no zlib header (measured on system PNGs). The form is chosen from
    // the 2-byte zlib header, not by catching a failed attempt, which cost time per chunk (review 7).
    const zlibHeader = data.length >= 2 && (data[0] & 0x0f) === 8 && ((data[0] << 8) | data[1]) % 31 === 0;
    try { r = zlibHeader ? zlib.inflateSync(data, opts) : zlib.inflateRawSync(data, opts); } catch { return false; }
    if (r.engine.bytesWritten < data.length) return false;   // a second stream after the first is never read (review 1)
    const t = r.buffer;
    total += t.length;
    if (total > cap) return false;
    if (t.length) { const str = t.toString('latin1'); into.push(str); rawProfile(keyword, str); }
    return true;
  };
  // Plain tEXt and uncompressed iTXt text is text too, so it joins the inflated text and is read under every rule a
  // text file gets, long_token included (Renet's attack; Splinter 08:06). It counts against the same budget.
  const keep = (str) => { if (!str) return true; total += str.length; if (total > cap) return false; out.push(str); return true; };
  // Keywords (and an iTXt translated keyword) are read as text too (final review). They are bytes the file holds, so its
  // size bounds them, and they are not counted against the budget that bounds what inflating produces.
  const word = (str) => { if (str) out.push(str); return true; };
  let at = 8, ended = false;
  while (at + 12 <= bytes.length) {
    const len = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const end = at + 12 + len;
    if (len > 0x7fffffff || end > bytes.length) break;
    const data = bytes.subarray(at + 8, at + 8 + len);
    // another PNG inside a chunk would carry text chunks this walk never reaches (review 6), the pixels included
    // (review 7): in deflated pixel data the 8-byte signature turns up only by chance
    if (data.includes(PNG_SIG)) return false;
    if (type === 'iCCP') {
      // the colour profile is deflated too, and its descriptions are free text (review 6): read as the image's bytes are
      const k = data.indexOf(0);
      if (k < 0 || k + 2 > data.length || data[k + 1] !== 0 || !inflate(data.subarray(k + 2), profile)) return false;
    } else if (type === 'zTXt') {
      const k = data.indexOf(0);
      if (k < 0 || k + 2 > data.length || data[k + 1] !== 0 || !word(data.toString('latin1', 0, k)) || !inflate(data.subarray(k + 2), out, data.toString('latin1', 0, k))) return false;
    } else if (type === 'tEXt') {
      const k = data.indexOf(0);
      if (k >= 0) { const str = data.toString('latin1', k + 1); if (!word(data.toString('latin1', 0, k)) || !keep(str)) return false; rawProfile(data.toString('latin1', 0, k), str); }
    } else if (type === 'iTXt') {
      const k = data.indexOf(0);
      if (k < 0 || k + 3 > data.length) return false;
      const flag = data[k + 1];
      const lang = data.indexOf(0, k + 3);
      const tkw = lang < 0 ? -1 : data.indexOf(0, lang + 1);
      if (tkw < 0) return false;
      const keyword = data.toString('latin1', 0, k);
      word(keyword); word(data.toString('utf8', lang + 1, tkw));
      if (flag > 1 || (flag === 1 && (data[k + 2] !== 0 || !inflate(data.subarray(tkw + 1), out, keyword)))) return false;
      if (flag === 0) { const str = data.toString('latin1', tkw + 1); if (!keep(str)) return false; rawProfile(keyword, str); }
    }
    at = end;
    if (type === 'IEND') { ended = true; break; }
  }
  // Bytes the walk did not read refuse the file when a compressed chunk type is among them. Past where the walk broke
  // off, any mention does (a chunk cut short is never read). After IEND, only a chunk's header does: the type after a
  // 4-byte length whose first byte is 0 (under 16 MB, as every real chunk is, whether or not it fits), so a text
  // trailer that merely names a type ("chunks: iTXt tEXt", a letter before the type) is taken (Renet's H3). Other deflated data put after IEND on purpose is a known limit.
  const rest = bytes.subarray(at);
  if (!ended && ['zTXt', 'iTXt', 'iCCP'].some((t) => rest.includes(t, 0, 'latin1'))) return false;
  if (ended) for (const t of ['zTXt', 'iTXt', 'iCCP']) {
    for (let i = rest.indexOf(t, 4, 'latin1'); i >= 0; i = rest.indexOf(t, i + 1, 'latin1')) {
      if (rest[i - 4] === 0) return false;
    }
  }
  // a PNG inside what was inflated or decoded is refused as one inside a chunk is (review 9)
  const sig = PNG_SIG.toString('latin1');
  if (out.some((x) => x.includes(sig)) || profile.some((x) => x.includes(sig))) return false;
  return { text: out.join('\n'), profile: profile.join('\n') };
}

// The longest raw printable run binaryClean hands to mask(). A longer one throws RUN_TOO_LONG, which every caller
// reports as not checked, as it did the regex overflow this replaces, at one length on every Node version
// (kosmos#12108; measured in .claude/plans/runsplit-12108.md).
const MAX_RUN = 4 * 1024 * 1024;

/* kosmos#12118: mask() refuses a text longer than MASK_TEXT_MAX (kosmos#12112), so a view longer than that is masked
   in parts of at most MASK_TEXT_MAX. A part ends after a line break where one is in reach, so runs stay whole. Each
   part after the first starts with the text before it back to at least BATCH_OVERLAP characters that are not
   whitespace, so a find that spans 64 KiB of non-whitespace or less, and half a part or less in length, is whole in
   some part. Counted without whitespace because the split-key walks measure their reach that way (review 2: a value
   split around a long blank stretch). The rules with a fixed reach fit well inside it (private_key, the longest,
   about 12,100 characters). Two reaches have no such bound: a held value's own match is as long as the value (an
   encoded held file can pass 64 KiB), and the split-key walks reset their reach at each piece. A find that spans more
   than 64 KiB of non-whitespace, or more than half a part in length, is not found across a boundary: a trade-off for
   contrived input, stated in .claude/plans/maskbatch-12118.md, not a bound. */
const BATCH_OVERLAP = 64 * 1024;
/* A view longer than this throws TEXT_TOO_LONG, which every caller reports as not checked (as RUN_TOO_LONG). The backup
   snapshot scans a file in one synchronous call on the board's thread. Measured on ordinary text with a value held,
   one whole scanFile call (four views of that size): 7 MiB of runs took 8 s before this change, 16 MiB about 18 s,
   47 MiB 56 s (in the plan). More: a PNG adds up to four views, a PDF or office file can call binaryClean many times,
   denser text or more held values take longer, and a mostly-blank view's carries can more than double the text
   masked. */
const MAX_VIEW = 2 * MASK_TEXT_MAX;
function maskBatches(s, max = MASK_TEXT_MAX, overlap = BATCH_OVERLAP) {
  if (s.length <= max) return [s];
  // At max <= 2 x overlap the half-part limit on a carry would cut the overlap short.
  if (max <= 2 * overlap) throw new RangeError('maskBatches: max must be more than twice the overlap');
  const parts = [];
  let carry = '';
  for (let start = 0; start < s.length;) {
    let end = Math.min(s.length, start + max - carry.length);
    if (end < s.length) {
      const nl = s.lastIndexOf('\n', end - 1);
      if (nl >= start) end = nl + 1;
    }
    // Never expected (the carry is at most half a part); a part that adds nothing would loop forever on the board's
    // thread, so it refuses the file instead (review 7).
    if (end <= start) throw Object.assign(new Error('maskBatches made no progress'), { code: 'TEXT_TOO_LONG' });
    parts.push(carry + s.slice(start, end));
    // Back until `overlap` characters that are not whitespace (as JS \s counts it on latin1; the PNG text view can hold
    // characters secretmask strips or does not count, a soft hyphen or wider ones, and its sibling view with every
    // non-printable deleted covers it) are carried, never more than half a part; then back to the line break before
    // them when that is within `overlap`, so a run is carried whole.
    // Only ever further back, never fewer, which would let a find across the boundary go unseen.
    const floor = Math.max(0, end - (max >> 1));
    let from = end;
    for (let seen = 0; from > floor && seen < overlap;) {
      const c = s.charCodeAt(--from);
      if (!(c === 32 || (c >= 9 && c <= 13) || c === 0xa0)) seen++;
    }
    const back = from > 0 ? s.lastIndexOf('\n', from - 1) : -1;
    if (back >= 0 && back + 1 >= floor && from - back - 1 <= overlap) from = back + 1;
    carry = s.slice(from, end);
    start = end;
  }
  return parts;
}

/* kind: a caller that knows the bytes are media samples with no magic of their own (a PDF's decoded image pixels or
   colour profile, kosmos#10780) names the kind, and they are read as that media is. */
function binaryClean(bytes, kind) {
  // Content holding the masking placeholder could hide a password behind it (secretmask trusts it): fail closed.
  if (bytes.includes(PLACEHOLDER_BYTES)) return false;
  const media = kind && IGNORED_KINDS[kind] ? kind : mediaKind(bytes);
  const pngText = pngTexts(bytes);
  if (pngText === false) return false;
  // Runs of 8 or more are matched as {8} then *, not {8,}: V8 overflows its regex stack on {8,} over one run of 8 MiB
  // or more. A run longer than MAX_RUN throws (kosmos#12108).
  const kept = (m) => {
    if (m && m.some((r) => r.length > MAX_RUN)) throw Object.assign(new Error('a printable run too long to check'), { code: 'RUN_TOO_LONG' });
    return (m || []).join('\n');
  };
  const runsOf = (s) => kept(s.match(/[\x20-\x7e\t]{8}[\x20-\x7e\t]*/g));
  // Adobe XMP in media writes xmpDM:key="..." attributes, which fire assigned_secret (8 of 42 system .mov files).
  // Only that attribute's NAME is removed, for media kinds: its value and the rest of the packet are still scanned,
  // so a key pasted into any field skips the file. (Round 9 dropped the packet, round 10 the value: both leaked.)
  const dropXmp = (s) => (media ? s.replace(/xmpDM:key=(?=")/g, ' ') : s);  // the attribute NAME only: its value is still scanned
  const latin = dropXmp(bytes.toString('latin1'));
  const noNul = latin.replace(/\0/g, '');
  const views = [runsOf(latin), runsOf(noNul)];
  const textViews = new Set();
  // A key split by one control byte breaks a run (or drops a short prefix run): for non-media binaries, also read
  // the bytes, and the bytes with NULs removed (a UTF-16 key split by one control character), with each LONE
  // non-printable byte or invisible UTF-8 character (printable on both sides) deleted, keeping the printable runs of
  // 8 or more. The invisible characters are those secretmask strips from text (zero-width space, joiners, word
  // joiner, BOM, soft hyphen) plus the no-break space. Not for media: it stitches image noise together.
  // kosmos#12105: deleting EVERY non-printable byte joined random-looking bytes (encrypted files, blobs) into long
  // printable runs that long_token, assigned_secret and url_credential fired on, so most random files of 2 MiB and
  // more were left out of backups (measured, with what this view no longer joins, in the plan).
  // Runs matched as runsOf above, not capped: main masked this view whole (a text store joins into one long line).
  const joinedRuns = (s) => (s.replace(/(?<=[\x20-\x7e\t\n])(?:\xe2\x80[\x8b-\x8d]|\xe2\x81\xa0|\xef\xbb\xbf|\xc2[\xa0\xad]|[^\x20-\x7e\t\n])(?=[\x20-\x7e\t\n])/g, '')
    .match(/[\x20-\x7e\t\n]{8}[\x20-\x7e\t\n]*/g) || []).join('\n');
  if (!media) views.push(joinedRuns(latin));
  if (!media && noNul !== latin) views.push(joinedRuns(noNul));
  if (pngText && pngText.profile && pngText.profile.includes(PLACEHOLDER_BYTES.toString('latin1'))) return false;   // as for the text (review 9)
  if (pngText && pngText.profile) views.push(runsOf(dropXmp(pngText.profile)), runsOf(dropXmp(pngText.profile).replace(/\0/g, '')));
  if (pngText && pngText.text) {
    // kosmos#10784: the PNG's deflated text, as it is and with every non-printable byte deleted (review 1: a UTF-16
    // key, or one split by a NUL or control byte). Deleting is safe here: it is text, not image noise.
    if (pngText.text.includes(PLACEHOLDER_BYTES.toString('latin1'))) return false;   // the UTF-8 placeholder, as on the raw bytes
    // Text, not pixels: these two views count every rule, long_token included, as a .txt file does (Splinter 08:06).
    const t = dropXmp(pngText.text);
    textViews.add(views.push(t) - 1);
    textViews.add(views.push(t.replace(/[^\x20-\x7e\t\n]/g, '')) - 1);
  }
  // Every view is measured before any is masked, so a long later view (a joined view can be longer than the runs)
  // refuses the file without masking the earlier ones first (review 1).
  if (views.some((s) => s.length > MAX_VIEW)) {
    throw Object.assign(new Error('a binary with too much text to check'), { code: 'TEXT_TOO_LONG' });
  }
  for (const [i, s] of views.entries()) {
    const parts = maskBatches(s);
    for (const part of parts) {
      // A part of a split view goes uncached: an 8 MiB result is too large for the cache anyway, and a smaller last part
      // would evict the board's stored rows (kosmos#11911). A view in one part keeps mask()'s cache on purpose, with the
      // eviction it already had on main: changing that is not this card.
      const m = (parts.length > 1 ? maskUncached : mask)(part, PLAIN);
      const counted = m.fired.filter((f) => textViews.has(i) || !(media && IGNORED_KINDS[media].has(f.kind)));
      // withheld: defence in depth (a withheld search also fires split_search_limit, which is counted)
      if (counted.length || withheld(m.text)) return false;
    }
    if (KEY_OPEN.test(s)) return false;
  }
  return !KEY_OPEN.test(latin) && !KEY_OPEN.test(noNul);  // defence in depth: secretmask's private_key also fires on a bare opening
}

const PLACEHOLDER_RUN = '\u2022\u2022\u2022\u2022';
function storeOrSkip(buf, text, kinds, encode) {
  // Content already holding secretmask's placeholder could use it to hide a password (secretmask trusts a value
  // that starts with it): fail closed.
  if (text.includes(PLACEHOLDER_RUN)) return { action: 'skip', why: 'text that already holds the masking placeholder' };
  const masked = maskText(text, kinds);
  if (masked === null) return { action: 'skip', why: 'text that could not be fully checked' };
  const redacted = [...kinds].map(([kind, count]) => ({ kind, count })).sort((a, b) => a.kind.localeCompare(b.kind));
  const data = redacted.length ? encode(masked) : buf;
  if (!data) return { action: 'skip', why: 'could not write the redacted text back' };
  if (!rawClean(data, true)) return { action: 'skip', why: 'something shaped like a credential is still readable in the bytes' };
  return { action: 'store', data, redacted };
}

/**
 * Decide and redact one file's bytes. Returns
 *   { action: 'store', data, redacted: [{ kind, count }] }   (data is buf itself when nothing was found)
 *   { action: 'skip', why }
 * Never throws: anything unexpected skips the file.
 */
function scanFile(rel, buf) {
  try {
    const p = pathDecision(rel);
    if (!p.include) return { action: 'skip', why: p.why };
    if (!Buffer.isBuffer(buf)) return { action: 'skip', why: 'unreadable' };
    const office = OFFICE_ENDING.exec(rel.split(path.sep).join('/'));
    if (office) return officeScan(office[1].toLowerCase(), buf, binaryClean, compressed, pathDecision);
    // kosmos#10780: a PDF is read inside (backuppdf) and taken byte for byte or refused, never redacted.
    /* kosmos#10795: the header can start up to 1,024 bytes in. A header found further in, on a file with no PDF object
       before its first non-PDF syntax (text that mentions one), goes on as other bytes (after the kosmos#11583 second
       look below, which starts just past it). A damaged one stays refused. */
    const pdf = require('./backuppdf');
    const pdfAt = pdf.pdfHeaderAt(buf);
    if (pdfAt >= 0) {
      const r = pdf.pdfScan(buf, binaryClean, compressed);
      if (!(pdfAt > 0 && r.action === 'skip' && r.why === pdf.WHY.notPdf)) return r;
    }
    /* kosmos#11583: no PDF in the window (or only text that mentions a header there), so every versioned header after
       it gets a second look. The reader is given the bytes from one byte before that header on, so it knows the header
       is not at byte 0 and answers not a PDF when something that is not PDF syntax comes before any object (text that
       only mentions a header); an object that does not parse, or anything after a whole object, is damaged. The bytes
       before it are scanned below as other bytes, as before. Not a PDF goes on as other bytes; any other refusal (a key,
       damaged, or a real PDF the reader could not check all of) refuses the file, since the plain-bytes scan below
       cannot read inside the PDF's compressed streams (kosmos#12113). Damaged is said as lateDamaged here, since the file
       is not itself a PDF (a note that quotes a PDF object, a tar holding one). */
    for (const at of pdf.laterHeaders(buf, pdfAt + 1)) {
      // A part binaryClean could not check (RUN_TOO_LONG, or any other throw) stops the reader before any later stream,
      // so it refuses the file too: the plain-bytes scan below cannot see inside the PDF's compressed streams (kosmos#12108).
      // It is read first so its answer holds even when the reader still said not a PDF.
      let stopped = false;
      const checked = (b, k) => {
        try { return binaryClean(b, k); } catch (e) { stopped = true; throw e; }
      };
      const r = pdf.pdfScan(buf.subarray(at - 1), checked, compressed, 1);
      if (stopped) return { action: 'skip', why: 'could not be checked' };
      if (r.action === 'skip' && r.why !== pdf.WHY.notPdf) {
        // A compressed container (a zip holding a stored PDF) is refused just below with its own verdict, which lets it
        // be cached as skipped; only a key is said here first, as before (kosmos#12113 review 6).
        if (r.why !== pdf.WHY.secret && compressed(buf)) break;
        return r.why === pdf.WHY.damaged ? { ...r, why: pdf.WHY.lateDamaged } : r;
      }
    }
    // verdict marks a skip decided by the content's own shape, the same on every run for the same bytes (kosmos#10544
    // c2b: only a verdict-marked skip may be cached as SKIPPED; a transient refusal never carries one).
    if (compressed(buf)) return { action: 'skip', why: 'compressed content (cannot be scanned)', verdict: 'compressed' };
    const kinds = new Map();
    // A PNG is read as one, even when its chunks would pass for UTF-16 text: its deflated text is only read there (#10784)
    if (isPng(buf)) {   // the signature only: binaryClean inflates it
      if (!binaryClean(buf)) return { action: 'skip', why: 'binary file holding something shaped like a credential, or that could not be checked' };
      return { action: 'store', data: buf, redacted: [] };
    }
    const u16 = utf16(buf);
    if (u16) {
      const bom = (u16 === 'le' && buf[0] === 0xff && buf[1] === 0xfe) || (u16 === 'be' && buf[0] === 0xfe && buf[1] === 0xff);
      const le = u16 === 'le' ? buf : swap16(buf);
      if (!le || le.length % 2) return { action: 'skip', why: 'UTF-16 text of odd length' };
      const text = le.subarray(bom ? 2 : 0).toString('utf16le');
      return storeOrSkip(buf, text, kinds, (s) => {
        const out = Buffer.concat([bom ? Buffer.from([0xff, 0xfe]) : Buffer.alloc(0), Buffer.from(s, 'utf16le')]);
        return u16 === 'le' ? out : swap16(out);
      });
    }
    if (isBinary(buf)) {
      // No NUL near the start and only invalid UTF-8: most likely Latin-1 / Windows-1252 text. Decode it as such
      // and redact it (Latin-1 round-trips every byte), rather than skipping the whole file.
      if (latin1Text(buf)) {
        // U+2022 has no Latin-1 byte (it would truncate to 0x22, a quote): the marker is written as '*' instead.
        return storeOrSkip(buf, buf.toString('latin1'), kinds, (s) => Buffer.from(s.replace(/\u2022/g, '*'), 'latin1'));
      }
      if (!binaryClean(buf)) return { action: 'skip', why: 'binary file holding something shaped like a credential, or that could not be checked' };
      return { action: 'store', data: buf, redacted: [] };
    }
    return storeOrSkip(buf, buf.toString('utf8'), kinds, (s) => Buffer.from(s, 'utf8'));
  } catch {
    return { action: 'skip', why: 'could not be checked' };
  }
}

module.exports = {
  pathDecision,
  insideWorkKosmos,
  scanFile,
  binaryClean,  // kosmos#10780: the office tests check parts with the real one
  compressed,   // kosmos#10157: the export keeps compressed BYTES from Files and project folders, never a compressed name
  maskBatches,  // kosmos#12118: its own tests
};
