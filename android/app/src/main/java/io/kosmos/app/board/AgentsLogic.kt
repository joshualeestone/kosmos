package io.kosmos.app.board

import io.kosmos.app.shell.ShellLoad
import java.net.URI
import java.text.Collator
import java.util.Locale

/**
 * kosmos#8046 slice 2: the native Agents list's rules, ported from ios/Kosmos/BoardLogic.swift (the `Board.Agent`
 * struct, parseAgents, statusWord, Pill, needsPerson, tone, presence, noticeCount, keepingOrder, sessionEnded) and the
 * read loop of ios/Kosmos/BoardClient.swift (refresh). Names follow the Swift so the two can be read side by side. Pure:
 * bodies arrive already parsed (BoardHttp), so a plain JVM test drives every rule.
 *
 * Swift rules deliberately NOT ported here, each a later slice or out of this one's scope:
 *  - stars (starredFirst, isStarred, the row's swipe): the list is in the order the default sort gives, unstarred;
 *  - the sort menu (AgentSort's other seven orders, agentSortLabel, resetOldAgentSort): only the default, Last talked
 *    to (AgentSort.talked), is ported, for the first read and for newcomers, as the iPhone opens on it;
 *  - the memory ring (contextPercent, memBand, memoryWords), Today's fields (needsReason, stateProjectName,
 *    waitingSince), New Agent's (boardSeesIt, commitments, model), openAckDue and lastActiveAt/createdAt;
 *  - Today's use of toneWord (the chat header's is ported, as chatHeader, kosmos#8046 slice D);
 *  - BoardClient's macRefused (a session ended twice in 30 s): Android hands an ended session back to the board page,
 *    whose gate signs in again, so the phone has no reconnect of its own to count;
 *  - the "last heard" clock in the not-updating line (Board.heardWhen): Android has no Mac list here to read it from.
 */
object Agents {

    // MARK: the agents (Board.Agent)

    /** The Mac's card tone (engine/cardlabel.js toneOf); Board.Tone. */
    enum class Tone { NEEDS_YOU, ASKED, WORKING, QUIET }

    data class Agent(
        val session: String,
        val name: String,
        val role: String?,
        val state: String,
        /** Not shown in the Agents list; kept for the Today screen ("who is working on what"), as the iPhone keeps it. */
        val task: String? = null,
        val needsYou: Boolean = false,
        val awaitingApproval: Boolean = false,
        val reportedByAgent: Boolean = false,
        /** kosmos#11183: on Claude Code's own question form, a Question as [reportedByAgent], as the iPhone reads it. */
        val askingQuestion: Boolean = false,
        val running: Boolean = true,
        val crashLooping: Boolean = false,
        val reconnecting: Boolean = false,
        val needsTrust: Boolean = false,
        val jobRunningUnseen: Boolean = false,
        val restartTimedOut: Boolean = false,
        /** kosmos#7341: a restart that failed (disruption.failed), which the board draws as stopped. */
        val restartFailed: Boolean = false,
        val hasAvatar: Boolean = false,
        val avatarVer: String = "",
        /** #7004: the card's word and tone as the Mac sends them ready-made (cardWord, cardTone). null from a Mac that
         *  predates them, and then the phone's own table (stateCopy) decides. */
        val macWord: String? = null,
        val macTone: Tone? = null,
        /** kosmos#7354: the agent's replies the person has not read (dmUnread), and whether it is the guide, which the
         *  Mac's waiting total leaves out. */
        val dmUnread: Int = 0,
        val isGuide: Boolean = false,
        /** kosmos#7421: when the person last talked to it, for the default order (Last talked to); epoch ms. */
        val lastTalkedAt: Long? = null,
        /** The role the person picked on the agent's profile (profile.role). Parsed as the iPhone does, but the row's
         *  role line is `role`, as AgentsView's AgentRow draws it (agentOrder's By role is where profileRole wins). */
        val profileRole: String? = null,
        /** Whether its messages are stuck (deliveryStall, #7212). */
        val deliveryStall: Boolean = false,
        /** kosmos#7080: the project its work is attributed to (the card's stateProject), null when unattributed. Read
         *  by a room's working line (kosmos#10064), as the iPhone's. */
        val stateProject: String? = null,
        /** kosmos#11485: its notifications are muted (the row's notify is "muted"; anything else, or none, is not).
         *  Shown through [isMuted], which holds the pressed level while its save is in the air and for [muteHoldMs] after. */
        val muted: Boolean = false,
    )

    private fun text(v: Any?): String? = (v as? String)?.takeIf { it.isNotEmpty() }

    private fun flag(row: Map<*, *>, key: String, field: String): Boolean = (row[key] as? Map<*, *>)?.get(field) == true

    /** NSNumber.stringValue for a JSON number: a whole number without a decimal point. */
    private fun numberWord(n: Number): String {
        val d = n.toDouble()
        return if (d == Math.floor(d) && !d.isInfinite() && Math.abs(d) < 1e15) d.toLong().toString() else n.toString()
    }

    /** Swift's `.whitespaces`: tabs and space separators, not line breaks. */
    private fun isSwiftWhitespace(c: Char) = c == '\t' || Character.getType(c) == Character.SPACE_SEPARATOR.toInt()

    /**
     * `/api/status`'s `agents`: one row per agent, keyed by `sessionName`. null when the body is not an object with an
     * `agents` array (a board still starting, the gate's page). A row with no session is dropped; a missing name is
     * the session; a missing state is "unknown"; `running` is true unless it is false.
     */
    fun parseAgents(body: Map<String, Any?>?): List<Agent>? {
        val rows = body?.get("agents") as? List<*> ?: return null
        return rows.mapNotNull { r ->
            val row = r as? Map<*, *> ?: return@mapNotNull null
            val session = text(row["sessionName"]) ?: return@mapNotNull null
            val state = row["state"] as? String ?: "unknown"
            val phase = (row["reconnect"] as? Map<*, *>)?.get("phase") as? String
            val ver = row["avatarVer"].let { v -> if (v is Number) numberWord(v) else v as? String ?: "" }
            Agent(
                session = session,
                name = text(row["name"]) ?: session,
                role = text(row["role"]),
                state = state,
                task = text(row["task"]),
                needsYou = needsPerson(row),
                awaitingApproval = row["awaitingApproval"] == true,
                reportedByAgent = row["stateReportedBy"] == "agent",
                askingQuestion = row["askingQuestion"] == true,
                running = row["running"] != false,
                crashLooping = flag(row, "crashLoop", "looping"),
                reconnecting = state == "connection_lost" && (phase == "waiting" || phase == "retried"),
                needsTrust = row["needsTrust"] == true,
                jobRunningUnseen = row["jobRunningUnseen"] == true,
                restartTimedOut = flag(row, "disruption", "timedOut"),
                restartFailed = flag(row, "disruption", "failed"),
                hasAvatar = row["hasAvatar"] == true,
                avatarVer = ver,
                macWord = text(row["cardWord"]),
                macTone = tone(named = row["cardTone"] as? String),
                dmUnread = maxOf(0, (row["dmUnread"] as? Number)?.toInt() ?: 0),
                isGuide = row["isGuide"] == true,
                lastTalkedAt = isoDate(row["lastTalkedAt"] as? String),
                profileRole = ((row["profile"] as? Map<*, *>)?.get("role") as? String)
                    ?.takeUnless { s -> s.all { isSwiftWhitespace(it) } },
                // As BoardLogic.swift's parseAgents (its deliveryStall line).
                deliveryStall = row["deliveryStall"] is Map<*, *> || row["deliveryStall"] == true,
                stateProject = text(row["stateProject"]),
                muted = row["notify"] == "muted",
            )
        }.distinctBy { it.session }   // one row per session, the first (review 7: the list is keyed by session)
    }

