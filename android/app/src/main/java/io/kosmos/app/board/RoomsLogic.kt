package io.kosmos.app.board

/**
 * kosmos#8046 rooms: the Projects list and one project's room, read natively. Ported from ios/Kosmos/BoardRoom.swift
 * (parseProjects, projectWord, sortProjects, roomRequest, parseRoom, mergeRoom, refreshRoom, foldRefusals,
 * roomPostRequest, roomPostResult), so both phones read the board the same way. Pure: bodies arrive already parsed
 * (BoardHttp), times are epoch milliseconds (Agents.isoDate).
 */
object Rooms {

    // MARK: requests to the Mac

    /** The board's project id: lower-case letters, digits, - and _ (engine/projects.js idFor), at most 80. */
    fun isProjectId(s: String): Boolean =
        s.isNotEmpty() && s.length <= 80 && s.all { it in 'a'..'z' || it in '0'..'9' || it == '-' || it == '_' }

    fun projectsRequest(mac: String, cookie: String?): BoardRequest? = Board.macRequest(mac, "GET", "api/projects", cookie)

    /** The iPhone's page (ProjectsView.pageSize). */
    const val pageSize = 50

    /**
     * The newest page of the room's live part (no cursor), or the page before a cursor the Mac gave; the phone only
     * echoes the cursor. archive=0, as the board's own read.
     */
    fun roomRequest(mac: String, project: String, cookie: String?, cursor: String? = null): BoardRequest? {
        if (!isProjectId(project)) return null
        val query = "n=$pageSize&archive=0" + (cursor?.let { "&cursor=" + java.net.URLEncoder.encode(it, "UTF-8") } ?: "")
        return Board.macRequest(mac, "GET", "api/project/$project/room?$query", cookie)
    }

    /** The board box's limit (its maxlength), in UTF-16 units as the browser's maxlength and Kotlin's length count. */
    const val postMax = 10_000

    /** POST the person's words to the room (the board's pjPostSend). null when there is nothing to send or too much. */
    fun postRequest(mac: String, project: String, text: String, cookie: String?): BoardRequest? {
        val said = text.trim()
        if (!isProjectId(project) || said.isEmpty() || said.length > postMax) return null
        return Board.macRequest(mac, "POST", "api/project/$project/room", cookie, mapOf("text" to said))
    }

    /** The room read to its newest post (the iPhone's markSeen, the board's pjMarkSeen): clears its unread count. */
    fun seenRequest(mac: String, project: String, cookie: String?): BoardRequest? {
        if (!isProjectId(project)) return null
        return Board.macRequest(mac, "POST", "api/project/$project/seen", cookie)
    }

    /**
     * Whether a read that landed calls for telling the Mac the room is seen: the first one in this visit, and then
     * whenever the newest row changed (by id, not count: a re-read replacing 50 rows with 50 newer ones is still new).
     */
    fun shouldMarkSeen(state: RoomState, lastSeen: String?, seenOnce: Boolean): Boolean {
        val rows = state.rows ?: return false
        if (state.failed || state.ended || state.unauthorizedSince != null) return false
        return !seenOnce || rows.lastOrNull()?.id != lastSeen
    }

    // MARK: the Projects list (GET /api/projects)

    data class Project(
        val id: String,
        val name: String,
        val description: String = "",
        /** The Mac's count; null when it is not known ("unknown is not zero"). */
        val unread: Int? = null,
        val parent: String? = null,
        val archived: Boolean = false,
        val paused: Boolean = false,
        val createdAt: Long? = null,
        val needsYou: Int = 0,
        val needsYouQuestions: Int = 0,
        val heldForYou: Int = 0,
        val needsYouHeld: Int = 0,
        val builtWaiting: Int = 0,
        val working: Int = 0,
        val restarting: Int = 0,
        /** On Mentions only or Muted: its bubble is grey. */
        val quiet: Boolean = false,
        /** Session name to shown name, for the room's senders. */
        val members: Map<String, String> = emptyMap(),
        /** kosmos#10064: every member in the route's order, with why it needs the person on THIS project (if it does). */
        val needs: List<NeedsMember> = emptyList(),
    )

    /**
     * A member as the projects route sends it for the needs-you notice (the iPhone's ProjectMember): why the route counts
     * it as needing the person on this project ([needsYouHere], null: it does not), the key Dismiss sends back, the
     * agent's own reason, and whether it holds its question until the person is back (kosmos#7918).
     */
    data class NeedsMember(
        val session: String,
        val name: String,
        val needsYouHere: String? = null,
        val needsYouKey: String? = null,
        val because: String? = null,
        val stateHeld: Boolean = false,
    )

    data class ProjectList(val projects: List<Project>, val agentsUnreadable: Boolean)

    private fun int(v: Any?): Int? = (v as? Number)?.let { n ->
        val whole = if (n is Double || n is Float) n.toDouble().takeIf { it % 1.0 == 0.0 }?.toLong() else n.toLong()
        whole?.takeIf { it in Int.MIN_VALUE..Int.MAX_VALUE }?.toInt()   // out of range: unread, never wrapped round
    }
    private fun text(v: Any?): String? = (v as? String)?.takeIf { it.isNotEmpty() }

    /** `{projects:[...], agentsUnreadable}`. A row with no valid id or no name is dropped. null: not the list. */
    fun parseProjects(body: Map<String, Any?>?): ProjectList? {
        val raw = body?.get("projects") as? List<*> ?: return null
        val rows = raw.mapNotNull { r ->
            val p = r as? Map<*, *> ?: return@mapNotNull null
            val id = (p["id"] as? String)?.takeIf { isProjectId(it) } ?: return@mapNotNull null
            val name = text(p["name"]) ?: return@mapNotNull null
            val s = p["summary"] as? Map<*, *> ?: emptyMap<String, Any?>()
            val needs = (p["agents"] as? List<*>).orEmpty().mapNotNull { a ->
                val m = a as? Map<*, *> ?: return@mapNotNull null
                val session = text(m["sessionName"]) ?: return@mapNotNull null
                NeedsMember(session, text(m["name"]) ?: session, needsYouHere = text(m["needsYouHere"]),
                    needsYouKey = text(m["needsYouKey"]), because = m["because"] as? String, stateHeld = m["stateHeld"] == true)
            }
            val members = needs.associate { it.session to it.name }
            val notify = p["notify"] as? String
            Project(
                id = id, name = name, description = p["description"] as? String ?: "",
                unread = int(p["unread"]), parent = text(p["parent"]),
                archived = p["archived"] == true, paused = p["paused"] == true,
                createdAt = Agents.isoDate(p["createdAt"] as? String),
                needsYou = int(s["needsYou"]) ?: 0, needsYouQuestions = int(s["needsYouQuestions"]) ?: 0,
                heldForYou = int(s["heldForYou"]) ?: 0, needsYouHeld = int(s["needsYouHeld"]) ?: 0,
                builtWaiting = int(s["builtWaiting"]) ?: 0, working = int(s["working"]) ?: 0,
                restarting = int(s["restarting"]) ?: 0,
                quiet = notify == "mentions" || notify == "muted", members = members, needs = needs,
            )
        }
        // An id given twice is one row: its last reading, at the first one's place.
        return ProjectList(rows.associateBy { it.id }.values.toList(), body["agentsUnreadable"] == true)
    }

    // MARK: kosmos#10064 the room's needs-you notice (the iPhone's needsNotice, the board's pjNeedsNotice)

    /** The board's reason and action words by the route's reason (PJ_NEEDS_WHY); "held" is a question held (#7916). */
    val needsWhy: Map<String, Pair<String, String>> = mapOf(
        "question" to ("Waiting for your answer." to "Answer"),
        "held" to ("Held until you are back." to "Answer"),
        "trust" to ("Waiting for you to approve it before it can start." to "Open"),
        "gave_up" to ("Lost its connection, and Kosmos stopped trying to reconnect it." to "Open"),
        "crash_loop" to ("Kosmos keeps restarting it, and it keeps stopping within a couple of minutes." to "Open"),
        "stuck_auth" to ("Kosmos has seen it unable to sign in for a while. It cannot work until its account is reconnected." to "Open"),
        "stuck_rate" to ("Kosmos has seen it paused by a rate limit for a while. It carries on when the limit lifts, or you can switch its model." to "Open"),
        "own_bound" to ("Kosmos could not get it going, and stopped trying. Open it to see what it shows." to "Open"),
        "other" to ("Kosmos needs you to look at it." to "Open"),
    )

