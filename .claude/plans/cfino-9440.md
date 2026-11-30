# cfino-9440: cloudflare.test's replaced-file arm compares the exact file id (kosmos#9440, item 2)

## Finished looks like
"#1787: a pre-existing loose credential file is REPLACED, not rewritten in place" cannot go red on Windows because two
different files share a number id, and it still goes red when the credential is written in place.

## Cause (read, as kosmos#9397 measured)
The arm compared fs.statSync(...).ino before and after the write. On Windows a number ino keeps 53 bits of a 64-bit
NTFS file id (kosmos#7229: 19 colliding pairs in 2000 files; #9397: ids past 2^53 on windows-latest within a few runs),
so the renamed-in file could read as the same file.

## Change (test only)
Both reads use the BigInt stat's ino, which is exact on every platform.

## Tests
engine/cloudflare.test.js 29 of 29 here (with the tree guards). Mutation: making cloudflare.js write the credential in
place (fs.writeFileSync) turns this arm red with its "written IN PLACE" message.

## Not in this change
Item 1 of the card (childenv.win32-8369's registry read failing once) needs a loop of that file on a Windows runner;
left on the card for whoever takes it (weekly allowance near its limit, so only the small item here).

## Weakest premise
That this red was the id collision; it was seen once and not re-caught. The exact id cannot be worse than the number.
