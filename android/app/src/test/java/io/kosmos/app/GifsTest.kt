package io.kosmos.app

import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.GifPreviewer
import io.kosmos.app.board.Gifs
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#11478: /giphy in the Android composers. The command as the board reads it, the desktop's words for each case, the
 * three board routes (the phone never names GIPHY), the preview's run through search, picture, Shuffle, Cancel and Send
 * (GifPreviewer with a scripted board, on one thread), and the GIF's copy riding the chat's and the room's own send.
 */
class GifsTest {

    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"
    private val gif89 = "GIF89a....".toByteArray(Charsets.ISO_8859_1)

    // MARK: the command

    @Test fun onlyTheExactWordFirstInTheBoxIsTheCommand() {
        assertEquals("high five", Gifs.command("/giphy high five"))
        assertEquals("any case, spaces around it and between the words folded", "high five", Gifs.command("  /GIPHY   high \n five  "))
        assertEquals("the bare word is the command with no words", "", Gifs.command("/giphy"))
        assertEquals("", Gifs.command(" /giphy   "))
        assertNull("a longer word is ordinary text", Gifs.command("/giphys cats"))
        assertNull("not first: ordinary text", Gifs.command("hello /giphy cats"))
        assertNull(Gifs.command("giphy cats"))
        assertNull(Gifs.command(""))
    }

    @Test fun typedSaysTheDesktopsWordsAndKeepsTheBoxForNoWordsOrTooMany() {
        assertEquals(Gifs.Typed.Words, Gifs.typed("hi there"))
        assertEquals(Gifs.Typed.Line("Type some words after /giphy, like /giphy high five."), Gifs.typed("/giphy"))
        assertEquals(Gifs.Typed.Open("a".repeat(50)), Gifs.typed("/giphy " + "a".repeat(50)))
        assertEquals("over the board's 50", Gifs.Typed.Line("Keep the words after /giphy to 50 characters or fewer."),
            Gifs.typed("/giphy " + "a".repeat(51)))
        assertEquals(Gifs.Typed.Open("party time"), Gifs.typed("/Giphy party   time"))
    }

    // MARK: the routes: all on the Mac's board, never GIPHY

    @Test fun searchGoesToTheBoardWithTheWordsAndOffset() {
        val r = Gifs.searchRequest(mac, "tok", "high five", 3)!!
        assertEquals("POST", r.method)
        assertEquals("https://studio.kosmosplus.com/api/gifs/search", r.url)
        assertEquals(mapOf("q" to "high five", "offset" to 3), r.body)
        assertEquals("same-origin", r.headers["Sec-Fetch-Site"])
        assertNull("no session: nothing asked", Gifs.searchRequest(mac, null, "x", 0))
        assertNull("past the board's last offset", Gifs.searchRequest(mac, "tok", "x", 50))
        assertNull(Gifs.searchRequest(mac, "tok", "x", -1))
        assertNull(Gifs.searchRequest(mac, "tok", "", 0))
    }

    @Test fun thePictureComesOnlyFromTheBoardsOwnImageRoute() {
        val src = "/api/gifs/image?url=https%3A%2F%2Fmedia1.giphy.com%2Fmedia%2Fabc%2F200.gif"
        val r = Gifs.pictureRequest(mac, "tok", src)!!
        assertEquals("GET", r.method)
        assertEquals("https://studio.kosmosplus.com$src", r.url)
        assertNull("GIPHY itself is never asked", Gifs.pictureRequest(mac, "tok", "https://media1.giphy.com/media/abc/200.gif"))
        assertNull("another route", Gifs.pictureRequest(mac, "tok", "/api/unfurl/image?url=x"))
        assertNull("a second query added", Gifs.pictureRequest(mac, "tok", "$src&x=1"))
        assertNull("no address at all", Gifs.pictureRequest(mac, "tok", "/api/gifs/image?url="))
    }

