'use strict';
/**
 * kosmos#10272: the `kosmos feedback` verbs an agent runs about ITS OWN report (write, write --unchanged, note, show,
 * day, day note), as one function each, so they can run in two places with one copy of the logic:
 *
 *   - on this computer, in the CLI's own process (as they always did), or
 *   - ON THE BOARD (POST /api/feedback/run), for an agent that runs in the token-only sandbox (kosmos#4491).
 *
 * Why the second place exists. Each verb works from files: it learns who is asking by looking the agent's launch token
 * up in the token folder, and it saves under Kosmos's data folder. The sandbox refuses both, rightly: the token folder
 * holds every agent's token, and a sandboxed session may write only inside its own folder. So in the sandbox `feedback
 * day` said it could not tell who was asking and `feedback write` could not save, while `kosmos whoami`, which asks the
 * board, knew the agent. The board is not sandboxed, and it already knows an agent from the token alone. The same
 * functions run there, given the same thing they are given here: an environment that holds the agent's token. Who is
 * asking is therefore decided by the same code in both places.
 *
 * This file never talks to the board. The CLI does that itself (install/kosmos _fb_ask), through the one request path
 * that proves the board is the board before a token leaves the shell.
 *
 * Each verb answers with the exit code and the text the CLI's inline node used to produce, so the sentences the shell
 * composes from them did not move. What is new: a save that failed says why.
 */

/* Engine modules are loaded from the folder the CALLER names (the CLI passes its own app folder's engine, as its inline
   node always did), and from this file's own folder otherwise. One folder for all of them, so a verb never mixes two
   engines. */
function loader(dir) {
  const base = typeof dir === 'string' && dir ? dir : __dirname;
  return (name) => require(require('node:path').join(base, name));
}

/** A sentence for why a save failed, from the error's code. Never the error's message: it can hold a path. */
function whySave(e, onBoard) {
  const c = e && e.code;
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return (onBoard ? 'Kosmos itself' : 'this session') + ' is not allowed to write in Kosmos\'s data folder on this computer';
  if (c === 'ENOSPC' || c === 'EDQUOT') return 'this computer\'s disk is full';
  if (c === 'ENOENT') return 'Kosmos\'s data folder is not where it is expected';
  return 'the file could not be written' + codeOf(e);
}
function codeOf(e) {
  const c = e && e.code;
  return typeof c === 'string' && /^[A-Z0-9_]{2,24}$/.test(c) ? ' (' + c + ')' : '';
}

/* The verbs that write a file. `unchanged` only reads (it finds the earlier report; the write that follows saves). */
const WRITES = new Set(['write', 'note', 'withdraw', 'daynote']);
/* The code each verb's caller already reads as "it could not be done". */
function failCode(verb) { return verb === 'write' || verb === 'note' || verb === 'withdraw' ? 3 : 1; }

/** How a verb's `err` is shown: its own complete sentence (it ends with a newline) as it is; a bare reason as one
 *  sentence of its own. One formatter, for the CLI's process and for the board's answer. */
function errText(verb, err) {
  const s = String(err || '');
  if (!s) return '';
  return /\n$/.test(s) ? s : (WRITES.has(verb) || verb === 'unchanged' ? 'Nothing was saved: ' : 'Kosmos could not read that: ') + s + '.\n';
}

function argvOf(input) {
  return Array.isArray(input && input.argv) ? input.argv.filter((x) => typeof x === 'string') : [];
}
const text = (v) => (typeof v === 'string' ? v : null);
const NOBODY = 'Kosmos cannot tell which agent is asking';

/* Each verb gets `x`: `lazy` (the loader), `say` (stdout, in order) and `own` (true on the board: the caller's own report
   only, and never an unnamed writer). `say` matters for the two saves: the save line
   is said BEFORE the report is sent, so a process that dies during the send has still said it saved. */
