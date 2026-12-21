# presenting3-11652: what #11649's review loop left open

Card: kosmos#11652. Stacked on presenting2-11649 (kosmos#11649), which is stacked on presenting-11643 (kosmos#11643).
No PR until both merge; then rebase onto main.

## Built

- **The two Gemini paste fields are blurred while Presenting is on**: `#acct-gemini-sub-paste` (Settings) and
  `#fr-gemini-sub-paste` (first run), where a person pastes Google's sign-in code. Both ids join the
  `body.presenting :is(...)` list. The browser check reads both real fields (they are in the page's static HTML):
  blurred when on, `none` when off.
- **A bracketed IPv6 host** is taken by the user:password@host pass (`\[[0-9a-f:.]{2,45}\]` as a host), so
  `https://u:p@[::1]:80/` no longer shows its user name and password.
- **An upper-case punycode last label** (`XN--P1AI`) is matched in either case, in both address passes.
- **One list of the shapes not caught**: it lives in the comment at `presentingMask`; this plan does not repeat it.
- **The #11649 unit test is split by behaviour** (six tests), with the IPv6, upper-case punycode and upper-case
  scheme cases added.

## Decided, not built

- File names such as `src/img/logo@2x.png` mask from the start of the path. That hides more and shows nothing
  new; accepted.

## Weakest premise

That `[0-9a-f:.]` (case-insensitive) is enough for a bracketed host. A zone id (`[fe80::1%25en0]`) or an IPvFuture
literal is not taken and falls through as before: no worse than #11649, not better.

## Tests and controls

- `web.presenting-11643.test.js`: 15 tests (six for #11649 and #11652).
- `docs/browser-checks/render-presenting-11643.js`: the Gemini arm, on and off.
- Controls: C34 both Gemini ids removed (browser arm red), C35 the IPv6 host alternative removed (unit red),
  C36 `xn--` back to lower case only (unit red).
