package io.kosmos.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.Button
import androidx.compose.foundation.background
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.agents.AgentsHost
import io.kosmos.app.agents.rememberAgentsPoller
import io.kosmos.app.board.Agents
import io.kosmos.app.board.Rooms
import io.kosmos.app.chat.ChatDrafts
import io.kosmos.app.chat.ChatFileStore
import io.kosmos.app.chat.ChatPollers
import io.kosmos.app.push.FirebasePush
import io.kosmos.app.push.PushNotices
import io.kosmos.app.rooms.PressHold
import io.kosmos.app.rooms.RoomsHost
import io.kosmos.app.rooms.rememberRoomsPoller
import io.kosmos.app.rooms.roomsListShown
import io.kosmos.app.rooms.roomsPressClosesRoom
import io.kosmos.app.rooms.roomsPressReachesBoard
import io.kosmos.app.rooms.roomsPressStillOwes
import io.kosmos.app.rooms.roomsPushOpensBoard
import io.kosmos.app.rooms.roomsReloadUnderList
import io.kosmos.app.rooms.roomsShownOwesReload
import io.kosmos.app.rooms.roomsTabBarShown
import io.kosmos.app.shell.AppTabs
import io.kosmos.app.shell.KosmosTheme
import io.kosmos.app.shell.AppTextSize
import io.kosmos.app.shell.BoardTextSizeScript
import io.kosmos.app.shell.loadPxPages
import io.kosmos.app.shell.savePxPages
import io.kosmos.app.shell.LocalAppTextSize
import io.kosmos.app.shell.TextSizePanel
import io.kosmos.app.shell.BoardSessionScripts
import io.kosmos.app.shell.BoardDownloader
import io.kosmos.app.shell.BoardWebViewClient
import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.shell.rememberBoardChromeClient
import io.kosmos.app.signin.KeystoreSessionStore
import io.kosmos.app.signin.NativeSignIn
import io.kosmos.app.signin.NativeSignInScreen
import io.kosmos.app.sweep.SweepDots
import kotlin.coroutines.resume
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/**
 * kosmos#8046 slice 1 (hybrid shell): the native entry point. Mirrors iOS ContentView's minimal board host: one
 * WebView, mounted full screen, carrying the app's session into the page at document-start (BoardSessionScripts),
 * with the SweepDots loader over it until the first page settles and a native load-error fallback on failure. The
 * tab chrome, the first native screen (Agents) and the upgrade check layer on top of this in following increments.
 *
 * Checked on emulators and a phone, as android/evidence records; the unit tests cover the logic it calls.
 */
