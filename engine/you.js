'use strict';

/* Why this module writes an agent's file, for the stale marker (#323). */
const WROTE_WHY = 'Kosmos updated who it works for';

/**
 * The person the agents work for, answered once.
 *
 * The pack's About-you step (first run, no skip, Josh's call): "if they
 * don't want to tell what they wanna be called and who they are then they
 * have no purpose in using this". Two required answers and one optional
 * one, stored in ONE local file, and taught to every agent in the file it
 * boots from -- a managed block with its own markers, beside (never inside)
 * the projects block, because the projects block is removed when an agent
 * leaves its last project and who the person is does not stop being true.
 *
 * ⚠️ The instruction write goes through the SAME machinery as the projects
 * block: projects.findBlock/spliceBlock/removeBlock, parameterized by
 * marker. One derivation of the tight-pair matching and the refuse-on-
 * ambiguity rule, because that logic is what keeps the most powerful write
 * in the product from eating somebody's words, and a second copy of it is
 * how a fix lands in one and not the other.
 *
 * ⚠️ This module writes one local file and local instruction files;
 * nothing else. That is a fact about the MODULE, not a privacy promise.
 * Those instruction files are prompt text, so what they contain reaches
 * Claude with every request the agent makes. The first-run copy says so
 * explicitly. Do not restore "nothing here leaves this computer" on the
 * strength of what this module does.
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const instructions = require('./instructions');
const projects = require('./projects');

// #1848: route through store.ROOT (= store.dataRootFor(platform, home, env)) rather
// than reading AGENT_WORKFORCE_DATA directly. The old direct read placed you.json
// (and you-avatar/) at the BARE $AGENT_WORKFORCE_DATA, bypassing #1820's p.isAbsolute
// refusal and the `Kosmos` leaf the rest of the store appends, so under an
// override you.json landed in a different directory than avatars/profiles. Now it
// shares the one derivation -- the #1704 prerequisite (AGENT_WORKFORCE_DATA is the
// multi-Kosmos switch; nothing reads it directly). (commitments.js still has the old
// shape -- a sibling instance of the same class as #1821/trust.js, left for a
// follow-up so this PR stays the two files #1848 names.)
const BASE = store.ROOT;
const FILE = path.join(BASE, 'you.json');

// Defined in projects.js beside the pair they must never be confused with,
// so oneLine (the projects block's own cleaner) can neutralise both.
const START = projects.YOU_START;
const END = projects.YOU_END;

const NAME_MAX = 80;
const DOES_MAX = 200;
const KNOW_MAX = 2000;

/**
 * Words, safe for the managed block. Same posture as projects.oneLine:
 * markers are neutralised rather than stripped, so what the person typed
 * stays recognisable instead of silently changing. `know` keeps its
 * newlines (it is a paragraph field); the two one-line answers do not.
 */
function clean(value, { multiline } = {}) {
  let s = String(value == null ? '' : value);
  s = multiline ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  // Every sibling's marker pair, not only ours: a pair smuggled through a
  // typed answer would end a block early, ambiguate a real sibling block
  // (silently disabling its heal), or hand the colleagues heal a span to
  // replace inside somebody's own words.
  //
  // ⚠️ FROM THE REGISTRY, NOT FROM A LIST WRITTEN HERE. This was a hand-kept
  // array, and the comment it replaced ended "same lesson, fourth writer" --
  // four separate places had each had to remember the same thing, and the one
  // that forgot would not fail, it would become the injection path. The
  // registry is in projects.js beside the pairs themselves, so a fifth block
  // is covered by existing, never by being remembered.
  return projects.neutralise(s).trim();
}

/** The refusal, or null. Same whole-or-not-at-all shape as tasks. */
function problem({ name, does, know } = {}) {
  if (typeof name !== 'string' || !name.trim()) return 'say what your agents should call you';
  if (name.trim().length > NAME_MAX) return `a name has to fit in ${NAME_MAX} characters`;
  if (typeof does !== 'string' || !does.trim()) return 'say what you do';
  if (does.trim().length > DOES_MAX) return `say what you do in ${DOES_MAX} characters or fewer`;
  if (know !== undefined && know !== null && know !== ''
      && (typeof know !== 'string' || know.length > KNOW_MAX)) {
    return `anything they should always know has to be words (${KNOW_MAX} characters or fewer)`;
  }
  return null;
}

