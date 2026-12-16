'use strict';

/**
 * Smart triage for the daily product-feedback reports (kosmos#2246, the RECEIVE
 * side of #2037).
 *
 * Josh, 2026-09-05: capture the daily write-ups agents make about bugs and
 * improvements, and "have a smart process to review what things are good and
 * what we should add ... not just automatically getting it and blindly
 * implementing it or adding cards from it."
 *
 * 🔑 THIS MODULE NEVER OPENS A CARD AND NEVER IMPLEMENTS ANYTHING. It reads
 * feedback report bodies (as authored by `engine/feedback.js`) and produces a
 * ranked DRAFT digest a human reviewer works from: candidates that clear a
 * stated bar, likely noise (with the reason), and items that look like an
 * existing open card (so we do not re-file a duplicate). Card creation stays a
 * human action by construction: nothing here has a write path to GitHub.
 *
 * 🔒 ADVERSARIAL-INPUT SAFE. A report body is untrusted agent-authored text.
 * Everything here is pure string work: no eval, no regex built from report
 * content, nothing shelled out. A report cannot cause an action; the worst a
 * hostile body can do is land in the digest as a candidate, where a human sees
 * it before anything happens.
 *
 * Pure by design: `triage()` takes the reports and the open-card titles as
 * arguments and returns a plain object. It touches no disk and no network, so
 * it is unit-testable and cannot drift onto the wrong store. The CLI verb
 * (`kosmos feedback triage`) is the impure shell that reads the feedback store
 * and, optionally, the open-card titles, then calls in here.
 */

/** Words that, alone, carry no action -- pure sentiment or filler. An item made
 *  only of these (plus short glue) is noise, not a suggestion. */
const SENTIMENT = new Set([
  'love', 'loved', 'like', 'liked', 'great', 'good', 'nice', 'awesome',
  'amazing', 'cool', 'thanks', 'thank', 'thankyou', 'perfect', 'fine', 'ok',
  'okay', 'happy', 'excellent', 'wonderful', 'best', 'fantastic', 'super',
]);

/** Signals that an item names something concrete to change or fix. Presence of
 *  any of these lifts an item above the noise floor. Deliberately broad and
 *  advisory: the reviewer sees the reasons and can override. */
const ACTION = new Set([
  'error', 'errors', 'fail', 'failed', 'fails', 'failing', 'crash', 'crashed',
  'crashes', 'broke', 'broken', 'bug', 'wrong', 'incorrect', 'missing', 'cannot',
  'cant', 'couldnt', 'doesnt', 'wont', 'should', 'add', 'adds',
  'added', 'allow', 'support', 'confusing', 'confused', 'unclear', 'slow', 'hang',
  'hangs', 'hung', 'stuck', 'timeout', 'timed', 'instead', 'jump', 'jumps', 'jumping',
  // kosmos#4415: 'but', 'because', 'when', 'if', 'would', 'could' and 'expected' are gone: they are in nearly every
  // sentence (measured on the 39 live reports, 2026-09-28: 158 of 177 items cleared the bar), and 'expected' mostly
  // arrives as "worked as expected".
  'need', 'needs', 'needed', 'improve', 'better', 'fix',
  'unable', 'blocked', 'blocker', 'refused', 'rejected', 'empty', 'blank', 'lost',
  'duplicate', 'duplicated', 'twice', 'race', 'stale', 'silent', 'silently',
  // Visual / layout bugs are a big share of fresh-install feedback and rarely
  // use the words above, so name them explicitly or a real UI report ("the
  // label overlaps the icon") scores as noise.
  'overlap', 'overlaps', 'overlapping', 'clipped', 'cut', 'cutoff', 'hidden',
  'misaligned', 'misplaced', 'truncated', 'garbled', 'offscreen', 'overflow',
  'overflows', 'overflowing', 'cramped', 'tiny', 'huge', 'unreadable',
]);

/** kosmos#4415: words that NEGATE an action word shortly after them. "Nothing appears broken", "no errors", "did not
 *  crash" name a thing that went RIGHT; counting the action word made a clean report the top candidate (raised 7
 *  times in the live store). An action word within NEGATION_REACH words after one of these, IN THE SAME CLAUSE, does
 *  not count; a comma, a full stop, "and" or "but" ends a negation's reach ("never finishes, stuck forever" is a bug:
 *  the comma keeps `never` off `stuck`). A negated word is neutral, not evidence of a clean report: only the CLEAN
 *  phrases below say that ("didn't load" is a failure, not a success). */
const NEGATORS = new Set(['no', 'not', 'nothing', 'never', 'none', 'without', 'zero', 'didnt', 'isnt', 'wasnt', 'arent',
  'werent', 'nor', 'neither', 'rather']);   // 'rather': "ready for work rather than stuck or blocked" (live, 09-28)
const NEGATION_REACH = 4;   // 4, not 3: "rather than stuck or blocked" puts `blocked` four words after `rather`
/** A negator directly followed by one of these is an idiom about the reporter, not about the problem: "not sure why
 *  export crashed", "wasn't able to save", "not clear why it fails". It negates nothing. */
const NOT_NEGATING_NEXT = new Set(['sure', 'clear', 'certain', 'obvious', 'able', 'why', 'how', 'possible', 'only']);
const CLAUSE_BREAK = /[,.;:!?\n]+|\s(?:and|but)\s/i;
/** Review 3: a negation reaches ONE problem word, and carries past it only across "or"/"nor" ("no errors or crashes").
 *  Past any other action word it stops: "did not fix the crash" negates the fix, not the crash. */
const NEG_CARRIES = new Set(['or', 'nor']);
/** Review 3: saying something could not be done IS the problem ("could not add a file", "no way to add a provider"),
 *  though its verb reads as negated. Matched on the normalised clause (apostrophes already gone). */
