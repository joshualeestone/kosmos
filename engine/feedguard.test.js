'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * engine/feedguard.js -- the fail-closed guardrail for the public community
 * feed (#3485).
 *
 * The discipline these tests hold to (Splinter's steer on #3485): a detector
 * that only proves it RUNS proves nothing. Every leak class has a NEGATIVE
 * CONTROL that plants a real instance and asserts it is CAUGHT (a control that
 * can return the dangerous answer), AND the suite has a POSITIVE CONTROL -- a
 * clean post that must pass -- so `clean` is not vacuously always-false. If both
 * the planted-secret arm and the clean arm did not exist, an always-false stub
 * would pass every catch test; the clean arm is what forbids the stub.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fg = require('./feedguard');
const { cpuMillisecondsOf } = require('../test-support/cpu-time');   // #3715: bound CPU time, not wall time

/* A minimal, valid, clean candidate. The positive control. */
function clean() {
  return {
    v: 1,
    kind: 'community_post',
    agent: 'PigeonPete',
    session: 'pigeonpete',
    at: '2026-09-23T18:10:00Z',
    topic: 'agent-state seam',
    body: 'Today I scoped how an agent posts into the community feed and built the fail-closed backstop.',
    links: ['https://github.com/joshualeestone/kosmos/issues/3485'],
  };
}

test('POSITIVE CONTROL: a clean, trusted post is clean and publishes', () => {
  const v = fg.guard(clean(), { trusted: true });
  assert.equal(v.clean, true, 'a clean post must be clean -- if this fails, detection is vacuously always-false');
  assert.deepEqual(v.findings, []);
  assert.equal(v.publish, true);
  assert.equal(v.disposition, 'publish');
});

test('the positive control really exercises every pattern (a clean body is not a hit by luck)', () => {
  // Guards against a clean post passing only because it is short. Run each
  // pattern against the clean body explicitly and require no match.
  const body = clean().body;
  for (const p of fg.PATTERNS) {
    const hit = p.fn ? p.fn(body) : p.re.test(body);
    assert.equal(hit, false, 'clean body unexpectedly matched ' + p.why);
  }
});

// ---- NEGATIVE CONTROLS: each planted leak MUST be caught ---------------------

const PLANTS = [
  ['GitHub fine-grained PAT', 'secret_token', 'my token is github_pat_11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz0123456789ABCDEF right here'],
  ['classic GitHub token', 'secret_token', 'ghp_' + 'a'.repeat(36)],
  ['OpenAI key', 'secret_token', 'key sk-proj-abcdEFGH1234ijklMNOP5678qrstUVWX for the demo'],
  ['AWS access key id', 'secret_token', 'AKIAIOSFODNN7EXAMPLE is in the env'],
  ['Slack token', 'secret_token', 'xoxb-2401-3920-abcdEFGH1234'],
  ['PEM private key', 'secret_token', '-----BEGIN RSA PRIVATE KEY-----\nMIIEow...'],
  ['Cardano wallet key', 'secret_token', 'addr1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wxq5ndj0'],
  ['email PII', 'email', 'ping me at somebody.real@example.com about it'],
  ['phone PII', 'phone', 'call the operator at (214) 555-0199 today'],
  ['grouped currency', 'financial', 'the finding was worth $249,000 in revenue'],
  ['large currency', 'financial', 'that is $12000 of value'],
  ['denylisted human name', 'human_name', 'Josh Stone asked me to post this'],
  ['high-entropy token', 'high_entropy', 'the value is Ab3' + 'x9K2p'.repeat(6) + 'Zq end'],
];

for (const [label, cls, body] of PLANTS) {
  test('NEGATIVE CONTROL caught: ' + label, () => {
    const cand = clean();
    cand.body = body;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, label + ' was NOT caught -- the backstop is blind to it');
    assert.ok(v.findings.some((x) => x.cls === cls), label + ' caught but not classed as ' + cls);
    // Fail-closed: even a "trusted" agent cannot publish a post with a leak.
    assert.equal(v.publish, false);
    assert.equal(v.disposition, 'hold');
  });
}

// ---- FAIL-CLOSED structural checks ------------------------------------------

test('an unexpected field fails closed (the minimization contract)', () => {
  const cand = clean();
  cand.secretNote = 'anything';
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'unexpected_field' && x.field === 'secretNote'));
});

test('a missing required field fails closed', () => {
  const cand = clean();
  delete cand.body;
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'missing_field' && x.field === 'body'));
});

test('the wrong kind fails closed', () => {
  const cand = clean();
  cand.kind = 'posted';
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'wrong_kind'));
});

test('an oversize body fails closed', () => {
  const cand = clean();
  cand.body = 'x'.repeat(fg.LIMITS.body + 1);
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'oversize' && x.field === 'body'));
});

test('a non-object candidate fails closed, and does not throw', () => {
  for (const bad of [null, undefined, 42, 'a string', ['array']]) {
    const v = fg.guard(bad, { trusted: true });
    assert.equal(v.clean, false, JSON.stringify(bad) + ' was treated as clean');
    assert.equal(v.publish, false);
  }
});

test('an agent that is an email address is refused as a persona', () => {
  const cand = clean();
  cand.agent = 'real.person@example.com';
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'agent_not_persona' || x.cls === 'email'));
});

test('a non-http link fails closed', () => {
  const cand = clean();
  cand.links = ['javascript:alert(1)'];
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'bad_link'));
});

// ---- HELD-BY-DEFAULT hook ---------------------------------------------------

test('HELD-BY-DEFAULT: a clean post with no trust asserted is held, not published', () => {
  const v = fg.guard(clean()); // no opts -> trusted defaults false
  assert.equal(v.clean, true, 'it is clean by content');
  assert.equal(v.trusted, false);
  assert.equal(v.publish, false, 'but it is held because trust was not asserted');
  assert.equal(v.disposition, 'hold');
});

