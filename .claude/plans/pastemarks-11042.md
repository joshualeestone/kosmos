# pastemarks-11042: Kosmos notices arriving cut in two (kosmos#11042)

## The report

An install on 0.8.59 (Claude Code agents) reported that the idle reminder and the daily feedback request arrived cut in
two, mid-sentence, with the second half shown as separately pasted text. The same install reported "cut mid-word" before
kosmos#8416.

## What it is

Not a regression of #8416. That card only made each 256-byte piece end on a space (chunkUtf8, WORD_BACKOFF), which turned
"cut mid-word" into "cut mid-sentence". Long lines still go as several back-to-back `paste-buffer` calls with no marks.

Claude Code folds input that arrives as one paste of roughly 900 characters or more into a "[Pasted text #N]" chip. When a
busy computer hands it several of our unmarked pieces at once, it reads them as one paste and folds them. On submit the
agent gets that stretch as a pasted block and the rest as typed text.

Evidence:
- This computer's own transcripts, last three days: 2 of 11,815 user turns held a pasted block, and both were Kosmos
  deliveries split this way. Each had a block of 1,002 or 1,022 characters (four pieces) starting mid-sentence, with the
  head outside it.
- Reproduced in a private tmux server with a hook-free `claude --bare` and no sign-in: all of a text's pieces written at
  once fold (2,017 characters: 2 chips; 8,071: 8 chips) on Claude Code 2.1.312 and 2.1.346.
- Not reproduced by pausing or throttling the receiving program or the tmux server: the bunching needs real load
  (kosmos#8333 saw it at load 77).

## The change

`pasteMarked` (engine/chat.js) now also returns true for Claude Code cards. A line of more than one piece goes as
bracketed pastes, one per piece (tmux `paste-buffer -p`), the path Gemini already takes (kosmos#10813). Each piece is a
paste of its own, at most PASTE_CHUNK_BYTES (256), well under the size Claude Code folds (CHIP_MIN_CHARS, 800). So no
stretch of ours is ever folded, however many pieces arrive together.

Measured with all pieces written at once, both versions: 2,017 characters gave 0 chips marked (2 unmarked), and 8,071
gave 0 marked (8 unmarked). Each marked text was recorded as one turn, byte-identical to the text sent.

Codex, Grok and the other providers are unchanged (still no marks). A one-piece line is unchanged (no marks).

`CHIP_MIN_CHARS` is added to the `_pasteForTest` seam so the test compares against the real constant.

Two comments corrected:
- The paste-transport note no longer says only Gemini gets `-p`.
- The note on point 1 now says the "head truncation" of a single paste over about 800 bytes was the chip: on 2.1.346
  the head is folded, not lost.

## Tests

- New `engine/chat.claudepaste-11042.test.js`:
  - the real feedback request (`feedbacknudge.nudgeText()`) and a four-times stress notice go to a Claude agent with
    every piece marked;
  - every piece is at most PASTE_CHUNK_BYTES, which is below CHIP_MIN_CHARS (the control);
  - the pieces join back to the cleaned notice;
  - a short line is still one unmarked piece;
  - Codex still gets no marks.
- `engine/chat.geminipaste-10813.test.js`: its "other providers get no marks" test now lists Codex only (it named Claude
  as "never measured with" the marks; it now has been).
- Mutation: `pasteMarked` back to Gemini-only fails the new marks test (1 fail), restored and checked with cmp.
- Swept: the 49 test files that name `paste-buffer` (1,815 tests, 0 fail), and the 11 that read chat.js's source (235
  tests, 0 fail).

## Counting our pieces the way they were pasted

`multiLineFoldOfOurs` recognises a fold of one several-lines chip per piece we pasted (kosmos#8333). It counted pieces
with `chunkUtf8`, while a marked line is cut by `chunkMarked`, and the two counts can differ (712 of 4,000 random
path-heavy texts). The cut is now one function, `pasteChunks(wire, marked)`, which `pasteWireSteps` pastes with and the
count uses (with Claude Code's marking, since the composer is read only for Claude Code panes). A new test folds a line
whose two cuts disagree into one chip per marked piece and expects "ours"; reverting the count to `chunkUtf8` fails it.

The two `>= 2` checks (`couldBeOurFold`, `chipTie`) count through `pasteChunks` too, so no place restates the cut.
Their answer does not change: marks apply only to a line of more than one plain piece, and `chunkMarked` then also gives
two or more.

Multi-line text is not a case here: `deliver` flattens the message with `cleanMessage` and builds the wire on one line,
and its own comment says the transport depends on that, so a marked piece never carries a newline.

`chunkMarked` (Gemini's cut, which never starts a piece after the first with a path-looking word) is used for Claude
Code too, because Claude Code needs the same protection. Measured on 2.1.346 with marked pastes of an existing image
file: a paste that is only its path became "[Image #1]" (also after typed text), two such paths became two images, and a
paste with any other word in it ("please look at <path> and tell me", "<path> and more") stayed text. So a marked piece
made only of paths would turn into attachments.

The cost, measured by a reviewer: on a line that is nearly all paths, `chunkMarked` cuts inside a word where `chunkUtf8`
would cut at a space (a 30-path message: 5 of 6 cuts mid-word, against 0). The agent never sees those cuts while the
pieces stay text, since the box joins them; they would show only if marked pieces folded, which is this plan's weakest
premise. Making `chunkMarked` cut at a space whenever the next piece still holds a word that is not a path would remove
most of them, but it changes Gemini's cut too, so it is left for its own card.

`chunkMarked` cannot move the line's own start, so its first piece can still be only paths. Measured on 2.1.346 with a
line of nine image paths (1,007 bytes): unmarked it stayed text; marked, its first piece became "[Image #1] [Image #2]".
So `marksFor(card, wire)` sends a line whose first piece is only path-looking words to Claude Code unmarked, as before
this change. Gemini keeps its marks there, as #10813 chose. `ourClaudeChunkCount` counts our pieces with the same rule,
so the composer reading and the paste agree. A test covers the line, Gemini and a one-word-before control.
Relative names are not a case: marked pastes of `pic1.png pic2.png pic3.png` and of two `folder/name.png` paths, all
existing files in the agent's folder, stayed text on 2.1.346, so the rule needs only the path-looking start it checks.

Not changed, measured: a line of two pieces starting with `/clear` clears the conversation marked as it does unmarked,
so marks do not change how a slash command is read.
Likewise a line of two pieces starting with `!` puts the box in shell mode, marked as unmarked (measured on 2.1.346).

## Weakest premise

That a marked piece of 256 bytes or less is never folded under any load. That was measured with all pieces written at
once, not under real load, which this computer cannot produce on demand. kosmos#8333 recorded one-line 256-byte pieces
folding into "+K lines" chips at load 77 without marks; whether marks prevent that was not measured.

What would change my mind: a transcript showing a `<pasted_content>` block from a marked delivery. The scan used for the
evidence above (user turns with a pasted block, split into blocks and the text outside them) will show it.
