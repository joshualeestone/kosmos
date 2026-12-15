package io.kosmos.app.rooms

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performScrollToNode
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#10664 on the real room screen: the newest post is deleted on the board while the person reads further up. The row
 * left at the end is their own, and the list used to follow any own post that became the newest, so the deletion would
 * have pulled them to the foot.
 */
@RunWith(RobolectricTestRunner::class)
class RoomGoneRowTest {

    @get:Rule val rule = createComposeRule()

    /** A post is one TalkBack stop: its words are in its description (Rooms.spoken), not a text node. */
    private fun said(n: Int) = hasContentDescription("Post number $n", substring = true)

    private fun post(n: Int, mine: Boolean) = mapOf("kind" to "post", "id" to "m$n", "from" to "eli", "operator" to mine,
        "text" to "Post number $n", "at" to "2026-10-22T15:%02d:00.000Z".format(n))

    private fun read(state: Rooms.RoomState, read: Int, rows: List<Map<String, Any?>>) = Rooms.roomAfterRead(state, read,
        BoardReply(200, mapOf("rows" to rows, "olderCount" to 0, "olderCursor" to null), contentType = "application/json"), emptyMap(), 0L)

    private val state = mutableStateOf(Rooms.RoomState("spring"))

    private fun show() = rule.setContent {
        RoomScreen(project = Rooms.parseProjects(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring"))))!!.projects[0],
            state = state.value, onBack = {}, onLoadOlder = {}, draft = "", returned = null, onReturnedTaken = {}, onDraft = {},
            box = RoomsPoller.Box(), onPost = {}, onOpenBoard = {})
    }

    /** Forty posts, the person's own at 39, another's at 40; the reader is up at post 5. */
    private fun readingFurtherUp(): List<Map<String, Any?>> {
        val rows = (1..40).map { post(it, mine = it == 39) }
        state.value = read(state.value, 1, rows)
        show()
        rule.onNode(hasScrollToIndexAction()).performScrollToNode(said(5))
        rule.onNode(said(5)).assertIsDisplayed()
        assertEquals("premise: the foot is out of sight", 0, rule.onAllNodes(said(39)).fetchSemanticsNodes().size)
        return rows
    }

    @Test fun theNewestPostDeletedLeavesTheReaderWhereTheyWere() {
        val rows = readingFurtherUp()
        state.value = read(state.value, 2, rows.dropLast(1))
        rule.waitForIdle()
        assertEquals("premise: post 40 is gone", "m39", state.value.rows!!.last().id)
        rule.onNode(said(5)).assertIsDisplayed()
    }

    @Test fun theirOwnPostThatGoesAndComesBackIsNotFollowed() {
        val rows = readingFurtherUp().dropLast(1)   // their own post 39 is the newest
        state.value = read(state.value, 2, rows)
        rule.waitForIdle()
        state.value = read(state.value, 3, rows.dropLast(1))
        rule.waitForIdle()
        state.value = read(state.value, 4, rows)
        rule.waitForIdle()
        assertEquals("premise: post 39 is back", "m39", state.value.rows!!.last().id)
        rule.onNode(said(5)).assertIsDisplayed()
    }

    @Test fun controlTheirOwnNewPostIsStillFollowed() {
        val rows = readingFurtherUp()
        state.value = read(state.value, 2, rows + post(41, mine = true))
        rule.waitForIdle()
        rule.onNode(said(41)).assertIsDisplayed()
    }
}