/** Save the answers. Validated before the write; refusals throw. */
function save({ name, does, know } = {}) {
  const bad = problem({ name, does, know });
  if (bad) throw new Error(bad);
  const record = {
    name: clean(name),
    does: clean(does),
    know: (typeof know === 'string' && know.trim()) ? clean(know, { multiline: true }) : null,
    savedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  // #5434 slice 17: flushed before it replaces the file (store.saveFlushed), so a crash cannot leave it zero-filled.
  store.saveFlushed(FILE, JSON.stringify(record, null, 2) + '\n');
  return record;
}

/**
 * Three answers, never two: saved (with the record), absent (nobody has
 * answered -- the wizard's normal starting state, not a failure), and
 * unknown with the reason (a file we could not read or could not trust).
 * A hand-edited record that fails its own validation is unknown, never
 * silently half-served: a record with no name is not "saved".
 */
function read() {
  let raw;
  try {
    raw = fs.readFileSync(FILE, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return { state: 'absent', you: null, because: null };
    return { state: 'unknown', you: null, because: String((err && err.message) || 'we could not read the record') };
  }
  let rec;
  try { rec = JSON.parse(raw); } catch {
    return { state: 'unknown', you: null, because: 'the record on disk is not something we can read' };
  }
  if (!rec || typeof rec !== 'object' || problem(rec)) {
    return { state: 'unknown', you: null, because: 'the record on disk does not hold the answers this screen saves' };
  }
  return {
    state: 'saved',
    you: {
      name: String(rec.name),
      does: String(rec.does),
      know: (typeof rec.know === 'string' && rec.know) ? rec.know : null,
      savedAt: (typeof rec.savedAt === 'string') ? rec.savedAt : null,
    },
    because: null,
  };
}

/** The block, in the voice the agent reads. */
function blockBody(you) {
  return [
    '## Who you work for',
    '',
    `${clean(you.name)}. ${clean(you.does)}`,
    ...(you.know ? ['', clean(you.know, { multiline: true })] : []),
  ].join('\n');
}

/**
 * Write (or remove) the you-block in one agent's instruction file.
 *
 * The guard sequence mirrors projects.tellAgent exactly, and the reasons
 * are that function's reasons: exact-match-to-permit on a TIED session,
 * the reader's own editable verdict, never inventing a boot file, refusing
 * two well-formed blocks, and never throwing -- a person the agents could
 * not be told about is a reportable state, not a fatal one. An ABSENT
 * record removes the block (no residue), same as leaving your last project.
 */
function tellAgent(sessionName, roster, opts) {
  try {
    if (!projects.heldExactly(sessionName, roster)) {
      return {
        state: projects.TOLD.COULD_NOT,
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
    if (!current.exists && !current.editable) {
      return { state: projects.TOLD.COULD_NOT, because: current.because || 'it keeps its instructions somewhere we cannot safely change' };
    }
    if (!current.exists) {
      return { state: projects.TOLD.COULD_NOT, because: 'it has no instructions file yet, and we will not create one' };
    }
    const found = projects.findBlock(current.text || '', START, END);
    if (found && found.ambiguous) {
      return {
        state: projects.TOLD.COULD_NOT,
        because: `its instructions contain ${found.pairs} Kosmos about-you blocks, so we cannot tell which is ours and did not change anything`,
      };
    }
    const record = read();
    if (record.state === 'unknown') {
      return { state: projects.TOLD.COULD_NOT, because: record.because };
    }
    /* #1071: the boot pass is ADD-ONLY. It checks the record once before it
       starts, but this read is per agent, so a record gone in between would
       take the removal arm below; the option makes the refusal hold here. */
    if (opts && opts.addOnly && record.state !== 'saved') {
      return { state: projects.TOLD.COULD_NOT, because: 'nothing is saved about the person, so the block was left as it is' };
    }
    let next = record.state === 'saved'
      ? projects.spliceBlock(current.text || '', blockBody(record.you), START, END)
      : projects.removeBlock(current.text || '', START, END);
    // A projectless agent never passes through projects.tellAgent, so the
    // colleagues block heals on THIS writer too: same shared, marker-gated
    // heal, and the equality short-circuit below still protects the
    // one-deep .previous undo on a no-drift file.
    next = projects.healColleagues(next, sessionName, { towardBareOnly: true });
    if (next === current.text) return { state: projects.TOLD.TOLD, because: null, changed: false };
    // kosmos#10451: a write that only respells the kosmos command is quiet, and owes the running agent no re-read.
    const respelled = projects.spellingOnly(current.text, next);
    instructions.write(sessionName, next, current.version, undefined, { who: 'kosmos', because: WROTE_WHY, ...(respelled ? { quiet: true } : {}) });
    return { state: projects.TOLD.TOLD, because: null, changed: !respelled };   // kosmos#5304: the running agent is owed a re-read
  } catch (err) {
    const raw = (err && err.message) || '';
    return {
      state: projects.TOLD.COULD_NOT,
      because: /cannot be this short/.test(raw)
        ? 'taking this out would leave its instructions almost empty'
        : (/larger than an instruction file should be/.test(raw)
          ? 'its instructions are already at the size limit'
          : (raw || 'we could not write to its instructions')),
    };
  }
}

/**
 * Tell every tied agent on the machine, and report how each went.
 *
 * Only TIED sessions are attempted -- an untied pane is a name we will not
 * write under, and tellAgent would refuse it per card anyway; skipping it
 * here keeps the report about agents rather than strangers. A roster we
 * could not read tells nobody and says so once.
 */
function syncEveryone(roster, opts) {
  if (!Array.isArray(roster)) {
    return [{ agent: null, state: projects.TOLD.COULD_NOT, because: 'we could not check which agents are running' }];
  }
  const told = [];
  for (const a of roster) {
    if (!a || !a.sessionName || a.isNamedOurs !== true) continue;
    told.push({ agent: a.sessionName, ...tellAgent(a.sessionName, roster, opts) });
  }
  return told;
}

/* ---- the person's picture ------------------------------------------------
 * Josh, 2026-08-22: "we need the user avatar somewhere in settings still",
 * asked right after "can the org chart use actual avatars". It can, and does;
 * the gap is that the PERSON has no picture anywhere, so "You" is plain text in
 * the org hub and in every message row. It shows worst on the chart, where a
 * ring of faces surrounds one text label and the label is the person.
 *
 * 🛑 ITS OWN FILE, NOT A ROW IN THE AGENT AVATAR STORE, and this is the one
 * trap in the feature. `engine/messages.js` already refuses to let a string
 * match promote an agent: *"'you' is a legal tmux session name, and the one
 * thing the screens must never do is promote an agent to operator on a string
 * match."* Storing the person's picture as an agent called `you` would put that
 * exact collision in the STORAGE layer, where it is harder to see -- and no
 * spelling escapes it, because `store.safeKey` strips punctuation, so `y.ou`
 * and `you` are one key. An agent genuinely called "You" must be able to hold
 * its own picture at the same time as the person, and only separate storage
 * makes that true. (Found by Mona Lisa while specifying this.)
 *
 * ⚠️ A PICTURE, AND NOTHING ELSE. The alternative -- a picture plus a name and
 * a role -- would turn "You" into a named participant on four screens and edge
 * toward looking like an account, which the welcome screen promises there is
 * not. The name already exists in `you.json` and is deliberately not shown in
 * those places; this does not change that.
 */
const AVATAR_DIR = path.join(BASE, 'you-avatar');
const PIC_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

/** The stored picture's path, or null. */
function picturePath() {
  try {
    for (const f of fs.readdirSync(AVATAR_DIR)) {
      if (f.startsWith('picture.')) return path.join(AVATAR_DIR, f);
    }
  } catch { /* none yet */ }
  return null;
}

function hasPicture() { return picturePath() !== null; }

/**
 * Store it. Same limits and the same refusals as the agent avatars, because a
 * person cannot be expected to learn two rules about the same act.
 */
function savePicture(contentType, buffer) {
  /* 🔑 THE BYTES DECIDE, the same as the agent avatar and for the same reason:
     the page sends `file.type`, which the browser derives from the FILENAME, so
     a good PNG the OS could not type arrived with nothing and was refused. One
     sniffer, in store.js, rather than a second copy of the signatures here
     (#12). */
  /* ⚠️ EMPTY FIRST. Sniffing an empty buffer says "not an image", which is true
     and useless: "that file was empty" is the sentence that tells somebody what
     happened. Reordering these silently downgraded that message, which is the
     kind of loss a passing test suite does not notice. */
  if (!buffer || !buffer.length) return { ok: false, because: 'that file was empty' };
  if (buffer.length > 5 * 1024 * 1024) return { ok: false, because: 'that picture is larger than 5MB' };
  const ext = PIC_TYPES[store.imageTypeOf(buffer)];
  if (!ext) return { ok: false, because: 'that has to be a PNG, JPEG, WebP or GIF' };
  try {
    fs.mkdirSync(AVATAR_DIR, { recursive: true });
    /* Replace rather than accumulate: one picture, and an old .png left beside
       a new .jpg would win or lose by directory order. */
    const had = picturePath();
    if (had) fs.unlinkSync(had);
    fs.writeFileSync(path.join(AVATAR_DIR, 'picture' + ext), buffer);
  } catch {
    return { ok: false, because: 'we could not save that picture' };
  }
  return { ok: true };
}

function removePicture() {
  const had = picturePath();
  if (!had) return { ok: true, had: false };
  try { fs.unlinkSync(had); } catch { return { ok: false, because: 'we could not remove that picture' }; }
  return { ok: true, had: true };
}

module.exports = { FILE, START, END, NAME_MAX, DOES_MAX, KNOW_MAX, problem, save, read, blockBody, tellAgent, syncEveryone,
  picturePath, hasPicture, savePicture, removePicture, PIC_TYPES };
