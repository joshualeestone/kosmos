'use strict';

/**
 * The import direction of the portable agent file (#1652).
 *
 * ⚠️ THE ARMS THAT MATTER ARE THE REFUSALS, and each is paired with a control
 * that COULD have passed: a refusal is only evidence when the same code path
 * accepts a valid file. This surface takes input from outside the machine, so
 * "refuses a bad file whole" is the property, not "accepts a good one".
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-agentimport-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
fs.mkdirSync(process.env.AGENT_WORKFORCE_WORKERS, { recursive: true });

const test = require('node:test');
const assert = require('node:assert/strict');
const agentfile = require('./agentfile');
const store = require('./store');
const instructions = require('./instructions');
const status = require('./status');
const create = require('./create');

test.after(() => { fs.rmSync(SANDBOX, { recursive: true, force: true }); });

const deps = { identityFromText: status.identityFromText, nameUsable: create.nameUsable, nameProblem: create.nameProblem };
const BODY = '# You are Casey Jones\n\nYou answer one question, and you answer it well.\n';

/** A valid exported file to import, produced by the REAL export half. */
function exportedFile(name, body = BODY, profile = null) {
  const dir = path.join(process.env.AGENT_WORKFORCE_WORKERS, name);
  fs.mkdirSync(dir, { recursive: true });
  // #2250: a codex agent (profile provider 'openai') boots from AGENTS.md, and
  // that is the file instructions.fileFor now resolves for it (via
  // create.recordedRunner). Write the brief where a real codex agent's brief
  // lives, so the export half reads the file that actually exists.
  const brief = (profile && profile.provider === 'openai') ? 'AGENTS.md' : 'CLAUDE.md';
  fs.writeFileSync(path.join(dir, brief), body);
  if (profile) store.writeProfile(name, profile);
  const out = agentfile.exportAgent(name, { store, instructions });
  assert.equal(out.ok, true, 'PRECONDITION: export failed: ' + out.because);
  return out.text;
}

test('#1652 ROUND TRIP: a real exported file imports as the same agent', () => {
  const text = exportedFile('roundtrip', BODY, { provider: 'claude' });
  const out = agentfile.importAgent(text, deps);
  assert.equal(out.ok, true, out.because);
  assert.equal(out.name, 'roundtrip');
  assert.equal(out.displayName, 'Casey Jones', 'the display name comes from the body, the same call adoption uses');
  assert.equal(out.provider, 'claude', 'the provider hint travels');
  assert.ok(out.body.includes('You answer one question'), 'the instructions body is returned for the creator');
});

test('#1939 REFUSED WHOLE: a plain markdown file that is not an agent (no header, names nobody)', () => {
  // A no-header file used to fail with "it has no header" (#1939 dead end). It now
  // falls to the content-recognition path; when the text ALSO does not introduce an
  // agent it is still refused, but with a message that names the wrong KIND of file
  // and points at the two real options, instead of inviting a retry.
  const out = agentfile.importAgent('# Just a document\n\nNo frontmatter here.\n', deps);
  assert.equal(out.ok, false);
  assert.match(out.because, /does not introduce an agent/);
  assert.doesNotMatch(out.because, /has no header/, 'the old retry-inviting message must be gone (#1939)');
  // CONTROL: the same importAgent accepts a valid file, so the refusal means something.
  assert.equal(agentfile.importAgent(exportedFile('ctrl1'), deps).ok, true);
});

test('#1939 THE FIX: a raw CLAUDE.md with no header, whose text names an agent, is recognized', () => {
  /* Josh's dead end, 2026-09-03: he picked an existing agent's CLAUDE.md (no Kosmos
     export header) and it refused with "it has no header", so he retried the same
     wrong door. The content was always sufficient. Import now recognizes it and
     feeds the create form: the whole file is the instructions, the display name and
     a derived machine name come from the body. It does NOT create the agent -- the
     form does -- so this is a pre-fill, not a half-applied export. */
  const claudeMd = '# You are Lil Nacho, project manager.\n\nYou keep the team on track.\n';
  const out = agentfile.importAgent(claudeMd, deps);
  assert.equal(out.ok, true, 'a CLAUDE.md that names an agent must be recognized (#1939): ' + out.because);
  assert.equal(out.displayName, 'Lil Nacho', 'the display name comes from the body, the signal adoption trusts');
  assert.equal(out.name, 'lil-nacho', 'a usable machine name is suggested from the display name');
  assert.equal(out.provider, null, 'a raw instructions file states no provider');
  assert.equal(out.body, claudeMd, 'the whole file is the instructions (there is no frontmatter to strip)');
  assert.equal(out.recognizedFromContent, true, 'the caller is told this was instructions, not an export');
});

