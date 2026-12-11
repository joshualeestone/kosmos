'use strict';

/*
 * #3034: the default Kosmos setup-assistant agent.
 *
 * Josh, 2026-09-14: "After the install process, when we hit Giddy Up ... create
 * an agent that is a Kosmos setup assistant ... named after the user ... give it
 * my avatar ... a set of instructions on how to set up and get the most out of
 * Kosmos." And, resolving the open questions: "It would be a LIVE agent that
 * would run on one of their models. It would burn through their user quota but
 * that's fine because they're giving us access to one of their models."
 *
 * This seeds exactly one such agent, ONCE EVER, the moment the first model is
 * connected on an install that has been through first-run since #3660 (Splinter,
 * 2026-09-24 19:06): ensureGuide(), below, at Giddy Up or from the board's sweep.
 * The design is deliberately conservative and reversible (a normal deletable agent,
 * additive, one flag file), and every branch fails toward NOT disrupting
 * onboarding -- see the decisions below.
 *
 * DECISIONS (mine, per Josh's make-your-best-call ruling; adjust freely):
 * - NAME and AVATAR are JOSH'S, not the user's. Josh, 2026-09-24 16:05: "I think
 *   i want to use my avatar and play off the fact that I built it and will help
 *   them." The first version (#3153) read the 09-14 note ("give it my avatar")
 *   as the USER'S picture and name; his 09-24 ruling settles it the other way. So
 *   the guide is GUIDE_NAME and wears the bundled picture at GUIDE_AVATAR_BASE
 *   when one is shipped (no picture -> the initials avatar; never fatal).
 *   A saved user name is therefore no longer needed to seed.
 * - MODEL/ACCOUNT = the first connected model, on ITS provider (Claude, OpenAI,
 *   Gemini, Grok, in that order; a named account by its dir, a default as none),
 *   found by listedModels() + usable() through create's own accountConnectable gate. Josh: runs
 *   on the user's own model, quota-burn accepted. An OpenAI-only person gets a
 *   guide on OpenAI (the v1 limitation, Claude only, is gone).
 * - CONNECTED-MODEL GATE (the correctness crux). A created agent launches under
 *   launchd KeepAlive, so an agent with no model would respawn and fail on a loop.
 *   So nothing is created until a model is connected; before that the bubble runs
 *   on the hosted model (#3660). seedSetupAssistant()'s own `hasConnectedAccount`
 *   check (Claude-only by default) is kept for direct callers; ensureGuide bypasses
 *   it because usable() has already answered it, more strictly.
 * - ROLE = the `setup` role (engine/roles.js, menu:false so it is never in the
 *   normal create flow).
 * - The help-BUBBLE Josh floated is explicitly phase 2 and NOT built here.
 *
 * `createAgent` and `hasConnectedAccount` are injected so this is testable
 * without launching a real agent or depending on real account config.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const accounts = require('./accounts');
const create = require('./create');
const startcommands = require('./startcommands');
const startimports = require('./startimports');

const SETUP_ROLE_KEY = 'setup';
/* #4350: how the auto-created guide's birth is recognised (create.isAutoGuideBirth), so it is
   left out of the public agents-created count. ONE definition, used for the create below. */
const GUIDE_CREATED_BY = 'kosmos';
const GUIDE_PURPOSE_PREFIX = 'default Kosmos setup guide';
/* Every purpose a shipped guide was born with, for recognising older births: 0.6.70 (37213fca1,
   2026-09-15 to 09-16) wrote "default Kosmos setup assistant (auto-created on first-run, #3034)". */
const GUIDE_PURPOSE_PREFIXES = Object.freeze([GUIDE_PURPOSE_PREFIX, 'default Kosmos setup assistant (auto-created']);

/* The guide's name, and its short AI tag (#3034, Josh 2026-09-24), used in the guide's purpose line below. */
const GUIDE_NAME = 'Josh';
const GUIDE_TAG = require('./roles').GUIDE_TAG;
/* Tried only when GUIDE_NAME is taken (Josh running his own build most likely has an
   agent called Josh already): the seed runs once, so a refused name would otherwise mean
   no guide ever, with nothing saying why. */
const GUIDE_FALLBACK_NAME = 'Josh AI';

/* A file the seed drops in the guide's own folder. The page route writes only where it
   finds this, so a guide whose folder was deleted never has its page reports land in a
   later, unrelated agent that happens to take the same name. A plain REMOVE deletes
   nothing on disk, so the marker survives it; the route checks the removed list for that. */
const GUIDE_MARKER = '.kosmos-setup-guide';

/* Where the bundled picture of Josh lives: web/icons/setup-guide-avatar.<ext>,
   inside web/ so the app bundle ships it (tools/build-kosmos-bundle.sh copies web/
   whole). Absent until the photo is chosen; the seed then uses the initials. */
const GUIDE_AVATAR_DIR = path.join(__dirname, '..', 'web', 'icons');
const GUIDE_AVATAR_BASE = 'setup-guide-avatar';

/* #3034/#3660: the setup guide is created automatically, but WHEN is the point.
 * History: gated off 2026-09-16 (Josh: "I haven't given direction on it"). Direction
 * since: Josh 2026-09-24 16:05 (his avatar, speaks as the builder) and 18:07 (the
 * hosted assistant until they connect a model, #3660); Splinter's call 19:06 on #3660:
 * create the guide THE MOMENT THE FIRST MODEL IS CONNECTED, during setup or later,
 * never at Giddy Up without a model (it could not run and would sit broken on the
 * board). So this switch arms ensureGuide(), below, rather than creating at Giddy Up.
 * Reversible: false turns every automatic path off again; seedSetupAssistant() still
 * works when called directly. */
const FIRSTRUN_AUTOCREATE_ENABLED = true;

/* Once-ever flag, same shape/rationale as projects.js welcome-seed: an empty
 * store cannot tell "never seeded" from "the user deleted the assistant", so the
 * flag is what separates them -- we must not re-create one the user removed. */
function flagPath() { return path.join(store.ROOT, 'setup-assistant.json'); }

function setupAssistantSeeded() {
  try { return fs.existsSync(flagPath()); }
  catch { return false; }
}

/* Written by the caller only AFTER a successful create, so a refused/skipped
 * create leaves no flag. Returns whether it stuck. A failed write would let a later
 * try create a SECOND guide (the seed falls back to "Josh AI" when "Josh" is taken),
 * so ensureGuide also keeps an in-process latch; across a restart with an unwritable
 * store, the flag cannot be trusted and nothing here can do better.
 * #6432: saved through a temp and a rename (store.saveFlushed), never in place. A plain writeFileSync
 * truncates first, so a reader in that window can see an empty file: guideName then returns null (a transient
 * wrong answer), and a test that parses the file directly throws "Unexpected end of JSON input". That is the
 * cause inferred from the code for the #6432 failures (a load run did not reproduce them), not an observed event. */
function markSetupAssistantSeeded(meta) {
  try {
    store.saveFlushed(flagPath(),
      JSON.stringify({ at: new Date().toISOString(), ...(meta || {}) }) + '\n');
    return true;
  } catch { return false; }
}

/* Fast, config-based "is a Claude account connected" (accounts.list() reads the
 * account dirs' oauthAccount, no live probe). Fails toward "not connected" so a
 * read error never causes a churning dead agent to be created. */
function defaultHasConnectedAccount() {
  try { return accounts.list().length > 0; }
  catch { return false; }
}

const MIME_BY_EXT = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp',
};

/* The bundled picture of Josh, or null when none is shipped. `dir` is injectable
   so a test can point it at a sandbox. */
function guideAvatarPath(dir = GUIDE_AVATAR_DIR) {
  for (const ext of Object.keys(MIME_BY_EXT)) {
    const f = path.join(dir, GUIDE_AVATAR_BASE + ext);
    try { if (fs.statSync(f).isFile()) return f; } catch { /* not this one */ }
  }
  return null;
}

/* Copy the guide's picture onto the freshly-created agent. Best-effort and
 * fully isolated: any failure leaves the agent with its default avatar and never
 * affects the create outcome or onboarding. store.saveAvatar sniffs the bytes, so
 * a mislabelled file is refused there rather than trusted by its extension. */
function copyGuideAvatar(agentName, dir) {
  try {
    const pic = guideAvatarPath(dir);
    if (!pic) return false;
    const type = MIME_BY_EXT[path.extname(pic).toLowerCase()];
    if (!type) return false;
    store.saveAvatar(agentName, type, fs.readFileSync(pic));
    return true;
  } catch { return false; }
}

/* #4230 (Josh's new photo, 2026-09-27): a guide created before a photo change keeps the old
 * one, because copyGuideAvatar copied it at creation. On start, the guide's picture is
 * replaced only when it is byte-for-byte a retired bundled photo, so a picture the person
 * chose is never touched. Best-effort: any failure leaves the picture as it is. */
const RETIRED_GUIDE_AVATARS = new Set([
  '13237cdb0cb2ed39e422492810482ed847e9a78b2875a4aa431e58c33684efa9',   // web/icons/setup-guide-avatar.jpg before #4230
]);
function refreshGuideAvatar(dir = GUIDE_AVATAR_DIR, retired = RETIRED_GUIDE_AVATARS) {
  try {
    const name = guideName();
    if (!name || !isGuideFolder(name)) return false;
    const cur = store.avatarPath(name);
    if (!cur) return false;
    const sha = (b) => require('crypto').createHash('sha256').update(b).digest('hex');
    if (!retired.has(sha(fs.readFileSync(cur)))) return false;
    const pic = guideAvatarPath(dir);
    if (!pic) return false;
    const type = MIME_BY_EXT[path.extname(pic).toLowerCase()];
    if (!type) return false;
    const bytes = fs.readFileSync(pic);
    if (retired.has(sha(bytes))) return false;   // the bundle still holds a retired photo
    store.saveAvatar(name, type, bytes);
    return true;
  } catch { return false; }
}

function guideFolder(agentName) {
  try {
    const file = require('./instructions').fileFor(agentName);
    return typeof file === 'string' && file ? path.dirname(file) : null;
  } catch { return null; }
}

/* Mark the freshly-created guide's folder. Best-effort: without it the page route
   answers 409 rather than write somewhere it cannot vouch for. */
function markGuideFolder(agentName) {
  const dir = guideFolder(agentName);
  if (!dir) return false;
  try { fs.writeFileSync(path.join(dir, GUIDE_MARKER), `${agentName}\n`, { flag: 'w' }); return true; }
  catch { return false; }
}

/*
 * #3769 (Josh, 2026-09-25 11:54): the guide is kept away from passwords and keys by three layers, and
 * this is the second: what Kosmos lets it open. Deny rules in the guide's OWN project settings
 * (<its folder>/.claude/settings.json), which Claude Code applies even to a session started with
 * --dangerously-skip-permissions, as every Kosmos agent is. Its own folder, not the account's
 * settings.json, because an account is shared by every agent on it.
 * - Read covers Claude Code's file tools; the Bash rules stop the commands that print secrets by name.
 *   Where guardGuideFolder writes no sandbox, a shell can still reach a file some other way, and
 *   everywhere the rules reach only the paths they name, which is why the first layer (its instructions,
 *   roles.GUIDE_SECRET_LINES) and the third (engine/secretmask.js on everything it says) exist.
 * - Claude only: the file is written for every guide (create.js does not look at the provider), but
 *   only Claude Code reads it, so a Codex, Gemini or Grok guide relies on the other two layers.
 * - Kosmos's own data folder is denied whole: the guide's instructions and page file live in its
 *   worker folder. The `kosmos` command the guide runs reads board.token in that folder as its own
 *   process, and whether that read is refused differs by guide (#4728):
 *     a Claude guide on macOS          refused, by the sandbox guardGuideFolder adds (measured, with a
 *                                      stand-in for the command)
 *     a Claude guide anywhere else     not refused: no sandbox is written there (not measured)
 *     a Codex, Gemini or Grok guide    not refused: its runner does not read that settings file (not measured)
 *   Even in the first row the refusal reaches only the paths these rules name.
 * - #4752: the other stores are denied too: the older data folder, and, for a guide in a named world, the
 *   default world's store (entry by entry) and every world's store. Not the worlds' base whole: a named
 *   world's agents, the guide included, live under it.
 */
/* The same home accounts.js and create.js use (a named world or a test sets it). */
function kosmosHome() { return process.env.AGENT_WORKFORCE_HOME || require('os').homedir(); }
/* `worldsBase` and `legacyRoots` are for tests: left out, both are worked out from this process (as `dataRoot`'s
   default is), and production passes none of these. `home` reaches the older folder of this world (when
   AGENT_WORKFORCE_DATA is unset: dataRootFor ignores the home otherwise); the
   worlds' base comes from the environment the process was started with (`preWorldEnv`), whatever `home` says. */
// for inspection and tests only: twins of every `Read(//x/...)` rule, before the own-folder check (guardGuideFolder twins only the safe ones)
function guideDenyRules(opts = {}) { return withNativeTwins(guideDenyRulesFor(opts).rules); }
/* The rules, and the default world's store they name entry by entry (null when none is), so guardGuideFolder
   can drop earlier per-entry rules for that store instead of keeping one for every entry that ever existed. */
function guideDenyRulesFor({ home = kosmosHome(), dataRoot = store.ROOT, worldsBase, legacyRoots } = {}) {
  const rules = [
    'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.config/**)', 'Read(~/.gnupg/**)', 'Read(~/.kube/**)',
    'Read(~/.docker/**)', 'Read(~/.azure/**)', 'Read(~/.netrc)', 'Read(~/.npmrc)', 'Read(~/.pypirc)',
    'Read(~/.git-credentials)', 'Read(~/.zsh_history)', 'Read(~/.bash_history)', 'Read(~/.claude.json)',
    'Read(~/.claude/**)', 'Read(~/.codex/**)', 'Read(~/.gemini/**)', 'Read(~/.grok/**)',
    /* Every account after the first lives in ~/.claude-<label>, ~/.codex-<label> (and the Gemini and
       Grok analogs), with a pasted Claude key in .kosmos-claude-apikey (review round 2). Measured: a
       wildcard in the folder name holds for the Read tool and for cat. */
    'Read(~/.claude-*/**)', 'Read(~/.codex-*/**)', 'Read(~/.gemini-*/**)', 'Read(~/.grok-*/**)',
    'Read(**/.kosmos-claude-apikey)', 'Read(**/.kosmos-gemini-apikey)', 'Read(**/.kosmos-grok-apikey)',
    'Read(**/.env)', 'Read(**/.env.*)', 'Read(**/*.pem)', 'Read(**/*.key)',
    'Bash(security find-generic-password:*)', 'Bash(security find-internet-password:*)',
    'Bash(security dump-keychain:*)', 'Bash(printenv:*)', 'Bash(printenv)', 'Bash(env)', 'Bash(history:*)',
    'Bash(set)', 'Bash(export)', 'Bash(export -p)',
    /* Its own guards and instructions (relative to its folder, where it runs). Measured: an Edit rule
       stops the Edit and Write tools AND a shell redirect into the path; a Write(...) rule is not a
       file rule at all, Claude Code says so and ignores it. Deleting the marker would hand the next
       session the tokens; removing the rule from CLAUDE.md is undone at the next board start. */
    'Edit(.claude/**)', 'Edit(.kosmos-setup-guide)', 'Edit(CLAUDE.md)',
  ];
  if (home && path.resolve(home) !== path.resolve(require('os').homedir())) {
    /* A Kosmos home that is not the login home (a named world, a test): its credential folders too. */
    for (const d of ['.ssh', '.aws', '.config', '.claude', '.codex', '.gemini', '.grok', '.claude-*', '.codex-*', '.gemini-*', '.grok-*']) rules.push(`Read(${ruleAbs(path.join(home, d))}/**)`);
    rules.push(`Read(${ruleAbs(path.join(home, '.claude.json'))})`);
  }
  if (dataRoot) rules.push(`Read(${ruleAbs(dataRoot)}/**)`);
  /* #4752: a board token (and the rest of a store: agent tokens, device secrets, conversations) can also sit in
     the older data folder and in another world's. `dataRoot` above is this guide's own world only, so those are
     named too. Not the worlds' base whole: in a named world the guide's own folder is under it
     (<base>/worlds/<id>/workers), and a rule on the base would cut it off from its own instructions. So in the
     base, which IS the default world's store, every entry is named except the worlds folder and its registry.
     The list is read when the rules are written (create.js when the guide is made, refreshGuideGuards at every
     board start); an entry made later is uncovered until the next start, except the token and its temporary
     copies, which are always named. */
  /* The same folder, spelt differently (case on a case-insensitive disk, a link) or not: real paths when both exist. */
  const same = (a, b) => !!a && !!b && (path.resolve(a) === path.resolve(b) || realOr(a) === realOr(b));
  /* A folder whose rule the syntax would misread (`* ? [ ] ( ) { } !`) gets no rule here: said, not guessed. Checked on
     what ruleAbs writes (its leading // taken off), so the check and the rule are one spelling (the platform's own
     separator is gone by then; an extended-length \\?\ path is checked after its `?` is gone). Nothing else is refused, on
     any platform, as on main: a share, a device form or a drive-relative path is written as it is. */
  const plain = (p) => {
    if (!ruleUnwritable(p)) return true;
    process.stderr.write(`#4752: no rule for ${p}: its path has a character the rule syntax reads as a pattern\n`);
    return false;
  };
  let extra = [];
  let entryBase = null;
  let listed = false;   // earlier per-entry rules are dropped only when this list is complete
  try {
    const more = [];
    for (const old of (legacyRoots !== undefined ? legacyRoots : guideLegacyRoots(home))) {
      if (old && !same(old, dataRoot) && plain(old)) more.push(`Read(${ruleAbs(old)}/**)`);
    }
    const base0 = worldsBase !== undefined ? worldsBase : guideWorldsBase();
    const apart = base0 && !same(base0, dataRoot);
    const base = apart && !plain(base0) ? null : base0;
    if (base && apart) {
      const worlds = require('./worlds');
      const tokenFile = require('./boardauth').TOKEN_FILE;
      more.push(`Read(${ruleAbs(path.join(base, tokenFile))})`);   // the default world's token
      more.push(`Read(${ruleAbs(path.join(base, '.' + tokenFile))}.*)`);   // and its temporary copy while it is rewritten
      const registry = path.basename(worlds.registryPath(base));
      more.push(`Read(${ruleAbs(path.join(base, '.*.tmp'))})`);   // the dot-named temporary files (the registry's, the token's, the boot guard's)
      let entries = [];
      try { entries = fs.readdirSync(base, { withFileTypes: true }); listed = true; } catch (e) {
        /* Only the entry list is lost: the rules above do not depend on it. A store that is not there (ENOENT)
           has no entries to name, but it may only be moving, so the last listing's rules are kept for it too. */
        if (e.code !== 'ENOENT') process.stderr.write(`#4752: the default world's store could not be listed, so its entries are not named one by one: ${e.message}\n`);
      }
      for (const d of entries) {
        if (!baseEntryToName(d.name, worlds.WORLDS_SUBDIR, registry, tokenFile)) continue;
        const at = ruleAbs(path.join(base, d.name));
        if (d.isFile()) more.push(`Read(${at})`);
        else more.push(`Read(${at})`, `Read(${at}/**)`);   // a folder, or a link that may be one: both forms
      }
      const worldsDir = path.join(base, worlds.WORLDS_SUBDIR);
      // every named world's store: a `*` in the middle of a path, measured refused on Claude Code 2.1.285 only (#4752).
      // On Windows ruleAbs writes the POSIX form Claude Code's docs say it matches (`//c/...`), so the `/*/` joins one form.
      for (const leaf of [store.APP, store.LEGACY_APP]) more.push(`Read(${ruleAbs(worldsDir)}/*/${leaf}/**)`);
    }
    rules.push(...more);
    extra = more;
    if (listed) entryBase = base;
  } catch (err) {
    /* The rules above still stand: a guide is never left with none because these could not be worked out. Said,
       so a guide written without them can be told apart from one written with them. */
    process.stderr.write(`#4752: the setup guide's rules for the older data folder and the other worlds' stores were left out: ${(err && err.message) || err}\n`);
  }
  return { rules, entryBase, extra };   // twins are added in guardGuideFolder, only to rules that pass the own-folder check
}
/* Whether `p` cannot be written as a rule: once written (ruleAbs), it has a character the rule syntax reads as a
   pattern. Nothing else is refused, on any platform, as on main: a share, a device form or an unusual Windows path is
   written as it is (an extra deny costs nothing; refusing one would leave that folder with no rule at all). ruleAbs
   never turns a bare drive-relative C: into the whole drive. Pure, the platform passed in. */
function ruleUnwritable(p, platform = process.platform) {
  return RULE_SYNTAX.test(ruleAbs(p, platform).slice(2));
}
/* The characters the rule syntax reads as a pattern or a bracket (and a backslash): a path with one gets no rule. */
const RULE_SYNTAX = /[*?[\](){}!\\]/;
/* A folder's real path when it can be read, else the path as given. */
function realOr(p) { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } }
/* #4491: canonicalize a path whose LEAF may not exist yet (a settings.json not written, a board.token
   not minted). First resolve the WHOLE path -- if the leaf exists, even as a symlink, Seatbelt checks
   the target, so the literal must be the target too. Only when that throws (the leaf is absent) fall
   back to resolving the deepest existing ancestor and rejoining the rest, so a symlinked PARENT
   (e.g. ~/.claude -> elsewhere) is still followed. */
function realOrLeaf(p) {
  const abs = path.resolve(p);
  try { return fs.realpathSync.native(abs); } catch { /* leaf absent: climb to the existing ancestor */ }
  let dir = path.dirname(abs);
  const tail = [path.basename(abs)];
  for (;;) {
    try { return path.join(fs.realpathSync.native(dir), ...tail); } catch { /* climb */ }
    const parent = path.dirname(dir);
    if (parent === dir) return abs;   // reached the root with nothing resolvable
    tail.unshift(path.basename(dir));
    dir = parent;
  }
}
/* A path as a Claude Code rule spells an absolute one: two slashes, then the path without its leading slashes.
   On Windows Claude Code matches a rule against the path in POSIX form (its permissions docs: C:\Users\alice
   becomes /c/Users/alice), so a drive path is written that way: C:\Users\x becomes //c/Users/x. The native
   spelling (//C:\Users\x) is not a form its docs say it matches (not measured on Windows here). The extended-length
   forms \\?\C:\ and \\?\UNC\host\share are written as their plain paths; the device form \\.\C:\ is written with its
   separators converted (//./C:/...), not refused (not a likely store). */
function ruleAbs(p, platform = process.platform) {
  let s = String(p);
  if (platform === 'win32') {
    s = s.replace(/^[\\/]{2}\?[\\/]UNC[\\/]/i, '//');   // \\?\UNC\host\share: the same share as \\host\share
    s = s.replace(/^[\\/]{2}\?[\\/]/, '');   // the extended-length prefix (\\?\C:\...): its `?` is a glob in a rule
    s = s.replace(/\\/g, '/');
    const drive = /^([A-Za-z]):\//.exec(s);   // only a drive WITH its separator: a bare C: is drive-relative, never the whole drive
    if (drive) s = drive[1].toLowerCase() + '/' + s.slice(drive[0].length);
  }
  // no trailing slash, so a drive root's folder rule is //d/** and not //d//**
  return '//' + s.replace(/^\/+/, '').replace(/\/+$/, '');
}
/* Every path a rule can stand for: rulePath's reading and, on Windows, for a rule that starts with one letter, the
   share that letter could also be the host of (\\s\share is written //s/share, the same as drive S:). */