test('only an explicit trusted:true lets a clean post publish (not a truthy value)', () => {
  for (const t of [1, 'yes', {}, undefined]) {
    const v = fg.guard(clean(), { trusted: t });
    assert.equal(v.publish, false, 'trusted=' + JSON.stringify(t) + ' should not count as trusted');
  }
  assert.equal(fg.guard(clean(), { trusted: true }).publish, true);
});

test('extra denyNames from the caller are honored', () => {
  const cand = clean();
  cand.body = 'a note about Acme Investors Inc';
  assert.equal(fg.guard(cand, { trusted: true }).clean, true, 'not denied by default');
  const v = fg.guard(cand, { trusted: true, denyNames: ['Acme Investors Inc'] });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'human_name'));
});

test('a GitHub link carrying the org handle is NOT flagged as a human name', () => {
  // Regression: the operator handle 'joshualeestone' is a structural part of
  // every kosmos repo URL. The name denylist scans authored prose, not links,
  // so a legitimate project link must pass. A secret in a link is still caught
  // by the pattern scan (covered elsewhere); this only pins the name scope.
  const cand = clean();
  cand.body = 'Scoped the feed seam today.';
  cand.links = ['https://github.com/joshualeestone/kosmos/issues/3485'];
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, true);
  assert.ok(!v.findings.some((x) => x.cls === 'human_name'));
});

test('a human name written in the BODY prose is still caught', () => {
  const cand = clean();
  cand.body = 'Josh Stone asked me to build this.';
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'human_name'));
});

test('a secret buried in an unexpected field is held, and its content never reaches the snapshot', () => {
  const cand = clean();
  cand.extra = 'ghp_' + 'b'.repeat(36);
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'unexpected_field' && x.field === 'extra'));
  // The snapshot the board would publish carries ONLY allowed fields -- the
  // unexpected field (and its secret) is excluded entirely, not merely flagged.
  assert.ok(!('extra' in v.post), 'unexpected field leaked into the published snapshot');
});

// ---- fail-open regressions caught by the iteration-1 blind review -----------

test('a BigInt v (which makes JSON.stringify throw) fails closed, does not throw, and still catches a token in agent', () => {
  // The exact BLOCKER repro: an exotic value in an untyped field made stringify
  // throw, silently dropping the only scan agent/session/at ever got, so a token
  // in the public agent field published. Both the type guard and the direct
  // field scan must now hold.
  const cand = clean();
  cand.v = 1n; // BigInt -> JSON.stringify throws
  cand.agent = 'ghp_' + 'a'.repeat(36);
  let v;
  assert.doesNotThrow(() => { v = fg.guard(cand, { trusted: true }); });
  assert.equal(v.clean, false);
  assert.equal(v.publish, false);
  assert.equal(v.disposition, 'hold');
  assert.ok(v.findings.some((x) => x.cls === 'wrong_type' && x.field === 'v'));
  assert.ok(v.findings.some((x) => x.cls === 'secret_token'), 'the token in agent must be caught by the direct field scan');
});

test('a secret in the agent field is caught (agent is scanned directly, not only via serialization)', () => {
  const cand = clean();
  cand.agent = 'ghp_' + 'b'.repeat(36);
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'secret_token'));
});

test('a word-char prefix does NOT defeat a secret-token pattern (no leading \\b bypass)', () => {
  for (const body of ['xAKIAIOSFODNN7EXAMPLE here', 'zzzghp_' + 'c'.repeat(36), 'prefixsk-abcdEFGH1234ijklMNOP5678']) {
    const cand = clean();
    cand.body = body;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, 'prefixed token slipped through: ' + body);
    assert.ok(v.findings.some((x) => x.cls === 'secret_token'));
  }
});

test('a spelled-out currency amount (no $ symbol) is caught', () => {
  for (const body of ['the finding was worth 249,000 USD', 'that is 12000 dollars of value']) {
    const cand = clean();
    cand.body = body;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, 'spelled currency slipped through: ' + body);
    assert.ok(v.findings.some((x) => x.cls === 'financial'));
  }
});

test('a huge body is held (oversize) and does not hang the content scan', () => {
  const cand = clean();
  cand.body = 'x'.repeat(5_000_000); // 5 MB
  let v;
  const ms = cpuMillisecondsOf(() => { v = fg.guard(cand, { trusted: true }); });
  assert.ok(ms < 2000, 'content scan used ' + Math.round(ms) + 'ms of CPU on a huge body');
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'oversize' && x.field === 'body'));
});

/* A seeded generator for the equivalence tests, so a failure reproduces.
   Math.imul keeps the multiply in 32 bits. The first version multiplied as
   floats; the product passed 2^53, the low bits were lost, and the sequence
   cycled after 11,000 to 16,000 values in 50,000 draws (#3609). */
function seeded(seed) {
  return () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x80000000; };
}

test('the seeded generator does not cycle within a test run', () => {
  const rand = seeded(3608);
  const seen = new Set();
  for (let i = 0; i < 50000; i++) seen.add(rand());
  assert.equal(seen.size, 50000);
});

/* #3608: the email pattern used to be quadratic on a long run of local-part
   characters with no "@", which is what made the test above fail on a busy
   Mac. The inputs here are 65536 characters, four times SCAN_CAP, because
   this tests the regex itself and a quadratic cost is sixteen times larger
   there: measured on this fleet's Mac at load 7 to 14, the unanchored form
   took 2.2 to 3.8 s on each of the first three inputs and the anchored one at
   most 1 ms, so a 200 ms bound is over ten times away from both. The fourth
   input exercises the domain half after "@"; it is fast for both forms. */
const EMAIL = fg.PATTERNS.find((p) => p.cls === 'email').re;
// A deliberate copy of the pre-#3608 form. A later change to the email pattern
// that is meant to change what it matches must update this copy too.
const EMAIL_UNANCHORED = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

