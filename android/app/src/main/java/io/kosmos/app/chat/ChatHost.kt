package io.kosmos.app.chat

import android.webkit.CookieManager
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.UrlBoardNet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One Mac and agent, the Mac written as Chat.macBase writes it (no trailing slash), so one Mac never gets two chats. */
private fun chatKey(mac: String, session: String) = mac.trimEnd('/') + "|" + session

/** Each agent's unsent words, kept while the app runs (BoardClient.drafts; not kept past the app's process). Keyed by Mac
 *  and agent; [clear] is for a change of account (MainActivity's native sign-in calls it, with ChatPollers.clear). */
object ChatDrafts {
    private val drafts = HashMap<String, String>()
    fun get(mac: String, session: String): String = drafts[chatKey(mac, session)].orEmpty()
    fun put(mac: String, session: String, text: String) {
        if (text.isEmpty()) drafts.remove(chatKey(mac, session)) else drafts[chatKey(mac, session)] = text
    }
    /** Another account: every draft goes (BoardClient drops them on that change). */
    fun clear() = drafts.clear()
}

/** kosmos#8046 slice 3: the chat's poller, wired to the network and to the WebView's cookie jar (the Mac's gate session,
 *  put there by the sign-in's letBoardIn), as rememberAgentsPoller. */
@Composable
fun rememberChatPoller(mac: String, session: String): ChatPoller =
    // reopen() is in the remember block on purpose: it must clear a flag left from last time BEFORE the host first reads
    // the state, or the hand-back below fires on it. It runs once per opening, not on every recomposition. A chat
    // brought back after a recreation (AgentsHost's saved chat, Agents.chatRestored) is composed afresh, so it runs
    // then too; the poller is the same one (ChatPollers outlives the activity). A session it found ended has normally
    // handed back and closed the chat before the recreation. If the recreation lands between the flag and its
    // hand-back, the flag is cleared here and the chat shows until its next read finds the session ended again and
    // hands back.
    remember(mac, session) { ChatPollers.get(mac, session).also { it.reopen() } }

/** One poller per Mac and agent for the app's process, so a reopening, after a rotation included, keeps the conversation and
 *  the phone-sent messages, a failed one included, as BoardClient keeps them on the iPhone. [clear] goes with drafts. */
object ChatPollers {
    private val pollers = HashMap<String, ChatPoller>()
    /** Keyed by the poller itself, not its Mac and agent: after [clear], a poller still held by an open chat is not the
     *  new one for its key, and its taps must never run in the new one's scope. */
    private val scopes = java.util.IdentityHashMap<ChatPoller, kotlinx.coroutines.CoroutineScope>()
    private val dead = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Job().apply { cancel() })
    fun get(mac: String, session: String): ChatPoller = pollers.getOrPut(chatKey(mac, session)) { makeChatPoller(mac, session) }
    /** Where a poller's sends and retries run: lives as the poller does, so leaving the chat or rotating never cancels a
     *  send in flight (BoardClient owns them on the iPhone, not the view). */
    fun scope(poller: ChatPoller): kotlinx.coroutines.CoroutineScope =
        // A poller dropped by clear() (an account change) gets a cancelled scope: its sends do not go out at all.
        if (pollers[chatKey(poller.mac, poller.session)] !== poller) dead
        else scopes.getOrPut(poller) { kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Main.immediate) }
    fun clear() {
        scopes.values.forEach { it.cancel() }
        scopes.clear(); pollers.clear()
    }
}

private fun makeChatPoller(mac: String, session: String): ChatPoller {
    val net = UrlBoardNet()
    return ChatPoller(
        mac = mac, session = session,
        net = { r -> withContext(Dispatchers.IO) { net.send(r) } },
        // CookieManager throws while the WebView provider is missing or updating; the poller reads a throw as a missed
        // read (never a crash, and never an ended session).
        cookie = { withContext(Dispatchers.IO) { Agents.macCookie(CookieManager.getInstance().getCookie(mac)) } },
    )
}

