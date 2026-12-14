# noticeretry-11088: a phone notice that shows plain says why, and tries again

Card: kosmos#11088 (Josh, 2026-12-14 07:59: "They should show the actual message."). Measurements are on the card
(issuecomment-7701621301).

## What finished looks like

- When the extension's request for a notice's words gets no answer at all (a transport error or a timeout), or a
  gateway's 502, 503 or 504 on the way, it tries
  again, at most three tries within 18 seconds, so the picture still has its time inside the 30 iOS gives.
- A retry says which try it is (`try=2`), and the board's log line says so ("..., on try 2; answered them").
- When the phone cannot ask about a push (no session kept, a session for another computer, no answer after every try,
  iOS's time limit, an answer too big, a status that is not the board's, or an answer it could not read), it keeps a
  short record on the phone: the push's id, the reason, an optional number (the URL error or the status), and the
  computer it came from. No words. At most five for each computer and twenty in all, newest kept, so one
  computer's pushes never crowd out another's.
- The next ask to that SAME computer carries the record (`missed=`, JSON). The board logs one line per entry, with the
  id's six-character ref and kind (never the id), the reason and the number. Entries for another computer are never
  sent to this one.
- A record is removed from the phone only when the board's answer says it read all of it (`missedRead`, a count of the
  entries it read, logged or refused), so an older board, a gateway or a sign-in page never clears it, and one entry the
  board refuses never pins the rest. A keychain the extension cannot read is never written over.
- Accepted: the record is a read-change-write on one keychain item, locked only within one extension process, so two
  notices handled at once can lose one entry; a try whose answer was lost resends its entries, which the board logs
  again, and so does an ask whose answer was too big. These cost a log line, never a notice.
- At iOS's time limit, where no time is left, the record is written after the notice is handed over. Every other
  record is written before, inside the 30 seconds, where a keychain write is far shorter than the time left.
- Unit tests: the try schedule, the record (add, cap, per-computer query, removal), the request's query; the board's
  parsing of `try` and `missed` (refusing anything else) and its log lines.

## Why

The 07:58 notice: Apple delivered it and the phone never asked. Nothing reached the relay, so the board could
not answer. The extension tries once today, and it leaves no trace when it fails, so "iOS did not run it", "no
session" and "the request failed on the phone" cannot be told apart. The record separates them. If a miss is
followed by an ask that carries no record of it, iOS did not run the extension (or it died before writing).

## Decided

- First try 10 s (was one 15 s try), then wait 1 s, then 2 s; a try needs at least 2 s left. A board answers in about
  a second (p50 1.0 s, p99 5.7 s from push to ask over 1440 asks), and it waits at most 3 s for the icon count.
- Retry only when there was no HTTP answer, or a gateway's 502, 503 or 504 (not the board's own). A 404 is the board's answer ("no words for that") and is not retried.
- The record lives in the shared keychain group the app and the extension already share (no new entitlement; an app
  group would need a provisioning change). Its own account, so it never touches the session item.
- Rejected: words in the push (the design never puts words through the coordinator and Apple); a second push from the
  coordinator; rewriting delivered notices from the app later (iOS cannot edit a delivered notice, and a re-post
  would alert again).

## Weakest premise

That the 07:58 miss was a request that failed on the phone. If iOS did not run the extension at all, the retry
changes nothing for that case. The record is what will tell us, and it arrives only with an iPhone build.

## iPhone only

The extension changes arrive with an iPhone build. The board's log lines arrive with the next desktop release; an
older phone sends neither parameter, and an older board ignores both.
