# tappic-10932: a tap on a picture changes it (kosmos#10932)

## Finished looks like
On an agent's page and on your own profile in Settings, a tap on the picture opens the same picker as "Change picture", and the picture chosen that way is saved and shown, at desktop and phone size (the browser check runs at desktop size; phone size was measured by hand by tap, Chromium Pixel 7 and WebKit iPhone 14). Where the button is disabled (an untied or withdrawn agent), a tap on the picture opens nothing.

## Why
Josh 12-12, on his phone: "we're trying to click it and it's not allowing us to change the avatar", for a new agent's default picture and for his own. Measured on a throwaway board at phone size (Chromium Pixel 7, WebKit iPhone 14): neither picture had a click handler; only the buttons opened the picker, and the agent's button is not on its page as it opens (it is in the Profile section).

## The change (web/index.html)
- The agent page's `.detail-av` click: if the page has an agent, its "Change picture" is live and no swarm cluster stands in for the picture, it clicks the button, so the button's own rules apply. The page stays where it is while the picker is open; when a picture is chosen (the input's change, which a cancelled picker never fires) it shows the Profile section with detailGo (which keeps the page; openDetail would rebuild it and drop typed instructions), where the button's "Saved." or error lands.
- `#you-face` click: clicks "Change picture" beside it.
- A pointer cursor on both while live; the default cursor on a disabled agent's or a swarm's picture.
- Not focusable, no role: the buttons stay the keyboard and VoiceOver way, and #you-face keeps its aria-hidden ruling.

## Test
render-avatar-4038.js gains the arms: on April's page opened on Talk, a click on her face shows Profile, opens the picker, saves, and the picture reaches the page; a withdrawn and an untied agent's face open nothing; your face in Settings opens your picker and saves. Against main's page (measured, the branch's check run there): the three arms that click a picture and need a picker fail (her picker opens; it opens with the page left on her conversation; your picker opens); the arms after a chosen picture are not reached there; the withdrawn and untied arms pass, as they do on main.

## Not explained, not in scope
Josh's restart made it work. Neither candidate (the agent shown untied in a long-lived window, or an editor left half-open) was reproduced; the card says so.

## Weakest premise
That a programmatic .click() on the button, from a tap on the picture, keeps the user activation the file picker needs in every engine. Measured in Chromium and WebKit through Playwright (real taps at phone size); not measured in the Mac app's own web view or on a real iPhone.

## Review 1 (opus, blind)
- WARNING taken: a tap on the small picture in a conversation moved the page to Profile even if the picker was then cancelled. Now the page moves only once a picture is chosen.
- WARNING taken with it: detailGo's focus (and its keyboard ring) now follows a chosen picture, not a bare tap.
- WARNING kept, written down: the withdrawn and untied arms pass on main too (a disabled button opens nothing); they guard a later handler that skips the button. The check's header says so.
- NIT taken: the handler's comment says the disabled guard only keeps such a page from moving.
- Not measured: that a cancelled picker leaves the page on its section. Reasoned from the change event, which a cancel does not fire; Playwright cannot cancel a file chooser.

## Review 2 (sonnet, blind, whole branch)
- No blocker. Listener order checked: the upload's handler runs first and captures its agent and the editor's opener before the new listener moves the section; the editor's own focus wins.
- WARNING kept, written down: after a face tap, the editor returns focus to what was focused before (perhaps in the section now hidden). Only a pointer reaches the face (not focusable; the faces stay out of the accessibility tree), and the button's path is unchanged.
- NIT taken: a cancelled picker now clears the flag (`cancel` on the input) rather than the comment calling a stale flag harmless.
- NIT taken: a comment says the agent page has one picture element.
- NIT kept: a second choice the editor drops while one is open still shows Profile; the editor is a full-screen sheet, so the page behind it is not seen until it closes.

## Review 3 (opus, blind, whole branch)
- No blocker. No existing test asserts a click on either picture does nothing (web.you-face-1183, web.avatar-crop-surfaces-3117, render-dm-chatfirst-718 checked).
- WARNING taken: the `cancel` listener from review 2 is removed. In the Mac app a second tap while the picker is open is refused, and WebKit reports the refusal as `cancel`, which cleared the flag while the first picker stayed open (so Profile never showed). A flag left set acts only when Profile is hidden, which the button's own path never is.
- NIT taken: the arm "stays on her conversation" now needs the picker open, so it fails on main as the other positive arms do.
- NIT taken: the check's header and this plan say the check runs at desktop size and phone size was measured by hand.
- NIT taken: the comment no longer states that a cancelled picker fires `cancel` unqualified.

## Review 4 (sonnet, blind, whole branch): converged
- No blocker. Traced every way #d-file's change can fire (the button, its label, the face tap; nothing dispatches it in code; a cleared value fires none; the Mac app's refused second panel sets no files): a leftover flag meets a change only while Profile shows, where it moves nothing.
- WARNING taken: the comment marks the Mac-app `cancel` refusal as reasoned, not measured.
- NIT taken: this plan states which arms fail on main, as measured.
- NITs kept: the withdrawn and untied arms cannot catch a misfiring flag (they pass on main too); the pointer cursor shows before an agent is open (no agent, no click effect); phone size and the Mac app's activation are measured by hand or not at all (the weakest premise above).

## Surface gate
Four checks read ids this change touches. Run on the branch: render-dm-sideways-3969 (83 pass), render-swarm-ui-3564 (116 pass), render-avatar-crop-6722 (66 pass), all rc 0. render-detail-signedout-8662 needs the driver's rich board and was not run here; it shares only the `panel-detail` token (this change adds a click on the picture inside it, not on the signed-out note or the Model section it reads). CI's browser-check selection runs it.
