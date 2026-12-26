'use strict';

/**
 * #863 (Josh, 2026-08-25 10:41): a comma-joined project list with no "and"
 * before the last item reads as a run-on list with no ending -- worse, the
 * sentence this list sits inside (WROTE_WHY.on, below) is itself appended
 * to with ", and told it on its screen" (projects.js:2155), so with no "and"
 * of its own the last project name and "told it on its screen" read as the
 * SAME kind of list item. One item: the name alone. Two: "A and B". Three
 * or more: an Oxford comma before the final "and", the plainer of the two
 * common English conventions and the one that keeps the last item visually
 * distinct from a bare continuation.
 */
function andList(names) {
  const n = names.length;
  if (n === 0) return '';
  if (n === 1) return names[0];
  if (n === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[n - 1]}`;
}

/* Why this module writes an agent's file, in the reader's words, for the
   stale marker (#323). Kept up here, away from the verdict sentences the
   group-map pin scans for: these are not verdicts. */
const WROTE_WHY = {
  on: (names) => `Kosmos put it on ${names}`,
  off: 'Kosmos took it off its last project',
  colleagues: 'Kosmos updated the list of agents it can message',
  refreshed: 'Kosmos updated what it is told about its projects',   // kosmos#9466: the board-start refresh
};
/* #6180 (Josh, 10-14): an agent need not be on a project, so the write that takes it off its last one is marked quiet
   and the board draws no stale triangle for it. Only when nothing else is waiting: if the agent already runs on older
   instructions for ANY reason (a person's edit, or another Kosmos change such as who it reports to, which gets no told
   record), the quiet write would replace that record and hide it, so it is not quiet then. `prior` is the verdict
   before the write (staleness through toldOverride). Called at run time, after `instructions` (below) is loaded. */
function offWriteIsQuiet(why, prior) {
  if (why !== WROTE_WHY.off) return false;
  return !changeWaits(prior);
}
/* kosmos#9466: whether a change other than a quiet write of ours is waiting for the agent's next start. A quiet write (a
   refresh that changed no rule) reads STALE until then too, and hides nothing when replaced. */
function changeWaits(prior) {
  return !!prior && prior.state === instructions.STALENESS.STALE && !(prior.wroteBy && prior.wroteBy.quiet === true);
}
/* kosmos#9466: a board-start refresh that changed no standing rule owes no re-read, so it draws no stale triangle either,
   unless something else is waiting, or we cannot tell (no verdict, or unknown). */
function refreshIsQuiet(rulesChanged, prior) {
  return rulesChanged !== true && !!prior && prior.state !== instructions.STALENESS.UNKNOWN && !changeWaits(prior);
}

/**
 * Projects — the work, and which agents are on it.
 *
 * A project **is a folder on disk** (§4, Josh 2026-08-06). Not a container this
 * platform fills: a pointer at work the person already has, which is why an
 * agent can be aimed at a repo that already exists without us adding a single
 * file to it. Everything this module writes lives in app data, never in the
 * project folder (§7b).
 *
 * ⚠️ **Membership is an ORGANISING fact and never a boundary**, and that is the
 * one thing in this file that must not be softened later. Access levels were
 * dropped 2026-08-11: every agent runs at full permission, nothing is enforced,
 * and *a level that is not enforced is worse than none, because it is believed*
 * by somebody with no way to check. So nothing here returns a permission, and
 * nothing that consumes it may render one — no locks, no "access", no
 * "restricted", no wording implying an agent cannot reach something.
 *
 * ## What is actually true when you put an agent on a project
 *
 * Four claims are available and only three of them are ours to make:
 *
 * | Claim | | |
 * |---|---|---|
 * | this project is that folder | ✅ | we can stat it, and do, on every read |
 * | these agents are on this project | ✅ | it is our own record |
 * | we told this agent where the folder is | ✅ | we wrote the line and can show it |
 * | this agent **knows** it, works there, or is confined to it | ❌ | never |
 *
 * The fourth is false in three separate ways, which is why it gets its own
 * paragraph rather than a footnote. An instruction file is read ONCE, at
 * session start, so a running agent is still working from what it read at boot.
 * An agent may have no instruction file this product can write at all. And
 * nothing constrains where any agent goes regardless. Hence `told` below is a
 * verdict with a reason attached, never a boolean that reads as knowledge.
 */

const fs = require('node:fs');
const { execFileSync, spawn } = require('node:child_process');
const os = require('node:os');
const { cutUnits } = require('./textcut');
const path = require('node:path');
const crypto = require('node:crypto');
const filehash = require('./filehash');   // #6761: a Files row's sha256, hashed in the background
const win32explorer = require('./win32explorer');
const winpath = require('./winpath');   // #7229: which Windows spellings a project folder may have
const store = require('./store');
const instructions = require('./instructions');
// ⚠️ ONE rule for who answers, and it lives with the thread rather than being
// re-derived in the page. `web/index.html` ships as one file with no import
// mechanism, so a picker that worked out its own default would be a second
// answer to "who answers on this project" — this codebase's worst habit, and
// the exact question the screen this replaced said it was waiting on. So the
// project publishes the answer and the page renders it.
const chat = require('./chat');
const { kosmosCliShown, kosmosCliShownFor } = require('./clipath');
// One direction only: messages requires chat/store/limits, never projects,
// so this edge (for the colleagues-block heal in tellAgent) cannot cycle.
const messagesBlock = () => require('./messages');

const FILE = 'projects.json';

/**
 * How a folder is doing, asked every time rather than remembered.
 *
 * Scope §4 Q3: a project whose folder was moved or deleted is shown as
 * unreadable rather than quietly dropped. Dropping it is the failure this
 * codebase is built against — it turns "I cannot see this" into "this is not
 * here", and the person who put their work in that folder gets no signal at
 * all.
 */
const FOLDER = {
  READABLE: 'readable',
  MISSING: 'missing',
  NOT_A_FOLDER: 'not_a_folder',
  UNREADABLE: 'unreadable',
};

/**
 * Whether we managed to tell an agent where its project folder is.
 *
 * ⚠️ Three values, not two, and the third is the one that matters. `TOLD` and
 * `COULD_NOT` are the obvious pair; `NOT_TRIED` exists because a membership
 * recorded before we ever attempted the write must not read as a failed
 * attempt. Same reason the commitment store answers `unknown` for an agent that
 * has never reported: "we did not ask" and "we asked and could not" are
 * different facts, and collapsing them invents an answer.
 */
const TOLD = {
  TOLD: 'told',
  COULD_NOT: 'could_not',
  NOT_TRIED: 'not_tried',
};

/**
 * A plural sibling for each singular could_not because.
 *
 * The singular strings are written for a one-agent context ("this agent
 * has no folder…") and do not survive being quoted inside a plural frame:
 * "we could not tell ANY OF THEM … THIS AGENT has…" reads as a
 * contradiction (Mona Lisa's ruling, 2026-08-18). The screen's group line
 * asks here for the plural form; anything unmapped gets `null`, and the
 * screen states no reason it does not have rather than splicing.
 *
 * ⚠️ Keyed on the EXACT singular string, so an edited engine sentence
 * silently falls back to the reasonless group line instead of pairing
 * with a stale plural. Edit the singular, edit its row here.
 * ⚠️ NOTHING MAPS TO ITSELF ANY MORE. One row used to, and this line said so;
 * the trim that moved the outcome clause into the frame gave it a distinct
 * plural like every other row. I updated the TEST's comment about that in the
 * same commit and left this one standing, which is the class this file keeps
 * producing: the newest sentence is the least examined one.
 */
/* #3923: no page reads `becauseGroup` any more (the project notice replaced the group line), but
   this map stays: it is the list of every could_not sentence the engine authors, and the notice's
   coverage test reads it so a new sentence cannot reach the screen without a notice row. */
const GROUP_BECAUSE = new Map([
  /**
   * ⚠️ THE FRAME NAMES THE AGENTS, so these values carry `instructions`
   * themselves. An earlier frame named `instructions`, which made it the
   * antecedent for every pronoun after it AND asserted an object some of
   * these reasons deny exists ("...were not updated: none of them has one
   * yet"). Trimming the noun out of the values to stop it appearing twice
   * removed the only thing telling a reader what `them` meant, so the
   * property was real and optimising for it made the copy worse.
   *
   * 🛑 EDIT THE FRAME AND YOU MUST RE-RENDER EVERY ROW. (#3923: no page draws the
   * group line any more; the notice's coverage test reads this map.) They were written to
   * sit after "We could not update these agents about this folder: " and
   * nowhere else. The KEYS are the engine's verbatim singulars and are
   * authored at call sites in this file, `you.js` and `workerfile.js`.
   *
   * ⚠️ AND "ALL NINE" IS AN INSTRUCTION, NOT A CLAIM ABOUT WHAT WAS DONE.
   * When the frame changed, the row below said "we cannot tell they are THOSE
   * agents" and read as a second, different set under a frame saying THESE
   * agents. Nothing about that value looked edited, because nothing about it
   * WAS edited, which is the trap:
   *
   * 🔑 CHANGING A FRAME SILENTLY RE-POINTS EVERY DEICTIC IN EVERY VALUE UNDER
   * IT. A frame edit is a change to all nine sentences and only the frame
   * appears in the diff.
   *
   * All eighteen were checked against the new frame afterwards and only that
   * one row carried it.
   */
  ['it has no folder of its own on this computer yet',
    'none of them has a folder of its own on this computer yet'],
  ['it has no instructions file yet, and we will not create one',
    'none of them has an instructions file yet, and we will not create any'],
  ['we could not find an agent with exactly this name on this computer',
    'we could not find any of them by exactly these names on this computer'],
  ['something is running under this name, but we cannot tell that it is this agent',
    'something is running under these names, but we cannot tell they are these agents'],
  ['we could not check which agents are running',
    'we could not check which agents are running'],
  ['it keeps its instructions somewhere we cannot safely change',
    'they keep their instructions somewhere we cannot safely change'],
  ['its instructions changed while we were writing to them',
    'their instructions changed while we were writing to them'],
  ['taking this out would leave its instructions almost empty',
    'taking this out would leave their instructions almost empty'],
  ['its instructions are already at the size limit',
    'their instructions are already at the size limit'],
  ['we could not write to its instructions',
    'we could not write to their instructions'],
]);

/** The plural form for a singular because, or null. NEVER invents. */
function groupBecause(because) {
  if (typeof because !== 'string') return null;
  return GROUP_BECAUSE.get(because) || null;
}

const BLOCK_START = '<!-- kosmos:projects:start -->';
const BLOCK_END = '<!-- kosmos:projects:end -->';
// The you-block's markers live HERE, beside the pair they must never be
// confused with, because oneLine has to neutralise BOTH pairs: a project
// name or task sentence carrying the you markers would fabricate a tight
// pair the you-writer then splices INSIDE the projects block ("beside,
// never inside" violated by injection). engine/you.js imports these.
const YOU_START = '<!-- kosmos:you:start -->';
const YOU_END = '<!-- kosmos:you:end -->';
// The reports-to pair (#336), defined beside the others for the same reason:
// the neutralisers derive from the list and the registry test reads it.
const REPORTS_START = '<!-- kosmos:reports:start -->';
const REPORTS_END = '<!-- kosmos:reports:end -->';
// The connections pair (#1034), defined beside the others for the same reason:
// the neutralisers derive from the list and the registry test reads it.
const CONNECTIONS_START = '<!-- kosmos:connections:start -->';
const CONNECTIONS_END = '<!-- kosmos:connections:end -->';
// The direct-message files pair (#3614), defined beside the others for the same reason:
// the neutralisers derive from the list and the registry test reads it.
const DMFILES_START = '<!-- kosmos:dmfiles:start -->';
const DMFILES_END = '<!-- kosmos:dmfiles:end -->';
/* #4420: a one-line pointer to the Files folder in every agent's instructions, before its working rules (the full
   dmfiles block is appended at the end, and a Gemini agent saved to its folder root and then said it was in the panel). */
const DMFILES_TOP_START = '<!-- kosmos:dmfiles-top:start -->';
const DMFILES_TOP_END = '<!-- kosmos:dmfiles-top:end -->';
/* #3564: a swarm lead's own block (how many helpers, isolation, one voice). */
const SWARM_START = '<!-- kosmos:swarm:start -->';
const SWARM_END = '<!-- kosmos:swarm:end -->';
// The AI-policy pair (#479), defined beside the others for the same reason:
// the neutralisers derive from the list and the registry test reads it.
const POLICY_START = '<!-- kosmos:policy:start -->';
/* The working-rules span the consented refresh writes (#539, engine/doctrine.js).
   Constant and machine-shaped ON PURPOSE: findBlock is exact-match, so a marker
   carrying the click date could never be re-found and the next refresh would
   append a second block. The dated human sentence lives INSIDE the span
   (Mona Lisa's ruling); these two never change. */
const DOCTRINE_START = '<!-- kosmos:doctrine:start -->';
const DOCTRINE_END = '<!-- kosmos:doctrine:end -->';
const POLICY_END = '<!-- kosmos:policy:end -->';
/* #4289: the Kosmos community block (engine/communityblock.js), written at birth and at restart, and refreshed at board start (kosmos#5297). */
const COMMUNITY_START = '<!-- kosmos:community:start -->';
const COMMUNITY_END = '<!-- kosmos:community:end -->';
/* #5050: the person's language (engine/personlanguage.js), from the person's choice in Settings (#5080) or this
   computer's language setting; absent in English. */
const LANGUAGE_START = '<!-- kosmos:language:start -->';
const LANGUAGE_END = '<!-- kosmos:language:end -->';
// #4557: a seeded team member's own brief, layered INTO its role's standard instructions at birth
// (Josh: never written raw in place of them). Defined beside the others for the same reason.
const TEAM_START = '<!-- kosmos:team:start -->';
const TEAM_END = '<!-- kosmos:team:end -->';
/* #7410: after a switch off Claude, one line pointing the agent at the notes copied into its folder (engine/create.js carryClaudeNotes). */
const CARRIED_NOTES_START = '<!-- kosmos:carried-notes:start -->';
const CARRIED_NOTES_END = '<!-- kosmos:carried-notes:end -->';
/** #4557: 'none', 'whole' (one start, then one end) or 'broken' (anything else: a lone marker, two, out of order). */
function teamBlockState(text) {
  const t = String(text || '');
  const starts = t.split(TEAM_START).length - 1;
  const ends = t.split(TEAM_END).length - 1;
  if (!starts && !ends) return 'none';
  return (starts === 1 && ends === 1 && t.indexOf(TEAM_START) < t.indexOf(TEAM_END)) ? 'whole' : 'broken';
}

/**
 * Every managed-block marker in the product, in one list.
 *
 * 🛑 THIS EXISTS BECAUSE EACH NEW BLOCK HAD TO REMEMBER TO JOIN TWO SEPARATE
 * ENUMERATIONS, and the comments record it going wrong. `oneLine` here and
 * `clean` in you.js each carry a hand-written list of pairs to neutralise, and
 * the notes beside them read "same lesson, third sibling" and "same lesson,
 * fourth writer". A rule that has to be remembered four times is not a rule,
 * it is a habit, and the failure it guards against is the quietest one there
 * is: a marker smuggled through a typed project name fabricates a tight pair,
 * which either ends a block early, ambiguates a sibling into silently
 * disabling its own heal, or hands a writer a span to replace INSIDE somebody
 * else's words.
 *
 * 🔑 So a fifth pair joins by being DEFINED, not by being remembered. Both
 * neutralisers derive from this list, and `marker-registry.test.js` reads the
 * engine's source for anything shaped like one of these comments and fails if
 * the registry does not know it.
 *
 * ⚠️ The colleagues pair is loaded lazily and cannot be a literal here:
 * messages.js requires projects.js, so naming it at module scope is a cycle.
 * `ALL_MARKERS()` is a function for that reason alone.
 */
function ALL_MARKERS() {
  const mm = require('./messages');
  return [BLOCK_START, BLOCK_END, YOU_START, YOU_END, REPORTS_START, REPORTS_END, CONNECTIONS_START, CONNECTIONS_END, DMFILES_START, DMFILES_END, DMFILES_TOP_START, DMFILES_TOP_END, SWARM_START, SWARM_END, POLICY_START, POLICY_END, DOCTRINE_START, DOCTRINE_END, COMMUNITY_START, COMMUNITY_END, LANGUAGE_START, LANGUAGE_END, TEAM_START, TEAM_END, CARRIED_NOTES_START, CARRIED_NOTES_END, mm.START, mm.END];
}

/**
 * Neutralise every managed-block marker in a value somebody typed.
 *
 * Neutralised rather than stripped, so a name that contained one is still
 * recognisable to the person who typed it instead of silently changing.
 */
function neutralise(value) {
  let out = String(value == null ? '' : value);
  for (const m of ALL_MARKERS()) out = out.split(m).join('(kosmos marker)');
  return out;
}

function file() {
  return path.join(store.ROOT, FILE);
}

/**
 * ⚠️ Reads as an EMPTY LIST when the file is absent, and that is correct — no
 * projects yet is a real state the empty screen is built for. It also reads as
 * an empty list when the file is unparseable, and that is a deliberate,
 * narrower call: this file is ours alone, written atomically, so a corrupt one
 * means something outside the product damaged it, and there is nothing a user
 * of this list can do about it. What must NOT happen is the caller mistaking
 * either case for "we checked the folders and they are fine" — which is why
 * every folder is stated separately, on every read, by `describe`.
 */
let LAST_READ_OK = true;

function readAll() {
  let raw;
  try {
    raw = fs.readFileSync(file(), 'utf8');
  } catch (err) {
    // ⚠️ ENOENT ONLY. No projects yet is a real state the empty screen is built
    // for; a file we are not allowed to read is NOT that, and a bare catch made
    // the two identical. Measured: with a real project stored and the file
    // chmod 000, the page rendered "No projects yet. Point Kosmos at a folder
    // you already have." -- a positive claim about a state nobody checked,
    // which is the one defect shape this codebase exists to prevent. The page's
    // own network-error path already says "this is not saying you have none, it
    // is saying we cannot see them"; the file read has to be as honest.
    LAST_READ_OK = err && err.code === 'ENOENT';
    if (LAST_READ_OK) return [];
    const unreadable = new Error('we cannot read your projects on this computer right now');
    unreadable.code = 'UNREADABLE';
    throw unreadable;
  }
  try {
    const parsed = JSON.parse(raw);
    LAST_READ_OK = Array.isArray(parsed);
    if (LAST_READ_OK) return parsed;
  } catch {
    LAST_READ_OK = false;
  }
  const damaged = new Error('your projects file is there but we cannot make sense of it');
  damaged.code = 'UNREADABLE';
  throw damaged;
}

function writeAll(list) {
  // ⚠️ REFUSES rather than clobbers. A `projects.json` that could not be read or
  // parsed was silently replaced by the next write, and every record in it was
  // gone -- `syncAgent` was worst, reading `[]` and writing `[]` back, which
  // truncated the whole store on any route that synced. `instructions.write`
  // has refused to replace a file its own reader would not show since the day
  // it shipped, for exactly this reason: "nothing of the user's is ever
  // deleted" has to hold on the error paths too, or it does not hold.
  if (!LAST_READ_OK && fs.existsSync(file())) {
    const err = new Error('we will not overwrite your projects file while we cannot read it');
    err.code = 'UNREADABLE';
    throw err;
  }
  fs.mkdirSync(store.ROOT, { recursive: true });
  // Write-then-rename, the same as `writeProfile`: an interrupted write must not
  // leave a half-written file that parses as no projects and silently loses
  // every one of them.
  // #5434 slice 17: flushed before it replaces the file (store.saveFlushed), so a crash cannot leave it zero-filled.
  store.saveFlushed(file(), JSON.stringify(list, null, 2));
  return list;
}

/**
 * A project's id.
 *
 * Goes through `store.safeKey` like every other name-derived key here, because
 * a project name is user input and ids end up in URLs. Two projects named the
 * same way get distinguished by a counter rather than one silently replacing
 * the other — "Q3" and "q3." must not be the same project.
 */
/**
 * ⚠️ BOUNDED, because an id is a KEY IN A FILENAME further downstream and the
 * caps did not line up.
 *
 * `cleanName` allows a 120-character project name and `safeKey` keeps every
 * ASCII alphanumeric in it, while `engine/chat.js` USED TO file a thread only
 * under an id of 80 characters or fewer. So a project with a
 * long-but-perfectly-ordinary name DELIVERED messages and never RECORDED one,
 * and the sentence it showed for that was "that is not a project we can read" —
 * about a project it had just created, listed, and typed into. Three caps, no
 * relationship between them, and the only symptom was a conversation that
 * silently kept nothing.
 *
 * (Past tense on purpose: that limit is 128 now, raised so records already on
 * somebody's disk are not refused. Both halves of the fix are needed — this
 * bound stops NEW ids growing, the raised limit stops OLD ones being rejected —
 * and a note that described the old cap in the present tense would send the
 * next reader looking for a mismatch that has been closed.)
 *
 * 64 is comfortably under the thread key's limit and long enough that no
 * readable name reaches it. The counter still disambiguates, so two long names
 * that share their first 64 characters become `<base>` and `<base>-2` rather
 * than one project silently replacing the other.
 */
const MAX_ID = 64;

function idFor(name, taken) {
  let base;
  try {
    base = store.safeKey(name).slice(0, MAX_ID);
  } catch {
    // ⚠️ NOT an error. `safeKey` keeps `[a-z0-9_-]` only, so it yields nothing
    // for a name written in Cyrillic, Japanese, or anything else without ASCII
    // alphanumerics — and refusing there told a person their own language was
    // not a name we could use. The id is an internal key, not a display value;
    // when the name cannot supply one, a counter can.
    base = 'project';
  }
  if (!taken || !taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error('there are too many projects with that name');
}

/**
 * Is this folder there, and can we read it?
 *
 * ⚠️ `realpathSync` then `statSync`, so a symlinked project folder is resolved
 * rather than merely accepted, and `real` is returned beside the stored path.
 *
 * ⚠️ WHAT `real` IS ACTUALLY FOR, said accurately: it is the identity used to
 * refuse the same folder twice (`create`'s duplicate check), so two projects
 * cannot be made out of one directory reached by two names. That is its only
 * consumer.
 *
 * An earlier version of this paragraph claimed `lstat` (this function has never
 * called it), and claimed the resolved path "must be RESOLVED before it is
 * displayed, or the path on screen is not the path being worked in", and that a
 * link pointing somewhere else later "shows up as a change". None of that is
 * built: the page prints the STORED path, `blockBody` writes the stored path
 * into the agent's instruction file, and nothing compares `real` over time. So
 * for a symlinked project the path on screen is exactly the unresolved one the
 * sentence said must not be shown.
 *
 * Left as-is rather than "fixed" to match the sentence, because showing the
 * stored path is defensible — it is the path the person typed or picked, and
 * the one they will recognise — and swapping to the resolved path is a product
 * decision about what a project IS, not a passing correction. The sentence was
 * the defect.
 */
/**
 * The resolved path, canonicalised the way the FILESYSTEM spells it.
 *
 * ⚠️ `realpathSync.native`, NOT `realpathSync`, AND THIS IS A DATA-CORRUPTION
 * FIX RATHER THAN A TIDY-UP. Measured on this machine, 2026-08-13, in a temp
 * directory containing one real folder named `Lease`:
 *
 *     fs.realpathSync('…/lease')         → '…/lease'   (case preserved as asked)
 *     fs.realpathSync.native('…/lease')  → '…/Lease'   (canonicalised)
 *     statSync of both                    → the same inode
 *
 * Node's JS implementation resolves symlinks and does not canonicalise case;
 * the native one goes through the OS `realpath(3)`, which does. On macOS's
 * default case-INSENSITIVE volume that difference was making `Lease` and
 * `lease` two projects over ONE directory: the duplicate check compares `real`,
 * the two spellings never matched, and the person ended up with two rows whose
 * agents both write into the same folder — and an add screen naming a spelling
 * Finder will never show them.
 *
 * ⚠️ AND IT IS EXACT ON BOTH KINDS OF VOLUME, which is why this beats
 * case-folding on `process.platform === 'darwin'`. On a case-SENSITIVE volume
 * `Lease` and `lease` are genuinely two directories, and the native call
 * answers each as itself — so they stay two projects, correctly. Case-folding
 * would have refused the second one, a false refusal invented by a rule that
 * guessed at the volume instead of asking it.
 *
 * (The case-sensitive half is reasoned from what `realpath(3)` returns, not
 * measured: this machine has no case-sensitive volume to test on. Said plainly
 * rather than left to read as though both halves were run.)
 *
 * Falls back to the JS implementation if the native one is unavailable, so a
 * platform without it degrades to today's behaviour rather than throwing.
 */
function resolveReal(given) {
  if (typeof fs.realpathSync.native === 'function') return fs.realpathSync.native(given);
  return fs.realpathSync(given);
}

/**
 * Canonical form of a path for comparison: resolved through symlinks when it
 * exists, and with a leading `/private` stripped so macOS's firmlinked temp
 * roots compare equal (`os.tmpdir()` reports `/var/folders/…` but `realpath`
 * returns `/private/var/folders/…`, and `/tmp` is `/private/tmp`). A path that
 * does not exist yet (a store root written lazily) still normalises, via
 * `path.resolve`, so the comparison holds before the first write.
 */
function canonicalPath(p) {
  const raw = path.resolve(String(p == null ? '' : p));
  let real = raw;
  try { real = resolveReal(raw); } catch { /* may not exist on disk yet */ }
  return real === '/private' ? real : real.replace(/^\/private(\/|$)/, '/');
}

/**
 * Is `folder` the system temp directory or inside it? Compared on a PATH
 * BOUNDARY, so `/var/folders/…/T` does not match a sibling `…/Tea`, and a folder
 * symlinked into temp is caught by its resolved target. The roots are
 * `os.tmpdir()`, plus `/tmp` off Windows, each in its given and its canonical
 * spelling; on Windows the comparison is case-blind (kosmos#9267).
 */
function isUnderTmpDir(folder) {
  // kosmos#9267: case-blind on Windows, as its file system is (a folder typed in lower case that does not exist yet).
  const fold = (p) => (p && process.platform === 'win32' ? p.toLowerCase() : p);
  const target = fold(canonicalPath(folder));
  if (!target) return false;
  /* kosmos#9267: each root in its given spelling too (a folder not yet made cannot be resolved, and Windows can give
     TEMP as an 8.3 name). /tmp only off Windows: there it resolves to C:\tmp, a person's own folder Windows never clears. */
  const bases = process.platform === 'win32' ? [os.tmpdir()] : [os.tmpdir(), '/tmp'];
  const roots = new Set(bases.flatMap((r) => [path.resolve(r), canonicalPath(r)]).filter(Boolean).map(fold));
  for (const root of roots) {
    if (target === root) return true;
    const withSep = root.endsWith(path.sep) ? root : root + path.sep;   // kosmos#9267: a backslash on Windows
    if (target.startsWith(withSep)) return true;
  }
  return false;
}

/**
 * The registration refusal (#525): a project folder under `os.tmpdir()` is
 * refused, because a real project is never in a temp directory — the OS clears
 * it, so a row pointing there is dirt that renders as healthy while the folder
 * still exists. 109 such rows once leaked into a live store from a test that
 * wrote fixtures under `T/`, and were invisible because they statused as real.
 *
 * The refusal is conditional on ONE thing, and it is the honest one: a temp
 * folder is a leak only when the store it would enter is a REAL location. When
 * the store ITSELF lives in a temp dir we are inside a test or a sandbox whose
 * whole world is temporary, and a temp project there is expected, not a leak —
 * which is exactly how the suite creates its fixtures. So: refuse a temp folder
 * only when the store root is not itself temp. This needs no test opt-out and
 * cannot be forgotten by a future test, and it still fires for a production
 * store pointed at a custom real directory, not only the default one.
 */
function tmpFolderRefused(folder, storeRoot) {
  return isUnderTmpDir(folder) && !isUnderTmpDir(storeRoot);
}

/* win32-board-copy (review round 2): the filesystem a project folder and its files are
   read through, as one seam. A mapped network drive (Z:\) resolves to a UNC path the
   test machine cannot reach, so a suite that must assert "a Z:\ record whose realpath is
   \\server\share opens" replaces realpath, stat and access TOGETHER; replacing only one
   would let the others read the real disk and fail for a reason that is not the rule.
   Production uses the real filesystem. */
let fsWorldForTests = null;
function setFsWorldForTests(world) { fsWorldForTests = world || null; }
function realpathOfFolderPath(p) { return fsWorldForTests && fsWorldForTests.realpath ? fsWorldForTests.realpath(p) : resolveReal(p); }
/* #7229: on Windows an NTFS file id is 64-bit and a number stat keeps 53 bits, so two different files can share a
   st.ino (measured: 19 pairs among 2000 fresh files). A path's stat there also carries its exact id, as a hidden
   inoExact (rows and JSON never see it), read with a BigInt stat of the same path; when that second read is not the same
   file as the first (its number id or size differs), inoExact is a value no file has, so sameOpenedFile refuses it. */
const EXACT_IDS = process.platform === 'win32';
const NO_FILE = -1n;
/* Unsigned: node fills BigInt stats from a signed 64-bit array, so an id whose top bit is set (an NTFS sequence number
   of 0x8000 or more) reads negative, while the number stat reads it unsigned (review 1 of #7229). */
const u64 = (ino) => BigInt.asUintN(64, ino);
function withExactIno(st, ino, dev) {
  if (st && ino !== undefined) Object.defineProperty(st, 'inoExact', { value: ino, enumerable: false, configurable: true });
  /* #7333 review 2: the exact volume serial too (a 64-bit ReFS / Dev Drive serial loses its low bits in a number stat). */
  if (st && typeof dev === 'bigint') Object.defineProperty(st, 'devExact', { value: BigInt.asUintN(64, dev), enumerable: false, configurable: true });
  return st;
}
function exactPathStat(st, p, lstat) {
  if (!EXACT_IDS || !st) return st;
  let big;
  try { big = lstat ? fs.lstatSync(p, { bigint: true }) : fs.statSync(p, { bigint: true }); } catch { return withExactIno(st, NO_FILE); }
  // The id only: size is not identity, and a file being written to grows between the two reads (review 1). Creation
  // time cannot help either: colliding files are often made in the same clock tick (review 2, measured: 0 ns apart).
  const ino = u64(big.ino);
  return Number(ino) === st.ino ? withExactIno(st, ino, big.dev) : withExactIno(st, NO_FILE);
}
/* The exact id of an OPENED file, from a BigInt stat of the same descriptor (no second path read, so no race). */
function exactOpenedStat(st, fd) {
  if (!EXACT_IDS || !st) return st;
  try { const big = fs.fstatSync(fd, { bigint: true }); return withExactIno(st, u64(big.ino), big.dev); } catch { return withExactIno(st, NO_FILE); }
}
async function exactOpenedStatAsync(st, fh) {
  if (!EXACT_IDS || !st) return st;
  try { const big = await fh.stat({ bigint: true }); return withExactIno(st, u64(big.ino), big.dev); } catch { return withExactIno(st, NO_FILE); }
}
function statOfFolderPath(p) { return fsWorldForTests && fsWorldForTests.stat ? fsWorldForTests.stat(p) : exactPathStat(fs.statSync(p), p, false); }
/* #4997: the listed walk's lstat, through the same world (a world without one reads its stat: a fake folder has no links). */
function lstatOfFolderPath(p) {
  if (!fsWorldForTests) return exactPathStat(fs.lstatSync(p), p, true);
  if (!fsWorldForTests.lstat && !fsWorldForTests.stat) return exactPathStat(fs.lstatSync(p), p, true);   // review 2: the real disk, exactly
  const st = (fsWorldForTests.lstat || fsWorldForTests.stat)(p);
  if (typeof st.isSymbolicLink === 'function') return st;
  return { isFile: () => st.isFile(), isDirectory: () => st.isDirectory(), isSymbolicLink: () => false,
    dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs };
}
function accessOfFolderPath(p) { return fsWorldForTests && fsWorldForTests.access ? fsWorldForTests.access(p) : fs.accessSync(p, fs.constants.R_OK); }

/* kosmos#7850: the read errors a read moments later may not repeat (too many open files, busy, interrupted). Declared
   here, before the first function that reads it, so no caller can meet it before it exists. */
const PASSING_READ_CODES = new Set(['EMFILE', 'ENFILE', 'EAGAIN', 'EBUSY', 'EINTR']);
/* kosmos#7850: { passing: true } for an error a read moments later may not repeat (PASSING_READ_CODES), else {}. */
function passingOf(err) { return err && PASSING_READ_CODES.has(err.code) ? { passing: true } : {}; }

function folderState(folder) {
  const given = String(folder || '');
  if (!given) return { state: FOLDER.MISSING, because: 'no folder was recorded for this project', real: null };
  let real = given;
  try {
    real = realpathOfFolderPath(given);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { state: FOLDER.MISSING, because: 'this folder is not there any more, or it was moved', real: null };
    }
    return { state: FOLDER.UNREADABLE, because: 'we cannot read this folder', real: null, ...passingOf(err) };
  }
  let st;
  try {
    st = statOfFolderPath(real);
  } catch (err) {
    return { state: FOLDER.UNREADABLE, because: 'we cannot read this folder', real, ...passingOf(err) };
  }
  if (!st.isDirectory()) {
    return { state: FOLDER.NOT_A_FOLDER, because: 'this is a file, not a folder', real };
  }
  try {
    accessOfFolderPath(real);
  } catch (err) {
    return { state: FOLDER.UNREADABLE, because: 'this folder is there, but we are not allowed to read it', real, ...passingOf(err) };
  }
  return { state: FOLDER.READABLE, because: null, real };
}

/**
 * Join a stored project to the agents actually on this machine.
 *
 * ⚠️ TAKES the roster rather than fetching it, so the honest cases can be
 * tested against a fixture instead of against whatever tmux happens to be
 * running. The cases that matter are exactly the ones a live machine will not
 * reliably produce on demand.
 *
 * ⚠️ AND IT IS NOT PURE, though this paragraph called it that for three
 * commits. It WRITES: when a live card contradicts an `everSeen: false`, the
 * upgrade is persisted to `projects.json` right here, on a read. That is
 * deliberate — the alternative is telling somebody "we have never seen an agent
 * by this name" about one we are looking at — but a caller trusting the word
 * PURE would be wrong about a read that touches the store. Bounded rather than
 * chatty: it only writes when something actually needs upgrading, so the
 * five-second poll does not rewrite the file every tick, and a failed write is
 * swallowed because a record we cannot update is not a reason to fail a read.
 *
 * ⚠️ A member we cannot find comes back `present: false` and STAYS IN THE LIST.
 * Dropping it would tell the person "these are your agents" while quietly
 * omitting one of them — the board's own rule, applied one level up: an agent
 * we cannot read is shown as unknown, never as something healthy, and never as
 * nothing at all.
 *
 * ⚠️ Members are matched on `sessionName`, NEVER on `name`. The two coincide for
 * every agent this app creates — which is the only kind a test would naturally
 * fixture — and differ for exactly the pre-existing agents Kosmos exists to
 * manage: `claudebot` displays as `Splinter`. Matching on the display name
 * shipped once already, in Remove, and was caught by a blind review rather than
 * by the suite. **Act on the machine name, speak the display name.**
 */
/**
 * The role a PERSON set on this agent, if they set one.
 *
 * ⚠️ `hasOwnProperty` rather than a plain `profile.role`, and the reason is the
 * fixture harness in `test-support/fleet.js` — which is right to complain. A
 * profile is a free-form record: `store.readProfile` answers `{}` for an agent
 * nobody has edited, so `profile.role` is a read of a key that legitimately may
 * be absent, and the harness cannot tell that apart from the wrong-shape reads
 * it exists to catch (it caught six of those on this very feature, where
 * `describe` read `name`, `state` and `because` off a producer that emits none
 * of them). Asking whether the key is there says which of the two this is.
 */
function profileRole(card) {
  const profile = card && card.profile;
  if (!profile || typeof profile !== 'object') return null;
  return Object.prototype.hasOwnProperty.call(profile, 'role') ? profile.role : null;
}

/* #5300: the role a member set for this project, or null. `role` (who a room opens on, a person-saved role) never
   reads it; the Assigner reads it only through reviewOnlyHere (#7429). */
function roleHereOf(p, key) {
  const r = p && p.rolesHere && typeof p.rolesHere === 'object' && Object.prototype.hasOwnProperty.call(p.rolesHere, key) ? p.rolesHere[key] : null;
  return typeof r === 'string' && r.trim() ? r : null;
}

/* #7429: does this member's role here say it only reviews? Only an explicit form counts, because a wrong yes costs
   more than a wrong no: a yes takes the agent out of the Assigner's hand-outs in this project (a person can still give
   it any task), a no keeps today's behaviour. So the WHOLE role must be one of these forms: a review word ("reviewer",
   "code reviewer", "QA", "reviews"), the same with "only" after it ("review only", "QA-only"), or "only" before it
   ("only reviews"). Anything more ("reviews the builders' work", "builds, QA only on mobile", "not QA only") is not
   review only. The project instructions name these forms, and `kosmos project role` says when a role is read this
   way (reviews 1 and 2). */
const REVIEW_ONLY = /^(?:(?:code )?(?:reviews?|reviewer|reviewing|qa)(?: only)?|only (?:reviews?|reviewing|qa))$/i;
function reviewOnlyHere(p, key) {
  const r = roleHereOf(p, key);
  if (r === null) return false;
  const words = r.trim().replace(/[.!]+$/, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  return REVIEW_ONLY.test(words);
}
/* #9171: does a role NAME review or QA at all? With reviewOnlyHere false, such a role ("QA only on mobile", "reviews
   the builders' work") keeps the member in the Assigner's hand-outs, and `kosmos project role` says so. */
const NAMES_REVIEW = /\b(?:review\w*|qa)\b/i;
function mentionsReview(role) {
  return typeof role === 'string' && NAMES_REVIEW.test(role);
}

/* #4557: the profile's reportsTo, read like profileRole (the profile is a bag; an absent key means none). */
function profileReportsTo(card) {
  const profile = card && card.profile;
  if (!profile || typeof profile !== 'object' || !Object.prototype.hasOwnProperty.call(profile, 'reportsTo')) return null;
  const to = profile.reportsTo;
  return (typeof to === 'string' && to.trim()) ? to.trim() : null;
}

/**
 * Attach the commitments claim to each assigned open task.
 *
 * ⚠️ ONE derivation of the join, here in the engine, never re-implemented
 * by a screen: the matcher is engine/tasks.claimFor and the reading is
 * engine/commitments.read, required lazily because tasks requires this
 * module at load (the cycle resolves at call time). One read per assignee
 * per project, memoized for the call.
 *
 * ⚠️ The AMBIGUITY guard: task numbers are project-scoped and every project
 * counts from 1, so one agent on two projects can hold an open "task 1" on
 * both -- and a report saying "task 1" cannot say which. Rendering "says it
 * is on this" on either card would be a definite claim the system cannot
 * check, which is exactly what claimed:null exists to refuse. So a
 * colliding (who, number) pair joins as null-with-because on EVERY card it
 * touches, computed here from the full store (`all`), never guessed.
 * Teaching an unambiguous spelling is the next slice; refusing to guess is
 * this one.
 */
const AMBIGUITY_COUNTS = new WeakMap();
function ambiguityCounts(everyProject) {
  if (AMBIGUITY_COUNTS.has(everyProject)) return AMBIGUITY_COUNTS.get(everyProject);
  const counts = new Map();
  for (const p of everyProject) {
    for (const t of p.tasks || []) {
      // Non-integer numbers are excluded: they cannot be validly named by a
      // report at all, and claimFor's "not a whole number" answer is the
      // truer sentence than an ambiguity one interpolating NaN. (SAFE
      // integer: 1.5e21 passes isInteger and still interpolates a dot.)
      // ⚠️ And DEPARTED assignees are excluded: the count exists to mirror
      // the taught convention, and the block only teaches MEMBER tasks --
      // a leftover assignment on a project the agent has left is not "one
      // of this agent's projects" (its own join already answers
      // could-not-tell), so it must not suppress the join on the project
      // the agent is actually on.
      if (!t || t.closedAt || typeof t.number !== 'number' || !Number.isSafeInteger(t.number)) continue;
      /* ⚠️ `whoOf`, not `t.who`: a task with parts has no `who`, so it counted
         as no task at all and could not make a number ambiguous. Every agent
         named on the task counts, because the ambiguity being counted is
         "task 15" meaning two things TO ONE AGENT. */
      const tasksModC = require('./tasks');
      for (const one of tasksModC.whoOf(t)) {
        if (!(p.agents || []).includes(one)) continue;
        const key = one + '\u0000' + Number(t.number);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
  }
  AMBIGUITY_COUNTS.set(everyProject, counts);
  return counts;
}

const READINGS = new WeakMap();
function joinTaskClaims(tasks, all, memberOf, roster, project) {
  const tasksModEarly = require('./tasks');
  /* ⚠️ `whoOf`/`progressOf`, not `t.who`. A task that stores PARTS has no `who`
     at all, so this filter dropped every one of them and no claim was ever
     computed for a multi-part task -- the card silently lost its
     says-it-is-on-this line with nothing on screen saying why. */
  /* ⚠️ DEFINED BEFORE THE EARLY RETURN BELOW, WHICH IS THE POINT. It used to
     sit further down, so the one path that returned without reaching it
     returned unshaped tasks. Uses `tasksModEarly`, the same require the filter
     above already made. */
  /* #3861 part 2: the project page's rows carry the same tree facts as /api/tasks rows (the parent
     AS READ, its sentence, the direct-children "2 of 5"), from the one tree derivation, so the
     project column and the task page never count children themselves. Built once per call. */
  const tree = tasksModEarly.treeOf({ tasks });
  const taskrepeatMod = require('./taskrepeat');   // review 1: once per call, not per task
  const taskwakeMod = require('./taskwake');   // kosmos#8669
  const landedcheckMod = require('./landedcheck');   // kosmos#8555
  const holdTasks = { tasks: tasks.filter(Boolean) };   // kosmos#7184 round 2: once per call too
  const memberSet = Array.isArray(memberOf) ? new Set(memberOf) : undefined;   // kosmos#8137
  /* kosmos#8227 item 2: a list row leaves out a delivered file's path (#8214) and a commit's repository (#7508), as the
     Tasks view does. This list goes to the page and, with an agent's own token, to /api/projects/overview and
     /api/project/<id>. The CLI reads both fields from /api/tasks, which this does not touch. */
  const withoutPaths = (t) => tasksModEarly.withoutLocalPaths(t);   // kosmos#8307, #8585: the one strip, the replaced file's path too
  const withParts = (t) => (t ? {
    ...withoutPaths(t),
    parts: tasksModEarly.partsOf(t),
    progress: (({ done, total, closed, assigned }) => ({ done, total, closed, assigned }))(tasksModEarly.progressOf(t)),
    closedHow: tasksModEarly.closedHowOf(t, { hasSubtasks: tree.progress(t.number).total > 0 }),   // kosmos#8552: the engine's word, so the task page never derives it
    /* kosmos#8555: a closed task carries the Tasks view's last check of its commit when one is cached
       (landedcheck.cachedFor: never a new git call), within the same window; with no cached answer it carries none. */
    ...(() => {
      const c = landedcheckMod.cachedFor(t);   // first: a Map lookup, and most tasks have none, so they stop here
      if (!c || !tasksModEarly.progressOf(t).closed) return {};
      const closedAt = Date.parse(tasksModEarly.closedAtOf(t) || '');
      return Number.isFinite(closedAt) && Date.now() - closedAt < landedcheckMod.CHECK_WINDOW_MS ? { landedCheck: c.state } : {};
    })(),
    parent: tree.up(t),
    parentSentence: tree.up(t) === null ? null : (tree.byNum.get(tree.up(t)).sentence || null),
    subtasks: tree.progress(t.number),
    ...(() => { const w = tasksModEarly.whoIsLeft(t, memberSet); return w ? { whoIsLeft: w } : {}; })(),   // kosmos#8137
    // kosmos#4787 slice 1b: the task page's repeat line, in the board's words; a task its parts closed has no next run (review 1).
    ...taskrepeatMod.fieldsOf(Object.assign({}, t, tasksModEarly.progressOf(t).closed ? { isClosed: true } : {}, { projectPaused: isPaused(project), projectArchived: Boolean(project && project.archived === true) }, project && typeof project.id === 'string' && typeof t.projectId !== 'string' ? { projectId: project.id } : {})),   // kosmos#10696: the room a run's post is looked for in   // kosmos#9655: a paused or archived project's tasks miss nothing
    // kosmos#8669: what the task waits for ("waits for PR #123 in octo/hello to merge"), or what it woke on, in the board's words.
    ...(tasksModEarly.progressOf(t).closed ? {} : taskwakeMod.fieldsOf(t, Date.now(), taskwakeMod.problemFor(project && project.id, t))),
    // kosmos#7184: what a held task waits for and whether it has happened, from the engine's own reading (holdUntilState
    // counts a task that is gone as met), so the task page draws it and never works it out itself. null when none.
    holdUntil: (() => { try { return tasksModEarly.holdUntilState(holdTasks, t); } catch { return null; } })(),   // review 1: one bad row never fails the read
  } : t);
  const withWho = tasks.filter((t) => t && tasksModEarly.whoOf(t).length > 0 && !tasksModEarly.progressOf(t).closed);
  /* 🛑 THE EARLY RETURN USED TO HAND BACK THE RAW TASKS, and that was the whole
     of kosmos#1009. It skipped the claim work, which is right and is the point
     of the shortcut, but it also skipped the SHAPING -- so a project where no
     task is both assigned and open reached the screen with no `parts` and no
     `progress` at all. `withParts`'s own note below says it is "Applied to
     EVERY task, not only the ones that earn a claim", and this line was the
     one place that was not true.

     ⭐ IT IS THE CAUSE OF JOSH'S ORIGINAL REPORT AND OF THE REGRESSION THAT
     REPLACED IT. The Tasks column filters on `t.progress`. With progress
     undefined:
       - the old filter (`assigned > 0`) excluded EVERYTHING, so a brand-new
         project's column was blank under a link reading "View all tasks (3)",
         which is exactly what Josh reported; and
       - the replacement (`!(t.progress && t.progress.closed)`) excludes
         NOTHING, so a finished task stays in the column and the door vanishes,
         which is how 0.5.73 went red three times.
     Both filters were reasonable readings of a field that was not there. The
     column was never the bug. */
  if (!withWho.length) return tasks.map(withParts);
  const tasksMod = require('./tasks');
  const commitments = require('./commitments');
  // A two-arg caller gets a store read here that its own path never
  // wrapped; an unreadable store falls back to judging ambiguity from the
  // one project in hand rather than throwing out of a read.
  let everyProject;
  if (Array.isArray(all)) everyProject = all;
  else {
    try { everyProject = readAll(); }
    catch { everyProject = [{ tasks, agents: Array.isArray(memberOf) ? memberOf : [] }]; }
  }
  // Memoized per `all` snapshot (WeakMap), so list() over P projects builds
  // the cross-store counts once, not P times.
  const counts = ambiguityCounts(everyProject);
  // Readings ride the same snapshot as the counts: one commitments read per
  // assignee per list(), not per project the assignee appears on.
  let shared = READINGS.get(everyProject);
  if (!shared) { shared = new Map(); READINGS.set(everyProject, shared); }
  const members = Array.isArray(memberOf) ? memberOf : [];
  // ⚠️ FAIL CLOSED on an unreadable roster, like every sibling: tellAgent
  // refuses a non-array roster and borrowedName() answers true from its
  // catch. "We could not look" is not "we looked and no pane holds the
  // name" -- collapsing the two had this gate open exactly when the rest of
  // the payload was answering unknown/untied for the same names.
  const rosterUnreadable = !Array.isArray(roster);
  const cards = rosterUnreadable ? [] : roster;
  // ⚠️ The borrowed-name gate, inherited: every sibling consumer of the
  // commitments store refuses to speak for a name an untied pane is holding
  // (/api/status answers unknown, the GET route 404s), and a new consumer
  // does not get to skip the gate its siblings carry. Only a tied pane can
  // WRITE the record, so the stored text is genuine -- but rendering it as
  // this agent's word while the same row says "we cannot tell that it is
  // this agent" would have the board speaking with two postures at once.
  const borrowed = (who) => cards.some((a) => a && a.sessionName === who && !a.isNamedOurs);
  // Same type guard as the count and the matcher: a hand-edited
  // `number: true` coerces to 1 and would render the ambiguity sentence
  // where claimFor's "not a whole number" is the truer reason.
  const ambiguous = (t, who) => typeof t.number === 'number' && Number.isSafeInteger(t.number)
    && counts.get(who + '\u0000' + t.number) > 1;
  const readings = shared;
  const readFor = (who) => {
    if (!readings.has(who)) {
      let r;
      try { r = commitments.read(who); }
      catch (err) { r = { state: 'unknown', commitments: [], because: String((err && err.message) || 'we could not read its record') }; }
      readings.set(who, r);
    }
    return readings.get(who);
  };
  /**
   * 🔑 THE DERIVED SHAPE TRAVELS WITH EVERY TASK, and it is computed HERE
   * rather than on the page. The screen needs a task's parts and its "1 of 3
   * done" on every surface that draws a task, and a second implementation in
   * the browser is a second thing to keep in step with the migration rules --
   * which is exactly the drift the read-time migration exists to avoid.
   * ⚠️ Applied to EVERY task, not only the ones that earn a claim: an
   * unassigned or finished task returns early from the claim work below and
   * would otherwise reach the screen with no parts at all, which the page
   * cannot tell apart from "a task with nothing on it".
   */
  return tasks.map((t) => {
    /* 🛑 THE SECOND `t.who` GATE, AND IT IS THE ONE THAT ACTUALLY BIT. The
       filter at the top of this function was corrected for parts and this was
       not, so a task with parts sailed past the filter and fell straight out
       here: no claim computed, `claim: undefined`, and the card silently short
       one line. Found only because a mutation of the OTHER gate went unnoticed
       and the missing test exposed this one.
       📌 `who` is the agent the claim is ABOUT: the first holding an OPEN part
       (claimWho, #3559), not the first ever named. The claim is asked of the
       task as a whole, because "task 15" in a report is a claim about the task;
       per-part claims would need a spelling agents have not been taught. */
    if (!t || t.closedAt) return withParts(t);
    /* #3559: the claim is about the agent still holding open work (claimWho), not the first agent
       ever named: a finished part's agent must not decide "In progress" or be named for work it
       handed on. Nobody holding open work: no claim (there is no one to ask about). Every claim
       carries `about`, so every surface names and places it by the same agent. */
    const who = tasksMod.claimWho(t);
    if (!who || tasksMod.progressOf(t).closed) return withParts(t);
    return aboutWho(who, cards, (() => {
      // ⚠️ A departed assignee: removal does not unassign (the given-to record
      // is the person's, and history should not vanish because membership
      // changed), but the taught convention and the managed block both derive
      // from membership, so a non-member's report cannot be checked against
      // this task. Could-not-tell with the real reason -- rendering a
      // still-fresh "task N" report as a definite claim here would be the
      // told-when-not shape back through the removal door.
      if (!members.includes(who)) {
        return {
          ...withParts(t),
          claim: {
            claimed: null,
            because: 'this agent is no longer on the project, so what it reports cannot be checked against this task',
          },
        };
      }
      if (rosterUnreadable) {
        return {
          ...withParts(t),
          claim: {
            claimed: null,
            because: 'we could not check which agents are running, so we cannot say who holds this task',
          },
        };
      }
      if (borrowed(who)) {
        return {
          ...withParts(t),
          claim: {
            claimed: null,
            because: 'we cannot tell whether this is the same agent, so we cannot say whether it holds this task',
          },
        };
      }
      /* #779: an ambiguous number is not refused outright any more; the
         matcher is asked for the qualified spelling ("task N of <project>"),
         which alone is a claim here, and a bare "task N" is could-not-tell
         with the reason and the spelling that would settle it. */
      if (ambiguous(t, who)) {
        return { ...withParts(t), claim: tasksMod.claimFor(t, readFor(who), { project: project || null, ambiguous: true }) };
      }
      /* One reading, for the agent the claim is about (claimWho). The claim is asked of
         the task as a whole, because "task 15" in a report is a claim about the
         task; per-part claims would need a spelling agents have not been taught
         and would be a fact nobody computed. */
      return { ...withParts(t), claim: tasksMod.claimFor(t, readFor(who)) };
    })());
  });
}
/* Stamp the agent a claim is about on the claim itself (see joinTaskClaims). #7786: an agent that has never written its
   report AND whose card says it has never taken a turn (status.js neverTurnedOf) also gets `neverTurned`, so the page
   says it has not started rather than that it has not reported. Only beside neverReported: any other could-not-tell
   case keeps its own reason. */
function aboutWho(who, cards, row) {
  if (!row || !row.claim) return row;
  const card = row.claim.neverReported === true ? module.exports.ourCard(who, cards) : null;
  return { ...row, claim: { ...row.claim, about: who, ...(card && card.neverTurned === true ? { neverTurned: true } : {}) } };
}

/* #5688: why a member needs the person on THIS project, or null. The #3726 rule, unchanged: a needs_you counts only for
   the project its question named (#763); anything else counts when status.needsPerson holds (a trust wait, a connection
   Kosmos gave up on, a crash loop, a terminal error that has stood too long). The reason names which, for the page. */
function needsYouReason(m, projectId) {
  if (!m || !m.present || !m.tied) return null;
  if (m.state === 'needs_you') return m.stateProject === projectId ? 'question' : null;
  if (!require('./status').needsPerson(m)) return null;
  if (m.state === 'needs_trust') return 'trust';
  if (m.crashLoop && m.crashLoop.looping === true) return 'crash_loop';
  if (m.stuckError && m.stuckError.stuck === true) {
    if (m.stuckError.state === 'auth_failed') return 'stuck_auth';
    if (m.stuckError.state === 'rate_limited') return 'stuck_rate';
  }
  if (m.state === 'connection_lost' && m.reconnect && m.reconnect.phase === 'gave_up') return 'gave_up';
  // #5154 slice B: a Kosmos give-up is the LOWEST-priority specific reason -- the agent's own question, trust,
  // crash loop, stuck error and connection-gave-up all win the wording first (aligned with pjAlsoWhy ordering).
  if (m.ownBound && m.ownBound.raised === true) {
    // kosmos#10454: a refused kosmos command is a permission rule (the person's or a company's), not Kosmos giving up, so it has its own words.
    // Review 4: it wins over an older give-up beside it (the person can act on a rule; a give-up is said either way).
    const items = Array.isArray(m.ownBound.items) ? m.ownBound.items : [];
    return items.some((it) => it && it.cls === 'kosrefused') ? 'kos_refused' : 'own_bound';
  }
  /* kosmos#10009 review 3: a stalled delivery is named, so the project says what its row says ("Messages stuck") and a
     dismissal of it does not also hide a later, different condition worded 'other'. Decided (rebase review 2): when a
     raised ownBound (a give-up, or kos_refused) is there too, IT is the reason, as above: it is the graver condition
     and the one the person acts on. The row's word (stateCopyOf) still says "Messages stuck" then, so the row and the
     notice line differ in that overlap, on purpose. */
  if (m.deliveryStall) return 'delivery_stall';
  return 'other';   // needsPerson learned a condition this list has not: still counted, worded generally
}

/* #6341: how long a room may be silent and still count as live for an agent's own condition. */
const NEEDS_LIVE_MS = 24 * 60 * 60 * 1000;
/* #6341: what describe() needs to decide whether a reason is quiet on this project, read once per project. */
function needsQuietContext(project, now = Date.now()) {
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  let live;   // read only when a member has a reason that needs it, or a stopped member is on it (kosmos#10009 review 5; the read is cached: a stat and a tail)
  return {
    // Review 4: an archived project is as off as a paused one.
    paused: project.paused === true || project.archived === true,
    dismissed: obj(project.needsDismissed),
    gone: obj(project.needsDismissGone),
    now,
    get live() { if (live === undefined) live = roomLive(project, now); return live; },
  };
}
/* #6341: a room is live when something was posted in it in the last day, or the project or a member's joining is that
   new (review 1, and review 7 for a member:
   a new project's room is often silent BECAUSE its only agent is blocked, waiting on trust or a sign-in). A log that
   cannot be read says nothing about the room, so it counts as live: the quiet rule fails toward showing a condition. */
function roomLive(project, now) {
  let last;
  try { last = require('./messages').lastPostAt(project.id); } catch { return true; }
  if (last === undefined) return true;
  const born = Date.parse(project.createdAt);
  // Review 7: a member added in the last day makes the room live for every member, as a new project does (the new one
  // may be blocked before it can post).
  const added = (Array.isArray(project.memberChanges) ? project.memberChanges : [])
    .filter((ch) => ch && ch.act === 'add').map((ch) => Date.parse(ch.at));
  // A time after now (a skewed clock, an import) is not evidence of anything recent (review 2).
  return [last, born, ...added].some((t) => Number.isFinite(t) && t <= now && now - t < NEEDS_LIVE_MS);
}
/* #6341: why a reason is quiet ('usage' | 'paused' | 'dismissed' | 'inactive'), or null when it counts. Josh 19:47:
   "a couple agents were out of usage but that should never show in the project, only on the agent", so a rate limit
   is never a project's reason, live or not; the agent's own page and the Agents count still say it. */
function needsQuietBecause(reason, m, ctx) {
  if (reason === 'stuck_rate') return 'usage';
  if (ctx.paused) return 'paused';
  if (dismissalCovers(ctx.dismissed[m.sessionName], needsDismissKey(reason, m))) return 'dismissed';
  if (reason !== 'question' && !ctx.live) return 'inactive';
  return null;
}
/* #6341 review 6: needsYouReason, but a rate limit never outranks a second, real reason. Out of usage is quiet on a
   project (Josh 19:47), so a member that is rate-limited AND, say, lost its connection must be shown for the
   connection, not hidden with the rate limit. 'stuck_rate' is returned only when nothing else needs the person. */
function needsYouReasonPastUsage(m, projectId) {
  const why = needsYouReason(m, projectId);
  if (why !== 'stuck_rate') return why;
  return needsYouReason({ ...m, stuckError: null }, projectId) || 'stuck_rate';
}
/* #6341 review 5: what a dismissal is kept under. A question is kept with its own words, so the agent's NEXT question
   about this project is news and shown; every other reason is kept as the reason. */
const NEEDS_KEY_WORDS = 300;
/* #7108: the words are cut on a code-point boundary. slice() counts UTF-16 units, so a cut through an emoji left half a
   surrogate pair, which JSON.stringify writes as a lone "\ud83d"; the iPhone's JSON reader then refuses the whole
   projects answer. A trailing lead surrogate is dropped (the board's pjNeedsNotice fallback cuts the same way). */
function needsKeyWords(text) {
  // Mended first (review 5): the page receives the key through strictStringify, so the engine's own comparison key must
  // be the same well-formed text it echoes back, or a row could never be dismissed.
  return cutUnits(String(text || '').toWellFormed(), NEEDS_KEY_WORDS);
}
/* #7931: a held question (the member's stateHeld, heldOwnQuestion's rule) is kept under 'question-held:', so dismissing
   the calm "held until you are back" row does not also hide the same words asked for real, nor the reverse. A question
   that is not held keeps 'question:<words>' exactly, so every dismissal stored before this still means what it meant. */
const HELD_KEY = 'question-held:';
/* kosmos#10519 (item 1): a stalled delivery under a graver reason. needsYouReason names the graver one (a give-up, a crash
   loop, ...) while the row says "Messages stuck", and a project keeps ONE dismissal per member, so a dismissal of that
   reason made before the stall used to hide the stall too. The key carries the stall ('own_bound+delivery_stall'), so an
   older bare dismissal no longer matches and the stall is shown. Not for a question: its key carries its words, which a
   suffix could not be told from, and the agent's next question is news anyway. Not for 'delivery_stall' (it IS the
   stall), 'other' (ranked below it) or 'stuck_rate' (quiet on a project, and a stall beside it is shown as its own
   reason by needsYouReasonPastUsage). Only the reasons that can stand BESIDE a stall: status.deliveryStallOf marks a
   stall on an idle or working card only, so 'trust' (a needs_trust card), 'gave_up' (connection_lost) and 'stuck_auth'
   (auth_failed) never carry one. */
const STALL_REASON = 'delivery_stall';
const STALL_SUFFIX = '+' + STALL_REASON;
const STALL_COMPOUNDABLE = ['crash_loop', 'own_bound', 'kos_refused'];
function needsDismissKey(reason, m) {
  if (!reason) return null;
  if (reason !== 'question') return STALL_COMPOUNDABLE.includes(reason) && m && m.deliveryStall ? reason + STALL_SUFFIX : reason;
  return (m && m.stateHeld === true ? HELD_KEY : 'question:') + needsKeyWords(m && m.because);
}
/* kosmos#10519: a stored with-stall dismissal ('own_bound+delivery_stall') split into its two halves, or null. */
function withStallParts(stored) {
  if (typeof stored !== 'string' || !stored.endsWith(STALL_SUFFIX)) return null;
  const reason = stored.slice(0, -STALL_SUFFIX.length);
  return STALL_COMPOUNDABLE.includes(reason) ? { reason, stall: STALL_REASON } : null;
}
/* kosmos#10519 reviews 2 and 3: is this a with-stall dismissal of which only ONE half still stands (the key is now the
   bare reason, the stall having cleared; or 'delivery_stall', the reason having cleared)? The person saw and dismissed
   both, so that half stays quiet (dismissalCovers). The sweep narrows the dismissal to that half once the other has
   stayed gone NEEDS_GONE_MS, so the cover does not last for good and hide a later, separate return of the other half. */
function dismissalNarrowsTo(stored, key) {
  const parts = withStallParts(stored);
  return Boolean(parts) && (key === parts.reason || key === parts.stall);
}
/* kosmos#10519: does the stored dismissal hide this key? The same key, or a with-stall dismissal of which this key is
   one half (dismissalNarrowsTo). A bare dismissal never covers the reason WITH a stall: that is the news item 1 is
   about. The quiet rule's test; the sweep reads dismissalStands, below. */
function dismissalCovers(stored, key) {
  if (typeof stored !== 'string' || !key) return false;
  return stored === key || dismissalNarrowsTo(stored, key);
}
/* kosmos#10519 review 1: does a stored dismissal still STAND (the sweep: not dropped, no gone clock)? Wider than
   dismissalCovers by two cases: a bare '<reason>' stands while the same reason has a stall beside it (review 1), and a
   bare 'delivery_stall' stands while a compoundable reason is raised beside the stall (review 4). The quiet rule
   still shows the stall (dismissalCovers says no), but the person's dismissal of the reason itself is not thrown away
   by a long stall, so once messages flow again the give-up they dismissed stays dismissed, as it did before. */
function dismissalStands(stored, key) {
  if (dismissalCovers(stored, key)) return true;
  // A bare half of what the key now joins: the reason (review 1), or the stall itself (review 4: a dismissed stall is not
  // thrown away by a give-up raised beside it, so once the give-up clears the stall stays dismissed).
  const parts = withStallParts(key);
  return Boolean(parts) && (stored === parts.reason || stored === parts.stall);
}
/* kosmos#10519 review 3: what a counted member is SAID to need, given its counted reason. When a person's bare dismissal
   of the reason is what the stall broke through (they dismissed the give-up, then messages stopped), the news is the
   stall, so the member is shown as 'delivery_stall' ("messages are not getting through", the row's "Messages stuck"),
   not with the give-up sentence they had already dismissed. Its key (needsYouKey) stays the with-stall key, so one
   Dismiss covers both. The page and the iPhone word 'delivery_stall' already (#10009). */
function needsShownAs(why, m, dismissed) {
  return STALL_COMPOUNDABLE.includes(why) && m && m.deliveryStall && dismissed === why ? STALL_REASON : why;
}
/* #6341: is this member red here for a reason not counted here (the rows #5692 lists after the counted ones)? */
function needsRedElsewhere(m) {
  return m.restartFailed === true || m.state === 'needs_you' || m.state === 'needs_trust'
    || m.state === 'connection_lost' || Boolean(m.ownBound && m.ownBound.raised === true);
}
/* #6341 review 1: how long a dismissed reason must stay away before the dismissal is dropped. One read without it is not
   enough: a reconnect phase or a crash-loop reading can flicker between polls, and dropping on the first flicker would
   bring the row straight back, which is the "no way to dismiss it" Josh reported. */
const NEEDS_GONE_MS = 10 * 60 * 1000;

/* #7916: a board CARD that is the agent's own question, held until the person is back, and calm by isOwnQuestion's rule
   (no failed restart, no crash loop). The one decision every "held" surface reads: the member's stateHeld below,
   tasks.waitingOnOf and tasks.askingWithoutTask, so a red agent is never said to be calmly holding anywhere. */
function heldOwnQuestion(card) {
  return Boolean(card) && card.state === 'needs_you' && card.stateReportedBy === 'agent' && card.stateHeld === true
    && !(card.disruption && card.disruption.failed === true) && !(card.crashLoop && card.crashLoop.looping === true);
}
/* #6483 (and #7916, which counts the held ones among them): a member that needs the person here for its own question
   (reported by the agent, #2808 class 2, or asked on Claude Code's own question form, kosmos#11183), in the agent card's
   order: a failed restart or a crash loop is red first. One predicate for needsYouQuestions and needsYouHeld, so the two
   counts cannot drift apart. */
function isOwnQuestion(m) {
  return m.needsYouHere === 'question' && (m.stateReportedBy === 'agent' || m.askingQuestion === true)
    && m.restartFailed !== true && !(m.crashLoop && m.crashLoop.looping === true);
}

/* ⚠️ A read that can write: describe() persists `everSeen` upgrades and (#6341) the dismissal upkeep (needsDismissed /
   needsDismissGone), each by re-reading the store just before writing. */
function describe(project, roster, all) {
  const cards = Array.isArray(roster) ? roster : [];
  // ⚠️ Seeing an agent is remembered. `everSeen` was written once, at add time,
  // and never revisited -- so an agent added while tmux could not be read was
  // stamped "never seen" permanently, and said so about an agent we later saw
  // with our own eyes. Upgrading here, on the read, keeps the claim as weak as
  // the evidence: `false` survives only while nothing has ever contradicted it.
  let upgraded = null;
  for (const name of project.agents || []) {
    // ⚠️ `isNamedOurs` HERE TOO. This was the one name-keyed read in the
    // function that did not ask, and it is the one that WRITES. A stranger's
    // ordinary `tmux new -s notes` matches by sessionName, so a mistyped member
    // that has never been an agent got its "never seen" flag flipped to true
    // and PERSISTED -- after which the row said "we cannot see this agent right
    // now" about a name that has never existed, sending the person hunting for
    // it. Unrecoverable, because the upgrade only goes false -> true.
    //
    // Three lines below, the same function refuses to read that card's state
    // and reason precisely because it is not tied. The strongest claim in the
    // function was resting on the weakest evidence in it.
    if (project.everSeen && project.everSeen[name] === false
        && module.exports.heldExactly(name, cards)) {
      upgraded = upgraded || { ...(project.everSeen || {}) };
      upgraded[name] = true;
    }
  }
  if (upgraded) {
    try {
      // (named `stored`, not `all`: describe's `all` parameter is the join's
      // shared snapshot, and shadowing it here would be a trap.)
      const stored = readAll();
      const at = stored.findIndex((p) => p.id === project.id);
      if (at >= 0) { stored[at].everSeen = { ...(stored[at].everSeen || {}), ...upgraded }; writeAll(stored); }
    } catch { /* a record we cannot update is not a reason to fail a read */ }
    project = { ...project, everSeen: { ...(project.everSeen || {}), ...upgraded } };
  }
  // #763: a project id no project owns (a name typed instead of an id, a typo)
  // is nobody's question, not everybody's "elsewhere".
  const knownIds = Array.isArray(all) ? new Set(all.map((p) => p && p.id)) : null;
  const members = (project.agents || []).map((sessionName) => {
    const card = cards.find((a) => a && a.sessionName === sessionName) || null;
    return {
      sessionName,
      // The display name when we have one, the machine name when we do not —
      // and `present` says which, so nothing downstream has to guess whether a
      // name it is showing was read off a live agent or is just the key.
      name: card && card.name ? card.name : sessionName,
      present: Boolean(card),
      // Whether `name` is a real name (typed, or read off the agent's identity
      // line) rather than the machine name a card falls back to. A card being
      // present does not make its name real (#3311: what may leave this Mac).
      nameDerived: Boolean(card && card.nameDerived),
      // ⚠️ TIED, and it is a different question from `present`. A pane can hold
      // this name without being this agent — a stranger's `tmux new -s angel`
      // is on the roster and matches by `sessionName`. The write gate already
      // refuses those (`tellAgent` requires `isNamedOurs`), but the ROW said
      // `present: true` and reported the stranger's state as this member's, so
      // the screen vouched for an agent the same module refuses to write to.
      // Publishing the fact is not enough on its own: the counts below have to
      // honour it, or the row still says "1 working" about a pane we cannot
      // tie to anybody.
      tied: Boolean(card && card.isNamedOurs),
      // ⚠️ Carried so the thread can open on the project's MANAGER without a
      // second read of the board. Gated on `tied` like every other value taken
      // off a card here: a role read off a pane we cannot tie to this name is
      // somebody else's role, and it would decide who a person's message is
      // addressed to. The person-set role wins over the derived one, the same
      // order the detail panel already uses.
      // ⚠️ DEFENCE-IN-DEPTH, like the page's button gate and the route's
      // asking conjunct: snapshot() already nulls role and profile on an
      // untied card, so this gate is unreachable through today's producer
      // and no test can hold it live (round 15 measured its removal green;
      // the gate-bites test in chat.test.js holds it with a produced card
      // whose tie flag is deliberately flipped).
      role: (card && card.isNamedOurs) ? (profileRole(card) || card.role || null) : null,
      // #5300: what the member said it does on this project (kosmos project role), or null. Display only.
      roleHere: (card && card.isNamedOurs) ? roleHereOf(project, sessionName) : null,
      // #4557: who this member reports to (the session name the org chart stores), under the same
      // isNamedOurs gate as role. chat.defaultAgentFor prefers the member others report to, so a
      // seeded team's room opens on its lead, not on whichever role text says "manager".
      reportsTo: (card && card.isNamedOurs) ? profileReportsTo(card) : null,
      // ⚠️ `unknown` for an untied pane, for the same reason the board refuses
      // to read its model or its transcript: whatever that pane is doing, we
      // have not established it is this agent doing it.
      state: (card && card.isNamedOurs) ? card.state : 'unknown',
      /* #4006: its needs_you is a restart that did not come back, not a question (the thread must not claim one). */
      restartFailed: Boolean(card && card.isNamedOurs && card.disruption && card.disruption.failed === true),
      /* kosmos#10009: a stalled delivery ("Messages stuck", engine/deliverystreak.js) reads red on the member's row as on
         its own page, so it is judged here like every other red: status.needsPerson counts it (needsYouReason 'delivery_stall'), so it
         lights the Issue pill in a live room, is quieted in a silent one (#6341), and can be dismissed. Same tied gate as
         `state`. */
      deliveryStall: (card && card.isNamedOurs && 'deliveryStall' in card && card.deliveryStall) || null,   // `in`, as its siblings below
      /* #4034: which program runs it, so the project thread can find a Gemini question box (chat.questionIn). Same
         tied gate as `state`: a pane we cannot tie to this name is not known to be this agent's program. */
      runner: (card && card.isNamedOurs && typeof card.runner === 'string' && card.runner) ? card.runner : null,
      /* #6966: the model family for the project card's tally, from projectview.familyOf, the one `kosmos project show`
         reads ('Claude', 'OpenAI', 'Qwen', ...). Same tied gate as `runner`. Null when no runner is recorded (a stopped
         agent's card), which the tally leaves out rather than guessing. */
      provider: (card && card.isNamedOurs) ? require('./projectview').familyOf(card.runner, sessionName) : null,
      /* #763/#2837: the project the member's state is about, when it said -- a
         needs_you question (#763) or a working state (#2837). */
      stateProject: (card && card.isNamedOurs && typeof card.stateProject === 'string' && card.stateProject && (knownIds === null || knownIds.has(card.stateProject))) ? card.stateProject : null,
      stateProjectInferred: Boolean(card && card.isNamedOurs && card.stateProjectInferred === true),
      /* #3726: where the board's automatic reconnect stands (the /api/status field, carried onto the
         roster by the server's safeRoster), so a connection Kosmos has given up on counts as needing
         the person here as it does on the board. Same tied gate as `state`. */
      reconnect: (card && card.isNamedOurs && 'reconnect' in card && card.reconnect) ? card.reconnect : null,   // `in`: a raw snapshot() roster has no reconnect field
      crashLoop: (card && card.isNamedOurs && 'crashLoop' in card && card.crashLoop) ? card.crashLoop : null,   // #5154: as reconnect (safeRoster carries it; `in` for a raw snapshot roster)
      stuckError: (card && card.isNamedOurs && 'stuckError' in card && card.stuckError) ? card.stuckError : null,   // #5154 slice C: carried like crashLoop so needsPerson lights the project's Issue pill too (two-derivations rule)
      ownBound: (card && card.isNamedOurs && 'ownBound' in card && card.ownBound) ? card.ownBound : null,   // #5154 slice B: carried the same way, so an own-bound give-up lights the project's Issue pill too
      /* #2808 class 2: carry the card's `stateReportedBy` onto the member (same isNamedOurs gate
         as `state`), so pjMember's shared `cardStOf(m).st==='attn'` render de-alarms a deliberate
         agent question here just as it does on the home card / list row / org node. WITHOUT this,
         a class-2 member arrives with `stateReportedBy` undefined, cardStOf stays 'attn', and the
         member keeps the red #2699 triangle in production -- the calm-card / red-project-view
         split this branch exists to avoid. This is the RENDER carry. The project's needsYou count
         still includes a class-2; #6483 added summary.needsYouQuestions, so the project PILL is a
         calm Question when every needs-you member is one. Null when untied. */
      stateReportedBy: (card && card.isNamedOurs) ? (card.stateReportedBy || null) : null,
      stateHeld: Boolean(card && card.isNamedOurs && heldOwnQuestion(card)),   // #7916: held and calm (heldOwnQuestion), same tie gate
      awaitingApproval: Boolean(card && card.isNamedOurs && card.awaitingApproval === true),   // #6091, same gate
      /* kosmos#11183: Claude Code's own question form (status.askingQuestionOf), same gate, so pjMember's shared cardStOf
         and isOwnQuestion call the member a Question as its card does. */
      askingQuestion: Boolean(card && card.isNamedOurs && card.askingQuestion === true),
      // The face, gated on tied like every other card-read here: a
      // stranger's pane borrowing the name must not lend the row a
      // photograph of somebody it is not (the project cards draw member
      // faces, and a face is the strongest identity claim on the screen).
      hasAvatar: Boolean(card && card.isNamedOurs && card.hasAvatar),
      team: (card && card.isNamedOurs && card.team) || null,   // kosmos#11188: the team it came with, same tie gate
      /* #2762: the avatar VERSION travels with `hasAvatar`, for the same reason
         #2698 added it to the org chart. The member-faces list (`tkFace`) sits
         behind its own identical-HTML repaint skip (`TK_LIST_HTML`), and a bare
         `/api/agent/<name>/avatar` URL is byte-identical before and after a
         picture change, so the row's <img> was never recreated and kept showing
         the OLD picture. Carrying the version makes the markup differ, which is
         all the skip needs to stop skipping; the route is already `no-store`, so
         a recreated <img> refetches.

         Gated on `isNamedOurs` exactly like `hasAvatar` one line above, and for
         the same reason: a stranger's pane borrowing the name must not lend this
         row a photograph of somebody it is not. The two producers reach that safely
         by different routes, and it is worth being exact: `snapshot()` gates on
         `tied` (status.js), while `panelessCard` does NOT gate at all because
         `isNamedOurs: true` is STRUCTURAL there (the token tie). An earlier version
         of this comment said both applied a `tied` gate, which was wrong about half
         its subject. So
         this is a pass-through rather than a second read of the store, and `|| 0`
         keeps a card that predates #2698 harmless
         (`?v=0` is the stable no-picture value). */
      avatarVer: (card && card.isNamedOurs) ? (card.avatarVer || 0) : 0,
      /**
       * ⚠️ WHETHER THIS AGENT HAS ACTUALLY BEEN TOLD, which is a different
       * question from whether we wrote the file. An agent reads its
       * instructions when it starts and nothing makes it read them again, so
       * adding it to a project edits a document it finished reading, and the
       * row said nothing about that.
       *
       * Josh, 2026-08-21: he added an agent, the room said "Placed with
       * Johnson and Rick", and the agent answered out of a project he had
       * DELETED. The receipt was true about delivery and silent about whether
       * either agent knew what the project was.
       *
       * 📌 NOT A NEW COMPUTATION. `instructions.staleness` already returns
       * exactly this and the agent card already draws it; it was absent from
       * the one screen where KOSMOS edits the file on the person's behalf and
       * present on the screen where the PERSON edits it by hand, which is the
       * one place they already know something changed.
       *
       * Gated on `tied` like every other value taken off a card here: a
       * staleness verdict read off a pane we cannot tie to this name is
       * somebody else's.
       */
      /* 🛑 ONE DERIVATION OF THE VERDICT, NOT TWO (#1228). This used to return the
         RAW staleness while both agent-card routes in server.js wrapped theirs in
         `toldOverride`, so for the same agent at the same moment the member row
         could say `stale` while the detail panel said `told`.
         ⚠️ It was invisible because #761 made this row's stale arm draw nothing and
         #1213 gave its told arm a branch that also draws nothing: two states, one
         blank. Latent, not cosmetic, and it becomes visible the moment either arm
         is given something to draw.
         📌 `all` is the store list `list()` already read for the ambiguity guard, so
         this adds no disk read at all. */
      instructions: (card && card.isNamedOurs)
        ? toldOverride(instructions.staleness(sessionName, undefined, card.session), sessionName, all)
        : { state: 'unknown', editable: false, version: null, startedAt: null, because: 'we cannot tell whether this is the same agent' },
      // ⚠️ "Never seen" is only said when we have never seen it. The flag is
      // written once at add time, and an agent added while the roster was
      // unreadable was stamped `false` forever -- so a real agent that stopped
      // later got "we have never seen an agent by this name", which is a
      // strictly stronger claim than the record supports. `describe` upgrades
      // the flag the moment a live card proves otherwise (see below), so this
      // can only fire for a name we genuinely have never resolved.
      // ⚠️ An UNTIED pane's reason is not this member's reason. `card.because`
      // there is a sentence about somebody else's session ("it finished and is
      // waiting for you"), and printing it under this member's name is the
      // board's borrowed-name defect wearing a project row. Said plainly
      // instead, and the row's own state is `unknown` by the same rule.
      because: (card && !card.isNamedOurs)
        ? 'something is running under this name, but we cannot tell that it is this agent'
        : card ? card.because : (
        (project.everSeen && project.everSeen[sessionName] === false)
          // Said plainly, because it is almost always a typed name that never
          // matched anything, and telling somebody an agent is "missing" sends
          // them looking for something that was never there.
          ? 'we have never seen an agent by this name on this computer'
          : 'we cannot see this agent on this computer right now'),
      // becauseGroup is DERIVED at read time from the verbatim singular,
      // never stored: old verdicts get their plural sibling for free, and
      // an edited singular falls back to null rather than pairing with a
      // stale plural. null means the screen states no reason (its rule).
      told: (() => {
        const t = project.told && project.told[sessionName]
          ? project.told[sessionName] : { state: TOLD.NOT_TRIED, because: null };
        return { ...t, becauseGroup: groupBecause(t.because) };
      })(),
    };
  });
  /* #5688 (Josh, 10-09 08:45: a red Issue on a project whose page never said what it was): WHY each member is counted
     in summary.needsYou, so the project page can name the member, say why, and open the fix. The count below is the
     number of members with a reason, so the pill and the page cannot disagree. */
  /* #6341 (Josh, 10-16 19:43: "I don't think we should be flagging users ... when the project's already paused or the
     project's been inactive ... there's not really a way to dismiss it"). A reason is QUIET here, so not counted and not
     in the page's block, when the project is paused, when it is the agent's own condition (anything but its question
     about this project) in a project with no post in its room for a day, or when the person dismissed this exact
     reason for this agent here. `needsYouQuiet` keeps the reason it hid, so the page does not list that member again
     among the red rows the count skips, and a changed reason comes back. */
  const quiet = needsQuietContext(project);
  for (const m of members) {
    const why = needsYouReasonPastUsage(m, project.id);
    const hidden = why === null ? null : needsQuietBecause(why, m, quiet);
    m.needsYouHere = hidden ? null : needsShownAs(why, m, quiet.dismissed[m.sessionName]);   // kosmos#10519 review 3
    m.needsYouKey = needsDismissKey(why, m);   // what the page sends back to dismiss this member's row
    m.needsYouQuiet = hidden ? { reason: why, because: hidden }
      // A dismissed 'elsewhere' row (no counted reason here), any member of a paused project, or (review 5) one red
      // for another project in a room silent for a day: the page lists none of them.
      /* kosmos#10009 rebase review 4: a dismissal holds only while the member is on the live roster. Off it (a stopped agent,
         drawn from its board card on the page), the sweep below never judges it, so an old dismissal would hide a later red. */
      : why === null && m.present && quiet.dismissed[m.sessionName] === 'elsewhere' ? { reason: 'elsewhere', because: 'dismissed' }
        : why === null && quiet.paused ? { reason: 'elsewhere', because: 'paused' }
          : why === null && m.present && m.tied && needsRedElsewhere(m) && !quiet.live ? { reason: 'elsewhere', because: 'inactive' }
            /* kosmos#10009 review 5: a member the live roster lacks (a stopped agent, on the board poll only) is drawn from its
               board card on the page now, red included, so a room silent for a day quiets it there too. The engine cannot
               see that card, so on an absent member this means "quiet IF its card is red", never that it is red: a reader
               that counts needsYouQuiet must count present members only (as projectview.listOf does). */
            : why === null && !m.present && !quiet.live ? { reason: 'elsewhere', because: 'inactive' } : null;
  }
  /* #6341: a dismissal lasts while its reason stands. Once the member's reason has been gone or different for
     NEEDS_GONE_MS (review 1: not on one flickering read), it is dropped, so the same reason coming back later (a new
     crash loop next week) is shown again. Only a member the board can read (present and tied) is judged: an agent we
     cannot see now has not been shown to be over it. `needsDismissGone` records when each one was first seen gone.
     'elsewhere' stands while the member is still red here for a reason not counted here (review 3: not merely while
     nothing is counted, which a recovered agent also is, so it never lapsed). */
  const verdict = {};   // name -> 'drop' | 'stand' | 'narrow' | ISO time first seen gone
  const narrowTo = {};   // kosmos#10519: name -> the half of a with-stall dismissal it narrows to (the key now)
  for (const name of Object.keys(quiet.dismissed)) {
    const m = members.find((x) => x.sessionName === name);
    if (!m) { verdict[name] = 'drop'; continue; }   // no longer a member
    if (!m.present || !m.tied) continue;   // not judged: whatever is stored stays as it is
    const why = needsYouReasonPastUsage(m, project.id);
    const key = needsDismissKey(why, m);
    /* kosmos#10519 review 2: a dismissal made WITH a stall ('own_bound+delivery_stall') while the same reason now stands
       WITHOUT one. Quiet still (dismissalCovers), but not for good: on the same gone clock as a drop (so one flickering
       read does not count), it narrows to the bare reason. The give-up stays dismissed, and a later, separate stall is
       news again, as a plain 'delivery_stall' dismissal lapses (#10009). A stall back within the window stands as before.
       One clock for both halves (review 4): if one half returns as the other leaves, the clock keeps running from the
       first leaving, so the half dropped may have been gone for less than the window. The cost is only that a later
       return of it is shown a little sooner.
       🛑 ORDER: this branch must come BEFORE dismissalStands below. dismissalStands also says yes to a with-stall
       dismissal whose key is one half (dismissalCovers), so checked first it would keep such a dismissal standing for
       good, and it would never narrow (review 6). */
    if (dismissalNarrowsTo(quiet.dismissed[name], key)) {
      const since = Date.parse(quiet.gone[name]);
      if (Number.isFinite(since) && quiet.now - since >= NEEDS_GONE_MS) { verdict[name] = 'narrow'; narrowTo[name] = key; }
      else verdict[name] = Number.isFinite(since) ? quiet.gone[name] : new Date(quiet.now).toISOString();
      continue;
    }
    const standing = quiet.dismissed[name] === 'elsewhere' ? why === null && needsRedElsewhere(m) : dismissalStands(quiet.dismissed[name], key);
    if (standing) { verdict[name] = 'stand'; continue; }
    const since = Date.parse(quiet.gone[name]);
    if (Number.isFinite(since) && quiet.now - since >= NEEDS_GONE_MS) verdict[name] = 'drop';
    else verdict[name] = Number.isFinite(since) ? quiet.gone[name] : new Date(quiet.now).toISOString();
  }
  const changes = Object.keys(verdict).some((name) => {
    const v = verdict[name];
    if (v === 'drop' || v === 'narrow') return true;
    if (v === 'stand') return quiet.gone[name] !== undefined;
    return quiet.gone[name] !== v;
  });
  if (changes) {
    try {
      /* Review 3: merged per member against the store as it is NOW, and only for a dismissal still the one judged
         here, so a Dismiss pressed between this read and this write (a fresh dismissal, its gone mark cleared) is not
         overwritten with the older state. */
      const stored = readAll();
      const at = stored.findIndex((p) => p.id === project.id);
      if (at >= 0) {
        const dis = { ...(stored[at].needsDismissed || {}) };
        const gone = { ...(stored[at].needsDismissGone || {}) };
        for (const [name, v] of Object.entries(verdict)) {
          // Changed since this read (a new dismissal, or the same one pressed again, which clears its gone mark): not
          // ours to judge.
          if (dis[name] !== quiet.dismissed[name] || gone[name] !== quiet.gone[name]) continue;
          if (v === 'drop') { delete dis[name]; delete gone[name]; }
          // kosmos#10519 review 2: kept as the bare reason, its gone clock ended.
          else if (v === 'narrow') { dis[name] = narrowTo[name]; delete gone[name]; }
          else if (v === 'stand') delete gone[name];
          // A stored mark that is not a time (a hand-edited store) is replaced, or every read would try again (review 4).
          else if (!Number.isFinite(Date.parse(gone[name]))) gone[name] = v;
        }
        if (Object.keys(dis).length) stored[at].needsDismissed = dis; else delete stored[at].needsDismissed;
        if (Object.keys(gone).length) stored[at].needsDismissGone = gone; else delete stored[at].needsDismissGone;
        writeAll(stored);
      }
    } catch { /* a record we cannot update is not a reason to fail a read */ }
  }

  // #1994: the parent id (or null), derived once and used both as the `parent`
  // field and to resolve parentName/parentArchived below.
  const parentId = (typeof project.parent === 'string' && project.parent) ? project.parent : null;

  /* #2837: how many NON-ARCHIVED projects a working member belongs to, read from
     the full list `all` (the same list `list()`/`get()` already pass, so this
     adds no disk read). A working agent that belongs to exactly one active
     project is unambiguously working IN it, so the overview lights that project
     even when the report named none; a working agent in several projects that
     named none cannot be attributed to any, so it lights none rather than every
     one -- Josh's bug. */
  const activeMembershipCount = (sessionName) => (Array.isArray(all)
    ? all.filter((pp) => pp && pp.archived !== true && (pp.agents || []).includes(sessionName)).length
    : 0);
  /* Two guards, both load-bearing:
     - `project.archived !== true`: `activeMembershipCount` counts only NON-archived
       projects, so for an agent whose sole active membership is project A, describing an
       ARCHIVED project B the same agent also belongs to computes count 1 (it counted A) and
       would light B too -- the same global working fact lighting two tiles, the exact bug
       this card fixes. Gating on the described project's own archived state confines the
       fallback to active projects, where "sole active membership" actually means "this one".
     - `Array.isArray(all)`: FAIL CLOSED, not open. Every in-repo caller passes an array
       (list()/get() pass readAll()), so this changes nothing observable on the real path.
       But `describe` is exported, so a future or test caller could pass a non-array `all`;
       firing the sole-membership fallback anyway would silently re-light EVERY project a
       working agent belongs to -- reintroducing precisely the over-claim #2837 removes.
       When membership cannot be computed we do NOT claim sole membership; the attributed
       arm (a report that named THIS project) still lights the right one. Not-claiming is
       the honest failure for a card about not over-claiming. */
  const soleActiveMembership = (m) => project.archived !== true
    && Array.isArray(all)
    && activeMembershipCount(m.sessionName) <= 1;

  return {
    ...project,
    /* #6994: a project's records are read only through /api/project/<id>/records; up to 500 rows of them do not
       travel with every project list the page polls. (undefined, so JSON leaves the key out.) */
    records: undefined,
    /* kosmos#11838: quiet windows are read only through /api/project/<id>/quiet, which lists the open ones without their
       owner key; the stored entries (owner included, and ones that ran out, until the next quiet-window write) do not travel with a project. */
    quietWindows: undefined,
    /* #7108 review 1: the dismissal store is the engine's own bookkeeping (no page reads it), and a key saved before the
       code-point cut could carry half an emoji, which made the phone refuse the whole answer. Left out of the answer. */
    needsDismissed: undefined,
    needsDismissGone: undefined,
    /* kosmos#8897: the starter project Kosmos seeded (isStarter, the rule the agents' instructions use), so the page can
       say what it is while it has no work. Only when true (undefined leaves the key out). */
    starter: isStarter(project) ? true : undefined,
    folder: project.folder,
    // kosmos#7850: the listing's passing mark is for the listing routes, not this answer.
    folderState: (({ passing: _passing, ...state }) => state)(folderState(project.folder)),
    // Normalized here rather than trusted from the record: a legacy project
    // has no field at all, and "read as ''" has to hold for API readers too,
    // not only the two web renderers with their own || '' fallbacks.
    description: project.description || '',
    // Same normalization argument for archiving: a project written before
    // the field existed must read as "not archived", never as undefined
    // leaking into a template. Same heal path the rest of the payload uses.
    archived: project.archived === true,
    // #4771: paused (the automations skip it); a record written before the field reads as not paused.
    paused: project.paused === true,
    // #4771: whose pause it is, so the page can say when an agent paused it (the person's is lifted only on the screen).
    pausedByPerson: project.paused === true && project.pausedByPerson === true,
    // kosmos#8236: a test project; a record written before the field reads as not one.
    testOnly: project.testOnly === true,
    // kosmos#11188: the marketplace team it was made from, { key, label, look }, or null. Never guessed from its name.
    team: require('./teamseed').teamOfKey(project.fromTeam),
    // #7210: what reaches the person from this project; a record written before the field reads as 'all'.
    notify: notifyOfRecord(project),
    // Gated on the healed flag AND the value: a hand-edited record carrying
    // a date beside archived:false must not publish an "archived at", and a
    // non-string or unparseable value beside archived:true must not become
    // "Archived 1/1/1970" through new Date().
    archivedAt: project.archived === true ? cleanArchivedAt(project.archivedAt) : null,
    // #1994: the id of the project this one is grouped under, or null. DISPLAY
    // ONLY -- the board groups by it and nothing else reads it; nothing
    // inherits settings, agents, or access through a parent (each of those is
    // its own product decision with its own failure modes, and none was
    // asked for). Normalized to null for a legacy record, like the fields
    // above.
    parent: parentId,
    // The parent's display name AND whether the parent is archived, resolved
    // here (one lookup, off the `parentId` derived above) so no reader has to
    // join rows itself.
    //
    // - parentName is null when the parent id resolves to no project (a parent
    //   removed by a hand edit -- delete-with-children is refused, so this only
    //   happens off the normal path): the child then renders at top level, it
    //   never vanishes.
    // - parentArchived is published because archiving a project with children
    //   is allowed, so a child can point at a parent the board hides in its
    //   archived disclosure. The board decides how to render that (top level,
    //   or a muted "under <archived>" badge) -- this publishes the FACT so it
    //   need not re-join, the same posture as parentName. Null when there is no
    //   resolvable parent. The #1994 UI follow-up consumes it.
    ...(() => {
      const par = (parentId && Array.isArray(all)) ? all.find((p) => p && p.id === parentId) : null;
      return {
        parentName: par ? par.name : null,
        parentArchived: par ? (par.archived === true) : null,
      };
    })(),
    // Same normalization rule as description/archived above: the healed
    // shape has to hold for API readers too, so a legacy project reads as
    // "no tasks yet", never as fields that simply are not there.
    tasks: joinTaskClaims(Array.isArray(project.tasks) ? project.tasks : [], all, project.agents || [], roster, { name: project.name, id: project.id }),
    // Whether the folder lives under the Kosmos projects root: the settings
    // screen's location sentence branches on this (the pack's "In your
    // Kosmos folder." versus naming the real place), and the server is the
    // only side that knows where the root is.
    folderInKosmos: typeof project.folder === 'string'
      && path.dirname(project.folder) === projectsRoot(),
    folderRenameTo: folderRenameOffer(project, all),   // #7968
    taskCounter: project.taskCounter || 0,
    agents: members,
    // Who this project's thread opens on. Published rather than left to the
    // caller for the reason given above the `chat` require.
    defaultAgent: chat.defaultAgentFor(members),
    /* #4583: whether the brief says what done looks like: false is not set, null means the folder is not there to
       read (its own warning already says so), true is set. The list's "Done not set" badge is gone (#5688, Josh 08:50);
       the field stays for the agents' own ask and kosmos project show. */
    /* Review round 1: no BRIEF.md at all says nothing (null), not "Done not set": a folder the person adopted, or a
       project older than the seeded brief, would otherwise be badged with nothing on screen to clear it. */
    doneSet: (() => {
      if (typeof project.folder !== 'string' || !project.folder || !path.isAbsolute(project.folder)) return null;
      const got = readBriefSafely(project.folder);   // a brief Kosmos will not read (symlink, too big) says nothing either
      return got.text === null ? null : require('./brief').doneSetFrom(got.text);   // the one rule, shared with kosmos project show
    })(),
    // ⚠️ Deliberately NOT a health summary. It counts what is on screen so the
    // list row can say "1 needs you" the way the page does, and it carries
    // `unseen` beside the counts so a row can never quietly report that
    // everything is fine when some of it was unreadable. A summary that hides
    // its own blind spot is the defect this codebase keeps finding.
    //
    // ⚠️ AND IT HID ONE, directly under that sentence. `unseen` counted only
    // members with no card at all, so the two ways of being unreadable WHILE
    // ON THE BOARD fell through every bucket: a member whose card says
    // `unknown` (its pane could not be captured — the product's own "I cannot
    // see it" value), and a member whose pane is not tied to the name. Both
    // landed in `total` and in nothing else, so a project holding one working
    // agent and one unreadable one rendered as "mara · nils — 1 working", with
    // no trace of the blind spot. The SAME agent on the Agents tab reads
    // "Can't tell" over "we cannot see this one, so we are not telling you it
    // is fine". Two derivations of one question, disagreeing.
    //
    // `unseen` is now "members this row cannot speak for", which is the count
    // the sentence above always claimed it was.
    summary: {
      total: members.length,
      // ⚠️ `tied` on both, because a state read off a pane we cannot tie to
      // this name is somebody else's state. Counting it here is how a stranger
      // would have put "1 needs you" on another person's project row.
      /* #763 (Josh, 2026-08-24 22:05; Splinter's ruling 22:47): a member's state is
         one value per agent, so counting every member whose state is needs_you
         lit every project the agent belonged to when it asked about one. Needs
         you now counts the questions ABOUT THIS PROJECT (the report carries the
         project); a question that names no project lights no project and is
         read on the Agents page. needsYouElsewhere is the rest that names ANOTHER project, for a
         screen that wants to say "someone on this project needs you about
         something else"; needsYouUnattributed names none. */
      /* #3726: the board's Issue rule, status.needsPerson ("needs the person": needs_you, a trust
         wait, a connection Kosmos gave up on), so the project cannot say nothing needs the person
         while a red member row sits inside it. A needs_you still counts only for the project its
         question named (#763). A given-up connection is the AGENT's own condition, about no project:
         it counts on every project the agent is a member of, where its member row is red too. A trust
         wait is counted by the same rule, but today it never reaches this roster (the route builds
         those rows offline, so such a member is not `present`); the rule covers it when it does. */
      needsYou: members.filter((m) => m.needsYouHere !== null).length,   // #5688: one rule, needsYouReason
      /* kosmos#7797: open tasks of this project an agent held for the person (`kosmos task hold --for-you`). They need no
         roster: the hold says so. The card reads them as a calm Question unless a member's Issue outranks it. */
      /* Review 2: none on an archived project, as the app icon's heldForPersonCount leaves it out: the card wears no pill
         there, so the pill and the need-you tile never disagree. */
      heldForYou: project.archived === true ? 0 : (Array.isArray(project.tasks) ? project.tasks : []).filter((t) => t && require('./tasks').isOnHold(t)
        && t.onHoldForPerson === true && !require('./tasks').progressOf(t).closed).length,
      /* kosmos#10153: open repeating tasks of this project waiting on the person for a missed run (Needs Your Decision on
         the Tasks page, and the app icon's counts.missedForYou), by the icon's own rule (missedtell.missedForPersonCount).
         Review 4: without the icon's needs-you map, which only keeps the icon from counting one task twice; a task whose
         agent already asks the person is counted here, and its project shows that Question first anyway.
         No roster needed, as heldForYou; none on an archived or paused project. Never throws: a summary always builds. */
      missedForYou: (() => {
        if (project.archived === true) return 0;
        try {
          const at = Date.now();
          let downs = [];
          try { downs = require('./boardup').downs(at); } catch { downs = []; }
          return require('./missedtell').missedForPersonCount([project], at, downs);
        } catch { return 0; }
      })(),
      /* kosmos#9011 part 2: open tasks of this project marked built (`kosmos task built`): Josh's "Built but waiting"
         (#3951, the task state of the same name), waiting on a review, a release (#8934) or the person. A project whose
         queue is all built read as idle; its card says so instead when nothing outranks it. No roster needed, as
         heldForYou; none on an archived project. A task's own hold outranks built (taskState), and a hold an agent set
         for the person reads decision, so neither is counted; built work in a paused project is (#5864). A built parent
         and its built subtasks each count: only > 0 is read today, so this is not a number to show as it stands. */
      builtWaiting: project.archived === true ? 0 : (Array.isArray(project.tasks) ? project.tasks : []).filter((t) => t
        && require('./tasks').taskState(t) === 'built').length,
      /* #6483: of needsYou, how many are an agent's own question about this project (reported by the agent, #2808 class
         2), the case the agent's card calls a calm "Question". When it is all of them, the project card says Question
         too; any other reason (sign-in lapsed, a crash loop, a technical prompt) keeps Issue. */
      // Review 1: in the agent card's own order (cardStOf): a failed restart or a crash loop is red before a question is calm.
      needsYouQuestions: members.filter(isOwnQuestion).length,
      /* #7916: of needsYouQuestions, how many the agent holds until the person is back (`kosmos report needs_you
         --held`). When it is all of needsYou, the project card says Question held, as the agent card does. Still
         counted in needsYou, so nothing is lost while the person is away (#7915). */
      needsYouHeld: members.filter((m) => isOwnQuestion(m) && m.stateHeld === true).length,
      needsYouElsewhere: members.filter((m) => m.present && m.tied && m.state === 'needs_you' && m.stateProject !== null && m.stateProject !== project.id).length,
      /* ...and about no project at all (nothing named, nothing to inherit). #6180: the Agents page no longer reads
         it (its No project chip is gone); kept as a field of this summary. Kept apart from "elsewhere" so a screen sentence
         about another project is never said of a question about none. */
      needsYouUnattributed: members.filter((m) => m.present && m.tied && m.state === 'needs_you' && m.stateProject === null).length,
      /* Of needsYou, how many rest on a carried-forward project rather than a
         stated one: a screen may render them alike, but the data can say. */
      needsYouInferred: members.filter((m) => m.present && m.tied && m.state === 'needs_you' && m.stateProject === project.id && m.stateProjectInferred).length,
      /* #2837: a member's `working` is a GLOBAL fact (one state per process/pane),
         so counting it on every project the agent belongs to lit every project at
         once when it was really working in one -- the working analog of #763's
         needsYou fix one bucket up. Scope it the same way: light this project for
         a working member only when the work is attributable to it -- the report
         named THIS project (`stateProject === project.id`, carried through by the
         #2837 status.js change), or the agent belongs to only this one active
         project so there is no other project it could be working in. A working
         agent in several projects that named none lights none of them. */
      working: members.filter((m) => m.present && m.tied && m.state === 'working'
        && (m.stateProject === project.id || (m.stateProject === null && soleActiveMembership(m)))).length,
      unseen: members.filter((m) => !m.present || !m.tied || m.state === 'unknown').length,
    },
  };
}

function list(roster) {
  // One read of the store shared by every describe: the ambiguity guard
  // needs the full list anyway, so each project's join reuses it instead
  // of re-reading per project.
  const all = readAll();
  return all.map((p) => describe(p, roster, all));
}

/* #5260: the times files in this project's folder were last changed, for the room's back-and-forth valve (engine/
   messages.js), at or after `since` and not after `now`, oldest first. A fact-check cycle that edits the work in the
   folder and talks in the room moved no task, so #4786's allowance gave it nothing and the room was held mid-cycle
   (daily feedback, 2026-10-04). Each FILE counts once, however often it was rewritten (a newest-first list holds a
   path once), so the valve's bound (at most one more cap in all, shared with task steps) is unchanged: a loop that
   also writes files still runs to at most twice the cap. Dot-files, scratch names and dependency or build folders are
   not counted (listFiles' rules), and no file is opened. Only the newest `limit` files are kept (the valve stops
   adding after ROOM_PROGRESS_STEPS steps; the margin over that is for files dropped below, dated in the future or
   under a nested project's folder: fewer than 200 such cannot take every slot, more would, which errs on the strict
   side. The walk costs the same whatever the limit). listFiles' own bounds apply: a change deeper than its depth, or past its scan
   budget, is not seen (the strict side). [] when the project, its folder or the list cannot be read (never throws),
   which is the strict side too: no allowance.
   ⚠️ Every file counts, whoever wrote it: in a folder that is a repo or is synced, a pull or a sync earns steps too.
   Accepted: it is bounded like any step (at most one more cap), and in a repo the agents' real work IS file edits.
   Cost: one listFiles walk, the same one the Files panel makes on every poll, and only for a post that is already
   over the room's cap. It is NOT cached: an agent saves and posts within seconds, and a reused listing would miss
   exactly that save (rejected in review: a 5 s reuse). */
const FILE_CLOCK_SLACK_MS = 2000;
const FILE_CREATED_SLACK_MS = 10000;
function changedFileTimes(projectId, since, now = Date.now(), limit = 200) {
  try {
    const all = readAll();
    const found = all.find((p) => p && p.id === projectId);
    if (!found || typeof found.folder !== 'string' || !found.folder) return [];
    const listed = listFiles(found.folder, limit);
    if (!listed || !listed.ok || !Array.isArray(listed.files)) return [];
    /* Review round 3: another project's folder can sit INSIDE this one (one at ~/repo, another at ~/repo/docs), and
       that room's work must earn this room nothing, as #4786 holds for task steps. A file under another project's
       folder is skipped. Paths are compared as listFiles names them: relative to this folder's real path, `/`-joined. */
    const mine = folderState(found.folder).real;
    const nested = mine ? all.filter((p) => p && p.id !== projectId && typeof p.folder === 'string' && p.folder)
      .map((p) => folderState(p.folder).real)
      .filter((r) => typeof r === 'string' && r.startsWith(mine.endsWith(path.sep) ? mine : mine + path.sep))
      .map((r) => path.relative(mine, r).split(path.sep).join('/') + '/') : [];
    const files = nested.length ? listed.files.filter((f) => !nested.some((n) => f.name.startsWith(n))) : listed.files;
    /* What making the project wrote (the BRIEF.md stub, a done typed at creation) is not work moving: a room in its
       first hour would otherwise get a step for being new. A file last changed within FILE_CREATED_SLACK_MS of the
       project's createdAt does not count. A Kosmos write LATER (a done typed into BRIEF.md afterwards) does count:
       bounded like any step, and the person writing the brief is the project moving. */
    const born = Date.parse(found.createdAt);
    const from = Number.isFinite(born) ? Math.max(since, born + FILE_CREATED_SLACK_MS) : since;
    /* A file written a moment before the post that asks can carry a time a millisecond or so AFTER `now` (the file
       system's clock and Date.now() are read separately; measured on APFS while building this), and dropping it would
       miss exactly the case this exists for: an agent saves its batch, then posts. So a time up to FILE_CLOCK_SLACK_MS
       ahead counts, as now. Anything further ahead is skipped, as #4786 does for a future task row: it would count in
       every later window. */
    return files.map((f) => Date.parse(f.modified))
      .filter((t) => Number.isFinite(t) && t >= from && t <= now + FILE_CLOCK_SLACK_MS)
      .map((t) => Math.min(t, now))
      .sort((a, b) => a - b);
  } catch {
    return [];
  }
}

function get(id, roster) {
  const all = readAll();
  const found = all.find((p) => p.id === id);
  return found ? describe(found, roster, all) : null;
}

/**
 * Every project a given agent is on — the reverse edge.
 *
 * The mock draws three project names under one agent, so the relationship has
 * to be readable from both ends on day one rather than later.
 */
function projectsFor(sessionName, roster) {
  const key = String(sessionName || '');
  if (!key) return [];
  const all = readAll();
  return all
    .filter((p) => (p.agents || []).includes(key))
    .map((p) => describe(p, roster, all));
}

/* #1899: just the NAMES of the projects an agent is on, as a PURE read.
   `projectsFor` maps `describe`, which is NOT pure -- it heals `everSeen` and can
   `writeAll` (see describe) -- so a read like `whoami` that only needs names must
   not go through it, or it would write to projects.json as a side effect of an
   agent asking who it is. This filters the raw registry and returns names,
   touching nothing on disk. No `roster` argument, because names need no join. */
function namesFor(sessionName) {
  const key = String(sessionName || '');
  if (!key) return [];
  return readAll()
    .filter((p) => (p.agents || []).includes(key))
    .map((p) => p.name)
    .filter((n) => typeof n === 'string' && n);
}

/* kosmos#11532: the IDS of the non-archived projects an agent is on, pure like namesFor (no describe, so nothing is
   written): the rooms a Kosmos note about that agent is posted in. */
function idsFor(sessionName) {
  const key = String(sessionName || '');
  if (!key) return [];
  return readAll()
    .filter((p) => p && p.archived !== true && (p.agents || []).includes(key))
    .map((p) => p.id)
    .filter((id) => typeof id === 'string' && id);
}

/**
 * The one place a project name is judged.
 *
 * ⚠️ `rename` used to skip this entirely, so a 5000-character name full of
 * newlines was refused at creation and accepted on the very next edit — and the
 * rename route then wrote it into every member's instruction file. Two
 * derivations of one question always drift; this is the one.
 */
function cleanName(name) {
  // Words or refused, like cleanDescription (one asymmetry, deliberate:
  // null keeps the older "give this project a name" -- absence, not wrong
  // type): oneLine String()s, so {name: {}} stored "[object Object]" -- and
  // the name is what syncAgent writes into every member's boot block.
  if (name !== undefined && name !== null && typeof name !== 'string') {
    throw new Error('a name has to be words');
  }
  const title = oneLine(name);
  if (!title) throw new Error('give this project a name');
  if (title.length > 120) throw new Error('that name is longer than a project name should be');
  return title;
}

/**
 * A project's one-line description: what this work IS, in the person's words.
 *
 * ⚠️ OPTIONAL, and empty is a real value. Unlike the name (a project must be
 * addressable) a description can legitimately be blank, and clearing one is a
 * deliberate act the settings screen offers -- so '' is stored, never refused
 * and never quietly kept. `oneLine` folds newlines like the name's does: this
 * renders on a card and in a heading, and a stray newline would break both.
 * Capped at 1000 characters: the design renders one line under the title, and
 * Josh's own twelve fixture descriptions top out under half that.
 */
/* #4583: 'Done looks like', typed on the create form. The description's rules (absent is blank, one line,
   1000 code points), with its own words in the refusal so the person is told which box to fix. */
function cleanDone(text) {
  if (text === undefined || text === null || text === '') return '';
  if (typeof text !== 'string') throw new Error('what done looks like has to be words');
  const flat = oneLine(text);
  if (Array.from(flat).length > 1000) throw new Error('keep what done looks like to 1000 characters');
  return flat;
}

function cleanDescription(text) {
  // Absent is a legitimate blank; anything present has to BE words. String()
  // here turned {description: {}} into "[object Object]" on one route while
  // the other route silently dropped it -- one field, two rules, the exact
  // "two derivations of one question" cleanName's own comment warns against.
  // null means absence, exactly as it does for name and folder in create:
  // round 2 refused it as "a second clear spelling", which made description
  // the ONE field where null meant malformed while its neighbours read it
  // as not-provided. (A whitespace-only description folds to '' through
  // oneLine below and clears the field too -- the same deliberate act as
  // the explicit empty.)
  if (text === undefined || text === null || text === '') return '';
  if (typeof text !== 'string') throw new Error('a description has to be words');
  const flat = oneLine(text); // oneLine already trims
  // REFUSED over the cap, like cleanName at 120: a silent truncation
  // answered success while cutting the person's words with nothing saying
  // so -- two answers to over-length on two adjacent fields of one form.
  // Counted in code points (the "1000 characters" people count is the
  // approximation; an all-emoji description is up to 2000 UTF-16 units).
  // ⚠️ Counted in code POINTS, and deliberately NOT the name's rule: the
  // name caps at 120 UTF-16 units because its input carries maxlength=120,
  // which counts units, and the cap must agree with the box a person types
  // into. The description has no input yet -- and when the settings screen
  // adds one, it must NOT use a raw maxlength=1000 (that would cut a pasted
  // 1000-emoji description at 500 while this rule accepts it). The split is
  // a recorded decision, not drift.
  if (Array.from(flat).length > 1000) {
    throw new Error('that description is longer than 1000 characters');
  }
  return flat;
}

/* ---------------------------------------------------------------------------
 * Making the folder ourselves
 *
 * ⚠️ WHY THIS EXISTS, and it is a permission dialog rather than a preference.
 * Naming a project and then being made to point at a folder sent every new
 * person into the macOS file picker, and the first folder anyone opens there is
 * Desktop or Documents — which is exactly what raises the system's "Kosmos
 * wants to access files in your Documents folder" prompt. A person setting up a
 * product for the first time, three screens in, being asked by the operating
 * system whether to let it read their documents. Most say no, and the ones who
 * say yes have been taught that this app wants their files.
 *
 * So the DEFAULT asks for a name and makes `~/Kosmos/Projects/<name>` itself.
 * Nothing outside a folder Kosmos owns, and no picker. Pointing at a folder you
 * already have is still there, one link away, for the people whose work is
 * somewhere else — see the note on `create`.
 * ------------------------------------------------------------------------- */

/**
 * Where Kosmos makes project folders when it makes them itself.
 *
 * Overridable so a test can point it somewhere disposable. Without that, the
 * suite would create real directories in the operator's home — the same rule
 * every other root in this codebase is held to.
 */
/**
 * Open the folder in Finder. Plain `open` opens the folder itself, showing
 * what is inside it — the reversal of an earlier ruling (`open -R`, which
 * selected it in its PARENT instead): Josh, #762, 2026-08-24: "my
 * expectation was it would take me inside that folder, not to the
 * enclosing folder." The path is the caller-validated stored record's;
 * runner injectable for tests, same shape as machine.js.
 */
let revealRunner = null;
function setRevealRunner(f) { revealRunner = f; }
/* win32-board-copy: which platform's opener runs (the Mac's `/usr/bin/open`, Windows's File Explorer, and since #5881
   Linux's xdg-open). Production reads process.platform; a suite states the arm it asserts, so the Mac contract below
   stays pinned to `/usr/bin/open` on a Windows or Linux box and the other arms are assertable from a Mac. */
let revealPlatform = null;
function setRevealPlatform(p) { revealPlatform = p || null; }
function revealOnWindows() { return (revealPlatform || process.platform) === 'win32'; }
/* #5881: a Linux board has no `/usr/bin/open`. A FOLDER it opens with `xdg-open` when the board's own environment names
   a display (DISPLAY or WAYLAND_DISPLAY); without one it cannot, and the answer says so. (engine/remote.js also uses
   xdg-open, for the company sign-in page, but checks no display and waits on it.) A stale display starts an xdg-open
   that fails unseen, since it is not waited on (below).
   xdg-open is STARTED, never waited on (review 1): on a desktop it does not know it runs the file manager in the
   foreground, and waiting would hold the board's event loop until that window closed. So "ok" means it was started; a
   missing xdg-open (xdg-utils not installed) is said. The environment is injectable for tests, as the platform is. */
let revealEnv = null;
function setRevealEnv(e) { revealEnv = e || null; }
function revealOnLinux() { return (revealPlatform || process.platform) === 'linux'; }
function linuxEnv() { return revealEnv || process.env; }
function linuxHasDesktop() { const e = linuxEnv(); return Boolean(e.DISPLAY || e.WAYLAND_DISPLAY); }
const NO_DESKTOP = 'Kosmos cannot open it on this computer: it is not running in a desktop session';
function xdgOpenPath() {
  for (const dir of String(linuxEnv().PATH || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;   // never a folder relative to where the board happens to run
    const f = path.join(dir, 'xdg-open');
    if (require('./runners').isRunnable(f)) return f;   // a runnable FILE, never a folder of that name (#1592)
  }
  return null;
}
function linuxOpenFolder(folder) {
  if (!linuxHasDesktop()) return { ok: false, because: NO_DESKTOP };
  /* xdg-open reads an argument starting with "-" as an option and takes no "--", so only an absolute path reaches it
     (every caller passes one: a stored folder, or the folder of a resolved file). */
  if (!path.isAbsolute(String(folder))) return { ok: false, because: 'the folder did not open' };
  /* A folder, as this check saw it, never a file or a link to one (xdg-open would hand a .desktop file or a script to
     whatever the desktop runs it with: the reason files are refused here). The link is resolved first and the RESOLVED
     path is what xdg-open gets, so a link swapped after the check cannot redirect it; replacing the folder itself in that
     instant is not covered. The Windows arm makes the same check. */
  let real;
  try { real = fs.realpathSync(String(folder)); } catch { return { ok: false, because: 'that folder is not there any more' }; }
  let st;
  try { st = fs.statSync(real); } catch { return { ok: false, because: 'that folder is not there any more' }; }
  if (!st.isDirectory()) return { ok: false, because: 'that is not a folder' };
  folder = real;
  if (revealRunner) return revealRunner('xdg-open', [folder]);
  const bin = xdgOpenPath();
  if (!bin) return { ok: false, because: 'this computer has no program installed for opening folders' };   // xdg-open, from xdg-utils
  try {
    /* Review 2: only what xdg-open needs to reach the desktop, never the board's own environment (its tokens) handed to
       a file manager that may run for a long time. */
    const e = linuxEnv();
    const env = {};
    for (const k of ['HOME', 'PATH', 'LANG', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
      'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_DATA_HOME', 'XDG_DATA_DIRS', 'XDG_CONFIG_HOME', 'XDG_CONFIG_DIRS',
      'DESKTOP_SESSION', 'XDG_SESSION_DESKTOP', 'KDE_FULL_SESSION', 'KDE_SESSION_VERSION', 'GNOME_DESKTOP_SESSION_ID']) {
      if (e[k]) env[k] = e[k];
    }
    const child = spawn(bin, [folder], { detached: true, stdio: 'ignore', env });
    /* The answer below is already "ok" (started); a failure after that cannot change it, so it is logged with the
       command, as win32explorer's launch does, so the board's log can explain a folder that never opened. */
    child.on('error', (err) => {
      process.stderr.write('[projects] ' + bin + ' ' + folder + ' failed to start: ' + String((err && err.message) || err) + '\n');
    });
    child.unref();
    return { ok: true };
  } catch (err) {
    if (err instanceof ReferenceError || err instanceof TypeError) throw err;
    return { ok: false, because: 'the folder did not open' };
  }
}
function revealFolder(folder) {
  /* On Windows the folder opens in File Explorer, through the one module that
     validates the path, holds the live-execution gate and never waits on Explorer's
     exit code (it exits 1 on success). */
  if (revealOnWindows()) return win32explorer.openFolder(folder);
  if (revealOnLinux()) return linuxOpenFolder(folder);   // #5881
  try {
    if (revealRunner) return revealRunner('/usr/bin/open', [folder]);
    execFileSync('/usr/bin/open', [folder], { timeout: 5000, stdio: 'ignore' });
    return { ok: true };
  } catch (err) {
    // ⚠️ A programming error must not wear the failure's clothes. This
    // catch once swallowed a ReferenceError (execFileSync unimported) into
    // "Finder did not open", blaming Finder for a missing import, forever,
    // invisibly -- and the runner-injected tests replaced the exact broken
    // line. Real open failures are Errors from execFileSync; anything else
    // is ours and throws loud.
    if (err instanceof ReferenceError || err instanceof TypeError) throw err;
    return { ok: false, because: 'Finder did not open' };
  }
}

/**
 * #4930: show one file selected in its folder (Finder's `open -R`; File Explorer's /select), never opening it. The
 * path is the caller's, already resolved from a stored record. Same runner seam and error rule as revealFolder.
 */
function revealFile(file, opts) {
  if (revealOnWindows()) return win32explorer.revealFile(file, opts);   // #4997: opts.namedAs, as openFile
  // #5881: xdg-open cannot select a file in its folder, so a Linux desktop opens the folder the file is in (opts.namedAs
  // is Windows's, unused here).
  if (revealOnLinux()) return linuxOpenFolder(path.dirname(String(file)));
  try {
    if (revealRunner) return revealRunner('/usr/bin/open', ['-R', file]);
    execFileSync('/usr/bin/open', ['-R', file], { timeout: 5000, stdio: 'ignore' });
    return { ok: true };
  } catch (err) {
    if (err instanceof ReferenceError || err instanceof TypeError) throw err;
    return { ok: false, because: 'Finder did not open' };
  }
}

/* #2245: the bounds on the documents walk. See listFiles. LIST_SKIP_DIRS is dependency,
   cache and BUILD-OUTPUT trees: a list sorted newest first would otherwise fill with a
   fresh build's artefacts. The cost is that a file a person saved into a folder named
   build/ or dist/ is not listed; the plan records that trade. */
const LIST_MAX_DEPTH = 3;
const LIST_MAX_SCAN = 2000;
/* kosmos#10274: at most this many unreadable subfolders are named in a list's answer; the count is always whole. */
const UNREAD_FOLDERS_SENT = 20;
const LIST_SKIP_DIRS = new Set(['node_modules', 'venv', 'env', '__pycache__', 'dist', 'build', 'target', 'Pods', 'DerivedData']);

/**
 * #3965 (Josh, 2026-09-26): a name that is an app's scratch file, never the person's work, and so
 * never listed. Dot-names (`.DS_Store`, LibreOffice's `.~lock.*#`, `.git`) were already hidden;
 * this adds Microsoft Office's owner file (`~$report.docx`, the "~$on (Grok A..." 162 B row Josh
 * saw in an agent's Files), Word's save-time temp files (`~WRL0001.tmp`, `~WRD0002.tmp`), the macOS
 * custom-folder-icon file (`Icon` followed by a carriage return) and Windows' folder files
 * (`Thumbs.db`, `desktop.ini`). Applied to folders too, so a folder with such a name is not walked.
 */
const SCRATCH_PREFIXES = ['.', '~$'];
const SCRATCH_NAMES = new Set(['Icon\r']);
const SCRATCH_PATTERN = /^(?:~WR[A-Z]\d+\.tmp|thumbs\.db|desktop\.ini)$/i;
function isScratchName(name) {
  const n = String(name || '');
  return SCRATCH_PREFIXES.some((p) => n.startsWith(p)) || SCRATCH_NAMES.has(n) || SCRATCH_PATTERN.test(n);
}

/* #6761: a list row as sent: name, size and date, and its sha256 when `fingerprint` is asked and the hash is known (a
   file not yet hashed is queued and gets it on a later poll). The walk's path and stat never leave the engine. */
function rowOf(f, fingerprint) {
  const row = { name: f.name, size: f.size, modified: f.modified };
  if (fingerprint && f.abs && f.st) {
    const sha = filehash.forRow(f.abs, f.st);
    if (sha) row.sha256 = sha;
  }
  return row;
}
function fingerprintStampPart(rows) {
  const known = rows.filter((r) => r.sha256).map((r) => JSON.stringify([r.name, r.sha256]));   // JSON, as the records above: a newline in a name cannot merge two
  return known.length ? '\nsha:' + known.join('\n') : '';
}

/**
 * The files in a project's folder, newest first: by modified time, or with opts.firstSeen (the project tile,
 * kosmos#10274) by the later of when Kosmos first saw a file and its modified time.
 *
 * ⚠️ FILES ONLY, AND SUBFOLDERS WALKED WITH BOUNDS (#2245; this was top-level only
 * until then, which hid the agent work #2245 was filed about). A project folder is
 * a place a person and their agents both write into, so an UNBOUNDED walk would
 * turn "the last ten documents" into a crawl of somebody's whole working tree: the
 * walk is capped in depth and in entries read, and skips dependency, cache and build-output trees.
 * Directories, scratch names (isScratchName: dotfiles, Office ~$ files and the like) and anything that is not a regular file are left out — a
 * symlink (file or folder) is not listed or entered, because the thing it points at
 * is what would open and this list would be naming the wrong file.
 *
 * Returns a REASON rather than an empty array when it cannot read, because
 * "this project has no documents" and "we could not look" are different
 * sentences and only one of them is about the project.
 * #7850: a refusal a read moments later may not repeat carries `passing: true`, as listDir's do.
 */
function listFiles(folder, limit, opts) {
  const lookedAt = Date.now();   // kosmos#10274: before the walk, so it is a lower bound for what the walk finds
  /* #2245 round 7: a caller that promises a flat list (the agent page's Files, #3614: its
     instructions tell agents to save at the top) passes { maxDepth: 0 }. */
  const maxDepth = opts && Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : LIST_MAX_DEPTH;
  const state = folderState(folder);
  if (!state || state.state !== FOLDER.READABLE) {
    return { ok: false, because: (state && state.because) || 'we cannot read that folder right now', ...(state && state.passing ? { passing: true } : {}), files: [] };
  }
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 10;
  /* #2245: SUBFOLDERS ARE LISTED, BOUNDED. Josh's goal is to SEE what agents made, and
     agents do not reliably save at the top level (the report that opened #2245 had a
     forecast PDF under weather-forecast-test/, which a top-level-only list never showed).
     A subfolder file's `name` is its path RELATIVE to the project folder, always with
     `/` as the separator (on Windows too), and openFile accepts exactly that shape.
     Bounded three ways, because this runs on every panel poll:
       - depth: LIST_MAX_DEPTH folders below the project folder;
       - noise: scratch names (isScratchName) and LIST_SKIP_DIRS (dependency, cache and build-output trees an
         agent's tooling makes; a thousand node_modules files are not "files in this project");
       - cost: at most LIST_MAX_SCAN entries read BELOW the top level. The top level is
         read in full and does not count, as it always was. Past the budget the walk stops
         and `truncated: true` says the list is partial rather than complete.
     🛑 A SYMLINKED FOLDER IS NEVER ENTERED. The dirent reports the link itself
     (isDirectory() is false for a link), so a link cannot loop the walk or lead it out
     of the project -- the same rule that already keeps a symlinked FILE off the list. */
  const files = [];
  let scanned = 0;
  let truncated = false;
  let notWalked = 0;   // kosmos#9488: folders left out because they were too deep or could not be read
  const readInFull = [];   // kosmos#10274: folders whose every entry was read (rel; '' is the folder itself)
  const dirsSeen = [];     // kosmos#10274: every subfolder entry met, walked or not, so a folder that is gone is known
  /* kosmos#10274 (the unreadable-subfolder case): subfolders the walk reached but whose permissions refused it (EACCES,
     EPERM only). The files in them are on disk and not listed, so the answer names these folders (unreadFolders) and the
     page says their permissions are why. Any other failure is not named: a vanished folder (ENOENT, ENOTDIR) is gone,
     a passing one (PASSING_READ_CODES: EMFILE and the like) may not repeat a moment later, and an I/O error is not a
     permission, so naming either would give a cause nobody checked (review 1). */
  const unreadDirs = [];
  const unreadSet = new Set();   // review 2: a folder is named once, whichever way it refused
  const nameUnread = (rel) => { if (!unreadSet.has(rel)) { unreadSet.add(rel); unreadDirs.push(rel); } };
  /* kosmos#10274 reviews 2 and 3: a folder that can be LISTED but not ENTERED (read without execute) opens, names its
     entries and refuses a stat or an open of every one, so its files vanish and its subfolders would each fail as if
     their own permissions were wrong. Asked once, before its entries are taken: such a folder is named itself, none of
     it is walked, and it is not recorded as read in full (firstseen would forget its files' first-seen times). */
  const cannotEnter = (abs) => {
    try { fs.accessSync(abs, fs.constants.X_OK); return false; } catch (err) { return !!(err && (err.code === 'EACCES' || err.code === 'EPERM')); }
  };
  /* BREADTH-FIRST, so shallower files are reached before deeper ones when the budget runs out. */
  const queue = [{ abs: state.real, rel: '', depth: 0 }];
  const take = (ent, abs, rel, depth) => {
    if (isScratchName(ent.name)) return;
    const relName = rel ? rel + '/' + ent.name : ent.name;
    // ⚠️ isFile()/isDirectory() on the DIRENT, so a symlink is excluded without a
    // second stat: withFileTypes reports the link itself, which is what we want here.
    if (ent.isDirectory()) {
      dirsSeen.push(relName);
      if (LIST_SKIP_DIRS.has(ent.name)) return;
      if (depth < maxDepth) queue.push({ abs: path.join(abs, ent.name), rel: relName, depth: depth + 1 }); else notWalked += 1;
      return;
    }
    if (!ent.isFile()) return;
    let st;
    try { st = fs.statSync(path.join(abs, ent.name)); } catch { return; }
    files.push({ name: relName, size: st.size, modified: st.mtime.toISOString(), abs: path.join(abs, ent.name), st });
  };
  while (queue.length && !truncated) {
    const { abs, rel, depth } = queue.shift();
    if (depth === 0) {
      let ents;
      try {
        ents = fs.readdirSync(abs, { withFileTypes: true });
      } catch (err) {
        if (err instanceof TypeError || err instanceof ReferenceError) throw err;
        return { ...unreadFolder(err), files: [] };   // #7850
      }
      for (const ent of ents) take(ent, abs, rel, depth);
      readInFull.push(rel);
      continue;
    }
    /* A subfolder is read ENTRY BY ENTRY (opendir), so the budget also bounds the
       directory read itself: a subfolder with a million entries costs LIST_MAX_SCAN
       reads, not a million. */
    let dir;
    try { dir = fs.opendirSync(abs); } catch (err) {
      if (err instanceof TypeError || err instanceof ReferenceError) throw err;
      notWalked += 1;
      if (err && (err.code === 'EACCES' || err.code === 'EPERM')) nameUnread(rel);   // kosmos#10274
      continue; // unreadable subfolder: skipped, and named in the answer
    }
    if (process.platform !== 'win32' && cannotEnter(abs)) {   // kosmos#10274 review 3 (Windows has no execute bit to refuse)
      try { dir.closeSync(); } catch { /* already closed */ }
      notWalked += 1;
      nameUnread(rel);
      continue;
    }
    try {
      let ended = false;
      for (let ent = dir.readSync(); ; ent = dir.readSync()) {
        if (ent === null) { ended = true; break; }
        if (scanned >= LIST_MAX_SCAN) { truncated = true; break; }
        scanned += 1;
        take(ent, abs, rel, depth);
      }
      if (ended) readInFull.push(rel);
    } catch (err) {
      // A read error mid-folder keeps what was read; the rest of the project still lists.
      // A programming error is ours and throws loud, as elsewhere in this module.
      if (err instanceof TypeError || err instanceof ReferenceError) throw err;
    } finally {
      try { dir.closeSync(); } catch { /* already closed */ }
    }
  }
  // kosmos#8627: newest first BEFORE the cap below; the project Files screen says "showing the newest N" on that basis
  // (web.files-sort-8627.test.js reds if the cut keeps any other files).
  const byModified = (a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0);
  /* kosmos#10274: the project tile (opts.firstSeen, its project id) cuts on the later of when Kosmos first saw each
     file and its modified time, so a file copied in with an old modified time is on the tile at the next look, and a
     file edited in place still rises as it always did. It only orders: a record it cannot use is null, and the list
     keeps the modified-time order. Names leave the record only by firstseen's rules (a folder read in full without
     them, a folder above them gone, or a 0 stamp); a cut-short walk never drops a stamped (non-zero) name. */
  const seen = opts && opts.firstSeen != null
    ? require('./firstseen').stamp(opts.firstSeen, files.map((f) => f.name), { readInFull, dirsSeen, root: state.real, now: lookedAt })
    : null;
  if (seen) {
    const key = (f) => Math.max(seen.get(f.name) || 0, f.st ? f.st.mtimeMs : 0);
    files.sort((a, b) => (key(b) - key(a)) || byModified(a, b));
  } else {
    files.sort(byModified);
  }
  /* #761: a stamp that changes whenever the list would, so a page can ask every
     few seconds and repaint only on change (Josh had to hard-refresh to see a
     file arrive). Names, sizes and times of every file, not only the capped
     page, hashed: a file added past the cap still moves the total. Each
     record is JSON-encoded before joining, so a filename containing the
     separator itself (legal in a POSIX name) cannot blend two records into
     one -- unlike a bare `\0`/`\n` join, which two review rounds independently
     flagged as a theoretical (never practical) collision. */
  /* #6761: the rows shown get a fingerprint (opts.fingerprint, the Files routes only): what is already known, the rest
     queued and hashed in the background, so a poll never waits on a hash. Only the rows shown: a folder of thousands is
     never read whole for a list of ten. The stamp includes them, so the page repaints when one arrives. */
  /* #7229 reviews 4 and 5: the rows SHOWN carry the exact id on Windows, as listDir's do, so both lists key one
     fingerprint alike; only these, not every file walked (the extra stat cost up to 1.85x on a 2000-file folder). */
  if (opts && opts.fingerprint) for (const f of files.slice(0, cap)) f.st = exactPathStat(f.st, f.abs, false);   // review 6: only when fingerprinted
  const shown = files.slice(0, cap).map((f) => rowOf(f, opts && opts.fingerprint));
  const stamp = crypto.createHash('sha1')
    .update(files.map((f) => JSON.stringify([f.name, f.size, f.modified])).join('\n') + (truncated ? '\ntruncated' : '') + fingerprintStampPart(shown)
      + (unreadDirs.length ? '\nunread:' + JSON.stringify(unreadDirs) : '')).digest('hex').slice(0, 16);   // kosmos#10274: a folder becoming readable repaints
  /* ⚠️ `names` IS EVERY FILE, not the capped view, and it is here rather than
     behind a second route because the two answers must come from ONE read of
     the folder. A message body's path citations are matched against this list,
     so a name that is in the folder but past the cap would render as dead text
     while its neighbour rendered as a chip -- the same file, two appearances,
     decided by sort order. It carries no sizes or times: the matcher needs
     identity, and shipping more than that would invite a second, divergent
     documents list built off the wrong field. */
  const out = { ok: true, total: files.length, files: shown, names: files.map((f) => f.name), stamp };
  if (truncated) out.truncated = true;
  /* kosmos#10274: the subfolders that could not be opened, by their path relative to the project folder (the shape a
     file's name has), at most UNREAD_FOLDERS_SENT of them in walk order (shallowest first), with the full count. */
  if (unreadDirs.length) { out.unreadFolders = unreadDirs.slice(0, UNREAD_FOLDERS_SENT); out.unreadFolderCount = unreadDirs.length; }
  if (opts && opts.sayNotWalked) out.notWalked = notWalked;
  return out;
}

/**
 * #5165: the gates a named file in a folder must pass before Kosmos hands it to anyone: `openFile` (open it
 * on this computer) and the download routes (stream it to the device the person is on, over Kosmos+). One
 * copy, so the two can never disagree about what is inside the folder. Refuses rather than sanitises: this
 * string becomes a path, and a path quietly changed into a different path hands out something nobody asked for.
 *
 * Three independent gates, and the third is the one a name check cannot do:
 *
 *   1. The name must have the SHAPE listFiles produces: a bare filename, or (#2245)
 *      a RELATIVE path of plain segments joined by `/`. Refused outright rather than
 *      trimmed: an absolute path, a backslash, an empty segment (`a//b`, a leading or
 *      trailing `/`), a `.` or `..` segment, and any segment the list hides
 *      (isScratchName: a dot-name, an Office `~$` file and the like, #3965), because the
 *      list never shows a hidden entry, so a caller never legitimately has one.
 *      This gate only narrows the string. It is NOT what stops an escape: gate 3 is.
 *   2. The folder must be READABLE, by the same folderState every
 *      other folder-touching route already goes through.
 *   3. The RESOLVED target must still sit inside the RESOLVED folder, and must
 *      be a regular file. A symlink planted inside the folder passes gate 1
 *      untouched and points wherever it likes; only resolving both sides and
 *      comparing can see that, which is why this gate exists separately from
 *      the first rather than being folded into it.
 *
 * `where` names the folder in a refusal (#3614: the agent page's Files folder is not a project), and `opts.act` the
 * verb (#5165: open, or download for the download routes, so a refusal under a download never talks about opening).
 * #4997: these gates are shared by every route that touches a listed file (open, the preview, the download, the
 * reveal), so the refusal logic exists once. With opts.listed (the routes that hand bytes to a page) it also applies
 * the list's own rules: no link on the path, no hidden or skipped folder, the list's depth, no ':' on Windows, and the
 * resolved file must be the walked one. openFile does not pass it.
 * Returns { ok: true, target, st, given } or { ok: false, because }.
 */
function resolveListedFile(folder, name, where = 'this project', opts = null) {
  const act = (opts && opts.act) || 'open';   // #5165: the verb in a refusal (open, download)
  const given = String(name == null ? '' : name);
  if (!given) return { ok: false, because: 'no file was named' };
  const segs = given.split('/');
  if (given.includes('\\') || path.isAbsolute(given) || path.win32.isAbsolute(given)
      || segs.some((s) => s === '' || isScratchName(s))) {
    return { ok: false, because: 'that is not a file in ' + where };
  }
  const state = folderState(folder);
  if (!state || state.state !== FOLDER.READABLE) {
    return { ok: false, because: (state && state.because) || 'we cannot find that folder right now, so there is nothing to ' + act };
  }
  /* #4997 review 1 (a blocker, measured): the routes that HAND BYTES to a page take only a file the list would show,
     not merely a name of the right shape inside the folder. A link named innocent.png pointing at a hidden file in
     the same folder, a link to a hidden folder, a file under node_modules, or (for the flat agent Files list) a file
     below the top level all resolved inside the folder and were served. listFiles' own rules, walked with lstat:
     every folder on the way a real folder (never a link), not a skipped one, no deeper than the list goes; the file
     itself a regular file, never a link. openFile (a local open, not a read) keeps its older rule. */
  let walked = null;   // the last segment's lstat in listed mode: the read must be THIS file (review 3)
  if (opts && opts.listed) {
    /* Review 5: on Windows a ':' names an alternate data stream (photo.png:Zone.Identifier holds the address a file
       came from), which the list never shows and no Windows file name can contain. */
    if (process.platform === 'win32' && segs.some((x) => x.includes(':'))) return { ok: false, because: 'that is not a file in ' + where };
    const maxDepth = Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : LIST_MAX_DEPTH;
    if (segs.length - 1 > maxDepth) return { ok: false, because: 'that is not a file in ' + where };
    let at = state.real;
    for (let i = 0; i < segs.length; i++) {
      at = path.join(at, segs[i]);
      let lst;
      try { lst = lstatOfFolderPath(at); } catch { return { ok: false, because: 'that file is not there any more, or it was moved' }; }
      const last = i === segs.length - 1;
      if (lst.isSymbolicLink()) return { ok: false, because: 'that is not a file in ' + where };
      if (!last && (!lst.isDirectory() || LIST_SKIP_DIRS.has(segs[i]))) return { ok: false, because: 'that is not a file in ' + where };
      if (last && !lst.isFile()) return { ok: false, because: 'that is not a file we can ' + act };
      if (last) walked = lst;
    }
  }
  let target;
  try {
    target = realpathOfFolderPath(path.join(state.real, given));
  } catch {
    return { ok: false, because: 'that file is not there any more, or it was moved' };
  }
  const root = state.real.endsWith(path.sep) ? state.real : state.real + path.sep;
  if (!target.startsWith(root)) {
    return { ok: false, because: 'that file lives outside ' + where + ', so we will not ' + act + ' it' };
  }
  let st;
  try { st = statOfFolderPath(target); } catch { return { ok: false, because: 'that file is not there any more, or it was moved' }; }
  if (!st.isFile()) return { ok: false, because: 'that is not a file we can ' + act };
  /* Review 3 (measured): realpath above runs AFTER the walk, so a file swapped for a link in between resolved to the
     link's target. In listed mode the walk has shown no segment is a link, so the resolved path must be the walked
     path itself and the stat the walked file's: anything else changed under us and is refused.
     Review 2/4: the same equality refuses a name in another case or normalisation (NODE_MODULES/ walking into the
     skipped node_modules/ on a case-blind disk): realpath (native) answers the name as it is ON DISK, which the list
     shows, so any other spelling differs from the walked path. Measured on APFS. It replaced a per-segment folder read
     that had no bound on a huge folder. */
  if (walked && !sameListedPath(target, path.join(state.real, given))) return { ok: false, because: 'that is not a file in ' + where };
  /* The folders of the ON-DISK path (realpath's spelling, which is what the list walks) must not be ones the list skips.
     The walk above checks the name as given; on Windows sameListedPath is case-blind, so NODE_MODULES/x.png would pass
     it and resolve into node_modules, which the list never shows. Off Windows the exact comparison already refuses
     another spelling; this check is the same rule read from the disk, on every platform. */
  if (walked && path.relative(state.real, target).split(path.sep).slice(0, -1).some((d) => LIST_SKIP_DIRS.has(d))) {
    return { ok: false, because: 'that is not a file in ' + where };
  }
  /* #5165: sameOpenedFile, so a drive that reports inode 0 (Windows FAT, exFAT) compares size and times, not 0 === 0. */
  if (walked && !sameOpenedFile(walked, st)) return { ok: false, because: 'that file changed while it was being opened' };
  return { ok: true, target, st, given };
}

/* The resolved path against the walked one (resolveListedFile's listed mode). Exact off Windows, where it was measured
   (it also refuses another case or normalisation of a name, review 2/4). On Windows, where a name's case does not
   matter to the disk, both are normalised and case-folded: the listed mode now gates #5165's downloads there, and an
   unmeasured case or separator difference must not refuse a file #5165 served; a link swapped in is still refused by
   the lstat walk and by sameOpenedFile. */
function sameListedPath(resolved, walked, platform = process.platform) {
  if (platform !== 'win32') return resolved === walked;
  const norm = (p) => path.win32.normalize(String(p)).toLowerCase();
  return norm(resolved) === norm(walked);
}

/**
 * #5165: is the file a download just OPENED (`opened`, from fstat on the descriptor) the one the gates passed (resolveListedFile)
 * (`gated`, from its stat)? What stops a file swapped in between the gates and the open, so it must hold where a
 * file system reports no inode: Windows FAT and exFAT, and some network drives, answer 0.
 *   - both inodes reported: the same inode and the same device, on every platform (#7333: measured on Windows, see
 *     sameDevice; a mapped drive is stat'ed through its share path both ways, since realpath turns it into one);
 *   - an inode missing on either side: the same size and the same modification time, and the same creation time
 *     when both report one. Weaker than an inode (a same-size file written in the same tick passes), so the
 *     download route also resolves the name again after opening it.
 */
/* #7333 review 1: the device compare. On Windows a volume serial can be 64-bit (ReFS, Dev Drive), and a path stat and a
   handle stat may report it at different widths (one the full value, one its low 32 bits); unmeasured here (no admin to
   make such a volume). So Windows compares the low 32 bits: equal on NTFS whatever the width (measured), and a different
   volume still differs there unless two serials share their low 32 bits. Elsewhere, exact. */
function sameDevice(gated, opened, platform) {
  if (platform !== 'win32') return gated.dev === opened.dev;
  /* Review 2: the low 32 bits of the EXACT serial when both sides carry one (a number dev above 2^53 has lost its low
     bits, so its >>> 0 is not the serial's low 32 bits); else of the number dev, exact below 2^53 (NTFS: 32-bit). */
  if (typeof gated.devExact === 'bigint' && typeof opened.devExact === 'bigint') {
    return BigInt.asUintN(32, gated.devExact) === BigInt.asUintN(32, opened.devExact);
  }
  const lo = (v) => (typeof v === 'bigint' ? Number(BigInt.asUintN(32, v)) : (Number(v) >>> 0));
  return lo(gated.dev) === lo(opened.dev);
}

function sameOpenedFile(gated, opened, platform = process.platform) {
  if (!gated || !opened || typeof opened.isFile !== 'function' || !opened.isFile()) return false;
  /* #7229: the exact ids when both sides carry one (Windows), since two different files can share a number ino there.
     A side whose second read was not the same file carries an id no file has, so it never matches. */
  if (typeof gated.inoExact === 'bigint' && typeof opened.inoExact === 'bigint' && (gated.inoExact !== 0n || opened.inoExact !== 0n)) {
    if (gated.inoExact !== opened.inoExact || gated.inoExact === NO_FILE) return false;
    return sameDevice(gated, opened, platform);
  }
  /* #7333: the device is compared on Windows too. NTFS file ids are numbered per volume, so an equal id on another
     volume is another file. Measured on Windows (node 24): st.dev is the volume serial and reads the same from
     statSync(path) and fstatSync(fd) for a drive path, a \\?\ spelling, a junction and a subst letter; libuv fills
     both from the same per-handle record (it opens a handle to stat a path), so a mount point or a share reads its own
     volume's serial both ways too (review 1 measured \\?\Volume{GUID}\ and an SMB share of this computer as well). */
  if (Number(gated.ino) !== 0 && Number(opened.ino) !== 0) {
    if (gated.ino !== opened.ino) return false;
    return sameDevice(gated, opened, platform);
  }
  if (gated.size !== opened.size || gated.mtimeMs !== opened.mtimeMs) return false;
  if (gated.birthtimeMs && opened.birthtimeMs && gated.birthtimeMs !== opened.birthtimeMs) return false;
  return true;
}

/**
 * #6724: the FOLDER twin of resolveListedFile's listed mode, for the in-app browser of an agent's Files (Josh viewing
 * a board from another computer, where Finder opens on the far Mac). `rel` names a folder by its path relative to
 * `folder`, `/`-separated; '' is the folder itself. The same rules as a listed file, so the browser can never reach a
 * place the list would not: the shape gate (no absolute path, backslash, empty, `.`/`..` or hidden segment), every
 * segment a REAL folder seen by lstat (never a link, never a skipped folder), no deeper than opts.maxDepth, the native
 * realpath equal to the walked path (refuses another case or normalisation, and a link swapped in after the walk) and
 * inside the resolved folder.
 * Returns { ok: true, real, rel, segs, root } or { ok: false, because, passing? } (kosmos#7850: `passing: true` for a
 * read error a read moments later may not repeat, as listDir's).
 */
function resolveListedDir(folder, rel, where = 'this folder', opts = null) {
  const given = String(rel == null ? '' : rel);
  const segs = given ? given.split('/') : [];
  const notHere = { ok: false, because: 'that is not a folder in ' + where };
  if (given.includes('\\') || given.includes('\0') || path.isAbsolute(given) || path.win32.isAbsolute(given)
      || segs.some((s) => s === '' || isScratchName(s) || LIST_SKIP_DIRS.has(s))
      || (process.platform === 'win32' && segs.some((s) => s.includes(':')))) return notHere;
  const maxDepth = opts && Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : LIST_MAX_DEPTH;
  if (segs.length > maxDepth) return notHere;
  const state = folderState(folder);
  if (!state || state.state !== FOLDER.READABLE) {
    return { ok: false, because: (state && state.because) || 'we cannot read that folder right now', ...(state && state.passing ? { passing: true } : {}) };
  }
  let at = state.real;
  for (const s of segs) {
    at = path.join(at, s);
    let lst;
    try { lst = lstatOfFolderPath(at); } catch (err) {
      if (err instanceof TypeError || err instanceof ReferenceError) throw err;
      return unreadFolder(err);   // kosmos#7850: a passing code is marked; ENOENT/ENOTDIR stay "not there"
    }
    if (lst.isSymbolicLink() || !lst.isDirectory()) return notHere;
  }
  if (!segs.length) return { ok: true, real: state.real, rel: '', segs, root: state.real };
  let real;
  try { real = realpathOfFolderPath(at); } catch (err) {
    if (err instanceof TypeError || err instanceof ReferenceError) throw err;
    return unreadFolder(err);   // kosmos#7850
  }
  const root = state.real.endsWith(path.sep) ? state.real : state.real + path.sep;
  if (!real.startsWith(root) || !sameListedPath(real, at)) return notHere;
  // The on-disk spelling's folders, as resolveListedFile reads them (on Windows sameListedPath is case-blind).
  if (path.relative(state.real, real).split(path.sep).some((d) => LIST_SKIP_DIRS.has(d))) return notHere;
  return { ok: true, real, rel: segs.join('/'), segs, root: state.real };
}

/* #6724: one entry of a browsed folder, by the list's rules: never a scratch name, never a link (the dirent reports the
   link itself), a folder only if it is not a skipped one and the browser may enter it, a file only if regular. */
function browsedEntry(ent, dirAbs, relDir, depth, maxDepth) {
  if (isScratchName(ent.name)) return null;
  /* Iteration 1: only a name the resolvers accept (a backslash is legal in a macOS name, and ':' names a stream on
     Windows), so the list, the preview, the download and the zip always agree, and one such name cannot sink a zip. */
  if (ent.name.includes('\\') || (process.platform === 'win32' && ent.name.includes(':'))) return null;
  /* Iteration 2: a name the disk holds as bytes that are not UTF-8 (Linux) reaches Node with U+FFFD in it, which is not
     the name on disk, so nothing could open it by that name; it is left out like the others. */
  if (ent.name.includes('\uFFFD')) return null;
  const name = relDir ? relDir + '/' + ent.name : ent.name;
  if (ent.isDirectory()) {
    if (LIST_SKIP_DIRS.has(ent.name) || depth + 1 > maxDepth) return null;
    let st;
    try { st = fs.lstatSync(path.join(dirAbs, ent.name)); } catch { return null; }
    if (!st.isDirectory()) return null;
    return { kind: 'dir', name, modified: st.mtime.toISOString() };
  }
  if (!ent.isFile()) return null;
  let st;
  // #7229 review 1: with its exact id on Windows, so the zip's first check (entry against gate) is exact too.
  try { const at = path.join(dirAbs, ent.name); st = exactPathStat(fs.lstatSync(at), at, true); } catch { return null; }
  if (!st.isFile()) return null;
  return { kind: 'file', name, size: st.size, modified: st.mtime.toISOString(), st };
}
const BROWSE_MAX_ENTRIES = 1000;   // shown (iteration 2: hidden and skipped names do not count against it)
const BROWSE_MAX_SCAN = 20000;     // read, so a folder of a million hidden files still answers
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/* #7850: a failed read of a folder, as a refusal. ENOENT and ENOTDIR say it is not there; only a code in
   PASSING_READ_CODES is marked passing, and every other code (EIO, EACCES, EPERM, ESTALE, ETIMEDOUT...) is not. */
function unreadFolder(err) {
  const code = err && err.code;
  if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, because: 'that folder is not there any more, or it was moved' };
  const out = { ok: false, because: 'we could not read what is in that folder' };
  if (PASSING_READ_CODES.has(code)) out.passing = true;
  return out;
}

