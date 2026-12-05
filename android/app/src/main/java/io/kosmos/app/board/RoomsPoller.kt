package io.kosmos.app.board

import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.selects.select
import kotlin.coroutines.coroutineContext

/**
 * kosmos#8046 rooms: the Projects tab's read loops (the iPhone's ProjectsView loadProjects, loadRoom, loadOlder and
 * post). Every decision is a pure Rooms step; this class only sequences them. Network calls go through [send]
 * (suspending; the app wraps the blocking UrlBoardNet in Dispatchers.IO), waits through [sleep], so the JVM tests script
 * every answer and skip the waits. State changes are made on the caller's thread (the main thread in the app).
 *
 * The room's newest page is read by ONE loop ([runRoom]); a post asks that loop for a read now ([wake]) rather than
 * reading beside it, so two newest-page reads are never in the air for one room.
 */
class RoomsPoller(
    private val send: suspend (BoardRequest) -> BoardReply,
    private val cookie: suspend (mac: String) -> String?,
    private val sleep: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
) {
    private val _list = MutableStateFlow(Rooms.ListState())
    val list: StateFlow<Rooms.ListState> = _list

    private val _room = MutableStateFlow<Rooms.RoomState?>(null)
    val room: StateFlow<Rooms.RoomState?> = _room

    private var names: Map<String, String> = emptyMap()
    private var reads = 0
    private val wakeUp = Channel<Unit>(Channel.CONFLATED)

    /** Reads [mac]'s projects every [Rooms.pollEveryMs] until cancelled (the tab hidden, a room opened, the app away). */
    suspend fun runList(mac: String) {
        while (coroutineContext.isActive) {
            val reply = Rooms.projectsRequest(mac, cookie(mac))?.let { send(it) }
            coroutineContext.ensureActive()
            _list.value = Rooms.listAfterRead(_list.value, mac, reply)
            sleep(Rooms.pollEveryMs)
        }
    }

    /** A project tapped: its room, empty until its first read. [members]: session to shown name, for the senders. */
    fun open(project: String, members: Map<String, String>) {
        if (_room.value?.project != project) _room.value = Rooms.RoomState(project)
        names = members
    }

    /** Back from the room. */
    fun close() { _room.value = null }

    /** Reads the open room's newest page now, then every [Rooms.pollEveryMs] (or sooner when [wake]d), until cancelled. */
    suspend fun runRoom(mac: String) {
        while (coroutineContext.isActive) {
            val project = _room.value?.project ?: return
            val read = ++reads
            val reply = Rooms.roomRequest(mac, project, cookie(mac))?.let { send(it) }
            coroutineContext.ensureActive()
            val now = _room.value
            if (now == null || now.project != project) continue   // another room opened meanwhile: read that one
            _room.value = Rooms.roomAfterRead(now, read, reply, names)
            waitOrWake()
        }
    }

    /** The wait between reads ([sleep], which the tests script), cut short by a [wake]. */
    private suspend fun waitOrWake() = coroutineScope {
        val waited = launch { sleep(Rooms.pollEveryMs) }
        select<Unit> {
            waited.onJoin { }
            wakeUp.onReceive { }
        }
        waited.cancel()
    }

    /** The iPhone's roomPostRefusedBeforeSending line for no connection (here: no session for the Mac to send). */
    private val notConnected = "We cannot reach your computer right now, so nothing was posted."

    /** Ask the room's loop to read now (after a post), instead of reading beside it. */
    fun wake() { wakeUp.trySend(Unit) }

    /** The page before the oldest one shown, by the Mac's own cursor. Nothing when there is none or one is loading. */
    suspend fun loadOlder(mac: String) {
        val state = _room.value ?: return
        if (!Rooms.canLoadOlder(state)) return
        val cursor = state.older!!.cursor!!
        _room.value = state.copy(loadingOlder = true, olderFailed = false)
        val reply = Rooms.roomRequest(mac, state.project, cookie(mac), cursor)?.let { send(it) }
        val now = _room.value ?: return
        if (now.project != state.project) return
        _room.value = Rooms.olderAfterRead(now, cursor, reply, names)
    }

    /**
     * Posts [text] to the open room. Kept: the room's loop is asked to read at once, so the post shows from the Mac's
     * own record. The answer goes back to the screen, which says what a post that did not go means.
     */
    suspend fun post(mac: String, text: String): Rooms.PostResult {
        val project = _room.value?.project ?: return Rooms.PostResult.Refused(notConnected)
        if (text.trim().length > Rooms.postMax) return Rooms.PostResult.Refused(Rooms.tooLong)
        val request = Rooms.postRequest(mac, project, text, cookie(mac))
            ?: return Rooms.PostResult.Refused(notConnected)
        val reply = send(request)
        val result = Rooms.postResult(reply.status, reply.body)
        if (result is Rooms.PostResult.Posted) wake()
        return result
    }
}
