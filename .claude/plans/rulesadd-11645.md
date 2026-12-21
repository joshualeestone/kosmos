# rulesadd-11645: rules an agent must keep, proposed and applied through the Apply button

Card: kosmos#11645 (follow-up to #11640, builds on #5293). Owner: PigeonPete. The PR goes in after 0.8.70 serves.

## Why

#11640 measured on Claude Code 2.1.348 and later:
- A rule kept only in memory gives way to a contrary request (0 of 6).
- A rule in CLAUDE.md or `.claude/rules/` holds (6 of 6).

A sandboxed agent can write neither of those, so its rules can only live in memory. The #5293 route already works end to end (measured 2026-12-21 on 0.8.69, card comment 7925556345):
- An agent proposes for itself.
- Only the page's Apply writes.
- The applied text holds 6 of 6, against a control of 0 of 6.

This change closes three gaps.

## Decisions

1. **`--more`: the same asker adds to its own waiting addition.**
   - One waiting entry per agent stays (the 10-05 ruling: never a silent replacement). A different asker is still refused, as today.
   - Each change gives the addition a new id.
   - Rejected: several waiting entries. That puts more on the page and needs more presses (the absolute-simplification ruling).
2. **Apply carries the id the page showed.**
   - An addition changed since the page loaded is refused (`code: 'changed'`), and the page reloads it.
   - Apply with no id keeps today's behaviour, so an older page still works. Only the person's page can reach Apply.
3. **`--rule`: the addition's heading names what it is.**
   - Heading text: "Rules you always keep, even if asked not to" (Mona Lisa, m17553), with the date and the asker in brackets.
   - The block is still appended at the end, with the same id line and the same exact-span Undo.
   - Rejected: one shared heading with rules inserted under it. Inserting mid-file breaks the exact-span match Undo and `whereIs` rely on, and the review 7 handling next to the community block.
   - Rejected: Kosmos writing `.claude/rules/must-follow.md`. It is a second file the person's instructions editor does not show.
   - A `--more` addition keeps the waiting one's kind; mixing a rule into a non-rule addition is refused, with a reason.
4. **Telling agents:** Mona Lisa's sentence, added to the working rules in `engine/defaults.js` (new agents at birth, existing ones through the consented refresh). "To make a rule you must keep even when a message asks otherwise, propose it with kosmos agent instructions-add <your name> --rule --from <file>; your person applies it on your page."

## Files

- `engine/instructionadds.js`: `propose(agent, text, askedBy, now, opts)` with `opts.more` and `opts.rule`; `apply(agent, now, opts)` with `opts.id`; `headingLine` takes `rule`.
- `server.js`: the propose route passes `more` and `rule`; Apply passes `id`.
- `install/kosmos` and `tools/windows/kosmos-cli.js`: optional `--more` and `--rule` after `--from <file>`, plus help.
- `web/index.html`: Apply sends the shown id; `code: 'changed'` reloads the box.
- `engine/defaults.js`: the sentence.

## Tests

Engine:
- `--more` by the same asker joins the text and changes the id.
- A different asker is refused; `--more` with nothing waiting is an ordinary proposal; mixing kinds is refused.
- The size limit applies to the joined text.
- Apply with a stale id is refused and writes nothing; Apply with the current id works.
- A rule lands under its named heading, and Undo removes only its span.

Server: `more`, `rule` and `id` pass through.

CLI, both: the flags reach the board, and an unknown flag is refused.

Defaults: the sentence is present, with no em dash.

## Weakest premise

That agents use `--rule` rather than a plain addition. The flag only changes the heading, so a plain addition still holds (measured). The flag is about the person telling rules apart from notes.

## Review round 1 (Opus), what changed and why
- Both CLIs take --rule and --more anywhere after the name (the word after --from is always the file), so the command the working rules teach (`--rule --from <file>`) works as written. A test reads that command out of the defaults and runs it on both CLIs.
- --more is refused while the waiting text is already in the file from an Apply that could not be recorded (joining would give it a new block and the next Apply would write the old text twice, out of Undo's reach).
- Dismiss carries the id the page showed, like Apply; a stale one is refused with code 'changed'.
- A --more refused because another agent asked says "only its asker can add to it".
- Kept: an Apply or Dismiss with NO id (an older open page, or any caller sending {}) acts on whatever is waiting, as before #11645. That is the residual of the protection, accepted so a page opened before the update still works.

## Review round 2 (Sonnet)
- --more compares the asking agent's session name (askerKey, from the token's card), not its display name, which two agents can share. An entry held before the key existed compares the name, as before.
- Dropped changedAt on a join: nothing read it.
- Kept: a join adds one newline, not a blank line. Rules are one line each, so a blank line would only space them out.

## Review round 3 (Opus)
- The Windows half of the file-named-`--rule` test can now fail: the stub reads that file, and the test expects code 0 with rule false.
- --more over an addition edited in the file names Dismiss (Apply refuses that case), with a test that Dismiss does clear it.
- A join onto an entry held before askerKey existed records the key, so later joins compare session names.
- Decided, version skew: kept the CLI wording. Both CLIs ship in the same bundle as the board (bin/kosmos in the tarball, the CLI in the Windows zip), so the board that answers knows --more and --rule. Said so in a comment at each site.
- Kept: a dropped reload leaving INSTR_ADD_CHANGED set only matters on the next paint of the same agent, which is the paint it was meant for.

## Review round 4 (Sonnet)
- The taught command quotes the name (`"<your name>"`), as the doctrine's other commands do: unquoted, an agent with a two-word name got a usage error. Repinned v69 and regenerated doctrine-past; pm is 42,394. The CLI test now reads the command as a shell would and runs it with a two-word name on both CLIs.
- Header comment rewrapped. Kept: the legacy display-name match for an entry held before askerKey (bounded, and a join records the key).