    /** One member's row: its reason, its action word, and the key Dismiss sends. */
    data class NeedsRow(val session: String, val name: String, val why: String, val act: String, val key: String)

    data class NeedsNotice(val head: String, val rows: List<NeedsRow>) {
        /** The one member the head already names: its row does not name it again (the board's #6483). */
        val namedInHead: String? get() = rows.singleOrNull()?.session
    }

    /** JavaScript's slice(0, n) on UTF-16 units, never splitting a surrogate pair (the engine's key is cut this way). */
    fun utf16Prefix(s: String, n: Int): String {
        if (s.length <= n) return s
        val cut = if (n > 0 && Character.isHighSurrogate(s[n - 1])) n - 1 else n
        return s.substring(0, cut)
    }

    /**
     * The notice for [members], or null when none needs the person here. [names]: names by session to use over the
     * route's (the iPhone passes the status card's; the room has no Agents list yet, so it passes none). The key is
     * the engine's needsYouKey, built as the engine builds it when absent (a question carries its first 300 UTF-16
     * units of words).
     */
    fun needsNotice(members: List<NeedsMember>, names: Map<String, String> = emptyMap()): NeedsNotice? {
        val rows = members.mapNotNull { m ->
            val reason = m.needsYouHere ?: return@mapNotNull null
            val words = (if (reason == "question" && m.stateHeld) needsWhy["held"] else needsWhy[reason]) ?: needsWhy.getValue("other")
            val key = m.needsYouKey ?: if (reason == "question") "question:" + utf16Prefix(m.because.orEmpty(), 300) else reason
            NeedsRow(m.session, names[m.session] ?: m.name, words.first, words.second, key)
        }
        val first = rows.firstOrNull() ?: return null
        return NeedsNotice((if (rows.size == 1) first.name + " needs you" else "${rows.size} agents need you") + " on this project.", rows)
    }

    /**
     * Dismiss: the board's POST /api/project/<id>/needs-dismiss with {agent, reason}. null for a bad project id or
     * session, an empty reason, or no sign-in cookie.
     */
    fun needsDismissRequest(mac: String, project: String, agent: String, reason: String, cookie: String?): BoardRequest? {
        if (!isProjectId(project) || !Agents.isAgentSession(agent) || reason.isEmpty()) return null
        return Board.macRequest(mac, "POST", "api/project/$project/needs-dismiss", cookie, mapOf("agent" to agent, "reason" to reason))
    }

    const val needsDismissed = "Dismissed. It comes back if something changes."
    const val needsDismissFailed = "Kosmos could not dismiss that. Try again in a moment."

    /** A dismiss that did not go: its row, the sentence, and which failure it was (each one a new value). */
    data class NeedsFailed(val session: String, val said: String, val attempt: Int)

    /**
     * The failure lines still about someone: a line goes once its agent no longer needs the person in that project (its
     * notice row gone), so the row coming back with a new question never shows an old "could not dismiss". The
     * iPhone clears it when the notice appears; here the list read decides, so no frame draws the old line first.
     */
    fun failuresStillShown(failed: Map<String, NeedsFailed>, list: ProjectList?): Map<String, NeedsFailed> {
        if (list == null || failed.isEmpty()) return failed
        return failed.filter { (project, f) ->
            list.projects.firstOrNull { it.id == project }?.needs?.any { it.session == f.session && it.needsYouHere != null } == true
        }
    }

    /** Which sentence an answer to a dismiss earns: taken (2xx), or not. */
    fun needsDismissSaid(status: Int): String = if (status in 200..299) needsDismissed else needsDismissFailed

    // kosmos#10064 piece 3b: the room's grouped working line (BoardRoom.swift workingNames and its helpers, the board's
    // paintRoomBusy), from the room's own status read.

    /**
     * The members, in the room's own member order (names never reshuffle with the status order), whose card says
     * working AND whose work is this project's: an unattributed working agent shows in no room (the board's
     * deliberate under-claim). One whose post reached this room after the status was read ([spokeSinceStatus]) is left
     * out until the next status read, so the line never seems to follow the answer.
     */
    fun workingNames(members: List<String>, agents: List<Agents.Agent>, project: String, spokeSinceStatus: Set<String>): List<String> =
        members.mapNotNull { m ->
            val a = agents.firstOrNull { it.session == m } ?: return@mapNotNull null
            if (a.state != "working" || a.stateProject != project || m in spokeSinceStatus) null else a.name
        }

    /**
     * The agents with a post in [fresh] whose id is not in [known] (every row id the room has shown): they spoke in this
     * read. Nobody with no baseline yet (known null), so opening a room never hides everyone until the next status read.
     * Known ids only grow, so a short page, an earlier page or a partial read never makes an old post look new. The
     * board's ROOM_SPOKE_AT keeps a per-speaker time for the same end; the iPhone compares with the rows shown.
     * One exception, as on the iPhone: a post the room never showed, such as one brought back from the archive, counts
     * as new, so its agent is hidden for one status read (the safe direction).
     */
    fun newSpeakers(known: Set<String>?, fresh: List<Row>): Set<String> {
        known ?: return emptySet()
        return fresh.mapNotNullTo(HashSet()) { r -> if (r.kind == Kind.POST && !r.byPerson && r.id !in known) r.from else null }
    }

    /**
     * One newest-page read's effect on who spoke since. [known] counts as a baseline only once the room has had a whole
     * read ([baselined]); a read that said it could not read all of the room ([partial]) never makes one, and nothing
     * unmakes one (the board's ROOM_SPOKE_SEEDED). The room's stamps (session to when this phone learned the post), and
     * whether it is now baselined.
     */
    fun stampSpeakers(spokeAt: Map<String, Long>, baselined: Boolean, known: Set<String>?, fresh: List<Row>, partial: Boolean,
                      at: Long): Pair<Map<String, Long>, Boolean> {
        val stamps = spokeAt.toMutableMap()
        for (who in newSpeakers(if (baselined) known.orEmpty() else null, fresh)) stamps[who] = at
        return stamps to (baselined || !partial)
    }

    /** The agents whose post reached the room strictly after [statusAt] (both this phone's clock). No status: nobody. */
    fun spokeSince(spokeAt: Map<String, Long>, statusAt: Long?): Set<String> {
        statusAt ?: return emptySet()
        return spokeAt.filterValues { it > statusAt }.keys
    }

    /** The one word that carries the claim (the board's WORKING_VERB): working, never typing. */
    const val workingVerb = "working"

    /** "A is working…", "A and B are working…", "A, B, and C are working…", each name marked to be set bold. null: nobody. */
    fun workingLineParts(names: List<String>): List<Pair<String, Boolean>>? {
        if (names.isEmpty()) return null
        val parts = mutableListOf<Pair<String, Boolean>>()
        names.forEachIndexed { i, n ->
            if (i > 0) parts += (if (i == names.size - 1) (if (names.size == 2) " and " else ", and ") else ", ") to false
            parts += n to true
        }
        parts += ((if (names.size == 1) " is " else " are ") + workingVerb + "\u2026") to false
        return parts
    }

    /**
     * The open room's working line in parts, from its own status read, the stamps of who spoke and the project's members
     * in the route's order (Project.members keeps it: a LinkedHashMap from associate). null while the status is not
     * current, or when nobody is working here.
     */
    fun workingParts(status: RoomStatus, spokeAt: Map<String, Map<String, Long>>, project: Project): List<Pair<String, Boolean>>? {
        if (!statusCurrent(status)) return null
        val spoke = spokeSince(spokeAt[project.id].orEmpty(), status.readAt)
        return workingLineParts(workingNames(project.members.keys.toList(), status.agents, project.id, spoke))
    }

    fun workingLine(names: List<String>): String? = workingLineParts(names)?.joinToString("") { it.first }