    private val isoPattern = Regex("""^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$""")

    /**
     * Board.isoDate: an internet date-time (RFC 3339), with or without fractional seconds; epoch ms, or null. Parsed by
     * hand rather than with java.time, which this app's minSdk (24) does not have without desugaring.
     */
    fun isoDate(s: String?): Long? {
        val m = isoPattern.matchEntire(s ?: return null) ?: return null
        val g = m.groupValues
        val month = g[2].toInt(); val day = g[3].toInt(); val hour = g[4].toInt(); val minute = g[5].toInt(); val second = g[6].toInt()
        if (month !in 1..12 || day !in 1..31 || hour > 23 || minute > 59 || second > 60) return null
        val cal = java.util.GregorianCalendar(java.util.TimeZone.getTimeZone("UTC")).apply {
            isLenient = false
            clear()
            set(g[1].toInt(), month - 1, day, hour, minute, minOf(second, 59))
        }
        val base = try { cal.timeInMillis } catch (_: IllegalArgumentException) { return null }
        val millis = g[7].takeIf { it.isNotEmpty() }?.drop(1)?.padEnd(3, '0')?.take(3)?.toInt() ?: 0
        val zone = g[8]
        val offset = if (zone == "Z" || zone == "z") 0L else {
            val sign = if (zone[0] == '-') -1 else 1
            sign * (zone.substring(1, 3).toLong() * 3_600_000L + zone.substring(4, 6).toLong() * 60_000L)
        }
        return base + millis - offset
    }

    /**
     * The board's own "needs the person" (engine/status.js needsPerson, which web/index.html agentNeedsAttention
     * matches): needs_you, needs_trust, a connection Kosmos gave up reconnecting, a crash loop, an error it is stuck on,
     * a helper that gave up, and (kosmos#7354 review) a stalled delivery.
     */
    fun needsPerson(row: Map<*, *>): Boolean {
        val state = row["state"] as? String
        return state == "needs_you" || state == "needs_trust" ||
            (state == "connection_lost" && (row["reconnect"] as? Map<*, *>)?.get("phase") == "gave_up") ||
            flag(row, "crashLoop", "looping") || flag(row, "stuckError", "stuck") || flag(row, "ownBound", "raised") ||
            jsTruthy(row["deliveryStall"])
    }

    /** A value as JavaScript's Boolean() reads it: absent, null, false, 0 and "" are false; anything else is true. */
    fun jsTruthy(v: Any?): Boolean = when (v) {
        null -> false
        is Boolean -> v
        is Number -> v.toDouble() != 0.0
        is String -> v.isNotEmpty()
        else -> true
    }

    /** The Mac's cardTone. A name the phone does not know is null, and the phone's own rule decides, so a tone the Mac
     *  adds later never shows as something it is not. */
    fun tone(named: String?): Tone? = when (named) {
        "needs_you" -> Tone.NEEDS_YOU
        "asked" -> Tone.ASKED
        "working" -> Tone.WORKING
        "quiet" -> Tone.QUIET
        else -> null
    }

    // MARK: the words

    /**
     * The card's words, from engine/cardlabel.js labelOf and its STATE_COPY, for a Mac that predates #7004 (a newer Mac
     * sends its word ready-made, cardWord, which wins). Not copied, as on the iPhone: restartingLabel's causes.
     */
    val stateCopy: Map<String, String> = mapOf(
        "working" to "Working", "needs_you" to "Issue", "rate_limited" to "Rate Limit",
        "auth_failed" to "Sign-in Issue", "connection_lost" to "Connection lost", "blocked" to "Waiting",
        "idle" to "Idle", "restarting" to "Restarting agent", "stopped" to "Not running", "unknown" to "Can't tell",
        "needs_trust" to "Waiting on a trust prompt", "question" to "Question", "approval" to "Needs permission",
    )

    /** Running as the row says it: a restarting agent is not called not running (statusWord, pill, presence). */
    fun runningForChat(agent: Agent?): Boolean = agent != null && (agent.running || agent.state == "restarting")

    fun statusWord(agent: Agent): String {
        agent.macWord?.let { return it }
        if (!agent.running && agent.state != "restarting") {
            if (agent.needsTrust) return "Waiting on a trust prompt"
            return if (agent.jobRunningUnseen) "Can't tell" else "Not running"
        }
        if (agent.crashLooping) return "Keeps stopping"
        if (agent.state == "needs_you" && (agent.reportedByAgent || agent.askingQuestion)) return "Question"   // kosmos#11183
        if (agent.state == "needs_you" && agent.awaitingApproval) return "Needs permission"
        if (agent.reconnecting) return "Reconnecting…"
        if (agent.state == "restarting") return if (agent.restartTimedOut) "Restarting agent, not back yet" else "Restarting agent"
        return stateCopy[agent.state] ?: "Can't tell"
    }

    /** The board's words that mean "needs you" (engine/cardlabel.js NEEDS_YOU_WORDS). */
    val needsYouWords: Set<String> = setOf(
        "Needs permission", "Issue", "Rate Limit", "Sign-in Issue", "Connection lost", "Waiting", "Not running", "Can't tell",
    )

    /**
     * Question is asked; the needs-you words, or any agent the board itself counts as needing the person, are needs you;
     * Working is working; anything else, including a word the phone does not know, is quiet.
     */
    fun tone(agent: Agent): Tone {
        // kosmos#7342 review 1: a blocked agent that does not need the person is quiet on the phone (no pill, not first
        // in the order), whatever tone the Mac sends, so the order agrees with the row.
        if (agent.state == "blocked" && !agent.needsYou && !agent.crashLooping) return Tone.QUIET
        agent.macTone?.let { return it }
        // A state the phone does not know yet is quiet, never red at the top, unless the board counts it as needing the
        // person. A real "unknown" state is in the table.
        if (agent.running && !agent.crashLooping && !agent.needsYou && stateCopy[agent.state] == null) return Tone.QUIET
        val word = statusWord(agent)
        if (word == "Question") return Tone.ASKED
        if (word in needsYouWords || agent.needsYou) return Tone.NEEDS_YOU
        if (word == "Working") return Tone.WORKING
        return Tone.QUIET
    }

    /**
     * Where the word is coloured by the tone instead of a pill (the chat header): the same word, except that a needs-you
     * tone never says Idle or Working (Board.toneWord), so the word and its colour never disagree.
     */
    fun toneWord(agent: Agent): String {
        val word = statusWord(agent)
        return if (tone(agent) == Tone.NEEDS_YOU && (word == "Idle" || word == "Working")) "Issue" else word
    }

    /** kosmos#8046 slice D: the chat header's second line and whether the "is working" line shows (ChatView's title). */
    data class ChatHeader(val word: String, val tone: Tone, val strong: Boolean, val working: Boolean)

