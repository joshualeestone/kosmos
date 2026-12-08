'use strict';

/* Why this module writes an agent's file, for the stale marker (#323). */
const WROTE_WHY = 'Kosmos updated the AI policies';

/**
 * The company's AI policies, held once and handed to every agent (#479,
 * plural since #685).
 *
 * Josh's ruling for plural (2026-08-24 16:45): several NAMED policies, all
 * global, every one handed to every agent, stacked. The name says who is
 * MANDATING the policy (legal, engineering, branding), not who receives
 * it -- every department wants universal adherence -- so there is no
 * targeting, no per-agent selection, and no precedence between policies.
 * The single #479 record migrates in as the first entry.
 *
 * Josh, 2026-08-23 19:15: a Settings tab where a person adds their company
 * AI policy, "ingested and distributed to all their agents", with a restart
 * indicated. Two ways in, because "either a URL" implies the other half: a
 * link the board fetches (through unfurl's gate, so no agent's traffic ever
 * touches the company site), or the policy pasted straight in.
 *
 * One local record, one managed block in each agent's instruction file,
 * exactly the you-block's machinery: projects.findBlock/spliceBlock/
 * removeBlock parameterized by the POLICY markers, which live in
 * projects.js's registry so both neutralisers already cover them. The
 * block opens with where the policy came from and when: a stale policy
 * quietly distributed is worse than none, so its provenance travels with
 * its words.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');
const instructions = require('./instructions');
const projects = require('./projects');

// Same layout convention as you.js: under a sandbox the env var IS the base.
// #1856: route through the one data-root derivation (store.ROOT = dataRootFor), not the raw
// AGENT_WORKFORCE_DATA switch -- prod-inert when it is unset (byte-identical), and under a
// multi-Kosmos switcher (#1704) it inherits the Kosmos leaf + #1820's isAbsolute guard.
const BASE = store.ROOT;
const FILE = path.join(BASE, 'policy.json');

const START = projects.POLICY_START;
const END = projects.POLICY_END;

/* An instruction file tops out around 64KB and the policies share that
   space with everything else an agent is told; a quarter of it is already
   a very long policy. Per policy, deliberately: the person adding a fifth
   16K policy is stacking towards the file cap, and the write path's own
   size guard is what says so, in its own sentence, at the moment it bites. */
const TEXT_MAX = 16 * 1024;
/* Mona Lisa's interface ruling for her Settings card (2026-08-24): the name
   becomes a `###` heading inside every agent's file, so its rules live HERE,
   not in her JS -- trimmed, one line, neutralised, 60 characters, unique
   ignoring case. */
const NAME_MAX = 60;
/* Her ruling 4: never a saved policy that no agent can hold. The stack is
   refused AT SAVE TIME once it would crowd an instruction file, in its own
   sentence, before any agent is told -- otherwise the failure arrives as N
   COULD_NOT verdicts after the save while the card shows the policy present.
   Half the file cap (workerfile.MAX_BYTES = 256K), because the block shares
   the file with the agent's own words and every other managed block. */
const BLOCK_MAX = 128 * 1024;

/* 🔑 The company policy's fallback name: companyEntry() uses it when the company's ai_policy has no usable name, where
   "Company AI policy" is true. It is no longer the name a migrated record is given (#6273, MIGRATED_NAME below). */
const DEFAULT_NAME = 'Company AI policy';

/* #6273: the name a migrated #479 record wears. #685 named it DEFAULT_NAME, on Josh's model that a policy's name says
   who mandates it and the one policy that predates names "is simply the company's". That held while no company policy
   existed. Since #5534 the company's real policy arrives separately (companyEntry) and falls back to DEFAULT_NAME, so
   the person's own migrated entry wearing the same name could put two "### Company AI policy" headings in one stack,
   one of them owned by nobody's company. Every entry in policy.json is the person's own (problem() takes only a pasted or URL source),
   so it now wears the neutral name; DEFAULT_NAME stays the company policy's fallback, where it is true. */
const MIGRATED_NAME = 'AI policy';

function clean(value) {
  const s = String(value == null ? '' : value)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
  return projects.neutralise(s).trim();
}

/* A name is one line of a person's words: cleaned like the text, then held
   to one line, because it becomes a `###` heading in every agent's file. */
function cleanName(value) {
  return clean(value).replace(/\n+/g, ' ').trim();
}

