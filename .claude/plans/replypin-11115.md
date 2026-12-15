# kosmos#11115 slice 2: `kosmos reply --pin`

Slice 1 (PR #11128, branch dmpin-11115) lets the person or the agent pin a direct message as the conversation's
current decision from the page and the server routes. This slice lets an agent pin its reply as it sends it, from the
command line, on the Mac and on Windows. Slice 1 (#11128) merged on 2026-12-14; this branch is rebased onto main.

## What
- `kosmos reply --pin "the decision"` (install/kosmos) and the same on Windows (tools/windows/kosmos-cli.js).
  `--pin` takes no word (a conversation has one current decision; a room's `--pin` takes a kind). Taken out before
  `--`, as `--option` and `--file` are; past `--` it is words. Given twice, or as `--pin=<word>`, it is refused before
  the network (exit 2).
- The command sends `pin: true` in the /api/reply body. The board keeps the reply as before, then pins it with
  chatpins.setPin (by the agent, masked for the setup guide as its thread is) and answers `pinned` LAST:
  `{ ok: true }`, `{ ok: true, replaced: true }`, or `{ ok: false, because }`. A pin that fails never undoes the reply.
  A `pin` that is not true or false is refused before the reply is kept.
- The command says, after its usual line: pinned, pinned in place of the earlier decision, or not pinned and why. An
  older board answers no `pinned` key, and the command says it was not pinned because Kosmos is older.
- A reply with `--pin` is not kept to send later when another Kosmos is open (it would go without its pin), as a reply
  with `--file` is not.

## Decided
- Recorded as pinned by the agent (by = its session name), as slice 1's agent pins are.
- Exit 0 when the reply went but the pin did not, with the reason said: the reply is the message, the pin is extra
  (the same as `kosmos post --pin`).

## Tests
- server.reply-pin-11115.test.js: the real route; the pin as the page reads it; replaced; CONTROL without pin; a bad
  pin refused before keeping; a pin that cannot be written leaves the reply kept.
- cli.reply-pin-11115.test.js and tools.windows-kosmos-cli-reply-pin-11115.test.js: the body, each answer's line, the
  refusals, with --option, another Kosmos open, CONTROL without --pin.
