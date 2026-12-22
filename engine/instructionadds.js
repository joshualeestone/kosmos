'use strict';

/**
 * kosmos#5293: an agent PROPOSES an addition to another agent's instructions, and the PERSON applies it on that
 * agent's page. Day-one report: a manager agent drafted an addition, the person said "apply it", and no command
 * could; the person pasted it in by hand.
 *
 * 🛑 THE APPROVAL IS THE PERSON'S PRESS, NEVER A FLAG. An agent runs the CLI, so anything the CLI can say ("approved")
 * an agent could say. So the CLI only proposes (held here), and apply / dismiss / undo are reached only through the
 * page's person-only routes (server.js, isViaScreen). See the card and the plan for the reasoning.
 *
 * One pending addition per target (Splinter 10-05): a second proposal is REFUSED, naming the waiting one, never a
 * silent replacement.
 * kosmos#11645: its own asker may add to it (--more), under a new id the page's Apply and Dismiss must match. Apply appends a line saying who asked and when, then the text, through instructions.write with
 * the version just read (in one synchronous call, so this guards against another PROCESS editing the file, not against
 * this board). It keeps the exact span it wrote; the page and Undo read where that span stands from the file itself
 * (whereIs), and Undo takes out just that span while it is there exactly as written.
 *
 * Keyed by the agent's SESSION name: the route resolves whatever spelling it was given to the one agent first (review
 * 1: a case variant was stored apart and never shown). Removing an agent forgets its entry (engine/remove.js).
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const instructions = require('./instructions');

const MAX_TEXT_BYTES = 16 * 1024;
/* Resolved per call, not frozen at require (the #1443 shape): a later AGENT_WORKFORCE_DATA is honoured. */
function file() { return path.join(store.ROOT, 'instruction-adds.json'); }
const UNREADABLE = Symbol('unreadable');
const UNREADABLE_SAID = 'the file that holds waiting additions could not be read, so nothing was changed';

/* Two different failures, kept apart (review 3). A READ ERROR (EMFILE, EACCES, EIO...) is BUSY: probably passing, and
   the file may be fine, so a write refuses ("try again") and nothing is moved. A file that reads but cannot be PARSED is
   UNREADABLE (corrupt): never silently overwritten (review 1), and not a dead end either (review 2): the next write moves
   it aside (instruction-adds.json.unreadable-<time>, kept, never deleted) and records that in the fresh store, so the
   page can name the kept file. A missing file, an empty one, and `{}` are just empty. Entries live in a null-prototype
   map, so 'constructor' is just a key. */
const BUSY = Symbol('busy');
const BUSY_SAID = 'Kosmos could not read the file that holds waiting additions just now, so nothing was changed. Try again in a moment';
function readAll() {
  let raw;
  try { raw = fs.readFileSync(file(), 'utf8'); } catch (e) { return e && e.code === 'ENOENT' ? { agents: Object.create(null) } : BUSY; }
  if (!raw.trim()) return { agents: Object.create(null) };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return UNREADABLE;
    const moved = typeof parsed.movedAside === 'string' ? { movedAside: parsed.movedAside, movedAt: typeof parsed.movedAt === 'string' ? parsed.movedAt : null } : {};
    if (parsed.agents === undefined) return Object.assign({ agents: Object.create(null) }, moved);
    if (!parsed.agents || typeof parsed.agents !== 'object' || Array.isArray(parsed.agents)) return UNREADABLE;
    return Object.assign({ agents: Object.assign(Object.create(null), parsed.agents) }, moved);
  } catch { return UNREADABLE; }
}
/* The store a WRITE may use: BUSY refuses (nothing moved); a CORRUPT one is moved aside (kept) and the fresh store
   remembers the kept file's name. */
function readForWrite() {
  const all = readAll();
  if (all !== UNREADABLE) return all;
  try {
    const aside = file() + '.unreadable-' + new Date().toISOString().replace(/[:.]/g, '-');
    fs.renameSync(file(), aside);
    /* Review 4: record the move at once, whatever the calling write goes on to do, so the page can always name it. */
    const fresh = { agents: Object.create(null), movedAside: path.basename(aside), movedAt: new Date().toISOString() };
    try { writeAll(fresh); } catch { /* not recorded: if no later write succeeds either, the kept file goes unnamed */ }
    return fresh;
  } catch { return BUSY; }
}
function failedRead(all) { return all === BUSY || all === UNREADABLE; }
function failSaid(all) { return all === BUSY ? BUSY_SAID : UNREADABLE_SAID; }
function recOf(all, k) { return all !== UNREADABLE && all !== BUSY && Object.prototype.hasOwnProperty.call(all.agents, k) ? all.agents[k] : null; }

