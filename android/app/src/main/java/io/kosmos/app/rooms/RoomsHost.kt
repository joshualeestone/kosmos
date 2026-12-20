package io.kosmos.app.rooms

import android.webkit.CookieManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.GifPreviewer
import io.kosmos.app.board.Gifs
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import io.kosmos.app.board.UrlBoardNet
import io.kosmos.app.chat.DropPicturesOnLowMemory
import io.kosmos.app.chat.KeepGifPreview
import io.kosmos.app.chat.decodeGif
import io.kosmos.app.chat.linkPreviewPictures
import io.kosmos.app.shell.AppTabs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** kosmos#8046 rooms: the Projects tab's poller, on the network and the WebView's cookie jar (the Mac's gate session). */
@Composable
fun rememberRoomsPoller(session: String?): RoomsPoller = remember(session) { RoomsPollers.get(session) }

/**
 * The rooms poller and the scope its posts run in, kept for the app's process and its session, so a recreation (a
 * rotation, a dark-mode switch) keeps the open room, its unsent words and a post on its way, as the Agents tab keeps its
 * chat (ChatPollers, ChatDrafts). Another session (another account, or none) gets a new poller and ends the old one's
 * posts (iteration 3 review). Main thread only.
 */
object RoomsPollers {
    private var held: Triple<String?, RoomsPoller, kotlinx.coroutines.CoroutineScope>? = null

    /** [make] builds the poller for a new session: the network one in the app; the debug rooms fixture passes one over
     *  its fake Mac, so its posts run in this holder's scope as the app's do (a poller not held here posts nothing). */
    fun get(session: String?, make: () -> RoomsPoller = ::networked): RoomsPoller {
        held?.let { (s, p, _) -> if (s == session) return p }
        held?.third?.cancel()
        val p = make()
        held = Triple(session, p, kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Main.immediate))
        return p
    }

    private fun networked(): RoomsPoller {
        val net = UrlBoardNet()
        return RoomsPoller(
            send = { r -> withContext(Dispatchers.IO) { net.send(r) } },
            cookie = { m -> withContext(Dispatchers.IO) { Agents.macCookie(CookieManager.getInstance().getCookie(m)) } },
        )
    }

    /** The scope [poller]'s posts run in: never cancelled by a recreation, only by a change of session. A poller no
     *  longer held gets a cancelled one, so nothing goes out for a session that has ended. */
    fun scope(poller: RoomsPoller): kotlinx.coroutines.CoroutineScope =
        held?.takeIf { it.second === poller }?.third ?: dead

    private val dead = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Job().also { it.cancel() })
}

/**
 * kosmos#8046 (audit item 1): what the rooms' link preview pictures belong to: the open room while it is on the Projects
 * tab with no board page over it, else nothing. When it changes the pictures are dropped. The app's foreground is left
 * out on purpose: going to the background is the memory signal's to decide.
 */
fun roomPicturesKey(open: String?, projectsTab: Boolean, boardOver: Boolean): String? =
    if (projectsTab && !boardOver) open else null

/**
 * Whether the native Projects list covers the board page: the tab up, a list read from [mac], its session not ended,
 * and the board's own page not opened over it ([boardOver]).
 */
fun roomsListShown(projectsTab: Boolean, mac: String?, list: Rooms.ListState, boardOver: Boolean): Boolean =
    projectsTab && !boardOver && mac != null && list.mac == mac && Rooms.listShown(list)

/**
 * kosmos#10064 piece 4: whether a room is drawn, by the host's own rule: the list shown, a room open, and its project
 * on the list read and not archived (an archived or removed project's room closes on the next frame).
 */
fun roomDrawn(projectsTab: Boolean, mac: String?, list: Rooms.ListState, boardOver: Boolean, room: Rooms.RoomState?): Boolean {
    if (room == null || !roomsListShown(projectsTab, mac, list, boardOver)) return false
    val project = list.list?.projects?.firstOrNull { it.id == room.project } ?: return false
    return !project.archived
}

/**
 * kosmos#10064 piece 4: an open room has no tab bar on a phone, as on the iPhone (RoomView's hidesTabBarInOneColumn,
 * #7847), the same rule as the native chat (Agents.tabBarShown). Back leaves the room; a board page over the room
 * keeps the bar, as a board page over the tabs does (a tab press closes it).
 */
fun roomsTabBarShown(projectsTab: Boolean, mac: String?, list: Rooms.ListState, boardOver: Boolean, room: Rooms.RoomState?): Boolean =
    !roomDrawn(projectsTab, mac, list, boardOver, room)

