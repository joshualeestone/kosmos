# linkwords-12082: the links list reads each link's own words (kosmos#12082)

## Finished looks like
On Android (a table message's Links sheet, tablelinks-8046) and on the iPhone (a message's Links list, #10605), each entry
reads the link's own words when it has them: "Open link 17 to github.com: release notes". A link with no words of its own
(a bare address, or words that are only the address) keeps today's wording, "Open link 17 to github.com". One shared case
file, `test-support/linkwords-12082-cases.json`, holds the wording rule's cases; the Android JVM test and the iPhone logic
suite both read it. Card item 3 (TalkBack and VoiceOver on a device, screenshots) needs a device and is parked for one.

## The rule (the same on both phones)
- The words are the link's text: `[release notes](url)` gives "release notes". Emphasis marks inside are not words
  (`[**Release** notes](u)` gives "Release notes"): Android reads the words through `Chat.spans` (its bubble draws link
  words raw, marks and all; the label is cleaner than the drawing), the iPhone takes the drawn characters of the link's
  runs. The address test runs on the words as typed first, so a bare address is never read as Markdown (review 1:
  `__init__.py` became bold "init.py" on Android).
- Runs of whitespace become one space; the words are trimmed.
- No words when they are empty, or are only the address: equal, ignoring case, to the url (as given or with its
  percent-encoding read back, since the iPhone's bare-address URL comes back encoded), or to it without its scheme, a
  leading "www." or a trailing "/", or to the host (with or without "www.").
- Cut to 60 Unicode scalars (code points) then "\u2026", counted the same on both phones (Kotlin code points, Swift
  unicodeScalars), so the cases file can pin a cut.
- The label: "Open link" + (" N" when more than one) + " to <host>" + (": <words>" when words).

## Change
- Android `ChatMarkdown`: `MessageLink(url, words)`, `tableMessageLinkItems(s)` (cached like `tableMessageLinks`, which
  now maps it), `linkWords(shown, url)`, `linkLabels(links)`; `linkActionLabels(urls)` stays (no words). The links plumbing
  in ChatScreen (LocalOpenLinks, the sheet state, `linksAction`, `CopyMenu(links)`, `TableLinks`) carries MessageLink.
- iPhone `Board`: `linkWords(_:url:)`, `linkItems(in:)` (URL and drawn words per link, from the runs),
  `linkChoices(items:)`; `linkChoices(_ urls:)` stays (no words); `messageLinkChoices` and the table's cell
  links pass words. The preview card's address has no words (its title is the page's, which a page can make up).

## Decided
- Words go after the host, not between the number and the host as the card proposed. Review 1 showed why: words are
  the message writer's, so `[notes, to github.com](https://evil.example)` read "Open link, notes, to github.com, to
  evil.example", and on Android the sheet's label is all TalkBack says. With the host in a fixed place straight after
  the number, the first "to" is always the real site.
- Words that are only the address are dropped, so a bare-address table reads exactly as today.
- Cap 60: long enough for a title, short enough that 20 entries can be skimmed.
- Rejected: reading the words instead of the host (the host is the safety check on where the link goes); a new setting.
- Android's site name drops a port and the iPhone's keeps it (pre-existing, linkHost on each); no port case is shared,
  and that gap is its own card.
- `[a](u)[b](u)` (the same address twice in a row) is one entry on the iPhone, whose runs merge, and two on Android: a
  pre-existing count split, not shared as a case.

## Weakest premise
That Android's `Chat.spans` and the iPhone's AttributedString draw the same words for a link. The shared cases pin the
common shapes (plain, bold inside, bare address, www, trailing slash, long, same site many times); exotic Markdown inside
link words could still differ.

## Verify
- Shared cases on both phones; the existing link-name tests keep their cases, with the labels moved to the new wording where a link has words; Android ChatMarkdownTest and ChatTableLinksTest; iPhone
  main logic suite (no simulator: LogicTests run as a macOS program) and the iOS 16 typecheck through the queue.
- Device read with TalkBack and VoiceOver: parked needs-device.