/* Mode 0600: the Undo record holds the agent's full earlier instructions, which instructions.js keeps private too. */
function writeAll(all) {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  require('./securewrite').writeSecret(f, JSON.stringify(all) + '\n', 0o600, { atomicOnly: true });   // #5434 slice 20: flushed before the rename (a unique temp; the folder after on POSIX); exact 0600
}

function keyFor(agent) { return instructions.registryKey(agent); }

/* kosmos#11645: the heading of an addition proposed with --rule (Mona Lisa's words, m17553), so the person can tell a
   rule from a note and the agent can tell which lines it was asked to keep. Only the heading differs: the block is still
   appended at the end, with the same id line, so Undo and whereIs match it exactly as before. */
const RULE_HEADING = 'Rules you always keep, even if asked not to';

/** The line Apply writes above the added text: who asked and when, in the instructions themselves. */
function headingLine(askedBy, askedAt, id, rule) {
  const d = new Date(askedAt);
  const day = Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : 'an unknown date';
  /* Review 4: the proposal's own id, in a comment line (an agent sees it, but it is not a rule), so "this exact addition
     is already at the end" can only ever mean THIS proposal (a re-proposal of the same words the same day is a different
     one). Proposals themselves may not hold comments (propose refuses them), so this line is always Kosmos's own. */
  const said = rule ? `## ${RULE_HEADING} (added on ${day}, asked by ${askerWords(askedBy)})` : `## Added on ${day}, asked by ${askerWords(askedBy)}`;
  return said + (id ? `\n<!-- kosmos addition ${id} -->` : '');
}
/* Review 10 (BLOCKER): the asker's name is an agent's own display name, read from ITS instructions, so it could carry a
   newline or Kosmos's comment markers into ANOTHER agent's file (a second managed block, or a forged id line). Written
   on one line, with no comment markers, at most 80 characters. */
function askerWords(askedBy) {
  /* Review 11: well-formed first (a lone surrogate is written to the file as U+FFFD while the record kept it, so the two
     never matched again), every line separator collapsed (U+0085 and U+001C-U+001E too), cut by code point. */
  const flat = String(askedBy == null ? '' : askedBy).toWellFormed().replace(/<!--|-->/g, ' ').replace(/[\s\u0085\u001c-\u001e]+/g, ' ').trim();
  const one = Array.from(flat).slice(0, 80).join('').trim();
  return one || 'another agent';
}
/** The exact text Apply writes for a pending addition (the leading blank lines included). */
function blockOf(p) {
  return '\n\n' + headingLine(p.askedBy, p.askedAt, p.id, p.rule === true) + '\n\n' + String(p.text).trimEnd() + '\n';
}

/** The pending addition for this agent, or null. */
function pending(agent) {
  const k = keyFor(agent);
  if (!k) return null;
  const rec = recOf(readAll(), k);
  return rec && rec.pending ? rec.pending : null;
}

/**
 * Hold a proposal. { ok:true, pending } or { ok:false, code, because, pending? }.
 * code 'pending' means one is already waiting (refused, never replaced); 'bad' a text or name we cannot take.
 * opts (kosmos#11645): rule (the rule heading), more (join the asker's own waiting addition: then joined:true), askerKey.
 */
