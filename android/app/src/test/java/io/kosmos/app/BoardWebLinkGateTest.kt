package io.kosmos.app

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.BoardWebViewClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/**
 * kosmos#8046: the WebView's link gate itself, driven through the client (not only the pure ShellLink rules). An
 * intent:// link, which the old hand-off used (kosmos#11310), opens nothing, however it is reached.
 */
@RunWith(RobolectricTestRunner::class)
class BoardWebLinkGateTest {
    private val app = ApplicationProvider.getApplicationContext<Application>()
    private val web = WebView(app)
    private val client = BoardWebViewClient(app, "https://login.kosmosplus.com", isOnline = { true }, onLoadFailure = { _, _ -> })

    private fun request(url: String, gesture: Boolean = true, redirect: Boolean = false, main: Boolean = true) =
        object : WebResourceRequest {
            override fun getUrl(): Uri = Uri.parse(url)
            override fun isForMainFrame() = main
            override fun isRedirect() = redirect
            override fun hasGesture() = gesture
            override fun getMethod() = "GET"
            override fun getRequestHeaders(): Map<String, String> = emptyMap()
        }

    private fun next(): Intent? = shadowOf(app).nextStartedActivity

    private val ours get() = "intent://open?address=x#Intent;scheme=kosmos-open;package=${app.packageName};" +
        "component=com.example.other/.Steal;launchFlags=0x43;S.address=x;SEL;action=android.intent.action.VIEW;end"

    @Test fun anIntentLinkOpensNothingTappedOrNot() {
        val theirs = "intent://open#Intent;scheme=kosmos-open;package=com.example.other;end"
        for (url in listOf(ours, theirs)) {
            assertTrue("tapped: swallowed", client.shouldOverrideUrlLoading(web, request(url)))
            assertTrue("no tap: swallowed", client.shouldOverrideUrlLoading(web, request(url, gesture = false)))
            assertTrue("a redirect: swallowed", client.shouldOverrideUrlLoading(web, request(url, redirect = true)))
            assertNull("and nothing is started", next())
        }
    }

    /** The control for the test above: the gate does start something for a tapped link it allows. */
    @Test fun aTappedOutsideSiteOpensInTheBrowser() {
        assertTrue(client.shouldOverrideUrlLoading(web, request("https://example.com/x")))
        val started = next()!!
        assertEquals(Intent.ACTION_VIEW, started.action)
        assertEquals("https://example.com/x", started.dataString)
    }

    @Test fun aFrameLoadsOnlyHttpsOrBlank() {
        assertFalse("https frame loads", client.shouldOverrideUrlLoading(web, request("https://example.com/x", main = false)))
        assertFalse("about:blank loads", client.shouldOverrideUrlLoading(web, request("about:blank", main = false)))
        assertTrue("http frame refused", client.shouldOverrideUrlLoading(web, request("http://example.com/x", main = false)))
        assertTrue("intent frame refused", client.shouldOverrideUrlLoading(web, request(ours, main = false)))
        assertNull("and a refused frame opens nothing", next())
    }

    @Test fun theCoordinatorLoadsInTheApp() {
        assertFalse("in app", client.shouldOverrideUrlLoading(web, request("https://login.kosmosplus.com/?tab=agents")))
        assertNull(next())
    }
}
