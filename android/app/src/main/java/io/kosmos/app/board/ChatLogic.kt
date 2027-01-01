package io.kosmos.app.board

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * kosmos#8046 slice 3: one agent's conversation, natively (the iPhone's "One agent's conversation" in
 * ios/Kosmos/BoardLogic.swift, read from origin/main). Pure: every request, every reading of an answer and every layout
 * decision is here, so the JVM tests pin them; ChatPoller only sequences them and ChatScreen only draws them.
 * Wording is the iPhone's, word for word.
 */
object Chat {

    /** What a kept row's Copy text copies, or null where it has no menu: a message from the person or the agent (not a
     *  Kosmos line or a way-through line), with words. The text as the Mac holds it, Markdown marks included, as the
     *  iPhone's MessageActionTarget text (row.text). Unlike the iPhone (any text not empty), text of only spaces and new
     *  lines has no menu: there is nothing to copy. */
    fun copyText(r: Row): String? = r.text.takeIf { r.who != Who.KOSMOS && r.wayThrough == null && it.isNotBlank() }

    /** kosmos#8046, E1's follow-up: what a message drawn as file cards copies, or null for none: the words shown above the
     *  cards (ChatFiles.wordsShown), never the file names the Mac writes as its text for files alone. The iPhone's
     *  FilesBubble sheet (`text: Board.wordsShown(row.text, files:)`, "the words shown, none for files alone"). As
     *  [copyText], words of only spaces and new lines copy nothing, and a Kosmos line copies nothing. */
    fun copyTextOfFiles(r: Row): String? =
        ChatFiles.wordsShown(r.text, r.files).takeIf { r.who != Who.KOSMOS && it.isNotBlank() }

    /** The items of a message's long-press menu. */
    enum class MenuItem { REACT, REPLY, COPY }

    /** What a message's long press offers, in the menu's order (the iPhone's sheet: the quick reactions, Reply, then Copy
     *  text): each only where it applies, so a message of only files has no Copy text but still offers Reply and the
     *  reactions on the agent's own (E1's follow-up). Empty means no menu, and no long press. */
    fun menuItems(copy: String?, reply: Boolean, react: Boolean): List<MenuItem> =
        listOfNotNull(MenuItem.REACT.takeIf { react }, MenuItem.REPLY.takeIf { reply }, MenuItem.COPY.takeIf { copy != null })

    /** The same items in TalkBack's order: Reply, the reactions, Copy text (ChatView's replyActions, then the bubble's
     *  copy). */
    fun actionOrder(items: List<MenuItem>): List<MenuItem> =
        listOf(MenuItem.REPLY, MenuItem.REACT, MenuItem.COPY).filter { it in items }

    /** What each file card offers TalkBack, in the iPhone's order for a FilesBubble row (ChatView's replyActionList: the
     *  reactions, then Reply). Copy text stays on the words above the cards, where its text is: on a card it would read
     *  as copying the card (filemenu reviews 2 and 5). */
    fun cardItems(items: List<MenuItem>): List<MenuItem> =
        listOf(MenuItem.REACT, MenuItem.REPLY).filter { it in items }

    /** What the words above file cards offer TalkBack: the cards' order, then Copy text, so one file message reads its
     *  actions in one order from the words to each card (filemenu review 7). */
    fun filesWordsOrder(items: List<MenuItem>): List<MenuItem> =
        cardItems(items) + listOf(MenuItem.COPY).filter { it in items }

    // MARK: constants (the iPhone's, and the board's)

    /** The web chat's own cadence (ChatView's read loop). */
    const val pollEveryMs = 5_000L
    /** kosmos#7810: the newest messages the first read of an open asks for (about two phone screens). */
    const val firstPage = 30
    /** The board's longest message (engine/chat.js MAX_MESSAGE), counted in UTF-16 units of [sameWords]. */
    const val maxMessage = 10_000
    /** Reads in a row with no answer before the chat says nobody is answering (ShellLogic). */
    const val failuresBeforeNotAnswering = 3
    /** A sent message may be matched by its words to a row written up to this long before it was sent (clocks differ). */
    const val sameWordsSlackMs = 60_000L

    const val failedWords = "Message failed to deliver"
    const val tooLongLine = "This message is too long to send. Shorten it or send it in two."
    const val loadingLine = "Loading the conversation…"
    const val openOnBoardLine = "Open this chat on your computer's board"
    const val newMessagesLine = "New messages ↓"
    /** kosmos#8046 slice I: what TalkBack says for the dots while a pull's read is out (the iPhone's SweepDots label). */
    const val refreshingLabel = "Refreshing"
    const val notUpdating = "Not updating."
    const val computerNotAnswering = "Your computer isn't answering"
    const val copyAction = "Copy"
    /** kosmos#8046 slice C: a kept message's long press, in the iPhone sheet's words (MessageActionsSheet's Copy text). */
    const val copyTextAction = "Copy text"
    /** The long press's name for TalkBack on a phone-sent message (a kept one offers Copy text as its own action). */
    const val moreAction = "More"
    const val deleteAction = "Delete"
    /** kosmos#8046 slice C2 (kosmos#7083): Reply on an agent's message, the x on the strip, and a refused reply's button. */
    const val replyAction = "Reply"
    const val stopReplyingAction = "Stop replying"
    const val sendAsNewAction = "Send as a new message"
    /** Said after a copy on Android 12 and earlier, which show no clipboard preview. */
    const val copiedLine = "Copied"
    const val tryAgainAction = "Try again"
    const val retryNoAnswer =
        "We could not reach Kosmos, so we cannot tell whether it went. Look at the conversation before trying again."

    fun emptyTitle(name: String) = "No messages with $name yet"
    fun emptyHint(name: String) = "Say hello, or give $name something to do."
    fun placeholder(name: String) = "Message $name"
    fun notAnswering(name: String) = "$name isn't answering"
    /** What TalkBack calls a permission's other options under Show details (ChatChoices.swift's groupLabel). */
    const val otherChoices = "Other choices"

    /** The same words as ShellLoad.macUnreachableTitle: "Your computer" with no name (kosmos#9064, Kosmos runs on
     *  Windows too). */
    fun unreachableTitle(macName: String?): String = macName?.trim()?.takeIf { it.isNotEmpty() }?.let(::notAnswering) ?: computerNotAnswering

    /** The line over a conversation already shown that has stopped updating (Shell.notUpdatingLine with ChatView's
     *  "Last checked <time>."; the iPhone's "last heard" clock is not ported, as on the Agents list). */
    fun notUpdatingLine(macName: String?, lastChecked: String?): String =
        "$notUpdating " + unreachableTitle(macName) + "." + (lastChecked?.let { " Last checked $it." } ?: "")

    // MARK: requests (server.js /api/agent/<name>/thread, /seen)

    private fun macBase(mac: String) = mac.trimEnd('/')

    /** The headers every request to the Mac carries (Board.macHeaders, kosmos#10064): its gate session, and same-origin
     *  so the tunnel passes the board's token on. null with no usable session. */
    private fun macHeaders(cookie: String?, json: Boolean = false): Map<String, String>? = Board.macHeaders(cookie, json)

    /** GET the conversation: [tail] newest only (1-200), and [tag] the shown conversation's ETag (a 304 if unchanged). */
    fun threadRequest(mac: String, session: String, cookie: String?, tail: Int? = null, tag: String? = null): BoardRequest? {
        if (!Agents.isAgentSession(session)) return null
        val headers = macHeaders(cookie)?.toMutableMap() ?: return null
        if (!tag.isNullOrEmpty()) headers["If-None-Match"] = tag
        val query = tail?.let { "?tail=" + it.coerceIn(1, 200) }.orEmpty()
        return BoardRequest("GET", macBase(mac) + "/api/agent/$session/thread" + query, headers = headers)
    }

    /** kosmos#7810: the next read. Nothing shown and no whole window yet: the newest [firstPage]. Otherwise the whole
     *  window, naming the tag only once a whole window has landed. */
    fun threadAsk(fullRead: Boolean, showing: Boolean, tag: String?): Pair<Int?, String?> {
        if (!fullRead && !showing) return firstPage to null
        return null to (if (fullRead) tag else null)
    }

    const val sendTimeoutMs = 60_000

    /** POST a message ({text}, trimmed). null for a name the app refuses or a message the board would not take.
     *  [replyTo] (kosmos#8046 slice C2): the `at` of the message it answers, sent as reply_to (the board's form); none
     *  or empty sends no reply_to key. */
    fun sendRequest(
        mac: String, session: String, cookie: String?, text: String, replyTo: String? = null, attachments: List<String> = emptyList(),
    ): BoardRequest? {
        val said = text.trim()
        if (!Agents.isAgentSession(session) || !fitsBoard(said)) return null
        val headers = macHeaders(cookie, json = true) ?: return null
        val body = mutableMapOf<String, Any>("text" to said)
        if (!replyTo.isNullOrEmpty()) body["reply_to"] = replyTo
        // kosmos#11478: a GIF's copy rides as the board's own composer sends a file (attachments: [id]).
        if (attachments.isNotEmpty()) body["attachments"] = attachments
        // 60 s, as the iPhone's URLSession default: a slow delivery through the tunnel is not shown as not sent.
        return BoardRequest("POST", macBase(mac) + "/api/agent/$session/thread", body = body, headers = headers,
            timeoutMs = sendTimeoutMs)
    }

    /** The board's dmRetrySend: the same words into the same row (retry_of), exactly as the row holds them. */
    fun retryRequest(mac: String, session: String, cookie: String?, text: String, retryOf: String): BoardRequest? {
        if (!Agents.isAgentSession(session) || retryOf.isEmpty()) return null
        val headers = macHeaders(cookie, json = true) ?: return null
        return BoardRequest("POST", macBase(mac) + "/api/agent/$session/thread",
            body = mapOf("text" to text, "retry_of" to retryOf), headers = headers, timeoutMs = sendTimeoutMs)
    }

    /** POST /api/agent/<name>/seen: the conversation was read. */
    fun seenRequest(mac: String, session: String, cookie: String?): BoardRequest? {
        if (!Agents.isAgentSession(session)) return null
        val headers = macHeaders(cookie, json = true) ?: return null
        return BoardRequest("POST", macBase(mac) + "/api/agent/$session/seen", body = emptyMap(), headers = headers)
    }

    // MARK: what can be sent

    /** Every run of whitespace one space, ends trimmed: how the board counts and compares (cleanMessage). */
    fun sameWords(s: String): String = s.foldSpaces { isSpace(it) }

    /** Any Unicode white space, a no-break space included, as the board's JS `\s` and Swift's isWhitespace read it (one
     *  known difference: Java's isWhitespace also counts the separators U+001C to U+001F, which JS does not). Not a
     *  regex: Java's plain `\s` is ASCII only, and the `(?U)` flag that widens it on a desktop JVM is a syntax error on
     *  Android's ICU engine (it crashed the chat on a device while every JVM test passed). */
    private fun isSpace(c: Char): Boolean = Character.isWhitespace(c) || Character.isSpaceChar(c) || c == '\uFEFF'

    private inline fun String.foldSpaces(space: (Char) -> Boolean): String {
        val out = StringBuilder()
        var gap = false
        for (c in this) {
            if (space(c)) { gap = out.isNotEmpty(); continue }
            if (gap) { out.append(' '); gap = false }
            out.append(c)
        }
        return out.toString()
    }

    fun fitsBoard(text: String): Boolean {
        val said = sameWords(text)
        return said.isNotEmpty() && said.length <= maxMessage   // Kotlin String.length counts UTF-16 units, as Swift's utf16
    }

