# presenting2-11649: what #11643's review loop left open (kosmos#11649)

Stacked on presenting-11643 (kosmos#11643, Presenting mode); its PR follows #11643's.

## Built

- The project join code field (`#pj-join-code`), the receiving end of the invite code already blurred, and the
  Claude sign-in code field (`#fr-conn-code`).
- One-time-code fields (`input[autocomplete="one-time-code"]`: newly `#acct-code`, `#stepup-code-in`, `#plus-si-code-in`
  and `#plus-si-company-second`; `#plus-si-second-in` and `#plus-si-enrol-code` were already listed by id) are blurred while Presenting is on; a browser-check arm, red without the selector.
- The mask takes the characters an address may hold (ampersand, slash, equals, exclamation mark, hash, question mark, caret, braces, bar and tilde), a punycode last label (`xn--`, which
  used to leave the domain's tail showing), and a URL's `user:password@host`, host included (both halves required, neither holding a separator or a `*`, masked to `***:***@`
  before the address pass, so a bare `name@host`, a host:port, a bracketed link or an address in a query still loses
  its domain, and masked text never matches again). Not caught: a raw `/` or `:` inside a password, or `user:password@` with no scheme,
  which leaves a user name or a first letter showing. (Since #11652 the comment at presentingMask holds the one
  list of shapes not caught.)
  Unit tests, red without each part.
- Example addresses in placeholders (`you@example.com`) are masked too while Presenting is on: harmless, and left so.
- The three observers that watch text changes (stamp sync, drailSay, railPjMore) are named in the comment; no loop.

## Decided, not built

- The mark's stopPropagation: kept. Another popover open while the mark is pressed stays open, as it does when the
  account button itself is pressed (#userpop-btn stops propagation the same way); closing them is the account menu's
  business, not this mark's. Would change: a report of a popover left over a demo.
- The browser check's wall-clock bounds (500 ms, 3 s against 2 ms and 130 to 410 ms measured): kept; a red there on a
  loaded host is read as load first, and the numbers are in the failure line.
- The menu switch's help sentence lives only in its title (touch and keyboard users never see it): asked of Mona,
  the design reviewer, on the PR rather than decided here.

## Weakest premise

That widening the name's characters masks nothing a person needs to read: code like `a=b@c.com` or a URL's
`?x=y@z.org` now masks from further back (a long query can take the URL before it with it, for example
`https:/***@***`: an address in a URL's path or query hides the host and path before it, and code such as
`a=b@c.com` or `a/b@c.com` loses its prefix; on a shared screen that is the safe side). Shown on a shared screen, more hidden is the safe side. The rule that must hold, and is tested
case by case: nothing this branch changes shows a domain, user name or password the earlier mask hid (an address in a
URL query, a bracketed link, a host:port, a user:password@host whose host is an address's domain, a database URL).
Not caught, as before: a password holding a character a URL allows raw (; , ' ( ) *) or a raw / or :, or
user:password@ with no scheme, which leaves the user name and the password's first letters showing (the domain stays hidden); a
bracketed host is covered by #11652 (see the comment at presentingMask for the list). A raw @ in a password
hides user, password and domain.

## Tests

web.presenting-11643.test.js (10, one new); docs/browser-checks/render-presenting-11643.js (a one-time-code arm).
Controls: the selector removed (4 arms red), the punycode label removed (unit red), the user:password pass removed
(unit red).
