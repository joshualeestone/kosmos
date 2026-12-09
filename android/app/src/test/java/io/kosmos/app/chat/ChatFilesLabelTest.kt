package io.kosmos.app.chat

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatMarkdown
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * fileslabel-8046: where TalkBack is given a message-with-files' label, read from the chat's own semantics tree. With
 * words drawn, the label (who, when, the words, how many files) is on the words bubble and no card says who; with only
 * files, it leads the first card's description and no other node says who. The time line under the cards is never its
 * own stop. Written once a Compose test harness reached the shell (tablelinks-8046), as the plan's deferral said.
 */
@RunWith(RobolectricTestRunner::class)
class ChatFilesLabelTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L

    private val attachments = listOf(
        mapOf("name" to "Newsletter December.pdf", "type" to "application/pdf", "size" to 2_400_000, "kind" to "pdf",
            "url" to "/api/attachment/0123456789abcdef01234567"),
        mapOf("name" to "preview.html", "type" to "text/html", "size" to 12_000, "kind" to "other",
            "url" to "/api/attachment/89abcdef0123456789abcdef"),
        mapOf("name" to "installer.apk", "type" to "application/vnd.android.package-archive", "size" to 5_000_000,
            "kind" to "other", "url" to "/api/attachment/fedcba9876543210fedcba98"),
    )

    /** A files row draws its cards only with an opener; this one never opens anything (no test taps a card). */
    private val opener by lazy {
        ChatFileOpener(ApplicationProvider.getApplicationContext(), "https://fixture.invalid", cookie = { null },
            scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate), stillCurrent = { true })
    }

    private fun show(text: String) = rule.setContent {
        ChatScreen(name = "Dana", state = ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
            mapOf("at" to "2026-12-05T10:31:00Z", "from" to "dana", "text" to text, "attachments" to attachments))), 0)),
            draft = "", onDraft = {}, onSend = { _, _ -> true }, onRetryPending = {}, onRetryRow = {}, onDelete = {},
            onOpenBoard = {}, onBack = {}, currentDraft = { "" }, now = now, clock = { now }, session = "dana", files = opener)
    }

    private fun said(test: (String) -> Boolean) = rule.onAllNodes(SemanticsMatcher("a description") { n ->
        n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any(test) }, useUnmergedTree = true).fetchSemanticsNodes()
        .map { n -> n.config[SemanticsProperties.ContentDescription].let { d ->
            // One description per element: a second one (a label set twice on one node) would be read after the first.
            assertEquals(d.toString(), 1, d.size); d.single() } }

    /** The time as the label says it ("Dana, <time>: ..."), to look for it drawn as a stop of its own. */
    private fun timeIn(label: String) = label.removePrefix("Dana, ").substringBefore(": ")

    private fun drawnAsText(s: String) = rule.onAllNodes(SemanticsMatcher("text $s") { n ->
        n.config.getOrNull(SemanticsProperties.Text).orEmpty().any { it.text == s } }, useUnmergedTree = true).fetchSemanticsNodes().size

    @Test fun withWordsTheLabelIsOnTheWordsAndNoCardSaysWho() {
        show("Here are the files.")
        val labels = said { it.startsWith("Dana") }
        assertEquals(labels.toString(), 1, labels.size)
        assertTrue(labels[0], labels[0].endsWith(": Here are the files. 3 files"))
        // The control for "no card says who": the cards are drawn, each by its own name first.
        val cards = said { "Newsletter December.pdf" in it || "preview.html" in it || "installer.apk" in it }
        assertEquals(cards.toString(), 3, cards.size)
        assertTrue(cards.toString(), cards.all { !it.startsWith("Dana") })
        // The time is said in the label, so its line under the cards is no stop of its own.
        val t = timeIn(labels[0])
        assertTrue(t, t.isNotEmpty() && t != labels[0])
        assertEquals(0, drawnAsText(t))
    }

    @Test fun withOnlyFilesTheFirstCardLeadsWithTheLabel() {
        // The Mac writes a message of only files as their names: no words are drawn.
        show("Newsletter December.pdf, preview.html, installer.apk")
        val labels = said { it.startsWith("Dana") }
        assertEquals(labels.toString(), 1, labels.size)
        assertTrue(labels[0], labels[0].endsWith(": 3 files. Newsletter December.pdf, PDF · 2.4 MB") ||
            Regex(": 3 files\\. Newsletter December\\.pdf, .+").containsMatchIn(labels[0]))
        // The other cards say only their own.
        assertTrue(said { it.startsWith("preview.html") }.size == 1 && said { it.startsWith("installer.apk") }.size == 1)
        assertEquals(0, drawnAsText(timeIn(labels[0])))
    }

    @Test fun aTableAboveTheCardsIsReadByRowsAndKeepsItsLinksAction() {
        show("| Item | Link |\n|---|---|\n| Notes | [the notes](https://x.example/0) |")
        val labels = said { it.startsWith("Dana") }
        assertEquals(labels.toString(), 1, labels.size)
        assertTrue(labels[0], labels[0].endsWith(": Table: Item, Link. Item: Notes, Link: the notes, 3 files"))
        // The element that says the label also offers the table's links (tablelinks-8046) beside the menu's actions.
        val node = rule.onAllNodes(SemanticsMatcher("the label") { n ->
            n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { it.startsWith("Dana") } }, useUnmergedTree = true)
            .fetchSemanticsNodes().single()
        val actions = node.config.getOrNull(SemanticsActions.CustomActions).orEmpty().map { it.label }
        assertTrue(actions.toString(), ChatMarkdown.linksAction in actions)
        assertTrue(actions.toString(), Chat.copyTextAction in actions)
    }
}
