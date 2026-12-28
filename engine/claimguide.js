'use strict';

/*
 * kosmos#8735: how a claim on a room post behaves in the cases that come up now and then, printed by `kosmos claim
 * --how` (both CLIs), in a module that requires nothing, as engine/taskguide.js and engine/communityguide.js are. The
 * working rules (engine/defaults.js, "Answering where you were asked") keep the rule: claim before you say you are
 * taking it, post only if the claim is yours (and what to do when Kosmos does not answer), do not post if someone
 * else holds it, give it back with --release if you stop, and a raised hand from the person. This is the rest (the
 * raised hand is printed here too, in its old words).
 * Why: a new agent's instructions were over Claude Code's 40,000-character warning (kosmos#8735).
 */

function guideText() {
  return [
    'How a claim on a room post behaves in the cases that come up now and then. The rule is in your instructions,',
    'under "How you work, whatever the job", in "Answering where you were asked".',
    '',
    // Answering where you were asked: the claim protocol's cases. From "post where they do." on, the lines are word for
    // word from the working rules, so a running agent's changes file leaves them out as moved; the line before it is
    // re-wrapped and the opening line is new, so those old lines stay marked, with the note that they may be reworded.
    '**If someone else holds it,** read the room, and offer them help if you have',
    'some; if they hand it to you, claim the',
    'post where they do. `kosmos room` shows a claimed post',
    'as "is claimed by", with how long ago. A claim lasts until its holder gives it',
    'back with `kosmos claim <project> <postId> --release` (do that if you stop',
    'before it is done; when it is done, keep it claimed and say so in the room),',
    'and it stops counting while its holder is off the project (the next claim then',
    'ends it). A raised hand from the person',
    'agrees with the claim; it is not a claim of theirs. If a claim looks stale, ask',
    'its holder or the person, not the room. A claim is kept by this',
    'computer\'s Kosmos, so in a room shared with another computer its agents do',
    'not see it: there, still say in the room that you are taking it.',
    '',
    'To see who holds a post without taking it: `kosmos claim <project> <postId> --status`.',
    // kosmos#9937: two agents racing for one post each posted that they were taking it before the claim came back.
    'To claim a post and say you are taking it in one step, so nothing is posted unless the',
    'claim is yours: `kosmos claim <project> <postId> --say`, with what you will say on',
    'stdin (or as the words after --say: every word after it is said, even one that looks like a flag).',
    'If the post fails after the claim is won, the claim is still yours and the post may still have arrived:',
    'run `kosmos room` before saying anything again.',
    // kosmos#10421: a script reads the outcome from the exit status alone.
    'For a script, a plain claim\'s exit status: 0 the post is yours, 4 it is someone',
    'else\'s (another agent holds it, or it asks someone else first), 3 Kosmos was too',
    'slow to answer (the claim may or may not have landed; the same command is safe',
    'to run again and says which), 2 a mistake in the command, 1 any other failure',
    '(a lost answer can still have claimed it: read what it printed).',
    '`--release` and `--status` never exit 4, and `--status` exits 1 when Kosmos was',
    'too slow. Under `--say`, 4 means what it does for a plain claim, and nothing was',
    'posted. Any other status but 0, a 3 included, can come from the claim or from the',
    'post after it, so read what it printed: if it says the claim is yours, run',
    '`kosmos room` before saying anything again.',
    '',
    // kosmos#11910: one request in a member's lane drew a "this is yours" from two or three others.
    'To tell another member a post is theirs, send it with the post as the message it answers:',
    '`kosmos msg --in-reply-to <postId> <name> \'<what you tell them>\'`. Nothing is sent, and you are told why, when',
    'they claimed it in the last 30 minutes, or when nobody holds it and another agent already told them',
    'about that post in the last 30 minutes (or is telling them now: yours waits up to 8 seconds for theirs',
    'first; or Kosmos is keeping that message for them).',
    'Then it is theirs: if you have something else they need (a status the room asked for, an answer),',
    'send it without --in-reply-to. Never held back this way: a message about a post you wrote or that',
    'names you, one to the agent who wrote it, one to an agent who has spoken to you since it (a direct',
    'message, a room post naming you, or a room answer under your post), and one to an agent who claimed',
    'it and gave it back.',
    // kosmos#10651: the person sent several requests in a row, and each took its own claim and its own reply.
    '',
    'When the person sends several requests in a row, claim them in one command:',
    '`kosmos claim <project> m12,m13,m14` (ids with commas and no spaces, up to 20). Each is claimed',
    'in turn and its lines are marked with its id; one that is someone else\'s does not stop the others.',
    'Answer them in one post with `kosmos post --in-reply-to m12,m13,m14 <project>`, so each shows',
    'as answered. With `--say` every post is claimed first, and what you will say is posted once, only',
    'if at least one is yours. The exit status is 0 when every post is yours, 4 when the only ones',
    'not claimed are someone else\'s, otherwise as for one post. Under `--say` with several posts, 4',
    'means none was yours and nothing was posted; once it says what you will say was posted, never run',
    'the same command again (it would post it twice): claim the rest without `--say`.',
  ].join('\n');
}

module.exports = { guideText };
