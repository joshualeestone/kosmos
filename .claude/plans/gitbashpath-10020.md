# gitbashpath-10020: the start-time guard also covers the bash a settings env names for hooks (Windows)

**Posture:** production

## Finished looks like
1. On Windows, when any settings tier, the machine's environment or the person's environment gives `CLAUDE_CODE_GIT_BASH_PATH` (in any spelling), the start-time guard takes that bash into account.
2. What the guard cannot cover whole is reported (the guard says it is not whole), never named in part.
3. A value Claude Code would not use (relative, not a bash/sh) changes nothing. Mac and Linux unchanged.

## Shape
- `engine/startcommands.js`: the setting's values are gathered from every source above and each is judged; a read that fails is reported (fail closed).
- `engine/startcommands.gitbashpath-10020.test.js`: one test per rule, each failing on the mutation it names.

## Stated limits
Split from #8451 (its review rounds 7 and 8). The bash Claude Code finds by itself, with no setting, is #10023.
