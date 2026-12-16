package io.kosmos.app

import android.app.Application
import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.BoardScripts
import io.kosmos.app.shell.BoardWebViewClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/**
 * kosmos#11319: the Kosmos+ page has its own light and dark look inside the app, which it takes from the app's mark
 * (`html.kapptabs`). The app marks it and adds no colours of its own.
 */
@RunWith(RobolectricTestRunner::class)
class SignInThemeTest {
    private val origin = "https://login.kosmosplus.com"

    @Test fun theAppMarksThePageSignedInOrOut() {
        for (session in listOf(null, "KST1.x")) {
            assertTrue("the mark the page's own look hangs on", BoardScripts.startScripts(session, coordinatorOrigin = origin).any { "classList.add('kapptabs')" in it })
        }
    }

    @Test fun aFinishedKosmosPlusPageIsNotRestyled() {
        val web = WebView(ApplicationProvider.getApplicationContext<Application>())
        var finished = 0
        val client = BoardWebViewClient(web.context, origin, isOnline = { true }, onLoadFailure = { _, _ -> }, onMainFrameFinished = { finished++ })
        for (path in listOf("/", "/account", "/signup")) client.onPageFinished(web, origin + path)
        assertEquals("CONTROL: the client saw each page finish", 3, finished)
        assertNull("no script runs on it", shadowOf(web).lastEvaluatedJavascript)
    }
}