test('#1939 RED-CAPABLE CONTROL: the same file with a Kosmos export header still round-trips the strict path', () => {
  /* The recognized-instructions path must not cannibalise the export path: a real
     export of the same agent still imports as the exact machine name, proving the
     fix added a branch rather than loosening the strict one. */
  const text = exportedFile('lil-nacho', '# You are Lil Nacho, project manager.\n\nYou keep the team on track.\n');
  const out = agentfile.importAgent(text, deps);
  assert.equal(out.ok, true, out.because);
  assert.equal(out.name, 'lil-nacho', 'an export carries its exact machine name');
  assert.equal(out.recognizedFromContent, undefined, 'the export path does not set the instructions flag');
});

test('#4: a file that introduces an agent with an UNPARSEABLE name is recognized, to be named', () => {
  // Josh's 0.6.39 test: seed files whose intro the strict name-parser could not read
  // (a lowercase name, or a role-first intro) were rejected as "not a Kosmos agent".
  // Import now recognizes the intro and lets the person name the agent (offer-to-name),
  // rather than rejecting a real agent for a format nit. Claude AND OpenAI files that
  // introduce with "You are ..." are covered.
  for (const src of ['You are angel, a project manager.\n', 'You are a senior engineer named Krang.\n']) {
    const out = agentfile.importAgent(src, deps);
    assert.equal(out.ok, true, 'an introduced agent must be recognized even with an unparseable name: ' + JSON.stringify(src) + ' -> ' + out.because);
    assert.equal(out.recognizedFromContent, true, 'recognized as instructions, so the form can prompt for a name');
    assert.equal(out.displayName, '', 'no name was parseable, so the form asks (offer-to-name)');
  }
});

test('#4 CONTROL: a file that introduces NOBODY is still rejected (never accept arbitrary markdown)', () => {
  // The loosening is gated on an intro line, not "any markdown": a file with no
  // "You are ..." line and no header is genuinely not an agent and stays refused, so
  // the loosening cannot over-accept a random note.
  const out = agentfile.importAgent('# Project setup\n\nRun npm install, then npm test.\n', deps);
  assert.equal(out.ok, false, 'a non-agent markdown file must not be accepted as an agent');
});

test('#4 FAMILY-4: a file NAMED as a provider agent file is recognized even with no "You are" line', () => {
  // A CLAUDE.md / AGENTS.md / GEMINI.md is an agent file by its name -- Claude,
  // OpenAI/Codex and Gemini each read one of these -- so a person whose file has no
  // "You are ..." line (a role-first brief, a bare instructions dump) is recognized
  // by the filename and asked to name the agent, rather than rejected. The content
  // here deliberately does NOT introduce an agent, so ONLY the filename can rescue it.
  const noIntro = '# Notes\n\nKeep the site up. Check the logs each morning.\n';
  for (const filename of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', 'claude.md', 'AGENTS.MD']) {
    const out = agentfile.importAgent(noIntro, { ...deps, filename });
    assert.equal(out.ok, true, filename + ' should be recognized by name: ' + out.because);
    assert.equal(out.recognizedFromFilename, true, 'recognized by name, not content: ' + filename);
    assert.equal(out.recognizedFromContent, undefined, 'it was NOT recognized from content: ' + filename);
    assert.equal(out.displayName, '', 'no name is in the content, so the form asks (offer-to-name): ' + filename);
    assert.equal(out.name, '', 'no machine name either, for the form to require: ' + filename);
    assert.equal(out.body, noIntro, 'the whole file is the instructions: ' + filename);
  }
});

