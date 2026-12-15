package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.Agents.Agent
import io.kosmos.app.board.Agents.Pill
import io.kosmos.app.board.Agents.Presence
import io.kosmos.app.board.Agents.Tone
import io.kosmos.app.board.Board
import io.kosmos.app.board.BoardJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 slice 2: the Agents list's rules, with the iPhone's vectors (ios/LogicTests/main.swift "native board:
 * agents", "the Mac's own word and tone (kosmos#7004)", "the spec's tones and order", and the presence, pill and
 * notice-count checks of kosmos#7341/#7342/#7354). Bodies are read through BoardJson, the app's own parse (org.json, so
 * Robolectric), so number types are the ones a real answer has.
 */
@RunWith(RobolectricTestRunner::class)
class AgentsLogicTest {

    private fun agents(json: String): List<Agent> = Agents.parseAgents(BoardJson.parse(json))!!

    private fun a(state: String, running: Boolean = true, trust: Boolean = false, failed: Boolean = false, needs: Boolean = false) =
        Agent(session = "x", name = "x", role = null, state = state, running = running, needsTrust = trust, restartFailed = failed, needsYou = needs)

    // MARK: parseAgents

    @Test fun parseAgentsAsTheIPhone() {
        val list = agents("""{"agents":[{"sessionName":"eli","name":"Eli","role":"Researcher","state":"idle"},{"sessionName":"cleo","name":"Cleo","role":"","state":"needs_you","stateReportedBy":"agent"},{"sessionName":"dana","name":"Dana","state":"working","task":"Pages 9 to 12"},{"name":"No key","state":"working"},{"sessionName":"farah","name":"Farah","state":"needs_you","awaitingApproval":true},{"sessionName":"gus","name":"Gus","state":"working","running":false},{"sessionName":"hal","name":"Hal","state":"connection_lost","reconnect":{"phase":"waiting"}},{"sessionName":"ida","name":"Ida","state":"idle","crashLoop":{"looping":true}}]}""")
        fun word(s: String) = Agents.statusWord(list.first { it.session == s })
        assertEquals("a row with no sessionName is dropped", 7, list.size)
        assertNull("an empty role is no role", list.first { it.session == "cleo" }.role)
        assertEquals("Researcher", list.first { it.session == "eli" }.role)
        assertEquals("Question", word("cleo"))
        assertEquals("Needs permission", word("farah"))
        assertTrue(list.first { it.session == "farah" }.needsYou)
        assertFalse(list.first { it.session == "dana" }.needsYou)
        assertEquals("an agent that is not running says so", "Not running", word("gus"))
        assertEquals("Reconnecting…", word("hal"))
        assertEquals("Keeps stopping", word("ida"))
        assertEquals("what needs you first, by name", listOf("cleo", "farah"), Agents.sorted(list).take(2).map { it.session })
    }

    @Test fun missingFieldsAreToleratedAsSwift() {
        val one = agents("""{"agents":[{"sessionName":"solo"},{"sessionName":""},"not a row",{"sessionName":"n","name":""}]}""")
        assertEquals("an empty session, and a row that is not an object, are dropped", listOf("solo", "n"), one.map { it.session })
        assertEquals("a missing name is the session", "solo", one[0].name)
        assertEquals("an empty name is the session", "n", one[1].name)
        assertEquals("a missing state is unknown", "unknown", one[0].state)
        assertTrue("running unless it says false", one[0].running)
        assertEquals("Can't tell", Agents.statusWord(one[0]))
        assertEquals(0, one[0].dmUnread)
        assertNull(one[0].role)
        assertNull(one[0].lastTalkedAt)
    }

    @Test fun parseAgentsIsNullWhenNotTheList() {
        assertNull("a snapshot with no agents list reads as nothing", Agents.parseAgents(BoardJson.parse("""{"counts":{}}""")))
        assertNull("the gate's sign-in page reads as nothing, not an empty list", Agents.parseAgents(BoardJson.parse("<html>sign in</html>")))
        assertNull(Agents.parseAgents(null))
        assertNull("agents that is not an array", Agents.parseAgents(BoardJson.parse("""{"agents":{"a":1}}""")))
        assertEquals("an empty list is a list", emptyList<Agent>(), Agents.parseAgents(BoardJson.parse("""{"agents":[]}""")))
    }

    @Test fun pictureFlagVersionAndCounts() {
        val pic = agents("""{"agents":[{"sessionName":"d","name":"D","state":"idle","hasAvatar":true,"avatarVer":3},{"sessionName":"e","hasAvatar":true,"avatarVer":"v7"},{"sessionName":"f","avatarVer":1.5}]}""")
        assertTrue(pic[0].hasAvatar)
        assertEquals("a number version reads as its digits, as NSNumber.stringValue", "3", pic[0].avatarVer)
        assertEquals("v7", pic[1].avatarVer)
        assertEquals("1.5", pic[2].avatarVer)
        assertFalse(pic[2].hasAvatar)
    }