const VERBS = {
  /* write --unchanged: 1 unreadable, 5 a report already saved today, 4 no earlier report (out: the newest day of another
     writer, when there is one), 0 with "<day>\n<body>". */
  unchanged(input, env, x) {
    const note = input.note == null ? '' : text(input.note);
    if (note === null) return { code: 1, err: 'the line after --unchanged must be text' };
    let u;
    try {
      const fb = x.lazy('feedback'); const from = fb.writer(env);
      if (x.own && !from) return { code: 1, err: NOBODY };
      u = fb.unchanged(from, note);
    } catch { return { code: 1 }; }
    if (u && u.why === 'today') return { code: 5 };
    if (!u || !u.ok) { x.say(u && u.newest ? String(u.newest) : ''); return { code: 4 }; }
    x.say(u.day + '\n' + u.body);
    return { code: 0 };
  },

  /* write: 3 not saved (err says why), else "SAVED\n" [+ "GONE <sentence>\n"] + the sentence about sending. */
  async write(input, env, x) {
    const body = text(input.body);
    if (body === null) return { code: 3, err: 'a report is text' };
    let d; let gone = '';
    const fb = x.lazy('feedback');
    if (input.day && !(typeof input.day === 'string' && fb.isDateKey(input.day))) return { code: 3, err: 'the day must be a real day, as YYYY-MM-DD' };
    /* The CLI sends a day only after --unchanged, and it is the day that check ran on: today, or yesterday when
       midnight fell between the two. On the board no other day is written (a caller cannot fill any day's file). */
    if (x.own && input.day && input.day !== fb.today() && input.day !== fb.dateKey(new Date(Date.now() - 86400000))) {
      return { code: 3, err: 'a report is saved for today' };
    }
    try {
      const from = fb.writer(env);
      if (x.own && !from) return { code: 3, err: NOBODY };
      const w = fb.write(body, { from, ...(input.day ? { date: input.day } : {}) });
      d = w.date;
      try { gone = typeof fb.replacedNotesLine === 'function' ? fb.replacedNotesLine(w.notesReplaced) : ''; } catch { gone = ''; }
    } catch (e) { return { code: 3, err: whySave(e, x.own) }; }
    if (!d) return { code: 3, err: 'the save did not say which day it wrote' };
    x.say('SAVED\n' + (gone ? 'GONE ' + gone + '\n' : ''));
    let fbs;
    try { fbs = x.lazy('feedbacksend'); } catch { x.say('Saved the product-feedback report on this computer. Kosmos could not check whether it was sent.'); return { code: 0 }; }
    /* The save line is already said: a sentence that cannot be made leaves a failing code, which the CLI reads as
       "saved, and nothing known about sending" (cli.feedback-writenotes-8919). */
    let state; try { const r = await fbs.sendNow(d); state = r && r.state; } catch { state = 'failed'; }
    try { x.say(fbs.writeMessage(state)); } catch { return { code: 1 }; }
    return { code: 0 };
  },

  /* note: 3 not saved (err says why), 5 no text, 6 a bad or future date, 4 no report of this agent's that day. */
  async note(input, env, x) {
    const body = text(input.body);
    if (body === null) return { code: 3, err: 'a note is text' };
    if (input.day != null && input.day !== '' && typeof input.day !== 'string') return { code: 6 };
    let r; const fb = x.lazy('feedback');
    try {
      const from = fb.writer(env);
      if (x.own && !from) return { code: 3, err: NOBODY };
      r = fb.note(from, body, input.day ? input.day : undefined);
    } catch (e) { return { code: 3, err: whySave(e, x.own) }; }
    if (!r || !r.ok) return { code: r && r.why === 'empty' ? 5 : r && r.why === 'date' ? 6 : 4 };
    x.say('SAVED ' + r.date + '\n');
    let fbs;
    try { fbs = x.lazy('feedbacksend'); } catch { x.say('Added the note on this computer. Kosmos could not check whether it will be sent.'); return { code: 0 }; }
    if (r.date !== fb.today()) { try { x.say(fbs.noteEarlierDay(r.date)); } catch { return { code: 1 }; } return { code: 0 }; }
    let state; try { const s = await fbs.sendNow(r.date); state = s && s.state; } catch { state = 'failed'; }
    try { x.say(fbs.noteMessage(state)); } catch { return { code: 1 }; }
    return { code: 0 };
  },

  /* withdraw (kosmos#11560): 3 not saved (err says why), 5 no words, 6 a bad or future date, 4 no report of this agent's
     that day, 7 no line starts so, 8 several do (err lists them). */
  async withdraw(input, env, x) {
    const start = text(input.start);
    if (start === null) return { code: 3, err: 'the start of the line is text' };
    if (input.day != null && input.day !== '' && typeof input.day !== 'string') return { code: 6 };
    let r; const fb = x.lazy('feedback');
    try {
      const from = fb.writer(env);
      if (x.own && !from) return { code: 3, err: NOBODY };
      r = fb.withdraw(from, start, input.day ? input.day : undefined);
    } catch (e) { return { code: 3, err: whySave(e, x.own) }; }
    if (r && r.why === 'nomatch') return { code: 7, err: 'No line of your report that day starts with those words, so nothing was changed.\n' };
    if (r && r.why === 'many') {
      return { code: 8, err: 'Several lines of your report that day start with those words, so nothing was changed. Give more of the line you mean:\n'
        + (r.lines || []).map((l) => '  ' + l + '\n').join('') };
    }
    if (!r || !r.ok) return { code: r && r.why === 'empty' ? 5 : r && r.why === 'date' ? 6 : 4 };
    x.say('SAVED ' + r.date + '\n');
    let fbs;
    try { fbs = x.lazy('feedbacksend'); } catch { x.say('Withdrew the line on this computer. Kosmos could not check whether the changed report will be sent.'); return { code: 0 }; }
    let said;
    if (r.date !== fb.today()) { try { said = fbs.withdrawEarlierDay(r.date); } catch { return { code: 1 }; } }
    else {
      let state; try { const s = await fbs.sendNow(r.date, undefined, { withdrawn: true }); state = s && s.state; } catch { state = 'failed'; }
      try { said = fbs.withdrawMessage(state); } catch { return { code: 1 }; }
    }
    const kept = r.kept > 0 ? ' ' + (r.kept === 1 ? 'One longer line also starts with those words and was kept' : r.kept + ' longer lines also start with those words and were kept')
      + ': if that is the one you meant, withdraw it with more of its words, and check with kosmos feedback show.' : '';
    x.say((r.count > 1 ? 'That line was in your report ' + r.count + ' times, and each copy was withdrawn. ' : '') + said + ' ' + fbs.WITHDRAW_REACH + kept);
    return { code: 0 };
  },

  show(input, env, x) {
    const fb = x.lazy('feedback');
    const a = fb.showArgs(argvOf(input));
    if (a.error) return { code: 2, err: a.error + '\n' };
    const who = fb.writer(env);
    /* On the board (x.own) a caller reads its OWN report and nothing else. The session asking is one that is not allowed
       to read the reports folder, so --all, and the every-report view an unnamed writer gets, are not handed to it. */
    if (x.own && a.all) return { code: 2, err: 'From this session kosmos feedback show prints your own report; --all is for a session that can read every report.\n' };
    if (x.own && !who) return { code: 1, err: 'Kosmos cannot tell which agent is asking, so it prints nobody\'s report.\n' };
    x.say(fb.showText(a.date, who, a.all));
    return { code: 0 };
  },

  daynote(input, env, x) {
    const day = x.lazy('feedbackday');
    if (typeof day.addNote !== 'function') return { code: 2, err: 'This Kosmos cannot keep day notes yet.\n' };
    const r = day.addNote(day.recordWho(env), argvOf(input));
    if (r.error) return { code: r.error === day.NOTE_USAGE ? 2 : 1, err: r.error + '\n' };
    x.say('Noted for your day on this computer (' + r.count + ' today). It shows in kosmos feedback day; nothing is sent.\n');
    return { code: 0 };
  },

  day(input, env, x) {
    const day = x.lazy('feedbackday');
    const arg = day.dayArg(argvOf(input));
    if (arg.error) return { code: 2, err: arg.error + '\n' };
    const who = day.recordWho(env);
    if (!who) return { code: 1, err: 'Kosmos cannot tell which agent is asking, so it prints nobody\'s day. Run this from your own agent session.\n' };
    x.say(day.digest(arg.date ? { ...who, date: arg.date, asked: true } : who).join('\n') + '\n');
    return { code: 0 };
  },
};

