package io.kosmos.app.chat

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import io.kosmos.app.board.Agents
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller

/**
 * Debug builds only: ChatScreen over fixed rows, so the screen can be photographed on an emulator without a Mac
 * (kosmos#8046 slice 3). `am start -n io.kosmos.app/.chat.ChatFixtureActivity --es show <conversation|empty|loading|failed>`.
 * Sends here go nowhere: the box clears and nothing is shown.
 */
class ChatFixtureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val show = intent.getStringExtra("show") ?: "conversation"
        val now = Agents.isoDate("2026-12-05T15:20:00Z")!!
        val state = when (show) {
            "empty" -> ChatPoller.State(thread = Chat.Thread(emptyList(), 0))
            "loading" -> ChatPoller.State()
            "failed" -> ChatPoller.State(failures = Chat.failuresBeforeNotAnswering)
            else -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows), 0), pending = listOf(
                Chat.Pending("f1", "Can you also check the invoice dates?", now - 60_000, Chat.PendingState.Failed("Dana is busy")),
            ))
        }
        setContent {
            MaterialTheme {
                var draft by remember { mutableStateOf(if (show == "conversation") "Thanks, that looks right" else "") }
                ChatScreen(
                    name = "Dana", state = state, draft = draft, onDraft = { draft = it },
                    onSend = { true }, onRetryPending = {}, onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = { finish() }, currentDraft = { draft },
                    now = now,
                )
            }
        }
    }

    private val rows = listOf(
        mapOf("at" to "2026-12-04T17:02:00Z", "text" to "Please draft the December newsletter."),
        mapOf("at" to "2026-12-04T17:03:00Z", "text" to "On it. I will send a first draft tomorrow morning.", "from" to "dana"),
        mapOf("at" to "2026-12-05T09:10:00Z", "text" to "Dana started", "kind" to "kosmos"),
        mapOf("at" to "2026-12-05T09:14:00Z", "text" to "**Draft ready.** It is in Files as `newsletter-dec.docx`.", "from" to "dana"),
        mapOf("at" to "2026-12-05T09:14:30Z", "text" to "The sources are at https://example.com/notes.", "from" to "dana"),
        mapOf("at" to "2026-12-05T10:02:00Z", "text" to "Great. Cut the intro to two lines."),
        mapOf("at" to "2026-12-05T10:02:20Z", "text" to "And move the event list to the top."),
        mapOf("at" to "2026-12-05T10:30:00Z", "text" to "Send it to the printer too.",
            "delivery" to mapOf("state" to "could_not", "retryable" to true, "because" to "dana was restarting")),
    )
}