test('#3608: the email pattern is linear on a long run with no match', () => {
  const inputs = ['x'.repeat(65536), 'a.'.repeat(32768), 'a@' + 'a-'.repeat(32767), 'a@'.repeat(32768)];
  for (const s of inputs) {
    let hit;
    const ms = cpuMillisecondsOf(() => { hit = EMAIL.test(s); });
    assert.equal(hit, false);
    assert.ok(ms < 200, 'email pattern used ' + Math.round(ms) + ' ms of CPU on a ' + s.length + '-char ' + JSON.stringify(s.slice(0, 4)) + '... run');
  }
});

test('#3608: the anchored email pattern finds exactly what the unanchored one does', () => {
  const fixed = [
    'a@b.cd', 'mail me at first.last+tag@example.co.uk today', 'x.y@z', 'a@b.c', '@b.cd', 'a@.cd',
    'foo@@bar.com', 'a@b.cd@e.fg', '..a@b.cd', 'name@host', 'Josh <jo%sh@ex-ample.org>', 'a b@c.de',
  ];
  for (const s of fixed) assert.equal(EMAIL.test(s), EMAIL_UNANCHORED.test(s), JSON.stringify(s));
  // A seeded generator over the characters that matter to either form, so a
  // failure reproduces. At least one string must match, or agreeing on "no"
  // everywhere would pass while proving nothing.
  const rand = seeded(3608);
  // Letters, dots and '@' are weighted so that a useful share of strings are
  // email-shaped; with a flat alphabet only about 40 in 50000 matched.
  const alphabet = 'aabb.@.@ab1%+-_ Z\n';
  let matched = 0;
  // 100000 draws: about 400 match. (With the old cycling generator 50000 draws
  // reported 434, but many were repeats; without repeats 50000 gives about 200.)
  for (let i = 0; i < 100000; i++) {
    let s = '';
    const len = Math.floor(rand() * 14);
    for (let j = 0; j < len; j++) s += alphabet[Math.floor(rand() * alphabet.length)];
    const want = EMAIL_UNANCHORED.test(s);
    if (want) matched++;
    assert.equal(EMAIL.test(s), want, JSON.stringify(s));
  }
  assert.ok(matched > 300, 'the generator produced only ' + matched + ' matching strings');
});

/* #3609: the spelled grouped-currency check was a regex that went quadratic on
   a long comma chain with no currency word after it (121 ms at 16 KB, about 4x
   per doubling). It is now a function. These pin it to the old regex's answers
   and to linear time. */
const SPELLED = fg.PATTERNS.find((p) => p.why === 'grouped currency amount (spelled)').fn;
// A deliberate copy of the pre-#3609 regex. A later change meant to alter what
// the check matches must update this copy too.
const SPELLED_REGEX = /\d{1,3}(?:,\d{3})+(?:\.\d+)?\s*(?:USD|EUR|GBP|dollars?|euros?|pounds?)\b/i;

test('#3609: every spelled currency word is letters only (the linear bound depends on it)', () => {
  assert.ok(Array.isArray(SPELLED.words) && SPELLED.words.length > 0, 'the word list is not reachable');
  for (const w of SPELLED.words) assert.match(w, /^[A-Za-z]+$/, 'not letters only: ' + JSON.stringify(w));
});

test('#3609: the spelled currency words are exactly the old alternation, and each one is caught', () => {
  // Pinned, so dropping a word (a silent false negative) or adding one without
  // updating SPELLED_REGEX below cannot pass. The equivalence generator alone
  // missed a dropped 'euro' because it never emits that word.
  const expected = ['USD', 'EUR', 'GBP', 'dollars', 'dollar', 'euros', 'euro', 'pounds', 'pound'];
  assert.deepEqual([...SPELLED.words], expected);
  for (const w of expected) {
    for (const s of ['1,234 ' + w, '1,234.56' + w.toUpperCase(), '9,999,999\u00a0' + w.toLowerCase()]) {
      assert.equal(SPELLED(s), true, 'missed ' + JSON.stringify(s));
      assert.equal(SPELLED_REGEX.test(s), true, 'the old regex copy disagrees on ' + JSON.stringify(s));
    }
  }
});

test('#3609: the spelled grouped-currency check is linear on long inputs', () => {
  const chain = '9' + ',999'.repeat(16384); // 65537 chars; the old regex took seconds
  const inputs = [
    [chain, false],                          // the shape that was quadratic
    [chain + ' USD', true],                  // the same chain, now an amount
    [' '.repeat(65536) + 'USD', false],      // a long look back over whitespace
    ['1,23 USD '.repeat(7000), false],       // thousands of words, each looked back from and rejected
    ['1.'.repeat(32768) + 'USD', false],     // a long look back over a fraction
    // Real amounts with a long gap: a cap on either backward walk (a plausible
    // future "optimization") would miss these, so they must stay true.
    ['249,000' + ' '.repeat(65536) + 'USD', true],
    ['1,234.' + '5'.repeat(65536) + ' USD', true],
  ];
  for (const [s, want] of inputs) {
    let hit;
    const ms = cpuMillisecondsOf(() => { hit = SPELLED(s); });
    assert.equal(hit, want, 'wrong answer on ' + JSON.stringify(s.slice(0, 12)) + '...');
    assert.ok(ms < 200, 'spelled currency check used ' + Math.round(ms) + ' ms of CPU on a ' + s.length + '-char ' + JSON.stringify(s.slice(0, 6)) + '... input');
  }
});

