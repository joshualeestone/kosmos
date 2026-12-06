'use strict';

/**
 * kosmos#7116 slice 4, the Mac half: what this Mac's se-p256 admin key may sign for escrowd's roster, and the signing.
 *
 * escrowd's roster of company admins and its reviewer registry (kosmos-relay coordinator/src/roster.rs, plan
 * .claude/plans/reviewpage-5686.md) accept two admin key types. The console page signs with a passkey
 * (`webauthn-p256`); this file is the `se-p256` side, a key in this Mac's Secure Enclave held by native-se/main.swift
 * (`kosmos-se`). The plan's rule for every client ("What a client signs"): build the tagged bytes yourself, or fully
 * DECODE bytes you were given and check the tag is the action the person chose; show the decoded target; compute the
 * challenge yourself; never sign a hash, a challenge or an opaque blob from the coordinator. So:
 *   - prepare(action, bytes) decodes under THAT action's tag only (another action's bytes refuse, as do short,
 *     malformed or trailing bytes) and returns what a screen must show: `shown` (the decoded text, escaped, with
 *     `unusual`; never the raw `decoded` strings; the generation and the reviewer flags, which are not text, are
 *     read from `decoded`) and, for an admin add or a reviewer enrolment, the fingerprint computed here from the
 *     decoded bytes;
 *   - sign(prepared, opts) takes ONLY an object prepare() returned, and signs the copy of the bytes it holds, so what
 *     is signed is what the screen was shown. It hands that RAW message to kosmos-se (Apple's message mode, which
 *     is what verify_se checks). No digest ever crosses into the signer, and the signature is checked against the
 *     key before it is returned.
 * kosmos-se keeps its own tag list as a second fence; engine/seadmin-7116.test.js pins it to SIGNED below.
 *
 * The byte layouts are the page's (kosmos-relay console-bundle/roster-bytes.js), matched by the relay's pinned
 * vectors (test-support/escrowd-roster-vectors.json, copied from kosmos-relay e094b8bed console-bundle/vectors.json;
 * a Rust test and the page's test check the same file). Raw tag, then every field a u32 big-endian length and bytes.
 *
 * Not here yet, each named so nobody reads this file as the whole client:
 *   - devkeyhist-revoke. Its layout is agreed on #7116 (comment 6515728359), but escrowd has no encoder or pinned
 *     vector for it yet. It joins SIGNED, and kosmos-se's list, with that vector. (devkeyhist-enrol is here: #7116
 *     step 2, against the vector pinned on kosmos-relay sealkey-8733, comment 7016119703.)
 *   - the local signed-item log and the 4 h no-fresh-head alarm, and checking a signed roster head against this
 *     Mac's own challenge (the plan's head-read rules).
 *   - shipping kosmos-se in the app bundle and any caller. Nothing outside the test calls this file yet.
 *   - choosing the helper. runHelper runs the path it is given; the bundle slice must resolve kosmos-se itself
 *     (the signed app's own copy), never take the path from anything a page or the coordinator supplies.
 * A key's access control is fixed when the key is made, so createKey makes a `presence` key (Touch ID or password on
 * every signature) unless told otherwise; see native-se/main.swift for what is and is not measured about that.
 */

const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const TAGS = {
  change: 'kosmos-escrowd-roster-change v1',
  cancel: 'kosmos-escrowd-roster-cancel v1',
  reviewerEnrol: 'kosmos-escrowd-reviewer-enrol v1',
  reviewerRevoke: 'kosmos-escrowd-reviewer-revoke v1',
  adminFingerprint: 'kosmos-escrowd-admin-fingerprint v1',
  reviewerFingerprint: 'kosmos-escrowd-reviewer-fingerprint v1',
  // kosmos#7116 step 2: two admins (the inviter among them) and the Mac's own key K enrol K in escrowd's device-key
  // history. The tag and layout are escrowd's (roster.rs encode_devkey_enrol), pinned by the vector.
  devkeyEnrol: 'kosmos-escrowd-devkeyhist-enrol v1',
  // A hash input, never signed: what the member's Mac and each admin's screen show for K (engine/devkeyenrol.js).
  devkeyFingerprint: 'kosmos-escrowd-devkey-fingerprint v1',
  // kosmos#8819 (#8764): one admin starts a hand-over of a leaving member's agents to a successor; escrowd then signs the
  // record the leaving computer checks. The tag and layout are escrowd's (roster.rs encode_handover_start), pinned by the
  // vector in engine/handoversign-8819.test.js.
  handoverStart: 'kosmos-escrowd-handover-start v1',
};
// The tags an admin key signs. Fingerprint tags are hash inputs, never signed.
const SIGNED = ['change', 'cancel', 'reviewerEnrol', 'reviewerRevoke', 'devkeyEnrol', 'handoverStart'];
// kosmos#8819: as escrowd's handoverrec.rs (MAX_AGENTS, MAX_AGENT_BYTES) and kosmos-relay handover.rs agent_name_ok.
const HANDOVER_MAX_AGENTS = 50;
const HANDOVER_NAME = /^[A-Za-z0-9._-]{1,64}$/;
const KEY_TYPES = ['se-p256', 'webauthn-p256'];
const CANCEL_KINDS = ['roster-change', 'reviewer-enrol'];
const HELPER_TIMEOUT_MS = 120000;

