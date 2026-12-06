# kosmos#9843: a list of the files a project's agents made, each with one line saying what it is

Split from kosmos#9837 (a user's feedback). A person asked a project's room what to read, and the answering agent
wrote the list of documents by hand: `kosmos find` finds a file by name, not by what it is.

## What the code already had

- `engine/filewriters.js` records which agent was first seen about to change each file in a project folder (the
  record behind "changed by" and `kosmos project who`). It did not know whether that agent made the file.
- Nothing stored what a file is.
- `kosmos project show` printed the folder and no files. The project page listed files by name and size; its
  Documents view (View All) also said "changed by".

## The call

1. **Who made it.** The record now says whether a file was there when its first agent was about to write it (the
   hook tells the board just before the write). Not there: MADE by that agent. Already there (the person's file,
   then edited): "first changed by", never "made by". The record is held to the file on disk at every later write
   and at every read (see review rounds 1 to 3). A record from before this change cannot say, and reads "first
   changed by".
2. **The one line** is read from the file itself (`engine/fileline.js`): a Markdown file's first heading (or front
   matter title, or first line), a text file's first line, an HTML file's title. Every other kind has no line. Only
   the first 4 KB are read, never through a link, and only through the listing's own rules.
3. **Where it shows.** `GET /api/project/<id>/overview` gains `agentFiles` (the newest 12 with an owner, the rest
   counted), which `kosmos project show` prints on Mac and Windows through the one renderer. The project page's
   Documents view shows the line beside each file's name and "made by" in its small line (the rows of
   `GET /api/project/<id>/documents` carry `by`, `made`, `line`).
4. **Who can read it.** The person, and every agent on this computer. I twice wrote something narrower and was
   wrong both times (see the review rounds): an agent's `kosmos` command sends the board's own token by default, so
   the overview answers it as it answers the person, for every project. That is the same reach `kosmos find` already
   has over every project's file names. Only an agent held to its own token is narrowed, to the projects it is on, by
   the same rule as `find`. The documents route stays the person's. Nothing of the list is sent by the board to
   another Kosmos through a shared room: tested with a control and a failing arm, as kosmos#9837 was. A post does
   leave, so `project show` says so under the list when the project's room is shared.

## Rejected

- **A command for an agent to state the line.** It would cover PDFs and spreadsheets. But a list that is empty until
  every agent learns a habit answers nobody today, the instruction file is at its size limit, and it needs a second
  command on Windows. It can be added on top: a stated line would win over the read one.
- **The words sent with `kosmos post --file`.** Stored with a copy under the file's bare name, with no path back to
  the folder file; joining them is a guess by name.
- **The line on the narrow Files card.** A name rarely leaves room there; the Documents view has the width.
- **A new agent-token route for the file list.** The overview already is one, and `project show` already prints it.

## Review round 1: one blocker and four majors, all taken

- **Blocker: a heading pattern that backtracked.** A 4 KB line of mixed spaces took 10 s, and the board reads on its
  one thread. A heading is now taken apart by position, no line is looked at past 600 characters, and a test bounds
  the time of fourteen hostile inputs in each kind.
- **"Made by" was a claim nobody checked.** The record is stamped before the write. A write that never landed, or a
  file deleted and another put at its name, read "made by" the agent. The list now holds the record to the file's own
  birth time: born long after any recorded write, the file is not listed as an agent's at all; "made" only when it
  was born at the owner's first record; birth time unknown, listed and never "made".
- **A straight double quote ended the quoting** in `project show`. Every kind of double quote in a file's words is now
  a single one.
- **Any agent's token read any project's list.** I wrote that an agent "can already read the folder"; a sandboxed
  agent cannot always, and `kosmos find` already narrows an agent to its own projects. The overview now withholds the
  list from an agent that is not on the project and says so ("listed for the agents on this project"), which reads
  differently from "none". The rest of the overview is unchanged for it.