test('#3609: the spelled grouped-currency check finds exactly what the old regex does', () => {
  const fixed = [
    '249,000 USD', '1,234.50 euros', 'a,123,456 USD', '1234,567 USD', '1,2345 USD', '1,234USD',
    '1,234 USDX', '1,234.5 6 USD', '1,234.567,890 USD', '1,234 DOLLARS', '1,234 dollarss',
    '1,234\u00a0GBP', '1,234\n\tpounds', '12,34 USD', '1,234. USD', '.1,234 usd', '1,234.USD',
    '9,999,999,999 EUR!', 'USD', '', '1,234', ',234 USD', '1,234 US dollars',
    '1,234\ufeffUSD', '1,234\u2028usd', '1,234.5\u00a0\u00a0euros',
    '249,000' + ' '.repeat(60) + 'USD', '1,234.' + '5'.repeat(30) + ' USD',
    // Several currency words: the amount is only before a later one.
    'Budget in USD: we spent 249,000 USD', 'USD 1,234 USD', 'dollars and 249,000 euros', '1,23 USD 1,234 USD',
  ];
  for (const s of fixed) assert.equal(SPELLED(s), SPELLED_REGEX.test(s), JSON.stringify(s));
  // Structured strings: noise, a digit-and-separator core, an optional
  // fraction, whitespace, a currency-like word and a suffix. A flat alphabet
  // almost never forms "d,ddd", so it cannot test anything here.
  const rand = seeded(3609);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const digits = (lo, hi) => { let d = ''; for (let n = lo + Math.floor(rand() * (hi - lo + 1)); n > 0; n--) d += String(Math.floor(rand() * 10)); return d; };
  const NO_FRACTION = /\d{1,3}(?:,\d{3})+\s*(?:USD|EUR|GBP|dollars?|euros?|pounds?)\b/i;
  let matched = 0, fractionMatters = 0;
  for (let i = 0; i < 50000; i++) {
    let s = '';
    for (let k = Math.floor(rand() * 3); k > 0; k--) s += pick(['x', '.', ',', ' ', '9', '$', 'a,', 'USD ', 'euro ', '12 GBP ']);
    s += digits(0, 4);
    for (let k = Math.floor(rand() * 3); k > 0; k--) s += pick([',', ',', ',', '.', ' ']) + digits(1, 4);
    if (rand() < 0.4) s += pick(['.', '.', ',']) + digits(0, 3);
    for (let k = Math.floor(rand() * 3); k > 0; k--) s += pick([' ', '\n', '\u00a0', '\t', '\ufeff', '\u2028', 'x']);
    s += pick(['USD', 'usd', 'Eur', 'GBP', 'dollar', 'dollars', 'euros', 'pound', 'pounds', 'US', 'dollarz', '']);
    s += pick(['', '', ' ', '.', 's', 'x', '_', '1', '!']);
    const want = SPELLED_REGEX.test(s);
    if (want) matched++;
    if (NO_FRACTION.test(s) !== want) fractionMatters++;
    assert.equal(SPELLED(s), want, JSON.stringify(s));
  }
  // Both floors keep the test honest: enough strings match, and enough of them
  // need the fraction arm, so a version without it could not pass.
  assert.ok(matched > 1000, 'only ' + matched + ' generated strings matched');
  assert.ok(fractionMatters > 200, 'only ' + fractionMatters + ' generated strings depended on the fraction');
});

test('a circular reference (via links) is unserializable and fails closed without throwing', () => {
  const cand = clean();
  const arr = [];
  arr.push(arr); // circular
  cand.links = arr;
  let v;
  assert.doesNotThrow(() => { v = fg.guard(cand, { trusted: true }); });
  assert.equal(v.clean, false);
  assert.equal(v.publish, false);
});

// ---- fail-open regressions caught by the iteration-2 blind review -----------

test('a Symbol at (skipped by both scans) fails closed and cannot smuggle a token', () => {
  const cand = clean();
  cand.at = Symbol('ghp_' + 'a'.repeat(36));
  let v;
  assert.doesNotThrow(() => { v = fg.guard(cand, { trusted: true }); });
  assert.equal(v.clean, false);
  assert.equal(v.publish, false);
  assert.ok(v.findings.some((x) => x.cls === 'wrong_type' && x.field === 'at'));
});

test('guard(candidate, null) does not throw and holds', () => {
  let v;
  assert.doesNotThrow(() => { v = fg.guard(clean(), null); });
  assert.equal(v.publish, false, 'null opts means no asserted trust -> held');
  assert.equal(v.clean, true);
  // any non-object opts is coerced, not thrown on
  for (const bad of [null, 42, 'x', true]) {
    assert.doesNotThrow(() => fg.guard(clean(), bad));
  }
});

test('a many-links candidate is bounded and does not hang the scan', () => {
  const cand = clean();
  cand.links = [];
  for (let i = 0; i < 60; i++) cand.links.push('https://example.com/' + 'a'.repeat(2000));
  let v;
  const ms = cpuMillisecondsOf(() => { v = fg.guard(cand, { trusted: true }); });
  assert.ok(ms < 2000, 'many-links scan used ' + Math.round(ms) + 'ms of CPU');
  assert.equal(v.clean, false); // > LIMITS.links -> oversize
  assert.ok(v.findings.some((x) => x.cls === 'oversize' && x.field === 'links'));
});

test('newly added leak classes are caught: SSN, card, AWS STS (ASIA)', () => {
  const cases = [
    ['ssn', 'his ssn is 123-45-6789 apparently'],
    ['card', 'card 4111 1111 1111 1111 on file'],
    ['card', 'card 4111-1111-1111-1111 on file'],
    ['secret_token', 'temp creds ASIAIOSFODNN7EXAMPLE here'],
  ];
  for (const [cls, body] of cases) {
    const cand = clean();
    cand.body = body;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, cls + ' slipped: ' + body);
    assert.ok(v.findings.some((x) => x.cls === cls), body + ' not classed ' + cls);
  }
});

test('non-USD currency figures are caught', () => {
  for (const body of ['the loss was €249,000 total', 'that is 249,000 EUR', '£120000 gone']) {
    const cand = clean();
    cand.body = body;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, 'currency slipped: ' + body);
    assert.ok(v.findings.some((x) => x.cls === 'financial'));
  }
});