function utf8(s) {
  if (typeof s !== 'string') throw new Error('a text field is a string');
  return Buffer.from(s, 'utf8');
}
const fatalUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function field(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new Error('a field is bytes');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(bytes.length);
  return Buffer.concat([len, bytes]);
}
function generationBytes(generation) {
  if (!/^\d+$/.test(String(generation))) throw new Error('the generation is not a whole number');
  const g = BigInt(generation);
  if (g >= 1n << 64n) throw new Error('the generation is out of range');
  const out = Buffer.alloc(8);
  out.writeBigUInt64BE(g);
  return out;
}
function flagByte(b) {
  if (typeof b !== 'boolean') throw new Error('a flag is true or false');
  return Buffer.of(b ? 1 : 0);
}
function key(k) {
  if (!(k instanceof Uint8Array) || k.length !== 65 || k[0] !== 4) throw new Error('a key is 65 bytes of uncompressed SEC1');
  return k;
}

function encodeChange(org, generation, change, nonce) {
  const parts = [utf8(TAGS.change), field(utf8(org)), field(generationBytes(generation))];
  if (change.kind === 'add') {
    const a = change.admin;
    parts.push(field(utf8('add')), field(utf8(a.adminId)), field(utf8(a.personId)), field(utf8(a.keyType)),
      field(key(a.key)), field(a.credentialId));
  } else if (change.kind === 'remove') {
    if (change.keyHash.length !== 32) throw new Error('a key hash is 32 bytes');
    parts.push(field(utf8('remove')), field(utf8(change.adminId)), field(change.keyHash));
  } else {
    throw new Error('a change is an add or a remove');
  }
  parts.push(field(nonce));
  return Buffer.concat(parts);
}
function encodeCancel(org, kind, id) {
  if (!CANCEL_KINDS.includes(kind)) throw new Error('not a thing that can be cancelled');
  return Buffer.concat([utf8(TAGS.cancel), field(utf8(org)), field(utf8(kind)), field(id)]);
}
function encodeReviewerEnrol(org, generation, r, nonce) {
  return Buffer.concat([utf8(TAGS.reviewerEnrol), field(utf8(org)), field(generationBytes(generation)),
    field(utf8(r.reviewer)), field(r.credentialId), field(key(r.key)), field(flagByte(r.be)), field(flagByte(r.bs)),
    field(nonce)]);
}
function raw32(b, what) {
  if (!(b instanceof Uint8Array) || b.length !== 32) throw new Error(what + ' is 32 bytes');
  return b;
}
/* kosmos#7116 step 2, as roster.rs encode_devkey_enrol: K is the raw 32-byte Ed25519 key (engine/backupdevicekey.js),
   code_hash and join_tag come from the inviter's join code (engine/devkeyenrol.js), escrowd only binds them. */
function encodeDevkeyEnrol(org, member, k, codeHash, joinTag, inviterAdminId, generation, nonce) {
  return Buffer.concat([utf8(TAGS.devkeyEnrol), field(utf8(org)), field(utf8(member)), field(raw32(k, 'a Mac key')),
    field(raw32(codeHash, 'a code hash')), field(raw32(joinTag, 'a join tag')), field(utf8(inviterAdminId)),
    field(generationBytes(generation)), field(nonce)]);
}
/* kosmos#8819, as roster.rs encode_handover_start: org, hand-over id, from, to (account ids), the agents as a u32
   big-endian count then each name, the roster generation, the nonce. */
function encodeHandoverStart(org, id, from, to, agents, generation, nonce) {
  if (!Array.isArray(agents)) throw new Error('the agents are a list');
  const count = Buffer.alloc(4); count.writeUInt32BE(agents.length);
  return Buffer.concat([utf8(TAGS.handoverStart), field(utf8(org)), field(utf8(id)), field(utf8(from)), field(utf8(to)),
    field(count), ...agents.map((a) => field(utf8(a))), field(generationBytes(generation)), field(nonce)]);
}
function encodeReviewerRevoke(org, credentialId) {
  return Buffer.concat([utf8(TAGS.reviewerRevoke), field(utf8(org)), field(credentialId)]);
}