    /**
     * The composer's Send, in order (ChatView.send): the box's words as they are now; why they cannot go ([sendBlocked]),
     * returned for the box line; a press in the air ([holdForPress] says so above the box) leaves them where they are;
     * otherwise the box empties and they go. If they did not go ([send] false: words the board would never take, or,
     * defensively, a press in the air by then, which the app's undispatched start makes unreachable) they come back, only into a box still empty, and the wait line is said
     * again, since refilling the box takes it away as typing does. Returns the line for the screen's own note, or null.
     */
    suspend fun submit(
        currentDraft: () -> String, setDraft: (String) -> Unit, holdForPress: () -> Boolean, send: suspend (String) -> Boolean,
    ): String? {
        val text = currentDraft()
        sendBlocked(text)?.let { return it }
        if (sameWords(text).isEmpty() || holdForPress()) return null
        setDraft("")
        if (!send(text) && currentDraft().isEmpty()) { setDraft(text); holdForPress() }
        return null
    }

    /** Why a send cannot go, said above the box; null when nothing stops it or the box says nothing (an empty box). */
    fun sendBlocked(text: String): String? {
        if (sameWords(text).isEmpty()) return null
        return if (!fitsBoard(text)) tooLongLine else null
    }

    // MARK: the conversation's rows

    enum class Who { PERSON, AGENT, KOSMOS }

    /** A row a plain line stands in for (the iPhone's way-through rows), except a question the Mac says can be answered
     *  now, which draws its buttons ([choicesFor]). */
    enum class WayThrough { QUESTION, PERMISSION, ATTACHMENT, DRAFT }

    /** kosmos#10857: how far the wake hello got, from its delivery; [because] is the Mac's reason when it gave one. */
    sealed class Wake {
        data object Placed : Wake()
        data object Unconfirmed : Wake()
        data class NotReached(val because: String?) : Wake()
    }

    /** The board's words for the wake hello (dmRow, kosmos#10835), as the iPhone's wakeLine. */
    fun wakeLine(wake: Wake, name: String): String {
        val who = name.ifEmpty { "them" }
        return when (wake) {
            Wake.Placed -> "Kosmos said hello to wake $who."
            Wake.Unconfirmed -> "Kosmos said hello to wake $who. It may not have reached them."
            is Wake.NotReached -> "Kosmos tried to say hello to wake $who, but it did not reach them." +
                (wake.because?.let { " " + sentence(it) } ?: "")
        }
    }

    data class Row(
        val id: String,
        /** The Mac's own time for the row, as it sent it: a sent message is matched to its row by it. */
        val atRaw: String?,
        val at: Long?,
        val text: String,
        val who: Who,
        /** Under the person's row when it did not simply reach the agent: "Message failed to deliver", "Not sent" or
         *  "Not confirmed". A held one (Kosmos sends it by itself) has none (kosmos#11466). */
        val notSent: String? = null,
        /** kosmos#11466: the person's row is held for Kosmos to send by itself. It shows nothing and has not reached the
         *  agent yet ([reached] is false); [askingNow] still counts it as a reply given, as the iPhone does (kosmos#11600). */
        val held: Boolean = false,
        val wayThrough: WayThrough? = null,
        val because: String? = null,
        val resendable: Boolean = false,
        val retryable: Boolean = false,
        val retrying: Boolean = false,
        val replyTo: String? = null,
        val from: String? = null,
        val hasFiles: Boolean = false,
        /** The agent's own reported words of a question (`reported`), which never take buttons. */
        val reported: Boolean = false,
        /** A permission prompt's card (kosmos#7016, read only on a question row), and kosmos#8952's deny-only No. */
        val permission: Permission? = null,
        val denyOnly: DenyOnly? = null,
        /** kosmos#8046 slice E1: the row's files, each the board's own route (ChatFiles.parse). */
        val files: List<ChatFiles.Attachment> = emptyList(),
        /** kosmos#8046 slice C2 part 3: the reaction pills on it, the person's own marked (ChatRow.reactions). */
        val reactions: List<Reaction> = emptyList(),
        /** kosmos#8046 (audit item 1): the link preview the Mac attached (server.js withPreviews), drawn under the bubble. */
        val preview: LinkPreview.Preview? = null,
        /** kosmos#10857: set on the hello Kosmos sends to wake an agent: Kosmos's line ([wakeLine]), not the person's words. */
        val wake: Wake? = null,
        /** kosmos#10699: the answers an agent offered on its reply, drawn as buttons on one row only ([offered]). */
        val options: List<String> = emptyList(),
        /** kosmos#10699: sent for the person without their typing it, so it answers nothing. */
        val automatic: Boolean = false,
    ) {
        /** The person's row reached the agent as far as the Mac knows: no note under it and not held (kosmos#11466). This
         *  is "the agent has it". [askingNow] reads `notSent == null` on purpose instead, since a held reply counts as given
         *  there (kosmos#11600); no screen reads this today, only the tests. */
        val reached: Boolean get() = notSent == null && !held

        /** Sent again only as the board does: plain words through retry_of, never a reply or a file row. The newest-only
         *  half needs the whole conversation ([failedLine]). */
        val canSendAgain: Boolean
            get() = who == Who.PERSON && notSent == failedWords && resendable && retryable && replyTo == null &&
                wayThrough != WayThrough.ATTACHMENT && !hasFiles && !atRaw.isNullOrEmpty()   // a draft with files too (iPhone)

        /** kosmos#8046 slice C2: Reply is offered only on this agent's own kept messages, never a question or a
         *  permission prompt, another sender's or the person's (ChatRow.answerable). */
        fun answerable(session: String): Boolean =
            who == Who.AGENT && from == session && atRaw != null &&
                wayThrough != WayThrough.QUESTION && wayThrough != WayThrough.PERMISSION
    }

    /** [choices]: the question's buttons, when the Mac says they can be pressed now (kosmos#7016). */
    data class Thread(val rows: List<Row>, val olderCount: Int, val choices: Choices? = null)

    private fun str(v: Any?): String? = (v as? String)?.takeIf { it.isNotEmpty() }

    /** The Mac's rows (parseRows). A row with no text is dropped. Who said it: kind "kosmos" is Kosmos, kind "question"
     *  or any `from` is the agent, otherwise the person. */
    fun parseRows(rows: List<*>, idPrefix: String = ""): List<Row> {
        val seen = HashMap<String, Int>()
        return rows.mapNotNull { raw ->
            val row = raw as? Map<*, *> ?: return@mapNotNull null
            val text = row["text"] as? String ?: return@mapNotNull null
            val at = row["at"] as? String
            val kind = row["kind"] as? String
            val from = str(row["from"])
            val d = row["delivery"] as? Map<*, *>
            val state = d?.get("state") as? String
            // kosmos#10857: the wake hello, known by its shape as the board's dmRow knows it (kosmos#10835): no sender,
            // automatic, exactly "hello", no file. A "hello" the person typed is not automatic, so it stays theirs.
            val wake = if (from != null || kind == "kosmos" || kind == "question" || row["automatic"] != true || text != "hello" ||
                row["attachment"] != null || (row["attachments"] as? List<*>)?.isNotEmpty() == true) null
                else when (state) {
                    "placed" -> Wake.Placed
                    "unconfirmed" -> Wake.Unconfirmed
                    else -> Wake.NotReached(str(d?.get("because")))
                }
            val who = when {
                kind == "kosmos" || wake != null -> Who.KOSMOS
                kind == "question" || from != null -> Who.AGENT
                else -> Who.PERSON
            }
            val base = str(row["id"])?.let { "id|$it" } ?: ((at ?: "") + "|" + (from ?: "") + "|" + (kind ?: ""))
            val n = seen[base] ?: 0
            seen[base] = n + 1
            var notSent: String? = null
            var because: String? = null
            var resendable = false
            var retryable = false
            var retrying = false
            // kosmos#11466 (Josh, 12-18): a held message is one Kosmos sends by itself, so it reads as sent, with no note
            // and no reason under it. One never delivered comes back could_not ("Kosmos kept it for a day...") and says so.
            // Every held kind goes quiet on purpose: out of usage, behind others, its box, a sign-in, and one marked stuck.
            // The Mac drops it a day after the hold's reset (a day past the usage reset, for an out-of-usage hold), so a
            // held message can look sent for longer than a day before it says it failed.
            if (who == Who.PERSON && state != null && state != "placed" && state != "held") {
                val failed = state == "could_not" && d["duplicateOf"] == null
                notSent = when {
                    state == "unconfirmed" -> "Not confirmed"
                    failed -> failedWords
                    else -> "Not sent"
                }
                because = str(d["because"])
                resendable = failed && str(row["wire"]) == null
                retryable = d["retryable"] == true
                retrying = d["retrying"] == true
            }
            // A permission is read only on a question row (the board's m.kind === 'question' && m.permission), and marked
            // one whenever the Mac says it is; the card itself needs Allow and Deny it can read (cardButtons).
            val card = if (kind == "question") parsePermission(row["permission"]) else null
            val deny = if (kind == "question") parseDenyOnly(row["denyOnly"]) else null
            val permission = kind == "question" && (row["permission"] is Map<*, *> || deny != null)
            val files = row["attachment"] != null || (row["attachments"] as? List<*>)?.isNotEmpty() == true
            val way = when {
                row["draft"] == true -> WayThrough.DRAFT
                permission -> WayThrough.PERMISSION
                kind == "question" -> WayThrough.QUESTION
                files -> WayThrough.ATTACHMENT
                else -> null
            }
            Row(id = idPrefix + base + "#" + n, atRaw = at, at = Agents.isoDate(at), text = text, who = who,
                notSent = notSent, held = who == Who.PERSON && state == "held",
                wayThrough = way, because = because, resendable = resendable, retryable = retryable,
                retrying = retrying, replyTo = str(row["replyTo"]), from = from, hasFiles = files, reported = row["reported"] == true,
                permission = card, denyOnly = deny, files = ChatFiles.parse(row), reactions = parseReactions(row["reactions"]),
                preview = LinkPreview.parse(row["preview"]), wake = wake,
                // Read as the board reads them (dmReplyOptionsHtml): every non-empty string, in order. The Mac has already
                // checked the list (engine/chat.js replyOptionsProblem).
                options = if (from != null && kind == null) (row["options"] as? List<*>).orEmpty().mapNotNull(::str) else emptyList(),
                automatic = who == Who.PERSON && row["automatic"] == true)
        }
    }

    /** kosmos#10699: the answers drawn under one row; [off] while a press would send nothing. */
    data class Offered(val rowId: String, val options: List<String>, val off: Boolean)

    /** The row whose answers are open (the board's dmOpenOptionsAt): the newest agent reply that offers some, while the
     *  person has written nothing after it. Kosmos's rows and an automatic one do not count. Any other person row
     *  closes it whether it reached the agent or not (held, failed), as dmOpenOptionsAt does: not [Row.reached]. */
    private fun openOffer(t: Thread?): Row? =
        t?.rows.orEmpty().lastOrNull { (it.who == Who.AGENT && it.options.isNotEmpty() && it.atRaw != null) || (it.who == Who.PERSON && !it.automatic) }
            ?.takeIf { it.who == Who.AGENT }

    /**
     * The answer buttons to draw now, on the open row ([openOffer]). [pending] is what this phone
     * sent: one the Mac took answers it before a read brings its row, so the buttons never come back for a moment in
     * between. Off while a message or a press is in the air, and while a message sent since got no answer: it may have
     * arrived, and its own Try again looks first, where a second press would send the answer twice.
     */
    fun offered(thread: Thread?, pending: List<Pending>, inTheAir: Boolean): Offered? {
        val row = openOffer(thread) ?: return null
        // The Mac's `at` is an ISO time, so it orders as text.
        val since = pending.filter { p ->
            // One sent before the offer and taken after it (Try again on an older message) counts too.
            val taken = when (val s = p.state) { is PendingState.Kept -> s.at; is PendingState.KeptUndelivered -> s.at; else -> null }
            listOfNotNull(p.after, taken).any { it >= row.atRaw!! }
        }
        if (since.any { it.state !is PendingState.Failed && it.state != PendingState.Sending }) return null
        return Offered(row.id, row.options, off = inTheAir || since.any { it.state == PendingState.Failed(null) })
    }

