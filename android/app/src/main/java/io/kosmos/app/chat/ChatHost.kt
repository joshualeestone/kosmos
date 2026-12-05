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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.UrlBoardNet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Each agent's unsent words, kept while the app runs (BoardClient.drafts; not kept past the app's process). */
object ChatDrafts {
    private val drafts = HashMap<String, String>()
    fun get(mac: String, session: String): String = drafts["$mac|$session"].orEmpty()
    fun put(mac: String, session: String, text: String) { if (text.isEmpty()) drafts.remove("$mac|$session") else drafts["$mac|$session"] = text }
    /** Another account or Mac: every draft goes (BoardClient drops them on that change). */
    fun clear() = drafts.clear()
}

/** kosmos#8046 slice 3: the chat's poller, wired to the network and to the WebView's cookie jar (the Mac's gate session,
 *  put there by the sign-in's letBoardIn), as rememberAgentsPoller. */
@Composable
fun rememberChatPoller(mac: String, session: String): ChatPoller = remember(mac, session) {
    val net = UrlBoardNet()
    ChatPoller(
        mac = mac, session = session,
        net = { r -> withContext(Dispatchers.IO) { net.send(r) } },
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
    mac: String,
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

    var draft by remember(poller) { mutableStateOf(ChatDrafts.get(mac, poller.session)) }
    BackHandler(onBack = onClose)
    val state by poller.state.collectAsState()
    ChatScreen(
        name = name, state = state, draft = draft,
        onDraft = { draft = it; ChatDrafts.put(mac, poller.session, it) },
        onSend = { poller.send(it) },
        onRetryPending = { poller.retryPending(it) },
        onRetryRow = { poller.retryRow(it) },
        onDelete = { poller.delete(it) },
        onOpenBoard = onOpenBoard, onBack = onClose,
        macName = macName, agentRunning = agentRunning, modifier = modifier,
    )
}