class MainActivity : ComponentActivity() {
    // kosmos#8046 native push: the latest tapped notification. A tap is an event, so each carries its own number and a
    // second tap on the same page still loads it.
    private var pushTap by mutableStateOf<PushTap?>(null)
    private var taps = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) {
            OldHandoffNonce.forget(this)
            tap(intent)
        } else {
            // Recreated (a text-size or language change, restore after the process was killed; a rotation and a
            // light/dark switch are handled in place since kosmos#11678, see the manifest): the tap was applied
            // when it came, so it is neither read again from the intent nor restored. Restoring it reopened its page over the Agents list on
            // every rotation, long after the person had closed it; the board's own state (and any page it was on) is
            // not kept across a recreation either, so the app opens as a launch does. Only the count is kept, so the
            // next tap still gets a new number.
            taps = savedInstanceState.getInt(KEY_TAPS)
        }
        setContent {
            AppTextSize { // kosmos#8046 text size: every native text at the app's own size (TextSizeLogic)
                KosmosTheme {   // kosmos#11225: light or dark with the phone, never the stock colours
                    Surface(modifier = Modifier.fillMaxSize()) {
                        BoardApp(pushTap)
                    }
                }
            }
        }
    }

    /** The chat's kept message readings go on the same signal that drops link pictures (ChatMarkdown.forget). */
    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        io.kosmos.app.board.ChatMarkdown.trimmed(level)
    }

    // kosmos#11678: a light/dark switch is handled in place (the manifest), so the bars are set again here.
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        NightBars.follow(this, newConfig)
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        tap(intent)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(KEY_TAPS, taps)
    }

    private fun tap(intent: android.content.Intent?) {
        PushNotices.openUrl(this, intent, getString(R.string.hostName))?.let { pushTap = PushTap(it, ++taps) }
    }

    private companion object {
        const val KEY_TAPS = "io.kosmos.app.push.TAPS"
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
 * finished sign-in is saved and handed to the board. The web sign-in page (the board host with no session, onWeb) is
 * kept for a step the native screen does not build, but no step goes there today (no step is a web page, Josh 12-02).
 */
@Composable
fun BoardApp(pushTap: PushTap? = null) {
    val context = LocalContext.current
    val coordinatorOrigin = remember { "https://" + context.getString(R.string.hostName) }
    val savedToken = remember { runCatching { KeystoreSessionStore(context).load() }.getOrNull() }
    var token by remember { mutableStateOf(savedToken) }
    val appSession = remember { io.kosmos.app.signin.AppSession.forApp(context) }
    // Saved, so a recreation (a text-size change) on the web sign-in page keeps it rather than putting the native
    // screen back (Raiden, #10290).
    // Defensive: NativeSignInScreen does not call onWeb today (no step is a web page), so nothing sets it.
    var skipNative by rememberSaveable { mutableStateOf(false) }
    // Saved so it stays in the same numbering as the taps, which are also kept across recreation (KEY_TAPS). The tap
    // itself is not restored (see onCreate: a recreation restores only the count), so after one there is no tap, this
    // records nothing until a new one comes, and every new tap is numbered above anything this holds. Keeping it
    // therefore changes no answer today; it matters only if a tap is ever restored again.
    var signedOutThrough by rememberSaveable { mutableStateOf(0) }
    if (token == null) SideEffect { pushTap?.let { if (it.seq > signedOutThrough) signedOutThrough = it.seq } }

    val screen = NativeSignIn.appScreen(token, webRoute = skipNative, savedAtStart = savedToken != null)
    if (screen !is NativeSignIn.AppScreen.Board) {
        NativeSignInScreen(
            origin = coordinatorOrigin,
            onSignedIn = { t ->
                // A sign-in may be another account: no chat or draft kept from the last one (kosmos#8046 chat).
                ChatPollers.clear()
                ChatDrafts.clear()
                ChatFileStore.forgetAll(context)   // kosmos#8046 slice E1: and no file kept from it (deleted off the main thread)
                // Not kept (the Keystore or the write refused): signed in for this launch only, and the next launch asks
                // again, as the iPhone does when its keychain refuses. Said in the log, never with the token.
                runCatching { KeystoreSessionStore(context).save(t) }
                    .onFailure { android.util.Log.w("Kosmos", "the session could not be kept: ${it.javaClass.simpleName}") }
                token = t
            },
            onWeb = { skipNative = true },
        )
    } else {
        // kosmos#8046 native push: register when the board is shown with a session (sign-in and each launch; a
        // recreation in the same process with the same session sends nothing, FirebasePush.start). The notification
        // ask is not here: it belongs on the Agents screen (PushLogic.offersAsk).
        LaunchedEffect(token) { token?.let { FirebasePush.start(context, it) } }
        // A chat open before a recreation comes back only when this activity started with a saved session
        // (NativeSignIn.appScreen).
        // kosmos#10662: a Kosmos+ page's sign-out (Sign out, a 401, Delete account) or sign-in, through the page bridge.
        // A sign-out ends the board and the native sign-in comes back; reload or relaunch reads the cleared store.
        BoardHost(session = token, pushTap = PushTap.forBoard(pushTap, token != null, signedOutThrough),
            restoreChat = screen.restoreChat,
            onPageSession = { m -> val next = appSession.take(m, token); if (next != token) token = next })
    }
}

@Composable
private fun BoardHost(session: String?, pushTap: PushTap?, restoreChat: Boolean,
                      onPageSession: (io.kosmos.app.shell.PageBridge.Message) -> Unit = {}) {
    // The bridge is installed once, in the WebView's factory: it calls the latest wiring.
    val pageSession by androidx.compose.runtime.rememberUpdatedState(onPageSession)
    // The board's start scripts, kept so a session change while this WebView lives (a Kosmos+ page signing in as another
    // account) puts the new session in them at once, as the iPhone's sessionChanged does; otherwise the next page would
    // be handed the old one back (iteration 3 review).
    var sessionScripts by remember { mutableStateOf<BoardSessionScripts?>(null) }
    LaunchedEffect(session, sessionScripts) { sessionScripts?.apply(session, io.kosmos.app.signin.AppSession.forgotten) }
    val context = LocalContext.current
    val coordinatorOrigin = remember { "https://" + context.getString(R.string.hostName) }
    val coordinatorHost = remember { context.getString(R.string.hostName) }
    // A tapped notification opens its board page; otherwise the launcher's page (kosmos#8046 native push).
    val boardUrl = remember {
        pushTap?.url ?: context.getString(R.string.launchUrl)
    }
    val firstTap = remember { pushTap?.seq }

    var webView by remember { mutableStateOf<WebView?>(null) }
    /** Counts board WebViews: a renderer that died moves it on, and a new WebView is built for the same page. */
    var webGeneration by remember { mutableIntStateOf(0) }
    /** When the board's renderer died, and whether the next WebView loads the board itself (ShellLoad.reloadsAfterRendererGone). */
    val rendererDeaths = remember { mutableListOf<Long>() }
    var loadOnBuild by remember { mutableStateOf(true) }
    // Whether the board WebView has a page to go back to (BoardWebViewClient.onHistory), for the Back key.
    var boardCanGoBack by remember { mutableStateOf(false) }
    // Launch tab: with Today off, AppTabs.keep opens on Agents (the tested rule). Tasks starts hidden until the
    // board's own flag turns it on (a later increment wires the read); false is the safe default.
    // Saveable: a recreation (a text-size change) keeps the tab the person was on (iteration 5 review); a rotation or
    // a light/dark switch keeps it anyway, being handled in place (kosmos#11678).
    var selected by rememberSaveable { mutableStateOf(AppTabs.keep(AppTabs.Tab.AGENTS, tasksTab = false)) }
    val textSize = LocalAppTextSize.current.factor // kosmos#8046 text size: board pages follow the same factor
    var textSizeScript by remember { mutableStateOf<BoardTextSizeScript?>(null) }
    val currentTextSize by rememberUpdatedState(textSize) // the WebView's client is made once; it reads the newest
    // kosmos#8046: the WebView's one chrome client. Attach: a board <input type=file> opens a picker. Text size (Liu
    // Kang's review of #10041 item 2): the after-load check a finish skipped (progress under 100) runs at 100.
    val chromeClient = rememberBoardChromeClient { p -> textSizeScript?.progressed(p, currentTextSize) }
    LaunchedEffect(textSize) { textSizeScript?.apply(textSize) }

    // kosmos#8046 slice 2: the native Agents list (agents/AgentsHost). The poller also holds the board WebView's load
    // state, so closing a page over the list, or the list coming up, clears its loader and error (Agents steps).
    val poller = rememberAgentsPoller(coordinatorHost)
    val tabState by poller.state.collectAsState()
    val agentsTab = selected == AppTabs.Tab.AGENTS
    val listShown = Agents.listShown(agentsTab, tabState)
    // kosmos#8046 rooms: the native Projects list and room (rooms/RoomsHost), for the Mac the board is on.
    val rooms = rememberRoomsPoller(session)
    val projectsTab = selected == AppTabs.Tab.PROJECTS
    val roomsList by rooms.list.collectAsState()
    val roomsBoardOver by rooms.boardOver.collectAsState()
    val roomsShown = roomsListShown(projectsTab, Agents.target(tabState), roomsList, roomsBoardOver)
    val roomsRoom by rooms.room.collectAsState()
    val nativeShown = listShown || roomsShown
    // The board page opened from Projects closed with a native list covering the WebView: it is moved off that page to
    // the board's Projects page. A room's page left under the list could mark posts seen the person never saw (the
    // board marks a visible room seen, and whether a hidden WebView reports hidden is not certain), and its load (a
    // spinner, or a failure for that page) is not the tab's: the fresh load replaces both.
    var roomsWasOver by remember { mutableStateOf(false) }
    var roomsReloadOwed by remember { mutableStateOf(false) }
    // A native list (Projects or Agents) first covering a room page the WebView is on owes it the same reload
    // (roomsShownOwesReload): a room the person opened on the board before the Projects list showed, then left by the
    // list coming up or by a press on Agents, which has no door script to move the board. webView.url, not the last
    // loaded page, follows the board's address (it shows a room through history.replaceState).
    var nativeWasShown by remember { mutableStateOf(false) }
    LaunchedEffect(nativeShown) {
        if (roomsShownOwesReload(nativeWasShown, nativeShown, webView?.url)) roomsReloadOwed = true
        nativeWasShown = nativeShown
    }
    // kosmos#10064 piece 4: a tab press that owes the move off a Projects page waits while the page it would act on is
    // on its way, and runs on the page that arrives (PressHold, whose orders of events are tested there; a late event
    // from a page's own navigation is not told apart). A held press is released by the failure itself (it runs on the
    // error page, where there is no door, so the reload stays owed); the error pane's Retry is a page asked for like
    // any other (askedFor), so a press made during it waits for the retried page.
    var pressHold by remember { mutableStateOf(PressHold.State()) }
    // The released press's door retries (runHeldPress); a new page asked for, or a newer press, stops them.
    val heldJob = remember { arrayOfNulls<Job>(1) }   // read by no composition, so not state
    /** Our own loadUrl, as PressHold sees it: the held press and its retries end, a new page is on its way. */
    fun askedFor(reload: Boolean = false) { heldJob[0]?.cancel(); pressHold = PressHold.requested(reload) }
    // Keyed on roomsReloadOwed too: a tab press the board refused owes it again from its answer (roomsPressStillOwes).
    LaunchedEffect(roomsBoardOver, nativeShown, roomsReloadOwed) {
        if (roomsWasOver && !roomsBoardOver) roomsReloadOwed = true
        roomsWasOver = roomsBoardOver
        if (roomsReloadUnderList(roomsReloadOwed, roomsBoardOver, covered = nativeShown)) {
            val url = Agents.target(tabState)?.let { Rooms.boardPage(it, coordinatorHost) }
            webView?.let { w -> url?.let { poller.loadStarted(); askedFor(reload = true); w.loadUrl(it); roomsReloadOwed = false } }
        }
    }

    /** A tab's press into the board's door; when it closed a Projects page ([owed]), a refusal owes the reload. */
    fun runPress(tab: AppTabs.Tab, owed: Boolean) {
        val js = AppTabs.pressScript(tab) ?: return
        val w = webView ?: return
        w.evaluateJavascript(js) { r -> if (owed && roomsPressStillOwes(r)) roomsReloadOwed = true }
    }
    // A released press asks the door again while the arrived board has yet to set it up (PressHold.afterHeldRun), in a
    // scope of its own: the release effect restarts as it clears the hold. It gives up once the person has moved on.
    val heldScope = rememberCoroutineScope()
    // kosmos#10666: a board page's download, fetched through the computer's session and handed to an app on the phone.
    val downloadScope = rememberCoroutineScope()
    val downloadLifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current
    val downloadSession by androidx.compose.runtime.rememberUpdatedState(session)
    val downloader = remember(downloadScope) {
        BoardDownloader(context, coordinatorHost, downloadScope,
            foreground = { downloadLifecycle.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED) },
            session = { downloadSession })
    }
    /** The page moved on by itself while a released press was asking its door: hold the press for the page coming. */
    fun rehold(tab: AppTabs.Tab) { PressHold.reheld(pressHold, selected, tab)?.let { pressHold = it } }
    fun runHeldPress(tab: AppTabs.Tab, owesOnRefusal: Boolean) {
        val js = AppTabs.pressScript(tab) ?: return
        heldJob[0]?.cancel()
        heldJob[0] = heldScope.launch {
            for (attempt in 0 until PressHold.doorTries) {
                if (attempt > 0) delay(PressHold.doorRetryMs)
                if (!PressHold.stillMine(pressHold, selected, tab)) { rehold(tab); return@launch }
                val w = webView ?: return@launch
                // The WebView drops the callback when the page navigates: unanswered in time (null), see afterAnswer.
                val r = withTimeoutOrNull(PressHold.doorAnswerMs) {
                    suspendCancellableCoroutine<String?> { c -> w.evaluateJavascript(js) { c.resume(it) } }
                }
                val answer = r?.let { AppTabs.answer(it.removeSurrounding("\""), null) }
                when (PressHold.afterAnswer(pressHold, selected, tab, answer, attempt)) {
                    PressHold.HeldRun.PAID -> { roomsReloadOwed = false; return@launch }
                    PressHold.HeldRun.RETRY -> Unit
                    PressHold.HeldRun.REHOLD -> { rehold(tab); return@launch }
                    PressHold.HeldRun.DROP -> return@launch
                    PressHold.HeldRun.OWED -> { if (owesOnRefusal) roomsReloadOwed = true; return@launch }
                }
            }
        }
    }
    /**
     * The board's side of a tab press (kosmos#10064 piece 4). Transitional: until the native per-tab screens land, a tab
     * drives the board's section through its JS door (AppTabs.pressScript); Agents has none. Not into the gate's
     * sign-in page the Projects hand-back put there (roomsPressReachesBoard).
     */
    fun pressTheBoard(tab: AppTabs.Tab, reachesBoard: Boolean) {
        if (reachesBoard && roomsPressReachesBoard(tab, roomsList) && AppTabs.pressScript(tab) != null && webView != null) {
            val owed = PressHold.owed(pressHold, roomsReloadOwed, roomsWasOver)
            // The press moves the board off the page it closed, if the door opens; otherwise the reload is owed. With
            // the page still on its way it waits for the page that arrives.
            val press = PressHold.pressed(pressHold, tab, owed)
            pressHold = press.state
            heldJob[0]?.cancel()   // a newer press decides what is owed; an older press's retries stop
            // Run at once while still held (the held tab pressed again with the page on its way): its answer is the
            // replaced page's, so it decides nothing; the held run on the arrived page does.
            press.runNow?.let { runPress(it, owed && press.state.held == null) }
            roomsWasOver = false; roomsReloadOwed = press.oweReload
        } else if (pressHold.held != null) {
            heldJob[0]?.cancel()
            val press = PressHold.passedBy(pressHold)
            pressHold = press.state
            if (press.oweReload) roomsReloadOwed = true
        }
    }
    LaunchedEffect(pressHold) {
        val (next, release) = PressHold.release(pressHold, selected) ?: return@LaunchedEffect
        pressHold = next
        when (release) {
            is PressHold.Release.Run -> runHeldPress(release.tab, release.owesOnRefusal)
            PressHold.Release.OweReload -> roomsReloadOwed = true
        }
    }

    fun applyEffect(effect: Agents.Effect) {
        when (effect) {
            is Agents.Effect.LoadBoard -> webView?.let { askedFor(); it.loadUrl(effect.url) }
        }
    }

    // kosmos#8046 native push: the app opened on a tapped notification's page shows it, never the list over it
    // (Agents.pushOpened).
    LaunchedEffect(Unit) { if (firstTap != null) poller.pushOpened(agentsTab) }

    // A notification tapped while the app is already open: load its page in the same WebView, in view and without the
    // error pane of an earlier page (Agents.pushTapped).
    // On Projects the native rooms list may cover the WebView too: the page opens as a board page over that tab
    // (roomsPushOpensBoard). The app opened on a tap needs no such step: it always launches on Agents.
    LaunchedEffect(pushTap) {
        val t = pushTap ?: return@LaunchedEffect
        if (t.loadsOver(firstTap)) {
            poller.pushTapped(t.url, agentsTab)?.let { applyEffect(it) }
            if (roomsPushOpensBoard(projectsTab, webViewReady = webView != null)) rooms.openBoard()
        }
    }

    Scaffold(
        topBar = { if (selected == AppTabs.Tab.SETTINGS) TextSizePanel(Modifier.statusBarsPadding()) }, // kosmos#8046 text size
        bottomBar = bottomBar@{
            // None under the native chat, as on the iPhone (#7847, Agents.tabBarShown): Back leaves it.
            if (!Agents.tabBarShown(agentsTab, tabState)) return@bottomBar
            // Nor under an open room (kosmos#10064 piece 4, as the iPhone's RoomView): Back leaves it.
            if (!roomsTabBarShown(projectsTab, Agents.target(tabState), roomsList, roomsBoardOver, roomsRoom)) return@bottomBar
            BoardTabBar(selected = selected, tasksTab = false) { tab ->
                // Projects pressed while on it: back to the list, as the iPhone's tab press pops to its root (a drawn room
                // has no tab bar, so this is for a room open but not drawn yet; Back leaves a drawn one).
                // A board page over a room closes back to that room (as Close and Back do), not past it to the list.
                if (roomsPressClosesRoom(tab, selected, roomsBoardOver)) rooms.back()
                selected = tab
                // A tab press closes a board page opened over the tabs (the iPhone's Close presses the tab underneath).
                val reachesBoard = Agents.tabPressReachesBoard(tabState)
                if (tabState.boardOver) poller.closeBoard(agentsTab = tab == AppTabs.Tab.AGENTS)
                rooms.closeBoard()   // likewise the board page opened from the Projects list or a room
                // The full native-screen + PressTracker lifecycle is a following increment.
                pressTheBoard(tab, reachesBoard)
            }
        },
    ) { innerPadding ->
        // Consumed as well as padded, so a screen inside that pads for the bars or the keyboard itself (the native chat,
        // kosmos#8046; the room's box) does not count the status bar, the tab bar and the navigation bar a second time.
        // The chat's keyboard hold takes this window as edge to edge only from Android 15: an enableEdgeToEdge for
        // earlier versions would need ChatScreen.KeyboardLeftToTheChat changed with it.
        Column(modifier = Modifier.fillMaxSize().padding(innerPadding).consumeWindowInsets(innerPadding)) {
            if ((tabState.boardOver && agentsTab) || (roomsBoardOver && projectsTab)) {
                // The board page over the Agents or Projects tab, with Close back to the list (ContentView.boardPage).
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { if (projectsTab) rooms.closeBoard() else poller.closeBoard(agentsTab = true) }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Close", modifier = Modifier.semantics { contentDescription = "Close this page" })
                    }
                }
            }
            androidx.compose.foundation.layout.Box(modifier = Modifier.fillMaxWidth().weight(1f)) {
                androidx.compose.runtime.key(webGeneration) { AndroidView(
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
                                onLoadFailure = { f, _ -> poller.loadFailed(f); pressHold = PressHold.failed(pressHold) },
                                onMainFrameFinished = { poller.loadFinished(); textSizeScript?.afterLoad(currentTextSize) },
                                // Before onMainFrameFinished, in the same onPageFinished: the address the page settled on.
                                onPageUrl = { url, failed ->
                                    poller.pageSettled(url, failed)
                                    pressHold = PressHold.finished(pressHold, PressHold.isFrontDoor(url, coordinatorHost), failed)
                                },
                                onMainFrameStarted = { url -> pressHold = PressHold.started(pressHold); textSizeScript?.started(url, currentTextSize) },
                                onMainFrameNotOk = { url -> textSizeScript?.mainFrameNotOk(url) },
                                onHistory = { boardCanGoBack = webView?.canGoBack() == true },
                                onRendererGone = {
                                    val now = android.os.SystemClock.elapsedRealtime()
                                    rendererDeaths.removeAll { now - it >= 60_000L }   // only the last minute counts
                                    rendererDeaths.add(now)
                                    loadOnBuild = ShellLoad.reloadsAfterRendererGone(rendererDeaths, now)
                                    if (loadOnBuild) poller.loadStarted() else poller.loadFailed(ShellLoad.LoadFailure.OTHER)
                                    webGeneration++
                                },
                            )
                            webChromeClient = chromeClient
                            val page = this
                            setDownloadListener { url, _, disposition, mimetype, length -> downloader.start(url, disposition, mimetype, length, page.url) }
                            // Arm the document-start session hand-over BEFORE the first load, so it runs before restore().
                            // With the sessions signed out this launch, so a copy the page kept is removed before it can
                            // be handed back (kosmos#10662, the iPhone's forget).
                            sessionScripts = BoardSessionScripts(this, coordinatorOrigin)
                                .also { it.apply(session, io.kosmos.app.signin.AppSession.forgotten) }
                            // kosmos#10663: the page bridge on the coordinator's origin, so its pages know they are inside
                            // the app (no purchase offered there) and can say when the person signs in or out (#10662).
                            io.kosmos.app.shell.PageBridge.install(this, coordinatorOrigin, onMessage = { pageSession(it) })
                            textSizeScript = BoardTextSizeScript(
                                this, coordinatorOrigin,
                                rememberedPx = loadPxPages(ctx), savePx = { pages -> savePxPages(ctx, pages) },
                            ).also { it.apply(textSize) }
                            // Not through PressHold.requested: the first load has no earlier load whose finish could come late.
                            if (loadOnBuild) loadUrl(boardUrl)
                        }
                    },
                    // Hidden (not removed, so the board keeps its page and session) while the native list covers it, so
                    // it takes no touches meant for the list.
                    //
                    // The window's keyboard mode after a native chat needs no visibility change: the manifest declares
                    // adjustResize, which ChatScreen.KeyboardLeftToTheChat reads as the original and puts back when the
                    // chat closes (EdgeToEdgeGuardTest pins the declaration).
                    update = { it.visibility = if (nativeShown) View.INVISIBLE else View.VISIBLE },
                    // A recreation (a text-size or language change; not a rotation or a light/dark switch,
                    // kosmos#11678) or a sign-out ends this WebView:
                    // its renderer and scripts go with it rather than waiting for a collection (iteration 2 review).
                    onRelease = { w ->
                        if (webView === w) webView = null
                        w.stopLoading()
                        w.webViewClient = android.webkit.WebViewClient()
                        w.webChromeClient = null
                        w.setDownloadListener(null)
                        w.destroy()
                    },
                ) }
                // Back on a board page goes back a page, as a browser does, while there is one to go back to; with none
                // it leaves the app as before. The native screens' own Back (AgentsHost, RoomsHost, composed below)
                // comes first whenever they cover the board.
                androidx.activity.compose.BackHandler(enabled = !nativeShown && boardCanGoBack && tabState.load.failure == null) {
                    webView?.goBack()
                }

                if (!nativeShown && tabState.load.loading && tabState.load.failure == null) {
                    AndroidView(modifier = Modifier.align(Alignment.Center), factory = { ctx -> SweepDots(ctx) })
                }

                if (!nativeShown) tabState.load.failure?.let { f ->
                    BoardErrorPane(
                        failure = f,
                        onRetry = {
                            loadOnBuild = true   // a later rebuild loads the board again (post-cap review)
                            poller.loadStarted()
                            webView?.let { w ->
                                // A reload() with no page committed starts nothing, so with none the board's home is
                                // loaded instead (ShellLoad.retryAction), and it is a page asked for either way.
                                askedFor()
                                when (val a = ShellLoad.retryAction(null, w.url, boardUrl)) {
                                    is ShellLoad.RetryAction.Load -> w.loadUrl(a.url)
                                    ShellLoad.RetryAction.Reload -> w.reload()
                                }
                            }
                        },
                    )
                }

                AgentsHost(poller = poller, state = tabState, agentsTab = agentsTab, onEffect = { applyEffect(it) },
                    restoreChat = restoreChat)
                RoomsHost(
                    poller = rooms, projectsTab = projectsTab, mac = Agents.target(tabState), coordinatorHost = coordinatorHost,
                    onLoadBoard = { url -> webView?.let { poller.loadStarted(); askedFor(); it.loadUrl(url); true } ?: false },
                    // kosmos#10064: a needs-you row's Answer or Open, as a tapped Agents row (agreed with Sub-Zero). Not
                    // while the Agents list has no Mac or a board page is over it (the chat would not show), nor for an
                    // agent that list does not have (the iPhone's store.agent(session) == nil): the room opens its
                    // board page instead.
                    onOpenAgent = { session ->
                        if (tabState.listMac == null || tabState.boardOver || tabState.feed.agents.none { it.session == session }) false
                        else { selected = AppTabs.Tab.AGENTS; poller.rowTapped(session)?.let { applyEffect(it) }; true }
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
    // Opaque: the WebView stays under it and may draw its own error page (iteration 5 review).
    androidx.compose.foundation.layout.BoxWithConstraints(
        Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)
    ) {
        val screen = maxHeight
        Column(
            modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
                .heightIn(min = screen).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
        ) {
            Text(text = title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
            Text(text = message, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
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
