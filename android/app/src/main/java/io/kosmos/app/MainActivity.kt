package io.kosmos.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.kosmos.app.agents.AgentsScreen
import io.kosmos.app.board.Agents
import io.kosmos.app.board.UrlBoardNet
import io.kosmos.app.shell.AppTabs
import io.kosmos.app.shell.BoardSessionScripts
import io.kosmos.app.shell.BoardWebViewClient
import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.signin.KeystoreSessionStore
import io.kosmos.app.signin.NativeSignInScreen
import io.kosmos.app.sweep.SweepDots
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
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

    // kosmos#8046 slice 2: the native Agents list. It reads the Mac the board page last settled on (Agents.nextMac),
    // with the gate's session the WebView already holds for it (its cookie jar, where the sign-in's allow list put it),
    // so no new store. A board page opened from it (an agent's chat, or the hand-back after the Mac ended the session)
    // shows over the tabs with Close back to the list, as the iPhone's boardPage does while Today is off.
    var mac by remember { mutableStateOf<String?>(null) }
    var boardOver by remember { mutableStateOf(false) }
    var feed by remember { mutableStateOf(Agents.Feed()) }
    var pictures by remember { mutableStateOf<Map<String, Agents.Picture>>(emptyMap()) }
    var runs by remember { mutableIntStateOf(0) }   // Try again starts a new run
    val lifecycleOwner = LocalLifecycleOwner.current
    var foreground by remember { mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) }
    DisposableEffect(lifecycleOwner) {
        // No reading in the background: the app leaving the screen stops it, coming back starts a new run.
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
    val listShown = Agents.listShown(selected == AppTabs.Tab.AGENTS, boardOver, mac)
    val polls = Agents.polls(listShown, foreground)

    fun showBoard(url: String) {
        loading = true
        failure = null
        webView?.loadUrl(url)
        boardOver = true
    }

    LaunchedEffect(mac, polls, runs) {
        val origin = mac ?: return@LaunchedEffect
        if (!polls) return@LaunchedEffect
        feed = feed.start()
        val net = UrlBoardNet()
        coroutineScope {
            var pictureJob: Job? = null
            while (isActive) {
                val cookie = Agents.macCookie(CookieManager.getInstance().getCookie(origin))
                val request = Agents.statusRequest(origin, cookie)
                // No session for this Mac in the jar is an ended session too: the board page signs in again.
                val read = if (request == null) Agents.Read(feed, ended = true) else {
                    val reply = withContext(Dispatchers.IO) { net.send(request) }
                    Agents.read(feed, reply.status, reply.body, reply.contentType, System.currentTimeMillis())
                }
                feed = read.feed
                if (read.ended) {
                    // The Mac's session ended (a 401 past the grace, or the gate's page): hand back to the board page,
                    // whose gate signs this phone in again; Close (or the Agents tab) starts a new run after it.
                    showBoard(origin)
                    break
                }
                // A picture the agent no longer has, or an agent gone, is dropped (dropPicturesNotListed).
                val listed = feed.agents.associateBy { it.session }
                pictures = pictures.filterKeys { listed[it]?.hasAvatar == true }
                // Pictures load on their own, one batch at a time, never holding up the next read.
                if (pictureJob?.isActive != true) {
                    val wanted = feed.agents.filter { Agents.pictureNeedsFetch(it, pictures[it.session]) }
                    if (wanted.isNotEmpty()) pictureJob = launch {
                        for (agent in wanted) {
                            val r = Agents.avatarRequest(origin, agent.session, cookie) ?: continue
                            val got = withContext(Dispatchers.IO) { net.fetchBytes(r) }
                            // Only an agent still listed with a picture, at this version, takes the answer.
                            if (feed.agents.none { it.session == agent.session && it.hasAvatar && it.avatarVer == agent.avatarVer }) continue
                            pictures = pictures + (agent.session to
                                Agents.pictureAfter(pictures[agent.session], agent.avatarVer, got.status, got.contentType, got.bytes))
                        }
                    }
                }
                delay(Agents.pollEveryMs)
            }
        }
    }

    Scaffold(
        bottomBar = {
            BoardTabBar(selected = selected, tasksTab = false) { tab ->
                selected = tab
                // A tab press closes a board page opened over the tabs (the iPhone's Close presses the tab underneath).
                boardOver = false
                // Transitional: until the native per-tab screens land, a tab drives the board's section through
                // the board's JS door (AppTabs.pressScript). Agents has no board section (boardName null), so it
                // is a no-op here. The full native-screen + PressTracker lifecycle is a following increment.
                AppTabs.pressScript(tab)?.let { js -> webView?.evaluateJavascript(js, null) }
            }
        },
    ) { innerPadding ->
        Column(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
            if (boardOver && selected == AppTabs.Tab.AGENTS) {
                // The board page over the Agents tab, with Close back to the list (ContentView.boardPage).
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { boardOver = false }, modifier = Modifier.heightIn(min = 48.dp)) {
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
                                onPageUrl = { url ->
                                    // Another computer: its agents and pictures are its own.
                                    val next = Agents.nextMac(mac, url, coordinatorHost)
                                    if (next != mac) { mac = next; feed = Agents.Feed(); pictures = emptyMap() }
                                },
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
                        feed = feed,
                        pictures = pictures,
                        // The agent's chat on the board (BoardClient.chatURL), in the one WebView, over the tabs.
                        onOpen = { agent -> mac?.let { m -> Agents.chatUrl(m, agent.session, coordinatorHost)?.let { showBoard(it) } } },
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
