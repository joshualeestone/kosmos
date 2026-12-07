package io.kosmos.app.board

/**
 * kosmos#8046 audit item 7: search in the conversation, ported from the iPhone (kosmos#7089: Board.chatSearching,
 * chatFilter, chatSentWhileSearching and chatNoMatch in BoardLogic.swift, with its LogicTests vectors), which follows the
 * board's own filter. The conversation then shows only the loaded rows the words match: an agent's row when the agent's
 * name holds them, any row whose text holds them, in any case. Nothing is asked of the Mac; earlier pages are not
 * loaded while searching.
 */
object ChatSearch {
    /** Searching only when words are left after trimming: a field of spaces filters nothing. */
    fun searching(query: String): Boolean = query.isNotBlank()

    /** The loaded [rows] the words match, in order; every row when there are no words. */
    fun filter(rows: List<Chat.Row>, agentName: String, query: String): List<Chat.Row> {
        val needle = query.trim().lowercase()
        if (needle.isEmpty()) return rows
        val who = agentName.lowercase()
        return rows.filter { (it.who == Chat.Who.AGENT && who.contains(needle)) || it.text.lowercase().contains(needle) }
    }

    /** What the conversation draws while searching: [state] for Conversation, and whether the "answer here" line may
     *  still be drawn ([asking]); see [view]. */
    data class Shown(val state: ChatPoller.State, val asking: Boolean)

    /**
     * What the conversation draws while the search row is open ([open]) or holds words: the loaded rows (the earlier
     * pages and the latest read) as one list, filtered, with no earlier pages to load or fail (ChatView's searchMode turns
     * them off, so editing the words never loads one under the reader) and, while searching, no phone-sent bubbles (they
     * show once they arrive, if they match). [s] unchanged when neither.
     *
     * Two guards, because filtering can change which ask is the last one:
     * - Buttons: kept only when the words keep the live ask (Chat.liveAsk, the last unreported one). When they drop it,
     *   every ask left is drawn as answered: an older question must never take the Mac's buttons for words it did not ask.
     * - The asking line ([Shown.asking]): Chat.askingNow reads the last ask of any kind and the person's rows after it, so
     *   it may be drawn only when the words keep the live ask, the newest ask of any kind, and every person row after
     *   that ask. Otherwise it could say "answer here" under a question already answered, or under the wrong one.
     */
    fun view(s: ChatPoller.State, agentName: String, query: String, open: Boolean): Shown {
        val t = s.thread ?: return Shown(s, true)
        if (!open && !searching(query)) return Shown(s, true)
        val loaded = Chat.shownRows(s.earlier, t)
        val rows = filter(loaded, agentName, query)
        val kept = rows.map { it.id }.toSet()
        val live = Chat.liveAsk(loaded)
        val keepsLive = live == null || live.id in kept
        val last = loaded.indexOfLast(::isAsk)
        val keepsLast = last < 0 || (loaded[last].id in kept &&
            loaded.drop(last + 1).all { it.who != Chat.Who.PERSON || it.id in kept })
        val shownRows = if (keepsLive) rows else rows.map { if (isAsk(it)) it.copy(reported = true) else it }
        return Shown(s.copy(
            thread = t.copy(rows = shownRows, choices = if (keepsLive) t.choices else null),
            earlier = Chat.Earlier(),
            pending = if (searching(query)) emptyList() else s.pending,
        ), asking = keepsLive && keepsLast)
    }

    private fun isAsk(r: Chat.Row) = r.wayThrough == Chat.WayThrough.QUESTION || r.wayThrough == Chat.WayThrough.PERMISSION

    /** Whether the search turns up nothing: rows are loaded and none match. */
    fun nothingMatches(s: ChatPoller.State, agentName: String, query: String): Boolean {
        val t = s.thread ?: return false
        if (!searching(query)) return false
        val loaded = Chat.shownRows(s.earlier, t)
        return loaded.isNotEmpty() && filter(loaded, agentName, query).isEmpty()
    }

    /** The composer's send while [searching]: [mark] true once the words really go (Chat.submit calls the send only after
     *  they left the box, never when too long or held for a press), false again if the send did not go. */
    suspend fun sending(searching: Boolean, mark: (Boolean) -> Unit, send: suspend () -> Boolean): Boolean {
        if (searching) mark(true)
        return send().also { if (!it && searching) mark(false) }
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