    @Test fun profileRoleAndTalkedAt() {
        val list = agents("""{"agents":[{"sessionName":"a","role":"Writer","profile":{"role":"Editor"},"lastTalkedAt":"2026-10-27T10:00:00.250Z"},{"sessionName":"b","profile":{"role":"   "},"lastTalkedAt":"2026-10-27T10:00:00+02:00"},{"sessionName":"c","lastTalkedAt":"not a date"}]}""")
        assertEquals("Editor", list[0].profileRole)
        assertEquals("the row's role line is role, as AgentRow draws it", "Writer", list[0].role)
        assertNull("a blank profile role is none", list[1].profileRole)
        assertEquals(1_793_095_200_250L, list[0].lastTalkedAt)
        assertEquals("an offset is applied", 1_793_088_000_000L, list[1].lastTalkedAt)
        assertNull(list[2].lastTalkedAt)
        assertNull(Agents.isoDate("2026-13-01T00:00:00Z"))
    }

    // MARK: needsPerson, jsTruthy

    @Test fun needsPersonCaseByCase() {
        assertTrue(Agents.needsPerson(mapOf("state" to "needs_trust")))
        assertTrue(Agents.needsPerson(mapOf("state" to "connection_lost", "reconnect" to mapOf("phase" to "gave_up"))))
        assertFalse(Agents.needsPerson(mapOf("state" to "connection_lost", "reconnect" to mapOf("phase" to "waiting"))))
        assertTrue(Agents.needsPerson(mapOf("state" to "idle", "crashLoop" to mapOf("looping" to true))))
        assertTrue(Agents.needsPerson(mapOf("state" to "auth_failed", "stuckError" to mapOf("stuck" to true))))
        assertFalse(Agents.needsPerson(mapOf("state" to "auth_failed")))
        assertTrue(Agents.needsPerson(mapOf("state" to "working", "ownBound" to mapOf("raised" to true))))
        assertFalse(Agents.needsPerson(mapOf("state" to "working")))
        assertFalse(Agents.needsPerson(mapOf("state" to "idle", "running" to false)))
        assertTrue(Agents.jsTruthy(mapOf("since" to "x")))
        assertFalse(Agents.jsTruthy(null)); assertFalse(Agents.jsTruthy(false)); assertFalse(Agents.jsTruthy(0)); assertFalse(Agents.jsTruthy(""))
    }

    // MARK: words and tones

    @Test fun statusWordsAsTheBoard() {
        fun w(s: String) = Agents.statusWord(a(s))
        assertEquals("Working", w("working")); assertEquals("Idle", w("idle")); assertEquals("Not running", w("stopped")); assertEquals("Waiting", w("blocked"))
        assertEquals("Waiting on a trust prompt", w("needs_trust"))
        assertEquals("Waiting on a trust prompt", Agents.statusWord(a("working", running = false, trust = true)))
        assertEquals("Can't tell", Agents.statusWord(a("working", running = false).copy(jobRunningUnseen = true)))
        assertEquals("a restarting agent is not called Not running", "Restarting agent", Agents.statusWord(a("restarting", running = false)))
        assertEquals("Question", w("question")); assertEquals("Needs permission", w("approval"))
        val stuck = agents("""{"agents":[{"sessionName":"r","name":"R","state":"restarting","disruption":{"timedOut":true}}]}""")
        assertEquals("Restarting agent, not back yet", Agents.statusWord(stuck[0]))
        assertEquals("Connection lost", w("connection_lost")); assertEquals("Rate Limit", w("rate_limited")); assertEquals("Issue", w("needs_you"))
        assertEquals("a state the phone does not know says Can't tell, never blank", "Can't tell", w("something_new"))
    }

