'use strict';
require('./sourcehash').record(__filename);   // kosmos#10544 c2b: this file decides stored bytes (scan rules hash)

/**
 * #3769: mask anything shaped like a secret in text the setup guide says, before it reaches the
 * person (the bubble, its direct messages) or is stored. Josh, 2026-09-25 11:54: "We need to make
 * sure the helper agent doesn't give out any passwords or keys or anything".
 *
 * This is the LAST of three layers, and the one that does not depend on the model behaving: the
 * guide's instructions tell it never to show a secret, and Kosmos launches it with deny rules on
 * credential files and with none of the tokens Kosmos holds (engine/setup-assistant.js,
 * bin/agent-supervisor.sh). A secret that gets past both still arrives here as text.
 *
 * - Each match becomes MASK. `mask()` says WHICH kinds fired and how many, never the value, so a
 *   caller can log that a mask fired without logging what it hid.
 * - Every pattern is bounded (no unbounded quantifier next to an optional terminator), so a long
 *   reply cannot make it backtrack: it runs synchronously on the board's event loop, the lesson
 *   #1760 paid for in engine/feedbacksend.js.
 * - It errs toward masking. A long random-looking word that is not a secret is shown as MASK; a
 *   real key shown in full is the failure this exists to prevent.
 */

const MASK = '••••';

/* Order matters only for reporting: the specific shapes run before the generic ones, so a key is
   counted as what it is rather than as "long random token". */
/* kosmos#7395: a key shape starts where the text before it is not a letter or a digit, not at a word boundary: `_` is a
   word character, so `mcp__AKIA...` or `MY_xoxb-...` never started a match, and a key glued to an identifier showed.
   A letter or digit before the prefix still blocks it, so a word that only contains a prefix (risk-ant-, desk-) is not
   taken for a key. The AWS id ends the same way. */
const PATTERNS = [
  { kind: 'private_key', re: /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----[\s\S]{0,12000}?-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/g },
  /* A header with no end in reach: mask the header and the key text after it on the same run. */
  { kind: 'private_key', re: /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----[A-Za-z0-9+/=\s]{0,12000}/g },
  { kind: 'anthropic_key', re: /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{8,300}/g },
  { kind: 'openai_key', re: /(?<![A-Za-z0-9])sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,300}/g },
  { kind: 'xai_key', re: /(?<![A-Za-z0-9])xai-[A-Za-z0-9_-]{16,300}/g },
  { kind: 'google_key', re: /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{30,60}/g },
  { kind: 'github_token', re: /(?<![A-Za-z0-9])(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,255}/g },
  { kind: 'github_token', re: /(?<![A-Za-z0-9])github_pat_[A-Za-z0-9_]{20,255}/g },
  { kind: 'aws_key', re: /(?<![A-Za-z0-9])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])/g },
  { kind: 'slack_token', re: /(?<![A-Za-z0-9])xox[abprs]-[A-Za-z0-9-]{10,300}/g },
  { kind: 'stripe_key', re: /(?<![A-Za-z0-9])(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,300}/g },
  { kind: 'gitlab_token', re: /(?<![A-Za-z0-9])glpat-[A-Za-z0-9_-]{20,300}/g },
  /* A JSON Web Token, all three parts: the middle one is short enough to slip past the catch-all. */
  { kind: 'jwt', re: /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{8,2000}\.[A-Za-z0-9_-]{4,4000}\.[A-Za-z0-9_-]{8,2000}/g },
];

/*
 * Mask by VALUE (Ice Cream Kitty's review): the board knows the real keys it holds (the AI Models keys,
 * its secrets folder, its own token) and hands them here with setKnownSecrets. Every occurrence is
 * masked, also written as hex, base64 or base64url, so "show it as hex" does not get one out. Shape
 * patterns stay as the net for keys the board never held. Values under 12 characters are ignored, so
 * a short word can never be taken for a key. The values live only in this process's memory.
 */
let knownForms = [];
let knownSignature = null;
let indexBuilds = 0;   // how many times the index was rebuilt (tests, and a backup's stat entries: knownSetBuilds)
/* kosmos#10544 c2b (plan section 1, the KNOWN-SECRETS SIGNATURE in a backup's scan key): an HMAC under the given key
   of the current set's signature, so no digest of secret values is ever stored. null while no set is loaded or after
   a build that threw (knownSignature null): a backup then writes no stat entry, since an unloaded and a half-built
   index mask differently. */
/* The tag's fixed domain label: it keeps a tag apart from any other HMAC under the pool key (a chunk's pool name is
   a plain HMAC of the chunk's bytes), and its version lets a later change of the tag's shape unpredict every entry
   rather than collide with old ones (review c2b p5 N8, p21 C1). */
const KNOWN_SECRETS_TAG_LABEL = 'kosmos backup scan key: known secrets v1\u0000';
function knownSecretsTag(key) {
  if (knownSignature === null || !Buffer.isBuffer(key) || key.length !== 32) return null;
  // A fixed domain label first, so an equal pool name under the same key needs a chunk that is exactly the label
  // followed by the set digest (review c2b p5 N8, p9 N1); the tag is only ever stored inside the sha256 scan key.
  return require('crypto').createHmac('sha256', key).update(KNOWN_SECRETS_TAG_LABEL).update(knownSignature).digest('hex');
}
function setKnownSecrets(values) {
  /* The board reloads the held set every few minutes; an unchanged set keeps its index (review round 23: a rebuild
     at the value cap took about 2 seconds of the event loop). */
  const list = Array.isArray(values) ? values.filter((v) => typeof v === 'string') : [];
  /* Sorted (review round 24): the files are read in directory order, which need not repeat, and the same set in
     another order is still the same set. */
  /* A hash of the sorted list as JSON (review round 25): a join on a separator collided when a value held that
     separator, and kept a copy of every held file. */
  const signature = require('crypto').createHash('sha256').update(JSON.stringify([...list].sort())).digest('hex');
  if (signature === knownSignature) return;
  /* Recorded only once the build below completes (review round 27): a build that throws must not leave a
     half-built index that every later load of the same set then keeps. */
  knownSignature = null;
  indexBuilds += 1;
  maskCache.clear();
  maskCacheChars = 0;
  const forms = new Set();
  const heldValues = [];   // the values taken, as trimmed: the same set the forms and the fragment index come from
  const walkable = new Set();   // forms of values the walk reads: not a value with spaces, not a NAME=value line
  /* In sorted order (review round 27): past MAX_KNOWN_VALUES the same set in another order keeps the same values.
     Bare values first (review round 29): a key on its own is what the walk needs, and a line or a file only stands
     in for the values held from it, so those are the ones the cap drops. */
  /* The collector's own parser decides what an assignment is (review round 30: a second regex here missed a compact
     JSON line, "name":"value", which then crowded a real key out of the cap). */
  const { assignedValue } = require('./knownsecrets');
  /* Computed once per value, not per comparison (review round 31: 384ms against 82ms at 20,000 values). */
  const rankOf = new Map(list.map((v) => [v, /\s/.test(v.trim()) || assignedValue(v) ? 1 : 0]));
  for (const v of [...list].sort((x, y) => rankOf.get(x) - rankOf.get(y) || (x < y ? -1 : x > y ? 1 : 0))) {
    const k = v.trim();
    if (k.length < MIN_VALUE_LEN) continue;
    /* A bound on the work every reply pays (review round 1 measured 545ms per reply at 20,000 values). */
    if (heldValues.length >= MAX_KNOWN_VALUES) break;
    heldValues.push(k);
  }
  const heldSet = new Set(heldValues);
  heldAsGiven = new Set(heldValues.map((v) => v.replace(NOT_KEY_CHARS, '')));   // #3995: a held value itself, not an encoding
  notWalked = new Set(heldValues.filter((k) => envLike(k, heldSet)));
  for (const k of heldValues) {
    const buf = Buffer.from(k, 'utf8');
    const hex = buf.toString('hex');
    const spaced = hex.match(/../g).join(' ');
    /* A whole NAME=value line held from a secrets file, or a whole env file (review rounds 21, 22 and 25): its
       NAMES are public, and walking it, or any encoding of it, would mask a name in a reply that only mentions it.
       Its forms are still masked whole; each value is held on its own, and walked from there. */
    const env = notWalked.has(k);
    for (const f of [k, hex, hex.toUpperCase(), spaced, spaced.toUpperCase(), buf.toString('base64'), buf.toString('base64').replace(/=+$/, ''), buf.toString('base64url')]) {
      forms.add(f);
      if (!env) walkable.add(f);
    }
  }
  /* Longest first, so a value inside a longer one's encoding is not half-replaced. */
  knownForms = [...forms].sort((a, b) => b.length - a.length);
  /* Indexed by their first 8 characters, so a reply is scanned once rather than once per form (every form
     is 12 characters or more). */
  knownByPrefix = new Map();
  knownByOpening = new Map();
  knownByShort = new Map();
  shortHead = new Map();
  knownGrams = new Set();
  const walked = new Set();
  for (const f of knownForms) {
    const k = f.slice(0, 8);
    if (!knownByPrefix.has(k)) knownByPrefix.set(k, []);
    knownByPrefix.get(k).push(f);
    /* #3935: the word-skipping join assembles a form from runs of key characters, so it walks the form with
       every other character taken out (a password's ! and #, the spaced hex's spaces): those characters sit
       between runs in the text, not inside them. */
    if (!walkable.has(f)) continue;
    const w = f.replace(NOT_KEY_CHARS, '');
    addWalked(w, walked);
    /* A key given WITHOUT its public prefix (review round 15): a reply that leaves out sk-ant-api03- and splits
       the rest by words starts no walk from the prefix, so the part after the last - or _ in the first 16
       characters is walked as a form of its own. */
    const cut = publicHeadCut(w);
    if (cut > 0) addWalked(w.slice(cut + 1), walked);
  }
  /* Every FRAGMENT_LEN-character slice of each held value as given (not its encodings, which would multiply the
     index), for fragmentsIn (review round 19). A word-shaped value is left out, as the walk leaves it out. */
  const sliced = [];
  for (const v of heldValues) {
    if (notWalked.has(v)) continue;
    const w = v.replace(NOT_KEY_CHARS, '');
    if (w.length < FRAGMENT_LEN || w.length > WORD_WALK_MAX_FORM || madeOfWords(w)) continue;
    /* Not the public prefix (sk-ant-api03 is itself 12 characters, and the whole guide names it): slices start
       after the last - or _ in the first 16 characters, as the prefix-less walk does. */
    let from = publicHeadCut(w) + 1;
    /* A URL's scheme, host and path are public (review round 23: a held webhook's com/api/webhooks slices masked a
       guide's placeholder URL), so a URL-shaped value is sliced only after its last /, where its token sits. */
    if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(v)) from = Math.max(from, w.lastIndexOf('/') + 1);
    if (w.length - from < FRAGMENT_LEN) continue;
    sliced.push([w, from]);
  }
  /* Over MAX_GRAMS, values are indexed at a stride rather than the first ones in full and the rest not at all
     (review round 22: a full index skipped later values silently). A slice starts every stride characters, so any
     FRAGMENT_LEN + stride - 1 consecutive characters of a value still hold an indexed slice: coverage thins by a
     known amount, for every value. Keys come first (review round 26: a bare 12-character excerpt of a key was
     missed once long values thinned the index): values up to KEY_LEN_MAX keep every slice while they fit, and
     only the longer ones (whole files) are thinned, with what is left. */
  const short = sliced.filter(([w, from]) => w.length - from <= KEY_LEN_MAX);
  const long = sliced.filter(([w, from]) => w.length - from > KEY_LEN_MAX);
  const count = (list) => list.reduce((n, [w, from]) => n + w.length - from - FRAGMENT_LEN + 1, 0);
  const shortSlices = count(short);
  keyStride = Math.max(1, Math.ceil(shortSlices / MAX_GRAMS));
  const room = Math.max(MAX_GRAMS - Math.ceil(shortSlices / keyStride), 1);
  fragmentStride = Math.max(keyStride, Math.ceil(count(long) / room), 1);
  for (const [list, stride] of [[short, keyStride], [long, fragmentStride]]) {
    for (const [w, from] of list) {
      for (let i = from; i + FRAGMENT_LEN <= w.length; i += stride) knownGrams.add(w.slice(i, i + FRAGMENT_LEN));
    }
  }
  knownSignature = signature;
}
/* #3935 (review round 19): a key whose first chunk is under OPENING_LEN starts no walk, and the rest can sit in
   the reply as one run (Zq then 8vLm3pRt6wXy9kHb2nWc4d: 22 of 24 characters). Any run holding FRAGMENT_LEN
   consecutive characters of a held value is masked whole, within these limits: once the index is thinned,
   FRAGMENT_LEN + fragmentStride - 1 characters for a value over KEY_LEN_MAX (keyStride, 1 unless keys alone fill
   the index, for shorter ones); not a run made of words; not a value over WORD_WALK_MAX_FORM, a
   NAME=value line (its value is held on its own), the public head before the first 16 characters' last - or _,
   or a URL's scheme, host and path. That many consecutive characters of a random value
   do not turn up in ordinary text by chance, and the shortest value held at all is this long. */
const FRAGMENT_LEN = 12;
/* A bound on the fragment index's memory: 2,000 values of a key's length are about 200,000 slices. Past it the
   index is thinned evenly (fragmentStride), never cut off, so it holds at most MAX_GRAMS plus one slice per value
   (rounding). */
const MAX_GRAMS = 400000;
let fragmentStride = 1;   // the stride of values over KEY_LEN_MAX
let keyStride = 1;   // the stride of values up to it: 1 unless keys alone fill the index
/* A value this long or shorter is a key or a password, not a file. */
const KEY_LEN_MAX = 256;
/* A held value that is a whole environment line, NAME=value, whose value engine/knownsecrets.js also holds on its
   own (the same NAME=value test, then trimmed and unquoted), long enough to be held here (review round 23). Padded
   base64 (Zq8vLm3pRt6wXy9kHb2nWc4dQ1==) has the same shape, but its "value" is the padding, never held: that is a
   secret, not a line, and it is walked like any other. */
function isEnvLine(v, heldSet) {
  /* The collector's own parser (NAME=value, export, YAML, JSON; review round 27), so the two cannot disagree. */
  const value = require('./knownsecrets').assignedValue(v);
  if (!value) return false;
  /* Only when that value is really held (review round 25): past MAX_KNOWN_VALUES it may not be, and then the line
     is the only way to walk it. */
  return value.length >= MIN_VALUE_LEN && (!heldSet || heldSet.has(value));
}
/* A held value not walked or sliced: a NAME=value line, or a whole file of lines each held on its own (an env
   file, whose second and later NAMES would otherwise sit inside a walked value, review round 25). A line under
   MIN_VALUE_LEN is not held, and is not a key by this file's measure. */