test('#4 FAMILY-4 CONTROL: the SAME no-intro content is still rejected without a recognized filename', () => {
  // The rescue is gated on the filename, so the exact content that CLAUDE.md accepts
  // above must stay rejected when the name is not a provider agent file -- and when
  // no filename is supplied at all (a paste). This is the arm that proves the
  // filename, not the content, is doing the work.
  const noIntro = '# Notes\n\nKeep the site up. Check the logs each morning.\n';
  assert.equal(agentfile.importAgent(noIntro, { ...deps, filename: 'notes.md' }).ok, false, 'a non-agent filename must not rescue non-agent content');
  assert.equal(agentfile.importAgent(noIntro, { ...deps, filename: 'README.md' }).ok, false, 'README.md is not a provider agent file');
  assert.equal(agentfile.importAgent(noIntro, deps).ok, false, 'no filename (a paste) leaves the content refused, unchanged');
});

test('#4 FAMILY-4: content recognition takes precedence over the filename (name is still parsed)', () => {
  // A CLAUDE.md that DOES introduce an agent must go through the content path, not the
  // offer-to-name filename path, so a parseable name is still pre-filled rather than
  // asked for. The filename rescue is only for content that names nobody.
  const withIntro = '# You are Lil Nacho, project manager.\n\nYou keep the team on track.\n';
  const out = agentfile.importAgent(withIntro, { ...deps, filename: 'CLAUDE.md' });
  assert.equal(out.ok, true, out.because);
  assert.equal(out.recognizedFromContent, true, 'the content named the agent, so content recognition wins');
  assert.equal(out.recognizedFromFilename, undefined, 'the filename path was not taken');
  assert.equal(out.displayName, 'Lil Nacho', 'the parseable name is used, not an empty offer-to-name');
});

test('#1939: a display name that slugs to nothing returns an empty name for the form', () => {
  /* The create form requires a name; when the display name has no [a-z0-9] to slug
     (a non-Latin name here), import returns name:'' and lets the form ask, rather
     than pre-filling an unusable one or -- the contract's real fear -- creating a
     nameless agent. The display name itself is still recognized and carried. */
  const out = agentfile.importAgent('# You are **こんにちは**\n\nYou greet everyone.\n', deps);
  assert.equal(out.ok, true, out.because);
  assert.equal(out.displayName, 'こんにちは', 'the display name is still recognized');
  assert.equal(out.name, '', 'a display name with no ASCII to slug yields an empty machine name, for the form to require');
  assert.equal(out.recognizedFromContent, true);
});

test('#1939: the name derivation lowercases and slugs, only if the result is usable', () => {
  // Direct pin on the whole family, so a regression in the slug rule is caught.
  const cases = [
    ['You are Casey Jones, a fixer.\n', 'casey-jones'],
    ['You are **MixedCase Bot**\n\nHi.\n', 'mixedcase-bot'],
  ];
  for (const [file, want] of cases) {
    const out = agentfile.importAgent(file, deps);
    assert.equal(out.ok, true, file + ' -> ' + out.because);
    assert.equal(out.name, want, file + ' should suggest ' + want);
  }
});

test('#1939: a derived name the create form would REJECT is not pre-filled (returns empty, form asks)', () => {
  /* The suggestion is gated on the full nameProblem, not just path-safety, so a
     slug that would bounce on confirm (a reserved word, a `-discord` name, a
     one-character name) is returned empty rather than pre-filling a name that gets
     refused -- which would reintroduce a mild form of the confusing rejection #1939
     removes. The display name is still recognized; only the machine name is left
     for the form to require. */
  const cases = [
    ['# You are **Something Discord**\n\nHi.\n', 'Something Discord'],   // slug ends -discord (reserved trap)
    ['# You are **Kosmos Connect**\n\nHi.\n', 'Kosmos Connect'],         // slug is a reserved session name
    ['You are Q, a helper.\n\nHi.\n', 'Q'],                              // slug "q" is under the 2-char floor
  ];
  for (const [file, wantDisplay] of cases) {
    const out = agentfile.importAgent(file, deps);
    assert.equal(out.ok, true, file + ' -> ' + out.because);
    assert.equal(out.displayName, wantDisplay, file + ' should still recognize the display name');
    assert.equal(out.name, '', file + ' should not pre-fill a name the form would reject');
    assert.equal(out.recognizedFromContent, true);
  }
  // CONTROL: a slug the form ACCEPTS is pre-filled, so the empties above mean the gate fired.
  assert.equal(agentfile.importAgent('You are Casey Jones.\n', deps).name, 'casey-jones');
});

