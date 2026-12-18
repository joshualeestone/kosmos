package io.kosmos.app.chat

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#11466 (Josh, 12-18): a message Kosmos is holding to send by itself is drawn as any sent message, with nothing
 * under it: no "Waiting to send" and no reason. A state that needs the person keeps its note ("Not confirmed" here is the
 * control that the line under the bubble is drawn at all), and one never delivered comes back failed and says so.
 */
@RunWith(RobolectricTestRunner::class)
class ChatHeldQuietTest {

    @get:Rule val rule = createComposeRule()

    private val now = 1_765_000_000_000L

    private val heldWhy = "held: its input box holds text not yet sent; Kosmos sends it once the box is clear"

    /** The person's own row (no `from`) with this delivery. */
    private fun show(delivery: Map<String, Any>) = rule.setContent {
        ChatScreen(name = "Dana", state = ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
            mapOf("at" to "2026-12-05T10:31:00Z", "text" to "Can you look at the deck?", "delivery" to delivery))), 0)),
            draft = "", onDraft = {}, onSend = { _, _ -> true }, onRetryPending = {}, onRetryRow = {}, onDelete = {},
            onOpenBoard = {}, onBack = {}, currentDraft = { "" }, now = now, clock = { now }, session = "dana")
    }

    /** Drawn text or a description holding [s], anywhere on the screen. */
    private fun anywhere(s: String) = rule.onAllNodes(SemanticsMatcher("has $s") { n ->
        n.config.getOrNull(SemanticsProperties.Text).orEmpty().any { s in it.text } ||
            n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().any { s in it } },
        useUnmergedTree = true).fetchSemanticsNodes().size

    @Test fun aHeldMessageShowsNothingUnderIt() {
        show(mapOf("state" to "held", "held" to true, "heldBy" to "limit", "heldFor" to "input", "because" to heldWhy))
        assertTrue(anywhere("Can you look at the deck?") >= 1)
        assertEquals(0, anywhere("Waiting to send"))
        assertEquals(0, anywhere("input box"))
        assertEquals(0, anywhere("held:"))
    }

    @Test fun aNotConfirmedMessageKeepsItsNote() {
        show(mapOf("state" to "unconfirmed", "because" to "it may not have reached it"))
        assertTrue(anywhere("Not confirmed: it may not have reached it") >= 1)
    }

    @Test fun aHeldMessageNeverDeliveredSaysItFailed() {
        show(mapOf("state" to "could_not", "because" to "Kosmos kept it for a day and could not type it"))
        assertTrue(anywhere("could not type it") >= 1)
    }
}
