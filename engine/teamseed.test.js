'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #4557: engine/teamseed.js builds one create spec per member of a seeded team, in the order to make
   them. Hermetic: the catalogue is a fixture in the shape agreed with #4555 on the card, injected per
   call, so nothing here depends on the real seed existing yet. */
const test = require('node:test');
const assert = require('node:assert/strict');

/* #4632: the real catalogue is downloaded, not shipped. The one test below that reads it needs the
   published fixture stored in a sandboxed data root, before anything from engine/ loads. */
require('../test-support/catalogue-fixture').sandboxWithCatalogue('teamseed');
const teamseed = require('./teamseed');

function fixture() {
  const teams = [
    {
      key: 'marketing', kind: 'business', rank: 2, label: 'Marketing Team', blurb: 'b', purpose: 'Grow the business.', caution: 'The lead briefs the rest.',
      project: { name: 'Marketing', goal: 'g' },
      members: [
        { slot: 'content', role: 'copy', title: 'Content Writer', name: 'Leo', reportsTo: 'lead', focus: [], avatar: { id: 'm-content', image: null, presentation: 'man' } },
        { slot: 'lead', role: 'cmo', title: 'Chief Marketing Officer', name: 'Maya', reportsTo: null, focus: [], avatar: { id: 'm-lead', image: 'web/avatars/teams/m-lead.webp', presentation: 'woman' } },
        { slot: 'social', role: 'social', title: 'Social Media Manager', name: 'Ana', reportsTo: 'lead', focus: [], avatar: { id: 'm-social' } },
      ],
    },
    {
      key: 'home', kind: 'personal', rank: 1, label: 'Home Team', blurb: 'h', purpose: 'Run the house.',
      members: [
        { slot: 'lead', role: 'ea', title: 'House Manager', name: 'Sam', reportsTo: null, avatar: {} },
        { slot: 'meals', role: 'chef', title: 'Meal Planner', name: 'Rosa', reportsTo: 'lead', avatar: {} },
      ],
    },
    { key: 'nolead', label: 'Broken', rank: 9, members: [{ slot: 'a', role: 'x', title: 'A', name: 'A1', reportsTo: 'b' }] },
  ];
  const calls = [];
  return {
    calls,
    teams: () => teams,
    team: (k) => teams.find((t) => t.key === k) || null,
    memberInstructions: (teamKey, slot, names) => {
      calls.push({ teamKey, slot, names: { ...names } });
      return 'You are **' + names[slot] + '**, on ' + teamKey + ' as ' + slot + '.\n\nReports to ' + names.lead + '.';
    },
  };
}

test('list: every team in the catalogue\'s order (business, then personal, each by rank), with its member count', () => {
  const r = teamseed.list(fixture());
  assert.equal(r.ok, true);
  // home is personal rank 1 and marketing business rank 2: rank alone would put home first.
  assert.deepEqual(r.teams.map((t) => [t.key, t.count]), [['marketing', 3], ['home', 2], ['nolead', 1]]);
  assert.equal(r.teams[0].label, 'Marketing Team');
});

test('a catalogue that throws (a bad generated build) is unavailable, never a throw', () => {
  const broken = { teams() { throw new Error('catalogue-teams.js: bad build'); }, team() { throw new Error('bad build'); } };
  const quiet = console.error; console.error = () => {};
  try {
    for (const r of [teamseed.list(broken), teamseed.detail('marketing', broken), teamseed.specs({ team: 'marketing', names: {} }, broken)]) {
      assert.equal(r.ok, false);
      assert.equal(r.because, teamseed.BROKEN);
      assert.equal(r.unavailable, true);
    }
  } finally { console.error = quiet; }
});

test('not installed: every entry point says so in words and never throws', () => {
  for (const r of [teamseed.list(null), teamseed.detail('marketing', null), teamseed.specs({ team: 'marketing', names: {} }, null)]) {
    assert.equal(r.ok, false);
    assert.equal(r.because, teamseed.NOT_INSTALLED);
  }
});

test('#4632 not downloaded: a catalogue that holds nothing says so at every entry point; one that holds some is read', () => {
  const held = { ...fixture(), status: () => ({ loaded: true }) };
  const empty = { ...fixture(), status: () => ({ loaded: false }) };
  for (const r of [teamseed.list(empty), teamseed.detail('marketing', empty), teamseed.specs({ team: 'marketing', names: {} }, empty)]) {
    assert.equal(r.ok, false);
    assert.equal(r.because, teamseed.NOT_DOWNLOADED);
    assert.equal(r.unavailable, true, 'unavailable (503), never "no such team" (404)');
  }
  assert.equal(teamseed.list(held).ok, true, 'control: the same catalogue, holding a copy, lists');
  assert.equal(teamseed.detail('marketing', held).ok, true);
});

test('#4632 not downloaded: the catalogue\'s own reason stays off the screen, and a REFUSED copy is not blamed on being offline', () => {
  const offline = { ...fixture(), status: () => ({ loaded: false, error: 'fetch failed' }) };
  // Read from the catalogue's `refused` flag, not from its words: the same words without the flag are
  // not a refusal, and the flag with other words is.
  const refused = { ...fixture(), status: () => ({ loaded: false, refused: true, error: 'its signature does not verify' }) };
  const onlyWords = { ...fixture(), status: () => ({ loaded: false, error: 'the downloaded catalogue was refused: x' }) };
  assert.equal(teamseed.list(onlyWords).because, teamseed.NOT_DOWNLOADED);
  // Review 22: the raw reason can be an address and a status code, or a serial. It is logged, not shown.
  const http = { ...fixture(), status: () => ({ loaded: false, error: 'https://example.invalid/catalogue.json answered 503' }) };
  assert.equal(teamseed.list(offline).because, teamseed.NOT_DOWNLOADED);
  assert.equal(teamseed.list(http).because, teamseed.NOT_DOWNLOADED);
  const r = teamseed.list(refused);
  assert.equal(r.because, teamseed.REFUSED);
  assert.doesNotMatch(r.because, /online/, 'being online would not help');
  assert.equal(r.unavailable, true);
});