    @Test fun theMacsOwnWordAndTone() {
        val list = agents("""{"agents":[{"sessionName":"a","name":"A","state":"restarting","cardWord":"Switching to Opus","cardTone":"quiet"},{"sessionName":"b","name":"B","state":"idle","cardWord":"Idle","cardTone":"needs_you"},{"sessionName":"c","name":"C","state":"auth_failed","cardWord":"","cardTone":"sparkly"},{"sessionName":"d","name":"D","state":"auth_failed"},{"sessionName":"e","name":"E","state":"idle","cardWord":"A word added later","cardTone":"future"},{"sessionName":"f","name":"F","state":"idle","crashLoop":{"looping":true},"cardWord":"Keeps stopping","cardTone":"future"},{"sessionName":"g","name":"G","state":"idle","cardWord":"Issue","cardTone":"future"}]}""")
        fun one(s: String) = list.first { it.session == s }
        assertEquals("Switching to Opus", Agents.statusWord(one("a")))
        assertEquals(Tone.NEEDS_YOU, Agents.tone(one("b")))
        assertEquals("Sign-in Issue", Agents.statusWord(one("c"))); assertEquals(Tone.NEEDS_YOU, Agents.tone(one("c")))
        assertNull(one("d").macWord); assertNull(one("d").macTone)
        assertEquals(Tone.ASKED, Agents.tone(named = "asked")); assertNull(Agents.tone(named = null))
        assertEquals("a new word with an unknown tone is quiet", Tone.QUIET, Agents.tone(one("e")))
        assertEquals(Tone.NEEDS_YOU, Agents.tone(one("f")))
        assertEquals(Tone.NEEDS_YOU, Agents.tone(one("g")))
        assertEquals("a needs-you tone from the Mac sorts first", "b", Agents.sorted(list).first().session)
    }

    @Test fun tonesAndOrder() {
        fun b(s: String, name: String, state: String, needs: Boolean = false, agent: Boolean = false, approval: Boolean = false) =
            Agent(session = s, name = name, role = null, state = state, needsYou = needs, awaitingApproval = approval, reportedByAgent = agent)
        assertEquals(Tone.ASKED, Agents.tone(b("q", "Q", "needs_you", needs = true, agent = true)))
        assertEquals(Tone.NEEDS_YOU, Agents.tone(b("p", "P", "needs_you", needs = true, approval = true)))
        assertEquals(Tone.QUIET, Agents.tone(b("n", "N", "something_new")))
        assertEquals(Tone.NEEDS_YOU, Agents.tone(b("u", "U", "unknown")))
        val mixed = listOf(b("i", "Ivy", "idle"), b("w", "Wes", "working"), b("q", "Quinn", "needs_you", needs = true, agent = true), b("p", "Pat", "rate_limited"))
        assertEquals(listOf("p", "q", "w", "i"), Agents.sorted(mixed).map { it.session })
        val twins = listOf(b("b", "Ann", "idle"), b("a", "ann", "idle"))
        assertEquals("names equal but for case keep one order", listOf("a", "b"), Agents.sorted(twins).map { it.session })
        assertEquals(listOf("a", "b"), Agents.sorted(twins.reversed()).map { it.session })
    }

    // MARK: the pill (kosmos#7342)

    @Test fun aRedPillNeverSaysIdleOrWorking() {
        val redIdle = a("idle", needs = true)
        val redWorking = a("working").copy(macTone = Tone.NEEDS_YOU)
        assertEquals(Pill.PROBLEM, Agents.pill(redIdle)); assertEquals("Issue", Agents.pillWord(redIdle))
        assertEquals(Pill.PROBLEM, Agents.pill(redWorking)); assertEquals("Issue", Agents.pillWord(redWorking))
        assertEquals("CONTROL: a green Working keeps its word", "Working", Agents.pillWord(a("working")))
        assertEquals("CONTROL: a plain Idle keeps its word", "Idle", Agents.pillWord(a("idle")))
        val stuckWord = a("working").copy(macTone = Tone.NEEDS_YOU, macWord = "Messages stuck")
        assertEquals("a word the Mac sent other than Idle or Working stays as sent", "Messages stuck", Agents.pillWord(stuckWord))
        val routes = listOf(redIdle, redWorking, a("idle").copy(crashLooping = true), a("working").copy(crashLooping = true),
            a("idle", failed = true), a("idle", needs = true).copy(macTone = Tone.QUIET), a("working"), a("idle"), stuckWord)
        for (r in routes) {
            assertEquals("Issue appears exactly where the pill is red ($r)",
                Agents.pill(r) == Pill.PROBLEM && Agents.statusWord(r) in setOf("Idle", "Working"), Agents.pillWord(r) == "Issue")
        }
    }