// Reads the fields after a tag. Another action's tag, anything short, malformed or left over refuses.
class Reader {
  constructor(bytes, tag) {
    if (!(bytes instanceof Uint8Array)) throw new Error('the bytes to sign are bytes');
    const t = utf8(tag);
    if (bytes.length < t.length || !t.equals(Buffer.from(bytes.subarray(0, t.length)))) {
      throw new Error('these bytes are for a different action');
    }
    this.bytes = Buffer.from(bytes); this.at = t.length;
  }
  take() {
    if (this.at + 4 > this.bytes.length) throw new Error('the bytes end early');
    const len = this.bytes.readUInt32BE(this.at);
    this.at += 4;
    if (this.at + len > this.bytes.length) throw new Error('the bytes end early');
    const out = Buffer.from(this.bytes.subarray(this.at, this.at + len));
    this.at += len;
    return out;
  }
  text() { return fatalUtf8.decode(this.take()); }
  generation() {
    const b = this.take();
    if (b.length !== 8) throw new Error('the generation is the wrong length');
    return b.readBigUInt64BE(0);
  }
  flag() {
    const b = this.take();
    if (b.length !== 1 || b[0] > 1) throw new Error('a flag is one byte, 0 or 1');
    return b[0] === 1;
  }
  // Shape only, as the console page: whether the point is on the curve, and whether escrowd will take the flags, is
  // escrowd's check (roster.rs), so a fingerprint shown here can describe a key escrowd then refuses.
  key() { return key(this.take()); }
  end() { if (this.at !== this.bytes.length) throw new Error('there are bytes left over'); }
}

function decodeChange(bytes) {
  const r = new Reader(bytes, TAGS.change);
  const org = r.text(), generation = r.generation(), kind = r.text();
  let change;
  if (kind === 'add') {
    const admin = { adminId: r.text(), personId: r.text(), keyType: r.text(), key: r.key(), credentialId: r.take() };
    if (!KEY_TYPES.includes(admin.keyType)) throw new Error('not a key type');
    if ((admin.keyType === 'webauthn-p256') !== (admin.credentialId.length > 0)) {
      throw new Error('a passkey has a credential id, and only a passkey does');
    }
    change = { kind, admin };
  } else if (kind === 'remove') {
    change = { kind, adminId: r.text(), keyHash: r.take() };
    if (change.keyHash.length !== 32) throw new Error('a key hash is 32 bytes');
  } else {
    throw new Error('a change is an add or a remove');
  }
  const nonce = r.take();
  r.end();
  return { org, generation, change, nonce };
}
function decodeCancel(bytes) {
  const r = new Reader(bytes, TAGS.cancel);
  const org = r.text(), kind = r.text(), id = r.take();
  r.end();
  if (!CANCEL_KINDS.includes(kind)) throw new Error('not a thing that can be cancelled');
  return { org, kind, id };
}
function decodeReviewerEnrol(bytes) {
  const r = new Reader(bytes, TAGS.reviewerEnrol);
  const out = { org: r.text(), generation: r.generation(), reviewer: r.text(), credentialId: r.take(), key: r.key(),
    be: r.flag(), bs: r.flag(), nonce: r.take() };
  r.end();
  return out;
}
function decodeDevkeyEnrol(bytes) {
  const r = new Reader(bytes, TAGS.devkeyEnrol);
  const out = { org: r.text(), member: r.text(), key: r.take(), codeHash: r.take(), joinTag: r.take(),
    inviterAdminId: r.text(), generation: r.generation(), nonce: r.take() };
  r.end();
  for (const [k, what] of [['key', 'a Mac key'], ['codeHash', 'a code hash'], ['joinTag', 'a join tag']]) raw32(out[k], what);
  // Review 3: an enrolment names a company, a member and the admin who invited them; an empty one is no enrolment (and an
  // empty inviter would let any admin sign it as "second" with nothing checked).
  for (const [k, what] of [['org', 'company'], ['member', 'member'], ['inviterAdminId', 'inviting admin']]) {
    if (!out[k]) throw new Error('an enrolment must name its ' + what);
  }
  return out;
}
function decodeHandoverStart(bytes) {
  const r = new Reader(bytes, TAGS.handoverStart);
  const out = { org: r.text(), id: r.text(), from: r.text(), to: r.text() };
  const c = r.take();
  if (c.length !== 4) throw new Error('the agent count is the wrong length');
  const n = c.readUInt32BE(0);
  if (n < 1 || n > HANDOVER_MAX_AGENTS) throw new Error('a hand-over names between 1 and ' + HANDOVER_MAX_AGENTS + ' agents');
  out.agents = [];
  for (let i = 0; i < n; i++) out.agents.push(r.text());
  out.generation = r.generation();
  out.nonce = r.take();
  r.end();
  for (const [k, what] of [['org', 'company'], ['id', 'hand-over'], ['from', 'leaving member'], ['to', 'successor']]) {
    if (!out[k]) throw new Error('a hand-over must name its ' + what);
  }
  if (out.from === out.to) throw new Error('a hand-over goes from one member to another');
  if (!out.agents.every((a) => HANDOVER_NAME.test(a))) throw new Error('a hand-over names agents by their machine names');
  return out;
}
function decodeReviewerRevoke(bytes) {
  const r = new Reader(bytes, TAGS.reviewerRevoke);
  const out = { org: r.text(), credentialId: r.take() };
  r.end();
  return out;
}

