package io.kosmos.app.board

import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlin.coroutines.coroutineContext

/**
 * kosmos#8046 slice 3: one agent's conversation, read every [Chat.pollEveryMs] while it is shown, and its sends. Every
 * decision is a pure [Chat] step; this class only sequences them. The network goes through [net] (suspending; the app
 * wraps the blocking UrlBoardNet in Dispatchers.IO), the Mac's gate session through [cookie], and waits through [sleep],
 * so the JVM tests script every answer and skip the waits. Call everything from one thread (the main thread in the app):
 * that is what keeps a read and a send from racing over [state].
 */
class ChatPoller(
    private val mac: String,
    val session: String,
    private val net: suspend (BoardRequest) -> BoardReply,
    private val cookie: suspend () -> String?,
    private val now: () -> Long = { System.currentTimeMillis() },
    private val sleep: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
) {
    data class State(
        val thread: Chat.Thread? = null,
        val etag: String? = null,
        /** A whole window (not only the newest [Chat.firstPage]) has landed. */
        val fullRead: Boolean = false,
        /** Reads in a row with no answer. */
        val failures: Int = 0,
        /** The Mac's own reason it could not give the conversation. */
        val refused: String? = null,
        /** The Mac's session ended: the chat stops reading until the board signs in again. */
        val signedOut: Boolean = false,
        val lastHeard: Long? = null,
        val lastChecked: Long? = null,
        val pending: List<Chat.Pending> = emptyList(),
        /** Rows (by `at`) this phone is sending again now. */
        val flying: Set<String> = emptySet(),
        /** Pending sends (by id) this phone is reading for or sending again now. */
        val retrying: Set<String> = emptySet(),
        /** A line said above the box (a refused Try again). */
        val note: String? = null,
    ) {
        val loading: Boolean get() = thread == null && refused == null && !signedOut && failures < Chat.failuresBeforeNotAnswering
        val notAnswering: Boolean get() = signedOut || failures >= Chat.failuresBeforeNotAnswering
    }

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state
    private var nextId = 0

    /** Reads until cancelled (the chat closed, the app in the background) or the session ends. */
    suspend fun run() {
        _state.value = _state.value.copy(signedOut = false)
        seen()
        while (coroutineContext.isActive) {
            val firstPage = readOnce()
            if (_state.value.signedOut) break
            // The newest page landed: read the whole window straight away rather than after a wait (kosmos#7810). Only
            // then: a whole-window read that fails waits like any other, never a tight loop.
            if (firstPage) continue
            sleep(Chat.pollEveryMs)
        }
    }

    /** One read of the conversation, applied. true when it was the newest page only, and it landed. */
    suspend fun readOnce(): Boolean {
        val s = _state.value
        val (tail, tag) = Chat.threadAsk(s.fullRead, s.thread != null, s.etag)
        val request = Chat.threadRequest(mac, session, cookie(), tail, tag)
        val read = if (request == null) Chat.ThreadRead.SignedOut else Chat.readThread(net(request))
        coroutineContext.ensureActive()
        apply(read, wholeWindow = tail == null)
        return tail != null && read is Chat.ThreadRead.Got
    }

    private fun apply(read: Chat.ThreadRead, wholeWindow: Boolean) {
        val s = _state.value
        val t = now()
        _state.value = when (read) {
            is Chat.ThreadRead.Got -> s.copy(
                thread = read.thread, etag = read.etag, fullRead = s.fullRead || wholeWindow, failures = 0, refused = null,
                lastHeard = t, lastChecked = t, pending = Chat.settled(s.pending, read.thread),
            )
            Chat.ThreadRead.Unchanged -> s.copy(failures = 0, lastHeard = t, lastChecked = t)
            is Chat.ThreadRead.Refused -> s.copy(refused = read.why, failures = 0, lastHeard = t, lastChecked = t)
            Chat.ThreadRead.SignedOut -> s.copy(signedOut = true, lastChecked = t)
            Chat.ThreadRead.NoAnswer -> s.copy(failures = s.failures + 1, lastChecked = t)
        }
    }

    private suspend fun seen() {
        Chat.seenRequest(mac, session, cookie())?.let { net(it) }
    }

    /**
     * Sends [text]. false when it cannot go at all (the words go back into the box); true once a bubble stands for it,
     * whatever the Mac then answers.
     */
    suspend fun send(text: String): Boolean {
        val request = Chat.sendRequest(mac, session, cookie(), text) ?: return false
        val p = Chat.Pending("p${nextId++}", text.trim(), now(), after = _state.value.thread?.let { Chat.newestAt(it.rows) })
        _state.value = _state.value.copy(pending = _state.value.pending + p, note = null)
        val result = Chat.sendResult(net(request))
        settleSend(p.id, Chat.pendingState(result))
        return true
    }

    private fun settleSend(id: String, to: Chat.PendingState) {
        val s = _state.value
        val pending = s.pending.map { if (it.id == id) it.copy(state = to) else it }
        _state.value = s.copy(pending = s.thread?.let { Chat.settled(pending, it) } ?: pending)
    }

    /**
     * Tap to try again on a phone-sent message that failed. One that got no answer may have arrived: read first, and
     * send only if the conversation does not hold it. A second tap while this one runs does nothing.
     */
    suspend fun retryPending(id: String) {
        val s0 = _state.value
        val p = s0.pending.firstOrNull { it.id == id } ?: return
        if (!p.failed || id in s0.retrying) return
        _state.value = s0.copy(retrying = s0.retrying + id)
        try {
            if (p.state == Chat.PendingState.Failed(null)) {
                readOnce()
                if (_state.value.pending.none { it.id == id }) return
            }
            val request = Chat.sendRequest(mac, session, cookie(), p.text) ?: return
            settleSend(id, Chat.PendingState.Sending)
            settleSend(id, Chat.pendingState(Chat.sendResult(net(request))))
        } finally {
            _state.value = _state.value.copy(retrying = _state.value.retrying - id)
        }
    }

    /** Delete a phone-sent message that failed, or one taken that no read has matched. */
    fun delete(id: String) {
        val s = _state.value
        if (s.pending.firstOrNull { it.id == id }?.deletable != true) return
        _state.value = s.copy(pending = s.pending.filter { it.id != id })
    }

    /** Try again on a row the Mac could not deliver (retry_of): the same row, so it stays one message. */
    suspend fun retryRow(row: Chat.Row) {
        val s = _state.value
        val at = row.atRaw ?: return
        val line = Chat.failedLine(row, s.thread?.let { Chat.newestMineAt(it.rows) }, flying = at in s.flying) ?: return
        if (!line.canRetry) return
        val request = Chat.retryRequest(mac, session, cookie(), row.text, at) ?: return
        _state.value = s.copy(flying = s.flying + at, note = null)
        val said = try { Chat.retryResult(net(request)) } finally {
            _state.value = _state.value.copy(flying = _state.value.flying - at)
        }
        if (said.refused) _state.value = _state.value.copy(note = said.said)
        readOnce()
    }
}