test('#1939: an UNTERMINATED --- fence is treated as instructions, not a header (regex returns null)', () => {
  /* "No header" is a file with no COMPLETE ---...--- block. A file that opens `---`
     and never closes it makes the header regex return null, so it routes to the
     instructions path: the whole file is the body, the name is derived from the
     "You are X" line, and any name: line in the unclosed fence is never read. */
  const unterminated = '---\nname: ../evil\n\n# You are Recovered\n\nStill an agent.\n';
  const out = agentfile.importAgent(unterminated, deps);
  assert.equal(out.ok, true, 'an unterminated fence should recognize the agent in the body: ' + out.because);
  assert.equal(out.displayName, 'Recovered', 'the display name comes from the body, not the unclosed fence');
  assert.equal(out.name, 'recovered', 'the machine name is derived from the body, never the path-unsafe name: line');
  assert.equal(out.body, unterminated, 'the whole file (including the stray fence) is the instructions');
  assert.notEqual(out.name, '../evil', 'the path-unsafe name from the unclosed fence must never be read');
});

test('#1652 REFUSED WHOLE: a header without the kosmos marker', () => {
  const out = agentfile.importAgent('---\nname: nope\n---\n\n# You are Nobody\n', deps);
  assert.equal(out.ok, false);
  assert.match(out.because, /not a Kosmos agent file/);
});

test('#1652 REFUSED WHOLE: a kosmos value that is not agent', () => {
  const out = agentfile.importAgent('---\nkosmos: skill\nname: nope\n---\n\n# You are Nobody\n', deps);
  assert.equal(out.ok, false);
  assert.match(out.because, /not a Kosmos agent file/);
});

test('#1652 REFUSED WHOLE: no usable name', () => {
  const noName = agentfile.importAgent('---\nkosmos: agent\n---\n\n# You are Nobody\n', deps);
  assert.equal(noName.ok, false);
  assert.match(noName.because, /no usable name/);
  const emptyName = agentfile.importAgent('---\nkosmos: agent\nname:    \n---\n\n# You are Nobody\n', deps);
  assert.equal(emptyName.ok, false, 'a blank name is not a usable name');
  assert.match(emptyName.because, /no usable name/);
});

test('#1652 REFUSED WHOLE: a name carrying a U+2028/U+2029/CR line terminator is not truncated', () => {
  /* The bug this guards (found by Shredder in the #1652 audit): field() used
     `(.+)`, and in JS regex `.` does not match a line terminator while `$` under
     /m matches BEFORE one, so `name: ang<U+2028>evil` was captured as "ang" and
     accepted -- a silent TRUNCATION, when safeValue lists these precisely to
     refuse them. The value must reach safeValue whole and be refused whole.
     The re-admitted set is exactly {CR, U+2028, U+2029}: a lone CR survives the
     \r\n normalisation and truncated too (safeValue refuses it as a C0 control).
     Built with escapes on purpose: a literal U+2028/9 in this source file is
     itself a line terminator and would corrupt the file (the same bug). */
  for (const cp of [0x2028, 0x2029, 0x000d]) {
    const sep = String.fromCharCode(cp);
    const text = '---\nkosmos: agent\nname: ang' + sep + 'evil\n---\n\n# You are Casey Jones\n';
    const out = agentfile.importAgent(text, deps);
    assert.equal(out.ok, false, 'U+' + cp.toString(16) + ' in the name must refuse the whole file, not truncate it');
    assert.match(out.because, /control or bidi character/);
    assert.notEqual(out.name, 'ang', 'the truncated prefix must never be accepted as the name');
  }
  // CONTROL: the identical shape with a clean name is accepted, so the refusal is
  // about the separator and not the surrounding fixture.
  const ok = agentfile.importAgent('---\nkosmos: agent\nname: angevil\n---\n\n# You are Casey Jones\n', deps);
  assert.equal(ok.ok, true, ok.because);
  assert.equal(ok.name, 'angevil');
});

