package io.kosmos.app

import io.kosmos.app.board.BoardRequest
import io.kosmos.app.board.UrlBoardNet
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
 * kosmos#8046 (shell-to-main review, iteration 6): UrlBoardNet.send against a real server on this machine (a few lines
 * over a ServerSocket, as ChatFileFetchTest): the answer's status, its Set-Cookie lines and ETag, the cap on a declared
 * length, a redirect not followed, and a 401 to a streamed POST read as the server's answer, never as no answer.
 * Robolectric for org.json.
 */
@RunWith(RobolectricTestRunner::class)
class UrlBoardNetTest {
    private lateinit var server: ServerSocket
    private lateinit var base: String
    @Volatile private var elsewhere = 0

    private fun OutputStream.answer(code: Int, body: String, extra: String = "", length: Long = body.toByteArray().size.toLong()) {
        write(("HTTP/1.1 $code X\r\nContent-Type: application/json\r\nContent-Length: $length\r\n$extra" +
            "Connection: close\r\n\r\n").toByteArray())
        write(body.toByteArray()); flush()
    }

    private fun serve(sock: Socket): Unit = sock.use {
        val input = it.getInputStream().bufferedReader()
        val path = input.readLine()?.split(" ")?.getOrNull(1) ?: return
        val headers = generateSequence { input.readLine()?.takeIf { l -> l.isNotEmpty() } }.toList()
        val out = it.getOutputStream()
        when (path) {
            "/ok" -> out.answer(200, """{"a":1}""", extra = "Set-Cookie: k=v1; Path=/\r\nSet-Cookie: j=v2\r\nETag: \"e1\"\r\n")
            "/huge" -> out.answer(200, "{}", length = UrlBoardNet.maxBodyBytes + 1L)
            "/moved" -> out.answer(302, "{}", extra = "Location: $base/elsewhere\r\n")
            "/elsewhere" -> { elsewhere++; out.answer(200, "{}") }
            "/post401" -> {
                val len = headers.firstOrNull { h -> h.lowercase().startsWith("content-length:") }
                    ?.substringAfter(":")?.trim()?.toInt() ?: 0
                repeat(len) { input.read() }
                out.answer(401, "{}")
            }
            else -> out.answer(404, "{}")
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

    private fun get(path: String) = UrlBoardNet().send(BoardRequest("GET", base + path, timeoutMs = 5_000))

    @Test fun anAnswerCarriesItsStatusCookiesAndTag() {
        val r = get("/ok")
        assertEquals(200, r.status)
        assertEquals(1, (r.body?.get("a") as Number).toInt())
        assertEquals(listOf("k=v1; Path=/", "j=v2"), r.setCookies)
        assertEquals("\"e1\"", r.etag)
    }

    @Test fun aDeclaredLengthOverTheCapIsNoAnswer() {
        val r = get("/huge")
        assertEquals(0, r.status)
        assertNull(r.body)
    }

    @Test fun aRedirectIsNotFollowed() {
        val r = get("/moved")
        assertEquals(302, r.status)
        assertEquals("never asked for the other address", 0, elsewhere)
    }

    @Test fun aRefusedPostIsTheServersAnswer() {
        val r = UrlBoardNet().send(BoardRequest("POST", "$base/post401", body = mapOf("x" to 1), timeoutMs = 5_000))
        assertEquals(401, r.status)
        // Control: a closed port is no answer, so the 401 above is not a default.
        val closed = ServerSocket(0).let { s -> val p = s.localPort; s.close(); p }
        assertTrue(UrlBoardNet().send(BoardRequest("GET", "http://127.0.0.1:$closed/x", timeoutMs = 2_000)).status <= 0)
    }
}
