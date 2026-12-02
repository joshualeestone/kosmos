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
- engine/outsideimports.js: builds on engine/startimports.js (#5774: Claude Code's import grammar, depth rule, text-file
  filter and size limit, read from its bundle). Scans the three root files, follows inside imports, reports existing
  text-file targets whose REAL path is outside the folder. Cached until any watched path (root files and every resolved
  target, present or absent) changes. `leftOutField` decides when the card says it and reads the account's answer only
  when something is left out.
- trust.importsAnswerOf: read-only Yes/No/none for the folder on the agent's account.
- status.js importsLeftOutOf -> card.importsLeftOut. Windows (headless): unless a Yes is recorded (measured on both platforms).
  Mac (terminal): only after a No (#8039 shows the question itself).
- web/index.html importsLeftOutLine: one sentence on the pill hover, hidden text and the agent page (#6716). The pill
  reaches it after every stateReason sentence and the rules-behind note; the agent page after every stateReason
  sentence. It stays true while the file stays outside, so it never outranks anything.
  Says what is certain ("not loaded with its instructions"; with tools on the agent can still open the file itself)
  and the whole fix (copy it in and point the import at the copy).

## Rejected
- Reading the skip from the stream: not there.
- Allowing the import for the person: #6063.
- Copying the file into the folder: changes the person's files unasked.
- The same line in `kosmos agent list`: follow-up if wanted; the card is where the person looks.

## Weakest premise
Settled 12-01: a recorded Yes makes a headless agent load the import, No or no answer leaves it out. Measured on a Mac
(2.1.333, throwaway HOME) and by Homer on Windows (2.1.332), tools off, on the card. What remains is below.

Mac only: a root CLAUDE.md that is a link elsewhere was measured to load with its imports resolved from its real
folder (outside ones left out).

Not measured, so not scanned: `.claude/rules/*.md` and any other instruction file newer Claude Code may load from the
folder. Only the three measured roots are read; an outside import made from another such file is not reported.

Not measured, so no claim: an agent folder inside a git checkout (Claude Code may draw "outside" at the checkout's
root, where it keeps the answer); the card shows nothing there. Kosmos makes agent folders outside any checkout.
Not measured: an IMPORTED file reached through a link, in either direction (a link inside pointing out, or an outside
spelling that leads back in). Both are judged by real path.
Not handled: `@../CLAUDE.md` naming a parent folder's CLAUDE.md, which Claude Code may load anyway by its parent walk;
the card would call it left out. Accepted: a scan stopped at the file cap says nothing of the rest.

## Tests
engine/outsideimports-8142.test.js, web.importsleftout-8142.test.js, docs/browser-checks/render-importsleftout-8142.js.
