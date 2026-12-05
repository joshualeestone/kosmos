package io.kosmos.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.push.FirebasePush
import io.kosmos.app.push.PushLogic
import io.kosmos.app.push.PushNotices
import io.kosmos.app.shell.AppTabs
import io.kosmos.app.shell.AppTextSize
import io.kosmos.app.shell.BoardTextSizeScript
import io.kosmos.app.shell.BoardChromeClient
import io.kosmos.app.shell.loadPxPages
import io.kosmos.app.shell.savePxPages
import io.kosmos.app.shell.LocalAppTextSize
import io.kosmos.app.shell.TextSizePanel
import io.kosmos.app.shell.BoardSessionScripts
import io.kosmos.app.shell.BoardWebViewClient
import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.shell.rememberBoardChromeClient
import io.kosmos.app.signin.KeystoreSessionStore
import io.kosmos.app.signin.NativeSignInScreen
import io.kosmos.app.sweep.SweepDots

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
    // kosmos#8046 native push: the latest tapped notification. A tap is an event, so each carries its own number and a
    // second tap on the same page still loads it.
    private var pushTap by mutableStateOf<PushTap?>(null)
    private var taps = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            tap(intent)
        } else {
            // Recreated (rotation): the tap already applied is kept, not read again from the intent.
            taps = savedInstanceState.getInt(KEY_TAPS)
            savedInstanceState.getString(KEY_TAP_URL)?.let { pushTap = PushTap(it, savedInstanceState.getInt(KEY_TAP_SEQ)) }
        }
        setContent {
            AppTextSize { // kosmos#8046 text size: every native text at the app's own size (TextSizeLogic)
                MaterialTheme {
                    Surface(modifier = Modifier.fillMaxSize()) {
                        BoardApp(pushTap)
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        tap(intent)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(KEY_TAPS, taps)
        pushTap?.let { outState.putString(KEY_TAP_URL, it.url); outState.putInt(KEY_TAP_SEQ, it.seq) }
    }

    private fun tap(intent: android.content.Intent?) {
        PushNotices.openUrl(this, intent, getString(R.string.hostName))?.let { pushTap = PushTap(it, ++taps) }
    }

    private companion object {
        const val KEY_TAPS = "io.kosmos.app.push.TAPS"
        const val KEY_TAP_URL = "io.kosmos.app.push.TAP_URL"
        const val KEY_TAP_SEQ = "io.kosmos.app.push.TAP_SEQ"
    }
}

/** A tapped notification's checked page, and which tap it was. */
data class PushTap(val url: String, val seq: Int) {
    /** Whether this tap still has to be loaded into a board that opened on [firstSeq]'s page (null: the launcher's). */
    fun loadsOver(firstSeq: Int?): Boolean = seq != firstSeq

    companion object {
        /**
         * The tap the board may open: none while signed out, and none that came while signed out (through
         * [signedOutThrough]), since it may be a notice for an account this phone has since left.
         */
        fun forBoard(tap: PushTap?, signedIn: Boolean, signedOutThrough: Int): PushTap? =
            if (!signedIn) null else tap?.takeIf { it.seq > signedOutThrough }
    }
}

/**
 * kosmos#8046 native sign-in (slice 2a): with no saved session the app opens the native email-and-code sign-in. A
 * finished sign-in is saved and handed to the board; a step the native screen does not build goes to the web sign-in
 * page (the board host with no session), as before.
 */
@Composable
fun BoardApp(pushTap: PushTap? = null) {
    val context = LocalContext.current
    val coordinatorOrigin = remember { "https://" + context.getString(R.string.hostName) }
    val savedToken = remember { runCatching { KeystoreSessionStore(context).load() }.getOrNull() }
    var token by remember { mutableStateOf(savedToken) }
    var skipNative by remember { mutableStateOf(false) }
    var signedOutThrough by rememberSaveable { mutableStateOf(0) } // kept across recreation, as the tap itself is
    if (token == null) SideEffect { pushTap?.let { if (it.seq > signedOutThrough) signedOutThrough = it.seq } }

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
        // kosmos#8046 native push: register when the board is shown with a session (sign-in and each launch; a
        // recreation in the same process with the same session sends nothing, FirebasePush.start). The notification ask is not here: it belongs on the Agents screen (PushLogic.offersAsk).
        LaunchedEffect(token) { token?.let { FirebasePush.start(context, it) } }
        BoardHost(session = token, pushTap = PushTap.forBoard(pushTap, token != null, signedOutThrough))
    }
}

@Composable
private fun BoardHost(session: String?, pushTap: PushTap? = null) {
    val context = LocalContext.current
    val coordinatorOrigin = remember { "https://" + context.getString(R.string.hostName) }
    // A tapped notification opens its board page; otherwise the launcher's page (kosmos#8046 native push).
    val boardUrl = remember {
        pushTap?.url ?: context.getString(R.string.launchUrl)
    }
    val firstTap = remember { pushTap?.seq }

    var loading by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf<ShellLoad.LoadFailure?>(null) }
    var webView by remember { mutableStateOf<WebView?>(null) }
    val chromeClient = rememberBoardChromeClient() // kosmos#8046 attach: a board <input type=file> opens a picker
    // Launch tab: with Today off, AppTabs.keep opens on Agents (the tested rule). Tasks starts hidden until the
    // board's own flag turns it on (a later increment wires the read); false is the safe default.
    var selected by remember { mutableStateOf(AppTabs.keep(AppTabs.Tab.AGENTS, tasksTab = false)) }
    val textSize = LocalAppTextSize.current.factor // kosmos#8046 text size: board pages follow the same factor
    var textSizeScript by remember { mutableStateOf<BoardTextSizeScript?>(null) }
    val currentTextSize by rememberUpdatedState(textSize) // the WebView's client is made once; it reads the newest
    LaunchedEffect(textSize) { textSizeScript?.apply(textSize) }

    Scaffold(
        topBar = { if (selected == AppTabs.Tab.SETTINGS) TextSizePanel(Modifier.statusBarsPadding()) }, // kosmos#8046 text size
        bottomBar = {
            BoardTabBar(selected = selected, tasksTab = false) { tab ->
                selected = tab
                // Transitional: until the native per-tab screens land, a tab drives the board's section through
                // the board's JS door (AppTabs.pressScript). Agents has no board section (boardName null), so it
                // is a no-op here for now. The full native-screen + PressTracker lifecycle is a following increment.
                AppTabs.pressScript(tab)?.let { js -> webView?.evaluateJavascript(js, null) }
            }
        },
    ) { innerPadding ->
        androidx.compose.foundation.layout.Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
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
                            onMainFrameFinished = { loading = false; textSizeScript?.afterLoad(currentTextSize) },
                            onMainFrameStarted = { url -> textSizeScript?.started(url, currentTextSize) },
                            onMainFrameNotOk = { url -> textSizeScript?.mainFrameNotOk(url) },
                        )
                        webChromeClient = chromeClient
                        // Arm the document-start session hand-over BEFORE the first load, so it runs before restore().
                        BoardSessionScripts(this, coordinatorOrigin).apply(session)
                        textSizeScript = BoardTextSizeScript(
                            this, coordinatorOrigin,
                            rememberedPx = loadPxPages(ctx), savePx = { pages -> savePxPages(ctx, pages) },
                        ).also { it.apply(textSize) }
                        // kosmos#8046 text size, Liu Kang's review of #10041 item 2: the after-load check a finish
                        // skipped (progress under 100) runs when this load's progress reaches 100.
                        webChromeClient = BoardChromeClient { p -> textSizeScript?.progressed(p, currentTextSize) }
                        loadUrl(boardUrl)
                    }
                },
            )

            // A notification tapped while the app is already open: load its page in the same WebView.
            LaunchedEffect(pushTap) {
                val t = pushTap ?: return@LaunchedEffect
                if (t.loadsOver(firstTap)) {
                    failure = null // a tap over the error page loads the tapped page in view, not behind the pane
                    loading = true
                    webView?.loadUrl(t.url)
                }
            }

            if (loading && failure == null) {
                AndroidView(modifier = Modifier.align(Alignment.Center), factory = { ctx -> SweepDots(ctx) })
            }

            failure?.let { f ->
                BoardErrorPane(
                    failure = f,
                    onRetry = {
                        failure = null
                        loading = true
                        webView?.reload()
                    },
                )
            }
        }
    }
}