/**
 * kosmos#8046 slice 3: one agent's chat over the app. Reads while the app is in front (and stops in the background, as
 * the iPhone's chat does), keeps the draft per agent, and closes on Android Back. Its decisions are Chat steps
 * (unit-tested); this is lifecycle wiring, verified on a device.
 */
@Composable
fun ChatHost(
    poller: ChatPoller,
    name: String,
    onOpenBoard: () -> Unit,
    onClose: () -> Unit,
    macName: String? = null,
    agentRunning: Boolean = true,
    modifier: Modifier = Modifier,
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    var foreground by remember { mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) }
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> foreground = true
                Lifecycle.Event.ON_STOP -> foreground = false
                else -> {}
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    LaunchedEffect(poller, foreground) { if (foreground) poller.run() }

    val mac = poller.mac
    var draft by remember(poller) { mutableStateOf(ChatDrafts.get(mac, poller.session)) }
    BackHandler(onBack = onClose)
    val state by poller.state.collectAsState()
    // An ended session goes back to the board page, which signs in again (as the Agents list hands back).
    val handBack by rememberUpdatedState(onOpenBoard)   // the latest one, if the wiring passes a new lambda later
    LaunchedEffect(state.signedOut) { if (state.signedOut) handBack() }
    // A clock that ticks each minute, so day lines roll over at midnight without reworking the layout on every keystroke.
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(foreground) {
        now = System.currentTimeMillis()
        while (foreground) { kotlinx.coroutines.delay(60_000L - now % 60_000L); now = System.currentTimeMillis() }
    }
    // kosmos#8046 slice E1: a file card's tap, in this open chat's own scope (closing the chat stops a fetch, so nothing is
    // handed over after the person left), and only while the chat's account is still the one signed in.
    val context = LocalContext.current.applicationContext
    // Its own scope per chat, ended when the chat closes or another agent's chat takes its place (round 3), so a fetch
    // for one chat is never handed over in the next.
    val openScope = remember(poller) { kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Main.immediate) }
    DisposableEffect(openScope) { onDispose { openScope.cancel() } }
    val files = remember(poller) {
        ChatFileOpener(
            context, mac,
            // Only the blocking cookie read is in the try, so cancellation is never what it catches (round 10).
            cookie = { withContext(Dispatchers.IO) { runCatching { Agents.macCookie(CookieManager.getInstance().getCookie(mac)) }.getOrNull() } },
            scope = openScope,
            stillCurrent = { ChatPollers.scope(poller).coroutineContext[kotlinx.coroutines.Job]?.isActive != false },
        )
    }
    ChatScreen(
        name = name, state = state, draft = draft,
        onDraft = { draft = it; ChatDrafts.put(mac, poller.session, it); poller.clearNote() },
        // In the poller's own scope: the screen's await may be cancelled (closed, rotated), the send is not.
        onSend = { text ->
            val scope = ChatPollers.scope(poller)
            // A chat left open across clear() (an account change) sends nothing: false puts the words back in the box.
            if (scope.coroutineContext[kotlinx.coroutines.Job]?.isActive == false) false
            else scope.async { poller.send(text) }.await()
        },
        onRetryPending = { id -> ChatPollers.scope(poller).launch { poller.retryPending(id) } },
        onRetryRow = { row -> ChatPollers.scope(poller).launch { poller.retryRow(row) } },
        onDelete = { poller.delete(it) },
        // In the poller's own scope, as a send: a press goes on if the chat closes meanwhile.
        onPress = { option, choices -> ChatPollers.scope(poller).launch { poller.press(option, choices, macName) } },
        onHoldForPress = { poller.holdForPress() }, clock = poller::clock,
        onOpenBoard = onOpenBoard, onBack = onClose, currentDraft = { draft }, now = now,
        macName = macName, agentRunning = agentRunning, files = files, modifier = modifier,
    )
}
