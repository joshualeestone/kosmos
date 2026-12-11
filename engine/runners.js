'use strict';

/**
 * Provider runners (#979): the machinery that puts a provider's terminal
 * agent onto this Mac, with a flow a person can watch.
 *
 * Josh, live on his fresh Mac Mini (2026-08-26): picked OpenAI, pasted a
 * key, hit Add, and nothing visibly happened -- because addWithKey()
 * hard-refuses when codex is missing, install/setup.sh never provisions
 * it, and the only probe path assumed Homebrew. A fresh Mac could not
 * connect OpenAI at all. His ruling on the fix (recorded on #979): no
 * giant downloads or blocking connections in the normal flow -- announce
 * what needs installing, confirm, show progress, say "done", THEN ask for
 * the credential.
 *
 * This module owns three things, and the wizard's screens bind to them:
 *
 *   1. RESOLUTION -- resolveBin(): ONE priority list for where a runner
 *      lives. It used to exist twice (server.js's add route and
 *      create.js's binPaths), each hardcoding its own default, which is
 *      half of how the dead end shipped.
 *   2. A PINNED MANIFEST -- what exactly we install, from where, with the
 *      vendor's own published integrity value. Same doctrine as the
 *      bundled Node ("PINNED, not latest: the bundle must not change
 *      under us because a release day happened").
 *   3. AN INSTALL JOB with observable state -- download, verify, unpack,
 *      PROVE, each step readable at any time, so the screen can show a
 *      real progress bar and a real "done" instead of a spinner over a
 *      mystery.
 *
 * Claude rides here as a second manifest KIND (Josh's 2026-08-26 10:32
 * ruling: a provider like the others): kind 'vendor-external', meaning the
 * VENDOR owns the binary and its location, not Kosmos's managed dir. On this
 * branch that kind LINKS a Claude Code already on the Mac and refuses in
 * words when there is none; downloading it is #997. See installVendor() for
 * the phases and the die()-replacement contract. The
 * INSTALLER still pre-installs Claude today; removing that is the gated
 * branch B on #979, held until the in-flow path exists end to end so a
 * bare-Mac Claude pick can never dead-end the way OpenAI's used to.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { execFile } = require('child_process');
const { envDelete } = require('./win32env');   // kosmos#9389: one key per name, whatever its case
const platformGate = require('./platform');


/**
 * The artifacts, one per provider this machinery knows about.
 *
 * ⚠️ NOT ALL OF THEM ARE PINNED, and this heading used to say they were.
 * The tarball kind (openai) has a frozen url + integrity, and everything
 * below about npm integrity describes it. The vendor-external kind (claude)
 * has NEITHER: its version and checksum are the vendor's, discovered at run
 * time, and on this branch it is not downloaded at all. Read the per-entry
 * comments for which is which rather than this heading.
 *
 * On the tarball kind: npm's registry publishes a sha512 integrity for every tarball
 * it serves, which makes it the one codex channel with a VENDOR-published
 * checksum (the GitHub release assets for darwin carry none) -- so the
 * npm platform tarball is the source, fetched directly with no npm client
 * involved (the shipped runtime deliberately carries only `node`).
 *
 * The darwin-arm64 build is published as a VERSION of @openai/codex
 * itself (0.149.1-darwin-arm64), not as a real sub-package -- the
 * @openai/codex-darwin-arm64 name in its optionalDependencies is an npm
 * alias. Verified against the live registry 2026-08-26; the version
 * document's dist.integrity is what is pinned below.
 *
 * ⚠️ THE WHOLE PACKAGE IS STAGED, NOT ONE FILE. The tarball was opened
 * and read (2026-08-26) before this shape was chosen: the binary lives at
 * package/vendor/aarch64-apple-darwin/bin/codex WITH vendored siblings it
 * resolves relative to itself (codex-path/rg, codex-resources/ (zsh/ through 0.149.1, voice/ from 0.169.0),
 * bin/codex-code-mode-host). Extracting the one binary would strand it
 * from its own tools, so the install unpacks the package tree and exposes
 * ONE stable path -- a `codex` symlink beside it -- which is what the
 * resolver, create.js, and addWithKey all use. `binInPackage` names the
 * executable inside the unpacked tree; `downloadBytes` is the MEASURED
 * compressed size of that exact tarball (114,152,335 bytes, curl,
 * 2026-08-26), for the screen's "x of y".
 */
// Null prototype: `provider` arrives from a URL path, and a plain literal
// would answer the prototype chain for names like "constructor" -- a
// lookup that passes a truthiness guard with a value that is not a
// manifest entry at all. The jobs map below is null-prototyped for the
// same reason.
const MANIFEST = Object.assign(Object.create(null), {
  openai: {
    /* ⚠️ THE NAME A PERSON READS, and it flows into six sentences below via
       `${m.name}`. It said "OpenAI runner". "Runner" is OUR word: it appears
       nowhere OpenAI publishes, so somebody who searches it finds nothing.
       That is precisely the noun that put "tmux" on a screen, which this
       codebase has two rulings against.
       📌 "OpenAI's Codex" keeps the parallel with "Claude Code" (vendor named
       alongside product) and is accurate to what is actually downloaded.
       Mona Lisa's call, 2026-08-26, and the copy on the Connect screens uses
       the same three names: the provider is OpenAI, the row says ChatGPT (kosmos#10831), the
       thing installed is OpenAI's Codex. */
    name: "OpenAI's Codex",
    /* kosmos#8593: 0.169.0 (was 0.149.1), the first pin whose Codex can run gpt-6-astra (0.149.1 is refused by the
       server: "requires a newer version of Codex"). Measured 11-16 on this Mac: the tarball's sha512 is the registry's
       below; the vendor tree keeps bin/codex, bin/codex-code-mode-host and codex-path/rg (codex-resources now holds
       voice/, not zsh/, which nothing here reads); a ChatGPT token refresh still writes THROUGH the private home's
       auth.json symlink into the account file (bin/agent-supervisor.sh relies on it; same result as 0.149.1, measured
       both with a fake token endpoint); and the hook trust record is unchanged (engine/codexhooks.js).
       Windows has its own entries (CODEX_WIN32 below), measured separately for its hook forms; it is on 0.169.0 too. */
    version: '0.169.0',
    arch: 'arm64',
    url: 'https://registry.npmjs.org/@openai/codex/-/codex-0.169.0-darwin-arm64.tgz',
    integrity: 'sha512-5WsWFBbVP78D+6FvNo1MMVxLPZdmcoQlqVJFrF4qx/TmvneLnMQKtLyXkUo54XOTDfoYKpNouTJ/F7gTVA8FnQ==',
    binInPackage: 'vendor/aarch64-apple-darwin/bin/codex',
    binName: 'codex',
    downloadBytes: 153831622,
  },
  /* #3713: Google's Gemini CLI, which Kosmos's Gemini runner (#3296) drives. Same trust
     anchor as the codex entry: the npm registry's own sha512 for this exact tarball, fetched
     with no npm client. 0.61.0 is the version #3296 was built and measured against on the
     fleet Mac, and npm's latest on 2026-09-25.
     ⚠️ IT IS A NODE PROGRAM, NOT A BINARY. The tarball is a self-contained `bundle/` (449
     files, no node_modules; listed 2026-09-25) whose entry starts `#!/usr/bin/env node`, and a
     fresh Mac has no `node` on its PATH. So the one stable path is not a symlink to the bundle
     but a small launcher (`launcher: 'node'`) that runs it with the node this board runs on,
     which on an installed Kosmos is its own shipped runtime. The tarball is the same for every
     CPU, so there is no `arch`. */
  gemini: {
    name: "Google's Gemini CLI",
    version: '0.61.0',
    url: 'https://registry.npmjs.org/@google/gemini-cli/-/gemini-cli-0.61.0.tgz',
    integrity: 'sha512-dbQ9A0qBtFJNi6XBkHvfZ6Azpn6PNgH/P8h2MZ67RLlX8hSAVjup39CRWqdRxZv7YXIuhrFaytr8y0jKnkoxnQ==',
    binInPackage: 'bundle/gemini.js',
    binName: 'gemini',
    launcher: 'node',
    downloadBytes: 20772697,
  },
  /* #3713: xAI's Grok CLI (Grok Build), which Kosmos's Grok runner (#3391) drives. The
     npm package @xai-official/grok is a wrapper; the program is a per-CPU package
     (@xai-official/grok-darwin-arm64, -darwin-x64) holding ONE brotli-compressed native
     binary, `bin/grok.br`, which the vendor's postinstall decompresses (read 2026-09-25:
     brotli-decompress, chmod 755, nothing else). Kosmos runs no npm scripts, so the install
     does that step itself (`brotliFrom`) after the tarball's checksum has passed. 1.0.41 is
     npm's latest and the version this Mac ran #3391 on. The Intel build is GROK_DARWIN.x64
     below. */
  grok: {
    name: "xAI's Grok CLI",
    version: '1.0.41',
    arch: 'arm64',
    url: 'https://registry.npmjs.org/@xai-official/grok-darwin-arm64/-/grok-darwin-arm64-1.0.41.tgz',
    integrity: 'sha512-EVyCWTOe1ZDdURiK8EvRUw9Q8BPU2Upnc6o+ECwXYXSCtRmlR9/MxqNt6beZtOujjyAsAWE7VRBvjZrtyCTFWw==',
    brotliFrom: 'bin/grok.br',
    binInPackage: 'bin/grok-native',
    binName: 'grok',
    downloadBytes: 42511097,
  },
  claude: {
    name: 'Claude Code',
    /**
     * kind 'vendor-external' (#979, Josh's 10:32 ruling: Claude is a
     * provider like the others). "External" = the VENDOR owns this binary
     * and where it lives; Kosmos does not manage it the way it manages the
     * pinned tarball runner.
     *
     * ⚠️ IT WAS BRIEFLY CALLED 'vendor-verified', AND THAT NAME WAS A LIE ON
     * THIS BRANCH. The string is published on the API as `status().<p>.kind`,
     * so a screen branching on it would have been told a trust property this
     * path does not deliver: nothing here downloads, so nothing here verifies.
     * The name has to stay true both before and after #997.
     *
     * 🛑 THE FIRST VERSION OF THIS ENTRY WAS `curl -fsSL https://claude.ai/
     * install.sh | sh`, ported from setup.sh's preflight, and its comment
     * claimed the vendor "publishes no checksum". THAT CLAIM WAS FALSE, and
     * this repo falsified it three files over: `engine/connect.js` has
     * installed Claude Code since 2026-08-12 by reading a per-platform
     * SHA256 out of `<base>/<version>/manifest.json` and REFUSING a binary
     * that does not match it, plus refusing any https->http redirect on the
     * way. Shipping the script version would have added a second, strictly
     * weaker install path for the same product beside a verified one.
     *
     * So this kind does not install anything itself, and on this branch it
     * does not download either: it LINKS a Claude Code that is already on
     * the Mac, and refuses in words when there is none. The download half
     * is #997, where connect.js's verified download+install is extracted
     * into one function both callers share. Reassembling it here is what
     * the second wrong version did; see installVendor().
     *
     * ⚠️ WHAT IS HONESTLY ABSENT: there is no `url`/`integrity` pin HERE,
     * because the version and its checksum are discovered at run time from
     * the vendor's own manifest rather than frozen into this file. So
     * `pinnedVersion` is null for this kind and says so, and `downloadBytes`
     * is null because nothing on this branch downloads.
     */
    kind: 'vendor-external',
    binName: 'claude',
    downloadBytes: null,
  },
});
// The url and integrity above are the trust anchors for bytes this module
// EXECUTES; frozen so nothing in-process can quietly repoint them. Tests
// inject fixture manifests through install()'s opts.manifest seam, the
// same way they replace download and prove.
for (const k of Object.keys(MANIFEST)) Object.freeze(MANIFEST[k]);
Object.freeze(MANIFEST);

/**
 * The WINDOWS builds of the same pinned Codex version, keyed by process.arch.
 *
 * 📌 Same source and same trust anchor as the darwin entry above: the npm registry
 * publishes each platform build as a version of @openai/codex itself
 * (`0.149.1-win32-x64`, `0.149.1-win32-arm64`), and each version document carries a
 * vendor-published `dist.integrity`. MEASURED on a Windows 11 box, 2026-09-19: both
 * tarballs downloaded, their sha512 matched the registry integrity pinned here, the
 * byte counts below are the real file sizes, and the x64 tree unpacked with the
 * Windows-shipped tar.exe and `codex.exe --version` answered `codex-cli 0.149.1`.
 *
 * ⚠️ THE LAYOUT DIFFERS FROM THE MAC ONE IN ONE WAY THAT MATTERS: the binary is
 * `codex.exe` beside vendored siblings (codex-path/rg.exe, codex-resources/
 * codex-command-runner.exe, codex-windows-sandbox-setup.exe) that it resolves
 * relative to ITSELF. The Mac install exposes one stable path through a symlink,
 * and a symlink on Windows needs Developer Mode or elevation, which a clean laptop
 * has neither of. So on win32 the stable path IS the binary inside the unpacked
 * tree (see managedBin); the tree is swapped in whole, so that path never names a
 * half-written tree.
 */
const CODEX_WIN32 = Object.freeze(Object.assign(Object.create(null), {
  /* kosmos#8593: Windows moves to 0.169.0 too (the first Codex that can run gpt-6-astra on a ChatGPT sign-in). Still
     stated per entry, so a later Mac/Linux bump cannot reach Windows unmeasured. Measured on the Windows box 11-16
     (kosmos#8593 comment 6931488189): each tarball's sha512 is the registry's below and downloadBytes is its size;
     codex.exe --version is codex-cli 0.169.0, Authenticode-signed by OpenAI; every file 0.149.1's vendor tree had is
     still there (bin/codex.exe, bin/codex-code-mode-host.exe, codex-path/rg.exe, codex-resources/codex-command-runner.exe
     and codex-windows-sandbox-setup.exe), plus codex-resources/voice/; arm64's file list matches x64's; and the real
     Codex runs the win32 hook with our trust record and not with one hex digit changed (codexhooks.win32-8348). */
  x64: Object.freeze({
    version: '0.169.0',
    arch: 'x64',
    url: 'https://registry.npmjs.org/@openai/codex/-/codex-0.169.0-win32-x64.tgz',
    integrity: 'sha512-nC+McFU8xRNL9tk3IhxcKdhcyOElwF/HhPO+gzSQCY7yjh3XdzSajX+MYWcHUVHWRHajfwn3/WgJYJK2wS+XWg==',
    binInPackage: 'vendor/x86_64-pc-windows-msvc/bin/codex.exe',
    downloadBytes: 187002407,
  }),
  arm64: Object.freeze({
    version: '0.169.0',
    arch: 'arm64',
    url: 'https://registry.npmjs.org/@openai/codex/-/codex-0.169.0-win32-arm64.tgz',
    integrity: 'sha512-nTN9SpkacGohq60+I80R3t0R8Mhbnlt3OVYNahgAv1Gu77KFwhPc0vz9Ou/DAGDtYhKVWA/jiYXJXnlzkwb/JA==',
    binInPackage: 'vendor/aarch64-pc-windows-msvc/bin/codex.exe',
    downloadBytes: 175339080,
  }),
}));

/**
 * #3713: the Intel Mac build of the same pinned Grok CLI. Same source and trust anchor as
 * the arm64 entry (its own registry sha512; the tarball downloaded, matched it, and was
 * measured at this size, 2026-09-25) and the same layout, one `bin/grok.br`.
 */
const GROK_DARWIN = Object.freeze(Object.assign(Object.create(null), {
  x64: Object.freeze({
    arch: 'x64',
    url: 'https://registry.npmjs.org/@xai-official/grok-darwin-x64/-/grok-darwin-x64-1.0.41.tgz',
    integrity: 'sha512-f7BK6JwObPuDwkV6T5H7HuH46Txa522k1F+mKIxdcgu9C+mPGTiSZSzcGXFShifJ4IZuh4Tq7vqOQacQNEEWWA==',
    downloadBytes: 49619881,
  }),
}));

/**
 * The WINDOWS builds of the same pinned Grok CLI, keyed by process.arch. Same source and
 * trust anchor as the Mac entries: xAI publishes @xai-official/grok-win32-x64 and
 * -win32-arm64 as the wrapper's optionalDependencies, each with its own registry sha512.
 * MEASURED on a Windows 11 box, 2026-09-25: both tarballs downloaded and matched the
 * integrity pinned here, the byte counts are the real file sizes, and the x64 build,
 * expanded from `bin/grok.exe.br` exactly as the vendor postinstall does, answered
 * `grok 1.0.41` to --version and ran a headless turn up to xAI's own key check.
 * The layout is the Mac one with the Windows name: ONE compressed binary, no siblings.
 */
const GROK_WIN32 = Object.freeze(Object.assign(Object.create(null), {
  x64: Object.freeze({
    arch: 'x64',
    url: 'https://registry.npmjs.org/@xai-official/grok-win32-x64/-/grok-win32-x64-1.0.41.tgz',
    integrity: 'sha512-1Z/0+cXzTJJlnqu45lfQMFErBARASXglFYpDNk0rQJVIuKAB0h4bxKCvc3SRlxX908badaSA+9ZB+KjwDO7opw==',
    brotliFrom: 'bin/grok.exe.br',
    binInPackage: 'bin/grok.exe',
    downloadBytes: 46487197,
  }),
  arm64: Object.freeze({
    arch: 'arm64',
    url: 'https://registry.npmjs.org/@xai-official/grok-win32-arm64/-/grok-win32-arm64-1.0.41.tgz',
    integrity: 'sha512-J+QqtMi7cmvYzSFU4ccyfxYoEJZQiliDHrIgRRB9lP0lSfub9Ij3uLf1SbjkNeo4bbE5dWHIJOe2zcG+Tg7umQ==',
    brotliFrom: 'bin/grok.exe.br',
    binInPackage: 'bin/grok.exe',
    downloadBytes: 41583124,
  }),
}));

/**
 * #5419 slice 2: the LINUX builds of the same pinned releases, keyed by process.arch. Same source and trust anchor
 * as the Mac and Windows entries: each is the npm registry's own tarball with its own registry sha512. MEASURED
 * 2026-10-06 (each tarball streamed, its sha512 matched the registry, the byte count is the real size, the paths
 * read from the tarball's listing). Codex's Linux builds are static musl, so one build per CPU serves glibc and
 * Alpine alike. Grok's Linux builds are statically linked too (measured from the binaries: the x64 one is static-pie,
 * the arm64 one static, neither names a program loader), so no libc check is made; none of these has yet been run on a
 * real Linux box, and the prove step (--version) is the backstop if one does not run there. Grok's layout is the Mac one: ONE
 * compressed `bin/grok.br`, expanded to `bin/grok-native`.
 */
const CODEX_LINUX = Object.freeze(Object.assign(Object.create(null), {
  x64: Object.freeze({
    arch: 'x64',
    url: 'https://registry.npmjs.org/@openai/codex/-/codex-0.169.0-linux-x64.tgz',
    integrity: 'sha512-o05NyAOCDygSPRo1yinzxvkRSdmsZyBD9E7mbpmjRanSfM8lypqWtQgEo4XfNkwhuCR2aFu8mlGOsQGFXVbVww==',
    binInPackage: 'vendor/x86_64-unknown-linux-musl/bin/codex',
    downloadBytes: 167001509,
  }),
  arm64: Object.freeze({
    arch: 'arm64',
    url: 'https://registry.npmjs.org/@openai/codex/-/codex-0.169.0-linux-arm64.tgz',
    integrity: 'sha512-NZ/DaQUpcQmxmqee7Z9uC1rzw3GhSbooawcaTe1LN5Yk+WlinUKGdTXJgClRT/9ogQEEM9TWxYzvxPfj5G/xFg==',
    binInPackage: 'vendor/aarch64-unknown-linux-musl/bin/codex',
    downloadBytes: 171743625,
  }),
}));
/* The layout is stated per entry (as GROK_WIN32 and CODEX_LINUX do), read from these tarballs, so a change to the Mac
   base cannot move the Linux one. */
