package io.kosmos.app.signin

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

/**
 * kosmos#8046 (shell-to-main review, iteration 7): SignInHttp against a real server on this machine (a ServerSocket, as
 * ChatFileFetchTest), under Robolectric for org.json: the Bearer header, a refusal's body read from the error stream,
 * nested JSON unwrapped, a non-JSON body as none, a redirect not followed, a closed port as no answer (-1), and a key
 * that fails as KEY_NOT_KEPT, never as "check your connection". kosmos#11731: a cancelled call disconnects at once.
 */
@RunWith(RobolectricTestRunner::class)
class SignInHttpTest {
    private lateinit var server: ServerSocket
    private lateinit var base: String
    @Volatile private var bearer: String? = null
    @Volatile private var elsewhere = 0
    @Volatile private var silentHeld = false
    @Volatile private var silentClosed = false

    private fun OutputStream.answer(code: Int, body: String, type: String = "application/json", extra: String = "") {
        write(("HTTP/1.1 $code X\r\nContent-Type: $type\r\nContent-Length: ${body.toByteArray().size}\r\n$extra" +
            "Connection: close\r\n\r\n").toByteArray())
        write(body.toByteArray()); flush()
    }

    private fun serve(sock: Socket): Unit = sock.use {
        val input = it.getInputStream().bufferedReader()
        val path = input.readLine()?.split(" ")?.getOrNull(1) ?: return
        val headers = generateSequence { input.readLine()?.takeIf { l -> l.isNotEmpty() } }.toList()
        bearer = headers.firstOrNull { h -> h.lowercase().startsWith("authorization:") }?.substringAfter(":")?.trim()
        val out = it.getOutputStream()
        if (bearer == "Bearer silent") {
            // Accepts the request and never answers: the read below ends only when the phone closes the connection.
            silentHeld = true
            runCatching { while (it.getInputStream().read() >= 0) Unit }
            silentClosed = true
            return
        }
        when (bearer) {
            "Bearer ok" -> out.answer(200, """{"email":"a@b.test","devices":[{"id":"k1.x","ok":true},null]}""")
            "Bearer refused" -> out.answer(401, """{"error":"Sign in again."}""")
            "Bearer html" -> out.answer(502, "<html>Bad gateway</html>", type = "text/html")
            "Bearer moved" -> out.answer(302, "", extra = "Location: $base/elsewhere\r\n")
            "Bearer huge" -> out.answer(200, "{\"a\":\"" + "x".repeat(SignInHttp.MAX_BODY) + "\"}")
            else -> { if (path == "/elsewhere") elsewhere++; out.answer(404, "{}") }
        }
    }

    @Before fun up() {
        server = ServerSocket(0, 50, java.net.InetAddress.getLoopbackAddress())
        base = "http://127.0.0.1:${server.localPort}"
        thread(isDaemon = true) {
            while (!server.isClosed) runCatching { val s = server.accept(); thread(isDaemon = true) { runCatching { serve(s) } } }
        }
    }

    @After fun down() { server.close() }

    private fun http(origin: String = base, key: () -> SignIn.DeviceKey = { error("no key in this test") }) =
        SignInHttp(origin, "Test phone", key)

    @Test fun anAnswerIsReadWholeWithItsBearer() = runBlocking<Unit> {
        val r = http().me("ok")
        assertEquals(200, r.status)
        assertEquals("Bearer ok", bearer)
        assertEquals("a@b.test", r.body?.get("email"))
        assertEquals(listOf(mapOf("id" to "k1.x", "ok" to true), null), r.body?.get("devices"))
    }

    @Test fun aRefusalsWordsAreRead() = runBlocking<Unit> {
        val r = http().me("refused")
        assertEquals(401, r.status)
        assertEquals("Sign in again.", r.body?.get("error"))
    }

    @Test fun aPageThatIsNotJsonHasNoBody() = runBlocking<Unit> {
        val r = http().me("html")
        assertEquals(502, r.status)
        assertNull(r.body)
    }

    @Test fun anAnswerOverTheCapHasNoBody() = runBlocking<Unit> {
        val r = http().me("huge")
        assertEquals(200, r.status)
        assertNull(r.body)
    }

    @Test fun aRedirectIsNotFollowed() = runBlocking<Unit> {
        assertEquals(302, http().me("moved").status)
        assertEquals(0, elsewhere)
    }

    @Test fun noServerIsNoAnswerAndAFailedKeyIsTheKeys() = runBlocking<Unit> {
        val closed = ServerSocket(0).let { s -> val p = s.localPort; s.close(); p }
        assertEquals(-1, http(origin = "http://127.0.0.1:$closed").me("ok").status)
        // The key fails before anything is sent: KEY_NOT_KEPT, even with a server that would answer.
        assertEquals(SignInHttp.KEY_NOT_KEPT, http().start("a@b.test").status)
        assertEquals(SignInHttp.KEY_NOT_KEPT, http().verify("a@b.test", "123456").status)
    }

    // kosmos#11731: a call whose caller is cancelled (its screen gone) while it waits for the answer disconnects, and ends
    // in the cancellation, not in an answer. The 5 s bound is the check that needs the fix: without the disconnect the
    // call waits out its 15 s read timeout and still ends cancelled, with no answer and the connection closed.
    @Test fun aCancelledCallDisconnectsAtOnce() = runBlocking<Unit> {
        var answered: SignInHttp.Reply? = null
        val call = launch(Dispatchers.Default) { answered = http().me("silent") }
        val until = System.currentTimeMillis() + 5_000
        while (!silentHeld && System.currentTimeMillis() < until) Thread.sleep(10)
        if (!silentHeld) call.cancel()
        assertTrue("the server never held the request", silentHeld)
        val t0 = System.nanoTime()
        call.cancelAndJoin()
        val ms = (System.nanoTime() - t0) / 1_000_000
        assertTrue("the cancelled call took $ms ms to end", ms < 5_000)
        assertTrue(call.isCancelled)
        assertNull("a cancelled call gave an answer", answered)
        val closedBy = System.currentTimeMillis() + 2_000
        while (!silentClosed && System.currentTimeMillis() < closedBy) Thread.sleep(10)
        assertTrue("the server never saw the connection close", silentClosed)
    }
}
