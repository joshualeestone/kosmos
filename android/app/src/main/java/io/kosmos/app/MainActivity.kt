package io.kosmos.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.kosmos.app.agents.AGENT_AVATAR_DP
import io.kosmos.app.agents.AgentsScreen
import io.kosmos.app.agents.decodeAvatar
import io.kosmos.app.board.Agents
import io.kosmos.app.board.AgentsPoller
import io.kosmos.app.board.UrlBoardNet
import io.kosmos.app.shell.AppTabs
import io.kosmos.app.shell.BoardSessionScripts
import io.kosmos.app.shell.BoardWebViewClient
import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.signin.KeystoreSessionStore
import io.kosmos.app.signin.NativeSignInScreen
import io.kosmos.app.sweep.SweepDots
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * kosmos#8046 slice 1 (hybrid shell): the native entry point. Mirrors iOS ContentView's minimal board host: one
 * WebView, mounted full screen, carrying the app's session into the page at document-start (BoardSessionScripts),
 * with the SweepDots loader over it until the first page settles and a native load-error fallback on failure. The
 * tab chrome, the first native screen (Agents) and the upgrade check layer on top of this in following increments.
 *
 * Compile-verified only; its behaviour (does the native app launch, does the board open signed-in, does the
 * document-start hand-over beat the page's restore()) is device-verified through the signed debug APK handed to Josh.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    BoardApp()
                }
            }
        }
    }
}

/**
 * kosmos#8046 native sign-in (slice 2a): with no saved session the app opens the native email-and-code sign-in. A
 * finished sign-in is saved and handed to the board; a step the native screen does not build goes to the web sign-in
 * page (the board host with no session), as before.
 */
@Composable
fun BoardApp() {
    val context = LocalContext.current
    val coordinatorOrigin = remember { "https://" + context.getString(R.string.hostName) }
    val savedToken = remember { runCatching { KeystoreSessionStore(context).load() }.getOrNull() }
    var token by remember { mutableStateOf(savedToken) }
    var skipNative by remember { mutableStateOf(false) }

    if (token == null && !skipNative) {
        NativeSignInScreen(
            origin = coordinatorOrigin,
            onSignedIn = { t ->
                runCatching { KeystoreSessionStore(context).save(t) }
                token = t
            },
            onWeb = { skipNative = true },
        )
    } else {
        BoardHost(session = token)
    }
}