const GROK_LINUX = Object.freeze(Object.assign(Object.create(null), {
  x64: Object.freeze({
    arch: 'x64',
    url: 'https://registry.npmjs.org/@xai-official/grok-linux-x64/-/grok-linux-x64-1.0.41.tgz',
    integrity: 'sha512-5KS0AMeGYQh3++0EEZPKVjAcalFQma8K5SKMhBu1k1OVNpA/lO+fRgecS1/kOsLaGaPDPfQm611Z+a5J9dLfAg==',
    brotliFrom: 'bin/grok.br',
    binInPackage: 'bin/grok-native',
    binName: 'grok',
    downloadBytes: 49179836,
  }),
  arm64: Object.freeze({
    arch: 'arm64',
    url: 'https://registry.npmjs.org/@xai-official/grok-linux-arm64/-/grok-linux-arm64-1.0.41.tgz',
    integrity: 'sha512-6g8fHFwKb/jdo3XTGXMiA5FrzzUi6q5nKtT3+eXNbNKGtMOmN4t7NNh+IK3S6FlWcG+slL1Po2YDaNgMZ6swqg==',
    brotliFrom: 'bin/grok.br',
    binInPackage: 'bin/grok-native',
    binName: 'grok',
    downloadBytes: 44233139,
  }),
}));

/**
 * The manifest entry for `provider` ON A GIVEN PLATFORM AND CPU. Everything that
 * installs or resolves a runner asks this rather than reading MANIFEST directly,
 * so the Mac, Windows and (#5419) Linux answers can never drift into separate resolvers.
 *
 * On win32 the openai entry is the darwin one with the Windows build's url,
 * integrity, binary path and size laid over it (the name is shared; the version is the
 * Windows entry's own). A Windows CPU with no published build (ia32) gets the
 * x64 entry, so install()'s arch guard refuses it BY NAME before a byte moves,
 * exactly as an Intel Mac is refused against the arm64 pin.
 * `platform`/`arch` default to this process; they are parameters so the win32
 * answer is assertable from the Mac CI runs on.
 */
function manifestFor(provider, platform = process.platform, arch = process.arch) {
  if (!Object.hasOwn(MANIFEST, provider)) return null;
  const base = MANIFEST[provider];
  if (provider === 'openai' && platform === 'win32') {
    const build = CODEX_WIN32[arch] || CODEX_WIN32.x64;
    return Object.freeze({ ...base, ...build, binName: 'codex.exe' });
  }
  if (provider === 'grok' && platform === 'darwin' && GROK_DARWIN[arch]) {
    return Object.freeze({ ...base, ...GROK_DARWIN[arch] });
  }
  /* Windows: Grok's own Windows build (a CPU with none gets x64, refused by name by the
     arch guard, as codex does); Gemini's bundle is the same tarball on every platform, so
     only its stable name changes, to the .cmd launcher managedBin names (see winNodeLauncher). */
  if (provider === 'grok' && platform === 'win32') {
    return Object.freeze({ ...base, ...(GROK_WIN32[arch] || GROK_WIN32.x64), binName: 'grok.exe' });
  }
  if (provider === 'gemini' && platform === 'win32') {
    return Object.freeze({ ...base, binName: 'gemini.cmd' });
  }
  /* #5419 slice 2: Linux takes its own Codex and Grok builds (a CPU with none gets x64, refused by name by the arch
     guard, as on Windows); the Mac's POSIX install path, stable symlink and node launcher serve it unchanged, and
     Gemini's bundle is the same tarball everywhere. */
  if (provider === 'openai' && platform === 'linux') {
    return Object.freeze({ ...base, ...(CODEX_LINUX[arch] || CODEX_LINUX.x64) });
  }
  if (provider === 'grok' && platform === 'linux') {
    return Object.freeze({ ...base, ...(GROK_LINUX[arch] || GROK_LINUX.x64) });
  }
  return base;
}

/**
 * The one stable path a managed tarball runner is reached by, for a manifest entry
 * from manifestFor(). Mac: the `codex` symlink beside the tree. Windows: the binary
 * inside the tree itself (no symlink; see CODEX_WIN32). `platform` picks the path
 * FLAVOUR too, for the same reason pathextCandidates does.
 */
/**
 * The Windows "this build ran" marker: written ONLY after `codex.exe --version`
 * succeeded, removed before any new tree is swapped in, and naming the build it
 * vouches for (version + binary path) so an older marker cannot vouch for a newer
 * tree. resolveBin's win32 managed rung requires it; see the comment there.
 */
/* The Windows Gemini and Grok installs keep one too, in their own folder: a grok.exe that
   failed its --version can survive antivirus the same way codex.exe can. `provider`
   defaults to 'openai', so every existing caller names the same file it always did. */
function verifiedMarker(platform = process.platform, provider = 'openai') {
  const flavour = platform === 'win32' ? path.win32 : path;
  return flavour.join(managedRoot(), provider, '.verified');
}
const verifiedStamp = (m) => `${m.version} ${m.binInPackage}`;
function isVerified(m, platform = process.platform, provider = 'openai') {
  try { return fs.readFileSync(verifiedMarker(platform, provider), 'utf8').trim() === verifiedStamp(m); } catch { return false; }
}
/* kosmos#8593 (Windows): the swap lock. install() writes `<runners>/openai/.swapping` ({ pid, at }) before a Windows
   tree swap takes the old tree away, and removes it when the job ends, either way. A Windows Codex agent's supervisor
   (win32codexsup.js) waits on it before each turn, because it spawns the codex.exe it resolved once, without asking
   resolveBin. A lock older than SWAP_LOCK_STALE_MS is a board that died mid-swap, and is ignored. */
const SWAP_LOCK = '.swapping';
const SWAP_LOCK_STALE_MS = 15 * 60 * 1000;
/**
 * Resolves true once no swap lock covers `bin` (at once when `bin` is not the managed Windows Codex, or there is no
 * lock), or false when `timeoutMs` passed with the lock still up, after which the caller runs its turn as before.
 * Never rejects. o: { timeoutMs = 180000, pollMs = 250, now = Date.now }.
 */
/* The lock that covers `bin`, found FROM THE BIN ITSELF (the openai folder above its pkg/ tree), or null when `bin` is
   not inside a managed Codex tree. From the bin, not from managedRoot(): a supervisor and the board can spell the same
   folder differently (an 8.3 name, forward slashes, \\?\, another root setting), and the lock beside the tree the bin
   is in is the one that matters. Pure. */
function swapLockFor(bin) {
  const p = String(bin || '').replace(/\//g, '\\').replace(/^\\\\\?\\(?=[a-z]:\\)/i, '');
  /* kosmos#5953 slice 4: Kosmos's Muse Code (one exe, <runners>\muse\muse.exe) has a lock of its own, beside it. */
  const m = /^(.*\\openai)\\pkg\\/i.exec(p) || /^(.*\\muse)\\muse\.exe$/i.exec(p);
  return m ? `${m[1]}\\${SWAP_LOCK}` : null;
}
async function waitForSwap(bin, o = {}) {
  const lock = swapLockFor(bin);
  if (!lock) return true;
  const now = o.now || Date.now;
  const timeoutMs = Number.isFinite(o.timeoutMs) ? o.timeoutMs : 180000;
  const pollMs = Number.isFinite(o.pollMs) ? o.pollMs : 250;
  const until = now() + timeoutMs;
  for (;;) {
    /* Its age is the FILE's (mtime), not what it says: a lock a crash left half-written still goes stale. A lock that
       cannot be read for any reason but its absence counts as held, until the cap. */
    let held = false;
    try { held = now() - fs.statSync(lock).mtimeMs < SWAP_LOCK_STALE_MS; } catch (e) { held = !!e && e.code !== 'ENOENT'; }
    if (!held) return true;
    if (now() >= until) return false;
    await new Promise((r) => setTimeout(r, pollMs));
  }
}
/* kosmos#8593 (Windows): the version an EARLIER build's marker vouches for, when it vouches for the same binary path as
   the pin (`<x.y.z> <binInPackage>`), else null. A marker naming another path does not vouch for what is at managedBin
   now, so it is not read as an older install of it. */
function verifiedVersion(m, platform = process.platform, provider = 'openai') {
  let text;
  try { text = fs.readFileSync(verifiedMarker(platform, provider), 'utf8').trim(); } catch { return null; }
  const sp = text.indexOf(' ');
  if (sp < 0 || text.slice(sp + 1) !== m.binInPackage) return null;
  const v = text.slice(0, sp);
  return /^\d+\.\d+\.\d+$/.test(v) ? v : null;
}

/* kosmos#8593: the version of the managed Mac/Linux tree on disk, read from the package.json its npm tarball carries
   (unpacked with --strip-components 1, so it sits at <runner>/pkg/package.json; Codex writes its version as
   "<version>-<platform>-<arch>", e.g. "0.149.1-darwin-arm64"). null when it cannot be read: an older install, a tree
   from elsewhere, a tarball with no package.json. Read, not run: resolveBin is on hot paths and --version is not. */
/* kosmos#8593 review 3: true when a is an older x.y.z than b. Only OLDER counts as stale: a newer managed tree (another
   board with a later pin sharing this root) is never downgraded, and two boards cannot replace each other's tree. */
function olderVersion(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  if (pa.length !== 3 || pb.length !== 3 || pa.some((n) => !Number.isInteger(n)) || pb.some((n) => !Number.isInteger(n))) return false;
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pa[i] < pb[i];
  return false;
}
function installedVersion(provider, platform = process.platform) {
  if (platform === 'win32') return null;   // Windows has its own .verified marker, which names the version
  try {
    const v = JSON.parse(fs.readFileSync(path.join(managedRoot(), provider, 'pkg', 'package.json'), 'utf8')).version;
    if (typeof v !== 'string') return null;
    const m = /^(\d+\.\d+\.\d+)(?:-[a-z0-9]+-[a-z0-9]+)?$/.exec(v.trim());
    return m ? m[1] : null;
  } catch { return null; }
}

/* kosmos#8593 (a Codex the person installed): the version of a Codex Kosmos did not install, read off its files, never
   run (resolveBin is on hot paths). Two shapes are known on a Mac: the npm package (`npm i -g @openai/codex`, which
   is also what Homebrew's node puts at /opt/homebrew/bin/codex -> ../lib/node_modules/@openai/codex/bin/codex.js),
   whose package.json names it, and Homebrew's cask (/opt/homebrew/Caskroom/codex/<version>/...), whose folder does.
   Anything else answers null: an unreadable version is never called stale, the same rule installedVersion follows. */
function legacyCodexVersion(bin) {
  const clean = (v) => {
    // The same shape installedVersion accepts (a platform suffix or none); a dotted prerelease (0.150.0-alpha.1) reads null.
    const m = typeof v === 'string' ? /^(\d+\.\d+\.\d+)(?:-[a-z0-9]+-[a-z0-9]+)?$/.exec(v.trim()) : null;
    return m ? m[1] : null;
  };
  let real;
  try { real = fs.realpathSync(bin); } catch { return null; }
  const cask = /\/Caskroom\/codex\/([^/]+)\//.exec(real);
  if (cask) return clean(cask[1]);
  // The npm launcher is <pkg>/bin/codex.js, so its package.json is one folder up; two looks, then stop.
  let dir = path.dirname(real);
  for (let i = 0; i < 2; i += 1) {
    try {
      const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (pj && pj.name === '@openai/codex') return clean(pj.version);
    } catch { /* not here */ }
    dir = path.dirname(dir);
  }
  return null;
}

/* kosmos#9374: models an older Codex refuses, by id prefix, with the first Codex version measured to run them. Only
   what was measured is listed: gpt-6-astra was refused by 0.149.1 ("requires a newer version of Codex") and answered on
   0.169.0 (kosmos#8593, 2026-11-29). The true minimum lies somewhere between, so a Codex in that gap is called too old:
   at worst one restart onto the pin, never a refused agent left alone. A model not listed is one any Codex runs, so an
   agent on it is never restarted for this (a restart starts the conversation over). */
const CODEX_MODEL_MIN = Object.freeze([Object.freeze({ prefix: 'gpt-6', min: '0.169.0' })]);
/** False only when this Codex version is known too old for this model. An unreadable version or model is true. */
function codexCanRun(version, model) {
  const id = typeof model === 'string' ? model.trim().toLowerCase() : '';
  if (!id || !version) return true;
  const need = CODEX_MODEL_MIN.find((m) => id === m.prefix || id.startsWith(m.prefix + '-') || id.startsWith(m.prefix + '.'));
  return !(need && olderVersion(version, need.min));
}

/* kosmos#8598: the record a proved upgrade leaves beside the tree (see install). */
const UPGRADE_STAMP = 'upgraded.json';
function writeUpgradeStamp(destDir, rec) {
  const file = path.join(destDir, UPGRADE_STAMP);
  try {
    if (!rec) { fs.rmSync(file, { force: true }); return; }
    const tmp = `${file}.${process.pid}.tmp`;   // review 7: whole or absent, never half-written
    fs.writeFileSync(tmp, JSON.stringify(rec) + '\n');
    fs.renameSync(tmp, file);
  } catch { /* best effort: a missing record restarts nobody */ }
}
/** { from, to, at } for the last proved upgrade of this provider's managed runner, or null. */
function upgradeStamp(provider = 'openai') {
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(managedRoot(), provider, UPGRADE_STAMP), 'utf8'));
    if (!rec || typeof rec.to !== 'string' || !Number.isFinite(rec.at)) return null;
    return { from: typeof rec.from === 'string' ? rec.from : null, to: rec.to, at: rec.at };
  } catch { return null; }
}

function managedBin(m, platform = process.platform, provider = 'openai') {
  const flavour = platform === 'win32' ? path.win32 : path;
  /* #3713: each managed runner has its own folder under managedRoot(), named for its
     provider, which is where install() stages it (`destDir`). This defaulted to 'openai'
     when that was the only one; the default keeps every existing caller's answer. */
  const dest = flavour.join(managedRoot(), provider);
  /* A node program on Windows (Gemini) is reached through the .cmd launcher beside its
     tree, the Windows spelling of the Mac's shell launcher (see winNodeLauncher). */
  if (platform === 'win32' && m.launcher === 'node') return flavour.join(dest, m.binName);
  if (platform === 'win32') return flavour.join(dest, 'pkg', ...m.binInPackage.split('/'));
  return flavour.join(dest, m.binName);
}

/**
 * Where managed runners live. An installed Kosmos keeps them inside
 * KOSMOS_HOME beside app/ and runtime/ (this file runs from app/engine,
 * same derivation as update.js's installedRoot); a from-source checkout
 * falls back to the well-known install home so a dev board and an
 * installed board resolve the same managed runner rather than each
 * installing their own.
 */
/* ⚠️ Keys on `os.homedir()` DIRECTLY, NOT homeDir(). Deliberate and worth
   naming, because the asymmetry with resolveBin's claude rung is exactly
   the shape homeDir()'s own comment argues against: this path has its own
   sandbox seam (AGENT_WORKFORCE_RUNNERS_DIR) that the tests use, so adding
   a second one here would give one directory two ways to be redirected. */
function managedRoot() {
  // Testing / self-host seam, same contract as the other AGENT_WORKFORCE_*
  // path overrides: a harness points this at a sandbox so no test ever
  // touches a real install's runners.
  if (process.env.AGENT_WORKFORCE_RUNNERS_DIR) return process.env.AGENT_WORKFORCE_RUNNERS_DIR;
  const home = path.resolve(__dirname, '..', '..');
  const installed = fs.existsSync(path.join(home, 'runtime', 'bin', 'node'))
                 && fs.existsSync(path.join(home, 'app', 'server.js'));
  const base = installed ? home : path.join(os.homedir(), '.local', 'share', 'kosmos');
  return path.join(base, 'runners');
}

/**
 * The names win32 will actually launch for a path written WITHOUT a suffix.
 *
 * 🛑 WHY THIS EXISTS (#570). Claude's canonical rung is `<home>/.local/bin/claude`
 * -- no `.exe`, because the vendor's POSIX install has none. On Windows the file
 * on disk is `claude.exe`, so `statSync` on the canonical string throws and
 * `isRunnable` said FALSE for a runner that is present and demonstrably
 * launchable. Measured on the Windows box: `resolveBin('claude').present` read
 * false while `spawnSync` ON THAT EXACT STRING ran Claude and printed its
 * version -- because win32 appends a PATHEXT suffix when it resolves an image,
 * for an absolute path and not only for a bare PATH name. So the SPAWN was never
 * broken; the presence GATE in front of it was, and creation refused with "we
 * could not find Claude Code on this computer" while Claude Code sat right there.
 * ⚠️ A FALSE NEGATIVE, WHICH IS THE SAFE DIRECTION AND STILL WRONG. It refused a
 * good machine rather than vouching for a bad one, which is why it never showed
 * up as a crash -- it showed up as Windows simply never being able to make an
 * agent.
 * ⚠️ THE SUFFIX IS ONLY EVER ADDED, NEVER SUBSTITUTED, and only when the path
 * carries no extension of its own: an operator who points
 * AGENT_WORKFORCE_CLAUDE_BIN at a specific file gets that file's answer, not a
 * sibling's.
 */
function pathextCandidates(p, platform = process.platform, env = process.env) {
  if (platform !== 'win32') return [p];
  /* 🛑 path.win32.extname, NOT path.extname -- this function committed, inside
     itself, the very bug it exists to fix. Bare `path.extname` is the HOST's
     flavour: on a Mac it is the POSIX one, which does not treat a backslash as a
     separator, so it reads `C:\Users\a\.local\bin\claude` as a single basename
     and returns ".local\bin\claude". Non-empty, so the win32 branch concluded the
     path already carried a suffix and offered no candidates -- correct on
     Windows, inert everywhere else, and therefore invisible to me while every
     measurement I ran was on Windows. CI on the Mac caught it, which is the
     machine whose blind spot the injected platform exists to remove.
     ⇒ The path FLAVOUR must be chosen by the platform being REASONED ABOUT,
     never by the one doing the reasoning. */
  if (path.win32.extname(p)) return [p];
  /* The machine's own list, because it is the list the loader will use; the
     literal is the documented Windows default for the case where the variable
     is missing from a stripped environment. */
  const exts = String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
    .split(';').map((e) => e.trim()).filter(Boolean);
  return [p, ...exts.map((e) => p + e)];
}

/**
 * Present means RUNNABLE: a plain file with an exec bit. A directory or a
 * stripped file at a runner path reading as present is the exact
 * folder-sails-through trap setup.sh's check_claude_code documents from
 * #133 -- status would vouch for a runner that cannot start an agent.
 *
 * ⚠️ #570: on win32 the SUFFIXED names are tried too (see pathextCandidates),
 * because that is what the platform will actually launch. Every candidate still
 * has to clear the SAME isFile + X_OK assertions -- the #133 trap is not widened
 * by looking in one more place for the file, only by lowering the bar for what
 * counts as one, which this does not do.
 */
function isRunnable(p) {
  return runnableCandidate(p) !== null;
}

/**
 * The file the platform would actually launch for `p` (the first of pathextCandidates that
 * clears runnableExactly), or null. isRunnable is this answer as a yes/no, so a caller that
 * needs the FILE (the Windows sign-in line names it) asks the same question in the same spelling.
 *
 * `platform`/`env` are injectable (default the host's) so a caller REASONING ABOUT win32 from a
 * POSIX host gets the win32 answer -- the same seam pathextCandidates and runnableExactly carry,
 * and the reason win32launch.binFor (#3323) can ask "would Windows launch this path" off the box.
 */
function runnableCandidate(p, platform = process.platform, env = process.env) {
  for (const candidate of pathextCandidates(p, platform, env)) {
    if (runnableExactly(candidate, platform, env)) return candidate;
  }
  return null;
}

/**
 * On win32 executability is the EXTENSION, not a mode bit: the loader launches a
 * file only if its suffix is in PATHEXT (.COM/.EXE/.BAT/.CMD/...). #2183's
 * pathextCandidates already encodes this; this is the same list, asked as a
 * yes/no about a specific path. Uses `path.win32.extname` so the answer is
 * correct when the platform is REASONED ABOUT from a POSIX host (the
 * pathextCandidates lesson), and matches case-insensitively because Windows
 * does. Empty extension -> not runnable (the #2270 case: a plain `claude`).
 */
function hasExecutableExt(p, env = process.env) {
  const ext = path.win32.extname(String(p)).toUpperCase();
  if (!ext) return false;
  const exts = String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
    .split(';').map((e) => e.trim().toUpperCase()).filter(Boolean);
  return exts.includes(ext);
}

/* `platform`/`env` are injectable (default the host's) so the win32 branch is
   testable from the POSIX box CI runs on -- the same seam pathextCandidates
   carries. NOT threaded through `isRunnable`, which is used as an Array
   callback (element, index, array) and must stay single-argument (see
   engine.runnable-not-directory.test.js). isRunnable calls this with the host
   platform, which is correct on the machine it actually runs on. */