function propose(agent, text, askedBy, now, opts) {
  /* kosmos#11645: opts.rule gives the addition the rule heading; opts.more adds this text to the asker's OWN waiting
     addition (one waiting entry per agent stays, the 10-05 ruling: a different asker is still refused, never replaced). */
  const rule = !!(opts && opts.rule === true);
  const more = !!(opts && opts.more === true);
  /* The asking agent's session name, when the route knows it: what --more compares, since two agents can share a
     display name (askedBy). Kept on the waiting addition; an entry from before it compares askedBy. */
  const askerKey = opts && typeof opts.askerKey === 'string' && opts.askerKey.trim() ? opts.askerKey.trim() : null;
  const k = keyFor(agent);
  if (!k) return { ok: false, code: 'bad', because: 'that is not a name we can look up' };
  /* Review 11: well-formed, so the bytes written and the span recorded are the same text (see askerWords). */
  /* Review 16: LF line ends, as the file is read (readText), so the span written always matches what is read back. */
  const body = String(text == null ? '' : text).toWellFormed().replace(/\r\n?/g, '\n');
  if (!body.trim()) return { ok: false, code: 'bad', because: 'the addition is empty' };
  /* Review 5: never Kosmos's own markers. An addition carrying `<!-- kosmos:projects:start -->` (or any comment) would
     give the target two managed blocks, and the projects / doctrine sync would stop for that agent for good. Refused as
     engine/catalogue.js refuses a role text with a comment, for the same reason. */
  if (body.includes('<!--') || body.includes('-->')) {
    return { ok: false, code: 'bad', because: 'the addition holds an HTML comment (<!-- or -->), which Kosmos uses for its own markers in instructions; take it out and propose again' };
  }
  /* Review 12: a line in Kosmos's own heading format would name an asker who asked for nothing. */
  if (Buffer.byteLength(body, 'utf8') > MAX_TEXT_BYTES) {
    return { ok: false, code: 'bad', because: `the addition is too long (at most ${MAX_TEXT_BYTES / 1024} KB)` };
  }
  /* Review 14: any line starting "Added on", whatever its markup (an underlined heading is a heading too). Review 15:
     whatever the space between the words (a tab, two spaces, a no-break space), and "Added on" alone on its line.
     After the size check, so the scan is over at most 16 KB. */
  /* Review 16: whatever comes first on the line that is not a letter or digit (heading marks, a quote, a list dash, bold,
     an HTML tag's brackets, any space).
     🛑 Review 17, DECIDED: this is a COURTESY for the ordinary spellings, NOT a security boundary, and it is not to be
     extended spelling by spelling (entities, zero-width or fullwidth letters will always find another). What marks
     Kosmos's own heading is the id comment line under it, which a proposal cannot hold (comments are refused above),
     and the person reads the whole text before pressing Apply. */
  if (/^[^\p{L}\p{N}\n]*(h[1-6]>)?Added\s+on(\s|$)/imu.test(body)) {
    return { ok: false, code: 'bad', because: 'the addition holds a line starting "## Added on", which Kosmos writes itself to say who asked; reword that line and propose again' };
  }
  /* kosmos#11645: the same courtesy for the rule heading (not a boundary either: the id line under it is what marks it). */
  if (/^[^\p{L}\p{N}\n]*(h[1-6]>)?Rules\s+you\s+always\s+keep(?![\p{L}\p{N}])/imu.test(body)) {
    return { ok: false, code: 'bad', because: `the addition holds a line starting "## ${RULE_HEADING}", which Kosmos writes itself above a rule; reword that line and propose again` };
  }
  const who = String(askedBy == null ? '' : askedBy).trim();
  if (!who) return { ok: false, code: 'bad', because: 'we could not tell which agent is asking' };
  const all = readForWrite();
  if (failedRead(all)) return { ok: false, code: 'bad', because: failSaid(all) };
  const rec = recOf(all, k) || {};
  const newId = () => require('node:crypto').randomBytes(6).toString('hex');
  if (rec.pending && !more) return { ok: false, code: 'pending', pending: rec.pending, because: 'an addition is already waiting' };
  if (rec.pending) {
    const p = rec.pending;
    const sameAsker = p.askerKey ? p.askerKey === askerKey : String(p.askedBy || '').trim() === who;
    if (!sameAsker) {
      return { ok: false, code: 'pending', pending: p, because: 'an addition another agent asked for is already waiting, and only its asker can add to it' };
    }
    if ((p.rule === true) !== rule) {
      return { ok: false, code: 'bad', because: rule
        ? 'the waiting addition is not a rule, so a rule cannot join it; propose it after the person applies or dismisses that one'
        : 'the waiting addition is a rule, so this can join it only as a rule (--rule)' };
    }
    /* An Apply that wrote the file but could not record it leaves this text in the file; joining now would give it a new
       block, and the next Apply would add the old text a second time, out of Undo's reach. */
    const { cur, text: curText } = readText(agent);
    const absent = !!(cur && !cur.exists && cur.editable);
    const at = absent ? 'gone' : whereIs(curText, { block: blockOf(p) });
    if (at !== 'gone') {
      return { ok: false, code: 'bad', because: at === 'unread'
        ? 'the instructions could not be read, so Kosmos cannot tell whether the waiting addition is already in them; try again later'
        : at === 'changed'
          ? 'the waiting addition is already in the instructions but was edited there, so nothing can join it; the person can Dismiss it on the page, then you can propose again'
          : 'the waiting addition is already in the instructions (an earlier Apply could not record it), so nothing can join it until the person presses Apply again' };
    }
    const joined = String(p.text).trimEnd() + '\n' + body.replace(/^\n+/, '');
    if (Buffer.byteLength(joined, 'utf8') > MAX_TEXT_BYTES) {
      return { ok: false, code: 'bad', because: `the waiting addition with this added would be too long (at most ${MAX_TEXT_BYTES / 1024} KB)` };
    }
    /* A new id: the page's Apply carries the id it showed, so text added after the person read it is never applied
       unseen (apply refuses a stale id). The heading's date stays the first ask's. */
    rec.pending = Object.assign({}, p, { text: joined, id: newId() }, !p.askerKey && askerKey ? { askerKey } : {});
    all.agents[k] = rec;
    writeAll(all);
    return { ok: true, pending: rec.pending, joined: true };
  }
  rec.pending = { text: body, askedBy: who, askedAt: new Date(Number.isFinite(now) ? now : Date.now()).toISOString(), id: newId() };
  if (rule) rec.pending.rule = true;
  if (askerKey) rec.pending.askerKey = askerKey;
  all.agents[k] = rec;
  writeAll(all);
  return { ok: true, pending: rec.pending };
}

