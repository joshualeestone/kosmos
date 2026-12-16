package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.BoardJson
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.Rooms.Kind
import io.kosmos.app.board.Rooms.PostResult
import io.kosmos.app.board.Rooms.Project
import io.kosmos.app.board.Rooms.Row
import io.kosmos.app.board.Rooms.Word
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 rooms: the Projects list's and the room's rules, with the iPhone's vectors (ios/LogicTests/room/main.swift
 * "parsing the real route's page", "what is never drawn as something it is not", "merging a re-read newest page", "a
 * re-read after more than a page arrived", "rows above the newest page stay current", "the Projects list", "the status
 * word", "the four orders", "posting"), and the same captured answers (test resources rooms/, copied from
 * ios/LogicTests/room). Bodies are read through BoardJson, the app's own parse (org.json, so Robolectric).
 */
@RunWith(RobolectricTestRunner::class)
class RoomsLogicTest {

    private fun fixture(name: String): Map<String, Any?> =
        BoardJson.parse(javaClass.classLoader!!.getResource("rooms/$name")!!.readText())!!

    private val names = mapOf("cleo" to "Cleo", "eli" to "Eli", "dana" to "Dana", "gus" to "Gus")
    private val page = Rooms.parseRoom(fixture("room-page.json"), names)!!
    private val rows = page.rows

    private fun post(id: String, at: String?, from: String? = "eli", text: String = "x", byPerson: Boolean = false) =
        Row(id, Agents.isoDate(at), Kind.POST, if (byPerson) null else from, byPerson, text)

    // MARK: the room's page

    @Test fun parsesTheRealRoutesPage() {
        assertEquals("every kind, in order, each refusal its own row until drawn",
            listOf(Kind.KOSMOS, Kind.POST, Kind.POST, Kind.POST, Kind.POST, Kind.EXTERNAL, Kind.KOSMOS, Kind.KOSMOS, Kind.KOSMOS, Kind.POST),
            rows.map { it.kind })
        assertTrue("the person's own post carries no sender", rows[1].byPerson && rows[1].from == null)
        assertEquals(listOf("cleo", "cleo", "eli"), listOf(rows[2].from, rows[3].from, rows[4].from))
        assertTrue("an outside agent's message", rows[5].externalAgent && rows[5].from == "Maple")
        assertEquals(Rooms.Refusal("dana", "Dana", null, "it is not on this project", false), rows[6].refusal)
        assertEquals("Dana tried to post here and Kosmos stopped it: It is not on this project.", rows[6].text)
        assertEquals("a valve's own reason", "This went back and forth for a while, so Kosmos stopped it.", rows[8].text)
        assertEquals(0, page.olderCount)
        assertNull("the whole room fit: no older page", page.olderCursor)
        assertEquals("a Kosmos line's identity is the Mac's key, not this page's index", "k|2026-10-22T15:00:00.000Z|0", rows[0].id)
        assertFalse(page.held)
    }

    @Test fun foldsARunOfRefusalsForOneReason() {
        val folded = Rooms.foldRefusals(rows)
        assertEquals(rows.size - 1, folded.size)
        assertEquals("Dana and Gus tried to post here and Kosmos stopped them: It is not on this project.", folded[6].text)
        assertEquals("the line takes the run's last time", rows[7].at, folded[6].at)
        fun with(i: Int, r: Rooms.Refusal) = rows.toMutableList().also { it[i] = it[i].copy(refusal = r) }
        assertEquals("CONTROL: different reasons stay two lines", rows.size,
            Rooms.foldRefusals(with(7, Rooms.Refusal("gus", "Gus", null, "quiet hours", false))).size)
        assertEquals("a refusal that says what was tried keeps its own line", rows.size,
            Rooms.foldRefusals(with(7, Rooms.Refusal("gus", "Gus", "react", "it is not on this project", false))).size)
        assertEquals("an addable refusal keeps its own line", rows.size,
            Rooms.foldRefusals(with(6, rows[6].refusal!!.copy(addable = true))).size)
        assertEquals("one agent held twice is not a group", rows.size,
            Rooms.foldRefusals(with(7, Rooms.Refusal("dana", "Dana", null, "it is not on this project", false))).size)
        assertEquals("Dana tried to post here and Kosmos stopped it: No reason was recorded.", Rooms.refusedLine(listOf("Dana"), null, null))
    }

