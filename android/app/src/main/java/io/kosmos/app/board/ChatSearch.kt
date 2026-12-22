package io.kosmos.app.board

/**
 * kosmos#8046 audit item 7: search in the conversation, ported from the iPhone (kosmos#7089: Board.chatSearching,
 * chatFilter, chatSentWhileSearching and chatNoMatch in BoardLogic.swift, with its LogicTests vectors), which follows the
 * board's own filter. The conversation then shows only the loaded rows the words match: an agent's row when the agent's
 * name holds them, any row whose text holds them, in any case. Nothing is asked of the Mac; earlier pages are not
 * loaded while searching.
 */
object ChatSearch {
    /** The words as matched (trimmed, any case): the screen opens a new list each time they change. */
    fun needle(query: String): String = query.trim().lowercase()

    /** Searching only when words are left after trimming: a field of spaces filters nothing. */
    fun searching(query: String): Boolean = query.isNotBlank()

    /** The loaded [rows] the words match, in order; every row when there are no words. */
    fun filter(rows: List<Chat.Row>, agentName: String, query: String): List<Chat.Row> {
        val needle = needle(query)
        if (needle.isEmpty()) return rows
        val who = agentName.lowercase()
        return rows.filter { (it.who == Chat.Who.AGENT && who.contains(needle)) || it.text.lowercase().contains(needle) }
    }

    /** What the conversation draws while searching: [state] for Conversation, whether the "answer here" line may still
     *  be drawn ([asking], see [view]), and [loaded] (null when not in search mode). */
    data class Shown(val state: ChatPoller.State, val asking: Boolean, val loaded: Loaded? = null)

    /**
     * The whole conversation as loaded, for reply lines while the search row is open (ChatView's headFor and
     * hiddenHeads): a reply's line looks its original up in every loaded row ([rows], with [olderLeft] as the normal view
     * counts it), so a match whose original did not match still names it rather than saying it is unavailable; and while
     * [searching], no reply line is hidden under its original, since a filtered list puts rows next to each other that
     * are not. [newestMineAt] is the normal view's (Chat.newestMineAt over the latest read), so "try again" stays on the
     * row it would be on there: never on an older failed message of the person's whose newer one the words dropped.
     */
    data class Loaded(val rows: List<Chat.Row>, val olderLeft: Int, val searching: Boolean, val newestMineAt: String?)

    /**
     * What the conversation draws while the search row is open ([open]) or holds words: the loaded rows (the earlier
     * pages and the latest read) as one list, filtered, with no earlier pages to load or fail (ChatView's searchMode turns
     * them off, so editing the words never loads one under the reader) and, while searching, no phone-sent bubbles (they
     * show once they arrive, if they match). [s] unchanged when neither.
     *
     * Two guards, because filtering, and folding the earlier pages into the rows, can change which ask is the last one.
     * The normal view reads its asks from the latest read alone ([t].rows); the search view may draw buttons or the
     * asking line only where the normal view would, never on an older row:
     * - Buttons: kept only when the live ask (Chat.liveAsk, the last unreported one) of all the loaded rows is the latest
     *   read's own, and the words keep it. Otherwise every ask left is drawn as answered: an older question must never
     *   take the Mac's buttons for words it did not ask.
     * - The asking line ([Shown.asking]): Chat.askingNow reads the last ask of any kind and the person's rows after it,
     *   so it may be drawn only when the buttons stay, the newest ask of any kind is the latest read's own and kept, and
     *   so is every person row after it (stricter than askingNow, which skips a reply with a note under it: on the safe
     *   side).
     *   Otherwise it could say "answer here" under a question already answered, or under the wrong one.
     */
    fun view(s: ChatPoller.State, agentName: String, query: String, open: Boolean): Shown {
        val t = s.thread ?: return Shown(s, true)
        if (!open && !searching(query)) return Shown(s, true)
        val loaded = Chat.shownRows(s.earlier, t)
        val rows = filter(loaded, agentName, query)
        val kept = rows.map { it.id }.toSet()
        val live = Chat.liveAsk(loaded)
        val keepsLive = live?.id == Chat.liveAsk(t.rows)?.id && (live == null || live.id in kept)
        val last = loaded.indexOfLast(::isAsk)
        val lastIsLatestReads = loaded.getOrNull(last)?.id == t.rows.lastOrNull(::isAsk)?.id
        val lastKept = last < 0 || loaded[last].id in kept
        val repliesKept = last < 0 || loaded.drop(last + 1).all { it.who != Chat.Who.PERSON || it.id in kept }
        val keepsLast = lastIsLatestReads && lastKept && repliesKept
        // `reported` here only takes buttons away (Chat.choicesFor, Chat.liveAsk); it changes nothing else a row draws.
        val shownRows = if (keepsLive) rows else rows.map { if (isAsk(it)) it.copy(reported = true) else it }
        return Shown(s.copy(
            thread = t.copy(rows = shownRows, choices = if (keepsLive) t.choices else null),
            // Every earlier-page field to its default (none open, loading, failed or moving): Conversation reads only
            // open, before, loading and because today; a new reader of the others sees defaults while searching.
            earlier = Chat.Earlier(),
            pending = if (searching(query)) emptyList() else s.pending,
        ), asking = keepsLive && keepsLast,
            loaded = Loaded(loaded, olderLeft(s.earlier, t), searching(query), Chat.newestMineAt(t.rows)))
    }