function rulePaths(inner, platform = process.platform) {
  const out = [];
  const back = rulePath(inner, platform);
  if (back !== null) out.push(back);
  const t = String(inner);
  // for an ordinary drive rule (c/Users/x) this reading never matches: `own` is a drive path, compared as text
  // (the device form and a drive-relative C:foo are written too, as inert rules that match nothing)
  if (platform === 'win32' && /^[A-Za-z]\/[^/]+/.test(t)) out.push('\\\\' + t.replace(/\//g, '\\'));
  return out;
}
/* Whether any reading of a rule (rulePaths) holds the guide's own folder `own`. The first reading is resolved with
   `real` (realpath; case-sensitive is safe, since `own` is a realpath too and a missing folder cannot contain the
   guide), unless it is a share; every share reading is compared as TEXT, case-blind, and never resolved: resolving
   \\c\Users would send Windows to the network for a host named c on every drive rule. Pure, `real` and `sep` passed in. */
function readingsHoldGuide(backs, own, real, sep) {
  const under = (a, b) => a === b || a.startsWith(b.endsWith(sep) ? b : b + sep);
  const text = (t) => under(own.toLowerCase(), t.toLowerCase());
  if (!backs.length) return false;
  // returns the reading that holds the guide (truthy), so the refusal can say which, or false
  // a share reading (\\\\host\\...) is never resolved either: resolving it is a network lookup that can send this
  // person's Windows credentials to the host it names (Claude Code's permissions docs say so of UNC paths)
  const first = backs[0];
  if (/^[\\/]{2}/.test(first) ? text(first) : under(own, real(first))) return first;
  return backs.slice(1).find(text) || false;
}
/* The inverse, for code that reads a rule back as a path: what follows `Read(//` (without a trailing `/**`) to the
   path it names. On Windows `c/Users/x` is `C:\Users\x`; a rule in the older native form (`C:\Users\x`, written
   before this change) is read as it is. Elsewhere it is `/` plus the rest. A share's rule (host/share/...) reads back as
   its UNC path (\\host\share\...), so the own-folder check compares real paths; a one-letter host reads back as a drive
   (S:), the one form that cannot be told apart. */
function rulePath(inner, platform = process.platform) {
  const t = String(inner);
  if (platform === 'win32') {
    if (/^[A-Za-z]:/.test(t)) return t;   // native already, or a bare/drive-relative C: or c:foo (resolved as given)
    const d = /^([A-Za-z])(\/|$)/.exec(t);
    if (d) return d[1].toUpperCase() + ':\\' + t.slice(d[0].length).replace(/\//g, '\\');
    // no drive: a share (host/share/...) reads back as its UNC path, so the own-folder check compares real paths;
    // anything shorter is not a form ruleAbs writes, and is never resolved against the current drive
    if (/^[^/]+\/[^/]+/.test(t)) return '\\\\' + t.replace(/\//g, '\\');
    return null;
  }
  return '/' + t;
}
/* Before #4752's follow-up a Windows rule was written in the native form (`Read(//C:\...)`), which is not the form
   Claude Code documents as matched. For such a rule, the same rule in the form ruleAbs writes now (`Read(//c/...)`,
   same suffix), else null. migrateKept keeps an old rule beside its equivalent and drops it only when the
   equivalent is a per-entry rule for an entry that is gone; finalDeny leaves it out when its equivalent was refused.
   Uses the win32 conversion on any host. */
function legacyWinEquivalent(rule) {
  // A drive then a backslash or a slash (C:\..., C:/...), or a share in main's spelling (\\host\share\...), then the
  // suffix the writer adds (`/**`, `/*/...`, `.*`); the path may hold a `)`, so it is lazy and anchored on the known
  // suffix and the rule's last `)`. The path is converted alone, as ruleAbs converts it (a drive root maps to //c/**).
  const m = /^Read\(\/\/([A-Za-z]:[\\/].*?|\\\\[^\\/]+[\\/].*?)((?:\/\*\*|\/\*\/[^/]*\/\*\*|\/\*\/[^/]*|\.\*)?)\)$/.exec(String(rule));
  if (!m) return null;
  return `Read(${ruleAbs(m[1], 'win32')}${m[2]})`;
}
/* realOrLeaf, but a link on the way that leads nowhere (a dangling junction, a target the board cannot open) throws
   instead of being kept by its own name: kept, it would read as already real and get no twin, so a later target there
   would go undenied. A path that simply does not exist yet still resolves through its nearest existing parent. */
function realOrLeafStrict(p) {
  const abs = path.resolve(p);
  let dir = abs;
  const tail = [];
  for (;;) {
    try { return path.join(fs.realpathSync.native(dir), ...tail); } catch { /* absent, or a link that leads nowhere */ }
    let there = false;
    // Only a path that is NOT there is climbed past; one that is there but cannot be resolved, or cannot even be looked
    // at (EACCES, EPERM), throws, so the caller names it rather than keeping it by its own spelling.
    try { fs.lstatSync(dir); there = true; } catch (e) { there = !(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')); }
    if (there) throw new Error(`${dir} is there but where it leads could not be worked out`);
    const parent = path.dirname(dir);
    if (parent === dir) return abs;
    tail.unshift(path.basename(dir));
    dir = parent;
  }
}
/* The names directly in `dir` that are links (a junction reads as a symbolic link to lstat on Windows); none when it
   cannot be listed. For withRealTwins' glob check; passed in for tests. */
function linksIn(dir) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((n) => { try { return fs.lstatSync(path.join(dir, n)).isSymbolicLink(); } catch { return false; } });
}
/* #8437: whether a deny rule's path is one of `places`, or under one, in the form the rule is written in (a `.` suffix
   covers a temp copy such as .board.token.*). Case-blind on Windows. */
function ruleUnderAny(rule, places, platform = 'win32') {
  const m = /^(?:Read|Edit)\((\/\/.+)\)$/.exec(String(rule));
  if (!m) return false;
  const low = (x) => (platform === 'win32' ? String(x).toLowerCase() : String(x));
  const inner = low(m[1]);
  return places.filter(Boolean).some((p) => { const pre = low(ruleAbs(p, platform)); return inner === pre || inner.startsWith(pre + '/') || inner.startsWith(pre + '.'); });
}
/* #8437: a place the token-only guard exists to protect: the board token and its temp copy, the sender-token folders,
   the launch hand-off, the undo stores and switches, the guard's own settings, list and record, the records the board
   trusts, the worlds registry. `rules` is tokenOnlySettingsRules' answer. */
function isProtectedRule(rule, rules, platform = 'win32') {
  return ruleUnderAny(rule, [...(rules.tokenPaths || []), ...(rules.tokenTmps || []), ...(rules.tokenDirs || []), ...(rules.launchSecretDirs || []),
    ...(rules.undoDirs || []), ...(rules.undoSwitches || []), ...(rules.settingsFiles || []), ...(rules.trustedFiles || []),
    ...(rules.trustedDirs || []), ...(rules.worldWrites || []), rules.settingsDir, rules.listFile, rules.guardRecord], platform);
}
/* #8437: a place that is a gap like any start-up file when it cannot be covered (the guard is written and says it is not
   whole, as on Linux): an instruction file's import, the start-up config, a command script, a shell's start files, a
   plugin folder, a launch folder. Review round 2: only the rule written FOR one of these places counts (its path
   exactly, or the place and `/**`), never another rule that merely sits under a broad incidental folder, so where a
   rule came from decides, not where it lands. Anything else is treated as protected, so a new kind of rule added later
   errs toward refusing the guard, never toward a quiet gap. */
function isIncidentalRule(rule, rules, platform = 'win32') {
  const m = /^(?:Read|Edit)\((\/\/.+)\)$/.exec(String(rule));
  if (!m) return false;
  const low = (x) => (platform === 'win32' ? String(x).toLowerCase() : String(x));
  const inner = low(m[1]);
  return [...(rules.importFiles || []), ...(rules.importStableDirs || []), ...(rules.configStartFiles || []),
    ...(rules.commandScripts || []), ...(rules.shellStartFiles || []), ...(rules.shellStartDirs || []), ...(rules.pluginDirs || []),
    ...(rules.launchDirs || []), ...(rules.launchFiles || [])].filter(Boolean)
    .some((p) => { const pre = low(ruleAbs(p, platform)); return inner === pre || inner === pre + '/**'; });
}
/* #5664 step A: on Windows, Claude Code resolves junctions and 8.3 names on the path a tool touches, and a rule on a
   link's OWN path covers nothing (measured, 2.1.319). So for every Read or Edit rule whose literal part (before its first
   `*`) reaches a different real path, the same rule on the real path is added beside it. A real path the rules cannot
   carry, or that is too wide (`tooWide`: a drive root, or a folder holding the home or the agent's own folder, which a
   deny there would take from the agent's work), is returned in `unsafe` (the guard is then not whole), never written;
   so is one that cannot be resolved. `real` is realOrLeafStrict, passed in for tests. Only the part before the first `*` is
   resolved: a link under a glob segment (a world folder reached through a junction, made later) gets no twin.
   Pure apart from `real` and `links` (a folder listing; both passed in for tests); Windows only (elsewhere the rules are
   returned as they are). */
function withRealTwins(rules, platform = process.platform, real = realOrLeafStrict, tooWide = (p) => path.win32.parse(p).root === p, links = linksIn) {
  if (platform !== 'win32') return { rules, unsafe: [], tokenUnsafe: [], misses: [] };
  const out = [];
  const seen = new Set(rules);
  const unsafe = [];
  const tokenUnsafe = [];   // the subset that names a board-token rule (the refusal names the token first)
  const misses = [];   // #8437: each gap with the rule it came from, so the guard can tell a protected place from an incidental one
  const cache = new Map();
  const linkCache = new Map();
  const tokenFile = require('./boardauth').TOKEN_FILE;
  for (const r of rules) {
    out.push(r);
    const m = /^(Read|Edit)\((\/\/.+)\)$/.exec(r);
    if (!m) continue;
    const inner = m[2];
    const star = inner.indexOf('*');
    const cut = star < 0 ? inner.length : inner.lastIndexOf('/', star);
    if (cut <= 2) continue;
    const literal = inner.slice(0, cut);
    const rest = inner.slice(cut);
    const native = rulePath(literal.slice(2), 'win32');
    if (!native) continue;
    // A token rule ends in the token's own name (board.token, or its temp copy .board.token.*), not merely holds it.
    const leaf = rest ? rest.slice(rest.lastIndexOf('/') + 1) : literal.slice(literal.lastIndexOf('/') + 1);
    const isToken = leaf === tokenFile || leaf === '.' + tokenFile + '.*';
    const miss = (why) => { unsafe.push(why); misses.push({ rule: r, why, isToken }); if (isToken) tokenUnsafe.push(why); };
    /* A share (\\host\...) is never resolved: that is a network lookup that can send this person's Windows credentials
       to the host it names (as readingsHoldGuide says). Nor is a rule on one claimed: shares (and a mapped drive, which
       resolves to one) were not measured to hold (the card), so it is named, and a token rule there refuses. */
    if (/^[\\/]{2}/.test(native)) { miss(`${native} (a network share, which Kosmos has not shown the rules to hold on)`); continue; }
    let to = cache.get(native);
    if (to === undefined) { try { to = String(real(native)); } catch { to = null; } cache.set(native, to); }
    if (to === null) { miss(`${native} (where it leads could not be worked out)`); continue; }
    if (/^[\\/]{2}/.test(to)) { miss(`${native} (it leads to the network share ${to}, which Kosmos has not shown the rules to hold on)`); continue; }
    /* A token rule reached through a pattern (worlds/<any>/Kosmos/board.token): a folder the `*` matches that is itself a
       link leads the token elsewhere, and the rule's own spelling covers nothing there. The ones there now refuse; one
       made later as a link is not seen (Kosmos makes these folders plain). */
    if (isToken && rest.startsWith('/*/')) for (const n of (linkCache.has(native) ? linkCache.get(native) : linkCache.set(native, links(native)).get(native))) miss(`${path.win32.join(native, n)} (a link in a folder the token's rule reaches by a pattern, which Kosmos does not follow)`);
    const twin = ruleAbs(to, 'win32');
    if (twin.toLowerCase() === literal.toLowerCase()) continue;   // Claude Code matches case-blind on Windows (measured)
    // Only a rule as wide as its literal part (the path itself, or all under it) can be too wide; a narrower suffix
    // (`.claude-*/settings.json` under the home) keeps the twin narrow, even under a drive root (`//d/*/notes.md`
    // reaches one name in each top-level folder there, the same shape the rule already had).
    if ((rest === '' || rest === '/**') && tooWide(to)) { miss(`${native} (it leads to ${to}, too wide a place for Kosmos to deny)`); continue; }
    const rule = `${m[1]}(${twin}${rest})`;
    if (ruleHasPatternChar(rule, '/')) { miss(`${native} (it leads to ${to}, a path the permission rules cannot carry)`); continue; }
    if (!seen.has(rule)) { seen.add(rule); out.push(rule); }
  }
  return { rules: out, unsafe: [...new Set(unsafe)], tokenUnsafe: [...new Set(tokenUnsafe)], misses };
}
/* #4752: on Windows every absolute rule is ALSO written in the older native spelling, beside the //c/ form Claude
   Code's docs say it matches: these are deny rules, the new form is not measured on Windows here, and an extra deny
   costs nothing (a new install then has the same belt-and-braces an older one keeps through migrateKept). The twin
   is exactly what the writer before this change wrote, so migrateKept and finalDeny already treat it as the old form
   of its rule. Pure, with the platform passed in. */
function withNativeTwins(rules, platform = process.platform) {
  if (platform !== 'win32') return rules;
  const out = [];
  const seen = new Set(rules);
  for (const r of rules) {
    out.push(r);
    // The path is a drive (c, or c/...) or a share (host/share/... with a host longer than one letter; a one-letter
    // host is read as a drive, a small over-deny recorded in the plan), then the suffix the writer added. It may hold
    // a `)` (a folder like `Jo (work)`): lazy, anchored on the known suffix and the rule's last `)`. The twin is main's
    // spelling of the same path, so a new install keeps a fallback for a drive and for a share.
    const m = /^Read\(\/\/([a-z](?:\/.*?)??|[^/.][^/]+\/[^/].*?)((?:\/\*\*|\/\*\/[^/]*\/\*\*|\/\*\/[^/]*|\.\*)?)\)$/.exec(r);
    if (!m) continue;
    const native = rulePath(m[1], 'win32');
    if (native) { const twin = `Read(//${native}${m[2]})`; if (!seen.has(twin)) { seen.add(twin); out.push(twin); } }
  }
  return out;
}
/* #4752: is `rule` one this code writes for a single entry directly in `base` (either form), for a name
   baseEntryToName lets through? Built from ruleAbs over the platform's own join (the writer's on that platform), so it
   matches on Windows too. Case-sensitive: a rule spelt in another case is not recognised, and stays (the safe way). */
function wasEntryRule(rule, base, platform = process.platform) {
  const join = platform === 'win32' ? path.win32.join : path.join;
  const prefix = `Read(${ruleAbs(join(base, 'x'), platform).slice(0, -1)}`;   // the writer's own spelling, separator included
  if (!rule.startsWith(prefix) || !rule.endsWith(')')) return false;
  let name = rule.slice(prefix.length, -1);
  if (name.endsWith('/**')) name = name.slice(0, -3);
  // a backslash is refused on every platform: no POSIX rule ever held one (`plain` refuses them), so none is orphaned
  if (!name || name.includes('/') || name.includes('\\') || name.includes(path.sep)) return false;
  const worlds = require('./worlds');
  return baseEntryToName(name, worlds.WORLDS_SUBDIR, path.basename(worlds.registryPath(base)), require('./boardauth').TOKEN_FILE);
}
/* #4752: the deny list written: the kept earlier rules and the safe new ones, less every refused rule. On Windows an
   earlier rule in the older native form whose new-form equivalent was refused (it would take in the guide's own
   folder) is left out too: migrateKept keeps old rules beside their new form, so the refusal must reach both
   spellings or the old one would cut the guide off. Pure, with the platform passed in. */
function finalDeny(kept, safe, refused, platform = process.platform) {
  // on Windows a path's case does not matter, so an old rule spelt in another case still reaches its refused new form
  const refusedLower = new Set([...refused].map((x) => x.toLowerCase()));
  const earlier = new Set(kept);   // only an earlier rule is removed by case (its removal is said by the caller)
  return [...new Set([...kept, ...safe])].filter((r) => {
    if (refused.has(r)) return false;
    // a new-form path rule spelt in another case (Read rules only: a refusal is only ever a Read rule)
    if (platform === 'win32' && earlier.has(r) && r.startsWith('Read(') && refusedLower.has(r.toLowerCase())) return false;
    if (platform === 'win32') { const eq = legacyWinEquivalent(r); if (eq && refusedLower.has(eq.toLowerCase())) return false; }
    // two spellings of one rule (an old `//c:\` beside the `//C:\` twin) both stay: whether Claude Code matches case-
    // blind is not documented, and a duplicate deny costs nothing, while folding could drop a person's own rule
    return true;
  });
}
/* #4752: which of the rules already in the guide's settings stay, given the rules just made (`fresh`).
   - An earlier rule for one entry of the default world's store is dropped (wasEntryRule) unless just made again,
     so a deleted or renamed entry does not leave a rule for ever; any other rule stays.
   - On Windows, a rule in the older native form STAYS beside its new-form equivalent during migration: the new form is
     the one Claude Code's docs say it matches (trusted for new rules too), and keeping the old one beside it is a
     cheap belt-and-braces while that is unmeasured on Windows here (a duplicate deny costs nothing). It is dropped only when its equivalent is a
     per-entry rule for an entry gone from the store just listed in full: nothing is left to protect there.
   Pure, with the platform passed in, so the Windows answer is pinned from any host. */
function migrateKept(had, fresh, platform = process.platform) {
  const kept = fresh.entryBase ? had.filter((r) => fresh.rules.includes(r) || !wasEntryRule(r, fresh.entryBase, platform)) : had;
  if (platform !== 'win32') return kept;
  return kept.filter((r) => {
    const eq = legacyWinEquivalent(r);
    if (!eq || fresh.rules.includes(eq)) return true;   // not an old rule, or its path is still protected: keep both
    return !(fresh.entryBase && wasEntryRule(eq, fresh.entryBase, platform));   // an entry that is gone
  });
}
/* #4752: whether an entry directly in the worlds' base gets a rule of its own. Not the worlds folder or its
   registry (the guide's own folder is under the first), nor the token (it has its own rule), nor a dot-named
   temporary file (`.<name>.<process id>...tmp`) or the registry's lock: the `.board.token.*` and `.*.tmp`
   pattern rules cover those files, and the lock holds nothing. Not a name the rule syntax would misread (one
   of `* ? [ ] ( ) { } !`, a backslash, or a space at either end): its rule could deny more than the entry or
   not parse, so the name is left readable; Kosmos makes none. */
function baseEntryToName(name, worldsDir, registry, tokenFile) {
  if (name === worldsDir || name === registry || name === tokenFile) return false;   // the token has its own rule, always
  if (name.startsWith(`.${tokenFile}.`) || name === require('./worlds').registryLockName() || /^\..*\.tmp$/.test(name)) return false;
  return !RULE_SYNTAX.test(name) && name === name.trim();
}
/* #4752: the worlds' base (the default world's data folder), as it was before any world was applied to this
   process; null when it cannot be worked out. */
function guideWorldsBase() {
  const worlds = require('./worlds');
  return worlds.baseRoot(worlds.preWorldEnv(process.env));   // a throw reaches guideDenyRules, which says so
}
/* #4752: the older data folder (store.LEGACY_APP), for this world and for the default world. */
function guideLegacyRoots(home) {
  const worlds = require('./worlds');   // a throw reaches guideDenyRules, which says so
  const out = [];
  const pre = worlds.preWorldEnv(process.env);
  for (const [env, at] of [[process.env, home], [pre, pre.AGENT_WORKFORCE_HOME || require('os').homedir()]]) {
    const root = store.dataRootFor(process.platform, at, env, store.LEGACY_APP);
    if (root && !out.includes(root)) out.push(root);
  }
  return out;
}

/*
 * Write the guide's guards into its folder: the marker (bin/agent-supervisor.sh reads it to launch the
 * guide with none of the tokens Kosmos holds for the person) and the deny rules, merged into any
 * settings already there. create.js calls this BEFORE the guide can start; refreshGuideGuards calls it
 * again at board start, so a guide made before #3769 is guarded from its next session.
 * { ok: true } | { ok: false, because }. Never throws.
 */
function guardGuideFolder(dir, agentName, deps = {}) {
  try {
    if (!dir || !agentName) return { ok: false, because: 'no folder' };
    fs.writeFileSync(path.join(dir, GUIDE_MARKER), `${agentName}\n`, { flag: 'w' });
    const settingsDir = path.join(dir, '.claude');
    fs.mkdirSync(settingsDir, { recursive: true });
    const file = path.join(settingsDir, 'settings.json');
    let cur = {};
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cur = parsed;
    } catch { cur = {}; }
    const perms = cur.permissions && typeof cur.permissions === 'object' && !Array.isArray(cur.permissions) ? cur.permissions : {};
    const had = Array.isArray(perms.deny) ? perms.deny.filter((r) => typeof r === 'string') : [];
    const fresh = guideDenyRulesFor(deps);
    /* #4752: an earlier rule for one entry of the default world's store is dropped and made again from the store
       as it is now, so an entry that was deleted or renamed (a dated backup, a rotated log) does not leave a rule
       behind for ever. Only a rule this code could have written for one entry is dropped (wasEntryRule); any
       other rule stays, a person's own rule for the registry or for a name this code leaves alone included. */
    const plat = process.platform;   // the platform the rules above were written for (ruleAbs uses the same)
    const kept = migrateKept(had, fresh, plat);
    /* #4752: none of THIS change's rules (fresh.extra) may take in the guide's own folder. An older folder or a
       linked entry a person made can resolve to an ancestor of it, and the sandbox follows links, so such a rule
       would cut the guide off from its own instructions: dropped, and said. What this checks, no more: a rule
       naming one folder or file, compared through every reading of the rule (rulePaths, readingsHoldGuide: a drive
       reading by real path, a share reading as text); a rule
       with a `*` is not checked, and an earlier rule removed for taking in this folder
       (equal to a refused rule in either spelling or case, by finalDeny) is said by the loop after it; migrateKept
       drops an earlier per-entry rule for a gone entry without a word, as on main. */
    const own = realOr(dir);
    const safe = fresh.rules.filter((r) => {
      if (!fresh.extra.includes(r)) return true;
      const m = /^Read\(\/\/([^*?]*?)(\/\*\*)?\)$/.exec(r);
      if (!m) return true;
      // every path the rule can stand for (a one-letter share host reads as a drive too): refused if ANY holds the guide
      const backs = rulePaths(m[1], plat);
      if (!backs.length) return true;      // not a form ruleAbs writes: nothing to compare
      const held = readingsHoldGuide(backs, own, realOr, path.sep);
      if (!held) return true;
      process.stderr.write(`#4752: a rule that would take in the guide's own folder was left out: ${r} (read as ${held})\n`);
      return false;
    });
    /* A refused rule is kept out of the earlier rules too, or a rule written on an earlier start would come back. */
    const refused = new Set(fresh.rules.filter((r) => !safe.includes(r)));
    // a twin is made only from a rule that passed the own-folder check, so a refused rule never gets one
    const deny = finalDeny(kept, withNativeTwins(safe, plat), refused, plat);
    // an earlier rule (the guide's, or a person's own) removed because it equals a refused one is said, never silent
    const written = new Set(deny);
    for (const r of new Set(kept)) if (!written.has(r)) process.stderr.write(`#4752: an earlier rule that would take in the guide's own folder was removed: ${r}\n`);
    const next = { ...cur, permissions: { ...perms, deny } };
    /* Sandboxed Bash (Ice Cream Kitty's review): the deny rules above bind Claude Code's own tools, and
       a shell command such as `node -e readFileSync('.env')` or `grep -r` is a subprocess they do not
       reach. The sandbox applies the same deny paths to EVERY subprocess at the operating system.
       Measured with real runs on this Mac: node read a denied file with EPERM and grep found nothing,
       where the unsandboxed control printed both. allowLocalBinding lets the shell reach the board on
       localhost, which the `kosmos` command needs (measured: without it curl to 127.0.0.1 fails); the
       guide's `kosmos reply` then reaches the board on its agent token, since the sandbox also keeps
       it from reading the board token (install/kosmos presents the agent token for that reason).
       macOS only: that is where it is measured, and where Claude Code's sandbox is Seatbelt. */
    if ((deps.platform || process.platform) === 'darwin') {
      const sb = cur.sandbox && typeof cur.sandbox === 'object' && !Array.isArray(cur.sandbox) ? cur.sandbox : {};
      const net = sb.network && typeof sb.network === 'object' && !Array.isArray(sb.network) ? sb.network : {};
      /* allowUnsandboxedCommands false: without it a refused command can simply be re-run with
         dangerouslyDisableSandbox, and every Kosmos agent runs with --dangerously-skip-permissions, so the
         retry is approved and the file is read. Measured: the retry printed the canary; with this set it
         did not (round 1 of this branch's review). */
      next.sandbox = { ...sb, enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false, network: { ...net, allowLocalBinding: true } };
    }
    saveSettingsFile(file, JSON.stringify(next, null, 2) + '\n');
    return { ok: true };
  } catch (err) {
    return { ok: false, because: String((err && err.message) || err) };
  }
}

/* #5434 slice 11: the one save for the guard's Claude Code settings files (the guide's .claude/settings.json, a
   token-only agent's .claude/settings.json and settings.local.json; the agent's folder can be the person's own).
   Through securewrite.writeSecret, as engine/groksettings.js's (slice 3): the temp is flushed before the rename and
   the folder after it (POSIX only), so a crash cannot leave the guard's settings at full length but zero-filled
   (#5431), which Claude Code would fail to parse, starting the agent with no sandbox at all. The mode: a new file, or
   one that is a link, takes the umask default (null, umaskDefault), as every save did before. An existing regular
   file keeps its mode LESS group and other write and the special bits (`& 0o755`): a guard someone made 0600 stays
   0600, and a guard left 0666 is narrowed, never kept writable by other accounts that could turn its sandbox off
   (review 1). lstat, not stat: a link's target's mode is not the guard's to inherit.
   atomicOnly: a failed save leaves the file as it was, and no temp. The temp is unique and created `wx` (the old
   `.<pid>.new` was shared by two saves in one process and followed a link planted there). ownTempsOnly: only this
   file's own dead temps are reaped (the one new delete path in that folder); old `.<pid>.new` leftovers are not.
   Throws, as the old writes did; each caller answers as before. */
function saveSettingsFile(file, text) {
  let mode = null;
  try { const st = fs.lstatSync(file); mode = st.isFile() ? (st.mode & 0o755) : null; } catch { mode = null; }
  require('./securewrite').writeSecret(file, text, mode, { atomicOnly: true, ownTempsOnly: true, umaskDefault: true });
}

/*
 * #4491: every board.token root a token-only agent could read -- this store, plus the pre-#2439 legacy
 * roots and the default world's base, each of which carries its own board.token that is a valid token
 * for that board. Derived the way the guide does, but DEFENSIVELY: worlds resolution can throw, and a
 * throw here never throws out of this function. Review 22: it is NAMED in `missed`, and the token-only
 * guard then refuses (create then refuses that token-only agent) instead of reporting a guard with a
 * store's token left out; undo's set passes no `missed` and keeps the roots it found. Every named world that exists now is listed here, and
 * tokenOnlySettingsRules also writes the worlds-folder glob for a world made later.
 */
function tokenOnlyTokenRoots(dataRoot, home, deps = {}, missed = null) {
  const roots = [dataRoot];
  const add = (r) => { if (r && typeof r === 'string' && !roots.includes(r)) roots.push(r); };
  /* Review 22: a lookup that throws is NAMED in `missed` (when the caller passes it), so the token-only guard can
     refuse rather than report guarded with a store left out. The undo set (boardCredentialPaths) passes none. */
  const miss = (what) => { if (Array.isArray(missed)) missed.push(what); };
  try { const lr = deps.legacyRoots !== undefined ? deps.legacyRoots : guideLegacyRoots(home); if (Array.isArray(lr)) lr.forEach(add); } catch { miss('the older Kosmos stores'); }
  let base = null;
  try {
    base = deps.worldsBase !== undefined ? deps.worldsBase : guideWorldsBase();
    if (base && base !== dataRoot) add(base);   // the default world's base, when this agent is in a named world
  } catch { miss('the default world'); }
  // #4491 review: EVERY named world's store too, since the board accepts any world's token. Concrete paths
  // for the worlds that exist now; the
  // board-start refresh rewrites the guard, so a world made later is covered from the agent's next start.
  try {
    if (base) {
      const worlds = deps.worlds || require('./worlds');
      // Review 24: hidden worlds too (hiding is not revoking: the board keeps their tokens valid), and a miss names the id.
      const all = typeof worlds.readRegistry === 'function' ? worlds.readRegistry(base).worlds : worlds.listWorlds(base);
      for (const w of all) { try { add(worlds.worldStoreRoot(base, w)); } catch { miss('world ' + ((w && w.id) || '?')); } }
    }
  } catch { miss('the list of worlds'); }
  return roots;
}

/* #4491 (post-rebase review): what the token-only guard protects, plus the sender tokens, for a board-side copier or
   restorer (engine/undo.js) that must refuse it. files: board.token in every root and its temp copies there, the
   token-only list, the worlds registry and its temp and lock names that exist now, the account config homes'
   settings files. dirs: the sender tokens folder in every root (not read-denied by the guard, but another agent's
   token is never undo material), and each TOKEN-ONLY agent's own .claude folder (the guard write-denies that whole
   folder for those agents only; an ordinary agent's .claude stays ordinary). home, regDir and regBase let a caller
   also catch a temp, lock or account-home settings file made later, by name and place, as the guard's globs do.
   Throws when the token-only list exists but cannot be read: the caller must then say it could not check. */
function boardCredentialPaths(deps = {}) {
  const home = deps.home || kosmosHome();
  const dataRoot = deps.dataRoot || store.ROOT;
  const tokenFile = require('./boardauth').TOKEN_FILE;
  const sendertoken = require('./sendertoken');
  const roots = tokenOnlyTokenRoots(dataRoot, home, deps);
  const listFile = sendertoken.tokenOnlyFile();
  const files = [...roots.map((r) => path.join(r, tokenFile)), listFile, ...roots.map((r) => path.join(r, 'undo.json'))];   // undo's switch (review 19)
  const dotNamed = (dir, prefix) => { try { return fs.readdirSync(dir).filter((n) => n.startsWith(prefix)).map((n) => path.join(dir, n)); } catch { return []; } };
  for (const r of roots) files.push(...dotNamed(r, '.' + tokenFile + '.'));
  let regDir = null;
  let regBase = null;
  try {
    const base = deps.worldsBase !== undefined ? deps.worldsBase : guideWorldsBase();
    if (base) {
      const reg = (deps.worlds || require('./worlds')).registryPath(base);
      regDir = path.dirname(reg);
      regBase = path.basename(reg);
      files.push(reg, ...dotNamed(regDir, '.' + regBase + '.'));
    }
  } catch { /* the files above */ }
  for (const h of accountConfigHomes(home)) files.push(path.join(h, 'settings.json'), path.join(h, 'settings.local.json'));
  const dirs = [sendertoken.DIR, ...roots.map((r) => path.join(r, 'sendertokens'))];
  // The undo stores (the guard read- and write-denies them): a record must never move or replace undo's own files. By
  // place only: they hold no credential to match by identity, and undo-saved grows with every undo (review 8).
  const placeOnly = roots.flatMap((r) => [path.join(r, 'undo'), path.join(r, 'undo-saved')]);
  let raw = null;
  try { raw = fs.readFileSync(listFile, 'utf8'); } catch (err) { if (!err || err.code !== 'ENOENT') throw new Error('the token-only list could not be read'); }
  if (raw !== null) {
    const j = JSON.parse(raw);
    if (!j || !Array.isArray(j.agents)) throw new Error('the token-only list is not readable');
    const create = require('./create');
    for (const name of j.agents) { if (typeof name === 'string' && name) { try { dirs.push(path.join(create.workerDir(name), '.claude')); } catch { /* no folder */ } } }
  }
  return { files: [...new Set(files)], dirs: [...new Set(dirs)], placeOnly: [...new Set(placeOnly)], home, regDir, regBase };
}

/* #4491: ~/.claude plus every EXISTING ~/.claude-<label> (a CLAUDE_CONFIG_DIR account home). Enumerated
   the way guideDenyRulesFor enumerates store entries, so an agent's real account home gets concrete
   denies rather than only the glob. A readdir failure degrades to ~/.claude plus the glob. */
function accountConfigHomes(home) {
  const out = [path.join(home, '.claude')];
  try {
    for (const d of fs.readdirSync(home, { withFileTypes: true })) {
      if (/^\.claude-/.test(d.name) && (d.isDirectory() || d.isSymbolicLink())) out.push(path.join(home, d.name));
    }
  } catch { /* home unreadable: the permission-layer glob below still covers it */ }
  return out;
}

/* #5774 route 5: the config homes OTHER Kosmos agents run with (a job's CLAUDE_CONFIG_DIR), from each job file named
   after an agent in the agents' folder. Read from the files (create.readJobVerdict), never by asking launchd: the guard runs at
   every refresh. Claude agents only (another runner's account folder is not a Claude config home). (The guard does not
   run on Windows, so no Task Scheduler read happens here; review 11 corrected a note that said it did.) */
function agentJobConfigDirs(workersRoot, platform) {   // platform: the guard's (tests drive the Linux reader)
  const out = [];
  let names = [];
  // Review 1: an agents' folder that cannot be read is named by the caller (never a silent loss).
  // Review 4: a linked agent folder too (a dirent of a link is not a directory).
  // Review 12: sorted, so the 50-home cap picks the same homes at every refresh.
  try { names = fs.readdirSync(workersRoot, { withFileTypes: true }).filter((d) => d.isDirectory() || (d.isSymbolicLink() && (() => { try { return fs.statSync(path.join(workersRoot, d.name)).isDirectory(); } catch { return false; } })())).map((d) => d.name).sort(); } catch (e) { if (e && e.code === 'ENOENT') return out; out.unreadable = (e && e.code) || String(e); return out; }
  for (const name of names) {
    /* Review 10: readJobVerdict tells a job that is absent (fine) from one that could not be read (an unreadable unit, a
       failed task read): the latter is named, never a silent loss of that agent's config home. */
    let v = null;
    try { v = create.readJobVerdict(name, undefined, platform); } catch (e) { v = { job: null, because: (e && e.message) || String(e) }; }
    const job = v && v.job;
    // Review 11: a MASKED unit (Linux, #5445) is the person's on purpose: it cannot start, so it is no job, not a failure.
    /* Reviews 18 and 19: a job file that is there but does not parse as a job (an old or hand-edited layout; on macOS the
       reader says only job-or-null, on Linux it says why) is read for its config home directly, by the reader's own
       pattern: covered, not named, so one odd file does not stop every creation. One without the key carries no config
       home of its own. Only a file that cannot be read at all is named. */
    if (!job && v && !v.absent && !v.masked && !v.win32) {
      const linux = (platform || process.platform) === 'linux';
      let text = null;
      if (!linux) create.refuseRealLaunchReadUnderTest(create.plistPath(name));   // kosmos#10167
      try { text = fs.readFileSync(linux ? require('./linuxjob').unitPath(name) : create.plistPath(name), 'utf8'); } catch (e) {
        if (!(e && e.code === 'ENOENT') || v.because) (out.failed = out.failed || []).push(`${name} (${v.because || `its job file is there but could not be read: ${(e && e.code) || e}`})`);
      }
      if (text !== null) {
        const m = linux ? /^Environment="?CLAUDE_CONFIG_DIR=([^"\n]*)"?$/m.exec(text) : /<key>CLAUDE_CONFIG_DIR<\/key>\s*<string>([\s\S]*?)<\/string>/.exec(text);
        // Review 19: the plist's XML escapes decoded, as the reader does (&amp; last).
        // Review 21: no runner filter here, as the parsed path has: only CLAUDE_CONFIG_DIR is read, which only a Claude job
        // carries (codex, gemini and grok jobs carry their own keys). Widen the key and this must filter by runner.
        if (m) out.push(linux ? m[1] : m[1].split('&lt;').join('<').split('&gt;').join('>').split('&apos;').join("'").split('&quot;').join('"').split('&amp;').join('&'));
      }
    }
    if (job && job.configDir && (job.runner || 'claude') === 'claude') out.push(job.configDir);
  }
  return out;
}
/* #4491 reviews 14 and 15: true when a rule's PATH has a character the rule syntax reads as a pattern (the guide's #4752
   RULE_SYNTAX). The separator is made '/' first, as the guide does, so a Windows path's backslashes are not read as
   pattern characters (review 15: without that every Windows rule was dropped); the globs this file adds itself are
   taken out before testing (a trailing /** or .*, a single-star segment, .claude-*, and .zcompdump with a star). */
function ruleHasPatternChar(rule, sep = path.sep) {
  const ownGlobs = String(rule).replace(/\/\*\*\)$/, ')').replace(/\.\*\)$/, ')').replace(/\/\*\//g, '/').replace(/\.claude-\*/g, '.claude-x')
    .replace(/\/\.zcompdump\*\)$/, '/.zcompdump)');   // #5774 part 2: zsh's completion dump, any host suffix
  const inner = ownGlobs.replace(/^\w+\(/, '').replace(/\)$/, '').split(sep).join('/');
  return RULE_SYNTAX.test(inner.replace(/\*\*$/, '').replace(/\/\*$/, ''));
}

/* #5516: the guard denies the agent's file tools (Edit) and shell (denyWrite) any write to what the agent's next start
   runs or reads as instructions. Review 16 settled HOW WIDELY: a folder whose contents run by name is denied whole (the
   PATH folders, and the folders of what the supervisor starts by absolute path: this install's engine and bin, the
   installed supervisor's folder, node's, claude's and tmux's folders, the browser tool's tree); the launchd jobs
   folder and the launch-secrets folder likewise. A program's own FILE, where its link chain ends, is denied by name
   (not its folder, which can be a project or a package tree), and so are the --settings file and tmux's config files;
   each LINK TO A FILE on the way is named to the file tools. Sources: the pane PATH the supervisor passes
   (KOSMOS_GUARD_PANE_PATH), this process's own PATH, the plist's fixed folders, and KOSMOS_GUARD_RUN_DIRS and
   KOSMOS_GUARD_CONFIG_DIRS from the supervisor.
   Every path is followed one name at a time (review 9), so a link anywhere along it is seen; a link to a FOLDER on
   the way gets no rule (scanLaunch says why).
   NOT covered (the plan records why): code a covered program loads from beside it, interpreters and callees named
   inside scripts, what shell startup adds to PATH, a link held in an ancestor of the agent folder (such as /var in /),
   replacing an ancestor of a covered folder, and, as a later part of #5516: programs named in Claude's own config
   files other than those part 2 denies (see tokenOnlySettingsRules for what part 2 covers; the scripts a hook, the status
   line or a server's command points at are #5774's, engine/startcommands.js), the code in shell startup files, and what a file the start
   reads can pull in or run in turn (tmux includes, run-shell and plugins; config other started programs read, such as
   git's). Program files are named to the file tools only (review 23: the sandbox profile has a size limit). Both layers match by
   PATH, so a hard link to a user-owned program made under another name is not covered either (as #4491 says of the
   token), nor is a soft link the agent makes itself in its own folder or in temp and then uses with the file tools
   (the file-tool layer rests on Claude Code resolving links before it matches; the sandbox layer matches resolved
   paths); and a rule is written in the disk's own letter case. A program repointed by an update between starts is
   covered at the next start, except claude's, tmux's and node's own folders, which are denied whole.
   Returned in `unsafe` (the guard then says it is not whole): an empty or relative pane entry; a folder that is the
   agent's own, inside it or above it; a program or link folder that resolves there; a folder that could not be listed;
   a folder past the scan cap; a link chain too long or unreadable; a launch input whose place could not be worked
   out; a folder whose contents run that is or holds a shared one; a link to a folder held in a temp folder (where the
   agent's shell can write); and, later, a rule the permission syntax cannot carry. */
const LAUNCH_PATH_FIXED = ['/opt/homebrew/bin', '/usr/local/bin'];
// Review 5: the folder the installed supervisor runs from (create.supervisorPath(), what launchd and the pane start), which
// also holds the engine pointer and the bridges. Not this source tree's bin, which nothing runs in an install.
function installedSupervisorDir() { try { return path.dirname(create.supervisorPath()); } catch { return null; } }
// Review 7: every claude pane starts with --mcp-config naming the browser tool's tree (its script, config and browser).
function browserToolDir() { try { return require('./agentbrowser').homeDir(); } catch { return null; } }
function permissionSettingsFile() { try { return require('./agentpermission').settingsPath(); } catch { return null; } }
// kosmos#10565: the folder of each claude agent's own --settings file (a copy of the permission file with its chat plugin
// on or off), read at every start like the launchd jobs, so covered whole.
function chatSettingsDir() { try { return require('./agentchat').chatDir(); } catch { return null; } }
// kosmos#10590: the chat plugin's folder of every bot's state (each agent's discord-<name>/.env and access.json, and
// the shared default), read by the next launch. Covered whole, not the agent's own only: the attack is on another's.
function chatBotsDir(home) { try { return require('./agentchat').channelsDir(home); } catch { return null; } }
const LINK_SCAN_MAX = 4000;
const LINK_HOPS_MAX = 40;
// Review 8: the folders of the claude and tmux programs the supervisor starts by absolute path (from the plist), which
// it passes here, so they are covered whether or not they are on the PATH.
function supervisorRunDirs() {
  const v = process.env.KOSMOS_GUARD_RUN_DIRS;
  // Only absolute folders: a bare program name's dirname is "." (review 13).
  return typeof v === 'string' && v ? v.split(path.delimiter) : [];
}
// Review 19: the programs themselves the supervisor starts by absolute path (claude, tmux, node).
function supervisorRunProgs() {
  const v = process.env.KOSMOS_GUARD_RUN_PROGS;
  return typeof v === 'string' && v ? v.split(path.delimiter) : [];
}
// Review 13: folders the supervisor reads instructions from at the next start (the launch-secrets folder).
function supervisorConfigDirs() {
  const v = process.env.KOSMOS_GUARD_CONFIG_DIRS;
  return typeof v === 'string' && v ? v.split(path.delimiter) : [];
}
function launchPathDirs(agentDir, deps = {}) {
  /* Review 12: not on Windows yet. A standard Windows PATH has folders whose names the rules read as patterns and a
     system folder past the scan cap, so the guard would never be whole there and every token-only agent would be
     refused. Windows coverage is measured and built in the Windows lane (#5516 later part).
     #5664 step A: the rest of the guard is now written on Windows, so this part is NAMED as not covered (the guard then
     says it is not whole) rather than returning nothing, which would read as covered. */
  if ((deps.platform || process.platform) === 'win32') return { dirs: [], aliases: [], files: [], linkNames: [], unsafe: [WIN_LAUNCH_SENTENCE] };
  const pane = deps.panePath !== undefined ? deps.panePath : process.env.KOSMOS_GUARD_PANE_PATH;
  const ownPath = deps.ownPath !== undefined ? deps.ownPath : process.env.PATH;
  const max = deps.linkScanMax || LINK_SCAN_MAX;
  const own = realOrLeaf(agentDir);
  const fixed = Array.isArray(deps.launchFixed) ? deps.launchFixed : LAUNCH_PATH_FIXED;
  // Review 9: a launch input whose place could not be worked out is said (the guard is then not whole), never dropped.
  const missed = [];
  /* kosmos#10781: Kosmos's held Claude Code folder decides what every Claude agent's next start runs (its switch, its
     version pointer and the programs), so it is denied whole here too, not only when the supervisor names it. */
  const heldClaudeDir = () => { try { return require('./heldclaude').root(); } catch { return null; } };
  const look = Object.assign({ installedSupervisorDir, browserToolDir, permissionSettingsFile, chatSettingsDir, chatBotsDir, heldClaudeDir }, deps.launchLookups);   // a test seam
  /* The supervisor's lists: a bare program name's "." (or an empty piece) is skipped; any other piece that is not a full
     path (a folder name with a ":" split in two, review 19) is said, so the guard is not whole rather than wrong. */
  const fromSupervisor = (list, what) => list.filter((d) => {
    if (path.isAbsolute(d)) return true;
    if (d !== '.' && d !== '') missed.push(`(${what}: "${d}" is not a full path)`);
    return false;
  });
  const need = (what, v) => { if (!v) missed.push(`(${what}: its place could not be worked out)`); return v; };
  const ownProgs = deps.ownProgramDirs || [__dirname, path.join(__dirname, '..', 'bin'), need('the installed supervisor', look.installedSupervisorDir()), path.dirname(process.execPath), need('the browser tool', look.browserToolDir()), ...fromSupervisor(supervisorRunDirs(), 'a folder the supervisor starts from')].filter(Boolean);
  /* Review 11: what the next start reads as instructions, beside what it runs: tmux's config (read when the supervisor
     starts a new tmux server) and the launchd jobs folder (each agent's job names the supervisor, claude and tmux). */
  const home = deps.home || kosmosHome();
  // Both tmux spellings: the board's XDG_CONFIG_HOME need not be the one the tmux server sees (review 12).
  const tmuxConf = [...new Set([path.join(home, '.tmux.conf'), path.join(home, '.config', 'tmux', 'tmux.conf'), ...(process.env.XDG_CONFIG_HOME ? [path.join(process.env.XDG_CONFIG_HOME, 'tmux', 'tmux.conf')] : [])])];
  const fileList = deps.launchFiles || [need('the permission settings file', look.permissionSettingsFile()), ...tmuxConf].filter(Boolean);
  const configDirs = deps.launchConfigDirs || [...((deps.platform || process.platform) === 'darwin' ? [path.join(home, 'Library', 'LaunchAgents')] : []), need('the agent chat settings folder', look.chatSettingsDir()), need('the chat bots folder', look.chatBotsDir(home)), need('the held Claude Code folder', look.heldClaudeDir()), ...fromSupervisor(supervisorConfigDirs(), 'a folder the supervisor reads')].filter(Boolean);
  /* Review 13: folders too widely used to deny whole (the temp roots, the home folder and its everyday folders, the
     Kosmos data root). A program or link that leads straight into one makes the guard NOT whole, said, instead of
     silently denying the agent its temp folder or Downloads. Only these exact folders, not what is inside them. */
  // The temp roots are also where the agent's sandboxed shell can write, which matters for a link on the way (review 16).
  const temps = deps.launchTemps || [require('os').tmpdir(), ...TEMP_ROOTS];
  const shared = deps.launchShared || [...temps, home,
    ...['Desktop', 'Documents', 'Downloads'].map((d) => path.join(home, d)), deps.dataRoot || store.ROOT];
  const plat = deps.platform || process.platform;
  /* Review 2 and 8: refreshTokenOnlyGuards passes one Map for its whole pass. The SCAN (which folders, and the program
     each name resolves into) is the same for every agent, so it is cached without the agent folder and done once per
     pass; only the agent-folder check below runs per agent. */
  const cache = deps.launchCache instanceof Map ? deps.launchCache : null;
  const runProgs = deps.launchRunProgs || fromSupervisor(supervisorRunProgs(), 'a program the supervisor starts');
  const key = JSON.stringify([pane, ownPath, max, fixed, ownProgs, fileList, configDirs, shared, temps, runProgs]);
  let scan = cache ? cache.get(key) : undefined;
  if (!scan) { scan = scanLaunch({ pane, ownPath, max, fixed, ownProgs, fileList, configDirs, shared, temps, runProgs }); if (cache) cache.set(key, scan); }
  // A folder that is the agent's own, inside it, or ABOVE it (review 2: denying an ancestor would deny the agent's own
  // folder) cannot be covered. Review 7: compared without case on macOS and Windows, whose disks usually ignore it (a
  // not-yet entry keeps the case it was typed in); that only ever reports more as uncoverable.
  const fold = plat === 'darwin' || plat === 'win32' ? (x) => x.toLowerCase() : (x) => x;
  const ownF = fold(own);
  const rel = (r, o) => r === o || r.startsWith(o + path.sep) || o.startsWith(r === path.sep ? r : r + path.sep);
  const uncoverable = (real) => rel(fold(real), ownF);
  // A written spelling is compared with the agent folder as written too (/var against /private/var, review 11).
  const ownW = fold(path.resolve(agentDir));
  const aliasBad = (w) => rel(fold(w), ownF) || rel(fold(w), ownW);
  const inOwn = (r) => r === ownF || r.startsWith(ownF + path.sep);
  const dirs = [];
  const aliases = [];
  const linkNames = [];
  const patAliases = [];
  const unsafe = [...missed, ...scan.unsafe];
  for (const c of scan.cands) {
    if (c.kind === 'middle') {
      /* A link to a folder on the way: no rule (scanLaunch says why). Held inside the agent folder the agent can repoint
         it (review 9): not whole. Held in a temp folder, the sandboxed shell can: said. Held anywhere else, neither the
         file tools nor the shell can replace it. */
      const r = fold(c.real);
      if (inOwn(r)) unsafe.push(`${c.shown} (a link on its way is held in the agent's own folder)`);
      else if (c.inTemp && !rel(r, ownF)) unsafe.push(`${c.shown} (a link on its way is held in ${c.real}, a temp folder the agent's shell can write)`);
      continue;
    }
    if (c.kind === 'link') {
      // A link to a file, by its own name, to the file tools. In the agent folder it is the agent's: not whole. In a
      // temp folder the agent's shell could replace it (review 17): said, and still named.
      if (inOwn(fold(c.link))) { unsafe.push(c.shown); continue; }
      if (c.inTemp && !rel(fold(path.dirname(c.link)), ownF)) unsafe.push(`${c.shown} (a link on its way, ${c.link}, is in a temp folder the agent's shell can write)`);
      if (!linkNames.includes(c.link)) linkNames.push(c.link);
      continue;
    }
    if (c.kind === 'alias') {
      // A second spelling of a file or file link, to the file tools; never one in or above the agent folder.
      if (aliasBad(c.link)) continue;
      // Review 21: a name the rules cannot carry: its folder, by this spelling, as the file itself falls back to.
      const ad = path.dirname(c.link);
      // Decided after the files below: only when the real file's folder was denied whole (never a shared one).
      if (RULE_SYNTAX.test(path.basename(c.link))) { if (!RULE_SYNTAX.test(ad) && !aliasBad(ad)) patAliases.push(ad); continue; }
      if (!linkNames.includes(c.link)) linkNames.push(c.link);
      continue;
    }
    if (uncoverable(c.real)) { unsafe.push(c.shown); continue; }
    if (!dirs.includes(c.real)) dirs.push(c.real);
    // Review 11: an alias is checked like the folder (dropping one is safe: the real path is covered).
    if (c.written && c.written !== c.real && !aliasBad(c.written) && !aliases.includes(c.written)) aliases.push(c.written);
  }
  const files = [];
  for (const f of scan.files) {
    const r = fold(f.real);
    if (r === ownF || r.startsWith(ownF + path.sep)) { unsafe.push(f.shown); continue; }   // a file in the agent's own folder
    /* Review 21: a file whose own NAME has a character the rules read as a pattern (Homebrew's coreutils ships "g[")
       cannot be named in a file-tool rule. Its folder is denied whole instead, when that folder can be named and is not
       shared, above or the agent's own; otherwise the file stays (the shell layer keeps it; the file-tool rule is
       dropped and said). */
    const d = path.dirname(f.real);
    if (RULE_SYNTAX.test(path.basename(f.real)) && !RULE_SYNTAX.test(d) && !f.folderShared && !uncoverable(d)) {
      if (!dirs.includes(d)) dirs.push(d);
      continue;
    }
    /* Review 23 (MEASURED): a program's own file goes to the file tools only. The sandbox refuses a profile past 64 KB of
       data (5,000 file paths failed every command; 500 added about 40 ms to each), deny lists only grow with upgrades,
       and the sandboxed shell cannot write outside the agent folder and the temp folders anyway. A program file in a
       temp folder is therefore said. The files the start reads (few, fixed) keep both layers. */
    if (f.prog) {
      if (f.inTemp && !rel(fold(d), ownF)) unsafe.push(`${f.shown} (it ends in ${f.real}, in a temp folder the agent's shell can write)`);
      if (!linkNames.includes(f.real)) linkNames.push(f.real);
      continue;
    }
    if (!files.includes(f.real)) files.push(f.real);
  }
  for (const ad of patAliases) if (dirs.includes(realOrLeaf(ad)) && ad !== realOrLeaf(ad) && !aliases.includes(ad)) aliases.push(ad);
  // Review 10: one uncoverable folder can name every program in it; the reason is kept readable.
  const said = [...new Set(unsafe)];
  const UNSAFE_SHOWN = 40;
  if (said.length > UNSAFE_SHOWN) said.splice(UNSAFE_SHOWN, said.length - UNSAFE_SHOWN, `(and ${said.length - UNSAFE_SHOWN} more)`);
  return { dirs, aliases, files, linkNames, unsafe: said, paneKnown: typeof pane === 'string' && pane.split(path.delimiter).some((d) => path.isAbsolute(d)) };   // review 8: an empty PATH is not a launch's inputs
}
/* The agent-independent half of launchPathDirs: every candidate folder in order, as { real, shown, written }, and what
   cannot be covered whatever the agent (an empty or relative pane entry, an unlistable folder, the scan cap). */
