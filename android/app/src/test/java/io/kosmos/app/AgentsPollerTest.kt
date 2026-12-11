package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.AgentsPoller
import io.kosmos.app.board.BoardBytes
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 slice 2, review 1: the Agents tab's read loop (AgentsPoller) with scripted answers: a cold launch on the
 * gate page is never covered or reloaded, and a picture fetch cancelled with its run changes nothing while a real miss
 * counts.
 */
class AgentsPollerTest {

    private val host = "login.kosmosplus.com"
    private val mac = "https://studio.kosmosplus.com/"
    private val json = "application/json"

    private fun list(vararg sessions: String, avatar: Boolean = false) = BoardReply(200, mapOf("agents" to sessions.map {
        mapOf("sessionName" to it, "state" to "idle", "hasAvatar" to avatar, "avatarVer" to "1")
    }), contentType = json)

    /** Answers [script] in order, then waits until cancelled (a read in the air when the run ends). */
    private fun scripted(vararg script: BoardReply): Pair<suspend (BoardRequest) -> BoardReply, MutableList<String>> {
        val asked = mutableListOf<String>()
        val left = ArrayDeque(script.toList())
        val answer: suspend (BoardRequest) -> BoardReply = { r -> asked.add(r.url); left.removeFirstOrNull() ?: awaitCancellation() }
        return answer to asked
    }

    private fun poller(
        status: suspend (BoardRequest) -> BoardReply,
        picture: suspend (BoardRequest) -> BoardBytes = { BoardBytes(404, null, null) },
        cookie: suspend (String) -> String? = { "tok" },
    ) = AgentsPoller(host, status, picture, cookie = cookie, now = { 1L }, sleep = { yield() })

    @Test fun theHandBackReadsOnAndTheListComesBack() = runBlocking {
        val (status, asked) = scripted(
            list("dana"), BoardReply(200, null, contentType = "text/html"),   // the hand-back
            BoardReply(401, null, contentType = json),                       // still signed out
            list("dana"),                                                    // signed in on the board page
        )
        val p = poller(status)
        p.pageSettled(mac, failed = false)
        val effects = mutableListOf<Agents.Effect>()
        val job = launch { p.run { effects.add(it) } }
        withTimeout(5_000) { while (asked.size < 5) yield() }   // the four scripted answers, and the fifth read waiting
        assertEquals("one load, the hand-back's: no reload loop", listOf<Agents.Effect>(Agents.Effect.LoadBoard(mac)), effects)
        assertEquals(mac + "api/status", asked[0])
        assertFalse("the hand-back is taken down", p.state.value.boardOver)
        assertTrue(Agents.listShown(true, p.state.value))
        job.cancel(); job.join()
    }

    // kosmos#8046: a chat put back after a recreation, into a new poller, before its board page settles (AgentsHost
    // restores during the first composition): the loop reads the list under it, and the chat shows once it is up.
    @Test fun aChatPutBackShowsOnceItsListIsRead() = runBlocking {
        val (status, asked) = scripted(list("dana"))
        val p = poller(status)
        p.restoreChat(Agents.OpenChat(mac, "dana"))
        p.pageSettled(mac, failed = false)
        assertNull("not drawn before its list is up", Agents.chatShown(p.state.value))
        val effects = mutableListOf<Agents.Effect>()
        val job = launch { p.run { effects.add(it) } }
        withTimeout(5_000) { while (Agents.chatShown(p.state.value) == null) yield() }
        assertEquals(mac + "api/status", asked[0])
        assertEquals(Agents.OpenChat(mac, "dana"), Agents.chatShown(p.state.value))
        assertTrue("nothing loaded over it", effects.isEmpty())
        job.cancel(); job.join()
    }

    @Test fun aColdLaunchOnTheGatePageIsNotCoveredUntilAListIsRead() = runBlocking {
        val (status, asked) = scripted(BoardReply(401, null, contentType = json), BoardReply(401, null, contentType = json), list("dana"))
        val p = poller(status)
        p.pageSettled(mac, failed = false)
        val effects = mutableListOf<Agents.Effect>()
        val job = launch { p.run { effects.add(it) } }
        withTimeout(5_000) { while (asked.size < 4) yield() }   // the three scripted answers, and the fourth read waiting
        assertTrue("no reload and no board page over the tabs", effects.isEmpty() && !p.state.value.boardOver)
        assertEquals(mac, p.state.value.listMac)
        assertTrue(Agents.listShown(true, p.state.value))
        job.cancel(); job.join()
    }