function envLike(v, heldSet) {
  /* A value with spaces in it: a comment, a YAML line, prose, a whole file (review rounds 27 to 29: walking it
     masked the same words in a guide's sentence, and each special case left a hole). Masked whole if a reply quotes
     it, never walked or sliced; the collector holds every key-shaped token in it on its own
     (knownsecrets.keyTokens) and each assignment's value (assignedValue). A value with no space is walked, whatever
     its first character. */
  if (/\s/.test(v)) return true;
  return isEnvLine(v, heldSet);
}
/* Values shorter than this are not held, so a short word is never taken for a key. */
const MIN_VALUE_LEN = 12;
/* A key's public head (sk-ant-api03-, ghp_) ends at the last - or _ within this many characters. */
const PUBLIC_HEAD_MAX = 16;
/* Where a held value's public head ends: the index of that last - or _, or -1 when it has none (review round 25:
   one rule for the prefix-less walk, the fragment slices and the repeated-opening check). */
function publicHeadCut(w) {
  return Math.max(w.lastIndexOf('-', PUBLIC_HEAD_MAX - 1), w.lastIndexOf('_', PUBLIC_HEAD_MAX - 1));
}
let notWalked = new Set();
let knownGrams = new Set();
/* kosmos#12112: written as {N} then *, the same strings as {N,}. The {N,} form overflowed V8's regex stack on one run
   of 8 MiB (a RangeError that refused the file); this form has none up to 64 MiB (measured). The same for the two
   below (unspaced, wordLike). */
const FRAGMENT_RUN = new RegExp(`[A-Za-z0-9_+/=-]{${FRAGMENT_LEN}}[A-Za-z0-9_+/=-]*`, 'g');
function fragmentsIn(text) {
  const spans = [];
  if (!knownGrams.size) return spans;
  for (const m of text.matchAll(FRAGMENT_RUN)) {
    /* A run that is itself words (a webhook URL's com/api/webhooks/, which a guide names) is ordinary text. */
    if (madeOfWords(m[0])) continue;
    /* The whole run, however long (review round 20: a cap left a fragment past it unread): one Set lookup per
       position, so the cost stays linear in the reply. */
    const run = m[0];
    let found = false;
    for (let i = 0; i + FRAGMENT_LEN <= run.length; i += 1) {
      if (knownGrams.has(run.slice(i, i + FRAGMENT_LEN))) { spans.push([m.index, m.index + run.length]); found = true; break; }
    }
    if (found || !/[-_+/=]/.test(run)) continue;
    /* #3995: and the run with - _ + / = taken out, for a fragment grouped with them (Lm3p/Rt6w/Xy9k). Only the
       characters of the matching slices are masked (review round 3: the whole run took labels glued to it,
       token=, name=production+). */
    const kept = [];
    for (let k = 0; k < run.length; k += 1) if (!/[-_+/=]/.test(run[k])) kept.push(k);
    const bare = kept.map((k) => run[k]).join('');
    for (let i = 0; i + FRAGMENT_LEN <= bare.length; i += 1) {
      if (knownGrams.has(bare.slice(i, i + FRAGMENT_LEN))) spans.push([m.index + kept[i], m.index + kept[i + FRAGMENT_LEN - 1] + 1]);
    }
  }
  return spans;
}
/* The [from, to) of every indexed FRAGMENT_LEN slice in `text`'s runs of key characters (#3995), for a copy whose
   runs join text across deleted characters, where masking the whole run would take the text glued to the key. */
function fragmentSlicesIn(text) {
  const out = [];
  if (!knownGrams.size) return out;
  for (const m of text.matchAll(FRAGMENT_RUN)) {
    if (madeOfWords(m[0])) continue;
    for (let i = 0; i + FRAGMENT_LEN <= m[0].length; i += 1) {
      if (knownGrams.has(m[0].slice(i, i + FRAGMENT_LEN))) out.push([m.index + i, m.index + i + FRAGMENT_LEN]);
    }
  }
  return out;
}
function addWalked(w, walked) {
  if (w.length < MIN_VALUE_LEN || w.length > WORD_WALK_MAX_FORM || walked.has(w) || madeOfWords(w)) return;
  /* An opening with no letter or digit (a PEM key's -----BEGIN) would start a walk at every markdown rule
     (review round 5). Such a value is still masked whole, and across lines by the separator copies. */
  if (!/[A-Za-z0-9]/.test(w.slice(0, OPENING_LEN))) return;
  walked.add(w);
  /* #3995 gap 4: and by its first two and three characters, for the short-chunk walk. Not a hex form (0-9 a-f
     only): a numbered guide's lone letters and digits spell every one, and each lone digit then walked against every
     held value's hex (review round 3: a reply withheld with 50 values held). A form with its own - or _ is indexed
     without them too, since a reply cutting it into short chunks drops them (the word walk skips them instead). */
  {
    /* And, after a KNOWN vendor prefix, the body on its own (review round 23: a reply that leaves out sk-ant-api03- and
       starts with a body chunk like p-Y was never walked, since the prefix-less form is cut at the last - or _ in the
       first 16 characters, inside the body). */
    const vendor = w.match(SHORT_PUBLIC_HEAD);
    const bodies = vendor && w.length > vendor[0].length ? [w.slice(vendor[0].length)] : [];
    const forms = [];
    for (const v of [w, ...bodies]) { forms.push(v); if (/[-_]/.test(v)) forms.push(v.replace(/[-_]+/g, '')); }
    for (const form of forms) {
      const isBody = bodies.length > 0 && (form === bodies[0] || form === bodies[0].replace(/[-_]+/g, ''));
      /* Each form is checked, not the value: a UUID-shaped secret is hex once its - are taken out (review round 6). A
         vendor key's body is walked even when it is hex (review round 24: sk-proj-3f9a... given without its prefix
         leaked): its prefix says it is a key, not stray hex, and it is one form per held value, not every encoding. */
      /* And a held value that is itself hex (review round 29): the numbered-guide case was its ENCODINGS, walked from
         lone digits. What makes walking a hex token safe is the limit on hex-looking runs a hex form may skip between
         two pieces (SHORT_HEX_SKIP_MAX, in shortChunkSpans). Encodings stay out. */
      /* Only a value that is hex exactly as held: a UUID's dash-stripped form stays out (round 6: 2,000 held UUIDs made a
         numbered list withheld). */
      const heldHex = form === w && heldAsGiven.has(form);
      if (form.length < MIN_VALUE_LEN || (!isBody && !heldHex && /^[0-9a-f]+$/i.test(form))) continue;
      /* How much of this form is the value's public head (sk-ant-api03-): used to assemble it, never masked where a
         guide names it (review round 15), as the word walk leaves a public prefix readable. */
      /* Only a KNOWN public prefix, and exactly it: any - or _ in the first 16 characters would make a licence-style
         key's own chunks (Ab3-Zq8-vLm-...) a "head" and leave them showing. */
      shortHead.set(form, vendor && !isBody ? (form === w ? vendor[0].length : vendor[0].replace(/[-_]+/g, '').length) : 0);
      for (let l = 2; l < OPENING_LEN; l += 1) {   // the short walk starts from two or three characters
        const h = form.slice(0, l);
        if (!knownByShort.has(h)) knownByShort.set(h, []);
        knownByShort.get(h).push(form);   // walked values are distinct already; a rare repeat only walks twice
      }
    }
  }
  const o = w.slice(0, OPENING_LEN);
  if (!knownByOpening.has(o)) knownByOpening.set(o, []);
  knownByOpening.get(o).push(w);
}
/* A held value made only of words and numbers (Administrator1, Settings2024) is not walked (review round 3):
   the walk would assemble it out of an ordinary sentence ("Log in as Administrator on step 1") and mask
   the sentence. Split at case changes, digits and key punctuation, every piece is a word or a number. Such a
   value is still masked wherever it is written whole.
   A word is three letters or more, a quarter of them vowels, with no run of four consonants (review round 16:
   "has a vowel" alone called 98% of random single-case secrets, zvqxrpldkinaeout, words, so they were never
   walked and leaked split by a word). Measured over 20,000 each: random lowercase or uppercase 16-character
   secrets 7% are still taken for words (12 characters: 15%), random keys and hex 0%; Administrator1,
   Settings2024, Password123 and correcthorsebatterystaple are words. */
/* Not looksRandom's wordish, on purpose: that one decides whether the catch-all may leave a long NAME alone (loose,
   so fewer names are masked); this one decides whether a held value is too word-like to walk (strict, so fewer
   secrets escape the walk). One rule would loosen one of them. */
/* Four consonants in a row: not a word (kosmos#12112: {4} then *, as FRAGMENT_RUN). */
const CONSONANT_RUN = /[b-df-hj-np-tv-xz]{4}[b-df-hj-np-tv-xz]*/i;
function wordLike(p) {
  if (/^[0-9]+$/.test(p)) return true;
  if (p.length < 3) return false;
  return (p.match(/[aeiouy]/gi) || []).length / p.length >= 0.25 && !CONSONANT_RUN.test(p);
}
function madeOfWords(v) {
  const pieces = v.replace(/[+_/=-]/g, ' ').match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[0-9]+/g) || [];
  return pieces.length > 0 && pieces.every(wordLike);
}
let knownByPrefix = new Map();
/* The held forms the word walk assembles (key characters only), by their first OPENING_LEN characters (#3935). */
let knownByOpening = new Map();
/* #3995 gap 4: the walked forms by their first 2 and 3 characters (shortChunkSpans). */
let knownByShort = new Map();
/* #3995 gap 4: each held value as given (key characters only), so the short index can tell a value that IS hex (a hex
   token, walked) from a hex ENCODING of one (kept out). */
let heldAsGiven = new Set();
/* #3995 gap 4: per short-index form, the length of its public head (0 when it has none). */
let shortHead = new Map();
/* Kept beside PATTERNS (the key shapes at the top of this file): a vendor added there with a public prefix belongs here
   too. The public key prefixes a guide names in pieces, EXACTLY (review round 22: a bare sk- let "wherever the next - falls"
   become the head, so a held sk-Ab3-... showed its own Ab3). The head is the matched prefix and nothing more. */
const SHORT_PUBLIC_HEAD = /^(?:sk-ant-(?:api|admin|oat|sid)\d\d-|sk-(?:proj|svcacct|admin)-|sk-or-v\d-|(?:sk|rk)_(?:live|test)_|xai-|gh[pousr]_|github_pat_|glpat-|xox[abprs]-)/;
const NOT_KEY_CHARS = /[^A-Za-z0-9_+/=-]+/g;
/* The board also holds whole files (engine/knownsecrets.js, up to 64KB) and their encodings. A form that
   long is not a key someone spells out in pieces, and the walk's reach grows with the form's length, so
   only forms up to this length are walked (review round 1: one 40,000-character held value made a reply
   that repeated its opening cost over a second). Longer forms are still masked whole by known_secret. */
const WORD_WALK_MAX_FORM = 1024;
/* The shortest first piece that starts a walk, and the width of the held forms' opening index. Shorter and
   ordinary words would start walks against every held value sharing their letters. A key cut into chunks of
   three or fewer is left to shortChunkSpans (#3995 gap 4), which masks only a whole key. */
const OPENING_LEN = 4;
/* A key's own separators, which a reply may drop where it splits the key (sk-ant-api03 then the rest). */
const SKIPPABLE = new Set(['-', '_']);
/* How many of them in a row a reply may drop at one split (review round 12: a doubled "--" or "__" is common
   in a base64url form, and skipping only one let such a key through whole). A cap keeps the walk bounded. */
const SKIP_RUN = 3;
/* The characters a partial try must match after its opening, in non-word pieces of OPENING_LEN or more, before its
   pieces are masked (review round 11): enough that coincidence in ordinary text is out of reach, and less than
   any key's length, so a try that gave half a key away is still caught. */
const PARTIAL_MIN = 8;
/* The positions a piece may start from at p: p itself, and past each of up to SKIP_RUN separators there. */
function skipsFrom(f, p) {
  const out = [p];
  for (let k = 0; k < SKIP_RUN && SKIPPABLE.has(f[p + k]); k += 1) out.push(p + k + 1);
  return out;
}
/* The held forms that occur in `str`, longest first. */
function knownFormsIn(str) {
  if (!knownByPrefix.size || typeof str !== 'string') return [];
  const found = new Set();
  for (let i = 0; i + 8 <= str.length; i += 1) {
    const cands = knownByPrefix.get(str.slice(i, i + 8));
    if (!cands) continue;
    for (const f of cands) if (str.startsWith(f, i)) found.add(f);
  }
  return [...found].sort((a, b) => b.length - a.length);
}
function knownSecretCount() { return knownForms.length; }

/* Zero-width and joining characters have no place in an answer and are the cheapest way to hide a key
   from a pattern, so they are removed before anything is matched. */
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

/* A copy with the tricks undone (review): a key broken across lines, or spelled with a space between
   each character. It is only ever SEARCHED, never shown: if a known value or a named key shape is in
   it and was not in the text itself, the span it came from is mapped back to the text and masked. */
/* Delete the characters `re` captures in group `g` from `str`, keeping `map` (each kept character's index
   in the original text) in step. */
function deleting(str, map, re, pick) {
  let outStr = '';
  const outMap = [];
  let last = 0;
  re.lastIndex = 0;
  for (const m of str.matchAll(re)) {
    /* `pick` names the spans to drop inside this match: one [from, to], or a list of them. */
    const drop = pick(m);
    if (!drop) continue;
    for (const [from, to] of (Array.isArray(drop[0]) ? drop : [drop])) {
      if (from < last) continue;
      outStr += str.slice(last, from);
      for (let i = last; i < from; i += 1) outMap.push(map[i]);   // a loop: spreading a long slice overflows the stack
      last = to;
    }
  }
  outStr += str.slice(last);
  for (let i = last; i < map.length; i += 1) outMap.push(map[i]);
  return { str: outStr, map: outMap };
}
/* The copy and, for each of its characters, where it sits in the text (review round 1: so a split key is
   masked exactly where its pieces are, rather than the whole message withheld). Joins a line break (one
   blank line allowed) between key characters, and closes up a spaced-out run of single characters. */