test('#4632 specs: rows from another version of the team are refused as such, not as a missing name', () => {
  const names = { lead: 'Maya', content: 'Leo', social: 'Ana' };
  assert.equal(teamseed.specs({ team: 'marketing', names: { ...names, design: 'Dee' } }, fixture()).because, teamseed.CHANGED, 'a seat this team does not have');
  assert.equal(teamseed.specs({ team: 'marketing', names: { lead: 'Maya', content: 'Leo' } }, fixture()).because, teamseed.CHANGED, 'a seat the page never named');
  // Controls: a BLANK name is still asked for by its title, and the full set builds.
  assert.match(teamseed.specs({ team: 'marketing', names: { ...names, social: ' ' } }, fixture()).because, /give the Social Media Manager a name/);
  assert.match(teamseed.specs({ team: 'marketing', names: {} }, fixture()).because, /give the .* a name/);
  assert.equal(teamseed.specs({ team: 'marketing', names }, fixture(), { taken: () => false }).ok, true);
});

test('#4632 refresh: asks the catalogue to download, and a failure there never rejects', async () => {
  let asked = 0;
  await teamseed.refresh({ refresh: async () => { asked += 1; } });
  assert.equal(asked, 1);
  // A board holding none really tries (force); one holding a copy leaves the pacing to the catalogue.
  const how = [];
  await teamseed.refresh({ status: () => ({ loaded: false }), refresh: async (o) => { how.push(o); } });
  await teamseed.refresh({ status: () => ({ loaded: true }), refresh: async (o) => { how.push(o); } });
  // A copy that arrived and was refused keeps the catalogue's pacing: asking again cannot change it.
  await teamseed.refresh({ status: () => ({ loaded: false, refused: true }), refresh: async (o) => { how.push(o); } });
  assert.deepEqual(how, [{ force: true }, { force: false }, { force: false }]);
  const quiet = console.error; console.error = () => {};
  try {
    await teamseed.refresh({ refresh: async () => { throw new Error('offline'); } });
    await teamseed.refresh({ refresh: () => { throw new Error('sync throw'); } });
  } finally { console.error = quiet; }
  await teamseed.refresh({});      // a catalogue with nothing to refresh (a test fixture)
  await teamseed.refresh(null);    // not installed
});

test('detail: lead first, suggested names, and whether a portrait ships', () => {
  const r = teamseed.detail('marketing', fixture());
  assert.equal(r.ok, true);
  assert.equal(r.team.lead, 'lead');
  assert.equal(r.team.caution, 'The lead briefs the rest.');
  assert.equal(teamseed.detail('home', fixture()).team.caution, null, 'a team with no caution says none');
  assert.deepEqual(r.members.map((m) => m.slot), ['lead', 'content', 'social']);
  assert.deepEqual(r.members.map((m) => m.name), ['Maya', 'Leo', 'Ana']);
  assert.deepEqual(r.members.map((m) => m.portrait), [true, false, false]);
  // kosmos#9794: the portrait's presentation rides along, null where the catalogue gives none.
  assert.deepEqual(r.members.map((m) => m.presentation), ['woman', 'man', null]);
  assert.equal(teamseed.detail('nope', fixture()).ok, false);
});

const NAMES = { lead: 'Maya Okafor', content: 'Leo', social: 'Ana' };

test('specs: lead first; reports report to the lead by its machine name, however the person renamed it', () => {
  const r = teamseed.specs({ team: 'marketing', names: NAMES }, fixture());
  assert.equal(r.ok, true);
  assert.deepEqual(r.specs.map((s) => s.slot), ['lead', 'content', 'social']);
  assert.equal(r.specs[0].spec.reportsTo, null);
  assert.equal(r.specs[1].spec.reportsTo, 'maya-okafor');
  assert.equal(r.specs[2].spec.reportsTo, 'maya-okafor');
  assert.deepEqual(r.specs.map((s) => s.spec.name), ['Maya Okafor', 'Leo', 'Ana']);
  assert.deepEqual(r.specs.map((s) => s.spec.label), ['Chief Marketing Officer', 'Content Writer', 'Social Media Manager']);
  // The catalogue's own role; a role this version lacks is refused by memberProblem (tested below).
  assert.deepEqual(r.specs.map((s) => s.spec.role), ['cmo', 'copy', 'social']);
});

test('specs: the team brief is the catalogue\'s, built with the CHOSEN names for every slot', () => {
  const cat = fixture();
  const r = teamseed.specs({ team: 'marketing', names: NAMES }, cat);
  // #4557 (Josh): the brief rides as teamInstructions, layered into the role's template; never raw `instructions`.
  assert.equal(r.specs[1].spec.teamInstructions, 'You are **Leo**, on marketing as content.\n\nReports to Maya Okafor.');
  assert.equal(r.specs[1].spec.instructions, undefined);
  assert.equal(cat.calls.length, 3);
  for (const c of cat.calls) assert.deepEqual(c.names, NAMES);
});

