package io.kosmos.app

import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.LinkPreview
import io.kosmos.app.chat.LinkPreviewPictures
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 (audit item 1): the link preview picture loop (LinkPreviewPictures.want) with a fake fetch and a decode
 * that reads the bytes as text, everything on one thread (Dispatchers.Unconfined), so each ask settles before the next
 * line. Pins what the answer does to the store: kept, settled, retried (and how often), and not kept after a drop.
 */
class LinkPreviewPicturesTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val pic = "/api/unfurl/image?url=https%3A%2F%2Fexample.com%2Fa.jpg"

    private class Fake(var answer: BoardBytes) {
        val asked = mutableListOf<BoardRequest>()
        fun fetch(r: BoardRequest, cap: Int): BoardBytes { asked += r; assertEquals(LinkPreview.pictureMaxBytes, cap); return answer }
    }

    /** A loader whose card for [pic] is on screen ([onScreen] true), as a drawn card registers itself (LinkPreviewUnder):
     *  a fetch is only made for a picture some card on screen still shows. */
    private fun loader(fake: Fake, mac: String = this.mac, cookie: suspend () -> String? = { "abc" },
                       decode: (ByteArray) -> String? = { String(it) }, waits: MutableList<Long> = mutableListOf(),
                       onScreen: Boolean = true): LinkPreviewPictures<String> =
        LinkPreviewPictures(mac, cookie, CoroutineScope(Job() + Dispatchers.Unconfined), fake::fetch, decode,
            io = Dispatchers.Unconfined, pause = { waits += it }, warn = { _, _ -> }).also { if (onScreen) it.onScreen(pic) }

    private fun image(text: String) = BoardBytes(200, "image/jpeg", text.toByteArray())

    @Test fun aPictureIsFetchedThroughTheMacAndKept() {
        val fake = Fake(image("PIC"))
        val l = loader(fake)
        l.want(pic)
        assertEquals("PIC", l.store.value.kept[pic])
        assertEquals(1, fake.asked.size)
        assertEquals("https://studio.kosmosplus.com" + pic, fake.asked.single().url)
        l.want(pic)
        assertEquals("kept: not fetched again", 1, fake.asked.size)
    }

    @Test fun aRefusalIsSettledAndNotFetchedAgain() {
        val fake = Fake(BoardBytes(404, "text/plain", null))
        val l = loader(fake)
        l.want(pic); l.want(pic)
        assertEquals(1, fake.asked.size)
        assertFalse(l.store.value.wants(pic))
        assertNull(l.store.value.kept[pic])
    }

    @Test fun aServerErrorIsRetriedThreeTimesSpacedThenSettled() {
        val fake = Fake(BoardBytes(503, "text/html", null))
        val waits = mutableListOf<Long>()
        val l = loader(fake, waits = waits)
        repeat(6) { l.want(pic) }   // the card asking again each time the store says to
        assertEquals("the first ask and three retries", 4, fake.asked.size)
        assertEquals("no wait after the last retry: it settles at once", listOf(3_000L, 6_000L, 9_000L), waits)
        assertEquals(3, l.store.value.tick)
        assertFalse(l.store.value.wants(pic))
    }

    @Test fun noSessionYetIsRetriedAndThenFetched() {
        val fake = Fake(image("PIC"))
        var cookie: String? = null
        val l = loader(fake, cookie = { cookie })
        l.want(pic)
        assertTrue(fake.asked.isEmpty())
        assertTrue("asked again once the session may be there", l.store.value.wants(pic))
        cookie = "abc"
        l.want(pic)
        assertEquals("PIC", l.store.value.kept[pic])
    }

    @Test fun anHttpMacIsNeverAskedAndSettles() {
        val fake = Fake(image("PIC"))
        val l = loader(fake, mac = "http://studio.local/")
        l.want(pic)
        assertTrue(fake.asked.isEmpty())
        assertFalse(l.store.value.wants(pic))
    }

    @Test fun aPictureThatWillNotDecodeSettles() {
        val fake = Fake(image("not really a picture"))
        val l = loader(fake, decode = { null })
        l.want(pic); l.want(pic)
        assertEquals(1, fake.asked.size)
        assertFalse(l.store.value.wants(pic))
    }

    @Test fun aDecoderThatThrowsSettles() {
        val fake = Fake(image("bad"))
        val l = loader(fake, decode = { throw IllegalArgumentException("not a picture") })
        l.want(pic); l.want(pic)
        assertEquals("settled, not retried", 1, fake.asked.size)
        assertFalse(l.store.value.wants(pic))
        assertEquals(0, l.store.value.tick)
    }

    @Test fun aPictureLandingAfterADropIsNotKept() = runBlocking {
        val fake = Fake(image("PIC"))
        val gate = CompletableDeferred<String?>()
        val l = loader(fake, cookie = { gate.await() })
        l.want(pic)   // waits on the cookie
        l.drop()
        gate.complete("abc")
        assertNull(l.store.value.kept[pic])
        assertTrue("asked again after the drop", l.store.value.wants(pic))
    }

    @Test fun aCancelledScopeWritesNothing() = runBlocking {
        val fake = Fake(image("PIC"))
        val gate = CompletableDeferred<String?>()
        val scope = CoroutineScope(Job() + Dispatchers.Unconfined)
        var paused = false
        var warned = false
        val l = LinkPreviewPictures(mac, { gate.await() }, scope, fake::fetch, { String(it) }, io = Dispatchers.Unconfined,
            pause = { paused = true }, warn = { _, _ -> warned = true })
        l.onScreen(pic)
        l.want(pic)
        val asking = l.store.value
        assertEquals(LinkPreview.Pictures<String>().onScreen(pic).asking(pic), asking)
        scope.cancel()   // the chat closed
        gate.complete("abc")
        assertTrue(fake.asked.isEmpty())
        // Nothing written after the ask: not kept, not retried, not counted, not warned about (a swallowed cancellation
        // would come back as a retry and change the store).
        assertEquals(asking, l.store.value)
        assertFalse(paused)
        assertFalse(warned)
    }

    @Test fun aCardNoLongerOnScreenIsNotFetched() {
        val fake = Fake(image("PIC"))
        val l = loader(fake, onScreen = false)
        l.want(pic)
        assertTrue(fake.asked.isEmpty())
        assertTrue("asked again when a card is drawn", l.store.value.wants(pic))
        assertEquals(0, l.store.value.tick)
        l.onScreen(pic); l.want(pic)
        assertEquals("PIC", l.store.value.kept[pic])
    }

    @Test fun onlyRealMemoryPressureDrops() {
        assertTrue(LinkPreview.dropsOnTrim(10))   // RUNNING_LOW
        assertTrue(LinkPreview.dropsOnTrim(15))   // RUNNING_CRITICAL
        assertTrue(LinkPreview.dropsOnTrim(40))   // BACKGROUND, the one still sent from Android 14
        assertTrue(LinkPreview.dropsOnTrim(80))   // COMPLETE
        assertFalse(LinkPreview.dropsOnTrim(5))   // RUNNING_MODERATE
        assertFalse(LinkPreview.dropsOnTrim(20))  // UI_HIDDEN: a short trip away keeps the cards
    }
}