    @Test fun sendCopiesIntoTheConversationsOwnAttachments() {
        val a = Gifs.copyRequest(mac, "tok", Gifs.Scope.AGENT, "dana", "https://i.giphy.com/abc.gif", "high five")!!
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/gif", a.url)
        assertEquals(mapOf("url" to "https://i.giphy.com/abc.gif", "words" to "high five", "user" to ""), a.body)
        // GIPHY's creator rides the copy, as the desktop sends it, so the posted line credits them (engine messageText).
        val by = Gifs.copyRequest(mac, "tok", Gifs.Scope.AGENT, "dana", "https://i.giphy.com/abc.gif", "w", "jane_doe")!!
        assertEquals("jane_doe", by.body!!["user"])
        assertEquals("a name the board would refuse is not sent", "",
            Gifs.copyRequest(mac, "tok", Gifs.Scope.AGENT, "dana", "https://i.giphy.com/abc.gif", "w", "a b")!!.body!!["user"])
        assertEquals(Gifs.sendTimeoutMs, a.timeoutMs)
        val p = Gifs.copyRequest(mac, "tok", Gifs.Scope.PROJECT, "spring-catalogue", "https://i.giphy.com/abc.gif", "w")!!
        assertEquals("https://studio.kosmosplus.com/api/project/spring-catalogue/gif", p.url)
        assertNull("a name the app refuses", Gifs.copyRequest(mac, "tok", Gifs.Scope.AGENT, "../x", "https://i.giphy.com/a.gif", "w"))
        assertNull("not https", Gifs.copyRequest(mac, "tok", Gifs.Scope.AGENT, "dana", "http://i.giphy.com/a.gif", "w"))
    }

    // MARK: the board's answers

    private fun found(id: String = "abc", src: String = "/api/gifs/image?url=p-$id", title: String = "High Five", user: Any? = "") = mapOf(
        "ok" to true, "attribution" to "Powered by GIPHY",
        "gif" to mapOf("id" to id, "title" to title, "user" to user, "preview" to mapOf("src" to src, "width" to 200, "height" to 150),
            "send" to mapOf("url" to "https://i.giphy.com/$id.gif", "width" to 480, "height" to 360)),
    )

    @Test fun searchAnswersReadAsTheDesktopReadsThem() {
        val shown = Gifs.searchAnswer(200, found()) as Gifs.Found.Shown
        assertEquals(Gifs.Gif("abc", "High Five", "/api/gifs/image?url=p-abc", 200, 150, "https://i.giphy.com/abc.gif"), shown.gif)
        assertEquals(Gifs.Found.None, Gifs.searchAnswer(200, mapOf("ok" to true, "gif" to null)))
        // GIPHY's creator: kept when the board's rule takes it, drawn as "by <user>"; anything else is no credit.
        val credited = (Gifs.searchAnswer(200, found(user = "jane_doe")) as Gifs.Found.Shown).gif
        assertEquals("jane_doe", credited.user)
        assertEquals("by jane_doe", Gifs.byLine(credited))
        assertNull(Gifs.byLine(shown.gif))
        for (bad in listOf("<b>x</b>", "_lead", "a__b", "a-_b", "a".repeat(51), 7, null))
            assertEquals("not a creator name: $bad", "", (Gifs.searchAnswer(200, found(user = bad)) as Gifs.Found.Shown).gif.user)
        assertEquals("a picture address that is not the board's own: treated as none", Gifs.Found.None,
            Gifs.searchAnswer(200, found(src = "https://media1.giphy.com/x.gif")))
        // Search unavailable: the board's own sentence, as the desktop says it.
        assertEquals(Gifs.Found.Refused("Could not search: GIF search needs this computer connected to Kosmos+."),
            Gifs.searchAnswer(409, mapOf("ok" to false, "because" to "GIF search needs this computer connected to Kosmos+")))
        assertEquals(Gifs.Found.Refused("Could not search: GIF search failed; try again."),
            Gifs.searchAnswer(500, mapOf("error" to "GIF search failed; try again")))
        assertEquals("no answer", Gifs.Found.Refused("Could not search for a GIF. Try again in a moment."), Gifs.searchAnswer(0, null))
    }

    @Test fun copyAnswersAndPictureBytes() {
        assertEquals(Gifs.Copied.Kept("a1b2", "GIF: high five (Powered by GIPHY)"), Gifs.copyAnswer(200,
            mapOf("ok" to true, "attachment" to mapOf("id" to "a1b2"), "text" to "GIF: high five (Powered by GIPHY)")))
        assertEquals(Gifs.Copied.Refused("Could not send: that GIF is too large to send; Shuffle for another."),
            Gifs.copyAnswer(409, mapOf("ok" to false, "because" to "that GIF is too large to send; Shuffle for another")))
        assertEquals(Gifs.Copied.Refused("Could not send that GIF. Try again."), Gifs.copyAnswer(0, null))
        assertTrue(Gifs.pictureOk(200, "image/gif", gif89))
        assertFalse("another type", Gifs.pictureOk(200, "image/png", gif89))
        assertFalse("labelled a GIF, not one", Gifs.pictureOk(200, "image/gif", "<html>".toByteArray()))
        assertFalse(Gifs.pictureOk(404, "image/gif", gif89))
    }