/**
 * Run one verb for the agent `env` names. Never throws. `o.dir` is the engine folder to load from (see loader);
 * `o.say`, when given, receives stdout as it is produced (the CLI's process), and `out` is then empty; without it the
 * text is gathered into `out` (the board's answer). `o.own` is set by the board. `err` is ready to print (errText).
 */
async function run(verb, input, env, o) {
  const opt = o || {};
  if (!Object.prototype.hasOwnProperty.call(VERBS, verb)) return { code: 2, out: '', err: 'Kosmos does not know that feedback command.\n' };
  const parts = [];
  const say = typeof opt.say === 'function' ? opt.say : (s) => parts.push(String(s));
  let r;
  try {
    r = await VERBS[verb](input && typeof input === 'object' && !Array.isArray(input) ? input : {}, env || process.env, { lazy: loader(opt.dir), say, own: opt.own === true });
  } catch (e) {
    /* A verb that throws used to end the CLI's node with a stack trace. It still fails with its own code, and says so
       in a sentence: the kind of error and its code, never its message (it can hold a path). */
    const kind = e && typeof e.name === 'string' && /^[A-Za-z]{1,40}$/.test(e.name) ? e.name : 'an error';
    r = { code: failCode(verb), err: verb === 'write' || verb === 'note' || verb === 'withdraw' ? whySave(e, opt.own === true) : 'Kosmos hit ' + kind + codeOf(e) + ' while doing it' };
  }
  return { code: Number.isInteger(r && r.code) ? r.code : 1, out: parts.join(''), err: errText(verb, r && r.err) };
}

/** The CLI's entry, on this computer: run `verb`, print as it goes, and return the exit code. */
async function main(verb, input, env, io) {
  const o = io || {};
  const out = o.stdout || ((s) => process.stdout.write(s));
  const err = o.stderr || ((s) => process.stderr.write(s));
  const r = await run(verb, input, env || process.env, { dir: o.engineDir, say: (s) => { if (s) out(s); } });
  if (r.err) err(r.err);
  return r.code;
}

module.exports = { run, main, whySave, errText, failCode, VERBS: Object.keys(VERBS) };
