'use strict';
/**
 * #5874: one recorded task event (engine/taskchat.js) in plain words, for the CLIs (`kosmos task activity`, on the Mac
 * and on Windows). It is the page's tkActPhrase (web/index.html), with the page's member lookup passed in as
 * `nameOfMember(sessionName)`. The page cannot require this file, so it keeps its own copy; taskactphrase.test.js holds
 * the two to the same words for every kind and fails when either knows a kind the other does not.
 * The words are RAW (taskchat keeps them unescaped): a caller printing to a terminal makes them one line itself.
 *
 * `opts.forAgent` (the CLIs, whose reader is an agent): the page speaks to the person as "You"; read by an agent, "You"
 * would name the agent, so it says "The person". And words a person or an agent wrote are QUOTED, as `kosmos task list`
 * quotes words Kosmos did not write: a message (`said`: its words are its writer's, an agent's or the person's, tasks.say, so it is
 * marked too), a part's sentence, the done-when checks, and a run's or a built mark's note. None can then pass for one
 * of the lines Kosmos writes about the task. A repeat's words are Kosmos's own (from the schedule) and are not quoted.
 * Names are not quoted either: they are the agents' card names (what the page's member rows and its tskAgentName both
 * show, so a former member is named the same way), set by the person or read off an agent's identity line. A due date,
 * a count and a task number are Kosmos's own validated values. Every printed line is made one line, with control and
 * format characters taken out, by the CLIs. The parity test holds the page mode (no opts) to the page; the agent
 * wording is held by cli.task-activity-5874.test.js and this file's own forAgent tests. Without opts the words are the page's, which
 * taskactphrase.test.js holds them to.
 */
/* Quote characters inside a message become a plain apostrophe (and brackets plain ones), so a message cannot close its
   own quotation: install/kosmos's `task list` q(), the same set. */
