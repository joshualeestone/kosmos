package io.kosmos.app.rooms

import android.view.accessibility.AccessibilityNodeInfo
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#12087, #12091 in a project room: its list makes, but must not claim, a scroll that cannot show a tall post in full;
 *  a page scroll is still claimed. */
@RunWith(RobolectricTestRunner::class)
class RoomTallPostFocusTest {

    @get:Rule val rule = createComposeRule()

    private fun list() = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode().config
    private fun at() = list()[SemanticsProperties.VerticalScrollAxisRange].value()
    private fun scroll(y: Float): Boolean {
        val said = rule.runOnIdle { list()[SemanticsActions.ScrollBy].action!!.invoke(0f, y) }
        rule.waitForIdle()
        return said
    }

    @Test fun `a scroll that cannot show a tall post whole is not claimed, and a real one is still made`() {
        val rows = listOf(mapOf("kind" to "post", "id" to "m1", "from" to "eli", "at" to "2026-10-22T15:01:00.000Z",
            "text" to (1..200).joinToString("\n") { "Line $it of the long post." }))
        val state = Rooms.roomAfterRead(Rooms.RoomState("spring"), 1, BoardReply(200, mapOf("rows" to rows, "olderCount" to 0),
            contentType = "application/json"), emptyMap(), 0L)
        rule.setContent {
            RoomScreen(project = Rooms.parseProjects(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring"))))!!.projects[0],
                state = state, onBack = {}, onLoadOlder = {}, draft = "", returned = null, onReturnedTaken = {}, onDraft = {},
                box = RoomsPoller.Box(), onPost = {}, onOpenBoard = {})
        }
        rule.waitForIdle()
        val start = at()
        assertFalse(scroll(0f))
        assertEquals(start, at(), 0f)
        // kosmos#12091: made, but not claimed, while the one post covers the list. A positive y is toward the older posts,
        // though the list is reversed.
        assertFalse(scroll(200f))
        val older = at()
        assertTrue("moved: $start to $older", older > start)
        assertFalse(scroll(-100f))
        assertTrue("moved back: $older to ${at()}", at() < older)
        // A page scroll, through the provider TalkBack uses, is claimed as before.
        val list = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode()
        val before = at()
        val paged = rule.runOnIdle {
            (list.root as ViewRootForTest).view.accessibilityNodeProvider
                .performAction(list.id, AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD.id, null)
        }
        rule.waitForIdle()
        assertTrue(paged)
        assertTrue("moved: $before to ${at()}", at() > before)
        assertFalse("premise: the post still covers the list", scroll(10f))
    }
}