/** The refusal for one policy entry, or null. Whole-or-not-at-all. */
function problem({ name, text, source } = {}) {
  if (typeof name !== 'string' || !cleanName(name)) return 'give this policy a name';
  if (cleanName(name).length > NAME_MAX) return `a policy's name has to fit in ${NAME_MAX} characters`;
  if (typeof text !== 'string' || !text.trim()) return 'there is no policy text to hand out';
  if (text.length > TEXT_MAX) return `a policy has to fit in ${Math.floor(TEXT_MAX / 1024)}K characters; this one is longer`;
  if (source !== 'pasted' && !/^https?:\/\//.test(String(source || ''))) {
    return 'we lost track of where this policy came from';
  }
  return null;
}

function newId() { return crypto.randomBytes(12).toString('hex'); }

/* The v1 record was ONE policy, shaped {text, source, savedAt} (#479). It
   migrates as the first entry of the list, named MIGRATED_NAME (#6273), under a
   FIXED id -- deterministic because migration happens lazily on read, and
   an id that changed between a GET and the POST acting on it would make
   the screen's rename and remove race their own listing. The first
   mutation persists the migrated shape. */
const MIGRATED_ID = 'p1';

/* #6273: the record's version. 3 means written by a build that already names the migrated entry MIGRATED_NAME,
   so a "Company AI policy" on p1 in a version-3 record was chosen by the person and stays. An older reader looks only at
   `policies`, so a downgrade still reads it. */
const RECORD_VERSION = 3;

function entriesOf(rec) {
  if (rec && typeof rec === 'object' && Array.isArray(rec.policies)) {
    return rec.policies;
  }
  if (rec && typeof rec === 'object' && typeof rec.text === 'string') {
    return [{ id: MIGRATED_ID, name: MIGRATED_NAME, text: rec.text, source: rec.source, savedAt: rec.savedAt }];
  }
  return null;
}

/* #6273: true while p1 still wears DEFAULT_NAME only because read() could not rename it (another entry wears
   MIGRATED_NAME). Such a save stays version 2, so the record is still "old" and the rename applies once the clash is
   gone; writing version 3 here would make the false owner permanent. */
function renameStillPending(current, policies) {
  return current.renamePending === true && policies.some((p) => p.id === MIGRATED_ID && p.name === DEFAULT_NAME);
}

function persist(policies, stillOld = false) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  // #5434 slice 17: flushed before it replaces the file (store.saveFlushed), so a crash cannot leave it zero-filled.
  store.saveFlushed(FILE, JSON.stringify({ version: stillOld ? 2 : RECORD_VERSION, policies }, null, 2) + '\n');
}

/**
 * Three answers, never two, same as you.read: saved / absent / unknown
 * with the reason. A hand-edited record that fails its own validation is
 * unknown, never silently half-served -- and that is judged per entry:
 * one broken entry makes the whole record unknown, because handing agents
 * "most of the policies" while reporting saved is the half-served state
 * this rule exists to refuse.
 */
function read() {
  let raw;
  try {
    raw = fs.readFileSync(FILE, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return { state: 'absent', policies: [], because: null };
    return { state: 'unknown', policies: [], because: String((err && err.message) || 'we could not read the record') };
  }
  let rec;
  try { rec = JSON.parse(raw); } catch {
    return { state: 'unknown', policies: [], because: 'the record on disk is not something we can read' };
  }
  const entries = entriesOf(rec);
  if (!entries) {
    return { state: 'unknown', policies: [], because: 'the record on disk does not hold what this screen saves' };
  }
  if (entries.length === 0) return { state: 'absent', policies: [], because: null };
  const policies = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object' || problem(e) || typeof e.id !== 'string' || !e.id) {
      return { state: 'unknown', policies: [], because: 'the record on disk does not hold what this screen saves' };
    }
    policies.push({
      id: String(e.id),
      name: cleanName(e.name),
      text: String(e.text),
      source: String(e.source),
      savedAt: (typeof e.savedAt === 'string') ? e.savedAt : null,
    });
  }
  /* #6273: a record migrated before the name changed still holds "Company AI policy" on its p1 entry. Renamed on read
     (persisted by the next mutation, as the v1 migration is) only for that fixed id and that exact name, and only in a
     record written before #6273 (once a version-3 record holds it, the person chose it, so a rename back to
     it sticks). An entry the person named themselves has a random id. Kept when another entry already wears
     MIGRATED_NAME, so no two collide. The company's policy is deliberately NOT in that check: skipping the
     rename for it would let the next save keep "Company AI policy" for good in a version-3 record, the false owner
     beside a real one. Two near-equal headings are told apart by their provenance lines, which stay true. */
  const old = !(typeof rec.version === 'number' && rec.version >= RECORD_VERSION) && policies.find((p) => p.id === MIGRATED_ID && p.name === DEFAULT_NAME);
  if (old && policies.some((p) => p !== old && p.name.toLowerCase() === MIGRATED_NAME.toLowerCase())) {
    return { state: 'saved', policies, because: null, renamePending: true };   // saves keep it old (renameStillPending)
  }
  if (old) old.name = MIGRATED_NAME;
  return { state: 'saved', policies, because: null };
}