const FAILED_TO = /\b(?:could not|couldnt|can not|cannot|cant|unable to|no way to|not able to|wasnt able to|werent able to)\s+(\S+)(?:\s+(\S+))?/g;
/** Review 4, narrowed by review 5: praise and eagerness wear the same words ("cannot wait for this", "can't
 *  recommend it enough", "could not be happier", "can not complain", "no way to break it"). Only these IDIOMS are
 *  praise: a lone "be", "stop" or "break" is how most failures are written ("cannot be created", "could not be
 *  opened", "cannot stop the agent", "cannot break out of the loop"). */
const PRAISE_WORD = new Set(['wait', 'recommend', 'complain', 'believe', 'thank', 'imagine', 'praise']);
const PRAISE_PAIR = new Set(['be happier', 'be better', 'be more', 'be easier', 'be simpler', 'be prouder', 'break it', 'break this', 'fault it']);
function praiseAfter(w1, w2) { return PRAISE_WORD.has(w1) || PRAISE_PAIR.has(w1 + ' ' + (w2 || '')); }
/** "could not find / see ANY <problem>" says the problem was absent; "could not find A button" is a missing feature. */
const LOOKED_FOR = new Set(['find', 'see', 'spot', 'detect', 'notice', 'reproduce']);
function failedTo(clauseWords) {
  // Review 5: every occurrence in the clause, not the first only ("could not be simpler or could not save").
  for (const m of clauseWords.join(' ').matchAll(FAILED_TO)) {
    if (praiseAfter(m[1], m[2])) continue;
    if (LOOKED_FOR.has(m[1]) && /^(?:any|anything|no)$/.test(m[2] || '')) continue;
    return true;
  }
  return false;
}

/** kosmos#4415: the report form's own questions (the board's daily ask, engine/feedbacknudge.js nudgeText, since
 *  kosmos#8735 slice 3), which come back as items of their own. Matched exactly, not by shape: a short line ending in
 *  "?" is often a real report ("Why does export crash?"). feedback-triage.test.js holds this list equal to that ask. */
const FORM_QUESTIONS = [
  'What bugs did you hit today, or what did your user ask for that is not wired up yet?',
  'Is anything broken?',
  'What would make the app better, on the technical side or for the people using it?',
  'How are tasks going?',
];

/** kosmos#4415: an item made only of this kind of statement reports that nothing was wrong. */
const CLEAN = /\b(?:worked|works|working) (?:as expected|fine|correctly|well)\b|\bno (?:issues?|problems?|errors?|bugs?|crashes?)\b|\bnothing (?:appears |seemed |seems |was |is )?(?:broken|wrong|failed|off)\b|\bwithout (?:any )?(?:issues?|errors?|problems?)\b|\brather than (?:stuck|blocked|broken|failing|failed)\b/;

/** kosmos#9949: a negation can come AFTER the problem word, as the answer to a label or a question that asks whether
 *  anything went wrong: "Is anything broken? No.", "Broken: nothing today.", "Any errors? None so far." The negation
 *  above only looks back from a problem word, so such an item was a candidate for "names something to change or fix
 *  (broken)". The whole item is read as all-clear ONLY when nothing comes before the label and nothing
 *  follows the answer but allowed words (TIME, SEEK_GLUE, ALL_CLEAR below) or another such answered question. Any other words, on either
 *  side, leave the item exactly as written: the label's problem word is what keeps "Is anything broken? No. Sync
 *  lags." and "The board is sluggish. Is anything broken? No." candidates, since neither gap holds a problem word.
 *
 *  The label must be made only of ASKS_PROBLEM and ASKS_GLUE words and hold a problem word, so a label that names a
 *  subject or asks whether something works or was fixed is left alone ("Is the crash fixed? No.", "Upload broken:
 *  nothing in the logs."). The first such label in an item decides. A chain of answered questions is followed four
 *  deep; a longer chain is left as written (the safe side), which bounds the work at four passes over the item.
 *  feedback-triage.test.js holds a case for each. A constant pattern; nothing here is built from report text. */
const ASKS_PROBLEM = new Set(['broken', 'broke', 'break', 'bug', 'bugs', 'error', 'errors', 'crash', 'crashes', 'crashed',
  'fail', 'fails', 'failed', 'failing', 'failure', 'failures', 'wrong', 'issue', 'issues', 'problem', 'problems',
  'regression', 'regressions', 'blocker', 'blockers']);
const ASKS_GLUE = new Set(['is', 'are', 'was', 'were', 'did', 'do', 'does', 'has', 'have', 'what', 'whats', 'which',
  'anything', 'any', 'you', 'i', 'we', 'there', 'hit', 'see', 'seen', 'saw', 'find', 'found', 'notice', 'noticed', 'run',
  'ran', 'into', 'go', 'went', 'new', 'else', 'or', 'today', 'so', 'far', 'this', 'time', 'to', 'report', 'yet']);
/** Every word allowed around the answer, stop-words included. An allow-list, so a negator ("not", "no", "nothing",
 *  "never") or any other word leaves the item as written: "No. Nothing works." and "No. Not good." are reports.
 *  TIME words say when it was looked for ("None so far."). SEEK_GLUE words say how, and only in a "that I/we ..." clause
 *  right after the answer ("None that I could find."); elsewhere "We hit that." may be the report. ALL_CLEAR words
 *  ("No. All good, thanks!", "No, everything worked.") are allowed after the answer, EXCEPT in the clause of a
 *  "nothing"/"none"/"zero" answer: that word governs what follows it, so "Nothing that I saw works." says everything is
 *  broken. Before the question only TIME words may stand ("Today. Is anything broken? No."); between two answered
 *  questions, TIME and ALL_CLEAR words ("No, everything works. Any errors? None."). */
