package io.kosmos.app.rooms

import android.webkit.CookieManager
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import io.kosmos.app.board.UrlBoardNet
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** kosmos#8046 rooms: the Projects tab's poller, on the network and the WebView's cookie jar (the Mac's gate session). */
@Composable
fun rememberRoomsPoller(): RoomsPoller = remember {
    val net = UrlBoardNet()
    RoomsPoller(
        send = { r -> withContext(Dispatchers.IO) { net.send(r) } },
        cookie = { m -> withContext(Dispatchers.IO) { Agents.macCookie(CookieManager.getInstance().getCookie(m)) } },
    )
}

/** Whether the native Projects list covers the board page: the tab up, a list read from [mac], its session not ended. */
fun roomsListShown(projectsTab: Boolean, mac: String?, list: Rooms.ListState): Boolean =
    projectsTab && mac != null && list.mac == mac && Rooms.listShown(list)

/**
 * kosmos#8046 rooms: the Projects tab over the board WebView. Reads [mac]'s projects while the tab is up and the app in
 * front, the open room's newest page while a room is open, and draws the list once [roomsListShown] (before that, or
 * after the session ends, the board page under it stays in view, as on the Agents tab). Android Back closes the room.
 * Lifecycle wiring only: the decisions are Rooms steps (unit-tested); what needs a device is listed in the plan.
 */
@Composable
fun RoomsHost(
    poller: RoomsPoller,
    projectsTab: Boolean,
    /** The Mac the board is on (Agents.target), or null before one is known. */
    mac: String?,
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
    val list by poller.list.collectAsState()
    val room by poller.room.collectAsState()
    val reading = projectsTab && foreground && mac != null
    val open = room?.project

    // The list is read while no room is open; the open room's page instead while one is.
    LaunchedEffect(reading, mac, open == null) { if (reading && open == null) poller.runList(mac!!) }
    LaunchedEffect(reading, mac, open) { if (reading && open != null) poller.runRoom(mac!!) }

    // A room's ended session closes it: the list hands back to the board page as the list's own rule says.
    LaunchedEffect(room?.ended) { if (room?.ended == true) poller.close() }

    BackHandler(enabled = projectsTab && open != null) { poller.close() }

    if (!roomsListShown(projectsTab, mac, list)) return
    val projects = list.list!!
    val scope = rememberCoroutineScope()
    val project = open?.let { id -> projects.projects.firstOrNull { it.id == id } }
    val current = room
    if (project != null && current != null) {
        RoomScreen(
            project = project,
            state = current,
            onBack = { poller.close() },
            onLoadOlder = { scope.launch { poller.loadOlder(mac!!) } },
            onPost = { words -> poller.post(mac!!, words) },
            modifier = modifier,
        )
    } else {
        ProjectsScreen(
            list = projects,
            behind = Rooms.listBehind(list),
            onOpen = { poller.open(it.id, it.members) },
            modifier = modifier,
        )
    }
}