    /** The start of the unsent-words line, before the agent's name (one string, so [wayThroughNameAt] cannot drift). */
    const val draftLinePrefix = "Words sat unsent in "

    /** The plain line a way-through row shows in place of what this piece does not draw. */
    fun wayThroughLine(way: WayThrough, name: String, open: Boolean): String = when (way) {
        WayThrough.QUESTION -> if (open) "$name asked you something. Reply here or on your computer." else "$name asked you something."
        WayThrough.PERMISSION -> if (open) "$name needs your permission. Answer it on your computer." else "$name asked for your permission."
        WayThrough.ATTACHMENT -> "A file. Open it on your computer's board"
        WayThrough.DRAFT -> "$draftLinePrefix$name's input box. See them on your computer's board"
    }

    /** kosmos#8046: the way a row is shown as: while the agent waits on it, a question may be shown as the permission it
     *  waits on ([askedWay]); otherwise as it came. */
    fun wayShown(way: WayThrough, asking: Boolean, approval: Boolean): WayThrough = if (asking) askedWay(way, approval) else way

    /** kosmos#8046: whether a way-through row is a button that opens this agent's chat on the computer's board (the
     *  iPhone's WayThroughRow, given openOnBoard only when the row is not asked). A file or unsent words do; a question
     *  or a permission never does (kosmos#8952: the board has no buttons for them either). */
    fun wayThroughOpensBoard(way: WayThrough): Boolean = way == WayThrough.ATTACHMENT || way == WayThrough.DRAFT

    /** kosmos#8046: what TalkBack says for a way-through button, the iPhone's words for VoiceOver (ChatView's wayWords):
     *  the line without its arrow. Null where the row is not a button. */
    fun wayThroughSpoken(way: WayThrough, name: String): String? =
        if (wayThroughOpensBoard(way)) wayThroughLine(way, name, open = false) else null

    /** kosmos#8046: where the agent's name sits in a way-through button's line, drawn semibold in the asked colour (the
     *  iPhone's wayText: unsent words name the agent; a file's line has no name). Null when there is none to mark. */
    fun wayThroughNameAt(way: WayThrough, line: String, name: String): IntRange? {
        if (way != WayThrough.DRAFT || name.isEmpty()) return null
        if (!line.startsWith(draftLinePrefix + name)) return null
        return draftLinePrefix.length until draftLinePrefix.length + name.length
    }

    /** kosmos#8046: drawn after a way-through button's words, for "opens elsewhere" (the iPhone's board icon,
     *  arrow.up.forward.square). Never spoken: the button's name is [wayThroughSpoken]. */
    const val opensElsewhereMark = "\u2197\uFE0E"   // U+FE0E: always the text arrow, never a colour emoji

    // MARK: answering a question (kosmos#7016; the iPhone's "Answering a question" in BoardLogic.swift, the board's
    // dmChoicesFrom, dmChoicesHtml, dmPermissionHtml and dmChoicePress): a question's buttons (slice A1), a permission's
    // card and the deny-only card (slice A2).

    const val choiceUnsure = "We could not confirm that it went (pressing again may answer twice)."
    const val choiceArmNote = "This one changes what the agent may do from now on. Press it again to choose it."
    const val choiceWaitLine = "Still sending your choice. Try again in a moment."
    const val choiceSending = "Sending\u2026"
    /** A lasting choice's second press must come within this of the first (#6172), and not sooner than [armFloorMs],
     *  which is the same gesture (a double-tap). */
    const val armWindowMs = 15_000L
    const val armFloorMs = 600L
    /** For this long after a press that may have gone, the same question's buttons stay off (DM_CHOICE_ANSWERED_MS), so a
     *  quick second press cannot answer twice while the next read still shows the old screen. */
    const val answeredLockMs = 6_000L

    data class ChoiceOption(val n: Int, val label: String, val lasting: Boolean)

    /**
     * [asked]: the question's identity, sent back with a press; the Mac answers only the question it names. [key]: the
     * question, its header lines and its options as one value, so a question repeated word for word with other choices
     * or another header is a new question, and an armed or answered state for the old one never carries over.
     * [request] (#7020): the permission card's request, sent with a press so the Mac types it only at that same request;
     * part of [key], since two prompts can share [asked]. [denyOnly] (#8952): the deny-only card's one choice; the press
     * says so and the Mac types it only as the No.
     */
    data class Choices(
        val options: List<ChoiceOption>,
        val asked: String,
        val key: String,
        val request: String? = null,
        val denyOnly: Boolean = false,
    )

    /** A whole number as the board takes one (Number.isInteger), never a boolean, as the iPhone's Board.integer. */
    fun integer(v: Any?): Int? {
        if (v !is Number) return null
        val d = v.toDouble()
        return if (d == Math.floor(d) && Math.abs(d) < 1e9) d.toInt() else null
    }

    /** Only a real JSON true (the board's `=== true`). */
    fun isTrue(v: Any?): Boolean = v == true

    /** A JSON array of objects, or empty: as Swift's `as? [[String: Any]] ?? []`, one element that is not an object
     *  makes the whole array unreadable. */
    private fun objects(v: Any?): List<Map<*, *>> {
        val list = v as? List<*> ?: return emptyList()
        return if (list.all { it is Map<*, *> }) list.map { it as Map<*, *> } else emptyList()
    }

    /** dmChoicesFrom: buttons only where the agent asks now (`asking`), the Mac named the question (`asked`), and its
     *  composer is not closed (presence off: it cannot be typed into). */
    fun parseChoices(obj: Map<*, *>): Choices? {
        val opts = objects(obj["options"]).mapNotNull { o ->
            val n = integer(o["n"]) ?: return@mapNotNull null
            val label = o["label"] as? String ?: return@mapNotNull null
            ChoiceOption(n, label, isTrue(o["lasting"]))
        }
        val asked = obj["asked"] as? String
        if (opts.isEmpty() || !isTrue(obj["asking"]) || asked.isNullOrEmpty() || obj["presence"] == "off") return null
        val question = ((obj["question"] as? Map<*, *>)?.get("text") as? String).orEmpty()
        val sig = opts.joinToString("\u0002") { "${it.n}\u0001${it.label}" }
        val request = permissionRequest(obj["messages"])
        return Choices(opts, asked, key = asked + "\u0003" + choiceHead(question, asked) + "\u0003" + sig + "\u0003" + (request ?: ""),
            request = request)
    }

    /** dmChoicesFrom: the last unreported question row's permission.request, only a value the Mac makes (64 lowercase hex). */
    fun permissionRequest(messages: Any?): String? {
        val row = objects(messages).lastOrNull { it["kind"] == "question" && !isTrue(it["reported"]) && it["permission"] is Map<*, *> }
            ?: return null
        val request = (row["permission"] as Map<*, *>)["request"] as? String ?: return null
        return request.takeIf { r -> r.length == 64 && r.all { it in '0'..'9' || it in 'a'..'f' } }
    }

    /** Swift's CharacterSet.whitespaces: a tab or a space separator (no line breaks). */
    private fun isLineSpace(c: Char) = c == '\t' || Character.getType(c) == Character.SPACE_SEPARATOR.toInt()

    /** dmChoiceHead: the question's lines up to the line that holds `asked` (the option lines below it carry a highlight
     *  that moves without the question changing). */
    fun choiceHead(question: String, asked: String): String {
        val lines = question.split("\n")
        val exact = lines.indexOfFirst { it.trim(::isLineSpace) == asked }
        val at = if (exact >= 0) exact else lines.indexOfLast { it.contains(asked) }
        if (at < 0) return ""
        return lines.subList(0, at + 1).joinToString("\n") { it.trim(::isLineSpace) }
    }

    /** The buttons a row takes (Board.choices(for:)): the thread's, or else its deny-only No, and only on the live ask (the
     *  last unreported question or permission row). The iPhone gives the thread's buttons to every unreported question or
     *  permission row and keeps only the No to the live one; here both are the live row's alone, so a press always sits
     *  under the words it answers. That matters for a card: while one is live the Mac puts `permission` on EVERY
     *  unreported question row (server.js, the thread route), and `denyOnly` on the last one only. (The Mac sends one
     *  synthetic live question row at a time, engine/chat.js withQuestionRow.) */
    fun choicesFor(row: Row, thread: Thread): Choices? {
        if ((row.wayThrough != WayThrough.QUESTION && row.wayThrough != WayThrough.PERMISSION) || row.reported) return null
        if (liveAsk(thread.rows)?.id != row.id) return null
        thread.choices?.let { return it }
        val d = row.denyOnly ?: return null
        return Choices(listOf(ChoiceOption(d.n, d.label, false)), d.asked,
            key = "deny\u0003" + d.asked + "\u0003" + d.n + "\u0001" + d.label, denyOnly = true)
    }

    /** The last unreported question or permission row: the one the Mac asks about now. */
    fun liveAsk(rows: List<Row>): Row? =
        rows.lastOrNull { (it.wayThrough == WayThrough.QUESTION || it.wayThrough == WayThrough.PERMISSION) && !it.reported }

    /** Board.liveChoices: the choices a press on this thread is for, the thread's buttons or else its live row's No. A press
     *  line stays while these keep the pressed key; a press on any other key sends nothing. */
    fun liveChoices(t: Thread): Choices? = t.choices ?: liveAsk(t.rows)?.let { choicesFor(it, t) }

    /** No thread read, no buttons (ChatView.dropChoices): the Mac's buttons, every row's deny-only No and, while one is
     *  open, the offered answers (kosmos#10699: the question may have been answered on the board since) go. The same
     *  thread back when there is nothing to drop (the poller keeps its ETag then). */
    fun withoutChoices(t: Thread): Thread {
        val offers = openOffer(t) != null
        if (t.choices == null && !offers && t.rows.none { it.denyOnly != null }) return t
        return t.copy(choices = null, rows = t.rows.map { r ->
            if (r.denyOnly == null && (!offers || r.options.isEmpty())) r else r.copy(denyOnly = null, options = if (offers) emptyList() else r.options)
        })
    }

    /** What a live ask's choices are drawn as (ChatView.choicesView's order): the deny-only card, then a permission's
     *  card when its Allow and Deny are among the options, else the question's buttons (a permission whose card does not
     *  fit its options too, as on the iPhone). */
    sealed interface Shape {
        data class DenyOnly(val deny: ChoiceOption) : Shape
        data class Card(val perm: Permission, val buttons: CardButtons) : Shape
        data object Question : Shape
    }

    fun shape(row: Row, choices: Choices): Shape {
        if (choices.denyOnly) return choices.options.firstOrNull()?.let { Shape.DenyOnly(it) } ?: Shape.Question
        val perm = row.permission ?: return Shape.Question
        return cardButtons(choices, perm)?.let { Shape.Card(perm, it) } ?: Shape.Question
    }

    /** A permission prompt's card as the Mac sends it on a question row: what it wants to do ([kind]: delete, command,
     *  create, edit, fetch, or other), its own words, its target, the detail and reason under Show details, and which
     *  options are Allow and Deny. */
    data class Permission(
        val kind: String, val says: String?, val target: String?, val detail: String?, val reason: String?,
        val allow: Int, val deny: Int,
    )

    /** kosmos#8952: a permission too long to show here in full: its No ([n], [label]) and the prompt's identity. */
    data class DenyOnly(val n: Int, val label: String, val asked: String)

    /** Board.parsePermission: whole-number Allow and Deny, or nothing; an empty word is none. */
    fun parsePermission(any: Any?): Permission? {
        val p = any as? Map<*, *> ?: return null
        val allow = integer(p["allow"]) ?: return null
        val deny = integer(p["deny"]) ?: return null
        fun text(k: String) = (p[k] as? String)?.takeIf { it.isNotEmpty() }
        return Permission((p["kind"] as? String) ?: "other", text("says"), text("target"), text("detail"), text("reason"), allow, deny)
    }