/**
 * A tab press, for the Projects tab's part: Projects pressed while on it closes the room back to the list (the
 * iPhone's tab press pops to its root), unless a board page is over the room (that press closes the page, back to the
 * room, as Close and Back do).
 */
fun roomsPressClosesRoom(pressed: AppTabs.Tab, selected: AppTabs.Tab, boardOver: Boolean): Boolean =
    pressed == AppTabs.Tab.PROJECTS && selected == AppTabs.Tab.PROJECTS && !boardOver

/**
 * Whether a tab press may run the board's section script: never Projects into the gate's sign-in page the list's
 * hand-back put there (no board tabs to press). Only Projects: the list's hand-back is cleared by its own next read,
 * which runs only on that tab, so after a sign-in another tab's press must still reach the board.
 */
fun roomsPressReachesBoard(pressed: AppTabs.Tab, list: Rooms.ListState): Boolean =
    !(pressed == AppTabs.Tab.PROJECTS && list.handBack)

/**
 * A board page opened from Projects has closed and nothing has moved the WebView off it since ([owed]; a tab press that
 * runs the board's section script moves it): once a native list covers the WebView ([covered]: the Projects list, or the
 * Agents list), it is moved off, so a room page left hidden under a list never marks posts seen, and its load state is
 * not the tab's. Owed until then, so a close that lands before the list is shown is still paid when it appears.
 */
fun roomsReloadUnderList(owed: Boolean, boardOver: Boolean, covered: Boolean): Boolean = owed && !boardOver && covered

/**
 * A tapped notification's page loaded while the app is open (kosmos#8046 native push): on Projects the native list
 * may cover the WebView (Agents.pushOpened handles only the Agents tab), so the page opens as a board page over the
 * tab, with Close back to the list or room. Only when the WebView exists, so a Close bar never sits over a page that
 * was not loaded (as [RoomsHost]'s own board button).
 */
fun roomsPushOpensBoard(projectsTab: Boolean, webViewReady: Boolean): Boolean = projectsTab && webViewReady

/**
 * A tab press ran the board's door over a page opened from Projects: only a door that answered "opened" moved the board
 * off that page. A refusal (a dialog over the page, the tabs inert), no door, or no answer leaves it there, so the
 * reload under the list stays owed. [result] is evaluateJavascript's JSON-quoted string.
 */
fun roomsPressStillOwes(result: String?): Boolean =
    AppTabs.answer(result?.removeSurrounding("\""), null) != AppTabs.DoorAnswer.OPENED

/**
 * A native list has just come up over the WebView ([wasShown] false, [shown] true) while the board is on a room ([page],
 * the WebView's current address, carries project=, as the board's own address does for a room): opened there by the
 * person (after a hand-back's sign-in, or before the Mac first answered). It would stay loaded under the list, so its
 * reload is owed. (A tapped notification's page never names a project.)
 */