    @Test fun pillColoursAsTheSpec() {
        assertNull("Idle shows no pill", Agents.pill(a("idle")))
        assertEquals(Pill.WORKING, Agents.pill(a("working")))
        assertEquals(Pill.ASKS, Agents.pill(a("needs_you").copy(reportedByAgent = true)))
        assertEquals(Pill.ASKS, Agents.pill(a("needs_you").copy(awaitingApproval = true)))
        // kosmos#11183: on Claude Code's own question form (the Mac's askingQuestion), a Question, blue, as the agent's own question.
        val onForm = agents("""{"agents":[{"sessionName":"q","name":"Q","state":"needs_you","askingQuestion":true},{"sessionName":"r","name":"R","state":"needs_you"}]}""")
        assertTrue("kosmos#11183: askingQuestion is read off the row", onForm[0].askingQuestion)
        assertFalse("kosmos#11183: CONTROL: absent reads false", onForm[1].askingQuestion)
        assertEquals("Question", Agents.statusWord(onForm[0])); assertEquals(Pill.ASKS, Agents.pill(onForm[0]))
        assertEquals("CONTROL: without it the same row is a red Issue", Pill.PROBLEM, Agents.pill(onForm[1]))
        assertEquals("CONTROL: a plain needs_you is red", Pill.PROBLEM, Agents.pill(a("needs_you")))
        assertEquals(Pill.ASKS, Agents.pill(a("idle", running = false, trust = true)))
        assertEquals(Pill.HELD, Agents.pill(a("rate_limited"))); assertEquals(Pill.HELD, Agents.pill(a("restarting", running = false)))
        assertNull("a blocked agent shows no Waiting pill", Agents.pill(a("blocked")))
        assertEquals("CONTROL: a blocked agent that needs him is red", Pill.PROBLEM, Agents.pill(a("blocked", needs = true)))
        assertNull("the Mac's needs-you tone does not bring back a Waiting pill", Agents.pill(a("blocked").copy(macTone = Tone.NEEDS_YOU)))
        assertEquals(Tone.QUIET, Agents.tone(a("blocked").copy(macTone = Tone.NEEDS_YOU)))
        assertEquals("CONTROL: the needs-you tone still reddens idle", Pill.PROBLEM, Agents.pill(a("idle").copy(macTone = Tone.NEEDS_YOU)))
        assertEquals(Pill.PROBLEM, Agents.pill(a("idle", running = false))); assertEquals(Pill.PROBLEM, Agents.pill(a("stopped")))
        assertEquals(Pill.CANT_TELL, Agents.pill(a("idle", running = false).copy(jobRunningUnseen = true)))
        assertEquals(Pill.PROBLEM, Agents.pill(a("working").copy(crashLooping = true)))
        assertEquals(Pill.CANT_TELL, Agents.pill(a("unknown"))); assertEquals(Pill.CANT_TELL, Agents.pill(a("something_new")))
        assertTrue(Agents.quietBlocked(a("blocked")))
        assertFalse(Agents.quietBlocked(a("blocked", needs = true)))
    }

    // MARK: presence (kosmos#7341)

    @Test fun presenceAsTheBoard() {
        assertEquals(Presence.ON, Agents.presence(a("idle"))); assertEquals(Presence.ON, Agents.presence(a("needs_you")))
        assertEquals(Presence.OFF, Agents.presence(a("stopped")))
        assertEquals(Presence.OFF, Agents.presence(a("working", running = false)))
        assertEquals("CONTROL: except while restarting", Presence.ON, Agents.presence(a("restarting", running = false)))
        assertEquals(Presence.UNSURE, Agents.presence(a("idle", trust = true)))
        assertEquals(Presence.UNSURE, Agents.presence(a("idle", running = false, trust = true)))
        assertEquals(Presence.OFF, Agents.presence(a("needs_you", failed = true)))
        assertEquals("CONTROL: only on needs_you", Presence.ON, Agents.presence(a("working", failed = true)))
        assertEquals(Presence.UNSURE, Agents.presence(a("something_new")))
        assertNull(Agents.presenceWords(Presence.OFF, "Not running"))
        assertEquals("not running", Agents.presenceWords(Presence.OFF, "Idle"))
        assertNull(Agents.presenceWords(Presence.UNSURE, "Can't tell"))
    }

    // MARK: the notice bubble (kosmos#7354, #7342)

    @Test fun noticeCountsAsTheMacsTotal() {
        val rows = agents("""{"agents":[{"sessionName":"a","state":"needs_you","dmUnread":2},{"sessionName":"b","state":"idle","dmUnread":3},{"sessionName":"g","state":"needs_you","dmUnread":4,"isGuide":true},{"sessionName":"c","state":"working","dmUnread":null},{"sessionName":"d","state":"idle"},{"sessionName":"e","state":"working","deliveryStall":{"since":"2026-10-27T10:00:00Z"}},{"sessionName":"f","state":"idle","deliveryStall":null}]}""")
        assertEquals(listOf(2, 3, 4, 0, 0, 0, 0), rows.map { it.dmUnread })
        assertEquals("the guide counts nothing; a stall counts one", listOf(3, 3, 0, 0, 0, 1, 0), rows.map { Agents.noticeCount(it) })
        assertEquals(7, rows.sumOf { Agents.noticeCount(it) })
        assertEquals("a negative count is none", 0, Agents.noticeCount(a("idle").copy(dmUnread = -4)))
        assertEquals("3 notifications", Agents.noticeWords(3)); assertEquals("1 notification", Agents.noticeWords(1)); assertNull(Agents.noticeWords(0))
        assertNull(Agents.noticeBubbleText(0)); assertEquals("7", Agents.noticeBubbleText(7))
        assertEquals("99", Agents.noticeBubbleText(99)); assertEquals("99+ (never 9+)", "99+", Agents.noticeBubbleText(100))
    }

