package io.kosmos.app.chat

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * kosmos#11678: a rotation no longer makes the activity again, so the chat stays composed and only its size changes.
 * A reader at the newest message must still see it after the width changes and the same words wrap onto more lines.
 */
/* Native graphics: the default measures every letter as 1 px, so no words would ever wrap. */
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w900dp-h900dp")
@RunWith(RobolectricTestRunner::class)
class ChatRotateFollowTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L
    private var size by mutableStateOf(DpSize(880.dp, 380.dp))   // landscape

    private fun said(n: Int) = mapOf(
        "at" to "2026-12-05T09:${n.toString().padStart(2, '0')}:00.000Z", "from" to "dana",
        "text" to "Note $n. " + "The drafts are in your Files with the three decisions at the top, and the rest below. ".repeat(3),
    )

    private fun show(rows: List<Map<String, Any?>>) = rule.setContent {
        Box(Modifier.requiredSize(size)) {
            ChatScreen(name = "Dana", state = ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows), olderCount = 0)),
                draft = "", onDraft = {}, onSend = { _, _ -> true }, onRetryPending = {}, onRetryRow = {}, onDelete = {},
                onOpenBoard = {}, onBack = {}, currentDraft = { "" }, now = now, clock = { now }, session = "dana")
        }
    }

    /** Passed before the width was watched too (the taller screen covers it): the narrowing test below is the guard. */
    @Test fun aReaderAtTheNewestMessageStillSeesItAfterARotationToPortrait() {
        show((10..40).map { said(it) })
        rule.onNodeWithText("Note 40.", substring = true).assertIsDisplayed()
        rule.runOnIdle { size = DpSize(380.dp, 880.dp) }   // portrait: narrower, so every message is taller
        rule.waitForIdle()
        rule.onNodeWithText("Note 40.", substring = true).assertIsDisplayed()
    }

    /** Split screen made narrower, the height unchanged: the measured case that failed before the width was watched. */
    @Test fun aReaderAtTheNewestMessageStillSeesItWhenTheWindowNarrows() {
        show((10..40).map { said(it) })
        rule.onNodeWithText("Note 40.", substring = true).assertIsDisplayed()
        rule.runOnIdle { size = DpSize(300.dp, 380.dp) }
        rule.waitForIdle()
        rule.onNodeWithText("Note 40.", substring = true).assertIsDisplayed()
    }

    /** A reader part way up is left where they are: only a reader at the newest message is followed. */
    @Test fun aReaderPartWayUpIsNotMoved() {
        show((10..40).map { said(it) })
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(5)
        rule.runOnIdle { size = DpSize(380.dp, 880.dp) }
        rule.waitForIdle()
        rule.onNodeWithText("Note 40.", substring = true).assertDoesNotExist()
    }
}
