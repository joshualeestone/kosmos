package io.kosmos.app

import io.kosmos.app.board.Chat
import io.kosmos.app.board.LinkPreview
import io.kosmos.app.board.Rooms
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 (audit item 1): link previews, pinned to the iPhone's kosmos#7864 rules (ios/Kosmos/BoardLogic.swift
 * parseLinkPreview, linkPreviewSpoken, linkPreviewSiteLine; BoardClient.swift's picture store) on origin/main.
 */
class LinkPreviewTest {

    private val pic = "/api/unfurl/image?url=https%3A%2F%2Fnorthfieldstudio.com%2Fhero.jpg"
    private fun raw(vararg kv: Pair<String, Any?>) = mapOf(*kv)

    // MARK: parse

    @Test fun aFullPreviewIsRead() {
        val p = LinkPreview.parse(raw("url" to "https://northfieldstudio.com/work", "site" to "Northfield Studio",
            "title" to "Our work", "description" to "Captions and copy.", "image" to pic))!!
        assertEquals(LinkPreview.Preview("https://northfieldstudio.com/work", "Northfield Studio", "Our work", "Captions and copy.", pic), p)
    }

    @Test fun onlyHttpAndHttpsAddressesWithAHost() {
        assertNull(LinkPreview.parse(raw("url" to "ftp://example.com/a", "title" to "T")))
        assertNull(LinkPreview.parse(raw("url" to "javascript:alert(1)", "title" to "T")))
        assertNull(LinkPreview.parse(raw("url" to "https:///nohost", "title" to "T")))
        // Case-sensitive, as the iPhone's pattern is.
        assertNull(LinkPreview.parse(raw("url" to "HTTPS://example.com/", "title" to "T")))
        assertNotNull(LinkPreview.parse(raw("url" to "http://example.com/", "title" to "T")))
    }

    @Test fun somethingToShowIsNeeded() {
        assertNull(LinkPreview.parse(raw("url" to "https://example.com/")))
        assertNull(LinkPreview.parse(raw("url" to "https://example.com/", "title" to "   ", "description" to "")))
        assertNotNull(LinkPreview.parse(raw("url" to "https://example.com/", "description" to "words")))
        assertNotNull(LinkPreview.parse(raw("url" to "https://example.com/", "image" to pic)))
    }

    @Test fun titleFallsBackToTheAddressAndSiteToTheHostWithItsPort() {
        val p = LinkPreview.parse(raw("url" to "https://example.com:8443/a", "description" to "words"))!!
        assertEquals("https://example.com:8443/a", p.title)
        assertEquals("example.com:8443", p.site)
    }

    @Test fun onlyTheMacsOwnPicturePathIsTaken() {
        fun img(s: String) = LinkPreview.parse(raw("url" to "https://example.com/", "title" to "T", "image" to s))!!.image
        assertEquals(pic, img(pic))
        assertNull(img("https://example.com/hero.jpg"))   // the site itself: never
        assertNull(img("/api/attachment/0123456789abcdef01234567"))   // another board route
        assertNull(img("/api/unfurl/image?url=../../secret"))   // a raw slash: not one encoded address
        assertNull(img("/api/unfurl/image?url="))   // no address
        assertNull(img("/api/unfurl/image?url=https://a.example/x.jpg"))   // not encoded
        // An encoded address with a dot pair in its name keeps its picture (encodeURIComponent leaves dots).
        val dots = "/api/unfurl/image?url=https%3A%2F%2Fa.example%2Fphoto..large.jpg"
        assertEquals(dots, img(dots))
        assertEquals(true, LinkPreview.imageRequest("https://m.kosmosplus.com", dots, "tok") != null)
    }

    @Test fun wordsAreTrimmedAndCapped() {
        val p = LinkPreview.parse(raw("url" to "https://example.com/", "site" to "  S  ", "title" to "x".repeat(400),
            "description" to "y".repeat(600)))!!
        assertEquals("S", p.site)
        assertEquals(300, p.title.length)
        assertEquals(500, p.description!!.length)
        // A character outside the basic plane counts once and is never cut in half.
        val emoji = "🚀"
        assertEquals(emoji.repeat(120), LinkPreview.parse(raw("url" to "https://example.com/", "title" to "T", "site" to emoji.repeat(130)))!!.site)
    }