/** A minimal native load-error page; the fuller ShellLoad-driven page (retry/back/other-computer) is a later increment.
 *  Internal for the debug build's text size gallery. */
@Composable
internal fun BoardErrorPane(failure: ShellLoad.LoadFailure, onRetry: () -> Unit) {
    val context = LocalContext.current
    val title = if (failure == ShellLoad.LoadFailure.MAC_UNREACHABLE) ShellLoad.macUnreachableTitle(null)
    else context.getString(R.string.loadErrorTitle)
    val message = if (failure == ShellLoad.LoadFailure.MAC_UNREACHABLE) ShellLoad.macUnreachableMessage(null)
    else context.getString(R.string.loadErrorMessage)

    // Scrolls: at a large text size the words can be taller than a short or landscape screen. Centred in at least the
    // screen's height, as before, when they fit.
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxSize()) {
        val screen = maxHeight
        Column(
            modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
                .heightIn(min = screen).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
        ) {
            Text(text = title, style = MaterialTheme.typography.titleLarge)
            Text(text = message, style = MaterialTheme.typography.bodyMedium)
            Button(onClick = onRetry) { Text(context.getString(R.string.loadErrorRetry)) }
        }
    }
}

private fun isOnline(context: Context): Boolean {
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
    val network = cm.activeNetwork ?: return false
    val caps = cm.getNetworkCapabilities(network) ?: return false
    return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
}