    @Test fun aPictureFetchCancelledWithItsRunChangesNothing() = runBlocking {
        val (status, _) = scripted(list("dana", avatar = true))
        val gate = CompletableDeferred<BoardBytes>()
        var pictureAsked = false
        val p = poller(status, picture = { pictureAsked = true; gate.await() })
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (!pictureAsked) yield() }
        job.cancel(); job.join()
        gate.complete(BoardBytes(500, null, null))
        yield()
        val dana = p.state.value.feed.agents.single()
        assertNull("a cancelled fetch is not a failure", p.state.value.pictures["dana"])
        assertTrue("so it is asked again on the next run", Agents.pictureNeedsFetch(dana, p.state.value.pictures["dana"]))
    }

    @Test fun aRealPictureMissCounts() = runBlocking {
        val (status, _) = scripted(list("dana", avatar = true))
        var answered = false
        val p = poller(status, picture = { answered = true; BoardBytes(500, null, null) })
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (!answered || p.state.value.pictures["dana"] == null) yield() }
        assertEquals(1, p.state.value.pictures["dana"]!!.failures)
        assertFalse(p.state.value.boardOver)
        job.cancel(); job.join()
    }

    // review 2, finding 9: over the size cap is not asked for again on later reads; a miss is (the control).
    @Test fun anOversizePictureIsFetchedOnceAcrossReads() = runBlocking {
        suspend fun picturesAskedOverThreeReads(answer: BoardBytes): Int {
            val (status, asked) = scripted(list("dana", avatar = true), list("dana", avatar = true), list("dana", avatar = true))
            var pictures = 0
            val p = poller(status, picture = { pictures++; answer })
            p.pageSettled(mac, failed = false)
            val job = launch { p.run { } }
            withTimeout(5_000) { while (asked.size < 4) yield() }   // three reads answered, the fourth waiting
            repeat(5) { yield() }            // let a picture job launched by the third read finish
            job.cancel(); job.join()
            return pictures
        }
        assertEquals(1, picturesAskedOverThreeReads(BoardBytes(200, "image/jpeg", null, oversize = true)))
        assertTrue("CONTROL: a miss is asked again", picturesAskedOverThreeReads(BoardBytes(500, null, null)) >= 2)
    }

    // review 2, finding 8: a run restarted within the poll interval of a read does not mark the list not current.
    @Test fun aRunRestartedSoonKeepsTheListCurrent() = runBlocking {
        val (status, asked) = scripted(list("dana"))
        val p = poller(status)
        p.pageSettled(mac, failed = false)
        val first = launch { p.run { } }
        withTimeout(5_000) { while (asked.size < 2) yield() }
        first.cancel(); first.join()
        assertFalse(p.state.value.feed.stale)
        val second = launch { p.run { } }
        yield()
        assertFalse("now() is the read's own time: still current", p.state.value.feed.stale)
        second.cancel(); second.join()
    }

    // review 8, finding 30: each picture carries the session as it is when that picture is asked for.
    @Test fun eachPictureReadsTheCookieAtItsOwnRequest() = runBlocking {
        val (status, _) = scripted(list("dana", "eli", avatar = true))
        var jar: String? = "old"
        val sent = mutableListOf<String?>()
        val p = poller(status, picture = { r ->
            sent.add(r.headers["Cookie"])
            jar = "new"   // a re-sign-in between the first picture and the second
            BoardBytes(404, null, null)
        }, cookie = { jar })
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (sent.size < 2) yield() }
        job.cancel(); job.join()
        assertEquals(listOf("__Host-kosmos_tunnel_session=old", "__Host-kosmos_tunnel_session=new"), sent.take(2))
    }

    @Test fun aPictureWithNoCookieAtItsRequestIsSkippedUncounted() = runBlocking {
        val (status, asked) = scripted(list("dana", avatar = true))
        var reads = 0
        var pictures = 0
        val p = poller(status, picture = { pictures++; BoardBytes(500, null, null) },
            cookie = { reads++; if (reads == 1) "tok" else null })   // the read has it; the picture does not
        p.pageSettled(mac, failed = false)
        val job = launch { p.run { } }
        withTimeout(5_000) { while (asked.size < 1 || reads < 2) yield() }
        repeat(5) { yield() }
        job.cancel(); job.join()
        assertEquals("not asked for", 0, pictures)
        assertNull("not counted as a miss", p.state.value.pictures["dana"])
    }

    // kosmos#8046 (shell-to-main review, iteration 1): a cookie read that throws (no WebView provider, or the jar
    // mid-update) is a miss for that read and a skipped picture, never a crash out of the run, as RoomsPoller and
    // ChatPoller treat it.
    @Test fun aCookieReadThatThrowsIsAMissNotACrash() = runBlocking {
        val (status, asked) = scripted(list("dana", avatar = true), list("dana", avatar = true))
        var reads = 0
        val p = poller(status, cookie = {
            reads++
            when (reads) {
                1 -> throw IllegalStateException("no WebView provider")   // the first read
                2 -> "tok"                                                // the second read
                3 -> throw RuntimeException("jar mid-update")             // its picture
                else -> "tok"
            }
        })
        p.pageSettled(mac, failed = false)
        var crashed: Throwable? = null
        val job = launch { try { p.run { } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Throwable) { crashed = e } }
        withTimeout(5_000) { while (asked.size < 2 || reads < 4) yield() }
        job.cancel(); job.join()
        assertNull("the run did not end on the throw", crashed)
        assertTrue("the reads went on after the throw", asked.size >= 2)
        assertTrue("the read after the throw listed the agent", Agents.listShown(true, p.state.value))
    }
}