    @Test fun notAMapIsNoPreview() {
        assertNull(LinkPreview.parse(null))
        assertNull(LinkPreview.parse("https://example.com/"))
    }

    /** Iteration 4 review: the board leaves | as typed in an address, so such a link keeps its card. */
    @Test fun anAddressWithAPipeKeepsItsCard() {
        assertNotNull(LinkPreview.parse(raw("url" to "https://x.example/a?tags=a|b", "title" to "Tags")))
    }

    @Test fun anAddressABrowserCouldReadDifferentlyHasNoCard() {
        // Named good.example by its host, opened as evil.example by a browser that reads the backslash as a slash.
        assertNull(LinkPreview.parse(raw("url" to "https://evil.example\\@good.example/", "title" to "Good")))
        assertNull(LinkPreview.parse(raw("url" to "https://good.example/a b", "title" to "T")))
        assertNull(LinkPreview.parse(raw("url" to "https://good.example/\u0000", "title" to "T")))
        assertNull(LinkPreview.parse(raw("url" to "https://good.example/\"x\"", "title" to "T")))
        // An ordinary address, its escapes, query and fragment, and user info naming the real host, all keep their card.
        assertEquals("good.example", LinkPreview.hostOf(LinkPreview.parse(raw("url" to "https://good.example/a%20b?q=1&r=[2]#top", "title" to "T"))!!.url))
        assertEquals("evil.example", LinkPreview.hostOf(LinkPreview.parse(raw("url" to "https://good.example@evil.example/", "title" to "T"))!!.url))
    }

    @Test fun theRoomsPicturesBelongToTheRoomOnTheTab() {
        assertEquals("p1", io.kosmos.app.rooms.roomPicturesKey("p1", projectsTab = true, boardOver = false))
        assertNull(io.kosmos.app.rooms.roomPicturesKey("p1", projectsTab = false, boardOver = false))   // another tab
        assertNull(io.kosmos.app.rooms.roomPicturesKey("p1", projectsTab = true, boardOver = true))     // the board over it
        assertNull(io.kosmos.app.rooms.roomPicturesKey(null, projectsTab = true, boardOver = false))     // no room open
        // The app's foreground is not an input: a trip to the background does not change the key, so it drops nothing.
        // And the host drops on a change of that key (the wiring this pure rule feeds).
        val host = source("src/main/java/io/kosmos/app/rooms/RoomsHost.kt")
        assertTrue(host.contains("LaunchedEffect(previews, roomPicturesKey(open, projectsTab, boardOver)) { previews?.drop() }"))
    }

    @Test fun aFileRowWithWordsKeepsItsCard() {
        val src = source("src/main/java/io/kosmos/app/chat/ChatScreen.kt")
        // Both ends must be there, so a missing anchor cannot turn the slice into the whole file (Kotlin's substringAfter
        // returns the whole string when its delimiter is absent).
        val from = src.indexOf("r.wayThrough == Chat.WayThrough.ATTACHMENT && r.files.isNotEmpty()")
        val to = src.indexOf("FileCards(r.files", from)
        assertTrue("the file row's branch is found", from >= 0 && to > from)
        val files = src.substring(from, to)
        assertTrue("the file row draws the card under its words", files.contains("LinkPreviewUnder(pv, previews"))
    }