/**
 * #6724: ONE level of a folder for the in-app browser: its folders and its files, each named by its path relative to
 * `folder` (the names resolveListedFile takes, so a listed file can be previewed and downloaded as it is). Folders
 * first, then files, each by name. At most BROWSE_MAX_ENTRIES entries read (`truncated` past that). A `stamp` changes
 * whenever the answer would, as listFiles' does.
 * Returns { ok: true, dir, dirs, files, stamp, truncated? } or { ok: false, because, passing? }.
 * #7850: `passing: true` marks a refusal a read moments later may not repeat, so a client may keep a list it already
 * shows: the folder was swapped for another folder during the read, or the read failed with a code in PASSING_READ_CODES.
 */
function listDir(folder, rel, where, opts) {
  const maxDepth = opts && Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : LIST_MAX_DEPTH;
  const got = resolveListedDir(folder, rel, where, { maxDepth });
  if (!got.ok) return got;
  const dirs = [];
  const files = [];
  let truncated = false;
  let scanCut = false;
  let read = 0;
  const maxScan = (opts && opts.maxScan) || BROWSE_MAX_SCAN;
  /* Iteration 1: opendir follows a link, so a folder swapped for one after the gate would list an outside folder's names.
     The folder's identity is read before and after the read, and an answer from a folder that changed is dropped. */
  let before;
  // #7229: BigInt ids, so a folder swapped for another whose number id is the same is still seen as changed.
  try { before = fs.lstatSync(got.real, { bigint: true }); } catch (err) {
    if (err instanceof TypeError || err instanceof ReferenceError) throw err;
    return unreadFolder(err);   // #7850
  }
  if (!before.isDirectory()) return { ok: false, because: 'that is not a folder in ' + where };
  let dir;
  try { dir = fs.opendirSync(got.real); } catch (err) {
    if (err instanceof TypeError || err instanceof ReferenceError) throw err;
    return unreadFolder(err);   // #7850
  }
  try {
    for (let ent = dir.readSync(); ent !== null; ent = dir.readSync()) {
      // Iteration 3: the read budget and the shown cap are told apart, so the page can say which one stopped it.
      if (read >= maxScan) { truncated = true; scanCut = true; break; }
      read += 1;
      const e = browsedEntry(ent, got.real, got.rel, got.segs.length, maxDepth);
      if (!e) continue;
      if (dirs.length + files.length >= BROWSE_MAX_ENTRIES) { truncated = true; break; }   // a shown one past the cap
      if (e.kind === 'dir') dirs.push({ name: e.name, modified: e.modified });
      else files.push(rowOf({ name: e.name, size: e.size, modified: e.modified, abs: path.join(got.real, path.basename(e.name)), st: e.st }, opts && opts.fingerprint));
    }
  } catch (err) {
    if (err instanceof TypeError || err instanceof ReferenceError) throw err;
    return unreadFolder(err);   // #7850
  } finally {
    try { dir.closeSync(); } catch { /* already closed */ }
  }
  let after;
  try { after = fs.lstatSync(got.real, { bigint: true }); } catch (err) {
    if (err instanceof TypeError || err instanceof ReferenceError) throw err;
    return unreadFolder(err);   // #7850
  }
  if (!after.isDirectory()) return { ok: false, because: 'that is not a folder in ' + where };
  if (after.ino !== before.ino || after.dev !== before.dev) {
    return { ok: false, because: 'that folder changed while it was being read', passing: true };   // #7850
  }
  dirs.sort(byName);
  files.sort(byName);
  const stamp = crypto.createHash('sha1')
    .update([...dirs.map((d) => JSON.stringify(['d', d.name, d.modified])), ...files.map((f) => JSON.stringify(['f', f.name, f.size, f.modified, f.sha256 || '']))].join('\n') + (truncated ? '\ntruncated' : ''))
    .digest('hex').slice(0, 16);
  const out = { ok: true, dir: got.rel, dirs, files, stamp };
  if (truncated) { out.truncated = true; if (scanCut) out.scanCut = true; else out.limit = BROWSE_MAX_ENTRIES; }
  return out;
}