    @Test fun rowLabelSaysWhatTheRowShows() {
        val dana = Agent(session = "dana", name = "Dana", role = "Writer", state = "working", dmUnread = 3)
        assertEquals("Dana, Writer, Working, 3 notifications", Agents.rowLabel(dana, stale = false))
        assertEquals("a list not updating says so, and no count", "Dana, Writer, Working, not updating", Agents.rowLabel(dana, stale = true))
        val blocked = Agent(session = "b", name = "Bo", role = null, state = "blocked")
        assertEquals("a quiet blocked agent never says Waiting", "Bo", Agents.rowLabel(blocked, stale = false))
        val off = Agent(session = "o", name = "Oz", role = null, state = "idle", running = false)
        assertEquals("Oz, Not running", Agents.rowLabel(off, stale = false))
    }

    // MARK: the order (keepingOrder, agentOrder)

    @Test fun keepingOrderHoldsRowsStill() {
        fun b(s: String, name: String, state: String, needs: Boolean = false, agent: Boolean = false) =
            Agent(session = s, name = name, role = null, state = state, needsYou = needs, reportedByAgent = agent)
        val shown = listOf(b("w", "Wes", "working"), b("i", "Ivy", "idle"))
        val fresh = listOf(b("i", "Ivy", "needs_you", needs = true, agent = true), b("w", "Wes", "idle"), b("z", "Zed", "working"), b("b", "Bo", "idle"))
        val kept = Agents.keepingOrder(shown, fresh)
        assertEquals("the shown order is kept and new agents join the end, sorted among themselves", listOf("w", "i", "z", "b"), kept.map { it.session })
        assertEquals("while each kept row takes its new state", "needs_you", kept[1].state)
        assertEquals("an agent that is gone is dropped", listOf("i"), Agents.keepingOrder(shown, listOf(b("i", "Ivy", "idle"))).map { it.session })
        val twice = Agents.keepingOrder(shown, listOf(b("w", "Wes", "working"), b("w", "Other", "idle")))
        assertEquals("a session listed twice keeps its first row", listOf("Wes"), twice.map { it.name })
    }

    @Test fun agentOrderIsLastTalkedToThenName() {
        val list = listOf(
            Agent(session = "z", name = "Zed", role = null, state = "idle"),
            Agent(session = "o", name = "Old", role = null, state = "idle", lastTalkedAt = 1_000L),
            Agent(session = "n", name = "New", role = null, state = "idle", lastTalkedAt = 2_000L),
            Agent(session = "a", name = "Ann", role = null, state = "idle"),
        )
        assertEquals("newest talked first, never talked last by name", listOf("n", "o", "a", "z"), Agents.agentOrder(list).map { it.session })
        val newcomers = Agents.keepingOrder(listOf(list[0]), list, Agents.AgentSort.TALKED)
        assertEquals("newcomers in the chosen order after the shown rows", listOf("z", "n", "o", "a"), newcomers.map { it.session })
    }

    // MARK: the Mac's answer, and where a tap goes

    @Test fun sessionEndedAsTheIPhone() {
        assertTrue("a 401 is an ended session", Agents.sessionEnded(401, "application/json"))
        assertTrue("the sign-in page at 200 is an ended session", Agents.sessionEnded(200, "text/html; charset=utf-8"))
        assertFalse("a JSON answer that is not the list is only a miss", Agents.sessionEnded(200, "application/json"))
        assertFalse(Agents.sessionEnded(502, "text/html")); assertFalse(Agents.sessionEnded(302, null))
        assertFalse(Agents.sessionEnded(200, null))
    }

    @Test fun statusRequestCarriesTheMacsSession() {
        val r = Agents.statusRequest("https://studio.kosmosplus.com/", "abc.DEF-1_2")!!
        assertEquals("GET", r.method)
        assertEquals("https://studio.kosmosplus.com/api/status", r.url)
        assertEquals("application/json", r.headers["Accept"])
        assertEquals("the board's own (kosmos#7075)", "same-origin", r.headers["Sec-Fetch-Site"])
        assertEquals("__Host-kosmos_tunnel_session=abc.DEF-1_2", r.headers["Cookie"])
        assertNull("no session, no request", Agents.statusRequest("https://studio.kosmosplus.com/", null))
        assertNull("nothing else rides into the header", Agents.statusRequest("https://studio.kosmosplus.com/", "a; other=1"))
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/avatar", Agents.avatarRequest("https://studio.kosmosplus.com/", "dana", "abc")!!.url)
        assertNull(Agents.avatarRequest("https://studio.kosmosplus.com/", "../x", "abc"))
    }