function normalisedCopy(text) {
  /* UTF-16 positions (review round 1 of the separator change): Array.from(text, fn) walks CODE POINTS, so
     with an emoji earlier in the text every later position was off, and a split key's tail was left showing. */
  let cur = { str: text, map: Array.from({ length: text.length }, (_, i) => i) };
  /* Every line break between key characters is joined (up to two blank lines), with any quote or list
     marker after it. No gate on what surrounds it: review round 3 measured that gating the join (plain
     letters on both sides, or fewer than three characters on one side) left split keys readable. The
     cost of ordinary lists is paid down below instead, by searching the copy only for what could match. */
  cur = deleting(cur.str, cur.map, /[A-Za-z0-9_+/=-]((?:[ \t]*\r?\n){1,3}[ \t>|*`]*)(?=[A-Za-z0-9_+/=-])/g,
    (m) => [m.index + 1, m.index + m[0].length]);
  return unspaced(cur.str, cur.map);
}
/* A run of nine or more single characters, each followed by one space ("s k - a n t ..."), and not
   "I am a person": every space inside the run goes. */
/* kosmos#12112: {8} then *, as FRAGMENT_RUN. */
const SPACED_RUN = /(?<!\S)(?:\S ){8}(?:\S )*\S(?!\S)/g;
function unspaced(text, map = Array.from({ length: text.length }, (_, i) => i)) {
  return deleting(text, map, SPACED_RUN, (m) => {
    const spans = [];
    for (let i = 1; i < m[0].length; i += 2) spans.push([m.index + i, m.index + i + 1]);
    return spans;
  });
}
/*
 * #3935: a HELD value whose pieces have WORDS between them (a row label, another filled column, a bullet's
 * description, prose around bold or backticked chunks). The separator copies in mask() (#3938's two) drop only
 * characters no key uses and runs of three or fewer key characters, so any run of four or more between
 * pieces defeated them and the whole key showed.
 *
 * The reply is cut into runs of key characters. A form is started by a run that ENDS with the form's
 * opening (four characters or more, so "KEY=Ab3d" starts it as well as "Ab3d"); the runs after it are
 * walked in order, and a run that is exactly the form's next part advances it while any other run is
 * skipped as noise. Every position the form could have reached is kept, not only the latest, so a short
 * noise run that happens to equal the next part ("1" in a row label) cannot derail the real assembly.
 * The walk stops at the separator copies' bound, counted per gap (#3995): at most 4x the form's length in
 * non-whitespace characters past the opening, or past the last piece of OPENING_LEN or more that took it
 * further. Pieces are masked one by one, so two far-apart words never swallow the text between them.
 * Returns [from, to) spans in the text, one per matched piece (review round 18).
 *
 * Not covered:
 *  - pieces out of order or reversed;
 *  - by this walk, an opening piece shorter than OPENING_LEN (shortChunkSpans masks the whole key; fragmentsIn a
 *    rest of FRAGMENT_LEN or more); a PARTIAL try that starts that way and is never completed is masked by neither
 *    (the short walk masks only a whole key: pieces under OPENING_LEN on their own cannot be told from ordinary tokens,
 *    so a PARTIAL_MIN-style rule for them would mask ordinary text; a key with its last chunk cut short shows; an
 *    abandoned first try IS masked when a full retry follows within reach: review round 17), and a repeated,
 *    regrouped or abandoned copy's TWO-character chunks (only pieces of three or more are masked off the key's own
 *    path, since a two-character slice of a key is an ordinary token like c4 as often as not: review round 18);
 *  - a held value madeOfWords takes for words and numbers;
 *  - a partial try (one that never completes) with under PARTIAL_MIN characters after its opening, counted in
 *    non-word pieces of OPENING_LEN or more; a try that reaches it is masked piece by piece;
 *  - glue in the middle of a run other than - _ + / = between chunks and a label joined by =, - or _ on either side;
 *  - a held form with its own - or _ regrouped with + or / (its grams and walked form keep its own separators);
 *  - a group joined by + / = that is all lowercase letters with no digit, when it is under FRAGMENT_LEN;
 *  - a value with symbols in it, given without its opening, with spaces around its symbols;
 *  - a key cut into chunks under OPENING_LEN with fewer than SHORT_WALK_MIN_KEYLIKE chunks that are not plain words or
 *    numbers (shortChunkSpans refuses those, since ordinary text spells a password made of words). That includes
 *    a key given ONE character at a time with words between (every single character is a plain word), a
 *    key in chunks of two where fewer than SHORT_WALK_MIN_KEYLIKE of the pairs are key-like (a pair is plain when it
 *    is two letters with a vowel, a digit pair, or an uppercase letter with a digit), and a single-case key whose
 *    chunks read as words by wordLike's vowel test;
 *  - a key whose FIRST chunk is one character (the short walk starts only from two or three);
 *  - a chunk with a number glued straight onto it, no separator (0Zq8 1vLm ..., or Zq80 vLm1 ...);
 *  - short chunks and words joined into ONE run by - _ or / (Zq8-and-vLm-and-..., Zq8_then_vLm_...): the short walk
 *    advances only to later runs, and joins cover at most four neighbouring parts (main leaks it too);
 *  - EVERY time, not at a rate: a value made wholly of label-shaped groups (one letter and one or two digits, or the
 *    reverse: A12B34C56..., A1B2C3...), a serial or licence-key shape, cut into those groups. Each group reads as a
 *    plain label (Q1, V2), so no piece is key-like; the same rule is what keeps a held Q1Q2Q3Q4Q5Q6 out of a sentence
 *    about quarters, and the two cannot be told apart by their pieces (review rounds 10 and 26);
 *  - (a false mask, the other side of SHORT_WALK_MIN_KEYLIKE) a held value shaped like configuration rather than a key
 *    is masked out of prose that names it. The collector no longer holds one assigned to a public NAME (OPENAI_MODEL,
 *    AWS_REGION, API_VERSION: engine/knownsecrets.js isPublicName, #4111), so this is left for a model id held some
 *    other way: a bare one-line file, or a NAME that does not END in a public part (MODEL_FALLBACK=gpt-4o-mini-...);
 *  - an uppercase-and-digit key (A-Z 0-9) in chunks of two: its vowel pairs, labels and digit pairs all read as plain,
 *    so some show in full, more the shorter the key: measured in review round 29 on 400 keys per length, in twos
 *    26 percent at 16 characters, 14 at 20, 1 at 32; in threes 5 percent at 16, 3 at 20 (an AWS key id), 0 at 32;
 *  - a key both spaced one character at a time AND cut into short chunks with words between (the short walk reads
 *    the text, not the single-spacing copy the word walk also reads);
 *  - the hex ENCODINGS of held values, and a UUID-shaped value (hex once its - are taken out), cut into chunks under
 *    OPENING_LEN (not walked short, see addWalked); a held value that is itself hex as held, and a vendor key's hex body,
 *    ARE walked, skipping at most SHORT_HEX_SKIP_MAX hex-looking runs between two pieces (so a hex key with MORE hex-
 *    looking tokens, with a digit, between its chunks, such as several numbers of two or more digits, shows);
 *  - a first chunk of OPENING_LEN or more followed by chunks under it, once the text from the first chunk runs past
 *    SPLIT_REACH times the key's length in all (the word walk extends its reach only on pieces of OPENING_LEN or
 *    more, and the short walk starts only from a chunk under OPENING_LEN);
 *  - a held form over WORD_WALK_MAX_FORM characters;
 *  - pieces that overlap (a character given twice, at the end of one piece and the start of the next);
 *  - a key split across two replies (the mask is per message).
 */
/* The most checks one reply may cost the walk. A reply that needs more is not searched to the end:
   wordSkippingSpans returns null and mask() withholds the whole message, because a search cut short is one
   that may have missed a key, and this file errs toward masking. What reaches it (review round 5): one held
   value near WORD_WALK_MAX_FORM whose opening the reply repeats a few hundred times (each mention looks ahead
   over about 4x the value), or thousands of held values sharing an opening that the reply repeats. What fills it
   grows with (held forms sharing an opening) x (mentions of that opening in the reply). Measured with random keys
   (review round 19), five held Anthropic keys and guide prose naming sk-ant-api03- each time: withheld in 6 of
   20 trials at 400 mentions (49,000 characters), 1 of 20 at 160, never at 80 or fewer. That was at a budget of
   250,000; review round 21 measured denser prose (a mention every 130 characters) withheld 9 of 20 times at 80
   mentions with five keys, while an exhausted search had cost only 37 to 50ms, so the budget is 1,250,000: what
   matters is mentions per character, and every adversarial test still ends at it within its CPU bound. At this
   budget an exhausted search costs about 1 to 1.3 seconds (review round 23, 50,000-character replies), up to twice
   that when the reply also holds single-character spacing and the spaced copy is searched too (review round 28), and a
   1,440-character reply naming sk-ant-api03- 20 times about 50 to 280ms; mask() caches results, so a stored reply
   served on every poll pays that once per held set, not per read. Earlier measurements (review round 13): well
   inside it, a 50,000-character reply with five held Anthropic keys and 400 sk-ant-api03- mentions. Measured
   reaching it (review round 13): ten held Anthropic keys and a 36,000-character reply repeating a paragraph that
   names sk-ant-api03- 200 times, withheld; whether it trips depends on the keys' random next characters.
   #4112 (2026-09-27, this Mac, Node 26): the walk now jumps between runs that could match and compares only the
   variants that could. The OUTPUT is exact (identical on 1,600 randomized split-key replies, and on thousands more in
   review). A run the walk lands on is charged exactly what main charged for it, runs it passes over are free, and a
   walk that ends at the bound pays for its positions, so the CHARGE is never more than main's for any input (900
   adversarial inputs: 0 above main, about 2.9x lower in total) and the time per unit stays near main's (#3935's bound
   test: about 1.2x main's CPU; charging a landed run only for what it compared had made it about 2x, and that test
   crossed its 1,500ms guard). Units, with the #4112 test's 200 seeded keys and a guide reply naming sk-ant-api03-:
   20 times 0.93M (3.17M before, over the budget: withheld); 200 times 10.4M (34.9M before). The budget is unchanged,
   so the 200-mention reply is still withheld. */
const WORD_WALK_BUDGET = 1250000;
/* How many tails after, and heads before, a - or _ one run offers as pieces (review rounds 15 to 19). */
const PIECE_VARIANTS_MAX = 4;
/* How far a split value may spread: its pieces within this many times its length, counted in characters that are
   not spaces. One constant for the separator copies and the word walk (review round 24); the walk counts it per
   gap between real pieces (#3995), the copies over the whole span. */
const SPLIT_REACH = 4;
/* A comparison is charged by the characters it can read, one unit per 16 (review round 6): an opening or a
   piece can be up to WORD_WALK_MAX_FORM long, and counting comparisons alone let 2,000 held values sharing a
   1,000-character prefix cost two seconds under the budget. An ordinary opening or piece is one unit. */
const chunksOf = (len) => Math.max(1, Math.ceil(len / 16));
/* A piece as written can carry key characters that are not the key's (review round 1): a label joined
   with = (part2=Ab3d), markdown italics (_Ab3d_), a slash before or after. Each run is tried as written and with
   those taken off. */
function pieceVariants(run) {
  const out = new Set([run]);
  const trimmed = run.replace(/^[-+_/]+/, '').replace(/[-+_/]+$/, '');
  if (trimmed) out.add(trimmed);
  /* An = inside the run, not base64 padding at its end, joins a label to the piece on one side or the other:
     part2=Ab3d (the piece follows the LAST =) or Ab3d=part2 (the piece comes before the FIRST). */
  if (!/=$/.test(trimmed)) {
    const last = trimmed.lastIndexOf('=');
    if (last > 0) out.add(trimmed.slice(last + 1));
    const first = trimmed.indexOf('=');
    if (first > 0) out.add(trimmed.slice(0, first));
  }
  /* A key's chunks joined by its own separators, licence-key style (Qw8e-Rt2y), with words between the groups
     (review round 14): the run is tried with every - and _ taken out as well, one piece of the key. */
  for (const v of [...out]) if (/[^-_][-_]+[^-_]/.test(v)) out.add(v.replace(/[-_]+/g, ''));
  /* #3995: and with + / = taken out too, for chunks grouped with those (Rt6wXy9k=Hb2nWc4d). Only for a run that
     looks like key text once joined (letters with digits, or both cases, and not words): each variant costs every
     walk that reads the run, and text dense with paths and sums (a/b/c, x+y=z) was withheld at the budget
     (review round 3). An all-lowercase group with no digit is not tried this way (stated under "Not covered"). */
  for (const v of [...out]) {
    if (!/[^-_+/=][-_+/=]+[^-_+/=]/.test(v)) continue;
    const joined = v.replace(/[-_+/=]+/g, '');
    if ((/[0-9]/.test(joined) && /[A-Za-z]/.test(joined)) || (/[a-z]/.test(joined) && /[A-Z]/.test(joined))) {
      if (!madeOfWords(joined)) out.add(joined);
    }
  }
  /* A label joined by a hyphen (chunk-2-Rt2mNp9b, review round 15): each tail after a - or _, up to four, and
     only tails of OPENING_LEN or more (a shorter one, "Wor" of pi03-Wor, is coincidence, not a piece). */
  /* Taken from the END (review round 17): the piece is the last part, so a label with many hyphens
     (my-long-label-name-Rt2mNp9b) still offers it within the four. */
  let tails = 0;
  for (let k = trimmed.length - 1 - OPENING_LEN; k > 0 && tails < PIECE_VARIANTS_MAX; k -= 1) {
    if (trimmed[k] === '-' || trimmed[k] === '_') { out.add(trimmed.slice(k + 1)); tails += 1; }
  }
  /* And the heads before a - or _, from the START, up to four (review round 19): a label glued AFTER the piece
     (Zq8vLm3p-part1, Zq8vLm3p_a), as = is already handled on both sides. */
  let heads = 0;
  for (let k = OPENING_LEN; k < trimmed.length - 1 && heads < PIECE_VARIANTS_MAX; k += 1) {
    if (trimmed[k] === '-' || trimmed[k] === '_') { out.add(trimmed.slice(0, k)); heads += 1; }
  }
  out.delete('');
  return [...out];
}
function wordSkippingSpans(text) {
  if (!knownByOpening.size) return [];
  let budget = WORD_WALK_BUDGET;
  const runs = [];
  for (const m of text.matchAll(/[A-Za-z0-9_+/=-]+/g)) {
    runs.push([m.index, m.index + m[0].length, m[0]]);
  }
  if (runs.length < 2) return [];
  /* A run's piece variants and what comparing them costs, built on first use. */
  const built = new Map();
  const varsOf = (i) => {
    let v = built.get(i);
    if (!v) {
      const vs = pieceVariants(runs[i][2]);
      /* #4112: the variants grouped by first character, so a step compares only the group that can match. NOT a
         charge basis: a landed run is charged its WHOLE variant cost (piecesCost), main's rate; charging only a
         group's share was tried twice and let the budget buy about 2x main's work (review 2; #3935's guard). */
      const byFirst = new Map();
      for (const x of vs) {
        let g = byFirst.get(x[0]);
        if (!g) { g = { pieces: [] }; byFirst.set(x[0], g); }
        g.pieces.push(x);
      }
      v = [vs, vs.reduce((n, x) => n + chunksOf(x.length), 0), byFirst];
      built.set(i, v);
    }
    return v;
  };
  const hasOpening = (raw) => {
    /* And without + / = as well (#3995 review round 3): a / inside the key's first four characters hid its opening. */
    for (const str of /[-_+/=]/.test(raw) ? [raw, raw.replace(/[-_]+/g, ''), raw.replace(/[-_+/=]+/g, '')] : [raw]) {
      for (let q = 0; q + OPENING_LEN <= str.length; q += 1) if (knownByOpening.has(str.slice(q, q + OPENING_LEN))) return true;
    }
    return false;
  };
  /* nonSpaceBefore[i]: non-whitespace characters in text[0, i), so any span's count is one subtraction.
     Built on the first opening found, so a reply with none pays nothing for it. */
  let nonSpaceBefore = null;
  const countNonSpace = () => {
    nonSpaceBefore = new Uint32Array(text.length + 1);
    for (let i = 0; i < text.length; i += 1) nonSpaceBefore[i + 1] = nonSpaceBefore[i] + (/\s/.test(text[i]) ? 0 : 1);
  };
  const spans = [];
  const completed = new Map();   // `${end} ${form}` -> { f, to, starts: every start that completed there }
  /* The forms an opening can start, grouped by the character that must begin the next piece, with the
     longest form's bound. Cached per opening for this reply: the cost test's 2,000 held values share one
     opening that occurs 4,000 times, and walking every form from every start cost 12 seconds. */
  const byOpening = new Map();
  const groupsFor = (opening, cands) => {
    let g = byOpening.get(opening);
    if (g) return g;
    /* Charged: each distinct opening scans every form under its 4-character index once (review round 3). */
    if ((budget -= cands.length * chunksOf(opening.length)) < 0) return null;
    g = { byNext: new Map(), maxLen: 0 };
    for (const f of cands) {
      /* The whole form inside one run is contiguous: the ordinary known_secret pass masks it. */
      if (opening.length >= f.length || !f.startsWith(opening)) continue;
      /* A key's own - or _ at the split may be left out of the reply (review round 7): the next piece can then
         start with the character after it. */
      const nexts = skipsFrom(f, opening.length).map((q) => f[q]);
      for (const c of nexts) {
        if (c === undefined) continue;
        if (!g.byNext.has(c)) g.byNext.set(c, []);
        g.byNext.get(c).push(f);
      }
      g.maxLen = Math.max(g.maxLen, f.length);
    }
    byOpening.set(opening, g);
    return g;
  };
  /* Where a matched piece sits in its run (review round 26): a label glued after it (Zq8vLm3p=Some-words,
     Zq8vLm3p-part1) is not the key, so only the piece is masked. The run's end if the piece ends it, else the
     piece's first place in the run; a piece that is not a plain substring (the run with its - and _ taken out)
     masks the whole run. */
  const pieceSpan = (i, piece) => {
    const [a, b, t] = runs[i];
    if (t.endsWith(piece)) return [b - piece.length, b];
    const at = t.indexOf(piece);
    return at >= 0 ? [a + at, a + at + piece.length] : [a, b];
  };
  /* #4112: which runs have a variant beginning with each character, in run order. A walk jumps from one run that
     could match to the next, instead of stepping through every run in reach. Built only over the runs a walk has
     in reach, from the walk's OPENING run r (review 3: built from the FIRST walk's start, a later walk far down the
     reply indexed every run between, which no walk reaches). Walks open at a non-decreasing r, so a run below r is
     never needed again. 🛑 From r, NEVER from the walk's current position (review 6): several held forms share one
     opening and all walk from the same r, and one that had moved ahead left the runs behind it unindexed while
     marking them done, so the next form from that r could not see its own pieces and a split key came out whole. */
  const firstIdx = new Map();
  let idxTo = -1;   // the last run indexed
  /* Not charged: it builds each run's variants once, which main's walk also did uncharged (it charged per run
     visited, and still does in the live scan above), and only runs in some walk's reach are indexed. */
  const ensureIdx = (opening, upTo) => {
    for (let i = Math.max(idxTo + 1, opening + 1); i <= upTo; i += 1) {
      for (const c of varsOf(i)[2].keys()) {
        if (!firstIdx.has(c)) firstIdx.set(c, []);
        firstIdx.get(c).push(i);
      }
      idxTo = i;
    }
  };
  /* The first index in the ascending list `arr` greater than `after`, or Infinity. */
  const firstAbove = (arr, after) => {
    if (!arr) return Infinity;
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] > after) hi = mid; else lo = mid + 1; }
    return lo < arr.length ? arr[lo] : Infinity;
  };
  /* The last run after `after` still within `bound` non-space characters of `lastAt` (the original loop's break). */
  const lastInReach = (after, lastAt, bound) => {
    let lo = after + 1;
    let hi = runs.length - 1;
    let ok = after;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (nonSpaceBefore[runs[mid][1]] - nonSpaceBefore[lastAt] <= bound) { ok = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ok;
  };
  for (let r = 0; r < runs.length; r += 1) {
    const [runFrom] = runs[r];
    /* The opening is looked for in the run as written and in each variant a piece is tried as (glue taken off),
       so a key's own last _ or / is kept in one and italics or a label are gone in another. */
    /* Every variant is a substring of the run, of the run without its - and _, or of the run without - _ + / =
       (#3995), and hasOpening looks in all three, so a run holding no indexed
       opening in either starts nothing, and its variants are not built (review round 18: building them for
       every run cost 2.5x on text dense with - _ and =, when nothing matched). */
    if (!hasOpening(runs[r][2])) continue;
    for (const head of varsOf(r)[0]) for (let q = 0; q + OPENING_LEN <= head.length; q += 1) {
      const cands = knownByOpening.get(head.slice(q, q + OPENING_LEN));
      if (!cands) continue;
      const opening = head.slice(q);
      /* Longer than any walked form, so a prefix of none: not looked up, and not charged (review round 7). */
      if (opening.length > WORD_WALK_MAX_FORM) continue;
      const group = groupsFor(opening, cands);
      if (!group) return null;
      const { byNext, maxLen } = group;
      if (!maxLen) continue;
      if (!nonSpaceBefore) countNonSpace();
      /* q indexes the VARIANT, which is the run or a slice of it with glue taken off the front, so `from` is at
         or before the true opening: it can only mask a little more (a glued label), never less. */
      const from = runFrom + q;
      /* Only a form whose next character begins some run in reach can ever advance. */
      const live = new Set();
      for (let s = r + 1; s < runs.length && nonSpaceBefore[runs[s][1]] - nonSpaceBefore[from] <= SPLIT_REACH * maxLen; s += 1) {
        /* Every run visited is charged, matching or not (review round 1: charging only matches left the
           scan itself unbounded). */
        if ((budget -= 1) < 0) return null;
        for (const v of varsOf(s)[0]) {
          const next = byNext.get(v[0]);
          if (!next) continue;
          if ((budget -= next.length) < 0) return null;
          for (const f of next) live.add(f);
        }
      }
      for (const f of live) {
        const bound = SPLIT_REACH * f.length;
        let reached = new Set([opening.length]);
        let movedAt = -1;   // where this walk first matched a piece after its opening
        let doneFrom = null;   // the last piece: its run, and the position it started at
        const via = new Map();   // position -> { s: the run that reached it, prev: the position before }
        let best = opening.length;
        let finished = false;
        /* #3995: reach is counted from the opening, or from the last run where a real piece took the walk further
           (below), not from the opening alone: pieces spread past four times the key's length in all (each with a
           sentence after it) left the later ones unread. */
        let lastAt = from;
        /* The last run still in reach, found again only when lastAt moves (reach grows only then). */
        let limitAt = -1;
        let limitFor = -1;
        for (let s = r; ;) {
          /* None in reach past s: main broke here without charging, and so does this. */
          if (limitFor !== lastAt) { limitAt = lastInReach(r, lastAt, bound); limitFor = lastAt; }
          const limit = limitAt;
          if (limit <= s) break;
          /* Each start position, with the reached position it came from: a piece matched past a skipped
             separator links back to where the walk had got to, not to the skip (review round 17: linking to the
             skip broke the trace back, and every piece before it was left readable). */
          const at = [];
          for (const p of reached) for (const q of skipsFrom(f, p)) at.push([q, p]);
          /* #4112: a piece matches at q only if it begins with f[q]. So the next run that can change anything is the
             first after s with a variant beginning with one of those characters; every run before it is a no-op
             (reached, best and lastAt stay as they are), and the walk jumps to it through the index, the reach
             bound unchanged. Exact, not a heuristic: what it passes over could never have matched. 200 mentions of
             sk-ant-api03- in a reply against 200 held keys otherwise compared every key with every run in reach
             from every mention (ordinary words like "a" and "and" advance a walk by a character or two, and keep
             it comparing), and the reply was withheld whole at 20 mentions. */
          /* 🔑 THE CHARGE IS AT MOST MAIN'S AND AT LEAST THE WORK DONE (#4112 reviews 1 and 2). Each step covers the
             runs (s, t], or (s, limit] when nothing in reach can match, and is charged the larger of at.length (the
             positions built, and at most the alphabet's worth of index lookups) and the variants it compares. Main
             charged every run in that range at.length x all its variants' cost, so each step is at most main's
             charge for its range: a reply main checks within the budget is never withheld here (review 1 found one
             that was). And no step is free: charging only the compared variants let a reply whose `reached` grew
             large run for seconds under a tiny charge and come back unmasked where main withheld it (review 2). */
          let t = Infinity;
          /* The next run first, directly (review of the rebase: text where nearly every run can continue a key paid the
             index lookups on every step, about 1.6x main's CPU on #3935's bound test, which then crossed its 1,500ms
             guard under load). Only when the next run cannot match are the characters gathered and the index used. */
          if (s + 1 <= limit) {
            const nb = varsOf(s + 1)[2];
            for (const [q] of at) if (q < f.length && nb.has(f[q])) { t = s + 1; break; }
          }
          if (t === Infinity) {
            const chars = new Set();
            for (const [q] of at) if (q < f.length) chars.add(f[q]);
            ensureIdx(r, limit);
            for (const c of chars) { const i = firstAbove(firstIdx.get(c), s); if (i < t) t = i; }
          }
          if (t > limit) { if ((budget -= at.length) < 0) return null; break; }
          s = t;
          const [, sTo] = runs[s];
          const [, piecesCost, byFirst] = varsOf(s);
          let done = false;
          const next = new Set(reached);
          /* Only the variants that begin with f[q] are compared at q, but a run landed on is charged exactly what main
             charged for it (every position times all its variants), so where nearly every run is landed on the time
             per unit is main's (#3935's bound test crossed its 1,500ms CPU guard when a landed run paid only what it
             compared: the budget then bought about twice main's work before it ran out). */
          if ((budget -= at.length * piecesCost) < 0) return null;
          for (const [q, p] of at) {
            const g = q < f.length && byFirst.get(f[q]);
            if (!g) continue;
            for (const piece of g.pieces) {
              if (!f.startsWith(piece, q)) continue;
              const end = q + piece.length;
              if (end === f.length) { done = true; doneFrom = { s, prev: p, start: q }; break; }
              next.add(end);
              if (!via.has(end)) via.set(end, { s, prev: p, start: q });
              /* Only a piece that takes the walk further than it has been, of OPENING_LEN or more and not words,
                 extends its reach (#3995 review round 1): a one-character "a" matching again let a walk from every
                 mention of sk-ant-api03- creep to the end of the reply. Measured from the START of that piece's run,
                 which is at or before the piece, so the gap it allows is never longer than stated. */
              if (end > best) {
                best = end;
                if (piece.length >= OPENING_LEN && !madeOfWords(piece)) lastAt = runs[s][0];
              }
              if (movedAt < 0) movedAt = runs[s][0];
            }
            if (done) break;
          }
          if (done) {
            const k = `${sTo} ${f}`;
            if (!completed.has(k)) completed.set(k, { f, to: sTo, starts: [] });
            /* The runs this walk matched, opening first, so an earlier start can be masked piece by piece. */
            const matched = [pieceSpan(r, opening)];
            for (let step = doneFrom, end = f.length; step; end = step.prev, step = via.get(step.prev) || null) matched.push(pieceSpan(step.s, f.slice(step.start, end)));
            completed.get(k).starts.push({ from, movedAt: movedAt < 0 ? runs[s][0] : movedAt, matched });
            finished = true;
            break;
          }
          reached = next;
        }
        /* A walk that got part of the way and then ran out of reach (review round 10): an abandoned first try
           at a key, cut off from the retry by other text, or a key given only in part. Only pieces of
           OPENING_LEN or more AFTER the opening count, and they must come to 8 characters or more (review
           round 11): the opening can be a key's PUBLIC prefix (sk-ant-api03 is 12 characters on its own), and
           a one-character run that happens to be the key's next character (a bullet's "-", the word "a", a
           step number) is ordinary text. Then the opening and those pieces are masked, each on its own, never
           the text between them. */
        if (!finished && via.has(best)) {
          const found = [];
          let after = 0;
          for (let at = best; via.has(at); at = via.get(at).prev) {
            const step = via.get(at);
            /* Only a piece that is not made of words or numbers counts (review round 13): a URL-shaped held value's
               public scheme and host (https, discord, com) are words, and a reply naming them is not a try. */
            if (at - step.start >= OPENING_LEN && !madeOfWords(f.slice(step.start, at))) { found.push(pieceSpan(step.s, f.slice(step.start, at))); after += at - step.start; }
          }
          if (after >= PARTIAL_MIN) {
            spans.push(pieceSpan(r, opening));
            for (const sp of found) spans.push(sp);
          }
        }
      }
    }
  }
  /* The same form completing at the same place from several starts (review rounds 2, 5, 7, 9 and 10). The latest
     start is always kept. An earlier one is kept only if its walk got somewhere before the latest start, a piece
     matched there: an abandoned first try at the key. It is not kept when its walk first moved AFTER the latest
     start, which covers both a bare mention of the opening ("every key begins sk-ant-api03-", masking the
     explanation between would hide it) and two held keys sharing an opening (the second key's walk from the
     first key's opening moves only on the second key's own pieces, all after its own start; keeping it would
     join the two into one span masking everything between). Linear: one pass over the starts. */
  for (const c of completed.values()) {
    const latest = c.starts.reduce((m, st) => (st.from > m ? st.from : m), -1);
    /* Piece by piece, the latest start too (review round 18): one span from the first piece to the last took
       the row labels, columns and bullet text between them, so a word-labelled table collapsed to one row. */
    for (const st of c.starts) if (st.from === latest) for (const m of st.matched) spans.push(m);
    /* An earlier start is masked piece by piece, not as one span to the end (review round 16): a retry within
       reach joined the two and hid the prose between them ("Sorry, again:"). */
    for (const { from, movedAt, matched } of c.starts) if (from !== latest && movedAt < latest) for (const m of matched) spans.push(m);
    /* An earlier start dropped above still shows its opening run. That is right for a public prefix (the bare
       mention), but a repeated opening that is not public (review round 23: "Here Qw8eRt2y, I mean Qw8eRt2y then
       ...") leaves the key's first characters readable. So an earlier start's opening run is masked on its own
       when it holds PARTIAL_MIN characters or more past the value's public head that are not words. */
    const cut = publicHeadCut(c.f);
    const head = cut > 0 ? c.f.slice(0, cut + 1) : '';
    for (const { from, movedAt, matched } of c.starts) {
      if (from === latest || movedAt < latest || !matched.length) continue;
      const open = matched.reduce((m, sp) => (sp[0] < m[0] ? sp : m));
      /* Not the latest start's own run begun earlier (a label glued on, KEY=sk-ant-a): only a separate copy. */
      if (open[1] > latest) continue;
      const piece = text.slice(open[0], open[1]).replace(NOT_KEY_CHARS, '');
      /* The piece may be the head itself without its last - or _ (review round 26 masks only the matched piece). */
      const common = !head ? 0 : piece.startsWith(head) ? head.length : head.startsWith(piece) ? piece.length : 0;
      const own = piece.slice(common);
      if (own.length >= PARTIAL_MIN && !madeOfWords(own)) spans.push(open);
    }
  }
  return spans;
}
/*
 * #3995 gap 4: a held value cut into chunks SHORTER than OPENING_LEN with words between them ("Zq8 and vLm and 3pR").
 * No word walk starts there (OPENING_LEN keeps ordinary short words from starting walks), no run reaches
 * FRAGMENT_LEN, and no run is long enough for the catch-all. So a second, stricter walk:
 *  - it starts at a run of two or three characters that begins a walked form, and only when the rest of the form
 *    can be spelled from runs present in the text at all (checked once per form; without it every "a", "0" or "eyJ"
 *    in a long reply scanned its whole reach and a reply was withheld at the budget, review round 1);
 *  - it advances only on runs that are EXACTLY the form's next characters (as written, or with glue taken off:
 *    _Zq8_, p0=Zq8, part-Zq8), each within SPLIT_REACH times the form's length of non-space characters of the last
 *    run that advanced it;
 *  - it masks nothing unless the WHOLE form is assembled, then piece by piece (the piece, not a label glued to it),
 *    and nothing when fewer than SHORT_WALK_MIN_KEYLIKE pieces are other than plain words or numbers (a password made
 *    of words, MyPassword123 or 2ndFloorLounge, is spelled by ordinary text: review rounds 1 and 2).
 * Returns [from, to) spans, or null when the walk ran past SHORT_WALK_BUDGET (withheld, as the word walk is).
 */
/* The word walk's figure. Unit: one per candidate form, per queued point, per run visited, and per 16 characters the
   spellability check slices (chunksOf).
   Measured (2,000 held values unless said):
   - review round 2: 2,000 forms by 4,000 short runs, near-cap forms sharing one opening, one 20,000-character run:
     200 to 600ms, withheld at the budget rather than hanging;
   - review round 12: a crafted 135,000-character reply with 6,000 runs: 2.4s against main's 1.5s, not withheld;
   - review round 17: held values of 400 to 1,000 characters on 8,000 random one- to three-character tokens: withheld
     (about 1s; main is not), crafted; realistic texts (code, grids, chess, JWTs) unchanged at 1 to 2.5x main;
   - review round 31, with held hex values walked (round 29): 2,000 held 32-hex values on 60,000 random 1- to
     3-character hex tokens (180KB): 3.7s against main's 1.1s, not withheld; 95KB of numbered prose 449ms against 224ms. */
const SHORT_WALK_BUDGET = 1250000;
/* The pieces a run offers, each with WHERE it sits in the run ([from, to)), so the mask covers that place and not the
   first place the same letters happen to appear (review round 15: in t6wx/t6w/q the chunk is the middle part). */
function shortPieces(run) {
  const out = new Map();
  /* Every place a piece sits (review round 16: 3pR-3pR recorded only the first, so the second copy showed). */
  /* A Set of places already put, not a scan of the list (review round 19: a run of one part repeated thousands of times,
     a pasted solid-colour base64 image, cost quadratic time before any budget was charged). */
  const seen = new Set();
  const put = (t, a, b) => {
    if (!t) return;
    const key = a + ':' + b + ':' + t;
    if (seen.has(key)) return;
    seen.add(key);
    if (!out.has(t)) out.set(t, []);
    out.get(t).push([a, b]);
  };
  put(run, 0, run.length);
  const lead = run.length - run.replace(/^[-+_/]+/, '').length;
  const trimmed = run.slice(lead).replace(/[-+_/]+$/, '');
  put(trimmed, lead, lead + trimmed.length);
  /* Every part between = _ + / - (review rounds 8 and 14: a label before, after or around a chunk: part-Zq8,
     Zq8-part0, x0-Zq8-y0, Zq8+part0, Zq8/part0), and runs of up to four consecutive parts with the separators taken out
     (review round 15: two chunks in one run, 3pR/t6w, were never tried together). */
  if (/[=_+/-]/.test(trimmed)) {
    const parts = [];
    for (const m of trimmed.matchAll(/[^=_+/-]+/g)) parts.push([m[0], lead + m.index, lead + m.index + m[0].length]);
    for (const [t, a, b] of parts) put(t, a, b);
    for (let i = 0; i < parts.length; i += 1) {
      let t = parts[i][0];
      for (let k = i + 1; k < parts.length && k < i + 4; k += 1) { t += parts[k][0]; put(t, parts[i][1], parts[k][2]); }
    }
  }
  return out;
}
/* A plain word or number, as ordinary text writes one: digits or an ordinal (2nd), or letters in one case shape
   (lower, upper, Titlecase) that are either under three characters or read as a word by wordLike's vowel test
   (review round 4: case shape alone called "zqv" a word, so an all-lowercase key never counted as key-like). */
function plainWordRun(t) {
  if (/^[0-9]+(?:st|nd|rd|th)?$/i.test(t)) return true;
  /* A label: one letter and one or two digits, or the other way round (Q1, V2, A10, 4K, 3D; review round 10: a held
     Q1Q2Q3Q4Q5Q6 was masked out of a sentence about quarters). */
  if (/^(?:[A-Z][0-9]{1,2}|[0-9]{1,2}[A-Z])$/.test(t)) return true;   // uppercase only: 8v and 3p are key text (round 12)
  /* Mixed-case units and platform names a guide writes as words (review round 11: a held dBmGHzkHzmAh was masked out of
     a spec line). */
  if (/^(?:[kMGT]?Hz|dBm?|mAh|[kmM]?Wh|[kmM]W|mL|pH|iOS|iPadOS|macOS|tvOS|watchOS|visionOS)$/.test(t)) return true;
  if (!/^(?:[a-z]+|[A-Z]+|[A-Z][a-z]+)$/.test(t)) return false;
  /* One character is always plain. Two letters are a word only with a vowel in them (My, Up, Go, In): review round 12
     measured that calling every two-character piece plain left more than half of random keys cut in twos in full. */
  if (t.length === 1) return true;
  if (t.length === 2) return /[aeiouy]/i.test(t);
  return wordLike(t);
}
/* A completed short walk masks only when at least this many of its pieces are NOT plain words (review round 2: one
   was not enough; a held 2ndFloorLounge was masked out of "the 2nd ... Floor ... Lounge"). A random key cut into
   chunks of three or fewer has many; a sentence spelling a password made of words has few. */
const SHORT_WALK_MIN_KEYLIKE = 2;
/* How many hex-looking runs a hex form's walk may skip between two of its pieces (see shortChunkSpans). */
const SHORT_HEX_SKIP_MAX = 3;
function shortChunkSpans(text) {
  if (!knownByShort.size) return [];
  /* Nothing is built unless some run offers a two- or three-character opening of a short-indexed form (review round 20:
     building every run's pieces first cost 16s on a 5MB log of slugs that shared nothing with any held value). The
     openings are tested as shortPieces makes them: the run and its trimmed form when short, each part between
     = _ + / -, and joins of neighbouring parts of three characters or fewer (review round 21: A+b and Q/x opened the walk
     but not the gate, so such keys leaked). Note a common word opens it too ("AI" when a Google key is held), so the
     build's cost still grows with a long reply of short runs; it is charged, and withheld past the budget. */
  const opensShort = (run) => {
    if (run.length <= 3 && knownByShort.has(run)) return true;
    const trimmed = run.replace(/^[-+_/]+/, '').replace(/[-+_/]+$/, '');
    if (trimmed.length <= 3 && trimmed.length >= 2 && knownByShort.has(trimmed)) return true;
    if (!/[=_+/-]/.test(trimmed)) return false;
    const parts = trimmed.split(/[=_+/-]+/).filter(Boolean);
    for (let i = 0; i < parts.length; i += 1) {
      let t = '';
      for (let k = i; k < parts.length && k < i + 4; k += 1) {
        t += parts[k];
        if (t.length > 3) break;
        if (t.length >= 2 && knownByShort.has(t)) return true;
      }
    }
    return false;
  };
  let opens = false;
  for (const m of text.matchAll(/[A-Za-z0-9_+/=-]+/g)) if (opensShort(m[0])) { opens = true; break; }
  if (!opens) return [];
  let budget = SHORT_WALK_BUDGET;   // declared first: building the pieces, canSpell and the search all charge it
  const runs = [];
  for (const m of text.matchAll(/[A-Za-z0-9_+/=-]+/g)) {
    const where = shortPieces(m[0]);
    if ((budget -= chunksOf(where.size * 4)) < 0) return null;   // the build's work, charged as the rest is
    runs.push([m.index, m.index + m[0].length, [...where.keys()], m[0], where]);
  }
  if (runs.length < 2) return [];
  /* hexBefore[i]: how many runs before run i look like hex tokens: two or more characters, 0-9 a-f only, WITH a digit
     (review round 31: be, add, Dec and face are words, and counting them leaked a hex key given with prose between). */
  const hexBefore = new Int32Array(runs.length + 1);
  for (let i = 0; i < runs.length; i += 1) {
    const r = runs[i][3];
    hexBefore[i + 1] = hexBefore[i] + (r.length >= 2 && /^[0-9a-f]+$/i.test(r) && /[0-9]/.test(r) ? 1 : 0);
  }
  const present = new Set();
  const at = new Map();   // piece -> the runs offering it, in order
  runs.forEach((r, i) => { for (const t of r[2]) { present.add(t); if (!at.has(t)) at.set(t, []); at.get(t).push(i); } });
  /* Only the lengths some run has are tried, and each slice is charged by its length (review round 3). */
  const lengths = [...new Set([...present].map((t) => t.length))].sort((a, b) => a - b);
  /* Whether f from `at` to its end can be spelled from runs present in the text at all (a word break over `present`),
     once per form and start: a form the text cannot spell is never walked (review round 1: 2,000 held values each
     walked from every "0" in a long table withheld it). */
  const spellable = new Map();
  const viable = new Map();
  const canSpell = (f, from) => {
    const key = from + '|' + f;
    if (spellable.has(key)) return spellable.get(key);
    const ok = new Uint8Array(f.length + 1);
    ok[f.length] = 1;
    for (let i = f.length - 1; i >= from; i -= 1) {
      for (const l of lengths) {
        if (i + l > f.length || ok[i]) break;
        if (!ok[i + l]) continue;
        budget -= chunksOf(l);   // a slice of l characters, hashed: charged as the word walk charges a comparison
        if (present.has(f.slice(i, i + l))) ok[i] = 1;
      }
      if (budget < 0) break;
    }
    spellable.set(key, ok[from] === 1);
    return ok[from] === 1;
  };
  let ns = null;
  /* Completed walks by form and the run they finished on: only the LATEST start is masked (review round 3: an earlier
     mention of the key's first characters walked through the prose between and masked a "1" and a "2" on the way;
     the word walk keeps the latest start for the same reason). */
  const completed = new Map();
  /* Latest start first, with one set of explored points per form shared by every start (review round 9: each mention
     of a shared opening re-walked every form, so a reply naming a JWT header's chunks was withheld). A point a later
     start already explored can only complete at runs that start already completed at, which the latest-start rule
     keeps; so an earlier start skips it, and the work per form is bounded by its points, not by its mentions.
     A point that was queued but never expanded (the search stops at its first completion) is skipped too, so an
     earlier start whose only way to finish runs through such a point is not tried; that is the abandoned-first-try
     case named under "Not covered". */
  const seenByForm = new Map();
  for (let r = runs.length - 1; r >= 0; r -= 1) {
    for (const open of runs[r][2]) {
      if (open.length >= OPENING_LEN) continue;   // the word walk starts these
      /* Not from a single character (review round 5): text listing single characters ("A B C ... 0 1 2") makes
         every form spellable, and each lone character then walked against every held value and the reply was
         withheld. A single character still continues a walk. */
      if (open.length < 2) continue;
      /* The forms this opening could complete, worked out once per opening (a long table repeats "0" hundreds of
         times against the same 2,000 forms). */
      let cands = viable.get(open);
      if (!cands) {
        cands = (knownByShort.get(open) || []).filter((f) => canSpell(f, open.length));
        if (budget < 0) return null;
        viable.set(open, cands);
      }
      for (const f of cands) {
        if ((budget -= 1) < 0) return null;
        if (!ns) {
          ns = new Int32Array(text.length + 1);
          for (let i = 0; i < text.length; i += 1) ns[i + 1] = ns[i] + (/\s/.test(text[i]) ? 0 : 1);
        }
        const bound = SPLIT_REACH * f.length;
        /* A hex form (a held hex token, a vendor key's hex body) may skip at most SHORT_HEX_SKIP_MAX hex-looking runs
           between two of its pieces: lone a to f letters and digits spell any hex form, so a path hopping over hex-dense
           text (a dump, a numbered hex list) masked its tokens and line numbers (review round 27), while ordinary prose
           between a real key's chunks skips words (review round 30: a total-span cap, the first fix, broke that). */
        const hexForm = /^[0-9a-f]+$/i.test(f);
        /* Only the runs that ARE the form's next piece are visited (review round 7: scanning every run in reach, and
           charging each, withheld a reply that listed its characters and named a shared opening like eyJ): from each
           reached point, the few piece lengths the text has, looked up in `at`, and the next such runs within reach
           of the run that got there. Every path is followed, not only the first to reach a point. */
        const queue = [{ pos: open.length, run: r, prev: null, piece: open }];
        if (!seenByForm.has(f)) seenByForm.set(f, new Set());
        const seen = seenByForm.get(f);
        let end = null;
        for (let qi = 0; qi < queue.length && !end; qi += 1) {
          const node = queue[qi];
          if ((budget -= 1) < 0) return null;
          for (const l of lengths) {
            if (node.pos + l > f.length) break;
            budget -= chunksOf(l);
            const list = at.get(f.slice(node.pos, node.pos + l));
            if (!list) continue;
            let lo = 0, hi = list.length;
            while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] <= node.run) lo = mid + 1; else hi = mid; }
            for (let k = lo; k < list.length; k += 1) {
              const s = list[k];
              if (ns[runs[s][0]] - ns[runs[node.run][1]] > bound) break;
              if (hexForm && hexBefore[s] - hexBefore[node.run + 1] > SHORT_HEX_SKIP_MAX) break;
              if ((budget -= 1) < 0) return null;
              const key = (node.pos + l) + ':' + s;
              if (seen.has(key)) continue;
              seen.add(key);
              const next = { pos: node.pos + l, run: s, prev: node, piece: f.slice(node.pos, node.pos + l) };
              if (next.pos === f.length) { end = next; break; }
              queue.push(next);
            }
            if (end) break;
          }
        }
        let done = null;
        if (end) { done = []; for (let n = end; n; n = n.prev) done.unshift([n.run, n.piece, n.pos]); }
        if (!done || done.filter(([, t]) => !plainWordRun(t)).length < SHORT_WALK_MIN_KEYLIKE) continue;
        const key = f + '|' + done[done.length - 1][0];
        const had = completed.get(key);
        if (!had) completed.set(key, { done, head: shortHead.get(f) || 0 });   // starts run latest first: the first completion here is the latest
      }
    }
  }
  const spans = [];
  const nearPieces = (k, f, head, cuts) => {
    budget -= runs[k][4].size;   // the masking after a completion is charged too (review round 20)
    for (const [t, places] of runs[k][4]) {
      /* Three characters or more (review round 18: "c4" in "White played c4" is a slice of many keys; a two-character
         coincidence is ordinary, a three-character non-plain one is not). */
      if (t.length < 3 || plainWordRun(t)) continue;
      /* Only a slice that lines up with the key's own chunks at one end at least (starts or ends where the completed path
         cut it): a slice across two chunks at neither end is an ordinary token as easily (review round 19: "TLS" spanned
         EFT and LSU). One end, since a path that ends on a run written without separators (2nWc4d) leaves no cut inside. */
      let aligned = false;
      for (let q = f.indexOf(t, head); q >= 0 && !aligned; q = f.indexOf(t, q + 1)) aligned = cuts.has(q) || cuts.has(q + t.length);
      if (!aligned) continue;
      for (const [a, b] of places) spans.push([runs[k][0] + a, runs[k][0] + b]);
    }
  };
  const pieceSpan = (i, t) => {
    /* Only the piece, where it sits in its run (not a label glued to it: review rounds 2 and 15); every place it sits
       when it is not a plain word (review round 16), the first when it is. */
    const places = runs[i][4].get(t);
    for (const [a, b] of plainWordRun(t) ? places.slice(0, 1) : places) spans.push([runs[i][0] + a, runs[i][0] + b]);
  };
  for (const [key, { done, head }] of completed) {
    const f = key.slice(0, key.lastIndexOf('|'));
    const first = done[0][0], last = done[done.length - 1][0];
    /* Every run near the key holding a piece that is a non-plain slice of it (past its public head), from one reach
       before the first chunk to the last: the search ends on the shortest path, so a regrouped repeat (2nW/c4d, Zq8vLm
       3pRt6w) or an abandoned first try left chunks off the path showing (review round 17). Non-plain only, so an
       ordinary "1" or "the" nearby stays (review rounds 3 and 11). */
    /* Where the path cut the key: each piece's ends, and inside a joined piece (Xy9kHb2nWc4d written Xy9-kHb-2nW-c4d)
       every separator it spanned in its run. */
    const cuts = new Set([0]);
    for (const [i, t, pos] of done) {
      const from = pos - t.length;
      cuts.add(from); cuts.add(pos);
      const [a, b] = runs[i][4].get(t)[0];
      let n = 0;
      for (const ch of runs[i][3].slice(a, b)) { if (/[=_+/-]/.test(ch)) cuts.add(from + n); else n += 1; }
    }
    const reachBack = ns[runs[first][0]] - SPLIT_REACH * f.length;
    for (let k = first - 1; k >= 0 && ns[runs[k][1]] >= reachBack && budget >= 0; k -= 1) nearPieces(k, f, head, cuts);
    for (let k = first + 1; k < last && budget >= 0; k += 1) nearPieces(k, f, head, cuts);
    /* And one reach after the last chunk, as before the first (review round 23: a regrouped repeat after the key showed). */
    const reachOn = ns[runs[last][1]] + SPLIT_REACH * f.length;
    for (let k = last + 1; k < runs.length && ns[runs[k][0]] <= reachOn && budget >= 0; k += 1) nearPieces(k, f, head, cuts);
    if (budget < 0) return null;
    for (const [i, t, pos] of done) {
      if (pos <= head) continue;   // wholly inside the public head: assembled from, not masked
      pieceSpan(i, t);
      /* And every other copy of the same piece between the key's first and last chunk: the search keeps one path,
         which can run through a repeated copy and leave the one that was really the key's showing (review rounds 9
         and 10). Not for a piece that is a plain word ("is", "the", "2"): its copies are ordinary words (review round
         11), and what a repeated plain-word chunk can leave showing is that word. */
      if (t.length >= 3 && !plainWordRun(t)) {
        const copies = at.get(t) || [];
        budget -= copies.length;   // charged, as nearPieces is (review round 24)
        for (const k of copies) if (k !== i && k > first && k < last) pieceSpan(k, t);
      }
    }
  }
  return budget < 0 ? null : spans;   // the masking above spent past the budget: withheld, as elsewhere
}
/* How many characters of text[from, to) are not whitespace, counting no further than `cap + 1`. */
function nonSpaceIn(text, from, to, cap = Infinity) {
  let n = 0;
  for (let i = from; i < to && n <= cap; i += 1) if (!/\s/.test(text[i])) n += 1;
  return n;
}
const WITHHELD = `${'••••'} (Kosmos removed a password or key from this message.)`;
/* When the search for a split key ran out of its budget (review round 19): nothing may have been found, so the
   message is withheld, and it does not claim a key was removed. */
const UNCHECKED = `${'••••'} (Kosmos could not finish checking this message for passwords or keys, so it is not shown.)`;
const MAX_KNOWN_VALUES = 2000;

/* A sign-in inside a link, scheme://user:password@host: the password is masked, the rest kept. */
const URL_CREDENTIAL = /\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/]{1,100}:)([^\s@/]{1,200})@/gi;

/* "password = hunter2", "API_KEY: abc...", "token=..." : the VALUE is masked and the name kept, so
   the sentence still reads. Six characters or more, so "token: none" and prose survive. */
/* A secret word, then up to two more name parts, so SECRET_KEY, SECRET_KEY_BASE and API_KEY_ID are
   caught as well as SECRET (review round 3). */
const SECRET_NAMES = '(?:password|passwd|passphrase|secret(?:[_-]?key)?|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)(?:[_-][A-Za-z0-9]{1,20}){0,2}';
const ASSIGNMENT = new RegExp(`\\b((?:[A-Za-z0-9]{1,40}[_-])?${SECRET_NAMES}["']?[ \\t]{0,3}[:=][ \\t]{0,3}["']?)([^\\s"'\`,;<>]{6,400})`, 'gi');
/* The same in words, "your password is hunter2hunter", "the API key is: AbC123...". The value must
   hold a digit or a symbol, so "the password is required" stays readable. */
const SPOKEN = new RegExp(`\\b(${SECRET_NAMES.replace('api[_-]?key', 'api[_ -]?key').replace('access[_-]?key', 'access[_ -]?key').replace('private[_-]?key', 'private[_ -]?key').replace('secret(?:[_-]?key)?', 'secret(?:[_ -]?key)?')}[ \\t]{1,3}(?:is|was)(?:[ \\t]{0,3}:[ \\t]{0,3}|[ \\t]{1,3})["'\`]?)([^\\s"'\`,;<>]{6,400})`, 'gi');
/* A bare "key" only with = or : and a value holding a digit (a hex key, say): "key: Enter" survives. */
const BARE_KEY = /\b(key["']?[ \t]{0,3}[:=][ \t]{0,3}["']?)([^\s"'`,;<>]{8,400})/gi;
/* The sentence's own closing punctuation stays outside the mask ("... is hunter2hunter." keeps its stop). */
/* Only a full stop or a closing bracket: "!" and "?" are common last characters of a real password. */
const splitTail = (v) => { const t = /[.)\]]+$/.exec(v); return t ? [v.slice(0, t.index), t[0]] : [v, '']; };
/* The shape of a value worth hiding: letters with a digit or a symbol in them, and not a path. Plain
   words ("Password: required", "Token: Settings") are a form being explained, not a secret. */
/* Round 4: a digit is required (a word in brackets, "(leave blank)", and a setting's name,
   KOSMOS_AGENT_TOKEN, are not secrets). A password of letters and symbols only is the trade-off. */
/* A slash is an ordinary base64 character. slashKey tells a base64 key from a file path: it starts with 32 or more
   characters of the base64 alphabet, ending the value or followed by code punctuation, with both letter cases and a
   digit, and either two pieces between slashes that do not read as folder names or one such piece of 14 or more.
   readsAsFolder: a number of up to 8 digits; a piece in one letter case (agent1, 2024q3reports); a mixed one under 12
   characters with its digits in one place (OpenAI, iPhone15, S3Browser); or a longer one whose letters run in parts of
   three or more on average (CoreSimulator, OpenAIProjects), with at most one number of up to 4 digits; five or more
   when letters follow the number (QuarterlyReport2024Final). */
const SLASH_RUN = /^([A-Za-z0-9+/]{32,400})={0,2}(?=$|[)}\]&|?!])/;
const readsAsFolder = (p) => {
  if (/^[0-9]+$/.test(p)) return p.length <= 8;
  if (p.includes('+')) return false;
  if (!/[a-z]/.test(p) || !/[A-Z]/.test(p)) return true;
  if (p.length < 12) return (p.match(/[0-9]+/g) || []).length <= 1;
  const letters = p.replace(/[0-9]{1,4}/, '');   // one number, wherever it stands
  const least = /[0-9][A-Za-z]/.test(p) ? 5 : 3;
  return /^[A-Za-z]+$/.test(letters) && letters.length >= least * letters.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g).length;
};
const slashKey = (v) => {
  const run = (SLASH_RUN.exec(v) || [])[1] || '';
  if (!/[a-z]/.test(run) || !/[A-Z]/.test(run) || !/[0-9]/.test(run)) return false;
  const odd = run.split('/').filter((p) => p && !readsAsFolder(p));
  return odd.length >= 2 || odd.some((p) => p.length >= 14);
};
const looksLikeSecretValue = (v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v) && (!/^[~/(<[]/.test(v) || slashKey(v));
/* secretAccessKey, the name an AWS or R2 key has in JSON and in code. In code the value is often another name
   (env.R2_SECRET_ACCESS_KEY, config.s3.secretAccessKey, s3Secret), so here the value must have the shape of a key: only
   characters a key is made of, code punctuation after them at most, and 32 or more of them, or 16 or more with 3 digits.
   Capitals joined by underscores are a setting's name. */
const JSON_KEY = /\b((?:[A-Za-z0-9_-]{0,40})secretAccessKey["'`]?[ \t]{0,3}[:=][ \t]{0,3}["'`]?)([A-Za-z0-9+/_=-]{16,400})(?=[)}\]&|?!.]*(?:[\s"'`,;<>]|$))/gi;
const jsonKeyValue = (v) => looksLikeSecretValue(v) && !/^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(v)
  && (v.length >= 32 || v.replace(/[^0-9]/g, '').length >= 3);
/* The same with no name beside it: exactly 40 base64 characters standing alone (the shape of an AWS secret access key),
   with a slash first or two together. Exactly 40 and not part of a longer path or address, on purpose. */
const BARE_SLASH_KEY = /(?<![A-Za-z0-9+/_.~%-])(?=\/|[A-Za-z0-9+/]*\/\/)[A-Za-z0-9+/]{40}(?![A-Za-z0-9+/_=%-]|\.[A-Za-z0-9])/g;
const hasDigitOrSymbol = looksLikeSecretValue;

/* A long run with upper case, lower case and a digit in it, and not all hex: the shape of a token
   no named pattern knows. Hex-only runs (git commits, checksums) are left alone. */
/* A run may hold slashes (base64 does); a path is told apart in looksRandom (a leading / or ~, or isPlainPath, #5558). */
const LONG_TOKEN = /[A-Za-z0-9+/_-]{32,600}={0,2}/g;
function isPlainPath(run) {
  const segs = run.split('/').filter(Boolean);
  if (segs.length < 2) return false;
  /* #5558: a relative path made only of plain pieces is not a token. Split at /, then at - and _, and judge each
     piece WHOLE (never split further, so a random chunk cannot be peeled into word-like parts). Plain pieces:
       a number of up to 8 digits;
       a word: 3 to 12 letters, lowercase or Capitalized, at least a sixth of them vowels, no 4 consonants in a row
         (y counts as a consonant), no q without u (random letter runs such as goxswayqboz fail; so do a few real
         words like firstrun, which only keeps them masked);
       a word then up to 4 digits (win32, arm64);
       a date or timestamp that is a real 19xx/20xx date and, when it has one, a real time (20260926, 20260926T1625,
         20260913T052847Z);
       an architecture (x64, x86).
     The path also needs at least two segments, at least one word, no segment over 40 characters, and at most 8
     digits outside its first date, so a numeric secret cut into short numbers stays a token. Not madeOfWords'
     wordLike: that one needs a quarter vowels, so "plans" fails it and nearly every real path would stay masked.
     Residual: a secret built from pronounceable syllable pieces, cut by slashes, with up to 8 digits besides one
     real date and time. */
  const word = (w) => {
    if (!/^(?:[a-z]{3,12}|[A-Z][a-z]{2,11})$/.test(w)) return false;
    const l = w.toLowerCase();
    const vowels = (l.match(/[aeiou]/g) || []).length;
    return vowels * 6 >= l.length && !/[^aeiou]{4}/.test(l) && !/q(?!u)/.test(l);
  };
  const isDate = (p) => /^(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])(?:T(?:[01][0-9]|2[0-3])(?:[0-5][0-9]){0,2}Z?)?$/.test(p);
  const pieceOk = (p) => /^[0-9]{1,8}$/.test(p)
    || word(p)
    || ((m) => !!m && word(m[1]))(p.match(/^([A-Za-z]+)[0-9]{1,4}$/))
    || isDate(p)
    || /^x(?:64|86)$/.test(p);
  const pieces = segs.flatMap((seg) => seg.split(/[-_]/).filter(Boolean));
  if (!(segs.every((seg) => seg.length <= 40) && pieces.every(pieceOk) && pieces.some(word))) return false;
  let digits = 0;
  let dateSeen = false;
  for (const p of pieces) {
    if (!dateSeen && isDate(p)) { dateSeen = true; continue; }
    digits += (p.match(/[0-9]/g) || []).length;
  }
  return digits <= 8;
}

/* kosmos#10787: shapes the random-run rule reads as keys that are plainly not keys, for a caller that loses something
   real on a false alarm (the backup stores a changed copy, or leaves a binary file out) and asks for it with
   { plain: true }. Callers that only hide text from view keep the old rule: hiding a link there costs nothing. Every
   named key rule still runs first.
   A run is plain when, split at / and then at - and _, every piece is one of:
     a word (3 to 20 letters, a sixth of them vowels, y counting as one inside a word, no 5 consonants in a row, no q
       without u), or Capitalized words
       run together (GardenTools), or a word with a number of up to 3 digits after it (erc20);
     a mark, fewer than its words (or as many beside a full first date, as one acronym and one number with a unit
       from UNIT_MARK, like PCH and 500mi), and at most 2 (or up to 4 when words outnumber them 3 to 2): one or two lowercase
       letters (as, ai) or a capital with one (St, Dr), three lowercase letters standing alone between slashes (pmc), an acronym of 2 to 5 capitals (PDF), one or two letters with a number of up to 4 digits (r03,
       hb1234), capitals with a number (PMC1234567), or a number with a unit of up to 3 letters (500mi); a mark's digits
       count toward the cap, and a run holds at most one mark with 3 or more digits, none beside
       a free site id;
     a number of up to 8 digits; a year (19xx, 20xx), a date or a timestamp (as isPlainPath reads one), /YYYY/MM/DD/ and
       YYYY-MM-DD read as one date; one whole segment of 5 to 9 digits (a site's id: questions/78123456), not counted;
     tree, commit, commits or blob (not counted as words), and one commit id (7 to 40 lowercase hex) right after any of
       them;
   with at least two words, at least four pieces in a slug with no /, and at most 8 digits, counting every digit but
   those of the first date and the commit id (review: Renet's attack on kosmos#10787). Residual: a secret cut into
   pronounceable lowercase pieces with - or / between them, and (slice 3) one acronym and one number with a unit beside
   two words and a first date of exactly 8 digits. */

function plainShape(run) {
  const longWord = (w) => {
    if (!/^(?:[a-z]{3,20}|[A-Z][a-z]{2,19})$/.test(w)) return false;
    const l = w.toLowerCase();
    return (l.match(/[aeiou]|(?!^)y/g) || []).length * 6 >= l.length && !/[^aeiouy]{5}/.test(l) && !/q(?!u)/.test(l);
  };
  const word = (w) => longWord(w) || ((ps) => !!ps && ps.join('') === w && ps.length <= 4 && ps.every(longWord))(w.match(/[A-Z][a-z]+/g));
  const isDate = (p) => /^(?:19|20)[0-9]{2}(?:(?:0[1-9]|1[0-2])(?:(?:0[1-9]|[12][0-9]|3[01])(?:T(?:[01][0-9]|2[0-3])(?:[0-5][0-9]){0,2}Z?)?)?)?$/.test(p);
  const body = run.replace(/=+$/, '')
    .replace(/(^|\/)((?:19|20)[0-9]{2})\/(0[1-9]|1[0-2])(?:\/(0[1-9]|[12][0-9]|3[01]))?(?=\/|$)/, (m, a, y, mo, d) => a + y + mo + (d || ''))
    // kosmos#10787 slice 3: a dash date (2026-06-29) between - _ or / is one date, as the slash date above is; split at
    // the dashes it read as a year and two stray numbers (4 counted digits) in a dated document title.
    .replace(/(^|[/_-])((?:19|20)[0-9]{2})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(?=[/_-]|$)/, (m, a, y, mo, d) => a + y + mo + d);
  const segs = body.split('/').filter(Boolean);
  if (!segs.length || segs.some((seg) => seg.length > 200)) return false;
  const GIT_WORD = /^(?:tree|commit|commits|blob)$/;
  const ABBR = /^(?:llm|llms|gpt|sql|ssh|http|https|html|npm|vpn|dns|tls|ssl|csv|tsv|jwt|sdk|crm|rss|cms|ssd|hdd|cpu|gpu|tpu|ram|url|urls|xml|json|yaml|toml|mvp|kpi|seo|ux|qa|cdn|dll|exe|vm|vms|nlp|cli|gui|ide|orm|smtp|imap|tcp|udp|ssr|spa|pwa|erp|b2b|b2c|k8s|i18n|a11y|l10n|p2p|mp3|mp4|hdr|nft|nfts|lgtm|tldr|wip|eta|ceo|cto|cfo|hr|pr|prs|ci|cd|vs|diy|faq|faqs|css|js|ts|grpc|gpg|gcc|llvm|zsh|bbc|cnn|nfl|nba)$/;
  const UNIT_MARK = /^[0-9]{1,4}(?:mi|km|m|cm|mm|ft|yd|kg|g|lb|lbs|oz|ml|kb|mb|gb|tb|mph|kph|px|hr|h|min|s|ms|d|wk|mo|yr|yrs)$/;
  const PATH_NAME = /^(?:src|pkg|cmd|img|imgs|css|scss|js|ts|tsx|jsx|bin|etc|tmp|dist|www|cdn|svg|png|jpg|pdf|md|wp|amp)$/;
  let words = 0; let digits = 0; let pieces = 0; let marks = 0; let prev = ''; let commitSeen = false; let dateSeen = false; let fullDate = false; let acronyms = 0; let units = 0; let unitDigits = 0; let looseMarks = 0; let idSeen = false; let heavy = 0;
  const digitsOf = (p) => (p.match(/[0-9]/g) || []).length;
  for (const seg of segs) {
    if (!commitSeen && /^[0-9a-f]{7,40}$/.test(seg) && !isDate(seg) && GIT_WORD.test(prev)) { commitSeen = true; prev = seg; pieces++; continue; }
    if (!idSeen && /^[0-9]{5,9}$/.test(seg) && !isDate(seg)) { idSeen = true; prev = seg; pieces++; continue; }
    for (const p of seg.split(/[-_]/).filter(Boolean)) {
      pieces++;
      const wn = /^([A-Za-z]{3,20})([0-9]{1,3})$/.exec(p);
      if (GIT_WORD.test(p) || PATH_NAME.test(p)) { /* allowed, not counted as a word */ }
      else if (word(p)) words++;
      else if (wn && word(wn[1])) { words++; digits += wn[2].length; }
      // Round 5: a common abbreviation (llm, html, k8s; ABBR), and a mixed-case name whose letters read as a word
      // (macOS, iPhone, eBay), are marks too: bounded like every mark, by the words around them. A list, not a shape:
      // any lowercase shape wide enough for these also matched random chunks of keys.
      else if (/^[a-z]{1,2}$/.test(p) || /^[A-Z][a-z]?$/.test(p) || /^[A-Z]{2,5}$/.test(p) || (p === seg && /^[a-z]{3}$/.test(p))
        || ABBR.test(p) || (/[a-z]/.test(p) && /[A-Z]/.test(p) && /^[A-Za-z]{3,12}$/.test(p) && longWord(p.toLowerCase()))) {
        marks++;
        if (/^[A-Z]{2,5}$/.test(p)) acronyms++; else looseMarks++;
      }
      // with a number: r03, hb1234, html5 and gpt4o (ABBR), PMC1234567, a unit (500mi, 4K, 512GB), M3, OAuth2
      else if (/^[a-z]{1,2}[0-9]{1,4}$/.test(p) || /^[0-9]{1,4}[A-Za-z]{1,3}$/.test(p) || /^[A-Z]{1,5}[0-9]{1,8}$/.test(p)
        || ((m) => !!m && ABBR.test(m[1]))(/^([a-z]{2,5})[0-9]{1,2}o?$/.exec(p))
        || ((m) => !!m && /[a-z]/.test(m[1]) && /[A-Z]/.test(m[1]) && longWord(m[1].toLowerCase()))(/^([A-Za-z]{3,12})[0-9]{1,2}$/.exec(p))) {
        marks++; digits += digitsOf(p);
        if (UNIT_MARK.test(p)) { units++; unitDigits += digitsOf(p); } else looseMarks++;
        if (digitsOf(p) >= 3) heavy++;
      }
      else if (isDate(p)) { if (dateSeen) digits += digitsOf(p); else fullDate = p.length === 8; dateSeen = true; }
      // a plain number of 6 or more digits holds as much as a heavy mark (round 5): it counts as one (a ZIP code does not)
      else if (/^[0-9]{1,8}$/.test(p)) { digits += p.length; if (p.length >= 6) heavy++; }
      else return false;
    }
    prev = seg;
  }
  // Round 4: a mark with 3 or more digits holds as much as a short key: one per run, and
  // none beside a free site id, so they cannot stack into one.
  if (heavy > 1 || (heavy && idSeen)) return false;
  // kosmos#10787 slice 3: marks may equal words only beside a first date of exactly YYYYMMDD, only as one acronym of
  // 2 to 5 capitals (PCH) and one number with a unit from UNIT_MARK's list (500mi), and with nothing else free or
  // counted: no site id, no commit id, no digit but the unit's.
  const marksOk = marks < words || (marks === words && fullDate && looseMarks === 0 && acronyms <= 1 && units <= 1
    && !idSeen && !commitSeen && digits === unitDigits);
  if (digits > 8 || !marksOk || (marks > 2 && (marks > 4 || marks * 3 > words * 2))) return false;
  return words >= 2 && (segs.length >= 2 || pieces >= 4);
}

function looksRandom(run, plain) {
  if (plain && plainShape(run)) return false;
  /* A slash is part of base64 (an AWS secret access key has them), but a run that starts like a path
     (/Users/..., ~/..., //host) is a path, and only the letters and digits are judged. */
  if (/^[/~]/.test(run) || run.includes('//')) return false;
  /* #5558: a path made of plain segments (.claude/plans/avatar-4038-20260926T1625.md reaches here as
     `claude/plans/avatar-4038-20260926T1625`: the leading dot is not in the run) is not a token; isPlainPath says what
     a plain piece is. A run with any other piece (a random chunk, a digit run with stray letters) is judged below. */
  if (run.includes('/') && isPlainPath(run)) return false;
  const s = run.replace(/[/=]/g, '');
  if (!(/[A-Za-z]/.test(s) && /[0-9]/.test(s)) || /^[0-9a-fA-F]+$/.test(s)) return false;
  /* Digits in two or more separate places: a random token scatters them (round 4 measured 10% of random
     32-character tokens slipping past a stricter rule). */
  if ((s.match(/[0-9]+/g) || []).length < 2) return false;
  /* A long name made of words (AddNewSetupGuide2SecretMasking2026, a flag, a branch, a class) is not a
     token: split at the case changes and digits, every piece reads as a word (three letters with a vowel)
     or a number. Random text almost never splits that way. */
  const pieces = s.replace(/[+_-]/g, ' ').match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[0-9]+/g) || [];
  const wordish = (p) => /^[0-9]+$/.test(p) || (p.length >= 3 && /[aeiouy]/i.test(p));
  if (pieces.length >= 4 && pieces.every(wordish)) return false;
  /* A link slug or a file name made of words (Getting-Started-With-Your-First-Agent-2026) is not a token:
     four or more short parts joined by - or _. */
  const parts = s.split(/[-_]/);
  return !(parts.length >= 4 && parts.every((p) => p.length <= 12));
}

/**
 * { text, fired } where `fired` is [{ kind, count }] in the order the kinds first fired; empty
 * when nothing was masked. A non-string comes back unchanged with nothing fired.
 */
/* Results by text, for the held set in force (review round 23): the board masks every served row of the guide's
   thread on every read, and a reply that fills the walk's budget costs about a second, so a stored reply is not
   searched again on each poll. Cleared whenever the held set changes; bounded, oldest out first. */
const MASK_CACHE_MAX = 1000;
const MASK_CACHE_TEXT_MAX = 65536;
/* And by characters held, texts and results together (review round 25: 1,000 entries of 64K each is 128MB). */
const MASK_CACHE_CHARS_MAX = 4000000;
let maskCacheChars = 0;
const maskCache = new Map();
function mask(text, opts) {
  const plain = !!(opts && opts.plain);
  if (typeof text !== 'string' || !text) return maskFresh(text, plain);
  /* A long text is cached by its hash (review round 31: a stored row over the limit paid the full search on every
     poll), so the cache holds only its result. */
  const key = (plain ? 'p' : 'o') + (text.length > MASK_CACHE_TEXT_MAX ? `#${require('crypto').createHash('sha256').update(text).digest('hex')}` : text);   // the option is part of the key (#10787)
  const hit = maskCache.get(key);
  if (hit) return { text: hit.text, fired: hit.fired.map((f) => ({ ...f })) };
  const out = maskFresh(text, plain);
  const cost = key.length + out.text.length;
  /* One result larger than the whole bound is not kept (review round 33: it evicted everything and stayed anyway). */
  if (cost > MASK_CACHE_CHARS_MAX) return out;
  while (maskCache.size && (maskCache.size >= MASK_CACHE_MAX || maskCacheChars + cost > MASK_CACHE_CHARS_MAX)) {
    const [oldest, was] = maskCache.entries().next().value;
    maskCacheChars -= oldest.length + was.text.length;
    maskCache.delete(oldest);
  }
  maskCache.set(key, { text: out.text, fired: out.fired.map((f) => ({ ...f })) });
  maskCacheChars += cost;
  return out;
}
/* kosmos#11911: mask() without the cache, for a one-off read of many short texts (a handoff, line by line). Through
   mask() each line would take a cache slot, evicting the stored rows that are masked again on every poll, and would
   keep the file's raw lines, secrets included, in the board's memory. */
function maskUncached(text, opts) { return maskFresh(text, !!(opts && opts.plain)); }
/* kosmos#12112: the longest text searched, in UTF-16 units. The searches below keep several copies of the text, each
   with a position map as long as it (about 130 bytes a character with a held value), so a longer text is refused
   before any of them runs, as a search that could not finish is: UNCHECKED, counted as split_search_limit, which every
   caller already refuses on. Measured under a 1 GB old-space cap (the data-export scan worker's) with a value held:
   8 MiB of ordinary short lines peaks near 1.1 GB RSS and finishes, 16 MiB ran out of memory on main. The backup scan
   also runs on the board's own thread, where that shape crashed the board (kosmos#12112's second comment). */
const MASK_TEXT_MAX = 8 * 1024 * 1024;
function maskFresh(text, plain) {
  if (typeof text !== 'string' || !text) return { text, fired: [] };
  const counts = new Map();
  const hit = (kind) => { counts.set(kind, (counts.get(kind) || 0) + 1); };
  const report = () => [...counts].map(([kind, count]) => ({ kind, count }));
  if (text.length > MASK_TEXT_MAX) { hit('split_search_limit'); return { text: UNCHECKED, fired: report() }; }
  let original = text.replace(ZERO_WIDTH, '');
  /* The tricks first, on the ORIGINAL text: a known value, or a key shape, that exists only once a split
     or a spacing is undone is masked where its pieces sit in the text, line break included. Done before
     the ordinary masking, because masking the first half of a split key would hide the evidence and
     leave the second half showing. */
  const { str: norm, map } = normalisedCopy(original);
  const spans = [];
  /* #3769 (Ice Cream Kitty's re-check after #3800): a HELD value written with other characters between its
     pieces, a table row per chunk (| Ab3d | Ef7h |) or one character at a time (s,k,-,a,n,t), is not joined
     by the copy above, which only closes line breaks and single spaces. So a second copy keeps ONLY the
     characters a key is made of, and is searched for held values alone: prose is never matched against
     it, and a 12-character-or-longer held value does not assemble itself from unrelated words. A hit is
     masked from its first piece to its last. An occurrence that is already contiguous in the text is
     left to the ordinary pass below (it is the same value, masked as known_secret).
     Two copies, because the noise between pieces comes in two kinds: characters no key uses (| , ; . and
     spaces), which the first copy drops, and SHORT runs of key characters, such as a table's row number or
     its --- divider (| 0 | Ab3dEf7h |), which the second copy drops by keeping only runs of four or more. */
  if (knownByPrefix.size) {
    const identity = Array.from({ length: original.length }, (_, i) => i);   // UTF-16 positions, as slice uses
    const allKeyChars = deleting(original, identity, /[^A-Za-z0-9_+/=-]+/g, (m) => [m.index, m.index + m[0].length]);
    const longRuns = deleting(original, identity, /[A-Za-z0-9_+/=-]{1,3}(?![A-Za-z0-9_+/=-])|[^A-Za-z0-9_+/=-]+/g,
      (m) => (m.index > 0 && /[A-Za-z0-9_+/=-]/.test(original[m.index - 1]) && /^[A-Za-z0-9_+/=-]/.test(m[0]) ? null : [m.index, m.index + m[0].length]));
    /* #3935 (review round 13): a key in chunks joined by its own separators, licence-key style
       (Qw8e-Rt2y-Ui9o-...), is one run to both copies above, so it was never joined. This copy drops - and _
       too. A held form containing either cannot occur in it, so only forms without them are ever found here. */
    const noSeps = deleting(original, identity, /[^A-Za-z0-9+/=]+/g, (m) => [m.index, m.index + m[0].length]);
    /* With no - or _ in the text the third copy is the first one again: not searched twice (review round 14). */
    for (const copy of noSeps.str === allKeyChars.str ? [allKeyChars, longRuns] : [allKeyChars, longRuns, noSeps]) {
      if (copy.str === original) continue;
      for (const f of knownFormsIn(copy.str)) {
        let at = copy.str.indexOf(f);
        while (at !== -1) {
          const from = copy.map[at], to = copy.map[at + f.length - 1] + 1;
          /* Local only (review round 1): without a bound, a held value that two ordinary words happen to
             spell, thousands of characters apart, masked all the text between them. The bound counts only
             the NON-WHITESPACE characters in the span (review round 2): column padding in an aligned table is
             layout, not noise, and measuring raw distance let an ordinary padded table leak the whole key.
             Real splits carry little else (a row number and two pipes per chunk); four times the value is
             generous for them and far below a swallowed table. */
          if (to - from !== f.length && nonSpaceIn(original, from, to, SPLIT_REACH * f.length) <= SPLIT_REACH * f.length) spans.push([from, to]);
          at = copy.str.indexOf(f, at + f.length);
        }
      }
    }
    /* #3935: and with WORDS between the pieces, which neither copy above can skip. */
    const words = wordSkippingSpans(original);
    if (!words) { hit('split_search_limit'); return { text: UNCHECKED, fired: report() }; }
    for (const s of words) spans.push(s);
    /* #3995 gap 4: and chunks shorter than OPENING_LEN, assembled whole or not at all. */
    const shorts = shortChunkSpans(original);
    if (!shorts) { hit('split_search_limit'); return { text: UNCHECKED, fired: report() }; }
    for (const s of shorts) spans.push(s);
    for (const s of fragmentsIn(original)) spans.push(s);
    /* #3995: and with the characters no key uses deleted, except whitespace: a held password with symbols in it,
       given without its opening (Lm3p#Rt6w$Xy9k), is cut by them into runs under FRAGMENT_LEN. Whitespace stays,
       so words are not joined across it. */
    const unpunct = deleting(original, identity, /[^A-Za-z0-9_+/=\s-]+/g, (m) => [m.index, m.index + m[0].length]);
    if (unpunct.str !== original) {
      /* Only the runs of the TEXT that hold a matching slice's characters are masked (review round 1): the whole
         joined run took a JSON object, a CSV row or a URL glued to the key with it. This copy is made for nearly
         every reply (ordinary punctuation), and costs about 65ms on 50,000 characters of it (review round 2),
         linear, and inside the budget the word walk states above. */
      const isKeyChar = (c) => /[A-Za-z0-9_+/=-]/.test(c);
      const seen = new Set();
      const found = [];
      for (const [a, b] of fragmentSlicesIn(unpunct.str)) {
        for (let k = a; k < b; k += 1) {
          let from = unpunct.map[k], to = from + 1;
          if (seen.has(from)) continue;
          while (from > 0 && isKeyChar(original[from - 1])) from -= 1;
          while (to < original.length && isKeyChar(original[to])) to += 1;
          for (let x = from; x < to; x += 1) seen.add(x);
          found.push([from, to]);
        }
      }
      /* Runs separated only by the deleted characters are one span, so the password's own symbols do not show
         between the masks (review round 3). */
      found.sort((x, y) => x[0] - y[0]);
      const merged = [];
      for (const sp of found) {
        const last = merged[merged.length - 1];
        if (last && /^[^A-Za-z0-9_+/=\s-]+$/.test(original.slice(last[1], sp[0]))) last[1] = sp[1];
        else merged.push([sp[0], sp[1]]);
      }
      for (const sp of merged) spans.push(sp);
    }
    /* And in a copy with only single-character spacing closed up (review round 25): a key spaced one character
       at a time WITH words between its chunks ("Z q 8 v L m 3 p then w X y 9 ...") is neither. Not the copy above,
       which also joins line breaks and would carry a span into the next line's words. Only when the copy differs,
       so an ordinary reply pays nothing more; its own budget, withheld the same way. */
    const spacedCopy = unspaced(original);
    if (spacedCopy.str !== original) {
      const back = (sp) => [spacedCopy.map[sp[0]], spacedCopy.map[sp[1] - 1] + 1];
      const wordsN = wordSkippingSpans(spacedCopy.str);
      if (!wordsN) { hit('split_search_limit'); return { text: UNCHECKED, fired: report() }; }
      for (const s of wordsN) spans.push(back(s));
      for (const s of fragmentsIn(spacedCopy.str)) spans.push(back(s));
    }
  }
  if (norm !== original) {
    /* A match in the copy counts only if no match of the same pattern in the text itself is the same
       characters once whitespace is set aside: a private key block legitimately spans lines (the same key
       either way), while a split key's first line matches only its first half. */
    const bare = (x) => x.replace(/\s+/g, '');
    const inOriginal = new Set(knownFormsIn(original));
    for (const f of knownFormsIn(norm)) {
      if (inOriginal.has(f)) continue;
      let at = norm.indexOf(f);
      while (at !== -1) { spans.push([map[at], map[at + f.length - 1] + 1]); at = norm.indexOf(f, at + f.length); }
    }
    /* The key shapes are searched in the copy only when it holds one of their openings: an ordinary list
       or table joins lines but holds none, and pays nothing more (review round 2's cost finding). */
    const shapeHint = /sk-|sk_|rk_|xai-|AIza|gh[pousr]_|github_pat_|AKIA|ASIA|xox[abprs]-|glpat-|eyJ|-----BEGIN/.test(norm);
    for (const { re } of (shapeHint ? PATTERNS : [])) {
      re.lastIndex = 0;
      const inText = new Set([...original.matchAll(re)].map((m) => bare(m[0])));
      re.lastIndex = 0;
      for (const m of norm.matchAll(re)) {
        if (!inText.has(bare(m[0]))) spans.push([map[m.index], map[m.index + m[0].length - 1] + 1]);
      }
      re.lastIndex = 0;
    }
  }
  if (spans.length) {
    spans.sort((a, b) => a[0] - b[0]);
    let rebuilt = '';
    let last = 0;
    for (const [from, to] of spans) {
      if (to <= last) continue;
      /* Overlapping an earlier span: widen that one's mask rather than print a second next to it. */
      if (from < last) { last = to; continue; }
      rebuilt += original.slice(last, from) + MASK;
      last = to;
      hit('split_secret');
    }
    original = rebuilt + original.slice(last);
  }
  let out = original;
  for (const f of knownFormsIn(out)) {
    if (!out.includes(f)) continue;   // a longer form masked first may have taken it
    out = out.split(f).join(MASK);
    hit('known_secret');
  }
  for (const { kind, re } of PATTERNS) {
    out = out.replace(re, () => { hit(kind); return MASK; });
  }
  out = out.replace(URL_CREDENTIAL, (whole, head, value) => {
    if (value === MASK) return whole;
    hit('url_credential');
    return head + MASK + '@';
  });
  out = out.replace(ASSIGNMENT, (whole, name, raw) => {
    const [value, tail] = splitTail(raw);
    if (value.length < 6 || value.startsWith(MASK) || !looksLikeSecretValue(value)) return whole;
    hit('assigned_secret');
    return name + MASK + tail;
  });
  out = out.replace(JSON_KEY, (whole, name, value) => {
    if (!jsonKeyValue(value)) return whole;
    hit('assigned_secret');
    return name + MASK;
  });
  out = out.replace(SPOKEN, (whole, name, raw) => {
    const [value, tail] = splitTail(raw);
    if (value.length < 6 || value.startsWith(MASK) || !hasDigitOrSymbol(value)) return whole;
    hit('assigned_secret');
    return name + MASK + tail;
  });
  out = out.replace(BARE_KEY, (whole, name, raw) => {
    const [value, tail] = splitTail(raw);
    if (value.length < 8 || value.startsWith(MASK) || !/[0-9]/.test(value)) return whole;
    hit('assigned_secret');
    return name + MASK + tail;
  });
  out = out.replace(BARE_SLASH_KEY, (run) => {
    if (!slashKey(run)) return run;
    hit('long_token');
    return MASK;
  });
  out = out.replace(LONG_TOKEN, (run) => {
    if (!looksRandom(run, plain)) return run;
    hit('long_token');
    return MASK;
  });
  return { text: out, fired: report() };
}

/* The one-line log for a mask that fired: kinds and counts, never the value. */
function describeFired(fired) {
  return fired.map((f) => `${f.kind} x${f.count}`).join(', ');
}

/* kosmos#10544 c2b: how many times the known-secrets index has been built, for production. A stat entry is written only when
   this reads the same before and after the file (the tag alone cannot see a set that went A, B, A, and every rebuild,
   one that throws included, raises it). */
function knownSetBuilds() { return indexBuilds; }
/* For tests: the fragment index's size and stride, and how many times the held set was rebuilt. */
function fragmentIndexStats() { return { size: knownGrams.size, stride: fragmentStride, keyStride, builds: indexBuilds, maskCacheEntries: maskCache.size }; }
module.exports = { MASK, WITHHELD, UNCHECKED, mask, maskUncached, describeFired, setKnownSecrets, knownSecretsTag, knownSetBuilds, knownSecretCount, fragmentIndexStats, madeOfWords, MIN_VALUE_LEN, isPlainPath, MASK_TEXT_MAX,
  _testRegexes: { FRAGMENT_RUN, CONSONANT_RUN, SPACED_RUN } };
