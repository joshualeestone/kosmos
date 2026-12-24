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
import androidx.compose.ui.platform.LocalView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.GifPreviewer
import io.kosmos.app.board.Gifs
import io.kosmos.app.board.UrlBoardNet
import io.kosmos.app.push.PushLogic
import io.kosmos.app.push.PushNotices
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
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
fun rememberChatPoller(mac: String, session: String): ChatPoller {
    // reopen() runs in composition on purpose: it must clear a flag left from last time BEFORE the host first reads the
    // state, or the hand-back below fires on it. It runs once per opening, not on every recomposition, and not on a
    // recreation of the activity with the chat still open (a text-size change; kosmos#10334), which keeps the earlier
    // pages, the reader's place and an armed choice, as the iPhone's view outlives a rotation. A signed-out flag is kept
    // too: the hand-back follows from it, or, if the read loop has cleared it first, at the next read that finds the
    // session ended. After the process ended in the background the poller is a new one (ChatPollers starts empty),
    // whose opening is not the one saved, so it is opened as new.
    val poller = remember(mac, session) { ChatPollers.get(mac, session) }
    rememberChatOpening(mac, session, poller = poller)
    return poller
}

/** Whether a restored opening id is this poller's current one: only then is the screen a recreation of it. */
internal fun isRecreation(saved: String, current: String): Boolean = saved.isNotEmpty() && saved == current

/** kosmos#10334: [poller] is opened ([ChatPoller.reopen]) unless the activity was recreated with this same opening on
 *  screen: the opening's id ([ChatPoller.State.chatOpening]) is saved with the screen, and only a restore that brings back
 *  the poller's own current id is a recreation. So a saved value left unused (a restored chat that was not drawn) never
 *  passes for another chat's, nor for a poller made again after the process ended; and the Agents host opens a
 *  chat's poller anew whenever that chat stops being the open one (AgentsHost), so the leftover cannot match it either. */
@Composable
internal fun rememberChatOpening(vararg keys: Any?, poller: ChatPoller) {
    val saved = androidx.compose.runtime.saveable.rememberSaveable(*keys,
        saver = androidx.compose.runtime.saveable.Saver<Array<String>, String>(save = { it[0] }, restore = { arrayOf(it) })) { arrayOf("") }
    remember(poller) {
        if (!isRecreation(saved[0], poller.state.value.chatOpening)) poller.reopen()
        saved[0] = poller.state.value.chatOpening
    }
}

/** One poller per Mac and agent for the app's process, so a reopening, or a rotation, keeps the conversation and
 *  the phone-sent messages, a failed one included, as BoardClient keeps them on the iPhone. [clear] goes with drafts. */
object ChatPollers {
    private val pollers = HashMap<String, ChatPoller>()
    /** Keyed by the poller itself, not its Mac and agent: after [clear], a poller still held by an open chat is not the
     *  new one for its key, and its taps must never run in the new one's scope. */
    private val scopes = java.util.IdentityHashMap<ChatPoller, kotlinx.coroutines.CoroutineScope>()
    private val dead = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Job().apply { cancel() })
    fun get(mac: String, session: String): ChatPoller = pollers.getOrPut(chatKey(mac, session)) { makeChatPoller(mac, session) }
    /** The chat's poller if one is kept, without making one. */
    fun existing(mac: String, session: String): ChatPoller? = pollers[chatKey(mac, session)]
    /** Where a poller's sends and retries run: lives as the poller does, so leaving the chat or rotating never cancels a
     *  send in flight (BoardClient owns them on the iPhone, not the view). */
    fun scope(poller: ChatPoller): kotlinx.coroutines.CoroutineScope =
        // A poller dropped by clear() (an account change) gets a cancelled scope: its sends do not go out at all.
        if (pollers[chatKey(poller.mac, poller.session)] !== poller) dead
        else scopes.getOrPut(poller) { kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Main.immediate) }
    fun clear() {
        scopes.values.forEach { it.cancel() }
        scopes.clear(); pollers.clear()
        ChatOpeners.clear()
        io.kosmos.app.board.ChatMarkdown.forget()
    }
}

/** A chat's file opener and its scope, kept across a recreation of the activity and ended when the chat closes, another
 *  chat takes its place, or the account changes ([ChatPollers.clear]). Keyed by the poller itself, as [ChatPollers]
 *  scopes. Main thread only. */
