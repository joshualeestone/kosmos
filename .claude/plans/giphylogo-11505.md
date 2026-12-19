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
- Design shot `11478-giphy-preview-largest` (Mona Lisa, 12-18): the same at the largest text size, light, where the buttons stack. It is photographed, not asserted to fit: the picture on the iPhone SE decides whether the GIF has to shrink there (never the buttons).