    /**
     * The room's own status read (kosmos#10064: the Agents list is read only on its own tab). [agents]: the newest
     * list; [readAt]: when it was asked for (this phone's clock); [readThisRun]: a list read while this room is open; and
     * [failures] in a row since. The line is drawn only while [statusCurrent].
     */
    data class RoomStatus(
        val agents: List<Agents.Agent> = emptyList(),
        val readAt: Long? = null,
        val readThisRun: Boolean = false,
        val failures: Int = 0,
    )

    /**
     * One status read answered: a list replaces the agents; anything else counts a miss and keeps the old list. An
     * ended session (a 401, or the gate's sign-in page), or no session to ask with ([reply] null), is not current at
     * once, as the iPhone's phase leaving live: the room loop's 401 grace is deliberately not applied, since a hidden
     * line only under-claims. A failed connection is a [BoardReply] with status 0: an ordinary miss.
     */
    fun statusAfterRead(state: RoomStatus, reply: BoardReply?, now: Long): RoomStatus {
        if (reply == null || Agents.sessionEnded(reply.status, reply.contentType))
            return state.copy(failures = maxOf(state.failures + 1, Agents.failuresBeforeNotAnswering))
        val agents = if (reply.status in 200..299) Agents.parseAgents(reply.body) else null
        return if (agents != null) RoomStatus(agents, now, readThisRun = true, failures = 0) else state.copy(failures = state.failures + 1)
    }

    /** Live and fresh, as the Agents tab decides "not updating": a list read in this visit, and not three misses since. */
    fun statusCurrent(state: RoomStatus): Boolean = state.readThisRun && state.failures < Agents.failuresBeforeNotAnswering

    enum class Word(val text: String) {
        QUESTION("Question"), QUESTION_HELD("Question held"), ISSUE("Issue"), PAUSED("Paused"),
        WORKING("Working"), RESTARTING("Restarting"), BUILT_WAITING("Built but waiting"),
    }

    /** The board's one status word (pjPillOf), in its order; none when nothing is running or the agents were unreadable. */
    fun word(p: Project, agentsUnreadable: Boolean): Word? {
        val ok = !agentsUnreadable
        if (ok && p.needsYou > 0 && p.needsYouQuestions == p.needsYou && p.needsYouHeld == p.needsYou && p.heldForYou == 0) return Word.QUESTION_HELD
        if (ok && p.needsYou > 0 && p.needsYouQuestions == p.needsYou) return Word.QUESTION
        if (ok && p.needsYou > 0) return Word.ISSUE
        if (p.heldForYou > 0) return Word.QUESTION
        if (p.paused && !p.archived) return Word.PAUSED
        if (ok && p.working > 0) return Word.WORKING
        if (ok && p.restarting > 0) return Word.RESTARTING
        if (p.builtWaiting > 0) return Word.BUILT_WAITING
        return null
    }

    /** The unread bubble (the board's unreadBadge): none at 0 or unknown, "99+" past 99. */
    fun unreadBubble(n: Int?): String? = if (n == null || n <= 0) null else if (n > 99) "99+" else n.toString()

    /**
     * Newest first (the iPhone's default sort): by creation, an undated project after every dated one, ties and undated
     * ones in the Mac's order. Never by last update: a list that reorders itself reads as the app losing a project.
     */
    fun newestFirst(list: List<Project>): List<Project> =
        list.withIndex().sortedWith { x, y ->
            val a = x.value.createdAt
            val b = y.value.createdAt
            when {
                a == null && b == null -> x.index.compareTo(y.index)
                a == null -> 1
                b == null -> -1
                a == b -> x.index.compareTo(y.index)
                else -> b.compareTo(a)
            }
        }.map { it.value }

    /** The list as drawn: the open projects, newest first, then the archived ones in a section of their own. */
    data class Shown(val open: List<Project>, val archived: List<Project>)

    fun shown(list: ProjectList): Shown {
        val sorted = newestFirst(list.projects)
        return Shown(sorted.filter { !it.archived }, sorted.filter { it.archived })
    }

    // MARK: one room (GET /api/project/<id>/room)

    enum class Kind { POST, KOSMOS, EXTERNAL }

    data class Refusal(val key: String?, val who: String?, val doing: String?, val because: String?, val addable: Boolean)

    data class Row(
        val id: String,
        val at: Long?,
        val kind: Kind,
        /** An agent's session name; null for the person's own post and Kosmos's lines. */
        val from: String?,
        val byPerson: Boolean,
        val text: String,
        val externalAgent: Boolean = false,
        /** An outside row shown while this computer waited to be let in: it may not be from anyone in the project. */
        val unverified: Boolean = false,
        /** Agents this post addressed that have not answered here yet, names shown. */
        val unanswered: List<String> = emptyList(),
        /** kosmos#11317: where a post stands with each agent it went to, by session: has it, held for it, never got it. */
        val given: List<String> = emptyList(),
        val waiting: List<String> = emptyList(),
        val missed: List<String> = emptyList(),
        /** The same agents as [missed], by their shown names, for the line under the post ([missedLine]). */
        val missedNames: List<String> = emptyList(),
        val refusal: Refusal? = null,
        /** kosmos#8046 (audit item 1): a post's link preview (server.js withPreviews; never on an outside row, #3311). */
        val preview: LinkPreview.Preview? = null,
        /** The Mac's stored time as it sent it: the order its pages are cut in is this text's, not [at]'s ([withoutGone]). */
        val atRaw: String? = null,
        /**
         * kosmos#11180 (the board's #11171): the earlier post of the sender's own that this one corrects, and, on a
         * replaced post, the newest post that replaced it. Message ids only ([correctionId]); null on an ordinary post.
         */
        val corrects: String? = null,
        val replacedBy: String? = null,
        /** The Mac's own place for this row (`key`, "<at>|<k>", the cursor's form): what [placeAfter] steps to. */
        val place: String? = null,
    ) {
        /** What a run is grouped by: the person, an agent, an outside sender; Kosmos never groups. */
        val sender: String get() = when (kind) {
            Kind.KOSMOS -> "kosmos|$id"
            Kind.EXTERNAL -> "external|" + (from ?: "")
            Kind.POST -> if (byPerson) "person" else "agent|" + (from ?: "")
        }
    }

    data class Page(
        val rows: List<Row>,
        val olderCount: Int,
        /** The Mac's cursor for the page before this one; null at the start of the room. */
        val olderCursor: String?,
        val held: Boolean,
        /** When the hold should lift on its own (held.until); null when the Mac did not say. */
        val heldUntil: Long? = null,
        /** The route's whole-room `unanswered`, names shown; null when the Mac did not send it. */
        val silent: Map<String, List<String>>? = null,
        /** How many of the room's messages are archived (the route's archivedCount; 0 when the Mac did not say). */
        val archivedCount: Int = 0,
        /** The route said it could not read all of the room (ok false at 200): its rows are no baseline for who spoke. */
        val partial: Boolean = false,
    )

    const val unverifiedLine = "Arrived while this computer was waiting to be let in, so it may not be from anyone in this project."
    const val valveFallback = "This conversation went back and forth for a while without landing, so Kosmos stopped it and asked everyone to bring you in."

    /** BoardLogic.swift sentence: trimmed, first letter upper case, a full stop unless it ends in one of . ! ? */
    fun sentence(s: String?): String {
        val said = s.orEmpty().trim()
        if (said.isEmpty()) return ""
        return said.replaceFirstChar { it.uppercaseChar() } + (if (said.last() in ".!?") "" else ".")
    }

    fun refusedLine(names: List<String>, doing: String?, because: String?): String {
        val who = when (names.size) {
            0 -> "An agent"
            1 -> names[0]
            else -> names.dropLast(1).joinToString(", ") + " and " + names.last()
        }
        val reason = sentence(because?.takeIf { it.isNotBlank() } ?: "no reason was recorded")
        if (names.size > 1) return "$who tried to post here and Kosmos stopped them: $reason"
        return "$who tried to ${doing ?: "post"} here and Kosmos stopped it: $reason"
    }