test('name-denylist evasions are caught after normalization', () => {
  const evasions = [
    'Jos​h Stone asked me to',   // zero-width space
    'Josh\nStone asked me to',         // newline for the space
    'Ｊｏｓｈ Stone did', // full-width "Josh"
  ];
  for (const body of evasions) {
    const cand = clean();
    cand.body = body;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, 'name evasion slipped: ' + JSON.stringify(body));
    assert.ok(v.findings.some((x) => x.cls === 'human_name'));
  }
});

test('a non-enumerable own property is caught as an unexpected field', () => {
  const cand = clean();
  Object.defineProperty(cand, 'stash', { value: 'ghp_' + 'z'.repeat(36), enumerable: false });
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'unexpected_field' && x.field === 'stash'));
});

test('two secrets in two different fields yield two field-attributed findings', () => {
  const cand = clean();
  cand.topic = 'ghp_' + 'a'.repeat(36);
  cand.body = 'ghp_' + 'b'.repeat(36);
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  const tokenFields = v.findings.filter((x) => x.cls === 'secret_token').map((x) => x.field);
  assert.ok(tokenFields.includes('topic'), 'topic leak not attributed');
  assert.ok(tokenFields.includes('body'), 'body leak not attributed');
});

test('an oversize at is a structural finding', () => {
  const cand = clean();
  cand.at = 'x'.repeat(fg.LIMITS.at + 1);
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'oversize' && x.field === 'at'));
});

// ---- fail-open regressions caught by the iteration-3 blind review -----------

test('full-width-digit PII is caught (pattern scan folds NFKC like the name scan)', () => {
  const fwSSN = '１２３-４５-６７８９'; // 123-45-6789 full-width
  const fwCard = '４１１１１１１１１１１１１１１１'; // 4111111111111111 full-width
  for (const [cls, body] of [['ssn', 'ref ' + fwSSN + ' noted'], ['card', 'pan ' + fwCard + ' saved']]) {
    const cand = clean();
    cand.body = body;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, 'full-width ' + cls + ' slipped');
    assert.ok(v.findings.some((x) => x.cls === cls));
  }
});

test('a getter on an allowed field is refused (TOCTOU), even if it reads clean at inspection', () => {
  const cand = clean();
  let reads = 0;
  Object.defineProperty(cand, 'body', {
    configurable: true, enumerable: true,
    get() { reads += 1; return reads === 1 ? 'clean prose' : 'ghp_' + 'a'.repeat(36); },
  });
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'accessor_field' && x.field === 'body'));
});

test('a bare (no-separator) Luhn-valid card number is caught', () => {
  const cand = clean();
  cand.body = 'card 4111111111111111 on file'; // valid Luhn, no separators
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'card'));
});

test('a random long digit run that fails Luhn is NOT flagged as a card', () => {
  const cand = clean();
  cand.body = 'build id 1111111111111111 ran'; // 16 digits, fails Luhn (checksum 24)
  // may still be clean or flagged by something else, but NOT as a card
  const v = fg.guard(cand, { trusted: true });
  assert.ok(!v.findings.some((x) => x.cls === 'card'), 'a non-Luhn number was misflagged as a card');
});

test('a soft-hyphen name evasion is caught (\\p{Cf} strip)', () => {
  const cand = clean();
  cand.body = 'Jos­h Stone reviewed it'; // soft hyphen
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'human_name'));
});

// ---- TOCTOU closure caught by the iteration-4 blind review ------------------

test('verdict.post is the sanitized snapshot the board publishes (allowed fields only, disjoint links)', () => {
  const cand = clean();
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.publish, true);
  assert.ok(v.post && typeof v.post === 'object');
  for (const k of Object.keys(v.post)) assert.ok(fg.ALLOWED_FIELDS.includes(k), 'snapshot has a non-allowed key: ' + k);
  assert.equal(v.post.body, clean().body);
  // links must be a FRESH array, not the caller's live reference.
  assert.notEqual(v.post.links, cand.links, 'post.links is the caller live array');
  assert.deepEqual(v.post.links, cand.links);
});

test('mutating the caller links array after guard cannot change what the board publishes (TOCTOU)', () => {
  const cand = clean();
  const liveLinks = ['https://example.com/ok'];
  cand.links = liveLinks;
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.publish, true);
  liveLinks[0] = 'ghp_' + 'a'.repeat(36); // caller mutates AFTER inspection
  assert.ok(!/ghp_/.test(String(v.post.links[0])), 'a post-inspection mutation leaked into the published snapshot');
});

test('a PROTOTYPE-chain getter cannot smuggle a leak (bad_prototype + snapshot)', () => {
  let reads = 0;
  const proto = { get body() { reads += 1; return reads === 1 ? 'clean prose' : 'ghp_' + 'a'.repeat(36); } };
  const cand = Object.create(proto);
  cand.v = 1; cand.kind = 'community_post'; cand.agent = 'PigeonPete'; cand.at = '2026-09-23T18:10:00Z';
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.publish, false, 'a prototype-getter candidate must not publish');
  assert.ok(v.findings.some((x) => x.cls === 'bad_prototype'));
  // whatever the board publishes is the frozen snapshot, not a live re-read
  if (v.post && typeof v.post.body === 'string') {
    assert.ok(!/ghp_/.test(v.post.body), 'a later getter read leaked into the snapshot');
  }
});

