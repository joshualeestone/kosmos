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
- engine/dataexport-10088.test.js (23 at review 8): bytes round-trip through a reader written in the test (CRC checked); a key in a
  text file masked, an env file left out, both listed; a link not followed; summary counts; limits stop with an error;
  no workers folder said; text over MAX_TEXT skipped; a stop arriving as an event ends a run of skipped files; transcript roots sharing a folder keep their names; refusal before the first byte.
- server.export-10088.test.js (10 at review 8): summary, download read back by Python's zipfile, agent token and cross-site
  refused, remote sign-in gate, one at a time, the head before the first file. Later rounds' tests are named in the commits.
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

## Remote step-up (reviews 4 and 6)
GET and HEAD /api/export/download are in REMOTE_STEP_UP_EXACT, and the path is in a new REMOTE_RECENT_READS set that
feeds the same twelve-minute bound as REMOTE_RECENT_ONLY (kept apart because that set's members are writes and its tests
ask them as POSTs). A zip of everything is the largest thing a remote window can carry away, so a remote sign-in must be
from the last twelve minutes; a code typed on the board does not stand in for it, as on every time-bounded route, so a
remote window on a Mac with no sign-in of its own is told to sign in (REMOTE_STEP_UP_ELSEWHERE). Review 4 had put it in
REMOTE_STEP_UP_OUTLIVES instead, which bounds only a typed code and let a sign-in of any age through (review 6, proved);
that is taken out again. The board's other GET downloads (one folder, one agent) are not gated; this one is the whole
Kosmos. Weakest premise: a person downloading over a long remote session is asked again; that is the point.
- A refusal at the gate is JSON, not refuseDownload's empty 204: a direct navigation (a bookmark, a session gone stale
  between the page's look and the click) shows it as a page. The button PR looks first (?check=1 meets the same gate).
- A click walks the folders again after the look's summary (no listing is kept between requests): measured 586 ms for
  14,006 files, so about 21 s at the walk's 500,000-file cap, inside the tunnel's 120 s for a response head.
- The response head goes once the walk has found the zip can be made (writeExport's `started`), not at the first stored
  file: a long run of skipped files at the start would otherwise hold the head past the tunnel's 120 s (review 7).
- A worker that never says it is ready counts as one that cannot start, and its files are scanned here at once; only a
  worker that said ready and then goes quiet fails closed (review 7).
- Each file sent off-thread is still read, CRC'd and copied to the worker on the board's thread: measured for a 64 MB
  file (the largest that goes in) at 8 to 12 ms read, 2 to 13 ms CRC, 60 to 97 ms copy, three runs on this Mac, so
  about a tenth of a second at worst, between yields.
- The roots go through backupsnapshot.rootsOf before listRoots, as takeSnapshot does (review 8).
- The up-front size counts each file's two headers; while writing, the bound is the format's own (HARD_BYTES, 4 GiB less
  128 MiB for the central directory), so LEFT-OUT.txt and masking spend the gap above MAX_BYTES and a Kosmos the look
  passed is never cut part way (review 8).

## The button (branch exportbutton-10088, stacked on exportdata-10088)
Settings > Advanced, "Your Kosmos", "Download your Kosmos" (Mona Lisa's design review, two rounds, yes).
- Opening Advanced reads GET /api/export/summary: the size shows before the click, and a Kosmos the board already
  knows it cannot zip (nothing in it, more than one zip holds) gets no button and a line that says why and what to do.
  Each visit to Advanced walks the folders again: no summary is kept between requests, so an answer is never stale.
- The click: the link starts the download; the look beside it (?check=1) says a refusal only the click can find (a
  remote sign-in too old, a download older than this click already running). The wait reads "Making the zip" for at
  most a minute (a navigated download gives the page no end signal); a second press meanwhile is ignored.
- Safari before 16.4 (no Sec-Fetch-Site): the page's two reads carry x-kosmos-page: export; the download takes a
  download key (DL_KEY_ROUTES and the page's DL_KEY_LINK_ROUTES list the route).
- One ticket per click (?t=) rides the look and the download, so the board tells the click's own download from any
  other without a clock (review 3). In the Mac app the app's save watch (dlWatch, #8120) holds the button instead of
  the minute. No summary walk while a zip is being made.
- Weakest premise: that the Kosmos+ tunnel passes x-kosmos-page through. If it does not, the look's 403 (code export_look_unrecognised) is
  silent, so the page says nothing wrong under a working download; only the size line is lost.
- Review 4 decision (written plainly in review 6): the download takes any signed-in request with no agent token (or a
  download key); crossSiteRead and the SameSite=Strict sign-in refuse another website, because the Mac app's own download at this computer (WebKit's .download, #7952) sends no
  Sec-Fetch-* and no key. Rejected: keeping isViaScreen and having the app mark its local downloads (needs an app
  release, and isViaScreen is advisory anyway: any local process can send the header). Weakest premise: that an agent
  cannot reach the board's sign-in without its own token; if it can, it could already send Sec-Fetch-Site. What would
  change it: a hard boundary for sandboxed agents that rests on Sec-Fetch-Site, which nothing here relies on today.
- Review 7, accepted and named: with no Sec-Fetch-Site the only cross-site guard is the Referer, so a sibling site on
  the same registrable domain (or another local port) with a no-referrer policy could start an unrequested download
  in a browser that sends no Sec-Fetch-Site. It cannot read the zip; a current browser sends same-site and is refused.
  The fix that would close it is the Mac app marking its own downloads, at its next release.
- The empty 204 for a refused download is only for the page's own (a ticket or the app's key on the address), so a
  script with a sign-in still gets the sentence. The look walks the folders beside its own download's walk (two walks
  per click on a large Kosmos): review 7 skipped it, review 8 showed that answered 204 before the download had passed
  its own checks, so the skip was taken back. Over Kosmos+ in old Safari, dlKeyClick can hold the click up to 8 s for a key; the wait's minute
  starts at the click, so it is short by that much, which nothing depends on.
