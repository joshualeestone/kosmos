package io.kosmos.app.chat

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.kosmos.app.BoardTabBar
import io.kosmos.app.shell.AppTabs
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
 * Sends here go nowhere: the box clears and nothing is shown. `--ez tabs true` draws it as MainActivity does, inside the
 * Scaffold above the tab bar, with the content padding consumed; `--ez consume false` leaves it unconsumed, the layout
 * before that fix, as a control.
 */
class ChatFixtureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val show = intent.getStringExtra("show") ?: "conversation"
        val tabs = intent.getBooleanExtra("tabs", false)
        val consume = intent.getBooleanExtra("consume", true)
        // For the device check: the window's keyboard mode once the chat is drawn (ChatScreen sets it to resize).
        window.decorView.postDelayed({ android.util.Log.i("KosmosFixture", "softInputMode=" + window.attributes.softInputMode) }, 3000)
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
                val screen: @Composable () -> Unit = {
                    ChatScreen(
                        name = "Dana", state = state, draft = draft, onDraft = { draft = it },
                        onSend = { true }, onRetryPending = {}, onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = { finish() }, currentDraft = { draft },
                        now = now,
                    )
                }
                if (!tabs) screen() else Scaffold(bottomBar = { BoardTabBar(selected = AppTabs.Tab.AGENTS, tasksTab = false) {} }) { ip ->
                    val inner = Modifier.fillMaxSize().padding(ip)
                    Box(if (consume) inner.consumeWindowInsets(ip) else inner) { screen() }
                }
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