fun roomsShownOwesReload(wasShown: Boolean, shown: Boolean, page: String?): Boolean {
    if (wasShown || !shown || page == null) return false
    val query = runCatching { java.net.URI(page).rawQuery }.getOrNull() ?: return false
    return query.split('&').any { it.startsWith("project=") && it.length > "project=".length }
}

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
    coordinatorHost: String,
    /** Loads an address in the board WebView, which then shows over the tab until [RoomsPoller.closeBoard]. */
    onLoadBoard: (String) -> Boolean,
    /** kosmos#10064: opens an agent's chat on the Agents tab; false when it cannot now (the room opens the board). */
    onOpenAgent: (String) -> Boolean = { false },
    modifier: Modifier = Modifier,
) {
    // Outlives the screens (this host stays composed on every tab), so a post or an earlier page on its way when the
    // tab changes still lands.
    val scope = rememberCoroutineScope()
    // kosmos#8046 (audit item 1): the rooms' link preview pictures, one store per Mac, dropped whenever the open room
    // changes or closes, another tab is shown (a chat opened from the room included) or a board page covers it
    // (roomPicturesKey, below), and on the phone's memory signal. Going to the background alone drops nothing. The
    // iPhone's room keeps its pictures behind another tab; here they go, so a room and a chat never hold two stores.
    val previews = remember(mac) {
        mac?.let { m ->
            val net = UrlBoardNet()
            linkPreviewPictures(
                m,
                cookie = { withContext(Dispatchers.IO) { runCatching { Agents.macCookie(CookieManager.getInstance().getCookie(m)) }.getOrNull() } },
                scope = scope,
                fetch = { request, cap -> net.fetchBytes(request, cap) },
            )
        }
    }
    previews?.let { DropPicturesOnLowMemory(it) }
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
    SideEffect { poller.macIs(mac) }   // the read loops also check it before their first read
    val list by poller.list.collectAsState()
    val room by poller.room.collectAsState()
    val boardOver by poller.boardOver.collectAsState()
    val drafts by poller.drafts.collectAsState()
    val boxes by poller.boxes.collectAsState()
    val returned by poller.returned.collectAsState()
    val kept by poller.kept.collectAsState()
    val pending by poller.pending.collectAsState()
    val needsFailed by poller.needsFailed.collectAsState()
    val needsDismissing by poller.dismissing.collectAsState()
    val roomStatus by poller.status.collectAsState()
    val spokeAt by poller.spokeAt.collectAsState()
    // kosmos#10064: moves on whenever the room stops or starts being shown, so a dismiss answered after the person
    // left knows it (the iPhone's visible guard).
    var visit by remember { mutableIntStateOf(0) }
    val reading = projectsTab && foreground && mac != null && !boardOver
    val open = room?.project

    // Keyed on the poller too (round 9 review): a page sign-in that changes the session makes a new poller, and the
    // loops must move to it, not keep reading for the old one.
    // The list is read all the while (so an open room's name, members and its project's removal stay current), and the
    // open room's newest page beside it.
    LaunchedEffect(poller, reading, mac) { if (reading) poller.runList(mac!!) }
    // The room is read only while it can be on screen (the list shown): never marked seen behind the board page.
    val roomInView = reading && roomsListShown(projectsTab, mac, list, boardOver)
    // The pictures belong to the room on the tab: another room, none, another tab or a board page over it starts the store
    // afresh (roomPicturesKey). Not the app going to the background: that is the memory signal's to decide, so a quick
    // trip away keeps the cards and the list does not shift as they come back.
    LaunchedEffect(previews, roomPicturesKey(open, projectsTab, boardOver)) { previews?.drop() }
    LaunchedEffect(poller, roomInView, mac, open) { if (roomInView && open != null) poller.runRoom(mac!!) }
    // kosmos#10064 piece 3b: the room's own status read for its working line, only while the room can be on screen.
    LaunchedEffect(poller, roomInView, mac, open) { if (roomInView && open != null) poller.runStatus(mac!!) }

    // A room's ended session closes it: the list hands back to the board page as the list's own rule says. The list's
    // session ending first closes it too (its loop stops with the list hidden, before the room could see it end), so
    // signing in again comes back to the list.
    LaunchedEffect(room?.ended, list.ended) { if (room?.ended == true || (list.ended && room != null)) poller.close() }
    val projectsListState = rememberLazyListState()
    val archivedOpen = rememberSaveable { mutableStateOf(false) }

    // The session ended under a list that was shown: the board page under it is stale, so it is loaded afresh (the
    // Agents tab's hand-back), where the person can sign in again.
    // Once per hand-back: back on the tab with the session still ended, the page may be the sign-in the person is part
    // way through, so it is never loaded over again.
    var handedBack by remember { mutableStateOf(false) }
    LaunchedEffect(list.handBack, projectsTab) {
        if (!list.handBack) handedBack = false
        else if (projectsTab && !handedBack) {
            list.mac?.let { m -> Rooms.boardPage(m, coordinatorHost)?.let { url -> if (onLoadBoard(url)) handedBack = true } }
        }
    }

    val shown = roomsListShown(projectsTab, mac, list, boardOver)
    // kosmos#10064: a room shown again (another room, or back from another tab or a board page) is a new visit. The
    // failure lines go here, when the room stops or starts being shown, so a room rebuilt on the way back never draws
    // (or says) one from an earlier visit for a frame. `shown` turns false only when the room really goes: another
    // tab, a board page over it, or the Mac's session ending (Rooms.listShown); a read that misses keeps the list.
    LaunchedEffect(open, shown) { visit++; poller.clearAllNeedsFailed() }
    // Back closes the board page over the tab first, then the room; never a Back press swallowed with nothing to close.
    BackHandler(enabled = projectsTab && boardOver) { poller.closeBoard() }
    BackHandler(enabled = shown && open != null) { poller.back() }

    fun openBoard(project: String?) {
        val url = mac?.let { Rooms.boardPage(it, coordinatorHost, project) } ?: return
        if (onLoadBoard(url)) poller.openBoard()   // never a Close bar over a page that was not loaded
    }

    val projects = list.list
    val project = open?.let { id -> projects?.projects?.firstOrNull { it.id == id } }
    // The open room's project gone from a fresh list (removed on the computer), or archived there (an archived project
    // is never a live room here, as on the iPhone): back to the list, its loop stops.
    LaunchedEffect(open, projects) { if (open != null && projects != null && (project == null || project.archived)) poller.close() }
    LaunchedEffect(project?.members) { project?.let { poller.members(it.members) } }

    if (!shown || projects == null) return
    val current = room
    // roomDrawn itself, which MainActivity reads to hide the tab bar under this room, so the two never drift apart.
    if (project != null && current != null && roomDrawn(projectsTab, mac, list, boardOver, current)) {
        // kosmos#11478: this room's /giphy preview, gone when the room closes or another takes its place (as the
        // desktop's). Search, picture and copy all go through this Mac's board.
        val gif = remember(mac, project.id) {
            mac?.let { m ->
                val net = UrlBoardNet()
                GifPreviewer<android.graphics.drawable.Drawable>(
                    m, Gifs.Scope.PROJECT, project.id,
                    cookie = { withContext(Dispatchers.IO) { runCatching { Agents.macCookie(CookieManager.getInstance().getCookie(m)) }.getOrNull() } },
                    ask = { r -> withContext(Dispatchers.IO) { net.send(r) } },
                    fetch = { r -> withContext(Dispatchers.IO) { net.fetchBytes(r, Gifs.pictureMaxBytes) } },
                    decode = { bytes -> decodeGif(bytes) },
                    runIn = scope,
                )
            }
        }
        DisposableEffect(gif) { onDispose { gif?.close() } }
        KeepGifPreview(gif, "room|$mac|${project.id}")
        RoomScreen(
            project = project,
            state = current,
            onBack = { poller.back() },
            onLoadOlder = { scope.launch { poller.loadOlder(mac!!) } },
            draft = drafts[project.id].orEmpty(),
            returned = returned[project.id],
            onReturnedTaken = { poller.takeReturned(project.id) },
            kept = kept[project.id],
            onKeptTaken = { poller.takeKept(project.id) },
            onDraft = { poller.setDraft(project.id, it) },
            box = boxes[project.id] ?: RoomsPoller.Box(),
            pending = pending[project.id].orEmpty(),
            onDiscard = { poller.discard(project.id, it) },
            // In the poller's own scope, which a rotation does not end: the post is neither lost nor given back twice.
            onPost = { words -> RoomsPollers.scope(poller).launch { poller.submit(mac!!, project.id, words) } },
            gif = gif,
            // Started undispatched, so submit's one-post-at-a-time check runs at the tap: no post can start in between.
            onSendGif = { id, said ->
                val roomScope = RoomsPollers.scope(poller)
                val refused = Gifs.roomRefusal(alive = roomScope.coroutineContext[kotlinx.coroutines.Job]?.isActive != false,
                    sending = poller.boxes.value[project.id]?.sending == true, read = poller.room.value?.rows != null)
                if (refused == null) roomScope.launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { poller.submit(mac!!, project.id, said, listOf(id)) }
                refused
            },
            gifBlocked = { poller.boxes.value[project.id]?.sending == true },
            previews = previews,
            onOpenBoard = { openBoard(project.id) },
            needs = remember(project.needs) { Rooms.needsNotice(project.needs) },
            needsFailed = needsFailed[project.id],
            // kosmos#10064 piece 3b: drawn from this room's own status read, and only while it is current.
            working = remember(roomStatus, spokeAt, project) { Rooms.workingParts(roomStatus, spokeAt, project) },
            needsDismissing = remember(needsDismissing, project.id) {
                needsDismissing.filter { it.first == project.id }.map { it.second }.toSet()
            },
            onOpenAgent = onOpenAgent,
            onDismissNeeds = { row, done ->
                val asked = visit
                scope.launch {
                    val said = poller.dismissNeeds(mac!!, project.id, row)
                    // Left the room, or opened it again, meanwhile: nothing is said over another screen, and a failure
                    // line is not left for the next visit (the iPhone's visible guard).
                    if (asked == visit) done(said) else { poller.clearNeedsFailed(project.id); done(null) }
                }
            },
            onClearNeedsFailed = { poller.clearNeedsFailed(project.id) },
            modifier = modifier,
        )
    } else {
        ProjectsScreen(
            list = projects,
            behind = Rooms.listBehind(list),
            onOpen = { poller.open(it.id, it.members) },
            onOpenBoard = { openBoard(null) },
            onOpenArchived = { openBoard(it.id) },
            listState = projectsListState,
            archivedOpen = archivedOpen,
            modifier = modifier,
        )
    }
}