function runnableExactly(p, platform = process.platform, env = process.env) {
  try {
    const st = fs.statSync(p); // follows symlinks, which is the point
    if (!st.isFile()) return false;
    /* 🛑 X_OK IS A NO-OP ON WIN32 (#2270). Node documents an X_OK access check
       as behaving like F_OK on Windows, and chmod there only toggles the
       read-only bit, so BOTH halves of the POSIX check are inert: a plain,
       extensionless `claude` reads as runnable and Kosmos reports a runner it
       cannot launch. On win32 the real question is the extension, ask THAT. */
    if (platform === 'win32') return hasExecutableExt(p, env);
    // POSIX: X_OK, not `mode & 0o111`: the mode bits answer "can SOMEBODY
    // execute this", and a root-owned 0o700 binary passes that while failing at
    // launch for us. accessSync asks the only question that matters -- can THIS
    // process run it.
    //
    // 📌 The count of who calls this is held by the sweep in
    // engine.runnable-not-directory.test.js, not by a census in this comment.
    // Two earlier drafts of that census were stale; both are in the plan.
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

/**
 * The home every rung of this module keys on.
 *
 * ⚠️ ONE derivation, because the two halves of an install used to disagree:
 * `resolveBin`'s canonical rung honoured AGENT_WORKFORCE_HOME while the
 * find-it-elsewhere probe read the real machine, so a harness that sandboxed
 * the first would symlink the sandbox's canonical path at the operator's live
 * `claude`. A sandbox that reaches the real machine is not a sandbox.
 */
function homeDir() {
  /* 🛑 `os.homedir()` DIRECTLY, not a module-level const (#1432). This
     function was already lazy about the env var and fell back to a HOME
     frozen at require time, so the sandbox seam worked and the fallback
     did not. Half a lazy resolver reads as a whole one. */
  return process.env.AGENT_WORKFORCE_HOME || os.homedir();
}

/**
 * ONE priority list for where a provider's runner binary lives:
 *
 *   1. the env override (AGENT_WORKFORCE_CODEX_BIN), the test-and-harness
 *      contract every other bin path in this codebase honors
 *   2. the managed location this module installs into
 *   3. the legacy Homebrew path, for the Macs that hand-installed codex
 *      before this machinery existed
 *
 * Returns { bin, present, managed, overridden }. With the override set,
 * `bin` is the override, `present` is whether it exists, and `overridden`
 * is true. Otherwise `bin` is the first existing of managed-then-legacy,
 * or the managed path when nothing exists anywhere (so callers always
 * get the place an install would land, never '').
 *
 * ⚠️ THE THREE RUNGS ABOVE ARE THE OPENAI ONES. This function answers for BOTH
 * providers and the claude branch is different in kind: its rungs are the env
 * override then the VENDOR's canonical `~/.local/bin/claude`, with `managed`
 * always false, because a vendor-external kind has no Kosmos-managed location
 * to install into.
 *
 * ⚠️ ONLY THE CLAUDE BRANCH KEYS ON homeDir(). The openai rungs go through
 * managedRoot(), which keys on os.homedir() directly and has its own sandbox
 * seam (AGENT_WORKFORCE_RUNNERS_DIR) -- see its comment. Both branches DO
 * share isRunnable(). An earlier version of this line claimed both shared
 * both, which contradicted managedRoot's own comment sixty lines up.
 *
 * 📌 This block was stranded for one iteration -- it sat above isRunnable() and
 * homeDir() rather than above the function it documents, so it described the
 * wrong thing to any reader who trusted its position.
 */
/* #3568: the name the pane will show for an agy path. tmux reports the file that runs, after
   symlinks, so a link called agy that points at agy-1.2.10 shows agy-1.2.10. Falls back to the
   given name when the path cannot be resolved (it does not exist yet). */
function agyRealName(bin) {
  const given = String(bin || '');
  try { return path.basename(fs.realpathSync(given)); } catch { return path.basename(given); }
}
/* The name an agy binary may have: `agy` on a Mac (the pane shows it), `agy` or `agy.exe` on Windows. */
function isAgyName(name, platform = process.platform) {
  const n = String(name || '');
  if (platform === 'win32') return /^agy(\.exe)?$/i.test(path.win32.basename(n));
  return n === 'agy';
}

/* ---- #3568: Antigravity (agy) on Windows ------------------------------------------------------
 * MEASURED on a Windows 11 box (2026-09-26): Google's own install.ps1 reads a per-CPU update manifest
 * { version, url, sha512 } from the URL below, downloads the exe, checks its SHA-512 and then runs
 * `agy.exe install`, which edits PATH and the shell profiles. Kosmos does the first half only: the
 * manifest, the download, the SHA-512 (hex, the manifest's own), AND the Authenticode signature, which
 * must be Valid and signed by Google LLC (agy 1.2.11: CN=Google LLC, O=Google LLC, DigiCert G4). It
 * never runs `agy install`, and writes nothing outside its own runners folder.
 * ⚠️ NOT PINNED, AND IT CANNOT BE: agy runs a self-update check on every print run (measured) and
 * replaces its own exe in place with Google's next release. So the pin is Google's signature, checked
 * here on the bytes Kosmos installs; the updater is Google's own, updating Google's own program.
 */
const AGY_MANIFEST_BASE = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/';
const AGY_MANIFEST = Object.freeze({ x64: 'windows_amd64.json', arm64: 'windows_arm64.json' });
const AGY_DOWNLOAD_HOSTS = Object.freeze(['storage.googleapis.com', 'dl.google.com']);
const AGY_SIGNER = /^CN=Google LLC(,|$)/;
const AGY_SIGNER_ORG = /(^|,\s*)O=Google LLC(,|$)/;
/* Host-flavoured paths: they are opened on this machine (on Windows the same as path.win32). */
function agyWin32Dir() { return path.join(managedRoot(), 'antigravity'); }
function agyWin32Bin() { return path.join(agyWin32Dir(), 'agy.exe'); }
function agyWin32Marker() { return path.join(agyWin32Dir(), '.verified'); }
/* The marker names the file it vouches for; written only after the checks and --version passed, and
   removed before a new exe is put in place. */
function agyWin32Verified(bin) {
  try { return JSON.parse(fs.readFileSync(agyWin32Marker(), 'utf8')).bin === bin; } catch { return false; }
}

/** The manifest's answer, checked. { version, url, sha512 } or throws a plain error. Pure. */
function agyCheckManifest(m) {
  const plain = (msg) => Object.assign(new Error(msg), { plain: true });
  if (!m || typeof m !== 'object') throw plain('Google\'s Antigravity update list did not answer in a form Kosmos knows, so nothing was downloaded');
  const version = String(m.version || '');
  const sha512 = String(m.sha512 || '').toLowerCase();
  let u;
  try { u = new URL(String(m.url || '')); } catch { u = null; }
  if (!/^\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?$/.test(version) || !/^[0-9a-f]{128}$/.test(sha512)
    || !u || u.protocol !== 'https:' || !AGY_DOWNLOAD_HOSTS.includes(u.hostname)) {
    throw plain('Google\'s Antigravity update list did not answer in a form Kosmos knows, so nothing was downloaded');
  }
  return { version, url: u.toString(), sha512 };
}

/* GET a small JSON document over https (the manifest). */
function fetchJson(url, getter) {
  const get = getter || https.get;
  return new Promise((resolve, reject) => {
    const req = get(url, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`the download answered ${res.statusCode}`)); return; }
      let body = '';
      res.on('data', (c) => { body += c; if (body.length > 64 * 1024) req.destroy(new Error('the update list was too large')); });
      res.on('end', () => { try { resolve(JSON.parse(body.replace(/^\uFEFF/, ''))); } catch (e) { reject(Object.assign(new Error('Google\'s Antigravity update list could not be read, so nothing was downloaded'), { plain: true })); } });
      res.on('error', reject);
    });
    req.setTimeout(30000, () => req.destroy(new Error('the download stalled (no data for 30s)')));
    req.on('error', reject);
  });
}

function fileSha512Hex(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha512');
    const s = fs.createReadStream(file);
    s.on('data', (c) => h.update(c));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

/* kosmos#9389: the environment for the Windows PowerShell 5.1 that reads a signature. A board started from a
   PowerShell 7 window carries 7's PSModulePath; with it, 5.1 cannot load Microsoft.PowerShell.Security, so
   Get-AuthenticodeSignature errors and a genuine Google download read as unsigned (measured on windows-latest, run
   46268443591, with PSModulePath deleted as the control). Deleted in any spelling, as win32launch does for agents
   (#5385): unset, 5.1 rebuilds its own. Pure; exported for the test. */
function signatureEnv(base, file) {
  return envDelete(Object.assign({}, base, { KOSMOS_SIGNED_FILE: file }), 'PSModulePath');
}

/* Authenticode, asked of Windows itself: { status, subject }. The path rides in the environment, not
   the command, so no quoting can change what is run. Exported for the Windows arm of the #9389 test. */
function authenticodeOf(file) {
  return new Promise((resolve) => {
    const ps = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = '$s = Get-AuthenticodeSignature -LiteralPath $env:KOSMOS_SIGNED_FILE; '
      + '[Console]::Out.Write((@{ status = [string]$s.Status; subject = [string]$s.SignerCertificate.Subject } | ConvertTo-Json -Compress))';
    execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 60000, env: signatureEnv(process.env, file) },
      (err, stdout) => {
        if (err) { resolve({ status: 'Unknown', subject: '', unchecked: signatureUnchecked(err) }); return; }
        // kosmos#9390: no status means Get-AuthenticodeSignature never answered (it always reports one when it runs). This
        // script does not stop on a cmdlet error, so a Security module that will not load (as #9389's did, before
        // signatureEnv) still exits 0 and prints an empty status: that is a check that could not run, not a file that is not Google's.
        try { const j = JSON.parse(String(stdout).trim()); const status = String(j.status || ''); resolve(status ? { status, subject: String(j.subject || '') } : { status: '', subject: '', unchecked: 'Windows PowerShell gave no signature status for the download' }); }
        catch { resolve({ status: 'Unknown', subject: '', unchecked: 'Windows PowerShell answered in a form Kosmos could not read' }); }
      });
  });
}
/* kosmos#9390: why a signature check could not RUN, in words a person can read (a timeout, no PowerShell, or
   PowerShell's own first error line), so it is never told "not signed by Google" for an environment failure.
   execFile's message is "Command failed: <the command>" then stderr, so the reason is read from the lines after the
   first; win32update's powershellReason filter drops PowerShell's position and category lines, and here CLIXML's own XML
   lines too. Pure. */
function signatureUnchecked(err) {
  const e = err || {};
  if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'Windows PowerShell answered with far more than a signature';
  if ((e.killed && e.signal === 'SIGTERM') || e.code === 'ETIMEDOUT') return 'Windows did not answer in time';
  if (e.signal) return `Windows PowerShell was stopped (${e.signal})`;
  if (e.code === 'ENOENT') return 'Windows PowerShell is not where Windows keeps it';
  // Any other string code is a spawn refusal (EACCES, EPERM: policy or antivirus): PowerShell never started.
  if (typeof e.code === 'string') return `Windows would not start PowerShell (${e.code})`;
  const line = String(e.message || '').split(/\r?\n/).slice(1).map((l) => l.trim())
    .find((l) => l && !/^(#< CLIXML|<|At line:|\+|CategoryInfo|FullyQualifiedErrorId)/.test(l));   // `<`: CLIXML's own XML
  return line ? line.slice(0, 200) : `Windows PowerShell ended with code ${e.code}`;
}
/* kosmos#8593 (Windows): whether any process runs a program from inside `dir` (the managed runner folder): true, false,
   or null when Windows could not be asked (no answer, no sentinel), which callers treat as running. One CIM read of every
   process's image path, compared here in node (the whole check, PowerShell start included, measured ~0.45 s on the
   Windows box: every same-drive path is resolved, a few hundred cheap local reads).
   🛑 ONE FOLDER HAS SEVERAL SPELLINGS, and a miss here reads "nothing running", the unsafe answer. Windows reports a
   program's path in the form it was STARTED by, which can mix 8.3 short and long parts (measured on the Windows box
   2026-11-17: a program started under C:\...\LONGTE~1\... reports that form, whichever form the folder is asked by). So
   both sides are resolved (fs.realpathSync.native gives the one long, real form, through 8.3 names and junctions) and
   compared case-insensitively with a trailing separator, so a sibling that merely shares the prefix (openai-old) does not
   count. A folder that cannot be resolved for any reason but its absence is no answer (null); a program path that cannot
   be resolved is compared as reported.
   🛑 RESOLVING A PATH CAN HANG: a program started from a network drive that has since gone away holds realpath for the
   whole SMB timeout. So only paths on the managed folder's own local drive are resolved (a program anywhere else
   cannot be inside it, unless a subst drive points into it, which Kosmos never does), they are resolved OFF the event
   loop (fs.realpath.native), and the whole answer has a deadline after which it is no answer (null, read as running).
   NOT COVERED: a process whose image path Windows will not tell this (non-elevated) board, an elevated or another
   user's process, is dropped and so cannot count. Kosmos starts its Codex agents as this user, unelevated, so they are
   always readable; a Codex someone started elevated by hand from the managed folder is not seen. */
const RUNNING_OK = 'KOSMOS-RUNNING-READ-OK';
const RUNNING_DEADLINE_MS = 20000;
/* kosmos#8659: the deadline of the Windows upgrade's last look before the swap, from the slowest earlier look on the
   same machine that answered: three times that, at least 5 s and at most 20 s. While it runs, agent turns wait behind
   the swap lock, so it stays short; but a fixed 5 s timed out on every try on a box where the look itself takes
   longer, and the upgrade never landed. */
const LAST_LOOK_MIN_MS = 5000;
const LAST_LOOK_MAX_MS = 20000;
function lastLookDeadlineMs(slowestMs) {
  const s = Number.isFinite(slowestMs) && slowestMs > 0 ? slowestMs : 0;
  return Math.min(LAST_LOOK_MAX_MS, Math.max(LAST_LOOK_MIN_MS, Math.ceil(3 * s)));
}

function managedProcessRunning(dir, opts) {
  const ms = (opts && Number.isFinite(opts.deadlineMs) && opts.deadlineMs > 0) ? opts.deadlineMs : RUNNING_DEADLINE_MS;
  let timer = null;
  const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  if (timer && typeof timer.unref === 'function') timer.unref();
  const answer = realpathNative(dir).then(
    (root) => readRunning(root, [String(dir), root], ms),
    (e) => (e && e.code === 'ENOENT' ? false : null));   // no folder: nothing can run from it; any other refusal: no answer
  return Promise.race([deadline, answer]).finally(() => clearTimeout(timer));
}
function readRunning(root, forms, ms = RUNNING_DEADLINE_MS) {
  return new Promise((resolve) => {
    const ps = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    // UTF-8 out, so a folder name outside the console's code page reaches node intact.
    const script = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; '
      + 'Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { $_.ExecutablePath } | Where-Object { $_ } | Sort-Object -Unique | ForEach-Object { [Console]::Out.WriteLine($_) }; '
      + `[Console]::Out.WriteLine('${RUNNING_OK}')`;
    execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: ms, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },   // ends with the deadline
      (err, stdout) => {
        const paths = err ? null : parseExePaths(stdout);
        if (paths === null) { resolve(null); return; }
        exeUnder(paths, root, undefined, forms).then(resolve, () => resolve(null));
      });
  });
}
const realpathNative = (p) => new Promise((res, rej) => fs.realpath.native(p, (e, r) => (e ? rej(e) : res(r))));
/** What managedProcessRunning's PowerShell printed -> the program paths, or null without the sentinel. Pure. */
function parseExePaths(out) {
  const lines = String(out == null ? '' : out).split(/\r?\n/).map((l) => l.trim());
  if (!lines.includes(RUNNING_OK)) return null;
  return lines.filter((l) => l && l !== RUNNING_OK);
}
/**
 * Whether any of `paths` (as Windows reported them) lies inside `root` (already resolved): a Promise<boolean>.
 * A path that already starts with the root, or with another spelling of it in `forms`, counts at once; otherwise only a
 * path on one of those spellings' own drives is resolved (see managedProcessRunning on why). `real` is the seam
 * (sync or async).
 */
async function exeUnder(paths, root, real = realpathNative, forms = [root]) {
  const norm = (s) => String(s).replace(/[\\/]+$/, '').toLowerCase() + '\\';
  const bases = [...new Set([root, ...forms].map(norm))];
  const inside = (p) => bases.some((b) => String(p).toLowerCase().startsWith(b));
  const drives = new Set(bases.map((b) => (/^[a-z]:\\/.test(b) ? b.slice(0, 2) : null)).filter(Boolean));
  const toResolve = [];
  for (const raw of paths) {
    // A path Windows gives in its long-path form (\\?\C:\...) is the same path; read without the prefix.
    const p = String(raw).replace(/^\\\\\?\\(?=[a-z]:\\)/i, '');
    if (inside(p)) return true;
    const drive = /^[a-z]:\\/i.test(p) ? p.slice(0, 2).toLowerCase() : null;
    if (drive && drives.has(drive)) toResolve.push(p);
  }
  const resolved = await Promise.all(toResolve.map(async (p) => { try { return await real(p); } catch { return p; } }));
  return resolved.some(inside);
}
/** Whether an Authenticode answer is Google's. Pure. */
function agySignedByGoogle(sig) {
  return !!sig && sig.status === 'Valid' && AGY_SIGNER.test(String(sig.subject || '')) && AGY_SIGNER_ORG.test(String(sig.subject || ''));
}

/**
 * Install agy on Windows. Resolves { ok, version?, because? }; never rejects. Seams (tests):
 * { arch, fetchManifest(url), download(url, file, job), signature(file), prove(bin, done) }.
 */
let agyWin32Job = null;
function installAntigravityWin32(opts) {
  if (agyWin32Job) return agyWin32Job;
  const o = opts || {};
  const name = 'Antigravity';
  agyWin32Job = (async () => {
    const arch = o.arch || process.arch;
    const file = AGY_MANIFEST[arch];
    if (!file) return { ok: false, because: `Google publishes no Windows Antigravity for this kind of processor (${arch}), so nothing was downloaded` };
    const dir = agyWin32Dir();
    const tmpDir = path.join(managedRoot(), '.tmp');
    const staging = path.join(tmpDir, `antigravity-${process.pid}-${Date.now()}.exe`);
    let stage = 'download';
    try {
      const m = agyCheckManifest(await (o.fetchManifest || fetchJson)(AGY_MANIFEST_BASE + file));
      fs.mkdirSync(tmpDir, { recursive: true });
      const job = { receivedBytes: 0, totalBytes: null };
      await (o.download || download)(m.url, staging, job);
      stage = 'verify';
      if (await fileSha512Hex(staging) !== m.sha512) {
        return { ok: false, because: 'the Antigravity download did not match the checksum Google publishes for it, so it was discarded' };
      }
      const sig = await (o.signature || authenticodeOf)(staging);
      // kosmos#9390: a check that could not run is said as that; the file is discarded either way (fail closed).
      if (sig && sig.unchecked) {
        return { ok: false, because: `Kosmos could not check the Antigravity download's signature on this computer (${sig.unchecked}), so it was discarded` };
      }
      if (!agySignedByGoogle(sig)) {
        return { ok: false, because: 'the Antigravity download is not signed by Google, so it was discarded' };
      }
      stage = 'swap';
      fs.mkdirSync(dir, { recursive: true });
      try { fs.rmSync(agyWin32Marker(), { force: true }); } catch { /* none */ }
      const bin = agyWin32Bin();
      const old = bin + '.old-' + process.pid;
      /* An agy already there (a reinstall) is moved aside first; lstat, because presence here is "is
         something at that name", not "can it run". */
      let there = false;
      try { fs.lstatSync(bin); there = true; } catch { there = false; }
      if (there) await renameRetrying(bin, old, 'win32');
      await renameRetrying(staging, bin, 'win32');
      try { fs.rmSync(old, { force: true }); } catch { /* a running agy holds it; the next install sweeps */ }
      stage = 'prove';
      const prove = o.prove || ((b, done) => execFile(b, ['--version'], { timeout: 30000, windowsHide: true }, done));
      const proved = await new Promise((resolve) => prove(bin, (err, stdout) => resolve(err ? null : String(stdout || '').trim())));
      if (!proved) return { ok: false, because: 'Antigravity was downloaded but did not start on this computer' };
      fs.writeFileSync(agyWin32Marker(), JSON.stringify({ bin, version: m.version, sha512: m.sha512, proved, at: new Date().toISOString() }));
      return { ok: true, version: m.version };
    } catch (err) {
      return { ok: false, because: plainFailure(err, { name }, stage === 'verify' || stage === 'prove' ? 'prepare' : stage) };
    } finally {
      try { fs.rmSync(staging, { force: true }); } catch { /* best effort */ }
    }
  })().finally(() => { agyWin32Job = null; });
  return agyWin32Job;
}