    @Test fun macCookieFromTheJar() {
        assertEquals("tok", Agents.macCookie("a=1; __Host-kosmos_tunnel_session=tok; b=2"))
        assertNull(Agents.macCookie("a=1"))
        assertNull(Agents.macCookie(null))
        assertNull("an empty value is none", Agents.macCookie("__Host-kosmos_tunnel_session="))
        assertNull("a prefix of the name is not the name", Agents.macCookie("x__Host-kosmos_tunnel_session=tok"))
    }

    @Test fun macOriginAndChatUrl() {
        val host = "login.kosmosplus.com"
        assertEquals("https://studio.kosmosplus.com/", Agents.macOrigin("https://studio.kosmosplus.com/?tab=detail&agent=x#y", host))
        assertNull("the sign-in page is not a Mac", Agents.macOrigin("https://login.kosmosplus.com/", host))
        assertNull(Agents.macOrigin("http://studio.kosmosplus.com/", host))
        assertNull(Agents.macOrigin("https://studio.kosmosplus.com:8443/", host))
        assertNull(Agents.macOrigin("https://evil.example.com/", host))
        assertNull(Agents.macOrigin(null, host))
        assertEquals("https://studio.kosmosplus.com/?tab=detail&agent=dana", Agents.chatUrl("https://studio.kosmosplus.com/", "dana", host))
        assertEquals("a session that is not a plain name opens the board home", "https://studio.kosmosplus.com/", Agents.chatUrl("https://studio.kosmosplus.com/", "Dana&x=1", host))
        assertNull(Agents.chatUrl("https://evil.example.com/", "dana", host))
        assertTrue(Agents.isAgentSession("a" + "b".repeat(63))); assertFalse(Agents.isAgentSession("a".repeat(65)))
        assertFalse(Agents.isAgentSession("-x")); assertFalse(Agents.isAgentSession(""))
    }

    // MARK: pictures

    @Test fun picturesAsFetchPictures() {
        val d = Agent(session = "d", name = "D", role = null, state = "idle", hasAvatar = true, avatarVer = "3")
        assertTrue(Agents.pictureNeedsFetch(d, null))
        assertFalse("no picture, nothing to ask", Agents.pictureNeedsFetch(d.copy(hasAvatar = false), null))
        val got = Agents.pictureAfter(null, "3", 200, "image/png", byteArrayOf(1, 2))
        assertNotNull(got.bytes)
        assertFalse("taken: not asked again at this version", Agents.pictureNeedsFetch(d, got))
        assertTrue("a new version is asked", Agents.pictureNeedsFetch(d.copy(avatarVer = "4"), got))
        assertFalse("a 404 is settled", Agents.pictureNeedsFetch(d, Agents.pictureAfter(null, "3", 404, null, null)))
        val page = Agents.pictureAfter(null, "3", 200, "text/html", byteArrayOf(1))
        assertTrue("the gate's page is not a picture, asked again", Agents.pictureNeedsFetch(d, page))
        val twice = Agents.pictureAfter(page, "3", 502, null, null)
        assertTrue(Agents.pictureNeedsFetch(d, twice))
        val thrice = Agents.pictureAfter(twice, "3", 500, null, null)
        assertFalse("three misses at one version: left until it changes", Agents.pictureNeedsFetch(d, thrice))
        val v4miss = Agents.pictureAfter(got, "4", 500, null, null)
        assertNotNull("an earlier version's picture stays shown", Agents.pictureShown(d, v4miss))
        assertNull("a picture the agent no longer has is not shown", Agents.pictureShown(d.copy(hasAvatar = false), got))
    }

    @Test fun sampleSizeKeepsBothSidesAtTheTarget() {
        assertEquals("a picture already small is decoded whole", 1, Agents.sampleSize(100, 100, 120))
        assertEquals("the long side over the cap halves it, short side or not", 2, Agents.sampleSize(239, 4000, 120))
        assertEquals("CONTROL: under the cap the short side decides", 1, Agents.sampleSize(239, 2048, 120))
        assertEquals("an extreme shape is not decoded at full length", 64, Agents.sampleSize(100_000, 40, 120))
        assertTrue(100_000 / Agents.sampleSize(100_000, 40, 120) <= Agents.pictureMaxSidePx)
        assertEquals(2, Agents.sampleSize(240, 4000, 120))
        assertEquals("a 4032 x 3024 photo for a 120 px circle", 16, Agents.sampleSize(4032, 3024, 120))
        assertEquals("the short side decides", 4, Agents.sampleSize(8000, 480, 120))
        assertEquals("never zero or less", 1, Agents.sampleSize(0, 100, 120))
        assertEquals(1, Agents.sampleSize(500, 500, 0))
    }

