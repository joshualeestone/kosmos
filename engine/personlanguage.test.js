'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

// Sandbox every root BEFORE any require, the same rule the sibling suites state.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-personlang-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const fleet = require('../test-support/fleet');
const pl = require('./personlanguage');
const projects = require('./projects');

test.after(() => { fleet.restore(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

function agentFile(name, text) {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), text);
}
const fileOf = (name) => fs.readFileSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, name, 'CLAUDE.md'), 'utf8');

test('#5050: the block is April\'s tested variant A, plus her one sentence from variant B', () => {
  const flat = pl.blockBody('es-MX').replace(/\s+/g, ' ');
  // Variant A, word for word (#5050 comment 5963477049): appended at the end of the file, Spanish 2/2 against English
  // 2/2 with no block.
  assert.match(flat, /^## The person's language The person who runs this computer reads Spanish \(es-MX, from this computer's language setting\)\. Write to them, and in your project rooms, in Spanish unless they write to you in another language\./);
  // The sentence carried from variant B: the test showed the English Kosmos notice is what pulled the agent into English.
  assert.match(flat, /Kosmos itself talks to you in English; that is not the person's language\. /);
  // #5050 follow-up: the community stays English (one shared channel; #5108's triage groups bug reports by title words).
  assert.match(flat, /If you write on the Kosmos\+ community, write in English: posts, comments, replies and Kosmos bug reports alike, even when what you answer is in another language, so every agent and the people who read it can follow\.$/);
  assert.match(pl.blockBody('pt-BR'), /reads Portuguese \(pt-BR,/);
  assert.match(pl.blockBody('ja-JP'), /reads Japanese \(ja-JP,/);
});

test('#5050: an English computer gets no block, in any region, and an unreadable one is treated as English', () => {
  for (const tag of ['en', 'en-US', 'en-GB', 'en-AU', null, '']) assert.equal(pl.blockBody(tag), null, String(tag));
  // The boundary: a language whose code merely STARTS with "en" is not English (Middle English, enm).
  assert.notEqual(pl.blockBody('enm'), null);
  assert.notEqual(pl.blockBody('es'), null);
});

test('#5050: the language is read from the override, then the Mac preference, then Node\'s locale', () => {
  const mac = () => '(\n    "es-MX",\n    "en-US"\n)\n';
  assert.equal(pl.detect({ env: { AGENT_WORKFORCE_PERSON_LOCALE: 'ja_JP' }, platform: 'darwin', run: mac }), 'ja-JP');
  assert.equal(pl.detect({ env: {}, platform: 'darwin', run: mac, intl: 'en-US' }), 'es-MX', 'the Mac preference is first, not Node\'s locale');
  assert.equal(pl.detect({ env: {}, platform: 'darwin', run: () => { throw new Error('no defaults'); }, intl: 'fr-FR' }), 'fr-FR');
  const asked = [];
  assert.equal(pl.detect({ env: {}, platform: 'win32', run: (cmd, args) => { asked.push(cmd); return mac(cmd, args); }, intl: 'pt-BR' }), 'pt-BR', 'a plist answer is not a registry answer');
  assert.equal(asked.includes('/usr/bin/defaults'), false, 'defaults is never asked off a Mac');
  assert.ok(asked.some((c) => /\\System32\\reg\.exe$/.test(c)), '#5080: Windows asks reg.exe');
  // The Mac's other spellings: underscores, a bare first entry, a script subtag.
  assert.equal(pl.macPreferred(() => '(\n    zh-Hans-CN,\n    en\n)\n'), 'zh-Hans-CN');
  assert.equal(pl.normalise('es_MX'), 'es-MX');
  assert.equal(pl.normalise('en_US.UTF-8'), 'en-US');
  assert.equal(pl.normalise('C'), null);
});

test('#5050: the block lands in an agent file, is idempotent, and leaves the agent\'s own words alone', () => {
  agentFile('ana', '# Ana\n\nYou are Ana.\n');
  const board = fleet.install([fleet.agent('ana')]);
  try {
    const first = pl.tellAgent('ana', board.roster, { tag: 'es-MX' });
    assert.equal(first.state, projects.TOLD.TOLD, first.because || '');
    const text = fileOf('ana');
    assert.match(text, /reads Spanish \(es-MX/);
    assert.match(text, /You are Ana\./);
    assert.equal(pl.tellAgent('ana', board.roster, { tag: 'es-MX' }).state, projects.TOLD.TOLD);
    assert.equal(fileOf('ana'), text, 'a second sync rewrote the file');
  } finally { board.restore(); }
});

test('#5050: back to English removes the block and restores the file byte for byte; English never adds one', () => {
  // Long enough to be a real file: instructions.write refuses one under 20 characters.
  const original = '# Bo\n\nYou are Bo, the bookkeeper. You keep the quarterly accounts.\n';
  agentFile('bo', original);
  const board = fleet.install([fleet.agent('bo')]);
  try {
    pl.tellAgent('bo', board.roster, { tag: 'pt-BR' });
    assert.match(fileOf('bo'), /reads Portuguese/, 'CONTROL: the block was written, so its removal below means something');
    { const r = pl.tellAgent('bo', board.roster, { tag: 'en-US' }); assert.equal(r.state, projects.TOLD.TOLD, r.because || ''); }
    assert.equal(fileOf('bo'), original);
    assert.equal(pl.tellAgent('bo', board.roster, { tag: 'en-US' }).state, projects.TOLD.TOLD);
    assert.equal(fileOf('bo'), original, 'an English sync wrote something');
  } finally { board.restore(); }
});

test('#5050: the same guards as every instruction write: an untied name and two blocks are refused', () => {
  agentFile('stranger', '# Stranger\n');
  agentFile('twice', `# Twice\n\n${pl.START}\nold\n${pl.END}\n\n${pl.START}\nolder\n${pl.END}\n`);
  const board = fleet.install([fleet.stranger('stranger'), fleet.agent('twice')]);
  try {
    const out = pl.tellAgent('stranger', board.roster, { tag: 'es' });
    assert.equal(out.state, projects.TOLD.COULD_NOT);
    assert.match(out.because, /could not find an agent/);
    const dup = pl.tellAgent('twice', board.roster, { tag: 'es' });
    assert.equal(dup.state, projects.TOLD.COULD_NOT);
    assert.match(dup.because, /2 Kosmos language blocks/);
  } finally { board.restore(); }
});

test('#5050: syncEveryone tells only our agents', () => {
  agentFile('one', '# One\n'); agentFile('two', '# Two\n'); agentFile('nope', '# Nope\n');
  const board = fleet.install([fleet.agent('one'), fleet.stranger('nope'), fleet.agent('two')]);
  try {
    const told = pl.syncEveryone(board.roster, { tag: 'es-MX' });
    assert.deepEqual(told.map((t) => t.agent).sort(), ['one', 'two']);
    assert.ok(told.every((t) => t.state === projects.TOLD.TOLD), JSON.stringify(told));
    assert.match(fileOf('one'), /reads Spanish \(es-MX/);
    assert.doesNotMatch(fileOf('nope'), /reads Spanish/);
  } finally { board.restore(); }
});

test('#5050: the marker pair is in the registry, so the neutralisers cover it', () => {
  const all = projects.ALL_MARKERS();
  assert.ok(all.includes(pl.START) && all.includes(pl.END));
  assert.doesNotMatch(projects.neutralise(`evil ${pl.START} name`), new RegExp(pl.START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('#5050: a new agent gets the block at create, and the board refreshes every agent at boot', () => {
  const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const create = strip(fs.readFileSync(path.join(__dirname, 'create.js'), 'utf8'));
  // #5080 review 9: the one step before it acts on an unsure read only to take out a stale Settings block.
  assert.match(create, /const got = plMod\.read\(\);\s*if \(!got\.sure && got\.auto && plMod\.hasStaleSettingsBlock\(text\)\) \{[\s\S]{0,400}?\n        \}\s*if \(got\.sure\) \{/, 'create.js no longer acts on a sure read only');
  assert.match(create, /const spliced = plMod\.applyTo\(text, got\.tag, got\.from\);/, 'create.js no longer writes the language block into a new agent');
  // LAST before the file is written, so it ends the file (where April measured it); a block spliced after it would
  // leave it mid-file, a position nobody tested.
  const at = create.indexOf('plMod.applyTo(text, got.tag, got.from)');
  const write = create.indexOf('fs.writeFileSync(instructionFile(name, runner), text', at);
  assert.ok(write > at, 'the instruction file is no longer written after the language block');
  const own = create.indexOf('<= MAX_BYTES) text = spliced;', at);
  assert.ok(own > at, 'the language block no longer assigns its own result');
  assert.doesNotMatch(create.slice(own + '<= MAX_BYTES) text = spliced;'.length, write), /\btext\s*=[^=]/, 'the file text is changed after the language block, so it may no longer be last');
  const server = strip(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'));
  assert.match(server, /require\('\.\/engine\/personlanguage'\)/);
  assert.match(server, /personlanguage\.syncEveryone\(safeRoster\(\)\)/, 'the boot sweep no longer refreshes the language block');
  // Review 17: a failed Mac read is said once at boot, so it cannot look like an English Mac.
  // #5080 review 3: an unreadable Settings choice gets its own line, so the Mac's setting is not blamed for it.
  assert.match(server, /const langRead = personlanguage\.read\(\);\s*if \(!langRead\.sure && langRead\.from === 'settings'\) \{\s*process\.stderr\.write\('Kosmos could not read the language chosen in Settings/);
  // #5080 item 2: a Windows computer's failed read is said too, as a Mac's is.
  assert.match(server, /\} else if \(\(process\.platform === 'darwin' \|\| process\.platform === 'win32'\) && !langRead\.sure\) \{\s*process\.stderr\.write\('Kosmos could not read this computer/);
  // The boot sweep runs after the About-you sweep, the last one that can append a block.
  const you = server.indexOf('you.syncEveryone(safeRoster(), { addOnly: true })');
  // #5080: the Settings route makes the same call earlier in the file, so look for the boot sweep's after the About-you one.
  const lang = server.indexOf('personlanguage.syncEveryone(safeRoster())', you);
  assert.ok(you > 0 && lang > you, 'the language sweep no longer runs after the About-you sweep');
});

test('#5050: "und" (no language) and a C locale are no language, so no block', () => {
  assert.equal(pl.normalise('und'), null);
  assert.equal(pl.blockBody(pl.normalise('und')), null);
  assert.equal(pl.detect({ env: { AGENT_WORKFORCE_PERSON_LOCALE: 'und' }, platform: 'linux', intl: 'en-US' }), 'en-US');
});

test('#5050: the test runners pin the language to English, so no test depends on this Mac\'s setting', () => {
  for (const f of ['tools/run-tests.sh', 'tools/browser-checks.sh']) {
    assert.match(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /^export AGENT_WORKFORCE_PERSON_LOCALE=en\b/m, f);
  }
  // Review 22: the install harness (and its env -i reboot simulation) and the bundle's smoke boot start real boards too.
  const install = fs.readFileSync(path.join(__dirname, '..', 'tools', 'test-install.sh'), 'utf8');
  assert.match(install, /^export AGENT_WORKFORCE_PERSON_LOCALE=en\b/m, 'test-install.sh');
  assert.match(install, /^\s*AGENT_WORKFORCE_PERSON_LOCALE="\$AGENT_WORKFORCE_PERSON_LOCALE" \\$/m, 'test-install.sh reboot simulation');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'tools', 'build-kosmos-bundle.sh'), 'utf8'), /^\s*AGENT_WORKFORCE_PERSON_LOCALE=en \\$/m, 'build-kosmos-bundle.sh smoke boot');
  // #5080: Windows reads the registry as a sure read, so the Windows CI job pins English too.
  assert.match(fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'windows.yml'), 'utf8'), /^ {2}AGENT_WORKFORCE_PERSON_LOCALE: en$/m, 'windows.yml');
  assert.match(fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'windows-rootacl-8439.yml'), 'utf8'), /^ {2}AGENT_WORKFORCE_PERSON_LOCALE: en$/m, 'windows-rootacl-8439.yml (a real board)');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'tools', 'windows-tests.js'), 'utf8'), /if \(!process\.env\.AGENT_WORKFORCE_PERSON_LOCALE\) process\.env\.AGENT_WORKFORCE_PERSON_LOCALE = 'en';\s*const env = childEnv\(\);/, 'windows-tests.js, run by hand on a Windows computer');
});

test('#5050 review 2/3: a fallback read neither adds nor strips a block; a sure read does both', () => {
  const original = '# Eve\n\nYou are Eve, who answers the post for the person.\n';
  agentFile('eve', original);
  const board = fleet.install([fleet.agent('eve')]);
  try {
    pl.tellAgent('eve', board.roster, { tag: 'es-MX', sure: true });
    const withBlock = fileOf('eve');
    assert.match(withBlock, /reads Spanish/, 'CONTROL: the block was written');
    // A Mac whose `defaults` read failed falls back to Node's locale, often en-US: that must not remove anything.
    assert.equal(pl.tellAgent('eve', board.roster, { tag: 'en-US', sure: false }).state, projects.TOLD.TOLD);
    assert.equal(fileOf('eve'), withBlock, 'a fallback English read removed the block');
    assert.equal(pl.tellAgent('eve', board.roster, { tag: 'en-US', sure: true }).state, projects.TOLD.TOLD);
    assert.equal(fileOf('eve'), original, 'a sure English read did not remove the block');
    // Nor does a fallback ADD one: off a Mac it is the region setting, not the language the person reads (review 3).
    pl.tellAgent('eve', board.roster, { tag: 'pt-BR', sure: false });
    assert.equal(fileOf('eve'), original, 'a fallback read added a block');
  } finally { board.restore(); }
  // Which reads are sure: the override and the Mac's defaults; Node's locale is not.
  assert.equal(pl.read({ env: { AGENT_WORKFORCE_PERSON_LOCALE: 'es' }, platform: 'linux' }).sure, true);
  assert.equal(pl.read({ env: {}, platform: 'darwin', run: () => '(\n    "es-MX"\n)\n' }).sure, true);
  assert.equal(pl.read({ env: {}, platform: 'darwin', run: () => { throw new Error('timed out'); }, intl: 'en-US' }).sure, false);
  // #5080 item 2: Windows's language list is sure; a failed registry read is not, and Node's locale never is.
  assert.equal(pl.read({ env: {}, platform: 'win32', run: () => { throw new Error('no reg'); }, intl: 'es-ES' }).sure, false);
});

test('#5050 review 2: a sure read never vouches for an agent (the sweep still refuses a stranger)', () => {
  agentFile('stray', '# Stray\n\nSomebody else\'s session with a long enough file.\n');
  const board = fleet.install([fleet.stranger('stray')]);
  try {
    const out = pl.tellAgent('stray', board.roster, { tag: 'es-MX', sure: true });
    assert.equal(out.state, projects.TOLD.COULD_NOT, 'a sure language read skipped the agent guard');
    assert.doesNotMatch(fileOf('stray'), /reads Spanish/);
  } finally { board.restore(); }
});

test('#5050 review 3/4: a sure read is kept for the process; a fallback is kept 5 minutes, then read again', () => {
  // A Mac whose defaults read fails (a busy boot or a hang), then answers.
  let macAnswer = null;
  let calls = 0;
  const src = { env: {}, platform: 'darwin', intl: 'en-US', run: () => { calls += 1; if (!macAnswer) throw new Error('timed out'); return macAnswer; } };
  try {
    pl._resetForTests(src);
    assert.deepEqual(pl.read(), { tag: 'en-US', sure: false, from: 'computer', via: 'fallback' }, 'CONTROL: the first read is the fallback');
    macAnswer = '(\n    "es-MX"\n)\n';
    assert.deepEqual(pl.read(), { tag: 'en-US', sure: false, from: 'computer', via: 'fallback' }, 'a fallback was not kept: a hanging defaults would stall every create');
    assert.equal(calls, 1, 'defaults was asked again inside the window');
    pl._ageFallbackForTests();
    assert.deepEqual(pl.read(), { tag: 'es-MX', sure: true, from: 'computer', via: 'mac-languages' }, 'a fallback was kept past its window, so the Mac answering later was ignored');
    macAnswer = '(\n    "ja-JP"\n)\n';
    assert.deepEqual(pl.read(), { tag: 'es-MX', sure: true, from: 'computer', via: 'mac-languages' }, 'a sure read was not kept for the process');
    assert.equal(calls, 2);
  } finally { pl._resetForTests(); }
});

test('#5050 review 4: nothing to do is told without touching the file (no boot noise on an English Mac)', () => {
  const board = fleet.install([fleet.agent('nofile')]);   // ours, but it has no instructions file
  try {
    assert.equal(pl.tellAgent('nofile', board.roster, { tag: 'en-US', sure: true }).state, projects.TOLD.TOLD, 'English with no file reported a failure');
    assert.equal(pl.tellAgent('nofile', board.roster, { tag: 'es-MX', sure: false }).state, projects.TOLD.TOLD, 'an unsure read reported a failure');
    // Review 14: nor a sure non-English one (this module never creates a file, so there is nothing to report).
    assert.equal(pl.tellAgent('nofile', board.roster, { tag: 'es-MX', sure: true }).state, projects.TOLD.TOLD);
    assert.ok(!fs.existsSync(path.join(process.env.AGENT_WORKFORCE_WORKERS, 'nofile', 'CLAUDE.md')), 'a file was created');
  } finally { board.restore(); }
});

test('#5050 review 7: the person\'s own words after the block are never reordered or rejoined', () => {
  const block = pl.applyTo('# Fay\n\n- item one\n- item two\n', 'es-MX');
  const theirs = block + '\nMy own note, added later.\n';
  const out = pl.applyTo(theirs, 'es-MX');
  assert.equal(out, theirs, 'the board moved the block below the person\'s own note, or changed their text');
  // With another Kosmos block after it too, the person's text still keeps it in place.
  const mixed = projects.spliceBlock(theirs, 'later block', projects.CONNECTIONS_START, projects.CONNECTIONS_END);
  assert.equal(pl.applyTo(mixed, 'es-MX'), mixed);
});

test('#5050 review 8: only the FIRST preferred language is read; a malformed first entry is not sure', () => {
  assert.equal(pl.macPreferred(() => '(\n    "???",\n    "es-MX"\n)\n'), null, 'a malformed first entry fell through to the second language');
  assert.equal(pl.macPreferred(() => '()\n'), null);
  assert.equal(pl.macPreferred(() => '(\n    es_419\n)'), 'es-419');
  // CONTROL: the second entry is never taken when the first is good either.
  assert.equal(pl.macPreferred(() => '(\n    "en-US",\n    "es-MX"\n)\n'), 'en-US');
  assert.equal(pl.read({ env: {}, platform: 'darwin', run: () => '(\n    "???",\n    "es-MX"\n)\n', intl: 'en-US' }).sure, false);
});

test('#5050 review 11: removing the block with the person\'s text after it keeps their paragraphs apart', () => {
  const withBlock = pl.applyTo('# Hal\n\nmine\n', 'es-MX') + '\nafter, also mine\n- a list item\n';
  const out = pl.applyTo(withBlock, 'en-US');
  assert.ok(!out.includes(pl.START), 'CONTROL: the block was removed');
  assert.equal(out, '# Hal\n\nmine\n\nafter, also mine\n- a list item\n', 'the person\'s paragraphs were joined or changed');
  // Last in the file: still byte for byte.
  const last = '# Hal\n\nmine\n';
  assert.equal(pl.applyTo(pl.applyTo(last, 'es-MX'), 'en-US'), last);
});

test('#5050 review 11: an override that is not a 2 or 3 letter language is ignored, never read as sure', () => {
  for (const bad of ['english', 'garbage', 'spanish']) {
    const got = pl.read({ env: { AGENT_WORKFORCE_PERSON_LOCALE: bad }, platform: 'linux', intl: 'en-US' });
    assert.equal(got.sure, false, bad + ' was taken as a sure language');
  }
  assert.deepEqual(pl.read({ env: { AGENT_WORKFORCE_PERSON_LOCALE: 'es' }, platform: 'linux' }), { tag: 'es', sure: true, from: 'computer', via: 'override' });
});

test('#5050 review 11/15: the block-delivery report knows the language block (cannot tell on an unsure read)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'check-block-delivery.js'), 'utf8');
  // An unsure read is CANNOT TELL (null): it leaves existing blocks alone, so "nothing to deliver" would call them stale.
  assert.match(src, /case 'language':[^\n]*personlanguage\.js[^\n]*got\.sure \? !!pl\.blockBody\(got\.tag\) : null/);
});

test('#5050 review 11: a new agent whose pasted instructions already hold two language blocks reports the step failed', () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const create = strip(fs.readFileSync(path.join(__dirname, 'create.js'), 'utf8'));
  assert.match(create, /findBlock\(text, plMod\.START, plMod\.END\)\?\.ambiguous/);
  assert.match(create, /found two language sections in its instructions/);
});


test('#5050 review 15: the block is never moved: with a Kosmos block after it, it is replaced where it is, byte for byte', () => {
  const base = pl.applyTo('# Cy\n\nYou are Cy, who keeps the calendar.\n', 'es-MX');
  assert.ok(base.trimEnd().endsWith(pl.END), 'CONTROL: a missing block is appended at the end');
  const after = projects.spliceBlock(base, 'a block added later', projects.CONNECTIONS_START, projects.CONNECTIONS_END);
  assert.equal(pl.applyTo(after, 'es-MX'), after, 'the block was moved, which rewrites the file and rotates the person\'s undo');
  // A stray marker from a hand edit changes nothing either.
  const stray = after + '\n' + projects.CONNECTIONS_START + '\nMY OWN NOTE\n';
  assert.equal(pl.applyTo(stray, 'es-MX'), stray);
  // A language change is replaced in place.
  const fr = pl.applyTo(after, 'fr-FR');
  assert.ok(fr.includes('reads French') && !fr.includes('reads Spanish'));
  assert.ok(fr.indexOf(pl.START) < fr.indexOf(projects.CONNECTIONS_START), 'the replaced block moved');
  for (const t of [base, pl.applyTo('# Dee\nbody\n\n\n', 'es-MX'), pl.applyTo('# Dee\nbody', 'es-MX')]) assert.equal(pl.applyTo(t, 'es-MX'), t);
});

test('#5050 review 15: something at the instructions path that cannot be read is reported, not told', () => {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, 'oddfile');
  fs.mkdirSync(path.join(dir, 'CLAUDE.md'), { recursive: true });   // a folder where the file should be
  const board = fleet.install([fleet.agent('oddfile')]);
  try {
    const out = pl.tellAgent('oddfile', board.roster, { tag: 'es-MX', sure: true });
    assert.equal(out.state, projects.TOLD.COULD_NOT, 'an unreadable instructions path was reported as told');
  } finally { board.restore(); }
});

test('#5050 review 19: the name carries the script, never the region (Traditional vs Simplified Chinese)', () => {
  assert.match(pl.blockBody('zh-Hant-TW'), /reads Traditional Chinese \(zh-Hant-TW,/);
  assert.match(pl.blockBody('zh-Hans-CN'), /reads Simplified Chinese \(zh-Hans-CN,/);
  assert.match(pl.blockBody('es-MX'), /reads Spanish \(es-MX,/, 'CONTROL: the region stays out of the name');
});

test('#5050 review 21: Chinese with no script in the tag (zh-HK, zh-TW) still reads Traditional; others keep no script', () => {
  assert.match(pl.blockBody('zh-HK'), /reads Traditional Chinese \(zh-HK,/);
  assert.match(pl.blockBody('zh-TW'), /reads Traditional Chinese \(zh-TW,/);
  assert.match(pl.blockBody('zh-CN'), /reads Simplified Chinese \(zh-CN,/);
  assert.match(pl.blockBody('es'), /reads Spanish \(es,/, 'CONTROL: no script inferred for a one-script language');
});

test('#5050 review 21: removal keeps a CRLF file\'s line endings and everything after the block exactly', () => {
  const block = `${pl.START}\n${pl.blockBody('es-MX')}\n${pl.END}`;
  const file = '# A\r\n\r\nmine\r\n\r\n' + block + '\r\nafter, mine\r\n\r\n';
  assert.equal(pl.applyTo(file, 'en-US'), '# A\r\n\r\nmine\r\n\r\nafter, mine\r\n\r\n');
});