function scanLaunch({ pane, ownPath, max, fixed, ownProgs, fileList, configDirs, shared, temps, runProgs = [] }) {
  const cands = [];
  const files = [];
  const unsafe = [];
  /* Review 9: a path is resolved one name at a time, so a link ANYWHERE along it (not only at its end) is seen: the
     folder holding that link decides where the path leads, so it is covered too (or, if it is the agent's own, the
     guard says it cannot cover it). `holders` keeps, for each path, the folders holding the links passed through.
     Review 8: memoized per path, so a folder scanned once is not walked again for each program in it. */
  const walked = new Map();
  const lst = new Map();
  const lstatOf = (q) => { if (!lst.has(q)) { let st = null; try { st = fs.lstatSync(q); } catch { /* not there */ } lst.set(q, st); } return lst.get(q); };
  /* Review 10: names are taken as written, never folded first. The system follows a link and THEN applies a later
     "..", to the link's target, so ".." here steps up from the folder already reached, and a link target is joined
     as text (path.resolve would fold "lnk/.." away before the link was followed). */
  const under = (base, t) => (path.isAbsolute(t) ? t : (base.endsWith(path.sep) ? base + t : base + path.sep + t));
  const walk = (q, depth) => {
    const abs = path.isAbsolute(q) ? q : path.resolve(q);
    if (walked.has(abs)) return walked.get(abs);
    let cur = path.parse(abs).root;
    const holders = [];
    let bad = null;
    for (const part of abs.slice(cur.length).split(path.sep).filter(Boolean)) {
      if (part === '.') continue;
      if (part === '..') { cur = path.dirname(cur); continue; }
      const nxt = path.join(cur, part);
      const st = lstatOf(nxt);
      if (st && st.isSymbolicLink()) {
        if (depth >= LINK_HOPS_MAX) { bad = 'a link chain too long to follow'; cur = nxt; continue; }
        // Review 15: each link on the way, by its own name as well as the folder holding it.
        { const d = realOrLeaf(cur); holders.push({ dir: d, link: path.join(d, part) }); }
        let t;
        try { t = fs.readlinkSync(nxt); } catch { bad = 'a link that could not be read'; cur = nxt; continue; }
        const w = walk(under(cur, t), depth + 1);
        holders.push(...w.holders);
        if (w.bad) bad = w.bad;
        cur = w.real;
      } else cur = nxt;
    }
    // Review 11: the disk's own spelling (letter case) once links are followed, as the sandbox matches it.
    const out = { real: realOrLeaf(cur), holders, bad };
    walked.set(abs, out);
    return out;
  };
  /* Review 16: WHAT is denied, and how widely.
     - A FOLDER whose contents run by name (a PATH folder, the folder of a program the supervisor starts by path, the
       launchd jobs folder): denied whole, in both layers.
     - A program's own FILE, where its link chain ends (or the exact name a dangling link points at): denied by name, in
       both layers. Not its folder: that can be a project the agent works in, or a package tree.
     - A LINK TO A FILE on that chain: denied by its own name, to the file tools only. Writing through the link writes
       the file it leads to, and how a rule on the link's own path is matched by the sandbox is not measured.
     - A LINK TO A FOLDER on the way (a "middle" link): no rule. A rule naming it would cover the whole folder it leads
       to (the rules read paths as gitignore does), the file tools cannot replace a link, and the sandboxed shell
       writes only in the agent folder and the temp folders. So a middle link held INSIDE the agent folder makes the
       guard not whole (review 9), and one held in a temp folder is said; elsewhere nothing is needed. */
  const middle = (w, shown) => { for (const h of w.holders) cands.push({ kind: 'middle', real: h.dir, link: h.link, shown }); };
  const push = (q, shown, written, noScan) => {
    const w = walk(q, 0);
    if (w.bad) unsafe.push(`${shown} (${w.bad})`);
    cands.push({ kind: 'dir', real: w.real, shown, written, noScan });
    middle(w, shown);
    return w.real;
  };
  const realDir = (d) => walk(d, 0).real;
  // The folder a name sits in, as the system reaches it, with its middle links checked.
  const folderOf = (q, shown) => {
    const w = walk(path.dirname(q), 0);
    if (w.bad) unsafe.push(`${shown} (${w.bad})`);
    middle(w, shown);
    return w.real;
  };
  /* Follow one name to where its chain ends: each file link by its own name, the final file by its name. `inCovered`:
     the name sits in a folder already denied whole, so it needs no rule of its own. */
  /* Review 17: a file or file link reached THROUGH a folder link has a second spelling (the one written through the
     link). It is named too, to the file tools only, as folders are (review 5), so the spellings that already exist do
     not depend on how Claude Code matches a linked path. A NEW spelling the agent makes itself (a soft link in its own
     folder or in temp) still does: the #4491 residual this card carries, recorded in the plan. Only a spelling with no
     . or .. names (path.resolve would fold them by text). */
  const alias = (p, real, shown) => {
    if (p === real || p.split(path.sep).some((x) => x === '.' || x === '..')) return;
    cands.push({ kind: 'alias', link: p, shown });
  };
  const follow = (p0, shown, inCovered, prog) => {
    let p = p0;
    for (let hop = 0; ; hop++) {
      const covered = hop === 0 && inCovered;
      let st;
      try { st = fs.lstatSync(p); } catch {   // dangling (review 13): what is later made at that exact name runs
        const at = folderOf(p, shown);
        if (!wholeDirs.has(at)) { files.push({ real: path.join(at, path.basename(p)), shown, prog }); alias(p, path.join(at, path.basename(p)), shown); }
        return;
      }
      if (st.isDirectory()) return;   // a folder, not a program (its own name is not run)
      const at = covered ? null : folderOf(p, shown);
      const named = at !== null && !wholeDirs.has(at);
      if (!st.isSymbolicLink()) { if (named) { files.push({ real: path.join(at, path.basename(p)), shown, prog }); alias(p, path.join(at, path.basename(p)), shown); } return; }
      /* Review 19: a link that leads to a FOLDER is never named, wherever it sits on the chain: a rule on its name would
         cover everything under it (a link to /tmp would deny the whole temp folder). It is a middle link: no rule, and
         said only where the agent can replace it. */
      let toFolder = false;
      try { toFolder = fs.statSync(p).isDirectory(); } catch { /* dangling or unreadable: followed below */ }
      if (toFolder) { if (at !== null) cands.push({ kind: 'middle', real: at, link: path.join(at, path.basename(p)), shown }); return; }
      if (named) { cands.push({ kind: 'link', link: path.join(at, path.basename(p)), shown }); alias(p, path.join(at, path.basename(p)), shown); }
      if (hop >= LINK_HOPS_MAX) { unsafe.push(`${shown} (a link chain too long to follow)`); return; }
      let t;
      try { t = fs.readlinkSync(p); } catch { unsafe.push(`${shown} (a link that could not be read)`); return; }
      p = under(realDir(path.dirname(p)), t);   // as text: a ".." in it applies after the link (review 10)
    }
  };
  // Review 5: each covered folder's spelling as written (a link, /var for /private/var), so the file-tool rules can name
  // both and do not depend on how Claude Code matches a linked path. The sandbox layer gets the resolved one.
  const add = (e, strict) => {
    if (!e || !path.isAbsolute(e)) { if (strict) unsafe.push(e === '' ? '(an empty entry)' : e); return; }
    // The written spelling is an alias only when it has no . or .. names (path.resolve would fold them by text).
    push(e, e, e.split(path.sep).some((x) => x === '.' || x === '..') ? undefined : path.resolve(e));
  };
  for (const e of fixed) add(e, true);
  /* Review 3 (W3b): what the supervisor starts by ABSOLUTE path from folders that may be off the pane PATH: the engine
     scripts and the supervisor itself (this install's engine and bin, and the installed supervisor's folder), node (this
     process's own binary), the browser tool's tree, and claude's and tmux's folders (review 8, passed by the
     supervisor). The guard runs from the same install, so most of these are its own folders. */
  for (const e of ownProgs) add(e, true);
  // The pane's PATH is held strictly. This process's own (review 2) skips empty and relative entries quietly; an absolute
  // one that cannot be covered is still reported.
  if (typeof pane === 'string') for (const e of pane.split(path.delimiter)) add(e, true);
  if (typeof ownPath === 'string') for (const e of ownPath.split(path.delimiter)) add(e, false);
  // Review 11: folders whose files the next start READS as instructions (the launchd jobs): covered, never scanned.
  for (const d of configDirs) push(d, d, undefined, true);
  // Each program in a scanned folder, followed to where it ends (review 7, 16). A name in a folder already denied whole
  // needs no rule of its own.
  const wholeDirs = new Set(cands.filter((c) => c.kind === 'dir').map((c) => c.real));
  const scanned = new Set();
  for (const { kind, real: d, noScan } of [...cands]) {
    if (kind !== 'dir' || noScan || scanned.has(d)) continue;
    scanned.add(d);
    let names = [];
    try { names = fs.readdirSync(d); } catch (e) {
      // Review 7: a folder that is missing has nothing to run; one that cannot be listed still runs its programs by name.
      // (A file named on PATH, ENOTDIR, runs nothing either.)
      if (!(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'))) unsafe.push(`${d} (could not be listed: ${(e && e.code) || e})`);
      continue;
    }
    if (names.length > max) { unsafe.push(`${d} (more than ${max} entries; the rest were not checked, and which ones is not known)`); names = names.slice(0, max); }
    for (const n of names) follow(path.join(d, n), path.join(d, n), true, true);
  }
  /* Review 19: the programs the supervisor starts by absolute path (claude, tmux, node) end their chains in a store of
     versions that an update repoints into mid-session; that folder is denied whole, so a version written there after
     the guard was written is covered too. A shared folder still is not (the filter below says so). */
  // (A link here that cannot be read, or a chain too long, ends this quietly: the same program is also scanned through
  // its folder in KOSMOS_GUARD_RUN_DIRS, where follow() says so.)
  for (const prog of runProgs) {
    let q = prog;
    for (let hop = 0; hop <= LINK_HOPS_MAX; hop++) {
      let st;
      try { st = fs.lstatSync(q); } catch { break; }
      if (!st.isSymbolicLink()) { if (st.isFile()) push(path.dirname(q), prog); break; }
      let t;
      try { t = fs.readlinkSync(q); } catch { break; }
      q = under(realDir(path.dirname(q)), t);
    }
  }
  // Review 12: a file the next start reads, followed the same way (a dotfile kept in another tree).
  for (const f of fileList) follow(f, f, false, false);
  /* Review 13 and 14: a shared folder (or one that holds one) is never denied whole; a folder whose contents run that
     leads into one is said. Each shared folder in every spelling: as given, resolved, and with only its parent
     resolved (a shared folder that is itself a link, as /tmp is, is reached by name through its resolved parent). */
  const sharedList = [...new Set((shared || []).filter(Boolean).flatMap((d) => [path.resolve(d), realOrLeaf(d), path.join(realOrLeaf(path.dirname(path.resolve(d))), path.basename(d))]))];
  const holds = (r) => sharedList.some((d) => d === r || d.startsWith(r === path.sep ? r : r + path.sep));
  const tempList = [...new Set((temps || []).filter(Boolean).flatMap((d) => [path.resolve(d), realOrLeaf(d)]))];
  const inTemp = (r) => tempList.some((t) => r === t || r.startsWith(t + path.sep));
  const kept = [];
  for (const c of cands) {
    if (c.kind === 'dir' && holds(c.real)) { unsafe.push(`${c.shown} (it leads into ${c.real}, which is or holds a shared folder that is not denied whole)`); continue; }
    // A middle link held in a temp folder (where the sandboxed shell CAN write): decided per agent.
    // Review 17: a file link held in a temp folder too (the shell could replace it; link names reach the file tools only).
    const tempHeld = (c.kind === 'middle' && inTemp(c.real)) || (c.kind === 'link' && inTemp(path.dirname(c.link)));
    kept.push(tempHeld ? Object.assign({}, c, { inTemp: true }) : c);
  }
  // Review 21: whether a file's folder is or holds a shared one, for the pattern-name fallback above.
  return { cands: kept, unsafe, files: files.map((f) => Object.assign({}, f, RULE_SYNTAX.test(path.basename(f.real)) ? { folderShared: holds(path.dirname(f.real)) } : {}, f.prog ? { inTemp: inTemp(path.dirname(f.real)) } : {})) };
}
/* #5663: the launch-rule record, and the sandbox layer's ceiling. */
const LAUNCH_RECORD_FILE = 'kosmos-launch-rules.json';
/* MEASURED (claude -p with a sandbox on, 2026-10-09): Claude Code puts the Edit and Read deny rules into the sandbox profile
   too, not only sandbox.filesystem (a shell write to an Edit-denied file was refused), and two limits then stop EVERY
   sandboxed command:
   - sandbox-exec refuses a profile past 65,535 bytes of compiled data. The compiled size follows the paths' distinct
     prefixes (paths sharing a long prefix cost little), not their raw bytes: every set that ran had at most 34,216
     distinct prefix characters (4,312 paths built from this machine's PATH had 33,636), every set that failed had at
     least 51,816 (which compiled to 65,766 bytes).
   - the profile is passed on a command line: 248,670 raw path bytes failed with E2BIG, 223,734 ran.
   The ceilings below sit under both with a margin; past either, the guard may still run, but Kosmos can no longer say
   it will. */
// FITTED to the measured sets above with a margin, not derived from how the profile is compiled (review 8).
const SANDBOX_DENY_PREFIX_MAX = 40 * 1024;
const SANDBOX_DENY_RAW_MAX = 160 * 1024;
// A rule's path, for the rule shapes this guard writes (a path with a pattern character is never written, #4491 review 14).
// Review 13: the wrapper is stripped here and the path read back by rulePath, the one inverse of ruleAbs.
// With a home, the person's '~/' spelling is read too (the size count); the guard itself writes only '//'.
function ruleTarget(r, platform = process.platform, home = null) {
  const m = /^(?:Edit|Read)\((\/\/|~\/)(.*?)(?:\/\*\*)?\)$/.exec(String(r));
  if (!m) return null;
  if (m[1] === '//') return rulePath(m[2], platform);
  return home ? path.join(home, m[2]) : null;
}
/* The paths the given settings lists send to the profile, counted per clause as the profile is likely built (review 5).
   #5668: its caller passes the agent's settings.json merged with the other files that reach the same profile (the
   account's settings.json, the agent folder's settings.local.json, the managed settings file). Rule targets are the
   guard's '//abs' spelling and the person's '~/' one (against home); a person's other spellings (a relative or a match-anywhere pattern) are not counted, so the count
   can be low for them (review 15). The read clause (denyRead
   and the Read rule targets) and the write clause (denyWrite and the Edit rule targets), each path once within its
   clause, so a path in both is paid for twice. Per clause: their raw length, and their distinct prefixes (sorted, each
   path adds what it does not share with the one before it). Every measured set was one clause, so this counting is at
   least what was measured, never less. */
function sandboxDenySize(fsb, deny, home, platform = process.platform) {
  const rules = (deny || []).map(String);
  const at = home || kosmosHome();
  const targets = (kind) => rules.filter((r) => r.startsWith(kind + '(')).map((r) => ruleTarget(r, platform, at)).filter(Boolean);
  const clauses = [
    [...((fsb && fsb.denyRead) || []), ...targets('Read')],
    [...((fsb && fsb.denyWrite) || []), ...targets('Edit')],
  ];
  let count = 0;
  let raw = 0;
  let prefixes = 0;
  for (const clause of clauses) {
    const paths = [...new Set(clause.map(String))].sort();
    let prev = '';
    for (const x of paths) {
      let i = 0;
      while (i < x.length && i < prev.length && x[i] === prev[i]) i++;
      raw += x.length;
      prefixes += x.length - i;
      prev = x;
    }
    count += paths.length;
  }
  return { paths: count, raw, prefixes };
}
/* #5663 review 1: a refresh does not always have the launch inputs (the board's own start has no pane PATH), so "not a
   launch rule now" alone would let one caller prune what another wrote. A recorded entry is pruned only by a refresh
   that has them (an agent's launch), and only when it is not current AND its path no longer exists (an upgraded tool's
   removed version folder, or a removed version file in a folder that stays); a path that cannot be read is kept.
   Review 2: a folder only gone for now (an unmounted volume) is on the launching PATH if the agent runs from it, so it
   is current and kept. "Gone" is lstat ENOENT: a dangling link still exists, so its rule is kept (the safe direction). */
/* Review 13: one answer to "is this path there", for both recording (only 'present' is recorded) and pruning (only
   'gone' is pruned). Any other lstat error (EACCES on a parent, ELOOP) is 'unknown': neither recorded nor pruned. */
function launchPathState(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return 'unknown';
  try { fs.lstatSync(p); return 'present'; } catch (e) { return e && e.code === 'ENOENT' ? 'gone' : 'unknown'; }
}
function launchPathGone(p) { return launchPathState(p) === 'gone'; }
function launchPathPresent(p) { return launchPathState(p) === 'present'; }
function readLaunchRecord(file) {
  const none = { deny: [], denyWrite: [] };
  let buf;
  try { buf = fs.readFileSync(file); } catch (e) {
    if (e && e.code === 'ENOENT') return none;   // none yet (a guard from before #5663)
    /* Review 11: a record that exists and cannot be read is not replaced (that would forget it): nothing is pruned and
       it is not written this time, and the log says so. */
    process.stderr.write(`#5663: ${file} could not be read (${(e && e.code) || e}); nothing is pruned and it is left as it is\n`);
    return { ...none, keep: true };
  }
  let j;
  try { j = JSON.parse(buf.toString('utf8')); } catch { j = undefined; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) {
    /* Review 10: a record that does not parse is read as none, which prunes nothing, and the next write replaces it;
       a dated copy is kept first (as the settings file does, #4491 review 18) so what it named is not lost unseen. */
    // Review 11: one copy per content, so a record that also cannot be written is not copied again at every refresh.
    let keep = null;
    try { keep = fs.readdirSync(path.dirname(file)).filter((f) => f.startsWith(path.basename(file) + '.unreadable-')).map((f) => path.join(path.dirname(file), f)).find((f) => { try { return fs.statSync(f).size === buf.length && fs.readFileSync(f).equals(buf); } catch { return false; } }) || null; } catch { keep = null; }
    if (!keep) {
      const at = `${file}.unreadable-${Date.now()}`;
      try { fs.writeFileSync(at, buf, { mode: 0o600 }); keep = at; } catch (e) {   // the bytes as they were (review 19)
        // Review 17: no copy, so the record is left as it is (as an unreadable one is), and the log says no copy.
        process.stderr.write(`#5663: ${file} could not be read, and no copy could be kept (${(e && e.code) || e}); nothing is pruned and it is left as it is\n`);
        return { ...none, keep: true };
      }
    }
    process.stderr.write(`#5663: ${file} could not be read; kept a copy at ${keep}; nothing is pruned this time\n`);
    return none;
  }
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return { deny: strings(j.deny), denyWrite: strings(j.denyWrite) };
}
function writeLaunchRecord(file, rec) {
  try {
    const text = JSON.stringify(rec, null, 2) + '\n';
    let old = null;
    try { old = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
    if (old === text) return true;
    // #5434 slice 21: flushed before the rename, exact 0600; a unique temp per save (review 6: two refreshes in one process).
    // ownTempsOnly: this is the agent's own .claude folder, which can be the person's, so only this file's dead temps
    // are reaped there, never a folder-wide sweep (as reporthook.js and slice 11's settings saves in the same folder).
    require('./securewrite').writeSecret(file, text, 0o600, { atomicOnly: true, ownTempsOnly: true });
    return true;
  } catch { return false; }
}

/* #5516 part 2: the names Claude Code gives its global config file (engine/startcommands.js keeps the one list). */
const CLAUDE_GLOBAL_CONFIG_SUFFIXES = startcommands.CLAUDE_GLOBAL_CONFIG_SUFFIXES;
/* #5774 part 2: the shell startup files in the home folder. A token-only agent's file tools could rewrite them, and
   every shell the same user starts OUTSIDE the sandbox reads them: anything that runs zsh (.zshenv, even
   non-interactive), a login shell, the person's own terminal, and each agent's shell snapshot. The sandboxed shell
   cannot write the home folder already (its write scope), so this is the file tools' gap; they are denied in both
   layers anyway, links followed, since the target of a linked dotfile is what gets written. */
const SHELL_START_FILES = [path.join('.ssh', 'rc'), path.join('.ssh', 'config'), '.zshenv',   // review 15: ssh's config runs ProxyCommand and the like
  '.zprofile', '.zshrc', '.zlogin', '.zlogout', '.bashrc', '.bash_profile', '.bash_login', '.profile', '.bash_logout',
  '.bash_aliases', '.bash_completion', '.cshrc', '.tcshrc', '.login', '.logout'];   // review 2: .bash_aliases, sourced by the common default .bashrc
const ZSH_START_FILES = ['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.zlogout'];
/* Review 1: zsh runs a compiled copy (<file>.zwc) in place of a startup file when it is newer, so each is denied with
   its .zwc; and compinit loads its dump file (.zcompdump, often with a host suffix) on every completing shell. */
const zshFilesIn = (d) => ZSH_START_FILES.flatMap((f) => [path.join(d, f), path.join(d, f + '.zwc')]);
/* A ZDOTDIR or XDG_CONFIG_HOME value, as the folders it can mean: absolute, or through ~, $HOME/${HOME}, or
   $XDG_CONFIG_HOME (each folder that variable can be, review 3). Anything else (relative, another variable) is null:
   Kosmos cannot say which folder it is, so the caller names it. An empty value is [] (unset: the default applies). */
function foldersOf(value, home, xdgs, zdotNow = [], datas = []) {
  const sets = { HOME: [home], XDG_CONFIG_HOME: xdgs, ZDOTDIR: zdotNow, XDG_DATA_HOME: datas };
  // Review 9: a plain ${HOME} or ${XDG_CONFIG_HOME} inside a default (${XDG_CONFIG_HOME:-${HOME}/.config}) is the
  // unbraced form; done first, so the default is not cut at its inner brace.
  let v = String(value).trim().replace(/\$\{(HOME|XDG_CONFIG_HOME|ZDOTDIR|XDG_DATA_HOME)\}/g, '$$$1');
  if (!v) return [];
  /* Review 5: ${XDG_CONFIG_HOME:-default} and ${HOME:-...}, the common way to write these, are both arms: each folder
     the variable can be, and the default resolved the same way. Review 7: ${ZDOTDIR:-default} too (the usual
     `export ZDOTDIR="${ZDOTDIR:-$HOME/.config/zsh}"`), whose first arm is each ZDOTDIR already known. */
  // Review 13: := , - and = too (assign or use the default); for these paths each has the same two arms as :-.
  const dflt = /^\$\{(XDG_CONFIG_HOME|HOME|ZDOTDIR|XDG_DATA_HOME):?[-=]([^}]*)\}(.*)$/.exec(v);
  if (dflt) {
    const rest = dflt[3];
    const set = sets[dflt[1]];
    const viaDefault = foldersOf(dflt[2] + rest, home, xdgs, zdotNow, datas);
    if (viaDefault === null) return null;
    const viaSet = set.map((x) => x + rest).map((o) => (path.isAbsolute(o) && !/[$}{]/.test(o) ? path.resolve(o) : null));
    return viaSet.includes(null) ? null : [...new Set([...viaSet, ...viaDefault])];
  }
  /* Review 17: the variable exactly ($HOME; ${HOME} was unbraced above). A lone ${HOME with no closing brace is a form
     this does not read, so it stays and is named below, never read as the home folder. */
  const lead = /^\$(HOME|XDG_CONFIG_HOME|XDG_DATA_HOME)(?=\/|$)/.exec(v);
  const outs = lead ? sets[lead[1]].map((x) => x + v.slice(lead[0].length)) : [v.replace(/^~(?=\/|$)/, home)];
  // Review 9: a brace left over means a form this does not read: named, never a path with a } in it.
  return outs.every((o) => path.isAbsolute(o) && !/[$}{]/.test(o)) ? outs.map((o) => path.resolve(o)) : null;
}
/* The assignments `[export] NAME=value` in a startup file, each value as written (one quoted string unquoted), or
   null for a value with a quote in the middle (review 2: ZDOTDIR="$HOME"/.zsh must not read as "$HOME"). */
function assignmentsIn(text, name, { quotedTildeOk = false } = {}) {   // #5774 route 5: a reader that expands ~ itself (Claude Code's plugin variables)
  const out = [];
  /* Review 14: anywhere on a TOP-LEVEL line (not indented, not a comment): `export A=1 ZDOTDIR=x`,
     `[[ -z $ZDOTDIR ]] && export ZDOTDIR=x`, `typeset -x ZDOTDIR=x`, and `: ${ZDOTDIR:=x}`. A conditional means "this
     or what it was", and both are covered. Indented lines (if-blocks, functions, here-documents) stay unread (review 6). */
  /* Review 23: a ${...} group (two levels: ${${(%):-%x}:A:h}, written unquoted since zsh does not split words) is one
     part, so its ) is not an end; and # inside a word is literal (a comment starts only after a space, cut above). */
  const val = '((?:"[^"]*"|\'[^\']*\'|\\$\\{(?:[^{}]|\\{[^{}]*\\})*\\}|[^\\s;"\'&|)]+)*)([^\\s;&|)]*)';
  for (const raw of String(text).split('\n')) {
    if (!raw || /^[\s#]/.test(raw)) continue;
    /* Review 16: quote state along the line. A # outside quotes after a space ends the line (a trailing comment that
       mentions NAME= is not read), and a NAME= that starts inside quotes (echo "set ZDOTDIR=x") is a mention. */
    const quoted = [];
    let q = '', line = raw;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      quoted[i] = q !== '';
      if (q) { if (c === q) q = ''; else if (c === '\\' && q === '"') { i++; quoted[i] = true; } }
      else if (c === '"' || c === "'") q = c;
      else if (c === '\\') { i++; quoted[i] = false; }
      else if (c === '#' && /[\s;&|(]/.test(raw[i - 1] || '')) { line = raw.slice(0, i); break; }   // a word's start
    }
    const forms = [new RegExp(`(?:^|[\\s;&|(])${name}=${val}`, 'g'), new RegExp(`\\$\\{${name}:?=((?:[^{}]|\\{[^{}]*\\})*)\\}()`, 'g')];
    for (const [k, re] of forms.entries()) {
      for (const m of line.matchAll(re)) {
        if (k === 0 && quoted[line.indexOf(`${name}=`, m.index)]) continue;   // inside quotes: a mention
        if (m[2]) { out.push(null); continue; }   // an unbalanced quote or a quote mid-part
        // Review 16: a backslash (My\ Dir) is shell quoting this does not read: named, never a cut-off path.
        if (m[1].includes('\\')) { out.push(null); continue; }
        /* Review 11: a value of joined quoted and bare parts with no space ("$HOME"/.zsh) is unquoted part by part. A
           quoted ~ stays literal and a single-quoted $ is not expanded, so either is named; a quoted space is read. */
        const parts = [...m[1].matchAll(/"([^"]*)"|'([^']*)'|([^"']+)/g)];
        if (!quotedTildeOk && parts.length && (parts[0][1] !== undefined || parts[0][2] !== undefined) && /^~/.test(parts[0][1] ?? parts[0][2])) { out.push(null); continue; }
        if (parts.some((q) => q[2] !== undefined && q[2].includes('$'))) { out.push(null); continue; }
        out.push(parts.map((q) => q[1] ?? q[2] ?? q[3]).join(''));
      }
    }
  }
  return out;
}
/* Links inside a folder denied whole point somewhere its rule does not reach (review 3: GNU Stow links each file, as
   ~/.config/fish/config.fish -> ~/dotfiles/config.fish): each target is returned, a few levels deep and bounded. */
function linkTargetsIn(dir, depth = 3, budget = { n: 500, seen: 50000, out: false }) {
  const res = { files: [], dirs: [], hops: [] };
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return res; }
  for (const d of names) {
    // Review 5: the caller names a scan cut short. Review 7: the budget counts LINKS (what gets denied); entries read
    // have their own far larger cap, so a busy plugin folder with no links does not make the guard not whole.
    if (--budget.seen < 0) { budget.out = true; break; }
    const p = path.join(dir, d.name);
    if (d.isSymbolicLink()) {
      let real0 = null, dangle = null;
      try { real0 = fs.realpathSync.native(p); } catch { /* dangling */ }
      // Review 16: a dangling link's would-be target is checked against the Cellar too (uninstalled formulae leave many).
      if (!real0) { try { dangle = realOrLeaf(danglingTarget(p)); } catch { /* unreadable link */ } }
      const t0 = real0 || dangle;
      if (!(t0 && budget.free && budget.free(t0)) && --budget.n < 0) { budget.out = true; break; }
      res.hops.push(...chainHops(p));   // review 18
      try {
        const real = real0 || fs.realpathSync.native(p);
        // Review 5: a linked FOLDER gets a whole-folder rule (/**), as every other folder this guard denies.
        const isDir = fs.statSync(real).isDirectory();
        (isDir ? res.dirs : res.files).push(real);
        // Review 19: links inside a linked folder too (Stow folds a whole functions/ folder), within the same depth and budget.
        if (isDir && depth > 1) { const sub = linkTargetsIn(real, depth - 1, budget); res.files.push(...sub.files); res.dirs.push(...sub.dirs); res.hops.push(...sub.hops); }
      } catch {
        /* Review 12: dangling. The target is not there YET, and anything that creates it (the agent's own tools) makes
           the link run it, so the target as it would resolve is denied, as withTarget does for a dangling file. */
        // Review 13: through danglingTarget (every hop, each relative one read from the link's REAL folder).
        if (dangle) res.files.push(dangle);
      }
    } else if (d.isDirectory() && depth > 1) {
      const sub = linkTargetsIn(p, depth - 1, budget);
      res.files.push(...sub.files); res.dirs.push(...sub.dirs); res.hops.push(...sub.hops);
    }
  }
  return res;
}
/* Review 13: "cannot write" means truly read-only: not writable now, and in a folder this user cannot write (a replace
   by rename needs only that). A read-only store is exactly that. */
function isReadOnlyTarget(p) {
  let st;
  try { st = fs.statSync(p); } catch { return false; }   // absent: the agent could create it
  try { fs.accessSync(p, fs.constants.W_OK); return false; } catch { /* not writable now */ }
  // Review 15: no owner check. Neither layer can chmod (the file tools do not; the sandboxed shell cannot outside its
  // write scope), and a single-user Nix store is the user's own, so ownership would bring the pile-up back.
  try { fs.accessSync(path.dirname(p), fs.constants.W_OK); return false; } catch { return true; }
}
/* Startup code outside the home folder that the user, not root, can write where Homebrew is the user's (review 3; on a
   Linux /usr/local these are root's, and the rules are harmless): Homebrew's zsh site-functions
   (on zsh's default fpath, run on tab-complete in the person's own terminal) and fish's vendor folders, which fish
   reads at every start. Denied whole where they exist; on this fleet the Homebrew prefix is the user's. */
const HOMEBREW_PREFIXES = ['/opt/homebrew', '/usr/local'];
/* Review 17: a content-addressed store (Nix) names every file by a hash that changes at each switch. A single-user store
   root is the user's own and writable, so a target directly in it is not read-only; it gets ONE stable rule for the
   store instead of its hashed name, as a Cellar does. */
const STORE_ROOTS = ['/nix/store'];
// The fixed per-run temp roots, beside the user's own temp folder (os.tmpdir()): the launch scan and #5774 route 5 read the one list.
const TEMP_ROOTS = ['/tmp', '/private/tmp', '/var/tmp', '/private/var/tmp'];
const storeIn = (roots, t) => roots.find((r) => t.startsWith(r + path.sep)) || null;
/* Review 21: the folder a versioned or hashed path lives in, which gets one stable rule: a Homebrew Cellar or Caskroom
   (<...>/Cellar/<name>/<version>/...), or a store. Null for anything else. */
const stableRootOf = (roots, t) => { const m = /^(.*\/(?:Cellar|Caskroom))\/[^/]+\/[^/]+(?:\/|$)/.exec(t); return m ? m[1] : storeIn(roots, t); };
const USER_WRITABLE_SHELL_DIRS = HOMEBREW_PREFIXES.flatMap((pre) => [path.join(pre, 'share', 'zsh', 'site-functions'),
  ...['vendor_conf.d', 'vendor_functions.d', 'vendor_completions.d'].map((v) => path.join(pre, 'share', 'fish', v))]);
/* The files, the folders read whole, and the globs (permission layer only) for this home and environment.
   - zsh: the home's files with their compiled copies, and those of every ZDOTDIR found: in the environment, in
     ~/.zshenv, and in the .zshenv of each folder found that way (zsh reads $ZDOTDIR/.zshenv, which may move it again);
     the conventional $XDG_CONFIG_HOME/zsh always.
   - XDG_CONFIG_HOME (review 3): ~/.config always, AND the environment's, AND one ~/.zshenv sets, since a shell started
     without that variable (the person's own terminal) still reads ~/.config.
   - fish's and nushell's folders whole (functions, universal variables, autoload), links inside them followed. */
function shellStartPaths(home, env, opts = {}) {
  const e = env || {};
  const unsafe = [];
  /* Review 4: a regular file only (a FIFO there would block the guard), and its first 256 KB, which is far more than
     any startup file's assignments need. */
  const readText = (f) => {
    try {
      if (!fs.statSync(f).isFile()) return '';
      const fd = fs.openSync(f, 'r');
      try { const b = Buffer.alloc(256 * 1024); return b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); }
    } catch { return ''; }
  };
  const homeZshenv = readText(path.join(home, '.zshenv'));
  const xdgs = new Set([path.join(home, '.config')]);
  const datas = new Set([path.join(home, '.local', 'share')]);
  const xdgVars = [['XDG_CONFIG_HOME', xdgs, 'a configuration folder'], ['XDG_DATA_HOME', datas, 'a data folder']];
  for (const [k, set, what] of xdgVars) {
    if (typeof e[k] === 'string' && path.isAbsolute(e[k])) set.add(path.resolve(e[k]));
    // Review 4: relative, it is read from wherever a program runs, as a relative ZDOTDIR is: named, not dropped.
    // Review 17: XDG_DATA_HOME the same way (it was dropped silently).
    else if (typeof e[k] === 'string' && e[k]) unsafe.push(`${k} (${e[k]}, in the environment), ${what} Kosmos cannot work out`);
  }
  /* Review 17: unlike ZDOTDIR (which zsh fixes in .zshenv), these are commonly set in any startup file, and the
     person's terminal, and the fish or nushell it starts, use that value. Read from each, the default kept. */
  const xdgFromFile = (file, label) => {
    const text = readText(file);
    for (const [k, set, what] of xdgVars) {
      for (const v of assignmentsIn(text, k)) {
        const f = v === null ? null : foldersOf(v, home, [path.join(home, '.config')], [], [path.join(home, '.local', 'share')]);
        if (f === null) unsafe.push(`${k} (${v === null ? 'a quoted value' : v}, set in ${label}), ${what} Kosmos cannot work out`);
        else f.forEach((d) => set.add(d));
      }
    }
  };
  for (const f of ['.zshenv', '.zprofile', '.zshrc', '.zlogin', '.profile', '.bash_profile', '.bash_login', '.bashrc']) xdgFromFile(path.join(home, f), f);
  const files = [...SHELL_START_FILES.map((f) => path.join(home, f)), ...zshFilesIn(home)];
  const globs = [path.join(home, '.zcompdump*')];
  const zdots = new Set([...xdgs].map((x) => path.join(x, 'zsh')));   // the conventional folder, whatever names it
  const readZshenvs = new Set();
  const explicitZdots = new Set();   // the ZDOTDIRs something set, for ${ZDOTDIR:-...} (review 7)
  const zdotFrom = (v, from) => {
    const f = v === null ? null : foldersOf(v, home, [...xdgs], [...explicitZdots], [...datas]);
    if (f === null) { unsafe.push(`ZDOTDIR (${v === null ? 'a quoted value' : v}, ${from}), a folder of zsh startup files Kosmos cannot work out`); return []; }
    // Review 5: one that something SETS has its own .zshenv read, even when it is already listed (the conventional one).
    const fresh = f.filter((d) => d !== path.resolve(home) && !readZshenvs.has(d));
    f.forEach((d) => explicitZdots.add(d));
    fresh.forEach((d) => { zdots.add(d); readZshenvs.add(d); });
    return fresh;
  };
  let todo = [];
  if (typeof e.ZDOTDIR === 'string') todo.push(...zdotFrom(e.ZDOTDIR, 'in the environment'));
  /* Review 15: zsh's "the folder this file really is in" (${0:A:h}, ${${(%):-%x}:A:h}; :a keeps links), the usual way a
     dotfiles repo points ZDOTDIR at itself, is that folder. */
  const selfDir = (v, file) => {
    if (v === null) return v;
    const m = /^\$\{(?:0|\$\{\(%\):-%[xN]\})(:[Aa]):h\}(.*)$/.exec(v);
    if (!m) return v;
    let f = path.resolve(file);
    if (m[1] === ':A') { try { f = fs.realpathSync.native(f); } catch { /* as written */ } }
    return path.dirname(f) + m[2];
  };
  for (const v of assignmentsIn(homeZshenv, 'ZDOTDIR')) todo.push(...zdotFrom(selfDir(v, path.join(home, '.zshenv')), 'set in .zshenv'));
  // Each ZDOTDIR's own .zshenv may set ZDOTDIR again (review 3); bounded, since a cycle is possible.
  for (let i = 0; i < 8 && todo.length; i++) {
    const next = [];
    for (const d of todo) for (const v of assignmentsIn(readText(path.join(d, '.zshenv')), 'ZDOTDIR')) next.push(...zdotFrom(selfDir(v, path.join(d, '.zshenv')), `set in ${path.join(d, '.zshenv')}`));
    todo = next;
  }
  /* Each folder's completion dumps: a glob for the file tools, and those that exist by name for both layers too (review
     4: a ZDOTDIR outside the home folder can be inside the shell's write scope, where a glob does not reach). */
  const dumpsIn = (d) => { try { return fs.readdirSync(d).filter((n) => n.startsWith('.zcompdump')).map((n) => path.join(d, n)); } catch { return []; } };
  /* Review 7: by name only in a ZDOTDIR outside the home folder. In the home folder the glob already covers the file
     tools and the shell cannot write there, and names there (oh-my-zsh's .zcompdump-<host>-<version>) would add
     entries at every zsh upgrade that are never pruned. */
  // Review 8: "outside" means not anywhere under the home (the conventional ~/.config/zsh is under it), by real path.
  const realOf = (d) => { try { return fs.realpathSync.native(d); } catch { return path.resolve(d); } };
  const homeR = realOf(home);
  const underHome = (d) => { const r = realOf(d); return r === homeR || r.startsWith(homeR + path.sep); };
  // Review 17: a ZDOTDIR's own startup files can set the XDG folders too (for fish, nushell and the data folders below).
  for (const d of [...zdots]) {
    if (d === path.resolve(home)) continue;
    for (const f of ['.zshenv', '.zprofile', '.zshrc', '.zlogin']) xdgFromFile(path.join(d, f), path.join(d, f));
  }
  for (const d of zdots) {
    if (d === path.resolve(home)) continue;
    files.push(...zshFilesIn(d));
    globs.push(path.join(d, '.zcompdump*'));
    if (!underHome(d)) files.push(...dumpsIn(d));
  }
  for (const k of ['BASH_ENV', 'ENV']) {
    if (typeof e[k] !== 'string' || !e[k]) continue;
    if (path.isAbsolute(e[k])) {
      // Review 21: only a file, or nothing yet. A device (BASH_ENV=/dev/null, the usual way to switch it off) or a
      // folder runs nothing, and a write-deny on /dev/null could break every `> /dev/null` in the agent's shell.
      let st = null;
      try { st = fs.statSync(e[k]); } catch { /* absent: the agent could create it */ }
      if (!st || st.isFile()) files.push(path.resolve(e[k]));
    }
    /* Review 2: ENV is also a common label (ENV=staging), and only an interactive sh reads it; a value that does not
       look like a path is not read as one, so a label never makes every guard not whole. BASH_ENV is read by every
       non-interactive bash, so any relative value is named. */
    else if (k === 'ENV' && !/[\/\\]/.test(e[k]) && !/^[~.]/.test(e[k])) continue;
    // Relative: read from whatever folder the shell runs in, which the agent can choose, so it is named, not guessed.
    else unsafe.push(`$${k} (${e[k]}), a startup file named relative to the folder a shell runs in`);
  }
  const dirs = [...[...xdgs].flatMap((x) => [path.join(x, 'fish'), path.join(x, 'nushell')]), path.join(home, 'Library', 'Application Support', 'nushell'),
    path.join(home, '.bashrc.d')];   // review 16: Fedora's default .bashrc runs every file in it
  /* Review 15: the per-user data folders these shells load code from: fish's vendor folders (searched before the system
     ones; vendor_conf.d runs at every start), nushell's vendor autoload, and bash-completion's per-user completions. */
  for (const dd of datas) {
    dirs.push(...['vendor_conf.d', 'vendor_functions.d', 'vendor_completions.d'].map((v) => path.join(dd, 'fish', v)),
      path.join(dd, 'nushell', 'vendor', 'autoload'), path.join(dd, 'bash-completion', 'completions'));
  }
  const userDirs = (opts.userShellDirs || USER_WRITABLE_SHELL_DIRS).filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
  dirs.push(...userDirs);
  // Review 7: the Caskroom keeps casks by version too.
  const cellars = (opts.homebrewPrefixes || HOMEBREW_PREFIXES).flatMap((pre) => [path.join(pre, 'Cellar'), path.join(pre, 'Caskroom')])
    .filter((c) => { try { return fs.statSync(c).isDirectory(); } catch { return false; } });
  const realCellars = cellars.map((c) => { try { return fs.realpathSync.native(c); } catch { return c; } });
  // Review 8: a link into a Cellar or Caskroom does not spend the budget: the one stable rule below covers it.
  const budget = { n: 500, seen: 50000, out: false, free: (t) => realCellars.some((c) => t === c || t.startsWith(c + path.sep)) || /\/(?:Cellar|Caskroom)\/[^/]+\/[^/]+(?:\/|$)/.test(t) };
  const linked = dirs.map((d) => linkTargetsIn(d, 3, budget));
  if (budget.out) unsafe.push('the links inside the shell startup folders (more than Kosmos follows), so some of their targets are not denied');
  /* Review 5: Homebrew's links point into its Cellar by VERSION, and the deny lists only grow (only launch rules are
     pruned, #5663), so each upgrade would add new versioned paths for good. Each prefix's Cellar is denied whole
     instead, one stable rule; targets elsewhere are kept one by one. */
  const inCellar = (t, c) => t === c || t.startsWith(c + path.sep);
  /* Review 10: a Homebrew under another prefix (Linuxbrew, ~/homebrew) keeps the same <prefix>/Cellar/<name>/<version>/
     shape; such a Cellar is found from the target itself and gets the same one stable rule. */
  const cellarOf = (t) => stableRootOf(opts.storeRoots || STORE_ROOTS, t);
  const outsideCellar = (t) => !realCellars.some((c) => inCellar(t, c)) && !cellarOf(t);
  /* Review 14: a read-only target found INSIDE a startup folder (home-manager links ~/.config/fish/config.fish into the
     store) protects nothing and its hashed name would pile up; the link itself is under that folder's own rule. */
  const ro = opts.readOnlyTarget || isReadOnlyTarget;
  const linkedFiles = linked.flatMap((l) => l.files).filter((t) => !ro(t));
  const linkedDirs = linked.flatMap((l) => l.dirs).filter((t) => !ro(t));
  // Review 7: only the Cellar or Caskroom a target is in, not every one that exists. Review 21: or a hop is in.
  const allHops = [...new Set(linked.flatMap((l) => l.hops))];
  const stableOfHop = (h) => realCellars.find((c) => inCellar(h, c)) || cellarOf(h);
  const hitCellars = [...new Set([...realCellars.filter((c) => [...linkedFiles, ...linkedDirs].some((t) => inCellar(t, c))),
    ...[...linkedFiles, ...linkedDirs].map(cellarOf).filter(Boolean), ...allHops.map(stableOfHop).filter(Boolean)])];
  /* Review 6: a folder that is the root, the home folder, or contains the agent's folder would get a rule over the
     agent's own work (Edit(<home>/**)); it is named instead, so the guard is not whole rather than over-broad. Applied
     below to every folder denied whole, linked ones and the startup folders alike. */
  const inside = (a, b) => a === b || b.startsWith(a + path.sep);
  const homeReal = (() => { try { return fs.realpathSync.native(home); } catch { return path.resolve(home); } })();
  const agent = opts.agentDir ? (() => { try { return fs.realpathSync.native(opts.agentDir); } catch { return path.resolve(opts.agentDir); } })() : null;
  const tooBroad = (t) => {
    return t === path.parse(t).root || inside(t, homeReal) || (agent !== null && inside(t, agent));
  };
  files.push(...linkedFiles.filter(outsideCellar));
  dirs.push(...linkedDirs.filter(outsideCellar));   // each checked below with the startup folders themselves
  dirs.push(...hitCellars);
  // The startup folders themselves too: a linked ~/.config/fish pointing at the home would otherwise become <home>/**.
  const keptDirs = [];
  for (const d of new Set(dirs)) {
    let real = d;
    try { real = fs.realpathSync.native(d); } catch { /* absent: as written */ }
    if (tooBroad(real)) unsafe.push(`${d} (a shell startup folder that leads to ${real}, too wide to deny: it holds the home or the agent's own folder)`);
    else keptDirs.push(d);
  }
  // Review 18: the links a found link passes through, for the file tools (the caller lists them by their own path).
  const hops = allHops.filter((h) => !stableOfHop(h));
  /* Review 23: a glob reaches only the spelling it is written on, and the file tools write a linked ZDOTDIR's dump by its
     real path, so each glob is also written on its folder's real path (one stable glob, nothing versioned). */
  const allGlobs = globs.flatMap((g) => [g, path.join(realOrLeaf(path.dirname(g)), path.basename(g))]);
  return { files: [...new Set(files)], dirs: keptDirs, globs: [...new Set(allGlobs)], hops, unsafe };
}
/* The config-home members whose contents Claude Code runs, starts servers from, or reads as instructions: the folders
   and files of its OWN protected list in 2.1.296 that carry code or instructions (review 3), not its runtime state
   (shell-snapshots, session-env, projects, backups). Folders denied whole; files by name. */
const CONFIG_HOME_CODE_DIRS = ['plugins', 'skills', 'agents', 'commands', 'hooks', 'workflows', 'routines', 'rules', 'output-styles', 'cowork_plugins',
  // Review 5: a locally installed claude, and the scheduled jobs and daemon it runs. Review 7: cached skill archives
  // (instructions) and the IDE lock files (servers it connects to).
  'local', 'jobs', 'daemon', 'mcp-skill-archives', 'ide'];
// Review 7: remote-settings.json is a settings tier read at start (it can carry hooks). Review 9: AGENTS.md, which
// 2.1.296's folder walk loads beside CLAUDE.md (its loader list is ["AGENTS.md", ".claude/AGENTS.md"]).
const CONFIG_HOME_CODE_FILES = ['scheduled_tasks.json', 'launch.json', 'CLAUDE.md', 'AGENTS.md', 'daemon.json', 'loop.md', 'remote-settings.json'];
/* Review 8: agent memory folders, read as instructions by the agents that keep them. Denied where they reach OTHER agents
   by a path no agent's own folder matches (config homes, folders above), never by a sibling glob (review 9: such a glob
   matches the agent's own folder too, and its subagents write their memory there). */
const OTHERS_MEMORY_DIRS = ['agent-memory', 'agent-memory-local'];
/* The files at a project folder's top and in its .claude that Claude Code reads at start as servers, instructions or
   settings, for the folders above the agent and its siblings (review 9: AGENTS.md at the top too). */
const PROJECT_START_FILES = ['.mcp.json', 'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', path.join('.claude', 'settings.json'), path.join('.claude', 'settings.local.json'),
  ...CONFIG_HOME_CODE_FILES.map((x) => path.join('.claude', x))];
/* Every folder above `dir`, nearest first, up to the root (its .mcp.json is read at start too). */
function ancestorsOf(dir) {
  // Both chains (review 3): the path as given and its resolved one, since Claude Code walks up from its own cwd.
  const out = [];
  let real = null;
  try { real = fs.realpathSync.native(dir); } catch { real = null; }
  for (const start of [path.resolve(dir), real].filter(Boolean)) {
    let d = start;
    for (;;) { if (!out.includes(d)) out.push(d); const up = path.dirname(d); if (up === d) break; d = up; }
  }
  return out;
}
/* A path and, when it is a link (the leaf itself, review 3: a config home's code folder linked to another place), the
   place it resolves to, so both layers name the target too. */
/* Review 21: a member that is a link to something absent (a synced or unmounted folder) has no realpath, and resolving
   its parent keeps the link's own name, so its target went unnamed and the agent could create it there by its own path.
   Follow the link itself (a few hops, for a link to a link) to where it points, absent or not. */
function danglingTarget(p) {
  let cur = path.resolve(p);
  for (let hop = 0; hop < 8; hop++) {
    let st = null;
    try { st = fs.lstatSync(cur); } catch { return cur; }
    if (!st.isSymbolicLink()) return cur;
    let to = null;
    try { to = fs.readlinkSync(cur); } catch { return cur; }
    cur = path.resolve(realOrLeaf(path.dirname(cur)), to);   // a relative target is read from the link's real folder
  }
  return cur;
}
/* Review 18 (#5774 part 2): the links a chain passes THROUGH on the way to its target (neither the path itself nor the
   target), each by its real folder. A tool that replaces one with a file changes what the first path runs, so each one
   in a folder the user can write is denied to the file tools; one in a read-only folder cannot be replaced, and is left
   out. Review 21: one in a Cellar or store is the caller's to cover by that folder's one stable rule (by name it would
   pile up, and skipped it would be uncovered). */
function chainHops(p) {
  const hops = [];
  let cur = path.resolve(p);
  for (let hop = 0; hop < 8; hop++) {
    let to = null;
    try { if (!fs.lstatSync(cur).isSymbolicLink()) break; to = fs.readlinkSync(cur); } catch { break; }
    if (hop > 0) {
      const h = path.join(realOrLeaf(path.dirname(cur)), path.basename(cur));   // an absolute link target may pass a linked folder
      try { fs.accessSync(path.dirname(h), fs.constants.W_OK); hops.push(h); } catch { /* read-only folder */ }
    }
    cur = path.resolve(realOrLeaf(path.dirname(cur)), to);
  }
  return hops;
}
function withTarget(p, unsafe) {
  // Resolved through the nearest existing parent when the member does not exist yet (review 6: a linked config home
  // with an absent member), as the sandbox side's realOrLeaf does.
  let real = null;
  try { real = fs.realpathSync.native(p); } catch { real = realOrLeaf(danglingTarget(p)); }
  if (!real || real === path.resolve(p)) return [p];
  /* Review 5: a target whose path the rule syntax cannot carry is NAMED (the guard is then not whole, and says which),
     never left to the generic drop below, which would blame the agent's own folder. */
  if (unsafe && ruleHasPatternChar(`Edit(${ruleAbs(real)}/**)`)) { unsafe.push(`${p} (it links to ${real}, a path the permission rules cannot carry)`); return [p]; }
  return [p, real];
}
/*
 * #4491: the deny rules and sandbox filesystem paths for a TOKEN-ONLY agent (one listed in
 * sendertoken.tokenOnlyFile). Unlike the guide, a token-only agent is a normal working agent, so its
 * own data folder is NOT denied -- only:
 *  - board.token (Read), and its temp copy, in EVERY root tokenOnlyTokenRoots returns, so the shell
 *    cannot read the board token slice 9 (#4864) already stops it SENDING; this stops it READING;
 *  - the settings.json / settings.local.json it could plant to turn its own guard off (Edit): in its
 *    own folder, and in the per-account config homes the adversarial pass found -- ~/.claude AND the
 *    ~/.claude-* variants (CLAUDE_CONFIG_DIR, e.g. ~/.claude-account-f), which user settings can relax
 *    the sandbox from where the agent-folder's cannot. Every ~/.claude-* account home that EXISTS is
 *    enumerated and gets CONCRETE settings-file denies in BOTH layers (so a non-default-account agent's
 *    real config home is covered by a measured file-write deny, not only the glob). A trailing
 *    ~/.claude-* glob stays in the permission layer for a home created later. What is NOT measured is
 *    whether Seatbelt translates a permission Edit-GLOB to a subprocess write (the guide's measurement
 *    only proved a Read-glob -> subprocess read); that is why existing homes are made concrete, and the
 *    glob-only future-home case is the reasoned residual the plan records.
 * #5516 part 2 widened this well past those two: the start-time config Claude Code itself reads (see the block headed
 * "#5516 part 2" below for each member and its layer).
 * dataRoot/home are overridable for tests (guideDenyRulesFor does the same); production passes neither.
 */
function tokenOnlySettingsRules(dir, deps = {}) {
  const home = deps.home || kosmosHome();
  const dataRoot = deps.dataRoot || store.ROOT;
  const tokenFile = require('./boardauth').TOKEN_FILE;
  const settingsDir = path.join(dir, '.claude');
  const rootsMissed = [];
  const tokenRoots = tokenOnlyTokenRoots(dataRoot, home, deps, rootsMissed);
  const tokenPaths = tokenRoots.map((r) => path.join(r, tokenFile));
  const tokenTmps = tokenRoots.map((r) => path.join(r, '.' + tokenFile));
  /* #4475: every agent's sender-token files are already Read- and Edit-denied below by main's tokenDirs (#4491); for
     #4475 that matters because another agent's token would let
     this agent act as that agent, including removing the agents that one made. ONE THING IT COSTS: the Mac CLI's outbox
     keep (a send made while another Kosmos is the one open, answered 421) resolves the sender by reading that folder
     (engine/outbox.js resolveKeepSender), so for a token-only agent that send is refused, not kept.
     And the supervisor's launch hand-off, where each agent's token waits in a file until its pane starts. The
     supervisor writes it under ${AGENT_WORKFORCE_DATA:-$_app}/launch-secrets, and an installed supervisor's $_app is
     the data root (create.supervisorPath is <data root>/bin/agent-supervisor.sh). The pane entry reads it before this
     agent's sandbox exists. NOT closed here: another agent's token in its process environment (`ps -E` as the same
     Mac user), and typing into another agent's tmux pane. */
  const appRoot = deps.appRoot || path.resolve(__dirname, '..');
  const launchSecretDirs = [...new Set([
    ...tokenRoots.map((r) => path.join(r, 'launch-secrets')),                  // the installed supervisor: its $_app is the data root
    ...tokenRoots.map((r) => path.join(path.dirname(r), 'launch-secrets')),    // the folder above a data root: when AGENT_WORKFORCE_DATA names that folder and the root is a subfolder of it (a named world); for a normal root, an extra deny on a folder that may not exist
    path.join(appRoot, 'launch-secrets'),                                      // a supervisor run from the app folder itself
  ])];
  /* #4475: and the records the board trusts about who made and who ended which agent, written only by the board and
     the supervisor (outside this sandbox): a token-only agent that could write them could forge a birth naming itself
     the creator, erase an ended identity, list itself token-only or not, or plant a token for another name. */
  const trustedFiles = tokenRoots.flatMap((r) => ['created.jsonl', 'ended-agents.jsonl', 'agent-token-only.json'].map((f) => path.join(r, f)));
  /* kosmos#5208: the rest of the history of ended agents (the sealed files, each a file the live one replaced) lives
     in this folder. An agent that could write there could delete its own end and be removable again. */
  const trustedDirs = tokenRoots.flatMap((r) => [path.join(r, 'ended-agents.d'),
    // and the lock taken to append an end: an agent holding it would delay every revoke by the lock's wait
    path.join(r, 'ended-agents.jsonl.lock')]);
  // Concrete config homes get a denyWrite on their settings FILES (not the whole dir: a config home holds
  // Claude Code's own runtime state, so a dir-level denyWrite there would break normal operation).
  const concreteHomes = accountConfigHomes(home);
  /* Review 9: the agent's OWN config home, wherever it is (creation passes it; a launch or board start reads it from the
     job), so a CLAUDE_CONFIG_DIR outside ~/.claude* is covered for the agent's own account. Other agents' homes there
     are covered too since #5774 route 5 (from their jobs). Review 11: one whose path the rules cannot carry is named in
     configUnsafe and left out, so the rest of the guard is still written (the rule review 7 set for a link target), and
     the guard says it is not whole. */
  const ownHome = deps.accountConfigDir ? path.resolve(deps.accountConfigDir) : null;
  /* Review 15 (#5774 route 5): the per-tick check in agentevents (guarded) passes no accountConfigDir, so there the
     agent's own job home reads as another account's. That path compares the token rules only, which do not change with
     it; its configUnsafe is not the writer's and must not be trusted. Pass the job's configDir before relying on it. */
  const configUnsafe = [];   // reviews 5, 6, 8 and 11: a link target, an ancestor, the agents' folder or the own home the rule syntax cannot carry, named
  if (ownHome && !concreteHomes.includes(ownHome)) {
    if (ruleHasPatternChar(`Edit(${ruleAbs(ownHome)}/**)`)) configUnsafe.push(`${ownHome} (the agent's own config home, whose path the permission rules cannot carry)`);
    else concreteHomes.push(ownHome);
  }
  /* #5774 route 5: another agent's config home outside ~/.claude* (its job's CLAUDE_CONFIG_DIR) is a config home like
     these: its settings, code and instruction members are what that agent starts with. One the rules cannot carry is
     named. Tests pass deps.agentConfigDirs. */
  /* Review 2: read once per refresh pass (the pass's launchCache, which both the board-start refresh and the per-tick
     check pass), not once per agent: N agents would otherwise read N job files each. A failure is named (never a silent
     loss), and past 50 homes the rest are named, not listed (each home adds its members to the profile). */
  let jobHomes = [];
  /* Review 8: the job files are read only where they belong to THIS home (the launch folder inside it), or an explicit
     sandbox names their folder: a caller that passes another home (a test) without one never reads the machine's real
     jobs, and so never adds real config homes to its rules. Production's launch folder is inside the home. */
  // (create.AGENTS_DIR is macOS's launch folder; on Linux and Windows the jobs live elsewhere, and this asks only whether the
  // caller's home is the machine's, which that folder's place answers on every platform Kosmos runs on.)
  const jobsHere = () => {
    // Review 11: the platform's OWN job place: the systemd unit folder on Linux (AGENT_WORKFORCE_SYSTEMD_DIR), the launch
    // folder on macOS (AGENT_WORKFORCE_LAUNCH). The guard does not run on Windows.
    const linux = (deps.platform || process.platform) === 'linux';
    // Review 21: on Linux the unit folder also follows AGENT_WORKFORCE_LAUNCH (linuxjob.unitDir), so either marks a sandbox there.
    if (linux ? (process.env.AGENT_WORKFORCE_SYSTEMD_DIR || process.env.AGENT_WORKFORCE_LAUNCH) : process.env.AGENT_WORKFORCE_LAUNCH) return true;
    try {
      const place = linux ? path.dirname(require('./linuxjob').unitPath('x')) : create.AGENTS_DIR;
      const a = realOrLeaf(place), hh = realOrLeaf(home);
      return a === hh || a.startsWith(hh + path.sep);
    } catch { return false; }
  };
  try {
    if (deps.agentConfigDirs !== undefined) jobHomes = deps.agentConfigDirs;
    else if (jobsHere()) {
      const root = path.resolve(deps.workersRoot !== undefined ? deps.workersRoot : create.workersDir());
      const cache = deps.launchCache instanceof Map ? deps.launchCache : null;
      const key = `#5774 route 5 job homes ${root}\0${deps.platform || process.platform}\0${home}`;   // reviews 13 and 16: the reader depends on the platform, jobsHere on the home
      if (cache && cache.has(key)) jobHomes = cache.get(key);
      else { jobHomes = agentJobConfigDirs(root, deps.platform); if (cache) cache.set(key, jobHomes); }
    }
  } catch (e) { jobHomes = []; configUnsafe.push(`other agents' config homes (they could not be read: ${(e && e.message) || e})`); }
  if (jobHomes.unreadable) configUnsafe.push(`the agents' folder (it could not be read: ${jobHomes.unreadable}), so other agents' config homes are not found`);
  for (const x of jobHomes.failed || []) configUnsafe.push(`the job of the agent ${x}, which could not be read, so its config home is not known`);
  const JOB_HOMES_MAX = 50;
  let jobHomesTaken = 0;
  // Review 6: each real path once (this agent's folder, the homes listed so far), not per job home.
  const dirRealJ = realOrLeaf(dir);
  const homeRealJ = realOrLeaf(home);
  const listedReal = new Set(concreteHomes.map((c) => realOrLeaf(c)));
  for (const h0 of jobHomes) {
    // Review 2: a relative configDir names no folder Kosmos can place; review 10: named, never dropped silently.
    if (typeof h0 !== 'string' || !path.isAbsolute(h0)) { configUnsafe.push(`${String(h0)} (a config home an agent's job names, not a full path, which Kosmos cannot place)`); continue; }
    const h = path.resolve(h0);
    // Review 4: a job home that is the root or the home itself is no config home Kosmos can place: named.
    const hr = realOrLeaf(h);
    // Review 7: a home already listed (the agent's own, by any spelling) is skipped BEFORE the refusals, which it never
    // went through when it was listed.
    if (concreteHomes.includes(h) || listedReal.has(hr)) continue;
    if (h === path.parse(h).root || hr === homeRealJ) { configUnsafe.push(`${h} (a config home an agent's job names, which is the root or the home folder itself)`); continue; }
    /* Review 5, narrowed by review 8: named only when a member it denies WHOLE (its code and memory folders) would hold
       this agent's folder or sit inside it, which would take the agent's own work away; a home that merely contains the
       agent's folder elsewhere is covered as any home (otherwise one odd job file stopped every agent's creation). */
    const holdsJ = (a, b) => a === b || b.startsWith(a + path.sep);
    if ([...CONFIG_HOME_CODE_DIRS, ...OTHERS_MEMORY_DIRS].some((m) => { const mr = path.join(hr, m); return holdsJ(mr, dirRealJ) || holdsJ(dirRealJ, mr); })) { configUnsafe.push(`${h} (a config home an agent's job names, whose code folders would cover this agent's own folder)`); continue; }
    if (ruleHasPatternChar(`Edit(${ruleAbs(h)}/**)`)) { configUnsafe.push(`${h} (a config home an agent's job names, whose path the permission rules cannot carry)`); continue; }
    // Review 13: counted after every refusal, so a refused home spends none of the budget.
    if (++jobHomesTaken > JOB_HOMES_MAX) { configUnsafe.push(`other agents' config homes (more than ${JOB_HOMES_MAX} outside ~/.claude*), so some are not covered`); break; }
    listedReal.add(hr);
    concreteHomes.push(h);
  }
  /* Review 13: a config home that is a link to something absent (an unmounted volume, a removed target) has no real
     path, and its members resolve back to the link's own name, so the place it points to went unnamed and the agent
     could create that home's settings there by its own path. Every home (this agent's, ~/.claude*, the job homes) has
     the link's target listed beside it. A live link needs nothing: its members resolve through it. */
  for (const c of [...concreteHomes]) {
    let live = true;
    try { fs.realpathSync.native(c); } catch { live = false; }
    if (live) continue;
    let linked = false;
    try { linked = fs.lstatSync(c).isSymbolicLink(); } catch { linked = false; }
    if (!linked) continue;
    const t = danglingTarget(c);
    if (t === path.resolve(c) || concreteHomes.includes(t)) continue;
    // Review 15: a target inside the agent's own folder would have its code folders denied there: named, as a job home is.
    const dr = realOrLeaf(dir), tr = realOrLeaf(t);
    if (tr === dr || tr.startsWith(dr + path.sep) || dr.startsWith(tr + path.sep)) { configUnsafe.push(`${t} (where the config home ${c}, a link to something absent, points: it holds or sits inside this agent's own folder)`); continue; }
    if (ruleHasPatternChar(`Edit(${ruleAbs(t)}/**)`)) { configUnsafe.push(`${t} (where the config home ${c}, a link to something absent, points, whose path the permission rules cannot carry)`); continue; }
    concreteHomes.push(t);
  }
  const settingsFileDirs = [settingsDir, ...concreteHomes];
  const settingsFiles = settingsFileDirs.flatMap((d) => [path.join(d, 'settings.json'), path.join(d, 'settings.local.json')]);
  /* #5516 part 2: what Claude Code's own config names to start, outside the sandbox, at the agent's next start, or
     reads as instructions. The global config by every name (its servers; the first account keeps it beside the home,
     as ~/.claude.json) and the legacy file read instead of it; the project server file in the agent folder (both
     layers) and in every folder above (file tools only); each config home's code and instruction members
     (CONFIG_HOME_CODE_DIRS, CONFIG_HOME_CODE_FILES), the same members of the agent's own .claude to the file tools. A member that
     is a link has its target named too. Measured on Claude Code 2.1.296: with both layers
     denying .claude.json, Claude Code still writes its own state there (its own process is in neither layer), so the
     deny takes nothing from Claude Code; the person's own servers stay as they are. Kosmos writes none of these for a
     Claude agent. The FILE-TOOL layer is the load-bearing one (review 1): the shell's default writable set is the agent
     folder and temp, so the sandbox entries outside them are defence in depth, and Claude Code protects some of these
     names itself. The agent's tools under bypass permissions are refused only by these Edit rules: do not drop them as
     "covered by the sandbox". */
  const configStartFiles = [...new Set([
    // The global config by every name Claude Code 2.1.296 gives it (CLAUDE_GLOBAL_CONFIG_SUFFIXES), beside the home and
    // in each config home, and the legacy .config.json it reads INSTEAD when one exists (review 1: a BLOCKER).
    ...CLAUDE_GLOBAL_CONFIG_SUFFIXES.flatMap((sfx) => [path.join(home, `.claude${sfx}.json`), ...concreteHomes.map((h) => path.join(h, `.claude${sfx}.json`))]),
    ...concreteHomes.map((h) => path.join(h, '.config.json')),
    ...concreteHomes.flatMap((h) => CONFIG_HOME_CODE_FILES.map((f) => path.join(h, f))),
    // Project-scope servers: the agent folder's own .mcp.json (both layers; its ancestors' are below).
    path.join(dir, '.mcp.json'),
  ])];
  /* Every folder ABOVE the agent folder, up to the root (reviews 1, 4 and 5): Claude Code reads there a server file, the
     instruction files, and a .claude holding the same code and instruction members a config home holds (its walk up
     the folders loads skills, agents, workflows, rules and CLAUDE.md for every agent below). File tools only: ON MACOS,
     BY DEFAULT, the shell cannot write above the agent folder (the sandbox's writable set is the folder and temp; the
     person's own settings can widen it, review 7, which the board-start refresh says), so a shell-layer
     copy adds nothing; off macOS no sandbox is written and these rules are the only layer (review 6). The file-tool
     rules still count toward the profile size (review 5: Claude Code builds the profile from them too), which the
     many-homes test bounds. Depth is not capped: each level adds its members, and a folder deep enough to pass the
     measured ceiling gets the guard's size warning, which counts these rules. The agent's OWN CLAUDE.md is not here: it
     reaches only the agent, and Kosmos writes it; its own .claude members are denied below like a config home's. Links followed to their
     targets. */
  const ancestorFiles = [];
  const ancestorDirs = [];
  // Review 7: the agent folder by BOTH its given and its resolved path is not an ancestor of itself.
  let ownReal = null;
  try { ownReal = fs.realpathSync.native(dir); } catch { ownReal = null; }
  for (const d of ancestorsOf(dir).filter((x) => x !== path.resolve(dir) && x !== ownReal)) {
    // Review 6: an ancestor whose path the rule syntax cannot carry is named, not left to the generic drop.
    if (ruleHasPatternChar(`Edit(${ruleAbs(d)}/**)`)) { configUnsafe.push(`${d} (a folder above the agent whose path the permission rules cannot carry)`); continue; }
    // Review 7: an ancestor's .claude settings files too (they can carry hooks; Claude Code protects them itself).
    for (const f of PROJECT_START_FILES) ancestorFiles.push(...withTarget(path.join(d, f), configUnsafe));
    for (const x of [...CONFIG_HOME_CODE_DIRS, ...OTHERS_MEMORY_DIRS]) ancestorDirs.push(...withTarget(path.join(d, '.claude', x), configUnsafe));
  }
  /* Each config home's plugins folder, and its skills folder (review 1: a skills subfolder can be adopted as a plugin,
     with servers of its own). Kosmos's own skills writes are the board's process, in neither layer; an agent's own
     skills are in its folder's .claude, denied to its tools by the settingsDir entries below. */
  // Review 2: agents and commands too (their definitions can carry hooks and servers of their own).
  const pluginDirs = [...new Set(concreteHomes.flatMap((h) => [...CONFIG_HOME_CODE_DIRS, ...OTHERS_MEMORY_DIRS].map((d) => path.join(h, d))).flatMap((d) => withTarget(d, configUnsafe)))];
  /* #5774 part 1: the scripts the commands in that config RUN, outside the sandbox (a hook's or the status line's script,
     an auth helper, a server's program file), wherever they sit, and each installed plugin's folder wherever it sits:
     the config is denied above, but a script it names elsewhere could still be rewritten. Both layers, links followed,
     as configStartFiles. A script inside a folder already denied whole is left to that rule (profile size); for a folder
     above the agent that rule is the file tools' only (on macOS, by default, the shell cannot write there, as above). A path the
     rules cannot carry is named when it exists or when it sits where something runs (the agent could create it there);
     otherwise it is skipped, since a word that only looks like a path (a sed expression) is far likelier. A command
     whose script path is built when it runs cannot be read and is named. See engine/startcommands.js. */
  const wholeDenied = [...pluginDirs, ...ancestorDirs, ...CONFIG_HOME_CODE_DIRS.map((d) => path.join(settingsDir, d))];
  const underDenied = (p) => wholeDenied.some((d) => p === d || p.startsWith(d + path.sep));
  /* Review 27: covered only when the file it really is sits inside one too. A link inside a denied folder that points
     out (a hook script kept in a dotfiles repo and linked into hooks/) is denied by its link path only, and the file
     tools write the target by its own path; so it gets its own rules, both layers, through withTarget below. */
  const coveredWhole = (p) => {
    if (!underDenied(p)) return false;
    const real = realOrLeaf(p);
    return wholeDenied.some((d) => [d, realOrLeaf(d)].some((x) => real === x || real.startsWith(x + path.sep)));
  };
  // #5774 route 5 review 2: computed before the start-command scan, which reads the plugin variables from these files.
  const shellStart = shellStartPaths(home, deps.env || process.env, { userShellDirs: deps.userShellDirs, homebrewPrefixes: deps.homebrewPrefixes, agentDir: dir, readOnlyTarget: deps.readOnlyTarget, storeRoots: deps.storeRoots });
  configUnsafe.push(...shellStart.unsafe);
  /* #5774 route 5: the values of the three plugin variables that reach THIS agent's Claude Code outside its settings:
     its environment, and (review 1) the shell startup files part 2 found (the home's and each ZDOTDIR's zsh and bash
     files), since the agent inherits the tmux server's environment, which carries the person's shell exports. Each
     delimiter-separated part may start with $HOME (review 2); a value with any other variable in it is named. The
     settings tiers' values are read in the start-command scan, which parses them all (startcommands.pluginVarDirs) and
     counts those folders as covered for a folder runner inside one (review 2). */
  const PLUGIN_VARS = startcommands.PLUGIN_VARS;
  const STARTUP_FILE_MAX_BYTES = 4194304;   // review 15: a reading budget for shell files (the shell has none); a larger one is named
  const envNow = deps.env || process.env;
  const pluginVars = {};
  for (const k of PLUGIN_VARS) if (typeof envNow[k] === 'string' && envNow[k]) (pluginVars[k] = pluginVars[k] || []).push(envNow[k]);
  // Review 4: the startup files are the same for every agent on this home, so they are read once per pass (the pass's
  // launchCache, as the job homes are).
  const fileCache = deps.launchCache instanceof Map ? deps.launchCache : null;
  // Review 8: keyed by the very files read (they follow ZDOTDIR and the agent), not the home alone.
  const fileKey = `#5774 route 5 plugin variables in startup files ${home}\0${shellStart.files.join('\0')}`;
  let fromFiles = fileCache && fileCache.get(fileKey);
  if (!fromFiles) {
    fromFiles = { vals: {}, unsafe: [] };
    for (const f of shellStart.files.filter((x) => /(?:^|[\\/])\.(?:zshenv|zprofile|zshrc|zlogin|profile|bash_profile|bash_login|bashrc)$/.test(x))) {
      let text = '';
      // Review 14: a startup file that is there but cannot be read, or is past the size limit, is named, not read as
      // holding no plugin variable. An absent one (and one that is no file) says nothing.
      let st = null;
      try { st = fs.statSync(f); } catch { st = null; }
      if (st && st.isFile()) {
        if (st.size > STARTUP_FILE_MAX_BYTES) fromFiles.unsafe.push(`${f} (a shell startup file larger than Kosmos reads, so the plugin folders it may name are not known)`);
        else { try { text = fs.readFileSync(f, 'utf8'); } catch (e) { fromFiles.unsafe.push(`${f} (a shell startup file that could not be read: ${(e && e.code) || e}, so the plugin folders it may name are not known)`); } }
      }
      for (const k of PLUGIN_VARS) {
        if (!text.includes(k)) continue;   // review 2: most files name none of them
        /* Review 13, changed by review 17: an INDENTED assignment (an if-block, a function) is read too, its indent
           stripped, and denied like a top-level one: a conditional plugin-dev export is the likeliest way a person writes
           one, and naming it made every token-only creation fail over a harmless line. At worst this denies a folder the
           condition would not have set. A value it cannot work out is named as any is. A `source`d file stays a stated
           gap (the plan). */
        /* Review 19: an assignment that never enters the shell's environment cannot reach the agent: a prefix assignment
           (`K=$1 claude`, a wrapper function) and a `local K=`. Those lines are left out. A line where export, typeset,
           declare or readonly comes before the K= is always read. */
        const quotedVal = '(?:"[^"]*"|\'[^\']*\'|[^\\s"\';&|])+';
        const prefixRe = new RegExp(`(?:^|[\\s;&|(])${k}=${quotedVal}[ \\t]+[^\\s;&|#)]`);
        const localRe = new RegExp(`\\blocal\\s+(?:[^;&|]*\\s)?${k}=`);
        const declaredRe = new RegExp(`\\b(?:export|typeset|declare|readonly)\\b[^;&|]*\\b${k}=`);
        const environmental = (raw) => declaredRe.test(raw) || !(prefixRe.test(raw) || localRe.test(raw));
        const kept = text.split('\n').filter(environmental);
        const topText = kept.join('\n');
        const deindented = kept.filter((raw) => /^\s+[^\s#]/.test(raw)).map((raw) => raw.replace(/^\s+/, '')).join('\n');
        // Review 4: a quoted ~ is kept literal by the shell and expanded by Claude Code, so it is read here.
        for (let v of [...assignmentsIn(topText, k, { quotedTildeOk: true }), ...assignmentsIn(deindented, k, { quotedTildeOk: true })]) {   // let: a default-if-unset wrapper is unwrapped below
        /* Review 3: the append idiom refers back to the variable itself (`$K:$HOME/x`, `${K:+$K:}...`): every earlier
           value is already gathered and covered, so those parts are dropped. $HOME (balanced braces) is replaced at the
           start of each part. A backtick or any other variable is a value Kosmos cannot work out: named. */
        // Review 5: the prepend form too, `${K:+:$K}` (as PATH is usually extended).
        // Review 11: the default-if-unset idioms, `${K:-x}` and `${K:=x}` (with or without the colon), reduce to x: K's
        // earlier values are already gathered, so only the default is new.
        const dflt = v === null ? null : new RegExp(`^\\$\\{${k}:?[-=]([^}]*)\\}$`).exec(v);
        if (dflt) v = dflt[1];
        const selfRef = new RegExp(`\\$\\{${k}:\\+(?:\\$\\{?${k}\\}?${path.delimiter}|${path.delimiter}\\$\\{?${k}\\}?)\\}`, 'g');
        const plain = v === null ? null : v.replace(selfRef, '').split(path.delimiter)
          .filter((part) => part !== `$${k}` && part !== `\${${k}}`)
          .map((part) => part.replace(/^(?:\$HOME|\$\{HOME\})(?=\/|$)/, () => home)).join(path.delimiter);   // review 21: a function, so a $ in the home is literal
          // Review 9: an unquoted ~user is the shell's to expand, before Claude Code sees it: a folder Kosmos cannot place.
        const tildeUser = plain !== null && plain.split(path.delimiter).some((part) => /^~[^/]/.test(part));
        if (plain === null || plain.includes('$') || plain.includes('`') || tildeUser) { fromFiles.unsafe.push(`${k} (${v === null ? 'a quoted value' : v}, set in ${f}), a plugin folder Kosmos cannot work out`); continue; }
          (fromFiles.vals[k] = fromFiles.vals[k] || []).push(plain);
        }
      }
    }
    if (fileCache) fileCache.set(fileKey, fromFiles);
  }
  configUnsafe.push(...fromFiles.unsafe);
  for (const k of PLUGIN_VARS) if (fromFiles.vals[k]) (pluginVars[k] = pluginVars[k] || []).push(...fromFiles.vals[k]);
  // Review 11's rule for the launch scan: whatever happens in the scan, the rest of the guard is still written, and the
  // guard says it is not whole.
  let startCmds;
  try { startCmds = startcommands.startCommandScripts(dir, { homes: concreteHomes, home, ownHome, platform: deps.platform, managedDir: deps.managedDir, managedPrefsDir: deps.managedPrefsDir, covered: wholeDenied, pluginVars, readCache: deps.launchCache }); } catch (e) { startCmds = { files: [], pluginDirs: [], envPluginDirs: [], unsafe: [`(the commands Claude Code runs at start could not be read: ${(e && e.message) || e})`] }; }
  configUnsafe.push(...startCmds.unsafe);

  /* #5774 route 5: each plugin folder the three variables name (parsed in the scan), denied whole in both layers, as an
     installed plugin's folder is. One too wide to deny (the root, or one holding the home, the agent's folder, the temp
     folder, Kosmos's data or a config home Claude Code writes) or one the rules cannot carry is named. */
  const homeRealP = realOrLeaf(home), dirRealP = realOrLeaf(dir);
  const tmpRealP = realOrLeaf(deps.tmpDir || require('os').tmpdir());   // tests pass deps.tmpDir
  // Review 17: the fixed temp roots are per-run places too (a scratch plugin under /tmp), as the launch scan treats them.
  const tmpRootsP = [tmpRealP, ...(deps.tempRoots || TEMP_ROOTS).map((t) => realOrLeaf(t))];
  const dataRealP = realOrLeaf(dataRoot);   // review 5: the resolved one (production passes no deps.dataRoot)
  /* Review 15: the projects folder too. A plugin folder holding it would take every project's work away, silently; one
     inside it (a plugin developed in a project) is named, as one inside the agent's own folder is. A project kept in a
     folder of the person's own outside it is not known here (a stated gap). Tests pass deps.projectsRoot. */
  let projRealP = null;
  try { projRealP = realOrLeaf(deps.projectsRoot || require('./projects').projectsRoot()); } catch { projRealP = null; }
  const homesRealP = concreteHomes.map((h) => realOrLeaf(h));
  const holdsP = (r, x) => x === r || x.startsWith(r + path.sep);
  // Review 4: bounded like the job homes; past 50 the rest are named (each is a whole-folder rule, never pruned).
  const ENV_PLUGIN_MAX = 50;
  let envPluginTaken = 0;
  /* Review 13: a folder refused as a per-run place (temp) or past the cap: the installed plugins inside it are not
     listed by their versioned names either, which would bring back the pile-up the refusal exists to stop. The guard
     already says it is not whole. A folder refused as too wide is not here: what it holds is still denied by name. */
  const refusedEnv = [];
  /* Review 16: a folder whose real place is read-only (a Nix or home-manager store path, hashed and new at every switch)
     cannot be written by the agent, so it gets no rule by name, which would pile up. A link to one keeps a file-tool rule
     on the link itself (the link sits where a tool could replace it), added to the link-only folders below. */
  const envReadOnly = deps.readOnlyTarget || isReadOnlyTarget;
  const envEditOnlyLinks = [];
  for (const d of new Set(startCmds.envPluginDirs || [])) {
    if (coveredWhole(d)) continue;   // review 5: before the count, so covered folders do not spend the budget
    if (ruleHasPatternChar(`Edit(${ruleAbs(d)}/**)`)) { configUnsafe.push(`${d} (a plugin folder a Claude Code variable names, whose path the permission rules cannot carry)`); continue; }
    const r = realOrLeaf(d);
    // Review 7: one INSIDE the agent's own folder (a plugin it is developing) is named, not denied whole, as an installed
    // plugin there is: denying it would take the agent's own work away.
    // Review 12: a "$" in it means a variable Claude Code did not expand (a settings env value is taken literally).
    if (projRealP && r.startsWith(projRealP + path.sep)) { configUnsafe.push(`${d} (a plugin folder a Claude Code variable names, inside the projects folder, so Kosmos does not deny it whole: it would take a project's work away)`); continue; }
    if (r.startsWith(dirRealP + path.sep)) { configUnsafe.push(`${d} (a plugin folder a Claude Code variable names, inside the agent's own folder, so Kosmos does not deny it whole${d.includes('$') ? '; it has a $ in it: Claude Code does not expand variables in a settings env value, so it reads as a folder under the agent\'s own' : ''})`); continue; }
    // Review 8: one inside the temp folder is a per-run place: its rule would pile up at every refresh (never pruned).
    if (tmpRootsP.some((t) => r.startsWith(t + path.sep))) { refusedEnv.push(d, r); configUnsafe.push(`${d} (a plugin folder a Claude Code variable names, inside the temp folder: a per-run place Kosmos does not deny by name)`); continue; }
    if (r === path.parse(r).root || holdsP(r, homeRealP) || holdsP(r, dirRealP) || tmpRootsP.some((t) => holdsP(r, t)) || holdsP(r, dataRealP) || (projRealP && holdsP(r, projRealP)) || homesRealP.some((h) => holdsP(r, h))) { configUnsafe.push(`${d} (a plugin folder a Claude Code variable names, too wide to deny: it holds the home, the agent's own folder, the temp folder, Kosmos's data, the projects folder or a config home)`); continue; }
    // Review 9: counted after the refusals, as the job homes are, so a refused folder spends none of the budget.
    if (envReadOnly(r)) { refusedEnv.push(d, r); if (r !== path.resolve(d)) envEditOnlyLinks.push(d); continue; }
    /* Review 19: one whose real place is in a Homebrew Cellar or Caskroom, or a store (versioned: new at every upgrade), is
       covered by that folder's ONE stable rule, as part 2 does for a startup link; the link itself keeps a file-tool
       rule. A stable folder holding the home or the agent's own folder is named instead. */
    const stP = stableRootOf(deps.storeRoots || STORE_ROOTS, r);
    if (stP) {
      if (stP === path.parse(stP).root || holdsP(stP, homeRealP) || holdsP(stP, dirRealP)) { configUnsafe.push(`${d} (a plugin folder a Claude Code variable names, in ${stP}, a folder too wide to deny: it holds the home or the agent's own folder)`); continue; }
      if (r !== path.resolve(d)) envEditOnlyLinks.push(d);
      if (!pluginDirs.includes(stP)) { pluginDirs.push(stP); wholeDenied.push(stP); }
      continue;
    }
    // Review 13: past the cap the loop goes on (each refused folder is recorded), and the cap is named once.
    if (++envPluginTaken > ENV_PLUGIN_MAX) { refusedEnv.push(d, r); if (envPluginTaken === ENV_PLUGIN_MAX + 1) configUnsafe.push(`plugin folders Claude Code variables name (more than ${ENV_PLUGIN_MAX}), so some are not denied`); continue; }
    const both = withTarget(d, configUnsafe);
    pluginDirs.push(...both);
    wholeDenied.push(...both);
  }
  // Route 5 review 9: the installed plugins AFTER the folders the variables name, so one inside a folder now denied whole
  // (a cache's <cache>/<marketplace>/<plugin>/<version>) is covered by it, not listed by its versioned name, which would
  // pile up at every update. A refused folder (too wide, temp, inside the agent, past the cap) covers nothing.
  for (const d of startCmds.pluginDirs) {
    if (coveredWhole(d)) continue;
    const dr = realOrLeaf(d);
    if (refusedEnv.some((x) => d === x || dr === x || d.startsWith(x + path.sep) || dr.startsWith(x + path.sep))) continue;   // reviews 13 and 19 (the folder itself too)
    if (ruleHasPatternChar(`Edit(${ruleAbs(d)}/**)`)) { configUnsafe.push(`${d} (an installed plugin's folder, whose path the permission rules cannot carry)`); continue; }
    const both = withTarget(d, configUnsafe);
    pluginDirs.push(...both);
    wholeDenied.push(...both);   // review 9: a script inside it needs no rule of its own
  }
  /* Review 9: a target the user cannot write (a read-only store such as /nix/store, whose hashed names change at every
     home-manager switch, or a root-owned file) protects nothing and would only pile up in lists that never shrink. A
     path that is not there yet is kept: the agent could create it. */
  /* Review 13: "cannot write" means truly read-only: not writable now, and in a folder this user cannot write (a replace
     by rename needs only that); review 15 dropped the owner test. Tests pass deps.readOnlyTarget. */
  const readOnlyTarget = deps.readOnlyTarget || isReadOnlyTarget;
  const writableOrAbsent = (p) => !readOnlyTarget(p);
  /* Review 10: the LINK itself is always kept (it sits in a folder the user can write, so a tool could replace it);
     only its target is judged, and before withTarget, so a read-only target is never named as uncarriable either. */
  /* A link whose target is read-only goes to the FILE TOOLS only, by its own path: the sandbox side resolves a path to
     its target (realOrLeaf), which would put the hashed store path back into denyWrite, and the shell can write
     neither the home folder nor that target anyway. */
  /* Review 11: "linked" means a link ANYWHERE on the path (a Stow-folded ~/.config, a linked ZDOTDIR folder), judged by
     where the path really resolves, not by the leaf alone; and the path itself is always kept (a read-only ~/.bashrc
     still sits in a folder the user can write). Only a resolved TARGET is judged for writability. */
  const editOnlyLinks = [];
  const editOnlyLinkDirs = [...envEditOnlyLinks];   // review 16: links to read-only plugin folders the variables name
  const storeHits = new Set();
  /* Review 22: a Cellar- or store-shaped folder that holds the home or the agent's own folder (a person's own folder named
     Cellar) is named, never denied whole, as the folder scan's tooBroad does. */
  const homeR = realOrLeaf(home);
  const agentR = realOrLeaf(dir);
  const holds = (r, x) => x === r || x.startsWith(r + path.sep);
  const tooWide = (r) => r === path.parse(r).root || holds(r, homeR) || holds(r, agentR);
  const linkAware = (dirs) => (p) => {
    // Review 22: a DANGLING link resolves to where it points (danglingTarget), as withTarget does; realOrLeaf alone
    // keeps a dangling leaf's own name, which read as "not a link" and left its target, which the agent could create, uncovered.
    let real;
    try { real = fs.realpathSync.native(p); } catch { real = realOrLeaf(danglingTarget(p)); }
    if (real === path.resolve(p)) return [p];
    // Review 18: every replaceable link on the way, file tools only. Review 21: one in a Cellar or store, by its stable rule.
    for (const h of chainHops(p)) {
      const r = stableRootOf(deps.storeRoots || STORE_ROOTS, h);
      if (r && !tooWide(r)) storeHits.add(r); else editOnlyLinks.push(h);
    }
    if (!writableOrAbsent(real)) { (dirs ? editOnlyLinkDirs : editOnlyLinks).push(p); return []; }
    // Review 17: a writable target in a store: the link for the file tools, the store by one stable rule (both layers).
    const st = stableRootOf(deps.storeRoots || STORE_ROOTS, real);
    if (st && tooWide(st)) { configUnsafe.push(`${p} (it links into ${st}, a folder too wide to deny: it holds the home or the agent's own folder)`); (dirs ? editOnlyLinkDirs : editOnlyLinks).push(p); return []; }
    if (st) { (dirs ? editOnlyLinkDirs : editOnlyLinks).push(p); storeHits.add(st); return []; }
    return withTarget(p, configUnsafe);
  };
  const shellStartFiles = [...new Set(shellStart.files.flatMap(linkAware(false)))];
  const shellStartDirs = [...new Set([...shellStart.dirs.flatMap(linkAware(true)), ...storeHits])];
  editOnlyLinks.push(...(shellStart.hops || []));
  /* Review 19: a target found inside a startup folder, or a link on the way, whose path the rule syntax cannot carry is
     NAMED and left out of the file tools' rules, as withTarget does for a dotfile (review 5); left to the generic drop
     below, it stops the whole guard being written and blames the agent's folder. The sandbox list keeps it. When the
     home itself cannot be carried, the generic message is the right one, so nothing is named here. */
  const homeCarries = !ruleHasPatternChar(`Edit(${ruleAbs(home)}/**)`);
  const carries = (what) => (p) => {
    if (!homeCarries || !ruleHasPatternChar(`Edit(${ruleAbs(p)}/**)`)) return true;
    configUnsafe.push(`${p} (${what}, a path the permission rules cannot carry)`);
    return false;
  };
  const shellEditFiles = shellStartFiles.filter(carries('a shell startup file or where its link leads'));
  const shellEditDirs = shellStartDirs.filter(carries('a shell startup folder or where its link leads'));
  const linkEditFiles = [...new Set(editOnlyLinks)].filter(carries('a link on the way to a shell startup file'));
  const linkEditDirs = [...new Set(editOnlyLinkDirs)].filter(carries('a link on the way to a shell startup folder'));
  // Review 21: the completion-dump globs too, judged by their folder (a ZDOTDIR under ~/Dropbox (Personal)).
  const shellEditGlobs = shellStart.globs.filter((g) => carries('a folder of zsh startup files')(path.dirname(g)));
  const commandScripts = [];
  for (const f of startCmds.files) {
    if (coveredWhole(f)) continue;
    if (ruleHasPatternChar(`Edit(${ruleAbs(f)})`)) {
      let there = false;
      try { fs.lstatSync(f); there = true; } catch { there = false; }
      // Review 3: also when it is named where something runs, though not there yet (the agent could create it).
      if (there || (startCmds.runFiles || []).includes(f)) configUnsafe.push(`${f} (a script a start-time command runs, whose path the permission rules cannot carry)`);
      continue;
    }
    commandScripts.push(...withTarget(f, configUnsafe));
  }
  /* Review 8: SIBLING agents' folders (the agent folder's own parent, every other agent in it): the same server,
     instruction and .claude members, which Claude Code reads when that agent starts. One mid-path glob per member (the
     #4752 rule shape, measured), to the file tools; on macOS, by default, the shell cannot write there. Each glob also
     matches the agent's OWN folder (a rule cannot except one folder), so only members safe to deny there are listed:
     its own CLAUDE.md, CLAUDE.local.md and AGENTS.md are denied by it, the safe direction (Kosmos writes the first, and
     none is the agent's to rewrite). Review 9: NOT the memory folders, which the agent's subagents write in its own
     .claude; a sibling's memory is a stated gap. Siblings are covered by the folder's given path only: a sibling that is
     a link, or the agents' folder reached by another path, is a stated gap. Review 11: only when the agent's folder IS
     in the agents' folder: a connected agent's recorded folder can be any folder (a repo in ~/work), whose neighbours
     are not agents, and denying them would refuse ordinary work there. */
  const siblingBase = path.dirname(path.resolve(dir));
  let workersRoot = null;
  // Review 13: a lookup that fails is named, never a silent loss of the sibling rules.
  try { workersRoot = path.resolve(deps.workersRoot !== undefined ? deps.workersRoot : create.workersDir()); } catch (e) { workersRoot = null; configUnsafe.push(`the agents' folder (it could not be worked out: ${(e && e.message) || e}), so sibling agents are not covered`); }
  const sameDir = (a, b) => { if (!a || !b) return false; if (a === b) return true; try { return fs.realpathSync.native(a) === fs.realpathSync.native(b); } catch { return false; } };
  const siblingRules = !sameDir(siblingBase, workersRoot) ? [] : ruleHasPatternChar(`Edit(${ruleAbs(siblingBase)}/**)`) ? (configUnsafe.push(`${siblingBase} (the agents' folder, whose path the permission rules cannot carry)`), []) : [
    ...PROJECT_START_FILES.map((f) => `Edit(${ruleAbs(path.join(siblingBase, '*', f))})`),
    ...CONFIG_HOME_CODE_DIRS.map((x) => `Edit(${ruleAbs(path.join(siblingBase, '*', '.claude', x))}/**)`),
  ];
  /* #5774 route 3: the files Claude Code's instruction files IMPORT (`@path`), read as instructions at every start
     wherever they sit. The roots are the instruction files the guard already treats as start-time: each config home's,
     each folder above the agent's, the agent's own (denied to it, so what they pull in is too), each sibling agent's
     when the agent is in the agents' folder, and the managed one. Both layers, links followed, as the command scripts
     above. A target inside a folder denied whole is left to that rule; one the rule syntax cannot carry is named when it
     exists and skipped when absent (a word that only looks like an import is far likelier). See engine/startimports.js. */
  // Review 1: every .md under a rules folder, at any depth (Claude Code's walk has no cap); each folder once, so a link
  // cycle ends.
  // Review 3: a walk bounded in folders visited, across all rules folders; one cut short is named.
  const mdBudget = { n: deps.rulesWalkBudget || 5000, out: false };   // tests pass a small one
  const mdUnder = (d, seen = new Set()) => {
    let out = [];
    let key = d;
    try { key = fs.realpathSync.native(d); } catch { return out; }
    if (seen.has(key)) return out;
    seen.add(key);
    if (--mdBudget.n < 0) { mdBudget.out = true; return out; }
    let names = [];
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return out; }
    for (const n of names) {
      const p = path.join(d, n.name);
      let isDir = n.isDirectory(), isFile = n.isFile();
      if (n.isSymbolicLink()) { try { const st = fs.statSync(p); isDir = st.isDirectory(); isFile = st.isFile(); } catch { /* dangling */ } }
      if (isFile && n.name.endsWith('.md')) out.push(p);
      else if (isDir) out = out.concat(mdUnder(p, seen));
    }
    return out;
  };
  const topRoots = (d) => ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md'].map((f) => path.join(d, f));
  const dotClaudeRoots = (d) => [...['CLAUDE.md', 'AGENTS.md'].map((f) => path.join(d, '.claude', f)), ...mdUnder(path.join(d, '.claude', 'rules'))];
  const projectRoots = (d) => [...topRoots(d), ...dotClaudeRoots(d)];
  let siblings = [];
  if (siblingRules.length) { try { siblings = fs.readdirSync(siblingBase, { withFileTypes: true }).filter((n) => n.isDirectory()).map((n) => path.join(siblingBase, n.name)); } catch { siblings = []; } }
  const md0 = deps.managedDir !== undefined ? deps.managedDir : startcommands.managedDir(deps.platform);
  const importRoots = [
    ...concreteHomes.flatMap((h) => [path.join(h, 'CLAUDE.md'), path.join(h, 'AGENTS.md'), ...mdUnder(path.join(h, 'rules'))]),
    /* Review 1: the agent's OWN folder only when its own instruction files are denied to it, which is when it is in the
       agents' folder (the sibling globs match it). A connected agent's folder is its own repo: its CLAUDE.md is its
       own to edit, so denying what it imports (@README.md) would refuse ordinary work and protect nothing. */
    ...ancestorsOf(dir).filter((d) => siblingRules.length || (d !== path.resolve(dir) && d !== ownReal)).flatMap(projectRoots),
    // Review 3: the agent's own .claude members (CLAUDE.md, AGENTS.md, rules) are denied to it in every case, so what they import is too.
    ...dotClaudeRoots(dir),
    ...siblings.flatMap(projectRoots),
    ...(md0 ? [path.join(md0, 'CLAUDE.md'), ...mdUnder(path.join(md0, '.claude', 'rules'))] : []),   // review 3: the managed rules too
  ];
  if (mdBudget.out) configUnsafe.push('the rules folders Claude Code reads (more folders than Kosmos follows), so some imports are not denied');
  /* Review 9: whatever happens in the import scan, the rest of the guard is still written and the guard says it is not
     whole, as the start-command and launch scans do. */
  let imported = { files: [], unsafe: [] };
  try { imported = startimports.importTargets(importRoots, { home }); } catch (e) { imported = { files: [], unsafe: [`(the files Claude Code's instruction files import could not be read: ${(e && e.message) || e})`] }; }
  configUnsafe.push(...imported.unsafe);
  /* Review 9: an import path is carriable only if it has NO rule-syntax character at all. ruleHasPatternChar lets the
     guard's OWN glob shapes through (a trailing double or single star, a mid-path star folder, a trailing dot-star), so `@src/**` in an
     instruction file became a live wildcard denying a whole tree, in every agent's folder, never pruned; Claude Code
     only ever reads a literal file of that name. */
  const IMPORT_RULE_SYNTAX = /[*?[\]{}()!\\]/;
  /* #5664: on Windows the backslash is the path separator, which no name can hold, so it is tested in the form the rule
     is written in (ruleAbs turns it into a slash); tested raw, every Windows path read as one the rules cannot carry. */
  const importWin = (deps.platform || process.platform) === 'win32';
  const importBad = (p, rule) => IMPORT_RULE_SYNTAX.test(importWin ? String(p).replace(/\\/g, '/') : p) || ruleHasPatternChar(rule);
  const importFiles = [];
  /* A target inside an agent's folder in the agents' folder (Kosmos's own instruction files say "@-mention", which
     Claude Code reads as an import of <agent>/-mention) gets ONE mid-path glob per name, as the sibling members above
     do: a name per agent would grow with every agent and spend the profile's size. File tools only, as those are; the
     glob matches the agent's own folder too, the safe direction. */
  const importGlobs = new Set();
  const siblingReal = (() => { try { return fs.realpathSync.native(siblingBase); } catch { return siblingBase; } })();
  const inAgentFolder = (f) => {
    if (!siblingRules.length) return null;
    for (const base of [siblingBase, siblingReal]) {
      const rel = path.relative(base, f);
      const parts = rel.split(path.sep);
      if (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel) && parts.length >= 2) return path.join(...parts.slice(1));
    }
    return null;
  };
  // One the rules cannot carry: named when it exists, skipped when absent.
  const uncarriedImport = (f) => {
    let there = false;
    try { fs.lstatSync(f); there = true; } catch { there = false; }
    if (there) configUnsafe.push(`${f} (a file an instruction file imports, whose path the permission rules cannot carry)`);
  };
  /* Review 2: a target, or where it leads, in a read-only store is not listed (nothing can write it, and its hashed name
     would pile up); one in a writable store or a Homebrew Cellar gets that folder's one stable rule (both layers), as the
     shell startup files' do. Otherwise the target and where it leads, links followed. */
  const importStableDirs = new Set();
  const importLinks = [];   // a link to a read-only or store target: the link itself, file tools only (as editOnlyLinks)
  const outsideAgentsHop = (h) => {
    const r = stableRootOf(deps.storeRoots || STORE_ROOTS, h);
    if (r && !tooWide(r) && !importBad(r, `Edit(${ruleAbs(r)}/**)`)) importStableDirs.add(r); else importLinks.push(h);
  };
  const outsideAgents = (f) => {
    if (coveredWhole(f)) return;
    if (importBad(f, `Edit(${ruleAbs(f)})`)) { uncarriedImport(f); return; }
    // Review 4: every replaceable link on the way (part 2's chainHops), file tools only; one in a store or Cellar by its rule.
    for (const h of chainHops(f)) outsideAgentsHop(h);
    let real;
    try { real = fs.realpathSync.native(f); } catch { real = realOrLeaf(danglingTarget(f)); }
    // Only a link at the LEAF can be replaced by a file; a path under a linked folder is the same file as its real one.
    let linked = false;
    try { linked = fs.lstatSync(f).isSymbolicLink(); } catch { linked = false; }
    if (readOnlyTarget(real)) { if (linked) importLinks.push(f); return; }   // the link itself can still be replaced
    const st = stableRootOf(deps.storeRoots || STORE_ROOTS, real);
    if (st && !tooWide(st)) { importStableDirs.add(st); if (linked) importLinks.push(f); return; }
    // Review 3: a store-shaped folder too wide to deny (it holds the home or the agent) is named, as linkAware does.
    if (st) { configUnsafe.push(`${f} (an import that leads into ${st}, a folder too wide to deny: it holds the home or the agent's own folder)`); if (linked) importLinks.push(f); return; }
    importFiles.push(...withTarget(f, configUnsafe));
  };
  /* Review 9: a name that is a FOLDER in any agent's folder (`@src` in prose) is not a file Claude Code reads there, and
     an Edit rule on it would cover the whole folder in every agent's folder: skipped. */
  const agentDirCache = new Map();
  const agentDirNamed = (rest) => {
    if (!agentDirCache.has(rest)) agentDirCache.set(rest, [path.resolve(dir), ...siblings].some((a) => { try { return fs.statSync(path.join(a, rest)).isDirectory(); } catch { return false; } }));
    return agentDirCache.get(rest);
  };
  for (const f of imported.files) {
    if (coveredWhole(f)) continue;
    const rest = inAgentFolder(f);
    if (rest !== null) {
      if (agentDirNamed(rest)) { /* a folder in some agent's folder: Claude Code reads files only, and a rule would cover the folder */ }
      else if (!importBad(rest, `Edit(${ruleAbs(path.join(siblingBase, 'x', rest))})`)) importGlobs.add(`Edit(${ruleAbs(path.join(siblingBase, '*', rest))})`);
      else uncarriedImport(f);
      // Review 2: the glob names the path as written; one that leads elsewhere (a link, or under a linked folder) has
      // that place denied too, as any target is. Inside the agents' folder again, its own glob.
      let real;
      try { real = fs.realpathSync.native(f); } catch { real = realOrLeaf(danglingTarget(f)); }
      if (real !== path.resolve(f)) {
        // Review 7: the links on the way too (a hop outside the agents' folder by name, one inside by its glob).
        for (const h of chainHops(f)) {
          const restH = inAgentFolder(h);
          if (restH === null) outsideAgentsHop(h);
          else if (!importBad(restH, `Edit(${ruleAbs(path.join(siblingBase, 'x', restH))})`)) importGlobs.add(`Edit(${ruleAbs(path.join(siblingBase, '*', restH))})`);
          else uncarriedImport(h);
        }
        const rest2 = inAgentFolder(real);
        if (rest2 === null) outsideAgents(real);
        else if (agentDirNamed(rest2)) { /* a folder, as above */ }
        else if (!importBad(rest2, `Edit(${ruleAbs(path.join(siblingBase, 'x', rest2))})`)) importGlobs.add(`Edit(${ruleAbs(path.join(siblingBase, '*', rest2))})`);
        else uncarriedImport(real);   // review 7: named, never silently dropped
      }
      continue;
    }
    outsideAgents(f);
  }
  /* Review 5: a link on the way, or a store reached through one, can sit where the rule syntax cannot carry it (a
     ~/Dropbox (Personal) folder) even when the import's own path can: named here, as `carries` does for the shell
     startup files, so the generic drop never stops the whole guard and blames the agent's folder. */
  const importCarries = (what, rule) => (x) => {
    if (!importBad(x, rule(x))) return true;
    configUnsafe.push(`${x} (${what}, a path the permission rules cannot carry)`);
    return false;
  };
  const importLinksOk = [...new Set(importLinks)].filter(importCarries('a link on the way to a file an instruction file imports', (x) => `Edit(${ruleAbs(x)})`));
  const importStableOk = [...importStableDirs].filter(importCarries('a store or Cellar a file an instruction file imports leads into', (x) => `Edit(${ruleAbs(x)}/**)`));
  // Permission-layer Edit denies: the concrete homes above, plus a ~/.claude-* glob for a home made later.
  const editTargets = [...settingsFiles.map((p) => ({ f: p })), { f: path.join(home, '.claude-*', 'settings.json') }, { f: path.join(home, '.claude-*', 'settings.local.json') },
    ...configStartFiles.flatMap((p) => withTarget(p, configUnsafe)).map((p) => ({ f: p })), ...[...new Set(commandScripts)].map((p) => ({ f: p })), ...shellEditFiles.map((p) => ({ f: p })), ...linkEditFiles.map((p) => ({ f: p })), ...[...new Set(importFiles)].map((p) => ({ f: p })), ...importLinksOk.map((p) => ({ f: p })), ...CLAUDE_GLOBAL_CONFIG_SUFFIXES.map((sfx) => ({ f: path.join(home, '.claude-*', `.claude${sfx}.json`) })),
    { f: path.join(home, '.claude-*', '.config.json') }, ...[...new Set(ancestorFiles)].map((p) => ({ f: p }))];
  // #4491 review: the token paths, their temp copy and the token-only list are write-denied as well as
  // read-denied (Claude Code's Edit rule covers every file-writing tool), and in the sandbox denyWrite below (the
  // registry's own path there; its temp and lock names by the permission-layer .* glob only).
  const listFile = require('./sendertoken').tokenOnlyFile();
  const guardRecord = guardStateDir(deps);
  // #4491 re-review (independent): the gate's list of worlds comes from the worlds registry, so the
  // registry (and its temp and lock names) is write-denied too, and every world's store gets a glob, so a world
  // added after this was written is covered as well. The `*` mid-path is the guide's rule shape (#4752, measured
  // refused on Claude Code 2.1.285).
  const worldRules = [];
  const worldWrites = [];
  try {
    const base = deps.worldsBase !== undefined ? deps.worldsBase : guideWorldsBase();
    if (base) {
      const worlds = deps.worlds || require('./worlds');
      const reg = worlds.registryPath(base);
      worldRules.push(`Edit(${ruleAbs(reg)})`, `Edit(${ruleAbs(path.join(base, '.' + path.basename(reg)))}.*)`);
      worldWrites.push(reg);
      const worldsDir = path.join(base, worlds.WORLDS_SUBDIR);
      for (const leaf of [store.APP, store.LEGACY_APP]) {
        for (const verb of ['Read', 'Edit']) {
          worldRules.push(`${verb}(${ruleAbs(worldsDir)}/*/${leaf}/${tokenFile})`, `${verb}(${ruleAbs(worldsDir)}/*/${leaf}/.${tokenFile}.*)`);
        }
      }
    }
  } catch { rootsMissed.push('the worlds registry'); }
  // #4491 (post-rebase review): the undo copy store (engine/undo.js, #5153) holds copies of files the board read for an
  // agent, so it is read-denied (a copy there must not be readable by the agent's shell) and write-denied (restore
  // writes its records back out).
  const undoDirs = tokenRoots.flatMap((r) => [path.join(r, 'undo'), path.join(r, 'undo-saved')]);
  // Review 15: other agents' sender tokens (a token-only agent's own comes in its environment, KOSMOS_AGENT_TOKEN, and
  // only the board reads this folder), and undo's on/off switch file, which turning off deletes every kept copy.
  const tokenDirs = tokenRoots.map((r) => path.join(r, 'sendertokens'));
  const undoSwitches = tokenRoots.map((r) => path.join(r, 'undo.json'));
  // Review 11: whatever happens in the scan, the rest of the guard is still written, and the guard says it is not whole.
  let launch;
  try { launch = launchPathDirs(dir, deps); } catch (e) { launch = { dirs: [], aliases: [], files: [], linkNames: [], unsafe: ['(the launch folders could not be worked out: ' + ((e && e.message) || e) + ')'] }; }
  const deny = [
    ...tokenPaths.map((p) => `Read(${ruleAbs(p)})`),
    ...undoDirs.map((d) => `Read(${ruleAbs(d)}/**)`),
    ...undoDirs.map((d) => `Edit(${ruleAbs(d)}/**)`),   // review 2: a forged record there is what restore writes out
    ...tokenDirs.map((d) => `Read(${ruleAbs(d)}/**)`),
    ...tokenDirs.map((d) => `Edit(${ruleAbs(d)}/**)`),
    ...undoSwitches.map((f) => `Edit(${ruleAbs(f)})`),
    ...tokenTmps.map((p) => `Read(${ruleAbs(p)}.*)`),
    ...tokenPaths.map((p) => `Edit(${ruleAbs(p)})`),
    ...tokenTmps.map((p) => `Edit(${ruleAbs(p)}.*)`),
    `Edit(${ruleAbs(listFile)})`,
    // #5668 review 1: the records the agents' pages read, so an agent cannot hide its notice. Like its siblings here, a data
    // root with a pattern character drops this rule, and the guard then says it is not whole.
    `Edit(${ruleAbs(guardRecord)}/**)`,
    ...worldRules,
    // #4475: another agent's token waiting in the launch hand-off, and the records the board trusts about who made and
    // who ended which agent (the sender-token folders themselves are tokenDirs, above). The launch hand-off's Read
    // rules are added after the filter below, as the launch folders' are.
    ...trustedFiles.map((p) => `Edit(${ruleAbs(p)})`),
    ...trustedDirs.map((d) => `Edit(${ruleAbs(d)}/**)`),   // kosmos#5208
    ...trustedDirs.map((d) => `Edit(${ruleAbs(d)})`),      // the folder path itself too: /** matches only what is inside it
    ...editTargets.map((t) => `Edit(${ruleAbs(t.f)})`),
    ...pluginDirs.map((d) => `Edit(${ruleAbs(d)}/**)`),   // #5516 part 2
    ...shellEditDirs.map((d) => `Edit(${ruleAbs(d)}/**)`),   // #5774 part 2: fish's folder, read whole
    ...linkEditDirs.map((d) => `Edit(${ruleAbs(d)}/**)`),   // review 11: a linked folder whose target is read-only
    ...shellEditGlobs.map((g) => `Edit(${ruleAbs(g)})`),   // review 1: zsh's completion dump; the shell cannot write there anyway
    ...[...new Set(ancestorDirs)].map((d) => `Edit(${ruleAbs(d)}/**)`),
    ...importStableOk.map((d) => `Edit(${ruleAbs(d)}/**)`),   // #5774 route 3 review 2: a store or Cellar an import is in
    ...siblingRules,
    ...importGlobs,   // #5774 route 3: imports inside the agents' folders, one glob per name
    ...[...CONFIG_HOME_CODE_DIRS, ...OTHERS_MEMORY_DIRS].map((d) => `Edit(${ruleAbs(path.join(home, '.claude-*', d))}/**)`),   // review 9: memory for a later home too
    ...CONFIG_HOME_CODE_FILES.map((f) => `Edit(${ruleAbs(path.join(home, '.claude-*', f))})`),
    /* Reviews 3 and 4: the code and instruction members of the agent's OWN .claude (its project agents, commands,
       skills, workflows and the rest), to the file tools, by the same list as a config home's; NOT the folder whole,
       so its plans and worktrees stay writable. The sandbox layer denies the folder whole (settingsDir); Kosmos's own
       writes there are the board's process. */
    ...CONFIG_HOME_CODE_DIRS.map((d) => `Edit(${ruleAbs(path.join(settingsDir, d))}/**)`),
    ...CONFIG_HOME_CODE_FILES.map((f) => `Edit(${ruleAbs(path.join(settingsDir, f))})`),
  ];
  /* #5516 (review 3): the launch folders' file-tool rules are kept OUT of the filter below. A launch folder whose path
     has a rule-pattern character (an installed "App (Beta)") must not stop the WHOLE guard from being written: its rule
     is left out and the folder reported in launchUnsafe (the guard then says it is not whole), while the sandbox layer
     still carries its concrete path (launchDirs, below). */
  const launchRules = [];
  const launchUnsafe = [...launch.unsafe];   // a copy: launchPathDirs caches its answer for the whole refresh pass
  for (const d of [...launch.dirs, ...(launch.aliases || [])]) {
    const r = `Edit(${ruleAbs(d)}/**)`;
    if (ruleHasPatternChar(r)) launchUnsafe.push(`${d} (its path has a character the permission rules cannot carry)`);
    else launchRules.push(r);
  }
  // Review 15: links denied by their own name, to the file tools only (see launchPathDirs).
  for (const l of launch.linkNames || []) {
    const r = `Edit(${ruleAbs(l)})`;
    if (ruleHasPatternChar(r)) launchUnsafe.push(`${l} (its path has a character the permission rules cannot carry)`);
    else launchRules.push(r);
  }
  for (const f of launch.files || []) {
    const r = `Edit(${ruleAbs(f)})`;
    if (ruleHasPatternChar(r)) launchUnsafe.push(`${f} (its path has a character the permission rules cannot carry)`);
    else launchRules.push(r);
  }
  /* #4475: the launch hand-off folders' Read rules take the same route. One of them is under the app folder, and an
     app folder with a pattern character ("Kosmos (1)") must not stop the whole guard: its rule is left out and named in
     launchUnsafe, while the sandbox's denyRead still carries the concrete path. Kept out of launchRules, whose record
     a launch prunes. */
  const secretRules = [];
  for (const d of launchSecretDirs) {
    const r = `Read(${ruleAbs(d)}/**)`;
    if (ruleHasPatternChar(r)) launchUnsafe.push(`${d} (its path has a character the permission rules cannot carry)`);
    else secretRules.push(r);
  }
  /* #4491 review 14: a path with a character the rule syntax reads as a pattern (the guide's #4752 RULE_SYNTAX) would
     misparse the rule, or make Claude Code reject the whole file. Such a rule is dropped and said on the board log; the
     sandbox layer still carries the concrete path. The globs this function adds itself are taken out before testing. */
  let tokenRuleDropped = false;
  const safeDeny = deny.filter((r) => {
    if (!ruleHasPatternChar(r)) return true;
    process.stderr.write(`#4491: no rule ${r}: its path has a character the rule syntax reads as a pattern\n`);
    tokenRuleDropped = true;   // reviews 16 and 17: ANY dropped rule leaves part of the guard out (a token read, or its own self-protection)
    return false;
  });
  safeDeny.push(...launchRules, ...secretRules);
  /* #5663: the record of the launch rules this guard wrote at launches, so a launch can prune the ones whose paths are
     gone (deny lists only grew before: every upgrade added versioned paths for good). It sits in the agent's .claude
     folder, which the sandbox denies WRITES to, and the file tools are denied it here, so the agent cannot rewrite
     what gets pruned (reading it is harmless). */
  const launchRecord = path.join(settingsDir, LAUNCH_RECORD_FILE);
  const recordRule = `Edit(${ruleAbs(launchRecord)})`;
  if (!ruleHasPatternChar(recordRule)) safeDeny.push(recordRule);
  else tokenRuleDropped = true;   // #5663 review 4: its own self-protection, so not whole, as reviews 16 and 17 rule
  return { deny: safeDeny, tokenRuleDropped, rootsMissed, settingsDir, tokenPaths, tokenTmps, settingsFiles, configStartFiles, commandScripts: [...new Set(commandScripts)], importFiles: [...new Set(importFiles)], importStableDirs: [...importStableDirs], shellStartFiles,   /* the sandbox carries any path, so it keeps every one */ shellStartDirs, pluginDirs, configUnsafe, listFile, guardRecord, worldWrites, undoDirs, tokenDirs, launchSecretDirs, trustedFiles, trustedDirs, undoSwitches, launchDirs: launch.dirs, launchFiles: launch.files || [], launchUnsafe, launchRules, launchRecord, launchKnown: deps.atLaunch === true && !!launch.paneKnown };   // review 14: a launch says so (refreshTokenOnlyGuards({ only })); an inherited env var never makes one
}

/* #5668: the last guard run per agent, so the board can say on the agent's page when a token-only agent's guard is not
   whole or past the sandbox size. Written by each launch through the supervisor (a separate process) and by creation;
   a board start creates a line, or replaces only the part of one it is the authority on (#5516 part 2: see
   guardTokenOnlyFolder). Read by the board, never recomputed per request (a run scans the PATH). One file per agent in
   one folder (review 2): a run writes only its own agent's file, so a run for one agent never writes over another's.
   For the same agent, a board start reads the line and then writes it, so a launch that writes in between is replaced
   until the next launch (a stated residual). */
const GUARD_STATE_DIR = 'token-only-guard';
/* The not-whole reason that depends on the PATH the run measured (a launch's pane PATH, or the board's own). Named once,
   where it is said and where a board start tells it apart (review 9). */
const LAUNCH_PATH_REASON = 'the PATH this agent starts with has an entry Kosmos could not cover';
// #5664: on Windows Claude Code has no sandbox, so the guard's rules bind its file tools only.
const WIN_SHELL_REASON = 'on Windows its shell is not sandboxed, so it is kept from the token in its file tools only';
// #5664: the Windows wording of the PATH part (nothing on that PATH was looked at, so it names no entry).
const WIN_PATH_REASON = 'on Windows Kosmos does not yet cover the programs this agent starts from';
// #5664: launchPathDirs' own marker on Windows (the page says WIN_PATH_REASON instead; this tells it apart from other entries).
const WIN_LAUNCH_SENTENCE = 'on Windows Kosmos does not cover the folders on this PATH yet';
function guardStateDir(deps = {}) { return path.join(deps.dataRoot || store.ROOT, GUARD_STATE_DIR); }
function guardStateFileFor(agentName, deps) { return path.join(guardStateDir(deps), encodeURIComponent(agentName) + '.json'); }
// The one test of a usable line (review 8), for the board's read and for the board start's replace alike.
function guardLineOf(text) {
  try { const j = JSON.parse(text); return j && typeof j === 'object' && !Array.isArray(j) && typeof j.ok === 'boolean' ? j : null; } catch { return null; }
}
function readableGuardLine(file) {
  try { return guardLineOf(fs.readFileSync(file, 'utf8')) !== null; } catch { return false; }
}
function readGuardState(deps = {}) {
  const out = {};
  let names;
  try { names = fs.readdirSync(guardStateDir(deps)); } catch { return out; }
  for (const f of names) {
    if (!f.endsWith('.json')) continue;
    let name;
    try { name = decodeURIComponent(f.slice(0, -5)); } catch { continue; }
    try {
      const j = guardLineOf(fs.readFileSync(path.join(guardStateDir(deps), f), 'utf8'));
      if (j) out[name] = j;
    } catch { /* unreadable: as if never recorded */ }
  }
  return out;
}
function forgetGuardState(agentName, deps = {}) {
  try { fs.unlinkSync(guardStateFileFor(agentName, deps)); } catch { /* none */ }
}
function pruneGuardState(keepNames, deps = {}) {
  const keep = new Set(keepNames);
  let files;
  try { files = fs.readdirSync(guardStateDir(deps)); } catch { return; }
  for (const f of files) {
    if (!f.endsWith('.json')) continue;
    let name = null;
    try { name = decodeURIComponent(f.slice(0, -5)); } catch { name = null; }
    // Review 3: by the folder's own listing, so a malformed file for an agent no longer listed goes too.
    if (name === null || !keep.has(name)) { try { fs.unlinkSync(path.join(guardStateDir(deps), f)); } catch { /* gone */ } }
  }
  // Review 5: a temp file left by a writer that died before its rename, once it is clearly not in use.
  for (const f of files) {
    if (!f.endsWith('.new')) continue;
    const at = path.join(guardStateDir(deps), f);
    try { if (Date.now() - fs.statSync(at).mtimeMs > 60 * 1000) fs.unlinkSync(at); } catch { /* gone */ }
  }
}
function recordGuardState(agentName, r, deps = {}) {
  if (typeof agentName !== 'string' || !agentName) return;   // review 5: no name, no line
  try {
    const dir = guardStateDir(deps);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = guardStateFileFor(agentName, deps);
    // #5516 part 2 review 13: the PATH part and the other part kept apart, so a board start can replace only its own.
    const line = { ok: !!(r && r.ok), ...(r && r.because ? { because: String(r.because) } : {}), ...(r && typeof r.pathReason === 'string' ? { pathReason: r.pathReason } : {}),
      ...(r && typeof r.otherReason === 'string' ? { otherReason: r.otherReason } : {}), ...(r && typeof r.launchReason === 'string' ? { launchReason: r.launchReason } : {}), ...(r && r.warning ? { warning: String(r.warning) } : {}), at: new Date().toISOString() };
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.new`;
    /* #5434 slice 25: written through a descriptor and FLUSHED before either publish below (the exclusive hard link or
       the rename), so a crash cannot leave the guard-state line at full length but zero-filled (#5431); the folder is
       flushed after. The temp name, the exclusive link and the `.new` sweep of this folder are unchanged. */
    const { flushOrThrow, syncDir } = require('./securewrite');
    try {
      {
        const fd = fs.openSync(tmp, 'w', 0o600);
        let pending = null;
        try { fs.writeFileSync(fd, JSON.stringify(line, null, 2) + '\n'); flushOrThrow(fd); } catch (e) { pending = e; throw e; }
        finally { try { fs.closeSync(fd); } catch (e) { if (!pending) throw e; } }
      }
      if (deps.exclusive) {
        /* Only when there is no line, and atomically (review 5): a hard link of the whole temp file either lands or
           fails with EEXIST, so a line another run wrote first is kept and no half-written file is left. A line that
           cannot be read (cut off by a crash) is replaced, or it would hide every later board start's reading. */
        try { fs.linkSync(tmp, file); } catch (e) {
          if (e && e.code !== 'EEXIST') {
            /* No hard links on this filesystem (review 7): a plain rename, but only where there is no line. Residual (review
               8): a launch renaming in between that check and this rename is written over; the same microsecond window as
               below, and only where the filesystem refuses hard links (APFS does not). */
            if (!fs.existsSync(file) || !readableGuardLine(file)) fs.renameSync(tmp, file);   // none, or unreadable (review 9)
          } else {
            /* Unreadable: remove it and link again, still exclusive (review 6). Only that agent's file is read, and it is
               removed only if it is still the same file (review 7: a launch's line renamed in since is a new inode and
               stays). Residual: a launch renaming in between that check and the removal; a window of microseconds that
               needs a cut-off line to start with. */
            let seen = null;
            try { seen = fs.statSync(file, { bigint: true }).ino; } catch { seen = null; }   // #7229: exact on Windows
            if (seen !== null && !readableGuardLine(file)) {
              try { if (fs.statSync(file, { bigint: true }).ino === seen) fs.unlinkSync(file); } catch { /* gone */ }
              try { fs.linkSync(tmp, file); } catch (e2) { if (!(e2 && e2.code === 'EEXIST')) throw e2; }
            }
          }
        }
      } else fs.renameSync(tmp, file);
      syncDir(dir);   // #5434 slice 25: the link or rename itself, POSIX only, never throws
    } finally { try { fs.unlinkSync(tmp); } catch { /* renamed, linked (the published name keeps the data), or gone */ } }
  } catch (e) { process.stderr.write(`#5668: the guard state for ${agentName} could not be recorded (${(e && e.code) || e})\n`); }
}
/* #5668 (Pete's step 3): the user-level settings file the agent's ACCOUNT reads also reaches its sandbox profile, so its
   deny lists join the size count. The account's config home is the one the caller names (creation passes the account
   it is creating the agent on: its launch job is not written yet), else the one the agent's launch job names
   (create.readJob), else the default account's file (trust.defaultAgentSettings, the one derivation of it). Claude Code
   reads one user-level file, settings.json (review 1). Read only; the person's file is never edited. */
function settingsLists(files) {
  const out = { deny: [], denyRead: [], denyWrite: [] };
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  for (const f of files) {
    let j;
    try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
    const perms = j && j.permissions && typeof j.permissions === 'object' ? j.permissions : {};
    const fsb = j && j.sandbox && j.sandbox.filesystem && typeof j.sandbox.filesystem === 'object' ? j.sandbox.filesystem : {};
    out.deny.push(...strings(perms.deny));
    out.denyRead.push(...strings(fsb.denyRead));
    out.denyWrite.push(...strings(fsb.denyWrite));
  }
  return out;
}
function accountSettingsFile(agentName, deps = {}) {
  let dir = deps.accountConfigDir;
  if (dir === undefined) { try { const job = create.readJob(agentName); dir = job && job.configDir; } catch { dir = null; } }
  if (dir) return path.join(dir, 'settings.json');
  return require('./trust').defaultAgentSettings();
}
/*
 * #4491: write a token-only agent's <folder>/.claude/settings.json so a sandboxed shell in it cannot
 * read board.token and cannot turn its own guard off, while its normal work (its own data folder, the
 * loopback board, the network) still works. Mirrors guardGuideFolder's read-merge-write (preserve a
 * person's own rules, idempotent, never throw, tmp+rename). On macOS (where Claude Code's sandbox is
 * Seatbelt and this was measured) the sandbox block applies the same deny paths to every subprocess;
 * the filesystem.denyWrite is what stops a shell `printf > settings.json` that the permission Edit-deny
 * alone does not (measured, this branch's spike arm 3). It denies the AGENT's own .claude DIR (safe:
 * Claude Code writes no runtime state there) but only the specific settings FILES under the config home
 * ~/.claude (NOT the whole dir: that holds Claude Code's own session/config state, so a dir-level
 * denyWrite there would break normal operation). Every ~/.claude-<label> account home that EXISTS when the
 * guard is written gets the same concrete settings-file denies in both layers (tokenOnlySettingsRules); a
 * home made later is covered only by the permission-layer ~/.claude-* glob until the next board start
 * rewrites the guard. The board.token temp copy is covered by the permission-layer Read deny, which Seatbelt
 * translates to subprocesses (measured for the guide: its permission Read-glob blocked a subprocess read
 * with EPERM). The person's own user settings are never edited; refreshTokenOnlyGuards logs any sandbox
 * key there that weakens this guard (review 21). allowUnsandboxedCommands false stops a
 * refused command being re-run with dangerouslyDisableSandbox (every Kosmos agent runs
 * --dangerously-skip-permissions); allowLocalBinding true keeps the loopback board reachable.
 *
 * NOT A BOUNDARY, honestly (#4491 review WARNING 2): this raises the bar for an agent's shell and its file
 * tools. It does not shut out a determined agent running as the same Mac user, managed settings or not:
 * the file tools can still rewrite a hook script its settings already run, its own launch job or the
 * supervisor script, or drop a LaunchAgent that runs at next login, and a hardlink of the token outside
 * the denied path is a further residual. Root-owned MANAGED settings (an admin step, parked on the card)
 * stop it editing this guard away, nothing more. refreshTokenOnlyGuards warns when they are absent.
 * { ok: true } | { ok: false, because }, either with `warning` when the deny paths pass the measured sandbox ceiling
 * (#5663: the guard is still whole; the agent's shell may not run). Never throws.
 * #5668: every run's result is recorded per agent (recordGuardState) for the agent's page.
 */
function guardTokenOnlyFolder(dir, agentName, deps = {}) {
  const r = guardTokenOnlyFolderNow(dir, agentName, deps);
  /* Review 3: a board-start run measures the board's own PATH, not the one the agent was launched with, so it records
     only an agent with no line yet (created exclusively, review 4: a launch's line that lands first is never written
     over); a launch and creation always record. Review 4, decided: a launch's line stays until the next launch even if
     a board start now reads better, because the running agent keeps its launch PATH and Claude Code built its sandbox
     profile at that launch, so the launch's reading IS what the running agent has. Unmeasured (review 5): whether
     Claude Code reloads the file-tool rules mid-session; if it does, a board-start fix to that layer is live before the
     page stops saying "not complete". */
  /* Review 9: but a board start that finds the guard itself not whole for a reason that is not about the PATH (the file
     could not be written, a rule could not be carried) records it over a readable line: the board start rewrote the
     agent's settings file just now, and keeping an older "ok" would read as guarded. */
  /* #5516 part 2 review 13: over a readable line, a board start replaces only what it is the authority on (everything
     but the PATH), and keeps the PATH part the launch recorded; it writes only when that part changed, so a config gap
     appears, and goes once fixed, without the board's own PATH ever being shown as the agent's. Review 19: a launch's
     line with neither part (a runner the guard cannot cover, a write that failed) is kept as a third part, launchReason,
     so a board start never drops it and a config gap fixed later falls back to it, not to ok; it is what the running
     agent has (review 4). A line a board start creates goes through the same merge with no launch parts, so the board's
     own PATH reading is never recorded as one. */
  if (deps.boardStart) {
    let old = null;
    try { old = guardLineOf(fs.readFileSync(guardStateFileFor(agentName, deps), 'utf8')); } catch { old = null; }
    const hasParts = !!r && Object.prototype.hasOwnProperty.call(r, 'pathReason');
    const prev = old || {};
    const oldHasParts = Object.prototype.hasOwnProperty.call(prev, 'pathReason') || Object.prototype.hasOwnProperty.call(prev, 'otherReason');
    /* Review 22: a line with neither part whose reason is the PATH one (a launch from before the parts were kept wrote
       it so; only the PATH check says that sentence) is read as the PATH part, without its "rest of the guard" ending;
       any other such reason is kept whole as the launch part. */
    const bare = old && old.ok === false && !oldHasParts && old.because ? String(old.because) : null;
    const barePath = bare !== null && bare.startsWith(LAUNCH_PATH_REASON) ? bare.replace(/; the rest of the guard is in place$/, '') : null;
    /* #5664 step A: no Windows launch records a line (only the Mac and Linux supervisor runs the launch refresh), so on
       Windows nothing kept is a launch's measurement and a board start is the authority on every part. Without this a
       line from before step A (the old "not been shown to hold" refusal, a bare `because`) was kept as the launch part
       at every board start, for good. */
    const noLaunches = (deps.platform || process.platform) === 'win32';
    const pathReason = noLaunches ? null : (typeof prev.pathReason === 'string' ? prev.pathReason : barePath);
    const launchReason = noLaunches ? null : (typeof prev.launchReason === 'string' ? prev.launchReason : (barePath === null ? bare : null));
    // Review 21: a board start that reaches the same reason the launch recorded (another runner, Windows) adds nothing.
    const measured = r && !r.ok ? (hasParts ? r.otherReason || null : String(r.because || '') || null) : null;
    const nowOther = measured !== null && measured === launchReason ? null : measured;
    if (old && (prev.otherReason || null) === nowOther) return r;
    const parts = [launchReason, pathReason, nowOther].filter(Boolean);
    // Review 15: a launch's size warning is about the profile Claude Code built at that launch, so it is kept like the
    // PATH part when this board start has none of its own.
    const keptWarning = (r && r.warning) || (typeof prev.warning === 'string' ? prev.warning : null);
    // "The rest of the guard is in place" only when every part is a not-whole reason; a kept launch reason says its own.
    const restInPlace = !launchReason && (nowOther === null || hasParts);
    const merged = parts.length
      ? { ok: false, because: parts.join('; and ') + (restInPlace ? '; the rest of the guard is in place' : ''), ...(launchReason ? { launchReason } : {}), ...(pathReason ? { pathReason } : {}), ...(nowOther ? { otherReason: nowOther } : {}), ...(keptWarning ? { warning: keptWarning } : {}) }
      : (keptWarning ? { ok: true, warning: keptWarning } : { ok: true });
    recordGuardState(agentName, merged, { ...deps, exclusive: !old });
    return r;
  }
  recordGuardState(agentName, r, { ...deps, exclusive: false });   // review 17: a launch always writes over, whatever the caller passed
  return r;
}
function guardTokenOnlyFolderNow(dir, agentName, deps = {}) {
  try {
    if (!dir || !agentName) return { ok: false, because: 'no folder' };
    // #4491 review WARNING 1: this guard is a Claude Code settings file. Codex runs with its approvals and
    // sandbox bypassed, and Gemini, Grok, Antigravity and Muse never read it, so writing it for them guarded
    // nothing while every caller reported it guarded. Say so instead. The caller names the runner; an
    // unknown one is not assumed to be Claude.
    const runner = deps.runner;
    if (runner !== 'claude') return { ok: false, unsupported: true, because: 'only Claude agents can be kept from reading the board token so far; this agent runs on ' + (runner || 'an unknown runner') };
    /* #5664 step A (was review 24's refusal): measured on Windows with Claude Code 2.1.319, the //c/... rules ruleAbs
       writes DO hold for its Read and Edit tools, case-blind, and through junctions and 8.3 names when the rule names the
       real path (a rule on a link's own path covers nothing; withRealTwins, below, adds the rule on the real one). So Windows is
       guarded as Linux is: permission rules for the file tools only, the shell not sandboxed (said below, as off macOS).
       What the agent's next start runs from (its PATH) is not covered on Windows yet: launchPathDirs names it, so the
       guard is written and says it is not whole rather than claiming it. Not measured: shares, mapped drives, non-NTFS
       volumes, other Claude Code versions. */
    const settingsDir = path.join(dir, '.claude');
    fs.mkdirSync(settingsDir, { recursive: true });
    const file = path.join(settingsDir, 'settings.json');
    let cur = {};
    let raw = null;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { raw = null; }
    if (raw !== null) {
      let parsed;
      try { parsed = JSON.parse(raw); } catch { parsed = undefined; }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cur = parsed;
      else {
        /* Review 18: a file that does not parse is not silently replaced: a dated copy is kept beside it and the board
           log says so, then the guard is written (an unguarded agent is the worse outcome). */
        const keep = `${file}.unreadable-${Date.now()}`;
        try { fs.writeFileSync(keep, raw, { mode: 0o600 }); } catch { /* the log still says it */ }
        process.stderr.write(`#4491: ${file} could not be read as settings; kept a copy at ${keep} and wrote the guard\n`);
      }
    }
    // Review 9: the agent's own config home as the account settings file is found (creation passes it; else its job).
    let ownConfigDir = deps.accountConfigDir;
    if (ownConfigDir === undefined) { try { const job = create.readJob(agentName); ownConfigDir = (job && job.configDir) || null; } catch { ownConfigDir = null; } }
    const rules = tokenOnlySettingsRules(dir, { ...deps, accountConfigDir: ownConfigDir });
    /* Reviews 16 and 17: a rule that could not be written leaves part of the guard out (the board.token read, or the
       Edit rules that keep the agent from editing its own guard away), so the guard is NOT in place: say so (create then
       refuses; the refresh lists the agent as unguarded). Rename or move the folder whose path holds the character. */
    // Review 22: as with a dropped rule, a store or registry that could not be worked out leaves a token place unguarded.
    if (rules.rootsMissed && rules.rootsMissed.length) return { ok: false, because: 'Kosmos could not work out where ' + rules.rootsMissed.join(', ') + ' keep the board token, so the guard cannot be written whole' };
    if (rules.tokenRuleDropped) return { ok: false, because: 'a folder path (the agent, its home or Kosmos) has a character the permission rules cannot carry, so the guard cannot be written whole' };
    // Review 16: off macOS no sandbox block is written: said at create time as well as at board start.
    if ((deps.platform || process.platform) !== 'darwin' && !deps.atLaunch) process.stderr.write('#4491 note: off macOS ' + agentName + ' gets permission rules only (its shell is not sandboxed)\n');
    const perms = cur.permissions && typeof cur.permissions === 'object' && !Array.isArray(cur.permissions) ? cur.permissions : {};
    /* #5663: at a launch, a recorded launch rule that is not current and whose path is gone is dropped (an upgraded tool's
       old versioned path); every other rule merges as before. A rule the person wrote that is the SAME string as a
       dropped one goes with it (review 6): it names a path that no longer exists. */
    const plat = deps.platform || process.platform;
    // Review 18: only a launch uses the record (to prune and to write it), so only a launch reads it.
    const prev = rules.launchKnown ? readLaunchRecord(rules.launchRecord) : { deny: [], denyWrite: [], keep: true };
    const launchDenyNow = new Set(rules.launchRules || []);
    const launchWritesNow = [...new Set([...(rules.launchDirs || []), ...(rules.launchFiles || [])])];
    const launchWritesNowSet = new Set(launchWritesNow);
    const stale = new Set(rules.launchKnown ? prev.deny.filter((r) => !launchDenyNow.has(r) && launchPathGone(ruleTarget(r, plat))) : []);
    const staleWrites = new Set(rules.launchKnown ? prev.denyWrite.filter((x) => !launchWritesNowSet.has(x) && launchPathGone(x)) : []);
    /* The record is a union: what was recorded and not pruned, and what THIS LAUNCH wrote. Review 7: only a launch adds to
       it. A board start builds its launch rules from its own inputs (its PATH, its XDG_CONFIG_HOME), which a launch need
       not share, and some name a path that is absent on purpose (what is later made there would run); recorded, the
       next launch would see it as not current and gone, and prune it. So a launch prunes only what a launch wrote.
       It is read and written without a lock, so two refreshes at once can lose an entry; that entry is then never pruned
       (kept, not dropped). */
    /* Review 9: and only a path that EXISTS now is recorded. The pane PATH is the launching job's PATH, which is not
       stable between launches, so a folder denied while absent on purpose (what is later made there would run) could
       leave one launch's PATH, be pruned, and be planted during that session. Never recorded, it is never pruned; a
       removed version existed when it was recorded, so the upgrade case is unchanged. */
    const recDeny = [...new Set([...prev.deny.filter((r) => !stale.has(r)), ...(rules.launchKnown ? [...launchDenyNow].filter((r) => launchPathPresent(ruleTarget(r, plat))) : [])])];
    const recWrites = [...new Set([...prev.denyWrite.filter((x) => !staleWrites.has(x)), ...(rules.launchKnown ? launchWritesNow.filter(launchPathPresent) : [])])];
    const had = Array.isArray(perms.deny) ? perms.deny.filter((r) => typeof r === 'string' && !stale.has(r)) : [];
    // Review 12: what a launch prunes is said (count only), so a dropped rule never goes unseen.
    if (stale.size || staleWrites.size) process.stderr.write(`#5663: ${agentName}: pruned ${stale.size} file-tool and ${staleWrites.size} sandbox launch rule(s) whose paths are gone\n`);
    /* #5664 step A: on Windows each rule is also written on the real path it reaches (junctions, 8.3 names), since a
       rule on a link's own path covers nothing there; one whose real path the rules cannot carry makes it not whole. */
    let realTwins = { rules: rules.deny, unsafe: [], tokenUnsafe: [], misses: [] };
    // The twins resolve real paths on THIS host's filesystem, which means something only on a Windows host (a test that
    // passes platform 'win32' elsewhere has POSIX paths, which would read back as shares).
    if (plat === 'win32' && process.platform === 'win32') {
      const homeReal = realOrLeaf(deps.home || kosmosHome()).toLowerCase();
      const dirReal = realOrLeaf(dir).toLowerCase();
      const holdsW = (a, b) => b === a || b.startsWith(a.endsWith('\\') ? a : a + '\\');   // case-blind, as Windows paths are
      realTwins = withRealTwins(rules.deny, plat, realOrLeafStrict, (p) => { const q = String(p).toLowerCase(); return path.win32.parse(p).root === p || holdsW(q, homeReal) || holdsW(q, dirReal); });
    }
    /* A rule whose real place cannot be denied leaves that place open to the file tools (a rule on a link's own path
       covers nothing). #8437: for a PROTECTED place (the board token and its temp copy, the sender-token folders, the
       launch hand-off, the undo stores, the guard's own settings, list and record, the records the board trusts, the
       worlds registry) that refuses the guard, as a rule that cannot be written does (tokenRuleDropped, reviews 16 and
       17): nothing written, said in its own words. For a place known to be incidental (isIncidentalRule: an import, the
       start-up config, a command script, shell start files, plugins, launch folders) it is a gap like any start-up file
       the rules cannot carry: the guard is written and says it is not whole, as on Linux, so one import on a share no
       longer switches off the token's protection for every agent. A miss on a rule of neither kind refuses (fail closed). */
    const protectedMiss = (m) => m.isToken || isProtectedRule(m.rule, rules) || !isIncidentalRule(m.rule, rules);   // unknown: protected
    const hardMisses = realTwins.misses.filter(protectedMiss);
    if (hardMisses.length) {
      const what = hardMisses.some((m) => m.isToken) ? 'the board token is' : 'a place the guard protects is';
      return { ok: false, because: what + ' reached through a link or share whose real place Kosmos cannot deny: ' + [...new Set(hardMisses.map((m) => m.why))].join('; ') + '. So the guard cannot be written whole' };
    }
    rules.configUnsafe.push(...new Set(realTwins.misses.map((m) => m.why)));
    const deny = [...new Set([...had, ...realTwins.rules])];
    /* Review 24: permissions.additionalDirectories widens where the sandboxed shell may write, as allowWrite does, so
       it goes too (Kosmos never writes it for an agent) and the board log says so. */
    const { additionalDirectories: _dropDirs, ...permsKept } = perms;
    if (_dropDirs !== undefined) console.error(`token-only guard: removed permissions.additionalDirectories from ${file}; a token-only agent's shell may not write outside its folder`);
    const next = { ...cur, permissions: { ...permsKept, deny } };
    if ((deps.platform || process.platform) === 'darwin') {
      const sb = cur.sandbox && typeof cur.sandbox === 'object' && !Array.isArray(cur.sandbox) ? cur.sandbox : {};
      const net = sb.network && typeof sb.network === 'object' && !Array.isArray(sb.network) ? sb.network : {};
      const fsb = sb.filesystem && typeof sb.filesystem === 'object' && !Array.isArray(sb.filesystem) ? sb.filesystem : {};
      const dr = Array.isArray(fsb.denyRead) ? fsb.denyRead.filter((x) => typeof x === 'string') : [];
      const dw = Array.isArray(fsb.denyWrite) ? fsb.denyWrite.filter((x) => typeof x === 'string' && !staleWrites.has(x)) : [];
      // Canonicalize the paths: Seatbelt matches resolved paths, so a symlinked data dir or
      // /var -> /private/var would otherwise slip a denyRead/denyWrite (the guide realOr's its own
      // folder for the same reason). The token files and the home settings files often do not exist
      // yet, so use realOrLeaf (resolves the existing parent, keeps the absent leaf) rather than realOr,
      // which would leave a symlinked parent un-followed. The agent's own .claude was just mkdir'd, so
      // realOr resolves it directly.
      const denyReadPaths = [...rules.tokenPaths.map(realOrLeaf), ...(rules.undoDirs || []).map(realOrLeaf), ...(rules.tokenDirs || []).map(realOrLeaf), ...(rules.launchSecretDirs || []).map(realOrLeaf)];
      const denyWritePaths = [realOr(rules.settingsDir), ...rules.settingsFiles.map(realOrLeaf), ...rules.tokenPaths.map(realOrLeaf), realOrLeaf(rules.listFile), realOrLeaf(rules.guardRecord), ...rules.worldWrites.map(realOrLeaf), ...(rules.undoDirs || []).map(realOrLeaf), ...(rules.tokenDirs || []).map(realOrLeaf), ...(rules.undoSwitches || []).map(realOrLeaf), ...(rules.launchDirs || []), ...(rules.launchFiles || []), ...(rules.configStartFiles || []).flatMap((p) => withTarget(p)).map(realOrLeaf), ...(rules.commandScripts || []).map(realOrLeaf), ...(rules.importFiles || []).map(realOrLeaf), ...(rules.importStableDirs || []).map(realOrLeaf), ...(rules.shellStartFiles || []).map(realOrLeaf), ...(rules.shellStartDirs || []).map(realOrLeaf), ...(rules.pluginDirs || []).map(realOrLeaf), ...(rules.trustedFiles || []).map(realOrLeaf), ...(rules.trustedDirs || []).map(realOrLeaf)];   // realOrLeaf resolves a linked folder to its target (measured, review 7): the sandbox carries even a target the permission syntax cannot
      // NEVER add an allowWrite for the Kosmos store, the worlds base or the home here (the independent re-review): the
      // shell's write scope is what covers a world created mid-session until the agent's next start, so a fix
      // for 'the sandbox limits normal work' must widen it somewhere else, never to those.
      /* #4491 whole-branch review: keys already in this file survive the merge, and some undo the guard: commands that
         run outside the sandbox (excludedCommands) and paths re-opened inside a deny (filesystem allowRead / allowWrite).
         A token-only agent's settings are Kosmos's, so those are dropped here, at every refresh. Review 22: so are the
         Unix-socket allowances, since a socket can reach a server outside the sandbox that runs commands for its
         caller (tmux, which every agent runs in, is one). */
      const { excludedCommands: _dropExcluded, ...sbKept } = sb;
      const { allowRead: _dropAllowRead, allowWrite: _dropAllowWrite, ...fsbKept } = fsb;
      const { allowUnixSockets: _dropSockets, allowAllUnixSockets: _dropAllSockets, ...netKept } = net;
      const dropped = [['sandbox.excludedCommands', _dropExcluded], ['sandbox.filesystem.allowRead', _dropAllowRead], ['sandbox.filesystem.allowWrite', _dropAllowWrite],
        ['sandbox.network.allowUnixSockets', _dropSockets], ['sandbox.network.allowAllUnixSockets', _dropAllSockets]]
        .filter(([, v]) => v !== undefined).map(([k]) => k);
      // Review 10: a dropped key may have been the person's own (a repo the agent wrote to): say so, never silently.
      if (dropped.length) console.error(`token-only guard: removed ${dropped.join(', ')} from ${file}; a token-only agent's shell may not run outside the sandbox or reopen a denied path`);
      next.sandbox = {
        ...sbKept, enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
        network: { ...netKept, allowLocalBinding: true },
        filesystem: {
          ...fsbKept,
          denyRead: [...new Set([...dr, ...denyReadPaths])],
          denyWrite: [...new Set([...dw, ...denyWritePaths])],
        },
      };
    }
    const text = JSON.stringify(next, null, 2) + '\n';
    if (text !== raw) {   // review 20: an unchanged guard is not rewritten at every board start
      saveSettingsFile(file, text);
    }
    // #5663: what this refresh wrote for launch coverage, for the next refresh to replace. A record that cannot be
    // written leaves this refresh's rules in place (nothing is lost; the next refresh only cannot prune them): said.
    // Review 7: written before the local-settings clean, so a throw there cannot leave settings.json's rules unrecorded.
    // Review 15: only a launch writes it (only a launch changes it), so a board start cannot write back an older read
    // over a concurrent launch's entries.
    if (rules.launchKnown && !prev.keep && !writeLaunchRecord(rules.launchRecord, { deny: recDeny, denyWrite: recWrites })) process.stderr.write(`#5663: ${rules.launchRecord} could not be written; old launch rules will not be pruned until it can\n`);
    cleanLocalSettings(path.join(settingsDir, 'settings.local.json'));
    // #5516 review 1: the guard is written in full first; a PATH entry it could not cover only makes it NOT WHOLE (said),
    // never a reason to write nothing.
    /* #5663: the sandbox profile has size limits (SANDBOX_DENY_PREFIX_MAX). Past them the guard is still whole (the token
       is denied), but the agent's shell may not run, so it is said as a warning, never a refusal: the limits are fitted
       to measurements (review 4), and a refusal would stop an agent being created on an estimate. It is said beside
       an uncovered PATH entry, not instead of it. It is written to the logs (stderr) and recorded for the agent's page
       (#5668, recordGuardState). */
    let sz = null;
    if ((deps.platform || process.platform) === 'darwin') {
      /* #5668: the account's own file, and the agent folder's settings.local.json (cleanLocalSettings keeps its denies,
         review 1), reach the same profile. */
      // Review 7: and the root-owned managed settings file, when an admin installed it (it merges into the same profile).
      // #4491: and its drop-in from tools/managed-sandbox-lock.sh (a test's managedSettingsPath stands in for both).
      const managed = deps.managedSettingsPath !== undefined ? (deps.managedSettingsPath ? [deps.managedSettingsPath] : []) : [MANAGED_SETTINGS_PATH, MANAGED_DROPIN_PATH];
      // Review 11: the job read once (ownConfigDir, above).
      const acct = settingsLists([accountSettingsFile(agentName, { ...deps, accountConfigDir: ownConfigDir }), path.join(rules.settingsDir, 'settings.local.json'), ...managed]);
      const fsbNow = next.sandbox.filesystem;
      sz = sandboxDenySize({ denyRead: [...(fsbNow.denyRead || []), ...acct.denyRead], denyWrite: [...(fsbNow.denyWrite || []), ...acct.denyWrite] }, [...next.permissions.deny, ...acct.deny], deps.home, deps.platform || process.platform);
    }
    const warning = sz && (sz.prefixes > SANDBOX_DENY_PREFIX_MAX || sz.raw > SANDBOX_DENY_RAW_MAX)
      ? `its ${sz.paths} denied path entries across the read and write clauses (${sz.prefixes} distinct characters, ${sz.raw} in all) are past what Kosmos can say the sandbox will take (${SANDBOX_DENY_PREFIX_MAX} and ${SANDBOX_DENY_RAW_MAX}); the guard is written but may stop the agent's shell`
      : null;
    if (warning) process.stderr.write(`#5663: ${agentName}: ${warning}\n`);
    /* Review 7: after the write, as for the launch path, so one uncarriable link never stops the rest being refreshed.
       Review 8: both reasons together when both apply, so fixing one does not hide the other until the next refresh. */
    const pathPart = rules.launchUnsafe && rules.launchUnsafe.length ? LAUNCH_PATH_REASON + ' (' + rules.launchUnsafe.join(', ') + ')' : null;
    const configPart = rules.configUnsafe && rules.configUnsafe.length ? 'a file or folder Claude Code reads at start could not be covered (' + [...new Set(rules.configUnsafe)].join(', ') + ')' + (rules.configUnsafe.some((e) => /cannot carry/.test(e)) ? ": renaming that folder so its name has none of ( ) [ ] { } * ? ! or \\, or pointing the link somewhere else, lets Kosmos cover it" : '') : null;   // review 10: a link reached twice is named once; review 15: the refusal says how to fix it; review 17: every character the rules refuse, and only where renaming is the fix
    /* #5664 step A: on Windows the PATH part is not a launch's measurement (no Windows launch records one; only the Mac
       and Linux supervisor runs the launch refresh) but a fact of the platform that every run knows. As pathReason a
       board start would drop it (review 13: a board start keeps only a LAUNCH's PATH part) and record the guard whole.
       So on Windows it travels as the board start's own part, which every run measures and records. */
    const winPath = plat === 'win32' && pathPart !== null;
    const pathReason = winPath ? null : pathPart;
    /* #5664 condition 1: on Windows the page says what the guard is, file-tool rules only, with the shell not sandboxed
       (its PowerShell or Bash can still read the token). Said on every Windows run, so a Windows guard never reads whole
       while that is so: step B (the PATH part) cannot turn the page "complete" by covering the PATH alone. */
    const winShell = plat === 'win32' ? WIN_SHELL_REASON : null;
    /* Review round 8: launchUnsafe also carries folders the launch rules could not cover that are NOT the PATH (a launch
       hand-off folder whose path holds a pattern character, such as an app folder "Kosmos (1)"). On Windows there is
       no sandbox layer behind them, so each is named, never folded into the generic PATH sentence. */
    const winLaunchOther = plat === 'win32' ? (rules.launchUnsafe || []).filter((e) => e !== WIN_LAUNCH_SENTENCE) : [];
    const winLaunchPart = winLaunchOther.length ? 'a folder the guard protects could not be covered (' + winLaunchOther.join(', ') + ')' : null;
    const otherReason = plat === 'win32' ? [winPath ? WIN_PATH_REASON : null, winLaunchPart, configPart, winShell].filter(Boolean).join('; and ') : configPart;
    /* Review 11: whether the PATH is the ONLY reason, said as a flag, so a board start never reads a joined message's
       first words and misses a config reason behind it (guardTokenOnlyFolder). */
    /* Review 13: each part also on its own (pathReason, otherReason, null when absent), so a board start can replace
       the part it measured and keep the launch's PATH part (guardTokenOnlyFolder). Review 16: each is built on its own,
       not picked from the joined list by position. */
    const notWhole = [pathReason, otherReason].filter(Boolean);
    if (notWhole.length) return { ok: false, because: notWhole.join('; and ') + '; the rest of the guard is in place', pathReason, otherReason, ...(warning ? { warning } : {}) };
    return warning ? { ok: true, warning } : { ok: true };
  } catch (err) {
    return { ok: false, because: String((err && err.message) || err) };
  }
}

/* #4491: Claude Code's root-owned managed settings on macOS. With the right content they make the token-only guard
   durable: the agent's uid cannot write these paths, and a managed `sandbox.filesystem` block makes
   sandbox.filesystem.disabled managed-only, so USER settings can no longer switch the guard's denies off. The content
   is tools/managed-sandbox-lock.sh's drop-in (managed-settings.d/kosmos-token-guard.json: a board.token deny; NOT
   sandbox.enabled, which would sandbox every agent on the Mac). Installing it is the admin step, parked on the card.
   This code only checks that a managed file EXISTS, the base file or that drop-in (review 15: not its content), so a
   missing warning means "a managed file is there", not "the guard is durable". */
const MANAGED_SETTINGS_PATH = '/Library/Application Support/ClaudeCode/managed-settings.json';
const MANAGED_DROPIN_PATH = '/Library/Application Support/ClaudeCode/managed-settings.d/kosmos-token-guard.json';
// paths: a test's stand-ins (review 2: with the real ones, installing the drop-in on a dev Mac turned a test red).
function managedSettingsPresent(platform = process.platform, paths = [MANAGED_SETTINGS_PATH, MANAGED_DROPIN_PATH]) {
  if (platform !== 'darwin') return false;   // managed-settings is a macOS/Seatbelt concept here
  try { return paths.some((p) => fs.existsSync(p)); } catch { return false; }
}

const STARTS_A_PROCESS = ['hooks', 'statusLine', 'apiKeyHelper', 'mcpServers', 'enableAllProjectMcpServers', 'enabledMcpjsonServers'];

/* #4491 review 11: settings.local.json in the agent's .claude takes precedence over settings.json, and a token-only
   agent may have written one before the guard existed. The keys that would undo the guard are removed from it too (a
   sandbox switched off, unsandboxed commands allowed, commands run outside it, paths reopened), logged, and the file
   rewritten only when something changed. A file that does not parse is left as it is. A failure to rewrite it
   throws on purpose (review 12): the guard then reports not ok, because keys left there could undo it. */
function cleanLocalSettings(file) {
  let cur;
  try { cur = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return; }
  if (!cur || typeof cur !== 'object') return;
  /* Review 22: keys that start a process when the agent next starts (outside the sandbox) are the person's call and
     #5516's scope; Kosmos never writes this file, so any here was put there by someone. Said, not removed. */
  const starts = STARTS_A_PROCESS.filter((k) => cur[k] !== undefined);
  if (starts.length) process.stderr.write(`#4491: ${file} has ${starts.join(', ')}, which start a process outside the sandbox when the agent starts; Kosmos left them\n`);
  const dropped = [];
  if (cur.permissions && typeof cur.permissions === 'object' && cur.permissions.additionalDirectories !== undefined) {
    delete cur.permissions.additionalDirectories; dropped.push('permissions.additionalDirectories');   // review 24
  }
  /* Review 23: an ALLOWLIST, not a list of known-bad keys and values: this file outranks the guard's settings.json,
     so a value of another type ("false", 0) or a sandbox key Claude Code adds later could still undo it. The guard
     writes the whole sandbox block in settings.json; all this file may add is more denies. */
  const sb = cur.sandbox === undefined ? undefined : cur.sandbox && typeof cur.sandbox === 'object' && !Array.isArray(cur.sandbox) ? cur.sandbox : null;
  if (sb === undefined) { /* no sandbox block */ } else if (!sb) { delete cur.sandbox; dropped.push('sandbox'); } else {
    for (const k of Object.keys(sb)) {
      if (k !== 'filesystem') { delete sb[k]; dropped.push('sandbox.' + k); continue; }
      const f = sb.filesystem;
      if (!f || typeof f !== 'object' || Array.isArray(f)) { delete sb.filesystem; dropped.push('sandbox.filesystem'); continue; }
      for (const fk of Object.keys(f)) {
        if ((fk === 'denyRead' || fk === 'denyWrite') && Array.isArray(f[fk])) continue;
        delete f[fk]; dropped.push('sandbox.filesystem.' + fk);
      }
    }
  }
  if (!dropped.length) return;
  saveSettingsFile(file, JSON.stringify(cur, null, 2) + '\n');
  console.error(`token-only guard: removed ${dropped.join(', ')} from ${file}; they would undo the guard`);
}

/* #4491: at board start, guard every agent currently listed in agent-token-only.json, so a pilot listed
   before this shipped (echo) is guarded from its next session without a re-create. Warns (once per board
   start, no cross-start dedup) when the root-owned managed belt is absent (the durable close is the
   parked admin step). workerDir is overridable for tests. { guarded: [names], unguarded: [{ name, because }], managed: boolean }. Never throws. */
function refreshTokenOnlyGuards(deps = {}) {
  const platform = deps.platform || process.platform;
  const out = { guarded: [], unguarded: [], managed: managedSettingsPresent(platform, deps.managedPaths) };
  let names;
  try { names = require('./sendertoken').tokenOnlyList(); } catch { return out; }   // the roster's own reader (#4491)
  // Review 22: the supervisor guards ONE listed agent at its launch (a name listed after board start), not them all.
  // Review 23: notes said at board start, not each launch.
  if (deps.only) { names = names.filter((n) => n === deps.only); deps = { ...deps, atLaunch: true }; }
  else deps = { ...deps, boardStart: true };   // #5668 review 3: its record does not replace a launch's
  if (!(deps.launchCache instanceof Map)) deps = { ...deps, launchCache: new Map() };   // #5516: one PATH scan per pass
  const toDir = deps.workerDir || create.workerDir;
  for (const name of names) {
    let dir = null;
    try { dir = toDir(name); } catch { dir = null; }
    let runner = null;
    try { runner = deps.runnerOf ? deps.runnerOf(name) : create.recordedRunner(name); } catch { runner = null; }
    /* Review 11: never CREATE a folder for a listed name. A name can be listed before its agent is made, or stay
       listed after removal; guarding would make <name>/.claude, and an existing folder refuses creating that name. */
    const exists = dir ? (() => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } })() : false;
    if (!exists) forgetGuardState(name, deps);   // #5668 review 2: no folder, so no stale line for it on its page
    const g = exists ? guardTokenOnlyFolder(dir, name, { ...deps, runner }) : { ok: false, because: 'no agent folder yet' };
    if (g.ok) out.guarded.push(name); else out.unguarded.push({ name, because: g.because });
  }
  // #5668 review 1: at board start (the whole list), lines for agents no longer listed leave the record. The list is read
  // again here (review 3), so an agent listed during this pass keeps the line its launch just wrote.
  // An empty list (none listed, or a list that could not be read) prunes nothing (review 4): the route shows only listed
  // agents anyway, and one bad read must not wipe every agent's line.
  if (!deps.only) { try { const now = require('./sendertoken').tokenOnlyList(); if (now.length) pruneGuardState(now, deps); } catch { /* best effort */ } }
  /* Review 21: the person's own user settings (~/.claude, ~/.claude-<label>) also reach a token-only agent. They are
     the person's, so the guard never edits them; it says when one holds a key that weakens the sandbox. Board start
     only, not at each launch (review 22). */
  if (out.guarded.length && !deps.only) {
    for (const h of accountConfigHomes(deps.home || kosmosHome())) {
      for (const f of ['settings.json', 'settings.local.json']) {
        let j = null;
        try { j = JSON.parse(fs.readFileSync(path.join(h, f), 'utf8')); } catch { continue; }
        const sb = j && j.sandbox && typeof j.sandbox === 'object' ? j.sandbox : {};
        const weak = [];
        if (j && j.permissions && j.permissions.additionalDirectories !== undefined) weak.push('permissions.additionalDirectories');   // review 24
        // Review 22: only the list keys, which merge across files; enabled and allowUnsandboxedCommands are single values
        // the agent's own guard sets, and it outranks these files.
        if (sb.excludedCommands !== undefined) weak.push('excludedCommands');
        if (sb.network && (sb.network.allowUnixSockets !== undefined || sb.network.allowAllUnixSockets !== undefined)) weak.push('Unix-socket allowances');
        if (sb.filesystem && (sb.filesystem.allowRead !== undefined || sb.filesystem.allowWrite !== undefined)) weak.push('filesystem allowRead/allowWrite');
        if (weak.length) process.stderr.write(`#4491: ${path.join(h, f)} (your own Claude settings) has sandbox ${weak.join(', ')}, which also reaches token-only agents and can weaken their guard\n`);
      }
    }
  }
  /* Review 12: a listed name with no agent folder (not made yet, or removed and still listed) is a note, not a guard
     failure: nothing is running under that name to guard. */
  const failed = out.unguarded.filter((u) => u.because !== 'no agent folder yet');
  const noFolder = out.unguarded.filter((u) => u.because === 'no agent folder yet');
  if (failed.length) {
    process.stderr.write('#4491: ' + failed.length + ' token-only agent(s) NOT guarded from reading the board token: '
      + failed.map((u) => u.name + ' (' + u.because + ')').join('; ') + '\n');
  }
  if (noFolder.length) process.stderr.write('#4491 note: listed as token-only but no agent folder (nothing to guard yet): ' + noFolder.map((u) => u.name).join(', ') + '\n');
  // The managed-belt warning is a macOS-only concern: off darwin no sandbox block is written and
  // managed-settings does not apply, so warning there would be misleading.
  if (out.guarded.length && platform === 'darwin' && !out.managed && !deps.only) {   // board start only, not each launch (review 22)
    process.stderr.write('#4491: ' + out.guarded.length + ' token-only agent(s) guarded by per-agent settings only; the root-owned managed-settings belt is absent, so the guard is defense-in-depth (see card #4491).\n');
  }
  return out;
}

/* #3769, for a guide made before it: add the secrets section to its instructions if it has none (its
   heading is the marker), and write its folder's guards. Once at board start; the running guide reads
   its instructions and settings from its next session. { rule: boolean, guarded: boolean } */
function refreshGuideGuards({ name = guideName(), isGuide = isGuideFolder } = {}) {
  const out = { rule: false, guarded: false };
  if (!name || !isGuide(name)) return out;
  const dir = guideFolder(name);
  if (dir) out.guarded = guardGuideFolder(dir, name).ok;
  const roles = require('./roles');
  const instructions = require('./instructions');
  let cur;
  try { cur = instructions.read(name); } catch { return out; }
  if (!cur || !cur.exists || typeof cur.text !== 'string' || cur.text.includes(roles.GUIDE_SECRETS_HEADING)) return out;
  try {
    const text = cur.text.replace(/\n*$/, '\n\n') + roles.GUIDE_SECRET_LINES.join('\n') + '\n';
    instructions.write(name, text, cur.version, undefined, { who: 'kosmos', because: 'Kosmos told the setup guide never to share passwords or keys' });
    out.rule = true;
  } catch { /* the other two layers still stand */ }
  return out;
}

/* kosmos#10935, for a guide made before it: add the section on Kosmos's desktop and phone apps to its instructions
   if it has none (its heading is the marker), at the end, keeping every line it has. Once at board start; the
   running guide reads it from its next session. true when the section was added. */
function refreshGuideApps({ name = guideName(), isGuide = isGuideFolder } = {}) {
  if (!name || !isGuide(name)) return false;
  const roles = require('./roles');
  const instructions = require('./instructions');
  let cur;
  try { cur = instructions.read(name); } catch { return false; }
  if (!cur || !cur.exists || typeof cur.text !== 'string' || cur.text.includes(roles.GUIDE_APPS_HEADING)) return false;
  try {
    const text = cur.text.replace(/\n*$/, '\n\n') + roles.GUIDE_APPS_LINES.join('\n') + '\n';
    instructions.write(name, text, cur.version, undefined, { who: 'kosmos', because: 'Kosmos told the setup guide about its desktop and phone apps' });
    return true;
  } catch { return false; }
}

/* Is this agent's folder the one the seed made for the guide? */
function isGuideFolder(agentName) {
  const dir = guideFolder(agentName);
  if (!dir) return false;
  try { return fs.lstatSync(path.join(dir, GUIDE_MARKER)).isFile(); } catch { return false; }
}

/* kosmos#7152 slice 3: isGuideFolder for a caller that must fail CLOSED (an automatic account move). Only "the marker is
   not there" is an answer of no (a folder that does not exist has no marker either); an agent whose instructions file
   cannot be named, or a marker that cannot be read, THROWS, where isGuideFolder reads both as "not the guide". */
function isGuideFolderStrict(agentName) {
  const file = require('./instructions').fileFor(agentName);
  if (typeof file !== 'string' || !file) throw new Error('the agent folder could not be found');
  let st;
  try { st = fs.lstatSync(path.join(path.dirname(file), GUIDE_MARKER)); }
  catch (err) { if (err && err.code === 'ENOENT') return false; throw err; }
  /* Review 16: something other than a file where the marker belongs is "cannot tell", not "not the guide". */
  if (!st.isFile()) throw new Error('the guide marker is not a file');
  return true;
}

/* The guide's agent name as recorded when it was seeded, or null (never seeded,
 * or a flag we cannot read). The page-context route writes only for this agent. */
function guideName() {
  try {
    const rec = JSON.parse(fs.readFileSync(flagPath(), 'utf8'));
    return rec && typeof rec.name === 'string' && rec.name ? rec.name : null;
  } catch { return null; }
}

/* kosmos#7152 slice 3: guideName for a caller that must fail CLOSED. Never seeded (no record) is null; a record that
   cannot be read or parsed THROWS, where guideName reads it as never seeded. */
function guideNameStrict() {
  let raw;
  try { raw = fs.readFileSync(flagPath(), 'utf8'); }
  catch (err) { if (err && err.code === 'ENOENT') return null; throw err; }
  const rec = JSON.parse(raw);
  return rec && typeof rec.name === 'string' && rec.name ? rec.name : null;
}

/* kosmos#8484: the guide Kosmos already made under `shown`, or null. The seeded flag is the only thing that says a
   guide exists, and it can be missing while the guide is healthy (its write failed, or the board stopped between the
   create and the write). The seed then found "Josh" taken and made a SECOND guide, "Josh AI". So before any create,
   each guide name is checked for the guide itself, by one of two things:
   - its marker (.kosmos-setup-guide) in its folder, which only the seed writes;
   - or, when the marker was never written, its birth record: the NEWEST created or partial line for that machine name
     (a partial line carries no id, so it can only block adoption, never cause it), if it is
     the guide's (create.isAutoGuideBirth) and its id is the id the agent's profile carries now. Only the newest
     line counts, so a person's own later agent under that name stays theirs; and a line whose id does not match the
     profile (a torn line, or an older guide's folder reused) adopts nothing. A read only: the caller writes the
     marker (adoptExisting, when it adopts).
   { name, job } where name is the machine name and job is 'yes', 'no' (a PROVEN absence) or 'unknown' (the look
   failed), from create.jobPresence; byBirth when it was known by its birth line. `deps` is TESTS ONLY. */
function existingGuide(shown, { jobPresence = (n) => create.jobPresence(n), birthLog = () => create.createdLog() } = {}) {
  let slug;
  try { slug = create.slugFor(shown); } catch { return null; }
  if (!slug) return null;
  const dir = guideFolder(slug);
  if (!dir || !fs.existsSync(dir)) return null;
  let found = isGuideFolder(slug);
  let byBirth = false;
  if (!found) {
    let line = null;
    try {
      const lines = birthLog();
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const e = lines[i];
        if (!e || (e.outcome !== create.OUTCOME.CREATED && e.outcome !== create.OUTCOME.PARTIAL)) continue;
        let key = typeof e.slug === 'string' && e.slug ? e.slug : null;
        if (!key) { try { key = create.slugFor(String(e.name || '')); } catch { key = null; } }
        if (key === slug) { line = e; break; }
      }
    } catch { line = null; }
    let id = null;
    try { id = (store.readProfile(slug) || {}).id || null; } catch { id = null; }
    found = Boolean(line && create.isAutoGuideBirth(line, module.exports) && line.id && id && line.id === id);
    if (found) byBirth = true;
  }
  if (!found) return null;
  let job = 'unknown';
  try { const j = jobPresence(slug); job = j === 'yes' || j === 'no' ? j : 'unknown'; } catch { job = 'unknown'; }
  return { name: slug, job, byBirth };
}