test('specs: a project id rides on every member; none means no projects field at all', () => {
  const withP = teamseed.specs({ team: 'marketing', names: NAMES, project: ' p-123 ' }, fixture());
  for (const s of withP.specs) assert.deepEqual(s.spec.projects, ['p-123']);
  const without = teamseed.specs({ team: 'marketing', names: NAMES, project: null }, fixture());
  for (const s of without.specs) assert.equal('projects' in s.spec, false);
});

test('specs: the portrait path rides along, null when the seed has none yet', () => {
  const r = teamseed.specs({ team: 'marketing', names: NAMES }, fixture());
  assert.deepEqual(r.specs.map((s) => s.avatar.image), ['web/avatars/teams/m-lead.webp', null, null]);
});

test('specs refuses, naming the seat: a blank name, a bad name, two seats with one name', () => {
  const cat = fixture();
  // A seat with NO entry at all is another matter (#4632: rows from another version of the team), below.
  let r = teamseed.specs({ team: 'marketing', names: { lead: 'Maya', content: 'Leo', social: '' } }, cat);
  assert.equal(r.ok, false); assert.match(r.because, /Social Media Manager a name/);
  r = teamseed.specs({ team: 'marketing', names: { ...NAMES, content: '   ' } }, cat);
  assert.equal(r.ok, false); assert.match(r.because, /Content Writer a name/);
  r = teamseed.specs({ team: 'marketing', names: { ...NAMES, content: 'x' } }, cat);
  assert.equal(r.ok, false); assert.match(r.because, /Content Writer's name: use at least two characters/);
  // Same name as create compares names: case and a space vs a hyphen do not make two names.
  r = teamseed.specs({ team: 'marketing', names: { ...NAMES, social: 'maya-OKAFOR' } }, cat);
  assert.equal(r.ok, false); assert.match(r.because, /Chief Marketing Officer and the Social Media Manager have the same name/);
  assert.equal(cat.calls.length, 0, 'nothing is built when a name is refused');
});

test('specs with checkTaken refuses a name already taken on this computer, naming the seat; without it, it does not', () => {
  const takenNames = new Set(['leo']);
  const deps = { taken: (slug) => takenNames.has(slug) };
  const cat = fixture();
  const r = teamseed.specs({ team: 'marketing', names: { lead: 'Maya', content: 'Leo', social: 'Ana' }, checkTaken: true }, cat, deps);
  assert.equal(r.ok, false);
  assert.equal(r.because, 'there is already an agent called Leo on this computer; give the Content Writer another name. If you were making this team a moment ago, those agents are already on your board');
  assert.equal(cat.calls.length, 0, 'nothing is built when a name is taken');
  const retry = teamseed.specs({ team: 'marketing', names: { lead: 'Maya', content: 'Leo', social: 'Ana' } }, cat, deps);
  assert.equal(retry.ok, true, 'a retry re-reads specs without the check, since this team took some of the names itself');
});

test('review 24: a name that belongs to a REMOVED agent is said as that, never as an agent on the board', () => {
  const names = { lead: 'Maya', content: 'Leo', social: 'Ana' };
  // A removed agent keeps its folder, so both checks say yes for it.
  const deps = { taken: (slug) => slug === 'maya', removed: (slug) => slug === 'maya' };
  const cat = fixture();
  const r = teamseed.specs({ team: 'marketing', names, checkTaken: true }, cat, deps);
  assert.equal(r.ok, false);
  assert.match(r.because, /^Maya is on your removed list\./);
  assert.match(r.because, /give the Chief Marketing Officer another name$/);
  assert.doesNotMatch(r.because, /already on your board|already an agent/);
  assert.equal(cat.calls.length, 0, 'nothing is built');
  // Control: the same name, taken by a live agent, gets the other sentence.
  const live = teamseed.specs({ team: 'marketing', names, checkTaken: true }, fixture(), { taken: (slug) => slug === 'maya', removed: () => false });
  assert.match(live.because, /^there is already an agent called Maya/);
  // And without the check (a retry), a removed name is not this function's to refuse.
  assert.equal(teamseed.specs({ team: 'marketing', names }, fixture(), deps).ok, true);
});

test('specs refuses an unknown team and a team with no single lead', () => {
  assert.match(teamseed.specs({ team: 'nope', names: {} }, fixture()).because, /no prebuilt team called "nope"/);
  assert.match(teamseed.specs({ team: 'nolead', names: { a: 'Ann' } }, fixture()).because, /no single lead/);
});

test('the injected catalogue is what catalogue() returns, and null restores the lazy load', () => {
  const cat = fixture();
  teamseed.setCatalogue(cat);
  try { assert.equal(teamseed.catalogue(), cat); } finally { teamseed.setCatalogue(null); }
  // The other half of the title (round 1): null really restores the lazy load, whether or not the seed is installed.
  assert.notEqual(teamseed.catalogue(), cat, 'setCatalogue(null) left the injected catalogue in place');
});

test('specs refuses with the catalogue\'s own reason (memberProblem) before making anything, and never sends a member with no brief', () => {
  const cat = fixture();
  cat.memberProblem = (teamKey, slot) => (slot === 'social' ? 'the Social Media Manager needs the role "social", which this version does not have' : null);
  const r = teamseed.specs({ team: 'marketing', names: { lead: 'Maya Okafor', content: 'Leo', social: 'Ana' } }, cat);
  assert.equal(r.ok, false);
  assert.match(r.because, /needs the role "social"/);
  const nullBrief = fixture();
  nullBrief.memberInstructions = () => null;
  const r2 = teamseed.specs({ team: 'marketing', names: { lead: 'Maya Okafor', content: 'Leo', social: 'Ana' } }, nullBrief);
  assert.equal(r2.ok, false, 'a member with no brief is not handed to create');
  assert.match(r2.because, /instructions could not be made/);
});

test('specs against the REAL seeded catalogue: every prebuilt team makes one spec per member, each with a brief', () => {
  teamseed.setCatalogue(null);
  const cat = teamseed.catalogue();
  assert.ok(cat, 'the seed is installed on this build (#4555)');
  const all = cat.teams();
  assert.ok(all.length >= 1);
  for (const t of all) {
    const names = {};
    for (const m of t.members) names[m.slot] = m.name;
    const r = teamseed.specs({ team: t.key, names }, cat, { taken: () => false });
    assert.equal(r.ok, true, t.key + ': ' + r.because);
    assert.equal(r.specs.length, t.members.length, t.key);
    for (const s of r.specs) assert.ok(typeof s.spec.teamInstructions === 'string' && s.spec.teamInstructions.length > 0, t.key + '/' + s.slot);
  }
});

test('specs with checkTaken names EVERY taken seat in one answer (making the same team twice takes them all)', () => {
  const r = teamseed.specs({ team: 'marketing', names: { lead: 'Maya', content: 'Leo', social: 'Ana' }, checkTaken: true },
    fixture(), { taken: () => true });
  assert.equal(r.ok, false);
  for (const who of ['Maya', 'Leo', 'Ana']) assert.match(r.because, new RegExp(who), r.because);
});

test('detail refuses a team with no single lead, as specs does, so the confirm screen never shows one', () => {
  const r = teamseed.detail('nolead', fixture());
  assert.equal(r.ok, false);
  assert.match(r.because, /no single lead/);
});

test('each spec carries the session name its agent will have (the page adopts a member whose create landed before the connection dropped)', () => {
  const r = teamseed.specs({ team: 'marketing', names: { lead: 'Maya Okafor', content: 'Leo', social: 'Ana' } }, fixture());
  assert.deepEqual(r.specs.map((s) => s.session), ['maya-okafor', 'leo', 'ana']);
});

test('the removed-list words here are the words create.js says for the same name', () => {
  // create.js keeps its sentence as a literal at the refusal (another test reads it there), so teamseed
  // carries a copy. This is what keeps the two from drifting.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'create.js'), 'utf8');
  assert.ok(src.includes('${shown}' + teamseed.REMOVED_WORDS + 'pick a different name.'),
    'create.js no longer says "<name>' + teamseed.REMOVED_WORDS + 'pick a different name."');
});

/* #4719: the team step's one provider and account choice rides every member's spec, the way the
   single-agent form sends it: provider only when it is not the default, account only when chosen. */
test('#4719 a provider and account chosen for the team are on every member\'s spec', () => {
  const r = teamseed.specs({ team: 'marketing', names: NAMES, provider: ' OpenAI ', account: ' /acct/openai-2 ' }, fixture());
  assert.equal(r.ok, true);
  assert.ok(r.specs.length > 1, 'premise: the team has more than one member');
  for (const s of r.specs) {
    assert.equal(s.spec.provider, 'openai', s.slot);
    assert.equal(s.spec.account, '/acct/openai-2', s.slot);
  }
});

test('#4719 nothing chosen (or Anthropic, the default) sends no provider, like the single-agent form', () => {
  for (const req of [{}, { provider: 'anthropic' }, { provider: '', account: '  ' }]) {
    const r = teamseed.specs({ team: 'marketing', names: NAMES, ...req }, fixture());
    assert.equal(r.ok, true);
    for (const s of r.specs) {
      assert.equal('provider' in s.spec, false, JSON.stringify(req));
      assert.equal('account' in s.spec, false, JSON.stringify(req));
    }
  }
  // CONTROL: Anthropic with an account chosen carries the account alone.
  const a = teamseed.specs({ team: 'marketing', names: NAMES, provider: 'anthropic', account: '/acct/claude-2' }, fixture());
  assert.deepEqual(a.specs.map((s) => [s.spec.provider, s.spec.account]), a.specs.map(() => [undefined, '/acct/claude-2']));
});

test('#4719 a provider that is not a plain name, or not text at all, is refused before anything is made', () => {
  for (const provider of ['openai; rm -rf /', 5, { a: 1 }, ['openai']]) {
    const r = teamseed.specs({ team: 'marketing', names: NAMES, provider }, fixture());
    assert.equal(r.ok, false, JSON.stringify(provider));
    assert.match(r.because, /not one Kosmos knows/);
  }
  // CONTROL: no provider at all (undefined or null) is the default, not a refusal.
  for (const provider of [undefined, null]) assert.equal(teamseed.specs({ team: 'marketing', names: NAMES, provider }, fixture()).ok, true);
});

/* #4935 (Josh: "default all of them to a single model"): the team's one model rides every member's spec,
   only when chosen, the same way the provider and account do. */
test('#4935 a model chosen for the team is on every member\'s spec, and absent when none is chosen', () => {
  const r = teamseed.specs({ team: 'marketing', names: NAMES, provider: 'anthropic', model: ' opus ' }, fixture());
  assert.equal(r.ok, true);
  assert.ok(r.specs.length > 1, 'premise: the team has more than one member');
  for (const s of r.specs) assert.equal(s.spec.model, 'opus', s.slot);
  // CONTROL: nothing chosen (absent, null or blank) sends no model, so create uses its own default.
  for (const req of [{}, { model: null }, { model: '   ' }]) {
    const n = teamseed.specs({ team: 'marketing', names: NAMES, ...req }, fixture());
    assert.equal(n.ok, true, JSON.stringify(req));
    for (const s of n.specs) assert.equal('model' in s.spec, false, JSON.stringify(req));
  }
});

test('#4935 a model that is not text is refused before anything is made', () => {
  for (const model of [5, { a: 1 }, ['opus'], true]) {
    const r = teamseed.specs({ team: 'marketing', names: NAMES, model }, fixture());
    assert.equal(r.ok, false, JSON.stringify(model));
    assert.match(r.because, /not one Kosmos knows/);
  }
});

test('#5021 list: a team carries its catalogue group when it has one, and no group key when it has none', () => {
  const f = fixture();
  const withGroup = f.teams().map((t) => (t.key === 'marketing' ? { ...t, group: '  Marketing and sales ' } : t));
  const r = teamseed.list({ ...f, teams: () => withGroup });
  const byKey = Object.fromEntries(r.teams.map((t) => [t.key, t]));
  assert.equal(byKey.marketing.group, 'Marketing and sales', 'the group is passed through, trimmed');
  assert.equal('group' in byKey.home, false, 'a team with no group sends none (the page falls back to its kind)');
  for (const bad of ['   ', '', 5, null]) {
    const odd = f.teams().map((t) => (t.key === 'marketing' ? { ...t, group: bad } : t));
    const got = teamseed.list({ ...f, teams: () => odd }).teams.find((t) => t.key === 'marketing');
    assert.equal('group' in got, false, 'a group of ' + JSON.stringify(bad) + ' was passed on');
  }
});

/* #10403: the marketplace. list() adds a tile's look (from the heading) and a workflow summary; detail() adds the setup
   questions. Each is kept only when well formed, and dropped otherwise, never a reason to refuse. */
const WF = () => ({ promise: 'A month of posts planned and drafted.', featured: true,
  setup: [{ key: 'ledger', ask: 'Which system do you use?', help: 'Pick the closest.', choices: ['Xero', 'Other'] }, { key: 'size', ask: 'How many staff?' }] });
const withMarket = (f, edit) => {
  const ts = f.teams().map((t) => (t.key === 'marketing' ? { ...t, group: 'Marketing and sales', workflow: WF() } : t));
  const c = { ...f, teams: () => ts, team: (k) => ts.find((t) => t.key === k) || null, groupLooks: () => ({ 'Marketing and sales': { icon: 'megaphone', colour: 'orange' } }) };
  if (edit) edit(ts, c);
  return c;
};

test('#10403 list: a team with a well formed workflow and a heading with a look carries both; others carry neither', () => {
  const r = teamseed.list(withMarket(fixture()));
  const by = Object.fromEntries(r.teams.map((t) => [t.key, t]));
  assert.deepEqual(by.marketing.look, { icon: 'megaphone', colour: 'orange' });
  assert.deepEqual(by.marketing.workflow, { promise: 'A month of posts planned and drafted.', featured: true, questions: 2 });
  assert.equal(by.marketing.plus, true, 'kosmos#10414: the tile mark');
  assert.equal('look' in by.home, false);
  assert.equal('workflow' in by.home, false);
  // A catalogue object with no groupLooks (every board's catalogue before 10403) lists as before.
  const plain = teamseed.list(fixture());
  assert.equal(plain.ok, true);
  assert.ok(plain.teams.every((t) => !('look' in t) && !('workflow' in t)));
});

test('#10403 detail: the setup questions come through with only their known fields; a team without one gets null', () => {
  const c = withMarket(fixture(), (ts) => { ts[0].workflow.setup[1].run = 'x'; });
  const d = teamseed.detail('marketing', c);
  assert.equal(d.ok, true);
  assert.deepEqual(d.team.workflow, { promise: 'A month of posts planned and drafted.', featured: true,
    // kosmos#10405: asked and optional are always given (now and false when the catalogue leaves them out).
    setup: [{ key: 'ledger', ask: 'Which system do you use?', help: 'Pick the closest.', choices: ['Xero', 'Other'], asked: 'now', optional: false },
      { key: 'size', ask: 'How many staff?', asked: 'now', optional: false }] });
  assert.equal(teamseed.detail('home', c).team.workflow, null);
});

test('#10403: each malformed workflow or look is dropped alone, never refused (CONTROL: the well formed pair passes)', () => {
  const f = fixture();
  const ok = teamseed.list(withMarket(f)).teams.find((t) => t.key === 'marketing');
  assert.ok(ok.look && ok.workflow, 'CONTROL');
  const wfCases = [
    (w) => { w.promise = '  '; }, (w) => { delete w.promise; }, (w) => { w.setup = []; },
    (w) => { w.setup = Array.from({ length: 61 }, (_, i) => ({ key: 'k' + i, ask: 'A?' })); },
    // kosmos#10405: the three question fields, each malformed.
    (w) => { w.setup[0].asked = 'soon'; }, (w) => { w.setup[0].optional = 'yes'; }, (w) => { w.setup[0].default = 'Sage'; }, (w) => { w.setup[1].default = ' '; },
    (w) => { w.setup[0].key = 'Bad Key'; }, (w) => { w.setup[1].key = 'ledger'; }, (w) => { w.setup[0].ask = 5; },
    (w) => { w.setup[0].help = ''; }, (w) => { w.setup[0].choices = ['only']; }, (w) => { w.setup[0].choices = ['a', 7]; },
    (w) => { w.setup[0] = null; }, (w) => { w.setup[0].help = 7; },
    (w) => { w.setup[0].choices = Array.from({ length: 13 }, (_, i) => 'c' + i); },
    (w) => { w.promise = 'p'.repeat(201); }, (w) => { w.setup[0].ask = 'a'.repeat(201); },
    (w) => { w.setup[0].choices = ['Xero', 'xero']; },
    (w) => { w.promise = 'two\nlines'; }, (w) => { w.setup[0].ask = ' padded'; }, (w) => { w.setup[0].help = 'two  spaces'; },
  ];
  for (const edit of wfCases) {
    const c = withMarket(f, (ts) => edit(ts[0].workflow));
    const t = teamseed.list(c).teams.find((x) => x.key === 'marketing');
    assert.equal('workflow' in t, false, String(edit));
    assert.deepEqual(t.look, { icon: 'megaphone', colour: 'orange' }, 'the look went with the workflow: ' + String(edit));
    assert.equal(teamseed.detail('marketing', c).team.workflow, null, String(edit));
  }
  for (const looks of [{ 'Marketing and sales': { icon: 'https://x', colour: 'orange' } }, { 'Marketing and sales': { icon: 'megaphone' } },
    { 'Marketing and sales': 'megaphone' }, { 'Marketing and sales': { icon: 'megaphone', colour: '#ff0000' } }, null, [], { __proto__: { 'Marketing and sales': { icon: 'megaphone', colour: 'orange' } } }]) {
    const c = withMarket(f, (ts, cat) => { cat.groupLooks = () => looks; });
    const r = teamseed.list(c);
    assert.equal(r.ok, true);
    const t = r.teams.find((x) => x.key === 'marketing');
    assert.equal('look' in t, false, JSON.stringify(looks));
    assert.ok(t.workflow, 'the workflow went with the look: ' + JSON.stringify(looks));
  }
  // A workflow that is a list is not one; a featured that is not true reads as false, never refused.
  const arr = withMarket(f, (ts) => { ts[0].workflow = [WF()]; });
  assert.equal('workflow' in teamseed.list(arr).teams.find((x) => x.key === 'marketing'), false);
  for (const featured of ['yes', 1, null]) {
    const odd = withMarket(f, (ts) => { ts[0].workflow.featured = featured; });
    assert.equal(teamseed.list(odd).teams.find((x) => x.key === 'marketing').workflow.featured, false, JSON.stringify(featured));
  }
});

/* kosmos#10405: guided setup. The answers are checked against the team's own questions, reach the LEAD's brief only,
   and come back as the text of the team's own answers file (setup-answers-<team>.md). With no answers sent, specs are exactly as before. */
const GUIDED = () => ({ promise: 'Your bills paid on time.', setup: [
  { key: 'ledger', ask: 'Which system do you use?', choices: ['Xero', 'Other'], default: 'Xero' },
  { key: 'size', ask: 'How many staff?', optional: true },
  { key: 'approvers', ask: 'Who approves bills over the limit?', help: 'With no answer, the team holds them for you.', asked: 'later' },
  { key: 'terms', ask: 'Which payment terms do you use?', asked: 'later', optional: true },
] });
const guided = (f) => withMarket(f, (ts) => { ts[0].workflow = GUIDED(); });

test('#10405 detail: asked, optional and default come through; 60 questions are kept, 61 dropped', () => {
  const d = teamseed.detail('marketing', guided(fixture()));
  assert.deepEqual(d.team.workflow.setup.map((q) => [q.key, q.asked, q.optional, q.default]),
    [['ledger', 'now', false, 'Xero'], ['size', 'now', true, undefined], ['approvers', 'later', false, undefined], ['terms', 'later', true, undefined]]);
  const many = (n) => withMarket(fixture(), (ts) => { ts[0].workflow.setup = Array.from({ length: n }, (_, i) => ({ key: 'k' + i, ask: 'A?', asked: 'later' })); });
  assert.equal(teamseed.detail('marketing', many(60)).team.workflow.setup.length, 60, 'CONTROL: 60 kept');
  assert.equal(teamseed.detail('marketing', many(61)).team.workflow, null);
});

test('#10405 specs: answers reach the lead brief only, and the file text; no answers sent means specs exactly as before (CONTROL)', () => {
  const plain = teamseed.specs({ team: 'marketing', names: NAMES }, guided(fixture()));
  const before = teamseed.specs({ team: 'marketing', names: NAMES }, fixture());
  assert.deepEqual(plain, before, 'CONTROL: a workflow team with no answers sent is made as today');
  assert.equal('setup' in plain, false);
  const r = teamseed.specs({ team: 'marketing', names: NAMES, project: 'bills', setup: { ledger: 'Xero', size: ' 12 ', approvers: 'Dana' } }, guided(fixture()));
  assert.equal(r.ok, true, r.because);
  const lead = r.specs[0].spec.teamInstructions;
  assert.ok(lead.startsWith(before.specs[0].spec.teamInstructions.replace(/\n*$/, '')), 'the lead keeps its brief, with the section after it');
  assert.match(lead, /[^\n]\n\n## Your setup\n/, 'one blank line before the section');
  assert.match(lead, /- ledger \(Which system do you use\?\): Xero\n- size \(How many staff\?\): 12\n- approvers \(Who approves bills over the limit\?\): Dana\n/);
  assert.match(lead, /Still to ask[\s\S]*\n- terms: Which payment terms do you use\?\n/, 'a later question with no notes has none');
  assert.doesNotMatch(lead, /- approvers: /, 'an answered later question is not asked again');
  assert.match(lead, /A copy is kept in setup-answers-marketing\.md in your project folder/);
  assert.match(lead, /If that file is missing, or it disagrees with these lines, ask the person which is right/);
  assert.match(lead, /Never ask for a password/);
  for (const i of [1, 2]) assert.equal(r.specs[i].spec.teamInstructions, before.specs[i].spec.teamInstructions, 'a report gets nothing');
  // With no project the file has nowhere to go: the brief says these lines are the only copy, and never names the file.
  const loose = teamseed.specs({ team: 'marketing', names: NAMES, setup: { ledger: 'Xero', approvers: 'Dana' } }, guided(fixture()));
  assert.equal(loose.ok, true);
  assert.match(loose.specs[0].spec.teamInstructions, /no project, so these lines are the only copy/);
  assert.doesNotMatch(loose.specs[0].spec.teamInstructions, /setup-answers/);
  assert.doesNotMatch(lead, /only copy/);
  assert.equal(r.setup.file, 'setup-answers-marketing.md', 'one file per team, so two workflow teams on a project keep their own');
  assert.equal(teamseed.setupFileFor('home'), 'setup-answers-home.md');
  assert.equal(r.setup.text, '# Setup answers for Marketing Team\n\nYour answers when the team was made. Change any line here and tell the team\'s lead; the lead reads this file.\n\n'
    + '- ledger: Xero\n- size: 12\n- approvers: Dana\n\n## Still to answer\n\nThe lead asks these once the team is working. Add the answer after the colon.\n\n- terms: \n');
});

test('#10405 specs: each bad answer set is refused with words, and nothing is made (CONTROL: the minimum passes)', () => {
  const ok = teamseed.specs({ team: 'marketing', names: NAMES, setup: { ledger: 'Other' } }, guided(fixture()));
  assert.equal(ok.ok, true, 'CONTROL: only the required now question answered');
  const cases = [
    [{}, /answer "Which system do you use\?"/],
    [{ ledger: '  ' }, /answer "Which system do you use\?"/],
    [{ ledger: 'Sage' }, /must be one of its choices/],
    [{ ledger: 'xero' }, /must be one of its choices/],
    [{ ledger: 'Xero', size: 'a\nb' }, /must be one line/],
    [{ ledger: 'Xero', size: 'a\tb' }, /must be one line/],
    [{ ledger: 'Xero', size: 'a\u2028b' }, /must be one line/],
    [{ ledger: 'Xero', size: 'a\u2029b' }, /must be one line/],
    [{ ledger: 'Xero', size: 'a\u0085b' }, /must be one line/],
    [{ ledger: 'Xero', size: 'x'.repeat(501) }, /longer than 500/],
    [{ ledger: 'Xero', size: 12 }, /is not text/],
    [{ ledger: 'Xero', colour: 'red' }, new RegExp(teamseed.CHANGED.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))],
    ['Xero', /could not read the setup answers/],
    [['Xero'], /could not read the setup answers/],
  ];
  for (const [setup, want] of cases) {
    const r = teamseed.specs({ team: 'marketing', names: NAMES, setup }, guided(fixture()));
    assert.equal(r.ok, false, JSON.stringify(setup));
    assert.match(r.because, want, JSON.stringify(setup));
    assert.equal('specs' in r, false);
  }
  // A later question with choices, answered early, takes only one of them too (the board is the real guard).
  const choosy = (f) => withMarket(f, (ts) => { ts[0].workflow = GUIDED(); ts[0].workflow.setup[3].choices = ['Net 30', 'Net 60']; });
  assert.match(teamseed.specs({ team: 'marketing', names: NAMES, setup: { ledger: 'Xero', terms: 'Net 90' } }, choosy(fixture())).because, /must be one of its choices/);
  assert.equal(teamseed.specs({ team: 'marketing', names: NAMES, setup: { ledger: 'Xero', terms: 'Net 30' } }, choosy(fixture())).ok, true, 'CONTROL: one of them passes');
  // A later question left blank reaches the lead with its help, its choices and its default, so the lead can ask it.
  const noted = withMarket(fixture(), (ts) => { ts[0].workflow = GUIDED(); Object.assign(ts[0].workflow.setup[3], { choices: ['Net 30', 'Net 60'], default: 'Net 30' }); });
  const nb = teamseed.specs({ team: 'marketing', names: NAMES, project: 'bills', setup: { ledger: 'Xero' } }, noted).specs[0].spec.teamInstructions;
  assert.match(nb, /\n- approvers: Who approves bills over the limit\? \(With no answer, the team holds them for you\.\)\n/);
  assert.match(nb, /\n- terms: Which payment terms do you use\? \(one of: Net 30, Net 60; with no answer: Net 30\)\n/);
  // An optional now-question left blank is still the lead's to ask, as a later one is.
  const skipped = teamseed.specs({ team: 'marketing', names: NAMES, project: 'bills', setup: { ledger: 'Xero' } }, guided(fixture()));
  assert.match(skipped.specs[0].spec.teamInstructions, /Still to ask[\s\S]*\n- size: How many staff\?\n/);
  assert.match(skipped.setup.text, /## Still to answer[\s\S]*\n- size: \n/);
  assert.doesNotMatch(teamseed.specs({ team: 'marketing', names: NAMES, project: 'bills', setup: { ledger: 'Xero', size: '3' } }, guided(fixture())).specs[0].spec.teamInstructions, /- size: How many/, 'CONTROL: answered, it is not asked again');
  // An earlier answers file already in the project is kept, and the brief says so rather than calling it a copy.
  const there = teamseed.specs({ team: 'marketing', names: NAMES, project: 'bills', setup: { ledger: 'Xero' }, setupFileText: '- ledger: Other\n' }, guided(fixture())).specs[0].spec.teamInstructions;
  assert.match(there, /setup-answers-marketing\.md was already in your project folder[\s\S]*these lines are the newer answers\. Tell the person, and ask which to keep\./);
  assert.doesNotMatch(there, /A copy is kept in/);
  const own = teamseed.specs({ team: 'marketing', names: NAMES, project: 'bills', setup: { ledger: 'Xero' } }, guided(fixture()));
  const retry = teamseed.specs({ team: 'marketing', names: NAMES, project: 'bills', setup: { ledger: 'Xero' }, setupFileText: own.setup.text }, guided(fixture()));
  assert.deepEqual(retry, own, 'a retry finding its own file is made exactly as the first call');
  // An answer never carries a comment marker: the brief is rewritten by them.
  for (const bad of ['a <!-- b', 'a --> b']) assert.match(teamseed.specs({ team: 'marketing', names: NAMES, setup: { ledger: 'Xero', size: bad } }, guided(fixture())).because, /cannot hold/);
  assert.equal(teamseed.specs({ team: 'marketing', names: NAMES, setup: { ledger: 'Xero', size: 'a -- b <!- c' } }, guided(fixture())).ok, true, 'CONTROL: near misses pass');
  // A choice or default not in the form the page sends back (padded, two spaces) could never be picked: dropped.
  for (const bad of [{ choices: [' Xero', 'Other'] }, { choices: ['Xero  One', 'Other'] }, { choices: ['Xero', 'Other'], default: 'Xero ' },
    // Only normalLine refuses these (line passes a lone tab, carriage return or no-break space): the cases that
    // keep this test from passing if normalLine were reduced to line.
    { choices: ['Xero\tOne', 'Other'] }, { choices: ['Xero\u00a0One', 'Other'] }, { choices: ['Xero', 'Other\rTwo'] }]) {
    const f = withMarket(fixture(), (ts) => { ts[0].workflow = GUIDED(); Object.assign(ts[0].workflow.setup[0], bad); });
    assert.equal(teamseed.detail('marketing', f).team.workflow, null, JSON.stringify(bad));
  }
  assert.notEqual(teamseed.detail('marketing', guided(fixture())).team.workflow, null, 'CONTROL: the normal form is kept');
  // Answers sent for a team that asks nothing mean the page read another version of it.
  assert.equal(teamseed.specs({ team: 'marketing', names: NAMES, setup: {} }, fixture()).because, teamseed.CHANGED);
  // A null setup is the same as none (a page that sends the field empty).
  assert.deepEqual(teamseed.specs({ team: 'marketing', names: NAMES, setup: null }, guided(fixture())), teamseed.specs({ team: 'marketing', names: NAMES }, guided(fixture())));
});

test('kosmos#11093 detail: focus lines ride along, strings only, and an order that names every member once is kept', () => {
  const f = fixture();
  const mk = f.team('marketing');
  mk.members[0].focus = ['Drafts each post', 7, null, 'Never posts'];
  assert.deepEqual(teamseed.detail('marketing', f).members.find((m) => m.slot === 'content').focus, ['Drafts each post', 'Never posts']);
  assert.deepEqual(teamseed.detail('home', f).members.map((m) => m.focus), [[], []], 'a member with no focus has an empty list');
  assert.equal(teamseed.detail('marketing', f).team.flowOrder, null, 'no order in the catalogue: none');
  mk.flowOrder = ['lead', 'content', 'social'];
  assert.deepEqual(teamseed.detail('marketing', f).team.flowOrder, ['lead', 'content', 'social']);
  assert.notEqual(teamseed.detail('marketing', f).team.flowOrder, mk.flowOrder, 'a copy, never the catalogue\'s own array');
  // Anything but every member exactly once is dropped, so the page falls back to its own rule.
  for (const bad of [['lead', 'content'], ['lead', 'content', 'content'], ['lead', 'content', 'ghost'], ['lead', 'content', 'social', 'ghost'], 'lead,content,social', { 0: 'lead' }]) {
    mk.flowOrder = bad;
    assert.equal(teamseed.detail('marketing', f).team.flowOrder, null, JSON.stringify(bad));
  }
});

test('kosmos#11093 detail: person steps are kept only when every one is well formed, and copied', () => {
  const f = fixture();
  const mk = f.team('marketing');
  assert.equal(teamseed.detail('marketing', f).team.personSteps, null, 'none in the catalogue: none');
  mk.personSteps = [{ from: 'content', does: 'publish', what: ' each post ' }, { from: 'lead', does: 'approve', what: 'the plan', named: true }];
  const got = teamseed.detail('marketing', f).team.personSteps;
  assert.deepEqual(got, [{ from: 'content', does: 'publish', what: 'each post', named: false }, { from: 'lead', does: 'approve', what: 'the plan', named: true }]);
  assert.notEqual(got[0], mk.personSteps[0], 'a copy, never the catalogue\'s own entry');
  for (const v of ['approve', 'post', 'send', 'sign', 'decide', 'pay', 'file', 'publish', 'book']) {
    mk.personSteps = [{ from: 'lead', does: v, what: 'x' }];
    assert.equal(teamseed.detail('marketing', f).team.personSteps[0].does, v, v);
  }
  // One bad entry drops the whole list, so the page never draws half of what the catalogue meant.
  const good = { from: 'lead', does: 'approve', what: 'the plan' };
  for (const bad of [{ ...good, from: 'ghost' }, { ...good, does: 'launch' }, { ...good, what: '' }, { ...good, what: '   ' }, { ...good, what: 'x'.repeat(61) },
    { ...good, named: 'yes' }, { ...good, extra: 1 }, null, 'lead', [good]]) {
    mk.personSteps = [good, bad];
    assert.equal(teamseed.detail('marketing', f).team.personSteps, null, JSON.stringify(bad));
  }
  for (const bad of [[], 'lead', { 0: good }]) {
    mk.personSteps = bad;
    assert.equal(teamseed.detail('marketing', f).team.personSteps, null, JSON.stringify(bad));
  }
});
