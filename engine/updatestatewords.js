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

/* The Windows update helper's outcome words (engine/win32apply.js), as a sentence each. An outcome this list does not
   know is printed as the helper wrote it, so a newer helper's word is never hidden. */
const OUTCOMES = {
  updated: 'finished the update',
  'rolled-back': 'did not finish the update and put the earlier build back',
  'not-started': 'did not start the update, so nothing was changed',
  stuck: 'stopped partway and could not put the earlier build back',
  held: 'was held back and changed nothing',
  'taken-over': 'was taken over by a later update',
  abandoned: 'gave up on the update',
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
    lines.push('This Kosmos runs from its source folder, so it updates from git, not from a release.');
  } else if (s.offer) {
    lines.push('Kosmos ' + s.offer + ' is out, and this board can install it.');
  } else if (s.manual && s.manual.version) {
    const m = s.manual;
    if (m.held) lines.push('Kosmos ' + m.version + ' is out, but this board does not install it: ' + reason(m.held) + '.');
    else if (m.command) lines.push('Kosmos ' + m.version + ' is out. Install it with: ' + m.command);
    else if (m.download) lines.push('Kosmos ' + m.version + ' is out, but this folder cannot update itself. Download it from: ' + m.download);
    else lines.push('Kosmos ' + m.version + ' is out.');
  } else if (s.installed !== true) {
    lines.push('Kosmos could not tell whether it is installed here, so it cannot say whether a newer version is out.');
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
  } else {
    lines.push('No failed or unfinished update is on record. A finished update leaves no record: the version running above is its proof.');
  }
  const j = s.journal && typeof s.journal === 'object' ? s.journal : null;
  if (j && j.state === 'unreadable') {
    lines.push('The update helper\'s journal is there but could not be read.');
  } else if (j && j.state === 'unfinished') {
    lines.push('The update helper\'s journal is unfinished, at its ' + (j.phase || 'unknown') + ' step.');
  } else if (j && j.outcome) {
    let l = 'The update helper\'s last ' + (j.rollback ? 'rollback ' : 'run ') + (OUTCOMES[j.outcome] || 'ended "' + j.outcome + '"');
    l += j.because ? ': ' + reason(j.because) + '.' : '.';
    lines.push(l);
  }
  return lines;
}

module.exports = { renderLines, OUTCOMES };
