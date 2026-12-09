package io.kosmos.app.chat

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatFiles
import io.kosmos.app.board.ChatMarkdown
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * fileslabel-8046: where TalkBack is given a message-with-files' label, read from the chat's own semantics tree. With
 * words drawn, the label (who, when, the words, how many files) is on the words bubble and no card says who; with only
 * files, it leads the first card's description and no other node says who. The lines under the cards (the time, and
 * the not-sent words and why) are drawn but give TalkBack nothing, since the label says them. Written once a Compose
 * test harness reached the shell (tablelinks-8046), as the plan's deferral said.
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

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    @After fun end() = scope.cancel()

    /** A files row draws its cards only with an opener; this one never opens anything (no test taps a card). */
    private val opener by lazy {
        ChatFileOpener(ApplicationProvider.getApplicationContext(), "https://fixture.invalid", cookie = { null },
            scope = scope, stillCurrent = { true })
    }

    /** One row with the three files: Dana's, or ([row] given) a row with those fields (no `from`: the person's own). */
    private fun show(text: String, row: Map<String, Any> = mapOf("from" to "dana")) = rule.setContent {
        ChatScreen(name = "Dana", state = ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
            row + mapOf("at" to "2026-12-05T10:31:00Z", "text" to text, "attachments" to attachments))), 0)),
            draft = "", onDraft = {}, onSend = { _, _ -> true }, onRetryPending = {}, onRetryRow = {}, onDelete = {},
            onOpenBoard = {}, onBack = {}, currentDraft = { "" }, now = now, clock = { now }, session = "dana", files = opener)
    }

    private fun said(test: (String) -> Boolean) = rule.onAllNodes(SemanticsMatcher("a description") { n ->
        n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any(test) }, useUnmergedTree = true).fetchSemanticsNodes()
        .map { n -> n.config[SemanticsProperties.ContentDescription].let { d ->
            // One description per element: a second one (a label set twice on one node) would be read after the first.
            assertEquals(d.toString(), 1, d.size); d.single() } }

    /** The time as the label says it ("<who>, <time>: ..."). */
    private fun timeIn(label: String) = label.substringAfter(", ").substringBefore(": ")

    private fun drawnAsText(s: String) = rule.onAllNodes(SemanticsMatcher("text $s") { n ->
        n.config.getOrNull(SemanticsProperties.Text).orEmpty().any { it.text == s } }, useUnmergedTree = true).fetchSemanticsNodes().size

    /** The line tagged [tag] is drawn (the positive control) and TalkBack is given neither text nor a description for it. */
    private fun drawnButSilent(tag: String) {
        val n = rule.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes()
        assertEquals(tag, 1, n.size)
        assertTrue(tag, n[0].config.getOrNull(SemanticsProperties.Text).isNullOrEmpty())
        assertTrue(tag, n[0].config.getOrNull(SemanticsProperties.ContentDescription).isNullOrEmpty())
    }

    @Test fun withWordsTheLabelIsOnTheWordsAndNoCardSaysWho() {
        show("Here are the files.")
        val labels = said { it.startsWith("Dana") }
        assertEquals(labels.toString(), 1, labels.size)
        assertTrue(labels[0], labels[0].endsWith(": Here are the files. 3 files"))
        // The control for "no card says who": the cards are drawn, each by its own name first.
        val cards = said { "Newsletter December.pdf" in it || "preview.html" in it || "installer.apk" in it }
        assertEquals(cards.toString(), 3, cards.size)
        assertTrue(cards.toString(), cards.all { !it.startsWith("Dana") })
        // The time is said in the label, so its line under the cards is drawn but no stop of its own.
        val t = timeIn(labels[0])
        assertTrue(t, t.isNotEmpty() && t != labels[0])
        assertEquals(0, drawnAsText(t))
        drawnButSilent(ChatFiles.timeLineTag)
    }

    @Test fun withOnlyFilesTheFirstCardLeadsWithTheLabel() {
        // The Mac writes a message of only files as their names: no words are drawn.
        show("Newsletter December.pdf, preview.html, installer.apk")
        val labels = said { it.startsWith("Dana") }
        assertEquals(labels.toString(), 1, labels.size)
        val first = ChatFiles.parse(mapOf("attachments" to attachments)).first()
        assertEquals(Chat.fileCardSpoken("Dana, ${timeIn(labels[0])}: 3 files", first.name, ChatFiles.attachmentMeta(first)), labels[0])
        // The card that leads keeps every card's actions, the reactions and Reply (an unsent row of the person's own
        // offers neither, on the menu or on its cards).
        val leadCard = rule.onAllNodes(SemanticsMatcher("the lead card") { n ->
            n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { it.startsWith("Dana") } },
            useUnmergedTree = true).fetchSemanticsNodes().single()
        val cardActions = leadCard.config.getOrNull(SemanticsActions.CustomActions).orEmpty().map { it.label }
        assertTrue(cardActions.toString(), Chat.replyAction in cardActions && cardActions.size > 1)
        // The other cards say only their own.
        assertEquals(1, said { it.startsWith("preview.html") }.size)
        assertEquals(1, said { it.startsWith("installer.apk") }.size)
        assertEquals(0, drawnAsText(timeIn(labels[0])))
        drawnButSilent(ChatFiles.timeLineTag)
    }

    @Test fun aRowThatDidNotSendSaysItAndWhyOnceInTheLabel() {
        // The person's own row the Mac could not place: the line under the cards draws it, the label says it, once.
        show("Here are the files.", mapOf("delivery" to mapOf("state" to "could_not", "because" to "The agent is offline")))
        val labels = said { it.startsWith(Chat.selfName) }
        assertEquals(labels.toString(), 1, labels.size)
        assertTrue(labels[0], labels[0].endsWith(": Here are the files. 3 files, " +
            Chat.failedWords.lowercase(java.util.Locale.ROOT) + ". The agent is offline"))
        assertEquals(1, said { "The agent is offline" in it }.size)
        drawnButSilent(ChatFiles.notSentLineTag)
    }

    @Test fun aFilesOnlyRowThatDidNotSendSaysItOnTheFirstCard() {
        // No words drawn: the first card is the only place the not-sent words and why are heard.
        show("Newsletter December.pdf, preview.html, installer.apk",
            mapOf("delivery" to mapOf("state" to "could_not", "because" to "The agent is offline")))
        val lead = rule.onAllNodes(SemanticsMatcher("the lead card") { n ->
            n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { it.startsWith(Chat.selfName) } },
            useUnmergedTree = true).fetchSemanticsNodes()
        assertEquals(1, lead.size)
        val said = lead[0].config[SemanticsProperties.ContentDescription].single()
        assertTrue(said, said.contains(": 3 files, " + Chat.failedWords.lowercase(java.util.Locale.ROOT) +
            ". The agent is offline. Newsletter December.pdf, "))
        assertEquals(1, said { "The agent is offline" in it }.size)
        drawnButSilent(ChatFiles.notSentLineTag)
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
