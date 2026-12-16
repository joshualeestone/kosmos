package io.kosmos.app

import android.app.Application
import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.BoardWebViewClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/**
 * kosmos#11319: the Kosmos+ page has its own light and dark look inside the app, which it takes from the app's mark
 * (`html.kapptabs`, BoardScriptsTest), so the app runs no restyling on it. Named for the restyling it replaced: CI asks for
 * this suite's report by name.
 */
@RunWith(RobolectricTestRunner::class)
class SignInThemeTest {
    private val origin = "https://login.kosmosplus.com"

    @Test fun aFinishedKosmosPlusPageIsNotRestyled() {
        val web = WebView(ApplicationProvider.getApplicationContext<Application>())
        var finished = 0
        val client = BoardWebViewClient(web.context, origin, isOnline = { true }, onLoadFailure = { _, _ -> }, onMainFrameFinished = { finished++ })
        for (path in listOf("/", "/account", "/signup")) client.onPageFinished(web, origin + path)
        assertEquals("CONTROL: the client saw each page finish", 3, finished)
        assertNull("no script runs on it", shadowOf(web).lastEvaluatedJavascript)
    }
}
