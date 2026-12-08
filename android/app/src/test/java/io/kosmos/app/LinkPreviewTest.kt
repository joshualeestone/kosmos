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
        assertNull(img("/api/unfurl/image?url=../../secret"))   // not a board path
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

    @Test fun pictureDecodedAtMost900OnTheLongerSide() {
        assertEquals(1, LinkPreview.sampleSize(800, 600))
        assertEquals(1, LinkPreview.sampleSize(900, 900))
        assertEquals(2, LinkPreview.sampleSize(1200, 800))
        assertEquals(4, LinkPreview.sampleSize(600, 3000))
        assertEquals(1, LinkPreview.sampleSize(0, 100))
        for ((w, h) in listOf(4032 to 3024, 901 to 10, 10 to 7200)) assertTrue(maxOf(w, h) / LinkPreview.sampleSize(w, h) <= 900)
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

    @Test fun aFailedAnswerIsAskedForAgainWhenDrawnAgain() {
        val s = LinkPreview.Pictures<Int>().asking("a")
        assertTrue(s.failed("a", since = 0).wants("a"))
        val later = s.dropped().asking("a")
        assertFalse(later.failed("a", since = 0).wants("a"))   // an answer from before a drop changes nothing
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
}