/* kosmos#8484: a guide name held by something left over (a folder with no job, a job with no folder, an agent on
   the removed list) stops the seed, and it stays stopped until that is cleared: a board that stopped in the middle of
   making the guide leaves exactly this, with no marker and no birth line, so it cannot be told from a person's
   leftover and is not adopted. The Settings page used to say "Try again in a moment", which was false until the
   person deleted it. This is the sentence to say instead, built from create's own refusal (which already says, per
   platform, how to free the name), with the choice of another name taken out, since the guide's name is not theirs
   to pick. null for every other refusal, which keeps its old wording. */
const HELD_BY_LEFTOVER = /there is already a folder for an agent called|though there is no folder for it\. Pick another name, or|is on your removed list|though Kosmos cannot find a folder for it\. Pick another name|though its folder cannot be reached: .* Pick another name\. If that agent is gone for good|from a startup file Kosmos did not make here \(.*\)\. Pick another name, or|systemd is still running something called .*, though its startup file is gone\. Pick another name, or|though there is nothing else left of it\. Pick another name, or/;   // the last three: kosmos#8491
function heldSentence(shown, because) {
  const s = String(because || '');
  if (!HELD_BY_LEFTOVER.test(s)) return null;
  /* The removed-list refusal also offers putting the agent back, which keeps the name taken: only deleting what was
     left of it frees the name for the guide. */
  if (/is on your removed list/.test(s)) {
    return `Kosmos did not set up the Kosmos Guide, because the name ${shown} is in use. ${shown} is on your removed list. To free the name, delete what was left of it from "Show removed agents" at the bottom of the Agents tab. Then choose Set it up now.`;
  }
  const how = s.replace(/^(?!systemd )[a-z]/, (c) => c.toUpperCase())   // systemd keeps its own lowercase name
    .replace(/Pick another name, or free it with: /, 'To free the name, run: ')   // the Linux job-only form
    // The Windows task forms (create.win32HeldTaskWords, kosmos#8466).
    .replace(/Pick another name, or free this one: /, 'To free the name: ')
    .replace(/Pick another name\. If that agent is gone for good, you can free this (?:one|name): /, 'If that agent is gone for good, you can free the name: ')
    .replace(/, then try again here\.$/, '.')   // "Then choose Set it up now" follows
    .replace(/Pick another name, or ([a-z])/, (m, c) => 'To free the name, ' + c)
    .replace(/, which frees the name\.$/, '.')   // "To free the name" already says it
    .replace(/([^.!?])$/, '$1.');   // kosmos#8491: any form that ends without a full stop (the systemd form ends on its command)
  return `Kosmos did not set up the Kosmos Guide, because the name ${shown} is in use. ${how} Then choose Set it up now.`;
}


