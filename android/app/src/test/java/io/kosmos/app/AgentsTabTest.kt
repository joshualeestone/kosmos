package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.Agents.Effect
import io.kosmos.app.board.Agents.TabState
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardReply
import io.kosmos.app.shell.ShellLoad
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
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
        var s = Agents.pageSettled(TabState(), mac, false, host)
        assertEquals(mac, s.seenMac)
        assertFalse("the gate page is not covered", Agents.listShown(agentsTab = true, state = s))
        assertTrue("but the Mac is asked, behind it", Agents.polls(agentsTab = true, state = s, foreground = true))
        s = Agents.startRun(s, 100_000)
        // The expired cookie: the first read is a 401 (no list read in this run, so the session has ended at once).
        val first = Agents.afterRead(s, mac, unauthorized, now = 1)
        assertNull("no reload: a sign-in in progress is not thrown away", first.effect)
        assertFalse("the loop keeps asking", first.stop)
        assertFalse(Agents.listShown(true, first.state))
        assertFalse("no board page is opened over the tabs", first.state.boardOver)
        // The gate's page at 200, or no cookie at all: the same.
        assertNull(Agents.afterRead(first.state, mac, gatePage, 2).effect)
        assertNull(Agents.afterRead(first.state, mac, null, 3).effect)
        // The person signs in on the gate page; the next read is a list, and only now the list covers the board.
        val signedIn = Agents.afterRead(first.state, mac, list("dana"), 4)
        assertEquals(mac, signedIn.state.listMac)
        assertTrue(Agents.listShown(true, signedIn.state))
        assertEquals(listOf("dana"), signedIn.state.feed.agents.map { it.session })
    }

    @Test fun anEndedSessionUnderAShownListHandsBack() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        // The board page has since moved off the Mac (a chat on another page is not the case here: the sign-in page).
        s = Agents.pageSettled(s, "https://login.kosmosplus.com/", false, host)
        val ended = Agents.afterRead(s, mac, gatePage, 2)
        assertFalse("the loop reads on under the hand-back", ended.stop)
        assertTrue(ended.state.handBack)
        assertEquals("the board page is not on the Mac: load it", Effect.LoadBoard(mac), ended.effect)
        assertTrue(ended.state.boardOver)
        assertNull("the list is not shown again until the Mac answers with one", ended.state.listMac)
        // Close: the board page under the tab, still asked behind it, never the list over a dead session.
        val closed = Agents.closeBoard(ended.state, agentsTab = true)
        assertFalse(Agents.listShown(true, closed))
        assertTrue(Agents.polls(true, closed, foreground = true))
        assertNull("and a further 401 reloads nothing (no loop)", Agents.afterRead(Agents.startRun(closed, 100_000), mac, unauthorized, 3).effect)
    }

    // review 3, finding 14: the page hidden under the list is the Mac's, but its session has just ended and nobody was
    // signing in on it (it was hidden), so the hand-back loads it afresh rather than revealing it as it is.
    @Test fun anEndedSessionUnderTheListReloadsEvenWithTheBoardOnTheMac() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.pageSettled(Agents.afterRead(s, mac, list("dana"), 1).state, "https://studio.kosmosplus.com/?tab=detail&agent=dana", false, host)
        val ended = Agents.afterRead(s, mac, gatePage, 2)
        assertEquals(Effect.LoadBoard(mac), ended.effect)
        assertTrue(ended.state.boardOver && ended.state.handBack && ended.state.load.loading)
        // CONTROL: with no list shown (the gate page in view, maybe mid sign-in) the same answer does nothing to it.
        val uncovered = Agents.afterRead(Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000), mac, gatePage, 2)
        assertNull(uncovered.effect)
        assertFalse(uncovered.state.boardOver)
    }

    @Test fun aShownListToleratesA401ForTheGrace() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 0).state
        val step = Agents.afterRead(s, mac, unauthorized, 1_000)
        assertNull(step.effect); assertFalse(step.stop)
        assertTrue("still shown", Agents.listShown(true, step.state))
    }

    @Test fun anotherComputerStartsAfresh() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana", avatar = true), 1).state
        s = s.copy(pictures = mapOf("dana" to Agents.Picture(byteArrayOf(1), "1")))
        val other = Agents.pageSettled(s, "https://laptop.kosmosplus.com/", false, host)
        assertEquals("https://laptop.kosmosplus.com/", other.seenMac)
        assertNull(other.listMac)
        assertTrue(other.feed.agents.isEmpty() && other.pictures.isEmpty())
        val same = Agents.pageSettled(s, "https://studio.kosmosplus.com/?tab=detail&agent=dana", false, host)
        assertEquals("a page on the same Mac keeps the list", mac, same.listMac)
        // An answer that lands for the Mac no longer asked is dropped, and ends that loop.
        val stale = Agents.afterRead(other, mac, list("dana"), 2)
        assertTrue(stale.stop)
        assertNull(stale.state.listMac)
    }

    @Test fun aTappedRowOpensItsChatAndBackOrCloseReturns() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val open = Agents.openChat(s, "dana", host)
        assertEquals(Effect.LoadBoard("https://studio.kosmosplus.com/?tab=detail&agent=dana"), open.effect)
        assertTrue(open.state.boardOver)
        assertFalse(Agents.listShown(true, open.state))
        assertFalse("no reading under a board page", Agents.polls(true, open.state, true))
        assertTrue("Back closes it on the Agents tab", Agents.backClosesBoard(true, open.state))
        assertFalse("not on another tab", Agents.backClosesBoard(false, open.state))
        assertFalse("nor with nothing open", Agents.backClosesBoard(true, s))
        assertTrue(Agents.listShown(true, Agents.closeBoard(open.state, agentsTab = true)))
        assertNull("no list Mac yet: a tap does nothing", Agents.openChat(TabState(), "dana", host).effect)
        assertFalse("not in the background", Agents.polls(true, s, foreground = false))
    }

    // kosmos#8046: a tapped row opens the native chat over the list; the list goes on reading under it.
    @Test fun aTappedRowOpensTheNativeChatAndTheListReadsOnUnderIt() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val open = Agents.chatOpened(s, "dana")
        assertEquals(Agents.OpenChat(mac, "dana"), Agents.chatShown(open))
        assertFalse("no board page: the WebView is not loaded", open.boardOver)
        assertTrue("the list still covers the board page", Agents.listShown(true, open))
        assertTrue("the list reads on under the chat, as the iPhone's does", Agents.polls(true, open, true))
        val closed = Agents.chatClosed(open)
        assertNull(Agents.chatShown(closed))
        assertTrue(Agents.polls(true, closed, true))
        assertSame("closing nothing changes nothing", s, Agents.chatClosed(s))
        // The board page settling on another Mac starts the tab over: the chat for the first Mac goes with it.
        assertNull(Agents.pageSettled(open, "https://other.kosmosplus.com/", false, host).chat)
    }

    @Test fun aChatOpensOnlyForTheListsMacAndAnAgentsSession() {
        val none = TabState()
        assertSame("no list yet: a tap does nothing", none, Agents.chatOpened(none, "dana"))
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        assertNull("not an agent's session", Agents.chatOpened(s, "../etc").chat)
        // Its row is still no dead tap: it opens the board, as a tap did before the native chat.
        val other = Agents.rowTapped(s, "Not.An-Agent", host)
        assertNull(other.state.chat)
        assertEquals(Effect.LoadBoard(mac), other.effect)
        assertEquals(Agents.OpenChat(mac, "dana"), Agents.rowTapped(s, "dana", host).state.chat)
        assertNull("an agent's row loads nothing", Agents.rowTapped(s, "dana", host).effect)
        val open = Agents.chatOpened(s, "dana")
        // A read under the chat (the loop reads on there): a list keeps the chat open and the list current; one saying
        // the session ended changes nothing on screen, as the chat's own reads find it and hand back.
        for (reply in listOf(list("dana", "milo"), gatePage)) {
            val under = Agents.afterRead(open, mac, reply, 2)
            assertFalse(under.stop)
            assertNull(under.effect)
            assertEquals(Agents.OpenChat(mac, "dana"), Agents.chatShown(under.state))
            assertFalse(under.state.boardOver || under.state.handBack)
        }
        val read2 = Agents.afterRead(open, mac, list("dana", "milo"), 2).state
        assertEquals("the list is current under it", listOf("dana", "milo"), read2.feed.agents.map { it.session }.sorted())
        // A session that ends while a chat is kept but not drawn takes the chat with it, so the list coming back for
        // that Mac never brings back a chat the person had lost.
        // Synthetic: no step builds a kept chat for another Mac than the list's (chatRestored refuses one); this pins
        // the defensive clear only.
        val kept = open.copy(chat = Agents.OpenChat("https://other.kosmosplus.com/", "dana"))
        val ended = Agents.afterRead(kept, mac, gatePage, 3)
        assertTrue(ended.state.handBack)
        assertNull(ended.state.chat)
    }

    private fun openChat(): TabState {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        return Agents.chatOpened(s, "dana")
    }

    // kosmos#8046 (Raiden's #10249 NIT): a chat open when the activity is recreated comes back, once its Mac's list is
    // up, from a fresh state as a recreation makes it; the list reads until then.
    @Test fun aChatOpenBeforeARecreationComesBackWithItsList() {
        val saved = Agents.savedChat(openChat().chat)
        val chat = Agents.chatFromSaved(saved)
        assertEquals(Agents.OpenChat(mac, "dana"), chat)
        for (settleFirst in listOf(false, true)) {
            var s = TabState()
            if (settleFirst) s = Agents.pageSettled(s, mac, false, host)
            s = Agents.chatRestored(s, chat)
            if (!settleFirst) s = Agents.pageSettled(s, mac, false, host)
            assertEquals("kept through the board's first settle (settled first: $settleFirst)", chat, s.chat)
            s = Agents.startRun(s, 100_000)
            assertNull("not drawn before its list is up", Agents.chatShown(s))
            assertTrue("so the list reads", Agents.polls(true, s, true))
            assertTrue(Agents.tabBarShown(true, s))
            s = Agents.afterRead(s, mac, list("dana"), 1).state
            assertEquals(chat, Agents.chatShown(s))
            assertTrue("the list reads on under it once drawn", Agents.polls(true, s, true))
            assertFalse(Agents.tabBarShown(true, s))
        }
        // Put back for one Mac, the board settling on another drops it.
        val restored = Agents.chatRestored(TabState(), chat)
        assertNull(Agents.pageSettled(restored, "https://other.kosmosplus.com/", false, host).chat)
        // Nor is one put back for another Mac than the one the board or the list is already on.
        val elsewhere = Agents.pageSettled(TabState(), "https://other.kosmosplus.com/", false, host)
        assertSame(elsewhere, Agents.chatRestored(elsewhere, chat))
        val otherList = TabState(listMac = "https://other.kosmosplus.com/")
        assertSame(otherList, Agents.chatRestored(otherList, chat))
        // The Mac's session ended before its list came up: the chat put back goes, so a sign-in on the board page
        // then opens the list, not the old chat.
        var gone = Agents.startRun(Agents.pageSettled(Agents.chatRestored(TabState(), chat), mac, false, host), 100_000)
        gone = Agents.afterRead(gone, mac, gatePage, 1).state
        assertNull(gone.chat)
        gone = Agents.afterRead(gone, mac, list("dana"), 2).state
        assertNull(Agents.chatShown(gone))
        assertTrue(Agents.listShown(true, gone))
        // Deliberate: the first read after a recreation has listed nothing this run, so it gets no grace, and one 401
        // (or no cookie, read as one) drops the chat put back. The person lands on the list; the draft is kept.
        for (reply in listOf(unauthorized, null)) {
            val first = Agents.startRun(Agents.pageSettled(Agents.chatRestored(TabState(), chat), mac, false, host), 100_000)
            assertNull(Agents.afterRead(first, mac, reply, 1).state.chat)
        }
        // Nothing is put back over a board page, over a chat already open, for a session not an agent's, or when
        // nothing was saved.
        val board = TabState(boardOver = true)
        assertSame(board, Agents.chatRestored(board, chat))
        val open = openChat()
        assertSame(open, Agents.chatRestored(open, Agents.OpenChat(mac, "milo")))
        val fresh = TabState()
        assertSame(fresh, Agents.chatRestored(fresh, Agents.OpenChat(mac, "../etc")))
        assertSame(fresh, Agents.chatRestored(fresh, null))
        // What is saved: nothing for no chat, and only a well-formed pair comes back.
        assertNull(Agents.savedChat(null))
        assertNull(Agents.chatFromSaved(null))
        assertNull(Agents.chatFromSaved(listOf(mac)))
        assertNull(Agents.chatFromSaved(listOf(mac, "")))
        assertNull(Agents.chatFromSaved(listOf(mac, "dana", "x")))
    }

    // A tapped notification's page closes the chat, so Close lands on the list, not on another agent's conversation
    // (the iPhone starts the tapped agent's chat afresh, kosmos#7418).
    @Test fun aTappedNotificationClosesTheNativeChat() {
        val open = openChat()
        val board = Agents.pushOpened(open, agentsTab = true)
        assertNull(board.chat)
        assertNull(Agents.chatShown(Agents.closeBoard(board, agentsTab = true)))
        assertNull("a tap made on another tab drops the chat too", Agents.pushOpened(open, agentsTab = false).chat)
        assertNull("never drawn under a board page", Agents.chatShown(open.copy(boardOver = true)))
        assertEquals("the board settling again on the same Mac keeps the chat", Agents.OpenChat(mac, "dana"),
            Agents.pageSettled(open, mac, false, host).chat)
    }

    // The chat has the whole screen, as on the iPhone (#7847): no tab bar. (Back is ChatHost's: its BackHandler is
    // composed after AgentsHost's, which is only on with a board page over the tab; RoomsHost's, composed later still,
    // are only on with the Projects tab selected.)
    @Test fun theNativeChatHidesTheTabBar() {
        val open = openChat()
        assertFalse(Agents.tabBarShown(true, open))
        assertTrue(Agents.tabBarShown(true, Agents.chatClosed(open)))
        assertTrue("on another tab the chat is not drawn", Agents.tabBarShown(false, open))
        assertTrue("a page over the tab brings the bar back", Agents.tabBarShown(true, Agents.pushOpened(open, agentsTab = true)))
    }

    // The chat's running state is the row's rule.
    @Test fun theChatSaysRunningAsTheRowDoes() {
        val a = Agents.Agent(session = "dana", name = "Dana", role = null, state = "restarting", running = false)
        assertTrue("restarting is not not-running, as on the row", Agents.runningForChat(a))
        assertFalse(Agents.runningForChat(a.copy(state = "stopped")))
        assertFalse("a session gone from the list", Agents.runningForChat(null))
    }

    // kosmos#8046 slice 3's hand-back from the chat: the chat closes and the agent's web chat opens as a board page.
    @Test fun theChatsHandBackOpensTheAgentsWebChat() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val step = Agents.chatHandedBack(Agents.chatOpened(s, "dana"), "dana", host)
        assertEquals(Effect.LoadBoard("https://studio.kosmosplus.com/?tab=detail&agent=dana"), step.effect)
        assertNull(step.state.chat)
        assertTrue(step.state.boardOver)
        assertFalse(Agents.listShown(true, step.state))
        assertFalse("the loop does not read under a page the person is in", Agents.polls(true, step.state, true))
        val again = Agents.chatHandedBack(step.state, "dana", host)
        assertNull("handed back once: a second call in the same frame loads nothing", again.effect)
        assertSame(step.state, again.state)
        val other = Agents.chatHandedBack(Agents.chatOpened(s, "dana"), "ravi", host)
        assertNull("a late hand-back from another agent's chat changes nothing", other.effect)
        assertEquals(Agents.OpenChat(mac, "dana"), other.state.chat)
        assertTrue("it reads again once the page is closed", Agents.polls(true, Agents.closeBoard(step.state, agentsTab = true), true))
    }

    @Test fun picturesArePrunedAndTakenOnlyForTheListedAgent() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana", "eli", avatar = true), 1).state
        val dana = s.feed.agents.first { it.session == "dana" }
        s = Agents.afterPicture(s, mac, dana, BoardBytes(200, "image/png", byteArrayOf(1)))
        assertEquals(setOf("dana"), s.pictures.keys)
        assertSame("another Mac's answer is dropped", s, Agents.afterPicture(s, "https://laptop.kosmosplus.com/", dana, BoardBytes(200, "image/png", byteArrayOf(2))))
        // The next list no longer has dana: her picture goes with her.
        s = Agents.afterRead(s, mac, list("eli", avatar = true), 2).state
        assertTrue(s.pictures.isEmpty())
        assertSame("an answer for an agent gone is dropped", s, Agents.afterPicture(s, mac, dana, BoardBytes(200, "image/png", byteArrayOf(1))))
        // A miss keeps the pictures as they were (a later read prunes against the fresh list only).
        val missed = Agents.afterRead(s, mac, BoardReply(502, null), 3).state
        assertEquals(s.pictures, missed.pictures)
    }

    // review 2, finding 6: a board page's loader or error never outlives the page it was for.
    @Test fun aClosedPagesErrorIsNotLeftForLater() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val open = Agents.openChat(s, "dana", host)
        assertTrue("a tapped chat loads: the loader", open.state.load.loading)
        val failed = Agents.loadFailed(open.state, ShellLoad.LoadFailure.MAC_UNREACHABLE)
        assertEquals(ShellLoad.LoadFailure.MAC_UNREACHABLE, failed.load.failure)
        assertFalse(failed.load.loading)
        val closed = Agents.closeBoard(failed, agentsTab = true)
        assertTrue("the list covers the page again", Agents.listShown(true, closed))
        assertNull("so Close takes the page's error with it", closed.load.failure)
        assertFalse("and its loader", closed.load.loading)
        // CONTROL: the error is not dropped by anything else while the page is open (a finished load keeps it).
        assertEquals(ShellLoad.LoadFailure.MAC_UNREACHABLE, Agents.loadFinished(failed).load.failure)
    }

    @Test fun theListComingUpClearsTheBoardPagesError() {
        // The board page under the list failed (the hand-back's reload, say), then the Mac answers with a list.
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.loadFailed(s, ShellLoad.LoadFailure.MAC_UNREACHABLE)
        assertNotNull(s.load.failure)
        val listed = Agents.afterRead(s, mac, list("dana"), 1).state
        assertTrue(Agents.listShown(true, listed))
        assertNull("the list coming up clears it", listed.load.failure)
        assertFalse(listed.load.loading)
        // CONTROL: a read that does not bring the list up leaves it.
        val missed = Agents.afterRead(s, mac, BoardReply(502, null), 1).state
        assertEquals(ShellLoad.LoadFailure.MAC_UNREACHABLE, missed.load.failure)
        // The hand-back reload is a load: the loader, and its failure is the board page's, shown over the tabs.
        val handed = Agents.afterRead(Agents.pageSettled(listed, "https://login.kosmosplus.com/", false, host), mac, gatePage, 2)
        assertTrue(handed.state.load.loading && handed.state.load.failure == null)
    }

    // review 2, finding 7: only a Mac's page that loaded says which Mac the board is on.
    @Test fun aFailedLoadOrAPageNotAMacsDoesNotSettle() {
        assertNull("a failed load on a Mac's address is not that Mac", Agents.pageSettled(TabState(), mac, true, host).seenMac)
        assertEquals("CONTROL: the same page loaded is", mac, Agents.pageSettled(TabState(), mac, false, host).seenMac)
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val failedOther = Agents.pageSettled(s, "https://laptop.kosmosplus.com/", true, host)
        assertEquals("another Mac's failed load does not move the tab", mac, failedOther.seenMac)
        assertEquals(mac, failedOther.listMac)
        assertEquals(s.feed, failedOther.feed)
        val blank = Agents.pageSettled(s, "about:blank", false, host)
        assertEquals("about:blank does not either", mac, blank.seenMac)
        assertEquals(mac, blank.listMac)
        assertEquals(s.feed, blank.feed)
        assertSame("a failed load on the same Mac changes nothing", s, Agents.pageSettled(s, mac, true, host))
    }

    // review 2, finding 8: a tab press with no board page open changes nothing.
    @Test fun closingWithNothingOpenChangesNothing() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.loadFailed(Agents.afterRead(s, mac, list("dana"), 1).state, ShellLoad.LoadFailure.MAC_UNREACHABLE)
        assertSame(s, Agents.closeBoard(s, agentsTab = true))
        assertSame(s, Agents.closeBoard(s, agentsTab = false))
    }

    @Test fun aRunStartedAgainSoonKeepsTheListCurrent() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1_000).state
        val soon = Agents.startRun(s, 1_000 + Agents.pollEveryMs - 1)
        assertFalse("read within the poll interval: still current, no Checking for updates", soon.feed.stale)
        assertEquals(s.feed, soon.feed)
        assertTrue("CONTROL: a poll interval later it is not", Agents.startRun(s, 1_000 + Agents.pollEveryMs).feed.stale)
    }

    // review 3, finding 13: Close clears the page's error only where the list then covers the page.
    @Test fun aFailedHandBackKeepsItsErrorWhenClosed() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val handed = Agents.afterRead(s, mac, gatePage, 2).state
        val failed = Agents.loadFailed(handed, ShellLoad.LoadFailure.MAC_UNREACHABLE)   // the Mac is offline
        val closed = Agents.closeBoard(failed, agentsTab = true)
        assertFalse("no list to cover it: the board page stays in view", Agents.listShown(true, closed))
        assertEquals("with its error and Retry", ShellLoad.LoadFailure.MAC_UNREACHABLE, closed.load.failure)
    }

    @Test fun aFailedChatClosedByAnotherTabKeepsItsError() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val failed = Agents.loadFailed(Agents.openChat(s, "dana", host).state, ShellLoad.LoadFailure.MAC_UNREACHABLE)
        val otherTab = Agents.closeBoard(failed, agentsTab = false)
        assertFalse(otherTab.boardOver)
        assertEquals("the other tab shows the failed page: its error stays", ShellLoad.LoadFailure.MAC_UNREACHABLE, otherTab.load.failure)
        // CONTROL: the same close landing on the Agents tab, where the list covers the page, clears it.
        assertNull(Agents.closeBoard(failed, agentsTab = true).load.failure)
    }

    // review 4, finding 18: the hand-back is read under, and the Mac answering with a list again takes it down.
    @Test fun aGoodReadUnderTheHandBackBringsTheListBack() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val handed = Agents.afterRead(s, mac, gatePage, 2).state
        assertTrue("read under the hand-back", Agents.polls(true, handed, foreground = true))
        assertFalse("not in the background", Agents.polls(true, handed, foreground = false))
        // Still signed out: the board page stays, and nothing reloads it (no loop).
        val still = Agents.afterRead(handed, mac, unauthorized, 3)
        assertNull(still.effect)
        assertTrue(still.state.boardOver && still.state.handBack)
        assertNull(Agents.afterRead(still.state, mac, gatePage, 4).effect)
        // Signed in on it: the next read is a list, so the hand-back goes and the list is shown.
        val back = Agents.afterRead(still.state, mac, list("dana"), 5)
        assertNull(back.effect)
        assertFalse(back.stop)
        assertFalse(back.state.boardOver || back.state.handBack)
        assertTrue(Agents.listShown(true, back.state))
    }

    // kosmos#8046: the list reads on under the native chat, so the chat's agent stays current (the iPhone's chat reads
    // BoardClient.isRunning, from a list that reads under every screen). A session that ends there is left to the
    // chat's own reads, whose hand-back is the one the person sees.
    @Test fun theListReadsOnUnderTheNativeChatAndKeepsItsAgentCurrent() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val open = Agents.chatOpened(s, "dana")
        assertTrue(Agents.runningForChat(open.feed.agents.first { it.session == "dana" }))
        val stopped = BoardReply(200, mapOf("agents" to listOf(mapOf("sessionName" to "dana", "state" to "stopped",
            "running" to false, "hasAvatar" to false, "avatarVer" to "1"))), contentType = json)
        val read = Agents.afterRead(open, mac, stopped, 2)
        assertNull(read.effect)
        assertFalse(read.stop)
        assertEquals("the chat stays", Agents.OpenChat(mac, "dana"), Agents.chatShown(read.state))
        assertFalse("its agent is now not running", Agents.runningForChat(read.state.feed.agents.first { it.session == "dana" }))
        assertFalse(Agents.tabBarShown(true, read.state))
        // The session ends under the chat: nothing on screen changes here, no board page and no load. A 401 (or no
        // cookie, read as one) ends it only after the listed run's grace, so it is read twice, the grace apart.
        for (ended in listOf(gatePage, unauthorized, null)) {
            val before = if (ended == gatePage) read.state
            else Agents.afterRead(read.state, mac, ended, 3).state.also { assertNotNull("in its grace", it.feed.unauthorizedSince) }
            val step = Agents.afterRead(before, mac, ended, 3 + Agents.unauthorizedGraceMs)
            assertNull("ended, so its grace is over", step.state.feed.unauthorizedSince)
            assertNull(step.effect)
            assertFalse(step.stop)
            assertEquals(Agents.OpenChat(mac, "dana"), Agents.chatShown(step.state))
            assertFalse(step.state.boardOver || step.state.handBack)
            assertEquals(mac, step.state.listMac)
        }
        // CONTROL: the same ended read with no chat open hands back to the board page.
        val listOnly = Agents.afterRead(Agents.chatClosed(read.state), mac, gatePage, 4 + Agents.unauthorizedGraceMs)
        assertEquals(Effect.LoadBoard(mac), listOnly.effect)
        assertTrue(listOnly.state.handBack)
        // Closed after the session ended under it, before the chat's own hand-back: the run goes on (polls does not
        // change), and the next 401 hands back at once, with no fresh grace (the run has listed nothing since the end).
        val endedUnder = Agents.afterRead(read.state, mac, gatePage, 5).state
        val closed = Agents.chatClosed(endedUnder)
        assertTrue(Agents.polls(true, closed, true))
        val next = Agents.afterRead(closed, mac, unauthorized, 6)
        assertEquals(Effect.LoadBoard(mac), next.effect)
        assertTrue(next.state.handBack)
        // CONTROL: a list read under the chat in between makes the run a listed one again, so a 401 gets its grace.
        val back = Agents.afterRead(endedUnder, mac, list("dana"), 6).state
        assertNull("in its grace", Agents.afterRead(Agents.chatClosed(back), mac, unauthorized, 7).effect)
    }

    @Test fun aGoodReadNeverClosesAChatThePersonOpened() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        val chat = Agents.openChat(s, "dana", host).state
        assertFalse(chat.handBack)
        assertFalse("no reading under a chat", Agents.polls(true, chat, foreground = true))
        // Even a read that lands (one in the air when the chat opened) leaves the chat open.
        val read = Agents.afterRead(chat, mac, list("dana"), 2).state
        assertTrue(read.boardOver)
        assertFalse(Agents.listShown(true, read))
        // A chat opened after a hand-back is the person's own: it is not taken down either.
        val handed = Agents.afterRead(s, mac, gatePage, 3).state
        val relisted = Agents.afterRead(handed, mac, list("dana"), 4).state
        val chat2 = Agents.openChat(relisted, "dana", host).state
        assertTrue(Agents.afterRead(chat2, mac, list("dana"), 5).state.boardOver)
    }

    // review 6, finding 23: no cookie in the jar for one read is read as a 401: within the grace the list stays.
    @Test fun aMissingCookieGetsThe401Grace() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 0).state
        val blip = Agents.afterRead(s, mac, null, 1_000)
        assertNull("one missed cookie: no hand-back", blip.effect)
        assertTrue(Agents.listShown(true, blip.state))
        val back = Agents.afterRead(blip.state, mac, list("dana"), 2_000).state
        assertNull("the cookie back: the grace clock is cleared", back.feed.unauthorizedSince)
        // Still missing past the grace: the session is gone, so it hands back.
        val first = Agents.afterRead(back, mac, null, 3_000).state
        val gone = Agents.afterRead(first, mac, null, 3_000 + Agents.unauthorizedGraceMs)
        assertEquals(Effect.LoadBoard(mac), gone.effect)
        assertTrue(gone.state.handBack)
        // CONTROL: before any list in this run there is no grace, as with a 401.
        val cold = Agents.afterRead(Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000), mac, null, 1)
        assertNull(cold.effect)
        assertNull(cold.state.listMac)
    }

    // review 6, finding 25: a tab press does not drive the board's tab JS on the hand-back's gate page.
    @Test fun aTabPressClosingTheHandBackDoesNotPressTheBoard() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 1).state
        assertTrue("no board page over the tabs: the press reaches the board", Agents.tabPressReachesBoard(s))
        assertTrue("a chat over the tabs is a board page: it does", Agents.tabPressReachesBoard(Agents.openChat(s, "dana", host).state))
        val handed = Agents.afterRead(s, mac, gatePage, 2).state
        assertFalse("the hand-back is the gate's page: it does not", Agents.tabPressReachesBoard(handed))
    }

    // review 7, finding 27: an ended session landing over a chat the person just opened changes nothing.
    @Test fun anEndedReadLandingOverAChatChangesNothing() {
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.afterRead(s, mac, list("dana"), 0).state
        val chat = Agents.openChat(s, "dana", host).state
        for ((what, step) in listOf(
            "the gate's page at 200" to Agents.afterRead(chat, mac, gatePage, 1),
            "a 401 past the grace" to Agents.afterRead(chat.copy(feed = chat.feed.copy(unauthorizedSince = 1)), mac,
                unauthorized, 1 + Agents.unauthorizedGraceMs),
            "no cookie" to Agents.afterRead(chat, mac, null, 1),
        )) {
            assertNull("$what: nothing loaded", step.effect)
            assertFalse("$what: no hand-back", step.state.handBack)
            assertTrue("$what: the chat stays", step.state.boardOver)
            assertEquals("$what: the list's Mac is kept", mac, step.state.listMac)
        }
        // CONTROL: the same 401 past the grace with no chat open does hand back.
        val graced = Agents.afterRead(s, mac, unauthorized, 1).state
        assertEquals(Effect.LoadBoard(mac), Agents.afterRead(graced, mac, unauthorized, 1 + Agents.unauthorizedGraceMs).effect)
    }

    // Merge with android-shell-8046 (native push): a tapped notification's page is never left under the list.
    @Test fun aTappedNotificationIsShownOverTheListLikeAChat() {
        val page = "https://studio.kosmosplus.com/?tab=detail&agent=eli"
        var s = Agents.startRun(Agents.pageSettled(TabState(), mac, false, host), 100_000)
        s = Agents.loadFailed(Agents.afterRead(s, mac, list("dana"), 1).state, ShellLoad.LoadFailure.MAC_UNREACHABLE)
        assertTrue("the list covers the WebView", Agents.listShown(true, s))
        val tapped = Agents.pushTapped(s, page, agentsTab = true)
        assertEquals(Effect.LoadBoard(page), tapped.effect)
        assertFalse("the tapped page is in view", Agents.listShown(true, tapped.state))
        assertTrue("as a board page over the tab, as a chat opens", tapped.state.boardOver && !tapped.state.handBack)
        assertEquals("the same state a tapped row's chat gives", Agents.openChat(s, "eli", host).state, tapped.state)
        assertTrue(tapped.state.load.loading && tapped.state.load.failure == null)
        assertFalse("the list does not come back over it", Agents.polls(true, tapped.state, foreground = true))
        assertTrue("Close goes back to the list", Agents.listShown(true, Agents.closeBoard(tapped.state, agentsTab = true)))
        // Over the hand-back: the tapped page is the person's own, so a list read does not take it down.
        val handed = Agents.afterRead(Agents.afterRead(s, mac, list("dana"), 2).state, mac, gatePage, 3).state
        assertTrue("the setup is a hand-back", handed.boardOver && handed.handBack)
        val overHandBack = Agents.pushTapped(handed, page, agentsTab = true).state
        assertFalse(overHandBack.handBack)
        assertTrue(Agents.afterRead(overHandBack, mac, list("dana"), 4).state.boardOver)
        // CONTROL: on another tab the WebView is in view already; nothing is opened over the tabs.
        val elsewhere = Agents.pushTapped(s, page, agentsTab = false)
        assertEquals(Effect.LoadBoard(page), elsewhere.effect)
        assertFalse(elsewhere.state.boardOver)
        assertNull("the earlier failure is cleared", elsewhere.state.load.failure)
    }

    @Test fun anAppOpenedOnATappedNotificationShowsItsPage() {
        val opened = Agents.pushOpened(Agents.pageSettled(TabState(), mac, false, host), agentsTab = true)
        assertTrue(opened.boardOver)
        assertFalse("no reading under it, so no list comes up over it", Agents.polls(true, opened, foreground = true))
        val read = Agents.afterRead(Agents.startRun(opened, 100_000), mac, list("dana"), 1).state
        assertFalse(Agents.listShown(true, read))
        val base = Agents.pageSettled(TabState(), mac, false, host)
        assertSame("CONTROL: on another tab nothing changes", base, Agents.pushOpened(base, agentsTab = false))
    }
}