const TIME = new Set(['today', 'so', 'far', 'yet', 'this', 'time', 'to', 'report']);
const SEEK_GLUE = new Set(['that', 'i', 'we', 'hit', 'saw', 'seen', 'found', 'could', 'find', 'noticed']);
const ALL_CLEAR = new Set(['all', 'good', 'fine', 'great', 'ok', 'okay', 'thanks', 'thank', 'you', 'everything', 'is', 'was',
  'works', 'worked', 'and']);
const QUANTIFIER_ANSWER = new Set(['nothing', 'none', 'zero']);
/** Around the answer only Latin letters, plain punctuation and space are read (no digits); anything else ("同步很慢") is text
 *  the allow-list cannot judge, so the item is left as written. */
const READABLE = /^[A-Za-z'\s.,;:!?*()\-]*$/;
function wordsIn(text, ...sets) {
  return READABLE.test(text) && normalize(text).split(' ').filter(Boolean).every((w) => sets.some((set) => set.has(w)));
}
/** The answer's own clause (up to the next . ; ! or line), then everything after it. */
function restIsClear(rest, answer) {
  const cut = rest.search(/[.;!\n]/);
  const clause = cut < 0 ? rest : rest.slice(0, cut);
  const after = cut < 0 ? '' : rest.slice(cut);
  const clauseSets = [TIME];
  if (/^\s*,?\s*that\s+(?:i|we)\b/i.test(clause)) clauseSets.push(SEEK_GLUE);
  if (!QUANTIFIER_ANSWER.has(answer.toLowerCase())) clauseSets.push(ALL_CLEAR);
  return wordsIn(clause, ...clauseSets) && wordsIn(after, TIME, ALL_CLEAR);
}
// Marks an answer read as all-clear. classify() only compares the result with its input (a changed string means the
// whole item is all-clear); the marked text is never scored. A report's own U+E000 is read as a space, hiding nothing.
const REWRITTEN = '\uE000';
const LABEL_ANSWERED = /(^|[.;!?\n])[ \t]*([A-Za-z*][A-Za-z' *]{0,59}?)\s*[?:]\s*(?:\*+\s*)?(no|none|nothing|nope|nah|zero)(?=\s*(?:[.,;!\n]|$)|\s+(?:today|so far|yet|this time|to report|that i|that we)\b)/gi;
const WH = new Set(['what', 'whats', 'which']);
const SEEK = new Set(['find', 'found', 'see', 'seen', 'saw', 'notice', 'noticed', 'hit', 'run', 'ran', 'into', 'go', 'went']);
function asksWhetherAnythingWrong(label) {
  const w = normalize(label).split(' ').filter(Boolean);
  // "Did you find what went wrong? No." asks for the cause, and its "No" is the problem.
  const asksForCause = w.some((x) => WH.has(x)) && w.some((x) => SEEK.has(x));
  return !asksForCause && w.some((x) => ASKS_PROBLEM.has(x)) && w.every((x) => ASKS_PROBLEM.has(x) || ASKS_GLUE.has(x));
}
function rewriteAnsweredLabels(item, depth) {
  const s = String(item == null ? '' : item);
  const d = depth || 0;
  if (d >= 4) return s;
  for (const m of s.matchAll(LABEL_ANSWERED)) {
    if (!asksWhetherAnythingWrong(m[2])) continue;
    const rest = rewriteAnsweredLabels(s.slice(m.index + m[0].length), d + 1);
    const restLeft = rest.split(REWRITTEN).join(' ');   // a later answered question, already rewritten
    const before = s.slice(0, m.index);
    return (d === 0 ? wordsIn(before, TIME) : wordsIn(before, TIME, ALL_CLEAR)) && restIsClear(restLeft, m[3]) ? s.slice(0, m.index) + m[1] + REWRITTEN + rest : s;
  }
  return s;
}

/** Stop-words removed before token overlap so two phrasings of one issue match. */
const STOP = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in',
  'on', 'at', 'it', 'its', 'this', 'that', 'these', 'those', 'and', 'or', 'for',
  'with', 'as', 'by', 'from', 'so', 'i', 'we', 'you', 'my', 'our', 'me', 'us',
  'do', 'did', 'does', 'have', 'has', 'had', 'not', 'no', 'yes', 'up', 'down',
]);

/** Lowercase, strip markdown emphasis/links/code, collapse to words. Shared by
 *  classification and matching so the two never disagree about an item's text. */
function normalize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .replace(/`+/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [label](url) -> label
    .replace(/[*_>#~]/g, ' ')
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/['-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Content tokens (normalized, stop-words removed, deduped-per-item for overlap). */
function tokens(text) {
  const seen = new Set();
  for (const w of normalize(text).split(' ')) {
    if (w && !STOP.has(w)) seen.add(w);
  }
  return seen;
}

/* kosmos#10235: the heading the report form asks for over items carried from an earlier report and not tried again on
   this version ("## Not retried on 0.8.50"). The WHOLE heading must say only that, so "Not retried, still broken"
   stays an ordinary heading and its items stay candidates. A version may follow, after "on" or in parentheses, in the
   shapes a reporter copies: "Kosmos 0.8.50", what `kosmos version` prints ("0.8.50 (build 1a2b3c4d5e)"), a platform
   ("0.8.50 (mac)"), or the ask's own placeholder left unfilled ("<version>"). */
const VERSION_WORDS = '(?:kosmos\\s+)?(?:v?[0-9]+(?:\\.[0-9][0-9A-Za-z]*)*(?:-[0-9A-Za-z.]+)?|<version>)(?:\\s*\\((?:build\\s+[0-9a-f]+(?:-dirty)?|mac|macos|windows|win|linux)\\))?';
const NOT_RETRIED = new RegExp('^\\s*#{1,6}\\s+(?:\\*+\\s*)?not\\s+(?:re-?tried|tried\\s+again)(?:\\s*\\*+)?'
  + '(?:\\s+on\\s+' + VERSION_WORDS + '|\\s*\\(\\s*' + VERSION_WORDS + '\\s*\\))?(?:\\s*\\*+)?\\s*[:.]?\\s*$', 'i');
/* A line `kosmos feedback note` writes before an addition (engine/feedback.js): what follows is new, so it ends a
   not-retried section. */
const ADDED_LATER = /^\s*Added later \(/;

/**
 * Split one report body into candidate items, each with the section it sits in (parseSections below).
 *
 * The body is freeform markdown, but the pm-role instruction asks for "a short
 * note of what did not work and what would make it better", which in practice
 * is a list or a few short paragraphs. So: each top-level list item is one
 * candidate; each blank-line-separated paragraph that is not a heading is one
 * candidate. Headings are dropped (they label, they do not suggest). A list
 * item's wrapped continuation lines and sub-bullets fold into it.
 */
/* Items with the section they sit in: [{ text, notRetried }]. Only a not-retried section's own bullet items
   are carried, with their wrapped lines (indented past the bullet). A sub-bullet, or a plain line not indented
   past the bullet, is an ordinary item, so nothing new can hide inside a carried item; such a plain line ends
   the section, as do any heading, an "Added later (" line, and a paragraph after the section's first bullet.
   An intro paragraph before that first bullet is an ordinary item and leaves the section open. */
function parseSections(body) {
  const lines = String(body == null ? '' : body).split(/\r?\n/);
  const items = [];
  let current = null;
  let currentIndent = 0;
  // Four flags: notRetried is set by a "Not retried" heading and cleared by any other heading, an "Added later (" line,
  // a plain line under a carried item, or a paragraph after the section's first bullet; sectionBullet records that
  // first bullet; carried marks the item being built, and only a top-level bullet inside the section sets it;
  // underCarried marks a sub-point of a carried item, so a plain line after it ends the section too.
  let notRetried = false;
  let sectionBullet = false;
  let carried = false;
  let underCarried = false;   // the item being built is a sub-point of a carried item
  const push = () => {
    if (current != null) {
      const t = current.trim();
      if (t) items.push({ text: t, notRetried: carried });
    }
    current = null;
  };
  const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;
  const heading = /^\s*#{1,6}\s+/;
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (line.trim() === '') { push(); continue; }
    if (heading.test(line)) { push(); notRetried = NOT_RETRIED.test(line); sectionBullet = false; continue; }
    if (notRetried && ADDED_LATER.test(line)) { push(); notRetried = false; }
    const m = line.match(bullet);
    if (m) {
      // A bullet more indented than the CURRENT item's bullet is a sub-point
      // and folds into it; a bullet at the same or lesser indent starts a new
      // item. Relative to the current item, not an absolute >=4: a whole list
      // that happens to be indented (every bullet at 4+) must still be N items,
      // not one item with N-1 sub-points folded in.
      const indent = (line.match(/^\s*/) || [''])[0].length;
      if (current != null && indent > currentIndent && carried) {
        // kosmos#10235: a sub-point under a carried item is its own ordinary item, never carried with it.
        push();
        current = m[1].trim();
        carried = false;
        underCarried = true;
      } else if (current != null && indent > currentIndent) {
        current += ' ' + m[1].trim();
      } else {
        push();
        current = m[1].trim();
        currentIndent = indent;
        carried = notRetried;
        underCarried = false;
        if (notRetried) sectionBullet = true;
      }
    } else if (current != null && (carried || underCarried) && (line.match(/^\s*/) || [''])[0].length <= currentIndent) {
      // kosmos#10235: a plain line not indented under a carried item is not folded into it (it may be new); it is an
      // ordinary item and ends the section. One indented past the bullet is that bullet's own wrapped text.
      push();
      notRetried = false;
      carried = false;
      underCarried = false;
      current = line.trim();
      currentIndent = 0;
    } else if (current != null) {
      // A continuation line of the current item (wrapped prose or a bullet's
      // second line).
      current += ' ' + line.trim();
    } else {
      if (sectionBullet) notRetried = false;   // kosmos#10235: a paragraph after the section's bullets ends it
      carried = false;                          // and is never carried itself
      underCarried = false;
      // A bare paragraph line with no bullet: start a paragraph item. Reset the
      // fold baseline to 0 so a stale currentIndent from an earlier deeply-
      // indented bullet cannot make a following bullet fold into this paragraph.
      current = line.trim();
      currentIndent = 0;
    }
  }
  push();
  return items;
}

/** kosmos#4415: an item that is one of the report form's questions, or the start of one (a question wrapped over two
 *  lines arrives as two items). A question followed by an answer is NOT one. */
function isFormQuestion(item) {
  const n = normalize(item);
  if (!n) return false;
  return FORM_QUESTIONS.some((q) => { const qn = normalize(q); return qn === n || (qn.startsWith(n) && n.split(' ').length >= 3); });
}

/** When it was looked for. */
const CLEAR_WHEN = '(?: (?:today|so far|yet|this time|this week))?';
/** Where it was looked for. */
const CLEAR_WHERE = '(?: (?:in|on|with) (?:kosmos|(?:the|this|my|our) (?:app|board|mac|computer|phone|browser|page|room|rooms)))?';
/** One whole clause, start to end, saying that nothing failed. */
const NOTHING_FAILED = new RegExp('^nothing(?: else)?(?:(?: that)? (?:i|we) (?:have )?(?:used|tried|opened|checked|touched|ran|did|saw)'
  + CLEAR_WHERE + ')?' + CLEAR_WHEN + '(?: (?:is|was|has|has been|went|looks|looked|seems|seemed|appears|appeared))?'
  + ' (?:broken|broke|wrong|failed|crashed)' + CLEAR_WHERE + CLEAR_WHEN + '$');
/** Words that only point at other items. Never add a word that can describe a problem: it would hide a report. */
const POINTER = new Set(['the', 'see', 'only', 'just', 'item', 'items', 'point', 'points', 'one', 'two', 'three', 'four', 'both',
  'above', 'below', 'earlier']);
/** A clause that points must say where: "Just one." may be the report. */
const POINTS_WHERE = /\b(?:above|below|earlier)\b/;
/** kosmos#9949, the shape of a line in a real day's digest, in made-up words: "Both points above. Nothing else we tried
 *  on the board crashed." The problem word sits more than NEGATION_REACH words after "nothing", so it counted as a
 *  problem. An item is read as all-clear here ONLY when every clause of it is such a statement, whole, or points at
 *  other items (POINTER), with at least one statement. Any other words leave the item exactly as written: "Nothing we
 *  tried crashed. The list jumps when I scroll." stays a candidate, and so does "Nothing we tried stopped the crash."
 *  (the statement must END on its own problem word, or on a when or where after it). A constant pattern of optional
 *  parts in a fixed order, so it cannot backtrack far. */
function onlyNothingFailed(item) {
  const s = String(item);
  if (!READABLE.test(s)) return false;   // text the lists cannot judge, as for an answered label
  const clauses = s.split(CLAUSE_BREAK).map((c) => normalize(c)).filter(Boolean);
  return clauses.some((c) => NOTHING_FAILED.test(c))
    && clauses.every((c) => NOTHING_FAILED.test(c) || (POINTS_WHERE.test(c) && c.split(' ').every((w) => POINTER.has(w))));
}

/**
 * Advisory signal/noise score for one item. Returns { score, reasons }.
 *
 * The bar (stated in docs/feedback-triage.md): an item is worth a reviewer's
 * attention when it is actionable (names something concrete to change or fix),
 * is more than a fragment, and is not pure sentiment. Scores are advisory and
 * carry their reasons so a reviewer can override; nothing is dropped silently.
 */
function classify(rawItem) {
  const raw = String(rawItem == null ? '' : rawItem);
  const item = rewriteAnsweredLabels(raw);   // kosmos#9949: "Is anything broken? No." reads as "nothing wrong."
  if (item !== raw) {
    // Rewritten only when the item is nothing but such answers and scope words: a clean report, whatever its length.
    return { score: 0, reasons: ['reports that nothing was wrong'] };
  }
  if (onlyNothingFailed(item)) return { score: 0, reasons: ['reports that nothing was wrong'] };
  const norm = normalize(item);
  const words = norm ? norm.split(' ') : [];
  const content = [...tokens(item)];
  const reasons = [];
  let score = 0;

  if (words.length < 3 || content.length < 2) {
    reasons.push('too short to be actionable');
    return { score: 0, reasons };
  }

  if (isFormQuestion(item)) {
    reasons.push('a question from the report form, not an answer');
    return { score: 0, reasons };
  }
  /* kosmos#4415: an action word negated in its own clause does not count ("no errors", "nothing broken"). */
  const actionHits = [];
  for (const clause of String(item).split(CLAUSE_BREAK)) {
    const cw = normalize(clause).split(' ').filter(Boolean);
    const negates = (j) => NEGATORS.has(cw[j]) && !NOT_NEGATING_NEXT.has(cw[j + 1]);
    cw.forEach((w, i) => {
      if (!ACTION.has(w)) return;
      if ((w === 'cannot' || w === 'cant' || w === 'couldnt') && praiseAfter(cw[i + 1], cw[i + 2])) return;   // "cannot wait", "cant recommend it enough"
      let negated = false;
      for (let j = i - 1; j >= Math.max(0, i - NEGATION_REACH); j--) {
        if (negates(j)) { negated = true; break; }
        if (ACTION.has(cw[j]) && !NEG_CARRIES.has(cw[j + 1])) break;   // another problem word in between took the negation
      }
      if (!negated) actionHits.push(w);
    });
    // Once per statement: a clause already counted through "cannot"/"cant"/"couldnt" is not counted again (review 4).
    if (failedTo(cw) && !cw.some((x) => x === 'cannot' || x === 'cant' || x === 'couldnt')) actionHits.push('could not');
  }
  /* A short line ending in ":" that starts like a question is an agent's own heading ("What would make it better:"),
     written in its own words so no exact list can hold it; a lead-in that does not ("Export fails with this error:")
     is a report and is kept. A line ending in "?" is only dropped when it is the form's own question (above). */
  if (words.length <= 8 && /:\s*$/.test(String(item).trim())
    && /^(?:what|how|is|are|any|anything|which|where|when|who|why)\b/.test(norm)) {
    reasons.push('a heading, not a report');
    return { score: 0, reasons };
  }
  /* Clean when a clause is a clean phrase and no OTHER clause carries a negation: "could not find the button but it
     works fine" has a problem in its other clause and is a report; "the queue is idle and ready rather than stuck" is
     clean. (A problem WORD anywhere already made actionHits non-empty.) */
  const clauses = String(item).split(CLAUSE_BREAK).map((c) => normalize(c)).filter(Boolean);
  /* Review 5: a clean phrase with a negation just before it is the OPPOSITE ("not working correctly", "never works
     correctly", "has not worked well"): only an un-negated clean phrase makes a clause clean. */
  const cleanClause = (c) => {
    const m = CLEAN.exec(c);
    if (!m) return false;
    const before = c.slice(0, m.index).split(' ').filter(Boolean).slice(-NEGATION_REACH);
    return !before.some((x) => NEGATORS.has(x));
  };
  const cleanAt = clauses.findIndex(cleanClause);
  if (!actionHits.length && cleanAt !== -1
    && clauses.every((c, k) => k === cleanAt || cleanClause(c) || !c.split(' ').some((x) => NEGATORS.has(x) || x === 'cannot' || x === 'cant'))) {
    reasons.push('reports that nothing was wrong');
    return { score: 0, reasons };
  }
  if (actionHits.length) {
    score += Math.min(actionHits.length, 3);
    reasons.push('names something to change or fix (' + [...new Set(actionHits)].slice(0, 4).join(', ') + ')');
  }

  const sentimentHits = words.filter((w) => SENTIMENT.has(w)).length;
  const nonSentimentContent = content.filter((w) => !SENTIMENT.has(w));
  if (sentimentHits && nonSentimentContent.length < 2) {
    reasons.push('mostly sentiment, no concrete suggestion');
    return { score: 0, reasons };
  }

  if (content.length >= 6) {
    score += 1;
    reasons.push('carries enough detail to act on');
  }

  if (!actionHits.length) {
    reasons.push('no clear action word; may be context rather than a suggestion');
  }

  return { score, reasons };
}

/** Jaccard overlap of two pre-tokenized sets, 0..1. */
function jaccardOfSets(ta, tb) {
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter += 1;
  return inter / (ta.size + tb.size - inter);
}

/** Jaccard overlap of two items' content tokens, 0..1. */
function similarity(a, b) {
  return jaccardOfSets(tokens(a), tokens(b));
}

/**
 * Cluster near-duplicate items across all reports so one recurring issue is one
 * candidate, not N. Single-linkage on the similarity threshold. Returns an
 * array of clusters, each { members: [entryIndex...] }. `entries` is the flat
 * list of { text, date } produced by the caller.
 */
function groupDuplicates(entries, threshold) {
  const th = typeof threshold === 'number' ? threshold : 0.6;
  const clusters = [];
  const clusterOf = new Array(entries.length).fill(-1);
  // Tokenize each entry ONCE. The fixed-point loop below compares members to
  // candidates repeatedly, so tokenizing inside the comparison (via similarity)
  // re-did the same work O(passes x members x n) times -- a real cliff on a large
  // --dir of near-identical reports. With the sets precomputed the loop is set
  // intersections only.
  const tokenSets = entries.map((e) => tokens(e.text));
  for (let i = 0; i < entries.length; i += 1) {
    if (clusterOf[i] !== -1) continue;
    const members = [i];
    clusterOf[i] = clusters.length;
    // True single-linkage: re-scan ALL unassigned entries against ALL current
    // members until the cluster stops growing. A forward-only single pass is
    // order-dependent -- a chain A~B, B~C, A!~C clusters as [A,B,C] but splits
    // as [A,C,B], because C is only ever compared to A -- and would list one
    // recurring issue as two entries depending on report order. Iterating to a
    // fixed point makes the clustering order-independent. n is the item count
    // over the reports being triaged (a day, or a --dir of collected reports);
    // at realistic feedback volume the extra passes are cheap, and it always
    // terminates (a cluster stops growing once no unassigned entry links in).
    let grew = true;
    while (grew) {
      grew = false;
      for (let j = 0; j < entries.length; j += 1) {
        if (clusterOf[j] !== -1) continue;
        if (members.some((m) => jaccardOfSets(tokenSets[m], tokenSets[j]) >= th)) {
          clusterOf[j] = clusters.length;
          members.push(j);
          grew = true;
        }
      }
    }
    clusters.push({ members });
  }
  return clusters;
}

/**
 * For one item, the best-matching open-card title (by content overlap) if it is
 * over the threshold, else null. READ-ONLY against the card list: a match is
 * FLAGGED, never re-filed.
 */
function matchOpenCard(text, cardTitles, threshold) {
  const th = typeof threshold === 'number' ? threshold : 0.5;
  let best = null;
  let bestScore = 0;
  for (const title of cardTitles || []) {
    const s = similarity(text, title);
    if (s >= th && s > bestScore) { best = title; bestScore = s; }
  }
  return best ? { title: best, score: Number(bestScore.toFixed(2)) } : null;
}

/** kosmos#9924: what one report says about the install that sent it: "0.8.45 mac", or "version not recorded" for a
 *  report from before the send carried it (never a guess). */
function versionLabel(r) {
  if (!r || !r.version) return 'version not recorded';
  return r.version + (r.platform ? ' ' + r.platform : '');
}

/**
 * The whole triage pass over a set of reports.
 *
 * reports: [{ date, version?, platform?, body }] (body already frontmatter-stripped by the caller; kosmos#9924:
 *   version and platform from the report's header, absent on a report from before them).
 * opts: { openCards?: [title...], signalThreshold?, dupThreshold?, cardThreshold? }
 *
 * Returns a DRAFT digest object:
 *   candidates: worth review -- deduped clusters that clear the bar and do not
 *     match an open card. Each { text, dates:[...], versions:[...], count, score, reasons } (versions: the
 *     versionLabel of each report it came from, numerically ordered; not paired with dates).
 *   duplicatesOfOpenCards: cleared-the-bar items that resemble an open card,
 *     each { text, dates, versions, matchesCard:{title,score} } -- flagged, not re-filed.
 *   noise: items below the bar, each { text, date, on, reasons } (on: its report's versionLabel).
 *   notRetried: items under a "Not retried" heading, each { text, date, on } (kosmos#10235); never candidates.
 *   summary: { reports, items, notRetried, candidates, duplicatesOfOpenCards, noise }.
 * No card is created; this is input to a human review step.
 */
function triage(reports, opts) {
  const o = opts || {};
  const signalThreshold = typeof o.signalThreshold === 'number' ? o.signalThreshold : 1;
  const openCards = o.openCards || [];

  // Flatten every report into dated entries.
  const entries = [];
  const notRetried = [];   // kosmos#10235: carried from an earlier report, not tried again; never a candidate
  for (const r of reports || []) {
    for (const item of parseSections(r && r.body)) {
      const e = { text: item.text, date: (r && r.date) || null, on: versionLabel(r) };
      if (item.notRetried) notRetried.push(e); else entries.push(e);
    }
  }

  // Classify first; noise never reaches clustering (so a cluster is a real,
  // actionable recurring issue, not two fragments that happen to share words).
  const noise = [];
  const kept = [];
  for (const e of entries) {
    const c = classify(e.text);
    if (c.score >= signalThreshold) kept.push({ ...e, ...c });
    else noise.push({ text: e.text, date: e.date, on: e.on, reasons: c.reasons });
  }

  const clusters = groupDuplicates(kept, o.dupThreshold);
  const candidates = [];
  const duplicatesOfOpenCards = [];
  for (const cl of clusters) {
    const members = cl.members.map((i) => kept[i]);
    // The clearest phrasing represents the cluster: the highest-scoring member,
    // tie broken by length so the representative carries the most detail.
    const rep = members.slice().sort((a, b) => (b.score - a.score) || (b.text.length - a.text.length))[0];
    const dates = [...new Set(members.map((m) => m.date).filter(Boolean))].sort();
    const reasons = [...new Set([].concat(...members.map((m) => m.reasons)))];
    const record = {
      text: rep.text,
      dates,
      // kosmos#9924: the versions it was reported on, numerically (0.8.9 before 0.8.10)
      versions: [...new Set(members.map((m) => m.on))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
      count: members.length,
      score: Math.max(...members.map((m) => m.score)),
      reasons,
    };
    const card = matchOpenCard(rep.text, openCards, o.cardThreshold);
    if (card) duplicatesOfOpenCards.push({ ...record, matchesCard: card });
    else candidates.push(record);
  }

  // Rank candidates: recurring first (count), then score, then most detailed.
  candidates.sort((a, b) => (b.count - a.count) || (b.score - a.score) || (b.text.length - a.text.length));

  return {
    candidates,
    duplicatesOfOpenCards,
    noise,
    notRetried,
    summary: {
      reports: (reports || []).length,
      items: entries.length,
      notRetried: notRetried.length,
      candidates: candidates.length,
      duplicatesOfOpenCards: duplicatesOfOpenCards.length,
      noise: noise.length,
    },
  };
}

/**
 * Render a triage result as a human-readable markdown digest. Header states
 * plainly that no card was opened -- the digest is input to a human review, not
 * an action log.
 */
function renderDigest(result, meta) {
  const m = meta || {};
  const out = [];
  out.push('# Feedback triage (draft for review)');
  out.push('');
  out.push('No card was opened and nothing was changed. This digest is input to a');
  out.push('human review: read the candidates, discard the noise, and open cards');
  out.push('for the ones that clear the bar. See docs/feedback-triage.md.');
  out.push('');
  if (m.range) out.push('Reports: ' + m.range);
  const s = result.summary;
  out.push('Summary: ' + s.reports + ' report(s), ' + s.items + ' item(s) -> '
    + s.candidates + ' candidate(s), ' + s.duplicatesOfOpenCards
    + ' likely already carded, ' + s.noise + ' below the bar'
    + (s.notRetried ? '; and ' + s.notRetried + ' carried, not retried (not among the items)' : '') + '.');
  out.push('');

  out.push('## Candidates for review (' + result.candidates.length + ')');
  if (!result.candidates.length) out.push('_none_');
  result.candidates.forEach((c, i) => {
    const seen = c.count > 1 ? ' (raised ' + c.count + ' times: ' + c.dates.join(', ') + ')' : (c.dates[0] ? ' (' + c.dates[0] + ')' : '');
    out.push((i + 1) + '. ' + c.text + seen);
    out.push('   - why: ' + c.reasons.join('; '));
    out.push('   - last written on: ' + ((c.versions && c.versions.length) ? c.versions.join(', ') : 'version not recorded'));
  });
  out.push('');

  out.push('## Likely already carded -- confirm before re-filing (' + result.duplicatesOfOpenCards.length + ')');
  if (!result.duplicatesOfOpenCards.length) out.push('_none_');
  result.duplicatesOfOpenCards.forEach((c) => {
    out.push('- ' + c.text);
    out.push('   - resembles open card: "' + c.matchesCard.title + '" (overlap ' + c.matchesCard.score + ')');
    out.push('   - last written on: ' + ((c.versions && c.versions.length) ? c.versions.join(', ') : 'version not recorded'));
  });
  out.push('');

  // kosmos#10235: the reporter said it did not try these again on the version it names, so they are not evidence
  // that anything is still broken: listed, never counted as raised again.
  const carried = result.notRetried || [];
  if (carried.length) {
    out.push('## Carried from an earlier report, not retried (' + carried.length + ')');
    out.push('The reporter says these were not tried again on that version. Read them too: a report can place anything here.');
    carried.forEach((n) => out.push('- ' + n.text + ' (' + (n.date ? n.date + ', ' : '') + (n.on || 'version not recorded') + ')'));
    out.push('');
  }

  out.push('## Below the bar (' + result.noise.length + ')');
  if (!result.noise.length) out.push('_none_');
  result.noise.forEach((n) => {
    const on = n.on || 'version not recorded';   // kosmos#9924
    out.push('- ' + n.text + (n.date ? ' (' + n.date + ', ' + on + ')' : ' (' + on + ')'));
    out.push('   - ' + n.reasons.join('; '));
  });
  out.push('');
  return out.join('\n');
}

/**
 * The whole digest `kosmos feedback triage` prints, from the reports
 * (engine/feedback.js reportsForTriage) and the open-card titles as text, one per
 * line. Still pure. Both CLIs call this rather than each assembling the range
 * line and the card list, so the Mac and Windows digests are one derivation
 * (win32-cli-verbs).
 *
 * The range reads "no reports found" only when there are none; reports with no
 * dated filename say so rather than heading real items with "no reports found".
 */
function digestFor(reports, cardsText) {
  const all = Array.isArray(reports) ? reports : [];
  const openCards = String(cardsText == null ? '' : cardsText).split('\n').map((s) => s.trim()).filter(Boolean);
  const result = triage(all, { openCards });
  const dates = all.map((r) => r.date).filter(Boolean).sort();
  const range = all.length === 0 ? 'no reports found'
    : dates.length ? (dates[0] + ' .. ' + dates[dates.length - 1])
    : all.length + ' report(s), no dated filenames';
  return renderDigest(result, { range });
}

/**
 * kosmos#4415 slice 2: the pulled reports that ARRIVED after `sinceSec` (epoch seconds), read from each report's
 * own `generated_at` line (engine/feedbackpull.js writes it into the frontmatter). A report with no readable
 * generated_at is left out rather than guessed at: the daily post covers what is new, and an undated report
 * cannot be placed on either side of the last post. Pure; the daily job (tools/feedback-digest-daily.sh) reads
 * the files and hands them in as { name, body }.
 */
function freshSince(files, sinceSec, nowSec) {
  const since = Number(sinceSec);
  /* The window is (since, now]: exactly the watermark the job writes (its run START), so consecutive windows meet and
     never overlap and no report is posted twice (review 3: a +10 min allowance here overlapped the next window). A
     stamp ahead of this run (a report arriving mid-run, or an install whose clock runs fast) is DEFERRED to the digest
     whose window reaches it, never dropped and never posted twice. */
  const latest = Number.isFinite(Number(nowSec)) ? Number(nowSec) : Date.now() / 1000;
  const { stripFrontmatter, frontmatterVersion } = require('./feedback');
  const out = [];
  for (const f of Array.isArray(files) ? files : []) {
    const body = String((f && f.body) || '');
    const m = /(?:^|\n)generated_at:\s*(\S+)/.exec(body);
    const at = m ? Date.parse(m[1]) : NaN;
    if (Number.isFinite(at) && Number.isFinite(since) && at / 1000 > since && at / 1000 <= latest) {
      /* The pulled frontmatter (date, install, generated_at) comes off here, as the CLI's reportsForTriage does:
         left in, it was glued onto the first item and put an install id into #admin. */
      out.push({ date: String((f && f.name) || '').slice(0, 10), ...frontmatterVersion(body), body: stripFrontmatter(body) });   // kosmos#9924
    }
  }
  return out;
}

/**
 * kosmos#4415 slice 2: the SHORT post the daily job puts in #admin: the counts, the top five candidates, and the
 * link to /admin's Reports inbox, where every report is read and marked triaged. '' when there is nothing new, so
 * the job posts nothing rather than a daily "0 new". It never opens a card (#2246: a person decides).
 */
const ADMIN_TOP = 5;
function adminSummary(reports, cardsText, adminUrl) {
  const fresh = Array.isArray(reports) ? reports : [];
  if (!fresh.length) return '';
  const openCards = String(cardsText == null ? '' : cardsText).split('\n').map((x) => x.trim()).filter(Boolean);
  const res = triage(fresh, { openCards });
  /* #4415 wording: this is the fallback text, posted only when no agent's own triage result was handed to the job.
     It reports STATUS and gives the reader no instruction (Josh read "Read them all, and mark them triaged" as a task
     for him, and "No card was opened" as final, on a day an agent had triaged them and filed four cards). */
  const lines = ['Daily reports: ' + fresh.length + ' new since the last digest. Not yet triaged into cards.',
    'Automatic first pass: ' + res.candidates.length + ' look like problems, '
    + res.duplicatesOfOpenCards.length + ' match open cards, ' + res.noise.length + ' below the bar'
    + (res.notRetried.length ? ', ' + res.notRetried.length + ' carried from an earlier report, not retried' : '') + '.'];   // kosmos#10235
  /* Report text is written by any install on the internet and lands where agents read, under the bot's name: each
     line goes in as inline code (backticks swapped out), so a markdown link does not render and nothing reads as the
     bot's own words. */
  for (const c of res.candidates.slice(0, ADMIN_TOP)) lines.push('- `' + String(c.text).replace(/\s+/g, ' ').replace(/`/g, "'").slice(0, 220) + '`');
  if (res.candidates.length > ADMIN_TOP) lines.push('...and ' + (res.candidates.length - ADMIN_TOP) + ' more.');
  lines.push('Where they live: ' + adminUrl + ' (Reports). '
    + 'This counts reports that arrived since the last digest; one delivered late is only there.');
  return lines.join('\n').slice(0, 1900);   // one Discord message
}

module.exports = {
  normalize, tokens, parseSections, classify, similarity,
  groupDuplicates, matchOpenCard, triage, renderDigest, digestFor,
  freshSince, adminSummary, FORM_QUESTIONS, // kosmos#4415
  versionLabel, // kosmos#9924
};