/* kosmos#11282: whether `g` (existingGuide's answer) is the OTHER computer's guide, come back as a folder with a
   personal backup. Its folder stopped this Kosmos's own guide, and the list of restored agents leaves it out, because
   this Kosmos makes its own: so there was none at all. Only all of these make it one: this Kosmos was made by a
   restore, the folder carries the guide's marker, its startup job is PROVEN absent, and this Kosmos has no record of
   it (restoredagents.known: no profile, not removed). A guide made here that lost its job has a profile, so it keeps
   the answer below. Any doubt is no. */
function fromRestore(g) {
  if (!g || g.byBirth || g.job !== 'no') return false;
  try {
    const ra = require('./restoredagents');
    // isHere reads a mark it cannot look at as restored, and known reads a damaged profile as none: both asked again here.
    if (!ra.isHere() || !fs.lstatSync(path.join(path.dirname(store.ROOT), require('./restoreworld').RESTORED_MARK)).isFile()) return false;
    try { JSON.parse(fs.readFileSync(store.profilePath(g.name), 'utf8')); } catch (e) { if (!e || e.code !== 'ENOENT') return false; }
    return ra.known(g.name) === false;
  } catch { return false; }
}

/* Moves such a folder out of the agents' folder into this Kosmos's own, `old-guide-` and a random end, so the guide can
   be made under its name. Never deleted. The new guide shows the old one's messages with the person, which are stored by
   name; its Claude session and its own notes stay in the folder set aside. False when one could not be moved. */
