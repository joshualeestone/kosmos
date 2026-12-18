'use strict';
/**
 * #4557 (umbrella #4554, Josh 2026-09-29 09:06): make a whole team of agents from a seeded team
 * definition, a lead plus the agents who report to it.
 *
 * This module only BUILDS. It turns a seeded team (April's catalogue, #4555) and the names the
 * person chose into one create spec per member, in the order they must be made. The page then makes
 * each one through the existing POST /api/agents, one request per member, so every member gets the
 * same birth a single agent gets (account check, project attach, created count) and a failed one
 * can be retried alone. Nothing here writes an agent; `refresh()` downloads and stores the catalogue.
 *
 * The catalogue is read through `catalogue()`, which is injectable (setCatalogue) for tests and
 * loads `./catalogue` lazily otherwise. Since #4632 the catalogue is DOWNLOADED, not shipped: a board
 * that has not downloaded one has no teams, and `refresh()` is what the Team screen's routes call so
 * that opening the screen is what downloads it.
 */
const create = require('./create');
const plusteam = require('./plusteam');   // kosmos#10414: which teams come with Kosmos+

let injected = null;

/** Tests hand in a catalogue in the agreed shape; false means not installed; null restores the real one. */
function setCatalogue(c) { injected = (c === false) ? false : (c || null); teamOfMemo.clear(); }

/* Whether a machine name is already taken on this computer, by the same two things create refuses on:
   the agent's folder, or its launch job (create.js, before it makes anything). */
function takenDefault(slug) {
  const held = create.nameHeld(slug);
  return held.folder || held.job;
}

/* kosmos#8466: on Windows a name held only by a leftover Scheduled Task (no folder) is not "an agent on your board", and
   the generic sentence gave no way to free it. Such a seat gets create's own words for that name (create.win32HeldTaskWords:
   the row that removes the task, or the task to delete in Task Scheduler), so the two screens agree. null otherwise. */
function heldWordsDefault() {
  /* One per specs call (review 5): the leftover list (a full survey) is read at most once for every seat it is asked for. */
  let leftovers;
  const once = () => {
    if (leftovers === undefined) {
      try { leftovers = require('./delete-leftover').settingsLeftovers({ platform: 'win32' }); } catch { leftovers = null; }
    }
    return leftovers;
  };
  return (slug, raw) => {
    if (process.platform !== 'win32') return null;
    const held = create.nameHeld(slug, 'win32');
    return (held.job && !held.folder) ? create.win32HeldTaskWords(slug, raw, once) : null;
  };
}

/* Whether that machine name belongs to an agent the person removed (remove keeps its folder). Loaded
   when asked: remove.js itself loads create.js. */
function removedDefault(slug) {
  return require('./remove').isRemoved(slug);
}

