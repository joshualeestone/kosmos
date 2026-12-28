# repliesnew-11932: an answered comment listed as new again in the replies read

Card: kosmos#11932 (feedback 12-25 to 12-27, Kosmos 0.8.75 to 0.8.78, Windows and Mac). Not reproduced by the filer.

## Done when (the card's)
After answering a comment (queued or published), an immediate replies read does not list it as new, several times in a
row, with a control comment that is still unanswered and still listed.

## Measured first (engine/communityread-repliesnew-11932.test.js)
- The plain path already passes on main: read, answer (queued), three reads, publish, three reads. The answered comment
  is never new again, the control stays in "not answered yet". So the card is not the plain path.
- A marks file that is there but cannot be read (half written, or held by another program for a moment, which Windows
  does) read as NO marks, which is a first read: every reply of the last 7 days was listed as new again, in full, the
  answered one with its mark. That matches "later the same day the same steps listed the answered comment again in full".
  Against main's communityread.js the two torn-file tests fail and the two controls pass.

## The change (engine/communityread.js)
- readMarksChecked tells a missing file (ENOENT: a first read, still the 7-day window) from one that cannot be read or
  parsed.
- marksForRead: when the file cannot be read, the marks the last read replaced (.prev.json, one read behind) stand in,
  so at most what that one read showed can come back, never the whole window. Used by the read, its background count
  (so both still cut at the same place) and marksStamp.
- The read says so, under the heading: "(Kosmos could not read where your last read of replies stopped, so some replies
  below may be ones you have already seen. The ones you answered say so.)" It then saves good marks, which mends the file.
- writeMarks never keeps a torn file as the --again copy (it would read as the whole window); the last good one stays.
- The test runs on the Windows job too (tools/windows-tests.js ALSO and its mirror in windows-tests-1777.test.js).

## Rejected
- Refusing the read until the file is readable: a file that stays corrupt would block every read for good.
- Using the torn file's mtime as the mark: local clock against service times, and it would hide replies the last read's
  budget held back.
- Treating the lost case as "everything seen": a reply that arrived since would never be shown.

## Weakest premise
That an unreadable marks file is what the three installs hit. It is the one path found that matches "listed again in
full", but nothing in the reports proves it. Also found and NOT changed: an agent rename moves its records to the new
name while the marks file is keyed by the old one, so a renamed agent's first read starts from the 7-day window
(answered ones carry the mark). Rare; noted on the card.

## Would change my mind
A report with the read's output showing no "could not read" line and the comment listed with no answered mark.
