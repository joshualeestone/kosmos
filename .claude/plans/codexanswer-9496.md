# kosmos#9496, the next slice: read a Codex agent's answer from its own session file

Branch codexanswer-9496, on top of cannottell-9496 (pull request #10061).

## What finished looks like

`kosmos agent check` says "answered" or "no answer" for a Codex agent on a Mac or Linux, where it said "cannot tell",
and never says "answered" for an agent that is hung, signed out or otherwise broken.

## The calls

- **Answered** = the check's message is in the agent's session file as a message it was given, then in one turn its
  model came back (words, or a count of output whose running total moved) and that turn ended with no error.
- **The file only adds.** What the message's own record says is never overruled, and an answer once read is kept.
- **A wordless clean end counts** when a new count of model output is there. The check tells the agent there is
  nothing to reply. Rejected: requiring words (a silent, obedient agent would read "no answer").
- **Only a NEW count.** 9 of 106 real count rows repeat the one before with no reply behind them.
- **Kept on purpose:** a new turn over an open one, in a file showing no turn end this reader knows, reads "cannot
  tell". Rejected: dropping the rule, which would read every healthy agent as "no answer" on a Codex that names its
  turn ends otherwise.
- **Rejected:** "cannot tell" for a message not found in a partly read session. A long-lived agent's session is
  always partly read, and that would hide every agent the message never reached.

## Weakest premise

That a failed turn always carries `error` on its end. Measured only for a first model call failing in a new session
(4 real cases, Codex 0.149). What a turn writes when a later call fails after a good one is not known.

## What would change this

A real session file where a failed turn ends with no `error` and has words or a new count in it.

## Measured on real agents (12-05, a throwaway board, served 0.8.48 with this branch's six files laid over it)

Five real Codex agents (Codex 0.169.0), the check asked by one of them. Stock 0.8.48: 0 of 5, "cannot tell", exit 1.
This branch, healthy: 5 of 5 answered in 1 s, exit 0. This branch with the provider cut at the network: 0 of 5,
each "has the message and has not finished its turn", exit 1, matching their windows. Details on the card.

Still not seen: the end row of a turn whose later model call fails after a good one (a cut-off Codex kept retrying
and wrote no end in 7.5 minutes), a signed-out agent, a usage limit.

## Review record (one blind reviewer at a time, each reading the whole change fresh)

#### Iteration 1
0 blocker, 3 major, 5 minor, 4 nit. Fixed: the file only upgrades the record; an answer is kept; five files searched.

#### Iteration 2
0 blocker, 1 major, 4 minor, 4 nit. The major: a failed turn's end carries `error`, which was not read. Fixed, with the real shape as a fixture.

#### Iteration 3
0 blocker, 0 major, 2 minor, 3 nit. A turn that died is a hung agent, not a blind reader; a failed end says so.

#### Iteration 4
0 blocker, 0 major, 3 minor, 5 nit. A wordless end says so; an unreadable session claims nothing; unpinned resets pinned.

#### Iteration 5
0 blocker, 0 major, 2 minor, 5 nit. An interrupted turn says so; an unopenable head counts as unreadable.

#### Iteration 6
0 blocker, 0 major, 2 minor, 1 nit. A silent, obedient agent is an answer (count of model output); only an unopenable head counts.

#### Iteration 7
0 blocker, 1 major, 2 minor, 2 nit. The major: a repeated count read as a reply. Fixed: only a count whose total moved. Sessions not written since the check began are passed over.

#### Iteration 8
0 blocker, 0 major, 1 minor, 4 nit. Verdict: sound to ship; no path found by which a broken agent reads as answered. The minor (an old unopenable file hid missing answers) and the nits are fixed in 0d3e231107, with mutation controls; no further round, the cap is eight.
