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
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import io.kosmos.app.shell.KosmosTheme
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
 * `--es show files` (kosmos#8046 E1, for the device check of the hand-over) ends the rows with Dana's message carrying a
 * PDF, a web page and an app package. A tap on the PDF goes through the real opener, store, FileProvider and viewer
 * intent; only the fetch is stood in for (a small PDF drawn here, after `--el delay` ms, 800), since a test account has
 * no Mac to send one. The web page and the app package keep "Open it on your computer's board".
 */
class ChatFixtureActivity : ComponentActivity() {
    // As MainActivity (kosmos#11678): a light/dark switch is handled in place, so the bars are set again here.
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        io.kosmos.app.NightBars.follow(this, newConfig)
    }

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
            "detail" to (1..intent.getIntExtra("detaillines", 20)).joinToString("\n") { "@@ -$it,1 +$it,1 @@ line $it of the change" })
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
        // kosmos#8046 slice C2: each kind of line over a reply ("replies", and "replying" with sends of its own). 12 older
        // messages are left out, so an original older than the first row here reads "further back".
        val replyRows = listOf(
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
        )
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
            "files" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + filesRow), 0))
            // E1's follow-up (filemenu-8046): Dana's message of only files, its text the file names as the Mac writes it,
            // so no words are drawn and its long-press menu has the reactions and Reply but no Copy text.
            "filesonly" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + (filesRow +
                ("text" to "Newsletter December.pdf, preview.html, installer.apk"))), 0))
            // kosmos#8046 slice C2 part 3: Dana's message with files, with the person's rocket on it: its pill under the cards.
            "reactfiles" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + (filesRow + ("reactions" to listOf(
                mapOf("emoji" to "\uD83D\uDE80", "count" to 1, "mine" to true))))), 0))
            // Dana's message with files answering the person's first message: the replying-to line above its words and cards.
            "replyfiles" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + (filesRow + ("replyTo" to "2026-12-04T17:02:00Z"))), 0))
            // The same message answering the one right above it: the line left out on screen, still spoken.
            "replyfilesunder" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + (filesRow + ("replyTo" to "2026-12-05T10:30:00Z"))), 0))
            // kosmos#8046 slice H: Markdown tables (a narrow one, and one too wide for the bubble) and italics.
            "tables" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + tableRows), 0))
            // A table message still sending: its row's clickable Box is its one TalkBack stop (review round 5).
            "tablesending" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows), 0), pending = listOf(
                Chat.Pending("t1", "The rooms:\n| Day | Room |\n|---|---|\n| Mon | 4 |\n| Tue | 6 |", now - 30_000, Chat.PendingState.Sending)))
            // Maximum-size tables (a whole message's 10,000 characters each), several in one thread, to time drawing and
            // scrolling them (the iPhone measured 470 ms to speak and 260 ms to draw one before keeping its readings).
            // The long unclosed line comes before the tables, so the screen opens on a table.
            // tablelinks-8046: the same, with the last table's links sheet open over it (as TalkBack's "Links in this
            // message" opens it), for its shot and its layout dump.
            "linkssheet", "bigtable" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + mapOf("at" to "2026-12-05T10:39:00Z",
                "from" to "dana", "text" to "* " + "an unclosed star, ".repeat(550)) + bigTableRows), 0))
            // kosmos#12088: one table of --ei rows rows (default 83), each row's last cell --ei words words long, with a
            // link in each row unless --ez links false, after a short plain message, to find the size at which touch
            // stops giving a table TalkBack's focus.
            "sizedtable" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + sizedTableRow(
                intent.getIntExtra("rows", 83), intent.getIntExtra("words", 8), intent.getBooleanExtra("links", true))), 0))
            // kosmos#12088: a plain message of --ei lines lines, to tell a table's height from its being a table.
            "tallplain" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + mapOf("at" to "2026-12-05T10:40:00Z",
                "from" to "dana", "text" to (1..intent.getIntExtra("lines", 60)).joinToString("\n") { "Line $it of the long answer." })), 0))
            "empty" -> ChatPoller.State(thread = Chat.Thread(emptyList(), 0))
            "loading" -> ChatPoller.State()
            // kosmos#12087: one unsent message taller than its box, before any conversation was read.
            "unsentlong" -> ChatPoller.State(failures = Chat.failuresBeforeNotAnswering, pending = listOf(Chat.Pending("u1",
                (1..60).joinToString("\n") { "Line $it of the unsent message." }, now - 60_000, Chat.PendingState.Failed("Dana is busy"))))
            "failed" -> ChatPoller.State(failures = Chat.failuresBeforeNotAnswering)
            // kosmos#8046 slice D: the newest message taller than the screen, ending in a line that names itself, for the
            // follow to the newest message over the working line's room.
            "tall" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows.dropLast(1) + mapOf("at" to "2026-12-05T15:19:00Z",
                "from" to "dana", "text" to (1..60).joinToString("\n") { "Line $it of the long answer." } + "\nThe last line.")), 0))
            // kosmos#12091: words taller than the screen with file cards under them: several TalkBack stops in one tall row.
            "tallfiles" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows + (filesRow +
                ("text" to (1..60).joinToString("\n") { "Line $it of the long answer." }))), 0))
            "replies" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(replyRows), 12))
            // kosmos#8046 slice C2 part 2: the same thread with two phone-sent replies: one to "Sent to the printer." (its
            // line drawn over the bubble), one the Mac refused because its original is gone (Send as a new message, the
            // board's "Press x" left out). Long press one of Dana's messages for Reply and the strip.
            "replying" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(replyRows), 12), pending = listOf(
                Chat.Pending("r1", "Yes, the printer has it.", now - 120_000, Chat.PendingState.Taken, replyTo = "2026-12-05T14:26:00Z"),
                Chat.Pending("r2", "About that old quote", now - 60_000,
                    Chat.PendingState.Failed("That message is no longer in this conversation. Press \u00D7 to send this as a new message."),
                    replyTo = "2026-11-20T09:00:00Z"),
            ))
            // kosmos#8046 slice C2 part 3: pills on Dana's messages (the person's own thumbs up marked, a count of two) and
            // on one of the person's (plain words: it takes no reactions); long press Dana's for the quick reactions. A
            // layout case, not the Mac's output: a direct conversation's pills are always count 1 and the person's own
            // (engine/chat.js dmReactionPills), on the agent's rows only. Taps toggle nothing here (no Mac).
            "reactions" -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(replyRows.map { r ->
                when (r["at"]) {
                    "2026-12-05T14:00:00Z" -> r + ("reactions" to listOf(mapOf("emoji" to "\uD83D\uDC4D", "count" to 2, "mine" to true),
                        mapOf("emoji" to "\u2764\uFE0F", "count" to 1, "mine" to false)))
                    "2026-12-05T14:01:00Z" -> r + ("reactions" to listOf(mapOf("emoji" to "\uD83D\uDC40", "count" to 1, "mine" to false)))
                    "2026-12-05T14:26:00Z" -> r + ("reactions" to listOf(mapOf("emoji" to "\uD83C\uDF89", "count" to 1, "mine" to true)))
                    else -> r
                }
            }), 12))
            else -> ChatPoller.State(thread = Chat.Thread(Chat.parseRows(rows), 0), pending = listOf(
                Chat.Pending("f1", "Can you also check the invoice dates?", now - 60_000, Chat.PendingState.Failed("Dana is busy")),
            ))
        }
        // Kept across a recreation (a text-size change), as ChatPollers keeps the app's (kosmos#10334); a new launch makes a new one.
        val paging = if (show != "earlier") null
            else (if (savedInstanceState != null) keptPaging else null) ?: earlierPoller(now).also {
                keptPaging = it
                // Its pages run here, as the app's run in ChatPollers.scope: a page in the air goes on across a recreation.
                keptScope?.cancel(); keptScope = kotlinx.coroutines.MainScope()
            }
        setContent {
            // Under the app's own text size, as MainActivity draws: a menu's own window takes the size only through it.
            AppTextSize {
            KosmosTheme {
                val pagingScope = androidx.compose.runtime.rememberCoroutineScope()
                // The app's own opening rule: reopened at the fixture's launch, kept on a recreation (it never reopens a closed chat).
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
                        onSend = { _, _ -> true }, onRetryPending = {}, onRetryRow = {}, onDelete = {}, onOpenBoard = {}, onBack = { open = false }, currentDraft = { draft },
                        now = now, clock = { now }, waiting = show == "asking", approval = show == "asking", agent = agent, session = "dana",
                        onEarlier = { paging?.let { (keptScope ?: pagingScope).launch { it.loadEarlier(settled = true, topVisible = true) } } },
                        onRetryEarlier = { paging?.retryEarlier() },
                        files = if (show in setOf("files", "reactfiles", "replyfiles", "replyfilesunder", "filesonly", "tallfiles")) fileOpener else null,
                        // Logged, so a device check that taps Send as a new message can see that it went.
                        onSendAsNew = { id -> android.util.Log.i("KosmosFixture", "send as new id=$id") },
                        // Not applied (the fixture's rows are fixed); logged, so a run can count what a pick sent.
                        onReact = { e, at -> android.util.Log.i("KosmosFixture", "react emoji=$e at=$at") },
                        // kosmos#8046 slice I: a pull's read, logged at its start and end, taking 1.5 s as a slow Mac
                        // would, so a run can count reads against its pulls and see the dots stay while it is out.
                        // In a scope that outlives the screen, as ChatHost runs the app's in the poller's: closing or a
                        // recreation mid-read ends only the screen's wait, and the end is still logged.
                        onPull = {
                            pullScope.async {
                                android.util.Log.i("KosmosFixture", "pull read start")
                                kotlinx.coroutines.delay(1_500)
                                android.util.Log.i("KosmosFixture", "pull read end")
                            }.await()
                        },
                    )
                }
                // A scroll container that shows when the chat closes, as the board WebView does between the list and a
                // board page (`--ez board true`): Android resolves an unspecified keyboard mode again on that change.
                if (board) androidx.compose.ui.viewinterop.AndroidView(
                    factory = { android.widget.ScrollView(it).apply { isScrollContainer = true; addView(android.widget.TextView(it).apply { text = "Board" }) } },
                    update = { it.visibility = if (open) android.view.View.INVISIBLE else android.view.View.VISIBLE },
                    modifier = Modifier.fillMaxSize(),
                )
                if (show == "linkssheet") {
                    var links by remember { mutableStateOf<List<io.kosmos.app.board.ChatMarkdown.MessageLink>?>(io.kosmos.app.board.ChatMarkdown.tableMessageLinkItems(bigTableRows.last()["text"] as String)) }
                    links?.let { TableLinks(it, chatPalette(), close = { links = null }) }
                }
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

    private val tableRows = listOf(
        mapOf("at" to "2026-12-05T10:40:00Z", "from" to "dana", "text" to
            "The two drafts, *side by side*:\n| Draft | Pages | Ready |\n|:---|---:|:---:|\n| **Short** | 2 | yes |\n| Long | 4 | _not yet_ |\nPick one."),
        mapOf("at" to "2026-12-05T10:41:00Z", "from" to "dana", "text" to
            "| Section | What changes | Who | When | Status |\n|---|---|---|---|---|\n" +
            "| Intro | Cut to two lines, keeping the welcome and the date | Dana | Monday | drafted |\n" +
            "| Events | Moved to the top, with the venue for each one spelled out | Sam | Tuesday | waiting |"),
    )

    // kosmos#12088: see "sizedtable".
    private fun sizedTableRow(n: Int, words: Int, links: Boolean): Map<String, Any> {
        val sb = StringBuilder("| Item | Notes |\n|---|---|\n")
        for (i in 0 until n) {
            val note = (0 until words).joinToString(" ") { "word" }
            sb.append("| Item $i | $note" + (if (links) " [a link](https://x.example/$i)" else " a link") + " |\n")
        }
        return mapOf("at" to "2026-12-05T10:40:00Z", "from" to "dana", "text" to sb.toString().trimEnd('\n'))
    }

    private val bigTableRows = (0 until 6).map { n ->
        val head = "| Item | Owner | Due | State | Notes |\n|---|---|---|---|---|\n"
        val body = StringBuilder(head)
        var i = 0
        while (true) {
            val line = "| Item ${n}-${i} | Dana Sam | Monday 12 | **waiting** | a few _words_ about this one, with [a link](https://x.example/${i}) |\n"
            if (body.length + line.length > 10_000) break
            body.append(line); i++
        }
        mapOf("at" to "2026-12-05T10:4${n}:00Z", "from" to "dana", "text" to body.toString().trimEnd('\n'))
    }

    private val filesRow = mapOf("at" to "2026-12-05T10:31:00Z", "from" to "dana", "text" to "Here are the files.",
        "attachments" to listOf(
            mapOf("name" to "Newsletter December.pdf", "type" to "application/pdf", "size" to 2_400_000, "kind" to "pdf",
                "url" to "/api/attachment/0123456789abcdef01234567"),
            mapOf("name" to "preview.html", "type" to "text/html", "size" to 12_000, "kind" to "other",
                "url" to "/api/attachment/89abcdef0123456789abcdef"),
            mapOf("name" to "installer.apk", "type" to "application/vnd.android.package-archive", "size" to 5_000_000,
                "kind" to "other", "url" to "/api/attachment/fedcba9876543210fedcba98"),
        ))

    /** `--es show files`: the real opener over this chat, its fetch stood in for by [fixturePdf] placed through the store. */
    private val fileOpener by lazy {
        val delayMs = intent.getLongExtra("delay", 800)
        ChatFileOpener(applicationContext, "https://fixture.invalid", cookie = { null },
            scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Main.immediate),
            stillCurrent = { true },
            foreground = { lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED) },
            fetchInstead = { a, placed ->
                kotlinx.coroutines.delay(delayMs)
                val dir = ChatFileStore.folder(applicationContext)
                val name = io.kosmos.app.board.ChatFiles.savedName(a.name, a.type, PhoneMime)
                val staging = ChatFileStore.staging(dir, a.id).apply { mkdirs() }
                java.io.File(staging, name).writeBytes(fixturePdf())
                ChatFileStore.place(dir, a.id, name, staging).also(placed)
            })
    }

    /** A one-page PDF reading "Kosmos test file", its cross-reference offsets counted, so a real viewer opens it. */
    private fun fixturePdf(): ByteArray {
        val text = "BT /F1 24 Tf 72 720 Td (Kosmos test file) Tj ET"
        val objects = listOf(
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            "<< /Length ${text.length} >>\nstream\n$text\nendstream",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        )
        val out = StringBuilder("%PDF-1.4\n")
        val offsets = objects.mapIndexed { i, body -> out.length.also { out.append("${i + 1} 0 obj\n$body\nendobj\n") } }
        val xref = out.length
        out.append("xref\n0 ${objects.size + 1}\n0000000000 65535 f \n")
        offsets.forEach { out.append(String.format(java.util.Locale.ROOT, "%010d 00000 n \n", it)) }
        out.append("trailer\n<< /Size ${objects.size + 1} /Root 1 0 R >>\nstartxref\n$xref\n%%EOF\n")
        return out.toString().toByteArray(Charsets.US_ASCII)
    }

    private companion object {
        /** The `--es show earlier` poller, for a recreation (a text-size change) to find again. */
        var keptPaging: ChatPoller? = null
        /** Where a pull's fake read runs: outlives the activity, as ChatPollers.scope does the app's. */
        val pullScope = kotlinx.coroutines.MainScope()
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