/** The person dismisses the waiting addition. */
function dismiss(agent, opts) {
  const k = keyFor(agent);
  if (!k) return { ok: false, because: 'that is not a name we can look up' };
  const all = readForWrite();
  if (failedRead(all)) return { ok: false, because: failSaid(all) };
  const rec = recOf(all, k);
  if (!rec || !rec.pending) return { ok: false, code: 'none', because: 'there is no addition waiting' };
  /* kosmos#11645: as apply, a page that showed an earlier text (before --more) dismisses nothing. */
  const shown = opts && opts.id;
  if (shown != null && shown !== rec.pending.id) {
    return { ok: false, code: 'changed', because: 'the waiting addition changed after this page showed it, so nothing was dismissed. Read it again first' };
  }
  /* Review 10: an Apply that wrote the file but could not record it leaves the addition both waiting and in the file.
     Dismissing then would leave it there with nothing on the page that says so or can take it out. */
  const { cur, text } = readText(agent);
  /* Review 12: and while the file cannot be read, since then nobody can tell (Undo refuses the same way).
     Review 13: a file that does not exist yet (editable, just absent) holds no addition: that is 'gone', not 'unread'. */
  const absent = !!(cur && !cur.exists && cur.editable);
  const w = absent ? 'gone' : whereIs(text, { block: blockOf(rec.pending) });
  if (w === 'unread') return { ok: false, because: ((cur && cur.because) || 'these instructions could not be read') + ', so Kosmos cannot tell whether an earlier Apply already added this' };
  if (w === 'here') {
    return { ok: false, code: 'applied', because: 'this addition is already in the instructions (an earlier Apply wrote it but could not record it). Press Apply to finish; Undo can then take it out' };
  }
  delete rec.pending;
  all.agents[k] = rec;
  writeAll(all);
  return { ok: true };
}

/** Review 1: removing an agent forgets its entry, so a new agent with that name inherits nothing. */
function forget(agent) {
  const k = keyFor(agent);
  if (!k) return { ok: false };
  const all = readForWrite();
  if (failedRead(all)) return { ok: false };
  /* Review 2: the removal may be handed another capitalisation of the name; every matching key goes. */
  const gone = Object.keys(all.agents).filter((key) => key === k || key.toLowerCase() === k.toLowerCase());
  if (!gone.length) return { ok: true };
  for (const key of gone) delete all.agents[key];
  writeAll(all);
  return { ok: true };
}