/**
 * #6724: everything a folder download (a zip) would hold: the folder `rel` and, breadth-first, every folder and file
 * below it by the browser's rules (no link, no scratch name, no skipped folder, the depth cap). Bounded before any byte
 * is sent: more than opts.maxFiles files or opts.maxBytes bytes in all is a refusal with the reason, never a zip cut
 * short. Names are relative to `folder`; each file carries its lstat, so the reader can check it opened that file.
 * Returns { ok: true, dir, dirs, files, bytes } or { ok: false, because }.
 */
function walkListedDir(folder, rel, where, opts) {
  const maxDepth = opts && Number.isInteger(opts.maxDepth) && opts.maxDepth >= 0 ? opts.maxDepth : LIST_MAX_DEPTH;
  const maxFiles = (opts && opts.maxFiles) || 2000;
  const maxBytes = (opts && opts.maxBytes) || 1024 * 1024 * 1024;
  const maxScan = (opts && opts.maxScan) || BROWSE_MAX_SCAN * 5;   // iteration 3: every name read counts, hidden ones too
  const got = resolveListedDir(folder, rel, where, { maxDepth });
  if (!got.ok) return got;
  const dirs = [];
  const files = [];
  let bytes = 0;
  let read = 0;
  const queue = [{ abs: got.real, rel: got.rel, depth: got.segs.length }];
  while (queue.length) {
    const { abs, rel: here, depth } = queue.shift();
    let dir;
    try { dir = fs.opendirSync(abs); } catch { return { ok: false, because: 'we could not read every folder in it, so there is nothing to download' }; }
    try {
      for (let ent = dir.readSync(); ent !== null; ent = dir.readSync()) {
        read += 1;
        if (read > maxScan) return { ok: false, tooBig: true, because: 'that folder holds too many names in all to download as one zip' };
        const e = browsedEntry(ent, abs, here, depth, maxDepth);
        if (!e) continue;
        if (e.kind === 'dir') {
          dirs.push(e.name);
          // Folders count too: a tree of empty folders is entries in the zip like any file.
          if (dirs.length > maxFiles) return { ok: false, tooBig: true, because: 'that folder holds more than ' + maxFiles + ' folders, which is too many to download as one zip' };
          queue.push({ abs: path.join(abs, path.basename(e.name)), rel: e.name, depth: depth + 1 });
          continue;
        }
        files.push({ name: e.name, size: e.size, st: e.st });
        bytes += e.size;
        if (files.length > maxFiles) return { ok: false, tooBig: true, because: 'that folder holds more than ' + maxFiles + ' files, which is too many to download as one zip' };
        if (bytes > maxBytes) {
          const said = maxBytes >= 1024 ** 3 ? Math.floor(maxBytes / 1024 ** 3) + ' GB' : Math.max(1, Math.floor(maxBytes / 1024 ** 2)) + ' MB';
          return { ok: false, tooBig: true, because: 'that folder holds more than ' + said + ', which is too much to download as one zip' };
        }
      }
    } catch (err) {
      if (err instanceof TypeError || err instanceof ReferenceError) throw err;
      return { ok: false, because: 'we could not read every folder in it, so there is nothing to download' };
    } finally {
      try { dir.closeSync(); } catch { /* already closed */ }
    }
  }
  dirs.sort();
  files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { ok: true, dir: got.rel, dirs, files, bytes };
}

