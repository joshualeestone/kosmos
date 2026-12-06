# kosmos#10157 slice 1: compressed files from Files and project folders in "Download my Kosmos"

Stacked on #10136 (exportdata-10088, Ice Cream Kitty). Card owner handed it over 12-05 20:46 CST (m10443).

## Finished means
An export keeps, byte for byte, a compressed file (a zip archive, an Office document, a PDF with compressed streams,
any content backupscan's `compressed()` recognises) when it sits where the board's Files pages already hand it out
unscanned: an agent's Files folder, or a project folder. Everywhere else a compressed file stays left out, as today.
LEFT-OUT.txt lists the kept ones under their own heading ("kept as they are, not checked for credentials"), and the
page's summary sentence no longer says Files and project compressed files are left out.

## The rule (copied from the board's Files pages, not invented)
A file counts as "on a Files page" when its export path is:
- `workers/<agent>/Files/...` or `agents/<id>/Files/...` (dmfiles.filesDir: `Files` beside the agent's instructions),
  at most AGENT_BROWSE_DEPTH (8) folders below Files, or
- `projects/<project>/...` where Kosmos records a project in that folder (review 3: an unrecorded folder in the
  projects folder is on no page), or `elsewhere/<project>/...`, at most LIST_MAX_DEPTH (3) folders below the project,
and no name on the way is one the pages hide (projects.isScratchName: dot-names, `~$`, Thumbs.db...; LIST_SKIP_DIRS:
node_modules, build...; a backslash; U+FFFD).

Then it is kept unscanned only when BOTH hold:
1. backupscan.pathDecision(rel, { compressedOk: true }) includes it: every credential path rule still applies
   (`.env.zip`, `secrets/x.zip`, `id_rsa (1).zip` stay out); only the compressed-container name rule is waived.
2. Its BYTES are compressed (backupscan.compressed, which reads the first bytes, or a PDF's /FlateDecode). A
   `.zip`-named file holding plain text goes through the normal scan, whose name rule leaves it out as before.
   Accepted (review 1): a file whose first bytes are a zip's (or a `%PDF-` with /FlateDecode in it) is kept unopened
   whatever it holds, a stored zip included. The Files pages hand out the same file unscanned, so nothing leaves the
   export that does not already leave by them. A test pins it.

## Decisions
- Keyed on the bytes, not the name. Rejected: keeping every file whose name is compressed-shaped (a renamed text
  file would leave unscanned).
- Applied only where the board already serves unscanned, as the card says. Rejected: all roots (a repository's
  vendored zips could hold anything; the card keeps the scan there).
- Not on a worker thread: the check is a magic-byte test plus one `includes` on a PDF, cheap on the board thread.

## Weakest premise
That "the Files page serves it" is exactly these paths. The export's roots are named by backuptick, the pages by
dmfiles.filesDir and the project's folder: a Files folder whose instructions file is not at the agent folder's top,
or a project nested in another root, would be judged by the path rule here, not by the page. Both directions are
conservative except one: a folder named `Files` one level under workers that is not an agent's.

## Not in this slice
Item 2 (repositories whole) and item 3 (the cancel page's link, which follows Kitty's button PR #10088's second half;
web/ Settings is hers).