/** The catalogue, or null when it is not installed on this build. */
function catalogue() {
  if (injected === false) return null;
  if (injected) return injected;
  try {
    return require('./catalogue');
  } catch (err) {
    if (err && err.code === 'MODULE_NOT_FOUND' && /['"]\.\/catalogue['"]/.test(String(err.message))) return null;
    throw err;
  }
}

/* What create.js says for a name on the removed list, up to its last clause. The sentence itself stays a
   literal at create's refusal (a source test reads it there, web.inline-errors-2606), so this is a second
   copy; teamseed.test.js reads create.js and fails when the two differ. */
const REMOVED_WORDS = ' is on your removed list. Put that one back from "Show removed agents" at the bottom of the Agents tab, delete what was left of it there to free the name, or ';
const NOT_INSTALLED = 'the prebuilt teams are not installed in this version of Kosmos yet';
/* #4632: the board holds no catalogue (it is downloaded when the Team screen or the role picker opens,
   and this computer was offline or the download was refused). */
const NOT_DOWNLOADED = 'Kosmos has not downloaded the prebuilt teams to this computer yet. Check it is online and try again';
/* The download worked and what came was refused (its signature, its format, a serial this version will
   not take): being online does not help, so the sentence must not say it would. */
const REFUSED = 'Kosmos downloaded the prebuilt teams but could not use them';
/* Kosmos keeps no record of a team that is half made. After a page reload in the middle of making one,
   the agents already made are simply agents, and their names are taken. */
const MAYBE_OURS = '. If you were making this team a moment ago, those agents are already on your board';
/* A newer catalogue arrived between the screen opening and the button: the rows on screen are the old
   team's seats. */
const CHANGED = 'this prebuilt team was updated after this screen opened, so its seats no longer match. Go back and open the team again';
/* #4557 (April, #4555 review): a call into the catalogue can throw. That is "unavailable", like not
   installed, never a 500 that reads as a bug in the page. */
const BROKEN = 'the prebuilt teams could not be read in this version of Kosmos';

function guarded(fn) {
  return function (...args) {
    try {
      return fn(...args);
    } catch (err) {
      // Not always the catalogue: a create helper or the disk can throw here too, so log where.
      console.error('[teamseed] ' + (fn.name || 'a call') + ' failed:', (err && err.stack) ? String(err.stack).split('\n').slice(0, 3).join(' | ') : err);
      return { ok: false, because: BROKEN, unavailable: true };
    }
  };
}

function membersOf(team) {
  return Array.isArray(team && team.members) ? team.members : [];
}

/** The lead's slot: the one member that reports to no one. */
function leadSlot(team) {
  const leads = membersOf(team).filter((m) => m && m.reportsTo === null);
  return leads.length === 1 ? leads[0].slot : null;
}

/** Why there are no teams to read from `c`, or null. A catalogue that cannot say what it holds (a
 *  test's fixture) is taken as holding what it answers. */
function notHeld(c) {
  if (!c) return NOT_INSTALLED;
  if (typeof c.status !== 'function') return null;
  const s = c.status();
  if (s && s.loaded) return null;
  // The catalogue's own reason (an address, a status code, a serial) goes to the log, never the screen.
  const why = s && typeof s.error === 'string' ? s.error : '';
  if (why && why !== loggedWhy) { loggedWhy = why; console.error('[teamseed] no prebuilt teams: ' + why); }
  return s && s.refused === true ? REFUSED : NOT_DOWNLOADED;
}
let loggedWhy = '';

/**
 * Download the catalogue for the routes the Team screen opens with. A board that HOLDS one asks
 * only when the catalogue says a check is due. A board that holds none asks every time: the person
 * opened the screen to get the teams, and "try again" after reconnecting must really try.
 * Never rejects: a failure only means the screen is told there are no teams yet.
 * @returns {Promise<void>}
 */
async function refresh(cat) {
  try {
    const c = cat === undefined ? catalogue() : cat;
    if (!c || typeof c.refresh !== 'function') return;
    // A copy that arrived and was refused is not asked for again at once: only a new publish changes it.
    const st = typeof c.status === 'function' ? (c.status() || {}) : {};
    await c.refresh({ force: !st.loaded && st.refused !== true });
    teamOfMemo.clear();   // kosmos#11188: a new catalogue reaches the badges at once
  } catch (err) {
    console.error('[teamseed] the catalogue refresh failed:', (err && err.message) || err);
  }
}

/* kosmos#10403: the marketplace's two additions to a team, each kept only when well formed and dropped otherwise,
   like group (#5021): the catalogue's builder is what refuses a bad one, and the board never refuses the catalogue
   over either. */
const LOOK_NAME = /^[a-z]+(-[a-z]+)*$/;   // shaped like a name only: the page falls back for a name it has no art for
const SETUP_KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// The catalogue builder's line rule, repeated: 1 to 200 characters, no space at either end, no newline, no two
// whitespace characters in a row. The board is otherwise more lenient than the builder (an unknown field is dropped,
// not refused; a non-true featured reads as false); this rule is repeated because the page renders these strings.
const line = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 200 && v.trim() === v && !/\s{2}|\n/.test(v);
/** A choice or default as the page sends it back (trimmed, one plain space between words), or the page could never
 *  match it. Beyond line, this refuses a lone tab, carriage return or no-break space between words. */
const normalLine = (v) => line(v) && v === v.trim().replace(/\s+/g, ' ');
/** The most questions a team's setup may hold (the catalogue builder's MAX_SETUP, kosmos#10405: 40 became 60). */
const MAX_SETUP = 60;
/** The longest answer kept (kosmos#10405). */
const MAX_ANSWER = 500;
/** The file a team's answers are kept in, in its project folder: one per team, so a second workflow team on the same
 *  project gets its own (a team key is lowercase words and hyphens, which is also all seedSetupAnswers accepts). */
function setupFileFor(teamKey) { return 'setup-answers-' + teamKey + '.md'; }

/** kosmos#10405: the person's setup answers for a workflow team, checked against its questions. Returns
 *  { ok:true, answers:[{ key, ask, answer }], later:[{ key, ask, help?, choices?, default? }] } or { ok:false, because }. An answer is
 *  one line (a newline or another control character is refused, never silently joined); a "now" question that is
 *  not optional needs one; a question with choices takes only one of them; a key the team does not ask is
 *  refused, since it means the page read another version of the team. */
function setupAnswers(wf, given) {
  if (!given || typeof given !== 'object' || Array.isArray(given)) return { ok: false, because: 'we could not read the setup answers' };
  const byKey = new Map(wf.setup.map((q) => [q.key, q]));
  for (const k of Object.keys(given)) if (!byKey.has(k)) return { ok: false, because: CHANGED };
  const answers = [];
  const later = [];
  for (const q of wf.setup) {
    const raw = given[q.key];
    if (raw !== undefined && raw !== null && typeof raw !== 'string') return { ok: false, because: 'the answer to "' + q.ask + '" is not text' };
    const a = typeof raw === 'string' ? raw.trim() : '';
    // The brief is marked out with <!-- --> comments the board rewrites by, so an answer never carries one.
    if (/<!--|-->/.test(a)) return { ok: false, because: 'the answer to "' + q.ask + '" cannot hold <!-- or -->' };
    if (/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(a)) return { ok: false, because: 'the answer to "' + q.ask + '" must be one line' };
    if (a.length > MAX_ANSWER) return { ok: false, because: 'the answer to "' + q.ask + '" is longer than ' + MAX_ANSWER + ' characters' };
    if (a && q.choices && !q.choices.includes(a)) return { ok: false, because: 'the answer to "' + q.ask + '" must be one of its choices' };
    // A later question, or an optional one the person left blank, is still the lead's to ask, with its notes.
    if (q.asked === 'later' || (!a && q.optional)) {
      if (a) answers.push({ key: q.key, ask: q.ask, answer: a });
      else later.push({ key: q.key, ask: q.ask, ...(q.help ? { help: q.help } : {}), ...(q.choices ? { choices: q.choices } : {}),
        ...(q.default !== undefined ? { default: q.default } : {}) });
      continue;
    }
    if (!a && !q.optional) return { ok: false, because: 'answer "' + q.ask + '"' };
    if (a) answers.push({ key: q.key, ask: q.ask, answer: a });
  }
  return { ok: true, answers, later };
}

/** The file the answers are kept in, in the project folder: "- key: answer" lines a person can read and edit
 *  (the shape slice D's trial already reads, #10406), then the questions still to ask. */
function setupFileText(teamLabel, s, mod) {
  const out = ['# Setup answers for ' + teamLabel, '',
    mod ? 'Your answers when this agent was added. Change any line here and tell the agent; it reads this file.'
      : 'Your answers when the team was made. Change any line here and tell the team\'s lead; the lead reads this file.', ''];
  for (const a of s.answers) out.push('- ' + a.key + ': ' + a.answer);
  if (s.later.length) {
    out.push('', '## Still to answer', '', (mod ? 'The agent asks these once it is working.' : 'The lead asks these once the team is working.') + ' Add the answer after the colon.', '');
    for (const q of s.later) out.push('- ' + q.key + ': ');
  }
  return out.join('\n') + '\n';
}

/** The section added to the LEAD's brief only: what was answered, where the answers live, and what to ask next. */
function setupBriefSection(s, inProject, file, fileThere, mod) {
  // kosmos#10432: a module's one agent reads the same section, worded for an agent added on its own.
  const w = (t) => !mod ? t : t.split('before your team was made').join('before you were added')
    .split('time this team was made').join('time this module was added').split('Your team has no project').join('You have no project')
    .split('once your team is working').join('once you are working');
  const where = !inProject ? null : fileThere
    ? ['The person answered these before your team was made. ' + file + ' was already in your project folder, from an earlier',
      'time this team was made, and was left as it is: these lines are the newer answers. Tell the person, and ask which to keep.']
    : ['The person answered these before your team was made. A copy is kept in ' + file + ' in your project folder,',
      'where the person may change an answer. If that file is missing, or it disagrees with these lines, ask the person which is right.'];
  // w() rewords only Kosmos's own sentences: the person's answers and the catalogue's questions are pushed as given.
  const out = ['', '## Your setup', ''].concat((where || ['The person answered these before your team was made. Your team has no project, so these lines are the only copy:',
    'if the person changes an answer, keep the new one in your own notes.']).map(w), ['']);
  if (s.answers.length) for (const a of s.answers) out.push('- ' + a.key + ' (' + a.ask + '): ' + a.answer);
  else out.push('- (none answered yet)');
  if (s.later.length) {
    out.push('', w('Still to ask, in conversation, one at a time once your team is working, saying why you need each.'),
      (inProject ? 'Write each answer into ' + file + ' as "- key: answer".' : 'Keep each answer in your own notes.')
        + ' Where a question has no answer, do what its note says.', '');
    for (const q of s.later) {
      const notes = [q.help, q.choices ? 'one of: ' + q.choices.join(', ') : '', q.default !== undefined ? 'with no answer: ' + q.default : ''].filter(Boolean);
      out.push('- ' + q.key + ': ' + q.ask + (notes.length ? ' (' + notes.join('; ') + ')' : ''));
    }
  }
  out.push('', 'Never ask for a password, key, token or account number in conversation or in that file: those go through',
    'Connections in Kosmos.');
  return out.join('\n') + '\n';
}

/** The look for a heading: { icon, colour }, two names the page maps to its own art, or null. Looked up by the
 *  trimmed heading; the catalogue's builder refuses a heading with spaces around it, so the keys match. */
function lookFor(looks, group) {
  if (!looks || typeof looks !== 'object' || typeof group !== 'string') return null;
  return lookOf(Object.prototype.hasOwnProperty.call(looks, group) ? looks[group] : null);
}
/** A look as { icon, colour } when both are shaped like names, else null. kosmos#9738: a module carries its own (its
 *  module.json `look`), checked by the same rule as a team heading's, so a module tile is not the plain square. */
function lookOf(l) {
  // test() would read undefined as the word "undefined"; 40 characters is far past any icon or colour name (review 2)
  const name = (v) => typeof v === 'string' && v.length <= 40 && LOOK_NAME.test(v);
  return l && typeof l === 'object' && name(l.icon) && name(l.colour) ? { icon: l.icon, colour: l.colour } : null;
}

/** A team's workflow as { promise, featured, setup: [{ key, ask, help?, choices?, asked?, optional?, default? }] }, or
 *  null when it has none or any part of it is malformed. Only the known fields are copied. asked, optional and
 *  default are kosmos#10405's (settled with April, the format's owner): asked is "now" (before Add) or "later" (the
 *  lead asks it in conversation), optional is a boolean, default is one of the choices when there are choices. */
function workflowOf(team) {
  const w = team && team.workflow;
  if (!w || typeof w !== 'object' || Array.isArray(w) || !line(w.promise) || !Array.isArray(w.setup) || w.setup.length < 1 || w.setup.length > MAX_SETUP) return null;
  const keys = new Set();
  const setup = [];
  for (const q of w.setup) {
    if (!q || typeof q !== 'object' || typeof q.key !== 'string' || !SETUP_KEY.test(q.key) || keys.has(q.key) || !line(q.ask)) return null;
    if (q.help !== undefined && !line(q.help)) return null;
    if (q.choices !== undefined && (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 12 || !q.choices.every(normalLine)
      || new Set(q.choices.map((x) => x.toLowerCase())).size !== q.choices.length)) return null;
    if (q.asked !== undefined && q.asked !== 'now' && q.asked !== 'later') return null;
    if (q.optional !== undefined && typeof q.optional !== 'boolean') return null;
    if (q.default !== undefined && (!normalLine(q.default) || (q.choices !== undefined && !q.choices.includes(q.default)))) return null;
    keys.add(q.key);
    setup.push({ key: q.key, ask: q.ask, ...(q.help !== undefined ? { help: q.help } : {}), ...(q.choices !== undefined ? { choices: q.choices.slice() } : {}),
      asked: q.asked === 'later' ? 'later' : 'now', optional: q.optional === true, ...(q.default !== undefined ? { default: q.default } : {}) });
  }
  return { promise: w.promise, featured: w.featured === true, setup };
}

/* kosmos#10432: a catalogue module (shape decided on #10431) read as a ONE-member team, so list, detail and specs take
   it on the paths a team already uses, the Kosmos+ lock and the setup answers included. Its one agent is the member
   (slot "module", reporting to nobody), and its skill is that member's WHOLE instructions (catalogue
   moduleInstructions), never a brief layered into a role. Its role is the catalogue's agent.role when this board has
   that role, else MODULE_ROLE: create needs a role, and the label the person sees is the agent's title either way.
   A module whose key is also a team's is left out, so the key always means one thing. */
const MODULE_ROLE = 'ops';
function moduleAsTeam(key, c) {
  if (!c || typeof c.moduleEntry !== 'function') return null;
  if (typeof c.team === 'function' && c.team(key)) return null;
  const m = c.moduleEntry(key);
  if (!m) return null;
  const roles = require('./roles');
  const role = typeof m.agent.role === 'string' && roles.byKey(m.agent.role) ? m.agent.role : MODULE_ROLE;
  const look = lookOf(m.look);
  return { key: m.key, label: m.label, blurb: m.blurb, purpose: m.purpose, kind: 'module', rank: m.rank, project: m.project,
    workflow: m.workflow, module: true, ...(look ? { look } : {}),
    members: [{ slot: m.agent.slot, role, title: m.agent.title, name: m.agent.name, focus: m.agent.focus, reportsTo: null, avatar: m.agent.avatar }] };
}

/* kosmos#11188: which marketplace team a project or an agent came from. The record keeps the team's KEY alone (`fromTeam`),
   so a renamed team or better art reaches the ones already added; its name and look are read here when the board answers. */
const TEAM_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** The key to store: undefined when none was sent, the key when it is one, else an Error. */
function cleanFromTeam(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !TEAM_KEY.test(v)) throw new Error('that team is not one Kosmos knows');
  return v;
}
/** { key, label, look } for a stored key (module: true for a single agent), or null for none. label and look are null when this board's catalogue does
 *  not hold that team now (not downloaded, or the marketplace is off): the page then draws what it has art for, or nothing. */
/* The board asks for these on every poll, once per agent and project, and a module's key reads every module in the
   catalogue. So the answer for the real catalogue is kept for a short while; a refresh or a swapped catalogue clears it. */
const TEAM_OF_TTL_MS = 30 * 1000;
const teamOfMemo = new Map();
function teamOfKey(key, cat) {
  if (typeof key !== 'string' || !TEAM_KEY.test(key)) return null;
  if (cat !== undefined) return teamOfKeyNow(key, cat);
  const now = Date.now();
  const hit = teamOfMemo.get(key);
  const v = hit && now - hit.at < TEAM_OF_TTL_MS ? hit.v : teamOfKeyNow(key, undefined);
  // Only a team that was found is kept: "not found" may mean the catalogue has not downloaded yet, and it is read again next time.
  if (v.label !== null && (!hit || hit.v !== v)) { if (teamOfMemo.size > 500) teamOfMemo.clear(); teamOfMemo.set(key, { at: now, v }); }
  return { ...v, look: v.look ? { ...v.look } : v.look };   // a copy: a caller that changes it changes nothing kept
}
function teamOfKeyNow(key, cat) {
  const none = { key, label: null, look: null };
  try {
    const c = cat === undefined ? catalogue() : cat;
    if (!c || typeof c.team !== 'function') return none;
    const t = c.team(key) || moduleAsTeam(key, c);
    if (!t) return none;
    const group = typeof t.group === 'string' && t.group.trim() ? t.group.trim() : null;
    const look = t.module ? lookOf(t.look) : (group && typeof c.groupLooks === 'function' ? lookFor(c.groupLooks(), group) : null);
    return { key, label: line(t.label) ? t.label : null, look: look || null, ...(t.module ? { module: true } : {}) };
  } catch { return none; }   // a catalogue that cannot be read never costs the board its projects or agents
}

/** For the Team dropdown: every seeded team, business then personal, each by rank.
 *  `opts.modules`: add the catalogue's modules after the teams (kosmos#10432). Only the marketplace asks: the Team
 *  step's dropdown, which has no place for a single agent, lists teams alone, as before. */
function list(cat, opts) {
  const c = cat === undefined ? catalogue() : cat;
  const gone = notHeld(c);
  if (gone) return { ok: false, because: gone, unavailable: true };
  const looks = typeof c.groupLooks === 'function' ? c.groupLooks() : null;
  const teams = (c.teams() || []).map((t) => {
    const group = typeof t.group === 'string' && t.group.trim() ? t.group.trim() : null;
    const look = group && lookFor(looks, group);
    const wf = workflowOf(t);
    return {
      key: t.key, label: t.label, blurb: t.blurb, kind: t.kind, rank: t.rank, count: membersOf(t).length,
      // #5021: the catalogue's heading for the team when it is a name; anything else is dropped (the page then heads
      // the team by its kind), never a reason to refuse the catalogue (engine/catalogue.js says why).
      ...(group ? { group } : {}),
      ...(look ? { look } : {}),
      // The tile's "Workflow included" tag and the featured row; the questions themselves are in detail().
      ...(wf ? { workflow: { promise: wf.promise, featured: wf.featured, questions: wf.setup.length } } : {}),
      // plus (kosmos#10414): the tile's "Comes with Kosmos+", so it needs no detail read. Set by the lock's own rule
      // (plusteam.requires, any workflow block, read or not), so a block this board cannot read (over its question
      // limit, say) still shows as Kosmos+ rather than free. Whether THIS computer has it is in the detail read.
      ...(plusteam.requires(t) ? { plus: true } : {}),
    };
  });
  // kosmos#10432: the modules, after the teams, as their own kind ("module", one agent). Every module has a workflow,
  // so every one comes with Kosmos+ (plusteam.requires).
  const mods = opts && opts.modules && typeof c.modules === 'function' ? (c.modules() || []) : [];
  for (const raw of mods) {
    const t = moduleAsTeam(raw.key, c);
    if (!t) continue;
    const wf = workflowOf(t);
    const look = lookOf(t.look);   // kosmos#9738: the module's own look; none (or malformed) keeps the plain square
    teams.push({ key: t.key, label: t.label, blurb: t.blurb, kind: 'module', rank: t.rank, count: 1, module: true,
      ...(look ? { look } : {}),
      ...(wf ? { workflow: { promise: wf.promise, featured: false, questions: wf.setup.length } } : {}),
      ...(plusteam.requires(t) ? { plus: true } : {}) });
  }
  // The catalogue's own order (business, then personal, each by rank): ranks restart per kind, so rank
  // alone would interleave the two. Modules come last (kindOrder 3, after a team of a kind this board does not know). Sorted here too, since a catalogue handed in may not be in order.
  const kindOrder = (k) => { if (k === 'module') return 3; const i = ['business', 'personal'].indexOf(k); return i === -1 ? 2 : i; };
  teams.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || (a.rank || 0) - (b.rank || 0) || String(a.label).localeCompare(String(b.label)));
  return { ok: true, teams };
}

