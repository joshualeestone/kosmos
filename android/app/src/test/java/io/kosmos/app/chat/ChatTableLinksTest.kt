package io.kosmos.app.chat

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatEmoji
import io.kosmos.app.board.ChatMarkdown
import io.kosmos.app.board.ChatPoller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * tablelinks-8046: what TalkBack is given for a table message's links, read from the chat's own semantics tree (a device
 * layout dump does not list custom actions). The bubble is one stop with one "Links in this message" action, however many
 * links the table holds, and that action opens a sheet in which every link is its own stop and opens its address. It
 * replaces one action per link, which passed Android's limit of 31 on one element at about thirty links and left the
 * rest out of reach.
 */
@RunWith(RobolectricTestRunner::class)
class ChatTableLinksTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L
    private val opened = mutableListOf<String>()

    /** A table of [n] rows, each with a link to https://x.example/<row>, after a line with one more link. */
    private fun tableText(n: Int) = "See [the notes](https://notes.example/a):\n| Item | Link |\n|---|---|\n" +
        (0 until n).joinToString("\n") { "| Item $it | [row $it](https://x.example/$it) |" }

    private fun show(state: ChatPoller.State) = rule.setContent {
        CompositionLocalProvider(LocalUriHandler provides object : UriHandler { override fun openUri(uri: String) { opened += uri } }) {
            ChatScreen(name = "Dana", state = state, draft = "", onDraft = {}, onSend = { _, _ -> true }, onRetryPending = {},
                onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = {}, currentDraft = { "" }, now = now, clock = { now },
                session = "dana")
        }
    }

    private fun actionsOf(n: SemanticsNodeInteraction) =
        n.fetchSemanticsNode().config.getOrNull(SemanticsActions.CustomActions).orEmpty()

    private val hasLinksAction = SemanticsMatcher("has the ${ChatMarkdown.linksAction} action") { node ->
        node.config.getOrNull(SemanticsActions.CustomActions)?.any { it.label == ChatMarkdown.linksAction } == true
    }

    /** Every node's custom actions, in every window (the chat and any sheet over it). */
    private fun everyActionList() = rule.onAllNodes(SemanticsMatcher("any") { true }, useUnmergedTree = true)
        .fetchSemanticsNodes().map { it.config.getOrNull(SemanticsActions.CustomActions).orEmpty() }

    private fun openSheet() {
        val bubble = rule.onAllNodes(hasLinksAction, useUnmergedTree = true)
        assertEquals("one stop offers the links", 1, bubble.fetchSemanticsNodes().size)
        rule.runOnIdle { actionsOf(bubble[0]).single { it.label == ChatMarkdown.linksAction }.action?.invoke() }
        rule.waitForIdle()
    }

    /** The sheet's list: the scrollable whose rows are links (the chat's own list holds none), whichever are composed. */
    private val sheetList get() = rule.onNode(hasScrollToIndexAction() and hasAnyDescendant(SemanticsMatcher("a link row") { n ->
        n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { it.startsWith("Open link ") } }), useUnmergedTree = true)

    @Test fun aTableOfSixtyLinksIsOneActionThatReachesEveryLink() {
        show(ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
            mapOf("at" to "2026-12-05T10:40:00Z", "from" to "dana", "text" to tableText(60)))), 0)))
        // Guards against the old shape coming back: no element near Android's limit, no link an action of its own.
        val lists = everyActionList()
        assertTrue("an element past the limit: ${lists.maxOf { it.size }}", lists.all { it.size <= ChatMarkdown.maxCustomActions })
        assertTrue("a link left as its own action", lists.flatten().none { it.label.startsWith("Open link") })

        openSheet()
        rule.onNode(isHeading() and hasText(ChatMarkdown.linksTitle), useUnmergedTree = true).assertExists()
        // The first link (the line's), then the table's, in order: 61 in all, each a button that names its site.
        val first = rule.onNode(hasContentDescription("Open link 1, the notes, to notes.example"), useUnmergedTree = true)
        assertEquals(androidx.compose.ui.semantics.Role.Button, first.fetchSemanticsNode().config.getOrNull(SemanticsProperties.Role))
        // Every one in between too, not only the last (a list keyed or counted wrong would skip some).
        for (n in listOf(2, 17, 31, 32, 45, 60)) {
            sheetList.performScrollToNode(hasContentDescription("Open link $n, row ${n - 2}, to x.example"))
            rule.onNode(hasContentDescription("Open link $n, row ${n - 2}, to x.example"), useUnmergedTree = true).assertExists()
        }
        sheetList.performScrollToNode(hasContentDescription("Open link 61, row 59, to x.example"))
        rule.onNode(hasContentDescription("Open link 61, row 59, to x.example"), useUnmergedTree = true).performClick()
        rule.waitForIdle()
        assertEquals(listOf("https://x.example/59"), opened)
        // A tap opens one link and closes the sheet.
        rule.onAllNodes(isHeading() and hasText(ChatMarkdown.linksTitle), useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals(0, it.size) }
    }

    @Test fun doneClosesTheSheetAndOpensNothing() {
        show(ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
            mapOf("at" to "2026-12-05T10:40:00Z", "from" to "dana", "text" to tableText(3)))), 0)))
        openSheet()
        rule.onNode(hasText(ChatEmoji.done), useUnmergedTree = true).performClick()
        rule.waitForIdle()
        assertEquals(0, rule.onAllNodes(isHeading() and hasText(ChatMarkdown.linksTitle), useUnmergedTree = true).fetchSemanticsNodes().size)
        assertEquals(emptyList<String>(), opened)
        // And it opens again, as new.
        openSheet()
        rule.onNode(isHeading() and hasText(ChatMarkdown.linksTitle), useUnmergedTree = true).assertExists()
    }

    @Test fun aTableStillSendingOffersItsLinksTheSameWay() {
        show(ChatPoller.State(thread = Chat.Thread(emptyList(), 0), pending = listOf(
            Chat.Pending("t1", tableText(40), now - 30_000, Chat.PendingState.Sending))))
        val box = rule.onAllNodes(hasLinksAction, useUnmergedTree = true)
        assertEquals(1, box.fetchSemanticsNodes().size)
        // On the row's one stop, the one that says who wrote it.
        val said = box[0].fetchSemanticsNode().config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().joinToString()
        assertTrue(said, said.startsWith("You"))
        assertTrue(everyActionList().flatten().none { it.label.startsWith("Open link") })
        openSheet()
        sheetList.performScrollToNode(hasContentDescription("Open link 41, row 39, to x.example"))
        rule.onNode(hasContentDescription("Open link 41, row 39, to x.example"), useUnmergedTree = true).performClick()
        rule.waitForIdle()
        assertEquals(listOf("https://x.example/39"), opened)
        assertEquals(0, rule.onAllNodes(isHeading() and hasText(ChatMarkdown.linksTitle), useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun aTableSentBeforeAnyConversationLoadedOffersItsLinksToo() {
        // No thread yet (loading, or the Mac not reached): the phone-sent bubbles are drawn outside the conversation.
        show(ChatPoller.State(pending = listOf(Chat.Pending("t1", tableText(3), now - 30_000, Chat.PendingState.Sending))))
        assertEquals(1, rule.onAllNodes(hasLinksAction, useUnmergedTree = true).fetchSemanticsNodes().size)
        openSheet()
        rule.onNode(hasContentDescription("Open link 4, row 2, to x.example"), useUnmergedTree = true).performClick()
        rule.waitForIdle()
        assertEquals(listOf("https://x.example/2"), opened)
    }

    @Test fun aMessageWithNoTableHasNoLinksAction() {
        // A plain message's links stay their own entries on its text (unchanged here): it gets no sheet action.
        show(ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
            mapOf("at" to "2026-12-05T10:40:00Z", "from" to "dana", "text" to "See https://notes.example/a"))), 0)))
        // The control: the message is drawn (its one stop says who and the words), so a missing action means something.
        assertEquals(1, rule.onAllNodes(SemanticsMatcher("the message") { n ->
            n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { it.startsWith("Dana") && "notes.example" in it }
        }, useUnmergedTree = true).fetchSemanticsNodes().size)
        assertEquals(0, rule.onAllNodes(hasLinksAction, useUnmergedTree = true).fetchSemanticsNodes().size)
    }
}
