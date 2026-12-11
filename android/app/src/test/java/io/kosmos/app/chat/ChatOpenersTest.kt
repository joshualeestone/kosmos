package io.kosmos.app.chat

import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.isActive
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 (shell-to-main review, iteration 4): a chat's file opener is kept across a recreation, ended when the
 * chat closes or its computer changes, and ended for every chat on an account change, so a file never lands under
 * another account. Also: an opener whose scope has ended does nothing on a tap, never a card stuck on Opening.
 */
@RunWith(RobolectricTestRunner::class)
class ChatOpenersTest {

    private val mac = "https://studio.kosmosplus.com/"

    @After fun tidy() { ChatPollers.clear(); ChatDrafts.clear() }

    private fun opener(poller: io.kosmos.app.board.ChatPoller, m: String = mac) = ChatOpeners.get(poller, m) { scope, fg ->
        ChatFileOpener(ApplicationProvider.getApplicationContext(), m, { null }, scope, { true }, fg)
    }

    @Test fun keptForTheSameChatAndEndedOnAComputerChangeOrClose() {
        val p = ChatPollers.get(mac, "dana")
        val a = opener(p)
        assertSame("a recreation gets the same opener", a, opener(p))
        assertTrue(a.scope.isActive)

        val b = opener(p, "https://other.kosmosplus.com/")
        assertNotSame("another computer gets another", a, b)
        assertFalse("and the first one's work ends", a.scope.isActive)

        ChatOpeners.drop(p, mac)   // not this opener's computer: kept
        assertTrue(b.scope.isActive)
        ChatOpeners.drop(p, null)  // the chat closed
        assertFalse(b.scope.isActive)
        assertNotSame("a new chat opens fresh", b, opener(p))
    }

    @Test fun anAccountChangeEndsEveryOpener() {
        val p = ChatPollers.get(mac, "dana")
        val q = ChatPollers.get(mac, "eli")
        val a = opener(p); val b = opener(q)
        ChatPollers.clear()
        assertFalse(a.scope.isActive)
        assertFalse(b.scope.isActive)
    }

    @Test fun aTapOnAnOpenerWhoseScopeEndedLeavesTheCardsAsTheyWere() {
        val p = ChatPollers.get(mac, "dana")
        val k = opener(p)
        val before = k.opener.states.value
        val file = io.kosmos.app.board.ChatFiles.Attachment("0123456789abcdef01234567", "report.pdf", "application/pdf", 10,
            "pdf", "/api/attachment/0123456789abcdef01234567")
        // Controls: the file is one this phone opens and nothing else is opening, so only the ended scope can stop it.
        assertTrue("a file this phone opens", k.opener.opensHere(file))
        assertTrue("nothing else opening", io.kosmos.app.board.ChatFiles.mayOpen(before))
        ChatPollers.clear()
        k.opener.open(file)
        assertSame("nothing set to Opening", before, k.opener.states.value)
    }
}