const OLD_GUIDE = 'old-guide-';
function setAsideRestoredGuides(deps) {
  for (const candidate of [GUIDE_NAME, GUIDE_FALLBACK_NAME]) {
    const g = existingGuide(candidate, deps);
    if (!fromRestore(g)) continue;
    try {
      const to = path.join(path.dirname(store.ROOT), OLD_GUIDE + require('node:crypto').randomBytes(4).toString('hex'));
      fs.renameSync(guideFolder(g.name), to);
    } catch { return false; }
  }
  return true;
}

/* What the old guide made for the person goes into the new one's Files folder, where they see it and the next backup
   takes it. Every folder set aside is looked at, not only this try's: a guide can be refused after the move (no runner
   for the first model) and made by a later try. Never over a file already there; what cannot be moved stays. */
function carryFiles(agentName) {
  const real = (d) => { try { return fs.lstatSync(d).isDirectory(); } catch { return false; } };
  const here = path.dirname(store.ROOT);
  let folders = [];
  try { folders = fs.readdirSync(here).filter((n) => n.startsWith(OLD_GUIDE)).map((n) => path.join(here, n)).filter(real); } catch { /* none */ }
  const dir = folders.length ? guideFolder(agentName) : null;
  if (!dir || !real(dir)) return;
  const to = path.join(dir, 'Files');
  for (const from of folders.map((f) => path.join(f, 'Files'))) {
    try {
      if (!real(from)) continue;
      fs.mkdirSync(to, { recursive: true });
      if (!real(to)) return;
      for (const n of fs.readdirSync(from)) {
        let there = true;
        try { fs.lstatSync(path.join(to, n)); } catch (e) { there = !(e && e.code === 'ENOENT'); }
        if (!there) { try { fs.renameSync(path.join(from, n), path.join(to, n)); } catch { /* stays where it is */ } }
      }
    } catch { /* stays where it is */ }
  }
}