/** The person applies the waiting addition: appended at the end, under who asked and when. */
function apply(agent, now, opts) {
  const k = keyFor(agent);
  if (!k) return { ok: false, because: 'that is not a name we can look up' };
  const all = readForWrite();
  if (failedRead(all)) return { ok: false, because: failSaid(all) };
  const rec = recOf(all, k);
  if (!rec || !rec.pending) return { ok: false, code: 'none', because: 'there is no addition waiting' };
  const cur = instructions.read(agent);
  if (!cur || !cur.exists) return { ok: false, because: (cur && cur.because) || 'these instructions could not be read' };
  const p = rec.pending;
  /* kosmos#11645: the page sends the id it showed. A different id means text was added (--more) after the person read
     it, so nothing is applied unseen. No id at all is an older page, and keeps the earlier behaviour. */
  const shown = opts && opts.id;
  if (shown != null && shown !== p.id) {
    return { ok: false, code: 'changed', because: 'the waiting addition changed after this page showed it, so nothing was added. Read it again, then apply' };
  }
  const block = blockOf(p);
  const curText = String(cur.text == null ? '' : cur.text);
  /* Review 3: IDEMPOTENT. If the file already holds exactly this addition (an earlier press wrote it but could not record
     it), it is only recorded now, never added a second time. Review 9: where the addition stands is read from the FILE
     (whereIs); if its id line is there but the addition is not there exactly as written (edited, copied), it is neither
     added again nor recorded. */
  const w = whereIs(curText.replace(/\r\n/g, '\n'), { block });   // review 15: LF view, as readText
  if (w === 'changed') {
    return { ok: false, code: 'edited', because: 'this addition is already in the instructions but was changed or copied there, so Kosmos will not add it again. Remove it by hand if you want it gone, or Dismiss it' };
  }
  if (w !== 'here') {
    try {
      instructions.write(agent, curText.trimEnd() + block, cur.version, undefined, { who: 'person', because: `You added a section ${askerWords(p.askedBy)} asked for` });
    } catch (e) {
      return { ok: false, because: (e && e.message) || 'the instructions could not be saved' };
    }
  }
  /* `block`: the exact span written. Everything the page and Undo say is read from the file against it. */
  rec.last = { appliedAt: new Date(Number.isFinite(now) ? now : Date.now()).toISOString(), askedBy: p.askedBy, block };
  delete rec.pending;
  all.agents[k] = rec;
  try {
    writeAll(all);
  } catch {
    return { ok: false, code: 'unrecorded', because: 'The addition is in the instructions, but Kosmos could not record it. Press Apply again to finish; as long as the instructions are not changed first, it is not added a second time' };
  }
  return { ok: true, last: publicLast(agent, rec.last) };
}

/** What the page shows about the last applied addition: when, who asked, whether Undo can still work, and if not, why.
 *  Review 3: read from the FILE, not only the record: a file back at the earlier text is undone (even if recording the
 *  undo failed), and each reason Undo is not offered is told apart, so the page never says "edited" when nobody did. */
/* Rebase review: where the applied span sits in the current text, once and exactly; -1 when it is not there exactly
   once (taken out, edited, or duplicated by hand). */
/* Review 7: the span is matched from its heading line on, WITHOUT the blank lines Apply wrote in front of it. When the
   addition sits right after Kosmos's community block, projects.removeBlock (the community switch turned off, or a
   restart while not taking part) takes the blank lines on both sides of the block, so a match that needed them read
   as "edited" though nobody edited. */
function coreOf(block) { return typeof block === 'string' ? block.replace(/^\n+/, '') : ''; }
function spanAt(text, last) {
  const core = coreOf(last && last.block);
  if (!core || typeof text !== 'string') return -1;
  const at = text.indexOf(core);
  if (at === -1 || text.indexOf(core, at + 1) !== -1) return -1;
  return at === 0 || text[at - 1] === '\n' ? at : -1;
}
/* The text with the applied span taken out: the blank lines before it go with it. At the end of the file the end is
   trimmed to one newline (Apply trimmed the end before appending); in the middle, the gap that was in front of the
   addition now joins what was before it to what follows it. */
function withoutSpan(text, last) {
  const at = spanAt(text, last);
  if (at === -1) return null;
  let cut = at;   // review 12: a loop, not /\n+$/ (quadratic on a long run of newlines followed by text)
  while (cut > 0 && text[cut - 1] === '\n') cut -= 1;
  const head = text.slice(0, cut);
  const tail = text.slice(at + coreOf(last.block).length);
  if (!tail.trim()) return head.trimEnd() + '\n';
  return head + text.slice(head.length, at) + tail.replace(/^\n+/, '');
}
/* Review 9: where the applied addition stands, read from the file alone (never from the record, which can lag the file:
   a failed record write, or the person restoring an earlier version). 'here': exactly once as written; 'gone': its id
   line is not in the file (Undo, or taken out by hand); 'changed': the id line is there but the addition is not there
   exactly once as written; 'unread': the file could not be read. Proposals cannot hold comments (propose refuses them),
   so the id line is only ever Kosmos's own. */
/* Review 10: a TRACE of the addition is its heading line with its id line under it, or its heading with its text. A
   stray copy of the id line alone (quoted in a note) is not one, and deleting only the id line (it looks like clutter
   in an editor) leaves one. */