/* ---- kosmos#5953 (Homer's 10-12 build, rebuilt on main by Renet Tilley): Meta's Muse Code on Windows ---------------------------------------------------------
 * MEASURED on a Windows 11 box (2026-10-12, Muse Code 1.4.6-R6000.1): Meta's install.sh and its launcher are
 * Mac/Linux only (the launcher's platform switch dies on anything else), so Windows has no installer at all. The
 * launcher's own route is what Kosmos follows: the channel document names a version and a release manifest, and
 * the manifest lists per-platform artifacts { url, checksum (sha256 hex), size }, `x86_windows` and
 * `aarch64_windows` among them. The Windows artifact is ONE self-contained exe (about 450 MB), Authenticode
 * Valid and signed by Meta Platforms, Inc. (subject CN="Meta Platforms, Inc.", O="Meta Platforms, Inc.").
 * So Kosmos does what agy's install does: the manifest, the size, the sha256, the signature, `--version`, then
 * a verified marker. Nothing outside its own runners folder is written, and nothing is put on PATH.
 * Not pinned: Meta's channel moves (1.4.0 in September, 1.4.6 now); the pin is Meta's signature on the bytes. */
const MUSE_CHANNEL_URL = 'https://api.meta.ai/muse-code/channels/muse-stable';
const MUSE_ARTIFACT = Object.freeze({ x64: 'x86_windows', arm64: 'aarch64_windows' });
/* The manifest and every artifact must be on Meta's own download host (the launcher's, measured). */
const MUSE_DOWNLOAD_HOSTS = Object.freeze(['lookaside.facebook.com']);
/* Quoted in the subject because of the comma in the name (measured). */
const MUSE_SIGNER = /^CN="Meta Platforms, Inc\."(,|$)/;
const MUSE_SIGNER_ORG = /(^|,\s*)O="Meta Platforms, Inc\."(,|$)/;
/* A real artifact is hundreds of MB; a manifest naming one far outside this range is not one Kosmos downloads. */
const MUSE_MIN_BYTES = 1024 * 1024;
const MUSE_MAX_BYTES = 4 * 1024 * 1024 * 1024;
const MUSE_NAME = 'Muse Code';
const MUSE_UNREADABLE = 'Meta\'s Muse Code release list did not answer in a form Kosmos knows, so nothing was downloaded';
/* MEASURED (2026-10-12): lookaside.facebook.com answers a request with NO User-Agent with a 302 to
   www.facebook.com/unsupportedbrowser, and one with any User-Agent at all with the file (Meta's launcher sends curl's).
   So every Muse request names Kosmos. Found by the live install on the Windows box, which a seamed test cannot see. */