/**
 * Open ONE file from a folder with the system opener, once it passes `resolveListedFile`.
 *
 * 🛑 THIS IS THE MOST DANGEROUS PRIMITIVE IN THIS MODULE: `open` will happily launch an
 * application or a script, which is why every name goes through resolveListedFile's gates first.
 */
function openFile(folder, name, where = 'this project') {
  const got = resolveListedFile(folder, name, where);
  if (!got.ok) return got;
  const { target, given } = got;
  /* The three gates (resolveListedFile) are platform-free; only the hand-off differs. Explorer
     opens a file with whatever Windows opens that kind of file with. It judges the
     file's TYPE on the resolved target and applies the drive-letter rule to the path
     the project record names (review round 2), so a mapped Z:\ project opens its
     documents the same way "Open in File Explorer" opens its folder. */
  if (revealOnWindows()) return win32explorer.openFile(target, { namedAs: path.join(String(folder), given) });
  /* #5881 (review 1): on a Linux board a file is never opened on the computer: the page downloads it instead (its file
     rows do, on every Linux board), and xdg-open would hand an agent-written .desktop file or script to whatever the
     desktop runs it with, a type Windows refuses (SAFETY 1). Refused after the gates, so a name the list would not show
     is still refused for that reason first. */
  if (revealOnLinux()) return { ok: false, because: 'on this computer Kosmos does not open files, so download it instead' };
  try {
    if (revealRunner) return revealRunner('/usr/bin/open', [target]);
    /* ⚠️ STDERR IS CAPTURED, NOT IGNORED (#1199), and that is the whole fix.
       `open` already distinguishes its failures -- an unknown file type comes
       back rc=1 with "No application knows how to open URL ..." in 0.02s --
       and `stdio: 'ignore'` threw that away one line before the catch needed
       it, so every cause arrived as the same sentence. Measured on this Mac.
       stdout stays ignored: `open` has nothing to say there, and reading it
       would only invite somebody to parse it. */
    execFileSync('/usr/bin/open', [target], { timeout: 5000, stdio: ['ignore', 'ignore', 'pipe'] });
    return { ok: true };
  } catch (err) {
    // Same rule as revealFolder: ours throws loud, theirs reports.
    if (err instanceof ReferenceError || err instanceof TypeError) throw err;
    return { ok: false, because: openFailureBecause(err, given) };
  }
}

