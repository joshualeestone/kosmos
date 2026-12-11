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
 * kosmos#8046 (shell-to-main review, iteration 1): the WebView's link gate itself, driven through the client (not only
 * the pure ShellLink rules): an intent:// hand-off opens this app's OpenAddressActivity and nothing else, only on a tap,
 * and keeps none of what the page put in the intent besides its address.
 */
@RunWith(RobolectricTestRunner::class)
class BoardWebHandOffTest {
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

    @Test fun aTappedHandOffOpensOnlyOurOpenAddressActivity() {
        assertTrue("taken", client.shouldOverrideUrlLoading(web, request(ours)))
        val started = next()!!
        assertEquals("the component is forced, never the page's", app.packageName, started.component?.packageName)
        assertEquals(BoardWebViewClient.OPEN_ADDRESS_ACTIVITY, started.component?.className)
        assertEquals("only NEW_TASK is kept", Intent.FLAG_ACTIVITY_NEW_TASK, started.flags)
        assertNull("no selector from the page", started.selector)
        assertEquals("the address goes through", "x", started.getStringExtra("address"))
    }

    @Test fun anotherPackagesHandOffOpensNothing() {
        val theirs = "intent://open#Intent;scheme=kosmos-open;package=com.example.other;end"
        assertTrue("swallowed", client.shouldOverrideUrlLoading(web, request(theirs)))
        assertNull(next())
    }

    @Test fun aHandOffWithoutATapOrByRedirectIsNotHandedOff() {
        client.shouldOverrideUrlLoading(web, request(ours, gesture = false))
        client.shouldOverrideUrlLoading(web, request(ours, redirect = true))
        val started = next()
        assertFalse("never our activity without a tap", started?.component?.className == BoardWebViewClient.OPEN_ADDRESS_ACTIVITY)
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