/** For the confirm screen: one team's members, lead first, with the suggested names. */
function detail(key, cat) {
  const c = cat === undefined ? catalogue() : cat;
  const gone = notHeld(c);
  if (gone) return { ok: false, because: gone, unavailable: true };
  const team = c.team(key) || moduleAsTeam(key, c);
  if (!team) return { ok: false, because: 'there is no prebuilt team called ' + JSON.stringify(String(key)), notFound: true };
  const lead = leadSlot(team);
  // Refused here too, so the confirm screen never shows a team Create would then refuse.
  if (!lead) return { ok: false, because: 'this prebuilt team has no single lead, so it cannot be made' };
  const members = ordered(team).map((m) => ({
    slot: m.slot, title: m.title, role: m.role, name: m.name,
    reportsTo: m.reportsTo, portrait: Boolean(m.avatar && m.avatar.image),
    // kosmos#9794: the portrait's presentation, so the team screen suggests a name from the matching half of the pool.
    presentation: m.avatar && typeof m.avatar.presentation === 'string' ? m.avatar.presentation : null,
    // kosmos#11093: the agent's job in the catalogue's words, for the marketplace's workflow map (strings only).
    focus: Array.isArray(m.focus) ? m.focus.filter((x) => typeof x === 'string') : [],
  }));
  return {
    ok: true,
    team: { key: team.key, label: team.label, purpose: team.purpose, caution: typeof team.caution === 'string' ? team.caution : null, project: team.project || null, lead,
      workflow: workflowOf(team), ...(team.module ? { module: true } : {}),
      // kosmos#11093: the order the agents' work runs in, for the marketplace's swim lane. Kept only when it names every
      // member once; anything else is dropped and the page uses its own rule.
      flowOrder: flowOrderOf(team),
      // kosmos#11093: the steps that wait for the person (who acts, the verb, on what), for the swim lane's gold boxes.
      personSteps: personStepsOf(team) },
    members,
  };
}