const MUSE_USER_AGENT = 'Kosmos (Muse Code install)';
const museGet = (url, cb) => https.get(url, { headers: { 'user-agent': MUSE_USER_AGENT } }, cb);
function museWin32Dir() { return path.join(managedRoot(), 'muse'); }
function museWin32Bin() { return path.join(museWin32Dir(), 'muse.exe'); }
function museWin32Marker() { return path.join(museWin32Dir(), '.verified'); }
function museWin32Verified(bin) {
  try { return JSON.parse(fs.readFileSync(museWin32Marker(), 'utf8')).bin === bin; } catch { return false; }
}
/* An https URL on one of Meta's download hosts, or null. */
function museHostedUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return null; }
  return u.protocol === 'https:' && MUSE_DOWNLOAD_HOSTS.includes(u.hostname) ? u.toString() : null;
}
/** The channel document, checked: { version, manifestUrl } or throws a plain error. Pure. */
function museCheckChannel(c) {
  const plain = (msg) => Object.assign(new Error(msg), { plain: true });
  const version = String((c && c.version) || '');
  const manifestUrl = museHostedUrl(c && c.manifest_url);
  if (!/^\d+\.\d+\.\d+([.-][0-9A-Za-z.-]+)?$/.test(version) || !manifestUrl) throw plain(MUSE_UNREADABLE);
  return { version, manifestUrl };
}
/** This CPU's artifact from a release manifest, checked: { version, url, sha256, size } or throws. Pure. */
function museCheckManifest(m, version, arch) {
  const plain = (msg) => Object.assign(new Error(msg), { plain: true });
  const key = MUSE_ARTIFACT[arch];
  if (!key) throw plain(`Meta publishes no Windows Muse Code for this kind of processor (${arch}), so nothing was downloaded`);
  if (!m || typeof m !== 'object' || m.version !== version || String(m.checksum_algorithm || '') !== 'sha256') throw plain(MUSE_UNREADABLE);
  const a = m.artifacts && Object.prototype.hasOwnProperty.call(m.artifacts, key) ? m.artifacts[key] : null;
  if (!a) throw plain(`Meta publishes no Windows Muse Code for this kind of processor (${arch}), so nothing was downloaded`);
  const url = museHostedUrl(a.url);
  const sha256 = String(a.checksum || '').toLowerCase();
  const size = Number(a.size);
  if (!url || !/^[0-9a-f]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size < MUSE_MIN_BYTES || size > MUSE_MAX_BYTES) throw plain(MUSE_UNREADABLE);
  return { version, url, sha256, size };
}
/** Whether an Authenticode answer is Meta's. Pure. */
function museSignedByMeta(sig) {
  return !!sig && sig.status === 'Valid' && MUSE_SIGNER.test(String(sig.subject || '')) && MUSE_SIGNER_ORG.test(String(sig.subject || ''));
}
/* The one line `muse --version` prints (musestatus.VERSION_RE's shape, kept here so runners need not require it). */
const MUSE_VERSION_LINE = /^Muse Code \d+\.\d+\.\d+(?: \([^)\s]+\))?$/;
function fileSha256Hex(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', (c) => h.update(c));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

/**
 * Install Muse Code on Windows. Resolves { ok, version?, because? }; never rejects. One install at a time (a
 * second call joins the first). `opts.onPhase(phase)` hears 'download', 'verify', 'swap', 'prove'. Seams (tests):
 * { arch, fetchJson(url), download(url, file, job), signature(file), prove(bin, done) }.
 */
/* Review 1 (12-01): what an earlier install left: an old copy a running Muse held (muse.exe.old-<pid>) and a staging file
   a stopped download left (.tmp/muse-<pid>-<ms>.exe). Best effort: one still held is left for the next time. */
function sweepMuseLeftovers(dir, tmpDir) {
  /* Only what is over an hour old: another board sharing this runners folder may be downloading into .tmp right now. */
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const sweep = (d, re) => {
    let names = [];
    try { names = fs.readdirSync(d); } catch { return; }
    for (const n of names) {
      if (!re.test(n)) continue;
      const f = path.join(d, n);
      try { if (fs.statSync(f).mtimeMs < hourAgo) fs.rmSync(f, { force: true }); } catch { /* held, or gone */ }
    }
  };
  /* Review 2: an .old copy is the working copy whenever muse.exe is missing or unverified (a put-back that failed), so
     .old copies are swept only while a verified muse.exe is in place. And a moved-aside copy is touched on the move (a
     rename keeps the time it was last written), so "over an hour" counts from when it was set aside. */
  if (museWin32Verified(museWin32Bin()) && fs.existsSync(museWin32Bin())) sweep(dir, /^muse\.exe\.old-\d+(-\d+)?$/);
  sweep(tmpDir, /^muse-\d+-\d+\.exe$/);
}
/* Review 4: plainFailure's words, logged as it logs them, except the swap's, which speak of unpacking (Muse Code is one
   exe: nothing is unpacked). */
function museFailure(err, stage) {
  const said = plainFailure(err, { name: MUSE_NAME }, stage === 'verify' || stage === 'prove' ? 'prepare' : stage);
  return stage === 'swap' && /unpacked/.test(said)
    ? `Kosmos downloaded and checked ${MUSE_NAME} but could not move it into place, possibly because security software was still checking it. Wait a moment, then try again`
    : said;
}
let museWin32Job = null;
function installMuseWin32(opts) {
  if (museWin32Job) return museWin32Job;
  const o = opts || {};
  const phase = (p) => { if (typeof o.onPhase === 'function') { try { o.onPhase(p); } catch { /* the caller's trouble */ } } };
  museWin32Job = (async () => {
    const arch = o.arch || process.arch;
    if (!MUSE_ARTIFACT[arch]) return { ok: false, because: `Meta publishes no Windows Muse Code for this kind of processor (${arch}), so nothing was downloaded` };
    const dir = museWin32Dir();
    const tmpDir = path.join(managedRoot(), '.tmp');
    const staging = path.join(tmpDir, `muse-${process.pid}-${Date.now()}.exe`);
    sweepMuseLeftovers(dir, tmpDir);
    let stage = 'download';
    let museSwap = null;   // review 2: the put-back, set once the swap starts, cleared once it is settled
    /* kosmos#5953 slice 4: the swap lock (SWAP_LOCK, as Codex's, kosmos#8593), up from the swap until the job ends, so a
       Windows Muse agent's next turn waits (win32codexsup, runners.waitForSwap) instead of meeting a missing or unproven
       muse.exe. Taken down only while it still says what this job wrote. */
    let museLockText = null;
    try {
      phase('download');
      // fetchJson's own unreadable-answer sentence names Google's list; this one is Meta's.
      const getJson = o.fetchJson || ((u) => fetchJson(u, museGet).catch((e) => {
        if (e && e.plain) throw Object.assign(new Error(MUSE_UNREADABLE), { plain: true });
        throw e;
      }));
      const ch = museCheckChannel(await getJson(MUSE_CHANNEL_URL));
      const m = museCheckManifest(await getJson(ch.manifestUrl), ch.version, arch);
      fs.mkdirSync(tmpDir, { recursive: true });
      // Review 1: never more bytes than Meta says, and never redirected off Meta's own hosts.
      const job = { receivedBytes: 0, totalBytes: m.size, maxBytes: m.size, allowRedirect: (u) => !!museHostedUrl(u) };
      await (o.download || ((u, file, j) => download(u, file, j, undefined, museGet)))(m.url, staging, job);
      stage = 'verify';
      phase('verify');
      let got = -1;
      try { got = fs.statSync(staging).size; } catch { got = -1; }
      if (got !== m.size || await fileSha256Hex(staging) !== m.sha256) {
        return { ok: false, because: 'the Muse Code download did not match the checksum Meta publishes for it, so it was discarded' };
      }
      const sig = await (o.signature || authenticodeOf)(staging);
      // kosmos#9390, as Antigravity's: a check that could not run is said as that; the file is discarded either way.
      if (sig && sig.unchecked) {
        return { ok: false, because: `Kosmos could not check the Muse Code download's signature on this computer (${sig.unchecked}), so it was discarded` };
      }
      if (!museSignedByMeta(sig)) {
        return { ok: false, because: 'the Muse Code download is not signed by Meta, so it was discarded' };
      }
      stage = 'swap';
      phase('swap');
      fs.mkdirSync(dir, { recursive: true });
      const lockText = JSON.stringify({ pid: process.pid, at: Date.now(), job: Math.random().toString(36).slice(2) }) + '\n';
      /* Review 1 of slice 4: a write that fails part way (a full disk) leaves a torn lock that would hold every Muse turn
         to the wait's cap until it went stale, so it is removed at once. */
      try { fs.writeFileSync(path.join(dir, SWAP_LOCK), lockText); } catch (e) {
        try { fs.rmSync(path.join(dir, SWAP_LOCK), { force: true }); } catch { /* it goes stale */ }
        throw e;
      }
      museLockText = lockText;
      const bin = museWin32Bin();
      /* Review 4: a name of its own per install (pid AND time): a retry in the same board must never rename onto an
         earlier aside copy, which may be the only working Muse Code (a put-back that failed). */
      const old = bin + '.old-' + process.pid + '-' + Date.now();
      const rename = o.rename || renameRetrying;
      /* Review 1 (12-01): a reinstall that fails at any point puts the copy that was there back, with its marker, so a
         working Muse Code is never lost to a failed update. The old marker is read first and removed only once the old
         copy has moved aside; it is written again on any way back. */
      let oldMarker = null;
      try { oldMarker = fs.readFileSync(museWin32Marker(), 'utf8'); } catch { oldMarker = null; }
      let there = false;
      // Review 3: only "no such file" means nothing is there; any other lstat failure is taken as a copy that may be.
      try { (o.lstat || fs.lstatSync)(bin); there = true; } catch (e) { there = !(e && e.code === 'ENOENT'); }
      /* Review 4: only a copy its marker vouched for is "the copy that was there" in a message; an unproven leftover (a
         failed put-back's new copy) is moved aside and back the same way, but never called kept. */
      let oldVerified = false;
      try { oldVerified = oldMarker !== null && JSON.parse(oldMarker).bin === bin; } catch { oldVerified = false; }
      /* Reviews 2 and 3: says exactly where the old copy is: 'back' (copy and marker), 'unmarked' (the copy is back at
         muse.exe but its marker could not be written, so it is not counted until a reinstall), or 'aside' (it is still at
         .old-<pid>). A rename replaces what is at `bin` (MoveFileEx with replace on Windows), so the new copy is not
         deleted first. With no old copy, the unproven new one is removed, so nothing that never started is left at `bin`. */
      let asideDone = false;
      const putBack = async () => {
        if (!there) { try { fs.rmSync(bin, { force: true }); } catch { /* held: no marker names it, so it is not counted */ } return 'back'; }
        if (!asideDone) return 'back';   // never moved: the copy and its marker are where they were
        try { await rename(old, bin, 'win32'); } catch { return 'aside'; }
        asideDone = false;
        try { if (oldMarker !== null) fs.writeFileSync(museWin32Marker(), oldMarker); } catch { return 'unmarked'; }
        return 'back';
      };
      /* Review 4: no full path in words a person reads (it holds their Windows user name); the file's own name only. */
      const backWords = (back) => back === 'aside' ? `the copy that was there could not be put back (it is set aside in Kosmos's Muse Code folder as ${path.basename(old)})`
        : back === 'unmarked' ? 'the copy that was there is back, but Kosmos could not mark it as checked, so it will not be used until Muse Code is installed and starts'
          : oldVerified ? 'the copy that was there is kept' : 'nothing was changed';
      museSwap = async () => { const b = await putBack(); return [b, backWords(b)]; };
      if (there) {
        await rename(bin, old, 'win32');
        asideDone = true;
        const now = new Date();
        try { fs.utimesSync(old, now, now); } catch { /* its age then counts from its last write; the sweep also needs a verified copy in place */ }
      }
      try { fs.rmSync(museWin32Marker(), { force: true }); } catch { /* none */ }
      await rename(staging, bin, 'win32');
      stage = 'prove';
      phase('prove');
      const prove = o.prove || ((b, done) => execFile(b, ['--version'], { timeout: 60000, windowsHide: true, env: Object.assign({}, process.env, { MUSE_NO_AUTO_UPDATE: '1' }) }, done));
      const proved = await new Promise((resolve) => prove(bin, (err, stdout) => resolve(err ? null : String(stdout || '').trim())));
      if (!proved || !MUSE_VERSION_LINE.test(proved)) {
        museSwap = null;
        const back = await putBack();
        return { ok: false, because: 'Muse Code was downloaded but did not start on this computer' + (there ? ', and ' + backWords(back) : '') };
      }
      fs.writeFileSync(museWin32Marker(), JSON.stringify({ bin, version: m.version, sha256: m.sha256, proved, at: new Date().toISOString() }));
      museSwap = null;
      if (there) { try { fs.rmSync(old, { force: true }); } catch { /* a running muse holds it; a later install's sweep removes it */ } }
      return { ok: true, version: m.version };
    } catch (err) {
      /* Review 2: anything that throws after the old copy was moved aside (the move into place, the new marker's write
         on a full disk) puts it back first, and says whether that worked. */
      if (museSwap) {
        const [back, words] = await museSwap();
        museSwap = null;
        if (back !== 'back') return { ok: false, because: museFailure(err, stage) + '; ' + words };
      }
      return { ok: false, because: museFailure(err, stage) };
    } finally {
      try { fs.rmSync(staging, { force: true }); } catch { /* best effort */ }
      if (museLockText !== null) {
        const lock = path.join(dir, SWAP_LOCK);
        try { if (fs.readFileSync(lock, 'utf8') === museLockText) fs.rmSync(lock, { force: true }); } catch { /* gone, or it goes stale */ }
      }
    }
  })().finally(() => { museWin32Job = null; });
  return museWin32Job;
}
function resolveBin(provider, opts) {
  if (provider === 'claude') {
    // Same authoritative-override contract as openai, with Claude's own
    // env var (the one every harness in this codebase already sets).
    // Claude's canonical home is the vendor's, ~/.local/bin/claude --
    // there is no Kosmos-managed location for a vendor-external kind,
    // so `managed` is always false here.
    const envClaude = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
    // `envName` travels with the answer for the same reason `overridden`
    // does: install()'s refusal names the variable a person must unset, and
    // re-deriving that name from the provider there would confidently tell
    // the third provider's operator to unset AGENT_WORKFORCE_CODEX_BIN.
    if (envClaude) return { bin: envClaude, present: isRunnable(envClaude), managed: false, overridden: true, envName: 'AGENT_WORKFORCE_CLAUDE_BIN' };
    // AGENT_WORKFORCE_HOME is the same sandbox seam openaiaccounts keys
    // its homeDir() on -- without it, every test on this fleet Mac would see
    // the real ~/.local/bin/claude and read present. Unset in production.
    // MANIFEST.claude.binName, not a literal: findElsewhere already reads it
    // from there, and two spellings of one name is how they drift apart.
    const canonical = path.join(homeDir(), '.local', 'bin', MANIFEST.claude.binName);
    return { bin: canonical, present: isRunnable(canonical), managed: false, overridden: false };
  }
  /* #3296: the Gemini runner; #3713 gave it a managed install (MANIFEST.gemini, a
     launcher that runs the vendor's bundle with the board's node).

     Rungs: the env override (the harness/self-host contract every bin path honours),
     then the copy Kosmos installed, then the vendor's npm-global `gemini` this Mac may
     already have (resolved the way codex resolves its legacy /opt/homebrew/bin/codex
     rung). `envName` travels with the answer for the same reason it does on the other
     branches: a refusal that names a variable must name the RIGHT one. */
  if (provider === 'gemini') {
    const envGemini = process.env.AGENT_WORKFORCE_GEMINI_BIN;
    if (envGemini) return { bin: envGemini, present: isRunnable(envGemini), managed: false, overridden: true, envName: 'AGENT_WORKFORCE_GEMINI_BIN' };
    /* #3713: the copy Kosmos installed comes first, then the vendor's npm-global one this
       Mac already had. Absent both, the answer names the managed path, so an install is
       seen the moment it lands and a refusal names where it would go (as openai's does). */
    const plat = (opts && opts.platform) || process.platform;
    const mf = manifestFor('gemini', plat, (opts && opts.arch) || process.arch);
    const managed = managedBin(mf, plat, 'gemini');
    // A launcher that can no longer find a node is not present: Connect then offers the
    // download again, which rewrites it (review pass 1).
    // On Windows it must also carry the verified marker, as codex.exe does (see the openai arm).
    if (isRunnable(managed) && launcherHasNode(managed) && (plat !== 'win32' || isVerified(mf, plat, 'gemini'))) {
      return { bin: managed, present: true, managed: true, overridden: false };
    }
    // The Mac's npm-global copy; on Linux a person's own npm copy is not looked for yet (#5419 plan: deferred).
    const legacy = (opts && opts.legacyBin) || '/opt/homebrew/bin/gemini';
    if (isRunnable(legacy)) return { bin: legacy, present: true, managed: false, overridden: false };
    return { bin: managed, present: false, managed: true, overridden: false };
  }
  /* #3391: the Grok runner; #3713 gave it a managed install (MANIFEST.grok, the
     vendor's native binary expanded from its per-CPU package).

     Rungs: the env override, then the copy Kosmos installed, then the vendor's
     npm-global `grok` (/opt/homebrew/bin/grok -> node_modules/@xai-official/grok/bin/
     grok-native) this Mac may already have. `envName` travels with the answer so a
     refusal names the RIGHT variable.
     #3953: the board and the supervisor recognise a running Grok pane by its command
     (status.isGrokCommand), so an override must run as `grok-native`, `grok` or `grok.exe`;
     nothing checks this (unlike agy's name check), so another name reads as not running. */
  if (provider === 'grok') {
    const envGrok = process.env.AGENT_WORKFORCE_GROK_BIN;
    if (envGrok) return { bin: envGrok, present: isRunnable(envGrok), managed: false, overridden: true, envName: 'AGENT_WORKFORCE_GROK_BIN' };
    /* #3713: the copy Kosmos installed comes first, then the vendor's npm-global one this
       Mac already had. Absent both, the answer names the managed path, so an install is
       seen the moment it lands and a refusal names where it would go (as openai's does). */
    const plat = (opts && opts.platform) || process.platform;
    const mf = manifestFor('grok', plat, (opts && opts.arch) || process.arch);
    const managed = managedBin(mf, plat, 'grok');
    // On Windows, existing is not installed: the verified marker must vouch for it (openai arm).
    if (isRunnable(managed) && (plat !== 'win32' || isVerified(mf, plat, 'grok'))) {
      return { bin: managed, present: true, managed: true, overridden: false };
    }
    // The Mac's npm-global copy; on Linux a person's own npm copy is not looked for yet (#5419 plan: deferred).
    const legacy = (opts && opts.legacyBin) || '/opt/homebrew/bin/grok';
    if (isRunnable(legacy)) return { bin: legacy, present: true, managed: false, overridden: false };
    return { bin: managed, present: false, managed: true, overridden: false };
  }
  /* #3568: the Antigravity runner (Google's `agy`, a native binary). Its own installer puts it
     in the vendor's ~/.local/bin/agy, the same shape as Claude Code's ~/.local/bin/claude, so it
     resolves under homeDir() (the AGENT_WORKFORCE_HOME sandbox seam) rather than a fixed path.
     Env override first, like every runner. Not managed here: engine/agystatus.js runs Google's own
     installer on a press (#3568). An override must keep
     the basename `agy`: the board recognises the pane by that command (status.isAntigravityCommand). */
  if (provider === 'antigravity') {
    const envAgy = process.env.AGENT_WORKFORCE_ANTIGRAVITY_BIN;
    const plat = (opts && opts.platform) || process.platform;
    /* Windows (#3568): no panes to recognise by name, so agy.exe is agy. The copy Kosmos installed
       (installAntigravityWin32) counts only with its verified marker, like codex.exe's. */
    if (plat === 'win32') {
      if (envAgy) {
        if (!isAgyName(agyRealName(envAgy), plat)) {
          return { bin: envAgy, present: false, managed: false, overridden: true, envName: 'AGENT_WORKFORCE_ANTIGRAVITY_BIN',
            because: 'AGENT_WORKFORCE_ANTIGRAVITY_BIN must name a file called agy.exe' };
        }
        return { bin: envAgy, present: isRunnable(envAgy), managed: false, overridden: true, envName: 'AGENT_WORKFORCE_ANTIGRAVITY_BIN' };
      }
      const managed = agyWin32Bin();
      return { bin: managed, present: isRunnable(managed) && agyWin32Verified(managed), managed: true, overridden: false };
    }
    if (envAgy) {
      // A pane running any other name is invisible to the board and the supervisor, so say so here.
      if (agyRealName(envAgy) !== 'agy') {
        return { bin: envAgy, present: false, managed: false, overridden: true, envName: 'AGENT_WORKFORCE_ANTIGRAVITY_BIN',
          because: 'AGENT_WORKFORCE_ANTIGRAVITY_BIN must name a file called agy, or Kosmos cannot see the agent running' };
      }
      return { bin: envAgy, present: isRunnable(envAgy), managed: false, overridden: true, envName: 'AGENT_WORKFORCE_ANTIGRAVITY_BIN' };
    }
    const canonical = (opts && opts.legacyBin) || path.join(homeDir(), '.local', 'bin', 'agy');
    // The same name rule as the override: a canonical path that resolves to another name is not agy.
    return { bin: canonical, present: isRunnable(canonical) && agyRealName(canonical) === 'agy', managed: false, overridden: false };
  }
  /* #3939: Meta's Muse Code (`muse`), first slice: found, not yet run. Its own installer (install.sh
     from Meta, measured on the Mortals Mac 2026-09-26) puts a launcher script at ~/.local/bin/muse,
     the same place as Claude Code's and agy's, so it resolves under homeDir() (the
     AGENT_WORKFORCE_HOME sandbox seam). Env override first, like every runner (so an override is honoured
     on any platform). Otherwise a Mac only for now:
     the Windows install (Homer's captures) lands elsewhere and is its own slice. Not in MANIFEST, so
     runners.status() and every screen that reads it do not list it yet. */
  if (provider === 'muse') {
    const envMuse = process.env.AGENT_WORKFORCE_MUSE_BIN;
    if (envMuse) return { bin: envMuse, present: isRunnable(envMuse), managed: false, overridden: true, envName: 'AGENT_WORKFORCE_MUSE_BIN' };
    const plat = (opts && opts.platform) || process.platform;
    /* kosmos#5953: on Windows, the copy Kosmos installed (installMuseWin32), counted only with its verified marker, like
       codex.exe's and agy.exe's: Meta has no Windows installer, so there is no vendor path to look in. Nothing reaches
       this before musestatus.enabled('win32'), which needs the Windows switch (slice 5, off by default). */
    if (plat === 'win32') {
      const managed = museWin32Bin();
      /* Slice 3: the install is offered on Windows now (museinstall.install on the person's press), so a missing copy gets
         the Mac's words from musestatus ("install it in Settings"), not slice 1's "not wired up". */
      return { bin: managed, present: isRunnable(managed) && museWin32Verified(managed), managed: true, overridden: false };
    }
    if (plat !== 'darwin') return { bin: null, present: false, managed: false, overridden: false, because: 'Muse Code is not wired up on this computer yet' };
    const canonical = (opts && opts.legacyBin) || path.join(homeDir(), '.local', 'bin', 'muse');
    return { bin: canonical, present: isRunnable(canonical), managed: false, overridden: false };
  }
  if (provider !== 'openai') return { bin: null, present: false, managed: false, overridden: false };
  // An operator-set override is AUTHORITATIVE, not a candidate: when the
  // env names a path, that path is the answer, present or not -- so every
  // downstream message names the path the operator actually set instead
  // of silently falling through to a default they never chose. (This is
  // also what makes the missing-runner route deterministically testable.)
  // `overridden` travels with the answer so install()'s masking guard
  // keys on the RESOLVER'S knowledge rather than re-deriving which env
  // var belongs to which provider.
  const envBin = process.env.AGENT_WORKFORCE_CODEX_BIN;
  if (envBin) return { bin: envBin, present: isRunnable(envBin), managed: false, overridden: true, envName: 'AGENT_WORKFORCE_CODEX_BIN' };
  // The platform/arch seams ride on the same opts install() passes through, so a
  // test that installs "as win32" also resolves as win32.
  const plat = (opts && opts.platform) || process.platform;
  const mf = manifestFor('openai', plat, (opts && opts.arch) || process.arch);
  const managed = managedBin(mf, plat);
  /* 🛑 ON WINDOWS, EXISTING IS NOT INSTALLED. The Mac's managed runner is a symlink
     the installer only leaves up after --version passed; on Windows the runner is
     codex.exe inside the unpacked tree, and a tree that failed its --version (or
     whose cleanup antivirus blocked) still has a codex.exe in it. So the managed
     rung counts on win32 only when the VERIFIED marker for this exact build is
     there, and that marker is written after --version succeeds and removed before
     any new tree is swapped in. */
  if (plat === 'win32' && isRunnable(managed) && !isVerified(mf, plat)) {
    /* kosmos#8593 (Windows): a tree an OLDER build's marker vouches for ran its --version when that build installed it,
       so it is still a runner (agents keep starting on it) but STALE, and the board's upgrade sweep replaces it. Only
       older counts, as on the Mac. A NEWER build's marker (another board with a later pin sharing this root) reads
       present and not stale, as a newer Mac tree does: read as absent, the screen would offer an install that puts this
       board's older pin over it. */
    const was = verifiedVersion(mf, plat);
    if (was && olderVersion(was, mf.version)) return { bin: managed, present: true, managed: true, overridden: false, stale: true, installedVersion: was };
    if (was && olderVersion(mf.version, was)) return { bin: managed, present: true, managed: true, overridden: false };
    const legacy = (opts && opts.legacyBin) || '/opt/homebrew/bin/codex';
    if (isRunnable(legacy)) return { bin: legacy, present: true, managed: false, overridden: false };
    return { bin: managed, present: false, managed: true, overridden: false };
  }
  const candidates = [
    managed,
    // Testing seam for the last rung only: the real legacy path is
    // machine state a test cannot control (this computer genuinely has a
    // hand-installed codex there).
    (opts && opts.legacyBin) || '/opt/homebrew/bin/codex',
  ];
  for (const c of candidates) {
    if (!isRunnable(c)) continue;
    /* kosmos#8593: a managed Mac/Linux Codex older than the pin is still PRESENT (agents can still start on it), but
       STALE, so install() replaces it and the board's upgrade sweep starts that (server.js). Only a version read off
       the tree that differs from the pin counts: an unreadable one is not called stale, so nothing reinstalls on a
       guess. */
    if (c === managed && plat !== 'win32') {
      const v = installedVersion('openai', plat);
      if (v && olderVersion(v, mf.version)) return { bin: c, present: true, managed: true, overridden: false, stale: true, installedVersion: v };
    }
    /* kosmos#8593 (measured on a board 2026-11-29): with no managed tree, a Codex the person installed answers here,
       and before this it was never stale, so the pin was never installed on a Mac that already had Codex: an agent
       switched to gpt-6-astra ran Homebrew's 0.149.1 and every turn was refused ("requires a newer version of
       Codex"). Older than the pin, it is still PRESENT (agents keep starting on it) but STALE, so the upgrade sweep
       installs Kosmos's pinned copy into the managed folder, which the rung above then prefers. The person's own
       Codex is never touched; install() reads `managed: false`, so nothing of theirs is set aside or restored, and
       it writes no upgrade stamp. So Connect's install, too, downloads the pin on such a computer rather than answering
       "installed". In practice a Mac: Linux reaches this loop, but the path checked is Homebrew's Mac one. */
    // Only where the pinned build can run: install() refuses another CPU's build, and theirs would then read stale forever.
    if (c !== managed && plat !== 'win32' && (!mf.arch || mf.arch === ((opts && opts.arch) || process.arch))) {
      const v = legacyCodexVersion(c);
      if (v && olderVersion(v, mf.version)) return { bin: c, present: true, managed: false, overridden: false, stale: true, installedVersion: v };
    }
    return { bin: c, present: true, managed: c === managed, overridden: false };
  }
  return { bin: managed, present: false, managed: true, overridden: false };
}

/**
 * The one live job per provider. A second install request while one runs
 * gets the RUNNING job back (idempotent start), because two downloads of
 * the same artifact can only waste the second one's bytes.
 *
 * Job shape, readable at any moment via status():
 *   tarball kind:         phase 'downloading'|'verifying'|'unpacking'
 *   vendor-external kind: phase 'linking'   (its only pre-prove phase until
 *                        #997 gives it a real install; it fetches nothing)
 *   both kinds:           -> 'proving' -> 'installed'|'failed'
 *   { phase, receivedBytes, totalBytes (real numbers for the tarball kind;
 *     null for vendor-external, which moves no bytes -- a link is not a
 *     download and must not draw a bar), version (tarball: the pinned one;
 *     vendor-external: null), because (failed only), proved (installed
 *     only: the runner's own --version line), linked (vendor-external only:
 *     the found path a link points at, null when it did not link) }
 *
 * ⚠️ THE `null`-NOT-MISSING RULE, AND ITS HONEST SCOPE. An absent field is
 * dropped by JSON.stringify, which makes "this kind has no version"
 * indistinguishable on the wire from "the field was never added". So a field
 * whose ABSENCE IS A FACT ABOUT THE KIND is initialised to null and stays in
 * the payload: `version`, `linked`, `receivedBytes`, `totalBytes` on the
 * vendor-external job, and `pinnedVersion`/`downloadBytes` on status().
 *
 * 📌 IT IS NOW EXACTLY THAT RULE, and this paragraph used to say the opposite.
 * It claimed the tarball job has no `linked` and the synthetic no `version`,
 * as deliberate exceptions. Both were true of `main` and neither survived the
 * fix below: `blankJob()` is spread into every shape, so the tarball job DOES
 * carry `linked: null` and the synthetic DOES carry `version: null` -- and
 * this branch's own test asserts that second one. A screen author reading the
 * retired wording would have used `'linked' in job` to tell the kinds apart
 * and been wrong on every arm.
 *
 * ⚠️ TELL THE KINDS APART BY `kind`, WHICH IS PUBLISHED FOR EXACTLY THAT, not
 * by which fields happen to be present.
 */
const jobs = Object.create(null);

/**
 * The fields whose ABSENCE IS A FACT ABOUT THE ARM, all spelled `null`.
 *
 * ⚠️ Not literally every field a job carries: `because` (failed only) and
 * `proved` (installed only) belong to the arm that has something to say. The
 * heading used to claim all of them, which is the kind of small overstatement
 * that makes a reader distrust the rest of the block.
 *
 * 🛑 IT EXISTS BECAUSE THE ABSENCES HAD FOUR SPELLINGS. `receivedBytes` was
 * missing from the refusal arms while every real job spelled it `null`;
 * `version` and `linked` were missing from the refusal AND the
 * already-present synthetic while the linking job spelled them `null`. All of
 * those cross the wire as `{ job }` from the same route, so one screen field
 * read `undefined` from one arm and `null` from another for the SAME
 * provider. An earlier version of the docblock above carved out an exception
 * for exactly this -- but that carve-out would equally have justified leaving
 * `receivedBytes` alone, and it was already agreed that one was a defect. The
 * rule cannot hold for one field and not its neighbours, so it holds for all
 * of them and this is the one place that decides what "all" means.
 *
 * ⚠️ `null` IS NOT A CLAIM. The synthetic's own comment argues against
 * carrying a `version` for a present binary of unknown age, and it is right:
 * what it argues against is asserting the PINNED version as if it had been
 * proved. `null` asserts nothing -- it says the question has no answer here,
 * which is exactly the fact.
 */
const blankJob = () => ({
  receivedBytes: null, totalBytes: null, version: null, linked: null,
  // ⚠️ `proved` TOO, and it was the surviving fifth spelling. Two arms answer
  // phase 'installed' through the same `{ job }` response: a real install sets
  // this to the runner's own --version line, and the already-present synthetic
  // omitted the key, so JSON.stringify dropped it and a screen read `undefined`
  // from one arm and a string from the other, for the same field. Four
  // spellings were fixed and this one survived because it is set LATER rather
  // than never, which is exactly how it stayed invisible.
  proved: null,
});

function status() {
  const out = {};
  for (const provider of Object.keys(MANIFEST)) {
    // This machine's build (on Windows, the win32 size and pin), so the "x of y"
    // a progress bar draws is the file this computer would actually fetch.
    const m = manifestFor(provider);
    const r = resolveBin(provider);
    // A failed job beside a runner that has since become present (hand
    // install, env fixed) is a stale contradiction; presence retires it
    // so a polling screen never shows a failure banner over a working
    // runner.
    if (r.present && jobs[provider] && jobs[provider].phase === 'failed') delete jobs[provider];
    /* ⚠️ NOT PRESENT WHILE AN INSTALL IS RUNNING. During `proving` the Mac symlink
       is already up, so presence read true while --version could still fail, and
       both screens poll `present` to move on to the key step. A live job is the
       truth of that moment; install() and the add-key route already treat it so. */
    // kosmos#8593 review 3: installing() is the one answer, so an upgrade's download (the old runner still in place)
    // does not read as "not present" here either.
    const live = installing(provider);
    out[provider] = {
      name: m.name,
      // What the screens WILL branch on: a tarball gets a real byte progress
      // bar, a vendor-external kind gets no bar at all, because until #997 its
      // only fetching phase is `linking` and a link moves no bytes. Stated
      // rather than left to be inferred from nulls.
      // 📌 Future tense on purpose: nothing in web/ or native-app/ reads
      // /api/runners yet. Publishing the field ahead of its consumer is fine;
      // claiming it HAS one is the kind of comment that reads as verified.
      kind: m.kind || 'tarball',
      // pinnedVersion, NOT a claim about the binary on disk: presence is
      // existence, and a legacy or older managed runner may answer any
      // version. The install job's `proved` line is the only field that
      // certifies what actually ran. (A manifest bump therefore does not
      // auto-reinstall an existing runner; that flow arrives with the
      // first real bump, on the card.)
      // `|| null`, so an absent pin SERIALIZES. `undefined` is dropped
      // entirely by JSON.stringify, which makes "this kind cannot pin a
      // version" indistinguishable on the wire from "the field was never
      // added" -- while the sibling honest-absence field, downloadBytes,
      // already travels as null. Two absences, one spelling.
      pinnedVersion: m.version || null,
      // `?? null` for the same reason pinnedVersion has it: the next kind
      // that omits the key would otherwise drop the field off the wire.
      downloadBytes: m.downloadBytes ?? null,
      present: r.present && !live,
      bin: r.bin,
      managed: r.managed,
      job: jobs[provider] || null,
    };
  }
  return out;
}

/** sha512 of a file, base64, in npm's integrity format ("sha512-<b64>").
    Streamed, not readFileSync: the real artifact is ~114MB, and buffering
    it whole is a needless memory spike on a small Mac. */
function fileIntegrity(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha512');
    const s = fs.createReadStream(file);
    s.on('data', (chunk) => h.update(chunk));
    s.on('end', () => resolve('sha512-' + h.digest('base64')));
    s.on('error', reject);
  });
}

/**
 * Download url to file, following redirects, reporting byte counts into
 * `job` as they arrive. Small enough to own rather than depend on:
 * node:https only, resolves on completion, rejects on any error or any
 * non-200 terminal status.
 */
function download(url, file, job, redirectsLeft, getter) {
  const left = redirectsLeft === undefined ? 5 : redirectsLeft;
  // `getter` is the transport seam (https.get-shaped): the redirect,
  // non-200, and cleanup branches are unit-tested through it with real
  // Readable streams, since the production https-only shape would demand
  // TLS fixtures for a live listener.
  const get = getter || https.get;
  return new Promise((resolve, reject) => {
    // Hoisted so EVERY failure path can close BOTH ends: a rejected
    // promise that strands an open write stream leaks one fd per failed
    // download, and a stranded socket dangles until the stall timer.
    let out = null;
    let reqRef = null;
    const bail = (err) => {
      if (out) { try { out.destroy(); } catch { /* already closed */ } }
      if (reqRef) { try { reqRef.destroy(); } catch { /* already closed */ } }
      reject(err);
    };
    const req = get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left > 0) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).toString(); } catch { bail(new Error('the download redirected to an address that could not be read')); return; }
        /* kosmos#5953 review 1: a caller that names its hosts (job.allowRedirect) is never redirected off them; unset for
           every other caller, so their behaviour is unchanged. */
        if (typeof job.allowRedirect === 'function' && !job.allowRedirect(next)) {
          bail(Object.assign(new Error('the download was sent somewhere other than where it is published'), { plain: true }));
          return;
        }
        resolve(download(next, file, job, left - 1, getter));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        // A 3xx landing here means the redirect valve is exhausted -- name
        // the cause, not just the status, for whoever reads the job.
        bail(new Error(res.statusCode >= 300 && res.statusCode < 400
          ? `the download redirected too many times (last answer ${res.statusCode})`
          : `the download answered ${res.statusCode}`));
        return;
      }
      const total = Number(res.headers['content-length']) || null;
      if (total) job.totalBytes = total;
      out = fs.createWriteStream(file);
      let capped = false;
      res.on('data', (chunk) => {
        if (capped) return;
        job.receivedBytes += chunk.length;
        /* kosmos#5953 review 1: a caller that knows the size (job.maxBytes) stops a body larger than that at once, rather
           than filling the disk until a later size check. Unset for every other caller. */
        if (job.maxBytes && job.receivedBytes > job.maxBytes) {
          capped = true;
          res.destroy();
          bail(Object.assign(new Error('the download was larger than its publisher said it would be'), { plain: true }));
        }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve()));
      res.on('error', bail);
      out.on('error', bail);
    });
    // A wedged connection must FAIL the job, not park it in `downloading`
    // forever -- the idempotent join hands the same job back to every
    // Confirm, so with no timeout the only recovery would be a board
    // restart. 60s of socket SILENCE (not total time; a slow link that is
    // still moving bytes never trips this).
    reqRef = req;
    req.setTimeout(60000, () => req.destroy(new Error('the download stalled (no data for 60s)')));
    req.on('error', bail);
  });
}