/* The whole stack must still fit an agent's file AFTER this change; judged
   on the body that would actually be spliced, so the arithmetic cannot
   drift from the writer. */
function refuseOversizedStack(policies) {
  // #5534 slice 3: judged with the company's entry too, since every agent is handed both.
  const company = companyEntry();
  const all = company ? [company, ...policies] : policies;
  const kind = orgKindNow();
  const body = all.length === 1 ? blockBody(all[0], kind) : stackedBody(all, kind);
  if (Buffer.byteLength(body, 'utf8') > BLOCK_MAX) {
    throw new Error(company
      ? inOrgKind('together with your company\'s AI policy, these policies would be larger than an agent\'s instructions can hold; shorten this one, or remove one first', kind)
      : 'together these policies would be larger than an agent\'s instructions can hold; shorten this one, or remove one first');
  }
}

/**
 * Add a policy, or -- with an id -- re-ingest the words of one that exists
 * (#685, the shape Mona Lisa's screen ruled).
 *
 * ⚠️ ADD NEVER OVERWRITES. A new policy whose name is already taken is
 * refused, in a sentence that names the collision -- on her screen, "Add"
 * silently replacing is the one act a person cannot take back, and a second
 * policy typed as "Legal" is exactly the realistic case. Re-ingesting is the
 * DELIBERATE form: `{ id, text, source }` replaces that entry's words where
 * it stands, name and position unchanged, savedAt moved (savedAt means
 * "when the words last changed"; rename does not move it).
 *
 * A new policy is NAMED, always. The nameless form that served the
 * single-policy screen went with that screen (#701, Mona Lisa's word);
 * MIGRATED_NAME is the name the migrated #479 record wears (#6273); DEFAULT_NAME is the company policy's fallback.
 */
function add({ id, name, text, source } = {}) {
  const current = read();
  if (current.state === 'unknown') throw new Error(current.because);
  const policies = current.policies.slice();
  const entry = { text: clean(text), source: String(source), savedAt: new Date().toISOString() };

  if (id != null && id !== '') {
    const at = policies.findIndex((p) => p.id === String(id));
    if (at < 0) throw new Error('we cannot find that policy; it may already be gone');
    entry.id = policies[at].id;
    entry.name = policies[at].name;
    const bad = problem(entry);
    if (bad) throw new Error(bad);
    policies[at] = entry;
    refuseOversizedStack(policies);
    persist(policies, renameStillPending(current, policies));
    return entry;
  }

  entry.name = cleanName(name || '');
  const bad = problem(entry);
  if (bad) throw new Error(bad);
  const taken = policies.find((p) => p.name.toLowerCase() === entry.name.toLowerCase());
  if (taken) {
    throw new Error(`you already have a policy called ${taken.name}; open it to replace its words, or pick another name`);
  }
  entry.id = newId();
  policies.push(entry);
  refuseOversizedStack(policies);
  persist(policies, renameStillPending(current, policies));
  return entry;
}

/** Rename one policy. The id is the identity; the name is the person's. */
function rename(id, name) {
  const current = read();
  if (current.state === 'unknown') throw new Error(current.because);
  const next = cleanName(name);
  if (!next) throw new Error('give this policy a name');
  if (next.length > NAME_MAX) throw new Error(`a policy's name has to fit in ${NAME_MAX} characters`);
  const at = current.policies.findIndex((p) => p.id === String(id || ''));
  if (at < 0) throw new Error('we cannot find that policy; it may already be gone');
  if (current.policies.some((p, i) => i !== at && p.name.toLowerCase() === next.toLowerCase())) {
    throw new Error('another policy already wears that name');
  }
  // #6273: the same name again changes nothing, so nothing is saved (a save would also settle a pending rename of p1).
  if (next === current.policies[at].name) return current.policies[at];
  const policies = current.policies.slice();
  policies[at] = { ...policies[at], name: next };
  // Renaming p1 to anything else moves it off DEFAULT_NAME, so it is saved as theirs (version 3); renaming another entry
  // keeps a pending rename of p1 pending.
  persist(policies, renameStillPending(current, policies));
  return policies[at];
}