const sha256 = (b) => crypto.createHash('sha256').update(b).digest();

function adminFingerprint(org, a) {
  return sha256(Buffer.concat([utf8(TAGS.adminFingerprint), field(utf8(org)), field(utf8(a.adminId)),
    field(utf8(a.personId)), field(utf8(a.keyType)), field(key(a.key)), field(a.credentialId)])).subarray(0, 16);
}
function reviewerFingerprint(org, r) {
  return sha256(Buffer.concat([utf8(TAGS.reviewerFingerprint), field(utf8(org)), field(utf8(r.reviewer)),
    field(r.credentialId), field(key(r.key)), field(flagByte(r.be)), field(flagByte(r.bs))])).subarray(0, 16);
}
/* kosmos#7116 step 2: K's fingerprint, the four groups of 8 hex the member's Mac and each admin's screen show, so a
   person can compare them (Kitty's 10-30 design, comment 6515728359). Bound to the org and member, as the admin and
   reviewer fingerprints are bound to their org, so one Mac key enrolled for two members reads differently for each. */
function devkeyFingerprint(org, member, k) {
  return sha256(Buffer.concat([utf8(TAGS.devkeyFingerprint), field(utf8(org)), field(utf8(member)),
    field(raw32(k, 'a Mac key'))])).subarray(0, 16);
}
function fingerprintDisplay(fp) {
  const h = Buffer.from(fp).toString('hex');
  return [h.slice(0, 8), h.slice(8, 16), h.slice(16, 24), h.slice(24, 32)].join(' ');
}

/* kosmos#7892 (round-8 WARNING 1 of #7116): decoded text goes on the screen that asks a person to sign, and the only
   check on it is valid UTF-8, so a hostile coordinator could make two orgs or admins look alike. shownText() is what
   the screen shows instead of the raw string:
   - every control, format (bidi overrides and isolates, zero-width characters, the BOM, the soft hyphen; the one
     exception is a joiner that spells a word, below), line or paragraph separator, private-use or unassigned code
     point, every default-ignorable code point (variation selectors, the combining grapheme joiner, the Hangul fillers:
     invisible marks and letters), the characters that draw as a blank or a box (U+2800 braille blank, U+FFFC object
     replacement, U+FFFD replacement), and every space other than U+0020, is written as \u{XXXX}, and the text is
     marked unusual;
   - text that changes under NFC, or a letter or digit that changes under NFKC, is marked unusual: "Cafe" with a
     combining accent looks like "Café" with a precomposed one, and fullwidth "ＡBC" like "ABC" (symbols and
     punctuation, such as "™" or the fullwidth brackets of "（株）", are left alone: they are ordinary in names);
   - more than two combining marks in a row mark it unusual (a stack can hide or imitate a letter), and so does an
     enclosing mark, an overlay mark (U+0334 to U+0338, U+20D2, U+20D3, U+20D8 to U+20DA, U+20E5, U+20E6, U+20EA,
     U+20EB: "o" with U+0338 draws like "ø"), or a mark with no letter under it (at the start, or after anything that
     is not a letter or a mark);
   - a space at the start or end, or a second space in a row, is written as \u{0020} and marks it unusual;
   - a backslash is written as \\, so a name that spells "\u{202E}" in plain letters cannot pass for an escaped one;
   - letters or digits from more than one script (Latin with Cyrillic or Greek, say, or Devanagari zeros in "Google")
     are left as they are but mark the text unusual, since look-alike letters are the other way to fake a name. Han,
     Hiragana, Katakana and Hangul count as one, and Latin with them is not marked ("NTTデータ", "Kosmos 株式会社" are
     ordinary company names); both are pinned by tests.
   `unusual` means "look closer", not "suspicious", and it is not rare: it is cautious, so ordinary names carry it too
   (an emoji with its variation selector, which is escaped; a superscript, a circled number or a Roman-numeral
   character; half-width katakana; decomposed Hangul; a mark after a hyphen or a digit). `unusual: false` does NOT mean
   a name cannot imitate another. A name written wholly in one script that looks like another (all-Cyrillic "АВС" for
   Latin "ABC") is not marked, nor are dash and slash look-alikes, nor two scripts that are both off SCRIPTS (each
   counts as "other"), nor look-alikes inside Japanese (Katakana エ and Han 工). \p{Cs} cannot arrive through prepare (the
   decoder refuses ill-formed UTF-8); it is in ESCAPED for any other caller. For an admin add or a reviewer enrolment
   the fingerprint is the defence; for an org name on a cancel or a revoke nothing here is. */