    /**
     * One page of the room route. [names]: session name to shown name (the project's members). A kind this build does
     * not know is left out, never drawn as something it is not. null: not a room.
     */
    fun parseRoom(body: Map<String, Any?>?, names: Map<String, String> = emptyMap()): Page? {
        val raw = body?.get("rows") as? List<*> ?: return null
        val silentRaw = body["unanswered"] as? Map<*, *>
        fun shown(s: String) = names[s] ?: s
        fun silentFor(id: String): List<String> = (silentRaw?.get(id) as? List<*>).orEmpty().mapNotNull { (it as? String)?.let(::shown) }
        val rows = mutableListOf<Row>()
        raw.forEach { r ->
            val row = r as? Map<*, *> ?: return@forEach
            val atRaw = row["at"] as? String
            val at = Agents.isoDate(atRaw)
            val place = text(row["key"])
            // A Kosmos line carries no id: the Mac's `key` (its place in the room) is its identity, so a re-read page
            // merges onto it. An older Mac with no keys falls back to the line's own time, kind and words (a refusal's
            // agent and reason, so two refused at one instant stay two), which stay
            // the same from one read to the next (the iPhone's fallback is its place on the page, which shifts with
            // every new post and shows the line twice).
            val fallbackId = "k|" + ((row["key"] as? String)
                ?: "${atRaw ?: ""}|${row["kind"] as? String ?: ""}|${listOf("text", "from", "because").joinToString("\u0000") { (row[it] as? String).orEmpty() }}")
            when (row["kind"]) {
                "post" -> {
                    val id = row["id"] as? String ?: return@forEach
                    val words = row["text"] as? String ?: return@forEach
                    val byPerson = row["operator"] == true
                    rows += Row(id, at, Kind.POST, if (byPerson) null else row["from"] as? String, byPerson, words, unanswered = silentFor(id),
                        preview = LinkPreview.parse(row["preview"]), atRaw = atRaw, place = place,
                        corrects = correctionId(row["corrects"], id), replacedBy = correctionId(row["replacedBy"], id))
                        .let { post -> val missed = strings(row["missed"])
                            post.copy(given = strings(row["given"]), waiting = strings(row["waiting"]), missed = missed,
                                missedNames = missed.map(::shown)) }
                }
                "external" -> {
                    val words = row["text"] as? String ?: return@forEach
                    rows += Row(
                        row["id"] as? String ?: fallbackId, at, Kind.EXTERNAL, row["from"] as? String, false, words,
                        externalAgent = row["fromKind"] == "agent", unverified = row["unverified"] == true, atRaw = atRaw, place = place,
                    )
                }
                "note" -> {
                    val words = text(row["text"]) ?: return@forEach
                    rows += Row(fallbackId, at, Kind.KOSMOS, null, false, words, atRaw = atRaw, place = place)
                }
                "valve" -> rows += Row(fallbackId, at, Kind.KOSMOS, null, false, text(row["because"]) ?: valveFallback, atRaw = atRaw, place = place)
                "refused" -> {
                    val key = row["from"] as? String
                    val who = key?.let(::shown)
                    val because = row["because"] as? String
                    val doing = text(row["doing"])
                    rows += Row(
                        "r|$fallbackId", at, Kind.KOSMOS, null, false,
                        refusedLine(listOfNotNull(who), doing, because),
                        refusal = Refusal(key, who, doing, because, row["addable"] == true), atRaw = atRaw, place = place,
                    )
                }
                else -> Unit
            }
        }
        val silent = silentRaw?.entries?.mapNotNull { (k, v) ->
            val id = k as? String ?: return@mapNotNull null
            id to (v as? List<*>).orEmpty().mapNotNull { (it as? String)?.let(::shown) }
        }?.toMap()
        return Page(
            rows = distinctById(rows),
            olderCount = maxOf(0, int(body["olderCount"]) ?: 0),
            olderCursor = text(body["olderCursor"]),
            held = body["held"] is Map<*, *>,
            heldUntil = Agents.isoDate((body["held"] as? Map<*, *>)?.get("until") as? String),
            silent = silent,
            archivedCount = maxOf(0, int(body["archivedCount"]) ?: 0),
            partial = body["ok"] == false,
        )
    }

    /**
     * One row per id, in the page's order: at its first place, taking its last reading. The lists key their rows by id, so an id given
     * twice on one page would crash the list.
     */
    fun distinctById(rows: List<Row>): List<Row> = rows.associateBy { it.id }.values.toList()

    /**
     * Rows seen before are replaced by their newer reading, new ones added, all in the Mac's time order: a row with no
     * time takes the time of the row before it, and ties keep their order. A post written after a page was read can be
     * dated inside it, so merging by row, not appending, is what keeps it.
     */
    fun merge(shown: List<Row>, page: List<Row>): List<Row> {
        val byId = LinkedHashMap<String, Row>()
        for (r in shown + page) byId[r.id] = r
        var carried = Long.MIN_VALUE
        return byId.values.mapIndexed { i, r ->
            r.at?.let { carried = it }
            Triple(carried, i, r)
        }.sortedWith(compareBy<Triple<Long, Int, Row>>({ it.first }, { it.second })).map { it.third }
    }

    /** Each post's silence line from a whole-room map; rows are left as they are when the Mac sent none. */
    fun withSilence(rows: List<Row>, silent: Map<String, List<String>>?): List<Row> {
        silent ?: return rows
        return rows.map { if (it.kind == Kind.POST) it.copy(unanswered = silent[it.id].orEmpty()) else it }
    }

    data class Older(val count: Int, val cursor: String?)

    /**
     * The newest page re-read onto rows already shown. Overlapping: merged, the older cursor kept. Sharing no row while
     * the Mac says older rows exist: more than a page arrived meanwhile, so merging would hide a gap no cursor reaches;
     * the page replaces what was shown and its own cursor takes over. On a merge, rows the page should carry and does
     * not go first ([withoutGone]), and the page's own cursor takes over when the older one can name a row that went: the
     * Mac answers 400 for a cursor whose row is not in the room, and "Try again" would then fail until it was reopened.
     * With [placeLost] (kosmos#11154, [RoomState.placeLost]) the page's own cursor is taken too: a later place only
     * re-reads rows already shown.
     */
    fun refresh(shown: List<Row>?, older: Older?, page: Page, placeLost: Boolean = false): Pair<List<Row>, Older> {
        if (shown == null || older == null) return page.rows to Older(page.olderCount, page.olderCursor)
        val ids = shown.map { it.id }.toSet()
        // page.rows not empty: a newest page with nothing this build draws (a newer Mac's kinds) is no gap, and replacing
        // with it would clear the room on every read (the iPhone's refreshRoom lacks this guard).
        if (page.olderCount > 0 && shown.isNotEmpty() && page.rows.isNotEmpty() && page.rows.none { it.id in ids }) {
            return page.rows to Older(page.olderCount, page.olderCursor)
        }
        val kept = withoutGone(shown, page)
        val carried = page.rows.mapTo(HashSet()) { it.id }
        // The whole live room: nothing earlier is left to read. Or rows went and the page carries all that stayed, so the
        // row the older cursor named may be one that went, and the page reaches at least as far back.
        val whole = page.olderCount == 0 && !page.partial
        val place = if (whole || (placeLost && !page.partial) || (kept.size < shown.size && kept.all { it.id in carried })) Older(page.olderCount, page.olderCursor) else older
        val merged = merge(kept, page.rows)
        return withSilence(if (page.partial) merged else withoutGoneMarks(merged), page.silent) to place
    }

