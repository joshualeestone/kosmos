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
4. **Who can read it.** The person, and agents on this computer (the overview is readable with an agent's own token;
   every agent here can already read the folder). The documents route stays the person's. Nothing of it is sent to
   another person's Kosmos in a shared room: tested with a control and a failing arm, as kosmos#9837 was.

## Rejected

- **A command for an agent to state the line.** It would cover PDFs and spreadsheets. But a list that is empty until
  every agent learns a habit answers nobody today, the instruction file is at its size limit, and it needs a second
  command on Windows. It can be added on top: a stated line would win over the read one.
- **The words sent with `kosmos post --file`.** Stored with a copy under the file's bare name, with no path back to
  the folder file; joining them is a guess by name.
- **The line on the narrow Files card.** A name rarely leaves room there; the Documents view has the width.
- **A new agent-token route for the file list.** The overview already is one, and `project show` already prints it.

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
