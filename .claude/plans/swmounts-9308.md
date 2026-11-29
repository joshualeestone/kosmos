# kosmos#9308: the #9268 same-file rules on shares, FUSE and synced folders

## Finished looks like
The rules are measured on every kind of mount this Mac can offer, the call on each rule is made from that, the cases
nobody can measure here are named, and a refusal on one of those leaves a line in the board log.

## Measured (06:2x CST 11-29, main 1af109a22a; on the card, comment 7255859652). FAT32 and exFAT stand-in inodes for empty
files were distinct within one run; whether they are ever reused was not measured (a hole in swap detection there if
so, not a false refusal).
The ordinary-save control (writeSecret, atomicOnly) and the raw rule inputs (fstat of a fresh `wx` temp against lstat
of its name), on: APFS home (control) 50 saves; iCloud Drive, signed in and syncing, 200 saves in a burst and 30 spaced
2 s apart while it uploaded; HFS+, FAT32 and exFAT disk images, 50 saves each. Review 1: iCloud Drive keeps its files
on the local APFS volume, so its stat answers are APFS answers; it shows the rules agree there under a live sync client,
not that a sync race was tested (none was set up, and 230 saves are unlikely to hit the open-to-lstat window). 0 refusals anywhere; same dev and ino,
nlink 1, and an empty-file swap seen everywhere. FAT32 and exFAT give an empty file a stand-in inode (negative), each
distinct, so the check stays armed (`known()` excludes only 0).

## Calls
- Keep the rules. Nothing measured trips them on an ordinary save.
- A save that had a temp refused logs ONE line (review 1: not one per attempt), through console.error (the board's
  stderr is its log): `securewrite: <k> temps refused for <base name> (<rule>; <rule>; ...), and <how it ended>
  (kosmos#9308)`. The base name only, never a folder or the data. One file logs at most once per 10 minutes, and the next
  line counts what was held back, so a mount that refuses every save cannot flood board.log or the 256-line ring the
  diagnostics read. refuseFollowedLink returns which rule fired (`why`), and each refusal error carries it; the planted
  (#9307) refusal too. Tested per rule (gone, not a file, two links, another file, planted), a refusal then a success,
  and the throttle; mutating a reason, the throttle or the success line turns them red.
- Not measured, named on the card (review 1 widened the list): SMB (macOS smbfs to a real NAS, where inode numbers can
  be made up), NFS, AFP and WebDAV shares (none mounted; File Sharing is off and turning it on is a security setting of
  this computer, not mine to change for a test); FUSE (no driver installed, none installed for this); File Provider
  folders such as OneDrive, Dropbox and Google Drive (none set up); Linux file systems a systemd board runs on (ext4,
  btrfs, overlayfs, Docker bind mounts, VM shares such as virtiofs and 9p); WSL's drvfs view of C:; Windows shares and
  OneDrive on Windows; two containers sharing one folder (the route refuseFollowedLink's doc names). Every file system
  measured is a local kernel one, so "keep the rules" rests on "nothing measured trips them, and a refusal now shows in
  the log", not on evidence about the risky mounts.

## Rejected
- Turning on File Sharing for an SMB-to-localhost run: a security setting on a shared computer.
- Narrowing a rule: nothing measured trips one.

## Weakest premise
That the board's stderr reaches the person or a reader: it reaches the board log. A CLI caller of writeSecret (tools/
cleanup-fixture-tokens-5418.js) prints the line to its own stderr, which is where a refusal belongs there too.
