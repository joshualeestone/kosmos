# linkport-12083: Android's links sheet keeps a link's port, as the iPhone does (kosmos#12083)

## Finished looks like
On Android a table message's Links sheet names `https://x.example:8443/a` as "x.example:8443", in the TalkBack label
("Open link to x.example:8443") and in the row's host line, as the iPhone names it. A port case in
`test-support/linkwords-12082-cases.json` passes on both phones.

## Change
- `ChatMarkdown.linkHost(url)` is `LinkPreview.hostOf(url) ?: url`. hostOf is already Android's copy of the iPhone's
  `Board.linkHost` (its own comment says so: user info dropped, an IPv6 host without brackets, a port read as a number),
  and the preview card's site line already uses it. The old java.net.URI path dropped the port, and gave an IPv6 host
  with brackets where the iPhone gives none.
- ChatMarkdownTest: the underscore-host case keeps its port; user info, IPv6 and a zero-padded port pinned.
- Shared case "a port stays with the host".

## Stacked
Branched from linkwords-12082 (PR #12084), which adds the shared case file. Rebased onto main once #12084 merges; no PR
until then.

## Decided
- Reuse hostOf rather than add the port to the URI path: one rule on Android for "the site a link opens", the one already
  written to match the iPhone.
- Rejected: dropping the port on the iPhone instead (the port is part of where a link goes; a reader should hear it).

## Weakest premise
That nothing on Android depends on linkHost dropping the port. Its callers are the sheet's label, the sheet row's host
line (ChatScreen) and linkWords' address test; the preview card's siteLine already used hostOf and is untouched (grep of android/).

## Verify
- ChatMarkdownTest, ChatTableLinksTest, the full Android unit suite; the iPhone logic suite (the shared case).
