package io.kosmos.app.chat

import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.GifPreviewer
import io.kosmos.app.board.Gifs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#11478 (review): /giphy clears the box, so a preview dropped when the screen is made again (a light/dark switch) took the
 * person's words with it. KeepGifPreview keeps the open preview's words across that and opens it again for them.
 */
@RunWith(RobolectricTestRunner::class)
class GifPreviewKeptTest {

    @get:Rule val rule = createComposeRule()

    private val mac = "https://studio.kosmosplus.com"
    private val made = mutableListOf<GifPreviewer<String>>()
    private val searched = mutableListOf<String>()

    private fun found() = BoardReply(200, mapOf("ok" to true, "gif" to mapOf("id" to "abc", "title" to "High Five",
        "preview" to mapOf("src" to "/api/gifs/image?url=p-abc", "width" to 200, "height" to 150),
        "send" to mapOf("url" to "https://i.giphy.com/abc.gif"))), contentType = "application/json")

    private fun previewer() = GifPreviewer<String>(mac, Gifs.Scope.AGENT, "dana", { "tok" },
        ask = { r -> searched += r.url; found() },
        fetch = { BoardBytes(200, "image/gif", "GIF89a....".toByteArray(Charsets.ISO_8859_1)) },
        decode = { "drawn" },
        runIn = CoroutineScope(Job() + Dispatchers.Unconfined)).also { made += it }

    @Test fun anOpenPreviewComesBackForTheSameWordsWhenTheScreenIsMadeAgain() {
        val restore = StateRestorationTester(rule)
        restore.setContent {
            val p = remember { previewer() }
            KeepGifPreview(p, "chat|dana")
        }
        rule.waitForIdle()
        rule.runOnIdle { made[0].open("high five") }
        rule.waitForIdle()
        assertEquals(1, searched.size)

        restore.emulateSavedInstanceStateRestore()
        rule.waitForIdle()

        assertEquals("the screen made again has its own previewer", 2, made.size)
        assertEquals("high five", made[1].state.value?.preview?.words)
        assertEquals("it searched again for the same words", 2, searched.size)
    }

    /** The room's host closes its previewer when the screen goes (DisposableEffect before KeepGifPreview): the words are
     *  saved before that close can clear them, so the preview still comes back. */
    @Test fun aPreviewClosedAsTheScreenGoesStillComesBack() {
        val restore = StateRestorationTester(rule)
        restore.setContent {
            val p = remember { previewer() }
            DisposableEffect(p) { onDispose { p.close() } }
            KeepGifPreview(p, "room|website")
        }
        rule.waitForIdle()
        rule.runOnIdle { made[0].open("party") }
        rule.waitForIdle()

        restore.emulateSavedInstanceStateRestore()
        rule.waitForIdle()

        assertEquals(2, made.size)
        assertNull("the old previewer was closed", made[0].state.value)
        assertEquals("party", made[1].state.value?.preview?.words)
    }

    @Test fun aPreviewThatWentStaysGoneWhenTheScreenIsMadeAgain() {
        val restore = StateRestorationTester(rule)
        restore.setContent {
            val p = remember { previewer() }
            KeepGifPreview(p, "chat|dana")
        }
        rule.waitForIdle()
        rule.runOnIdle { made[0].open("high five") }
        rule.waitForIdle()
        rule.runOnIdle { made[0].cancel() }
        rule.waitForIdle()

        restore.emulateSavedInstanceStateRestore()
        rule.waitForIdle()

        assertEquals(2, made.size)
        assertNull("cancelled before: nothing opens", made[1].state.value)
        assertEquals(1, searched.size)
    }
}