    /** Board.parseDenyOnly: a whole number 1 to 9, words, and a non-empty identity, or nothing. */
    fun parseDenyOnly(any: Any?): DenyOnly? {
        val d = any as? Map<*, *> ?: return null
        val n = integer(d["n"])?.takeIf { it in 1..9 } ?: return null
        val label = (d["label"] as? String)?.takeIf { it.isNotEmpty() } ?: return null
        val asked = (d["asked"] as? String)?.takeIf { it.isNotEmpty() } ?: return null
        return DenyOnly(n, label, asked)
    }

    /** Board.cardButtons: Allow then Deny (the prompt's own options by number), and every other option for Show details,
     *  in number order. No card at all unless both are among the options and differ (dmChoicesHtml review 5). */
    data class CardButtons(val allow: ChoiceOption, val deny: ChoiceOption, val more: List<ChoiceOption>)

    fun cardButtons(c: Choices, p: Permission): CardButtons? {
        if (p.allow == p.deny) return null
        val allow = c.options.firstOrNull { it.n == p.allow } ?: return null
        val deny = c.options.firstOrNull { it.n == p.deny } ?: return null
        return CardButtons(allow, deny, c.options.filter { it.n != p.allow && it.n != p.deny }.sortedBy { it.n })
    }

    /** DM_PERM_DOES. */
    fun permissionDoes(kind: String): String = when (kind) {
        "delete" -> "run a command that deletes files"
        "command" -> "run a command"
        "create" -> "create a file"
        "edit" -> "change a file"
        "fetch" -> "fetch something from the web"
        else -> "do something that needs your permission"
    }

    /** "Wants to <what>: <target>." (dmPermissionHtml); the screen draws the what-words in the danger colour for a delete. */
    fun permissionAsk(p: Permission): String = "Wants to " + permissionDoes(p.kind) + (p.target?.let { ": $it" } ?: "") + "."

    /** kosmos#8952 slice (c): the deny-only card's words (Mona Lisa's design, the card's comment 7120105744). */
    const val denyOnlyAsk = "Wants to do something that needs your permission."
    const val denyOnlyYesNote = "Yes needs your computer: this request is too long to show here in full."

    /** Board.waitsOnAnswer: the agent's state is a wait on the person (needs_you, question, approval), and it is neither
     *  crash looping nor failed to restart. */
    fun waitsOnAnswer(a: Agents.Agent): Boolean =
        a.state in setOf("needs_you", "question", "approval") && !a.crashLooping && !a.restartFailed

    /** Board.askedWay (review 5): a permission prompt with neither `permission` nor `denyOnly` reaches the phone as a plain
     *  question row, so while the agent waits on its permission prompt ([approval]) the asked row is a permission. */
    fun askedWay(way: WayThrough, approval: Boolean): WayThrough =
        if (way == WayThrough.QUESTION && approval) WayThrough.PERMISSION else way

    /** Board.askingNow (kosmos#8952): a question or permission row with no buttons says where to answer only while it is
     *  the newest such row and the agent waits on an answer. A question is also past once the person replied after it
     *  with a row that has no note under it, as on the iPhone: a reply held for Kosmos to send by itself counts, since it
     *  reads as sent and the line would invite a second answer (kosmos#11600, decided on #11466). One that is then never
     *  delivered gains its note, and the line comes back. A permission is not past, since typed words do not answer one
     *  (#6054). */
    fun askingNow(row: Row, rows: List<Row>, waiting: Boolean, approval: Boolean): Boolean {
        val way = row.wayThrough
        if (!waiting || (way != WayThrough.QUESTION && way != WayThrough.PERMISSION)) return false
        val at = rows.indexOfLast { it.wayThrough == WayThrough.QUESTION || it.wayThrough == WayThrough.PERMISSION }
        if (at < 0 || rows[at].id != row.id) return false
        return askedWay(way, approval) == WayThrough.PERMISSION ||
            rows.drop(at + 1).none { it.who == Who.PERSON && it.notSent == null }
    }

    /** The option's digit is the key typed; its words are checked against the screen; `lasting` confirms a lasting
     *  choice; `request` names the permission request the card was drawn for (Board.pressRequest). */
    fun pressRequest(mac: String, session: String, cookie: String?, option: ChoiceOption, choices: Choices): BoardRequest? {
        if (!Agents.isAgentSession(session)) return null
        val headers = macHeaders(cookie, json = true) ?: return null
        val body = linkedMapOf<String, Any>("text" to option.n.toString(), "chose" to option.label, "asked" to choices.asked)
        choices.request?.let { body["request"] = it }
        if (option.lasting) body["lasting"] = true
        if (choices.denyOnly) body["denyOnly"] = true
        return BoardRequest("POST", macBase(mac) + "/api/agent/$session/thread", body = body, headers = headers, timeoutMs = sendTimeoutMs)
    }

    sealed class PressResult {
        object Sent : PressResult()
        /** It may have gone: the buttons stay off for the answered lock, and the line says pressing again may answer twice. */
        data class NotSure(val line: String) : PressResult()
        /** Nothing was typed: the buttons come back, with the Mac's reason. */
        data class Refused(val line: String) : PressResult()
        val mayHaveSent: Boolean get() = this !is Refused
    }

    /** dmChoicePress's reading: only `placed` is sent; `could_not` typed nothing; a 5xx, no answer, or a 2xx with any other
     *  verdict may have sent the key. */
    fun pressResult(reply: BoardReply): PressResult {
        val status = reply.status
        if (status == 0 || status >= 500) return PressResult.NotSure(choiceUnsure)
        val obj = reply.body
        if (status !in 200..299) return PressResult.Refused(sentence(obj?.get("error") as? String ?: "that did not go; try again"))
        val d = obj?.get("delivery") as? Map<*, *>
        val state = d?.get("state") as? String
        val because = str(d?.get("because"))
        if (state == "placed") return PressResult.Sent
        if (state == "could_not") return PressResult.Refused(sentence(because ?: "that did not go; try again"))
        return PressResult.NotSure(choiceUnsure + (because?.let { " " + sentence(it) } ?: ""))
    }

    /** What the buttons show now (dmChoicesHtml): off while a press or a typed send is in the air or the question was
     *  just answered, and the line under them. [danger]: it may have gone. [settled]: a sure Allow or Deny on a card. */
    data class ChoicesState(
        val off: Boolean = false,
        val armedN: Int? = null,
        val note: String? = null,
        val danger: Boolean = false,
        val settled: Boolean = false,
    )

    /** A question's buttons ([Plain]); a card's Allow and Deny ([Main]) and its Show details ([More]) are A2's. */
    sealed class ChoicesPart {
        object Plain : ChoicesPart()
        data class Main(val allow: Int, val deny: Int) : ChoicesPart()
        object More : ChoicesPart()
    }

    /** The last press that may have gone, per agent ([sure]: placed). */
    data class Answered(val key: String, val at: Long, val sure: Boolean, val n: Int)

    fun answeredNow(a: Answered?, key: String, now: Long): Answered? =
        a?.takeIf { it.key == key && now - it.at < answeredLockMs }

    /** Board.choicesState, word for word. armedN is only ever one of this part's own options, so the arm note sits with
     *  the armed button. */
    fun choicesState(part: ChoicesPart, pressing: Boolean, typing: Boolean, answered: Answered?, armedN: Int?, unsure: Boolean): ChoicesState {
        val off = pressing || typing || answered != null
        if (pressing) return ChoicesState(off, armedN, note = if (part != ChoicesPart.More) choiceSending else null)
        if (answered != null && answered.sure) {
            if (part !is ChoicesPart.Main) return ChoicesState(off, armedN, note = if (part == ChoicesPart.Plain) "Sent." else null)
            val note = when (answered.n) { part.allow -> "Allowed."; part.deny -> "Denied."; else -> "Sent." }
            return ChoicesState(off, armedN, note = note, settled = answered.n == part.allow || answered.n == part.deny)
        }
        if (armedN != null && answered == null) return ChoicesState(off, armedN, note = choiceArmNote)
        if (unsure && part != ChoicesPart.More) return ChoicesState(off, armedN, note = choiceUnsure, danger = true)
        return ChoicesState(off, armedN)
    }

    /** What one group of buttons shows now on the screen (ChatView.choicesState): [part] which group ([among] its options:
     *  a question's all, a card's Allow and Deny, or its Show details), [pressing] a press in the air, [typing] a typed send
     *  or Try again in the air, the answered lock and the armed choice read against [now]. */
    fun shownChoicesState(
        c: Choices, pressing: Boolean, typing: Boolean, answered: Answered?, armed: Armed?, unsureKey: String?, now: Long,
        part: ChoicesPart = ChoicesPart.Plain, among: List<ChoiceOption> = c.options,
    ): ChoicesState = choicesState(
        part, pressing = pressing, typing = typing, answered = answeredNow(answered, c.key, now),
        armedN = among.firstOrNull { isArmed(armed, it.n, c.key, now) }?.n, unsure = unsureKey == c.key,
    )

    /** When the buttons must be drawn again because an armed choice or the answered lock runs out (ChatView's
     *  redraw(after:)): the soonest such moment after [now], or null when nothing will change on its own. */
    fun choicesChangeAt(armed: Armed?, answered: Answered?, now: Long): Long? =
        listOfNotNull(armed?.let { it.at + armWindowMs }, answered?.let { it.at + answeredLockMs }).filter { it > now }.minOrNull()

    /** #6172 arm and confirm: a lasting choice's first press arms it; a second press on the same option of the same
     *  question within [armWindowMs] sends it; one sooner than [armFloorMs] is the same gesture and does nothing. */
    data class Armed(val key: String, val n: Int, val at: Long)

    sealed class ArmStep {
        object Send : ArmStep()
        data class Arm(val armed: Armed) : ArmStep()
        object Ignore : ArmStep()
    }

    fun armStep(armed: Armed?, option: ChoiceOption, key: String, now: Long): ArmStep {
        if (!option.lasting) return ArmStep.Send
        if (armed != null && armed.key == key && armed.n == option.n && now - armed.at < armWindowMs) {
            return if (now - armed.at < armFloorMs) ArmStep.Ignore else ArmStep.Send
        }
        return ArmStep.Arm(Armed(key, option.n, now))
    }

    fun isArmed(armed: Armed?, n: Int, key: String, now: Long): Boolean =
        armed != null && armed.key == key && armed.n == n && now - armed.at < armWindowMs

    // MARK: reading an answer

    sealed class ThreadRead {
        data class Got(val thread: Thread, val etag: String?) : ThreadRead()
        /** The Mac's own reason it could not give the conversation. */
        data class Refused(val why: String) : ThreadRead()
        /** kosmos#7810: a 304 to a read that named the shown conversation's ETag. */
        object Unchanged : ThreadRead()
        /** A 401, or the gate's HTML sign-in page where JSON should be. */
        object SignedOut : ThreadRead()
        object NoAnswer : ThreadRead()
    }

    fun readThread(reply: BoardReply): ThreadRead {
        if (reply.status == 304) return ThreadRead.Unchanged
        if (Agents.sessionEnded(reply.status, reply.contentType)) return ThreadRead.SignedOut
        val obj = reply.body
        if (reply.status in 200..299) {
            val why = str(obj?.get("historyBecause"))
            if (obj?.get("historyUnfilable") == true && why != null) return ThreadRead.Refused(why)
            val messages = obj?.get("messages") as? List<*>
            if (messages != null) {
                val older = maxOf(0, (obj["olderCount"] as? Number)?.toInt() ?: 0)
                return ThreadRead.Got(Thread(parseRows(messages), older, parseChoices(obj)), reply.etag)
            }
            if (why != null) return ThreadRead.Refused(why)
            return ThreadRead.NoAnswer
        }
        if (reply.status in 400..499) str(obj?.get("error"))?.let { return ThreadRead.Refused(it) }
        return ThreadRead.NoAnswer
    }