internal object ChatOpeners {
    class Kept(val scope: kotlinx.coroutines.CoroutineScope) {
        /** The composition on screen sets this; a composition that left sets false until the next one sets it again. */
        @Volatile var foreground: () -> Boolean = { false }
        lateinit var opener: ChatFileOpener
    }
    private val kept = java.util.IdentityHashMap<ChatPoller, Pair<String, Kept>>()
    fun get(poller: ChatPoller, mac: String, make: (kotlinx.coroutines.CoroutineScope, () -> Boolean) -> ChatFileOpener): Kept {
        kept[poller]?.let { (m, k) -> if (m == mac && k.scope.coroutineContext[kotlinx.coroutines.Job]?.isActive == true) return k }
        drop(poller, null)
        val k = Kept(kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Main.immediate))
        k.opener = make(k.scope) { k.foreground() }
        kept[poller] = mac to k
        return k
    }
    /** Ends [poller]'s opener (for [mac] only, when given): its fetch stops and nothing is handed over. */
    fun drop(poller: ChatPoller, mac: String?) {
        val (m, k) = kept[poller] ?: return
        if (mac != null && m != mac) return
        k.scope.cancel(); kept.remove(poller)
    }
    fun clear() { kept.values.forEach { it.second.scope.cancel() }; kept.clear() }
}

