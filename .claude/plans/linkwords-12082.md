# linkwords-12082: the links list reads each link's own words (kosmos#12082)

## Finished looks like
On Android (a table message's Links sheet, tablelinks-8046) and on the iPhone (a message's Links list, #10605), each entry
reads the link's own words when it has them: "Open link 17, release notes, to github.com". A link with no words of its own
(a bare address, or words that are only the address) keeps today's wording, "Open link 17 to github.com". One shared case
file, `test-support/linkwords-12082-cases.json`, holds the wording rule's cases; the Android JVM test and the iPhone logic
suite both read it. Card item 3 (TalkBack and VoiceOver on a device, screenshots) needs a device and is parked for one.

## The rule (the same on both phones)
- The words are the link's text as drawn: `[release notes](url)` gives "release notes". Emphasis marks inside are not
  words (`[**Release** notes](u)` gives "Release notes"): Android reads the words through `Chat.spans`, the iPhone takes
  the drawn characters of the link's runs.
- Runs of whitespace become one space; the words are trimmed.
- No words when they are empty, or are only the address: equal, ignoring case, to the url, or to it without its scheme,
  a leading "www." or a trailing "/", or to the host (with or without "www.").
- Cut to 60 Unicode scalars (code points) then "\u2026", counted the same on both phones (Kotlin code points, Swift
  unicodeScalars), so the cases file can pin a cut.
- The label: "Open link" + (" N" when more than one) + (", <words>," when words) + " to <host>".

## Change
- Android `ChatMarkdown`: `MessageLink(url, words)`, `tableMessageLinkItems(s)` (cached like `tableMessageLinks`, which
  now maps it), `linkWords(shown, url)`, `linkLabels(links)`; `linkActionLabels(urls)` stays (no words). The links plumbing
  in ChatScreen (LocalOpenLinks, the sheet state, `linksAction`, `CopyMenu(links)`, `TableLinks`) carries MessageLink.
- iPhone `Board`: `linkWords(_:url:)`, `messageLinkItems(in:)` (URL and drawn words per link, from the runs),
  `linkChoices(_:[(URL, String?)])`; `linkChoices(_ urls:)` stays (no words); `messageLinkChoices` and the table's cell
  links pass words. The preview card's address has no words (its title is the page's, which a page can make up).

## Decided
- Words go between the number and the host, not after the host: the number still leads (a reader hears where they are in
  the list first), and the host stays last as the one thing a page cannot make up.
- Words that are only the address are dropped, so a bare-address table reads exactly as today.
- Cap 60: long enough for a title, short enough that 20 entries can be skimmed.
- Rejected: reading the words instead of the host (the host is the safety check on where the link goes); a new setting.

## Weakest premise
That Android's `Chat.spans` and the iPhone's AttributedString draw the same words for a link. The shared cases pin the
common shapes (plain, bold inside, bare address, www, trailing slash, long, same site many times); exotic Markdown inside
link words could still differ.

## Verify
- Shared cases on both phones; existing link-name tests unchanged; Android ChatMarkdownTest and ChatTableLinksTest; iPhone
  main logic suite (no simulator: LogicTests run as a macOS program) and the iOS 16 typecheck through the queue.
- Device read with TalkBack and VoiceOver: parked needs-device.