    // MARK: earlier messages (kosmos#8046 slice B; the iPhone's BoardLogic "Earlier messages", the board's EARLIER)

    /** Rows per earlier page the Mac serves (server.js DM_OLDER_PAGE); for the debug fixture to reason with. */
    const val olderPage = 200

    /** A page of up to 200 messages ending just before [before], which counts from the OLDEST message, so a send
     *  cannot shift a page. */
    fun olderRequest(mac: String, session: String, cookie: String?, before: Int): BoardRequest? {
        if (!Agents.isAgentSession(session) || before <= 0 || before >= 1_000_000_000) return null
        val headers = macHeaders(cookie) ?: return null
        return BoardRequest("GET", macBase(mac) + "/api/agent/$session/thread/older?before=$before", headers = headers)
    }

    sealed interface OlderRead {
        /** The rows asked for, oldest first, each one's position counted from the oldest message, and the count still
         *  before them. Positions come from the Mac's rows, so a row the phone cannot draw (no text) shifts nothing. */
        data class Page(val rows: List<Row>, val positions: List<Int>, val olderCount: Int) : OlderRead
        /** The answer was not the range asked for: the conversation changed under the page. */
        data object Moved : OlderRead
        /** The Mac's own words, or the board's sentence when it gave none. */
        data class Failed(val why: String) : OlderRead
    }

    const val olderFailed = "We could not read the earlier messages."
    const val earlierLoadingLine = "Loading earlier messages\u2026"

    /** earlierFetch: the answer must be exactly the range asked for (a page ending at [before]); a thread that shrank in
     *  between answers a clamped range, which prepended here would be wrong or doubled rows. */
    fun readOlder(reply: BoardReply, before: Int): OlderRead {
        val obj = reply.body
        val rows = obj?.get("messages") as? List<*>
        // Every entry a message object, or the answer is not read (the iPhone's [[String: Any]]).
        if (reply.status !in 200..299 || rows == null || rows.any { it !is Map<*, *> }) {
            val said = str(obj?.get("error"))?.let(::sentence)?.takeIf { it.isNotBlank() }
            return OlderRead.Failed(if (reply.status == 0) olderFailed else said ?: olderFailed)
        }
        val olderCount = integer(obj["olderCount"]) ?: 0
        if (olderCount < 0 || olderCount + rows.size != before) return OlderRead.Moved
        // An empty page would make no progress and be asked again on every read.
        if (rows.isEmpty()) return OlderRead.Failed(olderFailed)
        // Ids by position from the oldest message: stable across pages and reads, never shared with the latest read.
        val parsed = parseRows(rows, idPrefix = "older|$olderCount|")
        // The position of each row kept, by the same rule parseRows keeps it (a map with text).
        val positions = rows.indices.filter { (rows[it] as? Map<*, *>)?.get("text") is String }.map { olderCount + it }
        return OlderRead.Page(parsed, positions, olderCount)
    }

    /** The earlier messages shown in one open chat, and where they reach. */
    data class Earlier(
        val open: Boolean = false,
        /** The position of the oldest row loaded (0: the first message is loaded). */
        val before: Int = 0,
        /** The position just after the newest earlier row. */
        val end: Int = 0,
        val rows: List<Row> = emptyList(),
        val loading: Boolean = false,
        val filling: Boolean = false,
        /** A failed load: the line says so until Try again, and nothing loads by itself meanwhile. */
        val because: String? = null,
        /** "The thread changed under the page" answers in a row. */
        val moved: Int = 0,
        /** The failure is that the thread kept moving, so Try again starts from the latest read (the board's handler). */
        val movedOut: Boolean = false,
        /** Bumped by every reset (the board's EARLIER.opening): an answer that comes back for an older one is dropped. */
        val opening: Int = 0,
    )

    /** earlierNearTop: whether reaching the top should load the page before it. */
    fun shouldLoadEarlier(e: Earlier, olderCount: Int): Boolean = when {
        e.loading -> false
        e.open -> e.before > 0 && e.because == null
        else -> olderCount > 0
    }

    /** The chat's gate: only once the first scroll to the newest message has settled (or the chat is too short to
     *  scroll), only with the top on screen, and only when [shouldLoadEarlier] allows. */
    fun shouldAsk(settled: Boolean, topVisible: Boolean, e: Earlier, olderCount: Int): Boolean =
        settled && topVisible && shouldLoadEarlier(e, olderCount)

    /** The state as a load starts (opening it at the read's olderCount the first time). */
    fun startLoad(e: Earlier, olderCount: Int): Earlier =
        (if (e.open) e else Earlier(open = true, before = olderCount, end = olderCount, moved = e.moved, opening = e.opening + 1))
            .copy(loading = true, because = null)

    /** earlierMore's outcome: rows prepended; the thread moved (start again once, then a failure); or failed. An answer
     *  for an older opening than the state's is dropped: null. */
    fun finishLoad(e: Earlier, read: OlderRead, opening: Int): Earlier? {
        if (opening != e.opening || !e.loading) return null
        val next = e.copy(loading = false)
        return when (read) {
            is OlderRead.Page -> next.copy(rows = read.rows + e.rows, before = read.olderCount, moved = 0)
            OlderRead.Moved -> {
                val moved = e.moved + 1
                if (moved < 2) Earlier(moved = moved, opening = e.opening + 1)
                else next.copy(moved = moved, because = olderFailed, movedOut = true)
            }
            is OlderRead.Failed -> next.copy(because = read.why)
        }
    }

    /** Try again: the failure is cleared and the moved count starts over. After a thread that kept moving, it starts again
     *  from the latest read (closed, so the next load opens at its olderCount), as the board's Try again does. */
    fun retryEarlier(e: Earlier): Earlier =
        if (e.movedOut) Earlier(opening = e.opening + 1) else e.copy(because = null, moved = 0)

    /** A moved answer during a gap fill: start again, as earlierFillGap does. */
    fun resetEarlier(e: Earlier): Earlier = Earlier(moved = e.moved, opening = e.opening + 1)

    /** earlierFillGap: messages that left the latest 200 while the chat was open sit at [end, olderCount). */
    fun hasGap(end: Int, olderCount: Int): Boolean = olderCount > end

    /** The rows a gap page brings: only those at or after [end] (the page may reach further back than the gap), by their
     *  positions, so a row the phone dropped shifts nothing. */
    fun gapRows(rows: List<Row>, positions: List<Int>, end: Int): List<Row> =
        rows.zip(positions).filter { it.second >= end }.map { it.first }

    /** What the chat draws: the earlier rows, then the latest read's. */
    fun shownRows(e: Earlier, t: Thread): List<Row> = if (e.open) e.rows + t.rows else t.rows

    /** kosmos#8046 slice C2: the message a Reply chosen by its `at` answers, while it is shown and may still be answered;
     *  null once it is not (an earlier page closed, the window moved past it), and the screen then forgets the Reply. */
    fun replyTarget(e: Earlier, t: Thread, at: String?, session: String): Row? =
        at?.let { a -> shownRows(e, t).firstOrNull { it.atRaw == a && it.answerable(session) } }

    /** kosmos#7265: a read that slid the latest window (a new message pushes the oldest out) would take those rows off the
     *  top of an open chat. The rows that left are kept in the loaded earlier rows from the previous read itself: only
     *  when the two reads overlap by id (the fresh window's first row is the previous one's row at the same position),
     *  and not while a page or a gap fill is in flight (they write the same rows). Otherwise unchanged: with pages open the
     *  gap fill fetches them; with none open they are not kept (they leave the top, as on the iPhone). */
    fun carryDropped(e: Earlier, previous: Thread?, fresh: Thread): Earlier {
        // The shift counts the Mac's rows and indexes the parsed ones, as on the iPhone: a row the phone cannot draw in the
        // window misaligns them, and the id check below then keeps nothing, leaving the rows to the gap fill.
        if (previous == null || e.loading || e.filling) return e
        val shift = fresh.olderCount - previous.olderCount
        val first = fresh.rows.firstOrNull() ?: return e
        if (shift <= 0 || shift >= previous.rows.size || previous.rows[shift].id != first.id) return e
        // Positions previous.olderCount until fresh.olderCount. Their ids are by position, as a page's are: a read's id (at,
        // from, kind and its number in that read) can come back on another row in a later read, and the list keys its
        // lines by id (a key twice is a crash on Android, where the iPhone only misdraws). Never shared with a page's
        // either: a page's id is its start and the Mac's id.
        val dropped = previous.rows.subList(0, shift).mapIndexed { i, r -> r.copy(id = "carried|${previous.olderCount + i}|${r.id}") }
        if (!e.open) return e.copy(open = true, rows = dropped, before = previous.olderCount, end = fresh.olderCount)
        // Open: only what lies at or after the loaded rows' end, and only when they reach the previous window.
        if (e.end < previous.olderCount || e.end >= fresh.olderCount) return e
        // A backstop only: carried ids are by position, so none can already be loaded.
        val known = e.rows.mapTo(HashSet()) { it.id }
        return e.copy(rows = e.rows + dropped.drop(e.end - previous.olderCount).filter { it.id !in known }, end = fresh.olderCount)
    }

    // MARK: layout (runs, times, day lines)

    sealed class Item {
        abstract val id: String
        data class Day(override val id: String, val label: String) : Item()
        /** A bubble's time and tail go on the last of a run. */
        data class Message(override val id: String, val row: Row, val firstOfRun: Boolean, val lastOfRun: Boolean) : Item()
    }

    private fun sameDay(a: Long, b: Long, zone: TimeZone): Boolean {
        val x = Calendar.getInstance(zone).apply { timeInMillis = a }
        val y = Calendar.getInstance(zone).apply { timeInMillis = b }
        return x.get(Calendar.YEAR) == y.get(Calendar.YEAR) && x.get(Calendar.DAY_OF_YEAR) == y.get(Calendar.DAY_OF_YEAR)
    }

    /** A day line whenever the day changes. A run is consecutive messages from one side on one day; Kosmos's lines and
     *  way-through rows stand alone. */
    fun items(rows: List<Row>, now: Long, zone: TimeZone = TimeZone.getDefault()): List<Item> {
        fun inRun(r: Row) = r.who != Who.KOSMOS && r.wayThrough == null
        fun together(a: Row?, b: Row): Boolean {
            if (a == null || !inRun(a) || !inRun(b) || a.who != b.who) return false
            val x = a.at; val y = b.at
            return if (x != null && y != null) sameDay(x, y, zone) else true
        }
        val out = ArrayList<Item>()
        var shownDay: Long? = null
        rows.forEachIndexed { i, r ->
            val at = r.at
            if (at != null && (shownDay?.let { !sameDay(at, it, zone) } ?: true)) {
                out.add(Item.Day("day|" + r.id, dayLine(at, now, zone)))
                shownDay = at
            }
            val prev = if (i > 0) rows[i - 1] else null
            val next = rows.getOrNull(i + 1)
            out.add(Item.Message(r.id, r, firstOfRun = !together(prev, r), lastOfRun = next?.let { !together(r, it) } ?: true))
        }
        return out
    }

