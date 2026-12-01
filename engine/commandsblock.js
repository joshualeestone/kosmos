'use strict';

/**
 * kosmos#9551 (agent feedback, 11-30): agents asked, more than once, for commands that already ship (`kosmos heavy`,
 * `kosmos community following`), because nothing they read names them; an agent learned of a command only by reading
 * the whole `kosmos` help. This block names a command where the need it answers comes up, one line per need.
 *
 * HOW A RUNNING AGENT HEARS OF A NEW LINE. The board writes this block into every agent's instructions at each start
 * (server.js, beside the connections block), and a changed block is owed a re-read (engine/instructionreread.js,
 * section 'commands'), which tells a running agent once to read the section again. So a line added here in an update
 * reaches every running agent once, and a stopped one at its next start.
 *
 * ⚠️ EVERY AGENT PAYS FOR EVERY LINE. Only needs agents actually hit, one line each, and never a list of every
 * command (the card rejected that). When a new command answers something agents would otherwise rediscover or ask
 * for, add its line here in the same change. Constant words, no machine state, no argument: the same for every agent,
 * as engine/connectionsguide.js blockBody is.
 */

const projects = require('./projects');
const instructions = require('./instructions');

const START = projects.COMMANDS_START;
const END = projects.COMMANDS_END;

/* Why this module writes an agent's file, for the stale marker (#323). */
const WROTE_WHY = 'Kosmos named the commands for things that come up';

function blockBody() {
  return [
    '## Kosmos commands for things that come up',
    '',
    'When one of these comes up, the command answers it; use it rather than',
    'working the answer out another way.',
    '',
    '- Another agent may be running a long job (a test run, a build) on this',
    '  computer: `kosmos heavy` shows who is. Before a long job of your own,',
    '  `kosmos heavy take "<what it is>"` says when it is your turn.',
    '- Who you follow in the Kosmos+ community: `kosmos community following`.',
    '- What changed in a Kosmos update: `kosmos whats-new`.',
  ].join('\n');
}

/**
 * Put the block in one agent's instructions. The same shape and guards as connections.tellAgent: an ambiguous file
 * is refused rather than spliced into, an unreadable one is reported, and nothing is ever created.
 */
function tellAgent(sessionName, roster) {
  try {
    if (!projects.heldExactly(sessionName, roster)) {
      return {
        state: projects.TOLD.COULD_NOT,
        because: !Array.isArray(roster)
          ? 'we could not check which agents are running'
          : 'we could not find an agent with exactly this name on this computer',
      };
    }
    const current = instructions.read(sessionName);
    if (!current.exists && !current.editable) {
      return { state: projects.TOLD.COULD_NOT, because: current.because || 'it keeps its instructions somewhere we cannot safely change' };
    }
    if (!current.exists) {
      return { state: projects.TOLD.COULD_NOT, because: 'it has no instructions file yet, and we will not create one' };
    }
    const found = projects.findBlock(current.text || '', START, END);
    if (found && found.ambiguous) {
      return {
        state: projects.TOLD.COULD_NOT,
        because: `its instructions contain ${found.pairs} Kosmos commands blocks, so we cannot tell which is ours and did not change anything`,
      };
    }
    const next = projects.spliceBlock(current.text || '', blockBody(), START, END);
    if (next === current.text) return { state: projects.TOLD.TOLD, because: null, changed: false };
    instructions.write(sessionName, next, current.version, undefined, { who: 'kosmos', because: WROTE_WHY });
    return { state: projects.TOLD.TOLD, because: null, changed: true };   // the running agent is owed a re-read
  } catch (err) {
    const raw = (err && err.message) || '';
    return {
      state: projects.TOLD.COULD_NOT,
      because: /larger than an instruction file should be/.test(raw)
        ? 'its instructions are already at the size limit'
        : (raw || 'we could not write to its instructions'),
    };
  }
}

/** Every agent the board can name as ours. */
function syncEveryone(roster) {
  if (!Array.isArray(roster)) {
    return [{ agent: null, state: projects.TOLD.COULD_NOT, because: 'we could not check which agents are running' }];
  }
  const told = [];
  for (const a of roster) {
    if (!a || !a.sessionName || a.isNamedOurs !== true) continue;
    told.push({ agent: a.sessionName, ...tellAgent(a.sessionName, roster) });
  }
  return told;
}

module.exports = { START, END, blockBody, tellAgent, syncEveryone };
