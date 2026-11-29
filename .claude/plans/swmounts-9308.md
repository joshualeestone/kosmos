# kosmos#9308: the #9268 same-file rules on shares, FUSE and synced folders

## Finished looks like
The rules are measured on every kind of mount this Mac can offer, the call on each rule is made from that, the cases
nobody can measure here are named, and a refusal on one of those leaves a line in the board log.

## Measured (06:2x CST 11-29, main 1af109a22a; on the card, comment 7255859652)
The ordinary-save control (writeSecret, atomicOnly) and the raw rule inputs (fstat of a fresh `wx` temp against lstat
of its name), on: APFS home (control) 50 saves; iCloud Drive, signed in and syncing, 200 saves in a burst and 30 spaced
2 s apart while it uploaded; HFS+, FAT32 and exFAT disk images, 50 saves each. 0 refusals anywhere; same dev and ino,
nlink 1, and an empty-file swap seen everywhere.
- iCloud Drive (review 1): its files live on the local APFS volume, so its stat answers are APFS answers. It shows the
  rules agree there under a live sync client, not that a sync race was tested (none was set up, and 230 saves are
  unlikely to hit the open-to-lstat window).
- FAT32 and exFAT give a fresh empty file a stand-in inode (negative). Within one run each was distinct and a swap of
  one empty file onto another was seen. Whether those values are ever reused was not measured; if they were, the swap
  check would miss a swap there (a gap in detection, not a false refusal).

## Calls
- Keep the rules. Nothing measured trips them on an ordinary save.
- A save that had a temp refused logs ONE line (review 1: not one per attempt), through console.error (the board's
  stderr is its log): `securewrite: <k> temps refused for <base name> (<rule>; <rule>; ...), and <how it ended>
  (kosmos#9308)`. The base name only, never a folder or the data; a failed save also names a flush error's code, or the
  last attempt's own error (ENOSPC, say). Throttle (review 2): keyed by the full path (a key only, never logged) and by
  whether the save failed, so a "saved" line cannot hide a failure and two config.json files do not share a slot; at
  most one line per file and outcome per 10 minutes, the next line counting what was held back; entries past their
  window are dropped once the map passes 256; a clock stepped back logs at once. refuseFollowedLink returns which rule
  fired (`why`), and each refusal error carries it; the planted (#9307) refusal too.
- Tests: each of the six rules (gone, a link, not a file, two links, another file, planted), a refusal then a success, the throttle, a saved
  line then a failure, two same-named files, a flush error, a last attempt failing ENOSPC, a clock stepped back. Measured: mutating a reason (the link one included),
  the throttle, the success line, the flush line, the last-attempt reason, the clock-back branch, or the key (no outcome, base name only) each
  turns a test red. That the board's stderr reaches board.log is measured: this Mac's board.log holds communitysend's console.error
  lines. That the diagnostics ring carries them is reasoned from diagnostics.js, not measured.
- Base names (review 2): review 1 read the callers' file names (fixed names, hashes, date-and-install names); none
  carries a secret. A future caller naming a file after a secret would put it in this line; the doc says base name.
- Not measured, named on the card (review 1 widened the list): SMB (macOS smbfs to a real NAS, where inode numbers can
  be made up), NFS, AFP and WebDAV shares (none mounted; File Sharing is off and turning it on is a security setting of
  this computer, not mine to change for a test); FUSE (no driver installed, none installed for this); File Provider
  folders such as OneDrive, Dropbox and Google Drive (none set up); Linux file systems a systemd board runs on (ext4,
  btrfs, overlayfs, Docker bind mounts, VM shares such as virtiofs and 9p); WSL's drvfs view of C:; Windows shares and
  OneDrive on Windows, and local NTFS or ReFS there; network-mounted or redirected home folders on macOS; VM shared folders a Mac mounts (Parallels prlfs, VMware hgfs); two containers
  sharing one folder (the route refuseFollowedLink's doc names). Every file system
  measured is a local kernel one, so "keep the rules" rests on "nothing measured trips them, and a refusal now shows in
  the log", not on evidence about the risky mounts.

## Rejected
- Turning on File Sharing for an SMB-to-localhost run: a security setting on a shared computer.
- Narrowing a rule: nothing measured trips one.

## Weakest premise
That the board's stderr reaches the person or a reader: it reaches the board log. A CLI caller of writeSecret (tools/
cleanup-fixture-tokens-5418.js) prints the line to its own stderr, which is where a refusal belongs there too.
