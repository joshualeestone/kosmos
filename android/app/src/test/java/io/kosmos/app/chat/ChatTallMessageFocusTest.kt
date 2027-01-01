package io.kosmos.app.chat

import android.view.accessibility.AccessibilityNodeInfo
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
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

/** kosmos#12087: the chat's list must not claim a scroll of nothing: with that answer TalkBack did not focus a tall message. */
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
    private fun scroll(y: Float): Boolean {
        val said = rule.runOnIdle { list()[SemanticsActions.ScrollBy].action!!.invoke(0f, y) }
        rule.waitForIdle()
        return said
    }

    @Test fun `a scroll of nothing is refused and moves nothing`() {
        show()
        val before = at()
        assertFalse(scroll(0f))
        assertEquals(before, at(), 0f)
    }

    /** What TalkBack asks before it focuses an item at the list's edge, through the same provider it uses. */
    @Test fun `showing a message whose ends are both out of view is refused`() {
        show()
        scroll(-300f)
        val message = rule.onNode(hasText("Line 100 of the long answer.", substring = true) and hasAnyAncestor(hasScrollToIndexAction()))
            .fetchSemanticsNode()
        val list = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode()
        assertTrue("premise: its top is above the list", message.positionInRoot.y < list.positionInRoot.y)
        assertTrue("premise: its foot is below the list",
            message.positionInRoot.y + message.size.height > list.positionInRoot.y + list.size.height)
        val before = at()
        val said = rule.runOnIdle {
            (message.root as ViewRootForTest).view.accessibilityNodeProvider
                .performAction(message.id, AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id, null)
        }
        rule.waitForIdle()
        assertFalse(said)
        assertEquals(before, at(), 0f)
    }

    @Test fun `a real scroll is still taken, both ways`() {
        show()
        val start = at()
        assertTrue(scroll(-200f))
        val up = at()
        assertTrue("moved up: $start to $up", up < start)
        assertTrue(scroll(100f))
        assertTrue("moved back down: $up to ${at()}", at() > up)
    }
}
