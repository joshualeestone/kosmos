package io.kosmos.app.signin

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
 * that fails as KEY_NOT_KEPT, never as "check your connection".
 */
@RunWith(RobolectricTestRunner::class)
class SignInHttpTest {
    private lateinit var server: ServerSocket
    private lateinit var base: String
    @Volatile private var bearer: String? = null
    @Volatile private var elsewhere = 0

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

    @Test fun anAnswerIsReadWholeWithItsBearer() {
        val r = http().me("ok")
        assertEquals(200, r.status)
        assertEquals("Bearer ok", bearer)
        assertEquals("a@b.test", r.body?.get("email"))
        assertEquals(listOf(mapOf("id" to "k1.x", "ok" to true), null), r.body?.get("devices"))
    }

    @Test fun aRefusalsWordsAreRead() {
        val r = http().me("refused")
        assertEquals(401, r.status)
        assertEquals("Sign in again.", r.body?.get("error"))
    }

    @Test fun aPageThatIsNotJsonHasNoBody() {
        val r = http().me("html")
        assertEquals(502, r.status)
        assertNull(r.body)
    }

    @Test fun anAnswerOverTheCapHasNoBody() {
        val r = http().me("huge")
        assertEquals(200, r.status)
        assertNull(r.body)
    }

    @Test fun aRedirectIsNotFollowed() {
        assertEquals(302, http().me("moved").status)
        assertEquals(0, elsewhere)
    }

    @Test fun noServerIsNoAnswerAndAFailedKeyIsTheKeys() {
        val closed = ServerSocket(0).let { s -> val p = s.localPort; s.close(); p }
        assertEquals(-1, http(origin = "http://127.0.0.1:$closed").me("ok").status)
        // The key fails before anything is sent: KEY_NOT_KEPT, even with a server that would answer.
        assertEquals(SignInHttp.KEY_NOT_KEPT, http().start("a@b.test").status)
        assertEquals(SignInHttp.KEY_NOT_KEPT, http().verify("a@b.test", "123456").status)
    }
}