    /**
     * kosmos#10664 (the iPhone's Board.withoutGone): a merge only adds or replaces, so a post deleted on the board, or a
     * row it now hides from this person (#8625), stayed until the room was opened again. The Mac sorts the room by each
     * row's stored time AS TEXT (server.js room route, localeCompare on `at`) and serves the last rows as the newest
     * page, so that page carries every row whose stored time sorts after its own oldest, and every live row once it
     * reaches the start of the live part (olderCount 0). A row shown there which the page lacks has gone.
     *
     * The text is compared, never the parsed time: the two orders disagree ("...:00Z" sorts after "...:00.300Z"), and
     * only the Mac's says which side of the edge a row is on. The edge is the page's first timed row, as the page comes
     * in the Mac's order; rows this build cannot draw are skipped, so the edge can only be later than the Mac's, which
     * keeps more rows and never drops a live one.
     *
     * Kept: a row with no stored time, and every row when the Mac could not read all of the room ([Page.partial]). On a
     * page with earlier rows before it, also a row at or before the edge (an earlier page, or one sharing the edge's
     * time), a time that is not plain ISO in Z ([isoZ]), and every row when the page has no timed row.
     */
    fun withoutGone(shown: List<Row>, page: Page): List<Row> {
        if (page.partial) return shown
        val carried = page.rows.mapTo(HashSet()) { it.id }
        val edge = if (page.olderCount > 0) page.rows.firstOrNull { !it.atRaw.isNullOrEmpty() }?.atRaw ?: return shown else null
        return shown.filter { r ->
            val t = r.atRaw
            when {
                r.id in carried || t.isNullOrEmpty() -> true
                edge == null -> false
                !isoZ(t) || !isoZ(edge) -> true
                else -> t <= edge
            }
        }
    }

    /** A stored time whose text order is the Mac's order: ISO in Z, with three digits of milliseconds or none, ASCII only. */
    fun isoZ(s: String): Boolean {
        val shape = when (s.length) { 20 -> "0000-00-00T00:00:00Z"; 24 -> "0000-00-00T00:00:00.000Z"; else -> return false }
        return s.indices.all { if (shape[it] == '0') s[it] in '0'..'9' else s[it] == shape[it] }
    }

    /**
     * Whether the list goes to its newest row now. [before] is the newest row's id at the last look, [had] every id drawn
     * since the room was opened, and [firstVisible] the row at the foot of the list. Only for a row that has arrived:
     * when the newest one goes (kosmos#10664), the row left at the end is one the person already had, and following it
     * would pull somebody reading further up to the foot whenever that row is their own. The same for a row that goes
     * and comes back.
     */
    fun followsNewest(before: String?, had: Set<String>, newest: Row?, firstVisible: Any?): Boolean =
        newest != null && newest.id != before && newest.id !in had && (before == null || newest.byPerson || firstVisible == before)

    /** How many places after a refused one a single pull reads before it says Try again. */
    const val olderSteps = 5

    /**
     * kosmos#11154 (agreed for both phones on #11153): the place to read earlier messages from once the Mac refused
     * [refused], because the row it named has gone: the oldest shown row with a later stored time, compared as
     * text. Never a higher number at the same time: the Mac refuses "<at>|<k>" when it has no more than k rows of that
     * time, so it refuses those too. Null when no shown row is later, or when [refused] is not a time this compares
     * ([isoZ]).
     */
    fun placeAfter(rows: List<Row>, refused: String): String? {
        val from = placeParts(refused) ?: return null
        val order = compareBy<Pair<String, Int>>({ it.first }, { it.second })
        return rows.mapNotNull { r -> r.place?.let { p -> placeParts(p)?.let { it to p } } }
            .filter { it.first.first > from.first }
            .minWithOrNull { a, b -> order.compare(a.first, b.first) }?.second
    }

    private fun placeParts(place: String): Pair<String, Int>? {
        val bar = place.lastIndexOf('|')
        if (bar < 0) return null
        val time = place.substring(0, bar)
        val k = place.substring(bar + 1).takeIf { it.length in 1..6 && it.all { c -> c in '0'..'9' } }?.toInt()
        return if (k != null && isoZ(time)) time to k else null
    }

    /**
     * An earlier page (read with [Older.cursor]) added above what is shown. A row in both takes the page's reading. Rows of
     * one stored time keep the page's order, and a shown row the page does not carry stays ahead of the shown row it was
     * ahead of.
     */
    fun addOlder(shown: List<Row>, page: Page): Pair<List<Row>, Older> {
        val read = page.rows.mapTo(HashSet()) { it.id }
        val ahead = HashMap<String, List<Row>>()
        var waiting = mutableListOf<Row>()
        for (r in shown) {
            if (r.id in read) { ahead[r.id] = waiting; waiting = mutableListOf() } else waiting += r
        }
        return merge(page.rows.flatMap { ahead[it.id].orEmpty() + it }, waiting) to Older(page.olderCount, page.olderCursor)
    }

    /**
     * Consecutive refusals for the same reason fold into one line naming every agent once (the board's pjFoldRoomRows):
     * never one that says what was tried or carries an Add, and only when two or more agents are in the run. The line
     * takes the run's first id and its last time. Run on the merged rows, so a run split across pages is one.
     */
    fun foldRefusals(rows: List<Row>): List<Row> {
        fun foldable(r: Row): Refusal? = r.refusal?.takeIf { !it.addable && it.doing == null }
        val out = mutableListOf<Row>()
        var i = 0
        while (i < rows.size) {
            val first = foldable(rows[i])
            if (first == null) { out += rows[i]; i++; continue }
            val keys = mutableListOf<String>()
            val names = mutableListOf<String>()
            var j = i
            while (j < rows.size) {
                val f = foldable(rows[j]) ?: break
                if ((f.because ?: "") != (first.because ?: "")) break
                val k = f.key ?: f.who ?: ""
                if (k !in keys) { keys += k; names += f.who ?: k }
                j++
            }
            if (keys.size > 1) {
                out += rows[i].copy(at = rows[j - 1].at, text = refusedLine(names, null, first.because), refusal = first)
            } else {
                out += rows.subList(i, j)
            }
            i = j
        }
        return out
    }

    /** Who a row is from, as the room shows it: "You", an agent's shown name, an outside sender, or Kosmos. */
    fun senderName(r: Row, names: Map<String, String>): String = when (r.kind) {
        Kind.KOSMOS -> "Kosmos"
        Kind.EXTERNAL -> r.from?.takeIf { it.isNotEmpty() } ?: "Someone outside"
        Kind.POST -> if (r.byPerson) "You" else r.from?.let { names[it] ?: it } ?: "Kosmos"
    }

    /** Whether a row starts a new run (its sender differs from the row above), so its sender's name is drawn. */
    fun startsRun(rows: List<Row>, i: Int): Boolean = i == 0 || rows[i - 1].sender != rows[i].sender

    /**
     * The board's own Projects page on [mac], over the tabs, for what this screen does not do (making a project, Reopen,
     * reactions, the archive): one project's room when [project] is given (the iPhone's openBoardPage), else the list.
     */
    fun boardPage(mac: String, coordinatorHost: String, project: String? = null): String? {
        val origin = Agents.macOrigin(mac, coordinatorHost) ?: return null
        if (project == null) return "$origin?tab=projects"
        return if (isProjectId(project)) "$origin?tab=projects&project=$project" else null
    }

    /** A post with no words of its own (an attachment, a preview this build does not draw yet) says where to see it. */
    const val moreOnBoard = "This message has more than words. Open the room on the board page to see it."

    /** The words a row shows: its own, or [moreOnBoard] for a post that has none. */
    fun shownText(r: Row): String = r.text.ifBlank { moreOnBoard }

    /** kosmos#11180: the room JSON's corrects / replacedBy, as the page reads them: a message id (m + digits), never the post's own. */
    fun correctionId(v: Any?, own: String): String? =
        (v as? String)?.takeIf { CORRECTION_ID.matches(it) && it != own }
    private val CORRECTION_ID = Regex("m[0-9]+")

    /*
     * kosmos#11180: the page's words for a corrected post (web/index.html, kosmos#11171), as the iPhone's (BoardRoom.swift).
     * The earlier post reads "Replaced by a later message" above its own words, which stay; the later one reads
     * "Corrects:" with the earlier post's gist when that post is loaded here, "Corrects an earlier message" when not.
     */
    const val replacedWords = "Replaced by a later message"
    const val replacedJumpLabel = "Replaced by a later message. Go to it"
    fun correctsWords(loaded: Boolean): String = if (loaded) "Corrects:" else "Corrects an earlier message"
    fun correctsJumpLabel(gist: String): String = "$gist, the earlier message this corrects. Go to it"

