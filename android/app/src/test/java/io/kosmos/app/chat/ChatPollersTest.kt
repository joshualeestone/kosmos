package io.kosmos.app.chat

import kotlinx.coroutines.isActive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 (shell-to-main review, iteration 1): the account-change guard. After [ChatPollers.clear] a poller still
 * held by an open chat gets a cancelled scope, so its sends, reactions and presses never go out under another account,
 * and every draft goes with it.
 */
@RunWith(RobolectricTestRunner::class)
class ChatPollersTest {

    private val mac = "https://studio.kosmosplus.com/"

    @After fun tidy() { ChatPollers.clear(); ChatDrafts.clear() }

    @Test fun aPollerDroppedByClearGetsACancelledScope() {
        val old = ChatPollers.get(mac, "dana")
        val oldScope = ChatPollers.scope(old)
        assertTrue("a kept poller's scope is live", oldScope.isActive)
        assertSame("one scope per poller", oldScope, ChatPollers.scope(old))

        ChatPollers.clear()   // another account signed in

        assertFalse("the scope it had is cancelled", oldScope.isActive)
        assertFalse("and asking again gives a cancelled one, never a fresh live scope", ChatPollers.scope(old).isActive)
        val fresh = ChatPollers.get(mac, "dana")
        assertNotSame("the same chat gets a new poller", old, fresh)
        assertTrue("whose scope is live", ChatPollers.scope(fresh).isActive)
        assertFalse("and the old one's stays cancelled", ChatPollers.scope(old).isActive)
    }

    @Test fun clearDropsEveryDraft() {
        ChatDrafts.put(mac, "dana", "half a thought")
        ChatDrafts.put(mac, "eli", "another")
        assertEquals("half a thought", ChatDrafts.get(mac, "dana"))
        ChatDrafts.clear()
        assertEquals("", ChatDrafts.get(mac, "dana"))
        assertEquals("", ChatDrafts.get(mac, "eli"))
    }

    /** Post-cap review: an account change lets the chat's kept readings go, so one account's words are not kept. */
    @Test fun clearLetsTheKeptReadingsGo() {
        val text = "| a | b |\n|---|---|\n| 1 | 2 |\naccount-test-" + System.nanoTime()
        io.kosmos.app.board.ChatMarkdown.blocks(text)
        val after = io.kosmos.app.board.ChatMarkdown.keptReadings
        ChatPollers.clear()
        io.kosmos.app.board.ChatMarkdown.blocks(text)
        assertEquals(after + 1, io.kosmos.app.board.ChatMarkdown.keptReadings)
    }
}
