# tappic-10932: a tap on a picture changes it (kosmos#10932)

## Finished looks like
On an agent's page and on your own profile in Settings, a tap on the picture opens the same picker as "Change picture", and the picture chosen that way is saved and shown, at desktop and phone size. Where the button is disabled (an untied or withdrawn agent), a tap on the picture opens nothing.

## Why
Josh 12-12, on his phone: "we're trying to click it and it's not allowing us to change the avatar", for a new agent's default picture and for his own. Measured on a throwaway board at phone size (Chromium Pixel 7, WebKit iPhone 14): neither picture had a click handler; only the buttons opened the picker, and the agent's button is not on its page as it opens (it is in the Profile section).

## The change (web/index.html)
- The agent page's `.detail-av` click: if the page has an agent, its "Change picture" is live and no swarm cluster stands in for the picture, it shows the Profile section with detailGo (which keeps the page; openDetail would rebuild it and drop typed instructions) and clicks the button, so the button's own rules and messages apply.
- `#you-face` click: clicks "Change picture" beside it.
- A pointer cursor on both while live; the default cursor on a disabled agent's or a swarm's picture.
- Not focusable, no role: the buttons stay the keyboard and VoiceOver way, and #you-face keeps its aria-hidden ruling.

## Test
render-avatar-4038.js gains the arms: on April's page opened on Talk, a click on her face shows Profile, opens the picker, saves, and the picture reaches the page; a withdrawn and an untied agent's face open nothing; your face in Settings opens your picker and saves. Against main's page the three positive arms fail (measured), the rest pass.

## Not explained, not in scope
Josh's restart made it work. Neither candidate (the agent shown untied in a long-lived window, or an editor left half-open) was reproduced; the card says so.

## Weakest premise
That a programmatic .click() on the button, from a tap on the picture, keeps the user activation the file picker needs in every engine. Measured in Chromium and WebKit through Playwright (real taps at phone size); not measured in the Mac app's own web view or on a real iPhone.
