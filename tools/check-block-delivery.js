#!/usr/bin/env node
'use strict';
/**
 * Which managed instruction blocks have actually REACHED the agents?
 *
 * 🛑 WHY THIS EXISTS. Every managed block is written by a function that returns
 * `told`, and `told` means THE WRITE WAS ATTEMPTED, not that the agent has it
 * (#1071). #1034 returned `told` for a sweep that never ran and reached zero of
 * seventeen agents while being merged, tested and gate-green. Nobody knew,
 * because nobody had looked at the other end.
 *
 * ⭐ SAME SHAPE AS `exit 0` MEANING SUBMITTED RATHER THAN DELIVERED. The
 * sender's success is not the receiver's state, and only the receiver can say.
 * This reads the receiver: the agent brief files themselves -- CLAUDE.md for a
 * claude agent, AGENTS.md for a codex agent (#2245/#2259), each read from the
 * file that agent actually boots from.
 *
 *   node tools/check-block-delivery.js
 *
 * Read-only. It prints a table and CHANGES NOTHING. What moves a block into the
 * files agents boot from is elsewhere: the board refreshes some blocks at every
 * start (#1649, #1676, #3614, #1071), and the working rules wait for the
 * person's consent (#539).
 *
 * 🔑 A ZERO HAS TWO CAUSES AND THIS TOOL REFUSES TO MERGE THEM. A block can be
 * absent because it was never delivered, or because THERE IS NOTHING TO
 * DELIVER -- no `you` record saved, no policies. Counting
 * absences alone reported FIVE undelivered blocks on this machine when the
 * true number was two; two of the other three were correctly empty and one was
 * a membership block that fifteen agents are right not to have.
 * ⚠️ That wrong count would have argued for rewriting seventeen agents' boot
 * instructions. The distinction below is the whole value of the tool.
 */
const fs = require('node:fs');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const projects = require(path.join(REPO, 'engine', 'projects.js'));

const WORKERS = process.env.KOSMOS_WORKERS_DIR || path.join(process.env.HOME || '', 'work', 'workers');

/* An agent's brief is the file it BOOTS from: AGENTS.md for a codex agent,
   CLAUDE.md for a claude agent (engine/create.js briefFilename). Before #2245
   every agent booted CLAUDE.md; a codex agent now boots AGENTS.md and has no
   CLAUDE.md (#2245), so reading only CLAUDE.md silently OMITS exactly the
   population #2245 added -- the most reassuring possible way to be blind, and
   the same false-clean this tool exists to prevent. Resolve the real brief per
   agent; null if the folder is not an agent.

   ⚠️ CLAUDE.md WINS WHEN BOTH EXIST -- the same precedence engine/discover.js
   connect() uses ("a person who has both has a Claude agent that also carries
   codex notes"), so a both-present migration folder resolves to the file it
   actually boots. A codex agent's runner change MOVES the brief (create.js), so
   in the normal case exactly one file is present and order is moot; only the
   ambiguous both-present case turns on it, and it must match discover.js. */
function briefPath(dir) {
  for (const fn of ['CLAUDE.md', 'AGENTS.md']) {
    const p = path.join(dir, fn);
    try { if (fs.statSync(p).isFile()) return p; } catch { /* try the next brief name */ }
  }
  return null;
}

/* Whether each block currently has ANYTHING to deliver. Asked of the source of
   truth, never inferred from the agents' files -- inferring it from the thing
   you are measuring is how a zero becomes self-confirming. */
