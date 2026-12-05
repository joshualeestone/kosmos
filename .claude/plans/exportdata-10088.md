# exportdata-10088: "Download my Kosmos" (kosmos#10088), the engine and the board routes

## Goal
A person can take their work off a Kosmos computer as one zip that opens anywhere, before a Cloud computer is
deleted (the cancel page's "Download anything you want to keep before <date>" then has something to point at).
This PR is the engine and the two routes; the page's button (and its download-key entry, which changes
web/index.html's matching list) is the next PR.

## What is in it
- engine/dataexport.js: summary(input) and writeExport(input, put). Composes backuptick.rootsFor (which folders),
  backupsnapshot.listRoots and readListed (the walk and the read, unchanged, now exported), backupscan.scanFile (what
  may leave), zipwrite (records). LEFT-OUT.txt in the zip names what was left out and why.
- server.js: GET /api/export/summary, GET /api/export/download. Refused to an agent token and cross-site; one at a time.

## Tests
- engine/dataexport-10088.test.js (13): bytes round-trip through a reader written in the test (CRC checked); a key in a
  text file masked, an env file left out, both listed; a link not followed; summary counts; limits stop with an error;
  no workers folder said; text over MAX_TEXT skipped; a stop arriving as an event ends a run of skipped files; transcript roots sharing a folder keep their names; refusal before the first byte.
- server.export-10088.test.js (6): summary, download read back by Python's zipfile, agent token and cross-site refused.
- Mutants run: scan removed (fails), limit check removed (fails), agent-token refusal removed (fails).

## Weakest premise
That "what a backup would hold" is what a person wants to keep. It leaves out code checkouts' .git, hard-linked trees
(pnpm node_modules) and files over 64 MB, each named in LEFT-OUT.txt. A person with a large repository on a Cloud box
keeps its files but not its history; a later slice could offer "and my repositories" separately.

## Known, not changed
- The summary counts what the walk leaves out; what the SCAN leaves out (compressed content such as zips and many
  PDFs, text over 4 MB, anything still credential-shaped) is known only while the zip is made. The summary says so in
  its notCounted sentence and LEFT-OUT.txt names each file. Including compressed files from Files and project folders,
  which the board already serves unscanned, is a follow-up, not this PR: here the export keeps the backup's rule.
- Every entry carries the export's time, not the file's (the listed records carry no mtime), and empty folders are not
  written.
- Antigravity conversations: the backup stages them before its run (backuptick.startWorld, backupagy.stageAgy); the
  export does not, so they are not in it.
- isViaScreen is the board's usual bar for person-only routes, and it is advisory past the board token.
- No ZIP64: past about 65,000 files or 3.5 GB the summary says one zip cannot hold it. A larger Cloud box needs a
  second slice (split archives, or ZIP64 in zipwrite).
- A lapsed card powers the box off; keeping it on for the window is Josh's money call (relay #920 decision B).

## Remote step-up (review 4)
GET /api/export/download is in REMOTE_STEP_UP_EXACT and REMOTE_STEP_UP_OUTLIVES (server.stepuphere-8728.test.js pins
the second list, updated here): a zip of everything is the largest thing a remote window can carry away, so a remote
session must have signed in, or typed its code, recently. The board's other GET downloads (one folder, one agent) are
not gated; this one is, because it is the whole Kosmos. The page's ?check=1 look is the same route, so it meets the
step-up answer first, before the browser navigates. Weakest premise: a person downloading over a long remote session is
asked again; that is the point.
