# sbadgetidy-12095: store badges, three NITs from #12054

Card: kosmos#12095 (follow-up to #12049 / PR #12054).

## Done when
- No `.vh` span inside `#sbadge`: each link's aria-label already carries "(opens in your browser)", and an aria-label
  replaces the content as the accessible name, so the spans were never read. named-controls reads aria-label first
  (docs/browser-checks/named-controls.js), so the two links keep distinct names.
- `sbadgeInit` removes #10934's old key `kosmos.storeBadge.closedAt` on every launch (phone included, before the phone
  return), in a try so blocked storage still shows the pair. The new key is untouched.
- The card's third item ("a comment says the close keeps the time") was not in the code as worded: the words are a test
  title, and they are true (the close stores Date.now()). The header now says only its presence is read. Nothing else.

## Tests
- web.storebadge-10934.test.js: a new test for the old key's removal (desktop, phone, with a close stored, and blocked
  storage as the control), and the markup test now asserts no `class="vh"`. Against main's page both fail (measured).
- render-storebadge-10934.js: the old-key arm also reads the key back as gone.

## Weakest premise
That no other check counts a hidden "(opens in your browser)" inside every new-tab link. Searched: web.receipt-5153
pins its own link only; web.phone-notify-718 asserts rel on its own links; no page-wide guard found.
