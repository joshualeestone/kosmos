# autobash-10023: the start-time guard also covers the bash Claude Code finds by itself (Windows)

**Posture:** production

## Finished looks like
1. On Windows, with no `CLAUDE_CODE_GIT_BASH_PATH` set in any tier Claude Code would use, the bash Claude Code would find by itself (in its own order) is judged by the same rule #10020 applies to a configured one.
2. A Git in the machine-wide Program Files folders says nothing; anything the guard cannot cover whole is reported (fail closed).
3. Mac and Linux unchanged.

## Shape
- `engine/startcommands.js`: the found bash goes through #10020's judgment; this agent's own settings tiers decide whether a set value is used instead.
- Tests: one per rule, each failing on the mutation it names.

## Stated limits
Stacked on #10020 (split from its review round 3); opens after #10020 merges.
