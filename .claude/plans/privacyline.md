# Settings, Kosmos+: complete the privacy text's exceptions (#10854)

**Goal.** The text under "Private by design" named one exception. The list was incomplete.

**Change.** One sentence in web/index.html: talking to type on a phone (unchanged), a project shared only between your own computers, and where the daily report is turned off. The browser check that reads this line (render-voice-4409, P20) now asks for all three, and that "one exception" is gone.

**Not here.** The fuller "Where your data lives" box (#10085) waits for Josh. No behaviour changes.

**Check.** render-voice-4409 on this branch; a picture of the box in light and dark, desktop and phone, since the text is longer.
