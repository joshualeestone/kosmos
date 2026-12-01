# outsideimports-8142: say on the card when an outside import is left out (kosmos#8142)

## Problem
An agent's CLAUDE.md can import a file with `@path`. Claude Code loads an import that lands outside the agent's
folder only after the person allows it. With nobody to ask (every Windows agent runs headless; a Mac agent after
the person answered No) it leaves the file out with nothing on stdout, stderr or the stream. The agent runs
without part of its brief and nobody knows.

## Measured (12-01, Claude Code 2.1.333, `claude -p`, tools OFF, on the card)
- Loaded: CLAUDE.md, CLAUDE.local.md, .claude/CLAUDE.md, inside imports (including nested ones).
- Left out silently: `@../x.md`, an outside import made by an inside file, `@~/.claude/x.md`, an absolute path
  outside, an outside import made by CLAUDE.local.md. Same on a real account and a throwaway HOME.
- Tools on hides it (the agent reads the file itself). The system/init event does not list loaded files.

## Decision
Detect and tell; Kosmos never allows imports for the person (#6063).
- engine/outsideimports.js: scan the three root files, follow inside imports up to five hops, skip code spans and
  fenced blocks, report imports whose REAL path is outside the folder and names an existing file. Cached by the
  read files' size and mtime. `leftOutField` decides when the card says it.
- trust.importsAnswerOf: read-only Yes/No/none for the folder on the agent's account.
- status.js importsLeftOutOf -> card.importsLeftOut. Windows (headless): unless a Yes is recorded. Mac (terminal):
  only after a No (#8039 shows the question itself).
- web/index.html stateReason: one sentence, pill hover and hidden text only (#6716), last of the idle/working ones.

## Rejected
- Reading the skip from the stream: not there.
- Allowing the import for the person: #6063.
- Copying the file into the folder: changes the person's files unasked.
- The same line in `kosmos agent list`: follow-up if wanted; the card is where the person looks.

## Weakest premise
That a recorded Yes makes a headless (Windows) agent load the import. Unmeasured; Homer's live run on the PC
(no answer, Yes, No; tools off) decides it. If Yes does not load, drop the Yes arm in leftOutField.

## Tests
engine/outsideimports-8142.test.js, web.importsleftout-8142.test.js, docs/browser-checks/render-importsleftout-8142.js.