- **The shared-room test could not see an agent typing the list into a post.** That is true and no test of the board
  can. `project show` now says, under the list, that the room is shared and a post there leaves this computer.
- Minors taken: underscores and stars inside words stay; a table row is not a line; the file read must be the file
  the listing walked (the same-file rule the previews use), opened without waiting on a FIFO; rows of a kind with no
  line do not use up the reads; a folder too big to list whole says "at least"; no lone half of a character.

## Review round 2: three majors, all taken

- **The birth-time rule of round 1 was wrong about the agents' own tool.** Claude's Edit saves by writing a new file
  and renaming it (the reviewer measured it), so an agent's file is born again at each of its edits and lost "made
  by" two minutes into its life. The record now keeps the file's birth time as each recorded write found it, and a
  file follows from the record when it was born at the last recorded write or is still the file that write found.
  "Made" stays through every recorded edit, by rename or in place. A file that does not follow (a write that never
  landed; the person's own file put at the name) is not listed as an agent's; when an agent next writes it, it is
  listed under that agent as "first changed by". kosmos#7989's owner and notices are not touched.
- **The shared-room sentence was aimed at the wrong projects.** It used the page's "shared room" test, which leaves
  out the owner who invited another person. Posts go out for any shared-project link, so the sentence now follows
  that, and says "shared beyond this computer" (true for a person's own second computer too).
- **My claim about who can read it was wrong again.** Corrected in "The call" above and in the code's comment. The
  code is as the rest of the platform is; the words were not.
- Minors taken: a double quote in a file's name or an agent's name no longer reaches the line (the quoted words are
  the file's line and nothing else); more quote look-alikes; every stored record of the project must list the agent.

Costs of holding the record to the file, accepted: a file the person (or a tool nothing records, such as a checkout)
has since saved by rename drops off the list until an agent writes it again, and so does a file whose write landed
more than two minutes after its record (a permission prompt answered late). Not seen: a file replaced within two
minutes of an agent's write to that name. Where a computer reports no birth time, files are listed and none is called
made. Mac and Windows report one.

## Review round 3: one major, taken; the loop ended there

- **The look at the file could come after the write.** The board answers the hook first and writes its record after,
  so on a busy board the record's look could find the file the agent had just made, and call it one that was already
  there, for good. The look is now taken before the hook is answered and handed to the record.
- Minors taken: when the shared-project record cannot be read, nothing is said about the room (posts do not leave in
  that state either); an internal error reads "could not read the folder", not "you are not on it"; edits seconds
  apart are pinned by a test.
- Left, and said here: a recorded write to a file that was already there, which then never lands, leaves that file
  listed as "first changed by" the agent (never "made"). The record cannot tell a refused edit from one that changed
  the file in place. A file's name is printed outside the quotes, as `kosmos find` prints names, so a name can read
  like part of the sentence; it carries no double quote, and the true maker comes after it.

## Review round 4: nothing above minor; the loop ended there

Taken: the look before the answer refuses a path too long to be a file's (walking 100,000 folders took 4 s and would
have held the hook); an unreadable shared-project record is logged as its siblings log it; a stale test header.

Left, and said here: the hook waits about 3 s for the board, so on a board slower than that the look still comes
late and the file reads "first changed by" (the quiet direction, at a far narrower window than before). When a record
is pruned (30 days, 2,000 files), the next agent to edit that file is listed as "first changed by", though another
agent made it. A path that is a dangling link is looked at as the link, so a file made through it is never "made".

## After the loop: Splinter's ruling and the design review

**Splinter (20:12, before merge):** an agent's file can be a key, a token dump or a note of passwords, and then its
first line is the secret, shown on the page and printed to every agent. Nothing guarded that. His ruling, built: no
line for a file that is not a document type (already so: only Markdown, text and HTML have one) or whose line the
diagnostics redactor would change (the test kosmos#9837 uses for names: a key or token shape, an email address, this
computer's user or computer name, the home folder). Added on my own call: no line when the file's NAME says it holds
one (secret, token, key, password, credential, env). `project show` says "no description" for any row with no line.
Tests plant six key shapes as a first line and as a heading, and one through the whole route; each has a control
that shows a heading. Which files appear at all: any file an agent wrote that the Files list shows, which leaves out
dotfiles and links. Not caught: a secret with no shape (a plain password) in a file with an innocent name.

**Mona Lisa (design, 20:12):** three changes built. On a phone a row stacks: the name, what the file is on its own
line (two lines at most), then the small line. In the Documents view the line and the small line are one size, 12px,
muted (both were the 10px caption size; I had told her 12px wrongly). A fuller shot: six rows. Her other three (the
fingerprint in the row, "353 B", the date's form) are how every Files row is written today and are a separate card.

**Review 5 (on that commit): two majors, both that the redactor alone is too weak here.** It is tuned for
diagnostics and lets through a bare hex key, a short key with no prefix, "pw: x", "user:pass", a netrc or htpasswd
line and a wallet's seed words; and names like wallet.txt, creds.txt and logins.md kept their line. Fixed in
`engine/fileline.js` itself, where a false alarm costs one description: ten line rules and a much wider name rule
(with "key-findings.md" kept, as the adjective). Also taken: a key split by an invisible character (neighbouring
words are read joined), a seed phrase cut at 120, "no description shown". Known and left: a card number, a UUID or
a 16-character TOTP seed with no digit may show; a signed URL's `sig=` under 16 characters may show.

**Review 6 (on the review 5 fix): two majors, both mine from that fix.** A seed phrase was hidden only when written
bare and lowercase: labelled, capitalised, comma'd or numbered it showed. And the "key is an adjective" exception
I added for key-findings.md also let through keys-to-prod.txt and key-numbers.txt, which the commit before had
hidden. Both fixed. Also taken: a key written in groups (and a card number), "my password is x", an invisible
character is now removed and not spaced (the joined-words read is gone, with its false alarms on "Architecture
2026"), "Key/value store design" and "Date: 2026-12-03" keep their line, a line over 120 characters is never
shown. Measured by the reviewer: about 17 percent of a list of 121 lines chosen to stress the rules lose their
line (a URL with a digit, a snake_case name with a digit, "Total: $1,250.00"); plain headings essentially never.
Worst reachable cost 0.4 ms a line.

**Review 7 (on the review 6 fix): one major, mine from that fix.** Removing invisible characters in one pass let
an HTML title rebuild an invisible tag character from two halves standing either side of one. Half characters are
now replaced first, so nothing left can pair up. Also taken: a grouped key is whole groups, so
"Updated 2026-12-03 20:15:42" keeps its line. Left, and why: the guard is a filter on shapes and each round finds
more shapes (a seed phrase in quotes or joined by dashes, "password / x", "the pin is 4471", a key split by a
character outside the strip list). What it does not catch is in the pull request. The honest claim is that a key or
phrase in a common written form is not shown; it is not that no secret can be.

## Weakest premise

That a file's first heading or line says what it is. It holds for the documents agents write for a person. It fails
for data and code, which is why those get no line, and it can fail for a document whose first line is a date or a
greeting; the words are shown in quotes as the file's own, so a poor line reads as the file's, not as Kosmos's claim.

## Known limits

- A file made through a shell command (not an edit tool) has no record and is not listed. `project show` says so
  when the list is empty.
- The record keeps 30 days and 2,000 files per project; an older file drops off the list.
- The documents route reads a line for at most 60 owned rows per answer (it is polled); rows past that have none.
- The line is the file's content. It goes only where the file itself can be read.

## Not measured

- No real room was asked "what should I read". What an agent does with the list is not something a test can show.
- A real second board and the relay itself (another repository); the shared room's seat is the boundary tested.
- Windows: the renderer is shared and tested here; nothing was run on a Windows computer.

## What would change my mind

If most files a person asks about are PDFs or spreadsheets, the stated line has to come first.
