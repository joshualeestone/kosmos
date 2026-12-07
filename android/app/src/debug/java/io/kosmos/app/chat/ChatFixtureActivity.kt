package io.kosmos.app.chat

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import io.kosmos.app.BoardTabBar
import io.kosmos.app.board.Agents
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.shell.AppTabs

/**
 * Debug builds only: ChatScreen over fixed rows, so the screen can be photographed on an emulator without a Mac
 * (kosmos#8046 slice 3). `am start -n io.kosmos.app/.chat.ChatFixtureActivity --es show <conversation|empty|loading|failed>`.
 * Sends here go nowhere: the box clears and nothing is shown. `--ez tabs true` draws it as MainActivity does, inside the
 * Scaffold above the tab bar, with the content padding consumed; `--ez consume false` leaves it unconsumed, the layout
 * before that fix, as a control. `--ez closed true` starts with the chat closed (the back arrow closes it and leaves
 * the activity up, as AgentsHost does); `--ez board true` adds a scroll container that shows when the chat closes, as
 * the board WebView does, for reading the window's keyboard mode after the chat. `--ez bar false` leaves the tab bar out,
 * as the app draws the chat (Agents.tabBarShown). `--ez resize true` gives the window adjustResize before the chat opens,
 * as MainActivity's manifest entry declares it, so the hold's restore can be read with a declared original.
 * `--es show question` ends the rows with a live question and its buttons (slice A1), one of them lasting; `--es choice
 * <armed|pressing|answered|unsure|typing>` draws the buttons in that state, read against a fixed clock.
 */
class ChatFixtureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val show = intent.getStringExtra("show") ?: "conversation"
        val tabs = intent.getBooleanExtra("tabs", false)
        val consume = intent.getBooleanExtra("consume", true)
        val board = intent.getBooleanExtra("board", false)
        val bar = intent.getBooleanExtra("bar", true)
        @Suppress("DEPRECATION")
        if (intent.getBooleanExtra("resize", false)) window.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        val now = Agents.isoDate("2026-12-05T15:20:00Z")!!
        val choices = Chat.parseChoices(mapOf(
            "asking" to true, "asked" to "Which version should go to the printer?",
            "question" to mapOf("text" to "Two drafts are ready.\nWhich version should go to the printer?"),
            "options" to listOf(mapOf("n" to 1, "label" to "The short one"), mapOf("n" to 2, "label" to "The long one"),
                mapOf("n" to 3, "label" to "Always the short one from now on", "lasting" to true)),
        ))!!
        val state = when (show) {
            "question" -> {
                val thread = Chat.Thread(Chat.parseRows(rows.dropLast(1) + mapOf("at" to "2026-12-05T15:19:00Z",
                    "text" to "Two drafts are ready.\nWhich version should go to the printer?", "kind" to "question")), 0, choices)
                val base = ChatPoller.State(thread = thread)
                when (intent.getStringExtra("choice")) {
                    "armed" -> base.copy(armed = Chat.Armed(choices.key, 3, now))
                    "pressing" -> base.copy(pressing = true)
                    "answered" -> base.copy(answered = Chat.Answered(choices.key, now, sure = true, n = 1))
                    "unsure" -> base.copy(answered = Chat.Answered(choices.key, now, sure = false, n = 1), unsureKey = choices.key,
                        pressLine = Chat.choiceUnsure, pressLineKey = choices.key)
                    "typing" -> base.copy(pending = listOf(Chat.Pending("s1", "Actually, wait", now, Chat.PendingState.Sending)))
                    else -> base
                }
            }
            "empty" -> ChatPoller.State(thread = Chat.Thread(emptyList(), 0))
            "loading" -> ChatPoller.State()
            "failed" -> ChatPoller.State(failures = Chat.failuresBeforeNotAnswering)
            else -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows), 0), pending = listOf(
                Chat.Pending("f1", "Can you also check the invoice dates?", now - 60_000, Chat.PendingState.Failed("Dana is busy")),
            ))
        }
        setContent {
            MaterialTheme {
                // The back arrow closes the chat and leaves the activity up, as AgentsHost does, so the window's keyboard
                // mode can be read after the chat has gone.
                var open by remember { mutableStateOf(!intent.getBooleanExtra("closed", false)) }
                var draft by remember { mutableStateOf(if (show == "conversation") "Thanks, that looks right" else "") }
                val screen: @Composable () -> Unit = {
                    ChatScreen(
                        name = "Dana", state = state, draft = draft, onDraft = { draft = it },
                        onSend = { true }, onRetryPending = {}, onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = { open = false }, currentDraft = { draft },
                        now = now, clock = { now },
                    )
                }
                // A scroll container that shows when the chat closes, as the board WebView does between the list and a
                // board page (`--ez board true`): Android resolves an unspecified keyboard mode again on that change.
                if (board) androidx.compose.ui.viewinterop.AndroidView(
                    factory = { android.widget.ScrollView(it).apply { isScrollContainer = true; addView(android.widget.TextView(it).apply { text = "Board" }) } },
                    update = { it.visibility = if (open) android.view.View.INVISIBLE else android.view.View.VISIBLE },
                    modifier = Modifier.fillMaxSize(),
                )
                if (!open) Text("Chat closed") else if (!tabs) screen() else Scaffold(bottomBar = { if (bar) BoardTabBar(selected = AppTabs.Tab.AGENTS, tasksTab = false) {} }) { ip ->
                    // As MainActivity's BoardHost lays out its content: a padded Column, the screen in a weighted Box.
                    val inner = Modifier.fillMaxSize().padding(ip)
                    Column(if (consume) inner.consumeWindowInsets(ip) else inner) {
                        Box(Modifier.fillMaxWidth().weight(1f)) { screen() }
                    }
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