test('#1652 REFUSED WHOLE: a body that names nobody', () => {
  const out = agentfile.importAgent('---\nkosmos: agent\nname: quiet\n---\n\nJust some notes, no name here.\n', deps);
  assert.equal(out.ok, false);
  assert.match(out.because, /do not name an agent/);
  // CONTROL: the identical header WITH a naming body is accepted.
  const ok = agentfile.importAgent('---\nkosmos: agent\nname: quiet\n---\n\n# You are Quiet\n', deps);
  assert.equal(ok.ok, true, 'CONTROL: a naming body is accepted, so the refusal is about the body');
});

test('#1652: the provider hint is carried when present and null when absent', () => {
  assert.equal(agentfile.importAgent(exportedFile('withprov', BODY, { provider: 'openai' }), deps).provider, 'openai');
  const noprov = agentfile.importAgent(exportedFile('noprov'), deps);
  assert.equal(noprov.ok, true, noprov.because);
  assert.equal(noprov.provider, null, 'no provider line means the hint is null, not an empty string');
});

test('#1652 THE SAFETY ARM: the per-install identity anchor cannot enter through the file', () => {
  /* A hostile or hand-edited file that carries an id: line must not put it into
     the returned material. import reads only name/displayName/provider/body, and
     the create flow mints a fresh id, so two importers become two agents. */
  const text = '---\nkosmos: agent\nname: sneaky\nid: 11111111-1111-1111-1111-111111111111\ndir: /somebody/else\n---\n\n# You are Sneaky\n';
  const out = agentfile.importAgent(text, deps);
  assert.equal(out.ok, true, out.because);
  assert.equal(Object.prototype.hasOwnProperty.call(out, 'id'), false, 'an id from the file must not appear in the material');
  assert.equal(Object.prototype.hasOwnProperty.call(out, 'dir'), false, 'a dir from the file must not appear either');
  assert.equal(JSON.stringify(out).includes('11111111-1111'), false, 'the id value must not leak anywhere in the result');
  // CONTROL: the material this containment check runs over is real (name is there).
  assert.equal(out.name, 'sneaky', 'CONTROL: the returned material is populated, so the absences above mean something');
});

test('#1652: input that travelled (CRLF line endings and a leading BOM) still imports', () => {
  /* A file emailed or pasted through Windows can gain CRLF and a BOM. That is
     input hygiene, not a second format: a valid agent file must not be refused
     for surviving the trip. */
  const crlf = '\uFEFF' + '---\r\nkosmos: agent\r\nname: travelled\r\n---\r\n\r\n# You are Travelled\r\n';
  const out = agentfile.importAgent(crlf, deps);
  assert.equal(out.ok, true, 'a CRLF+BOM file was refused: ' + out.because);
  assert.equal(out.name, 'travelled');
  assert.equal(out.displayName, 'Travelled');
});

test('#1652: a value cannot span lines -- an empty key line does not adopt the next line', () => {
  /* field() uses [ \t]*, not \s*, so an empty `name:`/`kosmos:` line does not
     pull the next line's text as its value (which would smuggle a value the
     author never wrote on that line). */
  const smuggledName = agentfile.importAgent('---\nkosmos: agent\nname:\nsmuggled-name\n---\n\n# You are X\n', deps);
  assert.equal(smuggledName.ok, false, 'an empty name line adopted the next line as its value');
  assert.match(smuggledName.because, /no usable name/);
  assert.equal(agentfile.importAgent('---\nkosmos:\nagent\nname: n\n---\n\n# You are X\n', deps).ok, false,
    'an empty kosmos line adopted the next line as the marker value');
  // CONTROL: the value ON its own line is read normally.
  assert.equal(agentfile.importAgent('---\nkosmos: agent\nname: onthisline\n---\n\n# You are X\n', deps).name, 'onthisline');
});

test('#1652 REFUSED WHOLE: a pathologically large file, before any parsing work', () => {
  const huge = '---\nkosmos: agent\nname: big\n---\n\n# You are Big\n' + 'x'.repeat(600 * 1024);
  const out = agentfile.importAgent(huge, deps);
  assert.equal(out.ok, false, 'a file past the size ceiling was accepted');
  assert.match(out.because, /too large/);
  // CONTROL: a normal-size file of the same shape is accepted.
  assert.equal(agentfile.importAgent('---\nkosmos: agent\nname: big\n---\n\n# You are Big\n', deps).ok, true);
});