/** Remove one policy by id. The rest keep their ids and their order. */
function removeOne(id) {
  const current = read();
  if (current.state === 'unknown') throw new Error(current.because);
  const at = current.policies.findIndex((p) => p.id === String(id || ''));
  if (at < 0) throw new Error('we cannot find that policy; it may already be gone');
  const policies = current.policies.slice();
  policies.splice(at, 1);
  if (policies.length === 0) { clear(); return null; }
  persist(policies, renameStillPending(current, policies));
  return current.policies[at];
}

/** Forget every policy. Missing already is fine; the sync removes blocks. */
function clear() {
  try { fs.unlinkSync(FILE); } catch (err) {
    if (!err || err.code !== 'ENOENT') throw new Error('we could not remove the saved policy');
  }
}

/* kosmos#6263: a sentence about the org's policy, said as a family's when this Kosmos is enrolled to a family, and
   unchanged for a company's. Required here, not at the top: orgenroll reaches this file through orgpolicy. */
function orgKindNow() { return require('./orgenroll').kindHere(); }
// Board review 2: a block reads the kind once (orgKindNow) and passes it down, so its heading and lines agree.
function inOrgKind(text, kind = orgKindNow()) { return require('./orgenroll').inKind(kind, text); }
/* The block's heading. It names the org only when the org's policy is in the block: the person's own policies alone
   are "Your AI policy", on every Kosmos (kosmos#6270; #6263 board review 1 did this for a family's first). */
function heading(plural, hasOrgEntry, kind) {
  if (!hasOrgEntry) return plural ? '## Your AI policies' : '## Your AI policy';
  const org = plural ? '## Your company\'s AI policies' : '## Your company\'s AI policy';
  return kind === 'family' ? inOrgKind(org, kind) : org;
}

/* kosmos#6263 board review 3: every heading a block can carry on this Kosmos, without "## ", from heading() itself, so
   the re-read line (engine/instructionreread.js) names the section the agent actually has. */
