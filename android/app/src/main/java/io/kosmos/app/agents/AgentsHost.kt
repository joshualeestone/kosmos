package io.kosmos.app.agents

import android.webkit.CookieManager
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.AgentsPoller
import io.kosmos.app.board.UrlBoardNet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * kosmos#8046 slice 2: the Agents tab's poller, wired to the network and to the WebView's cookie jar (the Mac's gate
 * session, put there by the sign-in's letBoardIn).
 */
@Composable
fun rememberAgentsPoller(coordinatorHost: String): AgentsPoller = remember(coordinatorHost) {
    val net = UrlBoardNet()
    AgentsPoller(
        coordinatorHost = coordinatorHost,
        status = { r -> withContext(Dispatchers.IO) { net.send(r) } },
        picture = { r -> withContext(Dispatchers.IO) { net.fetchBytes(r) } },
        cookie = { m -> Agents.macCookie(CookieManager.getInstance().getCookie(m)) },
    )
}

/**
 * kosmos#8046 slice 2: the Agents tab over the board WebView. Runs the read loop while [Agents.polls] (the tab up, no
 * board page over it, the app in front), lets Android Back close a board page opened over the list, decodes the
 * pictures off the main thread, and draws the list when [Agents.listShown]. Always composed, list or not, because the
 * loop reads before any list is shown. [onEffect] applies a step's effect to the WebView. Its decisions are Agents
 * steps (unit-tested); this is lifecycle wiring, verified on a device.
 */
@Composable
fun AgentsHost(
    poller: AgentsPoller,
    state: Agents.TabState,
    agentsTab: Boolean,
    onEffect: (Agents.Effect) -> Unit,
    modifier: Modifier = Modifier,
) {
    var runs by remember { mutableIntStateOf(0) }   // Try again starts a new run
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
    val polls = Agents.polls(agentsTab, state, foreground)

    LaunchedEffect(Agents.target(state), polls, runs) {
        if (polls) poller.run(onEffect)
    }

    BackHandler(enabled = Agents.backClosesBoard(agentsTab, state)) { poller.closeBoard(agentsTab = true) }

    // Pictures decoded off the main thread, sized for the row, once per agent and picture version.
    val density = LocalDensity.current.density
    val images = remember { mutableStateMapOf<String, Pair<String, ImageBitmap>>() }
    LaunchedEffect(state.pictures) {
        val wanted = state.pictures.mapNotNull { (s, p) -> p.bytes?.let { b -> Triple(s, "$s#${p.bytesVer}", b) } }
        val keep = wanted.map { it.first }.toSet()
        images.keys.filter { it !in keep }.forEach { images.remove(it) }
        for ((session, key, bytes) in wanted) {
            if (images[session]?.first == key) continue
            val bitmap = withContext(Dispatchers.Default) { decodeAvatar(bytes, (AGENT_AVATAR_DP * density).toInt()) }
            if (bitmap == null) images.remove(session) else images[session] = key to bitmap
        }
    }

    if (Agents.listShown(agentsTab, state)) {
        AgentsScreen(
            feed = state.feed,
            images = state.feed.agents.mapNotNull { a ->
                images[a.session]?.second?.takeIf { Agents.pictureShown(a, state.pictures[a.session]) != null }?.let { a.session to it }
            }.toMap(),
            onOpen = { agent -> poller.openChat(agent.session)?.let(onEffect) },
            onRetry = { runs++ },
            modifier = modifier,
        )
    }
}