/**
 * The tar that unpacks a runner tarball. The Mac's is /usr/bin/tar; Linux's is /usr/bin/tar or /bin/tar (see the
 * branch below). Windows 10
 * (1803) and later ship bsdtar as %SystemRoot%\System32\tar.exe, which reads .tgz
 * natively and takes the same flags; there is no /usr/bin on Windows, and a clean
 * laptop has no Git or MSYS tar to fall back on, so the system copy is named by its
 * full path rather than found on PATH (where a stray GNU tar could shadow it and
 * misread `C:\` as a remote host).
 */
function tarBin(platform = process.platform, env = process.env, exists = fs.existsSync) {
  /* #5419 slice 2: Linux keeps tar at /usr/bin/tar only where /usr was merged; Debian 10, Ubuntu 18.04, an unmerged
     upgrade and stock Alpine (busybox) have it at /bin/tar. The Mac's path is unchanged. */
  // Neither (Nix, a minimal container): the bare name, so execFile finds tar on PATH (the reason Windows avoids a bare
  // name, GNU tar reading C:\ as a host, does not apply here). Callers: install() here and agentbrowser.js's unpack.
  if (platform === 'linux') return ['/usr/bin/tar', '/bin/tar'].find((p) => { try { return exists(p); } catch { return false; } }) || 'tar';
  if (platform !== 'win32') return '/usr/bin/tar';
  return path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'tar.exe');
}

/**
 * renameSync, retried briefly on win32 only. Windows refuses to rename a folder
 * while anything holds a file inside it open, and antivirus scanning a freshly
 * unpacked .exe is exactly that, for a moment. A few short retries ride that out;
 * a rename that is STILL refused after them is a real failure and is thrown.
 */
async function renameRetrying(from, to, platform = process.platform) {
  const tries = platform === 'win32' ? 8 : 1;
  for (let i = 1; ; i++) {
    try { fs.renameSync(from, to); return; } catch (err) {
      if (i >= tries || !['EPERM', 'EBUSY', 'EACCES'].includes(err && err.code)) throw err;
      await new Promise((r) => setTimeout(r, 250 * i));
    }
  }
}

/** rmSync, retried like renameRetrying on win32; best-effort (never throws). */
async function rmRetrying(target, platform = process.platform) {
  const tries = platform === 'win32' ? 8 : 1;
  for (let i = 1; i <= tries; i++) {
    try { fs.rmSync(target, { recursive: true, force: true }); return true; } catch (err) {
      if (i === tries) { console.warn(`[runners] could not remove ${target}: ${err && err.code}`); return false; }
      await new Promise((r) => setTimeout(r, 250 * i));
    }
  }
  return false;
}

/**
 * The sentence a person reads when the install pipeline THREW rather than failing
 * by name. Before this, the catch-all put `err.message` on the screen as-is, which
 * could be `getaddrinfo ENOTFOUND registry.npmjs.org` or a tar diagnostic: true, and
 * useless to the person who has to act on it. Each arm says what happened in plain
 * words and what they can do. The raw error still goes to the board's log.
 */
const NETWORK_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN']);
function plainFailure(err, m, stage) {
  const raw = String((err && err.message) || err || '').trim();
  if (err && err.plain) return raw;
  const name = (m && m.name) || 'the runner';
  // The raw text (which can carry C:\Users\... paths) goes to the log ONLY.
  console.warn(`[runners] ${name} install failed at ${stage}: ${raw}`);
  const code = err && err.code;
  // Disk and permission problems can happen at any step, and "check you are
  // online" would send the person the wrong way for either.
  if (code === 'ENOSPC') {
    return `there is not enough free disk space to install ${name}, so nothing was installed. Free up some space, then try again`;
  }
  if (code === 'EACCES' || (code === 'EPERM' && stage !== 'swap')) {
    return `this computer would not let us write the files for ${name}, so nothing was installed. Try again, and if it keeps happening, check your security software is not blocking Kosmos`;
  }
  if (stage === 'download') {
    if (NETWORK_CODES.has(code) || /stalled/.test(raw)) {
      return `we could not reach the download server for ${name}. Check this computer is online, then try again`;
    }
    const status = (raw.match(/answered (\d{3})/) || [])[1];
    if (status) {
      // The status number is not a path or a secret and it is what a support
      // conversation needs, so it stays; the rest of the raw text does not.
      return `the download server did not hand over ${name} (it answered ${status}), so nothing was installed. Try again later`;
    }
    return `the download of ${name} did not finish, so nothing was installed. Check this computer is online, then try again`;
  }
  if (stage === 'unpack') {
    return `we downloaded ${name} but could not unpack it on this computer, so nothing was installed. Check there is free disk space, then try again`;
  }
  if (stage === 'swap') {
    return `we unpacked ${name} but could not move it into place, possibly because security software was still checking it. Wait a moment, then try again`;
  }
  return `we could not finish installing ${name}, so nothing was installed. You can try again`;
}

/**
 * Install a provider's runner. Returns the job object immediately; the
 * work continues in the background and the job's `phase` tells the story.
 * When the runner is already present, returns { phase: 'installed' }
 * without touching the network -- "Add must never silently do nothing"
 * cuts both ways: an install that has nothing to do says so instantly.
 *
 * Temp state is bounded two ways: the staging tarball (runners/.tmp) and
 * the per-pid unpack trees (pkg.new- and pkg.old- prefixed) are both
 * REMOVED on every failure path this process sees, and both swept
 * age-gated at the start of every install -- so a crash or restart
 * strands at most one attempt's files, and only until the next install
 * passes by.
 *
 * `opts` is the test seam: { url, integrity, binInPackage, download,
 * legacyBin, prove } narrow the manifest and machinery for fixtures, and
 * prove(bin) replaces the real --version child. Production callers pass
 * nothing.
 */
/**
 * #3713: the shell launcher for a node-program runner (Gemini). It must not break when a path
 * moves (review pass 1: a baked Homebrew node deleted by an upgrade left a launcher that read
 * present and could not start, with no way back in the UI). So:
 *  - the program is found RELATIVE to the launcher (like the codex symlink, which is relative
 *    so a moved KOSMOS_HOME carries it intact);
 *  - node is Kosmos's own runtime, found relative to the runners folder (KOSMOS_HOME/runners/
 *    <provider>/<bin> -> KOSMOS_HOME/runtime/bin/node), and only then the node the board ran on
 *    at install time, recorded on the `# kosmos-node:` line so resolveBin can check it is still
 *    there (launcherHasNode) and read an unrunnable launcher as missing, which a reinstall fixes.
 * Every path is single-quoted with embedded quotes escaped, so a space or a quote cannot split or
 * run anything; `exec` hands over the process, so signals and the exit status are the program's.
 */
