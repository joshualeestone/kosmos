# wnband-11107: "Get Kosmos on iPhone" band in every What's New box (kosmos#11107)

Josh picked B, the band (Splinter relayed 2026-12-14 15:07): a band across the whole bottom edge of the
update box, apart from each release's notes, with Apple's official badge and the real store link. Same
on Mac and Windows. Leave room for Google Play's badge beside Apple's once Android is in the box.
Rides 0.8.62.

## Finished means
- Every What's New box, whatever the release's highlights (Mac, Windows, one item, none), ends in the band,
  below "See everything that changed", reaching the box's sides and bottom at 1280 and 393 px.
- The badge is the page's own wnBadge (WN_APP_STORE link, black/white artwork by theme), inside
  `.wn-stores`, where a second store badge fits beside it with the words keeping their width.
- Tab: X, (an item's badge), See everything, the band's badge, X.
- A check fails if a box has no band: docs/browser-checks/render-whatsnew-iphone-band-11107.js (gated,
  README row) and web.whatsnew-iphone-band-11107.test.js (fast suite), each with a control that removes it.

## Calls made
- The band is in WN_HTML (markup), not a highlight, so no release file can leave it out. Rejected: a
  pool item each release (a release could drop it, and it would look like one of that release's notes).
- No Google Play badge now (Splinter: leave the space). The slot is `.wn-stores`, flex with a 10 px gap.
- The band reaches the edges through the box's padding as variables (--wn-px, --wn-pb), set again in
  the 560 px rule, so the narrow window's smaller padding moves the band too.
- A pool item with the App Store badge (#10681) would show the badge twice beside the band. The only one
  shipped in 0.8.57; web.whatsnew-iphone-band-11107.test.js fails if the committed pool gains a pending one.
  The same test reads the built web/whats-new.json, so a hand edit is caught too. The engine and the pool tool
  still accept the badge (#10681's own tests); retiring it there, or dropping the tile's badge in wnOpen, changes
  #10681's behaviour and is left out of this PR. The #10681 design shot now shows both, and says so.
- Weakest premise: room for Google Play is measured with a 135 px stand-in, not Google's artwork.
