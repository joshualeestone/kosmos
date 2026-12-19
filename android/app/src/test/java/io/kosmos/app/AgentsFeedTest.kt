package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.Agents.Feed
import io.kosmos.app.board.Agents.Screen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 slice 2: the Agents tab's read loop (BoardClient.refresh's rules, ported as Agents.read) and what the tab
 * shows (AgentsView.shownList / BoardStates), on a plain JVM with bodies as the parsed maps BoardHttp hands over.
 */
class AgentsFeedTest {

    private fun row(session: String, name: String = session.replaceFirstChar { it.uppercase() }, state: String = "idle", talked: String? = null) =
        mutableMapOf<String, Any?>("sessionName" to session, "name" to name, "state" to state).apply { if (talked != null) put("lastTalkedAt", talked) }

    private fun list(vararg rows: Map<String, Any?>): Map<String, Any?> = mapOf("agents" to rows.toList())

    private val json = "application/json"

    @Test fun aRunStartsReachingAndTheFirstReadShowsTheList() {
        val feed = Feed().start(now = 100_000)
        assertEquals("first connect with nothing to show: Connecting", Screen.REACHING, feed.screen)
        assertTrue(feed.stale)
        val r = Agents.read(feed, 200, list(row("b"), row("a", talked = "2026-10-27T10:00:00Z")), json, now = 1_000)
        assertFalse(r.ended)
        assertEquals(Screen.LIST, r.feed.screen)
        assertFalse("a read list is current", r.feed.stale)
        assertEquals("the first read orders: last talked to first", listOf("a", "b"), r.feed.agents.map { it.session })
        assertEquals(1_000L, r.feed.updatedAt)
    }

    @Test fun anEmptyListIsNoAgentsOnlyOnceRead() {
        val r = Agents.read(Feed().start(now = 100_000), 200, list(), json, now = 1)
        assertEquals(Screen.NO_AGENTS, r.feed.screen)
        assertEquals("CONTROL: before a read it is Connecting, not No agents", Screen.REACHING, Feed().start(now = 100_000).screen)
    }

    @Test fun laterReadsHoldRowsStill() {
        var feed = Agents.read(Feed().start(now = 100_000), 200, list(row("a", talked = "2026-10-27T10:00:00Z"), row("b")), json, 1).feed
        // b is now talked to most recently: a fresh sort would put it first, a live update must not.
        feed = Agents.read(feed, 200, list(row("b", talked = "2026-10-28T10:00:00Z", state = "working"), row("a"), row("c")), json, 2).feed
        assertEquals(listOf("a", "b", "c"), feed.agents.map { it.session })
        assertEquals("working", feed.agents[1].state)
        // A new run (the tab back on screen) re-sorts on its first read, and until then the list is not current.
        feed = feed.start(now = 100_000)
        assertTrue("the list stays up across runs, marked not current", feed.stale && feed.screen == Screen.LIST)
        feed = Agents.read(feed, 200, list(row("b", talked = "2026-10-28T10:00:00Z"), row("a"), row("c")), json, 3).feed
        assertEquals(listOf("b", "a", "c"), feed.agents.map { it.session })
    }

    @Test fun threeMissesSayNotAnswering() {
        var feed = Agents.read(Feed().start(now = 100_000), 200, list(row("a")), json, 1).feed
        feed = Agents.read(feed, 0, null, null, 2).feed
        feed = Agents.read(feed, 502, null, "text/html", 3).feed
        assertFalse("two misses: still current", feed.stale)
        // A JSON answer that is not the list (a board still starting) is a miss, never a sign-out.
        val third = Agents.read(feed, 200, mapOf("starting" to true), json, 4)
        assertFalse(third.ended)
        assertTrue("three misses: not updating", third.feed.unreachable && third.feed.stale)
        assertEquals("the list stays, marked", Screen.LIST, third.feed.screen)
        assertEquals("Not updating. Your computer isn't answering.", Agents.notUpdatingWords(third.feed.unreachable))
        val back = Agents.read(third.feed, 200, list(row("a")), json, 5).feed
        assertFalse("the next good read clears it by itself", back.unreachable || back.stale)
        assertEquals("Checking for updates.", Agents.notUpdatingWords(false))
    }