    /**
     * ChatView's title and `working`: the tone's word in the tone's colour, strong when it asks for the person. When the
     * chat has stopped answering ([lost]) the plain status word, quiet and grey, since it is no longer current, and no
     * working line. An agent gone from the list (null) has no second line.
     */
    fun chatHeader(agent: Agent?, lost: Boolean): ChatHeader? {
        agent ?: return null
        if (lost) return ChatHeader(statusWord(agent), Tone.QUIET, strong = false, working = false)
        val t = tone(agent)
        return ChatHeader(toneWord(agent), t, strong = t == Tone.ASKED || t == Tone.NEEDS_YOU, working = t == Tone.WORKING)
    }

    // MARK: the pill (kosmos#7342)

    /**
     * The Agents list's status is a small pill, only when there is something to see. Idle shows none. Green working,
     * blue a question or a choice waiting for the person, amber held by something outside the agent, red only a real
     * problem, grey when Kosmos cannot tell.
     */
    enum class Pill { WORKING, ASKS, HELD, PROBLEM, CANT_TELL }

    /**
     * Mona Lisa's ruling (kosmos#7342, 10-27): a red pill never says Idle or Working, which contradicts its colour; it
     * says Issue, the Mac's own red word for needs you. Any other word the Mac sent stays as sent. Rejected: "Needs you",
     * which is blue's meaning on this screen.
     */
    fun pillWord(a: Agent): String {
        val word = statusWord(a)
        return if (pill(a) == Pill.PROBLEM && (word == "Idle" || word == "Working")) "Issue" else word
    }

    /**
     * An agent the board counts as needing the person is red whatever its state, unless it is asking; and when the Mac's
     * own tone says needs you, a pill that would be Working or missing is red too. Grey stays grey. So a Working pill or
     * no pill never hides what the board counts as needing the person.
     */
    fun pill(a: Agent): Pill? {
        val p = statePill(a)
        if (p == Pill.ASKS) return p
        if (a.needsYou) return Pill.PROBLEM
        // kosmos#7342 review 1: a current Mac sends a blocked agent's tone as needs-you, but its needsPerson does not count
        // it; Josh ruled Waiting off the row, so that tone alone never draws a pill for it.
        if (a.macTone == Tone.NEEDS_YOU && (p == null || p == Pill.WORKING) && a.state != "blocked") return Pill.PROBLEM
        return p
    }

    private fun statePill(a: Agent): Pill? {
        if (!a.running && a.state != "restarting") {
            if (a.needsTrust) return Pill.ASKS
            return if (a.jobRunningUnseen) Pill.CANT_TELL else Pill.PROBLEM
        }
        if (a.crashLooping || a.restartFailed) return Pill.PROBLEM
        return when (a.state) {
            // kosmos#7342 (Josh 10-28 09:34): "Waiting" tells him nothing, so a blocked agent shows no pill, as idle does.
            "idle", "blocked" -> null
            "working" -> Pill.WORKING
            "needs_you" -> if (a.reportedByAgent || a.askingQuestion || a.awaitingApproval) Pill.ASKS else Pill.PROBLEM
            "question", "approval", "needs_trust" -> Pill.ASKS
            "rate_limited", "connection_lost", "restarting" -> Pill.HELD
            "auth_failed", "stopped" -> Pill.PROBLEM
            else -> Pill.CANT_TELL
        }
    }

    /** kosmos#7342 review 2: a blocked agent with no pill; neither the grey not-updating pill nor the spoken label says
     *  "Waiting" for it (AgentRow.quietBlocked). */
    fun quietBlocked(a: Agent): Boolean = a.state == "blocked" && pill(a) == null

    // MARK: presence (kosmos#7341)

    /** The avatar's dot says one thing, whether the agent is there: green while it runs, grey when stopped, hollow when
     *  Kosmos cannot tell. */
    enum class Presence { ON, OFF, UNSURE }

    val presenceOf: Map<String, Presence> = mapOf(
        "working" to Presence.ON, "needs_you" to Presence.ON, "question" to Presence.ON, "rate_limited" to Presence.ON,
        "auth_failed" to Presence.ON, "connection_lost" to Presence.ON, "blocked" to Presence.ON, "idle" to Presence.ON,
        "restarting" to Presence.ON, "stopped" to Presence.OFF, "unknown" to Presence.UNSURE, "needs_trust" to Presence.UNSURE,
    )

    fun presence(a: Agent): Presence {
        if (a.needsTrust || a.state == "needs_trust") return Presence.UNSURE
        if (!a.running && a.state != "restarting") return Presence.OFF
        if (a.state == "needs_you" && a.restartFailed) return Presence.OFF   // the board's CARD_ST_FAILED_RESTART
        return presenceOf[a.state] ?: Presence.UNSURE
    }

    /** The dot is colour only, so a screen reader hears what it says when the status word does not already. */
    fun presenceWords(p: Presence, word: String): String? = when (p) {
        Presence.ON -> null
        Presence.OFF -> if (word == "Not running") null else "not running"
        Presence.UNSURE -> if (word == "Can't tell") null else "Kosmos can't tell if it is running"
    }

    // MARK: the notice bubble (kosmos#7354, #7342)

    /** One when it needs the person, plus its unread replies; nothing for the guide, which the Mac leaves out of both. */
    fun noticeCount(a: Agent): Int = if (a.isGuide) 0 else (if (a.needsYou) 1 else 0) + maxOf(0, a.dmUnread)

    fun noticeWords(n: Int): String? = if (n > 0) (if (n == 1) "1 notification" else "$n notifications") else null

    /** The number in full to 99, then "99+" ("9+" hid exactly what Josh was looking for); nothing at 0. */
    fun noticeBubbleText(n: Int): String? = if (n <= 0) null else if (n <= 99) n.toString() else "99+"

    /**
     * What a screen reader says for a row (AgentRow's accessibilityLabel), less the parts not ported (starred, memory).
     * A list shown as not current says so too, not only by colour.
     */
    fun rowLabel(a: Agent, stale: Boolean, muted: Boolean = false): String {
        val word = if (stale) statusWord(a) else pillWord(a)
        val parts = listOf(
            a.name, a.role, if (quietBlocked(a)) null else word,
            if (stale) null else presenceWords(presence(a), word),
            if (stale) null else noticeWords(noticeCount(a)),
            // kosmos#11485: the bell-slash after the name, said in words (the picture is hidden from TalkBack).
            if (muted) "notifications muted" else null,
        ) + (if (stale) listOf("not updating") else emptyList())
        return parts.filterNotNull().joinToString(", ")
    }

    // MARK: the order

    /** Board.AgentSort, the default only (Last talked to); the other seven orders and the sort menu are not ported. */
    enum class AgentSort { TALKED }

    private val collator: Collator = Collator.getInstance(Locale.ROOT).apply { strength = Collator.PRIMARY }

    /**
     * Board.agentOrder for the default sort: the most recently talked to first, a missing time after every present one,
     * then the name (case and accents ignored), then the computer's own order. Stars are not ported (null stars).
     */
    fun agentOrder(list: List<Agent>, sort: AgentSort = AgentSort.TALKED): List<Agent> {
        fun cmpTime(a: Long?, b: Long?): Int = when {
            a == null && b == null -> 0
            a == null -> 1
            b == null -> -1
            a == b -> 0
            else -> if (a > b) -1 else 1   // newest first
        }
        fun key(a: Agent, b: Agent): Int = when (sort) {
            AgentSort.TALKED -> cmpTime(a.lastTalkedAt, b.lastTalkedAt)
        }
        return list.withIndex().sortedWith { l, r ->
            val k = key(l.value, r.value)
            if (k != 0) return@sortedWith k
            val n = collator.compare(l.value.name, r.value.name)
            if (n != 0) n else l.index - r.index
        }.map { it.value }
    }