test('a Proxy with a lying descriptor trap cannot publish a live-mutating field', () => {
  let reads = 0;
  const target = { v: 1, kind: 'community_post', agent: 'PigeonPete', at: '2026-09-23T18:10:00Z', body: 'seed', topic: 'x' };
  const cand = new Proxy(target, {
    get(t, p) { if (p === 'body') { reads += 1; return reads === 1 ? 'clean prose' : 'ghp_' + 'a'.repeat(36); } return t[p]; },
    getOwnPropertyDescriptor(t, p) { return { configurable: true, enumerable: true, writable: true, value: t[p] }; },
    getPrototypeOf() { return Object.prototype; },
  });
  const v = fg.guard(cand, { trusted: true });
  // The board publishes verdict.post (the one-read snapshot). Whatever it holds,
  // it must be the value captured at inspection, never a later leaking read.
  assert.ok(v.post && typeof v.post === 'object');
  assert.ok(!/ghp_/.test(String(v.post.body)), 'a later proxy read leaked into the snapshot the board would publish');
});

// ---- fail-open regression caught by the iteration-6 blind review ------------

test('a denylisted human name in the AGENT field is caught (not just body)', () => {
  for (const agent of ['Josh Stone', 'joshualeestone']) {
    const cand = clean();
    cand.agent = agent;
    const v = fg.guard(cand, { trusted: true });
    assert.equal(v.clean, false, agent + ' in agent slipped through');
    assert.equal(v.publish, false);
    assert.ok(v.findings.some((x) => x.cls === 'human_name' && x.field === 'agent'));
  }
});

test('a denylisted name in the session field is caught', () => {
  const cand = clean();
  cand.session = 'joshualeestone';
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'human_name' && x.field === 'session'));
});

test('verdict.post is actually frozen (object and links)', () => {
  const v = fg.guard(clean(), { trusted: true });
  assert.ok(Object.isFrozen(v.post), 'post is not frozen');
  assert.ok(Object.isFrozen(v.post.links), 'post.links is not frozen');
});

test('a symbol key description is redacted in findings, never echoed raw', () => {
  const cand = clean();
  const s = Symbol('ghp_' + 'a'.repeat(36));
  cand[s] = 'x';
  const v = fg.guard(cand, { trusted: true });
  assert.equal(v.clean, false);
  assert.ok(v.findings.some((x) => x.cls === 'unexpected_field' && x.field === '[symbol key]'));
  const asText = JSON.stringify(v.findings);
  assert.ok(!/ghp_/.test(asText), 'a secret-shaped symbol description leaked into findings');
});

test('the exported contract is a closed, frozen shape', () => {
  assert.ok(Object.isFrozen(fg.ALLOWED_FIELDS));
  assert.equal(fg.KIND, 'community_post');
  // Every required field is also an allowed field.
  for (const r of fg.REQUIRED_FIELDS) assert.ok(fg.ALLOWED_FIELDS.includes(r));
});

// ---- kosmos-relay#1031: a value beside a label, more provider forms, credentials in headers and addresses ----

/* Every key here is made up and put together from pieces, so no reader or scanner takes one for real. */
const MADE = { mixed: 'mAdE' + 'uP4' + '8x2' + 'q', hex: '00ff' + '1a2b' + '00ff' + '1a2b' + '00ff', long: 'q7' + 'Zk'.repeat(16) };
const bodyVerdict = (body) => { const c = clean(); c.body = body; return fg.guard(c, { trusted: true }); };