    /** pjReplyGist for a room post (the iPhone's Board.replyGist): its first line, an agent's own leading name dropped. */
    fun gist(r: Row, shownName: String): String {
        val raw = if (r.kind == Kind.POST && !r.byPerson) Chat.dropSelfName(r.text, listOf(shownName, r.from ?: "")) else r.text
        return Chat.replyWords(raw).ifEmpty { "a message" }
    }

    /** The posts a row's marks jump to, when they are loaded here (posts only, never a Kosmos line or an outside row). */
    fun correctedTarget(r: Row, rows: List<Row>): Row? = r.corrects?.let { id -> rows.firstOrNull { it.id == id && it.kind == Kind.POST } }
    fun replacedTarget(r: Row, rows: List<Row>): Row? = r.replacedBy?.let { id -> rows.firstOrNull { it.id == id && it.kind == Kind.POST } }

    /** The number in an agent's post id ("m12"); null for the person's post, an outside row, a Kosmos line or another id. */
    private fun postNumber(r: Row): Long? = if (r.kind == Kind.POST && !r.byPerson && r.from != null) idNumber(r.id) else null
    private fun idNumber(id: String): Long? = id.takeIf { CORRECTION_ID.matches(it) }?.drop(1)?.toLongOrNull()

    /**
     * kosmos#11248: [rows] with each replaced post pointing at the newest correction held, by the board's rule
     * (engine/messages.js, replacedPosts): all corrections of one post are one family however they were chained, only posts
     * of one sender are in it, and the corrected post is the earlier one. The board sends replacedBy on the earlier post's own
     * row, which the newest page need not carry, so the later post's corrects is read here. Two posts of one sender that
     * name the same post, not held, are one family too. The board's own replacedBy joins two posts held; one that
     * names a later post not held yet marks the whole family, and a held correction of that later post is in it too, so a
     * mark never points at a post that is itself replaced.
     */
    fun withReplaced(rows: List<Row>): List<Row> {
        if (rows.none { it.corrects != null || it.replacedBy != null }) return rows
        val held = rows.associateBy { it.id }
        val root = HashMap<String, String>()
        fun find(k: String): String { var at = k; while (true) at = root[at] ?: return at }
        fun join(a: String, b: String) { val x = find(a); val y = find(b); if (x != y) root[x] = y }
        for (r in rows) {
            val n = postNumber(r) ?: continue
            r.corrects?.let { id ->
                val t = held[id]
                val tn = if (t == null) idNumber(id) else postNumber(t)
                if (tn != null && tn < n && (t == null || t.from == r.from)) join(r.id, if (t == null) "$id|${r.from}" else id)
            }
            r.replacedBy?.takeIf { it !in held && (idNumber(it) ?: 0) > n }?.let { join(r.id, "$it|${r.from}") }
            held[r.replacedBy]?.let { later -> if (later.from == r.from && (postNumber(later) ?: 0) > n) join(r.id, later.id) }
        }
        // Each family's newest post: one held, or a later one not held that the board's mark on any of the family names.
        val newest = HashMap<String, String>()
        for (r in rows) {
            if (postNumber(r) == null) continue
            val family = find(r.id)
            for (id in listOfNotNull(r.id, r.replacedBy?.takeIf { it !in held })) {
                if ((idNumber(id) ?: 0) > (newest[family]?.let(::idNumber) ?: -1)) newest[family] = id
            }
        }
        return rows.map { r ->
            if (postNumber(r) == null) return@map r
            val mark = newest[find(r.id)]?.takeIf { it != r.id }
            if (mark == r.replacedBy) r else r.copy(replacedBy = mark)
        }
    }

    /**
     * kosmos#11248: the marks the board sent that name a post no longer in the room, taken off. After a newest page read
     * whole, every post from the oldest row held to the newest one is held, so a later post that is not has gone (or was
     * written after that page was read, and comes with the next one).
     */
    private fun withoutGoneMarks(rows: List<Row>): List<Row> {
        val ids = rows.mapTo(HashSet()) { it.id }
        return rows.map { if (it.replacedBy != null && it.replacedBy !in ids) it.copy(replacedBy = null) else it }
    }

    /**
     * kosmos#11180: where a mark's jump goes in the room's list, which is reversed: the posts on their way come first
     * (newest first), then the rows newest first. Null when the post is not loaded here.
     */
    fun jumpIndex(rows: List<Row>, pendingCount: Int, id: String): Int? {
        val at = rows.indexOfFirst { it.id == id }
        return if (at < 0) null else pendingCount + (rows.size - 1 - at)
    }

    /** What a post says read aloud: who, the words, and the lines under it, as one sentence for the whole row. */
    fun spoken(r: Row, name: String, time: String?): String = listOfNotNull(
        name + if (r.kind == Kind.EXTERNAL) (if (r.externalAgent) ", external agent" else ", external") else "",
        shownText(r),
        unverifiedLine.takeIf { r.unverified },
        silenceLine(r),
        missedLine(r),
        time,
    ).filter { it.isNotBlank() }.reduceOrNull { said, next -> said + (if (said.trimEnd().last() in ".!?") " " else ". ") + next }
        .orEmpty()   // a blank row from the Mac says nothing rather than throwing in composition

    /** The iPhone's line under a post (RoomBubble): one sentence per name, as given. */
    fun silenceLine(r: Row): String? =
        if (r.unanswered.isEmpty()) null else r.unanswered.joinToString(" ") { "$it has not answered here yet." }

    /**
     * kosmos#11317: under the person's own post that never reached an agent (the Mac's `missed`, after a day), the board's
     * pjWaitingTag words. Read from every read of the room, so it stays after a restart, unlike the line under the box.
     */
    fun missedLine(r: Row): String? =
        if (!r.byPerson || r.missedNames.isEmpty()) null
        else "This did not reach " + joinNames(r.missedNames) + " within a day. Post it again if it still matters."

    /** An empty room, in the iPhone's words. */
    const val emptyRoom = "Nothing here yet. Post below and everyone on this project receives it; use @name to hand someone a request."
    /** An empty room on a project with nobody on it (the iPhone's emptyRoom): a post would reach nobody. */
    const val emptyRoomNoMembers = "Put an agent on this project and the room opens."
    fun emptyRoomLine(members: Map<String, String>): String = if (members.isEmpty()) emptyRoomNoMembers else emptyRoom

    /** The start of the live part with messages archived (the iPhone's Board.Archive.boundary, the board's own words). */
    const val archivedBoundary = "Older messages are archived."
    /**
     * Its button: the archive view is the board page's (not built here), so it opens the room there, where the same
     * boundary carries the board's own View archive.
     */
    const val archivedOnBoard = "Open on the board"

    /**
     * The archive boundary shows at the start of the live part: nothing earlier left to read and messages archived (the
     * iPhone's Board.Archive.boundaryShown, never while searching, which this screen has not).
     */
    fun archiveBoundaryShown(state: RoomState): Boolean = state.rows != null && state.older?.cursor == null && state.archivedCount > 0

    /**
     * "Nothing here yet" only when the room really is empty: read, nothing drawn, no earlier page, and nothing archived
     * (the iPhone's `rows.isEmpty && archivedCount == 0`; a room whose posts are all archived is not empty).
     */
    fun roomEmpty(state: RoomState, drawn: List<Row>): Boolean =
        state.rows != null && drawn.isEmpty() && state.older?.cursor == null && state.archivedCount == 0

    /** The box's placeholder, as the iPhone's. */
    fun placeholder(projectName: String) = "Message $projectName"

    // MARK: what the screens decide with (the read loops' steps)

    const val pollEveryMs = 5_000L   // the iPhone's room re-reads every 5 s, as the board page's poll
    const val listUnreadable = "We cannot read your projects right now."
    const val listUnreadableWhy = "This is not saying you have none, it is saying we cannot see them."
    const val roomUnreadable = "We cannot read this room right now. What is shown may be behind."
    /** A room never read, whose first read failed: nothing is shown, so nothing is "behind"; the next read tries again. */
    const val roomFirstUnreadable = "We cannot read this room right now. Trying again."
    const val olderFailed = "We could not load earlier messages. Try again"