    /** Board.sorted: needs you and asked first, then working, then quiet; by name within each (then by key, so equal
     *  names keep one order). Stars are not ported. */
    fun sorted(agents: List<Agent>): List<Agent> {
        fun rank(a: Agent) = when (tone(a)) { Tone.NEEDS_YOU, Tone.ASKED -> 0; Tone.WORKING -> 1; Tone.QUIET -> 2 }
        return agents.sortedWith(compareBy<Agent>({ rank(it) }, { it.name.lowercase(Locale.ROOT) }, { it.session }))
    }

    /**
     * A live update changes rows in place and never moves them under the person's thumb: the shown order is kept, a row
     * that is gone is dropped, and a new agent joins at the end, the newcomers in the chosen order among themselves
     * (kosmos#7421 review 2; sort null: the older status order). (The starred newcomer's jump to the top, kosmos#7684,
     * is not ported with the stars.) A session listed twice keeps its first row, as Swift's uniquingKeysWith.
     */
    fun keepingOrder(shown: List<Agent>, fresh: List<Agent>, sort: AgentSort? = null): List<Agent> {
        val byKey = LinkedHashMap<String, Agent>()
        for (a in fresh) if (!byKey.containsKey(a.session)) byKey[a.session] = a
        val kept = shown.mapNotNull { byKey[it.session] }
        val known = shown.map { it.session }.toSet()
        val newcomers = fresh.filter { it.session !in known }
        return kept + (sort?.let { agentOrder(newcomers, it) } ?: sorted(newcomers))
    }

    // MARK: the Mac's answer

    /** kosmos#7075: every request the app sends to a Mac says it is the board's own; the tunnel adds the Mac's board
     *  token only to one that does (proxy.rs board_token_allowed). See Board.forMac in BoardLogic.swift. */
    const val fetchSiteHeader = "Sec-Fetch-Site"

    /**
     * GET <mac>/api/status with the Mac's gate session. Accept JSON, or the gate answers an ended session with its
     * sign-in page at 200 instead of a 401 (kosmos-relay gate.rs is_a_script_fetch). null with no session to send.
     */
    fun statusRequest(mac: String, cookie: String?): BoardRequest? = Board.macRequest(mac, "GET", "api/status", cookie)

    /** The agent's picture on its Mac (server.js /api/agent/<name>/avatar), only for a plain agent session name. */
    fun avatarRequest(mac: String, session: String, cookie: String?): BoardRequest? =
        if (!isAgentSession(session)) null else Board.macRequest(mac, "GET", "api/agent/$session/avatar", cookie, accept = "image/*")

    /**
     * The Mac's session ended: a 401, or the gate's sign-in page (HTML) where the board's JSON should be. A 2xx JSON body
     * that is not the list (a board still starting) is not an ended session, only a missed refresh.
     */
    fun sessionEnded(status: Int, contentType: String?): Boolean {
        if (status == 401) return true
        return status in 200..299 && (contentType?.lowercase()?.contains("text/html") ?: false)
    }

    /** The gate's session value from a Cookie header line (CookieManager.getCookie), or null. */
    fun macCookie(cookieHeader: String?): String? {
        cookieHeader ?: return null
        for (part in cookieHeader.split(';')) {
            val p = part.trim()
            if (!p.startsWith(Board.macCookieName + "=")) continue
            val v = p.removePrefix(Board.macCookieName + "=")
            if (Board.isCookieToken(v)) return v
        }
        return null
    }

    // MARK: where the list reads from, and where a tap goes

    /** The Mac a board page is on, as its origin ("https://<mac>/"), or null for any other page (the sign-in page). */
    fun macOrigin(pageUrl: String?, coordinatorHost: String): String? {
        pageUrl ?: return null
        val u = try { URI(pageUrl) } catch (_: Exception) { return null }
        if (u.scheme?.lowercase() != "https" || u.userInfo != null) return null
        if (u.port != -1 && u.port != 443) return null
        val host = u.host?.lowercase() ?: return null
        return Board.macURL(host, coordinatorHost)
    }

    /** web/sw.js TAP_SESSION and PushBridge.isAgentSession: the same rule (AgentSessionRuleTest). */
    fun isAgentSession(s: String): Boolean =
        s.length in 1..64 && (s[0] in 'a'..'z' || s[0] in '0'..'9') &&
            s.all { it in 'a'..'z' || it in '0'..'9' || it == '-' || it == '_' }

    /**
     * The tapped agent's chat on the board (BoardClient.chatURL: PushBridge.boardURL), the board's own deep link
     * `?tab=detail&agent=`, read at boot by web/index.html. A session that is not a plain agent name opens the board home,
     * never a dead tap. null when [mac] is not one of the person's Macs.
     */
    fun chatUrl(mac: String, session: String, coordinatorHost: String): String? {
        val origin = macOrigin(mac, coordinatorHost) ?: return null
        return if (isAgentSession(session)) origin + "?tab=detail&agent=" + session else origin
    }

    // MARK: the read loop (BoardClient.refresh)

    const val pollEveryMs = 5_000L        // the board page polls /api/status every 5 s too
    const val unauthorizedGraceMs = 15_000L
    const val failuresBeforeNotAnswering = 3

    /** What the tab shows (AgentsView.shownList and BoardStates). */
    enum class Screen {
        /** First connect with nothing to show yet: "Connecting…". */
        REACHING,
        /** The board answered, with no agents. */
        NO_AGENTS,
        /** No list to show, and the Mac is not answering: the failure page with Try again. */
        UNREACHABLE,
        /** The list, current or marked not updating (Feed.stale). */
        LIST,
    }

    /**
     * One computer's list as the tab holds it, across reads. A run starts each time the tab comes on screen (or the app
     * comes back); the list stays up across runs but is not current until the run's first read.
     */
    data class Feed(
        val agents: List<Agent> = emptyList(),
        /** True once the shown list was read in this run; until then it is from an earlier read and drawn as not current. */
        val fresh: Boolean = false,
        val listedThisRun: Boolean = false,
        /** When the list was last read (epoch ms), for "Last checked". */
        val updatedAt: Long? = null,
        val failedRefreshes: Int = 0,
        /** Three reads in a row with no list: the Mac is not answering (the iPhone's .unreachable phase). */
        val unreachable: Boolean = false,
        val unauthorizedSince: Long? = null,
        /** The next read sets the order afresh (the tab appearing); later reads keep it. */
        val resortNext: Boolean = true,
    ) {
        /** BoardClient.agentsListStale: not updating while not answering, or before the run's first read. */
        val stale: Boolean get() = unreachable || !fresh

        val screen: Screen
            get() = when {
                agents.isNotEmpty() -> Screen.LIST
                unreachable -> Screen.UNREACHABLE
                !fresh -> Screen.REACHING
                else -> Screen.NO_AGENTS
            }

        /**
         * A new run (BoardClient.start): the list stays, marked not current, and is re-sorted by the first read. A list
         * read within the last [pollEveryMs] is still current, so a run started again that soon carries on the one
         * before (kosmos#8046 review 2).
         */
        fun start(now: Long): Feed {
            if (fresh && !unreachable && updatedAt != null && now - updatedAt in 0 until pollEveryMs) return this
            return copy(fresh = false, listedThisRun = false, unauthorizedSince = null, resortNext = true,
                failedRefreshes = 0, unreachable = false)
        }
    }