const LAUNCHER_NODE_MARK = '# kosmos-node: ';
function nodeLauncher(nodeBin, scriptInPkg) {
  const q = (p) => "'" + String(p).replace(/'/g, "'\\''") + "'";
  return '#!/bin/sh\n'
    + '# Written by Kosmos (#3713): runs this runner with the node Kosmos ships, or the one it was installed with.\n'
    + LAUNCHER_NODE_MARK + JSON.stringify(String(nodeBin)) + '\n'
    + 'd=$(cd "$(dirname "$0")" && pwd -P) || exit 127\n'
    + 'for n in "$d/../../runtime/bin/node" ' + q(nodeBin) + '; do\n'
    + '  if [ -x "$n" ]; then exec "$n" "$d/pkg/"' + q(scriptInPkg) + ' "$@"; fi\n'
    + 'done\n'
    + 'echo "Kosmos cannot find a node to run this with. Connect it again from Kosmos to reinstall it." >&2\n'
    + 'exit 127\n';
}
/**
 * The Windows launcher for a node-program runner (Gemini): `gemini.cmd` beside the unpacked tree.
 * It exists so a person (or a PATH lookup) can run the tool, and so presence reads true through
 * the PATHEXT rule every other Windows runner goes through. KOSMOS NEVER SPAWNS IT: Node refuses
 * to spawn a .cmd without a shell, and a shell would re-parse every message an agent is handed,
 * so Kosmos reads the marks below and runs node on the bundle directly (spawnTarget).
 * The node is the one this board runs on, which on an installed Kosmos is its shipped
 * runtime\node.exe (the Windows runners folder is not under KOSMOS_HOME, so there is no relative
 * rung as on the Mac). A `%` in a path is doubled so cmd reads it literally; Windows paths cannot
 * hold a double quote. CRLF, because cmd reads a LF-only file badly across labels.
 */
const WIN_LAUNCHER_NODE_MARK = 'rem kosmos-node: ';
const WIN_LAUNCHER_SCRIPT_MARK = 'rem kosmos-script: ';
function winNodeLauncher(nodeBin, scriptInPkg) {
  const pct = (s) => String(s).replace(/%/g, '%%');
  const script = String(scriptInPkg).split('/').join('\\');
  return [
    '@echo off',
    'rem Written by Kosmos: runs this runner with the node Kosmos ships, or the one it was installed with.',
    WIN_LAUNCHER_NODE_MARK + JSON.stringify(String(nodeBin)),
    WIN_LAUNCHER_SCRIPT_MARK + JSON.stringify(String(scriptInPkg)),
    'if not exist "' + pct(nodeBin) + '" goto nonode',
    '"' + pct(nodeBin) + '" "%~dp0pkg\\' + pct(script) + '" %*',
    'exit /b %ERRORLEVEL%',
    ':nonode',
    'echo Kosmos cannot find a node to run this with. Connect it again from Kosmos to reinstall it. 1>&2',
    'exit /b 127',
    '',
  ].join('\r\n');
}
/* The value after `mark` on the first line that starts with it, JSON-decoded, or null. */
function launcherMark(text, mark) {
  const line = String(text).split(/\r?\n/).find((l) => l.startsWith(mark));
  if (!line) return undefined;
  try { const v = JSON.parse(line.slice(mark.length)); return typeof v === 'string' ? v : null; } catch { return null; }
}
/* Whether a launcher written by nodeLauncher (or winNodeLauncher) can still find a node:
   Kosmos's runtime beside the runners folder, or the node it recorded. A file that is not one
   of ours (no mark) is not second-guessed. */
function launcherHasNode(launcher) {
  let text;
  try { text = fs.readFileSync(launcher, 'utf8'); } catch { return false; }
  const win = launcherMark(text, WIN_LAUNCHER_NODE_MARK);
  if (win !== undefined) return typeof win === 'string' && isRunnable(win);
  const line = text.split('\n').find((l) => l.startsWith(LAUNCHER_NODE_MARK));
  if (!line) return true;
  let recorded = null;
  try { recorded = JSON.parse(line.slice(LAUNCHER_NODE_MARK.length)); } catch { recorded = null; }
  const runtime = path.join(path.dirname(launcher), '..', '..', 'runtime', 'bin', 'node');
  return isRunnable(runtime) || (typeof recorded === 'string' && isRunnable(recorded));
}

/**
 * What to actually spawn to run `bin`: `{ file, args }`, where `args` go BEFORE the caller's own.
 * For everything but a Kosmos-written Windows .cmd launcher this is `{ file: bin, args: [] }`,
 * so every other runner (and every Mac path) is spawned exactly as before. For the .cmd it is
 * node on the bundle, read from the launcher's own marks: the recorded node when it is still
 * there, else the node this process runs on (on an installed Kosmos, the same shipped runtime).
 * `platform` and `nodeBin` are seams, as elsewhere in this file.
 */
function spawnTarget(bin, platform = process.platform, nodeBin = process.execPath) {
  const plain = { file: bin, args: [] };
  if (platform !== 'win32' || path.win32.extname(String(bin || '')).toLowerCase() !== '.cmd') return plain;
  let text;
  try { text = fs.readFileSync(bin, 'utf8'); } catch { return plain; }
  const recorded = launcherMark(text, WIN_LAUNCHER_NODE_MARK);
  const scriptInPkg = launcherMark(text, WIN_LAUNCHER_SCRIPT_MARK);
  if (recorded === undefined || typeof scriptInPkg !== 'string' || !scriptInPkg) return plain;
  const script = path.win32.join(path.win32.dirname(String(bin)), 'pkg', ...scriptInPkg.split('/'));
  const node = (typeof recorded === 'string' && isRunnable(recorded)) ? recorded : nodeBin;
  return { file: node, args: [script] };
}

/* #3713: whether this provider's runner is in the middle of its own install. A path can exist
   while the install is still proving it (and may yet remove it), so the routes that take a key or
   start a sign-in treat a live job as not-there-yet, as status() and the OpenAI route already do.
   Job state only: the routes still ask resolveBin for presence, the seam their tests stub. */
function installing(provider) {
  const job = jobs[provider];
  /* kosmos#8593 review 2: an UPGRADE of a stale runner does not count until its swap starts. Until then the previous,
     proven tree is untouched and usable, so a route that refuses "while it installs" must not refuse for a download of
     150 MB; from the swap on, the new tree is unproven, as in any install. */
  if (job && job.upgrade === true && job.swapping !== true) return false;
  return !!job && job.phase !== 'installed' && job.phase !== 'failed';
}

function install(provider, opts) {
  const o = opts || {};
  // hasOwn, not truthiness: with a URL-supplied provider, a prototype-chain
  // hit ("constructor") must be the SAME refusal as any unknown name.
  // opts.manifest is the fixture seam (the shipped MANIFEST is frozen).
  const plat = o.platform || process.platform;
  const arch = o.arch || process.arch;
  // manifestFor, not MANIFEST[provider]: on Windows the openai entry is the
  // win32 build for this CPU, not the darwin tarball.
  const m = o.manifest || manifestFor(provider, plat, arch);
  /**
   * A refusal that happens BEFORE any job starts, in the shape a job has.
   *
   * ⚠️ THESE CROSS THE WIRE. `server.js` answers `{ job }` for both the
   * refusal arms below and a real job, so a screen polling `job.receivedBytes`
   * used to get `undefined` from a refusal and `null` from a job -- two
   * spellings for one absence, which is the thing this module's job-shape
   * docblock exists to prevent, on the one path a person actually sees. Found
   * by the route test, which asserted null and got undefined.
   */
  const refuse = (because) => ({ ...blankJob(), phase: 'failed', because });

  /* kosmos#9287: an unknown name first, on every platform. Behind the platform gate, a made-up name on Windows or
     Linux was refused as a real runner that computer cannot install, naming it as if it existed. */
  if (!m) return refuse(`we do not know how to install a runner for ${provider}`);

  /* The platform gate (first a macOS-only gate, Splinter's ruling 2026-09-01): a runner installs only where a build
     for that OS is pinned above, so no OS is handed another's binary. Refuse BEFORE any bytes move, in the job shape
     the screen already reads; the sentence names the thing and says nothing moved. `o.platform` is the test seam.
     - openai reads canDownloadCodex (darwin, win32, linux: CODEX_WIN32, CODEX_LINUX).
     - gemini and grok read canDownloadKeyedRunner (darwin, win32, linux: GROK_WIN32, GROK_LINUX; Gemini's bundle is
       one tarball).
     - claude keeps the darwin-only canDownloadRunner on purpose: its link path here is Mac-shaped, and on Linux and
       Windows Claude Code installs through connect.download, checksum-verified per platform (#5419). */
  const allowed = provider === 'openai'
    ? platformGate.canDownloadCodex(plat)
    : (provider === 'gemini' || provider === 'grok')
      ? platformGate.canDownloadKeyedRunner(plat)
      : platformGate.canDownloadRunner(plat);
  if (!allowed) {
    return refuse(`installing ${m.name} from here is not supported on this kind of computer (${plat}), so nothing was downloaded`);
  }

  // Join a LIVE job before consulting presence: during `proving` the
  // symlink already exists, and answering a synthetic `installed` for a
  // binary whose prove may still fail would briefly report a runner that
  // was never proven. The running job IS the truth of that moment.
  if (jobs[provider] && jobs[provider].phase !== 'failed' && jobs[provider].phase !== 'installed') {
    return jobs[provider];
  }
  const existing = resolveBin(provider, o);
  // The manifest and the resolver must AGREE before any bytes move: a
  // future manifest entry whose provider resolveBin cannot answer would
  // otherwise download forever (status would never see it as present).
  // Loud refusal here is what keeps that trap from shipping silently.
  if (!existing.bin) {
    return refuse(`the ${provider} runner has a manifest entry but no resolution rule yet, so an install could never be seen; teach resolveBin about it first`);
  }
  /* kosmos#8593: a stale managed runner (older than the pin) is replaced, not answered as installed. The swap below
     replaces the pkg/ tree whole. A Codex already running keeps its own process, but NOT its files: anything it opens
     beside its binary afterwards (codex-path/rg, bin/codex-code-mode-host) is the new tree's (review 2). New launches
     get the new version. */
  if (existing.present && !existing.stale) {
    // A completed job for THIS binary carries the truthful receipt
    // (`proved`, real byte counts) -- hand that back rather than a
    // synthetic. Otherwise: byte counts null, not zero, and `version` NULL
    // rather than absent -- nothing was downloaded, nothing was proved, and a
    // present legacy binary may be any age, so claiming the PINNED version
    // would be the exact overclaim status() renamed its field to avoid.
    // ⚠️ This said "NO version field at all", which was true of main and was
    // falsified by the blankJob() spread on this branch -- three lines from a
    // test asserting the null. The guard is against claiming a VALUE, and
    // `null` claims nothing.
    if (jobs[provider] && jobs[provider].phase === 'installed') return jobs[provider];
    if (jobs[provider] && jobs[provider].phase === 'failed') delete jobs[provider];
    return { ...blankJob(), phase: 'installed' };
  }
  // An authoritative override naming a MISSING path would mask the
  // managed location this install stages into: the job would end
  // `installed` while every status read still answers absent, an
  // unwinnable loop that re-downloads on each Confirm. Refuse with the
  // fix in hand instead -- keyed on the resolver's own `overridden`
  // flag, so the next provider's override is covered the day it exists.
  if (existing.overridden) {
    // "is not something we can run", NOT "does not exist": `present` means
    // RUNNABLE now, so this arm is also reached by a real file with no exec
    // bit and by a directory. Telling an operator the file is missing sends
    // them looking for the wrong problem.
    // From the RESOLVER, not re-derived here: see its comment. A person
    // cannot unset an override we will not name, and naming the wrong one is
    // worse than naming none, because it looks actionable.
    const envName = existing.envName || 'the override';
    return refuse(`${envName} points the ${provider} runner at ${existing.bin}, which is not something we can run; unset it (or point it at a real runner) before installing`);
  }
  // Wrong hardware fails in seconds with the CAUSE, not in minutes at
  // the prove step with a symptom: the pinned artifact is arch-specific.
  // (A vendor-external entry carries no arch: the vendor's manifest picks
  // its own per-platform artifact, so the guard naturally passes.)
  if (m.arch && arch !== m.arch) {
    return refuse(`the pinned ${m.name} build is ${m.arch} and this computer is ${arch}; no download was attempted`);
  }

  if (m.kind === 'vendor-external') return installVendor(provider, m, o, existing);

  const url = o.url || m.url;
  const integrity = o.integrity || m.integrity;
  const binInPackage = o.binInPackage || m.binInPackage;
  /* spawnTarget: a Windows .cmd launcher is proved by running node on its bundle, the way Kosmos
     runs it; every other runner (and every Mac one) is spawned exactly as before. */
  const prove = o.prove || ((bin, done) => {
    const t = spawnTarget(bin, plat);
    execFile(t.file, t.args.concat(['--version']), { timeout: 30000 }, done);
  });
  // Testing seam: the real download needs a live listener, which the test
  // sandbox forbids; a fixture download writes known bytes instead. The
  // REAL download function is exercised by the plan's one live proof.
  const doDownload = o.download || download;

  const job = { ...blankJob(), phase: 'downloading', receivedBytes: 0, totalBytes: m.downloadBytes, version: m.version };
  /* kosmos#8593: replacing a stale managed runner (Windows too, only while none of its agents runs, below). Kept off
     the API's job shape (non-enumerable), read by installing() and by the swap below, which keeps the previous tree
     until the new one proves itself. */
  /* A stale Codex the person installed (managed: false, see resolveBin) is not swapped: nothing of theirs is moved, and
     the pinned copy is a first install beside it. It still counts as an upgrade for installing(), since their Codex
     stays usable until the new one is in place. */
  const upgrading = existing.stale === true && existing.managed === true;
  const besideTheirs = existing.stale === true && existing.managed === false;
  /* kosmos#8593 (Windows): Windows lets the tree's folder be renamed while a codex.exe in it runs (measured on the
     Windows box 2026-11-17), so a swap would leave a running older Codex starting its code-mode host from the NEW tree,
     the #8598 failure, and the restart sweep that answers it on the Mac reads tmux, which Windows does not have. So a
     Windows upgrade swaps only while NO process runs from the managed folder, asked again just before the swap; an
     answer that cannot be read counts as running (the safe direction: the old version stays). Seam: o.codexRunning,
     (dir, { deadlineMs }?) => Promise<boolean|null>. */
  const codexRunning = o.codexRunning || managedProcessRunning;
  // The marker the old tree carried, written back if this upgrade puts that tree back (restorePrevious).
  let previousStamp = null;
  if (upgrading && plat === 'win32') { try { previousStamp = fs.readFileSync(verifiedMarker(plat, provider), 'utf8').trim(); } catch { previousStamp = null; } }
  // What that marker said, should it vanish before it is read: resolveBin read the version off it a moment ago.
  if (upgrading && plat === 'win32' && !previousStamp && existing.installedVersion) previousStamp = `${existing.installedVersion} ${binInPackage}`;
  // `upgrade` here means "a runner that works stays in place until this swap starts", which both cases share.
  Object.defineProperty(job, 'upgrade', { value: upgrading || besideTheirs, enumerable: false });
  jobs[provider] = job;

  const destDir = path.join(managedRoot(), provider);
  const tmpDir = path.join(managedRoot(), '.tmp');
  // Per-PROCESS staging name: the managed root is deliberately shared
  // between a from-source board and an installed board on one Mac, and
  // the in-memory one-job guard cannot see across processes. Distinct
  // staging files keep two concurrent installs from interleaving bytes
  // into one file; the pkg swap below keeps the final tree whole. A
  // lockfile would close the remaining swap-vs-swap window; accepted as
  // residual until two boards on one Mac is a real configuration.
  const staging = path.join(tmpDir, `${provider}-${m.version}-${process.pid}.tgz`);
  // Set when the unpack tree is created, so EVERY failure path can remove
  // it: a stranded pkg.new tree is a fully unpacked runner (~300MB), a
  // much bigger stray than a staging tarball.
  let pkgNewLive = null;
  // Which step a thrown error came from, so the catch-all can say it in words.
  let stage = 'prepare';
  /* kosmos#8593 review 4: an upgrade puts the previous tree back on ANY failure after its swap starts, not only a failed
     prove. Set once the tree paths are known (below); idempotent; acts only when the previous tree was set aside. */
  let restorePrevious = null;
  /* kosmos#8593 (Windows): the swap lock (see SWAP_LOCK) is THIS job's while it holds it; every way out of the job takes
     it down (fail() and the installed line below), so a crash is the only way one is left, and that one goes stale. */
  let swapLockHeld = false;
  /* What this job wrote into the lock. Taken down only while it still says that: a second board sharing this runners
     root (a from-source board beside an installed one) that wrote its own lock since keeps it. Two swaps of one root at
     once stay the residual the staging comment above already names. */
  let swapLockText = null;
  const releaseSwapLock = () => {
    if (!swapLockHeld) return;
    swapLockHeld = false;
    const file = path.join(managedRoot(), provider, SWAP_LOCK);
    try {
      if (fs.readFileSync(file, 'utf8') === swapLockText) fs.rmSync(file, { force: true });
    } catch { /* gone already, or it goes stale */ }
  };
  const fail = (because, keepStaging = false) => {
    if (!keepStaging) { try { fs.rmSync(staging, { force: true }); } catch { /* the sweep gets it */ } }
    if (pkgNewLive) { try { fs.rmSync(pkgNewLive, { recursive: true, force: true }); } catch { /* the sweep gets it */ } }
    releaseSwapLock();
    job.phase = 'failed';
    job.because = because;
  };
  /* kosmos#8593 (Windows): true (and the job ends, marked `waited`) when a Windows upgrade must wait because an agent
     runs from the managed folder, or that cannot be read (see codexRunning). Asked before the download and again just
     before the swap; `keepStaging` keeps a tarball already downloaded and verified, for the next look to reuse. A wait,
     not a failed try: engine/runnerupgrade.js hands the try back when it sees `waited`. */
  let slowestLookMs = 0;   // kosmos#8659: the slowest look on this machine that gave an answer, for the last look's deadline
  const waitForAgents = async (keepStaging, beforeWait, deadlineMs) => {
    if (!upgrading || plat !== 'win32') return false;
    let busy = null;
    const asked = Date.now();
    try { busy = await codexRunning(destDir, deadlineMs ? { deadlineMs } : undefined); } catch { busy = null; }
    const tookMs = Date.now() - asked;
    if (busy !== null) slowestLookMs = Math.max(slowestLookMs, tookMs);
    if (busy === false) return false;
    if (beforeWait) {
      /* kosmos#8659: louder than a warning. The marker could not go back, so the previous tree reads absent until a
         later install vouches for it again. */
      try { beforeWait(); } catch (e) { console.error(`[runners] ${provider} could not vouch for the version already here again, so it reads absent until the next install: ${e && e.code}`); }
    }
    Object.defineProperty(job, 'waited', { value: true, enumerable: false });
    /* kosmos#8659: the last look (the only one given a deadline here) says so when it used it up, so a slow machine
       that keeps waiting at that step shows as that in the board log. A sooner failure is a "could not check". */
    const ranOut = busy === null && deadlineMs && tookMs >= deadlineMs - 50;
    const why = busy === true ? 'an agent is running on the version already here'
      : ranOut ? `the last check for an agent on the version already here did not answer within ${Number((deadlineMs / 1000).toFixed(1))} s`
        : 'we could not check whether an agent is running on the version already here';
    fail(`${m.name || 'the runner'} has a newer version, but ${why}, so that version is kept; it updates by itself once none is`, keepStaging);
    return true;
  };

  const run = (async () => {
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
      // Sweep THIS PROVIDER'S STALE strays (an hour old or more: nothing
      // legitimate downloads that long). Scoped twice on purpose -- by
      // provider prefix so a sibling provider's in-flight bytes survive,
      // and by age so ANOTHER PROCESS'S live staging file (per-pid names)
      // survives too.
      for (const f of fs.readdirSync(tmpDir)) {
        if (!f.startsWith(provider + '-') || f === path.basename(staging)) continue;
        try {
          if (Date.now() - fs.statSync(path.join(tmpDir, f)).mtimeMs > 3600000) {
            fs.rmSync(path.join(tmpDir, f), { force: true });
          }
        } catch { /* best effort */ }
      }
      /* Windows upgrade, first look: an agent already running means the swap could not happen, so nothing downloads. A
         tarball an earlier look kept is kept again: nothing is unpacked yet, and the checksum still decides its use.
         o.agentsCheckedIdle: the caller asked a moment ago (engine/runnerupgrade.js), so this look is skipped; the one
         before the swap is never skipped. */
      if (o.agentsCheckedIdle !== true && await waitForAgents(true)) return;
      /* kosmos#8593 (Windows): a tarball this process downloaded for an upgrade that then had to wait for an agent is
         kept (waitForAgents), so the next look does not fetch ~187 MB again. It is only REUSED here, at its full
         published size, and the checksum below still decides: wrong bytes are discarded as always. The cost: one copy of
         the archive in .tmp per board process while agents keep it waiting (the stray sweep skips this process's own
         name); a restarted board has a new name, so the age-gated sweep removes the old copy an hour later. */
      let kept = 0;
      if (upgrading && plat === 'win32') { try { kept = fs.statSync(staging).size; } catch { kept = 0; } }
      if (kept > 0 && kept === m.downloadBytes) {
        job.totalBytes = kept; job.receivedBytes = kept;
      } else {
        fs.rmSync(staging, { force: true });
        stage = 'download';
        await doDownload(url, staging, job);
      }
      stage = 'prepare';

      // A size mismatch that closed cleanly is a network fact, not a
      // tamper fact -- name it as what it is (early OR over-delivery,
      // accurately) instead of letting the checksum refusal below accuse
      // the wrong culprit.
      if (job.totalBytes && job.receivedBytes !== job.totalBytes) {
        const how = job.receivedBytes < job.totalBytes ? 'ended early' : 'delivered more than promised';
        fail(`the download ${how} (${job.receivedBytes} of ${job.totalBytes} bytes), so it was discarded`);
        return;
      }

      job.phase = 'verifying';
      const got = await fileIntegrity(staging);
      if (got !== integrity) {
        // The wrong bytes are DELETED, named, and never unpacked. A CDN
        // hiccup retries clean; a tampered artifact never reaches disk in
        // executable form.
        fail('the downloaded runner did not match its published checksum, so it was discarded');
        return;
      }

      // kosmos#8593 (Windows): asked again before the ~187 MB tree is unpacked, so a turn under way since the first
      // look costs a wait, not an unpack thrown away; the verified tarball is kept for the next look.
      if (await waitForAgents(true)) return;
      job.phase = 'unpacking';
      // The verified archive's WHOLE package tree lands under pkg/ (the
      // binary resolves vendored siblings -- rg, zsh, code-mode-host --
      // relative to itself, so one extracted file would be a runner
      // stranded from its own tools). tarBin is /usr/bin/tar on a Mac, /usr/bin/tar or /bin/tar on
      // Linux, tar.exe on Windows; each reads .tgz natively; --strip-components 1 drops the npm "package/"
      // root. A previous version's pkg/ is replaced whole, never merged.
      // Unpack into a per-process tree, then SWAP it in whole: the pkg/
      // tree is never half-written at its final name, so a concurrent
      // reader (or a second board's prove step) can never see a partial
      // vendor tree that still happens to answer --version. (On a
      // RE-install, the instant between the two renames can read as
      // absent through the symlink -- the safe direction; a partial tree
      // is the dangerous one, and that stays impossible.)
      const pkgDir = path.join(destDir, 'pkg');
      const pkgNew = path.join(destDir, `pkg.new-${process.pid}`);
      const pkgOld = path.join(destDir, `pkg.old-${process.pid}`);
      let setAside = false;   // review 5: true only once THIS run moved the previous tree to pkgOld
      if (upgrading) {
        let tried = false;
        let restored = false;
        restorePrevious = () => {
          if (tried) return restored;
          tried = true;
          /* Windows: the marker came down before the set-aside, so a swap that failed before moving anything (the rename
             refused) still has the previous tree at pkg/ with nothing vouching for it. Its marker goes back. */
          const vouchAgain = () => {
            if (plat !== 'win32' || !previousStamp) return false;
            fs.writeFileSync(verifiedMarker(plat, provider), previousStamp + '\n');
            return true;
          };
          if (!setAside || !fs.existsSync(pkgOld)) {   // never set aside by this run: pkg/ is still the previous tree
            if (setAside) return false;   // set aside, then lost: nothing to put back
            try { restored = vouchAgain(); } catch (e) { console.warn(`[runners] ${provider} could not vouch for the previous version again: ${e && e.code}`); }
            return restored;
          }
          try {
            /* The new tree has to leave pkg/ first. On Windows antivirus can hold a fresh codex.exe so the tree will not
               delete; it can still be RENAMED (measured: Windows renames a folder under an open exe), so it is moved to
               a pkg.new-* name the age-gated sweep removes later, and the previous tree still comes back. */
            try { fs.rmSync(pkgDir, { recursive: true, force: true }); } catch (e) {
              if (!fs.existsSync(pkgDir)) throw e;
              fs.renameSync(pkgDir, `${pkgNew}-failed-${Date.now()}`);
            }
            fs.renameSync(pkgOld, pkgDir);
            if (plat === 'win32') {
              vouchAgain();   // no link on Windows: the binary inside the tree is the runner, and the marker vouches for it
            } else {
              const link = path.join(destDir, m.binName);
              fs.rmSync(link, { force: true });
              fs.symlinkSync(path.relative(destDir, path.join(pkgDir, binInPackage)), link);
            }
            restored = true;
          } catch (e) { console.warn(`[runners] ${provider} could not put the previous version back: ${e && e.code}`); }
          return restored;
        };
      }
      // destDir FIRST: on a fresh machine (the exact #979 scenario) nothing
      // has created it yet, and the sweep's readdir would ENOENT the whole
      // install before a byte of the runner ever staged.
      fs.mkdirSync(destDir, { recursive: true });
      // Sweep STALE per-pid trees from crashed or restarted attempts, the
      // same age-gated discipline as the .tmp sweep: a restarted board has
      // a new pid, so its old strays would otherwise sit forever, and each
      // one is a whole unpacked runner.
      for (const f of fs.readdirSync(destDir)) {
        if (!/^pkg\.(new|old)-/.test(f)) continue;
        const p = path.join(destDir, f);
        if (p === pkgNew || p === pkgOld) continue;
        try {
          if (Date.now() - fs.statSync(p).mtimeMs > 3600000) fs.rmSync(p, { recursive: true, force: true });
        } catch { /* best effort */ }
      }
      fs.rmSync(pkgNew, { recursive: true, force: true });
      fs.mkdirSync(pkgNew, { recursive: true });
      pkgNewLive = pkgNew;
      stage = 'unpack';
      await new Promise((resolve, reject) => {
        // Timeboxed like its neighbors (download 60s stall, prove 30s): a
        // wedged tar would otherwise park the job in `unpacking` forever
        // behind the idempotent join.
        execFile(tarBin(plat), ['-xzf', staging, '-C', pkgNew, '--strip-components', '1'], { timeout: 120000 },
          (err, _stdout, stderr) => err ? reject(new Error(String(stderr || err.message).trim())) : resolve());
      });
      /* #3713: a compressed vendor binary (Grok's bin/grok.br) is expanded here, after the
         checksum passed and before the layout check, the one step its own postinstall does. */
      if (m.brotliFrom) {
        const from = path.join(pkgNew, m.brotliFrom);
        if (fs.existsSync(from)) {
          /* pipeline closes both ends on any error, so a failed expand leaks no handle; the
             half-written file is inside pkg.new-<pid>, which fail() removes, and nothing links
             to it before the swap. A verified archive that will not expand is a bad download,
             said as that, not as a disk problem. */
          try {
            await pipeline(fs.createReadStream(from), zlib.createBrotliDecompress(), fs.createWriteStream(path.join(pkgNew, binInPackage)));
          } catch (err) {
            console.warn(`[runners] ${provider} expand failed: ${err && (err.code || err.message)}`);
            if (err && (err.code === 'ENOSPC' || err.code === 'EDQUOT')) throw err;   // plainFailure says disk space
            fail(`the download of ${m.name || 'the runner'} could not be unpacked, so nothing was installed. Try again later`);
            return;
          }
          fs.rmSync(from, { force: true });
        }
      }
      if (!fs.existsSync(path.join(pkgNew, binInPackage))) {
        console.warn(`[runners] ${provider} archive has no ${binInPackage}`);
        fail(`the download of ${m.name || 'the runner'} was not laid out the way we expected, so nothing was installed. Try again later`);
        return;
      }
      // One deliberate chmod, on the one file the symlink's execution
      // depends on. The vendored siblings keep whatever modes the vendor
      // packed and tar preserved -- the live proof ran the real binary
      // through exactly that, so re-moding the whole tree would be
      // defending against a problem the artifact does not have.
      // (A no-op on win32, where executability is the .exe suffix.)
      fs.chmodSync(path.join(pkgNew, binInPackage), 0o755);
      try { fs.rmSync(pkgOld, { recursive: true, force: true }); } catch { /* the sweep gets it */ }
      // Asked again here, the last moment before the swap; the verified tarball is kept for the next look.
      if (await waitForAgents(true)) return;
      stage = 'swap';
      job.swapping = true;   // installing() counts an upgrade from here: the tree about to be in place is unproven
      Object.defineProperty(job, 'swapping', { enumerable: false });
      /* kosmos#8593 (Windows): the swap lock goes up FIRST. A running Windows Codex agent does not ask resolveBin or the
         marker before a turn: its supervisor resolved codex.exe once and spawns it per turn (win32codexsup.js). It does
         wait, before each turn, while this lock is up (waitForSwap), so from here no new turn starts on the old tree. */
      if (plat === 'win32') {
        swapLockText = JSON.stringify({ pid: process.pid, at: Date.now(), job: Math.random().toString(36).slice(2) }) + '\n';
        fs.writeFileSync(path.join(destDir, SWAP_LOCK), swapLockText);
        swapLockHeld = true;
      }
      // The verified marker comes down BEFORE a new tree goes in: from here until
      // --version passes, nothing on disk may vouch for what is at the stable path.
      if (plat === 'win32' && !(await rmRetrying(verifiedMarker(plat, provider), plat))) {
        throw Object.assign(new Error('the verified marker could not be removed'), { code: 'EPERM' });
      }
      /* kosmos#8593 (Windows): with the swap lock up, no agent STARTS a turn (its supervisor waits), and with the marker
         down nothing new resolves this tree; so one more look HERE catches a turn that began just before the lock went
         up. What is left uncovered: a turn whose supervisor read the lock as clear in the instant before it was written
         and spawned after this look's process snapshot (the gap between a file read and a spawn, milliseconds). An
         agent found now puts the marker back and the swap waits; the look above stays so the common wait never takes
         the marker down. ITS COST, named: while the lock is up a turn waits (this look is a CIM read, ~0.45 s measured
         on the Windows box), so its deadline is at most 20 s: one that runs out is no answer, read as running, and the
         marker goes back. kosmos#8659: the deadline follows this machine's own earlier looks (lastLookDeadlineMs), so
         a box where the look is slow does not time out here on every try. */
      if (await waitForAgents(true, () => {
        if (previousStamp) fs.writeFileSync(verifiedMarker(plat, provider), previousStamp + '\n');
      }, lastLookDeadlineMs(slowestLookMs))) return;
      if (fs.existsSync(pkgDir)) {
        await renameRetrying(pkgDir, pkgOld, plat);
        setAside = true;
        /* kosmos#8593 review 3: a rename keeps the folder's OLD mtime, so the age-gated sweep of pkg.old-* trees (another
           board sharing this root) could take a kept tree mid-upgrade. Stamped now, it reads as fresh for an hour. */
        if (upgrading) { try { const t = new Date(); fs.utimesSync(pkgOld, t, t); } catch { /* best effort */ } }
      }
      await renameRetrying(pkgNew, pkgDir, plat);
      // kosmos#8598: the moment the new tree took the stable path (upgradeStamp below). Taken before the prove on purpose:
      // an agent started from here on already runs the new tree.
      const swappedAt = Date.now();
      pkgNewLive = null; // swapped in; nothing at the per-pid name any more
      // Best-effort, like the sweeps: a locked OLD tree (antivirus still reading
      // it) must not fail an install whose new tree is already in place. The
      // age-gated sweep at the next install removes it.
      // kosmos#8593 review 2: an UPGRADE keeps it until the new tree proves itself, so a failed prove puts the previous,
      // working runner back instead of leaving none (it is removed after the prove below).
      if (!upgrading) {
        try { fs.rmSync(pkgOld, { recursive: true, force: true }); } catch (e) {
          console.warn(`[runners] ${provider} could not remove the previous tree yet: ${e && e.code}`);
        }
      }
      const unpacked = path.join(pkgDir, binInPackage);
      let finalBin;
      if (plat === 'win32' && m.launcher === 'node') {
        /* The Windows spelling of the Mac launcher below: gemini.cmd beside the tree
           (winNodeLauncher). The prove step runs the bundle through the node its marks name,
           so a launcher that cannot start is never left installed here either. */
        finalBin = path.join(destDir, m.binName);
        fs.rmSync(finalBin, { force: true });
        fs.writeFileSync(finalBin, winNodeLauncher(o.nodeBin || process.execPath, binInPackage));
      } else if (plat === 'win32') {
        // 📌 NO SYMLINK ON WINDOWS: creating one needs Developer Mode or
        // elevation, neither of which a clean laptop has. The stable path is
        // the binary inside the tree, which is exactly what resolveBin names
        // on win32 (managedBin), and codex.exe finds its vendored siblings
        // relative to itself there without any link.
        finalBin = unpacked;
      } else if (m.launcher === 'node') {
        /* #3713: a node program (Gemini's bundle) cannot be reached through a symlink on a
           Mac with no `node` on its PATH, so the stable path is a launcher that runs it with
           the node this board runs on: on an installed Kosmos, its own shipped runtime. The
           prove step below runs this very launcher, so a launcher that cannot start is never
           left installed. */
        finalBin = path.join(destDir, m.binName);
        fs.rmSync(finalBin, { force: true });
        fs.writeFileSync(finalBin, nodeLauncher(o.nodeBin || process.execPath, binInPackage), { mode: 0o755 });
        fs.chmodSync(finalBin, 0o755);
      } else {
        // ONE stable path for every caller, whatever the package layout is:
        // a symlink beside the tree, RELATIVE so a moved or renamed
        // KOSMOS_HOME carries it intact. Rust binaries resolve
        // current_exe() through symlinks, so the runner still finds its
        // vendored siblings.
        finalBin = path.join(destDir, m.binName);
        fs.rmSync(finalBin, { force: true });
        fs.symlinkSync(path.relative(destDir, unpacked), finalBin);
      }

      stage = 'prove';
      job.phase = 'proving';
      // Installed is a CLAIM until the binary itself answers. --version is
      // local (no network, no account), so a pass means the Mach-O loads
      // and runs on this computer -- the same prove-it-runs step the bundle
      // build applies to the app binary.
      try {
        await new Promise((resolve, reject) => {
          prove(finalBin, (err, stdout) => {
            if (err) {
              // The raw child error (a path, an errno, "Command failed") goes to
              // the board's log for whoever diagnoses it, never to the screen.
              console.warn(`[runners] ${provider} prove failed: ${String(err.message || err).trim()}`);
              reject(new Error(`${m.name || 'the runner'} was downloaded but did not run on this computer, so it was not installed; you can try again`));
              return;
            }
            job.proved = String(stdout || '').trim();
            resolve();
          });
        });
      } catch (err) {
        // A failed prove must not leave a present-looking runner. On the Mac
        // the symlink comes down (resolveBin keys on it) and the pkg/ tree
        // stays for diagnosis; on Windows the binary INSIDE the tree is what
        // resolveBin keys on, so the tree itself has to go.
        // On Windows the tree removal is RETRIED (antivirus holds a fresh .exe),
        // but it is no longer what keeps the runner from reading present: the
        // verified marker was never written, so resolveBin reads absent even if
        // a locked codex.exe survives every retry.
        if (plat === 'win32') {
          await rmRetrying(pkgDir, plat);
          if (m.launcher === 'node') { try { fs.rmSync(finalBin, { force: true }); } catch { /* the marker keeps it absent */ } }
        } else { try { fs.rmSync(finalBin, { recursive: true, force: true }); } catch { /* best effort */ } }
        /* kosmos#8593 review 2: an upgrade puts the previous tree and its link back, so a runner that worked before still
           works (the failure is still reported). The new tree goes; the old one returns to pkg/, as it was. */
        if (restorePrevious && restorePrevious()) {
          err.message = err.message.replace(/, so it was not installed; you can try again$/, ', so the version already here is kept; you can try again');
        }
        err.plain = true;
        throw err;
      }
      if (upgrading) { try { fs.rmSync(pkgOld, { recursive: true, force: true }); } catch { /* the age-gated sweep gets it */ } }
      /* kosmos#8598: an upgrade that proved itself records what it replaced and when, so the board's runner-restart sweep
         (engine/runnerrestart.js) restarts only agents still running the replaced version. Any other install removes the
         record unless it names the version installed now (a repair, below). Best effort: no record means no
         restarts, the safe direction, and a write that fails leaves an older record that cannot fire (the sweep also
         needs its `to` to be the version installed now). */
      /* Review 3: a non-upgrade install of the version an earlier upgrade brought (a repair) keeps that record, since
         agents on the replaced version may still be waiting for their restart. */
      // On Windows nothing reads this record yet (the restart sweep is Mac/Linux); it is written alike so it is true there too.
      if (upgrading) writeUpgradeStamp(destDir, { from: existing.installedVersion || null, to: m.version, at: swappedAt });
      else if ((upgradeStamp(provider) || {}).to !== m.version) writeUpgradeStamp(destDir, null);
      // Only now, after the binary itself answered, may anything vouch for it.
      if (plat === 'win32') fs.writeFileSync(verifiedMarker(plat, provider), verifiedStamp(m) + '\n');
      releaseSwapLock();   // the new tree is proven and vouched for: turns may start on it

      try { fs.rmSync(staging, { force: true }); } catch { /* the sweep gets it */ }
      job.phase = 'installed';
    } catch (err) {
      // kosmos#8593 review 4: a failure after an upgrade's swap started (a rename, the link) puts the previous tree back too.
      const kept = Boolean(restorePrevious && job.swapping === true && restorePrevious());
      const said = plainFailure(err, m, stage);
      fail(kept && !/version already here is kept/.test(said) ? `${said.replace(/\s+$/, '')}${/[.!?]$/.test(said.trim()) ? '' : '.'} The version already here is kept.` : said);
    }
  })();
  // Awaitable completion for harnesses; non-enumerable so the job's JSON
  // shape over the API stays exactly the documented fields.
  Object.defineProperty(job, 'settled', { value: run });

  return job;
}