    /** How many older messages are not loaded, as the conversation counts them for reply lines: one rule, read by the
     *  normal view (Conversation) and by [view], so the two cannot drift. */
    fun olderLeft(e: Chat.Earlier, t: Chat.Thread): Int = if (e.open) e.before else t.olderCount

    private fun isAsk(r: Chat.Row) = r.wayThrough == Chat.WayThrough.QUESTION || r.wayThrough == Chat.WayThrough.PERMISSION

    /** Whether the search turns up nothing: something is there to search ([s], the state before [view]: loaded rows, or
     *  sends on their way, which searching hides) and no row matches ([shown], what [view] made of it). With neither, the
     *  conversation is empty and says so itself. */
    fun nothingMatches(s: ChatPoller.State, shown: Shown, query: String): Boolean {
        val t = s.thread ?: return false
        if (!searching(query)) return false
        val something = Chat.shownRows(s.earlier, t).isNotEmpty() || s.pending.isNotEmpty()
        return something && shown.state.thread?.rows?.isEmpty() == true
    }

    /** kosmos#11478: a GIF sent from its preview gets the line [sending] gives a typed send, when the chat took it ([refused] null). */
    fun gifSentWhileSearching(searching: Boolean, refused: String?): Boolean = searching && refused == null

    /**
     * The composer's send while [searching]: [mark] true as the words go out (Chat.submit calls the send only once they
     * left the box, never when too long or held for a press), so the line shows while the send is out; false again when
     * the send did not go, threw, or this screen's wait was cancelled while the screen lives on. Accepted: a recreation
     * saves the line before the old screen's wait is cancelled, so it stays on the new one while the poller finishes the
     * send; if that send then fails, the line says it shows once it arrives for a message that did not go.
     */
    suspend fun sending(searching: Boolean, mark: (Boolean) -> Unit, send: suspend () -> Boolean): Boolean {
        if (searching) mark(true)
        var went = false
        try {
            went = send()
            return went
        } finally {
            if (searching && !went) mark(false)
        }
    }

    /** The line under the box after a message is sent while searching: it shows once it arrives, and only if it
     *  matches. */
    const val sentWhileSearching = "Once it arrives, your message shows only if it matches the search."

    /** Said where the conversation was, when loaded rows exist and none match (the board's sentence). */
    fun noMatch(query: String): String =
        "Nothing here matches \"${query.trim()}\". Clearing the search brings the conversation back."

    /** The magnifier's label, as the iPhone's. */
    const val searchAction = "Search this conversation"

    /** The field's own label and the button that clears it and puts it away. */
    const val fieldLabel = "Search"
    const val closeAction = "Close search"
}
