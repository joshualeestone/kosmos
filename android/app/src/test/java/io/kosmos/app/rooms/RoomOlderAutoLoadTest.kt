package io.kosmos.app.rooms

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.createComposeRule
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#11154 on the real room screen: at the top, the earlier page reads by itself, also after a read that was dropped. */
@RunWith(RobolectricTestRunner::class)
class RoomOlderAutoLoadTest {

    @get:Rule val rule = createComposeRule()

    private val state = mutableStateOf(Rooms.RoomState("spring"))
    private val asked = mutableListOf<String?>()

    /** Two posts, so the top is in view, with earlier ones behind c1. A read is left out, as a slow computer's would be. */
    private fun showWithAReadOut() {
        val rows = (1..2).map { mapOf("kind" to "post", "id" to "m$it", "from" to "eli", "text" to "Post number $it", "at" to "2026-10-22T15:0$it:00.000Z") }
        state.value = Rooms.roomAfterRead(state.value, 1, BoardReply(200, mapOf("rows" to rows, "olderCount" to 4, "olderCursor" to "c1"),
            contentType = "application/json"), emptyMap(), 0L)
        rule.setContent {
            RoomScreen(project = Rooms.parseProjects(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring"))))!!.projects[0],
                state = state.value, onBack = {}, onLoadOlder = { asked += state.value.older?.cursor; state.value = state.value.copy(loadingOlder = true) },
                draft = "", returned = null, onReturnedTaken = {}, onDraft = {}, box = RoomsPoller.Box(), onPost = {}, onOpenBoard = {})
        }
        rule.waitForIdle()
        assertEquals("premise: at the top it reads by itself, once", listOf<String?>("c1"), asked)
    }

    @Test fun aPlaceMovedDuringAReadIsReadFromOnceThatReadEnds() {
        showWithAReadOut()
        state.value = state.value.copy(older = Rooms.Older(3, "c2"))   // a refresh moved it
        rule.waitForIdle()
        assertEquals("never two reads at once", listOf<String?>("c1"), asked)
        state.value = Rooms.olderAfterRead(state.value, "c1", BoardReply(400, null), emptyMap())   // dropped: not its place any more
        rule.waitForIdle()
        assertEquals(listOf<String?>("c1", "c2"), asked)
    }

    @Test fun controlAFailedReadWaitsForTryAgain() {
        showWithAReadOut()
        state.value = Rooms.olderAfterRead(state.value, "c1", BoardReply(503, null), emptyMap())
        rule.waitForIdle()
        assertEquals("no read by itself after a failure", listOf<String?>("c1"), asked)
    }
}
