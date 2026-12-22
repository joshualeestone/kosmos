package io.kosmos.app.chat

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * kosmos#11678: a rotation no longer makes the activity again, so the chat stays composed and only its size changes.
 * A reader at the newest message must still see all of it after the width changes and the same words wrap onto more
 * lines. On a device the list's new size and the new configuration (whose width sets a bubble's widest) can arrive a
 * frame apart, so each case changes the size first and the configuration in the next frame.
 */
/* Native graphics: the default measures every letter as 1 px, so no words would ever wrap. */
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w900dp-h900dp")
@RunWith(RobolectricTestRunner::class)
class ChatRotateFollowTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L
    private var size by mutableStateOf(DpSize(880.dp, 380.dp))   // landscape
    private var screenWidth by mutableStateOf(880)

    private fun said(n: Int) = mapOf(
        "at" to "2026-12-05T09:${n.toString().padStart(2, '0')}:00.000Z", "from" to "dana",
        "text" to "Note $n. " + "The drafts are in your Files with the three decisions at the top, and the rest below. ".repeat(3),
    )

    private fun show(rows: List<Map<String, Any?>>) = rule.setContent {
        val base = LocalConfiguration.current
        val conf = android.content.res.Configuration(base).apply { screenWidthDp = screenWidth }
        CompositionLocalProvider(LocalConfiguration provides conf) {
            Box(Modifier.requiredSize(size)) {
                ChatScreen(name = "Dana", state = ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows), olderCount = 0)),
                    draft = "", onDraft = {}, onSend = { _, _ -> true }, onRetryPending = {}, onRetryRow = {}, onDelete = {},
                    onOpenBoard = {}, onBack = {}, currentDraft = { "" }, now = now, clock = { now }, session = "dana")
            }
        }
    }

    /** The newest message's last line is inside the list, not only its first. */
    private fun newestWhollyShown() {
        val newest = rule.onNodeWithText("Note 40.", substring = true).assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        val list = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode().boundsInRoot
        assertTrue("newest ends at ${newest.bottom}, the list at ${list.bottom}", newest.bottom <= list.bottom + 1f)
    }

    private fun turnTo(to: DpSize) {
        rule.runOnIdle { size = to }
        rule.waitForIdle()
        rule.runOnIdle { screenWidth = to.width.value.toInt() }
        rule.waitForIdle()
    }

    @Test fun aReaderAtTheNewestMessageSeesAllOfItAfterARotationToPortrait() {
        show((10..40).map { said(it) })
        newestWhollyShown()
        turnTo(DpSize(380.dp, 880.dp))
        newestWhollyShown()
    }

    /** The screen's width alone changing (the frame after the list's, on a device): bubbles narrow and grow taller. */
    @Test fun aReaderAtTheNewestMessageSeesAllOfItWhenOnlyTheScreenWidthChanges() {
        show((10..40).map { said(it) })
        newestWhollyShown()
        rule.runOnIdle { screenWidth = 300 }
        rule.waitForIdle()
        newestWhollyShown()
    }

    /** Split screen made narrower, the height unchanged. */
    @Test fun aReaderAtTheNewestMessageSeesAllOfItWhenTheWindowNarrows() {
        show((10..40).map { said(it) })
        newestWhollyShown()
        turnTo(DpSize(300.dp, 380.dp))
        newestWhollyShown()
    }

    /** The edge of the loose rule: a reader whose second newest line is on screen counts as at the end (as for a new
     *  message or the keyboard), so a narrower window takes them to the newest, which was not on screen before. */
    @Test fun aReaderOneMessageShortCountsAsAtTheEnd() {
        show((10..40).map { said(it) })
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(27)
        rule.waitForIdle()
        assertTrue("the newest is off screen first",
            rule.onAllNodesWithText("Note 40.", substring = true).fetchSemanticsNodes().isEmpty())
        turnTo(DpSize(300.dp, 380.dp))
        newestWhollyShown()
    }

    /** A reader a few messages up in landscape is not at the end, though the taller portrait list, before the bubbles
     *  rewrap a frame later, shows the second newest: they stay where they were. Failed before a resize frame kept the
     *  reading from before it (the second frame followed them). */
    @Test fun aReaderAFewMessagesUpIsNotMovedByARotation() {
        show((10..40).map { said(it) })
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(25)
        rule.waitForIdle()
        val before = topShown()
        turnTo(DpSize(380.dp, 880.dp))
        assertEquals("the reader stays where they were", before, topShown())
    }

    private fun topShown(): String {
        val list = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode().boundsInRoot
        val top = rule.onAllNodesWithText("Note ", substring = true).fetchSemanticsNodes()
            .filter { it.boundsInRoot.bottom > list.top && it.boundsInRoot.top < list.bottom }
            .minBy { it.boundsInRoot.top }
        return top.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("").substringBefore(". ") + "."
    }

    /** A reader part way up is left where they are: only a reader at the newest message is followed. */
    @Test fun aReaderPartWayUpIsNotMoved() {
        show((10..40).map { said(it) })
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(5)
        turnTo(DpSize(380.dp, 880.dp))
        rule.onNodeWithText("Note 40.", substring = true).assertDoesNotExist()
    }
}