function flowOrderOf(team) {
  const slots = membersOf(team).map((m) => m.slot);
  const o = team && team.flowOrder;
  if (!Array.isArray(o) || o.length !== slots.length || new Set(o).size !== o.length || !o.every((x) => slots.includes(x))) return null;
  return o.slice();
}

// The verbs a person step may use.
const PERSON_VERBS = ['approve', 'post', 'send', 'sign', 'decide', 'pay', 'file', 'publish', 'book'];
function personStepsOf(team) {
  const slots = membersOf(team).map((m) => m.slot);
  const list = team && team.personSteps;
  const ok = (e) => e && typeof e === 'object' && !Array.isArray(e)
    && Object.keys(e).every((k) => ['from', 'does', 'what', 'named'].includes(k))
    && slots.includes(e.from) && PERSON_VERBS.includes(e.does)
    && typeof e.what === 'string' && e.what.trim() !== '' && e.what.trim().length <= 60
    && (e.named === undefined || typeof e.named === 'boolean');
  if (!Array.isArray(list) || !list.length || !list.every(ok)) return null;
  return list.map((e) => ({ from: e.from, does: e.does, what: e.what.trim(), named: e.named === true }));
}

/** Lead first, then the reports in the seed's own order. */
function ordered(team) {
  const lead = leadSlot(team);
  const ms = membersOf(team);
  return ms.filter((m) => m.slot === lead).concat(ms.filter((m) => m.slot !== lead));
}