    @Test fun shuffleWalksTheResultsThenStartsAgain() {
        val g = (Gifs.searchAnswer(200, found()) as Gifs.Found.Shown).gif
        val at = Gifs.Preview("w", offset = 3, gif = g, loaded = true, busy = false)
        assertEquals(4, Gifs.shuffleOffset(at))
        assertEquals("past the board's last result: the first again", 0, Gifs.shuffleOffset(at.copy(offset = 49)))
        assertEquals("ran out (-1): the first again", 0, Gifs.shuffleOffset(at.copy(offset = -1)))
        assertEquals("nothing shown and nothing failed: the same one", 0, Gifs.shuffleOffset(Gifs.Preview("w", offset = -1, busy = false)))
        assertEquals("a picture that failed is passed over", 4, Gifs.shuffleOffset(Gifs.Preview("w", offset = 3, failed = true, busy = false)))
    }

    @Test fun againLineEndsTheSentenceOnce() {
        assertEquals("Not posted. To send a GIF again, type /giphy again.", Gifs.againLine("Not posted."))
        assertEquals("Not posted. To send a GIF again, type /giphy again.", Gifs.againLine("Not posted"))
    }

    // MARK: the preview, run against a scripted board

    private class Board(vararg replies: BoardReply) {
        val asked = mutableListOf<BoardRequest>()
        val left = ArrayDeque(replies.toList())
        var pictures = mutableListOf<BoardRequest>()
        var picture: BoardBytes? = null
    }

    private fun previewer(b: Board, scope: Gifs.Scope = Gifs.Scope.AGENT, owner: String = "dana", decode: (ByteArray) -> String? = { "drawn" }) =
        GifPreviewer(mac, scope, owner, { "tok" },
            ask = { r -> b.asked += r; b.left.removeFirst() },
            fetch = { r -> b.pictures += r; b.picture ?: BoardBytes(200, "image/gif", "GIF89a....".toByteArray(Charsets.ISO_8859_1)) },
            decode = { decode(it) },
            runIn = CoroutineScope(Job() + Dispatchers.Unconfined))

    private fun ok(body: Map<String, Any?>) = BoardReply(200, body, contentType = json)

    @Test fun openSearchesThroughTheBoardAndOffersSendOnlyOnceThePictureIsDrawn() {
        val b = Board(ok(found()))
        val g = previewer(b)
        g.open("high five")
        val s = g.state.value!!
        assertEquals("drawn", s.picture)
        assertTrue(s.preview.sendOn)
        assertTrue(s.preview.shuffleOn)
        assertEquals("Showing a GIF for \"high five\". Send, Shuffle or Cancel.", s.preview.line)
        assertEquals(listOf("https://studio.kosmosplus.com/api/gifs/search"), b.asked.map { it.url })
        assertEquals("https://studio.kosmosplus.com/api/gifs/image?url=p-abc", b.pictures.single().url)
        assertTrue("every request is to this Mac", (b.asked + b.pictures).all { it.url.startsWith(mac) && "giphy.com" !in it.url.substringBefore('?') })
    }

    @Test fun aPictureThatWillNotDrawKeepsSendOffAndSaysShuffle() {
        val b = Board(ok(found()))
        val g = previewer(b, decode = { null })
        g.open("x")
        val p = g.state.value!!.preview
        assertFalse(p.sendOn)
        assertTrue(p.shuffleOn)
        assertEquals("That GIF did not load. Shuffle for another, or Cancel.", p.line)
    }

    @Test fun nothingFoundSaysSoAndShuffleIsOff() {
        val b = Board(ok(mapOf("ok" to true, "gif" to null)))
        val g = previewer(b)
        g.open("zzqx")
        val p = g.state.value!!.preview
        assertEquals("No GIF found for \"zzqx\". Cancel and try other words.", p.line)
        assertFalse(p.shuffleOn); assertFalse(p.sendOn)
        g.shuffle()
        assertEquals("Shuffle asks nothing more", 1, b.asked.size)
    }