private tailrec fun android.content.Context.findHostActivity(): android.app.Activity? = when (this) {
    is android.app.Activity -> this
    is android.content.ContextWrapper -> baseContext.findHostActivity()
    else -> null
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
 * kosmos#8046 slice F: this chat's own replies and needs-you get no notification while it shows with the app in front
 * (ChatView's onAppear and onDisappear). The chat is composed only while the Agents list shows it (AgentsHost), so composed
 * and started is on screen. It reads the lifecycle itself, so ChatOnScreenTest stops and starts a real activity: on
 * Android a data push also arrives in the background, where the chat must not be on screen.
 * Cleared only if it is still this chat's ([PushLogic.afterClose]): defensive for one host, since Compose disposes the old
 * effect before it runs the new one, and it holds if anything else ever sets the value.
 */
@Composable
internal fun ChatOnScreen(mac: String, session: String) {
    val owner = LocalLifecycleOwner.current
    var front by remember(owner) { mutableStateOf(owner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) }
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START) front = true
            if (event == Lifecycle.Event.ON_STOP) front = false
        }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    DisposableEffect(mac, session, front) {
        val open = PushLogic.onScreen(mac, session, front)
        if (open != null) PushNotices.chatOnScreen = open
        onDispose { PushNotices.chatOnScreen = PushLogic.afterClose(PushNotices.chatOnScreen, open) }
    }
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
    /** kosmos#8046 slice D: the agent's list row, for the header's status and the working line. */
    agent: io.kosmos.app.board.Agents.Agent? = null,
    waiting: Boolean = false,
    approval: Boolean = false,
    /** kosmos#11485: the top bar's bell; null draws none. */
    mute: ChatMute? = null,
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
    ChatOnScreen(poller.mac, poller.session)

    val mac = poller.mac
    var draft by remember(poller) { mutableStateOf(ChatDrafts.get(mac, poller.session)) }
    BackHandler(onBack = onClose)
    val state by poller.state.collectAsState()
    val view = LocalView.current   // kosmos#8046 item 10: the chat's haptics (ChatHaptics), through the phone's touch feedback setting
    LaunchedEffect(poller) {
        ChatHaptics.watchFailures(view, poller.state.map { it.pending }.distinctUntilChanged()) {
            lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        }
    }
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
    val activity = LocalContext.current.findHostActivity()
    // Its own scope per chat, ended when the chat closes or another agent's chat takes its place, so a fetch
    // for one chat is never handed over in the next. A recreation (a text-size change) is not a close: the
    // opener and its scope are kept across it (ChatOpeners), so a file on its way still opens (shell-to-main review).
    val kept = remember(poller, mac) {
        ChatOpeners.get(poller, mac) { scope, isForeground ->
            ChatFileOpener(
                context, mac,
                // Only the blocking cookie read is in the try, so cancellation is never what it catches.
                cookie = { withContext(Dispatchers.IO) { runCatching { Agents.macCookie(CookieManager.getInstance().getCookie(mac)) }.getOrNull() } },
                scope = scope,
                stillCurrent = { ChatPollers.scope(poller).coroutineContext[kotlinx.coroutines.Job]?.isActive != false },
                foreground = isForeground,
            )
        }
    }
    // The kept opener asks this composition's lifecycle (the activity on screen now, never one a recreation replaced).
    kept.foreground = { lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) }
    DisposableEffect(kept) {
        onDispose {
            kept.foreground = { false }
            if (activity?.isChangingConfigurations != true) ChatOpeners.drop(poller, mac)
        }
    }
    val files = kept.opener
    val openScope = remember(poller, mac) { kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Main.immediate) }
    DisposableEffect(openScope) { onDispose { openScope.cancel() } }
    // kosmos#8046 (audit item 1): the link preview cards' pictures, in the same scope (they go when the chat closes, as
    // the iPhone's releasePreviewImages), dropped on a low-memory signal (its memory warning).
    val previews = remember(poller, mac) {
        val net = UrlBoardNet()
        linkPreviewPictures(
            mac,
            cookie = { withContext(Dispatchers.IO) { runCatching { Agents.macCookie(CookieManager.getInstance().getCookie(mac)) }.getOrNull() } },
            scope = openScope,
            fetch = { request, cap -> net.fetchBytes(request, cap) },
        )
    }
    DropPicturesOnLowMemory(previews)
    // kosmos#11478: this chat's /giphy preview, in the chat's own scope (it goes when the chat closes or another agent's
    // takes its place, as the desktop's does). Search, picture and copy all go through this Mac's board.
    val gif = remember(poller, mac) {
        val net = UrlBoardNet()
        GifPreviewer<android.graphics.drawable.Drawable>(
            mac, Gifs.Scope.AGENT, poller.session,
            cookie = { withContext(Dispatchers.IO) { runCatching { Agents.macCookie(CookieManager.getInstance().getCookie(mac)) }.getOrNull() } },
            ask = { r -> withContext(Dispatchers.IO) { net.send(r) } },
            fetch = { r -> withContext(Dispatchers.IO) { net.fetchBytes(r, Gifs.pictureMaxBytes) } },
            decode = { bytes -> decodeGif(bytes) },
            runIn = openScope,
        )
    }
    KeepGifPreview(gif, "chat|$mac|${poller.session}")
    ChatScreen(
        name = name, state = state, draft = draft, chatKey = poller,   // one dictation per Mac and session
        onDraft = { draft = it; ChatDrafts.put(mac, poller.session, it); poller.clearNote() },
        // In the poller's own scope: the screen's await may be cancelled (closed, a recreation), the send is not.
        onSend = { text, replyTo ->
            val scope = ChatPollers.scope(poller)
            // A chat left open across clear() (an account change) sends nothing: false puts the words back in the box.
            ChatHaptics.sending(view) {
                if (scope.coroutineContext[kotlinx.coroutines.Job]?.isActive == false) false
                else scope.async { poller.send(text, replyTo) }.await()
            }
        },
        onRetryPending = { id -> ChatPollers.scope(poller).launch { poller.retryPending(id) } },
        onSendAsNew = { id -> ChatPollers.scope(poller).launch { poller.retryPending(id, dropReply = true) } },
        // In the poller's own scope, as a send: a reaction in the air goes on if the chat closes.
        onReact = { emoji, at -> ChatPollers.scope(poller).launch { poller.react(emoji, at) } },
        // kosmos#8046 slice I: a pull's read, marked seen as the loop's are (a new message it brings is the reader's).
        // In the poller's own scope, as a send: the screen's wait may be cancelled (closed, a recreation, a search word typed),
        // the read is not, so a message it shows is marked seen too.
        onPull = { ChatPollers.scope(poller).async { poller.readOnce(markSeen = true) }.await() },
        onRetryRow = { row -> ChatPollers.scope(poller).launch { ChatHaptics.retryRow(view, poller, row) } },
        // In the poller's own scope, as a send: closing the chat does not cut a page off mid-read (its answer is then
        // dropped by the reopen). The screen calls it only once settled and with the top on screen.
        onEarlier = { ChatPollers.scope(poller).launch { poller.loadEarlier(settled = true, topVisible = true) } },
        onRetryEarlier = { poller.retryEarlier() },
        onDelete = { poller.delete(it) },
        // In the poller's own scope, as a send: a press goes on if the chat closes meanwhile.
        onPress = { option, choices -> ChatPollers.scope(poller).launch { ChatHaptics.press(view, poller, option, choices, macName) } },
        onAnswer = { rowId, words -> ChatPollers.scope(poller).launch { ChatHaptics.answer(view, poller, rowId, words) } },
        onHoldForPress = { poller.holdForPress() }, clock = poller::clock,
        onOpenBoard = onOpenBoard, onBack = onClose, currentDraft = { draft }, now = now,
        macName = macName, agentRunning = agentRunning, agent = agent, session = poller.session, waiting = waiting, approval = approval, mute = mute,
        files = files, previews = previews,
        gif = gif,
        // The bubble stands at the tap or the preview keeps the GIF (ChatPoller.queue); the post then runs in the poller's
        // own scope, as a typed send, so it goes on if the chat closes meanwhile. A chat left open across clear() (an
        // account change) takes nothing.
        onSendGif = { id, text ->
            val scope = ChatPollers.scope(poller)
            val alive = scope.coroutineContext[kotlinx.coroutines.Job]?.isActive != false
            val queued = if (alive) poller.queue(text, attachments = listOf(id)) else null
            if (queued == null) ChatHaptics.failed(view)
            else { ChatHaptics.sent(view); scope.launch { poller.deliverQueued(queued) } }
            Gifs.chatRefusal(alive, queued != null, poller.state.value.pressing)
        },
        modifier = modifier,
    )
}