function tracesOf(block) {
  const core = coreOf(block);
  const end = core.indexOf(' -->');
  const pair = end === -1 ? '' : core.slice(0, end + 4);
  const heading = core.split('\n')[0];
  const body = pair ? core.slice(pair.length).trim() : '';
  return { pair, heading, body };
}
function whereIs(text, last) {
  if (typeof text !== 'string') return 'unread';
  if (withoutSpan(text, last) !== null) return 'here';
  const { pair, heading, body } = tracesOf(last && last.block);
  /* The heading and the text with only blank space between them: what deleting only the id line leaves. (Another
     addition with the same heading and words has its own id line between them, so it is not this one's trace.) */
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /* Review 14: the id line with the text under it is a trace too (the person reworded only Kosmos's heading). */
  const idLine = pair ? pair.split('\n')[1] || '' : '';
  const near = (a, b) => !!a && !!b && new RegExp(esc(a) + '\\s*' + esc(b)).test(text);
  const traced = (pair && text.includes(pair)) || near(heading, body) || near(idLine, body);
  return traced ? 'changed' : 'gone';
}
function readText(agent) {
  let cur = null;
  try { cur = instructions.read(agent); } catch { cur = null; }
  const raw = cur && cur.exists ? String(cur.text == null ? '' : cur.text) : null;
  /* Review 15: read with LF line ends, so a file an editor turned to CRLF still shows the addition where it is; `crlf`
     says to write CRLF back (Undo), so the person's line ends are kept. */
  return { cur, text: raw === null ? null : raw.replace(/\r\n/g, '\n'), crlf: raw !== null && raw.includes('\r\n') };
}
function publicLast(agent, last) {
  if (!last) return null;
  const { text } = readText(agent);
  const w = whereIs(text, last);
  let blocked = null;
  /* "short" is judged on the text Undo would actually write. */
  if (w === 'here') blocked = withoutSpan(text, last).trim().length < instructions.MIN_CHARS ? 'short' : null;
  else if (w === 'changed') blocked = 'edited';
  else if (w === 'unread') blocked = 'unknown';
  const undone = w === 'gone';
  return { appliedAt: last.appliedAt, askedBy: last.askedBy, undoable: w === 'here' && !blocked, undone, blocked };
}

/** The person undoes the last addition: takes out just that span, while it is there exactly as written. */
function undo(agent) {
  const k = keyFor(agent);
  if (!k) return { ok: false, because: 'that is not a name we can look up' };
  const all = readForWrite();
  if (failedRead(all)) return { ok: false, because: failSaid(all) };
  const rec = recOf(all, k);
  const last = rec && rec.last;
  if (!last) return { ok: false, code: 'none', because: 'there is no addition to undo' };
  /* Review 9: from the file, as the page reads it: taken out just as written, whatever else changed (Kosmos's own block
     refreshes since #5297, the person's edits elsewhere); refused when the addition itself changed. */
  const { cur, text, crlf } = readText(agent);
  const w = whereIs(text, last);
  if (w === 'gone') return { ok: false, code: 'none', because: 'that addition is no longer in the instructions' };
  if (w === 'unread') return { ok: false, because: (cur && cur.because) || 'these instructions could not be read' };
  if (w === 'changed') return { ok: false, code: 'edited', because: 'the addition was edited after it was added, so it cannot be undone here' };
  try {
    const out = withoutSpan(text, last);
    instructions.write(agent, crlf ? out.replace(/\n/g, '\r\n') : out, cur.version, undefined, { who: 'person', because: `You took out the section ${askerWords(last.askedBy)} asked for` });
  } catch (e) {
    return { ok: false, because: (e && e.message) || 'the instructions could not be saved' };
  }
  last.undoneAt = new Date().toISOString();   // a note for the record only; the page reads undone from the file
  rec.last = last;
  all.agents[k] = rec;
  try { writeAll(all); } catch { /* the addition is out of the file; the page reads it as undone from the file */ }
  return { ok: true };
}

/** The page's read: the waiting addition and the last applied one. */
function state(agent) {
  const k = keyFor(agent);
  if (!k) return { pending: null, last: null };
  const all = readAll();
  if (all === UNREADABLE) return { pending: null, last: null, unreadable: true };
  if (all === BUSY) return { pending: null, last: null, busy: true };
  const rec = recOf(all, k) || {};
  return { pending: rec.pending || null, last: publicLast(agent, rec.last), movedAside: all.movedAside || null, movedAt: all.movedAt || null };
}

module.exports = { get FILE() { return file(); }, MAX_TEXT_BYTES, RULE_HEADING, headingLine, pending, propose, dismiss, apply, undo, state, forget };
