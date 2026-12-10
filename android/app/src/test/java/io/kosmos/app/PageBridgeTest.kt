package io.kosmos.app

import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.PageBridge
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#10663 (bridge-8046): the page bridge takes messages from the coordinator's own main frame only, and defines the
 * page's app handler on the coordinator's origin only.
 */
@RunWith(RobolectricTestRunner::class)
class PageBridgeTest {
    private val o = "https://login.kosmosplus.com"

    private fun read(data: String?, from: String?, main: Boolean = true) = PageBridge.read(data, from, main, o)

    @Test fun signInAndSignOutFromTheCoordinatorsMainFrame() {
        assertEquals(PageBridge.Message.SignedOut, read("out", o).first)
        assertEquals(PageBridge.Message.SignedIn("kst_abc"), read("in:kst_abc", "$o/").first)
    }

    @Test fun anotherOriginIsRefused() {
        assertEquals(PageBridge.Drop.WRONG_ORIGIN, read("out", "https://studio.kosmosplus.com").second)
        assertEquals("a lookalike", PageBridge.Drop.WRONG_ORIGIN, read("out", "https://login.kosmosplus.com.evil.example").second)
        assertEquals("not https", PageBridge.Drop.WRONG_ORIGIN, read("out", "http://login.kosmosplus.com").second)
        assertEquals("another port", PageBridge.Drop.WRONG_ORIGIN, read("out", "https://login.kosmosplus.com:8443").second)
        assertEquals(PageBridge.Drop.WRONG_ORIGIN, read("out", null).second)
        assertNull(read("out", "https://studio.kosmosplus.com").first)
    }

    @Test fun aSubframeIsRefused() {
        assertEquals(PageBridge.Drop.SUBFRAME, read("out", o, main = false).second)
        assertNull(read("in:kst_abc", o, main = false).first)
    }

    @Test fun anythingElseIsUnreadable() {
        for (d in listOf(null, "", "in:", "in:a b", "in:a\nb", "OUT", "{\"token\":null}", "in:" + "x".repeat(4097))) {
            assertEquals("[$d]", PageBridge.Drop.UNREADABLE, read(d, o).second)
        }
    }

    @Test fun theAliasIsOnTheCoordinatorsOriginOnly() {
        assertEquals(setOf(o), PageBridge.allowedOrigins("$o/"))
        val s = PageBridge.aliasScript(o)!!
        assertTrue("it checks the origin itself", s.contains("location.origin !== '$o'"))
        assertTrue("and the main frame", s.contains("window.top !== window"))
        assertTrue("never over a page's own webkit", s.contains("if (window.webkit) return;"))
        assertFalse("no board origin in it", s.contains("studio"))
        assertNull("an origin that cannot be quoted makes no script", PageBridge.aliasScript("https://a'b.example"))
    }

    @Test fun installRegistersBothForTheCoordinatorOnly() {
        val web = WebView(ApplicationProvider.getApplicationContext())
        val listened = mutableListOf<Pair<String, Set<String>>>()
        val started = mutableListOf<Set<String>>()
        val ok = PageBridge.install(web, o, onMessage = {}, supported = { true },
            addListener = { name, origins, _ -> listened.add(name to origins) },
            addStart = { _, origins -> started.add(origins); null })
        assertTrue(ok)
        assertEquals(listOf(PageBridge.listenerName to setOf(o)), listened)
        assertEquals(listOf(setOf(o)), started)
    }

    @Test fun anOldWebViewGetsNothing() {
        val web = WebView(ApplicationProvider.getApplicationContext())
        var added = 0
        assertFalse(PageBridge.install(web, o, onMessage = {}, supported = { false },
            addListener = { _, _, _ -> added++ }, addStart = { _, _ -> added++; null }))
        assertEquals(0, added)
    }

    @Test fun aDroppedMessageIsLoggedByReasonNeverByContent() {
        val got = mutableListOf<PageBridge.Message>()
        val logged = mutableListOf<String>()
        PageBridge.handle("in:kst_secret", "https://studio.kosmosplus.com", true, o, { got.add(it) }, { logged.add(it) })
        PageBridge.handle("in:kst_secret", o, false, o, { got.add(it) }, { logged.add(it) })
        assertTrue("nothing handed on", got.isEmpty())
        assertEquals(listOf("page bridge dropped a message: WRONG_ORIGIN", "page bridge dropped a message: SUBFRAME"), logged)
        assertFalse(logged.any { it.contains("kst_secret") })
        PageBridge.handle("out", o, true, o, { got.add(it) }, { logged.add(it) })
        assertEquals(listOf<PageBridge.Message>(PageBridge.Message.SignedOut), got)
    }
}
