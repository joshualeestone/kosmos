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
- pictureSaid(msg, src, words, note, failed): writes the row (picture + words, with #4885's community note after the words when it applies), the refusal sentence, or the could-not-read-back sentence; revokes the last blob address; scrolls into view.
- The agent and you upload handlers call them; #d-msg gains role=status (#you-msg has it).
- CSS .picsaved: a 44 pt round picture beside the words.

## Test (docs/browser-checks/render-avatar-4038.js)
Existing "Saved." assertions now read the new words. New arms: in-flight words with no picture (the PUT held 1.5 s); then the words and the red picture in the row, as a blob of the read-back bytes; read back as other bytes (window.fetch answers the picture's address with the earlier green; the page's service worker answers its picture GETs, which a route never sees) is never confirmed; a refused agent save (400) says why and keeps the old picture; your own: the yellow picture in the row, in view (at desktop size); a refused save (400, the route's own words) says why. Also: a dropped connection is said in plain words; of two saves in a row with the first slower, the later one's confirmation stands.
Against main's page (no #10932, no #10933): every #10933 arm fails (measured).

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