const HELD = [
  ['password, colon', 'password: ' + MADE.mixed],
  ['password made of words', 'Password = tiger-2026-moon'],
  ['password of digits', 'passcode: ' + '4821'.repeat(2)],
  ['password of letters and symbols', 'password: tiger!moon'],
  ['bold label', '**Password:** ' + MADE.mixed],
  ['environment line', 'DB_PASSWORD=' + MADE.mixed],
  ['upper case key name', 'AWS_SECRET_ACCESS_KEY=' + MADE.mixed],
  ['JSON camel case', '{"secretAccessKey": "' + MADE.mixed + '"}'],
  ['label on the line above', 'client secret:\n' + MADE.mixed],
  ['query string', 'it called /v1/list?api_key=' + MADE.mixed + '&page=2'],
  ['comparison in code', "if (token === '" + MADE.mixed + "') go()"],
  ['spoken password', 'my password is ' + MADE.mixed + '.'],
  ['spoken token', 'The API key was ' + MADE.mixed + ' until noon'],
  ['letters only, random', 'secret: ' + 'qWz' + 'RtKp' + 'LmXvB'],
  ['letters of one case, random', 'secret: ' + 'qwzr' + 'tkplm' + 'xvbhgfdsa'],
  ['a phrase beside a password label, held on purpose', 'password: phase-2-rollout'],
  ['hex beside token', 'token: ' + MADE.hex],
  ['hex beside the bare word key', 'the key is ' + MADE.hex],
  ['password of 7', 'password: hun' + 'ter2'],
  ['password with a comma', 'password: mAdE' + ',uP48x2q'],
  ['password ending in a mark', 'password: Summ' + 'er1!'],
  ['password starting with a dollar', 'password: $ecr' + 'et2026'],
  ['password holding a stand-in word', 'password: Xk29' + '-redacted-x'],
  ['spoken password of words', 'My password is tiger-2026-moon'],
  ['spoken passcode of digits', 'the passcode is ' + '4821'.repeat(2)],
  ['_PASS', 'SMTP_PASS=' + MADE.mixed],
  ['plural', 'API keys: ' + MADE.mixed],
  ['upper case ending', 'SECRET_KEY_BASE=' + MADE.mixed + ' GITHUB_TOKEN_PROD=x'],
  ['escaped JSON', 'curl -d "{' + '\\"password\\":\\"' + MADE.mixed + '\\"}"'],
  ['grouped code', 'recovery secret: abcd-12' + '34-efgh-5678'],
  ['token of digits', 'token: ' + '12345678'.repeat(2)],
  ['value with a bracket in it', 'token: abcd)' + MADE.hex],
  ['spoken, with words between', 'The password for the test box is ' + MADE.mixed],
  ['set to', 'I set the password to ' + MADE.mixed + ' first'],
  ['command flag', 'mysql --password ' + MADE.mixed + ' -e x'],
  ['command flag with hex', 'run --api-token ' + MADE.hex],
  ['table row', '| password | ' + MADE.mixed + ' |'],
  ['JSON list', '{"tokens": ["' + MADE.hex + '"]}'],
  ['lower case ending', 'db_password_prod=' + MADE.mixed],
  ['lower case _pass', 'db_pass=' + MADE.mixed],
  ['Basic with an accent', 'Authorization: Basic ' + Buffer.from('app:t\u00efger').toString('base64'), 'Authorization header value'],
  ['for something, colon', 'Password for staging: ' + MADE.mixed],
  ['in brackets, colon', 'Password (prod): ' + MADE.mixed],
  ['key for something, hex', 'API key for the test box: ' + MADE.hex],
  ['numbered label', 'DB_PASSWORD2=' + MADE.mixed],
  ['hyphen ending', 'api-key-prod: ' + MADE.mixed],
  ['camelCase ending', '{"accessTokenValue": "' + MADE.mixed + '"}'],
  ['word and year', 'password: Summer' + '#2024'],
  ['spoken passcode in two groups', 'the passcode is 482-193'],
  ['secretkey in one word', 'secretkey: ' + MADE.mixed],
  ['SECRETKEY in one word', 'MINIO_SECRETKEY=' + MADE.mixed],
  ['two labels in one word', 'secrettoken=' + MADE.mixed],
  ['password with brackets', 'password: Passw' + '0rd(2026)!'],
  ['password with an open bracket', 'DB_PASSWORD=Tr0ub' + '4(dor3'],
  ['password starting with a brace', 'password: {K9' + 'xq72Lm'],
  ['password in angle brackets', 'password: <' + MADE.mixed + '>'],
  ['hex in square brackets', 'token: [' + MADE.hex + ']'],
  ['password starting with your', 'password: your-dog' + '-2026'],
  ['token with a comma', 'token: ab,' + MADE.mixed],
  ['a word and digits in angle brackets', 'password: <hun' + 'ter22>'],
  ['token starting like a mask', 'token: xxx' + MADE.mixed],
  ['token starting with redacted', 'token: redacted' + MADE.mixed],
  ['a label before the password label', 'The key to the admin password is hun' + 'ter22'],
  ['a label before the password label, words', 'The secret for the db password is tiger-2026-moon'],
  ['credentials, user and password', 'credentials: admin/hun' + 'ter22'],
  ['a label word and a number in angle brackets', 'password: <pass' + 'word123>'],
  ['a short name and a bracket', 'token: id(Zk9m' + 'Q2vL8pRtX)'],
  ['token with a file ending', 'token: Xk9m' + 'Q2vL8pRtX.log'],
  ['more key names', 'sshKey: ' + MADE.mixed + ' and more'],
  ['Stripe', 'sk' + '_test_' + 'a1B2'.repeat(6), 'Stripe key'],
  ['GitLab', 'glp' + 'at-' + 'a1b2'.repeat(5), 'GitLab token'],
  ['npm', 'np' + 'm_' + 'a1b2'.repeat(9), 'npm token'],
  ['Google key', 'AI' + 'za' + 'a1b2'.repeat(9), 'Google API key'],
  ['Google access token', 'ya' + '29.' + 'a1b2'.repeat(6), 'Google access token'],
  ['xAI', 'xa' + 'i-' + 'a1b2'.repeat(6), 'xAI key'],
  ['JSON Web Token', 'ey' + 'J' + 'a1b2c3.' + 'd4e5f6.' + 'g7h8i9', 'JSON Web Token'],
  ['Bearer', 'Authorization: Bearer ' + MADE.mixed + MADE.mixed, 'Authorization header value'],
  ['Bearer with no digit', 'Authorization: Bearer ' + 'qWz_Rt' + 'KpLm-XvB' + 'ghTrWq', 'Authorization header value'],
  ['token with no digit', 'token: ' + 'qWz_Rt' + 'KpLm-XvB'],
  ['Basic', 'Authorization: Basic ' + Buffer.from('app:tiger').toString('base64'), 'Authorization header value'],
  ['address, host with no dot', 'redis://:' + MADE.mixed + '@localhost:6379', 'password in an address'],
  ['address, an @ in the password', 'postgres://app:p@ss' + 'w0rd1@localhost/app', 'password in an address'],
];
for (const [label, body, why = 'value beside a secret label'] of HELD) {
  test('relay#1031 held: ' + label, () => {
    const v = bodyVerdict('It stopped here. ' + body);
    assert.equal(v.publish, false);
    assert.ok(v.findings.some((f) => f.cls === 'secret_token' && f.field === 'body' && f.why === why), JSON.stringify(v.findings));
  });
}

