'use strict';
/**
 * kosmos#10272: the `kosmos feedback` verbs an agent runs about ITS OWN report (write, write --unchanged, note, show,
 * day, day note), as one function each, so they can run in two places with one copy of the logic:
 *
 *   - on this computer, in the CLI's own process (as they always did), or
 *   - ON THE BOARD, for an agent that runs in the token-only sandbox (kosmos#4491).
 *
 * Why the second place exists. Each verb works from files: it learns who is asking by looking the agent's launch token
 * up in the token folder, and it saves under Kosmos's data folder. The sandbox refuses both, rightly: the token folder
 * holds every agent's token, and a sandboxed session may write only inside its own folder. So in the sandbox `feedback
 * day` said it could not tell who was asking and `feedback write` could not save, while `kosmos whoami`, which asks the
 * board, knew the agent. The board is not sandboxed, and it already knows an agent from the token alone
 * (POST /api/feedback/run). The same functions run there, given the same thing they are given here: an environment
 * that holds the agent's token. Who is asking is therefore decided by the same code in both places.
 *
 * Each verb returns `{ code, out, err }`: exactly the exit code and the text the CLI's inline node used to produce, so
 * the sentences the shell composes from them did not move. `err` is new for a save that failed: it says why.
 */

const HEX = /^[0-9a-f]+$/;
const OUT_MAX = 4 * 1024 * 1024;     // the most text a board answer may carry back (a report is at most a few hundred KB)

/* Engine modules are loaded from the folder the CALLER names (the CLI passes its own app folder's engine, as its inline
   node always did), and from this file's own folder otherwise. One folder for all of them, so a verb never mixes two
   engines. */
function loader(dir) {
  const base = typeof dir === 'string' && dir ? dir : __dirname;
  return (name) => require(require('node:path').join(base, name));
}

/** A sentence for why a save failed, from the error's code. Never the error's message: it can hold a path. */
function whySave(e) {
  const c = e && e.code;
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return 'this session is not allowed to write in Kosmos\'s data folder on this computer';
  if (c === 'ENOSPC' || c === 'EDQUOT') return 'this computer\'s disk is full';
  if (c === 'ENOENT') return 'Kosmos\'s data folder is not where it is expected';
  return 'the file could not be written' + (typeof c === 'string' && /^[A-Z0-9_]{2,24}$/.test(c) ? ' (' + c + ')' : '');
}

