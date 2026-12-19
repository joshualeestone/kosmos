# kosmos#10781 slice 2a: a board fetches the checked Claude Code into its held folder (switched off)

Builds on slice 1 (PR #10811, merged). Card: https://github.com/joshualeestone/kosmos/issues/10781

## Finished looks like

- While the hold is ON for a board, the board reads one small file naming the Claude Code version the #10779 watch has
  checked (`claude-passed.json`: `{"version": "2.1.351"}`), at start and every 6 hours.
- If that version is newer than the one held, the board reads that version's manifest from Claude Code's own download
  host (downloads.claude.ai, the host the watch and the installer use) for this computer's sha256 and size, downloads
  the program from the same host, checks both, on a Mac checks it is signed by Anthropic's team, puts it in
  `claude-held/<version>/claude` and moves `current` to it.
- It keeps the new version, the one it replaced, and any version an agent's record says it started on. Never older: a
  passed version below the held one changes nothing, except that a held version whose program is gone is fetched
  again. A download that fails, a wrong size or checksum, or a missing signature changes nothing. A
  temp folder a stopped refresh leaves is removed by a later refresh once it is 30 minutes old.
- A refresh's outcome goes in `claude-held/refresh.json` (when, which version, done or why not), so slice 3 can show it.
  Not while the hold is off, nor while a lasting failure waits out its day: then the last refresh.json stays as it was,
  so slice 3 must show its time beside it.
- While the hold is OFF (everyone today) the board never reads the passed file and never downloads anything.

## Not in this slice

- Publishing `claude-passed.json` (slice 2b: the watch writes it after a pass; where it is served from is agreed with
  the release owners before anything is published). Until then the URL answers 404 and a refresh says so.
- Windows (the hold is not offered there, slice 1).
- Saying repeated refresh failures on the Machine page, the 3-day limit and the required-update move (slice 3).

## Decisions

- The program comes from downloads.claude.ai, not from our release host: we never re-host Anthropic's program, and the
  passed file carries only a version, so it cannot point a board anywhere else. The URLs are built from a constant
  host plus a version that must match digits-and-dots, and a platform from a fixed list.
- The checksum and size come from Anthropic's own manifest for that version, on the same host, not from our passed
  file (review 1): what our file controls is only WHICH released version, never which bytes. The size also caps the
  download. On a Mac the codesign check is a second, independent proof of whose program it is; on Linux the manifest
  is the only one. (The manifest carries a manifestSignatureEnforcement field; checking a manifest signature is not
  done here and is unmeasured.)
- Old versions are kept while an agent's record says it started on them (review 2): an agent runs for days, and a
  program whose folder is removed under it can fail when it starts its own path again.
- A download is given up after a minute with nothing received, or after 3 hours in all (review 2): the program is about
  300 MB, so a limit on the total would fail every refresh on a slow line.
- The download goes to a temp folder inside `claude-held` and is renamed into place, so a half-written program is never
  at `<version>/claude`; `current` is written atomically after the rename.
- A new module (engine/heldfetch.js) rather than growing heldclaude.js, which the supervisor runs at every start.

- What "checked" means rests on the passed file (review 7): it is the trust root for which version runs, asked over https
  and followed through redirects (slice 2b may serve it from a bucket); only the final address is checked to be https, so a
  plain-http hop in between is not seen. That needs our own address to redirect through http. It can only name a
  released version. On Linux the bytes are run once (`--version`) after only the manifest's checksum, from the same host
  as the program; a compromise of Anthropic's download host is outside what this slice defends.
- A version that failed for a lasting reason (checksum, signature, will not start, no build here) is downloaded again
  at most once a day, and refresh.json counts the attempts (review 7): each attempt is about 300 MB.

## Weakest premise

That Claude Code's download host keeps serving `<version>/<platform>/claude` for older versions. The watch has relied
on it since 12-12. If a version is pulled, the download 404s and the board keeps what it holds.