@Composable
private fun BoardHost(session: String?) {
    val context = LocalContext.current
    val coordinatorOrigin = remember { "https://" + context.getString(R.string.hostName) }
    val coordinatorHost = remember { context.getString(R.string.hostName) }
    val boardUrl = remember { context.getString(R.string.launchUrl) }

    var loading by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf<ShellLoad.LoadFailure?>(null) }
    var webView by remember { mutableStateOf<WebView?>(null) }
    // Launch tab: with Today off, AppTabs.keep opens on Agents (the tested rule). Tasks starts hidden until the
    // board's own flag turns it on (a later increment wires the read); false is the safe default.
    var selected by remember { mutableStateOf(AppTabs.keep(AppTabs.Tab.AGENTS, tasksTab = false)) }

    // kosmos#8046 slice 2: the native Agents list. Its decisions are Agents steps and its loop is AgentsPoller (both
    // unit-tested); this is the wiring to the WebView, its cookie jar and the lifecycle.
    val poller = remember {
        val net = UrlBoardNet()
        AgentsPoller(
            coordinatorHost = coordinatorHost,
            status = { r -> withContext(Dispatchers.IO) { net.send(r) } },
            picture = { r -> withContext(Dispatchers.IO) { net.fetchBytes(r) } },
            cookie = { m -> Agents.macCookie(CookieManager.getInstance().getCookie(m)) },
        )
    }
    val tabState by poller.state.collectAsState()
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
    val agentsTab = selected == AppTabs.Tab.AGENTS
    val listShown = Agents.listShown(agentsTab, tabState)
    val polls = Agents.polls(agentsTab, tabState, foreground)

    fun applyEffect(effect: Agents.Effect?) {
        if (effect is Agents.Effect.LoadBoard) {
            loading = true
            failure = null
            webView?.loadUrl(effect.url)
        }
    }

    LaunchedEffect(Agents.target(tabState), polls, runs) {
        if (polls) poller.run { applyEffect(it) }
    }

    BackHandler(enabled = Agents.backClosesBoard(agentsTab, tabState)) { poller.closeBoard() }

    // Pictures decoded off the main thread, sized for the row, once per agent and picture version.
    val density = LocalDensity.current.density
    val images = remember { mutableStateMapOf<String, Pair<String, ImageBitmap>>() }
    LaunchedEffect(tabState.pictures) {
        val wanted = tabState.pictures.mapNotNull { (s, p) -> p.bytes?.let { b -> Triple(s, "$s#${p.bytesVer}", b) } }
        val keep = wanted.map { it.first }.toSet()
        images.keys.filter { it !in keep }.forEach { images.remove(it) }
        for ((session, key, bytes) in wanted) {
            if (images[session]?.first == key) continue
            val bitmap = withContext(Dispatchers.Default) { decodeAvatar(bytes, (AGENT_AVATAR_DP * density).toInt()) }
            if (bitmap == null) images.remove(session) else images[session] = key to bitmap
        }
    }

    Scaffold(
        bottomBar = {
            BoardTabBar(selected = selected, tasksTab = false) { tab ->
                selected = tab
                // A tab press closes a board page opened over the tabs (the iPhone's Close presses the tab underneath).
                poller.closeBoard()
                // Transitional: until the native per-tab screens land, a tab drives the board's section through
                // the board's JS door (AppTabs.pressScript). Agents has no board section (boardName null), so it
                // is a no-op here. The full native-screen + PressTracker lifecycle is a following increment.
                AppTabs.pressScript(tab)?.let { js -> webView?.evaluateJavascript(js, null) }
            }
        },
    ) { innerPadding ->
        Column(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
            if (tabState.boardOver && agentsTab) {
                // The board page over the Agents tab, with Close back to the list (ContentView.boardPage).
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { poller.closeBoard() }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Close", modifier = Modifier.semantics { contentDescription = "Close this page" })
                    }
                }
            }
            androidx.compose.foundation.layout.Box(modifier = Modifier.fillMaxWidth().weight(1f)) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        WebView(ctx).apply {
                            webView = this
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true // the board keeps its session in localStorage (kosmos#7042)
                            webViewClient = BoardWebViewClient(
                                context = ctx,
                                coordinatorOrigin = coordinatorOrigin,
                                isOnline = { isOnline(ctx) },
                                onLoadFailure = { f, _ -> failure = f; loading = false },
                                onMainFrameFinished = { loading = false },
                                onPageUrl = { url -> poller.pageSettled(url) },
                            )
                            // Arm the document-start session hand-over BEFORE the first load, so it runs before restore().
                            BoardSessionScripts(this, coordinatorOrigin).apply(session)
                            loadUrl(boardUrl)
                        }
                    },
                    // Hidden (not removed, so the board keeps its page and session) while the native list covers it, so
                    // it takes no touches meant for the list.
                    update = { it.visibility = if (listShown) View.INVISIBLE else View.VISIBLE },
                )

                if (!listShown && loading && failure == null) {
                    AndroidView(modifier = Modifier.align(Alignment.Center), factory = { ctx -> SweepDots(ctx) })
                }

                if (!listShown) failure?.let { f ->
                    BoardErrorPane(
                        failure = f,
                        onRetry = {
                            failure = null
                            loading = true
                            webView?.reload()
                        },
                    )
                }

                if (listShown) {
                    AgentsScreen(
                        feed = tabState.feed,
                        images = tabState.feed.agents.mapNotNull { a ->
                            images[a.session]?.second?.takeIf { Agents.pictureShown(a, tabState.pictures[a.session]) != null }?.let { a.session to it }
                        }.toMap(),
                        onOpen = { agent -> applyEffect(poller.openChat(agent.session)) },
                        onRetry = { runs++ },
                    )
                }
            }
        }
    }
}

/** A minimal native load-error page; the fuller ShellLoad-driven page (retry/back/other-computer) is a later increment. */
@Composable
private fun BoardErrorPane(failure: ShellLoad.LoadFailure, onRetry: () -> Unit) {
    val context = LocalContext.current
    val title = if (failure == ShellLoad.LoadFailure.MAC_UNREACHABLE) ShellLoad.macUnreachableTitle(null)
    else context.getString(R.string.loadErrorTitle)
    val message = if (failure == ShellLoad.LoadFailure.MAC_UNREACHABLE) ShellLoad.macUnreachableMessage(null)
    else context.getString(R.string.loadErrorMessage)

    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
    ) {
        Text(text = title, style = MaterialTheme.typography.titleLarge)
        Text(text = message, style = MaterialTheme.typography.bodyMedium)
        Button(onClick = onRetry) { Text(context.getString(R.string.loadErrorRetry)) }
    }
}

private fun isOnline(context: Context): Boolean {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
    val network = cm.activeNetwork ?: return false
    val caps = cm.getNetworkCapabilities(network) ?: return false
    return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}