    /** The iPhone's heldNotice (the board's own words), with when the hold lifts on its own when the Mac said. */
    fun heldNotice(until: Long?, time: (Long) -> String): String =
        "This room has reached its limit for agent posts, because it kept going back and forth without a result. " +
            "Your agents' posts will most likely not go through until you post something yourself or reopen the room." +
            (until?.let { " Otherwise it should lift on its own by " + time(it) + "." } ?: "") +
            " An agent whose post was held can still send one summary to wrap things up."

    /**
     * The Projects list for one Mac. [list] stays as last read while later reads fail (with [failures] counted, so the
     * screen can say it is behind); [ended]: the Mac's session ended (the board page, with its sign-in, is shown instead).
     */
    data class ListState(
        val mac: String? = null,
        val list: ProjectList? = null,
        val failures: Int = 0,
        val ended: Boolean = false,
        /** The session ended under a list that was shown: the board page under it is reloaded fresh (Agents' hand-back). */
        val handBack: Boolean = false,
        /** When 401s began under a shown list: a gap shorter than [Agents.unauthorizedGraceMs] is not the session's end. */
        val unauthorizedSince: Long? = null,
        /** A list was read in this run (Agents' listedThisRun): only such a list has the 401 grace. */
        val listedThisRun: Boolean = false,
    )

    /**
     * A run of the list's read loop begins (the tab up, the app back in front): a list read before it, perhaps before
     * the app went away long enough for the session to lapse, earns no grace (Agents' Feed.start).
     */
    fun listRunStarts(state: ListState): ListState = state.copy(listedThisRun = false, unauthorizedSince = null)

    /** One /api/projects answer for [mac] ([reply] null: no session to send, read as a 401). Another Mac starts fresh. */
    fun listAfterRead(state: ListState, mac: String, reply: BoardReply?, now: Long): ListState {
        val base = if (state.mac == mac) state else ListState(mac = mac)
        val status = reply?.status ?: 401
        if (Agents.sessionEnded(status, reply?.contentType)) {
            // The Agents list's rule (Agents.read): 401s under a list already read end the session only after 15 s of
            // them; the gate's sign-in page, or a 401 before any list, ends it at once.
            if (status == 401 && base.list != null && !base.ended && base.listedThisRun) {
                val since = base.unauthorizedSince ?: now
                if (now - since < Agents.unauthorizedGraceMs) return base.copy(unauthorizedSince = since)
            }
            return base.copy(list = null, ended = true, unauthorizedSince = null,
                handBack = base.handBack || (base.list != null && !base.ended))
        }
        val parsed = if (status in 200..299) parseProjects(reply?.body) else null
        return if (parsed != null) base.copy(list = parsed, failures = 0, ended = false, handBack = false, unauthorizedSince = null, listedThisRun = true)
        else base.copy(failures = base.failures + 1)
    }

    /** The list is drawn once a Mac has answered with one and its session has not ended since. */
    fun listShown(state: ListState): Boolean = state.list != null && !state.ended

    /** Whether to say the list shown is behind: several reads in a row have missed. */
    fun listBehind(state: ListState): Boolean = state.failures >= Agents.failuresBeforeNotAnswering

    data class RoomState(
        val project: String,
        val rows: List<Row>? = null,
        val older: Older? = null,
        val held: Boolean = false,
        val heldUntil: Long? = null,
        /** The newest read could not be read (what is shown may be behind). */
        val failed: Boolean = false,
        val loadingOlder: Boolean = false,
        val olderFailed: Boolean = false,
        val ended: Boolean = false,
        /** The number of the newest read applied, so a slower, older read never puts back what a newer one took out. */
        val landed: Int = 0,
        /** When 401s began under a read room (the list's grace, so a moment's gap never closes the room). */
        val unauthorizedSince: Long? = null,
        /** How many of the room's messages are archived, as of the newest read. */
        val archivedCount: Int = 0,
        /** The newest read said it could not read all of the room (Page.partial). */
        val partial: Boolean = false,
        /** The Mac refused the earlier page's place and no shown row is after it: the next newest page's is taken. */
        val placeLost: Boolean = false,
    )

    /** Read number [read] of the newest page, answered. */
    fun roomAfterRead(state: RoomState, read: Int, reply: BoardReply?, names: Map<String, String>, now: Long): RoomState {
        if (read < state.landed) return state
        val status = reply?.status ?: 401
        if (Agents.sessionEnded(status, reply?.contentType)) {
            // The list's grace for 401s, from the room's first read too: the list may still be up inside its own grace,
            // and a room that closed the moment it opened would say nothing about why.
            if (status == 401) {
                val since = state.unauthorizedSince ?: now
                if (now - since < Agents.unauthorizedGraceMs) return state.copy(unauthorizedSince = since, landed = read)
            }
            return state.copy(ended = true, landed = read, unauthorizedSince = null)
        }
        val page = if (status in 200..299) parseRoom(reply?.body, names) else null
        page ?: return state.copy(failed = true, landed = read)
        val (rows, older) = refresh(state.rows, state.older, page, state.placeLost)
        // A re-read that replaced the rows moved the earlier page's cursor: a Try again for the old one no longer holds.
        val olderFailed = state.olderFailed && older.cursor == state.older?.cursor
        return state.copy(rows = rows, older = older, held = page.held, heldUntil = page.heldUntil, failed = false, ended = false,
            landed = read, unauthorizedSince = null, olderFailed = olderFailed, archivedCount = page.archivedCount,
            partial = page.partial, placeLost = state.placeLost && page.partial)
    }

    /** Whether there is an earlier page to read now. */
    fun canLoadOlder(state: RoomState): Boolean = state.older?.cursor != null && !state.loadingOlder

    /**
     * The earlier page read with [cursor], answered. Dropped when a re-read replaced the room meanwhile (its cursor moved).
     * A 400 is the Mac saying no row of the room is at that place: the place moves on ([placeAfter]), the count stays, and
     * the room is still loading while [stepsLeft] allows another read. Every refusal moves it, the last one too, so a
     * Try again starts further on. The route gives no code for this 400, so any 400 steps; any other failure keeps the place.
     */
    fun olderAfterRead(state: RoomState, cursor: String, reply: BoardReply?, names: Map<String, String>, stepsLeft: Int = 0): RoomState {
        if (state.older?.cursor != cursor || state.rows == null) return state.copy(loadingOlder = false)
        if (reply?.status == 400) {
            val next = placeAfter(state.rows, cursor) ?: return state.copy(loadingOlder = false, olderFailed = true, placeLost = true)
            return state.copy(older = state.older.copy(cursor = next), loadingOlder = stepsLeft > 0, olderFailed = stepsLeft <= 0)
        }
        val page = if (reply != null && reply.status in 200..299) parseRoom(reply.body, names) else null
        page ?: return state.copy(loadingOlder = false, olderFailed = true)
        val (rows, older) = addOlder(state.rows, page)
        return state.copy(rows = rows, older = older, loadingOlder = false, olderFailed = false, placeLost = false)
    }

    /**
     * The rows as drawn: refusals folded after every page is merged (a run split across pages is one line), and each
     * replaced post marked from the rows held now ([withReplaced]), never from a mark kept on it.
     */
    fun drawn(state: RoomState): List<Row> = foldRefusals(withReplaced(state.rows.orEmpty()))

    // MARK: posting (the board's pjPostSend)

    sealed class PostResult {
        /** Kept. [note]: the Mac's sentence when an @word named two agents. [held]: the quiet follower when it is held for an agent (kosmos#11317). */
        data class Posted(val note: String?, val held: HeldSay? = null) : PostResult()
        /** Not kept: the Mac's own sentence. The words go back in the box. */
        data class Refused(val why: String) : PostResult()
        /** It may have gone: no answer, or a server error with no sentence of its own. Never said to have failed. */
        object Unsure : PostResult()
    }

    const val tooLong = "That is longer than a post can be (10,000 characters). Shorten it and post again."
    const val unsureLine = "We could not tell whether that was posted. Check the room before posting it again."

