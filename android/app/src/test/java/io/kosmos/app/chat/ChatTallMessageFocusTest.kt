package io.kosmos.app.chat

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#12087: the chat's list must not claim a scroll of nothing, or TalkBack waits on it and skips a tall message. */
@RunWith(RobolectricTestRunner::class)
class ChatTallMessageFocusTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L

    private fun show() {
        val text = (1..200).joinToString("\n") { "Line $it of the long answer." }
        val rows = Chat.parseRows(listOf(mapOf("id" to "m1", "from" to "dana", "text" to text, "at" to "2026-12-05T10:39:00Z")))
        rule.setContent {
            ChatScreen(name = "Dana", state = ChatPoller.State(thread = Chat.Thread(rows, 0)), draft = "", onDraft = {},
                onSend = { _, _ -> true }, onRetryPending = {}, onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = {},
                currentDraft = { "" }, now = now, clock = { now }, session = "dana")
        }
        rule.waitForIdle()
    }

    private fun list() = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode().config
    private fun at() = list()[SemanticsProperties.VerticalScrollAxisRange].value()
    private fun scroll(x: Float, y: Float): Boolean {
        val said = rule.runOnIdle { list()[SemanticsActions.ScrollBy].action!!.invoke(x, y) }
        rule.waitForIdle()
        return said
    }

    @Test fun `a scroll of nothing is refused and moves nothing`() {
        show()
        val before = at()
        assertFalse(scroll(0f, 0f))
        assertEquals(before, at(), 0f)
    }

    @Test fun `a real scroll is still taken, both ways`() {
        show()
        val start = at()
        assertTrue(scroll(0f, -200f))
        val up = at()
        assertTrue("moved up: $start to $up", up < start)
        assertTrue(scroll(0f, 100f))
        assertTrue("moved back down: $up to ${at()}", at() > up)
    }
}