/**
 * Which of `open`'s failures this was, in a sentence the person can act on.
 *
 * 🔑 THE ONE CAUSE A PERSON CAN DO SOMETHING ABOUT IS THE ONE WE NEVER SAID.
 * "That file did not open" is honest and useless: it reads as the file being
 * broken, when the ordinary case is that nothing on this computer opens that
 * kind of file at all. The document is fine and sitting in their project
 * folder, and saying so is the difference between a dead end and a next step.
 *
 * ⭐ AND THE ICON MAKES A PROMISE THE COMPUTER MAY NOT KEEP. The file glyphs are
 * OUR type-to-glyph map (the other half of #1199), not the system's, so a file
 * correctly marked as a PowerPoint is not evidence that anything here opens a
 * PowerPoint. Those two facts are consistent, and together they are what Josh
 * saw: a properly marked file that refused.
 *
 * ⚠️ THE TIMEOUT ARM DOES NOT CLAIM FAILURE, deliberately. `execFileSync` kills
 * the child at five seconds and throws, and the old catch reported that as the
 * file not opening -- but a cold application launch that is still going is not
 * a failure, and we genuinely do not know which it was. It says what we did
 * rather than asserting an outcome we cannot see.
 *
 * ⚠️ MATCHED ON `open`'S OWN WORDS, which is a string from another program and
 * therefore a thing that can change under us. That is why it FALLS BACK to the
 * original sentence rather than guessing: an unrecognised stderr gets today's
 * behaviour, so a future macOS rewording makes this no worse than before it
 * existed. It is not load-bearing for correctness, only for helpfulness.
 */
function openFailureBecause(err, given) {
  if (err && err.code === 'ETIMEDOUT') {
    return 'we stopped waiting for it after five seconds, so it may still be opening';
  }
  let said = '';
  try { said = String((err && err.stderr) || ''); } catch { said = ''; }
  if (said.includes('No application knows how to open')) {
    /* The extension as the person would say it, and only when there is one:
       "nothing opens .pptx files" is useful, "nothing opens files with no
       extension" is a sentence about our own parsing. */
    const dot = given.lastIndexOf('.');
    const ext = dot > 0 && dot < given.length - 1 ? given.slice(dot) : '';
    return ext
      ? `nothing on this computer opens ${ext} files yet, and the file itself is fine`
      : 'nothing on this computer opens that kind of file yet, and the file itself is fine';
  }
  return 'that file did not open';
}

function projectsRoot() {
  return process.env.AGENT_WORKFORCE_PROJECTS
    || path.join(os.homedir(), 'Kosmos', 'Projects');
}

/**
 * The FOLDER name for a project called this, or a refusal.
 *
 * ⚠️ REFUSES rather than sanitises, for everything that could point the write
 * somewhere else. `create.js` refuses agent names on the same principle and for
 * the same reason: this string becomes a path, and a name that is quietly
 * changed into a different path is a folder somebody cannot find, or worse, one
 * they did not mean to write in. `..` is the case that matters and it is
 * refused outright — stripping it would silently make a DIFFERENT folder.
 *
 * ⚠️ SEPARATORS ARE THE ONE EXCEPTION, and they are replaced rather than
 * refused, because "Q3/Q4 planning" is a name a person really types and
 * refusing it teaches them the product is fussy about punctuation. The
 * replacement is not silent: the add screen shows the exact path before
 * anything is made, so what lands on disk is on screen first.
 */
/**
 * The one fold. Validation and production both call THIS, because deriving
 * the separator fold twice was the two-derivations habit this file keeps
 * warning about, one function apart (round 16: removing the fold from the
 * validator failed nothing, because the producer had its own copy).
 */
function foldSeparators(raw) {
  // ⚠️ `:` folds with the slashes (round 21, measured on this machine):
  // macOS stores a colon in the POSIX name but Finder RENDERS it as `/`, so
  // `Q3:Q4 planning` previews here as one name and appears in Finder as
  // `Q3/Q4 planning` -- and the path shown is meant to be the path they
  // find. The reverse mapping is the same legacy HFS rule that makes `/`
  // unusable, so all three fold to the same `-`.
  return raw.split('/').join('-').split('\\').join('-').split(':').join('-').trim();
}

function folderNameProblem(name) {
  const raw = oneLine(name);
  if (!raw) return 'give this project a name';
  // ⚠️ CHECKED BEFORE THE FOLD, NOT AFTER, and the difference is a real hole a
  // test found. Folding first turns `/` into `-`, which is not empty — so a
  // project named `/` sailed past the emptiness check and got a folder called
  // `-`. Harmless as an escape (it stays inside the root) and nonsense as a
  // folder somebody has to find later. Ask whether there is a NAME in there
  // before asking what it folds to.
  if (!raw.split('/').join('').split('\\').join('').split(':').join('').trim()) {
    return 'that name is only slashes or colons, so there is no folder name in it';
  }
  const folded = foldSeparators(raw);
  if (!folded) return 'that name is only slashes or colons, so there is no folder name in it';
  // `.` and `..` ARE the current and parent directory; a leading dot is a
  // hidden folder the person would never see again in Finder.
  if (folded === '.' || folded === '..') return 'that name means a folder that already has a meaning on this computer';
  // kosmos#9070: words true on every platform (a dot-folder is hidden on a Mac and on Linux, not on Windows).
  if (folded.startsWith('.')) return 'a name starting with a dot can make a hidden folder, so pick another';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(folded)) return 'that name has characters we cannot make a folder out of';
  if (folded.length > 60) return 'that name is too long to make a folder out of; keep it to 60 characters';
  return null;
}

function folderNameFor(name) {
  const problem = folderNameProblem(name);
  if (problem) throw new Error(problem);
  return foldSeparators(oneLine(name));
}

/** The exact path a project of this name would get, so a screen can show it. */
function folderPathFor(name) {
  return path.join(projectsRoot(), folderNameFor(name));
}

/**
 * The path a screen may SHOW for this name: folderPathFor, with the same
 * one-segment case correction makeFolder will apply when the button is
 * pressed. Read-only (trueChildName lists the parent and stats the child; nothing is made).
 *
 * ⚠️ Without this, the preview and the act can disagree in case: on macOS's
 * case-insensitive volume, typing `lease` beside an existing `Lease` shows
 * "Kosmos will make this at …/lease" and then ADOPTS `…/Lease` -- a sentence
 * about where a folder will be that the act does not match, on the screen
 * whose whole job is saying the path before anything is made.
 */
function folderPathPreview(name) {
  const dest = folderPathFor(name);
  const corrected = path.join(path.dirname(dest), trueChildName(path.dirname(dest), path.basename(dest)));
  // ⚠️ WHETHER IT ALREADY EXISTS travels with the path, because "make" and
  // "adopt" are different acts and the screen was claiming the first while
  // makeFolder performed the second (round 17): a person typing `lease`
  // beside their existing Lease folder was told Kosmos WILL MAKE a folder,
  // and pressing Add adopted the folder and its contents. Same statSync
  // shape makeFolder itself uses; a stat we cannot take reads as
  // not-existing, which errs toward the weaker claim.
  // ⚠️ THREE arms, because makeFolder has three (round 23): a FILE at the
  // derived path is neither make nor adopt -- makeFolder will refuse it --
  // and folding it into exists:false had the preview promising "will make
  // this at X" about an act the engine had already decided not to perform.
  // `blocked` carries makeFolder's own refusal sentence so the preview and
  // the button speak identically.
  let there = null;
  try { there = fs.statSync(corrected); } catch { there = null; }
  const exists = !!(there && there.isDirectory());
  const blocked = (there && !there.isDirectory())
    ? 'there is already a file with that name where this project’s folder would go'
    : null;
  return { path: corrected, exists, blocked };
}

/**
 * Make it, or adopt it if it is already there.
 *
 * ⚠️ AN EXISTING FOLDER IS ADOPTED, NOT REPLACED, and nothing in it is touched.
 * Same rule as everywhere else here: this product does not delete anybody's
 * work. A person who made `~/Kosmos/Projects/Henderson lease` themselves gets
 * the folder they made. A FILE by that name is refused, because there is
 * nothing sensible to do with it and overwriting it is not on the list.
 */
function makeFolder(name) {
  const dest = folderPathFor(name);
  let there = null;
  try { there = fs.statSync(dest); } catch { there = null; }
  if (there && !there.isDirectory()) {
    throw new Error('there is already a file with that name where this project’s folder would go');
  }
  if (!there) {
    try {
      fs.mkdirSync(dest, { recursive: true });
    } catch (err) {
      // ⚠️ The errno and its absolute path stay OFF the screen (round 24):
      // this sentence goes to the person verbatim, and the branch's own
      // rule two files over (appendMessage's sentence, with a test pinning
      // /EISDIR|\/var\/folders/ absent) is that a raw err.message is a
      // machine's sentence in a person's mouth. The one useful word is
      // whether it is a permissions wall, said in ours.
      const denied = err && (err.code === 'EACCES' || err.code === 'EPERM');
      throw new Error(denied
        ? 'we could not make a folder for this project: this computer would not let us write there'
        : 'we could not make a folder for this project');
    }
  }
  /**
   * ⚠️ THE SPELLING THE FILESYSTEM USES — FOR THE ONE SEGMENT WE DERIVED, and
   * not a single character more.
   *
   * On macOS's case-insensitive volume, a project called `lease` next to an
   * existing folder called `Lease` ADOPTS that folder — `statSync` finds it,
   * because they are the same directory — and returning `dest` would store
   * `…/lease`, naming a folder Finder will never show them.
   *
   * ⚠️ AND IT IS DELIBERATELY NOT `resolveReal(dest)`, which was the first
   * version of this line and was wrong in a way the tests caught immediately:
   * a full resolve also follows SYMLINKS, so on this machine it rewrote
   * `/var/folders/…` to `/private/var/folders/…`. `folderState`'s own docstring
   * settles that question — showing the stored path is defensible because it is
   * the path the person picked, and swapping to the resolved one "is a product
   * decision about what a project IS, not a passing correction". Fixing a case
   * bug is not licence to make that decision quietly.
   *
   * So: the parent is left exactly as it was (it comes from the person's home
   * directory, which they recognise), and only the last segment — the part
   * derived from their typed name — is corrected against the parent's own
   * listing, the same listing `create.test.js` uses for the identical volume
   * lesson, plus a stat. It takes an exact entry first and adopts another spelling only
   * when the typed name opens it, so on a case-sensitive volume a typed `lease`
   * beside `Lease` stays `lease`, in the preview as here (#5424).
   */
  return path.join(path.dirname(dest), trueChildName(path.dirname(dest), path.basename(dest)));
}

/**
 * How this directory really spells a child of this name.
 *
 * Answers the asked-for name unchanged when the listing cannot be read, when the
 * listing holds that exact name, when the name does not open anything (#5424: on a
 * case-sensitive disk `lease` is not `Lease`), or when the listing does not hold
 * exactly one case-insensitive match: an ambiguous answer is not one to act on, and
 * inventing a spelling is worse than keeping theirs.
 */
function trueChildName(parent, name) {
  let entries;
  try { entries = fs.readdirSync(parent); } catch { return name; }
  // #5424: another spelling is adopted only when this name really opens it (a case-insensitive disk). On a
  // case-sensitive one `Lease` is not `lease`: makeFolder makes `lease` beside it, so the preview must name
  // `lease` too. The exact-entry return is a shortcut that saves the stat; the filter below would keep it too.
  if (entries.includes(name)) return name;
  try { fs.statSync(path.join(parent, name)); } catch { return name; }
  const wanted = name.toLowerCase();
  const matches = entries.filter((entry) => entry.toLowerCase() === wanted);
  return matches.length === 1 ? matches[0] : name;
}

/**
 * @param {string} [folder] the folder to point at. LEFT OUT on the default
 *   path, which makes `~/Kosmos/Projects/<name>` instead — see the block above
 *   `projectsRoot`. Supplying one is the "use a folder you already have" route,
 *   which is still fully supported and is the only way to reach work that lives
 *   somewhere else.
 */
/* #7229: on Windows a project folder is a drive path (C:\work, also written \\?\C:\work) or a share (\\host\share, in
   any of its spellings). A folder in another namespace (\\.\pipe\x, \\?\GLOBALROOT\..., a volume named with no drive
   letter) cannot be placed beside other projects, so while such a project exists #7221's attach refuses other agents'
   files rather than guess. It is refused at create, before the folder is resolved. An allow-list: any spelling not read
   as a drive or a share is refused. */
const WINDOWS_FOLDER_REFUSED = 'on Windows a project folder needs to be on a drive (like C:\\work) or a network share (like \\\\server\\share)';
function windowsProjectFolderOk(folder, platform = process.platform) {
  if (platform !== 'win32') return true;
  // \work or /work: rooted with no drive letter, which Windows reads on the current drive (review 1).
  if (/^[\\/](?![\\/])/.test(String(folder))) return true;
  return winpath.driveOf(folder) !== null || winpath.shareOf(folder) !== null;
}

function create({ name, folder, agents, roster, description, made, parent, done, seedDoneOnly, testOnly, fromTeam } = {}) {
  // kosmos#8236 review 5: a test project can be one from the start, so the notes that ask its agents about the goal are
  // never posted. Refused before any folder is made, as every body refusal is.
  if (testOnly !== undefined && typeof testOnly !== 'boolean') throw new Error('testOnly must be true or false');
  const teamKey = require('./teamseed').cleanFromTeam(fromTeam);   // kosmos#11188: refused before any folder is made, as above
  const asked = String(folder == null ? '' : folder).trim();
  // ⚠️ On the default path the FOLDER-NAME refusal comes first, because it
  // is the sentence the person has been reading: the preview line under the
  // name box speaks folderNameProblem's words, and a name over both caps
  // used to meet cleanName's DIFFERENT sentence at the button after the
  // preview had said the 60-character one all along (round 16). One name,
  // one sentence, whichever screen it appears on.
  if (!asked) {
    const problem = folderNameProblem(name);
    if (problem) throw new Error(problem);
  }
  const title = cleanName(name);
  // ⚠️ BEFORE makeFolder, with every other refusal. This was the one
  // validation firing after the mkdir, so a type-refused description left
  // an empty folder no record pointed at -- and unlike the accepted
  // I/O-failure case below, nothing adopts it: a caller refused for a bad
  // body does not retry with the same bad body.
  const desc = cleanDescription(description);
  // #4583: what done looks like, asked on the create form and skippable. Same rules as the description.
  const doneText = cleanDone(done);
  // #2458: parent is a BODY refusal, so like name and description it validates
  // BEFORE makeFolder (the principle just above), not after. A folderless caller
  // -- create({ name, parent }) with no folder -- whose parent is bad would
  // otherwise throw only AFTER makeFolder created the directory, leaving the empty
  // folder the 1586 hoist exists to prevent. cleanParent needs the child id, so
  // `all` and idFor are computed here and the duplicate check below reuses `all`
  // (nothing writes between). ONE cleanParent for create and edit, so the rules
  // cannot drift. The CYCLE arm cannot fire at create (a brand-new id is
  // referenced by nothing); type and parent-must-exist are the live checks. (The
  // self-parent arm CAN fire in one edge case: idFor derives the id from the
  // title, so creating "Alpha" with parent "alpha" -- a not-yet-existing project
  // named as its own parent -- trips parentId === childId and refuses as
  // self-parent, still a correct refusal with no row; only the message differs.)
  // Blank/absent/null = ungrouped, exactly as before.
  const all = readAll();
  const id = idFor(title, new Set(all.map((p) => p.id)));
  const parentAt = cleanParent(parent, id);
  // ⚠️ Made BEFORE the duplicate check below rather than after, so a second
  // project of the same name meets "that folder is already the project X"
  // rather than a fresh empty directory nobody asked for. `makeFolder` adopts
  // an existing folder, so the retry is idempotent either way. The cost of
  // this ordering is accepted, not overlooked: if readAll/writeAll throws
  // after the mkdir, an empty folder is left with no project pointing at it.
  // That folder is exactly what the person's retry will adopt, so it is a
  // parked spot, not a leak.
  const given = asked || makeFolder(title);
  if (!path.isAbsolute(given)) throw new Error('that needs to be the full path to a folder');
  if (!windowsProjectFolderOk(given)) throw new Error(WINDOWS_FOLDER_REFUSED);

  // ⚠️ Checked at creation AND on every read, and neither one is redundant.
  // This one stops a typo becoming a project pointing at nothing; the read-time
  // one catches the folder that is deleted next week. Only checking here would
  // leave a project asserting a folder that stopped existing the moment after.
  const state = folderState(given);
  if (state.state === FOLDER.MISSING) throw new Error('there is no folder at that path');
  if (state.state === FOLDER.NOT_A_FOLDER) throw new Error('that is a file, not a folder');
  if (state.state === FOLDER.UNREADABLE) throw new Error('we cannot read that folder');

  // A real project is never in a temp directory (#525). Refuse it at
  // registration so a fixture or sandbox that writes under os.tmpdir() can
  // never become a live project row. Checked on the RESOLVED path, so a
  // symlink into temp is caught; skipped when the store is itself temp (a
  // test/sandbox), which is where temp project folders are legitimate.
  if (tmpFolderRefused(state.real || given, store.ROOT)) {
    throw new Error('that folder is inside a temporary folder, which the system clears; point Kosmos at a folder you keep your work in');
  }

  // `all` was read above (for idFor + the parent check); reuse it -- nothing has
  // written to the store since, and one read keeps the duplicate check and the id
  // derivation looking at the same snapshot.
  const already = all.find((p) => folderState(p.folder).real === state.real);
  if (already) {
    // The code is for a caller that can pick another name (the Team step, #4557); the sentence is the person's.
    const taken = new Error(`that folder is already the project "${already.name}"`);
    taken.code = 'FOLDER_TAKEN';
    throw taken;
  }

  // ⚠️ Coerced, not trusted. A caller handing `agents` a string or an object
  // put a raw TypeError through the route's catch and out to the person as
  // their error message.
  const members = [...new Set((Array.isArray(agents) ? agents : []).map(String).map((a) => a.trim()).filter(Boolean))];
  const now = new Date().toISOString();
  const project = {
    id,
    name: title,
    description: desc,
    folder: given,
    agents: members,
    everSeen: Object.fromEntries(members.map((a) => [
      a, Array.isArray(roster) ? roster.some((c) => c && c.sessionName === a) : null,
    ])),
    told: {},
    ...(testOnly === true ? { testOnly: true } : {}),   // kosmos#8236: absent = not a test project
    ...(teamKey ? { fromTeam: teamKey } : {}),   // kosmos#11188: absent = not made from a marketplace team
    /* #1994: the project this one is grouped under, or null. DISPLAY ONLY --
       the board groups by it; nothing inherits settings, agents, or access
       through it. #2458: settable AT CREATION via create({ parent }) as well as
       later via edit({ parent }); both go through cleanParent (self-parent and
       cycle refusals). A project with no parent given starts ungrouped. */
    parent: parentAt,
    /* Who asked for this project (#327): 'screen' is the operator's own page
       (the route derives it, never the request body), 'process' is anything
       else on this machine, with the pane's agent name when one was offered
       and resolved. Advisory by design: an agent runs as the operator and
       could edit this file directly, so the record is for TELLING things
       apart on the board, not for authorization. */
    made: made && typeof made === 'object'
      ? { via: made.via === 'screen' ? 'screen' : made.via === 'kosmos' ? 'kosmos' : 'process', by: typeof made.by === 'string' && made.by ? made.by : null, at: now }
      : null,
    createdAt: now,
    updatedAt: now,
  };
  writeAll([...all, project]);
  // #2706: staffing a project used to scaffold NOTHING for the agents put on it -
  // no brief, no goal, no definition of done - so they landed in an empty folder
  // with nothing to read and defaulted to talking (the "wall of questions" episode
  // Josh saw). Drop a short brief stub in the folder so the operator and every agent
  // share one source of truth instead of a chat message that scrolls away. AFTER the
  // record is written and best-effort (never clobbering an existing brief, never
  // failing creation), for the same reason markWelcomeSeeded is best-effort: the
  // project EXISTS from writeAll above, and a folder we could not write a stub into
  // (read-only, or one that already holds the person's own brief) is not a reason to
  // report "we could not create that project".
  /* #4583 round 9: only a done a PERSON typed is filled into a brief that already exists. Kosmos's own done (the
     welcome home's, seedDoneOnly) goes into a new stub only, never into an adopted folder's brief the person wrote. */
  if (!seedBriefStub(given, { name: title, description: desc, done: doneText }) && doneText && seedDoneOnly !== true) fillDone(given, doneText);
  return project;
}

/* #2706: the brief stub written into a project's folder on creation. Two fields,
   Goal and Done-looks-like, because that is the smallest shape that turns "an empty
   folder" into "a thing to read". The Goal is seeded from the description the person
   typed on the create form when there is one (so what they already said persists into
   the folder rather than scrolling away in chat); both fields otherwise carry a prompt
   the person edits. Markdown, because the rooms and dialogs already render it and a
   person editing it by hand reads it the same way.
   ⚠️ CALLERS PASS ALREADY-CLEANED name/description; this does NOT neutralise them. The one
   caller, `create`, hands `title` (cleanName) and `desc` (cleanDescription), both of which
   have been through `oneLine`/`neutralise`, so a stray newline or marker cannot break the
   headings. The function is exported for tests; a future direct caller must clean its inputs
   the same way rather than pass raw user text. */
const BRIEF_STUB_FILENAME = 'BRIEF.md';
/* #2707: the Goal placeholder is a NAMED constant, not a loose literal, because two
   places now depend on the exact string: briefStubContent WRITES it when no description
   was given, and briefIsPending DETECTS it to tell an unfilled stub from a real brief.
   A second copy would drift the first time the wording changed and silently break the
   pending detection. */
const BRIEF_GOAL_PLACEHOLDER = '_What is this project for? Replace this line._';
/* #4583: the Done placeholder, named for the same reason as the Goal's: doneIsPending detects it. It says
   "Not set yet" in bold, so a person or an agent reading BRIEF.md sees at once that done is not decided.
   BRIEF_DONE_PLACEHOLDERS also holds the wording written before #4583, so briefs made before it are
   still read as not set. */
const BRIEF_DONE_PLACEHOLDER = '**Not set yet.** _How will everyone know this is finished? Replace this line._';
const BRIEF_DONE_PLACEHOLDERS = Object.freeze([BRIEF_DONE_PLACEHOLDER, '_How will everyone know this is finished? Replace this line._']);
/* #4583 review round 5: a done typed as "# of signups hits 500" or "---" would be written as a heading or a rule,
   ending the Done section at its own first line, so every reader said done was not set. Its first character is
   escaped (Markdown's backslash) and brief.js strips that one escape when reading. */
