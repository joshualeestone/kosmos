# kosmos#10681: What's New "Now available on iPhone" with Apple's App Store badge

Josh 2026-12-10 18:39 (via Splinter): GO on the mockup ("looks great"). Build it through the normal gate; it merges
after Baron's hold and ships with the next release (0.8.57; 0.8.56's freeze left it out).

## Finished looks like
The next release's What's New window leads with "Now available on iPhone", with Apple's own "Download on the App Store"
badge (black on light, white on dark, 40 px) linking to the App Store listing, on Mac and Windows (What's New never
opens on a phone, kosmos#7839; a narrow window wraps the badge under the words).
It comes from the What's New pool like every other highlight, and the cut's own check accepts it.

## Calls
- The highlight names a badge ("badge": "app-store"); the page owns the URL (WN_APP_STORE). A file can name a badge but
  never send a reader anywhere. engine/whatsnew.js BADGES lists the badges the page draws; any other fails the file
  closed (no window), as an unknown icon does.
- tools/whats-new-pool.js carries `badge` from the pool into the built file (choose, and the pending check).
- Pool entry rank 1, since 0.8.57, untagged (every platform: the iPhone app is for Mac and Windows people alike). Built
  web/whats-new.json for 0.8.57 with the tool (no hand edit), as feature PRs after a cut do (wn-10598).
- The mockup's code is kept as built (the wide leading tile, the narrow-window wrap, the badge route of two files).
- The design-shots screen now opens the committed file rather than a hand-made list.

## The App Store address
https://apps.apple.com/us/app/kosmos-ai-agent-manager/id6824041543, checked 2026-12-10 19:15 CST: Apple's lookup
(itunes.apple.com/lookup?id=6824041543) returns "Kosmos: AI Agent Manager", bundle io.kosmos.app, which is
KOSMOS_BUNDLE_ID in ios/Signing.xcconfig; the address answers 200 with that title, and the region-free form redirects
to it. No test can see a wrong id (every test reads the page's constant), so a change to it needs the same lookup.

## Rejected
- A URL in the highlights file: the file is release wording, and a link there is a place a typo or a bad edit sends
  people. The page constant is reviewed code.

## Weakest premise
Rank 1 assumes Josh wants it first in the window. The mockup showed it first and he said go; if he wants it lower,
it is one number in the pool and a rebuild.

## What would change it
Josh asking for it on one platform only (then a "platforms" tag), or for the badge in the iPhone app (which never shows
What's New, kosmos#7839).

## Tests
web.whatsnew-badge-10681.test.js: the page link and its constant, both SVGs and the route, the badge rule with a
control, the pool carrying the badge with a no-badge control, and the committed file leading with the item.