/* kosmos#8484: a guide already made under either name, as the seed's answer, or null when there is none. Both names
   are checked, so a guide under "Josh AI" (made when the person's own Josh held the first name) is found too.
   - with its startup job: adopted ({ seeded: true, adopted: true }), never made again;
   - with its job PROVEN gone: no flag (it would say "seeded" about a guide that never answers), no second guide, and
     a sentence saying how to clear it;
   - with a job that could not be looked at: nothing made and nothing advised (telling a person to delete a guide
     that may be working is the worse error); the next try looks again.
   No model is needed, so ensureGuide asks this before any live check. */
function adoptExisting(deps) {
  /* Both names are looked at before answering, so a healthy guide under one name is adopted even when the other
     name holds a broken one (the duplicate this card describes leaves exactly that pair). */
  const found = [];
  for (const candidate of [GUIDE_NAME, GUIDE_FALLBACK_NAME]) {
    const g = existingGuide(candidate, deps);
    if (!g || fromRestore(g)) continue;   // kosmos#11282: not this Kosmos's guide; setAsideRestoredGuides moves it
    /* A guide the person removed (its job file stays on disk) is not adopted as here, and none is made beside it:
       it is put back, which is the person's choice. A removed list that cannot be read is not known either way. */
    let removed = 'unknown';
    try {
      // removedNames, not isRemoved: isRemoved reads an unreadable list as empty, which would say "not removed".
      const rn = require('./remove').removedNames();
      if (rn && rn.ok === true) removed = rn.names.includes(create.cleanName(g.name)) ? 'yes' : 'no';
    } catch { removed = 'unknown'; }
    found.push({ candidate, g, removed });
  }
  const ok = found.find((f) => f.removed === 'no' && f.g.job === 'yes');
  if (ok) {
    const marked = ok.g.byBirth ? markGuideFolder(ok.g.name) : true;
    /* Known only by its birth line and the marker would not write: the board would not treat the folder as the guide
       (no guards at start, the page route refuses it), so flagging it would leave that for good. Not known yet. */
    if (!marked) return { seeded: false, state: 'unclear', reason: `could not mark the setup guide ${ok.g.name}'s folder`, guideUnchecked: ok.g.name };
    return { seeded: true, name: ok.g.name, adopted: true, avatarCopied: false, marked };
  }
  const f = found[0];
  if (!f) return null;
  const { candidate, g } = f;
  if (f.removed === 'yes') {
    return { seeded: false, reason: `the setup guide ${g.name} is on the removed list`, guideRemoved: g.name,
      because: `Your Kosmos Guide, ${candidate}, is on your removed list, so Kosmos did not make another. Put it back from "Show removed agents" at the bottom of the Agents tab.` };
  }
  if (f.removed === 'no' && g.job === 'no') {
    return { seeded: false, reason: `the setup guide ${g.name} is there but has no startup job, so it cannot run`, guideWithoutJob: g.name,
      because: `Your Kosmos Guide, ${candidate}, is on this computer but is not set to start, so Kosmos did not make another. Open ${candidate} under Agents and delete what was left of it, then choose Set it up now.` };
  }
  return { seeded: false, state: 'unclear', reason: `could not check whether the setup guide ${g.name} is removed or has its startup job`, guideUnchecked: g.name };
}