    @Test fun searchUnavailableSaysTheBoardsSentence() {
        val b = Board(BoardReply(409, mapOf("ok" to false, "because" to "GIF search is off for this plan"), contentType = json))
        val g = previewer(b)
        g.open("x")
        assertEquals("Could not search: GIF search is off for this plan.", g.state.value!!.preview.line)
        assertFalse(g.state.value!!.preview.sendOn)
    }

    @Test fun shuffleAsksForTheNextAndTheRunOutLineKeepsTheShownOne() {
        val b = Board(ok(found("a")), ok(found("b")), ok(mapOf("ok" to true, "gif" to null)))
        val g = previewer(b)
        g.open("w")
        g.shuffle()
        assertEquals("b", g.state.value!!.preview.gif!!.id)
        g.shuffle()
        val p = g.state.value!!.preview
        assertEquals(listOf(0, 1, 2), b.asked.map { it.body!!["offset"] })
        assertEquals("No more GIFs for \"w\". You can still send this one, or Shuffle to start again from the first.", p.line)
        assertTrue("the shown one can still be sent", p.sendOn)
        assertEquals(0, Gifs.shuffleOffset(p))
    }

    @Test fun cancelThrowsThePreviewAwayAndSendsNothing() {
        val b = Board(ok(found()))
        val g = previewer(b)
        g.open("w")
        assertTrue(g.cancel())
        assertNull(g.state.value)
        assertEquals(1, b.asked.size)
    }

    @Test fun aSecondGiphyReplacesTheFirst() {
        val b = Board(ok(found("a")), ok(found("b")))
        val g = previewer(b)
        g.open("one"); g.open("two")
        assertEquals("two", g.state.value!!.preview.words)
        assertEquals("b", g.state.value!!.preview.gif!!.id)
    }

    @Test fun sendCopiesThenHandsTheCopyToTheComposersSendAndCloses() {
        val b = Board(ok(found()), ok(mapOf("ok" to true, "attachment" to mapOf("id" to "f00d"), "text" to "GIF: w (Powered by GIPHY)")))
        val g = previewer(b)
        g.open("w")
        val posted = mutableListOf<Pair<String, String>>()
        g.send({ false }) { id, text -> posted += id to text; null }
        assertEquals(listOf("f00d" to "GIF: w (Powered by GIPHY)"), posted)
        assertNull("the preview is gone once sent", g.state.value)
        assertEquals("https://studio.kosmosplus.com/api/agent/dana/gif", b.asked[1].url)
        assertEquals("https://i.giphy.com/abc.gif", b.asked[1].body!!["url"])
    }

    @Test fun aRefusedCopyKeepsThePreviewToTryAgain() {
        val b = Board(ok(found()), BoardReply(409, mapOf("ok" to false, "because" to "we could not fetch that GIF"), contentType = json))
        val g = previewer(b)
        g.open("w")
        var posted = false
        g.send({ false }) { _, _ -> posted = true; null }
        assertFalse(posted)
        val p = g.state.value!!.preview
        assertEquals("Could not send: we could not fetch that GIF.", p.line)
        assertTrue(p.sendOn)
    }

    @Test fun aSendInTheAirKeepsThePreviewAndSendsTheSameCopyOnce() {
        val b = Board(ok(found()), ok(mapOf("ok" to true, "attachment" to mapOf("id" to "f00d"), "text" to "GIF: w (Powered by GIPHY)")))
        val g = previewer(b)
        g.open("w")
        var busy = true
        val posted = mutableListOf<String>()
        g.send({ busy }) { id, _ -> posted += id; null }
        assertEquals("Still sending. Press Send again in a moment.", g.state.value!!.preview.line)
        assertEquals("nothing copied while a send is in the air", 1, b.asked.size)
        busy = false
        g.send({ busy }) { id, _ -> posted += id; null }
        assertEquals(listOf("f00d"), posted)
    }