    /** What one read did: the feed after it, whether the Mac's session ended (hand back to the board page), and whether
     *  it read a list. */
    data class Read(val feed: Feed, val ended: Boolean, val listed: Boolean = false)

    /**
     * BoardClient.refresh: a list read is shown (in a fresh order on a run's first read, else rows held still) and marks
     * the list current. 401s for 15 s once a list was read in this run, or at once if none was, or the gate's sign-in page
     * in place of the board's answer, mean the Mac's session ended. Three reads in a row with no list (no answer, a 5xx, a
     * redirect, an answer that is not the list) say the Mac is not answering rather than leave an old list up as current;
     * the loop keeps reading, so the next good read clears it.
     */
    fun read(feed: Feed, status: Int, body: Map<String, Any?>?, contentType: String?, now: Long): Read {
        val rows = if (status in 200..299 && !sessionEnded(status, contentType)) parseAgents(body) else null
        if (rows != null) {
            val agents = if (feed.resortNext) agentOrder(rows) else keepingOrder(feed.agents, rows, AgentSort.TALKED)
            return Read(feed.copy(agents = agents, fresh = true, listedThisRun = true, updatedAt = now, failedRefreshes = 0,
                unreachable = false, unauthorizedSince = null, resortNext = false), ended = false, listed = true)
        }
        if (sessionEnded(status, contentType)) {
            if (status == 401) {
                val since = feed.unauthorizedSince ?: now
                if (feed.listedThisRun && now - since < unauthorizedGraceMs) return Read(feed.copy(unauthorizedSince = since), ended = false)
            }
            return Read(feed.copy(unauthorizedSince = null), ended = true)
        }
        val failed = feed.failedRefreshes + 1
        return Read(feed.copy(failedRefreshes = failed, unreachable = feed.unreachable || failed >= failuresBeforeNotAnswering), ended = false)
    }

    /** The line over a list not updating: "Isn't answering" only when that is what happened; otherwise it is checking.
     *  (The iPhone's "last heard" clock is not ported; see the file header.) */
    fun notUpdatingWords(unreachable: Boolean, macName: String? = null): String =
        if (unreachable) "Not updating. " + ShellLoad.macUnreachableTitle(macName) + "." else "Checking for updates."

    // MARK: pictures (BoardClient.fetchPictures, in memory only: kosmos#7677's kept pictures on disk are not ported)

    /**
     * One agent's picture as held: [bytes] shown, [bytesVer] the version those bytes are, [ver] the version settled
     * (taken, a 404, or given up on), and the failures so far for [failingVer].
     */
    class Picture(
        val bytes: ByteArray?,
        val ver: String?,
        val failingVer: String? = null,
        val failures: Int = 0,
        val bytesVer: String? = if (bytes != null) ver else null,
    )

    /** Whether to ask for an agent's picture: it has one, and nothing is settled for its version yet. */
    fun pictureNeedsFetch(agent: Agent, held: Picture?): Boolean =
        agent.hasAvatar && isAgentSession(agent.session) && held?.ver != agent.avatarVer

    /**
     * An answer for a picture: an image is taken; a 404 is "no picture" until the version changes; no answer (status 0)
     * changes nothing and is asked again on the next read, uncounted, as BoardClient.fetchPictures' `continue`; anything
     * else (the gate's page, a 5xx) is tried again on the next read, three times per version, then left until the
     * version changes. A picture over the size cap ([oversize]) is left at once until the version changes: asking again
     * would fetch the same bytes. A picture already held (an earlier version) stays shown meanwhile.
     */
    fun pictureAfter(held: Picture?, ver: String, status: Int, contentType: String?, bytes: ByteArray?,
                     oversize: Boolean = false): Picture {
        if (oversize) return Picture(held?.bytes, ver, bytesVer = held?.bytesVer)
        if (status in 200..299 && (contentType ?: "").lowercase().startsWith("image/") && bytes != null && bytes.isNotEmpty()) {
            return Picture(bytes, ver)
        }
        if (status == 404) return Picture(null, ver)
        if (status == 0) return held ?: Picture(null, null)
        val failures = (if (held != null && held.failingVer == ver) held.failures else 0) + 1
        if (failures >= 3) return Picture(held?.bytes, ver, bytesVer = held?.bytesVer)
        return Picture(held?.bytes, held?.ver, ver, failures, bytesVer = held?.bytesVer)
    }

    /** A picture the agent no longer has is not shown, whatever was fetched before. */
    fun pictureShown(agent: Agent, held: Picture?): ByteArray? = if (agent.hasAvatar) held?.bytes else null

    /** Pictures of agents still listed with one; the rest are dropped (BoardClient.dropPicturesNotListed). */
    fun prunePictures(pictures: Map<String, Picture>, agents: List<Agent>): Map<String, Picture> {
        val listed = agents.associateBy { it.session }
        return pictures.filterKeys { listed[it]?.hasAvatar == true }
    }

    /** The longest side a picture is decoded at, whatever its shape. */
    const val pictureMaxSidePx = 2048

    /**
     * The BitmapFactory inSampleSize for a picture of [width] x [height] drawn at [targetPx]: the largest power of two
     * that keeps both sides at least [targetPx], so a 5 MB photo is never decoded at full size for a 40 dp circle, and
     * then larger while the long side is still over [pictureMaxSidePx], so an extreme shape is not decoded at full length.
     */
    fun sampleSize(width: Int, height: Int, targetPx: Int): Int {
        if (width <= 0 || height <= 0 || targetPx <= 0) return 1
        var size = 1
        while (width / (size * 2) >= targetPx && height / (size * 2) >= targetPx) size *= 2
        val long = maxOf(width, height)
        while (long / size > pictureMaxSidePx) size *= 2
        return size
    }

    // MARK: the tab's state (MainActivity's wiring and AgentsPoller), kept here so its decisions are tested

    /**
     * Everything the Agents tab decides with. [seenMac]: the Mac the board page last settled on. [listMac]: the Mac whose
     * /api/status answered with a list, the only one the native list is drawn for, so a gate sign-in page on [seenMac] is
     * never covered (kosmos#8046 review 1). [boardOver]: a board page (an agent's web chat, or the hand-back) is open over the
     * tabs. [handBack]: that page is the hand-back (the Mac's session ended), not a chat the person opened, so the loop
     * keeps reading under it and takes it down when the Mac answers with a list again (review 4). [chat]: the native chat
     * open over the list (kosmos#8046), drawn while [chatShown] says so.
     */
    data class TabState(
        val seenMac: String? = null,
        val listMac: String? = null,
        val feed: Feed = Feed(),
        val pictures: Map<String, Picture> = emptyMap(),
        val boardOver: Boolean = false,
        val handBack: Boolean = false,
        val load: BoardLoad = BoardLoad(),
        val chat: OpenChat? = null,
        /** kosmos#11485: the level each agent's bell shows while a save of it is in the air or just answered, so a read
         *  already in the air does not flip it back; dropped after [muteHoldMs] ([pruneMuteHolds]). */
        val muteHeld: Map<String, MuteHold> = emptyMap(),
        /** The agents with a mute save in the air, each with its save's number: one at a time per agent, and an answer
         *  counts only for the save that sent it ([muteAnswered]). */
        val muting: Map<String, Long> = emptyMap(),
        /** The last save's number. */
        val muteSeq: Long = 0,
        /** The last save that did not do what the person asked, for that agent. */
        val muteNote: MuteNote? = null,
    )