const ESCAPED = /[\p{Cs}\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800\uFFFC\uFFFD]|(?! )\p{Zs}/u;
const SCRIPTS = ['Latin', 'Cyrillic', 'Greek', 'Armenian', 'Cherokee', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Arabic',
  'Hebrew', 'Devanagari', 'Thai'].map((name) => [name, new RegExp('\\p{Script=' + name + '}', 'u')]);
function scriptOf(ch) {
  // Letters and digits only. A Common or Inherited one (the Japanese long-vowel mark, the Arabic tatweel, the ASCII
  // digits) belongs to no one script.
  if (!/[\p{L}\p{Nd}]/u.test(ch) || /[\p{Script=Common}\p{Script=Inherited}]/u.test(ch)) return null;
  const hit = SCRIPTS.find(([, re]) => re.test(ch));
  return hit ? hit[0] : 'other';
}
// kosmos#7892: Persian, Arabic-script and Indic words use the zero-width non-joiner and joiner as spelling (Persian
// "mi" + U+200C + "khaham", Hindi half forms). One of them is kept as it is, and does not mark the text, only where it
// can change how the word looks, after IDNA's ContextJ rule (RFC 5892 A.1 and A.2): a ZWJ or ZWNJ straight after a
// virama, with a letter of the virama's script before it and after the joiner; or a ZWNJ between an Arabic letter that
// joins forward and one that joins back (harakat may sit before the ZWNJ, not after it). Anywhere else it is escaped
// and marked as before: after an alef or a tatweel, between letters that join anyway, in Indic text with no virama, in
// a Latin name, between two scripts. The scripts are deliberately partial: Tamil is left out (no half forms), as are
// Syriac, Mongolian, N'Ko, Thaana and the rest; which joiner each kept script keeps is set in VIRAMAS below. Known
// residuals, allowed by ContextJ and not marked here: for a letter with no half form (Devanagari nga), a ZWJ after its
// virama looks the same as no joiner; a ZWNJ looks the same as no joiner in a pair that never forms a conjunct; a
// joiner before or after an independent vowel or another non-consonant letter of the script (Devanagari A, Om) cannot
// form a conjunct, and is kept anyway (restricting it needs a per-script consonant table); and a font that draws no
// conjunct shows the spellings alike. Known false positives (marked, never hidden): a nukta before the virama, Bengali
// ya-phala (ra, ZWJ, virama, ya), a chillu at the end of a word, and a mark after the ZWNJ. Which joiner a script
// keeps: both where it has productive half forms or chillus (Devanagari, Bengali, Gujarati, Malayalam); only the ZWNJ
// where a ZWJ after the virama has almost no half form to ask for (Gurmukhi, Oriya, Telugu, Kannada); only the ZWJ in
// Sinhala (a conjunct forms only on ZWJ).
const VIRAMAS = [['Devanagari', '\u094D'], ['Bengali', '\u09CD'], ['Gurmukhi', '\u0A4D', 'zwnj'], ['Gujarati', '\u0ACD'],
  ['Oriya', '\u0B4D', 'zwnj'], ['Telugu', '\u0C4D', 'zwnj'], ['Kannada', '\u0CCD', 'zwnj'], ['Malayalam', '\u0D4D'],
  ['Sinhala', '\u0DCA', 'zwj']]
  .map(([name, v, only]) => [new RegExp('^\\p{Script=' + name + '}$', 'u'), v, only]);
// Arabic letters by Joining_Type (Unicode ArabicShaping.txt): R joins only to the letter before it, U to neither; every
// other Arabic letter here is D (both ways). Only these ranges count; anything else is not an Arabic joining letter.
// The tatweel (U+0640, Joining_Type C) and the superscript alef (U+0670, T) are inside the ranges and are excluded.
const ARABIC_R = new Set([
  ...'\u0622\u0623\u0624\u0625\u0627\u0629\u062F\u0630\u0631\u0632\u0648',
  ...'\u0671\u0672\u0673\u0675\u0676\u0677',
  ...Array.from({ length: 0x0699 - 0x0688 + 1 }, (_, k) => String.fromCodePoint(0x0688 + k)),
  ...'\u06C0\u06C3\u06C4\u06C5\u06C6\u06C7\u06C8\u06C9\u06CA\u06CB\u06CD\u06CF\u06D2\u06D3\u06D5\u06EE\u06EF',
  ...'\u0759\u075A\u075B\u076B\u076C\u0771\u0773\u0774\u0778\u0779']);
const ARABIC_U = new Set(['\u0621', '\u0674']);
const arabicLetter = (c) => !!c && c !== '\u0640' && c !== '\u0670'
  && /^[\u0620-\u064A\u066E-\u06D3\u06D5\u06EE\u06EF\u06FA-\u06FC\u06FF\u0750-\u077F]$/u.test(c);
