# phonesign-11654: the phone remote shows that Presenting is on

Card: kosmos#11654. Stacks on PR #11653 (presenting-11643, head 23a9985d40); rebased onto main once that merges.

## Why

The board's red Presenting mark sits beside the account menu and opens it. The phone remote (html.kremote) hides the
account menu, so #11643 hides the mark there too, and the phone shows the state only in Settings. Mona Lisa's design
call on PR #11653: a sign on the phone that shows the state and cannot be pressed.

## Change

- `web/index.html`
  - A `<span class="presenting-sign" id="presenting-sign">` beside the mark in the header: the word "Presenting" and a
    visually hidden " is on" (`.vh`), with no role and no aria-label, so it reads "Presenting is on" as text (Mona
    Lisa's review). A span, so it takes no focus and has no press action.
  - CSS, rules of their own (not inside the `body.presenting` mask list, which Kitty's follow-ups also extend): hidden by
    default; shown while `body.presenting` by a rule inside the phone layout's media block, beside the rule that hides
    the mark there, so exactly one of the two shows. `html.kremote` alone is any Kosmos+ remote, a computer's browser
    included; the phone remote is kremote AND the phone width and touch of that block. The same red and shape as the mark.
  - The kremote comment that says the phone shows Presenting only in Settings is updated.
- `docs/browser-checks/render-presenting-11643.js`: one arm at the END of the arm list (Kitty's follow-ups add arms
  before it), on a 390 phone remote: the sign shows while on, reads "Presenting is on", is not focusable and is
  not a button or link (no role, no aria-label), has the mark's computed red, ink, type, padding and shape (the look is
  copied by hand, so this is what keeps the two in step), and the mark is hidden at the same moment; turning Presenting off hides it again. Controls: a
  Kosmos+ remote (kremote) at 1280, a narrow kremote window with no touch, and a local board at 1280 keep the mark and
  show no sign while on. A phone held sideways (844x390, touch; Chromium, which emulates a mobile viewport) shows the
  sign, as the media block's landscape half says.

## Not in this card

Any change to the mark, the masking, or Settings.

## Checks

The Presenting browser check (Chromium and WebKit), screenshots of the phone header on and off in light and dark, the
web page tests that read index.html, and the full validation.
