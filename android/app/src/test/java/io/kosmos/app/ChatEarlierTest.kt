package io.kosmos.app

import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 slice B (kosmos#7016 part 3 on the iPhone): earlier messages in the native chat. */
class ChatEarlierTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"

    /** Message i of a conversation numbered from the oldest; every third from the person. */
    private fun msg(i: Int): Map<String, Any> {
        val at = "2026-12-0" + (1 + i / 1000) + "T" + "%02d:%02d:00Z".format((i / 60) % 24, i % 60)
        return if (i % 3 == 1) mapOf("at" to at, "text" to "m$i") else mapOf("at" to at, "from" to "dana", "text" to "m$i")
    }
    private fun page(from: Int, until: Int, olderCount: Int = from) =
        BoardReply(200, mapOf("messages" to (from until until).map(::msg), "olderCount" to olderCount), contentType = json)
    private fun texts(rows: List<Chat.Row>) = rows.map { it.text }

    // MARK: the pure rules

    @Test fun aPageIsAskedByItsPositionFromTheOldest() {
        val r = Chat.olderRequest(mac, "dana", "tok", 250)!!
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/thread/older?before=250", r.url)
        assertEquals("GET", r.method)
        assertNull("nothing before the first message", Chat.olderRequest(mac, "dana", "tok", 0))
        assertNull(Chat.olderRequest(mac, "dana", "tok", 1_000_000_000))
        assertNull(Chat.olderRequest(mac, "../x", "tok", 5))
    }

    @Test fun aPageIsTakenOnlyWhenItIsExactlyTheRangeAskedFor() {
        val p = Chat.readOlder(page(50, 250), 250) as Chat.OlderRead.Page
        assertEquals(50, p.olderCount)
        assertEquals((50 until 250).map { "m$it" }, texts(p.rows))
        assertEquals((50 until 250).toList(), p.positions)
        assertTrue("ids apart from the latest read's", p.rows.all { it.id.startsWith("older|50|") })
        // A thread that shrank answers a clamped range: moved, never prepended.
        assertEquals(Chat.OlderRead.Moved, Chat.readOlder(page(50, 249), 250))
        assertEquals(Chat.OlderRead.Moved, Chat.readOlder(page(50, 250, olderCount = 51), 250))
        // An empty page makes no progress.
        assertEquals(Chat.OlderRead.Failed(Chat.olderFailed), Chat.readOlder(page(250, 250), 250))
        // The Mac's own words, else the board's; no answer is the board's.
        assertEquals(Chat.OlderRead.Failed("Not now."), Chat.readOlder(BoardReply(503, mapOf("error" to "not now"), contentType = json), 250))
        // An entry that is not a message object: not read, as on the iPhone (not taken as a moved range).
        assertEquals(Chat.OlderRead.Failed(Chat.olderFailed),
            Chat.readOlder(BoardReply(200, mapOf("messages" to listOf("x"), "olderCount" to 249), contentType = json), 250))
        assertEquals(Chat.OlderRead.Failed(Chat.olderFailed), Chat.readOlder(BoardReply(500, null), 250))
        assertEquals(Chat.OlderRead.Failed(Chat.olderFailed), Chat.readOlder(BoardReply(0, mapOf("error" to "x")), 250))
    }

    @Test fun aRowThePhoneCannotDrawShiftsNoPosition() {
        val rows = listOf(msg(10), mapOf("at" to "x"), msg(12))
        val p = Chat.readOlder(BoardReply(200, mapOf("messages" to rows, "olderCount" to 10), contentType = json), 13) as Chat.OlderRead.Page
        assertEquals(listOf(10, 12), p.positions)
        assertEquals(listOf("m12"), texts(Chat.gapRows(p.rows, p.positions, 11)))
    }

    @Test fun aPageIsAskedOnlyAtTheTopOnceSettledAndNeverWhileOneLoadsOrAfterAFailure() {
        val closed = Chat.Earlier()
        assertTrue(Chat.shouldAsk(true, true, closed, 10))
        assertFalse("nothing older", Chat.shouldAsk(true, true, closed, 0))
        assertFalse("not settled", Chat.shouldAsk(false, true, closed, 10))
        assertFalse("top not shown", Chat.shouldAsk(true, false, closed, 10))
        val open = Chat.Earlier(open = true, before = 5)
        assertTrue(Chat.shouldAsk(true, true, open, 10))
        assertFalse("loading", Chat.shouldAsk(true, true, open.copy(loading = true), 10))
        assertFalse("failed", Chat.shouldAsk(true, true, open.copy(because = "x"), 10))
        assertFalse("the first message loaded", Chat.shouldAsk(true, true, open.copy(before = 0), 10))
    }

    @Test fun aLoadOpensAtTheReadsCountAndPrependsItsPage() {
        val s = Chat.startLoad(Chat.Earlier(), 250)
        assertEquals(Chat.Earlier(open = true, before = 250, end = 250, loading = true, opening = 1), s)
        val p = Chat.readOlder(page(50, 250), 250)
        val e = Chat.finishLoad(s, p, 1)!!
        assertFalse(e.loading); assertEquals(50, e.before); assertEquals(250, e.end); assertEquals(200, e.rows.size)
        val s2 = Chat.startLoad(e, 999)
        assertEquals("already open: its own before", 50, s2.before)
        val e2 = Chat.finishLoad(s2, Chat.readOlder(page(0, 50), 50), 1)!!
        assertEquals((0 until 250).map { "m$it" }, texts(e2.rows))
        assertEquals(0, e2.before)
        assertNull("an answer for an older opening", Chat.finishLoad(s2, p, 0))
        assertNull("not loading", Chat.finishLoad(e2, p, 1))
    }

    @Test fun aMovedAnswerStartsAgainOnceThenFailsAndTryAgainStartsFromTheLatestRead() {
        val s = Chat.startLoad(Chat.Earlier(), 250)
        val once = Chat.finishLoad(s, Chat.OlderRead.Moved, 1)!!
        assertEquals(Chat.Earlier(moved = 1, opening = 2), once)
        val twice = Chat.finishLoad(Chat.startLoad(once, 251), Chat.OlderRead.Moved, 3)!!
        assertEquals(Chat.olderFailed, twice.because); assertTrue(twice.movedOut); assertEquals(2, twice.moved)
        assertEquals(Chat.Earlier(opening = 4), Chat.retryEarlier(twice))
        // A plain failure keeps what is loaded.
        val failed = Chat.finishLoad(s, Chat.OlderRead.Failed("No."), 1)!!
        assertEquals("No.", failed.because); assertTrue(failed.open)
        assertEquals(failed.copy(because = null), Chat.retryEarlier(failed))
        // A page resets the moved count.
        assertEquals(0, Chat.finishLoad(Chat.startLoad(once, 250), Chat.readOlder(page(50, 250), 250), 3)!!.moved)
    }

    @Test fun rowsThatLeaveTheLatestWindowAreKept() {
        fun window(from: Int) = (Chat.readThread(BoardReply(200, mapOf("messages" to (from until from + 5).map(::msg), "olderCount" to from), contentType = json)) as Chat.ThreadRead.Got).thread
        val a = window(10); val b = window(12)
        val closed = Chat.carryDropped(Chat.Earlier(), a, b)
        assertTrue(closed.open); assertEquals(listOf("m10", "m11"), texts(closed.rows)); assertEquals(10, closed.before); assertEquals(12, closed.end)
        assertEquals(texts(a.rows) + listOf("m15", "m16"), texts(Chat.shownRows(closed, b)))
        // Open and reaching the previous window: only what lies at or after its end.
        val open = Chat.Earlier(open = true, before = 0, end = 11, rows = (0 until 11).map { a.rows[0].copy(id = "older|$it", text = "m$it") })
        assertEquals((0 until 12).map { "m$it" }, texts(Chat.carryDropped(open, a, b).rows))
        assertEquals(12, Chat.carryDropped(open, a, b).end)
        // Not when the reads do not overlap, not while a page or a fill is in flight, not when nothing slid.
        assertEquals(Chat.Earlier(), Chat.carryDropped(Chat.Earlier(), a, window(40)))
        assertEquals(open.copy(loading = true), Chat.carryDropped(open.copy(loading = true), a, b))
        assertEquals(open.copy(filling = true), Chat.carryDropped(open.copy(filling = true), a, b))
        assertEquals(open, Chat.carryDropped(open, a, a))
        assertEquals("loaded rows not reaching the previous window", open.copy(end = 9), Chat.carryDropped(open.copy(end = 9), a, b))
    }

    // MARK: the poller

    /** A Mac whose conversation is [total] messages (msg(i), each with its own time, so ids follow the message). */
    private inner class Mac(var latest: Int, val total: () -> Int) {
        val asked = mutableListOf<String>()
        var gate: CompletableDeferred<Unit>? = null
        var answer: ((Int) -> BoardReply)? = null
        /** A thread read waits on this while set; with [threadDown], a thread read gets no answer. */
        var threadGate: CompletableDeferred<Unit>? = null
        var threadDown = false
        val net: suspend (BoardRequest) -> BoardReply = { r ->
            asked.add(r.url.substringAfter("/api/agent/dana/"))
            val before = Regex("older\\?before=(\\d+)").find(r.url)?.groupValues?.get(1)?.toInt()
            if (before != null) {
                gate?.await()
                answer?.invoke(before) ?: page(maxOf(0, before - 200), before)
            } else if (r.url.endsWith("/thread/react")) {
                // kosmos#8046 slice C2 part 3: the Mac's answer, the person's reaction now on that message.
                BoardReply(200, mapOf("ok" to true, "at" to (r.body?.get("at") as String),
                    "reactions" to listOf(mapOf("emoji" to (r.body?.get("emoji") as String), "count" to 1, "mine" to true))), contentType = json)
            } else if (r.url.contains("/thread")) {
                threadGate?.await()
                val t = total()
                if (threadDown) BoardReply(0, null)
                else BoardReply(200, mapOf("messages" to (t - latest until t).map(::msg), "olderCount" to t - latest), contentType = json, etag = "e$t")
            } else BoardReply(200, mapOf<String, Any>(), contentType = "application/json")
        }
        fun olderAsks() = asked.count { it.startsWith("thread/older") }
    }
    private var total = 450
    private fun poller(m: Mac) = ChatPoller(mac, "dana", m.net, { "tok" }, now = { 1L }, sleep = {})
    private fun shown(p: ChatPoller) = p.state.value.let { s -> texts(Chat.shownRows(s.earlier, s.thread!!)) }

    @Test fun reachingTheTopLoadsThePageBeforeItAndNothingBeforeAWholeWindow() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce()   // a first page only
        p.loadEarlier(settled = true, topVisible = true)
        assertEquals("no page before a whole window", 0, m.olderAsks())
        p.readOnce()
        assertTrue(p.state.value.fullRead)
        p.loadEarlier(settled = false, topVisible = true)
        p.loadEarlier(settled = true, topVisible = false)
        assertEquals(0, m.olderAsks())
        p.loadEarlier(settled = true, topVisible = true)
        assertEquals(listOf("thread/older?before=400"), m.asked.filter { it.startsWith("thread/older") })
        assertEquals((200 until 450).map { "m$it" }, shown(p))
        p.loadEarlier(true, true); p.loadEarlier(true, true)
        assertEquals((0 until 450).map { "m$it" }, shown(p))
        assertEquals(2, m.olderAsks())
        p.loadEarlier(true, true)
        assertEquals("the first message loaded: nothing more", 2, m.olderAsks())
    }

    /** kosmos#8046 slice C2 part 3: a reaction on a message in an earlier page repaints it there (ChatView.reactTo). */
    @Test fun aReactionOnAnEarlierPagesMessageRepaintsItThere() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(settled = true, topVisible = true)
        val at = msg(203)["at"] as String
        assertTrue("premise: m203 is in the earlier page, not the latest read",
            p.state.value.earlier.rows.any { it.atRaw == at } && p.state.value.thread!!.rows.none { it.atRaw == at })
        assertTrue(p.react("x", at) is Chat.ReactResult.Reacted)
        assertEquals(listOf(Chat.Reaction("x", 1, true)), p.state.value.earlier.rows.single { it.atRaw == at }.reactions)
    }

    @Test fun twoCallsWhileAPageIsInTheAirAskForItOnce() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        m.gate = CompletableDeferred()
        val first = launch { p.loadEarlier(true, true) }
        yield()
        assertTrue(p.state.value.earlier.loading)
        p.loadEarlier(true, true)
        m.gate!!.complete(Unit); first.join()
        assertEquals(1, m.olderAsks())
        assertFalse(p.state.value.earlier.loading)
    }

    @Test fun aFailedPageWaitsForTryAgain() = runBlocking {
        val m = Mac(50) { total }
        m.answer = { BoardReply(503, mapOf("error" to "not now"), contentType = json) }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        assertEquals("Not now.", p.state.value.earlier.because)
        p.loadEarlier(true, true); p.readOnce(); p.loadEarlier(true, true)
        assertEquals("nothing by itself", 1, m.olderAsks())
        m.answer = null
        p.retryEarlier()
        assertNull(p.state.value.earlier.because)
        p.loadEarlier(true, true)
        assertEquals(2, m.olderAsks())
        assertEquals(250, shown(p).size)
    }

    @Test fun aMovedPageStartsAgainAfterAReadOfTheThreadAsItIs() = runBlocking {
        val m = Mac(50) { total }
        m.answer = { b -> BoardReply(200, mapOf("messages" to listOf(mapOf("text" to "x")), "olderCount" to b), contentType = json) }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        assertEquals(Chat.Earlier(moved = 1, opening = 2), p.state.value.earlier)
        p.loadEarlier(true, true)
        assertEquals("waits for a read", 1, m.olderAsks())
        m.answer = null
        p.readOnce()
        p.loadEarlier(true, true)
        assertEquals(2, m.olderAsks())
        assertEquals(250, shown(p).size)
    }

    @Test fun aCancelledPageIsNotLeftLoading() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        m.gate = CompletableDeferred()
        val job = launch { p.loadEarlier(true, true) }
        yield()
        job.cancel(); job.join()
        val e = p.state.value.earlier
        assertFalse(e.loading); assertNull("no failure said", e.because)
        m.gate!!.complete(Unit)
        p.loadEarlier(true, true)
        assertEquals(200, p.state.value.earlier.rows.size)
    }

    @Test fun aReopenDropsThePagesAndAnAnswerStillInTheAir() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        m.gate = CompletableDeferred()
        val job = launch { p.loadEarlier(true, true) }
        yield()
        p.reopen()
        m.gate!!.complete(Unit); job.join()
        assertEquals(Chat.Earlier(opening = 2), p.state.value.earlier)
        p.loadEarlier(true, true)
        assertEquals("no page from the kept count until a read", 2, m.olderAsks())
        p.readOnce(); p.loadEarlier(true, true)
        assertEquals(3, m.olderAsks())
    }

    @Test fun aReadBegunBeforeAReopenDoesNotCountForTheNewOpening() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        m.threadGate = CompletableDeferred()
        val asked = m.asked.size
        val job = launch { p.readOnce() }
        kotlinx.coroutines.withTimeout(5_000) { while (m.asked.size == asked) yield() }
        p.reopen()
        m.threadGate!!.complete(Unit); m.threadGate = null; job.join()
        // Had it counted, this read would carry the two that left the window into new pages of this opening.
        total += 2; p.readOnce()
        assertFalse("not carried from a read of the last opening", p.state.value.earlier.open)
        total += 2; p.readOnce()
        assertTrue("carried from one of this opening", p.state.value.earlier.open)
    }

    @Test fun theLoopStartsNoGapFillAfterAReadWithNoAnswer() = runBlocking {
        val m = Mac(50) { total }
        val p = ChatPoller(mac, "dana", m.net, { "tok" }, now = { 1L }, sleep = { kotlinx.coroutines.delay(1_000_000) })
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        // Too many to carry: a gap between the pages and the latest window, left for the loop's fill.
        total += 250; p.readOnce()
        val pages = m.olderAsks()
        m.threadDown = true
        val reads = m.asked.count { it.startsWith("thread") && !it.startsWith("thread/older") }
        val job = launch { p.run() }
        kotlinx.coroutines.withTimeout(5_000) {
            while (m.asked.count { it.startsWith("thread") && !it.startsWith("thread/older") } == reads) yield()
        }
        repeat(5) { yield() }
        assertEquals("no fill after a read with no answer", pages, m.olderAsks())
        job.cancelAndJoin()
    }

    @Test fun aGapOverSeveralPagesIsFilledNewestFirstInOrder() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        val asked = m.olderAsks()
        // 500 messages arrive: too many to carry, a gap of 500 over three pages (the last one partly loaded already).
        total += 500
        p.readOnce(); p.fillGap()
        assertEquals((200 until 950).map { "m$it" }, shown(p))
        assertEquals(3, m.olderAsks() - asked)
        assertEquals(900, p.state.value.earlier.end)
    }

    @Test fun aMessageThatCameDuringARestoreIsOfferedByTheFollowDownsRule() {
        fun row(id: String, who: Chat.Who) = Chat.Row(id, "2026-12-07T10:00:00Z", null, id, who)
        val came = io.kosmos.app.chat.cameMeanwhile(listOf(row("a", Chat.Who.AGENT), row("b", Chat.Who.AGENT)), "a")
        assertTrue("an agent's message after the one shown", came)
        assertFalse("nothing after", io.kosmos.app.chat.cameMeanwhile(listOf(row("a", Chat.Who.AGENT)), "a"))
        assertFalse("the person's own settling", io.kosmos.app.chat.cameMeanwhile(listOf(row("a", Chat.Who.AGENT), row("p", Chat.Who.PERSON)), "a"))
        assertTrue("the person's own, with an agent reply after the shown one",
            io.kosmos.app.chat.cameMeanwhile(listOf(row("a", Chat.Who.AGENT), row("r", Chat.Who.AGENT), row("p", Chat.Who.PERSON)), "a"))
        assertFalse("nothing shown before", io.kosmos.app.chat.cameMeanwhile(listOf(row("a", Chat.Who.AGENT)), null))
    }

    @Test fun onlyThePollersOwnCurrentOpeningRestoredIsARecreation() {
        assertTrue(io.kosmos.app.chat.isRecreation("a", "a"))
        assertFalse("another opening's, or another chat's", io.kosmos.app.chat.isRecreation("a", "b"))
        assertFalse("nothing saved: an opening", io.kosmos.app.chat.isRecreation("", ""))
    }

    // kosmos#10334: the screen keys its saved place on the opening, so a rotation (no reopen) keeps it and an opening,
    // or a new poller (the process started again), does not.
    @Test fun eachOpeningHasItsOwnIdAndPagesStayUntilOne() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        val first = p.state.value.chatOpening
        assertTrue("a new poller has an opening of its own", first.isNotEmpty() && first != poller(m).state.value.chatOpening)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        val pages = p.state.value.earlier
        assertTrue("a page loaded", pages.open && pages.rows.isNotEmpty())
        p.readOnce()
        assertEquals("reads do not change the opening", first, p.state.value.chatOpening)
        assertEquals("nor drop the pages (a rotation runs no reopen)", pages.rows, p.state.value.earlier.rows)
        p.reopen()
        assertNotEquals(first, p.state.value.chatOpening)
        assertFalse(p.state.value.earlier.open)
    }

    @Test fun messagesThatLeaveTheWindowWhileOpenAreKeptOrFetched() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        // Two new messages slide the window by two: carried from the previous read, no page asked.
        total = 452
        p.readOnce(); p.fillGap()
        assertEquals((200 until 452).map { "m$it" }, shown(p))
        assertEquals(1, m.olderAsks())
        // A jump past the window (60 new messages): the reads do not overlap, so the gap is fetched.
        total = 512
        p.readOnce()
        assertEquals("the read does not wait on a fill", (200 until 402).map { "m$it" } + (462 until 512).map { "m$it" }, shown(p))
        p.fillGap()
        assertEquals((200 until 512).map { "m$it" }, shown(p))
        assertEquals("thread/older?before=462", m.asked.last { it.startsWith("thread/older") })
        assertFalse(p.state.value.earlier.filling)
        assertEquals(462, p.state.value.earlier.end)
    }

    @Test fun aReopenedChatOpensWithNoEarlierRowsAndCarriesOnlyAfterAWholeReadOfThisOpening() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.reopen()
        // Two messages came while it was closed: the first read slides the kept window, and nothing is carried from it.
        total = 452
        p.readOnce()
        assertFalse(p.state.value.earlier.open)
        assertEquals((402 until 452).map { "m$it" }, shown(p))
        // A read after a whole read of this opening carries, as before.
        total = 454
        p.readOnce()
        assertEquals((402 until 454).map { "m$it" }, shown(p))
        assertTrue(p.state.value.earlier.open)
    }

    @Test fun aGapFillThatMovedStartsAgainFromTheNextRead() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        total = 512
        p.readOnce()
        m.answer = { b -> page(maxOf(0, b - 200), b - 1) }   // not ending at before, so read as moved
        val openingBefore = p.state.value.earlier.opening
        p.fillGap()
        assertEquals("the pages go, as a new opening of them", Chat.Earlier(opening = openingBefore + 1), p.state.value.earlier)
        assertEquals((462 until 512).map { "m$it" }, shown(p))
        m.answer = null
        val asks = m.olderAsks()
        p.loadEarlier(true, true)
        assertEquals("no page from the count read before the move", asks, m.olderAsks())
        p.readOnce()
        p.loadEarlier(true, true)
        assertEquals(asks + 1, m.olderAsks())
        assertEquals((262 until 512).map { "m$it" }, shown(p))
    }

    @Test fun aPageAndAGapFillInTheAirTogetherLeaveNoHoleAndNoRowTwice() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)   // 200..400 open
        total = 512
        p.readOnce()                // no overlap: 400..462 is a gap
        m.gate = CompletableDeferred()
        val fill = launch { p.fillGap() }
        yield()
        assertTrue(p.state.value.earlier.filling)
        val page = launch { p.loadEarlier(true, true) }   // the page before, while the fill waits
        yield()
        assertTrue(p.state.value.earlier.loading)
        m.gate!!.complete(Unit)
        fill.join(); page.join()
        val shown = p.state.value.let { s -> Chat.shownRows(s.earlier, s.thread!!) }
        assertEquals((0 until 512).map { "m$it" }, texts(shown))
        assertEquals(shown.size, shown.map { it.id }.toSet().size)
        assertFalse(p.state.value.earlier.loading); assertFalse(p.state.value.earlier.filling)
        assertEquals(462, p.state.value.earlier.end)
    }

    @Test fun aConversationThatGotShorterUnderOpenPagesStartsThemAgain() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        assertEquals(400, p.state.value.earlier.end)
        total = 448   // two messages deleted elsewhere
        p.readOnce()
        assertFalse(p.state.value.earlier.open)
        assertEquals("never a row twice", (398 until 448).map { "m$it" }, shown(p))
        val asks = m.olderAsks()
        p.loadEarlier(true, true)
        assertEquals("a page from the new count", asks + 1, m.olderAsks())
        assertEquals("thread/older?before=398", m.asked.last { it.startsWith("thread/older") })
    }

    @Test fun aCarriedRowNeverSharesAnIdWithTheLatestRead() {
        // Three rows at one time, from one sender: ids by their number in the read, so the slide renumbers them.
        fun same(i: Int) = mapOf("at" to "2026-12-05T10:00:00Z", "from" to "dana", "text" to "s$i")
        fun read(from: Int) = (Chat.readThread(BoardReply(200, mapOf("messages" to (from until from + 3).map(::same), "olderCount" to from), contentType = json)) as Chat.ThreadRead.Got).thread
        val a = read(0); val b = read(1)
        assertEquals("the reads share ids though the messages differ", a.rows[0].id, b.rows[0].id)
        // They do not overlap by id at the same position here, so nothing is carried, and nothing is hidden.
        val e = Chat.carryDropped(Chat.Earlier(), a, b)
        assertFalse(e.open)
        // When rows are carried, each keeps its message and no id is in the list twice.
        val y = (Chat.readThread(page(11, 14)) as Chat.ThreadRead.Got).thread
        val c = Chat.carryDropped(Chat.Earlier(), (Chat.readThread(page(10, 13)) as Chat.ThreadRead.Got).thread, y)
        val shown = Chat.shownRows(c, y)
        assertEquals((10 until 14).map { "m$it" }, texts(shown))
        assertEquals(shown.size, shown.map { it.id }.toSet().size)
        assertTrue(c.rows.all { it.id.startsWith("carried|10|") })
    }

    @Test fun aGapFillThatFailsIsTriedAfterTheNextRead() = runBlocking {
        val m = Mac(50) { total }
        val p = poller(m)
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        m.answer = { BoardReply(0, null) }
        total = 512
        p.readOnce(); p.fillGap()
        assertFalse(p.state.value.earlier.filling)
        assertNull("a fill's failure says nothing", p.state.value.earlier.because)
        m.answer = null
        p.readOnce(); p.fillGap()
        assertEquals((200 until 512).map { "m$it" }, shown(p))
    }

    @Test fun theReadLoopFillsBesideItsReadsAndATryAgainsReadNeverWaitsOnAFill() = runBlocking {
        val m = Mac(50) { total }
        // A loop that waits between reads, as the app's does.
        val p = ChatPoller(mac, "dana", m.net, { "tok" }, now = { 1L }, sleep = { kotlinx.coroutines.delay(1_000_000) })
        p.readOnce(); p.readOnce()
        p.loadEarlier(true, true)
        total = 512
        m.gate = CompletableDeferred()
        // The loop: a read, then a fill beside it, which waits on the gated page.
        val loop = launch { p.run() }
        // Until the fill is in the air, however many turns the loop takes to get there.
        kotlinx.coroutines.withTimeout(5_000) { while (!p.state.value.earlier.filling) yield() }
        assertTrue(p.state.value.earlier.filling)
        // A read that is not the loop's (a Try again's or a press's) comes back with the fill still in the air.
        p.readOnce()
        assertTrue(p.state.value.earlier.filling)
        loop.cancel(); loop.join()
        assertFalse("not left filling when the loop stops", p.state.value.earlier.filling)
        m.gate!!.complete(Unit)
        Unit
    }

    @Test fun noPageWithoutASession() = runBlocking {
        val m = Mac(50) { total }
        var cookie: String? = "tok"
        val p = ChatPoller(mac, "dana", m.net, { cookie }, now = { 1L }, sleep = {})
        p.readOnce(); p.readOnce()
        cookie = null
        p.loadEarlier(true, true)
        assertEquals(Chat.olderFailed, p.state.value.earlier.because)
        assertEquals(0, m.olderAsks())
        assertNotNull(p.state.value.thread)
    }
}