/**
 * Every member's create spec, in the order to make them, for the names the person chose.
 *
 * @param {{team:string, names:Object<string,string>, project?:(string|null), checkTaken?:boolean,
 *   provider?:string, account?:string}} req
 *   names maps every slot to the name the person chose; project is an existing project id or null.
 *   provider and account (#4719) are the team step's one choice for the whole team, carried by every
 *   member's spec exactly as the single-agent form sends them: provider only when it is not the
 *   default (Anthropic), account only when one was chosen. POST /api/agents checks both, per member.
 *   checkTaken also refuses a name already taken on this computer. The page asks for it before making
 *   anything, so a taken suggested name is caught before the first agent; it is off when the page
 *   re-reads the specs to retry, because by then some of the names are taken by this team itself.
 * @param {{taken?:function(string):boolean, removed?:function(string):boolean}} [deps] tests replace the checks.
 * @returns {{ok:true, team:string, specs:Array<{slot,title,session,spec,avatar}>}|{ok:false, because:string}}
 */
function specs(req, cat, deps) {
  const c = cat === undefined ? catalogue() : cat;
  const taken = (deps && typeof deps.taken === 'function') ? deps.taken : takenDefault;
  // A caller that hands in its own checks (a test) gets no read of this computer's removed list.
  const removed = deps ? (typeof deps.removed === 'function' ? deps.removed : () => false) : removedDefault;
  // kosmos#8466: the words for a seat a leftover Windows task holds; replaced with the taken check, as removed is.
  const heldWords = (deps && typeof deps.heldWords === 'function') ? deps.heldWords
    : (deps && typeof deps.taken === 'function') ? () => null : heldWordsDefault();
  const gone = notHeld(c);
  if (gone) return { ok: false, because: gone, unavailable: true };
  const key = req && req.team;
  const team = c.team(key) || moduleAsTeam(key, c);
  if (!team) return { ok: false, because: 'there is no prebuilt team called ' + JSON.stringify(String(key)), notFound: true };
  const lead = leadSlot(team);
  if (!lead) return { ok: false, because: 'this prebuilt team has no single lead, so it cannot be made' };

  const given = (req && req.names && typeof req.names === 'object') ? req.names : {};
  // The page sends one name per row it shows, blank or not. A seat it names that this team lacks, or
  // (when it named any) a seat of this team it did not name, means its rows are another version's.
  const slots = membersOf(team).map((m) => m.slot);
  const named = Object.keys(given);
  if (named.some((s) => !slots.includes(s)) || (named.length && slots.some((s) => !named.includes(s)))) {
    return { ok: false, because: CHANGED };
  }
  const names = {};
  const seen = new Map();
  const takenSeats = [];
  const heldSeats = [];   // kosmos#8466: seats held only by a leftover Windows task, in create's words
  for (const m of membersOf(team)) {
    const raw = typeof given[m.slot] === 'string' ? given[m.slot].trim() : '';
    if (!raw) return { ok: false, because: 'give the ' + m.title + ' a name' };
    const problem = create.nameProblem(raw);
    if (problem) return { ok: false, because: 'the ' + m.title + '\'s name: ' + problem };
    const slug = create.slugFor(raw);
    if (seen.has(slug)) return { ok: false, because: 'the ' + seen.get(slug) + ' and the ' + m.title + ' have the same name; give each one its own' };
    seen.set(slug, m.title);
    /* A REMOVED agent keeps its folder, so its name is taken too, but it is not "on your board": say
       what create itself says for that name (the removed list, and how to free the name). */
    if (req && req.checkTaken === true && removed(slug)) {
      return { ok: false, because: raw + REMOVED_WORDS + 'give the ' + m.title + ' another name' };
    }
    if (req && req.checkTaken === true && taken(slug)) {
      const words = heldWords(slug, raw);
      // kosmos#8466 review 3: kept, not returned at once, so every taken seat is still said in one answer.
      if (words) heldSeats.push('the ' + m.title + '\'s name: ' + words);
      else takenSeats.push({ raw, title: m.title });
    }
    names[m.slot] = raw;
  }
  // Every taken name in one answer: making the same team again takes all of its suggested names.
  let agents = null;
  if (takenSeats.length === 1) {
    agents = 'there is already an agent called ' + takenSeats[0].raw + ' on this computer; give the ' + takenSeats[0].title + ' another name' + MAYBE_OURS;
  }
  if (takenSeats.length > 1) {
    agents = 'these names are already taken on this computer: ' + takenSeats.map((t) => t.raw + ' (the ' + t.title + ')').join(', ') + '; give each one another name' + MAYBE_OURS;
  }
  if (agents && !heldSeats.length) return { ok: false, because: agents };
  /* kosmos#8466: seats held only by a leftover Windows task, each in create's words (each ends with its own full stop),
     after the agents' sentence when there is one; every one after the first starts with a capital. */
  if (heldSeats.length) {
    const parts = (agents ? [agents + '.'] : []).concat(heldSeats);
    return { ok: false, because: parts.map((p, i) => (i ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join(' ') };
  }

  /* April (#4555): the catalogue's own reason, per member, for anything it would refuse (a role this
     version lacks among them), so a member is never made with its team brief silently missing. */
  const briefs = {};
  for (const m of membersOf(team)) {
    if (team.module) {
      // kosmos#10432: the module's skill is the agent's whole instruction file (with the name filled in, the running
      // record and the messaging block), sent as `instructions`, which create takes verbatim.
      briefs[m.slot] = typeof c.moduleInstructions === 'function' ? c.moduleInstructions(team.key, names[m.slot]) : null;
      if (typeof briefs[m.slot] !== 'string' || !briefs[m.slot]) return { ok: false, because: 'the ' + m.title + '\'s instructions could not be made' };
      continue;
    }
    const why = typeof c.memberProblem === 'function' ? c.memberProblem(team.key, m.slot, names) : null;
    if (why) return { ok: false, because: why };
    /* Only the team section: create layers it INTO the role's own instructions, which already carry the
       role text and the live messaging block (iteration 14: the full memberInstructions file doubled the
       role text and froze a copy of the messaging block). A catalogue without the section function
       (an older build, a test fake) gives its whole brief. */
    briefs[m.slot] = typeof c.memberTeamSection === 'function'
      ? c.memberTeamSection(team.key, m.slot, names)
      : c.memberInstructions(team.key, m.slot, names);
    if (typeof briefs[m.slot] !== 'string' || !briefs[m.slot]) return { ok: false, because: 'the ' + m.title + '\'s instructions could not be made' };
  }

  /* kosmos#10405: a workflow team's setup answers, when the page sends them. Checked against the team's own
     questions; the lead's brief alone gains a "Your setup" section, and the file for the project folder is returned
     for the caller to write. Sent for a team with no workflow, they are refused (another version of the team).
     Not sent at all: the team is made exactly as before, with no section and no file. */
  let setup = null;
  const inProject = Boolean(req && typeof req.project === 'string' && req.project.trim());
  if (req && req.setup !== undefined && req.setup !== null) {
    const wf = workflowOf(team);
    if (!wf) return { ok: false, because: CHANGED };
    const s = setupAnswers(wf, req.setup);
    if (!s.ok) return s;
    const file = setupFileFor(team.key);
    const text = setupFileText(team.label, s, team.module);
    // An answers file already there with other text is an earlier one, kept; the same text is this make's own retry.
    const older = inProject && typeof req.setupFileText === 'string' && req.setupFileText !== text;
    briefs[lead] = briefs[lead].replace(/\n*$/, '\n') + setupBriefSection(s, inProject, file, older, team.module);   // one blank line before the section
    setup = { file, text };
  }

  const project = (req && typeof req.project === 'string' && req.project.trim()) ? req.project.trim() : null;
  // Refused, not read as "none": a provider that is not text would otherwise quietly mean Claude.
  if (req && req.provider != null && typeof req.provider !== 'string') return { ok: false, because: 'that provider is not one Kosmos knows' };
  const provider = (req && typeof req.provider === 'string') ? req.provider.trim().toLowerCase() : '';
  if (provider && !/^[a-z0-9-]{1,32}$/.test(provider)) return { ok: false, because: 'that provider is not one Kosmos knows' };
  const account = (req && typeof req.account === 'string') ? req.account.trim() : '';
  /* #4935 (Josh: "default all of them to a single model"): one model for the whole team, sent only when
     chosen, the way provider and account are. Refused when it is not text, like the provider; create
     checks it is one this provider offers, as it does for a single agent. */
  if (req && req.model != null && typeof req.model !== 'string') return { ok: false, because: 'that model is not one Kosmos knows' };
  const model = (req && typeof req.model === 'string') ? req.model.trim() : '';
  const out = ordered(team).map((m) => ({
    slot: m.slot,
    title: m.title,
    session: create.slugFor(names[m.slot]),   // the name the member's agent will have on this computer
    spec: {
      name: names[m.slot],
      // #4557 (Josh): the SAME create path as a single agent. The member's brief is layered INTO its
      // role's standard instructions (teamInstructions), never sent as `instructions`, which would
      // replace them.
      role: m.role,
      label: m.title,
      fromTeam: team.key,   // kosmos#11188: so the agent keeps its team's badge
      ...(team.module ? { instructions: briefs[m.slot] } : { teamInstructions: briefs[m.slot] }),
      reportsTo: m.slot === lead ? null : create.slugFor(names[lead]),
      ...(project ? { projects: [project] } : {}),
      ...(provider && provider !== 'anthropic' ? { provider } : {}),
      ...(account ? { account } : {}),
      ...(model ? { model } : {}),
    },
    avatar: { image: (m.avatar && typeof m.avatar.image === 'string' && m.avatar.image) ? m.avatar.image : null },
  }));
  return { ok: true, team: team.key, ...(team.module ? { module: true } : {}), specs: out, ...(setup ? { setup } : {}) };
}

module.exports = {
  list: guarded(list), detail: guarded(detail), specs: guarded(specs),
  cleanFromTeam, teamOfKey, refresh, setCatalogue, catalogue, setupFileFor, workflowOf, MAX_SETUP, REMOVED_WORDS, NOT_INSTALLED, NOT_DOWNLOADED, REFUSED, CHANGED, BROKEN,
};
