package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.Agents.Effect
import io.kosmos.app.board.Agents.TabState
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardReply
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 slice 2, review 1: the Agents tab's state steps (Agents.TabState): which Mac the list is for, when it covers
 * the board page, the hand-back, Back and Close, and pictures. Plain JVM, bodies as BoardHttp hands them over.
 */
class AgentsTabTest {

    private val host = "login.kosmosplus.com"
    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"

    private fun list(vararg sessions: String, avatar: Boolean = false) = BoardReply(200, mapOf("agents" to sessions.map {
        mapOf("sessionName" to it, "state" to "idle", "hasAvatar" to avatar, "avatarVer" to "1")
    }), contentType = json)

    private val gatePage = BoardReply(200, null, contentType = "text/html; charset=utf-8")
    private val unauthorized = BoardReply(401, null, contentType = json)

    @Test fun coldLaunchOnTheGatesSignInPageIsNeverCoveredOrReloaded() {
        // The board page settles on the Mac's gate (its HTML sign-in page): the Mac is seen, but no list is shown.
        var s = Agents.pageSettled(TabState(), mac, host)
        assertEquals(mac, s.seenMac)
        assertFalse("the gate page is not covered", Agents.listShown(agentsTab = true, state = s))
        assertTrue("but the Mac is asked, behind it", Agents.polls(agentsTab = true, state = s, foreground = true))
        s = Agents.startRun(s)
        // The expired cookie: the first read is a 401 (no list read in this run, so the session has ended at once).
        val first = Agents.afterRead(s, mac, unauthorized, now = 1, coordinatorHost = host)
        assertNull("no reload: a sign-in in progress is not thrown away", first.effect)
        assertFalse("the loop keeps asking", first.stop)
        assertFalse(Agents.listShown(true, first.state))
        assertFalse("no board page is opened over the tabs", first.state.boardOver)
        // The gate's page at 200, or no cookie at all: the same.
        assertNull(Agents.afterRead(first.state, mac, gatePage, 2, host).effect)
        assertNull(Agents.afterRead(first.state, mac, null, 3, host).effect)
        // The person signs in on the gate page; the next read is a list, and only now the list covers the board.
        val signedIn = Agents.afterRead(first.state, mac, list("dana"), 4, host)
        assertEquals(mac, signedIn.state.listMac)
        assertTrue(Agents.listShown(true, signedIn.state))
        assertEquals(listOf("dana"), signedIn.state.feed.agents.map { it.session })
    }

    @Test fun anEndedSessionUnderAShownListHandsBack() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, host))
        s = Agents.afterRead(s, mac, list("dana"), 1, host).state
        // The board page has since moved off the Mac (a chat on another page is not the case here: the sign-in page).
        s = Agents.pageSettled(s, "https://login.kosmosplus.com/", host)
        val ended = Agents.afterRead(s, mac, gatePage, 2, host)
        assertTrue(ended.stop)
        assertEquals("the board page is not on the Mac: load it", Effect.LoadBoard(mac), ended.effect)
        assertTrue(ended.state.boardOver)
        assertNull("the list is not shown again until the Mac answers with one", ended.state.listMac)
        // Close: the board page under the tab, still asked behind it, never the list over a dead session.
        val closed = Agents.closeBoard(ended.state)
        assertFalse(Agents.listShown(true, closed))
        assertTrue(Agents.polls(true, closed, foreground = true))
        assertNull("and a further 401 reloads nothing (no loop)", Agents.afterRead(Agents.startRun(closed), mac, unauthorized, 3, host).effect)
    }

    @Test fun anEndedSessionWithTheBoardAlreadyOnTheMacIsShownNotReloaded() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, host))
        s = Agents.afterRead(s, mac, list("dana"), 1, host).state
        val ended = Agents.afterRead(s, mac, gatePage, 2, host)
        assertSame(Effect.ShowBoard, ended.effect)
        assertTrue(ended.stop && ended.state.boardOver)
    }

    @Test fun aShownListToleratesA401ForTheGrace() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, host))
        s = Agents.afterRead(s, mac, list("dana"), 0, host).state
        val step = Agents.afterRead(s, mac, unauthorized, 1_000, host)
        assertNull(step.effect); assertFalse(step.stop)
        assertTrue("still shown", Agents.listShown(true, step.state))
    }

    @Test fun anotherComputerStartsAfresh() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, host))
        s = Agents.afterRead(s, mac, list("dana", avatar = true), 1, host).state
        s = s.copy(pictures = mapOf("dana" to Agents.Picture(byteArrayOf(1), "1")))
        val other = Agents.pageSettled(s, "https://laptop.kosmosplus.com/", host)
        assertEquals("https://laptop.kosmosplus.com/", other.seenMac)
        assertNull(other.listMac)
        assertTrue(other.feed.agents.isEmpty() && other.pictures.isEmpty())
        val same = Agents.pageSettled(s, "https://studio.kosmosplus.com/?tab=detail&agent=dana", host)
        assertEquals("a page on the same Mac keeps the list", mac, same.listMac)
        // An answer that lands for the Mac no longer asked is dropped, and ends that loop.
        val stale = Agents.afterRead(other, mac, list("dana"), 2, host)
        assertTrue(stale.stop)
        assertNull(stale.state.listMac)
    }

    @Test fun aTappedRowOpensItsChatAndBackOrCloseReturns() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, host))
        s = Agents.afterRead(s, mac, list("dana"), 1, host).state
        val open = Agents.openChat(s, "dana", host)
        assertEquals(Effect.LoadBoard("https://studio.kosmosplus.com/?tab=detail&agent=dana"), open.effect)
        assertTrue(open.state.boardOver)
        assertFalse(Agents.listShown(true, open.state))
        assertFalse("no reading under a board page", Agents.polls(true, open.state, true))
        assertTrue("Back closes it on the Agents tab", Agents.backClosesBoard(true, open.state))
        assertFalse("not on another tab", Agents.backClosesBoard(false, open.state))
        assertFalse("nor with nothing open", Agents.backClosesBoard(true, s))
        assertTrue(Agents.listShown(true, Agents.closeBoard(open.state)))
        assertNull("no list Mac yet: a tap does nothing", Agents.openChat(TabState(), "dana", host).effect)
        assertFalse("not in the background", Agents.polls(true, s, foreground = false))
    }

    @Test fun picturesArePrunedAndTakenOnlyForTheListedAgent() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, host))
        s = Agents.afterRead(s, mac, list("dana", "eli", avatar = true), 1, host).state
        val dana = s.feed.agents.first { it.session == "dana" }
        s = Agents.afterPicture(s, mac, dana, BoardBytes(200, "image/png", byteArrayOf(1)))
        assertEquals(setOf("dana"), s.pictures.keys)
        assertSame("another Mac's answer is dropped", s, Agents.afterPicture(s, "https://laptop.kosmosplus.com/", dana, BoardBytes(200, "image/png", byteArrayOf(2))))
        // The next list no longer has dana: her picture goes with her.
        s = Agents.afterRead(s, mac, list("eli", avatar = true), 2, host).state
        assertTrue(s.pictures.isEmpty())
        assertSame("an answer for an agent gone is dropped", s, Agents.afterPicture(s, mac, dana, BoardBytes(200, "image/png", byteArrayOf(1))))
        // A miss keeps the pictures as they were (a later read prunes against the fresh list only).
        val missed = Agents.afterRead(s, mac, BoardReply(502, null), 3, host).state
        assertEquals(s.pictures, missed.pictures)
    }
}