    private fun source(path: String): String {
        var dir: java.io.File? = java.io.File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            for (f in listOf(path, "android/app/$path", "app/$path").map { java.io.File(dir, it) }) if (f.isFile) return f.readText()
            dir = dir.parentFile
        }
        error("no $path above ${System.getProperty("user.dir")}")
    }

    // MARK: the site line and the spoken words

    @Test fun theSiteLineAddsTheRealHostWhenItDiffers() {
        val p = LinkPreview.Preview("https://www.example.com/a", "Example", "T", null, null)
        assertEquals("Example · www.example.com", LinkPreview.siteLine(p))
        assertEquals("WWW.Example.com", LinkPreview.siteLine(p.copy(site = "WWW.Example.com")))   // case and www. aside
        assertEquals("example.com", LinkPreview.siteLine(p.copy(site = "example.com")))
    }

    @Test fun spokenIsTitleAndTheAddressesOwnHost() {
        val p = LinkPreview.Preview("https://northfieldstudio.com/work", "Totally Not Phishing", "Our work", null, null)
        assertEquals("Link: Our work, northfieldstudio.com", LinkPreview.spoken(p))
        // A title that is the host is not said twice.
        assertEquals("Link: example.com", LinkPreview.spoken(LinkPreview.Preview("https://example.com/", "S", "example.com", null, null)))
    }

    @Test fun spokenWordsAreCutAt160WithAnEllipsis() {
        val p = LinkPreview.Preview("https://example.com/", "S", "T", "w".repeat(200), null)
        assertEquals("Link: T, example.com. " + "w".repeat(160) + "…", LinkPreview.spoken(p))
        assertEquals("Link: T, example.com. short", LinkPreview.spoken(p.copy(description = "short")))
    }

    // MARK: the picture's request and size

    @Test fun thePictureGoesOnlyThroughAnHttpsMacsUnfurlRoute() {
        val r = LinkPreview.imageRequest("https://studio.kosmosplus.com/", pic, "abc")!!
        assertEquals("GET", r.method)
        assertEquals("https://studio.kosmosplus.com" + pic, r.url)
        assertNull(LinkPreview.imageRequest("http://studio.local/", pic, "abc"))
        assertNull(LinkPreview.imageRequest("https://studio.kosmosplus.com/", "/api/attachment/0123456789abcdef01234567", "abc"))
        assertNull(LinkPreview.imageRequest("https://studio.kosmosplus.com/", pic, null))
    }

    @Test fun theDecodeIsNeverSmallerThanTheCardNeeds() {
        assertEquals(1, LinkPreview.sampleSize(800, 600))     // already under: as is
        assertEquals(1, LinkPreview.sampleSize(900, 900))
        assertEquals(1, LinkPreview.sampleSize(1200, 800))    // halving would leave 600: decoded whole, then fitted
        assertEquals(2, LinkPreview.sampleSize(600, 3000))    // 1500, then fitted to 900
        assertEquals(2, LinkPreview.sampleSize(1801, 10))     // 901 (BitmapFactory rounds up)
        assertEquals(2, LinkPreview.sampleSize(1799, 10))     // 1799 at 2 is 900 (rounded up): exactly enough
        assertEquals(1, LinkPreview.sampleSize(0, 100))
        for ((w, h) in listOf(4032 to 3024, 1000 to 10, 10 to 7200, 1800 to 1800)) {
            val n = LinkPreview.sampleSize(w, h)
            val long = (maxOf(w, h) + n - 1) / n
            assertTrue("never under the card's need", long >= LinkPreview.pictureMaxSidePx)
            assertTrue("never more than twice it", long < 2 * LinkPreview.pictureMaxSidePx)
        }
    }

    @Test fun aDecodedPictureIsFittedTo900KeepingItsShape() {
        assertEquals(900 to 675, LinkPreview.fitted(1200, 900))
        assertEquals(450 to 900, LinkPreview.fitted(1000, 2000))
        assertEquals(800 to 600, LinkPreview.fitted(800, 600))     // fits: as is
        assertEquals(900 to 1, LinkPreview.fitted(5000, 2))        // never a zero side
    }

    // MARK: the picture store

    @Test fun aPictureIsAskedForOnceAndKept() {
        var s = LinkPreview.Pictures<String>()
        assertTrue(s.wants("a"))
        s = s.asking("a")
        assertFalse(s.wants("a"))
        s = s.keep("a", "A", since = 0)
        assertEquals("A", s.kept["a"])
        assertFalse(s.wants("a"))
    }

    @Test fun theNewestTwelveAreKeptAndAnOlderOneIsAskedForAgain() {
        var s = LinkPreview.Pictures<Int>()
        for (i in 0 until 13) s = s.asking("p$i").keep("p$i", i, since = 0)
        assertEquals(12, s.kept.size)
        assertFalse("p0" in s.kept)
        assertTrue(s.wants("p0"))
        assertEquals(12, s.kept["p12"])
    }

    @Test fun keepingAgainMakesAPictureTheNewest() {
        var s = LinkPreview.Pictures<Int>()
        for (i in 0 until 12) s = s.keep("p$i", i, since = 0)
        s = s.keep("p0", 0, since = 0).keep("p12", 12, since = 0)
        assertTrue("p0" in s.kept)
        assertFalse("p1" in s.kept)
    }

    @Test fun aDropTakesEverythingAndAnAnswerOnItsWayIsNotKept() {
        var s = LinkPreview.Pictures<Int>().keep("a", 1, since = 0).asking("b")
        val since = s.generation
        s = s.dropped()
        assertTrue(s.kept.isEmpty())
        assertTrue(s.wants("a"))
        assertTrue(s.wants("b"))
        assertEquals(s, s.keep("b", 2, since))   // landed after the drop: not kept
        assertEquals(1, s.keep("b", 2, s.generation).kept.size)
    }

    @Test fun onlyARetryableFailureIsAskedForAgain() {
        val s = LinkPreview.Pictures<Int>().asking("a")
        assertTrue(s.failed("a", since = 0, retry = true).wants("a"))
        assertFalse("a refusal stays settled until a drop", s.failed("a", since = 0, retry = false).wants("a"))
        assertTrue(s.failed("a", since = 0, retry = false).dropped().wants("a"))
        val later = s.dropped().asking("a")
        assertFalse(later.failed("a", since = 0, retry = true).wants("a"))   // an answer from before a drop changes nothing
    }

    @Test fun whatAPictureAnswerComesTo() {
        val img = byteArrayOf(1, 2, 3)
        assertEquals(LinkPreview.Answer.TAKE, LinkPreview.pictureAnswer(200, "image/jpeg", img, oversize = false))
        assertEquals(LinkPreview.Answer.TAKE, LinkPreview.pictureAnswer(200, "Image/PNG; charset=x", img, oversize = false))
        // The iPhone asks again after no answer, a server error, or an answer that is not a picture.
        assertEquals(LinkPreview.Answer.RETRY, LinkPreview.pictureAnswer(0, null, null, oversize = false))
        assertEquals(LinkPreview.Answer.RETRY, LinkPreview.pictureAnswer(503, "text/html", null, oversize = false))
        assertEquals(LinkPreview.Answer.RETRY, LinkPreview.pictureAnswer(200, "text/html", img, oversize = false))
        assertEquals(LinkPreview.Answer.SETTLED, LinkPreview.pictureAnswer(200, "image/jpeg", ByteArray(0), oversize = false))   // as one that will not decode
        // And never after a refusal or a picture over the cap: the same bytes would come again.
        assertEquals(LinkPreview.Answer.SETTLED, LinkPreview.pictureAnswer(404, "text/plain", null, oversize = false))
        assertEquals(LinkPreview.Answer.SETTLED, LinkPreview.pictureAnswer(403, null, null, oversize = false))
        assertEquals(LinkPreview.Answer.SETTLED, LinkPreview.pictureAnswer(200, "image/jpeg", null, oversize = true))
    }

    // MARK: an address's own host (Swift's URL.host, read off the address)

    @Test fun hostsSwiftAcceptsAreRead() {
        assertEquals("my_host.example.com", LinkPreview.hostOf("https://my_host.example.com/x"))
        assertEquals("example.com:8443", LinkPreview.hostOf("https://example.com:8443/a?b#c"))
        assertEquals("example.com", LinkPreview.hostOf("https://user:pw@example.com/"))
        assertEquals("::1:8080", LinkPreview.hostOf("http://[::1]:8080/"))
        assertEquals("::1", LinkPreview.hostOf("http://[::1]/"))
        assertEquals("example.com", LinkPreview.hostOf("https://example.com:/"))   // an empty port is no port
        assertEquals("example.com", LinkPreview.hostOf("https://example.com?q=1"))
        assertEquals("example.com:80", LinkPreview.hostOf("http://example.com:0080/"))   // Swift's port is a number
        assertEquals("example.com", LinkPreview.hostOf("https://example.com/a b"))   // whitespace after the host is not the host
    }

    @Test fun addressesWithNoHostAreNone() {
        assertNull(LinkPreview.hostOf("https:///nohost"))
        assertNull(LinkPreview.hostOf("https://exa mple.com/"))
        assertNull(LinkPreview.hostOf("https://example.com:99999999999/"))
        assertNull(LinkPreview.hostOf("https://example.com:80a/"))
        assertNull(LinkPreview.hostOf("not an address"))
        assertNull(LinkPreview.hostOf("http://[::1/"))
        // A card is drawn for an underscore host, as on the iPhone.
        assertNotNull(LinkPreview.parse(raw("url" to "https://my_host.example.com/x", "title" to "T")))
    }

    @Test fun aPictureOnScreenIsNeverPushedOut() {
        // More picture cards on screen than the cap: none of them is pushed out (they would refetch each other in a loop).
        var s = LinkPreview.Pictures<Int>()
        for (i in 0 until 14) s = s.onScreen("p$i")
        for (i in 0 until 14) s = s.asking("p$i").keep("p$i", i, since = 0)
        assertEquals(14, s.kept.size)
        for (i in 0 until 14) assertFalse(s.wants("p$i"))
        // Once they leave the screen, the next keep brings it back to the cap, oldest first.
        for (i in 0 until 14) s = s.offScreen("p$i")
        s = s.keep("p14", 14, since = 0)
        assertEquals(12, s.kept.size)
        assertFalse("p0" in s.kept)
        assertTrue(s.shown.isEmpty())
    }

    @Test fun aDropKeepsWhatIsOnScreenCounted() {
        val s = LinkPreview.Pictures<Int>().onScreen("a").onScreen("a").dropped()
        assertEquals(2, s.shown["a"])
        assertEquals(1, s.offScreen("a").shown["a"])
        assertNull(s.offScreen("a").offScreen("a").shown["a"])
    }

    @Test fun noSessionYetIsAskedAgainAndTheOtherRefusalsAreNot() {
        assertTrue(LinkPreview.noSessionYet("https://studio.kosmosplus.com/", pic, null))
        assertTrue(LinkPreview.noSessionYet("https://studio.kosmosplus.com/", pic, ""))
        assertFalse(LinkPreview.noSessionYet("https://studio.kosmosplus.com/", pic, "abc"))
        assertFalse(LinkPreview.noSessionYet("http://studio.local/", pic, null))
        assertFalse(LinkPreview.noSessionYet("https://studio.kosmosplus.com/", "/api/attachment/0123456789abcdef01234567", null))
    }

    @Test fun theCardsTapSurvivesItsClearedSemantics() {
        // As ChatFileCards: the tap is set inside clearAndSetSemantics too, so TalkBack can double-tap the card.
        val src = source("src/main/java/io/kosmos/app/chat/LinkPreviewCard.kt")
        val start = src.indexOf("fun LinkPreviewCard(")
        val end = src.indexOf("\n}\n", start)
        assertTrue("the card's function is found", start >= 0 && end > start)
        val card = src.substring(start, end)
        val from = card.indexOf(".clearAndSetSemantics {")
        val to = card.indexOf("},", from)
        assertTrue("its cleared semantics are found", from >= 0 && to > from)
        val sem = card.substring(from, to)
        assertTrue(sem.contains("contentDescription = LinkPreview.spoken(preview)"))
        assertTrue(sem.contains("role = Role.Button"))
        assertTrue(sem.contains("onClick(label = \"Open\") { open(preview.url); true }"))
    }

    @Test fun aPhotoIsTurnedUprightByItsOrientation() {
        assertEquals(LinkPreview.Turn(0f, false), LinkPreview.turnFor(1))
        assertEquals(LinkPreview.Turn(0f, true), LinkPreview.turnFor(2))
        assertEquals(LinkPreview.Turn(180f, false), LinkPreview.turnFor(3))
        assertEquals(LinkPreview.Turn(180f, true), LinkPreview.turnFor(4))
        assertEquals(LinkPreview.Turn(270f, true), LinkPreview.turnFor(5))
        assertEquals(LinkPreview.Turn(90f, false), LinkPreview.turnFor(6))   // the usual phone photo held upright
        assertEquals(LinkPreview.Turn(90f, true), LinkPreview.turnFor(7))
        assertEquals(LinkPreview.Turn(270f, false), LinkPreview.turnFor(8))
        assertEquals(LinkPreview.Turn(0f, false), LinkPreview.turnFor(0))    // missing or unknown: as is
        assertEquals(LinkPreview.Turn(0f, false), LinkPreview.turnFor(9))
        // Checked as matrices, mirror first then the turn: each must equal the EXIF definition of its orientation.
        fun m(t: LinkPreview.Turn): List<Int> {   // [a b; c d] for x' = a x + b y, y' = c x + d y, y pointing down
            val (c, s) = when (t.degrees.toInt()) { 0 -> 1 to 0; 90 -> 0 to 1; 180 -> -1 to 0; else -> 0 to -1 }
            val f = if (t.mirror) -1 else 1
            return listOf(c * f, -s, s * f, c)
        }
        assertEquals(listOf(0, 1, 1, 0), m(LinkPreview.turnFor(5)))     // transpose: swap x and y
        assertEquals(listOf(0, -1, -1, 0), m(LinkPreview.turnFor(7)))   // transverse: swap and negate
        assertEquals(listOf(-1, 0, 0, 1), m(LinkPreview.turnFor(2)))    // mirror left-right
        assertEquals(listOf(1, 0, 0, -1), m(LinkPreview.turnFor(4)))    // mirror top-bottom
    }

    @Test fun aFetchForACardGoneFromTheScreenIsSkippedNotCounted() {
        val s = LinkPreview.Pictures<Int>().asking("a").skipped("a", since = 0)
        assertTrue(s.wants("a"))
        assertEquals(0, s.tick)
        assertTrue(s.tries.isEmpty())
        assertFalse(LinkPreview.Pictures<Int>().asking("a").dropped().asking("a").skipped("a", since = 0).wants("a"))   // stale: nothing
    }

    // MARK: the rows that carry it

    @Test fun aChatRowCarriesItsPreview() {
        val rows = Chat.parseRows(listOf(mapOf("at" to "2026-12-08T10:00:00Z", "text" to "see northfieldstudio.com", "from" to "dana",
            "preview" to raw("url" to "https://northfieldstudio.com/", "title" to "Northfield"))))
        assertEquals("Northfield", rows.single().preview?.title)
        assertNull(Chat.parseRows(listOf(mapOf("at" to "2026-12-08T10:00:00Z", "text" to "no link"))).single().preview)
    }

    @Test fun aRoomPostCarriesItsPreviewAndAnOutsideRowNever() {
        // As the app's own parse hands it over (maps and lists); plain maps, so no Robolectric for org.json.
        val preview = mapOf("url" to "https://example.com/", "title" to "Example")
        val page = Rooms.parseRoom(mapOf("rows" to listOf(
            mapOf("kind" to "post", "id" to "m1", "at" to "2026-12-08T10:00:00.000Z", "text" to "https://example.com",
                "from" to "dana", "preview" to preview),
            mapOf("kind" to "external", "at" to "2026-12-08T10:01:00.000Z", "text" to "https://example.com",
                "from" to "peer", "preview" to preview))))!!
        assertEquals(2, page.rows.size)
        assertEquals("Example", page.rows.first { it.kind == Rooms.Kind.POST }.preview?.title)
        assertNull(page.rows.first { it.kind == Rooms.Kind.EXTERNAL }.preview)
    }

    @Test fun theNewestCardsPictureIsPartOfTheFollowKey() {
        val pic = LinkPreview.imagePrefix + "https%3A%2F%2Fexample.com%2Fa.png"
        val withPic = LinkPreview.Preview("https://example.com/a", "Example", "T", null, pic)
        assertFalse(LinkPreview.newestPictureKept(null, mapOf(pic to 1)))
        assertFalse(LinkPreview.newestPictureKept(withPic.copy(image = null), mapOf(pic to 1)))
        assertFalse(LinkPreview.newestPictureKept(withPic, emptyMap<String, Int>()))
        assertTrue(LinkPreview.newestPictureKept(withPic, mapOf(pic to 1)))
        // A time-less row last (the account line, a not-picked-up line) is not the newest message: the card above it is.
        val card = Chat.Row("m1", "2026-12-08T10:00:00Z", 1L, "see example.com", Chat.Who.AGENT, preview = withPic)
        val line = Chat.Row("acct", null, null, "Signed in as the work account", Chat.Who.KOSMOS)
        val thread = Chat.Thread(listOf(card, line), olderCount = 0)
        assertEquals("m1", Chat.newestRow(thread)?.id)
        assertTrue(LinkPreview.newestPictureKept(Chat.newestRow(thread)?.preview, mapOf(pic to 1)))
        assertEquals("2|m1", Chat.followKey(thread))
        assertNull(Chat.newestRow(Chat.Thread(listOf(line), olderCount = 0)))
        val src = java.io.File("src/main/java/io/kosmos/app/chat/ChatScreen.kt").readText()
        assertTrue("the picture is the newest row's, by Chat.newestRow", src.contains("val newestPreview = Chat.newestRow(thread)?.preview"))
        assertTrue("the follow key carries it", Regex("""state\.unsureKey \+\s*"\|" \+ newestPicture""").containsMatchIn(src))
    }
}