const joinsBack = (c) => arabicLetter(c) && !ARABIC_U.has(c);                 // R or D
const joinsForward = (c) => joinsBack(c) && !ARABIC_R.has(c);                 // D
function joinerInWord(chars, i) {
  const prev = chars[i - 1], next = chars[i + 1];
  if (!prev || !next) return false;
  const viramaOf = VIRAMAS.find(([, v]) => v === prev);
  if (viramaOf) {
    const [re, , only] = viramaOf, base = chars[i - 2];
    if (only === 'zwj' && chars[i] !== '\u200D') return false;
    if (only === 'zwnj' && chars[i] !== '\u200C') return false;
    return !!base && /\p{L}/u.test(base) && re.test(base) && /\p{L}/u.test(next) && re.test(next);
  }
  if (chars[i] !== '\u200C') return false;
  let b = i - 1;
  while (b >= 0 && /^[\u064B-\u065F\u0670]$/u.test(chars[b])) b -= 1;   // harakat (Joining_Type T)
  return joinsForward(chars[b]) && joinsBack(next);
}
function shownText(s) {
  let text = '';
  let unusual = s !== s.normalize('NFC')
    || [...s].some((c) => /[\p{L}\p{N}]/u.test(c) && c !== c.normalize('NFKC'))
    || /\p{M}{3}|\p{Me}|[\u0334-\u0338\u20D2\u20D3\u20D8-\u20DA\u20E5\u20E6\u20EA\u20EB]|(?:^|[^\p{L}\p{M}])\p{M}/u.test(s);
  const scripts = new Set();
  const chars = [...s];
  chars.forEach((ch, i) => {
    if (ch === ' ' && (i === 0 || i === chars.length - 1 || chars[i - 1] === ' ')) {
      text += '\\u{0020}'; unusual = true; return;
    }
    if (ch === '\\') { text += '\\\\'; return; }
    if ((ch === '\u200C' || ch === '\u200D') && joinerInWord(chars, i)) { text += ch; return; }   // kosmos#7892
    if (ESCAPED.test(ch)) {
      text += '\\u{' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + '}'; unusual = true; return;
    }
    const sc = scriptOf(ch);
    if (sc) scripts.add(sc);
    text += ch;
  });
  // Japanese and Korean write Han, Hiragana, Katakana and Hangul together, and with Latin; none of that alone is a
  // look-alike. Any other pair of scripts is.
  const CJK = ['Han', 'Hiragana', 'Katakana', 'Hangul'];
  const groups = new Set([...scripts].map((x) => (CJK.includes(x) ? 'CJK' : x)));
  if (groups.has('CJK') && groups.has('Latin')) groups.delete('Latin');
  if (groups.size > 1) unusual = true;
  return { text, unusual };
}
// Every string in a decoded action, as shownText() writes it; bytes and other values are left out (the screen shows
// those as hex or fingerprints). `unusual` is true when any one string is.
function shownFields(decoded) {
  let unusual = false;
  const walk = (v) => {
    if (typeof v === 'string') { const s = shownText(v); unusual = unusual || s.unusual; return s.text; }
    // An array keeps only its text items, so its indices can differ from decoded's; no decoder returns one today.
    if (Array.isArray(v)) return Object.freeze(v.map(walk).filter((w) => w !== undefined));
    if (v && typeof v === 'object' && !(v instanceof Uint8Array)) {
      const out = {};
      for (const [k, x] of Object.entries(v)) { const w = walk(x); if (w !== undefined) out[k] = w; }
      return Object.freeze(out);
    }
    return undefined;
  };
  const fields = walk(decoded);
  return { fields, unusual };
}

const DECODERS = { change: decodeChange, cancel: decodeCancel, reviewerEnrol: decodeReviewerEnrol,
  reviewerRevoke: decodeReviewerRevoke, devkeyEnrol: decodeDevkeyEnrol, handoverStart: decodeHandoverStart };

// The objects prepare() made, each with its own copy of the bytes. sign() takes nothing else.
const PREPARED = new WeakMap();

/** Decode `bytes` as `action` (refusing anything else) and say what a screen must show before the person signs.
 * kosmos#7116 step 2, devkeyEnrol only: `opts.joinCode` (16 bytes) is the inviting admin's own copy of the join code,
 * held on this device since the invite. Given, the code's hash and the join tag must recompute from it and from the
 * decoded org, member and K, or prepare refuses: that check is what stops a coordinator showing its own K to the
 * inviter. Not given (the second admin, who never holds the code), `inviterChecked` is false, and the screen must not
 * say the key was checked. */
