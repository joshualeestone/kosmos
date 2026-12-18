package io.kosmos.app.rooms

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#11317 on the real room screen: the line of a post that never reached an agent shows once, and is a spoken line. */
@RunWith(RobolectricTestRunner::class)
class RoomHeldLineTest {

    @get:Rule val rule = createComposeRule()
    private val spoken = SemanticsMatcher.expectValue(SemanticsProperties.LiveRegion, LiveRegionMode.Polite)
    private val box = mutableStateOf(RoomsPoller.Box())

    private fun show() = rule.setContent {
        RoomScreen(project = Rooms.parseProjects(mapOf("projects" to listOf(mapOf("id" to "spring", "name" to "Spring"))))!!.projects[0],
            state = Rooms.RoomState("spring"), onBack = {}, onLoadOlder = {}, draft = "", returned = null, onReturnedTaken = {}, onDraft = {},
            box = box.value, onPost = {}, onOpenBoard = {})
    }

    @Test fun theDidNotReachLineIsShownOnceAndSpoken() {
        show()
        for (words in listOf("Posted, not to everyone. This did not reach Eli within a day.",
                "Posted, not to everyone. This did not reach Eli and Gus within a day.")) {
            box.value = RoomsPoller.Box(line = words, stays = true)
            rule.onNodeWithText(words).assertIsDisplayed()   // fails on two
            rule.onNode(hasText(words) and spoken).assertExists()
        }
        box.value = RoomsPoller.Box()
        rule.onNodeWithText("Posted, not to everyone. This did not reach Eli and Gus within a day.").assertDoesNotExist()
    }

    @Test fun anyOtherLineShowsAsBefore() {
        show()
        box.value = RoomsPoller.Box(line = "Not posted. No.")
        rule.onNodeWithText("Not posted. No.").assertIsDisplayed()
        rule.onNode(hasText("Not posted. No.") and spoken).assertDoesNotExist()
    }
}
