package io.kosmos.app.board

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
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
 * reading beside it, so two newest-page reads are never in the air for one room. Beside it, while the room can be on
 * screen, [runStatus] reads api/status for the room's working line (kosmos#10064): a second loop, of its own kind.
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

    /**
     * A room's box: a post on its way, and the line saying what the last one came to. [stays]: that line says a post did
     * not reach an agent within a day (kosmos#11317), which stays while the person types and is spoken when it comes.
     */
    data class Box(val sending: Boolean = false, val line: String? = null, val stays: Boolean = false)
    /** Each room's box, by project: a post in one room never changes another's. */
    private val _boxes = MutableStateFlow<Map<String, Box>>(emptyMap())
    val boxes: StateFlow<Map<String, Box>> = _boxes
    private fun setBox(project: String, b: Box) { _boxes.value = _boxes.value + (project to b) }

    /** kosmos#11317: by project, the kept post held for an agent, followed quietly by the room's reads ([Rooms.heldStep]). */
    private val heldSays = mutableMapOf<String, Rooms.HeldSay>()

    private fun followHeld(project: String, rows: List<Rooms.Row>) {
        val track = heldSays[project] ?: return
        val step = Rooms.heldStep(track, _boxes.value[project]?.line, rows, names)
        if (step.track == null) heldSays.remove(project) else heldSays[project] = step.track
        // A fresh Box, so `sending` is dropped. Safe because a room has no follower while its post is in flight: submit
        // removes it in the same step that sets sending, and puts the new one back only with the answer, as sending ends.
        if (step.changed) setBox(project, Box(line = step.line, stays = step.line != null))
    }

    /**
     * Words given back after a post that did not go, by project, until the screen takes them ([takeReturned]): a one-shot
     * hand-off (the iPhone's returned/takeReturned), because the draft going "" and back to the same words between two
     * frames is no change the screen could see.
     */
    private val _returned = MutableStateFlow<Map<String, String>>(emptyMap())
    val returned: StateFlow<Map<String, String>> = _returned
    fun takeReturned(project: String) { _returned.value = _returned.value - project }

    /**
     * Words of a not-confirmed post the room now shows (it went after all), by project, until the screen takes them
     * ([takeKept]): a box still holding exactly those words is cleared, so they are not posted twice (the iPhone's kept).
     */
    private val _kept = MutableStateFlow<Map<String, String>>(emptyMap())
    val kept: StateFlow<Map<String, String>> = _kept
    fun takeKept(project: String) { _kept.value = _kept.value - project }

    /**
     * kosmos#10064: each room's posts in the air and the ones that did not go, by project, oldest first (the iPhone's
     * RoomStore.pending). The room draws them as the person's own faded bubbles; a read that shows one drops it.
     */
    private val _pending = MutableStateFlow<Map<String, List<Rooms.Pending>>>(emptyMap())
    val pending: StateFlow<Map<String, List<Rooms.Pending>>> = _pending
    private var pendingIds = 0

    /** A post as it leaves: the room as it was then (the person's own rows, and the newest row's time). */
    private fun pendingFrom(project: String, words: String): Rooms.Pending {
        val rows = _room.value?.takeIf { it.project == project }?.rows.orEmpty()
        return Rooms.Pending("p${++pendingIds}", words.trim(), before = rows.filter { it.byPerson }.map { it.id }.toSet(),
            after = rows.lastOrNull()?.at)
    }

    private fun pendingIn(project: String, id: String): Rooms.Pending? = _pending.value[project]?.firstOrNull { it.id == id }

    private fun putPending(project: String, item: Rooms.Pending) {
        val list = _pending.value[project].orEmpty()
        val i = list.indexOfFirst { it.id == item.id }
        _pending.value = _pending.value + (project to (if (i < 0) list + item else list.toMutableList().also { it[i] = item }))
    }

    /** Delete on a bubble that did not go: it goes, and so do its words waiting to come back into the box. */
    fun discard(project: String, id: String) {
        val p = pendingIn(project, id) ?: return
        _pending.value = _pending.value + (project to _pending.value[project].orEmpty().filterNot { it.id == id })
        _returned.value[project]?.let { if (Rooms.flat(it) == Rooms.flat(p.words)) takeReturned(project) }
    }

    /**
     * After read number [read] showed the room with [rows]:
     * - A post on its way or not confirmed that the rows show is dropped: its row replaces it. A not-confirmed one that
     *   went has its words taken off the hand-back, and a box holding exactly them is cleared.
     * - A kept post goes once a read started after it was kept has landed, matched or not (the board's #6168: kept is
     *   kept). Until then it holds on to the row that shows it, so a later post with the same words is not dropped by
     *   it; for that one read its row and its bubble both show.
     * - A refused post never settles: it did not go.
     * - A row a post took as it went is never another's: it joins every post still here as one from before it, so a
     *   later post with the same words is not dropped by the first one's row on any later read.
     * The rows match the posts in order (oldest first): only one post is in the air at a time, so an older post's row
     * is the older one.
     */
    private fun settle(project: String, rows: List<Rooms.Row>?, read: Int) {
        rows ?: return
        val list = _pending.value[project]?.takeIf { it.isNotEmpty() } ?: return
        val matched = Rooms.settledPosts(list.filter(Rooms::settles), rows)
        val gone = list.filter { if (it.keptAt != null) read > it.keptAt else it.id in matched }.map { it.id }.toSet()
        val claimed = gone.mapNotNull { matched[it] }.toSet()
        if (gone.isEmpty()) return
        for (p in list) {
            if (p.id !in matched || p.line == null) continue
            _returned.value[project]?.let { if (Rooms.flat(it) == Rooms.flat(p.words)) takeReturned(project) }
            if (Rooms.flat(_drafts.value[project].orEmpty()) == Rooms.flat(p.words)) _drafts.value = _drafts.value + (project to "")
            _kept.value = _kept.value + (project to p.words)
            // The could-not-tell line goes only when no other post here is still not confirmed.
            val stillUnsure = list.any { it.id !in gone && it.line == Rooms.postLine(Rooms.PostResult.Unsure) }
            _boxes.value[project]?.let { if (it.line == Rooms.unsureLine && !stillUnsure) setBox(project, it.copy(line = null)) }
        }
        _pending.value = _pending.value + (project to list.filterNot { it.id in gone }.map { if (claimed.isEmpty()) it else it.copy(before = it.before + claimed) })
    }

    /** The board's own page is open over the Projects tab (Close, Back or a tab press closes it). */
    private val _boardOver = MutableStateFlow(false)
    val boardOver: StateFlow<Boolean> = _boardOver

    private var names: Map<String, String> = emptyMap()
    /** Numbers every newest-page read, across rooms; never reset, as each new RoomState starts at landed 0. */
    private var reads = 0
    private val wakeUp = Channel<Unit>(Channel.CONFLATED)
    /** The list loop's own wake: Back from a room reads the list at once (its unread bubble is stale). */
    private val listWakeUp = Channel<Unit>(Channel.CONFLATED)

    /** Reads [mac]'s projects every [Rooms.pollEveryMs] until cancelled (the tab hidden, the board page over it, the app away). */
    suspend fun runList(mac: String) {
        macIs(mac)
        _list.value = Rooms.listRunStarts(_list.value)
        listWakeUp.tryReceive()   // a Back while no list loop ran: this loop reads at once anyway
        while (coroutineContext.isActive) {
            val read = ++listReads
            val reply = guarded { Rooms.projectsRequest(mac, cookie(mac))?.let { send(it) } }
            coroutineContext.ensureActive()
            applyList(read, mac, reply)
            waitOrWake(listWakeUp)
        }
    }

    /**
     * kosmos#10064: a dismiss that did not go, by project: the row's session, the sentence and which failure it was, kept under the notice
     * until its rows change or the room opens again (the iPhone's RoomStore.needsFailed).
     */
    private val _needsFailed = MutableStateFlow<Map<String, Rooms.NeedsFailed>>(emptyMap())
    val needsFailed: StateFlow<Map<String, Rooms.NeedsFailed>> = _needsFailed
    private var failures = 0
    fun clearNeedsFailed(project: String) { _needsFailed.value = _needsFailed.value - project }
    /** Every room's failure line: the room was left or shown again, and a line from an earlier visit says nothing now. */
    fun clearAllNeedsFailed() { _needsFailed.value = emptyMap() }

    /**
     * Dismiss on a needs-you row (the board's pjNeedsDismissClick): the Mac is told, then the list is read again (twice
     * at most, as the board) so the row goes. The sentence to say comes back only once a read has landed; a dismiss that
     * did not go is kept under the notice and said. null: nothing to say (another computer meanwhile, no read landed, or
     * this row's dismiss is already out).
     */
    suspend fun dismissNeeds(mac: String, project: String, row: Rooms.NeedsRow): String? {
        val out = project to row.session
        if (out in _dismissing.value) return null   // one dismiss per row at a time, whatever the screen remembers
        _dismissing.value = _dismissing.value + out
        val gen = macGen
        // A computer change has already forgotten it, and the same pair may since be another computer's dismiss.
        try { return dismissOnce(mac, project, row) } finally { if (gen == macGen) _dismissing.value = _dismissing.value - out }
    }

    /**
     * The rows whose dismiss is out, as (project, session). Kept here, not by the screen, so leaving the tab and coming
     * back while one is out still shows its button waiting (the screen is rebuilt on the way back).
     */
    private val _dismissing = MutableStateFlow<Set<Pair<String, String>>>(emptySet())
    val dismissing: StateFlow<Set<Pair<String, String>>> = _dismissing

    private suspend fun dismissOnce(mac: String, project: String, row: Rooms.NeedsRow): String? {
        val gen = macGen
        // A retry that fails again is a fresh failure, said again: the line goes while the dismiss is out, so its
        // return is a change the room draws and speaks (an equal value would be dropped and heard by nobody).
        if (_needsFailed.value[project]?.session == row.session) clearNeedsFailed(project)   // only this row's own line
        val reply = guarded { Rooms.needsDismissRequest(mac, project, row.session, row.key, cookie(mac))?.let { send(it) } }
        if (gen != macGen) return null
        val said = Rooms.needsDismissSaid(reply?.status ?: 0)
        if (said == Rooms.needsDismissFailed) {
            // Numbered: a retry that fails again without ever waiting (no session to send with) is still a new value.
            _needsFailed.value = _needsFailed.value + (project to Rooms.NeedsFailed(row.session, said, ++failures))
            return said
        }
        clearNeedsFailed(project)   // a dismiss that went clears the project's line, whichever row it was (the iPhone's)
        val landed = readListOnce(mac, gen) || (gen == macGen && readListOnce(mac, gen))
        return if (landed && gen == macGen) said else null
    }

    /**
     * Numbers every list read, the loop's and a dismiss's alike, and the newest one applied: an older read landing after
     * a newer one never replaces it (the iPhone's listApplied), so a dismissed row never comes back from a read that
     * left before the dismiss.
     */
    private var listReads = 0
    private var listApplied = 0

    /** Whether read number [read] was applied (it is not older than one already applied). */
    private fun applyList(read: Int, mac: String, reply: BoardReply?): Boolean {
        if (read < listApplied) return false
        listApplied = read
        _list.value = Rooms.listAfterRead(_list.value, mac, reply, now())
        _needsFailed.value = Rooms.failuresStillShown(_needsFailed.value, _list.value.list)
        return true
    }

    /** One read of the list outside its loop; whether it landed with a list and was applied (the iPhone's loadList). */
    private suspend fun readListOnce(mac: String, gen: Int): Boolean {
        val read = ++listReads
        val reply = guarded { Rooms.projectsRequest(mac, cookie(mac))?.let { send(it) } }
        if (gen != macGen) return false
        val applied = applyList(read, mac, reply)
        return applied && reply != null && reply.status in 200..299 && Rooms.parseProjects(reply.body) != null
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
            heldSays.clear()
            _returned.value = emptyMap()
            _kept.value = emptyMap()
            _pending.value = emptyMap()
            _needsFailed.value = emptyMap()
            _status.value = Rooms.RoomStatus()
            _spokeAt.value = emptyMap()
            knownIds.clear()
            spokeBaseline.clear()
            _dismissing.value = emptySet()   // the old computer's dismisses say nothing about this one's rows
            // A board page over the tab stays: the WebView is the page that moved (a tapped notification for another
            // computer, or the page's own switch), as Agents.pageSettled keeps boardOver. Close then reloads the new
            // computer's Projects page under the list.
        }
        forMac = mac
    }

    /** The list's latest reading of the open room's members, so a sender who joined meanwhile is shown by name. */
    fun members(members: Map<String, String>) { names = members }

    /** A project tapped: its room, empty until its first read. [members]: session to shown name, for the senders. */
    fun open(project: String, members: Map<String, String>) {
        if (_room.value?.project != project) _room.value = Rooms.RoomState(project)
        // kosmos#10064 piece 3b: a visit draws no working line from an earlier visit's status, even for the frame before
        // its status run starts (an old run, cancelled when the room closed, may still have its send out). A run still
        // live here (the list drawn over an open room) may land its answer first: a fresh read, so that line is current.
        notCurrent()
        names = members
        // A wake left over from another room is dropped by the room's loop as it starts (runRoom), which the host starts
        // after every open; dropping it here too guarded nothing a test could tell apart.
    }

    /** The room closes (its session ended, or its project went from the list or was archived). Back from it is [back]. */
    fun close() { _room.value = null; notCurrent() }

    private fun notCurrent() { _status.value = _status.value.copy(readThisRun = false) }

    /**
     * Back from the room, by the person (the Back button, the system Back, a Projects press): the list is read again at
     * once, as the iPhone's (ProjectsView reloads it when the room closes). The room's seen call runs beside its loop:
     * one still fetching its cookie is cancelled with the loop, and one already sent may land after this read, so the
     * unread bubble goes at once only when the Mac has recorded seen first. No room open (a Projects press on the list
     * itself): nothing to come back from, so no read. A Back with no list loop running (the tab away) leaves the wake
     * for the next one, which drops it, its first read being at once anyway. Not from [close]'s other callers: each
     * follows a read of its own, so a second read would learn nothing.
     */
    fun back() {
        if (_room.value == null) return
        close()
        listWakeUp.trySend(Unit)
    }

    fun setDraft(project: String, words: String) {
        _drafts.value = _drafts.value + (project to words)
        // A did-not-reach line stays until the next post, as on the board: typing must not hide a failure.
        _boxes.value[project]?.let { if (it.line != null && !it.stays) setBox(project, it.copy(line = null)) }
    }

    /** The board page is opened over the tab (the caller loads it); closed by [closeBoard]. */
    fun openBoard() { _boardOver.value = true }
    fun closeBoard() { _boardOver.value = false }

    /** kosmos#10064 piece 3b: the open room's own status, for its working line (see [runStatus]). */
    private val _status = MutableStateFlow(Rooms.RoomStatus())
    val status: StateFlow<Rooms.RoomStatus> = _status

    /**
     * Per project, when this phone learned each agent's newest post in the room (the board's ROOM_SPOKE_AT). Grows by
     * one entry per room opened on this computer, as the board's; a computer change forgets it.
     */
    private val _spokeAt = MutableStateFlow<Map<String, Map<String, Long>>>(emptyMap())
    val spokeAt: StateFlow<Map<String, Map<String, Long>>> = _spokeAt
    /**
     * Per project, every row id the room has shown on this computer (its newest-page reads, partial ones included, and
     * its earlier pages), kept across visits: each read's new agent posts are the ones not in it. It only grows, so an
     * earlier page, a short page or a partial read never makes an old post look new and hide its agent.
     */
    private val knownIds = mutableMapOf<String, MutableSet<String>>()
    /**
     * The rooms that have had one whole newest-page read: only then do their known ids count (ROOM_SPOKE_SEEDED). Both
     * are plain collections: only the room loop, [loadOlder] and [macIs] touch them, all on the main thread.
     */
    private val spokeBaseline = mutableSetOf<String>()
    /** The newest status run's number: a cancelled run whose send returns late never touches a newer run's status. */
    private var statusRuns = 0

    /**
     * The open room's own status read, for its working line: the Agents list is read only on its own tab, so its agents
     * can be minutes old here. Reads now, then every [Agents.pollEveryMs], until cancelled. A run starts and ends not
     * current, so the line waits for this visit's first read and never shows an old one on the way back.
     */
    suspend fun runStatus(mac: String) = coroutineScope {
        macIs(mac)
        val gen = macGen
        val run = ++statusRuns
        _status.value = _status.value.copy(readThisRun = false, failures = 0)
        try {
            while (isActive) {
                // Another computer since the last read: not one more request to the old one.
                if (gen != macGen) break
                // The time it was asked: a post that lands while the answer is on its way is then after it, so the line
                // leaves that agent out until the next read (it can only under-claim, the board's direction).
                val askedAt = now()
                val reply = guarded { Agents.statusRequest(mac, cookie(mac))?.let { send(it) } }
                ensureActive()
                if (gen != macGen) break
                _status.value = Rooms.statusAfterRead(_status.value, reply, askedAt)
                sleep(Agents.pollEveryMs)
            }
        } finally {
            // A run cancelled with its send still out ends after the next run began (the app's send is a blocking
            // connection): only the newest run may mark the status not current.
            if (gen == macGen && run == statusRuns) _status.value = _status.value.copy(readThisRun = false)
        }
    }

    /** Reads the open room's newest page now, then every [Rooms.pollEveryMs] (or sooner when [wake]d), until cancelled. */
    suspend fun runRoom(mac: String) = coroutineScope {
        macIs(mac)
        var seenOnce = false
        var lastSeen: String? = null
        var seenJob: Job? = null
        // A wake from a post that landed while no loop ran, or one left from another room: this loop reads at once
        // anyway, and the old wake must not cut its first wait short.
        wakeUp.tryReceive()
        while (isActive) {
            val project = _room.value?.project ?: break
            val read = ++reads
            val reply = guarded { Rooms.roomRequest(mac, project, cookie(mac))?.let { send(it) } }
            ensureActive()
            val current = _room.value
            // Another room opened meanwhile: its own loop (the host starts one per room) reads it; never two at once.
            if (current == null || current.project != project) break
            val next = Rooms.roomAfterRead(current, read, reply, names, now())
            // Only a read that showed the room settles anything: a failed, ended or signed-out one keeps the old rows,
            // which say nothing of what the room holds now (a kept post never vanishes while the room cannot be read).
            val showed = next.landed == read && !next.failed && !next.ended && next.unauthorizedSince == null
            if (showed) {
                // Who spoke in this read: agent posts the room has never shown (kosmos#10064 piece 3b, the iPhone's
                // loadRoom). Stamped before the rows are shown, so a reply never shows a frame under its own working line.
                val (stamps, baselined) = Rooms.stampSpeakers(_spokeAt.value[project].orEmpty(), project in spokeBaseline,
                    knownIds[project], next.rows.orEmpty(), next.partial, now())
                _spokeAt.value = _spokeAt.value + (project to stamps)
                if (baselined) spokeBaseline += project
                knowRows(project, next.rows)
            }
            _room.value = next
            if (showed) settle(project, next.rows, read)
            if (showed) followHeld(project, next.rows.orEmpty())
            if (next.landed == read && seenJob?.isActive != true && Rooms.shouldMarkSeen(next, lastSeen, seenOnce)) {
                seenOnce = true
                lastSeen = next.rows?.lastOrNull()?.id
                // Beside the loop, never awaited by it: the app's send is a blocking connection a timeout cannot cut
                // short, and its answer changes nothing shown (a miss is put right by the next newest post, or the
                // next visit). One at a time. A cancelled loop's scope still waits for it to return before it ends,
                // which holds up nothing: the next loop is its own coroutine, and this one reads no more.
                seenJob = launch { guarded { Rooms.seenRequest(mac, project, cookie(mac))?.let { request -> send(request) } } }
            }
            waitOrWake(wakeUp)
        }
        seenJob?.cancel()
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

    /** The wait between reads ([sleep], which the tests script), cut short by a wake on [wake]. */
    private suspend fun waitOrWake(wake: Channel<Unit>) = coroutineScope {
        val waited = launch { sleep(Rooms.pollEveryMs) }
        select<Unit> {
            waited.onJoin { }
            wake.onReceive { }
        }
        waited.cancel()
    }

    /** The iPhone's roomPostRefusedBeforeSending line for no connection (here: no session for the Mac to send). */
    private val notConnected = "We cannot reach your computer right now, so nothing was posted."
    /** Only for a direct caller of [post]: the screen disables Post for blank words and [submit] returns first. */
    private val nothingToPost = "There is nothing to post."

    /**
     * Ask the room's loop to read now (after a post), instead of reading beside it. The channel is conflated: a wake
     * while a read is on its way cuts the next wait short, one extra read at most, by design.
     */
    fun wake() { wakeUp.trySend(Unit) }

    /**
     * The page before the oldest one shown, by the Mac's own cursor. Nothing when there is none or one is loading. A place
     * the Mac refuses is stepped past and read again, at most [Rooms.olderSteps] times (kosmos#11154).
     */
    suspend fun loadOlder(mac: String) {
        val state = _room.value ?: return
        if (!Rooms.canLoadOlder(state)) return
        var cursor = state.older?.cursor ?: return
        val gen = macGen
        _room.value = state.copy(loadingOlder = true, olderFailed = false)
        var landed = false
        try {
            var stepsLeft = Rooms.olderSteps
            while (true) {
                // Thrown on the way: status 0, which olderAfterRead shows as Try again.
                val asked = cursor
                val reply = guarded { Rooms.roomRequest(mac, state.project, cookie(mac), asked)?.let { send(it) } }
                if (gen != macGen) return   // another computer meanwhile: this page is not its room's
                val current = _room.value ?: return
                if (current.project != state.project) return
                val next = Rooms.olderAfterRead(current, asked, reply, names, stepsLeft)
                _room.value = next
                // Still loading only after a refused place that moved: read again from where it is now.
                if (!next.loadingOlder) break
                cursor = next.older?.cursor ?: break
                stepsLeft--
            }
            // An earlier page's posts are old, never news: known before the next newest read compares with them.
            knowRows(state.project, _room.value?.rows)
            landed = true
        } finally {
            // Cancelled or failed on the way: never leave the room marked as loading, or it could not load again.
            if (!landed && gen == macGen) _room.value?.takeIf { it.project == state.project && it.loadingOlder }?.let { _room.value = it.copy(loadingOlder = false) }
        }
    }

    private fun knowRows(project: String, rows: List<Rooms.Row>?) {
        rows ?: return
        knownIds.getOrPut(project) { mutableSetOf() }.addAll(rows.map { it.id })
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
        val item = pendingFrom(project, words)   // taken before it leaves: a read meanwhile may already show it
        setDraft(project, "")
        setBox(project, Box(sending = true))
        heldSays.remove(project)   // the last post's line goes at the press, and its following with it
        putPending(project, item)
        val result = try {
            post(mac, project, words)
        } catch (e: CancellationException) {
            // The run ended with the post on its way (the app went away): it may have gone, so say so and give it back,
            // unless a read already showed it.
            if (gen == macGen) {
                pendingIn(project, item.id)?.let {
                    giveBack(project, words)
                    putPending(project, it.copy(line = Rooms.postLine(Rooms.PostResult.Unsure)))
                    setBox(project, Box(line = Rooms.unsureLine))
                } ?: setBox(project, Box())
            }
            throw e
        } catch (e: Exception) {
            // Anything else on the way (the cookie jar mid-update, say): it cannot be told, never a box stuck sending.
            Rooms.PostResult.Unsure
        }
        // Another computer meanwhile: its rooms started empty, and these words were for the one before.
        if (gen != macGen) return
        // A read already showed it (it went): not confirmed is then nothing to say, and refused means that row was
        // another post with the same words, so the bubble comes back, marked (the iPhone's settledByRead).
        val shown = pendingIn(project, item.id) == null
        when (result) {
            is Rooms.PostResult.Posted -> pendingIn(project, item.id)?.let { putPending(project, it.copy(keptAt = reads)) }
            is Rooms.PostResult.Refused -> {
                // Shown first: it comes back at the end of the list, as the iPhone appends it.
                putPending(project, (pendingIn(project, item.id) ?: item).copy(line = Rooms.postLine(result)))
                giveBack(project, words)
            }
            Rooms.PostResult.Unsure -> if (!shown) {
                // The live entry, never the one taken at the press: a read meanwhile may have added rows to its before.
                putPending(project, (pendingIn(project, item.id) ?: item).copy(line = Rooms.postLine(result)))
                giveBack(project, words)
            }
        }
        val line = when (result) {
            is Rooms.PostResult.Posted -> result.note   // a held agent counts as placed: nothing said (#11466 ruling)
            is Rooms.PostResult.Refused -> Rooms.postLine(result)
            Rooms.PostResult.Unsure -> if (shown) null else Rooms.unsureLine
        }
        val held = (result as? Rooms.PostResult.Posted)?.held
        if (held != null) heldSays[project] = held
        setBox(project, Box(line = line))
        if (result == Rooms.PostResult.Unsure && !shown) wake()   // read now: it may be in the room already
    }

    /** Words that did not go: into the draft if it is empty, and waiting as [returned] until the box is (never dropped). */
    private fun giveBack(project: String, words: String) {
        if (_drafts.value[project].isNullOrBlank()) _drafts.value = _drafts.value + (project to words)   // typed meanwhile: kept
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
