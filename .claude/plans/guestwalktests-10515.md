# guestwalktests-10515: kosmos#10515 items 2 and 3 (tests only)

## Why
#10506 (the owner's label for a guest, invited_as) left two test gaps:
- Copy on an outside row was checked only by a regex over msgCopyText's source.
- X_JOINED_FALLBACK in web/index.html must equal the joining side's fallback in server.js, and only a comment said so.

## Calls
- Item 2: a C7 arm in docs/browser-checks/render-msgref-4631.js, beside C4 (an outside row's Copy). It draws two labelled rows with the page's own pjRoomRow (a guest who gave a name, and one with the page's X_JOINED_FALLBACK), asserts where the label is drawn in each (the name, and the explanation line: the control), and asserts msgCopyText returns the words alone. Rejected: a new browser-check file (one more hosted-Mac job while #9889 is open); a jsdom node test (the repo has no DOM library).
- The source-regex test stays: it runs in the node suite on every commit, the browser check only in the browser-checks job and at cuts. msg-ext-as is added to the check's surface line so a page change to it selects the check too.
- Item 3: a node test in web.invitedas-guestwalk.test.js reads both strings from source and asserts they are equal, with a control that xWho keys on that exact string. Mutant-tested: changing the server's string turns it red.
- Not here: item 1 and the block-toast follow-up change ios/ and start iPhone jobs; they are their own slice, paced per #9889.

## Weakest premise
The server-side regex is tied to the shape of one line in server.js; a reshaped line fails the test with "not found", which is loud, not silent.
