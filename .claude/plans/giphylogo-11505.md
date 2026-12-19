# giphylogo-11505: GIPHY's mark and the creator's credit in the iPhone's /giphy preview

Card #11505, from Mona Lisa's design review of #11487 (12-18). It follows #11487 (merged 12-19), and the composer suite reads the computer's #10798 lines from the checkout's own `web/index.html`, which has them since main gained #10798.

## What it does

- **GIPHY's mark** in place of the words "Powered by GIPHY": the computer's two approved files (`.gif-mark-light`, `.gif-mark-dark` in web/index.html), copied byte for byte into the asset catalog as `GiphyMarkLight` and `GiphyMarkDark`. Each is drawn at the computer's size (120 by 25, and 120 by 16 with the computer's 5 pt pull left for its transparent margin). VoiceOver still reads "Powered by GIPHY".
- **The creator's credit**, "by <name>", under the picture, only when GIPHY names one. The name is read by the board's rule (`userOf` in engine/gifs.js): a letter or digit first, then letters, digits, `_` and `-`, at most 50, and no `__` or `-_`. Anything else is left out, never cleaned. The match must cover the whole name, since ICU's `$` (unlike the board's JavaScript) also matches before a final newline (round 1).
- **Send carries the creator** (`user` in the POST body), as the computer's does, so the board writes the credit into the sent message ("GIF: high five (by dana_k, Powered by GIPHY)"). Without it, an iPhone's GIF message carried no creator credit.

## Decided

- The sample GIF names `sample-creator`, an obviously made-up name, so the design shot shows the line.
- Rejected: drawing the mark from SVG. The computer ships GIPHY's PNG files, and one source of the artwork keeps the two alike.

## Checks

- Composer suite: `Giphy.user` (kept and refused names), `creatorLine`, the parser reading `user`, Send's body, and the computer's own creator line and Send body.
- Design shot `11478-giphy-preview`: the mark is found by its identifier and read as "Powered by GIPHY"; the creator line reads "by sample-creator". It goes to Mona Lisa before merge.
- Design shots `11478-giphy-preview-largest` and `-largest-typing` (Mona Lisa): the largest text size, light. Asserted (each later section adds what it asserts: the SE pictures section, then the 72 pt checks in the last section): the keyboard goes away as the card opens, the GIF, the credit and GIPHY's mark are in view below the header and above Send (above the scroll area's bottom when it opened scrolling), the line repeating the buttons is not drawn but VoiceOver still finds it, and with the keyboard back each button is 44 pt or more, below the header and above the box, the card is in its scrolling layout (which proves the scroll area's identifier, the in-view bound's anchor) and the GIF is 72 pt or more there, on every phone (see the last section).

## Mona Lisa's review of the SE pictures (12-19, m16800)

Light and dark at the ordinary size are approved as they are. At the largest text size on the iPhone SE, with the keyboard up, the card did not fit: the top of the card and most of the GIF went above the screen, the credit was cut to "by sample-crea...", and the box was hidden. The changes, all for the accessibility text sizes unless said:

- **The keyboard goes away as the preview opens** (`typeSize.isAccessibilitySize` in each conversation's /giphy step). Nothing needs typing then; a tap on the box brings it back.
- **When the card is still taller than its room** (the keyboard brought back), the first layout that fits is used: the usual one; then (added 12-19, below) the same with the heading capped; then a compact one (the mark beside a 76 pt GIF); then everything above the buttons scrolls and the buttons stay whole below it. The buttons are never the part that goes. Decided: the status line goes in the scrolling part, so the buttons need nothing below them.
- **The GIF is kept**, at its usual cap. Dropping it would have Send send a picture the person cannot see.
- **The buttons grow with the text:** the label has 4 pt above and below inside the 30 pt minimum, so the default sizes are unchanged (the minimum sets the height there; from about the xLarge size the label sets it, and the pill grows past 44) and large text stays off the pill's edge.
- **The credit wraps** (at every size; it only ever wrapped at the large ones).
- **"Showing a GIF for ..." is not drawn** at these sizes, since it repeats the buttons. VoiceOver keeps it: every line is announced from the card once, and this one stays as a one-point element. Any other line (an error, no result) is drawn.
- Decided: the GIF stays below "Only you can see this". Mona's fallback was to put it first if it were not in view with the keyboard away. The design shot asserts it is in view (below the header, above Send) on the SE at the largest size, so that test decides.

The design shot's largest-text pass measures all of it and keeps two pictures: as the card opens, and with the keyboard brought back. Asserted as the card opens: the keyboard is away; the GIF, the credit and GIPHY's mark are below the header and above Send (and above the scroll area's bottom if it opened scrolling); at the time, on a phone 700 pt or taller, that the card was not in its scrolling layout (later dropped, see the last section); "Showing a GIF for ..." is not drawn as text but is still there for VoiceOver. With the keyboard back: each button is 44 pt or more, below the header and above the box, and on a phone under 700 pt tall (an SE) the card is in its scrolling layout (later on every phone, see the last section). At the ordinary size the line is asserted drawn, the control for the largest size's "not drawn".

## Mona Lisa's review of the largest-size pictures (12-19, m16813)

The GIF in view above Send, the buttons and the wrapped layout are approved. As the card opened, the credit and GIPHY's mark were in the scrolling part below the GIF, out of view. Her ruling: cap "Only you can see this" at the first accessibility size, only when the card is too tall for the room, so the GIF, the credit and the mark show together; never cap the credit or the buttons (a very long creator name may still scroll). So the card then had three layouts (four from the next section), the first that fits is used: the usual one, the same with the heading capped, then the scrolling one (heading capped there too, which keeps it to one line with the keyboard back, and 12 pt between the scrolling part and Send so no text touches the button). The design shot now asserts that the credit and the mark are in view above Send as the card opens, and that the card opened whole, not scrolled (later dropped, see the last section). One new picture of the card as it opens closes her review.

## The SE run after the heading cap (12-19, Mona Lisa m16827)

The design shot failed on the SE at the largest size: as the card opened, the creator line ended 9 pt below Send's top, so the card was still scrolling, and GIPHY's mark was further down; with the heading capped the card was about 50 pt too tall. A 40 pt GIF was built and not run: Mona Lisa ruled it too small (someone at the largest text would send a picture they can hardly see). Her layout, built instead, before scrolling:

- GIPHY's mark beside the GIF, at its bottom right, not on its own line (about 33 pt). Beside the mark the GIF may be up to `Giphy.compactPictureWidth` (180 pt) wide, so a 16:9 GIF keeps 72 pt or more (the usual 4/3 width cap would have held it to about 57); only a wider one is held to that width, which leaves the mark its room on an SE (about 319 pt inside the card). Beside the mark the GIF's frame takes the picture's own shape (its height cap times its ratio, at most 180 pt wide, and only as tall as that width leaves it), so the picture is never drawn centred in a wider frame, apart from the mark, and the design shot's height check measures the picture.
- The GIF from 96 to 76 pt tall (`Giphy.compactPictureHeight`), never under 72.
- 6 pt between stacked buttons instead of 8.
- The credit keeps its own line under the GIF, at full size.

If that still does not fit, the card scrolls with the same compact top and a 72 pt GIF (`Giphy.scrollingPictureHeight`), and that ships; no further layout. Four layouts, the first that fits is used: usual; heading capped; compact; scrolling. The design shot asserts the GIF is at least 72 pt as the card opens and, on an SE, in the scrolling card with the keyboard back (the sample is 4:3), and that the GIF, the credit and the mark open in view above Send. A composer check covers a 16:9 GIF by the constants. The weakest premise is the 50 pt, read from one measurement; the design shot decides it.

## The SE run of the compact layout (12-19)

On the SE at the largest size the card still opens in the scrolling layout, but with the compact top every check before "opened whole" passed: the GIF in view below the header and above Send, at least 72 pt, and the credit and GIPHY's mark in view above Send. That is the case Mona Lisa ruled fine to ship (m16827: "let it scroll with the GIF at 72 and the credit in view, and the mark beside the GIF is in view too ... do not add another layout"). So "opened whole" was then asserted only on a phone 700 pt or taller (later dropped, see the next section); on an SE the in-view checks are what hold.

## The tall phone's run (12-19, run 50497783760)

The CI phone, taller than an SE, also opened the card scrolling at the largest size, and every in-view check before "opened whole" passed (the class stops at its first failure, so the checks above it all held): the GIF at least 72 pt, the credit and GIPHY's mark in view above Send. "A taller phone opens it whole" was this plan's own stand-in, never Mona Lisa's ask; her m16827 ruling (scrolling ships with those in view) is the standard, so "opened whole" is no longer asserted on any phone. With the keyboard back the card is asserted scrolling on every phone, with the GIF at 72 pt or more: the CI phone scrolls even with the keyboard away, and that check is what proves the scroll area's identifier, which the in-view bound relies on (round 19). The largest-size pictures are still kept, so she sees the tall phone's card. Weakest premise: that the summary's single failure was the first; it is, because DesignShotsUITests sets continueAfterFailure = false. The same run's testTheRatingAsk failure has not been seen on eleven other failed runs (four on main) and passed today on two other branches; it is watched on the next run, not explained.
