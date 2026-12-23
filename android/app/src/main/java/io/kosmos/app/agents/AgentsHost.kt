package io.kosmos.app.agents

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.webkit.CookieManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.AgentsPoller
import io.kosmos.app.board.Chat
import io.kosmos.app.board.UrlBoardNet
import io.kosmos.app.chat.ChatHost
import io.kosmos.app.chat.ChatMute
import io.kosmos.app.chat.rememberChatPoller
import io.kosmos.app.push.FirebasePush
import io.kosmos.app.push.NotifyAskStore
import io.kosmos.app.push.PushLogic
import io.kosmos.app.push.PushNotices
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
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
        cookie = { m -> withContext(Dispatchers.IO) { Agents.macCookie(CookieManager.getInstance().getCookie(m)) } },
    )
}

/**
 * kosmos#8046 slice 2: the Agents tab over the board WebView. Runs the read loop while [Agents.polls], lets Android
 * Back close a board page opened over the list, decodes the pictures off the main thread, and draws the list when
 * [Agents.listShown], or the native chat in its place when [Agents.chatShown] (kosmos#8046 slice 3).
 * Always composed, list or not, because the
 * loop reads before any list is shown. [onEffect] applies a step's effect to the WebView. Its decisions are Agents
 * steps (unit-tested); this is lifecycle wiring, verified on a device. [restoreChat] false: a chat saved before a
 * recreation is not put back (the activity started at a sign-in, so the saved chat may be another account's).
 */