const VERBS = {
  /* write --unchanged: 1 unreadable, 5 a report already saved today, 4 no earlier report (out: the newest day of another
     writer, when there is one), 0 with "<day>\n<body>". */
  unchanged(input, env, lazy) {
    let u;
    try { const fb = lazy('feedback'); u = fb.unchanged(fb.writer(env), String(input.note || '')); } catch { return { code: 1, out: '', err: '' }; }
    if (u && u.why === 'today') return { code: 5, out: '', err: '' };
    if (!u || !u.ok) return { code: 4, out: u && u.newest ? String(u.newest) : '', err: '' };
    return { code: 0, out: u.day + '\n' + u.body, err: '' };
  },

  /* write: 3 not saved (err says why), else "SAVED\n" [+ "GONE <sentence>\n"] + the sentence about sending. */
  async write(input, env, lazy) {
    let d; let gone = '';
    try {
      const fb = lazy('feedback');
      const w = fb.write(String(input.body || ''), { from: fb.writer(env), ...(input.day ? { date: String(input.day) } : {}) });
      d = w.date;
      try { gone = typeof fb.replacedNotesLine === 'function' ? fb.replacedNotesLine(w.notesReplaced) : ''; } catch { gone = ''; }
    } catch (e) { return { code: 3, out: '', err: whySave(e) }; }
    if (!d) return { code: 3, out: '', err: 'the save did not say which day it wrote' };
    let out = 'SAVED\n' + (gone ? 'GONE ' + gone + '\n' : '');
    let fbs;
    try { fbs = lazy('feedbacksend'); } catch { return { code: 0, out: out + 'Saved the product-feedback report on this computer. Kosmos could not check whether it was sent.', err: '' }; }
    /* The save line is already owed: a sentence that cannot be made leaves with it and a failing code, which the CLI
       reads as "saved, and nothing known about sending" (cli.feedback-writenotes-8919). */
    let state; try { const r = await fbs.sendNow(d); state = r && r.state; } catch { state = 'failed'; }
    try { out += fbs.writeMessage(state); } catch { return { code: 1, out, err: '' }; }
    return { code: 0, out, err: '' };
  },

  /* note: 3 not saved (err says why), 5 no text, 6 a bad or future date, 4 no report of this agent's that day. */
  async note(input, env, lazy) {
    let r; const fb = lazy('feedback');
    try { r = fb.note(fb.writer(env), String(input.body || ''), input.day ? String(input.day) : undefined); } catch (e) { return { code: 3, out: '', err: whySave(e) }; }
    if (!r || !r.ok) return { code: r && r.why === 'empty' ? 5 : r && r.why === 'date' ? 6 : 4, out: '', err: '' };
    let out = 'SAVED ' + r.date + '\n';
    let fbs;
    try { fbs = lazy('feedbacksend'); } catch { return { code: 0, out: out + 'Added the note on this computer. Kosmos could not check whether it will be sent.', err: '' }; }
    if (r.date !== fb.today()) { try { return { code: 0, out: out + fbs.noteEarlierDay(r.date), err: '' }; } catch { return { code: 1, out, err: '' }; } }
    let state; try { const x = await fbs.sendNow(r.date); state = x && x.state; } catch { state = 'failed'; }
    try { out += fbs.noteMessage(state); } catch { return { code: 1, out, err: '' }; }
    return { code: 0, out, err: '' };
  },

  show(input, env, lazy) {
    const fb = lazy('feedback');
    const a = fb.showArgs(argvOf(input));
    if (a.error) return { code: 2, out: '', err: a.error + '\n' };
    return { code: 0, out: fb.showText(a.date, fb.writer(env), a.all), err: '' };
  },

  daynote(input, env, lazy) {
    const day = lazy('feedbackday');
    if (typeof day.addNote !== 'function') return { code: 2, out: '', err: 'This Kosmos cannot keep day notes yet.\n' };
    const r = day.addNote(day.recordWho(env), argvOf(input));
    if (r.error) return { code: r.error === day.NOTE_USAGE ? 2 : 1, out: '', err: r.error + '\n' };
    return { code: 0, out: 'Noted for your day on this computer (' + r.count + ' today). It shows in kosmos feedback day; nothing is sent.\n', err: '' };
  },

  day(input, env, lazy) {
    const day = lazy('feedbackday');
    const arg = day.dayArg(argvOf(input));
    if (arg.error) return { code: 2, out: '', err: arg.error + '\n' };
    const who = day.recordWho(env);
    if (!who) return { code: 1, out: '', err: 'Kosmos cannot tell which agent is asking, so it prints nobody\'s day. Run this from your own agent session.\n' };
    return { code: 0, out: day.digest(arg.date ? { ...who, date: arg.date, asked: true } : who).join('\n') + '\n', err: '' };
  },
};

function argvOf(input) {
  return Array.isArray(input && input.argv) ? input.argv.filter((x) => typeof x === 'string').slice(0, 16) : [];
}

/** Run one verb for the agent `env` names. Never throws: a verb that does is its own "could not" code. `dir` is the
 *  engine folder to load from (see loader). */
async function run(verb, input, env, dir) {
  if (!Object.prototype.hasOwnProperty.call(VERBS, verb)) return { code: 2, out: '', err: 'Kosmos does not know that feedback command.\n' };
  try {
    const r = await VERBS[verb](input && typeof input === 'object' ? input : {}, env || process.env, loader(dir));
    return { code: Number.isInteger(r.code) ? r.code : 1, out: String(r.out || ''), err: String(r.err || '') };
  } catch (e) {
    return { code: failCode(verb), out: '', err: verb === 'write' || verb === 'note' ? whySave(e) : '' };
  }
}

