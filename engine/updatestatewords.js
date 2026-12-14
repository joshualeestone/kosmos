'use strict';

/*
 * kosmos#11104: the words for `kosmos update --status`, in a module that requires nothing, so both CLIs print the same
 * sentences from the board's answer (GET /api/update/state, engine/updatestate.js build()).
 *
 * Two rules the sentences keep, because each is the wrong conclusion an agent would otherwise draw:
 *   - It never says nothing newer is out unless the board's last look reached the release list and read it, and it
 *     says when that look was. No offer after a failed look is "cannot say", not "up to date".
 *   - It never says the last update succeeded. A finished update leaves no record (the board comes back on the new
 *     version, and that version is the proof), so an empty record is "no failed or unfinished update on record".
 *     Only the Windows update helper's journal records a success, and its line says so in the helper's own word.
 */

/* The Windows update helper's outcome words (engine/win32apply.js writes these as the journal's `outcome`), as a
   sentence each, for an update and for a rollback. An outcome these lists do not know is printed as the helper wrote
   it, so a newer helper's word is never hidden. */
const OUTCOMES = {
  updated: 'finished the update',
  'rolled-back': 'did not finish the update and put the earlier build back',
  'not-started': 'did not start the update, so nothing was changed',
  stuck: 'stopped partway and could not put the earlier build back',
  abandoned: 'gave up on the update',
};
const ROLLBACK_OUTCOMES = {
  updated: 'finished',
  'rolled-back': 'did not finish, and put back the build it was rolling back from',
  'not-started': 'did not start, so nothing was changed',
  stuck: 'stopped partway and could not put either build back',
  abandoned: 'was given up',
};

/** "at <time>" for an ISO stamp, or "" for none. */
const when = (iso) => (typeof iso === 'string' && iso ? ' at ' + iso : '');
/** A reason with its closing full stop trimmed, so it can end our own sentence. */
const reason = (s) => String(s).replace(/[.\s]+$/, '');

/** The lines to print for one answer. Pure: the same answer always gives the same lines. */
function renderLines(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) {
    return ['Kosmos gave no update state that could be read, so it cannot say which version runs or what is on offer.'];
  }
  const lines = [];
  lines.push(s.running
    ? 'Kosmos ' + s.running + ' is running' + (s.channel ? ', on the ' + s.channel + ' channel' : '') + '.'
    : 'Kosmos could not say which version is running.');
  if (s.installed === false) {
    lines.push('This Kosmos is not an install that updates itself (a copy run from its source folder updates from git), so it offers no update here.');
  }
  if (s.offer) {
    lines.push('Kosmos ' + s.offer + ' is out, and this board can install it.');
  } else if (s.manual && s.manual.version) {
    const m = s.manual;
    if (m.held) lines.push('Kosmos ' + m.version + ' is out, but this board does not install it: ' + reason(m.held) + '.');
    else if (m.command) lines.push('Kosmos ' + m.version + ' is out. Install it with: ' + m.command);
    else if (m.download) lines.push('Kosmos ' + m.version + ' is out, but this folder cannot update itself. Download it from: ' + m.download);
    else lines.push('Kosmos ' + m.version + ' is out.');
  } else if (s.latest) {
    lines.push('Kosmos ' + s.latest + ' is out' + (s.installed === false ? '.' : ', but this board offers no way to install it from here.'));
  } else {
    const look = s.look && typeof s.look === 'object' ? s.look : null;
    if (!look || look.looked !== true) {
      lines.push('Kosmos has not looked for a newer version since this board started, so it cannot say whether one is out.');
    } else if (look.reached !== true || look.readable !== true) {
      lines.push('Kosmos could not read the list of releases when it last looked' + when(look.at) + ', so it cannot say whether a newer version is out.');
    } else {
      lines.push('Nothing newer is out (Kosmos last looked' + when(look.at) + ').');
    }
  }
  if (s.platform === 'win32') {
    lines.push(s.rollback
      ? 'The Roll back button would return to Kosmos ' + s.rollback + ', the build kept from before the last update.'
      : 'No earlier build is kept, so there is nothing to roll back to.');
  }
  if (s.rolledBackHere === true) lines.push('This version is where a rollback landed.');
  const a = s.attempt && typeof s.attempt === 'object' ? s.attempt : null;
  if (a && !a.endedAt) {
    lines.push('An update started' + when(a.startedAt) + ' is under way.');
  } else if (a) {
    let l = 'The last update' + (a.startedAt ? ', started' + when(a.startedAt) + ',' : '') + ' did not bring the board back on a new version';
    l += a.because ? ': ' + reason(a.because) + '.' : '.';
    if (a.refused) l += ' The installer refused before removing anything (' + a.refused + ').';
    lines.push(l);
  }
  const j = s.journal && typeof s.journal === 'object' ? s.journal : null;
  // During a Windows swap the new board holds no attempt yet while the helper's journal is unfinished, and a journal
  // can record a run that did not finish. the no-record line is then not said: the journal line speaks.
  const journalSpeaks = !!j && (j.state === 'unreadable' || j.state === 'unfinished' || (!!j.outcome && j.outcome !== 'updated'));
  if (!a && !journalSpeaks) {
    lines.push('This board holds no record of a failed or unfinished update. A finished update leaves no record: the version running above is its proof.');
  }
  if (j && j.state === 'unreadable') {
    lines.push('The update helper\'s journal is there but could not be read.');
  } else if (j && j.state === 'unfinished') {
    lines.push('The update helper\'s journal is unfinished, at its ' + (j.phase || 'unknown') + ' step' + (j.at ? ' (last written' + when(j.at) + ')' : '') + '.');
  } else if (j && j.outcome) {
    const words = (j.rollback ? ROLLBACK_OUTCOMES : OUTCOMES)[j.outcome];
    // The version it was for and when, so a journal kept from an older update cannot read as this one.
    let l = 'The update helper\'s last ' + (j.rollback ? 'rollback' : 'run') + (j.to ? ' to Kosmos ' + j.to : '') + when(j.at) + ' ' + (words || 'ended "' + j.outcome + '"');
    l += j.because ? ': ' + reason(j.because) + '.' : '.';
    lines.push(l);
  } else if (j && j.state === 'finished') {
    lines.push('The update helper\'s last ' + (j.rollback ? 'rollback' : 'run') + (j.to ? ' to Kosmos ' + j.to : '') + when(j.at) + ' finished, and its journal does not say how.');
  }
  return lines;
}

module.exports = { renderLines, OUTCOMES, ROLLBACK_OUTCOMES };