function hasContent(name) {
  const safe = (fn) => { try { return fn(); } catch { return null; } };
  switch (name) {
    /* An unreadable record is CANNOT TELL (null), not "there is something to deliver". */
    case 'you':      return safe(() => { const st = require(path.join(REPO, 'engine', 'you.js')).read().state; return st === 'saved' ? true : (st === 'absent' ? false : null); });
    case 'policy':   return safe(() => (require(path.join(REPO, 'engine', 'policy.js')).read().policies || []).length > 0);
    /* doctrine is never asked here: it has no read(), and asking one made every
       agent's working-rules block read "nothing to deliver" (#1071). It is
       measured per agent below, through the module's own planFor. */
    /* Unconditional instruction text: these produce a body even with an empty
       argument, so "nothing to deliver" can never explain their absence. */
    case 'reports':    return safe(() => String(require(path.join(REPO, 'engine', 'reports.js')).blockBody({}) || '').length > 0);
    case 'colleagues': return safe(() => String(require(path.join(REPO, 'engine', 'messages.js')).blockBody([]) || '').length > 0);
    case 'connections': return true;
    /* Per agent (its own Files path), never empty. */
    case 'dmfiles':     return true;
    /* #4420: the pointer to the Files folder, per agent, never empty. */
    case 'dmfiles-top': return true;
    /* A swarm lead's block always has a body; WHO leads is the entitlement. */
    case 'swarm':       return true;
    /* ⚠️ MEMBERSHIP, NOT UNIVERSAL. An agent outside every project is RIGHT to
       lack this, so a raw count reads fifteen correct absences as a failure. */
    case 'projects': return safe(() => (projects.readAll() || []).length > 0);
    /* #4557: a seeded team member's brief, written ONCE at birth and never re-synced. Per agent, never
       empty where it exists; who is entitled is decided below. */
    case 'team':     return true;
    /* #7410: the pointer to notes carried across a provider switch. Per agent, never empty where it exists; who is
       entitled is decided below (an agent whose folder holds the notes). */
    case 'carried-notes': return true;
    /* #5050/#5080: written on a sure read that is not English: the person's choice in Settings (any platform) or a Mac's
       or Windows computer's own language; an English read writes none. */
    /* An unsure read (Automatic on Linux, or a failed Mac or Windows read) is CANNOT TELL (null), never "nothing to deliver":
       it leaves blocks alone, except one an earlier choice in Settings wrote, which it takes out. */
    case 'language': return safe(() => { const pl = require(path.join(REPO, 'engine', 'personlanguage.js')); const got = pl.read(); return got.sure ? !!pl.blockBody(got.tag) : null; });
    /* #9975: the board-start refresh (communityblock.refreshEveryone, kosmos#5297) writes the block when the switch is on
       and the policy allows, and the stopped lines inside the same markers whenever the policy stops outside contact
       (or on a family's Kosmos), whatever the switch says. Switch off with the policy allowing, it writes nothing.
       Asked here through communityMode, and NOT through communityswitch.participating() or communityblock.policyStopped(): both
       read a failed read as "no", which would turn "could not look" into "nothing to deliver" and call every agent
       carrying the block STALE. A failed read of the policy is CANNOT TELL; so is a failed read of the switch, unless
       the policy stops the community, which decides it without the switch. */
    case 'community': return safe(() => { const mode = communityMode(); return mode === null ? null : mode !== 'off'; });
    default: return null;
  }
}

/* #9975: what the board-start refresh writes for the community block, read ONCE so hasContent, entitled and the row's
   count cannot disagree: 'on' (the block), 'stopped-policy' or 'stopped-family' (the stopped lines, in that form),
   'off' (nothing), or null (a source could not be read). */
let communityModeMemo;
function communityMode() {
  if (communityModeMemo !== undefined) return communityModeMemo;
  communityModeMemo = (() => {
    try {
      /* Loaded here, inside the try, so a mode other than null means it loaded: the row's count requires it again
         without a guard of its own. */
      const cb = require(path.join(REPO, 'engine', 'communityblock.js'));
      // The policy first: when it stops the community the refresh writes the stopped lines whatever the switch says.
      const allows = require(path.join(REPO, 'engine', 'orgpolicy.js')).communityAllows();
      if (!allows || allows.ok !== true) return allows && allows.family === true ? 'stopped-family' : 'stopped-policy';
      const sw = require(path.join(REPO, 'engine', 'communityswitch.js')).read();
      if (!sw || sw.ok !== true) return null;
      if (sw.on !== true) return 'off';
      const body = cb.blockBody();
      return String(body || '').length > 0 ? 'on' : null;
    } catch { return null; }
  })();
  return communityModeMemo;
}

/* #7410: the block-name column, 12 wide as before, but never without a space after the name: a 13-letter name
   (carried-notes) ran into the count and its row stopped reading as a row. */
function nameCol(name) { return name.length >= 12 ? name + ' ' : name.padEnd(12); }

