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
import androidx.compose.runtime.collectAsState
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
import io.kosmos.app.shell.AppTextSize
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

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
 * Every screen here draws at the device's saved Kosmos text size step (AppTextSize, as MainActivity), so a reshoot of any
 * evidence set on a device with another step can differ from its shots.
 * `--es show earlier` (slice B) runs a real ChatPoller against a fake Mac: a conversation of `--ei older` (400) messages
 * before the latest 30 (a real Mac's window is the latest 200; 30 here, so the top is a few swipes away), numbered from
 * the oldest, served 200 to an earlier page after `--el delay` ms (1500). `--ei fail <k>` answers the k-th earlier page
 * with the Mac's refusal; `--ei moved <k>` answers it as a page that is not the range asked for (the conversation
 * moved); given the same k, fail wins. `--el grow <ms>` adds a message from Dana every so often (the window slides).
 * Scrolling to the top loads the page before it, as against a real Mac.
 */
class ChatFixtureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val show = intent.getStringExtra("show") ?: "conversation"
        val tabs = intent.getBooleanExtra("tabs", false)
        val consume = intent.getBooleanExtra("consume", true)
        val board = intent.getBooleanExtra("board", false)
        val bar = intent.getBooleanExtra("bar", true)
        // kosmos#8046 slice D: `--es status working|asked|needs|idle|stopped` gives Dana a list row for the header's status
        // and the working line; `--ez lost true` reads the chat as not answering (three failed reads).
        val status = intent.getStringExtra("status")
        val lost = intent.getBooleanExtra("lost", false)
        val agent = status?.let { st ->
            Agents.Agent(session = "dana", name = "Dana", role = null,
                state = when (st) { "asked", "needs" -> "needs_you"; "stopped" -> "stopped"; else -> st },
                needsYou = st == "needs", reportedByAgent = st == "asked", running = st != "stopped")
        }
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
            // kosmos#8046 slice D: the newest message taller than the screen, ending in a line that names itself, for the
            // follow to the newest message over the working line's room.
            "tall" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows.dropLast(1) + mapOf("at" to "2026-12-05T15:19:00Z",
                "from" to "dana", "text" to (1..60).joinToString("\n") { "Line $it of the long answer." } + "\nThe last line.")), 0))
            // kosmos#8046 slice C2: each kind of line over a reply. 12 older messages are left out, so an original older
            // than the first row here reads "further back".
            "replies" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(listOf(
                mapOf("at" to "2026-12-05T14:00:00Z", "from" to "dana", "text" to "Dana: Here are the two drafts for the December newsletter."),
                mapOf("at" to "2026-12-05T14:01:00Z", "text" to "Thanks, I prefer the short one.", "replyTo" to "2026-12-05T14:00:00Z"),
                mapOf("at" to "2026-12-05T14:02:00Z", "text" to "And keep the photo.", "replyTo" to "2026-12-05T14:00:00Z"),
                mapOf("at" to "2026-12-05T14:05:00Z", "from" to "dana", "text" to "Noted, the short one with the photo.",
                    "replyTo" to "2026-12-05T14:01:00Z"),
                mapOf("at" to "2026-12-05T14:10:00Z", "from" to "dana", "text" to "The printer quote from last week still holds.",
                    "replyTo" to "2026-11-28T09:00:00Z"),
                mapOf("at" to "2026-12-05T14:12:00Z", "text" to "Good.", "replyTo" to "2026-12-05T14:00:00Z"),
                mapOf("at" to "2026-12-05T14:13:00Z", "text" to "Which one was that?", "replyTo" to "2026-12-05T14:03:00Z"),
                mapOf("at" to "2026-12-05T14:20:00Z", "from" to "dana", "text" to "I went through every page of the draft and fixed the dates, the captions under each photo, and the two broken links in the footer."),
                mapOf("at" to "2026-12-05T14:25:00Z", "text" to "Perfect, send it.", "replyTo" to "2026-12-05T14:20:00Z"),
                mapOf("at" to "2026-12-05T14:26:00Z", "from" to "dana", "text" to "Sent to the printer."),
                mapOf("at" to "2026-12-05T14:27:00Z", "text" to "Thank you!", "replyTo" to "2026-12-05T14:20:00Z"),
            )), 12))
            else -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows), 0), pending = listOf(
                Chat.Pending("f1", "Can you also check the invoice dates?", now - 60_000, Chat.PendingState.Failed("Dana is busy")),
            ))
        }
        // Kept across a rotation, as ChatPollers keeps the app's (kosmos#10334); a new launch makes a new one.
        val paging = if (show != "earlier") null
            else (if (savedInstanceState != null) keptPaging else null) ?: earlierPoller(now).also {
                keptPaging = it
                // Its pages run here, as the app's run in ChatPollers.scope: a page in the air goes on across a rotation.
                keptScope?.cancel(); keptScope = kotlinx.coroutines.MainScope()
            }
        setContent {
            // Under the app's own text size, as MainActivity draws: a menu's own window takes the size only through it.
            AppTextSize {
            MaterialTheme {
                val pagingScope = androidx.compose.runtime.rememberCoroutineScope()
                // The app's own opening rule: reopened at the fixture's launch, kept on a rotation (it never reopens a closed chat).
                if (paging != null) rememberChatOpening("earlier", poller = paging)
                if (paging != null) androidx.compose.runtime.LaunchedEffect(paging) { paging.run() }
                val shown = (paging?.state?.collectAsState()?.value ?: state).let { if (lost) it.copy(failures = Chat.failuresBeforeNotAnswering) else it }
                // The back arrow closes the chat and leaves the activity up, as AgentsHost does, so the window's keyboard
                // mode can be read after the chat has gone.
                var open by remember { mutableStateOf(!intent.getBooleanExtra("closed", false)) }
                var draft by remember { mutableStateOf(if (show == "conversation") "Thanks, that looks right" else "") }
                val screen: @Composable () -> Unit = {
                    ChatScreen(
                        name = "Dana", state = shown, draft = draft, onDraft = { draft = it },
                        onSend = { true }, onRetryPending = {}, onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = { open = false }, currentDraft = { draft },
                        now = now, clock = { now }, waiting = show == "asking", approval = show == "asking", agent = agent,
                        onEarlier = { paging?.let { (keptScope ?: pagingScope).launch { it.loadEarlier(settled = true, topVisible = true) } } },
                        onRetryEarlier = { paging?.retryEarlier() },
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

    private companion object {
        /** The `--es show earlier` poller, for a rotation (a recreated activity) to find again. */
        var keptPaging: ChatPoller? = null
        /** Where its earlier pages run: outlives the activity, as ChatPollers.scope does the app's. */
        var keptScope: kotlinx.coroutines.CoroutineScope? = null
    }

    /** `--es show earlier`: a real poller over a fake Mac whose conversation is numbered from the oldest message. */
    private fun earlierPoller(now: Long): ChatPoller {
        val first = intent.getIntExtra("older", 400) + 30
        val delayMs = intent.getLongExtra("delay", 1500)
        val growMs = intent.getLongExtra("grow", 0)
        val started = System.currentTimeMillis()
        fun total() = first + if (growMs > 0) ((System.currentTimeMillis() - started) / growMs).toInt() else 0
        val failAt = intent.getIntExtra("fail", 0)
        val movedAt = intent.getIntExtra("moved", 0)
        val minute = 60_000L
        // One message every 23 minutes up to the fixture's now, every third from the person; a grown one is Dana's.
        fun row(i: Int): Map<String, Any> {
            val at = java.time.Instant.ofEpochMilli(now - (first - 1 - i) * 23 * minute).toString()
            return if (i % 3 == 1 && i < first) mapOf("at" to at, "text" to "Message ${i + 1}, from me")
            else mapOf("at" to at, "from" to "dana", "text" to "Message ${i + 1}")
        }
        fun rows(from: Int, until: Int) = (from until until).map(::row)
        var pages = 0
        val net: suspend (io.kosmos.app.board.BoardRequest) -> io.kosmos.app.board.BoardReply = { r ->
            val json = "application/json"
            val before = Regex("thread/older\\?before=(\\d+)").find(r.url)?.groupValues?.get(1)?.toInt()
            // One line per earlier page asked, so a run can count them against its swipes (logcat tag KosmosFixture).
            if (before != null) android.util.Log.i("KosmosFixture", "older before=$before")
            when {
                before != null -> {
                    kotlinx.coroutines.delay(delayMs)
                    pages++
                    val start = maxOf(0, before - Chat.olderPage)
                    when (pages) {
                        failAt -> io.kosmos.app.board.BoardReply(503, mapOf("error" to "we could not read all of the earlier messages just now. Try again in a moment."), contentType = json)
                        movedAt -> io.kosmos.app.board.BoardReply(200, mapOf("messages" to rows(start, before - 1), "olderCount" to start), contentType = json)   // not ending at before, so read as moved (dmOlder's own clamped answer after a shrink does not end there either)
                        else -> io.kosmos.app.board.BoardReply(200, mapOf("messages" to rows(start, before), "olderCount" to start), contentType = json)
                    }
                }
                r.url.endsWith("/thread") || r.url.contains("/thread?") ->
                    total().let { t -> io.kosmos.app.board.BoardReply(200, mapOf("messages" to rows(t - 30, t), "olderCount" to t - 30), contentType = json, etag = "w$t") }
                else -> io.kosmos.app.board.BoardReply(200, mapOf<String, Any>(), contentType = json)
            }
        }
        return ChatPoller("https://fixture.invalid/", "dana", net, { "fixture" })
    }
}