    /** kosmos#8046: the native chat open over the list ([TabState.chat]), for this Mac's agent. */
    data class OpenChat(val mac: String, val session: String)

    /** The board WebView's own load: the loader while a page loads, the error pane when one failed. */
    data class BoardLoad(val loading: Boolean = true, val failure: ShellLoad.LoadFailure? = null)

    /** A board page load begins (the first page, a tapped chat, the hand-back, Retry). */
    fun loadStarted(state: TabState): TabState = state.copy(load = BoardLoad(loading = true))

    /** The board page load failed: the error pane, no loader. */
    fun loadFailed(state: TabState, failure: ShellLoad.LoadFailure): TabState =
        state.copy(load = BoardLoad(loading = false, failure = failure))

    /** The board page finished (a failure, if any, stays until the next load). */
    fun loadFinished(state: TabState): TabState = state.copy(load = state.load.copy(loading = false))

    /** What the wiring does to the board WebView after a step. */
    sealed class Effect {
        /** Load this address in the board WebView (it is open over the tabs). */
        data class LoadBoard(val url: String) : Effect()
    }

    /** A step's result: the next state, what to do to the WebView (or nothing), and whether the read loop ends. */
    data class Step(val state: TabState, val effect: Effect? = null, val stop: Boolean = false)

    /**
     * A board page finished at [pageUrl] ([failed]: its load failed, so the WebView shows an error, not that page). Only
     * a Mac's page that loaded moves [TabState.seenMac]; a failed load or any other page (the sign-in page, about:blank)
     * leaves it. Another computer: its agents and pictures are its own, and its list is not shown until it answers.
     */
    fun pageSettled(state: TabState, pageUrl: String?, failed: Boolean, coordinatorHost: String): TabState {
        val mac = if (failed) null else macOrigin(pageUrl, coordinatorHost)
        if (mac == null || mac == state.seenMac) return state
        // A chat for the Mac it settles on is kept: one put back after a recreation ([chatRestored]) arrives before the
        // board's first page settles. A chat for another Mac goes, as the rest of the state does.
        // muteSeq carries on, so a save from before the move can never share a number with one after it.
        return TabState(seenMac = mac, boardOver = state.boardOver, handBack = state.handBack, load = state.load,
            chat = state.chat?.takeIf { it.mac == mac }, muteSeq = state.muteSeq)
    }

    /** The Mac the read loop asks: the list's own, else the one the board is on. */
    fun target(state: TabState): String? = state.listMac ?: state.seenMac

    /** The native list is drawn on the Agents tab for a Mac that answered with a list, unless a board page is over it. */
    fun listShown(agentsTab: Boolean, state: TabState): Boolean = agentsTab && !state.boardOver && state.listMac != null

    /**
     * kosmos#10105: a connected Mac's agents are on screen and current, the condition PushLogic.offersAsk calls
     * agentsCurrent (the iPhone passes !stale over its list). A list marked not updating, or no list, is not.
     */
    fun agentsCurrent(feed: Feed): Boolean = feed.screen == Screen.LIST && !feed.stale

    /**
     * The loop reads while the Agents tab is up with no board page over it, or only the hand-back's, and the app is in
     * front: for the list's Mac, or, before one has answered, for the Mac the board page is on (the board page stays
     * visible meanwhile). It goes on reading under the native chat (kosmos#8046), as the iPhone's BoardClient reads under
     * every screen, so the chat's agent stays current (BoardClient.isRunning reads the list); under the web chat, a board
     * page, it does not.
     */
    fun polls(agentsTab: Boolean, state: TabState, foreground: Boolean): Boolean =
        agentsTab && (!state.boardOver || state.handBack) && foreground && target(state) != null

    /**
     * A row tapped: an agent's session opens the native chat ([chatOpened]); any other session the list carries opens
     * the board as before ([openChat]: the Mac's home), so no row is a dead tap.
     */
    fun rowTapped(state: TabState, session: String, coordinatorHost: String): Step =
        if (isAgentSession(session)) Step(chatOpened(state, session)) else openChat(state, session, coordinatorHost)

    /**
     * kosmos#8046: a tapped row's native chat, over the list, for the list's Mac only, and only for an agent's session
     * ([isAgentSession]); anything else changes nothing. The tab bar is hidden while it shows ([tabBarShown]), as
     * on the iPhone (#7847).
     */
    fun chatOpened(state: TabState, session: String): TabState {
        val mac = state.listMac ?: return state
        if (!isAgentSession(session)) return state
        return state.copy(chat = OpenChat(mac, session))
    }

    /**
     * The tab bar shows unless the native chat is drawn: an open chat has no tab bar on a phone, as on the iPhone
     * (TwoPanes.swift, #7847; an iPad's two panes keep it, and Android has no two-pane layout yet). So no tab change
     * happens under a chat; a tapped notification closes it (pushOpened).
     */
    fun tabBarShown(agentsTab: Boolean, state: TabState): Boolean =
        !(listShown(agentsTab, state) && chatShown(state) != null)

    /** The chat left (Back, Close, or handed to the board): the list again, and the loop reads again. */
    fun chatClosed(state: TabState): TabState = if (state.chat == null) state else state.copy(chat = null)

    /**
     * kosmos#8046: a chat that was open when the activity was recreated (a rotation, dark mode, the process ended in
     * the background), put back into the new poller's state. Unlike [chatOpened] it needs no list yet: [chatShown]
     * draws it once that Mac's list is up, and until then the loop reads as usual ([afterRead] treats a chat not yet
     * drawn as no chat). Nothing is put back over a board page, over a chat already open, for a session that is not an
     * agent's, or for another Mac than the one the board or the list is already on (the app restores before either is
     * known; a later [pageSettled] on another Mac drops it the same way).
     */
    fun chatRestored(state: TabState, chat: OpenChat?): TabState {
        if (chat == null || state.chat != null || state.boardOver || !isAgentSession(chat.session)) return state
        if ((state.seenMac != null && state.seenMac != chat.mac) || (state.listMac != null && state.listMac != chat.mac)) return state
        return state.copy(chat = chat)
    }

    /** [OpenChat] as AgentsHost saves it across a recreation (a Bundle holds a list of strings), and back. */
    fun savedChat(chat: OpenChat?): List<String>? = chat?.let { listOf(it.mac, it.session) }

    fun chatFromSaved(saved: List<String>?): OpenChat? =
        saved?.takeIf { it.size == 2 && it.all(String::isNotEmpty) }?.let { OpenChat(it[0], it[1]) }

    /**
     * The chat to draw, or null: one is open, it is for the Mac whose list is up (a list from another Mac never shows
     * a chat opened on the first), and no board page is over the tab (defensive: every step that puts a page over the
     * tab also closes the chat).
     */
    fun chatShown(state: TabState): OpenChat? =
        state.chat?.takeIf { it.mac == state.listMac && !state.boardOver }