    @Test fun aPictureKeepsItsOwnVersionWhileANewerOneFails() {
        val got = Agents.pictureAfter(null, "3", 200, "image/png", byteArrayOf(1))
        assertEquals("3", got.bytesVer)
        val miss = Agents.pictureAfter(got, "4", 500, null, null)
        assertEquals("the shown bytes are still version 3", "3", miss.bytesVer)
        val given = Agents.pictureAfter(Agents.pictureAfter(miss, "4", 500, null, null), "4", 500, null, null)
        assertEquals("settled at 4 after three misses", "4", given.ver)
        assertEquals("still showing version 3's bytes", "3", given.bytesVer)
        assertNull(Agents.pictureAfter(null, "3", 404, null, null).bytesVer)
    }

    // review 2, finding 10: the session the app keeps (Board.sessionCookie, from the gate's Set-Cookie) is the one it
    // sends, and what it would not keep it does not send.
    @Test fun theSessionTheAppKeepsIsTheOneItSends() {
        val mac = "https://studio.kosmosplus.com/"
        val name = "__Host-kosmos_tunnel_session"
        // The gate mints 16 random bytes in base64url without padding (gate.rs mint_entry): 22 characters of this alphabet.
        val alphabet = ('A'..'Z').joinToString("") + ('a'..'z').joinToString("") + ('0'..'9').joinToString("") + "-_"
        val minted = listOf("q3Z-_9aB0cD1eF2gH3iJ4k", alphabet)
        for (v in minted) {
            val kept = Board.sessionCookie(listOf("$name=$v; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"))
            assertNotNull(v, kept)
            val jarPair = kept!!.substringBefore(';')   // CookieManager.getCookie gives back name=value pairs
            assertEquals(v, Agents.macCookie("other=1; $jarPair"))
            assertEquals(jarPair, Agents.statusRequest(mac, v)!!.headers["Cookie"])
        }
        for (bad in listOf("a b", "a\"b", "a=b", "a,b", "a\\b", "caf\u00e9", "")) {
            assertNull("kept: $bad", Board.sessionCookie(listOf("$name=$bad; Path=/")))
            assertNull("sent: $bad", Agents.statusRequest(mac, bad))
            assertEquals(Board.isCookieToken(bad), Agents.macCookie("$name=$bad") != null)
        }
    }

    // review 2, finding 9: a picture over the size cap is settled for its version, not asked for again.
    @Test fun anOversizePictureIsNotAskedForAgain() {
        val d = Agent(session = "d", name = "D", role = null, state = "idle", hasAvatar = true, avatarVer = "3")
        val over = Agents.pictureAfter(null, "3", 200, "image/jpeg", null, oversize = true)
        assertFalse("settled at once", Agents.pictureNeedsFetch(d, over))
        assertEquals(0, over.failures)
        assertTrue("CONTROL: the same answer not over the cap is a miss, asked again",
            Agents.pictureNeedsFetch(d, Agents.pictureAfter(null, "3", 200, "image/jpeg", null)))
        val older = Agents.pictureAfter(null, "2", 200, "image/png", byteArrayOf(1))
        val keptOld = Agents.pictureAfter(older, "3", 200, "image/jpeg", null, oversize = true)
        assertEquals("the older picture stays shown", "2", keptOld.bytesVer)
        assertTrue(Agents.pictureNeedsFetch(d.copy(avatarVer = "4"), keptOld))
    }

    // review 3, finding 15: no answer is not counted (BoardClient.fetchPictures continues past it).
    @Test fun noAnswerIsNotCountedAsAMiss() {
        val d = Agent(session = "d", name = "D", role = null, state = "idle", hasAvatar = true, avatarVer = "3")
        var held: Agents.Picture? = null
        repeat(5) { held = Agents.pictureAfter(held, "3", 0, null, null) }
        assertTrue("five blips: still asked", Agents.pictureNeedsFetch(d, held))
        assertEquals(0, held!!.failures)
        val older = Agents.pictureAfter(null, "2", 200, "image/png", byteArrayOf(1))
        assertSame("a held picture is left as it was", older, Agents.pictureAfter(older, "3", 0, null, null))
        var miss: Agents.Picture? = null
        repeat(3) { miss = Agents.pictureAfter(miss, "3", 500, null, null) }
        assertFalse("CONTROL: three real misses settle it", Agents.pictureNeedsFetch(d, miss))
    }

