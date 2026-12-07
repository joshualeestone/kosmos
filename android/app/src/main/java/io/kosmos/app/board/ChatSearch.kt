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

    /** What the conversation draws while searching: [state] for Conversation, and whether the live ask is among the rows
     *  ([keepsAsk]); when it is not, the screen draws no "answer here" line either (Chat.askingNow reads the last ask of
     *  the rows it is given, which would then be an older one). */
    data class Shown(val state: ChatPoller.State, val keepsAsk: Boolean)

    /**
     * What the conversation draws while the search row is open ([open]) or holds words: the loaded rows (the earlier
     * pages and the latest read) as one list, filtered, with no earlier pages to load or fail (ChatView's searchMode turns
     * them off, so editing the words never loads one under the reader) and, while searching, no phone-sent bubbles (they
     * show once they arrive, if they match). [s] unchanged when neither.
     *
     * The buttons and the asking line stay only with the live ask, and only when the words keep it: dropping the live
     * row must not make an older question the last one, which would draw the Mac's buttons (or "answer here") under words
     * they do not answer. So when the words drop it, every ask left is drawn as answered (no buttons) and [Shown.keepsAsk]
     * is false.
     */
    fun view(s: ChatPoller.State, agentName: String, query: String, open: Boolean): Shown {
        val t = s.thread ?: return Shown(s, true)
        if (!open && !searching(query)) return Shown(s, true)
        val loaded = Chat.shownRows(s.earlier, t)
        val rows = filter(loaded, agentName, query)
        val kept = rows.map { it.id }.toSet()
        // The last ask by either rule: the buttons' (Chat.liveAsk, unreported) and the asking line's (any ask).
        val lastAsks = listOfNotNull(Chat.liveAsk(loaded), loaded.lastOrNull(::isAsk))
        val keepsAsk = lastAsks.all { it.id in kept }
        val shownRows = if (keepsAsk) rows else rows.map { if (isAsk(it)) it.copy(reported = true) else it }
        return Shown(s.copy(
            thread = t.copy(rows = shownRows, choices = if (keepsAsk) t.choices else null),
            earlier = Chat.Earlier(),
            pending = if (searching(query)) emptyList() else s.pending,
        ), keepsAsk)
    }

    private fun isAsk(r: Chat.Row) = r.wayThrough == Chat.WayThrough.QUESTION || r.wayThrough == Chat.WayThrough.PERMISSION

    /** Whether the search turns up nothing: rows are loaded and none match. */
    fun nothingMatches(s: ChatPoller.State, agentName: String, query: String): Boolean {
        val t = s.thread ?: return false
        if (!searching(query)) return false
        val loaded = Chat.shownRows(s.earlier, t)
        return loaded.isNotEmpty() && filter(loaded, agentName, query).isEmpty()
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
