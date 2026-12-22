# presenting3-11652: what #11649's review loop left open

Card: kosmos#11652. Stacked on presenting2-11649 (kosmos#11649), which is stacked on presenting-11643 (kosmos#11643).
No PR until both merge; then rebase onto main.

## Built

- **The two Gemini paste fields are blurred while Presenting is on**: `#acct-gemini-sub-paste` (Settings) and
  `#fr-gemini-sub-paste` (first run), where a person pastes Google's sign-in code. Both ids join the
  `body.presenting :is(...)` list. The browser check reads both real fields (they are in the page's static HTML):
  blurred when on, `none` when off.
- **A bracketed IPv6 host** is taken by the user:password@host pass (`\[[0-9a-f:.]{2,45}\]` as a host), so
  `https://u:p@[::1]:80/` no longer shows its user name and password; text run straight on after the bracket goes
  with it. The class is looser than IPv6: a bracket of
  hex letters alone (`[deadbeef]`) is masked too, which only hides more.
- **An upper-case punycode last label** (`XN--P1AI`) is matched in either case, in both address passes.
- **The whole invitation** (`#fedinv-whole`), the read-only text shown when copying an invitation is refused,
  which holds the single-use code: blurred, with a browser-check arm on and off.
- **The first-run scan preview** (`.fr-scanpreview`), which the board fills with a found CLAUDE.md's text (it can
  hold a key): blurred, with a browser-check arm on and off (a probe with the page's class, since the preview is
  built only when a file is found).
- **This computer's restore code** (`#plus-restore-code`), filled by the board for a company admin: blurred, with a
  browser-check arm on and off. A unit assertion holds the scan preview's builder to the class the check probes.
- **One list of the shapes not caught**: it lives in the comment at `presentingMask`; this plan does not repeat it,
  and the #11649 plan now points there instead of its own list.
- **The #11649 unit test is split by behaviour** (six tests), with the IPv6, upper-case punycode and upper-case
  scheme cases added.

## Decided, not built

- Free-text fields a person types configuration into (`#acct-qwen-url`, `#pol-url`, `#import-text`,
  `#d-skill-body`) are not blurred. A credential can be typed there, but blurring them hides what the person is
  working with while they work; Presenting is for what the board shows, and these hold only what the presenter
  types. Revisit if one is ever filled by the board itself.
  Checked 12-21: the board only reads `#acct-qwen-url` and only clears `#pol-url`; neither is filled from saved
  settings.

- File names such as `src/img/logo@2x.png` mask from the start of the path. That hides more and shows nothing
  new; accepted.

## Weakest premise

That `[0-9a-f:.]` (case-insensitive) is enough for a bracketed host. The shapes it does not take are in the comment's
not-caught list; they behave as on #11649.

And that the probes stand in for the real fields: the scan preview and the whole invitation are checked by their
class or id on an element the check adds or reads while hidden, so the check proves the CSS rule applies, not that the
board still builds the element with that class. A rename in the builder would not turn it red.

## Tests and controls

- `web.presenting-11643.test.js`: 15 tests (six for #11649, three of which also carry #11652 cases; each no-show case is also masked twice).
- `docs/browser-checks/render-presenting-11643.js`: the Gemini arm and the whole-invitation arm, each on and off.
- Controls: C34 both Gemini ids removed (browser arm red), C35 the IPv6 host alternative removed (unit red),
  C36 `xn--` back to lower case only (unit red), C37 `#fedinv-whole` removed (browser arm red), C38 the run-on
  class after the bracket removed (unit red), C39 `.fr-scanpreview` removed (browser arm red),
  C40 `#plus-restore-code` removed (browser arm red).
