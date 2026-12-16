package io.kosmos.app

import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.withContext
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 rooms: the Projects tab's read loops (RoomsPoller) with scripted answers: the list read and an ended
 * session, the room's reads, a post asking the one loop to read at once (never a second read beside it), an earlier page,
 * and an earlier page dropped when a re-read moved the room meanwhile.
 */
class RoomsPollerTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"

    private fun reply(body: Map<String, Any?>?, status: Int = 200) = BoardReply(status, body, contentType = json)
    private fun projects(vararg ids: String) = reply(mapOf("projects" to ids.map { mapOf("id" to it, "name" to it.uppercase()) }))
    private fun postRow(id: String, minute: Int) =
        mapOf("kind" to "post", "id" to id, "from" to "eli", "text" to id, "at" to "2026-10-22T15:%02d:00.000Z".format(minute))
    private fun room(vararg rows: Map<String, Any?>, olderCount: Int = 0, cursor: String? = null) =
        reply(mapOf("rows" to rows.toList(), "olderCount" to olderCount, "olderCursor" to cursor))

    /** Answers [script] in order, then waits until cancelled. Records every request. */
    private fun scripted(vararg script: BoardReply): Pair<suspend (BoardRequest) -> BoardReply, MutableList<BoardRequest>> {
        val asked = mutableListOf<BoardRequest>()
        val left = ArrayDeque(script.toList())
        val answer: suspend (BoardRequest) -> BoardReply = { r -> asked.add(r); left.removeFirstOrNull() ?: awaitCancellation() }
        return answer to asked
    }

    @Test fun theListReadsAndAnEndedSessionHandsBack() = runBlocking {
        val (send, asked) = scripted(projects("alpha", "beta"), reply(null, 500), BoardReply(200, null, contentType = "text/html"))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        val job = launch { p.runList(mac) }
        withTimeout(5_000) { while (asked.size < 4) yield() }
        job.cancel()
        assertTrue(asked.all { it.url == mac + "api/projects" && it.method == "GET" })
        val s = p.list.value
        assertTrue("the gate's sign-in page where the list should be: the session ended", s.ended)
        assertFalse("so the board page shows, not the list", Rooms.listShown(s))
        assertTrue("and, a list having been shown, the page under it is reloaded fresh (Agents' hand-back)", s.handBack)
    }

    @Test fun theListCoversTheBoardOnlyWhenItIsThisMacsAndCurrent() {
        val read = Rooms.listAfterRead(Rooms.ListState(), mac, projects("a"), 0L)
        assertTrue(io.kosmos.app.rooms.roomsListShown(true, mac, read, boardOver = false))
        assertFalse("another tab", io.kosmos.app.rooms.roomsListShown(false, mac, read, boardOver = false))
        assertFalse("the board page opened over it", io.kosmos.app.rooms.roomsListShown(true, mac, read, boardOver = true))
        assertFalse("another computer's list", io.kosmos.app.rooms.roomsListShown(true, "https://other.kosmosplus.com/", read, boardOver = false))
        assertFalse("no computer yet", io.kosmos.app.rooms.roomsListShown(true, null, read, boardOver = false))
        assertFalse("never read: the gate's sign-in page is not covered", io.kosmos.app.rooms.roomsListShown(true, mac, Rooms.ListState(), boardOver = false))
    }

    @Test fun anOpenRoomHidesTheTabBarAsTheIPhone() {
        val read = Rooms.listAfterRead(Rooms.ListState(), mac, reply(mapOf("projects" to listOf(
            mapOf("id" to "spring", "name" to "Spring"), mapOf("id" to "autumn", "name" to "Autumn", "archived" to true)))), 0L)
        val spring = Rooms.RoomState("spring")
        fun bar(projectsTab: Boolean = true, m: String? = mac, list: Rooms.ListState = read, boardOver: Boolean = false,
                room: Rooms.RoomState? = spring) = io.kosmos.app.rooms.roomsTabBarShown(projectsTab, m, list, boardOver, room)
        assertFalse("a room drawn: no tab bar, Back leaves it", bar())
        assertTrue("the list, no room open", bar(room = null))
        assertTrue("a board page over the room keeps the bar: a tab press closes it", bar(boardOver = true))
        assertTrue("another tab", bar(projectsTab = false))
        assertTrue("another computer's list: the room is not drawn", bar(m = "https://other.kosmosplus.com/"))
        assertTrue("never read: the gate's sign-in page, no room drawn", bar(list = Rooms.ListState()))
        assertTrue("a project gone from the list: its room closes, never a frame with no bar and no room",
            bar(room = Rooms.RoomState("gone")))
        assertTrue("an archived project's room is never drawn", bar(room = Rooms.RoomState("autumn")))
    }

    @Test fun aHeldRoomSaysUntilWhenWhenItKnows() {
        val until = Rooms.heldNotice(1_792_684_800_000L) { "4:00 PM" }
        assertTrue("names the time it lifts: $until", until.contains("4:00 PM"))
        val open = Rooms.heldNotice(null) { "4:00 PM" }
        assertTrue("says something without one", open.isNotBlank())
        assertFalse("and never a time it does not know: $open", open.contains("4:00 PM"))
    }

    @Test fun aListFromAnEarlierRunHasNoGrace() {
        val before = Rooms.listAfterRead(Rooms.ListState(), mac, projects("a"), 0L)
        val back = Rooms.listRunStarts(before)   // the app back in front after a long while
        assertTrue("still drawn while the first read is on its way", Rooms.listShown(back))
        val s = Rooms.listAfterRead(back, mac, BoardReply(401, null, contentType = json), 1_000L)
        assertTrue("a 401 before any list in this run ends it at once, as the Agents list does", s.ended)
        assertTrue("and hands back to the board page", s.handBack)
    }

    @Test fun anEndedSessionBeforeAnyListHandsNothingBack() {
        val cold = Rooms.listAfterRead(Rooms.ListState(), mac, BoardReply(401, null, contentType = json), 0L)
        assertTrue(cold.ended)
        assertFalse("nothing was shown, so the board page (maybe mid sign-in) is left as it is", cold.handBack)
        val listed = Rooms.listAfterRead(Rooms.ListState(), mac, projects("a"), 0L)
        val gap = Rooms.listAfterRead(listed, mac, BoardReply(401, null, contentType = json), 1_000L)
        assertFalse("one 401 under a shown list is a moment's gap, not the end (Agents' 15 s grace)", gap.ended)
        assertTrue("so the list stays up", Rooms.listShown(gap) && !gap.handBack)
        val still = Rooms.listAfterRead(gap, mac, BoardReply(401, null, contentType = json), 15_999L)
        assertFalse("still inside the grace, counted from the first 401", still.ended)
        val signedIn = Rooms.listAfterRead(still, mac, BoardReply(401, null, contentType = json), 16_000L)
        assertTrue("15 s of 401s: the session ended", signedIn.ended)
        assertTrue(signedIn.handBack)
        val recovered = Rooms.listAfterRead(gap, mac, projects("a"), 5_000L)
        assertNull("a list read in the gap ends it, so a later 401 starts a new grace", recovered.unauthorizedSince)
        assertTrue("still ended on the next read: still handed back, never a second reload", Rooms.listAfterRead(signedIn, mac, BoardReply(401, null, contentType = json), 0L).handBack)
        assertFalse("signed in again: the list is back and the hand-back over", Rooms.listAfterRead(signedIn, mac, projects("a"), 0L).handBack)
    }

    @Test fun wordsThatDidNotGoWaitForAnEmptyBoxRatherThanBeingDropped() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ gate.await() }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        val job = launch { p.submit(mac, "website", "the refused words") }
        withTimeout(5_000) { while (p.boxes.value["website"]?.sending != true) yield() }
        p.setDraft("website", "typed meanwhile")
        gate.complete(reply(mapOf("error" to "it is quiet hours"), 403))
        job.join()
        assertEquals("what was typed meanwhile is never overwritten", "typed meanwhile", p.drafts.value["website"])
        assertEquals("and the words that did not go wait to be handed back", "the refused words", p.returned.value["website"])
    }

    @Test fun aPostAnsweredAfterTheComputerChangedLeavesTheNewOneAlone() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ gate.await() }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        val job = launch { p.submit(mac, "website", "for the first computer") }
        withTimeout(5_000) { while (p.boxes.value["website"]?.sending != true) yield() }
        p.macIs("https://other.kosmosplus.com/")
        gate.complete(reply(mapOf("error" to "it is quiet hours"), 403))
        job.join()
        assertNull("the words are never given back into the other computer's box", p.drafts.value["website"])
        assertNull(p.returned.value["website"])
        assertNull("and its box says nothing about a post it never made", p.boxes.value["website"])
    }

    @Test fun aReadThatThrowsIsAMissNotAnEndedSession() = runBlocking {
        var calls = 0
        val p = RoomsPoller({ r -> calls++; if (calls == 1) reply(mapOf("projects" to listOf(mapOf("id" to "a", "name" to "A")))) else error("the cookie jar is updating") },
            { "tok" }, sleep = { if (calls >= 2) awaitCancellation() else yield() })
        val job = launch { p.runList(mac) }
        withTimeout(5_000) { while (calls < 2 || p.list.value.failures < 1) yield() }
        job.cancel()
        val s = p.list.value
        assertEquals("counted as one missed read", 1, s.failures)
        assertFalse("never an ended session", s.ended)
        assertNull("and never the 401 grace", s.unauthorizedSince)
        assertTrue("the list stays up", Rooms.listShown(s))
    }

    @Test fun anEarlierPageThatThrowsShowsTryAgain() = runBlocking {
        val p = RoomsPoller({ error("the cookie jar is updating") }, { "tok" }, sleep = { yield() })
        p.open("spring", emptyMap())
        setRoom(p, Rooms.roomAfterRead(p.room.value!!, 1, room(postRow("m1", 1), olderCount = 1, cursor = "c1"), emptyMap(), 0L))
        p.loadOlder(mac)   // never throws out to the screen's scope
        assertTrue("Try again", p.room.value!!.olderFailed)
        assertFalse(p.room.value!!.loadingOlder)
    }

    @Test fun wordsPostedWhileAnotherIsOnItsWayComeBack() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ gate.await() }, { "tok" }, sleep = { yield() })
        val job = launch { p.submit(mac, "spring", "first") }
        withTimeout(5_000) { while (p.boxes.value["spring"]?.sending != true) yield() }
        p.submit(mac, "spring", "second")
        assertEquals("not dropped: back in the box", "second", p.drafts.value["spring"])
        gate.complete(reply(mapOf("delivery" to mapOf("state" to "placed"))))
        job.join()
    }

    @Test fun aPostThatThrowsNeverLeavesTheBoxSending() = runBlocking {
        val p = RoomsPoller({ error("the cookie jar is updating") }, { "tok" }, sleep = { yield() })
        p.submit(mac, "spring", "hello")
        assertFalse(p.boxes.value["spring"]?.sending == true)
        assertEquals(Rooms.unsureLine, p.boxes.value["spring"]?.line)
        assertEquals("the words come back", "hello", p.drafts.value["spring"])
    }

    @Test fun anotherComputerDropsTheRoomAndItsWords() {
        val p = RoomsPoller({ awaitCancellation() }, { "tok" })
        p.macIs(mac)
        p.open("spring", emptyMap())
        p.setDraft("spring", "for the first computer")
        p.macIs(mac)
        assertEquals("the same computer: nothing changes", "spring", p.room.value?.project)
        p.macIs("https://other.kosmosplus.com/")
        assertNull("another computer: the room is closed", p.room.value)
        assertNull("and words written for the first are never posted to it", p.drafts.value["spring"])
    }

    @Test fun aMissedReadKeepsTheListAndCounts() {
        var s = Rooms.listAfterRead(Rooms.ListState(), mac, projects("alpha"), 0L)
        assertTrue(Rooms.listShown(s))
        repeat(3) { s = Rooms.listAfterRead(s, mac, reply(null, 502), 0L) }
        assertTrue("the list as last read stays", Rooms.listShown(s))
        assertTrue("and says it is behind after three misses", Rooms.listBehind(s))
        s = Rooms.listAfterRead(s, mac, projects("alpha"), 0L)
        assertFalse("a good read clears it", Rooms.listBehind(s))
        val other = Rooms.listAfterRead(s, "https://other.kosmosplus.com/", reply(null, 502), 0L)
        assertFalse("another Mac starts fresh: nothing of the first one's list", Rooms.listShown(other))
        assertTrue("no session to send reads as ended", Rooms.listAfterRead(Rooms.ListState(), mac, null, 0L).ended)
    }

    @Test fun aPostWakesTheOneLoopToReadAtOnce() = runBlocking {
        val sleeping = CompletableDeferred<Unit>()
        val (send, asked) = scripted(
            room(postRow("m1", 1)),
            reply(mapOf("ok" to true)),                                // seen, after the first read
            reply(mapOf("delivery" to mapOf("state" to "placed"))),   // the post
            room(postRow("m1", 1), postRow("m2", 2)),                  // the read the post asked for
            reply(mapOf("ok" to true)),                                // seen again: a newer post
        )
        // The wait between reads never ends by itself here: only a wake moves the loop on.
        val p = RoomsPoller(send, { "tok" }, sleep = { sleeping.complete(Unit); awaitCancellation() })
        p.open("spring", mapOf("eli" to "Eli"))
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { sleeping.await() }
        assertEquals(listOf("m1"), p.room.value!!.rows!!.map { it.id })
        val result = p.post(mac, "spring", "  hello  ")
        assertEquals(Rooms.PostResult.Posted(null), result)
        withTimeout(5_000) { while (asked.size < 5) yield() }
        job.cancel()
        val posts = asked.filter { it.url.endsWith("/room") }
        assertEquals("the post was sent once", 1, posts.size)
        assertEquals(mapOf("text" to "hello"), posts[0].body)
        assertEquals("one read, the post, one read: never two reads in the air",
            listOf("read", "seen", "post", "read", "seen"),
            asked.map { when { it.url.endsWith("/seen") -> "seen"; it.method == "POST" -> "post"; else -> "read" } })
        assertEquals(listOf("m1", "m2"), p.room.value!!.rows!!.map { it.id })
    }

    @Test fun aRefusedPostAsksForNoRead() = runBlocking {
        // The room's loop runs and waits; its wait never ends by itself, so only a wake could make it read again.
        val sleeping = CompletableDeferred<Unit>()
        val (send, asked) = scripted(room(postRow("m1", 1)), reply(mapOf("ok" to true)), reply(mapOf("error" to "it is quiet hours"), 403))
        val p = RoomsPoller(send, { "tok" }, sleep = { sleeping.complete(Unit); awaitCancellation() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { sleeping.await(); while (asked.size < 2) yield() }
        assertEquals(Rooms.PostResult.Refused("It is quiet hours."), p.post(mac, "spring", "hello"))
        repeat(20) { yield() }
        job.cancel()
        assertEquals("the read, its seen, the refused post: no read after it",
            listOf("read", "seen", "post"), asked.map { when { it.url.endsWith("/seen") -> "seen"; it.method == "POST" -> "post"; else -> "read" } })
        assertEquals("no session: refused before anything is sent", Rooms.PostResult.Refused("We cannot reach your computer right now, so nothing was posted."),
            RoomsPoller(send, { null }, sleep = { yield() }).also { it.open("spring", emptyMap()) }.post(mac, "spring", "hello"))
        assertEquals(3, asked.size)
        assertEquals(Rooms.PostResult.Refused(Rooms.tooLong), p.post(mac, "spring", "a".repeat(10_001)))
        assertEquals("too long: nothing sent", 3, asked.size)
    }

    @Test fun anEarlierPageGoesAboveAndAMovedRoomDropsIt() = runBlocking {
        val (send, asked) = scripted(room(postRow("m0", 0), olderCount = 0, cursor = null))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        p.open("spring", emptyMap())
        // A room already read, with an earlier page behind cursor c1.
        var s = Rooms.roomAfterRead(p.room.value!!, 1, room(postRow("m1", 1), olderCount = 1, cursor = "c1"), emptyMap(), 0L)
        setRoom(p, s)
        p.loadOlder(mac)
        assertTrue(asked.single().url.endsWith("&cursor=c1"))
        assertEquals(listOf("m0", "m1"), p.room.value!!.rows!!.map { it.id })
        assertNull("the start of the room: nothing left to read", p.room.value!!.older!!.cursor)
        assertFalse(Rooms.canLoadOlder(p.room.value!!))
        // The pure step: an earlier page for a cursor the room no longer holds is dropped.
        s = Rooms.RoomState("spring", rows = emptyList(), older = Rooms.Older(5, "c2"), loadingOlder = true)
        val dropped = Rooms.olderAfterRead(s, "c1", room(postRow("m0", 0)), emptyMap())
        assertEquals("dropped, nothing added", emptyList<String>(), dropped.rows!!.map { it.id })
        assertFalse(dropped.loadingOlder)
        val failed = Rooms.olderAfterRead(s, "c2", reply(null, 502), emptyMap())
        assertTrue("a failed earlier read says so, with Try again", failed.olderFailed)
        val shown = Rooms.roomAfterRead(Rooms.RoomState("spring"), 1, room(postRow("m1", 1), olderCount = 5, cursor = "c2"), emptyMap(), 0L)
            .copy(olderFailed = true)
        val stillThere = Rooms.roomAfterRead(shown, 2, room(postRow("m1", 1), postRow("m2", 2), olderCount = 5, cursor = "c2"), emptyMap(), 0L)
        assertTrue("a re-read keeping the same earlier page keeps its Try again", stillThere.olderFailed)
        val moved = Rooms.roomAfterRead(shown, 2, room(postRow("m9", 9), olderCount = 3, cursor = "c3"), emptyMap(), 0L)
        assertEquals("premise: no overlap, so the rows were replaced and the cursor moved", "c3", moved.older?.cursor)
        assertFalse("one that moved the earlier page drops it", moved.olderFailed)
    }

    // MARK: kosmos#11154, the Mac refuses the earlier page's place because its row has gone

    /** A Mac holding [live] (id to stored time, in its order) that cuts pages and checks cursors as server.js's room route. */
    private class FakeMac(var live: List<Pair<String, String>>, val size: Int = 2) {
        val cursors = mutableListOf<String?>()
        var before: (String?) -> BoardReply? = { null }
        private fun key(i: Int) = live[i].second + "|" + (i - live.indexOfFirst { it.second == live[i].second })
        fun page(cursor: String?): BoardReply {
            val end = if (cursor == null) live.size else live.indices.firstOrNull { key(it) == cursor }
                ?: return BoardReply(400, mapOf("error" to "that place in the room is not one this room has"), contentType = "application/json")
            val from = maxOf(0, end - size)
            return BoardReply(200, mapOf("ok" to true, "olderCount" to from, "olderCursor" to if (from > 0 && from < end) key(from) else null,
                "rows" to (from until end).map { mapOf("kind" to "post", "id" to live[it].first, "from" to "eli", "text" to live[it].first,
                    "at" to live[it].second, "key" to key(it)) }), contentType = "application/json")
        }
        val send: suspend (BoardRequest) -> BoardReply = { r ->
            val c = r.url.substringAfter("&cursor=", "").ifEmpty { null }?.let { java.net.URLDecoder.decode(it, "UTF-8") }
            cursors += c
            before(c) ?: page(c)
        }
        fun drop(vararg ids: String) { live = live.filter { it.first !in ids } }
    }
    private fun minute(m: Int) = "2026-10-22T15:%02d:00.000Z".format(m)
    private fun macOf(n: Int, size: Int = 2) = FakeMac((1..n).map { "m$it" to minute(it) }, size)
    private fun readNewest(p: RoomsPoller, m: FakeMac) =
        setRoom(p, Rooms.roomAfterRead(p.room.value!!, p.room.value!!.landed + 1, m.page(null), emptyMap(), 0L))
    private fun opened(m: FakeMac) = RoomsPoller(m.send, { "tok" }, sleep = { yield() }).also { it.open("spring", emptyMap()); readNewest(it, m) }
    private fun ids(p: RoomsPoller) = p.room.value!!.rows!!.map { it.id }

    @Test fun earlierMessagesLoadAfterTheOldestShownPostIsDeleted() = runBlocking {
        val m = macOf(8)
        val p = opened(m)
        p.loadOlder(mac)
        assertEquals("premise: an earlier page is loaded", listOf("m5", "m6", "m7", "m8"), ids(p))
        m.drop("m5"); m.cursors.clear()
        readNewest(p, m)
        assertEquals("premise: the newest page cannot show that it went", minute(5) + "|0", p.room.value!!.older!!.cursor)
        p.loadOlder(mac)
        assertEquals("refused once, then read from the next shown row", listOf<String?>(minute(5) + "|0", minute(6) + "|0"), m.cursors)
        assertEquals("nothing is skipped; the deleted post stays until the room is reopened", listOf("m3", "m4", "m5", "m6", "m7", "m8"), ids(p))
        assertEquals("the page's own count", 2, p.room.value!!.older!!.count)
        assertFalse(p.room.value!!.olderFailed)
        assertFalse(p.room.value!!.loadingOlder)
        p.loadOlder(mac)
        assertEquals("and on to the start", (1..8).map { "m$it" }, ids(p))
    }

    @Test fun twoDeletedInARowAreBothSteppedPast() = runBlocking {
        val m = macOf(8)
        val p = opened(m)
        p.loadOlder(mac)
        m.drop("m5", "m6"); m.cursors.clear()
        p.loadOlder(mac)
        assertEquals(listOf<String?>(minute(5) + "|0", minute(6) + "|0", minute(7) + "|0"), m.cursors)
        assertEquals(listOf("m3", "m4", "m5", "m6", "m7", "m8"), ids(p))
    }

    @Test fun aRefusedTimeIsLeftForTheNextLaterOneAndNothingIsSkipped() = runBlocking {
        // a (the oldest shown) and b share a time with x and y, not shown yet; a and b go.
        val t = minute(3)
        val m = FakeMac(listOf("x" to t, "y" to t, "a" to t, "b" to t, "n" to minute(5), "o" to minute(6)))
        val p = opened(m)
        p.loadOlder(mac)
        assertEquals("premise: the place is inside the shared time", t + "|2", p.room.value!!.older!!.cursor)
        m.drop("a", "b"); m.cursors.clear()
        p.loadOlder(mac)
        assertEquals("the next later time, not the same time again", listOf<String?>("$t|2", minute(5) + "|0"), m.cursors)
        assertTrue("x and y, never shown before, are read", ids(p).containsAll(listOf("x", "y")))
    }

    @Test fun moreThanFiveGoneSaysTryAgainWhichGetsFurther() = runBlocking {
        val m = macOf(20, size = 8)
        val p = opened(m)
        p.loadOlder(mac)
        assertEquals("premise", "m5", ids(p).first())
        m.drop(*(5..11).map { "m$it" }.toTypedArray()); m.cursors.clear()
        val count = p.room.value!!.older!!.count
        p.loadOlder(mac)
        assertEquals("the refused read and five after it", (5..10).map { minute(it) + "|0" }, m.cursors)
        assertTrue("then Try again", p.room.value!!.olderFailed)
        assertFalse(p.room.value!!.loadingOlder)
        assertEquals("a step moves the place, not the count", count, p.room.value!!.older!!.count)
        m.cursors.clear()
        p.loadOlder(mac)
        assertEquals("Try again starts further on", listOf<String?>(minute(11) + "|0", minute(12) + "|0"), m.cursors)
        assertFalse(p.room.value!!.olderFailed)
        assertEquals((1..20).map { "m$it" }, ids(p))
    }

    @Test fun withNoLaterPlaceTheNextNewestReadGivesOne() = runBlocking {
        val m = macOf(8)
        val p = opened(m)
        // The refused place is after every row shown (a place of the last row's time that no longer exists).
        setRoom(p, p.room.value!!.copy(older = Rooms.Older(4, minute(8) + "|9")))
        p.loadOlder(mac)
        assertTrue("Try again, for now", p.room.value!!.olderFailed)
        assertEquals("the place is kept until a newest read", minute(8) + "|9", p.room.value!!.older!!.cursor)
        readNewest(p, m)
        assertEquals("that page's own count and place", Rooms.Older(6, minute(7) + "|0"), p.room.value!!.older)
        assertFalse("so Try again is gone", p.room.value!!.olderFailed)
        assertFalse(p.room.value!!.placeLost)
        p.loadOlder(mac)
        assertEquals(listOf("m5", "m6", "m7", "m8"), ids(p))
    }

    @Test fun anEarlierPageThatLandsEndsALostPlace() = runBlocking {
        val m = macOf(8)
        val p = opened(m)
        setRoom(p, p.room.value!!.copy(placeLost = true))
        p.loadOlder(mac)
        assertFalse("premise: the page landed", p.room.value!!.olderFailed)
        assertFalse(p.room.value!!.placeLost)
    }

    @Test fun aRefreshThatMovesThePlaceDuringTheStepsStopsThem() = runBlocking {
        val m = macOf(8)
        val p = opened(m)
        p.loadOlder(mac)
        m.drop("m5"); m.cursors.clear()
        m.before = { c ->
            // While the second read is out, so much arrives that the newest page replaces the room.
            if (c == minute(6) + "|0") { m.live = m.live + listOf("n1" to minute(30), "n2" to minute(31)); readNewest(p, m) }
            null
        }
        p.loadOlder(mac)
        assertEquals("no read after the one it landed during", 2, m.cursors.size)
        assertEquals("the replaced room, with nothing of the old page in it", listOf("n1", "n2"), ids(p))
        assertEquals(minute(30) + "|0", p.room.value!!.older!!.cursor)
        assertFalse(p.room.value!!.loadingOlder)
        assertFalse(p.room.value!!.olderFailed)
    }

    @Test fun anyOtherFailureKeepsThePlace() = runBlocking {
        for (status in listOf(503, 502, 401, 404, 0)) {
            val m = macOf(8)
            val p = opened(m)
            m.before = { BoardReply(status, null) }
            p.loadOlder(mac)
            assertEquals("$status: read once", 1, m.cursors.size)
            assertEquals("$status: the same place", minute(7) + "|0", p.room.value!!.older!!.cursor)
            assertTrue("$status: Try again", p.room.value!!.olderFailed)
            assertFalse(p.room.value!!.placeLost)
        }
    }

    @Test fun anotherRoomOrComputerDuringTheStepsStopsThem() = runBlocking {
        val changes = mapOf<String, (RoomsPoller) -> Unit>(
            "another room" to { p -> p.open("autumn", emptyMap()) },
            "another computer" to { p -> p.macIs("https://other.kosmosplus.com/"); p.open("spring", emptyMap()) })
        for ((what, change) in changes) {
            val m = macOf(8)
            val p = RoomsPoller(m.send, { "tok" }, sleep = { yield() })
            p.macIs(mac); p.open("spring", emptyMap()); readNewest(p, m)
            m.drop("m7")
            m.before = { if (m.cursors.size == 2) change(p); null }
            p.loadOlder(mac)
            assertEquals("$what: no read after the one it changed during", 2, m.cursors.size)
            assertNull("$what: nothing of the old room is put in it", p.room.value!!.rows)
            assertFalse("$what: not left loading", p.room.value!!.loadingOlder)
        }
    }

    @Test fun cancelledBetweenStepsItCanBeReadAgain() = runBlocking {
        val m = macOf(8)
        val second = CompletableDeferred<Unit>()
        val p = RoomsPoller({ r -> if (m.cursors.size == 1) { second.complete(Unit); awaitCancellation() } else m.send(r) }, { "tok" }, sleep = { yield() })
        p.open("spring", emptyMap()); readNewest(p, m)
        m.drop("m7")
        val job = launch { p.loadOlder(mac) }
        withTimeout(5_000) { second.await() }
        assertTrue("premise: still loading between steps", p.room.value!!.loadingOlder)
        job.cancel(); job.join()
        assertTrue(Rooms.canLoadOlder(p.room.value!!))
        assertEquals("the moved place is kept", minute(8) + "|0", p.room.value!!.older!!.cursor)
    }

    @Test fun aNewestPageReadLandingLateChangesNothing() {
        val s0 = Rooms.RoomState("spring")
        val newer = Rooms.roomAfterRead(s0, 2, room(postRow("m1", 1), postRow("m2", 2)), emptyMap(), 0L)
        val late = Rooms.roomAfterRead(newer, 1, reply(null, 502), emptyMap(), 0L)
        assertEquals("read 1 landing after read 2 changes nothing", newer, late)
        val failed = Rooms.roomAfterRead(newer, 3, reply(null, 502), emptyMap(), 0L)
        assertTrue("a later failed read: shown rows kept, marked behind", failed.failed && failed.rows!!.size == 2)
        val gap = Rooms.roomAfterRead(newer, 4, BoardReply(401, null, contentType = json), emptyMap(), 0L)
        assertFalse("one 401 in a read room never closes it", gap.ended)
        assertEquals("and its rows stay", newer.rows, gap.rows)
        val ended = Rooms.roomAfterRead(gap, 5, BoardReply(401, null, contentType = json), emptyMap(), 15_000L)
        assertTrue("15 s of them does", ended.ended)
        val cold = Rooms.roomAfterRead(s0, 6, BoardReply(401, null, contentType = json), emptyMap(), 0L)
        assertFalse("a room not yet read has the grace too (the list may be up inside its own)", cold.ended)
        assertTrue("and still ends after it", Rooms.roomAfterRead(cold, 7, BoardReply(401, null, contentType = json), emptyMap(), 15_000L).ended)
        assertTrue("the gate's sign-in page ends it at once", Rooms.roomAfterRead(s0, 8, BoardReply(200, null, contentType = "text/html"), emptyMap(), 0L).ended)
        val held = Rooms.roomAfterRead(s0, 1, reply(mapOf("rows" to emptyList<Any>(), "held" to mapOf("until" to "2026-10-22T16:00:00.000Z"))), emptyMap(), 0L)
        assertTrue(held.held)
        assertEquals(1792684800000L, held.heldUntil)
        assertTrue(Rooms.heldNotice(held.heldUntil) { "4:00 PM" }.contains("Otherwise it should lift on its own by 4:00 PM."))
        assertFalse(Rooms.heldNotice(null) { "x" }.contains("Otherwise"))
    }

    @Test fun theWordsComeBackWhenTheyDidNotGoOrItCannotBeTold() = runBlocking {
        val (send, asked) = scripted(
            reply(mapOf("error" to "it is quiet hours"), 403),
            reply(null, 502),
            reply(mapOf("delivery" to mapOf("state" to "placed"))),
        )
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        p.setDraft("spring", "first")
        p.submit(mac, "spring", "first")
        assertEquals("refused: back in the box", "first", p.drafts.value["spring"])
        assertEquals("Not posted. It is quiet hours.", p.boxes.value["spring"]?.line)
        assertEquals("handed to the screen once, whatever the draft did between frames", "first", p.returned.value["spring"])
        p.takeReturned("spring")
        assertNull("taken: not handed again", p.returned.value["spring"])
        p.setDraft("spring", "second")
        assertNull("typing clears the line", p.boxes.value["spring"]?.line)
        p.submit(mac, "spring", "second")
        assertEquals("unsure: back in the box too (the iPhone's RoomStore.post)", "second", p.drafts.value["spring"])
        assertEquals("second", p.returned.value["spring"])
        p.takeReturned("spring")
        assertEquals(Rooms.unsureLine, p.boxes.value["spring"]?.line)
        p.submit(mac, "spring", "third")
        assertEquals("kept: the box stays empty", "", p.drafts.value["spring"])
        assertNull("and nothing is handed back", p.returned.value["spring"])
        assertFalse(p.boxes.value["spring"]?.sending == true)
        assertEquals("each post sent once, to the room, with its own words",
            listOf("first", "second", "third").map { "POST " + mac + "api/project/spring/room " + mapOf("text" to it) },
            asked.map { it.method + " " + it.url + " " + it.body })
        assertNull(p.boxes.value["spring"]?.line)
    }

    @Test fun wordsTypedMeanwhileAreNeverOverwritten() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ gate.await() }, { "tok" }, sleep = { yield() })
        val job = launch { p.submit(mac, "spring", "old words") }
        withTimeout(5_000) { while (p.boxes.value["spring"]?.sending != true) yield() }
        p.setDraft("spring", "new words")
        gate.complete(reply(null, 502))
        job.join()
        assertEquals("the person's newer words stay; the old ones are not put over them", "new words", p.drafts.value["spring"])
    }

    @Test fun anEarlierPageCancelledOnItsWayCanBeReadAgain() = runBlocking {
        val asked = CompletableDeferred<Unit>()
        val p = RoomsPoller({ asked.complete(Unit); awaitCancellation() }, { "tok" }, sleep = { yield() })
        p.open("spring", emptyMap())
        setRoom(p, Rooms.roomAfterRead(p.room.value!!, 1, room(postRow("m1", 1), olderCount = 1, cursor = "c1"), emptyMap(), 0L))
        val job = launch { p.loadOlder(mac) }
        withTimeout(5_000) { asked.await() }
        assertTrue("premise: loading", p.room.value!!.loadingOlder)
        job.cancel(); job.join()
        assertFalse("not left loading, so it can be read again", p.room.value!!.loadingOlder)
        assertTrue(Rooms.canLoadOlder(p.room.value!!))
    }

    @Test fun theBoardPageOverTheTab() {
        val p = RoomsPoller({ awaitCancellation() }, { "tok" })
        val list = Rooms.listAfterRead(Rooms.ListState(), mac, projects("alpha"), 0L)
        assertTrue(io.kosmos.app.rooms.roomsListShown(true, mac, list, boardOver = false))
        p.openBoard()
        assertTrue(p.boardOver.value)
        assertFalse("the board page shows instead of the list", io.kosmos.app.rooms.roomsListShown(true, mac, list, boardOver = p.boardOver.value))
        p.closeBoard()
        assertTrue(io.kosmos.app.rooms.roomsListShown(true, mac, list, boardOver = p.boardOver.value))
        assertFalse("another tab: never", io.kosmos.app.rooms.roomsListShown(false, mac, list, false))
        assertFalse("another Mac's list: never", io.kosmos.app.rooms.roomsListShown(true, "https://other.kosmosplus.com/", list, false))
    }

    @Test fun aPostInOneRoomNeverChangesAnothersBox() = runBlocking {
        val a = CompletableDeferred<BoardReply>()
        val b = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ r -> if (r.url.contains("/alpha/")) a.await() else b.await() }, { "tok" }, sleep = { yield() })
        val ja = launch { p.submit(mac, "alpha", "to alpha") }
        val jb = launch { p.submit(mac, "beta", "to beta") }
        withTimeout(5_000) { while (p.boxes.value["alpha"]?.sending != true || p.boxes.value["beta"]?.sending != true) yield() }
        a.complete(reply(mapOf("delivery" to mapOf("state" to "placed"))))
        ja.join()
        assertTrue("beta's post is still on its way after alpha's lands", p.boxes.value["beta"]?.sending == true)
        p.submit(mac, "beta", "again")
        assertTrue("and a second Post there while it is is not sent", p.boxes.value["beta"]?.sending == true)
        b.complete(reply(mapOf("delivery" to mapOf("state" to "placed"))))
        jb.join()
        assertFalse(p.boxes.value["beta"]?.sending == true)
    }

    @Test fun aReadRoomIsMarkedSeenOnceAndAgainForANewerPost() = runBlocking {
        val ok = reply(mapOf("ok" to true))
        val (send, asked) = scripted(room(postRow("m1", 1)), ok, room(postRow("m1", 1)), room(postRow("m1", 1), postRow("m2", 2)), ok)
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (asked.size < 6) yield() }
        job.cancel()
        assertEquals("seen after the first read, not again for the same newest post, again for a newer one",
            listOf("room", "seen", "room", "room", "seen", "room"), asked.take(6).map { if (it.url.endsWith("/seen")) "seen" else "room" })
        assertEquals("POST", asked[1].method)
        assertEquals(mac + "api/project/spring/seen", asked[1].url)
    }

    @Test fun aNewestPageWithNothingDrawableNeverClearsTheRoom() {
        val shown = Rooms.roomAfterRead(Rooms.RoomState("spring"), 1, room(postRow("m1", 1), olderCount = 5, cursor = "c1"), emptyMap(), 0L)
        val blank = Rooms.roomAfterRead(shown, 2, room(olderCount = 7, cursor = "c9"), emptyMap(), 0L)
        assertEquals("the rows shown stay", listOf("m1"), blank.rows!!.map { it.id })
        assertEquals("and the earlier page with them", "c1", blank.older?.cursor)
        val gap = Rooms.roomAfterRead(shown, 3, room(postRow("m9", 9), olderCount = 7, cursor = "c9"), emptyMap(), 0L)
        assertEquals("control: a page with rows and no overlap still replaces", listOf("m9"), gap.rows!!.map { it.id })
    }

    @Test fun anUnsurePostFoundInTheRoomClearsTheBoxSoItIsNotPostedTwice() = runBlocking {
        val mine = mapOf("kind" to "post", "id" to "m5", "operator" to true, "text" to "hello", "at" to "2026-10-22T15:05:00.000Z")
        // Answered by kind, not by order: the read before the post shows m1; once the post has left, the room shows it too.
        var posted = false
        val sleeping = CompletableDeferred<Unit>()
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> { posted = true; BoardReply(0, null) }   // no answer: it cannot be told
                posted -> room(postRow("m1", 1), mine)
                else -> room(postRow("m1", 1))
            }
        }, { "tok" }, sleep = { sleeping.complete(Unit); awaitCancellation() })   // only a wake ends a wait
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { sleeping.await() }   // the loop has read and is waiting
        p.submit(mac, "spring", "hello")
        assertEquals("unsure: the words come back", "hello", p.drafts.value["spring"])
        assertEquals(Rooms.unsureLine, p.boxes.value["spring"]?.line)
        // The unsure post's wake makes the waiting loop read now; without it this wait never ends.
        withTimeout(5_000) { while (p.kept.value["spring"] == null) yield() }
        job.cancel()
        assertEquals("the room shows it: the box is told it went", "hello", p.kept.value["spring"])
        assertEquals("and the kept words leave the draft", "", p.drafts.value["spring"])
        assertNull("the could-not-tell line goes", p.boxes.value["spring"]?.line)
        assertTrue("and its bubble goes: the row replaces it", p.pending.value["spring"].isNullOrEmpty())
    }

    @Test fun aTabPressClosesTheRoomOnlyFromProjectsAndNeverPastABoardPage() {
        val P = io.kosmos.app.shell.AppTabs.Tab.PROJECTS; val T = io.kosmos.app.shell.AppTabs.Tab.TODAY
        assertTrue(io.kosmos.app.rooms.roomsPressClosesRoom(P, P, boardOver = false))
        assertFalse("a board page over the room: that press closes the page only", io.kosmos.app.rooms.roomsPressClosesRoom(P, P, boardOver = true))
        assertFalse("arriving on Projects from another tab keeps the room", io.kosmos.app.rooms.roomsPressClosesRoom(P, T, boardOver = false))
        assertFalse("another tab pressed", io.kosmos.app.rooms.roomsPressClosesRoom(T, P, boardOver = false))
    }

    @Test fun aProjectsPressNeverRunsTheBoardScriptIntoTheHandedBackSignIn() {
        val P = io.kosmos.app.shell.AppTabs.Tab.PROJECTS; val T = io.kosmos.app.shell.AppTabs.Tab.TODAY
        val handedBack = Rooms.ListState(handBack = true)
        assertFalse(io.kosmos.app.rooms.roomsPressReachesBoard(P, handedBack))
        assertTrue("another tab still reaches the board after a sign-in", io.kosmos.app.rooms.roomsPressReachesBoard(T, handedBack))
        assertTrue("control: no hand-back", io.kosmos.app.rooms.roomsPressReachesBoard(P, Rooms.ListState()))
    }

    @Test fun theBoardPageUnderTheListIsReloadedOnceACloseIsOwedAndAListCoversIt() {
        assertTrue("the Projects list, or the Agents list a press went to, covers it", io.kosmos.app.rooms.roomsReloadUnderList(owed = true, boardOver = false, covered = true))
        assertFalse("closed onto a tab where the WebView shows (its own press drives the page)", io.kosmos.app.rooms.roomsReloadUnderList(true, false, covered = false))
        assertFalse("still open", io.kosmos.app.rooms.roomsReloadUnderList(true, true, true))
        assertFalse("nothing owed (no page closed, or a press moved the board since)", io.kosmos.app.rooms.roomsReloadUnderList(false, false, true))
    }

    /**
     * The poller's side of a notification tapped on Projects (MainActivity's LaunchedEffect(pushTap) makes the openBoard
     * call; that Compose wiring itself has no test here, as no BoardHost effect does).
     */
    @Test fun aBoardPageOpenedOverProjectsSurvivesAChangeOfComputer() {
        val p = RoomsPoller({ awaitCancellation() }, { "tok" })
        val other = "https://other.kosmosplus.com/"
        p.macIs(mac)
        val list = Rooms.listAfterRead(Rooms.ListState(), mac, projects("alpha"), 0L)
        assertTrue("before the tap the list covers the WebView", io.kosmos.app.rooms.roomsListShown(true, mac, list, p.boardOver.value))
        p.openBoard()
        assertFalse("the tapped page is in view", io.kosmos.app.rooms.roomsListShown(true, mac, list, p.boardOver.value))
        p.macIs(other)   // the notification was for another computer: the page settles there
        assertTrue("it stays over the tab on the new computer", p.boardOver.value)
        val otherList = Rooms.listAfterRead(Rooms.ListState(), other, projects("beta"), 0L)
        assertFalse("so the new computer's list never covers it", io.kosmos.app.rooms.roomsListShown(true, other, otherList, p.boardOver.value))
        assertFalse("and an owed reload never lands on it, even with a list up", io.kosmos.app.rooms.roomsReloadUnderList(owed = true, boardOver = p.boardOver.value, covered = true))
        p.closeBoard()
        assertTrue("Close: the list again", io.kosmos.app.rooms.roomsListShown(true, other, otherList, p.boardOver.value))
        assertTrue("and the owed reload moves the WebView off the page", io.kosmos.app.rooms.roomsReloadUnderList(owed = true, boardOver = p.boardOver.value, covered = true))
    }

    @Test fun aNotificationTappedOnProjectsOpensAsABoardPage() {
        assertTrue("on Projects the list may cover the WebView", io.kosmos.app.rooms.roomsPushOpensBoard(projectsTab = true, webViewReady = true))
        assertFalse("no WebView yet: nothing was loaded, so no Close bar", io.kosmos.app.rooms.roomsPushOpensBoard(projectsTab = true, webViewReady = false))
        assertFalse("another tab: the Agents side (Agents.pushOpened) or an uncovered WebView", io.kosmos.app.rooms.roomsPushOpensBoard(projectsTab = false, webViewReady = true))
    }

    @Test fun aTabPressTheBoardRefusedStillOwesTheReload() {
        assertFalse("the door opened: the board left the page", io.kosmos.app.rooms.roomsPressStillOwes("\"opened\""))
        assertTrue("a dialog over the page refused it", io.kosmos.app.rooms.roomsPressStillOwes("\"refused\""))
        assertTrue("no door on the page", io.kosmos.app.rooms.roomsPressStillOwes("\"absent\""))
        assertTrue("no answer at all", io.kosmos.app.rooms.roomsPressStillOwes(null))
        assertTrue("an answer that is not one of the door's", io.kosmos.app.rooms.roomsPressStillOwes("null"))
    }

    /** The pure decision only; MainActivity feeds it webView.url when a native list's cover changes (not tested here). */
    @Test fun aRoomOpenedOnTheBoardBeforeTheListCoveredItIsMovedOff() {
        val room = "https://studio.kosmosplus.com/?tab=projects&project=spring"
        assertTrue("the list first covers a room page", io.kosmos.app.rooms.roomsShownOwesReload(false, true, room))
        assertFalse("already covering: owed only as it comes up", io.kosmos.app.rooms.roomsShownOwesReload(true, true, room))
        assertFalse("going away", io.kosmos.app.rooms.roomsShownOwesReload(true, false, room))
        assertFalse("the board's Projects list itself", io.kosmos.app.rooms.roomsShownOwesReload(false, true, "https://studio.kosmosplus.com/?tab=projects"))
        assertFalse("an empty project", io.kosmos.app.rooms.roomsShownOwesReload(false, true, "https://studio.kosmosplus.com/?tab=projects&project="))
        assertFalse("a parameter that only ends in project", io.kosmos.app.rooms.roomsShownOwesReload(false, true, "https://studio.kosmosplus.com/?subproject=x"))
        assertFalse("no page settled yet", io.kosmos.app.rooms.roomsShownOwesReload(false, true, null))
        assertFalse("not an address", io.kosmos.app.rooms.roomsShownOwesReload(false, true, "::not a url"))
    }

    @Test fun aRoomNotReadIsNeverMarkedSeen() {
        val read = Rooms.roomAfterRead(Rooms.RoomState("spring"), 1, room(postRow("m1", 1)), emptyMap(), 0L)
        assertTrue(Rooms.shouldMarkSeen(read, null, false))
        assertFalse("same newest post, already marked", Rooms.shouldMarkSeen(read, "m1", true))
        assertFalse("a failed read", Rooms.shouldMarkSeen(read.copy(failed = true), null, false))
        assertFalse("inside the 401 grace", Rooms.shouldMarkSeen(read.copy(unauthorizedSince = 0L), null, false))
        assertFalse("nothing read yet", Rooms.shouldMarkSeen(Rooms.RoomState("spring"), null, false))
    }

    @Test fun aWakeLeftFromAnotherRoomIsDropped() = runBlocking {
        val (send, asked) = scripted(room(postRow("m1", 1)), reply(mapOf("ok" to true)))   // the read, then its seen
        val p = RoomsPoller(send, { "tok" }, sleep = { awaitCancellation() })   // only a wake ends a wait
        p.wake()   // left over (a post landed with no room loop waiting)
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (asked.size < 2) yield() }
        repeat(20) { yield() }   // room for a second read, had the old wake cut the wait short (it would be asked here)
        job.cancel()
        assertEquals("one read (and its seen), then the wait: the old wake did not cut it short", 2, asked.size)
    }

    @Test fun backFromARoomReadsTheListAtOnce() = runBlocking {
        val (send, asked) = scripted(projects("alpha"), projects("alpha"))
        val p = RoomsPoller(send, { "tok" }, sleep = { awaitCancellation() })   // only a wake ends a wait
        val job = launch { p.runList(mac) }
        withTimeout(5_000) { while (asked.size < 1 || p.list.value.list == null) yield() }
        repeat(20) { yield() }
        assertEquals("premise: one read, then the wait", 1, asked.size)
        p.back()   // a Projects press on the list itself: no room to come back from
        repeat(20) { yield() }
        assertEquals("no room open: no read", 1, asked.size)
        p.open("alpha", emptyMap())
        p.back()
        withTimeout(5_000) { while (asked.size < 2) yield() }   // without the wake this never ends
        p.open("alpha", emptyMap())
        p.close()   // the room closed for it (its project gone from the list): no second read
        repeat(20) { yield() }
        job.cancel()
        assertEquals("Back reads again; a close the list caused does not", 2, asked.size)
        assertTrue(asked.all { it.url == mac + "api/projects" })
    }

    @Test fun aBackWhileNoListLoopRanNeverCutsTheNextLoopsWait() = runBlocking {
        val (send, asked) = scripted(projects("alpha"))
        val p = RoomsPoller(send, { "tok" }, sleep = { awaitCancellation() })
        p.open("alpha", emptyMap())
        p.back()   // the tab away: no list loop
        val job = launch { p.runList(mac) }
        withTimeout(5_000) { while (asked.size < 1) yield() }
        repeat(20) { yield() }
        job.cancel()
        assertEquals("the loop's own first read only: the old Back is not a second one", 1, asked.size)
    }

    /** Puts a room state in place, as reads would have (the poller's state is otherwise only moved by its own steps). */
    private fun setRoom(p: RoomsPoller, s: Rooms.RoomState) {
        val f = RoomsPoller::class.java.getDeclaredField("_room").apply { isAccessible = true }
        @Suppress("UNCHECKED_CAST")
        (f.get(p) as kotlinx.coroutines.flow.MutableStateFlow<Rooms.RoomState?>).value = s
    }

    // MARK: kosmos#10064 the room's posts on their way and the ones that did not go

    private fun mineRow(id: String, words: String, minute: Int) =
        mapOf("kind" to "post", "id" to id, "operator" to true, "text" to words, "at" to "2026-10-22T15:%02d:00.000Z".format(minute))

    @Test fun aPostShowsAtOnceAndWhatItCameToStaysUnderIt() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        // Only posts are sent here (no room is open): the first waits on the gate, the next two answer in turn.
        val answers = ArrayDeque(listOf(reply(null, 502), reply(mapOf("delivery" to mapOf("state" to "placed")))))
        val p = RoomsPoller({ r ->
            assertEquals("POST", r.method)
            if (gate.isCompleted) answers.removeFirst() else gate.await()
        }, { "tok" }, sleep = { yield() })
        val job = launch { p.submit(mac, "spring", "first") }
        withTimeout(5_000) { while (p.boxes.value["spring"]?.sending != true) yield() }
        assertEquals("shown at once, on its way", listOf("first" to null), p.pending.value["spring"]?.map { it.words to it.line })
        gate.complete(reply(mapOf("error" to "it is quiet hours"), 403))
        job.join()
        p.submit(mac, "spring", "second")
        assertEquals("two that did not go stand together, each with what it came to",
            listOf("first" to "Not posted. It is quiet hours.", "second" to Rooms.postLine(Rooms.PostResult.Unsure)),
            p.pending.value["spring"]?.map { it.words to it.line })
        val first = p.pending.value["spring"]!!.first().id
        p.discard("spring", first)
        assertEquals("Delete takes only that one", listOf("second"), p.pending.value["spring"]?.map { it.words })
        assertEquals("and leaves the other's words to come back", "second", p.returned.value["spring"])
        p.discard("spring", p.pending.value["spring"]!!.first().id)
        assertNull("Delete on the one whose words wait takes them too", p.returned.value["spring"])
        p.submit(mac, "spring", "third")
        val kept = p.pending.value["spring"]!!.single()
        assertEquals("kept: it stays until a read shows the room", "third" to null, kept.words to kept.line)
        assertTrue("marked kept", kept.keptAt != null)
    }

    @Test fun aKeptPostGoesOnlyOnAReadStartedAfterItWasKept() = runBlocking {
        val reads = ArrayDeque(listOf(CompletableDeferred<BoardReply>(), CompletableDeferred(), CompletableDeferred()))
        val started = mutableListOf<CompletableDeferred<BoardReply>>()
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> reply(mapOf("delivery" to mapOf("state" to "placed")))
                else -> reads.removeFirst().also { started.add(it) }.await()
            }
        }, { "tok" }, sleep = { awaitCancellation() })   // only a wake ends a wait
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (started.size < 1) yield() }   // read 1 is on its way
        p.submit(mac, "spring", "hello")   // kept; it wakes the loop for a read after this one
        started[0].complete(room(postRow("m1", 1)))   // read 1 lands, from before the post was kept
        withTimeout(5_000) { while (started.size < 2) yield() }   // read 1 landed and read 2 started
        assertEquals("a read on its way before it was kept never drops it", listOf("hello"), p.pending.value["spring"]?.map { it.words })
        started[1].complete(room(postRow("m1", 1)))   // read 2 lands without the post (the Mac kept it; any read after shows it)
        withTimeout(5_000) { while (!p.pending.value["spring"].isNullOrEmpty()) yield() }
        job.cancel()
        assertTrue("the next read after it was kept drops it, matched or not (kept is kept)", p.pending.value["spring"].isNullOrEmpty())
    }

    @Test fun aRefusedPostNeverSettlesEvenWhenTheRoomShowsTheSameWords() = runBlocking {
        val sleeping = CompletableDeferred<Unit>()
        var posted = false
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> { posted = true; reply(mapOf("error" to "the room is held"), 403) }
                posted -> room(postRow("m1", 1), mineRow("m5", "hello", 5))   // someone else's same words, from another phone
                else -> room(postRow("m1", 1))
            }
        }, { "tok" }, sleep = { sleeping.complete(Unit); awaitCancellation() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { sleeping.await() }
        p.submit(mac, "spring", "hello")
        p.wake()
        withTimeout(5_000) { while (p.room.value?.rows?.any { it.id == "m5" } != true) yield() }
        job.cancel()
        assertEquals("it did not go, so a row with its words is another post: the bubble stays",
            listOf("hello" to "Not posted. The room is held."), p.pending.value["spring"]?.map { it.words to it.line })
        assertNull("and no box is told it went", p.kept.value["spring"])
    }

    @Test fun anotherComputerClearsTheRoomsPosts() = runBlocking {
        val p = RoomsPoller({ reply(null, 502) }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        p.submit(mac, "spring", "hello")
        assertEquals(1, p.pending.value["spring"]?.size)
        p.macIs("https://other.kosmosplus.com/")
        assertTrue("posts for one computer are never shown under another", p.pending.value.isEmpty())
    }

    @Test fun aSecondPostWithTheSameWordsIsNotTakenAsShownByTheKeptOne() = runBlocking {
        val reads = mutableListOf<CompletableDeferred<BoardReply>>()
        val second = CompletableDeferred<BoardReply>()
        var posts = 0
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> if (++posts == 1) reply(mapOf("delivery" to mapOf("state" to "placed"))) else second.await()
                else -> CompletableDeferred<BoardReply>().also { reads.add(it) }.await()
            }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (reads.size < 1) yield() }
        p.submit(mac, "spring", "ok")   // kept while read 1 is on its way
        reads[0].complete(room(postRow("m1", 1)))
        withTimeout(5_000) { while (reads.size < 2) yield() }
        val again = launch { p.submit(mac, "spring", "ok") }   // the same words again, on its way
        withTimeout(5_000) { while (p.pending.value["spring"]?.size != 2) yield() }
        reads[1].complete(room(postRow("m1", 1), mineRow("m9", "ok", 9)))   // shows only the first
        withTimeout(5_000) { while (p.pending.value["spring"]?.size != 1) yield() }
        assertEquals("the kept one went with its row; the second is still on its way", listOf("ok" to null),
            p.pending.value["spring"]?.map { it.words to it.line })
        second.complete(BoardReply(0, null))   // and it cannot be told
        again.join()
        assertEquals("so the person is told, and gets the words back", listOf(Rooms.postLine(Rooms.PostResult.Unsure)),
            p.pending.value["spring"]?.map { it.line })
        assertEquals("ok", p.drafts.value["spring"])
        assertEquals(Rooms.unsureLine, p.boxes.value["spring"]?.line)
        // Its wake reads again, and the room still shows only the first one's row: the row it took while the second
        // was on its way stays the first one's, through the second's answer.
        withTimeout(5_000) { while (reads.size < 3) yield() }
        reads[2].complete(room(postRow("m1", 1), mineRow("m9", "ok", 9)))
        withTimeout(5_000) { while (p.room.value?.landed != 3) yield() }
        job.cancel()
        assertEquals("still not confirmed", listOf("ok" to Rooms.postLine(Rooms.PostResult.Unsure)),
            p.pending.value["spring"]?.map { it.words to it.line })
        assertEquals("ok", p.drafts.value["spring"])
        assertEquals(Rooms.unsureLine, p.boxes.value["spring"]?.line)
    }

    @Test fun theKeptPostsRowNeverSettlesTheLaterOneOnAnyLaterRead() = runBlocking {
        val reads = mutableListOf<CompletableDeferred<BoardReply>>()
        var posts = 0
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> if (++posts == 1) reply(mapOf("delivery" to mapOf("state" to "placed"))) else BoardReply(0, null)
                else -> CompletableDeferred<BoardReply>().also { reads.add(it) }.await()
            }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (reads.size < 1) yield() }
        p.submit(mac, "spring", "ok")   // kept while read 1 is on its way
        reads[0].complete(room(postRow("m1", 1)))
        withTimeout(5_000) { while (reads.size < 2) yield() }
        p.submit(mac, "spring", "ok")   // the same words again, and it cannot be told (its wake is waiting for read 2)
        reads[1].complete(room(postRow("m1", 1), mineRow("m9", "ok", 9)))   // the first one's row: it goes
        withTimeout(5_000) { while (reads.size < 3) yield() }
        assertEquals(listOf("ok" to Rooms.postLine(Rooms.PostResult.Unsure)), p.pending.value["spring"]?.map { it.words to it.line })
        reads[2].complete(room(postRow("m1", 1), mineRow("m9", "ok", 9)))   // still only the first one's row
        withTimeout(5_000) { while (p.room.value?.landed != 3) yield() }
        job.cancel()
        assertEquals("the first one's row is never the second's, on this read or any after",
            listOf("ok" to Rooms.postLine(Rooms.PostResult.Unsure)), p.pending.value["spring"]?.map { it.words to it.line })
        assertEquals("so its words stay in the box", "ok", p.drafts.value["spring"])
        assertEquals("and the could-not-tell line stays", Rooms.unsureLine, p.boxes.value["spring"]?.line)
    }

    @Test fun theCouldNotTellLineStaysWhileAnotherPostIsStillNotConfirmed() = runBlocking {
        val reads = mutableListOf<CompletableDeferred<BoardReply>>()
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> BoardReply(0, null)   // neither can be told
                else -> CompletableDeferred<BoardReply>().also { reads.add(it) }.await()
            }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (reads.size < 1) yield() }
        reads[0].complete(room(postRow("m1", 1)))
        withTimeout(5_000) { while (p.room.value?.rows == null) yield() }
        p.submit(mac, "spring", "alpha")
        withTimeout(5_000) { while (reads.size < 2) yield() }
        reads[1].complete(room(postRow("m1", 1)))
        withTimeout(5_000) { while (p.room.value?.landed != 2) yield() }
        p.takeReturned("spring")
        p.setDraft("spring", "")
        p.submit(mac, "spring", "beta")
        withTimeout(5_000) { while (reads.size < 3) yield() }
        reads[2].complete(room(postRow("m1", 1), mineRow("m5", "alpha", 5)))   // alpha went; beta cannot be told yet
        withTimeout(5_000) { while (p.pending.value["spring"]?.size != 1) yield() }
        job.cancel()
        assertEquals(listOf("beta"), p.pending.value["spring"]?.map { it.words })
        assertEquals("beta is still not confirmed: the line above the box stays", Rooms.unsureLine, p.boxes.value["spring"]?.line)
    }

    /** A post on its way that a read shows before its answer comes; [answer] is its answer, or null for the run ending. */
    private suspend fun CoroutineScope.shownBeforeItsAnswer(answer: BoardReply?): RoomsPoller {
        val gate = CompletableDeferred<BoardReply>()
        var posted = false
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> { posted = true; gate.await() }
                posted -> room(postRow("m1", 1), mineRow("m5", "hello", 5))
                else -> room(postRow("m1", 1))
            }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.open("spring", emptyMap())
        val loop = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (p.room.value?.rows == null) yield() }
        val post = launch { p.submit(mac, "spring", "hello") }
        withTimeout(5_000) { while (!posted) yield() }
        p.wake()
        withTimeout(5_000) { while (!p.pending.value["spring"].isNullOrEmpty()) yield() }   // the read showed it
        if (answer != null) { gate.complete(answer); post.join() } else post.cancelAndJoin()
        loop.cancel()
        return p
    }

    @Test fun notConfirmedAfterTheRoomShowedItSaysNothing() = runBlocking {
        val p = shownBeforeItsAnswer(BoardReply(0, null))
        assertTrue("no bubble: it went", p.pending.value["spring"].isNullOrEmpty())
        assertNull("no words handed back", p.returned.value["spring"])
        assertEquals("", p.drafts.value["spring"].orEmpty())
        assertNull("and no could-not-tell line", p.boxes.value["spring"]?.line)
        assertFalse(p.boxes.value["spring"]?.sending == true)
    }

    @Test fun refusedAfterARowWithItsWordsBringsTheBubbleBack() = runBlocking {
        val p = shownBeforeItsAnswer(reply(mapOf("error" to "the room is held"), 403))
        assertEquals("the row was another post: the refused one comes back, marked",
            listOf("hello" to "Not posted. The room is held."), p.pending.value["spring"]?.map { it.words to it.line })
        assertEquals("hello", p.returned.value["spring"])
    }

    @Test fun theRunEndingAfterTheRoomShowedItLeavesTheBoxFree() = runBlocking {
        val p = shownBeforeItsAnswer(null)
        assertTrue(p.pending.value["spring"].isNullOrEmpty())
        assertNull(p.returned.value["spring"])
        assertEquals("a plain box: not sending, no line", RoomsPoller.Box(), p.boxes.value["spring"])
    }

    @Test fun theRunEndingWithThePostOnItsWayMarksItNotConfirmed() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ gate.await() }, { "tok" }, sleep = { yield() })
        val post = launch { p.submit(mac, "spring", "hello") }
        withTimeout(5_000) { while (p.boxes.value["spring"]?.sending != true) yield() }
        post.cancelAndJoin()
        assertEquals(listOf("hello" to Rooms.postLine(Rooms.PostResult.Unsure)), p.pending.value["spring"]?.map { it.words to it.line })
        assertEquals("hello", p.returned.value["spring"])
        assertEquals(Rooms.unsureLine, p.boxes.value["spring"]?.line)
    }

    @Test fun aKeptPostStaysThroughAReadThatFailed() = runBlocking {
        val reads = mutableListOf<CompletableDeferred<BoardReply>>()
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> reply(mapOf("delivery" to mapOf("state" to "placed")))
                else -> CompletableDeferred<BoardReply>().also { reads.add(it) }.await()
            }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (reads.size < 1) yield() }
        reads[0].complete(room(postRow("m1", 1)))
        withTimeout(5_000) { while (p.room.value?.rows == null) yield() }
        p.submit(mac, "spring", "hello")   // kept; its wake starts read 2
        withTimeout(5_000) { while (reads.size < 2) yield() }
        reads[1].complete(reply(null, 502))   // read 2, started after it was kept, fails: the old rows stay
        withTimeout(5_000) { while (p.room.value?.failed != true) yield() }
        assertEquals("a read that failed shows nothing new: the bubble stays", listOf("hello"), p.pending.value["spring"]?.map { it.words })
        p.wake()
        withTimeout(5_000) { while (reads.size < 3) yield() }
        reads[2].complete(room(postRow("m1", 1), mineRow("m5", "hello", 5)))
        withTimeout(5_000) { while (!p.pending.value["spring"].isNullOrEmpty()) yield() }
        job.cancel()
        assertTrue("the next read that shows the room drops it", p.pending.value["spring"].isNullOrEmpty())
    }

    /** A kept post, then a read started after it that [bad] answers: the bubble must stay through it. */
    private suspend fun CoroutineScope.keptThrough(bad: BoardReply, landed: (Rooms.RoomState) -> Boolean): RoomsPoller {
        val reads = mutableListOf<CompletableDeferred<BoardReply>>()
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.method == "POST" -> reply(mapOf("delivery" to mapOf("state" to "placed")))
                else -> CompletableDeferred<BoardReply>().also { reads.add(it) }.await()
            }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.open("spring", emptyMap())
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (reads.size < 1) yield() }
        reads[0].complete(room(postRow("m1", 1)))
        withTimeout(5_000) { while (p.room.value?.rows == null) yield() }
        p.submit(mac, "spring", "hello")
        withTimeout(5_000) { while (reads.size < 2) yield() }
        reads[1].complete(bad)
        withTimeout(5_000) { while (p.room.value?.let(landed) != true) yield() }
        job.cancel()
        return p
    }

    @Test fun aKeptPostStaysThroughASignedOutRead() = runBlocking {
        val p = keptThrough(BoardReply(401, null, contentType = json)) { it.unauthorizedSince != null }
        assertEquals("a 401 inside the grace shows nothing new", listOf("hello"), p.pending.value["spring"]?.map { it.words })
    }

    @Test fun aKeptPostStaysThroughAReadThatEndedTheSession() = runBlocking {
        val p = keptThrough(BoardReply(200, null, contentType = "text/html")) { it.ended }
        assertEquals("the gate's sign-in page shows nothing of the room", listOf("hello"), p.pending.value["spring"]?.map { it.words })
    }

    // MARK: kosmos#10064 Dismiss on a needs-you row

    private val cleoRow = Rooms.NeedsRow("cleo", "Cleo", "Waiting for your answer.", "Answer", "question:Which cover?")

    @Test fun aDismissThatWentReadsTheListAgainAndSaysSoOnceItLands() = runBlocking {
        val (send, asked) = scripted(reply(null, 204), reply(null, 502), projects("spring"))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        assertEquals("said only once a read landed (the second, as the first failed)", Rooms.needsDismissed,
            p.dismissNeeds(mac, "spring", cleoRow))
        assertEquals(listOf("POST " + mac + "api/project/spring/needs-dismiss", "GET " + mac + "api/projects", "GET " + mac + "api/projects"),
            asked.map { it.method + " " + it.url })
        assertEquals(mapOf("agent" to "cleo", "reason" to "question:Which cover?"), asked[0].body)
        assertEquals("the list read is the room's list", listOf("spring"), p.list.value.list?.projects?.map { it.id })
        assertTrue(p.needsFailed.value.isEmpty())
    }

    @Test fun aDismissThatWentButNoReadLandedSaysNothing() = runBlocking {
        val (send, asked) = scripted(reply(null, 204), reply(null, 502), reply(null, 502), projects("spring"))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        assertNull("twice at most, then nothing said", p.dismissNeeds(mac, "spring", cleoRow))
        assertEquals("never a third read", 3, asked.size)
    }

    @Test fun aDismissThatDidNotGoStaysUnderTheNoticeForThatRow() = runBlocking {
        val (send, asked) = scripted(reply(mapOf("error" to "no"), 500))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        assertEquals(Rooms.needsDismissFailed, p.dismissNeeds(mac, "spring", cleoRow))
        assertEquals("cleo" to Rooms.needsDismissFailed, p.failedIn("spring"))
        assertEquals("no list read after a dismiss that did not go", 1, asked.size)
        p.clearNeedsFailed("spring")
        assertNull(p.failedIn("spring"))
    }

    @Test fun aDismissAnsweredAfterTheComputerChangedSaysNothingThere() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ gate.await() }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        val job = async { p.dismissNeeds(mac, "spring", cleoRow) }
        yield()
        p.macIs("https://other.kosmosplus.com/")
        gate.complete(reply(mapOf("error" to "no"), 500))
        assertNull(job.await())
        assertTrue("and no failure line is left for the new computer's room", p.needsFailed.value.isEmpty())
    }

    private fun springNeeds(vararg who: String) = reply(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring",
        "agents" to listOf("cleo", "dana").map { s -> mapOf("sessionName" to s, "name" to s) + (if (s in who) mapOf("needsYouHere" to "trust") else emptyMap()) }))))

    @Test fun aListReadThatLeftBeforeTheDismissNeverBringsTheRowBack() = runBlocking {
        val first = CompletableDeferred<BoardReply>()
        val landed = CompletableDeferred<Unit>()   // the loop waits only once its read has landed and been looked at
        var gets = 0
        val p = RoomsPoller({ r ->
            when {
                r.method == "POST" -> reply(null, 204)
                ++gets == 1 -> first.await()   // the loop's read, on its way since before the dismiss
                else -> springNeeds()          // the dismiss's own read: the Mac has dropped cleo
            }
        }, { "tok" }, sleep = { landed.complete(Unit); awaitCancellation() })
        val loop = launch { p.runList(mac) }
        withTimeout(5_000) { while (gets < 1) yield() }
        assertEquals(Rooms.needsDismissed, p.dismissNeeds(mac, "spring", cleoRow))
        first.complete(springNeeds("cleo"))   // the older read lands last
        withTimeout(5_000) { landed.await() }
        loop.cancel()
        assertEquals("the newer read stands: nobody needs the person", emptyList<String>(),
            p.list.value.list!!.projects.single().needs.filter { it.needsYouHere != null }.map { it.session })
    }

    @Test fun aComputerChangeBetweenTheDismissAndItsReadSaysNothing() = runBlocking {
        val read = CompletableDeferred<BoardReply>()
        var gets = 0
        val p = RoomsPoller({ r -> if (r.method == "POST") reply(null, 204) else { gets++; read.await() } }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        val job = async { p.dismissNeeds(mac, "spring", cleoRow) }
        withTimeout(5_000) { while (gets < 1) yield() }
        p.macIs("https://other.kosmosplus.com/")
        read.complete(springNeeds())
        assertNull(job.await())
        assertNull("and the old computer's list is not the new one's", p.list.value.list)
        assertEquals("and no second read of a computer nobody is looking at", 1, gets)
    }

    @Test fun noSessionMeansTheDismissDidNotGo() = runBlocking {
        val (send, asked) = scripted()
        val p = RoomsPoller(send, { null }, sleep = { yield() })
        assertEquals(Rooms.needsDismissFailed, p.dismissNeeds(mac, "spring", cleoRow))
        assertTrue("nothing sent without a session", asked.isEmpty())
        assertEquals("cleo" to Rooms.needsDismissFailed, p.failedIn("spring"))
    }

    @Test fun aDismissReadThatANewerReadOvertookIsNotTakenAsLanded() = runBlocking {
        val mine = CompletableDeferred<BoardReply>()
        var gets = 0
        val p = RoomsPoller({ r ->
            when {
                r.method == "POST" -> reply(null, 204)
                else -> when (++gets) {
                    1 -> mine.await()          // the dismiss's first read, held back
                    2 -> reply(null, 502)      // the loop's read, numbered after it, fails and lands first
                    else -> springNeeds()      // the dismiss's second read
                }
            }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.macIs(mac)
        val dismiss = async { p.dismissNeeds(mac, "spring", cleoRow) }
        withTimeout(5_000) { while (gets < 1) yield() }
        val loop = launch { p.runList(mac) }
        withTimeout(5_000) { while (gets < 2) yield() }
        mine.complete(springNeeds())   // lands after the newer read: dropped, so not yet a read that landed
        assertEquals("said only after a read that was applied", Rooms.needsDismissed, dismiss.await())
        loop.cancel()
        assertEquals("so it read a second time", 3, gets)
        assertTrue("and the list on screen is the one without the row",
            p.list.value.list!!.projects.single().needs.none { it.needsYouHere != null })
    }

    @Test fun aRetryThatFailsAgainIsAFreshFailure() = runBlocking {
        val answer = CompletableDeferred<BoardReply>()
        var posts = 0
        val p = RoomsPoller({ r -> if (r.method == "POST") { posts++; if (posts == 1) reply(null, 500) else answer.await() } else springNeeds("cleo") },
            { "tok" }, sleep = { yield() })
        assertEquals(Rooms.needsDismissFailed, p.dismissNeeds(mac, "spring", cleoRow))
        assertEquals("cleo" to Rooms.needsDismissFailed, p.failedIn("spring"))
        val retry = async { p.dismissNeeds(mac, "spring", cleoRow) }
        withTimeout(5_000) { while (posts < 2) yield() }
        assertNull("the line goes while the retry is out", p.failedIn("spring"))
        answer.complete(reply(null, 500))
        assertEquals(Rooms.needsDismissFailed, retry.await())
        assertEquals("and comes back, a change the room draws and says", "cleo" to Rooms.needsDismissFailed, p.failedIn("spring"))
    }

    @Test fun dismissingAnotherRowLeavesTheFailedRowsLineUntilItsAnswer() = runBlocking {
        val answer = CompletableDeferred<BoardReply>()
        var posts = 0
        val p = RoomsPoller({ r -> if (r.method == "POST") { posts++; if (posts == 1) reply(null, 500) else answer.await() } else springNeeds("cleo") },
            { "tok" }, sleep = { yield() })
        assertEquals(Rooms.needsDismissFailed, p.dismissNeeds(mac, "spring", cleoRow))
        val dana = Rooms.NeedsRow("dana", "dana", "Asking for trust.", "Open", "trust")
        val other = async { p.dismissNeeds(mac, "spring", dana) }
        withTimeout(5_000) { while (posts < 2) yield() }
        assertEquals("Cleo's line stays while Dana's dismiss is out", "cleo" to Rooms.needsDismissFailed, p.failedIn("spring"))
        answer.complete(reply(null, 204))
        assertEquals(Rooms.needsDismissed, other.await())
        assertNull("a dismiss that went clears the project's line, as on the iPhone", p.failedIn("spring"))
    }

    @Test fun aRowsDismissGoesOnceAtATimeWhateverTheScreenRemembers() = runBlocking {
        val answer = CompletableDeferred<BoardReply>()
        var posts = 0
        val p = RoomsPoller({ r -> if (r.method == "POST") { posts++; answer.await() } else springNeeds() }, { "tok" }, sleep = { yield() })
        val first = async { p.dismissNeeds(mac, "spring", cleoRow) }
        withTimeout(5_000) { while (posts < 1) yield() }
        assertEquals("the row waits while its dismiss is out", setOf("spring" to "cleo"), p.dismissing.value)
        assertNull("a second tap from a rebuilt screen sends nothing", p.dismissNeeds(mac, "spring", cleoRow))
        assertEquals(1, posts)
        answer.complete(reply(null, 204))
        assertEquals(Rooms.needsDismissed, first.await())
        assertTrue("and stops waiting once it is answered", p.dismissing.value.isEmpty())
    }

    @Test fun aDismissCancelledOnItsWayStopsWaiting() = runBlocking {
        var posts = 0
        val p = RoomsPoller({ r -> if (r.method == "POST") { posts++; awaitCancellation() } else springNeeds() }, { "tok" }, sleep = { yield() })
        val job = launch { p.dismissNeeds(mac, "spring", cleoRow) }
        withTimeout(5_000) { while (posts < 1) yield() }
        assertEquals(setOf("spring" to "cleo"), p.dismissing.value)
        job.cancelAndJoin()
        assertTrue("a dismiss whose scope went leaves no row waiting", p.dismissing.value.isEmpty())
    }

    private fun RoomsPoller.failedIn(project: String) = needsFailed.value[project]?.let { it.session to it.said }

    @Test fun aRetryThatFailsAgainWithoutWaitingIsStillANewFailure() = runBlocking {
        var tok: String? = "tok"
        val p = RoomsPoller({ r -> if (r.method == "POST") reply(null, 500) else springNeeds("cleo") }, { tok }, sleep = { yield() })
        assertEquals(Rooms.needsDismissFailed, p.dismissNeeds(mac, "spring", cleoRow))
        val first = p.needsFailed.value["spring"]
        tok = null   // no session: the retry fails without sending, so nothing waits between the clear and the line
        assertEquals(Rooms.needsDismissFailed, p.dismissNeeds(mac, "spring", cleoRow))
        assertNotEquals("each failure a new value, so the room says it again", first, p.needsFailed.value["spring"])
    }

    @Test fun anOldComputersLateAnswerLeavesTheNewComputersDismissWaiting() = runBlocking {
        val oldAnswer = CompletableDeferred<BoardReply>()
        val newAnswer = CompletableDeferred<BoardReply>()
        var posts = 0
        val p = RoomsPoller({ r -> if (r.method == "POST") { posts++; if (posts == 1) oldAnswer.await() else newAnswer.await() } else springNeeds() },
            { "tok" }, sleep = { yield() })
        p.macIs(mac)
        val old = async { p.dismissNeeds(mac, "spring", cleoRow) }
        withTimeout(5_000) { while (posts < 1) yield() }
        val other = "https://other.kosmosplus.com/"
        p.macIs(other)
        val fresh = async { p.dismissNeeds(other, "spring", cleoRow) }
        withTimeout(5_000) { while (posts < 2) yield() }
        oldAnswer.complete(reply(null, 204))
        assertNull(old.await())
        assertEquals("the new computer's dismiss still waits", setOf("spring" to "cleo"), p.dismissing.value)
        newAnswer.complete(reply(null, 204))
        fresh.await()
        assertTrue(p.dismissing.value.isEmpty())
    }

    @Test fun aFailureLineGoesOnceItsAgentNoLongerNeedsThePerson() = runBlocking {
        var gets = 0
        val read = CompletableDeferred<Unit>()
        val p = RoomsPoller({ r -> if (r.method == "POST") reply(null, 500) else { gets++; springNeeds() } }, { "tok" },
            sleep = { read.complete(Unit); awaitCancellation() })
        assertEquals(Rooms.needsDismissFailed, p.dismissNeeds(mac, "spring", cleoRow))
        assertEquals("cleo" to Rooms.needsDismissFailed, p.failedIn("spring"))
        val loop = launch { p.runList(mac) }
        withTimeout(5_000) { read.await() }   // a read that no longer has Cleo needing the person
        loop.cancel()
        assertNull("so her old line is not shown if she comes back with a new question", p.failedIn("spring"))
    }

    // MARK: kosmos#10064 piece 3b, the room's own status read and who spoke

    private fun status(vararg working: String) = reply(mapOf("agents" to working.map {
        mapOf("sessionName" to it, "name" to it, "state" to "working", "stateProject" to "spring") }))

    @Test fun theRoomReadsStatusItselfAndIsCurrentOnceAReadLands() = runBlocking {
        val (send, asked) = scripted(status("dana"))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() }, now = { 42L })
        val job = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (asked.size < 2) yield() }   // the second read is waiting: the first was applied
        // Cancelled, not joined: the run's end (which makes the status not current) has not run yet on this one thread,
        // so what the read applied can still be checked. cancelAndJoin here would flip the assertion below.
        job.cancel()
        assertEquals(mac + "api/status", asked[0].url)
        assertTrue(Rooms.statusCurrent(p.status.value))
        assertEquals(42L, p.status.value.readAt)
        assertEquals(listOf("spring"), p.status.value.agents.map { it.stateProject })
    }

    @Test fun aStatusReadIsTimedWhenItWasAsked() = runBlocking {
        val clock = longArrayOf(100)
        var reads = 0
        val p = RoomsPoller({ reads++; if (reads == 1) { clock[0] = 900; status("dana") } else awaitCancellation() },
            { "tok" }, sleep = { yield() }, now = { clock[0] })
        val job = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (reads < 2) yield() }
        job.cancel()
        assertEquals("the time before the send, so a post landing while the answer travels is after it", 100L, p.status.value.readAt)
    }

    @Test fun eachRoomVisitWaitsForItsOwnFirstStatusRead() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        var reads = 0
        val p = RoomsPoller({
            reads++
            when (reads) {
                1 -> status("dana")
                // The first visit's second read, as the app's blocking send: its run's end comes only after the next
                // visit began, so only the next run's own start can make it not current.
                2 -> withContext(NonCancellable) { gate.await() }
                else -> awaitCancellation()
            }
        }, { "tok" }, sleep = { yield() })
        val first = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (reads < 2) yield() }
        first.cancel()
        assertTrue(Rooms.statusCurrent(p.status.value))
        val again = launch { p.runStatus(mac) }   // the room opened again: its read is still out
        withTimeout(5_000) { while (reads < 3) yield() }
        assertFalse("an old visit's status draws no line in this one", Rooms.statusCurrent(p.status.value))
        gate.complete(status("dana"))
        first.join()
        again.cancelAndJoin()
    }

    private fun stampingPoller(clock: LongArray, pages: ArrayDeque<BoardReply>, after: MutableList<Map<String, Long>>, done: CompletableDeferred<Unit>): RoomsPoller {
        lateinit var p: RoomsPoller
        p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.url.endsWith("api/status") -> status("dana")
                else -> pages.removeFirstOrNull() ?: run { done.complete(Unit); awaitCancellation() }
            }
        }, { "tok" }, sleep = { after += p.spokeAt.value["spring"].orEmpty(); clock[0] += 100; yield() }, now = { clock[0] })
        return p
    }

    @Test fun anAgentsNewPostIsStampedOnceTheRoomHasABaseline() = runBlocking {
        val clock = longArrayOf(100)
        val after = mutableListOf<Map<String, Long>>()
        val done = CompletableDeferred<Unit>()
        val p = stampingPoller(clock, ArrayDeque(listOf(room(postRow("m1", 1)), room(postRow("m1", 1), postRow("m2", 2)))), after, done)
        p.open("spring", mapOf("eli" to "Eli"))
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { done.await() }
        job.cancel()
        assertEquals("the first read stamps nobody", emptyMap<String, Long>(), after[0])
        assertEquals("the second stamps eli's new post, at the second read's time", mapOf("eli" to 200L), p.spokeAt.value["spring"])
    }

    @Test fun aComputerChangeForgetsTheStatusAndWhoSpoke() = runBlocking {
        val clock = longArrayOf(100)
        val after = mutableListOf<Map<String, Long>>()
        val pages = ArrayDeque(listOf(room(postRow("m1", 1)), room(postRow("m1", 1), postRow("m2", 2))))
        val done = CompletableDeferred<Unit>()
        val p = stampingPoller(clock, pages, after, done)
        p.open("spring", mapOf("eli" to "Eli"))
        var job = launch { p.runRoom(mac) }
        withTimeout(5_000) { done.await() }
        job.cancel()
        assertEquals("a stamp, a baseline and known ids to forget", mapOf("eli" to 200L), p.spokeAt.value["spring"])
        val statusJob = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (!Rooms.statusCurrent(p.status.value)) yield() }
        statusJob.cancelAndJoin()
        assertEquals("a status to forget", listOf("dana"), p.status.value.agents.map { it.session })
        val other = "https://other.kosmosplus.com/"
        p.macIs(other)
        assertEquals(Rooms.RoomStatus(), p.status.value)
        assertTrue(p.spokeAt.value.isEmpty())
        // The same room id on the other computer, three reads. 1: could not read the whole room, a post this computer
        // never showed: stamps nobody unless the old baseline survived. 2: whole, makes this computer's baseline. 3: a
        // new post whose id the OLD computer had shown (m2): stamps eli unless the old known ids survived.
        val start = after.size
        pages += reply(mapOf("rows" to listOf(postRow("n1", 3)), "olderCount" to 0, "olderCursor" to null, "ok" to false))
        pages += room(postRow("n1", 3))
        pages += room(postRow("n1", 3), postRow("m2", 5))
        p.open("spring", mapOf("eli" to "Eli"))
        job = launch { p.runRoom(other) }
        withTimeout(5_000) { while (pages.isNotEmpty() || p.room.value?.rows?.any { it.id == "m2" } != true) yield() }
        job.cancel()
        assertEquals("read 1 stamped nobody: the old baseline went", emptyMap<String, Long>(), after[start])
        assertEquals("read 3 stamped eli: the old known ids went", setOf("eli"), p.spokeAt.value["spring"]?.keys)
    }

    @Test fun theKnownIdsSurviveAVisitSoAReplyWhileAwayIsStamped() = runBlocking {
        val clock = longArrayOf(100)
        val after = mutableListOf<Map<String, Long>>()
        val done = CompletableDeferred<Unit>()
        val pages = ArrayDeque(listOf(room(postRow("m1", 1))))
        val p = stampingPoller(clock, pages, after, done)
        p.open("spring", mapOf("eli" to "Eli"))
        var job = launch { p.runRoom(mac) }
        withTimeout(5_000) { done.await() }
        job.cancel()
        p.close()                                        // Back: the room's own state goes
        pages += room(postRow("m1", 1), postRow("m2", 2)) // eli answered while the person was away or as they came back
        p.open("spring", mapOf("eli" to "Eli"))
        job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (p.room.value?.rows?.size != 2) yield() }
        job.cancel()
        assertEquals("the visit's first read compares against the room's last rows", setOf("eli"), p.spokeAt.value["spring"]?.keys)
    }

    @Test fun aShortPartialPageNeverMakesTheRestOfTheRoomLookNew() = runBlocking {
        val clock = longArrayOf(100)
        val after = mutableListOf<Map<String, Long>>()
        val done = CompletableDeferred<Unit>()
        val pages = ArrayDeque(listOf(room(postRow("m1", 1), postRow("m2", 2))))
        val p = stampingPoller(clock, pages, after, done)
        p.open("spring", mapOf("eli" to "Eli"))
        var job = launch { p.runRoom(mac) }
        withTimeout(5_000) { done.await() }
        job.cancel()
        p.close()
        // The next visit: its first read could read only the newest post (a short page, nothing shown to merge onto),
        // then a whole read shows both again. Neither post is news.
        pages += reply(mapOf("rows" to listOf(postRow("m2", 2)), "olderCount" to 0, "olderCursor" to null, "ok" to false))
        pages += room(postRow("m1", 1), postRow("m2", 2))
        p.open("spring", mapOf("eli" to "Eli"))
        job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (pages.isNotEmpty() || p.room.value?.rows?.size != 2) yield() }
        job.cancel()
        assertEquals("no post is new after a short partial read", emptyMap<String, Long>(), p.spokeAt.value["spring"].orEmpty())
    }

    @Test fun anEarlierPageIsNeverNews() = runBlocking {
        val clock = longArrayOf(100)
        var reads = 0
        // Each wait between reads lasts until the test sends a tick: a rendezvous, so a send returns only once the loop
        // is waiting again (the read before it applied).
        val tick = Channel<Unit>()
        val p = RoomsPoller({ r ->
            when {
                r.url.endsWith("/seen") -> reply(mapOf("ok" to true))
                r.url.contains("before=") || r.url.contains("cursor=") -> room(postRow("m0", 0))
                else -> { reads++; if (reads <= 2) room(postRow("m1", 1), olderCount = 1, cursor = "c1") else awaitCancellation() }
            }
        }, { "tok" }, sleep = { clock[0] += 100; tick.receive() }, now = { clock[0] })
        p.open("spring", mapOf("eli" to "Eli"))
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (p.room.value?.rows == null) yield() }
        p.loadOlder(mac)                                  // the loop waits for a tick meanwhile: no newest read yet
        assertEquals(listOf("m0", "m1"), p.room.value!!.rows!!.map { it.id })
        withTimeout(5_000) { tick.send(Unit); tick.send(Unit) }   // the second newest read ran and was applied
        job.cancel()
        assertEquals("an older post shown by scrolling up stamps nobody", emptyMap<String, Long>(), p.spokeAt.value["spring"].orEmpty())
    }

    @Test fun openingARoomDrawsNoLineBeforeItsOwnStatusRead() = runBlocking {
        val (send, asked) = scripted(status("dana"))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        val job = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (asked.size < 2) yield() }
        assertTrue(Rooms.statusCurrent(p.status.value))
        p.open("autumn", emptyMap())                     // before any status run for it starts
        assertFalse(Rooms.statusCurrent(p.status.value))
        job.cancelAndJoin()
    }

    @Test fun aComputerChangeMidStatusReadDropsTheOldAnswerAndAsksTheOldComputerNoMore() = runBlocking {
        val late = CompletableDeferred<BoardReply>()
        val asked = mutableListOf<BoardRequest>()
        val p = RoomsPoller({ r ->
            asked += r
            if (asked.size == 1) late.await() else awaitCancellation()
        }, { "tok" }, sleep = { yield() })
        val job = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (asked.isEmpty()) yield() }
        p.macIs("https://other.kosmosplus.com/")       // the read is still out
        late.complete(status("dana"))
        withTimeout(5_000) { job.join() }               // the run ends by itself: no next read
        assertEquals("the old computer's answer never lands", Rooms.RoomStatus(), p.status.value)
        assertEquals("and the old computer is asked no more", 1, asked.size)
    }

    @Test fun anEndedSessionDropsTheLineAtOnce() = runBlocking {
        val (send, asked) = scripted(status("dana"), BoardReply(401, null, contentType = json))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        val job = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (asked.size < 3) yield() }   // the 401 was applied: the third read is out
        assertFalse("not current after one 401, unlike an ordinary miss", Rooms.statusCurrent(p.status.value))
        job.cancelAndJoin()
    }

    @Test fun aStatusRunEndsNotCurrent() = runBlocking {
        val (send, asked) = scripted(status("dana"))
        val p = RoomsPoller(send, { "tok" }, sleep = { yield() })
        val job = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (asked.size < 2) yield() }
        assertTrue(Rooms.statusCurrent(p.status.value))
        job.cancelAndJoin()
        assertFalse("so coming back never draws the old line for a frame", Rooms.statusCurrent(p.status.value))
    }

    @Test fun aCancelledStatusRunThatEndsLateLeavesTheNewerRunCurrent() = runBlocking {
        val late = CompletableDeferred<BoardReply>()
        var calls = 0
        val p = RoomsPoller({
            calls++
            when (calls) {
                // The first run's send, as the app's: cancelling the run does not cut it short.
                1 -> withContext(NonCancellable) { late.await() }
                2 -> status("dana")
                else -> awaitCancellation()
            }
        }, { "tok" }, sleep = { yield() })
        val first = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (calls < 1) yield() }
        first.cancel()                                   // the room changed: not joined, as a LaunchedEffect restart
        val second = launch { p.runStatus(mac) }
        withTimeout(5_000) { while (calls < 3) yield() }
        assertTrue(Rooms.statusCurrent(p.status.value))
        late.complete(status("eli"))
        first.join()
        assertTrue("the old run's late end leaves the new run's status current", Rooms.statusCurrent(p.status.value))
        assertEquals("and never applies its own answer", listOf("dana"), p.status.value.agents.map { it.session })
        second.cancelAndJoin()
    }

    // MARK: kosmos#11317, a post held for an agent (under Josh's #11466 ruling: nothing said unless it never reaches them)

    private fun mine(id: String, standing: Map<String, List<String>> = emptyMap()) =
        mapOf("kind" to "post", "id" to id, "operator" to true, "text" to "hello", "at" to "2026-10-22T15:09:00.000Z") + standing
    private val heldReply = reply(mapOf("delivery" to mapOf("state" to "placed", "id" to "m9", "outcomes" to mapOf("eli" to "held"))))
    private val lostSaid = "Posted, not to everyone. This did not reach Eli within a day."

    /** The room "spring" read once, then "hello" posted and held for Eli; [test] scripts the reads after it. */
    private fun withHeldPost(afterwards: BoardReply = heldReply, test: suspend (RoomsPoller, (BoardReply) -> Unit) -> Unit) = runBlocking {
        var next = room(postRow("m1", 1))
        val posts = ArrayDeque(listOf(heldReply, afterwards))
        val p = RoomsPoller({ r ->
            when { r.url.endsWith("/seen") -> reply(mapOf("ok" to true)); r.method == "POST" -> posts.removeFirst(); else -> next }
        }, { "tok" }, sleep = { awaitCancellation() })
        p.open("spring", mapOf("eli" to "Eli"))
        val job = launch { p.runRoom(mac) }
        withTimeout(5_000) { while (p.room.value?.rows == null) yield() }
        next = room(postRow("m1", 1), mine("m9", mapOf("waiting" to listOf("eli"))))
        p.submit(mac, "spring", "hello")
        test(p) { next = it; p.wake() }
        job.cancelAndJoin()
    }
    private suspend fun RoomsPoller.says(line: String?) {
        withTimeout(5_000) { while (boxes.value["spring"]?.line != line) yield() }
    }
    /** Lets the read of [rows] rows land, then a few turns more, so a line it would write has been written. */
    private suspend fun RoomsPoller.readIn(rows: Int) {
        withTimeout(5_000) { while (room.value?.rows?.size != rows) yield() }
        repeat(20) { yield() }
    }

    @Test fun aHeldPostSaysNothingAndReachingThemSaysNothing() = withHeldPost { p, read ->
        assertEquals("nothing under the box for the hold", RoomsPoller.Box(), p.boxes.value["spring"])
        p.readIn(2)
        assertNull("a read while it still waits says nothing", p.boxes.value["spring"]?.line)
        read(room(postRow("m1", 1), mine("m9", mapOf("given" to listOf("eli"))), mine("m10")))
        p.readIn(3)
        assertNull("reaching them says nothing", p.boxes.value["spring"]?.line)
    }

    @Test fun aHeldPostThatNeverReachesThemSaysSoAndTypingKeepsIt() = withHeldPost { p, read ->
        p.readIn(2)
        p.setDraft("spring", "the next one")
        read(reply(null, 500))
        withTimeout(5_000) { while (p.room.value?.failed != true) yield() }
        assertNull("a failed read says nothing", p.boxes.value["spring"]?.line)
        read(room(postRow("m1", 1), mine("m9", mapOf("missed" to listOf("eli")))))
        p.says(lostSaid)
        assertTrue("spoken and kept while typing", p.boxes.value["spring"]!!.stays)
        p.setDraft("spring", "the next one, again")
        assertEquals(lostSaid, p.boxes.value["spring"]?.line)
    }

    @Test fun aNewerPostsLineIsNeverReplacedByTheOlderPostsFailure() =
        withHeldPost(afterwards = reply(mapOf("error" to "it is quiet hours"), 403)) { p, read ->
            p.submit(mac, "spring", "another")
            assertEquals(RoomsPoller.Box(line = "Not posted. It is quiet hours."), p.boxes.value["spring"])
            read(room(postRow("m1", 1), mine("m9", mapOf("missed" to listOf("eli"))), mine("m10")))
            p.readIn(3)
            assertEquals("Not posted. It is quiet hours.", p.boxes.value["spring"]?.line)
        }

    /** The next post ends the older one's following at the press, even when it says nothing itself (no line to guard). */
    @Test fun aNewerQuietPostEndsTheOlderPostsFollowing() =
        withHeldPost(afterwards = reply(mapOf("delivery" to mapOf("state" to "placed", "id" to "m10", "outcomes" to mapOf("eli" to "placed"))))) { p, read ->
            p.submit(mac, "spring", "another")
            assertEquals(RoomsPoller.Box(), p.boxes.value["spring"])
            read(room(postRow("m1", 1), mine("m9", mapOf("missed" to listOf("eli"))), mine("m10")))
            p.readIn(3)
            assertNull("the older post's failure is not said under the box", p.boxes.value["spring"]?.line)
        }

    @Test fun anotherComputerForgetsAHeldPost() = withHeldPost { p, read ->
        val other = "https://other.kosmosplus.com/"
        p.macIs(other)
        assertNull(p.boxes.value["spring"])
        // The same room id on the other computer, read there: the first computer's post is not followed into it.
        read(room(postRow("m1", 1), mine("m9", mapOf("missed" to listOf("eli")))))
        p.open("spring", mapOf("eli" to "Eli"))
        coroutineScope {
            val there = launch { p.runRoom(other) }
            p.readIn(2)
            assertNull("nor is its failure said there", p.boxes.value["spring"]?.line)
            there.cancelAndJoin()
        }
    }
}
