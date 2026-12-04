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

1. **Who made it.** The record keeps one new fact at a file's first write: whether the file existed yet (the hook
   tells the board just before the write). Not there yet: MADE by that agent. Already there (the person's file, then
   edited): "first changed by", never "made by". A record from before this change cannot say, and reads "first
   changed by".
2. **The one line** is read from the file itself (`engine/fileline.js`): a Markdown file's first heading (or front
   matter title, or first line), a text file's first line, an HTML file's title. Every other kind has no line. Only
   the first 4 KB are read, never through a link, and only through the listing's own rules.
3. **Where it shows.** `GET /api/project/<id>/overview` gains `agentFiles` (the newest 12 with an owner, the rest
   counted), which `kosmos project show` prints on Mac and Windows through the one renderer. The project page's
   Documents view shows the line beside each file's name and "made by" in its small line (the rows of
   `GET /api/project/<id>/documents` carry `by`, `made`, `line`).
4. **Who can read it.** The person; and an agent on this computer only for a project it is on (see review round 1:
   my first version gave it to any agent, and said otherwise). The documents route stays the person's. Nothing of it
   is sent by the board to another person's Kosmos in a shared room: tested with a control and a failing arm, as
   kosmos#9837 was. A post does leave, so `project show` tells the agent when the room is shared.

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

A cost of the birth-time rule, accepted: an editor that saves by writing a new file and renaming it gives the file a
new birth time, so a file an agent made and the person later saved that way drops off the list (rather than keeping
a "made by" Kosmos can no longer stand behind). Not seen: a file replaced within two minutes of an agent's write.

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
