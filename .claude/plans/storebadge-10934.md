# storebadge-10934: Apple's App Store badge on the desktop app, and the live store badges in Settings > Kosmos+

**Card:** kosmos#10934 (Josh 12-12 16:56, and 17:12 for the Settings part).

**Finished means:** on a desktop window wide enough for a side column, Apple's unmodified App Store badge sits at the bottom
left and links to the listing; an X on hover or focus hides it for 30 days. It never shows in the iPhone app, on a phone or
touch screen, below 1160 px, or with My Agents folded. Settings > Kosmos+ shows the App Store and Google Play badges live
(each store's own artwork, linking to its listing) with no "Coming soon", and hides them inside the iPhone app.

## Steps
- [x] `.sbadge` element, CSS beside `.wn-badge` (the dark swap shared), `sbadgeInit` / `sbadgeClose` /
      `sbadgeClosedRecently` after `whatsNewCheck()`; close kept in localStorage `kosmos.storeBadge.closedAt` for 30 days.
- [x] Shows only where the corner is free: `@media (max-width: 1159px), (hover: none)`, `html.kapptabs`,
      `body.myagents-folded`; My Agents' list gets bottom room.
- [x] Settings > Kosmos+: the two greyed spans become badge links; Google's `en_badge_web_generic.png` added unmodified as
      `web/icons/google-play-badge.png` with an allowlisted route in server.js; links set by `plusStoresPaint` (no address
      in the pane's markup, web.plus-route and web.plus-tab); sentence rewritten; ribbon CSS removed; hidden under kapptabs.
- [x] Tests: `web.storebadge-10934.test.js` (8), server.test.js icon route, `web.plus-connect-5787.test.js` rewritten.
- [x] Browser checks: new `render-storebadge-10934.js` (listed in README and gated.txt), `render-plus-panel-3829.js`
      updated, and every surface-matched check run on the branch (trailers).
- [x] Design shots: home, agent-chat, plus-connected at desktop and iPhone 15, light and dark.