/* Who is entitled to each block. `projects` (members) and `swarm` (leads) are narrower than everyone. */
function entitled(name, agents, text) {
  /* ⚠️ ROLE, NOT UNIVERSAL: only an agent made as a swarm carries the swarm block. */
  if (name === 'swarm') {
    try {
      const store = require(path.join(REPO, 'engine', 'store.js'));
      const swarm = require(path.join(REPO, 'engine', 'swarm.js'));
      /* ⚠️ readProfile answers {} for a missing OR unreadable profile, so "not a
         swarm" and "could not look" arrive looking the same. A profile FILE that
         exists but yields no fields is CANNOT TELL, whatever the agent carries. With no
         file, an agent carrying the block is CANNOT TELL too, never STALE. Those
         agents ride on the list as `unsure`, so the rest of the row still reads. */
      const leads = []; const unsure = [];
      for (const a of agents) {
        const prof = store.readProfile(a);
        const empty = !prof || Object.keys(prof).length === 0;
        const exists = fs.existsSync(path.join(store.PROFILES, store.profileFileName(a)));
        if (empty && (exists || text[a].includes(projects.SWARM_START))) { unsure.push(a); continue; }
        if (swarm.settingsOf(prof) !== null) leads.push(a);
      }
      leads.unsure = unsure;
      return leads;
    } catch { return null; }
  }
  /* #4557: BIRTH-ONLY, NOT UNIVERSAL. Only an agent made from a seeded team carries it, and nothing but
     that birth writes it, so the file is the only record: entitled exactly where it was written. Its
     absence is therefore never STALE (nothing later is supposed to add it). */
  if (name === 'team') {
    // A file with either team marker was born with the block; one whose block is not whole (a lone or
    // doubled marker) is reported rather than counted as delivered, so this row can say something.
    const ent = agents.filter((a) => projects.teamBlockState(text[a]) !== 'none');
    ent.unsure = ent.filter((a) => projects.teamBlockState(text[a]) === 'broken');
    return ent;
  }
  /* #7410: SWITCH-ONLY, NOT UNIVERSAL. Entitled exactly where the agent's folder holds carried notes: memory/ and
     memory/claude-notes/ real folders (not a link or junction) with a plain .md in them, the rule
     engine/create.js carryClaudeNotes points by. An agent that never switched off Claude is right to lack it, and one
     that carries it with no notes there is STALE (the switch takes such a pointer out). */
  if (name === 'carried-notes') {
    const realDir = (p) => { try { const s = fs.lstatSync(p); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } };
    return agents.filter((a) => {
      const mem = path.join(WORKERS, a, 'memory');
      const notes = path.join(mem, 'claude-notes');
      try { return realDir(mem) && realDir(notes) && fs.readdirSync(notes, { withFileTypes: true }).some((e) => e.isFile() && /\.md$/i.test(e.name)); }
      catch { return false; }
    });
  }
  /* #9975: a test seat (communityswitch.isTestSeat, kosmos#8156) never takes part, so while the block is ON the refresh
     takes a seat's section out, and a seat carrying it is STALE. When the policy STOPS the community, every agent of ours,
     seats included, is written the stopped lines, so all are entitled. Connected agents (their own folder outside the
     workers folder) are only refreshed, never added to, but they are not in this folder, so this tool never sees them. */
  if (name === 'community') {
    /* A file holding two community sections is one the refresh refuses to touch (tellAgent: COULD_NOT). While on or
       stopped it is named CANNOT TELL; with the switch off the row reads every carrier STALE and does not ask. */
    let ent = agents;
    if (communityMode() === 'on') {
      try {
        const sw = require(path.join(REPO, 'engine', 'communityswitch.js'));
        ent = agents.filter((a) => !sw.isTestSeat(a));
      } catch { return null; }
    } else ent = agents.slice();
    ent.unsure = agents.filter((a) => {
      const f = projects.findBlock(text[a], projects.COMMUNITY_START, projects.COMMUNITY_END);
      return Boolean(f && f.ambiguous);
    });
    return ent;
  }
  if (name !== 'projects') return agents;
  try {
    const members = new Set();
    for (const p of projects.readAll() || []) for (const m of (p.members || p.agents || [])) members.add(String(m));
    return agents.filter((a) => members.has(a));
  } catch { return null; }
}

/* 🛑 THE BLOCK LIST COMES FROM THE REGISTRY, NOT FROM THIS FILE (#1071). A
   hardcoded list of seven went blind to dmfiles and swarm the day they were
   added, and a block the tool does not list reads as nothing at all, which is
   the quietest possible way to be wrong. A block added later with no case in
   hasContent reads CANNOT TELL, which is loud on purpose. */
