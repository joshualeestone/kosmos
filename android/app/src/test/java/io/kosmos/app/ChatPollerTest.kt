package io.kosmos.app

import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 slice 3: the chat's read loop and sends (ChatPoller) against a scripted Mac. */
class ChatPollerTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"

    private class Stop : CancellationException("script ran out")

    /** Answers [script] in order; when it runs out, the run is ended (as the chat closing would). */
    private class Mac(vararg script: BoardReply) {
        val asked = mutableListOf<BoardRequest>()
        /** Every request made, the one that ends the run included: what a "nothing was asked" check must count. */
        var calls = 0
        val left = ArrayDeque(script.toList())
        // The request that ends the run is not recorded in [asked]: it stands for the chat closing, not a read the Mac answered.
        val net: suspend (BoardRequest) -> BoardReply = { r -> calls++; left.removeFirstOrNull()?.also { asked.add(r) } ?: throw Stop() }
        fun reads() = asked.filter { it.method == "GET" }.map { it.url.substringAfter("/api/agent/") + "|" + (it.headers["If-None-Match"] ?: "") }
    }

    /** [older]: rows the Mac has before this page; above 0, a first page is not yet the whole window. */
    private fun thread(vararg texts: String, etag: String = "e", older: Int = 0) = BoardReply(200, mapOf("messages" to texts.mapIndexed { i, t ->
        mapOf("at" to "2026-12-05T10:00:0${i}Z", "text" to t)
    }, "olderCount" to older), contentType = json, etag = etag)

    private val seen = BoardReply(200, mapOf("seen" to true), contentType = json)

    private fun poller(m: Mac, sleeps: MutableList<Long> = mutableListOf(), cookie: String? = "tok") =
        ChatPoller(mac, "dana", m.net, { cookie }, now = { io.kosmos.app.board.Agents.isoDate("2026-12-05T10:00:00Z")!! }, sleep = { sleeps.add(it) })

    private fun ChatPoller.runToEnd() = runBlocking { try { run() } catch (_: Stop) {} }

    @Test fun firstPageThenWholeWindowAtOnceThenTheTag() {
        val m = Mac(thread("a", etag = "e1", older = 1), seen, thread("a", "b", etag = "e2"), BoardReply(304, null))
        val sleeps = mutableListOf<Long>()
        val p = poller(m, sleeps)
        p.runToEnd()
        // Seen once, after the first read the Mac answered, not before anything was shown.
        assertEquals("dana/seen", m.asked[1].url.substringAfter("/api/agent/"))
        assertEquals(1, m.asked.count { it.url.endsWith("/seen") })
        assertEquals(listOf("dana/thread?tail=30|", "dana/thread|", "dana/thread|e2"), m.reads())
        // No wait between the first page and the whole window; one between each later read.
        assertEquals(listOf(5_000L, 5_000L), sleeps)
        assertEquals(listOf("a", "b"), p.state.value.thread!!.rows.map { it.text })
        assertTrue(p.state.value.fullRead)
    }

    @Test fun aFirstPageHoldingEverythingIsTheWholeWindow() {
        val m = Mac(thread("a", etag = "e1"), seen, BoardReply(304, null))
        val sleeps = mutableListOf<Long>()
        val p = poller(m, sleeps)
        p.runToEnd()
        assertEquals(listOf("dana/thread?tail=30|", "dana/thread|e1"), m.reads())
        assertEquals(listOf(5_000L, 5_000L), sleeps)
        assertTrue(p.state.value.fullRead)
    }

    @Test fun aFailedWholeWindowReadWaitsRatherThanLooping() {
        val m = Mac(thread("a", older = 1), seen, BoardReply(0, null), BoardReply(0, null))
        val sleeps = mutableListOf<Long>()
        poller(m, sleeps).runToEnd()
        assertEquals(listOf("dana/thread?tail=30|", "dana/thread|", "dana/thread|"), m.reads())
        assertEquals(listOf(5_000L, 5_000L), sleeps)
    }

    @Test fun threeMissedReadsIsNotAnswering() {
        val m = Mac(BoardReply(0, null), BoardReply(503, null), BoardReply(0, null))
        val p = poller(m)
        p.runToEnd()
        // Nothing was shown, so nothing was marked seen (a seen also acks the needs-you emails).
        assertTrue(m.asked.none { it.url.endsWith("/seen") })
        assertEquals(3, p.state.value.failures)
        assertTrue(p.state.value.notAnswering)
        assertFalse(p.state.value.loading)
    }

    @Test fun anEndedSessionStopsReading() {
        val m = Mac(BoardReply(200, null, contentType = "text/html"), thread("never read"))
        val p = poller(m)
        p.runToEnd()
        assertTrue(p.state.value.signedOut)
        assertEquals(1, m.reads().size)
    }

    @Test fun noSessionIsSignedOutWithoutAsking() {
        val m = Mac()
        val p = poller(m, cookie = null)
        p.runToEnd()
        assertTrue(p.state.value.signedOut)
        assertEquals(0, m.calls)
    }

    @Test fun aSendShowsAtOnceAndSettlesIntoItsRow() = runBlocking {
        val m = Mac(thread("a"),
            BoardReply(200, mapOf("delivery" to mapOf("state" to "placed", "at" to "2026-12-05T10:00:01Z"), "recorded" to true), contentType = json),
            thread("a", "hi"))
        val p = poller(m)
        p.readOnce()
        assertTrue(p.send("  hi "))
        assertEquals(Chat.PendingState.Kept("2026-12-05T10:00:01Z"), p.state.value.pending.single().state)
        assertEquals("2026-12-05T10:00:00Z", p.state.value.pending.single().after)
        p.readOnce()
        assertTrue(p.state.value.pending.isEmpty())
    }

    @Test fun aSendThatCannotGoReturnsFalseAndAsksNothing() = runBlocking {
        val m = Mac()
        val p = poller(m)
        assertFalse(p.send("   "))
        assertFalse(p.send("a".repeat(10_001)))
        assertEquals(0, m.calls)
        assertTrue(p.state.value.pending.isEmpty())
    }

    @Test fun tryAgainAfterNoAnswerReadsFirstAndDoesNotSendTwice() = runBlocking {
        val m = Mac(thread(), BoardReply(0, null), thread("hi"))
        val p = poller(m)
        p.readOnce()
        p.send("hi")
        val id = p.state.value.pending.single().id
        assertEquals(Chat.PendingState.Failed(null), p.state.value.pending.single().state)
        p.retryPending(id)
        // The read found it: nothing was posted a second time.
        assertEquals(1, m.asked.count { it.method == "POST" })
        assertTrue(p.state.value.pending.isEmpty())
        assertTrue(p.state.value.retrying.isEmpty())
    }

    @Test fun tryAgainAfterARefusalSendsAgain() = runBlocking {
        val m = Mac(BoardReply(409, mapOf("error" to "busy"), contentType = json),
            BoardReply(200, mapOf("delivery" to mapOf("state" to "placed"), "recorded" to false), contentType = json))
        val p = poller(m)
        p.send("hi")
        assertEquals(Chat.PendingState.Failed("busy"), p.state.value.pending.single().state)
        p.retryPending(p.state.value.pending.single().id)
        assertEquals(Chat.PendingState.Taken, p.state.value.pending.single().state)
        assertEquals(2, m.asked.count { it.method == "POST" })
    }

    @Test fun anEndedSessionIsNotNotAnswering() {
        val m = Mac(BoardReply(401, null))
        val p = poller(m)
        p.runToEnd()
        assertTrue(p.state.value.signedOut)
        assertFalse(p.state.value.notAnswering)
    }

    @Test fun aSendWithNoSessionStillShowsAndFailsAsNoAnswer() = runBlocking {
        val m = Mac()
        val p = poller(m, cookie = null)
        assertTrue(p.send("hi"))
        assertEquals(Chat.PendingState.Failed(null), p.state.value.pending.single().state)
        assertEquals(0, m.calls)
    }

    @Test fun aSendCancelledPartWayIsLeftFailedNotSending() = runBlocking {
        val p = ChatPoller(mac, "dana", { kotlinx.coroutines.awaitCancellation() }, { "tok" })
        val job = launch { p.send("hi") }
        kotlinx.coroutines.yield()
        assertEquals(Chat.PendingState.Sending, p.state.value.pending.single().state)
        job.cancel(); job.join()
        val left = p.state.value.pending.single()
        assertEquals(Chat.PendingState.Failed(null), left.state)
        assertTrue(left.deletable)
    }

    @Test fun aReadThatLandsWhileTryAgainReadsTheSessionIsKept() = runBlocking {
        val failedRow = mapOf("at" to "A", "text" to "hi", "delivery" to mapOf("state" to "could_not", "retryable" to true))
        val first = BoardReply(200, mapOf("messages" to listOf(failedRow)), contentType = json, etag = "e1")
        val later = BoardReply(200, mapOf("messages" to listOf(failedRow, mapOf("at" to "B", "text" to "new", "from" to "dana"))), contentType = json, etag = "e2")
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
        var waitOnce = false
        // Try again's own read afterwards gets no answer, so it cannot put back what a lost write took away.
        // Read outside a run (no chat showing), so nothing is marked seen.
        val m = Mac(first, later, BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = json), BoardReply(0, null))
        val p = ChatPoller(mac, "dana", m.net, { if (waitOnce) { waitOnce = false; gate.await() }; "tok" })
        p.readOnce()
        val row = p.state.value.thread!!.rows.single()
        waitOnce = true
        val retry = launch { p.retryRow(row) }
        kotlinx.coroutines.yield()
        p.readOnce()                       // lands while Try again is reading the session
        gate.complete(Unit); retry.join()
        // The read that landed is not undone by Try again's write, and the retry (A is still the person's newest) went once.
        assertEquals(listOf("hi", "new"), p.state.value.thread!!.rows.map { it.text })
        assertEquals(1, m.asked.count { it.method == "POST" && it.url.endsWith("/thread") })
    }

    @Test fun tryAgainWhoseReadGetsNoAnswerSendsAnywayAsTheIphoneDoes() = runBlocking {
        val m = Mac(thread(), BoardReply(0, null), BoardReply(0, null),
            BoardReply(200, mapOf("delivery" to mapOf("state" to "placed"), "recorded" to false), contentType = json))
        val p = poller(m)
        p.readOnce()
        p.send("hi")
        p.retryPending(p.state.value.pending.single().id)
        // BoardClient.retry: the read settled nothing, and the message was sent again.
        assertEquals(2, m.asked.count { it.method == "POST" })
        assertEquals(Chat.PendingState.Taken, p.state.value.pending.single().state)
    }

    @Test fun anOlderReadLandingAfterANewerOneChangesNothing() = runBlocking {
        val slow = kotlinx.coroutines.CompletableDeferred<BoardReply>()
        var first = true
        val net: suspend (BoardRequest) -> BoardReply = { if (first) { first = false; slow.await() } else thread("a", "b", etag = "new") }
        val p = ChatPoller(mac, "dana", net, { "tok" })
        val older = launch { p.readOnce() }   // starts first, answers last
        kotlinx.coroutines.yield()
        p.readOnce()                          // starts second, answers first
        slow.complete(thread("a", etag = "old")); older.join()
        assertEquals("new", p.state.value.etag)
        assertEquals(listOf("a", "b"), p.state.value.thread!!.rows.map { it.text })
    }

    @Test fun a304AfterARefusalClearsIt() = runBlocking {
        val m = Mac(thread("a", etag = "e1"), thread("a", etag = "e1"), BoardReply(404, mapOf("error" to "No such agent"), contentType = json), BoardReply(304, null))
        val p = poller(m)
        p.readOnce(); p.readOnce(); p.readOnce()
        assertEquals("No such agent", p.state.value.refused)
        p.readOnce()
        assertNull(p.state.value.refused)
    }

    @Test fun anOlderFullReadLandingAfterANewer304ChangesNothing() = runBlocking {
        val slow = kotlinx.coroutines.CompletableDeferred<BoardReply>()
        var n = 0
        val net: suspend (BoardRequest) -> BoardReply = { when (n++) { 0 -> thread("a", etag = "e1"); 1 -> thread("a", etag = "e1"); 2 -> slow.await(); else -> BoardReply(304, null) } }
        val p = ChatPoller(mac, "dana", net, { "tok" })
        p.readOnce(); p.readOnce()                       // the first page (olderCount 0, so already the whole window), then a read with e1
        val older = launch { p.readOnce() }              // starts first, answers last, with an older conversation
        kotlinx.coroutines.yield()
        p.readOnce()                                     // newer: 304, what is shown is current
        slow.complete(thread("stale", etag = "e0")); older.join()
        assertEquals("e1", p.state.value.etag)
        assertEquals(listOf("a"), p.state.value.thread!!.rows.map { it.text })
    }

    @Test fun anEndedSessionOnASendHandsBack() = runBlocking {
        val m = Mac(BoardReply(200, null, contentType = "text/html"))
        val p = poller(m)
        p.send("hi")
        assertTrue(p.state.value.signedOut)
        assertEquals(Chat.PendingState.Failed(null), p.state.value.pending.single().state)
    }

    @Test fun tryAgainOnARowNotOfferedSaysNothingEvenWithNoSession() = runBlocking {
        val kept = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "A", "text" to "hi",
            "delivery" to mapOf("state" to "placed")))), contentType = json)
        var cookie: String? = "tok"
        val m = Mac(kept)
        val p = ChatPoller(mac, "dana", m.net, { cookie })
        p.readOnce()
        cookie = null
        p.retryRow(p.state.value.thread!!.rows.single())
        assertNull(p.state.value.note)
        assertEquals(1, m.calls)
    }

    @Test fun tryAgainOnARowWithNoSessionSaysSo() = runBlocking {
        val failed = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "A", "text" to "hi",
            "delivery" to mapOf("state" to "could_not", "retryable" to true)))), contentType = json)
        var cookie: String? = "tok"
        val m = Mac(failed)
        val p = ChatPoller(mac, "dana", m.net, { cookie })
        p.readOnce()
        cookie = null
        p.retryRow(p.state.value.thread!!.rows.single())
        assertEquals("We could not send it again.", p.state.value.note)
        assertTrue(m.asked.none { it.method == "POST" })
        p.clearNote()
        assertNull(p.state.value.note)
    }

    @Test fun lastCheckedIsTheLastAnsweredReadNotAFailedOne() = runBlocking {
        var clock = 1_000L
        val m = Mac(thread("a"), BoardReply(0, null), BoardReply(401, null))
        val p = ChatPoller(mac, "dana", m.net, { "tok" }, now = { clock })
        p.readOnce()
        clock = 9_000L; p.readOnce(); p.readOnce()
        assertEquals(1_000L, p.state.value.lastChecked)
    }

    @Test fun aNewReplyFromTheAgentIsMarkedSeenWhileOpen() = runBlocking {
        val reply = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "2026-12-05T10:00:00Z", "text" to "hi"),
            mapOf("at" to "2026-12-05T10:00:05Z", "text" to "on it", "from" to "dana"))), contentType = json)
        // The opening's seen after the first read; none for a read with nothing new; one for Dana's new reply.
        val m = Mac(thread("hi"), seen, thread("hi"), reply, seen)
        val p = poller(m)
        p.runToEnd()
        assertEquals(listOf("thread", "seen", "thread", "thread", "seen"), m.asked.map { it.url.substringAfterLast('/').substringBefore('?') })
    }

    /** Iteration 7 review: a read that may not wait on /seen (a press's, a Try again's) brings Dana's reply; the loop's
     *  next read no longer counts it as new, so the seen is owed and sent there. */
    @Test fun aReplyBroughtByAPressReadIsMarkedSeenByTheLoopsNextRead() = runBlocking {
        val reply = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "2026-12-05T10:00:00Z", "text" to "hi"),
            mapOf("at" to "2026-12-05T10:00:05Z", "text" to "on it", "from" to "dana"))), contentType = json)
        val m = Mac(thread("hi"), seen, reply, reply, reply, seen)
        var p: ChatPoller? = null
        var injected = false
        // The loop's second read is in the air when a press's own read (markSeen = false) lands first with the reply.
        val net: suspend (BoardRequest) -> BoardReply = { r ->
            if (m.calls == 2 && !injected) { injected = true; p!!.readOnce() }
            m.net(r)
        }
        p = ChatPoller(mac, "dana", net, { "tok" }, now = { io.kosmos.app.board.Agents.isoDate("2026-12-05T10:00:00Z")!! }, sleep = {})
        p.runToEnd()
        assertTrue(injected)
        assertEquals(2, m.asked.count { it.url.endsWith("/seen") })
        assertTrue(m.asked.last().url.endsWith("/seen"))
    }

    @Test fun olderAgentRowsUnderAFirstPageAreNotNewSoNoSecondSeen() = runBlocking {
        fun row(at: String, text: String, agent: Boolean) =
            if (agent) mapOf("at" to at, "text" to text, "from" to "dana") else mapOf("at" to at, "text" to text)
        val first = BoardReply(200, mapOf("messages" to listOf(row("2026-12-05T10:00:05Z", "hi", false)), "olderCount" to 2),
            contentType = json)
        val whole = BoardReply(200, mapOf("messages" to listOf(row("2026-12-05T09:00:00Z", "old reply", true),
            row("2026-12-05T09:30:00Z", "older", false), row("2026-12-05T10:00:05Z", "hi", false))), contentType = json)
        val m = Mac(first, seen, whole)
        val p = poller(m)
        p.runToEnd()
        assertEquals(3, p.state.value.thread!!.rows.size)
        assertEquals(1, m.asked.count { it.url.endsWith("/seen") })   // the opening's one; the older reply is not new
    }

    @Test fun aReplyFollowedByAKosmosLineInTheSameReadIsStillMarkedSeen() = runBlocking {
        val reply = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "2026-12-05T10:00:00Z", "text" to "hi"),
            mapOf("at" to "2026-12-05T10:00:05Z", "text" to "on it", "from" to "dana"),
            mapOf("at" to "2026-12-05T10:00:06Z", "text" to "Dana started", "kind" to "kosmos"))), contentType = json)
        val m = Mac(thread("hi"), seen, reply, seen)
        val p = poller(m)
        p.runToEnd()
        assertEquals(2, m.asked.count { it.url.endsWith("/seen") })
    }

    @Test fun aSeenTheMacDidNotTakeIsSentAgainOnTheNextRead() = runBlocking {
        val m = Mac(thread("hi"), BoardReply(503, null), thread("hi"), seen)
        poller(m).runToEnd()
        assertEquals(2, m.asked.count { it.url.endsWith("/seen") })
    }

    @Test fun aSeenTheMacRefusedIsNotSentAgainEveryRead() = runBlocking {
        val m = Mac(thread("hi"), BoardReply(403, null), thread("hi"))
        poller(m).runToEnd()
        assertEquals(1, m.asked.count { it.url.endsWith("/seen") })
    }

    @Test fun anOldQuestionTheWholeWindowBringsUnderAFirstPageIsNotNew() = runBlocking {
        val first = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "2026-12-05T10:00:05Z", "text" to "hi")),
            "olderCount" to 1), contentType = json)
        val whole = BoardReply(200, mapOf("messages" to listOf(
            mapOf("at" to "2026-12-05T09:00:00Z", "text" to "Run the migration?", "from" to "dana", "kind" to "question"),
            mapOf("at" to "2026-12-05T10:00:05Z", "text" to "hi"))), contentType = json)
        val m = Mac(first, seen, whole)
        poller(m).runToEnd()
        assertEquals(1, m.asked.count { it.url.endsWith("/seen") })   // the opening's one only
    }

    @Test fun anUndatedQuestionArrivingWhileOpenIsMarkedSeen() = runBlocking {
        // A live question read off the agent's screen has no `at`: it is still a needs-you to acknowledge.
        val asked = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "2026-12-05T10:00:00Z", "text" to "hi"),
            mapOf("text" to "Run the migration?", "from" to "dana", "kind" to "question"))), contentType = json)
        val m = Mac(thread("hi"), seen, asked, seen)
        poller(m).runToEnd()
        assertEquals(2, m.asked.count { it.url.endsWith("/seen") })
    }

    @Test fun aNewerReadWithNoAnswerDoesNotMakeAnOlderGoodOneStale() = runBlocking {
        val slow = kotlinx.coroutines.CompletableDeferred<BoardReply>()
        var n = 0
        val p = ChatPoller(mac, "dana", { when (n++) { 0 -> thread("a", etag = "e1"); 1 -> slow.await(); else -> BoardReply(0, null) } }, { "tok" })
        p.readOnce()
        val older = launch { p.readOnce() }   // starts first, answers last, with the newer conversation
        kotlinx.coroutines.yield()
        p.readOnce()                          // newer, no answer
        slow.complete(thread("a", "b", etag = "e2")); older.join()
        assertEquals(listOf("a", "b"), p.state.value.thread!!.rows.map { it.text })
    }

    @Test fun nothingIsMarkedSeenWhenNoChatIsShowing() = runBlocking {
        // A Try again finishing after the chat closed reads with no run going: a new reply is not marked seen.
        val reply = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "2026-12-05T10:00:00Z", "text" to "hi"),
            mapOf("at" to "2026-12-05T10:00:05Z", "text" to "on it", "from" to "dana"))), contentType = json)
        val m = Mac(thread("hi"), reply)
        val p = poller(m)
        p.readOnce(); p.readOnce()
        assertEquals(0, m.asked.count { it.url.endsWith("/seen") })
    }

    @Test fun aNewerRunTakesOverAndTheOlderLoopStops() = runBlocking {
        val gates = ArrayDeque<kotlinx.coroutines.CompletableDeferred<BoardReply>>()
        var calls = 0
        val p = ChatPoller(mac, "dana", { calls++; kotlinx.coroutines.CompletableDeferred<BoardReply>().also { gates.add(it) }.await() },
            { "tok" }, sleep = { kotlinx.coroutines.yield() })
        val older = launch { p.run() }
        kotlinx.coroutines.yield()
        val newer = launch { p.run() }   // a rotation's run, before the older has unwound: it reads, never stalls
        kotlinx.coroutines.yield()
        assertEquals(2, calls)
        gates.removeFirst().complete(BoardReply(0, null))   // the older loop's read lands: it stops at its next turn
        older.join()
        assertEquals(2, calls)
        assertTrue(newer.isActive)
        newer.cancel(); newer.join()
    }

    @Test fun aRefusalBeforeTheWholeWindowShowsTheReasonAlone() = runBlocking {
        val m = Mac(thread("a", etag = "e1", older = 4), BoardReply(404, mapOf("error" to "No such agent"), contentType = json))
        val p = poller(m)
        p.readOnce(); p.readOnce()
        assertEquals("No such agent", p.state.value.refused)
        assertNull(p.state.value.thread)
        assertNull(p.state.value.etag)
    }

    @Test fun aCookieJarThatThrowsIsAMissedReadNotASignOut() = runBlocking {
        val m = Mac(thread("a"))
        var broken = false
        val p = ChatPoller(mac, "dana", m.net, { if (broken) throw IllegalStateException("WebView updating") else "tok" })
        p.readOnce()
        broken = true
        p.readOnce()
        assertFalse(p.state.value.signedOut)
        assertEquals(1, p.state.value.failures)
        assertEquals(1, m.calls)
    }

    @Test fun aNetThatThrowsIsAMissedReadAndATryAgainWithNoAnswer() = runBlocking {
        val failed = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "A", "text" to "hi",
            "delivery" to mapOf("state" to "could_not", "retryable" to true)))), contentType = json)
        var n = 0
        val p = ChatPoller(mac, "dana", { if (n++ == 0) failed else throw IllegalStateException("boom") }, { "tok" })
        p.readOnce()
        p.retryRow(p.state.value.thread!!.rows.single())
        assertEquals(Chat.retryNoAnswer, p.state.value.note)
        assertEquals(1, p.state.value.failures)
        assertTrue(p.state.value.flying.isEmpty())
    }

    @Test fun aSendThatThrowsIsLeftFailedNotSending() = runBlocking {
        val p = ChatPoller(mac, "dana", { throw IllegalStateException("boom") }, { "tok" })
        assertTrue(p.send("hi"))
        assertEquals(Chat.PendingState.Failed(null), p.state.value.pending.single().state)
    }

    @Test fun tryAgainStopsWhenItsReadFindsTheSessionEnded() = runBlocking {
        val m = Mac(thread(), BoardReply(0, null), BoardReply(401, null))
        val p = poller(m)
        p.readOnce()
        p.send("hi")
        p.retryPending(p.state.value.pending.single().id)
        assertTrue(p.state.value.signedOut)
        assertEquals(1, m.asked.count { it.method == "POST" })
    }

    @Test fun aMessageLeftFailedByAnEndedSessionCanBeSentAfterSigningInAgain() = runBlocking {
        val placed = BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = json)
        val m = Mac(thread(), BoardReply(0, null), BoardReply(401, null), thread(), placed)
        val p = poller(m)
        p.readOnce()
        p.send("hi")                                        // no answer: failed
        val id = p.state.value.pending.single().id
        p.retryPending(id)                                  // its read finds the session ended: nothing sent
        assertTrue(p.state.value.signedOut)
        assertEquals(Chat.PendingState.Failed(null), p.state.value.pending.single().state)
        p.reopen()                                          // signed in again, the chat opened again
        p.retryPending(id)                                  // reads (not there), then sends
        assertEquals(Chat.PendingState.Taken, p.state.value.pending.single().state)
        assertEquals(2, m.asked.count { it.method == "POST" })
    }

    @Test fun reopeningClearsAnEndedSessionFromBefore() = runBlocking {
        val p = poller(Mac(BoardReply(401, null)))
        p.readOnce()
        assertTrue(p.state.value.signedOut)
        p.reopen()
        assertFalse(p.state.value.signedOut)
    }

    @Test fun aSecondTapWhileTryAgainsReadIsOutPostsOnce() = runBlocking {
        val failed = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "A", "text" to "hi",
            "delivery" to mapOf("state" to "could_not", "retryable" to true)))), contentType = json)
        val readAfter = kotlinx.coroutines.CompletableDeferred<BoardReply>()
        var reads = 0
        var posts = 0
        val net: suspend (BoardRequest) -> BoardReply = { r ->
            if (r.method == "POST") { posts++; BoardReply(200, mapOf("delivery" to mapOf("state" to "placed")), contentType = json) }
            else if (reads++ == 0) failed else readAfter.await()
        }
        val p = ChatPoller(mac, "dana", net, { "tok" })
        p.readOnce()
        val row = p.state.value.thread!!.rows.single()
        val first = launch { p.retryRow(row) }
        kotlinx.coroutines.yield()                 // the POST answered; its read after is out
        assertTrue("A" in p.state.value.flying)    // still flying, so the old "try again" is not offered
        p.retryRow(row)                            // the second tap
        readAfter.complete(failed); first.join()
        assertEquals(1, posts)
        assertTrue(p.state.value.flying.isEmpty())
    }

    @Test fun deleteOnlyWhatMayBeDeleted() = runBlocking {
        val m = Mac(BoardReply(409, mapOf("error" to "busy"), contentType = json))
        val p = poller(m)
        p.send("hi")
        p.delete(p.state.value.pending.single().id)
        assertTrue(p.state.value.pending.isEmpty())
    }

    @Test fun retryRowOnAnEndedSessionHandsBackWithoutANote() = runBlocking {
        val failed = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "A", "text" to "hi",
            "delivery" to mapOf("state" to "could_not", "retryable" to true)))), contentType = json)
        val m = Mac(failed, BoardReply(401, null))
        val p = poller(m)
        p.readOnce()
        p.retryRow(p.state.value.thread!!.rows.single())
        assertTrue(p.state.value.signedOut)
        assertNull(p.state.value.note)
        assertTrue(p.state.value.flying.isEmpty())
    }

    @Test fun retryRowSendsRetryOfAndSaysARefusal() = runBlocking {
        val failed = BoardReply(200, mapOf("messages" to listOf(mapOf("at" to "A", "text" to "hi",
            "delivery" to mapOf("state" to "could_not", "retryable" to true)))), contentType = json)
        val m = Mac(failed, BoardReply(409, mapOf("error" to "that message changed"), contentType = json), failed)
        val p = poller(m)
        p.readOnce()
        p.retryRow(p.state.value.thread!!.rows.single())
        val post = m.asked.single { it.method == "POST" }
        assertEquals(mapOf("text" to "hi", "retry_of" to "A"), post.body)
        assertEquals("That message changed.", p.state.value.note)
        assertTrue(p.state.value.flying.isEmpty())
        assertNull(p.state.value.refused)
    }
}