/**
 * The vendor-external pipeline (#979, the Claude kind).
 *
 * 🛑 READ THE MANIFEST ENTRY'S COMMENT BEFORE CHANGING THIS. The first
 * version of this function curl-and-shelled `https://claude.ai/install.sh`
 * with no integrity check, beside an `engine/connect.js` that has verified
 * the same product against a published SHA256 since 2026-08-12. It never
 * shipped; it was caught in review. Do not reintroduce a second, weaker
 * install path for a product this process already installs safely.
 *
 * Phases:
 *
 *   linking      a runner already on this Mac but not at the canonical
 *                path gets a symlink, not a download -- setup.sh's
 *                near-miss handling carried in-flow ("nothing is
 *                installed; a link is named as a link")
 *   proving      the linked binary must answer --version before `installed`
 *                is ever claimed -- the same gate the tarball kind gets
 *
 * ⚠️ THERE IS NO `downloading` OR `installing` PHASE, AND NO fetchVendor /
 * runVendorInstall SEAM. An earlier version of this docblock documented both,
 * and kept documenting them after iteration 3 removed the code -- which is
 * worse than no comment, because the next reader trusts this block over the
 * function. Byte counts are hard-null here for the same reason: nothing on
 * this branch fetches anything.
 *
 * ⚠️ THE die() REPLACEMENT: a failure here is a JOB ANSWER the screen
 * shows. Nothing exits, nothing kills an install, Kosmos keeps running --
 * the exact contract Josh's provider ruling demands where setup.sh's
 * preflight used to die.
 *
 * Seams (o.): findElsewhere() -> path|null replaces the PATH probe;
 * prove(bin, done) as everywhere. Those are the only two.
 */
function installVendor(provider, m, o, existing) {
  const canonical = existing.bin;
  const prove = o.prove || ((bin, done) => execFile(bin, ['--version'], { timeout: 30000 }, done));
  const findElsewhere = o.findElsewhere || (async () => {
    // `which` under a launchd-started board sees the stock PATH, which
    // hides Homebrew and npm-global installs -- the very copies setup.sh's
    // `command -v` (a login shell) finds. So the known homes are probed
    // explicitly, and `which` is the tail rung for anything else.
    //
    // ⚠️ os.homedir() DIRECTLY, not homeDir(): this probe and resolveBin's canonical rung
    // are two halves of ONE flow and must agree about which machine they
    // are looking at, or a sandboxed test links its canonical path at the
    // operator's real binary. See homeDir().
    const candidates = [
      '/opt/homebrew/bin/' + m.binName,
      '/usr/local/bin/' + m.binName,
      path.join(homeDir(), '.npm-global', 'bin', m.binName),
    ];
    // ASYNC, not execFileSync: see the comment at the call site. A routine
    // "not found" from `which` is an ANSWER here, not an incident, so a
    // non-zero exit resolves to no extra candidate rather than rejecting, and
    // stderr is discarded rather than written into the board's own log on
    // every miss.
    const found = await new Promise((resolve) => {
      execFile('/usr/bin/which', [m.binName], { timeout: 5000 }, (err, stdout) => {
        resolve(err ? '' : String(stdout || '').trim());
      });
    });
    if (found) candidates.push(found);
    for (const c of candidates) {
      if (c !== canonical && isRunnable(c)) return c;
    }
    return null;
  });
  // `linking` from the start, and for this kind that is the ONLY fetching
  // phase there is until #997 lands. Byte counts are null and stay null:
  // a link moves no bytes, and inventing a count would be the same lie the
  // tarball kind's real numbers exist to avoid.
  const job = { ...blankJob(), phase: 'linking' };
  jobs[provider] = job;
  const fail = (because) => { job.phase = 'failed'; job.because = because; };

  /**
   * Clear the canonical path so a symlink can take it.
   *
   * ⚠️ NARROW ON PURPOSE. The unconditional `rmSync(canonical, {force:true})`
   * this replaces ran in exactly the case where canonical EXISTS but is not
   * runnable -- which includes a real vendor-owned file (a truncated
   * launcher a crashed connect.js install left behind), and this module's
   * own catch block says removing a vendor-owned path is not ours. It also
   * threw a raw ERR_FS_EISDIR into the person-facing `because` when
   * canonical was a directory, the other #133 shape.
   *
   * So: a symlink is ours to replace (that is what we write here). Anything
   * else that exists is refused BY NAME, with the path, so a person can see
   * what is in the way instead of reading an errno.
   */
  const clearForLink = (elsewhere) => {
    let st;
    try { st = fs.lstatSync(canonical); } catch { return null; } // nothing there: nothing to clear
    // ⚠️ "REPLACEABLE", NOT "OURS". connect.js's vendor install writes a
    // launcher at this same canonical path, so a symlink here is not provably
    // something Kosmos put down. Replacing a symlink is still the right call
    // -- it is a pointer, not content -- but the comment must not claim a
    // certainty the code cannot have.
    if (st.isSymbolicLink()) {
      // ⚠️ NO ERRNO, AND THE FINDING SURVIVES THE FAILURE. Its two siblings
      // below are deliberately errno-free and each has a test asserting so;
      // this arm was not, and returned `EACCES: permission denied, unlink
      // '/...'` to a person. It also said nothing about where Claude WAS
      // found, so the useful half of the answer was lost with the failure.
      try { fs.unlinkSync(canonical); return null; } catch {
        return `we found ${m.name} at ${elsewhere}, but a link at ${canonical} is in the way and could not be replaced; check that folder's permissions`;
      }
    }
    return st.isDirectory()
      ? `we found ${m.name} at ${elsewhere}, but ${canonical} is a folder rather than a program, so nothing was changed; move it aside and try again`
      : `we found ${m.name} at ${elsewhere}, but ${canonical} already exists and is not something we put there, so nothing was changed; move it aside and try again`;
  };

  const run = (async () => {
    try {
      /**
       * ⚠️ THE PROBE IS ASYNC, AND A MICROTASK IS NOT ENOUGH.
       *
       * `server.js` calls `runners.install()` straight from the HTTP handler,
       * and an async function body runs SYNCHRONOUSLY up to its first await --
       * so a synchronous `which` here blocks the single-threaded board for up
       * to its 5s timeout: the UI poll, agent supervision, every other
       * request, frozen, on the one call that was meant to be a background
       * job.
       *
       * 🛑 AN EARLIER FIX FOR THIS WAS `await Promise.resolve()` AND IT FIXED
       * NOTHING. That queues a MICROTASK, which the runtime drains at the end
       * of the current tick, BEFORE returning to the event loop -- so the
       * board was frozen for exactly as long, just after the response had been
       * handed to the socket instead of before. The comment claimed the
       * opposite. The only real fix is for the probe itself not to block.
       *
       * 📌 MEASURED, AND THE PRECISE PROPERTY IS NARROWER THAN "IT YIELDS
       * FIRST": `findElsewhere()` is still CALLED synchronously here -- the
       * body runs to the first await, and that await is on its result. What
       * changed is that the default's expensive step (`which`) is now async,
       * ⚠️ AND THE SYNCHRONOUS REMAINDER IS THE SPAWN, NOT THE stat()s. An
       * earlier version of this line said "three statSync calls", which was
       * wrong twice over: those run in the loop on the FAR SIDE of the await,
       * and the cost that remains synchronous is `execFile`'s fork/exec.
       * ⚠️ NO FIGURES QUOTED HERE, DELIBERATELY. An earlier version gave three
       * from separate runs, and one pair was impossible on this call path: it
       * reported the spawn costing MORE than install()'s whole synchronous
       * return, when the Promise executor runs synchronously and so the spawn
       * is INSIDE that return rather than beside it. A number that cannot be
       * true tells the reader the comment was not checked, in the one comment
       * whose job is to stop the next person reintroducing a block. What
       * survives measurement is the ordering: milliseconds rather than the
       * seconds a synchronous `which` can cost, and the spawn dominating the
       * stat()s. ⚠️ THE GUARANTEE
       * THEREFORE LIVES IN THE PROBE, NOT AT THIS CALL SITE: a seam, or a
       * future default, that did slow synchronous work would block the board
       * again and nothing here would stop it. If that ever needs enforcing,
       * enforce it in the probe rather than by adding another await here --
       * an await at this call site is what did not work last time.
       */
      const elsewhere = await findElsewhere();
      if (elsewhere) {
        try {
          fs.mkdirSync(path.dirname(canonical), { recursive: true });
        } catch (err) {
          fail(`we found ${m.name} at ${elsewhere} but could not create ${path.dirname(canonical)} to link it into; check that folder's permissions`);
          return;
        }
        const blocked = clearForLink(elsewhere);
        if (blocked) { fail(blocked); return; }
        try {
          fs.symlinkSync(elsewhere, canonical);
        } catch (err) {
          // Named, not an errno. The directory case beside this one is
          // deliberately errno-free and has a test asserting so; a write that
          // fails for permissions or a full disk deserves the same treatment
          // rather than `EACCES: permission denied, symlink '...' -> '...'`.
          fail(`we found ${m.name} at ${elsewhere} but could not put a link to it at ${canonical}; check that folder's permissions`);
          return;
        }
        job.linked = elsewhere;
      } else {
        /**
         * 🛑 THE DOWNLOAD-AND-INSTALL BRANCH IS DELIBERATELY NOT HERE, and
         * this refusal is the honest placeholder for it (#997).
         *
         * Two earlier versions of it lived here and both were wrong in the
         * same way, one level apart. The first curl-and-shelled the vendor's
         * script with no integrity check, beside an `engine/connect.js` that
         * has verified the same product against a published SHA256 since
         * 2026-08-12. The second fixed that by borrowing connect.js's
         * verified DOWNLOAD and hand-writing the rest of the install next to
         * it -- which reintroduced, from the other side, three defects
         * connect.js had already found and fixed for itself:
         *
         *   - the two paths share `store.ROOT/downloads` with no mutual
         *     exclusion, so on a bare Mac (the only machine either path runs
         *     on) a sign-in flow and a runner install can stream into the
         *     SAME .part, or sweep each other's verified binary away between
         *     the download and the install;
         *   - connect.js's `cancel()` destroys a module-global "active
         *     request", so cancelling a sign-in aborts a runner download it
         *     knows nothing about, and vice versa;
         *   - the ~281MB download was left on disk, where connect.js unlinks
         *     it on every exit for a stated reason.
         *
         * ⭐ The fix is NOT to patch those here. It is that ONE function owns
         * downloading, installing, verifying and cleaning up Claude Code, and
         * both callers use it -- which means extracting that block out of
         * `runFlow`, where it is currently woven into the sign-in state
         * machine. That is a real change to the most delicate shipped path in
         * Kosmos and it gets its own branch and its own review (#997), rather
         * than riding along with a consolidation.
         *
         * ⚠️ SO WHAT THIS KIND CAN DO TODAY IS LINK, NOT INSTALL, and the
         * refusal says so in the words a person would need. It is never a
         * silent no-op and never a false `installed`: the thing Josh's whole
         * provider ruling exists to prevent is a dead end that does not
         * explain itself.
         */
        /* ⚠️ THE SENTENCE MUST NOT LIE ABOUT THE PRODUCT. An earlier version
           said "Kosmos ... cannot download one yet", which is true of THIS
           code path and false of Kosmos: engine/connect.js's sign-in flow
           downloads Claude Code from the vendor, verifies its published
           SHA256 and runs its installer, whenever the binary is absent. The
           reader's subject is the product, not the module -- and the old
           wording also handed them the worse of the two remedies. */
        fail(`We could not find ${m.name} on this computer. Connect a Claude account in Settings, AI Models. Kosmos will then download and set it up for you; this install step can only link a copy that is already on this computer.`);
        return;
      }
      job.phase = 'proving';
      await new Promise((resolve, reject) => {
        prove(canonical, (err, stdout) => {
          if (err) {
            /* ⚠️ NO RAW err.message. The production prove is
               `execFile(bin, ['--version'])`, whose message is
               `Command failed: <path> --version\n<stderr>` or `spawn EACCES`.
               Its three sibling arms in this function are deliberately
               errno-free and each has a test asserting so; this one had
               neither, because EVERY test injects `prove`, so nothing
               exercised the real string. engine/subscription.js states the
               rule: a raw subprocess error can carry anything.
               📌 "linked", not "installed": nothing was installed on this
               branch, a copy already on the Mac was linked, and naming the
               wrong act sends a person looking in the wrong place. */
            reject(new Error(`we linked ${m.name} at ${canonical} but it did not run when we tried it; the copy it points at may be broken`));
            return;
          }
          job.proved = String(stdout || '').trim();
          resolve();
        });
      });
      job.phase = 'installed';
    } catch (err) {
      // A failed prove after a LINK must take the link down, same as the
      // tarball kind's symlink teardown: a broken runner never reads as
      // present. A failed prove after a real install leaves the vendor's
      // file for diagnosis (removing a vendor-owned path is not ours).
      if (job.linked) {
        try { fs.rmSync(canonical, { force: true }); } catch { /* best effort */ }
        // ⚠️ AND THE FIELD GOES WITH IT. `linked` is documented as "the found
        // path a link points at", so leaving it set after the teardown serves
        // a screen a link that no longer exists -- this module's own
        // asserting-a-state-nobody-is-producing shape.
        job.linked = null;
      }
      fail(String((err && err.message) || err).trim() || 'the install failed');
    }
  })();
  Object.defineProperty(job, 'settled', { value: run });
  return job;
}

/** Test-only: forget every job receipt (the same shape connect.js ships). */
function resetForTests() { for (const k of Object.keys(jobs)) delete jobs[k]; }

/* pathextCandidates is exported for the SAME reason create.unusablePath is: its
   win32 branch cannot be asserted from the Mac the suite runs on unless the
   platform is injectable from a test. */
module.exports = { MUSE_USER_AGENT, installMuseWin32, museWin32Bin, museWin32Verified, museCheckChannel, museCheckManifest, museSignedByMeta, MUSE_CHANNEL_URL, lastLookDeadlineMs, MANIFEST, CODEX_WIN32, installedVersion, legacyCodexVersion, CODEX_MODEL_MIN, codexCanRun, verifiedVersion, managedProcessRunning, parseExePaths, exeUnder, waitForSwap, swapLockFor, SWAP_LOCK, upgradeStamp, UPGRADE_STAMP, olderVersion, GROK_DARWIN, GROK_WIN32, nodeLauncher, winNodeLauncher, spawnTarget, launcherHasNode, installing, manifestFor, managedBin, verifiedMarker, tarBin, fileIntegrity, plainFailure, managedRoot, resolveBin, agyRealName, isAgyName, installAntigravityWin32, agyWin32Bin, agyWin32Verified, agyCheckManifest, agySignedByGoogle, signatureEnv, authenticodeOf, AGY_MANIFEST_BASE, homeDir, status, install, download, isRunnable, runnableCandidate, pathextCandidates, runnableExactly, resetForTests };