function prepare(action, bytes, opts = {}) {
  if (!SIGNED.includes(action)) throw new Error('not an action an admin key signs');
  if (!(bytes instanceof Uint8Array)) throw new Error('the bytes to sign are bytes');
  const message = Buffer.from(bytes);
  const decoded = DECODERS[action](message);
  let fingerprint = null;
  if (action === 'change' && decoded.change.kind === 'add') {
    fingerprint = fingerprintDisplay(adminFingerprint(decoded.org, decoded.change.admin));
  } else if (action === 'reviewerEnrol') {
    fingerprint = fingerprintDisplay(reviewerFingerprint(decoded.org, decoded));
  } else if (action === 'devkeyEnrol') {
    fingerprint = fingerprintDisplay(devkeyFingerprint(decoded.org, decoded.member, decoded.key));
  }
  let inviterChecked = false;
  // Review 3: a join code belongs to an enrolment only; wired to another action it is a caller's mistake, said at once.
  if (action !== 'devkeyEnrol' && opts && opts.joinCode !== undefined) throw new Error('a join code goes only with an enrolment');
  if (action === 'devkeyEnrol' && opts && opts.joinCode !== undefined) {
    const dk = require('./devkeyenrol');
    if (!dk.matchesJoinCode(opts.joinCode, decoded)) {
      throw new Error('this join code does not match that enrolment: the key, member or company is not the one you invited');
    }
    inviterChecked = true;
  }
  const shown = shownFields(decoded);   // #7892: what the screen shows in place of the raw strings
  const prepared = Object.freeze(Object.defineProperties({ action, fingerprint, challenge: sha256(message).toString('hex'),
    shown: shown.fields, unusual: shown.unusual, ...(action === 'devkeyEnrol' ? { inviterChecked } : {}) }, {
    // Read fresh from the held copy every time, so nothing a caller does to one read changes the next.
    decoded: { get: () => DECODERS[action](Buffer.from(message)), enumerable: true },
  }));
  PREPARED.set(prepared, message);
  return prepared;
}

/* kosmos#7892: what a screen may say when kosmos-se fails. A child-process error's message carries the helper's
   path, its argv and its stderr, so it is never passed on. kosmos-se writes one line, "kosmos-se: <why>", and every
   literal <why> it can write is listed here (seadmin-7116.test.js holds this list to native-se/main.swift, and fails
   on any fail() whose argument is not a literal, a ternary of two literals, or `usage`); a line not on it, or no
   line, becomes the generic sentence, its usage line included. The one <why> with a variable tail (the Enclave's own
   description after "refused to make a key") is matched by its fixed start, and only the fixed start is shown. A
   person cancelling Touch ID also reads "the Secure Enclave refused to sign": the screen cannot tell that from a
   fault. */
const HELPER_SAYS = [
  'cannot read the key file', 'the key file is not a plain file', 'the key file belongs to someone else',
  'the key file is readable by others (it must be 0600)', "this Mac's Secure Enclave cannot open that key file",
  'the message is too long to be an escrowd action', 'this Mac has no Secure Enclave',
  'cannot make the access control for a presence key', 'the key file already exists', 'cannot create the key file',
  'cannot write the key file', 'refusing to sign bytes that are not an escrowd admin action',
  'the Secure Enclave refused to sign', 'the key file holds a different key from the enrolled one',
];
const HELPER_SAYS_PREFIX = ['the Secure Enclave refused to make a key'];
const HELPER_GENERIC = 'the admin key helper failed';
function helperSentence(stderr) {
  const line = String(stderr || '').split('\n').find((l) => l.startsWith('kosmos-se: '));
  const why = line ? line.slice('kosmos-se: '.length).trim() : '';
  if (HELPER_SAYS.includes(why)) return why;
  return HELPER_SAYS_PREFIX.find((p) => why.startsWith(p + ' (') || why === p) || HELPER_GENERIC;
}

// Async (#7892): a presence key's signature waits on the person, so the board's event loop must not.
function runHelper(helper, args, input) {
  if (typeof helper !== 'string' || !helper) return Promise.reject(new Error('no kosmos-se helper was named'));
  return new Promise((resolve, reject) => {
    let child;
    // An invalid argument (a NUL in a path, say) makes execFile THROW, and its message carries the argument: generic.
    try { child = execFile(helper, args, { timeout: HELPER_TIMEOUT_MS, encoding: 'buffer', maxBuffer: 1 << 16 },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout.toString('utf8').trim());
        // Over maxBuffer: on Node 26.8.1 on this Mac `killed` was unset here (measured 11-03; other versions may
        // differ), so this reaches the generic sentence either way; the check keeps it from reading as a timeout on a
        // runtime that does set `killed`.
        if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return reject(new Error(HELPER_GENERIC));
        if (err.killed) return reject(new Error('kosmos-se did not finish in time (a presence key waits for the person)'));
        if (err.code === 'ENOENT') return reject(new Error('the admin key helper is not installed'));
        if (err.code === 'EACCES') return reject(new Error('the admin key helper cannot be run'));
        reject(new Error(helperSentence(stderr)));
      }); } catch { return reject(new Error(HELPER_GENERIC)); }
    // No stdin when the spawn itself failed (EMFILE, say): the callback reports it.
    if (!child.stdin) return;
    child.stdin.on('error', () => {});   // a helper that exits before reading its input is reported by its exit
    child.stdin.end(input || Buffer.alloc(0));
  });
}
function hexOf(out, what) {
  if (!/^([0-9a-f]{2})+$/.test(out)) throw new Error(`kosmos-se did not print a ${what}`);
  return Buffer.from(out, 'hex');
}

