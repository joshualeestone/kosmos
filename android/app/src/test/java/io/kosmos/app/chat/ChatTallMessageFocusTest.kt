package io.kosmos.app.chat

import android.view.accessibility.AccessibilityNodeInfo
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasScrollAction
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

/** kosmos#12087, #12091: the chat's list must not claim a scroll that cannot show a tall message in full: with that answer
 *  TalkBack did not focus the message. */
@RunWith(RobolectricTestRunner::class)
class ChatTallMessageFocusTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L

    private fun show(texts: List<String> = listOf((1..200).joinToString("\n") { "Line $it of the long answer." })) {
        val rows = Chat.parseRows(texts.mapIndexed { i, text -> mapOf("id" to "m$i", "from" to "dana", "text" to text,
            "at" to "2026-12-05T10:%02d:00Z".format(i)) })
        show(ChatPoller.State(thread = Chat.Thread(rows, 0)))
    }
    private fun show(state: ChatPoller.State) {
        rule.setContent {
            ChatScreen(name = "Dana", state = state, draft = "", onDraft = {},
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

    @Test fun `a real scroll among short messages is still taken, both ways`() {
        show((0..59).map { "Short message $it." })
        val start = at()
        assertTrue(scroll(-200f))
        val up = at()
        assertTrue("moved up: $start to $up", up < start)
        assertTrue(scroll(100f))
        assertTrue("moved back down: $up to ${at()}", at() > up)
    }

    /** kosmos#12091: made, so a file card at the edge of a tall message comes into view, and answered no. */
    @Test fun `a small scroll inside a tall message is made but not claimed`() {
        show()
        val start = at()
        assertFalse(scroll(-200f))
        assertTrue("moved up: $start to ${at()}", at() < start)
    }

    /** kosmos#12091: the screen a chat opens on, its newest message's foot showing and its top out of view. */
    @Test fun `showing a message too tall to show whole is refused when its foot is in view`() {
        show()
        val message = rule.onNode(hasText("Line 100 of the long answer.", substring = true) and hasAnyAncestor(hasScrollToIndexAction()))
            .fetchSemanticsNode()
        val list = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode()
        val listFoot = list.positionInRoot.y + list.size.height
        assertTrue("premise: its top is above the list", message.positionInRoot.y < list.positionInRoot.y)
        assertTrue("premise: its foot is in view, above the list's", message.positionInRoot.y + message.size.height < listFoot)
        val before = at()
        val said = rule.runOnIdle {
            (message.root as ViewRootForTest).view.accessibilityNodeProvider
                .performAction(message.id, AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id, null)
        }
        rule.waitForIdle()
        assertFalse(said)
        assertTrue("the scroll itself was made: $before to ${at()}", at() < before)
    }

    /** A page scroll, through the provider TalkBack uses: claimed as before, though one message covers the list after it. */
    @Test fun `a page scroll inside a tall message is still claimed, both ways`() {
        show()
        fun page(action: AccessibilityNodeInfo.AccessibilityAction): Boolean {
            val list = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode()
            val said = rule.runOnIdle {
                (list.root as ViewRootForTest).view.accessibilityNodeProvider.performAction(list.id, action.id, null)
            }
            rule.waitForIdle()
            return said
        }
        val start = at()
        assertTrue(page(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD))
        val up = at()
        assertTrue("moved up: $start to $up", up < start)
        assertTrue(page(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD))
        assertFalse("premise: the message still covers the list here", scroll(-10f))
        val top = at()
        assertTrue(page(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD))
        assertTrue("moved down: $top to ${at()}", at() > top)
    }

    /** kosmos#12087: unsent messages shown before any conversation was read, in a box of their own, as it opens. */
    @Test fun `showing an unsent message taller than its box is refused as the box opens, and the scroll made`() {
        show(ChatPoller.State(pending = listOf(Chat.Pending("u1", (1..200).joinToString("\n") { "Line $it of the unsent message." },
            now - 60_000, Chat.PendingState.Failed("Dana is busy")))))
        val message = rule.onNode(hasText("Line 5 of the unsent message.", substring = true) and hasAnyAncestor(hasScrollAction()))
            .fetchSemanticsNode()
        val box = rule.onNode(hasScrollAction()).fetchSemanticsNode()
        assertTrue("premise: its top is in view, below the box's", message.positionInRoot.y > box.positionInRoot.y)
        assertTrue("premise: its foot is below the box",
            message.positionInRoot.y + message.size.height > box.positionInRoot.y + box.size.height)
        fun at() = rule.onNode(hasScrollAction()).fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].value()
        val before = at()
        val said = rule.runOnIdle {
            (message.root as ViewRootForTest).view.accessibilityNodeProvider
                .performAction(message.id, AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id, null)
        }
        rule.waitForIdle()
        assertFalse(said)
        assertTrue("the scroll itself was made: $before to ${at()}", at() > before)
    }
}
