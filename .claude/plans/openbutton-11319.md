# openbutton-11319: Android, the words on "Open my Kosmos" are readable on the gold button

## Why
kosmos#11319. `SignInTheme` recolours every link on the Kosmos+ page brown, and the Open my Kosmos button is a link
(`a.addr.open`), so its words are brown on gold: 2.76 to 1 in an emulator screenshot, where 4.5 is the usual minimum.

## What changes
The link rule becomes `a:not(.addr)`. The button then keeps the page's own colour, `--accent-ink`, which this file
already sets to a dark brown for exactly that use. One test.

- Rejected: a second rule that colours the button. It would copy a colour the page already reads from `--accent-ink`.
- `.addr` and not `.open`: `.addr` is only ever that button, while `.open` is also a plain link in the computers list.

## Weakest part
The class name belongs to the page, in another repo. If it is renamed there, the button goes brown again and this test,
which reads only the app's stylesheet, stays green.

## Done when
- The unit test passes, and fails with the old rule.
- An emulator screenshot of the real page shows the button at 4.5 to 1 or more, and plain links still brown.