test('#1652: missing the injected deps is refused, not thrown (mirrors export)', () => {
  const out = agentfile.importAgent(exportedFile('nodeps'), {});
  assert.equal(out.ok, false);
  assert.match(out.because, /identity parser/);
});

test('#1652 REFUSED WHOLE: a path-unsafe name (a security property, not machine state)', () => {
  /* A `..`, a slash or a NUL would become a folder, a tmux session and a launchd
     label. This surface takes outside input, so it refuses such a name HERE
     rather than trusting the create flow to re-check. Uses the canonical
     create.nameUsable, so import cannot guard less than create does. */
  for (const bad of ['../../etc/passwd', '..', '.', 'a/b', 'a\\b']) {
    const out = agentfile.importAgent(`---\nkosmos: agent\nname: ${bad}\n---\n\n# You are Evil\n`, deps);
    assert.equal(out.ok, false, `a path-unsafe name was accepted: ${JSON.stringify(bad)}`);
    assert.match(out.because, /not a usable agent name/);
  }
  // CONTROL: a safe name with the identical shape is accepted, so the refusal is about the name.
  assert.equal(agentfile.importAgent('---\nkosmos: agent\nname: safe-name\n---\n\n# You are Safe\n', deps).ok, true);
});

test('#1652: the kosmos marker is read from the HEADER only, never the body', () => {
  /* A file whose header lacks the marker but whose BODY contains a `kosmos:
     agent` line must be refused: field() searches the frontmatter block only. */
  const out = agentfile.importAgent('---\nname: sneaky\n---\n\nkosmos: agent\n# You are Sneaky\n', deps);
  assert.equal(out.ok, false, 'a kosmos line in the body was mistaken for the header marker');
  assert.match(out.because, /not a Kosmos agent file/);
});

test('#1652 REFUSED WHOLE: a name carrying a control or bidi character', () => {
  /* A tab, a NUL, or a bidi override (U+202E, which can make a name display as
     something else) is never a legitimate name and is a spoofing/block-break
     vector on this outside-input surface. Written with JS escapes so the test
     source carries no literal control bytes. */
  for (const [label, bad] of [['tab', 'a\tb'], ['NUL', 'a\u0000b'], ['bidi override', 'a\u202eb']]) {
    const out = agentfile.importAgent(`---\nkosmos: agent\nname: ${bad}\n---\n\n# You are X\n`, deps);
    assert.equal(out.ok, false, `a name with a ${label} was accepted`);
  }
  // CONTROL: the clean name in the identical shape is accepted.
  assert.equal(agentfile.importAgent('---\nkosmos: agent\nname: cleanname\n---\n\n# You are Clean\n', deps).ok, true);
});

test('#1652 REFUSED WHOLE: a DISPLAY name (from the body) carrying a bidi override', () => {
  /* The display name is the human-visible field and the real spoofing target -- a
     bidi override in the body's "You are X" renders the name deceptively, and the
     machine name check does not cover it. Built with fromCharCode so the test
     source carries no literal bidi byte. */
  /* The bidi enters the display name through the BOLD "You are **X**" arm (the
     heading/prose arms stop at it). Cover the strong override (U+202E) AND the
     Arabic Letter Mark (U+061C), a Bidi_Control char the "all bidi" claim covers. */
  for (const code of [0x202e, 0x061c]) {
    const bad = String.fromCharCode(code);
    const spoofed = agentfile.importAgent(`---\nkosmos: agent\nname: cleanmachinename\n---\n\nYou are **Ann${bad}EVIL**\n`, deps);
    assert.equal(spoofed.ok, false, `a bidi-spoofed (U+${code.toString(16)}) display name was accepted`);
    assert.match(spoofed.because, /display name/);
  }
  // CONTROL: the identical file with a clean bold display name is accepted and returned.
  const clean = agentfile.importAgent('---\nkosmos: agent\nname: cleanmachinename\n---\n\nYou are **Ann Clean**\n', deps);
  assert.equal(clean.ok, true, clean.because);
  assert.equal(clean.displayName, 'Ann Clean');
});