@Composable
fun AgentsHost(
    poller: AgentsPoller,
    state: Agents.TabState,
    agentsTab: Boolean,
    onEffect: (Agents.Effect) -> Unit,
    restoreChat: Boolean,
    modifier: Modifier = Modifier,
) {
    var runs by remember { mutableIntStateOf(0) }   // Try again starts a new run
    // kosmos#11485: a mute save runs here, not in the chat, so closing the chat does not cancel it.
    val muteScope = rememberCoroutineScope()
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

    // kosmos#8046: the open chat outlives a recreation (a text-size change, the process ended in the background).
    // The poller is made afresh then (rememberAgentsPoller, a plain remember), so the chat is saved here and put back
    // into the new poller once, during composition, before the effect below can write the saved value over. The effect
    // saves the poller's own state, not this composition's [state] (collected before the chat came back), so its
    // first run saves the restored chat rather than null.
    var savedChat by rememberSaveable(stateSaver = Saver<Agents.OpenChat?, List<String>>(
        save = { Agents.savedChat(it) }, restore = { Agents.chatFromSaved(it) },
    )) { mutableStateOf<Agents.OpenChat?>(null) }
    // Safe in any order with BoardHost's notification-tap effect: a recreation reads no tap, and a pushOpened that ran
    // first leaves a board page over the tab, which chatRestored refuses. Running it twice changes nothing (it refuses
    // over a chat already open), and the parent reads the change through collectAsState, a frame later.
    remember(poller) { if (restoreChat) poller.restoreChat(savedChat) }
    // kosmos#10334: the chat that was open (the restored one, after a recreation), whose poller is opened anew when it
    // stops being the open chat: refused on restore, closed by a notification tap or another Mac's list before it was
    // drawn, or closed by the person. Its opening id, saved with the screen, may be left unused in the saved state, and
    // must never pass for a recreation when that chat is opened again. A recreation keeps the chat open, so it reopens
    // nothing. Only a poller already kept is opened anew (a chat with none starts as an opening anyway). A chat left open
    // under another tab (a board page clears the chat, so not under one) is not drawn, so a recreation there saves no
    // opening and it opens at the newest message when drawn again: as before kosmos#10334, about the chat on screen.
    // Seeded with the saved chat even when it is not put back (a sign-in), so its kept poller is opened anew too.
    val chatWas = remember(poller) { arrayOf(savedChat) }
    LaunchedEffect(state.chat) {
        val now = poller.state.value.chat
        chatLeft(chatWas[0], now)?.let { io.kosmos.app.chat.ChatPollers.existing(it.mac, it.session)?.reopen() }
        chatWas[0] = now
        savedChat = now
    }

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

    // Outside the list's `if`, so Android's answer still arrives (and the settings fallback still runs) when a board page or
    // another tab covers the list while its box is up.
    val notifyAsk = rememberNotifyAsk(agentsCurrent = Agents.agentsCurrent(state.feed))
    // Outside the branch below, so the list keeps its scroll place across a chat or a board page over it; keyed on the
    // list's Mac, so another Mac's list, or the same Mac's after a hand-back (listMac null, then back), starts at its top.
    val listState = key(state.listMac) { rememberLazyListState() }
    val chat = Agents.chatShown(state)
    // Both: listShown says the Agents tab and its list are up; chatShown, that the chat is for that list's Mac.
    if (Agents.listShown(agentsTab, state) && chat != null) {
        // kosmos#8046: a tapped agent's native chat, over the list (which goes on reading under it, Agents.polls, as the
        // iPhone's list does). Its row gives the name and whether the agent runs, kept current by those reads, so the
        // chat says what the row says; a session gone from the list keeps its name as the session's.
        val agent = state.feed.agents.firstOrNull { it.session == chat.session }
        val chatPoller = rememberChatPoller(chat.mac, chat.session)
        ChatHost(
            poller = chatPoller,
            name = agent?.name ?: chat.session,
            onOpenBoard = { poller.chatHandedBack(chat.session)?.let(onEffect) },
            onClose = { poller.closeChat() },
            // A session gone from the list is not running as far as the app knows: a failed send says so.
            agentRunning = Agents.runningForChat(agent),
            agent = agent,
            // kosmos#8952: whether it waits on the person, and on a permission prompt, so a question or permission with no
            // buttons says where to answer (Chat.askingNow). A session gone from the list waits on nothing.
            waiting = agent?.let(Chat::waitsOnAnswer) == true,
            approval = agent?.awaitingApproval == true,
            // kosmos#11485: the bell saves through the list's poller, in the host's scope, so a save goes on if the chat
            // closes; a session gone from the list has nothing to save against.
            mute = agent?.let {
                ChatMute(
                    muted = Agents.isMuted(state, it.session),
                    saving = it.session in state.muting,
                    note = state.muteNote?.takeIf { n -> n.session == it.session }?.words,
                    onToggle = { muteScope.launch { poller.toggleMute(it.session) } },
                    onDismissNote = { poller.dismissMuteNote() },
                )
            },
            modifier = modifier,
        )
    } else if (Agents.listShown(agentsTab, state)) {
        AgentsScreen(
            feed = state.feed,
            images = state.feed.agents.mapNotNull { a ->
                images[a.session]?.second?.takeIf { Agents.pictureShown(a, state.pictures[a.session]) != null }?.let { a.session to it }
            }.toMap(),
            onOpen = { agent -> poller.rowTapped(agent.session)?.let(onEffect) },
            onRetry = { runs++ },
            modifier = modifier,
            notifyAsk = notifyAsk,
            listState = listState,
            muted = state.feed.agents.filter { Agents.isMuted(state, it.session) }.map { it.session }.toSet(),
            muteNote = state.muteNote?.let { n ->
                (state.feed.agents.firstOrNull { it.session == n.session }?.name ?: n.session) + ": " + n.words
            },
            onDismissMuteNote = { poller.dismissMuteNote() },
        )
    }
}

/**
 * kosmos#10105: the notification ask for the Agents list, or null when PushLogic.offersAsk says not to offer it. The
 * permission and the app's notification switch are read from Android, never kept, and read again each time the app
 * comes to the front, so a change made in Android's settings is seen; the person's answer (asked, or Not now) is kept
 * by NotifyAskStore. Allow shows Android's own box, or the app's notification settings when there is no box to show
 * (PushLogic.allow); the settings also open after a box that settled nothing (PushLogic.afterAsk, afterAnswer).
 * Shared with the debug AgentsFixtureActivity, so the emulator check runs this code, not a copy.
 * kosmos#11787: [pushConfigured] is whether this build can receive push; a build made without Firebase settings
 * (-PkosmosNoPush) offers no ask, since allowing notifications there would bring none.
 */