    /** "Today", "Yesterday", then "Monday 21 October" (with the year when it is not this year), in en_GB as the iPhone. */
    fun dayLine(day: Long, now: Long, zone: TimeZone = TimeZone.getDefault()): String {
        if (sameDay(day, now, zone)) return "Today"
        val yesterday = Calendar.getInstance(zone).apply { timeInMillis = now; add(Calendar.DAY_OF_YEAR, -1) }.timeInMillis
        if (sameDay(day, yesterday, zone)) return "Yesterday"
        val c = Calendar.getInstance(zone).apply { timeInMillis = day }
        val n = Calendar.getInstance(zone).apply { timeInMillis = now }
        val pattern = if (c.get(Calendar.YEAR) == n.get(Calendar.YEAR)) "EEEE d MMMM" else "EEEE d MMMM yyyy"
        return java.text.SimpleDateFormat(pattern, Locale.UK).apply { timeZone = zone }.format(java.util.Date(day))
    }

    /** The newest message: the last row that has the Mac's time (a time-less line such as the account line is not one).
     *  The one rule for followKey and for the newest card's picture in ChatScreen's follow key, so the two cannot drift. */
    fun newestRow(thread: Thread): Row? = thread.rows.lastOrNull { it.atRaw != null }

    /** What changes when a new message arrives: the count with the last row that has the Mac's time (followKey). */
    fun followKey(thread: Thread): String = "${thread.rows.size}|" + (newestRow(thread)?.id ?: "")

    // MARK: sending

    sealed class PendingState {
        object Sending : PendingState()
        /** Delivered, or held for Kosmos to send by itself (kosmos#11466), kept as a row at [at]: shown as sent until a read
         *  brings that row. */
        data class Kept(val at: String) : PendingState()
        /** Kept as a row at [at] but not delivered: faded, with the words the row will have, nothing to tap. */
        data class KeptUndelivered(val at: String, val note: String) : PendingState()
        /** Taken with no row: shown as sent until a read holds the same words. */
        object Taken : PendingState()
        /** Not taken: the Mac's reason, or null when no answer came (it may have arrived). */
        data class Failed(val reason: String?) : PendingState()
        /** It may have arrived: "Not confirmed", nothing to tap. */
        object Unconfirmed : PendingState()
    }

    data class Pending(
        val id: String,
        val text: String,
        val at: Long,
        val state: PendingState = PendingState.Sending,
        /** The newest row time already shown when it was sent: a row that clears it must be newer. */
        val after: String? = null,
        /** kosmos#8046 slice C2: the `at` of the message it answers, kept through a retry (dropped only by Send as a new
         *  message). */
        val replyTo: String? = null,
        /** kosmos#11478: the files it carries (a /giphy GIF's copy), sent again with it on Try again. */
        val attachments: List<String> = emptyList(),
    ) {
        val failed: Boolean get() = state is PendingState.Failed
        val shownAsSent: Boolean get() = state is PendingState.Kept || state == PendingState.Taken
        val deletable: Boolean get() = state is PendingState.Failed || state == PendingState.Taken || state == PendingState.Unconfirmed
    }

    sealed class SendResult {
        data class Kept(val at: String) : SendResult()
        data class KeptUndelivered(val at: String, val note: String) : SendResult()
        object Taken : SendResult()
        object Unconfirmed : SendResult()
        data class Refused(val why: String?) : SendResult()
        object NoAnswer : SendResult()
    }

    /** The Mac's answer to a send. A 5xx may come from the relay after the Mac took it, so it is no answer (a retry reads
     *  first), even with words; the board's refusals are 4xx. */
    fun sendResult(reply: BoardReply): SendResult {
        val obj = reply.body
        val d = obj?.get("delivery") as? Map<*, *>
        val state = d?.get("state") as? String
        if (reply.status in 200..299 && state != null) {
            val at = str(d["at"])
            if (obj["recorded"] == true && at != null) {
                // kosmos#11466: held is kept as a sent one is, with nothing under it (Kosmos sends it by itself).
                if (state == "placed" || state == "held") return SendResult.Kept(at)
                val note = when {
                    state == "unconfirmed" -> "Not confirmed"
                    d["duplicateOf"] == null -> failedWords
                    else -> "Not sent"
                }
                return SendResult.KeptUndelivered(at, note)
            }
            if (state == "placed") return SendResult.Taken
            if (state == "unconfirmed") return SendResult.Unconfirmed
            // Not delivered and no row kept: a refusal. With no reason it becomes Failed(null) as no answer does, so Try
            // again reads first; that only costs a read, since it sends only if the conversation does not hold it.
            return SendResult.Refused(str(d["because"]))
        }
        if (reply.status == 0 || reply.status >= 500) return SendResult.NoAnswer
        if (Agents.sessionEnded(reply.status, reply.contentType)) return SendResult.NoAnswer
        // A 2xx with no delivery state (an older board, or something between answering 200): the Mac may have taken it,
        // so it is not confirmed, never a failure (iteration 4 review).
        if (reply.status in 200..299) return SendResult.Unconfirmed
        return SendResult.Refused(str(obj?.get("error")))
    }

    fun pendingState(result: SendResult): PendingState = when (result) {
        is SendResult.Kept -> PendingState.Kept(result.at)
        is SendResult.KeptUndelivered -> PendingState.KeptUndelivered(result.at, result.note)
        SendResult.Taken -> PendingState.Taken
        SendResult.Unconfirmed -> PendingState.Unconfirmed
        is SendResult.Refused -> PendingState.Failed(result.why)
        SendResult.NoAnswer -> PendingState.Failed(null)
    }

    /**
     * The pending messages still to show once a read is in. One kept as a row goes when the read holds that row (by the
     * Mac's time). One taken without a row, or with no answer, goes when the read holds a row of the person's with the same
     * words, newer than [Pending.after] (or no more than a minute before it was sent). Each row stands for one at most.
     */
    fun settled(pending: List<Pending>, thread: Thread): List<Pending> {
        val unused = thread.rows.filter { it.who == Who.PERSON }.toMutableList()
        val gone = HashSet<String>()
        for (p in pending) {
            val at = when (val s = p.state) { is PendingState.Kept -> s.at; is PendingState.KeptUndelivered -> s.at; else -> null }
                ?: continue
            val i = unused.indexOfFirst { it.atRaw == at }
            if (i >= 0) { unused.removeAt(i); gone.add(p.id) }
        }
        for (p in pending) {
            val s = p.state
            val byWords = s == PendingState.Taken || s == PendingState.Unconfirmed || (s is PendingState.Failed && s.reason == null)
            if (!byWords) continue
            val words = sameWords(p.text)
            fun newer(r: Row): Boolean {
                if (p.after != null) return (Agents.isoDate(r.atRaw) ?: Long.MIN_VALUE) > (Agents.isoDate(p.after) ?: Long.MAX_VALUE)
                return r.at?.let { it >= p.at - sameWordsSlackMs } ?: true
            }
            val i = unused.indexOfFirst { sameWords(it.text) == words && newer(it) }
            if (i >= 0) { unused.removeAt(i); gone.add(p.id) }
            // Delivered but never written down: once a newer row is in and still not this one, it never will be.
            else if (s == PendingState.Taken && p.after != null && thread.rows.any { newer(it) }) gone.add(p.id)
        }
        return pending.filter { it.id !in gone }
    }

    /** What a new send must be matched after: the newest row's time by date, as the iPhone's newestSeen (a row listed out of time order does not lower it). */
    fun newestAt(rows: List<Row>): String? =
        rows.filter { !it.atRaw.isNullOrEmpty() }.maxByOrNull { Agents.isoDate(it.atRaw) ?: Long.MIN_VALUE }?.atRaw

    /** The line under a phone-sent message that was not taken. */
    fun notSentLine(agentRunning: Boolean, name: String): Pair<String, Boolean> =
        if (agentRunning) "Not sent. Tap to try again." to true else "Not sent. $name isn't running on your computer." to false

    // MARK: the failed line under a row the Mac could not deliver (the board's dmFailedLine)

    data class FailedLine(val button: String?, val canRetry: Boolean, val because: String) {
        val text: String get() = failedWords + (button?.let { ", $it." } ?: ".")
    }

    /** The `at` of the person's newest message: only that one is offered again (an older one would arrive out of order). */
    fun newestMineAt(rows: List<Row>): String? = rows.lastOrNull { it.who == Who.PERSON && !it.atRaw.isNullOrEmpty() }?.atRaw

    /** null for a row that does not get the line. [flying]: this phone is sending it again now. */
    fun failedLine(row: Row, newestMineAt: String?, flying: Boolean): FailedLine? {
        if (row.who != Who.PERSON || !(row.notSent == failedWords || (row.retrying && flying))) return null
        val newest = newestMineAt == null || newestMineAt == row.atRaw
        val canRetry = row.canSendAgain && newest
        val button = if (flying && (canRetry || row.retrying)) "sending…" else if (canRetry) "try again" else null
        return FailedLine(button, canRetry && !flying, sentence(row.because ?: "we could not reach them"))
    }

    /** What is said after Try again: a refusal (also shown under the box), or what happened. */
    data class RetrySaid(val said: String, val refused: Boolean)

    fun retryResult(reply: BoardReply): RetrySaid {
        // A 5xx may come from the relay after the Mac took it (sendResult): no answer, not a refusal.
        if (reply.status == 0 || reply.status >= 500) return RetrySaid(retryNoAnswer, true)
        if (reply.status !in 200..299) return RetrySaid(sentence(str(reply.body?.get("error")) ?: "we could not send it again"), true)
        val state = (reply.body?.get("delivery") as? Map<*, *>)?.get("state") as? String
        return RetrySaid(when (state) {
            // kosmos#11466: a held message is one Kosmos sends by itself, so it reads as sent, as sendResult answers Kept.
            "placed", "held" -> "Sent."
            "unconfirmed" -> "We could not confirm it went. Check its window before sending it again."
            else -> "$failedWords."
        }, false)
    }

    /** Capitalised, with a full stop unless it already ends a sentence (Board.sentence). */
    fun sentence(s: String?): String {
        val said = s?.trim().orEmpty()
        if (said.isEmpty()) return ""
        val first = said.offsetByCodePoints(0, 1)   // a whole first character, never half a surrogate pair
        return said.substring(0, first).uppercase() + said.substring(first) + (if (said.last() in ".!?") "" else ".")
    }

    // MARK: a message's text (inline Markdown the bubble draws; links only to web pages)

    sealed class Span {
        data class Text(val text: String, val bold: Boolean = false, val code: Boolean = false, val strike: Boolean = false,
                        val italic: Boolean = false) : Span() {
            val plain get() = !bold && !code && !strike && !italic
        }
        data class Link(val text: String, val url: String) : Span()
    }

    /** A link is kept only when it opens a web page: http or https, with a host (LinkPreview.hostOf reads it, not
     *  java.net.URI, which refuses `|`, `[]` in a query and other characters the board links). No backslash (a browser
     *  reads it as a slash, so the host shown could differ from the one opened), whitespace or control character. */
    fun isWebLink(url: String): Boolean {
        val scheme = url.substringBefore("://", "").lowercase(java.util.Locale.ROOT)
        if (scheme != "http" && scheme != "https") return false
        if (url.any { it == '\\' || it.isWhitespace() || it.isISOControl() }) return false
        return LinkPreview.hostOf(url) != null
    }

