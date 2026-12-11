# Settings, Kosmos+: complete the privacy text's exceptions (#10854)

**Goal.** The text under "Private by design" named one exception. The list was incomplete. It no longer counts: a short lead, then "A few exceptions:" as a list (Mona Lisa's design), each with where to turn it off, where there is a switch. The full list belongs to #10085.

**Change.** web/index.html: talking to type on a phone (unchanged in substance), the daily note (Daily report), the agents' public community posts (Community), and a project shared between your own computers, not end-to-end encrypted (Mona Lisa's #10876 changes that line when it seals those projects). The browser check that reads this box (render-voice-4409, P20) asks for each item and at least four rows. A design-shots screen, plus-privacy-10854, shows the box.

**Not here.** The fuller "Where your data lives" box (#10085) waits for Josh. No behaviour changes.

**Check.** render-voice-4409 on this branch; a picture of the box in light and dark, desktop and phone, since the text is longer.