function headingsHere(kind = orgKindNow()) {
  // The person's own headings first (kosmos#6270): a block of only their policies is the common case.
  const all = [heading(false, false, kind), heading(true, false, kind), heading(false, true, kind), heading(true, true, kind)];
  return [...new Set(all.map((h) => h.replace(/^## /, '')))];
}

/* Board review 5: a sentence about "your company's AI policies" said elsewhere (create's step label), by heading()'s
   rule: the org's only when the org's policy is in force (the family's on a family's Kosmos); otherwise "your AI
   policies" (kosmos#6270). */
function aboutPolicies(text, kind = orgKindNow(), hasOrgPolicy = !!companyEntry()) {
  if (!hasOrgPolicy) return String(text).replace(/\byour company's AI polic/g, 'your AI polic');
  return kind === 'family' ? inOrgKind(text, kind) : text;
}

/** One policy's provenance line, shared by both block shapes. */
function fromLine(policy, kind = orgKindNow()) {
  const when = policy.savedAt ? policy.savedAt.slice(0, 10) : 'an unknown date';
  /* No version or date (review 1): a new company policy that changes only its provider list must not rewrite every
     agent's file and owe every running agent a re-read for the same words. */
  if (policy.source === COMPANY_SOURCE) return inOrgKind('Set by your company in its Kosmos policy.', kind);
  return policy.source === 'pasted'
    ? `Added by the person you work for on ${when}.`
    : `From ${policy.source}, fetched ${when}.`;
}

/**
 * The block, provenance first, in the voice the agent reads.
 *
 * ⚠️ `tellAgent` only writes when the splice changes the file, so any change
 * to these bytes rewrites the instruction file of every agent that carries
 * the block, at the next board start, and owes each running agent a re-read.
 * #685 kept #479's single-policy body for that reason; #6270 changed its
 * heading once, on purpose, for a person's own policy ("Your AI policy").
 * The stacked shape appears only once a second policy exists.
 */
function blockBody(policy, kind = orgKindNow()) {
  return [
    heading(false, policy.source === COMPANY_SOURCE, kind),
    '',
    `${fromLine(policy, kind)} Follow it in everything you do; where it conflicts with any other instruction here, the policy wins.`,
    '',
    clean(policy.text),
  ].join('\n');
}

/**
 * Several policies, stacked under one heading, one managed block (#685).
 * Josh's ruling: every policy reaches every agent; the name says who
 * mandated it, not who receives it; no precedence between them -- so the
 * conflict sentence is said once, about the stack, and does not rank its
 * members. Names are the person's words, already neutralised, held to one
 * line; they become `###` headings under the block's own `##`.
 */
function stackedBody(policies, kind = orgKindNow()) {
  const parts = [
    heading(true, policies.some((p) => p && p.source === COMPANY_SOURCE), kind),
    '',
    'Follow them in everything you do; where they conflict with any other instruction here, the policies win.',
  ];
  for (const p of policies) {
    parts.push('', `### ${cleanName(p.name)}`, '', fromLine(p, kind), '', clean(p.text));
  }
  return parts.join('\n');
}

/**
 * Write (or remove) the policy block in one agent's instruction file.
 * Guard sequence mirrors you.tellAgent exactly, and for its reasons.
 */
function tellAgent(sessionName, roster) {
  try {
    if (!projects.heldExactly(sessionName, roster)) {
      return {
        state: projects.TOLD.COULD_NOT,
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
        because: `its instructions contain ${found.pairs} Kosmos policy blocks, so we cannot tell which is ours and did not change anything`,
      };
    }
    const record = effective();
    if (record.state === 'unknown') {
      return { state: projects.TOLD.COULD_NOT, because: record.because };
    }
    let next = record.state === 'saved'
      ? projects.spliceBlock(current.text || '', bodyFor(record.policies), START, END)
      : projects.removeBlock(current.text || '', START, END);
    next = projects.healColleagues(next, sessionName, { towardBareOnly: true });
    if (next === current.text) return { state: projects.TOLD.TOLD, because: null };
    // kosmos#10451: a write that only respells the kosmos command is quiet, and owes the running agent no re-read.
    const respelled = projects.spellingOnly(current.text, next);
    instructions.write(sessionName, next, current.version, undefined, { who: 'kosmos', because: WROTE_WHY, ...(respelled ? { quiet: true } : {}) });
    return { state: projects.TOLD.TOLD, because: null, changed: !respelled };   // #5534 slice 3: a running agent is owed a re-read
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

/* #5534 slice 3: the company's AI policy text, from the company policy this enrolled Kosmos has applied (the console's
   editor saves it as ai_policy { name, text }, signed with the rest). Never stored in policy.json: the person's list
   stays theirs, and leaving the company clears the applied policy, so the next sync (server.js companyPolicySync on
   the leave, or the next board start) takes this out of every agent. Null when there is none, or when its text is not
   something an agent can be handed (empty, or longer than a person's policy may be; the coordinator caps the whole
   policy at 16 KB, so that is a malformed policy, and companyPolicySync says so). */
const COMPANY_SOURCE = 'company';
const COMPANY_ID = 'company';
function companyEntry() {
  let a = null;
  try { a = require('./orgpolicy').appliedNow(); } catch { a = null; }
  const ai = a && a.policy && a.policy.ai_policy;
  if (!ai || typeof ai !== 'object' || typeof ai.text !== 'string' || !ai.text.trim() || ai.text.length > TEXT_MAX) return null;
  const named = typeof ai.name === 'string' ? cleanName(ai.name) : '';
  const name = named && named.length <= NAME_MAX ? named : DEFAULT_NAME;
  const at = Number.isFinite(a.applied_at) ? new Date(a.applied_at * 1000).toISOString() : null;
  return { id: COMPANY_ID, name, text: ai.text, source: COMPANY_SOURCE, savedAt: at, version: a.version };
}

/* What every agent is handed: the company's entry first (the company mandates it), then the person's own. The block
   is the single-policy shape when only one exists, as before. 'unknown' when the person's record is unreadable: no
   agent is told a half list (read()'s rule), the company's entry included. Accepted (plan, review 2): while the
   person's file is unreadable, a company change does not reach agents and they keep the text they have. */
function effective() {
  const record = read();
  if (record.state === 'unknown') return record;
  const company = companyEntry();
  const policies = company ? [company, ...record.policies] : record.policies;
  return { state: policies.length ? 'saved' : 'absent', policies, because: null };
}

/** The managed block's body for a list, or null for none. */
function bodyFor(policies) {
  if (!policies || !policies.length) return null;
  return policies.length === 1 ? blockBody(policies[0]) : stackedBody(policies);
}

/** Tell every tied agent on the machine, and report how each went. */
function syncEveryone(roster) {
  if (!Array.isArray(roster)) {
    return [{ agent: null, state: projects.TOLD.COULD_NOT, because: 'we could not check which agents are running' }];
  }
  const told = [];
  for (const a of roster) {
    if (!a || !a.sessionName || a.isNamedOurs !== true) continue;
    told.push({ agent: a.sessionName, ...tellAgent(a.sessionName, roster) });
  }
  return told;
}

module.exports = {
  add, rename, removeOne, clear, read, effective, companyEntry, bodyFor, blockBody, stackedBody, tellAgent, syncEveryone, headingsHere, aboutPolicies,
  COMPANY_ID,
  START, END, TEXT_MAX, NAME_MAX, BLOCK_MAX, DEFAULT_NAME, MIGRATED_NAME, FILE,
};
