# kosmos#10797, part 2: Kosmos follows its own line in Codex's, Gemini's and Grok's input box

Part 1 looks for an open question once more before the Enter. This part:

1. **Reads those three input boxes** (`status.promptText`), only to find a line Kosmos typed itself. Screens recorded from the
   real programs are in `test-support`. Other text in the box is never judged and never sent for ours.
2. **"Delivered" means taken.** After the Enter the box is looked at until the line is gone. If it stays, Enter is pressed
   once more, and only while our line is seen there; then the sender is told it was not sent.
3. **A line kept back by a question is sent later by itself**, once the question has closed and the box shows the line. The
   next message goes after it, never behind it in one piece. If the kept one cannot be sent, the next is not typed.
   After a restart of the board the minute sweep for stuck text sets the later tries again.
4. **Looks between the pieces of a long text** and stops there when a question opened.

Rejected: holding back whenever anything stands in the box, as for Claude Code. It would be a new rule for these providers,
and nobody asked for it.

Not covered: Antigravity and Muse (their boxes were not measured). A very small window stays between a look and the key
press after it; no look can close it. A long line changed in the part the box does not show is sent as it is. If a
question opens in the middle of a long text, the part already typed stays in the box and goes along with the next
message. A text the program draws as a pasted mark is not followed: its words cannot be seen (pieces this small were
never drawn so). A room post held back by a question can be told twice: it only points to the post, and never being told
is worse. The look between pieces stops the board for about 4 ms each, 33 times for 8,300 characters. Antigravity gets
that look too, from its own report; Claude Code does not. A kept line that no Enter could reach for a whole day is
forgotten; the next message then goes behind it in one piece, as before.

Checked on the real programs, shut off from the internet: plain and long messages, at rest and at work, and a question
opening between the text and its Enter (Gemini, Grok).
