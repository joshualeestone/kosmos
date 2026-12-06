package io.kosmos.app.agents

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.CookieManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import io.kosmos.app.board.UrlBoardNet
import io.kosmos.app.push.NotifyAskStore
import io.kosmos.app.push.PushLogic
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
        cookie = { m -> withContext(Dispatchers.IO) { Agents.macCookie(CookieManager.getInstance().getCookie(m)) } },
    )
}

/**
 * kosmos#8046 slice 2: the Agents tab over the board WebView. Runs the read loop while [Agents.polls], lets Android
 * Back close a board page opened over the list, decodes the pictures off the main thread, and draws the list when
 * [Agents.listShown]. Always composed, list or not, because the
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

    // Outside the list's `if`, so Android's answer still arrives (and the settings fallback still runs) when a board page or
    // another tab covers the list while its box is up.
    val notifyAsk = rememberNotifyAsk(agentsCurrent = Agents.agentsCurrent(state.feed))
    if (Agents.listShown(agentsTab, state)) {
        AgentsScreen(
            feed = state.feed,
            images = state.feed.agents.mapNotNull { a ->
                images[a.session]?.second?.takeIf { Agents.pictureShown(a, state.pictures[a.session]) != null }?.let { a.session to it }
            }.toMap(),
            onOpen = { agent -> poller.openChat(agent.session)?.let(onEffect) },
            onRetry = { runs++ },
            modifier = modifier,
            notifyAsk = notifyAsk,
        )
    }
}

/**
 * kosmos#10105: the notification ask for the Agents list, or null when PushLogic.offersAsk says not to offer it. The
 * permission and the app's notification switch are read from Android, never kept, and read again each time the app comes to the front, so a change made in
 * Android's settings is seen; the person's answer (asked, or Not now) is kept by NotifyAskStore. Allow shows Android's
 * own box, or the app's notification settings when there is no box to show (PushLogic.allow). Shared with the debug
 * AgentsFixtureActivity, so the emulator check runs this code, not a copy.
 */
@Composable
fun rememberNotifyAsk(agentsCurrent: Boolean): NotifyAsk? {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val store = remember { NotifyAskStore(context) }
    var asked by remember { mutableStateOf(store.asked) }
    var dismissed by remember { mutableStateOf(store.dismissed) }
    var granted by remember { mutableStateOf(notificationsGranted(context)) }
    // Read just before the request; with the read after it, PushLogic.afterAsk tells a refusal in the box from no box.
    // Saveable: the box can outlive a recreation (rotation, dark mode), and a reset false would misread a second refusal.
    var rationaleBefore by rememberSaveable { mutableStateOf(false) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        granted = notificationsGranted(context)
        val after = context.findActivity()?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
        // Defensive (a Compose tree in an Activity always finds one): with no activity to ask, treat the refusal as an
        // answer rather than open the settings on a guess.
        if (PushLogic.afterAsk(ok, rationaleBefore, after ?: true) == PushLogic.AfterAsk.OPEN_SETTINGS) {
            openNotificationSettings(context)
        }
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
    if (!PushLogic.offersAsk(granted = granted, asked = asked, agentsCurrent = agentsCurrent, dismissed = dismissed)) return null
    return NotifyAsk(
        allow = allow@{
            // A second tap before the card leaves would launch a second request, which Android answers at once with a
            // refusal while the first box is still up, and that would read as no box and open the settings over it.
            if (asked) return@allow
            // No box to show (below API 33, or the permission allowed with the app's switch off): straight to the
            // switch. The card leaves for good only once a settings page opened.
            if (PushLogic.allow(Build.VERSION.SDK_INT, permissionGranted(context)) == PushLogic.Allow.OPEN_SETTINGS) {
                if (openNotificationSettings(context)) {
                    store.markAsked()
                    asked = true
                } else {
                    Log.w("NotifyAsk", "no settings page opened; the card stays")
                }
                return@allow
            }
            // Kept before the box shows, so the in-app ask is offered once. Unlike the iPhone's alert, Android's box can
            // be closed without an answer, or not shown at all; PushLogic.afterAsk then opens the notification settings.
            store.markAsked()
            asked = true
            rationaleBefore = context.findActivity()?.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) ?: false
            launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        },
        notNow = {
            store.markDismissed()
            dismissed = true
        },
    )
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

/**
 * Opens the app's notification settings (PushLogic.settingsPage picks the page for this Android version), falling back
 * to the app's details page if that cannot open. False when no page opened.
 */
private fun openNotificationSettings(context: Context): Boolean {
    val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
    val first = when (PushLogic.settingsPage(Build.VERSION.SDK_INT)) {
        PushLogic.SettingsPage.APP_NOTIFICATIONS ->
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        PushLogic.SettingsPage.APP_DETAILS -> details
    }
    return runCatching { context.startActivity(first) }.isSuccess ||
        (first !== details && runCatching { context.startActivity(details) }.isSuccess)
}