const names = [];
const registry = projects.ALL_MARKERS();
for (const m of registry) {
  const hit = /^<!-- kosmos:([a-z0-9-]+):start -->$/.exec(m);
  if (hit && !names.includes(hit[1])) names.push(hit[1]);
}
/* A marker this pattern cannot parse would drop out of the table in silence, the
   defect the registry read exists to end. Every block is one start and one end. */
const unparsed = registry.length !== names.length * 2;

let agents;
try {
  agents = fs.readdirSync(WORKERS).filter((d) => briefPath(path.join(WORKERS, d)) !== null);
} catch (e) {
  console.error('FAIL  cannot read ' + WORKERS + ' (' + e.code + '); nothing below would describe the fleet');
  process.exit(2);
}

/* 🔑 A FLOOR ON THE POPULATION. With zero agent files every block reads as
   delivered-to-all, which is the most reassuring possible way to be blind. */
if (!agents.length) {
  console.error('FAIL  no agent brief files (CLAUDE.md or AGENTS.md) under ' + WORKERS + '; every verdict below would be vacuous');
  process.exit(2);
}

const text = Object.fromEntries(agents.map((a) => [a, fs.readFileSync(briefPath(path.join(WORKERS, a)), 'utf8')]));
/* 🔑 NAME BOTH SUBJECTS, NOT JUST ONE (Ice Cream Kitty's rule, 2026-08-27:
   publish the query with the count, the endpoint with the reading). This tool
   reads TWO different things -- the agents' files, and the ENGINE that says
   what should have been delivered -- and they can come from different places.
   The engine is whatever repo this script sits in, so running it from a
   worktree answers about THAT worktree's state while the fleet dir is shared.
   ⚠️ Four people spent this morning confidently measuring the wrong host. A
   verdict that does not name its subjects is one override away from that. */
console.log('fleet:  ' + WORKERS + '   (' + agents.length + ' agents)');
console.log('engine: ' + REPO);
console.log('');
console.log('block'.padEnd(14) + 'has it'.padEnd(9) + 'entitled'.padEnd(10) + 'verdict');

