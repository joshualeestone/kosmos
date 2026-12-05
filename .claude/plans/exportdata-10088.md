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
- engine/dataexport-10088.test.js (11): bytes round-trip through a reader written in the test (CRC checked); a key in a
  text file masked, an env file left out, both listed; a link not followed; summary counts; limits stop with an error;
  no workers folder said; text over MAX_TEXT skipped; a stop arriving as an event ends a run of skipped files; transcript roots sharing a folder keep their names; refusal before the first byte.
- server.export-10088.test.js (4): summary, download read back by Python's zipfile, agent token and cross-site refused.
- Mutants run: scan removed (fails), limit check removed (fails), agent-token refusal removed (fails).

## Weakest premise
That "what a backup would hold" is what a person wants to keep. It leaves out code checkouts' .git, hard-linked trees
(pnpm node_modules) and files over 64 MB, each named in LEFT-OUT.txt. A person with a large repository on a Cloud box
keeps its files but not its history; a later slice could offer "and my repositories" separately.

## Known, not changed
- No ZIP64: past about 65,000 files or 3.5 GB the summary says one zip cannot hold it. A larger Cloud box needs a
  second slice (split archives, or ZIP64 in zipwrite).
- A lapsed card powers the box off; keeping it on for the window is Josh's money call (relay #920 decision B).