    /** A send that starts while the copy is on its way: the preview stays with its copy, and the next Send posts that
     *  copy without copying again. */
    @Test fun aSendStartedDuringTheCopyKeepsThePreviewAndItsCopy() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val asked = mutableListOf<BoardRequest>()
        val replies = ArrayDeque(listOf(ok(found())))
        val g = GifPreviewer(mac, Gifs.Scope.PROJECT, "website", { "tok" },
            ask = { r -> asked += r; replies.removeFirstOrNull() ?: gate.await() },
            fetch = { BoardBytes(200, "image/gif", gif89) }, decode = { "drawn" },
            runIn = CoroutineScope(Job() + Dispatchers.Unconfined))
        g.open("w")
        var busy = false
        val posted = mutableListOf<String>()
        g.send({ busy }) { id, _ -> posted += id; null }
        busy = true   // a typed post went while the copy was being made
        gate.complete(ok(mapOf("ok" to true, "attachment" to mapOf("id" to "f00d"), "text" to "GIF: w (Powered by GIPHY)")))
        assertTrue("nothing posted over the post in the air", posted.isEmpty())
        val kept = g.state.value!!.preview
        assertEquals("Still sending. Press Send again in a moment.", kept.line)
        assertEquals("f00d", kept.copied?.attachment)
        assertTrue(kept.sendOn)
        busy = false
        g.send({ busy }) { id, _ -> posted += id; null }
        assertEquals(listOf("f00d"), posted)
        assertEquals("copied once: search and one copy", 2, asked.size)
        assertNull(g.state.value)
    }

    @Test fun aComposerThatDoesNotTakeTheGifKeepsThePreview() {
        val b = Board(ok(found()), ok(mapOf("ok" to true, "attachment" to mapOf("id" to "f00d"), "text" to "GIF: w (Powered by GIPHY)")))
        val g = previewer(b)
        g.open("w")
        g.send({ false }) { _, _ -> Gifs.sendFailed }
        val p = g.state.value!!.preview
        assertEquals("f00d", p.copied?.attachment)
        assertEquals("the composer's own reason, not a send in the air", Gifs.sendFailed, p.line)
        assertTrue(p.sendOn)
    }

    @Test fun theComposerSaysWhyItDidNotTakeTheGif() {
        // Chat: a choice press in the air clears in a moment; an ended chat or a refused message never will.
        assertNull(Gifs.chatRefusal(alive = true, queued = true, pressing = false))
        assertEquals(Gifs.stillSending, Gifs.chatRefusal(alive = true, queued = false, pressing = true))
        assertEquals(Gifs.sendFailed, Gifs.chatRefusal(alive = true, queued = false, pressing = false))
        assertEquals(Gifs.sendFailed, Gifs.chatRefusal(alive = false, queued = false, pressing = true))
        // Room: the typed post's gate (Rooms.canPost): one post at a time, and only into a room that was read.
        assertNull(Gifs.roomRefusal(alive = true, sending = false, read = true))
        assertEquals(Gifs.stillSending, Gifs.roomRefusal(alive = true, sending = true, read = true))
        assertEquals(Gifs.sendFailed, Gifs.roomRefusal(alive = true, sending = false, read = false))
        assertEquals(Gifs.sendFailed, Gifs.roomRefusal(alive = false, sending = false, read = true))
    }

    @Test fun cancelWhileCopyingWaits() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val replies = ArrayDeque(listOf(ok(found())))
        val g = GifPreviewer(mac, Gifs.Scope.AGENT, "dana", { "tok" },
            ask = { replies.removeFirstOrNull() ?: gate.await() },
            fetch = { BoardBytes(200, "image/gif", gif89) }, decode = { "drawn" },
            runIn = CoroutineScope(Job() + Dispatchers.Unconfined))
        g.open("w")
        g.send({ false }) { _, _ -> null }
        assertFalse("not while the copy is on its way", g.cancel())
        assertEquals("Sending, one moment.", g.state.value!!.preview.line)
        gate.complete(BoardReply(0, null))
        assertTrue(g.cancel())
    }

    @Test fun aSecondGiphyWhileCopyingIsRefusedSoTheCopyIsSent() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val replies = ArrayDeque(listOf(ok(found())))
        val g = GifPreviewer(mac, Gifs.Scope.AGENT, "dana", { "tok" },
            ask = { replies.removeFirstOrNull() ?: gate.await() },
            fetch = { BoardBytes(200, "image/gif", gif89) }, decode = { "drawn" },
            runIn = CoroutineScope(Job() + Dispatchers.Unconfined))
        g.open("first")
        val posted = mutableListOf<String>()
        g.send({ false }) { id, _ -> posted += id; null }
        assertFalse("refused while the copy is on its way", g.open("second"))
        assertEquals("first", g.state.value!!.preview.words)
        assertEquals("Sending, one moment.", g.state.value!!.preview.line)
        gate.complete(ok(mapOf("ok" to true, "attachment" to mapOf("id" to "f00d"), "text" to "GIF: first (Powered by GIPHY)")))
        assertEquals(listOf("f00d"), posted)
        assertTrue("and opens once it has gone", g.open("second"))
    }

    // MARK: the copy rides the composers' own sends

    @Test fun theChatSendsTheCopyAsAnAttachmentAndTryAgainKeepsIt() = runBlocking {
        val replies = ArrayDeque(listOf(BoardReply(409, mapOf("error" to "busy"), contentType = json),
            BoardReply(200, mapOf("delivery" to mapOf("state" to "placed"), "recorded" to false), contentType = json)))
        val asked = mutableListOf<BoardRequest>()
        val p = ChatPoller(mac, "dana", { r -> asked += r; replies.removeFirst() }, { "tok" })
        assertTrue(p.send("GIF: w (Powered by GIPHY)", attachments = listOf("f00d")))
        p.retryPending(p.state.value.pending.single().id)
        assertEquals(2, asked.size)
        asked.forEach { assertEquals(listOf("f00d"), it.body!!["attachments"]) }
        assertNull("a plain send carries no attachments key", Chat.sendRequest(mac, "dana", "tok", "hi")!!.body!!["attachments"])
    }

    @Test fun queueStandsTheBubbleAtOnceOrSaysNoWithoutAsking() {
        val asked = mutableListOf<BoardRequest>()
        val p = ChatPoller(mac, "dana", { r -> asked += r; BoardReply(0, null) }, { "tok" })
        val q = p.queue("GIF: w (Powered by GIPHY)", attachments = listOf("f00d"))!!
        assertEquals(listOf("f00d"), q.attachments)
        assertEquals("the bubble stands before anything is posted", listOf(q), p.state.value.pending)
        assertTrue(asked.isEmpty())
        assertNull("words the board would never take", p.queue("   ", attachments = listOf("f00d")))
    }

    @Test fun aGifArrivingWhileARoomPostIsOnItsWaySaysSo() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val p = RoomsPoller({ gate.await() }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        val job = launch { p.submit(mac, "website", "typed words") }
        withTimeout(5_000) { while (p.boxes.value["website"]?.sending != true) yield() }
        p.submit(mac, "website", "GIF: w (Powered by GIPHY)", listOf("f00d"))
        assertEquals("A post is still on its way, so the GIF was not posted. To send a GIF again, type /giphy again.",
            p.boxes.value["website"]!!.line)
        assertNull("its line is not handed back into the box", p.returned.value["website"])
        gate.complete(BoardReply(200, mapOf("ok" to true), contentType = json))
        job.join()
    }

    @Test fun anUnsureRoomGifIsNotToldToSendAgain() = runBlocking {
        val p = RoomsPoller({ BoardReply(0, null) }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        p.submit(mac, "website", "GIF: w (Powered by GIPHY)", listOf("f00d"))
        assertEquals("it may be in the room already: the desktop adds no ending", Rooms.unsureLine, p.boxes.value["website"]?.line)
    }

    @Test fun theRoomPostsTheCopyAsAnAttachmentAndNeverPutsItsLineInTheBox() = runBlocking {
        val gate = CompletableDeferred<BoardReply>()
        val asked = mutableListOf<BoardRequest>()
        val p = RoomsPoller({ r -> asked += r; gate.await() }, { "tok" }, sleep = { yield() })
        p.macIs(mac)
        p.setDraft("website", "typed while the preview was open")
        val job = launch { p.submit(mac, "website", "GIF: w (Powered by GIPHY)", listOf("f00d")) }
        withTimeout(5_000) { while (p.boxes.value["website"]?.sending != true) yield() }
        gate.complete(BoardReply(403, mapOf("error" to "it is quiet hours"), contentType = json))
        job.join()
        assertEquals(listOf("f00d"), asked.single().body!!["attachments"])
        assertNull("the GIF's line is not typed words: nothing handed back", p.returned.value["website"])
        assertTrue(p.boxes.value["website"]!!.line!!.endsWith("To send a GIF again, type /giphy again."))
        assertEquals("what was typed is kept", "typed while the preview was open", p.drafts.value["website"])
        assertNull("a plain post carries no attachments key", Rooms.postRequest(mac, "p", "hi", "tok")!!.body!!["attachments"])
        assertNotNull(Rooms.postRequest(mac, "p", "hi", "tok", listOf("a"))!!.body!!["attachments"])
    }
}