const quoted = (v) => '"' + String(v).normalize('NFKC').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
  .replace(/["\u02BA\u02EE\u2032\u2035\u05F4\u3003\u275D\u275E\p{Pi}\p{Pf}]/gu, "'")
  .replace(/\p{Ps}/gu, '(').replace(/\p{Pe}/gu, ')') + '"';
function phrase(ev, nameOfMember, opts) {
  const agent = Boolean(opts && opts.forAgent);
  const YOU = agent ? 'The person' : 'You';
  /* Review 2: words a person or an agent wrote (a part's sentence, the done-when checks, a run's or a built mark's note)
     are quoted too, worded for an agent, so none of them can read as a line of Kosmos's own. */
  const own = (v) => (agent ? quoted(v) : v);
  /* kosmos#7184: a hold's time (stored as an ISO instant) reads in the person's own clock on the page; an agent gets the
     exact instant. Anything else (a task's words) is left as it is. */
  const when = (v) => {
    const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : NaN;
    return agent || !Number.isFinite(t) ? v : new Date(t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  };
  // kosmos#10956: a name is a string; anything else (only hand-edited data) is no name, as the iPhone reads it.
  const nameOf = (sn) => (typeof sn === 'string' && sn ? (typeof nameOfMember === 'function' ? nameOfMember(sn) : sn) || sn : null);
  switch (ev.kind) {
    case 'created': { const who = nameOf(ev.who); return (who ? 'Created and given to ' + who : 'Created') + (ev.parent ? ', under task ' + ev.parent : '') + (ev.doneWhen ? '. Done when: ' + own(ev.doneWhen) : ''); }
    case 'assigned': {
      const who = nameOf(ev.who);
      // #10949: an Assigner give says why it chose (engine/tasks.js assignerWhy), or that it took the part back.
      if (ev.via === 'assigner' && ev.back === true) return (who ? who + ' put back on a part' : 'A part left with nobody on it') + ': the Assigner could not reach the agent it had just given it to';
      if (ev.via === 'assigner' && who) {
        const from = nameOf(ev.from);
        const why = [];
        if (Number.isSafeInteger(ev.freeMin) && ev.freeMin >= 0) why.push(who + ' had been free for at least ' + ev.freeMin + (ev.freeMin === 1 ? ' minute' : ' minutes'));
        if (Number.isSafeInteger(ev.others) && ev.others >= 0) why.push(ev.others === 0 ? 'no other free member could have been given it at the pick' : ev.others + (ev.others === 1 ? ' other free member' : ' other free members') + ' could also have been given it at the pick');
        return (from ? 'The Assigner moved a part to ' + who : 'The Assigner put ' + who + ' on a part')
          + (why.length ? ': ' + why.join(', ') : '') + (from ? '. It came from ' + from + ', which had hit its usage limit' : '') + (typeof ev.role === 'string' && ev.role ? '. Its role here: ' + own(ev.role) + ' (role words are not matched to the task)' : ev.noRole === true ? '. No role set here' : '');
      }
      return who ? who + ' put on a part' : 'A part left with nobody on it';
    }
    case 'part-added': return 'A part added' + (ev.sentence ? ': ' + own(ev.sentence) : '');
    case 'part-closed': return 'A part marked done';
    case 'part-reopened': return 'A part put back';
    case 'due-set': return ev.dueDate ? 'Due date set to ' + ev.dueDate : 'Due date set';
    case 'due-cleared': return 'Due date cleared';
    // #5152: what finished means for the task, set or taken off (by an agent, named, or from the screen).
    case 'done-when-set': {
      const who = ev.person ? YOU : nameOf(ev.by);
      if (ev.changedCheck) return (who ? who + ' changed' : 'Changed') + ' done-when check ' + ev.changedCheck + (ev.was ? ', from: ' + own(ev.was) : '') + (ev.doneWhen ? '. Now: ' + own(ev.doneWhen) : '');
      // kosmos#10957: a new list that replaced different checks says what it replaced and how many reports went with them.
      const lost = ev.replaced ? '. It replaced: ' + own(ev.replaced) + (Number.isSafeInteger(ev.dropped) && ev.dropped > 0 ? ' (' + ev.dropped + (ev.dropped === 1 ? ' report' : ' reports') + ' on them dropped)' : '') : '';
      return (who ? who + ' set' : 'Set') + ' what done means' + (ev.doneWhen ? ': ' + own(ev.doneWhen) : '') + lost;
    }
    case 'done-when-cleared': {
      const who = ev.person ? YOU : nameOf(ev.by);
      // kosmos#10957 follow-up: a clear says the checks it took off and how many reports went with them, as a replacing set does.
      const lost = ev.replaced ? '. Its checks were: ' + own(ev.replaced) + (Number.isSafeInteger(ev.dropped) && ev.dropped > 0 ? ' (' + ev.dropped + (ev.dropped === 1 ? ' report' : ' reports') + ' on them dropped)' : '') : '';
      return (who ? who + ' took' : 'Took') + ' off what done means' + lost;
    }
    case 'edited': {   // kosmos#8664
      const who = ev.person ? YOU : nameOf(ev.by);
      // The first verb is capitalised when nobody is named ("Changed the title ..."), written out rather than dressed.
      const verb = (lower, upper) => (who ? lower : upper);
      const bits = [];
      if (typeof ev.title === 'string') bits.push(verb('changed', 'Changed') + ' the title from ' + own(ev.fromTitle == null ? '' : ev.fromTitle) + ' to ' + own(ev.title));
      if (ev.detailCleared === true) bits.push(bits.length ? 'cleared the detail' : verb('cleared', 'Cleared') + ' the detail');
      else if (typeof ev.detail === 'string') bits.push(bits.length ? 'changed the detail' : verb('changed', 'Changed') + ' the detail');
      const what = bits.length ? bits.join(' and ') : verb('changed', 'Changed') + ' the task';
      return who ? who + ' ' + what : what;
    }
    // #8464 item 2: an agent's report on one check. Its word, never a verification, so it reads "says".
    case 'check-reported': { const who = nameOf(ev.by) || 'An agent'; return who + ' says done-when check ' + (Number(ev.check) >= 1 ? Number(ev.check) : '?') + (ev.met === true ? ' is met' : ' is not met') + (ev.how ? ': ' + own(ev.how) : '')
      + (ev.met === false && Number.isSafeInteger(ev.movedTo) && ev.movedTo > 0 ? (/[.!?]$/.test(String(ev.how || '')) ? ' ' : '. ') + 'Moved to task ' + ev.movedTo : ''); }   // #8668
    // kosmos#10880 slice 2: a check reported again after its task closed, with what it was (none: its first report).
    case 'check-corrected': { const who = nameOf(ev.by) || 'An agent'; const n = Number(ev.check) >= 1 ? Number(ev.check) : '?';
      return (typeof ev.wasMet === 'boolean' ? who + ' corrected done-when check ' + n + (ev.met === true ? ' to met' : ' to not met') + (ev.wasMet ? ' (was met)' : ' (was not met)')
        : who + ' says done-when check ' + n + (ev.met === true ? ' is met' : ' is not met')) + ' after it closed' + (ev.how ? ': ' + own(ev.how) : ''); }
    /* kosmos#10592: a review recorded on its own (engine/tasks.js review): who, the outcome, what was reviewed and its version. */
    case 'reviewed': {
      const who = nameOf(ev.by) || 'An agent';
      const out = ev.outcome === 'approved' ? 'approved' : ev.outcome === 'changes' ? 'changes asked' : ev.outcome === 'finding' ? 'a finding' : '';
      const fp = typeof ev.fingerprint === 'string' && ev.fingerprint.indexOf(':') > 0 ? 'file ' + ev.fingerprint.slice(0, ev.fingerprint.indexOf(':') + 9) : '';
      const of = [ev.scope ? own(ev.scope) : '', ev.version ? own(ev.version) : '', fp].filter(Boolean);
      return who + ' reviewed it' + (out ? ': ' + out : '') + (of.length ? ' (' + of.join(', ') + ')' : '') + (ev.note ? ': ' + own(ev.note) : '');
    }
    // kosmos#7180: a hold that waits for something says what (ev.until: "task #12" or a time).
    case 'hold-set': return (ev.via === 'agent' ? 'Put on hold by an agent' : 'Put on hold')
      + (typeof ev.until === 'string' && ev.until ? ' until ' + own(/^task #\d+$/.test(ev.until) ? ev.until + ' is closed' : when(ev.until))
        : typeof ev.untilEvent === 'string' && ev.untilEvent ? ', waiting for ' + own(ev.untilEvent)   // kosmos#10951, never read as a time
          // kosmos#10958: and the date it is to be asked about again, when one was given
          + (typeof ev.untilEventAt === 'string' && ev.untilEventAt ? ' (to be asked about again on ' + own(when(ev.untilEventAt)) + ')' : '')
        : ev.untilCleared === true ? ', no longer waiting for anything' : '')
      // kosmos#7788: an agent's hold that waits on the person, or one that stopped waiting on them.
      + (ev.forPerson === true ? ', waiting on ' + (agent ? 'the person' : 'you') : ev.forPersonCleared === true ? ', no longer waiting on ' + (agent ? 'the person' : 'you') : '');
    // kosmos#10153: the person left the runs missed while Kosmos was not running for the next run.
    case 'missed-left': return ev.more === true ? 'More than ' + Number(ev.count) + ' missed runs left for the next run' : Number(ev.count) > 1 ? Number(ev.count) + ' missed runs left for the next run' : 'Missed run left for the next run';
    case 'hold-cleared': return ev.via === 'agent' ? 'Taken off hold by an agent' : ev.via === 'close' ? 'Taken off hold, as it was closed' : 'Taken off hold';
    // #3861: a task put under another task on its project, or taken out from under one.
    case 'parent-set': return ev.parent ? 'Put under task ' + ev.parent : 'Put under another task';
    case 'parent-cleared': return 'Taken out from under its task';
    // kosmos#4787: a recurring task's rule, and each run its owner reported (kosmos task ran).
    case 'repeat-set': return ev.words ? 'Set to repeat ' + ev.words : 'Set to repeat';
    case 'repeat-cleared': return 'No longer repeats';
    // kosmos#8669: what the task waits for (kosmos task wake), when it happened, and who was told.
    case 'wake-set': return ev.words ? 'Set to wake: ' + ev.words : 'Set to wake';
    case 'wake-cleared': return 'No longer waits for anything';
    case 'wake-met': return ev.words ? 'Woke: ' + ev.words : 'Woke';
    case 'wake-told': { const who = nameOf(ev.told) || 'its holder'; return ev.reached === false ? 'Woke; Kosmos could not reach ' + who : 'Woke; ' + who + ' was told'; }
    case 'run': { const who = ev.person ? YOU : nameOf(ev.by); const missed = Number(ev.missedBefore) >= 1 ? Number(ev.missedBefore) : 0; return (who ? who + ' ran it' : 'Ran') + (ev.late ? ', late' : '') + (missed ? ', after ' + (ev.missedMore === true ? 'more than ' + missed + ' missed runs' : missed === 1 ? '1 missed run' : missed + ' missed runs') : '') + (ev.unchanged ? (ev.inferred ? ', the same note again' : ', nothing new') : '')
      // kosmos#10979: the file the run named, with the time Kosmos read off it and whether that is since the run before.
      + (typeof ev.file === 'string' && ev.file && typeof ev.fileAt === 'string' ? ', named ' + own(ev.file) + ' (' + (typeof ev.fileInRun !== 'boolean' ? 'last changed ' + when(ev.fileAt) : (ev.fileInRun ? 'changed ' + when(ev.fileAt) + ', since ' : 'last changed ' + when(ev.fileAt) + ', not since ') + (ev.fileSince === 'set' ? 'it was set to repeat' : ev.fileSince === 'made' ? 'the task was made' : 'the run before')) + ')' : '')
      + (ev.note ? ': ' + own(ev.note) : ''); }   // kosmos#5643: said, or only a repeated note
    /* kosmos#4787 slice 3 (review 5): who reviews it, and a missed run with who was told. */
    case 'reviewer-set': return ev.person ? YOU + ' will be told if a run is missed' : (nameOf(ev.who) || 'An agent') + ' will be told if a run is missed';
    case 'reviewer-cleared': return 'Nobody is told now if a run is missed';
    case 'hold-stale': {   // #6209 part 3: an owner still working a held task in its room was asked about the hold
      const who = nameOf(ev.told) || 'its owner';
      /* kosmos#10958: an event with a date to ask again came due on its date (askAt); Kosmos cannot see the event itself. */
      if (typeof ev.askAt === 'string' && ev.askAt && typeof ev.metEvent === 'string' && ev.metEvent) {
        return 'Its date to ask again passed (' + own(when(ev.askAt)) + '), waiting for ' + own(ev.metEvent) + '; ' + (ev.reached === false ? 'Kosmos could not reach ' + who : who + ' was asked whether it can come off hold');
      }
      // kosmos#7180: told because what the hold waited for happened, not because of the room's posts.
      if (typeof ev.met === 'string' && ev.met) {
        return 'What its hold waited for happened (' + own(when(ev.met)) + '); ' + (ev.reached === false ? 'Kosmos could not reach ' + who : who + ' was told it can come off hold');
      }
      return ev.reached === false ? 'Still on hold while ' + who + ' worked in its project room; Kosmos could not reach ' + who
        : 'Still on hold while ' + who + ' worked in its project room; ' + who + ' was asked whether the hold still stands';
    }
    /* kosmos#8581: its holder was told a run is due (engine/repeatdue.js), with the Prompter off. */
    case 'due-told': { const who = nameOf(ev.told) || 'its holder'; return ev.reached === false ? 'A run was due; Kosmos could not reach ' + who : 'A run was due; ' + who + ' was told'; }
    // kosmos#9436 item 2 slice 2: the holder told that the task's due date had passed (engine/duepasttell.js).
    case 'due-passed-told': { const who = nameOf(ev.told) || 'its holder'; return (ev.dueDate ? 'Its due date, ' + ev.dueDate + ', passed' : 'Its due date passed') + (ev.reached === false ? '; Kosmos could not reach ' + who : '; ' + who + ' was told'); }
    // kosmos#11206: an agent told that this built work has not been opened by the person (engine/builtunseentell.js).
    case 'built-unseen-told': { const who = nameOf(ev.told) || 'its builder'; return 'Built two weeks ago or more, and no record of ' + (agent ? 'the person' : 'you') + ' opening it since; ' + (ev.reached === false ? 'Kosmos could not reach ' + who : who + ' was told'); }
    case 'missed': {
      const runs = ev.more === true ? 'More than ' + ev.count + ' runs missed' : Number(ev.count) > 1 ? ev.count + ' runs missed' : 'A run was missed';
      if (ev.person) return runs + (agent ? '; the person reviews it' : '; you review it');
      const who = nameOf(ev.told) || 'its reviewer';
      return runs + (ev.reached === false ? '; Kosmos could not reach ' + who : '; ' + who + ' was told');
    }
    case 'said': {
      const who = nameOf(ev.who);
      /* kosmos#11297: an agent reading the task is told the files the message carries, by name (the page draws them). */
      const names = Array.isArray(ev.attachments) ? ev.attachments.map((a) => (a && typeof a.name === 'string' ? a.name : '')).filter(Boolean) : [];
      if (agent) {
        const filesWords = names.length > 1 ? names.length + ' files: ' + names.join(', ') : 'a file: ' + names[0];
        // A message sent with no words carries the names as its text: said once, as the page and the phone show it.
        if (names.length && String(ev.text || '').trim() === names.join(', ')) return (who ? 'A message from ' + who : 'A message') + ' with ' + filesWords;
        return (who ? 'A message from ' + who + ': ' : 'A message: ') + quoted(ev.text || '') + (names.length ? ' (with ' + filesWords + ')' : '');
      }
      return (who ? who + ': ' : '') + (ev.text || '');
    }
    /* #5842: a message kept for an agent out of usage, sent once it could be, or dropped a day later (the page's words;
       worded for an agent, the person's own message is "the person's message", as "You" is "The person" above). */
    case 'kept-sent': case 'kept-dropped': {
      const to = nameOf(ev.to) || 'an agent';
      // #6359: a built notice is named as the notice (the page's words), never as a message the conversation showed.
      // kosmos#10956 review 1: test the name, not the field, so a non-string from never reads "from null".
      const subject = ev.built === true ? (nameOf(ev.from) ? 'the built notice from ' + nameOf(ev.from) : 'a built notice')
        : ev.person === true ? (agent ? 'the person\u2019s message' : 'your message') : nameOf(ev.from) ? 'the message from ' + nameOf(ev.from) : 'a message';
      const Subject = ev.built === true ? (nameOf(ev.from) ? 'The built notice from ' + nameOf(ev.from) : 'A built notice')
        : ev.person === true ? (agent ? 'The person\u2019s message' : 'Your message') : nameOf(ev.from) ? 'A message from ' + nameOf(ev.from) : 'A message';
      const behind = ev.behind === true;
      if (ev.kind === 'kept-dropped') return Subject + ' to ' + to + ' was never sent: '
        + 'Kosmos kept it ' + (behind ? 'behind earlier messages' : 'while ' + to + ' was out of usage') + ' and could not send it within a day';
      const kept = behind ? ', kept behind earlier messages, ' : ', kept while ' + to + ' was out of usage, ';
      const when = behind ? 'once the messages ahead of it had gone' : 'once ' + to + ' was back';
      return ev.state === 'unconfirmed'
        ? 'Kosmos tried to send ' + subject + ' to ' + to + ' ' + when + ', but could not confirm ' + to + ' got it'
        : Subject + ' to ' + to + kept + 'was sent ' + when; }
    case 'closed': return Number.isInteger(ev.replacedBy) ? 'Closed as replaced by task ' + ev.replacedBy
      : ev.notRun === true ? 'Closed without running'   // kosmos#8301
      : ev.noLongerNeeded === true ? 'Closed: delivered, and no longer needed'   // kosmos#11206
      : ev.via === 'parent' && Number.isInteger(ev.parent) ? 'Marked done with task ' + ev.parent : 'Marked done';   // #6923; kosmos#7514
    case 'not-run': return 'Marked as not run';   // kosmos#8301: closed earlier, marked later
    case 'replaced': return Number.isInteger(ev.replacedBy) ? 'Marked as replaced by task ' + ev.replacedBy : 'Marked as replaced';   // #6923: closed earlier, replaced later
    case 'undone': return ev.files === 1 ? 'One file’s changes undone' : 'File changes undone (' + (Number(ev.files) || 0) + ' files)';   // #5153 slice 4
    case 'reopened': { const who = ev.person ? YOU : nameOf(ev.by); return (who ? who + ' put it back' : 'Put back') + (ev.why ? ': ' + own(ev.why) : ''); }   // #6157
    /* #3951: who marked it built and what was left; and why the mark went. */
    case 'built': { const who = ev.person ? YOU : nameOf(ev.by); return (who ? who + ' marked it built' : 'Marked built') + (ev.note ? ': ' + own(ev.note) : ''); }
    // kosmos#10880: a file sent again after the task closed, recorded as delivered; the task stays closed.
    case 'files-delivered': { const who = nameOf(ev.by) || 'An agent'; const names = typeof ev.files === 'string' ? own(ev.files) : ''; return who + ' sent ' + (names || 'a file') + ' again after it closed' + (ev.note ? ': ' + own(ev.note) : ''); }
    case 'unbuilt': { if (ev.reason === 'new work') return 'No longer built: there is new work on it';
      if (ev.reason === 'it repeats') return (ev.person ? YOU + ' made it repeat' : 'Made to repeat') + ', so it is no longer built';   // #4787
      const who = ev.person ? YOU : nameOf(ev.by); return who ? who + ' took the built mark off' : 'Built mark taken off'; }
    /* kosmos#10704: the person accepted a built repeating task's build; its runs go on. Only the person can. */
    case 'build-accepted': return (ev.person ? YOU + ' accepted the build' : 'Build accepted') + '; it keeps repeating';
    default: return String(ev.kind);
  }
}

module.exports = { phrase };