    /**
     * The native chat hands over to the board (kosmos#8046 slice 3): its Mac's session ended, or the person pressed Open
     * on the board on its failure screen. The chat closes and that agent's web chat opens as a board page, as a tapped
     * row did before, so the board's own sign-in takes over; closing that page lands on the list. Unlike the list's own
     * hand-back (afterRead), the page is one the person is in, so the loop does not read under it and does not take it
     * down; it reads again once the page is closed. A Mac that cannot make an address returns no effect: the chat has
     * closed onto the list, which is all that is left to show. Accepted: when the session ended, the page is the Mac's
     * gate sign-in, and handBack stays false, so a tab press there still runs the board's tab script on a page that
     * has none (a no-op in the page); the steps cannot tell an ended session from Open on the board.
     */
    fun chatHandedBack(state: TabState, session: String, coordinatorHost: String): Step =
        // Once only: the session ending and Open on the board in the same frame load the page once.
        // Only for the chat that is open: a late hand-back from another agent's chat changes nothing.
        if (state.chat?.session != session) Step(state) else openChat(chatClosed(state), session, coordinatorHost)

    /** A new run (the tab back on screen, the app back in front, Try again); see [Feed.start]. */
    fun startRun(state: TabState, now: Long): TabState = state.copy(feed = state.feed.start(now))

    /** An agent's web chat on the board, over the tabs (Effect.LoadBoard), or nothing for an address not a Mac's. A row
     *  tap opens the native chat now (chatOpened); this is the native chat's way to the board (chatHandedBack). */
    fun openChat(state: TabState, session: String, coordinatorHost: String): Step {
        val mac = state.listMac ?: return Step(state)
        val url = chatUrl(mac, session, coordinatorHost) ?: return Step(state)
        // A page over the tab closes any chat, so chatShown's guarantee holds whatever the caller.
        return Step(loadStarted(state.copy(boardOver = true, handBack = false, chat = null)), Effect.LoadBoard(url))
    }

    /**
     * A tapped notification's page is on screen (kosmos#8046 native push). On the Agents tab, where the list would cover
     * the WebView, it opens as a board page over the tab, as an agent's web chat does (openChat): Close goes back to the
     * list, and the loop does not read under it, so the list never covers it. On any other tab this returns [state]
     * unchanged: it selects no tab and covers nothing, so the page is seen only where that tab shows the WebView (every
     * other tab does today; a tab that puts a native screen over the WebView needs its own step).
     * Called when the app opens on a tapped notification's page (AgentsPoller.pushOpened, from BoardHost in
     * MainActivity.kt; the app always launches on Agents, so that call takes the Agents arm), and by [pushTapped] for a
     * tap while the app is open, which can come on any tab.
     */
    fun pushOpened(state: TabState, agentsTab: Boolean): TabState =
        // An open native chat goes, from any tab: the tap is for its own agent's page, so neither Close nor a later
        // press of Agents lands on a conversation with another agent (the iPhone starts the tapped agent's chat
        // afresh, kosmos#7418).
        // (Another tab with a chat kept is defensive: the tab bar is hidden under a chat, so no tab change reaches it.)
        if (agentsTab) state.copy(boardOver = true, handBack = false, chat = null)
        else if (state.chat != null) state.copy(chat = null) else state

    /** A notification tapped while the app is open: its page loaded into the WebView, in view ([pushOpened]), with the
     *  loader and without any earlier failure. */
    fun pushTapped(state: TabState, url: String, agentsTab: Boolean): Step =
        Step(loadStarted(pushOpened(state, agentsTab)), Effect.LoadBoard(url))

    /**
     * Close (the row over the board page, a tab press, or Back), landing on the Agents tab or not ([agentsTab]): the tab
     * underneath again. Where the list then covers the board page, the closed page's loader and error go with it; where
     * the board page stays in view (no list yet, or another tab), they stay, so a failed page keeps its error and Retry.
     * With no board page open it changes nothing.
     */
    fun closeBoard(state: TabState, agentsTab: Boolean): TabState {
        if (!state.boardOver) return state
        val closed = state.copy(boardOver = false, handBack = false)
        return if (listShown(agentsTab, closed)) closed.copy(load = BoardLoad(loading = false)) else closed
    }

    /**
     * Android Back while a board page is open over the Agents tab closes it, back to the list, rather than walking the
     * WebView's history (whose earlier entries are the board pages the list covered). Otherwise Back is not taken here.
     */
    fun backClosesBoard(agentsTab: Boolean, state: TabState): Boolean = agentsTab && state.boardOver

    /** The list's row key for an agent, in a space the banner's key ([bannerKey]) is not in (review 7). */
    fun rowKey(session: String): String = "agent:$session"

    /** The list's key for the not-updating banner. */
    const val bannerKey = "banner:not-updating"

    /** kosmos#10105: the notification ask's key, in its own space beside the rows' and the banner's. */
    const val notifyAskKey = "ask:notifications"

    /**
     * Whether a tab press drives the board's own tab (AppTabs.pressScript) on the WebView, judged on the state before the
     * press: not when the page it closes is the hand-back, which is the gate's sign-in page with no board tabs to press.
     */
    fun tabPressReachesBoard(state: TabState): Boolean = !(state.boardOver && state.handBack)

    // MARK: muting one agent (kosmos#11485), as the iPhone's BoardClient.toggleMute and the desktop's bell

    /** The desktop's AGENT_MUTE_HOLD_MS and the iPhone's muteHoldSeconds. */
    const val muteHoldMs = 8_000L

    data class MuteHold(val muted: Boolean, val at: Long)

    /** [wanted]: the level the person asked for; the note clears itself once a read shows it (a save that failed on the
     *  phone, say a timeout, but landed on the computer). */
    data class MuteNote(val session: String, val words: String, val wanted: Boolean)

    /** Whether [session]'s bell shows muted: the held level while a save is in the air or just answered, else its row. */
    fun isMuted(state: TabState, session: String): Boolean =
        state.muteHeld[session]?.muted ?: (state.feed.agents.firstOrNull { it.session == session }?.muted == true)

    /** PUT /api/agent-notify { name, notify } (server.js, kosmos#11485); the answer is the list now muted. */
    fun muteRequest(mac: String, cookie: String?, session: String, muted: Boolean): BoardRequest? =
        if (!isAgentSession(session)) null else Board.macRequest(mac, "PUT", "api/agent-notify", cookie, mapOf("name" to session, "notify" to if (muted) "muted" else "all"))

    /** The answer's list ({ ok: true, muted: [names] }), or null for one not in that shape. */
    fun parseMuted(body: Map<String, Any?>?): Set<String>? {
        if (body?.get("ok") != true) return null
        val names = body["muted"] as? List<*> ?: return null
        if (names.any { it !is String }) return null
        return names.map { it as String }.toSet()
    }

    /** The words when a mute does not save, by the board's answer: the iPhone's BoardLogic.muteFailure, word for word,
     *  plus a 401 (signed out, or no session to send), which retrying cannot mend. */
    fun muteFailure(muted: Boolean, status: Int, body: Map<String, Any?>?): String {
        val error = body?.get("error") as? String
        if (status == 401) return "This computer has signed you out. Sign in again, then try."
        if (status == 400 && error == "too many muted agents") return "That could not be saved: 500 agents are muted already. Unmute one first."
        if (status == 500) return "Notifications cannot be changed right now: Kosmos cannot read or save its list of muted agents."
        if (status == 404 || status == 405) return "This computer's Kosmos cannot mute an agent yet. Update Kosmos on it, then try again."
        return if (muted) "That agent could not be muted. Try again in a moment." else "That agent could not be unmuted. Try again in a moment."
    }