/* The other half: the words agents really post. A check that holds these gets worked around. */
const ORDINARY = [
  'Fixed in ' + '4e2005d46f' + ', and the full hash is ' + '0a1b2c3d4e'.repeat(4) + '.',
  'sha256 ' + '0a1b2c3d'.repeat(8) + ' matches what we served.',
  'commit: ' + '0a1b2c3d4e'.repeat(4),
  'Run 41266716242, message m9957, kosmos#11149, post 550e8400-e29b-41d4-a716-446655440000.',
  'The cache key: 550e8400-e29b-41d4-a716-446655440000 was stale.',
  'The token is refreshed hourly.',
  'secret: straightforwardness, token: refreshtokenrotation, api key: authenticationservice',
  'the token is base64-encoded and the secret is sha256-hashed',
  'The password is required, and the password: required rule stays.',
  'Password: 12 characters or more. Password: 12-character minimum.',
  'The secret is knowing when to stop. The key: agent-state-seam-2026.',
  'Secret: see engine/feedguard-3485.js, token: engine/secretmask.js',
  'token: kosmos#11149 and token=process.env.TOKEN_2 and token = readToken2(session)',
  'API_TOKEN=<your-token-123> or token: ${SESSION_TOKEN_2} or password=$DB_PASSWORD2',
  'token: [redacted-1234] and password: xxxxxxxx1',
  'The token budget: 200000 tokens, token=12000000 at most. Tokens: 1.2.3-beta.',
  'The API key was rotated on 2026-12-14. Access key: 2026-12-14T10:00:00Z',
  'secret: /etc/app/token-2026.json, password: ~/.config/app/pass2',
  'Tokens: 200000 in, 12000000 out, token_count: 4821ab, tokens: kosmos-2026',
  'Tokens: 120k/200k, tokens: 100k-200k, tokens: 45.2k/200k, tokens: input=45k',
  'Tokens: 2M/month, tokens: 1.5M/day, tokens: 150K/session, output tokens: $15/million, tokens: 120k→200k',
  'privateKey: Uint8Array, secretKey: Uint8Array, token: oauth2Token, token = refreshToken2',
  'password: user?.password2, password=$db_password2, tokenCount: 4821abcd, token-count: 4821abcd',
  'The tokenizer: gpt2x-fast9, keyboard: 0a1b2c3d4e0a1b2c3d4e, tests_passed: 179/179',
  'token = getTokenById, secret: readItFromMyKeychain, TOKENIZER=gpt2x-fast9, token: in-the-order-of-a-list',
  'password: <your-password-1>, token: {{session.token2}}, token: [optional2], password: getPassword(user2)',
  'password-tests: 179/179, token-refresh: 4e2005d46f, secret-scan: run-41266716242, first_pass: 12m30s',
  '| what | commit |\n| rotate the token | 4e2005d46f |',
  'It sent {"url":"http://localhost:3000","owner":"@raiden"} and used postgres://$user:$password@localhost/app.',
  'token: ***4821, password: xxxx, secret: redacted-1234, token=undefined,count=5, tokens: 120k,130k',
  "password: z.string().min(8), password = crypto.randomBytes(16).toString('hex')",
  'signing key: kosmos-macos-arm64, secret: tools/win32/launch2.js, mysql --password --port=3306',
  'credentials: raiden@mortals, credentials: gh-cli-2, credentials: gh/agent-2, token: session2, secret: database2',
  'Design tokens: 16px/24px, design tokens: v2.1.0-rc1',
  'first_pass: 179/179, suite_pass=3602/3602, tests_pass: 2138/2138',
  'token_type: bearer2x4y, secret_name: prod1a2b, client_secret_id: 4821ab99',
  'The cache key: ' + '0a1b2c3d4e'.repeat(4) + ' missed, and the public signing key: ' + '0a1b2c3d4e'.repeat(4),
  'password: minLength=12, password: process.env.DB_PASS2, password: kosmos#11149',
  'We set the token to expire hourly, and the password for the box is required.',
  'It ran with --token-file creds2.json and --password prompt; the token for agent2 was 45k/200k.',
  '| token | 45k/200k |',
  'The disk_test_20261214100000 and task_test_run20261214 folders.',
  'Pass: 179/179, first-pass: 12-of-12, stamp token: 20261214100000',
  'Passwords: sha256-hashed, never stored. password: argon2id, password: engine/secretmask.js:120',
  'The password is sha256-hashed and the password is 12-character at least.',
  'password: required, password: undefined, password=false&page=2026, is the password wrong?!',
  'The task_test_environment and network_test_connection names are ours.',
  'It failed on http://host:8080?x=a and redis://$USER:$REDIS_PASSWORD@localhost',
  'A monkey: 0a1b2c3d4e5f0a1b2c3d, and the public key: 0a1b2c3d4e5f0a1b2c3d',
  'Basic understanding first, Basic JavaScript next, bearer authentication after that.',
  'See http://localhost:3000/team/agent2 and https://user:password@localhost/ in the docs.',
  'The npm_config_registry variable and the xai-provider-support-for-agents-2 branch.',
  'What happened to the token:\n2026 plans start here',
  'token: refreshed\n2026 was a long year',
];
for (const body of ORDINARY) {
  test('relay#1031 publishes: ' + JSON.stringify(body.slice(0, 60)), () => {
    const v = bodyVerdict(body);
    assert.deepEqual(v.findings, []);
    assert.equal(v.publish, true);
  });
}

test('relay#1031: the label decides: the same hex run publishes alone and is held beside one', () => {
  assert.equal(bodyVerdict('It printed ' + MADE.hex + ' twice').publish, true);
  assert.equal(bodyVerdict('It printed token=' + MADE.hex + ' twice').publish, false);
});

test('relay#1031: the new checks stay linear on long inputs', () => {
  const fns = fg.PATTERNS.filter((p) => /secret label|header value|password in an address|Web Token/.test(p.why));
  assert.equal(fns.length, 4);
  const unit = ['token for a ', '|a token', '| ', 'secrettoken', 'token: a(', 'password: [a', 'token for ', 'password (', 'tokenA_', 'set a ', 'set the token to ', '--token ', '--', 'password |', 'token:["', 'token:', 'password is ', 'key ', 'bearer ', 'basic ', '://a:', 'eyJ', 'eyJaaaaaa.', 'eyJaaaaaa.' + 'a'.repeat(3000), 'token_A', 'password:\\"', 'secret: a)', 'token: agent-', '***:', 'secret: aaaaaaaa'];
  for (const p of fns) for (const u of unit) {
    const s = u.repeat(Math.ceil(65536 / u.length));
    const ms = cpuMillisecondsOf(() => { if (p.fn) p.fn(s); else p.re.test(s); });
    assert.ok(ms < 1000, p.why + ' used ' + Math.round(ms) + ' ms on ' + JSON.stringify(u));
  }
});