    /**
     * The box's text once words given back ([returned]) are taken: the words themselves into an empty box; the box as it
     * is when it already holds them (the draft carried them while the room was closed, so they are taken and never come
     * back a second time); null while it holds other words (they wait).
     */
    fun takeReturnedInto(returned: String, text: String): String? = when {
        text.isBlank() -> returned
        flat(text) == flat(returned) -> text
        else -> null
    }

    /** Words compared as the board compares them: runs of whitespace as one space, trimmed (the iPhone's flatText). */
    fun flat(s: String): String = Chat.sameWords(s)   // Unicode spaces too, with no regex (RegexFlagGuardTest)

    /**
     * A post that could not be told, found in the room after all (the iPhone's settledPosts, for one post): the person's
     * own post with the same words, not among the ones they had before it ([before]), and not older than the newest row
     * then ([after]).
     */
    fun settled(words: String, before: Set<String>, after: Long?, rows: List<Row>): Boolean = rows.any {
        it.byPerson && it.kind == Kind.POST && flat(it.text) == flat(words) && it.id !in before &&
            (after == null || it.at == null || it.at > after)
    }

    /**
     * kosmos#10064: a post in the air or one that did not go, shown as the person's own faded bubble at the foot of the
     * room (the iPhone's RoomStore.Pending). [line] is null while it is on its way, then what it came to ([postLine]).
     * [before] and [after] are the room as it was when Post was pressed, so only a newer post of theirs settles it.
     * [keptAt] is set when the Mac kept it: the number of the newest read started by then, so only a read started
     * after it drops the bubble (a read already on its way cannot show the post yet).
     */
    data class Pending(
        val id: String,
        val words: String,
        val line: String? = null,
        val before: Set<String> = emptySet(),
        val after: Long? = null,
        val keptAt: Int? = null,
    )

    /**
     * Whether [p] takes part when a read is matched to the posts: on its way, kept, or not confirmed. A refused post
     * never does (it did not go, so a row with its words is another post). A kept one holds on to its own row, so a
     * later post with the same words is not taken as shown by it (the iPhone's settle), though it goes by [keptAt].
     */
    fun settles(p: Pending): Boolean = p.line == null || p.line == postLine(PostResult.Unsure)

    /**
     * Whether the Post button sends: not while a post is on its way, not with nothing in the box, and not before the
     * room's first read (the iPhone's RoomView): with nothing read, an older post with the same words could settle it.
     */
    fun canPost(sending: Boolean, words: String, read: Boolean): Boolean = !sending && words.isNotBlank() && read

    /**
     * Which of [open] [rows] show, by post id to the id of the row it took: each matched to a row of its own, in order
     * (the iPhone's settledPosts), so two posts with the same words need two rows.
     */
    fun settledPosts(open: List<Pending>, rows: List<Row>): Map<String, String> {
        val taken = linkedMapOf<String, String>()
        for (p in open) {
            val row = rows.firstOrNull { it.id !in taken.values && settled(p.words, p.before, p.after, listOf(it)) } ?: continue
            taken[p.id] = row.id
        }
        return taken
    }

    private fun strings(any: Any?): List<String> = (any as? List<*>).orEmpty().mapNotNull { it as? String }

    /** The board's pjJoinNames: "A", "A and B", "A, B and C". */
    fun joinNames(list: List<String>): String =
        if (list.size < 2) list.joinToString("") else list.dropLast(1).joinToString(", ") + " and " + list.last()

    /**
     * kosmos#11317, under Josh's #11466 ruling (2026-12-18: "the user never needs to know" a message waits; Splinter 07:52:
     * a held agent counts as placed): a post the Mac holds for an agent says nothing about it, then or as it reaches them.
     * The post is followed quietly all the same, so that one that never reaches an agent says so once the Mac gives up
     * (`missed`, after a day), as a failure. [said] is the line the room showed when this was last written (the post's
     * own note, or null), so a newer line (another post, a refusal) is never replaced; [lost] the agents already said;
     * [note] the post's own note, kept at the end of the failure line as the board keeps it (pjHeldSayNext).
     */
    data class HeldSay(val id: String, val held: List<String>, val said: String?, val lost: List<String> = emptyList(),
                       val note: String? = said)

    /** The quiet follower for a kept post's `delivery`, or null when it held nobody or named no post. */
    fun heldSay(delivery: Map<*, *>?, note: String?): HeldSay? {
        val outcomes = (delivery?.get("outcomes") as? Map<*, *>).orEmpty()
        val held = outcomes.entries.filter { it.value == "held" }.mapNotNull { it.key as? String }
        val id = text(delivery?.get("id"))
        if (held.isEmpty() || id == null) return null
        return HeldSay(id, held, note)
    }

    /** After a read: the follower to keep, the line to show (null: none), and whether the line changed. */
    data class HeldStep(val track: HeldSay?, val line: String?, val changed: Boolean)

    /**
     * One read of the room, for the line under the box ([shown]). A follower whose line is no longer the one shown (a newer
     * post, a refusal) is dropped; an empty box (the person typed over the note) is not a newer line. A read that does not
     * hold the post changes nothing. An agent that reaches `given`, or leaves the record, is dropped quietly; only one in
     * `missed` is said, in the board's words (pjHeldSayNext): "This did not reach X within a day." Unlike the board, the
     * line keeps naming an agent missed at an earlier read.
     */
    fun heldStep(track: HeldSay?, shown: String?, rows: List<Row>, names: Map<String, String>): HeldStep {
        if (track == null || (shown != null && shown != track.said)) return HeldStep(null, shown, false)
        val row = rows.firstOrNull { it.kind == Kind.POST && it.id == track.id } ?: return HeldStep(track, shown, false)
        // The Mac builds a post's waiting/given/missed in the same answer as the row (server.js personHeldOf, from
        // personhold), so there is no read with the row and not yet its lists. An agent in none of them is off that
        // record (held for another reason, or taken off the project): nothing is known to say, so it is dropped quietly.
        val still = track.held.filter { it in row.waiting }
        if (still.size == track.held.size) return HeldStep(track, shown, false)
        val newlyLost = track.held.filter { it !in still && it !in row.given && it in row.missed }
        val lost = track.lost + newlyLost
        val line = if (newlyLost.isEmpty()) shown
            else "Posted, not to everyone. This did not reach " + joinNames(lost.map { names[it] ?: it }) + " within a day." +
                (track.note?.let { " $it" } ?: "")
        val next = if (still.isEmpty()) null else track.copy(held = still, said = line, lost = lost)
        return HeldStep(next, line, newlyLost.isNotEmpty())
    }

    /** No answer or a 5xx with no sentence is unsure; an error status or delivery.state could_not is refused. */
    fun postResult(status: Int, body: Map<String, Any?>?): PostResult {
        if (status == 0) return PostResult.Unsure
        val error = text(body?.get("error"))
        val d = body?.get("delivery") as? Map<*, *>
        val state = d?.get("state") as? String
        // A 2xx with no delivery state is unsure here, where the iPhone's roomPostResult refuses it: the Mac answered
        // yes and may have kept it, so "Not posted" with the words back would invite posting it twice. Unsure goes on
        // to look for it in the room (settled).
        if (status in 200..299 && state == null) return PostResult.Unsure
        if (status !in 200..299 || state == null) {
            if (status >= 500 && error == null) return PostResult.Unsure
            return PostResult.Refused(sentence(error ?: "we could not post that"))
        }
        if (state == "could_not") return PostResult.Refused(sentence(text(d["because"]) ?: "we could not post that"))
        // As the board's pjPostSend: a note it says under the post itself (noteIsHeld, kosmos#10782) is not said again
        // here, and its own wording for a page (pageNote) is preferred.
        val ambiguous = d["ambiguousNote"] as? String
        val note = if (ambiguous == null || d["noteIsHeld"] == true) null else text(d["pageNote"] as? String ?: ambiguous)
        return PostResult.Posted(note, heldSay(d, note))
    }

    /** What a post that did not go says (the iPhone's roomPostLine); [unsureLine] is the longer one under the box. */
    fun postLine(r: PostResult): String? = when (r) {
        is PostResult.Posted -> null
        is PostResult.Refused -> "Not posted. " + r.why
        PostResult.Unsure -> "Not confirmed. We could not tell whether it was posted."
    }
}
