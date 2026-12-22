package io.kosmos.app.board

import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.coroutines.coroutineContext

/**
 * kosmos#8046 slice 3: one agent's conversation, read every [Chat.pollEveryMs] while it is shown, and its sends. Every
 * decision is a pure [Chat] step; this class only sequences them. The network goes through [net] (suspending; the app
 * wraps the blocking UrlBoardNet in Dispatchers.IO), the Mac's gate session through [cookie], and waits through [sleep],
 * so the JVM tests script every answer and skip the waits. Call everything from one thread (the main thread in the app):
 * that is what keeps a read and a send from racing over [state].
 */
class ChatPoller(
    val mac: String,
    val session: String,
    private val net: suspend (BoardRequest) -> BoardReply,
    private val cookie: suspend () -> String?,
    private val now: () -> Long = { System.currentTimeMillis() },
    private val sleep: suspend (Long) -> Unit = { kotlinx.coroutines.delay(it) },
) {
    data class State(
        /** kosmos#10334: which opening of the chat this is, new on each [reopen] and on a new poller (the process
         *  started again), never on a recreation: the screen keys its saved place on it, so a recreation keeps the reader's
         *  place and a new opening starts at the newest message. */
        val chatOpening: String = "",
        val thread: Chat.Thread? = null,
        val etag: String? = null,
        /** A whole window (not only the newest [Chat.firstPage]) has landed. */
        val fullRead: Boolean = false,
        /** Reads in a row with no answer. */
        val failures: Int = 0,
        /** The Mac's own reason it could not give the conversation. */
        val refused: String? = null,
        /** The Mac's session ended: the chat stops reading, and its host hands back to the board page (which signs in
         *  again), as the Agents list does with an ended session (Agents.afterRead's `ended`). */
        val signedOut: Boolean = false,
        /** The last read the Mac answered (ChatView's lastRead): what "Last checked" says, never a failed attempt. */
        val lastChecked: Long? = null,
        val pending: List<Chat.Pending> = emptyList(),
        /** Rows (by `at`) this phone is sending again now. */
        val flying: Set<String> = emptySet(),
        /** Pending sends (by id) this phone is reading for or sending again now. */
        val retrying: Set<String> = emptySet(),
        /** A line said above the box (a refused Try again, or a typed send waiting on a press). */
        val note: String? = null,
        /** A press on a question's buttons is in the air: its buttons are off, and a typed send waits (kosmos#7016). */
        val pressing: Boolean = false,
        /** The last press that may have gone: the same question's buttons stay off for [Chat.answeredLockMs]. */
        val answered: Chat.Answered? = null,
        /** A lasting choice pressed once, waiting for its second press ([Chat.armStep]). */
        val armed: Chat.Armed? = null,
        /** Why the last press did not go, or that it may have gone, said above the box (in the danger colour) until a send
         *  or press, until a read the Mac answered shows another question or none ([pressLineKey] is the one it was about),
         *  or until the chat is opened again. A refused or unanswered read leaves it, as the iPhone's read does. */
        val pressLine: String? = null,
        val pressLineKey: String? = null,
        /** The question a press may have answered without a sure answer: its buttons say so ([Chat.choicesState]). */
        val unsureKey: String? = null,
        /** The earlier messages loaded above the latest read (kosmos#8046 slice B; ChatView's `earlier`). */
        val earlier: Chat.Earlier = Chat.Earlier(),
        /** kosmos#8046 slice C2 part 3: reactions in the air ("at|emoji"), one toggle of a pill at a time. */
        val reacting: Set<String> = emptySet(),
        /** The last reaction refusal said above the box: only it is cleared by the next reaction that goes. It is told from
         *  other lines by its words, so anything that puts another line in [note] sets this to null too (a null note is
         *  safe either way: it can never equal it). */
        val reactNote: String? = null,
    ) {
        /** A typed send in the air (BoardClient.isSending): a send, a Try again of one, or a Try again of a kept row. */
        val sending: Boolean get() = pending.any { it.state == Chat.PendingState.Sending } || retrying.isNotEmpty() || flying.isNotEmpty()
        val loading: Boolean get() = thread == null && refused == null && !signedOut && failures < Chat.failuresBeforeNotAnswering
        val notAnswering: Boolean get() = failures >= Chat.failuresBeforeNotAnswering
    }

    /** The clock this poller stamps an armed choice and the answered lock with, for the screen to read them against. */
    fun clock(): Long = now()

    private val _state = MutableStateFlow(State(chatOpening = newOpening()))
    val state: StateFlow<State> = _state
    private var nextId = 0
    /** Reads are numbered as they start; an answer is applied only if no later-started read has been applied already,
     *  so the loop's read and a Try again's read can overlap without an older answer putting back an older conversation. */
    private var readsStarted = 0
    private var readApplied = 0

    /** The chat is on screen: [run] is reading for it. Only then is anything marked seen, since /seen from a screen
     *  also acks the needs-you pushes and emails (a Try again finishing after the chat closed marks nothing). */
    private var showing = false
    /** Marked seen once in this opening, after the first read the Mac answered (not before: nothing was shown yet). */
    private var seenThisOpening = false
    /** A read that may not wait on a /seen (a press's, a Try again's) brought a new agent message or question: the
     *  loop's next read sends it (iteration 7 review: that read would not count the row as new any more). */
    private var seenOwed = false

    /** Which run() is the current one: a newer run takes over, and an older loop stops at its next turn. */
    private var runGeneration = 0

    /** Reads until cancelled (the chat closed, the app in the background) or the session ends. A second run on the same
     *  poller (a recreation's new run starting before the old one has unwound) takes over: the older loop stops at its
     *  next turn, so a recreation leaves one loop, never none. Two hosts composed at once are not supported: the older one
     *  would stop reading if the newer one went away first (the wiring shows one chat at a time). */
    suspend fun run() {
        val generation = ++runGeneration
        showing = true
        seenThisOpening = false
        seenOwed = false
        try { kotlinx.coroutines.coroutineScope {
            _state.value = _state.value.copy(signedOut = false)
            while (coroutineContext.isActive && generation == runGeneration) {
                if (_state.value.signedOut) break   // a send found the session ended: no read with the dead cookie
                // Whether this read got an answer, from the read itself: a press's read overlapping it cannot change it.
                var answered = false
                val firstPage = readOnce(markSeen = true) { answered = it }
                if (_state.value.signedOut) break
                // Messages that left the latest window while earlier pages were open are fetched into them, beside the
                // loop (ChatView's fillGap is its own Task): the next read is not held for it, and only the loop's reads
                // start one, so a Try again's or a press's read never waits on it. A failed or moved fill is tried again
                // after the next read; one already running makes this a no-op.
                // Only after an answered read, as the iPhone's (a read that got no answer says the Mac is not there either).
                if (_state.value.earlier.open && answered) launch {
                    // A fill's failure says nothing (the next read tries again), and never ends the read loop beside it.
                    try { fillGap() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { }
                }
                // The newest page landed: read the whole window straight away rather than after a wait (kosmos#7810).
                // Only then: a whole-window read that fails waits like any other, never a tight loop.
                if (firstPage) continue
                sleep(Chat.pollEveryMs)
            }
            // A loop that ends (signed out, or a newer run) does not wait on a fill still in the air.
            coroutineContext[kotlinx.coroutines.Job]?.cancelChildren()
        } } finally {
            if (generation == runGeneration) showing = false
        }
    }

    /** A chat opened again (the poller is kept per Mac and agent): an ended session from before is not this opening's, so
     *  the host does not hand back on a flag left from last time. Also run when the chat stops being the open one
     *  (kosmos#10334, AgentsHost), so a close and an open run it twice; nothing reads the counts it moves as totals. */
    fun reopen() {
        val s = _state.value
        // No thread read, no buttons: what is kept from last time is shown without them until a read brings them back,
        // and asked for whole, since the shown window no longer matches the Mac's body (ChatView.dropChoices).
        val t = s.thread
        // A closed chat's armed choice, its unsure mark and its press line go with it (ChatView's onDisappear). A rotation
        // is not an opening (rememberChatOpening), so it keeps them, as the iPhone's view does. The answered lock and a
        // press in the air stay: they are about the Mac, not the screen.
        // Earlier pages go with the closed chat, as a new ChatView starts with none; an answer still in the air for them is
        // dropped (a new opening). No page is asked for until a whole read of this opening: the kept olderCount is old.
        _state.value = s.copy(signedOut = false, chatOpening = newOpening(),
            thread = t?.let(Chat::withoutChoices), etag = if (t?.let(::drops) == true) null else s.etag,
            armed = null, unsureKey = null, pressLine = null, pressLineKey = null,
            earlier = Chat.Earlier(opening = s.earlier.opening + 1),
            // A reaction's refusal shown in the last opening is that opening's, not this one's (one that lands after this
            // runs is dropped by react's own opening check).
            note = if (s.note != null && s.note == s.reactNote) null else s.note, reactNote = null)
        earlierWaitsFor = readsStarted
        windowThisOpening = false
        chatOpenings++
    }

    /** One read of the conversation, applied. true when it was the newest page only, and it landed. While the chat is
     *  open, a read that brings a new message from the agent marks it seen again, so a reply read here is not left
     *  unread on the board (the iPhone marks seen on each read while open, kosmos#7354).
     *  [markSeen]: the read loop's own reads, and a pull's (kosmos#8046 slice I): a pull that brings the agent's new
     *  message has shown it to the reader, and the loop's next read would not count it as new. A Try again's read
     *  never waits on a /seen, so a slow one cannot hold its message on "sending" for the request's whole timeout (a
     *  pull's dots may wait on one; they go after 20 s at most). A pull racing the loop's first read of an opening can
     *  send /seen twice; each moves the Mac's read cursor to now (server.js, the dmSeen route).
     *  [answered] is told whether this read got the thread or "unchanged" (before an older-than-applied read is
     *  dropped): the read loop's gap fill follows its own read by it. */
    suspend fun readOnce(markSeen: Boolean = false, answered: (Boolean) -> Unit = {}): Boolean {
        val n = ++readsStarted
        val s = _state.value
        val openedAt = chatOpenings
        val (tail, tag) = Chat.threadAsk(s.fullRead, s.thread != null, s.etag)
        val c = readCookie()
        val request = if (c === CookieFailed) null else Chat.threadRequest(mac, session, c as String?, tail, tag)
        // A cookie jar that could not be read is a missed read, not an ended session: no hand-back for a hiccup.
        val read = if (c === CookieFailed) Chat.ThreadRead.NoAnswer
            else if (request == null) Chat.ThreadRead.SignedOut else Chat.readThread(ask(request))
        coroutineContext.ensureActive()
        answered(read is Chat.ThreadRead.Got || read == Chat.ThreadRead.Unchanged)
        // Dropped as older than one already applied: still a first page only while no whole window has landed, so the
        // loop reads the whole window at once (kosmos#7810) whichever read it was that landed.
        if (n < readApplied) return tail != null && _state.value.thread != null && !_state.value.fullRead
        // Only an answer moves the mark: a newer read that got no answer does not make an older good one stale (else a
        // Try again's failed read could drop the read that would have settled its message, and it would be sent twice).
        if (read != Chat.ThreadRead.NoAnswer) readApplied = n
        // A whole window as it is now (a 304 says the whole window shown is): an earlier page may be asked from it.
        if ((read is Chat.ThreadRead.Got && tail == null) || read == Chat.ThreadRead.Unchanged) windowReadShown = n
        // The state as it is now (an overlapping read may have applied meanwhile), not as this read began.
        val shownNewest = _state.value.thread?.rows?.let { Chat.newestAt(it) }?.let { Agents.isoDate(it) }
        val hadThread = _state.value.thread != null
        val shownIds = _state.value.thread?.rows?.mapTo(HashSet()) { it.id }.orEmpty()
        // Whether a whole window had landed before this read: if not, this read may be the whole window arriving under a
        // first page, and the rows it adds above are older ones, not new.
        val wasWhole = _state.value.fullRead
        apply(read, wholeWindow = tail == null)
        // After apply: a read carries from the one before only when that one was this opening's too (begun in it, so a
        // press's read that started before a reopen and landed after it does not count).
        if (((read is Chat.ThreadRead.Got && tail == null) || read == Chat.ThreadRead.Unchanged) &&
            chatOpenings == openedAt) windowThisOpening = true
        // Seen only while the chat shows: once, after this opening's first answered read; then again for an agent row newer
        // by date than the newest shown before (wherever it falls in the read: a Kosmos line or the person's own send can
        // land after it, and the shown newest may be gone from a later read). Older rows a whole window brings under a
        // first page are not new.
        if (showing && (read is Chat.ThreadRead.Got || read == Chat.ThreadRead.Unchanged)) {
            fun newer(r: Chat.Row) = r.atRaw != null && (shownNewest == null || (Agents.isoDate(r.atRaw) ?: Long.MIN_VALUE) > shownNewest)
            // A question or permission not shown before counts too (a needs-you to acknowledge, as the iPhone's
            // markDmSeen ackDue): a live one with no `at`, a dated one newer than shown, or any once the whole window
            // was already in (a reported one is dated by when it was asked, so it can sit above the newest).
            val brought = read is Chat.ThreadRead.Got && hadThread && (read.thread.rows.any { it.id !in shownIds &&
                (it.wayThrough == Chat.WayThrough.QUESTION || it.wayThrough == Chat.WayThrough.PERMISSION) &&
                (it.atRaw == null || wasWhole || newer(it)) } || read.thread.rows.any { it.who == Chat.Who.AGENT && newer(it) })
            if (!markSeen) {
                if (seenThisOpening && brought) seenOwed = true
            } else if (!seenThisOpening) {
                // A seen the Mac did not take is owed: the next read sends it again (the iPhone's markDmSeen runs again so
                // "one that failed is sent again").
                seenThisOpening = seen()
                if (seenThisOpening) seenOwed = false
            } else if (brought || seenOwed) {
                seenThisOpening = seen()
                if (seenThisOpening) seenOwed = false
            }
        }
        return tail != null && read is Chat.ThreadRead.Got && !_state.value.fullRead
    }

    // MARK: earlier messages (kosmos#8046 slice B; ChatView's loadEarlier, fillGap, restartEarlier)

    /** After a moved answer (or a reopen), the read count it was at: no page is asked for until a whole read started
     *  after it has landed ([windowReadShown]), so a page is never asked from a count read before the move. */
    private var earlierWaitsFor: Int? = null
    private var windowReadShown = 0
    /** A whole window has been read in this opening (ChatView's wasFull is per view): only then is the thread shown the
     *  window a carry may compare with. Kept from a closed chat, it is not, and rows it slid out would open earlier rows
     *  in a chat that opens with none. */
    private var windowThisOpening = false
    /** Counts the chat's openings ([reopen]); the earlier pages' own opening number also moves when
     *  pages open from closed, and on a reset, a moved answer and a Try again after one. */
    private var chatOpenings = 0

    /**
     * One page before what is loaded, when the person is at the top of it ([topVisible]) and the open has settled at the
     * newest message ([settled]); never while one loads, never after a failure until [retryEarlier], never before a whole
     * window has landed. The screen is the gate for both (it calls this with them true, once its open has settled and its
     * top shows, and after each read); they are parameters so the tests can say otherwise. Nothing suspends between the
     * check and marking it loading, so two calls never ask for the same page.
     */
    suspend fun loadEarlier(settled: Boolean, topVisible: Boolean) {
        val waitsFor = earlierWaitsFor
        if (waitsFor != null) { if (windowReadShown > waitsFor) earlierWaitsFor = null else return }
        val s = _state.value
        val t = s.thread ?: return
        if (!s.fullRead || !Chat.shouldAsk(settled, topVisible, s.earlier, t.olderCount)) return
        val start = Chat.startLoad(s.earlier, t.olderCount)
        _state.value = s.copy(earlier = start)
        var landed = false
        try {
            val read = older(start.before)
            val next = Chat.finishLoad(_state.value.earlier, read, start.opening) ?: return
            _state.value = _state.value.copy(earlier = next)
            landed = true
            // The thread moved under the page: the next one waits for a read of it as it is.
            if (read == Chat.OlderRead.Moved) earlierWaitsFor = readsStarted
        } finally {
            // Cancelled (the chat closed) or dropped: not left loading for good, and with no failure said.
            if (!landed) _state.value.earlier.let { if (it.opening == start.opening && it.loading) _state.value = _state.value.copy(earlier = it.copy(loading = false)) }
        }
    }

    /** Try again under a failed page: the failure cleared (and, after a thread that kept moving, the pages started again
     *  from the latest read). The screen asks for the page after it. */
    fun retryEarlier() {
        val s = _state.value
        if (s.earlier.because != null) _state.value = s.copy(earlier = Chat.retryEarlier(s.earlier))
    }

    /** earlierFillGap: messages that left the latest window while the chat was open are fetched into the loaded pages, so
     *  nothing falls between them and the latest read. Dropped if a reset came while it ran. Started by [run] after each
     *  read (internal for tests). A page can be in the air with it (as on the iPhone): the page adds rows above the
     *  loaded ones and the fill below them, each by position, so the two do not overlap. */
    internal suspend fun fillGap() {
        val s = _state.value
        val t = s.thread ?: return
        val e0 = s.earlier
        if (!s.fullRead || !e0.open || e0.filling || e0.loading || !Chat.hasGap(e0.end, t.olderCount)) return
        val end = e0.end
        val token = e0.opening
        _state.value = s.copy(earlier = e0.copy(filling = true))
        try {
            var got = emptyList<Chat.Row>()
            var before = t.olderCount
            // Newest page first, each next one ending where the last began, so a page size other than 200 leaves no hole.
            while (before > end) {
                val read = older(before)
                if (_state.value.earlier.opening != token) return
                when (read) {
                    is Chat.OlderRead.Page -> { got = Chat.gapRows(read.rows, read.positions, end) + got; before = read.olderCount }
                    // Moved: start again, and wait for a read of the thread as it is; failed: the next read tries again.
                    Chat.OlderRead.Moved -> {
                        _state.value = _state.value.copy(earlier = Chat.resetEarlier(_state.value.earlier))
                        earlierWaitsFor = readsStarted
                        return
                    }
                    is Chat.OlderRead.Failed -> return
                }
            }
            // The end never moves back. The id filter is a backstop only: carryDropped never runs while a fill is in
            // flight, and its rows' ids are by position (carried|) while a fill's are an earlier page's (older|).
            val e = _state.value.earlier
            val known = e.rows.mapTo(HashSet()) { it.id }
            _state.value = _state.value.copy(earlier = e.copy(rows = e.rows + got.filter { it.id !in known },
                end = maxOf(e.end, t.olderCount), filling = false))
        } finally {
            _state.value.earlier.let { if (it.opening == token && it.filling) _state.value = _state.value.copy(earlier = it.copy(filling = false)) }
        }
    }

    /** One earlier page ending at [before], read with the gate session (none: the board's failure sentence). */
    private suspend fun older(before: Int): Chat.OlderRead {
        val c = readCookie()
        val request = if (c === CookieFailed) null else Chat.olderRequest(mac, session, c as String?, before)
        return if (request == null) Chat.OlderRead.Failed(Chat.olderFailed) else Chat.readOlder(ask(request), before)
    }

    private fun apply(read: Chat.ThreadRead, wholeWindow: Boolean) {
        val s = _state.value
        val t = now()
        _state.value = when (read) {
            is Chat.ThreadRead.Got -> s.copy(
                // A first page that already holds the whole conversation counts as the whole window: no second read.
                thread = read.thread, etag = read.etag, fullRead = s.fullRead || wholeWindow || read.thread.olderCount == 0,
                // kosmos#7265: rows this read slid out of the latest window stay, so nothing above the reader vanishes; only
                // from a whole window read after another (a first page's positions are not the window's).
                earlier = when {
                    // The conversation got shorter under open pages (a message deleted on the board or another phone):
                    // their positions no longer hold, and rows would show twice. Start again, as a moved page does.
                    s.earlier.open && wholeWindow && read.thread.olderCount < s.earlier.end -> Chat.resetEarlier(s.earlier)
                    s.fullRead && wholeWindow && windowThisOpening -> Chat.carryDropped(s.earlier, s.thread, read.thread)
                    else -> s.earlier
                },
                failures = 0, refused = null,
                lastChecked = t, pending = Chat.settled(s.pending, read.thread),
            ).let { n ->
                // A line about a question that is no longer the one up would read as a warning about the next one.
                if (n.pressLine != null && Chat.liveChoices(read.thread)?.key != n.pressLineKey) n.copy(pressLine = null, pressLineKey = null) else n
            }
            // A 304 says what is shown is current, so a refusal shown over it is over too.
            // A 304 keeps whatever the state holds. If buttons were dropped while this read was in the air (its ETag
            // sent before the drop cleared it), they stay away until the next read, which goes without a tag and so
            // comes back whole: at most one poll with no buttons, never a wrong press.
            Chat.ThreadRead.Unchanged -> s.copy(failures = 0, refused = null, lastChecked = t)
            // As the iPhone's ChatView.read: with no whole window yet, the reason is shown on its own, not over a first page.
            // No thread read, no buttons (ChatView.dropChoices): a refused or unanswered read takes them away, and the next
            // read asks for the window whole (no ETag), so a 304 cannot leave them away while the Mac still asks.
            is Chat.ThreadRead.Refused -> s.copy(
                refused = read.why, failures = 0, lastChecked = t,
                thread = if (s.fullRead) s.thread?.let(Chat::withoutChoices) else null,
                etag = if (s.fullRead && s.thread?.let(::drops) != true) s.etag else null,
            )
            Chat.ThreadRead.SignedOut -> s.copy(signedOut = true)
            Chat.ThreadRead.NoAnswer -> s.copy(failures = s.failures + 1,
                thread = s.thread?.let(Chat::withoutChoices), etag = if (s.thread?.let(::drops) == true) null else s.etag)
        }
    }

    /** Whether taking the buttons away changes [t]: then the shown window no longer matches the Mac's body and the next
     *  read asks for it whole. Read off withoutChoices itself, so the two never disagree (a deny-only No on a row that is
     *  not the live ask would still be dropped, and still drop the tag). */
    private fun drops(t: Chat.Thread) = Chat.withoutChoices(t) !== t

    /** Whether it is settled: the Mac took it (a 2xx) or refused it outright (a 4xx, which sending again every read would
     *  not change). Only no answer or a 5xx is owed again. */
    private suspend fun seen(): Boolean {
        val c = readCookie()
        if (c === CookieFailed) return false
        val request = Chat.seenRequest(mac, session, c as String?) ?: return false
        return ask(request).status in 200..499
    }

    /** The network, with a throw read as no answer (status 0), so nothing here can crash the read loop or a tap: the app's
     *  UrlBoardNet never throws, and this keeps that true for any other net. */
    private suspend fun ask(request: BoardRequest): BoardReply =
        try { net(request) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { BoardReply(0, null) }

    /** Stands for a cookie jar that threw (the WebView provider missing or updating), told apart from no cookie at all. */
    private object CookieFailed

    private suspend fun readCookie(): Any? = try { cookie() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { CookieFailed }

    /**
     * Sends [text]. false only for words the board would never take (blank, too long) or a name the app refuses: the words
     * go back into the box. Otherwise a bubble stands for it at once, whatever then happens: with no gate session to send
     * it with, it fails as no answer did on the iPhone (BoardClient.send with no admitted Mac), "Not sent. Tap to try again."
     * [replyTo] (kosmos#8046 slice C2): the `at` of the agent's message it answers; the bubble keeps it.
     */
    suspend fun send(text: String, replyTo: String? = null, attachments: List<String> = emptyList()): Boolean {
        val p = queue(text, replyTo, attachments) ?: return false
        deliverQueued(p)
        return true
    }

    /**
     * kosmos#11478: the part of [send] that decides, with no suspension: the bubble stands at once and is returned, or
     * null for words the board would never take, a name the app refuses, or a press in the air (whose line then says
     * why). [deliverQueued] posts it. Split so a caller (the /giphy preview's Send) knows at the tap whether it went.
     */
    fun queue(text: String, replyTo: String? = null, attachments: List<String> = emptyList()): Chat.Pending? {
        if (!Agents.isAgentSession(session) || !Chat.fitsBoard(text)) return null
        // A press in the air: the words wait in the box, and the line says why (dmChoiceBlocksSend).
        if (holdForPress()) return null
        val p = Chat.Pending("p${nextId++}", text.trim(), now(), after = _state.value.thread?.let { Chat.newestAt(it.rows) },
            replyTo = replyTo?.takeIf { it.isNotEmpty() }, attachments = attachments)
        // The press line goes on the next send (ChatView.send: "The composer line goes on the next send or press").
        _state.value = _state.value.copy(pending = _state.value.pending + p, note = null, reactNote = null, pressLine = null, pressLineKey = null)
        return p
    }

    /** Posts a bubble [queue] made. */
    suspend fun deliverQueued(p: Chat.Pending) {
        deliver(p.id, p.text, p.replyTo, p.attachments)
    }

    /** kosmos#10699: the answer buttons drawn now, and whether they are off ([Chat.offered]). */
    private fun offered(): Chat.Offered? = _state.value.let { Chat.offered(it.thread, it.pending, it.sending || it.pressing) }

    /** Whether a press of [words] on row [rowId] would send: that row still offers them and nothing is in the air. */
    fun canAnswer(rowId: String, words: String): Boolean = offered()?.let { !it.off && it.rowId == rowId && words in it.options } == true

    /**
     * kosmos#10699: an answer pressed: its words go as the person's own message, never as a reply to one, and what is in
     * the box stays (the iPhone's answerWith). false when nothing was sent. [send] puts the bubble up before it waits on
     * anything, so a second press in the same moment finds the buttons off.
     */
    suspend fun answer(rowId: String, words: String): Boolean {
        if (!canAnswer(rowId, words) || !send(words)) return false
        readOnce()
        return true
    }

    /** Posts a pending message and settles it by the answer. Cancelled part way (the chat closed), it is left failed with
     *  no answer, never stuck sending: the read-first Try again finds it if it did arrive. */
    private suspend fun deliver(id: String, text: String, replyTo: String?, attachments: List<String> = emptyList()) {
        try {
            val c = readCookie()
            val request = if (c === CookieFailed) null else Chat.sendRequest(mac, session, c as String?, text, replyTo, attachments)
            val reply = request?.let { ask(it) }
            val result = if (reply == null) Chat.SendResult.NoAnswer else Chat.sendResult(reply)
            settleSend(id, Chat.pendingState(result))
            // An ended session on a send hands back to the board as a read's does, rather than inviting Try again against
            // it (the iPhone reads it as a refusal; here the board page signs in again).
            if (reply != null && Agents.sessionEnded(reply.status, reply.contentType)) _state.value = _state.value.copy(signedOut = true)
        } catch (e: kotlinx.coroutines.CancellationException) {
            settleSend(id, Chat.PendingState.Failed(null))
            throw e
        } catch (e: Exception) {
            // Anything else part way (the net or the session read throwing): failed with no answer, never stuck sending.
            settleSend(id, Chat.PendingState.Failed(null))
        }
    }

    private fun settleSend(id: String, to: Chat.PendingState) {
        val s = _state.value
        val pending = s.pending.map { if (it.id == id) it.copy(state = to) else it }
        _state.value = s.copy(pending = s.thread?.let { Chat.settled(pending, it) } ?: pending)
    }

    /**
     * Tap to try again on a phone-sent message that failed. One that got no answer may have arrived: read first, and
     * send only if the conversation does not hold it. A read that gets no answer either settles nothing, and the message
     * is sent anyway, as the iPhone's BoardClient.retry does (so a flaky connection can still duplicate it). A second
     * tap while this one runs does nothing. [dropReply] (kosmos#8046 slice C2, BoardClient.retryWithoutReply): Send as a
     * new message, for a reply the Mac refused because its original is gone. The reply is dropped as the message is sent
     * again, not before: a retry that sends nothing (the read found it kept, or the session ended) keeps it. Once sent
     * without it, the message stays a plain one even if that send fails too, so its Try again is a plain retry, as on the
     * iPhone (BoardClient.retry, dropReply).
     */
    suspend fun retryPending(id: String, dropReply: Boolean = false) {
        val s0 = _state.value
        val p = s0.pending.firstOrNull { it.id == id } ?: return
        if (!p.failed || id in s0.retrying) return
        // A Try again types into the same window: once it is offered, it waits for a press in the air (BoardClient.retry,
        // sendWhenFree).
        if (holdForPress()) return
        _state.value = s0.copy(retrying = s0.retrying + id)
        try {
            // Only one that got no answer may have arrived: a refusal with a reason was not kept (sendResult reads a kept
            // row as Kept, never Refused), so it goes straight out, as the iPhone's retry (`state == .failed(reason: nil)`).
            if (p.state == Chat.PendingState.Failed(null)) {
                readOnce()
                if (_state.value.pending.none { it.id == id }) return
                // The read found the session ended: nothing is sent with it, the host hands back to sign in again.
                if (_state.value.signedOut) return
            }
            val replyTo = if (dropReply) null else _state.value.pending.firstOrNull { it.id == id }?.replyTo
            _state.value = _state.value.let { s -> s.copy(pending = s.pending.map { if (it.id == id) it.copy(replyTo = replyTo) else it }) }
            settleSend(id, Chat.PendingState.Sending)
            deliver(id, p.text, replyTo, p.attachments)
        } finally {
            _state.value = _state.value.copy(retrying = _state.value.retrying - id)
        }
    }

    /**
     * A press on one of [choices]' buttons (ChatView.press with BoardClient.press). A lasting choice's first press only
     * arms it. Nothing is sent while a press or a typed send is in the air, or while the same question was just
     * answered. The result: nothing sent (null), sent, may have gone, or refused with the Mac's reason, which goes on
     * the line above the box; then the conversation is read again. [macName] names the computer in the refusal said
     * when the session cannot be read (the cookie jar failing).
     *
     * Where this differs from the iPhone, each unreachable from the screen or deliberate:
     * - No gate session at all, or an ended one (a 401, the gate's sign-in page): hands back to sign in, as a read does
     *   here (a send hands back only on an ended one); the iPhone reads both as a refusal.
     * - The answered lock is checked here too (the iPhone leaves it to its buttons being off), so a tap that lands as
     *   they turn off cannot answer twice.
     * - A press on a question the conversation no longer holds (dropped, or another one now) sends nothing; the
     *   iPhone relies on its buttons being gone.
     * - The guards run before the arm step, and the arm, unsure mark and press line are cleared only once they pass:
     *   the iPhone's view does both regardless. The buttons are off whenever a guard would refuse, so no tap reaches it.
     */
    suspend fun press(
        option: Chat.ChoiceOption, choices: Chat.Choices, macName: String? = null,
        /** The result as soon as it is known, before the read after it (the host's haptics, ChatView's switch before its
         *  read); not called when nothing was sent. */
        onResult: (Chat.PressResult) -> Unit = {},
    ): Chat.PressResult? {
        val s0 = _state.value
        // The question pressed must still be the one the conversation holds: a tap on a frame drawn before a drop (no
        // thread read) or a reopen sends nothing, so "no thread read, no buttons" holds here and not only on screen.
        if (s0.thread?.let(Chat::liveChoices)?.key != choices.key) return null
        if (s0.pressing || s0.sending || Chat.answeredNow(s0.answered, choices.key, now()) != null) return null
        when (val step = Chat.armStep(s0.armed, option, choices.key, now())) {
            Chat.ArmStep.Ignore -> return null
            is Chat.ArmStep.Arm -> { _state.value = s0.copy(armed = step.armed); return null }
            Chat.ArmStep.Send -> {}
        }
        _state.value = s0.copy(pressing = true, answered = null, armed = null, unsureKey = null, pressLine = null, pressLineKey = null)
        var result: Chat.PressResult? = null
        var ended = false
        try {
            val c = readCookie()
            // No gate session: signed out, as a read with none is, so the host hands back to sign in; nothing was sent.
            ended = c == null
            val request = if (c === CookieFailed || c == null) null else Chat.pressRequest(mac, session, c as String, option, choices)
            // A cookie jar that could not be read (or, unreachably, a request that cannot be built): nothing was sent and
            // the line names the computer, as the iPhone's does when it is not connected (kosmos#7197). The read after
            // it then decides the buttons: one that also fails takes them away (no thread read, no buttons), as on the
            // iPhone.
            result = if (ended) null else if (request == null) Chat.PressResult.Refused(Chat.unreachableTitle(macName) + ". Try again in a moment.") else {
                val reply = ask(request)
                // An ended session hands back to sign in, as a send's does; nothing was typed.
                ended = Agents.sessionEnded(reply.status, reply.contentType)
                if (ended) null else Chat.pressResult(reply)
            }
        } finally {
            // Cancelled part way (the chats were forgotten, an account change): only the buttons come back on; the answer,
            // if any, belongs to the chat before (BoardClient.press's epoch check).
            val s = _state.value
            val r = result
            _state.value = s.copy(
                pressing = false,
                signedOut = s.signedOut || ended,
                answered = if (r != null && r.mayHaveSent) Chat.Answered(choices.key, now(), sure = r == Chat.PressResult.Sent, n = option.n) else s.answered,
                pressLine = when (r) { is Chat.PressResult.NotSure -> r.line; is Chat.PressResult.Refused -> r.line; Chat.PressResult.Sent -> null; null -> s.pressLine },
                pressLineKey = if (r != null) choices.key else s.pressLineKey,
                unsureKey = if (r is Chat.PressResult.NotSure) choices.key else s.unsureKey,
                note = if (s.note == Chat.choiceWaitLine) null else s.note,
            )
        }
        result?.let(onResult)
        if (result != null) readOnce()
        return result
    }

    /** true when a press is in the air: a typed send or a Try again waits, and the line above the box says why
     *  ("Still sending your choice. Try again in a moment."); it goes when the press has, or when the person types. */
    fun holdForPress(): Boolean {
        if (!_state.value.pressing) return false
        _state.value = _state.value.copy(note = Chat.choiceWaitLine, reactNote = null)
        return true
    }

    /**
     * Toggles the person's reaction [emoji] on the agent's message at [at] (ChatView.reactTo with BoardClient.react). The
     * answer's pills repaint that one row at once, in the latest read and in an earlier page (the next read confirms); a
     * refusal is said above the box, and the next reaction that goes clears it if it is still the line shown. null when
     * the same pill is already in the air (a quick second tap would race the first). An answer that lands after the chat
     * was opened again still repaints (the pills are the Mac's own, fresh), but a refusal is not said in the new opening,
     * as the iPhone drops an answer from before its chats were forgotten.
     */
    suspend fun react(emoji: String, at: String): Chat.ReactResult? {
        val key = "$at|$emoji"
        if (key in _state.value.reacting) return null
        _state.value = _state.value.copy(reacting = _state.value.reacting + key)
        val opening = _state.value.chatOpening
        var ended = false
        try {
            val result = try {
                val c = readCookie()
                val request = if (c === CookieFailed) null else Chat.reactRequest(mac, session, c as String?, at, emoji)
                val reply = request?.let { ask(it) }
                // An ended session hands back to sign in again, as a send's does.
                if (reply != null && Agents.sessionEnded(reply.status, reply.contentType)) { _state.value = _state.value.copy(signedOut = true); ended = true }
                if (reply == null) Chat.ReactResult.Refused(Chat.reactCouldNot) else Chat.reactResult(reply)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                Chat.ReactResult.Refused(Chat.reactCouldNot)
            }
            val s = _state.value
            _state.value = when (result) {
                is Chat.ReactResult.Reacted -> {
                    val thread = s.thread?.let { t -> t.copy(rows = Chat.withReactions(t.rows, result.at, result.pills)) }
                    val earlier = if (s.earlier.rows.any { it.atRaw == result.at }) s.earlier.copy(rows = Chat.withReactions(s.earlier.rows, result.at, result.pills)) else s.earlier
                    val clears = s.reactNote != null && s.note == s.reactNote
                    s.copy(thread = thread, earlier = earlier, note = if (clears) null else s.note, reactNote = if (clears) null else s.reactNote)
                }
                // Not said in a later opening, nor when the session ended (the host hands back to sign in; a Try again
                // says nothing there either).
                is Chat.ReactResult.Refused -> if (s.chatOpening != opening || ended) s else s.copy(note = result.why, reactNote = result.why)
            }
            return result
        } finally {
            _state.value = _state.value.copy(reacting = _state.value.reacting - key)
        }
    }

    /** The line above the box goes once the person types again. */
    fun clearNote() { if (_state.value.note != null) _state.value = _state.value.copy(note = null, reactNote = null) }

    /** Delete a phone-sent message that failed, or one taken that no read has matched. */
    fun delete(id: String) {
        val s = _state.value
        if (s.pending.firstOrNull { it.id == id }?.deletable != true) return
        _state.value = s.copy(pending = s.pending.filter { it.id != id })
    }

    /** Try again on a row the Mac could not deliver (retry_of): the same row, so it stays one message. The row is marked
     *  flying only after the session read, so a press tapped during that read goes and this Try again is the one held
     *  back, with the wait line (BoardClient.sendAgain marks first, so there the press is the one refused). Either way
     *  only one of them is in the air, and the person sees why the other did not go. True when the Try again was refused
     *  (no session to send it with, or the Mac's no), which buzzes (ChatHaptics); a held-back tap is not a refusal. */
    suspend fun retryRow(row: Chat.Row): Boolean {
        val at = row.atRaw ?: return false
        // Offered at all? Checked first, as the iPhone's sendAgain does, so a tap on a row not offered says nothing.
        val offered = _state.value.let { s0 -> Chat.failedLine(row, s0.thread?.let { Chat.newestMineAt(it.rows) }, flying = at in s0.flying) }
        if (offered?.canRetry != true) return false
        // As retryPending: once offered, nothing types into the window while a press is in the air (BoardClient.sendAgain).
        if (holdForPress()) return false
        // The session is read before the state: reading it suspends, and a read, a send or a second tap may land meanwhile,
        // so the state is read (and the tap checked) only after, with no suspension before it is marked flying.
        val c = readCookie()
        val request = if (c === CookieFailed) null else Chat.retryRequest(mac, session, c as String?, row.text, at)
        if (request == null) {
            // No gate session to send it with: said, as the iPhone's refused Try again says it, unless a press went into
            // the air during the read, which is then the reason given (the wait line).
            if (holdForPress()) return false
            _state.value = _state.value.copy(note = Chat.sentence("we could not send it again"), reactNote = null)
            return true
        }
        val s = _state.value
        // The row as the latest read shows it (a read may have landed while the session was read): placed by now, no retry.
        val latest = s.thread?.rows?.firstOrNull { it.atRaw == at } ?: row
        val line = Chat.failedLine(latest, s.thread?.let { Chat.newestMineAt(it.rows) }, flying = at in s.flying) ?: return false
        if (!line.canRetry) return false
        // Again after the session read, which suspends: a press may have gone into the air meanwhile (its guard saw no
        // row flying yet), and a key and a paste must never be in the air together. Nothing suspends from here until the
        // row is marked flying, which turns the buttons off (BoardClient.sendAgain checks and marks with no gap).
        if (holdForPress()) return false
        _state.value = _state.value.copy(flying = _state.value.flying + at, note = null, reactNote = null)
        // The row stays flying through the read after, so no moment shows its old "try again" between the answer and the
        // read that brings the row as it now is (ChatView.tryAgain's retrySettling); a second tap there does nothing.
        try {
            val reply = ask(request)
            // An ended session hands back to sign in, as a send does, rather than saying the message was not sent again.
            if (Agents.sessionEnded(reply.status, reply.contentType)) { _state.value = _state.value.copy(signedOut = true); return false }
            val said = Chat.retryResult(reply)
            if (said.refused) _state.value = _state.value.copy(note = said.said, reactNote = null)
            readOnce()
            return said.refused
        } finally {
            _state.value = _state.value.copy(flying = _state.value.flying - at)
        }
    }
}

/** A new opening's id (ChatPoller.State.chatOpening): never one an earlier process used, so a place saved by that one is
 *  not taken for this one's. */
private fun newOpening(): String = java.util.UUID.randomUUID().toString()
