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
 * `--es show permission` ends them with a live permission card instead (slice A2; `--es kind delete` for a delete, and
 * the same `--es choice` states, `answered` being Allowed.), `--es show denyonly` with the deny-only card, and
 * `--es show asking` with a permission that has no buttons while the agent waits on it ("Answer it on your computer").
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
        val kind = intent.getStringExtra("kind") ?: "edit"
        val perm = mapOf("kind" to kind, "target" to if (kind == "delete") "rm -rf build/old-drafts" else "newsletter-dec.docx",
            "says" to if (kind == "delete") "Bash command" else "Edit file", "allow" to 1, "deny" to 3, "request" to "0123456789abcdef".repeat(4),
            "reason" to "To apply your edits to the draft.",
            "detail" to (1..20).joinToString("\n") { "@@ -$it,1 +$it,1 @@ line $it of the change" })
        val permRow = mapOf("at" to "2026-12-05T15:19:00Z", "text" to "Do you want to make this edit?", "kind" to "question", "permission" to perm)
        val permChoices = Chat.parseChoices(mapOf(
            "asking" to true, "asked" to "Do you want to make this edit?", "messages" to listOf(permRow),
            "question" to mapOf("text" to "Do you want to make this edit?"),
            "options" to listOf(mapOf("n" to 1, "label" to "Yes"), mapOf("n" to 2, "label" to "Yes, and don't ask again this session", "lasting" to true),
                mapOf("n" to 3, "label" to "No")),
        ))!!
        fun choiceState(base: ChatPoller.State, c: Chat.Choices, armedN: Int, answeredN: Int) = when (intent.getStringExtra("choice")) {
            "armed" -> base.copy(armed = Chat.Armed(c.key, armedN, now))
            "pressing" -> base.copy(pressing = true)
            "answered" -> base.copy(answered = Chat.Answered(c.key, now, sure = true, n = answeredN))
            "unsure" -> base.copy(answered = Chat.Answered(c.key, now, sure = false, n = answeredN), unsureKey = c.key,
                pressLine = Chat.choiceUnsure, pressLineKey = c.key)
            "typing" -> base.copy(pending = listOf(Chat.Pending("s1", "Actually, wait", now, Chat.PendingState.Sending)))
            else -> base
        }
        val state = when (show) {
            "permission" -> choiceState(ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows.dropLast(1) + permRow), 0, permChoices)),
                permChoices, armedN = 2, answeredN = 1)
            "denyonly" -> {
                val t = Chat.Thread(Chat.parseRows(rows.dropLast(1) + mapOf("at" to "2026-12-05T15:19:00Z", "text" to "Do you want to run this?",
                    "kind" to "question", "denyOnly" to mapOf("n" to 3, "label" to "No", "asked" to "Do you want to run this?"))), 0)
                choiceState(ChatPoller.State(thread = t), Chat.liveChoices(t)!!, armedN = 3, answeredN = 3)
            }
            // A permission row with no buttons: what a read that failed leaves (withoutChoices), or a prompt whose
            // options the Mac could not read; a plain question row reads the same way while the agent awaits approval.
            "asking" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows.dropLast(1) + permRow), 0))
            "question" -> choiceState(ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows.dropLast(1) + mapOf("at" to "2026-12-05T15:19:00Z",
                "text" to "Two drafts are ready.\nWhich version should go to the printer?", "kind" to "question")), 0, choices)),
                choices, armedN = 3, answeredN = 1)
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
                        now = now, clock = { now }, waiting = show == "asking", approval = show == "asking",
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