/**
 * Make this Mac's Secure Enclave admin key; returns its 65-byte public key. Refuses if keyFile exists. `presence:
 * false` makes a key any program running as this user can sign with; it exists for tests, where nobody can answer.
 */
async function createKey({ helper, keyFile, presence = true }) {
  return key(hexOf(await runHelper(helper, ['create', keyFile, presence === false ? 'none' : 'presence']), 'public key'));
}
async function publicKey({ helper, keyFile }) {
  return key(hexOf(await runHelper(helper, ['pub', keyFile]), 'public key'));
}

/**
 * Sign what prepare() decoded and showed, with the Enclave key; returns the DER signature escrowd's verify_se takes,
 * except for a devkeyEnrol, which returns { adminId, sig: DER } (kosmos#7116 step 2: the id the inviter rule checked).
 * `expectedKey` is the 65-byte public key this Mac enrolled as its admin key; a key file holding any other refuses.
 */
// #7892: one signature at a time. Each raises its own Touch ID prompt, which names only the KIND of action, so two in
// flight would leave the person unable to tell which prompt approves which change. Every sign waits for the last.
let signQueue = Promise.resolve();
function sign(prepared, opts) {
  const run = signQueue.then(() => signOne(prepared, opts));
  signQueue = run.catch(() => {});
  return run;
}
async function signOne(prepared, { helper, keyFile, expectedKey, adminId }) {
  const message = PREPARED.get(prepared);
  if (!message) throw new Error('sign takes only what prepare returned');
  /* kosmos#7116 step 2 (review 1): the inviter's check is the only defence against a coordinator's own K (escrowd never
     holds the code), so it cannot be skipped by a lookup that found nothing. A devkeyEnrol is signed only by a caller
     that says which admin it is: the inviter only after prepare checked the code, anyone else as the second admin.
     This Mac holds no roster, so it cannot check that `adminId` is the admin whose key `expectedKey` is (review 3):
     escrowd must verify each signature under the key registered for the admin id it is posted with, so an app that
     names the wrong admin here produces a signature escrowd refuses. That is step 1's rule; asked on #7116. The caller
     slice should also refuse to sign as second admin bytes whose code_hash matches a code this device holds (it is the
     inviter then, whatever the bytes name; review 4). */
  // kosmos#8819: a hand-over start is posted beside the admin id it was signed as, so it is said, and returned with it.
  if (prepared.action === 'handoverStart' && (typeof adminId !== 'string' || !adminId)) throw new Error('say which admin is starting this hand-over');
  if (prepared.action === 'devkeyEnrol') {
    if (typeof adminId !== 'string' || !adminId) throw new Error('say which admin is signing this enrolment');
    if (adminId === prepared.decoded.inviterAdminId && prepared.inviterChecked !== true) {
      throw new Error('you sent this invite, so your join code must be checked before you sign, and it was not checked');
    }
  }
  const pub = Buffer.from(key(expectedKey));
  /* kosmos#7892 item 2: ONE helper run. kosmos-se compares the key it loaded with the enrolled one before it signs, so a
     key file swapped between a read and a sign cannot raise a presence prompt for a signature that is then refused
     (reading the key in a run of its own, as this did, left that window). The check below still verifies the result
     under the enrolled key, so a helper that skipped the comparison cannot pass a wrong key either. */
  const der = hexOf(await runHelper(helper, ['sign', keyFile, pub.toString('hex')], message), 'signature');
  const jwk = { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'),
    y: pub.subarray(33, 65).toString('base64url') };
  if (!crypto.verify('sha256', message, { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'der' }, der)) {
    throw new Error('kosmos-se returned a signature that does not verify under the enrolled key');
  }
  // kosmos#7116 step 2 review 2: an enrolment's signature comes back WITH the admin id the rule above checked, as one
  // object, so the id a caller later posts beside it (devkeyenrol.request takes this shape) is the id that was checked.
  if (prepared.action === 'devkeyEnrol' || prepared.action === 'handoverStart') return Object.freeze({ adminId, sig: der });
  return der;
}

module.exports = {
  TAGS, SIGNED,
  encodeChange, encodeCancel, encodeReviewerEnrol, encodeReviewerRevoke, encodeDevkeyEnrol, encodeHandoverStart,
  decodeChange, decodeCancel, decodeReviewerEnrol, decodeReviewerRevoke, decodeDevkeyEnrol, decodeHandoverStart,
  adminFingerprint, reviewerFingerprint, devkeyFingerprint, fingerprintDisplay,
  prepare, createKey, publicKey, sign, HELPER_SAYS, HELPER_SAYS_PREFIX,
};
