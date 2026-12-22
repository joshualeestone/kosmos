# presentingleft-11655 (kosmos#11655): Presenting leftovers from #11652

Branch stacks on presenting3-11652 (d5be6a1ec1), which stacks on presenting2-11649 and #11653 (Ice Cream Kitty's stack). It opens as a PR only after presenting3-11652 is on main, rebased onto main.

## Call
1. A new pass in `presentingMask`, after the ordinary address pass (and so after the URL pass): a name followed by `@[` and a bracket of hex digits, colons and dots (2 to 45 characters, with an optional `IPv6:` tag, either case; an IP literal or not, so `jo@[dead]` is taken too, which hides more and never less) becomes the first letter and `***@***`, bracket and any text run straight on after it included. That's the same shape the address pass gives. It runs after the URL pass, so `https://jo:pw@[::1]/x` stays the URL pass's (`***:***@***`), and no bracket is left for the new pass to match. The URL pass's bracket takes the `IPv6:` tag too, so a tagged URL host is masked whole rather than falling to the new pass.
2. The comment paragraphs for the URL pass and the new pass are rewrapped to even lines (117 columns at most). The not-caught list loses "an address on a bracketed IP literal is not masked at all" and now says an address on a bracket the mask cannot read (a zone id, an IPvFuture literal, out of bounds) still shows in full.
3. The #11652 plan's "15 tests (six for #11649 and #11652 ...)" now says three of the six carry #11652 cases (the tests named "#11649, #11652: ..." in the test file).

4. The split-address pass takes the same bracket after an @ with no name before it, as it already takes `@example.com`, so `see @[1.2.3.4]` and a second `@[::1]` after a masked address are hidden too.

## Rejected
- Folding the bracket into the address pass's domain alternative: that pass's domain needs a dot and a last label, and widening it changes what the split-address pass after it matches.

## Pass order
It runs after the ordinary address pass because its name may hold `/ ? = - . &`. Run before that pass, it started inside the domain of an address just before it, so `pat@example.com/jo@[::1]` showed `pat@`. The `/` and `?` assertions in the new test pin the order (the comma one does not depend on it).

## Weakest premise
Idempotency rests on `***` matching no pass: the output `j***@***` has no `[` after its `@` and no dotted domain. The mask-twice assertions in the new test pin this.

## Checks
- `web.presenting-11643.test.js`: one new test (16 in all). Its cases are v4, v6, the `IPv6:` tag and upper case, the URL control, the zone-id gap, a bare `@[` and mask-twice. Removing the new pass fails it (1 of 16).