function doneMarkdown(done) {
  const t = String(done);
  // Round 6: a done that itself starts with a backslash is escaped too, so reading strips exactly the one added.
  return /^(?:#|\\|([-*_])(?:\s*\1){2,}\s*$)/.test(t) ? '\\' + t : t;
}
/* A Done heading of the person's own shape: any level, "Done..." or "What done...". fillDone leaves such a brief alone. */
const OWN_DONE_HEADING = /^[ \t]*#{1,6}[ \t]+(?:what[ \t]+)?done\b/im;
/* Rounds 6 and 7: true only when BRIEF.md is readable and holds a Done section of the person's own that fillDone will
   not change: a `## Done...` section that already has words, or a Done heading of another shape. Exactly the cases
   fillDone declines for that reason, so the create route's note never gives a false one and never misses one. */
function doneHeadingIsOwn(folder) {
  try {
    if (!folder || !path.isAbsolute(folder)) return false;
    const { text } = readBriefSafely(folder);
    if (typeof text !== 'string') return false;
    const brief = require('./brief');
    return brief.doneSectionRange(text) ? brief.doneSetFrom(text) === true : OWN_DONE_HEADING.test(text);
  } catch { return false; }
}
/* Whether BRIEF.md in folder holds this typed done (as fillDone or the stub writes it). */
function doneWrittenIn(folder, done) {
  try {
    if (!folder || !path.isAbsolute(folder) || typeof done !== 'string' || !done) return false;
    const { text } = readBriefSafely(folder);
    if (typeof text !== 'string') return false;
    // Round 8: inside the Done section only (when there is one), so a Goal line with the same words cannot vouch for
    // a done that was never written.
    const lines = text.split(/\r?\n/);
    const range = require('./brief').doneSectionRange(text);
    // Round 9: with no `## Done` section, only under the person's own Done heading when there is one.
    let scope = lines;
    if (range) scope = lines.slice(range.from, range.to);
    else {
      const own = lines.findIndex((l) => OWN_DONE_HEADING.test(l));
      if (own !== -1) {
        let to = own + 1;
        while (to < lines.length && !/^[ \t]*#{1,6}[ \t]/.test(lines[to])) to += 1;
        scope = lines.slice(own + 1, to);
      }
    }
    return scope.some((l) => l.trim() === doneMarkdown(done));
  } catch { return false; }
}
/* #4583 review round 5: the note when a done typed at creation could not go into BRIEF.md because the person's brief
   already has a Done section of its own shape. Their words are quoted as data, never as an instruction. */
function doneNotWrittenNote(done, own = true) {
  const typed = 'The person typed what done looks like when creating this project: "' + String(done).replace(/"/g, "'") + '". ';
  // Round 8: the reason is the true one. Their own Done section is theirs to choose over; anything else (no brief, one
  // Kosmos will not read, or could not write) just needs the typed words put where everyone reads them.
  return own
    ? typed + 'BRIEF.md already has a Done section of its own, so Kosmos did not change it. ONE of you (the Project '
      + 'Manager, if there is one) ask the person, here, which one stands, and write that into BRIEF.md. One question, '
      + 'not several.'
    : typed + 'Kosmos could not write it into BRIEF.md in the project folder. ONE of you (the Project Manager, if there '
      + 'is one) write it into the "Done looks like" section there. Nobody needs to ask the person for it again.';
}

function briefStubContent({ name, description, done } = {}) {
  const goal = (typeof description === 'string' && description.trim())
    ? description.trim()
    : BRIEF_GOAL_PLACEHOLDER;
  const doneLine = (typeof done === 'string' && done.trim()) ? doneMarkdown(done.trim()) : BRIEF_DONE_PLACEHOLDER;
  return `# ${String(name || 'This project')}\n\n`
    + `## Goal\n\n${goal}\n\n`
    + '## Done looks like\n\n'
    + doneLine + '\n\n'
    + '---\n\n'
    + 'Kosmos added this brief when the project was created, so everyone on it shares '
    + 'one source of truth instead of a chat message that scrolls away. Edit it freely.\n';
}

/* Write the brief stub IF the folder does not already hold one. NO-CLOBBER is the
   load-bearing rule: Kosmos ADOPTS existing folders (`makeFolder` adopts, and a person
   can point a project at a folder that already has their real BRIEF.md), so overwriting
   would destroy the person's own words - the opposite of the shared-source-of-truth this
   card exists to give them. Best-effort: any failure (read-only folder, a race that
   created the file between the check and the write) is swallowed, exactly like
   markWelcomeSeeded, because the project already exists and a missing stub is a smaller
   harm than a failed creation. Returns true only when it actually wrote one (for tests
   and callers that want to know), false otherwise. */
function seedBriefStub(folder, { name, description, done } = {}) {
  try {
    if (!folder || !path.isAbsolute(folder)) return false;
    const dest = path.join(folder, BRIEF_STUB_FILENAME);
    // `wx` writes only when the file does not exist and fails (EEXIST) otherwise, so the
    // existence check and the write are one atomic step - a separate existsSync + write
    // has a window where a concurrent creator lands between them, and this closes it.
    fs.writeFileSync(dest, briefStubContent({ name, description, done }), { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch { return false; }
}

/* kosmos#10405: a workflow team's setup answers, written into its project's folder (teamseed.specs gives the file
   name and text). The SAME no-clobber rule as the brief stub: written only when the file is not there, in one atomic
   step, because the page asks for the specs again on every retry, and by then the lead or the person may have edited
   it. Never logged (answers can hold business facts). Returns true only when it wrote the file. */
function seedSetupAnswers(projectId, file, text) {
  try {
    if (typeof projectId !== 'string' || !projectId || typeof file !== 'string' || !/^[a-z0-9-]+\.md$/.test(file) || typeof text !== 'string') return false;
    const record = (readAll() || []).find((x) => x && x.id === projectId);
    if (!record) return false;
    const st = folderState(record.folder);
    if (st.state !== FOLDER.READABLE || !st.real) return false;
    fs.writeFileSync(path.join(st.real, file), text, { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch { return false; }
}

/** kosmos#10405: the text of a file already in the project's folder, or null when it is not there or cannot be read
 *  (a link is never followed). Only a regular file is read, and only up to 64 KiB, which an answers file never nears. */
function projectFileText(projectId, file) {
  try {
    if (typeof projectId !== 'string' || !projectId || typeof file !== 'string' || !/^[a-z0-9-]+\.md$/.test(file)) return null;
    const record = (readAll() || []).find((x) => x && x.id === projectId);
    if (!record) return null;
    const st = folderState(record.folder);
    if (st.state !== FOLDER.READABLE || !st.real) return null;
    const p = path.join(st.real, file);
    const ls = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!ls || !ls.isFile() || ls.size > 65536) return null;
    return fs.readFileSync(p, 'utf8');
  } catch { return null; }
}

/* #2707: is this project still waiting on its brief? A project is "brief pending" when
   its folder has NO brief at all, OR it has the #2706 stub but the Goal was never filled
   in (the Goal still reads the placeholder). A project the person gave a description to at
   creation is NOT pending - its Goal was seeded from that description - which is exactly
   right: if the operator already said what it is for, the agents have a goal and there is
   nothing to ask about.
   ⚠️ FAIL-SAFE toward NOT pending. "Pending" means one specific thing: there is genuinely NO
   brief (ENOENT). Every OTHER read error - EACCES (a brief we are not allowed to read), EISDIR
   (something other than a file at that path) - means a brief may well be there and simply
   cannot be read, so we return NOT pending. The only thing this gates is a one-time "brief
   pending" room note (#2707); a false negative just skips that note, whereas a false positive
   would post "your brief is not filled in" over a brief that is actually fine. Skipping a
   helpful note is a smaller harm than contradicting a real brief. */
function briefIsPending(folder) {
  try {
    if (!folder || !path.isAbsolute(folder)) return false;
    const brief = path.join(folder, BRIEF_STUB_FILENAME);
    let text;
    try { text = fs.readFileSync(brief, 'utf8'); }
    // ONLY a genuinely absent brief (ENOENT) is pending. Any other read error means a brief
    // might be there but unreadable, so fail toward NOT pending and never contradict it.
    catch (err) { return !!(err && err.code === 'ENOENT'); }
    return text.includes(BRIEF_GOAL_PLACEHOLDER);   // stub present but Goal never filled in
  } catch { return false; }
}

/* #4583 review round 1: done typed on the form, for a folder that ALREADY had a BRIEF.md (so no stub was written).
   Kosmos's own placeholder is replaced with it; a brief with no "Done looks like" section gets one at the end; a
   brief whose Done section the person already wrote is left alone (their words win). Best-effort, like the stub. */
function fillDone(folder, doneText) {
  try {
    if (!folder || !path.isAbsolute(folder)) return false;
    const file = path.join(folder, BRIEF_STUB_FILENAME);
    const { text } = readBriefSafely(folder);
    if (text === null) return false;
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const hit = placeholderLine(text);
    let next = null;
    const brief = require('./brief');   // not at the top: brief.js requires this file
    /* #4583 review: the one rule first. A Done section that already holds words is the person's, whatever else is in
       the file (a placeholder left beside them included): never merged into, never followed by a second. */
    const range = brief.doneSectionRange(text);
    if (range && brief.doneSetFrom(text) !== false) return false;
    const md = doneMarkdown(doneText);
    const lines = text.split(/\r?\n/);
    const seps = text.match(/\r?\n/g) || [];
    const join = () => lines.map((l, k) => l + (k < seps.length ? seps[k] : '')).join('');
    if (range) {
      // An unset Done section: its own placeholder line is replaced, never one under another heading.
      const k = lines.findIndex((l, n) => n >= range.from && n < range.to && l.trim() === hit);
      // A function replacement: the person's words are data, so "$&" or "$'" in them is never a replacement pattern.
      if (hit && k !== -1) { lines[k] = lines[k].replace(hit, () => md); next = join(); }
      else {
        // Round 5: what is left of a seeded placeholder (the bold words alone, or one re-wrapped over two lines) goes,
        // so the printed done is only the person's words. Then the done goes under the heading (a blank line kept
        // before a line that follows directly, e.g. a rule).
        for (let n = range.to - 1; n >= range.from; n -= 1) {
          if (/\*\*Not set yet\.\*\*|Replace this line\.?_/.test(lines[n])) { lines.splice(n, 1); seps.splice(n, 1); }
        }
        const follows = range.heading + 1 < lines.length && lines[range.heading + 1].trim() !== '';
        lines[range.heading] += eol + eol + md + (follows ? eol : '');
        next = join();
      }
    }
    // No Done section: a placeholder left under a heading the person retitled is Kosmos's own line, so it is replaced.
    else if (hit) next = text.split(/(\r?\n)/).map((part) => (part.trim() === hit ? part.replace(hit, () => md) : part)).join('');
    /* Round 5: a Done heading of the person's own shape (any level, "Done..." or "What done...") is theirs, whether
       empty or not: left alone, never followed by a second section. The create route then asks, in the room, which
       done stands (doneNotWrittenNote), so the typed words are not lost. */
    else if (OWN_DONE_HEADING.test(text)) return false;
    else next = text.trimEnd() + eol + eol + '## Done looks like' + eol + eol + md + eol;
    if (next === null) return false;
    fs.writeFileSync(file, next, 'utf8');
    return true;
  } catch { return false; }
}

/* #4583: is this project's "Done looks like" still unset? True when the brief is absent (as briefIsPending)
   or still holds a Done placeholder; false for a brief the person wrote themselves (no placeholder), and
   false when the brief cannot be read, for briefIsPending's reason: never contradict a real brief. */
function doneIsPending(folder) {
  try {
    if (!folder || !path.isAbsolute(folder)) return false;
    const got = readBriefSafely(folder);
    if (got.missing) return true;
    if (got.text === null) return false;
    return require('./brief').doneSetFrom(got.text) === false;   // the one rule (brief.js; required here, not at the top: brief.js requires this file)
  } catch { return false; }
}

/* Review round 2: BRIEF.md is read on every project read and written by fillDone, so it must be a REGULAR file (a
   symlink out of the folder, a FIFO that blocks the synchronous read) of a sane size. {missing} when there is none,
   {text: null} when it is there but not one Kosmos will read. */
function readBriefSafely(folder) {
  const BRIEF_MAX_BYTES = require('./brief').MAX_BYTES;   // kosmos#8663 (required here: brief.js requires this file)
  const file = path.join(folder, BRIEF_STUB_FILENAME);
  let st;
  try { st = fs.lstatSync(file); } catch (err) { return (err && err.code === 'ENOENT') ? { missing: true, text: null } : { text: null }; }
  if (!st.isFile() || st.size > BRIEF_MAX_BYTES) return { text: null };
  try { return { text: fs.readFileSync(file, 'utf8') }; } catch { return { text: null }; }
}

/* Review round 2: a placeholder counts only as a WHOLE line (how the stub writes it), so a brief that quotes it inside
   other text is neither read as unset nor has its quote replaced. Returns the matching placeholder, or null. */
function placeholderLine(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim());
  return BRIEF_DONE_PLACEHOLDERS.find((ph) => lines.includes(ph)) || null;
}

/* #4583: the room note when a project is staffed with its goal written but "Done looks like" not set. The
   same shape as BRIEF_PENDING_NOTE (#2707): one of you asks, the Project Manager if there is one, and the
   answer goes into BRIEF.md so the task queue has something to aim at. Agents only, like that note. */
const DONE_PENDING_NOTE = 'This project\'s brief has a goal but does not say what done looks like yet. '
  + 'Before anyone starts: if this project has a Project Manager, that agent asks the person, here, how everyone '
  + 'will know it is finished; otherwise ONE of you asks (read this room first). Write the answer into the '
  + '"Done looks like" section of BRIEF.md in the project folder, then plan the tasks toward it. One question to '
  + 'the operator, not several.';

/* #2707: the single shared "brief pending" note posted into a brief-less project's room,
   so seven agents staffed at once do not each ask the same "what is the goal?" question and
   buzz the operator seven times (the Mortals dogfood finding). It names the coordination the
   card asks for - read the room first, one asks, the rest hold - and points at BRIEF.md so
   the answer lands in the shared brief (#2706) rather than scrolling away in chat. Kosmos's
   own voice, posted via messages.roomNote, which the shape validator restricts to the
   product; agents cannot forge it. */
/* Written with audience NOTE_AUDIENCE_AGENTS, so the room's JSON view (the person's) leaves it
   out and `kosmos room` keeps it. Rewording it is safe: notes written before notes carried an
   audience are matched by BRIEF_PENDING_NOTES_BEFORE_AUDIENCE below, which is frozen. */
const BRIEF_PENDING_NOTE = 'This project has no brief yet, so its goal is not written down. '
  + 'So you do not all ask the same thing at once: read this room first. If nobody has asked yet, '
  + 'ONE of you ask here what the goal is; once you hear it, write it into BRIEF.md in the project '
  + 'folder so everyone shares it. Everyone else: hold, and start once the brief is set. One '
  + 'question to the operator, not seven.';
/* #4583: the same note when done is not set EITHER, so the one question covers both. Review round 3: the goal-only
   note above stays as it was for a project whose done was typed on the form, so its agents never ask for a done the
   person already gave. */
const BRIEF_AND_DONE_PENDING_NOTE = 'This project has no brief yet, so its goal is not written down. '
  + 'So you do not all ask the same thing at once: read this room first. If nobody has asked yet, '
  + 'ONE of you (the Project Manager, if this project has one) ask here what the goal is and what done '
  + 'looks like; once you hear them, write both into BRIEF.md in the project folder so everyone shares '
  + 'them. Everyone else: hold, and start once the brief is set. One question to the operator, not seven.';
/* The exact text of the note as it was written before notes carried an audience (#2707 until
   brief-note-agents). Those rows are untagged, so the room route recognises them by this text.
   FROZEN: never edit to follow BRIEF_PENDING_NOTE; add a new entry only if a new untagged
   wording is ever found in the wild. */
const BRIEF_PENDING_NOTES_BEFORE_AUDIENCE = Object.freeze([
  'This project has no brief yet, so its goal is not written down. '
  + 'So you do not all ask the same thing at once: read this room first. If nobody has asked yet, '
  + 'ONE of you ask here what the goal is; once you hear it, write it into BRIEF.md in the project '
  + 'folder so everyone shares it. Everyone else: hold, and start once the brief is set. One '
  + 'question to the operator, not seven.',
]);

/* #2279: the "Getting started" welcome home, seeded once EVER per store.
 *
 * 🔑 CENTRALISED so the THREE seed sites -- first-agent create, first-agent
 * connect, and first-run completion -- share ONE definition of the shape and
 * the gate. The shape used to be written inline in two places (create and
 * connect); adding a third copy at first-run is exactly the "two copies of one
 * fact" drift kosmos#253 exists to stop, so all three now call in here.
 *
 * ⚠️ THE REASON THIS CARD EXISTED AT ALL (#2279, Josh's 0.6.36 fresh install):
 * the seed only ever fired on the create/connect path -- i.e. when the first
 * agent was made THROUGH Kosmos. A person who arrives on a fresh install with
 * an existing fleet (the agents are already on the board, adopted from tmux, so
 * nothing is created through Kosmos) never triggered it, and landed on an empty
 * first impression. Every external tester is that person. First-run completion
 * now seeds it too, so the welcome project is there regardless of the agent
 * path -- composing with the two agent-path seeds through the shared flag below
 * so nobody ever gets two. */
const WELCOME_NAME = 'Getting started';
const WELCOME_DESCRIPTION = 'Kosmos made this so your first agent has somewhere to work with you. '
  + 'Post below and everyone on it answers here.';
const WELCOME_DONE = 'You have talked with your first agent here and given it something to work on.';
/* The welcoming room note -- the first thing a new person reads in the home.
   #2279: kept here with the name and description so the create route and the
   first-run seed share ONE copy; a second literal at either call site is the
   drift kosmos#253 exists to stop. */
const WELCOME_ROOM_NOTE = 'This is where you talk to everyone on a project at once. '
  + 'Whatever you write here, every agent on the project gets. '
  + 'Delete this project whenever you like, it is only here to show you around.';

function seededFlagPath() { return path.join(store.ROOT, 'seeded-project.json'); }

/* Whether this store has ever seeded the welcome home. `remove()` deletes the
 * record outright, so an empty store cannot tell "never had one" from "the
 * person removed it" -- the flag is what separates them (#166). */
function welcomeSeeded() {
  try { return fs.existsSync(seededFlagPath()); }
  catch { return false; }
}

/* Write the once-ever flag. Best-effort by design: a failed write just means
 * the next first agent seeds again, which the emptiness check still guards. The
 * CALLER writes this only once its surrounding action (agent creation /
 * first-run completion) has actually succeeded, so a failed action rolls the
 * seed back and the flag is never written (#166/#732). */
function markWelcomeSeeded(meta) {
  try {
    fs.writeFileSync(seededFlagPath(),
      JSON.stringify({ at: new Date().toISOString(), ...(meta || {}) }) + '\n', 'utf8');
  } catch { /* the emptiness check still guards the common case */ }
}

/* Seed the welcome home IF this store has never seeded one AND holds no
 * projects yet. Returns the freshly-created home, or null when it did not seed
 * (already seeded, or the store is non-empty). Does NOT write the flag -- see
 * markWelcomeSeeded for why the caller does that after its action succeeds. */
function seedWelcomeHome({ roster } = {}) {
  if (welcomeSeeded()) return null;
  if (readAll().length !== 0) return null;
  return create({
    name: WELCOME_NAME,
    agents: [],
    roster: Array.isArray(roster) ? roster : [],
    description: WELCOME_DESCRIPTION,
    // #4583: its brief says what done is, so the first project a new person sees is not badged "Done not set".
    done: WELCOME_DONE,
    seedDoneOnly: true,
    made: { via: 'kosmos' },
  });
}

/* The project a just-created/connected FIRST agent should land in (#2279).
 * Either freshly seeds the welcome home (a truly fresh store), OR -- when
 * first-run completion already seeded an empty welcome home and nothing else
 * exists -- returns that one so the first agent still gets a home. Returns
 * { home, created } (created=false means it was adopted, so the caller must NOT
 * re-write the flag or roll it back), or null when there is no home to join. */
function homeForFirstAgent({ roster } = {}) {
  const seeded = seedWelcomeHome({ roster });
  if (seeded) return { home: seeded, created: true };
  // Seed skipped. First-run may have made the welcome home before any agent.
  // Adopt it ONLY when it is the whole store and still empty -- so this really
  // is the first agent, not the fifth into a store that kept it empty.
  const all = readAll();
  if (all.length === 1) {
    const only = all[0];
    if (only && only.name === WELCOME_NAME
        && only.made && only.made.via === 'kosmos'
        && (!only.agents || only.agents.length === 0)) {
      return { home: only, created: false };
    }
  }
  return null;
}

function mutate(id, fn) {
  const all = readAll();
  const at = all.findIndex((p) => p.id === id);
  if (at < 0) throw new Error('there is no project by that name');
  const next = fn({ ...all[at] });
  next.updatedAt = new Date().toISOString();
  all[at] = next;
  writeAll(all);
  return next;
}

/**
 * Validate a proposed parent for a project (#1994), returning the parent id to
 * store or null to un-group. Throws LOUDLY and BEFORE any write on the cases
 * that would corrupt the tree, so edit's "apply whole or not at all" still
 * holds when a parent is carried alongside a name or description.
 *
 * - null / '' un-groups (a display field the settings screen offers clearing).
 * - a project cannot be its own parent.
 * - the parent must exist.
 * - a cycle is refused: walking the proposed parent's OWN ancestor chain must
 *   never reach the child, or A-under-B-under-A would be a loop the board
 *   could recurse on forever. The walk carries a seen-set so a store that
 *   ALREADY holds a loop (a hand edit) bounds the walk rather than hanging it.
 */
function cleanParent(value, childId) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') {
    // A parent is a project id (a string) or null to un-group. A non-string --
    // an array, an object, a number from a hand-built body -- is refused as a
    // type error rather than coerced: `String([])` is `''` and would silently
    // un-group a save nobody asked to un-group, and `String({})`/`String(123)`
    // become literal ids refused later as "missing", which reads as the wrong
    // error. This mirrors how edit refuses a non-boolean archived.
    throw new Error('a parent has to be a project id, or null to un-group');
  }
  const parentId = value.trim();
  if (!parentId) return null;
  if (parentId === childId) {
    throw new Error('a project cannot be its own sub-project');
  }
  const all = readAll();
  const byId = new Map(all.map((p) => [p.id, p]));
  if (!byId.has(parentId)) {
    throw new Error('there is no project to group this one under');
  }
  // Walk the proposed parent up its own chain. Reaching the child means this
  // link would close a loop; reaching a missing parent or the top ends it. The
  // seen-set bounds the walk against a store that already carries a loop.
  const seen = new Set();
  let cursor = parentId;
  while (cursor) {
    if (cursor === childId) {
      throw new Error('that would put a project underneath one of its own sub-projects');
    }
    if (seen.has(cursor)) break;
    seen.add(cursor);
    const node = byId.get(cursor);
    cursor = node && typeof node.parent === 'string' ? node.parent : null;
  }
  return parentId;
}

/* #6341: the person dismissed a "needs you" row on a project's page. Kept on the project (the board, not the browser:
   it can stand for weeks), per member and reason; describe() honours it only while that member's reason is still the
   same one, and drops it once the reason changes. Refuses a project it does not know, a name that is not a member,
   and a reason the page does not show. It does not check the member has that reason NOW (a page a moment stale may
   send one just cleared): such a dismissal hides nothing and lapses after the grace. Returns the project's dismissals. */
/* 'elsewhere' is a row the page lists after the counted ones (#5692: red here, but its need is not about this project);
   it is dismissed as a whole, and stands while the member has no counted reason here. */
// stuck_rate is not here: out of usage is never a project's reason (Josh 19:47), so no page shows it to dismiss.
const NEEDS_REASONS = ['question', 'trust', 'gave_up', 'crash_loop', 'stuck_auth', 'own_bound', 'kos_refused' /* kosmos#10454 */, 'delivery_stall' /* kosmos#10009 */, 'other', 'elsewhere'];
function dismissNeeds(projectId, sessionName, reason) {
  if (typeof sessionName !== 'string' || !sessionName) throw new Error('say which agent to dismiss');
  // A question's key carries its words ('question:<words>', or #7931 'question-held:<words>' for a held one, under the
  // same cap, needsDismissKey); every other reason is the bare reason, or (kosmos#10519) one of STALL_COMPOUNDABLE with
  // the stall beside it ('own_bound+delivery_stall'), exactly as needsDismissKey builds it.
  const prefix = typeof reason !== 'string' ? '' : reason.startsWith(HELD_KEY) ? HELD_KEY : reason.startsWith('question:') ? 'question:' : '';
  const parts = prefix ? null : withStallParts(reason);   // one definition of a with-stall key (review 4)
  const withStall = parts !== null;
  const base = typeof reason !== 'string' ? '' : prefix ? 'question' : withStall ? parts.reason : reason;
  // #7108: never a key with half an emoji (it would be stored, and break a strict reader of anything that carries it).
  const ok = typeof reason === 'string' && reason.isWellFormed() && NEEDS_REASONS.includes(base)
    && (base === 'question' ? prefix !== '' && reason.length <= prefix.length + NEEDS_KEY_WORDS : reason === base || withStall);
  if (!ok) throw new Error('that is not a reason a project shows');
  const stored = readAll();
  const at = stored.findIndex((p) => p.id === projectId);
  if (at < 0) throw new Error('no such project');
  if (!(stored[at].agents || []).includes(sessionName)) throw new Error('that agent is not on this project');
  const prev = stored[at].needsDismissed && typeof stored[at].needsDismissed === 'object' && !Array.isArray(stored[at].needsDismissed)
    ? stored[at].needsDismissed : {};
  stored[at].needsDismissed = { ...prev, [sessionName]: reason };
  if (stored[at].needsDismissGone && stored[at].needsDismissGone[sessionName]) {
    const g = { ...stored[at].needsDismissGone };
    delete g[sessionName];
    if (Object.keys(g).length) stored[at].needsDismissGone = g; else delete stored[at].needsDismissGone;
  }
  writeAll(stored);
  return { ...stored[at].needsDismissed };
}

/* #7210 (Josh, 2026-10-26: "mute projects so that I can select the notifications on a project-by-project basis"): what
   reaches the person from one project. 'all' is today's behaviour and is never stored (an absent field reads as all, as
   every older record does); 'mentions' keeps only what is addressed to them; 'muted' sends nothing but keeps the unread
   count. On the board's record, not in a browser, so the Mac app, the web board and the phone all read one setting. */
const NOTIFY_LEVELS = ['all', 'mentions', 'muted'];
function cleanNotify(v) {
  if (typeof v !== 'string' || !NOTIFY_LEVELS.includes(v)) throw new Error('notify must be one of: ' + NOTIFY_LEVELS.join(', '));
  return v;
}
const notifyOfRecord = (p) => (p && (p.notify === 'mentions' || p.notify === 'muted') ? p.notify : 'all');
/** This project's notification level, 'all' for a project not found or a store that cannot be read (never quieter
 * than the person chose). */
function notifyLevel(id) {
  try { return notifyOfRecord(readAll().find((p) => p.id === id)); } catch { return 'all'; }
}

/**
 * Every writable field, applied in ONE mutate.
 *
 * ⚠️ One write on purpose. The PUT route used to run rename and two separate
 * setters (description, archived) as independent read-modify-writes -- so a failure in a
 * later one answered the caller "your save failed" about a change that had
 * already persisted. Validation happens for EVERY carried field BEFORE any
 * write (cleanName and cleanDescription throw; archived refuses anything
 * but a boolean, because `!!` would turn {"archived": "false"} into an
 * archive, the opposite of what the caller wrote), so a request either
 * applies whole or not at all.
 * `viaScreen` (#4771) is carried, not stored: only `true` counts, and it says a
 * `paused` change came from the person on the screen (their pause is lifted only
 * from there).
 */
function edit(id, fields = {}) {
  const want = {};
  if (fields.name !== undefined) want.name = cleanName(fields.name);
  if (fields.description !== undefined) want.description = cleanDescription(fields.description);
  if (fields.archived !== undefined && typeof fields.archived !== 'boolean') {
    throw new Error('archived must be true or false');
  }
  // #4771: a paused project: nothing in it is nudged by the Prompter or handed out by the Assigner.
  if (fields.paused !== undefined && typeof fields.paused !== 'boolean') {
    throw new Error('paused must be true or false');
  }
  // kosmos#8236: a test project: the Assigner asks no one to draft tasks for it, and members are told to do only what is asked.
  if (fields.testOnly !== undefined && typeof fields.testOnly !== 'boolean') {
    throw new Error('testOnly must be true or false');
  }
  // #1994: parent validated (self/cycle/missing refused) BEFORE the write, like
  // every other carried field, so a body mixing parent with name or description
  // still applies whole or not at all. `undefined` = not carried; cleanParent
  // returns null (un-group) or a valid parent id.
  let parentWant;
  if (fields.parent !== undefined) parentWant = cleanParent(fields.parent, id);
  const notifyWant = fields.notify === undefined ? undefined : cleanNotify(fields.notify);   // #7210
  if (!Object.keys(want).length && fields.archived === undefined && fields.paused === undefined && fields.parent === undefined
    && notifyWant === undefined && fields.testOnly === undefined) {
    // A save that would move nothing is refused, not answered "saved": a
    // typo'd key reporting success is a save the person believes happened.
    throw new Error('nothing here we can change');
  }
  return mutate(id, (p) => {
    const next = { ...p, ...want };
    if (fields.paused !== undefined) {
      /* The person's own pause (made on the screen) is lifted only on the screen, as a task hold is (tasks.setOnHold):
         a resume brings every task back in front of the Prompter and the Assigner. fields.viaScreen is not stored. */
      if (!fields.paused && p.paused === true && p.pausedByPerson === true && fields.viaScreen !== true) {
        const refused = new Error('the person paused this project, so only they can resume it, on the screen');
        refused.status = 403;
        throw refused;
      }
      if (fields.paused) {
        // The person's pause is theirs even over an agent's earlier pause; an agent's pause never takes it away.
        if (fields.viaScreen === true) next.pausedByPerson = true;
        else if (p.paused !== true) delete next.pausedByPerson;
        next.paused = true;
      } else { delete next.paused; delete next.pausedByPerson; }   // absent = not paused, as every older record reads
    }
    if (fields.archived !== undefined) {
      // Archiving is a display state, not a removal: members and agents are
      // deliberately not re-told, and nothing else on the record changes.
      next.archived = fields.archived;
      // Archiving an already-archived project keeps its original date;
      // restoring clears it rather than leaving a stale "archived at"
      // beside a project that is not archived.
      next.archivedAt = fields.archived
        ? ((p.archived === true && cleanArchivedAt(p.archivedAt)) || new Date().toISOString())
        : null;
    }
    // #1994: the validated parent (or null to un-group). Only when carried, so
    // a save that does not mention parent leaves the grouping untouched.
    if (fields.parent !== undefined) next.parent = parentWant;
    // #7210: 'all' is the default and is never stored, so a record reads the same as before the field existed.
    if (notifyWant !== undefined) { if (notifyWant === 'all') delete next.notify; else next.notify = notifyWant; }
    // kosmos#8236: absent = not a test project, as every older record reads.
    if (fields.testOnly !== undefined) { if (fields.testOnly) next.testOnly = true; else delete next.testOnly; }
    return next;
  });
}

/**
 * kosmos#5340: point a project at its folder's new place (the folder was moved on this computer). The same checks a new
 * project's folder passes (create): a full path, a folder that is there and readable, not a temporary folder, not
 * another project's folder. A project whose folder is still there is not re-pointed (its brief and work are there). The members'
 * instructions name the folder, so the caller re-tells them. The board can check only that IT can read the folder:
 * an agent's own access (a sandbox or a privacy grant) is not something it can see from here.
 */
function moveFolder(id, folder) {
  if (typeof folder !== 'string') throw new Error('that needs the path to the folder, as text');   // review 1: not an array
  const given = folder.trim();
  if (!given) throw new Error('that needs the full path to the folder');
  if (!path.isAbsolute(given)) throw new Error('that needs to be the full path to a folder');
  if (!windowsProjectFolderOk(given)) throw new Error(WINDOWS_FOLDER_REFUSED);   // #7229 review 2: as at create
  const state = folderState(given);
  if (state.state === FOLDER.MISSING) throw new Error('there is no folder at that path');
  if (state.state === FOLDER.NOT_A_FOLDER) throw new Error('that is a file, not a folder');
  if (state.state === FOLDER.UNREADABLE) throw new Error('we cannot read that folder');
  if (tmpFolderRefused(state.real || given, store.ROOT)) {
    throw new Error('that folder is inside a temporary folder, which the system clears; point Kosmos at a folder you keep your work in');
  }
  const all = readAll();
  const self = all.find((p) => p.id === id);
  if (!self) throw new Error('there is no project by that name');
  const now = folderState(self.folder);
  /* Review 1: only a project whose folder is NOT there (moved, removed, a drive not connected, or a file in its place)
     is re-pointed. Swapping a working project onto another folder would leave its brief and its work behind. */
  if (now.state === FOLDER.READABLE || now.state === FOLDER.UNREADABLE) {
    throw new Error('this project\'s folder is still there, so Kosmos keeps using it');
  }
  const already = all.find((p) => p.id !== id && folderState(p.folder).real === state.real);
  if (already) {
    const taken = new Error(`that folder is already the project "${already.name}"`);
    taken.code = 'FOLDER_TAKEN';
    throw taken;
  }
  return mutate(id, (p) => { p.folder = given; return p; });
}

/* #7968: what a project's folder would be called to match its name, or null when there is nothing to offer: the folder
   already matches apart from case, the name cannot be a folder name here, or the folder is not directly under the
   projects root. */
function folderRenameTarget(project) {
  if (!project || typeof project.folder !== 'string' || path.dirname(project.folder) !== projectsRoot()) return null;
  let want;
  try { want = folderNameFor(project.name); } catch { return null; }
  if (process.platform === 'win32' && (/[<>"|?*]|[. ]$/.test(want) || winpath.WINDOWS_DEVICE_NAME.test(want) || /^clock\$/i.test(want))) return null;
  return want.toLowerCase() === path.basename(project.folder).toLowerCase() ? null : want;
}

// Nothing at all at that path. folderState reads a dangling symlink as missing, and a rename would replace it.
function nothingAt(target) {
  try { fs.lstatSync(target); return false; } catch (e) { return e.code === 'ENOENT'; }
}

// Both spellings of a path: one through a symlink, or one not there yet, has no real form to compare.
const spellingsOf = (given) => { const real = folderState(given).real; return real && real !== given ? [given, real] : [given]; };
const holdsPath = (outerGiven, innerGiven) => spellingsOf(innerGiven).some((inner) => spellingsOf(outerGiven).some((outer) => pathHolds(outer, inner)));
const projectInside = (all, project) => all.find((p) => p.id !== project.id && typeof p.folder === 'string' && holdsPath(project.folder, p.folder));

// A project whose record holds that path, whatever the case: a disk may not care, and the folder may not be there.
const recordedAt = (all, id, target) => all.find((p) => p.id !== id && typeof p.folder === 'string' && p.folder.toLowerCase() === target.toLowerCase());

// A folder that is itself a link: a rename would rename the link and leave the real folder's name as it was.
function isLink(folder) {
  try { return fs.lstatSync(folder).isSymbolicLink(); } catch { return false; }
}

/* The offer the page shows: the same, less what the records alone say would be refused. Agent homes and who is busy are
   the board's to know, so those are still refusals at the press. `all` is what describe already read. */
function folderRenameOffer(project, all) {
  const want = folderRenameTarget(project);
  if (!want) return null;
  if (folderState(project.folder).state !== FOLDER.READABLE || isLink(project.folder)) return null;
  const target = path.join(path.dirname(project.folder), want);
  // By spelling alone: this runs on every list, for every project, and the press still does the full check.
  const inside = all.some((p) => p.id !== project.id && typeof p.folder === 'string' && p.folder.startsWith(project.folder + path.sep));
  if (inside || !nothingAt(target) || recordedAt(all, project.id, target)) return null;
  return want;
}

const pathHolds = (outer, inner) => inner === outer || inner.startsWith(outer + path.sep);

/* #7968: renames a project's folder in place to match its name. The id does not change. `busy` names the members
   not idle or stopped, `stuckOnOldFolder` the running members who cannot follow a move, and `homes` is every agent's own
   folder, all from the caller, which holds the board. Each refusal leaves the folder and the record as they were. */
function renameFolderToName(id, { busy = [], homes = [], stuckOnOldFolder = [] } = {}) {
  const all = readAll();
  const self = all.find((p) => p.id === id);
  if (!self) throw new Error('there is no project by that name');
  const want = folderRenameTarget(self);
  if (!want) throw new Error('there is no new name to give this folder');
  const now = folderState(self.folder);
  if (now.state !== FOLDER.READABLE) throw new Error('we cannot get to this project\'s folder to rename it');
  if (isLink(self.folder)) throw new Error('this project\'s folder is a link to a folder somewhere else, so it keeps its name');
  const refused = (message) => { const e = new Error(message); e.status = 409; return e; };
  if (homes.some((h) => holdsPath(self.folder, h))) throw refused('an agent lives in this folder, so it stays where it is');
  const nested = projectInside(all, self);
  if (nested) throw refused('the project "' + nested.name + '" is inside this folder, so it stays where it is');
  if (busy.length) throw refused(andList(busy) + (busy.length === 1 ? ' is' : ' are') + ' not idle or stopped just now, and could still be using the old folder. Rename it once ' + (busy.length === 1 ? 'that agent is' : 'they are'));
  if (stuckOnOldFolder.length) throw refused(andList(stuckOnOldFolder) + (stuckOnOldFolder.length === 1 ? ' runs on Gemini, which keeps the folder it started with. Stop that agent first' : ' run on Gemini, which keeps the folder it started with. Stop them first') + ', then rename the folder');
  const target = path.join(path.dirname(self.folder), want);
  const holder = recordedAt(all, id, target);
  if (holder) throw refused('the project "' + holder.name + '" uses the name ' + want + ' for its folder');
  if (!nothingAt(target)) throw refused('there is already something called ' + want + ' in that folder');
  try { fs.renameSync(self.folder, target); } catch {
    throw refused('that folder could not be renamed. Something may have it open, or Kosmos may not be allowed to change it');
  }
  try { return mutate(id, (p) => { p.folder = target; return p; }); } catch {
    try { fs.renameSync(target, self.folder); } catch {
      const stuck = new Error('the folder was renamed to ' + want + ', but Kosmos could not save that or put it back. It is now at ' + target + ', so paste that into "Use this location" on this page');
      stuck.status = 500;
      throw stuck;
    }
    const unsaved = new Error('Kosmos could not save the new folder, so the folder keeps its old name');
    unsaved.status = 500;
    throw unsaved;
  }
}

function rename(id, name) {
  // ⚠️ The id does NOT change with the name. It is what the agents' recorded
  // membership and any open URL point at, and renaming is a display change
  // rather than a new project.
  return edit(id, { name });
}

/**
 * An archive date is published only when it is a parseable STRING: the heal
 * for the flag taught the read side to distrust strays, and 12345 beside
 * archived:true rendered "Archived 1/1/1970" -- a confident date from a
 * distrusted field, one field over from the heal.
 */
function cleanArchivedAt(value) {
  if (typeof value !== 'string') return null;
  return Number.isNaN(new Date(value).getTime()) ? null : value;
}

/* #4771: a paused project: the Prompter nudges nobody about its tasks and the Assigner hands none of them out. */
function isPaused(record) {
  return Boolean(record && record.paused === true);
}

/* kosmos#8236: a project set up for testing (`kosmos project test <id> on`). Its members do only what they are asked:
   the Assigner sends no goal nudge for it, and each member's instructions say so on its line. */
const TEST_PROJECT_LINE = 'A test project: do only what you are asked here. Add no tasks, plans or posts beyond what you are asked.';
function isTestOnly(record) {
  return Boolean(record && record.testOnly === true);
}

/* kosmos#8832: the welcome project Kosmos seeds (seedWelcomeHome). An empty one read exactly like an empty real project,
   so a new agent had to guess from the brief which it was, and an idle one was asked daily to draft tasks for its seeded
   goal. Matched on the seed's mark and name, as homeForFirstAgent matches it; a renamed one is the person's own. A test
   project keeps its own line instead. */
const STARTER_PROJECT_LINE = 'This is the starter project Kosmos made to show your person around, and the goal its brief '
  + 'came with is Kosmos\'s words, not work. Its only work is what your person gives you here (a task, a message, or a '
  + 'goal they write in its brief): answer them, and add nothing of your own just to fill it.';
function isStarter(record) {
  return Boolean(record && record.name === WELCOME_NAME && record.made && record.made.via === 'kosmos'
    && !isTestOnly(record));
}
/* The goal the Assigner would put to an idle member of the starter project, while it is still the seeded words: Kosmos's
   own sentence, not work the person asked for. A goal the person wrote there is theirs, so it is asked as usual. */
function isStarterGoal(record, goal) {
  return isStarter(record) && typeof goal === 'string' && goal.trim().replace(/\s+/g, ' ') === WELCOME_DESCRIPTION;
}

/**
 * #3564: swarms switched OFF in a project. An Off swarm stays a member, but work in
 * that project does not reach it: room posts skip it unless it is @-named, and a
 * message or task line to it there is refused with a sentence. Stored on the project
 * as `swarmOff: [sessionName]`.
 */
/* The one reading of the stored fact, for a caller that already holds the project record. */
function isSwarmOff(record, name) {
  return Boolean(record && Array.isArray(record.swarmOff) && record.swarmOff.includes(String(name)));
}
function swarmOffIn(projectId, name) {
  try {
    return isSwarmOff(readAll().find((x) => x && x.id === projectId), name);
  } catch { return false; }
}
/* The same fact for every member at once: one read of the store, for a caller that checks many. */
function swarmOffSet(projectId) {
  try {
    const p = readAll().find((x) => x && x.id === projectId);
    return new Set(p && Array.isArray(p.swarmOff) ? p.swarmOff.map(String) : []);
  } catch { return new Set(); }
}
function setSwarmOn(projectId, name, on) {
  return mutate(projectId, (p) => {
    const off = new Set(Array.isArray(p.swarmOff) ? p.swarmOff : []);
    if (on) off.delete(String(name)); else off.add(String(name));
    p.swarmOff = [...off];
    return p;
  });
}
const SWARM_OFF_SENTENCE = (who) => `${who} is switched off in this project. Switch it on in the project's members to send it work here.`;

/* The membership valve (#803, extended by Splinter's ruling 2026-08-25): a
   membership change rewrites the member's instruction file, the most
   dangerous surface on this Mac, and processes had no bound on it. A
   change that MOVES membership is recorded on the project (who, add or
   remove, how it arrived, when), kept a day, so the count is read from the
   records and a restart opens nothing. Sized for a runaway, never for a
   person: the SCREEN is never valved (a person stacking six agents on a new
   project meets no refusal), and a process gets sixty an hour across all
   projects, which a loop hits in a minute and a real integration does not. */
const MEMBERS_PER_HOUR = 60;
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
function viaOf(made) { return made && made.via === 'process' ? 'process' : 'screen'; }
function withMemberChange(p, agent, act, made, now) {
  const at = new Date(now).toISOString();
  const kept = (p.memberChanges || []).filter((c) => c && Number.isFinite(Date.parse(c.at)) && Date.parse(c.at) >= now - DAY_MS);
  return { ...p, memberChanges: kept.concat([{ agent, act, via: viaOf(made), at }]) };
}

/** Every process-originated membership change in the last hour, across all
 * projects, and when the oldest ages out. */
function processMemberChanges(now = Date.now()) {
  const since = now - HOUR_MS;
  let count = 0; let oldest = null;
  for (const p of readAll()) {
    for (const c of (p && p.memberChanges) || []) {
      const ms = Date.parse(c && c.at);
      if (c && c.via === 'process' && Number.isFinite(ms) && ms >= since) { count += 1; if (oldest === null || ms < oldest) oldest = ms; }
    }
  }
  return { count, liftsInSecs: oldest === null ? 0 : Math.max(1, Math.ceil((oldest + HOUR_MS - now) / 1000)) };
}

/** The refusal, or not, for a process membership change right now. */
function memberValve(now = Date.now()) {
  const w = processMemberChanges(now);
  if (w.count < MEMBERS_PER_HOUR) return { refused: false, count: w.count };
  const mins = Math.max(1, Math.ceil(w.liftsInSecs / 60));
  return { refused: true, count: w.count, retryAfterSecs: w.liftsInSecs,
    because: 'agents have changed who is on projects ' + w.count + ' times in the last hour, so Kosmos is pausing agent-made membership changes for '
      + mins + (mins === 1 ? ' minute' : ' minutes') + '; the person can still change them from the screen' };
}

/** Tests age the records through this rather than shortening the hour. */
function ageMemberChangesForTests(id, secs) {
  mutate(id, (p) => ({ ...p, memberChanges: (p.memberChanges || []).map((c) => ({ ...c,
    at: Number.isFinite(Date.parse(c.at)) ? new Date(Date.parse(c.at) - secs * 1000).toISOString() : c.at })) }));
}

function addAgent(id, sessionName, roster, made) {
  const key = String(sessionName || '').trim();
  if (!key) throw new Error('choose an agent');
  // ⚠️ Whether we could see this agent AT THE MOMENT IT WAS ADDED is recorded,
  // because otherwise a typo'd name and a real agent that is temporarily
  // unreadable produce the identical sentence — "we cannot see this agent
  // right now" — and that collapses "this never existed" into "this is
  // missing". It is the same distinction `not_tried` versus `could_not` makes
  // for the instruction write, and it deserves the same care.
  const seen = Array.isArray(roster) ? roster.some((a) => a && a.sessionName === key) : null;
  return mutate(id, (p) => {
    if ((p.agents || []).includes(key)) return p;
    return withMemberChange({
      ...p,
      agents: [...(p.agents || []), key],
      everSeen: { ...(p.everSeen || {}), [key]: seen },
    }, key, 'add', made, Date.now());
  });
}

/* #5300: the longest role here, in characters. */
const ROLE_HERE_MAX = 60;
/* #5300: a role here as one line of plain words; throws on words that are not text or too long. */
function cleanRoleHere(role) {
  if (typeof role !== 'string') throw new Error('say the role in words');
  // The filter project show prints it through, so the two cannot differ.
  const one = require('./projectview').one(role.toWellFormed());
  /* kosmos#11744: and how long this one was, counted as the limit is (by character). */
  if ([...one].length > ROLE_HERE_MAX) throw new Error('keep the role to ' + ROLE_HERE_MAX + ' characters or fewer; this one was ' + [...one].length);
  return one;
}
/* #5300: every member showed its agent's one role, so five agents made as Project Managers read as five Project Managers on
   every project. A member can say what it does on THIS project; describe carries it as `roleHere`, beside `role`.
   Kept per project in `rolesHere` (session name -> words), removed with the membership. One line of plain words, at
   most ROLE_HERE_MAX characters; an empty one clears it. Throws on a non-member or words that are not text. */
function setRoleHere(id, sessionName, role) {
  const key = String(sessionName || '').trim();
  const words = cleanRoleHere(role);
  let out = null;
  // Unchanged: no write, so re-running the verb is not project activity (updatedAt). A non-member goes on to mutate,
  // which refuses it. Advisory: this read is outside mutate, so a race costs at most one extra write.
  const cur = readAll().find((p) => p && p.id === id);
  if (cur && (cur.agents || []).includes(key) && roleHereOf(cur, key) === (words || null)) return { role: words || null };
  mutate(id, (p) => {
    if (!(p.agents || []).includes(key)) throw new Error('that agent is not on this project');
    const rolesHere = { ...(p.rolesHere || {}) };
    // Defined, not assigned, so no session name (a "__proto__") can reach the object's prototype.
    if (words) Object.defineProperty(rolesHere, key, { value: words, enumerable: true, writable: true, configurable: true });
    else delete rolesHere[key];
    out = { role: words || null };
    return { ...p, rolesHere };
  });
  return out;
}

function removeAgent(id, sessionName, made) {
  const key = String(sessionName || '').trim();
  return mutate(id, (p) => {
    if (!(p.agents || []).includes(key)) return p;
    const told = { ...(p.told || {}) };
    const everSeen = { ...(p.everSeen || {}) };
    delete everSeen[key];
    /* #3564: leaving the project clears its On/Off, so an agent re-added later starts On. */
    if (Array.isArray(p.swarmOff)) p = { ...p, swarmOff: p.swarmOff.filter((n) => n !== key) };
    // The record of having told it goes with the membership. Keeping it would
    // leave a stale "we told this agent" beside an agent that is no longer on
    // the project, which is a sentence about a thing that is not true any more.
    delete told[key];
    // #5300: the role here goes with the membership.
    if (p.rolesHere && Object.prototype.hasOwnProperty.call(p.rolesHere, key)) {
      const rolesHere = { ...p.rolesHere };
      delete rolesHere[key];
      p = { ...p, rolesHere };
    }
    return withMemberChange({ ...p, agents: (p.agents || []).filter((a) => a !== key), told, everSeen }, key, 'remove', made, Date.now());
  });
}

/**
 * Remove a project.
 *
 * ⚠️ Removes OUR RECORD and nothing else. The folder, and everything in it, is
 * untouched — same rule as removing an agent, and for the same reason: this
 * product does not delete anybody's work, so the worst outcome of a misclick is
 * re-adding a folder. The managed block is cleared from the members' instruction
 * files by the caller, because that is a write per agent and each one can fail
 * on its own.
 */
function remove(id) {
  const all = readAll();
  const found = all.find((p) => p.id === id);
  if (!found) throw new Error('there is no project by that name');
  // #1994: refuse rather than orphan or cascade. Deleting a parent out from
  // under its sub-projects would either leave dangling parent ids or force a
  // cascade nobody asked for; the cheapest correct answer, and the easiest to
  // relax later, is to make the person re-parent or remove the children first.
  // Carries a 409 so the route does not report this as a 404 "no such project"
  // -- the project is right there.
  const children = all.filter((p) => p.parent === id);
  if (children.length) {
    const err = new Error(`this project has sub-projects (${andList(children.map((c) => c.name))}); re-parent or remove them first`);
    err.status = 409;
    throw err;
  }
  writeAll(all.filter((p) => p.id !== id));
  // #1307: its webhooks go with it, so a new project that reuses this id does not inherit them.
  // Best effort: each webhook also carries this project's createdAt, which still refuses them.
  try { require('./webhooks').removeProject(id); } catch { /* the createdAt stamp still holds */ }
  // kosmos#10274: a project id is reused when a project of the same name is made again; its first-seen record goes too.
  try { require('./firstseen').removeProject(id); } catch { /* an orphan record only orders, and only that id's tile */ }
  return found;
}

// ---------------------------------------------------------------------------
// Telling the agent where its work is
// ---------------------------------------------------------------------------

/**
 * Where the managed block IS, or null.
 *
 * ⚠️ ONE rule, two callers, and that is the point. `removeBlock` had its own
 * idea of where the block starts — `indexOf(BLOCK_START)` from zero — and it
 * was WRONG in exactly the case `spliceBlock` had already been hardened
 * against. Measured: an instruction file carrying a stranded start marker plus
 * a real block lost the user's whole "## House rules" section on removal, and
 * `syncAgent` still answered `told`, so the screen said "Kosmos told it where
 * this folder is" about a write that had just eaten somebody's words. Two
 * derivations of one question is this codebase's worst habit and it grew back
 * inside the fix for the last instance of it.
 *
 * BOTH single-marker cases are reachable from a hand edit or an interrupted
 * write, and each breaks a different naive rule:
 *   a stranded START before a real block — first-start-to-first-end spans them
 *     and eats everything between;
 *   a stranded END before a real block — first-end-then-look-backwards finds no
 *     start, so a block is appended EVERY time and the file grows without bound
 *     until it outgrows the write limit and every save fails, including the
 *     person's own.
 * So: pair the markers, and refuse rather than guess. `findBlock` scans STARTS
 * left to right and takes the first one whose next marker is an END with no
 * second START in between; a stranded marker on either side is skipped rather
 * than paired across. Two well-formed blocks are AMBIGUOUS and refused outright
 * — that refusal is the load-bearing half, and an earlier version of this
 * paragraph described a "first end with a start before it" scan that appears
 * nowhere in the file and does not mention the refusal at all.
 */
function findBlock(text, startMark = BLOCK_START, endMark = BLOCK_END) {
  const original = String(text == null ? '' : text);
  // ⚠️ THIS FUNCTION HAS BEEN WRONG THREE TIMES, each time in a damaged shape
  // the version before it had not considered, and each fix was written against
  // the single case in front of it. So it is now paired with a MATRIX test over
  // every arrangement of a stray start and a stray end, before and after the
  // block — 25 shapes — instead of one fixture per round. The rule below is
  // what survives all of them.
  //
  // A block is a start, the FIRST end after it, and NO other start in between.
  // That "tight" condition is what stops a stray start from pairing with the
  // real block's end and swallowing everything the user wrote between them,
  // which is how two of the three earlier versions destroyed text.
  const tight = [];
  for (let at = 0; ; ) {
    const start = original.indexOf(startMark, at);
    if (start < 0) break;
    const end = original.indexOf(endMark, start + startMark.length);
    if (end < 0) break;
    const next = original.indexOf(startMark, start + startMark.length);
    if (next < 0 || next > end) tight.push({ start, end: end + endMark.length });
    at = start + startMark.length;
  }
  if (!tight.length) return null;
  // ⚠️ TWO WELL-FORMED BLOCKS ARE AMBIGUOUS, AND WE REFUSE RATHER THAN GUESS.
  // They are structurally identical, so picking one means overwriting a span of
  // somebody's file on a guess — and the matrix showed exactly that guess
  // deleting their words. This module's whole posture is that something we
  // cannot determine is reported rather than assumed, so the callers turn this
  // into a `could_not` carrying a reason a person can act on, and nothing is
  // written at all. Refusing costs the feature until the file is tidied;
  // guessing costs the file.
  if (tight.length > 1) return { ambiguous: true, pairs: tight.length };
  return tight[0];
}

/**
 * Replace the managed block in some instruction text, leaving everything else
 * exactly as it was.
 *
 * PURE and separately tested, because this is the function that can eat
 * somebody's words. The instruction file is described in its own module as
 * "the most powerful write in the product", and a projects feature has no
 * business being the thing that truncates one.
 */
function spliceBlock(text, body, startMark = BLOCK_START, endMark = BLOCK_END) {
  const original = String(text == null ? '' : text);
  const block = `${startMark}\n${body}\n${endMark}`;
  const at = findBlock(original, startMark, endMark);
  // Unchanged, byte for byte, when we cannot tell which block is ours. The
  // caller reports it; writing anything here would be the guess.
  if (at && at.ambiguous) return original;
  if (at) return original.slice(0, at.start) + block + original.slice(at.end);
  if (!original.trim()) return block + '\n';
  const sep = original.endsWith('\n') ? '\n' : '\n\n';
  return original + sep + block + '\n';
}

/**
 * Take the managed block out, leaving everything else exactly as it was.
 *
 * ⚠️ Returns the input UNCHANGED when there is no block, byte for byte. It used
 * to append a newline and collapse trailing blank lines even when it removed
 * nothing — and `tellAgent` only skips the write on exact equality, so a
 * no-op removal still rewrote `CLAUDE.md`. That rotates the one-deep
 * `.previous` backup `instructions.write` keeps (destroying the person's undo
 * of their OWN last edit) and flips the agent to "running on older
 * instructions" for a change that was not a change.
 */
function removeBlock(text, startMark = BLOCK_START, endMark = BLOCK_END) {
  const original = String(text == null ? '' : text);
  const at = findBlock(original, startMark, endMark);
  if (!at || at.ambiguous) return original;
  const before = original.slice(0, at.start);
  const after = original.slice(at.end);
  // The block was written with a blank line in front of it; take that back out
  // rather than leaving a growing gap where it used to be.
  return (before.replace(/\n{2,}$/, '\n') + after.replace(/^\n+/, '')) || '';
}

/**
 * One line of plain text, safe to put inside the managed block.
 *
 * ⚠️ THIS IS THE BOUNDARY OF THE MOST DANGEROUS WRITE IN THE PRODUCT, and it
 * had two holes, both measured:
 *
 * 1. A project NAME containing the end marker closed the block early. Everything
 *    after it landed permanently OUTSIDE the block, where this module can never
 *    rewrite or remove it — and every later sync appended another copy, growing
 *    the file until it crossed the size limit and every future write failed.
 * 2. A name containing newlines wrote arbitrary markdown headings and sentences
 *    into the file an agent boots from. Every agent runs at full permission, so
 *    that is instruction injection into the one file that tells it what it is.
 *
 * A folder path gets the same treatment: a newline is a legal character in a
 * macOS path, so the path is untrusted for exactly the same reason the name is.
 */
function oneLine(value) {
  const collapsed = String(value == null ? '' : value)
    // Any run of whitespace, newlines included, becomes one space.
    .replace(/\s+/g, ' ')
    .trim();
  // ⚠️ EVERY pair, from the registry rather than from a list written here.
  // This used to be three hand-written pairs, added one at a time as each new
  // block discovered it had to be here, and the third one's comment says
  // "same lesson, third sibling". A fourth block that forgot would become the
  // injection path into itself and every sibling, with nothing failing.
  return neutralise(collapsed);
}

/* The part of a project's line that names it by id, shared by the line and by `projectsInBlock`
   (#3923), so "which projects does this file's block list" reads the same text the block writes. */
function projectPostKey(id) {
  return ` post ${oneLine(String(id))} "your message"`;
}
/* kosmos#10277: a room post can carry a file (`kosmos post --file`, #9242), and an agent's instructions never said so:
   the only --file they named was a direct reply's. So agents handed a room "saved in the project folder, go look".
   One line under the post line, with the form and what the board takes for a room post: one file, from THIS project's
   folder or directly in the agent's Files folder (replyfile.js; another of its projects is refused), up to 100 MB.
   Review 1: only an agent Kosmos started has the agent token a file needs (server.js refuses the post otherwise), so
   the line opens with that condition, as the direct reply's sentence does (dmfiles.js). */
function projectPostFileLine(cliShown, id) {
  return `\n  - If Kosmos started you (an agent Kosmos started has its own agent token), you can hand the room a file by attaching it to a post, instead of only saying where it is: \`${cliShown} post --file <path> ${oneLine(String(id))} "what it is"\` (from this project's folder or directly in your Files folder, up to 100 MB each; give --file once for each file, up to 10 in one post)`;
}
/** The project ids from `ids` that the managed block of `text` lists (none when there is no single block). */
function projectsInBlock(text, ids) {
  const src = String(text == null ? '' : text);
  const at = findBlock(src);
  if (!at || at.ambiguous) return [];
  const block = src.slice(at.start, at.end);
  return ids.filter((id) => block.includes(projectPostKey(id) + '`'));
}
/** Whether a block exists that carries NO post line of the current shape at all: an older-format
    block (before this line, or with another command shown), whose projects cannot be read, so `added`
    must not treat everything as new. Decided by the line's SHAPE, not by today's ids: a current-format
    block that lists only projects the agent has since left is readable, and a project newly written
    into it is news. */
function blockUnreadable(text, ids) {
  const src = String(text == null ? '' : text);
  const at = findBlock(src);
  if (!at || at.ambiguous || !ids.length) return false;
  return !/ post \S+ "your message"`/.test(src.slice(at.start, at.end));
}

function blockBody(projects, sessionName) {
  // ⚠️ Never reached with an empty list any more -- `tellAgent` REMOVES the
  // block instead of writing a placeholder. Kept as a guard rather than
  // deleted, because a caller that does reach it with nothing should not get
  // an empty heading.
  if (!projects.length) return 'Kosmos has not put this agent on a project yet.';
  // ⚠️ THE TEACHING HALF OF THE JOIN. The board only ever shows what an
  // agent SAYS it is on, and the matcher accepts exactly the spelling
  // "task <number>". These lines are where an agent learns both facts:
  // its open tasks, in that spelling, in the file it boots from. Without
  // this the join would be a convention nobody was told about.
  let any = false;
  // One resolution per block build, not one per project line (kosmos#10451:
  // a job-file read, folder walks and the kept shell answer).
  const cliShown = kosmosCliShownFor(sessionName);   // kosmos#10451: the bare word where this agent runs the same file
  const lines = projects.map((p) => {
    // The room command rides each project line (View D): this block
    // re-splices on every membership change, so it is the one surface
    // that teaches EXISTING agents the room exists, not only newborns.
    // ⚠️ The command is taught as THIS machine can run it (kosmosCli):
    // bare `kosmos` is not on a stock install's PATH, and an agent whose
    // shell says "command not found" never reaches the engine, so its
    // failure leaves no trace for anyone to find. Re-spliced on every
    // membership change, so existing agents get the corrected form.
    // #2662: teach the tasks feature beside the room command, so agents catalog
    // work with the real per-project tasks board instead of improvising a shared
    // task-board.md file and colliding on it. Re-spliced like the post line, so
    // existing agents learn it too, not only newborns.
    // #2708: state the honest task fact the board already has, rather than promise a
    // list "to see" that is empty. With tasks, teach list+add; with none, say so and
    // teach only add. An empty result must not read as a broken "including any tasks"
    // promise (the Mortals dogfood finding).
    // ⚠️ RAW length (open + closed), NOT an open-only count, and that is deliberate:
    // `kosmos task list` renders closed tasks too (install/kosmos prints them with a
    // "[done]" prefix), so a project whose tasks are all closed still has tasks "to
    // see". Counting open-only here would say "No tasks set yet" while `task list`
    // shows the done ones -- the opposite mismatch. Raw length matches the card's
    // count-0 semantics exactly: "No tasks set" only when there are none at all.
    const hasTasks = Array.isArray(p.tasks) && p.tasks.length > 0;
    /* #3861 (Josh, 2026-09-25: tasks can have a parent; Splinter's call: the doctrine says to
       use it). One line, on every project, so big work lands as one task with its pieces under
       it rather than as a pile of loose tasks nobody can see belong together. */
    const subtaskLine = `\n  - Big work: add one task for the whole thing, then its pieces under it with \`${cliShown} task add ${oneLine(String(p.id))} "the piece" --parent <its number>\``;
    /* #4887: a task added with no owner goes to whichever agent is free, so a task meant for one agent says so. */
    const whoLine = `\n  - A task for yourself: \`${cliShown} task add ${oneLine(String(p.id))} "what needs doing" --who me\` (or \`--who <name>\` for another agent on it)`;
    const taskLine = isTestOnly(p)
      ? (hasTasks ? `\n  - Its tasks: \`${cliShown} task list ${oneLine(String(p.id))}\` to see them` : '\n  - No tasks set for this project yet.')
      : (hasTasks
        ? `\n  - Its tasks: \`${cliShown} task list ${oneLine(String(p.id))}\` to see them, \`${cliShown} task add ${oneLine(String(p.id))} "what needs doing"\` to add one (use this, not a hand-rolled task-board file)`
        : isStarter(p)
          // kosmos#8832: the starter project's empty list is not an invitation to fill it.
          ? `\n  - No tasks set for this project yet. When your person gives you work here, add it with \`${cliShown} task add ${oneLine(String(p.id))} "what needs doing"\` (use this, not a hand-rolled task-board file)`
          : `\n  - No tasks set for this project yet. Add one with \`${cliShown} task add ${oneLine(String(p.id))} "what needs doing"\` (use this, not a hand-rolled task-board file)`)
        + subtaskLine + whoLine;
    // kosmos#8236: first under the name. Review 1: and the lines that invite new tasks are left out for a test project.
    // kosmos#8832: the starter project says what it is in the same place.
    const testLine = isTestOnly(p) ? '\n  - ' + TEST_PROJECT_LINE : isStarter(p) ? '\n  - ' + STARTER_PROJECT_LINE : '';
    const head = `- **${oneLine(p.name)}**: \`${oneLine(p.folder)}\`` + testLine + (p.id
      ? `\n  - Post to the room (the person can read every post, so answer them plainly with no name in front; it wakes only the agents it addresses: start with 'YourName -> Name:', @-name them, or use @all): \`${cliShown}${projectPostKey(p.id)}\``   // kosmos#7246 slice 2: an agent's post wakes only who it addresses
        + projectPostFileLine(cliShown, p.id)
        + taskLine
      : '');
    const mine = (sessionName && Array.isArray(p.tasks))
      /* 🛑 THE ONE THAT WOULD HAVE BROKEN QUIETLY AND WORST. This is the list
         of "your open tasks" written into an agent's own instructions, and it
         is how an agent learns the `task <n>` spelling the join depends on. A
         task with parts has no `who`, so this dropped it, the agent never saw
         it, never reported it, and the board then showed "has not said it is
         on this" -- a true sentence about an agent that was never told. */
      ? p.tasks.filter((t) => t && require('./tasks').whoOf(t).includes(sessionName)
          && !require('./tasks').progressOf(t).closed
          && typeof t.number === 'number' && Number.isSafeInteger(t.number))
      : [];
    if (!mine.length) return head;
    any = true;
    /* #779: the project name rides every task line, once per task, because
       the agent needs the EXACT STRING to echo back and copies what it sees;
       a heading two lines up is not something a reader copies from
       (Splinter's ruling, held for Josh, 2026-08-25 02:01). Lower-case
       "task" so the line and the instruction below agree. */
    // #1307: a webhook task's words are marked and quoted as outside text (tasks.forAgent).
    /* #4771: a task on hold, or in a paused project, stays on the agent's list, marked, so the agent does not start
       parked work on its own. */
    const held = (t) => {
      const T = require('./tasks');
      if (!isPaused(p) && !T.isOnHold(t)) return '';
      const person = (isPaused(p) && p.pausedByPerson === true) || (T.isOnHold(t) && t.onHoldByPerson === true);
      // Review 6: the person's hold in an agent-paused project names the pause too, so lifting the hold alone is not read as go.
      if (person && isPaused(p) && p.pausedByPerson !== true) return ' [on hold: the person parked it, and the project is paused; do not start it]';
      // kosmos#7180: what a hold waits for (the owner is told once it has happened, by holdstale).
      const until = T.isOnHold(t) ? T.holdUntilState(p, t) : null;
      // kosmos#10951: an outside event is not a moment, so it is said as what the hold waits for.
      /* kosmos#10951 review 6: an agent's event words are quoted (a " folded to '), so a colon in them cannot read as the end
         of the condition and the start of another hold's words. */
      const waits = !until ? '' : until.kind === 'event' ? ', waiting for "' + String(until.words).replace(/"/g, "'") + '"'
        // kosmos#10958: and its date to ask again, or that it has passed (as the task list says it)
        + (until.at ? (until.met ? ', its date to ask again (' + until.at + ') has passed' : ', to be asked about again at ' + until.at) : '')
        : ' until ' + until.words;
      if (person) return ' [on hold' + waits + ': the person parked it; do not start it]';
      // Review 1: an agent's pause is lifted on the screen (no verb resumes one), so say so rather than "taken off hold".
      // Review 2: held AND paused needs both undone, so both are named.
      if (isPaused(p) && T.isOnHold(t)) return ' [on hold: the project is paused and the task is on hold; do not start it until both are lifted]';
      if (isPaused(p)) return ' [on hold: the project is paused; do not start it until your person resumes it]';
      // kosmos#7788 review 4: an agent's hold that waits on its person says so, and what lifts it.
      if (T.isOnHold(t) && t.onHoldForPerson === true) return ' [on hold' + waits + ', waiting on your person: do not start it until they answer and it is taken off hold. When you ask them, name task ' + Number(t.number) + ', so Kosmos shows them you asked' + (p.id && !t.repeat && !t.onHoldToldAt && !t.onHoldLastToldAt ? `; if you already asked them directly without naming it: \`${cliShown} task told ${oneLine(String(p.id))} ${Number(t.number)}\`` : '') + ']';
      return ' [on hold' + waits + ': do not start it until it is taken off hold]';
    };
    /* kosmos#9176: a task marked built by the person (builtFreesAll) or by this agent (builtWho) is listed with a mark.
       Another holder's mark alone leaves it unmarked. A hold or a paused project is named first (held, as #5864). */
    // kosmos#9177: the shared rule (tasks.builtFor), the one the Assigner reads.
    const built = (t) => (typeof t.builtAt === 'string' && t.builtAt && require('./tasks').builtFor(t, sessionName)
      ? (t.repeat
        // kosmos#10696 part 3 review 1: on a repeating task the mark is its one-off part's; the runs are still this agent's.
        ? (p.id ? ` [built: its one-off part waits for the person; its runs go on, record each with \`${cliShown} task ran ${oneLine(String(p.id))} ${Number(t.number)}\`]` : ' [built: its one-off part waits for the person; its runs go on]')
        : p.id ? ` [built: done and waiting; \`${cliShown} task show ${oneLine(String(p.id))} ${Number(t.number)}\` has the rest]` : ' [built: done and waiting]') : '');
    /* kosmos#10725: a repeating task whose last build the person accepted (kosmos#10704) reads as accepted, not as not built,
       so its holder does not redo the build: the mark is off and the runs go on. Only while it stays open and unmarked (a
       new mark reads as built; taking that mark off drops the accept, tasks.clearBuilt; a close ends the repeat, so a reopen
       never reads it). It starts with "built", so a title that copies it is quoted by markwords like any built mark, and it
       tells no holder not to build: a part added after the accept is that holder's work all the same (review 1). */
    const accepted = (t) => (t.repeat && !(typeof t.builtAt === 'string' && t.builtAt) && !require('./tasks').progressOf(t).closed
      && typeof t.buildAcceptedAt === 'string' && Number.isFinite(Date.parse(t.buildAcceptedAt))
      // Review 2: and under the rule it has now. A rule set (or changed) after the accept is a new life: removing the rule
      // or closing deletes repeat but not the stamp, so a rule set again later must not revive the old accept.
      && !(Date.parse(t.repeatSetAt || '') > Date.parse(t.buildAcceptedAt))
      ? (p.id ? ` [built and accepted: your person accepted its last build; its runs go on, record each with \`${cliShown} task ran ${oneLine(String(p.id))} ${Number(t.number)}\`]`
        : ' [built and accepted: your person accepted its last build; its runs go on]') : '');
    /* kosmos#9179: a task's own words cannot pass for a mark of the board's: a title that uses a mark word at all is
       printed quoted, said to be the task's own words, so its words never end the line in a forged mark (the rule, its
       folding and its stated residual are in engine/markwords.js, which the task list is meant to share, #9188). A
       webhook task is already quoted by forAgent (#1307), so it is not quoted twice. */
    const words = (t) => {
      const w = oneLine(require('./tasks').forAgent(t));
      if (t && t.addedVia === 'webhook') return w;
      const mw = require('./markwords');
      return mw.usesMarkWord(w) ? mw.quoteOwnWords(w) : w;
    };
    return [head, ...mine.map((t) => `  - task ${Number(t.number)} of ${oneLine(p.name)}: ${words(t)}${held(t) || built(t) || accepted(t)}`)].join('\n');
  });
  const rules = blockRules(sessionName, cliShown);
  return [
    '## Your projects',
    '',
    ...rules.intro,
    '',
    ...lines,
    ...(any ? ['', ...rules.tasks] : []),
    ...(sessionName ? ['', ...rules.member] : []),
  ].join('\n');
}

/* The block's standing rules, the part kosmos#5320 compares (rulesChangedIn). NOT included: the commands taught on each
   project's own lines (post, its tasks, --parent, --who me), which carry the project's id, so a change to those owes
   no re-read. */
function blockRules(sessionName, cliShown) {
  return {
    intro: [
      'Kosmos records which projects you are on, and the folder it has recorded for each, on this computer.',
      /* #4927: an agent in a sandbox sees this computer's folders under its own mounts, whose names can change; Kosmos
         cannot see those, so it says how to find the folder there. Review 1: the heading names the RECORDED folder, so it
         does not certify a path that may have moved since (the section is not re-checked against the disk on purpose:
         a drive coming and going would rewrite every agent's file). */
      'If you work in a sandbox that shows this computer\'s folders under other paths (mount names can change between',
      'sessions), find a project\'s folder there by the folder\'s own name, the last part of its path (it can differ',
      'from the project\'s name).',
    ],
    tasks: [
      'The indented lines are tasks written down for you. When you take one up,',
      'report it as "task <number> of <project>": the number alone is ambiguous',
      'when you are on two projects.',
      // kosmos#8948 part 1: these lines are rewritten when a task changes, but a write can fail; the live list decides.
      `If these lines ever disagree with \`${cliShown} task list <project-id> --mine\`, the live list is right.`,
      /* #3951: the only way a task reaches the Tasks page's "Built but waiting" tile. Taught here, beside the tasks
         it applies to, and re-spliced on every membership change so existing agents learn it too. */
      `When you have built one and it is waiting to be released or checked, mark it:`,
      `\`${cliShown} task built <project-id> <task-number> "what is left"\`. Closing the task clears the mark.`,
      // #6330: the note now reaches people, so say who.
      `The note is typed to the task's other assignees and to the holders of the nearest held task above it, unless a closed task comes first; the command prints who was told.`,
      /* kosmos#10147: a task that turned out not to be needed was being marked built "with a note that it was withdrawn",
         because the two closing states for it (#6923, #8301) were never taught here. */
      `A task that turns out not to be needed is closed, never marked built: \`${cliShown} task close <project-id> <task-number> --replaced-by <other-number>\``,
      'when another task, older or newer, already covers it, or `--not-run` when nothing does.',
      // kosmos#11206 item 3
      'One that was delivered and whose use has passed is closed with `--no-longer-needed`: it still counts as done.',
    ],
    /* #4771 (Josh's 0.7.15 report): a pause the person asked for in the room never reached the Prompter, so an agent
       held every task by hand. Taught to every member, not only those holding tasks (review 1: a coordinator with no
       tasks is the likeliest to be asked). Resuming is the person's, on the screen, so no verb for it exists. */
    member: [
      `When your person asks to pause a whole project, pause it: \`${cliShown} project pause <project-id>\`.`,
      'Nobody is then nudged about its tasks or handed them, and the room is told you paused it (unless it already was).',
      'It is resumed on the screen, by your person: do not resume it yourself; if they ask you to, tell them to press',
      'Resume beside the project\'s name, at the top of its page.',
      /* kosmos#5320 part 2: an agent unsure whether its person means the whole project asks, and points at the one-click
         control (#5391) instead of guessing. "The same place they asked": the request can come in the room or
         directly. The Pause pointer is given while asking (afterwards the button reads Resume). */
      'If you cannot tell whether your person means the whole project, ask them in the same place they asked, and tell',
      'them they can also press Pause beside the project\'s name, at the top of its page. When they answer: if they',
      'pressed it, nothing more is needed; if they say yes, pause it; if they want nothing paused, leave it as it is; if',
      `they mean only some tasks, put those on hold: \`${cliShown} task hold <project-id> <task-number>\`.`,
      /* kosmos#8236: the people who set up test boards are agents. */
      'When your person asks for a test project, or you set up a project only to test Kosmos, mark it so its agents do only',
      `what they are asked: \`${cliShown} project test <project-id> on\`. Turn it off when the test is over: \`... off\`.`,
      /* kosmos#7788: a hold that waits on the person joins what is waiting on them. */
      'When a task cannot go on until your person decides or does something only they can, put it on hold for them:',
      `\`${cliShown} task hold <project-id> <task-number> --because "<what you need from them>" --for-you\`. It then shows`,
      'in what is waiting on them.',
      /* kosmos#8395: an answer suggested beside the question lets the person answer in a word. */
      'If you know the answer you would give, add it: `--suggest "<your answer>"`. It shows beside your question, so they',
      'can answer in a word.',
      /* kosmos#10496: a wait with no natural end (on the person, or on someone outside Kosmos) needs a date that makes it
         come due, or it sits as quietly in week three as on day one. The condition exists since #7180; agents were never
         told of it here. */
      'When a hold has no natural end, give it a date to ask again: `--until <date>` (like 2026-12-15, which is midnight',
      'UTC, or 2026-12-15T15:00Z for a time). When it passes, Kosmos asks you whether it should still wait.',
      /* kosmos#10951: an outside event can be named. kosmos#10958: with a date to ask again too, if one is given. */
      'When it waits on something outside Kosmos you can name (a PR merging, a reply), `--until-event "<what it waits for>"`',
      'shows it as what the hold waits for. Kosmos cannot see that happen, so it never says it has. Add `--until <date>`',
      'to be asked on that date whether it should still wait.',
      /* kosmos#11384 (feedback, two installs): an agent watching CI had no way it knew of to show it was still checking,
         so it posted a message each time. Holding again already stamps the hold as confirmed (kosmos#8271) and the board
         shows when; the same command matters, since a hold call with no condition replaces the condition. */
      'Each time you check on such a wait and it should go on, run the same hold command again, with all the same options',
      '(a later `--until` once that date has passed): the board then shows when you last confirmed it, so the person sees',
      'you are still checking. A hold waiting on the person (`--for-you`) does not show it, and once the person has made a',
      'hold theirs, holding it again does not move the time, and only they can change what it waits for.',
      /* kosmos#9096 item 3 (an agent's feedback, 11-25): a "thanks, nothing needed" note arrived with the usual answer
         command, which costs a round trip. --no-reply exists on both (#2908, #7893) and is never
         inferred from the words, so the sender is taught it where it writes the closing note. kosmos#11665: a task
         message takes it too, so a confirmation in a task ("done", "got it") stops asking its reader for an answer. */
      'When a post or message only closes a thread (thanks, nothing needed), put --no-reply first:',
      `\`${cliShown} post --no-reply <project-id> ...\`, \`${cliShown} msg --no-reply <agent> ...\` or`,
      `\`${cliShown} task message --no-reply <project-id> <task-number> ...\`. It arrives marked no reply`,
      'requested: it still reaches whoever it names, but nobody is asked to answer it, so name only who must see it.',
      /* kosmos#9240: delivery-check probes, even marked, still landed in the receiver's pane and cost it a turn (this
         rule above used to name a delivery test too). The receipt already exists (msg --status, #8961), so the check
         sends nothing, and a not-read-yet answer is no reason to send again. --status reads direct messages only; a room
         post's own command already says whom it woke or reached (install/kosmos, the "Posted to" lines).
         kosmos#9243: "Kosmos cannot tell" (msgstatus's own answer) is no reason either; with nothing to send yet, agent
         list shows each agent's state; a post that did not reach everyone says what happened (could not post, or still delivering). */
      'Do not send a test message to see if your direct messages reach someone: send the real one, then run',
      `\`${cliShown} msg --status <id>\` with the id your send printed. It says whether it reached them and, when Kosmos`,
      'can tell, whether they read or answered it; that they have not read it yet, may read it later, or that Kosmos',
      'cannot tell, is no reason to send it again. With nothing real to send yet, there is no test message to send:',
      `\`${cliShown} agent list\` shows each agent's state now. A room post needs no test either: the post command says`,
      'whom it reached, or what happened to it.',
      /* #5300: every member showed its agent's one role (five Project Managers on one project). */
      '',
      `Say in a few words what you do on each project, so \`${cliShown} project show <project-id>\` lists it beside you:`,
      `\`${cliShown} project role <project-id> "what you do here"\` (${ROLE_HERE_MAX} characters at most, as its help says; an empty "" clears it).`,   // kosmos#10698
      /* #7429: say what the role changes, in the forms reviewOnlyHere matches. */
      'If you only review on a project, make that the whole role: "reviewer", "code reviewer", "QA", "review only" or',
      '"QA only", nothing more. Then the automatic Assigner hands you none of that project\'s tasks; your person still can.',
      /* kosmos#9837 (a user's feedback): a room was asked for work in a tool no member reached, and nobody said so.
         Three short lines: the boot file is near its size canary. It names the command and never this computer's
         connections (engine/connections.test.js). */
      '',
      `When a request in a room needs an outside tool, run \`${cliShown} project show <project-id>\`: it names what is`,
      'connected on this computer and what each member loads. Hand the request to a member listed with the tool, by name',
      'in the room. If it is listed for nobody and nobody has asked yet, ask the room who has it; if nobody does, say so.',
    ],
  };
}

/* kosmos#5320: does the new block carry a standing rule the old block did not, or a changed hold on a task it already
   listed? `oldText` and `newText` are the file before and after the write. Only added rules count: a rule taken out
   needs no re-read, except a project's test-project line (kosmos#8236), whose removal lifts a limit. False when there was no block (joining is announced by its own line, membershipLine) or none is
   left (nothing to read). A task arriving or closing is not a change here (the agent's own task close changes those
   lines). A pause or hold set or lifted is (on the screen, or by an agent; every form held() prints, kosmos#9187): the
   room is not told of a screen pause, so the re-read is how a running agent learns it. The tasks rules count only when the old block listed a task in today's spelling
   (`task <n> of`, #779): a first task is announced where it is assigned. */
function rulesChangedIn(oldText, newText, sessionName) {
  if (!sessionName) return false;
  const oldAt = findBlock(oldText || '');
  const newAt = findBlock(newText || '');
  if (!oldAt || oldAt.ambiguous || !newAt || newAt.ambiguous) return false;
  const old = String(oldText).slice(oldAt.start, oldAt.end).replace(/\r\n/g, '\n');   // kosmos#9466: a Windows editor's line ends are not a changed rule
  const now = String(newText).slice(newAt.start, newAt.end);
  const TASK_LINE = /^ {2}- task \d+ of /m;
  // kosmos#10451: the command may be spelled either way (the full path, or the bare word where this agent runs the same
  // file), and a change of spelling alone is not a changed rule: a piece counts as there when either spelling is.
  const spellings = [blockRules(sessionName, kosmosCliShown()), blockRules(sessionName, 'kosmos')];
  // One way only (see spellingOnly): a piece now in the full spelling that the old block had only in the bare one is a
  // change, because the bare word stopped being safe for this agent.
  const inText = (text, key, i) => text.includes(spellings[i][key].join('\n'));
  const has = (text, key) => inText(text, key, 0) || inText(text, key, 1);
  const keys = ['intro', 'member'];
  if (TASK_LINE.test(old)) keys.push('tasks');
  if (keys.some((k) => has(now, k) && !(has(old, k) && !(inText(now, k, 0) && !inText(old, k, 0))))) return true;
  // kosmos#8236: a project in both blocks that became, or stopped being, a test project is read again, as a pause or a
  // resume is told. Per project (review 3): joining or leaving a test project is announced by its own line, not here.
  const wasTest = testProjectsOf(old);
  for (const [project, test] of testProjectsOf(now)) if (wasTest.has(project) && wasTest.get(project) !== test) return true;
  const holds = holdsOf(old);
  for (const [task, marks] of holdsOf(now)) {
    const had = holds.get(task);
    if (had && had.length === marks.length && had.join('\n') !== marks.join('\n')) return true;
  }
  return false;
}

/* kosmos#8236: a block's project name lines -> whether the line under each is the test-project line. A name line can be
   shared (two projects with one name and folder); such a key is left out, so it is never compared. */
function testProjectsOf(block) {
  const out = new Map();
  const seen = new Set();
  const lines = String(block).split('\n');
  lines.forEach((line, i) => {
    if (!/^- \*\*/.test(line)) return;
    if (seen.has(line)) { out.delete(line); return; }
    seen.add(line);
    out.set(line, lines[i + 1] === '  - ' + TEST_PROJECT_LINE);
  });
  return out;
}

/* A block's task lines as "task <n> of <project>" -> the sorted hold markers on lines with that key ('' for none), so a
   task reworded in the same write is still the same task. A key can be shared (two projects with one name, or a name
   containing ": "), so the markers are a list, compared only when both blocks have as many (a task arriving or closing
   under a shared key is not a hold change). blockBody appends the marker last. */
function holdsOf(block) {
  const out = new Map();
  for (const line of String(block).split('\n')) {
    const task = /^ {2}- (task \d+ of .*?): /.exec(line);
    if (!task) continue;
    /* kosmos#9187: every hold mark held() prints, not only the plain one: "[on hold: ...]", "[on hold until <what it
       waits for>: ...]" (#7180) and "[on hold, waiting on your person: ...]" (#7788). Matching only the first meant a
       hold that waits, or one that waits on the person, set or lifted on a task an agent holds owed it no re-read. */
    // kosmos#11859: the task told clause carries the command's spelling, which alone is not a changed rule (#10451), and
    // its path may hold a "]": strip it before reading the mark.
    const m = / \[on hold(?:[:,]| until )[^\]]*\]$/.exec(line.replace(/; if you already asked them directly without naming it: `[^`]*`/, ''));
    out.set(task[1], [...(out.get(task[1]) || []), m ? m[0] : ''].sort());
  }
  return out;
}

/* Exact to permit (#3932 shares it with tellAgent): our card for this exact name, or null. A roster
   that is not a list is "could not look", which is not permission. */
function ourCard(sessionName, roster) {
  return Array.isArray(roster) ? (roster.find((a) => a && a.sessionName === sessionName && a.isNamedOurs === true) || null) : null;
}
function heldExactly(sessionName, roster) {
  return module.exports.ourCard(sessionName, roster) !== null;
}

/**
 * Write the managed block into one agent's instruction file.
 *
 * ⚠️ Goes through `instructions.read` and `instructions.write` rather than
 * touching the file, and that is not tidiness. That module refuses to replace a
 * file its own reader would not show, refuses an edit made while an editor was
 * open, contains the path three separate ways, and derives staleness. Writing
 * the file here would be a second derivation of the most dangerous write in the
 * product, and two derivations of one question is this codebase's worst habit.
 *
 * ⚠️ NEVER THROWS. A membership that is recorded but could not be announced is
 * a real, common state — `claudebot`, the fleet's own PM, has no worker folder
 * at all on this machine, measured 2026-08-11 — and it must be reportable
 * rather than fatal. Recording membership and telling the agent are two
 * different acts, and the second one failing must not undo the first.
 */
function tellAgent(sessionName, projects, roster, { refresh = false } = {}) {
  try {
    // ⚠️ EXACT MATCH TO PERMIT, and this gate was MISSING while every sibling
    // route that touches an instruction file has one. `instructions.fileFor`
    // resolves through `store.safeKey`, which lowercases and strips everything
    // outside [a-z0-9_-] -- so ANY spelling that normalises to a real agent
    // wrote that agent's boot file. Measured: putting `An.gel` on a project
    // rewrote the real `angel`'s CLAUDE.md, while the screen said "we cannot
    // see this agent on this computer right now" AND "Kosmos told it where
    // this folder is" about the same row. This repo has fixed this exact shape
    // once before, on the profile route: LOOSE TO NOTICE, EXACT TO PERMIT.
    //
    // A roster of `null` means the caller could not look, which is not
    // permission -- it refuses, and says so, rather than writing on a guess.
    // ⚠️ `isNamedOurs` TOO, not just the name. `paneRoster` returns one entry
    // per session for EVERY pane on the machine, including a plain
    // `tmux new -s notes` shell -- so a session that merely shares a name was
    // enough permission to rewrite that agent's boot file. Remove gates the
    // equivalent destructive action on exactly this flag, and the status engine
    // states the rule outright: every read keyed on a pane name needs it.
    if (!module.exports.heldExactly(sessionName, roster)) {
      return {
        state: TOLD.COULD_NOT,
        /**
         * ⚠️ THREE WORLDS REACH THIS RETURN, and only one of them is "not
         * there": an unreadable roster, a name held by something we will not
         * vouch for, and a name nothing holds. `isNamedOurs !== true` is the
         * second one, and it is the case the gate was written for. One
         * sentence covering all three said the name was not found, which is
         * false on that half. Split, in `addressable`'s words, so each arm is
         * true of its world.
         */
        because: !Array.isArray(roster)
          ? 'we could not check which agents are running'
          : roster.some((a) => a && a.sessionName === sessionName)
            ? 'something is running under this name, but we cannot tell that it is this agent'
            : 'we could not find an agent with exactly this name on this computer',
      };
    }
    const current = instructions.read(sessionName);
    // ⚠️ Asks the reader's OWN structured verdict rather than re-deriving one.
    // `editable` is false for a file that exists but cannot be safely replaced —
    // a symlink, an oversized file, a mode-000 file — and the reader returns
    // `text: ''` for all of them. Splicing a block into that empty string and
    // saving it would replace somebody's real instructions with our block and
    // nothing else. `instructions.write` refuses this too; checking here as well
    // means the refusal arrives as a reportable verdict instead of an exception
    // that has to be pattern-matched.
    if (!current.exists && !current.editable) {
      return { state: TOLD.COULD_NOT, because: current.because || 'it keeps its instructions somewhere we cannot safely change' };
    }
    // ⚠️ We do not INVENT a boot file. An agent with no instruction file got
    // one containing nothing but our block -- so it booted from a file this
    // product made up, saying nothing about its job, and the instruction editor
    // flipped from "there is no instruction file for this one yet" to showing
    // our note as the agent's entire instructions. Writing the most powerful
    // file in the product for something nobody asked for is not ours to do.
    if (!current.exists) {
      return {
        state: TOLD.COULD_NOT,
        because: 'it has no instructions file yet, and we will not create one',
      };
    }
    // ⚠️ Two complete blocks in one file: we cannot tell which is ours, so we
    // say so rather than overwrite a span of somebody's file on a guess.
    const found = findBlock(current.text || '');
    if (found && found.ambiguous) {
      return {
        state: TOLD.COULD_NOT,
        because: `its instructions contain ${found.pairs} Kosmos project blocks, so we cannot tell which is ours and did not change anything`,
      };
    }
    /* kosmos#9466: a board-start refresh only brings a block that is already there current. It never adds one, and never
       adds a PROJECT to one: a membership whose write failed is the retry's to write (retellMember), which types its line
       only for a project its own write added. A block whose projects cannot be read is an older format: refreshed, unless
       a project's last write for this agent is known to have failed (and then never quiet: what failed may be news to it). */
    const failed = refresh && projects.some((p) => ((p.told || {})[sessionName] || {}).state === TOLD.COULD_NOT);
    if (refresh) {
      const ids = projects.map((p) => p.id).filter((id) => id != null);
      const listed = projectsInBlock(current.text, ids).length === ids.length || (!failed && blockUnreadable(current.text, ids));
      if (!found || !listed) return { state: TOLD.TOLD, because: null, changed: false, added: [] };
    }
    // ⚠️ An agent on NO projects gets the block REMOVED, not replaced with a
    // note saying it is on none. Removing a project must not leave residue in
    // somebody's instruction file, and "Kosmos has not put this agent on a
    // project yet" sitting in a boot file forever is residue.
    const withProjects = projects.length
      ? spliceBlock(current.text || '', blockBody(projects, sessionName))
      : removeBlock(current.text || '');
    // The colleagues block heals on EVERY event that writes this file
    // (here, and you.js's tellAgent -- an agent on no project still gets
    // About-you writes, and "piggyback on the one write" undercounted the
    // writers). It is spliced at birth and nothing else refreshed it, so
    // a corrected command (the PATH fix) would otherwise reach only
    // newborn agents. The heal itself is in healColleagues below.
    // A refresh writes the section and nothing else: a heal is never quiet (#6180), and a refresh can be.
    const next = refresh ? withProjects : healColleagues(withProjects, sessionName, { towardBareOnly: true });
    if (next === current.text) return { state: TOLD.TOLD, because: null, changed: false, added: [] };
    /* Why, in the reader's words, for the stale marker (#323): the projects
       changed, or only the colleagues list was healed. Never the two fused. */
    const why = withProjects !== (current.text || '')
      ? (projects.length
        ? refresh ? WROTE_WHY.refreshed : WROTE_WHY.on(andList(projects.map((p) => oneLine(p.name))))
        : WROTE_WHY.off)
      : WROTE_WHY.colleagues;
    /* #6180 (Josh, 10-14): an agent need not be on a project, so being taken off its last one is never a warning: the
       write is marked quiet and the board draws no stale triangle for it (it still re-reads at its next restart). */
    // kosmos#10451: a write that only respells the command is quiet (no warning mark, no re-read owed).
    const respelled = spellingOnly(current.text, next);
    let quiet = respelled;
    const rulesChanged = rulesChangedIn(current.text, withProjects, sessionName);
    if (refresh && !respelled) {
      try { quiet = !failed && refreshIsQuiet(rulesChanged, toldOverride(instructions.staleness(sessionName, undefined, (module.exports.ourCard(sessionName, roster) || {}).session), sessionName)); } catch { quiet = false; }   // cannot tell: not quiet
    }
    if (why === WROTE_WHY.off && !respelled) {
      try { quiet = offWriteIsQuiet(why, toldOverride(instructions.staleness(sessionName), sessionName)); } catch { quiet = false; }   // cannot tell: not quiet
    }
    instructions.write(sessionName, next, current.version, undefined, { who: 'kosmos', because: why, ...(quiet ? { quiet: true } : {}) });
    /* `changed` is about the PROJECTS half only: a colleagues heal rewrites the
       file without the agent's project world moving, and speaking to a running
       agent about that would be noise (#304). */
    /* `added`: the projects this write put in the block that were not in it before (#3923). A
       retry must announce only these: `changed` is true for ANY edit of the block, including one
       that adds some other project or takes one out. */
    const ids = projects.map((p) => p.id).filter((id) => id != null);
    const had = projectsInBlock(current.text, ids);
    // An older-format block whose projects cannot be read: nothing is claimed as new (announcing a
    // project the agent has been on for weeks is worse than saying nothing).
    const added = blockUnreadable(current.text, ids) ? [] : projectsInBlock(next, ids).filter((id) => !had.includes(id));
    return { state: TOLD.TOLD, because: null, changed: withProjects !== (current.text || '') && !spellingOnly(current.text, withProjects), added,
      rulesChanged };
  } catch (err) {
    // ⚠️ A length refusal is OUR doing here, not the person's. Taking our block
    // back out can push a file under the editor's minimum, and forwarding that
    // module's sentence verbatim told somebody to "say what this agent is for
    // in at least 20 characters" about a shortening they did not perform.
    const raw = (err && err.message) || '';
    return {
      state: TOLD.COULD_NOT,
      because: /cannot be this short/.test(raw)
        ? 'taking this out would leave its instructions almost empty'
        : (/larger than an instruction file should be/.test(raw)
          // Same reason as the length case above: the file was already at the
          // limit, and telling somebody their file is too big for a write they
          // did not ask for aims the complaint at the wrong person.
          ? 'its instructions are already at the size limit'
          : tellWriteBecause(raw)),
    };
  }
}

/* #3923: the writer's refusals are worded for the person at the instruction EDITOR ("reload
   before saving", "open it by hand"). Here nobody opened anything: Kosmos was writing on their
   behalf, and those words reached the project notice as instructions nobody could follow. The
   same facts in this module's own voice, so every screen that reads the verdict says them right. */
const TELL_WRITE_BECAUSE = [
  // Somebody saved the file between our read and our write: nothing was lost and a retry reads it fresh.
  [/changed since you opened them/, 'its instructions changed while we were writing to them'],
  [/cannot safely replace/, 'it keeps its instructions somewhere we cannot safely change'],
  [/there is no agent by that name to write to|that is not a folder/, 'it has no folder of its own on this computer yet'],
  [/could not be saved/, 'we could not write to its instructions'],
];
function tellWriteBecause(raw) {
  const hit = TELL_WRITE_BECAUSE.find(([re]) => re.test(String(raw || '')));
  return hit ? hit[1] : (raw || 'we could not write to its instructions');
}

/**
 * Heal a drifted colleagues block in place; NEVER introduce one.
 *
 * Shared by every ENGINE writer into an agent's instruction file (this
 * module's tellAgent and you.js's), so a projectless agent still heals on
 * an About-you write. The person's own instructions PUT deliberately does
 * NOT heal: their text is verbatim by design. Heal-only: spliceBlock APPENDS when the markers are
 * absent, which would grow an adopted agent's file nobody asked us to
 * grow, so a file without the markers (or with an ambiguous pair) comes
 * back byte-identical. Callers keep their own equality short-circuit, so
 * a no-drift file is never rewritten (protecting the one-deep .previous
 * undo).
 */
/* kosmos#10451: true when the only change from a to b is the kosmos command respelled from its full path to the bare
   word (where the agent runs the same file), in some or all of the places it is taught (a writer heals only its own
   block). Such a write is quiet and owes no re-read: the agent's copy still runs the same program. ONE WAY ONLY: a
   change back to the full path is made because the bare word stopped being safe (another kosmos on that agent's PATH),
   so the running agent must re-read it, and this answers false: b must have FEWER full spellings than a. */
function spellingOnly(a, b) {
  const before = String(a == null ? '' : a);
  const after = String(b == null ? '' : b);
  if (before === after) return false;
  const full = kosmosCliShown();
  if (full === 'kosmos') return false;
  // Only where the path stands as the command (a verb follows it): a folder or name that merely holds it is content.
  const fulls = (t) => t.split(full + ' ').length - 1;
  if (fulls(after) >= fulls(before)) return false;   // toward the bare word only
  return before.split(full + ' ').join('kosmos ') === after.split(full + ' ').join('kosmos ');
}

/* kosmos#10451: the region of one marked block, or '' (none, or ambiguous). */
function blockText(text, start, end) {
  const t = String(text == null ? '' : text);
  const at = findBlock(t, start, end);
  return !at || at.ambiguous ? '' : t.slice(at.start, at.end);
}

/* kosmos#10451: true when this agent's projects block holds one of its taught rules in the bare spelling (the exact
   lines blockRules renders, so a project or task title that mentions a command is not mistaken for one). */
function projectsTeachBare(text, sessionName) {
  const full = kosmosCliShown();
  if (full === 'kosmos') return false;
  const region = blockText(text, BLOCK_START, BLOCK_END);
  if (!region) return false;
  const bare = blockRules(sessionName, 'kosmos');
  const fullRules = blockRules(sessionName, full);
  return Object.keys(bare).some((k) => {
    const b = bare[k].join('\n');
    return b !== fullRules[k].join('\n') && region.includes(b);
  });
}

/* kosmos#10451: true when the colleagues block holds a line of its body in the bare spelling, compared line for line
   with the full-path body (whose quoted arrival header says "run: kosmos msg --in-reply-to" in either spelling). */
function colleaguesTeachBare(text) {
  const full = kosmosCliShown();
  if (full === 'kosmos') return false;
  const mm = messagesBlock();
  const region = blockText(text, mm.START, mm.END);
  if (!region) return false;
  const fullBody = mm.blockBody();
  const fullLines = new Set(fullBody.split('\n'));
  const lines = new Set(region.split('\n'));
  return fullBody.split(full + ' ').join('kosmos ').split('\n').some((l) => l.trim() && !fullLines.has(l) && lines.has(l));
}

/* kosmos#10451: true when an agent's file still teaches the bare word in a Kosmos-written block (projects or colleagues)
   while the bare word is no longer this agent's spelling: only such an agent is rewritten by respellEveryone, so its
   timer is a respelling and never a general refresh. */
function holdsBareWhereUnsafe(sessionName) {
  if (kosmosCliShown() === 'kosmos' || kosmosCliShownFor(sessionName) === 'kosmos') return false;
  let text = '';
  try { const cur = instructions.read(sessionName); text = cur.exists ? String(cur.text || '') : ''; } catch { return false; }
  return projectsTeachBare(text, sessionName) || colleaguesTeachBare(text);
}

/* kosmos#10451: the colleagues block of one agent's file, healed and written (quiet when only respelled toward the bare
   word). For respellEveryone; the writers that heal it on their own way (tellAgent, you, policy) keep doing so. */
function healColleaguesFile(sessionName, roster) {
  try {
    if (!heldExactly(sessionName, roster)) return { state: TOLD.COULD_NOT, because: 'we could not find an agent with exactly this name on this computer', changed: false };
    const current = instructions.read(sessionName);
    if (!current.exists) return { state: TOLD.TOLD, because: null, changed: false };
    const next = healColleagues(current.text || '', sessionName);
    if (next === current.text) return { state: TOLD.TOLD, because: null, changed: false };
    const respelled = spellingOnly(current.text, next);
    instructions.write(sessionName, next, current.version, undefined, { who: 'kosmos', because: WROTE_WHY.colleagues, ...(respelled ? { quiet: true } : {}) });
    return { state: TOLD.TOLD, because: null, changed: !respelled };
  } catch (err) {
    return { state: TOLD.COULD_NOT, because: String((err && err.message) || 'we could not write to its instructions'), changed: false };
  }
}

/* kosmos#10451: the bare `kosmos` stopped being safe for some agent (clipath.onBareWithdrawn), so every agent's projects
   section and colleagues block are rewritten now, not at the next unrelated sync, and each agent whose copy changed is
   owed a re-read of that section through `owe(verdicts, section)` (the board passes instructionRereadOweEach). Never
   throws. */
function respellEveryone(roster, owe) {
  let projectsDone = [];
  const holding = new Set();
  if (Array.isArray(roster)) {
    for (const a of roster) if (a && a.sessionName && a.isNamedOurs === true && holdsBareWhereUnsafe(a.sessionName)) holding.add(a.sessionName);
  }
  try { projectsDone = holding.size ? refreshBlocks(roster, holding) : []; } catch { projectsDone = []; }
  const colleagues = [];
  if (Array.isArray(roster)) {
    for (const a of roster) {
      if (!a || !a.sessionName || a.isNamedOurs !== true || !holding.has(a.sessionName)) continue;
      colleagues.push({ agent: a.sessionName, ...healColleaguesFile(a.sessionName, roster) });
    }
  }
  if (typeof owe === 'function') {
    try { owe(projectsDone, 'projects'); } catch { /* the files are right; only the line is lost */ }
    try { owe(colleagues, 'colleagues'); } catch { /* likewise */ }
  }
  return { projects: projectsDone, colleagues };
}

/* kosmos#10451 { towardBareOnly }: the ordinary writers (tellAgent, you, policy) never respell the command BACK to its
   full path; that is respellEveryone's alone, which owes the colleagues re-read their own section names would lose
   (their debt is for their section, whose fingerprint did not move). Every other heal goes through as before. */
function healColleagues(text, sessionName, opts) {
  const mm = messagesBlock();
  const at = findBlock(String(text == null ? '' : text), mm.START, mm.END);
  if (!at || at.ambiguous) return text;
  const healed = spliceBlock(text, mm.blockBody(sessionName), mm.START, mm.END);
  // A block that teaches the bare word to an agent for whom it is no longer safe is left to respellEveryone (alone, or
  // with other changes), which owes the colleagues re-read; these writers would owe their own section, and the agent
  // would keep the bare word. An agent still on the bare word, or a block that never taught it, heals as before.
  if (opts && opts.towardBareOnly && healed !== text && colleaguesTeachBare(text) && kosmosCliShownFor(sessionName) !== 'kosmos') return text;
  return healed;
}

/**
 * Tell one agent about every project it is on, and record how that went.
 *
 * ⚠️ The verdict is STORED, because it is a claim the screen makes and a claim
 * the screen makes has to survive a page reload. Deriving it live would mean
 * re-writing an instruction file to find out whether we could — the read is
 * cheap, the write is the most dangerous one here.
 */
/* One line typed into a RUNNING agent's pane when its project world changes
   (#141, #143, #304, #305). The file write above is the record; this is the
   only thing that reaches an agent that has already read its file. The line
   carries the name, the folder and the room command (Angel's requirement:
   the agent acts on the line, it does not re-read the file), so acting on it
   needs nothing else. No envelope and no trailer, like the compact command:
   an operator marker on a line no operator wrote would be a lie about who is
   speaking. Delivery states come back as chat.deliver's own; a stopped agent
   answers could_not, which is fine, because the file is its mechanism. */
/* #4927: the folder as the join line names it, read through the board's one folder check (folderState, as the
   project page reads it, so the two never disagree). A folder that is not there (moved, removed, a drive not
   connected) or is a file is said so, never handed over as a path to go and work in. One the board is not allowed to
   read (a locked parent, macOS privacy for the board's own process) IS there, and the agent's window may well read it
   (review 1). The path is this computer's; an agent in a sandbox may see it under another path, which Kosmos cannot
   see (its section of the instructions says how to find it there). Like every folderState read, a synchronous stat. */
function folderSentence(project) {
  if (!project || !project.folder) return '';
  const f = oneLine(project.folder);
  const st = folderState(project.folder).state;
  if (st === FOLDER.READABLE) return ' Its folder on this computer is `' + f + '`.';
  if (st === FOLDER.UNREADABLE) {
    // Review 2: not "on this computer" here: an unreachable drive or a broken parent lands here too.
    return ' Its folder is recorded as `' + f + '`, but Kosmos could not check it just now, so check that you can open it before you work in it.';
  }
  return ' Its folder `' + f + '` is not on this computer right now (moved, removed, or on a drive that is not connected), so ask your person where it is before you work in it.';
}
/* kosmos#10066: `told` is the instructions write's verdict for this agent, when the caller has it. Only a told verdict
   wrote a "Your projects" section; for any other (an agent with no instructions file, say) the line names none, and
   gives the command that shows the project again, since nothing in its instructions will after a restart. */
function membershipLine(project, kind, sessionName, { told } = {}) {
  /* A verdict of "not tried" is no verdict: describe() fills it in for a member with no stored one, and nothing is
     known then about what the agent's instructions hold. It reads as a caller that passed none. */
  if (told && told.state === TOLD.NOT_TRIED) told = undefined;
  const name = oneLine((project && project.name) || 'a project');
  if (kind === 'left') {
    return 'Kosmos took you off the project "' + name + '". Do not post to its room any more'
      + (!told || told.state === TOLD.TOLD ? '; your instructions no longer list it.' : '.');
  }
  /* #3923: a Try again that finally wrote the project into the file. The join line may already
     have been typed when the agent was added (the add path types it whatever the write did), so
     this says what is newly true, that the instructions now list it, rather than announcing the
     join a second time (#304). */
  if (kind === 'listed') {
    const lfolder = folderSentence(project);
    const lroom = project && project.id
      ? ' Post to the room (the person can read every post, so answer them plainly with no name in front; it wakes only the agents it addresses: start with \'YourName -> Name:\', @-name them, or use @all) with: ' + kosmosCliShownFor(sessionName) + ' post ' + oneLine(String(project.id)) + ' "your message".'
      : '';
    return 'Your instructions now list the project "' + name + '".' + lfolder + lroom;
  }
  /* #5340: the person pointed the project at its folder's new place. */
  if (kind === 'moved') {
    return 'The project "' + name + '" now uses its folder at `' + oneLine(String((project && project.folder) || '')) + '`. Work there from now on.';   // review 3: no claim about its file, which may not have been updated
  }
  if (kind === 'removed') {
    /* kosmos#10066: as for 'left', only a told verdict took it out of the agent's instructions. */
    return 'The project "' + name + '" was removed from Kosmos.'
      + (!told || told.state === TOLD.TOLD ? ' Your instructions no longer list it; do not post to its room.' : ' Do not post to its room.');
  }
  const folder = folderSentence(project);
  const room = project && project.id
    ? ' Post to the room (the person can read every post, so answer them plainly with no name in front; it wakes only the agents it addresses: start with \'YourName -> Name:\', @-name them, or use @all) with: ' + kosmosCliShownFor(sessionName) + ' post ' + oneLine(String(project.id)) + ' "your message".'
    : '';
  const listed = !told || told.state === TOLD.TOLD;
  return 'Kosmos put you on the project "' + name + '".' + folder + room
    // #2708: no generic "including any tasks" promise here -- the "Your projects"
    // section now states the honest task fact (the tasks, or "No tasks set yet"), so
    // this one-time message just points at it instead of promising a feature the
    // project may have none of.
    + (listed ? ' The "Your projects" section of your instructions has the details.'
      : ' Your instructions do not list it, so after a fresh start you may not have this message: '
        + (project && project.id ? kosmosCliShownFor(sessionName) + ' project show ' + oneLine(String(project.id)) + ' shows the project, its tasks and its members.'
          : kosmosCliShownFor(sessionName) + ' project list shows your projects.'));
}
function speakOfMembership(sessionName, project, kind, roster, { automatic = false, told } = {}) {
  try {
    /* #4588 PR B: a timer's line (the auto-retell) goes through deliverAutomatic, which holds it on an empty shared quota. */
    const send = automatic ? chat.deliverAutomatic : chat.deliver;
    return send(sessionName, membershipLine(project, kind, sessionName, { told }), roster, undefined, undefined);
  } catch (err) {
    return { state: 'could_not', because: String((err && err.message) || 'we could not reach its window') };
  }
}
async function speakOfMembershipAsync(sessionName, project, kind, roster, { told } = {}) {
  try {
    return await chat.deliverAsync(sessionName, membershipLine(project, kind, sessionName, { told }), roster, undefined, undefined);
  } catch (err) {
    return { state: 'could_not', because: String((err && err.message) || 'we could not reach its window') };
  }
}

function syncAgent(sessionName, roster, { byOther = false } = {}) {
  const key = String(sessionName || '');
  const mine = readAll().filter((p) => (p.agents || []).includes(key));
  const verdict = tellAgent(key, mine, roster);
  /* kosmos#5320: an agent reads this file only when its session starts. A write that changed the block's standing rules
     (rulesChanged) owes it a re-read line; a task or membership change owes none by default (a joining or a new task is
     announced by its own line, and an agent's own close is its own doing).
     kosmos#8989: unless someone else made it (`byOther`: the person on the screen, or another agent, such as a manager
     closing a task this agent holds). Then the agent did not see it happen, and kept working from the copy it read at
     its start, still holding the closed task; so any change to the block owes it the re-read. Never fails the write. */
  const owed = verdict && verdict.state === TOLD.TOLD
    && (verdict.rulesChanged === true || (byOther === true && verdict.changed === true));
  if (owed) {
    let ok = false;
    try { ok = require('./instructionreread').oweNow(key, 'projects'); } catch { ok = false; }
    if (!ok) process.stderr.write(`Kosmos updated ${key}'s projects section but could not record that it is owed a re-read; it reads the section at its next start\n`);
  }
  const all = readAll();
  for (const p of all) {
    if (!(p.agents || []).includes(key)) continue;
    // `changed` and `added` describe this one write (#3923), not a standing fact: not stored.
    const { changed: _c, added: _a, rulesChanged: _r, ...stored } = verdict;
    p.told = { ...(p.told || {}), [key]: { ...stored, at: new Date().toISOString() } };
  }
  writeAll(all);
  return verdict;
}

/* kosmos#9466: every agent's projects section, brought current at board start. syncAgent runs only when an agent's own
   membership or tasks change, so a standing rule changed in an update never reached an agent already on a project (0.8.37:
   the newest rule was in 0 of 10). Only a section already in the file is rewritten (tellAgent's `refresh`). It writes no
   `told` record: that says whether the agent was told it is ON a project, and a refresh that failed must not turn a true
   one into "could not". Answers one verdict per agent of ours on a project; `changed` here means "owed a re-read", which
   only a changed standing rule is (syncAgent's rule). Throws only what readAll throws. */
function refreshBlocks(roster, only) {
  if (!Array.isArray(roster)) return [];
  const all = readAll();
  const out = [];
  for (const a of roster) {
    if (!a || !a.sessionName || a.isNamedOurs !== true) continue;
    if (only && !only.has(a.sessionName)) continue;   // kosmos#10451: respellEveryone names whom
    const mine = all.filter((p) => p && (p.agents || []).includes(a.sessionName));
    if (!mine.length) continue;   // a projects file that reads empty must not strip an agent's section
    const v = tellAgent(a.sessionName, mine, roster, { refresh: true });
    out.push({ agent: a.sessionName, state: v.state, because: v.because, wrote: v.changed === true, changed: v.rulesChanged === true });
  }
  return out;
}

/** The staleness verdict, with the screen's word in it (#732). A membership
 * change rewrites the agent's instruction file (a real edit after its start)
 * AND tells the agent on its screen; the page then said "Restart it so it knows"
 * about an agent that had just been told. When the edit was Kosmos's own and a
 * project's told record for this agent is TOLD at or after that edit, the
 * verdict is `told`, not `stale`: it knows, and the restart button would be
 * theatre. A person's own edit, or a tell that could not be delivered, stays
 * exactly as it was. Pure over the verdict and the store; safe on any input. */
function toldOverride(verdict, sessionName, known) {
  try {
    if (!verdict || verdict.state !== instructions.STALENESS.STALE) return verdict;
    if (!verdict.wroteBy || verdict.wroteBy.who !== 'kosmos') return verdict;
    const editedAt = Date.parse(verdict.editedAt || '');
    if (!Number.isFinite(editedAt)) return verdict;
    const key = String(sessionName || '');
    /* 📌 `known` IS THE STORE LIST A CALLER IS ALREADY HOLDING. `describe` is
       handed one by `list()` for exactly this reason ("One read of the store
       shared by every describe"), so applying the override there costs nothing.
       The comment that deferred #1228 said it "needs a store read per member";
       it does not, once the list already in hand is passed in. */
    const told = (Array.isArray(known) ? known : readAll())
      .map((p) => (p.told || {})[key])
      .filter((t) => t && t.state === TOLD.TOLD && Number.isFinite(Date.parse(t.at || '')))
      .map((t) => Date.parse(t.at))
      .filter((at) => Math.floor(at / 1000) >= Math.floor(editedAt / 1000));
    if (!told.length) return verdict;
    /* ⚠️ `STALENESS.TOLD`, NOT THE STRING (#1213). This state was introduced
       here as a bare literal, so the canonical list of staleness states in
       `engine/instructions.js` never learned it and neither did the two
       renderers that branch on that list. Naming it through the shared object
       is what makes it findable, and is what the exhaustiveness guard in
       `web.told-banner.test.js` reads. */
    return { ...verdict, state: instructions.STALENESS.TOLD, toldAt: new Date(Math.max(...told)).toISOString(),
      because: `${verdict.wroteBy.because || 'Kosmos changed its instructions'}, and told it on its screen` };
  } catch { return verdict; }
}

module.exports = { heldOwnQuestion /* #7916 */, exactPathStat, windowsProjectFolderOk, exactOpenedStat, exactOpenedStatAsync,
  NOTIFY_LEVELS, notifyLevel,
  changedFileTimes,
  offWriteIsQuiet, refreshIsQuiet, WROTE_WHY, refreshBlocks,
  joinTaskClaims, swarmOffIn, swarmOffSet, isPaused, isTestOnly, isStarter, isStarterGoal, STARTER_PROJECT_LINE, isSwarmOff, setSwarmOn, SWARM_OFF_SENTENCE, memberValve, processMemberChanges, ageMemberChangesForTests, MEMBERS_PER_HOUR, toldOverride, tellWriteBecause,
  FILE, FOLDER, TOLD, BLOCK_START, BLOCK_END, YOU_START, YOU_END, REPORTS_START, REPORTS_END, CONNECTIONS_START, CONNECTIONS_END, DMFILES_START, DMFILES_END, DMFILES_TOP_START, DMFILES_TOP_END, SWARM_START, SWARM_END, POLICY_START, POLICY_END, DOCTRINE_START, DOCTRINE_END, COMMUNITY_START, COMMUNITY_END, LANGUAGE_START, LANGUAGE_END, TEAM_START, TEAM_END, CARRIED_NOTES_START, CARRIED_NOTES_END, teamBlockState, ALL_MARKERS, neutralise,
  file, readAll, writeAll, idFor, folderState, describe, needsYouReason, needsYouReasonPastUsage, dismissNeeds, NEEDS_REASONS, andList, setRoleHere, ROLE_HERE_MAX, roleHereOf, reviewOnlyHere, mentionsReview,
  list, get, projectsFor, namesFor, idsFor, create, edit, moveFolder, renameFolderToName, folderRenameTarget, rename, addAgent, removeAgent, remove, mutate,
  WELCOME_NAME, WELCOME_DESCRIPTION, WELCOME_ROOM_NOTE, welcomeSeeded, markWelcomeSeeded, seedWelcomeHome, homeForFirstAgent,
  BRIEF_STUB_FILENAME, BRIEF_GOAL_PLACEHOLDER, briefStubContent, seedBriefStub, seedSetupAnswers, projectFileText /* kosmos#10405 */, briefIsPending, BRIEF_PENDING_NOTE, BRIEF_PENDING_NOTES_BEFORE_AUDIENCE,
  BRIEF_DONE_PLACEHOLDER, BRIEF_DONE_PLACEHOLDERS, doneIsPending, doneWrittenIn, doneHeadingIsOwn, doneNotWrittenNote, doneMarkdown, DONE_PENDING_NOTE, BRIEF_AND_DONE_PENDING_NOTE, cleanDone, fillDone, WELCOME_DONE,
  findBlock, spliceBlock, removeBlock, blockBody, ourCard, heldExactly, tellAgent, syncAgent, groupBecause, healColleagues, spellingOnly, respellEveryone, membershipLine, speakOfMembership, speakOfMembershipAsync,
  projectsRoot, folderNameProblem, folderNameFor, folderPathFor,
  folderPathPreview, makeFolder, revealFolder, revealFile, setRevealRunner, setRevealPlatform, setRevealEnv, setFsWorldForTests, listFiles, openFile, resolveListedFile, isScratchName /* kosmos#9836: replyfile's refusal */, LIST_SKIP_DIRS, LIST_MAX_DEPTH /* kosmos#10157: the export keeps what these pages hand out */, sameOpenedFile, sameListedPath,
  resolveListedDir, listDir, walkListedDir, BROWSE_MAX_ENTRIES,
  isUnderTmpDir, tmpFolderRefused,
};

// kosmos#10451: the colleagues pair, for the re-read sections (engine/instructionreread.js). Getters: messages.js requires
// this file, so the pair cannot be read at load (see ALL_MARKERS).
Object.defineProperty(module.exports, 'COLLEAGUES_START', { get: () => require('./messages').START, enumerable: true });
Object.defineProperty(module.exports, 'COLLEAGUES_END', { get: () => require('./messages').END, enumerable: true });