    // The Unicode spaces are listed by hand: `\s` is ASCII on the desktop JVM and Unicode on Android's ICU, so a URL
    // would end at a no-break space on a device and not in the tests. Listed (the vertical tab too, which only the JVM's
    // `\s` has), both end it there.
    // `__bold__` has no word boundaries, as the board's rule has none (a__b__c is bold there too).
    // An italic may hold a bold run (`*a **b** c*`, `***both***`), as on the board, which makes the bold first and the
    // italics around it; an italic star never closes against the start of a `**`. Its body takes a code span whole, so
    // a star or underscore inside code never closes it (the board takes code out first): "* run `rm *.tmp` now" keeps
    // its code, and `*a `b` c*` is italic around the code.
    // The italic rules' word characters are written out ASCII, as JavaScript's \w is (the board's pjInline): Android's ICU
    // reads \w as any Unicode letter, so "café_x_" would stay plain on the phone and be italic on the board and in tests.
    // A link's words are at most 2000 characters, so a long line of "[" with no "](" is scanned a bounded way from each
    // one, never to the end of the line (iteration 4 review: quadratic on a pathological agent message).
    // The emphasis bodies are built from named parts so each arm reads a code span the same way. [tick] is a code span,
    // or a lone backtick (one with no closing backtick later on its line, or one right before another backtick, so an
    // empty pair too), which is plain text as the board reads it. [emphasisBody] is one possessive group of parts that
    // never overlap (a character other than the mark, a nested bold, a code span, a lone backtick), so the matcher never
    // backtracks into it and Java's engine loops over it without a stack frame per part
    // (ChatMarkdownTest.emphasisOverManyBackticksDoesNotOverflow). Android's ICU engine is unmeasured: see [spans].
    private const val tick = """`[^`\n]+`|`(?![^`\n]+`)"""
    private fun emphasisBody(mark: String, nested: String? = null) =
        "(?:" + listOfNotNull("""[^$mark\n`]""", nested, tick).joinToString("|") + ")++"
    private val boldBody = emphasisBody("*")
    private val strikeBody = emphasisBody("~")
    private val underBody = emphasisBody("_")
    private val italicBody = emphasisBody("*", """\*\*${boldBody}\*\*""")
    private val underItalicBody = emphasisBody("_", """__${underBody}__""")
    private val inline = Regex(
        """\[([^\]\n]{1,2000})]\(([^)\s\u000B\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+)\)""" +
            """|\*\*(${boldBody})\*\*|`([^`\n]+)`|~~(${strikeBody})~~|__(${underBody})__""" +
            """|(?<![*A-Za-z0-9_])\*(${italicBody})\*(?![*A-Za-z0-9_])""" +
            """|(?<![A-Za-z0-9_])_(${underItalicBody})_(?![A-Za-z0-9_])""" +
            """|(https?://[^\s\u000B\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000<>"]+)""")

    /** The bubble's runs: `[words](url)` (a link only for a web address; otherwise the words alone), `**bold**` and
     *  `__bold__`, `` `code` ``, `~~strike~~` (two tildes only, kosmos#9490), `*italic*` and `_italic_` (kosmos#8046 slice
     *  H: the board's pjInline rules, an asterisk or underscore not inside a word, so snake_case and 2*3*4 stay as typed;
     *  the iPhone's system reader italicises the same), and plain web addresses linked. Line breaks are kept. */
    /** Every match of the inline rule in [text], with no fallback: [spans] catches what this throws, and the tests call
     *  it directly so an engine failure shows as a failure instead of as the text read plain. */
    internal fun inlineMatches(text: String): List<MatchResult> = inline.findAll(text).toList()

    fun spans(text: String): List<Span> {
        val out = ArrayList<Span>()
        var i = 0
        // Android's ICU engine keeps its backtrack stack on the heap, with a limit no device run has measured here: a
        // message past it reads as typed rather than failing to draw its bubble.
        val found = try { inlineMatches(text) } catch (e: StackOverflowError) { null } catch (e: RuntimeException) { null }
            ?: return listOf(Span.Text(text))
        for (m in found) {
            if (m.range.first > i) out.add(Span.Text(text.substring(i, m.range.first)))
            val g = m.groups
            var end = m.range.last + 1
            when {
                g[1] != null -> { val words = g[1]!!.value; val url = g[2]!!.value
                    out.add(if (isWebLink(url)) Span.Link(words, url) else Span.Text(words)) }
                g[3] != null -> spans(g[3]!!.value).forEach { out.add(if (it is Span.Text) it.copy(bold = true) else it) }
                g[4] != null -> out.add(Span.Text(g[4]!!.value, code = true))
                g[5] != null -> spans(g[5]!!.value).forEach { out.add(if (it is Span.Text) it.copy(strike = true) else it) }
                // What the marks hold (bold, strike, italic; never code) is read again, so a link inside stays a link (the board holds links first and
                // puts the emphasis around them).
                g[6] != null -> spans(g[6]!!.value).forEach { out.add(if (it is Span.Text) it.copy(bold = true) else it) }
                g[7] != null -> spans(g[7]!!.value).forEach { out.add(if (it is Span.Text) it.copy(italic = true) else it) }
                g[8] != null -> spans(g[8]!!.value).forEach { out.add(if (it is Span.Text) it.copy(italic = true) else it) }
                else -> {
                    // A sentence's closing punctuation is not part of the address.
                    var url = g[9]!!.value
                    while (url.isNotEmpty() && url.last() in ".,;:!?)'") url = url.dropLast(1)
                    end = m.range.first + url.length
                    out.add(if (isWebLink(url)) Span.Link(url, url) else Span.Text(url))
                }
            }
            i = end
        }
        if (i < text.length) out.add(Span.Text(text.substring(i)))
        return merge(out)
    }

    private fun merge(spans: List<Span>): List<Span> {
        val out = ArrayList<Span>()
        for (s in spans) {
            val last = out.lastOrNull()
            if (s is Span.Text && last is Span.Text && s.plain && last.plain) {
                out[out.size - 1] = Span.Text(last.text + s.text)
            } else if (!(s is Span.Text && s.text.isEmpty())) out.add(s)
        }
        return out
    }

    /** The links a message shows, in order (the iPhone's messageLinks). TalkBack offers each in its Links menu, from the
     *  bubble's link annotations; nothing here wires that. */
    fun links(text: String): List<String> = spans(text).filterIsInstance<Span.Link>().map { it.url }

    /** The person, as the chat names them: in a bubble's TalkBack label and in the reply line over an answer. English, as
     *  every word the chat speaks is today. */
    const val selfName = "You"

    /** kosmos#8046 (TalkBack bubble read): what TalkBack says for a bubble, shaped as the iPhone's ChatView
     *  `spoken(who:at:text:)`: who wrote it, the time when the row has one, then the words. Unlike the iPhone (whose
     *  Board.messageSpoken passes text with no table through unchanged, marks and all), the words are read as the bubble
     *  draws them: no Markdown marks, a link by its words. A table is read by its rows, as the iPhone reads it and as
     *  Android draws it (ChatMarkdown.messageSpoken, kosmos#8046 slice H).
     *  "You" for the person's own ([mine]), else [name]. A blank message says only who and when (the iPhone keeps the
     *  colon). Only the label: the bubble keeps its own node, so its actions and each link's entry stay where they are. */
    fun bubbleSpoken(mine: Boolean, name: String, at: String?, text: String): String {
        val words = spokenWords(text)
        val said = (if (mine) selfName else name) + (at?.let { ", $it" } ?: "")
        return if (words.isBlank()) said else "$said: $words"
    }

    /** What TalkBack says for a message the person sent that the Mac has not brought back as a row yet: as its kept row
     *  will say it ([bubbleSpoken]), with the time only once it shows as sent, as the iPhone's PendingBubble
     *  (`at: item.shownAsSent ? item.at : nil`). [time] formats [Pending.at] as the line under the bubble does. Unlike
     *  a kept row's, this bubble is merged into SentRow's clickable Box, so the label is that one element's. */
    fun pendingSpoken(pending: Pending, time: (Long) -> String): String = bubbleSpoken(
        mine = true, name = selfName, at = if (pending.shownAsSent) time(pending.at) else null, text = pending.text)

    /** kosmos#8046 (the bubble read's follow-up): what TalkBack says for a message with files, the iPhone's
     *  Board.filesRowSpoken (BoardLogic.swift): who, the time when it has one, the words shown (as [bubbleSpoken] reads
     *  them) and how many files, then the not-sent words, lowercased, and why ([because] as Android's line under the
     *  cards draws it, for any not-sent row; the iPhone adds a sentence-cased reason only on the person's own failed
     *  rows, see .claude/plans/fileslabel-8046.md). "You" for the person's own. The names are each card's own to say. */
    fun filesRowSpoken(mine: Boolean, name: String, at: String?, text: String, count: Int, notSent: String?,
                       because: String? = null): String {
        val words = spokenWords(text)
        var said = (if (mine) selfName else name) + (at?.let { ", $it" } ?: "") + ": "
        // Words that end in a stop of their own, or in a colon, semicolon or comma, take no comma after it (reviews 5
        // and post-rebase 2).
        val w = words.trim()
        if (w.isNotEmpty()) said += if (endsInStop(w) || w.last() in ":;,") "$w " else "$w, "
        said += if (count == 1) "1 file" else "$count files"
        val why = because?.trim()?.takeIf { it.isNotEmpty() }
        notSent?.trim()?.takeIf { it.isNotEmpty() }?.let { said += ", " + it.lowercase(java.util.Locale.ROOT) + (why?.let { b -> ". $b" } ?: "") }
        return said
    }

    /** kosmos#8046 (fileslabel review 4): a file card's TalkBack description, with the message's label ([lead]) before
     *  it on the first card of a message with no words. One stop between them, not two when the lead ends in one. */
    fun fileCardSpoken(lead: String?, name: String, meta: String): String {
        val l = lead?.trimEnd()?.takeIf { it.isNotEmpty() }
        val head = when { l == null -> ""; endsInStop(l) -> "$l "; else -> "$l. " }
        return head + name + ", " + meta
    }

    /** Spoken text that already ends in a stop (. ? ! or an ellipsis), allowing a closing quote or bracket after it,
     *  so a join adds no second one (fileslabel reviews 5 and 6). */
    private fun endsInStop(s: String): Boolean = s.trimEnd('"', '\'', ')', ']', '\u201D', '\u2019').lastOrNull()?.let { it in ".?!\u2026" } == true

    /** A message's words as its bubble draws them, for TalkBack: no Markdown marks, a link by its words, a table by its
     *  rows ([ChatMarkdown.messageSpoken]). One place, so a bubble and a files row read the same words the same way. */
    private fun spokenWords(text: String): String = ChatMarkdown.messageSpoken(text)

    // MARK: kosmos#8046 slice C2 part 1: the line over a message that answers another (the board's dmReplyHead, the
    // iPhone's Board.replyHead and ReplyHeadLine, BoardLogic.swift and ChatView.swift).

    /** What a message that answers another says about it. */
    sealed class ReplyHead {
        data class Answers(val who: String, val gist: String) : ReplyHead()
        data object FurtherBack : ReplyHead()
        data object Unavailable : ReplyHead()
    }

    /**
     * dmReplyHead for [target] (a row's replyTo, the original's `at`) among [rows], the rows shown. [olderLeft] is how many
     * older messages are not shown: "further back" only when some are and the original is older than the oldest here.
     */
    fun replyHead(target: String?, rows: List<Row>, agentName: String, session: String = "", olderLeft: Int): ReplyHead? {
        target ?: return null
        rows.firstOrNull { it.atRaw == target }?.let { orig ->
            // kosmos#10857: a reply to the wake hello names Kosmos (the board's dmReplyWho).
            return ReplyHead.Answers(if (orig.who == Who.PERSON) selfName else if (orig.wake != null) "Kosmos" else agentName, replyGist(orig, agentName, session))
        }
        // The Mac's `at` is an ISO time, so it orders as text, as the iPhone's String comparison does.
        val oldest = rows.mapNotNull { it.atRaw }.minOrNull()
        if (olderLeft > 0 && oldest != null && target < oldest) return ReplyHead.FurtherBack
        return ReplyHead.Unavailable
    }

    /** The line as drawn (the iPhone's ReplyHeadLine body). */
    fun replyHeadShown(h: ReplyHead): String = when (h) {
        is ReplyHead.Answers -> h.who + ": " + h.gist
        ReplyHead.FurtherBack -> "Original message is further back"
        ReplyHead.Unavailable -> "Original message unavailable"
    }

