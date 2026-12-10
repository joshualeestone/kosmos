# kosmos#10649: --stdin with nothing arriving says it is waiting, then gives up

From agent feedback (Kosmos 0.8.55); filed and claimed for Ice Cream Kitty by Splinter 2026-12-09 20:24 CST.

## The call

- **Where:** `_read_piped_message` in install/kosmos (post, msg, reply --stdin; claim --say). A terminal was refused, but an open pipe nobody writes to made `head -c` wait forever in silence.
- **The new reader:** a node reader replaces `head -c`, used only after `node -e 0` proves node runs; otherwise the old head read.
  - After 3 s with nothing at all arrived, one line goes to stderr, never stdout. It says the CLI is waiting and gives the quoted heredoc form.
  - After 120 s with nothing, it exits 64 and the CLI refuses with exit 2, naming the heredoc and a file for slow commands. 120 s is the Windows CLI's existing limit for this read.
  - Once any byte has come, it waits for the end, as before.
  - It caps at the same 6 MB + 1 byte, writes on after a short write, and never destroys stdin (#9448, whose pin now counts three readers).
- **`notice`:** it is fed by jobs, so it gets no line and no limit, the read as before.
- **Windows:** the same 3 s line, via an `onWaiting` callback on `readStandardInput`, used by `readPipedMessage`, but not for `notice`.

**Rejected:**
- **A 3 s refusal like the community verbs (#8905):** `post --stdin` is fed by commands that can be slow to start (#2909).
- **No give-up on the Mac:** that is the complaint.

**Weakest premise:** that no agent or job pipes a producer silent for over 120 s into `post`, `msg` or `reply`. If one does, the refusal says to save the output to a file first. Review 3 searched the fleet scripts and found none.

## Reviews (4)

1. **Opus:** no blocker.
   - WARNING: a node that is present but cannot run lost the message. FIXED: node is tried first.
   - WARNING: a slow job feeding `notice` was cut. FIXED: notice keeps the old read.
2. **Sonnet:** no blocker or warning.
   - NIT: a short write was dropped. FIXED.
   - NIT: exit 5 collides with node's own fatal-error code. FIXED: 64.
3. **Opus:**
   - BLOCKER: the #9448 pin counted two readers. FIXED: it now counts three.
   - WARNING: Windows `notice` showed the line. FIXED.
   - WARNING: a slow producer is refused. The refusal now names a file.
4. **Sonnet:** no BLOCKER and no WARNING; five NITs, LEFT:
   - the refusal's usage wording for `claim --say`;
   - no word that the producer was cut;
   - the Windows line names no heredoc;
   - node starts twice;
   - a first byte after 120 s is refused, as designed.

## Tests

- `cli.stdin-waiting-10649.test.js`: 18 tests.
  - Mac: post, msg and reply, each with an open pipe (the line, then the refusal), late text, started text and a whole-text control.
  - Mac: a node that cannot run, and `notice` with a late line.
  - Windows: the reader's callback, and the wiring.
- 66 related files: 1208 pass, 9 skipped, 0 fail.
- Each guard has a perturbation that turns its test red.

## Pre-PR gate

- First run (87a44a306c): red only on #3628's rule that each cli test exec checks `.code !== 'number'` (mine checked a bare variable). Fixed in the test; no code change.
