package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.Chat
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

/** kosmos#8046 slice 3: the native chat's pure logic, pinned to the iPhone's (ios/LogicTests "native chat" cases). */
class ChatLogicTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val cookie = "abc.DEF-123_x"
    private val utc = TimeZone.getTimeZone("UTC")
    private val json = "application/json"

    private fun ms(iso: String) = Agents.isoDate(iso)!!

    // MARK: requests

    @Test fun threadRequestCarriesTheMacSessionAndSameOrigin() {
        val r = Chat.threadRequest(mac, "dana", cookie, tail = 30)!!
        assertEquals("GET", r.method)
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/thread?tail=30", r.url)
        assertEquals("same-origin", r.headers["Sec-Fetch-Site"])
        assertEquals("__Host-kosmos_tunnel_session=$cookie", r.headers["Cookie"])
        assertEquals("application/json", r.headers["Accept"])
        assertNull(r.headers["If-None-Match"])
    }

    @Test fun threadRequestCapsTailAndNamesTheTag() {
        assertTrue(Chat.threadRequest(mac, "dana", cookie, tail = 999)!!.url.endsWith("?tail=200"))
        assertTrue(Chat.threadRequest(mac, "dana", cookie, tail = 0)!!.url.endsWith("?tail=1"))
        val r = Chat.threadRequest(mac, "dana", cookie, tag = "W/\"7\"")!!
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/thread", r.url)
        assertEquals("W/\"7\"", r.headers["If-None-Match"])
    }

    @Test fun noRequestForARefusedNameOrNoSession() {
        assertNull(Chat.threadRequest(mac, "Dana", cookie))
        assertNull(Chat.threadRequest(mac, "../x", cookie))
        assertNull(Chat.threadRequest(mac, "dana", null))
        assertNull(Chat.threadRequest(mac, "dana", "bad cookie;"))
        assertNull(Chat.sendRequest(mac, "dana", null, "hi"))
        assertNull(Chat.seenRequest(mac, "-x", cookie))
    }

    @Test fun threadAskFirstPageThenWholeWindowThenTag() {
        assertEquals(30 to null, Chat.threadAsk(fullRead = false, showing = false, tag = "t"))
        assertEquals(null to null, Chat.threadAsk(fullRead = false, showing = true, tag = "t"))
        assertEquals(null to "t", Chat.threadAsk(fullRead = true, showing = true, tag = "t"))
    }

    @Test fun sendRequestTrimsAndRefusesBlankOrTooLong() {
        val r = Chat.sendRequest(mac, "dana", cookie, "  hello\n")!!
        assertEquals("POST", r.method)
        assertEquals(mapOf("text" to "hello"), r.body)
        assertEquals("application/json", r.headers["Content-Type"])
        assertNull(Chat.sendRequest(mac, "dana", cookie, " \n\t "))
        assertNull(Chat.sendRequest(mac, "dana", cookie, "a".repeat(10_001)))
        assertTrue(Chat.sendRequest(mac, "dana", cookie, "a".repeat(10_000)) != null)
    }

    @Test fun theLimitCountsUtf16AfterFoldingWhitespace() {
        // An emoji is two UTF-16 units, as the board counts it.
        assertFalse(Chat.fitsBoard("😀".repeat(5_001)))
        assertTrue(Chat.fitsBoard("😀".repeat(5_000)))
        // Runs of whitespace count as one space.
        assertTrue(Chat.fitsBoard("a" + " ".repeat(20_000) + "b"))
        assertEquals("This message is too long to send. Shorten it or send it in two.", Chat.sendBlocked("a".repeat(10_001)))
        assertNull(Chat.sendBlocked("   "))
        assertNull(Chat.sendBlocked("hi"))
    }

    @Test fun aDenyOnlyPermissionMustBeWellFormedLikeTheIPhones() {
        assertNotNull(Chat.parseDenyOnly(mapOf("n" to 2, "label" to "No", "asked" to "Run it?")))
        assertNotNull(Chat.parseDenyOnly(mapOf("n" to 2.0, "label" to "No", "asked" to "Run it?")))
        assertNull(Chat.parseDenyOnly(emptyMap<String, Any>()))
        assertNull(Chat.parseDenyOnly(false))
        assertNull(Chat.parseDenyOnly(mapOf("n" to 10, "label" to "No", "asked" to "Run it?")))
        assertNull(Chat.parseDenyOnly(mapOf("n" to 2, "label" to "", "asked" to "Run it?")))
        assertNull(Chat.parseDenyOnly(mapOf("n" to 1.5, "label" to "No", "asked" to "Run it?")))
    }

    @Test fun newestAtIsTheNewestByDateNotTheLastListed() {
        val rows = Chat.parseRows(listOf(mapOf("at" to "2026-12-05T10:00:05Z", "text" to "b"),
            mapOf("at" to "2026-12-05T09:00:00Z", "text" to "a", "kind" to "kosmos")))
        assertEquals("2026-12-05T10:00:05Z", Chat.newestAt(rows))
    }

    @Test fun aBareUrlEndsAtANoBreakSpaceAsOnADevice() {
        assertEquals(listOf("https://example.com/a"), Chat.links("see https://example.com/a\u00A0now"))
    }

    @Test fun noBreakSpacesFoldLikeTheBoardsWhitespace() {
        assertEquals("a b", Chat.sameWords("a\u00A0\u00A0b"))
        assertFalse(Chat.fitsBoard("\u00A0\u2003"))
        assertNull(Chat.sendBlocked("\u00A0"))
    }

    @Test fun retryRequestSendsTheRowsWordsAndItsAt() {
        val r = Chat.retryRequest(mac, "dana", cookie, "hello  there", "2026-12-05T10:00:00.000Z")!!
        assertEquals(mapOf("text" to "hello  there", "retry_of" to "2026-12-05T10:00:00.000Z"), r.body)
        assertNull(Chat.retryRequest(mac, "dana", cookie, "x", ""))
    }

    // MARK: reading

    private fun row(vararg kv: Pair<String, Any?>) = mapOf(*kv)

    @Test fun whoSaidIt() {
        val rows = Chat.parseRows(listOf(
            row("at" to "2026-12-05T10:00:00Z", "text" to "hi"),
            row("at" to "2026-12-05T10:01:00Z", "text" to "hello", "from" to "dana"),
            row("at" to "2026-12-05T10:02:00Z", "text" to "Dana started", "kind" to "kosmos"),
            row("text" to "Can I?", "kind" to "question"),
            row("at" to "2026-12-05T10:03:00Z"),
        ))
        assertEquals(listOf(Chat.Who.PERSON, Chat.Who.AGENT, Chat.Who.KOSMOS, Chat.Who.AGENT), rows.map { it.who })
        assertEquals(Chat.WayThrough.QUESTION, rows[3].wayThrough)
    }

    @Test fun idsAreStableAndDistinctForRowsSharingATime() {
        val rows = Chat.parseRows(listOf(
            row("at" to "t", "text" to "a"), row("at" to "t", "text" to "b"), row("id" to "m1", "text" to "c"),
        ))
        assertEquals(listOf("t||#0", "t||#1", "id|m1#0"), rows.map { it.id })
    }

    @Test fun deliveryWordsUnderThePersonsRows() {
        fun d(state: String, extra: Map<String, Any?> = emptyMap()) =
            Chat.parseRows(listOf(row("at" to "2026-12-05T10:00:00Z", "text" to "x", "delivery" to mapOf("state" to state) + extra)))[0]
        assertNull(d("placed").notSent)
        // kosmos#11466: a held message (Kosmos sends it by itself) shows nothing under it, neither words nor reason, even
        // with the Mac's reason and a stuck note on it; the person's other states keep theirs.
        val held = d("held", mapOf("held" to true, "heldFor" to "input", "retryable" to true,
            "because" to "held: its input box holds text not yet sent; Kosmos sends it once the box is clear"))
        assertNull(held.notSent)
        assertNull(held.because)
        assertFalse(held.canSendAgain)
        assertNull(d("held", mapOf("stuck" to "a menu is up")).notSent)
        assertNull(d("held", mapOf("heldFor" to "signin", "because" to "it is signed out")).notSent)
        assertNull(d("held", mapOf("behind" to true, "because" to "held: it still has messages kept")).because)
        assertNull(d("held", mapOf("heldBy" to "limit", "because" to "held: it is out of usage; Kosmos sends it after the reset")).because)
        // Never delivered: the Mac turns it into could_not after a day, and that says so as any failure does.
        val dropped = d("could_not", mapOf("because" to "Kosmos kept it for a day and could not type it"))
        assertEquals("Message failed to deliver", dropped.notSent)
        assertEquals("Kosmos kept it for a day and could not type it", dropped.because)
        assertEquals("Not confirmed", d("unconfirmed").notSent)
        assertEquals("Message failed to deliver", d("could_not").notSent)
        assertEquals("Not sent", d("could_not", mapOf("duplicateOf" to "y")).notSent)
        val failed = d("could_not", mapOf("because" to "dana is not running", "retryable" to true))
        assertEquals("dana is not running", failed.because)
        assertTrue(failed.canSendAgain)
        assertFalse(d("could_not", mapOf("retryable" to false)).canSendAgain)
        // An agent's row never carries the person's delivery words.
        assertNull(Chat.parseRows(listOf(row("text" to "x", "from" to "dana", "delivery" to mapOf("state" to "held"))))[0].notSent)
    }

    @Test fun aRowWithAWireOrAReplyCannotBeSentAgain() {
        val base = mapOf("at" to "2026-12-05T10:00:00Z", "text" to "x", "delivery" to mapOf("state" to "could_not", "retryable" to true))
        assertFalse(Chat.parseRows(listOf(base + ("wire" to "menu")))[0].canSendAgain)
        assertFalse(Chat.parseRows(listOf(base + ("replyTo" to "2026-12-05T09:00:00Z")))[0].canSendAgain)
        assertFalse(Chat.parseRows(listOf(base + ("attachments" to listOf("f1"))))[0].canSendAgain)
        // A draft with files reads as a draft, and is still never sent again (the iPhone's attachments.isEmpty); a plain
        // draft-free row is the control.
        assertTrue(Chat.parseRows(listOf(base))[0].canSendAgain)
        val draftWithFiles = Chat.parseRows(listOf(base + ("draft" to true) + ("attachments" to listOf("f1"))))[0]
        assertEquals(Chat.WayThrough.DRAFT, draftWithFiles.wayThrough)
        assertFalse(draftWithFiles.canSendAgain)
    }

    @Test fun readingAnAnswer() {
        val got = Chat.readThread(BoardReply(200, mapOf("messages" to listOf(row("text" to "hi")), "olderCount" to 4), contentType = json, etag = "e1"))
        assertTrue(got is Chat.ThreadRead.Got)
        got as Chat.ThreadRead.Got
        assertEquals(4, got.thread.olderCount)
        assertEquals("e1", got.etag)
        assertEquals(Chat.ThreadRead.Unchanged, Chat.readThread(BoardReply(304, null)))
        assertEquals(Chat.ThreadRead.SignedOut, Chat.readThread(BoardReply(401, null)))
        assertEquals(Chat.ThreadRead.SignedOut, Chat.readThread(BoardReply(200, null, contentType = "text/html; charset=utf-8")))
        assertEquals(Chat.ThreadRead.NoAnswer, Chat.readThread(BoardReply(502, mapOf("error" to "bad gateway"))))
        assertEquals(Chat.ThreadRead.NoAnswer, Chat.readThread(BoardReply(0, null)))
        assertEquals(Chat.ThreadRead.Refused("No such agent"), Chat.readThread(BoardReply(404, mapOf("error" to "No such agent"), contentType = json)))
        assertEquals(Chat.ThreadRead.Refused("Its history is unreadable"), Chat.readThread(BoardReply(200,
            mapOf("historyUnfilable" to true, "historyBecause" to "Its history is unreadable", "messages" to emptyList<Any>()), contentType = json)))
    }

    // MARK: layout

    @Test fun runsTimesAndDayLines() {
        val rows = Chat.parseRows(listOf(
            row("at" to "2026-12-04T09:00:00Z", "text" to "a"),
            row("at" to "2026-12-05T09:00:00Z", "text" to "b"),
            row("at" to "2026-12-05T09:01:00Z", "text" to "c"),
            row("at" to "2026-12-05T09:02:00Z", "text" to "d", "from" to "dana"),
            row("at" to "2026-12-05T09:03:00Z", "text" to "Dana stopped", "kind" to "kosmos"),
            row("at" to "2026-12-05T09:04:00Z", "text" to "e", "from" to "dana"),
        ))
        val items = Chat.items(rows, now = ms("2026-12-05T12:00:00Z"), zone = utc)
        val shape = items.map {
            when (it) {
                is Chat.Item.Day -> "day:" + it.label
                is Chat.Item.Message -> it.row.text + (if (it.firstOfRun) "<" else "") + (if (it.lastOfRun) ">" else "")
            }
        }
        assertEquals(listOf("day:Yesterday", "a<>", "day:Today", "b<", "c>", "d<>", "Dana stopped<>", "e<>"), shape)
    }

    @Test fun dayLineWording() {
        val now = ms("2026-12-05T12:00:00Z")
        assertEquals("Today", Chat.dayLine(ms("2026-12-05T00:00:00Z"), now, utc))
        assertEquals("Yesterday", Chat.dayLine(ms("2026-12-04T23:59:00Z"), now, utc))
        assertEquals("Wednesday 2 December", Chat.dayLine(ms("2026-12-02T10:00:00Z"), now, utc))
        assertEquals("Friday 5 December 2025", Chat.dayLine(ms("2025-12-05T10:00:00Z"), now, utc))
        // Yesterday across a new year.
        assertEquals("Yesterday", Chat.dayLine(ms("2026-12-31T10:00:00Z"), ms("2027-01-01T10:00:00Z"), utc))
    }

    // MARK: sending

    @Test fun whatASendsAnswerMeans() {
        fun r(state: String, recorded: Boolean, extra: Map<String, Any?> = emptyMap()) = Chat.sendResult(BoardReply(200,
            mapOf("delivery" to mapOf("state" to state, "at" to "A") + extra, "recorded" to recorded), contentType = json))
        assertEquals(Chat.SendResult.Kept("A"), r("placed", true))
        // kosmos#11466: a held send is kept as a sent one is, with no note.
        assertEquals(Chat.SendResult.Kept("A"), r("held", true, mapOf("held" to true, "because" to "held: it is out of usage")))
        assertEquals(Chat.PendingState.Kept("A"), Chat.pendingState(r("held", true)))
        assertEquals(Chat.SendResult.KeptUndelivered("A", "Not confirmed"), r("unconfirmed", true))
        assertEquals(Chat.SendResult.KeptUndelivered("A", "Message failed to deliver"), r("could_not", true))
        assertEquals(Chat.SendResult.KeptUndelivered("A", "Not sent"), r("could_not", true, mapOf("duplicateOf" to "B")))
        assertEquals(Chat.SendResult.Taken, r("placed", false))
        assertEquals(Chat.SendResult.Unconfirmed, r("unconfirmed", false))
        assertEquals(Chat.SendResult.Refused("not running"), r("could_not", false, mapOf("because" to "not running")))
        assertEquals(Chat.SendResult.NoAnswer, Chat.sendResult(BoardReply(500, mapOf("error" to "x"))))
        assertEquals(Chat.SendResult.NoAnswer, Chat.sendResult(BoardReply(0, null)))
        assertEquals(Chat.SendResult.Refused("Too long"), Chat.sendResult(BoardReply(400, mapOf("error" to "Too long"), contentType = json)))
        // Iteration 4 review: a 2xx with no delivery state may have been taken, so it is not confirmed, never failed.
        assertEquals(Chat.SendResult.Unconfirmed, Chat.sendResult(BoardReply(200, mapOf("ok" to true), contentType = json)))
        assertEquals(Chat.SendResult.Unconfirmed, Chat.sendResult(BoardReply(204, null)))
    }

    private fun thread(vararg rows: Map<String, Any?>) = Chat.Thread(Chat.parseRows(rows.toList()), 0)

    @Test fun aKeptSendSettlesByItsAt() {
        val p = Chat.Pending("p1", "hi", ms("2026-12-05T10:00:00Z"), Chat.PendingState.Kept("2026-12-05T10:00:01.000Z"))
        assertEquals(listOf(p), Chat.settled(listOf(p), thread(row("at" to "2026-12-05T10:00:02.000Z", "text" to "hi"))))
        assertTrue(Chat.settled(listOf(p), thread(row("at" to "2026-12-05T10:00:01.000Z", "text" to "other words"))).isEmpty())
    }

    @Test fun aTakenSendSettlesBySameWordsWithinAMinute() {
        val sent = ms("2026-12-05T10:00:00Z")
        val p = Chat.Pending("p1", "hello   there", sent, Chat.PendingState.Taken)
        assertTrue(Chat.settled(listOf(p), thread(row("at" to "2026-12-05T09:59:30Z", "text" to "hello there"))).isEmpty())
        assertEquals(1, Chat.settled(listOf(p), thread(row("at" to "2026-12-05T09:58:00Z", "text" to "hello there"))).size)
        // The agent's words never settle the person's send.
        assertEquals(1, Chat.settled(listOf(p), thread(row("at" to "2026-12-05T10:00:01Z", "text" to "hello there", "from" to "dana"))).size)
    }

    @Test fun eachRowSettlesOneSendAndAtMatchesComeFirst() {
        val sent = ms("2026-12-05T10:00:00Z")
        val kept = Chat.Pending("p1", "ok", sent, Chat.PendingState.Kept("2026-12-05T10:00:05Z"))
        val taken = Chat.Pending("p2", "ok", sent, Chat.PendingState.Taken)
        val left = Chat.settled(listOf(taken, kept), thread(row("at" to "2026-12-05T10:00:05Z", "text" to "ok")))
        assertEquals(listOf("p2"), left.map { it.id })
    }

    @Test fun aSendingOrRefusedMessageStays() {
        val sent = ms("2026-12-05T10:00:00Z")
        val sending = Chat.Pending("p1", "ok", sent)
        val refused = Chat.Pending("p2", "ok", sent, Chat.PendingState.Failed("not running"))
        val t = thread(row("at" to "2026-12-05T10:00:05Z", "text" to "ok"))
        assertEquals(2, Chat.settled(listOf(sending, refused), t).size)
        // No answer at all: it may have arrived, and the same words clear it.
        assertTrue(Chat.settled(listOf(Chat.Pending("p3", "ok", sent, Chat.PendingState.Failed(null))), t).isEmpty())
    }

    @Test fun aRowMustBeNewerThanWhatWasShownAtSending() {
        val p = Chat.Pending("p1", "ok", ms("2026-12-05T10:00:00Z"), Chat.PendingState.Taken, after = "2026-12-05T10:00:00Z")
        // An earlier "ok" never stands in for this one; but a newer row that is not it means it was never written down.
        assertEquals(1, Chat.settled(listOf(p), thread(row("at" to "2026-12-05T10:00:00Z", "text" to "ok"))).size)
        assertTrue(Chat.settled(listOf(p), thread(row("at" to "2026-12-05T10:00:09Z", "text" to "ok"))).isEmpty())
        assertTrue(Chat.settled(listOf(p), thread(row("at" to "2026-12-05T10:00:09Z", "text" to "later", "from" to "dana"))).isEmpty())
        val unconfirmed = p.copy(state = Chat.PendingState.Unconfirmed)
        assertEquals(1, Chat.settled(listOf(unconfirmed), thread(row("at" to "2026-12-05T10:00:09Z", "text" to "later", "from" to "dana"))).size)
    }

    @Test fun notSentLine() {
        assertEquals("Not sent. Tap to try again." to true, Chat.notSentLine(true, "Dana"))
        assertEquals("Not sent. Dana isn't running on your computer." to false, Chat.notSentLine(false, "Dana"))
    }

    // MARK: the failed line

    private val failedRow = Chat.parseRows(listOf(row("at" to "A", "text" to "x",
        "delivery" to mapOf("state" to "could_not", "retryable" to true, "because" to "dana was busy"))))[0]

    @Test fun failedLineOnTheNewestOnly() {
        val line = Chat.failedLine(failedRow, "A", flying = false)!!
        assertEquals("Message failed to deliver, try again.", line.text)
        assertTrue(line.canRetry)
        assertEquals("Dana was busy.", line.because)
        val older = Chat.failedLine(failedRow, "B", flying = false)!!
        assertEquals("Message failed to deliver.", older.text)
        assertFalse(older.canRetry)
        val flying = Chat.failedLine(failedRow, "A", flying = true)!!
        assertEquals("Message failed to deliver, sending….", flying.text)
        assertFalse(flying.canRetry)
        assertNull(Chat.failedLine(Chat.parseRows(listOf(row("at" to "A", "text" to "x")))[0], "A", false))
    }

    @Test fun whatTryAgainSays() {
        assertEquals(Chat.RetrySaid(Chat.retryNoAnswer, true), Chat.retryResult(BoardReply(0, null)))
        // A relay 5xx may come after the Mac took it, so it reads as no answer, never as a refusal (as sendResult).
        assertEquals(Chat.RetrySaid(Chat.retryNoAnswer, true), Chat.retryResult(BoardReply(502, mapOf("error" to "bad gateway"))))
        assertEquals(Chat.RetrySaid("Sent.", false), Chat.retryResult(BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")))))
        assertEquals("held reads as sent (#11466)", Chat.RetrySaid("Sent.", false),
            Chat.retryResult(BoardReply(200, mapOf("delivery" to mapOf("state" to "held", "heldFor" to "input")))))
        assertEquals(Chat.RetrySaid("That message changed.", true), Chat.retryResult(BoardReply(409, mapOf("error" to "that message changed"))))
        assertEquals(Chat.RetrySaid("Message failed to deliver.", false), Chat.retryResult(BoardReply(200, mapOf("delivery" to mapOf("state" to "could_not")))))
    }

    @Test fun wordingIsTheIphones() {
        assertEquals("No messages with Dana yet", Chat.emptyTitle("Dana"))
        assertEquals("Say hello, or give Dana something to do.", Chat.emptyHint("Dana"))
        assertEquals("Message Dana", Chat.placeholder("Dana"))
        assertEquals("Dana isn't answering", Chat.notAnswering("Dana"))
        assertEquals("Loading the conversation…", Chat.loadingLine)
        assertEquals("Dana asked you something. Reply here or on your computer.", Chat.wayThroughLine(Chat.WayThrough.QUESTION, "Dana", true))
        assertEquals("A file. Open it on your computer's board", Chat.wayThroughLine(Chat.WayThrough.ATTACHMENT, "Dana", false))
    }

    // MARK: links

    @Test fun onlyWebLinksStayLinks() {
        assertEquals(listOf("https://example.com/a"), Chat.links("see https://example.com/a."))
        assertEquals(listOf("https://kosmos.app"), Chat.links("[the site](https://kosmos.app) and [call](tel:123) and [x](javascript:alert(1))"))
        assertEquals(emptyList<String>(), Chat.links("mailto:a@b.c and http:// alone"))
        val spans = Chat.spans("[call](tel:123)")
        assertEquals(listOf(Chat.Span.Text("call")), spans)
    }

    @Test fun inlineMarkdownKeepsLineBreaksAndOnlyDoubleTildesStrike() {
        val spans = Chat.spans("**Done**\nat ~20% of it (~\$65k), `npm test` and ~~old~~")
        assertEquals(listOf(
            Chat.Span.Text("Done", bold = true),
            Chat.Span.Text("\nat ~20% of it (~\$65k), "),
            Chat.Span.Text("npm test", code = true),
            Chat.Span.Text(" and "),
            Chat.Span.Text("old", strike = true),
        ), spans)
    }

    @Test fun sentence() {
        assertEquals("", Chat.sentence("  "))
        assertEquals("Hi.", Chat.sentence("hi"))
        assertEquals("Why?", Chat.sentence("why?"))
        // A first character outside the BMP is kept whole, never half a surrogate pair.
        assertEquals("\uD83D\uDE00 done.", Chat.sentence("\uD83D\uDE00 done"))
    }

    // kosmos#8046 TalkBack bubble read: the iPhone's spoken(who:at:text:) shape; the words as drawn (the iPhone reads marks).
    @Test fun bubbleSpokenNamesTheSpeakerAndTime() {
        assertEquals("Dana, 8:05 AM: Noted.", Chat.bubbleSpoken(false, "Dana", "8:05 AM", "Noted."))
        assertEquals("You: Thanks", Chat.bubbleSpoken(true, "Dana", null, "Thanks"))
        assertEquals("You, 8:01 AM: Thanks", Chat.bubbleSpoken(true, "Dana", "8:01 AM", "Thanks"))
        assertEquals("Dana, 9:00 AM: bold and code, see the docs",
            Chat.bubbleSpoken(false, "Dana", "9:00 AM", "**bold** and `code`, see [the docs](https://example.com/d)"))
        // Control: a text with no marks is read unchanged, so the stripping above is the marks' doing.
        assertEquals("Dana, 9:00 AM: bold and code, see the docs", Chat.bubbleSpoken(false, "Dana", "9:00 AM", "bold and code, see the docs"))
        assertEquals("Dana, 9:00 AM: bold", Chat.bubbleSpoken(false, "Dana", "9:00 AM", "**bold**"))
        // A bare address is read as itself; a link to something that is not a web page is read by its words.
        assertEquals("Dana: see https://example.com/a", Chat.bubbleSpoken(false, "Dana", null, "see https://example.com/a"))
        assertEquals("Dana: open the file", Chat.bubbleSpoken(false, "Dana", null, "open [the file](file:///tmp/x)"))
        // Strike marks are not read; line breaks are kept, as drawn.
        assertEquals("Dana: old new", Chat.bubbleSpoken(false, "Dana", null, "~~old~~ new"))
        assertEquals("Dana: one\ntwo", Chat.bubbleSpoken(false, "Dana", null, "one\ntwo"))
        // A table is read by its rows, as drawn (kosmos#8046 slice H), never pipe by pipe; a pipe outside a table stays.
        assertEquals("Dana: Table: a, b", Chat.bubbleSpoken(false, "Dana", null, "| a | b |\n|---|---|"))
        assertEquals("Dana, 9:00 AM: Here:\nTable: Agent, Red. Agent: Ana, Red: 0",
            Chat.bubbleSpoken(false, "Dana", "9:00 AM", "Here:\n| Agent | Red |\n|---|--:|\n| Ana | 0 |"))
        assertEquals("Dana: plain | words", Chat.bubbleSpoken(false, "Dana", null, "plain | words"))
        // A blank message says only who and when, with no dangling colon.
        assertEquals("Dana, 8:05 AM", Chat.bubbleSpoken(false, "Dana", "8:05 AM", "  "))
    }

    @Test fun pendingSpokenReadsATableByItsRows() {
        // kosmos#8046 slice H: a table message still sending says who (and when, once shown as sent) and then the table
        // by its rows, the label SentRow's Box carries for it.
        val time = { _: Long -> "4:02 AM" }
        val p = Chat.Pending("p", "| a |\n|---|\n| 1 |", at = 1L)
        assertEquals("You: Table: a. a: 1", Chat.pendingSpoken(p, time))
        assertEquals("You, 4:02 AM: Table: a. a: 1", Chat.pendingSpoken(p.copy(state = Chat.PendingState.Taken), time))
    }

    @Test fun pendingSpokenSaysTheTimeOnlyOnceShownAsSent() {
        val time = { _: Long -> "4:02 AM" }
        val p = Chat.Pending("p1", "**Thanks**", at = 1L)
        // On its way, failed, not confirmed or kept undelivered: who and the words, no time.
        assertEquals("You: Thanks", Chat.pendingSpoken(p, time))
        assertEquals("You: Thanks", Chat.pendingSpoken(p.copy(state = Chat.PendingState.Failed("busy")), time))
        assertEquals("You: Thanks", Chat.pendingSpoken(p.copy(state = Chat.PendingState.Unconfirmed), time))
        val undelivered = p.copy(state = Chat.PendingState.KeptUndelivered("t", "Not delivered"))
        assertEquals("You: Thanks", Chat.pendingSpoken(undelivered, time))
        // Shown as sent: the time too, as its kept row will say it.
        assertEquals("You, 4:02 AM: Thanks", Chat.pendingSpoken(p.copy(state = Chat.PendingState.Kept("t")), time))
        assertEquals("You, 4:02 AM: Thanks", Chat.pendingSpoken(p.copy(state = Chat.PendingState.Taken), time))
        // The same words as the kept row's label (bubbleSpoken), marks stripped the same way.
        assertEquals(Chat.bubbleSpoken(true, "Dana", "4:02 AM", "**Thanks**"),
            Chat.pendingSpoken(p.copy(state = Chat.PendingState.Taken), time))
    }

    // kosmos#8046 (the bubble read's follow-up): the iPhone's Board.filesRowSpoken shape for a message with files.
    @Test fun filesRowSpokenSaysWhoWhenTheWordsAndHowManyFiles() {
        assertEquals("Dana, 3:14 AM: Draft ready, 2 files", Chat.filesRowSpoken(false, "Dana", "3:14 AM", "Draft ready", 2, null))
        assertEquals("You, 9:00 AM: 1 file", Chat.filesRowSpoken(true, "Dana", "9:00 AM", "", 1, null))
        // The iPhone keeps the colon with no words; so does this.
        assertEquals("Dana: 3 files", Chat.filesRowSpoken(false, "Dana", null, "  ", 3, null))
        // The words as drawn, marks off, as bubbleSpoken reads them.
        assertEquals("Dana: see the notes, 1 file", Chat.filesRowSpoken(false, "Dana", null, "see [the notes](https://example.com/n)", 1, null))
        // A row that did not send says so, lowercased, as the iPhone.
        assertEquals("You, 9:00 AM: 1 file, not sent", Chat.filesRowSpoken(true, "Dana", "9:00 AM", "", 1, "Not sent"))
        // Words and not sent together, with the reason after it (the line under the cards is then not read).
        assertEquals("You: hi, 1 file, message failed to deliver. The agent is offline",
            Chat.filesRowSpoken(true, "Dana", null, "hi", 1, Chat.failedWords, "The agent is offline"))
        // A reason with nothing not sent is not said (review round 3).
        assertEquals("Dana: 1 file", Chat.filesRowSpoken(false, "Dana", null, "", 1, null, "The agent is offline"))
        // Words that end in a stop take no comma after it, and a blank reason is not said (review 5).
        assertEquals("Dana: Can you check these? 2 files", Chat.filesRowSpoken(false, "Dana", null, "Can you check these? ", 2, null))
        assertEquals("Dana: Done. 1 file", Chat.filesRowSpoken(false, "Dana", null, "Done.", 1, null))
        assertEquals("You: 1 file, not sent", Chat.filesRowSpoken(true, "Dana", null, "", 1, "Not sent", "  "))
        // An ellipsis or a stop inside a closing quote counts as a stop too (review 6).
        assertEquals("Dana: Wait\u2026 1 file", Chat.filesRowSpoken(false, "Dana", null, "Wait\u2026", 1, null))
        assertEquals("Dana: He said \"ok.\" 1 file", Chat.filesRowSpoken(false, "Dana", null, "He said \"ok.\"", 1, null))
        assertEquals("You: Done. 1 file, not sent. Offline",
            Chat.filesRowSpoken(true, "Dana", null, "Done.", 1, "Not sent", "Offline"))
        // A colon, semicolon or comma at the end takes no comma after it; blank not-sent words are not said (post-rebase 2).
        assertEquals("Dana: Files below: 2 files", Chat.filesRowSpoken(false, "Dana", null, "Files below:", 2, null))
        assertEquals("Dana: one; 1 file", Chat.filesRowSpoken(false, "Dana", null, "one;", 1, null))
        assertEquals("You: 1 file", Chat.filesRowSpoken(true, "Dana", null, "", 1, "  ", "Offline"))
        // A table above the cards is read by its rows, the same words its bubble's label says (slice H).
        val table = "| a |\n|---|\n| 1 |"
        assertEquals("Dana: Table: a. a: 1, 1 file", Chat.filesRowSpoken(false, "Dana", null, table, 1, null))
        assertEquals(Chat.bubbleSpoken(false, "Dana", null, table) + ", 1 file", Chat.filesRowSpoken(false, "Dana", null, table, 1, null))
    }

    // fileslabel review 4: the first card says the message's label before its own words, with one stop between.
    @Test fun fileCardSpokenPutsTheLabelFirstWithOneStop() {
        assertEquals("notes.pdf, PDF 2 MB", Chat.fileCardSpoken(null, "notes.pdf", "PDF 2 MB"))
        assertEquals("Dana: 1 file. notes.pdf, PDF 2 MB", Chat.fileCardSpoken("Dana: 1 file", "notes.pdf", "PDF 2 MB"))
        assertEquals("You: 1 file, not sent. Offline. notes.pdf, PDF 2 MB",
            Chat.fileCardSpoken("You: 1 file, not sent. Offline.", "notes.pdf", "PDF 2 MB"))
        assertEquals("You: 1 file, not sent. Offline! notes.pdf, PDF 2 MB",
            Chat.fileCardSpoken("You: 1 file, not sent. Offline! ", "notes.pdf", "PDF 2 MB"))
        assertEquals("notes.pdf, PDF 2 MB", Chat.fileCardSpoken("  ", "notes.pdf", "PDF 2 MB"))
        // As the screen composes them: the files label of a message with no words, then the first card (review 6).
        assertEquals("You, 9:00 AM: 1 file, not sent. Offline. notes.pdf, PDF 2 MB",
            Chat.fileCardSpoken(Chat.filesRowSpoken(true, "Dana", "9:00 AM", "", 1, "Not sent", "Offline."), "notes.pdf", "PDF 2 MB"))
    }

    /** Iteration 4 review: a long line of "[" with no "](" is scanned a bounded way, and a link's words still work. */
    @Test fun aLongLineOfOpenBracketsIsQuickAndALinkStillReads() {
        val t0 = System.nanoTime()
        val spans = Chat.spans("[".repeat(50_000))
        val ms = (System.nanoTime() - t0) / 1_000_000
        assertEquals(listOf<Chat.Span>(Chat.Span.Text("[".repeat(50_000))), spans)
        assertTrue("took $ms ms", ms < 5_000)
        assertEquals(Chat.Span.Link("words", "https://a.example/"), Chat.spans("see [words](https://a.example/)")[1])
    }

    /** Iteration 5 review: the line over a conversation that stopped updating, every branch. */
    @Test fun theNotUpdatingLineSaysWhoAndWhenLastChecked() {
        assertEquals("Not updating. Studio isn't answering. Last checked 4:02 PM.", Chat.notUpdatingLine("Studio", "4:02 PM"))
        assertEquals("Not updating. Studio isn't answering.", Chat.notUpdatingLine(" Studio ", null))
        assertEquals("Not updating. Your computer isn't answering.", Chat.notUpdatingLine(null, null))
        assertEquals("Not updating. Your computer isn't answering. Last checked 9:00 AM.", Chat.notUpdatingLine("   ", "9:00 AM"))
    }
}
