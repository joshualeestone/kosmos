# kosmos#11125: one maybe set for write failures, on both CLIs

Card: #11125. Built on isitrunning-11123 (#11133), which touches the same lines; rebased onto main after #11133 merged (2026-12-15).

## Decision (also on the card)
- A write is a maybe (it may have happened, do not send it again) after curl 8, 18, 28, 52, 55, 56 and 92: each can come
  after the request reached the board. 6, 7, 35 and Kosmos's own refusals before sending (96, 97, 98, 130) sent nothing.
- install/kosmos reads that set in one place, `_write_maybe_rc`. `fail_write` says why and exits 3 for a maybe and 1 for
  nothing sent. The write verbs that ended `say_unreached ... write; exit 1` now end in `fail_write`, so a Mac write never
  exits 1 for a maybe (the Windows rule). The verbs with their own lists (msg and post ask once more, notice, reply, the
  agent/model/project verbs, task ran's retries) carry the same set; a source-guard test holds them to it.
- The health probe keeps its own list: it is a read, and curl 8 there means the answer is not our board.
- Windows: ENETDOWN and EACCES join the codes that never connected (nothing sent, exit 1). ETIMEDOUT stays a maybe. A
  write that times out through ctx.unreachable exits 3, as a cut write does.
- The many-task `task close`: a close that may have happened (cut or timed out) exits 3 on both computers.
  The Mac keeps its wider reading (every failure except the nothing-sent codes may have closed it), as Windows'
  mayHaveClosed does; narrowing it to the seven would have sent 16 or 61 back to "is it running?" (review 1).
- The feedback writes (write, note, daynote) through `_fb_ask`: a maybe returns 10, which each caller turns into exit 3.

## Rejected
- Widening only say_unreached's list (tried on isitrunning-11123 and reverted: the other verbs keep their own lists).
- 55 as "not sent": a send can fail on its last bytes after the board has read the whole body.

## Not done here
- Rewording "did not answer in time" for 8, 55 and 92, and the many-task close sentence, on both CLIs: left so this change
  stays about exit codes and the set. Weakest premise: that wording is loose for a send failure.

- Curl 16, 23 and 61 on a single write stay exit 1 on the Mac (Windows and the many-task close read every failure
  but the nothing-sent list as a maybe). Rare, and widening _write_maybe_rc changes every case list the guard holds;
  a follow-up card takes it. Weakest premise: 23 (a local write error) comes after the board answered.

## Tests
- cli.maybecodes-11125.test.js: the set, fail_write's two exits, and the source guard over every case list.
- tools.windows-kosmos-cli-maybecodes-11125.test.js: timeout write exit 3 (read CONTROL 1), ENETDOWN and EACCES exit 1,
  ETIMEDOUT still a maybe.
- tools.windows-kosmos-cli-busy-4466.test.js: the timed-out report now pins exit 3.
- Reads keep their old words for 8, 55 and 92 ("is it running?"): 8 is an answer that is not HTTP, so a read
  cannot claim Kosmos is running (review 2). The room read list and the two health probes keep their old lists and
  are marked; the source guard counts the marked lines, so a marker copied onto a write line is seen.
- Three writes whose say_unreached call had no write argument (connections found, connect, agent check) now use the
  maybe set too; connect says "It may have connected; check with: kosmos connections" on both CLIs (review 3).
- A write cut with 8, 55 or 92 says "Kosmos did not finish answering": neither "running" nor "in time" fits them.
- Windows file-notices (not the hook) is marked a read: a timeout exits 1, as on the Mac. Taking notices does hand
  them over, but a rerun is safe and the Mac has always called it a read; weakest premise: a notice handed over by
  a cut take is not shown again.
