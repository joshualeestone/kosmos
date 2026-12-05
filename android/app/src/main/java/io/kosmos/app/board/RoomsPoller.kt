package io.kosmos.app.board

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.withTimeoutOrNull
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
    private val now: () -> Long = { System.currentTimeMillis() },
) {
    private val _list = MutableStateFlow(Rooms.ListState())
    val list: StateFlow<Rooms.ListState> = _list

    private val _room = MutableStateFlow<Rooms.RoomState?>(null)
    val room: StateFlow<Rooms.RoomState?> = _room

    /** Each room's unsent words, by project, kept while the tab is away (the iPhone's store.drafts). */
    private val _drafts = MutableStateFlow<Map<String, String>>(emptyMap())
    val drafts: StateFlow<Map<String, String>> = _drafts

    /** A room's box: a post on its way, and the line saying what the last one came to. */
    data class Box(val sending: Boolean = false, val line: String? = null)
    /** Each room's box, by project: a post in one room never changes another's. */
    private val _boxes = MutableStateFlow<Map<String, Box>>(emptyMap())
    val boxes: StateFlow<Map<String, Box>> = _boxes
    private fun setBox(project: String, b: Box) { _boxes.value = _boxes.value + (project to b) }

    /**
     * Words given back after a post that did not go, by project, until the screen takes them ([takeReturned]): a one-shot
     * hand-off (the iPhone's returned/takeReturned), because the draft going "" and back to the same words between two
     * frames is no change the screen could see.
     */
    private val _returned = MutableStateFlow<Map<String, String>>(emptyMap())
    val returned: StateFlow<Map<String, String>> = _returned
    fun takeReturned(project: String) { _returned.value = _returned.value - project }

    /** The board's own page is open over the Projects tab (Close, Back or a tab press closes it). */
    private val _boardOver = MutableStateFlow(false)
    val boardOver: StateFlow<Boolean> = _boardOver

    private var names: Map<String, String> = emptyMap()
    private var reads = 0
    private val wakeUp = Channel<Unit>(Channel.CONFLATED)

    /** Reads [mac]'s projects every [Rooms.pollEveryMs] until cancelled (the tab hidden, the board page over it, the app away). */
    suspend fun runList(mac: String) {
        macIs(mac)
        _list.value = Rooms.listRunStarts(_list.value)
        while (coroutineContext.isActive) {
            val reply = guarded { Rooms.projectsRequest(mac, cookie(mac))?.let { send(it) } }
            coroutineContext.ensureActive()
            _list.value = Rooms.listAfterRead(_list.value, mac, reply, now())
            sleep(Rooms.pollEveryMs)
        }
    }

    private var forMac: String? = null
    /** Moves on with every change of computer, so an answer for the one before never lands in this one's state. */
    private var macGen = 0

    /**
     * The board moved to another computer: its open room, and its unsent words and box lines, belonged to the one before,
     * so they go (a draft written for one computer is never posted to another; a room id can be the same on both).
     */
    fun macIs(mac: String?) {
        if (mac == null || mac == forMac) return
        if (forMac != null) {
            macGen++
            _room.value = null
            _drafts.value = emptyMap()
            _boxes.value = emptyMap()
            _returned.value = emptyMap()
            _boardOver.value = false   // a board page opened for the computer before
        }
        forMac = mac
    }

    /** The list's latest reading of the open room's members, so a sender who joined meanwhile is shown by name. */
    fun members(members: Map<String, String>) { names = members }

    /** A project tapped: its room, empty until its first read. [members]: session to shown name, for the senders. */
    fun open(project: String, members: Map<String, String>) {
        if (_room.value?.project != project) _room.value = Rooms.RoomState(project)
        names = members
        wakeUp.tryReceive()   // a wake left over from another room must not cut this one's first wait short
    }

    /** Back from the room. */
    fun close() { _room.value = null }

    fun setDraft(project: String, words: String) {
        _drafts.value = _drafts.value + (project to words)
        _boxes.value[project]?.let { if (it.line != null) setBox(project, it.copy(line = null)) }
    }

    /** The board page is opened over the tab (the caller loads it); closed by [closeBoard]. */
    fun openBoard() { _boardOver.value = true }
    fun closeBoard() { _boardOver.value = false }

    /** Reads the open room's newest page now, then every [Rooms.pollEveryMs] (or sooner when [wake]d), until cancelled. */
    suspend fun runRoom(mac: String) {
        macIs(mac)
        var seenOnce = false
        var lastSeen: String? = null
        wakeUp.tryReceive()   // a wake from a post landed while no loop ran: this loop reads at once anyway
        while (coroutineContext.isActive) {
            val project = _room.value?.project ?: return
            val read = ++reads
            val reply = guarded { Rooms.roomRequest(mac, project, cookie(mac))?.let { send(it) } }
            coroutineContext.ensureActive()
            val current = _room.value
            // Another room opened meanwhile: its own loop (the host starts one per room) reads it; never two at once.
            if (current == null || current.project != project) return
            val next = Rooms.roomAfterRead(current, read, reply, names, now())
            _room.value = next
            if (next.landed == read && Rooms.shouldMarkSeen(next, lastSeen, seenOnce)) {
                seenOnce = true
                lastSeen = next.rows?.lastOrNull()?.id
                // Its answer changes nothing shown; a miss is put right by the next newest post, or the next visit.
                // Bounded: its answer changes nothing shown, so a slow one never holds up the next read or a post's wake.
                withTimeoutOrNull(Rooms.pollEveryMs) { guarded { Rooms.seenRequest(mac, project, cookie(mac))?.let { request -> send(request) } } }
            }
            waitOrWake()
        }
    }

    /**
     * One read, where anything thrown on the way (the cookie jar mid-update, say) is a read with no answer (status 0,
     * counted as a miss), never a crash out of the read loop and never taken for a session that ended.
     */
    private suspend fun guarded(read: suspend () -> BoardReply?): BoardReply? = try {
        read()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        BoardReply(0, null)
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
    /** Only for a direct caller of [post]: the screen disables Post for blank words and [submit] returns first. */
    private val nothingToPost = "There is nothing to post."

    /** Ask the room's loop to read now (after a post), instead of reading beside it. */
    fun wake() { wakeUp.trySend(Unit) }

    /** The page before the oldest one shown, by the Mac's own cursor. Nothing when there is none or one is loading. */
    suspend fun loadOlder(mac: String) {
        val state = _room.value ?: return
        if (!Rooms.canLoadOlder(state)) return
        val cursor = state.older!!.cursor!!
        val gen = macGen
        _room.value = state.copy(loadingOlder = true, olderFailed = false)
        var landed = false
        try {
            // Thrown on the way: status 0, which olderAfterRead shows as Try again.
            val reply = guarded { Rooms.roomRequest(mac, state.project, cookie(mac), cursor)?.let { send(it) } }
            if (gen != macGen) return   // another computer meanwhile: this page is not its room's
            val current = _room.value ?: return
            if (current.project != state.project) return
            _room.value = Rooms.olderAfterRead(current, cursor, reply, names)
            landed = true
        } finally {
            // Cancelled or failed on the way: never leave the room marked as loading, or it could not load again.
            if (!landed && gen == macGen) _room.value?.takeIf { it.project == state.project && it.loadingOlder }?.let { _room.value = it.copy(loadingOlder = false) }
        }
    }

    /**
     * The box's Post: the words leave the box at once, and come back into it (if it is still empty) when they did not
     * go or it could not be told (the iPhone's RoomStore.post). Run in a scope that outlives the screen, so a tab switch
     * never loses the answer.
     */
    suspend fun submit(mac: String, project: String, words: String) {
        if (words.isBlank()) return
        // One post at a time per room: words sent meanwhile go back into the box (if empty), never dropped.
        if (_boxes.value[project]?.sending == true) { giveBack(project, words); return }
        val gen = macGen
        setDraft(project, "")
        setBox(project, Box(sending = true))
        val result = try {
            post(mac, project, words)
        } catch (e: CancellationException) {
            // The run ended with the post on its way (the app went away): it may have gone, so say so and give it back.
            if (gen == macGen) {
                giveBack(project, words)
                setBox(project, Box(line = Rooms.unsureLine))
            }
            throw e
        } catch (e: Exception) {
            // Anything else on the way (the cookie jar mid-update, say): it cannot be told, never a box stuck sending.
            Rooms.PostResult.Unsure
        }
        // Another computer meanwhile: its boxes started empty, and these words were for the one before.
        if (gen != macGen) return
        val line = when (result) {
            is Rooms.PostResult.Posted -> result.note
            is Rooms.PostResult.Refused -> Rooms.postLine(result)
            Rooms.PostResult.Unsure -> Rooms.unsureLine
        }
        if (result !is Rooms.PostResult.Posted) giveBack(project, words)
        setBox(project, Box(line = line))
    }

    private fun giveBack(project: String, words: String) {
        if (!_drafts.value[project].isNullOrEmpty()) return   // typed meanwhile: never overwritten
        _drafts.value = _drafts.value + (project to words)
        _returned.value = _returned.value + (project to words)
    }

    /**
     * Posts [text] to [project]'s room. Kept: the room's loop is asked to read at once, so the post shows from the Mac's
     * own record. The answer goes back to the screen, which says what a post that did not go means. A throw on the way
     * (the cookie jar, say) comes out of here; [submit] is the caller that reads it as unsure.
     */
    suspend fun post(mac: String, project: String, text: String): Rooms.PostResult {
        if (text.trim().length > Rooms.postMax) return Rooms.PostResult.Refused(Rooms.tooLong)
        if (text.isBlank()) return Rooms.PostResult.Refused(nothingToPost)
        val session = cookie(mac) ?: return Rooms.PostResult.Refused(notConnected)
        val request = Rooms.postRequest(mac, project, text, session)
            ?: return Rooms.PostResult.Refused(notConnected)
        val reply = send(request)
        val result = Rooms.postResult(reply.status, reply.body)
        if (result is Rooms.PostResult.Posted && _room.value?.project == project) wake()
        return result
    }
}
