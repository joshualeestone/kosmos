package io.kosmos.app.chat

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode

/** kosmos#10699 and #10857 as the chat draws them: an agent's offered answers as buttons, and the wake hello as Kosmos's line. */
/* Native graphics: the default measures every letter as 1 px, so no words would ever wrap. */
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@RunWith(RobolectricTestRunner::class)
class ChatOfferedAnswersTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L
    private val pressed = mutableListOf<Pair<String, String>>()
    private var state by mutableStateOf(ChatPoller.State())
    private val longest = "Yes, send it to all of them today, and tell me which ones have not answered yet."   // 80, the Mac's most

    private fun ask(vararg options: String) = mapOf("at" to "2026-12-05T10:00:01.000Z", "text" to "Shall I send it?", "from" to "dana", "options" to options.toList())
    private fun said(text: String, at: String = "2026-12-05T10:00:02.000Z") =
        mapOf("at" to at, "text" to text, "from" to null, "delivery" to mapOf("state" to "placed"))
    private fun thread(vararg rows: Map<String, Any?>) = Chat.Thread(Chat.parseRows(rows.toList()), olderCount = 0)

    private fun show(scale: Float = 1f) = rule.setContent {
        CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, scale)) {
            ChatScreen(name = "Dana", state = state, draft = "half a thought", onDraft = {}, onSend = { _, _ -> true }, onRetryPending = {},
                onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = {}, currentDraft = { "half a thought" }, now = now, clock = { now },
                session = "dana", onAnswer = { row, words -> pressed += row to words })
        }
    }

    private fun button(words: String) = rule.onNode(hasText(words) and hasClickAction())

    @Test fun aPressHandsOverTheRowAndItsWordsAndTheButtonsGoOnceAnswered() {
        val t = thread(ask("Yes", "Not yet"))
        state = ChatPoller.State(thread = t)
        show()
        rule.onNodeWithContentDescription("Answers").assertExists()
        button("Yes").assertIsEnabled().assertHeightIsAtLeast(48.dp).performClick()
        assertEquals(listOf(t.rows[0].id to "Yes"), pressed)
        rule.runOnIdle { state = state.copy(thread = thread(ask("Yes", "Not yet"), said("Yes"))) }
        button("Not yet").assertDoesNotExist()
        rule.onNodeWithContentDescription("Answers").assertDoesNotExist()
    }

    @Test fun whileAMessageOrAPressIsInTheAirTheButtonsAreOff() {
        state = ChatPoller.State(thread = thread(ask("Yes", "Not yet")), pending = listOf(Chat.Pending("p0", "Yes", now, after = "2026-12-05T10:00:01.000Z")))
        show()
        button("Not yet").assertIsNotEnabled().performClick()
        rule.runOnIdle { state = state.copy(pending = emptyList(), pressing = true) }
        button("Not yet").assertIsNotEnabled().performClick()
        assertTrue(pressed.isEmpty())
    }

    /** A search for the question's words leaves the person's answer out of the list: the buttons must not come back. */
    @Test fun aSearchNeverBringsAnsweredButtonsBack() {
        state = ChatPoller.State(thread = thread(ask("Yes", "Not yet"), said("Not yet")))
        show()
        rule.onNodeWithContentDescription("Search this conversation").performClick()
        rule.onNode(hasSetTextAction() and hasAnyAncestor(isRoot()) and SemanticsMatcher("the search box") { n ->
            n.config.getOrNull(SemanticsProperties.EditableText)?.text.isNullOrEmpty() }).performTextInput("Shall")
        rule.onNodeWithText("Shall I send it?", substring = true).assertExists()
        button("Not yet").assertDoesNotExist()
    }

    @Test fun theLongestAnswerIsWholeAtTheLargestTextSize() {
        assertEquals(80, longest.length)
        state = ChatPoller.State(thread = thread(ask(longest, "No")))
        show(scale = 2f)
        val layouts = mutableListOf<TextLayoutResult>()
        val words = rule.onNode(hasText(longest) and SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult), useUnmergedTree = true)
        rule.runOnIdle { words.fetchSemanticsNode().config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(layouts) }
        assertTrue("it wraps rather than running off", layouts.single().lineCount > 1)
        assertFalse("no word is cut", layouts.single().hasVisualOverflow)
        button(longest).performClick()
        assertEquals(listOf(longest), pressed.map { it.second })
    }

    /** The chat opens on what it had, without buttons, and the read then brings them onto the newest message (seen on an emulator). */
    @Test fun buttonsThatArriveOnTheNewestMessageAreScrolledIntoView() {
        val talk = (10..40).map { said("Note number $it.", "2026-12-05T09:$it:00.000Z") }.toTypedArray()
        val full = thread(*talk, ask(longest, "Hold it", "Neither"))
        state = ChatPoller.State(thread = Chat.withoutChoices(full))
        show(scale = 2f)
        rule.onNodeWithText("Shall I send it?", substring = true).assertIsDisplayed()
        button("Neither").assertDoesNotExist()
        rule.runOnIdle { state = state.copy(thread = full) }
        button("Neither").assertIsDisplayed()
    }

    @Test fun theWakeHelloIsKosmossLineAndATypedHelloIsThePersons() {
        state = ChatPoller.State(thread = thread(
            said("hello", "2026-12-05T10:00:00.000Z") + mapOf("automatic" to true),
            said("hello", "2026-12-05T10:00:05.000Z")))
        show()
        rule.onNodeWithText("Kosmos said hello to wake Dana.").assertExists()
        val mine = rule.onAllNodes(SemanticsMatcher("said by You") { n ->
            n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { it.startsWith("You") } ||
                n.config.getOrNull(SemanticsProperties.Text).orEmpty().any { it.text.startsWith("You") } }, useUnmergedTree = true)
        assertEquals("only the typed one is the person's", 1, mine.fetchSemanticsNodes().size)
    }
}
