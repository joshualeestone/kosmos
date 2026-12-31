# sbadgex-12049: centre the X on the desktop board's App Store badge (kosmos#12049)

## Problem
Josh, 12-31: the dismiss X on the App Store badge was not centred in its circle. The X was the `&times;` text glyph,
whose ink does not sit at the centre of its line box, so it read as high and to one side.

## Change
1. web/index.html `.sbadge-x`: the text layout (font, line-height, text-align) is replaced by `display: grid;
   place-items: center`, so the child is centred by layout.
2. The glyph is replaced by a 10 px inline SVG cross (two stroked diagonals, stroke currentColor, aria-hidden,
   focusable false). `.sbadge-x svg` is display block and pointer-events none, so a click on the cross is a click on
   the button.
3. docs/browser-checks/render-storebadge-10934.js: the drawn path's box centre is within 0.5 px of the button's both ways,
   with a control that the same measure on the path moved 3 px reads off-centre.
4. web.storebadge-10934.test.js: the markup assertion expects the SVG cross in the button and no `&times;`.

## Not done here
- The Settings page store badges have no X and are untouched.
