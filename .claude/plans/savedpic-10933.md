# savedpic-10933: confirm a saved picture with the picture itself, once it has landed (kosmos#10933)

Built on tappic-10932 (#10932), which it needs merged first.

## Finished looks like
After the picture editor's Save, for your own picture (Settings) and an agent's (its Profile section):
- while the upload is out, the line under "Change picture" says "Saving your picture…" / "Saving the picture…";
- once the board has the picture AND the page has read it back, byte for byte the bytes sent, and it decoded, the line shows that picture, small and round, beside "Your new picture is saved." / "April's new picture is saved.";
- if the board refused it, the line says "The picture was not saved: <why>. Choose it again to try once more.", with no picture, and the old picture stays;
- if it was sent but could not be read back as sent, the line says so and shows no picture: it is never confirmed on the upload's answer alone;
- the line stays until it is replaced, is announced (role=status), and is brought into view.

## Josh / Splinter
Josh 12-12 16:55: "when you update a user profile avatar and you hit Save, you get a better confirmation that that image was saved." Splinter: a confirmation the person cannot miss, showing the NEW picture itself, only after the save has really landed (read back, not on click), a plain error if not, same for an agent's picture; my call on the form.

## The change (web/index.html)
- pictureLanded(url, sent): fetch the picture's own address with cache: no-store, compare the bytes with what was sent (the board stores and serves them unchanged: engine/store.js saveAvatar, engine/you.js savePicture write them as sent; the agent's GET route streams the file, yours sends it whole), and answer a blob: address of those bytes once an Image decoded them; null otherwise.
- pictureSaid(msg, src, words, note, failed, seq): writes only for the latest turn on the line; writes the row (picture + words, with #4885's community note after the words when it applies), the refusal sentence, or the could-not-read-back sentence; revokes the last blob address; scrolls into view.
- The agent and you upload handlers call them; #d-msg gains role=status (#you-msg has it).
- CSS .picsaved: a 44 pt round picture beside the words.

## Test (docs/browser-checks/render-avatar-4038.js)
Existing "Saved." assertions now read the new words. New arms: in-flight words with no picture (the PUT held 1.5 s); then the words and the red picture in the row, as a blob of the read-back bytes; read back as other bytes (window.fetch answers the picture's address with the earlier green; the page's service worker answers its picture GETs, which a route never sees) is never confirmed; a refused agent save (400) says why and keeps the old picture; your own: the yellow picture in the row, in view (at desktop size); a refused save (400, the route's own words) says why. Also: a dropped connection is said in plain words; of two saves in a row with the first slower, the later one's confirmation stands.
Against main's page (no #10932, no #10933), measured: every #10933 arm that reads the new line or the read-back fails; "keeps the picture it had" passes there too (a regression guard); your own picture's arms do not run there (main's face opens no picker).

## Weakest premise
That the board serves the stored bytes unchanged at the bare address. True today for both routes (read in server.js); a future resize or re-encode on GET would make every save read as "could not read it back". That failure is loud (every save says so), not silent, and the check would go red.

## Not covered
Phone size measured by hand only (the check runs at desktop size). The Mac app's web view not measured.

## Review 1 (opus, blind)
- No blocker. The byte comparison holds on both routes; the service worker passes a cors fetch straight through and never caches it; through Kosmos+ the page's fetch wrapper adds the board-page header, and the relay does not re-encode (read, not run live).
- WARNING taken: a dropped connection (TypeError) or an unreadable answer (SyntaxError) on the agent path gets plain words, as yours already did.
- WARNING taken: each save on a line takes a turn (pictureSaveTurn); only the latest may write the line, so a slower earlier save never overwrites a later one's answer. Arm added.
- WARNING taken: the read-back gives up after 20 s, so "Saving..." is never left up.
- NITs taken: the comment and this plan say the agent's route streams and yours sends whole; the refused-save fixture uses the route's own words and status; two labels no longer claim more than they measure.
- NITs kept: "Choose it again" after "no agent by that name" (the page never sends one); blob addresses on the remove and switch paths are revoked at the next save (one per line at most); a throw after a successful PUT of your picture would say "not saved" (paintYou and refreshYou do not throw on their own).

## Review 2 (sonnet, blind)
- No blocker. WARNING taken: overlapping saves reached the board in arrival order, so a slow first upload could land last and the board keep it while the line confirmed the second. Now the saves on a line are sent one at a time in the order made (pictureQueue: a save waits for the one before it to be answered). Arm added: the board itself ends on the confirmed picture; red with the queue taken out (measured).
- WARNING kept, written down: save on A, save on B, back to A before A answers: A's answer is dropped (a later turn exists), so A's line stays blank; A's picture shows on its page.
- NITs taken: a removal takes a turn, so a save still answering never writes over "Picture removed."; the timeout comment says the request is timed, not the decode; "the connection dropped" only when no answer came (a null body or a code error no longer reads as a dropped connection); an empty refusal falls back to "Kosmos could not save it"; on your picture, a throw after the board took it says it could not be shown, not "not saved".
- NITs kept: no arm for the #4885 community note's composition (read correct); the "keeps the picture it had" arm passes on main too (a regression guard); a stub restore runs only if its arm reaches it.
- Weakest premise added: a PUT that never answers holds the line's later saves until the browser gives it up.

## Review 3 (opus, blind)
- No blocker. The queue is released on every path in both handlers (fitPicture throwing, the PUT, the agent switch, an unreadable body); no deadlock; "Saving..." is written before the wait.
- WARNING taken: a removal joins the queue too, so a save made before it reaches the board before it (it took a turn, but could overtake a waiting save). A failed DELETE on the agent's page says "That picture could not be removed." as before.
- NITs taken: the browser's own decode error becomes "Kosmos could not read that picture"; an unreadable body on a taken picture is not "not saved"; an empty refusal word falls back; the two-saves arm waits for the answer, not a fixed 5 s; this plan's "fails on main" sentence and pictureSaid's signature corrected.
- NIT kept: a save started for agent A takes a turn on the shared line even when the page has moved to B, so B's own pending answer is dropped (B's picture still shows on its page).
- Arm added for the removal: a removal pressed during a save waits for it; the board ends with no picture (404) and the line says "Picture removed.". With the removal's queue taken out, the board ends with the picture (200) under "Picture removed." (measured red). The arm's first form read the board before the held upload landed and passed both ways; it now reads after.

## Review 4 (sonnet, blind, whole branch): converged
- No blocker, no warning. Both remove handlers write the right words on every path; your remove keeps paintYou before refreshYou (server.youpic-10842.test.js 7/7).
- NIT taken: "the connection dropped" only when the upload was tried and got no answer; any failure before it (fitPicture) reads "Kosmos could not read that picture"; the SyntaxError branch, dead since the body read stopped throwing, removed.
- NITs kept: no arm for a failed DELETE or for your own remove during a save (the agent's is measured, same code shape); two timing margins (1 s and 2.7 s) on a slow runner, where a miss weakens an arm, never passes it falsely.

## Surface gate
Beyond #10932's four (carried by its commits): render-unread-edge-3743 and render-agentdm-3414 list the generic token `msg`, which this change uses as a variable name. Both run green on this branch (72 and 40 pass).

## Validation 1: five source-text pins, all now met (two by changing the pinned tests, three by changing the code)
- browser-checks-teardown-guard-6022: the check's three held-PUT route handlers now answer inside a try (abort in the catch), as the guard requires.
- web.api-routes-3957: pictureLanded takes the caller's fetch (`ask`), so each read-back's URL is written out at its call site, not a variable (the unread-URL ceiling is unchanged).
- web.avatarver-2762: the avatar-URL pin 15 -> 17, for the two read-back fetches (no render: the line shows a blob of the bytes read).
- web.community-picture-4885: the fitPicture-before-PUT pin follows the PUT into its queue-releasing try; the community note pin follows the sentence into the confirmation (and pins its composition, which had no arm).

## Review 5 (opus, blind, whole branch)
- No blocker. Pins not loosened (the fitPicture-before-PUT pin is tighter); the read-back's signal is passed by both callers.
- WARNING taken: when the read-back fails, the could-not-show-you sentence keeps #4885's community note.
- WARNING taken: on the agent's page, a throw after the board took the picture says it could not be shown, not "not saved" (as your own picture already did).
- NITs taken: the 2762 message counts 13 fetch lines (one is /api/avatars); this plan's validation heading.
- NITs kept: d-remove leaves the last blob address until the next save (one per line); no arm for the 20 s timeout.