const SAVES = new Set(['write', 'note', 'unchanged', 'daynote']);

/* The code each verb's caller already reads as "it could not be done". */
function failCode(verb) { return verb === 'write' || verb === 'note' ? 3 : 1; }

/**
 * Does this session send its feedback verbs to the board? Exactly the rule the CLI uses to present its own token alone
 * (install/kosmos agent_board_token): the token-only switch is on and the token is plain lower-case hex. Those are the
 * sessions the sandbox is locked for. Every other session runs the verbs here, as before.
 */
function viaBoard(env) {
  const e = env || process.env;
  return e.KOSMOS_AGENT_TOKEN_ONLY === '1' && typeof e.KOSMOS_AGENT_TOKEN === 'string' && HEX.test(e.KOSMOS_AGENT_TOKEN);
}

/** Ask the board to run the verb for the agent this token names. Returns `{ code, out, err }`; never throws. */
async function ask(verb, input, env, io) {
  const e = env || process.env;
  const o = io || {};
  const base = String(o.url || e.KOSMOS_FEEDBACK_URL || '').replace(/\/+$/, '');
  const cannot = (why) => ({ code: failCode(verb), out: '', err: why });
  if (!/^https?:\/\/[^\s/]+/.test(base)) return cannot('this session reaches its feedback through the Kosmos board, and it was not told where the board is');
  const doFetch = o.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return cannot('this session reaches its feedback through the Kosmos board, and it has no way to call it');
  const headers = { 'content-type': 'application/json', 'x-kosmos-agent-token': e.KOSMOS_AGENT_TOKEN };
  try {
    const { WORLD_HEADER, worldIdForHeader, currentWorldId } = require('./launchidentity');
    headers[WORLD_HEADER] = worldIdForHeader(currentWorldId(e));
  } catch { /* an engine without worlds: the default board */ }
  let res; let j;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), o.timeoutMs || 60000) : null;
  try {
    res = await doFetch(base + '/api/feedback/run', { method: 'POST', headers, body: JSON.stringify({ verb, input }), ...(ctl ? { signal: ctl.signal } : {}) });
    const text = await res.text();
    if (text.length > OUT_MAX) return cannot('the board\'s answer was too long to read');
    try { j = JSON.parse(text); } catch { j = null; }
  } catch {
    return cannot('the Kosmos board did not answer; try again in a minute');
  } finally { if (timer) clearTimeout(timer); }
  if (res.status === 200 && j && Number.isInteger(j.code) && typeof j.out === 'string' && typeof j.err === 'string') return { code: j.code, out: j.out, err: j.err };
  const said = j && typeof j.error === 'string' ? j.error : (j && typeof j.because === 'string' ? j.because : '');
  if (res.status === 404) return cannot('this Kosmos board is older than this command and cannot save a report for a session like this one; update Kosmos');
  return cannot(said ? 'the Kosmos board said: ' + said.replace(/[\r\n]+/g, ' ').slice(0, 300) : 'the Kosmos board refused it (' + res.status + ')');
}

/**
 * The CLI's entry: run `verb` here, or ask the board, and return the exit code. stdout carries exactly what the inline
 * node printed. A verb's own complete sentence (it ends with a newline) goes to stderr as it is; a bare reason goes
 * there as one sentence of its own, printed before the shell's.
 */
async function main(verb, input, env, io) {
  const e = env || process.env;
  const o = io || {};
  const r = viaBoard(e) ? await ask(verb, input, e, o) : await run(verb, input, e, o.engineDir);
  const out = o.stdout || ((s) => process.stdout.write(s));
  const err = o.stderr || ((s) => process.stderr.write(s));
  if (r.out) out(r.out);
  if (r.err) err(/\n$/.test(r.err) ? r.err : (SAVES.has(verb) ? 'Nothing was saved: ' : 'Kosmos could not read that: ') + r.err + '.\n');
  return r.code;
}

module.exports = { run, ask, main, viaBoard, whySave, failCode, VERBS: Object.keys(VERBS) };
