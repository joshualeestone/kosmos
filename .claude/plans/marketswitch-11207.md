# marketswitch-11207: the marketplace switch in Settings

Card: kosmos#11207. Turning the marketplace on needs a terminal command today; a person who never opens one cannot reach it.

## What changes
- `web/index.html`: Settings > Advanced gets a Marketplace box with one switch, "Open the marketplace when I press New Agent". It reads and writes `/api/marketplace-setting`, the route `kosmos marketplace on|off|status` uses. No new route, file or default.
- New Agent already reads the setting each time it opens, so a save needs nothing else.

## Decisions
- **Advanced, not Automation.** Automation is for things Kosmos does by itself. Advanced holds the switches that change which screens you see (Engineering mode, New look). Rejected: a section of its own, too much for one switch.
- **The words name no default.** Whether it starts on in 0.8.62 is Josh's call (#11111, PR #11117), so the same words are true either way.
- **A damaged saved choice shows Off, with a line saying how to repair it** (#4332's rule): the marketplace really is off then, as the command says. No answer at all hides the switch, never a false Off.
- **The words say what turning it off loses** (Splinter, 12-15): New Agent asks what to create and lists fewer ready-made teams and agents (engine/catalogue.js holds back the marketplace's single agents and its teams with their work planned). Shortened 12-19 for kosmos#11471, where New Agent itself opens the marketplace.
- A refused save says so and leaves the switch where it was.

## Weakest premise
That a person looks in Advanced for it. Moving the box is a cut and paste if the design review says otherwise.

## Tests
- `web.marketplace-switch-11207.test.js`: the page's own functions (positions, damaged, unread, save, refused save, no answer at all, a read overtaking a save).
- `docs/browser-checks/render-marketplace-10403.js`, chromium and webkit: switched on in Settings, New Agent opens the marketplace; off again, the Team card opens the Team step.
- `mobile-shots.js` screen `settings-marketplace` for the pictures.
