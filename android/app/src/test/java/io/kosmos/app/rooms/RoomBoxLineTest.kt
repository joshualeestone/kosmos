package io.kosmos.app.rooms

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The line under a room's box on the real screen: what the last post came to, once, and gone when the box is empty. */
@RunWith(RobolectricTestRunner::class)
class RoomBoxLineTest {

    @get:Rule val rule = createComposeRule()
    private val box = mutableStateOf(RoomsPoller.Box())

    private fun show() = rule.setContent {
        RoomScreen(project = Rooms.parseProjects(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring"))))!!.projects[0],
            state = Rooms.RoomState("spring"), onBack = {}, onLoadOlder = {}, draft = "", returned = null, onReturnedTaken = {}, onDraft = {},
            box = box.value, onPost = {}, onOpenBoard = {})
    }

    @Test fun theLastPostsLineShowsOnceAndGoes() {
        show()
        for (words in listOf("Not posted. No.", Rooms.unsureLine)) {
            box.value = RoomsPoller.Box(line = words)
            rule.onNodeWithText(words).assertIsDisplayed()   // fails on two
        }
        box.value = RoomsPoller.Box()
        rule.onNodeWithText(Rooms.unsureLine).assertDoesNotExist()
    }
}