/* kosmos#8484: what a guide made before this board ran may have missed (the board can stop after the create and
   before the post-create steps): the guide's guards and secrets line (refreshGuideGuards, which the board also runs at
   every start), the section on its apps (refreshGuideApps, kosmos#10935), and its picture when it has none. A picture already there is never replaced. Best-effort. */
function finishAdoptedGuide(name, avatarDir) {
  const out = { guarded: false, avatarCopied: false };
  try { out.guarded = refreshGuideGuards({ name }).guarded === true; } catch { /* the start-time refresh tries again */ }
  try { refreshGuideApps({ name }); } catch { /* the start-time refresh tries again */ }
  try { if (!store.avatarPath(name)) out.avatarCopied = copyGuideAvatar(name, avatarDir); } catch { /* initials */ }
  return out;
}

/*
 * Seed the setup assistant if it has never been seeded. Returns:
 *   { seeded: true, name, avatarCopied, marked } -- created
 *   { seeded: true, name, adopted: true, ... }   -- kosmos#8484: a guide already made, adopted (adoptExisting)
 *   { seeded: false, reason: '<why>' }            -- did not create (all benign), and per kosmos#8484 maybe
 *     `because` (a sentence for the person), `state: 'unclear'`, and one of namesTaken, heldByAgent,
 *     guideRemoved, guideWithoutJob, guideUnchecked, which ensureGuide reads
 *
 * `model` ({ provider, account }) picks what it runs on; ensureGuide passes the
 * first connected one. NEVER throws: its automatic caller (ensureGuide) runs at
 * Giddy Up, which has already succeeded, and from a sweep; a helper is a nicety
 * that must not turn either into an error. The caller writes the once-ever flag
 * on `seeded: true`.
 */
/* `platform` (kosmos#8466) is TESTS ONLY: it lets a test pin the macOS and Linux rule from a Windows host. `deps`
   (kosmos#8484) is TESTS ONLY too: the look for a guide already made (adoptExisting). */
function seedSetupAssistant({ createAgent, hasConnectedAccount = defaultHasConnectedAccount, avatarDir, model, platform, deps } = {}) {
  if (typeof createAgent !== 'function') return { seeded: false, reason: 'no createAgent provided' };
  if (setupAssistantSeeded()) return { seeded: false, reason: 'already seeded' };

  /* kosmos#8484: a guide already made is adopted, or stops the seed, before any create (adoptExisting). */
  const pre = adoptExisting(deps);
  if (pre) return pre.seeded ? { ...pre, ...finishAdoptedGuide(pre.name, avatarDir) } : pre;

  // A live agent needs a model. Gate on a connected account rather than create a
  // KeepAlive agent that would loop on auth failure (see the header note).
  let connected;
  try { connected = !!hasConnectedAccount(); } catch { connected = false; }
  if (!connected) return { seeded: false, reason: 'no connected account to run the assistant on' };
  /* kosmos#11282: only now, with a model to run one on. Not final: the next try moves it. */
  if (!setAsideRestoredGuides(deps)) return { seeded: false, state: 'unclear', reason: 'the setup guide that came back from the backup could not be set aside' };

  let out;
  let name;
  const passed = [];   // kosmos#8484: the names moved past, with create's refusal for each
  for (const candidate of [GUIDE_NAME, GUIDE_FALLBACK_NAME]) {
    name = candidate;
    try {
      /* #3894: this path sends no created-agent beacon, on purpose: the person made no
         choice here, and the create form's box is where that choice lives. #4350: the guide is
         also left OUT of the public count (create.isAutoGuideBirth), since the person did not
         create it; what happened here reaches the collector as the install ping's `guide`
         state instead. */
      out = createAgent({
        name,
        role: SETUP_ROLE_KEY,
        createdBy: GUIDE_CREATED_BY,
        purpose: `${GUIDE_PURPOSE_PREFIX}, ${GUIDE_TAG} (auto-created when a model was connected, #3034/#3660)`,
        /* The model that was connected, so an OpenAI-only (or Gemini, Grok) person gets a
           guide that can run; absent, createAgent's own default (Claude) applies. */
        ...(model && model.provider ? { provider: model.provider } : {}),
        ...(model && model.account ? { account: model.account } : {}),
      });
    } catch (err) {
      // createAgent is not expected to throw (it returns a refusal outcome), but
      // if it does, swallow it -- onboarding has already completed.
      return { seeded: false, reason: 'create threw: ' + String((err && err.message) || err) };
    }
    /* Only a TAKEN name moves on to the fallback; any other refusal (no runner) would
       refuse the fallback the same way. The sentence is create.js's own. */
    const refused = Boolean(out && out.outcome !== create.OUTCOME.CREATED);
    let taken = refused && /already an agent called/.test(String(out.because || ''));
    /* kosmos#8466, Windows only: create.nameHeld now reads a Windows agent's Scheduled Task, which changes two of
       create's sentences there, so the sentence alone no longer decides on win32.
       - Anything at the folder path (a folder, a link, even one that leads nowhere): STOP, whatever the sentence. Main read a Windows guide as "already a folder" and
         stopped; with the task read, a healthy guide whose seeded flag is missing reads "already an agent called",
         which would move on and make a second guide beside it.
       - A leftover task with no folder (which now holds the name, where main overwrote it): move on, as for a taken
         name. Not a name on the removed list: main stopped there, and still does.
       Anything else, and macOS and Linux, exactly as before. A look that fails keeps the sentence's answer. */
    if (refused && (platform || process.platform) === 'win32') {
      try {
        const slug = create.slugFor(candidate);
        const held = create.nameHeld(slug, 'win32');
        /* Review 5: what is at the folder path, by lstat (as delete-leftover's settingsLeftovers and create's
           win32HeldTaskWords look), not nameHeld's existsSync, which reads a link that leads nowhere (a guide folder on
           a disk that is not connected) as nothing. Anything there, or a look that fails other than "not there", stops. */
        let nothingAtFolder = false;
        try { fs.lstatSync(create.workerDir(slug)); } catch (e) { nothingAtFolder = Boolean(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')); }
        if (held.folder || !nothingAtFolder) taken = false;
        else if (held.job && require('./remove').isRemoved(slug) !== true) taken = true;
      } catch { /* the sentence's answer stands */ }
    }
    if (!taken) break;
    passed.push({ name: candidate, because: String(out.because || '') });
  }

  if (!out || out.outcome !== create.OUTCOME.CREATED) {
    // Benign remaining case: createAgent refuses because the Claude runner is not
    // installed (its actual account/model refusal path). No flag is written.
    const because = (out && out.because) || '';
    /* kosmos#8484: and when the last name is a real agent's but a name moved past was a LEFTOVER's (a Windows task
       with no folder, since #8466), it is that leftover the person can clear, so its sentence is given: "Two of your
       agents already use the Kosmos Guide's names" would be false. */
    const firstLeft = passed.find((x) => !/already an agent called/.test(x.because));
    const lastIsAgent = /already an agent called/.test(because);
    const held = heldSentence(name, because) || (firstLeft && lastIsAgent ? heldSentence(firstLeft.name, firstLeft.because) : null);
    /* names-taken only when BOTH names were refused as real agents' (create's folder-and-job sentence for each): on
       Windows since #8466 a real Josh stops the loop at the first name, and one refusal is not "two of your agents". */
    const bothAgents = !held && passed.length === 2 && passed.every((x) => /already an agent called/.test(x.because));
    /* And one real agent that stopped the loop at its name (Windows, since #8466: a folder there stops): true words
       for it, and, like names-taken, it does not clear by waiting (ensureGuide holds it for the process). */
    const oneAgent = !held && !bothAgents && lastIsAgent;
    const agentWords = oneAgent ? `Kosmos did not set up the Kosmos Guide, because one of your agents is already called ${name}. Rename it, restart Kosmos, then choose Set it up now.` : null;
    return { seeded: false, reason: 'not created: ' + (because || (out && out.outcome) || 'unknown'),
      ...(held ? { because: held } : {}), ...(bothAgents ? { namesTaken: true } : {}), ...(agentWords ? { because: agentWords, heldByAgent: true } : {}) };
  }

  const avatarCopied = copyGuideAvatar(out.name || name, avatarDir);
  const marked = markGuideFolder(out.name || name);
  if (require('./restoredagents').isHere()) carryFiles(out.name || name);   // kosmos#11282
  return { seeded: true, name: out.name || name, avatarCopied, marked };
}

/*
 * WHEN the guide is created (#3660, Splinter 19:06): the first time a model is connected
 * on an install that has been through setup since this shipped.
 *
 * 🔑 ARMED, NOT MERELY "A MODEL IS CONNECTED". Every install that predates this has
 * models connected and no seed flag, so a bare "connected and not seeded" check would
 * put an agent called Josh on every existing board the moment this ships. First-run
 * completion (Giddy Up) ARMS it: at Giddy Up if a model is already connected, or later,
 * the first time one is. Since #3760 (Josh, 2026-09-25) an install that finished first run
 * before the guide existed is ALSO armed, once, at board start (armExistingInstall below),
 * so existing installs get the guide too, under the same off switch as a new user.
 */
function armPath() { return path.join(store.ROOT, 'setup-assistant-armed.json'); }

function isArmed() {
  try { return fs.existsSync(armPath()); } catch { return false; }
}

/* Written at first-run completion. Best-effort: an unarmed install simply never gets
   an automatic guide, which is the safe direction. */
function armSetupAssistant() {
  try {
    if (!fs.existsSync(armPath())) fs.writeFileSync(armPath(), JSON.stringify({ at: new Date().toISOString() }) + '\n', 'utf8');
    return true;
  } catch { return false; }
}

/*
 * #3760, Josh 2026-09-25 11:07 (0.6.94): "anybody that has a current install won't have the helper agent. Is
 * there a way to activate that for existing users and then allow them the ability to turn it off, like we
 * normally would let new users turn it off". So an install that finished first run BEFORE the guide existed
 * is armed once, at board start after the update, exactly as Giddy Up arms a new one. Everything after
 * arming is the new-user path unchanged: ensureGuide still creates at most one guide ever (the seeded flag),
 * never while the person has turned setup assistance off, and never without a model.
 * - A fresh install KNOWN to be still in onboarding is left to Giddy Up, so it is unchanged.
 *   `firstRunSeen` is firstrun.seen(). #4405 (Josh 2026-09-28 14:53: "default that on so everybody gets
 *   it and has to turn it off"): a first-run flag we could not read (known: false) now ARMS too, as first
 *   run itself treats it as done; it used to leave such an install without a guide for good (a real user's state on 0.7.05).
 *   The person's switch still decides (ON by default, OFF only when they turned it off).
 * - Already armed is a no-op, so this runs once per install, and a guide someone removed is not re-created
 *   (the seeded flag is once-ever; the arm file never grants a second).
 * Returns { armed: true } when it armed now, else { armed: false, reason }. Never throws.
 */
function armExistingInstall({ firstRunSeen } = {}) {
  try {
    if (isArmed()) return { armed: false, reason: 'already armed' };
    const seen = typeof firstRunSeen === 'function' ? firstRunSeen() : null;
    if (!seen || (seen.known === true && seen.done !== true)) return { armed: false, reason: 'first run not finished' };
    fs.writeFileSync(armPath(), JSON.stringify({ at: new Date().toISOString(), via: 'update' }) + '\n', 'utf8');
    return { armed: true };
  } catch (err) {
    return { armed: false, reason: 'could not arm: ' + String((err && err.message) || err) };
  }
}

/* The providers, in the order the person sees them (Josh 17:05, #3651), each with the
   module that lists its accounts. Only a LISTED account counts as connected. */
const MODEL_PROVIDERS = Object.freeze([
  ['anthropic', './accounts'],
  ['openai', './openaiaccounts'],
  ['google', './geminiaccounts'],
  ['xai', './grokaccounts'],
]);

/* A DEFAULT Gemini or Grok key is the one account create's gate lets through unchecked
   (it cannot see the launch environment's key door, so it fails open for a default row).
   The guide is created only on a model that can run, so for those two it also asks the
   provider's own live check, and a key the provider positively rejects is refused. A
   default Grok SUBSCRIPTION is already live-checked by the gate, so it is not asked twice. */
const LIVE_CHECK_DEFAULT = new Set(['google', 'xai']);
const defaultLive = async (mod, dir) => {
  const m = require(mod);
  const live = await m.checkLive(dir);
  return !(live && live.state === m.STATE.NONE);
};

/* Every listed account, in provider order, and a fingerprint of the set. Cheap: the four
   list() calls read config, never the network. */
function listedModels({ listFor = (mod) => require(mod).list() } = {}) {
  const rows = [];
  let failed = false;   // a provider that could not be read: nothing is known about it (#3660 reads this)
  for (const [provider, mod] of MODEL_PROVIDERS) {
    let got;
    try { got = listFor(mod); } catch { got = []; failed = true; }
    if (!Array.isArray(got)) continue;
    for (const row of got) {
      if (!row || typeof row.dir !== 'string') continue;
      rows.push({ provider, mod, dir: row.dir, account: row.isDefault ? null : row.dir, authMode: row.authMode || null,
        who: [row.email || '', row.keyTail || ''].join('/') });
    }
  }
  /* WHO is in the fingerprint, not just WHERE: a new key or a different sign-in in the same
     folder is a new connection (review round 6). Two changes are invisible here, and the
     one-hour cap below bounds both: re-signing in to the SAME account in place, and a new
     key pasted over a Claude API-key account (Claude rows carry no key suffix, and the
     listing should not start exposing one for this). */
  return { rows, failed, fingerprint: rows.map((r) => `${r.provider}:${r.dir}:${r.authMode || ''}:${r.who}`).join('|') };
}

/* #3660: the guide agent's card, read as "their model cannot answer right now": the three states #3723
   surfaces (a usage limit or no credits, a rejected login, the provider unreachable after its retries).
   { problem, runner } or null. Josh, 2026-09-25 07:22: then the bubble falls back to the hosted assistant
   for that chat, and goes back to their model once it answers. */
function guideFailure(card) {
  const { STATE } = require('./status');   // lazy: status requires create, which the seed uses
  if (!card || ![STATE.RATE_LIMITED, STATE.AUTH_FAILED, STATE.CONNECTION_LOST].includes(card.state)) return null;
  return { problem: card.state, runner: typeof card.runner === 'string' && card.runner ? card.runner : null,
    providerName: require('./accountproblem').providerOf(card) };   // #5977: a guide on Qwen is named Qwen, not OpenAI
}

/* #3660: whether the bubble may use the hosted assistant (Kosmos's own model) here. Before the person has any
   model of their own; and, once they have one, only while their guide cannot answer (`failing`, from
   guideFailure; Josh 2026-09-25 07:22). An install that has a working model, or a model and no guide, does not
   spend the shared allowance on Kosmos's key. And only where a connector is at a real path
   (remote.hostedAvailable), so a source checkout or a check sandbox never offers it. */
function hostedConnector(available = () => require('./remote').hostedAvailable()) {
  try { return available() === true; } catch { return false; }
}
function hostedWhy({ available = undefined, listed = () => listedModels(), failing = () => null } = {}) {
  if (!hostedConnector(available)) return { ok: false, why: 'no_connector' };
  /* A guide that cannot answer is on a model they connected (the seed creates a guide only once a model is
     connected, and setupGuideNow checks its marker), so the listing is not needed to know it. `failing`
     THROWS when the guide's card could not be read: that is not known, so 'unchecked' (a retryable 503 on
     the hosted route), never 'own_model', which would end a fallback chat over a board hiccup. */
  let f = null;
  try { f = failing(); } catch { return { ok: false, why: 'unchecked' }; }
  if (f) return { ok: true, why: 'own_model_failing' };
  let got;
  try { got = listed(); } catch { return { ok: false, why: 'unchecked' }; }
  /* A provider that could not be read may be the one they connected: not known, so not offered, and not said to be theirs. */
  if (!got || got.failed === true) return { ok: false, why: 'unchecked' };
  const rows = got.rows;
  return rows.length === 0 ? { ok: true, why: null } : { ok: false, why: 'own_model' };
}
function hostedOffered(deps) { return hostedWhy(deps).ok; }

/* #3734: an existing guide was born told it never creates agents. Replace that paragraph, once, with the
   current hands-off and make-agents lines, in the marked guide folder only.
   #3947: likewise its "Who you are" paragraph, which told it to say it is an AI in its first answer; the
   greeting says that now. Each old paragraph is replaced only where it is still word for word, so a
   guide whose instructions the person reworded is left alone. The running guide reads its new
   instructions from its next session. { changed: boolean } */
function refreshGuideRole({ name = guideName(), isGuide = isGuideFolder } = {}) {
  if (!name || !isGuide(name)) return { changed: false };
  const roles = require('./roles');
  const instructions = require('./instructions');
  let cur;
  try { cur = instructions.read(name); } catch { return { changed: false }; }
  if (!cur || !cur.exists || typeof cur.text !== 'string') return { changed: false };
  const swaps = [
    { old: roles.HANDS_OFF_LINES_BEFORE_3734.join('\n'),
      now: [...(roles.SETUP_HANDS_OFF ? roles.HANDS_OFF_LINES : []), ...(roles.SETUP_MAKES_AGENTS ? roles.MAKE_AGENTS_LINES : [])].join('\n'),
      because: 'Kosmos let the setup guide make agents for you' },
    { old: roles.WHO_YOU_ARE_LINES_BEFORE_3947.join('\n'), now: roles.WHO_YOU_ARE_LINES.join('\n'),
      because: 'the setup guide\'s greeting now says it is an AI, so its answers go straight to helping' },
  ];
  let text = cur.text;
  const why = [];
  for (const s of swaps) {
    if (!text.includes(s.old)) continue;
    text = text.replace(s.old, () => s.now);
    why.push(s.because);
  }
  if (!why.length) return { changed: false };
  try {
    instructions.write(name, text, cur.version, undefined, { who: 'kosmos', because: why.join('; ') });
    return { changed: true };
  } catch { return { changed: false }; }
}

/* Could a guide run on this listed account? create's own gate, plus the default-key check
   above. A live check that errors is uncertainty, not a refusal (create's own rule). */
async function usable(row, { connectable = (q) => create.accountConnectable(q), liveDefault = defaultLive } = {}) {
  let gate;
  try { gate = await connectable({ provider: row.provider, accountDir: row.account }); }
  catch (err) {
    /* create's gate returns a state for every environmental case, so a throw is a bug in
       our own code. Same rule as create (#1916): fail OPEN, and say so loudly, rather than
       silently calling every model unusable and retrying forever with no trail. */
    console.error('#3660: setup guide account check errored (failing open):', (err && err.stack) || err);
    gate = { ok: true };
  }
  if (!(gate && gate.ok)) return false;
  if (row.account === null && LIVE_CHECK_DEFAULT.has(row.provider) && row.authMode !== 'subscription') {
    let alive;
    try { alive = await liveDefault(row.mod, row.dir); } catch { alive = true; }
    if (!alive) return false;
  }
  return true;
}

/* After a try that reached a live check and did not create (a dead sign-in, a rejected
   key, a refused create), the next try waits: 10 minutes, doubling each time, at most a
   HOUR. The check can be a live `claude -p` (a real request on their account) and the
   sweep runs every minute, so a failure that never clears costs one check an hour. A
   change in what is listed or who is signed in (they just connected something) skips the
   wait and resets it, and Giddy Up never waits: the guide is created the moment a model is
   connected (reviews 4 and 6). The hour, not a day, bounds the one change nobody can see
   from here: signing in again to the same account in the same place. */
const RETRY_AFTER_MS = 10 * 60 * 1000;
const RETRY_MAX_MS = 60 * 60 * 1000;
let inFlight = null;
let lastFailedAt = 0;
let failures = 0;
let failedFingerprint = null;
/* Set once a guide is created in this process, whatever happened to the flag write, so a
   failed write (full disk) cannot let the next sweep tick create a second guide. */
let createdHere = false;
/* Both guide names already taken by other agents: that does not clear by itself, so it is
   final for this process rather than an hourly live check plus refused creates forever
   (review round 8). A board restart tries once more. */
let namesTaken = false;
/* kosmos#8484: one real agent holding the guide's name where the seed does not move on (Windows): final for this
   process, as namesTaken is, with its sentence kept for the page. A board restart tries once more. */
let heldByAgent = null;

function retryWaitMs() {
  return Math.min(RETRY_MAX_MS, RETRY_AFTER_MS * Math.pow(2, Math.max(0, failures - 1)));
}

/**
 * Create the guide if, and only if: the automatic path is on, this install is armed,
 * it has never been seeded, and a model is connected (`explicit`, below, only arms and skips the retry wait). Tries each connected model in
 * order until one creates (a refused create on the first does not strand a working
 * second). Idempotent and single-flight: a Giddy Up and a sweep tick arriving together
 * create at most one. Never throws. Resolves { seeded, state?, name?, reason?, because? }: `state` is one
 * of guidestate.STATES, absent only for a retry wait (which says nothing new; #4350), or 'unclear' (kosmos#8484: a
 * guide is there and could not be checked), which the page words and guidestate does not record. `because` is a
 * sentence for the person when a refusal will not clear by waiting.
 * `explicit` (#4405) is the PERSON switching the assistant on in Settings > Help on an install that has never
 * had a guide: it arms the install and skips the retry wait (a click deserves a real try; a dead sign-in costs
 * one live check per click). Every other gate stands, the never-seeded one included: a guide that was made and
 * then removed is RESTORED by the caller (/api/settings), never made a second time.
 * `deps` is TESTS ONLY: listFor / connectable / liveDefault (the account seams),
 * enabled / settings (the switches), avatarDir, jobPresence / birthLog (kosmos#8484's look for an existing
 * guide) and platform (the seed's #8466 seam). Production passes none.
 */
function ensureGuide({ createAgent, via = 'model-connected', now = Date.now(), deps = {}, explicit = false } = {}) {
  if (inFlight) return inFlight;
  /* Test servers run with AGENT_WORKFORCE_DRY_RUN=1, and with a signed-in sandbox account
     they would each create a guide nobody asserts (review round 2, measured). So under dry
     run it is off unless a test turns it on with AGENT_WORKFORCE_SETUP_GUIDE=on. */
  const dryRun = process.env.AGENT_WORKFORCE_DRY_RUN === '1' && process.env.AGENT_WORKFORCE_SETUP_GUIDE !== 'on';
  const enabled = deps.enabled !== undefined ? deps.enabled : (FIRSTRUN_AUTOCREATE_ENABLED && !dryRun);
  // 'disabled' is what a board under AGENT_WORKFORCE_DRY_RUN=1 records (the browser checks):
  // the board's sweep is gated on FIRSTRUN_AUTOCREATE_ENABLED only, and this check stops it here.
  if (!enabled) return Promise.resolve({ seeded: false, state: 'disabled', reason: 'the automatic setup guide is switched off' });
  /* The cheap, permanent answers first: on an existing (unarmed) or already-seeded install
     the sweep then costs one stat a minute. */
  if (!isArmed() && !explicit) return Promise.resolve({ seeded: false, state: 'not-armed', reason: 'not armed (first run is not finished)' });
  if (createdHere || setupAssistantSeeded()) return Promise.resolve({ seeded: false, state: 'seeded', reason: 'already seeded' });
  if (namesTaken) return Promise.resolve({ seeded: false, state: 'names-taken', reason: 'both guide names are taken by other agents' });
  if (heldByAgent) return Promise.resolve({ seeded: false, state: 'refused', reason: 'a guide name is held by another agent', because: heldByAgent });
  /* "Close forever" (the bubble's switch) also means: no guide agent later. */
  let wanted = true;
  try { wanted = settingFrom(deps.settings !== undefined ? deps.settings : store.readSettings()).on; } catch { wanted = true; }
  if (!wanted) return Promise.resolve({ seeded: false, state: 'off', reason: 'the person turned setup assistance off' });
  /* #4405: the person asking for it (and not switched off) arms the install, so a model connected later still makes one. */
  if (explicit) armSetupAssistant();
  /* kosmos#8484: a guide already on this computer needs no model, so it is found before the paid live check below.
     Adopted, the flag is written (naming it, no provider: it runs on whatever it was made with). Otherwise nothing is
     made, and a guide whose job is proven gone says how to clear it. No back-off: the look is a few file reads. */
  const seedDeps = { ...(deps.jobPresence ? { jobPresence: deps.jobPresence } : {}), ...(deps.birthLog ? { birthLog: deps.birthLog } : {}) };   // tests only
  const pre = adoptExisting(seedDeps);
  if (pre && pre.seeded) {
    createdHere = true;
    markSetupAssistantSeeded({ name: pre.name, via, adopted: true });
    return Promise.resolve({ ...pre, ...finishAdoptedGuide(pre.name, deps.avatarDir), state: 'seeded' });
  }
  if (pre) return Promise.resolve({ seeded: false, state: pre.state || 'refused', reason: pre.reason, ...(pre.because ? { because: pre.because } : {}) });
  const listed = listedModels(deps);
  if (!listed.rows.length) return Promise.resolve({ seeded: false, state: 'no-model', reason: 'no model connected yet' });
  const changed = failedFingerprint !== null && listed.fingerprint !== failedFingerprint;
  if (changed) { lastFailedAt = 0; failures = 0; }
  if (!explicit && via !== 'first-run' && lastFailedAt && now - lastFailedAt < retryWaitMs()) return Promise.resolve({ seeded: false, reason: 'waiting before trying again' });
  inFlight = (async () => {
    /* kosmos#8484: `because` is a sentence for the person (seed's heldSentence), passed on when there is one. */
    const fail = (reason, state = 'refused', because = null) => { lastFailedAt = now; failures += 1; failedFingerprint = listed.fingerprint; return { seeded: false, state, reason, ...(because ? { because } : {}) }; };
    try {
      let last = null;
      for (const row of listed.rows) {
        if (!(await usable(row, deps))) continue;
        const model = { provider: row.provider, account: row.account };
        /* hasConnectedAccount is already answered, more strictly, by usable() (any
           provider, create's own gate); the seed's default check is Claude-only and would
           refuse an OpenAI-only person, so it is bypassed here on purpose. */
        const seed = seedSetupAssistant({ createAgent, hasConnectedAccount: () => true, avatarDir: deps.avatarDir, model, deps: seedDeps,
          ...(deps.platform ? { platform: deps.platform } : {}) });   // platform: tests only (#8466's seam)
        if (seed && seed.seeded) {
          createdHere = true;
          markSetupAssistantSeeded(seed.adopted ? { name: seed.name, via, adopted: true } : { name: seed.name, via, provider: model.provider });   // kosmos#8484: adopted, no provider
          lastFailedAt = 0;
          failures = 0;
          failedFingerprint = null;
          return { ...seed, state: 'seeded' };
        }
        last = seed;
        /* Both names taken: that is about the NAME, not the model, so the next model would
           be refused the same way after paying for its live check. Stop here. */
        /* kosmos#8484: only two REAL agents are names-taken (the screen says "Two of your agents"); a leftover holding
           either name carries its sentence (seed.because) instead, below. */
        if (seed && seed.namesTaken) { namesTaken = true; break; }
        if (seed && seed.heldByAgent) { heldByAgent = seed.because; break; }
        /* kosmos#8484: and a name held by a leftover (seed.because) or a guide found between the look above and here:
           also about the name, so stop. Not final like namesTaken: clearing the leftover frees it. */
        if (seed && (seed.because || seed.guideWithoutJob || seed.guideUnchecked || seed.guideRemoved)) break;
        /* Refused on this model (its runner missing, say): try the next one. */
      }
      // A model listed but none usable (a dead sign-in, a failed live check) is its own gate,
      // not a refusal: nothing was asked to create.
      return fail(last ? ('not created: ' + (last.reason || 'refused')) : 'a model is listed but none could run yet',
        namesTaken ? 'names-taken' : (last && last.state === 'unclear') ? 'unclear' : last ? 'refused' : 'no-usable-model', (!namesTaken && last && last.because) || null);
    } catch (err) {
      // An internal failure reads 'refused' on /admin like a model refusal; the reason (kept
      // locally) tells them apart.
      return fail('ensureGuide failed: ' + String((err && err.message) || err));
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/* Test seam: forget the backoff between cases. */
function resetEnsureGuideForTests() { inFlight = null; lastFailedAt = 0; failures = 0; failedFingerprint = null; createdHere = false; namesTaken = false; heldByAgent = null; }

/*
 * The person's switch for the setup assistant bubble (#3034; Josh, 2026-09-24 18:02:
 * "the first time they hit the X to say close or like a close this forever function
 * ... a switch in settings somewhere for setup assistance that we tell them where it
 * is if they want to reactivate it").
 *
 * Stored in the board's settings (/api/settings), not the page's storage, for the
 * reason the tips switch (#3574) gives: page storage can come back empty, and then a
 * bubble somebody closed forever would come back.
 *   on     the Settings switch. false = "Close forever": no bubble at all.
 *   asked  the first-X choice (Close for now / Close forever) has been offered,
 *          so later closes just close.
 * The bubble, the X dialog and the Settings row are Mona's; this is only the state.
 */
const SETTING_DEFAULT = Object.freeze({ on: true, asked: false });
const SETTING_KEYS = Object.keys(SETTING_DEFAULT);

/** The stored setting with defaults filled in; anything malformed reads as the default. */
function settingFrom(stored) {
  const a = (stored && typeof stored.setupAssistant === 'object' && stored.setupAssistant) || {};
  const out = {};
  for (const k of SETTING_KEYS) out[k] = typeof a[k] === 'boolean' ? a[k] : SETTING_DEFAULT[k];
  return out;
}

/** Why a POSTed patch is refused, or null. A patch sets one or both keys, booleans only. */
function settingPatchProblem(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return 'that is not a valid setup assistant setting';
  const keys = Object.keys(patch);
  if (!keys.length) return 'that is not a valid setup assistant setting';
  for (const k of keys) {
    if (!SETTING_KEYS.includes(k)) return 'that is not a valid setup assistant setting';
    if (typeof patch[k] !== 'boolean') return 'that is not a valid setup assistant setting';
  }
  return null;
}

/** The whole setting after a valid patch, so a write of one key never drops the other. */
function mergeSetting(stored, patch) {
  const next = settingFrom(stored);
  for (const k of SETTING_KEYS) if (k in patch) next[k] = patch[k];
  return next;
}

module.exports = {
  shellStartPaths, SHELL_START_FILES, USER_WRITABLE_SHELL_DIRS,
  /* #5683: the token roots the guard denies, so engine/agentevents.js classes a refusal at them as the board's files. */
  tokenOnlyTokenRoots, kosmosHome, tokenOnlySettingsRules,
  ruleAbs,   // #4752 follow-up: exported so the Windows form is pinned from any host
  rulePath,
  rulePaths,
  readingsHoldGuide,
  legacyWinEquivalent,
  withNativeTwins,
  withRealTwins,   // #5664 step A
  isProtectedRule,   // #8437
  isIncidentalRule,   // #8437
  realOrLeafStrict,
  ruleUnwritable,
  migrateKept,
  finalDeny,
  boardCredentialPaths,
  ruleHasPatternChar,
  SETUP_ROLE_KEY,
  GUIDE_CREATED_BY,
  GUIDE_PURPOSE_PREFIXES,
  armPath,
  armSetupAssistant,
  guideDenyRules,
  guardGuideFolder,
  guardTokenOnlyFolder,
  realOrLeaf,
  refreshTokenOnlyGuards,
  launchPathDirs,
  managedSettingsPresent,
  refreshGuideGuards,
  refreshGuideApps,
  armExistingInstall,
  listedModels,
  hostedOffered,
  hostedWhy,
  guideFailure,
  hostedConnector,
  refreshGuideRole,
  usable,
  RETRY_AFTER_MS,
  RETRY_MAX_MS,
  ensureGuide,
  existingGuide,   // kosmos#8484
  heldSentenceForTests: heldSentence,   // kosmos#8484
  resetEnsureGuideForTests,
  SETTING_DEFAULT,
  settingFrom,
  settingPatchProblem,
  mergeSetting,
  GUIDE_NAME,
  GUIDE_FALLBACK_NAME,
  GUIDE_TAG,
  GUIDE_MARKER,
  isGuideFolder,
  isGuideFolderStrict,
  guideNameStrict,
  GUIDE_AVATAR_BASE,
  guideAvatarPath,
  refreshGuideAvatar,
  RETIRED_GUIDE_AVATARS,
  guideName,
  FIRSTRUN_AUTOCREATE_ENABLED,
  flagPath,
  setupAssistantSeeded,
  markSetupAssistantSeeded,
  defaultHasConnectedAccount,
  seedSetupAssistant,
  readGuardState,
  GUARD_STATE_DIR,
  SANDBOX_DENY_PREFIX_MAX,
  SANDBOX_DENY_RAW_MAX,
  sandboxDenySize,
};