    /** The press: shows [want] at once and marks the save in the air. null when one for this agent is already in the
     *  air, or no list is shown (nothing to save against). */
    fun muteStarted(state: TabState, session: String, want: Boolean, now: Long): TabState? {
        if (state.listMac == null || !isAgentSession(session) || session in state.muting) return null
        val id = state.muteSeq + 1
        return state.copy(muting = state.muting + (session to id), muteSeq = id,
            muteHeld = state.muteHeld + (session to MuteHold(want, now)), muteNote = state.muteNote?.takeIf { it.session != session })
    }

    /**
     * The save's answer, for [mac] as it was when pressed. A 200 whose list can be read decides the level, and the row
     * takes it; anything else is not saved, and the bell goes back. Either way the level is held for [muteHoldMs], so a
     * read already in the air cannot flip it. Only save [id] for [mac] is answered: any other state is returned unchanged.
     */
    fun muteAnswered(state: TabState, mac: String, session: String, id: Long, want: Boolean, reply: BoardReply?, now: Long): TabState {
        if (state.listMac != mac || state.muting[session] != id) return state
        val done = state.copy(muting = state.muting - session)
        val saved = if (reply?.status == 200) parseMuted(reply.body) else null
        if (saved != null) {
            val nowMuted = session in saved
            val agents = state.feed.agents.map { if (it.session == session) it.copy(muted = nowMuted) else it }
            return done.copy(
                feed = state.feed.copy(agents = agents),
                muteHeld = done.muteHeld + (session to MuteHold(nowMuted, now)),
                muteNote = if (nowMuted == want) state.muteNote?.takeIf { it.session != session } else MuteNote(session, muteFailure(want, 200, reply?.body), want),
            )
        }
        return done.copy(
            muteHeld = done.muteHeld + (session to MuteHold(!want, now)),
            // A 2xx page is the gate's sign-in page (sessionEnded): worded as the signed-out 401 it is.
            muteNote = MuteNote(session, muteFailure(want, if (reply != null && sessionEnded(reply.status, reply.contentType)) 401 else reply?.status ?: 0, reply?.body), want),
        )
    }

    /** Drops the holds [muteHoldMs] old (or from a clock that went back), never one whose save is still in the air, then a
     *  note whose agent now shows the level the person asked for. */
    fun pruneMuteHolds(state: TabState, now: Long): TabState {
        val held = state.muteHeld.filter { (session, h) -> session in state.muting || now - h.at in 0 until muteHoldMs }
        val pruned = if (held.size == state.muteHeld.size) state else state.copy(muteHeld = held)
        return clearMuteNoteIfLanded(pruned)
    }

    private fun clearMuteNoteIfLanded(state: TabState): TabState {
        val note = state.muteNote ?: return state
        if (note.session in state.muting || note.session in state.muteHeld) return state
        val row = state.feed.agents.firstOrNull { it.session == note.session } ?: return state
        return if (row.muted == note.wanted) state.copy(muteNote = null) else state
    }

    /** Tapping the note puts it away. */
    fun muteNoteDismissed(state: TabState): TabState = state.copy(muteNote = null)

    /**
     * One /api/status answer for [mac] ([reply] null: no session for it in the jar, read as a 401, so it gets the same
     * grace). A list makes [mac] the list's Mac.
     * An ended session before any list was shown (the board page is on the gate, maybe mid sign-in) changes nothing on
     * screen and the loop keeps asking, so the list appears once the sign-in lands. An ended session under a shown list
     * hands back to the board page, over the tabs: always loaded afresh, as the page under the list was hidden (nobody
     * was signing in on it) and its session has just ended. The loop goes on reading under the hand-back (an ended
     * session then changes nothing, so nothing reloads), and the first list read takes the hand-back down and shows the
     * list, as BoardClient.refresh does when the Mac answers again. A chat the person opened is never taken down by a
     * read: under the native chat a list read keeps the list (and the chat's agent) current, and an ended session there
     * is left to the chat's own reads, which hand back to the agent's web chat (ChatHost). An answer for a Mac no longer
     * the target stops the run.
     */
    fun afterRead(state: TabState, mac: String, reply: BoardReply?, now: Long): Step {
        if (target(state) != mac) return Step(state, stop = true)
        // A read in the air when the person opened the web chat (review 7) or a board page: it changes nothing and ends
        // the run.
        if (state.boardOver && !state.handBack) return Step(state, stop = true)
        val read = if (reply == null) read(state.feed, 401, null, null, now)
        else read(state.feed, reply.status, reply.body, reply.contentType, now)
        if (!read.ended) {
            val listed = read.listed
            // kosmos#11485: holds age out, and a failure note clears once the new list shows what was asked.
            return Step(pruneMuteHolds(state.copy(
                feed = read.feed,
                listMac = if (listed) mac else state.listMac,
                pictures = if (listed) prunePictures(state.pictures, read.feed.agents) else state.pictures,
                // The list coming up covers the board page: whatever its load was doing is not shown under it.
                load = if (listed && state.listMac == null) BoardLoad(loading = false) else state.load,
                boardOver = if (listed && state.handBack) false else state.boardOver,
                handBack = if (listed) false else state.handBack,
            ), now))
        }
        // The session ended under the native chat: nothing on screen changes. The chat's reads find the same ended
        // session and hand back to the agent's web chat, the one hand-back the person sees (a second one here, to the
        // Mac's home, would race it). The run counts as having listed nothing since, so if the person closes the chat
        // first, the next 401 hands back at once rather than starting a fresh grace.
        if (chatShown(state) != null) return Step(state.copy(feed = read.feed.copy(listedThisRun = false)))
        // The session ended: any chat kept goes too (the iPhone closes it on sign-out, chatEpoch). With no list up, the
        // only kept chat is one put back after a recreation ([chatRestored]) and not yet drawn: it goes, so a sign-in on
        // the board page then opens the list, not the old chat.
        if (state.listMac == null) return Step(state.copy(feed = read.feed, chat = null))
        // With a list up, a chat kept but not drawn would need a chat for another Mac than the list's, which no step
        // builds ([chatRestored] refuses one).
        return Step(loadStarted(state.copy(listMac = null, feed = read.feed, boardOver = true, handBack = true, chat = null,
            muting = emptyMap(), muteHeld = emptyMap(), muteNote = null)), Effect.LoadBoard(mac))
    }

    /** One picture's answer, for [agent] as it was listed when asked: taken only while [mac] is still the list's Mac and
     *  the agent is still listed with a picture at that version. */
    fun afterPicture(state: TabState, mac: String, agent: Agent, got: BoardBytes): TabState {
        if (state.listMac != mac) return state
        if (state.feed.agents.none { it.session == agent.session && it.hasAvatar && it.avatarVer == agent.avatarVer }) return state
        val held = state.pictures[agent.session]
        return state.copy(pictures = state.pictures + (agent.session to pictureAfter(held, agent.avatarVer, got.status, got.contentType, got.bytes, got.oversize)))
    }
}