    @Test fun neverDrawsWhatItDoesNotKnow() {
        val odd = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"reopen","at":"2026-10-22T15:00:00.000Z"},{"kind":"post","at":"2026-10-22T15:01:00.000Z"},{"kind":"note","text":"","at":"2026-10-22T15:02:00.000Z"}],"olderCount":3,"olderCursor":"2026-10-22T15:00:00.000Z|0"}"""))!!
        assertTrue("an unknown kind, a post with no id or text, and an empty note are left out", odd.rows.isEmpty())
        assertEquals(3, odd.olderCount)
        assertEquals("the cursor is the Mac's, echoed as given", "2026-10-22T15:00:00.000Z|0", odd.olderCursor)
        assertNull(Rooms.parseRoom(null))
        assertNull(Rooms.parseRoom(BoardJson.parse("""{"error":"x"}""")))
        val strict = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"post","id":"m1","text":"a","operator":1,"from":"eli"}]}"""))!!
        assertFalse("operator counts only as a real true, as the iPhone's isTrue", strict.rows[0].byPerson)
    }

    @Test fun mergesAReReadNewestPage() {
        val before = rows.take(5)
        val newer = rows.takeLast(7).map { if (it.id == "m4") it.copy(text = "edited") else it }
        val merged = Rooms.merge(before, newer)
        assertEquals("kept once, new ones added, in time order", rows.map { it.id }, merged.map { it.id })
        assertEquals("a row seen again takes its newer reading", "edited", merged.first { it.id == "m4" }.text)
        assertEquals("re-reading the same page adds nothing", rows.size, Rooms.merge(rows, rows).size)
        val late = post("m9", "2026-10-22T15:02:30.000Z", from = "dana")
        assertEquals("a post written late lands in its time place", 3, Rooms.merge(rows, listOf(late)).map { it.id }.indexOf("m9"))
        val whole = post("m60", "2026-10-22T15:02:00Z")
        val half = post("m61", "2026-10-22T15:02:00.500Z")
        assertEquals("a time without milliseconds sorts by when it was", listOf("m60", "m61"), Rooms.merge(listOf(half), listOf(whole)).map { it.id })
        val split = Rooms.foldRefusals(Rooms.merge(rows.takeLast(3), rows)).filter { it.refusal != null }.map { it.text }
        assertEquals("a run split across pages is one line",
            listOf("Dana and Gus tried to post here and Kosmos stopped them: It is not on this project."), split)
    }

    @Test fun aReReadAfterMoreThanAPageArrived() {
        val away = Rooms.Page(listOf(post("m80", "2026-10-22T17:00:00.000Z")), 60, "2026-10-22T16:00:00.000Z|0", false, null)
        val (gapRows, gapOlder) = Rooms.refresh(rows, Rooms.Older(0, null), away)
        assertEquals("a page sharing no row replaces what is shown", listOf("m80"), gapRows.map { it.id })
        assertEquals(Rooms.Older(60, "2026-10-22T16:00:00.000Z|0"), gapOlder)
        val overlap = Rooms.Page(rows.takeLast(3), 7, "c-new", false, null)
        val (keptRows, keptOlder) = Rooms.refresh(rows, Rooms.Older(2, "c-old"), overlap)
        assertEquals("CONTROL: an overlapping page merges", rows.size, keptRows.size)
        assertEquals("and the older cursor stays", "c-old", keptOlder.cursor)
        assertEquals("a first read takes the page's cursor", "2026-10-22T16:00:00.000Z|0", Rooms.refresh(null, null, away).second.cursor)
    }

    // MARK: kosmos#10664, a row the newest page no longer carries goes from an open room

    private fun minute(m: Int) = "2026-10-22T15:%02d:00.000Z".format(m)
    private fun timed(id: String, at: String?) = post(id, at).copy(atRaw = at)
    private fun ms(vararg n: Int) = n.map { timed("m$it", minute(it)) }
    private fun newest(rows: List<Row>, older: Int, partial: Boolean = false) =
        Rooms.Page(rows, older, if (older > 0) "c" else null, false, partial = partial)
    private fun reread(shown: List<Row>, page: Rooms.Page) = Rooms.refresh(shown, Rooms.Older(0, null), page).first.map { it.id }

    @Test fun thePlaceAfterARefusedOneIsInTheMacsOrder() {
        fun at(vararg places: String?) = places.mapIndexed { i, p -> timed("r$i", minute(1)).copy(place = p) }
        val t = "2026-10-22T15:00:01"
        assertEquals("a later time, and the number as a number: 9 before 10", "$t.500Z|9",
            Rooms.placeAfter(at("$t.000Z|3", "$t.900Z|0", "$t.500Z|10", "$t.500Z|9"), "$t.000Z|2"))
        assertNull("never a higher number at the refused time", Rooms.placeAfter(at("$t.000Z|3"), "$t.000Z|2"))
        assertEquals("the time as text: .300Z is before Z", "${t}Z|0", Rooms.placeAfter(at("${t}Z|0"), "$t.300Z|0"))
        assertNull("so the other way round there is none", Rooms.placeAfter(at("$t.300Z|0"), "${t}Z|0"))
        assertNull("the refused place itself is not after it", Rooms.placeAfter(at("$t.000Z|1"), "$t.000Z|1"))
        assertNull("rows with no place, or a malformed one", Rooms.placeAfter(at(null, "x", "$t.900Z|", "$t.900Z|1234567", "yesterday|0"), "$t.000Z|1"))
        assertNull("a refused place this cannot compare", Rooms.placeAfter(at("$t.000Z|1"), "yesterday|0"))
    }

    @Test fun aLostPlaceIsTakenFromAReadableNewestPageOnly() {
        val shown = ms(1, 2, 3, 4)
        val old = Rooms.Older(7, "old")
        fun place(lost: Boolean, partial: Boolean) = Rooms.refresh(shown, old, newest(ms(3, 4), 2, partial), lost).second
        assertEquals(Rooms.Older(2, "c"), place(lost = true, partial = false))
        assertEquals("not lost: the older place stays", old, place(lost = false, partial = false))
        assertEquals("a page the Mac could not read whole is not trusted for it", old, place(lost = true, partial = true))
    }

    @Test fun aRowTheNewestPageLacksGoes() {
        val shown = ms(1, 2, 3, 4, 5, 6)
        assertEquals("inside the page's span but absent goes (m4, and m6 the newest); older rows stay",
            listOf("m1", "m2", "m3", "m5"), reread(shown, newest(ms(3, 5), 2)))
        assertEquals("CONTROL: a page carrying every row from its start drops nothing", shown.map { it.id }, reread(shown, newest(ms(3, 4, 5, 6), 2)))
        assertEquals("at the live start the page is the whole room: an absent first row goes", listOf("m2", "m3"), reread(ms(1, 2, 3), newest(ms(2, 3), 0)))
        assertEquals("the last post deleted empties the room; a row with no time stays", listOf("mz"),
            reread(ms(1, 2) + timed("mz", null), newest(emptyList(), 0)))
        val note = Row("k|${minute(4)}|0", Agents.isoDate(minute(4)), Kind.KOSMOS, null, false, "Dana joined", atRaw = minute(4))
        assertEquals("a Kosmos line goes like a post", listOf("m3"), reread(ms(3) + note, newest(ms(3), 2)))
    }

    @Test fun whatTheNewestPageCannotSpeakForStays() {
        assertEquals("a row at the edge's own time", listOf("m3", "t3"), reread(ms(3, 4) + timed("t3", minute(3)), newest(ms(3), 2)))
        assertEquals("a row with no time", listOf("m3", "mz"), reread(ms(3, 4) + timed("mz", null), newest(ms(3), 2)))
        val offset = timed("o1", "2026-10-22T16:30:00+01:00")
        assertEquals("a time not in Z; the Z row past the edge goes", listOf("m3", "o1"), reread(ms(3, 4) + offset, newest(ms(3), 2)))
        assertEquals("at the live start the page is the whole room, so a time in any form goes", listOf("m3"),
            reread(ms(3) + offset, newest(ms(3), 0)))
        assertEquals("an edge not in Z places nothing", listOf("m4"), Rooms.withoutGone(ms(4), newest(listOf(offset), 2)).map { it.id })
        assertEquals("a paged page with no timed row", 2, Rooms.withoutGone(ms(1, 2), newest(listOf(timed("mz", null)), 4)).size)
        assertEquals("a paged page with nothing this build draws", 2, Rooms.withoutGone(ms(1, 2), newest(emptyList(), 4)).size)
        assertEquals("a read that could not read all of the room", 3, Rooms.withoutGone(ms(1, 2, 3), newest(ms(3), 0, partial = true)).size)
        assertEquals("CONTROL: the same page read whole takes two", 1, Rooms.withoutGone(ms(1, 2, 3), newest(ms(3), 0)).size)
    }

    @Test fun theEarlierPagesPlaceNeverNamesARowThatWent() {
        fun place(shown: List<Row>, page: Rooms.Page) = Rooms.refresh(shown, Rooms.Older(1, "${minute(2)}|0"), page).second
        val none = Rooms.Older(0, null)
        assertEquals("the oldest loaded row (the one the cursor names) deleted, the page now the whole room", none,
            place(ms(2, 3, 4), newest(ms(1, 3, 4), 0)))
        assertEquals("every post deleted: an empty room has no earlier page", none, place(ms(2, 3), newest(emptyList(), 0)))
        assertEquals("deleted with more before it: the page's own place", Rooms.Older(7, "c"), place(ms(2, 3, 4), newest(ms(1, 3, 4), 7)))
        val kept = Rooms.Older(1, "${minute(2)}|0")
        assertEquals("CONTROL: an earlier page's row is still shown, so its place stays", kept, place(ms(2, 3, 4, 5), newest(ms(4), 2)))
        assertEquals("CONTROL: nothing went", kept, place(ms(2, 3), newest(ms(2, 3, 4), 1)))
        assertEquals("a read that could not read all of the room says nothing of it", kept, place(ms(2, 3), newest(ms(3), 0, partial = true)))
        assertEquals("nor does a paged page with nothing this build draws", kept, place(ms(2, 3), newest(emptyList(), 4)))
        val state = Rooms.RoomState("spring", rows = ms(2), older = kept, olderFailed = true)
        val emptied = Rooms.roomAfterRead(state, 1, io.kosmos.app.board.BoardReply(200,
            mapOf("ok" to true, "rows" to emptyList<Any>(), "olderCount" to 0, "olderCursor" to null), contentType = "application/json"), emptyMap(), 0L)
        assertTrue("the emptied room says it is empty", Rooms.roomEmpty(emptied, Rooms.drawn(emptied)))
        assertFalse("and drops the Try again for a place that is gone", emptied.olderFailed)
    }

    @Test fun theEdgeIsTheMacsTextOrderNotTheParsedTime() {
        // As text "...:03:00Z" sorts after "...:03:00.300Z", though it is the earlier time.
        val s1 = timed("s1", "2026-10-22T15:03:00.300Z")
        val s2 = timed("s2", "2026-10-22T15:03:00Z")
        val s3 = timed("s3", "2026-10-22T15:03:01.000Z")
        assertTrue("premise: s1 is dated after the edge", s1.at!! > s2.at!!)
        assertEquals("s1 sorts before the edge and stays; s3 goes", listOf("s1", "s2"), Rooms.withoutGone(listOf(s1, s2, s3), newest(listOf(s2), 3)).map { it.id })
        assertTrue(Rooms.isoZ("2026-10-22T15:03:00Z") && Rooms.isoZ("2026-10-22T15:03:00.300Z"))
        for (odd in listOf("2026-10-22t15:03:00Z", "+12026-10-22T15:03:00Z", "2026-10-22T15:03:00+01:00", "2026-10-22T15:03:00.3Z", "2026-10-22T15:03:0\u0663Z", ""))
            assertFalse("not compared: $odd", Rooms.isoZ(odd))
    }

    @Test fun everyKindOfRowKeepsTheMacsTime() {
        val at = minute(1)
        val bodies = listOf("""{"kind":"post","id":"m1","text":"a","at":"$at"}""", """{"kind":"external","id":"e1","text":"a","at":"$at"}""",
            """{"kind":"note","text":"a","at":"$at"}""", """{"kind":"valve","at":"$at"}""", """{"kind":"refused","from":"dana","at":"$at"}""")
        val page = Rooms.parseRoom(BoardJson.parse("""{"rows":[${bodies.joinToString(",")}],"olderCount":0}"""))!!
        assertEquals(5, page.rows.size)
        assertTrue(page.rows.all { it.atRaw == at })
        assertTrue("and each goes once the whole room lacks it", reread(page.rows, newest(emptyList(), 0)).isEmpty())
    }

    @Test fun everyKindOfRowKeepsItsPlace() {
        val at = minute(1)
        val bodies = listOf("\"kind\":\"post\",\"id\":\"m1\",\"text\":\"a\"", "\"kind\":\"external\",\"id\":\"e1\",\"text\":\"a\"",
            "\"kind\":\"note\",\"text\":\"a\"", "\"kind\":\"valve\"", "\"kind\":\"refused\",\"from\":\"dana\"")
            .mapIndexed { i, b -> """{$b,"at":"$at","key":"$at|$i"}""" }
        val page = Rooms.parseRoom(BoardJson.parse("""{"rows":[${bodies.joinToString(",")}],"olderCount":0}"""))!!
        assertEquals((0..4).map { "$at|$it" }, page.rows.map { it.place })
    }

    @Test fun theListFollowsAnArrivalNeverADeletion() {
        val mine = post("m3", minute(3), byPerson = true)
        val theirs = post("m4", minute(4))
        val had = setOf("m1", "m2", "m3", "m4")
        assertFalse("m4 deleted, the person's own m3 is newest again: a reader further up stays put", Rooms.followsNewest("m4", had, mine, "m1"))
        assertTrue("CONTROL: their own post arriving is followed from anywhere", Rooms.followsNewest("m2", setOf("m1", "m2"), mine, "m1"))
        assertTrue("another's post is followed from the foot", Rooms.followsNewest("m3", setOf("m3"), theirs, "m3"))
        assertFalse("and not from further up", Rooms.followsNewest("m3", setOf("m1", "m3"), theirs, "m1"))
        assertTrue("the first rows of a room", Rooms.followsNewest(null, emptySet(), theirs, null))
        assertFalse("nothing changed at the end", Rooms.followsNewest("m4", had, theirs, "m4"))
        assertFalse("an emptied room", Rooms.followsNewest("m4", had, null, null))
    }

    @Test fun rowsAboveTheNewestPageStayCurrent() {
        val silentPage = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"post","id":"m3","text":"x","at":"2026-10-22T15:03:00.000Z"},{"kind":"post","id":"m4","text":"y","at":"2026-10-22T15:04:00.000Z"}],"unanswered":{},"olderCount":2,"olderCursor":"c"}"""), names)!!
        val waiting = post("m1", "2026-10-22T15:01:00.000Z", byPerson = true).copy(unanswered = listOf("Dana"))
        val m3 = silentPage.rows[0]
        assertEquals("loses its silence line once the room-wide map says Dana answered", emptyList<String>(),
            Rooms.refresh(listOf(waiting, m3), Rooms.Older(2, "c"), silentPage).first.first { it.id == "m1" }.unanswered)
        val noMap = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"post","id":"m3","text":"x","at":"2026-10-22T15:03:00.000Z"}],"olderCount":2,"olderCursor":"c"}"""))!!
        assertNull("premise: no map sent", noMap.silent)
        assertEquals("CONTROL: a Mac that sends no map leaves the line", listOf("Dana"),
            Rooms.refresh(listOf(waiting, m3), Rooms.Older(2, "c"), noMap).first.first { it.id == "m1" }.unanswered)
        val named = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"post","id":"m7","text":"@dana @eli?","operator":true,"at":"2026-10-22T15:03:00.000Z"}],"unanswered":{"m7":["dana","eli"]}}"""), names)!!
        assertEquals("the silence names are shown names", listOf("Dana", "Eli"), named.rows[0].unanswered)
        assertEquals("Dana has not answered here yet. Eli has not answered here yet.", Rooms.silenceLine(named.rows[0]))
    }

    @Test fun anEarlierPageGoesAbove() {
        val earlier = Rooms.Page(listOf(post("m0", "2026-10-22T14:00:00.000Z")), 0, null, false, null)
        val (all, older) = Rooms.addOlder(rows, earlier)
        assertEquals("m0", all.first().id)
        assertEquals(rows.size + 1, all.size)
        assertEquals("the start of the room: no cursor left", Rooms.Older(0, null), older)
    }

    @Test fun aRowReadAgainWithAnEarlierPageTakesTheNewReading() {
        val m1 = post("m1", "2026-10-22T14:01:00.000Z")
        val m2 = post("m2", "2026-10-22T14:02:00.000Z")
        val again = m1.copy(replacedBy = "m2")
        val (all, _) = Rooms.addOlder(listOf(m1, m2), Rooms.Page(listOf(post("m0", "2026-10-22T14:00:00.000Z"), again), 0, null, false, null))
        assertEquals("each once, in order", listOf("m0", "m1", "m2"), all.map { it.id })
        assertEquals("a post replaced since it was first read gets its mark", "m2", all[1].replacedBy)
        assertEquals("CONTROL: a row the page does not carry is left", m2, all[2])
    }

    @Test fun rowsOfOneTimeKeepTheirOrderAcrossThePagesEdge() {
        val t = "2026-10-22T14:00:00.000Z"
        val later = post("m9", "2026-10-22T14:09:00.000Z")
        fun ids(shown: List<Row>, page: List<Row>) = Rooms.addOlder(shown, Rooms.Page(page, 0, null, false, null)).first
        val m2 = post("m2", t)
        val cut = ids(listOf(m2, post("m3", t), later), listOf(post("m0", t), post("m1", t), m2.copy(replacedBy = "m9"), post("m3", t)))
        assertEquals("the earlier rows of that time go above", listOf("m0", "m1", "m2", "m3", "m9"), cut.map { it.id })
        assertEquals("and the one read again is the new reading", "m9", cut[2].replacedBy)
        assertEquals("a shown row gone from the board stays where it was", listOf("m0", "m1", "m2", "m3", "m9"),
            ids(listOf(m2, post("m3", t), later), listOf(post("m0", t), post("m1", t), post("m3", t))).map { it.id })
        assertEquals("a row that landed at that time since goes where the page has it", listOf("m1", "m2", "m4", "m9"),
            ids(listOf(m2, later), listOf(post("m1", t), m2, post("m4", t))).map { it.id })
    }

    @Test fun runsAndSenders() {
        assertTrue("Cleo's first post starts her run", Rooms.startsRun(rows, 2))
        assertFalse("her second post continues it", Rooms.startsRun(rows, 3))
        assertTrue("Eli right after Cleo is a run of his own", Rooms.startsRun(rows, 4))
        assertEquals(listOf("Kosmos", "You", "Cleo", "Maple"), listOf(0, 1, 2, 5).map { Rooms.senderName(rows[it], names) })
        assertTrue("every Kosmos line stands alone", Rooms.startsRun(listOf(rows[6], rows[7]), 1))
    }

    // MARK: the requests

    @Test fun requestsCarryTheMacSessionAsTheAgentsListDoes() {
        val mac = "https://studio.kosmosplus.com/"
        val status = Agents.statusRequest(mac, "abc123")!!
        val projects = Rooms.projectsRequest(mac, "abc123")!!
        assertEquals("the same headers as the Agents list (kept together on purpose)", status.headers, projects.headers)
        assertEquals("https://studio.kosmosplus.com/api/projects", projects.url)
        assertEquals("https://studio.kosmosplus.com/api/project/spring-catalogue/room?n=50&archive=0",
            Rooms.roomRequest(mac, "spring-catalogue", "abc123")!!.url)
        assertEquals("the cursor echoed, encoded", "https://studio.kosmosplus.com/api/project/p/room?n=50&archive=0&cursor=2026-10-22T15%3A00%3A00.000Z%7C0",
            Rooms.roomRequest(mac, "p", "abc123", "2026-10-22T15:00:00.000Z|0")!!.url)
        assertNull("no session: nothing sent", Rooms.projectsRequest(mac, null))
        assertNull("a cookie that is not a plain token: nothing sent", Rooms.projectsRequest(mac, "a;b"))
        assertNull("not a project id: nothing sent", Rooms.roomRequest(mac, "../status", "abc123"))
        assertNull(Rooms.roomRequest(mac, "Spring", "abc123"))
    }

    @Test fun postingRequestAndAnswer() {
        val mac = "https://studio.kosmosplus.com"
        val r = Rooms.postRequest(mac, "spring-catalogue", "  @dana how are pages 9 to 12?  ", "abc123")!!
        assertEquals("POST", r.method)
        assertEquals("https://studio.kosmosplus.com/api/project/spring-catalogue/room", r.url)
        assertEquals(mapOf("text" to "@dana how are pages 9 to 12?"), r.body)
        assertNull("nothing to post", Rooms.postRequest(mac, "p", "   ", "abc123"))
        assertNull("over the board's limit", Rooms.postRequest(mac, "p", "a".repeat(10_001), "abc123"))
        assertNotNull("at the limit", Rooms.postRequest(mac, "p", "a".repeat(10_000), "abc123"))
        fun answer(status: Int, json: String?) = Rooms.postResult(status, json?.let { BoardJson.parse(it) })
        assertEquals(PostResult.Posted(null), answer(200, """{"delivery":{"state":"placed","outcomes":{"dana":"placed"}}}"""))
        assertEquals(PostResult.Posted("@da matched Dana and Dawn, so neither got it as a request."),
            answer(200, """{"delivery":{"state":"placed","outcomes":{},"ambiguousNote":"@da matched Dana and Dawn, so neither got it as a request."}}"""))
        assertEquals(PostResult.Refused("There is no project by that name, so there is no room to post into."),
            answer(200, """{"delivery":{"state":"could_not","because":"there is no project by that name, so there is no room to post into"}}"""))
        assertEquals(PostResult.Refused("That is not a name we can read."), answer(400, """{"error":"that is not a name we can read"}"""))
        assertEquals(PostResult.Unsure, answer(502, null))
        assertEquals("a 2xx with no delivery state may have been kept: unsure, never Not posted", PostResult.Unsure, answer(200, """{"ok":true}"""))
        assertEquals(PostResult.Unsure, answer(0, null))
        assertEquals("a server error WITH its own sentence is a refusal", PostResult.Refused("The board is restarting."),
            answer(503, """{"error":"the board is restarting"}"""))
        assertEquals("Not posted. It is quiet hours.", Rooms.postLine(PostResult.Refused("It is quiet hours.")))
        assertEquals("Not confirmed. We could not tell whether it was posted.", Rooms.postLine(PostResult.Unsure))
        assertNull(Rooms.postLine(PostResult.Posted(null)))
    }

    // MARK: the Projects list

    @Test fun parsesTheRealProjectsList() {
        val list = Rooms.parseProjects(fixture("projects.json"))!!
        assertEquals(4, list.projects.size)
        assertFalse(list.agentsUnreadable)
        val shown = Rooms.shown(list)
        assertEquals("open ones newest first", listOf("Website", "Cover shoot", "Spring catalogue"), shown.open.map { it.name })
        assertEquals("the archived project apart", listOf("Old launch"), shown.archived.map { it.name })
        assertEquals(Word.PAUSED, Rooms.word(list.projects.first { it.name == "Website" }, false))
        assertNull("nothing running: no word at all", Rooms.word(list.projects.first { it.name == "Spring catalogue" }, false))
        assertEquals("The print catalogue for March.", list.projects.first { it.name == "Spring catalogue" }.description)
        assertNull(Rooms.parseProjects(BoardJson.parse("""{"error":"x"}""")))
        val dropped = Rooms.parseProjects(BoardJson.parse("""{"projects":[{"id":"Bad Id","name":"A"},{"id":"ok","name":""},{"id":"fine","name":"Fine"}]}"""))!!
        assertEquals("a row with a bad id or no name is dropped", listOf("fine"), dropped.projects.map { it.id })
    }

    private fun p(needs: Int = 0, q: Int = 0, working: Int = 0, restarting: Int = 0, paused: Boolean = false, archived: Boolean = false,
                  held: Int = 0, heldQ: Int = 0, built: Int = 0, name: String = "P", created: String? = null) =
        Project(id = name.lowercase(), name = name, archived = archived, paused = paused, createdAt = Agents.isoDate(created),
            needsYou = needs, needsYouQuestions = q, heldForYou = held, needsYouHeld = heldQ, builtWaiting = built,
            working = working, restarting = restarting)

    @Test fun theStatusWordAsTheBoardRanksIt() {
        assertEquals(Word.QUESTION, Rooms.word(p(2, q = 2, working = 1), false))
        assertEquals(Word.ISSUE, Rooms.word(p(2, q = 1, working = 1), false))
        assertEquals(Word.PAUSED, Rooms.word(p(working = 1, paused = true), false))
        assertEquals("a hold for you: Question, above Paused", Word.QUESTION, Rooms.word(p(working = 1, paused = true, held = 1), false))
        assertEquals("and with the agents unreadable", Word.QUESTION, Rooms.word(p(working = 1, held = 1), true))
        assertEquals("a member's Issue outranks it", Word.ISSUE, Rooms.word(p(1, q = 0, working = 1, held = 1), false))
        assertEquals(Word.QUESTION_HELD, Rooms.word(p(2, q = 2, working = 1, heldQ = 2), false))
        assertEquals("one of two held is the plain Question", Word.QUESTION, Rooms.word(p(2, q = 2, working = 1, heldQ = 1), false))
        assertEquals(Word.ISSUE, Rooms.word(p(2, q = 1, working = 1, heldQ = 2), false))
        assertNull("agents unreadable: no word", Rooms.word(p(2, q = 2, working = 1, heldQ = 2), true))
        assertEquals("a task held for you keeps the plain Question", Word.QUESTION, Rooms.word(p(2, q = 2, working = 1, heldQ = 2, held = 1), false))
        assertEquals(Word.WORKING, Rooms.word(p(working = 1, restarting = 1), false))
        assertEquals(Word.RESTARTING, Rooms.word(p(restarting = 1), false))
        assertEquals(Word.BUILT_WAITING, Rooms.word(p(built = 2), false))
        assertEquals("Built but waiting", Word.BUILT_WAITING.text)
        assertEquals(Word.BUILT_WAITING, Rooms.word(p(built = 2), true))
        assertEquals(Word.WORKING, Rooms.word(p(working = 1, built = 2), false))
        assertEquals(Word.PAUSED, Rooms.word(p(working = 1, paused = true), true))
        assertNull("an archived paused project says nothing", Rooms.word(p(paused = true, archived = true), false))
        val held = Rooms.parseProjects(BoardJson.parse("""{"projects":[{"id":"h","name":"H","summary":{"needsYou":1,"needsYouQuestions":1,"needsYouHeld":1}},{"id":"o","name":"O","summary":{"needsYou":1,"needsYouQuestions":1}},{"id":"t","name":"T","summary":{"needsYou":1,"needsYouQuestions":1,"needsYouHeld":true}}]}"""))!!
        assertEquals("a non-number reads as absent", listOf(Word.QUESTION_HELD, Word.QUESTION, Word.QUESTION), held.projects.map { Rooms.word(it, false) })
        assertEquals(listOf(null, null, "7", "99+"), listOf(null, 0, 7, 150).map { Rooms.unreadBubble(it) })
    }

    @Test fun newestFirstWithUndatedLast() {
        val a = p(name = "beta", created = "2026-10-01T00:00:00.000Z")
        val b = p(name = "Alpha", created = "2026-10-03T00:00:00.000Z")
        val c = p(name = "gamma")
        val d = p(name = "delta")
        assertEquals(listOf("Alpha", "beta", "gamma", "delta"), Rooms.newestFirst(listOf(a, c, b, d)).map { it.name })
    }

    @Test fun quietAndMembers() {
        val list = Rooms.parseProjects(BoardJson.parse("""{"projects":[{"id":"a","name":"A","notify":"muted","agents":[{"sessionName":"eli","name":"Eli"},{"sessionName":"dana"},{"name":"no key"}]},{"id":"b","name":"B","notify":"all"}]}"""))!!
        assertTrue(list.projects[0].quiet)
        assertFalse(list.projects[1].quiet)
        assertEquals("a member with no name is shown by its session", mapOf("eli" to "Eli", "dana" to "dana"), list.projects[0].members)
    }

    @Test fun sentenceAsTheIPhone() {
        assertEquals("It is quiet hours.", Rooms.sentence("  it is quiet hours "))
        assertEquals("Done!", Rooms.sentence("done!"))
        assertEquals("", Rooms.sentence(null))
        assertEquals("a leading emoji is never split in half", "🔥 done.", Rooms.sentence("🔥 done"))
        assertEquals("Élan.", Rooms.sentence("élan"))
    }

    @Test fun theBoardPageForWhatThisScreenDoesNotDo() {
        val mac = "https://studio.kosmosplus.com/"
        val host = "login.kosmosplus.com"
        assertEquals("the board's Projects page", "https://studio.kosmosplus.com/?tab=projects", Rooms.boardPage(mac, host))
        assertEquals("one room on it, as the iPhone's openBoardPage", "https://studio.kosmosplus.com/?tab=projects&project=spring-catalogue",
            Rooms.boardPage(mac, host, "spring-catalogue"))
        assertNull("not a project id: nothing opened", Rooms.boardPage(mac, host, "a&tab=x"))
        assertNull("not a Mac's address: nothing opened", Rooms.boardPage("https://example.com/", host))
    }

    @Test fun anIdGivenTwiceIsOneRow() {
        val twice = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"post","id":"m1","text":"a","at":"2026-10-22T15:01:00.000Z"},{"kind":"post","id":"m2","text":"b","at":"2026-10-22T15:02:00.000Z"},{"kind":"post","id":"m1","text":"a2","at":"2026-10-22T15:01:00.000Z"}]}"""))!!
        assertEquals("one row per id, in place, with its last reading", listOf("m1" to "a2", "m2" to "b"), twice.rows.map { it.id to it.text })
        // The dedupe is parseRoom's alone (refresh takes a first read as given): this checks it on the path the room
        // loop takes, so a read through roomAfterRead never hands the list two rows with one key.
        val read = Rooms.roomAfterRead(Rooms.RoomState("spring"), 1, io.kosmos.app.board.BoardReply(200,
            BoardJson.parse("""{"rows":[{"kind":"post","id":"m1","text":"a","at":"2026-10-22T15:01:00.000Z"},{"kind":"post","id":"m1","text":"a2","at":"2026-10-22T15:01:00.000Z"}]}"""),
            contentType = "application/json"), emptyMap(), 0L)
        assertEquals("one key per row, as the room's list needs", listOf("m1"), Rooms.drawn(read).map { it.id })
        val projects = Rooms.parseProjects(BoardJson.parse("""{"projects":[{"id":"a","name":"A"},{"id":"a","name":"A again"}]}"""))!!
        assertEquals(listOf("A again"), projects.projects.map { it.name })
    }

    @Test fun aPostReadAloudIsOneSentence() {
        assertEquals("Cleo. Kick-off: the catalogue goes to print on the 3rd. 3:02 PM", Rooms.spoken(rows[2], "Cleo", "3:02 PM"))
        assertEquals("Maple, external agent. Our side has the photos.", Rooms.spoken(rows[5], "Maple", null))
        val waiting = rows[1].copy(unanswered = listOf("Dana"))
        assertEquals("You. @cleo kick it off please. Dana has not answered here yet.", Rooms.spoken(waiting, "You", null))
    }

    @Test fun aBlankPostReadAloudNeverThrows() {
        val blank = rows[1].copy(text = "", unanswered = emptyList())
        assertEquals("no name, no words: it still says where to see it", Rooms.moreOnBoard, Rooms.spoken(blank, "", null))
    }

    @Test fun aPostWithNoWordsSaysWhereToSeeIt() {
        val bare = rows[2].copy(text = "")
        assertEquals(Rooms.moreOnBoard, Rooms.shownText(bare))
        assertEquals("Cleo. " + Rooms.moreOnBoard, Rooms.spoken(bare, "Cleo", null))
        assertEquals("words of its own are shown as they are", rows[2].text, Rooms.shownText(rows[2]))
    }

    @Test fun aKeylessKosmosLineKeepsItsIdAsNewPostsArrive() {
        val note = """{"kind":"note","at":"2026-10-22T15:00:00.000Z","text":"Cleo joined."}"""
        val post = """{"kind":"post","id":"m9","at":"2026-10-22T15:05:00.000Z","from":"cleo","text":"hi"}"""
        val first = Rooms.parseRoom(BoardJson.parse("""{"rows":[$note]}"""))!!.rows.single()
        val later = Rooms.parseRoom(BoardJson.parse("""{"rows":[$post,$note]}"""))!!.rows.first { it.kind == Kind.KOSMOS }
        assertEquals("one note, one id, whatever its place on the page", first.id, later.id)
        val other = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"note","at":"2026-10-22T15:00:00.000Z","text":"Eli joined."}]}"""))!!.rows.single()
        assertFalse("control: another note at the same time is another row", first.id == other.id)
    }

    @Test fun aPostThatCouldNotBeToldIsFoundByItsOwnWordsOnly() {
        val mine = Row("m7", 2_000L, Kind.POST, null, true, "  see   you\nthere ")
        assertTrue("the same words, spaced otherwise", Rooms.settled("see you there", emptySet(), 1_000L, listOf(mine)))
        assertFalse("a post of theirs from before", Rooms.settled("see you there", setOf("m7"), 1_000L, listOf(mine)))
        assertFalse("older than the room was when it left", Rooms.settled("see you there", emptySet(), 3_000L, listOf(mine)))
        assertFalse("an agent's post with the same words", Rooms.settled("see you there", emptySet(), 1_000L, listOf(mine.copy(byPerson = false, from = "eli"))))
        assertFalse("other words", Rooms.settled("see you later", emptySet(), 1_000L, listOf(mine)))
    }

    @Test fun eachPostOnItsWayIsSettledByARowOfItsOwn() {
        val one = Rooms.Pending("p1", "hello", after = 1_000L)
        val two = Rooms.Pending("p2", "hello", after = 1_000L)
        val other = Rooms.Pending("p3", "bye", after = 1_000L)
        val m8 = Row("m8", 2_000L, Kind.POST, null, true, "hello")
        val m9 = Row("m9", 3_000L, Kind.POST, null, true, "hello")
        assertEquals("one row with the words settles one post, the first, which takes it", mapOf("p1" to "m8"), Rooms.settledPosts(listOf(one, two, other), listOf(m8)))
        assertEquals("two rows settle both", setOf("p1", "p2"), Rooms.settledPosts(listOf(one, two, other), listOf(m8, m9)).keys)
        assertEquals("a row of theirs from before the press settles nothing", emptySet<String>(),
            Rooms.settledPosts(listOf(one.copy(before = setOf("m8"))), listOf(m8)).keys)
        assertEquals("control: the same post with no before is settled by it", setOf("p1"), Rooms.settledPosts(listOf(one), listOf(m8)).keys)
    }

    @Test fun onlyAPostOnItsWayOrNotConfirmedCanBeSettledByARead() {
        val p = Rooms.Pending("p1", "hello")
        assertTrue("on its way", Rooms.settles(p))
        assertTrue("not confirmed", Rooms.settles(p.copy(line = Rooms.postLine(Rooms.PostResult.Unsure))))
        assertFalse("refused: it did not go, so a row with its words is another post",
            Rooms.settles(p.copy(line = Rooms.postLine(Rooms.PostResult.Refused("No.")))))
        assertTrue("kept: it holds on to its own row (it goes by keptAt, not by a match)", Rooms.settles(p.copy(keptAt = 3)))
    }

    @Test fun aKeptPostKeepsItsRowFromALaterPostWithTheSameWords() {
        val kept = Rooms.Pending("p1", "ok", after = 1_000L, keptAt = 2)
        val later = Rooms.Pending("p2", "ok", after = 1_000L)
        val m9 = Row("m9", 2_000L, Kind.POST, null, true, "ok")
        assertEquals("the one row is the kept post's: the later one is still on its way", setOf("p1"),
            Rooms.settledPosts(listOf(kept, later).filter(Rooms::settles), listOf(m9)).keys)
    }

    @Test fun postWaitsForTheRoomsFirstRead() {
        assertTrue(Rooms.canPost(sending = false, words = "hi", read = true))
        assertFalse("before the first read an older post with the same words could settle it", Rooms.canPost(false, "hi", read = false))
        assertFalse("one at a time", Rooms.canPost(sending = true, words = "hi", read = true))
        assertFalse("nothing to post", Rooms.canPost(false, "  ", read = true))
    }

    @Test fun wordsGivenBackAreTakenOnceAndNeverOverTypedWords() {
        assertEquals("into an empty box", "not posted", Rooms.takeReturnedInto("not posted", " "))
        assertEquals("already there (the draft carried them): taken as is, never again", "not  posted", Rooms.takeReturnedInto("not posted", "not  posted"))
        assertNull("other words typed: they wait", Rooms.takeReturnedInto("not posted", "something new"))
    }

    @Test fun aCountOutOfRangeIsNotRead() {
        val page = Rooms.parseRoom(BoardJson.parse("""{"rows":[],"olderCount":9999999999,"olderCursor":"c"}"""))!!
        assertEquals("never wrapped round into a wrong count", 0, page.olderCount)
    }

    @Test fun aRoomWhosePostsAreAllArchivedIsNotEmpty() {
        fun read(body: String) = Rooms.roomAfterRead(Rooms.RoomState("spring"), 1,
            io.kosmos.app.board.BoardReply(200, BoardJson.parse(body), contentType = "application/json"), emptyMap(), 0L)
        val archived = read("""{"rows":[],"olderCount":0,"olderCursor":null,"archivedCount":12}""")
        assertEquals("the route's archivedCount is read", 12, archived.archivedCount)
        assertFalse("every post archived: not \"Nothing here yet\"", Rooms.roomEmpty(archived, Rooms.drawn(archived)))
        assertTrue("the boundary says older messages are archived", Rooms.archiveBoundaryShown(archived))
        val empty = read("""{"rows":[],"olderCount":0,"olderCursor":null}""")
        assertEquals("no archivedCount from an older Mac: none", 0, empty.archivedCount)
        assertTrue("CONTROL: really empty", Rooms.roomEmpty(empty, Rooms.drawn(empty)))
        assertFalse(Rooms.archiveBoundaryShown(empty))
        val more = read("""{"rows":[],"olderCount":3,"olderCursor":"c1","archivedCount":12}""")
        assertFalse("an earlier page still to read: the boundary waits for the start of the live part", Rooms.archiveBoundaryShown(more))
        assertFalse("and it is not empty either", Rooms.roomEmpty(more, Rooms.drawn(more)))
        assertFalse("nothing read yet: neither", Rooms.archiveBoundaryShown(Rooms.RoomState("spring", archivedCount = 3)))
        assertEquals("a count out of range is none", 0, Rooms.parseRoom(BoardJson.parse("""{"rows":[],"archivedCount":-4}"""))!!.archivedCount)
    }

    @Test fun anEmptyRoomWithNobodyOnItSaysSo() {
        assertEquals("Put an agent on this project and the room opens.", Rooms.emptyRoomLine(emptyMap()))
        assertEquals(Rooms.emptyRoom, Rooms.emptyRoomLine(mapOf("eli" to "Eli")))
        assertTrue("CONTROL: the two differ", Rooms.emptyRoom != Rooms.emptyRoomNoMembers)
    }

    // MARK: kosmos#10064 the room's needs-you notice

    private val needsMac = "https://studio.kosmosplus.com/"

    private val needsList = """{"projects":[{"id":"spring","name":"Spring","agents":[
        {"sessionName":"cleo","name":"Cleo","needsYouHere":"question","needsYouKey":"question:Which cover?","because":"Which cover?"},
        {"sessionName":"dana","name":"Dana"},
        {"sessionName":"eli","name":"Eli","needsYouHere":"trust","needsYouKey":"trust"},
        {"sessionName":"gus","name":"Gus","needsYouHere":"question","because":"Ship it?","stateHeld":true}]}]}"""

    @Test fun theRouteSaysWhoNeedsThePersonHere() {
        val p = Rooms.parseProjects(BoardJson.parse(needsList))!!.projects.single()
        assertEquals("every member, in the route's order", listOf("cleo", "dana", "eli", "gus"), p.needs.map { it.session })
        assertEquals(Rooms.NeedsMember("cleo", "Cleo", "question", "question:Which cover?", "Which cover?"), p.needs[0])
        assertEquals("a member that does not need the person", Rooms.NeedsMember("dana", "Dana"), p.needs[1])
        assertTrue("a held question", p.needs[3].stateHeld)
        assertEquals("the names map is as before", mapOf("cleo" to "Cleo", "dana" to "Dana", "eli" to "Eli", "gus" to "Gus"), p.members)
    }

    @Test fun oneRowPerMemberThatNeedsThePerson() {
        val needs = Rooms.parseProjects(BoardJson.parse(needsList))!!.projects.single().needs
        val n = Rooms.needsNotice(needs, names = mapOf("eli" to "Eli B."))!!
        assertEquals("3 agents need you on this project.", n.head)
        assertEquals(listOf(
            Rooms.NeedsRow("cleo", "Cleo", "Waiting for your answer.", "Answer", "question:Which cover?"),
            Rooms.NeedsRow("eli", "Eli B.", "Waiting for you to approve it before it can start.", "Open", "trust"),
            Rooms.NeedsRow("gus", "Gus", "Held until you are back.", "Answer", "question:Ship it?"),
        ), n.rows)
        assertNull("several: the head names nobody", n.namedInHead)
        val one = Rooms.needsNotice(needs.take(2))!!
        assertEquals("Cleo needs you on this project.", one.head)
        assertEquals("cleo", one.namedInHead)
        assertNull("nobody needs the person: no notice", Rooms.needsNotice(listOf(needs[1])))
    }

    @Test fun anUnknownReasonStillAsksToLookAndTheKeyIsBuiltAsTheEngineBuildsIt() {
        val odd = Rooms.needsNotice(listOf(Rooms.NeedsMember("kano", "Kano", needsYouHere = "something_new")))!!.rows.single()
        assertEquals("Kosmos needs you to look at it." to "Open", odd.why to odd.act)
        assertEquals("no key sent: the reason is the key", "something_new", odd.key)
        val long = "a".repeat(299) + "\uD83D\uDE00" + "b"   // an emoji across the 300th unit
        val q = Rooms.needsNotice(listOf(Rooms.NeedsMember("kano", "Kano", needsYouHere = "question", because = long)))!!.rows.single()
        assertEquals("cut at 300 UTF-16 units, never inside a pair", "question:" + "a".repeat(299), q.key)
        assertEquals("a short one is whole", "abc", Rooms.utf16Prefix("abc", 300))
    }

    @Test fun dismissTellsTheMacWhoAndWhy() {
        val r = Rooms.needsDismissRequest(needsMac, "spring", "cleo", "question:Which cover?", "abc123")!!
        assertEquals("POST", r.method)
        assertEquals(needsMac + "api/project/spring/needs-dismiss", r.url)
        assertEquals(mapOf("agent" to "cleo", "reason" to "question:Which cover?"), r.body)
        assertEquals(io.kosmos.app.board.Board.macHeaders("abc123"), r.headers)
        assertNull("a bad project id", Rooms.needsDismissRequest(needsMac, "Spring!", "cleo", "trust", "abc123"))
        assertNull("a bad session", Rooms.needsDismissRequest(needsMac, "spring", "../x", "trust", "abc123"))
        assertNull("no reason", Rooms.needsDismissRequest(needsMac, "spring", "cleo", "", "abc123"))
        assertNull("no session cookie", Rooms.needsDismissRequest(needsMac, "spring", "cleo", "trust", null))
        assertEquals(Rooms.needsDismissed, Rooms.needsDismissSaid(204))
        assertEquals(Rooms.needsDismissFailed, Rooms.needsDismissSaid(403))
        assertEquals("no answer", Rooms.needsDismissFailed, Rooms.needsDismissSaid(0))
    }

    @Test fun aFailureLineStaysWhileItsAgentStillNeedsThePersonThere() {
        val list = Rooms.parseProjects(BoardJson.parse(needsList))!!
        val asked = list.projects.single { it.id == "spring" }.needs.first { it.needsYouHere != null }.session
        val failed = mapOf("spring" to Rooms.NeedsFailed(asked, Rooms.needsDismissFailed, 1),
            "gone" to Rooms.NeedsFailed(asked, Rooms.needsDismissFailed, 2))
        assertEquals("kept for the agent still asking; dropped for a project the list no longer has",
            setOf("spring"), Rooms.failuresStillShown(failed, list).keys)
        assertEquals(emptyMap<String, Rooms.NeedsFailed>(),
            Rooms.failuresStillShown(mapOf("spring" to Rooms.NeedsFailed("nobody", Rooms.needsDismissFailed, 3)), list))
        assertEquals("no list: nothing to judge by", failed, Rooms.failuresStillShown(failed, null))
    }

    // MARK: kosmos#10064 piece 3b, the working line

    private fun agent(session: String, state: String = "working", project: String? = "spring") =
        Agents.Agent(session = session, name = session.replaceFirstChar { it.uppercase() }, role = null, state = state, stateProject = project)

    @Test fun theStatusCarriesTheProjectAnAgentIsWorkingOn() {
        val agents = Agents.parseAgents(BoardJson.parse("""{"agents":[{"sessionName":"dana","state":"working","stateProject":"spring"},
            {"sessionName":"eli","state":"working","stateProject":""},{"sessionName":"gus","state":"idle"}]}"""))!!
        assertEquals(listOf("spring", null, null), agents.map { it.stateProject })
    }

    @Test fun workingIsThisProjectsWorkingMembersInTheRoomsOrder() {
        val agents = listOf(agent("eli"), agent("dana"), agent("gus", state = "idle"), agent("cleo", project = "autumn"),
            agent("hana", project = null), agent("ivy"))
        assertEquals("member order, working on this project only; an unattributed one shows nowhere",
            listOf("Dana", "Eli"), Rooms.workingNames(listOf("dana", "gus", "cleo", "hana", "eli"), agents, "spring", emptySet()))
        assertEquals("one that spoke since the status was read waits for the next one",
            listOf("Dana"), Rooms.workingNames(listOf("dana", "eli"), agents, "spring", setOf("eli")))
    }

    @Test fun theWorkingLineReadsAsTheBoardsList() {
        assertNull(Rooms.workingLine(emptyList()))
        assertEquals("Dana is working\u2026", Rooms.workingLine(listOf("Dana")))
        assertEquals("Dana and Eli are working\u2026", Rooms.workingLine(listOf("Dana", "Eli")))
        assertEquals("Dana, Eli, and Gus are working\u2026", Rooms.workingLine(listOf("Dana", "Eli", "Gus")))
        assertEquals("names bold, the rest not", listOf(true, false, true, false),
            Rooms.workingLineParts(listOf("Dana", "Eli"))!!.map { it.second })
    }

    @Test fun whoSpokeIsANewAgentPostAfterARealFirstRead() {
        val before = listOf(post("a", "2026-10-22T15:01:00Z"))
        val fresh = before + listOf(post("b", "2026-10-22T15:02:00Z", from = "dana"), post("c", "2026-10-22T15:03:00Z", byPerson = true))
        assertEquals("a post the room has shown is never news, wherever it sits", emptySet<String>(),
            Rooms.newSpeakers(fresh.map { it.id }.toSet() + "older", fresh.take(1)))
        assertEquals("the person's own post is nobody's", setOf("dana"), Rooms.newSpeakers(before.map { it.id }.toSet(), fresh))
        assertEquals("a room's first read hides nobody", emptySet<String>(), Rooms.newSpeakers(null, fresh))
        val (none, base) = Rooms.stampSpeakers(emptyMap(), baselined = false, known = before.map { it.id }.toSet(), fresh = fresh, partial = true, at = 9)
        assertEquals("a read that could not read the whole room makes no baseline and stamps nobody", emptyMap<String, Long>() to false, none to base)
        val (first, based) = Rooms.stampSpeakers(emptyMap(), baselined = false, known = before.map { it.id }.toSet(), fresh = fresh, partial = false, at = 9)
        assertEquals("a whole read makes the baseline, stamping nobody yet", emptyMap<String, Long>() to true, first to based)
        val (stamped, still) = Rooms.stampSpeakers(emptyMap(), baselined = true, known = before.map { it.id }.toSet(), fresh = fresh, partial = true, at = 9)
        assertEquals("once baselined, a later partial read still stamps and never unmakes it", mapOf("dana" to 9L) to true, stamped to still)
        assertEquals(setOf("dana"), Rooms.spokeSince(mapOf("dana" to 10L, "eli" to 5L), statusAt = 5))
        assertEquals("strictly after; no status read, nobody", emptySet<String>(), Rooms.spokeSince(mapOf("dana" to 10L), statusAt = null))
    }

    @Test fun theLineIsDrawnOnlyFromACurrentStatus() {
        val ok = BoardReply(200, BoardJson.parse("""{"agents":[{"sessionName":"dana","state":"working","stateProject":"spring"}]}"""), contentType = "application/json")
        var s = Rooms.RoomStatus()
        assertFalse("nothing read in this visit yet", Rooms.statusCurrent(s))
        s = Rooms.statusAfterRead(s, ok, now = 7)
        assertTrue(Rooms.statusCurrent(s)); assertEquals(7L, s.readAt)
        s = Rooms.statusAfterRead(Rooms.statusAfterRead(s, BoardReply(500, null), 8), BoardReply(502, null), 9)
        assertTrue("two misses keep the list, as the Agents tab", Rooms.statusCurrent(s))
        assertFalse("an ended session is not current at once",
            Rooms.statusCurrent(Rooms.statusAfterRead(Rooms.statusAfterRead(Rooms.RoomStatus(), ok, 1), BoardReply(401, null), 2)))
        assertFalse("nor is no session at all",
            Rooms.statusCurrent(Rooms.statusAfterRead(Rooms.statusAfterRead(Rooms.RoomStatus(), ok, 1), null, 2)))
        assertEquals("and its read time", 7L, s.readAt)
        s = Rooms.statusAfterRead(s, BoardReply(200, mapOf("x" to 1), contentType = "application/json"), 10)
        assertFalse("a third miss: not current, so no line", Rooms.statusCurrent(s))
    }

    @Test fun theLineIsBuiltFromThisRoomsStampsAndMembersOnlyWhileCurrent() {
        val project = Project(id = "spring", name = "Spring", members = linkedMapOf("eli" to "Eli", "dana" to "Dana"))
        val agents = listOf(agent("dana"), agent("eli"))
        val status = Rooms.RoomStatus(agents, readAt = 50, readThisRun = true)
        assertEquals("the members' order", "Eli and Dana are working\u2026",
            Rooms.workingParts(status, emptyMap(), project)!!.joinToString("") { it.first })
        assertEquals("this room's stamp after the read leaves eli out; another room's never does", "Dana is working\u2026",
            Rooms.workingParts(status, mapOf("spring" to mapOf("eli" to 60L), "autumn" to mapOf("dana" to 60L)), project)!!
                .joinToString("") { it.first })
        assertEquals("a stamp before the read leaves nobody out", "Eli and Dana are working\u2026",
            Rooms.workingParts(status, mapOf("spring" to mapOf("eli" to 40L)), project)!!.joinToString("") { it.first })
        assertNull("not current: no line", Rooms.workingParts(status.copy(readThisRun = false), emptyMap(), project))
    }

    // kosmos#11180: a corrected post's marks, read as the page and the iPhone read them (ios/LogicTests/room/main.swift
    // "a corrected post is marked on the phone").
    @Test fun correctedPostsCarryBothMarks() {
        val rows = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"post","id":"m3","from":"eli","text":"Eli: About 8%.","replacedBy":"m6","at":"2026-10-23T15:05:00.000Z"},{"kind":"post","id":"m6","from":"eli","text":"About 12%, not 8%.","corrects":"m3","at":"2026-10-23T15:14:00.000Z"},{"kind":"post","id":"m7","from":"eli","text":"Plain.","corrects":"m7","replacedBy":"x-1","at":"2026-10-23T15:15:00.000Z"},{"kind":"post","id":"m8","from":"eli","text":"Odd.","corrects":"m9\\n","replacedBy":12,"at":"2026-10-23T15:16:00.000Z"}]}"""))!!.rows
        val by = rows.associateBy { it.id }
        assertEquals(4, rows.size)
        assertEquals("the earlier post carries the later one's id", "m6", by["m3"]!!.replacedBy)
        assertNull(by["m3"]!!.corrects)
        assertEquals("the later post carries the earlier one's id", "m3", by["m6"]!!.corrects)
        assertNull(by["m6"]!!.replacedBy)
        assertNull("its own id is no mark", by["m7"]!!.corrects)
        assertNull("an outside row's id is no mark", by["m7"]!!.replacedBy)
        assertNull("an id with a line end is no mark", by["m8"]!!.corrects)
        assertNull("a number is no mark", by["m8"]!!.replacedBy)
        assertEquals(by["m3"], Rooms.correctedTarget(by["m6"]!!, rows))
        assertEquals(by["m6"], Rooms.replacedTarget(by["m3"]!!, rows))
        assertNull("not loaded: no jump", Rooms.correctedTarget(by["m6"]!!, rows.filter { it.id != "m3" }))
        assertEquals("the sender's own leading name is dropped from the gist", "About 8%.", Rooms.gist(by["m3"]!!, "Eli"))
        // Review 1: the reversed list's index, the posts on their way first: m8 is the newest row, m3 the oldest.
        assertEquals(0, Rooms.jumpIndex(rows, 0, "m8"))
        assertEquals(3, Rooms.jumpIndex(rows, 0, "m3"))
        assertEquals("two posts on their way come before every row", 5, Rooms.jumpIndex(rows, 2, "m3"))
        assertNull("not loaded: no place", Rooms.jumpIndex(rows, 2, "m90"))
    }

    // MARK: kosmos#11248, the mark on an earlier post comes from the posts held, not only from the board's own replacedBy

    private fun said(n: Int, corrects: Int? = null, from: String = "eli", replacedBy: Int? = null, byPerson: Boolean = false) =
        post("m$n", minute(n), from, byPerson = byPerson).copy(atRaw = minute(n), corrects = corrects?.let { "m$it" }, replacedBy = replacedBy?.let { "m$it" })
    private fun marks(vararg rows: Row) = Rooms.drawn(Rooms.RoomState("spring", rows = rows.toList()))
        .filter { it.replacedBy != null }.associate { it.id to it.replacedBy }
    private fun after(state: Rooms.RoomState, page: Rooms.Page): Rooms.RoomState {
        val (rows, older) = Rooms.refresh(state.rows, state.older, page)
        return state.copy(rows = rows, older = older)
    }
    private fun marksIn(state: Rooms.RoomState) = Rooms.drawn(state).filter { it.replacedBy != null }.associate { it.id to it.replacedBy }

    @Test fun anEarlierPostIsMarkedWhenItsCorrectionArrivesOnAPageWithoutIt() {
        val shown = Rooms.RoomState("spring", rows = listOf(said(1), said(2), said(3), said(4)), older = Rooms.Older(0, null))
        assertEquals("premise: no mark yet", emptyMap<String, String?>(), marksIn(shown))
        val next = after(shown, newest(listOf(said(4), said(5, corrects = 1)), 3))
        assertEquals(mapOf("m1" to "m5"), marksIn(next))
        assertNull("worked out when drawn, not kept on the post", next.rows!!.first { it.id == "m1" }.replacedBy)
    }

    @Test fun onlyASendersOwnLaterPostMarks() {
        assertEquals("another sender's", emptyMap<String, String?>(), marks(said(1), said(2, corrects = 1, from = "cleo")))
        assertEquals("the person's own post", emptyMap<String, String?>(), marks(said(1, byPerson = true), said(2, corrects = 1)))
        assertEquals("from the person", emptyMap<String, String?>(), marks(said(1), said(2, corrects = 1, byPerson = true)))
        assertEquals("an outside message", emptyMap<String, String?>(), marks(said(1), said(2, corrects = 1).copy(kind = Kind.EXTERNAL)))
        assertEquals("one that names a later post", emptyMap<String, String?>(), marks(said(1, corrects = 2), said(2)))
        assertEquals("the board's own replacedBy naming another sender's post held", emptyMap<String, String?>(), marks(said(1, replacedBy = 2), said(2, from = "cleo")))
        assertEquals("CONTROL: the sender's own", mapOf("m1" to "m2"), marks(said(1), said(2, corrects = 1)))
    }

    @Test fun theNewestCorrectionStandsHoweverTheyWereChained() {
        val want = mapOf("m1" to "m3", "m2" to "m3")
        assertEquals("both name the first", want, marks(said(1), said(2, corrects = 1), said(3, corrects = 1)))
        assertEquals("one names the other", want, marks(said(1), said(2, corrects = 1), said(3, corrects = 2)))
        assertEquals("the number decides, not the place in the list", mapOf("m2" to "m10"), marks(said(10, corrects = 2), said(2)))
        assertEquals("the board's older mark gives way", want, marks(said(1, replacedBy = 2), said(2, corrects = 1), said(3, corrects = 2)))
        assertEquals("the board's mark joins two posts whose link is not held", mapOf("m3" to "m5", "m4" to "m5"),
            marks(said(3, corrects = 2, replacedBy = 4), said(4, corrects = 1), said(5, corrects = 4)))
    }

    @Test fun aMarkNeverPointsAtAPostThatIsItselfReplaced() {
        // m2 corrects m1, m3 corrects m2, m4 corrects m1; m1 and m2 are not held. The board sent m3's mark; then m9 corrects m4.
        val shown = Rooms.RoomState("spring", rows = listOf(said(3, corrects = 2, replacedBy = 4), said(4, corrects = 1)), older = Rooms.Older(2, "c"))
        assertEquals("premise: the board's mark", mapOf("m3" to "m4"), marksIn(shown))
        assertEquals("on to the newest, on a page without m3", mapOf("m3" to "m9", "m4" to "m9"), marksIn(after(shown, newest(listOf(said(4, corrects = 1, replacedBy = 9), said(9, corrects = 4)), 3))))
        assertEquals("the post in between not held either", mapOf("m3" to "m9"), marks(said(3, corrects = 2, replacedBy = 4), said(9, corrects = 4)))
        assertEquals("CONTROL: another sender's correction of it marks nothing", mapOf("m3" to "m4"), marks(said(3, corrects = 2, replacedBy = 4), said(9, corrects = 4, from = "cleo")))
    }

    @Test fun twoCorrectionsOfAPostNotHeldAreOneFamily() {
        assertEquals(mapOf("m2" to "m3"), marks(said(2, corrects = 1), said(3, corrects = 1)))
        assertEquals("another sender's names the same post: no mark", emptyMap<String, String?>(), marks(said(2, corrects = 1), said(3, corrects = 1, from = "cleo")))
        assertEquals("two different posts not held are not guessed to be one family", emptyMap<String, String?>(), marks(said(3, corrects = 2), said(4, corrects = 1)))
    }

    @Test fun aMarkNeverOutlivesItsCorrection() {
        val page = newest(listOf(said(4)), 3)
        val one = Rooms.RoomState("spring", rows = listOf(said(1), said(4), said(5, corrects = 1)), older = Rooms.Older(0, null))
        assertEquals("premise", mapOf("m1" to "m5"), marksIn(one))
        assertEquals("gone with it", emptyMap<String, String?>(), marksIn(after(one, page)))
        val sent = one.copy(rows = listOf(said(1, replacedBy = 5), said(4), said(5, corrects = 1)))
        assertEquals("the board's own mark too", emptyMap<String, String?>(), marksIn(after(sent, page)))
        val two = Rooms.RoomState("spring", rows = listOf(said(1, replacedBy = 5), said(3, corrects = 1, replacedBy = 5), said(4), said(5, corrects = 1)), older = Rooms.Older(0, null))
        assertEquals("the newest one left", mapOf("m1" to "m3"), marksIn(after(two, page)))
        val unheld = one.copy(rows = listOf(said(1, replacedBy = 5), said(4)))
        assertEquals("a page the Mac could not read whole takes nothing off", mapOf("m1" to "m5"), marksIn(after(unheld, page.copy(partial = true))))
        assertEquals("CONTROL: the same page read whole does", emptyMap<String, String?>(), marksIn(after(unheld, page)))
        assertEquals("a later post not read yet: the board's mark stays", mapOf("m1" to "m9"), marks(said(1, replacedBy = 9), said(4)))
        assertEquals("and marks the rest of the family", mapOf("m1" to "m9", "m2" to "m9"), marks(said(1, replacedBy = 9), said(2, corrects = 1)))
    }

    @Test fun correctedPostWordsAreThePagesAndTheSpokenPostIsItsOwn() {
        assertEquals("Corrects:", Rooms.correctsWords(true))
        assertEquals("Corrects an earlier message", Rooms.correctsWords(false))
        assertEquals("Replaced by a later message", Rooms.replacedWords)
        assertEquals("Replaced by a later message. Go to it", Rooms.replacedJumpLabel)
        assertEquals("About 8%., the earlier message this corrects. Go to it", Rooms.correctsJumpLabel("About 8%."))
        val later = Row("m6", null, Kind.POST, "eli", false, "About 12%.", corrects = "m3")
        assertEquals("the post's spoken words carry no mark", "Eli. About 12%.", Rooms.spoken(later, "Eli", null))
        assertEquals("About 12%.", Rooms.shownText(later))
        // The page's own words, so a change there fails here too.
        val page = java.io.File(System.getProperty("user.dir")!!).let { d -> listOf(d, d.parentFile, d.parentFile?.parentFile) }
            .mapNotNull { it?.resolve("web/index.html") }.firstOrNull { it.exists() }
        // Review 1: a page not found fails, never skips.
        assertNotNull("web/index.html is not found from " + System.getProperty("user.dir"), page)
        val html = page!!.readText()
        assertTrue(html.contains("<b>Replaced by a later message</b>"))
        assertTrue(html.contains("aria-label=\"Replaced by a later message. Go to it\""))
        assertTrue(html.contains("', the earlier message this corrects. Go to it'"))
        assertTrue(html.contains("'<span class=\"msg-alsoans\">Corrects' + (was ? ':' : ' an earlier message') + '</span>'"))
    }

    // kosmos#11317 under Josh's #11466 ruling: a post held for an agent says nothing (a held agent counts as placed), is
    // followed quietly, and only one that never reaches an agent says so, as a failure.
    private val heldNames = mapOf("dana" to "Dana", "eli" to "Eli", "gus" to "Gus")
    private fun heldAnswer(delivery: String) =
        (Rooms.postResult(200, BoardJson.parse("""{"delivery":{"state":"placed",$delivery}}""")) as PostResult.Posted)
    private fun standing(given: List<String> = emptyList(), waiting: List<String> = emptyList(), missed: List<String> = emptyList(), id: String = "m9") =
        listOf(Row(id, null, Kind.POST, null, true, "x", given = given, waiting = waiting, missed = missed))
    private val lostEli = "Posted, not to everyone. This did not reach Eli within a day."

    @Test fun aPostHeldForAnAgentSaysNothing() {
        assertNull("it reached everyone: nothing to follow", heldAnswer(""""id":"m9","outcomes":{"dana":"placed","eli":"placed"}""").held)
        val held = heldAnswer(""""id":"m9","outcomes":{"dana":"placed","eli":"held"}""")
        assertNull("nothing said for the hold", held.note)
        assertEquals(Rooms.HeldSay("m9", listOf("eli"), null), held.held)
        // Only the post's own note is said, never a word about the hold.
        val noted = heldAnswer(""""id":"m9","outcomes":{"eli":"held","gus":"held"},"ambiguousNote":"Note."""")
        assertEquals("Note.", noted.note)
        assertEquals(Rooms.HeldSay("m9", listOf("eli", "gus"), "Note."), noted.held)
        assertNull("no post named: nothing to follow", heldAnswer(""""outcomes":{"eli":"held"}""").held)
    }

    /** The board's own answer for a held post (server.js, kosmos#10782) also says the hold in `ambiguousNote`, for a phone
     *  that reads only that: marked noteIsHeld, it is not said; its own wording for a page (pageNote) is preferred. */
    @Test fun theBoardsOwnHeldNoteIsNotSaid() {
        val own = "Posted. Eli has not got it yet: Kosmos passes it on as soon as it can, usually once you have answered what is on its screen."
        assertNull(heldAnswer(""""id":"m9","outcomes":{"eli":"held"},"ambiguousNote":"$own","noteIsHeld":true""").note)
        assertEquals("Two match.",
            heldAnswer(""""id":"m9","outcomes":{"eli":"held"},"ambiguousNote":"Two match. Eli has not got it yet: Kosmos passes it on.","pageNote":"Two match."""").note)
    }

    @Test fun aHeldPostThatReachesThemStaysQuietAndOneThatNeverDoesSaysSo() {
        val t = heldAnswer(""""id":"m9","outcomes":{"dana":"placed","eli":"held"}""").held!!
        fun step(rows: List<Row>, shown: String? = t.said) = Rooms.heldStep(t, shown, rows, heldNames)
        val same = Rooms.HeldStep(t, null, false)
        assertEquals("still waiting", same, step(standing(waiting = listOf("eli"))))
        assertEquals("a read without the post", same, step(standing(given = listOf("eli"), id = "m8")))
        assertEquals("it reached them: nothing said", Rooms.HeldStep(null, null, false), step(standing(given = listOf("eli"))))
        assertEquals(Rooms.HeldStep(null, lostEli, true), step(standing(missed = listOf("eli"))))
        assertEquals("off the record: nothing is claimed", Rooms.HeldStep(null, null, false), step(standing()))
        assertEquals("a newer line is never replaced", Rooms.HeldStep(null, "Not posted. No.", false),
            step(standing(missed = listOf("eli")), shown = "Not posted. No."))
        // The post's own note shown, or typed over (an empty box), still lets the failure through.
        val noted = heldAnswer(""""id":"m9","outcomes":{"eli":"held"},"ambiguousNote":"Note."""").held!!
        // ... and keeps that note after it, as the board does.
        assertEquals("$lostEli Note.", Rooms.heldStep(noted, "Note.", standing(missed = listOf("eli")), heldNames).line)
        assertEquals("$lostEli Note.", Rooms.heldStep(noted, null, standing(missed = listOf("eli")), heldNames).line)
        val twice = Rooms.heldStep(noted.copy(held = listOf("eli", "gus")), "Note.", standing(missed = listOf("eli"), waiting = listOf("gus")), heldNames)
        assertEquals("the note is said once, also after a second failure",
            "Posted, not to everyone. This did not reach Eli and Gus within a day. Note.",
            Rooms.heldStep(twice.track, twice.line, standing(missed = listOf("eli", "gus")), heldNames).line)
        assertEquals("a note left alone while it reaches them", Rooms.HeldStep(null, "Note.", false),
            Rooms.heldStep(noted, "Note.", standing(given = listOf("eli")), heldNames))
    }

    @Test fun oneOfTwoHeldIsFollowedOnAndEachFailureIsKept() {
        val t = heldAnswer(""""id":"m9","outcomes":{"eli":"held","gus":"held","dana":"could_not"}""").held!!
        val half = Rooms.heldStep(t, t.said, standing(given = listOf("eli"), waiting = listOf("gus")), heldNames)
        assertEquals(Rooms.HeldStep(t.copy(held = listOf("gus")), null, false), half)
        val lost = Rooms.heldStep(t, t.said, standing(missed = listOf("eli"), waiting = listOf("gus")), heldNames)
        assertEquals(lostEli, lost.line)
        assertEquals(Rooms.HeldSay("m9", listOf("gus"), lostEli, listOf("eli"), note = null), lost.track)
        val both = Rooms.heldStep(lost.track, lost.line, standing(missed = listOf("eli", "gus")), heldNames)
        assertEquals("an earlier failure is not dropped", Rooms.HeldStep(null, "Posted, not to everyone. This did not reach Eli and Gus within a day.", true), both)
        val quiet = Rooms.heldStep(lost.track, lost.line, standing(missed = listOf("eli"), given = listOf("gus")), heldNames)
        assertEquals("the other reaching them leaves the failure as it is", Rooms.HeldStep(null, lostEli, false), quiet)
    }

    @Test fun aNoteSaidUnderThePostIsNotSaidAgainAndThePagesWordingWins() {
        assertNull(heldAnswer(""""outcomes":{},"ambiguousNote":"A.","noteIsHeld":true""").note)
        assertEquals("B.", heldAnswer(""""outcomes":{},"ambiguousNote":"A.","pageNote":"B."""").note)
        assertEquals("B.", heldAnswer(""""outcomes":{},"ambiguousNote":"","pageNote":"B."""").note)
        assertNull(heldAnswer(""""outcomes":{},"ambiguousNote":"A.","pageNote":""""").note)
    }

    @Test fun aPostRowsStandingIsRead() {
        val row = Rooms.parseRoom(BoardJson.parse("""{"rows":[{"kind":"post","id":"m9","operator":true,"text":"hi","given":["eli"],"waiting":["gus"],"missed":["dana"]}]}"""))!!.rows[0]
        assertEquals(listOf(listOf("eli"), listOf("gus"), listOf("dana")), listOf(row.given, row.waiting, row.missed))
    }

    @Test fun aPostThatNeverReachedAnAgentSaysSoUnderItOnEveryRead() {
        val page = Rooms.parseRoom(BoardJson.parse("""{"rows":[
            {"kind":"post","id":"m9","operator":true,"text":"hi","missed":["eli","gus"]},
            {"kind":"post","id":"m10","operator":true,"text":"again","waiting":["eli"]},
            {"kind":"post","id":"m11","from":"dana","text":"mine","missed":["eli"]}]}"""), heldNames)!!
        val said = "This did not reach Eli and Gus within a day. Post it again if it still matters."
        assertEquals(said, Rooms.missedLine(page.rows[0]))
        assertNull("still waiting: nothing said", Rooms.missedLine(page.rows[1]))
        assertNull("only under the person's own post", Rooms.missedLine(page.rows[2]))
        assertTrue("TalkBack hears it with the post", Rooms.spoken(page.rows[0], "You", "10:00").contains(said))
        assertFalse(Rooms.spoken(page.rows[1], "You", "10:00").contains("did not reach"))
    }

    /** The page's own words for a post that never reached an agent, so a change there fails here too. */
    @Test fun theDidNotReachWordsAreThePages() {
        val html = listOf("web/index.html", "../web/index.html", "../../web/index.html")
            .map { java.io.File(System.getProperty("user.dir")!!, it) }.first { it.exists() }.readText()
        listOf("'This did not reach '", "' within a day.'", "'Posted, not to everyone.'",
            "' within a day. Post it again if it still matters.'")
            .forEach { assertTrue("the page says: $it", html.contains(it)) }
    }
}