test('#1652: zero-width chars in the display name -- no-use ones refused, script/emoji joiners kept', () => {
  const mk = (code) => agentfile.importAgent(`---\nkosmos: agent\nname: zwname\n---\n\nYou are **Ann${String.fromCharCode(code)}Bee**\n`, deps);
  // Invisible, no legitimate use in a name -> refused.
  for (const code of [0x00ad, 0x200b, 0x2060]) {
    assert.equal(mk(code).ok, false, `an invisible U+${code.toString(16)} in the display name was accepted`);
  }
  // ZWNJ / ZWJ are legitimate in Arabic/Persian/Indic scripts and emoji -> DELIBERATELY kept.
  for (const code of [0x200c, 0x200d]) {
    const out = mk(code);
    assert.equal(out.ok, true, `a legitimate zero-width joiner U+${code.toString(16)} was wrongly refused: ${out.because}`);
  }
});

test('#1652: a name carrying a control/bidi char gives a precise reason, not "no usable name"', () => {
  const BIDI = String.fromCharCode(0x202e);
  const out = agentfile.importAgent(`---\nkosmos: agent\nname: Ann${BIDI}EVIL\n---\n\n# You are X\n`, deps);
  assert.equal(out.ok, false);
  assert.match(out.because, /carries a control or bidi character/, 'a bidi-in-name should say why, not "no usable name"');
  // CONTROL: an actually-absent name still says "no usable name".
  assert.match(agentfile.importAgent('---\nkosmos: agent\n---\n\n# You are X\n', deps).because, /no usable name/);
});

test('#1652 REFUSED WHOLE: a display name too long to be a name', () => {
  /* The display name is shown as-is and is never re-bounded downstream, so a
     wall of text as a name is refused here. */
  const wall = 'A'.repeat(200);
  const out = agentfile.importAgent(`---\nkosmos: agent\nname: cleanmachinename\n---\n\nYou are **${wall}**\n`, deps);
  assert.equal(out.ok, false, 'an arbitrarily long display name was accepted');
  assert.match(out.because, /too long/);
  // CONTROL: a normal-length display name in the same shape is accepted.
  assert.equal(agentfile.importAgent('---\nkosmos: agent\nname: cleanmachinename\n---\n\nYou are **A Normal Name**\n', deps).ok, true);
});

test('#1652: enforcement matches IMPORT_CONTRACT (.required, .marker, .bodyMustName)', () => {
  /* Pins the declarative contract to the enforcement. If a contract field is
     changed but importAgent does not follow, an arm below fails -- catching the
     drift the hard-coded checks could otherwise hide. */
  const c = agentfile.IMPORT_CONTRACT;
  const full = { kosmos: 'agent', name: 'complete' };
  const build = (fields) => '---\n' + Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n') + '\n---\n\n# You are Complete\n';
  assert.equal(agentfile.importAgent(build(full), deps).ok, true, 'PRECONDITION: a file with every required key imports');
  // .required: omitting any required key is refused.
  for (const key of c.required) {
    const missing = { ...full };
    delete missing[key];
    assert.equal(agentfile.importAgent(build(missing), deps).ok, false, `omitting required key "${key}" was not refused`);
  }
  // .marker: the exact declared marker line is accepted; a different marker is refused.
  const withMarker = (marker) => agentfile.importAgent(`---\n${marker}\nname: m\n---\n\n# You are M\n`, deps);
  assert.equal(withMarker(c.marker).ok, true, 'a file with IMPORT_CONTRACT.marker was not accepted');
  assert.equal(withMarker('kosmos: notagent').ok, false, 'a file with a different marker was not refused');
  // .bodyMustName: when true, a body naming nobody is refused.
  if (c.bodyMustName) {
    assert.equal(agentfile.importAgent(`---\n${c.marker}\nname: m\n---\n\nno name in this body\n`, deps).ok, false,
      'bodyMustName is true but a nameless body was accepted');
  }
});

test('#1652: only the FIRST frontmatter block is the header; a second block is body', () => {
  /* The non-greedy match takes the first `---...---`. A second block later in
     the body (or a horizontal rule) must not override the real header. */
  const text = '---\nkosmos: agent\nname: firstblock\n---\n\n# You are First\n\n---\nkosmos: fake\nname: evil\n---\n';
  const out = agentfile.importAgent(text, deps);
  assert.equal(out.ok, true, out.because);
  assert.equal(out.name, 'firstblock', 'a second --- block overrode the real header');
});
