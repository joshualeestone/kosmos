package io.kosmos.app

import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.BoardWebViewClient
import io.kosmos.app.shell.ShellLoad
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 (shell-to-main review, iteration 7): a board renderer that dies is handled, so Android does not end the
 * whole app with it, and the host builds a new WebView for the board.
 */
@RunWith(RobolectricTestRunner::class)
class BoardRendererTest {
    @Test fun aDeadRendererIsHandledAndTheHostIsTold() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        var gone = 0
        val client = BoardWebViewClient(ctx, "https://login.kosmosplus.com", { true },
            onLoadFailure = { _: ShellLoad.LoadFailure, _: String? -> }, onRendererGone = { gone++ })
        val detail = object : RenderProcessGoneDetail() {
            override fun didCrash() = false
            override fun rendererPriorityAtExit() = 0
        }
        assertTrue("handled: the app is not ended", client.onRenderProcessGone(WebView(ctx), detail))
        assertEquals(1, gone)
    }

    @Test fun theHostRebuildsTheBoardWebView() {
        val src = java.io.File("src/main/java/io/kosmos/app/MainActivity.kt").readText()
        assertTrue(src.contains("loadOnBuild = ShellLoad.reloadsAfterRendererGone(rendererDeaths, now)"))
        assertTrue(src.contains("webGeneration++"))
        assertTrue(src.contains("if (loadOnBuild) loadUrl(boardUrl)"))
        assertTrue(src.contains("androidx.compose.runtime.key(webGeneration) { AndroidView("))
    }

    /** Round 9 review: one rebuild loads the board again; a second death within a minute waits for Try again. */
    @Test fun aSecondDeathWithinAMinuteDoesNotReloadByItself() {
        assertTrue(ShellLoad.reloadsAfterRendererGone(listOf(1_000L), 1_000L))
        assertEquals(false, ShellLoad.reloadsAfterRendererGone(listOf(1_000L, 30_000L), 30_000L))
        assertTrue("a minute apart", ShellLoad.reloadsAfterRendererGone(listOf(1_000L, 61_000L), 61_000L))
    }
}