    /** The line as TalkBack reads it (ReplyHeadLine.words): "Answers <who>: <gist>." with a stop unless it ends in one. */
    fun replyHeadWords(h: ReplyHead): String = when (h) {
        is ReplyHead.Answers -> "Answers " + h.who + ": " + h.gist + (if (h.gist.lastOrNull()?.let { it in ".!?\u2026" } == true) "" else ".")
        ReplyHead.FurtherBack -> "Original message is further back."
        ReplyHead.Unavailable -> "Original message unavailable."
    }

    /**
     * pjReplyGist: what the line says of the original: its first line (an agent's own leading name dropped), else "a file"
     * for a message with files, else "a message". The first file's name, as the iPhone (kosmos#8046 E1 parses them);
     * "a file" only for a row marked as carrying files none of which could be read.
     */
    fun replyGist(row: Row, agentName: String = "", session: String = ""): String {
        val raw = if (row.who == Who.AGENT) dropSelfName(row.text, listOf(agentName, session)) else row.text
        val words = replyWords(raw)
        if (words.isNotEmpty()) return words
        return row.files.firstOrNull()?.name ?: if (row.hasFiles) "a file" else "a message"
    }

    /** pjReplyWords: the first non-empty line, at most two marks on a letter, cut to 80 code points with an ellipsis. */
    fun replyWords(text: String): String {
        // JavaScript's trim: whitespace, line ends (a \r of CRLF) and the byte-order mark.
        val line = text.split("\n").map { l -> l.trim { it.isWhitespace() || it == '\uFEFF' } }.firstOrNull { it.isNotEmpty() } ?: ""
        val kept = ArrayList<Int>()
        var marks = 0
        var i = 0
        while (i < line.length) {
            val cp = line.codePointAt(i)
            i += Character.charCount(cp)
            val t = Character.getType(cp)
            val isMark = t == Character.NON_SPACING_MARK.toInt() || t == Character.COMBINING_SPACING_MARK.toInt() ||
                t == Character.ENCLOSING_MARK.toInt()
            marks = if (isMark) marks + 1 else 0
            if (isMark && marks > 2) continue
            kept.add(cp)
        }
        fun str(cps: List<Int>) = buildString { cps.forEach { appendCodePoint(it) } }
        if (kept.size <= 80) return str(kept)
        // Trailing space as JavaScript's \s reads it, Unicode spaces included: not a regex, whose \s is ASCII on the
        // JVM the tests run on and Unicode on the phone (ICU).
        return str(kept.take(80)).trimEnd { it.isWhitespace() } + "\u2026"
    }

    /**
     * pjDropSelfName: an agent's own name at the start of its message ("Dana: ...", "**Dana**: ...", "Dana - ..."), which the
     * line already says beside the gist. Exact case, longest name first; kept when nothing follows.
     */
    fun dropSelfName(words: String, names: List<String>): String {
        // Swift's .whitespaces: tab and the Unicode space separators.
        val sorted = names.map { n -> n.trim { it == '\t' || Character.getType(it) == Character.SPACE_SEPARATOR.toInt() } }
            .filter { it.isNotEmpty() }.sortedByDescending { it.length }
        // [0-9], not \\d: the board's JavaScript \\d is ASCII only.
        val sep = "(?:[ \\t]*:(?![/0-9])|[ \\t]+[\u2013\u2014-](?=[ \\t]))"
        for (name in sorted) {
            val q = Regex.escape(name)
            val patterns = listOf("^[ \\t]*" + q + sep + "[ \\t]*", "^[ \\t]*(\\*\\*|__)" + q + "(?:" + sep + "[ \\t]*\\1|\\1" + sep + ")[ \\t]*")
            for (pattern in patterns) {
                val m = Regex(pattern).find(words) ?: continue
                val rest = words.substring(m.range.last + 1).replace(Regex("^(?:[ \\t]*\\r?\\n)+"), "")
                if (rest.isNotBlank()) return rest
            }
        }
        return words
    }

    /**
     * dmReplyAdjacency (#3745): a reply right under the message it answers, or right under another reply to it whose line
     * was left out, already reads that way, so its line is left out on screen (TalkBack still hears it). The ids of the rows
     * whose line is left out.
     */
    fun repliesUnderOriginal(rows: List<Row>): Set<String> {
        val hidden = HashSet<String>()
        var prevHid = false
        val ats = rows.mapNotNull { it.atRaw }.toHashSet()
        for ((i, row) in rows.withIndex()) {
            val target = row.replyTo
            if (target == null || i == 0) { prevHid = false; continue }
            val prev = rows[i - 1]
            val adjacent = prev.atRaw == target || (prev.replyTo == target && prevHid)
            if (adjacent) hidden.add(row.id)
            prevHid = adjacent && target in ats
        }
        return hidden
    }

    /**
     * dmReplyAdjacency's `next` (Board.pendingRepliesUnderOriginal): the phone-sent replies, in order after the shown
     * [rows], whose line is left out (right under their original, or under another left-out reply to it).
     */
    fun pendingRepliesUnderOriginal(pending: List<Pending>, rows: List<Row>): Set<String> {
        val hidden = mutableSetOf<String>()
        val ats = rows.mapNotNull { it.atRaw }.toSet()
        var prevAt = rows.lastOrNull()?.atRaw
        var prevReplyTo = rows.lastOrNull()?.replyTo
        var prevHid = rows.lastOrNull()?.let { it.id in repliesUnderOriginal(rows) } ?: false
        for (p in pending) {
            val target = p.replyTo
            if (target == null) { prevAt = null; prevReplyTo = null; prevHid = false; continue }
            val adjacent = prevAt == target || (prevReplyTo == target && prevHid)
            if (adjacent) hidden += p.id
            prevHid = adjacent && target in ats
            prevAt = null
            prevReplyTo = target
        }
        return hidden
    }

    /** The strip's words, and what TalkBack hears when Reply is chosen (ChatView.replyingLine): "Replying to <the
     *  agent>: <gist>". */
    fun replyingLine(row: Row, agentName: String, session: String = ""): String =
        "Replying to $agentName: " + replyGist(row, agentName, session)

    /** The Mac's two refusals that ask for the reply to go as a new message (server.js: its original gone, or a
     *  conversation this computer does not keep); only these offer Send as a new message (Board.replyRefusedForGood). */
    fun replyRefusedForGood(reason: String?): Boolean =
        reason != null && (reason.startsWith("That message is no longer in this conversation") ||
            reason.startsWith("This conversation is not kept on this computer, so there is no message to reply to"))

    /** The board's "Press x" (its reply strip) taken out, for a bubble that offers its own Send as a new message. */
    fun withoutStripInstruction(reason: String): String =
        reason.replace(" Press \u00D7 to send this as a new message.", "").replace("Press \u00D7 to send this as a new message.", "")

    /**
     * A send from the box while a reply may be chosen (ChatView.send): the strip goes as the message goes, and a send
     * that does not go puts it back with the words, unless another Reply was chosen meanwhile. [answering] is the
     * original's `at` when the send started; [currentDraft] is read after the send, when Chat.submit has emptied the box
     * and not yet put the words back, so an empty box means they are coming back.
     */
    suspend fun sendAnswering(
        text: String, answering: String?, currentDraft: () -> String, replyingNow: () -> String?, setReplying: (String?) -> Unit,
        send: suspend (String, String?) -> Boolean,
    ): Boolean {
        setReplying(null)
        val sent = send(text, answering)
        if (!sent && currentDraft().isEmpty() && replyingNow() == null) setReplying(answering)
        return sent
    }

    // MARK: reacting (kosmos#8046 slice C2 part 3; the iPhone's kosmos#7083, the board's DM reactions #3650)

    /** A reaction pill on a message (Board.ChatReaction). */
    data class Reaction(val emoji: String, val count: Int, val mine: Boolean)

    /** The Mac's pills (`{emoji, count, who, mine}`), from a read or a react answer (Board.parseReactions): one with no
     *  emoji is dropped, and a count under 1 reads as 1. */
    fun parseReactions(raw: Any?): List<Reaction> = (raw as? List<*>).orEmpty().mapNotNull { x ->
        val m = x as? Map<*, *> ?: return@mapNotNull null
        val e = m["emoji"] as? String
        if (e.isNullOrEmpty()) null else Reaction(e, maxOf(1, integer(m["count"]) ?: 1), isTrue(m["mine"]))
    }

    /** kosmos#7419 (the iPhone's sheet): Josh's three first, then the four a work room uses most (seen, done, funny,
     *  celebrate); all seven are in the board's own list (PJ_EMOJI). */
    val quickReactions = listOf("\uD83D\uDC4D", "\u2764\uFE0F", "\uD83D\uDD25", "\uD83D\uDE02", "\uD83D\uDC40", "\u2705", "\uD83C\uDF89")

    const val reactCouldNot = "We could not react to that just now."

    /** TalkBack's actions on one of the agent's messages (ChatView's replyActions): React with each quick reaction not yet
     *  the person's, then Remove your for each that is. */
    fun reactActions(pills: List<Reaction>): List<Pair<String, String>> {
        val add = quickReactions.filter { e -> pills.none { it.emoji == e && it.mine } }.map { "React with $it" to it }
        val remove = pills.filter { it.mine }.map { "Remove your ${it.emoji}" to it.emoji }
        // Never past Android's limit on one element (ChatMarkdown.maxCustomActions, a crash at 32) with the other actions
        // a message can carry beside these (More, Reply, Copy text, a table's links): ChatReactActionsTest.
        return (add + remove).take(maxReactActions)
    }

    /** The reactions' share of [ChatMarkdown.maxCustomActions]: the rest are More, Reply, Copy text and a table's links. */
    const val maxReactActions = ChatMarkdown.maxCustomActions - 4

    /** A pill as drawn ("\uD83D\uDC4D 2") and as TalkBack says it ("\uD83D\uDC4D, 2, yours"), as ReactionPills. */
    fun pillShown(p: Reaction): String = p.emoji + if (p.count > 1) " ${p.count}" else ""
    fun pillSpoken(p: Reaction): String = p.emoji + (if (p.count > 1) ", ${p.count}" else "") + if (p.mine) ", yours" else ""

    /** POST /api/agent/<name>/thread/react {at, emoji}: toggles the person's reaction on one of the agent's messages. */
    fun reactRequest(mac: String, session: String, cookie: String?, at: String, emoji: String): BoardRequest? {
        if (!Agents.isAgentSession(session) || at.isEmpty() || emoji.isEmpty()) return null
        val headers = macHeaders(cookie, json = true) ?: return null
        return BoardRequest("POST", macBase(mac) + "/api/agent/$session/thread/react", body = mapOf("at" to at, "emoji" to emoji),
            headers = headers)
    }

    sealed class ReactResult {
        data class Reacted(val at: String, val pills: List<Reaction>) : ReactResult()
        data class Refused(val why: String) : ReactResult()
    }

    /** `{ok, at, reactions}`, or the Mac's reason (`because`, or `error` from the route), else the board's sentence
     *  (Board.reactResult). No answer at all (status 0) is the board's sentence, whatever came with it. */
    fun reactResult(reply: BoardReply): ReactResult {
        val obj = reply.body
        val at = obj?.get("at") as? String
        if (reply.status in 200..299 && isTrue(obj?.get("ok")) && at != null) return ReactResult.Reacted(at, parseReactions(obj["reactions"]))
        val why = (obj?.get("because") as? String) ?: (obj?.get("error") as? String)
        if (reply.status != 0 && !why.isNullOrEmpty()) return ReactResult.Refused(sentence(why))
        return ReactResult.Refused(reactCouldNot)
    }

    /** A react answer's pills put on the one row they belong to (by its `at`, an agent's), so that row repaints at once. */
    fun withReactions(rows: List<Row>, at: String, pills: List<Reaction>): List<Row> =
        rows.map { if (it.atRaw == at && it.who == Who.AGENT) it.copy(reactions = pills) else it }
}