    @Test fun notAnsweringWithNothingToShowIsTheFailurePage() {
        var feed = Feed().start(now = 100_000)
        repeat(3) { feed = Agents.read(feed, 0, null, null, it.toLong()).feed }
        assertEquals(Screen.UNREACHABLE, feed.screen)
        assertEquals("Try again (a new run) is Connecting again", Screen.REACHING, feed.start(now = 100_000).screen)
    }

    @Test fun theGatesPageAt200EndsTheSessionAtOnce() {
        val feed = Agents.read(Feed().start(now = 100_000), 200, list(row("a")), json, 1).feed
        val r = Agents.read(feed, 200, null, "text/html; charset=utf-8", 2)
        assertTrue("HTML 200 is the session ended: hand back to the board", r.ended)
    }

    @Test fun a401EndsTheSessionAfterTheGrace() {
        // No list read in this run: at once.
        assertTrue(Agents.read(Feed().start(now = 100_000), 401, null, json, 1).ended)
        // A list read in this run: 401s for 15 s are tolerated, then it ends.
        var feed = Agents.read(Feed().start(now = 100_000), 200, list(row("a")), json, 0).feed
        var r = Agents.read(feed, 401, null, json, 1_000)
        assertFalse(r.ended)
        feed = r.feed
        r = Agents.read(feed, 401, null, json, 1_000 + Agents.unauthorizedGraceMs - 1)
        assertFalse("still inside the grace", r.ended)
        r = Agents.read(r.feed, 401, null, json, 1_000 + Agents.unauthorizedGraceMs)
        assertTrue("15 s of 401s: ended", r.ended)
        // A good read in between starts the grace afresh.
        val cleared = Agents.read(Agents.read(feed, 200, list(row("a")), json, 2_000).feed, 401, null, json, 40_000)
        assertFalse(cleared.ended)
    }

    // review 7, finding 26: one row per session, the first, so the list's keys are unique.
    @Test fun aSessionListedTwiceIsOneRow() {
        val first = Agents.read(Feed().start(now = 100_000), 200,
            list(row("a", name = "First"), row("b"), row("a", name = "Second")), json, 1).feed
        assertEquals("a first read with a duplicate", listOf("a", "b"), first.agents.map { it.session }.sorted())
        assertEquals("the first row is kept", "First", first.agents.first { it.session == "a" }.name)
        val later = Agents.read(first, 200, list(row("a"), row("b"), row("c", name = "New"), row("c", name = "Copy")), json, 2).feed
        assertEquals("a newcomer listed twice joins once", 3, later.agents.size)
        assertEquals("c", later.agents.last().session)
        assertEquals("New", later.agents.last().name)
        assertEquals(later.agents.size, later.agents.map { Agents.rowKey(it.session) }.toSet().size)
    }

    // review 7, finding 28: no session's row key is the banner's.
    @Test fun noSessionCanTakeTheBannersKey() {
        for (s in listOf("not-updating", "banner:not-updating", Agents.bannerKey, "", "agent:x")) {
            assertNotEquals(s, Agents.bannerKey, Agents.rowKey(s))
        }
    }

    // kosmos#10105: the notification ask's key is neither the banner's nor any session's row key.
    @Test fun noSessionCanTakeTheNotificationAsksKey() {
        assertNotEquals(Agents.bannerKey, Agents.notifyAskKey)
        for (s in listOf("notifications", "ask:notifications", Agents.notifyAskKey, "", "x")) {
            assertNotEquals(s, Agents.notifyAskKey, Agents.rowKey(s))
        }
    }
}
