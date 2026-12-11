# What's New opens at most once a week (#10848)

Kosmos can update every day, and "Kosmos has been updated to ..." opened over the page after each update.

1. **At most one window in seven days.** The board keeps the time the last one opened in `seen-version.json`.
2. **Nothing is lost in between.** A version that arrives within the week opens nothing. Its highlights are kept in the same
   file and shown in the next window, beside that version's own: every version's first item before any second one, newest
   first, five at most, each title once. "See everything that changed" still leads to the rest.
3. **A version with nothing to tell opens nothing**, as today, also when a window is due.
4. A rollback drops what was kept of the versions it went back from.

The window looks as it did. The rule is in `engine/whatsnew.js` (`offer`, `seenNext`); the page only says whether it opened.

Rejected: a small line in the header. The header already has the line about an update, and that would be a third message
beside it, not one less. Rejected: a built file with a week of highlights; the release would have to know when each
person last looked.

Weakest point: the first design (#3955, 2026-09-26) asked for the window after each update, when updates were rarer. Seven
days is one number (`WINDOW_EVERY_MS`); 0 brings the old way back.

Not covered: the news of a version on which no page was opened at all, as before.