let undelivered = 0; let stale = 0; let cannotTell = 0; let awaiting = 0;
let currentDoctrine = null; let colleaguesShort = false; let communityByLine = false;
for (const name of names) {
  const marker = '<!-- kosmos:' + name + ':start -->';
  let have = agents.filter((a) => text[a].includes(marker));
  if (name === 'doctrine') {
    /* 🔑 THE WORKING RULES ARE CONSENTED, NOT SWEPT (#539). An agent is current
       when every section is in its file, inside the managed span or as its own
       text, so the marker count says little. Asked of doctrine.planFor on the
       text read above, the same composition the consent dialog shows. Behind
       is its own verdict: the path to current is the person's click, not a
       sync, so it is never counted as undelivered. */
    let verdict;
    try {
      const doctrine = require(path.join(REPO, 'engine', 'doctrine.js'));
      const now = Date.now();
      const plan = Object.fromEntries(agents.map((a) => [a, doctrine.planFor(text[a], now).state]));
      const behind = agents.filter((a) => plan[a] === 'refresh');
      const unsure = agents.filter((a) => plan[a] === 'could_not');
      currentDoctrine = agents.filter((a) => plan[a] === 'current').length;
      const bits = [];
      if (unsure.length) { bits.push('CANNOT TELL on ' + unsure.join(', ')); cannotTell += 1; }
      if (behind.length) { bits.push('behind on ' + behind.length + ', awaiting the person\'s consented refresh (#539)'); awaiting += 1; }
      verdict = bits.length ? bits.join('; ') : 'current on all';
    } catch { verdict = 'CANNOT TELL -- could not read its source'; cannotTell += 1; }
    /* "has it" is agents CURRENT here, not agents carrying the marker: a file can
       hold the rules as its own text with no marker, or a marked but outdated span. */
    console.log('  ' + nameCol(name) + String((currentDoctrine === null ? '?' : currentDoctrine) + '/' + agents.length).padEnd(9)
      + String(agents.length).padEnd(10) + verdict);
    continue;
  }
  const content = hasContent(name);
  const ent = entitled(name, agents, text);
  /* #9975: the community markers hold either the rules or the stopped lines. While on, an entitled agent counts when its
     section holds the rules' first safety line (communityblock.SAFETY, which the stopped lines do not carry); the rest
     of the wording is not compared. While stopped, it counts when its section
     is the stopped lines in the form in force. A carrier that is not entitled stays counted, so it reads STALE. A file
     with two sections is not counted. Switch off, this is skipped and any carrier is STALE. */
  const cmode = name === 'community' ? communityMode() : null;
  if (ent && (cmode === 'on' || cmode === 'stopped-policy' || cmode === 'stopped-family')) {
    const cb = require(path.join(REPO, 'engine', 'communityblock.js'));
    const want = cmode === 'on' ? null : cb.stoppedBody(cmode === 'stopped-family').trim();
    const inner = (t) => {
      const f = projects.findBlock(t, projects.COMMUNITY_START, projects.COMMUNITY_END);
      return f && !f.ambiguous ? t.slice(f.start + projects.COMMUNITY_START.length, f.end - projects.COMMUNITY_END.length).trim() : null;
    };
    const right = (a) => {
      const got = inner(text[a]);
      if (got === null) return false;
      return want === null ? typeof cb.SAFETY === 'string' && cb.SAFETY.length > 0 && got.includes(cb.SAFETY) : got === want;
    };
    if (cmode === 'on') communityByLine = true;
    const unsureSet = new Set(ent.unsure || []);
    have = have.filter((a) => !unsureSet.has(a) && (!ent.includes(a) || right(a)));
  }
  let verdict;
  if (content === null || ent === null) { verdict = 'CANNOT TELL -- could not read its source'; cannotTell += 1; }
  else if (content === false) {
    verdict = have.length ? 'STALE on ' + have.join(', ') + ' (nothing to deliver)' : 'correctly absent (nothing to deliver)';
    if (have.length) stale += 1;
  } else {
    const unsure = ent.unsure || [];
    const missing = ent.filter((a) => !have.includes(a) && !unsure.includes(a));   // reported once, as CANNOT TELL
    const extra = have.filter((a) => !ent.includes(a) && !unsure.includes(a));
    if (!missing.length && !extra.length && !unsure.length) verdict = 'delivered to all entitled';
    else {
      const bits = [];
      if (unsure.length) { bits.push('CANNOT TELL on ' + unsure.join(', ')); cannotTell += 1; }
      if (missing.length) {
        bits.push('UNDELIVERED to ' + missing.length); undelivered += 1;
        if (name === 'colleagues') colleaguesShort = true;
      }
      if (extra.length) { bits.push('STALE on ' + extra.join(', ')); stale += 1; }
      verdict = bits.join('; ');
    }
  }
  console.log('  ' + nameCol(name) + String(have.length + '/' + agents.length).padEnd(9)
    + String(ent === null ? '?' : ent.length).padEnd(10) + verdict);
}

if (unparsed) {
  console.log('  CANNOT TELL: the registry holds ' + registry.length + ' markers but only '
    + names.length + ' blocks parsed, so some block has no row above');
  cannotTell += 1;
}
console.log('');
console.log(undelivered + ' block(s) undelivered, ' + stale + ' stale, ' + cannotTell + ' cannot tell, '
  + awaiting + ' awaiting consent.');
/* ⚠️ colleagues IS BIRTH-ONLY, AND ONLY FOR ROLE-TEMPLATE AGENTS (engine/create.js:
   custom instructions get nothing appended uninvited; projects.healColleagues only
   refreshes a block already there). Its UNDELIVERED count therefore includes agents
   made from the person's own words, which lack it by design. Said here rather than
   guessed per agent, because nothing on disk records which way an agent was made. */
if (colleaguesShort) {
  console.log('Note: colleagues is added at birth to role-template agents only; an agent made');
  console.log('from custom instructions lacks it by design, so its count is an upper bound.');
}
if (communityByLine) {
  console.log('Note: community is judged by one line of its rules while on; an agent with older wording reads');
  console.log('delivered until its next board start.');
}
console.log('This tool CHANGES NOTHING. The board refreshes some blocks at start; the working rules wait for consent (#539).');
/* Exit 0 always: this is a REPORT, and a non-zero here would wire a standing
   fleet condition into every caller's failure path. A number is the output. */
