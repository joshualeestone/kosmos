package io.kosmos.app.board

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * kosmos#8046 slice 2: the Agents tab's read loop (BoardClient.run and refresh, with fetchPictures), holding the tab's
 * state (Agents.TabState). Every decision is a pure Agents step; this class only sequences them. Network calls go through
 * [status] and [picture] (suspending; the app wraps the blocking UrlBoardNet in Dispatchers.IO) and waits through
 * [sleep], so the JVM tests script every answer and skip the waits. All state changes are made on the caller's thread
 * (the main thread in the app).
 */
class AgentsPoller(
    private val coordinatorHost: String,
    private val status: suspend (BoardRequest) -> BoardReply,
    private val picture: suspend (BoardRequest) -> BoardBytes,
    private val cookie: suspend (mac: String) -> String?,
    private val now: () -> Long = { System.currentTimeMillis() },
    private val sleep: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
) {
    private val _state = MutableStateFlow(Agents.TabState())
    val state: StateFlow<Agents.TabState> = _state

    fun pageSettled(pageUrl: String?, failed: Boolean) {
        _state.value = Agents.pageSettled(_state.value, pageUrl, failed, coordinatorHost)
    }

    /** The app opened on a tapped notification's page (Agents.pushOpened). */
    fun pushOpened(agentsTab: Boolean) { _state.value = Agents.pushOpened(_state.value, agentsTab) }

    /** A notification tapped while open: the effect to apply to the WebView (Agents.pushTapped). */
    fun pushTapped(url: String, agentsTab: Boolean): Agents.Effect? {
        val step = Agents.pushTapped(_state.value, url, agentsTab)
        _state.value = step.state
        return step.effect
    }

    fun closeBoard(agentsTab: Boolean) { _state.value = Agents.closeBoard(_state.value, agentsTab) }

    fun loadStarted() { _state.value = Agents.loadStarted(_state.value) }

    fun loadFailed(failure: io.kosmos.app.shell.ShellLoad.LoadFailure) { _state.value = Agents.loadFailed(_state.value, failure) }

    fun loadFinished() { _state.value = Agents.loadFinished(_state.value) }

    /** kosmos#8046: a row tapped: its native chat over the list, or the board for a session that is not an agent's
     *  (Agents.rowTapped); the effect to apply to the WebView, or null. */
    fun rowTapped(session: String): Agents.Effect? {
        val step = Agents.rowTapped(_state.value, session, coordinatorHost)
        _state.value = step.state
        return step.effect
    }

    /** The native chat closed (Agents.chatClosed). */
    fun closeChat() { _state.value = Agents.chatClosed(_state.value) }

    /** A chat open before a recreation, put back ([Agents.chatRestored]). */
    fun restoreChat(chat: Agents.OpenChat?) { _state.value = Agents.chatRestored(_state.value, chat) }

    /**
     * The native chat's Mac session ended, or Open on the board was pressed on its failure screen: the effect that opens
     * its web chat instead (Agents.chatHandedBack).
     */
    fun chatHandedBack(session: String): Agents.Effect? {
        val step = Agents.chatHandedBack(_state.value, session, coordinatorHost)
        _state.value = step.state
        return step.effect
    }

    /**
     * One run: reads every [Agents.pollEveryMs] until cancelled (the tab hidden, the web chat or a board page opened
     * over it, the app in the background, another Mac; it reads on under the native chat, [Agents.polls]) or a step
     * ends it (an answer for a Mac no longer asked). A step's effect (the hand-back's
     * load) goes to [onEffect], and the run reads on under the hand-back. Pictures load in a child job that never
     * holds up a read; it is cancelled with the run, and a fetch cancelled part way changes nothing.
     */
    suspend fun run(onEffect: (Agents.Effect) -> Unit): Unit = coroutineScope {
        _state.value = Agents.startRun(_state.value, now())
        var pictures: Job? = null
        while (isActive) {
            val mac = Agents.target(_state.value) ?: break
            val reply = guarded { Agents.statusRequest(mac, cookie(mac))?.let { status(it) } }
            ensureActive()
            val step = Agents.afterRead(_state.value, mac, reply, now())
            _state.value = step.state
            step.effect?.let(onEffect)
            if (step.stop) break
            if (pictures?.isActive != true && _state.value.listMac == mac) pictures = launchPictures(mac)
            sleep(Agents.pollEveryMs)
        }
        pictures?.cancel()
    }

    /**
     * kosmos#11485: the bell. Shows the other level at once, saves it through the Mac's PUT /api/agent-notify, then
     * takes the level from the answer (Agents.muteAnswered). Ignored while a save for this agent is in the air. After
     * the hold, the list's row decides again (each read also drops old holds, so a save whose caller went away lets go
     * at the next read). Call it on the thread [run] runs on, as every other state change here is.
     */
    suspend fun toggleMute(session: String) {
        var mac: String
        var want: Boolean
        var id: Long
        while (true) {
            val before = _state.value
            mac = before.listMac ?: return
            want = !Agents.isMuted(before, session)
            val started = Agents.muteStarted(before, session, want, now()) ?: return
            id = started.muting.getValue(session)
            if (_state.compareAndSet(before, started)) break
        }
        val reply = try {
            // No request means no session to send (the session name was checked at the press): answered as signed out.
            guarded { Agents.muteRequest(mac, cookie(mac), session, want)?.let { status(it) } ?: BoardReply(401, null) }
        } catch (e: CancellationException) {
            // The save's caller went away mid-save, so the outcome is unknown: the save ends, and the next read drops its
            // hold once it is old (Agents.pruneMuteHolds), after which the row decides.
            _state.update { if (it.muting[session] != id) it else it.copy(muting = it.muting - session) }
            throw e
        }
        _state.update { Agents.muteAnswered(it, mac, session, id, want, reply, now()) }
        sleep(Agents.muteHoldMs)
        _state.update { Agents.pruneMuteHolds(it, now()) }
    }

    fun dismissMuteNote() { _state.update(Agents::muteNoteDismissed) }

    /** A read whose cookie or request throws (the WebView's cookie jar mid-update, or no WebView provider) is a miss
     *  (status 0), never a crash, as RoomsPoller's reads. */
    private suspend fun guarded(read: suspend () -> BoardReply?): BoardReply? = try {
        read()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        BoardReply(0, null)
    }

    /** Each picture's request carries the session as it is at that moment (read per request, as the iPhone does); with
     *  none at that moment the picture is skipped, uncounted, and asked for again on a later read. */
    private fun CoroutineScope.launchPictures(mac: String): Job? {
        val wanted = _state.value.feed.agents.filter { Agents.pictureNeedsFetch(it, _state.value.pictures[it.session]) }
        if (wanted.isEmpty()) return null
        return launch {
            for (agent in wanted) {
                val request = try { Agents.avatarRequest(mac, agent.session, cookie(mac)) } catch (e: CancellationException) { throw e } catch (e: Exception) { null } ?: continue
                val got = picture(request)
                ensureActive()
                _state.value = Agents.afterPicture(_state.value, mac, agent, got)
            }
        }
    }
}
