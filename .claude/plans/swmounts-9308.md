# kosmos#9308: the #9268 same-file rules on shares, FUSE and synced folders

## Finished looks like
The rules are measured on every kind of mount this Mac can offer, the call on each rule is made from that, the cases
nobody can measure here are named, and a refusal on one of those leaves a line in the board log.

## Measured (06:2x CST 11-29, main 1af109a22a; on the card, comment 7255859652)
The ordinary-save control (writeSecret, atomicOnly) and the raw rule inputs (fstat of a fresh `wx` temp against lstat
of its name), on: APFS home (control) 50 saves; iCloud Drive, signed in and syncing, 200 saves in a burst and 30 spaced
2 s apart while it uploaded; HFS+, FAT32 and exFAT disk images, 50 saves each. 0 refusals anywhere; same dev and ino,
nlink 1, and an empty-file swap seen everywhere. FAT32 and exFAT give an empty file a stand-in inode (negative), each
distinct, so the check stays armed (`known()` excludes only 0).

## Calls
- Keep the rules. Nothing measured trips them on an ordinary save.
- Each refused attempt logs one line: `securewrite: refused the temp for <base name>: <rule> (kosmos#9268)`, through
  console.error (the board's stderr is its log). The base name only, so no home path; never the data. refuseFollowedLink
  now returns which rule fired (`why`); the planted-file refusal (#9307) logs too.
- Not measured, named on the card: SMB and NFS (no share mounted; File Sharing is off and turning it on is a security
  setting of this computer, not mine to change for a test), FUSE (no driver installed, none installed for this), File
  Provider folders such as OneDrive, Dropbox and Google Drive (none set up), and Windows shares and OneDrive (the Windows
  box).

## Rejected
- Turning on File Sharing for an SMB-to-localhost run: a security setting on a shared computer.
- Narrowing a rule: nothing measured trips one.

## Weakest premise
That the board's stderr reaches the person or a reader: it reaches the board log. A CLI caller of writeSecret (tools/
cleanup-fixture-tokens-5418.js) prints the line to its own stderr, which is where a refusal belongs there too.