@Composable
fun rememberNotifyAsk(agentsCurrent: Boolean, pushConfigured: Boolean = FirebasePush.configured()): NotifyAsk? {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val store = remember { NotifyAskStore(context) }
    var asked by remember { mutableStateOf(store.asked) }
    var dismissed by remember { mutableStateOf(store.dismissed) }
    var granted by remember { mutableStateOf(notificationsGranted(context)) }
    // Read just before the request; with the read after it, PushLogic.afterAsk tells a refusal in the box from no box.
    // Saveable: the box can outlive a recreation (a text-size change), and a reset false would misread a second refusal.
    var rationaleBefore by rememberSaveable { mutableStateOf(false) }
    // The settings path does not mark the ask asked, so a quick second tap would open a second settings page;
    // PushLogic.repeatTap drops a tap that follows the last one too closely.
    var lastTapAt by rememberSaveable { mutableLongStateOf(0L) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        granted = notificationsGranted(context)
        val after = context.findActivity()?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
        // Defensive (a Compose tree in an Activity always finds one): with no activity to ask, treat the refusal as an
        // answer rather than open the settings on a guess.
        PushLogic.afterAnswer(
            PushLogic.afterAsk(ok, rationaleBefore, after ?: true, noticesOn = granted),
            unmarkAsked = {
                store.clearAsked()
                asked = false
            },
            openSettings = { openSettings(context) },
        )
    }
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START) granted = notificationsGranted(context)
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    // Load-bearing order: the launcher and the effects above are registered on every composition, before this return,
    // so Android's answer still arrives after a recreation while the card is not offered. Keep the return below them.
    if (!PushLogic.offersAsk(granted = granted, asked = asked, agentsCurrent = agentsCurrent, dismissed = dismissed,
            pushConfigured = pushConfigured)) return null
    return NotifyAsk(
        allow = allow@{
            // A second tap before the card leaves would launch a second request, which Android answers at once with a
            // refusal while the first box is still up, and that would read as no box and open the settings over it.
            if (asked) return@allow
            // Read again: a switch turned on in a settings window beside the app (split screen) brings no ON_START.
            granted = notificationsGranted(context)
            val now = SystemClock.elapsedRealtime()
            if (PushLogic.repeatTap(now, lastTapAt)) return@allow
            lastTapAt = now
            PushLogic.tapAllow(
                Build.VERSION.SDK_INT,
                permissionGranted(context),
                noticesOn = granted,
                openSettings = { openSettings(context) },
                markAsked = {
                    store.markAsked()
                    asked = true
                },
                showBox = {
                    // Unlike the iPhone's alert, Android's box can be closed without an answer, or not shown at all;
                    // PushLogic.afterAsk then opens the notification settings.
                    rationaleBefore = context.findActivity()
                        ?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) ?: false
                    launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
                },
            )
        },
        notNow = {
            store.markDismissed()
            dismissed = true
        },
    )
}

private const val TAG = "NotifyAsk"

/** PushNotices.openSettings from the activity (its start sets no FLAG_ACTIVITY_NEW_TASK); logs when nothing opened. */
private fun openSettings(context: Context) {
    val activity = context.findActivity()
    if (activity == null || !PushNotices.openSettings(activity)) Log.w(TAG, "no settings page opened")
}

/** The activity this context belongs to, through any wrappers; null if it has none. */
private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/** Whether notices may show: the permission and the app's own notification switch (PushLogic.granted). */
private fun notificationsGranted(context: Context): Boolean = PushLogic.granted(
    Build.VERSION.SDK_INT,
    permissionGranted(context),
    NotificationManagerCompat.from(context).areNotificationsEnabled(),
)

/** POST_NOTIFICATIONS as Android reads it; false below API 33, where it does not exist (PushLogic.granted skips it). */
private fun permissionGranted(context: Context): Boolean =
    Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

/** kosmos#10334: the chat that stopped being the open one between [was] and [now], whose poller is to be opened anew. */
internal fun chatLeft(was: Agents.OpenChat?, now: Agents.OpenChat?): Agents.OpenChat? = was?.takeIf { it != now }