    @Test fun theAvatarLetterIsAWholeCodePoint() {
        assertEquals("D", io.kosmos.app.agents.firstLetter("dana"))
        assertEquals("\uD83D\uDE80", io.kosmos.app.agents.firstLetter("\uD83D\uDE80 rocket"))
        assertEquals("", io.kosmos.app.agents.firstLetter(""))
        assertEquals("CONTROL: take(1) would have split it", 1, "\uD83D\uDE80".take(1).length)
    }

    /** kosmos#10105: the ask's agentsCurrent is a current list of a Mac's agents, never a stale list or no list. */
    @Test fun theAskSeesAgentsAsCurrentOnlyOverAFreshList() {
        val agents = listOf(Agent(session = "dana", name = "Dana", role = null, state = "working"))
        assertTrue(Agents.agentsCurrent(Agents.Feed(agents = agents, fresh = true)))
        assertFalse("before this run's first read", Agents.agentsCurrent(Agents.Feed(agents = agents, fresh = false)))
        assertFalse("marked not updating", Agents.agentsCurrent(Agents.Feed(agents = agents, fresh = true, unreachable = true)))
        assertFalse("no agents", Agents.agentsCurrent(Agents.Feed(agents = emptyList(), fresh = true)))
        assertFalse("not answering, nothing to show", Agents.agentsCurrent(Agents.Feed(unreachable = true)))
    }

    // kosmos#10334: the chat whose poller the Agents host opens anew when it stops being the open one.
    @Test fun aChatThatStopsBeingTheOpenOneIsOpenedAnew() {
        val a = Agents.OpenChat("mac", "a"); val b = Agents.OpenChat("mac", "b")
        assertEquals("closed", a, io.kosmos.app.agents.chatLeft(a, null))
        assertEquals("another opened", a, io.kosmos.app.agents.chatLeft(a, b))
        assertEquals("still open (a recreation)", null, io.kosmos.app.agents.chatLeft(a, a))
        assertEquals("none was open", null, io.kosmos.app.agents.chatLeft(null, b))
    }

    // MARK: the chat header (kosmos#8046 slice D)

    @Test fun theChatHeaderSaysTheTonesWordInItsColour() {
        fun h(agent: Agent?, lost: Boolean = false) = Agents.chatHeader(agent, lost)
        assertEquals(Agents.ChatHeader("Working", Agents.Tone.WORKING, strong = false, working = true), h(a("working")))
        assertEquals(Agents.ChatHeader("Idle", Agents.Tone.QUIET, strong = false, working = false), h(a("idle")))
        assertEquals("a question asks, strong", Agents.ChatHeader("Question", Agents.Tone.ASKED, strong = true, working = false),
            h(a("needs_you").copy(reportedByAgent = true)))
        assertEquals("not running needs the person, strong", Agents.ChatHeader("Not running", Agents.Tone.NEEDS_YOU, strong = true, working = false),
            h(a("stopped", running = false)))
        assertEquals("gone from the list: the name only", null, h(null))
        assertEquals("the Mac's own tone wins", Agents.Tone.ASKED, h(a("working").copy(macTone = Agents.Tone.ASKED))!!.tone)
        assertEquals("a blocked agent that does not need the person is quiet", Agents.ChatHeader("Waiting", Agents.Tone.QUIET, strong = false, working = false),
            h(a("blocked")))
    }

    @Test fun aNeedsYouToneNeverSaysIdleOrWorking() {
        // The board counts it as needing the person while its state still says working or idle.
        assertEquals("Issue", Agents.toneWord(a("working", needs = true)))
        assertEquals("Issue", Agents.toneWord(a("idle", needs = true)))
        assertEquals("Working", Agents.toneWord(a("working")))
        assertEquals("the list's own word is unchanged", "Working", Agents.statusWord(a("working", needs = true)))
        val red = Agents.chatHeader(a("working", needs = true), lost = false)!!
        assertEquals(Agents.Tone.NEEDS_YOU, red.tone)
        assertEquals("a red agent shows no working line", false, red.working)
    }

    @Test fun aChatNotAnsweringSaysThePlainWordQuietlyAndNoWorkingLine() {
        val h = Agents.chatHeader(a("working", needs = true), lost = true)!!
        assertEquals("the plain status word, not the tone's", "Working", h.word)
        assertEquals(Agents.Tone.QUIET, h.tone)
        assertEquals(false, h.strong)
        assertEquals(false, h.working)
        assertEquals(false, Agents.chatHeader(a("working"), lost = true)!!.working)
    }
}
