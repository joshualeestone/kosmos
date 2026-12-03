package io.kosmos.app.board

import io.kosmos.app.board.Board.AllowState
import io.kosmos.app.signin.SignIn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.min
import kotlin.math.pow

/**
 * kosmos#8046 screen 10: asks each of the account's computers, one at a time, to allow this phone. The Android twin of
 * the iPhone's BoardClient.runAllowList and openSession (kosmos#9670), with one addition: the board here is a WebView
 * whose gate page keeps its own key, so a computer that lets this phone in hands its session cookie to [onLetIn],
 * which puts it in the WebView's cookie jar, and the board page opens that computer already let in.
 *
 * Every network call goes through [net] (blocking; the caller's [run] scope must be on an IO dispatcher), and every wait
 * through [sleep], so the JVM tests script each computer's answers and skip the waits.
 */
class AllowList(
    private val net: BoardNet,
    private val coordinator: String,
    private val session: String,
    private val key: () -> SignIn.DeviceKey?,
    private val remembered: String?,
    private val onLetIn: (macUrl: String, cookie: String) -> Unit,
    private val sleep: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
) {
    data class State(
        val rows: List<Board.AllowRow> = emptyList(),
        /** The code the computer being asked shows (its gate's own), or null. */
        val code: String? = null,
        val asking: String? = null,
        /** Read and found no computer this phone can ask: the one-computer screen stays (the iPhone's allowNoList). */
        val noList: Boolean = false,
        /** Kosmos+ refused the list (a 401 or 403): the sign-in is not good for this. */
        val refused: Boolean = false,
    )

    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state

    private var askJob: Job? = null
    private val coordinatorHost = coordinator.removePrefix("https://").substringBefore('/').lowercase()

    /** Skip the computer being asked (or one still waiting): left for later, and the next is asked. */
    fun skip(address: String) {
        _state.value = _state.value.copy(rows = Board.settle(_state.value.rows, address, AllowState.SKIPPED))
        if (_state.value.asking == address) askJob?.cancel()
    }

    /** The answers Ask again keeps: an allow, and a cloud computer's sign-in-again, which asking cannot cure. */
    fun againKeeps(): Map<String, AllowState> = _state.value.rows
        .filter { it.state == AllowState.ALLOWED || it.state == AllowState.SIGN_IN_AGAIN }
        .associate { it.address to it.state }

    /**
     * Reads the list and asks each computer. [keep]: answers to keep from an earlier run (Ask again keeps the allowed
     * ones). Returns when every row is settled, or when it could not be read.
     */
    suspend fun run(keep: Map<String, AllowState> = emptyMap()) {
        var reply = net.send(BoardRequests.macs(coordinator, session))
        var tries = 0
        // Kosmos+ not answering, or an answer that is not the list: tried again (15 s, doubling to two minutes). A
        // sign-out (401) or a refusal (403) is not.
        while (!readable(reply) && reply.status != 401 && reply.status != 403) {
            sleep(backoff(tries++))
            if (!currentCoroutineContext().isActive) return
            reply = net.send(BoardRequests.macs(coordinator, session))
        }
        val listed = Board.parseMacs(reply.body)
        if (reply.status !in 200..299 || listed == null) {
            _state.value = State(refused = true)
            return
        }
        var reachable = Board.reachableMacs(listed, coordinatorHost)
        val rows = Board.allowRows(reachable, remembered)
        if (rows.isEmpty()) {
            _state.value = State(noList = true)
            return
        }
        _state.value = State(rows = rows.map { r -> keep[r.address]?.let { r.copy(state = it) } ?: r })
        var looks = 0
        while (true) {
            while (currentCoroutineContext().isActive) {
                val i = Board.nextToAsk(_state.value.rows) ?: break
                val row = _state.value.rows[i]
                val mac = reachable.firstOrNull { it.address == row.address }
                val url = mac?.let { Board.macURL(it.address, coordinatorHost) }
                if (mac == null || url == null) {
                    settle(row.address, AllowState.ASKING)
                    settle(row.address, AllowState.NOT_ANSWERING)
                    continue
                }
                settle(row.address, AllowState.ASKING)
                _state.value = _state.value.copy(asking = row.address)
                var outcome: Pair<Boolean, AllowState> = false to AllowState.NOT_ANSWERING
                coroutineScope {
                    val job = launch { outcome = ask(mac, url) }
                    askJob = job
                    job.join()
                }
                askJob = null
                _state.value = _state.value.copy(asking = null, code = null)
                val (allowed, ended) = outcome
                settle(row.address, if (allowed) AllowState.ALLOWED else ended)
            }
            if (!currentCoroutineContext().isActive) return
            // None allowed yet and one was offline: while the screen is up the list is read again, and a computer that
            // has come online is asked.
            val rowsNow = _state.value.rows
            if (rowsNow.any { it.state == AllowState.ALLOWED } || rowsNow.none { it.state == AllowState.OFFLINE }) return
            sleep(backoff(looks++))
            if (!currentCoroutineContext().isActive) return
            val again = net.send(BoardRequests.macs(coordinator, session))
            val now = again.takeIf { it.status in 200..299 }?.let { Board.parseMacs(it.body) } ?: continue
            reachable = Board.reachableMacs(now, coordinatorHost)
            val woke = reachable.filter { it.connected && it.usable }.map { it.address }.toSet()
            _state.value = _state.value.copy(rows = _state.value.rows.map { r ->
                if (r.state == AllowState.OFFLINE && r.address in woke) r.copy(state = AllowState.WAITING) else r
            })
        }
    }

    private fun settle(address: String, state: AllowState) {
        _state.value = _state.value.copy(rows = Board.settle(_state.value.rows, address, state))
    }

    private fun readable(r: BoardReply) = r.status in 200..299 && Board.parseMacs(r.body) != null

    private fun backoff(n: Int): Long = (min(15.0 * 2.0.pow(min(n, 3)), 120.0) * 1000).toLong()

    /** Kosmos+'s handoff token for one computer; null with the row's ending when there is none. */
    private fun handoff(mac: Board.Mac): Pair<String?, AllowState> {
        val r = net.send(BoardRequests.handoff(coordinator, session, mac.address, fresh = mac.hosted))
        val token = if (r.status in 200..299) Board.parseHandoffToken(r.body) else null
        if (token != null) return token to AllowState.NOT_ANSWERING
        // A cloud computer that wants a fresher sign-in: only signing in again on this phone cures it.
        if (mac.hosted && r.status == 403 && Board.isStepUpRequired(r.body)) return null to AllowState.SIGN_IN_AGAIN
        return null to AllowState.NOT_ANSWERING
    }

    private sealed class Proof {
        data class Signed(val proof: Board.GateProof) : Proof()
        object Unproven : Proof()
        object Miss : Proof()
    }

    /** The gate page's proof step: a nonce, signed with the sign-in's key over the computer's host (relay gateproof.rs). */
    private fun proof(macUrl: String, host: String, token: String, key: SignIn.DeviceKey?): Proof {
        if (key == null) return Proof.Unproven
        val r = net.send(BoardRequests.nonce(macUrl))
        if (r.status == 0) return Proof.Miss
        // Would give a nonce, but not now: a miss. Any other refusal of the route: an older gate, the token alone.
        if (r.status == 400 || r.status == 403 || r.status == 429 || r.status >= 500) return Proof.Miss
        if (r.status !in 200..299) return Proof.Unproven
        val nonce = Board.parseNonce(r.body) ?: return Proof.Unproven
        return Board.gateProof(host, nonce, token, key)?.let { Proof.Signed(it) } ?: Proof.Unproven
    }

    /**
     * One computer: a handoff, then its gate, asked again every 3 s while it shows Allow. true when it let this phone
     * in; otherwise the row's ending (said no, sign in again, or not answering).
     */
    private suspend fun ask(mac: Board.Mac, url: String): Pair<Boolean, AllowState> {
        val host = url.removePrefix("https://").trimEnd('/')
        var (token, ended) = handoff(mac)
        if (token == null) return false to ended
        val k = try { key() } catch (_: Exception) { null }   // read once per computer, not on every 3 s poll
        var waiting = false
        var fresh = 0
        var misses = 0
        var resigned = 0
        try {
            while (currentCoroutineContext().isActive) {
                val proof = when (val p = proof(url, host, token!!, k)) {
                    is Proof.Signed -> p.proof
                    Proof.Unproven -> null
                    Proof.Miss -> {
                        resigned = 0
                        if (++misses < 3) { sleep(3_000); continue }
                        return false to AllowState.NOT_ANSWERING
                    }
                }
                val r = net.send(BoardRequests.session(url, token, proof))
                if (r.status == 0) {
                    if (++misses < 3) { sleep(3_000); continue }
                    return false to AllowState.NOT_ANSWERING
                }
                val answer = Board.classifySession(r.status, r.body, waiting)
                if (answer != Board.SessionAnswer.Busy && answer != Board.SessionAnswer.Resign) misses = 0
                if (answer != Board.SessionAnswer.Resign) resigned = 0
                when (answer) {
                    Board.SessionAnswer.Admitted -> {
                        Board.sessionCookie(r.setCookies)?.let { onLetIn(url, it) }
                        return true to AllowState.ALLOWED
                    }
                    is Board.SessionAnswer.Pending -> {
                        waiting = true
                        fresh = 0
                        _state.value = _state.value.copy(code = answer.code ?: _state.value.code)
                        sleep(3_000)
                    }
                    Board.SessionAnswer.Retry -> sleep(3_000)
                    Board.SessionAnswer.Busy -> {
                        if (++misses >= 3) return false to AllowState.NOT_ANSWERING
                        sleep(3_000)
                    }
                    Board.SessionAnswer.Resign -> {
                        // A spent nonce, or a cloud computer that has just allowed this key: sign again shortly, five
                        // times in a row at most, then counted as a miss.
                        if (++resigned <= 5) { sleep(300); continue }
                        resigned = 0
                        if (++misses >= 3) return false to AllowState.NOT_ANSWERING
                        sleep(3_000)
                    }
                    Board.SessionAnswer.Denied -> return false to AllowState.SAID_NO
                    is Board.SessionAnswer.Held -> return false to AllowState.NOT_ANSWERING
                    is Board.SessionAnswer.Refused -> {
                        // A cloud computer refuses a sign-in that proved no key, and no fresh handoff cures that.
                        if (mac.hosted && proof == null) return false to AllowState.SIGN_IN_AGAIN
                        // A handoff expires during a long wait for Allow, and a computer that has just started refuses
                        // until it knows its account again: a few fresh ones.
                        if (fresh >= FRESH_HANDOFFS) return false to AllowState.NOT_ANSWERING
                        fresh++
                        sleep(5_000)
                        val (next, why) = handoff(mac)
                        if (next == null) return false to why
                        token = next
                    }
                }
            }
        } catch (e: CancellationException) {
            throw e
        }
        return false to AllowState.NOT_ANSWERING
    }

    companion object {
        const val FRESH_HANDOFFS = 6
    }
}
